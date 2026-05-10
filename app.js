// Wandelen in West Betuwe — main script

// === Kaart & tiles ===

const WEST_BETUWE_CENTER = [51.87, 5.22];
const DEFAULT_ZOOM = 12;

const map = L.map('map').setView(WEST_BETUWE_CENTER, DEFAULT_ZOOM);

L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
  maxZoom: 17,
  subdomains: 'abc',
  attribution: 'Kaart: © OpenTopoMap (CC-BY-SA) · Data: © OpenStreetMap contributors'
}).addTo(map);

// === Tabs ===

const tabExisting = document.getElementById('tab-existing');
const tabOwn = document.getElementById('tab-own');
const listExisting = document.getElementById('list-existing');
const listOwn = document.getElementById('list-own');

function showTab(which) {
  const showExisting = which === 'existing';
  tabExisting.classList.toggle('active', showExisting);
  tabOwn.classList.toggle('active', !showExisting);
  listExisting.classList.toggle('hidden', !showExisting);
  listOwn.classList.toggle('hidden', showExisting);
  const ctrls = document.getElementById('existing-controls');
  if (ctrls) ctrls.classList.toggle('hidden', !showExisting);
}

tabExisting.addEventListener('click', () => {
  if (typeof clearOwnSelection === 'function') { clearOwnSelection(); renderOwnList(); }
  showTab('existing');
});
tabOwn.addEventListener('click', () => showTab('own'));

// === Bestaande routes: list & geometry ===

// Dorpen in gemeente West Betuwe, benaderende middelpunt-coördinaten.
// Volgorde maakt niet uit — de nearest-match loopt ze alfabetisch af.
const WEST_BETUWE_VILLAGES = [
  { name: 'Acquoy',       lat: 51.901, lng: 5.177 },
  { name: 'Asperen',      lat: 51.880, lng: 5.108 },
  { name: 'Beesd',        lat: 51.894, lng: 5.188 },
  { name: 'Buurmalsen',   lat: 51.889, lng: 5.276 },
  { name: 'Deil',         lat: 51.901, lng: 5.250 },
  { name: 'Enspijk',      lat: 51.892, lng: 5.220 },
  { name: 'Est',          lat: 51.876, lng: 5.327 },
  { name: 'Geldermalsen', lat: 51.881, lng: 5.286 },
  { name: 'Gellicum',     lat: 51.864, lng: 5.197 },
  { name: 'Haaften',      lat: 51.815, lng: 5.193 },
  { name: 'Heesselt',     lat: 51.843, lng: 5.299 },
  { name: 'Hellouw',      lat: 51.821, lng: 5.162 },
  { name: 'Herwijnen',    lat: 51.828, lng: 5.137 },
  { name: 'Meteren',      lat: 51.900, lng: 5.307 },
  { name: 'Neerijnen',    lat: 51.845, lng: 5.243 },
  { name: 'Ophemert',     lat: 51.860, lng: 5.341 },
  { name: 'Opijnen',      lat: 51.838, lng: 5.267 },
  { name: 'Rhenoy',       lat: 51.872, lng: 5.191 },
  { name: 'Rumpt',        lat: 51.876, lng: 5.210 },
  { name: 'Spijk',        lat: 51.861, lng: 5.176 },
  { name: 'Tricht',       lat: 51.903, lng: 5.312 },
  { name: 'Tuil',         lat: 51.828, lng: 5.205 },
  { name: 'Varik',        lat: 51.849, lng: 5.306 },
  { name: 'Vuren',        lat: 51.821, lng: 5.102 },
  { name: 'Waardenburg',  lat: 51.822, lng: 5.242 }
];

function nearestVillage(lat, lng) {
  let best = null, bestDist = Infinity;
  for (const v of WEST_BETUWE_VILLAGES) {
    const d = haversine([lat, lng], [v.lat, v.lng]);
    if (d < bestDist) { bestDist = d; best = v; }
  }
  return best ? best.name : null;
}

function isRouteLoop(segments) {
  if (!segments || segments.length === 0) return false;
  const flat = segments.flat();
  if (flat.length < 2) return false;
  const first = flat[0], last = flat[flat.length - 1];
  return haversine(first, last) < 0.2; // < 200m = lus
}

function rebuildVillageOptions() {
  const select = document.getElementById('filter-village');
  if (!select) return;
  const current = select.value;
  const present = new Set();
  for (const r of existingRoutes) if (r.nearestVillage) present.add(r.nearestVillage);
  const list = Array.from(present).sort((a,b) => a.localeCompare(b, 'nl'));
  // Reset en herbouw
  select.innerHTML = '<option value="all">Alle dorpen</option>' +
    list.map(v => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join('');
  // Behoud eerdere keuze indien nog geldig
  if (current === 'all' || list.includes(current)) select.value = current;
  else select.value = 'all';
}

function buildDisplayName(route) {
  const raw = (route.name || '').trim();
  if (!raw || raw === '(naamloos)') {
    const where = route.nearestVillage ? ` bij ${route.nearestVillage}` : '';
    return `Wandelroute${where}`;
  }
  // Route heeft een echte naam — gebruik die.
  return raw;
}

// OSM relation ID voor gemeente West Betuwe.
// Overpass area-ID = 3600000000 + relation ID.
const WEST_BETUWE_AREA_ID = 3609172185;

const OVERPASS_MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.openstreetmap.ru/api/interpreter'
];

// Haalt alleen ECHTE wandelroutes op: route=hiking MET een name-tag.
// De name-eis sluit wandelknooppunten-segmenten uit (die hebben alleen een ref
// zoals "E11-E79", geen naam). route=foot is geskipt — dat is in OSM vaak stadspaden,
// geen recreatieve routes.
const ALL_ROUTES_QUERY = `
[out:json][timeout:120];
(
  rel["route"="hiking"]["name"](area:${WEST_BETUWE_AREA_ID});
  rel["route"="foot"]["name"](area:${WEST_BETUWE_AREA_ID});
)->.rs;
.rs out body;
way(r.rs)(area:${WEST_BETUWE_AREA_ID});
out geom;
`;

let existingRoutes = [];
let existingLayer = null;
let overpassLoaded = false;

// Endpoint-state voor de huidig geselecteerde route.
let currentFlatCoords = [];
let startMarker = null;
let endMarker = null;
let currentRoute = null;

// Overview-lijnen voor alle bestaande routes (Strava-achtige view).
let overviewLayers = new Map();  // id -> L.Polyline

async function overpassFetch(query) {
  const errors = [];
  for (const url of OVERPASS_MIRRORS) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        body: 'data=' + encodeURIComponent(query),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    } catch (err) {
      console.error('Overpass mirror failed', url, err);
      errors.push(`${new URL(url).host}: ${err.message}`);
    }
  }
  const e = new Error('Alle Overpass-mirrors gefaald');
  e.details = errors;
  throw e;
}

async function loadExistingRoutes() {
  const cached = loadAllRoutesCache();
  if (isAllRoutesCacheFresh(cached)) {
    existingRoutes = cached.data;
    overpassLoaded = true;
    afterRoutesLoaded();
    return;
  }

  listExisting.textContent = 'Routes worden geladen…';
  try {
    const data = await overpassFetch(ALL_ROUTES_QUERY);
    existingRoutes = parseAllRoutes(data);
    overpassLoaded = true;
    saveAllRoutesCache(existingRoutes);
    afterRoutesLoaded();
  } catch (err) {
    overpassLoaded = true;
    if (cached) {
      existingRoutes = cached.data;
      afterRoutesLoaded();
      const banner = document.createElement('div');
      banner.className = 'stale-banner';
      banner.textContent = 'Let op: routes konden niet ververst worden. Je ziet de laatst opgeslagen lijst.';
      listExisting.parentElement.insertBefore(banner, listExisting);
      return;
    }
    const details = (err.details || [err.message])
      .map((e) => `<li>${escapeHtml(e)}</li>`).join('');
    listExisting.innerHTML =
      '<p class="error">Routes konden niet worden geladen.</p>' +
      `<ul class="error-details">${details}</ul>` +
      '<button id="retry-existing">Opnieuw proberen</button>';
    document.getElementById('retry-existing').addEventListener('click', loadExistingRoutes);
  }
}

function afterRoutesLoaded() {
  drawAllRoutesOverview();
  rebuildVillageOptions();
  renderExistingList();
  // Reset filter-inputs naar default zodat JS- en DOM-state synchroon zijn.
  const minEl = document.getElementById('filter-min-km');
  const maxEl = document.getElementById('filter-max-km');
  if (minEl) minEl.value = '';
  if (maxEl) maxEl.value = '';
}

