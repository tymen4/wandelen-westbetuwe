// Toestand van een wandeling, zonder DOM. Voer posities in met update(), lees wat er te melden is.

import { haversine, hitPoint, nearestOnLine, prepareLine, poisAlongLine, segmentHits, SILENT } from './geo.js';

const PASS_M = 30;                  // zo dicht bij het punt van passeren telt als "erlangs"
const EAT_GAP_M = 400;               // na een melding van horeca dit stuk geen nieuwe: een dorpskern piept anders bij elke deur
const SLACK_M = 20;                 // GPS mag dit stuk terugspringen zonder dat de voortgang verspringt

export const OFF_ROUTE_M = 40;      // verder dan dit van de lijn is "van de route af"
export const BACK_ON_ROUTE_M = 30;
export const POI_ALERT_M = 40;
export const FINISH_M = 30;
export const FINISH_AFTER = 0.8;    // aankomst telt pas na 80% van de route
const WINDOW_BACK_M = 150;
const WINDOW_AHEAD_M = 600;
const MAX_ACCURACY_M = 60;          // slechtere metingen tellen niet voor "van de route af"

const FINISH_LEFT_M = 80;            // en er mag hooguit dit stuk route over zijn
const LOOP_CLOSE_M = 60;            // begin en eind zo dicht bij elkaar: het is een rondje
const JOIN_MIN_M = 300;             // stapt ze verder dan dit van de start in, dan begint het rondje daar
const WRONG_WAY_M = 120;            // zo ver achteruit over de lijn: ze loopt de andere kant op
const BACK_STEP_MAX_M = 30;         // één meting telt hooguit zoveel achteruit: een grotere sprong is een GPS-fout, geen lopen
const LINE_MIN_WALKED_M = 200;      // een lijnroute telt pas als aangekomen na dit stuk lopen

// Het rondje laten beginnen bij punt `index` in plaats van bij het officiële startpunt.
// `rot` is { index, point }: het punt ligt op het stuk tussen index en index + 1.
function rotate(line, rot) {
  if (!rot) return line;
  return [rot.point, ...line.slice(rot.index + 1), ...line.slice(1, rot.index + 1), rot.point];
}

function shape(walk) {
  let line = rotate(walk.base, walk.rot);
  if (walk.flipped) line = [...line].reverse();
  walk.prep = prepareLine(line);
  walk.pois = poisAlongLine(walk.prep, walk.allPois);
}

