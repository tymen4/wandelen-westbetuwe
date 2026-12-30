import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanEntry, cleanLog, entryFor, formatDay, summarize, timesWalked, MAX_ENTRIES } from '../js/journal.js';

const NOW = Date.UTC(2026, 6, 15, 10, 0, 0);     // 15 juli 2026
const DAY = 86400e3;
const route = { id: 'osm-1', name: 'Rondje Tricht', km: 5.2 };
const own = { id: 'eigen-1', name: 'Voorstel 1', saveName: 'Rondje 4 km vanaf Beesd', km: 4, kind: 'eigen' };

test('regel maken: uitgelopen telt de hele route, gestopt telt wat gelopen is, te kort telt niet', () => {
  assert.deepEqual(entryFor({ route, walkedM: 5100, finished: true, now: NOW }), { at: NOW, routeId: 'osm-1', name: 'Rondje Tricht', km: 5.2, full: true, library: true });
  assert.deepEqual(entryFor({ route, walkedM: 2140, finished: false, now: NOW }), { at: NOW, routeId: 'osm-1', name: 'Rondje Tricht', km: 2.1, full: false, library: true });
  assert.equal(entryFor({ route, walkedM: 499, finished: false, now: NOW }), null);
  assert.equal(entryFor({ route, walkedM: 0, finished: false, now: NOW }), null);
  const e = entryFor({ route: own, walkedM: 4300, finished: true, quest: { right: 3, total: 5, answered: 5 }, now: NOW });
  assert.deepEqual(e, { at: NOW, routeId: 'eigen-1', name: 'Rondje 4 km vanaf Beesd', km: 4.3, full: true, library: false, questRight: 3, questTotal: 5 });
});

test('opslag nakijken: kapotte regels vallen weg, nieuwste eerst, niet meer dan het maximum', () => {
  const good = entryFor({ route, walkedM: 5200, finished: true, now: NOW });
  for (const bad of [null, 5, 'x', [], {}, { ...good, at: 'gisteren' }, { ...good, at: 1e300 }, { ...good, at: 8.64e15 + 1 }, { ...good, routeId: '' }, { ...good, km: -1 }, { ...good, km: 5000 }, { ...good, km: NaN }]) assert.equal(cleanEntry(bad), null);
  assert.deepEqual(cleanEntry({ ...good, name: 7, questRight: 9, questTotal: 3, extra: '<script>' }), { ...good, name: 'Wandeling' });
  assert.deepEqual(cleanLog('x'), []);
  const many = Array.from({ length: MAX_ENTRIES + 50 }, (_, i) => ({ ...good, at: NOW - i * DAY }));
  const log = cleanLog([...many].reverse());
  assert.equal(log.length, MAX_ENTRIES);
  assert.equal(log[0].at, NOW);
});

test('optellen: totaal, dit jaar, deze maand, wandeldagen, routes gedaan en de volgende mijlpaal', () => {
  const e = (daysAgo, km, extra = {}) => ({ at: NOW - daysAgo * DAY, routeId: 'osm-1', name: 'x', km, full: true, library: true, ...extra });
  const log = [e(0, 5.2), e(0, 3, { routeId: 'osm-2' }), e(20, 4, { routeId: 'osm-2', full: false }), e(200, 6.1, { routeId: 'osm-3' }), e(400, 7, { routeId: 'eigen-9', library: false }), e(3, 2, { routeId: 'weg', library: true })];
  const s = summarize(log, ['osm-1', 'osm-2', 'osm-3', 'osm-4'], NOW);
  assert.equal(s.walks, 6);
  assert.equal(s.days, 5);
  assert.equal(s.km, 27.3);
  assert.equal(s.kmYear, 14.2);   // 200 dagen terug is eind december van het jaar ervoor
  assert.equal(s.kmMonth, 10.2);
  assert.equal(s.routesDone, 3);
  assert.equal(s.routesTotal, 4);
  assert.deepEqual([...s.doneIds].sort(), ['osm-1', 'osm-2', 'osm-3']);
  assert.equal(s.reached, 25); assert.equal(s.next, 50); assert.equal(s.toNext, 22.7);
  const empty = summarize([], ['osm-1'], NOW);
  assert.deepEqual([empty.walks, empty.km, empty.routesDone, empty.reached, empty.next, empty.toNext], [0, 0, 0, null, 10, 10]);
});

test('per route: hoe vaak uitgelopen en wanneer voor het laatst', () => {
  const log = [{ at: NOW - DAY, routeId: 'osm-1', full: true }, { at: NOW - 9 * DAY, routeId: 'osm-1', full: true }, { at: NOW, routeId: 'osm-1', full: false }, { at: NOW, routeId: 'osm-2', full: true }];
  assert.deepEqual(timesWalked(log, 'osm-1'), { times: 2, last: NOW - DAY });
  assert.deepEqual(timesWalked(log, 'osm-9'), { times: 0, last: null });
});

test('datum in gewone woorden', () => {
  assert.equal(formatDay(NOW - 3600e3, NOW), 'vandaag');
  assert.equal(formatDay(NOW - DAY, NOW), 'gisteren');
  assert.equal(formatDay(Date.UTC(2026, 2, 12, 12), NOW), 'do 12 maart');
  assert.equal(formatDay(Date.UTC(2025, 9, 4, 12), NOW), 'za 4 oktober 2025');
});
