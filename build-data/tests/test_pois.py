import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent))

from pois import build_pois, categorize  # noqa: E402

RING = [(51.0, 5.0), (51.0, 6.0), (52.0, 6.0), (52.0, 5.0), (51.0, 5.0)]


def osm(*elements):
    return {"elements": list(elements)}


def node(i, lat, lng, **tags):
    return {"type": "node", "id": i, "lat": lat, "lon": lng, "tags": tags}


def rce(*points):
    return {"features": [
        {"geometry": {"coordinates": [lng, lat]},
         "properties": {"rijksmonument_nummer": n, "subcategorie": sub,
                        "rijksmonumenturl": f"https://example.org/{n}"}}
        for n, lat, lng, sub in points]}


def test_categorize_basics():
    assert categorize({"amenity": "bench"}) == "bank"
    assert categorize({"amenity": "cafe"}) == "eten"
    assert categorize({"man_made": "windmill"}) == "molen"
    assert categorize({"route": "ferry", "foot": "no"}) is None
    assert categorize({"amenity": "bench", "access": "private"}) is None
    assert categorize({"amenity": "school"}) is None


def test_church_without_heritage_is_dropped():
    pois = build_pois(osm(node(1, 51.5, 5.5, amenity="place_of_worship", name="Kerk")), rce(), RING, {}, 5000)
    assert pois == []


def test_church_merges_with_monument_within_30m():
    data = osm(node(1, 51.5, 5.5, amenity="place_of_worship", name="Dorpskerk"))
    pois = build_pois(data, rce((77, 51.5001, 5.5001, "Kerk (K)")), RING, {}, 5000)
    assert len(pois) == 1
    assert pois[0]["cat"] == "kerk"
    assert pois[0]["monument"] == "https://example.org/77"


def test_loose_monument_becomes_silent_poi():
    pois = build_pois(osm(), rce((5, 51.5, 5.5, "Boerderij (B)")), RING, {}, 5000)
    assert pois[0]["cat"] == "monument"
    assert pois[0]["name"] == "Rijksmonument: boerderij"


def test_poi_outside_area_is_dropped():
    pois = build_pois(osm(node(1, 53.0, 5.5, amenity="bench")), rce(), RING, {}, 5000)
    assert pois == []


def test_wikipedia_text_is_attached():
    data = osm(node(1, 51.5, 5.5, man_made="windmill", name="De Vlinder", wikipedia="nl:De Vlinder"))
    wiki = {"nl:De Vlinder": {"text": "Korenmolen uit 1913.", "url": "https://nl.wikipedia.org/wiki/De_Vlinder"}}
    pois = build_pois(data, rce(), RING, wiki, 5000)
    assert pois[0]["text"] == "Korenmolen uit 1913."
    assert pois[0]["textSource"].startswith("https://nl.wikipedia.org")


def test_only_web_urls_are_kept():
    data = osm(node(1, 51.5, 5.5, amenity="cafe", name="A", website="javascript:alert(1)"),
               node(2, 51.6, 5.5, amenity="cafe", name="B", website="https://example.org"))
    pois = build_pois(data, rce(), RING, {}, 5000)
    assert "url" not in pois[0]
    assert pois[1]["url"] == "https://example.org"
