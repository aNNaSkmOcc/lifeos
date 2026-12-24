/* Missionen und Pixelfigur: reine Logik.
   Hauptmissionen kommen aus dem Lernplan des Tages (missionsFor in vault.js), ob sie erfüllt sind, steht im Tagebuch.
   Nebenmissionen sind freiwillig. Geplante stehen je Tag in Nebenmissionen.md (sidePlan in vault.js), ohne Eintrag gibt es zwei Ideen.
   Selbst hinzugefügte und entfernte liegen in spiel.json neben lifeos.json, damit alle Geräte dasselbe zeigen.
   Bewusst ohne Punkte, Level oder Serien. Offene Nebenmissionen gelten nur für ihren Tag und verschwinden danach kommentarlos. */
import { FIGURES, COLORS } from './figures.js';

export class GameError extends Error {}
export function parseGame(text) { if (text == null) return {}; try { const g = JSON.parse(text); return g && typeof g === 'object' && !Array.isArray(g) ? g : {}; } catch { return {}; } }
export const MAX_SIDE = 3; // so viele Nebenmissionen dürfen gleichzeitig offen sein
/** Nebenmissionen von heute. „mission“ ist die Tagesmission früherer Versionen und zählt einfach mit. */
export function sideOf(game, today) {
  if (game.neben?.date === today && Array.isArray(game.neben.items)) return game.neben.items.filter((x) => x && typeof x.text === 'string' && x.text);
  const m = game.mission; return m?.date === today && m.text ? [{ text: m.text, ...(m.ref ? { ref: m.ref } : {}), ...(m.done ? { done: true } : {}) }] : [];
}
/** Geplante Nebenmissionen, die heute weggeklickt wurden. */
export const droppedOf = (game, today) => (game.neben?.date === today && Array.isArray(game.neben.weg) ? game.neben.weg : []);
/** Hat ein anderes Gerät schon einen späteren Tag begonnen? Dann darf eine verspätete Eingabe ihn nicht überschreiben. */
export const isPast = (game, date) => [game.neben?.date, game.mission?.date].some((x) => x > date);
/** Eintrag unter „Erledigt“ ohne Zielscheibe und angehängten Notiz-Link. */
export const doneText = (s) => String(s ?? '').replace(/^🎯\s*/u, '').replace(/\s*\(\[\[[^\]]*\]\]\)$/, '').trim();
export const cleanMission = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 160);

/** Änderung an spiel.json. Unlesbare Datei nie überschreiben. */
export function editGame(text, fn) {
  let g = {}; if (text != null && text.trim()) { try { g = JSON.parse(text); } catch { throw new GameError('spiel.json ist nicht lesbar'); } }
  fn(g); return `${JSON.stringify(g, null, 2)}\n`;
}

/** „(Ferien) Block 3 h: Recht …“ → „Recht …“: eine Mission braucht nur die Sache selbst. */
export const bare = (s) => { const t = s.replace(/^\([^)]*\)\s*/, '').replace(/^(\d+\s+)?Bl(ock|öcke)\s[^:]{1,20}:\s*/i, '').replace(/^(danach|dann)\s+/i, '').trim(); return t || s; };
/** Klammer am Ende abtrennen: „Folien 03 (falls …)“ → [„Folien 03“, „falls …“]. */
export function splitNote(s) {
  const t = String(s ?? '').trim(); if (!t.endsWith(')')) return [t, ''];
  for (let i = t.length - 1, depth = 0; i >= 0; i--) { if (t[i] === ')') depth++; if (t[i] === '(' && --depth === 0) { const head = t.slice(0, i).trim(); return head ? [head, t.slice(i + 1, -1).trim()] : [t, '']; } }
  return [t, ''];
}
export const isFree = (s) => /^(\([^)]*\)\s*)?(abends?\s+)?frei\b/i.test(s);

const IDEAS = ['Spaziergang ohne Handy', 'Jemanden anrufen', '10 Minuten Stille', 'Zimmer aufräumen', 'Etwas Gutes kochen', 'Ein paar Seiten lesen'];
/** Zwei Ideen für Tage, an denen nichts geplant ist. */
export const dailyIdeas = (day) => [IDEAS[day % 3], IDEAS[3 + (day % 3)]];
/** Kleine Ideen, jeden Tag andere, und Aufgaben aus der To-Do Liste. skip: was heute schon gewählt oder erledigt ist. */
export function suggestions(todos, day = 0, skip = () => false, max = 3) {
  return { ideas: IDEAS.map((_, i) => IDEAS[(i + day) % IDEAS.length]).filter((t) => !skip(t)).slice(0, max), todos: todos.filter((t) => !skip(t.text)).slice(0, max).map((t) => ({ text: cleanMission(t.text), ref: t.item })) };
}

const SPORT = /training|gym|sport|krafttrain|beinpresse|joggen|laufen|spazier|schwimm|fußball/i;
const STUDY = /klausur|lern|recht\b|bauko|wasserbau|umwelttechnik|\bcad\b|folien|\bvl\b|übung|skript|karten|remnote|rechn|statik|stahlbau|massivbau|holzbau|büro|bemess/i;
/** Welche Szene passt? Immer freundlich, nie als Bewertung. fresh: gerade eben erfüllt, done: für heute alles geschafft. */
export function sceneFor({ mission = null, fresh = false, done = false, training = false, exam = false, free = false, hour = 12 }) {
  if (fresh) return 'jubel'; if (training) return 'training';
  if (hour >= 22 || hour < 5) return 'pause';
  if (exam) return 'klausur'; if (done) return 'jubel';
  if (mission) return SPORT.test(mission) ? 'training' : STUDY.test(mission) ? 'lernen' : 'alltag';
  return free ? 'pause' : 'alltag';
}

/** Fortschritt eines Kapitels (Klausur): Mittel der vorhandenen Tracker, null ohne Tracker. */
export const missionProgress = (bars) => (bars.length ? bars.reduce((n, b) => n + Math.min(1, b.done / b.total), 0) / bars.length : null);

/* Aussehen: Schlüssel → [Beschriftung, { Wert: Name }]. Farben und Figuren stehen in figures.js. */
const NAMES = { hell: 'Hell', mittel: 'Mittel', oliv: 'Oliv', braun: 'Braun', dunkel: 'Dunkel', schwarz: 'Schwarz', dunkelbraun: 'Dunkelbraun', rotbraun: 'Rotbraun', blond: 'Blond', grau: 'Grau', rost: 'Rost', gruen: 'Grün', blau: 'Blau', creme: 'Creme', lila: 'Lila', jeans: 'Jeans', beige: 'Beige' };
const options = (o) => Object.fromEntries(Object.keys(o).map((k) => [k, NAMES[k] || k]));
export const LOOK = { figur: ['Figur', Object.fromEntries(Object.entries(FIGURES).map(([k, f]) => [k, f.name]))], haut: ['Haut', options(COLORS.haut)], haarfarbe: ['Haarfarbe', options(COLORS.haarfarbe)], oberteil: ['Oberteil', options(COLORS.oberteil)], hose: ['Hose', options(COLORS.hose)] };
const known = (k, x) => typeof x === 'string' && Object.hasOwn(LOOK[k][1], x);
/** Aussehen aus spiel.json. Unbekanntes fällt auf die Vorgabe der gewählten Figur zurück. */
export function lookOf(game) {
  const own = game.figur || {}, figur = known('figur', own.figur) ? own.figur : Object.keys(FIGURES)[0];
  return { figur, ...Object.fromEntries(Object.entries(FIGURES[figur].look).map(([k, d]) => [k, known(k, own[k]) ? own[k] : d])) };
}
