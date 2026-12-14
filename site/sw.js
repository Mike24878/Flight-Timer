/* Flight Timer service worker.
 * - network-first: navigations + same-origin static files (falls back to cache offline)
 * - cache-first:   MapLibre from unpkg.com, Google Fonts CSS + font files, ONNX Runtime Web (pinned version) from cdn.jsdelivr.net
 * - pass-through:  /api/*, and every other cross-origin request (tiles, adsbdb, spotify, ...)
 */
var CACHE = 'ft-v42';
var PRECACHE = [
  '/', '/index.html', '/app.js', '/quotes.js', '/sched.js', '/pass.js', '/study.js', '/planner.js', '/callsigns.js', '/live.js', '/airport_live.json', '/model.js', '/grid.json', '/manifest.webmanifest', '/cond.js', '/holding.js', '/arrivals.json',
  '/icons/icon.svg', '/icons/icon-192.png', '/icons/icon-512.png',
  '/icons/icon-maskable-512.png', '/icons/apple-touch-icon.png'
];
var STATIC_RE = /\.(?:html|js|css|webmanifest|json|png|svg|ico|jpg|jpeg|webp|woff2?|onnx)$/i; // .onnx: the optional model in /model/
var CDN_HOSTS = ['unpkg.com', 'fonts.googleapis.com', 'fonts.gstatic.com', 'cdnjs.cloudflare.com', 'cdn.jsdelivr.net'];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      // best effort: one missing file must not break install
      return Promise.all(PRECACHE.map(function (u) {
        return c.add(new Request(u, { cache: 'reload' })).catch(function () {});
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; })
        .map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

function networkFirst(req, fallbackUrl) {
  return fetch(req).then(function (res) {
    if (res && res.ok && res.type === 'basic') {
      var copy = res.clone();
      caches.open(CACHE).then(function (c) { c.put(req, copy); });
    }
    return res;
  }).catch(function () {
    return caches.match(req, { ignoreSearch: req.mode === 'navigate' }).then(function (hit) {
      if (hit) return hit;
      if (fallbackUrl) return caches.match(fallbackUrl).then(function (f) { return f || Response.error(); });
      return Response.error();
    });
  });
}

function cacheFirst(req) {
  return caches.match(req).then(function (hit) {
    if (hit) return hit;
    return fetch(req).then(function (res) {
      // cache ok responses and opaque (no-cors) font/CSS responses
      if (res && (res.ok || res.type === 'opaque')) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); });
      }
      return res;
    });
  });
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);

  if (url.origin === self.location.origin) {
    if (url.pathname.indexOf('/api/') === 0 || url.pathname === '/api') return; // never cache
    if (req.mode === 'navigate') { e.respondWith(networkFirst(req, '/index.html')); return; }
    if (STATIC_RE.test(url.pathname)) { e.respondWith(networkFirst(req)); return; }
    return;
  }

  if (CDN_HOSTS.indexOf(url.hostname) !== -1) {
    if (url.hostname === 'unpkg.com' && !/maplibre/i.test(url.pathname)) return;
    if (url.hostname === 'cdnjs.cloudflare.com' && !/\/pdf\.js\//.test(url.pathname)) return; // only pdf.js, for flashcard import
    if (url.hostname === 'cdn.jsdelivr.net' && !/^\/npm\/onnxruntime-web@\d+\.\d+\.\d+\//.test(url.pathname)) return; // only the pinned ONNX Runtime Web, for Model (beta)
    e.respondWith(cacheFirst(req));
  }
  // any other cross-origin request: no respondWith, browser handles it
});

// tapping a landing or flight-deck notification brings the app back
self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) if ('focus' in list[i]) return list[i].focus();
    return self.clients.openWindow('/');
  }));
});
