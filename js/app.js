// Wandelen in West Betuwe: schermen, kaart en wandelmodus.

import { formatDuration, formatKm, haversine, minutesFor, pointAt, poisAlongLine, prepareLine, SILENT } from './geo.js';
import { createWalk, muteOffRoute, nextPoi, snapshot, update as updateWalk } from './walk.js';
import { generateLoops } from './generator.js';
import { decodeNetwork } from './network.js';
import { generateLocalLoops } from './loops.js';
import { cleanBook, FIND_KIND, groupPage, groupsOf, monthsText, photoCredit } from './book.js';
import { buildQuest, cleanQuest, monumentKinds, questScore, treeSpecies } from './quest.js';
import { cleanSeen, hoursText, SEEN_GROUPS, seenFor, transitUrl } from './seen.js';
import { parseWeather, weatherUrl } from './weather.js';
import { entryFor, formatDay, summarize as summarizeLog, timesWalked } from './journal.js';
import { canSpeak, isSpeaking, prime as primeSpeech, speak, stopSpeaking } from './speech.js';
import { cardProgress, fitSize, KINDS, nearestPlace, newId, PHOTO_MAX_PX, THUMB_PX } from './finds.js';
import { addFind, getPhoto, listFinds, removeFind } from './photos.js';
import { APP_VERSION, feedbackText, mailtoUrl, MAX_FEEDBACK, TEXT_SIZES, textSize } from './settings.js';
import * as store from './store.js';

