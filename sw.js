const scope = new URL(self.registration.scope);
const prefix = `gyakusan:${scope.pathname}:`;
const release = '1.0.4';
const cacheName = prefix + release;
const entry = 'src/app.js?v=' + release;
const files = [
  'index.html', 'style.css?v=' + release, 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png',
  entry, 'src/ast.js', 'src/math.js', 'src/selection.js', 'src/transform.js',
  'src/problems.js', 'src/session.js', 'src/storage.js', 'src/render.js', 'src/animation.js',
  'integration/nakama-sdk.js', 'integration/adapter.js?v=' + release, 'integration/game.json'
];
const url = file => new URL(file, scope).href;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll(files.map(file => new Request(url(file), { cache: 'reload' })));
    const page = await cache.match(url('index.html'));
    const html = await page.text();
    if (!html.includes('./' + entry) || !html.includes('./style.css?v=' + release)) {
      throw new Error('The game shell belongs to a different release.');
    }
  })());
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
  if (request.mode === 'navigate' && (address.pathname === scope.pathname || address.pathname === url('index.html').slice(scope.origin.length))) {
    event.respondWith(caches.open(cacheName).then(async cache => await cache.match(url('index.html')) ?? fetch(request)));
  } else if (files.some(file => url(file) === request.url)) {
    event.respondWith(caches.open(cacheName).then(async cache => await cache.match(request) ?? fetch(request)));
  }
});
