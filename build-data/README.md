# build-data

Haalt de routes en POI's op en zet ze als JSON in `../data/`. De app leest alleen die bestanden.

```bash
cd build-data
python fetch.py          # brondata naar cache/ (niet in git); --force haalt alles opnieuw op
python build.py          # schrijft ../data/routes.json, pois.json, places.json
python -m pytest tests   # tests
```

Geen extra pakketten nodig, alleen Python 3 (en `pytest` voor de tests).

## Bronnen en licenties

| Bron | Wat | Licentie |
|---|---|---|
| OpenStreetMap via Overpass | wandelroutes (`network=lwn`), POI's, plaatsen, gemeentegrens | ODbL, "© OpenStreetMap-bijdragers" |
| Rijksdienst voor het Cultureel Erfgoed (WFS) | rijksmonumenten | CC BY 4.0 |
| Wikipedia (nl) | inleidende tekst bij POI's | CC BY-SA 4.0 |

## Selectie

- Routes: relaties `type=route`, `route=hiking|foot|walking`, `network=lwn`, in of binnen 5 km van de gemeente West Betuwe. De "Rondjes" van het wandelnetwerk bestaan uit knooppunt-trajecten en worden via hun onderdelen gevonden.
- Een route valt af als de onderdelen niet sluitend aan elkaar te rijgen zijn (gat groter dan 30 m) of als hij korter is dan 1 km. `build.py` drukt de afvallers af.
- Kerken doen alleen mee als ze monumentaal zijn. Losse rijksmonumenten zijn "stil": wel op de kaart, geen melding tijdens het wandelen.
