// Wandeldagboek: wat ze gelopen heeft, en wat dat bij elkaar is. Zonder DOM en zonder opslag.

export const MAX_ENTRIES = 1000;
export const MAX_TIME = 4e12;            // voorbij het jaar 2096: geen echte datum, en te groot voor een datumnotatie
export const MIN_WALKED_M = 500;        // korter dan dit telt niet als wandeling
const MILESTONES = [10, 25, 50, 100, 150, 200, 300, 400, 500, 750, 1000, 1500, 2000, 3000, 5000];

// Eén regel voor het dagboek uit een wandeling die eindigt, of null als het te kort was.
// `finished` is waar als ze de route heeft uitgelopen.
export function entryFor({ route, walkedM, finished, quest = null, now = Date.now() }) {
  const full = Boolean(finished);
  const meters = full ? Math.max(walkedM || 0, (route.km || 0) * 1000) : walkedM || 0;
  if (!full && meters < MIN_WALKED_M) return null;
  const entry = {
    at: now, routeId: String(route.id), name: String(route.saveName || route.name || 'Wandeling').slice(0, 80),
    km: Math.round(meters / 100) / 10, full, library: !route.kind,
  };
  if (quest) { entry.questRight = quest.right; entry.questTotal = quest.total; }
  return entry;
}

// Een regel uit de opslag nakijken; wat niet klopt valt weg
export function cleanEntry(e) {
  if (!e || typeof e !== 'object' || !Number.isFinite(e.at) || e.at <= 0 || e.at > MAX_TIME || typeof e.routeId !== 'string' || !e.routeId) return null;
  if (!Number.isFinite(e.km) || e.km < 0 || e.km > 100) return null;
  const out = { at: e.at, routeId: e.routeId, name: typeof e.name === 'string' && e.name.trim() ? e.name.slice(0, 80) : 'Wandeling', km: e.km, full: e.full === true, library: e.library === true };
  if (Number.isInteger(e.questRight) && Number.isInteger(e.questTotal) && e.questRight >= 0 && e.questTotal > 0 && e.questRight <= e.questTotal && e.questTotal <= 20) {
    out.questRight = e.questRight; out.questTotal = e.questTotal;
  }
  return out;
}

export function cleanLog(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.map(cleanEntry).filter(Boolean).sort((a, b) => b.at - a.at).slice(0, MAX_ENTRIES);
}

const dayKey = (ms) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Amsterdam' }).format(new Date(ms));   // jjjj-mm-dd

// Alles wat het dagboekscherm toont. `libraryIds` zijn de vaste routes van de app.
export function summarize(log, libraryIds, now = Date.now()) {
  const round = (km) => Math.round(km * 10) / 10;
  const today = dayKey(now);
  const year = today.slice(0, 4), month = today.slice(0, 7);
  let total = 0, thisYear = 0, thisMonth = 0;
  const days = new Set();
  const done = new Set();
  const ids = new Set(libraryIds);
  for (const e of log) {
    const day = dayKey(e.at);
    total += e.km;
    if (day.startsWith(year)) thisYear += e.km;
    if (day.startsWith(month)) thisMonth += e.km;
    days.add(day);
    if (e.full && e.library && ids.has(e.routeId)) done.add(e.routeId);
  }
  const next = MILESTONES.find((m) => m > total) || null;
  const reached = [...MILESTONES].reverse().find((m) => m <= total) || null;
  return {
    walks: log.length, days: days.size, km: round(total), kmYear: round(thisYear), kmMonth: round(thisMonth),
    routesDone: done.size, routesTotal: ids.size, doneIds: done,
    reached, next, toNext: next === null ? null : round(next - total),
  };
}

// Hoe vaak en wanneer voor het laatst een route helemaal gelopen is
export function timesWalked(log, routeId) {
  const hits = log.filter((e) => e.routeId === routeId && e.full);
  return { times: hits.length, last: hits.length ? Math.max(...hits.map((e) => e.at)) : null };
}

export function formatDay(ms, now = Date.now()) {
  const day = dayKey(ms);
  if (day === dayKey(now)) return 'vandaag';
  if (day === dayKey(now - 86400e3)) return 'gisteren';
  const sameYear = day.slice(0, 4) === dayKey(now).slice(0, 4);
  return new Intl.DateTimeFormat('nl-NL', { weekday: 'short', day: 'numeric', month: 'long', ...(sameYear ? {} : { year: 'numeric' }), timeZone: 'Europe/Amsterdam' }).format(new Date(ms));
}
