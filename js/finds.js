// Vondsten: foto's die ze onderweg maakt, en de zoekkaart van het seizoen. Zonder DOM en zonder opslag.

export const MAX_FINDS = 500;
export const PHOTO_MAX_PX = 1280;    // langste zijde van de bewaarde foto
export const THUMB_PX = 240;

// Wat voor vondst het is. De sleutel wordt bewaard, het woord staat op het scherm.
export const KINDS = {
  plant: ['🌼', 'Bloem of plant'],
  boom: ['🌳', 'Boom'],
  vogel: ['🐦', 'Vogel'],
  dier: ['🐑', 'Dier'],
  gebouw: ['🏛️', 'Gebouw'],
  uitzicht: ['🌅', 'Uitzicht'],
  schat: ['📦', 'Geocache'],
  anders: ['📷', 'Iets anders'],
};

// De zoekkaart: acht dingen die het hele jaar te vinden zijn in het rivierengebied, en vier van het seizoen.
// Eigen lijst, geen overgenomen bron.
const ALWAYS = [
  ['molen', '🌬️', 'Een molen'],
  ['kerktoren', '⛪', 'Een kerktoren'],
  ['knotwilg', '🌳', 'Een knotwilg'],
  ['reiger', '🪶', 'Een reiger'],
  ['zwaan', '🦢', 'Een zwaan'],
  ['boomgaard', '🍎', 'Een boomgaard'],
  ['water', '⛴️', 'Een pont of een brug'],
  ['weidedier', '🐄', 'Een koe, schaap of paard'],
];
const SEASONAL = {
  lente: [['bloesem', '🌸', 'Bloesem aan een boom'], ['lam', '🐑', 'Een lammetje'], ['ooievaar', '🪺', 'Een ooievaar of een ooievaarsnest'], ['lentebloem', '🌼', 'Een bloem in de berm']],
  zomer: [['vlinder', '🦋', 'Een vlinder'], ['libel', '🪰', 'Een libel'], ['fruit', '🍒', 'Fruit aan een boom'], ['klaproos', '🌺', 'Een klaproos']],
  herfst: [['paddenstoel', '🍄', 'Een paddenstoel'], ['herfstblad', '🍂', 'Een boom in herfstkleur'], ['ganzen', '🪿', 'Ganzen in de lucht of op het land'], ['fruit', '🍐', 'Een appel of peer aan de boom']],
  winter: [['rijp', '❄️', 'Rijp, ijs of sneeuw'], ['ganzen', '🪿', 'Ganzen in de lucht of op het land'], ['kaleboom', '🌲', 'Een vogelnest in een kale boom'], ['zonlaag', '🌄', 'De lage zon boven de dijk']],
};
export const SEASON_NAME = { lente: 'Lente', zomer: 'Zomer', herfst: 'Herfst', winter: 'Winter' };

const nlDate = (ms) => {
  const [y, m] = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Amsterdam' }).format(new Date(ms)).split('-').map(Number);
  return { y, m };
};

// Het seizoen van een moment, met de sleutel van die zoekkaart. December hoort bij de winter van het jaar erna.
export function seasonOf(ms = Date.now()) {
  const { y, m } = nlDate(ms);
  const season = m >= 3 && m <= 5 ? 'lente' : m >= 6 && m <= 8 ? 'zomer' : m >= 9 && m <= 11 ? 'herfst' : 'winter';
  const year = season === 'winter' && m === 12 ? y + 1 : y;
  return { season, year, key: `${year}-${season}` };
}

// De twaalf vakjes van de zoekkaart van een moment
export function cardFor(ms = Date.now()) {
  const { season, year, key } = seasonOf(ms);
  const items = [...ALWAYS, ...SEASONAL[season]].map(([id, icon, label]) => ({ id, icon, label }));
  return { key, title: `${SEASON_NAME[season]} ${year}`, items };
}

// De zoekkaart met wat er al gevonden is: per vakje de eerste vondst die erbij hoort
export function cardProgress(finds, ms = Date.now()) {
  const card = cardFor(ms);
  const items = card.items.map((item) => {
    const hit = finds.filter((f) => f.card === card.key && f.item === item.id).sort((a, b) => a.at - b.at)[0] || null;
    return { ...item, find: hit };
  });
  const found = items.filter((x) => x.find).length;
  return { ...card, items, found, total: items.length, complete: found === items.length };
}

const isId = (v) => typeof v === 'string' && /^[a-z0-9-]{1,40}$/i.test(v);

// Een vondst uit de opslag nakijken (zonder de foto zelf); wat niet klopt levert null op
export function cleanFind(f) {
  if (!f || typeof f !== 'object' || !isId(f.id) || !Number.isFinite(f.at) || f.at <= 0 || f.at > 4e12) return null;
  const out = { id: f.id, at: f.at, kind: Object.hasOwn(KINDS, f.kind) ? f.kind : 'anders', note: typeof f.note === 'string' ? f.note.slice(0, 200) : '' };
  if (Number.isFinite(f.lat) && Number.isFinite(f.lng) && Math.abs(f.lat) <= 90 && Math.abs(f.lng) <= 180) { out.lat = f.lat; out.lng = f.lng; }
  if (typeof f.place === 'string' && f.place) out.place = f.place.slice(0, 60);
  if (typeof f.route === 'string' && f.route) out.route = f.route.slice(0, 80);
  if (typeof f.card === 'string' && /^\d{4}-(lente|zomer|herfst|winter)$/.test(f.card) && isId(f.item)) { out.card = f.card; out.item = f.item; }
  if (typeof f.thumb === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(f.thumb) && f.thumb.length < 80000) out.thumb = f.thumb;
  return out;
}

export function cleanFinds(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  return raw.map(cleanFind).filter((f) => f && !seen.has(f.id) && seen.add(f.id)).sort((a, b) => b.at - a.at).slice(0, MAX_FINDS);
}

// Afmetingen van de verkleinde foto: de langste zijde wordt hooguit `max`, nooit groter dan het origineel
export function fitSize(width, height, max) {
  if (!(width > 0) || !(height > 0)) return null;
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

// De dichtstbijzijnde plaats, voor "bij Tricht" onder een vondst. Verder dan 5 km: geen plaatsnaam.
export function nearestPlace(places, lat, lng) {
  let best = null, bestD = Infinity;
  for (const p of places) {
    const d = Math.hypot((p.lat - lat) * 111320, (p.lng - lng) * 111320 * Math.cos((lat * Math.PI) / 180));
    if (d < bestD) { bestD = d; best = p; }
  }
  return best && bestD <= 5000 ? best.name : '';
}

export function newId(now = Date.now(), rand = Math.random) {
  return `v${now.toString(36)}-${Math.floor(rand() * 1e9).toString(36)}`;
}

// Tellingen voor het scherm
export function tally(finds) {
  const perKind = {};
  for (const f of finds) perKind[f.kind] = (perKind[f.kind] || 0) + 1;
  return { total: finds.length, perKind };
}
