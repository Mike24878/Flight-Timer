/* Flight Timer service worker.
 * - network-first: navigations + same-origin static files (falls back to cache offline)
 * - cache-first:   MapLibre from unpkg.com, Google Fonts CSS + font files, ONNX Runtime Web (pinned version) from cdn.jsdelivr.net
 * - pass-through:  /api/*, and every other cross-origin request (tiles, adsbdb, spotify, ...)
 */
var CACHE = 'ft-v45';
var PUSH_CACHE = 'ft-push'; // takeoff/landing alerts already shown by push, read by push.js (never cleared on update)
// MapLibre must match the version in index.html. Precaching it
// makes the app start offline after the first visit; the runtime cache alone only filled on the second visit, because
// the first page load runs before the worker controls the page.
var MAPLIBRE = 'https://unpkg.com/maplibre-gl@5.23.0/dist/maplibre-gl';
// Lazy / opt-in files (airports.json, live.js, cabin.js, model.js, push.js, cond.js, holding.js, arrivals.json, airport_live.json) are not precached; the network-first handler below caches them the first time they are fetched.
var PRECACHE = [
  '/', '/index.html', '/app.js', '/quotes.js', '/sched.js', '/pass.js', '/study.js', '/planner.js', '/callsigns.js', '/grid.json', '/manifest.webmanifest',
  '/icons/icon.svg', '/icons/icon-192.png', '/icons/icon-512.png',
  '/icons/icon-maskable-512.png', '/icons/apple-touch-icon.png',
  MAPLIBRE + '.js', MAPLIBRE + '.css'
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
      return Promise.all(keys.filter(function (k) { return k !== CACHE && k !== PUSH_CACHE; })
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
    if (url.pathname.indexOf('/routes/obs/') === 0) return; // 2 MB observed-route tables: the browser's HTTP cache handles them, not this cache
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

// ---------- Web Push: takeoff and landing alerts for planned flights (sent by the Worker's cron, cloudflare/push.ts) ----------
// payload: {v:1, id, ev:'up'|'air'|'ld', fn:'UA 916', label, eta (ms or null), o, d (city names or '')}
function pushText(d) {
  var fn = d.fn || 'Your flight', lb = d.label || '';
  if (d.ev === 'ld') return [fn + ' has landed' + (d.d ? ' in ' + d.d : ''), lb ? lb + ' is on the ground.' : 'It’s on the ground.'];
  var t = '';
  try { if (d.eta) t = ' Lands about ' + new Date(d.eta).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + '.'; } catch (e) {}
  return [fn + (d.ev === 'up' ? ' just took off' : ' is in the air') + (d.d ? ' to ' + d.d : ''), (lb ? lb + ': study' : 'Study') + ' until it lands?' + t];
}
// remember what was shown, so the open app doesn't announce the same takeoff again
function pushSeen(d) {
  if (!d.id || !/^[a-z0-9]{4,24}$/i.test(d.id)) return Promise.resolve();
  return caches.open(PUSH_CACHE).then(function (c) {
    return c.match('/push-seen').then(function (r) { return r ? r.json() : {}; }).catch(function () { return {}; }).then(function (m) {
      var now = Date.now(), k = d.ev === 'ld' ? 'ld' : 'up';
      for (var id in m) if (!m[id] || now - (m[id].t || 0) > 4 * 864e5) delete m[id];
      m[d.id] = m[d.id] || {}; m[d.id][k] = 1; m[d.id].t = now;
      return c.put('/push-seen', new Response(JSON.stringify(m), { headers: { 'content-type': 'application/json' } }));
    });
  }).catch(function () {});
}
self.addEventListener('push', function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = {}; }
  var t = d && d.v === 1 ? pushText(d) : ['Flight Timer', 'A planned flight has an update.'];
  e.waitUntil(Promise.all([
    self.registration.showNotification(t[0], { body: t[1], icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', tag: 'plan-' + (d.id || 'x') + '-' + (d.ev === 'ld' ? 'ld' : 'up'), data: { url: '/' } }),
    pushSeen(d)
  ]));
});
