// Weer bij de start van een route, uit Open-Meteo. Zonder DOM en zonder netwerk: de app haalt op, dit rekent.

const HOURS_SHOWN = 6;
const MAX_AGE_H = 1;   // een uur dat al langer dan dit voorbij is, doet niet meer mee

// Het adres voor een plek. De plek wordt afgerond op c. 1 km: nauwkeuriger hoeft het weer niet.
export function weatherUrl(lat, lng) {
  const q = new URLSearchParams({
    latitude: lat.toFixed(2), longitude: lng.toFixed(2),
    hourly: 'temperature_2m,precipitation,precipitation_probability,wind_speed_10m,weather_code',
    timeformat: 'unixtime', forecast_days: '2', wind_speed_unit: 'kmh',
  });
  return `https://api.open-meteo.com/v1/forecast?${q}`;
}

export function beaufort(kmh) {
  const limits = [1, 6, 12, 20, 29, 39, 50, 62, 75, 89, 103, 118];
  let b = 0;
  while (b < limits.length && kmh >= limits[b]) b++;
  return b;
}

// WMO-weercode naar een pictogram en een woord
export function describe(code, rainMm) {
  if (code === 0) return ['☀️', 'zonnig'];
  if (code === 1 || code === 2) return ['🌤️', 'half bewolkt'];
  if (code === 3) return ['☁️', 'bewolkt'];
  if (code === 45 || code === 48) return ['🌫️', 'mist'];
  if (code >= 71 && code <= 77 || code === 85 || code === 86) return ['🌨️', 'sneeuw'];
  if (code >= 95) return ['⛈️', 'onweer'];
  if (code >= 51 && code <= 67 || code >= 80 && code <= 82) return [rainMm >= 1 ? '🌧️' : '🌦️', rainMm >= 1 ? 'regen' : 'lichte regen'];
  return ['☁️', 'bewolkt'];
}

const finite = (v) => typeof v === 'number' && Number.isFinite(v);

// Maakt van het antwoord van de server de uren vanaf nu. Geeft null als het antwoord niet bruikbaar is.
export function parseWeather(json, nowMs = Date.now()) {
  const h = json && json.hourly;
  if (!h || !Array.isArray(h.time) || !Array.isArray(h.temperature_2m)) return null;
  const hourOf = new Intl.DateTimeFormat('nl-NL', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Europe/Amsterdam' });
  const hours = [];
  for (let i = 0; i < h.time.length && hours.length < HOURS_SHOWN; i++) {
    const at = h.time[i] * 1000;
    if (!finite(at) || at < nowMs - MAX_AGE_H * 3600e3 || !finite(h.temperature_2m[i])) continue;
    const rain = finite(h.precipitation && h.precipitation[i]) ? Math.max(0, h.precipitation[i]) : 0;
    const chance = finite(h.precipitation_probability && h.precipitation_probability[i]) ? Math.min(100, Math.max(0, Math.round(h.precipitation_probability[i]))) : null;
    const wind = finite(h.wind_speed_10m && h.wind_speed_10m[i]) ? beaufort(Math.max(0, h.wind_speed_10m[i])) : null;
    const code = finite(h.weather_code && h.weather_code[i]) ? h.weather_code[i] : (rain > 0 ? 61 : 3);
    const [icon, word] = describe(code, rain);
    hours.push({ hour: Number(hourOf.format(new Date(at)).replace(/\D/g, '')), temp: Math.round(h.temperature_2m[i]), rain: Math.round(rain * 10) / 10, chance, wind, icon, word });
  }
  if (hours.length < 2) return null;
  return { hours, summary: summarize(hours) };
}

// Eén zin: blijft het droog, en zo niet, wanneer valt de regen
export function summarize(hours) {
  const wet = (x) => x.rain >= 0.2 || (x.chance !== null && x.chance >= 60);
  const first = hours.findIndex(wet);
  const last = hours[hours.length - 1].hour;
  const wind = Math.max(...hours.map((x) => (x.wind === null ? 0 : x.wind)));
  const windy = wind >= 6 ? ` Harde wind, kracht ${wind}.` : wind >= 5 ? ` Stevige wind, kracht ${wind}.` : '';
  if (first < 0) return `Droog tot ${last + 1} uur.${windy}`;
  if (first === 0) {
    const dry = hours.findIndex((x, i) => i > 0 && !wet(x));
    return (dry < 0 ? 'Regen de komende uren.' : `Nu regen, vanaf ${hours[dry].hour} uur droog.`) + windy;
  }
  return `Droog tot ${hours[first].hour} uur, daarna regen.${windy}`;
}