function parseAllRoutes(data) {
  // Eerste pass: bouw een map van way-id naar geometrie.
  const wayGeoms = new Map();
  for (const el of data.elements) {
    if (el.type === 'way' && Array.isArray(el.geometry) && el.geometry.length > 1) {
      wayGeoms.set(el.id, el.geometry.map(pt => [pt.lat, pt.lon]));
    }
  }

  // Tweede pass: voor elke relatie, verzamel geometrie van de ways die binnen WB liggen.
  const routes = [];
  const seen = new Set();
  for (const el of data.elements) {
    if (el.type !== 'relation' || seen.has(el.id)) continue;
    seen.add(el.id);

    const tags = el.tags || {};
    const segments = [];
    if (Array.isArray(el.members)) {
      for (const m of el.members) {
        if (m.type === 'way' && wayGeoms.has(m.ref)) {
          segments.push(wayGeoms.get(m.ref));
        }
      }
    }
    if (segments.length === 0) continue; // route heeft geen geometrie binnen WB

    const distanceKm = computeSegmentsLengthKm(segments);
    // Skip routes korter dan 2 km — dat zijn geen serieuze wandelroutes.
    if (distanceKm != null && distanceKm < 2.0) continue;
    const isLoop = isRouteLoop(segments);
    const flat = segments.flat();
    const village = flat.length ? nearestVillage(flat[0][0], flat[0][1]) : null;
    const rawName = tags.name || tags.ref || '(naamloos)';
    const route = {
      id: el.id,
      name: rawName,
      segments,
      distanceKm,
      isLoop,
      nearestVillage: village,
      displayName: ''
    };
    route.displayName = buildDisplayName(route);
    routes.push(route);
  }
  return routes;
}

function computeSegmentsLengthKm(segments) {
  let total = 0;
  for (const seg of segments) {
    for (let i = 1; i < seg.length; i++) {
      total += haversine(seg[i - 1], seg[i]);
    }
  }
  return Math.round(total * 10) / 10;
}

function haversine(a, b) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b[0] - a[0]);
  const dLon = toRad(b[1] - a[1]);
  const lat1 = toRad(a[0]);
  const lat2 = toRad(b[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// === Bestaande routes: selectie & endpoints ===

let selectedExistingId = null;

function renderExistingList() {
  if (existingRoutes.length === 0) {
    listExisting.innerHTML = '<p class="meta">Geen wandelroutes gevonden in deze regio. Probeer later opnieuw.</p>';
    return;
  }
  listExisting.innerHTML = '';
  for (const r of filteredSortedExistingRoutes()) {
    const div = document.createElement('div');
    div.className = 'list-item' + (r.id === selectedExistingId ? ' selected' : '');
    div.setAttribute('data-route-id', r.id);
    const parts = [];
    if (r.distanceKm != null) parts.push(`${r.distanceKm} km`);
    if (r.isLoop === true) parts.push('rondje');
    else if (r.isLoop === false) parts.push('lineair');
    if (r.nearestVillage) parts.push(r.nearestVillage);
    const metaText = parts.join(' · ');
    div.innerHTML = `<strong>${escapeHtml(r.displayName || r.name)}</strong>` +
      `<br><span class="meta">${escapeHtml(metaText)}</span>`;
    div.addEventListener('click', () => selectExistingRoute(r));
    listExisting.appendChild(div);
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]);
}

function selectExistingRoute(route) {
  clearRouteLayers();
  selectedExistingId = route.id;
  currentRoute = route;
  renderExistingList();
  hideOverviewLayer(route.id);
  if (!route.segments || route.segments.length === 0) return;
  showRouteWithEndpoints(route);
}

function clearRouteLayers() {
  // Lees de vorige selectie voordat we 'm wissen, zodat we de juiste overview-lijn terugzetten.
  const previousId = selectedExistingId;
  if (existingLayer) { existingLayer.remove(); existingLayer = null; }
  if (startMarker) { startMarker.remove(); startMarker = null; }
  if (endMarker) { endMarker.remove(); endMarker = null; }
  if (previousId != null) showOverviewLayer(previousId);
  selectedExistingId = null;
  currentFlatCoords = [];
  currentRoute = null;
}

function showRouteWithEndpoints(route) {
  currentFlatCoords = route.segments.flat();
  if (currentFlatCoords.length < 2) return;

  // Teken altijd de volledige route.
  existingLayer = L.polyline(route.segments, { color: '#ff1744', weight: 5 }).addTo(map);
  map.fitBounds(existingLayer.getBounds(), { padding: [30, 30] });

  const startIcon = L.divIcon({
    className: 'endpoint-marker endpoint-start',
    html: 'S',
    iconSize: [24, 24],
    iconAnchor: [12, 12]
  });
  const endIcon = L.divIcon({
    className: 'endpoint-marker endpoint-end',
    html: 'E',
    iconSize: [24, 24],
    iconAnchor: [12, 12]
  });

  const startPos = currentFlatCoords[0];
  const endPos = currentFlatCoords[currentFlatCoords.length - 1];
  startMarker = L.marker(startPos, { draggable: true, icon: startIcon }).addTo(map);
  endMarker = L.marker(endPos, { draggable: true, icon: endIcon }).addTo(map);
  // Snap pas als de gebruiker loslaat — niet tijdens het slepen (voorkomt dubbelbeeld).
  startMarker.on('dragend', (e) => snapMarkerToRoute(e.target));
  endMarker.on('dragend', (e) => snapMarkerToRoute(e.target));
}

function snapMarkerToRoute(marker) {
  if (currentFlatCoords.length === 0) return;
  const latlng = marker.getLatLng();
  const target = [latlng.lat, latlng.lng];
  let best = currentFlatCoords[0];
  let bestDist = Infinity;
  for (const c of currentFlatCoords) {
    const d = haversine(c, target);
    if (d < bestDist) { bestDist = d; best = c; }
  }
  marker.setLatLng(best);
}

loadExistingRoutes();

// === Bestaande routes: zoeken, sorteren en filters ===

let searchQuery = '';
let sortMode = 'name';

// === Bestaande routes: filters ===

let filterShape = 'all';      // 'all' | 'loop' | 'linear'
let filterVillage = 'all';    // 'all' | <dorpnaam>
let filterMinKm = null;
let filterMaxKm = null;

function filteredSortedExistingRoutes() {
  const q = searchQuery.trim().toLocaleLowerCase('nl');
  let out = existingRoutes.slice();

  if (q) {
    out = out.filter(r => {
      const n = (r.displayName || r.name || '').toLocaleLowerCase('nl');
      const v = (r.nearestVillage || '').toLocaleLowerCase('nl');
      return n.includes(q) || v.includes(q);
    });
  }

  if (filterShape === 'loop')   out = out.filter(r => r.isLoop === true);
  if (filterShape === 'linear') out = out.filter(r => r.isLoop === false);

  if (filterVillage !== 'all') out = out.filter(r => r.nearestVillage === filterVillage);

  if (filterMinKm != null) out = out.filter(r => r.distanceKm != null && r.distanceKm >= filterMinKm);
  if (filterMaxKm != null) out = out.filter(r => r.distanceKm != null && r.distanceKm <= filterMaxKm);

  // Sorteren
  if (sortMode === 'name') {
    out.sort((a,b) => (a.displayName || a.name).localeCompare(b.displayName || b.name, 'nl'));
  } else {
    const sign = sortMode === 'dist-asc' ? 1 : -1;
    out.sort((a,b) => {
      const ad = a.distanceKm ?? Infinity;
      const bd = b.distanceKm ?? Infinity;
      return (ad - bd) * sign;
    });
  }
  return out;
}

document.getElementById('search-existing').addEventListener('input', (e) => {
  searchQuery = e.target.value;
  renderExistingList();
});
document.getElementById('sort-existing').addEventListener('change', (e) => {
  sortMode = e.target.value;
  renderExistingList();
});
document.getElementById('filter-shape').addEventListener('change', (e) => {
  filterShape = e.target.value; renderExistingList();
});
document.getElementById('filter-village').addEventListener('change', (e) => {
  filterVillage = e.target.value; renderExistingList();
});
document.getElementById('filter-min-km').addEventListener('input', (e) => {
  const v = parseFloat(e.target.value);
  filterMinKm = Number.isFinite(v) ? v : null;
  renderExistingList();
});
document.getElementById('filter-max-km').addEventListener('input', (e) => {
  const v = parseFloat(e.target.value);
  filterMaxKm = Number.isFinite(v) ? v : null;
  renderExistingList();
});

// === Bestaande routes: caching ===

const ALL_ROUTES_CACHE_KEY = 'wwb-all-routes-cache-v3';
const ALL_ROUTES_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 uur

function loadAllRoutesCache() {
  try {
    const raw = localStorage.getItem(ALL_ROUTES_CACHE_KEY);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    if (!obj || !obj.timestamp || !Array.isArray(obj.data)) return null;
    return obj;
  } catch { return null; }
}

function saveAllRoutesCache(data) {
  try {
    localStorage.setItem(ALL_ROUTES_CACHE_KEY, JSON.stringify({ timestamp: Date.now(), data }));
  } catch (err) {
    console.warn('Kan routes-cache niet opslaan', err);
  }
}

function isAllRoutesCacheFresh(entry) {
  return entry && (Date.now() - entry.timestamp) < ALL_ROUTES_CACHE_TTL_MS;
}

// === Bestaande routes: overview-overlay ===

function clearOverviewLayers() {
  for (const layer of overviewLayers.values()) layer.remove();
  overviewLayers.clear();
}

function drawAllRoutesOverview() {
  clearOverviewLayers();
  for (const r of existingRoutes) {
    if (!r.segments || r.segments.length === 0) continue;
    const layer = L.polyline(r.segments, {
      color: '#e65100',       // fel oranje — steekt af tegen topo-kaart
      weight: 5,
      opacity: 0.85,
      className: 'route-overview'
    }).addTo(map);
    layer.on('click', () => selectExistingRoute(r));
    layer.on('mouseover', () => layer.setStyle({ weight: 7, opacity: 1 }));
    layer.on('mouseout', () => {
      if (r.id !== selectedExistingId) layer.setStyle({ weight: 5, opacity: 0.85 });
    });
    overviewLayers.set(r.id, layer);
  }
}

function hideOverviewLayer(id) {
  const layer = overviewLayers.get(id);
  if (layer) layer.setStyle({ opacity: 0, weight: 0 });
}

function showOverviewLayer(id) {
  const layer = overviewLayers.get(id);
  if (layer) layer.setStyle({ opacity: 0.85, weight: 5 });
}

// === Eigen routes: opslag (localStorage + migratie) ===

const STORAGE_KEY = 'wandelen-westbetuwe-routes';
let ownRoutes = [];
let ownLayers = [];  // vervangt ownMarkers Map; bevat markers én dashed lines
let ownStartMarkers = new Map();  // id -> L.Marker voor de start (voor popup-open bij selectie)
let selectedOwnId = null;
let selectedOwnPathLayer = null;

function loadOwnRoutes() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    ownRoutes = arr.map(migrateRoute);
  } catch (err) {
    console.error('Kon eigen routes niet lezen', err);
    ownRoutes = [];
  }
}

