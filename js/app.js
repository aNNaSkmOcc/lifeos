import { visible, kindOf } from './files.js';
import * as v from './vault.js';
import * as store from './store.js';
import { esc, inline, markdown } from './md.js';
import * as game from './game-view.js';
import * as quest from './quest-view.js';
import * as files from './files-view.js';
import * as training from './training-view.js';
import { NAMES, CITIES, LIMIT, prayerTimes, nextPrayer, isoIn } from './prayer.js';

const $ = (s, r = document) => r.querySelector(s);
const view = $('#view');
const st = store.state;
let route = { name: 'heute' }, query = '', capture = 'gedanke', showAll = false;
// Ab hier drei Spalten und geteilte Ansichten; schmaler gelten die Handy- und Tablet-Layouts
const wideMq = matchMedia('(min-width: 1180px)');
const wide = () => wideMq.matches;
const fit = () => (wide() ? 12 : 4); // am PC kürzt squeeze() auf das, was ohne Scrollen passt
let picked = null;
const MORE = ['studium', 'wissen']; // am Handy unter „Mehr“, sonst in der Seitenleiste
const today = () => v.isoDate(new Date());

const ICON = {
  heute: '<path d="M4 10h16M8 3v4M16 3v4M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z"/>',
  aufgaben: '<path d="m4 6 1.5 1.5L8 5M4 12l1.5 1.5L8 11M4 18l1.5 1.5L8 17M12 6.5h8M12 12.5h8M12 18.5h8"/>',
  studium: '<path d="m3 9 9-4 9 4-9 4-9-4Zm4 2v5c3 2 7 2 10 0v-5M21 9v5"/>',
  training: '<path d="M3 12h18M6.5 7v10M17.5 7v10M4 9.5v5M20 9.5v5"/>',
  gebet: '<path d="M4 20V11a8 8 0 0 1 16 0v9M2.5 20h19M9.5 20v-4.5a2.5 2.5 0 0 1 5 0V20M12 3V1.5"/>',
  wissen: '<path d="M3.5 6.5a1 1 0 0 1 1-1h5l2 2.5h8a1 1 0 0 1 1 1v9.5a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1z"/>',
  einstellungen: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'
};
const icon = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;
const NAV = [['heute', 'Heute'], ['aufgaben', 'Aufgaben'], ['studium', 'Studium'], ['gebet', 'Gebet'], ['training', 'Training'], ['wissen', 'Vault'], ['einstellungen', 'Mehr']];

/* ---------- Daten ---------- */
const cache = { key: null, plan: null };
function data() {
  const get = store.current(), c = st.config, t = today();
  const planText = get(c.plan) || '';
  const key = t + (st.files.get(c.plan)?.sha || '');
  if (cache.key !== key || !cache.plan) { cache.plan = v.parsePlan(planText, t); cache.key = key; }
  const diaryText = get(v.diaryPath(c.diaryDir, t));
  return { get, c, t, plan: cache.plan, todos: v.parseTodos(get(c.todo) || ''), diary: v.parseDiary(diaryText ?? get(c.diaryTemplate)), hasDay: diaryText != null };
}
const emoji = (exam, c) => c.examIcons?.[exam.note] || '';
const niceDate = (iso, opt = { weekday: 'short', day: '2-digit', month: '2-digit' }) => v.fromIso(iso).toLocaleDateString('de-DE', opt);

/* ---------- Bausteine ---------- */
const card = (title, body, { cls = '', extra = '' } = {}) => `<section class="card ${cls}"><header><h2>${esc(title)}</h2>${extra}</header>${body}</section>`;
const steps = (s) => `<ul class="steps">${v.splitSteps(s).map((x) => `<li>${inline(x)}</li>`).join('')}</ul>`;
const syncChip = () => `<button class="sync ${st.sync.kind}" data-act="sync" title="Jetzt abgleichen">${esc(st.sync.text || 'abgleichen')}</button>`;

/* Maßkette: Klausuren als Bemaßung, Abstände in Tagen */
/** Tracker einer Klausur: Notizname, Balken, nächster Schritt */
function trackersOf(d, e) {
  const all = [...st.files.keys()], dir = e.note && all.find((p) => p.startsWith(d.c.exams) && p.endsWith(`/${e.note}.md`))?.replace(/[^/]+$/, '');
  return dir ? all.filter((p) => p.startsWith(dir) && /Tracker\.md$/.test(p)).map((p) => ({ note: p.split('/').pop().replace(/\.md$/, ''), ...v.parseTracker(st.files.get(p).text) })) : [];
}
function chain(d) {
  const ex = d.plan.exams.filter((e) => e.date >= d.t);
  if (!ex.length) return '';
  let prev = d.t;
  const segs = ex.map((e) => {
    const n = v.daysBetween(prev, e.date); prev = e.date;
    const total = v.daysBetween(d.t, e.date);
    return `<li data-grow="${Math.max(3, Math.min(n, 24))}"><span class="gap">${n}</span><button data-act="quest" data-kind="exam" data-key="${esc(e.note || e.name)}" aria-haspopup="dialog"><b>${esc(emoji(e, d.c))} ${esc(d.c.examShort?.[e.note] || e.name)}</b><small>${esc(niceDate(e.date))}<span class="in"> · in ${total} ${total === 1 ? 'Tag' : 'Tagen'}</span></small>${game.progressBar(trackersOf(d, e).flatMap((t) => t.bars))}</button></li>`;
  }).join('');
  return `<section class="chain" aria-label="Kapitel: Tage bis zu den Klausuren"><ol><li class="now"><b>Heute</b><small>Kapitel</small></li>${segs}</ol></section>`;
}

const weekBlock = (p) => (p.weeks.length ? `<details><summary>Plan der Woche</summary>${p.weeks.map((w) => w.parts.map((x) => `<p class="labeled"><span>${esc(x.label)}</span>${inline(x.text)}</p>`).join('')).join('')}</details>` : '');
function planBlock(plan, iso) {
  const p = v.planFor(plan, iso);
  const parts = [];
  for (const r of p.main) parts.push(`<div class="plan${r.done ? ' done' : ''}">${r.parts.map((x) => steps(x.text)).join('')}${r.note ? `<p class="note">${inline(r.note)}</p>` : ''}</div>`);
  if (!p.main.length && p.rhythm.length) parts.push(`<div class="plan">${p.rhythm.map((x) => `<p class="labeled"><span>${esc(x.label)}</span>${inline(x.text)}</p>`).join('')}</div>`);
  if (p.extra.length) parts.push(p.extra.map((r) => `<div class="sub${r.done ? ' done' : ''}"><h3>${esc(v.plain(r.source).replace(/\s*\(seit.*$/, '').replace(/: Plan und Haken$/, ''))}</h3>${r.parts.map((x) => steps(x.text)).join('')}${r.note ? `<p class="note">${inline(r.note)}</p>` : ''}</div>`).join(''));
  parts.push(weekBlock(p));
  return parts.join('') || '<p class="empty">Für diesen Tag steht nichts im Lernplan.</p>';
}

