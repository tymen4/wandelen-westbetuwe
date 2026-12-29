"""Bouwt het padennetwerk voor de routegenerator uit de opgehaalde wegen (cache/ways-*.json).

Resultaat: ../data/network.json. Bron: OpenStreetMap (ODbL).
Gebruik: python network_build.py

Opzet van het bestand (alles gehele getallen, om het klein te houden):
  nodes  [lat, lng, lat, lng, ...]            in 1e-5 graad
  edges  [a, b, klasse, n, dlat, dlng, ...]   n tussenpunten als verschil met het vorige punt
Klassen: 0 onverhard pad, 1 verhard voet- of fietspad, 2 rustige weg, 3 drukkere weg.
"""
import json
import math
from collections import defaultdict
from pathlib import Path

from fetch import CACHE

OUT = Path(__file__).parent.parent / "data" / "network.json"
MAX_EDGE_M = 180      # langere stukken worden gesplitst, zodat een startpunt altijd dicht bij een knoop ligt
SIMPLIFY_M = 4
UNPAVED = {"unpaved", "ground", "dirt", "grass", "gravel", "fine_gravel", "compacted", "sand", "earth", "mud",
           "pebblestone", "woodchips", "grass_paver", "shells"}
PAVED = {"asphalt", "paved", "concrete", "paving_stones", "sett", "cobblestone", "concrete:plates", "concrete:lanes",
         "bricks", "brick", "metal", "wood"}
ALLOW_FOOT = {"yes", "designated", "permissive", "official"}


def classify(tags):
    """Klasse van een weg, of None als je er niet mag of wilt lopen."""
    h = tags.get("highway")
    foot = tags.get("foot")
    access = tags.get("access")
    if tags.get("area") == "yes" or tags.get("indoor") == "yes":
        return None
    if foot in ("no", "private", "use_sidepath", "discouraged"):
        return None
    if access in ("private", "no", "customers", "delivery", "agricultural", "forestry", "military") and foot not in ALLOW_FOOT:
        return None
    if tags.get("motorroad") == "yes" or tags.get("construction") or tags.get("proposed"):
        return None
    surface = tags.get("surface", "")
    if h in ("path", "bridleway"):
        return 1 if surface in PAVED else 0
    if h == "track":
        return 1 if (tags.get("tracktype") == "grade1" or surface in PAVED) else 0
    if h in ("footway", "pedestrian", "steps"):
        return 0 if surface in UNPAVED else 1
    if h == "cycleway":
        return 1
    if h in ("residential", "living_street", "unclassified"):
        return 0 if surface in UNPAVED else 2
    if h == "service":
        if tags.get("service") in ("driveway", "parking_aisle", "drive-through", "emergency_access", "alley"):
            return None
        return 2
    if h == "tertiary":
        return 3
    if h == "secondary":
        # Alleen met een stoep: het fietspad ernaast staat meestal als eigen weg in de kaart
        return 3 if tags.get("sidewalk") in ("both", "left", "right", "yes", "separate") or foot in ALLOW_FOOT else None
    return None


def meters(a, b):
    k = math.cos(math.radians((a[0] + b[0]) / 2))
    return math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * k)


def simplify(pts, tol):
    """Douglas-Peucker."""
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        i, j = stack.pop()
        a, b = pts[i], pts[j]
        k = math.cos(math.radians(a[0]))
        ax, ay, bx, by = a[1] * k, a[0], b[1] * k, b[0]
        dx, dy = bx - ax, by - ay
        ln = math.hypot(dx, dy) or 1e-12
        far, idx = 0, None
        for m in range(i + 1, j):
            px, py = pts[m][1] * k, pts[m][0]
            d = abs(dx * (ay - py) - (ax - px) * dy) / ln * 111320
            if d > far:
                far, idx = d, m
        if idx is not None and far > tol:
            keep[idx] = True
            stack += [(i, idx), (idx, j)]
    return [p for p, k in zip(pts, keep) if k]


