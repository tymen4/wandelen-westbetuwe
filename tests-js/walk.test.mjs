import test from 'node:test';
import assert from 'node:assert/strict';
import { createWalk, update, muteOffRoute, snapshot, nextPoi } from '../js/walk.js';

const A = [51.88, 5.28], B = [51.88, 5.29], C = [51.89, 5.29], D = [51.89, 5.28];
const SQUARE = [A, B, C, D, A];
const POIS = [
  { id: 'bank', cat: 'bank', lat: 51.88, lng: 5.282 },
  { id: 'cafe', cat: 'eten', lat: 51.8801, lng: 5.285 },
  { id: 'molen', cat: 'molen', lat: 51.885, lng: 5.2901 },
];
const types = (r) => r.events.map((e) => e.type);

test('op de lijn: voortgang loopt op, geen meldingen', () => {
  const walk = createWalk(SQUARE, []);
  const r1 = update(walk, [51.88, 5.281]);
  const r2 = update(walk, [51.88, 5.283]);
  assert.deepEqual(types(r1), []);
  assert.ok(r2.progress > r1.progress);
  assert.ok(r2.remaining < r1.remaining);
  assert.equal(r2.offRoute, false);
});

test('van de route af: pas na twee metingen, daarna weer terug', () => {
  const walk = createWalk(SQUARE, []);
  update(walk, [51.88, 5.282]);
  const off1 = update(walk, [51.8792, 5.283]);   // c. 90 m ten zuiden
  assert.deepEqual(types(off1), []);
  const off2 = update(walk, [51.8791, 5.284]);
  assert.deepEqual(types(off2), ['off']);
  assert.ok(off2.events[0].dist > 80);
  const off3 = update(walk, [51.8791, 5.285]);
  assert.deepEqual(types(off3), [], 'de melding komt één keer');
  const back = update(walk, [51.88, 5.286]);
  assert.deepEqual(types(back), ['on']);
});

test('onnauwkeurige meting telt niet als afwijken', () => {
  const walk = createWalk(SQUARE, []);
  update(walk, [51.88, 5.282]);
  update(walk, [51.8792, 5.283], 120);
  const r = update(walk, [51.8791, 5.284], 120);
  assert.deepEqual(types(r), []);
});

test('bewust afwijken: geen melding tot ze weer op de lijn is', () => {
  const walk = createWalk(SQUARE, []);
  update(walk, [51.88, 5.282]);
  muteOffRoute(walk);
  update(walk, [51.8792, 5.283]);
  const r = update(walk, [51.8791, 5.284]);
  assert.deepEqual(types(r), []);
  assert.equal(r.offRoute, true);
  update(walk, [51.88, 5.286]);
  update(walk, [51.8792, 5.287]);
  const again = update(walk, [51.8791, 5.288]);
  assert.deepEqual(types(again), ['off'], 'na terugkeer werkt de melding weer');
});

test('POI: één melding, stille categorie geeft geen melding', () => {
  const walk = createWalk(SQUARE, POIS);
  const atBench = update(walk, [51.88, 5.282]);
  assert.deepEqual(types(atBench), []);
  const atCafe = update(walk, [51.88, 5.285]);
  assert.deepEqual(types(atCafe), ['poi']);
  assert.equal(atCafe.events[0].poi.id, 'cafe');
  const again = update(walk, [51.88, 5.2851]);
  assert.deepEqual(types(again), []);
});

test('volgende punt onderweg met afstand', () => {
  const walk = createWalk(SQUARE, POIS);
  const r = update(walk, [51.88, 5.2805]);
  assert.equal(r.next.poi.id, 'bank');
  assert.ok(Math.abs(r.next.dist - 103) < 10);
  update(walk, [51.88, 5.283]);
  assert.equal(nextPoi(walk).poi.id, 'cafe');
});

