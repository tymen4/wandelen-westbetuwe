// Opslag op het toestel. Alles is klein (namen, lijnen van bewaarde rondjes), dus localStorage volstaat.

import { cleanLog, MAX_ENTRIES } from './journal.js';

const PREFIX = 'wwb2:';
const OLD_KEY = 'wandelen-westbetuwe-routes';
const MAX_OWN = 100;   // meer eigen routes dan dit laat de app niet zien

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export const prefs = {
  get: (key, fallback) => read('pref:' + key, fallback),
  set: (key, value) => write('pref:' + key, value),
};

// Alles wat uit de opslag komt wordt nagekeken voordat de app het gebruikt. De inhoud kan beschadigd zijn
// (een afgebroken schrijfactie, een oudere versie van de app) en dan mag de app niet stuklopen.
const isPoint = (p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180;
const num = (v, fallback = 0) => (Number.isFinite(v) && v >= 0 ? v : fallback);

function cleanRoute(r) {
  if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !r.id || !Array.isArray(r.line)) return null;
  const line = r.line.filter(isPoint).map((p) => [p[0], p[1]]);
  if (line.length < 2) return null;
  return {
    ...r,
    name: typeof r.name === 'string' && r.name.trim() ? r.name.slice(0, 80) : 'Eigen route',
    km: num(r.km),
    minutes: num(r.minutes),
    loop: Boolean(r.loop),
    place: typeof r.place === 'string' ? r.place : '',
    start: line[0],
    line,
  };
}

export function savedIds() {
  const ids = read('saved', []);
  return Array.isArray(ids) ? ids.filter((x) => typeof x === 'string') : [];
}

export function isSaved(id) {
  return savedIds().includes(id);
}

export function toggleSaved(id) {
  const ids = savedIds();
  const i = ids.indexOf(id);
  if (i >= 0) ids.splice(i, 1);
  else ids.unshift(id);
  write('saved', ids);
  return i < 0;
}

// Eigen routes: bewaarde gegenereerde rondjes en routes uit de oude app.
export function ownRoutes() {
  const all = read('own', []);
  return Array.isArray(all) ? all.slice(0, MAX_OWN).map(cleanRoute).filter(Boolean) : [];
}

export function addOwnRoute(route) {
  const all = ownRoutes().filter((r) => r.id !== route.id);
  all.unshift(route);
  return write('own', all);
}

export function removeOwnRoute(id) {
  write('own', ownRoutes().filter((r) => r.id !== id));
}

export function activeWalk() {
  const w = read('walk', null);
  if (!w || typeof w !== 'object') return null;
  const route = cleanRoute(w.route);
  if (!route) return null;
  const snap = w.snap && typeof w.snap === 'object' && !Array.isArray(w.snap) ? w.snap : {};
  // De speurtocht wordt door de app zelf nagekeken (cleanQuest); hier gaat hij ongelezen door
  return { route, reversed: w.reversed === true, snap, quest: w.quest };
}

export function setActiveWalk(value) {
  if (value) return write('walk', value);
  try {
    localStorage.removeItem(PREFIX + 'walk');
  } catch { /* opslag niet beschikbaar */ }
  return true;
}

// Neemt eenmalig de routes over die in de oude versie van de app waren opgeslagen. De oude sleutel blijft staan.
export function migrateOldRoutes(lengthOf) {
  if (read('migrated', false)) return 0;
  write('migrated', true);
  let old;
  try {
    old = JSON.parse(localStorage.getItem(OLD_KEY) || '[]');
  } catch {
    return 0;
  }
  if (!Array.isArray(old)) return 0;
  let n = 0;
  for (const r of old) {
    if (!r || typeof r !== 'object') continue;
    const line = Array.isArray(r.path) ? r.path.filter(isPoint).map((p) => [p[0], p[1]]) : [];
    if (line.length < 2) continue;
    const meters = lengthOf(line);
    const first = line[0];
    const last = line[line.length - 1];
    const id = typeof r.id === 'string' || typeof r.id === 'number' ? r.id : n;
    const ok = addOwnRoute({
      id: 'oud-' + id,
      name: typeof r.name === 'string' && r.name.trim() ? r.name : 'Eigen route',
      km: Math.round(meters / 100) / 10,
      minutes: Math.round((meters / 1000 / 4.5) * 60 / 5) * 5,
      loop: Math.abs(first[0] - last[0]) < 0.0006 && Math.abs(first[1] - last[1]) < 0.0009,
      start: first,
      place: '',
      line,
      kind: 'oud',
    });
    if (ok) n++;
  }
  return n;
}

// Het wandeldagboek: nieuwste eerst. Wat beschadigd is valt bij het lezen weg.
export function walkLog() {
  return cleanLog(read('log', []));
}

export function addWalk(entry) {
  return write('log', [entry, ...walkLog()].slice(0, MAX_ENTRIES));
}

export function removeWalk(at) {
  return write('log', walkLog().filter((e) => e.at !== at));
}
