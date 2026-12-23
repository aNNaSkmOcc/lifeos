/* Bereich Training: Übersicht, Vorschau, laufende Einheit, Verlauf, Pausen-Timer. Logik in training.js. */
import * as T from './training.js';
import * as store from './store.js';
import { ANIM } from './anim.js';
import { esc } from './md.js';

const $ = (s, r = document) => r.querySelector(s);
const fmtDate = (iso) => new Date(iso).toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });
const fmtTime = (iso) => new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const num = (n) => Math.round(n).toLocaleString('de-DE');
let ui, draft = store.loadWorkout(), readiness = 'normal', weekOffset = 0, weekSel = null, stops = [], wakeLock = null, restTick = null;
const openHints = new Set();

export const running = () => draft;
export const isLive = (route) => route.name === 'training' && route.sub === 'workout' && !!draft;
const persist = () => { try { store.saveWorkout(draft); } catch { ui.toast('Speicher voll: Sätze können gerade nicht gesichert werden'); } };
const elapsed = () => Math.max(0, Math.floor((Date.now() - new Date(draft.startedAt)) / 60000));

/** Alles, was die Ansichten brauchen. */
function load(d) {
  const json = (n) => { try { return JSON.parse(d.get(`${d.c.training}/${n}`)); } catch { return null; } };
  return { plan: json('plan.json'), coach: json('coach.json'), sessions: T.readSessions(d.get, d.c.training) };
}
/** Kurzinfo für die Heute-Seite. */
export function summary(d) {
  const { plan, sessions } = load(d); if (!plan) return null;
  return { next: T.suggestedDay(plan, sessions), last: sessions.at(-1) || null, running: draft };
}
/** Wurde die Einheit schon übernommen (z. B. Absturz direkt nach dem Speichern), ist der Rest nur noch eine Kopie. */
export function reconcile(d) {
  if (draft && T.readSessions(d.get, d.c.training).some((s) => s.startedAt === draft.startedAt)) { draft = null; store.saveWorkout(null); stopRest(); }
}

/* ---------- Ansichten ---------- */
export function view(d, route) {
  const x = load(d);
  if (!x.plan) return head('Training') + '<p class="empty">Noch kein Trainingsplan geladen.</p>';
  if (route.sub === 'workout' && draft) return workout(x);
  if (route.sub === 'preview' && x.plan.days[route.day]) return preview(x, route.day);
  if (route.sub === 'history') return history(x);
  if (route.sub === 'done') { const s = x.sessions.find((y) => y.startedAt === route.startedAt); if (s) return done(s); }
  return home(x);
}
const head = (title, back = '') => `<header class="top"><div class="t-title">${back ? `<button class="back" data-act="t-go" data-sub="${back === 'home' ? '' : back}" aria-label="Zurück zur Übersicht">‹</button>` : ''}<h1>${esc(title)}</h1></div>${ui.syncChip()}</header>`;
const progress = () => { const all = draft.entries.flatMap((e) => e.sets); return `seit ${fmtTime(draft.startedAt)} Uhr · <span data-elapsed>${elapsed()}</span> min · ${all.filter((s) => s.ok).length}/${all.length} Sätze`; };
const liveCard = (text, btn) => `<section class="card live"><p class="live-head"><i class="dot"></i><b>${text}</b></p><p class="note">${progress()}</p><button class="primary wide-btn" data-act="t-go" data-sub="workout">${btn}</button></section>`;

function home({ plan, coach, sessions }) {
  const sug = T.suggestedDay(plan, sessions), last = sessions.at(-1);
  const days = Object.entries(plan.days).map(([k, x]) => {
    const run = draft?.day === k, mark = draft ? (run ? 'läuft' : '') : k === sug ? 'dran' : '';
    return `<button class="day-btn${mark ? ' on' : ''}" data-act="t-go" data-sub="${run ? 'workout' : 'preview'}" data-day="${esc(k)}"><b>Tag ${esc(k)}</b><small>${x.exercises.length} Übungen${mark ? `, ${mark}` : ''}</small></button>`;
  }).join('');
  return `${head('Training')}<div class="grid"><div class="col">${draft ? liveCard(`Tag ${esc(draft.day)} läuft`, 'Weiter trainieren') : ''}
    <div class="days">${days}</div>
    ${coach?.message ? `<section class="card"><header><h2>Coach</h2></header><p>${esc(coach.message)}</p></section>` : ''}</div>
    <div class="col">${week(sessions)}
    <section class="card last-row"><div><small>Letzte Einheit</small><b>${last ? `${fmtDate(last.date)}, Tag ${esc(last.day)}` : 'noch keine'}</b></div><button class="more" data-act="t-go" data-sub="history">Verlauf ansehen</button></section></div></div>`;
}

