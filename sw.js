// App-Dateien offline verfügbar machen. Vault-Daten (GitHub-API) gehen nie über diesen Cache.
const CACHE = 'lifeos-v11';
const SHELL = ['./', 'index.html', 'style.css', 'manifest.json', 'icon-192.png', 'icon-512.png', 'js/theme.js', 'js/app.js', 'js/store.js', 'js/vault.js', 'js/md.js', 'js/prayer.js', 'js/training.js', 'js/training-view.js', 'js/anim.js', 'js/files.js', 'js/files-view.js', 'js/game.js', 'js/game-view.js', 'js/quest.js', 'js/quest-view.js', 'js/figure.js', 'js/figures.js'];
// Immer frisch vom Server prüfen, damit nach einem Update nie alte und neue Dateien gemischt laufen
const fill = () => caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' }))));
self.addEventListener('install', (e) => e.waitUntil(fill().then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('lifeos-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
// Eine andere App auf derselben Domain kann alle Zwischenspeicher löschen: beim Start prüfen und auffüllen
self.addEventListener('message', (e) => { if (e.data === 'shell') e.waitUntil(caches.open(CACHE).then(async (c) => { const have = (await c.keys()).length; if (have < SHELL.length) await fill(); })); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then((r) => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return r;
  }).catch(async () => { const c = await caches.open(CACHE); return (await c.match(e.request, { ignoreSearch: true })) || (e.request.mode === 'navigate' && await c.match('index.html')) || Response.error(); }));
});