function migrateRoute(r) {
  let migrated;
  if (r.start && r.end) {
    migrated = {
      ...r,
      path: r.path ?? null,
      elevation: r.elevation ?? null,
      ascentM: r.ascentM ?? 0,
      mode: r.mode ?? (r.path ? 'planned' : 'logged')
    };
  } else {
    const point = { lat: r.lat, lng: r.lng, address: r.address || '' };
    migrated = {
      id: r.id,
      name: r.name,
      date: r.date || '',
      distanceKm: r.distanceKm ?? null,
      note: r.note || '',
      start: point,
      end: point,
      path: r.path ?? null,
      elevation: r.elevation ?? null,
      ascentM: r.ascentM ?? 0,
      mode: r.mode ?? 'logged',
      createdAt: r.createdAt || r.id
    };
  }
  // Markeer voor async backfill als de route geplanned hoort te zijn maar geen path heeft
  if (migrated.mode === 'planned' && !migrated.path && migrated.start && migrated.end) {
    migrated._needsBackfill = true;
  }
  return migrated;
}

async function backfillMissingPaths() {
  const todo = ownRoutes.filter(r => r._needsBackfill);
  if (todo.length === 0) return;
  console.log(`Backfill: ${todo.length} planned routes zonder pad`);
  for (const r of todo) {
    try {
      const isLoop = r.start.lat === r.end.lat && r.start.lng === r.end.lng;
      let result;
      if (isLoop) {
        const km = r.distanceKm || 5;
        result = await brouterRoundTrip(r.start, km, 0);
      } else {
        result = await brouterPointToPoint(r.start, r.end);
      }
      r.path = result.path;
      r.elevation = result.elevation;
      r.ascentM = result.ascentM;
    } catch (err) {
      console.warn(`Backfill voor "${r.name}" mislukt:`, err.message);
    }
    delete r._needsBackfill;
    saveOwnRoutes();
    renderOwnMarkers();
    await new Promise(res => setTimeout(res, 500));
  }
}

function saveOwnRoutes() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(ownRoutes));
}

// === Wandeltijd-schatting (Naismith) ===
function estimateWalkingMinutes(km, ascentM = 0) {
  // 5 km/u op vlak terrein + 1 uur extra per 600m stijging
  if (!km || km <= 0) return 0;
  return Math.round(km * 12 + (ascentM || 0) / 10);
}

function formatDuration(minutes) {
  if (!minutes || minutes <= 0) return '';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  if (m === 0) return `${h} u`;
  return `${h} u ${m} min`;
}

// === Eigen routes: lijst & markers ===

function renderOwnList() {
  listOwn.innerHTML = '';

  const buttonRow = document.createElement('div');
  buttonRow.className = 'own-buttons';
  const addBtn = document.createElement('button');
  addBtn.id = 'add-own';
  addBtn.textContent = '+ Nieuwe route';
  addBtn.addEventListener('click', openModeChooser);
  buttonRow.appendChild(addBtn);

  const exportAllBtn = document.createElement('button');
  exportAllBtn.id = 'export-all';
  exportAllBtn.textContent = 'Alles exporteren (GPX)';
  exportAllBtn.addEventListener('click', exportAllRoutesGpx);
  buttonRow.appendChild(exportAllBtn);

  listOwn.appendChild(buttonRow);

  if (ownRoutes.length === 0) {
    const p = document.createElement('p');
    p.className = 'meta';
    p.innerHTML = 'Hier komen jouw eigen wandelingen. Maak er één door op <strong>+ Nieuwe route</strong> te klikken.';
    listOwn.appendChild(p);
    return;
  }

  for (const r of ownRoutes) {
    const div = document.createElement('div');
    div.className = 'list-item' + (r.id === selectedOwnId ? ' selected' : '');
    div.innerHTML =
      `<strong>${escapeHtml(r.name)}</strong><br>` +
      `<span class="meta">${r.date || ''} · ${r.distanceKm ?? '?'} km${
        r.distanceKm ? ` · ~${formatDuration(estimateWalkingMinutes(r.distanceKm, r.ascentM))}` : ''
      } · ${escapeHtml(r.start.address || '')}</span><br>` +
      `<button class="edit-own" data-id="${r.id}">Bewerk</button> ` +
      `<button class="reverse-own" data-id="${r.id}">Omdraaien</button> ` +
      `<button class="gpx-own" data-id="${r.id}">GPX</button> ` +
      `<button class="delete-own" data-id="${r.id}">Verwijder</button>`;
    div.addEventListener('click', (e) => {
      if (e.target.tagName === 'BUTTON') return;
      selectOwnRoute(r);
    });
    listOwn.appendChild(div);
  }
  listOwn.querySelectorAll('.edit-own').forEach(btn => btn.addEventListener('click', (e) => {
    e.stopPropagation();
    startEditOwnRoute(Number(btn.dataset.id));
  }));
  listOwn.querySelectorAll('.gpx-own').forEach(btn => btn.addEventListener('click', (e) => {
    e.stopPropagation();
    exportRouteGpx(Number(btn.dataset.id));
  }));
  listOwn.querySelectorAll('.reverse-own').forEach(btn => btn.addEventListener('click', (e) => {
    e.stopPropagation();
    reverseOwnRoute(Number(btn.dataset.id));
  }));
  listOwn.querySelectorAll('.delete-own').forEach(btn => btn.addEventListener('click', (e) => {
    e.stopPropagation();
    deleteOwnRoute(Number(btn.dataset.id));
  }));
}

function renderOwnMarkers() {
  for (const layer of ownLayers) layer.remove();
  ownLayers = [];
  ownStartMarkers.clear();
  const startIcon = L.divIcon({ className:'endpoint-marker endpoint-start', html:'S', iconSize:[24,24], iconAnchor:[12,12] });
  const endIcon   = L.divIcon({ className:'endpoint-marker endpoint-end',   html:'E', iconSize:[24,24], iconAnchor:[12,12] });
  for (const r of ownRoutes) {
    // Teken het volledige pad (indien aanwezig) als een permanente lichtblauwe lijn.
    // Bij selectie wordt er een dikkere variant bovenop getekend door selectOwnRoute.
    if (r.path && r.path.length > 1) {
      const pathLayer = L.polyline(r.path, { color: '#ff1744', weight: 3, opacity: 0.7 }).addTo(map);
      pathLayer.on('click', () => selectOwnRoute(r));
      ownLayers.push(pathLayer);
    }
    const sm = L.marker([r.start.lat, r.start.lng], { icon: startIcon }).addTo(map);
    sm.bindPopup(`<strong>${escapeHtml(r.name)}</strong><br>${
      r.distanceKm ? `${r.distanceKm} km · ~${formatDuration(estimateWalkingMinutes(r.distanceKm, r.ascentM))}<br>` : ''
    }start: ${escapeHtml(r.start.address||'')}`);
    ownLayers.push(sm);
    ownStartMarkers.set(r.id, sm);
    const sameSpot = r.end.lat === r.start.lat && r.end.lng === r.start.lng;
    if (!sameSpot) {
      const em = L.marker([r.end.lat, r.end.lng], { icon: endIcon }).addTo(map);
      em.bindPopup(`<strong>${escapeHtml(r.name)}</strong><br>${
        r.distanceKm ? `${r.distanceKm} km · ~${formatDuration(estimateWalkingMinutes(r.distanceKm, r.ascentM))}<br>` : ''
      }eind: ${escapeHtml(r.end.address||'')}`);
      ownLayers.push(em);
      // Alleen een dashed line tekenen als er geen echt path is.
      if (!r.path || r.path.length < 2) {
        const line = L.polyline([[r.start.lat, r.start.lng],[r.end.lat, r.end.lng]], { color:'#ff1744', weight:2, dashArray:'6 6' }).addTo(map);
        ownLayers.push(line);
      }
    }
  }
}