// `line` is de route zoals gekozen (eventueel al door de gebruiker omgedraaid). `saved` is een eerdere
// snapshot(): daarmee gaat een onderbroken wandeling verder waar hij was.
const isPos = (p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180;

export function createWalk(line, pois, saved = {}) {
  // Een eerdere stand komt uit de opslag van het toestel en kan beschadigd zijn: alleen overnemen wat klopt
  if (!saved || typeof saved !== 'object') saved = {};
  const rot = saved.rot && Number.isInteger(saved.rot.index) && saved.rot.index >= 0 && saved.rot.index < line.length - 1 && isPos(saved.rot.point)
    ? { index: saved.rot.index, point: [saved.rot.point[0], saved.rot.point[1]] } : null;
  const walk = {
    base: line,
    allPois: pois,
    isLoop: line.length > 2 && haversine(line[0], line[line.length - 1]) <= LOOP_CLOSE_M,
    rot,                                     // rondje begint bij dit punt van de lijn, niet bij de officiële start
    flipped: saved.flipped === true,         // de app heeft de looprichting omgedraaid
    progress: 0,
    notified: new Set(Array.isArray(saved.notified) ? saved.notified.filter((x) => typeof x === 'string') : []),
    offCount: 0,
    off: false,
    muted: false,
    finished: false,
    onRouteOnce: saved.onRouteOnce === true, // is ze al een keer op de route geweest?
    walkedM: Number.isFinite(saved.walkedM) && saved.walkedM > 0 ? saved.walkedM : 0,             // gelopen over de route, voor "ben je er echt"
    backM: 0,                                // aaneengesloten achteruit gelopen
    lastEatAt: Number.isFinite(saved.lastEatAt) ? saved.lastEatAt : null,
    started: Number.isFinite(saved.started) ? saved.started : Date.now(),
  };
  shape(walk);
  if (Number.isFinite(saved.progress)) walk.progress = Math.max(0, Math.min(walk.prep.total, saved.progress));
  return walk;
}

function locate(walk, pos) {
  const { prep } = walk;
  // Zoek eerst rond waar ze was: bij een lus of een stuk dat twee keer gelopen wordt klopt dat het best.
  let near = nearestContinuing(prep, pos, walk.progress);
  if (!near || near.dist > OFF_ROUTE_M) {
    const anywhere = nearestOnLine(prep, pos, -Infinity, Infinity, Math.max(0, walk.progress - SLACK_M));
    if (anywhere && anywhere.dist <= OFF_ROUTE_M) near = anywhere;
    else if (!near) near = anywhere;
  }
  return near;
}

// Verwerkt één meting. Geeft de stand en een lijst gebeurtenissen:
// { type: 'off', dist } | { type: 'on' } | { type: 'poi', poi } | { type: 'finish' } | { type: 'wrongway' }
export function update(walk, pos, accuracy = 10) {
  const events = [];
  // Een meting zonder bruikbare coördinaten zegt niets: de stand blijft zoals hij was
  if (!isPos(pos)) return result(walk, walk.lastNear || { dist: 0, point: walk.prep.line[0] }, events);
  if (!Number.isFinite(accuracy) || accuracy < 0) accuracy = 10;
  let near = locate(walk, pos);
  walk.lastNear = near;
  if (walk.finished) return result(walk, near, events);

  let onRoute = near.dist <= (walk.off ? BACK_ON_ROUTE_M : OFF_ROUTE_M);

  if (onRoute && !walk.onRouteOnce) {
    // Eerste keer op de route. Bij een rondje mag ze overal instappen: het rondje begint dan daar.
    walk.onRouteOnce = true;
    if (walk.isLoop && !walk.rot && !walk.flipped && near.along > JOIN_MIN_M && near.along < walk.prep.total - JOIN_MIN_M) {
      walk.rot = { index: near.index, point: near.point };
      shape(walk);
      walk.progress = 0;
      near = locate(walk, pos);
    }
    walk.progress = near.along;
  } else if (onRoute) {
    let delta = near.along - walk.progress;
    // Bij een rondje is van het begin naar het eind springen een stap achteruit, geen 4 km vooruit
    if (walk.isLoop && Math.abs(delta) > walk.prep.total / 2) delta -= Math.sign(delta) * walk.prep.total;
    if (delta > 0) walk.walkedM += delta;
    // Netto achteruit: zwalken rond een bankje heft zichzelf op, omkeren niet. Slechte metingen tellen niet mee.
    if (accuracy <= MAX_ACCURACY_M) walk.backM = Math.max(0, walk.backM - Math.max(delta, -BACK_STEP_MAX_M));
    walk.progress = near.along;
    if (walk.backM >= WRONG_WAY_M) {
      // Ze loopt de route andersom. Draai mee in plaats van te blijven mopperen.
      walk.flipped = !walk.flipped;
      walk.backM = 0;
      walk.walkedM += WRONG_WAY_M;
      const total = walk.prep.total;
      shape(walk);
      walk.progress = Math.max(0, total - near.along);
      near = locate(walk, pos);
      walk.progress = near.along;
      events.push({ type: 'wrongway' });
    }
  }

  if (onRoute) {
    walk.offCount = 0;
    if (walk.off) {
      walk.off = false;
      walk.muted = false;
      events.push({ type: 'on' });
    }
  } else if (walk.onRouteOnce && accuracy <= MAX_ACCURACY_M) {
    // Zolang ze nog naar de route toe loopt is er niets om van af te wijken
    walk.offCount += 1;
    if (walk.offCount >= 2 && !walk.off) {
      walk.off = true;
      if (!walk.muted) events.push({ type: 'off', dist: near.dist });
    }
  }

  for (const item of walk.pois) {
    const { poi } = item;
    if (SILENT.has(poi.cat) || walk.notified.has(poi.id)) continue;
    // Een molen of café kan 150 m van het pad liggen: melden zodra ze erlangs loopt
    const passing = onRoute && Math.abs(walk.progress - item.along) <= PASS_M;
    if (passing || haversine(pos, [poi.lat, poi.lng]) <= POI_ALERT_M) {
      walk.notified.add(poi.id);
      if (poi.cat === 'eten') {
        // De overige cafés in de straat staan op de kaart, maar melden zich niet
        if (walk.lastEatAt !== null && Math.abs(walk.progress - walk.lastEatAt) < EAT_GAP_M) continue;
        walk.lastEatAt = walk.progress;
      }
      events.push({ type: 'poi', poi });
    }
  }

  const { prep } = walk;
  const end = prep.line[prep.line.length - 1];
  // Bij een rondje liggen start en eind op dezelfde plek: aankomst telt pas als ze het ook gelopen heeft
  const walkedEnough = walk.walkedM >= (walk.isLoop ? prep.total * 0.5 : Math.min(LINE_MIN_WALKED_M, prep.total * 0.5));
  // Sommige routes komen vlak voor het eind nog een keer langs het eindpunt: ook de lijn moet bijna op zijn
  const nearlyDone = walk.progress >= prep.total * FINISH_AFTER && prep.total - walk.progress <= FINISH_LEFT_M;
  if (onRoute && walkedEnough && nearlyDone && haversine(pos, end) <= FINISH_M) {
    walk.finished = true;
    // Een theetuin vlak bij het eindpunt hoort er nog bij
    for (const item of walk.pois) {
      if (SILENT.has(item.poi.cat) || walk.notified.has(item.poi.id) || item.along < walk.progress) continue;
      walk.notified.add(item.poi.id);
      if (item.poi.cat === 'eten' && walk.lastEatAt !== null && Math.abs(item.along - walk.lastEatAt) < EAT_GAP_M) continue;
      if (item.poi.cat === 'eten') walk.lastEatAt = item.along;
      events.push({ type: 'poi', poi: item.poi });
    }
    events.push({ type: 'finish' });
  }
  return result(walk, near, events);
}

function result(walk, near, events) {
  return {
    events,
    offRoute: walk.off,
    approaching: !walk.onRouteOnce,          // nog op weg naar de route
    distToRoute: near.dist,
    snapped: near.point,
    progress: walk.progress,
    remaining: Math.max(0, walk.prep.total - walk.progress),
    next: nextPoi(walk),
  };
}

// Kiest het stuk van de route waar ze nu loopt. Waar de route vlak langs zichzelf gaat (een pad heen en
// terug, twee kanten van een sloot) is "het dichtstbijzijnde stuk" door GPS-ruis geregeld het verkeerde.
// Daarom telt mee hoe ver het stuk langs de lijn van haar laatste plek ligt: doorlopen is goedkoop,
// een sprong vooruit kost iets, terug kost veel.
const AHEAD_COST = 0.15;   // per meter vooruit langs de lijn
const BACK_COST = 0.6;     // per meter terug langs de lijn
function nearestContinuing(prep, pos, progress) {
  let best = null;
  let bestCost = Infinity;
  for (const hit of segmentHits(prep, pos, progress - WINDOW_BACK_M, progress + WINDOW_AHEAD_M)) {
    const delta = hit.along - progress;
    const cost = hit.dist + (delta >= 0 ? delta * AHEAD_COST : -delta * BACK_COST);
    if (cost < bestCost) { bestCost = cost; best = hit; }
  }
  if (best) best.point = hitPoint(prep, best);
  return best;
}

// Eerstvolgende punt onderweg (losse rijksmonumenten tellen niet mee).
export function nextPoi(walk) {
  for (const item of walk.pois) {
    if (item.poi.cat === 'monument') continue;
    if (item.along > walk.progress + 15) return { poi: item.poi, dist: item.along - walk.progress };
  }
  return null;
}

export function muteOffRoute(walk) {
  walk.muted = true;
}

export function snapshot(walk) {
  return { progress: walk.progress, notified: [...walk.notified], started: walk.started, lastEatAt: walk.lastEatAt,
    rot: walk.rot, flipped: walk.flipped, onRouteOnce: walk.onRouteOnce, walkedM: walk.walkedM };
}
