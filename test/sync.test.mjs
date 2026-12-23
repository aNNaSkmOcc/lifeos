/* Abgleich gegen ein echtes (künstliches) Git-Repo: Konflikte, verlorene Antworten, offline. */
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { execFileSync } from 'node:child_process'; import { serve } from './dev-server.mjs';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'los-')), bare = path.join(dir, 'b.git'), work = path.join(dir, 'w');
const git = (cwd, ...a) => execFileSync('git', ['-c', 'core.autocrlf=false', '-c', 'user.name=T', '-c', 'user.email=t@example.com', ...a], { cwd, stdio: ['ignore', 'pipe', 'ignore'] }).toString();
fs.mkdirSync(work); git(work, 'init', '-q', '-b', 'main');
const put = (p, t) => { fs.mkdirSync(path.dirname(path.join(work, p)), { recursive: true }); fs.writeFileSync(path.join(work, p), t); };
put('p/lifeos.json', JSON.stringify({ todo: 'Todo Ä.md', brainDump: 'brain.md', diaryDir: 'tb', diaryIndex: 'tb/idx.md', diaryTemplate: 'p/tpl.md', exams: 'ex', plan: 'plan.md', training: 'tr', calendarBranch: 'kal' }));
put('Todo Ä.md', '# T\n\n## Liste\n\n- [ ] Eins\n- [ ] Zwei\n'); put('brain.md', '# B\n\n---\n'); put('tb/idx.md', '## 2026\n\n'); put('p/tpl.md', '# {{date}}\n\n### ✅ Erledigt\n- [ ] -\n'); put('plan.md', ''); put('.versteckt/x.md', 'x');
git(work, 'add', '-A'); git(work, 'commit', '-qm', 'a'); git(dir, 'clone', '-q', '--bare', 'w', 'b.git'); git(work, 'remote', 'add', 'o', bare);
const { server, hooks } = serve(bare, 8791);
const show = (p) => git(bare, 'show', `main:${p}`), count = () => Number(git(bare, 'rev-list', '--count', 'main'));
const other = (p, fn) => { git(work, 'pull', '-q', 'o', 'main'); put(p, fn(fs.readFileSync(path.join(work, p), 'utf8'))); git(work, 'commit', '-qam', 'Obsidian'); git(work, 'push', '-q', 'o', 'main'); };

const ls = new Map(), idb = { files: new Map(), kv: new Map() }, rq = (result) => { const r = { result }; queueMicrotask(() => r.onsuccess?.()); return r; };
const set = (k, val) => Object.defineProperty(globalThis, k, { value: val, configurable: true, writable: true });
set('location', { hostname: 'localhost', origin: 'http://127.0.0.1:8791' }); set('navigator', { onLine: true });
set('localStorage', { getItem: (k) => ls.get(k) ?? null, setItem: (k, x) => ls.set(k, x), removeItem: (k) => ls.delete(k) });
set('indexedDB', { open: () => { const r = rq({ transaction: (n) => { const t = { objectStore: () => ({ get: (k) => rq(idb[n].get(k)), put: (x, k) => rq(idb[n].set(k, x)), delete: (k) => rq(idb[n].delete(k)), openCursor: () => rq(null) }) }; setTimeout(() => t.oncomplete?.(), 0); return t; } }); return r; } });
const store = await import('../js/store.js'); await store.init(); console.error = () => {};
store.saveSettings({ owner: 'o', repo: 'r', branch: 'main', token: 't' }); const D = '2026-12-31', left = () => store.state.outbox.length;
test.after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('lädt Notizen, aber keine versteckten Ordner', async () => { await store.sync(); assert.equal(store.state.sync.kind, 'ok'); assert.ok(store.state.files.has('Todo Ä.md')); assert.equal(store.state.files.has('.versteckt/x.md'), false); });
test('Änderung in Obsidian genau während des Sendens bleibt erhalten', async () => {
  let once = true; hooks.beforePatch = () => { if (once) { once = false; other('Todo Ä.md', (t) => t + '- [ ] Aus Obsidian\n'); } };
  store.push({ type: 'todo.done', item: 'Eins', date: D }); await store.sync(); hooks.beforePatch = null;
  assert.equal(show('Todo Ä.md'), '# T\n\n## Liste\n\n- [ ] Zwei\n- [ ] Aus Obsidian\n'); assert.match(show(`tb/2026/12-Dezember/${D}.md`), /- \[x\] Eins/); assert.equal(left(), 0);
});
test('verlorene Antwort: nichts landet doppelt', async () => {
  hooks.dropPatchReply = true; store.push({ type: 'brain.add', text: 'einmalig' }); await store.sync(); assert.equal(store.state.sync.kind, 'error'); assert.equal(left(), 1);
  await store.sync(); assert.equal(left(), 0); assert.equal(show('brain.md').split('einmalig').length - 1, 1);
});
test('offline: wartet, zeigt es schon an und sendet später', async () => {
  navigator.onLine = false; const n = count(); store.push({ type: 'brain.add', text: 'unterwegs' }); await store.sync();
  assert.equal(count(), n); assert.equal(left(), 1); assert.match(store.current()('brain.md'), /unterwegs/); navigator.onLine = true; await store.sync(); assert.match(show('brain.md'), /unterwegs/);
});
test('nicht anwendbare Eingabe wird gemeldet, der Rest geht durch', async () => {
  store.push({ type: 'todo.add', group: '## Weg', text: 'verirrt' }); store.push({ type: 'brain.add', text: 'geht' }); await store.sync();
  assert.match(store.state.problem, /verirrt/); assert.match(show('brain.md'), /geht/); assert.equal(left(), 0);
});
test('gelöschte Notiz verschwindet lokal', async () => { git(work, 'pull', '-q', 'o', 'main'); git(work, 'rm', '-q', 'plan.md'); git(work, 'commit', '-qm', 'weg'); git(work, 'push', '-q', 'o', 'main'); await store.sync(); assert.equal(store.state.files.has('plan.md'), false); });
