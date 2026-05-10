# Walking-app Ronde 2 — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Drie planner-features toevoegen: edit-modus met sleepbare waypoints (R2.1), hoogteprofiel onder de kaart (R2.2), en POI's met filterbaar paneel (R2.3).

**Architecture:** Alles binnen `app.js`, `index.html`, `style.css`. Geen build-stap, geen extra dependencies. Pure SVG voor het hoogteprofiel, Overpass voor POI's, BRouter voor segment-recompute. Manual verification ipv testsuite — dit project heeft geen test-framework.

**Tech Stack:** Vanilla JS, Leaflet 1.9 (CDN), BRouter API, Overpass API, localStorage.

**Spec:** `docs/2026-05-09-walking-app-round-2-design.md`

---

## File Structure

| File | Verantwoordelijkheid | Wijziging |
|---|---|---|
| `index.html` | DOM-scaffold voor profiel-details + POI-knop/paneel | Modify (toevoegingen) |
| `style.css` | Styling profiel, POI-paneel, waypoint-markers | Modify (toevoegingen) |
| `app.js` | Alle nieuwe logica | Modify (toevoegingen + 1 interface-aanpassing in `redrawFormPreview`) |

`app.js` is groot (~1500 regels) maar gestructureerd in secties met commentaar-banners. Nieuwe code per feature toevoegen aan het einde van het relevante deel; geen herstructurering.

---

## Verification Convention

Geen automated tests. Per task volgt na implementatie een **Manual verification** stap met concrete browser-acties + verwachte uitkomst. De engineer moet `index.html` openen (via Live Server of direct in browser) en de stappen doorlopen voor de commit.

---

## Phase 1 — R2.2 Hoogteprofiel

Eerst, omdat het geen datamodel-wijzigingen vereist en visueel feedback geeft die we later kunnen gebruiken bij het verifieren van Phase 3-edits.

### Task 1: Hoogteprofiel HTML/CSS scaffold

**Files:**
- Modify: `index.html` — voeg `<details>` toe na `<div id="map">` binnen `#map-pane`
- Modify: `style.css` — styling profiel-container, SVG, meta-regel

- [ ] **Step 1: Voeg HTML toe**

In `index.html`, na regel 74 (`<div id="map"></div>`), nog binnen `<section id="map-pane">`:

```html
<details id="elevation-profile" hidden>
  <summary>Hoogteprofiel</summary>
  <div id="elevation-svg-container"></div>
  <div id="elevation-meta"></div>
</details>
```

- [ ] **Step 2: Voeg CSS toe**

In `style.css`, aan het einde van het bestand:

```css
#elevation-profile {
  background: #fff;
  border-top: 1px solid #ddd;
  padding: 8px 12px;
  font-size: 14px;
}

#elevation-profile[hidden] {
  display: none;
}

#elevation-profile summary {
  cursor: pointer;
  user-select: none;
  padding: 4px 0;
  color: #333;
}

#elevation-svg-container {
  width: 100%;
  height: 120px;
  margin-top: 6px;
}

#elevation-svg-container svg {
  width: 100%;
  height: 100%;
  display: block;
}

#elevation-svg-container .profile-line {
  fill: rgba(13, 59, 128, 0.15);
  stroke: #0d3b80;
  stroke-width: 1.5;
}

#elevation-svg-container .profile-axis {
  stroke: #999;
  stroke-width: 0.5;
}

#elevation-svg-container .profile-label {
  font-size: 11px;
  fill: #666;
}

#elevation-svg-container .profile-cursor {
  stroke: #d50000;
  stroke-width: 1;
  pointer-events: none;
}

#elevation-meta {
  margin-top: 4px;
  color: #555;
  font-size: 13px;
}

@media (max-width: 400px) {
  #elevation-meta {
    line-height: 1.4;
  }
}
```

- [ ] **Step 3: Manual verification**

Open `index.html` in browser. `<details>` is niet zichtbaar (nog `hidden`). Geen console-errors.

- [ ] **Step 4: Commit**

```bash
git add index.html style.css
git commit -m "scaffold(round-2): hoogteprofiel <details>-element en styling"
```

---

### Task 2: renderElevationProfile + integratie in selectOwnRoute en form

**Files:**
- Modify: `app.js` — nieuwe functie + aanroepen in 2 bestaande plekken

- [ ] **Step 1: Voeg renderElevationProfile toe**

In `app.js`, na de `sumPositiveDeltas`-functie (~regel 788), nieuwe sectie:

```js
// === Hoogteprofiel ===

const elevDetails = document.getElementById('elevation-profile');
const elevContainer = document.getElementById('elevation-svg-container');
const elevMeta = document.getElementById('elevation-meta');
let elevHoverMarker = null;
let elevCurrentPath = null;  // referentie naar pad voor hover-mapping

function renderElevationProfile(path, elevation) {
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
}
```

- [ ] **Step 2: Roep aan vanuit selectOwnRoute**

