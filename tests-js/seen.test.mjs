import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cleanSeen, hoursText, MONTHS, seenFor, SEEN_GROUPS, transitUrl } from '../js/seen.js';

const at = (m) => Date.UTC(2027, m - 1, 15, 12);

test('het echte bestand: elke maand heeft vogels en planten, namen zijn gewone tekst', () => {
  const seen = cleanSeen(JSON.parse(fs.readFileSync(new URL('../data/seen.json', import.meta.url))));
  assert.ok(seen);
  assert.match(seen.attribution, /GBIF/); assert.match(seen.attribution, /CC BY-NC/);
  for (let m = 1; m <= 12; m++) {
    const now = seenFor(seen, at(m));
    assert.equal(now.month, MONTHS[m - 1]);
    const keys = now.groups.map((g) => g.key);
    assert.ok(keys.includes('vogels') && keys.includes('planten'), `maand ${m}: ${keys}`);
    for (const g of now.groups) for (const n of g.names) assert.match(n, /^[A-Z][a-zë' -]+$/, `${m} ${g.key}: ${n}`);
    assert.ok(now.teaser.length < 90, now.teaser);
  }
});

test('nakijken: onbekende groepen, vreemde namen en lege bestanden vallen weg', () => {
  for (const bad of [null, 'x', {}, { months: null }, { months: {} }, { months: { 5: { vogels: [] } } }, { months: { 5: { vissen: ['Snoek'] } } }]) assert.equal(cleanSeen(bad), null);
  const seen = cleanSeen({ attribution: 7, months: { 5: { vogels: ['Koekoek', 5, '', 'x'.repeat(50), '<img src=x>'], vissen: ['Snoek'], planten: 'riet' }, 13: { vogels: ['Mus'] } } });
  assert.deepEqual(seen.months[5], { vogels: ['Koekoek', '<img src=x>'] });
  assert.equal(seen.attribution, '');
  assert.equal(seenFor(seen, at(6)), null);
  assert.equal(seenFor(null), null);
  const may = seenFor(seen, at(5));
  assert.equal(may.month, 'mei');
  assert.equal(may.teaser, '🐦 koekoek, <img src=x>');
  assert.equal(Object.keys(SEEN_GROUPS).length, 5);
});

test('de maand volgt de Nederlandse klok', () => {
  const seen = cleanSeen({ months: { 1: { vogels: ['Buizerd'] }, 12: { vogels: ['Kolgans'] } } });
  assert.equal(seenFor(seen, Date.UTC(2026, 11, 31, 22, 30)).month, 'december');
  assert.equal(seenFor(seen, Date.UTC(2026, 11, 31, 23, 30)).month, 'januari');
});

test('tijden: dagen, maanden en vaste woorden in het Nederlands, de rest blijft staan', () => {
  assert.equal(hoursText('24/7'), 'dag en nacht');
  assert.equal(hoursText('sunrise-sunset'), 'zonsopkomst-zonsondergang');
  assert.equal(hoursText('Mo-Fr 07:00-18:00; Sa,Su 09:00-17:00;PH off'), 'ma-vr 07:00-18:00; za,zo 09:00-17:00; feestdagen niet');
  assert.equal(hoursText('Apr-Oct Mo-Sa 06:55-20:50, May-Sep Su 11:55-20:50; Dec 25 off'), 'apr-okt ma-za 06:55-20:50, mei-sep zo 11:55-20:50; dec 25 niet');
  assert.equal(hoursText('Mar 15-Oct 31: 10:00-17:00'), 'mrt 15-okt 31: 10:00-17:00');
  assert.equal(hoursText('op afspraak'), 'op afspraak');
  assert.equal(hoursText(null), '');
});

test('OV-link: Google Maps met reisadvies naar het punt', () => {
  assert.equal(transitUrl(51.881234567, 5.2861), 'https://www.google.com/maps/dir/?api=1&destination=51.88123,5.28610&travelmode=transit');
});
