// Doorloop als gebruiker: elk scherm, elke knop, en de foutsituaties.
// Gebruik: node tests-e2e/journey.cjs [http://localhost:8765] [map-voor-schermafbeeldingen]
const fs = require('fs');
const path = require('path');
const { chromium, devices } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:8765';
const SHOTS = process.argv[3] || null;
const routes = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'routes.json'), 'utf8')).routes;
const tricht = routes.find((r) => r.id === 'osm-11915778');
const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined;

const results = [];
let browser;

async function open(opts = {}) {
  const context = await browser.newContext({
    ...devices[opts.device || 'iPhone 13'], locale: 'nl-NL',
    permissions: opts.noGeo ? [] : ['geolocation'],
    geolocation: opts.noGeo ? undefined : { latitude: tricht.line[0][0], longitude: tricht.line[0][1], accuracy: 8 },
  });
  if (opts.init) await context.addInitScript(opts.init);
  const page = await context.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  return { context, page };
}

async function check(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log('ok   ' + name);
  } catch (err) {
    results.push({ name, ok: false, why: String(err.message).split('\n')[0] });
    console.log('FOUT ' + name + ': ' + String(err.message).split('\n')[0]);
  }
}
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `j-${name}.png`) }); };

// Niets mag buiten het scherm vallen, en elke knop moet groot genoeg zijn om te raken
async function audit(page, view) {
  const report = await page.evaluate(() => {
    const out = { overflow: document.scrollingElement.scrollWidth - window.innerWidth, small: [] };
    for (const el of document.querySelectorAll('button, a, select, input, [data-action], [role="button"]')) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden') continue;
      if (r.height < 44 || r.width < 44) out.small.push(`${(el.textContent || el.id).trim().slice(0, 30)} ${Math.round(r.width)}x${Math.round(r.height)}`);
      if (r.right > window.innerWidth + 1 || r.left < -1) out.small.push(`buiten beeld: ${(el.textContent || '').trim().slice(0, 30)}`);
    }
    return out;
  });
  expect(report.overflow <= 1, `${view}: inhoud is ${report.overflow} px breder dan het scherm`);
  expect(report.small.length === 0, `${view}: te klein of buiten beeld: ${report.small.slice(0, 4).join(' | ')}`);
}