const L = window.L;
const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const km = (v) => `${String(v).replace('.', ',')} km`;
// Links komen uit OpenStreetMap, waar iedereen kan schrijven: alleen gewone webadressen toelaten.
const safeUrl = (u) => (/^https?:\/\//i.test(String(u || '')) ? String(u) : '');

const POI = {
  bank: ['🪑', 'Bankje'], picknick: ['🧺', 'Picknickplek'], toilet: ['🚻', 'Toilet'], water: ['🚰', 'Drinkwater'],
  eten: ['☕', 'Eten en drinken'], boerderijwinkel: ['🍎', 'Boerderijwinkel'], uitzicht: ['🔭', 'Uitzichtpunt'],
  vogelhut: ['🐦', 'Vogelkijkhut'], molen: ['🌬️', 'Molen'], kasteel: ['🏰', 'Kasteel'], fort: ['🛡️', 'Fort'],
  kerk: ['⛪', 'Kerk'], veer: ['⛴️', 'Voetveer'], monument: ['🏛️', 'Rijksmonument'],
  boom: ['🌳', 'Monumentale boom'], boomgaard: ['🍐', 'Boomgaard'],
};
const LENGTHS = { kort: [0, 5], middel: [5, 10], lang: [10, 999] };
const HOME = [51.881, 5.286]; // Geldermalsen
const IS_IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const IS_STANDALONE = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

const state = {
  routes: [], pois: [], places: [], attribution: '',
  preps: new Map(), along: new Map(), quests: new Map(), questKinds: [], weather: new Map(), journal: null, finds: null, draft: null, photoUrl: null,
  proposals: [], proposalMeta: null, selectedProposal: 0,
  place: store.prefs.get('place', 'Geldermalsen'),
  length: store.prefs.get('length', ''),
  me: null, meAccuracy: null,
  backTo: '#/routes',
  reversed: false,
};

let map, baseBrt, baseLucht, overviewLayer, routeLayer, poiLayer, questLayer, meMarker, meCircle;
let watchId = null;
let walk = null;          // { route, state, follow, wakeLock, lastSave, gotFix }
let audioCtx = null;

// ---------- Data ----------

async function loadData() {
  const [routes, pois, places] = await Promise.all(
    ['routes', 'pois', 'places'].map((n) => fetch(`data/${n}.json`).then((r) => {
      if (!r.ok) throw new Error(n);
      return r.json();
    })),
  );
  // Een half binnengekomen of verkeerd bestand mag de app niet laten vastlopen: alleen bruikbare regels gaan mee
  const point = (lat, lng) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  if (!routes || !Array.isArray(routes.routes) || !pois || !Array.isArray(pois.pois) || !places || !Array.isArray(places.places)) throw new Error('vorm');
  state.routes = routes.routes.filter((r) => r && typeof r.id === 'string' && typeof r.name === 'string' && Number.isFinite(r.km)
    && Array.isArray(r.line) && r.line.length >= 2 && r.line.every((q) => Array.isArray(q) && point(q[0], q[1])) && Array.isArray(r.start) && point(r.start[0], r.start[1]));
  state.attribution = typeof routes.attribution === 'string' ? routes.attribution : '';
  state.pois = pois.pois.filter((q) => q && typeof q.id === 'string' && Object.hasOwn(POI, q.cat) && point(q.lat, q.lng));
  state.questKinds = monumentKinds(state.pois);
  state.treeSpecies = treeSpecies(state.pois);
  // De soortenlijst is een extra: zonder dat bestand werkt de rest gewoon
  fetch('data/species.json').then((r) => (r.ok ? r.json() : null)).then((raw) => { state.book = cleanBook(raw); keepPhotos(); if (BOOK_NATURE.includes(document.body.dataset.view)) render(); }).catch(() => {});
  fetch('data/seen.json').then((r) => (r.ok ? r.json() : null)).then((raw) => { state.seen = cleanSeen(raw); showSeen(); }).catch(() => {});
  state.places = places.places.filter((q) => q && typeof q.name === 'string' && point(q.lat, q.lng) && q.inside && q.kind !== 'hamlet');
  if (!state.places.some((p) => p.name === state.place) && state.place !== 'Bij mij') state.place = 'Geldermalsen';
}

function allRoutes() {
  return [...state.routes, ...store.ownRoutes(), ...state.proposals];
}

function findRoute(id) {
  const active = store.activeWalk();
  return allRoutes().find((r) => r.id === id) || (active && active.route.id === id ? active.route : null);
}

function prepFor(route, reversed = false) {
  const key = route.id + (reversed ? ':r' : '');
  if (!state.preps.has(key)) {
    state.preps.set(key, prepareLine(reversed ? [...route.line].reverse() : route.line));
  }
  return state.preps.get(key);
}

function alongFor(route, reversed = false) {
  const key = route.id + (reversed ? ':r' : '');
  if (!state.along.has(key)) state.along.set(key, poisAlongLine(prepFor(route, reversed), state.pois));
  return state.along.get(key);
}

function origin() {
  if (state.place === 'Bij mij' && state.me) return state.me;
  const p = state.places.find((x) => x.name === state.place);
  return p ? [p.lat, p.lng] : HOME;
}

function facts(route) {
  const shape = route.loop ? 'rondje' : 'heen, niet terug';
  return `${km(route.km)} · ${formatDuration(route.minutes)} · ${shape}`;
}

function iconCounts(route) {
  const counts = {};
  for (const { poi } of alongFor(route)) {
    if (poi.cat === 'monument') continue;
    counts[poi.cat] = (counts[poi.cat] || 0) + 1;
  }
  const order = ['eten', 'boerderijwinkel', 'bank', 'picknick', 'kerk', 'molen', 'kasteel', 'fort', 'boom', 'boomgaard', 'uitzicht', 'vogelhut', 'veer', 'toilet', 'water'];
  return order.filter((c) => counts[c]).map((c) => `<span title="${POI[c][1]}">${POI[c][0]} ${counts[c]}</span>`).join('');
}

// ---------- Kaart ----------

function initMap() {
  map = L.map('map', { zoomControl: true, attributionControl: true, zoomSnap: 0.5 }).setView(HOME, 13);
  baseBrt = L.tileLayer('https://service.pdok.nl/brt/achtergrondkaart/wmts/v2_0/standaard/EPSG:3857/{z}/{x}/{y}.png', {
    minZoom: 9, maxZoom: 19, crossOrigin: true, attribution: 'Kaart: Kadaster (CC BY 4.0)',
  }).addTo(map);
  baseLucht = L.tileLayer('https://service.pdok.nl/hwh/luchtfotorgb/wmts/v1_0/Actueel_orthoHR/EPSG:3857/{z}/{x}/{y}.jpeg', {
    minZoom: 9, maxZoom: 19, crossOrigin: true, attribution: 'Luchtfoto: Beeldmateriaal Nederland (CC BY 4.0)',
  });
  map.attributionControl.setPrefix(false);
  overviewLayer = L.layerGroup();
  routeLayer = L.layerGroup().addTo(map);
  poiLayer = L.layerGroup().addTo(map);
  questLayer = L.layerGroup().addTo(map);
  // Verschuift ze de kaart zelf, dan springt hij niet meer terug naar haar positie tot ze op "Waar ben ik" tikt.
  // De vingerbeweging zelf telt ook: vlak na een nieuwe meting meldt Leaflet het slepen niet altijd.
  const stopFollowing = () => { if (walk) walk.follow = false; };
  map.on('dragstart', stopFollowing);
  map.getContainer().addEventListener('touchmove', stopFollowing, { passive: true });
  // De kaart is per scherm anders van maat. Zonder dit tekent Leaflet alleen het oude formaat
  // en blijft de rest grijs tot de kaart beweegt.
  if (window.ResizeObserver) new ResizeObserver(() => map.invalidateSize({ pan: false })).observe(map.getContainer());
  map.on('moveend', () => {
    if (document.body.dataset.view === 'kaart') drawMapPois();
  });
}

function poiMarker(poi, { small = false, nr = null } = {}) {
  const [icon, label] = POI[poi.cat];
  // Het tikdoel is altijd 44 px, ook als het icoon zelf klein getekend is
  const marker = L.marker([poi.lat, poi.lng], {
    icon: L.divIcon({ className: 'marker-hit', html: `<div class="marker marker-poi${small ? ' small' : ''}">${icon}</div>`, iconSize: [44, 44], iconAnchor: [22, 22] }),
    title: poi.name || label, keyboard: false, zIndexOffset: small ? 0 : 200,
  });
  marker.on('click', () => showPoi(poi, nr));
  return marker;
}

function bearing(a, b) {
  const y = Math.sin(((b[1] - a[1]) * Math.PI) / 180) * Math.cos((b[0] * Math.PI) / 180);
  const x = Math.cos((a[0] * Math.PI) / 180) * Math.sin((b[0] * Math.PI) / 180)
    - Math.sin((a[0] * Math.PI) / 180) * Math.cos((b[0] * Math.PI) / 180) * Math.cos(((b[1] - a[1]) * Math.PI) / 180);
  return (Math.atan2(y, x) * 180) / Math.PI;
}

function drawRoute(route, { reversed = false, pois = true, fit = true } = {}) {
  routeLayer.clearLayers();
  poiLayer.clearLayers();
  const prep = prepFor(route, reversed);
  const line = prep.line;
  L.polyline(line, { color: '#fff', weight: 11, opacity: 0.95, interactive: false }).addTo(routeLayer);
  L.polyline(line, { color: getComputedStyle(document.body).getPropertyValue('--route').trim() || '#c2185b', weight: 6, opacity: 1, interactive: false }).addTo(routeLayer);
  // Pijlen in looprichting, om de 500 m
  const step = Math.max(350, Math.min(700, prep.total / 8));
  for (let m = step / 2; m < prep.total; m += step) {
    const p = pointAt(prep, m);
    const q = pointAt(prep, Math.min(prep.total, m + 15));
    L.marker(p, {
      interactive: false, keyboard: false,
      icon: L.divIcon({ className: '', html: `<div class="marker-arrow" style="transform:rotate(${bearing(p, q) - 90}deg)">➤</div>`, iconSize: [20, 20], iconAnchor: [10, 10] }),
    }).addTo(routeLayer);
  }
  const startIcon = L.divIcon({ className: '', html: '<div class="marker marker-start">S</div>', iconSize: [34, 34], iconAnchor: [17, 17] });
  L.marker(line[0], { icon: startIcon, interactive: false, keyboard: false, zIndexOffset: 500 }).addTo(routeLayer);
  if (!route.loop) {
    const endIcon = L.divIcon({ className: '', html: '<div class="marker marker-end">E</div>', iconSize: [30, 30], iconAnchor: [15, 15] });
    L.marker(line[line.length - 1], { icon: endIcon, interactive: false, keyboard: false, zIndexOffset: 400 }).addTo(routeLayer);
  }
  if (pois) {
    let nr = 0;
    for (const { poi } of alongFor(route, reversed)) {
      const numbered = poi.cat !== 'monument';
      if (numbered) nr++;
      poiMarker(poi, { small: SILENT.has(poi.cat), nr: numbered ? nr : null }).addTo(poiLayer);
    }
  }
  if (fit) fitRoute(line);
}

function fitRoute(line) {
  requestAnimationFrame(() => {
    map.invalidateSize();
    if (walk && walk.gotFix) return; // tijdens het lopen blijft de kaart bij de eigen positie
    map.fitBounds(L.latLngBounds(line), { padding: [28, 28], maxZoom: 17 });
  });
}

function drawOverview() {
  overviewLayer.clearLayers();
  for (const route of state.routes) {
    L.polyline(route.line, { color: '#fff', weight: 7, opacity: 0.8, interactive: false }).addTo(overviewLayer);
    L.polyline(route.line, { color: '#1f5c3a', weight: 4, opacity: 0.9, interactive: false }).addTo(overviewLayer);
    // Brede onzichtbare lijn zodat tikken makkelijk raak is
    L.polyline(route.line, { color: '#000', weight: 28, opacity: 0, interactive: true })
      .on('click', () => go(`#/route/${route.id}`)).addTo(overviewLayer);
  }
}

// Kaart-tab: punten pas tonen als je ver genoeg hebt ingezoomd, anders wordt het een brij.
const MAP_POI_ZOOM = 15;
function drawMapPois() {
  poiLayer.clearLayers();
  const zoom = map.getZoom();
  // De kaart kan nog bewegen nadat je de kaart-tab al verlaten hebt: dan is de hint er niet meer
  const hint = $('#map-hint');
  if (!hint || document.body.dataset.view !== 'kaart') return;
  hint.hidden = zoom >= MAP_POI_ZOOM;
  if (zoom < MAP_POI_ZOOM) return;
  const bounds = map.getBounds().pad(0.1);
  for (const poi of state.pois) {
    if (poi.cat === 'monument' && zoom < 17) continue;
    if (bounds.contains([poi.lat, poi.lng])) poiMarker(poi, { small: SILENT.has(poi.cat) }).addTo(poiLayer);
  }
}

function showMe(pos, accuracy) {
  if (!meMarker) {
    meMarker = L.marker(pos, {
      icon: L.divIcon({ className: '', html: '<div class="marker marker-me"></div>', iconSize: [26, 26], iconAnchor: [13, 13] }),
      interactive: false, keyboard: false, zIndexOffset: 1000,
    }).addTo(map);
    meCircle = L.circle(pos, { radius: accuracy || 0, color: '#1a73e8', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(map);
  } else {
    meMarker.setLatLng(pos);
    meCircle.setLatLng(pos).setRadius(Math.min(accuracy || 0, 200));
  }
}

// ---------- Locatie ----------

// Een meting zonder bruikbare coördinaten wordt overgeslagen: de kaart loopt stuk op NaN
function readPosition(p) {
  const c = p && p.coords;
  if (!c || !Number.isFinite(c.latitude) || !Number.isFinite(c.longitude) || Math.abs(c.latitude) > 90 || Math.abs(c.longitude) > 180) return null;
  return [c.latitude, c.longitude];
}

function startWatching(onError) {
  if (watchId !== null || !navigator.geolocation) {
    if (!navigator.geolocation) onError?.({ code: 0 });
    return;
  }
  watchId = navigator.geolocation.watchPosition(
    (p) => { const pos = readPosition(p); if (pos) onPosition(pos, p.coords.accuracy); },
    (err) => onError?.(err),
    { enableHighAccuracy: true, maximumAge: 2000, timeout: 30000 },
  );
}

function stopWatching() {
  if (watchId !== null) navigator.geolocation.clearWatch(watchId);
  watchId = null;
}

function onPosition(pos, accuracy) {
  state.me = pos;
  state.meAccuracy = accuracy;
  showMe(pos, accuracy);
  if (state.centerOnFix) {
    state.centerOnFix = false;
    map.setView(pos, 15);
  }
  if (walk) onWalkPosition(pos, accuracy);
}

function locationHelp(err) {
  if (err && err.code === 1) {
    return 'De app mag je locatie niet zien. Open Instellingen. Kies Privacy. Kies Locatievoorzieningen. Zet locatie aan voor Safari of voor deze app.';
  }
  return 'De app vindt je locatie niet. Ga buiten staan. Probeer het opnieuw.';
}

// ---------- Schermen ----------

function go(hash) {
  if (location.hash === hash) render();
  else location.hash = hash;
}

function setView(view, { title = '', back = null } = {}) {
  document.body.dataset.view = view;
  const menu = '<button class="menu-btn" data-action="menu" aria-label="Menu met instellingen"><span aria-hidden="true">☰</span></button>';
  $('#topbar').innerHTML = back
    ? `<button class="back" data-action="back" aria-label="Terug">‹ Terug</button><h1>${esc(title)}</h1>${menu}`
    : `<h1>${esc(title)}</h1>${menu}`;
  state.backTo = back || '#/routes';
  document.querySelectorAll('#tabs a').forEach((a) => a.classList.toggle('active', a.dataset.tab === (BOOK_VIEWS.includes(view) ? 'gelopen' : view)));
  $('#map-buttons').innerHTML = '';
  $('#walk').innerHTML = '';
  if (questLayer) questLayer.clearLayers();
  window.scrollTo(0, 0);
}

// Een kapot adres (bijvoorbeeld een losse %) mag geen fout geven: dan bestaat de route gewoon niet
function safeDecode(text) {
  try { return decodeURIComponent(text); } catch { return ''; }
}

function render() {
  if (!state.loaded) return showLoadError();   // zonder routes valt er niets te tonen, op geen enkel scherm
  const hash = location.hash || '#/routes';
  const [, view, arg] = hash.split('/');
  if (walk && view !== 'wandel') {
    // Tijdens een wandeling blijft de wandelmodus het scherm
    location.hash = '#/wandel';
    return;
  }
  if (view !== 'kaart' && map.hasLayer(overviewLayer)) map.removeLayer(overviewLayer);
  if (view !== 'wandel' && view !== 'kaart') stopWatching();
  switch (view) {
    case 'kaart': return renderMapView();
    case 'bewaard': return renderSaved();
    case 'gelopen': return renderJournal();
    case 'vondsten': return renderFinds();
    case 'zoekkaart': return renderCard();
    case 'natuur': return renderNature(safeDecode(arg || ''));
    case 'soort': return renderSpecies(safeDecode(arg || ''));
    case 'route': return renderRoute(safeDecode(arg || ''));
    case 'maak': return renderMake();
    case 'voorstellen': return renderProposals();
    case 'wandel': return renderWalk();
    default: return renderRoutes();
  }
}

// ---------- Wandeldagboek ----------

// Het dagboek opgeteld; opnieuw berekend zodra er iets bij komt of af gaat
function journal() {
  if (!state.journal) {
    const log = store.walkLog();
    state.journal = { log, sum: summarizeLog(log, state.routes.map((r) => r.id)) };
  }
  return state.journal;
}

const nlKm = (v) => `${String(v).replace('.', ',')} km`;

// De drie schermen van het dagboek, met bovenaan de keuze ertussen
const BOOK_VIEWS = ['gelopen', 'vondsten', 'zoekkaart', 'natuur', 'soort'];
const BOOK_NATURE = ['natuur', 'soort'];
const bookNav = (view) => `<div class="chips book-nav" role="group" aria-label="Dagboek">
  ${[['gelopen', 'Gelopen'], ['vondsten', 'Vondsten'], ['zoekkaart', 'Zoekkaart'], ['natuur', 'Natuurboekje']].map(([v, label]) => `<a class="chip" href="#/${v}" aria-current="${v === view}">${label}</a>`).join('')}</div>`;

function renderJournal() {
  setView('gelopen', { title: 'Dagboek' });
  const { log, sum } = journal();
  if (!log.length) {
    $('#content').innerHTML = `${bookNav('gelopen')}<p class="empty">Nog geen wandelingen.<br>Start een wandeling. De app schrijft de wandeling hier op.</p>
      <a class="btn primary" href="#/routes">Naar de routes</a>`;
    return;
  }
  const pct = sum.routesTotal ? Math.round((sum.routesDone / sum.routesTotal) * 100) : 0;
  const goal = sum.next === null ? '' : `<p class="goal">${sum.reached ? `🎉 ${sum.reached} km gehaald. ` : ''}Nog ${nlKm(sum.toNext)} tot ${sum.next} km.</p>`;
  const rows = log.slice(0, 200).map((e) => `<li class="log-row">
      <div><strong>${esc(e.name)}</strong>
        <small>${esc(formatDay(e.at))} · ${nlKm(e.km)}${e.full ? '' : ' · niet uitgelopen'}${e.questTotal ? ` · speurtocht ${e.questRight} van ${e.questTotal} goed` : ''}</small></div>
      <button class="log-remove" data-action="log-remove" data-at="${e.at}" aria-label="Verwijder ${esc(e.name)} van ${esc(formatDay(e.at))}">✕</button></li>`).join('');
  $('#content').innerHTML = `${bookNav('gelopen')}
    <div class="totals">
      <div class="total-big">${nlKm(sum.km)}</div>
      <div>${sum.walks === 1 ? '1 wandeling' : `${sum.walks} wandelingen`} op ${sum.days === 1 ? '1 dag' : `${sum.days} dagen`}</div>
      <div class="total-split"><span>Dit jaar <strong>${nlKm(sum.kmYear)}</strong></span><span>Deze maand <strong>${nlKm(sum.kmMonth)}</strong></span></div>
      ${goal}
    </div>
    <h3 class="section-title">Routes uit de app</h3>
    <p style="margin:0 0 6px">${sum.routesDone} van ${sum.routesTotal} gelopen</p>
    <div class="bar" role="img" aria-label="${pct} procent van de routes gelopen"><span style="width:${pct}%"></span></div>
    <h3 class="section-title">Wandelingen</h3>
    <ul class="log">${rows}</ul>`;
}

// ---------- Vondsten en zoekkaart ----------

async function loadFinds() {
  if (!state.finds) state.finds = await listFinds();
  return state.finds;
}

const findLabel = (f) => f.note || (KINDS[f.kind] || KINDS.anders)[1];
const findWhere = (f) => `${formatDay(f.at)}${f.place ? ` · bij ${f.place}` : ''}`;
const thumbHtml = (f) => (f.thumb ? `<img src="${esc(f.thumb)}" alt="">` : `<span class="no-thumb" aria-hidden="true">${(KINDS[f.kind] || KINDS.anders)[0]}</span>`);

const MORE = [
  ['Plant of dier herkennen', 'ObsIdentify, van Waarneming.nl', 'https://apps.apple.com/nl/app/id1464543488'],
  ['Schatzoeken met geocaches', 'Geocaching', 'https://apps.apple.com/nl/app/id329541503'],
  ['Speurtochten van anderen', 'Adventure Lab', 'https://apps.apple.com/nl/app/id1412140803'],
];

async function renderFinds() {
  setView('vondsten', { title: 'Dagboek' });
  $('#content').innerHTML = `${bookNav('vondsten')}<p class="empty">Vondsten laden…</p>`;
  const finds = await loadFinds();
  if (document.body.dataset.view !== 'vondsten') return;
  const grid = finds.map((f) => `<button class="find-tile" data-action="find-open" data-id="${esc(f.id)}" aria-label="${esc(findLabel(f))}, ${esc(findWhere(f))}">
      ${thumbHtml(f)}<span class="cap">${esc(findLabel(f))}</span></button>`).join('');
  $('#content').innerHTML = `${bookNav('vondsten')}
    <button class="btn primary" data-action="find-new">📷 Nieuwe vondst</button>
    ${finds.length
    ? `<p style="margin:14px 0 8px">${finds.length === 1 ? '1 vondst' : `${finds.length} vondsten`}</p><div class="find-grid">${grid}</div>`
    : '<p class="empty">Nog geen vondsten.<br>Maak onderweg een foto. De foto komt hier te staan, met de dag en de plek.</p>'}
    <h3 class="section-title">Meer speuren</h3>
    <div class="stack">${MORE.map(([what, app, url]) => `<a class="btn more" href="${url}" target="_blank" rel="noopener">${what}<small>${app} in de App Store</small></a>`).join('')}</div>
    <p class="source">Je vondsten staan alleen op deze telefoon.</p>`;
}

async function renderCard() {
  setView('zoekkaart', { title: 'Dagboek' });
  $('#content').innerHTML = `${bookNav('zoekkaart')}<p class="empty">Zoekkaart laden…</p>`;
  const finds = await loadFinds();
  if (document.body.dataset.view !== 'zoekkaart') return;
  const card = cardProgress(finds);
  const tiles = card.items.map((item) => (item.find
    ? `<button class="card-tile found" data-action="find-open" data-id="${esc(item.find.id)}" aria-label="${esc(item.label)}: gevonden">${thumbHtml(item.find)}<span class="tick" aria-hidden="true">✓</span><span class="cap">${esc(item.label)}</span></button>`
    : `<button class="card-tile" data-action="find-new" data-item="${esc(item.id)}" aria-label="${esc(item.label)}: nog zoeken. Tik om een foto te maken"><span class="big" aria-hidden="true">${item.icon}</span><span class="cap">${esc(item.label)}</span></button>`)).join('');
  $('#content').innerHTML = `${bookNav('zoekkaart')}
    <h2>Zoekkaart ${esc(card.title)}</h2>
    <p class="score">${card.found} van ${card.total} gevonden</p>
    ${card.complete ? '<p class="goal">🎉 De kaart is vol. Volgend seizoen komt er een nieuwe kaart.</p>' : '<p>Zie je er een? Tik op het vakje. Maak een foto.</p>'}
    <div class="card-grid">${tiles}</div>`;
}

// ---------- Natuurboekje ----------

// Zet de foto's van het boekje op het toestel, één voor één, zodat het boekje ook zonder internet werkt.
// De service worker bewaart elke foto die langskomt. Niet bij een spaarzame verbinding.
async function keepPhotos() {
  if (state.keeping || !state.book || !('caches' in window) || !navigator.serviceWorker?.controller) return;
  if (!navigator.onLine || navigator.connection?.saveData) return;
  state.keeping = true;
  try {
    const cache = await caches.open('wwb-soorten-v1');
    for (const sp of state.book.species) {
      if (!sp.photo || await cache.match(sp.photo.src)) continue;
      if (!navigator.onLine) break;
      const res = await fetch(sp.photo.src).catch(() => null);
      if (!res) break;
      await new Promise((r) => setTimeout(r, 150));
    }
  } catch { /* zonder opslag werkt het boekje met internet */ }
  state.keeping = false;
}

const speciesTile = (sp) => `<a class="species-tile" href="#/soort/${sp.id}">
  ${sp.photo ? `<img src="${esc(sp.photo.src)}" alt="" loading="lazy">` : `<span class="no-thumb" aria-hidden="true">${SEEN_GROUPS[sp.group][0]}</span>`}
  <span class="cap">${esc(sp.name)}</span></a>`;

function renderNature(arg) {
  setView('natuur', { title: 'Dagboek' });
  const groups = groupsOf(state.book);
  if (!groups.length) {
    $('#content').innerHTML = `${bookNav('natuur')}<p class="empty">Het natuurboekje is er nu niet.<br>Zet internet aan. Open dit scherm opnieuw.</p>`;
    return;
  }
  const group = groups.includes(arg) ? arg : (groups.includes(state.natureGroup) ? state.natureGroup : groups[0]);
  state.natureGroup = group;
  const page = groupPage(state.book, group);
  $('#content').innerHTML = `${bookNav('natuur')}
    <div class="chips group-chips" role="group" aria-label="Soort natuur">
      ${groups.map((g) => `<a class="chip" href="#/natuur/${g}" aria-current="${g === group}"><span aria-hidden="true">${SEEN_GROUPS[g][0]}</span> ${SEEN_GROUPS[g][1]}</a>`).join('')}</div>
    ${page.now.length ? `<h3 class="section-title">Vaak gezien in ${page.month}</h3><div class="species-grid">${page.now.map(speciesTile).join('')}</div>` : ''}
    ${page.later.length ? `<h3 class="section-title">${page.now.length ? `Meer ${SEEN_GROUPS[group][1].toLowerCase()}` : SEEN_GROUPS[group][1]}</h3><div class="species-grid">${page.later.map(speciesTile).join('')}</div>` : ''}
    <p class="source">Bron: GBIF.org en Observation.org (CC BY-NC), Wikipedia (CC BY-SA), iNaturalist.</p>`;
}

function renderSpecies(id) {
  const sp = state.book ? state.book.species.find((x) => x.id === id) : null;
  if (!sp) return go('#/natuur');
  setView('soort', { title: sp.name, back: `#/natuur/${sp.group}` });
  state.natureGroup = sp.group;
  const paragraphs = sp.text ? sp.text.split(/\n+/).filter(Boolean) : [];
  $('#content').innerHTML = `
    ${sp.photo ? `<figure class="species-photo"><img src="${esc(sp.photo.src)}" alt="${esc(sp.name)}">
      <figcaption><a class="link" href="${esc(sp.photo.page)}" target="_blank" rel="noopener">${esc(photoCredit(sp.photo))}</a></figcaption></figure>` : ''}
    <h2>${esc(sp.name)}</h2>
    <p class="where"><em>${esc(sp.sci)}</em> · ${SEEN_GROUPS[sp.group][1].toLowerCase()}</p>
    ${sp.months.length ? `<p class="done">Vaak gezien in ${esc(monthsText(sp.months))}.</p>` : ''}
    ${paragraphs.map((t) => `<p class="species-text">${esc(t)}</p>`).join('')}
    ${sp.text ? `${readButton(sp.text)}<p><a class="link" href="${esc(sp.textUrl)}" target="_blank" rel="noopener">Tekst: Wikipedia (CC BY-SA)</a></p>` : ''}
    <button class="btn primary" data-action="find-new" data-kind="${FIND_KIND[sp.group]}" data-note="${esc(sp.name)}" style="margin-top:14px">📷 Ik zie deze. Maak een foto</button>`;
}

// Foto van de camera verkleinen tot een bewaarbaar formaat, met een klein plaatje voor de lijsten
async function shrinkPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = () => reject(new Error('geen foto')); img.src = url; });
    const draw = (max) => {
      const size = fitSize(img.naturalWidth, img.naturalHeight, max);
      if (!size) throw new Error('geen foto');
      const canvas = document.createElement('canvas');
      canvas.width = size.width; canvas.height = size.height;
      canvas.getContext('2d').drawImage(img, 0, 0, size.width, size.height);
      return canvas;
    };
    const blob = await new Promise((resolve) => draw(PHOTO_MAX_PX).toBlob(resolve, 'image/jpeg', 0.82));
    if (!blob) throw new Error('geen foto');
    return { blob, thumb: draw(THUMB_PX).toDataURL('image/jpeg', 0.6) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Na het maken van de foto: wat is het, en wil ze er iets bij schrijven
function showDraft() {
  const d = state.draft;
  if (!d) return;
  const item = d.item ? cardProgress([]).items.find((x) => x.id === d.item) : null;
  showModal(`<h2>Nieuwe vondst</h2>
    <img class="draft-photo" src="${esc(d.thumb)}" alt="De foto die je net maakte">
    ${item ? `<p class="goal">Voor de zoekkaart: ${esc(item.label.toLowerCase())}</p>` : ''}
    <div class="chips kind-chips" role="group" aria-label="Wat is het?">
      ${Object.entries(KINDS).map(([key, [icon, label]]) => `<button class="chip" data-action="find-kind" data-kind="${key}" aria-pressed="${d.kind === key}">${icon} ${label}</button>`).join('')}</div>
    <label class="field"><span>Wil je er iets bij schrijven? Hoeft niet.</span><input id="find-note" type="text" maxlength="200" autocomplete="off" value="${esc(d.note)}"></label>
    <button class="btn primary" data-action="find-save">Bewaar</button>
    <button class="btn plain" data-action="find-discard" style="margin-top:10px">Niet bewaren</button>`);
}

async function onCameraFile(file) {
  if (!file) return;
  let small;
  try {
    small = await shrinkPhoto(file);
  } catch {
    showModal(`<h2>Dat lukte niet</h2><p>De app kan de foto niet lezen. Maak de foto opnieuw.</p><button class="btn primary" data-action="close-modal">Sluiten</button>`);
    return;
  }
  // Tijdens een wandeling is de plek bekend. Daarbuiten één keer vragen, en hooguit zes seconden wachten:
  // een oude plek van uren geleden is erger dan geen plek.
  let pos = walk ? state.me : null;
  if (!walk) {
    try { pos = await Promise.race([currentPosition(), new Promise((_, no) => setTimeout(() => no(new Error('te laat')), 6000))]); } catch { pos = null; }
  }
  state.draft = {
    ...small, kind: state.pendingKind || 'anders', note: state.pendingNote || '', item: state.pendingItem || null,
    lat: pos ? pos[0] : null, lng: pos ? pos[1] : null, route: walk ? walk.route.saveName || walk.route.name : '',
  };
  state.pendingItem = null; state.pendingKind = null; state.pendingNote = '';
  showDraft();
}

async function openFind(id) {
  const finds = await loadFinds();
  const f = finds.find((x) => x.id === id);
  if (!f) return;
  const blob = await getPhoto(id);
  if (state.photoUrl) URL.revokeObjectURL(state.photoUrl);
  state.photoUrl = blob ? URL.createObjectURL(blob) : null;
  const canShare = Boolean(blob && navigator.canShare && navigator.share);
  showModal(`<h2>${esc(findLabel(f))}</h2>
    ${state.photoUrl ? `<img class="find-photo" src="${state.photoUrl}" alt="${esc(findLabel(f))}">` : (f.thumb ? `<img class="find-photo" src="${esc(f.thumb)}" alt="">` : '')}
    <p>${(KINDS[f.kind] || KINDS.anders)[0]} ${esc((KINDS[f.kind] || KINDS.anders)[1])} · ${esc(findWhere(f))}${f.route ? `<br><small>Tijdens ${esc(f.route)}</small>` : ''}</p>
    ${canShare ? `<button class="btn" data-action="find-share" data-id="${esc(f.id)}">Deel deze foto</button>` : ''}
    <button class="btn primary" data-action="close-modal" style="margin-top:10px">Sluiten</button>
    <button class="btn danger" data-action="find-remove" data-id="${esc(f.id)}" style="margin-top:10px">Verwijder deze vondst</button>`);
}

function refreshBook() {
  const view = document.body.dataset.view;
  if (view === 'vondsten') renderFinds();
  if (view === 'zoekkaart') renderCard();
}

// Schrijft de wandeling die nu eindigt in het dagboek. Eén keer per wandeling.
function logWalk() {
  if (!walk || walk.logged) return;
  const entry = entryFor({ route: walk.route, walkedM: walk.state.walkedM, finished: walk.finished, quest: walk.quest ? questScore(walk.quest) : null });
  if (!entry) return;
  walk.logged = true;
  store.addWalk(entry);
  state.journal = null;
}

function card(route, extra = '') {
  const where = `${route.place ? `Start bij ${esc(route.place)}` : ''}${journal().sum.doneIds.has(route.id) ? '<span class="done"> · ✓ gelopen</span>' : ''}`;
  return `<a class="card" href="#/route/${encodeURIComponent(route.id)}">
    <h3>${esc(route.name)}</h3>
    <div class="facts">${facts(route)}</div>
    <div class="where">${where}${extra}</div>
    <div class="icons">${iconCounts(route)}</div>
  </a>`;
}

function renderRoutes() {
  setView('routes', { title: 'Wandelen in West Betuwe' });
  const from = origin();
  const [min, max] = LENGTHS[state.length] || [0, 999];
  const list = state.routes
    .filter((r) => r.km >= min && r.km < max)
    .map((r) => ({ r, d: haversine(from, r.start) }))
    .sort((a, b) => a.d - b.d);
  const options = ['Bij mij', ...state.places.map((p) => p.name)]
    .map((n) => `<option${n === state.place ? ' selected' : ''}>${esc(n)}</option>`).join('');
  const chip = (key, label, sub) => `<button class="chip" data-action="length" data-length="${key}" aria-pressed="${state.length === key}">${label}<small>${sub}</small></button>`;
  const active = store.activeWalk();
  const resume = active ? `<div class="notice"><strong>Je was onderweg met ${esc(active.route.name)}.</strong>
      <button class="btn primary" data-action="resume">Verder wandelen</button>
      <button class="btn plain" data-action="discard-walk">Wandeling stoppen</button></div>` : '';
  const install = IS_IOS && !IS_STANDALONE && !store.prefs.get('installHidden', false)
    ? `<div class="notice"><strong>Zet de app op je beginscherm.</strong> Dan werkt hij ook zonder internet.
       <div class="btn-row"><button class="btn" data-action="install-help">Hoe?</button>
       <button class="btn plain" data-action="install-hide">Niet nu</button></div></div>` : '';
  const whereLabel = state.place !== 'Bij mij' ? `van ${esc(state.place)}` : state.me ? 'bij jou vandaan' : 'van Geldermalsen';
  $('#content').innerHTML = `
    ${resume}${install}
    <label class="field"><span>Routes in de buurt van</span><select id="place">${options}</select></label>
    <div class="chips" role="group" aria-label="Lengte">
      ${chip('kort', 'Kort', 'tot 5 km')}${chip('middel', 'Middel', '5 tot 10 km')}${chip('lang', 'Lang', 'vanaf 10 km')}
    </div>
    <p class="count">${list.length} routes, dichtstbijzijnde eerst</p>
    ${list.map(({ r, d }) => card(r, ` · ${formatKm(d)} ${whereLabel}`)).join('') || '<p class="empty">Geen routes met deze lengte.</p>'}
    <button class="btn" data-action="make">Maak zelf een rondje</button>
    <p class="source">Routes: ${esc(state.attribution)}</p>`;
}

function renderSaved() {
  setView('bewaard', { title: 'Bewaard' });
  const ids = store.savedIds();
  const library = ids.map((id) => state.routes.find((r) => r.id === id)).filter(Boolean);
  const own = store.ownRoutes();
  const row = (r) => `${card(r)}<button class="btn danger" data-action="remove" data-id="${esc(r.id)}" style="margin:-4px 0 18px">Verwijder ${esc(r.name)}</button>`;
  $('#content').innerHTML = library.length + own.length
    ? `${library.map(row).join('')}${own.map(row).join('')}`
    : `<p class="empty">Nog niets bewaard.<br>Open een route en tik op “Bewaar”.</p>
       <a class="btn primary" href="#/routes">Naar de routes</a>`;
}

function renderMapView() {
  setView('kaart', { title: 'Kaart' });
  routeLayer.clearLayers();
  poiLayer.clearLayers();
  drawOverview();
  overviewLayer.addTo(map);
  $('#map-buttons').innerHTML = `
    <button data-action="locate">Waar ben ik</button>
    <button data-action="toggle-base">${map.hasLayer(baseLucht) ? 'Kaart' : 'Luchtfoto'}</button>
    <div id="map-hint" class="map-hint">Tik op een groene lijn voor de route. Zoom in voor bankjes en horeca.</div>`;
  requestAnimationFrame(() => {
    map.invalidateSize();
    if (!state.mapSeen) {
      state.mapSeen = true;
      const o = origin();
      map.setView(o, 13);
    }
    drawMapPois();
  });
}

function renderRoute(id) {
  const route = findRoute(id);
  if (!route) return go('#/routes');
  const back = id.startsWith('voorstel') ? '#/voorstellen' : (state.lastList || '#/routes');
  setView('route', { title: route.name, back });
  state.currentRoute = route;
  const reversed = state.reversed && state.reversedFor === id;
  drawRoute(route, { reversed });
  const prep = prepFor(route, reversed);
  const along = alongFor(route, reversed);
  let nr = 0;
  const rows = along.filter((x) => x.poi.cat !== 'monument').map(({ poi, along: m }) => {
    nr++;
    const [icon, label] = POI[poi.cat];
    const sub = poi.name && poi.name !== label ? `<small>${label}</small>` : '';
    return `<li><button class="poi-row" data-action="poi" data-id="${esc(poi.id)}" data-nr="${nr}">
      <span class="poi-nr">${nr}</span><span class="poi-icon" aria-hidden="true">${icon}</span>
      <span class="name">${esc(poi.name || label)}${sub}</span><span class="at">${formatKm(m)}</span></button></li>`;
  }).join('');
  const monuments = along.filter((x) => x.poi.cat === 'monument').length;
  const ferries = along.filter((x) => x.poi.cat === 'veer').map((x) => x.poi);
  const start = prep.line[0];
  const saved = route.kind ? store.ownRoutes().some((r) => r.id === route.id) : store.isSaved(route.id);
  const isProposal = id.startsWith('voorstel');
  const mapsUrl = IS_IOS
    ? `https://maps.apple.com/?daddr=${prep.line[0][0]},${prep.line[0][1]}`
    : `https://www.google.com/maps/dir/?api=1&destination=${prep.line[0][0]},${prep.line[0][1]}`;
  $('#content').innerHTML = `
    <h2>${esc(route.name)}</h2>
    <p class="facts-big">${facts(route)}</p>
    <p class="where">${route.place ? `Start bij ${esc(route.place)}` : ''}${route.operator ? ` · ${esc(route.operator)}` : ''}</p>
    ${walkedLine(route)}
    <div id="weather" class="weather" hidden></div>
    ${ferries.map((f) => `<div class="notice ferry"><strong>⛴️ Op deze route ligt een pont${f.name && f.name !== 'Voetveer' ? `: ${esc(f.name)}` : ''}.</strong>
      ${f.hours ? `<p>Vaart: ${esc(hoursText(f.hours))}</p>` : ''}</div>`).join('')}
    <div class="stack" style="margin-top:14px">
      <button class="btn primary" data-action="start-walk">Start wandeling</button>
      ${questFor(route, reversed) ? `<button class="btn quest" data-action="start-quest">🔎 Start speurtocht<small>${questFor(route, reversed).stops.length} vragen onderweg</small></button>` : ''}
      <a class="btn" href="${mapsUrl}" target="_blank" rel="noopener">Breng mij naar de start</a>
      <a class="btn plain" href="${transitUrl(start[0], start[1])}" target="_blank" rel="noopener">🚆 Met de bus of trein naar de start</a>
      ${route.loop ? `<button class="btn plain" data-action="reverse">Andere kant op lopen</button>` : ''}
      ${isProposal || !saved
        ? `<button class="btn plain" data-action="save">♡ Bewaar</button>`
        : `<button class="btn plain" data-action="unsave">♥ Bewaard. Tik om te verwijderen</button>`}
    </div>
    <div id="seen" class="seen" hidden></div>
    <h3 class="section-title">Onderweg</h3>
    ${rows ? `<ul class="poi-list">${rows}</ul>` : '<p class="empty">Geen punten bekend langs deze route.</p>'}
    ${monuments ? `<p class="where" style="margin-top:10px">🏛️ Langs de route: ${monuments} rijksmonument${monuments > 1 ? 'en' : ''}. Zie de kleine punten op de kaart.</p>` : ''}
    <p class="source">Bron: ${esc(state.attribution)}, RCE, Bomenstichting.</p>`;
  showWeather(route);
  showSeen();
}

// Wat er deze maand vaak gemeld is in de streek: een regel op het routescherm, met de hele lijst achter een tik
function showSeen() {
  const box = document.getElementById('seen');
  const now = seenFor(state.seen);
  if (!box || !now) return;
  box.innerHTML = `<a class="seen-row" href="#/natuur"><strong>Vaak gezien in ${now.month}</strong><span>${esc(now.teaser)}</span><small>Open het natuurboekje</small></a>`;
  box.hidden = false;
}

function walkedLine(route) {
  const { times, last } = timesWalked(journal().log, route.id);
  if (!times) return '';
  return `<p class="done">✓ ${times === 1 ? 'Eén keer gelopen' : `${times} keer gelopen`}, laatst ${esc(formatDay(last))}.</p>`;
}

// ---------- Weer ----------

const WEATHER_FRESH_MS = 30 * 60e3;

// Haalt het weer bij de start op en zet het in beeld als ze nog op dezelfde route kijkt.
// Lukt het niet (geen internet, server zegt nee), dan staat er gewoon geen weerblok.
async function showWeather(route) {
  const [lat, lng] = route.start || route.line[0];
  const key = `${lat.toFixed(2)},${lng.toFixed(2)}`;
  let hit = state.weather.get(key);
  if (!hit || Date.now() - hit.at > WEATHER_FRESH_MS) {
    if (!navigator.onLine) return;
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 8000);
      const res = await fetch(weatherUrl(lat, lng), { signal: ctrl.signal });
      clearTimeout(timer);
      if (!res.ok) return;
      const data = parseWeather(await res.json());
      if (!data) return;
      hit = { at: Date.now(), data };
      state.weather.set(key, hit);
    } catch { return; }
  }
  const box = document.getElementById('weather');
  if (!box || state.currentRoute !== route || document.body.dataset.view !== 'route') return;
  const { hours, summary } = hit.data;
  box.innerHTML = `<strong>Weer bij de start</strong><p>${esc(summary)}</p>
    <div class="hours">${hours.map((h) => `<div><span class="h">${h.hour} uur</span><span class="i" role="img" aria-label="${esc(h.word)}">${h.icon}</span><span class="t">${h.temp}°</span>
      <span class="r">${h.rain > 0 ? `${String(h.rain).replace('.', ',')} mm` : 'droog'}</span></div>`).join('')}</div>
    <small>Bron: Open-Meteo (CC BY 4.0)</small>`;
  box.hidden = false;
}