function clearOwnSelection() {
  if (selectedOwnPathLayer) { selectedOwnPathLayer.remove(); selectedOwnPathLayer = null; }
  selectedOwnId = null;
  renderElevationProfile(null, null);
}

function selectOwnRoute(route) {
  if (selectedOwnPathLayer) { selectedOwnPathLayer.remove(); selectedOwnPathLayer = null; }
  selectedOwnId = route.id;
  // Teken path als beschikbaar
  if (route.path && route.path.length > 1) {
    selectedOwnPathLayer = L.polyline(route.path, { color:'#d50000', weight:5, opacity:0.95 }).addTo(map);
    map.fitBounds(selectedOwnPathLayer.getBounds().pad(0.2));
  } else {
    map.setView([route.start.lat, route.start.lng], 15);
  }
  // Highlight list-item
  renderOwnList();
  // Toon hoogteprofiel voor deze route (alleen als form niet open is)
  if (formOverlay.classList.contains('hidden')) {
    renderElevationProfile(route.path, route.elevation);
  }
  // Open popup
  const marker = ownStartMarkers.get(route.id);
  if (marker) marker.openPopup();
}

function deleteOwnRoute(id) {
  const r = ownRoutes.find(x => x.id === id);
  if (!r) return;
  if (!confirm(`Weet je zeker dat je "${r.name}" wilt verwijderen?`)) return;
  ownRoutes = ownRoutes.filter(x => x.id !== id);
  saveOwnRoutes();
  renderOwnList();
  renderOwnMarkers();
}

function reverseOwnRoute(id) {
  const r = ownRoutes.find(x => x.id === id);
  if (!r) return;
  if (r.path && r.path.length > 1) r.path.reverse();
  if (r.elevation && r.elevation.length > 1) {
    r.elevation.reverse();
    r.ascentM = sumPositiveDeltas(r.elevation);
  }
  [r.start, r.end] = [r.end, r.start];
  saveOwnRoutes();
  renderOwnList();
  renderOwnMarkers();
  if (selectedOwnId === id) selectOwnRoute(r);
}

loadOwnRoutes();
renderOwnList();
renderOwnMarkers();
backfillMissingPaths();

// Som alleen positieve hoogteverschillen tussen opeenvolgende punten.
// Wordt zowel gebruikt door brouterRoute als door GPX-import en migratie.
function sumPositiveDeltas(arr) {
  if (!Array.isArray(arr) || arr.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < arr.length; i++) {
    const d = arr[i] - arr[i - 1];
    if (d > 0) total += d;
  }
  return Math.round(total);
}

// === Hoogteprofiel ===

const elevDetails = document.getElementById('elevation-profile');
const elevContainer = document.getElementById('elevation-svg-container');
const elevMeta = document.getElementById('elevation-meta');
let elevHoverMarker = null;
let elevCurrentPath = null;  // referentie naar pad voor hover-mapping

