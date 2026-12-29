// Opslag met beschadigde of vijandige inhoud: de app moet er nooit op stuklopen.
import test from 'node:test';
import assert from 'node:assert/strict';

const data = new Map();
let broken = false;
globalThis.localStorage = {
  getItem: (k) => { if (broken) throw new Error('geen toegang'); return data.has(k) ? data.get(k) : null; },
  setItem: (k, v) => { if (broken) throw new Error('vol'); data.set(k, String(v)); },
  removeItem: (k) => { if (broken) throw new Error('geen toegang'); data.delete(k); },
};
const store = await import('../js/store.js');
const set = (key, raw) => data.set('wwb2:' + key, raw);
const LINE = [[51.88, 5.28], [51.88, 5.29], [51.89, 5.29]];
const GOOD = { id: 'eigen-1', name: 'Mijn rondje', km: 3, minutes: 40, loop: true, start: LINE[0], place: '', line: LINE, kind: 'eigen' };

const GARBAGE = ['{', 'null', '5', '"tekst"', '{"a":1}', '[null]', '[5,"a"]', '[{}]', '[[]]', 'true', '[{"id":5}]', '[{"id":"x","line":"nee"}]',
  '[{"id":"x","line":[[1]]}]', '[{"id":"x","line":[["a","b"],["c","d"]]}]', '[{"id":"x","line":[[null,null],[null,null]]}]', '[{"id":"x","line":[[999,999],[998,998]]}]'];

for (const raw of GARBAGE) {
  test(`rommel in de opslag (${raw.slice(0, 30)}): lezen geeft altijd iets bruikbaars`, () => {
    for (const key of ['saved', 'own', 'walk', 'pref:place', 'migrated']) set(key, raw);
    const ids = store.savedIds();
    assert.ok(Array.isArray(ids) && ids.every((x) => typeof x === 'string'));
    const own = store.ownRoutes();
    assert.ok(Array.isArray(own));
    for (const r of own) {
      assert.equal(typeof r.id, 'string');
      assert.equal(typeof r.name, 'string');
      assert.ok(r.line.length >= 2 && r.line.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1])));
      assert.ok(Number.isFinite(r.km) && Number.isFinite(r.minutes));
    }
    assert.equal(store.activeWalk(), null);
    assert.equal(typeof store.isSaved('x'), 'boolean');
    store.toggleSaved('osm-1');
    assert.ok(store.savedIds().includes('osm-1'));
    assert.ok(store.addOwnRoute(GOOD));
    assert.equal(store.ownRoutes()[0].id, 'eigen-1');
    data.clear();
  });
}

test('goede gegevens blijven heel', () => {
  store.addOwnRoute(GOOD);
  store.setActiveWalk({ route: GOOD, reversed: false, snap: { progress: 120, notified: ['a'] } });
  assert.deepEqual(store.ownRoutes()[0].line, LINE);
  assert.equal(store.activeWalk().snap.progress, 120);
  data.clear();
});

test('lopende wandeling met een kapotte route of stand wordt genegeerd of opgeschoond', () => {
  set('walk', JSON.stringify({ route: { id: 'x', name: 'X', line: [[51.88, 5.28]] }, reversed: false, snap: {} }));
  assert.equal(store.activeWalk(), null, 'lijn van één punt');
  set('walk', JSON.stringify({ route: GOOD, reversed: 'ja', snap: 'kapot' }));
  const w = store.activeWalk();
  assert.equal(w.reversed, false);
  assert.deepEqual(w.snap, {});
  data.clear();
});

test('oude routes met rommel: alleen de bruikbare komen mee', () => {
  data.set('wandelen-westbetuwe-routes', JSON.stringify([null, 5, { name: '<img src=x onerror=alert(1)>', path: LINE }, { path: [['a', 'b'], [1, 2]] }, { id: {}, name: 7, path: LINE }]));
  const n = store.migrateOldRoutes(() => 1234);
  assert.equal(n, 2);
  for (const r of store.ownRoutes()) { assert.equal(typeof r.name, 'string'); assert.equal(typeof r.id, 'string'); }
  data.clear();
});

test('opslag die weigert (privémodus, vol): geen fout, alleen niet bewaard', () => {
  broken = true;
  assert.deepEqual(store.savedIds(), []);
  assert.equal(store.toggleSaved('a'), true);
  assert.equal(store.addOwnRoute(GOOD), false);
  assert.doesNotThrow(() => store.setActiveWalk(null));
  assert.doesNotThrow(() => store.setActiveWalk({ route: GOOD, reversed: false, snap: {} }));
  assert.equal(store.activeWalk(), null);
  assert.equal(store.migrateOldRoutes(() => 1), 0);
  assert.equal(store.prefs.get('place', 'Geldermalsen'), 'Geldermalsen');
  broken = false;
});