// ---------- Menu, instellingen en feedback ----------

function applyTextSize() {
  document.documentElement.style.fontSize = `${TEXT_SIZES[textSize(store.prefs.get('text', 'normaal'))][1]}%`;
}

const onOff = (on) => `<span class="state">${on ? 'Aan' : 'Uit'}</span>`;

function showMenu() {
  const size = textSize(store.prefs.get('text', 'normaal'));
  showModal(`<h2>Menu</h2>
    <h3 class="menu-title">Tekstgrootte</h3>
    <div class="chips" role="group" aria-label="Tekstgrootte">
      ${Object.entries(TEXT_SIZES).map(([key, [label]]) => `<button class="chip" data-action="set-text" data-size="${key}" aria-pressed="${size === key}">${label}</button>`).join('')}</div>
    <h3 class="menu-title">Onderweg</h3>
    <div class="stack">
      <button class="btn switch" data-action="set-sound" aria-pressed="${soundOn()}">Piepje bij een melding${onOff(soundOn())}</button>
      ${canSpeak() ? `<button class="btn switch" data-action="set-speech" aria-pressed="${speechOn()}">Gesproken meldingen${onOff(speechOn())}</button>` : ''}
    </div>
    <h3 class="menu-title">Hulp</h3>
    <div class="stack">
      <button class="btn" data-action="help">Zo werkt de app</button>
      ${IS_IOS && !IS_STANDALONE ? '<button class="btn" data-action="install-help">Op het beginscherm zetten</button>' : ''}
      <button class="btn" data-action="feedback">💬 Vertel wat je ervan vindt</button>
      <button class="btn" data-action="about">Over deze app</button>
    </div>
    <button class="btn primary" data-action="close-modal" style="margin-top:16px">Sluiten</button>`);
}

