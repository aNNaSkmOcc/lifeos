/* Reine Funktionen: Vault-Markdown lesen und gezielt ändern. Kein DOM, kein Netz.
   Regel für alle Änderungen: Wird die erwartete Stelle nicht gefunden, bricht die Funktion ab,
   statt zu raten. So kann keine Notiz beschädigt werden. */

import { editGame, parseGame, sideOf, droppedOf, isPast, cleanMission, doneText, bare, splitNote, isFree, GameError, LOOK } from './game.js';

export class VaultError extends Error {}

const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const DAYS = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
export const EMPTY_GROUP = '*Aktuell keine offenen Punkte.*';

/* ---------- Datum ---------- */
export const isoDate = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const fromIso = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (iso, n) => { const d = fromIso(iso); d.setDate(d.getDate() + n); return isoDate(d); };
export const daysBetween = (a, b) => Math.round((fromIso(b) - fromIso(a)) / 864e5);
export const weekday = (iso) => DAYS[fromIso(iso).getDay()];
export const monthName = (iso) => MONTHS[fromIso(iso).getMonth()];

/* ---------- Text-Helfer ---------- */
function edit(text, fn) {
  const crlf = text.includes('\r\n');
  const out = fn(text.replace(/\r\n/g, '\n').split('\n')).join('\n');
  return crlf ? out.replace(/\n/g, '\r\n') : out;
}
const linesOf = (text) => text.replace(/\r\n/g, '\n').split('\n');
const oneLine = (s) => String(s).replace(/\s+/g, ' ').trim();
const headingLevel = (l) => { const m = /^(#{1,6})\s/.exec(l); return m ? m[1].length : 0; };

/** Bereich unter einer Überschrift: [erste Zeile danach, Ende). anyLevel: endet an jeder Überschrift. */
function section(lines, test, { from = 0, anyLevel = false } = {}) {
  for (let i = from; i < lines.length; i++) {
    const lvl = headingLevel(lines[i]);
    if (!lvl || !test(lines[i])) continue;
    let end = i + 1;
    while (end < lines.length) {
      const l = headingLevel(lines[end]);
      if ((l && (anyLevel || l <= lvl)) || /^---\s*$/.test(lines[end])) break;
      end++;
    }
    return { head: i, start: i + 1, end };
  }
  return null;
}
const lastFilled = (lines, start, end) => { let i = end; while (i > start && !lines[i - 1].trim()) i--; return i; };

/** Tabellenzeile teilen, ohne [[Link|Alias]] und \| zu zerschneiden. */
export function splitRow(line) {
  const s = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  const cells = []; let cur = '', link = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && s[i + 1] === '|') { cur += '\\|'; i++; continue; }
    if (s.startsWith('[[', i)) { link++; cur += '[['; i++; continue; }
    if (s.startsWith(']]', i) && link) { link--; cur += ']]'; i++; continue; }
    if (s[i] === '|' && !link) { cells.push(cur.trim()); cur = ''; continue; }
    cur += s[i];
  }
  cells.push(cur.trim());
  return cells;
}

