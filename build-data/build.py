"""Bouwt data/routes.json, data/pois.json en data/places.json uit build-data/cache/.

Gebruik: python fetch.py && python build.py
"""
import json
import re
import sys
from datetime import date
from pathlib import Path

from geo import haversine, line_length, nearest_on_line, point_in_ring, simplify
from pois import build_pois
from stitch import StitchError, stitch

HERE = Path(__file__).parent
CACHE = HERE / "cache"
OUT = HERE.parent / "data"

BUFFER_M = 5000          # routes tot 5 km buiten de gemeentegrens
LOOP_CLOSE_M = 60        # begin en eind zo dicht bij elkaar is een rondje
SIMPLIFY_M = 3
WALK_KMH = 4.5
SKIP_ROLES = {"alternative", "excursion", "approach", "alternate"}
STEM_M = 30              # einde raakt de eigen lijn: steel van een lus
SKIP_NAME = re.compile(r"^(overstap|oversteek|verbinding)", re.I)


def load(name):
    return json.loads((CACHE / f"{name}.json").read_text(encoding="utf-8"))


def municipality_ring(boundary):
    rel = boundary["elements"][0]
    segs = [[(p["lat"], p["lon"]) for p in m["geometry"]]
            for m in rel["members"] if m["type"] == "way" and m.get("role") == "outer"]
    ring = stitch(segs)
    if haversine(ring[0], ring[-1]) > 1:
        ring.append(ring[0])
    return ring


def near_municipality(line, ring, ring_sample):
    for p in line[::5]:
        if point_in_ring(p, ring):
            return True
    for p in line[::10]:
        for q in ring_sample:
            if haversine(p, q) < BUFFER_M:
                return True
    return False


class Osm:
    def __init__(self, data):
        self.nodes, self.ways, self.rels = {}, {}, {}
        for el in data["elements"]:
            if el["type"] == "node":
                self.nodes[el["id"]] = (el["lat"], el["lon"])
            elif el["type"] == "way":
                self.ways[el["id"]] = el
            elif el["type"] == "relation":
                self.rels[el["id"]] = el

    def way_line(self, way_id):
        way = self.ways.get(way_id)
        if not way:
            return None
        return [self.nodes[n] for n in way.get("nodes", []) if n in self.nodes]

    def relation_line(self, rel_id, depth=0):
        """Eén doorlopende lijn voor de relatie, kinderen eerst."""
        rel = self.rels.get(rel_id)
        if rel is None:
            raise StitchError(f"relatie {rel_id} ontbreekt")
        if depth > 3:
            raise StitchError("te diep genest")
        segs = []
        for m in rel.get("members", []):
            if m.get("role") in SKIP_ROLES:
                continue
            if m["type"] == "way":
                line = self.way_line(m["ref"])
                if line and len(line) >= 2:
                    segs.append(line)
            elif m["type"] == "relation":
                segs.append(self.relation_line(m["ref"], depth + 1))
        return stitch(segs)


def close_stem(line):
    """Lus met een steel (P-vorm): de steel staat één keer in OSM maar wordt heen en terug gelopen.

    Raakt het einde de eigen lijn, dan loopt de route over de steel terug naar het begin.
    Raakt het begin de eigen lijn, dan geldt hetzelfde in omgekeerde richting.
    """
    if haversine(line[0], line[-1]) <= LOOP_CLOSE_M or len(line) < 10:
        return line
    for candidate in (line, list(reversed(line))):
        end = candidate[-1]
        body = candidate[: int(len(candidate) * 0.8)]
        d, idx, _ = nearest_on_line(end, body)
        if d <= STEM_M:
            return candidate + list(reversed(candidate[: idx + 1]))
    return line


def round_line(line):
    out = []
    for lat, lng in line:
        p = [round(lat, 5), round(lng, 5)]
        if not out or out[-1] != p:
            out.append(p)
    return out


def nearest_place(line, places):
    """Plaats waarvan de kern het dichtst bij de lijn ligt. Dorpen gaan voor buurtschappen."""
    best = None
    for pl in places:
        d, idx, _ = nearest_on_line((pl["lat"], pl["lng"]), line)
        penalty = 600 if pl["kind"] == "hamlet" else 0
        if best is None or d + penalty < best[0]:
            best = (d + penalty, d, idx, pl)
    return best[3], best[1], best[2]


