// Rooktest in een telefoonbrowser met nagebootste locatie.
// Gebruik: start een webserver in de hoofdmap (python3 -m http.server 8765) en draai
//   node tests-e2e/smoke.cjs [http://localhost:8765] [map-voor-schermafbeeldingen]
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { chromium, devices } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:8765';
const SHOTS = process.argv[3] || null;
const ROUTE_ID = 'osm-11915778'; // Rondje Tricht

const routes = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'routes.json'), 'utf8')).routes;
const route = routes.find((r) => r.id === ROUTE_ID);

// Punten om de 40 m langs de lijn
function walkPoints(line, step = 40) {
  const R = 6371000;
  const d = (a, b) => {
    const x = ((b[1] - a[1]) * Math.PI / 180) * Math.cos((a[0] * Math.PI) / 180);
    const y = ((b[0] - a[0]) * Math.PI) / 180;
    return Math.hypot(x, y) * R;
  };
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
  const context = await browser.newContext({
    ...devices['iPhone 13'], locale: 'nl-NL', permissions: ['geolocation'],
    geolocation: { latitude: route.line[0][0], longitude: route.line[0][1], accuracy: 8 },
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  const shot = async (name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); };
  const setPos = async (p, accuracy = 8) => {
    await context.setGeolocation({ latitude: p[0], longitude: p[1], accuracy });
    await page.waitForTimeout(120);
  };
  const step = (name) => console.log('ok  ' + name);

  // 1. Routelijst
  await page.goto(BASE + '/index.html');
  await page.waitForSelector('.card');
  assert.match(await page.textContent('.count'), new RegExp(`^${routes.length} routes`));
  await page.click('[data-length="kort"]');
  const shortCount = routes.filter((r) => r.km < 5).length;
  assert.match(await page.textContent('.count'), new RegExp(`^${shortCount} routes`));
  await shot('1-routes');
  step('routelijst met lengtefilter');

  // 2. Routedetail
  await page.goto(`${BASE}/index.html#/route/${ROUTE_ID}`);
  await page.waitForSelector('[data-action="start-walk"]');
  assert.equal(await page.textContent('#content h2'), 'Rondje Tricht');
  assert.ok((await page.locator('.poi-row').count()) > 0, 'punten onderweg in de lijst');
  await page.waitForTimeout(SHOTS ? 2500 : 300);
  await shot('2-route');
  await page.click('.poi-row >> nth=0');
  await page.waitForSelector('#modal .box');
  await shot('3-poi');
  await page.click('[data-action="close-modal"]');
  step('routedetail met punten onderweg');

  // 3. Bewaren
  await page.click('[data-action="save"]');
  await page.waitForSelector('[data-action="unsave"]');
  step('bewaren');

  // 4. Wandelmodus
  await page.click('[data-action="start-walk"]');
  await page.waitForSelector('.walk-top .big');
  const pts = walkPoints(route.line);
  let sawPoi = false;
  let firstRemaining = null;
  for (const p of pts.slice(0, 30)) {
    await setPos(p);
    if (!firstRemaining) firstRemaining = await page.textContent('.walk-top .big');
    if (await page.locator('.poi-card').count()) {
      if (!sawPoi) await shot('5-poi-melding');
      sawPoi = true;
      await page.click('[data-action="close-card"]');
    }
  }
  assert.match(firstRemaining, /^Nog \d/);
  assert.ok(sawPoi, 'minstens één POI-melding op de eerste 1,2 km');
  const progress = await page.evaluate(() => window.__wwb.getWalk().state.progress);
  assert.ok(progress > 900, `voortgang loopt op (${Math.round(progress)} m)`);
  await page.waitForTimeout(SHOTS ? 2500 : 100);
  await shot('4-wandelen');
  step('wandelmodus: voortgang en POI-melding');

  // 5. Van de route af
  const here = pts[30];
  const off = [here[0] + 0.0012, here[1] + 0.0012];
  await setPos(off);
  await setPos([off[0] + 0.00005, off[1]]);
  await page.waitForSelector('.walk-alert');
  assert.match(await page.textContent('.walk-alert strong'), /van de route af/);
  await shot('6-afwijken');
  await page.click('[data-action="mute-off"]');
  assert.equal(await page.locator('.walk-alert').count(), 0);
  await setPos(pts[31]);
  step('melding bij afwijken, en uitzetten');

  // 6. App sluiten en heropenen: wandeling gaat verder
  await page.waitForTimeout(300);
  await page.goto(BASE + '/index.html');
  await page.waitForSelector('[data-action="resume"]');
  await page.click('[data-action="resume"]');
  await page.waitForSelector('.walk-top .big');
  await setPos(pts[32]);
  const resumed = await page.evaluate(() => window.__wwb.getWalk().state.progress);
  assert.ok(resumed > 900, 'voortgang is bewaard');
  step('wandeling hervatten na heropenen');

  // 7. Stoppen
  await page.click('[data-action="stop-walk"]');
  await page.click('#modal [data-action="finish-walk"]');
  await page.waitForSelector('[data-action="start-walk"]');
  step('stoppen met bevestiging');

  // 8. Bewaard-tab
  await page.goto(BASE + '/index.html#/bewaard');
  await page.waitForSelector('.card');
  assert.match(await page.textContent('.card h3'), /Rondje Tricht/);
  step('bewaard-tab');

  // 9. Zonder internet
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForTimeout(1500);
  // Kaarttegels die bekeken zijn moeten op het toestel staan (met de service worker actief opnieuw bekijken)
  await page.goto(`${BASE}/index.html#/route/${ROUTE_ID}`);
  await page.waitForSelector('.poi-row');
  await page.waitForFunction(async () => {
    const cache = await caches.open('wwb-tiles-v1');
    return (await cache.keys()).length > 0;
  }, null, { timeout: 20000 });
  step('bekeken kaarttegels worden bewaard');

  await context.setOffline(true);
  await page.goto(BASE + '/index.html#/routes');
  await page.waitForSelector('.card');
  assert.equal(await page.isVisible('#offline'), true);
  await page.goto(`${BASE}/index.html#/route/${ROUTE_ID}`);
  await page.waitForSelector('.poi-row');
  await page.waitForFunction(() => document.querySelectorAll('.leaflet-tile-loaded').length > 0, null, { timeout: 15000 });
  await shot('7-offline');
  await context.setOffline(false);
  step('routes, punten en bekeken kaart werken zonder internet');

  assert.deepEqual(errors, [], 'geen fouten in de browser');
  step('geen fouten in de browser');
  await browser.close();
  console.log('\nRooktest geslaagd');
})().catch((err) => {
  console.error('\nRooktest MISLUKT:\n' + (err.stack || err));
  process.exit(1);
});
