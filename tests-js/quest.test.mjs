// De speurtocht: vragen die letterlijk uit het feitje komen, en de keuze van punten langs een route.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildQuest, cleanQuest, monumentKinds, questionFor, questScore, splitSentences, treeSpecies, QUEST_MAX, QUEST_MIN } from '../js/quest.js';
import { poisAlongLine, prepareLine } from '../js/geo.js';

const load = (name) => JSON.parse(fs.readFileSync(new URL(`../data/${name}.json`, import.meta.url)));
const pois = load('pois').pois;
const routes = load('routes').routes;
const kinds = monumentKinds(pois);
const species = treeSpecies(pois);

// Vaste "willekeur", zodat de tests herhaalbaar zijn
function seeded(seed) {
  let x = seed >>> 0;
  return () => ((x = (Math.imul(x, 1664525) + 1013904223) >>> 0) / 4294967296);
}
// Een ingekorte vraagzin eindigt op " …"; zonder dat staartje is het letterlijk het begin van de bronzin
const whole = (quote) => quote.replace(/ …$/, '');
const poi = (fact, extra = {}) => ({ id: 'x', cat: 'molen', name: 'Molen', lat: 51.88, lng: 5.28, fact, ...extra });

test('zinnen knippen: afkortingen, voorletters en rangnummers blijven heel', () => {
  assert.deepEqual(splitSentences('Gebouwd ca. 1450 door J. Jansen. Later verhoogd. Het orgel is van K.B. Blank. Zie nr. 12 hier.'),
    ['Gebouwd ca. 1450 door J. Jansen.', 'Later verhoogd.', 'Het orgel is van K.B. Blank.', 'Zie nr. 12 hier.']);
  assert.deepEqual(splitSentences(''), []);
});

test('jaartalvraag: het goede antwoord terugzetten geeft de bronzin', () => {
  const fact = 'De Vrijheid is een korenmolen in Beesd. De molen is in 1826 gebouwd.';
  const q = questionFor(poi(fact), seeded(1));
  assert.equal(q.kind, 'jaar');
  assert.equal(q.quote, 'De molen is in ____ gebouwd.');
  assert.equal(q.options[q.answer], '1826');
  assert.equal(new Set(q.options).size, 3);
  assert.deepEqual([...q.options].sort(), q.options);
  assert.ok(fact.includes(q.quote.replace('____', q.options[q.answer])));
});

test('jaartalvraag: geen vraag over een reeks jaren of een zin met twee jaartallen', () => {
  assert.equal(questionFor(poi('Het fort werd gebouwd van 1878-1881 en diende als verdediging.'), seeded(1)), null);
  assert.equal(questionFor(poi('De molen is in 1826 gebouwd en in 1975 gerestaureerd.'), seeded(1)), null);
  assert.equal(questionFor(poi('Het pand kostte 4450 gulden.'), seeded(1)), null);
});

test('jaartalvraag: een fout antwoord is nooit een ander jaartal uit hetzelfde feitje', () => {
  for (let seed = 0; seed < 200; seed++) {
    const q = questionFor(poi('De kerk is in 1850 gebouwd. Een brand in 1875 verwoestte de toren.'), seeded(seed));
    const right = q.options[q.answer];
    const other = right === '1850' ? '1875' : '1850';
    assert.ok(!q.options.includes(other), `seed ${seed}: ${q.options}`);
  }
});

test('lange bronzin: ingekort op een woordgrens, alleen als de rest geen jaartal of eeuw meer noemt', () => {
  const tail = ' met een rieten dak en een aangebouwde schuur waarin vroeger het vee stond en waar nu de wagens staan, en verder een bakhuis';
  const long = `Uit 1843 daterend kerkzaaltje behorende bij de reeds beschermde romaanse toren; een gepleisterd gebouw${tail}${tail}.`;
  const q = questionFor(poi(long), seeded(1));
  assert.equal(q.kind, 'jaar');
  assert.equal(q.quote, 'Uit ____ daterend kerkzaaltje behorende bij de reeds beschermde romaanse toren …');
  assert.ok(long.startsWith(whole(q.quote).replace('____', q.options[q.answer])));
  const later = `Boerderij met een rieten dak${tail}${tail}, gebouwd in 1843.`;
  assert.equal(questionFor(poi(later), seeded(1)), null);
  const two = `Uit 1843 daterend kerkzaaltje${tail}${tail}, verbouwd in 1901.`;
  assert.equal(questionFor(poi(two), seeded(1)), null);
});

