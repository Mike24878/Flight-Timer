/* Flight Timer — Study (flashcards).
 * window.STUDY = {
 *   mount(el, opts)   render the Study UI into el. opts: {toast(msg), onChange()}
 *   unmount()         stop timers and clear the container
 *   handleKey(e)      call from the app's keydown listener; returns true if handled
 *   _parseItems(items) pure Quizlet-print row parser: [{text,x,y}] -> [{t,d}]
 *   _parseText(str)    pure paste parser -> [{t,d}]
 *   _sanitize(raw)     pure storage validator -> decks[]
 * }
 * Storage: 'ft2.decks' = [{id,name,cards:[{t,d}],at,stats:{reps:[],match,test}}]
 *          'ft2.study' = {cur, mode}
 * No dependencies. pdf.js is loaded lazily from cdnjs only when a PDF is picked.
 * All deck text is written with textContent; innerHTML is used only for static SVG icons.
 */
(function () {
  'use strict';

  var KEY = 'ft2.decks', UIKEY = 'ft2.study';
  var MAX_DECKS = 50, MAX_CARDS = 2000, MAX_STR = 2000, MAX_NAME = 80;
  var PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
  var PDFWORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  var MODES = [['cards', 'Cards'], ['learn', 'Learn'], ['match', 'Match'], ['test', 'Test']];

  var ICON = {
    prev: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
    next: '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>',
    shuffle: '<svg viewBox="0 0 24 24"><path d="M16 4h4v4M4 20L20 4M20 16v4h-4M15 15l5 5M4 4l5 5"/></svg>',
    pdf: '<svg viewBox="0 0 24 24"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M12 17v-6M9 14l3 3 3-3"/></svg>',
    paste: '<svg viewBox="0 0 24 24"><rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4V3h6v1M9 10h6M9 14h6M9 18h3"/></svg>',
    edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>',
    trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
    check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    cards: '<svg viewBox="0 0 48 48"><rect x="6" y="12" width="28" height="22" rx="5"/><path d="M14 8h23a5 5 0 0 1 5 5v15"/></svg>'
  };

  // ---------- pure helpers ----------
  function clip(s, n) {
    s = String(s == null ? '' : s);
    return s.length > n ? s.slice(0, n) : s;
  }
  function clean(s) {
    return String(s == null ? '' : s)
      .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^\s*\d+\s*[.)]\s+/, '')          // leading "1." / "1)"
      .replace(/^[\s.,;:|\-–—•*]+/, '')
      .replace(/([^.])\.$/, '$1')                 // one trailing full stop; keeps "..."
      .replace(/[\s,;:|\-–—•*]+$/, '')
      .trim();
  }
  function uid() { return 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function shuffle(a) {
    a = a.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function range(n) { var a = []; for (var i = 0; i < n; i++) a.push(i); return a; }
  function fmtTime(ms) { return (Math.max(0, ms) / 1000).toFixed(1) + 's'; }

  function cardOf(c) {
    if (!c || typeof c !== 'object') return null;
    if (typeof c.t !== 'string' || typeof c.d !== 'string') return null;
    var t = clip(c.t.trim(), MAX_STR), d = clip(c.d.trim(), MAX_STR);
    return t && d ? { t: t, d: d } : null;
  }

  function sanitize(raw) {
    var out = [], seen = {};
    if (!Array.isArray(raw)) return out;
    for (var i = 0; i < raw.length && out.length < MAX_DECKS; i++) {
      var x = raw[i];
      if (!x || typeof x !== 'object' || !Array.isArray(x.cards)) continue;
      var cards = [];
      for (var j = 0; j < x.cards.length && cards.length < MAX_CARDS; j++) {
        var c = cardOf(x.cards[j]);
        if (c) cards.push(c);
      }
      if (!cards.length) continue;
      var id = typeof x.id === 'string' && x.id && x.id.length < 64 && !seen[x.id] ? x.id : uid();
      seen[id] = 1;
      var name = typeof x.name === 'string' && x.name.trim() ? clip(x.name.trim(), MAX_NAME) : 'Untitled deck';
      var st = x.stats && typeof x.stats === 'object' ? x.stats : {};
      var reps = cards.map(function (_, k) {
        var r = Array.isArray(st.reps) ? st.reps[k] : 0;
        return typeof r === 'number' && r >= 0 && r <= 2 ? Math.floor(r) : 0;
      });
      var match = typeof st.match === 'number' && isFinite(st.match) && st.match > 0 ? st.match : null;
      var test = typeof st.test === 'number' && isFinite(st.test) && st.test >= 0 && st.test <= 100 ? st.test : null;
      out.push({ id: id, name: name, cards: cards, at: typeof x.at === 'number' && isFinite(x.at) ? x.at : Date.now(),
        stats: { reps: reps, match: match, test: test } });
    }
    return out;
  }

  // Paste: one card per line; term and definition split by tab, " - ", or ": ".
  function parseText(str) {
    var out = [];
    String(str == null ? '' : str).split(/\r?\n/).forEach(function (line) {
      if (out.length >= MAX_CARDS) return;
      var i, n;
      if ((i = line.indexOf('\t')) >= 0) n = 1;
      else if ((i = line.indexOf(' - ')) >= 0) n = 3;
      else if ((i = line.indexOf(': ')) >= 0) n = 2;
      else return;
      var c = cardOf({ t: clean(line.slice(0, i)), d: clean(line.slice(i + n)) });
      if (c) out.push(c);
    });
    return out;
  }

  // Quizlet "Print" PDF rows. items: [{text, x, y}] with y increasing down the whole document.
  function parseItems(items) {
    if (!Array.isArray(items)) return [];
    var its = items.filter(function (it) {
      if (!it || typeof it.text !== 'string' || !isFinite(it.x) || !isFinite(it.y)) return false;
      var s = it.text.trim();
      if (!s || s === 'Q') return false;
      if (/quizlet\.com/i.test(s) || /Study online at/i.test(s)) return false;
      if (/^\d+\s*\/\s*\d+$/.test(s)) return false;           // page counter "3 / 7"
      return true;
    }).map(function (it) { return { text: it.text.trim(), x: +it.x, y: +it.y }; });
    its.sort(function (a, b) { return a.y - b.y || a.x - b.x; });

    var markers = [], want = 1;
    its.forEach(function (it) {
      var m = /^(\d+)\.?$/.exec(it.text);
      if (m && +m[1] === want) { markers.push(it); want++; }
    });

    var out = [];
    for (var k = 0; k < markers.length && out.length < MAX_CARDS; k++) {
      var top = markers[k].y - 8, bot = k + 1 < markers.length ? markers[k + 1].y - 8 : Infinity;
      var left = [], right = [];
      for (var q = 0; q < its.length; q++) {
        var it = its[q];
        if (it === markers[k] || it.y < top || it.y >= bot) continue;
        (it.x < 320 ? left : right).push(it.text);
      }
      var a = clean(left.join(' ')), b = clean(right.join(' '));
      if (!a || !b) continue;
      var c = cardOf(a.length <= b.length ? { t: a, d: b } : { t: b, d: a });
      if (c) out.push(c);
    }
    return out;
  }

  // ---------- pdf.js ----------
  var pdfLoad = null;
  function loadPdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (pdfLoad) return pdfLoad;
    pdfLoad = new Promise(function (res, rej) {
      var s = document.createElement('script');
      var to = setTimeout(function () { rej(new Error('timeout')); }, 20000);
      s.src = PDFJS; s.async = true; s.crossOrigin = 'anonymous';
      s.onload = function () {
        clearTimeout(to);
        if (!window.pdfjsLib) return rej(new Error('missing'));
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFWORKER;
        res(window.pdfjsLib);
      };
      s.onerror = function () { clearTimeout(to); rej(new Error('load')); };
      document.head.appendChild(s);
    });
    pdfLoad.catch(function () { pdfLoad = null; });
    return pdfLoad;
  }

  function readPdf(file) {
    return loadPdfJs().catch(function () {
      throw new Error("Couldn't load the PDF reader. Check your connection and try again.");
    }).then(function (lib) {
      return file.arrayBuffer().then(function (buf) {
        return lib.getDocument({ data: buf }).promise;
      }).then(function (doc) {
        var items = [], off = 0, chain = Promise.resolve();
        var pages = Math.min(doc.numPages, 300);
        for (var p = 1; p <= pages; p++) {
          (function (p) {
            chain = chain.then(function () { return doc.getPage(p); }).then(function (page) {
              var vp = page.getViewport({ scale: 1 });
              return page.getTextContent().then(function (tc) {
                tc.items.forEach(function (it) {
                  if (!it || typeof it.str !== 'string' || !it.transform) return;
                  items.push({ text: it.str, x: it.transform[4], y: off + (vp.height - it.transform[5]) });
                });
                off += vp.height;
              });
            });
          })(p);
        }
        return chain.then(function () { return items; });
      });
    }).then(parseItems);
  }

  // ---------- storage ----------
  function load() {
    try { return sanitize(JSON.parse(localStorage.getItem(KEY) || '[]')); } catch (e) { return []; }
  }
  function loadUi() {
    try {
      var u = JSON.parse(localStorage.getItem(UIKEY) || '{}');
      return u && typeof u === 'object' ? u : {};
    } catch (e) { return {}; }
  }

  // ---------- module state ----------
  var root = null, opts = {}, decks = [], ui = { cur: null, mode: 'cards' };
  var showDecks = false, pasteOpen = false, renaming = null, delArm = null, delTimer = 0;
  var busy = '', importErr = '';
  var fc = null, ln = null, mt = null, ts = null;   // per-mode session state
  var tick = 0, badTimer = 0, statusTimer = 0;

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(decks)); }
    catch (e) { notify("Couldn't save. Storage may be full."); }
    try { localStorage.setItem(UIKEY, JSON.stringify(ui)); } catch (e) {}
  }
  function changed() { save(); if (typeof opts.onChange === 'function') try { opts.onChange(); } catch (e) {} }
  function deck() {
    for (var i = 0; i < decks.length; i++) if (decks[i].id === ui.cur) return decks[i];
    return decks[0] || null;
  }
  function notify(msg) {
    if (typeof opts.toast === 'function') { try { opts.toast(msg); return; } catch (e) {} }
    var s = root && root.querySelector('.st-status');
    if (!s) return;
    s.textContent = msg; s.hidden = false;
    clearTimeout(statusTimer);
    statusTimer = setTimeout(function () { if (s) { s.textContent = ''; s.hidden = true; } }, 3500);
  }
  function resetSessions() { fc = ln = mt = ts = null; stopTick(); }
  function stopTick() { clearInterval(tick); tick = 0; clearTimeout(badTimer); badTimer = 0; }

  // ---------- DOM helpers ----------
  function h(tag, a, kids) {
    var e = document.createElement(tag);
    if (a) for (var k in a) {
      var v = a[k];
      if (v == null || v === false) continue;
      if (k === 'cls') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k === 'icon') e.innerHTML = ICON[v];        // static SVG only
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    }
    (kids || []).forEach(function (c) {
      if (c == null || c === false) return;
      e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return e;
  }
  function btn(label, cls, onclick, a) {
    a = a || {};
    a.type = 'button'; a.cls = cls; a.onclick = onclick;
    var b = h('button', a);
    if (a.icn) { b.innerHTML = ICON[a.icn]; b.removeAttribute('icn'); }
    if (label) b.appendChild(document.createTextNode(label));
    return b;
  }

  // Rebuild the UI, keeping focus on the element with the same data-k if it still exists.
  function render() {
    if (!root) return;
    var ae = document.activeElement, fk = ae && root.contains(ae) ? ae.getAttribute('data-k') : null;
    stopTickIfIdle();
    root.textContent = '';
    var wrap = h('div', { cls: 'st' });
    if (!decks.length) wrap.appendChild(emptyView());
    else {
      wrap.appendChild(headView());
      if (showDecks) wrap.appendChild(decksView());
      wrap.appendChild(modeSeg());
      var body = h('div', { cls: 'st-body', id: 'stBody' });
      wrap.appendChild(body);
      var m = ui.mode;
      if (m === 'learn') learnView(body);
      else if (m === 'match') matchView(body);
      else if (m === 'test') testView(body);
      else cardsView(body);
    }
    wrap.appendChild(h('p', { cls: 'st-status', role: 'status', 'aria-live': 'polite', hidden: true }));
    root.appendChild(wrap);
    if (fk) {
      var f = root.querySelector('[data-k="' + fk + '"]');
      if (f && !f.disabled) f.focus({ preventScroll: true });
    }
  }
  function stopTickIfIdle() { if (ui.mode !== 'match' || !mt || mt.end || !mt.start) { clearInterval(tick); tick = 0; } }

  // ---------- import ----------
  var fileInput = null;
  function pickPdf() {
    if (!fileInput) {
      fileInput = h('input', { type: 'file', accept: '.pdf,application/pdf', hidden: true, 'aria-hidden': 'true', tabindex: '-1' });
      fileInput.addEventListener('change', function () {
        var f = fileInput.files && fileInput.files[0];
        fileInput.value = '';
        if (f) importFile(f);
      });
    }
    if (!fileInput.isConnected) document.body.appendChild(fileInput);
    fileInput.click();
  }
  function deckNameFromFile(n) {
    var s = String(n || '').replace(/\.(pdf|txt|csv|tsv)$/i, '').replace(/[_]+/g, ' ')
      .replace(/\s*[|\-–]\s*Quizlet\s*$/i, '').replace(/^Quizlet\s*[|\-–:]\s*/i, '').replace(/\s+/g, ' ').trim();
    return clip(s || 'Imported deck', MAX_NAME);
  }
  function importFile(f) {
    var isPdf = /\.pdf$/i.test(f.name || '') || f.type === 'application/pdf';
    var isText = /\.(txt|csv|tsv)$/i.test(f.name || '') || /^text\//.test(f.type || '');
    if (!isPdf && !isText) { setErr('Pick a PDF from Quizlet’s Print option.'); return; }
    if (f.size > 25 * 1024 * 1024) { setErr('That file is too large. The limit is 25 MB.'); return; }
    importErr = ''; busy = isPdf ? 'Reading PDF…' : 'Reading file…'; render();
    var p = isPdf ? readPdf(f) : f.text().then(parseText);
    p.then(function (cards) {
      busy = '';
      if (!cards.length) {
        setErr(isPdf ? "Couldn't read cards from this PDF. Try pasting the text instead."
          : "Couldn't find cards in this file. Put one card per line, term and definition separated by a tab.");
        return;
      }
      addDeck(deckNameFromFile(f.name), cards);
    }).catch(function (e) {
      busy = '';
      setErr(e && /PDF reader/.test(e.message) ? e.message : "Couldn't read cards from this PDF. Try pasting the text instead.");
    });
  }
  function setErr(m) { busy = ''; importErr = m; render(); }
  function addDeck(name, cards) {
    if (decks.length >= MAX_DECKS) { setErr('You have ' + MAX_DECKS + ' decks. Delete one to add another.'); return; }
    var trunc = cards.length > MAX_CARDS;
    cards = cards.slice(0, MAX_CARDS);
    var d = { id: uid(), name: clip(name || 'Untitled deck', MAX_NAME), cards: cards, at: Date.now(),
      stats: { reps: cards.map(function () { return 0; }), match: null, test: null } };
    decks.unshift(d);
    ui.cur = d.id; ui.mode = 'cards';
    pasteOpen = false; showDecks = false; importErr = ''; busy = '';
    resetSessions(); changed(); render();
    notify('Added “' + d.name + '” with ' + cards.length + (cards.length === 1 ? ' card' : ' cards') + (trunc ? ' (first ' + MAX_CARDS + ')' : ''));
    var t = root && root.querySelector('.st-flip'); if (t) t.focus({ preventScroll: true });
  }
  function bindDrop(zone) {
    zone.addEventListener('dragover', function (e) {
      if (!e.dataTransfer || [].indexOf.call(e.dataTransfer.types || [], 'Files') < 0) return;
      e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; zone.classList.add('st-drag');
    });
    zone.addEventListener('dragleave', function (e) { if (!zone.contains(e.relatedTarget)) zone.classList.remove('st-drag'); });
    zone.addEventListener('drop', function (e) {
      e.preventDefault(); zone.classList.remove('st-drag');
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) importFile(f);
    });
  }

  function importBlock(first) {
    var z = h('div', { cls: 'st-imp' + (first ? ' st-first' : '') });
    if (!first) bindDrop(z);           // the empty-state card is the drop target in the first-run view
    z.appendChild(h('div', { cls: 'st-improw' }, [
      btn('Import PDF', 'btn' + (first ? ' pri' : ''), pickPdf, { icn: 'pdf', 'data-k': 'imp-pdf', disabled: busy ? true : null }),
      btn('Paste text', 'btn', function () { pasteOpen = !pasteOpen; importErr = ''; render(); focusK(pasteOpen ? 'paste-ta' : 'imp-paste'); },
        { icn: 'paste', 'data-k': 'imp-paste', 'aria-expanded': String(pasteOpen) })
    ]));
    var msg = h('p', { cls: 'st-note' + (importErr ? ' st-err' : ''), 'aria-live': 'polite' });
    msg.textContent = busy || importErr || 'Or drop a Quizlet PDF here. In Quizlet, open the set and choose Print, then save as PDF.';
    if (busy) msg.className = 'st-note st-busy';
    z.appendChild(msg);
    if (pasteOpen) z.appendChild(pasteForm());
    return z;
  }
  function focusK(k) { var e = root && root.querySelector('[data-k="' + k + '"]'); if (e) e.focus(); }

  function pasteForm() {
    var name = h('input', { type: 'text', cls: 'st-in', 'data-k': 'paste-name', maxlength: String(MAX_NAME),
      placeholder: 'Deck name', 'aria-label': 'Deck name', autocomplete: 'off' });
    var ta = h('textarea', { cls: 'st-ta', 'data-k': 'paste-ta', rows: '7', spellcheck: 'false',
      'aria-label': 'Cards, one per line', placeholder: 'Mitochondria - powerhouse of the cell\nOsmosis: diffusion of water across a membrane' });
    var count = h('span', { cls: 'st-count', 'aria-live': 'polite', text: '0 cards found' });
    var saveB = btn('Save deck', 'btn pri', function () {
      var cards = parseText(ta.value);
      if (!cards.length) return;
      addDeck(name.value.trim() || 'Deck ' + (decks.length + 1), cards);
    }, { 'data-k': 'paste-save', disabled: true });
    ta.addEventListener('input', function () {
      var n = parseText(ta.value).length;
      count.textContent = n + (n === 1 ? ' card found' : ' cards found');
      saveB.disabled = !n;
    });
    var f = h('div', { cls: 'st-paste' }, [
      name, ta,
      h('p', { cls: 'st-note', text: 'One card per line. Separate term and definition with a tab, “ - ” or “: ”.' }),
      h('div', { cls: 'st-pfoot' }, [count, btn('Cancel', 'btn plain', function () { pasteOpen = false; render(); focusK('imp-paste'); }), saveB])
    ]);
    return f;
  }

  // ---------- views: shell ----------
  function emptyView() {
    var c = h('div', { cls: 'st-empty' });
    bindDrop(c);
    var ic = h('div', { cls: 'st-eic', 'aria-hidden': 'true', icon: 'cards' });
    c.appendChild(ic);
    c.appendChild(h('h3', { text: 'Study with flashcards' }));
    c.appendChild(h('p', { text: 'Bring a Quizlet set or your own notes, then flip, learn, match and test while you fly. Decks stay on this device.' }));
    c.appendChild(importBlock(true));
    return c;
  }

  function headView() {
    var d = deck(), n = d.cards.length;
    var m = d.stats.reps.filter(function (r) { return r >= 2; }).length;
    return h('div', { cls: 'st-head' }, [
      h('div', { cls: 'st-ht' }, [
        h('h3', { text: d.name, title: d.name }),
        h('div', { cls: 'st-sub', text: n + (n === 1 ? ' card' : ' cards') + ' · ' + Math.round(100 * m / n) + '% mastered' })
      ]),
      btn(showDecks ? 'Done' : 'Decks', 'btn', function () {
        showDecks = !showDecks; renaming = null; delArm = null; importErr = ''; if (!showDecks) pasteOpen = false;
        render(); focusK('decks');
      }, { 'data-k': 'decks', 'aria-expanded': String(showDecks), 'aria-controls': 'stDecks' })
    ]);
  }

  function decksView() {
    var box = h('div', { cls: 'st-decks', id: 'stDecks' });
    var list = h('ul', { cls: 'st-list', 'aria-label': 'Your decks' });
    decks.forEach(function (d) {
      var cur = d === deck();
      var li = h('li', { cls: 'st-row' + (cur ? ' st-cur' : '') });
      if (renaming === d.id) {
        var inp = h('input', { type: 'text', cls: 'st-in', value: d.name, maxlength: String(MAX_NAME),
          'aria-label': 'Deck name', 'data-k': 'ren-' + d.id });
        var done = false;
        var commit = function (keep) {
          if (done) return; done = true;
          var v = inp.value.trim();
          if (keep && v && v !== d.name) { d.name = clip(v, MAX_NAME); changed(); }
          renaming = null; render(); focusK('ren-b-' + d.id);
        };
        inp.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') { e.preventDefault(); commit(true); }
          else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); commit(false); }
        });
        inp.addEventListener('blur', function () { commit(true); });
        li.appendChild(inp);
        setTimeout(function () { inp.focus(); inp.select(); }, 0);
      } else {
        var pick = btn('', 'st-pick', function () {
          ui.cur = d.id; resetSessions(); showDecks = false; save(); render(); focusK('decks');
        }, { 'aria-current': cur ? 'true' : null, 'data-k': 'pick-' + d.id });
        pick.appendChild(h('b', { text: d.name }));
        pick.appendChild(h('span', { text: d.cards.length + (d.cards.length === 1 ? ' card' : ' cards') }));
        li.appendChild(h('span', { cls: 'st-tick', 'aria-hidden': 'true', icon: cur ? 'check' : null }));
        li.appendChild(pick);
        li.appendChild(btn('', 'st-ib', function () { renaming = d.id; delArm = null; render(); },
          { icn: 'edit', 'aria-label': 'Rename ' + d.name, 'data-k': 'ren-b-' + d.id }));
        var armed = delArm === d.id;
        li.appendChild(btn(armed ? 'Delete' : '', 'st-ib' + (armed ? ' st-arm' : ''), function () {
          if (delArm !== d.id) {
            delArm = d.id; clearTimeout(delTimer);
            delTimer = setTimeout(function () { delArm = null; render(); }, 3000);
            render(); focusK('del-' + d.id); return;
          }
          clearTimeout(delTimer); delArm = null;
          var i = decks.indexOf(d);
          decks.splice(i, 1);
          if (ui.cur === d.id) { ui.cur = decks[0] ? decks[0].id : null; resetSessions(); }
          changed(); notify('Deleted “' + d.name + '”');
          if (!decks.length) showDecks = false;
          render();
          var nx = decks[Math.min(i, decks.length - 1)];
          focusK(nx ? 'pick-' + nx.id : 'imp-pdf');
        }, { icn: armed ? null : 'trash', 'aria-label': armed ? 'Confirm delete ' + d.name : 'Delete ' + d.name, 'data-k': 'del-' + d.id }));
      }
      list.appendChild(li);
    });
    box.appendChild(list);
    box.appendChild(importBlock(false));
    return box;
  }

  function modeSeg() {
    var s = h('div', { cls: 'seg st-seg', role: 'group', 'aria-label': 'Study mode' });
    MODES.forEach(function (m) {
      s.appendChild(btn(m[1], '', function () {
        if (ui.mode === m[0]) return;
        ui.mode = m[0]; stopTick(); if (m[0] === 'match') mt = null; save(); render();
      }, { 'aria-pressed': String(ui.mode === m[0]), 'data-k': 'mode-' + m[0] }));
    });
    return s;
  }

  // ---------- Flashcards ----------
  function fcState() {
    var d = deck();
    if (!fc || fc.id !== d.id || fc.order.length !== d.cards.length) fc = { id: d.id, order: range(d.cards.length), i: 0, flip: false, shuf: false };
    return fc;
  }
  function cardsView(body) {
    var d = deck(), s = fcState(), c = d.cards[s.order[s.i]], n = d.cards.length;
    var front = h('span', { cls: 'st-face st-front', 'aria-hidden': String(s.flip) }, [
      h('small', { text: 'Term' }), h('span', { cls: 'st-txt' + (c.t.length > 90 ? ' st-long' : ''), text: c.t })]);
    var back = h('span', { cls: 'st-face st-back', 'aria-hidden': String(!s.flip) }, [
      h('small', { text: 'Definition' }), h('span', { cls: 'st-txt' + (c.d.length > 90 ? ' st-long' : ''), text: c.d })]);
    var card = btn('', 'st-flip' + (s.flip ? ' on' : ''), flip, { 'data-k': 'flip', 'aria-label': null });
    card.appendChild(h('span', { cls: 'st-in3' }, [front, back]));
    card.appendChild(h('span', { cls: 'st-sr', text: s.flip ? ', showing definition. Activate to show term.' : ', activate to show definition.' }));
    body.appendChild(card);

    var bar = h('div', { cls: 'st-bar', 'aria-hidden': 'true' }, [h('i', { style: 'width:' + (100 * (s.i + 1) / n) + '%' })]);
    body.appendChild(h('div', { cls: 'st-nav' }, [
      btn('', 'btn st-sq', function () { go(-1); }, { icn: 'prev', 'aria-label': 'Previous card', disabled: s.i === 0 ? true : null, 'data-k': 'prev' }),
      h('div', { cls: 'st-pos' }, [h('span', { cls: 'num', 'aria-live': 'polite', text: 'Card ' + (s.i + 1) + ' of ' + n }), bar]),
      btn('', 'btn st-sq', function () { go(1); }, { icn: 'next', 'aria-label': 'Next card', disabled: s.i >= n - 1 ? true : null, 'data-k': 'next' })
    ]));
    body.appendChild(h('div', { cls: 'st-tools' }, [
      btn('Shuffle', 'btn st-sm', function () {
        s.shuf = !s.shuf; s.order = s.shuf ? shuffle(range(n)) : range(n); s.i = 0; s.flip = false; render();
        notify(s.shuf ? 'Shuffled' : 'Back in order');
      }, { icn: 'shuffle', 'aria-pressed': String(s.shuf), 'data-k': 'shuf', disabled: n < 2 ? true : null }),
      h('span', { cls: 'st-hint st-kb', text: 'Space flips, arrows move' })
    ]));
  }
  function flip() {
    if (!fc) return;
    fc.flip = !fc.flip;
    var el = root && root.querySelector('.st-flip');
    if (!el) return render();
    el.classList.toggle('on', fc.flip);
    el.querySelector('.st-front').setAttribute('aria-hidden', String(fc.flip));
    el.querySelector('.st-back').setAttribute('aria-hidden', String(!fc.flip));
    el.querySelector('.st-sr').textContent = fc.flip ? ', showing definition. Activate to show term.' : ', activate to show definition.';
  }
  function go(dir) {
    var s = fcState(), j = s.i + dir;
    if (j < 0 || j >= s.order.length) return false;
    s.i = j; s.flip = false; render(); return true;
  }

  // ---------- multiple choice helpers ----------
  function choices(d, ci) {
    var right = d.cards[ci].d, seen = {}, pool = [];
    seen[right] = 1;
    shuffle(range(d.cards.length)).forEach(function (k) {
      if (k === ci || seen[d.cards[k].d] || pool.length >= 3) return;
      seen[d.cards[k].d] = 1; pool.push(k);
    });
    return shuffle(pool.concat([ci]));
  }
  function optionList(d, q, onPick, label) {
    var ul = h('div', { cls: 'st-opts', role: 'group', 'aria-label': label });
    q.opts.forEach(function (k, i) {
      var cls = 'st-opt';
      if (q.picked != null) {
        if (k === q.c) cls += ' st-ok';
        else if (k === q.picked) cls += ' st-bad';
        else cls += ' st-dim';
      }
      var b = btn('', cls, function () { onPick(k); }, { 'data-k': 'opt-' + i, disabled: q.picked != null ? true : null });
      b.appendChild(h('span', { cls: 'st-key', 'aria-hidden': 'true', text: String(i + 1) }));
      b.appendChild(h('span', { cls: 'st-ot', text: d.cards[k].d }));
      if (q.picked != null && (k === q.c || k === q.picked))
        b.appendChild(h('span', { cls: 'st-sr', text: k === q.c ? ' (correct answer)' : ' (your answer)' }));
      ul.appendChild(b);
    });
    return ul;
  }
  function prompt(text, label) {
    return h('div', { cls: 'st-q' }, [h('small', { text: label }), h('span', { cls: 'st-txt' + (text.length > 90 ? ' st-long' : ''), text: text })]);
  }

  // ---------- Learn ----------
  function learnNext(d) {
    var pool = [];
    d.stats.reps.forEach(function (r, i) { if (r < 2) pool.push(i); });
    if (!pool.length) return null;
    var last = ln && ln.c;
    if (pool.length > 1 && last != null) pool = pool.filter(function (i) { return i !== last; });
    // work through a small batch at a time, like Quizlet rounds
    var batch = pool.slice(0, 7);
    var c = batch[Math.floor(Math.random() * batch.length)];
    return { id: d.id, c: c, opts: choices(d, c), picked: null };
  }
  function learnView(body) {
    var d = deck(), n = d.cards.length;
    if (!ln || ln.id !== d.id || ln.c >= n) ln = learnNext(d);
    var m = d.stats.reps.filter(function (r) { return r >= 2; }).length, pct = Math.round(100 * m / n);
    body.appendChild(h('div', { cls: 'st-prog' }, [
      h('div', { cls: 'st-pl' }, [h('span', { text: 'Mastered' }), h('b', { cls: 'num', 'aria-live': 'polite', text: m + ' of ' + n + ' · ' + pct + '%' })]),
      h('div', { cls: 'st-bar st-g', 'aria-hidden': 'true' }, [h('i', { style: 'width:' + pct + '%' })])
    ]));
    if (!ln) {
      body.appendChild(h('div', { cls: 'st-done' }, [
        h('h3', { text: 'You know every card' }),
        h('p', { text: (n === 1 ? 'Your card is' : 'All ' + n + ' cards are') + ' mastered. Test yourself, or start learning again.' }),
        btn('Take a test', 'btn pri big', function () { ui.mode = 'test'; ts = null; save(); render(); focusK('opt-0'); }, { 'data-k': 'ln-test' }),
        btn('Start over', 'btn big', function () {
          d.stats.reps = d.cards.map(function () { return 0; }); ln = null; changed(); render(); focusK('opt-0');
        }, { 'data-k': 'ln-reset' })
      ]));
      return;
    }
    var q = ln, c = d.cards[q.c], reps = d.stats.reps[q.c];
    body.appendChild(prompt(c.t, reps === 1 ? 'Term · one more to master' : 'Term'));
    if (q.opts.length < 2) body.appendChild(h('p', { cls: 'st-note', text: 'Add more cards to get more answer choices.' }));
    body.appendChild(optionList(d, q, learnPick, 'Choose the definition'));
    var fb = h('div', { cls: 'st-fb', 'aria-live': 'assertive' });
    if (q.picked != null) {
      var ok = q.picked === q.c;
      fb.className = 'st-fb ' + (ok ? 'st-fok' : 'st-fbad');
      fb.appendChild(h('b', { text: ok ? (d.stats.reps[q.c] >= 2 ? 'Correct. Mastered.' : 'Correct') : 'Not quite' }));
      if (!ok) fb.appendChild(h('span', { text: 'The answer is highlighted in green.' }));
      body.appendChild(fb);
      body.appendChild(btn('Continue', 'btn pri big', learnContinue, { 'data-k': 'ln-cont' }));
    } else body.appendChild(fb);
  }
  function learnPick(k) {
    var d = deck(); if (!ln || ln.picked != null) return;
    ln.picked = k;
    var r = d.stats.reps[ln.c];
    d.stats.reps[ln.c] = k === ln.c ? Math.min(2, r + 1) : Math.max(0, r - 1);
    changed(); render(); focusK('ln-cont');
  }
  function learnContinue() {
    var d = deck(); if (!ln || ln.picked == null) return;
    ln = learnNext(d);
    render(); focusK(ln ? 'opt-0' : 'ln-test');
  }

  // ---------- Match ----------
  function newMatch(d) {
    var seenT = {}, seenD = {}, picks = [];
    shuffle(range(d.cards.length)).forEach(function (k) {
      var c = d.cards[k];
      if (picks.length >= 6 || seenT[c.t] || seenD[c.d]) return;
      seenT[c.t] = seenD[c.d] = 1; picks.push(k);
    });
    var tiles = [];
    picks.forEach(function (k) { tiles.push({ c: k, side: 't' }, { c: k, side: 'd' }); });
    return { id: d.id, tiles: shuffle(tiles), sel: null, done: {}, left: picks.length, bad: null, start: 0, end: 0, best: false };
  }
  function matchView(body) {
    var d = deck();
    if (!mt || mt.id !== d.id) mt = newMatch(d);
    var best = d.stats.match;
    var timeTxt = mt.end ? fmtTime(mt.end - mt.start) : mt.start ? fmtTime(Date.now() - mt.start) : '0.0s';
    body.appendChild(h('div', { cls: 'st-mhead' }, [
      h('span', { cls: 'st-time num', text: timeTxt }),
      h('span', { cls: 'st-sub', text: best ? 'Best ' + fmtTime(best) : 'Match each term to its definition' })
    ]));
    if (mt.end) {
      body.appendChild(h('div', { cls: 'st-done', 'aria-live': 'polite' }, [
        h('h3', { text: mt.best ? 'New best time' : 'All matched' }),
        h('p', { cls: 'num', text: 'You matched ' + mt.tiles.length / 2 + (mt.tiles.length === 2 ? ' pair' : ' pairs') + ' in ' + fmtTime(mt.end - mt.start) + '.' + (mt.best ? ' Previous best ' + fmtTime(mt.prev) + '.' : best && best !== mt.end - mt.start ? ' Your best is ' + fmtTime(best) + '.' : '') }),
        btn('Play again', 'btn pri big', function () { mt = newMatch(deck()); render(); focusK('tile-0'); }, { 'data-k': 'mt-again' })
      ]));
      return;
    }
    var grid = h('div', { cls: 'st-grid', role: 'group', 'aria-label': 'Match tiles' });
    mt.tiles.forEach(function (t, i) {
      var c = d.cards[t.c], txt = t.side === 't' ? c.t : c.d;
      var cls = 'st-tile' + (t.side === 'd' ? ' st-def' : '');
      if (mt.done[t.c]) cls += ' st-ok st-gone';
      else if (mt.bad && mt.bad.indexOf(i) >= 0) cls += ' st-bad';
      else if (mt.sel === i) cls += ' st-sel';
      var b = btn('', cls, function () { tileTap(i); }, {
        'data-k': 'tile-' + i, 'aria-pressed': mt.done[t.c] ? null : String(mt.sel === i), disabled: mt.done[t.c] ? true : null,
        'aria-label': (t.side === 't' ? 'Term: ' : 'Definition: ') + txt + (mt.done[t.c] ? ', matched' : '') });
      b.appendChild(h('span', { text: txt.length > 140 ? txt.slice(0, 137) + '…' : txt }));
      grid.appendChild(b);
    });
    body.appendChild(grid);
    body.appendChild(h('p', { cls: 'st-sr', 'aria-live': 'polite', text: mt.msg || '' }));
    body.appendChild(h('div', { cls: 'st-tools' }, [
      btn('New round', 'btn st-sm', function () { stopTick(); mt = newMatch(deck()); render(); focusK('tile-0'); }, { 'data-k': 'mt-new' }),
      h('span', { cls: 'st-hint num', text: mt.left + ' left' })
    ]));
    if (mt.start && !tick) startTick();
  }
  function startTick() {
    clearInterval(tick);
    tick = setInterval(function () {
      var el = root && root.querySelector('.st-time');
      if (!mt || mt.end || !el) { clearInterval(tick); tick = 0; return; }
      el.textContent = fmtTime(Date.now() - mt.start);
    }, 100);
  }
  function tileTap(i) {
    if (!mt || mt.end) return;
    if (mt.bad) { clearTimeout(badTimer); mt.bad = null; }
    if (!mt.start) mt.start = Date.now();
    var t = mt.tiles[i];
    if (mt.done[t.c]) return;
    mt.msg = '';
    if (mt.sel == null || mt.sel === i) { mt.sel = mt.sel === i ? null : i; render(); return; }
    var o = mt.tiles[mt.sel];
    if (o.c === t.c && o.side !== t.side) {
      mt.done[t.c] = 1; mt.left--; mt.sel = null; mt.msg = 'Matched. ' + mt.left + ' left.';
      if (!mt.left) {
        mt.end = Date.now(); stopTick();
        var d = deck(), ms = mt.end - mt.start;
        mt.best = d.stats.match != null && ms < d.stats.match;
        if (d.stats.match == null || ms < d.stats.match) { mt.prev = d.stats.match; d.stats.match = ms; changed(); }
        render(); focusK('mt-again'); return;
      }
      render();
      var nx = root.querySelector('.st-tile:not(:disabled)'); if (nx) nx.focus({ preventScroll: true });
      return;
    }
    mt.bad = [mt.sel, i]; mt.sel = null; mt.msg = 'Not a match.';
    render();
    badTimer = setTimeout(function () { if (mt) { mt.bad = null; render(); } }, 650);
  }

  // ---------- Test ----------
  function newTest(d) { return { id: d.id, order: shuffle(range(d.cards.length)), i: 0, ans: [], q: null }; }
  function testView(body) {
    var d = deck(), n = d.cards.length;
    if (!ts || ts.id !== d.id || ts.order.length !== n) ts = newTest(d);
    if (ts.i >= n) return testSummary(body, d);
    if (!ts.q || ts.q.c !== ts.order[ts.i]) ts.q = { c: ts.order[ts.i], opts: choices(d, ts.order[ts.i]), picked: null };
    body.appendChild(h('div', { cls: 'st-prog' }, [
      h('div', { cls: 'st-pl' }, [h('span', { text: 'Test' }), h('b', { cls: 'num', 'aria-live': 'polite', text: 'Question ' + (ts.i + 1) + ' of ' + n })]),
      h('div', { cls: 'st-bar', 'aria-hidden': 'true' }, [h('i', { style: 'width:' + (100 * ts.i / n) + '%' })])
    ]));
    body.appendChild(prompt(d.cards[ts.q.c].t, 'Term'));
    body.appendChild(optionList(d, ts.q, testPick, 'Choose the definition'));
    body.appendChild(h('p', { cls: 'st-note', text: 'Answers are scored at the end.' }));
  }
  function testPick(k) {
    if (!ts || !ts.q) return;
    ts.ans.push({ c: ts.q.c, k: k });
    ts.i++; ts.q = null;
    var d = deck();
    if (ts.i >= ts.order.length) {
      var right = ts.ans.filter(function (a) { return a.c === a.k; }).length, pct = Math.round(100 * right / ts.order.length);
      ts.prevBest = d.stats.test;
      if (d.stats.test == null || pct > d.stats.test) { d.stats.test = pct; changed(); }
      render(); focusK('ts-again'); return;
    }
    render(); focusK('opt-0');
  }
  function testSummary(body, d) {
    var n = ts.order.length, right = ts.ans.filter(function (a) { return a.c === a.k; }).length, pct = Math.round(100 * right / n);
    var tone = pct >= 80 ? 'st-good' : pct >= 50 ? 'st-mid' : 'st-low';
    var best = ts.prevBest;
    body.appendChild(h('div', { cls: 'st-score ' + tone, 'aria-live': 'polite' }, [
      h('div', { cls: 'st-pct num', text: pct + '%' }),
      h('div', { cls: 'st-sc' }, [
        h('b', { cls: 'num', text: right + ' of ' + n + ' correct' }),
        h('span', { text: best == null ? 'First test on this deck' : pct > best ? 'New best (was ' + best + '%)' : 'Best ' + best + '%' })
      ])
    ]));
    body.appendChild(btn('Retake test', 'btn pri big', function () { ts = newTest(deck()); render(); focusK('opt-0'); }, { 'data-k': 'ts-again' }));
    var miss = ts.ans.filter(function (a) { return a.c !== a.k; });
    if (miss.length) {
      body.appendChild(h('h4', { cls: 'st-h4', text: 'Review ' + miss.length + (miss.length === 1 ? ' missed card' : ' missed cards') }));
      var ul = h('ul', { cls: 'st-miss' });
      miss.slice(0, 200).forEach(function (a) {
        ul.appendChild(h('li', {}, [
          h('b', { text: d.cards[a.c].t }),
          h('span', { cls: 'st-r' }, [h('em', { text: 'Answer' }), d.cards[a.c].d]),
          h('span', { cls: 'st-w' }, [h('em', { text: 'You chose' }), d.cards[a.k].d])
        ]));
      });
      body.appendChild(ul);
    } else body.appendChild(h('p', { cls: 'st-note st-center', text: 'Perfect score.' }));
  }

  // ---------- keys ----------
  function handleKey(e) {
    if (!root || !root.isConnected || !e || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return false;
    if (!root.getClientRects().length) return false;                    // section hidden
    var t = e.target, tag = t && t.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) return false;
    var d = deck(); if (!d) return false;
    var onCtl = tag === 'BUTTON' || tag === 'A';
    var k = e.key, done = false;
    if (ui.mode === 'cards') {
      if ((k === ' ' || k === 'Spacebar') && !onCtl) { flip(); done = true; }
      else if (k === 'ArrowLeft') { go(-1); done = true; }
      else if (k === 'ArrowRight') { go(1); done = true; }
    } else if (ui.mode === 'learn' && ln) {
      if (ln.picked == null && /^[1-4]$/.test(k) && ln.opts[+k - 1] != null) { learnPick(ln.opts[+k - 1]); done = true; }
      else if (ln.picked != null && (k === 'ArrowRight' || (k === 'Enter' && !onCtl))) { learnContinue(); done = true; }
    } else if (ui.mode === 'test' && ts && ts.q) {
      if (/^[1-4]$/.test(k) && ts.q.opts[+k - 1] != null) { testPick(ts.q.opts[+k - 1]); done = true; }
    }
    if (done) e.preventDefault();
    return done;
  }

  // ---------- CSS ----------
  var CSS = [
    '.st{display:flex;flex-direction:column;gap:12px;color:var(--ink);font-family:var(--font)}',
    '.st-sr{position:absolute!important;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);clip-path:inset(50%);white-space:nowrap;border:0}',
    '.st svg{fill:none;stroke:currentColor;stroke-width:2.1;stroke-linecap:round;stroke-linejoin:round}',
    '.st .btn svg{width:18px;height:18px;flex:none}',
    '.st-sub{font-size:13px;color:var(--ink2)}',
    '.st-note{margin:0;font-size:13px;line-height:1.4;color:var(--ink2)}',
    '.st-note.st-err{color:var(--red);font-weight:500}',
    '.st-busy::before{content:"";display:inline-block;width:12px;height:12px;margin-right:8px;vertical-align:-1px;border-radius:50%;border:2px solid var(--fill);border-top-color:var(--blue);animation:st-spin .8s linear infinite}',
    '@keyframes st-spin{to{transform:rotate(360deg)}}',
    '.st-center{text-align:center}',
    '.st-status{margin:0;font-size:13px;color:var(--ink2);text-align:center}',
    /* head */
    '.st-head{display:flex;align-items:center;gap:12px}',
    '.st-ht{flex:1;min-width:0}',
    '.st-ht h3{margin:0;font-size:20px;font-weight:700;letter-spacing:-.02em;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.st-head .btn{min-height:36px;padding:0 14px;border-radius:18px;font-size:15px}',
    /* deck list */
    '.st-decks{display:flex;flex-direction:column;gap:12px}',
    '.st-list{list-style:none;margin:0;padding:0;background:var(--s1);border-radius:18px;overflow:hidden}',
    '.st-row{display:flex;align-items:center;gap:2px;min-height:56px;padding:4px 6px 4px 10px;position:relative}',
    '.st-row+.st-row::before{content:"";position:absolute;top:0;left:40px;right:0;height:.5px;background:var(--sep)}',
    '.st-tick{width:24px;flex:none;color:var(--blue);display:grid;place-items:center}',
    '.st-tick svg{width:18px;height:18px;stroke-width:2.6}',
    '.st-pick{flex:1;min-width:0;display:flex;flex-direction:column;align-items:flex-start;gap:1px;border:0;background:none;padding:8px 6px;text-align:left;border-radius:10px}',
    '.st-pick b{font-size:15px;font-weight:600;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.st-pick span{font-size:13px;color:var(--ink2)}',
    '.st-ib{flex:none;min-width:40px;height:40px;border:0;border-radius:10px;background:none;color:var(--ink2);display:grid;place-items:center;font-size:14px;font-weight:600;padding:0 10px}',
    '.st-ib svg{width:18px;height:18px}',
    '@media (hover:hover){.st-ib:hover{background:var(--fill2);color:var(--ink)}}',
    '.st-ib.st-arm{background:var(--red);color:#fff}',
    '.st-row .st-in{margin:6px 4px 6px 30px}',
    '.st-in{flex:1;width:100%;height:42px;border:0;border-radius:11px;background:var(--fill);padding:0 12px;font-size:16px;color:var(--ink);font-family:inherit}',
    '.st-ta{width:100%;min-height:150px;resize:vertical;border:0;border-radius:12px;background:var(--fill);padding:10px 12px;font:15px/1.45 var(--font);color:var(--ink)}',
    '.st-in::placeholder,.st-ta::placeholder{color:var(--ink3)}',
    '.st-in:focus-visible{outline:2.5px solid var(--blue);outline-offset:0;border-radius:11px}',
    '.st-ta:focus-visible{outline:2.5px solid var(--blue);outline-offset:0;border-radius:12px}',
    '@media (hover:none){.st-kb{display:none}}',
    /* import */
    '.st-imp{display:flex;flex-direction:column;gap:10px;padding:14px;border-radius:18px;background:var(--s1);border:1.5px dashed transparent;transition:border-color .2s,background .2s}',
    '.st-imp.st-first{background:none;padding:0}',
    '.st-imp.st-drag{border-color:var(--blue);background:color-mix(in srgb,var(--blue) 10%,var(--s1))}',
    '.st-improw{display:grid;grid-template-columns:1fr 1fr;gap:8px}',
    '.st-improw .btn{padding:0 10px}',
    '.st-paste{display:flex;flex-direction:column;gap:8px;margin-top:2px;text-align:left}',
    '.st-pfoot{display:flex;align-items:center;gap:6px}',
    '.st-count{flex:1;font-size:13px;color:var(--ink2)}',
    /* empty */
    '.st-empty{background:var(--s1);border-radius:18px;padding:24px 18px 18px;text-align:center;display:flex;flex-direction:column;gap:6px}',
    '.st-empty.st-drag{outline:2px dashed var(--blue)}',
    '.st-eic{width:56px;height:56px;margin:0 auto 6px;border-radius:15px;display:grid;place-items:center;color:var(--blue);background:color-mix(in srgb,var(--blue) 14%,transparent)}',
    '.st-eic svg{width:32px;height:32px;stroke-width:2.6}',
    '.st-empty h3{margin:0;font-size:20px;font-weight:700;letter-spacing:-.02em}',
    '.st-empty>p{margin:0 0 10px;font-size:15px;line-height:1.4;color:var(--ink2)}',
    '.st-empty .st-imp{border-color:transparent}',
    '.st-empty .st-imp.st-drag{border-color:var(--blue);padding:10px}',
    /* segmented */
    '.st-seg{margin-top:2px}',
    '.st-body{display:flex;flex-direction:column;gap:12px}',
    /* flashcard */
    '.st-flip{display:block;width:100%;height:240px;padding:0;border:0;background:none;perspective:1400px;border-radius:18px;text-align:center;color:var(--ink)}',
    '.st-in3{display:block;position:relative;width:100%;height:100%;transform-style:preserve-3d;transition:transform .6s var(--ease)}',
    '.st-flip.on .st-in3{transform:rotateY(180deg)}',
    '.st-face{position:absolute;inset:0;display:flex;flex-direction:column;padding:38px 22px 26px;border-radius:18px;background:var(--s1);overflow:auto;-webkit-backface-visibility:hidden;backface-visibility:hidden;box-shadow:0 1px 2px rgba(0,0,0,.1),0 10px 30px rgba(0,0,0,.14);scrollbar-width:thin}',
    '.st-back{transform:rotateY(180deg)}',
    '.st-face small,.st-q small{position:absolute;top:14px;left:18px;font-size:12px;font-weight:600;color:var(--ink2);letter-spacing:.01em}',
    '.st-back small{color:var(--blue)}',
    '.st-txt{margin:auto 0;display:block;font-size:22px;font-weight:600;line-height:1.3;letter-spacing:-.015em;overflow-wrap:anywhere;white-space:pre-line}',
    '.st-txt.st-long{font-size:16px;font-weight:500;line-height:1.4;letter-spacing:0}',
    '@media (hover:hover){.st-flip:hover .st-face{box-shadow:0 1px 2px rgba(0,0,0,.1),0 14px 36px rgba(0,0,0,.2)}}',
    '.st-flip:focus-visible{outline-offset:3px;border-radius:20px}',
    '.st-nav{display:grid;grid-template-columns:44px 1fr 44px;align-items:center;gap:12px}',
    '.st-sq{width:44px;padding:0;border-radius:22px}',
    '.st-sq:disabled{opacity:.35;cursor:default;transform:none}',
    '.st-pos{display:flex;flex-direction:column;align-items:center;gap:7px;font-size:15px;font-weight:600}',
    '.st-bar{position:relative;width:100%;height:4px;border-radius:2px;background:var(--fill);overflow:hidden}',
    '.st-bar i{position:absolute;left:0;top:0;bottom:0;border-radius:2px;background:var(--blue);transition:width .4s var(--ease)}',
    '.st-bar.st-g i{background:var(--green)}',
    '.st-tools{display:flex;align-items:center;justify-content:space-between;gap:10px}',
    '.st-sm{min-height:36px;padding:0 14px;border-radius:18px;font-size:14px}',
    '.st-sm:disabled{opacity:.4;cursor:default}',
    '.st-hint{font-size:12.5px;color:var(--ink3)}',
    /* progress */
    '.st-prog{display:flex;flex-direction:column;gap:7px}',
    '.st-pl{display:flex;justify-content:space-between;align-items:baseline;font-size:13px;color:var(--ink2)}',
    '.st-pl b{font-size:13px;font-weight:600;color:var(--ink)}',
    /* question + options */
    '.st-q{position:relative;display:flex;flex-direction:column;min-height:120px;padding:38px 20px 22px;border-radius:18px;background:var(--s1);text-align:center;box-shadow:0 1px 2px rgba(0,0,0,.08)}',
    '.st-opts{display:flex;flex-direction:column;gap:8px}',
    '.st-opt{display:flex;align-items:flex-start;gap:12px;width:100%;min-height:52px;padding:13px 14px;border:0;border-radius:14px;background:var(--s1);color:var(--ink);text-align:left;font-size:15px;line-height:1.35;box-shadow:inset 0 0 0 1px var(--sep);transition:background .2s,box-shadow .2s,transform .15s var(--ease)}',
    '.st-opt:not(:disabled):active{transform:scale(.98)}',
    '@media (hover:hover){.st-opt:not(:disabled):hover{background:color-mix(in srgb,var(--blue) 8%,var(--s1))}}',
    '.st-opt:disabled{cursor:default}',
    '.st-key{flex:none;width:22px;height:22px;margin-top:-1px;border-radius:7px;background:var(--fill);color:var(--ink2);display:grid;place-items:center;font-size:12px;font-weight:700}',
    '.st-ot{flex:1;overflow-wrap:anywhere;white-space:pre-line}',
    '.st-ok{background:color-mix(in srgb,var(--green) 16%,var(--s1))!important;box-shadow:inset 0 0 0 1.5px var(--green)!important}',
    '.st-bad{background:color-mix(in srgb,var(--red) 14%,var(--s1))!important;box-shadow:inset 0 0 0 1.5px var(--red)!important}',
    '.st-opt.st-ok .st-key{background:var(--green);color:#fff}',
    '.st-opt.st-bad .st-key{background:var(--red);color:#fff}',
    '.st-opt.st-dim{opacity:.5}',
    '.st-fb{display:flex;flex-direction:column;gap:2px;font-size:14px;color:var(--ink2)}',
    '.st-fb:empty{display:none}',
    '.st-fb b{font-size:17px;font-weight:700}',
    '.st-fok b{color:var(--green)}.st-fbad b{color:var(--red)}',
    /* done / score */
    '.st-done{display:flex;flex-direction:column;gap:10px;padding:22px 18px 18px;border-radius:18px;background:var(--s1);text-align:center}',
    '.st-done h3{margin:0;font-size:20px;font-weight:700;letter-spacing:-.02em}',
    '.st-done p{margin:0 0 6px;font-size:15px;color:var(--ink2)}',
    '.st-score{display:flex;align-items:center;gap:16px;padding:18px;border-radius:18px;background:var(--s1)}',
    '.st-pct{flex:none;width:84px;height:84px;border-radius:50%;display:grid;place-items:center;font-size:24px;font-weight:700;letter-spacing:-.02em;--c:var(--green);color:var(--c);background:color-mix(in srgb,var(--c) 14%,transparent);box-shadow:inset 0 0 0 3px var(--c)}',
    '.st-mid .st-pct{--c:var(--orange)}.st-low .st-pct{--c:var(--red)}',
    '.st-sc{display:flex;flex-direction:column;gap:3px}',
    '.st-sc b{font-size:20px;font-weight:700;letter-spacing:-.02em}',
    '.st-sc span{font-size:14px;color:var(--ink2)}',
    '.st-h4{margin:6px 0 -2px;font-size:15px;font-weight:700}',
    '.st-miss{list-style:none;margin:0;padding:0;background:var(--s1);border-radius:18px;overflow:hidden}',
    '.st-miss li{display:flex;flex-direction:column;gap:4px;padding:12px 16px;position:relative;font-size:14px;line-height:1.35;overflow-wrap:anywhere}',
    '.st-miss li+li::before{content:"";position:absolute;top:0;left:16px;right:0;height:.5px;background:var(--sep)}',
    '.st-miss b{font-size:15px;font-weight:600}',
    '.st-r,.st-w{padding-left:12px;position:relative}',
    '.st-r::before,.st-w::before{content:"";position:absolute;left:0;top:3px;bottom:3px;width:3px;border-radius:2px}',
    '.st-r em,.st-w em{display:block;font-style:normal;font-size:11.5px;font-weight:600;color:var(--ink2);margin-bottom:1px}',
    '.st-r::before{background:var(--green)}.st-w{color:var(--ink2)}.st-w::before{background:var(--red)}',
    /* match */
    '.st-mhead{display:flex;align-items:baseline;justify-content:space-between;gap:10px}',
    '.st-time{font-size:28px;font-weight:700;letter-spacing:-.03em}',
    '.st-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}',
    '.st-tile{min-height:92px;padding:10px 6px;border:0;border-radius:14px;background:var(--s1);color:var(--ink);font-size:13.5px;font-weight:600;line-height:1.3;display:flex;align-items:center;justify-content:center;text-align:center;overflow-wrap:break-word;-webkit-hyphens:auto;hyphens:auto;box-shadow:inset 0 0 0 1px var(--sep);transition:transform .2s var(--ease),opacity .35s,background .2s,box-shadow .2s}',
    '.st-tile.st-def{font-weight:500;font-size:12.5px;color:var(--ink);-webkit-hyphens:manual;hyphens:manual}',
    '.st-tile span{display:-webkit-box;-webkit-line-clamp:5;-webkit-box-orient:vertical;overflow:hidden}',
    '.st-tile:not(:disabled):active{transform:scale(.96)}',
    '.st-tile.st-sel{background:color-mix(in srgb,var(--blue) 16%,var(--s1));box-shadow:inset 0 0 0 2px var(--blue)}',
    '.st-tile.st-bad{animation:st-shake .35s}',
    '.st-tile.st-gone{opacity:0;transform:scale(.9);cursor:default}',
    '@keyframes st-shake{25%{transform:translateX(-4px)}75%{transform:translateX(4px)}}',
    '@media (prefers-reduced-motion:reduce){.st-in3,.st-tile,.st-opt,.st-bar i{transition:none!important}.st-tile.st-bad{animation:none}.st-busy::before{animation:none}}',
    '@media (max-width:380px){.st-tile{min-height:84px;font-size:12.5px}.st-flip{height:220px}.st-txt{font-size:20px}}'
  ].join('\n');
  function injectCss() {
    if (document.getElementById('studycss')) return;
    var s = document.createElement('style'); s.id = 'studycss'; s.textContent = CSS;
    document.head.appendChild(s);
  }

  // ---------- public ----------
  function mount(el, o) {
    if (!el) return;
    if (root) unmount();
    injectCss();
    root = el; opts = o || {};
    decks = load();
    var u = loadUi();
    ui = { cur: typeof u.cur === 'string' ? u.cur : null, mode: MODES.some(function (m) { return m[0] === u.mode; }) ? u.mode : 'cards' };
    if (!deck() && decks[0]) ui.cur = decks[0].id;
    if (deck()) ui.cur = deck().id;
    showDecks = pasteOpen = false; renaming = delArm = null; busy = importErr = '';
    resetSessions();
    render();
  }
  function unmount() {
    stopTick(); clearTimeout(delTimer); clearTimeout(statusTimer);
    if (fileInput && fileInput.parentNode) fileInput.parentNode.removeChild(fileInput);
    if (root) root.textContent = '';
    root = null; opts = {};
  }

  window.STUDY = {
    mount: mount, unmount: unmount, handleKey: handleKey,
    _parseItems: parseItems, _parseText: parseText, _sanitize: sanitize
  };
})();