function renderElevationProfile(path, elevation) {
  if (elevHoverMarker) { elevHoverMarker.remove(); elevHoverMarker = null; }
  elevCurrentPath = null;
  if (!elevation || elevation.length < 2 || !path || path.length !== elevation.length) {
    elevDetails.hidden = true;
    elevContainer.innerHTML = '';
    elevMeta.textContent = '';
    return;
  }
  elevDetails.hidden = false;
  elevCurrentPath = path;

  // Cumulatieve afstand per punt
  const distKm = [0];
  for (let i = 1; i < path.length; i++) {
    distKm.push(distKm[i - 1] + haversine(path[i - 1], path[i]) / 1000);
  }
  const totalKm = distKm[distKm.length - 1];

  if (totalKm === 0) {
    elevDetails.hidden = true;
    elevContainer.innerHTML = '';
    elevMeta.textContent = '';
    return;
  }

  const minEle = Math.min(...elevation);
  const maxEle = Math.max(...elevation);
  const eleRange = Math.max(maxEle - minEle, 1);

  // Stijging / daling
  let ascent = 0, descent = 0;
  for (let i = 1; i < elevation.length; i++) {
    const d = elevation[i] - elevation[i - 1];
    if (d > 0) ascent += d; else descent += -d;
  }

  // SVG dimensies — viewBox 1000x120, padding voor labels
  const W = 1000, H = 120;
  const PAD_L = 40, PAD_R = 8, PAD_T = 8, PAD_B = 18;
  const innerW = W - PAD_L - PAD_R;
  const innerH = H - PAD_T - PAD_B;

  const xFor = i => PAD_L + (distKm[i] / totalKm) * innerW;
  const yFor = e => PAD_T + (1 - (e - minEle) / eleRange) * innerH;

  // Polyline-path: lijn boven, gesloten naar onder voor vulling
  let d = `M ${xFor(0).toFixed(1)} ${yFor(elevation[0]).toFixed(1)}`;
  for (let i = 1; i < elevation.length; i++) {
    d += ` L ${xFor(i).toFixed(1)} ${yFor(elevation[i]).toFixed(1)}`;
  }
  d += ` L ${(PAD_L + innerW).toFixed(1)} ${(H - PAD_B).toFixed(1)}`;
  d += ` L ${PAD_L.toFixed(1)} ${(H - PAD_B).toFixed(1)} Z`;

  // X-as labels (4 stuks)
  const xLabels = [];
  for (let n = 0; n <= 3; n++) {
    const km = (totalKm * n) / 3;
    const x = PAD_L + (km / totalKm) * innerW;
    xLabels.push(`<text class="profile-label" x="${x.toFixed(1)}" y="${H - 4}" text-anchor="middle">${km.toFixed(1)} km</text>`);
  }

  elevContainer.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
      <path class="profile-line" d="${d}"/>
      <line class="profile-axis" x1="${PAD_L}" y1="${PAD_T}" x2="${PAD_L}" y2="${H - PAD_B}"/>
      <line class="profile-axis" x1="${PAD_L}" y1="${H - PAD_B}" x2="${W - PAD_R}" y2="${H - PAD_B}"/>
      <text class="profile-label" x="${PAD_L - 4}" y="${PAD_T + 8}" text-anchor="end">${Math.round(maxEle)} m</text>
      <text class="profile-label" x="${PAD_L - 4}" y="${H - PAD_B}" text-anchor="end">${Math.round(minEle)} m</text>
      ${xLabels.join('')}
      <line class="profile-cursor" id="profile-cursor" x1="0" y1="${PAD_T}" x2="0" y2="${H - PAD_B}" style="display:none"/>
      <rect id="profile-overlay" x="${PAD_L}" y="${PAD_T}" width="${innerW}" height="${innerH}" fill="transparent" style="cursor:crosshair"/>
    </svg>
  `;

  const mins = estimateWalkingMinutes(totalKm, ascent);
  elevMeta.innerHTML = `↑ ${Math.round(ascent)} m &nbsp; ↓ ${Math.round(descent)} m &nbsp; ~${formatDuration(mins)}`;

  const overlay = elevContainer.querySelector('#profile-overlay');
  const cursor = elevContainer.querySelector('#profile-cursor');
  if (!overlay || !cursor) return;

  function showAt(svgX) {
    // svgX is in viewBox-coordinates (0..W); zoek dichtstbijzijnde index
    const xRel = (svgX - PAD_L) / innerW;
    const targetKm = xRel * totalKm;
    let bestIdx = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < distKm.length; i++) {
      const diff = Math.abs(distKm[i] - targetKm);
      if (diff < bestDiff) { bestDiff = diff; bestIdx = i; }
    }
    const cx = xFor(bestIdx);
    cursor.style.display = '';
    cursor.setAttribute('x1', cx);
    cursor.setAttribute('x2', cx);
    const [lat, lng] = path[bestIdx];
    if (elevHoverMarker) elevHoverMarker.remove();
    elevHoverMarker = L.circleMarker([lat, lng], {
      radius: 6, color: '#d50000', fillColor: '#d50000', fillOpacity: 0.9, weight: 2
    }).addTo(map);
  }

  function hide() {
    cursor.style.display = 'none';
    if (elevHoverMarker) { elevHoverMarker.remove(); elevHoverMarker = null; }
  }

  function eventToSvgX(ev) {
    const rect = overlay.getBoundingClientRect();
    const clientX = ev.touches ? ev.touches[0].clientX : ev.clientX;
    const ratio = (clientX - rect.left) / rect.width;
    return PAD_L + ratio * innerW;
  }

  overlay.addEventListener('mousemove', ev => showAt(eventToSvgX(ev)));
  overlay.addEventListener('mouseleave', hide);
  overlay.addEventListener('touchmove', ev => { ev.preventDefault(); showAt(eventToSvgX(ev)); }, { passive: false });
  overlay.addEventListener('touchend', hide);
}

// === POI's ===

const POI_FILTERS_KEY = 'poi-filters';
const ALL_POI_CATS = ['benches', 'drinking', 'viewpoints', 'shelters', 'churches', 'monuments'];

let poiFilters = loadPoiFilters();
const poiCache = new Map();         // routeId -> {benches, drinking, viewpoints, shelters, churches, monuments}
let poiLayer = null;                // L.layerGroup met huidige markers
let poiCurrentRouteId = null;
let poiLoading = false;

function loadPoiFilters() {
  try {
    const raw = localStorage.getItem(POI_FILTERS_KEY);
    if (!raw) return new Set(ALL_POI_CATS);
    const arr = JSON.parse(raw);
    return new Set(arr.filter(c => ALL_POI_CATS.includes(c)));
  } catch {
    return new Set(ALL_POI_CATS);
  }
}

function savePoiFilters() {
  try { localStorage.setItem(POI_FILTERS_KEY, JSON.stringify([...poiFilters])); }
  catch (err) { console.warn('Kon POI-filters niet opslaan', err); }
}

function updatePoiBadge() {
  const badge = document.getElementById('poi-count');
  if (badge) badge.textContent = `(${poiFilters.size}/${ALL_POI_CATS.length})`;
}

function initPoiCheckboxes() {
  const panel = document.getElementById('poi-panel');
  if (!panel) return;
  for (const input of panel.querySelectorAll('input[type="checkbox"]')) {
    const cat = input.dataset.cat;
    input.checked = poiFilters.has(cat);
    input.addEventListener('change', () => {
      if (input.checked) poiFilters.add(cat); else poiFilters.delete(cat);
      savePoiFilters();
      updatePoiBadge();
      renderPoiMarkers();   // toggle, geen fetch — gedefinieerd in Task 6
    });
  }
  updatePoiBadge();
}
initPoiCheckboxes();

// Knop opent/sluit paneel
(function initPoiToggle() {
  const btn = document.getElementById('poi-toggle');
  const panel = document.getElementById('poi-panel');
  if (!btn || !panel) return;
  btn.addEventListener('click', () => {
    const open = !panel.classList.contains('hidden');
    panel.classList.toggle('hidden', open);
    btn.setAttribute('aria-expanded', String(!open));
    if (!open) ensurePoisForCurrentRoute();   // gedefinieerd in Task 5
  });
})();

function getCurrentSelectedRoute() {
  if (selectedOwnId != null) {
    return ownRoutes.find(r => r.id === selectedOwnId) || null;
  }
  if (selectedExistingId != null) {
    const r = existingRoutes.find(r => r.id === selectedExistingId);
    if (!r) return null;
    // Bestaande Overpass-routes hebben segments; we bouwen één path
    const path = r.segments ? r.segments.flat() : null;
    return path ? { id: r.id, path } : null;
  }
  return null;
}

function samplePoiTrack(path, maxPoints = 300) {
  if (!path || path.length === 0) return [];
  if (path.length <= maxPoints) return path.slice();
  const step = Math.ceil(path.length / maxPoints);
  return path.filter((_, i) => i % step === 0);
}

function buildPoiOverpassQuery(samplePath, radiusM = 50) {
  const around = samplePath.map(p => `${p[0].toFixed(6)},${p[1].toFixed(6)}`).join(',');
  return `
    [out:json][timeout:25];
    (
      node[amenity=bench](around:${radiusM},${around});
      node[amenity=drinking_water](around:${radiusM},${around});
      node[tourism=viewpoint](around:${radiusM},${around});
      node[amenity=shelter](around:${radiusM},${around});
      node[heritage~"^[1-4]$"](around:${radiusM},${around});
      way[heritage~"^[1-4]$"](around:${radiusM},${around});
    );
    out center tags;
  `;
}

function splitPoiResults(elements) {
  const out = { benches: [], drinking: [], viewpoints: [], shelters: [], churches: [], monuments: [] };
  for (const el of elements) {
    const lat = el.lat ?? el.center?.lat;
    const lng = el.lon ?? el.center?.lon;
    if (lat == null || lng == null) continue;
    const tags = el.tags || {};
    const item = { lat, lng, name: tags.name };
    if (tags.amenity === 'bench') out.benches.push(item);
    else if (tags.amenity === 'drinking_water') out.drinking.push(item);
    else if (tags.tourism === 'viewpoint') out.viewpoints.push(item);
    else if (tags.amenity === 'shelter') out.shelters.push(item);
    else if (tags.heritage && /^[1-4]$/.test(tags.heritage)) {
      if (tags.amenity === 'place_of_worship') out.churches.push(item);
      else out.monuments.push(item);
    }
  }
  return out;
}

async function ensurePoisForCurrentRoute() {
  const status = document.getElementById('poi-status');
  const route = getCurrentSelectedRoute();
  if (!route) {
    if (status) status.textContent = 'Selecteer eerst een route.';
    poiCurrentRouteId = null;
    renderPoiMarkers();
    return;
  }
  poiCurrentRouteId = route.id;
  if (poiCache.has(route.id)) {
    if (status) status.textContent = '';
    renderPoiMarkers();
    return;
  }
  if (poiLoading) return;
  poiLoading = true;
  if (status) status.textContent = 'POI\'s laden…';
  try {
    const sample = samplePoiTrack(route.path, 300);
    if (sample.length === 0) throw new Error('Geen route-coordinaten');
    const data = await overpassFetch(buildPoiOverpassQuery(sample));
    const split = splitPoiResults(data.elements || []);
    poiCache.set(route.id, split);
    if (status) status.textContent = '';
    renderPoiMarkers();
  } catch (err) {
    console.warn('POI-fetch mislukt', err);
    if (status) status.textContent = 'POI\'s konden niet geladen worden.';
  } finally {
    poiLoading = false;
  }
}

// Stub-functie — wordt in Task 6 ingevuld
function renderPoiMarkers() { /* Task 6 */ }

// === BRouter routing ===

const BROUTER_URL = 'https://brouter.de/brouter';
const BROUTER_PROFILE = 'hiking-beta'; // wandelaar-profiel

async function brouterRoute(lonlats) {
  // lonlats: Array<[lat,lng]> — minimaal 2 punten
  const joined = lonlats.map(([lat, lng]) => `${lng},${lat}`).join('|');
  const url = `${BROUTER_URL}?lonlats=${joined}&profile=${BROUTER_PROFILE}&alternativeidx=0&format=geojson`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('BRouter HTTP ' + res.status);
  const data = await res.json();
  const feat = data.features?.[0];
  if (!feat || !Array.isArray(feat.geometry?.coordinates)) {
    throw new Error('BRouter gaf geen route terug');
  }
  const coords = feat.geometry.coordinates;        // [[lng, lat], ...] of [[lng, lat, ele], ...]
  const path = coords.map(([lng, lat]) => [lat, lng]);
  const hasEle = coords.length > 0 && coords.every(c => c.length >= 3);
  const elevation = hasEle ? coords.map(c => c[2]) : null;
  const ascentM = elevation ? sumPositiveDeltas(elevation) : 0;
  return { path, elevation, ascentM };
}

async function brouterPointToPoint(start, end) {
  return brouterRoute([[start.lat, start.lng], [end.lat, end.lng]]);
}

async function brouterRoundTrip(center, distanceKm, seed = 0) {
  // Genereer drie waypoints op een cirkel rondom het centrum.
  // seed > 0: roteer de starthoek pseudo-random én wissel richting.
  const radiusKm = (distanceKm / (2 * Math.PI)) * 1.2;
  const baseAngle = (seed * 73) % 360;
  const direction = seed % 2 === 0 ? 1 : -1;
  const angles = [0, 120, 240].map(a => baseAngle + a * direction);
  const points = angles.map(deg => {
    const rad = (deg * Math.PI) / 180;
    const dLat = (radiusKm / 111) * Math.cos(rad);
    const dLng = (radiusKm / (111 * Math.cos((center.lat * Math.PI)/180))) * Math.sin(rad);
    return [center.lat + dLat, center.lng + dLng];
  });
  const lonlats = [[center.lat, center.lng], ...points, [center.lat, center.lng]];
  return brouterRoute(lonlats);
}

async function importGpxFile(file) {
  const text = await file.text();
  const xml = new DOMParser().parseFromString(text, 'application/xml');
  if (xml.querySelector('parsererror')) throw new Error('Geen geldig GPX-bestand');
  const trk = xml.querySelector('trk');
  if (!trk) throw new Error('Geen <trk> in GPX');
  const trkpts = trk.querySelectorAll('trkseg > trkpt');
  if (trkpts.length < 2) throw new Error('Track heeft geen punten');

  const path = [];
  const elevation = [];
  let hasEle = true;
  for (const pt of trkpts) {
    const lat = parseFloat(pt.getAttribute('lat'));
    const lng = parseFloat(pt.getAttribute('lon'));
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    path.push([lat, lng]);
    const eleEl = pt.querySelector('ele');
    if (eleEl) {
      const e = parseFloat(eleEl.textContent);
      if (Number.isFinite(e)) elevation.push(e);
      else hasEle = false;
    } else {
      hasEle = false;
    }
  }
  if (path.length < 2) throw new Error('Geen geldige punten in track');

  return {
    name: trk.querySelector('name')?.textContent?.trim() || file.name.replace(/\.gpx$/i, ''),
    path,
    elevation: hasEle ? elevation : null,
    ascentM: hasEle ? sumPositiveDeltas(elevation) : 0,
  };
}

// === Eigen routes: form (add/edit) ===

// === Eigen routes: GPX export ===

function sanitizeFilename(s) {
  return String(s).replace(/[^\w\-.]+/g, '_').slice(0, 60) || 'route';
}

function escapeXml(s) {
  return String(s ?? '').replace(/[<>&'"]/g, c => ({'<':'&lt;','>':'&gt;','&':'&amp;',"'":'&apos;','"':'&quot;'})[c]);
}

function routeToGpxElements(r) {
  if (r.path && r.path.length > 1) {
    const points = r.path.map(([lat, lng]) =>
      `    <trkpt lat="${lat}" lon="${lng}"></trkpt>`
    ).join('\n');
    return [
      `<trk><name>${escapeXml(r.name)}</name><trkseg>\n${points}\n    </trkseg></trk>`
    ];
  }
  // Logged zonder path: gebruik waypoints (oude gedrag)
  const parts = [
    `<wpt lat="${r.start.lat}" lon="${r.start.lng}"><name>${escapeXml(r.name)} — start</name><desc>${escapeXml(r.note||'')}</desc></wpt>`
  ];
  const sameSpot = r.end.lat === r.start.lat && r.end.lng === r.start.lng;
  if (!sameSpot) {
    parts.push(`<wpt lat="${r.end.lat}" lon="${r.end.lng}"><name>${escapeXml(r.name)} — eind</name></wpt>`);
  }
  return parts;
}

function makeGpx(name, wpts) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Wandelen in West Betuwe" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>${escapeXml(name)}</name><time>${new Date().toISOString()}</time></metadata>
  ${wpts.join('\n  ')}
</gpx>`;
}

