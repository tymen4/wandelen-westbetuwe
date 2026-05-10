# Walking-app Ronde 2 — design

**Date:** 2026-05-09
**Project:** wandelen-westbetuwe
**Status:** design, awaiting implementation plan
**Supersedes:** Ronde 2 sectie van `docs/2026-04-11-walking-app-improvements-design.md`

## Goal

Drie features toevoegen aan de planner:

1. **Edit-modus** met sleepbare waypoints op planner-routes (R2.1).
2. **Hoogteprofiel** onder de kaart, pure SVG (R2.2).
3. **POI's langs de route** met filterbaar paneel (R2.3).

Alles binnen de bestaande architectuur: vanilla JS, Leaflet via CDN, geen build-stap, geen extra dependencies. Personal use, deploy via GitHub Pages.

## Wat is er sinds Ronde 1 veranderd

Het oorspronkelijke Ronde 2-design (2026-04-11) is op drie punten bijgesteld:

- **Edit-modus alleen op planner-routes.** GPX-import en Groene Wissels-routes zijn read-only. Reden: die routes hebben geen BRouter-segmenten; slepen zou een totaal ander pad opleveren dan het origineel.
- **POI-categorieen uitgebreid van 4 naar 6.** Toegevoegd: kerken (monumentaal) en andere monumentale panden.
- **POI-toggle vervangen door filter-paneel.** Per categorie aan/uit, ipv een alles-of-niks toggle.

## Constraints

- **Geen build-stap.** HTML/CSS/JS, externe code alleen via CDN.
- **Geen extra dependencies waar mogelijk.** Pure SVG voor hoogteprofiel, geen Chart.js.
- **Backwards-compatible localStorage.** Routes zonder `waypoints`-veld blijven werken; `waypoints` is optioneel en wordt alleen ingevuld op planner-routes.
- **Personal use.** Geen sync, geen accounts.

## Datamodel

`ownRoutes[].waypoints` wordt nu actief gebruikt (bestond al optioneel sinds Ronde 1):

```js
// ownRoute (bestaand + actief gebruik van waypoints)
{
  id, name, mode, date, note, distanceKm,
  start: { lat, lng, address },
  end:   { lat, lng, address },
  path:  [[lat, lng], ...],
  elevation: [number, ...] | null,
  ascentM: number,

  waypoints: [                  // optioneel, alleen op planner-routes
    { lat, lng, kind: 'start' },
    { lat, lng, kind: 'via' },
    ...
    { lat, lng, kind: 'end' }
  ]
}
```

Planner-routes krijgen bij `Maak route` een `waypoints`-array. GPX-import en Groene Wissels-routes krijgen geen `waypoints` en zijn read-only.

**POI-state (in-memory + localStorage):**

```js
// In-memory cache, niet gepersisteerd
poiCache: Map<routeId, {
  benches:    [{lat, lng, name?}, ...],
  drinking:   [...],
  viewpoints: [...],
  shelters:   [...],
  churches:   [...],
  monuments:  [...]
}>

// localStorage['poi-filters'] = JSON-array met actieve categoriekeys
// Default: alle 6 actief
['benches', 'drinking', 'viewpoints', 'shelters', 'churches', 'monuments']
```

## R2.1 Edit-modus

### Wanneer actief

Form open met `formMode === 'planned'` en `formPath` aanwezig. Triggers:

- Direct na `Maak route` (planner-output).
- Bij `Bewerk` van een bestaande planner-route met `waypoints`-array.

**Niet actief** na GPX-import, Groene Wissels-route, of `Maak handmatig` (logged).

### Initialisatie waypoints

Bij `Maak route`:

- **Punt-naar-punt:** `formWaypoints = [{lat, lng, kind:'start'}, {lat, lng, kind:'end'}]`.
- **Loop:** `formWaypoints = [{lat, lng, kind:'start'}, {lat, lng, kind:'end'}]` waarbij start en eind dezelfde positie hebben. De drie BRouter-hoekpunten van de loop zijn intern; ze staan niet als via's in `waypoints`.

### UI op de kaart

| Marker | Stijl |
|---|---|
| Start | Groene cirkel met `S`, sleepbaar |
| Via (1, 2, ...) | Blauwe cirkel met nummer, sleepbaar, klik opent popup met `×` |
| End | Rode cirkel met `E`, sleepbaar |

In loop-modus: sleep van start verplaatst end mee (en omgekeerd). De popup-marker `×` op via's verwijdert die via.

`formPath` blijft de blauwe lijn (`formPreviewLayer`). Klik op de lijn voegt een nieuwe via in op die positie.

### Acties

