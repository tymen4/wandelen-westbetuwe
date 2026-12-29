"""Haalt alle begaanbare wegen en paden op voor het padennetwerk van de routegenerator.

Bron: OpenStreetMap via Overpass (ODbL). Resultaat: cache/ways-<n>.json (niet in git).
Gebruik: python network_fetch.py
"""
import json
from pathlib import Path

from fetch import CACHE, overpass

MARGIN = 0.04   # c. 4 km rond de gemeentegrens
HIGHWAYS = "path|footway|track|pedestrian|living_street|residential|unclassified|tertiary|secondary|service|cycleway|steps|bridleway"


def network_bbox():
    boundary = json.loads((CACHE / "boundary.json").read_text())
    b = boundary["elements"][0]["bounds"]
    return (b["minlat"] - MARGIN, b["minlon"] - MARGIN * 1.6, b["maxlat"] + MARGIN, b["maxlon"] + MARGIN * 1.6)


def tiles(bbox, nx=3, ny=2):
    s, w, n, e = bbox
    for i in range(nx):
        for j in range(ny):
            yield (s + (n - s) * j / ny, w + (e - w) * i / nx, s + (n - s) * (j + 1) / ny, w + (e - w) * (i + 1) / nx)


if __name__ == "__main__":
    bbox = network_bbox()
    print("gebied", [round(v, 3) for v in bbox])
    for k, t in enumerate(tiles(bbox)):
        out = CACHE / f"ways-{k}.json"
        if out.exists():
            continue
        q = f'[out:json][timeout:300];way[highway~"^({HIGHWAYS})$"]({",".join(f"{v:.5f}" for v in t)});out tags geom qt;'
        data = overpass(q)
        out.write_text(json.dumps(data))
        print(k, len(data["elements"]), "wegen", out.stat().st_size // 1024, "kB")