In `app.js`, in `selectOwnRoute()` (~regel 731), na `renderOwnList();` (~regel 742), voeg toe:

```js
  // Toon hoogteprofiel voor deze route (alleen als form niet open is)
  if (formOverlay.classList.contains('hidden')) {
    renderElevationProfile(route.path, route.elevation);
  }
```

- [ ] **Step 3: Roep aan vanuit form-flows**

In `app.js`, in de `f-generate` click-handler (~regel 1147), direct na `snapshotFormDraft();` :

```js
    renderElevationProfile(formPath, formElevation);
```

Idem in `f-alternative` (~regel 1169), na `snapshotFormDraft();`.

Idem in `f-gpx-file` change-handler (~regel 1200), na `snapshotFormDraft();`.

- [ ] **Step 4: Reset bij closeForm en clearOwnSelection**

In `closeForm()` (~regel 1369), aan het einde:

```js
  renderElevationProfile(null, null);
```

In `clearOwnSelection()` (~regel 726), aan het einde:

```js
  renderElevationProfile(null, null);
```

- [ ] **Step 5: Manual verification**

Open `index.html`. Selecteer een eigen route met elevation-data → `<details>` Hoogteprofiel verschijnt onder de kaart, klap open → grafiek zichtbaar, meta-regel toont stijging/daling/tijd. Selecteer een Overpass-route → `<details>` is verborgen. Plan een nieuwe route via Maak route → form toont profiel.

- [ ] **Step 6: Commit**

```bash
git add app.js
git commit -m "feat(round-2): hoogteprofiel met SVG-rendering"
```

---

### Task 3: Hover-interactie hoogteprofiel ↔ kaart

**Files:**
- Modify: `app.js` — extend renderElevationProfile met overlay-events

- [ ] **Step 1: Voeg event-wiring toe aan renderElevationProfile**

In `app.js`, aan het einde van `renderElevationProfile` (binnen de functie, na het instellen van `elevMeta.innerHTML`):

```js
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
```

- [ ] **Step 2: Cleanup hover-marker bij re-render of hide**

Bovenaan `renderElevationProfile`, direct na de early-return-conditie voor lege data:

```js
  if (elevHoverMarker) { elevHoverMarker.remove(); elevHoverMarker = null; }
```

(Dus bij elke nieuwe render wordt een eventueel achtergebleven marker opgeruimd.)

- [ ] **Step 3: Manual verification**

Selecteer een route met elevation. Klap profiel open. Beweeg muis over de grafiek → rode marker beweegt mee op de kaart, verticale lijn op grafiek volgt. Verlaat grafiek → marker en lijn weg. Op telefoon: tap-en-sleep doet hetzelfde.

- [ ] **Step 4: Commit**

```bash
git add app.js
git commit -m "feat(round-2): hoogteprofiel hover synct met kaart-marker"
```

---

## Phase 2 — R2.3 POI's

POI's werken op de geselecteerde route (eigen of bestaande). Filters per categorie via paneel. Een Overpass-query per route, client-side gesplitst en gefilterd.

### Task 4: POI-knop, paneel en filter-state-persistentie

**Files:**
- Modify: `index.html` — knop + paneel boven `#list-existing`
- Modify: `style.css` — knop, paneel, checkboxes
- Modify: `app.js` — load/save filter-state

- [ ] **Step 1: HTML toevoegen**

In `index.html`, direct na `<div id="filters-panel" class="filters-panel hidden">…</div>` (na regel 68), maar nog binnen `#existing-controls`, voeg toe:

```html
<button type="button" id="poi-toggle" class="filters-toggle" aria-expanded="false">POI's <span id="poi-count" class="poi-badge"></span> ▾</button>
<div id="poi-panel" class="filters-panel hidden">
  <label class="poi-filter"><input type="checkbox" data-cat="benches" checked> 🪑 Bankjes</label>
  <label class="poi-filter"><input type="checkbox" data-cat="drinking" checked> 💧 Drinkwater</label>
  <label class="poi-filter"><input type="checkbox" data-cat="viewpoints" checked> 👁 Uitzichtpunten</label>
  <label class="poi-filter"><input type="checkbox" data-cat="shelters" checked> ⛺ Schuilplaatsen</label>
  <label class="poi-filter"><input type="checkbox" data-cat="churches" checked> ⛪ Kerken (monumentaal)</label>
  <label class="poi-filter"><input type="checkbox" data-cat="monuments" checked> 🏛 Andere monumenten</label>
  <span id="poi-status" class="meta"></span>
</div>
```

- [ ] **Step 2: CSS toevoegen**

In `style.css`, aan het einde:

```css
.poi-filter {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 0;
  cursor: pointer;
  font-size: 14px;
}

.poi-filter input[type="checkbox"] {
  margin: 0;
}

.poi-badge {
  font-size: 12px;
  color: #666;
}

#poi-status {
  display: block;
  margin-top: 6px;
  font-size: 12px;
}

.poi-marker-icon {
  font-size: 18px;
  text-align: center;
  line-height: 22px;
  text-shadow: 0 1px 2px rgba(255,255,255,0.9);
}
```