function showHelp() {
  showModal(`<h2>Zo werkt de app</h2>
    <dl class="help">
      <dt>🥾 Routes</dt><dd>Kies een plaats en een lengte. Tik op een route en dan op <strong>Start wandeling</strong>. Tik op <strong>Maak een rondje</strong> voor een nieuwe route.</dd>
      <dt>🚶 Onderweg</dt><dd>De blauwe stip ben jij. De app piept bij een punt. De app waarschuwt als je van de route af bent. Tik op 📷 voor een foto.</dd>
      <dt>🔎 Speurtocht</dt><dd>Sommige routes hebben vragen onderweg. Aan het eind zie je je score.</dd>
      <dt>🗺️ Kaart</dt><dd>Alle routes op één kaart. Zoom in voor bankjes, cafés en bomen.</dd>
      <dt>♥ Bewaard</dt><dd>Je bewaarde routes en je eigen rondjes.</dd>
      <dt>📔 Dagboek</dt><dd>Je wandelingen, je vondsten, de zoekkaart en het natuurboekje.</dd>
    </dl>
    <button class="btn primary" data-action="menu">Terug naar het menu</button>`);
}

function showAbout() {
  showModal(`<h2>Over deze app</h2>
    <p>Wandelen in West Betuwe, versie ${APP_VERSION}.</p>
    <p>Je wandelingen, je routes en je foto's staan alleen op deze telefoon.</p>
    <p class="source" style="margin-top:8px">Routes en punten: ${esc(state.attribution)}. Rijksmonumenten: RCE (CC BY 4.0). Teksten: Wikipedia (CC BY-SA 4.0). Monumentale bomen: Bomenstichting (CC BY 4.0).
      Kaart en luchtfoto: Kadaster, Beeldmateriaal Nederland (CC BY 4.0). Weer: Open-Meteo (CC BY 4.0). Vaak gezien: GBIF.org en Observation.org (CC BY-NC 4.0). Foto's in het natuurboekje: iNaturalist, per foto de maker en de licentie.</p>
    <button class="btn primary" data-action="menu">Terug naar het menu</button>`);
}

