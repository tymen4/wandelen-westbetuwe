// Proefwandeling van elke route in de echte app, in een telefoonbrowser met nagebootste locatie.
// Gebruik: node tests-e2e/walk-all.cjs [http://localhost:8765] [map-voor-schermafbeeldingen]
const fs = require('fs');
const path = require('path');
const { chromium, devices } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:8765';
const SHOTS = process.argv[3] || null;
const routes = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'routes.json'), 'utf8')).routes;

function pointsAlong(line, step) {
  const d = (a, b) => Math.hypot(((b[1] - a[1]) * Math.PI / 180) * Math.cos((a[0] * Math.PI) / 180), ((b[0] - a[0]) * Math.PI) / 180) * 6371000;
  const out = [line[0]];
  let carry = 0;
  for (let i = 1; i < line.length; i++) {
    const seg = d(line[i - 1], line[i]);
    let at = step - carry;
    while (at < seg) {
      const t = at / seg;
      out.push([line[i - 1][0] + (line[i][0] - line[i - 1][0]) * t, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * t]);
      at += step;
    }
    carry = (carry + seg) % step;
  }
  out.push(line[line.length - 1]);
  return out;
}

(async () => {
  const proxy = process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } : undefined;
  const browser = await chromium.launch({ proxy });
  const results = [];
  for (const [index, route] of routes.entries()) {
    const context = await browser.newContext({
      ...devices['iPhone 13'], locale: 'nl-NL', permissions: ['geolocation'],
      geolocation: { latitude: route.line[0][0], longitude: route.line[0][1], accuracy: 8 },
    });
    // Kaarttegels zijn hier niet nodig en maken 79 wandelingen traag
    await context.route(/service\.pdok\.nl/, (r) => r.abort());
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const res = { name: route.name, km: route.km, problems: [] };
    try {
      await page.goto(`${BASE}/index.html#/route/${encodeURIComponent(route.id)}`);
      await page.waitForSelector('[data-action="start-walk"]');
      const listed = await page.locator('.poi-row').count();
      await page.click('[data-action="start-walk"]');
      await page.waitForSelector('.walk-top .big');
      const pts = pointsAlong(route.line, 30);
      let cards = 0, offAlerts = 0, finished = false, lastRemaining = '';
      for (const p of pts) {
        await context.setGeolocation({ latitude: p[0], longitude: p[1], accuracy: 8 });
        // wacht tot de app deze meting verwerkt heeft
        await page.waitForFunction(([la, ln]) => {
          const me = window.__wwb.state.me;
          return me && Math.abs(me[0] - la) < 1e-7 && Math.abs(me[1] - ln) < 1e-7;
        }, p, { timeout: 5000 });
        // Bij aankomst staat "Je bent er!" over een eventueel kaartje heen
        if (await page.locator('#modal [data-action="finish-walk"]').count()) { finished = true; break; }
        while (await page.locator('#walk-card .poi-card').count()) {
          cards++;
          await page.click('[data-action="close-card"]');
        }
        if (await page.locator('.walk-alert').count()) offAlerts++;
        lastRemaining = await page.textContent('.walk-top .big');
      }
      // Wat de app zelf als melding heeft afgevuurd, tegenover de kaartjes die op het scherm kwamen
      const fired = await page.evaluate(() => window.__wwb.getWalk()?.fired ?? null);
      res.listed = listed; res.cards = cards;
      if (fired !== null && cards < fired - 1) res.problems.push(`${cards} kaartjes gezien, ${fired} meldingen afgevuurd`);
      if (!finished) res.problems.push(`geen aankomst (stand: ${lastRemaining})`);
      if (offAlerts) res.problems.push(`${offAlerts}x melding "van de route af"`);
      if (finished) {
        if (SHOTS && index % 20 === 0) await page.screenshot({ path: path.join(SHOTS, `aankomst-${index}.png`) });
        await page.click('#modal [data-action="finish-walk"]');
        await page.waitForSelector('[data-action="start-walk"]');
      }
      if (errors.length) res.problems.push('fout in de browser: ' + errors[0]);
    } catch (err) {
      res.problems.push('test liep vast: ' + String(err.message).split('\n')[0]);
    }
    results.push(res);
    console.log(`${res.problems.length ? 'FOUT' : 'ok  '} ${route.name} (${route.km} km, ${res.cards ?? '?'} meldingen)${res.problems.length ? ': ' + res.problems.join('; ') : ''}`);
    await context.close();
  }
  await browser.close();
  const bad = results.filter((r) => r.problems.length);
  const kmTotal = results.reduce((s, r) => s + r.km, 0);
  console.log(`\n${results.length - bad.length} van ${results.length} proefwandelingen geslaagd, ${Math.round(kmTotal)} km, ${results.reduce((s, r) => s + (r.cards || 0), 0)} POI-meldingen`);
  process.exit(bad.length ? 1 : 0);
})();
