/* Bereich Vault: Ordnerbaum, Dateien ansehen, hochladen, zuletzt geändert. Logik in files.js, Netz in store.js. */
import * as F from './files.js';
import * as store from './store.js';
import { esc } from './md.js';

const $ = (s, r = document) => r.querySelector(s);
const st = store.state;
let ui, tab = 'baum', dir = null, revealed = null, structure = true, cache = { of: null, tree: null };
const open = new Set();
let staged = [], busy = false, stageError = '', nextId = 1;
let cur = { key: null };                                   // gerade geladene Datei, nur im Arbeitsspeicher
let recent = { commits: [], page: 0, more: false, head: null, state: 'leer', error: '' };
const iOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const canEmbed = () => navigator.pdfViewerEnabled && !iOS; // iPhone und iPad zeigen eingebettet nur die erste Seite
const touch = () => matchMedia('(pointer: coarse)').matches;

const inbox = () => F.dirOf(st.config?.brainDump || '') || st.dirs[0] || '';
const target = () => (dir && st.dirs.includes(dir) ? dir : inbox());
const tree = () => { if (cache.of !== st.tree) cache = { of: st.tree, tree: F.buildTree(st.tree, st.dirs) }; return cache.tree; };
export const find = (path) => st.tree.find((e) => e.path === path);
const reveal = (path) => { for (let d = F.dirOf(path); d; d = F.dirOf(d)) open.add(d); };