def build_routes(osm, ring, places):
    ring_sample = ring[::8]
    routes, rejected = [], []
    children = {m["ref"] for r in osm.rels.values() for m in r.get("members", []) if m["type"] == "relation"}
    for rel_id, rel in sorted(osm.rels.items()):
        tags = rel.get("tags", {})
        if tags.get("type") != "route" or tags.get("network") != "lwn":
            continue
        name = (tags.get("name") or "").strip()
        if not name or SKIP_NAME.match(name) or rel_id in children:
            continue
        try:
            line = osm.relation_line(rel_id)
        except StitchError as exc:
            rejected.append((name, rel_id, str(exc)))
            continue
        if not near_municipality(line, ring, ring_sample):
            continue
        if tags.get("roundtrip") == "yes":
            line = close_stem(line)
        loop = haversine(line[0], line[-1]) <= LOOP_CLOSE_M
        place, place_d, idx = nearest_place(line, places)
        if loop:
            if haversine(line[0], line[-1]) > 0.5:
                line.append(line[0])
            # Laat het rondje beginnen op het punt het dichtst bij de dorpskern
            line = line[idx:-1] + line[:idx + 1]
        km = line_length(line) / 1000
        if km < 1:
            rejected.append((name, rel_id, f"te kort ({km:.1f} km)"))
            continue
        minutes = int(round(km / WALK_KMH * 60 / 5) * 5)
        routes.append({
            "id": f"osm-{rel_id}",
            "name": name,
            "km": round(km, 1),
            "minutes": minutes,
            "loop": loop,
            "place": place["name"],
            "placeM": int(round(place_d, -1)),
            "start": [round(line[0][0], 5), round(line[0][1], 5)],
            "operator": tags.get("operator", ""),
            "website": tags.get("website") or tags.get("url") or "",
            "osm": rel_id,
            "line": round_line(simplify(line, SIMPLIFY_M)),
        })
    routes.sort(key=lambda r: r["name"].lower())
    return routes, rejected


def build_places(data, ring):
    ring_sample = ring[::8]
    out = []
    for el in data["elements"]:
        t = el.get("tags", {})
        if not t.get("name"):
            continue
        p = (el["lat"], el["lon"])
        inside = point_in_ring(p, ring)
        if not inside and min(haversine(p, q) for q in ring_sample) > BUFFER_M:
            continue
        out.append({"name": t["name"], "lat": round(p[0], 5), "lng": round(p[1], 5),
                    "kind": t["place"], "inside": inside})
    out.sort(key=lambda x: x["name"])
    return out


def write(name, obj):
    OUT.mkdir(exist_ok=True)
    path = OUT / name
    path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{name}: {path.stat().st_size / 1024:.0f} kB")


def main():
    ring = municipality_ring(load("boundary"))
    places = build_places(load("places"), ring)
    osm = Osm(load("routes"))
    routes, rejected = build_routes(osm, ring, places)
    wiki = load("wiki") if (CACHE / "wiki.json").exists() else {}
    pois = build_pois(load("pois"), load("rce"), ring, wiki, BUFFER_M)
    from facts import add_facts, load_inputs
    fact_stats = add_facts(pois, *load_inputs())
    print("feitjes:", fact_stats)
    # Bomen en boomgaarden hebben hun tekst al uit de eigen bron: na de feitjes toevoegen
    from nature import build_orchards, build_seen, build_species, build_trees
    nature = []
    if (CACHE / "trees.json").exists():
        nature += build_trees(load("trees"), ring, BUFFER_M)
    if (CACHE / "orchards.json").exists():
        nature += build_orchards(load("orchards"), ring, BUFFER_M)
    print(f"natuur: {sum(p['cat'] == 'boom' for p in nature)} bomen, {sum(p['cat'] == 'boomgaard' for p in nature)} boomgaarden")
    pois = sorted(pois + nature, key=lambda p: (p["cat"], p["lat"], p["lng"]))
    today = date.today().isoformat()
    write("routes.json", {
        "generated": today,
        "attribution": "© OpenStreetMap-bijdragers (ODbL)",
        "routes": routes,
    })
    write("pois.json", {
        "generated": today,
        "attribution": "© OpenStreetMap-bijdragers (ODbL), Rijksdienst voor het Cultureel Erfgoed (CC BY 4.0), "
                       "Wikipedia (CC BY-SA 4.0), Bomenstichting (CC BY 4.0)",
        "pois": pois,
    })
    if (CACHE / "seen.json").exists():
        raw = load("seen")
        write("seen.json", {
            "generated": today, "fetched": raw.get("fetched"), "years": raw.get("years"),
            "attribution": "GBIF.org, waarnemingen 2016 tot en met 2025, grotendeels van Observation.org (CC BY-NC 4.0)",
            "months": build_seen(raw),
        })
    if (CACHE / "species.json").exists() and (CACHE / "seen.json").exists():
        photos = OUT / "soorten"
        book = build_species(load("species"), load("seen"), lambda key: (photos / f"{key}.jpg").exists(),
                             load("yearlist") if (CACHE / "yearlist.json").exists() else None)
        write("species.json", {
            "generated": today,
            "attribution": "Teksten: Wikipedia (CC BY-SA 4.0). Foto's: iNaturalist, per foto de maker en de licentie.",
            "species": book,
        })
        print(f"natuurboekje: {len(book)} soorten, {sum('photo' in sp for sp in book)} met foto, {sum('text' in sp for sp in book)} met tekst")
    write("places.json", {"places": [p for p in places if p["kind"] != "hamlet" or p["inside"]]})
    print(f"\n{len(routes)} routes, {sum(r['loop'] for r in routes)} rondjes, {len(pois)} POI's")
    if rejected:
        print(f"\nAfgevallen ({len(rejected)}):")
        for name, rel_id, why in rejected:
            print(f"  {name} (relatie {rel_id}): {why}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
