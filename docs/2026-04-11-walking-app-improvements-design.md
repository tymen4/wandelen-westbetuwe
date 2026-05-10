# Walking-app verbeteringen — design

**Date:** 2026-04-11
**Project:** wandelen-westbetuwe
**Status:** design, awaiting implementation plan

## Goal

Twee bekende problemen in de planner oplossen en de eigen-routes-flow uitbreiden met variatie, bewerken, hoogte-info en POI's. Alles binnen de bestaande architectuur (statische site, geen build, geen extra dependencies waar het niet nodig is). Persoonlijk gebruik; deploy via GitHub Pages.

## Problems being solved

1. **Bug B — geplande paden tekenen niet betrouwbaar.** De laatste fix (`e9429f7`) zou planner-paden altijd moeten tonen, maar in de praktijk verschijnt de blauwe lijn alleen bij sommige routes. Vermoedelijke oorzaak: oudere opgeslagen routes hebben geen `path` (of geen `mode`) omdat ze vóór de planner zijn aangemaakt.
2. **Geen variatie in route-voorstellen.** `brouterRoundTrip` gebruikt altijd dezelfde drie hoeken (0°/120°/240°), dus elk rondje voor hetzelfde startpunt en dezelfde afstand is identiek. De gebruiker zit vast aan dat ene voorstel.
3. **Geen handmatige aanpassing mogelijk.** Een gegenereerde route is nu read-only. De gebruiker wil kleine variaties kunnen aanbrengen (langs een ander bos, om een drukke weg heen) zonder helemaal opnieuw te beginnen.

## Constraints

- **Geen build-stap.** Het project is een statische site (HTML/CSS/JS). Geen bundler, geen npm. Externe code mag alleen via CDN-script-tag, en alleen als het echt niet pure-JS kan.
- **Geen extra dependencies waar mogelijk.** Pure SVG voor het hoogteprofiel, geen Chart.js. Pure DOMParser voor GPX, geen `gpxpy`-equivalent.
- **Backwards-compatible localStorage.** Bestaande opgeslagen routes (`ownRoutes`) moeten blijven werken. Nieuwe velden zijn optioneel; een migratie-stap bij laden vult ontbrekende velden waar mogelijk in.
- **Topografische kaart als achtergrond.** Alle route-kleuren moeten goed leesbaar zijn op OpenTopoMap (lichte achtergrond met veel kleurdetail). De huidige `#1565c0` is te licht.
- **Personal use, ongedeelde data.** Geen rekening houden met meerdere gebruikers, geen sync, geen accounts.

## Scope en opdeling

Eén spec, twee implementatie-rondes. Ronde 2 hangt op datamodel-veranderingen die in ronde 1 al worden ingevoerd.

### Ronde 1 — Snelle wins

- **R1.1** Bug B fixen via een migratie-stap bij `loadOwnRoutes`.
- **R1.2** Donkerdere blauwtinten voor planner-lijnen, preview, en selected variant.
- **R1.3** `Ander voorstel`-knop voor round-trip generatie (rotatie + richting).
- **R1.4** `Omdraaien`-knop in de routelijst.
- **R1.5** Geschatte wandeltijd (Naismith) in popup en lijst.
- **R1.6** GPX-import in het formulier.
- **R1.7** Concept-opslaan van het formulier in localStorage.
- **R1.8** Datamodel-uitbreiding: optionele velden `elevation`, `ascentM`, `waypoints` toegevoegd (waypoints nog niet gebruikt in ronde 1).
- **R1.9** `brouterRoute()` geeft `{ path, elevation, ascentM }` terug in plaats van alleen `path`.

### Ronde 2 — Zware brokken

- **R2.1** Edit-modus met expliciete waypoints (slepen, klikken-op-lijn, verwijderen).
- **R2.2** Hoogteprofiel onder de kaart (pure SVG).
- **R2.3** POI's langs de geselecteerde route (Overpass).

## Datamodel

Eigen routes (in `localStorage['ownRoutes']`) krijgen drie nieuwe optionele velden:

