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
