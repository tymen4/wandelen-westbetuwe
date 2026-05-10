# Import external walking routes — implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a Groene Wissels scraper, a manual-drop GPX import path, and a single additive app-loader block so the wandelen-westbetuwe app can show personally-imported routes locally without ever publishing them.

**Architecture:** Two Python scripts (`scrape_groene_wissels.py`, `normalize.py`) plus pure-function helpers (`geo.py`, `parsers.py`) live in `import-scripts/` (tracked). They write to `private-routes/` (gitignored). One additive block in `app.js` fetches `private-routes/routes.json` if present.

**Tech Stack:** Python 3.11+, `requests`, `beautifulsoup4`, `gpxpy`, `pytest`. Existing app: vanilla JS + Leaflet.

**Spec:** `docs/2026-04-11-import-routes-design.md`

**Coordination note:** A parallel session is working on this project. Tasks 1–9 only create new files in `import-scripts/`, `private-routes/`, and `docs/`, plus modify `.gitignore` and add one block to `app.js` (Task 10). Coordinate Task 10 with the other session — it's the only edit to existing app code.

---

## File Structure

| Path | Responsibility | Tracked? |
|---|---|---|
| `.gitignore` | Add `private-routes/` line | yes (modified) |
| `import-scripts/requirements.txt` | Python deps | yes |
| `import-scripts/README.md` | How to run, MMP discovery procedure | yes |
| `import-scripts/geo.py` | `haversine()`, `geocode_station()` with file cache | yes |
| `import-scripts/parsers.py` | `parse_index_page()`, `parse_detail_page()`, `slugify()` | yes |
| `import-scripts/scrape_groene_wissels.py` | Top-level scraper script (orchestration only) | yes |
| `import-scripts/normalize.py` | Combine `raw/` into `routes.json` | yes |
| `import-scripts/tests/test_geo.py` | Pure-function tests for haversine | yes |
| `import-scripts/tests/test_parsers.py` | HTML parser tests against fixtures | yes |
| `import-scripts/tests/fixtures/index.html` | Saved Groene Wissels index page | yes |
| `import-scripts/tests/fixtures/detail.html` | Saved sample detail page | yes |
| `private-routes/raw/groene-wissels/` | Scraper output (created at runtime) | no |
| `private-routes/raw/manual/` | User-dropped GPX files | no |
| `private-routes/routes.json` | Unified, app-readable | no |
| `app.js` | Add one block at the end (Task 10) | yes (modified) |

**Decomposition rationale:** `geo.py` and `parsers.py` are pure functions and easy to unit-test. The two top-level scripts are thin orchestration that calls into them — no logic worth testing in isolation, manual eyeball verification on real output is proportionate. This keeps each file focused and small.

**TDD scope:** Pure helpers get TDD (haversine, parsers). The HTTP-touching scripts and the browser code get manual verification — formal mocking of `requests` and Leaflet would be more code than the scripts themselves and the spec explicitly opts out of a formal test suite.

---

### Task 1: Project skeleton & .gitignore