- [ ] **Step 3: Filter-state load/save in app.js**

In `app.js`, na de `sumPositiveDeltas`-functie (of na de `Hoogteprofiel`-sectie van Task 2), nieuwe sectie:

```js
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

// Stub-functies — worden in Task 5 en Task 6 ingevuld
function ensurePoisForCurrentRoute() { /* Task 5 */ }
function renderPoiMarkers() { /* Task 6 */ }
```

- [ ] **Step 4: Manual verification**

Open `index.html`. Klik POI's-knop → paneel met 6 checkboxes verschijnt. Vink één uit, herlaad pagina, open paneel → uitgevinkt vakje is uit. Badge toont `(5/6)`.

- [ ] **Step 5: Commit**

```bash
git add index.html style.css app.js
git commit -m "scaffold(round-2): POI knop, paneel en filter-state"
```

---

### Task 5: Overpass-query, sampling, fetch en split

**Files:**
- Modify: `app.js` — implementeer fetchPoisForRoute en split

- [ ] **Step 1: Sample-helper en Overpass-query**

In `app.js`, in de POI-sectie (na de stubs van Task 4), vervang `function ensurePoisForCurrentRoute() {}` door:

```js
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
```

- [ ] **Step 2: Manual verification**

Open `index.html`, selecteer een route, open POI-paneel → status toont `POI's laden…`, daarna leeg. Network-tab toont één Overpass-call. Open paneel opnieuw zonder route te wisselen → geen nieuwe call. (Markers nog niet zichtbaar — dat is Task 6.)

- [ ] **Step 3: Commit**

```bash
git add app.js
git commit -m "feat(round-2): Overpass POI fetch, sampling en client-side split"
```

---

### Task 6: Render markers, filter-toggle en route-switching

**Files:**
- Modify: `app.js` — vul renderPoiMarkers in, hook in route-selectie

- [ ] **Step 1: Render-functie en cleanup**

In `app.js`, in de POI-sectie, vervang `function renderPoiMarkers() {}` door:

```js
const POI_EMOJI = {
  benches: '🪑', drinking: '💧', viewpoints: '👁',
  shelters: '⛺', churches: '⛪', monuments: '🏛'
};

const POI_LABEL = {
  benches: 'Bankje', drinking: 'Drinkwater', viewpoints: 'Uitzichtpunt',
  shelters: 'Schuilplaats', churches: 'Kerk (monumentaal)', monuments: 'Monument'
};

function clearPoiLayer() {
  if (poiLayer) { poiLayer.remove(); poiLayer = null; }
}

function renderPoiMarkers() {
  clearPoiLayer();
  const panelOpen = !document.getElementById('poi-panel').classList.contains('hidden');
  if (!panelOpen) return;
  if (poiCurrentRouteId == null) return;
  const data = poiCache.get(poiCurrentRouteId);
  if (!data) return;

  poiLayer = L.layerGroup().addTo(map);
  for (const cat of ALL_POI_CATS) {
    if (!poiFilters.has(cat)) continue;
    for (const item of data[cat]) {
      const icon = L.divIcon({
        className: 'poi-marker',
        html: `<div class="poi-marker-icon">${POI_EMOJI[cat]}</div>`,
        iconSize: [22, 22],
        iconAnchor: [11, 11],
      });
      const marker = L.marker([item.lat, item.lng], { icon });
      const popupHtml = `<strong>${escapeHtml(item.name || POI_LABEL[cat])}</strong>`;
      marker.bindPopup(popupHtml);
      poiLayer.addLayer(marker);
    }
  }
}
```

- [ ] **Step 2: Hook in route-selectie**

In `selectOwnRoute()` (~regel 731), aan het einde, voeg toe:

```js
  // POI's herladen voor deze route (alleen als paneel open is)
  if (!document.getElementById('poi-panel').classList.contains('hidden')) {
    ensurePoisForCurrentRoute();
  } else {
    renderPoiMarkers();   // wist eventueel oude markers
  }
```

In `clearOwnSelection()` (~regel 726), aan het einde:

```js
  poiCurrentRouteId = null;
  clearPoiLayer();
```

- [ ] **Step 3: Hook in selectExistingRoute**

In `selectExistingRoute()` (~regel 323), aan het einde:

```js
  if (!document.getElementById('poi-panel').classList.contains('hidden')) {
    ensurePoisForCurrentRoute();
  } else {
    renderPoiMarkers();
  }
```

- [ ] **Step 4: Sluit paneel als route gedeselecteerd**

In `clearPoiLayer`-aanroepen na deselect zit dit al. Geen extra wijziging nodig.

- [ ] **Step 5: Manual verification**

