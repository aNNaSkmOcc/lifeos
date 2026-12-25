/* Detailansicht einer Mission, wie eine Seite im Questlog. Liegt als Dialog über der Seite; offen ist, was in route.quest steht,
   damit die Zurück-Taste sie schließt. Logik in quest.js. */
import * as Q from './quest.js';
import { missions, countdown } from './game-view.js';
import { splitNote } from './game.js';
import { sameMission, addDays } from './vault.js';
import { esc, inline } from './md.js';

let ui, last = '';
const box = document.querySelector('#quest');
const part = (title, body) => (body ? `<section><h3>${title}</h3>${body}</section>` : '');
const row = (k, x) => (x ? `<div><dt>${k}</dt><dd>${x}</dd></div>` : '');
const goal = (g, done) => `<li${done ? ' class="on"' : ''}><div>${inline(g.text)}${g.note ? `<small>${inline(g.note)}</small>` : ''}</div></li>`;
const link = (name, text) => (name ? `<a href="#" data-act="note" data-note="${esc(name)}">${esc(text)}</a>` : '');
const left = (d, e) => { const t = countdown(d.t, e.date); return /^\d/.test(t) ? `noch ${t}` : t; };
const title = (d, e) => `${d.c.examIcons?.[e.note] || ''} ${e.name}`.trim();
const infoOf = (d, e) => Q.examInfo(d.get(ui.resolveNote(e.note || '')));
const planNote = (d) => d.c.plan.split('/').pop().replace(/\.md$/, '');

function examPage(d, q) {
  const e = d.plan.exams.find((x) => (x.note || x.name) === q.key); if (!e) return null;
  const i = infoOf(d, e), tr = ui.trackersOf(d, e), step = Q.nextStep(d.plan, e, d.t, d.c, d.diary?.done || []), fromTracker = tr.map((t) => t.next).find(Boolean), time = i.time || e.time;
  const when = step && (step.date === d.t ? 'Heute' : step.date === addDays(d.t, 1) ? 'Morgen' : ui.niceDate(step.date));
  const bars = tr.flatMap((t) => t.bars).map((b) => `<div class="bar"><span>${esc(b.label)}</span><progress max="${b.total}" value="${b.done}" aria-label="${esc(b.label)}"></progress><b>${b.done} / ${b.total}</b></div>`).join('');
  return { kind: 'Klausur', title: title(d, e), body: `<dl>${row('Termin', esc(ui.niceDate(e.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })) + (time ? `, <span class="time">${esc(time)} Uhr</span>` : ''))}${row('Ort', esc(i.place))}${row(d.t < e.date ? 'Noch' : 'Wann', `<strong>${esc(countdown(d.t, e.date))}</strong>`)}</dl>
    ${part('Worum es geht', i.about && `<p>${inline(i.about)}</p>`)}
    ${part('Nächster Schritt', step ? `<p class="step"><b>${esc(when)}:</b> ${inline(step.text)}</p>` : fromTracker ? `<p class="step">${inline(fromTracker)}</p>` : '')}
    ${part('Ziele', (i.goal ? `<ul class="goals">${goal({ text: i.goal })}</ul>` : '') + bars)}
    ${part('Offene Aufgaben', (() => { const t = Q.examTodos(d.todos, e.note); return t.length ? `<ul class="goals">${t.map((x) => goal({ text: x })).join('')}</ul>` : ''; })())}`,
  links: link(e.note, 'Klausurnotiz') + tr.map((t) => link(t.note, t.note)).join('') + link(planNote(d), 'Lernplan') };
}