```js
{
  // bestaande velden
  id, name, mode, date, note, distanceKm,
  start: { lat, lng, address },
  end:   { lat, lng, address },
  path:  [[lat, lng], …],

  // nieuw in ronde 1
  elevation: [number, number, …],   // optional; same length as path; null/missing = unknown
  ascentM:   number,                 // optional; total positive elevation gain; for Naismith

  // nieuw in ronde 2
  waypoints: [                        // optional; manual waypoints used for editing
    { lat, lng, kind: 'start' },
    { lat, lng, kind: 'via' },
    …
    { lat, lng, kind: 'end' }
  ]
}
```

Alle nieuwe velden zijn optioneel. Routes zonder deze velden blijven werken; ze missen alleen de bijbehorende UI (geen hoogteprofiel, geen wandeltijd-met-stijging, geen edit-modus tot ze opnieuw worden gegenereerd of bewerkt).

**`brouterRoute()` interface change.** De functie geeft nu `{ path, elevation, ascentM }` terug:

```js
async function brouterRoute(lonlats) {
  // … existing fetch …
  const coords = feat.geometry.coordinates;             // [[lng, lat, ele?], …]
  const path = coords.map(([lng, lat]) => [lat, lng]);
  const elevation = coords.every(c => c.length >= 3)
    ? coords.map(c => c[2])
    : null;
  const ascentM = elevation ? sumPositiveDeltas(elevation) : 0;
  return { path, elevation, ascentM };
}
```

Alle callers worden in één keer aangepast (er zijn er twee: `brouterPointToPoint` en `brouterRoundTrip`).

## Ronde 1 — Components

### R1.1 Bug B fix — migratie bij laden

In `loadOwnRoutes()`, na het parsen uit localStorage, een migratie-loop:

```js
function migrateOwnRoutes(routes) {
  let changed = false;
  for (const r of routes) {
    if (!r.mode) { r.mode = r.path ? 'planned' : 'logged'; changed = true; }
    if (r.mode === 'planned' && !r.path && r.start && r.end) {
      // Mark for async backfill — we don't block load on BRouter
      r._needsBackfill = true;
    }
  }
  if (changed) saveOwnRoutes();
  return routes;
}
```

Routes met `_needsBackfill` worden na het renderen één voor één opnieuw gerouteerd via BRouter, met `await` + 500ms pauze ertussen om de service niet te belasten. Per geslaagde backfill: `path`/`elevation`/`ascentM` invullen, `_needsBackfill` weg, opslaan, hertekenen. Per fout: `_needsBackfill` weg (we proberen niet opnieuw bij volgende load), log naar console.

Hiermee is de bug fundamenteel opgelost: élke planned route heeft na één load-cycle een `path`.

### R1.2 Donkerdere blauwtinten

Vervang in `app.js` en `style.css`:

| Oud | Nieuw |
|---|---|
| `#1565c0` (planner-paden, preview) | `#0d3b80` |
| Selected own path (`weight: 5, opacity: 0.9`) | zelfde gewicht, kleur `#082658` |
| Dashed verbindingslijn (geen path) | `#0d3b80`, `weight: 2`, `dashArray: '6 6'` |

Definitieve hex tijdens implementatie verifiëren door de live site naast OpenTopoMap te openen. Als `#0d3b80` nog te licht is: `#0a2e6b`.

### R1.3 `Ander voorstel` voor round-trip

`brouterRoundTrip(center, distanceKm, seed = 0)` krijgt een derde parameter:

```js
async function brouterRoundTrip(center, distanceKm, seed = 0) {
  const radiusKm = (distanceKm / (2 * Math.PI)) * 1.2;
  const baseAngle = (seed * 73) % 360;          // pseudo-random rotation
  const direction = seed % 2 === 0 ? 1 : -1;     // alternate clockwise/CCW
  const angles = [0, 120, 240].map(a => baseAngle + a * direction);
  // … rest unchanged …
}
```