Selecteer route → open POI-paneel → markers verschijnen op de route. Vink Bankjes uit → bankjes weg, andere blijven, geen nieuwe Overpass-call (network-tab). Vink weer aan → bankjes terug. Wissel naar andere route → markers updaten (mogelijk nieuwe Overpass-call). Wissel terug → cache hit (geen call). Klik op een POI → popup met naam.

- [ ] **Step 6: Commit**

```bash
git add app.js
git commit -m "feat(round-2): POI markers met emoji-icons en filter-toggle"
```

---

## Phase 3 — R2.1 Edit-modus

Het zwaarste stuk. Sleepbare waypoints, segment-cache, BRouter recompute. Wordt in 7 tasks opgedeeld.

### Task 7: Waypoint marker styling en helpers

**Files:**
- Modify: `style.css` — waypoint marker classes
- Modify: `app.js` — createWaypointMarker helper

- [ ] **Step 1: CSS toevoegen**

In `style.css`, aan het einde:

```css
.waypoint-marker {
  border-radius: 50%;
  border: 2px solid #fff;
  color: #fff;
  font-weight: bold;
  font-size: 12px;
  text-align: center;
  line-height: 22px;
  width: 26px;
  height: 26px;
  box-shadow: 0 1px 3px rgba(0,0,0,0.4);
  cursor: grab;
}

.waypoint-marker.wp-start { background: #2e7d32; }
.waypoint-marker.wp-end   { background: #c62828; }
.waypoint-marker.wp-via   { background: #0d3b80; }

.waypoint-marker:active { cursor: grabbing; }
```

- [ ] **Step 2: Helper toevoegen**

In `app.js`, na de POI-sectie maar voor `// === Form ===`-achtige sectie (kies een logische plek; `app.js`-regel rond 990 voor form-state declaraties is een goede ankerpunt — voeg ervoor toe):

```js
// === Edit-modus: waypoints ===

let formWaypoints = null;             // [{lat, lng, kind}]
let formWaypointMarkers = [];         // L.Marker[]
const segmentCache = new Map();       // segmentKey -> {path, elevation}
let recomputeAbortController = null;
let userHasEditedWaypoints = false;   // voor 'Ander voorstel' disable

function segmentKey(a, b) {
  return `${a.lat.toFixed(6)},${a.lng.toFixed(6)}|${b.lat.toFixed(6)},${b.lng.toFixed(6)}`;
}

function createWaypointMarker(wp, index, total) {
  const isStart = wp.kind === 'start';
  const isEnd = wp.kind === 'end';
  const cls = isStart ? 'wp-start' : isEnd ? 'wp-end' : 'wp-via';
  const label = isStart ? 'S' : isEnd ? 'E' : String(index);
  const html = `<div class="waypoint-marker ${cls}">${label}</div>`;
  const icon = L.divIcon({ className: '', html, iconSize: [26, 26], iconAnchor: [13, 13] });
  const m = L.marker([wp.lat, wp.lng], { icon, draggable: true });
  m._waypointKind = wp.kind;
  m._waypointIndex = total;   // wordt overschreven bij re-render
  return m;
}

function clearWaypointMarkers() {
  for (const m of formWaypointMarkers) m.remove();
  formWaypointMarkers = [];
}

function renderWaypointMarkers() {
  clearWaypointMarkers();
  if (!formWaypoints || formWaypoints.length === 0) return;
  // Loop-modus: start en end op dezelfde plek; toon alleen S
  const isLoop = formWaypoints[0].kind === 'start'
    && formWaypoints[formWaypoints.length - 1].kind === 'end'
    && formWaypoints[0].lat === formWaypoints[formWaypoints.length - 1].lat
    && formWaypoints[0].lng === formWaypoints[formWaypoints.length - 1].lng;
  let viaCounter = 0;
  formWaypoints.forEach((wp, i) => {
    if (isLoop && wp.kind === 'end') return;   // skip duplicate
    if (wp.kind === 'via') viaCounter++;
    const m = createWaypointMarker(wp, viaCounter, i);
    m._waypointIndex = i;
    m.addTo(map);
    formWaypointMarkers.push(m);
  });
}
```

- [ ] **Step 3: Manual verification**

Geen UI-wijziging nog (waypoints worden in Task 8 geinitialiseerd). Open browser, geen console-errors.

- [ ] **Step 4: Commit**

```bash
git add app.js style.css
git commit -m "scaffold(round-2): waypoint marker styling en helpers"
```

---

### Task 8: Initialiseer formWaypoints op Maak route en Bewerk

**Files:**
- Modify: `app.js` — uitbreidingen in f-generate, openForm, closeForm

- [ ] **Step 1: Init in f-generate**

In `app.js`, in de `f-generate` click-handler (~regel 1120), direct na het bepalen van `formPath = result.path;` (~regel 1138), voeg toe:

