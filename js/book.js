// Het natuurboekje: soorten met een foto en een stukje tekst. Zonder DOM.

import { MONTHS, SEEN_GROUPS } from './seen.js';

const LICENSES = new Set(['CC0', 'CC BY', 'CC BY-SA', 'CC BY-NC', 'CC BY-NC-SA']);
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

// Eén soort uit het databestand nakijken; wat niet klopt levert null op, een kapot onderdeel valt weg
export function cleanSpecies(sp) {
  if (!sp || typeof sp !== 'object' || typeof sp.id !== 'string' || !/^\d{1,12}$/.test(sp.id)) return null;
  if (typeof sp.name !== 'string' || !sp.name || sp.name.length > 40 || !Object.hasOwn(SEEN_GROUPS, sp.group)) return null;
  const months = Array.isArray(sp.months) ? [...new Set(sp.months.filter((m) => Number.isInteger(m) && m >= 1 && m <= 12))].sort((a, b) => a - b) : [];
  const out = { id: sp.id, name: sp.name, sci: str(sp.sci, 80), group: sp.group, months };
  if (typeof sp.text === 'string' && sp.text && /^https:\/\/nl\.wikipedia\.org\/wiki\//.test(sp.textUrl || '')) {
    out.text = sp.text.slice(0, 1200);
    out.textUrl = sp.textUrl;
  }
  const p = sp.photo;
  if (p && typeof p === 'object' && LICENSES.has(p.license) && /^https:\/\/www\.inaturalist\.org\/photos\/\d+$/.test(p.page || '')) {
    out.photo = { by: str(p.by, 80), license: p.license, page: p.page, src: `data/soorten/${sp.id}.jpg` };
  }
  return out;
}

export function cleanBook(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.species)) return null;
  const seen = new Set();
  const species = raw.species.map(cleanSpecies).filter((sp) => sp && !seen.has(sp.id) && seen.add(sp.id));
  return species.length ? { species } : null;
}

const monthOf = (ms) => Number(new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Amsterdam' }).format(new Date(ms)).split('-')[1]);

// De soorten van één groep: eerst die van deze maand, dan de rest, elk op naam
export function groupPage(book, group, ms = Date.now()) {
  const month = monthOf(ms);
  const all = book ? book.species.filter((sp) => sp.group === group) : [];
  const byName = (a, b) => a.name.localeCompare(b.name, 'nl');
  return {
    month: MONTHS[month - 1],
    now: all.filter((sp) => sp.months.includes(month)).sort(byName),
    later: all.filter((sp) => !sp.months.includes(month)).sort(byName),
  };
}

// De groepen die soorten hebben, in vaste volgorde
export function groupsOf(book) {
  return Object.keys(SEEN_GROUPS).filter((g) => book && book.species.some((sp) => sp.group === g));
}

// "april, mei en juni" of "het hele jaar"
export function monthsText(months) {
  if (months.length === 12) return 'het hele jaar';
  const names = months.map((m) => MONTHS[m - 1]);
  if (names.length <= 1) return names[0] || '';
  return `${names.slice(0, -1).join(', ')} en ${names[names.length - 1]}`;
}

// De naam van de maker en de licentie onder een foto
export function photoCredit(photo) {
  return `Foto: ${photo.by ? `${photo.by}, ` : ''}${photo.license}`;
}

// Bij welke soort vondst een groep hoort
export const FIND_KIND = { vogels: 'vogel', planten: 'plant', vlinders: 'dier', libellen: 'dier', zoogdieren: 'dier' };