function week(sessions) {
  const mon = T.mondayOf(weekOffset), days = Array.from({ length: 7 }, (_, i) => new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + i));
  const by = {}; for (const s of sessions) (by[T.dayKey(new Date(s.date))] ??= []).push(s);
  const today = T.dayKey(new Date()), count = days.reduce((n, x) => n + (by[T.dayKey(x)]?.length || 0), 0), dm = (x) => x.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
  const sel = days.some((x) => T.dayKey(x) === weekSel) ? weekSel : null, label = weekOffset === 0 ? 'Diese Woche' : weekOffset === -1 ? 'Letzte Woche' : `KW ${T.isoWeek(mon)}`;
  return `<section class="card wk"><header><button class="wk-nav" data-act="t-week" data-step="-1" aria-label="Vorherige Woche">‹</button><div><h2>${label}</h2><small>KW ${T.isoWeek(mon)}, ${dm(mon)} bis ${dm(days[6])}</small></div><button class="wk-nav" data-act="t-week" data-step="1" aria-label="Nächste Woche"${weekOffset >= 0 ? ' disabled' : ''}>›</button></header>
    <div class="wk-grid">${days.map((x) => { const k = T.dayKey(x), s = by[k] || []; return `<button class="${k === today ? 'is-today ' : ''}${k === sel ? 'sel ' : ''}${k > today ? 'future' : ''}" data-act="t-day" data-k="${k}" aria-pressed="${k === sel}"><small>${x.toLocaleDateString('de-DE', { weekday: 'short' }).replace('.', '')}</small><b>${x.getDate()}</b><span>${s.map((y) => `<i class="tag">${esc(y.day)}</i>`).join('') || '·'}</span></button>`; }).join('')}</div>
    <p class="note">${count} Einheit${count === 1 ? '' : 'en'} ${weekOffset === 0 ? 'diese Woche' : 'in dieser Woche'}</p>
    ${sel ? `<div class="wk-detail">${(by[sel] || []).map((s) => `<p><b>Tag ${esc(s.day)}</b>, ${fmtTime(s.date)} Uhr${s.durationMin ? `, ${s.durationMin} min` : ''}, ${s.entries.length} Übung${s.entries.length === 1 ? '' : 'en'}${s.note ? `<br><small>${esc(s.note)}</small>` : ''}</p>`).join('') || '<p class="empty">Kein Training an diesem Tag.</p>'}</div>` : ''}</section>`;
}

function preview({ plan, coach, sessions }, day) {
  const x = plan.days[day], blocked = draft && draft.day !== day;
  if (draft && !blocked) return workout({ sessions });
  return `${head(`Tag ${day}`, 'home')}<div class="narrow">
    ${blocked ? liveCard(`Tag ${esc(draft.day)} läuft noch`, `Zu Tag ${esc(draft.day)}`) : `<section class="card"><header><h2>Wie fühlst du dich heute?</h2></header><p class="note">Schlaf, Muskelkater</p><div class="chips">${Object.entries(T.READINESS).map(([k, r]) => `<button class="chip-btn" data-act="t-ready" data-r="${k}" aria-pressed="${k === readiness}">${r.label}</button>`).join('')}</div></section>`}
    <section class="card"><header><h2>${esc(x.title || `Tag ${day}`)}</h2><span class="count">${x.exercises.length} Übungen</span></header><ul class="targets">${x.exercises.map((ex) => `<li><span>${esc(ex.name)}</span><b>${T.fmtTarget(T.applyReadiness(ex, T.targetFor(ex, sessions, coach), readiness))}</b></li>`).join('')}</ul></section>
    ${blocked ? '' : `<button class="primary wide-btn big" data-act="t-start" data-day="${esc(day)}">Training starten</button>`}</div>`;
}

