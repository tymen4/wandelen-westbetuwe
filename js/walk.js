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

export function createWalk(line, pois, saved = {}) {
  const prep = prepareLine(line);
  const along = poisAlongLine(prep, pois);
  return {
    prep,
    pois: along,
    progress: saved.progress || 0,
    notified: new Set(saved.notified || []),
    offCount: 0,
    off: false,
    muted: false,
    finished: false,
    // Aankomst telt alleen als ze de route ook gelopen heeft, niet als ze naast het laatste stuk begint
    seenEarly: Boolean(saved.seenEarly),
    lastEatAt: typeof saved.lastEatAt === 'number' ? saved.lastEatAt : null,
    started: saved.started || Date.now(),
  };
}

// Verwerkt één meting. Geeft de stand en een lijst gebeurtenissen:
// { type: 'off', dist } | { type: 'on' } | { type: 'poi', poi } | { type: 'finish' }
export function update(walk, pos, accuracy = 10) {
  const { prep } = walk;
  const events = [];

  // Zoek eerst rond waar ze was: bij een lus of een stuk dat twee keer gelopen wordt klopt dat het best.
  const prefer = Math.max(0, walk.progress - SLACK_M);
  let near = nearestContinuing(prep, pos, walk.progress);
  if (!near || near.dist > OFF_ROUTE_M) {
    const anywhere = nearestOnLine(prep, pos, -Infinity, Infinity, prefer);
    if (anywhere && anywhere.dist <= OFF_ROUTE_M) near = anywhere;
    else if (!near) near = anywhere;
  }

  const onRoute = near.dist <= (walk.off ? BACK_ON_ROUTE_M : OFF_ROUTE_M);
  if (onRoute) {
    walk.progress = near.along;
    if (near.along < prep.total * FINISH_AFTER) walk.seenEarly = true;
    walk.offCount = 0;
    if (walk.off) {
      walk.off = false;
      walk.muted = false;
      events.push({ type: 'on' });
    }
  } else if (accuracy <= MAX_ACCURACY_M) {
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

  const end = prep.line[prep.line.length - 1];
  if (!walk.finished && walk.seenEarly && walk.progress >= prep.total * FINISH_AFTER && haversine(pos, end) <= FINISH_M) {
    walk.finished = true;
    events.push({ type: 'finish' });
  }

  return {
    events,
    offRoute: walk.off,
    distToRoute: near.dist,
    snapped: near.point,
    progress: walk.progress,
    remaining: Math.max(0, prep.total - walk.progress),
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
  return { progress: walk.progress, notified: [...walk.notified], started: walk.started, seenEarly: walk.seenEarly, lastEatAt: walk.lastEatAt };
}