(async () => {
  browser = await chromium.launch({ proxy });

  // ---------- Eerste keer openen ----------
  let { context, page } = await open();
  await check('eerste keer: routelijst laadt met 79 routes', async () => {
    await page.goto(BASE + '/index.html');
    await page.waitForSelector('.card');
    expect(/^79 routes/.test(await page.textContent('.count')), await page.textContent('.count'));
    await audit(page, 'routes');
    await shot(page, '01-start');
  });
  await check('melding "zet op beginscherm": uitleg openen en sluiten', async () => {
    await page.click('[data-action="install-help"]');
    await page.waitForSelector('#modal .box');
    expect((await page.textContent('#modal')).includes('Zet op beginscherm'), 'uitleg ontbreekt');
    await audit(page, 'uitleg');
    await shot(page, '02-installeren');
    await page.click('[data-action="close-modal"]');
    await page.click('[data-action="install-hide"]');
    expect((await page.locator('[data-action="install-help"]').count()) === 0, 'melding blijft staan');
    await page.reload();
    await page.waitForSelector('.card');
    expect((await page.locator('[data-action="install-help"]').count()) === 0, 'melding komt terug na herladen');
  });
  await check('plaats kiezen sorteert op afstand', async () => {
    await page.selectOption('#place', 'Haaften');
    const first = await page.textContent('.card h3');
    expect(/Haaften|Tuil|Hellouw/.test(first), `eerste route bij Haaften is "${first}"`);
    await page.reload();
    await page.waitForSelector('.card');
    expect((await page.inputValue('#place')) === 'Haaften', 'keuze is niet onthouden');
  });
  await check('"Bij mij" gebruikt de eigen locatie', async () => {
    await page.selectOption('#place', 'Bij mij');
    await page.waitForFunction(() => /Tricht/.test(document.querySelector('.card h3')?.textContent || ''), null, { timeout: 8000 });
    expect((await page.textContent('.card .where')).includes('bij jou vandaan'), 'tekst "bij jou vandaan" ontbreekt');
  });
  await check('lengteknoppen filteren en gaan weer uit', async () => {
    for (const [key, test] of [['kort', (k) => k < 5], ['middel', (k) => k >= 5 && k < 10], ['lang', (k) => k >= 10]]) {
      await page.click(`[data-length="${key}"]`);
      const n = routes.filter((r) => test(r.km)).length;
      expect((await page.textContent('.count')).startsWith(`${n} routes`), `${key}: ${await page.textContent('.count')}, verwacht ${n}`);
    }
    await page.click('[data-length="lang"]');
    expect((await page.textContent('.count')).startsWith('79 routes'), 'filter gaat niet uit');
  });
  await check('alle 79 routes zijn in de lijst te bereiken', async () => {
    const shown = await page.locator('.card').count();
    expect(shown === 79, `lijst toont ${shown} van 79 routes`);
  });

  // ---------- Routedetail ----------
  await check('route openen vanuit de lijst en terug', async () => {
    await page.selectOption('#place', 'Tricht');
    await page.click('.card >> nth=0');
    await page.waitForSelector('[data-action="start-walk"]');
    expect((await page.textContent('#content h2')) === 'Rondje Tricht', await page.textContent('#content h2'));
    await page.waitForTimeout(1500);
    await audit(page, 'route');
    await shot(page, '03-route');
    await page.click('[data-action="back"]');
    await page.waitForSelector('#place');
    await page.click('.card >> nth=0');
    await page.waitForSelector('[data-action="start-walk"]');
  });
  await check('punt onderweg openen toont naam en sluitknop', async () => {
    const name = (await page.textContent('.poi-row >> nth=0 >> .name')).trim();
    await page.click('.poi-row >> nth=0');
    await page.waitForSelector('#modal .box');
    expect((await page.textContent('#modal h2')).includes(name.split('\n')[0].trim().slice(0, 10)), 'naam klopt niet');
    await audit(page, 'punt');
    await page.click('[data-action="close-modal"]');
    expect(await page.isHidden('#modal'), 'venster blijft open');
  });
  await check('"Andere kant op lopen" keert de volgorde om', async () => {
    const before = await page.locator('.poi-row .name').allTextContents();
    await page.click('[data-action="reverse"]');
    await page.waitForTimeout(300);
    const after = await page.locator('.poi-row .name').allTextContents();
    expect(before.length === after.length && before[0] !== after[0], 'volgorde is niet veranderd');
    await page.click('[data-action="reverse"]');
  });
  await check('"Breng mij naar de start" wijst naar het startpunt', async () => {
    const href = await page.getAttribute('a.btn[href*="maps"]', 'href');
    expect(href.includes(String(tricht.line[0][0])) && href.includes('maps.apple.com'), href);
  });
  await check('bewaren, terugvinden onder Bewaard, verwijderen met bevestiging', async () => {
    await page.click('[data-action="save"]');
    await page.waitForSelector('[data-action="unsave"]');
    await page.click('[data-action="back"]');
    await page.click('#tabs [data-tab="bewaard"]');
    await page.waitForSelector('.card');
    await audit(page, 'bewaard');
    await shot(page, '04-bewaard');
    await page.click('[data-action="remove"]');
    await page.click('#modal [data-action="close-modal"]');
    expect((await page.locator('.card').count()) === 1, 'route is weg na "Nee"');
    await page.click('[data-action="remove"]');
    await page.click('#modal [data-action="remove-yes"]');
    await page.waitForSelector('.empty');
  });

  // ---------- Kaart ----------
  await check('kaart-tab: routes zichtbaar, tik op een lijn opent de route, terug komt op de kaart', async () => {
    await page.click('#tabs [data-tab="kaart"]');
    await page.waitForTimeout(2500);
    await audit(page, 'kaart');
    await shot(page, '05-kaart');
    const lines = await page.locator('#map path.leaflet-interactive').count();
    expect(lines >= 79, `${lines} tikbare lijnen`);
    // Zoek een punt op een routelijn dat vrij ligt (niet onder een knop of de hint)
    const tap = await page.evaluate(() => {
      for (const el of document.querySelectorAll('#map path.leaflet-interactive')) {
        const len = el.getTotalLength();
        const m = el.getScreenCTM();
        for (let f = 0.1; f < 1; f += 0.1) {
          const pt = el.getPointAtLength(len * f).matrixTransform(m);
          if (pt.x < 10 || pt.x > innerWidth - 10 || pt.y < 80 || pt.y > innerHeight - 100) continue;
          if (document.elementFromPoint(pt.x, pt.y) === el) return [pt.x, pt.y];
        }
      }
      return null;
    });
    expect(tap, 'geen vrij punt op een routelijn gevonden');
    await page.touchscreen.tap(tap[0], tap[1]);
    await page.waitForSelector('[data-action="start-walk"]', { timeout: 5000 });
    await page.click('[data-action="back"]');
    await page.waitForSelector('[data-action="locate"]');
  });
  await check('kaart-tab: inzoomen toont punten, tik opent het punt', async () => {
    await page.evaluate(() => window.L && document.querySelector('.leaflet-control-zoom-in'));
    for (let i = 0; i < 6; i++) { await page.click('.leaflet-control-zoom-in'); await page.waitForTimeout(350); }
    await page.click('[data-action="locate"]');
    await page.waitForTimeout(1500);
    for (let i = 0; i < 3; i++) { await page.click('.leaflet-control-zoom-in'); await page.waitForTimeout(350); }
    const markers = await page.locator('.marker-poi').count();
    expect(markers > 0, 'geen punten zichtbaar na inzoomen');
    expect(await page.isHidden('#map-hint'), 'hint blijft staan na inzoomen');
    await shot(page, '06-kaart-ingezoomd');
    const spot = await page.evaluate(() => {
      for (const el of document.querySelectorAll('.marker-hit')) {
        const r = el.getBoundingClientRect();
        const x = r.left + r.width / 2, y = r.top + r.height / 2;
        if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue;
        if (el.contains(document.elementFromPoint(x, y))) return [x, y];
      }
      return null;
    });
    expect(spot, 'geen vrij liggend punt op de kaart');
    await page.touchscreen.tap(spot[0], spot[1]);
    await page.waitForSelector('#modal .box', { timeout: 5000 });
    await page.click('[data-action="close-modal"]');
  });
  await check('kaart-tab: luchtfoto aan en uit', async () => {
    await page.click('[data-action="toggle-base"]');
    expect((await page.textContent('[data-action="toggle-base"]')) === 'Kaart', 'knop wisselt niet');
    await page.waitForTimeout(1500);
    await shot(page, '07-luchtfoto');
    await page.click('[data-action="toggle-base"]');
    expect((await page.textContent('[data-action="toggle-base"]')) === 'Luchtfoto', 'knop wisselt niet terug');
  });

  // ---------- Wandelen ----------
  const setPos = async (ctx, pg, p) => {
    await ctx.setGeolocation({ latitude: p[0], longitude: p[1], accuracy: 8 });
    await pg.waitForFunction(([la, ln]) => {
      const me = window.__wwb.state.me;
      return me && Math.abs(me[0] - la) < 1e-7 && Math.abs(me[1] - ln) < 1e-7;
    }, p, { timeout: 5000 });
  };
  await check('wandelen: tabs weg, knoppen groot, kaart verschuiven en "Waar ben ik"', async () => {
    await page.goto(`${BASE}/index.html#/route/${tricht.id}`);
    await page.waitForSelector('[data-action="start-walk"]');
    await page.click('[data-action="start-walk"]');
    await page.waitForSelector('.walk-top .big');
    expect(await page.isHidden('#tabs'), 'tabs zichtbaar tijdens wandelen');
    await setPos(context, page, tricht.line[3]);
    while (await page.locator('#walk-card .poi-card').count()) await page.click('[data-action="close-card"]');
    if (await page.locator('[data-action="close-wake-note"]').count()) await page.click('[data-action="close-wake-note"]');
    await audit(page, 'wandelen');
    // vingerveeg over de kaart, zoals op een telefoon
    const cdp = await context.newCDPSession(page);
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    await touch('touchStart', 200, 400);
    for (let i = 1; i <= 6; i++) await touch('touchMove', 200 - i * 20, 400 - i * 20);
    await touch('touchEnd');
    await page.waitForTimeout(300);
    const follow1 = await page.evaluate(() => window.__wwb.getWalk().follow);
    await page.click('[data-action="recenter"]');
    const follow2 = await page.evaluate(() => window.__wwb.getWalk().follow);
    expect(follow1 === false && follow2 === true, `volgen na slepen ${follow1}, na knop ${follow2}`);
    await shot(page, '08-wandelen');
  });
  await check('wandelen: een kaartje blijft staan terwijl de GPS doorloopt', async () => {
    const before = await page.evaluate(() => { const w = window.__wwb.getWalk(); w.cards.push(w.state.pois.find((x) => x.poi.cat !== 'monument').poi); return true; });
    void before;
    await setPos(context, page, tricht.line[4]);
    await page.evaluate(() => { document.querySelector('#walk-card .poi-card').dataset.keep = '1'; });
    await setPos(context, page, tricht.line[5]);
    await setPos(context, page, tricht.line[6]);
    expect(await page.evaluate(() => document.querySelector('#walk-card .poi-card')?.dataset.keep === '1'), 'kaartje is opnieuw opgebouwd');
    while (await page.locator('#walk-card .poi-card').count()) await page.click('[data-action="close-card"]');
  });
  await check('wandelen: terugknop van de telefoon houdt de wandeling vast', async () => {
    await page.goBack();
    await page.waitForTimeout(400);
    expect((await page.evaluate(() => document.body.dataset.view)) === 'wandel', 'wandelscherm is weg na terugknop');
  });
  await check('wandelen: "Stop" vraagt bevestiging, "Nee" gaat verder', async () => {
    await page.click('[data-action="stop-walk"]');
    await page.waitForSelector('#modal .box');
    await audit(page, 'stoppen');
    await shot(page, '09-stoppen');
    await page.click('#modal [data-action="close-modal"]');
    expect(await page.evaluate(() => Boolean(window.__wwb.getWalk())), 'wandeling is gestopt na "Nee"');
  });
  await check('wandelen: app sluiten, heropenen, "Wandeling stoppen" in de melding', async () => {
    await page.waitForTimeout(300);
    await page.goto(BASE + '/index.html');
    await page.waitForSelector('[data-action="resume"]');
    await audit(page, 'hervatten');
    await shot(page, '10-hervatten');
    await page.click('[data-action="discard-walk"]');
    expect((await page.locator('[data-action="resume"]').count()) === 0, 'melding blijft staan');
  });
  // ---------- Niet netjes van start naar eind ----------
  const KM_PER_DEG = 111320;
  const stepsAlong = (line, from, to, step = 25) => {   // punten langs de lijn tussen twee afstanden (in m), ook achteruit
    const cum = [0];
    for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + Math.hypot((line[i][0] - line[i - 1][0]) * KM_PER_DEG, (line[i][1] - line[i - 1][1]) * KM_PER_DEG * Math.cos(line[i][0] * Math.PI / 180)));
    const at = (m) => { let i = 1; while (i < line.length - 1 && cum[i] < m) i++; const t = (m - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1); return [line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t]; };
    const total = cum[cum.length - 1]; const out = []; const dir = to >= from ? 1 : -1;
    for (let m = from; dir > 0 ? m <= to : m >= to; m += dir * step) out.push(at(Math.max(0, Math.min(total, m))));
    return { out, total };
  };
  const beginWalk = async (pos) => {
    await context.setGeolocation({ latitude: pos[0], longitude: pos[1], accuracy: 8 });
    await page.goto('about:blank');
    await page.goto(`${BASE}/index.html#/route/${tricht.id}`);
    await page.waitForSelector('[data-action="start-walk"]');
    await page.click('[data-action="start-walk"]');
    await page.waitForSelector('.walk-top .big');
    await setPos(context, page, pos);
  };
  const closeCards = async () => { while (await page.locator('#walk-card .poi-card').count()) await page.click('[data-action="close-card"]'); };
  const leaveWalk = async () => {
    if (await page.locator('#modal [data-action="finish-walk"]').count()) { await page.click('#modal [data-action="finish-walk"]'); return; }
    await closeCards();
    await page.click('[data-action="stop-walk"]');
    await page.click('#modal [data-action="finish-walk"]');
  };
  await check('van huis naar de start lopen: afstand tot de route, geen alarm', async () => {
    const S = tricht.line[0];
    await beginWalk([S[0] + 0.004, S[1] + 0.005]);
    expect(/tot de route/.test(await page.textContent('.walk-top .big')), await page.textContent('.walk-top .big'));
    for (let i = 9; i >= 0; i--) {
      await setPos(context, page, [S[0] + 0.0004 * i, S[1] + 0.0005 * i]);
      expect((await page.locator('.walk-alert').count()) === 0, 'alarm "van de route af" tijdens het aanlopen');
    }
    expect(/^Nog 4,[56] km/.test(await page.textContent('.walk-top .big')), await page.textContent('.walk-top .big'));
    await shot(page, '20-aanlopen');
    await leaveWalk();
  });
  await check('halverwege het rondje instappen: telt vanaf daar, aankomst waar ze begon', async () => {
    const { out: first, total } = stepsAlong(tricht.line, 2000, 4600);
    const { out: second } = stepsAlong(tricht.line, 0, 2000);
    await beginWalk(first[0]);
    expect(/^Nog 4,[56] km/.test(await page.textContent('.walk-top .big')), `na instappen: ${await page.textContent('.walk-top .big')}`);
    let early = false;
    for (const p of [...first.slice(1), ...second.slice(0, -4)]) {
      await setPos(context, page, p); await closeCards();
      if (await page.locator('#modal [data-action="finish-walk"]').count()) early = true;
    }
    expect(!early, 'valse "Je bent er!" bij het officiële startpunt');
    for (const p of second.slice(-4)) await setPos(context, page, p);
    await page.waitForSelector('#modal [data-action="finish-walk"]', { timeout: 3000 });
    void total;
    await leaveWalk();
  });
  await check('het rondje andersom lopen: melding, pijlen draaien om, afstand telt af, aankomst', async () => {
    const rev = [...tricht.line].reverse();
    const { out } = stepsAlong(rev, 0, 4700);
    await beginWalk(out[0]);
    let noted = false, finished = false, at600 = '';
    for (const [i, p] of out.entries()) {
      await setPos(context, page, p);
      if (await page.locator('#modal [data-action="finish-walk"]').count()) { finished = true; break; }
      await closeCards();
      if (await page.locator('[data-action="close-flip-note"]').count()) {
        if (!noted) await shot(page, '21-andersom');
        noted = true;
        await page.click('[data-action="close-flip-note"]');
      }
      if (i === 24) at600 = await page.textContent('.walk-top .big');
    }
    expect(noted, 'geen melding dat de route is omgedraaid');
    expect(/^Nog [34],\d km/.test(at600), `na 600 m andersom staat er "${at600}"`);
    expect(finished, `geen aankomst, stand: ${await page.textContent('.walk-top .big')}`);
    await leaveWalk();
  });

  // ---------- Speurtocht ----------
  let questRoute = null;
  const questState = () => page.evaluate(() => { const w = window.__wwb.getWalk(); return w && w.quest ? { stops: w.quest.stops, question: w.question, finished: w.finished } : null; });
  await check('speurtocht: knop met het aantal vragen bij een route waar genoeg te vragen valt, en geen knop waar dat niet zo is', async () => {
    await page.goto('about:blank');
    await page.goto(BASE + '/index.html');
    await page.waitForSelector('.card');
    const found = await page.evaluate(async () => {
      const Q = await import('./js/quest.js'); const G = await import('./js/geo.js');
      const { routes, pois } = window.__wwb.state; const kinds = Q.monumentKinds(pois);
      let best = null, none = null;
      for (const r of routes) {
        const prep = G.prepareLine(r.line);
        const quest = Q.buildQuest(G.poisAlongLine(prep, pois), prep.total, Math.random, kinds);
        if (!quest) { none = none || r.id; continue; }
        if (r.loop && quest.stops.length >= 4 && (!best || r.km < best.km)) best = { id: r.id, km: r.km, line: r.line };
      }
      return { best, none };
    });
    expect(found.best && found.none, 'geen geschikte routes gevonden');
    questRoute = found.best;
    await page.goto(`${BASE}/index.html#/route/${found.none}`);
    await page.waitForSelector('[data-action="start-walk"]');
    expect((await page.locator('[data-action="start-quest"]').count()) === 0, 'speurtochtknop bij een route zonder vragen');
    await page.goto(`${BASE}/index.html#/route/${questRoute.id}`);
    await page.waitForSelector('[data-action="start-quest"]');
    expect(/\d vragen onderweg/.test(await page.textContent('[data-action="start-quest"]')), 'aantal vragen staat niet op de knop');
    await audit(page, 'route met speurtocht');
    await shot(page, '20-speurtocht-knop');
  });
  await check('speurtocht: vragen onderweg, goed en fout antwoord, pinnen op de kaart, hervatten, gemiste vraag en score', async () => {
    await context.setGeolocation({ latitude: questRoute.line[0][0], longitude: questRoute.line[0][1], accuracy: 8 });
    const promised = Number((await page.textContent('[data-action="start-quest"]')).match(/(\d) vragen/)[1]);
    await page.click('[data-action="start-quest"]');
    await page.waitForSelector('.walk-top .big');
    let q = await questState();
    expect(q && q.stops.length === promised, `knop beloofde ${promised} vragen, de wandeling heeft er ${q && q.stops.length}`);
    expect((await page.locator('.quest-pin').count()) === promised, 'niet elke vraag heeft een pin op de kaart');
    expect(/Speurtocht: 0 van/.test(await page.textContent('.walk-top .small')), 'stand staat niet bovenin');
    const n = q.stops.length;
    const skip = q.stops[1];            // deze vraag loopt ze voorbij zonder GPS-meting in de buurt
    const { out, total } = stepsAlong(questRoute.line, 0, 1e9, 25);
    void total;
    const far = (p, s) => Math.hypot((p[0] - s.at[0]) * KM_PER_DEG, (p[1] - s.at[1]) * KM_PER_DEG * Math.cos(p[0] * Math.PI / 180)) > 70
      && Math.hypot((p[0] - s.lat) * KM_PER_DEG, (p[1] - s.lng) * KM_PER_DEG * Math.cos(p[0] * Math.PI / 180)) > 70;
    let asked = 0, right = 0, reloaded = false, shotDone = false;
    for (const p of out) {
      if (!far(p, skip)) continue;
      await setPos(context, page, p);
      if (await page.locator('#modal .score').count()) break;
      if (await page.locator('[data-action="quest-answer"]').count()) {
        q = await questState();
        const stop = q.stops[q.question.index];
        expect(stop.id !== skip.id, 'de overgeslagen vraag kwam toch');
        expect((await page.locator('#walk-card .poi-card:not(.quest-card)').count()) === 0, 'gewoon kaartje naast de vraag');
        expect((await page.locator('[data-action="quest-answer"]').count()) === 3, 'geen drie antwoorden');
        if (!shotDone) { await audit(page, 'vraag'); await shot(page, '21-speurtocht-vraag'); }
        // Een vraag blijft staan terwijl de GPS doorloopt
        await page.evaluate(() => { document.querySelector('.quest-card').dataset.keep = '1'; });
        await context.setGeolocation({ latitude: p[0] + 0.00002, longitude: p[1], accuracy: 8 });
        await page.waitForTimeout(250);
        expect(await page.evaluate(() => document.querySelector('.quest-card')?.dataset.keep === '1'), 'vraag is opnieuw opgebouwd tijdens het lezen');
        const good = asked % 2 === 0;
        const pick = good ? stop.q.answer : (stop.q.answer + 1) % 3;
        await page.click(`[data-action="quest-answer"][data-answer="${pick}"]`);
        await page.waitForSelector('.quest-card .verdict');
        const verdict = await page.textContent('.quest-card .verdict');
        expect(good ? verdict === 'Goed!' : verdict === `Niet goed. Het was: ${stop.q.options[stop.q.answer]}`, `oordeel "${verdict}"`);
        if (stop.q.quote) expect((await page.textContent('.quest-card .quote')) === stop.q.quote.replace('____', stop.q.options[stop.q.answer]), 'de volledige zin klopt niet');
        if (!shotDone) { await audit(page, 'antwoord'); await shot(page, '22-speurtocht-antwoord'); shotDone = true; }
        // Twee keer tikken op een antwoord telt één keer
        await page.evaluate((i) => { const b = document.createElement('button'); b.dataset.action = 'quest-answer'; b.dataset.answer = String(i); document.querySelector('#walk-card').append(b); b.click(); b.remove(); }, (pick + 1) % 3);
        expect((await questState()).stops[q.question.index].given === pick, 'tweede tik veranderde het antwoord');
        await page.click('[data-action="quest-next"]');
        asked++; if (good) right++;
        expect((await page.locator('.quest-pin.good').count()) === right && (await page.locator('.quest-pin.bad').count()) === asked - right, 'pinnen kloppen niet met de antwoorden');
        if (asked === 1 && !reloaded) {
          // App weg en terug: de antwoorden en de rest van de speurtocht blijven
          reloaded = true;
          await page.waitForTimeout(300);
          await page.goto('about:blank');
          await page.goto(BASE + '/index.html');
          await page.waitForSelector('[data-action="resume"]');
          await page.click('[data-action="resume"]');
          await page.waitForSelector('.walk-top .big');
          const back = await questState();
          expect(back && back.stops.length === n && back.stops.filter((x) => x.given !== null).length === 1, 'speurtocht is niet bewaard');
          expect((await page.locator('.quest-pin').count()) === n, 'pinnen weg na hervatten');
        }
      }
      while (await page.locator('#walk-card [data-action="close-card"]').count()) await page.click('[data-action="close-card"]');
      for (const a of ['close-wake-note', 'close-flip-note']) if (await page.locator(`[data-action="${a}"]`).count()) await page.click(`[data-action="${a}"]`);
    }
    await page.waitForSelector('#modal .score', { timeout: 5000 });
    expect(asked === n - 1, `${asked} vragen gehad, verwacht ${n - 1}`);
    expect((await page.textContent('#modal .score')) === `${right} van ${n} goed`, `score "${await page.textContent('#modal .score')}"`);
    await audit(page, 'einde speurtocht');
    await shot(page, '23-speurtocht-einde');
    await page.click('[data-action="quest-missed"]');
    await page.waitForSelector('[data-action="quest-answer"]');
    q = await questState();
    expect(q.stops[q.question.index].id === skip.id, 'de gemiste vraag is niet de overgeslagen vraag');
    await page.click(`[data-action="quest-answer"][data-answer="${q.stops[q.question.index].q.answer}"]`);
    await page.click('[data-action="quest-next"]');
    await page.waitForSelector('#modal .score');
    expect((await page.textContent('#modal .score')) === `${right + 1} van ${n} goed`, 'score na de gemiste vraag klopt niet');
    expect((await page.locator('[data-action="quest-missed"]').count()) === 0, 'knop voor gemiste vragen blijft staan');
    await page.click('#modal [data-action="finish-walk"]');
    await page.waitForSelector('[data-action="start-quest"]');
    expect(await page.evaluate(() => !window.__wwb.getWalk() && !localStorage.getItem('wwb2:walk')), 'wandeling is niet afgesloten');
    expect((await page.locator('.quest-pin').count()) === 0, 'pinnen blijven op de kaart na afloop');
  });
  await check('geen fouten in de browser (hoofdroute)', async () => expect(page.errors.length === 0, page.errors[0]));
  await context.close();

  // ---------- Geen toestemming voor locatie ----------
  ({ context, page } = await open({ noGeo: true }));
  await check('zonder locatie: "Bij mij" legt uit en valt terug op Geldermalsen', async () => {
    await page.goto(BASE + '/index.html');
    await page.waitForSelector('.card');
    await page.selectOption('#place', 'Bij mij');
    await page.waitForSelector('#modal .box', { timeout: 25000 });
    expect((await page.textContent('#modal')).includes('Geldermalsen'), 'uitleg ontbreekt');
    await shot(page, '11-geen-locatie');
    await page.click('[data-action="close-modal"]');
    expect((await page.inputValue('#place')) === 'Geldermalsen', await page.inputValue('#place'));
  });
  await check('zonder locatie: wandelmodus zegt wat er aan de hand is', async () => {
    await page.goto(`${BASE}/index.html#/route/${tricht.id}`);
    await page.waitForSelector('[data-action="start-walk"]');
    await page.click('[data-action="start-walk"]');
    await page.waitForFunction(() => /locatie/i.test(document.querySelector('.walk-note')?.textContent || ''), null, { timeout: 35000 });
    await page.waitForTimeout(1200);   // zoomanimatie van de kaart laten uitlopen
    const drawn = await page.evaluate(() => {
      const m = document.querySelector('#map').getBoundingClientRect();
      const svg = document.querySelector('#map svg').getBoundingClientRect();
      return !window.__wwb.getMap()._animatingZoom && svg.left <= m.left && svg.top <= m.top && svg.right >= m.right && svg.bottom >= m.bottom;
    });
    expect(drawn, 'de routelijn is maar op een deel van de kaart getekend');
    expect((await page.textContent('.walk-next')).includes('Volgende:'), `onderin staat "${await page.textContent('.walk-next')}"`);
    await shot(page, '12-wandelen-geen-locatie');
    expect((await page.textContent('.walk-top .big')).startsWith('Nog 4,6 km'), await page.textContent('.walk-top .big'));
    await page.click('[data-action="stop-walk"]');
    await page.click('#modal [data-action="finish-walk"]');
  });
  await context.close();

  // ---------- Zelf een rondje maken ----------
  ({ context, page } = await open());
  await check('rondje maken vanaf een plaats: voorstellen, kiezen, bekijken, bewaren', async () => {
    await page.goto(BASE + '/index.html');
    await page.waitForSelector('.card');
    await page.click('[data-action="make"]');
    await page.waitForSelector('#make-from');
    await audit(page, 'maak');
    await page.selectOption('#make-from', 'Geldermalsen');
    await page.click('[data-km="3"]');
    expect((await page.inputValue('#make-from')) === 'Geldermalsen', 'plaats verspringt bij kiezen van de afstand');
    await page.click('[data-action="make-go"]');
    await page.waitForSelector('[data-action="open-proposal"]', { timeout: 100000 });
    await page.waitForTimeout(2000);
    await audit(page, 'voorstellen');
    await shot(page, '13-voorstellen');
    const n = await page.locator('[data-action="pick-proposal"]').count();
    expect(n >= 1, 'geen voorstellen');
    const kms = await page.evaluate(() => window.__wwb.state.proposals.map((p) => p.km));
    expect(kms.every((k) => k >= 2.4 && k <= 3.6), `lengtes ${kms.join(', ')} bij doel 3 km`);
    if (n > 1) {
      await page.click('[data-action="pick-proposal"] >> nth=1');
      expect((await page.textContent('[data-action="open-proposal"]')).includes('Voorstel 2'), 'keuze werkt niet');
    }
    await page.click('[data-action="open-proposal"]');
    await page.waitForSelector('[data-action="start-walk"]');
    await page.waitForTimeout(1500);
    await shot(page, '14-voorstel');
    await page.click('[data-action="save"]');
    await page.waitForSelector('#modal .box');
    await page.click('[data-action="close-modal"]');
  });
  await check('gemaakt rondje lopen tot het einde', async () => {
    const line = await page.evaluate(() => window.__wwb.state.currentRoute.line);
    await page.click('[data-action="start-walk"]');
    await page.waitForSelector('.walk-top .big');
    let finished = false;
    for (let i = 0; i < line.length; i += 1) {
      await setPos(context, page, line[i]);
      while (await page.locator('#walk-card .poi-card').count()) await page.click('[data-action="close-card"]');
      if (await page.locator('#modal [data-action="finish-walk"]').count()) { finished = true; break; }
    }
    expect(finished, `geen aankomst, stand: ${await page.textContent('.walk-top .big')}`);
    await shot(page, '15-aankomst');
    await page.click('#modal [data-action="finish-walk"]');
  });
  await check('bewaard rondje staat onder Bewaard en opent', async () => {
    await page.goto(BASE + '/index.html#/bewaard');
    await page.waitForSelector('.card');
    expect(/^Rondje \d/.test(await page.textContent('.card h3')), await page.textContent('.card h3'));
    await page.click('.card');
    await page.waitForSelector('[data-action="start-walk"]');
  });
  await check('rondje maken "Vanaf hier"', async () => {
    await page.goto('about:blank');
    await page.goto(BASE + '/index.html#/maak');
    await page.waitForSelector('#make-from');
    await context.setGeolocation({ latitude: tricht.line[0][0], longitude: tricht.line[0][1], accuracy: 8 });
    await page.selectOption('#make-from', 'Vanaf hier');
    await page.click('[data-km="5"]');
    const t0 = Date.now();
    await page.click('[data-action="make-go"]');
    await page.waitForSelector('[data-action="open-proposal"], #make-status .notice', { timeout: 100000 });
    expect((Date.now() - t0) < 75000, `duurde ${Math.round((Date.now() - t0) / 1000)} s`);
    expect(await page.locator('[data-action="open-proposal"]').count(), `geen voorstellen: ${await page.textContent('#make-status').catch(() => '')}`);
    const start = await page.evaluate(() => window.__wwb.state.proposals[0].line[0]);
    expect(Math.abs(start[0] - tricht.line[0][0]) < 0.002 && Math.abs(start[1] - tricht.line[0][1]) < 0.003, `start ${start}`);
  });
  await check('rondje maken zonder internet: werkt gewoon, zonder één verzoek naar buiten', async () => {
    let outside = 0;
    await context.route(/brouter\.de/, (r) => { outside++; r.abort(); });
    await page.goto('about:blank');
    await page.goto(BASE + '/index.html#/maak');
    await page.waitForSelector('#make-from');
    await page.evaluate(() => navigator.serviceWorker.ready);
    // Het padennetwerk moet al bewaard zijn door de service worker
    await page.waitForFunction(async () => Boolean(await caches.match('data/network.json')), null, { timeout: 30000 });
    await context.setOffline(true);
    await page.selectOption('#make-from', 'Beesd');
    await page.click('[data-action="make-go"]');
    await page.waitForSelector('[data-action="open-proposal"]', { timeout: 30000 });
    expect((await page.locator('#content .card').count()) >= 2, 'minder dan twee voorstellen');
    expect(outside === 0, `${outside} verzoeken aan de rekenserver`);
    const gap = await page.evaluate(() => document.querySelector('.topbar .back').getBoundingClientRect().top - document.querySelector('#offline').getBoundingClientRect().bottom);
    expect(gap >= 0, `balk "geen internet" dekt de terugknop ${Math.round(-gap)} px af`);
    await shot(page, '16-maak-offline');
    await context.setOffline(false);
    await context.unroute(/brouter\.de/);
  });
  await check('afstand met plus en min, voorkeuren aan en uit, en "Andere rondjes"', async () => {
    await page.goto('about:blank');
    await page.goto(BASE + '/index.html#/maak');
    await page.waitForSelector('#make-from');
    await page.selectOption('#make-from', 'Tricht');
    await page.click('[data-km="5"]');
    await page.click('[data-action="make-step"][data-d="1"]');
    await page.click('[data-action="make-step"][data-d="1"]');
    expect((await page.textContent('.step-value strong')) === '7 km', await page.textContent('.step-value strong'));
    for (let i = 0; i < 30; i++) await page.click('[data-action="make-step"][data-d="-1"]', { force: true });
    expect((await page.textContent('.step-value strong')) === '1 km', 'min gaat onder 1 km');
    expect(await page.isDisabled('[data-action="make-step"][data-d="-1"]'), 'minknop niet uit bij 1 km');
    for (let i = 0; i < 40; i++) await page.click('[data-action="make-step"][data-d="1"]', { force: true });
    expect((await page.textContent('.step-value strong')) === '25 km', 'plus gaat boven 25 km');
    await page.click('[data-km="8"]');
    await page.click('[data-key="eten"]');
    await page.click('[data-key="zien"]');
    await page.click('[data-key="zien"]');
    expect((await page.getAttribute('[data-key="eten"]', 'aria-pressed')) === 'true', 'voorkeur eten niet aan');
    expect((await page.getAttribute('[data-key="zien"]', 'aria-pressed')) === 'false', 'voorkeur zien niet uit');
    expect((await page.inputValue('#make-from')) === 'Tricht', 'plaats is teruggesprongen');
    await shot(page, '17-maak-keuzes');
    await page.click('[data-action="make-go"]');
    await page.waitForSelector('[data-action="open-proposal"]', { timeout: 30000 });
    const first = await page.locator('#content .card').allInnerTexts();
    expect(first.every((t) => /uit je keuze/.test(t)), 'voorstel zegt niet hoeveel punten uit de keuze');
    for (const t of first) { const km = parseFloat(t.match(/([\d,]+) km/)[1].replace(',', '.')); expect(km >= 6.4 && km <= 9.6, `voorstel van ${km} km bij 8 km gevraagd`); }
    await page.click('[data-action="make-more"]');
    await page.waitForFunction((before) => JSON.stringify([...document.querySelectorAll('#content .card')].map((c) => c.innerText)) !== before, JSON.stringify(first), { timeout: 20000 });
    await shot(page, '18-voorstellen');
    await page.click('[data-action="make"]');
    await page.waitForSelector('#make-from');
    // Terug op het beginstand voor de volgende keer
    await page.click('[data-key="eten"]');
    await page.click('[data-km="5"]');
  });
  await check('rondje maken buiten West Betuwe terwijl de rekenserver weigert: duidelijke melding', async () => {
    await context.route(/brouter\.de/, (r) => r.fulfill({ status: 429, body: 'Please, retry later!' }));
    await context.setGeolocation({ latitude: 52.37, longitude: 4.9, accuracy: 10 });
    await page.goto('about:blank');
    await page.goto(BASE + '/index.html#/maak');
    await page.waitForSelector('#make-from');
    await page.selectOption('#make-from', 'Vanaf hier');
    await page.click('[data-action="make-go"]');
    await page.waitForSelector('#make-status .notice', { timeout: 40000 });
    expect((await page.textContent('#make-status')).includes('Rondjes maken lukt nu niet'), await page.textContent('#make-status'));
    await context.unroute(/brouter\.de/);
  });
  await check('feitje bij een punt: tekst, bron en link, en geen feitje waar geen bron is', async () => {
    await page.goto('about:blank');
    await page.goto(BASE + '/index.html#/route/osm-11915778');
    await page.waitForSelector('.poi-row');
    const ids = await page.locator('.poi-row').evaluateAll((els) => els.map((e) => e.dataset.id));
    const pois = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'data', 'pois.json'), 'utf8')).pois;
    const withFact = ids.find((id) => pois.find((p) => p.id === id && p.fact));
    const without = ids.find((id) => pois.find((p) => p.id === id && !p.fact));
    expect(withFact, 'geen punt met feitje langs Rondje Tricht');
    await page.click(`.poi-row[data-id="${withFact}"]`);
    await page.waitForSelector('#modal .fact');
    const poi = pois.find((p) => p.id === withFact);
    expect((await page.textContent('#modal .fact p')) === poi.fact, 'feitje wijkt af van de data');
    expect((await page.getAttribute('#modal .fact a', 'href')) === poi.factUrl, 'bronlink ontbreekt');
    expect(/Bron: (Wikipedia|Rijksmonumentenregister)/.test(await page.textContent('#modal .fact a')), 'bron niet genoemd');
    const box = await page.locator('#modal .fact a').boundingBox();
    expect(box.height >= 44, `bronlink ${Math.round(box.height)} px hoog`);
    await shot(page, '19-feitje');
    await page.click('[data-action="close-modal"]');
    if (without) {
      await page.click(`.poi-row[data-id="${without}"]`);
      await page.waitForSelector('#modal .box');
      expect((await page.locator('#modal .fact').count()) === 0, 'feitje getoond zonder bron');
      await page.click('[data-action="close-modal"]');
    }
  });
  await check('geen fouten in de browser (rondje maken)', async () => expect(page.errors.length === 0, page.errors[0]));
  await context.close();

  // ---------- Routes uit de oude app ----------
  ({ context, page } = await open({ init: `if (!localStorage.getItem('seeded')) { localStorage.setItem('seeded', '1'); localStorage.setItem('wandelen-westbetuwe-routes', JSON.stringify([{ id: 'x1', name: 'Mijn oude rondje', path: [[51.88,5.28],[51.88,5.29],[51.89,5.29],[51.88,5.28]] }])); }` }));
  await check('route uit de oude app staat onder Bewaard', async () => {
    await page.goto(BASE + '/index.html#/bewaard');
    await page.waitForSelector('.card');
    expect((await page.textContent('.card h3')) === 'Mijn oude rondje', await page.textContent('.card h3'));
    await page.click('.card');
    await page.waitForSelector('[data-action="start-walk"]');
  });
  await context.close();

  // ---------- Klein scherm en grote letters ----------
  ({ context, page } = await open({ device: 'iPhone SE' }));
  // ---------- Weer, voorlezen en dagboek ----------
  const T0 = Math.floor(Date.now() / 3600e3) * 3600;
  const weatherBody = (rainAt) => JSON.stringify({ hourly: {
    time: Array.from({ length: 24 }, (_, i) => T0 + i * 3600),
    temperature_2m: Array.from({ length: 24 }, () => 17.6),
    precipitation: Array.from({ length: 24 }, (_, i) => (i === rainAt ? 1.2 : 0)),
    precipitation_probability: Array.from({ length: 24 }, (_, i) => (i === rainAt ? 85 : 5)),
    wind_speed_10m: Array.from({ length: 24 }, () => 15), weather_code: Array.from({ length: 24 }, (_, i) => (i === rainAt ? 63 : 1)),
  } });
  const cors = { 'access-control-allow-origin': '*' };
  await check('weer bij de start: zes uren en één zin; geen blok als de server weigert, onzin stuurt of er geen internet is', async () => {
    let asked = [];
    const w = await open();
    await w.context.route(/api\.open-meteo\.com/, (r) => { asked.push(r.request().url()); return r.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: weatherBody(3) }); });
    await w.page.goto(`${BASE}/index.html#/route/${tricht.id}`);
    await w.page.waitForSelector('#weather:not([hidden])');
    expect((await w.page.locator('#weather .hours > div').count()) === 6, 'geen zes uren');
    expect(/^Droog tot \d+ uur, daarna regen\.$/.test(await w.page.textContent('#weather p')), `zin: ${await w.page.textContent('#weather p')}`);
    expect((await w.page.textContent('#weather')).includes('1,2 mm') && (await w.page.textContent('#weather')).includes('18°'), 'regen of temperatuur ontbreekt');
    expect((await w.page.textContent('#weather small')).includes('Open-Meteo'), 'bron niet genoemd');
    const url = new URL(asked[0]);
    expect(url.searchParams.get('latitude').length <= 5 && !/key|token|name/i.test(url.search), 'verzoek bevat meer dan een afgeronde plek');
    await audit(w.page, 'route met weer');
    await shot(w.page, '24-weer');
    // Terug en opnieuw openen binnen een half uur: geen tweede verzoek
    await w.page.click('[data-action="back"]'); await w.page.waitForSelector('.card');
    await w.page.goto(`${BASE}/index.html#/route/${tricht.id}`); await w.page.waitForSelector('#weather:not([hidden])');
    expect(w.page.errors.length === 0, w.page.errors[0]);
    await w.context.close();
    for (const [name, handler] of [
      ['limiet', (r) => r.fulfill({ status: 429, contentType: 'application/json', headers: cors, body: '{"error":true,"reason":"Daily API request limit exceeded."}' })],
      ['onzin', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: '{"hourly":{"time":"<script>","temperature_2m":null}}' })],
      ['geen json', (r) => r.fulfill({ status: 200, contentType: 'text/html', headers: cors, body: '<html>storing</html>' })],
      ['afgebroken', (r) => r.abort()],
    ]) {
      const x = await open();
      await x.context.route(/api\.open-meteo\.com/, handler);
      await x.page.goto(`${BASE}/index.html#/route/${tricht.id}`);
      await x.page.waitForSelector('[data-action="start-walk"]');
      await x.page.waitForTimeout(700);
      expect(await x.page.isHidden('#weather'), `${name}: weerblok toch in beeld`);
      expect(x.page.errors.length === 0, `${name}: ${x.page.errors[0]}`);
      await x.context.close();
    }
    const off = await open(); let n = 0;
    await off.context.route(/api\.open-meteo\.com/, (r) => { n++; return r.abort(); });
    await off.page.goto(BASE + '/index.html'); await off.page.waitForSelector('.card');
    await off.context.setOffline(true);
    await off.page.evaluate((id) => { location.hash = `#/route/${id}`; }, tricht.id);
    await off.page.waitForSelector('[data-action="start-walk"]'); await off.page.waitForTimeout(400);
    expect(n === 0 && await off.page.isHidden('#weather'), 'zonder internet toch een weerverzoek of weerblok');
    await off.context.close();
  });

  const fakeVoice = () => {
    window.__said = []; window.__cancels = 0;
    window.SpeechSynthesisUtterance = function (text) { this.text = text; };
    const synth = { speaking: false, pending: false, getVoices: () => [{ lang: 'nl-NL', name: 'test' }],
      cancel() { window.__cancels++; this.speaking = false; },
      speak(u) { if (u.volume === 0) return; window.__said.push(u.text); this.speaking = true; } };
    Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
  };
  await check('voorlezen: knop bij een feitje leest de tekst, tweede tik stopt, sluiten stopt; gesproken melding bij afwijken, uit te zetten', async () => {
    const v = await open({ init: fakeVoice });
    await v.context.route(/api\.open-meteo\.com/, (r) => r.abort());
    await v.page.goto(`${BASE}/index.html#/route/${tricht.id}`);
    await v.page.waitForSelector('.poi-row');
    const pois = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'pois.json'), 'utf8')).pois;
    const ids = await v.page.locator('.poi-row').evaluateAll((els) => els.map((e) => e.dataset.id));
    const poi = pois.find((p) => ids.includes(p.id) && p.fact);
    await v.page.click(`.poi-row[data-id="${poi.id}"]`);
    await v.page.waitForSelector('#modal [data-action="read"]');
    await audit(v.page, 'punt met voorleesknop');
    await shot(v.page, '25-voorlezen');
    await v.page.click('#modal [data-action="read"]');
    let said = await v.page.evaluate(() => window.__said);
    expect(said.length === 1 && said[0] === poi.fact.replace(/\s*…/g, '.').replace(/\.{3}/g, '.').replace(/\bca\.\s/g, 'circa ').replace(/\s+/g, ' ').trim(), `gezegd: ${said[0]}`);
    const before = await v.page.evaluate(() => window.__cancels);
    await v.page.click('#modal [data-action="read"]');
    expect((await v.page.evaluate(() => window.__said.length)) === 1 && (await v.page.evaluate(() => window.__cancels)) === before + 1, 'tweede tik stopte de stem niet');
    await v.page.click('#modal [data-action="read"]');
    const c2 = await v.page.evaluate(() => window.__cancels);
    await v.page.click('[data-action="close-modal"]');
    expect((await v.page.evaluate(() => window.__cancels)) > c2, 'sluiten stopte de stem niet');
    // Wandelen: van de route af
    await v.page.click('[data-action="start-walk"]');
    await v.page.waitForSelector('[data-action="toggle-speech"]');
    await audit(v.page, 'wandelen met spraakknop');
    const walkOff = async () => {
      for (const p of tricht.line.slice(0, 12)) { await setPos(v.context, v.page, p); while (await v.page.locator('#walk-card [data-action="close-card"]').count()) await v.page.click('[data-action="close-card"]'); }
      const last = tricht.line[11];
      for (let i = 1; i <= 8; i++) await setPos(v.context, v.page, [last[0] + i * 0.0006, last[1] + i * 0.0009]);
      await v.page.waitForSelector('.walk-alert', { timeout: 5000 });
    };
    await v.page.evaluate(() => { window.__said = []; });
    await walkOff();
    said = await v.page.evaluate(() => window.__said);
    expect(said.some((t) => t.startsWith('Je bent van de route af')), `geen gesproken melding: ${JSON.stringify(said)}`);
    await v.page.click('[data-action="mute-off"]');
    await v.page.click('[data-action="toggle-speech"]');
    expect((await v.page.getAttribute('[data-action="toggle-speech"]', 'aria-pressed')) === 'false', 'knop blijft aan');
    expect(await v.page.evaluate(() => localStorage.getItem('wwb2:pref:speech')) === 'false', 'keuze niet bewaard');
    await v.page.click('[data-action="stop-walk"]'); await v.page.click('#modal [data-action="finish-walk"]');
    await v.page.waitForSelector('[data-action="start-walk"]');
    await v.page.evaluate(() => { window.__said = []; });
    await v.page.click('[data-action="start-walk"]'); await v.page.waitForSelector('[data-action="toggle-speech"]');
    await walkOff();
    expect((await v.page.evaluate(() => window.__said.length)) === 0, 'spraak staat uit maar er werd toch gesproken');
    expect(v.page.errors.length === 0, v.page.errors[0]);
    await v.context.close();
  });

  await check('dagboek: leeg begin, uitgelopen route komt erin met vinkje op de route, gestopte wandeling apart, verwijderen met bevestiging', async () => {
    const short = routes.filter((r) => r.loop).sort((a, b) => a.km - b.km)[0];
    const j = await open();
    await j.context.route(/api\.open-meteo\.com/, (r) => r.abort());
    await j.page.goto(BASE + '/index.html#/gelopen');
    await j.page.waitForSelector('.empty');
    expect((await j.page.textContent('.empty')).includes('Nog geen wandelingen'), 'geen uitleg bij een leeg dagboek');
    await audit(j.page, 'leeg dagboek');
    // Te kort lopen en stoppen: niets in het dagboek
    await j.context.setGeolocation({ latitude: short.line[0][0], longitude: short.line[0][1], accuracy: 8 });
    await j.page.goto(`${BASE}/index.html#/route/${short.id}`); await j.page.waitForSelector('[data-action="start-walk"]');
    await j.page.click('[data-action="start-walk"]'); await j.page.waitForSelector('.walk-top .big');
    const steps = stepsAlong(short.line, 0, 1e9, 25).out;
    const closeAll = async () => { while (await j.page.locator('#walk-card [data-action="close-card"]').count()) await j.page.click('[data-action="close-card"]'); };
    for (const p of steps.slice(0, 8)) { await setPos(j.context, j.page, p); await closeAll(); }
    await j.page.click('[data-action="stop-walk"]'); await j.page.click('#modal [data-action="finish-walk"]');
    await j.page.waitForSelector('[data-action="start-walk"]');
    expect(await j.page.evaluate(() => localStorage.getItem('wwb2:log')) === null, 'wandeling van 200 m staat in het dagboek');
    // Een stuk lopen en stoppen: "niet uitgelopen"
    await j.page.click('[data-action="start-walk"]'); await j.page.waitForSelector('.walk-top .big');
    for (const p of steps.slice(0, 40)) { await setPos(j.context, j.page, p); await closeAll(); }
    await j.page.click('[data-action="stop-walk"]'); await j.page.click('#modal [data-action="finish-walk"]');
    await j.page.waitForSelector('[data-action="start-walk"]');
    expect((await j.page.locator('p.done').count()) === 0, 'niet uitgelopen route krijgt toch een vinkje');
    // Helemaal lopen
    await j.page.click('[data-action="start-walk"]'); await j.page.waitForSelector('.walk-top .big');
    let done = false;
    for (const p of steps) { await setPos(j.context, j.page, p); await closeAll(); if (await j.page.locator('#modal [data-action="finish-walk"]').count()) { done = true; break; } }
    expect(done, 'geen aankomst');
    expect(JSON.parse(await j.page.evaluate(() => localStorage.getItem('wwb2:log'))).length === 2, 'aankomst is niet meteen opgeschreven');
    await j.page.click('#modal [data-action="finish-walk"]');
    await j.page.waitForSelector('p.done');
    expect((await j.page.textContent('p.done')).includes('Eén keer gelopen, laatst vandaag'), `regel op de route: ${await j.page.textContent('p.done')}`);
    const log = JSON.parse(await j.page.evaluate(() => localStorage.getItem('wwb2:log')));
    expect(log.length === 2 && log[0].full === true && log[0].km >= short.km - 0.05 && log[1].full === false && log[1].km >= 0.8 && log[1].km <= 1.2, `dagboek: ${JSON.stringify(log.map((e) => [e.km, e.full]))}`);
    await j.page.goto(BASE + '/index.html#/gelopen');
    await j.page.waitForSelector('.log-row');
    expect((await j.page.locator('.log-row').count()) === 2, 'geen twee regels');
    expect((await j.page.textContent('.totals')).includes('2 wandelingen op 1 dag'), `totaal: ${await j.page.textContent('.totals')}`);
    expect((await j.page.textContent('#content')).includes(`1 van ${routes.length} gelopen`), 'voortgang routes klopt niet');
    expect((await j.page.locator('.log-row').nth(1).textContent()).includes('niet uitgelopen'), 'gestopte wandeling niet gemarkeerd');
    await audit(j.page, 'dagboek');
    await shot(j.page, '26-dagboek');
    await j.page.goto(BASE + '/index.html'); await j.page.waitForSelector('.card');
    expect((await j.page.locator('.card .done').count()) === 1, 'vinkje staat niet op precies één routekaartje');
    await j.page.goto(BASE + '/index.html#/gelopen'); await j.page.waitForSelector('.log-row');
    await j.page.locator('.log-remove').nth(1).click();
    await j.page.waitForSelector('#modal [data-action="log-remove-yes"]');
    await audit(j.page, 'dagboekregel verwijderen');
    await j.page.click('#modal [data-action="close-modal"]');
    expect((await j.page.locator('.log-row').count()) === 2, '"Nee" verwijderde toch');
    await j.page.locator('.log-remove').nth(1).click();
    await j.page.click('#modal [data-action="log-remove-yes"]');
    await j.page.waitForFunction(() => document.querySelectorAll('.log-row').length === 1);
    expect(j.page.errors.length === 0, j.page.errors[0]);
    await j.context.close();
  });

  // ---------- Natuur, pont, OV en vaak gezien ----------
  await check('natuur en praktisch: pont met vaartijden, OV-knop, monumentale boom met bron, vaak gezien deze maand', async () => {
    const f = await open();
    await f.context.route(/api\.open-meteo\.com/, (r) => r.abort());
    const { page } = f;
    await page.goto(`${BASE}/index.html#/route/osm-11914748`);   // Rondje Beesd/Linge: een pont en een boom
    await page.waitForSelector('[data-action="start-walk"]');
    const ferry = await page.textContent('.notice.ferry');
    expect(ferry.includes('Op deze route ligt een pont') && ferry.includes('Vaart: '), `pontmelding: ${ferry.slice(0, 160)}`);
    expect(!/verouderd|Volgens OpenStreetMap/.test(await page.textContent('#content')), 'voorbehoud op het routescherm');
    expect(!/\b(Mo|Tu|We|Th|Fr|Sa|Su|PH|off)\b/.test(ferry), `Engelse dagen in de vaartijden: ${ferry}`);
    const ov = await page.getAttribute('a[href*="travelmode=transit"]', 'href');
    expect(/^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=51\.\d{5},5\.\d{5}&travelmode=transit$/.test(ov), `OV-link: ${ov}`);
    await page.waitForSelector('#seen:not([hidden]) .seen-row');
    const month = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'][
      Number(new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Amsterdam' }).format(new Date()).split('-')[1]) - 1];
    expect((await page.textContent('.seen-row strong')) === `Vaak gezien in ${month}`, 'verkeerde maand');
    await audit(page, 'route met pont en vaak gezien');
    await shot(page, '31-route-natuur');
    // De regel opent het natuurboekje
    await page.click('.seen-row');
    await page.waitForSelector('.species-tile');
    expect((await page.textContent('.section-title')) === `Vaak gezien in ${month}`, 'boekje opent niet op deze maand');
    await page.waitForFunction(() => [...document.querySelectorAll('.species-tile img')].slice(0, 4).every((i) => i.complete && i.naturalWidth > 0));
    expect(!/belofte|niet-commercieel|telling/.test(await page.textContent('#content')), 'voorbehoud in het boekje');
    await audit(page, 'natuurboekje');
    await shot(page, '32-natuurboekje');
    const groups = await page.locator('.group-chips .chip').count();
    expect(groups >= 4, `${groups} groepen`);
    await page.click('.group-chips .chip[href="#/natuur/planten"]');
    await page.waitForFunction(() => document.querySelector('.group-chips .chip[aria-current="true"]')?.getAttribute('href') === '#/natuur/planten');
    await audit(page, 'natuurboekje planten');
    await page.click('.group-chips .chip[href="#/natuur/vogels"]');
    await page.waitForSelector('.species-tile:has-text("Buizerd")');
    await page.click('.species-tile:has-text("Buizerd")');
    await page.waitForSelector('.species-photo img');
    await page.waitForFunction(() => { const i = document.querySelector('.species-photo img'); return i.complete && i.naturalWidth > 0; });
    const sp = await page.textContent('#content');
    expect(sp.includes('Buteo buteo') && sp.includes('De buizerd') && sp.includes('Vaak gezien in') && sp.includes('Tekst: Wikipedia (CC BY-SA)'), `soortpagina: ${sp.slice(0, 200)}`);
    expect(/^Foto: .+, CC BY/.test(await page.textContent('.species-photo figcaption')), 'maker en licentie van de foto ontbreken');
    expect((await page.getAttribute('.species-photo figcaption a', 'href')).startsWith('https://www.inaturalist.org/photos/'), 'link naar de foto');
    expect((await page.textContent('.topbar h1')) === 'Buizerd', 'titel');
    await audit(page, 'soort');
    await shot(page, '33-soort');
    // "Ik zie deze": de foto komt bij de vondsten, met de naam en de soort al ingevuld
    const jpg = Buffer.from((await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 800; c.height = 600; c.getContext('2d').fillRect(0, 0, 800, 600); return c.toDataURL('image/jpeg', 0.8).split(',')[1]; })), 'base64');
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-action="find-new"]')]);
    await chooser.setFiles({ name: 'foto.jpg', mimeType: 'image/jpeg', buffer: jpg });
    await page.waitForSelector('#modal [data-action="find-save"]');
    expect((await page.inputValue('#find-note')) === 'Buizerd', 'naam niet ingevuld');
    expect((await page.getAttribute('[data-action="find-kind"][data-kind="vogel"]', 'aria-pressed')) === 'true', 'soort vondst niet gekozen');
    await page.click('[data-action="find-save"]');
    await page.waitForFunction(() => document.querySelector('#modal').hidden);
    await page.click('[data-action="back"]');
    await page.waitForSelector('.group-chips .chip[aria-current="true"][href="#/natuur/vogels"]');
    await page.goto(`${BASE}/index.html#/vondsten`); await page.waitForSelector('.find-tile');
    expect((await page.textContent('.find-tile .cap')) === 'Buizerd', 'vondst uit het boekje staat niet in de lijst');
    // Een soort die niet bestaat, en vijandige adressen
    for (const hash of ['#/soort/999999999', '#/soort/%3Cimg%3E', '#/natuur/vissen', '#/natuur/__proto__']) {
      await page.goto('about:blank'); await page.goto(`${BASE}/index.html${hash}`);
      await page.waitForSelector('.species-tile');
    }
    await page.goto(`${BASE}/index.html#/route/osm-11914748`); await page.waitForSelector('.poi-row');
    // De boom in de lijst onderweg, met de tekst en de bron
    await page.click('.poi-row:has-text("Monumentale boom")');
    await page.waitForSelector('#modal .fact');
    const tree = await page.textContent('#modal');
    expect(tree.includes('Opgenomen in het Landelijk Register van Monumentale Bomen') && tree.includes('Bomenstichting'), `boomkaart: ${tree.slice(0, 200)}`);
    expect((await page.getAttribute('#modal .fact a.link', 'href')).startsWith('https://bomenstichting.maps.arcgis.com/'), 'bronlink van de boom');
    await shot(page, '33-boom');
    await page.click('#modal [data-action="close-modal"]');
    // Een boomgaard: tekst met de bron als naam, zonder link
    await page.goto(`${BASE}/index.html#/route/osm-11922355`);
    await page.waitForSelector('.poi-row');
    expect((await page.locator('.notice.ferry').count()) === 0, 'pontmelding op een route zonder pont');
    await page.click('.poi-row:has-text("oomgaard")');
    await page.waitForSelector('#modal .fact .by');
    expect((await page.textContent('#modal .fact')).includes('Hoogstamboomgaard') && (await page.textContent('#modal .fact .by')).includes('Landschapsatlas'), 'boomgaardkaart');
    await page.click('#modal [data-action="close-modal"]');
    // Zonder het soortenbestand werkt de rest gewoon
    const g = await open();
    await g.context.route(/api\.open-meteo\.com/, (r) => r.abort());
    await g.context.route(/data\/seen\.json/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"months":"stuk"}' }));
    await g.page.goto(`${BASE}/index.html#/route/${tricht.id}`);
    await g.page.waitForSelector('[data-action="start-walk"]');
    await g.page.waitForTimeout(300);
    expect(await g.page.locator('#seen').evaluate((el) => el.hidden), 'blok staat er met een kapot bestand');
    // Zonder het boekje: een nette melding
    const h = await open();
    await h.context.route(/api\.open-meteo\.com/, (r) => r.abort());
    await h.context.route(/data\/species\.json/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"species":[{"id":"x"}]}' }));
    await h.page.goto(`${BASE}/index.html#/natuur`);
    await h.page.waitForSelector('.book-nav');
    await h.page.waitForTimeout(300);
    expect((await h.page.textContent('.empty')).includes('Het natuurboekje is er nu niet'), 'geen melding zonder boekje');
    expect(h.page.errors.length === 0, h.page.errors[0]);
    await h.context.close();
    expect(g.page.errors.length === 0, g.page.errors[0]);
    await g.context.close();
    expect(page.errors.length === 0, page.errors[0]);
    await f.context.close();
  });

  // ---------- Menu ----------
  await check('menu: tekstgrootte blijft na heropenen, piepje en stem uit en aan, uitleg, bronnen, feedback via het deelvenster en via mail', async () => {
    const f = await open({ init: () => {
      window.__shared = [];
      navigator.share = (data) => { window.__shared.push(data); return window.__shareFails ? Promise.reject(new Error('weg')) : Promise.resolve(); };
    } });
    await f.context.route(/api\.open-meteo\.com/, (r) => r.abort());
    const { page } = f;
    await page.goto(BASE + '/index.html#/routes');
    await page.waitForSelector('.card');
    const size = () => page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
    const normal = await size();
    await page.click('[data-action="menu"]');
    await page.waitForSelector('#modal [data-action="set-text"]');
    await audit(page, 'menu');
    await shot(page, '34-menu');
    await page.click('[data-action="set-text"][data-size="extra"]');
    expect((await page.getAttribute('[data-size="extra"]', 'aria-pressed')) === 'true', 'grootte niet gekozen');
    expect((await size()) > normal * 1.15, `tekst niet groter: ${await size()} tegen ${normal}`);
    // Piepje en stem
    expect((await page.getAttribute('[data-action="set-sound"]', 'aria-pressed')) === 'true', 'piepje staat niet standaard aan');
    await page.click('[data-action="set-sound"]');
    expect((await page.textContent('[data-action="set-sound"] .state')) === 'Uit', 'piepje ging niet uit');
    await page.click('#modal [data-action="close-modal"]');
    await audit(page, 'routes met extra grote tekst');
    await shot(page, '35-extra-groot');
    for (const hash of ['#/route/' + tricht.id, '#/gelopen', '#/zoekkaart', '#/maak']) {
      await page.goto(BASE + '/index.html' + hash);
      await page.waitForSelector('.menu-btn');
      await page.waitForTimeout(250);
      await audit(page, `extra grote tekst op ${hash}`);
    }
    await page.goto('about:blank'); await page.goto(BASE + '/index.html#/routes');
    await page.waitForSelector('.card');
    expect((await size()) > normal * 1.15, 'tekstgrootte is niet onthouden');
    await page.click('[data-action="menu"]');
    expect((await page.textContent('[data-action="set-sound"] .state')) === 'Uit', 'piepje is niet onthouden');
    await page.click('[data-action="set-text"][data-size="normaal"]');
    expect(Math.abs((await size()) - normal) < 0.1, 'terug naar normaal lukt niet');
    // Uitleg en bronnen, en terug naar het menu
    await page.click('[data-action="help"]');
    expect((await page.textContent('#modal h2')) === 'Zo werkt de app', 'uitleg opent niet');
    await audit(page, 'uitleg');
    await page.click('#modal [data-action="menu"]');
    await page.click('[data-action="about"]');
    const about = await page.textContent('#modal');
    expect(about.includes('versie v') && about.includes('OpenStreetMap') && about.includes('CC BY-NC') && about.includes('iNaturalist') && about.includes('alleen op deze telefoon'), 'bronnen of versie ontbreken');
    await page.click('#modal [data-action="menu"]');
    // Feedback: leeg mag niet, daarna via het deelvenster
    await page.click('[data-action="feedback"]');
    await page.waitForSelector('#feedback-text');
    await audit(page, 'feedback');
    await shot(page, '36-feedback');
    await page.click('[data-action="feedback-send"]');
    expect((await page.textContent('#modal [role="status"]')).includes('Schrijf eerst iets'), 'leeg bericht werd verstuurd');
    expect((await page.evaluate(() => window.__shared.length)) === 0, 'leeg bericht gedeeld');
    await page.fill('#feedback-text', 'De letters bij de pont zijn te klein.');
    await page.evaluate(() => { window.__shareFails = true; });
    await page.click('[data-action="feedback-send"]');
    await page.waitForTimeout(150);
    expect((await page.inputValue('#feedback-text')) === 'De letters bij de pont zijn te klein.', 'tekst weg na een weggetikt deelvenster');
    await page.evaluate(() => { window.__shareFails = false; });
    await page.click('[data-action="feedback-send"]');
    await page.waitForFunction(() => document.querySelector('#modal h2')?.textContent === 'Dank je wel');
    const shared = await page.evaluate(() => window.__shared[window.__shared.length - 1]);
    expect(/^De letters bij de pont zijn te klein\.\n\n\(Wandel-app West Betuwe v\d+, scherm routes\)$/.test(shared.text), `gedeeld: ${JSON.stringify(shared)}`);
    expect(Object.keys(shared).length === 1, 'meer dan alleen tekst gedeeld');
    await page.click('#modal [data-action="close-modal"]');
    // Het menu is er op elk scherm met een kop, en niet tijdens het wandelen
    for (const hash of ['#/kaart', '#/bewaard', '#/gelopen', '#/vondsten', '#/route/' + tricht.id]) {
      await page.goto(BASE + '/index.html' + hash);
      await page.waitForSelector('.menu-btn');
    }
    expect(page.errors.length === 0, page.errors[0]);
    await f.context.close();

    // Zonder deelvenster: een mail zonder ontvanger
    const g = await open({ init: () => { delete Navigator.prototype.share; navigator.share = undefined; } });
    await g.context.route(/api\.open-meteo\.com/, (r) => r.abort());
    await g.page.goto(BASE + '/index.html#/routes');
    await g.page.waitForSelector('.card');
    await g.page.click('[data-action="menu"]'); await g.page.click('[data-action="feedback"]');
    await g.page.fill('#feedback-text', 'Mooi & fijn');
    // De app opent een mail zonder ontvanger. Dat laadt geen pagina; de inhoud van het adres is in de rekentests bewaakt.
    await g.page.click('[data-action="feedback-send"]');
    await g.page.waitForTimeout(200);
    expect(g.page.errors.length === 0, g.page.errors[0]);
    await g.context.close();
  });

  // ---------- Vondsten en zoekkaart ----------
  await check('vondsten: foto maken, soort en tekst kiezen, bewaren, terugvinden na heropenen, groot bekijken, verwijderen met bevestiging', async () => {
    const f = await open();
    await f.context.route(/api\.open-meteo\.com/, (r) => r.abort());
    const { page } = f;
    await page.goto(BASE + '/index.html#/vondsten');
    await page.waitForSelector('[data-action="find-new"]');
    expect((await page.textContent('.empty')).includes('Nog geen vondsten'), 'geen uitleg bij nul vondsten');
    const links = await page.locator('a.more').evaluateAll((els) => els.map((e) => e.href));
    expect(links.length === 3 && links.every((u) => /^https:\/\/apps\.apple\.com\/nl\/app\/id\d+$/.test(u)), `links: ${links}`);
    await audit(page, 'vondsten leeg');
    const photo = Buffer.from((await page.evaluate(() => {
      const c = document.createElement('canvas'); c.width = 2000; c.height = 1500;
      const g = c.getContext('2d'); g.fillStyle = '#3a7'; g.fillRect(0, 0, 2000, 1500); g.fillStyle = '#fff'; g.fillRect(600, 400, 800, 700);
      return c.toDataURL('image/jpeg', 0.8).split(',')[1];
    })), 'base64');
    const snap = async (selector) => {
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click(selector)]);
      await chooser.setFiles({ name: 'foto.jpg', mimeType: 'image/jpeg', buffer: photo });
      await page.waitForSelector('#modal [data-action="find-save"]');
    };
    await snap('[data-action="find-new"]');
    await audit(page, 'nieuwe vondst');
    await shot(page, '27-nieuwe-vondst');
    await page.fill('#find-note', 'Ooievaar op het nest');
    await page.click('[data-action="find-kind"][data-kind="vogel"]');
    expect((await page.inputValue('#find-note')) === 'Ooievaar op het nest', 'tekst weg na het kiezen van een soort');
    expect((await page.getAttribute('[data-kind="vogel"]', 'aria-pressed')) === 'true', 'soort niet gekozen');
    // Twee keer tikken op Bewaar geeft één vondst
    await page.evaluate(() => { const b = document.querySelector('[data-action="find-save"]'); b.click(); b.click(); });
    await page.waitForSelector('.find-tile');
    expect((await page.locator('.find-tile').count()) === 1, 'niet precies één vondst');
    expect((await page.textContent('.find-tile .cap')) === 'Ooievaar op het nest', 'bijschrift klopt niet');
    await page.goto('about:blank'); await page.goto(BASE + '/index.html#/vondsten');
    await page.waitForSelector('.find-tile');
    await page.click('.find-tile');
    await page.waitForSelector('#modal .find-photo');
    await page.waitForFunction(() => document.querySelector('#modal .find-photo').naturalWidth > 0);
    const size = await page.evaluate(() => { const i = document.querySelector('#modal .find-photo'); return [i.naturalWidth, i.naturalHeight]; });
    expect(size[0] === 1280 && size[1] === 960, `bewaarde foto is ${size.join('x')}, verwacht 1280x960`);
    expect((await page.textContent('#modal')).includes('Vogel') && (await page.textContent('#modal')).includes('vandaag') && (await page.textContent('#modal')).includes('bij Tricht'), `gegevens: ${(await page.textContent('#modal')).slice(0, 120)}`);
    await audit(page, 'vondst bekijken');
    await shot(page, '28-vondst');
    await page.click('[data-action="find-remove"]');
    await page.click('#modal [data-action="close-modal"]');
    expect((await page.locator('.find-tile').count()) === 1, '"Nee" verwijderde toch');
    await page.click('.find-tile'); await page.waitForSelector('[data-action="find-remove"]');
    await page.click('[data-action="find-remove"]'); await page.click('[data-action="find-remove-yes"]');
    await page.waitForSelector('.empty');
    // Geen foto maar iets anders: nette melding
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-action="find-new"]')]);
    await chooser.setFiles({ name: 'foto.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('dit is geen foto') });
    await page.waitForSelector('#modal h2');
    expect((await page.textContent('#modal h2')) === 'Dat lukte niet', 'geen melding bij een onleesbare foto');
    await page.click('#modal [data-action="close-modal"]');
    // "Niet bewaren" bewaart niets
    await snap('[data-action="find-new"]');
    await page.click('[data-action="find-discard"]');
    expect((await page.locator('.find-tile').count()) === 0, '"Niet bewaren" bewaarde toch');

    // Zoekkaart
    await page.click('.book-nav a[href="#/zoekkaart"]');
    await page.waitForSelector('.card-tile');
    expect((await page.locator('.card-tile').count()) === 12, 'geen twaalf vakjes');
    expect((await page.textContent('.score')) === '0 van 12 gevonden', 'beginstand klopt niet');
    await audit(page, 'zoekkaart');
    await snap('.card-tile[data-item="molen"]');
    expect((await page.textContent('#modal .goal')).includes('een molen'), 'vakje staat niet in het venster');
    await page.click('[data-action="find-save"]');
    await page.waitForSelector('.card-tile.found');
    expect((await page.textContent('.score')) === '1 van 12 gevonden', 'vondst telt niet op de kaart');
    expect((await page.locator('.card-tile.found').count()) === 1, 'niet precies één vakje gevonden');
    await shot(page, '29-zoekkaart');
    await page.click('.card-tile.found');
    await page.waitForSelector('#modal .find-photo');
    await page.click('#modal [data-action="close-modal"]');

    // Onderweg: de cameraknop in de wandelmodus
    await page.goto(`${BASE}/index.html#/route/${tricht.id}`); await page.waitForSelector('[data-action="start-walk"]');
    await page.click('[data-action="start-walk"]'); await page.waitForSelector('.walk-bottom [data-action="find-new"]');
    await setPos(f.context, page, tricht.line[2]);
    while (await page.locator('#walk-card [data-action="close-card"]').count()) await page.click('[data-action="close-card"]');
    for (const a of ['close-wake-note']) if (await page.locator(`[data-action="${a}"]`).count()) await page.click(`[data-action="${a}"]`);
    await audit(page, 'wandelen met cameraknop');
    await shot(page, '30-wandelen-knoppen');
    await snap('.walk-bottom [data-action="find-new"]');
    await page.click('[data-action="find-save"]');
    await page.waitForFunction(() => document.querySelector('#modal h2')?.textContent === 'Bewaard');
    await page.click('#modal [data-action="close-modal"]');
    expect(await page.evaluate(() => Boolean(window.__wwb.getWalk())), 'wandeling is gestopt door een vondst');
    await page.click('[data-action="stop-walk"]'); await page.click('#modal [data-action="finish-walk"]');
    await page.goto(BASE + '/index.html#/vondsten'); await page.waitForSelector('.find-tile');
    expect((await page.locator('.find-tile').count()) === 2, 'vondst van onderweg staat niet in de lijst');
    await page.click('.find-tile'); await page.waitForSelector('#modal .find-photo');
    expect((await page.textContent('#modal')).includes('Tijdens Rondje Tricht'), 'route staat niet bij de vondst');
    expect(page.errors.length === 0, page.errors[0]);
    await f.context.close();
  });

  await check('klein scherm (iPhone SE): niets valt buiten beeld', async () => {
    await page.goto(BASE + '/index.html');
    await page.waitForSelector('.card');
    await audit(page, 'routes klein');
    await shot(page, '18-klein-routes');
    await page.goto(`${BASE}/index.html#/route/${tricht.id}`);
    await page.waitForSelector('[data-action="start-walk"]');
    await audit(page, 'route klein');
    await page.click('[data-action="start-walk"]');
    await page.waitForSelector('.walk-top .big');
    await setPos(context, page, tricht.line[3]);
    await page.waitForTimeout(500);
    await shot(page, '19-klein-wandelen');
    await audit(page, 'wandelen klein');
    const mapVisible = await page.evaluate(() => {
      const top = document.querySelector('.walk-top').getBoundingClientRect().bottom;
      const bottom = (document.querySelector('.poi-card') || document.querySelector('.walk-bottom')).getBoundingClientRect().top;
      return bottom - top;
    });
    expect(mapVisible > 120, `maar ${Math.round(mapVisible)} px kaart zichtbaar`);
  });
  await context.close();

  await browser.close();
  const bad = results.filter((r) => !r.ok);
  console.log(`\n${results.length - bad.length} van ${results.length} controles geslaagd`);
  process.exit(bad.length ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(2); });