function downloadText(filename, content, type = 'application/gpx+xml') {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportRouteGpx(id) {
  const r = ownRoutes.find(x => x.id === id);
  if (!r) return;
  const gpx = makeGpx(r.name, routeToGpxElements(r));
  downloadText(`${sanitizeFilename(r.name)}.gpx`, gpx);
}

function exportAllRoutesGpx() {
  if (ownRoutes.length === 0) { alert('Er zijn geen eigen routes om te exporteren.'); return; }
  const all = ownRoutes.flatMap(routeToGpxElements);
  const gpx = makeGpx('Alle eigen routes', all);
  downloadText('wandelen-westbetuwe-alle-routes.gpx', gpx);
}

// === Comfort: welkom, grote tekst, geolocation ===

// Welkom
const WELCOME_KEY = 'wwb-welcome-seen';
if (!localStorage.getItem(WELCOME_KEY)) {
  document.getElementById('welcome-overlay').classList.remove('hidden');
}
document.getElementById('welcome-begin').addEventListener('click', () => {
  localStorage.setItem(WELCOME_KEY, '1');
  document.getElementById('welcome-overlay').classList.add('hidden');
});

// Grote tekst
const LARGE_KEY = 'wwb-large-text';
function applyLargeText(on) {
  document.body.classList.toggle('large-text', on);
  const btn = document.getElementById('toggle-large');
  btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  btn.classList.toggle('active', on);
  if (map) map.invalidateSize();
}
applyLargeText(localStorage.getItem(LARGE_KEY) === '1');
document.getElementById('toggle-large').addEventListener('click', () => {
  const next = !document.body.classList.contains('large-text');
  localStorage.setItem(LARGE_KEY, next ? '1' : '0');
  applyLargeText(next);
});

// Waar ben ik
let hereMarker = null;
document.getElementById('btn-here').addEventListener('click', () => {
  if (!navigator.geolocation) { alert('Locatie is niet beschikbaar in deze browser.'); return; }
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const { latitude, longitude } = pos.coords;
      if (hereMarker) hereMarker.remove();
      const icon = L.divIcon({ className: 'here-marker', html: '', iconSize: [20,20], iconAnchor: [10,10] });
      hereMarker = L.marker([latitude, longitude], { icon }).addTo(map);
      map.setView([latitude, longitude], 15);
    },
    (err) => alert('Kon locatie niet bepalen: ' + err.message),
    { enableHighAccuracy: true, timeout: 10000 }
  );
});

const formOverlay = document.getElementById('form-overlay');
const ownForm = document.getElementById('own-form');
const pickBanner = document.getElementById('pick-banner');
const fName = document.getElementById('f-name');
const fDate = document.getElementById('f-date');
const fDistance = document.getElementById('f-distance');
const fNote = document.getElementById('f-note');
const fSave = document.getElementById('f-save');
const fCancel = document.getElementById('f-cancel');
const pickCancel = document.getElementById('pick-cancel');

let editingId = null;                     // null = nieuw, anders bestaand id
let formStart = null;                     // {lat,lng,address} | null
let formEnd = null;
let pickMode = null;                      // 'start' | 'end' | null
let formPreviewLayer = null;
let formStartPreview = null;
let formEndPreview = null;
let formMode = 'logged';                  // 'planned' | 'logged'
let formPath = null;                      // Array<[lat,lng]> | null
let formElevation = null;                 // Array<number> | null
let formAscentM = 0;
let roundTripSeed = 0;                    // 0 = eerste voorstel; ander voorstel verhoogt
function updateAlternativeButton() {
  const btn = document.getElementById('f-alternative');
  if (!btn) return;
  const isLoop = document.getElementById('f-is-loop').checked;
  const visible = isLoop && !!formPath;
  btn.classList.toggle('hidden', !visible);
}

async function reverseGeocode(lat, lng) {
  const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=14&addressdetails=1`;
  const res = await fetch(url, { headers: { 'Accept-Language': 'nl' } });
  if (!res.ok) throw new Error('Nominatim HTTP ' + res.status);
  const data = await res.json();
  return data.display_name || '';
}

async function forwardGeocode(q) {
  const viewbox = '5.05,51.95,5.40,51.78';   // ruim rond West Betuwe
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=nl&viewbox=${viewbox}&bounded=0&q=${encodeURIComponent(q)}`;
  const res = await fetch(url, { headers: { 'Accept-Language': 'nl' } });
  if (!res.ok) throw new Error('Nominatim HTTP ' + res.status);
  const arr = await res.json();
  if (!arr.length) return null;
  const hit = arr[0];
  return { lat: Number(hit.lat), lng: Number(hit.lon), address: hit.display_name };
}

function wireEndpointControls(kind /* 'start' | 'end' */) {
  const inputId = `f-${kind}-address`;
  const lookupBtn = document.getElementById(`f-${kind}-lookup`);
  const pickBtn = document.getElementById(`f-${kind}-pick`);
  const status = document.getElementById(`f-${kind}-status`);

  lookupBtn.addEventListener('click', async () => {
    const q = document.getElementById(inputId).value.trim();
    if (!q) return;
    status.textContent = 'Zoeken…';
    try {
      const hit = await forwardGeocode(q);
      if (!hit) { status.textContent = 'Niet gevonden'; return; }
      setEndpoint(kind, hit);
      status.textContent = 'Gevonden';
    } catch (err) { status.textContent = 'Fout: ' + err.message; }
  });

  pickBtn.addEventListener('click', () => {
    pickMode = kind;
    formOverlay.classList.add('form-hidden');
    pickBanner.classList.remove('hidden');
    pickBanner.querySelector('span, :scope > :first-child')?.replaceWith?.(
      document.createTextNode(`Klik op de kaart voor het ${kind === 'start' ? 'startpunt' : 'eindpunt'}… `)
    );
    map.once('click', onFormMapPick);
  });
}