const todoItem = (i) => `<li><button class="check" data-act="done" data-item="${esc(i)}" aria-label="Erledigt: ${esc(v.plain(i).slice(0, 60))}"></button><div class="clamp" data-act="expand">${inline(i)}</div></li>`;

/* Kompakte Zeile für die geteilte Ansicht: Links stehen rechts im Inhalt */
const todoRow = (i, on) => `<li${on ? ' class="on"' : ''}><button class="check" data-act="done" data-item="${esc(i)}" aria-label="Erledigt: ${esc(v.plain(i).slice(0, 60))}"></button><button class="pick" data-act="pick" data-item="${esc(i)}"${on ? ' aria-current="true"' : ''}><span>${esc(v.plain(i))}</span></button></li>`;
const split = (left, right, listKey, bodyKey) => `<div class="split"><div class="pane list" data-pane="${esc(listKey)}">${left}</div><div class="pane body" data-pane="${esc(bodyKey)}" tabindex="0" role="region" aria-label="Inhalt">${right}</div></div>`;

function captureBox(d) {
  const modes = [['gedanke', 'Gedanke'], ['todo', 'To-Do'], ['essen', 'Mahlzeit']];
  const ph = { gedanke: 'Gedanke, Idee, Link', todo: 'Was ist zu tun?', essen: 'Was hast du gegessen?' }[capture];
  const def = d.todos.find((g) => /ohne zuordnung/i.test(g.title)) || d.todos.at(-1);
  return `<form class="capture" data-form="capture">
    <div class="seg" role="group" aria-label="Art der Eingabe">${modes.map(([k, l]) => `<button type="button" data-act="mode" data-mode="${k}" aria-pressed="${k === capture}">${l}</button>`).join('')}</div>
    <div class="row"><textarea id="capText" rows="1" placeholder="${ph}" aria-label="${ph}" enterkeyhint="${capture === 'gedanke' ? 'enter' : 'send'}"></textarea>
    ${capture === 'essen' ? '<input id="capKcal" inputmode="numeric" placeholder="kcal" aria-label="Kalorien, optional">' : ''}
    <button class="primary">Sichern</button></div>
    ${capture === 'todo' ? `<select id="capGroup" aria-label="Gruppe">${d.todos.map((g) => `<option value="${esc(g.key)}"${g === def ? ' selected' : ''}>${esc(g.title)}</option>`).join('')}</select>` : ''}
  </form>`;
}

function agenda(d) {
  const cal = st.calendar;
  if (!cal) return `<p class="empty">Der Kalender ist noch nicht verbunden.</p>`;
  const now = new Date(), rows = (iso) => cal.events.filter((e) => (e.allDay ? e.start <= iso && iso < e.end : v.isoDate(new Date(e.start)) === iso || (new Date(e.start) < v.fromIso(iso) && new Date(e.end) > v.fromIso(iso))))
    .sort((a, b) => (b.allDay - a.allDay) || a.start.localeCompare(b.start));
  const hm = (s) => new Date(s).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  const list = (evs) => `<ul class="agenda">${evs.map((e) => `<li class="${!e.allDay && new Date(e.end) < now ? 'past' : ''}"><time>${e.allDay ? 'ganztägig' : `${hm(e.start)}<br>${hm(e.end)}`}</time><div><b>${esc(e.title)}</b><small>${esc([e.cal, e.location].filter(Boolean).join(' · '))}</small></div></li>`).join('')}</ul>`;
  const a = rows(d.t), b = rows(v.addDays(d.t, 1));
  const old = Date.now() - new Date(cal.updatedAt) > 26 * 36e5;
  return `${a.length ? list(a) : '<p class="empty">Heute keine Termine.</p>'}${b.length ? `<h3>Morgen</h3>${list(b)}` : ''}${old ? `<p class="note">Stand vom ${esc(niceDate(v.isoDate(new Date(cal.updatedAt))))}, der Kalender-Abruf läuft gerade nicht.</p>` : ''}`;
}

function health(d) {
  const x = d.diary; if (!x) return '<p class="empty">Keine Tagesvorlage gefunden.</p>';
  const goal = x.goal || 0, eaten = x.eaten || 0, left = goal - eaten;
  let train = '';
  const tr = training.summary(d);
  if (tr) {
    const { next, last, running: run } = tr, ago = last ? v.daysBetween(v.isoDate(new Date(last.date)), d.t) : null;
    train = `<div class="train"><div><b>${run ? `Tag ${esc(run.day)} läuft` : `Nächstes Training: Tag ${esc(next)}`}</b><small>${last ? `Zuletzt Tag ${esc(last.day)}, ${ago === 0 ? 'heute' : ago === 1 ? 'gestern' : `vor ${ago} Tagen`}` : 'Noch keine Einheit'}</small></div><button class="primary" data-act="t-go" data-sub="${run ? 'workout' : 'preview'}" data-day="${esc(next)}">${run ? 'Weiter' : 'Starten'}</button></div>`;
  }
  return `${goal ? `<div class="kcal"><p><b>${v.fmtNumber(eaten)}</b> von ${v.fmtNumber(goal)} kcal</p><progress max="${goal}" value="${Math.min(eaten, goal)}" aria-label="Kalorien"></progress><small>${left >= 0 ? `noch ${v.fmtNumber(left)}` : `${v.fmtNumber(-left)} drüber`}</small></div>` : ''}
    ${x.meals.length ? `<ul class="meals">${x.meals.map((m) => `<li>${inline(m)}</li>`).join('')}</ul>` : ''}
    <div class="supps">${x.supplements.map((s) => `<button data-act="supp" data-raw="${esc(s.raw)}" aria-pressed="${s.on}">${esc(s.name)}</button>`).join('')}</div>
    ${x.training ? `<p class="labeled"><span>Bewegung heute</span>${inline(x.training)}</p>` : ''}${train}`;
}

