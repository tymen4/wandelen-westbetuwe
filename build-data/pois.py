"""Maakt de POI-lijst uit OSM en het rijksmonumentenregister (RCE)."""
from geo import haversine, point_in_ring

MERGE_M = 30
# Categorieën die in wandelmodus geen melding geven
SILENT = {"bank", "picknick", "toilet", "water", "monument"}
SIGHTS = {"kerk", "molen", "kasteel", "fort"}
LABEL = {
    "bank": "Bankje", "picknick": "Picknickplek", "toilet": "Toilet", "water": "Drinkwater",
    "eten": "Eten en drinken", "boerderijwinkel": "Boerderijwinkel", "uitzicht": "Uitzichtpunt",
    "vogelhut": "Vogelkijkhut", "molen": "Molen", "kasteel": "Kasteel", "fort": "Fort",
    "kerk": "Kerk", "veer": "Voetveer", "monument": "Rijksmonument",
}
FOOD = {"cafe": "Café", "restaurant": "Restaurant", "pub": "Café"}


def categorize(tags):
    """Geeft de categorie voor een OSM-element, of None als het niet meedoet."""
    if tags.get("access") in ("private", "no"):
        return None
    amenity = tags.get("amenity")
    if amenity == "bench":
        return "bank"
    if amenity in FOOD:
        return "eten"
    if amenity == "toilets":
        return "toilet"
    if amenity == "drinking_water":
        return "water"
    if tags.get("shop") == "farm":
        return "boerderijwinkel"
    if tags.get("tourism") == "picnic_site" or tags.get("leisure") == "picnic_table":
        return "picknick"
    if tags.get("tourism") == "viewpoint":
        return "uitzicht"
    if tags.get("leisure") == "bird_hide":
        return "vogelhut"
    if tags.get("man_made") == "windmill":
        return "molen"
    if tags.get("historic") == "castle":
        return "kasteel"
    if tags.get("historic") == "fort":
        return "fort"
    if tags.get("route") == "ferry":
        return "veer" if tags.get("foot") != "no" else None
    if amenity == "place_of_worship":
        return "kerk"
    return None


def _position(el):
    if "lat" in el:
        return (el["lat"], el["lon"])
    c = el.get("center")
    return (c["lat"], c["lon"]) if c else None


def _in_area(p, ring, ring_sample, buffer_m):
    if point_in_ring(p, ring):
        return True
    return min(haversine(p, q) for q in ring_sample) <= buffer_m


def build_pois(osm_data, rce_data, ring, wiki, buffer_m):
    ring_sample = ring[::8]
    pois = []
    for el in osm_data["elements"]:
        tags = el.get("tags", {})
        cat = categorize(tags)
        pos = _position(el)
        if not cat or not pos or not _in_area(pos, ring, ring_sample, buffer_m):
            continue
        poi = {
            "id": f"{el['type'][0]}{el['id']}",
            "cat": cat,
            "name": tags.get("name") or (FOOD.get(tags.get("amenity")) if cat == "eten" else None) or LABEL[cat],
            "lat": round(pos[0], 5),
            "lng": round(pos[1], 5),
        }
        if cat == "kerk":
            poi["_heritage"] = bool(tags.get("heritage") or tags.get("heritage:operator") or tags.get("ref:rce"))
        if tags.get("opening_hours") and cat in ("eten", "boerderijwinkel", "veer", "toilet", "fort", "kasteel", "molen"):
            poi["hours"] = tags["opening_hours"]
        url = tags.get("website") or tags.get("contact:website") or ""
        # OSM is door iedereen te bewerken: alleen gewone webadressen doorlaten
        if url.lower().startswith(("http://", "https://")):
            poi["url"] = url
        key = tags.get("wikipedia") or tags.get("wikidata")
        if key and key in wiki and cat not in SILENT:
            poi["text"] = wiki[key]["text"]
            poi["textSource"] = wiki[key]["url"]
        elif tags.get("description") and cat not in SILENT:
            poi["text"] = tags["description"]
        pois.append(poi)

    # Rijksmonumenten: samenvoegen met een bezienswaardigheid binnen 30 m, anders los en stil
    sights = [p for p in pois if p["cat"] in SIGHTS]
    for f in rce_data.get("features", []):
        lng, lat = f["geometry"]["coordinates"][:2]
        pos = (lat, lng)
        if not _in_area(pos, ring, ring_sample, buffer_m):
            continue
        props = f["properties"]
        near = [s for s in sights if haversine(pos, (s["lat"], s["lng"])) <= MERGE_M]
        if near:
            for s in near:
                s["monument"] = props["rijksmonumenturl"]
                s["_heritage"] = True
            continue
        sub = (props.get("subcategorie") or "").split("(")[0].strip()
        pois.append({
            "id": f"rm{props['rijksmonument_nummer']}",
            "cat": "monument",
            "name": f"Rijksmonument: {sub.lower()}" if sub else "Rijksmonument",
            "lat": round(lat, 5),
            "lng": round(lng, 5),
            "url": props["rijksmonumenturl"],
        })

    # Kerken alleen als ze monumentaal zijn
    out = []
    for p in pois:
        heritage = p.pop("_heritage", None)
        if p["cat"] == "kerk" and not heritage:
            continue
        out.append(p)
    out.sort(key=lambda p: (p["cat"], p["lat"], p["lng"]))
    return out


def wiki_keys(osm_data):
    """Wikipedia- en Wikidata-verwijzingen van POI's die een melding kunnen geven."""
    keys = set()
    for el in osm_data["elements"]:
        tags = el.get("tags", {})
        cat = categorize(tags)
        if cat and cat not in SILENT:
            key = tags.get("wikipedia") or tags.get("wikidata")
            if key:
                keys.add(key)
    return sorted(keys)