/* ---------- Linke Seite ---------- */
const GLYPH = { note: 'M6 3h9l4 4v14H6zM9 11h7M9 15h7', pdf: 'M6 3h9l4 4v14H6zM9 17v-5h1.5a1.5 1.5 0 0 1 0 3H9', image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 9.5h.01', text: 'M6 3h9l4 4v14H6zM10 11l-2 2.5 2 2.5M14 11l2 2.5-2 2.5', other: 'M6 3h9l4 4v14H6zM15 3v4h4' };
export const glyph = (p) => `<svg class="gl" viewBox="0 0 24 24" aria-hidden="true"><path d="${GLYPH[F.kindOf(p)]}"/></svg>`;
const label = (p) => F.baseName(p).replace(/\.md$/i, '');

export function list(d, route, query, results) {
  if (route.path && revealed !== route.path) { revealed = route.path; reveal(route.path); dir = F.dirOf(route.path) || dir; }
  return `<input id="q" type="search" placeholder="Im ganzen Vault suchen" aria-label="Im ganzen Vault suchen" autocomplete="off">
    <div id="results">${query ? results(d) : browse(route)}</div>`;
}
export function browse(route) {
  return `<div class="vault-bar"><div class="seg" role="group" aria-label="Ansicht"><button data-act="f-tab" data-tab="baum" aria-pressed="${tab === 'baum'}">Ordner</button><button data-act="f-tab" data-tab="neu" aria-pressed="${tab === 'neu'}">Zuletzt geändert</button></div>
    ${tab === 'baum' ? `<button class="up-btn" data-act="f-pick"><b>Dateien hochladen</b><small>nach ${esc(F.baseName(target()))}</small></button>` : ''}</div>
    ${tab === 'neu' ? changes(route) : `<div class="tree" role="group" aria-label="Ordner">${branch('', route)}</div>`}`;
}
function branch(d, route) {
  const n = tree().get(d); if (!n) return '';
  const rows = n.dirs.map((x) => { const on = open.has(x), c = tree().get(x).count; return `<li><button class="dir${x === target() ? ' target' : ''}" data-act="f-dir" data-dir="${esc(x)}" aria-expanded="${on}"><i class="chev"></i><span>${esc(F.baseName(x))}</span><small>${c || 'leer'}</small></button>${on ? branch(x, route) : ''}</li>`; }).join('')
    + n.files.map((f) => `<li><button class="file" data-act="open" data-path="${esc(f.path)}"${f.path === route.path ? ' aria-current="true"' : ''}>${glyph(f.path)}<span>${esc(label(f.path))}</span></button></li>`).join('');
  return `<ul>${rows || (d ? '<li class="none">Noch keine Dateien</li>' : '')}</ul>`;
}

/* ---------- Zuletzt geändert ---------- */
const localDay = (iso) => { const x = new Date(iso); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
async function loadRecent(more = false) {
  if (recent.state === 'lädt') return;
  if (!more && recent.head === st.meta.head && recent.state === 'da') return;
  const page = more ? recent.page + 1 : 1; recent = { ...recent, state: 'lädt', error: '' }; ui.render();
  try { const head = st.meta.head, r = await store.recentCommits(page); recent = { commits: more ? [...recent.commits, ...r.commits] : r.commits, page, more: r.more, head, state: 'da', error: '' }; }
  catch (e) { recent = { ...recent, state: recent.commits.length ? 'da' : 'fehler', error: store.reason(e) }; }
  ui.render();
}
function changes(route) {
  if (recent.state === 'leer' || (recent.state === 'lädt' && !recent.commits.length)) return '<p class="empty pad">Änderungen werden geladen.</p>';
  const days = F.changesByDay(recent.commits, localDay).map((x) => ({ ...x, items: x.items.filter((i) => !structure || i.status !== 'modified') })).filter((x) => x.items.length);
  return `<label class="switch"><input type="checkbox" id="fStruct"${structure ? ' checked' : ''}><span>Nur neue, verschobene und gelöschte Dateien</span></label>
    ${recent.error ? `<p class="hint" role="alert">Änderungen lassen sich gerade nicht laden: ${esc(recent.error)}. <button class="more" data-act="f-retry">Noch einmal</button></p>` : ''}
    ${days.map((x) => `<h3 class="day-h">${esc(ui.niceDay(x.day))}</h3><ul class="notes changes">${x.items.map((i) => {
      const inner = `<b><i class="st ${i.status}">${F.STATUS[i.status] || 'geändert'}</i>${esc(label(i.path))}</b><small>${esc(F.dirOf(i.path).replace(/\//g, ' › ') || 'oberste Ebene')}${i.from ? `<br>vorher: ${esc(i.from.replace(/\//g, ' › '))}` : ''}<br>${new Date(i.date).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr, ${esc(i.source)}</small>`;
      return `<li>${find(i.path) ? `<button data-act="open" data-path="${esc(i.path)}"${i.path === route.path ? ' aria-current="true"' : ''}>${inner}</button>` : `<div class="gone">${inner}</div>`}</li>`; }).join('')}</ul>`).join('') || (recent.error ? '' : '<p class="empty pad">In den letzten Änderungen kam nichts dazu und nichts weg.</p>')}
    ${recent.more ? `<button class="more" data-act="f-more"${recent.state === 'lädt' ? ' disabled' : ''}>${recent.state === 'lädt' ? 'Lädt' : 'Ältere zeigen'}</button>` : ''}`;
}

/* ---------- Datei ansehen ---------- */
function release() { cur.abort?.abort(); if (cur.url) URL.revokeObjectURL(cur.url); cur = { key: null }; }
async function start(e) {
  const me = cur; me.state = 'lädt'; me.abort = new AbortController();
  try {
    const blob = await store.loadFile(e, me.abort.signal); if (cur !== me) return;
    me.blob = blob; me.url = URL.createObjectURL(blob); if (F.kindOf(e.path) === 'text') me.text = blob.size <= F.LIMIT.text ? new TextDecoder().decode(await blob.arrayBuffer()) : null;
    me.state = 'da';
  } catch (x) { if (cur !== me) return; me.state = 'fehler'; me.error = navigator.onLine ? store.reason(x) : 'Du bist offline. Dateien außer Notizen brauchen Netz.'; }
  ui.render();
}
export function article(path) {
  const e = find(path), kind = F.kindOf(path), name = F.baseName(path), crumb = `<p class="crumb">${esc(F.dirOf(path).replace(/\//g, ' › '))}</p>`;
  if (!e) { return `<article class="note-view">${crumb}<h1>${esc(name)}</h1><p class="empty">Diese Datei gibt es nicht mehr.</p></article>`; }
  const key = `${e.path}|${e.sha}`; if (cur.key !== key) { release(); cur = { key, state: 'wartet' }; if ((e.size || 0) <= F.LIMIT.auto && (kind !== 'other')) start(e); }
  const gh = `<a class="btn2" href="${esc(store.githubUrl(path))}" target="_blank" rel="noopener noreferrer">Auf GitHub ansehen</a>`;
  const save = touch() ? '<button class="primary" data-act="f-share">Öffnen oder teilen</button>' : `<a class="primary" href="${esc(cur.url || '')}" download="${esc(name)}">Herunterladen</a>`;
  let body = '';
  if (cur.state === 'wartet') body = `<p><button class="primary" data-act="f-load">Datei laden (${F.fmtSize(e.size || 0)})</button></p>`;
  if (cur.state === 'lädt') body = '<p class="empty" role="status">Datei wird geladen.</p>';
  if (cur.state === 'fehler') body = `<p class="hint" role="alert">Laden hat nicht geklappt: ${esc(cur.error)}</p><p><button class="primary" data-act="f-load">Noch einmal</button></p>`;
  if (cur.state === 'da') {
    if (kind === 'image') body = `<img class="pic" src="${esc(cur.url)}" alt="${esc(name)}">`;
    else if (kind === 'pdf' && canEmbed()) body = `<iframe class="pdf" data-live="${esc(key)}" src="${esc(cur.url)}" title="${esc(name)}"></iframe>`;
    else if (kind === 'pdf') body = '<p class="note">Tippe auf „Öffnen oder teilen“, um das PDF zu lesen, etwa in Dateien oder Bücher.</p>';
    else if (kind === 'text' && cur.text != null) body = `<pre class="plain"><code>${esc(cur.text)}</code></pre>`;
    else body = '<p class="note">Für diesen Dateityp gibt es hier keine Vorschau.</p>';
  }
  return `<article class="note-view file-view${kind === 'pdf' ? ' tall' : ''}">${crumb}<h1>${esc(name)}</h1><p class="note">${esc(F.extOf(path).toUpperCase() || 'Datei')}, ${F.fmtSize(e.size || 0)}</p><p class="file-actions">${cur.state === 'da' ? save : ''}${gh}</p>${body}</article>`;
}

/* ---------- Hochladen ---------- */
const problem = (it) => F.checkUpload(F.cleanName(it.name, it.file.name), it.file.size, target());
const nameNote = (it) => {
  const n = F.cleanName(it.name, it.file.name), bad = problem(it); if (bad) return `<span class="bad">${esc(bad)}</span>`;
  const same = staged.slice(0, staged.indexOf(it)).map((x) => `${target()}/${F.cleanName(x.name, x.file.name)}`), p = `${target()}/${n}`, free = F.freePath(p, F.takenSet([...st.tree.map((e) => e.path), ...same]));
  return free !== p ? `Gibt es dort schon. Wird als „${esc(F.baseName(free))}“ gespeichert.` : n !== it.name ? `Wird als „${esc(n)}“ gespeichert.` : '';
};
export const hasStage = () => staged.length > 0;
export function stage() {
  if (!staged.length) return '';
  const ok = staged.every((it) => !problem(it)), sum = staged.reduce((n, x) => n + x.file.size, 0), over = sum > F.LIMIT.total;
  return `<section class="card stage"><header><h2>Hochladen</h2>${busy ? '' : '<button class="more" data-act="f-cancel">Abbrechen</button>'}</header>
    <label>Ordner<select id="upDir"${busy ? ' disabled' : ''}>${[...st.dirs].sort((a, b) => a.localeCompare(b, 'de', { numeric: true })).map((x) => `<option value="${esc(x)}"${x === target() ? ' selected' : ''}>${esc(x.replace(/\//g, ' › '))}</option>`).join('')}</select></label><p class="note">Ziel: ${esc(target().replace(/\//g, ' › '))}</p>
    <ul class="up-list">${staged.map((it) => `<li><div class="up-row"><input id="up-${it.id}" data-up="${it.id}" value="${esc(it.name)}" aria-label="Dateiname"${busy ? ' disabled' : ''} autocapitalize="off" autocorrect="off" spellcheck="false">${busy ? '' : `<button class="x" data-act="f-drop" data-id="${it.id}" aria-label="${esc(it.name)} entfernen">×</button>`}</div>
      <small>${F.fmtSize(it.file.size)}<span data-note="${it.id}">${((t) => (t ? `. ${t}` : ''))(nameNote(it))}</span></small>${busy ? `<progress data-bar="${it.id}" max="1" value="${it.done || 0}"></progress>` : ''}</li>`).join('')}</ul>
    ${over ? `<p class="hint">Zusammen ${F.fmtSize(sum)}. Möglich sind ${F.fmtSize(F.LIMIT.total)} auf einmal.</p>` : ''}${stageError ? `<p class="hint" role="alert">Noch nicht hochgeladen: ${esc(stageError)}</p>` : ''}
    <button class="primary wide-btn" data-act="f-send"${busy || !ok || over ? ' disabled' : ''}>${busy ? 'Wird hochgeladen' : `${staged.length === 1 ? '1 Datei' : `${staged.length} Dateien`} hochladen (${F.fmtSize(sum)})`}</button></section>`;
}
export function add(files, into) {
  const all = [...files]; if (!all.length) return; if (busy) return ui.toast('Es läuft noch ein Upload');
  if (into) { dir = into; open.add(into); reveal(`${into}/x`); }
  const room = F.LIMIT.count - staged.length; stageError = '';
  staged.push(...all.slice(0, room).map((file) => ({ id: nextId++, file, name: file.name.normalize('NFC') })));
  if (all.length > room) ui.toast(`Höchstens ${F.LIMIT.count} Dateien auf einmal, der Rest wurde weggelassen`);
  ui.show(); $('.stage')?.scrollIntoView({ block: 'nearest' });
}
async function send() {
  if (busy || !staged.length || staged.some(problem)) return;
  busy = true; stageError = ''; const into = target(), items = staged;
  for (const it of items) { const n = F.cleanName(it.name, it.file.name); if (n !== it.sentAs) { it.tried = null; it.sentAs = n; } }
  const jobs = items.map((it) => ({ file: it.file, name: it.sentAs, sha: it.sha, tried: it.into === into ? it.tried : null, it })); ui.render();
  try {
    await store.upload(jobs, into, (j, p) => { j.it.done = p; const b = $(`[data-bar="${j.it.id}"]`); if (b) b.value = p; });
    staged = []; busy = false; dir = into; open.add(into); reveal(`${into}/x`);
    const known = jobs.filter((j) => j.known).length, renamed = jobs.filter((j) => !j.known && F.baseName(j.path) !== j.name);
    await store.sync();
    ui.toast(known === jobs.length ? 'War schon im Vault, nichts doppelt gespeichert' : renamed.length ? `Gespeichert als „${F.baseName(renamed[0].path)}“${renamed.length > 1 ? ` und ${renamed.length - 1} weitere mit Nummer` : ''}` : jobs.length === 1 ? 'Hochgeladen' : `${jobs.length} Dateien hochgeladen`);
    if (jobs.length === 1 && find(jobs[0].path)) return ui.go({ name: 'notiz', path: jobs[0].path });
  } catch (e) { busy = false; stageError = store.reason(e); }
  finally { for (const j of jobs) { j.it.sha = j.sha; j.it.tried = j.tried; j.it.into = into; } }
  ui.render();
}

/* ---------- Bedienung ---------- */
export const actions = {
  'f-tab': (e) => { tab = e.dataset.tab; ui.render(); if (tab === 'neu') loadRecent(); },
  'f-dir': (e) => { const x = e.dataset.dir; if (open.has(x)) open.delete(x); else open.add(x); dir = x; ui.render(); },
  'f-more': () => loadRecent(true), 'f-retry': () => { recent.head = null; loadRecent(); },
  'f-load': () => { const e = st.tree.find((x) => `${x.path}|${x.sha}` === cur.key); if (e && cur.state !== 'lädt') { start(e); ui.render(); } },
  'f-share': async () => {
    const f = cur.blob && new File([cur.blob], F.baseName(cur.key.split('|')[0]), { type: cur.blob.type });
    if (!f) return; if (!navigator.canShare?.({ files: [f] })) return ui.toast('Dieses Gerät kann die Datei nicht weitergeben. Nutze „Auf GitHub ansehen“.');
    try { await navigator.share({ files: [f] }); } catch (e) { if (e.name !== 'AbortError') ui.toast('Öffnen hat nicht geklappt. Nutze „Auf GitHub ansehen“.'); }
  },
  'f-pick': () => $('#filePick').click(), 'f-send': send,
  'f-cancel': () => { if (!busy) { staged = []; stageError = ''; ui.render(); } },
  'f-drop': (e) => { if (!busy) { staged = staged.filter((x) => x.id !== +e.dataset.id); ui.render(); } }
};
export function onInput(el) {
  if (!el.dataset.up) return false;
  const it = staged.find((x) => x.id === +el.dataset.up); if (!it) return true; it.name = el.value;
  for (const x of staged) { const n = $(`[data-note="${x.id}"]`), t = nameNote(x); if (n) n.innerHTML = t ? `. ${t}` : ''; }
  const b = $('[data-act="f-send"]'); if (b) b.disabled = busy || staged.some(problem); return true;
}
export function onChange(el) {
  if (el.id === 'filePick') { add(el.files); el.value = ''; return true; }
  if (el.id === 'upDir') { dir = el.value; ui.render(); return true; }
  if (el.id === 'fStruct') { structure = el.checked; ui.render(); return true; }
  return false;
}
/** Pfeil rechts/links klappt Ordner auf und zu. */
export function onArrow(el, right) { if (!el?.classList?.contains('dir')) return false; const x = el.dataset.dir; if (open.has(x) === right) return false; actions['f-dir'](el); return true; }
/** Datei freigeben, sobald sie nicht mehr angezeigt wird. */
export function mounted(route) { if (cur.key && !$('.file-view')) release(); if (tab === 'neu' && route.name === 'wissen' && recent.state === 'leer') loadRecent(); }

export function init(x) {
  ui = x; const has = (e) => [...(e.dataTransfer?.types || [])].includes('Files'), clear = () => { document.body.classList.remove('dropping'); document.querySelectorAll('.drop-here').forEach((n) => n.classList.remove('drop-here')); };
  window.addEventListener('dragover', (e) => { if (!has(e)) return; e.preventDefault(); clear(); document.body.classList.add('dropping'); e.target.closest?.('.tree .dir')?.classList.add('drop-here'); });
  window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) clear(); });
  window.addEventListener('drop', (e) => { // auch außerhalb des Bereichs abfangen, sonst öffnet der Browser die Datei anstelle der App
    if (!has(e)) return; e.preventDefault(); clear(); if (!st.settings.token || !st.dirs.length) return;
    const items = [...e.dataTransfer.items].filter((i) => i.kind === 'file'), folders = items.filter((i) => i.webkitGetAsEntry?.()?.isDirectory).length, files = items.filter((i) => !i.webkitGetAsEntry?.()?.isDirectory).map((i) => i.getAsFile()).filter(Boolean);
    if (folders) ui.toast('Ganze Ordner gehen nicht, bitte die Dateien darin auswählen'); add(files, e.target.closest?.('.tree .dir')?.dataset.dir);
  });
  window.addEventListener('beforeunload', (e) => { if (busy) e.preventDefault(); });
  document.addEventListener('error', (e) => { if (e.target.classList?.contains('pic')) { const p = document.createElement('p'); p.className = 'note'; p.textContent = 'Dieses Bildformat kann der Browser nicht anzeigen.'; e.target.replaceWith(p); } }, true);
}
