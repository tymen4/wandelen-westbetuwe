# build-data

Haalt de routes en POI's op en zet ze als JSON in `../data/`. De app leest alleen die bestanden.

```bash
cd build-data
python fetch.py          # brondata naar cache/ (niet in git); --force haalt alles opnieuw op
python facts_fetch.py    # bronnen voor de feitjes naar cache/: monumentenregister, Wikidata, Wikipedia
python nature_fetch.py   # monumentale bomen, boomgaarden en veel gemelde soorten per maand (GBIF) naar cache/
python species_fetch.py  # per soort een foto (iNaturalist) naar ../data/soorten/ en het begin van het Wikipedia-artikel naar cache/
python build.py          # schrijft ../data/routes.json, pois.json (met feitjes), places.json
python network_fetch.py  # alle begaanbare wegen en paden naar cache/
python network_build.py  # schrijft ../data/network.json, het padennetwerk voor de rondjesmaker
python -m pytest tests   # tests
```

Geen extra pakketten nodig, alleen Python 3 (en `pytest` voor de tests).

## Bronnen en licenties

| Bron | Wat | Licentie |
|---|---|---|
| OpenStreetMap via Overpass | wandelroutes (`network=lwn`), POI's, plaatsen, gemeentegrens | ODbL, "© OpenStreetMap-bijdragers" |
| Rijksdienst voor het Cultureel Erfgoed (WFS) | rijksmonumenten | CC BY 4.0 |
| Wikipedia (nl), kopie `wikimedia/wikipedia` op Hugging Face, stand 1 november 2023 | feitje bij een POI: de openingszin en één zin uit het begin van het artikel, letterlijk | CC BY-SA 4.0 |
| Wikidata | welke plek welk Wikipedia-artikel heeft | CC0 |
| Rijksmonumentenregister (monumentenregister.cultureelerfgoed.nl) | feitje bij een rijksmonument: het begin van de omschrijving, letterlijk | CC0 volgens cultureelerfgoed.nl/copyright; die pagina noemt het register niet apart |
| OpenStreetMap via Overpass | alle wegen en paden waar je mag lopen, voor het padennetwerk | ODbL |

## Selectie

- Routes: relaties `type=route`, `route=hiking|foot|walking`, `network=lwn`, in of binnen 5 km van de gemeente West Betuwe. De "Rondjes" van het wandelnetwerk bestaan uit knooppunt-trajecten en worden via hun onderdelen gevonden.
- Een route valt af als de onderdelen niet sluitend aan elkaar te rijgen zijn (gat groter dan 30 m) of als hij korter is dan 1 km. `build.py` drukt de afvallers af.
- Kerken doen alleen mee als ze monumentaal zijn. Losse rijksmonumenten zijn "stil": wel op de kaart, geen melding tijdens het wandelen.

## Feitjes

`facts.py` verzint of herschrijft niets. Een feitje bestaat uit hele zinnen uit de bron, met een link naar die bron. Een POI zonder bron (bankje, horeca, picknickplek) krijgt geen feitje. Een artikel wordt alleen gekoppeld als het over hetzelfde soort ding gaat als de POI; bij twijfel geen koppeling.

## Padennetwerk

`network_build.py` houdt wegen en paden over waar je te voet mag komen, knipt ze op kruispunten, splitst lange stukken (hooguit c. 180 m) en bewaart alleen het grootste aaneengesloten deel. Elk stuk krijgt een klasse: 0 onverhard pad, 1 verhard voet- of fietspad, 2 rustige weg, 3 drukkere weg. Veerponten doen niet mee.
