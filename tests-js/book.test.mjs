import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cleanBook, cleanSpecies, FIND_KIND, groupPage, groupsOf, monthsText, photoCredit } from '../js/book.js';
import { cleanSeen, SEEN_GROUPS } from '../js/seen.js';

const raw = JSON.parse(fs.readFileSync(new URL('../data/species.json', import.meta.url)));
const book = cleanBook(raw);

test('het echte boekje: elke soort heeft een foto op schijf met maker en licentie, bijna elke soort een tekst', () => {
  assert.equal(book.species.length, raw.species.length);
  assert.ok(book.species.length >= 180, `${book.species.length} soorten`);
  let texts = 0;
  for (const sp of book.species) {
    assert.ok(sp.photo, `${sp.name}: geen foto`);
    assert.ok(fs.existsSync(new URL(`../${sp.photo.src}`, import.meta.url)), `${sp.name}: bestand ontbreekt`);
    assert.ok(sp.photo.by, `${sp.name}: geen maker`);
    assert.match(photoCredit(sp.photo), /^Foto: .+, CC(0| BY| BY-SA| BY-NC| BY-NC-SA)$/);
    if (sp.text) {
      texts++;
      assert.ok(sp.text.length >= 60 && sp.text.length <= 900, `${sp.name}: ${sp.text.length} tekens`);
      assert.match(sp.text, /[.)]$/, `${sp.name}: tekst eindigt midden in een zin`);
      // De tekst gaat over deze soort: de wetenschappelijke naam of het geslacht staat erin
      assert.ok(sp.text.includes(sp.sci) || sp.text.includes(sp.sci.split(' ')[0]), `${sp.name}: ${sp.sci} staat niet in de tekst`);
    }
  }
  assert.ok(texts >= book.species.length - 3, `${texts} teksten`);
  const files = fs.readdirSync(new URL('../data/soorten/', import.meta.url));
  assert.equal(files.length, book.species.length, 'foto zonder soort of soort zonder foto');
});

test('elke soort uit de lijst van de maand staat in het boekje', () => {
  const seen = cleanSeen(JSON.parse(fs.readFileSync(new URL('../data/seen.json', import.meta.url))));
  for (let m = 1; m <= 12; m++) {
    for (const [group, names] of Object.entries(seen.months[m])) {
      for (const name of names) {
        const sp = book.species.find((x) => x.name === name && x.group === group);
        assert.ok(sp && sp.months.includes(m), `${name} (${group}, maand ${m})`);
      }
    }
  }
});

test('nakijken: kapotte of vijandige onderdelen vallen weg', () => {
  const good = { id: '12', name: 'Koekoek', sci: 'Cuculus canorus', group: 'vogels', months: [5, 6, 6, 13, 'x'], text: 'De koekoek.', textUrl: 'https://nl.wikipedia.org/wiki/Koekoek',
    photo: { by: 'Jan', license: 'CC BY', page: 'https://www.inaturalist.org/photos/9' } };
  const sp = cleanSpecies(good);
  assert.deepEqual(sp.months, [5, 6]);
  assert.equal(sp.photo.src, 'data/soorten/12.jpg');
  for (const bad of [null, 'x', {}, { ...good, id: '../x' }, { ...good, id: 5 }, { ...good, name: '' }, { ...good, name: 'x'.repeat(50) }, { ...good, group: 'vissen' }, { ...good, group: '__proto__' }]) assert.equal(cleanSpecies(bad), null);
  assert.equal(cleanSpecies({ ...good, textUrl: 'javascript:alert(1)' }).text, undefined);
  assert.equal(cleanSpecies({ ...good, photo: { ...good.photo, page: 'https://evil.example/9' } }).photo, undefined);
  assert.equal(cleanSpecies({ ...good, photo: { ...good.photo, license: 'alle rechten' } }).photo, undefined);
  assert.equal(cleanSpecies({ ...good, months: 'mei' }).months.length, 0);
  assert.equal(cleanBook({ species: [] }), null);
  assert.equal(cleanBook({ species: 'x' }), null);
  assert.equal(cleanBook({ species: [good, good, null] }).species.length, 1);
});

test('groep: eerst de soorten van deze maand, dan de rest, op naam', () => {
  const page = groupPage(book, 'vogels', Date.UTC(2027, 4, 15, 12));
  assert.equal(page.month, 'mei');
  assert.ok(page.now.some((sp) => sp.name === 'Koekoek'));
  assert.ok(page.later.length > 0 && page.later.every((sp) => !sp.months.includes(5)));
  assert.ok(book.species.some((sp) => sp.months.length === 0), 'geen soorten uit de jaarlijst');
  assert.deepEqual(page.now.map((sp) => sp.name), [...page.now.map((sp) => sp.name)].sort((a, b) => a.localeCompare(b, 'nl')));
  assert.deepEqual(groupsOf(book), Object.keys(SEEN_GROUPS));
  assert.deepEqual(groupPage(null, 'vogels').now, []);
  for (const g of Object.keys(SEEN_GROUPS)) assert.ok(FIND_KIND[g]);
});

test('maanden in woorden', () => {
  assert.equal(monthsText([5]), 'mei');
  assert.equal(monthsText([4, 5]), 'april en mei');
  assert.equal(monthsText([4, 5, 6]), 'april, mei en juni');
  assert.equal(monthsText([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]), 'het hele jaar');
  assert.equal(monthsText([]), '');
});
