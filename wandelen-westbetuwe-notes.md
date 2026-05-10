# Wijzigen en live zetten

Korte handleiding voor hoe je dit project onderhoudt met Claude Code.

## LET OP: strenge .gitignore

Deze repo pusht naar een publieke GitHub Pages-site, dus niets persoonlijks mag erin terechtkomen. De `.gitignore` is daarom paranoide ingesteld.

**Standaard geblokt:**
- credentials (`.env`, `*.key`, `*.pem`, tokens, API-keys, OAuth-files)
- prive-mappen (`personal/`, `private/`, `private-routes/`)
- Office-documenten (`*.pdf`, `*.docx`, `*.xlsx`, `*.pptx`, `*.msg`, `*.eml`) — om per ongeluk uploaden te voorkomen
- AI-config bestanden (`.claude/`, `CLAUDE.md`)
- standaard build/IDE/OS-troep

**Wat dit voor de wandel-chat betekent:**
- Voor je iets committet: check `git status`. Als een bestand er niet bij staat dat je wel had verwacht, kijk eerst of het door de gitignore wordt geblokt voor je iets aanpast.
- Wil je een specifiek bestand wel committen dat onder een blok-pattern valt (bijv. een publiek-veilige PDF van een routekaart): voeg een expliciete uitzondering toe in `.gitignore` met `!naam.pdf`. Niet de hele regel verwijderen.
- Bij twijfel: niet committen. De default is paranoia, en dat is goed.

## Voorbereiding (één keer)

De repo staat op twee plekken die synchroon moeten blijven:
- Lokaal: in je project-map op je computer
- Op GitHub: https://github.com/tymen4/wandelen-westbetuwe

Elke wijziging maak je lokaal, test je in de browser, en push je naar GitHub. GitHub Pages zet de nieuwe versie dan automatisch live op https://tymen4.github.io/wandelen-westbetuwe/ (1–2 minuten wachttijd).

## Workflow met Claude Code

1. **Start Claude in de projectmap.** Open een terminal:
   ```bash
   cd <pad-naar-je-project-map>
   claude
   ```
   Claude pakt meteen de context (files, git-status, eerdere commits).

2. **Vraag wat je wilt wijzigen.** Bijvoorbeeld:
   - "Maak de route-lijn dikker en iets minder fel rood."
   - "Voeg een zoekveld toe boven de routelijst."
   - "De S- en E-markers zijn te klein op mijn telefoon, maak ze groter."

3. **Test lokaal in de browser.** Open `index.html` en ververs hard (Ctrl+F5) na elke wijziging. Zie je iets dat niet klopt? Vertel het Claude, die past het aan.

4. **Push naar GitHub.** Als het werkt, zeg: *"commit en push naar GitHub"*. Claude doet de rest. Na 1–2 minuten is de live site bijgewerkt.

## Kleine versus grote wijzigingen

**Klein** (kleur, tekst, knopje, bug-fix): gewoon direct vragen. Geen plan nodig.

**Groot** (nieuwe feature, ander ontwerp, andere data-bron): zeg *"gebruik de brainstorming skill"*. Claude stelt dan eerst vragen over wat je wilt, maakt een spec, schrijft een plan, en bouwt het daarna stap voor stap. Dat kost meer tijd vooraf maar voorkomt dat je halverwege ontdekt dat je iets anders bedoelde.

## Bij problemen

- **Iets werkt niet meer na een wijziging?** Vraag Claude *"toon de laatste commits"* en daarna *"maak de laatste commit ongedaan"*. Je raakt niks kwijt — alles staat in git.
- **Live site is niet bijgewerkt?** Wacht 2 minuten, hard refresh (Ctrl+F5). Soms cachet de browser hardnekkig.
- **Merge-conflict bij pushen?** Laat Claude het oplossen — plak de foutmelding erin.

## Belangrijke bestanden

| Bestand | Wat erin staat |
|---|---|
| `index.html` | Structuur van de pagina (header, tabs, kaart-div, formulier) |
| `style.css` | Uiterlijk (kleuren, layout, responsive) |
| `app.js` | Alle logica (kaart, Overpass, eigen routes, markers) |
| `docs/superpowers/specs/` | Oorspronkelijke ontwerp-specificatie |
| `docs/superpowers/plans/` | Implementatie-plan (stap voor stap) |

## Kosten

Nul euro, structureel. GitHub Pages + OpenStreetMap + OpenTopoMap + Overpass + Nominatim zijn allemaal gratis binnen normaal gebruik.
