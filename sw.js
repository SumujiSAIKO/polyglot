/* Offline support: once Polyglot has been opened, it works with no internet. */
const CACHE = 'polyglot-v2';
const FILES = ['./', 'index.html', 'styles.css', 'icon.svg', 'icon-192.png', 'icon-512.png', 'manifest.webmanifest',
  'js/catalog.js', 'js/lexer.js', 'js/parser.js', 'js/render.js', 'js/interp.js', 'js/examples.js', 'js/profiles.js', 'js/app.js'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
// Network first (so updates show up), falling back to the cached copy when offline.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  // cache: 'no-cache' asks the server whether the file changed, so updates show up on the next visit.
  const sameOrigin = new URL(e.request.url).origin === location.origin;
  const live = sameOrigin ? fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }) : fetch(e.request);
  e.respondWith(live.then(r => { const copy = r.clone(); if (r.ok) caches.open(CACHE).then(c => c.put(e.request, copy)); return r; })
    .catch(() => caches.match(e.request)));
});