export const plain = (s) => String(s ?? '')
  .replace(/!?\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2').replace(/!?\[\[([^\]]+)\]\]/g, (_, n) => n.split('/').pop().replace(/#.*/, ''))
  .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/(\*\*|__|~~|==|`)/g, '').trim();

/** An " · " trennen, aber nicht innerhalb von Klammern. */
export function splitSteps(s) {
  const out = []; let depth = 0, cur = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '(') depth++;
    if (s[i] === ')') depth = Math.max(0, depth - 1);
    if (!depth && s.startsWith(' · ', i)) { out.push(cur.trim()); cur = ''; i += 2; continue; }
    cur += s[i];
  }
  out.push(cur.trim());
  return out.filter(Boolean);
}

export const parseNumber = (s) => { const m = /-?(?:\d{1,3}(?:\.\d{3})+|\d+)/.exec(s || ''); return m ? Number(m[0].replace(/\./g, '')) : null; };
export const fmtNumber = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/* ---------- To-Do Liste ---------- */
export function parseTodos(text) {
  const groups = []; let g = null;
  for (const l of linesOf(text)) {
    const lvl = headingLevel(l);
    if (lvl >= 2) {
      const raw = l.replace(/^#+\s+/, '').trim();
      g = { key: l.trim(), level: lvl, title: plain(raw), link: (/\[\[([^\]|]+)/.exec(raw) || [])[1] || null, items: [] };
      groups.push(g);
    } else if (g) {
      const m = /^- \[ \] (.+)$/.exec(l);
      if (m) g.items.push(m[1].trim());
    }
  }
  // Reine Sammelüberschriften (## Projekte / ## Bereiche) ohne eigene Punkte ausblenden
  return groups.filter((x, i) => x.items.length || !(groups[i + 1] && groups[i + 1].level > x.level));
}

function todoRemove(text, item) {
  let found = null;
  const out = edit(text, (lines) => {
    const i = lines.findIndex((l) => { const m = /^- \[ \] (.+)$/.exec(l); return m && m[1].trim() === item; });
    if (i < 0) return lines;
    let j = i + 1;
    while (j < lines.length && /^\s+\S/.test(lines[j])) j++;
    let head = i; while (head >= 0 && !headingLevel(lines[head])) head--;
    const title = head >= 0 ? lines[head] : '';
    found = { children: lines.slice(i + 1, j), link: (/\[\[([^\]|]+)/.exec(title) || [])[1] || null };
    lines.splice(i, j - i);
    if (head >= 0) {
      const s = section(lines, (l) => l === title, { anyLevel: true });
      if (!lines.slice(s.start, s.end).some((l) => l.trim())) {
        lines.splice(s.start, s.end - s.start, EMPTY_GROUP, '');
      }
    }
    return lines;
  });
  return { text: out, found };
}

function todoAdd(text, groupKey, item) {
  return edit(text, (lines) => {
    const s = section(lines, (l) => l.trim() === groupKey, { anyLevel: true });
    if (!s) throw new VaultError(`Gruppe „${plain(groupKey.replace(/^#+\s*/, ''))}“ fehlt in der To-Do Liste`);
    const body = lines.slice(s.start, s.end).filter((l) => !/^(-\s+|\*)?aktuell keine offenen? /i.test(l.trim()));
    const at = lastFilled(body, 0, body.length);
    body.splice(at, 0, ...(at === 0 && /^## /.test(groupKey) ? [''] : []), `- [ ] ${item}`);
    if (body[body.length - 1]?.trim()) body.push('');
    lines.splice(s.start, s.end - s.start, ...body);
    return lines;
  });
}

/* ---------- Brain Dump ---------- */
function brainAdd(text, thought) {
  return edit(text, (lines) => {
    const t = String(thought).replace(/\r/g, '').split('\n').map((l) => l.trim()).filter(Boolean);
    const end = lastFilled(lines, 0, lines.length);
    const kept = lines.slice(0, end);
    const listItem = /^(- |\s+\S)/.test(kept[kept.length - 1] || '');
    return [...kept, ...(listItem ? [] : ['']), ...t.map((l, i) => (i ? '  ' : '- ') + l), ''];
  });
}

/* ---------- Tagebuch ---------- */
export function diaryPath(dir, iso) {
  return `${dir}/${iso.slice(0, 4)}/${iso.slice(5, 7)}-${monthName(iso)}/${iso}.md`;
}
const isBlankItem = (l) => /^-\s*(\[[ xX]?\])?\s*(-|–|\[[^\]]*\])?\s*$/.test(l) && !/\[\[/.test(l);

export function parseDiary(text) {
  if (!text) return null;
  const lines = linesOf(text);
  const cells = (name) => { const l = lines.find((x) => x.startsWith('|') && x.includes(`**${name}**`)); return l ? splitRow(l) : []; };
  const sec = (re) => { const s = section(lines, (l) => re.test(l), { anyLevel: true }); return s ? lines.slice(s.start, s.end) : []; };
  const mealAt = lines.findIndex((l) => /^\*\*Mahlzeiten:\*\*/.test(l));
  const meals = [];
  if (mealAt >= 0) for (let i = mealAt + 1; i < lines.length && /^\s*-/.test(lines[i]); i++) if (!isBlankItem(lines[i].trim())) meals.push(lines[i].trim().slice(2));
  const training = (/^\*\*Trainingstyp:\*\*\s*(.*)$/m.exec(text.replace(/\r/g, '')) || [])[1] || '';
  return {
    goal: parseNumber(cells('Kalorienziel')[1]),
    eaten: parseNumber(cells('Konsumiert')[1]),
    meals,
    supplements: sec(/Supplements/).map((l) => /^- \[([ xX])\] (.+)$/.exec(l)).filter(Boolean).map((m) => ({ on: m[1] !== ' ', raw: m[2].trim(), name: plain(m[2]) })),
    done: sec(/Erledigt/).filter((l) => /^- \[[xX]\] /.test(l) && !isBlankItem(l)).map((l) => l.slice(6).trim()),
    training: /^[-–]?$/.test(training.trim()) ? '' : training.trim()
  };
}

function diaryDone(text, item, children = []) {
  return edit(text, (lines) => {
    const s = section(lines, (l) => /^###\s.*Erledigt/.test(l), { anyLevel: true });
    if (!s) throw new VaultError('Abschnitt „Erledigt“ fehlt auf der Tagesseite');
    const body = lines.slice(s.start, s.end).filter((l) => !isBlankItem(l.trim()) || !l.trim());
    const at = lastFilled(body, 0, body.length);
    body.splice(at, 0, `- [x] ${item}`, ...children);
    if (body[body.length - 1]?.trim()) body.push('');
    lines.splice(s.start, s.end - s.start, ...body);
    return lines;
  });
}

function supplementSet(text, raw, on) {
  return edit(text, (lines) => {
    const s = section(lines, (l) => /^###\s.*Supplements/.test(l), { anyLevel: true });
    const i = s ? lines.findIndex((l, n) => n >= s.start && n < s.end && /^- \[[ xX]\] /.test(l) && l.slice(6).trim() === raw) : -1;
    if (i < 0) throw new VaultError(`„${plain(raw)}“ steht nicht auf der Tagesseite`);
    lines[i] = `- [${on ? 'x' : ' '}] ${lines[i].slice(6)}`;
    return lines;
  });
}

function mealAdd(text, meal, kcal) {
  return edit(text, (lines) => {
    const h = lines.findIndex((l) => /^\*\*Mahlzeiten:\*\*/.test(l));
    if (h < 0) throw new VaultError('Abschnitt „Mahlzeiten“ fehlt auf der Tagesseite');
    let end = h + 1; while (end < lines.length && /^\s*-/.test(lines[end])) end++;
    const list = lines.slice(h + 1, end).filter((l) => !isBlankItem(l.trim()));
    list.push(`- ${meal}${kcal ? ` ≈ ${fmtNumber(kcal)} kcal` : ''}`);
    lines.splice(h + 1, end - h - 1, ...list);
    if (!kcal) return lines;

    // Summen nur anfassen, wenn dort ein Platzhalter oder eine lesbare Zahl steht
    const bump = (v, n) => {
      if (/^\s*[-–]?\s*$/.test(v)) return `~${fmtNumber(n)} kcal`;
      const old = parseNumber(v); if (old == null) return v;
      return v.replace(/-?(?:\d{1,3}(?:\.\d{3})+|\d+)/, fmtNumber(old + n));
    };
    const row = (name) => lines.findIndex((l) => l.startsWith('|') && l.includes(`**${name}**`));
    const setCell = (i, v) => { const c = splitRow(lines[i]); c[1] = v; lines[i] = `| ${c.map((x) => x || '-').join(' | ')} |`; };
    const g = lines.findIndex((l) => /^\*\*Gesamtkalorien:\*\*/.test(l));
    if (g >= 0) lines[g] = `**Gesamtkalorien:** ${bump(lines[g].replace(/^\*\*Gesamtkalorien:\*\*\s*/, ''), kcal)}`;
    const k = row('Konsumiert'), u = row('Übrig'), z = row('Kalorienziel');
    if (k >= 0) {
      setCell(k, bump(splitRow(lines[k])[1], kcal));
      const goal = z >= 0 ? parseNumber(splitRow(lines[z])[1]) : null, eaten = parseNumber(splitRow(lines[k])[1]);
      if (u >= 0 && goal != null && eaten != null) setCell(u, `~${fmtNumber(goal - eaten)} kcal`);
    }
    return lines;
  });
}

function indexAdd(text, iso) {
  const y = iso.slice(0, 4), folder = `${y}/${iso.slice(5, 7)}-${monthName(iso)}`;
  return edit(text, (lines) => {
    if (lines.some((l) => l.includes(`[[${folder}/${iso}|`))) return lines;
    const entry = `- **[[${folder}/${iso}|${iso}]]** - ${weekday(iso)} ← Aktuell`;
    const out = lines.map((l) => (/^- \*\*\[\[/.test(l) ? l.replace(/\s*← Aktuell\s*$/, '') : l));
    const m = out.findIndex((l) => l.startsWith(`### [[${folder}|`));
    if (m >= 0) { out.splice(m + 1, 0, entry); return out; }
    const month = [`### [[${folder}|${monthName(iso)} ${y}]]`, entry, ''];
    const yr = out.findIndex((l) => l.trim() === `## ${y}`);
    if (yr >= 0) { out.splice(yr + 1, 0, '', ...month.slice(0, 2)); return out; }
    const first = out.findIndex((l) => /^## \d{4}\s*$/.test(l));
    if (first < 0) throw new VaultError('Jahresliste im Tagebuch-Index nicht gefunden');
    out.splice(first, 0, `## ${y}`, '', ...month);
    return out;
  });
}

/* ---------- Änderungen (Ops) ----------
   Eine Op beschreibt die Absicht („To-Do X abhaken“), nicht den neuen Dateiinhalt. Sie wird immer auf
   den neuesten Stand angewendet, deshalb überschreibt sie nichts, was woanders geändert wurde. */
const sessionPaths = (op, cfg) => ['', '-2', '-3'].map((x) => `${cfg.training}/Einheiten/${op.session.file.replace(/\.json$/, `${x}.json`)}`);

export function opPaths(op, cfg) {
  if (op.type === 'training.save') return sessionPaths(op, cfg);
  const day = op.date ? [diaryPath(cfg.diaryDir, op.date), cfg.diaryIndex, cfg.diaryTemplate] : [];
  if (op.type === 'todo.done') return [cfg.todo, cfg.game, ...day];
  if (op.type === 'main.done') return day;
  if (op.type === 'side.done' || op.type === 'mission.done') return [cfg.todo, cfg.game, ...day];
  if (['side.add', 'side.drop', 'mission.set', 'figure.set'].includes(op.type)) return [cfg.game];
  if (op.type === 'todo.add') return [cfg.todo];
  if (op.type === 'brain.add') return [cfg.brainDump];
  if (op.type === 'supp.set' || op.type === 'meal.add') return day;
  throw new VaultError(`Unbekannte Änderung: ${op.type}`);
}

/** Der Kern einer Mission, ohne Zielscheibe, Notiz-Link, „Block 3 h:“ und Klammer am Ende. */
const core = (s) => splitNote(bare(plain(doneText(s))))[0];
/** Steht genau diese Mission schon da? Nur ganze Einträge zählen, „Recht“ ist nicht „Recht: Folien 03“. */
export const sameMission = (entry, text) => core(entry) === core(text);

/** files: Map Pfad → Text (undefined = gibt es nicht). Ändert die Map, gibt einen Hinweis oder null zurück. */
export function applyOp(files, op, cfg) {
  const need = (p) => { const t = files.get(p); if (t == null) throw new VaultError(`${p} nicht gefunden`); return t; };
  const day = () => {
    const p = diaryPath(cfg.diaryDir, op.date);
    if (files.get(p) == null) {
      files.set(p, need(cfg.diaryTemplate).replaceAll('{{date}}', op.date));
      files.set(cfg.diaryIndex, indexAdd(need(cfg.diaryIndex), op.date));
    }
    return p;
  };
  const game = (fn) => { try { files.set(cfg.game, editGame(files.get(cfg.game), fn)); } catch (e) { throw e instanceof GameError ? new VaultError(e.message) : e; } };
  const side = (fn, drop = []) => { const now = parseGame(files.get(cfg.game)); if (isPast(now, op.date)) return; game((g) => { const items = fn(sideOf(g, op.date)), weg = [...droppedOf(g, op.date), ...drop]; delete g.mission; if (items.length || weg.length) g.neben = { date: op.date, items, ...(weg.length ? { weg } : {}) }; else delete g.neben; }); };
  const listed = (text) => (parseDiary(files.get(diaryPath(cfg.diaryDir, op.date)))?.done || []).some((x) => sameMission(x, text));
  switch (op.type) {
    case 'mission.set': // Tagesmission früherer Versionen, kann noch in der Warteschlange stehen
      if (isPast(parseGame(files.get(cfg.game)), op.date)) return null;
      game((g) => { if (g.mission && !g.mission.done) delete g.mission; });
      return op.text ? applyOp(files, { ...op, type: 'side.add' }, cfg) : null;
    case 'side.add': {
      const text = cleanMission(op.text), g = parseGame(files.get(cfg.game)); if (!text || isPast(g, op.date)) return null;
      if (sideOf(g, op.date).some((x) => !x.done && x.text === text)) return 'Nebenmission gibt es schon';
      side((items) => [...items, { text, ...(op.ref ? { ref: op.ref } : {}) }]); return null;
    }
    case 'side.drop': side((items) => { const i = items.findIndex((x) => !x.done && x.text === op.text); return items.filter((_, n) => n !== i); }, op.planned && !droppedOf(parseGame(files.get(cfg.game)), op.date).includes(op.text) ? [op.text] : []); return null;
    case 'main.done': {
      if (listed(op.text)) return 'Mission war schon erfüllt';
      const p = day(); files.set(p, diaryDone(files.get(p), `🎯 ${cleanMission(op.text)}`)); return null;
    }
    case 'mission.done': case 'side.done': {
      const now = sideOf(parseGame(files.get(cfg.game)), op.date), at = now.findIndex((x) => !x.done && x.text === op.text);
      if (at < 0 && now.some((x) => x.text === op.text)) return 'Mission war schon erfüllt';
      const r = op.ref ? todoRemove(need(cfg.todo), op.ref) : { found: null }, item = r.found ? op.ref : op.text, link = r.found?.link && !/\[\[/.test(item) ? ` ([[${r.found.link}]])` : '';
      if (at >= 0) side((items) => items.map((x, i) => (i === at ? { ...x, done: true } : x)));
      if (r.found || (at >= 0 && !op.ref) || !listed(op.text)) { const p = day(); files.set(p, diaryDone(files.get(p), `🎯 ${item}${link}`, r.found?.children)); }
      if (r.found) files.set(cfg.todo, r.text);
      return null;
    }
    case 'figure.set': if (!Object.hasOwn(LOOK, op.key) || !Object.hasOwn(LOOK[op.key][1], op.value)) throw new VaultError('Unbekannte Einstellung der Figur'); game((g) => { g.figur = op.key === 'figur' ? { figur: op.value } : { ...g.figur, [op.key]: op.value }; }); return null; // andere Figur: ihre eigenen Farben
    case 'training.save': {
      // Dieselbe Einheit (gleicher Start) nie doppelt, eine fremde Datei nie überschreiben
      const paths = sessionPaths(op, cfg), same = (p) => { try { return JSON.parse(files.get(p)).startedAt === op.session.startedAt; } catch { return false; } };
      if (paths.some(same)) return 'Einheit war schon gespeichert';
      const p = paths.find((x) => files.get(x) == null); if (!p) throw new VaultError('Kein freier Dateiname für die Einheit');
      files.set(p, `${JSON.stringify({ ...op.session, file: p.split('/').pop() }, null, 2)}\n`); return null;
    }
    case 'todo.done': {
      const r = todoRemove(need(cfg.todo), op.item);
      if (!r.found) return 'To-Do war schon weg';
      const link = !/\[\[/.test(op.item) && r.found.link ? ` ([[${r.found.link}]])` : '';
      const p = day();
      files.set(p, diaryDone(files.get(p), op.item + link, r.found.children));
      files.set(cfg.todo, r.text);
      if (sideOf(parseGame(files.get(cfg.game)), op.date).some((x) => !x.done && x.ref === op.item)) side((items) => items.map((x) => (x.ref === op.item ? { ...x, done: true } : x))); // Nebenmission gleich mit erfüllt
      return null;
    }
    case 'todo.add': files.set(cfg.todo, todoAdd(need(cfg.todo), op.group, oneLine(op.text))); return null;
    case 'brain.add': files.set(cfg.brainDump, brainAdd(need(cfg.brainDump), op.text)); return null;
    case 'supp.set': { const p = day(); files.set(p, supplementSet(files.get(p), op.raw, op.on)); return null; }
    case 'meal.add': { const p = day(); files.set(p, mealAdd(files.get(p), oneLine(op.text), op.kcal || 0)); return null; }
    default: throw new VaultError(`Unbekannte Änderung: ${op.type}`);
  }
}

/* ---------- Lernplan ---------- */
export function tables(text) {
  const out = []; let heading = '', callout = '', t = null, prev = null;
  for (const raw of linesOf(text)) {
    const quoted = /^>/.test(raw), l = raw.replace(/^>\s?/, '');
    if (!quoted) callout = '';
    const c = quoted && /^\[!\w+\][+-]?\s*(.*)$/.exec(l); if (c) callout = c[1];
    if (headingLevel(l)) heading = plain(l.replace(/^#+\s+/, ''));
    if (l.trim().startsWith('|')) {
      if (/^\|[\s:|-]+\|?\s*$/.test(l.trim()) && prev) { t = { heading, callout, head: splitRow(prev).map(plain), rows: [] }; out.push(t); }
      else if (t) t.rows.push(splitRow(l));
      prev = l;
    } else { t = null; prev = null; }
  }
  return out;
}

/** Datum(sbereich) aus „Do 24.12. – Sa 26.12.“, „30.11.–06.12.“, „Weihnachten (…, Mi 30.12.)“. Jahr = das nächstliegende. */
export function dateRange(cell, today) {
  const s = cell.replace(/~~.*?~~/g, '');
  if (/^\s*\**ab\b/i.test(s)) return null;
  const year = Number(today.slice(0, 4));
  const ds = [...s.matchAll(/(\d{1,2})\.(\d{1,2})\.(\d{4})?/g)].map((m) => {
    const mk = (y) => `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    return m[3] ? mk(m[3]) : [year - 1, year, year + 1].map(mk).sort((a, b) => Math.abs(daysBetween(today, a)) - Math.abs(daysBetween(today, b)))[0];
  });
  if (!ds.length) return null;
  const from = ds[0], to = ds[1] && ds[1] >= from ? ds[1] : from;
  return { from, to, days: daysBetween(from, to) + 1, isDay: /^\W*(Mo|Di|Mi|Do|Fr|Sa|So)\b/.test(plain(s)) || daysBetween(from, to) < 5 };
}

export function parsePlan(text, today) {
  const isStatus = (h) => /^(✅|Status|Stand.*)$/.test(h);
  const plan = { exams: [], days: [], weeks: [], rhythm: {}, daily: '' };
  for (const t of tables(text)) {
    const h0 = t.head[0];
    if (/^Datum$/.test(h0) && /^Klausur/.test(t.head[1] || '')) {
      for (const r of t.rows) {
        const d = dateRange(r[0], today); if (!d) continue;
        plan.exams.push({ date: d.from, note: (/\[\[([^\]|]+)/.exec(r[1]) || [])[1] || null, name: plain(r[1]).replace(/\s*\(.*$/, '').replace(/^Klausur /, ''), time: (/(\d{1,2}(?::\d{2})?[–-]\d{1,2}(?::\d{2})?)\s*Uhr/.exec(r[1]) || [])[1] || '' });
      }
      continue;
    }
    const cols = t.head.map((h, i) => ({ h, i })).slice(1);
    const status = cols.find((c) => isStatus(c.h));
    const body = cols.filter((c) => !isStatus(c.h));
    for (const r of t.rows) {
      const parts = body.map((c) => ({ label: c.h, text: r[c.i] || '' })).filter((p) => p.text && !/^[-–]$/.test(p.text));
      const wd = /^\**(Mo|Di|Mi|Do|Fr|Sa|So)\**$/.exec(r[0]);
      if (wd && h0 === 'Tag') { plan.rhythm[wd[1]] = parts; continue; }
      if (/^täglich$/i.test(plain(r[0]))) { plan.daily = plain([parts.at(-1)?.text, parts.length > 1 ? parts[0].text : ''].filter(Boolean).join(', ')); continue; }
      const d = dateRange(r[0], today); if (!d) continue;
      const st = status ? r[status.i] || '' : '';
      const row = { ...d, label: plain(r[0]), source: t.callout || t.heading, main: body.some((c) => c.h === 'Plan'), parts, done: st.startsWith('✅'), note: /^[-–]?$/.test(st) ? '' : st };
      (d.isDay ? plan.days : plan.weeks).push(row);
    }
  }
  plan.exams.sort((a, b) => a.date.localeCompare(b.date));
  return plan;
}

export function planFor(plan, iso) {
  const hit = (r) => r.from <= iso && iso <= r.to;
  const rows = plan.days.filter(hit);
  return {
    main: rows.filter((r) => r.main), extra: rows.filter((r) => !r.main), weeks: plan.weeks.filter(hit),
    rhythm: plan.rhythm[['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][fromIso(iso).getDay()]] || []
  };
}

/** Hauptmissionen eines Tages aus dem Lernplan: { free, items: [{ text, note, done }] }.
    Der Tagesplan geht vor, sonst gilt die Zeile „Fach“ aus dem Wochenrhythmus. Steht dort nur „Kapitel-Slot“ oder „CAD“,
    kommt der genaue Inhalt aus dem jeweiligen Fahrplan. done: Einträge unter „Erledigt“ auf der Tagesseite. */
export function missionsFor(plan, iso, done = []) {
  const p = planFor(plan, iso), split = (parts) => parts.flatMap((x) => splitSteps(x.text)).map(plain).filter(Boolean);
  const rows = p.main.length ? p.main.map((r) => ({ done: r.done, steps: split(r.parts) })) : [{ done: false, steps: split(p.rhythm.filter((x) => /^Fach/i.test(x.label))) }];
  const open = rows.filter((r) => r.steps.length && !isFree(r.steps[0]));
  if (p.main.length && !open.length) return { free: true, items: [] };
  const items = open.flatMap((r) => r.steps.filter((s) => !isFree(s)).map((s) => ({ raw: s, done: r.done })));
  for (const r of p.extra) {
    const steps = split(r.parts).filter((s) => !isFree(s)); if (!steps.length) continue;
    const kind = [/Kapitel-?Slot/i, /\bCAD\b/].find((k) => k.test(r.source)), at = kind ? items.findIndex((x) => !x.exact && kind.test(x.raw)) : -1;
    const exact = { raw: steps[0], more: steps.slice(1).join(' · '), done: r.done, exact: true };
    if (at < 0) items.push(exact);
    else if (p.main.length && kind.test('CAD')) items[at].done ||= r.done; // der Tagesplan nennt die Videos schon selbst
    else items[at] = { ...exact, done: r.done || items[at].done };
  }
  const out = [];
  for (const x of items) {
    const [text, note] = splitNote(bare(x.raw)); if (out.some((y) => sameMission(y.text, text))) continue;
    out.push({ text, note: [note, x.more].filter(Boolean).join(' · '), done: x.done || done.some((e) => sameMission(e, text)) });
  }
  return { free: false, items: out };
}

/** Geplante Nebenmissionen eines Tages aus Zeilen wie „- 2026-12-25 (Fr): Spaziergang · Oma anrufen“. null = nichts geplant, [] = bewusst frei. */
export function sidePlan(text, iso) {
  for (const l of linesOf(text || '')) { const m = /^\s*[-*]\s+(\d{4}-\d{2}-\d{2})[^:]*:\s*(.*)$/.exec(l); if (m && m[1] === iso) return splitSteps(m[2]).map((x) => x.trim()).filter((x) => x && !/^[-–]$/.test(x) && !isFree(x)); }
  return null;
}

/** Fortschrittszeilen wie „**Übungsvideos:** 5 / 21 ✅“ oder „**Gesamt: 108 / 112 …“ aus einem Tracker. */
export function parseTracker(text) {
  const top = linesOf(text).slice(0, 40).map((l) => l.replace(/^>\s?/, ''));
  const bars = [];
  for (const l of top) {
    const m = /^\*\*([^*:]+):(?:\*\*)?\s*(\d+)\s*\/\s*(\d+)\s*([A-Za-zÄÖÜäöüß]*)/.exec(l);
    if (m && +m[3]) bars.push({ label: m[1] === 'Gesamt' && m[4] ? m[4] : m[1], done: +m[2], total: +m[3] });
  }
  const next = top.map((l) => /^\*\*Als Nächstes:\*\*\s*(.+)$/.exec(l)).find(Boolean);
  return { bars, next: next ? next[1].split(/\. (?=Schon durch)/)[0] : '' };
}