```js
    // Initialiseer waypoints (planner-output)
    if (isLoop) {
      formWaypoints = [
        { lat: formStart.lat, lng: formStart.lng, kind: 'start' },
        { lat: formStart.lat, lng: formStart.lng, kind: 'end' },
      ];
    } else {
      formWaypoints = [
        { lat: formStart.lat, lng: formStart.lng, kind: 'start' },
        { lat: formEnd.lat, lng: formEnd.lng, kind: 'end' },
      ];
    }
    userHasEditedWaypoints = false;
    segmentCache.clear();
    // Cache het hele path als één segment voor de waypoints
    segmentCache.set(segmentKey(formWaypoints[0], formWaypoints[formWaypoints.length - 1]), {
      path: formPath, elevation: formElevation,
    });
    renderWaypointMarkers();
```

- [ ] **Step 2: Init in f-alternative**

In de `f-alternative` click-handler (~regel 1153), direct na `formPath = result.path;`:

```js
    // Reset waypoints (geen handmatige edits)
    formWaypoints = [
      { lat: formStart.lat, lng: formStart.lng, kind: 'start' },
      { lat: formStart.lat, lng: formStart.lng, kind: 'end' },
    ];
    userHasEditedWaypoints = false;
    segmentCache.clear();
    segmentCache.set(segmentKey(formWaypoints[0], formWaypoints[formWaypoints.length - 1]), {
      path: formPath, elevation: formElevation,
    });
    renderWaypointMarkers();
```

- [ ] **Step 3: Restore in openForm bij Bewerk**

In `app.js`, in `openForm()` (~regel 1244), na `formPath = existing?.path ? existing.path.slice() : null;` (~regel 1266), voeg toe:

```js
  formWaypoints = existing?.waypoints ? existing.waypoints.map(w => ({ ...w })) : null;
  userHasEditedWaypoints = false;
  segmentCache.clear();
  if (formWaypoints && formPath && formMode === 'planned') {
    // Cache het volledige pad onder de start→end key zodat onveranderd opnieuw renderen geen call doet
    segmentCache.set(segmentKey(formWaypoints[0], formWaypoints[formWaypoints.length - 1]), {
      path: formPath, elevation: formElevation,
    });
  }
  renderWaypointMarkers();
```

- [ ] **Step 4: Reset in closeForm**

In `closeForm()` (~regel 1369), aan het einde, voeg toe:

```js
  formWaypoints = null;
  clearWaypointMarkers();
  segmentCache.clear();
  userHasEditedWaypoints = false;
  if (recomputeAbortController) { recomputeAbortController.abort(); recomputeAbortController = null; }
```

- [ ] **Step 5: Persisteer waypoints op Opslaan**

In de `ownForm` submit-handler (~regel 1383), in het route-object (~regel 1400), voeg toe:

```js
    waypoints: formMode === 'planned' && formWaypoints
      ? formWaypoints.map(w => ({ ...w }))
      : undefined,
```

- [ ] **Step 6: Manual verification**

Plan een rondje → S- en E-marker zichtbaar, sleepbaar (visueel). Plan punt-naar-punt → S en E op verschillende plekken. Open `Bewerk` op een eerder gemaakte planned-route na save → waypoints zichtbaar. Sluit form en heropen → schoon.

- [ ] **Step 7: Commit**

```bash
git add app.js
git commit -m "feat(round-2): initialiseer en persisteer formWaypoints"
```

---

### Task 9: recomputeFromWaypoints met segment-cache en AbortController

**Files:**
- Modify: `app.js` — kern-functie voor edit-modus

- [ ] **Step 1: Voeg recomputeFromWaypoints toe**

In `app.js`, in de edit-modus-sectie (na de helpers van Task 7, voor de hookers van Task 10):

