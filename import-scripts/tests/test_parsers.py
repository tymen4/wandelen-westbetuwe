import sys
import os
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from parsers import parse_index_page, slugify

FIXTURE_DIR = Path(__file__).parent / "fixtures"


def test_parse_index_page_returns_routes():
    html = (FIXTURE_DIR / "index.html").read_text(encoding="utf-8")
    routes = parse_index_page(html)

    assert len(routes) >= 30, f"expected ~60 routes, got {len(routes)}"

    # Each route is a dict with at least these keys
    for r in routes:
        assert "name" in r
        assert "station" in r
        assert "url" in r
        assert r["url"].startswith("https://www.wandelen-met-martin.nl/")


def test_parse_index_page_contains_known_route():
    html = (FIXTURE_DIR / "index.html").read_text(encoding="utf-8")
    routes = parse_index_page(html)
    stations = [r["station"].lower() for r in routes]
    # Abcoude is one of the routes we already verified during design
    assert any("abcoude" in s for s in stations)


def test_slugify():
    assert slugify("Groene Wissel Abcoude") == "groene-wissel-abcoude"
    assert slugify("Den Haag Centraal") == "den-haag-centraal"
    assert slugify("'s-Hertogenbosch") == "s-hertogenbosch"


from parsers import parse_detail_page


def test_parse_detail_page_extracts_metadata():
    html = (FIXTURE_DIR / "detail.html").read_text(encoding="utf-8")
    meta = parse_detail_page(html)

    assert meta["length_km"] is not None
    assert 5 < meta["length_km"] < 30, f"unexpected length {meta['length_km']}"
    assert meta["description"] and len(meta["description"]) > 50
    # Difficulty is "X out of 6 stars" — we expect a float between 0 and 6
    if meta["difficulty"] is not None:
        assert 0 <= meta["difficulty"] <= 6
