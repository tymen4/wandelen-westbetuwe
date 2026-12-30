// Aanval op de app: vijandige data, kapotte adressen, laadfouten, onzin van de GPS, dubbel tikken, willekeurig tikken.
// Gebruik: node tests-e2e/attack.cjs [http://localhost:8765] [aantal-willekeurige-tikken]
// De rekenserver voor rondjes wordt nagebootst: deze test stuurt geen verzoeken naar buiten.
const fs = require('fs');
const path = require('path');
const { chromium, devices } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:8765';
const TAPS = Number(process.argv[3] || 1500);
const DATA = path.join(__dirname, '..', 'data');
const routes = JSON.parse(fs.readFileSync(path.join(DATA, 'routes.json'), 'utf8'));
const pois = JSON.parse(fs.readFileSync(path.join(DATA, 'pois.json'), 'utf8'));
const tricht = routes.routes.find((r) => r.id === 'osm-11915778');
const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined;
const XSS = '<img src=x onerror="window.__xss=1"><script>window.__xss=1</script>';
const LONG = 'Hottentottententententoonstellingsterrein'.repeat(8);

let browser;
const results = [];
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };
async function check(name, fn) {
  try { await fn(); results.push(true); console.log('ok   ' + name); }
  catch (err) { results.push(false); console.log('FOUT ' + name + ': ' + String(err.message).split('\n')[0].slice(0, 400)); }
}

// Een nagebootste rekenserver: rechte lijn heen, boog terug
function fakeBrouter(counter) {
  return async (route) => {
    counter.n++;
    const q = new URL(route.request().url()).searchParams;
    const pts = (q.get('lonlats') || '').split('|').map((p) => p.split(',').map(Number));
    const [a, b] = pts.length > 1 ? pts : [pts[0], [pts[0][0] + 0.01, pts[0][1] + 0.005]];
    const bend = q.get('nogos') ? 0.004 : 0;
    const coords = [];
    for (let i = 0; i <= 20; i++) { const t = i / 20; coords.push([a[0] + (b[0] - a[0]) * t + Math.sin(Math.PI * t) * bend, a[1] + (b[1] - a[1]) * t - Math.sin(Math.PI * t) * bend]); }
    await new Promise((r) => setTimeout(r, 150));
    await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ features: [{ geometry: { coordinates: coords } }] }) });
  };
}

async function open(opts = {}) {
  const context = await browser.newContext({
    ...devices[opts.device || 'iPhone 13'], locale: 'nl-NL', serviceWorkers: 'block',
    permissions: ['geolocation'], geolocation: { latitude: tricht.line[0][0], longitude: tricht.line[0][1], accuracy: 8 },
  });
  const counter = { n: 0 };
  await context.route(/brouter\.de/, opts.brouter || fakeBrouter(counter));
  await context.route(/service\.pdok\.nl/, (r) => r.abort());
  // Niets naar buiten: een tik op een externe link mag de test niet van de app af sturen
  await context.route((url) => !url.href.startsWith(BASE) && !/brouter\.de|service\.pdok\.nl/.test(url.host), (r) => r.abort());
  for (const [file, handler] of Object.entries(opts.data || {})) await context.route(new RegExp(`/data/${file}\\.json`), handler);
  if (opts.init) await context.addInitScript(opts.init, opts.initArg);
  const page = await context.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('dialog', (d) => { page.errors.push('venster: ' + d.message()); d.dismiss().catch(() => {}); });
  return { context, page, counter };
}

