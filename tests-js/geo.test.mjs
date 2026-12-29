import test from 'node:test';
import assert from 'node:assert/strict';
import { haversine, prepareLine, nearestOnLine, pointAt, poisAlongLine, formatKm, formatDuration } from '../js/geo.js';

// Vierkant van c. 690 m bij 1.110 m rond Geldermalsen
const A = [51.88, 5.28], B = [51.88, 5.29], C = [51.89, 5.29], D = [51.89, 5.28];
const SQUARE = [A, B, C, D, A];

test('haversine: één graad breedte is c. 111 km', () => {
  assert.ok(Math.abs(haversine([51, 5], [52, 5]) - 111195) < 50);
});

test('prepareLine: totale lengte klopt met haversine', () => {
  const prep = prepareLine(SQUARE);
  let sum = 0;
  for (let i = 1; i < SQUARE.length; i++) sum += haversine(SQUARE[i - 1], SQUARE[i]);
  assert.ok(Math.abs(prep.total - sum) < 2);
});

test('nearestOnLine: afstand en positie langs de lijn', () => {
  const prep = prepareLine(SQUARE);
  const near = nearestOnLine(prep, [51.885, 5.2903]);
  assert.equal(near.index, 1);
  assert.ok(Math.abs(near.dist - 20.6) < 2);
  assert.ok(Math.abs(near.along - (haversine(A, B) + haversine(B, [51.885, 5.29]))) < 3);
});

test('nearestOnLine: zoekvenster kiest het juiste stuk bij een gesloten lus', () => {
  const prep = prepareLine(SQUARE);
  const atStart = nearestOnLine(prep, A, -150, 600);
  assert.ok(atStart.along < 5);
  const atEnd = nearestOnLine(prep, A, prep.total - 150, prep.total + 600);
  assert.ok(atEnd.along > prep.total - 5);
});

test('pointAt: halverwege het eerste stuk', () => {
  const prep = prepareLine(SQUARE);
  const p = pointAt(prep, haversine(A, B) / 2);
  assert.ok(Math.abs(p[1] - 5.285) < 0.0002);
});

test('poisAlongLine: bereik per categorie en volgorde van lopen', () => {
  const prep = prepareLine(SQUARE);
  const pois = [
    { id: 'ver-bank', cat: 'bank', lat: 51.8795, lng: 5.285 },       // 55 m: buiten 40 m
    { id: 'cafe', cat: 'eten', lat: 51.8795, lng: 5.286 },           // 55 m: binnen 150 m
    { id: 'kerk', cat: 'kerk', lat: 51.89, lng: 5.2895 },            // op de derde zijde
    { id: 'bank', cat: 'bank', lat: 51.88, lng: 5.281 },             // op de eerste zijde
    { id: 'weg', cat: 'eten', lat: 51.95, lng: 5.4 },
  ];
  const ids = poisAlongLine(prep, pois).map((x) => x.poi.id);
  assert.deepEqual(ids, ['bank', 'cafe', 'kerk']);
});

test('poisAlongLine: POI bij het startpunt van een lus telt op de eerste passage', () => {
  const prep = prepareLine(SQUARE);
  const [hit] = poisAlongLine(prep, [{ id: 'x', cat: 'eten', lat: A[0], lng: A[1] }]);
  assert.ok(hit.along < 200);
});

test('opmaak van afstand en duur', () => {
  assert.equal(formatKm(250), '250 m');
  assert.equal(formatKm(4600), '4,6 km');
  assert.equal(formatDuration(40), '40 min');
  assert.equal(formatDuration(60), '1 u');
  assert.equal(formatDuration(104), '1 u 45');
});

test('formatDuration: de laatste meters zijn geen "5 min"', () => {
  assert.equal(formatDuration(0.3), '1 min');
  assert.equal(formatDuration(3.4), '3 min');
  assert.equal(formatDuration(7), '5 min');
});
