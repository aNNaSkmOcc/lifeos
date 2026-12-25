/* Pixelfigur, Haupt- und Nebenmissionen auf der Heute-Seite, dazu die Einstellungen der Figur. Logik in game.js und vault.js, Zeichnung in figure.js. */
import * as G from './game.js';
import * as store from './store.js';
import { figure } from './figure.js';
import { plain, daysBetween, missionsFor, sidePlan, sameMission } from './vault.js';
import { esc } from './md.js';

let ui, picking = false, freshUntil = 0, cheerUntil = 0;
const read = (d) => G.parseGame(d.get(d.c.game));
/** Jubel nach dem Abhaken: erst springt die Figur (fresh), dann feiert sie weiter. Eine Hauptmission feiert länger und holt die Figur ins Bild. */
function cheer(main = false) {
  const long = main ? 12000 : 6000; freshUntil = Date.now() + 2600; cheerUntil = Math.max(cheerUntil, Date.now() + long);
  for (const t of [2700, long + 100]) setTimeout(() => ui.render(), t);
  if (main) setTimeout(() => { const h = document.querySelector('.hero'); if (h && h.getBoundingClientRect().top < 0) window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }, 0);
}

/** Rückgängig beendet den Jubel. */
export const calm = () => { freshUntil = cheerUntil = 0; };

/** Alles, was heute ansteht: Hauptmissionen, dazu geplante und eigene Nebenmissionen. Nichts erscheint doppelt. */
export function missions(d) {
  const fin = d.diary?.done || [], main = missionsFor(d.plan, d.t, fin), g = read(d), own = G.sideOf(g, d.t), weg = G.droppedOf(g, d.t), todos = d.todos.flatMap((x) => x.items);
  const isMain = (t) => main.items.some((m) => sameMission(m.text, t)), day = Number(d.t.slice(-2));
  const planned = (sidePlan(d.get(d.c.side), d.t) || G.dailyIdeas(day)).filter((t) => !weg.includes(t) && !isMain(t) && !own.some((x) => sameMission(x.text, t))).slice(0, G.MAX_SIDE)
    .map((text) => ({ text, planned: true, ref: todos.find((x) => sameMission(x, text)), done: fin.some((e) => sameMission(e, text)) }));
  return { ...main, main: main.items, side: [...planned, ...own.filter((x) => !isMain(x.text))] };
}

/** Die Figur frei in der Mitte. Der Stempel liegt kurz über ihr, damit beim Abhaken nichts springt. */
export function hero(d, { training = false } = {}) {
  const { main, side, free } = missions(d), next = main.find((m) => !m.done) || side.find((m) => !m.done), all = main.length > 0 && main.every((m) => m.done), fresh = Date.now() < freshUntil, cheering = Date.now() < cheerUntil;
  const scene = G.sceneFor({ mission: next?.text, fresh: cheering, done: all, training, exam: d.plan.exams.some((e) => e.date === d.t), free, hour: new Date().getHours() });
  const stamp = (text, cls = '') => `<p class="stamp${cls}" role="status"><span>${text}</span></p>`;
  return `<section class="hero${fresh ? ' fresh' : ''}" aria-label="Deine Figur">${figure(G.lookOf(read(d)), scene)}${all ? stamp('Hauptmissionen erfüllt') : cheering ? stamp('Mission erfüllt', ' over') : ''}</section>`;
}

const quest = (x, act, extra = '') => { const kind = act === 'q-main' ? 'main' : 'side', body = (t, small = '') => `<button class="q-text" data-act="quest" data-kind="${kind}" data-key="${esc(x.text)}" aria-haspopup="dialog"><b>${esc(t)}</b>${small ? `<small>${esc(small)}</small>` : ''}</button>`;
  const [text, own] = x.note === undefined ? G.splitNote(x.text) : [x.text, x.note], data = `data-text="${esc(x.text)}"${x.ref ? ` data-ref="${esc(x.ref)}"` : ''}`;
  return x.done ? `<li class="on"><span class="check" role="img" aria-label="Erfüllt"></span>${body(text)}</li>`
    : `<li><button class="check" data-act="${act}" ${data} aria-label="Erfüllt: ${esc(text.slice(0, 60))}"></button>${body(text, own)}${extra}</li>`; };

export function mainCard(d, foot = '') {
  const { main, free } = missions(d);
  return `<section class="card quests lead"><header><h2>Hauptmissionen</h2><button class="more" data-act="go" data-to="studium">Lernplan</button></header>
    ${main.length ? `<ul>${main.map((x) => quest(x, 'q-main')).join('')}</ul>` : `<p class="empty">${free ? 'Heute ist frei. Genieß den Tag.' : 'Für heute steht nichts im Lernplan.'}</p>`}${foot}</section>`;
}

