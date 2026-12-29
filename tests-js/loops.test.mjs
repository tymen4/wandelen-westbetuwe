// De rondjesmaker op een nagebouwd netwerk: een raster van straten, een enkele weg, en kapotte bestanden.
import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeNetwork, lineOf, nearestNode, shortestPath } from '../js/network.js';
import { generateLocalLoops } from '../js/loops.js';
import { prepareLine } from '../js/geo.js';

const LAT0 = 51.88, LNG0 = 5.28;
const STEP_LAT = 100 / 111320;
const STEP_LNG = 100 / (111320 * Math.cos((LAT0 * Math.PI) / 180));
const q = (v) => Math.round(v * 1e5);

// Raster van size x size knopen, 100 m uit elkaar. klass(i, j, horizontaal) geeft de klasse van een stuk.
function gridData(size, klass = () => 2) {
  const nodes = [], edges = [];
  const id = (i, j) => i * size + j;
  for (let i = 0; i < size; i++) for (let j = 0; j < size; j++) nodes.push(q(LAT0 + i * STEP_LAT), q(LNG0 + j * STEP_LNG));
  for (let i = 0; i < size; i++) for (let j = 0; j < size; j++) {
    if (j + 1 < size) edges.push(id(i, j), id(i, j + 1), klass(i, j, true), 0);
    if (i + 1 < size) edges.push(id(i, j), id(i + 1, j), klass(i, j, false), 0);
  }
  return { nodes, edges };
}
const at = (i, j) => [LAT0 + i * STEP_LAT, LNG0 + j * STEP_LNG];
const total = (line) => prepareLine(line).total;

test('netwerk inlezen: aantallen en lengtes kloppen', () => {
  const net = decodeNetwork(gridData(5));
  assert.equal(net.n, 25);
  assert.equal(net.m, 40);
  for (const len of net.len) assert.ok(Math.abs(len - 100) < 3, `stuk van ${len} m`);
});

test('netwerk inlezen: tussenpunten tellen mee in de lengte en komen terug in de lijn', () => {
  // Twee knopen 200 m uit elkaar, met een tussenpunt 100 m opzij
  const data = { nodes: [q(LAT0), q(LNG0), q(LAT0 + 2 * STEP_LAT), q(LNG0)], edges: [0, 1, 0, 1, q(STEP_LAT), q(STEP_LNG)] };
  const net = decodeNetwork(data);
  assert.ok(net.len[0] > 270 && net.len[0] < 295, `lengte ${net.len[0]}`);
  assert.equal(lineOf(net, 0, [0]).length, 3);
  const back = lineOf(net, 1, [0]);
  assert.deepEqual(back[0], [net.lat[1], net.lng[1]]);
  assert.deepEqual(back[2], [net.lat[0], net.lng[0]]);
});

test('kapot netwerkbestand geeft een fout in plaats van onzin', () => {
  for (const bad of [null, {}, { nodes: [], edges: [] }, { nodes: 'x', edges: [] }, { nodes: [1, 2, 3, 4], edges: [0, 9, 0, 0] }, { nodes: [1, 2, 3, 4], edges: [0, 1, 0, 5, 1] }]) {
    assert.throws(() => decodeNetwork(bad), /netwerk/);
  }
});

test('dichtstbijzijnde knoop: vindt de buur, en niets als alles te ver is', () => {
  const net = decodeNetwork(gridData(5));
  const hit = nearestNode(net, [LAT0 + 2.1 * STEP_LAT, LNG0 + 2.9 * STEP_LNG]);
  assert.equal(hit.node, 2 * 5 + 3);
  assert.ok(hit.dist < 20);
  assert.equal(nearestNode(net, [LAT0 + 0.2, LNG0], 400), null);
});

test('kortste pad: lengte klopt, en een gelopen stuk wordt op de terugweg gemeden', () => {
  const net = decodeNetwork(gridData(6));
  const cost = Float32Array.from(net.len);
  const out = shortestPath(net, 0, 5, cost);
  assert.equal(out.length, 5);
  const used = new Uint8Array(net.m);
  for (const e of out) used[e] = 1;
  const back = shortestPath(net, 5, 0, cost, { used, penalty: 6 });
  assert.equal(back.filter((e) => used[e]).length, 0, 'terugweg gebruikt de heenweg');
  assert.equal(back.length, 7);
  assert.equal(shortestPath(net, 0, 35, cost, { maxCost: 300 }), null);
});

