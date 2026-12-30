import test from 'node:test';
import assert from 'node:assert/strict';
import { beaufort, describe, parseWeather, summarize, weatherUrl } from '../js/weather.js';

const T0 = Date.UTC(2026, 6, 1, 8, 0, 0);          // 1 juli 2026, 10:00 in Nederland
const answer = (rows) => ({ hourly: {
  time: rows.map((_, i) => T0 / 1000 + i * 3600),
  temperature_2m: rows.map((r) => r[0]), precipitation: rows.map((r) => r[1]), precipitation_probability: rows.map((r) => r[2]),
  wind_speed_10m: rows.map((r) => r[3]), weather_code: rows.map((r) => r[4]),
} });
const dry = Array.from({ length: 12 }, () => [18.4, 0, 5, 14, 1]);

test('adres: afgerond op twee decimalen, zonder sleutel', () => {
  const url = new URL(weatherUrl(51.88456, 5.29123));
  assert.equal(url.origin, 'https://api.open-meteo.com');
  assert.equal(url.searchParams.get('latitude'), '51.88');
  assert.equal(url.searchParams.get('longitude'), '5.29');
  assert.equal(url.searchParams.get('timeformat'), 'unixtime');
  assert.ok(!/key|token/i.test(url.search));
});

test('windkracht', () => {
  assert.deepEqual([0, 5.9, 6, 19, 20, 38, 39, 61, 62, 200].map(beaufort), [0, 1, 2, 3, 4, 5, 6, 7, 8, 12]);
});

test('zes uren vanaf nu, in Nederlandse tijd, met afgeronde waarden', () => {
  const w = parseWeather(answer(dry), T0 + 20 * 60e3);
  assert.equal(w.hours.length, 6);
  assert.deepEqual(w.hours.map((x) => x.hour), [10, 11, 12, 13, 14, 15]);
  assert.deepEqual(w.hours[0], { hour: 10, temp: 18, rain: 0, chance: 5, wind: 3, icon: '🌤️', word: 'half bewolkt' });
  assert.equal(w.summary, 'Droog tot 16 uur.');
});

test('uren die voorbij zijn tellen niet mee', () => {
  const w = parseWeather(answer(dry), T0 + 3.5 * 3600e3);
  assert.equal(w.hours[0].hour, 13);
});

test('samenvatting: regen later, regen nu, regen de hele tijd, harde wind', () => {
  const rows = dry.map((r) => [...r]);
  rows[3] = [15, 1.4, 80, 14, 61];
  assert.equal(parseWeather(answer(rows), T0).summary, 'Droog tot 13 uur, daarna regen.');
  const now = dry.map((r) => [...r]); now[0] = [15, 0.6, 90, 14, 61]; now[1] = [15, 0.4, 70, 14, 61];
  assert.equal(parseWeather(answer(now), T0).summary, 'Nu regen, vanaf 12 uur droog.');
  assert.equal(parseWeather(answer(dry.map(() => [12, 2, 95, 45, 63])), T0).summary, 'Regen de komende uren. Harde wind, kracht 6.');
  assert.equal(summarize([{ hour: 9, rain: 0, chance: null, wind: 5 }, { hour: 10, rain: 0, chance: null, wind: 2 }]), 'Droog tot 11 uur. Stevige wind, kracht 5.');
});

test('ontbrekende of rare velden: geen fout, kans op regen mag ontbreken', () => {
  const partial = answer(dry); partial.hourly.precipitation_probability = dry.map(() => null); delete partial.hourly.wind_speed_10m; delete partial.hourly.weather_code;
  const w = parseWeather(partial, T0);
  assert.equal(w.hours[0].chance, null);
  assert.equal(w.hours[0].wind, null);
  assert.equal(w.hours[0].icon, '☁️');
  for (const bad of [null, 5, 'x', {}, { hourly: null }, { hourly: {} }, { hourly: { time: 'x', temperature_2m: [] } }, { error: true, reason: 'Daily API request limit exceeded.' },
    { hourly: { time: [T0 / 1000], temperature_2m: [10] } }, { hourly: { time: [NaN, 'a', null], temperature_2m: ['a', {}, 1] } }]) {
    assert.equal(parseWeather(bad, T0), null);
  }
  const weird = answer(dry); weird.hourly.temperature_2m[1] = 'warm'; weird.hourly.precipitation[0] = -3; weird.hourly.precipitation_probability[0] = 400;
  const v = parseWeather(weird, T0);
  assert.equal(v.hours[0].rain, 0); assert.equal(v.hours[0].chance, 100); assert.equal(v.hours[1].hour, 12);
});

test('weercodes', () => {
  assert.deepEqual(describe(0, 0), ['☀️', 'zonnig']);
  assert.deepEqual(describe(61, 0.3), ['🌦️', 'lichte regen']);
  assert.deepEqual(describe(63, 2), ['🌧️', 'regen']);
  assert.deepEqual(describe(95, 2), ['⛈️', 'onweer']);
  assert.deepEqual(describe(73, 0), ['🌨️', 'sneeuw']);
  assert.deepEqual(describe(45, 0), ['🌫️', 'mist']);
  assert.deepEqual(describe(999, 0), ['⛈️', 'onweer']);
});
