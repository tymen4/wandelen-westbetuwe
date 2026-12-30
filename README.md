# Wandelen in West Betuwe

**Live:** https://tymen4.github.io/wandelen-westbetuwe/

Wandel-app voor op de telefoon: routes in en rond de gemeente West Betuwe, met punten onderweg en een wandelmodus die je positie op de route volgt.

- 79 routes uit OpenStreetMap, 3.408 punten onderweg (bankjes, horeca, kerken, molens, forten, voetveren, rijksmonumenten).
- Wandelmodus: positie op de lijn, resterende afstand, melding bij een punt onderweg en bij afwijken van de route.
- Routes en punten werken zonder internet. De kaart bewaart wat al bekeken is.
- "Maak zelf een rondje" van 3, 5, 8 of 10 km (heeft internet nodig).
- Geen account, geen kosten. Gehost op GitHub Pages.

## Op de iPhone

Open de site in Safari, tik op Deel en kies "Zet op beginscherm". Zonder dat wist Safari de bewaarde gegevens als de app 7 dagen niet gebruikt is.

Tijdens het wandelen moet het scherm aan blijven: een web-app krijgt geen locatie met het scherm uit.

## Lokaal draaien

```bash
python3 -m http.server 8765
# open http://localhost:8765
```

Geen bouwstap. `index.html` rechtstreeks openen werkt niet, omdat de app modules en JSON laadt.

## Tests

```bash
node --test tests-js/*.test.mjs                    # rekenmodules, en elke route gesimuleerd gelopen met GPS-ruis
cd build-data && python -m pytest tests            # dataverwerking
node tests-e2e/smoke.cjs http://localhost:8765     # korte doorloop in een telefoonbrowser (Playwright)
node tests-e2e/journey.cjs http://localhost:8765   # elk scherm en elke knop, ook zonder locatie en zonder internet
node tests-e2e/walk-all.cjs http://localhost:8765  # alle 79 routes van start tot aankomst in de app (c. 4 minuten)
node tests-e2e/attack.cjs http://localhost:8765    # vijandige data, kapotte adressen, laadfouten, onzin van de GPS, 1.500 willekeurige tikken
```

Rondjes worden in de app zelf gemaakt, op het padennetwerk in `data/network.json`. Alleen voor een start buiten West Betuwe gaat de app naar BRouter; de tests bootsen die server na.

## Speurtocht

Routes met genoeg punten die een feitje hebben krijgen een knop "Start speurtocht": onderweg een vraag met drie antwoorden bij elk vraagpunt, aan het eind de score. De vragen komen letterlijk uit de feitjes (`js/quest.js`).

## Weer, voorlezen en dagboek

- Weer bij de start van een route: zes uren vanaf nu, live uit Open-Meteo (CC BY 4.0), zonder sleutel. Zonder internet of als de dienst weigert staat er geen weerblok.
- Voorlezen: knop bij een feitje en bij een speurtochtvraag, en een gesproken melding bij afwijken van de route. Gebruikt de stem van het toestel; uit te zetten in de wandelmodus.
- Dagboek (tab Gelopen): elke wandeling vanaf 500 m wordt vanzelf opgeschreven. Het staat alleen op het toestel.

## Vondsten en zoekkaart

- Vondsten: een foto maken van iets onderweg, met soort, een eigen regel tekst, de dag en de plek. De foto wordt verkleind tot 1280 px en staat alleen op het toestel (IndexedDB). Delen kan per foto via het deelvenster van de telefoon.
- Zoekkaart: twaalf dingen om te vinden per seizoen, af te vinken met een foto. De lijst is eigen tekst (`js/finds.js`).
- Links naar ObsIdentify, Geocaching en Adventure Lab in de App Store. Er wordt geen data van die diensten gebruikt.

## Data verversen

Zie `build-data/README.md`.

## Bronnen

Routes en punten: © OpenStreetMap-bijdragers (ODbL). Rijksmonumenten: Rijksdienst voor het Cultureel Erfgoed (CC BY 4.0). Feitjes bij punten: Wikipedia (CC BY-SA 4.0) en het rijksmonumentenregister. Kaart en luchtfoto: Kadaster / PDOK (CC BY 4.0). Weer: Open-Meteo (CC BY 4.0). Padennetwerk voor rondjes op maat: © OpenStreetMap-bijdragers (ODbL); buiten West Betuwe via BRouter.
