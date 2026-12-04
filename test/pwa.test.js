import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

test('サービスワーカーがサブディレクトリをキャッシュし、通信なしで起動できる', async () => {
  const base = new URL('../', import.meta.url);
  const scope = 'https://example.test/puzzles/';
  const events = new Map();
  const registeredCache = new Map();
  const cached = new Set();
  let claimed = false;
  const cache = {
    async addAll(list) {
      for (const request of list) {
        assert.ok(request.url.startsWith(scope));
        const { size } = await stat(new URL(request.url.slice(scope.length), base));
        assert.ok(size > 0);
        cached.add(request.url);
      }
    },
    async match(key) {
      const url = typeof key === 'string' ? key : key.url;
      if (cached.has(url)) return { url };
      return undefined;
    }
  };
  runInNewContext(await readFile(new URL('sw.js', base), 'utf8'), {
    URL, Request, fetch: () => { throw new Error('offline'); },
    self: { registration: { scope }, clients: { claim: async () => { claimed = true; } },
      addEventListener: (name, fn) => events.set(name, fn) },
    caches: {
      async open(key) { registeredCache.set(key, cache); return cache; },
      async keys() { return [...registeredCache.keys(), 'gyakusan:/puzzles/:old', 'gyakusan:/other/:old']; },
      async delete(key) { assert.equal(key, 'gyakusan:/puzzles/:old'); }
    }
  });
  function run(name, request) {
    let promised;
    const set = value => { promised = value; };
    events.get(name)({ request, waitUntil: set, respondWith: set });
    return promised;
  }
  await run('install');
  await run('activate');
  assert.ok(claimed);
  assert.equal((await run('fetch', { url: scope, mode: 'navigate', method: 'GET' })).url, scope + 'index.html');
  assert.equal((await run('fetch', { url: scope + 'src/app.js', method: 'GET' })).url, scope + 'src/app.js');
  const manifest = JSON.parse(await readFile(new URL('manifest.webmanifest', base), 'utf8'));
  assert.equal(new URL(manifest.start_url, scope).href, scope);
  for (const icon of manifest.icons) {
    const file = await readFile(new URL(icon.src, base));
    assert.equal(file.readUInt32BE(16) + 'x' + file.readUInt32BE(20), icon.sizes);
  }
});