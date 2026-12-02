'use strict';

const scope = self.registration.scope;
const cachePrefix = 'carta-studio-' + scope + '-';
const cacheName = cachePrefix + 'v2';
const shell = ['./', 'index.html', 'style.css', 'app.js', 'app.js?v=backup1', 'install.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
const shellUrls = new Set(shell.map((path) => new URL(path, scope).href));

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) =>
    cache.addAll(shell.map((path) => new Request(new URL(path, scope), { cache: 'reload' })))
  ));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith(cachePrefix) && key !== cacheName)
      .map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  const isNavigation = request.mode === 'navigate' &&
    (url.pathname === new URL(scope).pathname || url.pathname === new URL('index.html', scope).pathname) &&
    url.origin === self.location.origin;
  if (request.method !== 'GET' || (!isNavigation && !shellUrls.has(url.href))) return;
  const key = isNavigation ? new URL('./', scope).href : url.href;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    try {
      const response = await fetch(request);
      if (response.ok) await cache.put(key, response.clone()).catch(() => {});
      return response;
    } catch (error) {
      const cached = await cache.match(key);
      if (cached) return cached;
      throw error;
    }
  })());
});
