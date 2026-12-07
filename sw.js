const scope = new URL(self.registration.scope);
const prefix = `gyakusan:${scope.pathname}:`;
const cacheName = `${prefix}1.0.2`;
const files = [
  'index.html', 'style.css', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png',
  'src/app.js', 'src/ast.js', 'src/math.js', 'src/selection.js', 'src/transform.js',
  'src/problems.js', 'src/session.js', 'src/storage.js', 'src/render.js', 'src/animation.js',
  'integration/nakama-sdk.js', 'integration/adapter.js', 'integration/game.json'
];
const url = file => new URL(file, scope).href;

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(files.map(file =>
    new Request(url(file), { cache: 'reload' })))));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(prefix) && key !== cacheName).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const address = new URL(request.url);
  if (request.method !== 'GET' || address.origin !== scope.origin || !address.pathname.startsWith(scope.pathname)) return;
  if (request.mode === 'navigate') {
    event.respondWith(caches.open(cacheName).then(async cache => await cache.match(url('index.html')) ?? fetch(request)));
  } else if (files.some(file => url(file) === request.url)) {
    event.respondWith(caches.open(cacheName).then(async cache => await cache.match(request) ?? fetch(request)));
  }
});