// Wat op elk moment moet gelden, wat de gebruiker ook doet
async function invariants(page) {
  const found = await page.evaluate(() => {
    const out = [];
    const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
    if (window.__xss) out.push('script uit data is uitgevoerd');
    const over = document.scrollingElement.scrollWidth - window.innerWidth;
    if (over > 1) out.push(`scherm is ${over} px te breed`);
    const text = ['#topbar', '#content', '#walk', '#modal'].map((s) => { const e = document.querySelector(s); return e && vis(e) ? e.innerText : ''; }).join('\n');
    const bad = text.match(/.{0,25}(NaN|undefined|\bnull\b|Infinity|\[object|-\d+ ?(m|km)\b).{0,25}/);
    if (bad) out.push('onzin in beeld: ' + bad[0].replace(/\n/g, ' '));
    // Alleen in de wandelmodus: in het dagboek is "Nog 400 km tot 5000 km" een gewone zin
    const km = document.body.dataset.view === 'wandel' ? text.match(/Nog (\d[\d.,]*) km/) : null;
    if (km && parseFloat(km[1].replace('.', '').replace(',', '.')) > 60) out.push('onmogelijke afstand: ' + km[0]);
    const view = document.body.dataset.view;
    const modalOpen = !document.querySelector('#modal').hidden;
    const hit = (el) => { const r = el.getBoundingClientRect(); const x = Math.min(Math.max(r.left + r.width / 2, 1), innerWidth - 1), y = r.top + r.height / 2; if (y < 0 || y > innerHeight) return true; const t = document.elementFromPoint(x, y); return Boolean(t && (t === el || el.contains(t))); };
    let exits;
    if (modalOpen) exits = [...document.querySelectorAll('#modal [data-action]')];
    else if (view === 'wandel') exits = [...document.querySelectorAll('[data-action="stop-walk"], [data-action="close-card"], [data-action="quest-answer"], [data-action="quest-next"]')];
    else exits = [...document.querySelectorAll('.tabs a, [data-action="back"], [data-action="reload"]')];
    if (!exits.some((e) => vis(e) && hit(e))) out.push(`geen uitweg (scherm ${view}, venster ${modalOpen})`);
    for (const el of document.querySelectorAll('button, a, select')) {
      if (!vis(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 43.5 || r.height < 43.5) out.push(`te klein: ${(el.textContent || '').trim().slice(0, 20)} ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return out;
  });
  return [...found, ...page.errors.splice(0).map((e) => 'fout in de browser: ' + e)];
}
const clean = async (page, where) => { const f = await invariants(page); expect(f.length === 0, `${where}: ${f.slice(0, 3).join(' | ')}`); };

(async () => {
  browser = await chromium.launch({ proxy });

  // ---------- Vijandige data ----------
  await check('scriptcode en eindeloze namen in routes en punten: niets wordt uitgevoerd, niets valt buiten beeld', async () => {
    const r = JSON.parse(JSON.stringify(routes));
    const t = r.routes.find((x) => x.id === tricht.id);
    t.name = XSS + LONG; t.place = XSS; t.operator = XSS; t.website = 'javascript:window.__xss=1';
    const p = JSON.parse(JSON.stringify(pois));
    for (const q of p.pois.slice(0, 400)) { q.name = XSS + LONG; q.url = 'javascript:window.__xss=1'; q.hours = XSS; q.text = XSS; q.textSource = 'javascript:window.__xss=1'; q.monument = 'data:text/html,<script>1</script>'; }
    const { context, page } = await open({ data: {
      routes: (rt) => rt.fulfill({ contentType: 'application/json', body: JSON.stringify(r) }),
      pois: (rt) => rt.fulfill({ contentType: 'application/json', body: JSON.stringify(p) }),
    } });
    await page.goto(BASE + '/index.html'); await page.waitForSelector('.card'); await clean(page, 'lijst');
    await page.goto(`${BASE}/index.html#/route/${tricht.id}`); await page.waitForSelector('[data-action="start-walk"]'); await clean(page, 'route');
    const hrefs = await page.evaluate(() => [...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')).filter((h) => /^(javascript|data):/i.test(h)));
    expect(hrefs.length === 0, 'gevaarlijke link op de routepagina: ' + hrefs[0]);
    if (await page.locator('.poi-row').count()) {
      await page.click('.poi-row >> nth=0'); await page.waitForSelector('#modal .box'); await clean(page, 'punt');
      const bad = await page.evaluate(() => [...document.querySelectorAll('#modal a[href]')].map((a) => a.getAttribute('href')).filter((h) => !/^https?:/i.test(h)));
      expect(bad.length === 0, 'gevaarlijke link in het venster van een punt: ' + bad[0]);
      await page.click('[data-action="close-modal"]');
    }
    await page.click('[data-action="start-walk"]'); await page.waitForSelector('.walk-top .big');
    for (const i of [2, 5, 9, 14]) { await context.setGeolocation({ latitude: tricht.line[i][0], longitude: tricht.line[i][1], accuracy: 8 }); await page.waitForTimeout(250); await clean(page, 'wandelen'); }
    await context.close();
  });

  // ---------- Kapotte adressen ----------
  await check('kapotte en vijandige adressen: altijd een bruikbaar scherm', async () => {
    const { context, page } = await open();
    const hashes = ['#/route/%', '#/route/%E0%A4%A', '#/route/bestaat-niet', '#/route/', '#/route/' + encodeURIComponent(XSS), '#/' + XSS, '#/wandel', '#/voorstellen',
      '#/route/voorstel-1', '#//', '#', '#/bewaard/extra/stukken', '#/route/' + 'a'.repeat(20000), '#/kaart?x=1', '#/__proto__', '#/route/__proto__', '#/constructor'];
    for (const h of hashes) {
      await page.goto('about:blank'); await page.goto(BASE + '/index.html' + h); await page.waitForTimeout(500); await clean(page, 'koud ' + h.slice(0, 30));
    }
    await page.goto(BASE + '/index.html'); await page.waitForSelector('.card');
    for (const h of hashes) { await page.evaluate((x) => { location.hash = x; }, h); await page.waitForTimeout(150); await clean(page, 'warm ' + h.slice(0, 30)); }
    await context.close();
  });

  // ---------- Databestanden die niet of half aankomen ----------
  for (const file of ['routes', 'pois', 'places']) {
    await check(`${file}.json ontbreekt, is kapot of heeft de verkeerde vorm: nette melding met "Opnieuw proberen"`, async () => {
      for (const [label, handler] of [
        ['404', (rt) => rt.fulfill({ status: 404, body: 'weg' })],
        ['geen JSON', (rt) => rt.fulfill({ contentType: 'application/json', body: '{"routes": [' })],
        ['html', (rt) => rt.fulfill({ contentType: 'text/html', body: '<html>storing</html>' })],
        ['{}', (rt) => rt.fulfill({ contentType: 'application/json', body: '{}' })],
        ['null', (rt) => rt.fulfill({ contentType: 'application/json', body: 'null' })],
        ['lijst met rommel', (rt) => rt.fulfill({ contentType: 'application/json', body: JSON.stringify({ [file]: [null, 5, 'x', {}, { id: 7 }, { id: 'a', line: 'nee' }] }) })],
        ['verbinding verbroken', (rt) => rt.abort()],
      ]) {
        const { context, page } = await open({ data: { [file]: handler } });
        await page.goto(BASE + '/index.html'); await page.waitForTimeout(700);
        await clean(page, label);
        const broken = label !== 'lijst met rommel';
        if (broken) expect(await page.locator('[data-action="reload"]').count(), `${label}: geen knop "Opnieuw proberen"`);
        for (const h of ['#/kaart', '#/bewaard', '#/maak', '#/route/osm-11915778', '#/routes']) { await page.evaluate((x) => { location.hash = x; }, h); await page.waitForTimeout(150); await clean(page, `${label} ${h}`); }
        await context.close();
      }
    });
  }

  // ---------- Onzin van de GPS ----------
  await check('GPS geeft NaN, niets, tekst, 0,0, Australië en 500 metingen tegelijk: geen fout, geen onzin in beeld', async () => {
    const { context, page } = await open({ init: () => {
      const subs = [];
      window.__gps = (coords) => subs.forEach((cb) => cb(coords === 'leeg' ? {} : coords === 'niets' ? null : { coords }));
      window.__gpsErr = (code) => (window.__gpsErrs || []).forEach((cb) => cb({ code }));
      window.__gpsErrs = [];
      const fake = {
        watchPosition: (ok, err) => { subs.push(ok); window.__gpsErrs.push(err); return subs.length; },
        clearWatch: () => {},
        getCurrentPosition: (ok) => ok({ coords: { latitude: 51.889, longitude: 5.27, accuracy: 8 } }),
      };
      Object.defineProperty(navigator, 'geolocation', { value: fake, configurable: true });
    } });
    await page.goto(`${BASE}/index.html#/route/${tricht.id}`); await page.waitForSelector('[data-action="start-walk"]');
    await page.click('[data-action="start-walk"]'); await page.waitForSelector('.walk-top .big');
    const S = tricht.line;
    const feed = async (coords, where) => { await page.evaluate((c) => window.__gps(c), coords); await page.waitForTimeout(60); await clean(page, where); };
    await feed({ latitude: S[0][0], longitude: S[0][1], accuracy: 8 }, 'start');
    for (const [c, where] of [[{ latitude: NaN, longitude: NaN, accuracy: 5 }, 'NaN'], [{ accuracy: 5 }, 'geen coördinaten'], [{ latitude: 'abc', longitude: 'def' }, 'tekst'], ['leeg', 'leeg object'], ['niets', 'null'],
      [{ latitude: 91, longitude: 181, accuracy: 5 }, 'buiten de aarde'], [{ latitude: 0, longitude: 0, accuracy: 5 }, '0,0'], [{ latitude: 0, longitude: 0, accuracy: 5 }, '0,0 nog eens'],
      [{ latitude: -33.86, longitude: 151.2, accuracy: 5 }, 'Australië'], [{ latitude: S[3][0], longitude: S[3][1], accuracy: NaN }, 'nauwkeurigheid NaN'],
      [{ latitude: S[4][0], longitude: S[4][1], accuracy: -5 }, 'nauwkeurigheid negatief'], [{ latitude: S[5][0], longitude: S[5][1], accuracy: 5000 }, 'nauwkeurigheid 5 km'],
      [{ latitude: S[6][0], longitude: S[6][1] }, 'geen nauwkeurigheid']]) await feed(c, where);
    await page.evaluate((p) => { for (let i = 0; i < 500; i++) window.__gps({ latitude: p[0] + ((i * 7) % 11 - 5) * 1e-5, longitude: p[1] + ((i * 3) % 7 - 3) * 1e-5, accuracy: 8 }); }, S[6]);
    await page.waitForTimeout(300); await clean(page, '500 metingen tegelijk');
    for (const code of [1, 2, 3, 99]) { await page.evaluate((c) => window.__gpsErr(c), code); await page.waitForTimeout(60); await clean(page, 'fout ' + code); }
    await feed({ latitude: S[8][0], longitude: S[8][1], accuracy: 8 }, 'herstel');
    expect(/^Nog \d,\d km/.test(await page.textContent('.walk-top .big')), `na herstel: ${await page.textContent('.walk-top .big')}`);
    expect((await page.locator('#modal [data-action="finish-walk"]').count()) === 0, 'valse "Je bent er!"');
    await context.close();
  });

  // ---------- Ongeduldig tikken ----------
  await check('rondje maken: drie keer tikken en tussendoor een andere afstand kiezen geeft één zoekactie', async () => {
    const { context, page, counter } = await open();
    await page.goto(BASE + '/index.html#/maak'); await page.waitForSelector('#make-from');
    await page.selectOption('#make-from', 'Tricht');
    await page.click('[data-action="make-go"]');
    await page.click('[data-km="8"]');
    expect(await page.isDisabled('[data-action="make-go"]'), 'knop is weer aan na een tik op een afstand');
    await page.evaluate(() => { for (let i = 0; i < 3; i++) document.querySelector('[data-action="make-go"]').click(); });
    await page.waitForSelector('[data-action="open-proposal"]', { timeout: 30000 });
    expect(counter.n <= 24, `${counter.n} verzoeken aan de rekenserver`);
    await clean(page, 'voorstellen');
    await page.click('[data-action="open-proposal"]'); await page.waitForSelector('[data-action="save"]');
    for (let i = 0; i < 3; i++) { await page.click('[data-action="save"]'); await page.waitForSelector('#modal .box'); await page.click('[data-action="close-modal"]'); }
    const own = await page.evaluate(() => JSON.parse(localStorage.getItem('wwb2:own') || '[]').length);
    expect(own === 1, `${own} keer bewaard na drie tikken op Bewaar`);
    await context.close();
  });
  await check('elke knop twee keer snel achter elkaar: geen fout, geen dubbele wandeling', async () => {
    const { context, page } = await open();
    await page.goto(`${BASE}/index.html#/route/${tricht.id}`); await page.waitForSelector('[data-action="start-walk"]');
    for (const sel of ['[data-action="save"]', '[data-action="reverse"]', '[data-action="start-walk"]']) {
      await page.evaluate((s) => { const el = document.querySelector(s); el.click(); el.click(); }, sel);
      await page.waitForTimeout(250); await clean(page, sel);
    }
    await page.waitForSelector('.walk-top .big');
    while (await page.locator('[data-action="close-card"]').count()) await page.click('[data-action="close-card"]');
    await page.evaluate(() => { const el = document.querySelector('[data-action="stop-walk"]'); el.click(); el.click(); });
    await page.waitForSelector('#modal [data-action="finish-walk"]');
    await page.evaluate(() => { const el = document.querySelector('#modal [data-action="finish-walk"]'); el.click(); el.click(); });
    await page.waitForTimeout(300); await clean(page, 'na dubbel stoppen');
    expect((await page.evaluate(() => document.body.dataset.view)) === 'route', 'niet terug op de routepagina');
    await context.close();
  });
  await check('opslag die weigert (privévenster): bewaren zegt eerlijk dat het niet lukt, wandelen en stoppen werken', async () => {
    const { context, page } = await open({ init: () => { Storage.prototype.setItem = () => { throw new DOMException('vol', 'QuotaExceededError'); }; Storage.prototype.removeItem = () => { throw new Error('nee'); }; } });
    await page.goto(`${BASE}/index.html#/route/${tricht.id}`); await page.waitForSelector('[data-action="save"]');
    await page.click('[data-action="save"]'); await page.waitForSelector('#modal .box');
    expect(/lukt niet/.test(await page.textContent('#modal')), await page.textContent('#modal'));
    await page.click('[data-action="close-modal"]');
    await page.click('[data-action="start-walk"]'); await page.waitForSelector('.walk-top .big'); await page.waitForTimeout(300);
    while (await page.locator('[data-action="close-card"]').count()) await page.click('[data-action="close-card"]');
    await page.click('[data-action="stop-walk"]'); await page.click('#modal [data-action="finish-walk"]'); await page.waitForTimeout(200);
    await clean(page, 'na stoppen');
    expect((await page.evaluate(() => document.body.dataset.view)) === 'route', 'zit vast in de wandelmodus');
    await context.close();
  });

  await check('knoppen uit de wandelmodus die nog een tik krijgen nadat de wandeling gestopt is', async () => {
    const { context, page } = await open();
    await page.goto(`${BASE}/index.html#/route/${tricht.id}`); await page.waitForSelector('[data-action="start-walk"]');
    for (const action of ['mute-off', 'close-card', 'close-wake-note', 'close-flip-note', 'quest-answer', 'quest-next', 'quest-missed', 'stop-walk', 'finish-walk', 'where']) {
      await page.evaluate((a) => { const b = document.createElement('button'); b.dataset.action = a; document.querySelector('#content').append(b); b.click(); b.remove(); }, action);
      await page.waitForTimeout(80);
      const errs = page.errors.splice(0);
      expect(errs.length === 0, `${action}: ${errs[0]}`);
    }
    await page.evaluate(() => { const m = document.querySelector('#modal'); if (!m.hidden) m.querySelector('[data-action]').click(); });
    await context.close();
  });

  await check('bewaarde speurtocht die beschadigd is of scriptcode bevat: gewone wandeling of nette vraag, nooit een fout', async () => {
    const evil = '<img src=x onerror="window.__hacked=1"><script>window.__hacked=1</script>';
    const stop = (i, extra = {}) => ({ id: `s${i}`, name: `Punt ${i}`, cat: 'kerk', lat: tricht.line[0][0], lng: tricht.line[0][1], along: i * 400, given: null,
      q: { kind: 'jaar', ask: 'Welk jaartal?', quote: 'Gebouwd in ____.', options: ['1800', '1850', '1900'], answer: 1 }, ...extra });
    const broken = [
      'x', 7, [], {}, { stops: null }, { stops: [1, 2, 3] }, { stops: [stop(1), stop(2)] },
      { stops: [stop(1), stop(2), stop(3, { q: { kind: 'jaar', ask: 'x', quote: 'y', options: ['a', 'b'], answer: 0 } })] },
      { stops: [stop(1), stop(2), stop(3, { given: 9 })] },
      { stops: [stop(1), stop(2), stop(3, { lat: 'noord' })] },
      { stops: Array.from({ length: 500 }, (_, i) => stop(i)) },
      { stops: [stop(1), stop(2), stop(3, { q: { kind: 'constructor', ask: 'x', quote: 'y', options: ['a', 'b', 'c'], answer: 0 } })] },
    ];
    for (const quest of broken) {
      const { context, page } = await open({ init: ([route, q]) => { localStorage.setItem('wwb2:walk', JSON.stringify({ route, reversed: false, snap: {}, quest: q })); }, initArg: [tricht, quest] });
      await page.goto(`${BASE}/index.html`);
      await page.waitForSelector('[data-action="resume"]');
      await page.click('[data-action="resume"]');
      await page.waitForSelector('.walk-top .big');
      await page.waitForTimeout(400);
      expect(page.errors.length === 0, `${JSON.stringify(quest).slice(0, 60)}: ${page.errors[0]}`);
      expect((await page.locator('.quest-card, .quest-pin').count()) === 0, `${JSON.stringify(quest).slice(0, 60)}: beschadigde speurtocht toch gestart`);
      await context.close();
    }
    // Geldig van vorm, vijandig van inhoud: de vraag verschijnt als tekst
    const hostile = { stops: [1, 2, 3].map((i) => stop(i, { name: evil, along: i === 1 ? 0 : i * 400,
      q: { kind: 'jaar', ask: evil, quote: evil + ' ____', options: [evil, evil + '2', evil + '3'], answer: 0 } })) };
    const { context, page } = await open({ init: ([route, q]) => { localStorage.setItem('wwb2:walk', JSON.stringify({ route, reversed: false, snap: {}, quest: q })); }, initArg: [tricht, hostile] });
    await page.goto(`${BASE}/index.html`);
    await page.waitForSelector('[data-action="resume"]');
    await page.click('[data-action="resume"]');
    await page.waitForSelector('[data-action="quest-answer"]', { timeout: 8000 });
    expect((await page.textContent('.quest-card .ask')) === evil, 'vraagtekst is niet als tekst getoond');
    await page.click('[data-action="quest-answer"][data-answer="2"]');
    await page.waitForSelector('.quest-card .verdict');
    await page.click('[data-action="quest-next"]');
    await page.waitForTimeout(300);
    expect(!(await page.evaluate(() => window.__hacked)), 'scriptcode uit een bewaarde speurtocht is uitgevoerd');
    expect(page.errors.length === 0, page.errors[0]);
    expect((await page.locator('#walk img, #walk script').count()) === 0, 'opmaak uit de speurtocht in de pagina');
    await context.close();
  });

  await check('dagboek in de opslag beschadigd of met scriptcode: het scherm werkt, niets wordt uitgevoerd', async () => {
    const evil = '<img src=x onerror="window.__hacked=1">';
    const good = { at: Date.now() - 3600e3, routeId: tricht.id, name: evil, km: 4.6, full: true, library: true };
    const variants = ['x', '{', '7', 'null', '{"a":1}', JSON.stringify([null, 5, 'x', { at: 'nu' }, { ...good, km: 'veel' }, { ...good, at: -1 }]),
      JSON.stringify([good, { ...good, at: good.at - 1, km: 99999 }, { ...good, at: good.at - 2, questRight: 9, questTotal: 2 }, { ...good, at: 1e300 }, { ...good, at: good.at - 3, routeId: evil }]),
      JSON.stringify(Array.from({ length: 5000 }, (_, i) => ({ ...good, at: good.at - i * 1000 })))];
    for (const raw of variants) {
      const { context, page } = await open({ init: (v) => { try { localStorage.setItem('wwb2:log', v); } catch { /* lege pagina heeft geen opslag */ } }, initArg: raw });
      for (const hash of ['#/gelopen', '#/routes', `#/route/${tricht.id}`]) {
        await page.goto('about:blank');
        await page.goto(`${BASE}/index.html${hash}`);
        await page.waitForSelector('#content > *');
        await page.waitForTimeout(150);
        const bad = await invariants(page);
        expect(bad.length === 0, `${raw.slice(0, 40)} op ${hash}: ${bad[0]}`);
      }
      expect(!(await page.evaluate(() => window.__hacked)), 'scriptcode uit het dagboek is uitgevoerd');
      expect((await page.locator('#content img').count()) === 0, 'opmaak uit het dagboek in de pagina');
      expect(page.errors.length === 0, `${raw.slice(0, 40)}: ${page.errors[0]}`);
      await context.close();
    }
  });

  await check('vondsten in de opslag beschadigd of met scriptcode: lijst en zoekkaart werken, niets wordt uitgevoerd', async () => {
    const { context, page } = await open();
    await page.goto(`${BASE}/index.html#/vondsten`);
    await page.waitForSelector('[data-action="find-new"]');
    await page.evaluate(() => new Promise((resolve, reject) => {
      const evil = '<img src=x onerror="window.__hacked=1">';
      const req = indexedDB.open('wwb2-vondsten', 1);
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const tx = req.result.transaction(['finds', 'photos'], 'readwrite');
        const now = Date.now();
        const rows = [
          { id: 'a1', at: now, kind: 'vogel', note: evil, place: evil, route: evil, thumb: 'javascript:alert(1)', card: '2027-winter', item: 'molen' },
          { id: 'a2', at: now - 1, kind: '__proto__', note: 7, lat: 'x', thumb: 'data:image/svg+xml;base64,PHN2Zz4=' },
          { id: 'a3', at: 1e300, kind: 'boom' }, { id: 'a4', at: 'nu' }, { id: evil, at: now }, { id: 'a5' }, { id: 'a6', at: now - 2, kind: 'boom', card: evil, item: evil },
          ...Array.from({ length: 700 }, (_, i) => ({ id: `b${i}`, at: now - 1000 - i, kind: 'plant', note: 'x'.repeat(5000) })),
        ];
        for (const r of rows) tx.objectStore('finds').put(r);
        tx.objectStore('photos').put('geen foto maar tekst', 'a1');
        tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
      };
    }));
    for (const hash of ['#/vondsten', '#/zoekkaart', '#/gelopen']) {
      await page.goto('about:blank');
      await page.goto(`${BASE}/index.html${hash}`);
      await page.waitForSelector(hash === '#/gelopen' ? '.book-nav' : hash === '#/vondsten' ? '.find-tile' : '.card-tile');
      await page.waitForTimeout(200);
      const bad = await invariants(page);
      expect(bad.length === 0, `${hash}: ${bad[0]}`);
    }
    await page.goto(`${BASE}/index.html#/vondsten`); await page.waitForSelector('.find-tile');
    expect((await page.locator('.find-tile').count()) === 500, `lijst toont ${await page.locator('.find-tile').count()} vondsten`);
    await page.click('.find-tile[data-id="a1"]');
    await page.waitForSelector('#modal h2');
    await page.waitForTimeout(200);
    expect((await page.textContent('#modal h2')).includes('<img'), 'vijandige tekst is niet als tekst getoond');
    expect((await page.locator('#modal img, #content img[src^="javascript"], #content img[src*="svg"]').count()) === 0, 'onveilig plaatje in de pagina');
    expect(!(await page.evaluate(() => window.__hacked)), 'scriptcode uit een vondst is uitgevoerd');
    expect(page.errors.length === 0, page.errors[0]);
    await context.close();
  });

  // ---------- Willekeurig tikken ----------
  for (const device of ['iPhone 13', 'iPhone SE']) {
    await check(`${TAPS} willekeurige tikken, vegen en terugstappen op ${device}, ook tijdens een wandeling`, async () => {
      const { context, page } = await open({ device });
      let seed = device.length * 7919;
      const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
      await page.goto(BASE + '/index.html'); await page.waitForSelector('.card');
      const size = page.viewportSize();
      const trail = [];
      for (let i = 0; i < TAPS; i++) {
        let did;
        const roll = rand();
        try {
        const roll = rand();
          if (roll < 0.62) {
            // tik op iets tikbaars dat in beeld is
            did = await page.evaluate((r) => {
              const els = [...document.querySelectorAll('button, a, select, [data-action], .leaflet-interactive, .marker-hit')].filter((el) => {
                const b = el.getBoundingClientRect();
                return b.width > 0 && b.height > 0 && b.top < innerHeight && b.bottom > 0 && !/^https?:|^maps:/.test(el.getAttribute('href') || '') && el.dataset.action !== 'reload';
              });
              if (!els.length) return 'niets';
              const el = els[Math.floor(r * els.length)];
              const b = el.getBoundingClientRect();
              const x = Math.min(innerWidth - 2, Math.max(2, b.left + b.width / 2)), y = Math.min(innerHeight - 2, Math.max(2, b.top + b.height / 2));
              const target = document.elementFromPoint(x, y);
              if (target) target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: x, clientY: y }));
              return (el.dataset.action || el.tagName) + ' ' + (el.textContent || '').trim().slice(0, 16);
            }, rand());
          } else if (roll < 0.80) {
            const x = rand() * size.width, y = rand() * size.height;
            await page.touchscreen.tap(x, y); did = `tik ${Math.round(x)},${Math.round(y)}`;
          } else if (roll < 0.86) {
            await page.evaluate(() => history.back()); did = 'terug';
          } else if (roll < 0.90) {
            const h = ['#/routes', '#/kaart', '#/bewaard', '#/maak', `#/route/${tricht.id}`, '#/voorstellen', '#/wandel'][Math.floor(rand() * 7)];
            await page.evaluate((x) => { location.hash = x; }, h); did = h;
          } else if (roll < 0.97) {
            const p = tricht.line[Math.floor(rand() * tricht.line.length)];
            await context.setGeolocation({ latitude: p[0] + (rand() - 0.5) * 0.002, longitude: p[1] + (rand() - 0.5) * 0.002, accuracy: 5 + rand() * 80 }); did = 'gps';
          } else {
            await page.evaluate((y) => window.scrollTo(0, y), rand() * 3000); did = 'scrol';
          }
} catch (err) {
          if (!/context was destroyed|navigation/i.test(err.message)) throw err;
          await page.waitForLoadState('load').catch(() => {}); did = 'herladen';
        }
        trail.push(did); if (trail.length > 8) trail.shift();
        if (!page.url().startsWith(BASE)) await page.goto(BASE + '/index.html');
        if (i % 5 === 4) {
          await page.waitForTimeout(40);
          const f = (await invariants(page).catch(() => [])).filter((x) => !x.startsWith('te klein'));
          expect(f.length === 0, `na tik ${i + 1} (${trail.join(' > ')}): ${f.slice(0, 2).join(' | ')}`);
        }
      }
      await context.close();
    });
  }

  await browser.close();
  const bad = results.filter((r) => !r).length;
  console.log(`\n${results.length - bad} van ${results.length} aanvallen doorstaan`);
  process.exit(bad ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(2); });
