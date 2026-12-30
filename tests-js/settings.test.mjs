import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { APP_VERSION, feedbackText, mailtoUrl, MAX_FEEDBACK, TEXT_SIZES, textSize } from '../js/settings.js';

test('versie in de app is die van de service worker', () => {
  const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  assert.equal(sw.match(/const VERSION = '([a-z0-9]+)'/)[1], APP_VERSION);
});

test('tekstgrootte: onbekende of kapotte voorkeur wordt normaal', () => {
  assert.equal(textSize('groot'), 'groot');
  for (const bad of [undefined, null, 7, '__proto__', 'enorm', {}]) assert.equal(textSize(bad), 'normaal');
  const sizes = Object.values(TEXT_SIZES).map((x) => x[1]);
  assert.deepEqual([...sizes].sort((a, b) => a - b), sizes);
  assert.ok(sizes[0] === 112.5 && sizes[2] <= 140);
});

test('feedback: haar tekst met versie en scherm eronder, leeg blijft leeg, lengte begrensd', () => {
  assert.equal(feedbackText('  De knop is te klein.  ', { view: 'route' }), `De knop is te klein.\n\n(Wandel-app West Betuwe ${APP_VERSION}, scherm route)`);
  assert.equal(feedbackText('Mooi', { view: '<script>' }), `Mooi\n\n(Wandel-app West Betuwe ${APP_VERSION})`);
  assert.equal(feedbackText('   \n '), '');
  assert.equal(feedbackText(null), '');
  assert.ok(feedbackText('x'.repeat(9000)).length < MAX_FEEDBACK + 80);
});

test('mail zonder ontvanger, tekst veilig in het adres', () => {
  const url = mailtoUrl('Hoi & dag\nregel 2?');
  assert.ok(url.startsWith('mailto:?subject=Over%20de%20wandel-app&body='));
  assert.equal(decodeURIComponent(url.split('body=')[1]), 'Hoi & dag\nregel 2?');
  assert.ok(!/[\n&?]/.test(url.split('body=')[1]));
});