```js
async function fetchSegment(a, b, signal) {
  const key = segmentKey(a, b);
  if (segmentCache.has(key)) return segmentCache.get(key);
  const res = await fetch(
    `${BROUTER_URL}?lonlats=${a.lng},${a.lat}|${b.lng},${b.lat}&profile=${BROUTER_PROFILE}&alternativeidx=0&format=geojson`,
    { signal }
  );
  if (!res.ok) throw new Error(`BRouter HTTP ${res.status}`);
  const data = await res.json();
  const coords = data.features[0].geometry.coordinates;
  const path = coords.map(([lng, lat]) => [lat, lng]);
  const hasEle = coords.every(c => c.length >= 3);
  const elevation = hasEle ? coords.map(c => c[2]) : null;
  const result = { path, elevation };
  segmentCache.set(key, result);
  return result;
}

async function recomputeFromWaypoints() {
  if (!formWaypoints || formWaypoints.length < 2) return;
  if (recomputeAbortController) recomputeAbortController.abort();
  recomputeAbortController = new AbortController();
  const signal = recomputeAbortController.signal;

  const status = document.getElementById('f-generate-status');
  if (status) status.textContent = 'Rekenen…';

  try {
    const segments = [];
    for (let i = 0; i < formWaypoints.length - 1; i++) {
      const seg = await fetchSegment(formWaypoints[i], formWaypoints[i + 1], signal);
      segments.push(seg);
    }
    if (signal.aborted) return;

    // Concatenateer paths (skip duplicate connection points)
    const fullPath = [];
    let fullElevation = [];
    let allHaveElevation = true;
    segments.forEach((seg, i) => {
      const start = i === 0 ? 0 : 1;
      for (let j = start; j < seg.path.length; j++) {
        fullPath.push(seg.path[j]);
        if (seg.elevation) fullElevation.push(seg.elevation[j]);
        else allHaveElevation = false;
      }
    });
    if (!allHaveElevation) fullElevation = null;

    formPath = fullPath;
    formElevation = fullElevation;
    formAscentM = fullElevation ? sumPositiveDeltas(fullElevation) : 0;
    fDistance.value = String(computeSegmentsLengthKm([formPath]));
    redrawFormPreview();
    renderWaypointMarkers();
    renderElevationProfile(formPath, formElevation);
    if (status) {
      const mins = estimateWalkingMinutes(parseFloat(fDistance.value), formAscentM);
      status.textContent = `${fDistance.value} km${mins ? ` — ~${formatDuration(mins)}` : ''}`;
    }
    snapshotFormDraft();
    updateAlternativeButton();
  } catch (err) {
    if (err.name === 'AbortError') return;
    console.warn('Recompute mislukt', err);
    if (status) status.textContent = 'Routering mislukt';
    renderWaypointMarkers();    // herstel positie van markers naar formWaypoints
  }
}
```

- [ ] **Step 2: Manual verification**

Geen directe UI-wijziging — functie is gedefinieerd maar nog niet aangeroepen. Browser laadt zonder errors.

- [ ] **Step 3: Commit**

```bash
git add app.js
git commit -m "feat(round-2): recomputeFromWaypoints met segment-cache en AbortController"
```

---

### Task 10: Wire dragend op waypoints (incl. loop-modus mirroring)

**Files:**
- Modify: `app.js` — extend renderWaypointMarkers met dragend handlers

- [ ] **Step 1: Drag-handler in renderWaypointMarkers**

In `app.js`, in `renderWaypointMarkers` (Task 7), na `formWaypointMarkers.push(m);`, voeg dragend-listener toe:

```js
    m.on('dragend', () => {
      const newLatLng = m.getLatLng();
      const idx = m._waypointIndex;
      formWaypoints[idx] = { ...formWaypoints[idx], lat: newLatLng.lat, lng: newLatLng.lng };
      // Loop-modus: drag van start mirrort naar end (en vv)
      const first = formWaypoints[0];
      const last = formWaypoints[formWaypoints.length - 1];
      const isLoop = first.kind === 'start' && last.kind === 'end';
      if (isLoop) {
        if (idx === 0) {
          formWaypoints[formWaypoints.length - 1] = { ...last, lat: newLatLng.lat, lng: newLatLng.lng };
        } else if (idx === formWaypoints.length - 1) {
          formWaypoints[0] = { ...first, lat: newLatLng.lat, lng: newLatLng.lng };
        }
      }
      // Invalideer aangrenzende segmenten in cache
      if (idx > 0) segmentCache.delete(segmentKey(formWaypoints[idx - 1], formWaypoints[idx]));
      if (idx < formWaypoints.length - 1) segmentCache.delete(segmentKey(formWaypoints[idx], formWaypoints[idx + 1]));
      userHasEditedWaypoints = true;
      recomputeFromWaypoints();
    });
```

- [ ] **Step 2: Manual verification**

Plan een rondje. Sleep S-marker → status toont `Rekenen…`, daarna nieuwe afstand. Pad tekent zich opnieuw. Network-tab: 1 BRouter-call (loop, want start=end krijgt zelfde lat/lng). Plan punt-naar-punt, sleep S → status updates, pad blijft van S naar E lopen, 1 BRouter-call. Sleep snel achter elkaar → vorige call wordt geaborteerd (network-tab toont status canceled).

- [ ] **Step 3: Commit**

```bash
git add app.js
git commit -m "feat(round-2): sleep van waypoints triggert segment-recompute"
```

---

### Task 11: Wire klik-op-lijn (insert via)

**Files:**
- Modify: `app.js` — formPreviewLayer click-handler

- [ ] **Step 1: Helper voor "dichtstbijzijnde segment"**

In `app.js`, in de edit-modus-sectie:

