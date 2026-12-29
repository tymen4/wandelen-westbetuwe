// Beoordeling van gegenereerde rondjes, zonder DOM.

import { nearestOnLine, pointAt, prepareLine, poisAlongLine } from './geo.js';

const STEP_M = 25;

export function samplePoints(prep, step = STEP_M) {
  const out = [];
  for (let m = 0; m <= prep.total; m += step) out.push({ p: pointAt(prep, m), along: m });
  return out;
}

// Aandeel van de route dat twee keer gelopen wordt (heen en terug over hetzelfde pad).
export function repeatShare(prep) {
  const samples = samplePoints(prep);
  if (samples.length < 4) return 0;
  const flat = samples.map((s) => {
    const n = nearestOnLine(prep, s.p, s.along - 1, s.along + 1);
    return [prep.xs[n.index] + (prep.xs[n.index + 1] - prep.xs[n.index]) * n.t,
            prep.ys[n.index] + (prep.ys[n.index + 1] - prep.ys[n.index]) * n.t];
  });
  let repeated = 0;
  for (let i = 0; i < samples.length; i++) {
    for (let j = 0; j < samples.length; j++) {
      const gap = Math.abs(samples[i].along - samples[j].along);
      // Begin en eind van een rondje liggen op dezelfde plek: dat is geen herhaling.
      if (gap < 120 || gap > prep.total - 120) continue;
      if (Math.hypot(flat[i][0] - flat[j][0], flat[i][1] - flat[j][1]) < 12) { repeated++; break; }
    }
  }
  return repeated / samples.length;
}

// Aandeel van de route dat binnen `within` meter van een van de andere lijnen loopt.
export function overlapShare(prep, others, within = 20) {
  const [minX, minY, maxX, maxY] = prep.bbox;
  const near = others.filter((o) => {
    const [a, b, c, d] = o.bbox;
    return a <= maxX + 200 && c >= minX - 200 && b <= maxY + 200 && d >= minY - 200;
  });
  if (!near.length) return 0;
  const samples = samplePoints(prep);
  let hit = 0;
  for (const s of samples) {
    for (const o of near) {
      const n = nearestOnLine(o, s.p);
      if (n && n.dist <= within) { hit++; break; }
    }
  }
  return hit / samples.length;
}

export function poiValue(prep, pois) {
  let value = 0;
  let count = 0;
  for (const { poi } of poisAlongLine(prep, pois)) {
    if (poi.cat === 'monument') continue;
    count++;
    value += poi.cat === 'bank' || poi.cat === 'picknick' ? 0.2 : 1;
  }
  return { value, count };
}

// Geeft een cijfer aan één voorstel. Hoger is beter. null als de lengte te ver afwijkt.
export function scoreCandidate(line, targetM, pois, libraryPreps) {
  const prep = prepareLine(line);
  const lengthError = Math.abs(prep.total - targetM) / targetM;
  if (lengthError > 0.2) return null;
  const repeat = repeatShare(prep);
  const { value, count } = poiValue(prep, pois);
  const library = overlapShare(prep, libraryPreps);
  const perKm = value / (prep.total / 1000);
  const score = 1 - 2 * lengthError - 1.5 * repeat + 0.4 * Math.min(1, perKm / 2) + 0.4 * library;
  return { prep, line, meters: prep.total, lengthError, repeat, poiCount: count, library, score };
}

// Kiest de beste voorstellen die onderling genoeg verschillen.
export function pickDistinct(candidates, max = 3, maxOverlap = 0.6) {
  const sorted = [...candidates].sort((a, b) => b.score - a.score);
  const picked = [];
  for (const c of sorted) {
    if (picked.every((p) => overlapShare(c.prep, [p.prep], 25) < maxOverlap)) picked.push(c);
    if (picked.length === max) break;
  }
  return picked;
}
