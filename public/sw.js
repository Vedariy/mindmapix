// SPDX-License-Identifier: MIT

importScripts('./work-offline.js');
const CACHE_NAME = 'mindmapix-pwa-v5-' + self.workOffline.version;

const APP_SHELL_FILES = [
  '',
  'index.html',
  'manifest.webmanifest',
  'favicon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  ...self.workOffline.assets,
];

function getScopeUrl() {
  return self.registration.scope.endsWith('/')
    ? self.registration.scope
    : `${self.registration.scope}/`;
}

self.addEventListener('install', (event) => {
  const scope = getScopeUrl();
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL_FILES.map((file) => new URL(file, scope).toString())))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('mindmapix-pwa-') && key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method === 'POST' && request.url === new URL('share-incoming', getScopeUrl()).href) {
    event.respondWith(
      request.formData().then((data) => {
        const lines = ['title', 'text', 'url']
          .map((k) => String(data.get(k) || '').trim())
          .filter(Boolean);
        const target = new URL(getScopeUrl());
        target.hash =
          'shared=' + encodeURIComponent([...new Set(lines)].join('\n').slice(0, 16000));
        return Response.redirect(target.href, 303);
      }),
    );
    return;
  }
  if (
    request.method !== 'GET' ||
    request.headers.has('authorization') ||
    request.cache === 'no-store'
  )
    return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (
    url.pathname.startsWith('/v1/') ||
    url.pathname.endsWith('/health') ||
    url.pathname.includes('/ws-signaling')
  )
    return;

  const scope = getScopeUrl();
  const indexUrl = new URL('index.html', scope).toString();

  // SPA navigation: network-first with offline fallback to cached index.html
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put(indexUrl, copy));
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_NAME);
          return (await cache.match(indexUrl)) || (await cache.match(scope)) || Response.error();
        }),
    );
    return;
  }

  // Immutable hashed Vite bundles (/assets/*): cache-first
  if (url.pathname.includes('/assets/')) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response.ok) {
          void cache.put(request, response.clone());
        }
        return response;
      }),
    );
    return;
  }

  // Other same-origin static files: stale-while-revalidate
  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) => {
      const cached = await cache.match(request);
      const networkPromise = fetch(request)
        .then((response) => {
          if (response.ok) {
            void cache.put(request, response.clone());
          }
          return response;
        })
        .catch(() => undefined);
      return cached || (await networkPromise) || Response.error();
    }),
  );
});