In de planner-form:
- Naast de `Maak route`-knop (alleen zichtbaar in loop-modus, alleen na de eerste succesvolle generatie) komt een knop **`Ander voorstel`**.
- State: `let roundTripSeed = 0` op form-level. `Maak route` reset naar 0; `Ander voorstel` doet `roundTripSeed++` en herroept generatie met dezelfde center/km.
- De knop is disabled zodra de gebruiker handmatig waypoints heeft toegevoegd of versleept (relevant voor ronde 2; in ronde 1 nog niet bereikbaar).

### R1.4 `Omdraaien` knop

In `renderOwnList()` per rij naast de bestaande knoppen `Bewerk` / `GPX` / `Verwijder` een nieuwe knop **`Omdraaien`**. Klik-handler:

```js
function reverseOwnRoute(id) {
  const r = ownRoutes.find(x => x.id === id);
  if (!r) return;
  if (r.path)      r.path.reverse();
  if (r.elevation) r.elevation.reverse();
  // ascentM blijft gelijk (sum of positive deltas in reversed array = oude descent;
  // dus opnieuw uitrekenen):
  if (r.elevation) r.ascentM = sumPositiveDeltas(r.elevation);
  [r.start, r.end] = [r.end, r.start];
  if (r.waypoints) {
    r.waypoints.reverse();
    // kind labels herstellen:
    for (const w of r.waypoints) {
      if (w.kind === 'start') w.kind = 'end';
      else if (w.kind === 'end') w.kind = 'start';
    }
  }
  saveOwnRoutes();
  renderOwnList();
  renderOwnMarkers();
}
```

Geen bevestiging — is omkeerbaar door nog eens te klikken.

### R1.5 Geschatte wandeltijd (Naismith)

Pure functie:

```js
function estimateWalkingMinutes(km, ascentM = 0) {
  return Math.round(km * 12 + ascentM / 10);  // 5 km/u + 1 u per 600m stijging
}

function formatDuration(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  if (m === 0) return `${h} u`;
  return `${h} u ${m} min`;
}
```

Toegepast op:
- **Routelijst-meta:** `5,2 km · ~1 u 15 · Geldermalsen` (vervangt huidige `5,2 km · Geldermalsen`).
- **Marker-popup:** zelfde formaat.
- **Form-status na generatie:** `Route van 5,2 km gemaakt — geschat ~1 u 15`.

Bij `ascentM == 0` of ontbrekend: alleen op afstand, geen disclaimer.

### R1.6 GPX-import in formulier

Nieuwe knop in het formulier (boven `Maak route`): **`Importeer GPX`** met een verborgen `<input type="file" accept=".gpx">`. Bij selectie:

```js
async function importGpxFile(file) {
  const text = await file.text();
  const xml = new DOMParser().parseFromString(text, 'application/xml');
  if (xml.querySelector('parsererror')) throw new Error('Geen geldig GPX-bestand');
  const trk = xml.querySelector('trk');
  if (!trk) throw new Error('Geen track in GPX');
  const trkpts = trk.querySelectorAll('trkseg > trkpt');
  if (trkpts.length < 2) throw new Error('Track heeft geen punten');
  const path = [];
  const elevation = [];
  let hasEle = true;
  for (const pt of trkpts) {
    const lat = parseFloat(pt.getAttribute('lat'));
    const lng = parseFloat(pt.getAttribute('lon'));
    path.push([lat, lng]);
    const eleEl = pt.querySelector('ele');
    if (eleEl) elevation.push(parseFloat(eleEl.textContent));
    else hasEle = false;
  }
  return {
    name: trk.querySelector('name')?.textContent || file.name.replace(/\.gpx$/i, ''),
    path,
    elevation: hasEle ? elevation : null,
    ascentM: hasEle ? sumPositiveDeltas(elevation) : 0,
  };
}
```

Resultaat vult de form-state: `formPath`, `fName`, `fDistance`, `formStart` = path[0], `formEnd` = laatste path-punt, `formMode = 'planned'`. Daarna `redrawFormPreview()`. De gebruiker kan nu `Opslaan` of (na ronde 2) eerst nog bewerken.

### R1.7 Concept opslaan

Bij elke wijziging in form-velden (`input` / `change` events) wordt de huidige form-state gesynced naar `localStorage['route-form-draft']`:

