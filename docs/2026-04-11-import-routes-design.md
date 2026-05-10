# Import external walking routes — design

**Date:** 2026-04-11
**Project:** wandelen-westbetuwe
**Status:** design, awaiting implementation plan

## Goal

Add walking routes from external Dutch walking sites to the existing wandelen-westbetuwe app, for personal use only. Imported routes must never reach the public GitHub Pages deploy.

## Constraints

- **Personal use only.** Imported route data is never published. The public GitHub Pages site must show zero imported routes.
- **Legal automation only.** Scraping is allowed only where the site's robots.txt and terms permit it. Where they don't, manual download is the only path.
- **Free.** No paid APIs, no paid accounts.
- **No interference with the live `wandelen-westbetuwe` work happening in a parallel session.** Touch only new files; the only edit to existing code is one small additive block in `app.js` (see App loader).

## Sources and verdicts

| Site | Verdict | Reason |
|---|---|---|
| wandelzoekpagina.nl | manual only | robots.txt marks `/pdf/` and `/gps/` (download endpoints) as `Noindex`. Likely also account-gated. |
| wandelen-met-martin.nl (Groene Wissels) | automate | Plain WordPress, robots.txt blocks only `/wp-admin/`. Polite crawling is permitted. |
| frankwandelt.nl | manual only | robots.txt explicitly blocks ClaudeBot, GPTBot, anthropic-ai, Perplexity, CCBot, etc. The spirit is "no AI/automated scraping." |

Only Groene Wissels gets automated. The other two sites are supported via a manual drop folder.

## Geographic filter

- **Center:** Geldermalsen station (51.8826, 5.2715) — verified via Nominatim against the real NS station, not the town centroid.
- **Radius:** 30 km (haversine, great-circle)
- **Filter point per route:** the route's start station (Groene Wissels) or the GPX track's first point (manual drops)

Expected yield from Groene Wissels: roughly 5–10 routes out of ~60 total.

## Architecture

```
wandelen-westbetuwe/
├── app.js                   ← one small additive block (loads private-routes/routes.json if present)
├── index.html               ← unchanged
├── style.css                ← unchanged
├── README.md                ← unchanged
├── docs/
│   └── 2026-04-11-import-routes-design.md   ← this file
├── import-scripts/          ← tracked in git (public, no data)
│   ├── scrape_groene_wissels.py
│   ├── normalize.py
│   ├── geo.py
│   ├── parsers.py
│   ├── tests/
│   │   ├── test_geo.py
│   │   ├── test_parsers.py
│   │   └── fixtures/
│   │       ├── index.html
│   │       └── detail.html
│   ├── requirements.txt
│   └── README.md
├── private-routes/          ← gitignored, never deployed (data only)
│   ├── raw/
│   │   ├── groene-wissels/  ← scraper output: <slug>.geojson + <slug>.json per route
│   │   │   └── _station_cache.json   ← geocoded station coords
│   │   └── manual/          ← user drops .gpx files here
│   └── routes.json          ← unified, app-loadable
└── .gitignore               ← add `private-routes/`
```

**Why scripts and data are split:** the scripts contain no secrets and benefit from version history, so they live in `import-scripts/` and are tracked. Only the data (`private-routes/`) is gitignored and stays off the public deploy.

## Components

### 1. Scraper — `import-scripts/scrape_groene_wissels.py`

Inputs: none (constants in the file). Outputs: files in `raw/groene-wissels/`.

Steps:

1. Fetch the index page `https://www.wandelen-met-martin.nl/losse-wandelingen/groene-wissels/`. Parse the route table; extract `(name, station, province, url)` per row.
2. Geocode each unique station name once via Nominatim (OpenStreetMap, free, public, requires `User-Agent` and 1 req/sec). Cache results to `raw/groene-wissels/_station_cache.json` so re-runs don't re-geocode.
3. Compute haversine distance from each station to Geldermalsen. Keep only routes within 30 km.
4. **Maps Marker Pro discovery step.** The track on each route page is rendered by the Maps Marker Pro WordPress plugin and loaded via JavaScript, not as a static GPX link. On first run, fetch one detail page, dump its raw HTML to `raw/groene-wissels/_debug.html`, locate the GeoJSON/KML endpoint pattern (typically a `/wp-admin/admin-ajax.php?action=mmp_…` or `/wp-json/maps-marker-pro/…` URL), and hardcode it as `MMP_ENDPOINT` in the script. This is a one-time manual step; subsequent runs use the constant.
5. For each kept route: fetch the detail page, extract metadata from HTML (name, length in km, description paragraph, difficulty stars), call the Maps Marker Pro endpoint to get the track as GeoJSON.
6. Write `raw/groene-wissels/<slug>.geojson` (track) and `raw/groene-wissels/<slug>.json` (metadata sidecar).

Politeness:

- `time.sleep(1)` between every HTTP request.
- `User-Agent: wandelen-westbetuwe-personal/1.0 (personal use)`.
- Idempotent: skip routes whose output files already exist (delete them to force re-fetch).
- Respects only Groene Wissels; never touches the other two sites.

