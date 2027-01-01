"""Haalt per soort uit de lijst "vaak gezien" een foto en een stukje tekst op, voor het natuurboekje.

Foto: de foto die iNaturalist bij de soort toont, alleen met een Creative Commons-licentie die bewerken toestaat.
Tekst: het begin van het Nederlandse Wikipedia-artikel (kopie op Hugging Face, stand 1 november 2023), CC BY-SA 4.0.
Draai na nature_fetch.py. Schrijft cache/species.json en de foto's naar data/soorten/.
"""
import io
import json
import re
import sys
import threading
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image

from nature import lively

ROOT = Path(__file__).parent
CACHE = ROOT / "cache"
PHOTOS = ROOT.parent / "data" / "soorten"
UA = "wandel-app-build/1.0"
INAT = "https://api.inaturalist.org/v1"
HF = "https://datasets-server.huggingface.co/filter?"
# Licenties waarmee verkleinen en tonen met naamsvermelding mag. Geen "geen afgeleide werken", geen "alle rechten".
LICENSES = {"cc0": "CC0", "cc-by": "CC BY", "cc-by-sa": "CC BY-SA", "cc-by-nc": "CC BY-NC", "cc-by-nc-sa": "CC BY-NC-SA"}
PHOTO_PX = 640
TEXT_MIN, TEXT_MAX = 350, 900
# Foto's die met de hand gekozen zijn: de eerste foto bij de soort was een rups of larve, had geen bruikbare licentie,
# of de soort staat bij iNaturalist onder een andere wetenschappelijke naam.
OVERRIDES = json.loads((ROOT / "species_photos.json").read_text(encoding="utf-8"))
# Soorten waarvan het Wikipedia-artikel een andere titel heeft dan de naam in de lijst
TITLES = {"Dotterbloem": ["Gewone dotterbloem"], "Sigorei": ["Wilde cichorei"], "Glassnijder": ["Glassnijder (libel)", "Glassnijder (insect)"],
          "Grote stekelnoot": ["Stekelnoot", "Late stekelnoot"], "Bever": ["Europese bever", "Bever (dier)"],
          "Grote canadese gans": ["Canadese gans", "Grote Canadese gans"], "Ijsvogel": ["IJsvogel"], "Getande weegbree en grote weegbree": ["Grote weegbree"],
          "Gewone paardenbloem": ["Paardenbloem"], "Glanshaver": ["Frans raaigras", "Glanshaver (soort)"], "Peen": ["Wilde peen", "Peen (plant)"],
          "Kattendoorn + kruipend stalkruid": ["Kattendoorn", "Kruipend stalkruid"], "Gewone vos": ["Vos (dier)", "Vos"],
          "Brandnetelbladroller": ["Brandnetelmot", "Anthophila fabriciana"], "Jakobskruiskruid en duinkruiskruid": ["Jakobskruiskruid"]}
SUFFIXES = ["", " (plant)", " (vogel)", " (dier)", " (vlinder)", " (soort)", " (libel)", " (zoogdier)"]


def get(url, tries=5, binary=False):
    last = None
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=90) as res:
                data = res.read()
                return data if binary else json.loads(data)
        except Exception as exc:  # noqa: BLE001
            last = exc
            time.sleep(2 * (attempt + 1))
    raise RuntimeError(f"{url}: {last}")


def author(attribution):
    """De naam uit de naamsvermelding van iNaturalist: "(c) Naam, some rights reserved (CC BY)" wordt "Naam"."""
    m = re.match(r"^\(c\)\s*(.+?),\s*(some rights reserved|no rights reserved)", attribution or "")
    if m:
        return m.group(1).strip()[:80]
    m = re.match(r"^no rights reserved,\s*uploaded by\s*(.+)$", attribution or "")
    return m.group(1).strip()[:80] if m else ""


def find_photo(sci):
    if sci in OVERRIDES:
        return dict(OVERRIDES[sci])
    data = get(f"{INAT}/taxa?" + urllib.parse.urlencode({"q": sci, "per_page": 30}))
    hits = [r for r in data.get("results", []) if r.get("name") == sci]
    if not hits:
        return None
    full = get(f"{INAT}/taxa/{hits[0]['id']}")["results"][0]
    photos = [full.get("default_photo")] + [t.get("photo") for t in full.get("taxon_photos", [])]
    for p in photos:
        if not p or p.get("license_code") not in LICENSES or not p.get("medium_url"):
            continue
        who = author(p.get("attribution"))
        if not who and p["license_code"] != "cc0":
            continue
        return {"url": p["medium_url"].replace("/medium.", "/large."), "license": LICENSES[p["license_code"]], "by": who,
                "page": f"https://www.inaturalist.org/photos/{p['id']}"}
    return None


