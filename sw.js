'use strict';
const VERSION = 'v1.0.0';
// Path-specific cache name prevents sibling apps on the same GitHub Pages origin
// from deleting each other's caches. Only same-origin app files are cached;
// third-party dictionary/translation API requests always go to the network.
const PREFIX = 'dict-cards:' + self.registration.scope + ':';
const CACHE = PREFIX + VERSION;
const ASSETS = [
  './', './index.html', './styles.css', './phonics.js', './spell.js', './app.js', './update.js',
  './data/words.json', './data/pron.txt', './manifest.webmanifest',
  './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png',
  './icons/apple-touch-icon.png', './icons/maskable-512.png',
];
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' })))));
});
// skipWaiting only when the user taps 「立即更新」 (message SKIP_WAITING).
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) =>
    Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k)))
  ).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || !url.href.startsWith(self.registration.scope)) return;
  const allowed = new Set(ASSETS.map((p) => new URL(p, self.registration.scope).href));
  if (event.request.mode === 'navigate') {
    const target = new URL(url.href);
    target.search = ''; target.hash = '';
    if (target.href !== self.registration.scope && target.href !== new URL('./index.html', self.registration.scope).href) return;
    event.respondWith(caches.open(CACHE).then((cache) => cache.match('./index.html').then((hit) => hit || fetch(event.request))));
  } else if (allowed.has(url.origin + url.pathname)) {
    event.respondWith(caches.open(CACHE).then((cache) => cache.match(url.origin + url.pathname).then((hit) => hit || fetch(event.request))));
  }
});
