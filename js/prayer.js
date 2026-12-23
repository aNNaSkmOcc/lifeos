/* Gebetszeiten nach den veröffentlichten Diyanet-Kriterien, komplett auf dem Gerät berechnet.
   Quelle der Regeln: https://awqatsalah.com/sub/34/tespit-kriterleri (Vakit Tespit Kriterleri)
   - Fadschr 18°, Ischa 16° (südlich von 44,5° je nach Land 16° oder 17°, siehe ishaAngle), Zuschläge: Aufgang -7, Dhuhr +5, Asr +4, Maghrib +7 min
   - Ab 44,5° Breite im Sommer: Ischa spätestens nach einem Drittel der Nacht Maghrib–Fadschr, Fadschr 18/16 davon vor Sonnenaufgang,
     mit gleitendem Übergang ab 20 min vor bzw. nach dem geschätzten Wert (19 trifft die gerundeten Tabellen am besten)
   Alle Rechenwerte sind Stunden ab 0 Uhr UTC des Tages; die Uhrzeit entsteht erst bei der Ausgabe in der Zeitzone. */
export const NAMES = [['fajr', 'Fadschr'], ['sunrise', 'Sonnenaufgang'], ['dhuhr', 'Dhuhr'], ['asr', 'Asr'], ['maghrib', 'Maghrib'], ['isha', 'Ischa']];
export const LIMIT = { rule: 44.5, north: 60.2, south: -44.5 };
const R = Math.PI / 180, sin = (x) => Math.sin(x * R), cos = (x) => Math.cos(x * R), tan = (x) => Math.tan(x * R);
const dayNo = (iso) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
const mod = (a, n) => ((a % n) + n) % n;

/** Deklination und Zeitgleichung um 0 Uhr UTC (so rechnet auch die Diyanet-Tabelle). */
function sun(day) {
  const d = day + 2440587.5 - 2451545, g = 357.529 + 0.98560028 * d, q = 280.459 + 0.98564736 * d;
  const L = q + 1.915 * sin(g) + 0.02 * sin(2 * g), e = 23.439 - 0.00000036 * d;
  const ra = Math.atan2(cos(e) * sin(L), cos(L)) / R / 15;
  return { dec: Math.asin(sin(e) * sin(L)) / R, eq: mod(q / 15 - ra + 12, 24) - 12 };
}
function raw(day, lat, lon, ishaAngle) {
  const { dec, eq } = sun(day), noon = 12 - eq - lon / 15;
  const half = (alt) => { const x = (sin(alt) - sin(lat) * sin(dec)) / (cos(lat) * cos(dec)); return Math.abs(x) > 1 ? null : Math.acos(x) / R / 15; };
  const rim = half(-0.833), f = half(-18), i = half(-ishaAngle), a = half(Math.atan(1 / (1 + tan(Math.abs(lat - dec)))) / R);
  if (rim == null || a == null) return null;
  return { fajr: f == null ? null : noon - f, sunrise: noon - rim - 7 / 60, dhuhr: noon + 5 / 60, asr: noon + a + 4 / 60, maghrib: noon + rim + 7 / 60, isha: i == null ? null : noon + i };
}

const seasons = new Map();
/** Sommerregel eines Jahres: Stützpunkte für Übergang und Schätzung. */
function season(year, lat, lon) {
  const key = `${year}|${lat}|${lon}`; if (seasons.has(key)) return seasons.get(key);
  const at = (d) => raw(d, lat, lon, 16), jun21 = dayNo(`${year}-06-21`), first = dayNo(`${year}-03-01`), last = dayNo(`${year}-10-15`);
  const third = (d) => { const t = at(d); return (24 + t.fajr - t.maghrib) / 3; };
  const est = (d, dur) => { const t = at(d); return { isha: t.maghrib + dur, fajr: t.sunrise - dur * 18 / 16 }; };
  let from = jun21, to = jun21, ratio = null;
  if (at(jun21).fajr == null) {
    while (at(from).fajr == null) from--; while (at(to).fajr == null) to++; // letzter Tag mit und erster Tag wieder mit Fadschr
    const t = at(from); ratio = third(from) / (24 + t.sunrise - t.maghrib);
  }
  const mid = (d) => { const t = at(d); return est(d, ratio == null ? third(d) : ratio * (24 + t.sunrise - t.maghrib)); };
  const a = mid(from), b = mid(to), s = { from, to, mid, a, b, start: {}, end: {} };
  for (const [k, sign] of [['isha', 1], ['fajr', -1]]) {
    const over = (d, e) => { const v = at(d)[k]; return v == null || sign * (v - (e[k] - sign * 19 / 60)) > 0; };
    let x = from, y = to; while (x > first && over(x, a)) x--; while (y < last && over(y, b)) y++;
    s.start[k] = x < from ? { day: x, v: at(x)[k] } : null; s.end[k] = y > to ? { day: y, v: at(y)[k] } : null;
  }
  if (seasons.size > 12) seasons.clear();
  seasons.set(key, s); return s;
}

