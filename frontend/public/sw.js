/**
 * DocuTrust service worker — makes the installed app open offline.
 *
 * Strategy:
 *   - shell + hashed static assets  → cache first (the build output is immutable)
 *   - navigations                   → network first, cached shell when offline
 *   - CDN assets (pdf.js worker, webfonts) → cached on first use
 *   - backend API (REACT_APP_API_URL)      → NEVER cached: analysis and officer
 *     reviews must reach the backend when it is up. Offline, the app already
 *     falls back to its committed fixtures (src/services/api.js), which is what
 *     keeps the demo usable with no server at all.
 */
const CACHE = 'doctrust-v1';
const SHELL = ['./', './manifest.json', './icon-192.png', './icon-512.png'];
const CDN_HOSTS = ['cdnjs.cloudflare.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => Promise.all(SHELL.map((url) => cache.add(url).catch(() => null))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response && (response.ok || response.type === 'opaque')) {
    const cache = await caches.open(CACHE);
    cache.put(request, response.clone()).catch(() => null);
  }
  return response;
}

async function networkFirst(request) {
  try {
    const response = await fetch(request);
    if (response && response.ok) {
      const cache = await caches.open(CACHE);
      cache.put('./', response.clone()).catch(() => null);
    }
    return response;
  } catch (err) {
    const cached =
      (await caches.match(request, { ignoreSearch: true })) ||
      (await caches.match('./'));
    if (cached) return cached;
    throw err;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  if (url.origin === self.location.origin) {
    if (request.mode === 'navigate') {
      event.respondWith(networkFirst(request));
      return;
    }
    event.respondWith(cacheFirst(request));
    return;
  }

  if (CDN_HOSTS.includes(url.hostname)) {
    event.respondWith(cacheFirst(request));
    return;
  }

  // Anything else is the API (or an unknown host): straight to the network.
});
