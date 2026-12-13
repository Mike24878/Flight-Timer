/* Flight Timer — Push alerts for planned flights (Web Push). Loaded only when the Saved view opens or push alerts are on.
 * window.PUSH = {
 *   mount(el, opts)    render the "Push alerts" switch into el. opts: {toast(msg), flights() -> list for the server}
 *   sync(list, force)  send this device's subscription and planned flights to the server when they changed
 *                      (or once a day); no network when nothing changed. Resolves 'ok' | 'same' | 'off' | 'noserver' | 'error'
 *   seen()             {flightId: {up, ld}} alerts the service worker already showed (sw.js writes them)
 *   state()            'ios' | 'none' | 'denied' | 'noserver' | 'off' | 'on' | 'busy' | 'error'
 * }
 * Storage: 'ft2.push' = true while on; 'ft2.pushSync' = {h, t, ep} (last sync: hash, time, endpoint).
 * The server (cloudflare/push.ts) answers 501 when it has no KV namespace or VAPID keys: the switch then says that
 * alerts only work while the page is open. The notification permission is only ever asked for in the switch's tap.
 */
(function () {
  var get = function (k, d) { try { var v = localStorage.getItem('ft2.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
  var set = function (k, v) { try { if (v == null) localStorage.removeItem('ft2.' + k); else localStorage.setItem('ft2.' + k, JSON.stringify(v)); } catch (e) {} };
  var on = function () { return get('push', false) === true; };
  var setOn = function (v) { set('push', !!v); if (!v) set('pushSync', null); };

  var TEXT = {
    off: 'Takeoff and landing alerts for planned flights, even when Flight Timer is closed.',
    on: 'On. Takeoff and landing alerts arrive even when Flight Timer is closed.',
    busy: 'Turning on…',
    ios: 'On iPhone, add Flight Timer to your Home Screen first (Share, then Add to Home Screen).',
    none: 'This browser can’t get push alerts. Alerts only work while this page is open.',
    denied: 'Notifications are blocked for this site. Allow them in your browser settings to use push alerts.',
    noserver: 'Push alerts aren’t set up on this server yet. Alerts only work while this page is open.',
    error: 'Couldn’t turn on push alerts. Check your connection and try again.'
  };
  var st = 'off', busy = false, key, el = null, opts = {}; // key: undefined = not asked yet, '' = server has none, null = couldn't reach it

  function support() {
    var ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    var standalone = navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
    // iOS 16.4+ has Web Push only for web apps added to the Home Screen
    if (ios && !standalone) return 'ios';
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'none';
    if (Notification.permission === 'denied') return 'denied';
    return 'ok';
  }
  function b64d(s) { var t = atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), o = new Uint8Array(t.length); for (var i = 0; i < t.length; i++) o[i] = t.charCodeAt(i); return o; }
  function hash(s) { var h = 5381; for (var i = 0; i < s.length; i++) h = (h * 33 ^ s.charCodeAt(i)) >>> 0; return h.toString(36) + s.length; }
  function wait(ms, v) { return new Promise(function (r) { setTimeout(function () { r(v); }, ms); }); }
  // the app registers sw.js only on https; without a registration there is nothing to receive pushes
  function swReg() {
    if (!('serviceWorker' in navigator)) return Promise.resolve(null);
    return Promise.resolve(navigator.serviceWorker.getRegistration ? navigator.serviceWorker.getRegistration() : null).catch(function () { return null; }).then(function (r) {
      if (!r) return null;
      return Promise.race([navigator.serviceWorker.ready, wait(5000, r)]);
    });
  }
  function fetchKey() {
    return fetch('/api/push/key', { cache: 'no-store' }).then(function (r) {
      if (!r.ok) { key = r.status === 501 || r.status === 404 ? '' : null; return key; }
      return r.json().then(function (j) { var k = j && typeof j.key === 'string' ? j.key : ''; try { if (b64d(k).length !== 65) k = ''; } catch (e) { k = ''; } key = k; return key; });
    }).catch(function () { key = null; return null; });
  }
  function permission() {
    return new Promise(function (res) { var r = Notification.requestPermission(res); if (r && r.then) r.then(res, function () { res('default'); }); });
  }
  function sameKey(sub) {
    var a = sub.options && sub.options.applicationServerKey; if (!a || !key) return true;
    var x = new Uint8Array(a), y = b64d(key); if (x.length !== y.length) return false;
    for (var i = 0; i < x.length; i++) if (x[i] !== y[i]) return false; return true;
  }

  function render() {
    if (!el || !el.isConnected) return;
    var t = el.querySelector('#pushTog'), n = el.querySelector('#pushNote'); if (!t || !n) return;
    var s = busy ? 'busy' : st, dis = busy || s === 'ios' || s === 'none' || s === 'denied' || s === 'noserver';
    t.checked = s === 'on' || s === 'busy'; t.disabled = dis; t.style.opacity = dis && !busy ? '.45' : '';
    t.setAttribute('aria-describedby', 'pushNote');
    n.textContent = TEXT[s] || ''; el.dataset.state = s;
  }
  function refresh() {
    var sp = support();
    if (sp !== 'ok') { st = sp; render(); return Promise.resolve(st); }
    return swReg().then(function (reg) {
      if (!reg) { st = 'none'; return; }
      if (!on()) { st = key === '' ? 'noserver' : 'off'; return; }
      return reg.pushManager.getSubscription().then(function (sub) { if (!sub) setOn(false); st = sub ? 'on' : 'off'; });
    }).catch(function () { st = on() ? 'on' : 'off'; }).then(function () {
      render();
      // ask the server once whether it can send pushes, so the switch can say so before anyone taps it
      if (st === 'off' && key === undefined) return fetchKey().then(function () { if (st === 'off' && key === '') st = 'noserver'; render(); });
    }).then(function () { return st; });
  }

  function enable() {
    if (busy) return;
    if (key === '') { st = 'noserver'; render(); return; }
    // the permission prompt comes from this tap and nothing else (Safari needs it inside the tap)
    var perm = Notification.permission === 'granted' ? Promise.resolve('granted') : permission();
    busy = true; render();
    perm.then(function (p) {
      if (p !== 'granted') { st = p === 'denied' ? 'denied' : 'off'; return; }
      return (key ? Promise.resolve(key) : fetchKey()).then(function (k) {
        if (!k) { st = k === '' ? 'noserver' : 'error'; return; }
        return swReg().then(function (reg) {
          if (!reg) { st = 'none'; return; }
          return reg.pushManager.getSubscription().then(function (sub) {
            if (sub && !sameKey(sub)) return sub.unsubscribe().then(function () { return null; });
            return sub;
          }).then(function (sub) {
            return sub || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64d(k) });
          }).then(function () {
            setOn(true);
            return sync(opts.flights ? opts.flights() : [], true);
          }).then(function (r) {
            if (r === 'ok') { st = 'on'; if (opts.toast) opts.toast('Push alerts are on.'); }
            else if (r === 'noserver') st = 'noserver';
            else { st = 'error'; off(true); }
          });
        });
      });
    }).catch(function () { st = 'error'; setOn(false); }).then(function () { busy = false; render(); });
  }
  // turn off here and on the server; quiet = no toast (a failed turn-on)
  function off(quiet) {
    var was = get('pushSync', {}) || {};
    setOn(false);
    return swReg().then(function (reg) { return reg && reg.pushManager.getSubscription(); }).then(function (sub) {
      var ep = (sub && sub.endpoint) || was.ep;
      if (ep) fetch('/api/push/sub', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: ep }) }).catch(function () {});
      return sub && sub.unsubscribe();
    }).catch(function () {}).then(function () { if (!quiet) { st = 'off'; render(); if (opts.toast) opts.toast('Push alerts are off.'); } });
  }

  // Sends {sub, flights}; skipped when nothing changed in the last 20 hours. A new endpoint (the browser renewed
  // the subscription) replaces the old one on the server.
  function sync(list, force) {
    if (!on()) return Promise.resolve('off');
    return swReg().then(function (reg) { return reg ? reg.pushManager.getSubscription() : null; }).then(function (sub) {
      if (!sub) { setOn(false); st = 'off'; render(); return 'off'; }
      var j = sub.toJSON ? sub.toJSON() : sub, body = JSON.stringify({ sub: { endpoint: j.endpoint, keys: j.keys }, flights: list || [] });
      var h = hash(body), last = get('pushSync', {}) || {};
      if (!force && last.h === h && Date.now() - (last.t || 0) < 20 * 36e5) return 'same';
      return fetch('/api/push/sub', { method: 'POST', headers: { 'content-type': 'application/json' }, body: body }).then(function (r) {
        if (r.status === 501 || r.status === 404) { key = ''; setOn(false); sub.unsubscribe().catch(function () {}); st = 'noserver'; render(); return 'noserver'; }
        if (!r.ok) return 'error';
        if (last.ep && last.ep !== j.endpoint) fetch('/api/push/sub', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: last.ep }) }).catch(function () {});
        set('pushSync', { h: h, t: Date.now(), ep: j.endpoint });
        return 'ok';
      });
    }).catch(function () { return 'error'; });
  }
  function seen() {
    if (!window.caches) return Promise.resolve({});
    return caches.open('ft-push').then(function (c) { return c.match('/push-seen'); }).then(function (r) { return r ? r.json() : {}; }).catch(function () { return {}; });
  }

  function mount(node, o) {
    el = node; opts = o || {};
    node.innerHTML = '<div class="group"><label class="sw"><span style="min-width:0"><span style="display:block">Push alerts</span><small id="pushNote" style="display:block;font-size:13px;color:var(--ink2);margin-top:2px;line-height:1.35"></small></span><input type="checkbox" class="tog" id="pushTog" role="switch"></label></div>';
    var t = node.querySelector('#pushTog');
    t.addEventListener('change', function () { if (t.checked) enable(); else if (!busy) off(); });
    var sp = support(); if (!busy) st = sp !== 'ok' ? sp : on() ? 'on' : key === '' ? 'noserver' : 'off';
    render();
    return refresh();
  }

  window.PUSH = { mount: mount, sync: sync, seen: seen, state: function () { return busy ? 'busy' : st; }, refresh: refresh };
})();
