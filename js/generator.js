// Maakt rondjes van een gekozen afstand via de publieke BRouter-server en kiest de beste.

import { prepareLine } from './geo.js';
import { pickDistinct, scoreCandidate } from './score.js';

const BROUTER = 'https://brouter.de/brouter';
const PROFILE = 'hiking-beta';
const TIMEOUT_MS = 15000;

async function brouter(params) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const url = `${BROUTER}?${new URLSearchParams({ profile: PROFILE, alternativeidx: '0', format: 'geojson', ...params })}`;
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error('BRouter ' + res.status);
    const data = await res.json();
    const coords = data.features?.[0]?.geometry?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) throw new Error('geen route');
    return coords.map(([lng, lat]) => [Math.round(lat * 1e5) / 1e5, Math.round(lng * 1e5) / 1e5]);
  } finally {
    clearTimeout(timer);
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const lonlat = (pts) => pts.map(([lat, lng]) => `${lng},${lat}`).join('|');

function offset(start, bearingDeg, meters) {
  const b = (bearingDeg * Math.PI) / 180;
  return [start[0] + (meters / 111320) * Math.cos(b),
          start[1] + (meters / (111320 * Math.cos((start[0] * Math.PI) / 180))) * Math.sin(b)];
}

// Hoofdmethode: loop naar een punt in één richting en kom terug over een andere weg.
// De terugweg krijgt versperringen op de heenweg, zodat BRouter een ander pad moet zoeken.
// Gemeten bij Beesd en Tricht: 0 tot 8% dubbel gelopen, tegen 23 tot 92% bij de kant-en-klare
// rondjes van BRouter. De lengte valt eerst te lang uit, daarom één of twee keer bijstellen.
async function loopWithDetour(start, targetM, bearing) {
  let reach = targetM / 2 / 1.5;
  let best = null;
  for (let pass = 0; pass < 3; pass++) {
    const outward = await brouter({ lonlats: lonlat([start, offset(start, bearing, reach)]) });
    const prep = prepareLine(outward);
    const radius = Math.round(Math.max(40, Math.min(250, prep.total / 10)));
    const nogos = [0.3, 0.5, 0.7].map((f) => {
      let i = 0;
      while (prep.cum[i] < prep.total * f) i++;
      return `${outward[i][1]},${outward[i][0]},${radius}`;
    }).join('|');
    const end = outward[outward.length - 1];
    let back;
    try {
      back = await brouter({ lonlats: lonlat([end, start]), nogos });
    } catch {
      back = await brouter({ lonlats: lonlat([end, start]), alternativeidx: '1' });
    }
    const line = [...outward, ...back.slice(1)];
    const meters = prepareLine(line).total;
    if (!best || Math.abs(meters - targetM) < Math.abs(best.meters - targetM)) best = { line, meters };
    if (Math.abs(meters - targetM) / targetM <= 0.1) break;
    reach = Math.max(200, (reach * targetM) / meters);
    await sleep(150);
  }
  return best.line;
}

// Tweede methode: het kant-en-klare rondje van BRouter. De afstandsparameter is een straal, geen lengte:
// begin op een zesde van de doelafstand en stel één keer bij.
async function roundTrip(start, targetM, direction) {
  const lonlats = `${start[1]},${start[0]}`;
  let radius = Math.round(targetM / 6);
  let line = await brouter({ lonlats, engineMode: '4', roundTripDistance: String(radius), direction: String(direction) });
  let meters = prepareLine(line).total;
  if (Math.abs(meters - targetM) / targetM > 0.15) {
    radius = Math.max(150, Math.round((radius * targetM) / meters));
    try {
      const second = await brouter({ lonlats, engineMode: '4', roundTripDistance: String(radius), direction: String(direction) });
      const m2 = prepareLine(second).total;
      if (Math.abs(m2 - targetM) < Math.abs(meters - targetM)) { line = second; meters = m2; }
    } catch { /* eerste poging blijft staan */ }
  }
  return line;
}

// Reservemethode: drie punten op een cirkel rond de start, zoals de oude versie van de app deed.
async function circleTrip(start, targetM, seed) {
  const radiusKm = (targetM / 1000 / (2 * Math.PI)) * 1.2;
  const base = (seed * 73) % 360;
  const pts = [0, 120, 240].map((a) => {
    const r = ((base + a) * Math.PI) / 180;
    return [start[0] + (radiusKm / 111) * Math.cos(r),
            start[1] + (radiusKm / (111 * Math.cos((start[0] * Math.PI) / 180))) * Math.sin(r)];
  });
  return brouter({ lonlats: lonlat([start, ...pts, start]) });
}

const DEADLINE_MS = 70000;

// Draait de taken met `size` tegelijk. Stopt met nieuwe taken na de tijdslimiet.
async function inBatches(jobs, size, deadline, onProgress) {
  const ok = [];
  let failed = 0;
  let done = 0;
  for (let i = 0; i < jobs.length; i += size) {
    if (Date.now() > deadline) break;
    const results = await Promise.allSettled(jobs.slice(i, i + size).map((job) => job()));
    for (const r of results) {
      done++;
      onProgress?.(done, jobs.length);
      if (r.status === 'fulfilled') ok.push(r.value);
      else failed++;
    }
  }
  return { ok, failed };
}

// Geeft hooguit drie voorstellen, beste eerst.
// Gooit 'server' als de rekenserver niet antwoordt en 'geen-rondje' als er niets bruikbaars uitkomt.
// De server weigert veel verzoeken tegelijk, daarom twee richtingen tegelijk en niet meer.
export async function generateLoops(start, targetM, pois, libraryPreps, onProgress) {
  const deadline = Date.now() + DEADLINE_MS;
  const score = (lines) => lines.map((l) => scoreCandidate(l, targetM, pois, libraryPreps)).filter(Boolean);
  const bearings = [0, 60, 120, 180, 240, 300];
  const first = await inBatches(bearings.map((b) => () => loopWithDetour(start, targetM, b)), 2, deadline, onProgress);
  // Alles mislukt: de server is weg of weigert. Meer verzoeken sturen maakt dat alleen erger.
  if (!first.ok.length && first.failed) throw new Error('server');
  let scored = score(first.ok);
  if (scored.length < 2) {
    const second = await inBatches([45, 135, 225, 315].map((d) => () => roundTrip(start, targetM, d)), 2, deadline);
    scored = scored.concat(score(second.ok));
  }
  if (!scored.length) {
    const third = await inBatches([0, 1, 2].map((s) => () => circleTrip(start, targetM, s)), 2, deadline);
    scored = score(third.ok);
  }
  if (!scored.length) throw new Error('geen-rondje');
  return pickDistinct(scored, 3);
}
