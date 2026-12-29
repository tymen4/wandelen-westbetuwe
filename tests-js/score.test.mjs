import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareLine } from '../js/geo.js';
import { repeatShare, overlapShare, scoreCandidate, pickDistinct } from '../js/score.js';

const A = [51.88, 5.28], B = [51.88, 5.29], C = [51.89, 5.29], D = [51.89, 5.28];
const SQUARE = [A, B, C, D, A];                 // c. 3,6 km, niets dubbel
const OUT_AND_BACK = [A, B, C, B, A];           // alles dubbel

test('repeatShare: lus heeft geen herhaling, heen en terug bijna alles', () => {
  assert.ok(repeatShare(prepareLine(SQUARE)) < 0.05);
  assert.ok(repeatShare(prepareLine(OUT_AND_BACK)) > 0.85);
});

test('overlapShare: aandeel over een bestaande route', () => {
  const library = [prepareLine([A, B])];
  const share = overlapShare(prepareLine(SQUARE), library);
  assert.ok(share > 0.15 && share < 0.25);
});

test('scoreCandidate: te grote afwijking van de doelafstand valt af', () => {
  assert.equal(scoreCandidate(SQUARE, 6000, [], []), null);
  assert.ok(scoreCandidate(SQUARE, 3600, [], []));
});

test('scoreCandidate: lus scoort hoger dan heen en terug, POI helpt', () => {
  const loop = scoreCandidate(SQUARE, 3600, [], []);
  const back = scoreCandidate(OUT_AND_BACK, 3600, [], []);
  assert.ok(loop.score > back.score + 1);
  const cafe = [{ id: 'c', cat: 'eten', lat: 51.88, lng: 5.285 }];
  assert.ok(scoreCandidate(SQUARE, 3600, cafe, []).score > loop.score);
});

test('pickDistinct: bijna gelijke voorstellen komen niet dubbel in de keuze', () => {
  const shifted = SQUARE.map(([la, ln]) => [la + 0.00003, ln]);
  const other = SQUARE.map(([la, ln]) => [la - 0.012, ln - 0.02]);
  const cands = [SQUARE, shifted, other].map((l) => scoreCandidate(l, 3600, [], []));
  assert.equal(pickDistinct(cands).length, 2);
});