/* ---------- Ansichten ---------- */
const views = {
  heute(d) {
    const quest = game.openRefs(d), open = d.todos.flatMap((g) => g.items.map((i) => ({ i, g }))).filter((x) => !quest.includes(x.i)); // Nebenmissionen nicht doppelt
    const n = fit(), shown = showAll ? open : open.slice(0, n), w = wide();
    const fin = d.diary?.done || [];
    const doneCard = d.hasDay && fin.length ? card('Heute geschafft', `<ul class="donelist">${fin.map((x) => `<li>${inline(x)}</li>`).join('')}</ul><button class="more" data-act="note" data-note="${esc(d.t)}" hidden></button>`, { cls: 'done-card' }) : '';
    const figure = game.hero(d, { training: !!training.running() });
    const head = `<header class="top"><h1>${esc(niceDate(d.t, { weekday: 'long' }))}<span>${esc(niceDate(d.t, { day: 'numeric', month: 'long' }))}</span></h1>${w ? chain(d) : ''}${syncChip()}</header>`;
    const quests = game.mainCard(d, (d.plan.daily ? `<p class="daily">Jeden Tag: ${esc(d.plan.daily)}</p>` : '') + weekBlock(v.planFor(d.plan, d.t))) + game.sideCard(d);
    const tasks = card('Offene Aufgaben', open.length ? `<ul class="todos">${shown.map((x) => todoItem(x.i)).join('')}</ul>${open.length > n || w ? `<button class="more" data-act="all"${open.length > n || showAll ? '' : ' hidden'}>${showAll ? 'Weniger zeigen' : `Alle ${open.length} zeigen`}</button>` : ''}` : '<p class="empty">Alles erledigt.</p>', { cls: 'task-card' });
    const dates = card('Termine', agenda(d)), body = card('Gesundheit', health(d));
    return w ? `${head}<div class="grid today"><div class="col">${quests}${game.isPicking() ? '' : tasks}</div><div class="col mid">${figure}${captureBox(d)}${doneCard}</div><div class="col">${dates}${body}</div></div>`
      : `${head}${figure}${chain(d)}<div class="grid today"><div class="col">${quests}${captureBox(d)}${tasks}</div><div class="col">${dates}${body}${doneCard}</div></div>`;
  },
  aufgaben(d) {
    const gs = d.todos.filter((g) => g.items.length);
    if (wide()) {
      capture = 'todo';
      const all = gs.flatMap((g) => g.items.map((i) => ({ i, g }))), cur = all.find((x) => x.i === picked) || all[0];
      const names = cur ? [...cur.i.matchAll(/\[\[([^\]|#]+)/g)].map((m) => m[1]).concat(cur.g.link || []) : [];
      const path = names.map(resolveNote).find((p) => p && kindOf(p) === 'note');
      const left = `${captureBox(d)}${gs.map((g) => card(g.title, `<ul class="todos">${g.items.map((i) => todoRow(i, i === cur.i)).join('')}</ul>`, { extra: `<span class="count">${g.items.length}</span>` })).join('') || '<p class="empty">Alles erledigt.</p>'}`;
      const right = cur ? `<div class="focus-todo"><p>${inline(cur.i)}</p><button class="primary" data-act="done" data-item="${esc(cur.i)}">Erledigt</button></div>${path ? noteArticle(d, path) : '<p class="empty">Zu dieser Aufgabe gehört noch keine Notiz.</p>'}` : '';
      return `<header class="top"><h1>Aufgaben</h1>${syncChip()}</header>${split(left, right, 'aufgaben', `todo ${cur?.i || ''}`)}`;
    }
    return `<header class="top"><h1>Aufgaben</h1>${syncChip()}</header>${(capture = 'todo', captureBox(d))}
      <div class="masonry">${gs.map((g) => card(g.title, `<ul class="todos">${g.items.map(todoItem).join('')}</ul>`, { extra: `<span class="count">${g.items.length}</span>` })).join('') || '<p class="empty">Alles erledigt.</p>'}</div>`;
  },
  studium(d) {
    const ex = d.plan.exams.map((e) => {
      const tr = trackersOf(d, e);
      return card(`${emoji(e, d.c)} ${e.name}`.trim(), `<p class="m-kind">Kapitel</p><p class="when">${esc(niceDate(e.date, { weekday: 'long', day: 'numeric', month: 'long' }))}${e.time ? `, ${esc(e.time)} Uhr` : ''}</p>
        ${tr.map((t) => t.bars.map((b) => `<div class="bar"><span>${esc(b.label)}</span><progress max="${b.total}" value="${b.done}" aria-label="${esc(b.label)}"></progress><b>${b.done} / ${b.total}</b></div>`).join('') + (t.next ? `<p class="labeled"><span>Als Nächstes</span>${inline(t.next)}</p>` : '')).join('')}
        <p class="links"><a href="#" data-act="note" data-note="${esc(e.note || '')}">Notiz öffnen</a>${tr.map((t) => `<a href="#" data-act="note" data-note="${esc(t.note)}">${esc(t.note)}</a>`).join('')}</p>`,
      { extra: `<span class="count">${game.countdown(d.t, e.date)}</span>` });
    }).join('');
    const days = Array.from({ length: 7 }, (_, i) => v.addDays(d.t, i));
    return `<header class="top"><h1>Studium</h1>${syncChip()}</header>
      <div class="grid study"><div class="col">${card('Nächste 7 Tage', days.map((x, i) => `<details class="day"${i < 2 ? ' open' : ''}><summary>${i === 0 ? 'Heute' : i === 1 ? 'Morgen' : esc(niceDate(x, { weekday: 'long' }))}<small>${esc(niceDate(x, { day: '2-digit', month: '2-digit' }))}</small></summary>${planBlock(d.plan, x)}</details>`).join(''))}</div><div class="col exams">${ex}</div></div>`;
  },
  gebet(d) { return prayerView(d); },
  training(d) { return training.view(d, route); },
  wissen(d) {
    const head = `<header class="top"><h1>Vault</h1>${syncChip()}</header>`, list = files.list(d, route, query, results);
    if (!wide()) return head + files.stage() + list;
    const right = files.hasStage() ? files.stage() : route.path ? noteArticle(d, route.path) : '<p class="empty start">Wähle links eine Datei. Hochladen geht auch per Ziehen auf einen Ordner.</p>';
    return head + split(list, right, `wissen ${query}`, files.hasStage() ? 'upload' : route.path || '');
  },
  notiz(d) {
    if (wide()) return views.wissen(d);
    return `<header class="top"><button class="back" data-act="back" aria-label="Zurück">‹ Zurück</button>${syncChip()}</header>
      ${noteArticle(d, route.path)}`;
  },
  einstellungen() { return settings(); }
};

function noteArticle(d, path) {
  if (kindOf(path) !== 'note') return files.article(path);
  const text = d.get(path);
  return `<article class="note-view"><p class="crumb">${esc(path.split('/').slice(0, -1).join(' › '))}</p>
      ${/^#\s/m.test(text || '') ? '' : `<h1>${esc(path.split('/').pop().replace(/\.md$/, ''))}</h1>`}${text == null ? '<p class="empty">Diese Notiz gibt es nicht mehr.</p>' : markdown(text)}</article>`;
}

function settings() {
  const s = st.settings, first = !s.token;
  const links = first ? '' : `<ul class="notes more-links">${MORE.map((k) => `<li><button data-act="go" data-to="${k}">${icon(k)}<b>${NAV.find((x) => x[0] === k)[1]}</b></button></li>`).join('')}</ul>`;
  return `<header class="top"><h1>${first ? 'Mit dem Vault verbinden' : 'Mehr'}</h1>${first ? '' : syncChip()}</header>${links}${first || !st.config ? '' : game.editor(data())}
  ${first ? '' : card('Design', `<div class="seg" role="group" aria-label="Design">${THEMES.map(([k, l]) => `<button data-act="theme" data-theme-pick="${k}" aria-pressed="${k === window.theme.get()}">${l}</button>`).join('')}</div><p class="note">Automatisch richtet sich nach dem Gerät. Die Wahl gilt nur hier.</p>`)}
  ${card('Verbindung', `<form data-form="settings" class="settings">
    <label>GitHub-Name<input id="sOwner" value="${esc(s.owner)}" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="off"></label>
    <label>Vault-Repo<input id="sRepo" value="${esc(s.repo)}" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="off"></label>
    <label>Token<input id="sToken" type="password" placeholder="${first ? 'github_pat_…' : 'gespeichert, leer lassen zum Behalten'}" autocomplete="off"></label>
    <button class="primary">${first ? 'Verbinden' : 'Speichern'}</button>
    <p class="note">Der Token bleibt nur auf diesem Gerät. Er braucht Zugriff auf genau dieses eine Repo, mit „Contents: Read and write“. Trag ihn nie auf fremden oder dienstlichen Geräten ein.</p></form>`)}
  ${first ? '' : card('Dieses Gerät', `<p>${st.files.size} Dateien offline gespeichert${st.meta.syncedAt ? `, zuletzt abgeglichen ${esc(new Date(st.meta.syncedAt).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }))}` : ''}.</p><button class="danger" data-act="wipe">Abmelden und Daten hier löschen</button>`)}
  ${first ? '' : card('Tastenkürzel', `<dl class="keys">${KEYS.map(([k, t]) => `<div><dt>${k.map((x) => `<kbd>${esc(x)}</kbd>`).join(' ')}</dt><dd>${esc(t)}</dd></div>`).join('')}</dl>`, { cls: 'keycard' })}`;
}
const THEMES = [['light', 'Hell'], ['dark', 'Dunkel'], ['auto', 'Automatisch']];
const KEYS = [[['1', '–', '7'], 'Bereich wechseln'], [['N'], 'Gedanke festhalten'], [['T'], 'To-Do anlegen'], [['M'], 'Mahlzeit eintragen'], [['Strg', 'Enter'], 'Eingabe sichern'], [['/'], 'Suchen (auch Strg + K)'], [['↑', '↓'], 'In Listen bewegen'], [['Enter'], 'Öffnen'], [['X'], 'Gewählte Aufgabe abhaken'], [['Strg', 'Z'], 'Letzte Eingabe zurücknehmen'], [['Esc'], 'Eingabefeld verlassen'], [['?'], 'Diese Übersicht']];

/* ---------- Gebet ---------- */
const deviceTz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const geo = { busy: false, error: '' };
/** Gewählter Ort dieses Geräts, sonst der Standard aus lifeos.json. */
function prayerPlace(c) {
  const p = store.loadPlace(); if (p) return p;
  const s = c.prayer?.place; return s && Number.isFinite(s.lat) && Number.isFinite(s.lon) ? { kind: 'default', ...s } : null;
}
const placeTz = (p) => (p.kind === 'gps' ? deviceTz() : p.tz || deviceTz());
const placeTimes = (p) => (iso) => prayerTimes(iso, p.lat, p.lon, { ishaAngle: p.ishaAngle || 17 });
const clock = (date, tz) => new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: tz }).format(date);
const leftText = (ms) => { const m = Math.max(1, Math.ceil(ms / 6e4)), h = Math.floor(m / 60); return h ? `${h} Std. ${m % 60} min` : `${m} min`; };
const deg = (x, a, b) => `${Math.abs(x).toFixed(2).replace('.', ',')}° ${x < 0 ? b : a}`;

function prayerView(d) {
  const p = prayerPlace(d.c), head = `<header class="top"><h1>Gebetszeiten</h1>${syncChip()}</header>`;
  const own = d.c.prayer?.place ? [{ ...d.c.prayer.place }] : [], method = d.c.prayer?.method || 'diyanet';
  const cities = [...own, ...CITIES.filter((x) => !own.some((o) => o.name === x.name))];
  const since = p?.at && `${niceDate(v.isoDate(new Date(p.at)))} um ${clock(new Date(p.at), deviceTz())}`;
  const moved = p?.kind === 'gps' && p.tz && p.tz !== deviceTz(), old = p?.kind === 'gps' && Date.now() - new Date(p.at) > 24 * 36e5;
  const south = p && p.lat < LIMIT.rule;
  const placeCard = card('Ort', `
    <p class="place"><b>${p ? esc(p.kind === 'gps' ? 'Dein Standort' : p.name) : 'Noch kein Ort gewählt'}</b>
    <small>${!p ? 'Nutze deinen Standort oder wähle eine Stadt.' : p.kind === 'gps' ? `${deg(p.lat, 'N', 'S')}, ${deg(p.lon, 'O', 'W')}, ermittelt ${esc(since)}${p.acc ? `, auf etwa ${p.acc < 1000 ? '1 km' : `${Math.round(p.acc / 1000)} km`} genau` : ''}` : p.kind === 'city' ? `Von dir gewählt am ${esc(since)}` : 'Dein Standardort'}</small></p>
    ${moved ? '<p class="hint">Deine Zeitzone hat sich seitdem geändert. Ermittle den Standort neu.</p>' : old ? '<p class="hint">Der Standort ist älter als ein Tag. Bist du noch dort?</p>' : ''}
    ${p?.kind === 'gps' && p.acc > 25000 ? '<p class="hint">Der Standort ist sehr ungenau, wähle lieber eine Stadt.</p>' : ''}
    ${geo.error ? `<p class="hint" role="alert">${esc(geo.error)}</p>` : ''}
    <div class="place-actions"><button class="primary" data-act="locate"${geo.busy ? ' disabled' : ''}>${geo.busy ? 'Standort wird ermittelt' : p?.kind === 'gps' ? 'Standort aktualisieren' : 'Meinen Standort nutzen'}</button>
    <select id="cityPick" aria-label="Stadt wählen"><option value="">Stadt wählen</option>${cities.map((x) => `<option${p?.kind !== 'gps' && p?.name === x.name ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>
    ${south ? `<label class="angle">Ischa nach<select id="ishaPick"><option value="17"${p.ishaAngle === 16 ? '' : ' selected'}>17° (Türkei, Spanien, Saudi-Arabien)</option><option value="16"${p.ishaAngle === 16 ? ' selected' : ''}>16° (Italien, Frankreich)</option></select></label><p class="note">So weit südlich nutzt Diyanet je nach Land einen anderen Winkel für Ischa. Der Unterschied sind etwa 5 bis 11 Minuten.</p>` : ''}
    <p class="note">Dein Standort bleibt auf diesem Gerät, gerundet auf etwa 1 km. Er wird nur beim Tippen abgefragt.</p>`, { cls: 'place-card' });
  if (method !== 'diyanet') return `${head}<p class="hint">Die Methode „${esc(method)}“ aus lifeos.json kennt die App nicht. Unterstützt wird „diyanet“.</p>`;
  if (!p) return `${head}<div class="grid pray"><div class="col">${placeCard}</div></div>`;

  const tz = placeTz(p), now = new Date(), t0 = isoIn(now, tz), times = placeTimes(p), t = times(t0), nx = nextPrayer(now, tz, times);
  if (!t || !nx) return `${head}<div class="grid pray"><div class="col">${card('Heute', '<p class="empty">Für diesen Ort gelten im hohen Norden oder tiefen Süden Sonderregeln, die die App nicht berechnet. Schau bitte auf <a href="https://namazvakitleri.diyanet.gov.tr/de-DE" target="_blank" rel="noopener noreferrer">namazvakitleri.diyanet.gov.tr</a> nach.</p>')}</div><div class="col">${placeCard}</div></div>`;
  const list = NAMES.map(([k, name]) => `<li class="${k === nx.key && nx.iso === t0 ? 'next' : t[k] <= now ? 'past' : ''}${k === 'sunrise' ? ' sun' : ''}"><span>${name}</span><time>${clock(t[k], tz)}</time></li>`).join('');
  const week = Array.from({ length: 7 }, (_, i) => v.addDays(t0, i)).map((iso, i) => { const x = times(iso); return `<tr${i ? '' : ' class="now"'}><th scope="row">${esc(niceDate(iso, { weekday: 'short' }))}<small>${esc(niceDate(iso, { day: '2-digit', month: '2-digit' }))}</small></th>${NAMES.map(([k]) => `<td>${x ? clock(x[k], tz) : '–'}</td>`).join('')}</tr>`; }).join('');
  return `${head}<div class="grid pray"><div class="col">
    <section class="card nextup" data-next="${nx.at.getTime()}" data-day="${t0}"><p>Nächstes Gebet${nx.iso > t0 ? ' (morgen)' : ''}</p><h2>${nx.name}<time>${clock(nx.at, tz)}</time></h2><p class="left">in <b data-left>${leftText(nx.at - now)}</b></p>${nx.fajrUntil ? `<p class="note">Fadschr endet um ${clock(nx.fajrUntil, tz)} mit dem Sonnenaufgang.</p>` : ''}</section>
    ${card(niceDate(t0, { weekday: 'long', day: 'numeric', month: 'long' }), `<ol class="prayers">${list}</ol>${tz !== deviceTz() ? `<p class="note">Uhrzeiten in der Ortszeit von ${esc(p.name || 'dort')}.</p>` : ''}`, { extra: `<span class="count">${esc(p.kind === 'gps' ? 'Dein Standort' : p.name)}</span>` })}
  </div><div class="col">
    ${card('Diese Woche', `<table class="week"><thead><tr><th></th>${NAMES.map(([k, n]) => `<th scope="col">${k === 'sunrise' ? 'Aufgang' : n}</th>`).join('')}</tr></thead><tbody>${week}</tbody></table><p class="note">Auf dem Gerät berechnet nach den Kriterien von Diyanet, keine amtliche Tabelle. Einzelne Zeiten können 1 bis 3 Minuten abweichen, plane beim Fasten einen kleinen Puffer ein. <a href="https://namazvakitleri.diyanet.gov.tr/de-DE" target="_blank" rel="noopener noreferrer">Offizielle Zeiten</a></p>`)}
    ${placeCard}
  </div></div>`;
}
function locate() {
  if (!navigator.geolocation) { geo.error = 'Dieses Gerät gibt keinen Standort weiter. Wähle bitte eine Stadt.'; return render(); }
  geo.busy = true; geo.error = ''; render();
  navigator.geolocation.getCurrentPosition(({ coords: k }) => {
    const r = (x) => Math.round(x * 100) / 100, prev = store.loadPlace();
    store.savePlace({ kind: 'gps', lat: r(k.latitude), lon: r(k.longitude), acc: Math.round(k.accuracy), at: new Date().toISOString(), tz: deviceTz(), ...(prev?.kind === 'gps' && prev.ishaAngle ? { ishaAngle: prev.ishaAngle } : {}) });
    geo.busy = false; render();
  }, (e) => {
    geo.busy = false; geo.error = e.code === 1 ? 'Der Standort ist nicht freigegeben. Erlaube ihn in den Einstellungen des Browsers oder wähle eine Stadt.' : e.code === 3 ? 'Der Standort kam nicht rechtzeitig. Versuch es noch einmal oder wähle eine Stadt.' : 'Der Standort ließ sich nicht ermitteln. Wähle bitte eine Stadt.'; render();
  }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 0 });
}
function pickCity(name) {
  const c = st.config, own = c.prayer?.place; geo.error = '';
  if (own?.name === name) store.savePlace(null); // Standard aus lifeos.json
  else { const x = CITIES.find((y) => y.name === name); if (x) store.savePlace({ kind: 'city', ...x, at: new Date().toISOString() }); }
  render();
}
setInterval(() => { // Restzeit nachführen; bei Gebetswechsel oder neuem Tag ganz neu zeichnen
  const n = $('.nextup'); if (!n || document.hidden) return;
  const ms = n.dataset.next - Date.now(), p = prayerPlace(st.config);
  if (ms <= 0 || isoIn(new Date(), placeTz(p)) !== n.dataset.day) return render();
  const e = $('[data-left]', n), text = leftText(ms); if (e.textContent !== text) e.textContent = text;
}, 5000);

/* ---------- Wissen ---------- */
const fold = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss');
const idx = new Map();
function results(d) {
  const notes = [...st.files].filter(([p]) => p.endsWith('.md') && visible(p));
  const terms = fold(query).split(/\s+/).filter(Boolean);
  const link = (p, sub) => `<li><button data-act="open" data-path="${esc(p)}"${p === route.path ? ' aria-current="true"' : ''}><b>${esc(p.split('/').pop().replace(/\.md$/, ''))}</b><small>${sub}</small></button></li>`;
  if (!terms.length) return files.browse(route);
  const hits = [];
  for (const [p, f] of notes) {
    let e = idx.get(p); if (e?.sha !== f.sha) { e = { sha: f.sha, title: fold(p.split('/').pop()), path: fold(p), body: fold(f.text) }; idx.set(p, e); }
    let score = 0;
    for (const t of terms) { const n = e.title.includes(t) ? 40 : e.path.includes(t) ? 8 : 0; const b = e.body.split(t).length - 1; if (!n && !b) { score = -1; break; } score += n + Math.min(b, 12); }
    if (score > 0) hits.push({ p, f, score: score - (p.startsWith(d.c.diaryDir) ? 15 : 0) });
  }
  for (const e of st.tree) if (kindOf(e.path) !== 'note' && terms.every((t) => fold(e.path).includes(t))) hits.push({ p: e.path, f: null, score: terms.every((t) => fold(e.path.split('/').pop()).includes(t)) ? 45 : 6 });
  hits.sort((a, b) => b.score - a.score);
  if (!hits.length) return `<p class="empty">Nichts gefunden für „${esc(query)}“.</p>`;
  return `<p class="note">${hits.length} Treffer</p><ul class="notes">${hits.slice(0, 40).map(({ p, f }) => {
    if (!f) return link(p, esc(p.split('/').slice(0, -1).join(' › ')));
    const l = f.text.split('\n').find((x) => terms.some((t) => fold(x).includes(t)) && !/^(tags|---)/.test(x)) || '';
    let s = v.plain(l.replace(/^[>#\s|*-]+/, '').replace(/^\[[ xX]\]\s*/, '').replace(/[\s|]+$/, '').replace(/\s*\|\s*/g, ' · ')); const at = Math.max(0, fold(s).indexOf(terms[0]) - 40); s = (at ? '…' : '') + s.slice(at, at + 150);
    return link(p, `${esc(p.split('/').slice(0, -1).join(' › '))}<br>${esc(s)}`);
  }).join('')}</ul>`;
}
const anyFile = (n) => { const x = n.normalize('NFC').toLowerCase(); return st.tree.find((e) => { const p = e.path.normalize('NFC').toLowerCase(); return p === x || p.endsWith(`/${x}`); })?.path; };
function resolveNote(name) {
  const n = name.split('#')[0].replace(/\.md$/, ''), md = [...st.files.keys()].filter((p) => p.endsWith('.md'));
  return md.find((p) => p === `${n}.md`) || md.find((p) => p.endsWith(`/${n}.md`)) || md.find((p) => p.toLowerCase().endsWith(`/${n.toLowerCase()}.md`)) || anyFile(name.split('#')[0]);
}

/* ---------- Rendern ---------- */
function go(r, how = 'push') { route = r; if (r.name === 'heute') capture = 'gedanke'; history[how === 'replace' ? 'replaceState' : 'pushState'](r, ''); render(); window.scrollTo(0, 0); }
function render() {
  if (!st.settings.token) route = { name: 'einstellungen' };
  const act = document.activeElement, sig = act?.dataset?.act ? JSON.stringify({ ...act.dataset }) : '', nth = sig ? [...view.querySelectorAll(`[data-act="${act.dataset.act}"]`)].indexOf(act) : -1;
  const scrolls = new Map([...view.querySelectorAll('[data-pane]')].map((e) => [e.dataset.pane, e.scrollTop]));
  const keep = [...view.querySelectorAll('input,textarea,select')].map((e) => [e.id, e.value]), focus = document.activeElement?.id, sel = document.activeElement?.selectionStart;
  const opened = [...view.querySelectorAll('details')].map((x) => x.open), was = view.dataset.route;
  const ready = st.config || route.name === 'einstellungen';
  $('#nav').innerHTML = st.settings.token ? NAV.map(([k, l]) => `<button data-act="go" data-to="${k}" class="${MORE.includes(k) ? 'side-only' : k === 'einstellungen' && (MORE.includes(route.name) || route.name === 'notiz') ? 'holds' : k === 'training' && training.running() ? 'busy' : ''}"${route.name === k || (k === 'wissen' && route.name === 'notiz') ? ' aria-current="page"' : ''}>${icon(k)}<span>${l}</span><kbd aria-hidden="true">${NAV.findIndex((x) => x[0] === k) + 1}</kbd></button>`).join('') : '';
  document.body.classList.toggle('no-nav', !st.settings.token); document.body.classList.toggle('training-live', training.isLive(route));
  const html = (st.problem ? `<div class="problem" role="alert"><p>${esc(st.problem)}</p><button data-act="dismiss">Verstanden</button></div>` : '')
    + (ready ? views[route.name](route.name === 'einstellungen' ? null : data()) : `<header class="top"><h1>LifeOS</h1>${syncChip()}</header><p class="empty">Dein Vault wird zum ersten Mal geladen.</p>`);
  paint(html);
  view.className = route.name === 'notiz' && wide() ? 'wissen' : route.name;
  document.body.classList.toggle('splitted', !!$('.split', view));
  view.dataset.route = JSON.stringify({ ...route, quest: undefined }) + capture; training.mounted(); files.mounted(route); squeeze(); const y = window.scrollY;
  if (was === view.dataset.route) {
    keep.forEach(([id, val]) => { const e = id && !/Pick$|^(kg|reps)-|^upDir$/.test(id) && document.getElementById(id); if (e && val) e.value = val; });
    view.querySelectorAll('details').forEach((x, i) => { if (opened[i] !== undefined) x.open = opened[i]; });
    if (focus) { const e = document.getElementById(focus); if (e) { e.focus({ preventScroll: true }); try { if (sel != null) e.setSelectionRange(sel, sel); } catch { /* select */ } } }
  }
  if (was === view.dataset.route && window.scrollY !== y) window.scrollTo(0, y);
  const q = $('#q'); if (q && query && q.value !== query) q.value = query;
  view.querySelectorAll('[data-pane]').forEach((e) => { e.scrollTop = scrolls.get(e.dataset.pane) || 0; });
  if (sig && document.activeElement === document.body) { // Tastaturfokus auf demselben Element halten, sonst auf dem Nachrücker
    const same = [...view.querySelectorAll(`[data-act="${JSON.parse(sig).act}"]`)];
    (same.find((e) => JSON.stringify({ ...e.dataset }) === sig) || (JSON.parse(sig).act === 'done' ? same[Math.min(nth, same.length - 1)] : null))?.focus({ preventScroll: true });
  }
  view.querySelectorAll('[data-grow]').forEach((e) => { e.style.flexGrow = e.dataset.grow; });
  quest.sync(route, st.config && st.settings.token ? data() : null);
}

/** Neu zeichnen. Ein geöffnetes PDF bleibt dabei stehen, sonst spränge es bei jedem Abgleich auf Seite 1. */
function paint(html) {
  const t = document.createElement('template'); t.innerHTML = html;
  const old = $('[data-live]', view), now = t.content.querySelector('[data-live]');
  if (!old || !now || old.dataset.live !== now.dataset.live || !$('.split', view) !== !t.content.querySelector('.split')) { view.replaceChildren(t.content); return; }
  for (const sel of ['.pane.list', '.top', '.problem']) { const a = $(sel, view), b = t.content.querySelector(sel); if (a && b) a.replaceWith(b); else if (a) a.remove(); else if (b) view.prepend(b); }
}

/** Am PC so viele Zeilen zeigen, wie ohne Scrollen passen. Aufgaben kürzen unten, Erledigtes oben (Neuestes bleibt). */
function squeeze() {
  const trim = (c, fromEnd, label, min) => {
    if (!c) return; const li = [...c.querySelectorAll('li')], more = $('.more', c); if (!more) return;
    li.forEach((x) => { x.hidden = false; }); const over = () => c.getBoundingClientRect().bottom + window.scrollY > innerHeight - 16;
    if (!wide() || !over()) return; more.hidden = false;
    for (let n = 0; n < li.length - min && over(); n++) { li[fromEnd ? li.length - 1 - n : n].hidden = true; label?.(more, n + 1, li.length); }
  };
  const done = $('.done-card .more', view); if (done) done.hidden = true;
  if (!showAll) trim($('.task-card', view), true, null, 0);
  trim($('.done-card', view), false, (b, n, all) => { b.textContent = n === all ? `${all} Sachen im Tagebuch ansehen` : `${n} weitere im Tagebuch`; }, 0);
}

let toastTimer;
function toast(msg, undoId) {
  const t = $('#toast'); t.innerHTML = `<span>${esc(msg)}</span>${undoId ? `<button data-act="undo" data-id="${esc(undoId)}">Rückgängig</button>` : ''}`; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 4800);
}

/* ---------- Ereignisse ---------- */
const actions = {
  ...training.actions, ...files.actions, ...game.actions, ...quest.actions,
  go: (e) => go({ name: e.dataset.to }), pick: (e) => { picked = e.dataset.item; render(); }, sync: () => store.sync(), all: () => { showAll = !showAll; render(); },
  mode: (e) => { const t = $('#capText')?.value; capture = e.dataset.mode; render(); const n = $('#capText'); if (n) { n.value = t || ''; n.focus(); } },
  done: (e) => { game.todoDone(e.dataset.item); const id = store.push({ type: 'todo.done', item: e.dataset.item, date: today() }); toast('Erledigt', id); },
  supp: (e) => store.push({ type: 'supp.set', raw: e.dataset.raw, on: e.getAttribute('aria-pressed') !== 'true', date: today() }),
  undo: (e) => { game.calm(); toast(store.undo(e.dataset.id) ? 'Rückgängig gemacht' : 'Schon gespeichert, bitte im Vault ändern'); },
  note: (e) => { const p = resolveNote(e.dataset.note); if (p) { if (wide() && route.name !== 'wissen' && route.name !== 'notiz') query = ''; go({ name: 'notiz', path: p }); } else toast('Diese Notiz gibt es noch nicht'); },
  theme: (e) => { window.theme.set(e.dataset.themePick); render(); },
  open: (e) => go({ name: 'notiz', path: e.dataset.path }),
  expand: (e) => e.classList.toggle('clamp'), locate, back: () => history.back(), dismiss: () => { st.problem = ''; render(); },
  wipe: async () => { if (training.running() && !confirm('Ein Training läuft noch und geht dabei verloren. Trotzdem fortfahren?')) return; if (confirm(st.outbox.length ? `${st.outbox.length} Eingaben sind noch nicht im Vault und gehen verloren. Trotzdem löschen?` : 'Token und gespeicherte Notizen auf diesem Gerät löschen? Der Vault bleibt unverändert.')) { await store.wipe(); location.reload(); } }
};
document.addEventListener('click', (ev) => { const e = ev.target.closest('[data-act]'); if (!e) return; ev.preventDefault(); actions[e.dataset.act]?.(e); });
document.addEventListener('submit', (ev) => {
  ev.preventDefault();
  if (game.onSubmit(ev.target)) return;
  if (ev.target.dataset.form === 'settings') {
    const s = st.settings, tok = $('#sToken').value.trim();
    store.saveSettings({ ...s, owner: $('#sOwner').value.trim(), repo: $('#sRepo').value.trim(), token: tok || s.token });
    if (st.settings.token) { go({ name: 'heute' }); store.sync(); } return;
  }
  const text = $('#capText').value.trim(); if (!text) return;
  let id;
  if (capture === 'gedanke') id = store.push({ type: 'brain.add', text });
  if (capture === 'todo') id = store.push({ type: 'todo.add', text, group: $('#capGroup').value });
  if (capture === 'essen') id = store.push({ type: 'meal.add', text, kcal: v.parseNumber($('#capKcal').value) || 0, date: today() });
  $('#capText').value = ''; if ($('#capKcal')) $('#capKcal').value = '';
  toast({ gedanke: 'In den Brain Dump gelegt', todo: 'To-Do angelegt', essen: 'Mahlzeit eingetragen' }[capture], id);
});
document.addEventListener('input', (ev) => {
  if (training.onInput(ev.target) || files.onInput(ev.target)) return;
  if (ev.target.id === 'q') { query = ev.target.value; $('#results').innerHTML = results(data()); }
  if (ev.target.id === 'capText') { ev.target.style.height = 'auto'; ev.target.style.height = `${ev.target.scrollHeight}px`; }
});
document.addEventListener('change', (ev) => {
  if (files.onChange(ev.target) || game.onChange(ev.target)) return;
  if (ev.target.id === 'cityPick' && ev.target.value) pickCity(ev.target.value);
  if (ev.target.id === 'ishaPick') { const { kind, ...p } = prayerPlace(st.config); store.savePlace({ ...p, kind: kind === 'default' ? 'city' : kind, at: p.at || new Date().toISOString(), ishaAngle: Number(ev.target.value) }); render(); }
});
document.addEventListener('keydown', (ev) => {
  if (ev.target.id === 'capText' && ev.key === 'Enter' && !ev.isComposing && !ev.shiftKey && (capture !== 'gedanke' || ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); ev.target.form.requestSubmit(); }
});
/* Tastatur: einzelne Tasten nur außerhalb von Eingabefeldern */
const startCapture = (mode) => { if (route.name !== 'heute' && !(mode === 'todo' && route.name === 'aufgaben')) go({ name: 'heute' }); capture = mode; render(); $('#capText')?.focus(); };
const startSearch = () => { if (!$('#q')) go({ name: 'wissen' }); $('#q')?.focus(); $('#q')?.select(); };
function moveInList(step) {
  const items = [...view.querySelectorAll('.notes button, .tree button, .pick')]; if (!items.length) return false;
  const at = items.indexOf(document.activeElement), cur = at >= 0 ? at : items.findIndex((e) => e.hasAttribute('aria-current'));
  if (at < 0 && document.activeElement?.closest?.('.pane.body')) return false; // dort scrollen die Pfeile den Text
  if (step < 0 && at === 0 && $('#q')) { $('#q').focus(); return true; }
  const next = items[Math.max(0, Math.min(items.length - 1, at < 0 && cur < 0 ? 0 : cur + step))];
  next.focus(); next.scrollIntoView({ block: 'nearest' }); if (next.dataset.act === 'pick') next.click(); return true;
}
document.addEventListener('keydown', (ev) => {
  if (!st.settings.token || ev.defaultPrevented || ev.altKey || quest.isOpen()) return;
  const field = /^(INPUT|TEXTAREA|SELECT)$/.test(ev.target.tagName), mod = ev.ctrlKey || ev.metaKey, k = ev.key.toLowerCase();
  const run = (fn) => { ev.preventDefault(); fn(); };
  if (mod && k === 'k') return run(startSearch);
  if (mod && k === 'z' && !field && !$('#toast').hidden && $('#toast [data-act="undo"]')) return run(() => $('#toast [data-act="undo"]').click());
  if (mod) return;
  if (ev.key === 'Escape' && field) return run(() => ev.target.blur());
  if ((k === 'arrowdown' || k === 'arrowup') && (!field || (ev.target.id === 'q' && k === 'arrowdown'))) { if (moveInList(k === 'arrowdown' ? 1 : -1)) ev.preventDefault(); return; }
  if ((k === 'arrowright' || k === 'arrowleft') && !field) { if (files.onArrow(document.activeElement, k === 'arrowright')) ev.preventDefault(); return; }
  if (field || ev.repeat) return;
  if (/^[1-7]$/.test(k)) return run(() => go({ name: NAV[k - 1][0] }));
  if (k === 'n') return run(() => startCapture('gedanke'));
  if (k === 't') return run(() => startCapture('todo'));
  if (k === 'm') return run(() => startCapture('essen'));
  if (k === '/') return run(startSearch);
  if (k === '?') return run(() => go({ name: 'einstellungen' }));
  if (k === 'x' && route.name === 'aufgaben') { const b = $('.todos .on .check', view); if (b) run(() => { picked = b.closest('li').nextElementSibling?.querySelector('.pick')?.dataset.item || null; b.click(); }); }
});
wideMq.addEventListener('change', () => render());
let lastFit = fit();
window.addEventListener('resize', () => { const n = fit(); if (n !== lastFit) { lastFit = n; render(); } else squeeze(); });
window.addEventListener('popstate', (ev) => { route = ev.state || { name: 'heute' }; render(); });
window.addEventListener('online', () => store.sync());
document.addEventListener('visibilitychange', () => { if (st.settings.token && (!document.hidden || st.outbox.length)) store.sync(); });
setInterval(() => { if (!document.hidden && st.settings.token) store.sync(); }, 120000);

// Während des Trainings zeichnet der Abgleich nur die Statusanzeige neu, damit nichts unter dem Finger springt
let shownProblem = '';
store.subscribe(() => { if (st.config) training.reconcile(data()); if (training.isLive(route) && view.classList.contains('training') && st.problem === shownProblem) { const c = $('.sync', view); if (c) c.outerHTML = syncChip(); return; } shownProblem = st.problem; render(); });
training.init({ go, render, toast, syncChip, data });
game.init({ render, toast, today, data });
quest.init({ resolveNote, trackersOf, niceDate,
  // Aus einer Quest heraus wird ersetzt statt gestapelt, damit ein Zurück immer auf die Seite führt
  open: (q) => { const r = { ...route, quest: q }; history[route.quest ? 'replaceState' : 'pushState'](r, ''); route = r; render(); },
  closed: () => { if (route.quest) { route = { ...route, quest: undefined }; history.back(); } } });
files.init({ go, render, toast, niceDay: (iso) => (iso === today() ? 'Heute' : iso === v.addDays(today(), -1) ? 'Gestern' : niceDate(iso, { weekday: 'long', day: 'numeric', month: 'long' })), show: () => (route.name === 'wissen' || (wide() && route.name === 'notiz') ? render() : go({ name: 'wissen' })) });
await store.init();
if (st.config) training.reconcile(data());
if (training.running()) route = { name: 'training', sub: 'workout' };
history.replaceState(route, ''); render();
if (st.settings.token) store.sync();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then((r) => r.active?.postMessage('shell')).catch(() => {});
