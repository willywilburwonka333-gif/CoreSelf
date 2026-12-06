const APP_SCOPE = new URL(self.registration.scope);
const APP_SHELL = APP_SCOPE.href;
const API_PATH = new URL('api/', APP_SCOPE).pathname;
const CACHE_PREFIX = `core-self:${APP_SCOPE.pathname}:`;
const CACHE_NAME = `${CACHE_PREFIX}genesis-1-4-offline-v2`;

function isAppUrl(url) {
  return url.origin === APP_SCOPE.origin
    && url.pathname.startsWith(APP_SCOPE.pathname)
    && !url.pathname.startsWith(API_PATH);
}

async function warmAppShell() {
  const cache = await caches.open(CACHE_NAME);
  const response = await fetch(APP_SHELL, { cache: 'reload' });
  if (!response.ok) throw new Error('App shell unavailable');
  const html = await response.clone().text();
  const required = [new URL('manifest.webmanifest', APP_SCOPE).href];
  for (const match of html.matchAll(/(?:src|href)=["']([^"']+)["']/g)) {
    const url = new URL(match[1], APP_SCOPE);
    if (isAppUrl(url) && url.pathname.startsWith(new URL('assets/', APP_SCOPE).pathname)) {
      required.push(url.href);
    }
  }
  await cache.addAll([...new Set(required)]);
  await cache.put(APP_SHELL, response);
}

self.addEventListener('install', (event) => {
  event.waitUntil(warmAppShell().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) =>
        (key.startsWith(CACHE_PREFIX) || (APP_SCOPE.pathname === '/' && key === 'core-self-genesis-1-4'))
        && key !== CACHE_NAME
      ).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (!isAppUrl(url)) return;

  if (event.request.mode === 'navigate') {
    event.respondWith(fetch(event.request).catch(async () => {
      const cache = await caches.open(CACHE_NAME);
      return (await cache.match(APP_SHELL)) || Response.error();
    }));
    return;
  }

  const assetsPath = new URL('assets/', APP_SCOPE).pathname;
  const manifestPath = new URL('manifest.webmanifest', APP_SCOPE).pathname;
  if (!url.pathname.startsWith(assetsPath) && url.pathname !== manifestPath) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(event.request);
    if (cached) return cached;
    const response = await fetch(event.request);
    if (response.ok) await cache.put(event.request, response.clone());
    return response;
  })());
});