function mainPage(d, q) {
  const x = missions(d).main.find((m) => sameMission(m.text, q.key)); if (!x) return null;
  const { title: name, goals, hint } = Q.missionParts(x.text, x.note), e = Q.examOf(x.text, d.plan.exams, d.c), i = e ? infoOf(d, e) : {};
  return { kind: x.done ? 'Hauptmission · erfüllt' : 'Hauptmission · heute', title: name, body: `${part('Worum es geht', i.about && `<p>${inline(i.about)}</p>`)}
    ${part('Ziele', `<ul class="goals">${goals.map((g) => goal(g, x.done)).join('')}</ul>${hint ? `<p class="note">${inline(hint)}</p>` : ''}`)}
    ${e ? part('Gehört zu', `<button class="to-exam" data-act="quest" data-kind="exam" data-key="${esc(e.note || e.name)}"><b>${esc(title(d, e))}</b><small>${esc(ui.niceDate(e.date))} · ${esc(left(d, e))}</small></button>`) : ''}`,
  links: link(e?.note, 'Klausurnotiz') + link(planNote(d), 'Lernplan') };
}

function sidePage(d, q) {
  const x = missions(d).side.find((m) => sameMission(m.text, q.key)); if (!x) return null;
  const t = Q.todoOf(d.todos, x), [name, note] = splitNote(t ? t.item : x.text), about = t && /\[\[([^\]|#]+)/.exec(t.item)?.[1];
  return { kind: x.done ? 'Nebenmission · erfüllt' : 'Nebenmission · freiwillig', title: name, rich: true, body: `${part('Details', note && `<p>${inline(note)}</p>`)}
    ${part('Aus der To-Do Liste', t && `<p>${esc(t.group.title)}</p>`)}${x.done ? '' : '<p class="note">Was heute offen bleibt, verschwindet morgen einfach.</p>'}`,
  links: link(about || t?.group.link, 'Notiz öffnen') };
}

/** Schließen und den Fokus auf die Mission zurücklegen. Danach räumt app.js den Verlauf auf, falls die Quest dort noch offen steht. */
function shut() {
  if (box.open) { const { key } = JSON.parse(box.dataset.key); box.close(); document.querySelector(`#view [data-act="quest"][data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true }); }
  ui.closed();
}
const PAGES = { exam: examPage, main: mainPage, side: sidePage };
/** Nach jedem Zeichnen: Dialog an route.quest angleichen. d ist null, solange der Vault nicht geladen ist. */
export function sync(route, d) {
  const p = route.quest && d ? PAGES[route.quest.kind]?.(d, route.quest) : null;
  if (!p) { if (box.open || route.quest) shut(); return; }
  const html = `<header><p>${esc(p.kind)}</p><button class="shut" data-act="quest-close" aria-label="Schließen">×</button></header><div class="page"><h2 id="questTitle" tabindex="-1">${p.rich ? inline(p.title) : esc(p.title)}</h2>${p.body}${p.links ? `<p class="links">${p.links}</p>` : ''}</div>`;
  const moved = !box.open || box.dataset.key !== JSON.stringify(route.quest);
  if (html !== last || moved) { const y = moved ? 0 : box.querySelector('.page')?.scrollTop || 0; box.innerHTML = last = html; box.dataset.key = JSON.stringify(route.quest); if (!box.open) box.showModal(); if (moved || !box.contains(document.activeElement)) box.querySelector('h2').focus({ preventScroll: true }); box.querySelector('.page').scrollTop = y; }
}
export const isOpen = () => box.open;
export const actions = {
  quest: (e) => ui.open({ kind: e.dataset.kind, key: e.dataset.key }),
  'quest-close': shut
};
export function init(x) {
  ui = x;
  box.addEventListener('cancel', (e) => { e.preventDefault(); shut(); });
  box.addEventListener('close', () => { if (!box.open) ui.closed(); }); // falls der Browser den Dialog selbst schließt
  // Tippen neben die Seite schließt sie. Gezählt wird nur, was auch dort begonnen hat, nicht das Ende einer Textauswahl.
  let outside = false; box.addEventListener('pointerdown', (e) => { outside = e.target === box; }); box.addEventListener('click', (e) => { if (outside && e.target === box) shut(); });
}
