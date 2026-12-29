# Wandel-app voor de telefoon: ontwerp

**Datum:** 2026-12-29
**Status:** akkoord op 2026-12-29, gebouwd
**Vervangt:** de desktop-opzet uit de ontwerpen van 2026-04-11 en 2026-05-09

## Doel

De app wordt een wandel-app voor op de telefoon, voor één oudere, niet-technische gebruiker met een iPhone. Ze kiest een route in de buurt, ziet wat er onderweg te zien is, en loopt de route met de telefoon in de hand. De huidige app is een routekijker voor achter de computer en dekt dat niet.

## Doelen

1. Een route kiezen en starten in hooguit drie tikken vanaf het openen.
2. Tijdens het lopen zien waar je bent op de lijn, hoeveel er nog te gaan is en wat het volgende punt onderweg is.
3. Routes en POI's werken zonder bereik.
4. Een bibliotheek van c. 80 routes in en rond West Betuwe, alleen uit bronnen met een open licentie.
5. Een generator die een rondje van een gekozen afstand voorstelt vanaf een gekozen punt.

## Niet-doelen

- Accounts, synchronisatie tussen apparaten, delen, beoordelingen.
- Wandelingen opnemen, statistieken, hoogteprofiel.
- Routes handmatig tekenen of verslepen op de telefoon.
- Automatisch een nieuwe route berekenen bij afwijken.
- Lange-afstandspaden (LAW's en streekpaden) als route. Ze zijn lineair en honderden km lang.
- Een volledig offline kaart. Zie Beperkingen.
- Foto's bij routes.

## Anti-doelen

- Kleine tekst, kleine knoppen of een uitklapmenu.
- Een functie die alleen met vegen, lang indrukken of dubbeltikken bereikbaar is.
- Routedata op de publieke site waarvan de licentie hergebruik niet toestaat.
- Een startscherm dat eerst data van een externe server moet ophalen.

## Beperkingen

Uit het onderzoek van 2026-12-29, per punt de bron.

| Beperking | Gevolg voor het ontwerp | Bron |
|---|---|---|
| Een web-app krijgt geen locatie-updates met het scherm uit of de app op de achtergrond | Wandelmodus houdt het scherm aan (Screen Wake Lock) en vraagt dit opnieuw aan zodra de pagina weer zichtbaar is | w3.org/TR/geolocation, MDN Screen Wake Lock API |
| Wake Lock werkt in een geïnstalleerde web-app op iOS pas vanaf 18.4 | De app toont een melding als Wake Lock ontbreekt: zet automatisch vergrendelen uit | firt.dev/notes/pwa-ios |
| Trillen bestaat niet op iOS | Meldingen via geluid en beeld. Geluid wordt ontgrendeld door de tik op "Start wandeling" | firt.dev/notes/pwa-ios |
| Safari wist alle opslag na 7 dagen zonder gebruik, behalve bij een app op het beginscherm | Eenmalige uitleg "Zet op beginscherm" met de stappen voor iPhone | webkit.org/blog/10218 |
| Installeren op iOS gaat alleen met de hand via het Deel-menu | Idem | web.dev/learn/pwa/installation |
| tile.openstreetmap.org verbiedt vooraf downloaden en offline-functies; OpenTopoMap ontmoedigt massadownloads | Standaardkaart wordt PDOK BRT Achtergrondkaart (CC BY 4.0). Alleen al bekeken tegels worden bewaard, niets vooraf | operations.osmfoundation.org/policies/tiles, opentopomap.org/about, data.overheid.nl/en/dataset/48457 |
| Of PDOK vooraf downloaden toestaat is niet geverifieerd | Geen vooraf downloaden van tegels | open punt |
| Geen bouwstap, statische hosting op GitHub Pages, publieke repo | Vanilla JS, bibliotheken als bestand in de repo, data als JSON in de repo | bestaande afspraak, `wandelen-westbetuwe-notes.md` |

## Bouwwijzen

| | A. Alles vooraf gebakken, eigen generator | B. Huidige opzet opknappen | C. Gebakken data, generator in twee stappen |
|---|---|---|---|
| Routes en POI's | Script zet ze als bestand in de repo | Live ophalen bij elke start | Als A |
| Generator | Eigen padennetwerk, rekent op de telefoon | BRouter zoals nu | BRouter-rondjes in meerdere richtingen, app kiest de beste. Eigen netwerk pas als dat tegenvalt |
| Zonder bereik | Alles | Niets | Routes en POI's wel, generator niet |

Gekozen: **C** (keuze eigenaar, 2026-12-29). A legt het grootste en onzekerste werk in een functie die naast 80 kant-en-klare rondjes minder gebruikt wordt. B werkt niet onderweg zonder bereik.

## Schermen

Drie vaste tabs onderin, elk met icoon en tekst: **Routes**, **Kaart**, **Bewaard**.

### Routes (startscherm)

```
┌──────────────────────────────┐
│ Routes bij  [ Geldermalsen ▾]│
│ [ Kort ] [ Middel ] [ Lang ] │
├──────────────────────────────┤
│ Rondje Tricht                │
│ 4,6 km · 1 u · rondje        │
│ ☕ 1  🪑 4  ⛪ 1              │
├──────────────────────────────┤
│ Rondje Beesd / Linge         │
│ 7,8 km · 1 u 45 · rondje     │
├──────────────────────────────┤
│ [  Maak zelf een rondje   ]  │
├──────────────────────────────┤
│  Routes  │  Kaart  │ Bewaard │
└──────────────────────────────┘
```

- Lijst gesorteerd op afstand tot de gekozen plaats. De plaats is "Bij mij" als locatie beschikbaar is, anders de laatst gekozen plaats, de eerste keer Geldermalsen.
- Drie lengteknoppen als enig filter: Kort tot 5 km, Middel 5 tot 10 km, Lang boven 10 km. Geen knop actief betekent alles.
- Geen zoekveld, geen sorteerkeuze.

### Routedetail

Kaart bovenin met de lijn, daaronder een blad met een zichtbare sluitknop.

```
┌──────────────────────────────┐
│ ‹ Terug                      │
│        (kaart met lijn)      │
├──────────────────────────────┤
│ Rondje Tricht                │
│ 4,6 km · 1 u · rondje        │
│ Start: Kerkstraat, Tricht    │
│ [    Start wandeling      ]  │
│ [ Breng mij naar de start ]  │
│ [ ♡ Bewaar ]                 │
│ Onderweg                     │
│ 1  ⛪ Hervormde kerk  0,4 km │
│ 2  🪑 Bankje          1,1 km │
│ 3  ☕ Café ...        2,3 km │
│ Bron: © OpenStreetMap        │
└──────────────────────────────┘
```

- POI's genummerd in looprichting, met de afstand vanaf de start. Tik op een POI opent de tekst en centreert de kaart erop.
- "Breng mij naar de start" opent de kaarten-app van de telefoon met het startpunt.
- Voor rondjes een knop "Andere kant op lopen".

### Wandelmodus

```
┌──────────────────────────────┐
│ Nog 3,1 km · c. 40 min       │
│                              │
│      (kaart, volgt positie)  │
│                              │
│ Volgende: 🪑 Bankje 250 m    │
│ [ Waar ben ik ]  [  Stop  ]  │
└──────────────────────────────┘
```

- Kaart volgt de positie tot de gebruiker de kaart verschuift. "Waar ben ik" centreert opnieuw.
- Kaart blijft noord-boven. Geen kompasdraaiing.
- Meer dan 40 m van de lijn, twee metingen achter elkaar: balk "Je bent 60 m van de route" met geluid, en een knop "Ik wijk bewust af" die de melding uitzet tot ze weer op de lijn is.
- Binnen 40 m van een POI: geluid en een kaartje van onderaf met naam en tekst, met sluitknop. Elk POI meldt zich één keer per wandeling.
- Binnen 30 m van het eindpunt na minstens 80% van de route: "Je bent er".
- "Stop" vraagt één keer om bevestiging.
- Een lopende wandeling overleeft het sluiten van de app: bij heropenen "Verder met Rondje Tricht?".
- Geen GPS of geweigerde toestemming: gewone tekst met wat er aan de hand is en één oplossing.

Toegevoegd na de gebruikstests (afwijking van het eerste ontwerp):

- Aanlopen: zolang ze de route nog niet bereikt heeft, toont de kop "Nog X tot de route" en komt er geen melding dat ze van de route af is.
- Halverwege instappen: bij een rondje begint de telling op de plek waar ze de route opstapt. Aankomst is dan daar, niet bij het officiële startpunt.
- Andersom lopen: loopt ze netto 120 m tegen de richting in, dan draait de app de route om en meldt dat één keer.
- Aankomst telt pas als ze genoeg gelopen heeft (rondje: de helft van de route) en er hooguit 80 m route over is.
- Horeca meldt zich hooguit één keer per 400 m.

### Kaart

Alle routes als dunne lijnen op de kaart, de eigen positie, POI's zichtbaar vanaf zoomniveau 15. Tik op een lijn opent het routedetail. Knop voor luchtfoto.

### Bewaard

Bewaarde routes uit de bibliotheek, bewaarde gegenereerde rondjes, en de routes die al in de oude app waren opgeslagen. Per route: openen en verwijderen (met bevestiging).

### Maak zelf een rondje

1. Vanaf waar: "Vanaf hier" of een plaats uit de lijst.
2. Hoe ver: knoppen 3, 5, 8, 10 km.
3. De app toont de beste drie voorstellen als "Voorstel 1, 2, 3" op de kaart, elk met km, duur en aantal POI's. Tik kiest, daarna hetzelfde routedetail als bij een vaste route, met "Bewaar".

Zonder bereik: melding dat een rondje maken internet nodig heeft, met een verwijzing naar de routelijst.

## Vormgeving

| Onderdeel | Regel | Bron |
|---|---|---|
| Tekst | Lopende tekst 18 tot 20 px, nooit onder 16 px, koppen 24 tot 28 px, in rem zodat de systeeminstelling voor tekstgrootte werkt | pmc.ncbi.nlm.nih.gov/articles/PMC9376262, nngroup.com/articles/usability-for-senior-citizens; exacte maten eigen keuze |
| Knoppen | Minimaal 56 px hoog, hoofdacties 64 px en schermbreed, 12 px tussenruimte | Leitão & Silva (tikken onder 14 mm minder trefzeker); px eigen omrekening |
| Contrast | Tekst 7:1, geen grijs op wit | w3.org WCAG 2.2 contrast |
| Navigatie | Drie tabs onderin met tekst, geen uitklapmenu | nngroup.com/articles/hamburger-menus |
| Bladen | Altijd een zichtbare sluitknop, nooit twee bladen over elkaar | nngroup.com/articles/bottom-sheet |
| Routelijn | 7 px verzadigde kleur op 3 px witte rand, groene startmarker, pijlen in looprichting | esri.com casing-artikel; pijlen en markers eigen keuze |
| Taal | Nederlands, werkwoorden op knoppen | nngroup.com |

De knop "A+" vervalt. De standaardmaten zijn al groot en de systeeminstelling werkt door.

## Data

Een Python-script in `build-data/` haalt de data op en schrijft JSON in `data/`. Het script draait met de hand, het resultaat wordt gecommit. De app haalt bij gebruik geen routes of POI's meer op bij externe servers.

**Routes.** Uit OpenStreetMap (ODbL, bronvermelding "© OpenStreetMap-bijdragers"): relaties `route=hiking|foot` met `network=lwn` of zonder netwerk, plus de klompenpaden en NS-wandelingen, die de gemeente West Betuwe raken of binnen 5 km van de gemeentegrens liggen. Verwachting, geen ondergrens: c. 80 routes (Waymarked Trails telt 90 lokale routes in het ruimere gebied Gorinchem tot Tiel). Het aantal staat pas vast als het script heeft gedraaid. Klompenpaden en NS-wandelingen vallen volgens Waymarked Trails onder de lokale routes; de bouwer stelt de precieze selectie vast op de OSM-data en legt die vast in het script. Per route: naam, lengte, rondje of lijn, startpunt, dichtstbijzijnde plaats, vereenvoudigde lijn.

- Het script rijgt de wegen van een relatie tot één doorlopende lijn. Lukt dat niet (gaten, losse stukken), dan valt de route af en komt hij op een lijst in de uitvoer van het script.
- Startpunt van een rondje: het punt van de lijn het dichtst bij de kern van de dichtstbijzijnde plaats.
- Duur: lengte gedeeld door 4,5 km per uur, afgerond op 5 minuten.

**POI's.** Eén bestand voor de hele regio. De app koppelt POI's aan een route op afstand tot de lijn, zodat het ook voor gegenereerde rondjes werkt.

| Categorie | OSM-tags | Afstand tot lijn |
|---|---|---|
| Bankje, picknickplek | `amenity=bench`, `tourism=picnic_site`, `leisure=picnic_table` | 40 m |
| Eten en drinken | `amenity=cafe|restaurant|pub`, `shop=farm` | 150 m |
| Toilet, drinkwater | `amenity=toilets|drinking_water` | 100 m |
| Uitzicht, vogelhut | `tourism=viewpoint`, `leisure=bird_hide` | 75 m |
| Molen, kasteel, fort | `man_made=windmill`, `historic=castle|fort` | 150 m |
| Kerk | `amenity=place_of_worship` met `heritage` of in het rijksmonumentenregister | 100 m |
| Voetveer | `route=ferry` met `foot=yes` | op de lijn |
| Rijksmonument | RCE rijksmonumentpunten (CC BY 4.0), WFS `data.geo.cultureelerfgoed.nl/openbaar/wfs` | 50 m |

Tekst per POI: naam, categorie, en waar aanwezig openingstijden en een korte beschrijving. Voor POI's met een `wikipedia`- of `wikidata`-tag haalt het script de inleiding van het Nederlandse Wikipedia-artikel op (CC BY-SA, bron bij de tekst vermeld).

**Samenvoegen.** Een rijksmonument binnen 30 m van een OSM-POI van de categorie kerk, molen, kasteel of fort wordt daarmee samengevoegd tot één POI (eigen keuze).

**Stille POI's.** Bankjes, picknickplekken, toiletten, drinkwater en losse rijksmonumenten (woonhuizen, boerderijen) geven geen melding in wandelmodus. Ze staan als klein icoon op de kaart en tellen mee in de lijst. Een melding komt alleen van eten en drinken, uitzicht, vogelhut, molen, kasteel, fort, kerk en voetveer. Reden: een oude dorpskern telt tientallen rijksmonumenten, dat zou om de paar meter een melding geven (eigen keuze).

**Groene Wissels.** De 8 geschraapte routes (`routes.js`) gaan van de site. De voorwaarden voor hergebruik waren niet te openen, en de site is publiek. Ze blijven in de git-geschiedenis staan; die herschrijven valt buiten dit ontwerp.

## Generator

Bijgesteld tijdens de bouw op 2026-12-29, op basis van metingen.

De kant-en-klare rondjes van BRouter (`engineMode=4`) vallen tegen: bij Beesd liep 23% tot 92% van elk rondje heen en terug over hetzelfde pad. Drie punten op een cirkel gaf 21% tot 93%. De server weigert bovendien verzoeken bij meer dan een paar tegelijk.

De hoofdmethode is daarom:

1. Voor 6 richtingen berekent de app een heenweg naar een punt op afstand.
2. De terugweg krijgt drie versperringen op de heenweg (`nogos`), zodat BRouter een ander pad zoekt.
3. De lengte valt eerst te lang uit; de app stelt de afstand tot het punt hooguit twee keer bij.
4. Elk rondje krijgt een score. De app toont de beste drie die onderling minder dan 60% overlappen.

Gemeten bij Beesd, Tricht, Geldermalsen en Haaften (3 tot 10 km): 0% tot 21% dubbel gelopen, 12 tot 37 seconden rekentijd, twee verzoeken tegelijk.

| Criterium | Richting |
|---|---|
| Afwijking van de doelafstand | lager is beter, boven 20% valt het rondje af |
| Aandeel dubbel gelopen stukken | lager is beter |
| Aantal POI's langs de lijn, bankjes tellen licht | hoger is beter |
| Aandeel dat over een bestaande route uit de bibliotheek loopt | hoger is beter |

Levert de hoofdmethode minder dan twee rondjes op, dan vult de app aan met `engineMode=4`, en daarna met de cirkelmethode.

Een eigen padennetwerk in de app (bouwwijze A) blijft de vervolgstap als de voorstellen na proeflopen tegenvallen. Dat is een apart ontwerp.

Toegevoegd na de tests: één zoekactie duurt hooguit 60 seconden en loopt tegelijk in hooguit twee richtingen. De app onderscheidt drie uitkomsten zonder voorstel: de server is onbereikbaar, de server is te traag, of op deze plek is geen rondje te maken (ook als er geen pad in de buurt ligt).

### Eigen padennetwerk (besluit van 29 december, na de tests met brouter.de)

De rondjes worden nu in de app zelf gemaakt, zonder server. `data/network.json` bevat 4.753 km weg en pad in en rond de gemeente (2,4 MB, uit OpenStreetMap). De app zoekt per richting een driehoek start, A, B, start met een kortste-pad-zoeker, maakt gelopen stukken duur zodat de terugweg een andere kant kiest, en stelt de grootte bij tot de lengte klopt. Doodlopende uitstapjes worden weggehaald. De beste drie voorstellen die onderling verschillen blijven over.

Keuzes op het scherm: afstand van 1 tot 25 km (plus en min, en vaste knoppen), waarlangs (eten en drinken, iets te zien, bankjes, uitzicht en vogels) en liefst onverhard. "Andere rondjes" geeft met dezelfde wensen andere voorstellen. Ligt de start buiten het netwerk, dan valt de app terug op BRouter.

### Feitjes

Een POI toont onder "Wist je dit?" een korte tekst uit Wikipedia of het rijksmonumentenregister, letterlijk overgenomen en met bronlink. Zie `build-data/README.md`.

### Speurtocht (akkoord van 29 december)

Bij een route, vast of zelf gemaakt, staat de knop "Start speurtocht" als er minstens drie punten met een vraag langs liggen. De app kiest drie tot acht punten, verspreid over de route. Komt de wandelaar binnen 35 m van zo'n punt, dan verschijnt een vraag met drie antwoorden. Na het antwoord volgt de volledige bronzin met bronlink. De vraagpunten staan als pin op de kaart en kleuren groen of rood. Aan het eind staat de score; gemiste vragen kunnen dan alsnog. De speurtocht wordt met de wandeling bewaard en overleeft het sluiten van de app.

De vragen verzinnen niets: een zin uit het feitje waarin het jaartal of de eeuw is weggelaten, de soort rijksmonument volgens het register, of het jaar van inschrijving. Kijkvragen over wat er ter plaatse te zien is zitten er niet in, want dat is niet te controleren. `js/quest.js` maakt de vragen; `tests-js/quest.test.mjs` controleert voor elk feitje in de data dat het goede antwoord de bronzin teruggeeft.

## Offline

- Een service worker bewaart bij het eerste bezoek de app zelf, de bibliotheken en alle bestanden in `data/`.
- Kaarttegels worden bewaard zodra ze bekeken zijn, met een bovengrens, oudste eerst weg.
- Bewaarde routes en een lopende wandeling staan in localStorage. Afwijking van het eerste ontwerp (IndexedDB): de gegevens zijn klein, en de regels van iOS voor wissen gelden voor beide gelijk.
- De routes uit de oude app (localStorage-sleutel `wandelen-westbetuwe-routes`) worden eenmalig overgenomen naar Bewaard. De oude sleutel blijft staan. Op iOS heeft een app op het beginscherm eigen opslag, los van Safari: routes die in een Safari-tab zijn opgeslagen komen dus niet mee. Daar komt geen aparte overdracht voor (eigen keuze, zie open punten).
- Een balk meldt wanneer er geen verbinding is en zegt wat nog werkt.

## Techniek

- Vanilla JS in losse modules (`<script type="module">`), geen bouwstap.
- Leaflet 1.9 blijft, als bestand in `vendor/`, zodat de app zonder CDN start. De eigen positie en het tonen van POI's vanaf zoomniveau 15 zijn zelf gebouwd; extra bibliotheken bleken niet nodig.
- Kaart: PDOK BRT Achtergrondkaart, met PDOK Luchtfoto als tweede laag.
- Web-app-manifest met naam, iconen en `display: standalone`.
- Rekenwerk (afstand tot de lijn, voortgang, POI-koppeling, score) in modules zonder DOM, met tests.

## Wat vervalt uit de huidige app

Het formulier voor eigen routes met adres zoeken, "Route loggen", waypoints verslepen, het hoogteprofiel, GPX-import en -export, het filterpaneel en het live ophalen via Overpass. De map `import-scripts/` blijft staan en wordt niet meer gebruikt.

## Testen

- Python: tests voor het rijgen van relaties, de startpuntkeuze en de POI-koppeling, op vaste voorbeelddata.
- JavaScript: tests voor de rekenmodules met de ingebouwde testrunner van Node.
- Browser: een Playwright-test op telefoonformaat met nagebootste locatie die een route opent, een wandeling start, een POI-melding en een afwijkmelding ziet, en de app daarna zonder netwerk herlaadt.
- Niet te testen in deze omgeving: gedrag op een echte iPhone (Wake Lock, geluid, GPS-nauwkeurigheid, installeren). Dat vraagt een proefwandeling.

## Volgorde

1. Data: script en bibliotheek van routes en POI's.
2. App: de drie tabs, routedetail, wandelmodus, offline, installeren.
3. Generator.

Na stap 2 is de app bruikbaar zonder generator.

## Aan de bouwer

Kleuren en iconen, de exacte indeling van bestanden, de bovengrens van de tegelcache, de weging van de scorecriteria, de drempel voor "onderling genoeg verschillen", de wijze van vereenvoudigen van lijnen.

## Open punten

- Beleid van PDOK over vooraf downloaden van tegels: niet geverifieerd.
- Gebruiksbeleid van brouter.de: niet gevonden.
- Of de 66 "Rondje"-routes in OSM overeenkomen met de bewegwijzering in het veld: aanname, te controleren bij een proefwandeling.
- iOS-versie van de telefoon: onbekend. Onder 18.4 is de melding "zet automatisch vergrendelen uit" de vaste werkwijze.
- Of er in de oude app routes staan die bewaard moeten blijven: onbekend.
- Live zetten gebeurt via de hoofdbranch van de repo. Dit werk staat op een aparte branch tot de eigenaar het vrijgeeft.
