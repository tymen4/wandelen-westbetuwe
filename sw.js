// Service worker: de app, de bibliotheken en de routedata staan op het toestel en werken zonder internet.
// Kaarttegels worden bewaard zodra ze bekeken zijn. Er wordt niets vooraf gedownload.

const VERSION = 'v14';
const SHELL = `wwb-shell-${VERSION}`;
const TILES = 'wwb-tiles-v1';
const MAX_TILES = 1500;
const PHOTOS = 'wwb-soorten-v1';   // foto's van het natuurboekje: blijven staan bij een nieuwe versie van de app

const FILES = [
  './', 'index.html', 'manifest.webmanifest',
  'css/app.css',
  'js/app.js', 'js/geo.js', 'js/walk.js', 'js/score.js', 'js/generator.js', 'js/store.js', 'js/network.js', 'js/loops.js', 'js/quest.js', 'js/weather.js', 'js/journal.js', 'js/speech.js', 'js/finds.js', 'js/photos.js', 'js/seen.js', 'js/settings.js', 'js/book.js',
  'vendor/leaflet.js', 'vendor/leaflet.css',
  'data/routes.json', 'data/pois.json', 'data/places.json', 'data/network.json', 'data/seen.json', 'data/species.json',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('wwb-shell-') && k !== SHELL).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function trimTiles() {
  const cache = await caches.open(TILES);
  const keys = await cache.keys();
  // Oudste eerst weg
  for (const key of keys.slice(0, Math.max(0, keys.length - MAX_TILES))) await cache.delete(key);
}

async function tile(event) {
  const { request } = event;
  const cache = await caches.open(TILES);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) {
    const copy = res.clone();
    event.waitUntil(cache.put(request, copy).then(() => (Math.random() < 0.02 ? trimTiles() : null)));
  }
  return res;
}

// Foto's van soorten: bewaard zodra ze bekeken zijn, daarna altijd van het toestel
async function photo(event) {
  const cache = await caches.open(PHOTOS);
  const hit = await cache.match(event.request);
  if (hit) return hit;
  const res = await fetch(event.request);
  if (res.ok) event.waitUntil(cache.put(event.request, res.clone()));
  return res;
}

// Eigen bestanden: eerst van het toestel, op de achtergrond verversen voor de volgende keer.
async function shell(event) {
  const { request } = event;
  const cache = await caches.open(SHELL);
  const hit = await cache.match(request, { ignoreSearch: true });
  const fresh = fetch(request).then(async (res) => {
    if (res.ok) await cache.put(request, res.clone());
    return res;
  }).catch(() => null);
  // Houd de worker in leven tot de nieuwe versie is opgeslagen
  event.waitUntil(fresh);
  return hit || (await fresh) || new Response('Geen verbinding', { status: 503 });
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.hostname === 'service.pdok.nl') {
    event.respondWith(tile(event));
  } else if (url.origin === self.location.origin && url.pathname.includes('/data/soorten/')) {
    event.respondWith(photo(event).catch(() => new Response('Geen verbinding', { status: 503 })));
  } else if (url.origin === self.location.origin) {
    event.respondWith(shell(event));
  }
});