function setEndpoint(kind, point) {
  if (kind === 'start') formStart = point;
  else formEnd = point;
  document.getElementById(`f-${kind}-address`).value = point.address || '';
  updateSaveEnabled();
  redrawFormPreview();
  snapshotFormDraft();
}

async function onFormMapPick(e) {
  pickBanner.classList.add('hidden');
  formOverlay.classList.remove('form-hidden');
  const { lat, lng } = e.latlng;
  const kind = pickMode; pickMode = null;
  const point = { lat, lng, address: '' };
  setEndpoint(kind, point);
  document.getElementById(`f-${kind}-status`).textContent = 'Adres zoeken…';
  try {
    point.address = await reverseGeocode(lat, lng) || '';
    setEndpoint(kind, point);
    document.getElementById(`f-${kind}-status`).textContent = '';
  } catch {
    document.getElementById(`f-${kind}-status`).textContent = '';
  }
}

pickCancel.addEventListener('click', () => {
  pickBanner.classList.add('hidden');
  map.off('click', onFormMapPick);
  if (editingId != null || formStart || formEnd) {
    formOverlay.classList.remove('form-hidden');
  }
  pickMode = null;
});

document.getElementById('f-end-same').addEventListener('click', () => {
  if (formStart) setEndpoint('end', { ...formStart });
});

wireEndpointControls('start');
wireEndpointControls('end');

// Auto-save draft bij elke wijziging
function wireDraftSnapshot() {
  const ids = ['f-name', 'f-date', 'f-distance', 'f-note', 'f-start-address', 'f-end-address',
               'f-is-loop', 'f-target-km'];
  for (const id of ids) {
    const el = document.getElementById(id);
    if (el) el.addEventListener('input', snapshotFormDraft);
    if (el && el.type === 'checkbox') el.addEventListener('change', snapshotFormDraft);
  }
}
wireDraftSnapshot();

// Planner-mode wiring — één keer bij init
document.getElementById('f-is-loop').addEventListener('change', (e) => {
  const isLoop = e.target.checked;
  document.getElementById('f-target-km-label').classList.toggle('hidden', !isLoop);
  document.querySelectorAll('.endpoint-field')[1].classList.toggle('hidden', isLoop);
  updateAlternativeButton();
});

document.getElementById('f-generate').addEventListener('click', async () => {
  const status = document.getElementById('f-generate-status');
  const isLoop = document.getElementById('f-is-loop').checked;

  if (!formStart) { status.textContent = 'Kies eerst een startpunt'; return; }
  if (!isLoop && !formEnd) { status.textContent = 'Kies eerst een eindpunt'; return; }

  status.textContent = 'Route wordt gemaakt…';
  try {
    let result;
    if (isLoop) {
      const km = parseFloat(document.getElementById('f-target-km').value) || 5;
      result = await brouterRoundTrip(formStart, km, 0);
      formEnd = { ...formStart };
      roundTripSeed = 0;
    } else {
      result = await brouterPointToPoint(formStart, formEnd);
    }
    formPath = result.path;
    formElevation = result.elevation;
    formAscentM = result.ascentM;
    fDistance.value = String(computeSegmentsLengthKm([formPath]));
    redrawFormPreview();
    const mins = estimateWalkingMinutes(parseFloat(fDistance.value), formAscentM);
    status.textContent = `Route van ${fDistance.value} km gemaakt${mins ? ` — ~${formatDuration(mins)}` : ''}`;
    updateAlternativeButton();
    updateSaveEnabled();
    snapshotFormDraft();
    renderElevationProfile(formPath, formElevation);
  } catch (err) {
    status.textContent = 'Fout: ' + err.message;
  }
});

document.getElementById('f-alternative').addEventListener('click', async () => {
  if (!formStart) return;
  const status = document.getElementById('f-generate-status');
  const km = parseFloat(document.getElementById('f-target-km').value) || 5;
  status.textContent = 'Ander voorstel maken…';
  try {
    roundTripSeed += 1;
    const result = await brouterRoundTrip(formStart, km, roundTripSeed);
    formPath = result.path;
    formElevation = result.elevation;
    formAscentM = result.ascentM;
    fDistance.value = String(computeSegmentsLengthKm([formPath]));
    redrawFormPreview();
    const mins = estimateWalkingMinutes(parseFloat(fDistance.value), formAscentM);
    status.textContent = `Voorstel ${roundTripSeed + 1}: ${fDistance.value} km${mins ? ` — ~${formatDuration(mins)}` : ''}`;
    updateSaveEnabled();
    snapshotFormDraft();
    renderElevationProfile(formPath, formElevation);
  } catch (err) {
    status.textContent = 'Fout: ' + err.message;
  }
});

document.getElementById('f-import-gpx').addEventListener('click', () => {
  document.getElementById('f-gpx-file').click();
});

document.getElementById('f-gpx-file').addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const status = document.getElementById('f-generate-status');
  status.textContent = `${file.name} lezen…`;
  try {
    const gpx = await importGpxFile(file);
    formPath = gpx.path;
    formElevation = gpx.elevation;
    formAscentM = gpx.ascentM;
    fName.value = gpx.name;
    formStart = { lat: gpx.path[0][0], lng: gpx.path[0][1], address: '' };
    const last = gpx.path[gpx.path.length - 1];
    formEnd = { lat: last[0], lng: last[1], address: '' };
    document.getElementById('f-start-address').value = '';
    document.getElementById('f-end-address').value = '';
    fDistance.value = String(computeSegmentsLengthKm([formPath]));
    redrawFormPreview();
    const mins = estimateWalkingMinutes(parseFloat(fDistance.value), formAscentM);
    status.textContent = `${file.name}: ${fDistance.value} km${mins ? ` — ~${formatDuration(mins)}` : ''}`;
    updateSaveEnabled();
    snapshotFormDraft();
    renderElevationProfile(formPath, formElevation);
  } catch (err) {
    status.textContent = 'Importfout: ' + err.message;
  } finally {
    e.target.value = '';
  }
});

function redrawFormPreview() {
  clearFormPreview();
  const startIcon = L.divIcon({ className:'endpoint-marker endpoint-start', html:'S', iconSize:[24,24], iconAnchor:[12,12] });
  const endIcon   = L.divIcon({ className:'endpoint-marker endpoint-end',   html:'E', iconSize:[24,24], iconAnchor:[12,12] });
  if (formStart) formStartPreview = L.marker([formStart.lat, formStart.lng], { icon: startIcon }).addTo(map);
  if (formEnd && !(formStart && formEnd.lat === formStart.lat && formEnd.lng === formStart.lng)) {
    formEndPreview = L.marker([formEnd.lat, formEnd.lng], { icon: endIcon }).addTo(map);
  }
  // Bereken padding links om rekening te houden met het formulier
  const formEl = document.getElementById('own-form');
  const padLeft = formEl ? formEl.offsetWidth + 40 : 30;
  const fitOpts = { paddingTopLeft: [padLeft, 30], paddingBottomRight: [30, 30] };
  if (formPath && formPath.length > 1) {
    formPreviewLayer = L.polyline(formPath, { color:'#ff1744', weight:4, opacity:0.85 }).addTo(map);
    map.fitBounds(formPreviewLayer.getBounds().pad(0.2), fitOpts);
  } else if (formStart && formEnd) {
    formPreviewLayer = L.polyline(
      [[formStart.lat, formStart.lng], [formEnd.lat, formEnd.lng]],
      { color:'#ff1744', weight:3, dashArray:'6 6' }
    ).addTo(map);
    map.fitBounds(formPreviewLayer.getBounds().pad(0.3), fitOpts);
  }
}

function clearFormPreview() {
  if (formPreviewLayer) { formPreviewLayer.remove(); formPreviewLayer = null; }
  if (formStartPreview) { formStartPreview.remove(); formStartPreview = null; }
  if (formEndPreview)   { formEndPreview.remove();   formEndPreview = null; }
}

function updateSaveEnabled() {
  fSave.disabled = !(fName.value.trim() && formStart);
}

fName.addEventListener('input', updateSaveEnabled);