function showFeedback(note = '') {
  showModal(`<h2>Vertel wat je ervan vindt</h2>
    <p>Schrijf hier je bericht. Tik op Verstuur. Kies daarna de ontvanger.</p>
    <label class="field"><span>Je bericht</span><textarea id="feedback-text" rows="5" maxlength="${MAX_FEEDBACK}"></textarea></label>
    ${note ? `<p class="goal" role="status">${esc(note)}</p>` : ''}
    <button class="btn primary" data-action="feedback-send">Verstuur</button>
    <button class="btn plain" data-action="menu" style="margin-top:10px">Terug naar het menu</button>`);
}

// ---------- Voorlezen ----------

const speechOn = () => canSpeak() && store.prefs.get('speech', true) !== false;
const readButton = (text) => (canSpeak() ? `<button class="btn plain read" data-action="read" data-say="${esc(text)}">🔊 Lees voor</button>` : '');

const FACT_SOURCE = {
  wikipedia: 'Bron: Wikipedia (CC BY-SA)', rce: 'Bron: Rijksmonumentenregister',
  bomen: 'Bron: Bomenstichting, Landelijk Register van Monumentale Bomen (CC BY 4.0)',
  landschap: 'Bron: Landschapsatlas, Rijksdienst voor het Cultureel Erfgoed',
};
// De bron onder een feitje: een link als er een adres is, anders alleen de naam van de bron
function factSource(poi) {
  const by = FACT_SOURCE[poi.factBy] || FACT_SOURCE.rce;
  return safeUrl(poi.factUrl) ? `<a class="link" href="${esc(poi.factUrl)}" target="_blank" rel="noopener">${by}</a>` : `<small class="by">${by}</small>`;
}

function poiBody(poi) {
  const [, label] = POI[poi.cat];
  const parts = [];
  if (typeof poi.fact === 'string' && poi.fact) {
    parts.push(`<div class="fact"><strong>Wist je dit?</strong><p>${esc(poi.fact)}</p>${readButton(poi.fact)}${factSource(poi)}</div>`);
  } else if (poi.text) parts.push(`<p>${esc(poi.text)}</p>`);
  if (poi.hours) parts.push(`<p><strong>${poi.cat === 'veer' ? 'Vaart' : 'Open'}:</strong> ${esc(hoursText(poi.hours))}</p>`);
  if (safeUrl(poi.textSource)) parts.push(`<p><a class="link" href="${esc(poi.textSource)}" target="_blank" rel="noopener">Tekst: Wikipedia (CC BY-SA)</a></p>`);
  if (safeUrl(poi.url) && poi.url !== poi.factUrl) parts.push(`<p><a class="link" href="${esc(poi.url)}" target="_blank" rel="noopener">${poi.cat === 'monument' ? 'Bekijk in het monumentenregister' : 'Website'}</a></p>`);
  if (safeUrl(poi.monument) && poi.monument !== poi.factUrl) parts.push(`<p><a class="link" href="${esc(poi.monument)}" target="_blank" rel="noopener">Rijksmonument: bekijk in het register</a></p>`);
  return { label, html: parts.join('') };
}

function showPoi(poi, nr = null) {
  const [icon] = POI[poi.cat];
  const { label, html } = poiBody(poi);
  if (document.body.dataset.view === 'route' || document.body.dataset.view === 'kaart') {
    map.setView([poi.lat, poi.lng], Math.max(map.getZoom(), 16));
  }
  showModal(`
    <div class="poi-card-head" style="display:flex;gap:12px;align-items:center;margin-bottom:10px">
      <span class="poi-icon" aria-hidden="true">${icon}</span>
      <div><h2 style="margin:0">${nr ? `${nr}. ` : ''}${esc(poi.name || label)}</h2><span class="label">${label}</span></div>
    </div>
    ${html}
    <button class="btn primary" data-action="close-modal">Sluiten</button>`);
}

function showModal(html) {
  const modal = $('#modal');
  modal.innerHTML = `<div class="box" role="dialog" aria-modal="true">${html}</div>`;
  modal.hidden = false;
}

function closeModal() {
  stopSpeaking();
  $('#modal').hidden = true;
  $('#modal').innerHTML = '';
}

// ---------- Zelf een rondje maken ----------

// Waar een rondje langs mag gaan: de keuze op het scherm, en de soorten punten die erbij horen
const ALONG = {
  eten: ['☕', 'Eten en drinken', ['eten', 'boerderijwinkel']],
  zien: ['🏰', 'Iets te zien', ['molen', 'kasteel', 'fort', 'kerk']],
  rust: ['🪑', 'Bankjes', ['bank', 'picknick']],
  natuur: ['🌳', 'Natuur', ['uitzicht', 'vogelhut', 'boom', 'boomgaard']],
};
const MAKE_MIN_KM = 1, MAKE_MAX_KM = 25;

function makeKm() {
  const v = Math.round(Number(store.prefs.get('makeKm', 5)));
  return Number.isFinite(v) ? Math.min(MAKE_MAX_KM, Math.max(MAKE_MIN_KM, v)) : 5;
}

function makeAlong() {
  const v = store.prefs.get('makeAlong', []);
  return Array.isArray(v) ? v.filter((k) => Object.hasOwn(ALONG, k)) : [];
}

function renderMake() {
  setView('maak', { title: 'Maak zelf een rondje', back: '#/routes' });
  const from = store.prefs.get('makeFrom', 'Vanaf hier');
  const target = makeKm();
  const along = makeAlong();
  const unpaved = store.prefs.get('makeUnpaved', false) === true;
  const options = ['Vanaf hier', ...state.places.map((p) => p.name)]
    .map((n) => `<option${n === from ? ' selected' : ''}>${esc(n)}</option>`).join('');
  const chip = (v) => `<button class="chip" data-action="make-km" data-km="${v}" aria-pressed="${target === v}">${v} km</button>`;
  const alongChip = ([key, [icon, label]]) => `<button class="chip wide" data-action="make-along" data-key="${key}" aria-pressed="${along.includes(key)}">${icon} ${label}</button>`;
  $('#content').innerHTML = `
    <label class="field"><span>Vanaf waar?</span><select id="make-from">${options}</select></label>
    <div class="field"><span>Hoe ver?</span>
      <div class="stepper">
        <button class="step" data-action="make-step" data-d="-1" aria-label="Eén kilometer korter"${target <= MAKE_MIN_KM ? ' disabled' : ''}>−</button>
        <div class="step-value" aria-live="polite"><strong>${target} km</strong><small>c. ${formatDuration(minutesFor(target * 1000))}</small></div>
        <button class="step" data-action="make-step" data-d="1" aria-label="Eén kilometer verder"${target >= MAKE_MAX_KM ? ' disabled' : ''}>+</button>
      </div>
      <div class="chips" role="group" aria-label="Afstand">${[3, 5, 8, 10, 15].map(chip).join('')}</div></div>
    <div class="field"><span>Waarlangs? Kies wat je wilt, of niets.</span>
      <div class="chips" role="group" aria-label="Waarlangs">${Object.entries(ALONG).map(alongChip).join('')}
      <button class="chip wide" data-action="make-unpaved" aria-pressed="${unpaved}">🌾 Liefst onverhard</button></div></div>
    <button class="btn primary" data-action="make-go"${state.making ? ' disabled' : ''}>Maak rondjes</button>
    <p id="make-status" class="count" style="margin-top:14px" aria-live="polite">${state.making ? '<div class="spinner"></div>Rondjes zoeken…' : ''}</p>`;
}

// Het padennetwerk is 2,4 MB: pas ophalen als iemand een rondje wil maken, en dan bewaren
let networkPromise = null;
function loadNetwork() {
  if (!networkPromise) {
    networkPromise = fetch('data/network.json')
      .then((r) => { if (!r.ok) throw new Error('netwerk'); return r.json(); })
      .then(decodeNetwork)
      .catch(() => { networkPromise = null; throw new Error('netwerk'); });
  }
  return networkPromise;
}

// Zoekt rondjes vanaf `start`. Eerst op het eigen netwerk; ligt de start daarbuiten, dan via de rekenserver.
async function findLoops(start, onStatus) {
  const targetM = makeKm() * 1000;
  const library = state.routes.map((r) => prepFor(r));
  const prefer = makeAlong().flatMap((k) => ALONG[k][2]);
  let net = null;
  try { net = await loadNetwork(); } catch { /* dan de rekenserver */ }
  if (net) {
    try {
      return await generateLocalLoops(net, start, targetM, state.pois, library,
        { prefer, unpaved: store.prefs.get('makeUnpaved', false) === true, seed: state.makeSeed || 0 });
    } catch (err) {
      if (!err || err.message !== 'buiten') throw err;
    }
  }
  if (!navigator.onLine) throw new Error(net ? 'buiten' : 'netwerk');
  onStatus('<div class="spinner"></div>Deze plek ligt buiten West Betuwe. De app zoekt via internet. Dit duurt een halve minuut.');
  return generateLoops(start, targetM, state.pois, library, (done, total) => {
    onStatus(`<div class="spinner"></div>Rondjes zoeken: ${done} van ${total} richtingen bekeken.`);
  });
}

function setProposals(picked, fromName) {
  const where = fromName === 'Vanaf hier' ? 'vanaf hier' : `vanaf ${fromName}`;
  const prefer = new Set(makeAlong().flatMap((k) => ALONG[k][2]));
  state.proposals = picked.map((c, i) => ({
    id: `voorstel-${i + 1}`,
    name: `Voorstel ${i + 1}`,
    saveName: `Rondje ${String(Math.round(c.meters / 100) / 10).replace('.', ',')} km ${where}`,
    km: Math.round(c.meters / 100) / 10,
    minutes: Math.round(minutesFor(c.meters) / 5) * 5,
    loop: true, start: c.line[0], place: fromName === 'Vanaf hier' ? '' : fromName,
    line: c.line, kind: 'voorstel', poiCount: c.poiCount, repeat: c.repeat,
    unpaved: Number.isFinite(c.unpaved) ? c.unpaved : null,
    preferCount: prefer.size && Number.isFinite(c.preferCount) ? c.preferCount : null,
  }));
  for (const key of [...state.preps.keys()]) if (key.startsWith('voorstel')) { state.preps.delete(key); state.along.delete(key); state.quests.delete(key); }
  state.selectedProposal = 0;
}

function makeErrorText(err) {
  if (err && err.geo) return locationHelp(err.geo);
  const code = err && err.message;
  if (code === 'geen-rondje') return 'De app vindt hier geen rondje van deze lengte. Kies een andere afstand of een andere plek.';
  if (code === 'netwerk') return 'De app kan de paden niet laden. Zet internet aan. Probeer het opnieuw.';
  if (code === 'buiten') return 'Deze plek ligt buiten West Betuwe. Zet internet aan voor een rondje op deze plek.';
  if (code === 'traag') return 'Rondjes maken lukt nu niet. Probeer het over een paar minuten opnieuw. Of kies een vaste route.';
  return 'Rondjes maken lukt nu niet. Probeer het over een paar minuten opnieuw. De vaste routes werken wel.';
}

