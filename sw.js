const scope = new URL(self.registration.scope);
const prefix = `gyakusan:${scope.pathname}:`;
const release = '1.0.7';
const cacheName = prefix + release;
const entry = 'escape/app.js?v=' + release;
const files = [
  'index.html', 'escape/escape.css?v=' + release, 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png',
  entry, 'src/ast.js', 'src/math.js', 'src/selection.js', 'src/transform.js',
  'src/problems.js', 'src/session.js', 'src/storage.js', 'src/render.js', 'src/animation.js',
  'escape.html',
  'escape/algebra.js', 'escape/gate.js', 'escape/course.js', 'escape/run.js', 'escape/scene.js', 'escape/tutorial.js',
  'assets/web/bg_corridor.webp', 'assets/web/bg_lab.webp', 'assets/web/bg_reactor.webp',
  'assets/web/bg_final.webp', 'assets/web/bg_escape.webp', 'assets/web/door_leaf.webp',
  'assets/web/boss_leaf.webp', 'assets/web/lock_module.webp', 'assets/web/key_cartridge.webp'
];
const url = file => new URL(file, scope).href;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll(files.map(file => new Request(url(file), { cache: 'reload' })));
    const page = await cache.match(url('index.html'));
    const html = await page.text();
    if (!html.includes('./' + entry) || !html.includes('./escape/escape.css?v=' + release)) {
      throw new Error('The game shell belongs to a different release.');
    }
    const escapePage = await cache.match(url('escape.html'));
    const escapeHTML = await escapePage.text();
    if (!escapeHTML.includes('name="escape-release" content="' + release + '"')) {
      throw new Error('The escape shell belongs to a different release.');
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
  const page = address.pathname === new URL('escape.html',scope).pathname ? 'escape.html' :
    address.pathname === scope.pathname || address.pathname === new URL('index.html',scope).pathname ? 'index.html' : null;
  if (request.mode === 'navigate' && page) {
    event.respondWith(caches.open(cacheName).then(async cache => await cache.match(url(page)) ?? fetch(request)));
  } else if (files.some(file => url(file) === request.url)) {
    event.respondWith(caches.open(cacheName).then(async cache => await cache.match(request) ?? fetch(request)));
  }
});
