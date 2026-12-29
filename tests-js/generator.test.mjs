// De generator tegen een nagebootste rekenserver: gezond, traag, weigerend en met onzin als antwoord.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateLoops } from '../js/generator.js';

const START = [51.88, 5.28];
const M_LAT = 111320;
const mLng = M_LAT * Math.cos((START[0] * Math.PI) / 180);

// Een "server" die een rechte weg teruggeeft, en met versperringen een boog eromheen.
function fakeServer({ status = 200, body = null, delayMs = 0, hang = false } = {}) {
  const calls = [];
  const fetch = (url, { signal } = {}) => new Promise((resolve, reject) => {
    calls.push(String(url));
    signal?.addEventListener('abort', () => reject(new DOMException('afgebroken', 'AbortError')));
    if (hang) return;
    setTimeout(() => {
      if (status !== 200) return resolve({ ok: false, status, json: async () => ({}) });
      if (body !== null) return resolve({ ok: true, status: 200, json: async () => (typeof body === 'function' ? body(url) : body) });
      const q = new URL(url).searchParams;
      const [a, b] = q.get('lonlats').split('|').map((p) => p.split(',').map(Number));
      const bend = q.get('nogos') ? 0.35 : 0;       // terugweg wijkt uit
      const len = Math.hypot((b[0] - a[0]) * mLng, (b[1] - a[1]) * M_LAT);
      const coords = [];
      for (let i = 0; i <= 20; i++) {
        const t = i / 20;
        const side = Math.sin(Math.PI * t) * bend * len;
        const nx = -(b[1] - a[1]) * M_LAT / (len || 1), ny = (b[0] - a[0]) * mLng / (len || 1);
        coords.push([a[0] + (b[0] - a[0]) * t + (nx * side) / mLng, a[1] + (b[1] - a[1]) * t + (ny * side) / M_LAT]);
      }
      resolve({ ok: true, status: 200, json: async () => ({ features: [{ geometry: { coordinates: coords } }] }) });
    }, delayMs);
  });
  return { fetch, calls };
}

async function withServer(server, fn) {
  const real = globalThis.fetch;
  globalThis.fetch = server.fetch;
  try { return await fn(); } finally { globalThis.fetch = real; }
}

test('gezonde server: voorstellen binnen 20% van de gevraagde lengte, zuinig met verzoeken', async () => {
  const server = fakeServer();
  const picked = await withServer(server, () => generateLoops(START, 5000, [], []));
  assert.ok(picked.length >= 1 && picked.length <= 3);
  for (const p of picked) assert.ok(Math.abs(p.meters - 5000) / 5000 <= 0.2, `lengte ${Math.round(p.meters)}`);
  assert.ok(server.calls.length <= 24, `${server.calls.length} verzoeken`);
});

test('server weigert alles (403): fout "server" na hooguit een handvol verzoeken', async () => {
  const server = fakeServer({ status: 403 });
  await assert.rejects(withServer(server, () => generateLoops(START, 5000, [], [])), /^Error: server$/);
  assert.ok(server.calls.length <= 4, `${server.calls.length} verzoeken naar een server die weigert`);
});

test('server antwoordt nooit: na de tijdslimiet een nette fout, geen eeuwig wachten', async () => {
  const server = fakeServer({ hang: true });
  const t0 = Date.now();
  await assert.rejects(withServer(server, () => generateLoops(START, 5000, [], [], null, { deadlineMs: 300 })), /^Error: (traag|server)$/);
  assert.ok(Date.now() - t0 < 1500, `duurde ${Date.now() - t0} ms`);
});

test('trage server: wat binnen de tijd klaar is telt, de rest wordt afgebroken', async () => {
  const server = fakeServer({ delayMs: 120 });
  const t0 = Date.now();
  const outcome = await withServer(server, () => generateLoops(START, 5000, [], [], null, { deadlineMs: 700 })).then((p) => p.length, (e) => e.message);
  assert.ok(Date.now() - t0 < 1500, `duurde ${Date.now() - t0} ms`);
  assert.ok(outcome === 'traag' || outcome >= 1, String(outcome));
});

for (const [name, body] of [
  ['leeg antwoord', {}],
  ['geen lijn', { features: [] }],
  ['lijn van één punt', { features: [{ geometry: { coordinates: [[5.28, 51.88]] } }] }],
  ['coördinaten zijn tekst zonder getal', { features: [{ geometry: { coordinates: [['a', 'b'], ['c', 'd']] } }] }],
  ['coördinaten buiten de aarde', { features: [{ geometry: { coordinates: [[500, 900], [501, 901]] } }] }],
  ['null in de lijn', { features: [{ geometry: { coordinates: [null, [5.28, 51.88]] } }] }],
]) {
  test(`onzin van de server (${name}): fout "server", geen crash`, async () => {
    const server = fakeServer({ body });
    await assert.rejects(withServer(server, () => generateLoops(START, 5000, [], [])), /^Error: server$/);
  });
}

test('server geeft een lijn van 200 km: geen voorstel, fout "geen-rondje"', async () => {
  const far = { features: [{ geometry: { coordinates: [[5.28, 51.88], [6.5, 52.8], [5.28, 51.88]] } }] };
  const server = fakeServer({ body: far });
  await assert.rejects(withServer(server, () => generateLoops(START, 5000, [], [])), /^Error: geen-rondje$/);
});

test('plek zonder paden (server antwoordt 400): fout "geen-rondje", niet "server"', async () => {
  const server = fakeServer({ status: 400 });
  globalThis.fetch = server.fetch;
  await assert.rejects(generateLoops([53.5, 3.5], 5000, [], [], () => {}, { deadlineMs: 5000 }), /geen-rondje/);
  assert.ok(server.calls.length <= 8, `${server.calls.length} verzoeken`);
});
