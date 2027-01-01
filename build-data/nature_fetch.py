"""Haalt natuurgegevens op: monumentale bomen, hoogstamboomgaarden en veel gemelde soorten per maand.

Bomen: Landelijk Register van Monumentale Bomen (Bomenstichting), via de Landschapsatlas van de RCE. CC BY 4.0.
Boomgaarden: laag hoogstamboomgaarden van dezelfde dienst. Publiek domein volgens data.overheid.nl.
Soorten: GBIF.org, waarnemingen in het gebied per maand. De meeste komen van Observation.org (CC BY-NC 4.0),
dus deze lijst mag alleen niet-commercieel gebruikt worden.
"""
import json
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

CACHE = Path(__file__).parent / "cache"
BBOX = (51.74, 4.90, 51.99, 5.46)  # zuid, west, noord, oost: gelijk aan fetch.py
UA = "wandel-app-build/1.0"
WFS = "https://services.rce.geovoorziening.nl/landschapsatlas/wfs"
GBIF = "https://api.gbif.org/v1"
YEARS = "2016,2025"
# Groep: (naam bij GBIF, rang, aantal soorten per maand)
GROUPS = {
    "vogels": ("Aves", "class", 8),
    "planten": ("Tracheophyta", "phylum", 8),
    "vlinders": ("Lepidoptera", "order", 6),
    "libellen": ("Odonata", "order", 4),
    "zoogdieren": ("Mammalia", "class", 4),
}
MIN_RECORDS = 25  # minder meldingen in tien jaar: niet "vaak gezien"


def get_json(url, tries=5):
    last = None
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=90) as res:
                return json.load(res)
        except Exception as exc:  # noqa: BLE001
            last = exc
            time.sleep(3 * (attempt + 1))
    raise RuntimeError(f"{url}: {last}")


def wfs(layer):
    s, w, n, e = BBOX
    q = urllib.parse.urlencode({
        "service": "WFS", "version": "2.0.0", "request": "GetFeature", "typeNames": f"landschapsatlas:{layer}",
        "outputFormat": "application/json", "srsName": "EPSG:4326", "bbox": f"{w},{s},{e},{n},EPSG:4326",
    })
    return get_json(f"{WFS}?{q}")


def dutch_name(key):
    """De Nederlandse naam van een soort bij GBIF, of None. Voorkeur voor het Nederlands Soortenregister."""
    data = get_json(f"{GBIF}/species/{key}/vernacularNames?limit=200")
    names = [r for r in data.get("results", []) if r.get("language") == "nld" and r.get("vernacularName")]
    if not names:
        return None
    names.sort(key=lambda r: (0 if "Dutch" in (r.get("source") or "") or "Nederlands" in (r.get("source") or "") else 1,
                              0 if r.get("preferred") else 1))
    return names[0]["vernacularName"].strip()


def seen():
    s, w, n, e = BBOX
    polygon = f"POLYGON(({w} {s},{e} {s},{e} {n},{w} {n},{w} {s}))"
    taxa = {}
    for group, (name, rank, _) in GROUPS.items():
        m = get_json(f"{GBIF}/species/match?" + urllib.parse.urlencode({"name": name, "rank": rank}))
        if m.get("matchType") != "EXACT" or m.get("canonicalName") != name:
            raise RuntimeError(f"groep {name} niet gevonden bij GBIF: {m}")
        taxa[group] = m["usageKey"]
    base = {"geometry": polygon, "year": YEARS, "occurrenceStatus": "PRESENT", "basisOfRecord": "HUMAN_OBSERVATION", "limit": 0}
    names = {}
    months = {}
    licenses = {}
    for month in range(1, 13):
        months[str(month)] = {}
        for group, (_, _, top) in GROUPS.items():
            q = dict(base, month=month, taxonKey=taxa[group], facet="speciesKey", facetLimit=top * 3)
            data = get_json(f"{GBIF}/occurrence/search?" + urllib.parse.urlencode(q))
            rows = []
            for c in data["facets"][0]["counts"]:
                if c["count"] < MIN_RECORDS or len(rows) >= top:
                    break
                key = c["name"]
                if key not in names:
                    sp = get_json(f"{GBIF}/species/{key}")
                    names[key] = {"nl": dutch_name(key), "sci": sp.get("canonicalName") or sp.get("scientificName")}
                if names[key]["nl"]:
                    rows.append({"key": int(key), "name": names[key]["nl"], "sci": names[key]["sci"], "n": c["count"]})
            months[str(month)][group] = rows
            print(f"maand {month} {group}: {', '.join(r['name'] for r in rows)}")
        q = dict(base, month=month, facet="license", facetLimit=10)
        for c in get_json(f"{GBIF}/occurrence/search?" + urllib.parse.urlencode(q))["facets"][0]["counts"]:
            licenses[c["name"]] = licenses.get(c["name"], 0) + c["count"]
    return {"fetched": time.strftime("%Y-%m-%d"), "bbox": BBOX, "years": YEARS, "licenses": licenses, "months": months}


# Het natuurboekje: per groep de meest gemelde soorten over het hele jaar, naast de lijsten per maand
BOOK_TOP = {"vogels": 70, "planten": 70, "vlinders": 30, "libellen": 20, "zoogdieren": 12}


def year_list():
    s, w, n, e = BBOX
    polygon = f"POLYGON(({w} {s},{e} {s},{e} {n},{w} {n},{w} {s}))"
    out = {}
    for group, (name, rank, _) in GROUPS.items():
        m = get_json(f"{GBIF}/species/match?" + urllib.parse.urlencode({"name": name, "rank": rank}))
        if m.get("matchType") != "EXACT" or m.get("canonicalName") != name:
            raise RuntimeError(f"groep {name} niet gevonden bij GBIF: {m}")
        q = {"geometry": polygon, "year": YEARS, "occurrenceStatus": "PRESENT", "basisOfRecord": "HUMAN_OBSERVATION", "limit": 0,
             "taxonKey": m["usageKey"], "facet": "speciesKey", "facetLimit": BOOK_TOP[group] * 2}
        rows = []
        for c in get_json(f"{GBIF}/occurrence/search?" + urllib.parse.urlencode(q))["facets"][0]["counts"]:
            if c["count"] < MIN_RECORDS or len(rows) >= BOOK_TOP[group]:
                break
            sp = get_json(f"{GBIF}/species/{c['name']}")
            nl = dutch_name(c["name"])
            if nl and sp.get("rank") == "SPECIES":
                rows.append({"key": int(c["name"]), "name": nl, "sci": sp.get("canonicalName") or sp.get("scientificName"), "n": c["count"]})
        out[group] = rows
        print(f"{group}: {len(rows)} soorten")
    return {"fetched": time.strftime("%Y-%m-%d"), "bbox": BBOX, "years": YEARS, "groups": out}


def main():
    force = "--force" in sys.argv
    CACHE.mkdir(exist_ok=True)
    jobs = {"trees": lambda: wfs("monumentale_bomen"), "orchards": lambda: wfs("hoogstamboomgaarden"), "seen": seen, "yearlist": year_list}
    for name, job in jobs.items():
        path = CACHE / f"{name}.json"
        if path.exists() and not force:
            print(f"{name}: uit cache")
            continue
        print(f"{name}: ophalen…")
        data = job()
        path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        print(f"{name}: klaar")


if __name__ == "__main__":
    main()
