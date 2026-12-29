// Proefwandeling van elke route uit de bibliotheek, in beide richtingen, met GPS-ruis.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pointAt, prepareLine, SILENT } from '../js/geo.js';
import { createWalk, update } from '../js/walk.js';

const dir = new URL('../data/', import.meta.url);
const routes = JSON.parse(fs.readFileSync(new URL('routes.json', dir))).routes;
const pois = JSON.parse(fs.readFileSync(new URL('pois.json', dir))).pois;

// Vaste reeks "toevals"getallen, zodat de test elke keer hetzelfde doet
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

// Loopt de lijn af met een meting om de 15 m en een afwijking tot c. 12 m
export function simulate(line, noiseM = 12, seed = 1) {
  const rand = rng(seed);
  const prep = prepareLine(line);
  const walk = createWalk(line, pois);
  const log = { off: 0, pois: [], at: [], maxBurst: 0, finishAt: null, maxDrop: 0, finishes: 0, lastRemaining: null, total: prep.total, walk };
  let last = 0;
  for (let m = 0; m <= prep.total + 14; m += 15) {
    const p = pointAt(prep, Math.min(m, prep.total));
    const dLat = ((rand() - 0.5) * 2 * noiseM) / 111320;
    const dLng = ((rand() - 0.5) * 2 * noiseM) / (111320 * Math.cos((p[0] * Math.PI) / 180));
    const r = update(walk, [p[0] + dLat, p[1] + dLng], 8 + rand() * 8);
    log.maxDrop = Math.max(log.maxDrop, last - r.progress);
    last = r.progress;
    log.lastRemaining = r.remaining;
    for (const ev of r.events) {
      if (ev.type === 'off') log.off++;
      if (ev.type === 'poi') { log.pois.push(ev.poi.id); log.at.push(m); log.maxBurst = Math.max(log.maxBurst, log.at.filter((x) => m - x <= 100).length); }
      if (ev.type === 'finish') { log.finishes++; log.finishAt = m; }
    }
  }
  return log;
}

for (const route of routes) {
  for (const reversed of route.loop ? [false, true] : [false]) {
    test(`${route.name} (${route.km} km${reversed ? ', andere kant op' : ''})`, () => {
      const line = reversed ? [...route.line].reverse() : route.line;
      const log = simulate(line, 12, route.osm);
      assert.equal(log.off, 0, 'geen melding "van de route af" terwijl ze op de route loopt');
      // Bij een doodlopend steeltje van c. 50 m (heen en terug) kan één meting op de terugweg vallen
      // en de volgende weer goed: een verspringing tot 60 m die zichzelf herstelt.
      assert.ok(log.maxDrop < 60, `voortgang springt niet terug (grootste terugval ${Math.round(log.maxDrop)} m)`);
      assert.equal(log.finishes, 1, 'aankomst meldt zich precies één keer');
      assert.ok(log.finishAt > log.total * 0.8, `aankomst niet te vroeg (op ${Math.round(log.finishAt)} van ${Math.round(log.total)} m)`);
      assert.ok(log.lastRemaining < 80, `aan het eind is er niets meer te gaan (${Math.round(log.lastRemaining)} m)`);
      // Elk punt met melding is aan de beurt geweest: gemeld, of als café overgeslagen vlak na een ander café
      const audible = log.walk.pois.filter((x) => !SILENT.has(x.poi.cat));
      const missed = audible.filter((x) => !log.walk.notified.has(x.poi.id)).map((x) => x.poi.name || x.poi.id);
      assert.deepEqual(missed, [], 'elk punt met melding komt aan de beurt');
      const quiet = audible.filter((x) => x.poi.cat !== 'eten').map((x) => x.poi.id).filter((id) => !log.pois.includes(id));
      assert.deepEqual(quiet, [], 'kerken, molens, forten en veren melden zich altijd');
      // Nooit meer dan 4 meldingen binnen 100 m lopen (de binnenstad van Culemborg: drie kerken en een café)
      assert.ok(log.maxBurst <= 4, `hooguit 4 meldingen kort na elkaar (${log.maxBurst})`);
      assert.equal(log.pois.length, new Set(log.pois).size, 'geen punt meldt zich twee keer');
    });
  }
}