def densify(pts, max_m):
    """Voegt punten toe op lange rechte stukken, zodat splitsen op afstand kan."""
    out = [pts[0]]
    for a, b in zip(pts, pts[1:]):
        d = meters(a, b)
        n = int(d // max_m)
        for i in range(1, n + 1):
            t = i / (n + 1)
            out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
        out.append(b)
    return out


def build(ways):
    """ways: lijst van (tags, [(lat, lng), ...]). Geeft (nodes, edges) waarbij edge = (a, b, klasse, [punten])."""
    kept = []
    use = defaultdict(int)
    for tags, geom in ways:
        cls = classify(tags)
        if cls is None or len(geom) < 2:
            continue
        kept.append((cls, geom))
        for i, p in enumerate(geom):
            use[p] += 2 if i in (0, len(geom) - 1) else 1
    # Een punt is een knoop als het een eindpunt is of door meer dan één weg gebruikt wordt
    segments = []
    for cls, geom in kept:
        start = 0
        for i in range(1, len(geom)):
            if i == len(geom) - 1 or use[geom[i]] > 1:
                if geom[start] != geom[i]:
                    segments.append((cls, geom[start:i + 1]))
                start = i
    # Lange stukken splitsen
    pieces = []
    for cls, pts in segments:
        pts = densify(simplify(pts, SIMPLIFY_M), MAX_EDGE_M / 3)
        cur, run = [pts[0]], 0.0
        for a, b in zip(pts, pts[1:]):
            run += meters(a, b)
            cur.append(b)
            if run >= MAX_EDGE_M * 2 / 3 and b is not pts[-1]:
                pieces.append((cls, cur))
                cur, run = [b], 0.0
        if len(cur) > 1:
            pieces.append((cls, cur))
    # Alleen het grootste aaneengesloten deel: losse eilandjes leveren rondjes op waar je niet vandaan komt
    parent = {}

    def find(x):
        while parent.setdefault(x, x) != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    for _, pts in pieces:
        parent[find(pts[0])] = find(pts[-1])
    size = defaultdict(float)
    for _, pts in pieces:
        size[find(pts[0])] += 1
    main = max(size, key=size.get)
    pieces = [p for p in pieces if find(p[1][0]) == main]
    index = {}
    nodes = []
    edges = []
    seen = set()
    for cls, pts in pieces:
        ends = []
        for p in (pts[0], pts[-1]):
            if p not in index:
                index[p] = len(nodes)
                nodes.append(p)
            ends.append(index[p])
        key = (min(ends), max(ends), round(sum(meters(a, b) for a, b in zip(pts, pts[1:]))))
        if ends[0] == ends[1] and len(pts) < 4:
            continue
        if key in seen:       # dezelfde weg twee keer in de brondata (overlappende deelgebieden)
            continue
        seen.add(key)
        edges.append((ends[0], ends[1], cls, simplify(pts, 1)))
    return nodes, edges


def encode(nodes, edges):
    q = lambda v: round(v * 1e5)
    flat_nodes = []
    for lat, lng in nodes:
        flat_nodes += [q(lat), q(lng)]
    flat_edges = []
    for a, b, cls, pts in edges:
        mids = pts[1:-1]
        flat_edges += [a, b, cls, len(mids)]
        prev = pts[0]
        for p in mids:
            flat_edges += [q(p[0]) - q(prev[0]), q(p[1]) - q(prev[1])]
            prev = p
    return flat_nodes, flat_edges


def load_ways():
    seen = set()
    for f in sorted(CACHE.glob("ways-*.json")):
        for el in json.loads(f.read_text())["elements"]:
            if el["type"] != "way" or el["id"] in seen or "geometry" not in el:
                continue
            seen.add(el["id"])
            yield el.get("tags", {}), [(g["lat"], g["lon"]) for g in el["geometry"]]


if __name__ == "__main__":
    nodes, edges = build(list(load_ways()))
    flat_nodes, flat_edges = encode(nodes, edges)
    km = sum(sum(meters(a, b) for a, b in zip(e[3], e[3][1:])) for e in edges) / 1000
    by_class = defaultdict(float)
    for e in edges:
        by_class[e[2]] += sum(meters(a, b) for a, b in zip(e[3], e[3][1:])) / 1000
    OUT.write_text(json.dumps({
        "attribution": "© OpenStreetMap-bijdragers (ODbL)",
        "nodes": flat_nodes, "edges": flat_edges,
    }, separators=(",", ":")))
    print(f"{len(nodes)} knopen, {len(edges)} stukken, {km:.0f} km, {OUT.stat().st_size // 1024} kB")
    print({k: round(v) for k, v in sorted(by_class.items())})
