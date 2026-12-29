// Opslag op het toestel. Alles is klein (namen, lijnen van bewaarde rondjes), dus localStorage volstaat.

const PREFIX = 'wwb2:';
const OLD_KEY = 'wandelen-westbetuwe-routes';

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

export function savedIds() {
  return read('saved', []);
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
  return read('own', []);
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
  return read('walk', null);
}

export function setActiveWalk(value) {
  if (value) write('walk', value);
  else localStorage.removeItem(PREFIX + 'walk');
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
    const line = Array.isArray(r.path) ? r.path.filter((p) => Array.isArray(p) && p.length >= 2).map((p) => [p[0], p[1]]) : [];
    if (line.length < 2) continue;
    const meters = lengthOf(line);
    const first = line[0];
    const last = line[line.length - 1];
    addOwnRoute({
      id: 'oud-' + (r.id || n),
      name: r.name || 'Eigen route',
      km: Math.round(meters / 100) / 10,
      minutes: Math.round((meters / 1000 / 4.5) * 60 / 5) * 5,
      loop: Math.abs(first[0] - last[0]) < 0.0006 && Math.abs(first[1] - last[1]) < 0.0009,
      start: first,
      place: '',
      line,
      kind: 'oud',
    });
    n++;
  }
  return n;
}
