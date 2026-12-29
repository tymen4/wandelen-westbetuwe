"""Geeft POI's een korte tekst uit een open bron: Wikipedia NL of het rijksmonumentenregister.

Niets wordt verzonnen of herschreven: de tekst bestaat uit hele zinnen uit de bron, met een link naar die bron.
Een POI zonder bron krijgt geen tekst.
"""
import json
import math
import re
import urllib.parse
from pathlib import Path

CACHE = Path(__file__).parent / "cache"
DATA = Path(__file__).parent.parent / "data"

MAX_CHARS = 330
SIGHTS = {"kerk", "molen", "fort", "kasteel", "uitzicht", "vogelhut", "veer"}
# Woorden die niets zeggen over welke kerk of molen het is
GENERIC = {"de", "het", "een", "van", "bij", "in", "te", "op", "aan", "en", "kerk", "hervormde", "nederlands", "nederlandse",
           "gereformeerde", "rooms", "katholieke", "protestantse", "molen", "korenmolen", "fort", "kasteel", "huis",
           "rijksmonument", "sint", "st", "toren", "werk", "batterij", "nh", "rk", "pkn", "gemeente", "dorpskerk"}
# Een monumentomschrijving hoort alleen bij een bezienswaardigheid als ze over hetzelfde soort ding gaat
KIND_WORDS = {
    "kerk": ("kerk", "toren", "kapel", "synagoge"),
    "molen": ("molen",),
    "fort": ("fort", "batterij", "kazemat", "verdedigingswerk", "linie", "werk aan", "werk op", "inundatie", "sluis"),
    "kasteel": ("kasteel", "slot", "burcht", "huis", "poort", "toren", "ruïne", "landgoed"),
}
ABBREVIATIONS = ("ca", "o.a", "st", "nr", "ds", "bijv", "jhr", "mr", "dr", "ir", "v.chr", "n.chr", "resp", "blz", "evt", "c.q", "d.w.z", "enz", "ong", "circa", "no")
INTEREST = ("oudste", "enige", "grootste", "kleinste", "hoogste", "brand", "verwoest", "oorlog", "overstrom", "dijkdoorbraak",
            "legende", "vernoemd", "genoemd naar", "herbouwd", "gesloopt", "gerestaureerd", "restauratie", "bijzonder",
            "bekend", "oorspronkelijk", "gebouwd", "gesticht", "ontworpen", "waterlinie", "kloppen", "orgel", "luidklok")


def meters(a, b):
    k = math.cos(math.radians((a[0] + b[0]) / 2))
    return math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * k)


def split_sentences(text):
    """Knipt lopende tekst in zinnen, zonder te knippen na een afkorting of een voorletter."""
    parts = re.split(r"(?<=[.!?])\s+(?=[A-ZÀ-Ý0-9'\"‘“])", " ".join(text.split()))
    out = []
    for part in parts:
        if out:
            last_word = out[-1].rsplit(" ", 1)[-1].rstrip(".").lower()
            if last_word in ABBREVIATIONS or re.fullmatch(r"(?:[a-z]\.)*[a-z]", last_word) or re.fullmatch(r"\d{1,2}", last_word):
                out[-1] += " " + part
                continue
        out.append(part)
    return out


def interest(sentence):
    """Hoe aardig een zin is om onderweg te lezen. Hoger is beter."""
    score = 0
    if re.search(r"\b1[0-9]{3}\b|\b20[0-2][0-9]\b", sentence):
        score += 3
    if "eeuw" in sentence:
        score += 2
    low = sentence.lower()
    score += 2 * sum(1 for w in INTEREST if w in low)
    if len(sentence) > 220 or len(sentence) < 26:
        score -= 4
    if re.search(r"Zie ook|Externe link|Lijst van|Afbeeldingen|\bISBN\b|^Categorie", sentence):
        score -= 10
    return score