async function makeLoops() {
  const fromName = $('#make-from').value;
  store.prefs.set('makeFrom', fromName);
  // Het scherm kan tijdens het zoeken opnieuw getekend worden (tik op een afstand): zoek de elementen steeds op
  const setStatus = (html) => { const el = $('#make-status'); if (el) el.innerHTML = html; };
  const setBusy = (busy) => { state.making = busy; const el = document.querySelector('[data-action="make-go"]'); if (el) el.disabled = busy; };
  if (state.making) return;
  setBusy(true);
  try {
    let start;
    if (fromName === 'Vanaf hier') {
      setStatus('<div class="spinner"></div>Je locatie zoeken…');
      start = await currentPosition();
    } else {
      const p = state.places.find((x) => x.name === fromName);
      if (!p) throw new Error('geen-rondje');
      start = [p.lat, p.lng];
    }
    setStatus('<div class="spinner"></div>Rondjes zoeken…');
    state.makeSeed = 0;
    const picked = await findLoops(start, setStatus);
    state.lastMake = { start, fromName };
    setProposals(picked, fromName);
    setBusy(false);
    if (document.body.dataset.view === 'maak') go('#/voorstellen');
  } catch (err) {
    setBusy(false);
    if (document.body.dataset.view !== 'maak') return;
    setStatus(`<div class="notice warn">${makeErrorText(err)}</div>`);
  }
}

// "Andere rondjes": dezelfde wensen, een andere ronde
async function makeMore() {
  if (state.making || !state.lastMake) return go('#/maak');
  state.making = true;
  const btn = document.querySelector('[data-action="make-more"]');
  if (btn) { btn.disabled = true; btn.textContent = 'Zoeken…'; }
  state.makeSeed = (state.makeSeed || 0) + 1;
  try {
    const picked = await findLoops(state.lastMake.start, () => {});
    setProposals(picked, state.lastMake.fromName);
  } catch { /* de vorige voorstellen blijven staan */ }
  state.making = false;
  if (document.body.dataset.view === 'voorstellen') renderProposals();
}

function currentPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject({ geo: { code: 0 } });
    navigator.geolocation.getCurrentPosition(
      (p) => { const pos = readPosition(p); if (!pos) return reject({ geo: { code: 2 } }); state.me = pos; resolve(pos); },
      (err) => reject({ geo: err }),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 30000 },
    );
  });
}

const PROPOSAL_COLORS = ['#c2185b', '#1565c0', '#e65100'];

function renderProposals() {
  if (!state.proposals.length) return go('#/maak');
  setView('voorstellen', { title: 'Kies een rondje', back: '#/maak' });
  routeLayer.clearLayers();
  poiLayer.clearLayers();
  const all = [];
  state.proposals.forEach((p, i) => {
    const selected = i === state.selectedProposal;
    L.polyline(p.line, { color: '#fff', weight: selected ? 11 : 8, opacity: 0.9, interactive: false }).addTo(routeLayer);
    const line = L.polyline(p.line, { color: PROPOSAL_COLORS[i], weight: selected ? 7 : 4, opacity: selected ? 1 : 0.75 }).addTo(routeLayer);
    line.on('click', () => { state.selectedProposal = i; renderProposals(); });
    if (selected) line.bringToFront();
    all.push(...p.line);
  });
  L.marker(state.proposals[0].line[0], {
    icon: L.divIcon({ className: '', html: '<div class="marker marker-start">S</div>', iconSize: [34, 34], iconAnchor: [17, 17] }), interactive: false, keyboard: false,
  }).addTo(routeLayer);
  fitRoute(all);
  $('#content').innerHTML = state.proposals.map((p, i) => `
    <button class="card${i === state.selectedProposal ? ' selected' : ''}" data-action="pick-proposal" data-i="${i}" style="border-left:10px solid ${PROPOSAL_COLORS[i]}">
      <h3>${esc(p.name)}</h3>
      <div class="facts">${km(p.km)} · ${formatDuration(p.minutes)}</div>
      <div class="where">${[
        `${p.poiCount} punt${p.poiCount === 1 ? '' : 'en'} onderweg`,
        p.preferCount !== null && p.preferCount !== undefined ? `${p.preferCount} uit je keuze` : '',
        p.unpaved >= 0.15 ? `${Math.round(p.unpaved * 100)}% onverhard` : '',
        p.repeat > 0.15 ? `${Math.round(p.repeat * 100)}% heen en terug over hetzelfde pad` : '',
      ].filter(Boolean).join(' · ')}</div>
    </button>`).join('') + `
    <button class="btn primary" data-action="open-proposal">Bekijk ${esc(state.proposals[state.selectedProposal].name)}</button>
    <button class="btn" data-action="make-more" style="margin-top:12px">Andere rondjes</button>
    <button class="btn plain" data-action="make" style="margin-top:12px">Andere afstand of plek</button>`;
}

// ---------- Wandelmodus ----------

function unlockAudio() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx && !audioCtx) audioCtx = new Ctx();
    if (audioCtx && audioCtx.state !== 'running') audioCtx.resume();
  } catch { /* geen geluid beschikbaar */ }
}

const soundOn = () => store.prefs.get('sound', true) !== false;

function beep(kind) {
  if (!soundOn()) return;
  if (!audioCtx) return;
  if (audioCtx.state !== 'running') audioCtx.resume().catch(() => {});
  const notes = kind === 'off' ? [[330, 0, 0.22], [247, 0.26, 0.3]] : kind === 'finish' ? [[523, 0, 0.16], [659, 0.18, 0.16], [784, 0.36, 0.3]] : [[659, 0, 0.16], [880, 0.2, 0.24]];
  const t0 = audioCtx.currentTime + 0.02;
  for (const [freq, at, dur] of notes) {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t0 + at);
    gain.gain.exponentialRampToValueAtTime(0.5, t0 + at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + at + dur);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(t0 + at);
    osc.stop(t0 + at + dur + 0.05);
  }
  if (navigator.vibrate) navigator.vibrate(kind === 'off' ? [200, 100, 200] : 200);
}

async function requestWakeLock() {
  if (!walk) return;
  if (!('wakeLock' in navigator)) {
    walk.noWakeLock = true;
    return;
  }
  try {
    walk.wakeLock = await navigator.wakeLock.request('screen');
    walk.noWakeLock = false;
  } catch {
    walk.noWakeLock = true;
  }
}

// ---------- Speurtocht ----------

const QUEST_NEAR_M = 35;   // zo dichtbij een vraagpunt verschijnt de vraag

// De speurtocht bij een route in een looprichting, of null als er te weinig punten met een vraag liggen.
// Per route en richting één keer gekozen, zodat het aantal op de knop klopt met wat ze krijgt.
function questFor(route, reversed) {
  const key = route.id + (reversed ? ':r' : '');
  if (!state.quests.has(key)) {
    const prep = prepFor(route, reversed);
    const quest = buildQuest(alongFor(route, reversed), prep.total, Math.random, state.questKinds, state.treeSpecies);
    if (quest) for (const stop of quest.stops) stop.at = pointAt(prep, stop.along);
    state.quests.set(key, quest);
  }
  return state.quests.get(key);
}

// Een verse kopie om te lopen: de antwoorden horen bij deze wandeling, niet bij de route
function freshQuest(quest) {
  return { stops: quest.stops.map((s) => ({ ...s, q: { ...s.q, options: [...s.q.options] }, given: null })) };
}

function saveWalk() {
  store.setActiveWalk({ route: walk.route, reversed: walk.reversed, snap: snapshot(walk.state), quest: walk.quest || undefined });
}

function drawQuestMarkers() {
  questLayer.clearLayers();
  if (!walk || !walk.quest) return;
  walk.quest.stops.forEach((stop, i) => {
    const done = stop.given !== null;
    const good = done && stop.given === stop.q.answer;
    L.marker(stop.at, {
      icon: L.divIcon({ className: '', html: `<div class="quest-pin${done ? (good ? ' good' : ' bad') : ''}">${done ? (good ? '✓' : '✗') : '?'}</div>`, iconSize: [34, 34], iconAnchor: [17, 17] }),
      interactive: false, keyboard: false, zIndexOffset: 600, title: `Vraag ${i + 1}`,
    }).addTo(questLayer);
  });
}

// Een vraag openen: nooit twee tegelijk, en nooit een vraag die al beantwoord is
function askQuestion(index) {
  if (!walk || !walk.quest || walk.question) return false;
  const stop = walk.quest.stops[index];
  if (!stop || stop.given !== null) return false;
  walk.question = { index, answered: false };
  beep('poi');
  return true;
}

function checkQuest(pos) {
  if (!walk.quest || walk.question) return;
  const index = walk.quest.stops.findIndex((s) => s.given === null && (haversine(pos, s.at) <= QUEST_NEAR_M || haversine(pos, [s.lat, s.lng]) <= QUEST_NEAR_M));
  if (index >= 0) askQuestion(index);
}

function questStatus() {
  const score = questScore(walk.quest);
  return `Speurtocht: ${score.answered} van ${score.total} vragen gehad, ${score.right} goed`;
}

function questionCard() {
  const { index, answered } = walk.question;
  const stop = walk.quest.stops[index];
  const label = (POI[stop.cat] || POI.monument)[1];
  const head = `<div class="head"><span class="poi-icon" aria-hidden="true">🔎</span>
    <div><h2>Vraag ${index + 1} van ${walk.quest.stops.length}</h2><span class="label">${esc(stop.name || label)}</span></div></div>`;
  if (!answered) {
    return `<div class="poi-card quest-card" role="dialog" aria-label="Vraag van de speurtocht">${head}
      <p class="ask">${esc(stop.q.ask)}</p>
      ${stop.q.quote ? `<p class="quote">${esc(stop.q.quote)}</p>` : ''}
      <div class="stack">${stop.q.options.map((o, i) => `<button class="btn answer" data-action="quest-answer" data-answer="${i}">${esc(o)}</button>`).join('')}</div>
      ${readButton(`${stop.q.ask} ${stop.q.quote} ${stop.q.options.map((o, i) => `Antwoord ${i + 1}: ${o}.`).join(' ')}`)}</div>`;
  }
  const right = stop.q.options[stop.q.answer];
  const good = stop.given === stop.q.answer;
  const poi = state.pois.find((x) => x.id === stop.id);
  const source = poi && poi.fact ? factSource(poi) : '';
  const more = walk.quest.stops.some((x) => x.given === null);
  return `<div class="poi-card quest-card" role="dialog" aria-label="Antwoord van de speurtocht">${head}
    <p class="verdict ${good ? 'good' : 'bad'}">${good ? 'Goed!' : `Niet goed. Het was: ${esc(right)}`}</p>
    ${stop.q.quote ? `<p class="quote">${esc(stop.q.quote.replace('____', right))}</p>` : (poi && poi.fact ? `<p class="quote">${esc(poi.fact)}</p>` : '')}
    ${source}
    <button class="btn primary" data-action="quest-next">${walk.finished && more ? 'Volgende vraag' : 'Verder'}</button></div>`;
}

// Het eindscherm van een speurtocht: de score, en de vragen die ze onderweg gemist heeft
function showQuestEnd() {
  const score = questScore(walk.quest);
  const open = score.total - score.answered;
  showModal(`<h2>Je bent er!</h2><p>${esc(walk.route.name)}: ${km(walk.route.km)}.</p>
    <p class="score">${score.right} van ${score.total} goed</p>
    ${open ? `<p>Je hebt ${open === 1 ? 'één vraag' : `${open} vragen`} onderweg gemist.</p>
      <button class="btn" data-action="quest-missed">${open === 1 ? 'Die vraag alsnog doen' : 'Die vragen alsnog doen'}</button>` : ''}
    <button class="btn primary" data-action="finish-walk" style="margin-top:12px">Klaar</button>`);
}