**Files:**
- Modify: `.gitignore`
- Create: `import-scripts/requirements.txt`
- Create: `import-scripts/README.md`
- Create: `private-routes/raw/groene-wissels/.gitkeep` (won't be tracked, just makes the dir exist locally)
- Create: `private-routes/raw/manual/.gitkeep`

- [ ] **Step 1: Check current .gitignore**

Run: `cat wandelen-westbetuwe/.gitignore 2>/dev/null || echo "no gitignore yet"`

If no `.gitignore` exists, create one with the line below. If one exists, append.

- [ ] **Step 2: Add private-routes/ to .gitignore**

Append this line to `wandelen-westbetuwe/.gitignore` (create the file if missing):

```
private-routes/
```

- [ ] **Step 3: Create import-scripts/requirements.txt**

```
requests==2.32.3
beautifulsoup4==4.12.3
gpxpy==1.6.2
pytest==8.3.3
```

- [ ] **Step 4: Create import-scripts/README.md**

```markdown
# import-scripts

Personal scripts to import walking routes into wandelen-westbetuwe.

**Reads from:** Groene Wissels (wandelen-met-martin.nl), only routes within 30 km of Geldermalsen.
**Writes to:** `../private-routes/` (gitignored).

## Setup

```bash
cd import-scripts
python -m venv .venv
source .venv/Scripts/activate   # Git Bash on Windows
pip install -r requirements.txt
```

## Run

```bash
# 1. Scrape Groene Wissels (polite, ~1 minute):
python scrape_groene_wissels.py

# 2. (Optional) drop any .gpx files from other sources into ../private-routes/raw/manual/

# 3. Build the unified file the app reads:
python normalize.py
```

The app's `index.html` will then show the imported routes in blue when opened locally.
The public GitHub Pages deploy is unaffected because `private-routes/` is gitignored.

## Maps Marker Pro endpoint discovery (one-time)

The first time you run `scrape_groene_wissels.py`, it dumps a debug HTML file
to `../private-routes/raw/groene-wissels/_debug.html` and exits. Open it,
search for `mapsmarkerpro` or `marker_id`, find the URL the JavaScript uses
to load the GeoJSON track, and paste that URL pattern into `MMP_ENDPOINT`
at the top of `scrape_groene_wissels.py`. Re-run.

## Tests

```bash
pytest tests/
```
```

- [ ] **Step 5: Create the empty data directories**

```bash
mkdir -p wandelen-westbetuwe/private-routes/raw/groene-wissels
mkdir -p wandelen-westbetuwe/private-routes/raw/manual
mkdir -p wandelen-westbetuwe/import-scripts/tests/fixtures
```

- [ ] **Step 6: Verify .gitignore works**

Run: `cd wandelen-westbetuwe && git check-ignore private-routes/raw/test.txt && echo "ignored OK"`
Expected: prints `private-routes/raw/test.txt` then `ignored OK`.

If git is not initialized in this folder or the parallel session hasn't created it, skip the verification — just confirm the line is in `.gitignore` by reading the file.

- [ ] **Step 7: Commit (only if the project is a git repo and the parallel session is paused)**

```bash
cd wandelen-westbetuwe
git add .gitignore import-scripts/requirements.txt import-scripts/README.md
git commit -m "chore: scaffold import-scripts/ + gitignore private-routes/"
```

If not a git repo or parallel session is active, skip the commit and tell the user "skeleton ready, no commit made — coordinate with the other session before committing."

---

### Task 2: geo.py — haversine (test first)

**Files:**
- Create: `import-scripts/tests/test_geo.py`
- Create: `import-scripts/geo.py`

- [ ] **Step 1: Write the failing haversine test**

`import-scripts/tests/test_geo.py`:

```python
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from geo import haversine_km

GELDERMALSEN = (52.0789, 5.2853)
UTRECHT_CS = (52.0894, 5.1100)
AMSTERDAM_CS = (52.3791, 4.9003)


def test_haversine_known_distance_geldermalsen_utrecht():
    # Geldermalsen to Utrecht CS is ~12 km as the crow flies
    d = haversine_km(GELDERMALSEN, UTRECHT_CS)
    assert 11.0 < d < 14.0, f"expected ~12 km, got {d}"


def test_haversine_known_distance_geldermalsen_amsterdam():
    # Geldermalsen to Amsterdam CS is ~45 km as the crow flies
    d = haversine_km(GELDERMALSEN, AMSTERDAM_CS)
    assert 42.0 < d < 48.0, f"expected ~45 km, got {d}"


def test_haversine_zero_distance():
    assert haversine_km(GELDERMALSEN, GELDERMALSEN) < 0.001
```

- [ ] **Step 2: Run test, verify it fails**

Run: `cd wandelen-westbetuwe/import-scripts && python -m pytest tests/test_geo.py -v`
Expected: ImportError or ModuleNotFoundError on `from geo import haversine_km`.

- [ ] **Step 3: Implement haversine in geo.py**

`import-scripts/geo.py`:

```python
"""Geographic helpers: haversine distance and Nominatim geocoding with file cache."""
from __future__ import annotations

import json
import math
import time
from pathlib import Path
from typing import Tuple

import requests

LatLon = Tuple[float, float]

EARTH_RADIUS_KM = 6371.0


def haversine_km(a: LatLon, b: LatLon) -> float:
    lat1, lon1 = math.radians(a[0]), math.radians(a[1])
    lat2, lon2 = math.radians(b[0]), math.radians(b[1])
    dlat = lat2 - lat1
    dlon = lon2 - lon1
    h = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
    return 2 * EARTH_RADIUS_KM * math.asin(math.sqrt(h))
```

- [ ] **Step 4: Run test, verify it passes**

Run: `python -m pytest tests/test_geo.py -v`
Expected: 3 passed.

---

### Task 3: geo.py — geocode_station with file cache

**Files:**
- Modify: `import-scripts/geo.py`

No test for this — it hits a live network service (Nominatim) and a mocked test would just exercise our mock. Manual verification in Task 5.

- [ ] **Step 1: Add geocode_station to geo.py**

Append to `import-scripts/geo.py`:

```python
NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"
USER_AGENT = "wandelen-westbetuwe-personal/1.0 (personal use)"


def geocode_station(name: str, cache_path: Path) -> LatLon | None:
    """Geocode a Dutch train station name to (lat, lon).

    Uses a JSON file as a persistent cache. Returns None if Nominatim returns no result.
    Polite: 1 req/sec, identifies itself with a User-Agent.
    """
    cache: dict[str, list[float] | None] = {}
    if cache_path.exists():
        cache = json.loads(cache_path.read_text(encoding="utf-8"))

    if name in cache:
        v = cache[name]
        return (v[0], v[1]) if v else None

    params = {
        "q": f"Station {name}, Nederland",
        "format": "json",
        "limit": 1,
        "countrycodes": "nl",
    }
    resp = requests.get(
        NOMINATIM_URL,
        params=params,
        headers={"User-Agent": USER_AGENT},
        timeout=15,
    )
    time.sleep(1.0)  # nominatim usage policy
    resp.raise_for_status()
    results = resp.json()

    if not results:
        cache[name] = None
        cache_path.parent.mkdir(parents=True, exist_ok=True)
        cache_path.write_text(json.dumps(cache, indent=2), encoding="utf-8")
        return None

    lat = float(results[0]["lat"])
    lon = float(results[0]["lon"])
    cache[name] = [lat, lon]
    cache_path.parent.mkdir(parents=True, exist_ok=True)
    cache_path.write_text(json.dumps(cache, indent=2), encoding="utf-8")
    return (lat, lon)
```

- [ ] **Step 2: Smoke-check geocoding works**

Run from `import-scripts/`:

```bash
python -c "from geo import geocode_station; from pathlib import Path; print(geocode_station('Geldermalsen', Path('/tmp/cache.json')))"
```

Expected: prints something like `(51.88..., 5.28...)`. If it errors, fix and re-run.

---

### Task 4: parsers.py — parse_index_page (TDD with fixture)

**Files:**
- Create: `import-scripts/tests/fixtures/index.html`
- Create: `import-scripts/tests/test_parsers.py`
- Create: `import-scripts/parsers.py`

- [ ] **Step 1: Save the real Groene Wissels index page as a fixture**

Run from anywhere:

```bash
curl -A "wandelen-westbetuwe-personal/1.0 (personal use)" \
  https://www.wandelen-met-martin.nl/losse-wandelingen/groene-wissels/ \
  -o wandelen-westbetuwe/import-scripts/tests/fixtures/index.html
```

Expected: file created, ~50–200 KB. Quickly grep it: `grep -c "groene wissel" wandelen-westbetuwe/import-scripts/tests/fixtures/index.html` should print > 0.

- [ ] **Step 2: Write the failing parser test**

`import-scripts/tests/test_parsers.py`:

```python
import sys
import os
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from parsers import parse_index_page, slugify

FIXTURE_DIR = Path(__file__).parent / "fixtures"


def test_parse_index_page_returns_routes():
    html = (FIXTURE_DIR / "index.html").read_text(encoding="utf-8")
    routes = parse_index_page(html)

    assert len(routes) >= 30, f"expected ~60 routes, got {len(routes)}"

    # Each route is a dict with at least these keys
    for r in routes:
        assert "name" in r
        assert "station" in r
        assert "url" in r
        assert r["url"].startswith("https://www.wandelen-met-martin.nl/")


def test_parse_index_page_contains_known_route():
    html = (FIXTURE_DIR / "index.html").read_text(encoding="utf-8")
    routes = parse_index_page(html)
    stations = [r["station"].lower() for r in routes]
    # Abcoude is one of the routes we already verified during design
    assert any("abcoude" in s for s in stations)


def test_slugify():
    assert slugify("Groene Wissel Abcoude") == "groene-wissel-abcoude"
    assert slugify("Den Haag Centraal") == "den-haag-centraal"
    assert slugify("'s-Hertogenbosch") == "s-hertogenbosch"
```

- [ ] **Step 3: Run test, verify it fails**

Run: `cd wandelen-westbetuwe/import-scripts && python -m pytest tests/test_parsers.py -v`
Expected: ImportError on `from parsers import …`.

- [ ] **Step 4: Implement parsers.py (index parser only)**

`import-scripts/parsers.py`:

```python
"""HTML parsers for Groene Wissels pages."""
from __future__ import annotations

import re
from typing import TypedDict

from bs4 import BeautifulSoup


class IndexRoute(TypedDict):
    name: str
    station: str
    province: str
    url: str


def slugify(s: str) -> str:
    s = s.lower().strip()
    s = re.sub(r"[^a-z0-9]+", "-", s)
    return s.strip("-")


def parse_index_page(html: str) -> list[IndexRoute]:
    """Parse the Groene Wissels index page into a list of route stubs.

    The index page contains a table with one row per route. Each row links to
    the route's detail page and shows the start station and province.
    """
    soup = BeautifulSoup(html, "html.parser")
    routes: list[IndexRoute] = []

    # The index page is a WordPress table; the precise selector may need a tweak
    # after Step 1 verification. Strategy: find every <a> whose href points to
    # /something/ on the same domain and whose text looks like a station name.
    for a in soup.select("table a[href]"):
        href = a.get("href", "")
        if not href.startswith("https://www.wandelen-met-martin.nl/"):
            continue
        if "/losse-wandelingen" in href or "/wp-" in href:
            continue
        station = a.get_text(strip=True)
        if not station or len(station) < 2:
            continue

        # Province lives in the same row, in another <td>
        row = a.find_parent("tr")
        province = ""
        if row:
            tds = row.find_all("td")
            for td in tds:
                txt = td.get_text(strip=True)
                if re.fullmatch(r"[A-Z]{2}", txt):
                    province = txt
                    break

        routes.append({
            "name": f"Groene Wissel {station}",
            "station": station,
            "province": province,
            "url": href,
        })

    return routes
```

- [ ] **Step 5: Run tests, verify they pass**

Run: `python -m pytest tests/test_parsers.py -v`

Expected: 3 passed.

If `test_parse_index_page_returns_routes` fails because the selector doesn't match the real HTML, open `tests/fixtures/index.html` in a browser, find the actual table structure, and adjust the `soup.select(...)` line. Re-run until it passes. The test will guide you.

---

### Task 5: parsers.py — parse_detail_page (TDD with fixture)

**Files:**
- Create: `import-scripts/tests/fixtures/detail.html`
- Modify: `import-scripts/tests/test_parsers.py`
- Modify: `import-scripts/parsers.py`

- [ ] **Step 1: Save a real detail page as a fixture**

```bash
curl -A "wandelen-westbetuwe-personal/1.0 (personal use)" \
  https://www.wandelen-met-martin.nl/abcoude/ \
  -o wandelen-westbetuwe/import-scripts/tests/fixtures/detail.html
```

- [ ] **Step 2: Add the failing detail-parser test**

Append to `import-scripts/tests/test_parsers.py`:

```python
from parsers import parse_detail_page


def test_parse_detail_page_extracts_metadata():
    html = (FIXTURE_DIR / "detail.html").read_text(encoding="utf-8")
    meta = parse_detail_page(html)

    assert meta["length_km"] is not None
    assert 5 < meta["length_km"] < 30, f"unexpected length {meta['length_km']}"
    assert meta["description"] and len(meta["description"]) > 50
    # Difficulty is "X out of 6 stars" — we expect a float between 0 and 6
    if meta["difficulty"] is not None:
        assert 0 <= meta["difficulty"] <= 6
```

- [ ] **Step 3: Run test, verify it fails**

Run: `python -m pytest tests/test_parsers.py::test_parse_detail_page_extracts_metadata -v`
Expected: ImportError on `parse_detail_page`.

- [ ] **Step 4: Implement parse_detail_page**

Append to `import-scripts/parsers.py`:

```python
class DetailMeta(TypedDict):
    length_km: float | None
    description: str
    difficulty: float | None


_LENGTH_RE = re.compile(r"(\d+(?:[.,]\d+)?)\s*kilometer", re.IGNORECASE)
_STARS_RE = re.compile(r"(\d+(?:\.\d+)?)\s*out\s*of\s*6\s*stars", re.IGNORECASE)


def parse_detail_page(html: str) -> DetailMeta:
    """Extract length, description, and difficulty from a Groene Wissel detail page."""
    soup = BeautifulSoup(html, "html.parser")
    text = soup.get_text(" ", strip=True)

    length_km: float | None = None
    m = _LENGTH_RE.search(text)
    if m:
        length_km = float(m.group(1).replace(",", "."))

    # Description: the first <p> with substantive text inside the main content
    description = ""
    for p in soup.find_all("p"):
        t = p.get_text(strip=True)
        if len(t) > 80:
            description = t
            break

    difficulty: float | None = None
    m = _STARS_RE.search(text)
    if m:
        difficulty = float(m.group(1))

    return {
        "length_km": length_km,
        "description": description,
        "difficulty": difficulty,
    }
```

- [ ] **Step 5: Run tests, verify they pass**

Run: `python -m pytest tests/test_parsers.py -v`
Expected: 4 passed.

If the description selector misses, inspect `tests/fixtures/detail.html` and adjust until the test passes.

---

### Task 6: scrape_groene_wissels.py — orchestration script

**Files:**
- Create: `import-scripts/scrape_groene_wissels.py`

No automated test for this script — it does HTTP and writes files. Manual verification in Step 4.

- [ ] **Step 1: Create the scraper script**

`import-scripts/scrape_groene_wissels.py`:

```python
"""Scrape Groene Wissels routes within 30 km of Geldermalsen.

Polite: 1 req/sec, real User-Agent. Idempotent: skips routes whose output
files already exist. Run again to fetch only new ones.

First run: dumps debug HTML and exits asking you to set MMP_ENDPOINT.
"""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import requests

from geo import haversine_km, geocode_station, USER_AGENT
from parsers import parse_index_page, parse_detail_page, slugify

# --- configuration ---
INDEX_URL = "https://www.wandelen-met-martin.nl/losse-wandelingen/groene-wissels/"
GELDERMALSEN = (51.8826, 5.2715)  # real NS station, verified via Nominatim
RADIUS_KM = 30.0

# Set after the one-time discovery step. Use {marker_id} or {slug} as a placeholder.
# Example: "https://www.wandelen-met-martin.nl/wp-admin/admin-ajax.php?action=mmp_v3_get_marker&id={marker_id}"
MMP_ENDPOINT: str | None = None

# --- paths ---
HERE = Path(__file__).parent
OUT_DIR = HERE.parent / "private-routes" / "raw" / "groene-wissels"
DEBUG_HTML = OUT_DIR / "_debug.html"
STATION_CACHE = OUT_DIR / "_station_cache.json"


def http_get(url: str) -> requests.Response:
    resp = requests.get(url, headers={"User-Agent": USER_AGENT}, timeout=30)
    time.sleep(1.0)
    resp.raise_for_status()
    return resp


def main() -> int:
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    print(f"[1/4] Fetching index: {INDEX_URL}")
    index_html = http_get(INDEX_URL).text
    routes = parse_index_page(index_html)
    print(f"      Found {len(routes)} routes on index page.")

    print("[2/4] Geocoding stations & filtering by radius...")
    kept = []
    for r in routes:
        coords = geocode_station(r["station"], STATION_CACHE)
        if coords is None:
            print(f"      skip {r['station']}: no geocode")
            continue
        d = haversine_km(GELDERMALSEN, coords)
        if d > RADIUS_KM:
            continue
        r["start_lat"], r["start_lon"] = coords
        r["distance_to_center_km"] = round(d, 1)
        kept.append(r)
    print(f"      {len(kept)} routes within {RADIUS_KM} km of Geldermalsen.")

    if not kept:
        print("No routes in range. Nothing to do.")
        return 0

    if MMP_ENDPOINT is None:
        print("[3/4] MMP_ENDPOINT is not set. Dumping a debug page...")
        sample = kept[0]
        DEBUG_HTML.write_text(http_get(sample["url"]).text, encoding="utf-8")
        print(f"      Wrote {DEBUG_HTML}")
        print("      Open it, search for 'mapsmarkerpro' or 'marker_id', find the URL")
        print("      that loads the GeoJSON, set MMP_ENDPOINT at the top of this script,")
        print("      and re-run. See import-scripts/README.md for more.")
        return 2

    print(f"[3/4] Fetching {len(kept)} detail pages + tracks...")
    for r in kept:
        slug = slugify(r["station"])
        meta_path = OUT_DIR / f"{slug}.json"
        track_path = OUT_DIR / f"{slug}.geojson"
        if meta_path.exists() and track_path.exists():
            print(f"      skip {slug} (already downloaded)")
            continue

        try:
            detail_html = http_get(r["url"]).text
            meta = parse_detail_page(detail_html)
        except Exception as e:
            print(f"      ERROR fetching {r['url']}: {e}")
            continue

        # Locate the marker id in the page HTML; the discovery step in README
        # documents the exact attribute name. The most common pattern is a
        # data attribute like data-marker_id or a JS config object.
        import re
        m = re.search(r'(?:marker_id|markerid|"id")["\s:=]+(\d+)', detail_html)
        if not m:
            print(f"      ERROR: no marker id found on {r['url']}; skipping")
            continue
        marker_id = m.group(1)

        track_url = MMP_ENDPOINT.format(marker_id=marker_id)
        try:
            geojson = http_get(track_url).json()
        except Exception as e:
            print(f"      ERROR fetching track {track_url}: {e}")
            continue

        track_path.write_text(json.dumps(geojson), encoding="utf-8")
        meta_path.write_text(
            json.dumps({**r, **meta}, indent=2, ensure_ascii=False),
            encoding="utf-8",
        )
        print(f"      ok  {slug}  ({meta.get('length_km')} km)")

    print("[4/4] Done. Run normalize.py next.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
```

- [ ] **Step 2: Dry-run the script (first run, expect MMP discovery exit)**

Run: `cd wandelen-westbetuwe/import-scripts && python scrape_groene_wissels.py`

Expected output sequence:
- "Fetching index..."
- "Found N routes on index page."
- "Geocoding stations..."
- "X routes within 30 km of Geldermalsen." (X should be 3–10)
- "MMP_ENDPOINT is not set. Dumping a debug page..."
- Exit code 2.

If geocoding produced 0 routes in range, inspect `private-routes/raw/groene-wissels/_station_cache.json` — Nominatim may have returned coordinates for the wrong "Station X". Manually correct the cache file (set the right lat/lon) and re-run.

- [ ] **Step 3: Discover MMP endpoint manually (one-time, ~10 min)**

Open `private-routes/raw/groene-wissels/_debug.html` in your editor.

Search for these in order:
1. `mapsmarkerpro` — find any URL near it
2. `marker_id` — note the attribute pattern
3. `admin-ajax.php` — note the action parameter
4. `wp-json/maps-marker-pro` — REST endpoint

Verify in a real browser: open the debug page's source URL, open DevTools → Network tab, refresh, filter by "json" or "marker". The request that returns coordinates is the one you want. Copy its URL.

Set `MMP_ENDPOINT` at the top of `scrape_groene_wissels.py` to that URL with the marker id replaced by `{marker_id}`. Example:

```python
MMP_ENDPOINT = "https://www.wandelen-met-martin.nl/wp-admin/admin-ajax.php?action=mmp_v3_get_marker&id={marker_id}"
```

If the marker id pattern in the regex on line ~85 of the script doesn't match what you see in the HTML, adjust the regex to match.

- [ ] **Step 4: Run the scraper for real**

Run: `python scrape_groene_wissels.py`

Expected:
- `[3/4] Fetching N detail pages + tracks...`
- One `ok <slug> (X km)` line per route
- `[4/4] Done. Run normalize.py next.`

Eyeball: open one `.geojson` file in `private-routes/raw/groene-wissels/`. It should contain a list of `[lon, lat]` coordinate pairs that look like they're in the Netherlands (lon ~5, lat ~52).

If the regex / endpoint don't work for some routes, fix and re-run — the script is idempotent.

---

### Task 7: normalize.py — unified routes.json

**Files:**
- Create: `import-scripts/normalize.py`

- [ ] **Step 1: Create normalize.py**

`import-scripts/normalize.py`:

```python
"""Combine raw scraped + manual GPX files into a single routes.json the app can fetch."""
from __future__ import annotations

import json
from pathlib import Path

import gpxpy

HERE = Path(__file__).parent
RAW_GW = HERE.parent / "private-routes" / "raw" / "groene-wissels"
RAW_MANUAL = HERE.parent / "private-routes" / "raw" / "manual"
OUT = HERE.parent / "private-routes" / "routes.json"


def _geojson_to_track(geojson: dict) -> list[list[float]]:
    """Extract a single LineString as [[lat, lon], ...] from arbitrary GeoJSON."""
    def find_linestring(node):
        if isinstance(node, dict):
            t = node.get("type")
            if t == "LineString":
                return node.get("coordinates", [])
            if t == "MultiLineString":
                coords = node.get("coordinates", [])
                # flatten the longest segment
                if coords:
                    return max(coords, key=len)
            for v in node.values():
                r = find_linestring(v)
                if r:
                    return r
        elif isinstance(node, list):
            for item in node:
                r = find_linestring(item)
                if r:
                    return r
        return None

    coords = find_linestring(geojson) or []
    # GeoJSON is [lon, lat]; flip to [lat, lon] for Leaflet
    return [[c[1], c[0]] for c in coords if len(c) >= 2]


def _gpx_to_record(path: Path) -> dict | None:
    with path.open(encoding="utf-8") as f:
        gpx = gpxpy.parse(f)
    points: list[list[float]] = []
    name = path.stem
    for track in gpx.tracks:
        if track.name:
            name = track.name
        for segment in track.segments:
            for p in segment.points:
                points.append([p.latitude, p.longitude])
    if not points:
        return None
    length_m = gpx.length_2d() or 0.0
    side = path.with_suffix(".txt")
    description = side.read_text(encoding="utf-8").strip() if side.exists() else ""
    return {
        "id": f"manual-{path.stem}",
        "name": name,
        "source": "manual",
        "source_url": None,
        "length_km": round(length_m / 1000.0, 1),
        "description": description,
        "difficulty": None,
        "start_lat": points[0][0],
        "start_lon": points[0][1],
        "track": points,
    }


def _gw_to_record(meta_path: Path) -> dict | None:
    track_path = meta_path.with_suffix(".geojson")
    if not track_path.exists():
        return None
    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    geojson = json.loads(track_path.read_text(encoding="utf-8"))
    track = _geojson_to_track(geojson)
    if not track:
        return None
    return {
        "id": f"groene-wissels-{meta_path.stem}",
        "name": meta.get("name") or f"Groene Wissel {meta.get('station', '')}".strip(),
        "source": "groene-wissels",
        "source_url": meta.get("url"),
        "length_km": meta.get("length_km"),
        "description": meta.get("description", ""),
        "difficulty": meta.get("difficulty"),
        "start_lat": meta.get("start_lat") or track[0][0],
        "start_lon": meta.get("start_lon") or track[0][1],
        "track": track,
    }


def main() -> int:
    records: list[dict] = []

    if RAW_GW.exists():
        for meta_path in sorted(RAW_GW.glob("*.json")):
            if meta_path.name.startswith("_"):
                continue
            try:
                rec = _gw_to_record(meta_path)
                if rec:
                    records.append(rec)
                else:
                    print(f"skip {meta_path.name}: empty track")
            except Exception as e:
                print(f"skip {meta_path.name}: {e}")

    if RAW_MANUAL.exists():
        for gpx_path in sorted(RAW_MANUAL.glob("*.gpx")):
            try:
                rec = _gpx_to_record(gpx_path)
                if rec:
                    records.append(rec)
                else:
                    print(f"skip {gpx_path.name}: no points")
            except Exception as e:
                print(f"skip {gpx_path.name}: {e}")

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(records, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Wrote {len(records)} routes to {OUT}")
    return 0


if __name__ == "__main__":
    import sys
    sys.exit(main())
```

- [ ] **Step 2: Run normalizer**

Run: `cd wandelen-westbetuwe/import-scripts && python normalize.py`
Expected: `Wrote N routes to .../routes.json` where N matches what the scraper produced.

- [ ] **Step 3: Eyeball routes.json**

Open `wandelen-westbetuwe/private-routes/routes.json`. Each record should have all the fields from the spec's unified shape. Each `track` should be a non-empty list of `[lat, lon]` pairs with lat ~52 and lon ~5.

---

### Task 8: Manual GPX drop smoke test

**Files:**
- (none — uses real GPX file)

- [ ] **Step 1: Drop a test GPX**

If you have any GPX file lying around, copy it into `wandelen-westbetuwe/private-routes/raw/manual/test.gpx`. If not, generate a tiny one:

```bash
cat > wandelen-westbetuwe/private-routes/raw/manual/test.gpx <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>Test Route</name><trkseg>
    <trkpt lat="52.0789" lon="5.2853"/>
    <trkpt lat="52.0800" lon="5.2900"/>
    <trkpt lat="52.0810" lon="5.2950"/>
  </trkseg></trk>
</gpx>
EOF
```

- [ ] **Step 2: Re-run normalizer**

Run: `python normalize.py`
Expected: count goes up by 1.

- [ ] **Step 3: Verify the manual record in routes.json**

Open `routes.json`, find a record with `"source": "manual"` and `"name": "Test Route"`. Confirm `track` has 3 points and `length_km` is ~0.7.

- [ ] **Step 4: Clean up the smoke-test file**

```bash
rm wandelen-westbetuwe/private-routes/raw/manual/test.gpx
python wandelen-westbetuwe/import-scripts/normalize.py
```

---

### Task 9: Commit the script & doc changes

Only do this if the project is a git repo and the parallel session is paused. Otherwise skip and tell the user to do it manually later.

- [ ] **Step 1: Stage tracked files**

```bash
cd wandelen-westbetuwe
git add .gitignore docs/2026-04-11-import-routes-design.md docs/2026-04-11-import-routes-plan.md import-scripts/
```

Verify `git status` shows no `private-routes/` files staged.

- [ ] **Step 2: Commit**

```bash
git commit -m "feat(import): add Groene Wissels scraper + manual GPX drop pipeline"
```

---

### Task 10: app.js — additive loader block (the only edit to existing app code)

**Files:**
- Modify: `wandelen-westbetuwe/app.js` (append a block at the end)

**Coordination:** This is the only task that touches existing app code. Confirm the parallel session is not in the middle of editing `app.js` before starting.

- [ ] **Step 1: Read current app.js to find the right insertion point**

Open `wandelen-westbetuwe/app.js`. Find where the Leaflet `map` variable is defined (it's the variable created via `L.map(...)`). Note its name — likely `map`. The new block must run AFTER `map` is defined and AFTER any existing route-loading code so it layers on top.

If the existing code wraps everything in a function (e.g. `init()` called on DOMContentLoaded), append inside that function. Otherwise append at the end of the file.

- [ ] **Step 2: Append the loader block**

Append this at the end of `app.js` (or inside the init function — adjust the `map` reference if the variable has a different name):

```javascript
// --- imported routes (private, only present locally) ---
fetch('private-routes/routes.json')
  .then(r => r.ok ? r.json() : null)
  .then(data => { if (data) renderImportedRoutes(data); })
  .catch(() => {});

function renderImportedRoutes(routes) {
  for (const r of routes) {
    const line = L.polyline(r.track, { color: 'blue', weight: 4, opacity: 0.8 });
    const lengthTxt = (r.length_km != null) ? `${r.length_km.toFixed(1)} km` : '';
    const sourceLink = r.source_url
      ? `<br><a href="${r.source_url}" target="_blank" rel="noopener">bron</a>`
      : '';
    line.bindPopup(
      `<b>${r.name}</b><br>${lengthTxt}` +
      (r.description ? `<br>${r.description}` : '') +
      sourceLink
    );
    line.addTo(map);
  }
}
```

- [ ] **Step 3: Local browser test**

Open `wandelen-westbetuwe/index.html` in a browser. Open DevTools console.

Expected:
- Imported routes appear as blue polylines on the map
- Clicking one shows a popup with name, km, description, and a "bron" link
- No console errors

If the routes don't appear: check the Network tab — the fetch should be a 200 for `private-routes/routes.json`. If it's 404 because the browser can't reach `private-routes/` over `file://`, you need a local web server. Run from the project root:

```bash
cd wandelen-westbetuwe
python -m http.server 8000
```

Then open http://localhost:8000/ in your browser.

- [ ] **Step 4: Public-deploy safety check**

Visit the live site: https://tymen4.github.io/wandelen-westbetuwe/

Expected:
- The site looks unchanged (no imported routes visible — `private-routes/` doesn't exist on the deploy)
- DevTools console shows a single quiet 404 for `private-routes/routes.json`, no JS error

If you see imported routes on the public site, **STOP** and check `.gitignore` and what's actually committed in the repo.

- [ ] **Step 5: Commit the app.js change**

```bash
cd wandelen-westbetuwe
git add app.js
git commit -m "feat(app): load private-routes/routes.json if present"
```

Do not push until you're sure the public deploy still hides imported routes.

---

## Self-Review

**Spec coverage check:**

| Spec section | Task |
|---|---|
| Sources & verdicts (Groene Wissels only automated) | Task 6 (only scraper is for Groene Wissels) |
| Geographic filter (30 km from Geldermalsen) | Tasks 2, 6 |
| Architecture / file layout | Task 1 (skeleton), Tasks 2–7 (files) |
| Scraper component | Task 6 |
| Normalizer component | Task 7 |
| App loader component | Task 10 |
| .gitignore change | Task 1 |
| Politeness (1 req/sec, User-Agent) | Task 3, Task 6 |
| Idempotency | Task 6 (skip-if-exists) |
| Maps Marker Pro discovery | Task 6 step 3 |
| Error handling — discovery fail | Task 6 (dump debug HTML, exit) |
| Error handling — per-route HTTP error | Task 6 (try/except, log, continue) |
| Error handling — geocoding miss | Task 6 (skip + log) |
| Error handling — normalizer malformed file | Task 7 (try/except, skip, log) |
| Error handling — app fetch fail silent | Task 10 step 2 (`.catch(() => {})`) |
| Manual eyeball testing | Tasks 6, 7, 10 |
| Manual GPX drop edge case | Task 8 |
| Public deploy safety | Task 10 step 4 |

All spec sections covered.

**Placeholder scan:** Searched for "TBD", "TODO", "implement later", "appropriate error handling", "similar to" — none found. The MMP discovery step is documented as a real procedure with concrete search terms, not a placeholder.

**Type consistency:** `haversine_km` (Task 2) is called by name in Task 6. `parse_index_page`, `parse_detail_page`, `slugify` (Tasks 4, 5) are called by name in Task 6. `geocode_station` (Task 3) signature `(name, cache_path)` matches usage in Task 6. The `IndexRoute` and `DetailMeta` shapes match what `_gw_to_record` reads in Task 7. The `track` shape `[[lat, lon], ...]` is consistent across `_geojson_to_track`, `_gpx_to_record`, and `renderImportedRoutes`.

No issues found.