test('eeuwvraag in cijfers en in woorden, met de schrijfwijze van de bron', () => {
  const a = questionFor(poi('Het koor stamt uit de 14e eeuw.'), seeded(1));
  assert.equal(a.kind, 'eeuw');
  assert.equal(a.quote, 'Het koor stamt uit de ____e eeuw.');
  assert.deepEqual(a.options, ['13', '14', '15']);
  assert.equal(a.answer, 1);
  const b = questionFor(poi('Boerderij, eerste helft negentiende eeuw, met rieten dak.'), seeded(1));
  assert.equal(b.quote, 'Boerderij, eerste helft ____ eeuw, met rieten dak.');
  assert.deepEqual(b.options, ['achttiende', 'negentiende', 'twintigste']);
  assert.equal(b.options[b.answer], 'negentiende');
  const c = questionFor(poi('Pand uit de twintigste eeuw.'), seeded(1));
  assert.deepEqual(c.options, ['achttiende', 'negentiende', 'twintigste']);
  assert.equal(c.answer, 2);
  const d = questionFor(poi('Een 19e-eeuws kerkgebouw in het dorp.'), seeded(1));
  assert.equal(d.quote, 'Een ____e-eeuws kerkgebouw in het dorp.');
  assert.equal(questionFor(poi('Pand met verdieping, 18e-19e eeuw.'), seeded(1)), null);
  assert.equal(questionFor(poi('Huis uit de zeventiende of achttiende eeuw.'), seeded(1)), null);
});

test('soortvraag bij een rijksmonument zonder jaartal of eeuw', () => {
  const m = poi('Dwarshuis onder zadeldak, rechts onderkelderd.', { cat: 'monument', name: 'Rijksmonument: boerderij' });
  const q = questionFor(m, seeded(3), ['boerderij', 'woonhuis', 'kerk en kerkonderdeel', 'pomp']);
  assert.equal(q.kind, 'soort');
  assert.equal(q.options[q.answer], 'boerderij');
  assert.equal(new Set(q.options).size, 3);
});

test('"sinds"-vraag als er niets anders is, en geen vraag zonder feitje', () => {
  const m = poi('Pand met zadeldak. Rijksmonument sinds 1971.', { cat: 'kerk', name: 'Kerk' });
  const q = questionFor(m, seeded(3));
  assert.equal(q.kind, 'sinds');
  assert.equal(q.options[q.answer], '1971');
  assert.equal(questionFor(poi(''), seeded(1)), null);
  assert.equal(questionFor({ id: 'b', cat: 'bank', name: 'Bankje' }, seeded(1)), null);
  assert.equal(questionFor(null), null);
});

test('alle feitjes in de data: elke vraag is geldig en klopt letterlijk met de bron', () => {
  const count = { jaar: 0, eeuw: 0, boom: 0, soort: 0, sinds: 0, geen: 0 };
  for (const p of pois) {
    if (!p.fact) continue;
    for (const seed of [1, 2, 3]) {
      const q = questionFor(p, seeded(seed), kinds, species);
      if (!q) { if (seed === 1) count.geen++; continue; }
      if (seed === 1) count[q.kind]++;
      assert.equal(q.options.length, 3, p.id);
      assert.equal(new Set(q.options).size, 3, `${p.id}: dubbele antwoorden ${q.options}`);
      assert.ok([0, 1, 2].includes(q.answer), p.id);
      if (q.kind === 'jaar' || q.kind === 'eeuw') {
        assert.equal(q.quote.split('____').length, 2, `${p.id}: ${q.quote}`);
        assert.ok(p.fact.includes(whole(q.quote).replace('____', q.options[q.answer])), `${p.id}: "${q.quote}" met ${q.options[q.answer]} staat niet in het feitje`);
        assert.ok(q.quote.length <= 235, `${p.id}: vraagzin van ${q.quote.length} tekens`);
        // Een fout antwoord mag geen tweede goede lezing geven
        for (const [i, o] of q.options.entries()) if (i !== q.answer) assert.ok(!p.fact.includes(whole(q.quote).replace('____', o)), p.id);
      }
      if (q.kind === 'boom') {
        assert.equal(q.options[q.answer], p.species, p.id);
        // Geen fout antwoord dat op de goede soort lijkt (beuk naast bruine beuk)
        for (const [i, o] of q.options.entries()) if (i !== q.answer) assert.ok(!o.includes(p.species) && !p.species.includes(o) && !o.split(' ').pop().endsWith(p.species.split(' ').pop()) && !p.species.split(' ').pop().endsWith(o.split(' ').pop()), `${p.id}: ${q.options}`);
      }
      if (q.kind === 'soort') assert.equal(`Rijksmonument: ${q.options[q.answer]}`, p.name);
      if (q.kind === 'sinds') assert.ok(p.fact.includes(`Rijksmonument sinds ${q.options[q.answer]}.`));
    }
  }
  assert.ok(count.jaar > 100 && count.eeuw > 100, JSON.stringify(count));
  assert.ok(count.boom > 150, JSON.stringify(count));
  assert.ok(count.geen < 60, JSON.stringify(count));
});