| Actie | Effect | BRouter-calls |
|---|---|---|
| Sleep waypoint W (`dragend`) | Recompute segmenten `prev→W` en `W→next` | 2 (1 in loop bij start/end) |
| Klik op de blauwe lijn | Vind dichtstbijzijnde segment, voeg via in tussen waypoints i en i+1, recompute beide nieuwe segmenten | 2 |
| Klik `×` op via | Verwijder via, recompute segment `prev→next` | 1 |

### Segment-cache

```js
// Module-level state binnen de form
let formWaypoints = null;
let segmentCache = new Map();
let activeRouteController = null;

function segmentKey(a, b) {
  return `${a.lat.toFixed(6)},${a.lng.toFixed(6)}|${b.lat.toFixed(6)},${b.lng.toFixed(6)}`;
}

async function recomputeFromWaypoints(changedIndices = null) {
  // Bepaal welke segmenten herrouteren — als changedIndices null is, alles
  // Anders: alleen segmenten i waarbij waypoint i of i+1 in changedIndices zit
  // Onveranderde segmenten uit segmentCache halen
  // Per herberekend segment: schrijf het resultaat in segmentCache onder segmentKey(a,b)
  // Combineer tot een path[] + elevation[] + ascentM
  // Schrijf naar formPath, redrawFormPreview()
}
```

Cache wordt geleegd bij `openForm()`. Geen persistentie — een sessie-only optimalisatie om heen-en-weer slepen snel te houden. Cache wordt gevuld zodra een BRouter-call succesvol terugkomt, niet bij faal.

### Race-conditions

Eén `AbortController` per form-sessie. Nieuwe sleep aborteert lopende BRouter-calls. UI toont een "rekent..." status tijdens calls (tekst onder of naast de Maak-route-knop).

Bij BRouter-fout: waypoint snapt visueel terug naar oude positie, status toont kort `Routering mislukt, probeer opnieuw`. `formPath` blijft op de laatste werkende staat.

### `Ander voorstel`-knop

Disabled zodra `waypoints.length > 2` of zodra de gebruiker handmatig heeft gesleept. Tooltip: `Eerst de handmatige aanpassingen weggooien`.

### Persistentie

Bij `Opslaan`: `waypoints`, `path`, `elevation`, `ascentM` allemaal naar `ownRoutes`. Bij `Bewerk` openen: `waypoints` lezen en markers tekenen.

## R2.2 Hoogteprofiel

### Plek in UI

`<details>`-element direct onder de kaart, voor de routelijst:

```html
<details id="elevation-profile">
  <summary>Hoogteprofiel</summary>
  <div id="elevation-svg-container">
    <!-- SVG hier -->
  </div>
  <div id="elevation-meta">
    <!-- ↑ 87 m  ↓ 91 m  ~1 u 25 -->
  </div>
</details>
```

Standaard ingeklapt. ~120px hoog, full width.

### Wanneer zichtbaar

`<details>` wordt `hidden` als er geen elevation-data is. Geen "geen data"-tekst.

Prioriteit van datasource:

1. **Form open met `formPath` + `formElevation`:** profiel van de huidige planner-staat.
2. **Geen form, eigen route geselecteerd met `elevation`:** profiel van die route.
3. **Geen van beide:** `<details>` hidden.

### SVG-grafiek

- X-as: cumulatieve afstand in km, 3-4 labels onderaan.
- Y-as: hoogte in meters, min/max links.
- `<polyline>` met de elevation-data, lichte transparante vulling onder de lijn.
- Onder de grafiek één regel meta: `↑ 87 m   ↓ 91 m   ~1 u 25`.

### Hover/tap interactie

- Onzichtbare `<rect>` overlay vangt `mousemove`/`touchmove`.
- Verticale `<line>` op de grafiek volgt de cursor.
- Tijdelijke `L.circleMarker` op de kaart op de bijbehorende positie van het pad.
- `mouseleave`/`touchend`: lijn en marker weg.

### Render-trigger

```js
function renderElevationProfile(container, path, elevation) {
  // 1. Bereken cumulatieve afstand per punt (Haversine).
  // 2. Bereken min/max hoogte.
  // 3. Bouw SVG <polyline> met punten ge-mapt naar (x = afstand, y = hoogte).
  // 4. Voeg as-labels toe (km onder, m links).
  // 5. Voeg een onzichtbare overlay <rect> toe met mousemove → custom event 'profile-hover' met index.
  // 6. Render meta-regel onder.
}
```

Aangeroepen bij:

- Route-selectie veranderd.
- `formPath` veranderd (na `Maak route`, na drag-result, na klik-op-lijn-resulterend-in-recompute).
- `<details>` voor het eerst opengeklapt sinds laatste data-wijziging (lazy).

### Mobiel

SVG schaalt mee met containerbreedte (`width="100%"` + `viewBox`). Tap werkt voor de hover-interactie (`touchmove`). Bij smalle schermen (<400px) komt de meta-regel op twee regels, y-as labels blijven.

## R2.3 POI's met filterbaar paneel