test('rondje op een raster: juiste lengte, gesloten, weinig dubbel', async () => {
  const net = decodeNetwork(gridData(40));
  for (const km of [2, 3, 5, 8]) {
    const picked = await generateLocalLoops(net, at(20, 20), km * 1000, [], []);
    assert.ok(picked.length >= 2, `${km} km: ${picked.length} voorstellen`);
    for (const c of picked) {
      assert.ok(Math.abs(total(c.line) - km * 1000) / (km * 1000) <= 0.2, `${km} km: lengte ${Math.round(total(c.line))}`);
      assert.deepEqual(c.line[0], c.line[c.line.length - 1]);
      assert.ok(c.repeat <= 0.25, `${km} km: ${Math.round(c.repeat * 100)}% dubbel`);
    }
  }
});

test('start te ver van elk pad: fout "buiten"', async () => {
  const net = decodeNetwork(gridData(10));
  await assert.rejects(generateLocalLoops(net, [LAT0 + 0.3, LNG0 + 0.3], 3000, [], []), /buiten/);
});

test('alleen één doodlopende weg: fout "geen-rondje", geen heen-en-weer als rondje verkocht', async () => {
  const nodes = [], edges = [];
  for (let j = 0; j < 40; j++) { nodes.push(q(LAT0), q(LNG0 + j * STEP_LNG)); if (j) edges.push(j - 1, j, 2, 0); }
  const net = decodeNetwork({ nodes, edges });
  await assert.rejects(generateLocalLoops(net, at(0, 20), 3000, [], []), /geen-rondje/);
});

test('raster te klein voor de gevraagde afstand: fout "geen-rondje"', async () => {
  const net = decodeNetwork(gridData(4));
  await assert.rejects(generateLocalLoops(net, at(1, 1), 15000, [], []), /geen-rondje/);
});

test('voorkeur voor een soort punt: het beste rondje komt erlangs', async () => {
  const net = decodeNetwork(gridData(40));
  const molen = { id: 'm1', cat: 'molen', name: 'Molen', lat: at(27, 26)[0], lng: at(27, 26)[1] };
  const picked = await generateLocalLoops(net, at(20, 20), 4000, [molen], [], { prefer: ['molen'] });
  assert.ok(picked[0].preferCount >= 1, 'beste rondje komt niet langs de molen');
  const without = await generateLocalLoops(net, at(20, 20), 4000, [molen], []);
  assert.equal(without[0].preferCount, 0);
});

test('liefst onverhard: het rondje kiest de paden als die er zijn', async () => {
  // Elke vijfde rij en kolom is een onverhard pad, de rest is rustige weg
  const net = decodeNetwork(gridData(40, (i, j, horizontal) => ((horizontal ? i : j) % 5 === 0 ? 0 : 2)));
  const plain = await generateLocalLoops(net, at(20, 20), 4000, [], []);
  const green = await generateLocalLoops(net, at(20, 20), 4000, [], [], { unpaved: true });
  assert.ok(green[0].unpaved >= 0.8, `onverhard ${Math.round(green[0].unpaved * 100)}%`);
  assert.ok(green[0].unpaved >= plain[0].unpaved);
});

test('drukke weg wordt gemeden als er een rustige naast ligt', async () => {
  const net = decodeNetwork(gridData(40, (i, j, horizontal) => (horizontal && i === 20 ? 3 : 2)));
  const picked = await generateLocalLoops(net, at(20, 20), 4000, [], []);
  assert.ok(picked[0].busy <= 0.1, `druk ${Math.round(picked[0].busy * 100)}%`);
});

test('"andere rondjes": een andere ronde geeft een ander beste rondje, dezelfde ronde hetzelfde', async () => {
  const net = decodeNetwork(gridData(40));
  const a = await generateLocalLoops(net, at(20, 20), 5000, [], [], { seed: 0 });
  const again = await generateLocalLoops(net, at(20, 20), 5000, [], [], { seed: 0 });
  const b = await generateLocalLoops(net, at(20, 20), 5000, [], [], { seed: 1 });
  assert.deepEqual(a[0].line, again[0].line);
  assert.notDeepEqual(a[0].line, b[0].line);
});

test('geen doodlopende uitstapjes: het rondje loopt nergens een stuk heen en direct weer terug', async () => {
  // Raster met aan elke knoop van rij 20 een doodlopend zijpad van 100 m: daar ligt vaak een hoekpunt
  const data = gridData(30);
  const n = data.nodes.length / 2;
  for (let j = 0; j < 30; j++) {
    data.nodes.push(q(LAT0 + 20 * STEP_LAT + STEP_LAT / 2), q(LNG0 + j * STEP_LNG + STEP_LNG / 2));
    data.edges.push(20 * 30 + j, n + j, 0, 0);
  }
  const net = decodeNetwork(data);
  for (const seed of [0, 1, 2]) {
    const picked = await generateLocalLoops(net, at(15, 15), 4000, [], [], { seed });
    for (const c of picked) {
      for (let i = 2; i < c.line.length; i++) {
        assert.notDeepEqual(c.line[i], c.line[i - 2], `uitstapje bij punt ${i}`);
      }
    }
  }
});
