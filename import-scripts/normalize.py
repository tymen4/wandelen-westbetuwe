"""Combine raw scraped + manual GPX files into a single routes.json the app can fetch."""
from __future__ import annotations

import json
from pathlib import Path

import gpxpy

HERE = Path(__file__).parent
RAW_GW = HERE.parent / "private-routes" / "raw" / "groene-wissels"
RAW_MANUAL = HERE.parent / "private-routes" / "raw" / "manual"
OUT_JSON = HERE.parent / "private-routes" / "routes.json"
OUT_JS_PRIVATE = HERE.parent / "private-routes" / "routes.js"
OUT_JS_PUBLIC = HERE.parent / "routes.js"


def _gpx_to_track(path: Path) -> tuple[list[list[float]], float]:
    """Parse a GPX file and return (track as [[lat, lon], ...], length_km)."""
    with path.open(encoding="utf-8") as f:
        gpx = gpxpy.parse(f)
    points: list[list[float]] = []
    for track in gpx.tracks:
        for segment in track.segments:
            for p in segment.points:
                points.append([p.latitude, p.longitude])
    length_m = gpx.length_2d() or 0.0
    return points, length_m / 1000.0


def _gw_to_record(meta_path: Path) -> dict | None:
    """Build a unified record from a Groene Wissels .json + .gpx pair."""
    gpx_path = meta_path.with_suffix(".gpx")
    if not gpx_path.exists():
        return None
    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    track, length_from_gpx = _gpx_to_track(gpx_path)
    if not track:
        return None
    return {
        "id": f"groene-wissels-{meta_path.stem}",
        "name": meta.get("name") or f"Groene Wissel {meta.get('station', '')}".strip(),
        "source": "groene-wissels",
        "source_url": meta.get("url"),
        "length_km": meta.get("length_km") or round(length_from_gpx, 1),
        "description": meta.get("description", ""),
        "difficulty": meta.get("difficulty"),
        "start_lat": meta.get("start_lat") or track[0][0],
        "start_lon": meta.get("start_lon") or track[0][1],
        "track": track,
    }


def _manual_to_record(gpx_path: Path) -> dict | None:
    """Build a unified record from a manually dropped GPX file."""
    track, length_km = _gpx_to_track(gpx_path)
    if not track:
        return None

    # Try to get name from GPX metadata
    with gpx_path.open(encoding="utf-8") as f:
        gpx = gpxpy.parse(f)
    name = gpx_path.stem
    for t in gpx.tracks:
        if t.name:
            name = t.name
            break

    # Optional text sidecar for description
    side = gpx_path.with_suffix(".txt")
    description = side.read_text(encoding="utf-8").strip() if side.exists() else ""

    return {
        "id": f"manual-{gpx_path.stem}",
        "name": name,
        "source": "manual",
        "source_url": None,
        "length_km": round(length_km, 1),
        "description": description,
        "difficulty": None,
        "start_lat": track[0][0],
        "start_lon": track[0][1],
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
                rec = _manual_to_record(gpx_path)
                if rec:
                    records.append(rec)
                else:
                    print(f"skip {gpx_path.name}: no points")
            except Exception as e:
                print(f"skip {gpx_path.name}: {e}")

    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    json_str = json.dumps(records, ensure_ascii=False, indent=2)
    OUT_JSON.write_text(json_str, encoding="utf-8")
    js_content = f"window.IMPORTED_ROUTES = {json_str};\n"
    OUT_JS_PRIVATE.write_text(js_content, encoding="utf-8")
    OUT_JS_PUBLIC.write_text(js_content, encoding="utf-8")
    print(f"Wrote {len(records)} routes to {OUT_JSON} and {OUT_JS_PUBLIC}")
    return 0


if __name__ == "__main__":
    import sys
    sys.exit(main())
