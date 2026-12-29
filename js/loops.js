// Maakt rondjes op het eigen padennetwerk: geen server nodig, werkt zonder internet. Zonder DOM.
//
// Methode: een driehoek. Vanaf de start naar punt A, door naar punt B, en terug. Stukken die al gelopen zijn
// worden duur gemaakt, zodat de terugweg een andere kant kiest. De grootte van de driehoek wordt bijgesteld
// tot de lengte klopt. Dat gebeurt in veel richtingen; de beste drie die onderling verschillen blijven over.

import { haversine, poisAlongLine, prepareLine } from './geo.js';
import { lineOf, nearestNode, shortestPath } from './network.js';
import { pickDistinct, scoreCandidate } from './score.js';

const M_LAT = 111320;
const USED_PENALTY = 6;        // een stuk voor de tweede keer lopen telt zes keer zo zwaar
const START_MAX_M = 400;       // verder dan dit van een pad: hier valt niets te maken
const VIA_MAX_SHARE = 0.45;    // een tussenpunt mag hooguit dit deel van de zijde van de ideale plek liggen
const BASE_COST = [0.85, 1.0, 1.2, 2.4];      // onverhard pad, verhard pad, rustige weg, drukkere weg
const UNPAVED_COST = [0.55, 1.0, 1.5, 3.2];   // met de voorkeur "liefst onverhard"
const FULL_SCORE_TOP = 10;

function offset(pos, bearingDeg, meters) {
  const r = (bearingDeg * Math.PI) / 180;
  return [pos[0] + (meters * Math.cos(r)) / M_LAT, pos[1] + (meters * Math.sin(r)) / (M_LAT * Math.cos((pos[0] * Math.PI) / 180))];
}

function bearing(a, b) {
  const dy = (b[0] - a[0]) * M_LAT, dx = (b[1] - a[1]) * M_LAT * Math.cos((a[0] * Math.PI) / 180);
  return ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
}