function workout({ sessions }) {
  const cards = draft.entries.map((en, i) => {
    const ex = en.ex || {}, last = T.lastEntry(sessions, en.id), all = en.sets.length && en.sets.every((s) => s.ok), hint = openHints.has(en.id);
    const btn = (op, j, text, label) => `<button data-act="t-set" data-op="${op}" data-i="${i}" data-j="${j}" aria-label="${label}">${text}</button>`;
    return `<section class="card ex${all ? ' finished' : ''}"><header><h2>${esc(en.name)}</h2><span class="count">${en.sets.length}×${ex.repsMin ?? ''}–${ex.repsMax ?? ''}</span></header>
      <p class="goal">Ziel: ${T.fmtTarget(en.target)}</p>${en.target.note ? `<p class="tip">${esc(en.target.note)}</p>` : ''}
      <p class="note">${last ? `Letztes Mal (${fmtDate(last.date)}): ${last.sets.map((s) => `${T.fmtKg(s.kg)}×${s.reps}`).join(', ')}` : 'Noch kein Verlauf'}</p>
      ${en.sets.map((s, j) => `<div class="set${s.ok ? ' ok' : ''}"><span class="n">${j + 1}${!s.ok && s.adj ? `<b class="${s.adj > 0 ? 'up' : 'down'}" aria-label="${s.adj > 0 ? 'schwerer' : 'leichter'}">${s.adj > 0 ? '↑' : '↓'}</b>` : ''}</span>
        <div class="stepper">${btn('kg-', j, '−', 'weniger Gewicht')}<label><input id="kg-${i}-${j}" inputmode="decimal" autocomplete="off" data-set="kg" data-i="${i}" data-j="${j}" value="${T.fmtKg(s.kg).replace('–', '')}" placeholder="–" aria-label="Satz ${j + 1} Gewicht"><small>kg</small></label>${btn('kg+', j, '+', 'mehr Gewicht')}</div>
        <div class="stepper">${btn('r-', j, '−', 'weniger Wiederholungen')}<label><input id="reps-${i}-${j}" inputmode="numeric" autocomplete="off" data-set="reps" data-i="${i}" data-j="${j}" value="${s.reps ?? ''}" placeholder="–" aria-label="Satz ${j + 1} Wiederholungen"><small>Wdh.</small></label>${btn('r+', j, '+', 'mehr Wiederholungen')}</div>
        <button class="ok-btn" data-act="t-set" data-op="ok" data-i="${i}" data-j="${j}" aria-pressed="${!!s.ok}" aria-label="Satz ${j + 1} geschafft">✓</button></div>`).join('')}
      <div class="chips"><button class="chip-btn" data-act="t-set" data-op="add" data-i="${i}">+ Satz</button>${en.sets.length > 1 ? `<button class="chip-btn" data-act="t-set" data-op="del" data-i="${i}">− Satz</button>` : ''}<button class="chip-btn" data-act="t-set" data-op="hint" data-i="${i}" aria-expanded="${hint}">Technik</button></div>
      ${hint ? `<div class="hint-box">${ANIM.has(en.id) ? `<div class="anim" data-anim="${esc(en.id)}"></div>` : ''}<p class="note">${esc(ex.hint || '')}</p></div>` : ''}</section>`;
  }).join('');
  return `${head(`Tag ${draft.day}`, 'home')}<section class="card live sticky"><div><p class="live-head"><i class="dot"></i><b>Training läuft</b></p><p class="note">${progress()}</p></div><button class="primary" data-act="t-finish">Speichern</button></section>
    <div class="workout">${cards}<section class="card"><label for="tNote"><b>Notiz zur Einheit</b></label><textarea id="tNote" rows="2" placeholder="z. B. Beine schwer, schlecht geschlafen">${esc(draft.note)}</textarea></section></div>
    <div class="narrow"><button class="primary wide-btn big" data-act="t-finish">Einheit speichern</button><button class="danger wide-btn" data-act="t-discard">Einheit verwerfen</button></div>`;
}

