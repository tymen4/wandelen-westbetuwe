import test from 'node:test';
import assert from 'node:assert/strict';
import { cardFor, cardProgress, cleanFind, cleanFinds, fitSize, KINDS, MAX_FINDS, nearestPlace, newId, seasonOf, tally } from '../js/finds.js';

const at = (y, m, d) => Date.UTC(y, m - 1, d, 12);

test('seizoen: maart tot en met mei lente, december hoort bij de winter van het jaar erna', () => {
  assert.deepEqual(seasonOf(at(2027, 3, 1)), { season: 'lente', year: 2027, key: '2027-lente' });
  assert.deepEqual(seasonOf(at(2027, 8, 31)), { season: 'zomer', year: 2027, key: '2027-zomer' });
  assert.deepEqual(seasonOf(at(2027, 11, 30)), { season: 'herfst', year: 2027, key: '2027-herfst' });
  assert.deepEqual(seasonOf(at(2026, 12, 30)), { season: 'winter', year: 2027, key: '2027-winter' });
  assert.deepEqual(seasonOf(at(2027, 2, 28)), { season: 'winter', year: 2027, key: '2027-winter' });
});

test('zoekkaart: twaalf verschillende vakjes per seizoen, acht daarvan het hele jaar', () => {
  const cards = [at(2027, 4, 1), at(2027, 7, 1), at(2027, 10, 1), at(2027, 1, 1)].map(cardFor);
  for (const card of cards) {
    assert.equal(card.items.length, 12);
    assert.equal(new Set(card.items.map((x) => x.id)).size, 12, card.title);
    assert.equal(new Set(card.items.map((x) => x.label)).size, 12, card.title);
    for (const item of card.items) assert.ok(item.icon && item.label && /^[a-z]+$/.test(item.id));
  }
  assert.deepEqual(cards.map((c) => c.title), ['Lente 2027', 'Zomer 2027', 'Herfst 2027', 'Winter 2027']);
  assert.deepEqual(cards[0].items.slice(0, 8), cards[2].items.slice(0, 8));
  assert.notDeepEqual(cards[0].items.slice(8), cards[1].items.slice(8));
});

test('voortgang: een vondst telt alleen op de kaart van zijn eigen seizoen, de eerste vondst per vakje staat erop', () => {
  const now = at(2027, 4, 20);
  const finds = [
    { id: 'a', at: now - 5000, card: '2027-lente', item: 'molen' },
    { id: 'b', at: now - 9000, card: '2027-lente', item: 'molen' },
    { id: 'c', at: now - 1000, card: '2027-lente', item: 'bloesem' },
    { id: 'd', at: now - 1000, card: '2026-herfst', item: 'reiger' },
    { id: 'e', at: now - 1000 },
  ];
  const p = cardProgress(finds, now);
  assert.equal(p.found, 2); assert.equal(p.total, 12); assert.equal(p.complete, false);
  assert.equal(p.items.find((x) => x.id === 'molen').find.id, 'b');
  assert.equal(p.items.find((x) => x.id === 'reiger').find, null);
  const all = cardFor(now).items.map((x, i) => ({ id: `f${i}`, at: now, card: '2027-lente', item: x.id }));
  assert.equal(cardProgress(all, now).complete, true);
});

test('vondst nakijken: kapotte velden vallen weg of krijgen een veilige waarde', () => {
  const good = { id: 'v1-abc', at: at(2027, 4, 1), kind: 'vogel', note: 'Ooievaar op het nest', lat: 51.88, lng: 5.29, place: 'Tricht', route: 'Rondje Tricht', card: '2027-lente', item: 'ooievaar', thumb: 'data:image/jpeg;base64,AAAA' };
  assert.deepEqual(cleanFind(good), good);
  for (const bad of [null, 'x', 5, [], {}, { ...good, id: '<script>' }, { ...good, id: '' }, { ...good, at: 'nu' }, { ...good, at: -5 }, { ...good, at: 1e300 }]) assert.equal(cleanFind(bad), null);
  const c = cleanFind({ ...good, kind: '__proto__', note: 7, lat: 'noord', place: 9, card: '2027-lente<img>', thumb: 'javascript:alert(1)', extra: 1 });
  assert.deepEqual(c, { id: 'v1-abc', at: good.at, kind: 'anders', note: '', route: 'Rondje Tricht' });
  assert.equal(cleanFind({ ...good, note: 'x'.repeat(999) }).note.length, 200);
  assert.equal(cleanFind({ ...good, thumb: 'data:image/svg+xml;base64,AAAA' }).thumb, undefined);
  assert.equal(cleanFind({ ...good, thumb: 'data:image/jpeg;base64,' + 'A'.repeat(90000) }).thumb, undefined);
});

test('lijst nakijken: nieuwste eerst, dubbele weg, niet meer dan het maximum', () => {
  assert.deepEqual(cleanFinds('x'), []);
  const many = Array.from({ length: MAX_FINDS + 20 }, (_, i) => ({ id: `v${i}`, at: 1000 + i, kind: 'boom' }));
  const list = cleanFinds([...many, many[5], null]);
  assert.equal(list.length, MAX_FINDS);
  assert.equal(list[0].id, `v${MAX_FINDS + 19}`);
});

test('foto verkleinen: langste zijde hooguit het maximum, nooit vergroten, verhouding blijft', () => {
  assert.deepEqual(fitSize(4032, 3024, 1280), { width: 1280, height: 960 });
  assert.deepEqual(fitSize(3024, 4032, 1280), { width: 960, height: 1280 });
  assert.deepEqual(fitSize(800, 600, 1280), { width: 800, height: 600 });
  assert.deepEqual(fitSize(10000, 1, 240), { width: 240, height: 1 });
  assert.equal(fitSize(0, 100, 240), null);
  assert.equal(fitSize(NaN, 100, 240), null);
});

test('plaatsnaam, sleutel en tellingen', () => {
  const places = [{ name: 'Tricht', lat: 51.89, lng: 5.27 }, { name: 'Geldermalsen', lat: 51.88, lng: 5.29 }];
  assert.equal(nearestPlace(places, 51.881, 5.291), 'Geldermalsen');
  assert.equal(nearestPlace(places, 52.37, 4.9), '');
  assert.equal(nearestPlace([], 51.88, 5.29), '');
  assert.match(newId(), /^v[a-z0-9]+-[a-z0-9]+$/);
  assert.notEqual(newId(), newId());
  assert.deepEqual(tally([{ kind: 'boom' }, { kind: 'boom' }, { kind: 'vogel' }]), { total: 3, perKind: { boom: 2, vogel: 1 } });
  assert.equal(Object.keys(KINDS).length, 8);
});
