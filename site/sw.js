/* Flight Timer service worker.
 * - network-first: navigations + same-origin static files (falls back to cache offline)
 * - cache-first:   MapLibre from unpkg.com, Google Fonts CSS + font files, ONNX Runtime Web (pinned version) from cdn.jsdelivr.net
 * - pass-through:  /api/*, and every other cross-origin request (tiles, adsbdb, spotify, ...)
 */
var CACHE = 'ft-v49';
var WIDGET_CACHE = 'ft-widget'; // what the Windows 11 widget shows: the current session and next event (this device only)
var PUSH_CACHE = 'ft-push'; // takeoff/landing alerts already shown by push, read by push.js (never cleared on update)
// MapLibre must match the version in index.html. Precaching it
// makes the app start offline after the first visit; the runtime cache alone only filled on the second visit, because
// the first page load runs before the worker controls the page.
var MAPLIBRE = 'https://unpkg.com/maplibre-gl@5.23.0/dist/maplibre-gl';
// Lazy / opt-in files (airports.json, live.js, cabin.js, model.js, getapp.js, push.js, cond.js, holding.js, arrivals.json, airport_live.json) are not precached; the network-first handler below caches them the first time they are fetched.
var PRECACHE = [
  '/', '/index.html', '/app.js', '/quotes.js', '/sched.js', '/pass.js', '/study.js', '/planner.js', '/callsigns.js', '/grid.json', '/manifest.webmanifest',
  '/icons/icon.svg', '/icons/icon-192.png', '/icons/icon-512.png',
  '/icons/icon-maskable-512.png', '/icons/apple-touch-icon.png', '/widget/win-template.json',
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
      return Promise.all(keys.filter(function (k) { return k !== CACHE && k !== PUSH_CACHE && k !== WIDGET_CACHE; })
        .map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); }).then(drawWidget)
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

// ---------- Windows 11 widget (installed in Edge): drawn from the state the open app sends ----------
var WTAG = 'flight-timer', WTPL = '/widget/win-template.json';
function widgetData(st, now) {
  // a time most of a day or more away also names its day: the next event can be weeks off
  var hm = function (t) { var d = new Date(t), far = Math.abs(t - now) > 18 * 36e5 && d.toDateString() !== new Date(now).toDateString(); return (far ? d.toLocaleDateString([], Math.abs(t - now) < 6 * 864e5 ? { weekday: 'short' } : { month: 'short', day: 'numeric' }) + ' ' : '') + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); };
  var f = st && st.f, n = st && st.n, out = { kick: 'Flight Timer', big: 'No flight', sub: 'Pick a plane to start a session.', next: '', nextSub: '' };
  if (f && now - (f.ld || f.eta) < 3 * 36e5) {
    out.kick = f.fn + '  ' + f.o + ' \u2192 ' + f.d;
    out.big = f.ld ? 'Landed ' + hm(f.ld) : f.eta > now ? 'Lands ' + hm(f.eta) : 'Expected ' + hm(f.eta);
    out.sub = f.dv != null ? 'Diverted' + (f.dv ? ' to ' + f.dv : '') : f.task || (f.city ? 'to ' + f.city : '');
  }
  if (n && n.e > now) { out.next = (n.s <= now ? 'Now: ' : 'Next: ') + n.t; out.nextSub = (n.s <= now ? 'Ends ' + hm(n.e) : hm(n.s)) + (n.l ? ' \u00b7 ' + n.l : ''); }
  // the card reads Markdown: a calendar title or task must not become a link. A zero-width space splits "](" and "<http:".
  for (var k in out) out[k] = String(out[k]).replace(/\](?=\()/g, ']\u200b').replace(/<(?=[a-z][\w+.-]*:|[^\s<>@]+@)/gi, '<\u200b');
  return out;
}
function widgetState() {
  return caches.open(WIDGET_CACHE).then(function (c) { return c.match('/widget-state'); }).then(function (r) { return r ? r.json() : null; }).catch(function () { return null; });
}
function drawWidget() {
  if (!self.widgets) return Promise.resolve();
  return self.widgets.getByTag(WTAG).then(function (w) {
    if (!w) return;
    // cache first: activate waits for this, and page loads wait for activate, so a stalled network must not hold it
    return Promise.all([cacheFirst(new Request(WTPL)).then(function (r) { if (!r.ok) throw 0; return r.text(); }), widgetState()]).then(function (x) {
      return self.widgets.updateByTag(WTAG, { template: x[0], data: JSON.stringify(widgetData(x[1], Date.now())) });
    });
  }).catch(function () {});
}
self.addEventListener('message', function (e) {
  if (!e.data || e.data.type !== 'widget-state') return;
  e.waitUntil(caches.open(WIDGET_CACHE).then(function (c) {
    return c.put('/widget-state', new Response(JSON.stringify(e.data.state || null), { headers: { 'content-type': 'application/json' } }));
  }).then(drawWidget));
});
self.addEventListener('widgetinstall', function (e) {
  e.waitUntil(Promise.all([drawWidget(), self.registration.periodicSync ? self.registration.periodicSync.register(WTAG, { minInterval: 9e5 }).catch(function () {}) : null]));
});
self.addEventListener('widgetresume', function (e) { e.waitUntil(drawWidget()); });
self.addEventListener('widgetuninstall', function (e) {
  if (self.registration.periodicSync && e.widget && e.widget.instances && e.widget.instances.length <= 1) e.waitUntil(self.registration.periodicSync.unregister(WTAG).catch(function () {}));
});
self.addEventListener('periodicsync', function (e) { if (e.tag === WTAG) e.waitUntil(drawWidget()); });
self.addEventListener('widgetclick', function (e) {
  var board = e.action === 'board'; if (!board && e.action !== 'open') return;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (list) {
    if (!list.length) return self.clients.openWindow(board ? '/?go=board' : '/');
    if (board) list[0].postMessage({ type: 'go', go: 'board' });
    return list[0].focus();
  }));
});