function startWalk(route, reversed, saved = null, quest = null) {
  unlockAudio();
  if (speechOn()) primeSpeech();
  const line = prepFor(route, reversed).line;
  walk = { route, reversed, state: createWalk(line, state.pois, saved || {}), follow: true, gotFix: false, lastSave: 0, last: null, geoError: null, cards: [], quest, question: null, finished: false };
  saveWalk();
  requestWakeLock();
  go('#/wandel');
}

function endWalk() {
  logWalk();
  stopSpeaking();
  if (walk && walk.wakeLock) walk.wakeLock.release().catch(() => {});
  walk = null;
  store.setActiveWalk(null);
  stopWatching();
  closeModal();
}

function renderWalk() {
  if (!walk) {
    const active = store.activeWalk();
    if (!active) return go('#/routes');
    const prep = prepFor(active.route, active.reversed);
    const quest = cleanQuest(active.quest);
    if (quest) for (const stop of quest.stops) stop.at = pointAt(prep, Math.min(Math.max(stop.along, 0), prep.total));
    return startWalk(active.route, active.reversed, active.snap, quest);
  }
  setView('wandel');
  drawRoute(walk.route, { reversed: walk.reversed !== walk.state.flipped, fit: !walk.gotFix });
  startWatching((err) => {
    if (walk) { walk.geoError = err; paintWalk(); }
  });
  drawQuestMarkers();
  paintWalk();
}

function onWalkPosition(pos, accuracy) {
  walk.geoError = null;
  const result = updateWalk(walk.state, pos, accuracy);
  walk.last = result;
  if (!walk.gotFix) {
    walk.gotFix = true;
    map.setView(pos, 17);
  } else if (walk.follow) {
    map.panTo(pos, { animate: true, duration: 0.5 });
  }
  for (const ev of result.events) {
    if (ev.type === 'poi') {
      // In een speurtocht komt bij een vraagpunt eerst de vraag: het kaartje zou het antwoord verklappen
      const stopIndex = walk.quest ? walk.quest.stops.findIndex((s) => s.id === ev.poi.id) : -1;
      if (stopIndex >= 0) { askQuestion(stopIndex); continue; }
      walk.cards.push(ev.poi); walk.fired = (walk.fired || 0) + 1; beep('poi');
    }
    if (ev.type === 'off') { beep('off'); if (speechOn()) speak('Je bent van de route af. Kijk op de kaart.'); }
    if (ev.type === 'wrongway') {
      // Ze loopt andersom: de pijlen draaien mee
      walk.flipNote = true;
      drawRoute(walk.route, { reversed: walk.reversed !== walk.state.flipped, fit: false });
      beep('poi');
    }
    if (ev.type === 'finish') {
      beep('finish');
      walk.finished = true;
      logWalk();
      if (speechOn()) speak('Je bent er!');
      if (walk.quest) {
        // Een vraag die nog openstaat mag ze eerst afmaken; daarna komt de score
        walk.cards = [];
        if (!walk.question) showQuestEnd();
        continue;
      }
      // Wat vlak bij het eindpunt ligt (een theetuin, een café) hoort bij de aankomst
      const nearby = walk.cards.splice(0).map((poi) => esc(poi.name || POI[poi.cat][1]));
      showModal(`<h2>Je bent er!</h2><p>${esc(walk.route.name)}: ${km(walk.route.km)}.</p>
        ${nearby.length ? `<p>Hier vlakbij: ${nearby.join(', ')}.</p>` : ''}
        <button class="btn primary" data-action="finish-walk">Klaar</button>`);
    }
  }
  if (!walk.finished) checkQuest(pos);
  const now = Date.now();
  if (now - walk.lastSave > 5000 || result.events.length) {
    walk.lastSave = now;
    saveWalk();
  }
  paintWalk();
}

function paintWalk() {
  if (!walk || document.body.dataset.view !== 'wandel') return;
  const r = walk.last;
  const total = walk.state.prep.total;
  const remaining = r ? r.remaining : total - walk.state.progress;
  const next = r ? r.next : nextPoi(walk.state);   // zonder meting: het eerste punt vanaf waar ze gebleven was
  let note = '';
  if (walk.geoError) note = `<div class="walk-note">${locationHelp(walk.geoError)}</div>`;
  else if (!walk.gotFix) note = '<div class="walk-note">Je locatie zoeken… Houd de telefoon even stil buiten.</div>';
  else if (walk.flipNote && !walk.cards.length) {
    note = `<div class="walk-note">Je loopt de route andersom. Dat kan gewoon: de pijlen op de kaart zijn omgedraaid.
      <button class="btn plain" data-action="close-flip-note" style="margin-top:8px">Begrepen</button></div>`;
  } else if (walk.noWakeLock && !walk.wakeNoteClosed && !walk.cards.length) {
    note = `<div class="walk-note">Het scherm kan uitgaan. Open Instellingen. Kies Scherm en helderheid. Zet “Automatisch slot” op Nooit.
      <button class="btn plain" data-action="close-wake-note" style="margin-top:8px">Begrepen</button></div>`;
  }
  const alert = r && r.offRoute && !walk.state.muted
    ? `<div class="walk-alert" role="alert"><strong>Je bent ${formatKm(r.distToRoute)} van de route af</strong>
        De roze lijn op de kaart is de route.
        <button class="btn" data-action="mute-off" style="margin-top:10px">Ik wijk bewust af</button></div>` : '';
  const nextHtml = next
    ? `<span class="poi-icon" aria-hidden="true">${POI[next.poi.cat][0]}</span><span>Volgende: ${esc(next.poi.name || POI[next.poi.cat][1])} over ${formatKm(next.dist)}</span>`
    : '<span>Geen punten meer tot het einde</span>';
  let cardHtml = '';
  if (walk.question) cardHtml = questionCard();
  else if (walk.cards.length) {
    const poi = walk.cards[0];
    const { label, html } = poiBody(poi);
    cardHtml = `<div class="poi-card" role="dialog" aria-label="Punt onderweg">
      <div class="head"><span class="poi-icon" aria-hidden="true">${POI[poi.cat][0]}</span>
        <div><h2>${esc(poi.name || label)}</h2><span class="label">${label}</span></div></div>
      ${html}
      <button class="btn primary" data-action="close-card">${walk.cards.length > 1 ? `Volgende (nog ${walk.cards.length - 1})` : 'Sluiten'}</button></div>`;
  }
  const panel = `
    <div class="walk-top">
      <div class="big">${r && r.approaching
        ? (r.distToRoute > 20000 ? 'Je bent ver van deze route' : `Nog ${formatKm(r.distToRoute)} tot de route`)
        : `Nog ${formatKm(remaining)} · c. ${formatDuration(minutesFor(remaining))}`}</div>
      <div class="small">${walk.quest ? questStatus() : esc(walk.route.name)}</div>
    </div>
    ${alert || note}
    <div class="walk-bottom">
      <div class="walk-next">${nextHtml}</div>
      <div class="btn-row">
        <button class="btn" data-action="recenter">Waar ben ik</button>
        <button class="btn icon" data-action="find-new" aria-label="Maak een foto van een vondst">📷</button>
        ${canSpeak() ? `<button class="btn icon" data-action="toggle-speech" aria-pressed="${speechOn()}" aria-label="${speechOn() ? 'Gesproken meldingen staan aan. Tik om uit te zetten' : 'Gesproken meldingen staan uit. Tik om aan te zetten'}">${speechOn() ? '🔊' : '🔇'}</button>` : ''}
        <button class="btn danger" data-action="stop-walk">Stop</button>
      </div>
    </div>`;
  // Alleen schrijven als er iets veranderd is: anders verspringt een kaartje dat ze aan het lezen is
  // en kan een tik op een knop verloren gaan.
  setHtml('walk-panel', panel);
  setHtml('walk-card', cardHtml);
}

const painted = {};
function setHtml(id, html) {
  let el = document.getElementById(id);
  if (!el) {
    el = document.createElement('div');
    el.id = id;
    $('#walk').appendChild(el);
    painted[id] = null;
  }
  if (painted[id] !== html) {
    el.innerHTML = html;
    painted[id] = html;
  }
}

// ---------- Bediening ----------