function done(s) {
  const waiting = store.state.outbox.some((o) => o.op.type === 'training.save' && o.op.session.startedAt === s.startedAt), sets = s.entries.flatMap((e) => e.sets);
  return `${head('Gespeichert')}<div class="narrow"><section class="card"><header><h2>Stark! 💪 Tag ${esc(s.day)} erledigt</h2></header><p>${s.durationMin} min, ${s.entries.length} Übungen, ${sets.length} Sätze, ${num(sets.reduce((a, x) => a + x.kg * x.reps, 0))} kg bewegt</p>
    <p class="note">${waiting ? 'Noch nicht im Vault. Wird hochgeladen, sobald Netz da ist.' : 'Im Vault gespeichert. Sag Claude Bescheid, dann gibt es neue Vorgaben.'}</p></section><button class="primary wide-btn big" data-act="t-go" data-sub="">Fertig</button></div>`;
}

function history({ plan, sessions }) {
  if (!sessions.length) return head('Verlauf', 'home') + '<p class="empty">Noch keine Einheiten gespeichert.</p>';
  const row = (a, b) => `<tr><td>${a}</td><td>${b}</td></tr>`;
  const blocks = Object.entries(plan.days).map(([k, x]) => {
    const cards = x.exercises.map((ex) => {
      const rows = sessions.map((s) => ({ date: s.date, e: s.entries.find((y) => y.id === ex.id) })).filter((r) => r.e?.sets.length).slice(-8).reverse(); if (!rows.length) return '';
      const top = (r) => Math.max(...r.e.sets.map((z) => z.kg)), trend = T.round(top(rows[0]) - top(rows.at(-1)));
      return `<section class="card"><header><h2>${esc(ex.name)}</h2>${trend ? `<b class="${trend > 0 ? 'up' : 'down'}">${trend > 0 ? '+' : '−'}${T.fmtKg(Math.abs(trend))} kg</b>` : ''}</header><table class="hist">${rows.map((r) => row(fmtDate(r.date), r.e.sets.map((z) => `${T.fmtKg(z.kg)}×${z.reps}`).join(', '))).join('')}</table></section>`;
    }).join('');
    return cards && `<h2 class="sec">Tag ${esc(k)}</h2><div class="masonry">${cards}</div>`;
  }).join('');
  return `${head('Verlauf', 'home')}<section class="card"><header><h2>Letzte Einheiten</h2></header><table class="hist">${sessions.slice(-10).reverse().map((s) => row(fmtDate(s.date), `Tag ${esc(s.day)}, ${s.durationMin ?? '?'} min${s.note ? `, ${esc(s.note)}` : ''}`)).join('')}</table></section>${blocks}`;
}

/* ---------- Pausen-Timer: Endzeit liegt im gesicherten Training, stimmt also auch nach Sperren oder Neuladen ---------- */
function startRest(sec) { draft.restEnd = Date.now() + sec * 1000; draft.restDone = false; persist(); runRest(); }
export function stopRest() { clearInterval(restTick); restTick = null; const b = $('#rest'); if (b) b.hidden = true; document.body.classList.remove('resting'); if (draft?.restEnd) { delete draft.restEnd; delete draft.restDone; persist(); } }
function runRest() { clearInterval(restTick); restTick = setInterval(tick, 250); tick(); }
function tick() {
  if (!draft?.restEnd) return stopRest();
  const left = Math.round((draft.restEnd - Date.now()) / 1000), a = Math.abs(left), b = $('#rest');
  if (left < -900) return stopRest(); // längst vergessen
  b.hidden = false; document.body.classList.add('resting'); b.classList.toggle('over', left <= 0);
  $('#restTime').textContent = `${left < 0 ? '+' : ''}${Math.floor(a / 60)}:${String(a % 60).padStart(2, '0')}`;
  if (left <= 0 && !draft.restDone) { draft.restDone = true; persist(); navigator.vibrate?.([200, 100, 200]); }
}
async function keepAwake() { try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* nicht unterstützt */ } }