export function sideCard(d) {
  const { side, main } = missions(d), open = side.filter((x) => !x.done), full = open.length >= G.MAX_SIDE;
  const drop = (x) => `<button class="drop" data-act="q-drop" data-text="${esc(x.text)}"${x.planned ? ' data-planned="1"' : ''} aria-label="Entfernen: ${esc(x.text.slice(0, 60))}">×</button>`;
  const taken = (t) => [...side, ...main].some((x) => sameMission(x.text, t)) || (d.diary?.done || []).some((x) => sameMission(x, t));
  const list = picking && !full ? G.suggestions(d.todos.flatMap((g) => g.items).map((item) => ({ item, text: plain(item) })), Number(d.t.slice(-2)), taken) : null;
  return `<section class="card quests side"><header><h2>Nebenmissionen</h2><span class="count">freiwillig</span></header>
    ${side.length ? `<ul>${side.map((x) => quest(x, 'q-side', drop(x))).join('')}</ul>` : ''}
    ${full ? '<p class="note">Drei offene reichen erstmal.</p>' : `<button class="more" data-act="q-pick" aria-expanded="${picking}">${picking ? 'Schließen' : 'Eigene hinzufügen'}</button>`}
    ${list ? `<form data-form="mission"><div class="row"><input id="mText" maxlength="160" placeholder="Worauf hast du Lust?" aria-label="Eigene Nebenmission" autocomplete="off" enterkeyhint="done"><button class="primary">Los</button></div>
      ${list.ideas.length ? `<div class="ideas">${list.ideas.map((t) => `<button type="button" data-act="q-take" data-text="${esc(t)}">${esc(t)}</button>`).join('')}</div>` : ''}
      ${list.todos.length ? `<p class="m-src">Aus deinen Aufgaben</p><ul class="picks">${list.todos.map((x) => `<li><button type="button" data-act="q-take" data-text="${esc(x.text)}" data-ref="${esc(x.ref)}"><span>${esc(x.text)}</span></button></li>`).join('')}</ul>` : ''}</form>` : ''}</section>`;
}
export const isPicking = () => picking;
/** To-Dos, die gerade als Nebenmission offen sind. */
export const openRefs = (d) => missions(d).side.filter((x) => !x.done && x.ref).map((x) => x.ref);

export function editor(d) {
  const look = G.lookOf(read(d));
  return `<section class="card fig-edit"><header><h2>Figur</h2></header><div class="fig-row">${figure(look, 'alltag')}<div class="fig-opts">${Object.entries(G.LOOK).filter(([, [, o]]) => Object.keys(o).length > 1).map(([k, [label, opts]]) => `<label>${label}<select id="fig-${k}-Pick" data-fig="${k}">${Object.entries(opts).map(([v, n]) => `<option value="${v}"${look[k] === v ? ' selected' : ''}>${n}</option>`).join('')}</select></label>`).join('')}</div></div></section>`;
}

/** Kleiner Balken für die Kapitel, also die Klausuren. */
export function progressBar(bars) {
  const p = G.missionProgress(bars); if (p == null) return '';
  return `<progress class="m-bar" max="1" value="${p.toFixed(3)}" title="${esc(bars.map((b) => `${b.label} ${b.done} / ${b.total}`).join(', '))}" aria-label="Fortschritt"></progress>`;
}
export const countdown = (from, to) => { const n = daysBetween(from, to); return n < 0 ? 'geschrieben' : n === 0 ? 'heute' : `${n} ${n === 1 ? 'Tag' : 'Tage'}`; };

const add = (text, ref) => { const t = G.cleanMission(text); if (!t) return; picking = false; ui.toast('Nebenmission angenommen', store.push({ type: 'side.add', date: ui.today(), text: t, ...(ref ? { ref } : {}) })); };
const done = (type, { text, ref }) => { cheer(type === 'main.done'); ui.toast('Steht im Tagebuch', store.push({ type, date: ui.today(), text, ...(ref ? { ref } : {}) })); };
export const actions = {
  'q-pick': () => { picking = !picking; ui.render(); if (picking && matchMedia('(pointer: fine)').matches) document.querySelector('#mText')?.focus(); },
  'q-take': (e) => add(e.dataset.text, e.dataset.ref),
  'q-drop': (e) => ui.toast('Nebenmission entfernt', store.push({ type: 'side.drop', date: ui.today(), text: e.dataset.text, ...(e.dataset.planned ? { planned: true } : {}) })),
  'q-main': (e) => done('main.done', e.dataset),
  'q-side': (e) => done('side.done', e.dataset)
};
/** Wird das To-Do hinter einer Nebenmission woanders abgehakt, freut sich die Figur genauso. */
export function todoDone(item) { if (openRefs(ui.data()).includes(item)) cheer(); }
export function onSubmit(form) { if (form.dataset.form !== 'mission') return false; add(form.querySelector('#mText').value); return true; }
export function onChange(el) { if (!el.dataset.fig) return false; store.push({ type: 'figure.set', key: el.dataset.fig, value: el.value }); return true; }
export function init(x) { ui = x; document.addEventListener('click', (e) => { if (picking && !e.target.closest('.side')) { picking = false; ui.render(); } }); document.addEventListener('keydown', (e) => { if (picking && e.key === 'Escape') { picking = false; ui.render(); } }); }
