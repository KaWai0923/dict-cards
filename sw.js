'use strict';
const VERSION = 'v1.1.0';
// Path-specific cache name prevents sibling apps on the same GitHub Pages origin
// from deleting each other's caches. Only same-origin app files are cached;
// third-party dictionary/translation API requests always go to the network.
const PREFIX = 'dict-cards:' + self.registration.scope + ':';
const CACHE = PREFIX + VERSION;
const AUDIO_CACHE = PREFIX + 'audio-runtime';
// App shell + dictionary data only. Pronunciation mp3s are cached on first play
// (and optionally warmed in the background) so install stays small.
const ASSETS = [
  './', './index.html', './styles.css', './phonics.js', './spell.js', './app.js', './update.js',
  './data/words.json', './data/pron.txt', './data/offline-dict.txt', './data/ATTRIBUTION.txt',
  './manifest.webmanifest',
  './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png',
  './icons/apple-touch-icon.png', './icons/maskable-512.png',
  './audio/index.json',
  './credits.html',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      cache.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' })))
    )
  );
});

// skipWaiting only when the user taps 「立即更新」 (message SKIP_WAITING).
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k.startsWith(PREFIX) && k !== CACHE && k !== AUDIO_CACHE)
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

function isBundledAudio(url) {
  return /\/audio\/[^/]+\.mp3$/i.test(url.pathname) && !url.pathname.endsWith('/audio/index.json');
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || !url.href.startsWith(self.registration.scope)) return;

  if (event.request.mode === 'navigate') {
    const target = new URL(url.href);
    target.search = '';
    target.hash = '';
    if (target.href !== self.registration.scope && target.href !== new URL('./index.html', self.registration.scope).href) return;
    event.respondWith(
      caches.open(CACHE).then((cache) =>
        cache.match('./index.html').then((hit) => hit || fetch(event.request))
      )
    );
    return;
  }

  const allowed = new Set(ASSETS.map((p) => new URL(p, self.registration.scope).href));
  const abs = url.origin + url.pathname;

  if (allowed.has(abs)) {
    event.respondWith(
      caches.open(CACHE).then((cache) =>
        cache.match(abs).then((hit) => hit || fetch(event.request).then((res) => {
          if (res && res.ok) try { cache.put(abs, res.clone()); } catch (e) {}
          return res;
        }))
      )
    );
    return;
  }

  // Pronunciation clips: cache-first after first successful fetch.
  if (isBundledAudio(url)) {
    event.respondWith(
      caches.open(AUDIO_CACHE).then(async (cache) => {
        const hit = await cache.match(event.request);
        if (hit) return hit;
        try {
          const res = await fetch(event.request);
          if (res && res.ok) {
            try { await cache.put(event.request, res.clone()); } catch (e) {}
          }
          return res;
        } catch (e) {
          return hit || Response.error();
        }
      })
    );
  }
});
