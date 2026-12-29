"""Haalt de bronnen voor de feitjes bij POI's op en bewaart die in cache/ (niet in git).

Bronnen:
- Rijksmonumentenregister (RCE, CC0 volgens cultureelerfgoed.nl/copyright): omschrijving per monument
- Wikidata (CC0): welke plekken in het gebied een Nederlands Wikipedia-artikel hebben
- Wikipedia NL (CC BY-SA 4.0) via de kopie op Hugging Face (wikimedia/wikipedia, stand 1 november 2023)

Gebruik: python facts_fetch.py [rm] [wikidata] [wikipedia]   (zonder argument: alles)
"""
import html
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from fetch import BBOX, CACHE, UA

DATA = Path(__file__).parent.parent / "data"
RM_DIR = CACHE / "rm"


def get(url, headers=None, tries=4, timeout=60):
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, **(headers or {})})
            with urllib.request.urlopen(req, timeout=timeout) as res:
                return res.read().decode("utf-8", errors="replace")
        except Exception as exc:
            last = exc
            time.sleep(5 * (attempt + 1))
    raise RuntimeError(f"niet bereikbaar: {url[:80]} ({last})")


def parse_monument_page(page):
    """Haalt omschrijving en inschrijfdatum uit een pagina van het monumentenregister."""
    text = re.sub(r"<script.*?</script>|<style.*?</style>", "", page, flags=re.S)
    text = html.unescape(re.sub(r"<[^>]+>", "\n", text))
    lines = [ln.strip() for ln in text.split("\n") if ln.strip()]
    out = {"omschrijving": "", "inschrijving": ""}
    for i, ln in enumerate(lines):
        if ln == "Inschrijving register" and i + 1 < len(lines):
            out["inschrijving"] = lines[i + 1]
        if ln == "Omschrijving":
            body = []
            for nxt in lines[i + 1:]:
                if nxt in ("Overige gegevens", "Oorspronkelijke functies", "Registergegevens"):
                    break
                body.append(nxt)
            out["omschrijving"] = " ".join(body)
    return out


def monument_numbers():
    pois = json.loads((DATA / "pois.json").read_text(encoding="utf-8"))["pois"]
    nums = set()
    for p in pois:
        for key in ("monument", "url"):
            m = re.search(r"/monumenten/(\d+)$", p.get(key) or "")
            if m:
                nums.add(m.group(1))
    return sorted(nums, key=int)


def fetch_monuments():
    RM_DIR.mkdir(exist_ok=True)
    todo = [n for n in monument_numbers() if not (RM_DIR / f"{n}.json").exists()]
    print(f"monumenten: {len(todo)} op te halen")

    def one(n):
        try:
            page = get(f"https://monumentenregister.cultureelerfgoed.nl/monumenten/{n}", {"User-Agent": "Mozilla/5.0 (wandel-app-build)"})
            (RM_DIR / f"{n}.json").write_text(json.dumps(parse_monument_page(page), ensure_ascii=False), encoding="utf-8")
            return True
        except Exception as exc:
            print(f"  {n}: {exc}", file=sys.stderr)
            return False

    with ThreadPoolExecutor(3) as pool:
        ok = sum(pool.map(one, todo))
    print(f"monumenten: {ok} opgehaald, {len(todo) - ok} mislukt")


def fetch_wikidata():
    s, w, n, e = BBOX
    query = f"""SELECT ?item ?itemLabel ?coord ?article ?rm ?inception WHERE {{
  SERVICE wikibase:box {{ ?item wdt:P625 ?coord .
    bd:serviceParam wikibase:cornerSouthWest "Point({w} {s})"^^geo:wktLiteral .
    bd:serviceParam wikibase:cornerNorthEast "Point({e} {n})"^^geo:wktLiteral . }}
  ?article schema:about ?item ; schema:isPartOf <https://nl.wikipedia.org/> .
  OPTIONAL {{ ?item wdt:P359 ?rm . }}
  OPTIONAL {{ ?item wdt:P571 ?inception . }}
  SERVICE wikibase:label {{ bd:serviceParam wikibase:language "nl". }} }}"""
    raw = get("https://query.wikidata.org/sparql?" + urllib.parse.urlencode({"query": query}),
              {"Accept": "application/sparql-results+json"}, timeout=180)
    items = {}
    for b in json.loads(raw)["results"]["bindings"]:
        qid = b["item"]["value"].rsplit("/", 1)[1]
        lng, lat = map(float, re.match(r"Point\(([-\d.]+) ([-\d.]+)\)", b["coord"]["value"]).groups())
        it = items.setdefault(qid, {"qid": qid, "label": b.get("itemLabel", {}).get("value", ""), "lat": lat, "lng": lng,
                                    "title": urllib.parse.unquote(b["article"]["value"].rsplit("/wiki/", 1)[1]).replace("_", " "),
                                    "rm": []})
        if "rm" in b and b["rm"]["value"] not in it["rm"]:
            it["rm"].append(b["rm"]["value"])
    (CACHE / "wikidata.json").write_text(json.dumps(list(items.values()), ensure_ascii=False), encoding="utf-8")
    print(f"wikidata: {len(items)} plekken met een Nederlands artikel")


def fetch_wikipedia(titles):
    """Tekst van de artikelen, uit de kopie van Wikipedia op Hugging Face."""
    path = CACHE / "wikitext.json"
    texts = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    todo = [t for t in titles if t not in texts]
    print(f"wikipedia: {len(todo)} artikelen op te halen")
    def one(title):
        where = '"title"=\'' + title.replace("'", "''") + "'"
        url = "https://datasets-server.huggingface.co/filter?" + urllib.parse.urlencode({
            "dataset": "wikimedia/wikipedia", "config": "20231101.nl", "split": "train", "where": where, "length": 1})
        try:
            rows = json.loads(get(url, timeout=90)).get("rows", [])
            return title, (rows[0]["row"]["text"][:6000] if rows else "")
        except Exception as exc:
            print(f"  {title}: {exc}", file=sys.stderr)
            return title, None

    with ThreadPoolExecutor(4) as pool:
        for i, (title, text) in enumerate(pool.map(one, todo)):
            if text is not None:
                texts[title] = text
            if i % 10 == 9:
                path.write_text(json.dumps(texts, ensure_ascii=False), encoding="utf-8")
    path.write_text(json.dumps(texts, ensure_ascii=False), encoding="utf-8")
    print(f"wikipedia: {sum(1 for t in texts.values() if t)} teksten, {sum(1 for t in texts.values() if not t)} niet gevonden")


if __name__ == "__main__":
    what = sys.argv[1:] or ["rm", "wikidata", "wikipedia"]
    if "rm" in what:
        fetch_monuments()
    if "wikidata" in what:
        fetch_wikidata()
    if "wikipedia" in what:
        from facts import wanted_titles
        fetch_wikipedia(wanted_titles())
