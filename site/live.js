/* Flight Timer — live airport cameras ("Watch arrival live").
 * Loaded on the first tap of the chip. window.LIVE = { open(box, o), close(box), closeAll(), isOpen(box) }
 * o: { code, city, name, items (from airport_live.json), btn, toast, off }
 * - One muted YouTube player at a time (youtube-nocookie.com), shown only after a tap, never with sound until the
 *   person unmutes it in the player. It stops when the panel closes, the view changes or the page is hidden.
 * - /api/live says which videos still exist; it can't say whether a stream is live this minute, so streams that
 *   aren't 24/7 say "May be offline".
 * - No overlay covers the player and the frame keeps the page's referrer (YouTube's embed rules).
 */
(function () {
  'use strict';
  var open = new Map(); // box -> state
  var ARR = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 9 9 3M4 3h5v5"/></svg>';
  var X = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function okUrl(u) { try { var x = new URL(u); return x.protocol === 'https:' && !x.username && !x.password ? x.href : ''; } catch (e) { return ''; } }
  var VID = /^[\w-]{11}$/, CH = /^UC[\w-]{22}$/;
  function embeds(items) { return (items || []).filter(function (x) { return x && (x.k === 'yt' && VID.test(x.v || '') || x.k === 'ch' && CH.test(x.c || '')); }); }
  function src(x) {
    var q = 'autoplay=1&mute=1&playsinline=1&rel=0';
    // the channel form shows whatever that channel streams now; it is only used for single-airport 24/7 channels
    return x.k === 'yt' ? 'https://www.youtube-nocookie.com/embed/' + x.v + '?' + q : 'https://www.youtube-nocookie.com/embed/live_stream?channel=' + x.c + '&' + q;
  }
  function status(st, x) {
    if (!x) return ['', ''];
    if (x.k === 'ch') return ['', 'Live channel'];// a channel's current live stream has no video id to check: neutral, not "May be offline"
    var s = st.live && x.k === 'yt' ? st.live[x.v] : null;
    if (st.live === null) return ['', 'Checking…'];
    if (s === 'gone') return ['warn', 'Not available'];
    if (x.s === '24/7' && s === 'up') return ['ok', '24/7 stream'];
    return ['warn', 'May be offline'];
  }
  function usable(st) { return st.vids.filter(function (x) { return !(x.k === 'yt' && st.live && st.live[x.v] === 'gone'); }); }

  function draw(box, st) {
    var o = st.o, vids = usable(st), cur = vids.indexOf(st.cur) >= 0 ? st.cur : vids[0] || null;
    var swapped = cur !== st.cur;st.cur = cur;
    var stt = status(st, cur), links = [];
    if (cur && okUrl(cur.u)) links.push('<a href="' + esc(okUrl(cur.u)) + '" target="_blank" rel="noopener">Open on YouTube' + ARR + '</a>');
    (o.items || []).forEach(function (x) {
      if (!x || x === cur) return;
      var u = okUrl(x.u);if (!u) return;
      // other cameras that can't be played here (or were checked and are gone): plain links
      if (x.k === 'link' || x.k === 'audio' || vids.indexOf(x) < 0) links.push('<a href="' + esc(u) + '" target="_blank" rel="noopener">' + esc(x.n || x.t || 'Live camera') + ARR + '</a>');
    });
    var chip = cur ? '<span class="camst ' + stt[0] + '" aria-live="polite"><i></i>' + esc(stt[1]) + '</span>' : '<span></span>';
    var seg = vids.length > 1 ? '<div class="seg" role="group" aria-label="Camera">' + vids.map(function (x, i) {
      return '<button data-ci="' + i + '" aria-pressed="' + (x === cur) + '" title="' + esc(x.n || x.t) + '">' + esc(x.n || 'Camera ' + (i + 1)) + '</button>'; }).join('') + '</div>' : '';
    var ln = links.length ? '<div class="caml">' + links.join('') + '</div>' : '';
    // the panel is built once per camera; a status or list change only rewrites the chip, the camera buttons and the links, so the playing frame is never detached (that restarts it)
    var shell = box.querySelector('.camp');
    if (shell && cur && st.drawn === cur && !swapped && st.frameBox && st.frameBox.isConnected) {
      var c = shell.querySelector('.camst'), sw = shell.querySelector('.camsegw'), lw = shell.querySelector('.camlw');
      if (c) c.outerHTML = chip;
      if (sw) sw.innerHTML = seg;
      if (lw) lw.innerHTML = ln;
      return;
    }
    var h = '<div class="card camp" role="region" aria-label="Live cameras at ' + esc(o.city) + '">' +
      '<div class="hd"><h3>' + esc(o.city) + ' live <span class="num" style="font-weight:600;color:var(--ink2)">' + esc(o.code) + '</span></h3>' + chip +
      '<button class="ib camx" aria-label="Close live cameras">' + X + '</button></div><div class="camsegw" style="display:contents">' + seg + '</div>';
    if (cur) {
      h += '<div class="camv"></div><div class="camt">' + esc(cur.t || cur.n) + (cur.w ? '<span>' + esc(cur.w) + '</span>' : '') + '</div>' +
        '<p class="note">Plays muted; tap the video for sound. Streamed by ' + esc(cur.n || 'an independent channel') + ' on YouTube' + (cur.s === '24/7' ? '' : ', at the times they choose') + '.</p>';
    } else h += '<p class="note" style="margin-top:6px">No live video can be shown here' + (st.live === null ? ' yet' : '') + '. ' + (links.length ? 'These open in a new tab:' : '') + '</p>';
    h += '<div class="camlw" style="display:contents">' + ln + '</div><button class="lnk camoff">Turn off airport cameras</button></div>';
    box.innerHTML = h;st.drawn = cur;
    var v = box.querySelector('.camv');st.frameBox = v;
    if (v) play(v, st, cur);
  }
  function key(x) { return x.k + ':' + (x.v || x.c); }
  function play(v, st, x) {
    if (document.hidden) { st.frame = null; v.innerHTML = '<div class="off">Paused while the app is in the background.</div>'; return; }
    var f = document.createElement('iframe');
    f.src = src(x);f.dataset.key = key(x);f.title = 'Live camera: ' + (x.t || x.n || '');
    f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';f.allowFullscreen = true;
    f.referrerPolicy = 'strict-origin-when-cross-origin';// YouTube's embedded player needs to know the site it's on
    v.appendChild(f);st.frame = f;
  }
  function check(box, st) {
    if (!st.vids.some(function (x) { return x.k === 'yt'; })) { st.live = {}; return; }
    fetch('/api/live?iata=' + encodeURIComponent(st.o.code)).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; })
      .then(function (j) {
        if (open.get(box) !== st) return;
        var m = {};(j && Array.isArray(j.items) ? j.items : []).forEach(function (x) { if (x && typeof x.v === 'string') m[x.v] = x.st; });
        st.live = m;draw(box, st);
      });
  }
  function openPanel(box, o) {
    if (!box) return;
    if (open.size) closeAll();// one player at a time
    var st = { o: o, vids: embeds(o.items), live: null, cur: null, frame: null };
    st.cur = st.vids[0] || null;open.set(box, st);box.dataset.code = o.code;
    if (o.btn) o.btn.setAttribute('aria-expanded', 'true');
    box.onclick = function (e) {
      var t = e.target.closest('button');if (!t) return;
      if (t.classList.contains('camx')) { close(box);if (o.btn && o.btn.isConnected) o.btn.focus(); return; }
      if (t.classList.contains('camoff')) { if (o.off) o.off(); return; }
      if (t.dataset.ci != null) { var x = usable(st)[+t.dataset.ci];if (x && x !== st.cur) { st.cur = x;st.frame = null;draw(box, st);var b = box.querySelector('[data-ci="' + t.dataset.ci + '"]');if (b) b.focus(); } }
    };
    draw(box, st);check(box, st);
    requestAnimationFrame(function () { var c = box.querySelector('.camp');if (c && c.scrollIntoView) c.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); });
  }
  function close(box) {
    var st = open.get(box);if (!box) return;
    open.delete(box);delete box.dataset.code;box.onclick = null;box.innerHTML = '';
    if (st && st.o.btn) st.o.btn.setAttribute('aria-expanded', 'false');
  }
  function closeAll() { Array.from(open.keys()).forEach(close); }
  // a player on a hidden page would keep streaming: stop it, and start it again when the page is back
  document.addEventListener('visibilitychange', function () {
    open.forEach(function (st, box) {
      var v = box.querySelector('.camv');if (!v || !st.cur) return;
      if (document.hidden) { if (st.frame) { st.frame.remove();st.frame = null; } v.innerHTML = '<div class="off">Paused while the app is in the background.</div>'; }
      else if (!st.frame) { v.innerHTML = '';play(v, st, st.cur); }
    });
  });
  window.LIVE = { open: openPanel, close: close, closeAll: closeAll, isOpen: function (box) { return open.has(box); } };
})();
