// Maakt rondjes van een gekozen afstand via de publieke BRouter-server en kiest de beste.

import { prepareLine } from './geo.js';
import { pickDistinct, scoreCandidate } from './score.js';

const BROUTER = 'https://brouter.de/brouter';
const PROFILE = 'hiking-beta';
const TIMEOUT_MS = 15000;

// `deadline` is het tijdstip waarop het hele zoeken klaar moet zijn: daarna wordt elk verzoek afgebroken.
async function brouter(params, deadline = Infinity) {
  const budget = Math.min(TIMEOUT_MS, deadline - Date.now());
  if (budget <= 0) throw new Error('tijd op');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), budget);
  try {
    const url = `${BROUTER}?${new URLSearchParams({ profile: PROFILE, alternativeidx: '0', format: 'geojson', ...params })}`;
    const res = await fetch(url, { signal: ctrl.signal });
    // 400 is een antwoord, geen storing: op deze plek ligt geen pad (water, buiten de kaart)
    if (res.status === 400) throw Object.assign(new Error('geen pad'), { noPath: true });
    if (!res.ok) throw new Error('BRouter ' + res.status);
    const data = await res.json();
    const coords = data.features?.[0]?.geometry?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) throw new Error('geen route');
    const line = coords.map((c) => [Math.round(Number(c?.[1]) * 1e5) / 1e5, Math.round(Number(c?.[0]) * 1e5) / 1e5]);
    // Vertrouw het antwoord niet blind: elke coördinaat moet een gewoon getal op aarde zijn
    if (!line.every(([lat, lng]) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) throw new Error('geen route');
    return line;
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
async function loopWithDetour(start, targetM, bearing, deadline) {
  let reach = targetM / 2 / 1.5;
  let best = null;
  // Elke poging kost twee verzoeken aan een publieke server: hooguit één keer bijstellen
  for (let pass = 0; pass < 2; pass++) {
    let line;
    try {
      line = await detour(start, bearing, reach, deadline);
    } catch (err) {
      if (best) break;          // een eerdere poging is bruikbaar: die gaat mee
      throw err;
    }
    const meters = prepareLine(line).total;
    if (!best || Math.abs(meters - targetM) < Math.abs(best.meters - targetM)) best = { line, meters };
    if (Math.abs(meters - targetM) / targetM <= 0.15) break;
    reach = Math.max(200, (reach * targetM) / meters);
    await sleep(150);
  }
  return best.line;
}

async function detour(start, bearing, reach, deadline) {
  const outward = await brouter({ lonlats: lonlat([start, offset(start, bearing, reach)]) }, deadline);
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
    back = await brouter({ lonlats: lonlat([end, start]), nogos }, deadline);
  } catch {
    back = await brouter({ lonlats: lonlat([end, start]), alternativeidx: '1' }, deadline);
  }
  return [...outward, ...back.slice(1)];
}

// Tweede methode: het kant-en-klare rondje van BRouter. De afstandsparameter is een straal, geen lengte:
// begin op een zesde van de doelafstand en stel één keer bij.
async function roundTrip(start, targetM, direction, deadline) {
  const lonlats = `${start[1]},${start[0]}`;
  let radius = Math.round(targetM / 6);
  let line = await brouter({ lonlats, engineMode: '4', roundTripDistance: String(radius), direction: String(direction) }, deadline);
  let meters = prepareLine(line).total;
  if (Math.abs(meters - targetM) / targetM > 0.15) {
    radius = Math.max(150, Math.round((radius * targetM) / meters));
    try {
      const second = await brouter({ lonlats, engineMode: '4', roundTripDistance: String(radius), direction: String(direction) }, deadline);
      const m2 = prepareLine(second).total;
      if (Math.abs(m2 - targetM) < Math.abs(meters - targetM)) { line = second; meters = m2; }
    } catch { /* eerste poging blijft staan */ }
  }
  return line;
}

// Reservemethode: drie punten op een cirkel rond de start, zoals de oude versie van de app deed.
async function circleTrip(start, targetM, seed, deadline) {
  const radiusKm = (targetM / 1000 / (2 * Math.PI)) * 1.2;
  const base = (seed * 73) % 360;
  const pts = [0, 120, 240].map((a) => {
    const r = ((base + a) * Math.PI) / 180;
    return [start[0] + (radiusKm / 111) * Math.cos(r),
            start[1] + (radiusKm / (111 * Math.cos((start[0] * Math.PI) / 180))) * Math.sin(r)];
  });
  return brouter({ lonlats: lonlat([start, ...pts, start]) });
}

const DEADLINE_MS = 60000;

// Draait de taken met `size` tegelijk. Stopt met nieuwe taken na de tijdslimiet of als `enough()` waar is.
async function inBatches(jobs, size, deadline, onBatch) {
  const ok = [];
  let failed = 0;
  for (let i = 0; i < jobs.length; i += size) {
    if (Date.now() > deadline) break;
    const results = await Promise.allSettled(jobs.slice(i, i + size).map((job) => job()));
    for (const r of results) {
      if (r.status === 'fulfilled') ok.push(r.value);
      else failed++;
    }
    if (onBatch && onBatch(ok, failed, Math.min(i + size, jobs.length), jobs.length) === 'stop') break;
  }
  return { ok, failed };
}

// Geeft hooguit drie voorstellen, beste eerst. Gooit:
//   'server'       de rekenserver antwoordt niet of weigert
//   'traag'        de tijd was op voordat er een bruikbaar rondje was
//   'geen-rondje'  de server antwoordde, maar hier is geen rondje van deze lengte
// De server is publiek en traag bij drukte: twee richtingen tegelijk, en stoppen zodra er drie goede zijn.
export async function generateLoops(start, targetM, pois, libraryPreps, onProgress, { deadlineMs = DEADLINE_MS } = {}) {
  const deadline = Date.now() + deadlineMs;
  const score = (lines) => lines.map((l) => scoreCandidate(l, targetM, pois, libraryPreps)).filter(Boolean);
  // Eerst drie richtingen ver uit elkaar, dan de drie ertussen
  const bearings = [0, 120, 240, 60, 180, 300];
  let serverDown = false;
  let noPath = 0;
  const job = (b) => () => loopWithDetour(start, targetM, b, deadline).catch((err) => { if (err && err.noPath) noPath++; throw err; });
  const first = await inBatches(bearings.map(job), 2, deadline, (ok, failed, done, total) => {
    onProgress?.(done, total);
    // De eerste twee allebei mislukt: de server is weg of weigert. Meer verzoeken maken dat alleen erger.
    if (!ok.length && failed >= 2) { serverDown = true; return 'stop'; }
    if (pickDistinct(score(ok), 3).length >= 3) return 'stop';
    return null;
  });
  if (serverDown) throw new Error(noPath >= 2 ? 'geen-rondje' : Date.now() > deadline ? 'traag' : 'server');
  let scored = score(first.ok);
  let answered = first.ok.length > 0;
  if (scored.length < 2 && Date.now() < deadline) {
    const second = await inBatches([45, 225].map((d) => () => roundTrip(start, targetM, d, deadline)), 2, deadline);
    scored = scored.concat(score(second.ok));
    answered = answered || second.ok.length > 0;
  }
  if (!scored.length && Date.now() < deadline) {
    const third = await inBatches([0, 1].map((n) => () => circleTrip(start, targetM, n, deadline)), 2, deadline);
    scored = score(third.ok);
    answered = answered || third.ok.length > 0;
  }
  if (!scored.length) throw new Error(Date.now() >= deadline ? 'traag' : answered ? 'geen-rondje' : 'server');
  return pickDistinct(scored, 3);
}