# Een zin die naar de vorige verwijst ("Deze werd in 1415...") klopt niet meer als hij los staat
LEANS_ON_PREVIOUS = re.compile(
    r"^(Het (is|was|werd|heeft|had|kreeg|staat|stond|ligt|lag)\b|Deze\b|Dit\b|Die\b|Dat\b|Hij\b|Zij\b|Ze\b|Hier\w*\b|Daar\w*\b|Ook\b|Later\b"
    r"|Tevens\b|Zo\b|Toen\b|Nadat\b|Vervolgens\b|Daarna\b|Eerder\b|Beide\b|Er\b|Men\b|Verder\b|Bovendien\b|Echter\b|Maar\b|En\b)"
    r"|\b(deze|die|dit|laatste|eerstgenoemde)\s*(,|\.|en\b|kwam\b|werd\b|was\b|is\b)|\bechter\b")


def stands_alone(sentence):
    return not LEANS_ON_PREVIOUS.search(sentence)


def about_kind(text, label, cat):
    """Gaat de openingszin van het artikel over hetzelfde soort ding als de POI? De naam zelf telt niet mee."""
    words = KIND_WORDS.get(cat)
    if not words:
        return True
    sentences = split_sentences((text or "").split("\n\n")[0])
    if not sentences:
        return False
    first = sentences[0].lower()
    for name in {label.lower(), re.sub(r"\s*\(.*?\)", "", label).lower()}:
        if name:
            first = first.replace(name, " ")
    return any(w in first for w in words)


def wikipedia_fact(text):
    """De openingszin van het artikel, plus de aardigste zin uit het begin als die erbij past."""
    lead = text.split("\n\n")[0] if text else ""
    body = text[:2500]
    sentences = [s for s in split_sentences(lead) if len(s) > 25]
    if not sentences:
        return ""
    first = sentences[0]
    if len(first) > MAX_CHARS:
        return ""
    # Per alinea knippen, zodat een tussenkopje ("Geschiedenis") niet aan een zin vastplakt
    rest = []
    for para in body.split("\n"):
        para = para.strip()
        if len(para) < 26 or para[-1] not in ".!?":
            continue
        rest += [s for s in split_sentences(para) if s != first and len(s) > 25 and stands_alone(s)]
    best = max(rest, key=interest, default=None)
    if best and interest(best) >= 3 and interest(best) > interest(first) - 2 and len(first) + len(best) + 1 <= MAX_CHARS:
        return f"{first} {best}"
    return first


def monument_fact(description, registered):
    """Het begin van de omschrijving uit het register, in hele zinnen, plus het jaar van inschrijving."""
    text = " ".join((description or "").split())
    if len(text) < 15:
        return ""
    # Het register begint vaak in hoofdletters: "BOERDERIJ, eerste helft ..."
    text = re.sub(r"^([A-ZÀ-Ý][A-ZÀ-Ý\- ]{2,})(?=[,.: ])", lambda m: m.group(1).capitalize(), text)
    out = ""
    for s in split_sentences(text):
        if len(out) + len(s) + 1 > 250:
            break
        out = f"{out} {s}".strip()
    if not out:
        cut = text[:240].rsplit(" ", 1)[0].rstrip(",;:")
        out = cut + "…"
    year = re.search(r"\b(19|20)\d\d\b", registered or "")
    if year:
        out += f" Rijksmonument sinds {year.group(0)}."
    return out


def tokens(name):
    return {t for t in re.findall(r"[a-zà-ÿ]+", (name or "").lower()) if t not in GENERIC and len(t) > 2}


def monument_number(poi):
    for key in ("monument", "url"):
        m = re.search(r"/monumenten/(\d+)$", poi.get(key) or "")
        if m:
            return m.group(1)
    return None


