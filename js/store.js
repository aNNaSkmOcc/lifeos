/* Abgleich mit dem privaten Vault-Repo über die GitHub-API.
   Notizen liegen lokal in IndexedDB (offline lesbar), Änderungen warten in einer Outbox und werden
   gesammelt als EIN Commit auf den jeweils neuesten Stand angewendet (nie Force-Push). */
import { applyOp, opPaths, VaultError } from './vault.js';
import { visible, dirsOf, safeType, baseName, takenSet, freePath, fold, sourceOf, fmtSize, LIMIT } from './files.js';

const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
const API = LOCAL ? `${location.origin}/api` : 'https://api.github.com';
const KEY = { settings: 'los.settings', outbox: 'los.outbox', meta: 'los.meta', place: 'los.place', workout: 'los.workout' };
const load = (k, fb) => { try { return JSON.parse(localStorage.getItem(k)) ?? fb; } catch { return fb; } };
const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));

export const state = {
  settings: load(KEY.settings, { owner: '', repo: '', branch: 'main', token: '' }),
  outbox: load(KEY.outbox, []),           // [{id, op}]
  meta: load(KEY.meta, {}),               // {head, syncedAt, pending:{sha, ids}}
  files: new Map(),                       // Pfad → {sha, text}
  tree: [], dirs: [],                     // ganzer Vault: [{path, sha, size}] und Ordner, ohne technische Ordner
  config: null, calendar: null, sync: { kind: 'idle', text: '' }, problem: ''
};
const listeners = new Set();
export const subscribe = (fn) => listeners.add(fn);
const emit = () => listeners.forEach((fn) => fn());
const setSync = (kind, text) => { state.sync = { kind, text }; emit(); };

/* ---------- IndexedDB ---------- */
let dbp;
const db = () => (dbp ??= new Promise((res, rej) => {
  const r = indexedDB.open('lifeos', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('files'); r.result.createObjectStore('kv'); };
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
}));
async function tx(store, mode, fn) {
  const d = await db();
  return new Promise((res, rej) => { const t = d.transaction(store, mode); const out = fn(t.objectStore(store)); t.oncomplete = () => res(out?.result); t.onerror = () => rej(t.error); });
}

/* ---------- GitHub ---------- */
const enc = (p) => p.split('/').map(encodeURIComponent).join('/');
const repoUrl = (path) => `${API}/repos/${enc(state.settings.owner)}/${enc(state.settings.repo)}${path}`;
const headers = (accept = 'application/vnd.github+json') => ({ Accept: accept, 'X-GitHub-Api-Version': '2022-11-28', Authorization: `Bearer ${state.settings.token}` });
async function gh(path, { method = 'GET', body } = {}) {
  const res = await fetch(repoUrl(path), { method, cache: 'no-store', body: body && JSON.stringify(body), headers: headers() });
  if (!res.ok) { const e = new Error(`GitHub ${res.status}`); e.status = res.status; throw e; }
  return res.json();
}
const b64 = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), (c) => c.charCodeAt(0)));
const headSha = async () => (await gh(`/git/ref/heads/${enc(state.settings.branch)}`)).object.sha;
const blob = async (sha) => b64((await gh(`/git/blobs/${sha}`)).content);
async function entries(commit) {
  const t = await gh(`/git/trees/${commit}?recursive=1`);
  if (t.truncated) throw new VaultError('Vault ist zu groß für die GitHub-Liste');
  return t.tree.filter((e) => e.type === 'blob').map(({ path, sha, size }) => ({ path, sha, size }));
}
const shaMap = (list) => new Map(list.map((e) => [e.path, e.sha]));
const tree = async (commit) => shaMap(await entries(commit));

/* ---------- Lokaler Stand ---------- */
const wanted = (p) => !/(^|\/)\./.test(p) && (/\.md$/i.test(p) || /\/lifeos\.json$/.test(p) || p === state.config?.game || (state.config?.training && p.startsWith(state.config.training + '/') && p.endsWith('.json')));

function readConfig() {
  const hit = [...state.files].find(([p]) => /(^|\/)lifeos\.json$/.test(p));
  try { state.config = hit ? JSON.parse(hit[1].text) : null; if (state.config) { state.config.game ??= hit[0].replace(/lifeos\.json$/, 'spiel.json'); state.config.side ??= hit[0].replace(/lifeos\.json$/, 'Nebenmissionen.md'); } } catch { state.config = null; state.problem = 'lifeos.json ist kein gültiges JSON'; }
}