def save_photo(url, path):
    img = Image.open(io.BytesIO(get(url, binary=True))).convert("RGB")
    img.thumbnail((PHOTO_PX, PHOTO_PX))
    img.save(path, "JPEG", quality=72, optimize=True, progressive=True)


def intro(text):
    """Het begin van een artikel: hele alinea's tot ongeveer TEXT_MAX tekens, daarna op een zinseinde afgekapt."""
    out = ""
    for para in text.split("\n"):
        para = " ".join(para.split())
        if not para:
            continue
        if len(para) < 60 or not para.endswith((".", ")")):
            if out:
                break          # een kopje: de inleiding is voorbij
            continue
        para = lively(para)
        if not para:
            continue
        out = f"{out}\n\n{para}" if out else para
        if len(out) >= TEXT_MIN:
            break
    if len(out) > TEXT_MAX:
        cut = out[:TEXT_MAX]
        end = max(cut.rfind(". "), cut.rfind(".\n"))
        out = cut[:end + 1] if end > TEXT_MIN // 2 else ""
    return out.strip()


def find_text(name, sci):
    genus = sci.split()[0]
    for title in TITLES.get(name, []) + [name + suffix for suffix in SUFFIXES]:
        where = '"title"=\'' + title.replace("'", "''") + "'"
        q = urllib.parse.urlencode({"dataset": "wikimedia/wikipedia", "config": "20231101.nl", "split": "train", "where": where, "length": 1})
        rows = get(HF + q).get("rows", [])
        if not rows:
            continue
        text = rows[0]["row"]["text"]
        # Alleen een artikel dat over deze soort gaat: de wetenschappelijke naam moet in het begin staan
        if sci.lower() not in text[:1500].lower() and genus.lower() not in text[:600].lower():
            continue
        body = intro(text)
        # En de inleiding zelf moet de soort noemen: een doorverwijspagina valt zo af
        if body and (sci in body or genus in body):
            return {"text": body, "url": "https://nl.wikipedia.org/wiki/" + urllib.parse.quote(title.replace(" ", "_"))}
    return None


def main():
    seen = json.loads((CACHE / "seen.json").read_text(encoding="utf-8"))
    path = CACHE / "species.json"
    done = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    PHOTOS.mkdir(parents=True, exist_ok=True)
    species = {}
    for groups in seen["months"].values():
        for group, rows in groups.items():
            for r in rows:
                species.setdefault(str(r["key"]), {"name": r["name"], "sci": r["sci"], "group": group})
    extra = CACHE / "yearlist.json"
    if extra.exists():
        for group, rows in json.loads(extra.read_text(encoding="utf-8"))["groups"].items():
            for r in rows:
                species.setdefault(str(r["key"]), {"name": r["name"], "sci": r["sci"], "group": group})
    text_only = "--text" in sys.argv     # alleen de teksten opnieuw, de foto's blijven
    lock = threading.Lock()

    def one(item):
        i, (key, sp) = item
        if key in done and "--force" not in sys.argv and not text_only:
            return
        entry = dict(sp)
        try:
            photo = None if (text_only and key in done) else find_photo(sp["sci"])
            if text_only and key in done and "photo" in done[key]:
                entry["photo"] = done[key]["photo"]
            if photo:
                save_photo(photo["url"], PHOTOS / f"{key}.jpg")
                entry["photo"] = {k: photo[k] for k in ("license", "by", "page")}
            name = sp["name"][:1].upper() + sp["name"][1:].lower()
            text = find_text(name, sp["sci"])
            if text:
                entry.update(text)
        except Exception as exc:  # noqa: BLE001
            print(f"  {sp['name']}: {exc}", file=sys.stderr, flush=True)
            return
        with lock:
            done[key] = entry
            print(f"{i + 1}/{len(species)} {sp['name']}: foto {'ja' if 'photo' in entry else 'nee'}, tekst {'ja' if 'text' in entry else 'nee'}", flush=True)
            path.write_text(json.dumps(done, ensure_ascii=False), encoding="utf-8")

    with ThreadPoolExecutor(max_workers=6) as pool:
        list(pool.map(one, enumerate(sorted(species.items()))))
    print(f"{len(done)} soorten, {sum('photo' in e for e in done.values())} met foto, {sum('text' in e for e in done.values())} met tekst")


if __name__ == "__main__":
    main()