// Vaste "willekeur" per stuk en per ronde, zodat "andere rondjes" echt andere geeft en tests herhaalbaar zijn
function noise(e, seed) {
  let x = (Math.imul(e + 1, 2654435761) ^ Math.imul(seed + 1, 40503)) >>> 0;
  x ^= x >>> 15; x = Math.imul(x, 2246822519) >>> 0; x ^= x >>> 13;
  return (x >>> 0) / 4294967296;
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

// Eén rondje start -> a -> b -> start. Geeft { path, meters, repeatM } of null.
function triangle(net, cost, s, a, b, maxCost) {
  const used = new Uint8Array(net.m);
  const legs = [];
  for (const [from, to] of [[s, a], [a, b], [b, s]]) {
    const leg = shortestPath(net, from, to, cost, { used, penalty: USED_PENALTY, maxCost });
    if (!leg) return null;
    for (const e of leg) used[e] = 1;
    legs.push(leg);
  }
  // Doodlopende uitstapjes eruit: een stuk heen en direct weer terug over hetzelfde stuk is een punt aan het rondje
  const path = [];
  for (const e of legs.flat()) {
    if (path.length && path[path.length - 1] === e) path.pop();
    else path.push(e);
  }
  if (path.length < 3) return null;
  let meters = 0, repeatM = 0;
  const seen = new Set();
  for (const e of path) {
    meters += net.len[e];
    if (seen.has(e)) repeatM += 2 * net.len[e];
    seen.add(e);
  }
  return { path, meters, repeatM };
}

// Geeft hooguit drie rondjes, beste eerst, in dezelfde vorm als de oude generator. Gooit:
//   'buiten'       de start ligt niet bij het netwerk (de aanroeper kan dan de rekenserver proberen)
//   'geen-rondje'  hier is geen rondje van deze lengte te maken
export async function generateLocalLoops(net, start, targetM, pois, libraryPreps, options = {}) {
  const { prefer = [], unpaved = false, seed = 0, onProgress = null } = options;
  const snap = nearestNode(net, start, START_MAX_M);
  if (!snap) throw new Error('buiten');
  const s = snap.node;
  const sPos = [net.lat[s], net.lng[s]];
  const mult = unpaved ? UNPAVED_COST : BASE_COST;
  const cost = new Float32Array(net.m);
  for (let e = 0; e < net.m; e++) cost[e] = net.len[e] * mult[net.cls[e]] * (1 + 0.25 * noise(e, seed));
  const maxCost = targetM * 2.5;
  const preferSet = new Set(prefer);

  // De opdrachten: per richting een driehoek, links- en rechtsom
  const jobs = [];
  const turn = (seed * 17) % 30;
  for (let i = 0; i < 16; i++) jobs.push({ dir: turn + i * 22.5, spread: 60 }, { dir: turn + i * 22.5 + 11, spread: i % 2 ? 95 : 40 });
  // Rondjes langs een punt naar keuze: dat punt wordt hoek A van de driehoek
  if (preferSet.size) {
    const side = targetM / 3.9;
    const sectors = new Map();
    for (const poi of pois) {
      if (!preferSet.has(poi.cat)) continue;
      const pos = [poi.lat, poi.lng];
      const d = haversine(sPos, pos);
      if (d < side * 0.45 || d > side * 1.5) continue;
      const sector = Math.floor(bearing(sPos, pos) / 40);
      const fit = Math.abs(d - side);
      if (!sectors.has(sector) || fit < sectors.get(sector).fit) sectors.set(sector, { pos, fit });
    }
    for (const { pos } of sectors.values()) {
      const node = nearestNode(net, pos, 120);
      if (!node) continue;
      jobs.push({ fixedA: node.node, spread: 65 }, { fixedA: node.node, spread: -65 });
    }
  }

  const found = [];
  const seenShapes = new Set();
  for (let j = 0; j < jobs.length; j++) {
    const job = jobs[j];
    let side = targetM / 3.9;
    let best = null;
    for (let attempt = 0; attempt < 4; attempt++) {
      let a, aPos, dirA, sideA;
      if (job.fixedA !== undefined) {
        a = job.fixedA; aPos = [net.lat[a], net.lng[a]]; dirA = bearing(sPos, aPos); sideA = haversine(sPos, aPos);
      } else {
        const hit = nearestNode(net, offset(sPos, job.dir, side), Math.max(150, side * VIA_MAX_SHARE));
        if (!hit) break;
        a = hit.node; dirA = job.dir; sideA = side;
      }
      const bHit = nearestNode(net, offset(sPos, dirA + job.spread, job.fixedA !== undefined ? side : sideA), Math.max(150, side * VIA_MAX_SHARE));
      if (!bHit || bHit.node === a || a === s || bHit.node === s) break;
      const t = triangle(net, cost, s, a, bHit.node, maxCost);
      if (!t) break;
      if (!best || Math.abs(t.meters - targetM) < Math.abs(best.meters - targetM)) best = t;
      if (Math.abs(t.meters - targetM) / targetM <= 0.06) break;
      side *= Math.min(1.7, Math.max(0.55, targetM / t.meters));
    }
    // Meer dan de helft heen en terug over hetzelfde pad is geen rondje
    if (best && Math.abs(best.meters - targetM) / targetM <= 0.2 && best.repeatM / best.meters <= 0.5) {
      const shape = [...new Set(best.path)].sort((x, y) => x - y).join(',');
      if (!seenShapes.has(shape)) { seenShapes.add(shape); found.push(best); }
    }
    onProgress?.(j + 1, jobs.length);
    if (j % 3 === 2) await tick();
  }
  if (!found.length) throw new Error('geen-rondje');

  // Eerst goedkoop sorteren op lengte en dubbel lopen, dan de beste volledig beoordelen
  found.sort((x, y) => quick(x, targetM) - quick(y, targetM));
  const scored = [];
  for (const t of found.slice(0, FULL_SCORE_TOP)) {
    const line = lineOf(net, s, t.path);
    const sc = scoreCandidate(line, targetM, pois, libraryPreps);
    if (!sc) continue;
    let unpavedM = 0, busyM = 0;
    for (const e of new Set(t.path)) {
      if (net.cls[e] === 0) unpavedM += net.len[e];
      if (net.cls[e] === 3) busyM += net.len[e];
    }
    sc.unpaved = Math.min(1, unpavedM / t.meters);
    sc.busy = Math.min(1, busyM / t.meters);
    sc.preferCount = preferSet.size ? poisAlongLine(sc.prep, pois).filter((x) => preferSet.has(x.poi.cat)).length : 0;
    sc.score += (unpaved ? 0.6 : 0.3) * sc.unpaved - 0.6 * sc.busy + (preferSet.size ? 0.6 * Math.min(1, sc.preferCount / 3) : 0);
    scored.push(sc);
    await tick();
  }
  if (!scored.length) throw new Error('geen-rondje');
  // Is er keus, dan vallen rondjes met veel dubbel lopen af
  const clean = scored.filter((c) => c.repeat <= 0.3);
  return pickDistinct(clean.length ? clean : scored, 3);
}

function quick(t, targetM) {
  return 2 * Math.abs(t.meters - targetM) / targetM + 1.5 * (t.repeatM / t.meters);
}
