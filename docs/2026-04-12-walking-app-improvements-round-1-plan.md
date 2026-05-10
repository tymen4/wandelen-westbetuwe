# Walking app improvements — Round 1 implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bug B oplossen, planner-routes herbruikbaar/variabel maken (alternative round-trips, omdraaien, GPX-import), wandeltijd-schatting toevoegen, draft-state in localStorage en alle planner-routes voorzien van elevation/ascent-data zodat ronde 2 (hoogteprofiel + edit-modus) hierop kan bouwen.

**Architecture:** Statische site (HTML/CSS/JS, geen build, geen npm). Alle wijzigingen in `app.js`, `index.html`, `style.css`. Eén refactor van `brouterRoute()` zodat alle BRouter-callers automatisch elevation/ascent meekrijgen. Migratie van `ownRoutes` in `loadOwnRoutes` + asynchrone backfill na initial render. Datamodel-uitbreiding is backwards-compatible (alle nieuwe velden optioneel).

**Tech Stack:** Vanilla JS, Leaflet 1.9 (via CDN), BRouter REST API (`brouter.de`), Nominatim, Overpass, localStorage. Geen test-framework — verificatie via handmatige browser-checks (`index.html` open in een lokale browser, hard refresh na elke wijziging).

**Reference:** Spec staat in `docs/2026-04-11-walking-app-improvements-design.md`. Deze plan dekt **alleen ronde 1**. Ronde 2 (edit-modus, hoogteprofiel, POI's) krijgt een eigen plan zodra ronde 1 in gebruik is.

**Line numbers in this plan refer to the original file state at commit `49b4e79`.** Na elke task verschuiven regels. Wanneer een latere task een regelnummer noemt, gebruik dan de unieke functie- of variabelenaam uit het code-blok om de plek te vinden (bijvoorbeeld `wireEndpointControls('end')` of `function closeForm`) en niet het letterlijke regelnummer.

---

## File overview

| File | Wijzigingen |
|---|---|
| `app.js` | Alle code-wijzigingen: helpers, BRouter-refactor, migratie, button-handlers |
| `index.html` | Twee nieuwe knoppen in `#planner-fields` (`Ander voorstel`, `Importeer GPX`) + verborgen file-input |
| `style.css` | Donkerdere blauwtinten + style voor de twee nieuwe knoppen |

Geen nieuwe bestanden in ronde 1.

---

## Task 1: BRouter refactor — return `{path, elevation, ascentM}`

**Files:**
- Modify: `app.js:699-732` (brouterRoute, brouterPointToPoint, brouterRoundTrip)
- Modify: `app.js:960-985` (generate-handler die `path` consumeert)

**Why first:** Alle latere taken (Naismith, Bug B backfill, GPX import, ronde 2) leunen op deze nieuwe interface. Eén keer goed refactoren voorkomt herhaaldelijk dezelfde plek aanraken.

- [ ] **Step 1: Voeg helper `sumPositiveDeltas` toe direct boven `brouterRoute`**

In `app.js`, voeg deze functie in **vlak boven regel 699** (`// === BRouter routing ===` blok):

```js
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
```

- [ ] **Step 2: Vervang `brouterRoute` (regel 699-712)**

```js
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
```

- [ ] **Step 3: `brouterPointToPoint` en `brouterRoundTrip` blijven intact**

Geen wijziging nodig — ze geven het object van `brouterRoute` direct door. Bevestig handmatig dat regels 714-732 onveranderd zijn.

- [ ] **Step 4: Update generate-handler in `app.js:960-985`**

Vervang het gehele `document.getElementById('f-generate').addEventListener(...)` blok met:

```js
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
    status.textContent = `Route van ${fDistance.value} km gemaakt`;
    updateAlternativeButton();
    updateSaveEnabled();
  } catch (err) {
    status.textContent = 'Fout: ' + err.message;
  }
});
```

> Let op: dit blok verwijst naar variabelen `formElevation`, `formAscentM`, `roundTripSeed` en functie `updateAlternativeButton` die in latere stappen worden toegevoegd. Voeg ze nu alvast als stub toe.

- [ ] **Step 5: Stubs voor toekomstige variabelen toevoegen**

Direct na regel 861 (`let formPath = null;`), voeg toe:

```js
let formElevation = null;                 // Array<number> | null
let formAscentM = 0;
let roundTripSeed = 0;                    // 0 = eerste voorstel; ander voorstel verhoogt
function updateAlternativeButton() { /* gevuld in Task 5 */ }
```

- [ ] **Step 6: `closeForm()` reset de nieuwe state**

In `app.js:1067-1073`, vervang `closeForm`:

```js
function closeForm() {
  formOverlay.classList.add('hidden');
  clearFormPreview();
  editingId = null;
  formStart = null; formEnd = null; pickMode = null;
  formPath = null;
  formElevation = null;
  formAscentM = 0;
  roundTripSeed = 0;
}
```

- [ ] **Step 7: `openForm()` herstelt elevation/ascent uit bestaande route**

In `app.js:1019-1025`, na de bestaande regel `formPath = existing?.path ? existing.path.slice() : null;`, voeg toe:

```js
  formElevation = existing?.elevation ? existing.elevation.slice() : null;
  formAscentM   = existing?.ascentM ?? 0;
  roundTripSeed = 0;
```

- [ ] **Step 8: `submit`-handler slaat elevation/ascent op**

In `app.js:1077-1105` (form submit), vervang het `route` object zodat het de nieuwe velden meeneemt:

```js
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
    ascentM: formAscentM || 0,
    mode: formMode,
    createdAt: editingId ? ownRoutes.find(r => r.id === editingId)?.createdAt || Date.now() : Date.now()
  };
```

- [ ] **Step 9: Verifieer in browser**

1. Open `index.html` in een browser (dubbel-klik of via `file://` URL — geen server nodig).
2. Tab "Mijn routes" → `+ Nieuwe route` → `Route plannen`.
3. Vul start in (bv. Geldermalsen-station via `Zoek adres`), vink rondje aan, kies 5 km, klik `Maak route`.
4. Verwacht: blauwe lijn op de kaart, status `Route van ~5,X km gemaakt`.
5. Open browser console — geen errors.
6. Klik `Opslaan`. Open de route opnieuw via `Bewerk` — controleer dat de blauwe lijn weer verschijnt en geen errors.

- [ ] **Step 10: Commit**

```bash
git add app.js
git commit -m "refactor: brouterRoute returns {path, elevation, ascentM}"
```

---

## Task 2: Donkerdere blauwtinten

**Files:**
- Modify: `app.js` (5 plekken met `#1565c0`)
- Modify: `style.css` (3 plekken met `#1565c0`)

**Why second:** Triviaal, onafhankelijk, instant zichtbaar verschil. Goed om vroeg te kunnen valideren tegen de topografische kaart en zo nodig aan te passen.

- [ ] **Step 1: Vervang in `app.js`**

Vervang **álle** voorkomens van `#1565c0` in `app.js` door `#0d3b80`:

- `app.js:636` — `pathLayer = L.polyline(r.path, { color: '#1565c0', ... })`
- `app.js:651` — dashed line
- `app.js:668` — `selectedOwnPathLayer` (hier ook `weight:5` behouden)
- `app.js:996` — `formPreviewLayer` (solid)
- `app.js:1001` — `formPreviewLayer` (dashed fallback)

Voor de **selected** variant op regel 668, gebruik een nóg donkerdere tint zodat het verschil tussen normale en geselecteerde route zichtbaar blijft:

```js
selectedOwnPathLayer = L.polyline(route.path, { color:'#082658', weight:5, opacity:0.95 }).addTo(map);
```

- [ ] **Step 2: Vervang in `style.css`**

In `style.css`, vervang `#1565c0` door `#0d3b80` op:
- regel 27 — `.endpoint-marker.endpoint-end`
- regel 32 — `#list-own .list-item strong`
- regel 44 — `.edit-own, .gpx-own` (border + color)
- regel 45 — `.edit-own:hover, .gpx-own:hover` (background)

Een snelle sed-style aanpak: zoek-en-vervang `#1565c0` → `#0d3b80` over `style.css`.

- [ ] **Step 3: Verifieer in browser**

1. Hard-refresh `index.html` (Ctrl+F5).
2. Open een eigen geplande route, controleer dat de lijn duidelijk donkerder oogt op de OpenTopoMap-achtergrond.
3. Selecteer 'm — controleer dat de selected variant nog iets donkerder is dan de niet-geselecteerde.
4. Als `#0d3b80` in jouw ogen nog te licht is op de echte topografische tegels: vervang door `#0a2e6b` en herhaal.

- [ ] **Step 4: Commit**

```bash
git add app.js style.css
git commit -m "style: darker blue for planner routes (better contrast on topo map)"
```

---

## Task 3: Bug B fix — migratie + asynchrone backfill van planner-paden

**Files:**
- Modify: `app.js:529-562` (`loadOwnRoutes`, `migrateRoute`)
- Modify: `app.js` na de bestaande `migrateRoute` (nieuwe functie `backfillMissingPaths`)
- Modify: `app.js` (init-aanroep — bottom van het bestand)

**Why third:** Zonder Task 1 zou backfill geen elevation/ascent kunnen vullen. Met Task 1 gedaan kan elke gemigreerde route meteen volledige data krijgen.

- [ ] **Step 1: Verruim `migrateRoute` om backfill te markeren**

Vervang `migrateRoute` (`app.js:540-562`) met:

```js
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
```

- [ ] **Step 2: Voeg `backfillMissingPaths` toe direct na `migrateRoute`**

```js
async function backfillMissingPaths() {
  const todo = ownRoutes.filter(r => r._needsBackfill);
  if (todo.length === 0) return;
  console.log(`Backfill: ${todo.length} planned routes zonder pad`);
  for (const r of todo) {
    try {
      const isLoop = r.start.lat === r.end.lat && r.start.lng === r.end.lng;
      let result;
      if (isLoop) {
        // Geen target-km bekend → gebruik distanceKm of fallback 5km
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
    // 500ms pauze tussen calls om BRouter niet te belasten
    await new Promise(res => setTimeout(res, 500));
  }
}
```

- [ ] **Step 3: Roep `backfillMissingPaths()` aan na initial render**

Zoek in `app.js` waar `loadOwnRoutes()` wordt aangeroepen tijdens init (vermoedelijk dichtbij `renderOwnList()` / `renderOwnMarkers()`). Voeg direct daarna toe:

```js
backfillMissingPaths();
```

Geen `await` — we willen de UI niet blokkeren. Gebruik Grep om de exacte regel te vinden:

Run: zoek met Grep tool in `app.js` naar `loadOwnRoutes()` zonder definitie (de aanroep, niet de declaratie op regel 529).

- [ ] **Step 4: Verifieer in browser**

1. Open DevTools → Application → Local Storage → key `wandelen-westbetuwe-routes`.
2. Bewerk handmatig één bestaande planned route: verwijder het `path` veld (zet op `null`) en zorg dat `mode: "planned"`. Save de localStorage-waarde.
3. Hard-refresh.
4. Verwacht: in de console verschijnt `Backfill: 1 planned routes zonder pad`. Na ~1 seconde verschijnt de blauwe lijn op de kaart.
5. Bekijk de localStorage opnieuw — `path` is gevuld, `_needsBackfill` is weg.

- [ ] **Step 5: Commit**

```bash
git add app.js
git commit -m "fix: backfill missing paths for legacy planned routes (bug B)"
```

---

## Task 4: Wandeltijd (Naismith) in popup, lijst en form-status

**Files:**
- Modify: `app.js` (helper-functies + drie call sites)

**Why fourth:** Heel klein, gebruikt `ascentM` die nu uit Task 1 + Task 3 beschikbaar is.

- [ ] **Step 1: Voeg helpers toe (vlak boven `// === Eigen routes: lijst & markers ===` op regel 568)**

```js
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
```

- [ ] **Step 2: Toon wandeltijd in routelijst (`app.js:602`)**

Vervang de meta-regel:

```js
      `<span class="meta">${r.date || ''} · ${r.distanceKm ?? '?'} km · ${escapeHtml(r.start.address || '')}</span><br>` +
```

door:

```js
      `<span class="meta">${r.date || ''} · ${r.distanceKm ?? '?'} km${
        r.distanceKm ? ` · ~${formatDuration(estimateWalkingMinutes(r.distanceKm, r.ascentM))}` : ''
      } · ${escapeHtml(r.start.address || '')}</span><br>` +
```

- [ ] **Step 3: Toon wandeltijd in marker-popups**

In `renderOwnMarkers` (`app.js:626-655`), vervang de twee `bindPopup`-regels:

Regel 641:
```js
    sm.bindPopup(`<strong>${escapeHtml(r.name)}</strong><br>${
      r.distanceKm ? `${r.distanceKm} km · ~${formatDuration(estimateWalkingMinutes(r.distanceKm, r.ascentM))}<br>` : ''
    }start: ${escapeHtml(r.start.address||'')}`);
```

Regel 647:
```js
      em.bindPopup(`<strong>${escapeHtml(r.name)}</strong><br>${
        r.distanceKm ? `${r.distanceKm} km · ~${formatDuration(estimateWalkingMinutes(r.distanceKm, r.ascentM))}<br>` : ''
      }eind: ${escapeHtml(r.end.address||'')}`);
```

- [ ] **Step 4: Toon wandeltijd in form-status na `Maak route`**

In de generate-handler uit Task 1, vervang:
```js
status.textContent = `Route van ${fDistance.value} km gemaakt`;
```
door:
```js
const mins = estimateWalkingMinutes(parseFloat(fDistance.value), formAscentM);
status.textContent = `Route van ${fDistance.value} km gemaakt${mins ? ` — ~${formatDuration(mins)}` : ''}`;
```

- [ ] **Step 5: Verifieer in browser**

1. Hard-refresh.
2. Open Mijn routes — controleer dat opgeslagen routes nu de wandeltijd in de meta-regel hebben.
3. Klik op een marker — popup toont wandeltijd.
4. Plan een nieuwe route — status onder de knop bevat `~X u Y min`.
5. Sanity check: 5 km plat ≈ 60 min; 5 km met 200m klim ≈ 80 min.

- [ ] **Step 6: Commit**

```bash
git add app.js
git commit -m "feat: walking time estimate (Naismith) in list, popup and form status"
```

---

## Task 5: Round-trip varianten — `Ander voorstel` knop

**Files:**
- Modify: `index.html` (nieuwe knop in `#planner-fields`)
- Modify: `style.css` (knop-styling)
- Modify: `app.js:718-732` (`brouterRoundTrip` accepteert seed)
- Modify: `app.js` (event-handler voor de knop, `updateAlternativeButton`)

- [ ] **Step 1: Update `brouterRoundTrip` om seed te accepteren**

Vervang `app.js:718-732`:

```js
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
```

- [ ] **Step 2: Voeg de knop toe in `index.html`**

In `index.html`, regel 132 (`<button type="button" id="f-generate">Maak route</button>`), vervang door:

```html
        <div class="planner-actions">
          <button type="button" id="f-generate">Maak route</button>
          <button type="button" id="f-alternative" class="hidden">Ander voorstel</button>
        </div>
        <span id="f-generate-status" class="meta"></span>
```

- [ ] **Step 3: CSS voor de knoprij**

In `style.css`, voeg toe (onder regel 93 waar `#f-generate` staat):

```css
.planner-actions { display:flex; gap:0.5rem; }
.planner-actions button { flex:1; padding:0.5rem; border:none; border-radius:4px; cursor:pointer; font-weight:500; }
#f-generate { background:#2e7d32; color:white; }
#f-alternative { background:#0d3b80; color:white; }
#f-alternative:disabled { background:#90a4ae; cursor:not-allowed; }
```

Verwijder de oude `#f-generate { ... }` regel uit `style.css` (regel 93) — die wordt nu gedekt door de twee nieuwe regels.

- [ ] **Step 4: Implementeer `updateAlternativeButton` en de click-handler**

Vervang de stub uit Task 1 (`function updateAlternativeButton() { /* gevuld in Task 5 */ }`) met:

```js
function updateAlternativeButton() {
  const btn = document.getElementById('f-alternative');
  if (!btn) return;
  const isLoop = document.getElementById('f-is-loop').checked;
  const visible = isLoop && !!formPath;
  btn.classList.toggle('hidden', !visible);
}
```

Voeg direct na de bestaande generate-handler (zie Task 1, na de `}); ` op het einde van het blok) toe:

```js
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
  } catch (err) {
    status.textContent = 'Fout: ' + err.message;
  }
});
```

- [ ] **Step 5: Reset zichtbaarheid bij togglen `is-loop`**

In `app.js:953-958`, vervang de change-handler:

```js
document.getElementById('f-is-loop').addEventListener('change', (e) => {
  const isLoop = e.target.checked;
  document.getElementById('f-target-km-label').classList.toggle('hidden', !isLoop);
  document.querySelectorAll('.endpoint-field')[1].classList.toggle('hidden', isLoop);
  updateAlternativeButton();
});
```

En zorg dat in `openForm` (`app.js:1042` na `document.getElementById('f-is-loop').checked = false;`) ook `updateAlternativeButton()` wordt aangeroepen.

- [ ] **Step 6: Verifieer in browser**

1. Hard-refresh.
2. Plan een rondje van 5 km. Controleer dat na `Maak route` de knop `Ander voorstel` verschijnt.
3. Klik 3× op `Ander voorstel`. Verwacht: 3 verschillende blauwe lijnen, status telkens `Voorstel N: ... km — ~X u Y min`.
4. Vink `Dit is een rondje` uit → knop verdwijnt. Vink weer aan → knop is verborgen tot je opnieuw `Maak route` klikt.
5. Sluit en heropen het formulier — de knop is weer verborgen tot je opnieuw genereert.

- [ ] **Step 7: Commit**

```bash
git add app.js index.html style.css
git commit -m "feat: alternative round-trip suggestions via seeded angle rotation"
```

---

## Task 6: `Omdraaien` knop in routelijst

**Files:**
- Modify: `app.js:603-605` (knoppen in `renderOwnList`)
- Modify: `app.js:612-623` (event-listeners voor knoppen)
- Modify: `app.js` (nieuwe `reverseOwnRoute` functie)
- Modify: `style.css` (optioneel: matching style voor de knop)

- [ ] **Step 1: Voeg `reverseOwnRoute` toe**

Voeg deze functie toe direct na `deleteOwnRoute` (`app.js:680-688`):

```js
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
  if (selectedOwnId === id) selectOwnRoute(r);  // hertekenen geselecteerde lijn
}
```

- [ ] **Step 2: Voeg de knop toe in `renderOwnList`**

In `app.js:603-605`, vervang het `<button>` blok met:

```js
      `<button class="edit-own" data-id="${r.id}">Bewerk</button> ` +
      `<button class="reverse-own" data-id="${r.id}">Omdraaien</button> ` +
      `<button class="gpx-own" data-id="${r.id}">GPX</button> ` +
      `<button class="delete-own" data-id="${r.id}">Verwijder</button>`;
```

- [ ] **Step 3: Voeg de event-listener toe**

In `app.js:612-623` (waar de andere knoppen aan listeners worden gekoppeld), voeg toe:

```js
  listOwn.querySelectorAll('.reverse-own').forEach(btn => btn.addEventListener('click', (e) => {
    e.stopPropagation();
    reverseOwnRoute(Number(btn.dataset.id));
  }));
```

- [ ] **Step 4: Style de knop hetzelfde als `.edit-own` / `.gpx-own`**

In `style.css:44-45`, vervang:

```css
.edit-own, .gpx-own { margin-top:0.3rem; background:transparent; border:1px solid #0d3b80; color:#0d3b80; padding:0.2rem 0.5rem; border-radius:3px; cursor:pointer; }
.edit-own:hover, .gpx-own:hover { background:#0d3b80; color:white; }
```

door:

```css
.edit-own, .gpx-own, .reverse-own { margin-top:0.3rem; background:transparent; border:1px solid #0d3b80; color:#0d3b80; padding:0.2rem 0.5rem; border-radius:3px; cursor:pointer; }
.edit-own:hover, .gpx-own:hover, .reverse-own:hover { background:#0d3b80; color:white; }
```

- [ ] **Step 5: Verifieer in browser**

1. Hard-refresh.
2. Mijn routes → klik `Omdraaien` op een opgeslagen geplande route.
3. Verwacht: S- en E-marker wisselen, blauwe lijn loopt nog steeds dezelfde weg, afstand gelijk.
4. Klik nog eens — terug bij origineel.
5. Geen errors in console.

- [ ] **Step 6: Commit**

```bash
git add app.js style.css
git commit -m "feat: reverse own route button"
```

---

## Task 7: GPX-import in formulier

**Files:**
- Modify: `index.html` (knop + verborgen file-input in `#planner-fields`)
- Modify: `app.js` (functie `importGpxFile` + handler)

- [ ] **Step 1: Voeg knop + input toe in `index.html`**

In `index.html`, in het `#planner-fields` blok (na de `.planner-actions` die in Task 5 is toegevoegd), voeg toe:

```html
        <button type="button" id="f-import-gpx">Importeer GPX</button>
        <input type="file" id="f-gpx-file" accept=".gpx" hidden>
```

- [ ] **Step 2: Voeg `importGpxFile` toe**

Voeg deze functie toe direct boven het `// === Eigen routes: form (add/edit) ===` blok (rond `app.js:734`):

```js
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
```

- [ ] **Step 3: Wire de knop**

Voeg direct na de `f-alternative` event-handler (uit Task 5) toe:

```js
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
  } catch (err) {
    status.textContent = 'Importfout: ' + err.message;
  } finally {
    e.target.value = '';  // sta toe dat hetzelfde bestand opnieuw geselecteerd kan worden
  }
});
```

- [ ] **Step 4: Verifieer in browser**

1. Hard-refresh.
2. Mijn routes → `+ Nieuwe route` → `Route plannen`.
3. Klik `Importeer GPX`, selecteer een test-`.gpx` met `<ele>` tags (gebruik bv. een GPX die je eerder via `GPX` knop hebt geëxporteerd).
4. Verwacht: blauwe lijn op de kaart, naam ingevuld, afstand + wandeltijd in status, S/E markers op de uiteinden.
5. Klik `Opslaan`. Bekijk de route in de lijst — geprijsd met wandeltijd.
6. Test ook een GPX **zonder** `<ele>` — moet werken zonder fout, alleen geen ascent.
7. Test een ongeldig bestand (bv. `index.html` hernoemd naar `.gpx`) — moet een foutmelding tonen, geen crash.

- [ ] **Step 5: Commit**

```bash
git add app.js index.html
git commit -m "feat: GPX import in planner form"
```

---

## Task 8: Concept opslaan (form-draft auto-save)

**Files:**
- Modify: `app.js` (nieuwe helpers + integratie in `openForm`, submit, cancel + input-listeners)

- [ ] **Step 1: Voeg helpers toe (rond `app.js:1067`, vlak boven `closeForm`)**

```js
const FORM_DRAFT_KEY = 'route-form-draft';

function snapshotFormDraft() {
  if (editingId != null) return;  // alleen voor nieuwe routes
  if (!formStart && !fName.value && !fNote.value && !formPath) return;  // niets om op te slaan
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
```

- [ ] **Step 2: Restore-prompt in `openForm` voor nieuwe routes**

In `openForm` (`app.js:1019`), helemaal aan het begin van de functie (vóór `editingId = ...`):

```js
function openForm(existing, mode) {
  // Restore draft alleen bij echt nieuwe routes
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
  // ... rest van de bestaande functie ongewijzigd
```

- [ ] **Step 3: Trigger snapshot bij elke form-input**

Voeg toe na de bestaande `wireEndpointControls('end');` op `app.js:950`:

```js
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
```

Daarnaast moeten `setEndpoint` en de generate/alternative/import-handlers ook een snapshot triggeren. Voeg aan het einde van `setEndpoint` (`app.js:911-917`) toe:

```js
function setEndpoint(kind, point) {
  if (kind === 'start') formStart = point;
  else formEnd = point;
  document.getElementById(`f-${kind}-address`).value = point.address || '';
  updateSaveEnabled();
  redrawFormPreview();
  snapshotFormDraft();
}
```

En aan het einde van de generate-handler, alternative-handler en GPX-import-handler (in de `try` blokken na `updateSaveEnabled()`): voeg `snapshotFormDraft();` toe.

- [ ] **Step 4: Wis de draft bij submit en cancel**

In de submit-handler (`app.js:1077-1105`), na de geslaagde `saveOwnRoutes()`-call (vóór `closeForm()`):

```js
  clearFormDraft();
```

In `closeForm` (uit Task 1, stap 6), voeg toe als eerste regel:

```js
function closeForm() {
  clearFormDraft();
  // ... rest ongewijzigd
```

- [ ] **Step 5: Verifieer in browser**

1. Hard-refresh.
2. `+ Nieuwe route` → `Route plannen`. Vul naam in, kies start, plan een route.
3. Sluit het tabblad.
4. Heropen `index.html` → ga naar Mijn routes → `+ Nieuwe route` → `Route plannen`.
5. Verwacht: confirm-dialoog `Een onafgemaakte route gevonden — verder gaan?`.
6. Klik `OK` → het formulier opent met alles gevuld (naam, route, status). Klik `Annuleren` daarna en open opnieuw → geen draft meer (closeForm wist).
7. Test ook: half invullen, druk `Annuleren` op het formulier → bij volgende keer geen prompt.

- [ ] **Step 6: Commit**

```bash
git add app.js
git commit -m "feat: auto-save form draft to localStorage with restore prompt"
```

---

## Final verification

- [ ] **Step 1: End-to-end smoke test**

1. Hard-refresh `index.html`.
2. Plan een nieuw rondje van 5 km in Geldermalsen → `Maak route`.
3. Klik 2× `Ander voorstel` — krijgt 2 verschillende routes.
4. `Opslaan`. Controleer in lijst: naam, afstand, wandeltijd, dorpsnaam.
5. Klik `Bewerk` → de blauwe lijn verschijnt, alle velden gevuld.
6. `Omdraaien` → S/E gewisseld.
7. Importeer een GPX → opgeslagen, lijst toont 'm met wandeltijd.
8. Open DevTools console — geen errors door de hele flow.

- [ ] **Step 2: Push naar GitHub**

```bash
git push
```

Wacht 1-2 minuten, open `https://tymen4.github.io/wandelen-westbetuwe/` en herhaal stap 1 op de live site. Controleer dat er geen console-errors zijn en dat oudere geplande routes na ~1 seconde hun blauwe lijn krijgen via backfill.

---

## Out of scope (komt in ronde 2)

- Edit-modus met expliciete waypoints (slepen, klikken-op-lijn)
- Hoogteprofiel-grafiek onder de kaart
- POI's langs de geselecteerde route
