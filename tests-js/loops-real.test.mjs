// De rondjesmaker op het echte padennetwerk: elke plaats in de gemeente, vier afstanden.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { decodeNetwork } from '../js/network.js';
import { generateLocalLoops } from '../js/loops.js';
import { poisAlongLine, prepareLine } from '../js/geo.js';

const load = (name) => JSON.parse(fs.readFileSync(new URL(`../data/${name}.json`, import.meta.url)));
const net = decodeNetwork(load('network'));
const pois = load('pois').pois;
const places = load('places').places.filter((p) => p.inside && p.kind !== 'hamlet');
const library = load('routes').routes.map((r) => prepareLine(r.line));

test('het netwerk is groot genoeg en hangt aan elkaar', () => {
  assert.ok(net.n > 30000 && net.m > 40000, `${net.n} knopen, ${net.m} stukken`);
  for (const len of net.len) assert.ok(len > 0 && len < 400, `stuk van ${len} m`);
});

test('elke plaats, 3, 5, 8 en 12 km: bijna altijd rondjes, juiste lengte, weinig dubbel', async () => {
  let searches = 0, failed = 0, slowest = 0;
  const repeats = [];
  for (const place of places) {
    for (const km of [3, 5, 8, 12]) {
      searches++;
      const t = Date.now();
      try {
        const picked = await generateLocalLoops(net, [place.lat, place.lng], km * 1000, pois, library);
        for (const c of picked) {
          assert.ok(c.lengthError <= 0.2, `${place.name} ${km} km: lengte ${Math.round(c.meters)} m`);
          assert.deepEqual(c.line[0], c.line[c.line.length - 1], `${place.name} ${km} km: niet gesloten`);
          assert.ok(c.repeat <= 0.5, `${place.name} ${km} km: ${Math.round(c.repeat * 100)}% dubbel`);
          for (const q of c.line) assert.ok(Number.isFinite(q[0]) && Number.isFinite(q[1]));
          repeats.push(c.repeat);
        }
      } catch (err) {
        assert.equal(err.message, 'geen-rondje', `${place.name} ${km} km: ${err.message}`);
        failed++;
      }
      slowest = Math.max(slowest, Date.now() - t);
    }
  }
  repeats.sort((a, b) => a - b);
  assert.ok(failed <= searches * 0.05, `${failed} van ${searches} zoekacties zonder rondje`);
  assert.ok(repeats[Math.floor(repeats.length / 2)] <= 0.05, 'mediaan dubbel gelopen boven 5%');
  assert.ok(repeats[Math.floor(repeats.length * 0.9)] <= 0.2, '10% van de rondjes loopt meer dan 20% dubbel');
  assert.ok(slowest < 8000, `traagste zoekactie ${slowest} ms`);
});

test('voorkeur "eten en drinken" geeft meer horeca langs het beste rondje dan zonder voorkeur', async () => {
  let withPref = 0, without = 0;
  for (const place of places) {
    const start = [place.lat, place.lng];
    try {
      const a = await generateLocalLoops(net, start, 6000, pois, library, { prefer: ['eten'] });
      const b = await generateLocalLoops(net, start, 6000, pois, library, {});
      withPref += a[0].preferCount;
      without += poisAlongLine(b[0].prep, pois).filter((x) => x.poi.cat === 'eten').length;
    } catch { /* geen rondje op deze plek */ }
  }
  assert.ok(withPref > without, `met voorkeur ${withPref}, zonder ${without}`);
});

test('rand van het gebied en een plek zonder paden', async () => {
  await assert.rejects(generateLocalLoops(net, [52.37, 4.9], 5000, pois, library), /buiten/);     // Amsterdam
  await assert.rejects(generateLocalLoops(net, [53.5, 3.5], 5000, pois, library), /buiten/);      // Noordzee
  // Midden in de Waal: de dichtstbijzijnde oever ligt binnen bereik of niet, maar er komt nooit onzin uit
  try {
    const picked = await generateLocalLoops(net, [51.8205, 5.25], 5000, pois, library);
    for (const c of picked) assert.ok(c.lengthError <= 0.2);
  } catch (err) { assert.match(err.message, /buiten|geen-rondje/); }
});