test('speurtocht kiezen: genoeg punten, verspreid, in looprichting', () => {
  let withQuest = 0;
  for (const route of routes) {
    const prep = prepareLine(route.line);
    const quest = buildQuest(poisAlongLine(prep, pois), prep.total, seeded(7), kinds);
    if (!quest) continue;
    withQuest++;
    assert.ok(quest.stops.length >= QUEST_MIN && quest.stops.length <= QUEST_MAX, `${route.name}: ${quest.stops.length}`);
    assert.equal(new Set(quest.stops.map((s) => s.id)).size, quest.stops.length, `${route.name}: dubbel punt`);
    for (let i = 1; i < quest.stops.length; i++) {
      assert.ok(quest.stops[i].along - quest.stops[i - 1].along >= Math.min(150, prep.total / 16) - 1, `${route.name}: punten op een kluitje`);
    }
    assert.deepEqual(cleanQuest(JSON.parse(JSON.stringify(quest))), quest, `${route.name}: bewaren en terughalen`);
  }
  assert.ok(withQuest >= 25, `${withQuest} van ${routes.length} routes met een speurtocht`);
});

test('te weinig punten met een feitje: geen speurtocht', () => {
  const along = [{ poi: poi('De molen is in 1826 gebouwd.'), along: 100 }, { poi: { id: 'b', cat: 'bank', name: 'Bankje', lat: 0, lng: 0 }, along: 500 }];
  assert.equal(buildQuest(along, 3000, seeded(1)), null);
  assert.equal(buildQuest([], 3000, seeded(1)), null);
});

test('score tellen', () => {
  const along = [1, 2, 3, 4].map((i) => ({ poi: poi(`De molen is in 18${i}6 gebouwd.`, { id: `p${i}` }), along: i * 700 }));
  const quest = buildQuest(along, 3000, seeded(1));
  assert.deepEqual(questScore(quest), { total: quest.stops.length, answered: 0, right: 0 });
  quest.stops[0].given = quest.stops[0].q.answer;
  quest.stops[1].given = (quest.stops[1].q.answer + 1) % 3;
  assert.deepEqual(questScore(quest), { total: quest.stops.length, answered: 2, right: 1 });
});

test('beschadigde bewaarde speurtocht wordt geweigerd', () => {
  const along = [1, 2, 3].map((i) => ({ poi: poi(`De molen is in 18${i}6 gebouwd.`, { id: `p${i}` }), along: i * 900 }));
  const good = buildQuest(along, 3000, seeded(1));
  const broken = (change) => { const q = JSON.parse(JSON.stringify(good)); change(q); return cleanQuest(q); };
  assert.ok(cleanQuest(JSON.parse(JSON.stringify(good))));
  for (const bad of [null, 5, 'x', {}, { stops: 'x' }, { stops: [] }, { stops: [null, null, null] }]) assert.equal(cleanQuest(bad), null);
  assert.equal(broken((q) => { q.stops[0].q.answer = 7; }), null);
  assert.equal(broken((q) => { q.stops[0].q.options = ['a', 'b']; }), null);
  assert.equal(broken((q) => { q.stops[0].q.options[1] = { toString: 1 }; }), null);
  assert.equal(broken((q) => { q.stops[1].given = 'ja'; }), null);
  assert.equal(broken((q) => { q.stops[2].lat = 'x'; }), null);
  assert.equal(broken((q) => { q.stops[2].q.kind = '__proto__'; }), null);
  assert.equal(broken((q) => { delete q.stops[0].q; }), null);
});

test('boomvraag: drie verschillende soorten, de goede is de soort uit het register', () => {
  const tree = { id: 'boom1', cat: 'boom', name: 'Monumentale boom: bruine beuk', species: 'bruine beuk', fact: 'Bruine beuk, geplant tussen 1810 en 1820.' };
  const q = questionFor(tree, seeded(2), [], ['bruine beuk', 'beuk', 'treurbeuk', 'taxus', 'zomereik', 'okkernoot']);
  assert.equal(q.kind, 'boom');
  assert.equal(q.options[q.answer], 'bruine beuk');
  assert.ok(!q.options.includes('beuk') && !q.options.includes('treurbeuk'));
  assert.equal(questionFor(tree, seeded(2), [], ['bruine beuk', 'taxus']), null);
  assert.equal(questionFor({ ...tree, species: undefined }, seeded(2), [], ['taxus', 'zomereik', 'es']), null);
});