/** Dateien inklusive noch nicht gesendeter Änderungen, so wie sie nach dem Sync aussehen. */
export function current() {
  const texts = new Map();
  if (state.config) for (const { op } of state.outbox) {
    try {
      const m = new Map(texts); for (const p of opPaths(op, state.config)) if (!m.has(p)) m.set(p, state.files.get(p)?.text);
      applyOp(m, op, state.config); m.forEach((t, p) => texts.set(p, t));
    } catch { /* wird beim Senden gemeldet */ }
  }
  const get = (p) => texts.get(p) ?? state.files.get(p)?.text;
  get.paths = new Set([...state.files.keys(), ...texts.keys()]);
  return get;
}

export async function init() {
  const d = await db();
  await new Promise((res) => {
    const c = d.transaction('files').objectStore('files').openCursor();
    c.onsuccess = () => { const k = c.result; if (k) { state.files.set(k.key, k.value); k.continue(); } else res(); };
    c.onerror = () => res();
  });
  state.calendar = (await tx('kv', 'readonly', (s) => s.get('calendar'))) || null;
  const saved = await tx('kv', 'readonly', (s) => s.get('tree')); if (saved) { state.tree = saved.tree; state.dirs = saved.dirs; }
  readConfig();
}

export function saveSettings(s) {
  const changed = s.owner !== state.settings.owner || s.repo !== state.settings.repo;
  state.settings = s; save(KEY.settings, s);
  if (changed) { state.meta = {}; save(KEY.meta, {}); }
}
/** Gebetsort: bleibt nur auf diesem Gerät, nie im Vault oder in einem Commit. */
export const loadPlace = () => load(KEY.place, null);
export const savePlace = (p) => (p ? save(KEY.place, p) : localStorage.removeItem(KEY.place));

/** Laufendes Training: nach jeder Eingabe sofort gesichert, übersteht Neuladen, Sperren und Funkloch. */
export const loadWorkout = () => load(KEY.workout, null);
export const saveWorkout = (w) => (w ? save(KEY.workout, w) : localStorage.removeItem(KEY.workout));
export const WORKOUT_KEY = KEY.workout;

export async function wipe() {
  Object.values(KEY).forEach((k) => localStorage.removeItem(k));
  (await db()).close(); await new Promise((r) => { const q = indexedDB.deleteDatabase('lifeos'); q.onsuccess = q.onerror = q.onblocked = r; });
}