def match_wikidata(poi, items, osm_tags=None):
    """Het Wikidata-item dat bij deze POI hoort, of None. Liever geen koppeling dan een verkeerde."""
    num = monument_number(poi)
    if num:
        for it in items:
            if num in it["rm"]:
                return it
    tags = osm_tags or {}
    if tags.get("wikidata"):
        for it in items:
            if it["qid"] == tags["wikidata"]:
                return it
    if tags.get("wikipedia", "").startswith("nl:"):
        title = tags["wikipedia"][3:].replace("_", " ")
        for it in items:
            if it["title"] == title:
                return it
    if poi["cat"] not in SIGHTS:
        return None
    pos = (poi["lat"], poi["lng"])
    mine = tokens(poi.get("name"))
    kind = KIND_WORDS.get(poi["cat"], ())
    best, best_d = None, 1e9
    for it in items:
        d = meters(pos, (it["lat"], it["lng"]))
        if d > 150 or d >= best_d:
            continue
        label = it["label"].lower()
        shared = mine & tokens(it["label"])
        same_kind = any(w in label for w in kind)
        # Altijd hetzelfde soort ding: dichtbij, of iets verder weg met dezelfde eigennaam.
        # Een soort zonder vaste woorden (uitzichtpunt, vogelhut) koppelt alleen op eigennaam.
        if (same_kind and (d <= 60 or shared)) or (not kind and shared and d <= 80):
            best, best_d = it, d
    return best


def load_inputs():
    items = json.loads((CACHE / "wikidata.json").read_text(encoding="utf-8")) if (CACHE / "wikidata.json").exists() else []
    texts = json.loads((CACHE / "wikitext.json").read_text(encoding="utf-8")) if (CACHE / "wikitext.json").exists() else {}
    osm = {}
    if (CACHE / "pois.json").exists():
        for el in json.loads((CACHE / "pois.json").read_text(encoding="utf-8"))["elements"]:
            osm[f"{el['type'][0]}{el['id']}"] = el.get("tags", {})
    return items, texts, osm


def monument_record(num):
    path = CACHE / "rm" / f"{num}.json"
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else None


def wanted_titles():
    """De Wikipedia-artikelen die bij een POI horen."""
    items, _, osm = load_inputs()
    pois = json.loads((DATA / "pois.json").read_text(encoding="utf-8"))["pois"]
    titles = []
    for p in pois:
        it = match_wikidata(p, items, osm.get(p["id"]))
        if it and it["title"] not in titles:
            titles.append(it["title"])
    return titles


def add_facts(pois, items, texts, osm, record=monument_record):
    """Vult fact, factBy en factUrl in waar een bron is. Haalt een monumentlink weg die bij iets anders hoort."""
    stats = {"wikipedia": 0, "rce": 0, "link_weg": 0}
    for p in pois:
        for key in ("fact", "factBy", "factUrl"):
            p.pop(key, None)
        num = monument_number(p)
        rec = record(num) if num else None
        if p["cat"] in KIND_WORDS and p.get("monument") and rec:
            low = rec["omschrijving"].lower()
            if not any(w in low for w in KIND_WORDS[p["cat"]]):
                # Het dichtstbijzijnde monument is iets anders (de pastorie naast de kerk): geen link, geen tekst
                del p["monument"]
                stats["link_weg"] += 1
                num, rec = None, None
        it = match_wikidata(p, items, osm.get(p["id"]))
        if it and not about_kind(texts.get(it["title"], ""), it["title"], p["cat"]):
            it = None      # het artikel gaat over iets anders op dezelfde plek
        fact = wikipedia_fact(texts.get(it["title"], "")) if it else ""
        if fact:
            p["fact"], p["factBy"] = fact, "wikipedia"
            p["factUrl"] = "https://nl.wikipedia.org/wiki/" + urllib.parse.quote(it["title"].replace(" ", "_"))
            stats["wikipedia"] += 1
            continue
        fact = monument_fact(rec["omschrijving"], rec["inschrijving"]) if rec else ""
        if fact:
            p["fact"], p["factBy"] = fact, "rce"
            p["factUrl"] = f"https://monumentenregister.cultureelerfgoed.nl/monumenten/{num}"
            stats["rce"] += 1
    return stats


if __name__ == "__main__":
    path = DATA / "pois.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    items, texts, osm = load_inputs()
    stats = add_facts(data["pois"], items, texts, osm)
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(stats, f"{path.stat().st_size // 1024} kB")