function openForm(existing, mode) {
  if (!existing) {
    const raw = localStorage.getItem(FORM_DRAFT_KEY);
    if (raw) {
      try {
        const draft = JSON.parse(raw);
        if (confirm('Een onafgemaakte route gevonden — verder gaan? (Annuleren = weggooien)')) {
          editingId = null;
          formOverlay.classList.remove('hidden');
          restoreFormDraft(draft);
          fName.focus();
          return;
        } else {
          clearFormDraft();
        }
      } catch {
        clearFormDraft();
      }
    }
  }
  editingId = existing ? existing.id : null;
  formMode = existing?.mode || mode || 'logged';
  formPath = existing?.path ? existing.path.slice() : null;
  formElevation = existing?.elevation ? existing.elevation.slice() : null;
  formAscentM   = existing?.ascentM ?? 0;
  roundTripSeed = 0;
  document.getElementById('form-title').textContent =
    existing ? 'Route bewerken' :
    formMode === 'planned' ? 'Route plannen' : 'Route loggen';

  // Standaard-naam zodat Opslaan meteen werkt
  const today = new Date().toLocaleDateString('nl-NL');
  fName.value = existing?.name || (formMode === 'planned' ? `Geplande route ${today}` : `Wandeling ${today}`);
  fDate.value = existing?.date || new Date().toISOString().slice(0,10);
  fDistance.value = existing?.distanceKm ?? '';
  fNote.value = existing?.note || '';
  formStart = existing ? { ...existing.start } : null;
  formEnd = existing ? { ...existing.end } : null;
  document.getElementById('f-start-address').value = formStart?.address || '';
  document.getElementById('f-end-address').value = formEnd?.address || '';
  document.getElementById('f-start-status').textContent = '';
  document.getElementById('f-end-status').textContent = '';

  // Toon planner-velden alleen in planner-modus
  document.getElementById('planner-fields').classList.toggle('hidden', formMode !== 'planned');
  document.getElementById('f-is-loop').checked = false;
  document.getElementById('f-target-km-label').classList.add('hidden');
  document.getElementById('f-generate-status').textContent = '';
  updateAlternativeButton();
  // Zorg dat de eindpunt-fieldset zichtbaar is bij openen (kan eerder verborgen zijn door rondje-vinkje)
  document.querySelectorAll('.endpoint-field')[1].classList.remove('hidden');

  updateSaveEnabled();
  redrawFormPreview();
  formOverlay.classList.remove('hidden');
  fName.focus();
}

function startEditOwnRoute(id) {
  const r = ownRoutes.find(r => r.id === id);
  if (r) openForm(r, r.mode);
}

function openModeChooser() {
  const overlay = document.getElementById('mode-chooser');
  overlay.classList.remove('hidden');
  document.getElementById('mode-plan').onclick = () => { overlay.classList.add('hidden'); openForm(null, 'planned'); };
  document.getElementById('mode-log').onclick  = () => { overlay.classList.add('hidden'); openForm(null, 'logged'); };
  document.getElementById('mode-cancel').onclick = () => overlay.classList.add('hidden');
}

const FORM_DRAFT_KEY = 'route-form-draft';

function snapshotFormDraft() {
  if (editingId != null) return;
  if (!formStart && !fName.value && !fNote.value && !formPath) return;
  try {
    const draft = {
      formMode,
      formStart,
      formEnd,
      formPath,
      formElevation,
      formAscentM,
      name: fName.value,
      note: fNote.value,
      distance: fDistance.value,
      date: fDate.value,
      isLoop: document.getElementById('f-is-loop').checked,
      targetKm: document.getElementById('f-target-km').value,
      savedAt: Date.now(),
    };
    localStorage.setItem(FORM_DRAFT_KEY, JSON.stringify(draft));
  } catch (err) {
    console.warn('Kon draft niet opslaan', err);
  }
}

function clearFormDraft() {
  try { localStorage.removeItem(FORM_DRAFT_KEY); } catch {}
}

function restoreFormDraft(draft) {
  formMode = draft.formMode || 'logged';
  formStart = draft.formStart || null;
  formEnd = draft.formEnd || null;
  formPath = draft.formPath || null;
  formElevation = draft.formElevation || null;
  formAscentM = draft.formAscentM || 0;
  fName.value = draft.name || '';
  fNote.value = draft.note || '';
  fDistance.value = draft.distance || '';
  fDate.value = draft.date || '';
  document.getElementById('f-is-loop').checked = !!draft.isLoop;
  document.getElementById('f-target-km').value = draft.targetKm || '5';
  document.getElementById('f-start-address').value = formStart?.address || '';
  document.getElementById('f-end-address').value = formEnd?.address || '';
  document.getElementById('planner-fields').classList.toggle('hidden', formMode !== 'planned');
  document.getElementById('f-target-km-label').classList.toggle('hidden', !draft.isLoop);
  document.querySelectorAll('.endpoint-field')[1].classList.toggle('hidden', !!draft.isLoop);
  updateSaveEnabled();
  redrawFormPreview();
  updateAlternativeButton();
}

function closeForm() {
  clearFormDraft();
  formOverlay.classList.add('hidden');
  clearFormPreview();
  editingId = null;
  formStart = null; formEnd = null; pickMode = null;
  formPath = null;
  formElevation = null;
  formAscentM = 0;
  roundTripSeed = 0;
  renderElevationProfile(null, null);
}

fCancel.addEventListener('click', closeForm);

ownForm.addEventListener('submit', (e) => {
  e.preventDefault();
  if (!formStart || !fName.value.trim()) return;
  // Logged modus zonder eind: val terug op start == eind
  const endPoint = formEnd || { ...formStart };
  const route = {
    id: editingId ?? Date.now(),
    name: fName.value.trim(),
    date: fDate.value,
    distanceKm: fDistance.value ? Number(fDistance.value) : null,
    note: fNote.value.trim(),
    start: { ...formStart },
    end: { ...endPoint },
    path: formPath ? formPath.slice() : null,
    elevation: formElevation ? formElevation.slice() : null,
    ascentM: formAscentM,
    mode: formMode,
    createdAt: editingId ? ownRoutes.find(r => r.id === editingId)?.createdAt || Date.now() : Date.now()
  };
  if (editingId != null) {
    const idx = ownRoutes.findIndex(r => r.id === editingId);
    if (idx >= 0) ownRoutes[idx] = route;
  } else {
    ownRoutes.push(route);
  }
  try { saveOwnRoutes(); }
  catch (err) { alert('Route kon niet worden opgeslagen.'); return; }
  closeForm();
  renderOwnList();
  renderOwnMarkers();
});

// === Online/offline banner ===

const offlineBanner = document.getElementById('offline-banner');
function updateOnlineStatus() {
  offlineBanner.classList.toggle('hidden', navigator.onLine);
}
window.addEventListener('online', updateOnlineStatus);
window.addEventListener('offline', updateOnlineStatus);
updateOnlineStatus();

// === Comfort: filters-toggle wiring ===

(function initFiltersToggle() {
  const btn = document.getElementById('filters-toggle');
  const panel = document.getElementById('filters-panel');
  if (!btn || !panel) {
    console.warn('filters-toggle of filters-panel niet gevonden');
    return;
  }
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    const isHidden = panel.classList.toggle('hidden');
    btn.setAttribute('aria-expanded', isHidden ? 'false' : 'true');
    btn.textContent = isHidden ? 'Filters tonen ▾' : 'Filters verbergen ▴';
  });
})();

// === Imported routes (private, only present locally) ===

(function loadImportedRoutes() {
  const s = document.createElement('script');
  s.src = 'routes.js';
  s.onload = () => { if (window.IMPORTED_ROUTES) renderImportedRoutes(window.IMPORTED_ROUTES); };
  s.onerror = () => {};
  document.head.appendChild(s);
})();

// Convert imported routes to the same format as Overpass routes and merge them in.
let _pendingImported = [];

function renderImportedRoutes(routes) {
  _pendingImported = routes.map(r => {
    const segments = [r.track];
    const distanceKm = r.length_km != null ? Math.round(r.length_km * 10) / 10 : null;
    const flat = r.track;
    const village = flat.length ? nearestVillage(flat[0][0], flat[0][1]) : null;
    const route = {
      id: 'imported-' + r.id,
      name: r.name,
      segments,
      distanceKm,
      isLoop: isRouteLoop(segments),
      nearestVillage: village,
      displayName: ''
    };
    route.displayName = buildDisplayName(route);
    return route;
  });
  _mergeImported();
}

function _mergeImported() {
  if (_pendingImported.length === 0) return;
  for (const r of _pendingImported) {
    if (!existingRoutes.some(e => e.id === r.id)) {
      existingRoutes.push(r);
    }
  }
  drawAllRoutesOverview();
  rebuildVillageOptions();
  renderExistingList();

  // Show a loading message if Overpass is still fetching
  if (!overpassLoaded) {
    const existing = document.getElementById('loading-more-banner');
    if (!existing) {
      const banner = document.createElement('div');
      banner.id = 'loading-more-banner';
      banner.className = 'meta';
      banner.style.cssText = 'padding:8px 12px;text-align:center;color:#666;font-style:italic;';
      banner.textContent = 'Meer routes worden geladen\u2026';
      listExisting.insertBefore(banner, listExisting.firstChild);
    }
  }
}

// Hook into afterRoutesLoaded so imported routes survive Overpass reloads
const _origAfterRoutesLoaded = afterRoutesLoaded;
afterRoutesLoaded = function() {
  _origAfterRoutesLoaded();
  const banner = document.getElementById('loading-more-banner');
  if (banner) banner.remove();
  _mergeImported();
};