/** Zeiten eines Tages als Date-Objekte, oder null, wo die Regeln hier nicht gelten (Polarregionen). */
export function prayerTimes(iso, lat, lon, { ishaAngle = 17 } = {}) {
  if (!(lat <= LIMIT.north && lat >= LIMIT.south && Math.abs(lon) <= 180)) return null;
  const day = dayNo(iso), high = lat >= LIMIT.rule, t = raw(day, lat, lon, high ? 16 : ishaAngle);
  if (!t) return null;
  if (high) {
    const s = season(Number(iso.slice(0, 4)), lat, lon);
    for (const k of ['isha', 'fajr']) {
      const p = s.start[k], q = s.end[k];
      if (day >= s.from && day <= s.to) t[k] = s.mid(day)[k];
      else if (p && day > p.day && day < s.from) t[k] = p.v + (s.a[k] - p.v) * (day - p.day) / (s.from - p.day);
      else if (q && day < q.day && day > s.to) t[k] = s.b[k] + (q.v - s.b[k]) * (day - s.to) / (q.day - s.to);
    }
  }
  if (t.fajr == null || t.isha == null) return null;
  return Object.fromEntries(NAMES.map(([k]) => [k, new Date(day * 864e5 + Math.round(t[k] * 60) * 6e4)]));
}

/** Datum (YYYY-MM-DD) eines Zeitpunkts in einer Zeitzone. */
export const isoIn = (date, tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);

/** Nächstes Gebet ab `now`; auch über Mitternacht. Sonnenaufgang ist kein Gebet, beendet aber Fadschr. */
export function nextPrayer(now, tz, times) {
  const today = isoIn(now, tz), shift = (n) => new Date(Date.parse(today) + n * 864e5).toISOString().slice(0, 10);
  for (const iso of [shift(-1), today, shift(1)]) {
    const t = times(iso); if (!t) return null;
    for (const [k, name] of NAMES) if (k !== 'sunrise' && t[k] > now) return { key: k, name, at: t[k], iso, fajrUntil: k === 'dhuhr' && now < t.sunrise ? t.sunrise : null };
  }
  return null;
}

/* Auswahl für die Handeingabe: Name, Breite, Länge, Zeitzone, ggf. Ischa-Winkel. Eigene Orte kommen aus lifeos.json. */
const DE = 'Europe/Berlin', TR = 'Europe/Istanbul';
export const CITIES = [['Aachen', 50.78, 6.08, DE], ['Augsburg', 48.37, 10.9, DE], ['Berlin', 52.52, 13.41, DE], ['Bielefeld', 52.02, 8.53, DE], ['Bremen', 53.08, 8.8, DE], ['Dortmund', 51.51, 7.47, DE], ['Dresden', 51.05, 13.74, DE],
  ['Düsseldorf', 51.23, 6.78, DE], ['Essen', 51.46, 7.01, DE], ['Frankfurt am Main', 50.11, 8.68, DE], ['Freiburg', 48, 7.85, DE], ['Hamburg', 53.55, 9.99, DE], ['Hannover', 52.37, 9.73, DE], ['Karlsruhe', 49.01, 8.4, DE], ['Kiel', 54.32, 10.14, DE],
  ['Köln', 50.94, 6.96, DE], ['Leipzig', 51.34, 12.37, DE], ['Mannheim', 49.49, 8.47, DE], ['München', 48.14, 11.58, DE], ['Münster', 51.96, 7.63, DE], ['Nürnberg', 49.45, 11.08, DE], ['Stuttgart', 48.78, 9.18, DE],
  ['Amsterdam', 52.37, 4.9, 'Europe/Amsterdam'], ['Brüssel', 50.85, 4.35, 'Europe/Brussels'], ['Paris', 48.86, 2.35, 'Europe/Paris'], ['Wien', 48.21, 16.37, 'Europe/Vienna'], ['Zürich', 47.37, 8.54, 'Europe/Zurich'], ['Rom', 41.9, 12.5, 'Europe/Rome', 16],
  ['Ankara', 39.93, 32.86, TR, 17], ['Antalya', 36.9, 30.7, TR, 17], ['Istanbul', 41.01, 28.98, TR, 17], ['Izmir', 38.42, 27.14, TR, 17], ['Trabzon', 41, 39.72, TR, 17], ['Mekka', 21.42, 39.83, 'Asia/Riyadh', 17], ['Medina', 24.47, 39.61, 'Asia/Riyadh', 17]]
  .map(([name, lat, lon, tz, ishaAngle]) => ({ name, lat, lon, tz, ishaAngle }));
