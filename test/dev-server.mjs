/* Testserver: liefert die App aus und spielt die GitHub-API nach, auf einer lokalen Klon-Kopie des Vaults.
   Aufruf: node test/dev-server.mjs <pfad-zur-klon-kopie> [port]   (nie auf den echten Vault zeigen lassen) */
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import { execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export function serve(repo, port) {
  if (!fs.existsSync(path.join(repo, 'HEAD'))) throw new Error('Bitte eine Kopie per „git clone --bare“ angeben');
  const git = (args, input, env) => execFileSync('git', ['-C', repo, ...args], { input, maxBuffer: 1e9, env: { ...process.env, ...env } });
  const s = (...a) => git(a).toString().trim();
  // Textdateien in einem Rutsch laden, sonst startet jeder Abruf ein eigenes git
  const blobs = new Map();
  const preload = (tree) => {
    const want = tree.filter((e) => /\.(md|json)$/.test(e.path) && !blobs.has(e.sha)).map((e) => e.sha); if (!want.length) return;
    const out = git(['cat-file', '--batch'], want.join('\n') + '\n');
    for (let at = 0; at < out.length;) { const nl = out.indexOf(10, at), [sha, , size] = out.subarray(at, nl).toString().split(' '); blobs.set(sha, out.subarray(nl + 1, nl + 1 + +size)); at = nl + 2 + +size; }
  };
  const hooks = { beforePatch: null, dropPatchReply: false };
  const api = (method, url, body) => {
    const p = decodeURIComponent(url.pathname).replace(/^\/api\/repos\/[^/]+\/[^/]+/, ''); let m;
    if ((m = /^\/git\/ref\/heads\/(.+)$/.exec(p))) return { object: { sha: s('rev-parse', `refs/heads/${m[1]}`) } };
    if (method === 'GET' && (m = /^\/git\/trees\/(\w+)$/.exec(p))) { const tree = git(['ls-tree', '-r', '-l', '-z', m[1]]).toString().split('\0').filter(Boolean).map((l) => { const [a, f] = l.split('\t'), [mode, type, sha, size] = a.split(/ +/); return { path: f, mode, type, sha, size: Number(size) || undefined }; }); preload(tree); return { truncated: false, tree }; }
    if ((m = /^\/git\/blobs\/(\w+)$/.exec(p))) return { content: (blobs.get(m[1]) || git(['cat-file', 'blob', m[1]])).toString('base64') };
    if (method === 'POST' && p === '/git/blobs') { hooks.beforeBlob?.(); return { sha: git(['hash-object', '-w', '--stdin'], Buffer.from(body.content, body.encoding === 'base64' ? 'base64' : 'utf8')).toString().trim() }; }
    if (method === 'GET' && p === '/commits') { const n = +url.searchParams.get('per_page') || 30, skip = ((+url.searchParams.get('page') || 1) - 1) * n; return git(['log', `-${n}`, `--skip=${skip}`, '--format=%H%x1f%P%x1f%aI%x1f%an%x1f%B%x1e', url.searchParams.get('sha')]).toString().split('\x1e').map((x) => x.trim()).filter(Boolean).map((x) => { const [sha, ps, date, name, message] = x.split('\x1f'); return { sha, parents: ps.split(' ').filter(Boolean).map((q) => ({ sha: q })), commit: { message, author: { date, name } } }; }); }
    if (method === 'GET' && (m = /^\/commits\/(\w+)$/.exec(p))) { const t = git(['diff-tree', '-r', '-M', '--root', '--no-commit-id', '--name-status', '-z', m[1]]).toString().split('\0'), files = []; for (let i = 0; i < t.length - 1;) { const s = t[i++][0]; if (s === 'R') files.push({ status: 'renamed', previous_filename: t[i++], filename: t[i++] }); else files.push({ status: { A: 'added', D: 'removed', M: 'modified' }[s] || 'changed', filename: t[i++] }); } return { files }; }
    if (method === 'GET' && (m = /^\/git\/commits\/(\w+)$/.exec(p))) return { tree: { sha: s('rev-parse', `${m[1]}^{tree}`) } };
    if (p === '/git/trees') {
      const env = { GIT_INDEX_FILE: path.join(path.resolve(repo), `idx-${process.pid}`) }; git(['read-tree', body.base_tree], undefined, env);
      git(['update-index', '-z', '--index-info'], body.tree.map((e) => `${e.mode} ${e.sha || git(['hash-object', '-w', '--stdin'], e.content).toString().trim()}\t${e.path}\0`).join(''), env);
      return { sha: git(['write-tree'], undefined, env).toString().trim() };
    }
    if (p === '/git/commits') return { sha: s('-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit-tree', body.tree, '-p', body.parents[0], '-m', body.message) };
    if ((m = /^\/git\/refs\/heads\/(.+)$/.exec(p))) {
      hooks.beforePatch?.(); const ref = `refs/heads/${m[1]}`;
      if (s('merge-base', ref, body.sha) !== s('rev-parse', ref)) throw Object.assign(new Error('not ff'), { code: 422 });
      git(['update-ref', ref, body.sha]); if (hooks.dropPatchReply) { hooks.dropPatchReply = false; throw Object.assign(new Error('weg'), { code: 502 }); } return {};
    }
    if ((m = /^\/compare\/(\w+)\.\.\.(.+)$/.exec(p))) { const b = s('merge-base', m[1], m[2]); return { status: b === s('rev-parse', m[2]) && b === m[1] ? 'identical' : b === m[1] ? 'ahead' : 'diverged' }; }
    if ((m = /^\/contents\/(.+)$/.exec(p))) return { content: git(['show', `${url.searchParams.get('ref')}:${m[1]}`]).toString('base64') };
    throw new Error('unbekannt');
  };
  const TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname.startsWith('/api/')) {
      let raw = ''; for await (const c of req) raw += c;
      const rawBlob = /\/git\/blobs\/(\w+)$/.exec(url.pathname);
      if (req.method === 'GET' && rawBlob && /raw/.test(req.headers.accept)) { res.writeHead(200, { 'content-type': 'application/octet-stream' }); return res.end(git(['cat-file', 'blob', rawBlob[1]])); }
      try { const out = api(req.method, url, raw && JSON.parse(raw)); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(out)); }
      catch (e) { res.writeHead(e.code > 99 ? e.code : 404); res.end('{}'); }
      return;
    }
    const f = path.join(root, url.pathname === '/' ? 'index.html' : path.normalize(decodeURIComponent(url.pathname)));
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': `${TYPE[path.extname(f)] || 'text/plain'}; charset=utf-8`, 'cache-control': 'no-store' }); res.end(fs.readFileSync(f));
  }).listen(port, '127.0.0.1');
  return { server, hooks, git: s };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { serve(process.argv[2], Number(process.argv[3]) || 8770); console.log('läuft'); }
