/* sw.js — cache everything on install, then serve from cache while quietly
 * refreshing in the background (stale-while-revalidate).
 *
 * The app makes no network calls of its own, so once this has run the game works
 * with the radio off.  Serving cache-first alone would be simpler, but it also
 * means an installed copy never sees an update again; revalidating means a
 * deploy is picked up on the next load after the one that fetched it.  Bumping
 * CACHE forces the refresh immediately instead. */
var CACHE = 'spades-ai-v5';
var ASSETS = [
  './', './index.html', './app.css', './manifest.webmanifest', './icon.svg',
  './icon-180.png', './icon-192.png', './icon-512.png', './icon-maskable-512.png',
  './js/cards.js', './js/rules.js', './js/counting.js', './js/bidding.js',
  './js/play.js', './js/engine.js', './js/search.js', './js/game.js',
  './js/avatars.js', './js/ui.js'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return Promise.all(ASSETS.map(function (u) {
      return c.add(new Request(u, { cache: 'reload' })).catch(function () {});
    }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k !== CACHE; })
                         .map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  var url;
  try { url = new URL(e.request.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;

  e.respondWith(caches.open(CACHE).then(function (cache) {
    return cache.match(e.request, { ignoreSearch: true }).then(function (hit) {
      var net = fetch(e.request).then(function (res) {
        if (res && res.ok && res.type === 'basic') cache.put(e.request, res.clone());
        return res;
      }).catch(function () {
        return hit || cache.match('./index.html');
      });
      return hit || net;          /* cached copy now, fresh one next time */
    });
  }));
});