/* ---------- Aktionen ---------- */
function finish() {
  if (!draft) return;
  const s = T.toSession(draft); if (!s) return ui.toast('Noch kein Satz abgehakt');
  const open = draft.entries.reduce((n, en) => n + en.sets.filter((x) => !x.ok).length, 0);
  if (open && !confirm(`${open === 1 ? '1 Satz ist' : `${open} Sätze sind`} nicht abgehakt und ${open === 1 ? 'wird' : 'werden'} nicht gespeichert. Trotzdem speichern?`)) return;
  try { store.push({ type: 'training.save', session: s }); } catch { return ui.toast('Speicher voll: Einheit ist noch nicht gesichert'); } // erst sichern, dann Entwurf löschen
  stopRest(); draft = null; store.saveWorkout(null);
  try { wakeLock?.release(); } catch { /* egal */ }
  $('#toast').hidden = true;
  ui.go({ name: 'training', sub: 'done', startedAt: s.startedAt }); store.sync();
}
function changeSet(e) {
  const en = draft.entries[+e.dataset.i], ex = en.ex || {}, op = e.dataset.op, j = +e.dataset.j, s = en.sets[j], step = ex.step || 2.5;
  if (/^(kg|r)[+-]$/.test(op)) s.edited = true;
  if (op === 'kg+') s.kg = T.round((+s.kg || 0) + step);
  if (op === 'kg-') s.kg = Math.max(0, T.round((+s.kg || 0) - step));
  if (op === 'r+') s.reps = (+s.reps || 0) + 1;
  if (op === 'r-') s.reps = Math.max(0, (+s.reps || 0) - 1);
  if (op === 'ok') { s.ok = !s.ok; if (s.ok) { const msg = T.adaptAfterSet(en, j, ex); startRest(ex.rest || 90); if (msg) ui.toast(msg); } }
  if (op === 'add') { const l = en.sets.at(-1); en.sets.push({ kg: l.kg, reps: l.reps, ok: false }); }
  if (op === 'del' && en.sets.length > 1) en.sets.pop();
  if (op === 'hint') { if (openHints.has(en.id)) openHints.delete(en.id); else openHints.add(en.id); }
  persist(); ui.render();
}
export const actions = {
  't-go': (e) => ui.go({ name: 'training', sub: e.dataset.sub || undefined, day: e.dataset.day }),
  't-week': (e) => { weekOffset = Math.min(0, weekOffset + +e.dataset.step); weekSel = null; ui.render(); },
  't-day': (e) => { weekSel = weekSel === e.dataset.k ? null : e.dataset.k; ui.render(); },
  't-ready': (e) => { readiness = e.dataset.r; ui.render(); },
  't-start': (e) => {
    if (draft) return ui.go({ name: 'training', sub: 'workout' });
    const x = load(ui.data()); draft = T.newDraft(x.plan, e.dataset.day, readiness, x.sessions, x.coach); readiness = 'normal'; openHints.clear();
    persist(); keepAwake(); navigator.storage?.persist?.().catch(() => {}); ui.go({ name: 'training', sub: 'workout' }, 'replace');
  },
  't-set': changeSet, 't-finish': finish,
  't-discard': () => { if (draft && confirm('Einheit wirklich verwerfen? Die eingetragenen Sätze gehen verloren.')) { stopRest(); draft = null; store.saveWorkout(null); ui.go({ name: 'training' }, 'replace'); } },
  't-rest-plus': () => { if (draft?.restEnd) { draft.restEnd += 15000; draft.restDone = false; persist(); tick(); } }, 't-rest-stop': stopRest
};
/** Getipptes wird bei jedem Zeichen gesichert, ohne neu zu zeichnen. */
export function onInput(el) {
  if (!draft) return false;
  if (el.id === 'tNote') { draft.note = el.value; persist(); return true; }
  if (!el.dataset.set) return false;
  const s = draft.entries[+el.dataset.i].sets[+el.dataset.j], raw = el.value.replace(',', '.').trim(), n = Number(raw);
  if (raw !== '' && !(n >= 0)) return true; // halbe Eingabe
  s[el.dataset.set] = raw === '' ? null : n; s.edited = true; persist(); return true;
}
/** Nach jedem Zeichnen: laufende Animationen neu ansetzen. */
export function mounted() { stops.forEach((f) => f?.()); stops = [...document.querySelectorAll('[data-anim]')].map((el) => ANIM.mount(el, el.dataset.anim)); }

export function init(x) {
  ui = x; if (draft?.restEnd) runRest(); if (draft) keepAwake();
  setInterval(() => { if (draft) document.querySelectorAll('[data-elapsed]').forEach((e) => { e.textContent = elapsed(); }); }, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && draft) { keepAwake(); if (draft.restEnd) tick(); } });
  window.addEventListener('storage', (e) => { if (e.key === store.WORKOUT_KEY) { draft = store.loadWorkout(); if (draft?.restEnd) runRest(); else stopRest(); ui.render(); } }); // zweites Fenster
}
