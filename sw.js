/* Service Worker: macht die App offline nutzbar.
   Strategie "Network first": Ist Internet da, wird immer die neueste Version geladen
   (damit Updates auf dem iPhone ankommen); offline wird die zwischengespeicherte Version genutzt.
   Hinweis: Die getrackten Daten liegen NICHT hier, sondern im localStorage der App. */

const CACHE_PREFIX = 'habittracker-';
const CACHE = CACHE_PREFIX + 'v1';
const ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './manifest.webmanifest',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      // Nur eigene alte Caches löschen (auf username.github.io teilen sich alle Projekte eine Origin)
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await Promise.race([
        // HTTP-Cache umgehen, damit Updates sofort ankommen; Fallback für Browser, die das bei Navigationen ablehnen
        fetch(req, { cache: 'no-cache' }).catch((err) => (err instanceof TypeError ? fetch(req) : Promise.reject(err))),
        new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 4000)),
      ]);
      if (res && res.ok) cache.put(req, res.clone());
      return res;
    } catch (e) {
      const cached = await cache.match(req, { ignoreSearch: true });
      if (cached) return cached;
      if (req.mode === 'navigate') return (await cache.match('./index.html')) || Response.error();
      return Response.error();
    }
  })());
});