### 2. Normalizer — `import-scripts/normalize.py`

Reads everything in `raw/`, writes a single `routes.json`.

- For each `raw/groene-wissels/<slug>.json` + `<slug>.geojson` pair: build a unified record with `source: "groene-wissels"`.
- For each `raw/manual/*.gpx`: parse with `gpxpy`. Build a unified record with `source: "manual"`. Name from GPX `<name>` tag (fallback: filename). Length computed from track points. Description from optional sidecar `<basename>.txt` if present, else empty.

Unified record shape:

```json
{
  "id": "groene-wissels-abcoude",
  "name": "Groene Wissel Abcoude",
  "source": "groene-wissels",
  "source_url": "https://www.wandelen-met-martin.nl/abcoude/",
  "length_km": 17.0,
  "description": "…",
  "difficulty": 4.5,
  "start_lat": 52.27,
  "start_lon": 4.97,
  "track": [[lat, lon], [lat, lon], …]
}
```

`difficulty` and `description` are optional (null/empty for manual sources).

### 3. App loader — additive block in `app.js`

One block, additive, no edits to existing code paths:

```js
fetch('private-routes/routes.json')
  .then(r => r.ok ? r.json() : null)
  .then(data => { if (data) renderImportedRoutes(data); })
  .catch(() => {});

function renderImportedRoutes(routes) {
  for (const r of routes) {
    const line = L.polyline(r.track, { color: 'blue', weight: 4, opacity: 0.8 });
    line.bindPopup(
      `<b>${r.name}</b><br>` +
      `${r.length_km.toFixed(1)} km` +
      (r.description ? `<br>${r.description}` : '') +
      (r.source_url ? `<br><a href="${r.source_url}" target="_blank">bron</a>` : '')
    );
    line.addTo(map);
  }
}
```

Behavior:

- On public deploy, `private-routes/` does not exist → fetch returns 404 → silent no-op.
- On local dev with `private-routes/routes.json` present → routes render in blue alongside existing OSM/own routes.
- Imported routes are visually distinct from user-drawn routes by the blue color (own routes keep their current color).

### 4. `.gitignore` change

Add a single line:

```
private-routes/
```

## Data flow

```
[wandelen-met-martin.nl]
       │ (HTTP, 1 req/sec)
       ▼
[scrape_groene_wissels.py]
       │
       ▼
raw/groene-wissels/*.geojson + *.json
                                       │
[user drops GPX files] ──► raw/manual/*.gpx
                                       │
                                       ▼
                              [normalize.py]
                                       │
                                       ▼
                              private-routes/routes.json
                                       │
                                       ▼ (fetch on app load)
                              [app.js renderImportedRoutes]
                                       │
                                       ▼
                              [Leaflet map, blue polylines]
```

## Error handling

- **Scraper, MMP discovery fails:** dump HTML to `_debug.html`, exit with a clear message instructing the user to inspect and update `MMP_ENDPOINT`. No silent failures.
- **Scraper, individual route HTTP error:** log and skip that route. Don't crash the whole run.
- **Scraper, geocoding miss:** log and skip that route.
- **Normalizer, malformed file:** log and skip.
- **App, fetch failure:** swallowed silently (expected on public deploy).

## Testing

No formal test suite — this is a personal tool, manual eyeball checks are proportionate.

- **Scraper:** run once, confirm 5–10 files in `raw/groene-wissels/`, open one `.geojson` to verify coordinates look like a track in NL near the relevant station.
- **Normalizer:** run, open `routes.json`, eyeball one Groene Wissels record and one manual record (after dropping a test `.gpx`).
- **App, local:** open `index.html` in a browser, confirm imported routes render in blue with popups showing name + length + description + source link.
- **App, public:** check the live GitHub Pages site, confirm no imported routes appear and no console errors. (`private-routes/` is never committed, so this should be automatic.)

## Edge cases

- **Duplicate routes per station** (e.g. "Groene Wissel Geldermalsen 1" and "…2"): both kept, distinguished by name and slug.
- **Route whose start station is far but track passes near Geldermalsen:** out of scope for v1. Start-station filter is good enough.
- **Maps Marker Pro endpoint changes upstream:** scraper fails loudly on next run. User re-runs discovery, updates `MMP_ENDPOINT`. Acceptable for a personal tool.
- **Same slug in `groene-wissels/` and `manual/`:** normalizer prefixes with source, so collision is impossible by construction.

## Out of scope

- Automated scraping of Wandelzoekpagina or Frank Wandelt (manual drop only).
- Photo or POI scraping.
- Scheduled re-runs.
- Search/filter UI for imported routes inside the app.
- A toggle to hide/show imported routes (can be added later if the map gets crowded).

## Open questions for the implementation plan

- Exact Maps Marker Pro endpoint pattern — resolved during discovery step on first run, not before.
- Whether to write the scraper in Python (recommended: stdlib + `requests` + `gpxpy`) or Node — Python is the default.
