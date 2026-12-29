"""Haalt de ruwe brondata op en bewaart die in build-data/cache/ (niet in git).

Bronnen:
- OpenStreetMap via Overpass (ODbL): wandelroutes, POI's, gemeentegrens
- RCE rijksmonumenten via WFS (CC BY 4.0)

Gebruik: python fetch.py [--force]
"""
import json
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

CACHE = Path(__file__).parent / "cache"
# Gemeente West Betuwe plus ruime marge (zuid, west, noord, oost)
BBOX = (51.74, 4.90, 51.99, 5.46)
MUNICIPALITY_REL = 9172185
OVERPASS = [
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass-api.de/api/interpreter",
]
UA = "wandel-app-build/1.0"
B = ",".join(str(v) for v in BBOX)

QUERIES = {
    "boundary": f"[out:json][timeout:120];rel({MUNICIPALITY_REL});out geom;",
    "routes": f"""[out:json][timeout:300];
rel[type=route][route~"^(hiking|foot|walking)$"]({B})->.all;
rel.all[network=lwn]->.direct;
// Rondjes bestaan uit knooppunt-trajecten: die vind je alleen via hun onderdelen
rel(br.all)[type=route][network=lwn]->.parents;
(.direct; .parents;)->.r;
.r out body;
.r >>;
out body qt;""",
    "places": f"""[out:json][timeout:120];
node[place~"^(city|town|village|hamlet)$"]({B});
out body;""",
    "pois": f"""[out:json][timeout:300];
(
  nwr[amenity~"^(bench|cafe|restaurant|pub|toilets|drinking_water|place_of_worship)$"]({B});
  nwr[tourism~"^(picnic_site|viewpoint)$"]({B});
  nwr[leisure~"^(picnic_table|bird_hide)$"]({B});
  nwr[shop=farm]({B});
  nwr[man_made=windmill]({B});
  nwr[historic~"^(castle|fort)$"]({B});
  way[route=ferry]({B});
);
out tags center;""",
}


def overpass(query):
    body = urllib.parse.urlencode({"data": query}).encode()
    last = None
    for attempt in range(4):
        for url in OVERPASS:
            try:
                req = urllib.request.Request(url, data=body, headers={"User-Agent": UA})
                with urllib.request.urlopen(req, timeout=320) as res:
                    data = json.loads(res.read())
                if "elements" in data:
                    return data
            except Exception as exc:  # volgende server proberen
                last = exc
                print(f"  {url}: {exc}", file=sys.stderr)
        time.sleep(30)
    raise RuntimeError(f"Overpass niet bereikbaar: {last}")


def rce_monuments():
    s, w, n, e = BBOX
    params = {
        "service": "WFS", "version": "2.0.0", "request": "GetFeature",
        "typeNames": "rijksmonumentpunten", "outputFormat": "application/json",
        "srsName": "EPSG:4326", "count": "20000",
        "bbox": f"{w},{s},{e},{n},EPSG:4326",
    }
    url = "https://data.geo.cultureelerfgoed.nl/openbaar/wfs?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=180) as res:
        return json.loads(res.read())


def get_json(url, tries=4):
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=60) as res:
                return json.loads(res.read())
        except Exception as exc:
            print(f"  {exc}", file=sys.stderr)
            time.sleep(15 * (attempt + 1))
    raise RuntimeError("niet bereikbaar: " + url[:80])


def wiki_texts():
    """Inleiding van het Nederlandse Wikipedia-artikel per POI met een wikipedia- of wikidata-tag."""
    from pois import wiki_keys
    keys = wiki_keys(json.loads((CACHE / "pois.json").read_text(encoding="utf-8")))
    title_of = {}
    qids = [k for k in keys if k.startswith("Q")]
    for k in keys:
        if k.startswith("nl:"):
            title_of[k] = k[3:]
    for i in range(0, len(qids), 50):
        url = "https://www.wikidata.org/w/api.php?" + urllib.parse.urlencode({
            "action": "wbgetentities", "format": "json", "ids": "|".join(qids[i:i + 50]),
            "props": "sitelinks", "sitefilter": "nlwiki"})
        for qid, ent in get_json(url).get("entities", {}).items():
            link = ent.get("sitelinks", {}).get("nlwiki")
            if link:
                title_of[qid] = link["title"]
        time.sleep(2)
    out = {}
    titles = sorted(set(title_of.values()))
    texts = {}
    for i in range(0, len(titles), 20):
        url = "https://nl.wikipedia.org/w/api.php?" + urllib.parse.urlencode({
            "action": "query", "format": "json", "prop": "extracts", "exintro": 1,
            "explaintext": 1, "redirects": 1, "exlimit": 20, "titles": "|".join(titles[i:i + 20])})
        data = get_json(url)["query"]
        alias = {r["from"]: r["to"] for r in data.get("redirects", []) + data.get("normalized", [])}
        pages = {p["title"]: p.get("extract", "") for p in data.get("pages", {}).values()}
        for t in titles[i:i + 20]:
            final = alias.get(t, t)
            final = alias.get(final, final)
            if pages.get(final):
                texts[t] = (final, pages[final])
        time.sleep(2)
    for key, title in title_of.items():
        if title in texts:
            final, text = texts[title]
            text = text.strip().split("\n")[0]
            if len(text) > 600:
                text = text[:600].rsplit(". ", 1)[0] + "."
            out[key] = {"text": text,
                        "url": "https://nl.wikipedia.org/wiki/" + urllib.parse.quote(final.replace(" ", "_"))}
    return out


def main():
    force = "--force" in sys.argv
    CACHE.mkdir(exist_ok=True)
    jobs = {name: (lambda q=q: overpass(q)) for name, q in QUERIES.items()}
    jobs["rce"] = rce_monuments
    for name, job in jobs.items():
        path = CACHE / f"{name}.json"
        if path.exists() and not force:
            print(f"{name}: uit cache")
            continue
        print(f"{name}: ophalen…")
        data = job()
        path.write_text(json.dumps(data), encoding="utf-8")
        n = len(data.get("elements", data.get("features", [])))
        print(f"{name}: {n} elementen")
    # Teksten zijn een aanvulling: lukt het niet, dan bouwt build.py zonder
    path = CACHE / "wiki.json"
    if not path.exists() or force:
        try:
            print("wiki: ophalen…")
            data = wiki_texts()
            path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
            print(f"wiki: {len(data)} teksten")
        except Exception as exc:
            print(f"wiki: overgeslagen ({exc})")


if __name__ == "__main__":
    main()
