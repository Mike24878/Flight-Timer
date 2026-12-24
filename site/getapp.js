/* App and widgets screen: install button, iPhone widget (Scriptable) and Windows 11 widget steps.
 * Lazy-loaded by app.js. window.GETAPP = { open(ctx), sendUrl(flight), _ } */
(function (g) {
  'use strict';
  var NAME = 'Flight Timer', SRC = '/widget/flight-timer.scriptable.js', el = null, script = '', ctx = null;
  function mk(t, c, s) { var e = document.createElement(t); if (c) e.className = c; if (s != null) e.textContent = s; return e; }
  function platform(ua, touch) {
    if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touch > 1)) return 'ios';
    if (/Android/.test(ua)) return 'android';
    if (/Windows/.test(ua)) return /Edg\//.test(ua) ? 'edge' : 'windows';
    return 'other';
  }
  // the link that hands a flight to the widget script; null when there is nothing to send
  function sendUrl(f) {
    if (!f || !f.fn || !f.d || !isFinite(f.la) || !isFinite(f.lo) || !isFinite(f.eta)) return null;
    var q = [], add = function (k, v) { if (v !== '' && v != null) q.push(k + '=' + encodeURIComponent(v)); };
    add('fn', f.fn); add('o', f.o); add('d', f.d); add('city', f.city); add('hex', /^[0-9a-f]{6}$/i.test(f.hex) ? f.hex : '');
    add('la', (+f.la).toFixed(4)); add('lo', (+f.lo).toFixed(4)); add('eta', Math.round(f.eta)); add('base', f.base > 0 ? (+f.base).toFixed(1) : ''); add('ck', f.ck);
    return 'scriptable:///run/' + encodeURIComponent(NAME) + '?' + q.join('&');
  }
  function steps(list) { var o = mk('ol', 'gasteps'); list.forEach(function (s) { o.append(mk('li', '', s)); }); return o; }
  function say(s) { var e = el.querySelector('#gaStatus'); if (e) e.textContent = s; }
  function copy() {
    if (!script) { say('The script is still loading. Try again in a moment.'); return; }
    var done = function () { say('Copied. Now paste it into a new script in Scriptable.'); if (ctx.setUp) ctx.setUp(); };
    var hand = function () { var t = mk('textarea', 'gacode'); t.value = script; t.readOnly = true; t.setAttribute('aria-label', 'Widget script'); var old = el.querySelector('.gacode'); if (old) old.remove(); el.querySelector('#gaCopy').after(t); t.focus(); t.select(); say('Copy the selected text by hand.'); if (ctx.setUp) ctx.setUp(); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(script).then(done, hand); else hand();
  }
  function draw() {
    var p = ctx.platform || platform(navigator.userAgent, navigator.maxTouchPoints || 0), box = el.querySelector('.gabody'), at = box.contains(document.activeElement) ? document.activeElement.id : null; box.textContent = '';
    box.append(mk('h4', '', 'Install the app'));
    if (ctx.installed) box.append(mk('p', '', 'Installed. You are using the app now.'));
    else if (ctx.added) box.append(mk('p', '', 'Installed. Open Flight Timer from your apps or home screen.'));
    else if (ctx.prompt) { var b = mk('button', 'btn pri big', 'Install Flight Timer'); b.type = 'button'; b.id = 'gaInstall'; b.onclick = function () { ctx.install().then(function (ok) { say(ok ? 'Installing.' : 'Not installed. You can do it later.'); draw(); }); }; box.append(b); }
    else if (p === 'ios') box.append(steps(['Open this page in Safari.', 'Tap the Share button.', 'Choose Add to Home Screen, then Add.']));
    else if (p === 'android') box.append(steps(['Open the browser menu (three dots).', 'Choose Install app or Add to Home screen.']));
    else if (p === 'edge') box.append(steps(['Open the Edge menu (three dots).', 'Choose Apps, then Install this site as an app.']));
    else box.append(mk('p', '', 'In Chrome or Edge, use the install icon in the address bar. In Safari on a Mac, choose File, then Add to Dock.'));
    if (p !== 'edge' && p !== 'windows' && p !== 'android') {
      box.append(mk('h4', '', 'iPhone and iPad widget'));
      box.append(mk('p', '', 'Shows the countdown to landing and your next calendar event, on the Home Screen or Lock Screen. It runs in Scriptable, a free app, because Apple doesn’t let web apps make widgets.'));
      box.append(steps(['Install Scriptable from the App Store.', 'Tap Copy widget script below.', 'In Scriptable, tap +, paste, and name the script exactly: ' + NAME, 'Run it once and allow calendar access.', 'Add a Scriptable widget to your Home Screen, touch and hold it, choose Edit Widget, and pick ' + NAME + '.']));
      var c = mk('button', 'btn big', 'Copy widget script'); c.type = 'button'; c.id = 'gaCopy'; c.onclick = copy; box.append(c);
      var u = sendUrl(ctx.flight && ctx.flight());
      if (u && p === 'ios') { var a = mk('a', 'btn pri big', 'Send this flight to the widget'); a.id = 'gaSend'; a.href = u; box.append(a); }
      else box.append(mk('p', 'ganote', u ? 'Open this screen on your iPhone or iPad to send a flight to the widget.' : 'Pick or board a flight, then come back here to send it to the widget.'));
      box.append(mk('p', 'ganote', 'The countdown ticks by itself. iOS decides when the widget checks the plane again, often every 15 minutes or more. Calendar events are read on your device only.'));
    }
    if (p === 'edge' || p === 'windows') {
      box.append(mk('h4', '', 'Windows 11 widget'));
      box.append(mk('p', '', 'Shows your landing time and next event on the Widgets board.'));
      box.append(steps([p === 'edge' ? 'Install the app with the step above.' : 'Open this page in Microsoft Edge and install the app there.', 'Press Windows key + W.', 'Add widgets, then choose Flight Timer.']));
      box.append(mk('p', 'ganote', 'It updates while the app is open. If Flight Timer isn’t in the list, turn on Developer Mode in Windows Settings: Microsoft asks for it for apps that aren’t from its Store.'));
    }
    if (p === 'android') { box.append(mk('h4', '', 'Widget')); box.append(mk('p', '', 'Android doesn’t let web apps add home screen widgets. Touch and hold the installed icon for shortcuts to a flight, the ramp board and the logbook.')); }
    // a redraw replaces the control that had focus: keep it inside the dialog
    if (at !== null) ((at && box.querySelector('#' + at)) || el.querySelector('#gaH')).focus();
  }
  function open(c) {
    ctx = c || {};
    if (!el) {
      var css = mk('style'); css.textContent = '.gasteps{margin:8px 0 14px;padding-left:22px;line-height:1.5}.gasteps li{margin:4px 0}.gabody p{margin:0 0 10px}.gabody .btn{display:flex;align-items:center;justify-content:center;text-decoration:none;box-sizing:border-box;margin:8px 0}.ganote{font-size:13px;color:var(--ink2)}.gacode{width:100%;height:110px;box-sizing:border-box;font:12px ui-monospace,monospace;margin:6px 0}#gaStatus{min-height:20px;margin:10px 0;font-size:14px}#getapp .dlg{max-height:85vh;overflow:auto}'; document.head.append(css);
      el = mk('dialog'); el.id = 'getapp'; el.setAttribute('aria-labelledby', 'gaH');
      var d = mk('div', 'dlg'), h = mk('h2', '', 'App and widgets'); h.id = 'gaH'; h.tabIndex = -1; h.autofocus = true; h.style.outline = 'none';
      var st = mk('p', '', ''); st.id = 'gaStatus'; st.setAttribute('role', 'status');
      var x = mk('button', 'btn big', 'Done'); x.type = 'button'; x.id = 'gaDone'; x.onclick = function () { el.close(); };
      d.append(h, mk('div', 'gabody'), st, x); el.append(d); el.addEventListener('click', function (e) { if (e.target === el) el.close(); }); document.body.append(el);
    }
    draw(); say(''); if (!el.open) el.showModal();
    // loaded ahead of the tap: Safari only allows copying directly inside the tap
    if (!script) fetch(SRC).then(function (r) { if (!r.ok) throw 0; return r.text(); }).then(function (t) { script = t.replace(/^const BASE = .*$/m, "const BASE = '" + location.origin + "'"); }).catch(function () { say('Couldn’t load the widget script. Check your connection.'); });
  }
  g.GETAPP = { open: open, sendUrl: sendUrl, redraw: function () { if (el && el.open) draw(); }, _: { platform: platform } };
})(typeof window !== 'undefined' ? window : this);