```js
function findInsertIndex(clickLatLng) {
  // Bepaal tussen welke twee waypoints we moeten invoegen op basis van pad-positie.
  // Strategie: vind dichtstbijzijnde punt op formPath, kijk welk waypoint-paar dat punt omsluit.
  if (!formPath || !formWaypoints || formWaypoints.length < 2) return null;
  let bestIdx = 0, bestDist = Infinity;
  for (let i = 0; i < formPath.length; i++) {
    const d = haversine(formPath[i], [clickLatLng.lat, clickLatLng.lng]);
    if (d < bestDist) { bestDist = d; bestIdx = i; }
  }
  // Map formPath-index naar waypoint-paar via cumulatieve fractie
  const totalLen = formPath.length;
  const fraction = bestIdx / Math.max(totalLen - 1, 1);
  const segmentCount = formWaypoints.length - 1;
  let segIdx = Math.floor(fraction * segmentCount);
  if (segIdx < 0) segIdx = 0;
  if (segIdx >= segmentCount) segIdx = segmentCount - 1;
  return { afterIndex: segIdx, lat: formPath[bestIdx][0], lng: formPath[bestIdx][1] };
}

function handleFormPathClick(ev) {
  if (!formWaypoints) return;
  const inserted = findInsertIndex(ev.latlng);
  if (!inserted) return;
  const newWp = { lat: inserted.lat, lng: inserted.lng, kind: 'via' };
  formWaypoints.splice(inserted.afterIndex + 1, 0, newWp);
  // Invalideer het oude segment dat we nu opbreken
  segmentCache.delete(segmentKey(formWaypoints[inserted.afterIndex], formWaypoints[inserted.afterIndex + 2]));
  userHasEditedWaypoints = true;
  recomputeFromWaypoints();
}
```

- [ ] **Step 2: Hook in redrawFormPreview**

In `app.js`, in `redrawFormPreview` (~regel 1208), direct na het regelgedeelte `formPreviewLayer = L.polyline(formPath, …).addTo(map);` (~regel 1221), voeg toe:

```js
    formPreviewLayer.on('click', handleFormPathClick);
```

- [ ] **Step 3: Manual verification**

Plan een rondje. Klik ergens op de blauwe lijn → nieuwe via-marker (blauw, met `1`) verschijnt op die plek, status `Rekenen…`, daarna nieuwe pad-vorm. Network: 2 BRouter-calls (`prev→via`, `via→next`). Klik nog een keer op een ander deel van de lijn → marker `2` erbij, opnieuw 2 calls.

- [ ] **Step 4: Commit**

```bash
git add app.js
git commit -m "feat(round-2): klik op route-lijn voegt via-waypoint in"
```

---

### Task 12: Wire × op via-popup (verwijder via)

**Files:**
- Modify: `app.js` — popup met ×-knop in createWaypointMarker / renderWaypointMarkers

- [ ] **Step 1: Popup voor via-markers**

In `app.js`, in `renderWaypointMarkers` (Task 7), in de loop voor het toevoegen van markers, na `formWaypointMarkers.push(m);` en voor de dragend-handler uit Task 10, voeg toe:

```js
    if (wp.kind === 'via') {
      const popup = L.popup({ closeButton: false, autoClose: true });
      popup.setContent(`<button class="via-remove-btn" data-wp-idx="${i}">× verwijder</button>`);
      m.bindPopup(popup);
      m.on('popupopen', (ev) => {
        const btn = ev.popup.getElement().querySelector('.via-remove-btn');
        if (btn) {
          btn.addEventListener('click', () => removeViaWaypoint(i), { once: true });
        }
      });
    }
```

- [ ] **Step 2: removeViaWaypoint helper**

In `app.js`, in de edit-modus-sectie:

```js
function removeViaWaypoint(idx) {
  if (!formWaypoints || idx <= 0 || idx >= formWaypoints.length - 1) return;
  if (formWaypoints[idx].kind !== 'via') return;
  // Invalideer beide aangrenzende segmenten en bouw nieuwe key
  segmentCache.delete(segmentKey(formWaypoints[idx - 1], formWaypoints[idx]));
  segmentCache.delete(segmentKey(formWaypoints[idx], formWaypoints[idx + 1]));
  formWaypoints.splice(idx, 1);
  userHasEditedWaypoints = true;
  recomputeFromWaypoints();
}
```

- [ ] **Step 3: CSS voor knop**

In `style.css`, aan het einde:

```css
.via-remove-btn {
  background: #c62828;
  color: #fff;
  border: none;
  padding: 4px 10px;
  border-radius: 4px;
  cursor: pointer;
  font-size: 13px;
}
```

- [ ] **Step 4: Manual verification**

Plan een rondje, klik op de lijn om een via toe te voegen. Klik op de via-marker → popup met `× verwijder`-knop. Klik op de knop → via verdwijnt, pad herberekent (1 BRouter-call). Marker `1`-label klopt nog steeds als er meerdere via's zijn (ze worden opnieuw genummerd in renderWaypointMarkers).

- [ ] **Step 5: Commit**

```bash
git add app.js style.css
git commit -m "feat(round-2): verwijder via-waypoint via popup-knop"
```

---

### Task 13: Disable 'Ander voorstel' bij handmatige edits

**Files:**
- Modify: `app.js` — extend updateAlternativeButton

