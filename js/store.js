/* Abgleich mit dem privaten Vault-Repo über die GitHub-API.
   Notizen liegen lokal in IndexedDB (offline lesbar), Änderungen warten in einer Outbox und werden
   gesammelt als EIN Commit auf den jeweils neuesten Stand angewendet (nie Force-Push). */
import { applyOp, opPaths, VaultError } from './vault.js';

const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
const API = LOCAL ? `${location.origin}/api` : 'https://api.github.com';
const KEY = { settings: 'los.settings', outbox: 'los.outbox', meta: 'los.meta', place: 'los.place' };
const load = (k, fb) => { try { return JSON.parse(localStorage.getItem(k)) ?? fb; } catch { return fb; } };
const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));

export const state = {
  settings: load(KEY.settings, { owner: '', repo: '', branch: 'main', token: '' }),
  outbox: load(KEY.outbox, []),           // [{id, op}]
  meta: load(KEY.meta, {}),               // {head, syncedAt, pending:{sha, ids}}
  files: new Map(),                       // Pfad → {sha, text}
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
async function gh(path, { method = 'GET', body } = {}) {
  const { owner, repo, token } = state.settings;
  const res = await fetch(`${API}/repos/${enc(owner)}/${enc(repo)}${path}`, {
    method, cache: 'no-store', body: body && JSON.stringify(body),
    headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', Authorization: `Bearer ${token}` }
  });
  if (!res.ok) { const e = new Error(`GitHub ${res.status}`); e.status = res.status; throw e; }
  return res.json();
}
const b64 = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), (c) => c.charCodeAt(0)));
const headSha = async () => (await gh(`/git/ref/heads/${enc(state.settings.branch)}`)).object.sha;
const blob = async (sha) => b64((await gh(`/git/blobs/${sha}`)).content);
async function tree(commit) {
  const t = await gh(`/git/trees/${commit}?recursive=1`);
  if (t.truncated) throw new VaultError('Vault ist zu groß für die GitHub-Liste');
  return new Map(t.tree.filter((e) => e.type === 'blob').map((e) => [e.path, e.sha]));
}

/* ---------- Lokaler Stand ---------- */
const wanted = (p) => !/(^|\/)\./.test(p) && (/\.md$/i.test(p) || /\/lifeos\.json$/.test(p) || (state.config?.training && p.startsWith(state.config.training + '/') && p.endsWith('.json')));

function readConfig() {
  const hit = [...state.files].find(([p]) => /(^|\/)lifeos\.json$/.test(p));
  try { state.config = hit ? JSON.parse(hit[1].text) : null; } catch { state.config = null; state.problem = 'lifeos.json ist kein gültiges JSON'; }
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
  return (p) => texts.get(p) ?? state.files.get(p)?.text;
}

export async function init() {
  const d = await db();
  await new Promise((res) => {
    const c = d.transaction('files').objectStore('files').openCursor();
    c.onsuccess = () => { const k = c.result; if (k) { state.files.set(k.key, k.value); k.continue(); } else res(); };
    c.onerror = () => res();
  });
  state.calendar = (await tx('kv', 'readonly', (s) => s.get('calendar'))) || null;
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

const LABEL = { 'todo.done': 'To-Do erledigt', 'todo.add': 'neues To-Do', 'brain.add': 'Brain Dump', 'supp.set': 'Supplements', 'meal.add': 'Mahlzeit' };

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
    const head = await headSha(), shas = await tree(head), files = new Map(), before = new Map(), failed = [];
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
        failed.push(id); state.problem = `Nicht gespeichert: ${e.message}. Eingabe: ${op.text || op.item || op.raw || ''}`;
      }
    }
    dropOps(failed);
    const ids = batch.map((o) => o.id).filter((i) => !failed.includes(i));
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
  if (head !== state.meta.head || !state.config) {
    const shas = await tree(head);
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
    const first = c ? [c.todo, c.brainDump, c.plan, c.diaryIndex, c.diaryTemplate] : [];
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
