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

## Natuur, pont, OV en menu

- Monumentale bomen (162 punten) en hoogstamboomgaarden (13) als punten onderweg. Bomen: Landelijk Register van Monumentale Bomen van de Bomenstichting (CC BY 4.0). Boomgaarden: Landschapsatlas van de RCE (publiek domein volgens data.overheid.nl). Bij een boom hoort een speurtochtvraag over de soort.
- Ligt er een pont op de route, dan staat dat boven de startknop, met de vaartijden uit OpenStreetMap in het Nederlands.
- Knop voor reisadvies met bus of trein naar de start (Google Maps).
- Vaak gezien deze maand: per maand de meest gemelde vogels, planten, vlinders, libellen en zoogdieren in het gebied, uit GBIF.org (2016 tot en met 2025). Van die meldingen valt 94% onder CC BY-NC 4.0 (Observation.org): deze lijst is alleen voor niet-commercieel gebruik.
- Natuurboekje: 230 soorten met een foto en een stukje tekst. Dat zijn de soorten uit de lijsten per maand, plus per groep de meest gemelde soorten van het hele jaar (GBIF, `nature_fetch.py`). Foto's van iNaturalist, alleen met een Creative Commons-licentie (CC0, CC BY, CC BY-SA, CC BY-NC, CC BY-NC-SA), met de maker en de licentie onder elke foto. Veertien foto's zijn met de hand gekozen (`build-data/species_photos.json`). Tekst: het begin van het Nederlandse Wikipedia-artikel (CC BY-SA 4.0, stand 1 november 2023); zinnen over wie de wetenschappelijke naam publiceerde zijn weggelaten, er is niets herschreven. De foto's staan in `data/soorten/` (c. 8 MB). De app zet ze na het openen één voor één op het toestel, zodat het boekje zonder internet werkt.
- Schermteksten: korte zinnen, één handeling per zin, geen voorbehouden. Bronvermeldingen blijven staan omdat de licenties ze vereisen.
- Menu (knop rechtsboven): tekstgrootte, piepje en gesproken meldingen aan of uit, uitleg, bronnen, en feedback. Feedback gaat via het deelvenster van de telefoon naar wie de gebruiker kiest; er staat geen adres in de code.

## Data verversen

Zie `build-data/README.md`.

## Bronnen

Routes en punten: © OpenStreetMap-bijdragers (ODbL). Rijksmonumenten: Rijksdienst voor het Cultureel Erfgoed (CC BY 4.0). Feitjes bij punten: Wikipedia (CC BY-SA 4.0) en het rijksmonumentenregister. Kaart en luchtfoto: Kadaster / PDOK (CC BY 4.0). Weer: Open-Meteo (CC BY 4.0). Padennetwerk voor rondjes op maat: © OpenStreetMap-bijdragers (ODbL); buiten West Betuwe via BRouter.