- [ ] **Step 1: Update updateAlternativeButton**

In `app.js`, vervang `updateAlternativeButton` (~regel 1002) door:

```js
function updateAlternativeButton() {
  const btn = document.getElementById('f-alternative');
  if (!btn) return;
  const isLoop = document.getElementById('f-is-loop').checked;
  const hasGenerated = !!formPath;
  const tooManyWaypoints = formWaypoints && formWaypoints.length > 2;
  const showButton = isLoop && hasGenerated;
  btn.classList.toggle('hidden', !showButton);
  btn.disabled = userHasEditedWaypoints || tooManyWaypoints;
  if (btn.disabled && showButton) {
    btn.title = 'Eerst de handmatige aanpassingen weggooien';
  } else {
    btn.title = '';
  }
}
```

- [ ] **Step 2: Roep aan na recompute**

Al gedaan in Task 9 (`recomputeFromWaypoints` roept `updateAlternativeButton` aan).

- [ ] **Step 3: Manual verification**

Plan een rondje → `Ander voorstel`-knop is enabled. Sleep S → knop wordt disabled, tooltip toont reden. Druk `Maak route` opnieuw → reset, knop weer enabled. Voeg een via toe (klik op lijn) → knop blijft disabled (tooManyWaypoints).

- [ ] **Step 4: Commit**

```bash
git add app.js
git commit -m "feat(round-2): disable Ander voorstel na handmatige waypoint-edits"
```

---

### Task 14: Final integration check

**Files:** geen (alleen verificatie en eventuele fixes)

- [ ] **Step 1: Live deploy**

```bash
git push
```

Wacht 1-2 min, open `https://tymen4.github.io/wandelen-westbetuwe/`.

- [ ] **Step 2: End-to-end manual run**

Doorloop op de live site:

1. **R2.2 Hoogteprofiel.** Selecteer een eigen route met elevation → profiel toont. Hover → marker beweegt op kaart. Sluit/wissel → profiel verdwijnt of update.
2. **R2.3 POI's.** Open paneel → POI's verschijnen. Filter aan/uit → markers updaten direct. Wissel route → cache hit/miss correct.
3. **R2.1 Edit-modus.** Plan rondje → sleep S → pad herberekent. Klik op lijn → via erbij. Klik × op via → via weg. Save → herlaad pagina → Bewerk de route → waypoints zichtbaar.
4. **Console.** Geen errors gedurende alle bovenstaande acties.

- [ ] **Step 3: Update memory bij afronding**

Als alles werkt: noteer in MEMORY.md (apart commit, niet verplicht voor het project zelf):

```bash
# In ~/.claude/projects/.../memory/project_wandelen_app.md:
# Markeer Ronde 2 als afgerond, noteer datum
```

- [ ] **Step 4: Final commit (alleen als fixes nodig zijn)**

Eventuele fixes voortkomend uit de E2E-run committen met duidelijke berichten.

---

## Self-review tegen de spec

Per spec-sectie de coverage:

| Spec-sectie | Tasks |
|---|---|
| Datamodel — `waypoints`-veld | Task 8 (init+persist) |
| R2.1 Wanneer actief — alleen planner-routes | Task 8 (`formMode === 'planned'`) |
| R2.1 Initialisatie waypoints (loop vs p2p) | Task 8 |
| R2.1 UI markers (S/E/via) | Task 7 |
| R2.1 Sleep waypoint → 2 segmenten | Task 9 + Task 10 |
| R2.1 Klik op lijn → via insert | Task 11 |
| R2.1 × op via → remove | Task 12 |
| R2.1 Segment-cache | Task 7 (def) + Task 9 (gebruik) + Task 10/11/12 (invalidatie) |
| R2.1 AbortController | Task 9 |
| R2.1 Loop-mode mirroring | Task 10 |
| R2.1 Disable `Ander voorstel` | Task 13 |
| R2.1 Persist + restore waypoints | Task 8 |
| R2.2 HTML+CSS scaffold | Task 1 |
| R2.2 SVG-rendering + meta | Task 2 |
| R2.2 Hover sync met kaart | Task 3 |
| R2.2 Form vs route prioriteit | Task 2 (form-flows roepen aan na save vs selectOwn) |
| R2.3 Filter-paneel UI | Task 4 |
| R2.3 Filter-state persistentie | Task 4 |
| R2.3 Overpass-query (5 clauses) | Task 5 |
| R2.3 Sampling 300pt | Task 5 |
| R2.3 Client-side split (kerk vs monument) | Task 5 |
| R2.3 Markers (emoji per cat) | Task 6 |
| R2.3 Filter-toggle zonder fetch | Task 6 |
| R2.3 Cache + route-switching | Task 5 + Task 6 |
| Error handling | Verspreid (Task 5 voor Overpass, Task 9 voor BRouter) |
| Live deploy + E2E | Task 14 |

Geen open gaten gevonden.