### Categorieen en OSM-queries

Eén Overpass-query met vijf clauses, client-side gesplitst in 6 categorieen:

| Clause | OSM-query | Verwerking |
|---|---|---|
| Bankjes | `node[amenity=bench]` | → `benches` |
| Drinkwater | `node[amenity=drinking_water]` | → `drinking` |
| Uitzichtpunten | `node[tourism=viewpoint]` | → `viewpoints` |
| Schuilplaatsen | `node[amenity=shelter]` | → `shelters` |
| Heritage 1-4 | `(node\|way)[heritage~"^[1-4]$"]` | `tags.amenity === 'place_of_worship'` → `churches`, anders → `monuments` |

`way`-resultaten in de heritage-clause gebruiken `out center;` zodat we een lat/lng krijgen voor de marker.

`heritage~"^[1-4]$"` dekt UNESCO (1), Rijks (2), provinciaal (3) en gemeentelijk (4). Geen dubbele markers — kerken die monument zijn gaan alleen in `churches`.

### UI-paneel

Knop boven de routelijst:

```
[ POI's (5/6) ⌄ ]
```

Badge toont aantal actieve filters. Klik opent een paneel direct onder de knop:

```
┌─ POI's ─────────────────┐
│ ☑ Bankjes               │
│ ☑ Drinkwater            │
│ ☑ Uitzichtpunten        │
│ ☐ Schuilplaatsen        │
│ ☑ Kerken (monumentaal)  │
│ ☑ Andere monumenten     │
└─────────────────────────┘
```

Standaard: alles aan. Filter-state opgeslagen in `localStorage['poi-filters']`, default `['benches', 'drinking', 'viewpoints', 'shelters', 'churches', 'monuments']`.

Klik buiten het paneel sluit het. Klik op een vink schakelt die categorie aan/uit zonder paneel te sluiten.

### Fetch-strategie

Eén Overpass-query per geselecteerde route met alle 6 categorieen tegelijk, ook als sommige filters uit staan. Reden: fetchen is duur, filteren is gratis (DOM-toggle).

```js
poiCache: Map<routeId, {
  benches: [...],
  drinking: [...],
  viewpoints: [...],
  shelters: [...],
  churches: [...],
  monuments: [...]
}>
```

### Route-sampling

Track-coordinaten samplen tot max 300 punten:

```js
function sampleTrack(path, maxPoints = 300) {
  if (path.length <= maxPoints) return path;
  const step = Math.ceil(path.length / maxPoints);
  return path.filter((_, i) => i % step === 0);
}
```

`around:50` op de sample-set geeft alle POI's binnen 50m van de route.

### Markers

`L.divIcon` met emoji per categorie:

| Categorie | Emoji |
|---|---|
| Bankjes | `🪑` |
| Drinkwater | `💧` |
| Uitzichtpunten | `👁` |
| Schuilplaatsen | `⛺` |
| Kerken | `⛪` |
| Andere monumenten | `🏛` |

Popup toont `name`-tag indien aanwezig, anders de categorie-naam.

### State-transities

| Trigger | Effect |
|---|---|
| Eerste keer paneel open op route X | Fetch alles, render actieve filters |
| Toggle filter aan/uit | Geen fetch, alleen markers van die categorie aan/uit + filter-state opslaan |
| Wissel naar andere route | Oude markers weg, fetch nieuwe (of cache hit) |
| Paneel sluiten | Markers blijven staan; volgende open hergebruikt cache |
| Geen route geselecteerd | Paneel open kan, geen markers tot keuze |

## Data flow

```
User picks start/end/loop → Maak route
       │
       ▼
brouterRoute → {path, elevation, ascentM}
       │
       ▼
formPath, formElevation, formAscent, formWaypoints
       │
       ├──→ R2.2: renderElevationProfile(formPath, formElevation)
       │
       ▼ R2.1: gebruiker sleept/klikt waypoint
       │           → recomputeFromWaypoints() → 1-2 BRouter-calls
       ▼
Opslaan → ownRoutes[] (localStorage) → renderOwnList + renderOwnMarkers
                                        │
                                        ├──→ R2.2 (op selectie van route uit lijst)
                                        │
                                        ▼ R2.3: paneel open
                                        Overpass query → poiCache
                                          → render markers per actieve filter
```

## Error handling

| Component | Fout | Gedrag |
|---|---|---|
| BRouter (recompute) | HTTP-fout, geen route | AbortController gecanceld is geen fout; echte fout: status `Routering mislukt`, waypoint snapt terug, formPath ongewijzigd |
| BRouter (concurrent drag) | Race-condition | `AbortController` cancelt vorige call voordat nieuwe start |
| Hoogteprofiel | Path zonder elevation | `<details>` hidden, geen render |
| Overpass POI | Timeout/HTTP-fout | Toast `POI's konden niet geladen worden`, geen cache-write, paneel sluit niet |
| LocalStorage vol | Quota exceeded bij filter-save | Catch + console.warn, filter werkt sessie-only |

