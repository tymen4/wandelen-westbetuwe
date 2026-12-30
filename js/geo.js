// Rekenfuncties op coördinaten, zonder DOM. Punten zijn [lat, lng] in graden.

const R = 6371000;
const rad = (d) => (d * Math.PI) / 180;

export function haversine(a, b) {
  const dLat = rad(b[0] - a[0]);
  const dLng = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Maakt een lijn klaar voor herhaald zoeken: platte coördinaten in meters en de afstand langs de lijn.
export function prepareLine(line) {
  const lat0 = line[0][0];
  const kx = R * Math.cos(rad(lat0));
  const xs = line.map((p) => rad(p[1]) * kx);
  const ys = line.map((p) => rad(p[0]) * R);
  const cum = [0];
  for (let i = 1; i < line.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]));
  }
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < xs.length; i++) {
    if (xs[i] < minX) minX = xs[i];
    if (xs[i] > maxX) maxX = xs[i];
    if (ys[i] < minY) minY = ys[i];
    if (ys[i] > maxY) maxY = ys[i];
  }
  return { line, xs, ys, cum, kx, total: cum[cum.length - 1], bbox: [minX, minY, maxX, maxY] };
}

function project(prep, p) {
  return [rad(p[1]) * prep.kx, rad(p[0]) * R];
}

// Dichtstbijzijnde punt op de lijn. Met fromM en toM zoekt hij alleen op dat stuk van de route.
// Met preferFrom kiest hij, als meerdere stukken ongeveer even dichtbij zijn (een pad dat heen en terug
// gelopen wordt, of begin en eind van een rondje), het eerste stuk vanaf die afstand langs de lijn.
// Geeft { dist, along, index, point } of null als het stuk leeg is.
const TIE_M = 10;
export function nearestOnLine(prep, p, fromM = -Infinity, toM = Infinity, preferFrom = null) {
  const [px, py] = project(prep, p);
  const { xs, ys, cum } = prep;
  let best = null;
  const hits = [];
  for (let i = 0; i < xs.length - 1; i++) {
    if (cum[i + 1] < fromM || cum[i] > toM) continue;
    const dx = xs[i + 1] - xs[i];
    const dy = ys[i + 1] - ys[i];
    const d2 = dx * dx + dy * dy;
    let t = d2 === 0 ? 0 : ((px - xs[i]) * dx + (py - ys[i]) * dy) / d2;
    t = Math.max(0, Math.min(1, t));
    const dist = Math.hypot(px - (xs[i] + t * dx), py - (ys[i] + t * dy));
    const hit = { dist, along: cum[i] + t * Math.sqrt(d2), index: i, t };
    if (preferFrom !== null) hits.push(hit);
    if (!best || dist < best.dist) best = hit;
  }
  if (!best) return null;
  if (preferFrom !== null) {
    let forward = null;
    for (const hit of hits) {
      if (hit.dist > best.dist + TIE_M || hit.along < preferFrom) continue;
      if (!forward || hit.along < forward.along) forward = hit;
    }
    if (forward) best = forward;
  }
  const a = prep.line[best.index];
  const b = prep.line[best.index + 1];
  best.point = [a[0] + (b[0] - a[0]) * best.t, a[1] + (b[1] - a[1]) * best.t];
  return best;
}

// Alle lijnstukken binnen het zoekvenster met hun afstand tot het punt. Voor wie zelf wil kiezen.
export function segmentHits(prep, p, fromM = -Infinity, toM = Infinity) {
  const [px, py] = project(prep, p);
  const { xs, ys, cum } = prep;
  const hits = [];
  for (let i = 0; i < xs.length - 1; i++) {
    if (cum[i + 1] < fromM || cum[i] > toM) continue;
    const dx = xs[i + 1] - xs[i];
    const dy = ys[i + 1] - ys[i];
    const d2 = dx * dx + dy * dy;
    let t = d2 === 0 ? 0 : ((px - xs[i]) * dx + (py - ys[i]) * dy) / d2;
    t = Math.max(0, Math.min(1, t));
    hits.push({ dist: Math.hypot(px - (xs[i] + t * dx), py - (ys[i] + t * dy)), along: cum[i] + t * Math.sqrt(d2), index: i, t });
  }
  return hits;
}