test('rondje: aan de start is ze er nog niet, na de hele lus wel', () => {
  const walk = createWalk(SQUARE, []);
  const start = update(walk, A);
  assert.deepEqual(types(start), []);
  const steps = [[51.88, 5.285], B, [51.885, 5.29], C, [51.89, 5.285], D, [51.885, 5.28], [51.8803, 5.28]];
  let last;
  for (const p of steps) last = update(walk, p);
  assert.ok(last.progress > walk.prep.total * 0.9);
  assert.deepEqual(types(update(walk, [51.8801, 5.28])), ['finish']);
  assert.deepEqual(types(update(walk, A)), [], 'aankomst meldt zich één keer');
});

test('herstel na sluiten van de app', () => {
  const walk = createWalk(SQUARE, POIS);
  update(walk, [51.88, 5.285]);
  const saved = snapshot(walk);
  const resumed = createWalk(SQUARE, POIS, JSON.parse(JSON.stringify(saved)));
  const r = update(resumed, [51.88, 5.2852]);
  assert.deepEqual(types(r), [], 'het café meldt zich niet opnieuw');
  assert.ok(r.progress > 300);
});

// Uit de codereview van 2026-12-29

test('heen en terug over hetzelfde pad: voortgang loopt door op de terugweg', () => {
  const out = [];
  for (let i = 0; i <= 20; i++) out.push([51.88, 5.28 + i * 0.0007]);       // c. 960 m heen
  const line = [...out, ...out.slice(0, -1).reverse()];                      // en terug
  const walk = createWalk(line, []);
  let last = 0;
  for (const p of line) {
    const r = update(walk, p);
    assert.ok(r.progress >= last - 1, `voortgang zakt niet terug (${Math.round(r.progress)} na ${Math.round(last)})`);
    last = r.progress;
  }
  assert.ok(last > walk.prep.total * 0.95);
  assert.equal(walk.finished, true);
});

test('POI op 100 m van de lijn meldt zich bij het passeren', () => {
  const pois = [{ id: 'molen', cat: 'molen', lat: 51.8809, lng: 5.285 }];   // 100 m ten noorden van de eerste zijde
  const walk = createWalk(SQUARE, pois);
  assert.deepEqual(types(update(walk, [51.88, 5.282])), []);
  assert.deepEqual(types(update(walk, [51.88, 5.2849])), ['poi']);
});

test('rondje: starten naast het laatste stuk geeft geen aankomst', () => {
  const walk = createWalk(SQUARE, []);
  // 45 m ten westen van de laatste zijde, vlak bij de start: de eerste zijde is verder weg
  const r1 = update(walk, [51.8802, 5.27935]);
  const r2 = update(walk, A);
  assert.deepEqual([...types(r1), ...types(r2)], []);
  assert.ok(r2.progress < 100, 'ze staat aan het begin, niet aan het eind');
});

test('dorpskern met vijf cafés naast elkaar: één melding, en pas 400 m verder weer een', () => {
  const line = [[51.88, 5.28], [51.88, 5.30]];                       // c. 1370 m naar het oosten
  const cafe = (id, lng) => ({ id, cat: 'eten', lat: 51.88005, lng });
  const pois = [cafe('a', 5.2820), cafe('b', 5.2823), cafe('c', 5.2826), cafe('d', 5.2829), cafe('e', 5.2832), cafe('ver', 5.2920),
    { id: 'kerk', cat: 'kerk', lat: 51.88005, lng: 5.2824 }];
  const walk = createWalk(line, pois);
  const got = [];
  for (let lng = 5.28; lng <= 5.30; lng += 0.0002) got.push(...update(walk, [51.88, lng]).events.filter((e) => e.type === 'poi').map((e) => e.poi.id));
  assert.deepEqual(got, ['a', 'kerk', 'ver']);
  assert.equal(update(walk, [51.88, 5.2999]).next, null, 'overgeslagen cafés staan niet meer als "volgende"');
});
