// Speurtocht: vragen bij punten langs een route. Zonder DOM.
//
// Elke vraag komt letterlijk uit het feitje van het punt: een zin waarin het jaartal of de eeuw is weggelaten,
// of de soort monument volgens het register. Het goede antwoord terugzetten geeft dus altijd de bronzin terug.

export const QUEST_MIN = 3;
export const QUEST_MAX = 8;
const BLANK = '____';
const MAX_QUOTE = 230;
const THIS_YEAR = 2026;
const CENTURY_WORDS = ['elfde', 'twaalfde', 'dertiende', 'veertiende', 'vijftiende', 'zestiende', 'zeventiende', 'achttiende', 'negentiende', 'twintigste'];
const ABBREVIATIONS = new Set(['ca', 'o.a', 'st', 'nr', 'ds', 'bijv', 'jhr', 'mr', 'dr', 'ir', 'v.chr', 'n.chr', 'resp', 'blz', 'evt', 'c.q', 'd.w.z', 'enz', 'ong', 'circa', 'no']);
const SIGHTS = new Set(['kerk', 'molen', 'fort', 'kasteel']);
const KIND_WEIGHT = { jaar: 2, eeuw: 1.5, boom: 2, soort: 1, sinds: 0.5 };

// Knipt tekst in zinnen, zonder te knippen na een afkorting, een voorletter of een rangnummer.
export function splitSentences(text) {
  const clean = String(text || '').split(/\s+/).join(' ').trim();
  const parts = [];
  let from = 0;
  const boundary = /[.!?…]\s+(?=[A-ZÀ-Ý0-9'"‘“])/g;
  for (let m; (m = boundary.exec(clean));) {
    parts.push(clean.slice(from, m.index + 1));
    from = m.index + m[0].length;
  }
  if (from < clean.length) parts.push(clean.slice(from));
  const out = [];
  for (const part of parts) {
    if (out.length) {
      const last = out[out.length - 1].split(' ').pop().replace(/\.$/, '').toLowerCase();
      if (ABBREVIATIONS.has(last) || /^(?:[a-z]\.)*[a-z]$/.test(last) || /^\d{1,2}$/.test(last)) {
        out[out.length - 1] += ' ' + part;
        continue;
      }
    }
    out.push(part);
  }
  return out;
}

// Een lange bronzin wordt ingekort tot het eerste deel, op een woordgrens, met " …" erachter.
// Wat overblijft is nog steeds letterlijk de bron. Het ingekorte deel moet de hele zin kunnen dragen:
// staat er in de rest nog een jaartal of eeuw, dan doet de zin niet mee.
const CUT = ' …';
function shorten(sentence) {
  if (sentence.length <= MAX_QUOTE) return sentence;
  const semi = sentence.indexOf('; ');
  let end = semi > 40 && semi <= MAX_QUOTE ? semi : sentence.lastIndexOf(' ', MAX_QUOTE - 30);
  if (end < 40) return null;
  const head = sentence.slice(0, end).replace(/[,;:(]+$/, '');
  const rest = sentence.slice(head.length);
  if (/\b\d{4}\b|eeuw/i.test(rest) || /\d$/.test(head)) return null;
  return head + CUT;
}

function pick(list, rand) {
  return list[Math.floor(rand() * list.length)];
}

// Drie antwoorden in oplopende volgorde, met de plek van het goede antwoord
function threeOptions(right, wrong, order) {
  const options = [right, ...wrong].sort(order);
  return { options: options.map(String), answer: options.indexOf(right) };
}

function yearQuestion(sentence, allYears, rand) {
  const years = sentence.match(/\b\d{4}\b/g) || [];
  if (years.length !== 1) return null;
  const year = Number(years[0]);
  if (year < 1000 || year > THIS_YEAR) return null;
  // Geen jaartal in een reeks ("1878-1881") of als deel van een groter getal
  const at = sentence.indexOf(years[0]);
  if (/[\d\-–/]/.test(sentence[at - 1] || '') || /[\d\-–/]/.test(sentence[at + 4] || '')) return null;
  const wrong = [];
  const offsets = [-100, -75, -50, -25, -10, 10, 25, 50, 75, 100];
  for (let tries = 0; tries < 40 && wrong.length < 2; tries++) {
    const other = year + pick(offsets, rand);
    if (other >= 1000 && other <= THIS_YEAR && !wrong.includes(other) && !allYears.includes(other)) wrong.push(other);
  }
  if (wrong.length < 2) return null;
  return { kind: 'jaar', ask: 'Welk jaartal hoort op de puntjes?', quote: sentence.replace(years[0], BLANK), ...threeOptions(year, wrong, (a, b) => a - b) };
}

function centuryQuestion(sentence) {
  if (/\b\d{4}\b/.test(sentence)) return null;
  const numeric = [...sentence.matchAll(/\b(\d{1,2})(?=(?:e|de|ste)[- ]eeuw)/g)];
  const words = [...sentence.matchAll(new RegExp(`\\b(${CENTURY_WORDS.join('|')})(?=[- ]eeuw)`, 'gi'))];
  if (numeric.length + words.length !== 1) return null;
  // Staat er nog een eeuw in de zin ("18e-19e eeuw", "zeventiende of achttiende eeuw"), dan is er geen enkel goed antwoord
  const mentions = (sentence.match(/\b\d{1,2}(?:e|de|ste)\b/g) || []).length
    + (sentence.match(new RegExp(`\\b(${CENTURY_WORDS.join('|')})\\b`, 'gi')) || []).length;
  if (mentions !== 1) return null;
  if (numeric.length) {
    const n = Number(numeric[0][1]);
    if (n < 11 || n > 20) return null;
    const three = n === 20 ? [18, 19, 20] : n === 11 ? [11, 12, 13] : [n - 1, n, n + 1];
    const at = numeric[0].index;
    const quote = sentence.slice(0, at) + BLANK + sentence.slice(at + numeric[0][1].length);
    return { kind: 'eeuw', ask: 'Welke eeuw hoort op de puntjes?', quote, options: three.map(String), answer: three.indexOf(n) };
  }
  const word = words[0][1];
  const i = CENTURY_WORDS.indexOf(word.toLowerCase());
  const lo = Math.min(Math.max(i - 1, 0), CENTURY_WORDS.length - 3);
  const three = CENTURY_WORDS.slice(lo, lo + 3);
  const at = words[0].index;
  const quote = sentence.slice(0, at) + BLANK + sentence.slice(at + word.length);
  // De bron kan met een hoofdletter schrijven: het goede antwoord houdt de schrijfwijze van de bron
  const options = three.map((w) => (w === word.toLowerCase() ? word : w));
  return { kind: 'eeuw', ask: 'Welke eeuw hoort op de puntjes?', quote, options, answer: three.indexOf(word.toLowerCase()) };
}

// De vraag bij één punt, of null als er geen eerlijke vraag te maken is.
// `kinds` is de lijst soorten monumenten in de data, voor de foute antwoorden bij een soortvraag.
// `species` is de lijst boomsoorten in de data, voor de foute antwoorden bij een boomvraag.
export function questionFor(poi, rand = Math.random, kinds = [], species = []) {
  if (!poi || typeof poi.fact !== 'string' || !poi.fact) return null;
  if (poi.cat === 'boom') {
    // Een kijkvraag: ze staat voor de boom. Foute antwoorden zijn andere soorten uit het register,
    // en nooit een soort waarvan de naam in de goede zit of andersom (beuk en bruine beuk).
    const own = typeof poi.species === 'string' ? poi.species : '';
    const last = (k) => k.split(' ').pop();
    const others = [...new Set(species)].filter((k) => k !== own && !k.includes(own) && !own.includes(k)
      && !last(k).endsWith(last(own)) && !last(own).endsWith(last(k)));
    if (!own || others.length < 2) return null;
    const wrong = [];
    for (let tries = 0; tries < 40 && wrong.length < 2; tries++) {
      const other = pick(others, rand);
      if (!wrong.includes(other)) wrong.push(other);
    }
    if (wrong.length < 2) return null;
    return { kind: 'boom', ask: 'Hier staat een monumentale boom. Welke soort is het volgens het bomenregister?', quote: '', ...threeOptions(own, wrong, (a, b) => a.localeCompare(b, 'nl')) };
  }
  const sentences = splitSentences(poi.fact);
  const body = sentences.filter((s) => !/^Rijksmonument sinds \d{4}\.$/.test(s));
  const allYears = (poi.fact.match(/\b\d{4}\b/g) || []).map(Number);
  const usable = body.map(shorten).filter(Boolean);
  for (const make of [(s) => yearQuestion(s, allYears, rand), centuryQuestion]) {
    const found = usable.map(make).filter(Boolean);
    if (found.length) return pick(found, rand);
  }
  if (poi.cat === 'monument' && typeof poi.name === 'string' && poi.name.startsWith('Rijksmonument: ')) {
    const kind = poi.name.slice('Rijksmonument: '.length);
    const others = [...new Set(kinds)].filter((k) => k !== kind && !k.includes(kind) && !kind.includes(k));
    if (kind && others.length >= 2) {
      const wrong = [];
      for (let tries = 0; tries < 40 && wrong.length < 2; tries++) {
        const other = pick(others, rand);
        if (!wrong.includes(other)) wrong.push(other);
      }
      if (wrong.length === 2) {
        return { kind: 'soort', ask: 'Wat is dit rijksmonument volgens het register?', quote: '', ...threeOptions(kind, wrong, (a, b) => a.localeCompare(b, 'nl')) };
      }
    }
  }
  const since = sentences.find((s) => /^Rijksmonument sinds \d{4}\.$/.test(s));
  if (since) {
    const q = yearQuestion(since, [], rand);
    if (q) return { ...q, kind: 'sinds', ask: 'Sinds welk jaar is dit een rijksmonument?', quote: '' };
  }
  return null;
}

// De soorten monumenten die in de data voorkomen
export function monumentKinds(pois) {
  const kinds = new Set();
  for (const p of pois) {
    if (p.cat === 'monument' && typeof p.name === 'string' && p.name.startsWith('Rijksmonument: ')) kinds.add(p.name.slice(15));
  }
  return [...kinds];
}

// De boomsoorten die in de data voorkomen
export function treeSpecies(pois) {
  const out = new Set();
  for (const p of pois) if (p.cat === 'boom' && typeof p.species === 'string' && p.species) out.add(p.species);
  return [...out];
}

// Kiest de punten van de speurtocht, verspreid over de route. `along` is de uitkomst van poisAlongLine.
// Geeft { stops: [...] } of null als er te weinig punten met een vraag zijn.
export function buildQuest(along, totalM, rand = Math.random, kinds = [], species = []) {
  const candidates = [];
  for (const { poi, along: at } of along) {
    const q = questionFor(poi, rand, kinds, species);
    if (!q) continue;
    const weight = (SIGHTS.has(poi.cat) ? 3 : 0) + KIND_WEIGHT[q.kind] + rand();
    candidates.push({ id: poi.id, name: poi.name || '', cat: poi.cat, lat: poi.lat, lng: poi.lng, along: at, q, weight });
  }
  const want = Math.min(QUEST_MAX, Math.max(QUEST_MIN, Math.round(totalM / 900)));
  const minGap = Math.min(150, totalM / (want * 2));
  const chosen = [];
  const free = (c) => chosen.every((x) => Math.abs(x.along - c.along) >= minGap);
  // Eerst het beste punt per stuk route, zodat de vragen niet op een kluitje liggen
  for (let i = 0; i < want; i++) {
    const inPart = candidates.filter((c) => c.along >= (totalM * i) / want && c.along < (totalM * (i + 1)) / want && free(c));
    if (inPart.length) chosen.push(inPart.reduce((a, b) => (b.weight > a.weight ? b : a)));
  }
  for (const c of [...candidates].sort((a, b) => b.weight - a.weight)) {
    if (chosen.length >= want) break;
    if (!chosen.includes(c) && free(c)) chosen.push(c);
  }
  if (chosen.length < QUEST_MIN) return null;
  chosen.sort((a, b) => a.along - b.along);
  return { stops: chosen.map(({ weight, ...stop }) => ({ ...stop, given: null })) };
}

export function questScore(quest) {
  const answered = quest.stops.filter((s) => s.given !== null);
  return { total: quest.stops.length, answered: answered.length, right: answered.filter((s) => s.given === s.q.answer).length };
}

// Een bewaarde speurtocht nakijken: alles wat niet klopt levert null op, dan is het een gewone wandeling.
export function cleanQuest(saved) {
  if (!saved || !Array.isArray(saved.stops) || saved.stops.length < QUEST_MIN || saved.stops.length > QUEST_MAX) return null;
  const stops = [];
  for (const s of saved.stops) {
    const q = s && s.q;
    const ok = s && typeof s.id === 'string' && typeof s.name === 'string' && typeof s.cat === 'string'
      && Number.isFinite(s.lat) && Number.isFinite(s.lng) && Number.isFinite(s.along)
      && q && typeof q.ask === 'string' && typeof q.quote === 'string' && Object.hasOwn(KIND_WEIGHT, q.kind)
      && Array.isArray(q.options) && q.options.length === 3 && q.options.every((o) => typeof o === 'string')
      && [0, 1, 2].includes(q.answer) && (s.given === null || [0, 1, 2].includes(s.given));
    if (!ok) return null;
    stops.push({ id: s.id, name: s.name, cat: s.cat, lat: s.lat, lng: s.lng, along: s.along, given: s.given,
      q: { kind: q.kind, ask: q.ask, quote: q.quote, options: [...q.options], answer: q.answer } });
  }
  return { stops };
}
