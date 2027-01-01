import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))

from nature import build_orchards, build_seen, build_species, build_trees, clean_name, orchard_fact, tree_fact  # noqa: E402

RING = [(51.0, 5.0), (51.0, 6.0), (52.0, 6.0), (52.0, 5.0), (51.0, 5.0)]


def tree(nr, lat, lng, species="Bruine beuk", planted="1810-1820", latin="Fagus sylvatica", url="https://example.org/b"):
    return {"geometry": {"type": "Point", "coordinates": [lng, lat]},
            "properties": {"boomnr": nr, "boomsoort": species, "wet_naam": latin, "plantjaar": planted, "boom_url": url}}


def test_tree_fact_says_only_what_the_register_says():
    assert tree_fact("Bruine beuk", "Fagus sylvatica", "1810-1820", 1) == (
        "Bruine beuk (Fagus sylvatica), geplant tussen 1810 en 1820. Opgenomen in het Landelijk Register van Monumentale Bomen.")
    assert tree_fact("Taxus", "", "Leeftijd onbekend", 1) == "Taxus. Opgenomen in het Landelijk Register van Monumentale Bomen."
    assert tree_fact("Es", "", "1900", 1).startswith("Es, geplant in 1900.")
    assert "Hier staan 6 monumentale bomen van deze soort bij elkaar." in tree_fact("Es", "", "", 6)


def test_trees_same_species_close_together_become_one_point():
    data = {"features": [tree(2, 51.5, 5.5), tree(1, 51.5001, 5.5001), tree(3, 51.5002, 5.5002, planted="1900-1910"),
                         tree(4, 51.5001, 5.5, species="Taxus"), tree(5, 51.6, 5.6)]}
    pois = build_trees(data, RING, 0)
    assert [p["id"] for p in pois] == ["boom1", "boom4", "boom5"]
    group = pois[0]
    assert group["cat"] == "boom" and group["name"] == "Monumentale boom: bruine beuk" and group["species"] == "bruine beuk"
    assert "Hier staan 3 monumentale bomen" in group["fact"]
    assert "geplant" not in group["fact"]          # verschillende plantjaren: geen jaartal noemen
    assert "geplant tussen 1810 en 1820" in pois[2]["fact"]
    assert group["factBy"] == "bomen" and group["factUrl"] == "https://example.org/b"


def test_trees_outside_area_or_incomplete_are_dropped():
    data = {"features": [tree(1, 53.5, 5.5), tree(2, 51.5, 5.5, species=""), tree(3, 51.5, 5.5, url="javascript:alert(1)"),
                         {"geometry": {"type": "Polygon", "coordinates": []}, "properties": {"boomnr": 9, "boomsoort": "Es"}},
                         {"geometry": None, "properties": None}]}
    pois = build_trees(data, RING, 0)
    assert [p["id"] for p in pois] == ["boom3"]
    assert "factUrl" not in pois[0]


def test_orchard_fact():
    assert orchard_fact("80", "Appel, Peer, Pruim") == "Hoogstamboomgaard met 80 bomen. Fruit: appel, peer, pruim."
    assert orchard_fact("˃ 100", "Appel") == "Hoogstamboomgaard met meer dan 100 bomen. Fruit: appel."
    assert orchard_fact(">100", None) == "Hoogstamboomgaard met meer dan 100 bomen."
    assert orchard_fact(None, None) == "Hoogstamboomgaard."
    assert orchard_fact("veel", "") == "Hoogstamboomgaard."


def test_orchards():
    def orchard(nr, lat, lng, naam=None):
        return {"geometry": {"type": "Point", "coordinates": [lng, lat]},
                "properties": {"nr": nr, "naam": naam, "aantal": "50", "type": "Kers"}}
    pois = build_orchards({"features": [orchard(7, 51.5, 5.5, "De Toeren"), orchard(3, 51.6, 5.6), orchard(9, 53.0, 5.5)]}, RING, 0)
    assert [(p["id"], p["name"]) for p in pois] == [("gaard3", "Hoogstamboomgaard"), ("gaard7", "Boomgaard De Toeren")]
    assert pois[0]["cat"] == "boomgaard" and pois[0]["factBy"] == "landschap" and "factUrl" not in pois[0]


def test_seen_names_only_no_duplicates_all_months():
    raw = {"months": {"5": {"vogels": [{"name": "Blauwe Reiger"}, {"name": "blauwe reiger"}, {"name": "Koekoek"}, {"name": ""},
                                       {"name": "x" * 60}], "libellen": []}}}
    seen = build_seen(raw)
    assert sorted(seen) == sorted(str(m) for m in range(1, 13))
    assert seen["5"] == {"vogels": ["Blauwe reiger", "Koekoek"]}
    assert seen["1"] == {}
    assert clean_name("  Jakobskruiskruid  en Duinkruiskruid ") == "Jakobskruiskruid"
    assert clean_name("  GROTE  zilverreiger ") == "Grote zilverreiger"


def test_species_book():
    seen = {"months": {"5": {"vogels": [{"key": 1, "name": "Koekoek"}, {"key": 2, "name": "Blauwe Reiger"}]},
                       "6": {"vogels": [{"key": 1, "name": "Koekoek"}], "planten": [{"key": 3, "name": "Riet"}]}}}
    cache = {
        "1": {"name": "Koekoek", "sci": "Cuculus canorus", "group": "vogels", "text": "De koekoek is een vogel die zijn eieren in het nest van een andere vogel legt. De wetenschappelijke naam werd in 1758 gepubliceerd door Linnaeus.",
              "url": "https://nl.wikipedia.org/wiki/Koekoek", "photo": {"by": "Jan", "license": "CC BY", "page": "https://www.inaturalist.org/photos/9"}},
        "2": {"name": "Blauwe Reiger", "sci": "Ardea cinerea", "group": "vogels", "text": "Tekst", "url": "javascript:alert(1)",
              "photo": {"by": "x", "license": "CC BY", "page": "https://example.org/9"}},
        "3": {"name": "Riet", "sci": "Phragmites australis", "group": "planten",
              "photo": {"by": "Piet", "license": "CC BY-NC", "page": "https://www.inaturalist.org/photos/7"}},
        "4": {"name": "Niet in de lijst", "sci": "x", "group": "vogels"},
        "5": {"name": "Snoek", "sci": "Esox lucius", "group": "vissen"},
    }
    book = build_species(cache, seen, lambda key: key != "3")
    assert [sp["name"] for sp in book] == ["Blauwe reiger", "Koekoek", "Riet"]
    koekoek = book[1]
    assert koekoek["months"] == [5, 6] and koekoek["textUrl"].endswith("/Koekoek") and koekoek["photo"]["by"] == "Jan"
    assert koekoek["text"].endswith("vogel legt.")             # de droge zin is weg
    assert "text" not in book[0] and "photo" not in book[0]      # geen gewone bronlink: tekst en foto vallen weg
    assert "photo" not in book[2] and book[2]["months"] == [6]   # foto ontbreekt op schijf
    # Een soort uit de jaarlijst komt erbij, zonder maanden
    more = build_species(cache, seen, lambda key: True, {"groups": {"vogels": [{"key": 4, "name": "Niet in de lijst"}]}})
    assert [sp["months"] for sp in more if sp["id"] == "4"] == [[]]
