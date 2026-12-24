/* Einsatzkarte mit Tagesmission und Minifigur, dazu die Einstellungen der Figur. Logik in game.js, Zeichnung in figure.js. */
import * as G from './game.js';
import * as store from './store.js';
import { figure } from './figure.js';
import { plain, splitSteps, planFor, daysBetween, sameMission } from './vault.js';
import { esc } from './md.js';

let ui, picking = false, freshUntil = 0;
const read = (d) => G.parseGame(d.get(d.c.game));

function planSteps(d) {
  const p = planFor(d.plan, d.t), rows = p.main.length ? [...p.main, ...p.extra] : p.extra;
  return rows.filter((r) => !r.done).flatMap((r) => r.parts).flatMap((x) => splitSteps(x.text)).map(plain).filter(Boolean);
}
/** Was heute schon erledigt ist, wird nicht noch einmal vorgeschlagen. */
const ideas = (d) => { const fin = d.diary?.done || []; return G.suggestions(planSteps(d), d.todos.flatMap((g) => g.items).map((item) => ({ item, text: plain(item) })), 3, (t) => fin.some((x) => sameMission(x, t))); };

export function card(d, { training = false } = {}) {
  const game = read(d), m = G.missionOf(game, d.t), done = !!m?.done, fresh = done && Date.now() < freshUntil;
  const scene = G.sceneFor({ mission: m?.text, done, training, exam: d.plan.exams.some((e) => e.date === d.t), plan: planSteps(d)[0] || '', hour: new Date().getHours() });
  const list = picking ? ideas(d) : [];
  const group = (from, title) => { const x = list.filter((i) => i.from === from); return x.length ? `<p class="m-src">${title}</p><ul>${x.map((i) => `<li><button type="button" data-act="g-take" data-text="${esc(i.text)}"${i.ref ? ` data-ref="${esc(i.ref)}"` : ''}><span>${esc(i.text)}</span></button></li>`).join('')}</ul>` : ''; };
  const body = done ? `<h2 title="${esc(m.text)}">${esc(m.text)}</h2><p class="stamp" role="status"><span>Mission erfüllt</span></p><div class="m-act"><button class="m-next" data-act="g-pick" aria-expanded="${picking}">${picking ? 'Schließen' : 'Noch eine Mission'}</button></div>`
    : m ? `<h2 title="${esc(m.text)}">${esc(m.text)}</h2><div class="m-act"><button class="primary" data-act="g-done">Erledigt</button><button class="m-alt" data-act="g-pick" aria-expanded="${picking}">${picking ? 'Schließen' : 'Ändern'}</button></div>`
      : `<h2>Was zählt heute?</h2><div class="m-act"><button class="primary" data-act="g-pick" aria-expanded="${picking}">${picking ? 'Schließen' : 'Mission wählen'}</button></div>`;
  return `<section class="mission${done ? ' done' : ''}${fresh ? ' fresh' : ''}" aria-label="Tagesmission">${figure(G.lookOf(game), scene)}<p class="m-label">Tagesmission</p>${body}
    ${picking ? `<form class="m-pick" data-form="mission"><div class="row"><input id="mText" maxlength="160" placeholder="${done ? 'Was kommt als Nächstes?' : 'Eine Sache für heute'}" aria-label="Eigene Mission" autocomplete="off" enterkeyhint="done"><button class="primary">Los</button></div>${group('plan', 'Aus dem Lernplan')}${group('todo', 'Aus deinen Aufgaben')}${m && !done ? '<button type="button" class="more" data-act="g-clear">Heute ohne Mission</button>' : ''}</form>` : ''}</section>`;
}

export function editor(d) {
  const look = G.lookOf(read(d));
  return `<section class="card fig-edit"><header><h2>Figur</h2></header><div class="fig-row">${figure(look, 'alltag')}<div class="fig-opts">${Object.entries(G.LOOK).filter(([, [, o]]) => Object.keys(o).length > 1).map(([k, [label, opts]]) => `<label>${label}<select id="fig-${k}-Pick" data-fig="${k}">${Object.entries(opts).map(([v, n]) => `<option value="${v}"${look[k] === v ? ' selected' : ''}>${n}</option>`).join('')}</select></label>`).join('')}</div></div></section>`;
}

/** Kleiner Balken für die Hauptmissionen. */
export function progressBar(bars) {
  const p = G.missionProgress(bars); if (p == null) return '';
  return `<progress class="m-bar" max="1" value="${p.toFixed(3)}" title="${esc(bars.map((b) => `${b.label} ${b.done} / ${b.total}`).join(', '))}" aria-label="Fortschritt"></progress>`;
}
export const countdown = (from, to) => { const n = daysBetween(from, to); return n < 0 ? 'geschrieben' : n === 0 ? 'heute' : `${n} ${n === 1 ? 'Tag' : 'Tage'}`; };

const set = (text, ref) => { const t = G.cleanMission(text); if (!t) return; picking = false; store.push({ type: 'mission.set', date: ui.today(), text: t, ...(ref ? { ref } : {}) }); };
export const actions = {
  'g-pick': () => { picking = !picking; ui.render(); if (picking && matchMedia('(pointer: fine)').matches) document.querySelector('#mText')?.focus(); },
  'g-take': (e) => set(e.dataset.text, e.dataset.ref),
  'g-clear': () => { picking = false; store.push({ type: 'mission.set', date: ui.today(), text: '' }); },
  'g-done': () => {
    const m = G.missionOf(read(ui.data()), ui.today()); if (!m || m.done) return;
    picking = false; freshUntil = Date.now() + 2500;
    const id = store.push({ type: 'mission.done', date: m.date, text: m.text, ...(m.ref ? { ref: m.ref } : {}) }); ui.toast('Steht im Tagebuch', id);
  }
};
/** Wird das To-Do hinter der Mission woanders abgehakt, freut sich die Figur genauso. */
export function todoDone(item) { const m = G.missionOf(read(ui.data()), ui.today()); if (m && !m.done && m.ref === item) freshUntil = Date.now() + 2500; }
export function onSubmit(form) { if (form.dataset.form !== 'mission') return false; set(form.querySelector('#mText').value); return true; }
export function onChange(el) { if (!el.dataset.fig) return false; store.push({ type: 'figure.set', key: el.dataset.fig, value: el.value }); return true; }
export function init(x) { ui = x; document.addEventListener('click', (e) => { if (picking && !e.target.closest('.mission')) { picking = false; ui.render(); } }); document.addEventListener('keydown', (e) => { if (picking && e.key === 'Escape') { picking = false; ui.render(); } }); }
