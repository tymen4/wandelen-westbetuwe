"""Scrape Groene Wissels routes within 30 km of Geldermalsen station.

Polite: 1 req/sec, real User-Agent. Idempotent: skips routes whose output
files already exist. Run again to fetch only new ones.

Discovery (Phase B):
  - Each detail page embeds a Maps Marker Pro map with a numeric ID.
  - We POST to admin-ajax.php?action=mmp_map_settings with that ID to get
    the direct GPX download URL from the map's settings.
  - Then we fetch the GPX file directly.
"""
from __future__ import annotations

import json
import re
import sys
import time
from pathlib import Path
from typing import Optional

import requests

from geo import haversine_km, geocode_station, USER_AGENT
from parsers import parse_index_page, parse_detail_page, slugify

# --- configuration ---
INDEX_URL = "https://www.wandelen-met-martin.nl/losse-wandelingen/groene-wissels/"
GELDERMALSEN = (51.8826, 5.2715)  # real NS station, verified via Nominatim
RADIUS_KM = 30.0
AJAX_URL = "https://www.wandelen-met-martin.nl/wp-admin/admin-ajax.php"

# Regex to extract the MMP map id from a detail page's HTML.
# Pattern: mapsMarkerPro['<uid>'] = {"uid":"...","type":"map","id":"456",...}
MAP_ID_RE = re.compile(r'mapsMarkerPro\[.+?\]\s*=\s*\{[^}]*"id"\s*:\s*"(\d+)"')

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


def http_post(url: str, data: dict) -> requests.Response:
    resp = requests.post(url, data=data, headers={"User-Agent": USER_AGENT}, timeout=30)
    time.sleep(1.0)
    resp.raise_for_status()
    return resp


def get_gpx_url(map_id: str) -> Optional[str]:
    """POST to admin-ajax.php to get the GPX URL from map settings."""
    resp = http_post(AJAX_URL, {
        "action": "mmp_map_settings",
        "type": "map",
        "id": map_id,
    })
    data = resp.json()
    if not data.get("success"):
        return None
    return data["data"].get("gpxUrl") or None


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

    print(f"[3/4] Fetching {len(kept)} detail pages + GPX tracks...")
    for r in kept:
        slug = slugify(r["station"])
        meta_path = OUT_DIR / f"{slug}.json"
        gpx_path = OUT_DIR / f"{slug}.gpx"
        if meta_path.exists() and gpx_path.exists():
            print(f"      skip {slug} (already downloaded)")
            continue

        try:
            detail_html = http_get(r["url"]).text
            meta = parse_detail_page(detail_html)
        except Exception as e:
            print(f"      ERROR fetching {r['url']}: {e}")
            continue

        m = MAP_ID_RE.search(detail_html)
        if not m:
            print(f"      ERROR: no MMP map id found on {r['url']}; skipping")
            # Dump for debug
            DEBUG_HTML.write_text(detail_html, encoding="utf-8")
            print(f"      Wrote debug HTML to {DEBUG_HTML}")
            continue
        map_id = m.group(1)

        gpx_url = get_gpx_url(map_id)
        if not gpx_url:
            print(f"      ERROR: no gpxUrl in map settings for map {map_id}; skipping")
            continue

        try:
            gpx_content = http_get(gpx_url).text
        except Exception as e:
            print(f"      ERROR fetching GPX {gpx_url}: {e}")
            continue

        gpx_path.write_text(gpx_content, encoding="utf-8")
        meta_path.write_text(
            json.dumps(
                {**r, **meta, "map_id": map_id, "gpx_url": gpx_url},
                indent=2,
                ensure_ascii=False,
            ),
            encoding="utf-8",
        )
        print(f"      ok  {slug}  ({meta.get('length_km')} km)  [map {map_id}]")

    print("[4/4] Done. Run normalize.py next.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
