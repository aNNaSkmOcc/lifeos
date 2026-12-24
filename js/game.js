/* Tagesmission und Minifigur: reine Logik. Gespeichert in spiel.json neben lifeos.json, damit alle Geräte dasselbe zeigen.
   Bewusst ohne Punkte, Level oder Serien. Eine Mission gilt nur für ihren Tag und verschwindet danach kommentarlos.
   Es gibt immer nur eine offene Mission. Nach dem Erfüllen ist freiwillig eine weitere möglich, die erfüllte steht dann schon im Tagebuch. */
import { FIGURES, COLORS } from './figures.js';

export class GameError extends Error {}
export function parseGame(text) { if (text == null) return {}; try { const g = JSON.parse(text); return g && typeof g === 'object' && !Array.isArray(g) ? g : {}; } catch { return {}; } }
/** Mission von heute oder null. Alte Missionen gibt es für die App nicht mehr. */
export const missionOf = (game, today) => (game.mission?.date === today && game.mission.text ? game.mission : null);
/** Eintrag unter „Erledigt“ ohne Zielscheibe und angehängten Notiz-Link. */
export const doneText = (s) => String(s ?? '').replace(/^🎯\s*/u, '').replace(/\s*\(\[\[[^\]]*\]\]\)$/, '').trim();
export const cleanMission = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 160);

/** Änderung an spiel.json. Unlesbare Datei nie überschreiben. */
export function editGame(text, fn) {
  let g = {}; if (text != null && text.trim()) { try { g = JSON.parse(text); } catch { throw new GameError('spiel.json ist nicht lesbar'); } }
  fn(g); return `${JSON.stringify(g, null, 2)}\n`;
}

/** „(Ferien) Block 3 h: Recht …“ → „Recht …“: eine Mission braucht nur die Sache selbst. */
const bare = (s) => { const t = s.replace(/^\([^)]*\)\s*/, '').replace(/^Block\s[^:]{1,20}:\s*/i, '').replace(/^(danach|dann)\s+/i, ''); return t || s; };
/** Vorschläge aus Lernplan und To-Dos, ohne Pausen und Doppeltes. */
export function suggestions(steps, todos, max = 3, isDone = () => false) {
  const plan = steps.map(cleanMission).filter((s) => s && !/^(\(.*\)\s*)?(abend\s+)?frei\b/i.test(s)).map((s) => ({ text: bare(s), from: 'plan' })).filter((s) => !isDone(s.text)).slice(0, max);
  return [...plan, ...todos.filter((t) => !isDone(t.text)).slice(0, max).map((t) => ({ text: cleanMission(t.text), ref: t.item, from: 'todo' }))];
}

const SPORT = /training|gym|sport|krafttrain|beinpresse|joggen|laufen|spazier|schwimm|fußball/i;
const STUDY = /klausur|lern|recht\b|bauko|wasserbau|umwelttechnik|\bcad\b|folien|\bvl\b|übung|skript|karten|remnote|rechn|statik|stahlbau|massivbau|holzbau|büro|bemess/i;
/** Welche Szene passt? Immer freundlich, nie als Bewertung. */
export function sceneFor({ mission = null, done = false, training = false, exam = false, plan = '', hour = 12 }) {
  if (done) return 'jubel'; if (training) return 'training'; if (exam) return 'klausur';
  if (mission) return SPORT.test(mission) ? 'training' : STUDY.test(mission) ? 'lernen' : 'alltag';
  if (hour >= 22 || hour < 5 || /^\W*(\(.*?\)\s*)?frei\b/i.test(plan)) return 'pause';
  return plan ? 'lernen' : 'alltag';
}

/** Fortschritt einer Hauptmission: Mittel der vorhandenen Tracker, null ohne Tracker. */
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
