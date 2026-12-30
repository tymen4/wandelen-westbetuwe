// Vaak gemeld in deze streek per maand, en leesbare openings- en vaartijden. Zonder DOM.

export const MONTHS = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];
export const SEEN_GROUPS = {
  vogels: ['🐦', 'Vogels'], planten: ['🌼', 'Planten'], vlinders: ['🦋', 'Vlinders'], libellen: ['🪰', 'Libellen'], zoogdieren: ['🦌', 'Zoogdieren'],
};

const okName = (n) => typeof n === 'string' && n.length > 0 && n.length <= 40;

// Het databestand nakijken: alleen bekende groepen en gewone namen gaan mee. Onbruikbaar: null.
export function cleanSeen(raw) {
  if (!raw || typeof raw !== 'object' || !raw.months || typeof raw.months !== 'object') return null;
  const months = {};
  let any = false;
  for (let m = 1; m <= 12; m++) {
    const src = raw.months[String(m)];
    const groups = {};
    if (src && typeof src === 'object') {
      for (const key of Object.keys(SEEN_GROUPS)) {
        const names = Array.isArray(src[key]) ? src[key].filter(okName).slice(0, 12) : [];
        if (names.length) { groups[key] = names; any = true; }
      }
    }
    months[m] = groups;
  }
  if (!any) return null;
  return { months, attribution: typeof raw.attribution === 'string' ? raw.attribution.slice(0, 200) : '' };
}

const monthOf = (ms) => Number(new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Amsterdam' }).format(new Date(ms)).split('-')[1]);

// Wat er deze maand vaak gemeld is: de groepen met namen, en een korte regel voor op het routescherm
export function seenFor(seen, ms = Date.now()) {
  if (!seen) return null;
  const month = monthOf(ms);
  const groups = Object.entries(SEEN_GROUPS)
    .map(([key, [icon, label]]) => ({ key, icon, label, names: seen.months[month][key] || [] }))
    .filter((g) => g.names.length);
  if (!groups.length) return null;
  const teaser = groups.slice(0, 2).map((g) => `${g.icon} ${g.names.slice(0, 2).map((n) => n.toLowerCase()).join(', ')}`).join(' · ');
  return { month: MONTHS[month - 1], groups, teaser, attribution: seen.attribution };
}

const DAYS = { Mo: 'ma', Tu: 'di', We: 'wo', Th: 'do', Fr: 'vr', Sa: 'za', Su: 'zo', PH: 'feestdagen', SH: 'schoolvakanties' };
const MONTH_ABBR = { Jan: 'jan', Feb: 'feb', Mar: 'mrt', Apr: 'apr', May: 'mei', Jun: 'jun', Jul: 'jul', Aug: 'aug', Sep: 'sep', Oct: 'okt', Nov: 'nov', Dec: 'dec' };

// Openings- of vaartijden uit OpenStreetMap in gewoon Nederlands, zo ver als dat zonder gokken kan:
// dagen, maanden en vaste woorden worden vertaald, de rest blijft staan zoals de bron hem geeft.
export function hoursText(raw) {
  if (typeof raw !== 'string') return '';
  const text = raw.trim();
  if (text === '24/7') return 'dag en nacht';
  return text
    .replace(/\bsunrise\b/g, 'zonsopkomst').replace(/\bsunset\b/g, 'zonsondergang')
    .replace(/\b(Mo|Tu|We|Th|Fr|Sa|Su|PH|SH)\b/g, (d) => DAYS[d])
    .replace(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/g, (m) => MONTH_ABBR[m])
    .replace(/\b(off|closed)\b/g, 'niet')
    .replace(/\beaster\b/g, 'Pasen')
    .replace(/\s*;\s*/g, '; ');
}

// Reisadvies met het openbaar vervoer naar een punt, in Google Maps
export function transitUrl(lat, lng) {
  return `https://www.google.com/maps/dir/?api=1&destination=${Number(lat).toFixed(5)},${Number(lng).toFixed(5)}&travelmode=transit`;
}
