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


# Namen uit GBIF die op het scherm anders moeten: hoofdletters, en dubbelnamen van een soortgroep
NAMES = {"Ijsvogel": "IJsvogel", "Grote canadese gans": "Grote Canadese gans", "Getande weegbree en grote weegbree": "Grote weegbree",
         "Kattendoorn + kruipend stalkruid": "Kattendoorn", "Jakobskruiskruid en duinkruiskruid": "Jakobskruiskruid", "Gewone vos": "Vos"}


def clean_name(name):
    """Soortnaam zoals hij op het scherm komt: eerste letter groot, de rest klein."""
    name = " ".join(str(name).split())
    name = name[:1].upper() + name[1:].lower()
    return NAMES.get(name, name)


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


# Zinnen die voor een wandelaar niets zeggen: wie de wetenschappelijke naam wanneer publiceerde
DULL = re.compile(r"wetenschappelijke naam[^.]{0,200}(gepubliceerd|beschreven|gegeven)|voor het eerst (wetenschappelijk )?(geldig )?(gepubliceerd|beschreven)|^Zie ook|^Voor (andere|het|de) [^.]{0,80}zie ")


def lively_para(para):
    """Een alinea zonder de zinnen uit DULL. Er wordt niets herschreven, alleen weggelaten."""
    parts = re.split(r"(?<=[.!?])\s+(?=[A-Z0-9])", para)
    return " ".join(p for p in parts if not DULL.search(p))


def lively(text):
    """Een tekst van een of meer alinea's zonder de zinnen uit DULL."""
    paras = [lively_para(p) for p in text.split("\n") if p.strip()]
    return "\n\n".join(p for p in paras if p)


def build_species(cache, raw_seen, photo_exists, year_list=None):
    """Het natuurboekje: per soort naam, groep, tekst, foto met maker en licentie, en de maanden waarin hij in de lijst staat.

    `cache` is cache/species.json, `raw_seen` is cache/seen.json, `photo_exists(key)` zegt of de foto er is.
    """
    months = {}
    for month, groups in (raw_seen.get("months") or {}).items():
        for rows in groups.values():
            for row in rows:
                months.setdefault(str(row["key"]), set()).add(int(month))
    # Soorten uit de jaarlijst staan ook in het boekje, zonder maanden
    for rows in ((year_list or {}).get("groups") or {}).values():
        for row in rows:
            months.setdefault(str(row["key"]), set())
    out = []
    for key, e in cache.items():
        if key not in months or e.get("group") not in GROUP_ORDER:
            continue
        name = clean_name(e.get("name", ""))
        if not name or len(name) > MAX_NAME:
            continue
        sp = {"id": key, "name": name, "sci": e.get("sci", ""), "group": e["group"], "months": sorted(months[key])}
        if e.get("text") and str(e.get("url", "")).startswith("https://nl.wikipedia.org/wiki/"):
            text = lively(e["text"])
            if len(text) >= 60:
                sp["text"], sp["textUrl"] = text, e["url"]
        photo = e.get("photo")
        if photo and photo_exists(key) and str(photo.get("page", "")).startswith("https://www.inaturalist.org/photos/"):
            sp["photo"] = {"by": photo.get("by", ""), "license": photo["license"], "page": photo["page"]}
        out.append(sp)
    out.sort(key=lambda sp: (GROUP_ORDER.index(sp["group"]), sp["name"]))
    return out
