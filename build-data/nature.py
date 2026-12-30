"""Maakt POI's van monumentale bomen en hoogstamboomgaarden, en de lijst met veel gemelde soorten per maand."""
import re

from geo import haversine, point_in_ring

GROUP_M = 40          # bomen van dezelfde soort binnen deze afstand worden één punt (een laan, een groep)
TREE_SOURCE = "bomen"
ORCHARD_SOURCE = "landschap"
GROUP_ORDER = ["vogels", "planten", "vlinders", "libellen", "zoogdieren"]
MAX_NAME = 40


def _in_area(p, ring, ring_sample, buffer_m):
    if point_in_ring(p, ring):
        return True
    return min(haversine(p, q) for q in ring_sample) <= buffer_m


def _lower_first(s):
    return s[:1].lower() + s[1:]


def tree_fact(species, latin, planted, count):
    """De tekst bij een boom. Alleen wat in het register staat; een onbekend plantjaar blijft weg."""
    head = species + (f" ({latin})" if latin else "")
    m = re.fullmatch(r"(\d{4})-(\d{4})", planted or "")
    one = re.fullmatch(r"\d{4}", planted or "")
    if m:
        head += f", geplant tussen {m.group(1)} en {m.group(2)}"
    elif one:
        head += f", geplant in {planted}"
    out = head + "."
    if count > 1:
        out += f" Hier staan {count} monumentale bomen van deze soort bij elkaar."
    return out + " Opgenomen in het Landelijk Register van Monumentale Bomen."


def build_trees(data, ring, buffer_m):
    ring_sample = ring[::8]
    trees = []
    for f in data.get("features", []):
        props = f.get("properties") or {}
        geom = f.get("geometry") or {}
        species = (props.get("boomsoort") or "").strip()
        if geom.get("type") != "Point" or not species or props.get("boomnr") is None:
            continue
        lng, lat = geom["coordinates"][:2]
        if not _in_area((lat, lng), ring, ring_sample, buffer_m):
            continue
        trees.append({"nr": props["boomnr"], "species": species, "latin": (props.get("wet_naam") or "").strip(),
                      "planted": (props.get("plantjaar") or "").strip(), "pos": (lat, lng),
                      "url": props.get("boom_url") or ""})
    trees.sort(key=lambda t: t["nr"])
    groups = []
    for t in trees:
        for g in groups:
            if g[0]["species"] == t["species"] and any(haversine(t["pos"], o["pos"]) <= GROUP_M for o in g):
                g.append(t)
                break
        else:
            groups.append([t])
    pois = []
    for g in groups:
        first = g[0]
        planted = first["planted"] if all(t["planted"] == first["planted"] for t in g) else ""
        lat = sum(t["pos"][0] for t in g) / len(g)
        lng = sum(t["pos"][1] for t in g) / len(g)
        poi = {
            "id": f"boom{first['nr']}", "cat": "boom", "name": f"Monumentale boom: {_lower_first(first['species'])}",
            "lat": round(lat, 5), "lng": round(lng, 5), "species": _lower_first(first["species"]),
            "fact": tree_fact(first["species"], first["latin"], planted, len(g)), "factBy": TREE_SOURCE,
        }
        if first["url"].lower().startswith("https://"):
            poi["factUrl"] = first["url"]
        pois.append(poi)
    return pois


def orchard_fact(count, fruit):
    """De tekst bij een boomgaard: aantal bomen en soorten fruit, zoals de bron ze geeft."""
    raw = (count or "").replace("˃", ">").strip()
    more = raw.startswith(">")
    digits = raw.lstrip("> ").strip()
    out = "Hoogstamboomgaard"
    if digits.isdigit():
        out += f" met {'meer dan ' if more else ''}{int(digits)} bomen"
    out += "."
    kinds = [k.strip().lower() for k in (fruit or "").split(",") if k.strip()]
    if kinds:
        out += " Fruit: " + ", ".join(kinds) + "."
    return out


def build_orchards(data, ring, buffer_m):
    ring_sample = ring[::8]
    pois = []
    for f in data.get("features", []):
        props = f.get("properties") or {}
        geom = f.get("geometry") or {}
        if geom.get("type") != "Point" or props.get("nr") is None:
            continue
        lng, lat = geom["coordinates"][:2]
        if not _in_area((lat, lng), ring, ring_sample, buffer_m):
            continue
        name = (props.get("naam") or "").strip()
        pois.append({
            "id": f"gaard{props['nr']}", "cat": "boomgaard",
            "name": f"Boomgaard {name}" if name else "Hoogstamboomgaard",
            "lat": round(lat, 5), "lng": round(lng, 5),
            "fact": orchard_fact(props.get("aantal"), props.get("type")), "factBy": ORCHARD_SOURCE,
        })
    pois.sort(key=lambda p: p["id"])
    return pois


def clean_name(name):
    """Soortnaam zoals hij op het scherm komt: eerste letter groot, de rest klein."""
    name = " ".join(str(name).split())
    return name[:1].upper() + name[1:].lower()


def build_seen(raw):
    """De lijst per maand voor de app: alleen namen, per groep, zonder dubbele."""
    months = {}
    for month in range(1, 13):
        groups = {}
        for group in GROUP_ORDER:
            names = []
            for row in (raw.get("months", {}).get(str(month), {}) or {}).get(group, []):
                name = clean_name(row.get("name", ""))
                if name and len(name) <= MAX_NAME and name not in names:
                    names.append(name)
            if names:
                groups[group] = names
        months[str(month)] = groups
    return months