/* ---------- Änderungen ---------- */
let sendTimer;
export function push(op) {
  const id = crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`;
  state.outbox = [...load(KEY.outbox, []), { id, op }]; save(KEY.outbox, state.outbox); emit(); // neu lesen: zweiter Tab
  clearTimeout(sendTimer); sendTimer = setTimeout(() => sync(), 5000); // kurz warten: Rückgängig + Bündeln
  return id;
}
/** Rückgängig, solange noch nicht gesendet. */
export function undo(id) {
  if (state.sending?.has(id)) return false;
  state.outbox = load(KEY.outbox, []); const n = state.outbox.length;
  state.outbox = state.outbox.filter((o) => o.id !== id); save(KEY.outbox, state.outbox); emit();
  return state.outbox.length < n;
}
const dropOps = (ids) => { const s = new Set(ids); state.outbox = load(KEY.outbox, []).filter((o) => !s.has(o.id)); save(KEY.outbox, state.outbox); };
const setMeta = (m) => { state.meta = { ...state.meta, ...m }; save(KEY.meta, state.meta); };

const LABEL = { 'todo.done': 'To-Do erledigt', 'todo.add': 'neues To-Do', 'brain.add': 'Brain Dump', 'supp.set': 'Supplements', 'meal.add': 'Mahlzeit', 'training.save': 'Training', 'mission.set': 'Nebenmission', 'side.add': 'Nebenmission', 'side.drop': 'Nebenmission', 'side.done': 'Mission erfüllt', 'main.done': 'Mission erfüllt', 'mission.done': 'Mission erfüllt', 'figure.set': 'Figur' };

async function send() {
  // Letzter Commit ohne Antwort? Prüfen, ob er doch angekommen ist, damit nichts doppelt landet.
  if (state.meta.pending) {
    const { sha, ids } = state.meta.pending;
    const arrived = await gh(`/compare/${sha}...${encodeURIComponent(state.settings.branch)}`).then((c) => c.status === 'ahead' || c.status === 'identical', (e) => { if (e.status === 404) return false; throw e; });
    if (arrived) dropOps(ids);
    setMeta({ pending: null });
  }
  for (let attempt = 0; state.outbox.length && attempt < 5; attempt++) {
    const batch = [...state.outbox]; state.sending = new Set(batch.map((o) => o.id));
    const head = await headSha(), shas = await tree(head), files = new Map(), before = new Map(), failed = [], kept = [];
    for (const { id, op } of batch) {
      try {
        const m = new Map(files);
        for (const p of opPaths(op, state.config)) if (!m.has(p)) {
          const sha = shas.get(p), have = state.files.get(p);
          const t = sha ? (have?.sha === sha ? have.text : await blob(sha)) : undefined;
          m.set(p, t); before.set(p, t);
        }
        applyOp(m, op, state.config); m.forEach((t, p) => files.set(p, t));
      } catch (e) {
        if (!(e instanceof VaultError)) throw e;
        if (op.type === 'training.save') { state.problem = `Training noch nicht im Vault: ${e.message}. Es bleibt auf diesem Gerät gespeichert.`; kept.push(id); continue; }
        failed.push(id); state.problem = `Nicht gespeichert: ${e.message}. Eingabe: ${op.text || op.item || op.raw || ''}`;
      }
    }
    dropOps(failed);
    const ids = batch.map((o) => o.id).filter((i) => !failed.includes(i) && !kept.includes(i));
    const changed = [...files].filter(([p, t]) => t != null && t !== before.get(p));
    if (!changed.length) { dropOps(ids); break; }
    const base = (await gh(`/git/commits/${head}`)).tree.sha;
    const t = await gh('/git/trees', { method: 'POST', body: { base_tree: base, tree: changed.map(([path, content]) => ({ path, mode: '100644', type: 'blob', content })) } });
    const kinds = [...new Set(batch.filter((o) => ids.includes(o.id)).map((o) => LABEL[o.op.type]))].join(', ');
    const c = await gh('/git/commits', { method: 'POST', body: { message: `LifeOS: ${kinds}`, tree: t.sha, parents: [head] } });
    setMeta({ pending: { sha: c.sha, ids } });
    try {
      await gh(`/git/refs/heads/${enc(state.settings.branch)}`, { method: 'PATCH', body: { sha: c.sha, force: false } });
    } catch (e) {
      if (e.status !== 422 && e.status !== 409) throw e;
      setMeta({ pending: null }); continue; // inzwischen kam ein anderer Commit dazu: neu anwenden
    }
    // Lokal gleich den neuen Text zeigen; die echten SHAs holt der folgende Abgleich
    for (const [p, text] of changed) state.files.set(p, { sha: 'lokal', text });
    dropOps(ids); setMeta({ pending: null });
  }
}

async function pull() {
  const head = await headSha();
  if (head !== state.meta.head || !state.config || !state.tree.length) {
    const list = await entries(head), shas = shaMap(list);
    state.tree = list.filter((e) => visible(e.path)); state.dirs = [...dirsOf(list.map((e) => e.path))];
    await tx('kv', 'readwrite', (s) => s.put({ tree: state.tree, dirs: state.dirs }, 'tree'));
    const fetchAll = async (paths) => {
      let done = 0; const q = [...paths];
      await Promise.all(Array.from({ length: 8 }, async () => {
        for (let p; (p = q.shift());) {
          const f = { sha: shas.get(p), text: await blob(shas.get(p)) };
          state.files.set(p, f); await tx('files', 'readwrite', (s) => s.put(f, p));
          if (++done % 20 === 0) setSync('busy', `lädt ${done} / ${paths.length}`);
        }
      }));
    };
    const missing = () => [...shas.keys()].filter((p) => wanted(p) && state.files.get(p)?.sha !== shas.get(p));
    await fetchAll(missing().filter((p) => /lifeos\.json$/.test(p))); readConfig();
    const c = state.config;
    const first = c ? [c.todo, c.brainDump, c.plan, c.game, c.side, c.diaryIndex, c.diaryTemplate] : [];
    const core = (p) => first.includes(p) || (c && (p.startsWith(c.exams + '/') && /Tracker\.md$/.test(p) || p.startsWith(c.training + '/') || p.startsWith(c.diaryDir + '/')));
    await fetchAll(missing().filter(core)); emit();
    await fetchAll(missing());
    for (const p of [...state.files.keys()]) if (!shas.has(p) || !wanted(p)) { state.files.delete(p); await tx('files', 'readwrite', (s) => s.delete(p)); }
    setMeta({ head });
  }
  const branch = state.config?.calendarBranch;
  if (branch) {
    try {
      const r = await gh(`/contents/kalender.json?ref=${encodeURIComponent(branch)}`);
      state.calendar = JSON.parse(b64(r.content)); await tx('kv', 'readwrite', (s) => s.put(state.calendar, 'calendar'));
    } catch (e) { if (e.status !== 404) throw e; state.calendar = null; }
  }
  setMeta({ syncedAt: new Date().toISOString() });
}

let running = null, again = false;
export function sync() {
  if (running) { again = true; return running; }
  const s = state.settings;
  if (!s.token || !s.owner || !s.repo) { setSync('error', 'nicht verbunden'); return Promise.resolve(); }
  if (!navigator.onLine) { setSync('offline', state.outbox.length ? `offline, ${state.outbox.length} warten` : 'offline'); return Promise.resolve(); }
  clearTimeout(sendTimer);
  const job = async () => {
    setSync('busy', 'gleicht ab');
    try {
      if (!state.config) await pull();
      if (state.outbox.length && state.config) await send();
      state.sending = null;
      await pull();
      setSync('ok', state.config ? 'aktuell' : 'lifeos.json fehlt im Vault');
    } catch (e) {
      console.error(e);
      const why = { 401: 'Token ungültig oder abgelaufen', 403: 'Token hat zu wenig Rechte', 404: 'Repo nicht gefunden oder Token ohne Zugriff' }[e.status] || (e.status ? `GitHub-Fehler ${e.status}` : navigator.onLine ? 'Abgleich fehlgeschlagen' : 'offline');
      setSync('error', state.outbox.length ? `${why}, ${state.outbox.length} warten` : why);
    } finally { state.sending = null; }
  };
  const locked = navigator.locks ? navigator.locks.request('lifeos-sync', () => { state.outbox = load(KEY.outbox, state.outbox); state.meta = load(KEY.meta, state.meta); return job(); }) : job();
  running = locked.finally(() => { running = null; if (again) { again = false; if (state.outbox.length) sync(); } });
  return running;
}

/* ---------- Dateien ansehen, hochladen, Änderungen ---------- */
const why = (e) => (e instanceof VaultError ? e.message : { 401: 'Token ungültig oder abgelaufen', 403: 'Token hat zu wenig Rechte oder GitHub bremst gerade', 404: 'auf GitHub nicht gefunden', 413: 'zu groß für GitHub', 422: 'GitHub hat die Datei abgelehnt' }[e.status] || (e.status ? `GitHub-Fehler ${e.status}` : 'keine Verbindung'));
export const reason = why;
/** Datei bei Bedarf laden. Bleibt nur im Arbeitsspeicher, nie im Gerätespeicher. */
export async function loadFile(entry, signal) {
  const res = await fetch(repoUrl(`/git/blobs/${entry.sha}`), { headers: headers('application/vnd.github.raw+json'), cache: 'no-store', signal });
  if (!res.ok) { const e = new Error(`GitHub ${res.status}`); e.status = res.status; throw e; }
  return new Blob([await res.arrayBuffer()], { type: safeType(entry.path) });
}
export const githubUrl = (path) => `https://github.com/${enc(state.settings.owner)}/${enc(state.settings.repo)}/blob/${enc(state.settings.branch)}/${enc(path)}`;

let commitCache = null;
/** Eine Seite Commits mit ihren Dateien, neueste zuerst. Einzelne Commits ändern sich nie und werden gemerkt. */
export async function recentCommits(page = 1) {
  commitCache ??= new Map((await tx('kv', 'readonly', (s) => s.get('commits'))) || []);
  const list = await gh(`/commits?sha=${encodeURIComponent(state.settings.branch)}&per_page=30&page=${page}`), q = list.filter((c) => c.parents.length < 2 && !commitCache.has(c.sha)); // Zusammenführungen zeigen nur Bekanntes
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let c; (c = q.shift());) {
      const d = await gh(`/commits/${c.sha}`);
      commitCache.set(c.sha, { date: c.commit.author.date, source: sourceOf(c.commit.message, c.commit.author.name), files: (d.files || []).map((f) => ({ path: f.filename, status: { changed: 'modified', copied: 'added' }[f.status] || f.status, ...(f.status === 'renamed' ? { from: f.previous_filename } : {}) })) });
    }
  }));
  if (commitCache.size > 300) commitCache = new Map([...commitCache].slice(-300));
  await tx('kv', 'readwrite', (s) => s.put([...commitCache], 'commits'));
  return { commits: list.map((c) => commitCache.get(c.sha)).filter(Boolean), more: list.length === 30 };
}

