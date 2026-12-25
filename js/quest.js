/* Questlog: was hinter einer Mission steckt. Reine Logik, alles stammt aus dem Vault: Lernplan, Klausurnotiz, Tracker, To-Do Liste.
   Fehlt eine Angabe, bleibt das Feld leer und die Ansicht lässt die Zeile weg. */
import { tables, plain, planFor, missionsFor, addDays, sameMission } from './vault.js';
import { splitNote } from './game.js';

const flat = (s) => String(s ?? '').replace(/\uFE0F/g, '');
const known = (s) => { const t = String(s ?? '').trim(); return /^\W*$/.test(plain(t)) || /^(noch )?(offen|unklar)\b/i.test(plain(t)) ? '' : t; };

/** Aus einer Klausurnotiz: Zeilen „**Name:** Text“ im ersten Kasten und die Tabelle „Info | Wert“. */
export function examInfo(text) {
  const box = {}, row = {}; if (!text) return { about: '', goal: '', time: '', place: '' };
  const lines = text.replace(/\r\n/g, '\n').split('\n'), from = lines.findIndex((l) => /^>\s*\[!/.test(l));
  for (let i = from + 1; from >= 0 && /^>/.test(lines[i] || ''); i++) { const m = /^>\s*\*\*([^*:]+):\*\*\s*(.+)$/.exec(lines[i]); if (m) box[m[1].trim()] ??= m[2].trim(); }
  const t = tables(text).find((x) => x.head[0] === 'Info' && x.head[1] === 'Wert');
  for (const r of t?.rows || []) row[plain(r[0])] ??= r[1] || '';
  const clock = /(\d{1,2}:\d{2})\s*[–-]\s*(\d{1,2}:\d{2})/.exec(row['Datum & Uhrzeit'] || '');
  return { about: [box['Worum es geht'], box.Klausurtyp, row.Prüfungsform, row.Format].map(known).find(Boolean) || '', goal: known(box.Ziel), time: clock ? `${clock[1]}–${clock[2]}` : '', place: plain(known(row.Ort)) };
}

/** Zu welcher Klausur gehört ein Text? Erst nach dem Symbol, dann nach Kurzname oder Name. */
export function examOf(text, exams, c = {}) {
  const t = flat(text), word = (n) => n && ` ${t.replace(/[^\p{L}\p{N}-]+/gu, ' ')} `.includes(` ${n.replace(/[^\p{L}\p{N}-]+/gu, ' ').trim()} `);
  return exams.find((e) => { const i = flat(c.examIcons?.[e.note]); return i && t.includes(i); }) || exams.find((e) => word(c.examShort?.[e.note]) || word(e.name)) || null;
}

/** An „ + “ trennen, aber nicht in Klammern und nicht vor Zahlen („Folien 03 + 04“ bleibt zusammen). */
function splitPlus(s) {
  const out = []; let depth = 0, cur = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '(') depth++; if (s[i] === ')') depth = Math.max(0, depth - 1);
    if (!depth && s.startsWith(' + ', i) && !/\d/.test(s[i + 3] || '')) { out.push(cur.trim()); cur = ''; i += 2; } else cur += s[i];
  }
  return [...out, cur.trim()].filter(Boolean);
}

/** Mission aus dem Lernplan zerlegen: „⚖️ Recht: A (a) + B“ → Titel „⚖️ Recht“, Ziele A und B. Die Klammer am Ende steht in note. */
export function missionParts(text, note = '') {
  const m = /^([^:(]{1,40}?)(?::| ⇒) (.+)$/.exec(text), title = m ? m[1].trim() : text;
  const goals = splitPlus(m ? m[2] : text).map((g) => { const [t, n] = splitNote(g); return { text: t, note: n }; });
  if (!note) return { title, goals, hint: '' };
  if (goals.length > 1 && !goals.some((g) => g.note)) return { title, goals, hint: note };
  if (!m && goals.length === 1) return { title, goals: [{ text: note, note: '' }], hint: '' };
  goals.at(-1).note = note; return { title, goals, hint: '' };
}

/** Nächster offener Schritt für eine Klausur aus Tagesplan und Fahrplänen. Der allgemeine Wochenrhythmus und der Klausurtag selbst zählen nicht. */
export function nextStep(plan, exam, today, c = {}, done = []) {
  for (let d = today, n = 0; d < exam.date && n < 200; d = addDays(d, 1), n++) {
    const p = planFor(plan, d); if (!p.main.length && !p.extra.length) continue;
    const hit = missionsFor(plan, d, d === today ? done : []).items.find((x) => !x.done && examOf(x.text, plan.exams, c) === exam); if (!hit) continue;
    const { title, goals, hint } = missionParts(hit.text, hit.note), own = goals.map((g) => g.text + (g.note ? ` (${g.note})` : '')).join(' + ');
    const name = title.replace(/^[\p{Extended_Pictographic}\uFE0F\s]+/u, ''), solo = title === hit.text;
    return { date: d, text: (!solo ? own : own === title ? name : `${name}: ${own}`) + (hint ? ` (${hint})` : '') };
  }
  return null;
}

/** Offene To-Dos, die auf die Klausurnotiz verweisen, ohne den Verweis am Ende. */
export const examTodos = (groups, note) => (note ? groups.flatMap((g) => g.items).filter((i) => i.includes(`[[${note}`)).map((i) => i.replace(/\s*\(\[\[[^\]]*\]\]\)\s*$/, '')) : []);
/** To-Do hinter einer Nebenmission: { item, group }. */
export function todoOf(groups, { text, ref }) {
  for (const group of groups) for (const item of group.items) if (ref ? item === ref : sameMission(item, text)) return { item, group };
  return null;
}
