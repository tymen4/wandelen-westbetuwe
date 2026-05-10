"""HTML parsers for Groene Wissels pages."""
from __future__ import annotations

import re
from typing import TypedDict

from bs4 import BeautifulSoup


class IndexRoute(TypedDict):
    name: str
    station: str
    province: str
    url: str


def slugify(s: str) -> str:
    s = s.lower().strip()
    s = re.sub(r"[^a-z0-9]+", "-", s)
    return s.strip("-")


def parse_index_page(html: str) -> list[IndexRoute]:
    """Parse the Groene Wissels index page into a list of route stubs.

    The index page contains a table with one row per route. Each row links to
    the route's detail page and shows the start station and province.
    """
    soup = BeautifulSoup(html, "html.parser")
    routes: list[IndexRoute] = []

    for a in soup.select("table a[href]"):
        href = a.get("href", "")
        # Normalise protocol-relative URLs (//www.wandelen-met-martin.nl/…)
        if href.startswith("//www.wandelen-met-martin.nl/"):
            href = "https:" + href
        if not href.startswith("https://www.wandelen-met-martin.nl/"):
            continue
        if "/losse-wandelingen" in href or "/wp-" in href:
            continue
        station = a.get_text(strip=True)
        if not station or len(station) < 2:
            continue

        # Province lives in the same row, in another <td>
        row = a.find_parent("tr")
        province = ""
        if row:
            tds = row.find_all("td")
            for td in tds:
                txt = td.get_text(strip=True)
                if re.fullmatch(r"[A-Z]{2}", txt):
                    province = txt
                    break

        routes.append({
            "name": f"Groene Wissel {station}",
            "station": station,
            "province": province,
            "url": href,
        })

    return routes


class DetailMeta(TypedDict):
    length_km: float | None
    description: str
    difficulty: float | None


_LENGTH_RE = re.compile(r"(\d+(?:[.,]\d+)?)\s*kilometer", re.IGNORECASE)
_STARS_RE = re.compile(r"(\d+(?:\.\d+)?)\s*out\s*of\s*6\s*stars", re.IGNORECASE)


def parse_detail_page(html: str) -> DetailMeta:
    """Extract length, description, and difficulty from a Groene Wissel detail page."""
    soup = BeautifulSoup(html, "html.parser")
    text = soup.get_text(" ", strip=True)

    length_km: float | None = None
    m = _LENGTH_RE.search(text)
    if m:
        length_km = float(m.group(1).replace(",", "."))

    # Description: the first <p> with substantive text inside the main content
    description = ""
    for p in soup.find_all("p"):
        t = p.get_text(strip=True)
        if len(t) > 80:
            description = t
            break

    difficulty: float | None = None
    m = _STARS_RE.search(text)
    if m:
        difficulty = float(m.group(1))

    return {
        "length_km": length_km,
        "description": description,
        "difficulty": difficulty,
    }
