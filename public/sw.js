const CACHE_NAME = 'rsvp-reader-shell-v1.2.0';

const APP_SHELL_ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/icon.svg',
  '/favicon.ico',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png',
];

const STATIC_EXTENSIONS = /\.(?:html|css|js|mjs|json|svg|png|jpg|jpeg|webp|ico|woff|woff2|ttf|otf)$/i;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then(async (cache) => {
        await Promise.allSettled(
          APP_SHELL_ASSETS.map((url) =>
            cache.add(new Request(url, { cache: 'reload' })).catch(() => undefined)
          )
        );
      })
      .then(async () => {
        // Only activate immediately on first-ever setup (when no clients are controlled yet).
        // When an existing app shell is already active, wait until the client approves the update
        // (immediately for critical updates, or on user confirmation / 7-day expiry for non-critical).
        const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: false });
        if (clients.length === 0) {
          await self.skipWaiting();
        }
      })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) =>
        Promise.all(
          cacheNames
            .filter((name) => name !== CACHE_NAME)
            .map((oldCache) => caches.delete(oldCache))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;

  if (data.type === 'SKIP_WAITING' || data.type === 'APPLY_UPDATE') {
    self.skipWaiting();
    return;
  }

  if (data.type === 'PURGE_CACHES') {
    event.waitUntil(
      caches
        .keys()
        .then((names) => Promise.all(names.map((name) => caches.delete(name))))
        .then(() => {
          if (event.ports && event.ports[0]) {
            event.ports[0].postMessage({ ok: true });
          }
        })
        .catch(() => {
          if (event.ports && event.ports[0]) {
            event.ports[0].postMessage({ ok: false });
          }
        })
    );
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  const isSameOrigin = url.origin === self.location.origin;

  // NEVER cache /release.json — server release checks must always reach the network fresh
  if (isSameOrigin && url.pathname === '/release.json') {
    event.respondWith(fetch(new Request(request, { cache: 'no-store' })));
    return;
  }

  const isFontOrigin =
    url.origin === 'https://fonts.googleapis.com' ||
    url.origin === 'https://fonts.gstatic.com';

  // Vite dev-server unhashed modules (/src/*, /@*, /node_modules/*):
  // Network-First with offline cache fallback so dev edits stay consistent.
  const isDevModuleRoute =
    isSameOrigin &&
    (url.pathname.startsWith('/src/') ||
      url.pathname.startsWith('/@') ||
      url.pathname.startsWith('/node_modules/'));

  if (isDevModuleRoute) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        try {
          const networkResponse = await fetch(request);
          if (networkResponse && networkResponse.ok) {
            cache.put(request, networkResponse.clone());
          }
          return networkResponse;
        } catch {
          const cached = await cache.match(request);
          if (cached) return cached;
          return new Response('', { status: 504, statusText: 'Offline' });
        }
      })()
    );
    return;
  }

  // Navigation requests (SPA launch on mobile & installed PWA):
  // Strictly Cache-First once set up so opening the app loads instantly from local storage/cache
  // without refreshing from the server on every launch.
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const cached =
          (await cache.match('/index.html')) ||
          (await cache.match('/')) ||
          (await cache.match(request, { ignoreSearch: true }));

        if (cached) {
          return cached;
        }

        // First-time setup (no cached shell yet): fetch from server and persist locally
        try {
          const networkResponse = await fetch(request);
          if (networkResponse && networkResponse.ok) {
            cache.put('/index.html', networkResponse.clone());
            cache.put('/', networkResponse.clone());
          }
          return networkResponse;
        } catch {
          return new Response('Offline shell unavailable. Connect once to finish setup.', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          });
        }
      })()
    );
    return;
  }

  // Cache-First for all built static assets (/assets/*, fonts, icons, images, manifest)
  const shouldCacheFirst =
    isFontOrigin ||
    (isSameOrigin &&
      (STATIC_EXTENSIONS.test(url.pathname) || url.pathname.startsWith('/assets/')));

  if (!shouldCacheFirst) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request);
      if (cached) {
        return cached;
      }

      try {
        const networkResponse = await fetch(request);
        if (
          networkResponse &&
          (networkResponse.ok || networkResponse.type === 'opaque')
        ) {
          cache.put(request, networkResponse.clone());
        }
        return networkResponse;
      } catch {
        const fallback = await cache.match(request, { ignoreSearch: true });
        if (fallback) return fallback;
        return new Response('', { status: 504, statusText: 'Offline' });
      }
    })()
  );
});