```js
function snapshotFormDraft() {
  if (editingId) return;  // alleen voor nieuwe routes; bewerken bestaat al apart
  const draft = {
    formMode, formStart, formEnd, formPath,
    name: fName.value, note: fNote.value, distance: fDistance.value, date: fDate.value,
    isLoop: document.getElementById('f-is-loop').checked,
    targetKm: document.getElementById('f-target-km').value,
    savedAt: Date.now(),
  };
  localStorage.setItem('route-form-draft', JSON.stringify(draft));
}
```

Bij `openForm(null, mode)` (nieuwe route, geen bestaande):
```js
const raw = localStorage.getItem('route-form-draft');
if (raw) {
  if (confirm('Een onafgemaakte route gevonden — verder gaan? (Annuleren = weggooien)')) {
    restoreFormDraft(JSON.parse(raw));
  } else {
    localStorage.removeItem('route-form-draft');
  }
}
```

Bij `Opslaan` of `Annuleren` van het formulier: `localStorage.removeItem('route-form-draft')`.

## Ronde 2 — Components

### R2.1 Edit-modus met expliciete waypoints

**Concept.** Een geplande route bestaat uit twee dingen: een lijst handmatige `waypoints` (start, optioneel via's, eind) en het door BRouter berekende `path` ertussen. De gebruiker manipuleert alleen de waypoints; het pad volgt automatisch.

**Wanneer actief.** Edit-modus is aan zodra de form open is met `formMode === 'planned'` en er een `formPath` bestaat — dus zowel direct na `Maak route`, na `Importeer GPX`, als bij `Bewerk` van een bestaande planned route.

**UI.**
- Elk waypoint krijgt een sleepbare cirkel-marker via `L.marker(..., { draggable: true })`. Iconen:
  - `start`: groene cirkel met `S`
  - `via`: blauwe cirkel met nummer (1, 2, 3, …)
  - `end`: rode cirkel met `E`
- Het `formPath` wordt klikbaar getekend (bestaande `formPreviewLayer`).
- Klik op een via-marker → kleine popup met `×`-knop om te verwijderen.

**Acties.**

| Actie | Wat gebeurt er |
|---|---|
| Sleep waypoint | Bij `dragend`: bepaal de twee aangrenzende segmenten (`prev → this`, `this → next`), herbereken alleen die twee via BRouter, combineer met de onveranderde segmenten tot één nieuw `path` + `elevation`. |
| Klik op de blauwe lijn | Vind het dichtstbijzijnde lijnsegment (`L.GeometryUtil.closestLayerPoint` of een eigen kleine helper), bepaal tussen welke twee bestaande waypoints het valt, voeg een nieuw `via`-waypoint in op die positie, herbereken de twee nieuwe segmenten. |
| Klik `×` op een via | Verwijder waypoint, herbereken het ene segment dat de twee buren weer verbindt. |
| `Ander voorstel` | Disabled zodra `waypoints.length > 2` of zodra de gebruiker gesleept heeft (alle handmatig werk zou anders verdwijnen). |

**Interne structuur.**

```js
// Module-level state binnen de form
let formWaypoints = null;        // [{lat, lng, kind}, …]
let segmentCache = new Map();    // key: 'lat1,lng1|lat2,lng2' → { path, elevation }
let activeRouteController = null; // AbortController voor lopende BRouter-calls

async function recomputeFromWaypoints(changedIndices = null) {
  // Bepaal welke segmenten herrouteren — als changedIndices null is, alles
  // Anders: alleen segmenten i waarbij waypoint i of i+1 in changedIndices zit
  // Gebruik segmentCache voor onveranderde segmenten
  // Combineer tot één path[] + elevation[] + ascentM
  // Schrijf naar formPath, redrawFormPreview()
}
```

**Cache key.** `${a.lat.toFixed(6)},${a.lng.toFixed(6)}|${b.lat.toFixed(6)},${b.lng.toFixed(6)}`. Cache wordt opnieuw gebouwd bij `openForm` (geen persistentie).

**Persistentie.** Bij `Opslaan` worden `waypoints`, `path`, `elevation`, `ascentM` allemaal opgeslagen in de `ownRoute`. Bij heropenen weet de app weer welke punten handmatig zijn.

**Mobiel.** Leaflet markers zijn standaard sleepbaar op touch. Klik-op-lijn werkt met tap. Geen aparte mobiele code nodig.

### R2.2 Hoogteprofiel

Onder de kaart komt een uitklapbare `<details>`-element **`Hoogteprofiel`**. Inhoud: pure-SVG grafiek (~120px hoog, full width).

**Render-functie.**
```js
function renderElevationProfile(container, path, elevation) {
  if (!elevation || elevation.length < 2) { container.innerHTML = ''; return; }
  // Bereken cumulatieve afstand per punt
  // Bereken min/max hoogte
  // Bouw SVG <polyline> met punten ge-mapt naar (x = afstand, y = hoogte)
  // Voeg as-labels toe (km onder, m links)
  // Voeg een onzichtbare overlay <rect> toe met mousemove → stuur custom event 'profile-hover' met index
}
```

**Interactie.**
- Hover/tap op de grafiek → een verticale lijn op de grafiek (`<line>` element dat positie krijgt) én een tijdelijke `L.circleMarker` op de kaart op die positie. Bij `mouseleave`/`touchend`: marker weg.
- Onder de grafiek: `↑ 87 m  ↓ 91 m  ~1 u 25` (totaal stijging, totaal daling, geschatte tijd via Naismith).

**Wanneer zichtbaar.**
- Bij een geselecteerde eigen route met `elevation`-data → toon profiel van die route.
- In het formulier (planner) na een succesvolle `Maak route` of `Importeer GPX` → toon profiel van de huidige `formPath`.
- Geen elevation-data → de `<details>` is verborgen.

### R2.3 POI's langs de route

Toggle-knop boven de routelijst: **`POI's tonen`** (uit by default; state alleen in-memory, niet gepersisteerd).

**Bij aanzetten + een geselecteerde route:**
1. Pak de track-coördinaten van de geselecteerde route.
2. Sample ze: bij ≤300 punten alle, anders elke `Math.ceil(N/300)`-de.
3. Bouw één Overpass-query met `around:50` op die sample-set, voor:
   - `node[amenity=bench]`
   - `node[amenity=drinking_water]`
   - `node[tourism=viewpoint]`
   - `node[amenity=shelter]`
4. Cache het resultaat in `Map<routeId, poiList>` zodat herhaald aan/uit zetten geen requests doet.
5. Render als `L.divIcon` met emoji (`🪑 💧 👁 ⛺`) en popup met `name` indien aanwezig.

**Bij wisselen van route:** oude POI-laag weg, nieuwe query (of cache hit).
**Bij uitzetten:** alle POI-markers weg, cache blijft.

**Edge cases.**
- Overpass timeout / fout → toast `POI's konden niet geladen worden`, toggle gaat weer uit.
- Route zonder geselecteerde state → toggle enabled maar zonder zichtbare data tot je een route selecteert.

## Data flow

```
User picks start/end/loop → Maak route
       │
       ▼
brouterRoundTrip / brouterPointToPoint
       │  (returns {path, elevation, ascentM})
       ▼
formPath, formElevation, formAscent
       │
       ▼ Ronde 2: gebruiker sleept/klikt waypoint
       │           → recomputeFromWaypoints() → 1-2 BRouter-calls
       ▼
Opslaan → ownRoutes[] (localStorage) → renderOwnList + renderOwnMarkers
                                        │
                                        ▼
                              (optioneel) selectOwnRoute → hoogteprofiel + POI's
```

## Error handling

| Component | Fout | Gedrag |
|---|---|---|
| BRouter (alle calls) | HTTP fout, geen route | Toast/status met foutmelding; oude state blijft staan; bij sleep: waypoint snapt terug |
| Backfill (R1.1) | BRouter fout op een route | `_needsBackfill` weg, console.warn, geen retry deze sessie |
| GPX import | Geen `<trk>`, geen punten, parse-fout | Alert met duidelijke melding; form-state niet aangeraakt |
| Concept opslaan | localStorage vol | Catch + console.warn; verstoort de UI niet |
| Recompute tijdens sleep | Race-condition | `AbortController` cancelt vorige call voordat nieuwe start |
| Overpass POI | Timeout / HTTP-fout | Toast, toggle weer uit, geen cache-write |

## Testen

Geen formele suite — handmatige checks per feature:

- **R1.1 Bug B:** verwijder localStorage, zet handmatig een oude `ownRoutes`-blob terug zonder `path`, herlaad → controleer dat backfill loopt en de blauwe lijn verschijnt.
- **R1.2 Kleur:** open de live site naast OpenTopoMap, controleer dat de blauwe lijn duidelijk afsteekt; pas hex aan indien nodig.
- **R1.3 Ander voorstel:** druk 3× op `Ander voorstel` voor hetzelfde startpunt en dezelfde afstand → 3 verschillende routes.
- **R1.4 Omdraaien:** keer een route om, controleer dat S/E gewisseld zijn, afstand gelijk, `ascentM` herberekend.
- **R1.5 Wandeltijd:** plan een rondje van 5 km plat → ~1 u; rondje met 200 m klim → ~1 u 20.
- **R1.6 GPX import:** drop een test-`.gpx` met `<ele>`-tags, controleer hoogte en path.
- **R1.7 Concept:** vul half in, sluit tab, heropen → vraagt of je verder wilt.
- **R2.1 Edit:** sleep een waypoint → network-tab toont 2 BRouter-calls (niet meer); klik op de lijn → nieuw via-punt; klik `×` → punt weg, 1 BRouter-call.
- **R2.2 Hoogteprofiel:** hover over de grafiek → marker beweegt op de kaart mee.
- **R2.3 POI's:** toggle aan op een geselecteerde route → bankjes/drinkwater verschijnen; toggle uit → weg; opnieuw aan → cache hit (geen network call).

**Public deploy:** na elke ronde `git push` en check de live site (`https://tymen4.github.io/wandelen-westbetuwe/`) op console-errors.

## Edge cases

- **Loop-modus + handmatige waypoints (R2.1):** start- en eind-waypoint zijn dezelfde positie. Slepen van start verplaatst eind ook. Toevoegen van via's blijft tussen-in geldig.
- **Bewerkte route opslaan met dezelfde id:** `editingId` bestaat al; `ownRoutes` wordt op dezelfde plek bijgewerkt, niet toegevoegd.
- **GPX zonder `<ele>`:** import werkt, maar geen hoogteprofiel en wandeltijd zonder klim-correctie.
- **Backfill faalt op bekende routes:** gebruiker ziet de start/eind-marker zonder lijn, zoals nu — geen regressie ten opzichte van de huidige situatie.
- **Sleep over een waypoint heen** (waypoint A naar de andere kant van waypoint B): de volgorde in `formWaypoints` blijft hetzelfde; het pad zal achteruit-en-vooruit lopen. Acceptabel voor v1; gebruiker kan zelf opnieuw orderen door te verwijderen en opnieuw te klikken.
- **Heel lange route (>30 km) met POI's:** sample-stap verlaagt de Overpass-grootte; query blijft binnen redelijke tijd.

## Out of scope

- Synchronisatie met andere apparaten.
- Meerdere alternatieven tegelijk tonen op de kaart (alleen één voorstel per keer).
- Sleep-en-laat-los over de hele lijn met automatische snap (Approach 3 uit het brainstorm-traject).
- Hoogteprofiel voor OSM-routes uit Overpass (alleen voor eigen routes).
- POI-categorieën configureerbaar door gebruiker.
- Undo/redo binnen de edit-modus.

## Open questions for the implementation plan

- Definitieve donkerblauw-hex (`#0d3b80` vs `#0a2e6b` vs anders) — pas tijdens implementatie te checken op de echte topografische kaart.
- Of `Importeer GPX` ook in de algemene UI moet zitten (buiten het formulier) — voor v1 alleen in het formulier.