## Testen

Geen formele suite — handmatige checks per feature:

**R2.1 Edit-modus:**
- Maak een loop-route, sleep een waypoint → network-tab toont 2 BRouter-calls (1 in loop bij start/end).
- Klik op de blauwe lijn → nieuw via-punt verschijnt, 2 BRouter-calls.
- Klik `×` op een via → punt weg, 1 BRouter-call.
- Sleep snel achter elkaar → vorige call wordt aborted (zichtbaar in network-tab).
- Sleep dezelfde waypoint heen-en-weer → tweede sleep gebruikt cache (geen extra calls voor onveranderde segmenten).
- Open `Bewerk` op een eerder gesleepte route → waypoints staan op de juiste plek, sleepbaar.
- `Ander voorstel` is disabled na een sleep.
- GPX-import opent zonder waypoint-markers (read-only).

**R2.2 Hoogteprofiel:**
- Plan een rondje van 5 km met klim → profiel toont een lijn, meta toont `↑ X m  ↓ Y m  ~Z`.
- Hover over de grafiek → marker beweegt op de kaart mee.
- Tap op grafiek (mobiel) → marker verschijnt, na release weg.
- Selecteer een eigen route met elevation → profiel toont die route.
- Selecteer een Overpass-route (geen elevation) → `<details>` is hidden.
- Open form na selectie → form-data wint, profiel toont formPath.

**R2.3 POI's:**
- Plan een route, open POI-paneel → markers verschijnen voor alle 6 categorieen.
- Vink een categorie uit → die markers weg, andere blijven, badge update.
- Vink weer aan → markers terug zonder nieuwe Overpass-call.
- Sluit paneel, herlaad pagina, open paneel → vinks zijn dezelfde (filter-state persisted).
- Wissel naar andere route → nieuwe Overpass-call, oude markers weg.
- Wissel terug naar eerste route → cache hit, geen call.
- Op een route met monumentale kerk: `⛪` verschijnt, geen dubbeling met `🏛`.
- Network offline tijdens fetch → toast verschijnt, paneel blijft open.

**Live deploy:** na implementatie `git push` en check `https://tymen4.github.io/wandelen-westbetuwe/` op console-errors, plus elke feature opnieuw doorlopen op de live site.

## Edge cases

- **Loop-modus + handmatige waypoints (R2.1):** start- en eind-waypoint hebben dezelfde positie. Slepen van start verplaatst end mee. Toevoegen van via's blijft tussenin geldig.
- **Bewerkte route opslaan met dezelfde id:** `editingId` bestaat al; `ownRoutes` wordt op dezelfde plek bijgewerkt, niet toegevoegd. `waypoints` wordt overschreven.
- **Sleep over een waypoint heen** (waypoint A naar de andere kant van waypoint B): de volgorde in `formWaypoints` blijft hetzelfde; pad loopt achteruit-en-vooruit. Acceptabel voor v1; gebruiker kan corrigeren door `×` op B en opnieuw klik-op-lijn.
- **Heritage-route waarbij dezelfde way zowel kerk als monument is:** als `amenity=place_of_worship` aanwezig is, gaat hij in `churches`, niet in `monuments`. Geen dubbele markers.
- **Heel lange route (>30 km) met POI's:** sample-stap halveert tot 300 punten; query blijft binnen redelijke tijd.
- **Geen elevation in form na drag-result:** als alle gesleepte segmenten elevation hebben, blijft elevation compleet; als één segment elevation mist (BRouter weer geeft soms onvolledig terug), markeer formElevation als `null` voor de hele route.

## Out of scope

- Edit-modus op GPX-import en Groene Wissels-routes.
- Hoogteprofiel voor Overpass-wandelnetwerk-routes (geen elevation in OSM).
- Undo/redo binnen edit-modus.
- POI-categorieen toevoegen/aanpassen door gebruiker.
- Meerdere routes tegelijk op de kaart met POI's.
- Synchronisatie tussen apparaten.

## Open questions for the implementation plan

- Marker-stijl van waypoints: `L.divIcon` met SVG-cirkel (consistent met huidige S/E-markers) of standaard Leaflet draggable markers met label-tooltip? Voorkeur: SVG-cirkel met letter/nummer.
- Kleur van de via-marker: blauw (passend bij de planner-lijn) of een derde kleur om onderscheid te houden met de huidige selected-route-blauw? Tijdens implementatie naast OpenTopoMap te valideren.
- Status-indicator tijdens recompute: ergens in de form (naast Maak-route-knop) of als kleine spinner op de gesleepte marker zelf? Voorkeur: simpel tekstje in de form-status-balk die we al hebben.
