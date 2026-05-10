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