export function hitPoint(prep, hit) {
  const a = prep.line[hit.index];
  const b = prep.line[hit.index + 1];
  return [a[0] + (b[0] - a[0]) * hit.t, a[1] + (b[1] - a[1]) * hit.t];
}

// Punt op een afstand (in meters) langs de lijn.
export function pointAt(prep, along) {
  const { cum, line } = prep;
  if (along <= 0) return line[0];
  if (along >= prep.total) return line[line.length - 1];
  let i = 1;
  while (cum[i] < along) i++;
  const t = (along - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
  const a = line[i - 1];
  const b = line[i];
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

// Hoe dicht een POI bij de lijn moet liggen om bij de route te horen, per categorie, in meters.
export const POI_RANGE = {
  bank: 40, picknick: 40, eten: 150, boerderijwinkel: 150, toilet: 100, water: 100,
  uitzicht: 75, vogelhut: 75, molen: 150, kasteel: 150, fort: 150, kerk: 100, veer: 30, monument: 50, boom: 40, boomgaard: 100,
};

// Categorieën die tijdens het wandelen geen melding geven.
export const SILENT = new Set(['bank', 'picknick', 'toilet', 'water', 'monument']);

// POI's die bij de lijn horen, op volgorde van lopen. Elk POI één keer, op de eerste passage.
export function poisAlongLine(prep, pois) {
  const [minX, minY, maxX, maxY] = prep.bbox;
  const out = [];
  for (const poi of pois) {
    const range = POI_RANGE[poi.cat];
    if (!range) continue;
    const [x, y] = project(prep, [poi.lat, poi.lng]);
    if (x < minX - range || x > maxX + range || y < minY - range || y > maxY + range) continue;
    const near = firstPassage(prep, [poi.lat, poi.lng], range);
    if (near) out.push({ poi, along: near.along, dist: near.dist });
  }
  out.sort((a, b) => a.along - b.along);
  return out;
}

// Eerste keer dat de lijn binnen bereik van het punt komt (bij een lus langs dezelfde plek telt de eerste).
function firstPassage(prep, p, range) {
  const [px, py] = project(prep, p);
  const { xs, ys, cum } = prep;
  let best = null;
  for (let i = 0; i < xs.length - 1; i++) {
    const dx = xs[i + 1] - xs[i];
    const dy = ys[i + 1] - ys[i];
    const d2 = dx * dx + dy * dy;
    let t = d2 === 0 ? 0 : ((px - xs[i]) * dx + (py - ys[i]) * dy) / d2;
    t = Math.max(0, Math.min(1, t));
    const dist = Math.hypot(px - (xs[i] + t * dx), py - (ys[i] + t * dy));
    if (dist <= range) {
      if (!best || dist < best.dist) best = { dist, along: cum[i] + t * Math.sqrt(d2) };
    } else if (best) {
      break; // de lijn is het bereik weer uit: eerste passage is compleet
    }
  }
  return best;
}

export function formatKm(m) {
  if (m < 950) return `${Math.round(m / 10) * 10} m`;
  return `${(m / 1000).toFixed(1).replace('.', ',')} km`;
}

export function formatDuration(minutes) {
  // Onder de 5 minuten per minuut, anders staat er "c. 5 min" terwijl ze 20 m van het einde is
  const m = minutes < 5 ? Math.max(1, Math.round(minutes)) : Math.round(minutes / 5) * 5;
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${h} u ${rest}` : `${h} u`;
}

export const WALK_KMH = 4.5;
export const minutesFor = (meters) => (meters / 1000 / WALK_KMH) * 60;