const actions = {
  back: () => go(state.backTo),
  length: (el) => {
    state.length = state.length === el.dataset.length ? '' : el.dataset.length;
    store.prefs.set('length', state.length);
    renderRoutes();
  },
  make: () => go('#/maak'),
  'make-km': (el) => { store.prefs.set('makeKm', Number(el.dataset.km)); store.prefs.set('makeFrom', $('#make-from').value); renderMake(); },
  'make-step': (el) => { store.prefs.set('makeKm', Math.min(MAKE_MAX_KM, Math.max(MAKE_MIN_KM, makeKm() + Number(el.dataset.d)))); store.prefs.set('makeFrom', $('#make-from').value); renderMake(); },
  'make-along': (el) => {
    const now = makeAlong();
    store.prefs.set('makeAlong', now.includes(el.dataset.key) ? now.filter((k) => k !== el.dataset.key) : [...now, el.dataset.key]);
    store.prefs.set('makeFrom', $('#make-from').value);
    renderMake();
  },
  'make-unpaved': () => { store.prefs.set('makeUnpaved', store.prefs.get('makeUnpaved', false) !== true); store.prefs.set('makeFrom', $('#make-from').value); renderMake(); },
  'make-more': () => makeMore(),
  'make-go': () => makeLoops(),
  'pick-proposal': (el) => { state.selectedProposal = Number(el.dataset.i); renderProposals(); },
  'open-proposal': () => go(`#/route/${state.proposals[state.selectedProposal].id}`),
  poi: (el) => {
    const poi = state.pois.find((p) => p.id === el.dataset.id);
    if (poi) showPoi(poi, Number(el.dataset.nr));
  },
  'close-modal': closeModal,
  reload: () => location.reload(),
  reverse: () => {
    const id = state.currentRoute.id;
    state.reversed = !(state.reversed && state.reversedFor === id);
    state.reversedFor = id;
    renderRoute(id);
  },
  save: () => {
    const route = state.currentRoute;
    const failed = () => showModal(`<h2>Bewaren lukt niet</h2><p>De telefoon kan nu niets opslaan. Sluit het privévenster van Safari. Of maak ruimte vrij op de telefoon.</p>
      <button class="btn primary" data-action="close-modal">Sluiten</button>`);
    if (route.kind === 'voorstel') {
      // Een voorstel dat al bewaard is niet nog een keer opslaan
      const already = route.savedAs && store.ownRoutes().some((r) => r.id === route.savedAs);
      if (!already) {
        const own = { ...route, id: 'eigen-' + Date.now(), name: route.saveName, kind: 'eigen' };
        delete own.saveName;
        delete own.savedAs;
        if (!store.addOwnRoute(own)) return failed();
        route.savedAs = own.id;
      }
      showModal(`<h2>Bewaard</h2><p>${esc(route.saveName)} staat ${already ? 'al' : 'nu'} onder Bewaard.</p><button class="btn primary" data-action="close-modal">Sluiten</button>`);
      return;
    }
    if (route.kind) {
      if (!store.addOwnRoute(route)) return failed();
    } else if (!store.isSaved(route.id)) {
      store.toggleSaved(route.id);
      if (!store.isSaved(route.id)) return failed();
    }
    renderRoute(route.id);
  },
  unsave: () => {
    const route = state.currentRoute;
    if (route.kind) return actions.remove({ dataset: { id: route.id } });
    store.toggleSaved(route.id);
    renderRoute(route.id);
  },
  remove: (el) => {
    const route = findRoute(el.dataset.id);
    showModal(`<h2>Verwijderen?</h2><p>${esc(route ? route.name : 'Deze route')} verdwijnt uit Bewaard.</p>
      <button class="btn danger" data-action="remove-yes" data-id="${esc(el.dataset.id)}">Ja, verwijder</button>
      <button class="btn plain" data-action="close-modal" style="margin-top:12px">Nee, bewaar</button>`);
  },
  'remove-yes': (el) => {
    const id = el.dataset.id;
    if (store.ownRoutes().some((r) => r.id === id)) store.removeOwnRoute(id);
    else if (store.isSaved(id)) store.toggleSaved(id);
    closeModal();
    go('#/bewaard');
  },
  'start-walk': () => {
    const id = state.currentRoute.id;
    startWalk(state.currentRoute, state.reversed && state.reversedFor === id);
  },
  read: (el) => {
    // Nog een tik terwijl de stem bezig is: stoppen
    if (isSpeaking()) return stopSpeaking();
    speak(el.dataset.say || '');
  },
  'toggle-speech': () => {
    const on = !speechOn();
    store.prefs.set('speech', on);
    if (on) speak('Gesproken meldingen staan aan.'); else stopSpeaking();
    paintWalk();
  },
  menu: () => { if ($('#modal').hidden) state.menuFrom = document.body.dataset.view || ''; showMenu(); },
  help: () => showHelp(),
  about: () => showAbout(),
  feedback: () => showFeedback(),
  'set-text': (el) => { store.prefs.set('text', textSize(el.dataset.size)); applyTextSize(); showMenu(); map.invalidateSize(); },
  'set-sound': () => { store.prefs.set('sound', !soundOn()); showMenu(); },
  'set-speech': () => {
    const on = !speechOn();
    store.prefs.set('speech', on);
    if (!on) stopSpeaking();
    showMenu();
  },
  'feedback-send': async () => {
    const field = $('#feedback-text');
    const typed = field ? field.value : '';
    const text = feedbackText(typed, { view: state.menuFrom || '' });
    if (!text) { showFeedback('Schrijf eerst iets in het vak.'); return; }
    if (navigator.share) {
      try {
        await navigator.share({ text });
        showModal(`<h2>Dank je wel</h2><p>Je bericht is verstuurd.</p><button class="btn primary" data-action="close-modal">Sluiten</button>`);
      } catch {
        // Deelvenster weggetikt: haar tekst blijft staan
        const again = $('#feedback-text');
        if (again) again.value = typed;
      }
      return;
    }
    location.href = mailtoUrl(text);
  },
  'find-new': (el) => {
    state.pendingItem = el.dataset.item || null;
    state.pendingKind = Object.hasOwn(KINDS, el.dataset.kind) ? el.dataset.kind : null;
    state.pendingNote = (el.dataset.note || '').slice(0, 200);
    const input = $('#camera');
    input.value = '';
    input.click();
  },
  'find-kind': (el) => {
    if (!state.draft || !Object.hasOwn(KINDS, el.dataset.kind)) return;
    const note = $('#find-note');
    if (note) state.draft.note = note.value;
    state.draft.kind = el.dataset.kind;
    showDraft();
  },
  'find-discard': () => { state.draft = null; closeModal(); },
  'find-save': async () => {
    const d = state.draft;
    if (!d || d.saving) return;
    d.saving = true;
    const note = $('#find-note');
    const at = Date.now();
    const meta = { id: newId(at), at, kind: d.kind, note: note ? note.value.trim() : d.note, thumb: d.thumb, route: d.route };
    if (d.lat !== null) { meta.lat = d.lat; meta.lng = d.lng; meta.place = nearestPlace(state.places, d.lat, d.lng); }
    if (d.item) { meta.card = cardProgress([]).key; meta.item = d.item; }
    const ok = await addFind(meta, d.blob);
    if (!ok) {
      d.saving = false;
      showModal(`<h2>Bewaren lukte niet</h2><p>De telefoon kan de foto nu niet opslaan. Sluit het privévenster van Safari. Of maak ruimte vrij op de telefoon.</p>
        <button class="btn primary" data-action="close-modal">Sluiten</button>`);
      return;
    }
    state.draft = null;
    state.finds = null;
    closeModal();
    if (walk) showModal(`<h2>Bewaard</h2><p>De foto staat bij je vondsten in het dagboek.</p><button class="btn primary" data-action="close-modal">Verder wandelen</button>`);
    else refreshBook();
  },
  'find-open': (el) => { openFind(el.dataset.id); },
  'find-share': async (el) => {
    const blob = await getPhoto(el.dataset.id);
    if (!blob) return;
    const file = new File([blob], 'vondst.jpg', { type: 'image/jpeg' });
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file] });
    } catch { /* delen afgebroken: niets aan de hand */ }
  },
  'find-remove': (el) => {
    const id = el.dataset.id;
    showModal(`<h2>Vondst verwijderen?</h2><p>De foto gaat van de telefoon af. Je krijgt de foto niet terug.</p>
      <button class="btn danger" data-action="find-remove-yes" data-id="${esc(id)}">Ja, verwijder</button>
      <button class="btn primary" data-action="close-modal" style="margin-top:12px">Nee, laat staan</button>`);
  },
  'find-remove-yes': async (el) => {
    await removeFind(el.dataset.id);
    state.finds = null;
    closeModal();
    refreshBook();
  },
  'log-remove': (el) => {
    const at = Number(el.dataset.at);
    const entry = journal().log.find((e) => e.at === at);
    if (!entry) return;
    showModal(`<h2>Uit het dagboek halen?</h2><p>${esc(entry.name)}, ${esc(formatDay(entry.at))}, ${nlKm(entry.km)}.</p>
      <button class="btn danger" data-action="log-remove-yes" data-at="${at}">Ja, verwijder</button>
      <button class="btn primary" data-action="close-modal" style="margin-top:12px">Nee, laat staan</button>`);
  },
  'log-remove-yes': (el) => {
    store.removeWalk(Number(el.dataset.at));
    state.journal = null;
    closeModal();
    if (document.body.dataset.view === 'gelopen') renderJournal();
  },
  'start-quest': () => {
    const route = state.currentRoute;
    const reversed = state.reversed && state.reversedFor === route.id;
    const quest = questFor(route, reversed);
    if (!quest) return;
    state.quests.delete(route.id + (reversed ? ':r' : ''));   // een volgende keer andere vragen
    startWalk(route, reversed, null, freshQuest(quest));
  },
  'quest-answer': (el) => {
    if (!walk || !walk.quest || !walk.question || walk.question.answered) return;
    const given = Number(el.dataset.answer);
    if (![0, 1, 2].includes(given)) return;
    walk.quest.stops[walk.question.index].given = given;
    walk.question.answered = true;
    saveWalk();
    drawQuestMarkers();
    paintWalk();
  },
  'quest-next': () => {
    if (!walk || !walk.quest || !walk.question || !walk.question.answered) return;
    walk.question = null;
    if (walk.finished) {
      // Na aankomst: de gemiste vragen achter elkaar, daarna de score
      const next = walk.asking ? walk.quest.stops.findIndex((s) => s.given === null) : -1;
      if (next >= 0) askQuestion(next);
      else { walk.asking = false; showQuestEnd(); }
    }
    paintWalk();
  },
  'quest-missed': () => {
    if (!walk || !walk.quest || !walk.finished) return;
    const next = walk.quest.stops.findIndex((s) => s.given === null);
    if (next < 0) return;
    closeModal();
    walk.asking = true;
    askQuestion(next);
    paintWalk();
  },
  resume: () => { unlockAudio(); go('#/wandel'); },
  'discard-walk': () => { store.setActiveWalk(null); renderRoutes(); },
  'stop-walk': () => showModal(`<h2>Wandeling stoppen?</h2>
      ${walk && walk.quest ? `<p>${questStatus()}.</p>` : ''}
      <button class="btn danger" data-action="finish-walk">Ja, stop</button>
      <button class="btn primary" data-action="close-modal" style="margin-top:12px">Nee, verder wandelen</button>`),
  'finish-walk': () => {
    const id = walk ? walk.route.id : null;
    endWalk();
    go(id && findRoute(id) ? `#/route/${encodeURIComponent(id)}` : '#/routes');
  },
  recenter: () => {
    if (!walk) return;
    walk.follow = true;
    if (state.me) map.setView(state.me, Math.max(map.getZoom(), 17));
    else fitRoute(walk.state.prep.line);
  },
  // Een tik kan nog aankomen nadat de wandeling gestopt is: dan is er niets te doen
  'mute-off': () => { if (!walk) return; muteOffRoute(walk.state); paintWalk(); },
  'close-card': () => { if (!walk) return; walk.cards.shift(); paintWalk(); },
  'close-wake-note': () => { if (!walk) return; walk.wakeNoteClosed = true; paintWalk(); },
  'close-flip-note': () => { if (!walk) return; walk.flipNote = false; paintWalk(); },
  locate: () => {
    startWatching((err) => showModal(`<h2>Locatie</h2><p>${locationHelp(err)}</p><button class="btn primary" data-action="close-modal">Sluiten</button>`));
    if (state.me) map.setView(state.me, 15);
    else state.centerOnFix = true;
  },
  'toggle-base': () => {
    if (map.hasLayer(baseLucht)) { map.removeLayer(baseLucht); baseBrt.addTo(map); } else { map.removeLayer(baseBrt); baseLucht.addTo(map); }
    renderMapView();
  },
  'install-help': () => showModal(`<h2>Op je beginscherm zetten</h2>
    <ol>
      <li>Tik onderin Safari op het vierkantje met het pijltje omhoog (Deel).</li>
      <li>Schuif omlaag en tik op <strong>Zet op beginscherm</strong>.</li>
      <li>Tik rechtsboven op <strong>Voeg toe</strong>.</li>
    </ol>
    <p>Daarna open je de app met het nieuwe icoon op je beginscherm.</p>
    <button class="btn primary" data-action="close-modal">Sluiten</button>`),
  'install-hide': () => { store.prefs.set('installHidden', true); renderRoutes(); },
};

function wire() {
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (walk) unlockAudio(); // na een telefoontje of vergrendeling zet een tik het geluid weer aan
    if (el) {
      e.preventDefault();
      actions[el.dataset.action]?.(el);
      return;
    }
    if (e.target === $('#modal')) closeModal();
  });
  document.addEventListener('change', async (e) => {
    if (e.target.id === 'camera') { onCameraFile(e.target.files && e.target.files[0]); return; }
    if (e.target.id === 'place') {
      state.place = e.target.value;
      store.prefs.set('place', state.place);
      if (state.place === 'Bij mij' && !state.me) {
        try {
          await currentPosition();
        } catch (err) {
          state.place = 'Geldermalsen';
          store.prefs.set('place', state.place);
          showModal(`<h2>Locatie</h2><p>${locationHelp(err.geo)}</p><p>De lijst toont nu routes bij Geldermalsen.</p><button class="btn primary" data-action="close-modal">Sluiten</button>`);
        }
      }
      renderRoutes();
    }
  });
  window.addEventListener('hashchange', () => {
    const view = (location.hash.split('/')[1] || 'routes');
    if (['routes', 'kaart', 'bewaard'].includes(view)) state.lastList = `#/${view}`;
    closeModal();
    render();
  });
  const net = () => {
    const off = !navigator.onLine;
    $('#offline').hidden = !off;
    document.body.classList.toggle('is-offline', off);
    // De balk is op een smal scherm twee regels hoog: de rest schuift precies zoveel op
    document.body.style.setProperty('--off-h', `${off ? $('#offline').offsetHeight : 0}px`);
  };
  window.addEventListener('resize', net);
  window.addEventListener('online', net);
  window.addEventListener('online', () => keepPhotos());
  window.addEventListener('offline', net);
  net();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && walk) {
      requestWakeLock();
      unlockAudio();
    }
  });
}

function showLoadError() {
  document.body.dataset.view = 'routes';
  $('#content').innerHTML = `<div class="notice warn"><strong>De app kan de routes niet laden.</strong> Zet internet aan.
    <button class="btn primary" data-action="reload" style="margin-top:12px">Opnieuw proberen</button></div>`;
}

async function init() {
  applyTextSize();
  initMap();
  wire();
  try {
    await loadData();
  } catch {
    return showLoadError();
  }
  state.loaded = true;
  store.migrateOldRoutes((line) => prepareLine(line).total);
  if (store.activeWalk() && location.hash === '#/wandel') location.hash = '#/routes';
  render();
  // "Bij mij" is onthouden van de vorige keer: zoek de locatie alvast op, zonder te zeuren als dat niet lukt
  if (state.place === 'Bij mij' && !state.me) {
    currentPosition().then(() => { if (document.body.dataset.view === 'routes') renderRoutes(); }).catch(() => {});
  }
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

init();

// Voor tests: laat de staat zien zonder de app te veranderen
window.__wwb = { state, getWalk: () => walk, getMap: () => map };