const asBase64 = (file) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = () => rej(new VaultError('Datei lässt sich nicht lesen, bitte neu auswählen')); r.readAsDataURL(file); });
async function gitSha(file) {
  const head = new TextEncoder().encode(`blob ${file.size}\0`), all = new Uint8Array(head.length + file.size); all.set(head); all.set(new Uint8Array(await file.arrayBuffer()), head.length);
  return [...new Uint8Array(await crypto.subtle.digest('SHA-1', all))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
/** Inhalt zu GitHub, noch ohne dass er im Vault auftaucht. Erst der Commit unten macht ihn sichtbar. */
async function putBlob(file, onProgress) {
  const [content, want] = [await asBase64(file), await gitSha(file)];
  const got = await new Promise((res, rej) => {
    const x = new XMLHttpRequest(); x.open('POST', repoUrl('/git/blobs')); Object.entries(headers()).forEach(([k, v]) => x.setRequestHeader(k, v)); x.setRequestHeader('Content-Type', 'application/json');
    x.timeout = 300000; x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    x.onload = () => { if (x.status === 201 || x.status === 200) { try { return res(JSON.parse(x.responseText).sha); } catch { /* unten */ } } const e = new Error('Upload'); e.status = x.status; rej(e); };
    x.onerror = x.ontimeout = x.onabort = () => rej(new Error('Verbindung')); x.send(`{"encoding":"base64","content":"${content}"}`);
  });
  if (got !== want) throw new VaultError('Datei kam beschädigt an, bitte noch einmal versuchen');
  return got;
}
const locked = (fn) => (navigator.locks ? navigator.locks.request('lifeos-sync', fn) : fn());
/** Dateien als EIN Commit in einen Ordner legen. Überschreibt nie: belegte Namen werden nummeriert, gleicher Inhalt gilt als schon da.
    items: [{file, name, sha?, tried?, path?}] – sha/tried bleiben für einen zweiten Versuch erhalten. */
export async function upload(items, dir, onProgress = () => {}) {
  if (!navigator.onLine) throw new VaultError('Hochladen braucht Netz. Deine Auswahl bleibt hier stehen.');
  if (items.reduce((n, x) => n + x.file.size, 0) > LIMIT.total) throw new VaultError(`Zusammen zu groß, möglich sind ${fmtSize(LIMIT.total)} auf einmal`);
  for (const it of items) { if (!it.sha) it.sha = await putBlob(it.file, (p) => onProgress(it, p)); onProgress(it, 1); }
  await locked(async () => {
    for (let attempt = 0; attempt < 6; attempt++) {
      const head = await headSha(), list = await entries(head), shas = shaMap(list), taken = takenSet(list.map((e) => e.path)), add = [];
      if (![...dirsOf(list.map((e) => e.path))].some((d) => d === dir)) throw new VaultError(`Den Ordner „${baseName(dir)}“ gibt es nicht mehr`);
      for (const it of items) {
        const wish = `${dir}/${it.name}`, same = [it.tried, wish].find((p) => p && shas.get(p) === it.sha);
        if (same) { it.path = same; it.known = !it.tried; continue; } // früherer Versuch kam doch an, oder identische Datei liegt schon dort
        it.path = it.tried = freePath(wish, taken); taken.add(fold(it.path)); add.push({ path: it.path, mode: '100644', type: 'blob', sha: it.sha });
      }
      if (!add.length) return;
      const base = (await gh(`/git/commits/${head}`)).tree.sha, t = await gh('/git/trees', { method: 'POST', body: { base_tree: base, tree: add } });
      const c = await gh('/git/commits', { method: 'POST', body: { message: `LifeOS: ${add.length === 1 ? 'Datei' : `${add.length} Dateien`} hochgeladen\n\n${add.map((a) => a.path).join('\n')}`, tree: t.sha, parents: [head] } });
      try { await gh(`/git/refs/heads/${enc(state.settings.branch)}`, { method: 'PATCH', body: { sha: c.sha, force: false } }); return; } catch (e) { if (e.status !== 422 && e.status !== 409) throw e; } // jemand war schneller: auf neuem Stand wiederholen
    }
    throw new VaultError('Der Vault ändert sich gerade ständig, bitte gleich noch einmal versuchen');
  });
}
