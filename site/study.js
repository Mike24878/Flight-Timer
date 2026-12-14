/* Flight Timer — Study (flashcards).
 * window.STUDY = {
 *   mount(el, opts)   render the Study UI into el. opts: {toast(msg), onChange(), onReview()}
 *   unmount()         stop timers and clear the container
 *   handleKey(e)      call from the app's keydown listener; returns true if handled
 *   dueCount()        cards due for review now across all decks (reads storage, never throws)
 *   stats(sinceMs)    {reviewed, correct, decks} from the study log since sinceMs
 *   streak()          days in a row (local time) with at least one review
 *   pick(n, {deck, mix}) due cards for the descent recall round; grade(deckId, cardId, 1..4) SM-2 step + review log
 *   _parseItems(items) pure Quizlet-print row parser: [{text,x,y}] -> [{t,d}]
 *   _parseText(str)    pure paste parser -> [{t,d}]
 *   _parseFile(name, text) pure CSV/TSV/Anki txt parser -> {cards:[{t,d}], name}
 *   _toCsv(deck) / _toTsv(deck, headers)  export text
 *   _sanitize(raw)     pure storage validator -> decks[]
 *   importAll({decks,studylog,study})  sanitize + merge a backup into storage -> {decks, reviews}
 *   _sched(srs, grade, now) pure SM-2 step -> new srs;  _check(typed, answer) forgiving Write check
 * }
 * Storage: 'ft2.decks' = [{id,name,cards:[{id,t,d,s?}],at,stats:{reps:[],wr:[],match,test},
 *            srs:[{due,ivl,ease,reps,lapses,st} | 0 (new)], opt:{ans:'d'|'t'|'b',star,np}, nd:{k,n}}]
 *          'ft2.study' = {cur, mode}
 *          'ft2.studylog' = [[ms, deckId, 1|0|null], ...] (last 5000)
 * No dependencies. pdf.js is loaded lazily from cdnjs only when a PDF is picked.
 * All deck text is written with textContent; innerHTML is used only for static SVG icons.
 */
(function () {
  'use strict';

  var KEY = 'ft2.decks', UIKEY = 'ft2.study', LOGKEY = 'ft2.studylog', MAX_LOG = 5000;
  var MAX_DECKS = 50, MAX_CARDS = 2000, MAX_STR = 2000, MAX_NAME = 80;
  var MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR, STEPS = [1, 10], AHEAD = 20 * MIN;
  var PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
  var PDFWORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  var MODES = [['review', 'Review'], ['cards', 'Cards'], ['learn', 'Learn'], ['write', 'Write'], ['match', 'Match'], ['test', 'Test']];
  var ANS = [['d', 'Definition'], ['t', 'Term'], ['b', 'Both']];
  var GRADES = ['Again', 'Hard', 'Good', 'Easy'];

  var ICON = {
    prev: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
    next: '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>',
    shuffle: '<svg viewBox="0 0 24 24"><path d="M16 4h4v4M4 20L20 4M20 16v4h-4M15 15l5 5M4 4l5 5"/></svg>',
    pdf: '<svg viewBox="0 0 24 24"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M12 17v-6M9 14l3 3 3-3"/></svg>',
    paste: '<svg viewBox="0 0 24 24"><rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4V3h6v1M9 10h6M9 14h6M9 18h3"/></svg>',
    edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>',
    trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
    check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    cards: '<svg viewBox="0 0 48 48"><rect x="6" y="12" width="28" height="22" rx="5"/><path d="M14 8h23a5 5 0 0 1 5 5v15"/></svg>',
    star: '<svg viewBox="0 0 24 24"><path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/></svg>',
    speak: '<svg viewBox="0 0 24 24"><path d="M4 9.5v5h3.5L12 18V6L7.5 9.5z"/><path d="M15.5 9.5a3.5 3.5 0 0 1 0 5M18 7a7 7 0 0 1 0 10"/></svg>',
    list: '<svg viewBox="0 0 24 24"><path d="M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01"/></svg>',
    plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
    down: '<svg viewBox="0 0 24 24"><path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 20h14"/></svg>',
    copy: '<svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>'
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
  // Light cleanup for hand-typed and file-imported fields: keeps line breaks and punctuation.
  function tidy(s) {
    return String(s == null ? '' : s).replace(/\r\n?/g, '\n')
      .replace(/[\u0000-\u0009\u000B-\u001F\u007F ]/g, ' ')
      .split('\n').map(function (l) { return l.replace(/ {2,}/g, ' ').trim(); }).join('\n')
      .replace(/\n{3,}/g, '\n\n').trim();
  }
  function uid() { return 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function cid() { return 'c' + Math.random().toString(36).slice(2, 9); }
  function shuffle(a) {
    a = a.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  function range(n) { var a = []; for (var i = 0; i < n; i++) a.push(i); return a; }
  function fmtTime(ms) { return (Math.max(0, ms) / 1000).toFixed(1) + 's'; }
  function plural(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }
  function num(v, lo, hi) { return typeof v === 'number' && isFinite(v) && v >= lo && v <= hi ? v : NaN; }
  function dayKey(ms) { var d = new Date(ms); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); }
  function dayAt(now, days) { var d = new Date(now); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + days); return d.getTime(); }
  function fmtIvl(days) {
    return days < 30 ? days + 'd' : days < 365 ? Math.round(days / 30) + 'mo' : (Math.round(days / 36.5) / 10) + 'y';
  }
  function fmtDur(ms) {
    var m = Math.max(1, Math.ceil(ms / MIN));
    return m < 60 ? m + 'm' : m < 48 * 60 ? Math.round(m / 60) + 'h' : Math.round(m / 1440) + 'd';
  }

  function cardOf(c) {
    if (!c || typeof c !== 'object') return null;
    if (typeof c.t !== 'string' || typeof c.d !== 'string') return null;
    var t = clip(c.t.trim(), MAX_STR), d = clip(c.d.trim(), MAX_STR);
    return t && d ? { t: t, d: d } : null;
  }
  function fresh() { return { due: 0, ivl: 0, ease: 2.5, reps: 0, lapses: 0, st: 0 }; }
  function srsOf(s) {
    if (!s || typeof s !== 'object') return fresh();
    var due = num(s.due, 0, 1e14), ivl = num(s.ivl, 0, 36500), ease = num(s.ease, 1.3, 5),
      reps = num(s.reps, 0, 1e7), lapses = num(s.lapses, 0, 1e7);
    if (isNaN(due + ivl + ease + reps + lapses)) return fresh();
    return { due: Math.floor(due), ivl: Math.floor(ivl), ease: Math.round(ease * 100) / 100,
      reps: Math.floor(reps), lapses: Math.floor(lapses), st: s.st === 1 ? 1 : 0 };
  }

  function sanitize(raw) {
    var out = [], seen = {};
    if (!Array.isArray(raw)) return out;
    for (var i = 0; i < raw.length && out.length < MAX_DECKS; i++) {
      var x = raw[i];
      if (!x || typeof x !== 'object' || !Array.isArray(x.cards)) continue;
      var cards = [], idx = [], ids = Object.create(null);
      for (var j = 0; j < x.cards.length && cards.length < MAX_CARDS; j++) {
        var r = x.cards[j], c = cardOf(r);
        if (!c) continue;
        var ci = typeof r.id === 'string' && /^[\w-]{1,24}$/.test(r.id) && !ids[r.id] ? r.id : cid();
        while (ids[ci]) ci = cid();
        ids[ci] = 1;
        var o = { id: ci, t: c.t, d: c.d };
        if (r.s === 1 || r.s === true) o.s = 1;
        cards.push(o); idx.push(j);
      }
      var id = typeof x.id === 'string' && x.id && x.id.length < 64 && !seen[x.id] ? x.id : uid();
      seen[id] = 1;
      var name = typeof x.name === 'string' && x.name.trim() ? clip(x.name.trim(), MAX_NAME) : 'Untitled deck';
      var st = x.stats && typeof x.stats === 'object' ? x.stats : {};
      var lvl = function (a) {
        return idx.map(function (k) { var v = Array.isArray(a) ? num(a[k], 0, 2) : NaN; return isNaN(v) ? 0 : Math.floor(v); });
      };
      var match = typeof st.match === 'number' && isFinite(st.match) && st.match > 0 ? st.match : null;
      var test = typeof st.test === 'number' && isFinite(st.test) && st.test >= 0 && st.test <= 100 ? st.test : null;
      var op = x.opt && typeof x.opt === 'object' ? x.opt : {}, np = num(op.np, 0, 9999);
      var nd = x.nd && typeof x.nd === 'object' ? x.nd : {}, ndk = num(nd.k, 0, 1e9), ndn = num(nd.n, 0, 1e6);
      out.push({ id: id, name: name, cards: cards, at: typeof x.at === 'number' && isFinite(x.at) ? x.at : Date.now(),
        stats: { reps: lvl(st.reps), wr: lvl(st.wr), match: match, test: test },
        srs: idx.map(function (k) { return srsOf(Array.isArray(x.srs) ? x.srs[k] : null); }),
        opt: { ans: op.ans === 't' || op.ans === 'b' ? op.ans : 'd', star: op.star === true, np: isNaN(np) ? 20 : Math.floor(np) },
        nd: { k: isNaN(ndk) ? 0 : ndk, n: isNaN(ndn) ? 0 : Math.floor(ndn) } });
    }
    return out;
  }

  // SM-2 style scheduler. grade: 1 Again, 2 Hard, 3 Good, 4 Easy. Learning steps 1m, 10m; graduate to 1 day.
  function sched(s0, g, now) {
    var s = srsOf(s0), n = { due: 0, ivl: s.ivl, ease: s.ease, reps: s.reps + 1, lapses: s.lapses, st: s.st };
    var grad = function (d) { n.ivl = d; n.st = 0; n.due = dayAt(now, d); };
    if (s.ivl < 1) {                                   // new or (re)learning
      var i = s.st;
      if (g === 1) { n.st = 0; n.due = now + STEPS[0] * MIN; }
      else if (g === 2) n.due = now + Math.round(i + 1 < STEPS.length ? (STEPS[i] + STEPS[i + 1]) / 2 : STEPS[i] * 1.5) * MIN;
      else if (g === 3) { if (i + 1 < STEPS.length) { n.st = i + 1; n.due = now + STEPS[i + 1] * MIN; } else grad(1); }
      else grad(4);
    } else if (g === 1) {                              // lapse: relearn at the 10 minute step
      n.lapses++; n.ease = Math.max(1.3, s.ease - 0.2); n.ivl = 0; n.st = 1; n.due = now + STEPS[1] * MIN;
    } else {
      var iv = g === 2 ? Math.max(s.ivl + 1, Math.round(s.ivl * 1.2))
        : g === 3 ? Math.max(s.ivl + 1, Math.round(s.ivl * s.ease))
        : Math.max(s.ivl + 2, Math.round(s.ivl * s.ease * 1.3));
      if (g === 2) n.ease = Math.max(1.3, s.ease - 0.15);
      if (g === 4) n.ease = Math.min(5, s.ease + 0.15);
      grad(Math.min(36500, iv));
    }
    n.ease = Math.round(n.ease * 100) / 100;
    return n;
  }
  function ivlLabel(s, g, now) {
    var n = sched(s, g, now);
    return n.ivl >= 1 ? fmtIvl(n.ivl) : Math.max(1, Math.round((n.due - now) / MIN)) + 'm';
  }

  // Forgiving Write check: ignores case, punctuation, extra spaces and a leading article.
  var NONW;
  try { NONW = new RegExp('[^\\p{L}\\p{N}]+', 'gu'); } catch (e) { NONW = /[^0-9a-zÀ-￿]+/g; }
  function norm(s) {
    return String(s == null ? '' : s).toLowerCase().replace(/['’`]/g, '').replace(NONW, ' ').trim().replace(/^(a|an|the) /, '');
  }
  function lev(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    var p = range(b.length + 1), i, j;
    for (i = 1; i <= a.length; i++) {
      var c = [i], mn = i;
      for (j = 1; j <= b.length; j++) {
        c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (c[j] < mn) mn = c[j];
      }
      if (mn > max) return max + 1;
      p = c;
    }
    return p[b.length];
  }
  function check(typed, answer) {
    var a = norm(clip(typed, MAX_STR)), b = norm(answer);
    if (!a || !b) return false;
    if (a === b) return true;
    var tol = b.length >= 12 ? 2 : b.length >= 5 ? 1 : 0;
    return tol > 0 && lev(a, b, tol) <= tol;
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

  // RFC 4180-style rows: quoted fields may hold separators, newlines and "" escapes.
  function parseDelim(s, sep) {
    var rows = [], row = [], f = '', q = false, n = s.length, i, ch;
    for (i = 0; i < n; i++) {
      ch = s[i];
      if (q) {
        if (ch === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; }
        else f += ch;
      } else if (ch === '"' && f === '') q = true;
      else if (ch === sep) { row.push(f); f = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && s[i + 1] === '\n') i++;
        row.push(f); rows.push(row); row = []; f = '';
        if (rows.length > MAX_CARDS * 2) return rows;
      } else f += ch;
    }
    if (f !== '' || row.length) { row.push(f); rows.push(row); }
    return rows;
  }
  var HTMLRE = /<(br|div|p|b|i|u|span|font|sup|sub|img|strong|em|ul|ol|li)\b[^>]*>|&nbsp;/i;
  var ENT = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  function stripHtml(s) {
    return s.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(div|p|li)>/gi, '\n').replace(/<[a-z\/!][^>]*>/gi, '')
      .replace(/\[sound:[^\]]*\]/g, '')
      .replace(/&(#x?[0-9a-f]{1,6}|[a-z]+);/gi, function (m, e) {
        if (e[0] === '#') {
          var cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
          return cp > 0 && cp < 0x110000 ? String.fromCodePoint(cp) : m;
        }
        return ENT[e.toLowerCase()] != null ? ENT[e.toLowerCase()] : m;
      });
  }
  // CSV, TSV and Anki "Notes in Plain Text" (.txt). Anything else falls back to the paste parser.
  function parseFile(name, text) {
    var s = String(text == null ? '' : text).replace(/^﻿/, '');
    var ext = ((/\.([a-z]+)$/i.exec(String(name || '')) || [])[1] || '').toLowerCase();
    var meta = { html: null, sep: null, deck: null }, skip = {}, m;
    while (s[0] === '#') {                                // Anki header block, e.g. "#separator:tab"
      var e = s.indexOf('\n'), line = (e < 0 ? s : s.slice(0, e)).replace(/\r$/, '');
      s = e < 0 ? '' : s.slice(e + 1);
      if ((m = /^#separator:(.+)$/i.exec(line))) {
        var v = m[1].trim().toLowerCase();
        meta.sep = { tab: '\t', comma: ',', semicolon: ';', pipe: '|', space: ' ', colon: ':' }[v] || (v.length === 1 ? v : null);
      } else if ((m = /^#html:(true|false)$/i.exec(line))) meta.html = m[1].toLowerCase() === 'true';
      else if ((m = /^#deck:(.+)$/i.exec(line))) meta.deck = m[1].split('::').pop().trim();
      else if ((m = /^#(guid|notetype|deck|tags) column:(\d+)$/i.exec(line))) skip[+m[2] - 1] = 1;
    }
    var first = s.slice(0, s.indexOf('\n') < 0 ? s.length : s.indexOf('\n'));
    var sep = meta.sep || (ext === 'csv' ? (first.indexOf(',') < 0 && first.indexOf(';') >= 0 ? ';' : ',')
      : ext === 'tsv' || s.indexOf('\t') >= 0 ? '\t' : null);
    var nm = meta.deck ? clip(meta.deck, MAX_NAME) : null;
    if (!sep) return { cards: parseText(s), name: nm };
    var html = ext === 'txt' && meta.html !== false && (meta.html === true || HTMLRE.test(s));
    var out = [];
    parseDelim(s, sep).forEach(function (row, r) {
      if (out.length >= MAX_CARDS) return;
      var f = row.filter(function (_, k) { return !skip[k]; }).map(function (x) { return tidy(html ? stripHtml(x) : x); });
      if (r === 0 && /^(terms?|front|questions?|words?)$/i.test(f[0] || '') && /^(definitions?|back|answers?|meanings?)$/i.test(f[1] || '')) return;
      var c = cardOf({ t: f[0] || '', d: f[1] || '' });
      if (c) out.push(c);
    });
    return { cards: out.length ? out : parseText(s), name: nm };
  }
  function csvField(s) { return /[",\r\n]|^\s|\s$/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function toCsv(d) { return d.cards.map(function (c) { return csvField(c.t) + ',' + csvField(c.d); }).join('\r\n') + '\r\n'; }
  function toTsv(d, hdr) {
    var f = function (s) {
      s = s.replace(/[\t\r\n]+/g, ' ');
      return hdr && s[0] === '"' ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    return (hdr ? '#separator:tab\n#html:false\n' : '') + d.cards.map(function (c) { return f(c.t) + '\t' + f(c.d); }).join('\n') + '\n';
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
  function readJson(k, dflt) {
    try { var v = JSON.parse(localStorage.getItem(k) || dflt); return v; } catch (e) { return null; }
  }
  function load() { try { return sanitize(readJson(KEY, '[]')); } catch (e) { return []; } }
  function loadUi() { var u = readJson(UIKEY, '{}'); return u && typeof u === 'object' ? u : {}; }
  function loadLog() {
    try {
      var a = readJson(LOGKEY, '[]'), out = [];
      if (!Array.isArray(a)) return out;
      for (var i = Math.max(0, a.length - MAX_LOG); i < a.length; i++) {
        var e = a[i];
        if (Array.isArray(e) && typeof e[0] === 'number' && isFinite(e[0]) && typeof e[1] === 'string' && (e[2] === 0 || e[2] === 1 || e[2] === null))
          out.push([e[0], e[1].slice(0, 64), e[2]]);
      }
      return out;
    } catch (e) { return []; }
  }
  function saveLog(L) {
    if (L.length > MAX_LOG) L = L.slice(L.length - MAX_LOG);
    try { localStorage.setItem(LOGKEY, JSON.stringify(L)); } catch (e) {}
  }

  // ---------- public read-only API ----------
  function dueCount() {
    try {
      var raw = readJson(KEY, '[]'), now = Date.now(), n = 0;
      if (!Array.isArray(raw)) return 0;
      for (var i = 0; i < raw.length && i < MAX_DECKS; i++) {
        var x = raw[i];
        if (!x || !Array.isArray(x.srs) || !Array.isArray(x.cards)) continue;
        var L = Math.min(x.srs.length, x.cards.length, MAX_CARDS);
        for (var j = 0; j < L; j++) {
          var s = x.srs[j];
          if (s && typeof s.reps === 'number' && s.reps > 0 && typeof s.due === 'number' && s.due <= now) n++;
        }
      }
      return n;
    } catch (e) { return 0; }
  }
  function stats(since) {
    var r = { reviewed: 0, correct: 0, decks: 0 };
    try {
      since = typeof since === 'number' && isFinite(since) ? since : 0;
      var ds = Object.create(null);
      loadLog().forEach(function (e) {
        if (e[0] < since) return;
        r.reviewed++; if (e[2] === 1) r.correct++;
        if (!ds[e[1]]) { ds[e[1]] = 1; r.decks++; }
      });
    } catch (e) {}
    return r;
  }
  function streak() {
    try {
      var days = Object.create(null), n = 0, d = new Date(Date.now());
      loadLog().forEach(function (e) { days[dayKey(e[0])] = 1; });
      if (!days[dayKey(d.getTime())]) d.setDate(d.getDate() - 1);   // today not studied yet: streak still alive
      while (days[dayKey(d.getTime())] && n < 5000) { n++; d.setDate(d.getDate() - 1); }
      return n;
    } catch (e) { return 0; }
  }

  // ---------- module state ----------
  var root = null, opts = {}, decks = [], ui = { cur: null, mode: 'cards' };
  var showDecks = false, pasteOpen = false, newOpen = false, renaming = null, delArm = null, delTimer = 0;
  var listOpen = false, addOpen = false, editId = null, listQ = '', draft = { t: '', d: '' }, edDraft = { t: '', d: '' }, formMsg = '';
  var busy = '', importErr = '';
  var fc = null, ln = null, mt = null, ts = null, rv = null, wt = null;   // per-mode session state
  var tick = 0, badTimer = 0, statusTimer = 0;
  var canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function';

  function serial(d) {
    return JSON.stringify(d || decks, function (k, v) {
      return k === 'srs' && Array.isArray(v) ? v.map(function (s) { return s.reps ? s : 0; }) : v;   // new cards stored as 0
    });
  }
  function save() {
    try { localStorage.setItem(KEY, serial()); } catch (e) { notify("Couldn't save. Storage may be full."); }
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
  function resetSessions() { fc = ln = mt = ts = rv = wt = null; stopTick(); }
  function stopTick() { clearInterval(tick); tick = 0; clearTimeout(badTimer); badTimer = 0; }
  function logReview(d, ok) {
    var L = loadLog(), t = Date.now();
    L.push([t, d.id, ok]); saveLog(L);
    if (typeof opts.onReview === 'function') try { opts.onReview(); } catch (e) {}
    return t;
  }
  function logFix(d, t) {     // "I was right": flip a logged miss to correct
    var L = loadLog(), e = L[L.length - 1];
    if (e && e[0] === t && e[1] === d.id) { e[2] = 1; saveLog(L); if (typeof opts.onReview === 'function') try { opts.onReview(); } catch (x) {} }
  }

  // ---------- deck model ----------
  function mkDeck(name, cards) {
    return { id: uid(), name: clip(name || 'Untitled deck', MAX_NAME),
      cards: cards.map(function (c) { return { id: cid(), t: c.t, d: c.d }; }), at: Date.now(),
      stats: { reps: cards.map(function () { return 0; }), wr: cards.map(function () { return 0; }), match: null, test: null },
      srs: cards.map(fresh), opt: { ans: 'd', star: false, np: 20 }, nd: { k: 0, n: 0 } };
  }
  function addCard(d, t, df) {
    var ids = {}; d.cards.forEach(function (c) { ids[c.id] = 1; });
    var id = cid(); while (ids[id]) id = cid();
    d.cards.push({ id: id, t: clip(t, MAX_STR), d: clip(df, MAX_STR) });
    d.stats.reps.push(0); d.stats.wr.push(0); d.srs.push(fresh());
  }
  function delCard(d, i) { [d.cards, d.stats.reps, d.stats.wr, d.srs].forEach(function (a) { a.splice(i, 1); }); }
  function idxOf(d, id) { for (var i = 0; i < d.cards.length; i++) if (d.cards[i].id === id) return i; return -1; }
  function cardPool(d) {
    var a = [];
    for (var i = 0; i < d.cards.length; i++) if (!d.opt.star || d.cards[i].s) a.push(i);
    return a;
  }
  function dirFor(d) { return d.opt.ans === 'b' ? (Math.random() < 0.5 ? 'd' : 't') : d.opt.ans; }
  // f = field the learner answers with. Returns question/answer text and labels.
  function qa(d, i, f) {
    var c = d.cards[i];
    return f === 't' ? { q: c.d, ql: 'Definition', a: c.t, al: 'Term' } : { q: c.t, ql: 'Term', a: c.d, al: 'Definition' };
  }
  function newLeft(d) { return Math.max(0, d.opt.np - (d.nd.k === dayKey(Date.now()) ? d.nd.n : 0)); }
  function counts(d, all) {
    var now = Date.now(), due = 0, nw = 0;
    (all ? range(d.cards.length) : cardPool(d)).forEach(function (i) {
      var s = d.srs[i]; if (!s.reps) nw++; else if (s.due <= now) due++;
    });
    return { due: due, nw: Math.min(nw, newLeft(d)) };
  }
  function dueTxt(c) { return c.due + ' due · ' + c.nw + ' new'; }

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
  function focusK(k) { var e = root && root.querySelector('[data-k="' + k + '"]'); if (e) e.focus({ preventScroll: true }); }
  function say(text) {
    if (!canSpeak) return;
    try {
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(new window.SpeechSynthesisUtterance(clip(text, 1000)));
    } catch (e) {}
  }
  // Star + speaker buttons in a card's top-right corner. getText returns the visible side.
  function corner(d, i, getText) {
    var c = d.cards[i];
    return h('div', { cls: 'st-corner' }, [
      btn('', 'st-cb st-star', function () { if (c.s) delete c.s; else c.s = 1; changed(); render(); },
        { icn: 'star', 'aria-pressed': String(!!c.s), 'aria-label': 'Star card', 'data-k': 'star' }),
      canSpeak ? btn('', 'st-cb', function () { say(getText()); }, { icn: 'speak', 'aria-label': 'Read aloud', 'data-k': 'say' }) : null
    ]);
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
      var d = deck();
      wrap.appendChild(headView());
      if (showDecks) wrap.appendChild(decksView());
      if (listOpen) wrap.appendChild(listView(d));
      else {
        wrap.appendChild(modeSeg());
        if (d.cards.length) wrap.appendChild(optsRow(d));
        var body = h('div', { cls: 'st-body', id: 'stBody' });
        wrap.appendChild(body);
        var m = ui.mode;
        if (!cardPool(d).length) noCards(body, d);
        else if (m === 'review') reviewView(body);
        else if (m === 'learn') learnView(body);
        else if (m === 'write') writeView(body);
        else if (m === 'match') matchView(body);
        else if (m === 'test') testView(body);
        else cardsView(body);
      }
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
      fileInput = h('input', { type: 'file', accept: '.pdf,.txt,.csv,.tsv,application/pdf,text/plain,text/csv,text/tab-separated-values',
        hidden: true, 'aria-hidden': 'true', tabindex: '-1' });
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
    if (!isPdf && !isText) { setErr('Pick a Quizlet PDF, an Anki .txt export, or a CSV or TSV file.'); return; }
    if (f.size > 25 * 1024 * 1024) { setErr('That file is too large. The limit is 25 MB.'); return; }
    importErr = ''; busy = isPdf ? 'Reading PDF…' : 'Reading file…'; render();
    var nm = null;
    var p = isPdf ? readPdf(f) : f.text().then(function (t) { var r = parseFile(f.name, t); nm = r.name; return r.cards; });
    p.then(function (cards) {
      busy = '';
      if (!cards.length) {
        setErr(isPdf ? "Couldn't read cards from this PDF. Try pasting the text instead."
          : "Couldn't find cards in this file. Use one card per line, term and definition separated by a tab or comma.");
        return;
      }
      addDeck(nm || deckNameFromFile(f.name), cards);
    }).catch(function (e) {
      busy = '';
      setErr(e && /PDF reader/.test(e.message) ? e.message : isPdf ? "Couldn't read cards from this PDF. Try pasting the text instead." : "Couldn't read this file.");
    });
  }
  function setErr(m) { busy = ''; importErr = m; render(); }
  function addDeck(name, cards) {
    if (decks.length >= MAX_DECKS) { setErr('You have ' + MAX_DECKS + ' decks. Delete one to add another.'); return null; }
    var trunc = cards.length > MAX_CARDS;
    var d = mkDeck(name, cards.slice(0, MAX_CARDS));
    decks.unshift(d);
    ui.cur = d.id; ui.mode = 'cards';
    pasteOpen = newOpen = false; showDecks = false; importErr = ''; busy = '';
    listOpen = addOpen = false; editId = null; listQ = '';
    resetSessions(); changed(); render();
    if (!d.cards.length) return d;
    notify('Added “' + d.name + '” with ' + plural(d.cards.length, 'card') + (trunc ? ' (first ' + MAX_CARDS + ')' : ''));
    var t = root && root.querySelector('.st-flip'); if (t) t.focus({ preventScroll: true });
    return d;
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
      btn('Import file', 'btn' + (first ? ' pri' : ''), pickPdf, { icn: 'pdf', 'data-k': 'imp-pdf', disabled: busy ? true : null }),
      btn('Paste text', 'btn', function () { pasteOpen = !pasteOpen; newOpen = false; importErr = ''; render(); focusK(pasteOpen ? 'paste-ta' : 'imp-paste'); },
        { icn: 'paste', 'data-k': 'imp-paste', 'aria-expanded': String(pasteOpen) })
    ]));
    var msg = h('p', { cls: 'st-note' + (importErr ? ' st-err' : ''), 'aria-live': 'polite' });
    msg.textContent = busy || importErr || 'Or drop a file here: a Quizlet PDF (open the set, choose Print, save as PDF), an Anki .txt export, or CSV/TSV.';
    if (busy) msg.className = 'st-note st-busy';
    z.appendChild(msg);
    if (pasteOpen) z.appendChild(pasteForm());
    else if (newOpen) z.appendChild(newForm());
    else z.appendChild(btn('Create a deck by hand', 'btn plain st-sm st-newb', function () {
      newOpen = true; importErr = ''; render(); focusK('new-name');
    }, { icn: 'plus', 'data-k': 'imp-new' }));
    return z;
  }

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
    return h('div', { cls: 'st-paste' }, [
      name, ta,
      h('p', { cls: 'st-note', text: 'One card per line. Separate term and definition with a tab, “ - ” or “: ”.' }),
      h('div', { cls: 'st-pfoot' }, [count, btn('Cancel', 'btn plain', function () { pasteOpen = false; render(); focusK('imp-paste'); }), saveB])
    ]);
  }
  function newForm() {
    var name = h('input', { type: 'text', cls: 'st-in', 'data-k': 'new-name', maxlength: String(MAX_NAME),
      placeholder: 'Deck name', 'aria-label': 'New deck name', autocomplete: 'off' });
    var create = function () {
      var d = addDeck(name.value.trim() || 'Deck ' + (decks.length + 1), []);
      if (!d) return;
      listOpen = addOpen = true; draft = { t: '', d: '' }; formMsg = ''; render(); focusK('cf-t');
      notify('Created “' + d.name + '”. Add your first card.');
    };
    name.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); create(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); newOpen = false; render(); focusK('imp-new'); }
    });
    return h('div', { cls: 'st-paste' }, [name, h('div', { cls: 'st-pfoot' }, [h('span', { cls: 'st-count' }),
      btn('Cancel', 'btn plain', function () { newOpen = false; render(); focusK('imp-new'); }),
      btn('Create deck', 'btn pri', create, { 'data-k': 'new-save' })])]);
  }

  // ---------- views: shell ----------
  function emptyView() {
    var c = h('div', { cls: 'st-empty' });
    bindDrop(c);
    c.appendChild(h('div', { cls: 'st-eic', 'aria-hidden': 'true', icon: 'cards' }));
    c.appendChild(h('h3', { text: 'Study with flashcards' }));
    c.appendChild(h('p', { text: 'Bring a Quizlet set, an Anki export or your own notes, then review, learn, match and test while you fly. Decks stay on this device.' }));
    c.appendChild(importBlock(true));
    return c;
  }

  function headView() {
    var d = deck(), n = d.cards.length, sk = streak();
    var sub = h('div', { cls: 'st-sub' }, [n ? plural(n, 'card') + ' · ' + dueTxt(counts(d)) : 'No cards yet']);
    if (sk) sub.appendChild(h('span', { cls: 'st-streak', text: ' · ' + sk + '-day streak' }));
    return h('div', { cls: 'st-head' }, [
      h('div', { cls: 'st-ht' }, [h('h3', { text: d.name, title: d.name }), sub]),
      btn('', 'btn st-hb', function () {
        listOpen = !listOpen; editId = null; addOpen = listOpen && !d.cards.length; formMsg = '';
        render(); focusK(listOpen ? (addOpen ? 'cf-t' : 'cl-q') : 'list');
      }, { icn: 'list', 'data-k': 'list', 'aria-pressed': String(listOpen), 'aria-label': 'Edit cards' }),
      btn(showDecks ? 'Done' : 'Decks', 'btn', function () {
        showDecks = !showDecks; renaming = null; delArm = null; importErr = ''; if (!showDecks) pasteOpen = newOpen = false;
        render(); focusK('decks');
      }, { 'data-k': 'decks', 'aria-expanded': String(showDecks), 'aria-controls': 'stDecks' })
    ]);
  }

  function armDel(key, k) {
    delArm = key; clearTimeout(delTimer);
    delTimer = setTimeout(function () { delArm = null; render(); }, 3000);
    render(); focusK(k);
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
          ui.cur = d.id; resetSessions(); showDecks = false; editId = null; addOpen = false; listQ = ''; save(); render(); focusK('decks');
        }, { 'aria-current': cur ? 'true' : null, 'data-k': 'pick-' + d.id });
        pick.appendChild(h('b', { text: d.name }));
        pick.appendChild(h('span', { text: plural(d.cards.length, 'card') + (d.cards.length ? ' · ' + dueTxt(counts(d, true)) : '') }));
        li.appendChild(h('span', { cls: 'st-tick', 'aria-hidden': 'true', icon: cur ? 'check' : null }));
        li.appendChild(pick);
        li.appendChild(btn('', 'st-ib', function () { renaming = d.id; delArm = null; render(); },
          { icn: 'edit', 'aria-label': 'Rename ' + d.name, 'data-k': 'ren-b-' + d.id }));
        var armed = delArm === d.id;
        li.appendChild(btn(armed ? 'Delete' : '', 'st-ib' + (armed ? ' st-arm' : ''), function () {
          if (delArm !== d.id) return armDel(d.id, 'del-' + d.id);
          clearTimeout(delTimer); delArm = null;
          var i = decks.indexOf(d);
          decks.splice(i, 1);
          if (ui.cur === d.id) { ui.cur = decks[0] ? decks[0].id : null; resetSessions(); editId = null; addOpen = false; }
          changed(); notify('Deleted “' + d.name + '”');
          if (!decks.length) { showDecks = false; listOpen = false; }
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

  function optsRow(d) {
    var row = h('div', { cls: 'st-orow' }, [
      btn('Starred only', 'st-chip', function () {
        d.opt.star = !d.opt.star; resetSessions(); changed(); render(); focusK('starf');
      }, { icn: 'star', 'aria-pressed': String(d.opt.star), 'data-k': 'starf' })
    ]);
    if (ui.mode !== 'match') {
      var sel = h('select', { cls: 'st-sel', 'data-k': 'ans', 'aria-label': 'Answer with' });
      ANS.forEach(function (a) { sel.appendChild(h('option', { value: a[0], text: a[1], selected: d.opt.ans === a[0] ? true : null })); });
      sel.addEventListener('change', function () { d.opt.ans = sel.value === 't' || sel.value === 'b' ? sel.value : 'd'; resetSessions(); changed(); render(); focusK('ans'); });
      row.appendChild(h('label', { cls: 'st-ansl' }, [h('span', { text: 'Answer with' }), h('span', { cls: 'st-selw' }, [sel])]));
    }
    return row;
  }

  function noCards(body, d) {
    var none = !d.cards.length;
    body.appendChild(h('div', { cls: 'st-done' }, [
      h('h3', { text: none ? 'No cards yet' : 'No starred cards' }),
      h('p', { text: none ? 'Add cards by hand, or import a file from the Decks menu.' : 'Tap the star on a card to add it to this set.' }),
      none ? btn('Add cards', 'btn pri big', function () {
        listOpen = addOpen = true; formMsg = ''; render(); focusK('cf-t');
      }, { 'data-k': 'nc-add', icn: 'plus' })
        : btn('Show all cards', 'btn big', function () { d.opt.star = false; resetSessions(); changed(); render(); focusK('starf'); }, { 'data-k': 'nc-all' })
    ]));
  }

  // ---------- Card list / editor ----------
  function listView(d) {
    var box = h('div', { cls: 'st-lv' });
    var count = h('span', { cls: 'st-count', 'aria-live': 'polite' });
    var ul = h('ul', { cls: 'st-clist', 'aria-label': 'Cards' });
    var q = h('input', { type: 'search', cls: 'st-in st-search', 'data-k': 'cl-q', value: listQ, placeholder: 'Search ' + plural(d.cards.length, 'card'),
      'aria-label': 'Search cards', autocomplete: 'off', spellcheck: 'false' });
    q.addEventListener('input', function () { listQ = q.value; fillList(ul, count, d); });
    q.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && q.value) { e.preventDefault(); e.stopPropagation(); q.value = listQ = ''; fillList(ul, count, d); }
    });
    box.appendChild(h('div', { cls: 'st-lbar' }, [q,
      btn('Add card', 'btn st-sm' + (addOpen ? '' : ' pri'), function () {
        addOpen = !addOpen; formMsg = ''; editId = null; render(); focusK(addOpen ? 'cf-t' : 'cl-add');
      }, { icn: 'plus', 'data-k': 'cl-add', 'aria-expanded': String(addOpen) })]));
    if (addOpen) box.appendChild(cardForm(d, null));
    box.appendChild(count);
    fillList(ul, count, d);
    box.appendChild(ul);
    var has = d.cards.length ? null : true;
    box.appendChild(h('div', { cls: 'st-exp' }, [
      h('span', { cls: 'st-hint', text: 'Export' }),
      btn('CSV', 'btn st-sm', function () { download(fileBase(d) + '.csv', '﻿' + toCsv(d), 'text/csv'); }, { icn: 'down', 'data-k': 'ex-csv', disabled: has, 'aria-label': 'Download as CSV' }),
      btn('Text', 'btn st-sm', function () { download(fileBase(d) + '.txt', toTsv(d, true), 'text/plain'); }, { icn: 'down', 'data-k': 'ex-tsv', disabled: has, 'aria-label': 'Download as tab-separated text' }),
      btn('Copy', 'btn st-sm', function () { copyText(toTsv(d, false), d.cards.length); }, { icn: 'copy', 'data-k': 'ex-copy', disabled: has, 'aria-label': 'Copy as tab-separated text' })
    ]));
    return box;
  }
  function fillList(ul, count, d) {
    ul.textContent = '';
    var q = listQ.trim().toLowerCase(), shown = 0, hit = 0;
    d.cards.forEach(function (c, i) {
      if (q && c.t.toLowerCase().indexOf(q) < 0 && c.d.toLowerCase().indexOf(q) < 0) return;
      hit++;
      if (shown >= 300 && c.id !== editId) return;
      shown++;
      ul.appendChild(cardRow(d, c, i));
    });
    count.textContent = !d.cards.length ? 'No cards yet.' : q ? hit + ' of ' + plural(d.cards.length, 'card') + (hit > shown ? ', showing ' + shown : '')
      : plural(d.cards.length, 'card') + (hit > shown ? ', showing first ' + shown + '. Search to find more.' : '');
    ul.hidden = !shown;
  }
  function cardRow(d, c, i) {
    var li = h('li', { cls: 'st-crow' });
    if (editId === c.id) { li.appendChild(cardForm(d, c)); return li; }
    li.appendChild(h('div', { cls: 'st-cbody' }, [h('b', { text: c.t }), h('span', { text: c.d })]));
    li.appendChild(btn('', 'st-ib st-star', function () {
      if (c.s) delete c.s; else c.s = 1; changed(); render();
    }, { icn: 'star', 'aria-pressed': String(!!c.s), 'aria-label': 'Star ' + c.t, 'data-k': 'cs-' + c.id }));
    li.appendChild(btn('', 'st-ib', function () {
      editId = c.id; edDraft = { t: c.t, d: c.d }; addOpen = false; formMsg = ''; render(); focusK('ef-t');
    }, { icn: 'edit', 'aria-label': 'Edit ' + c.t, 'data-k': 'ce-' + c.id }));
    var key = 'c:' + c.id, armed = delArm === key;
    li.appendChild(btn(armed ? 'Delete' : '', 'st-ib' + (armed ? ' st-arm' : ''), function () {
      if (delArm !== key) return armDel(key, 'cd-' + c.id);
      clearTimeout(delTimer); delArm = null;
      var j = idxOf(d, c.id); if (j < 0) return;
      delCard(d, j); resetSessions(); changed(); render();
      notify('Card deleted. ' + plural(d.cards.length, 'card') + ' left.');
      var nx = d.cards[Math.min(j, d.cards.length - 1)];
      focusK(nx && root.querySelector('[data-k="cd-' + nx.id + '"]') ? 'cd-' + nx.id : 'cl-q');
    }, { icn: armed ? null : 'trash', 'aria-label': armed ? 'Confirm delete ' + c.t : 'Delete ' + c.t, 'data-k': 'cd-' + c.id }));
    return li;
  }
  function cardForm(d, c) {
    var ed = !!c, dr = ed ? edDraft : draft, p = ed ? 'ef-' : 'cf-';
    var t = h('input', { type: 'text', cls: 'st-in', 'data-k': p + 't', maxlength: String(MAX_STR), placeholder: 'Term',
      'aria-label': 'Term', autocomplete: 'off', value: dr.t });
    var df = h('textarea', { cls: 'st-ta st-ta2', 'data-k': p + 'd', rows: '2', maxlength: String(MAX_STR),
      placeholder: 'Definition', 'aria-label': 'Definition' });
    df.value = dr.d;
    var msg = h('p', { cls: 'st-note', 'aria-live': 'polite', text: ed ? '' : formMsg || 'Enter adds the card. Shift+Enter for a new line.' });
    t.addEventListener('input', function () { dr.t = t.value; });
    df.addEventListener('input', function () { dr.d = df.value; });
    var cancel = function () {
      if (ed) { editId = null; render(); focusK('ce-' + c.id); }
      else { addOpen = false; draft = { t: '', d: '' }; formMsg = ''; render(); focusK('cl-add'); }
    };
    var submit = function () {
      var tv = tidy(t.value), dv = tidy(df.value);
      if (!tv || !dv) { msg.textContent = 'Add both a term and a definition.'; msg.className = 'st-note st-err'; (tv ? df : t).focus(); return; }
      if (ed) {
        var i = idxOf(d, c.id); if (i < 0) return cancel();
        d.cards[i].t = clip(tv, MAX_STR); d.cards[i].d = clip(dv, MAX_STR);
        editId = null; changed(); render(); focusK('ce-' + c.id); notify('Card saved');
        return;
      }
      if (d.cards.length >= MAX_CARDS) { msg.textContent = 'A deck holds up to ' + MAX_CARDS + ' cards.'; msg.className = 'st-note st-err'; return; }
      addCard(d, tv, dv); resetSessions(); draft = { t: '', d: '' };
      formMsg = 'Added “' + clip(tv, 40) + '”. ' + plural(d.cards.length, 'card') + ' in this deck.';
      changed(); render(); focusK('cf-t');
    };
    var keys = function (e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cancel(); }
      else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        if (e.target === t && !tidy(df.value)) df.focus(); else submit();
      }
    };
    t.addEventListener('keydown', keys); df.addEventListener('keydown', keys);
    return h('div', { cls: 'st-cf', role: 'group', 'aria-label': ed ? 'Edit card' : 'New card' }, [t, df, msg,
      h('div', { cls: 'st-pfoot' }, [h('span', { cls: 'st-count' }),
        btn(ed ? 'Cancel' : 'Done', 'btn plain st-sm', cancel, { 'data-k': p + 'x' }),
        btn(ed ? 'Save' : 'Add card', 'btn pri st-sm', submit, { 'data-k': p + 'ok' })])]);
  }
  function fileBase(d) { return d.name.replace(/[\\\/:*?"<>|\u0000-\u001F]+/g, '').trim() || 'deck'; }
  function download(name, text, type) {
    try {
      var url = URL.createObjectURL(new Blob([text], { type: type + ';charset=utf-8' }));
      var a = h('a', { href: url, download: name, hidden: true });
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
      notify('Saved ' + name);
    } catch (e) { notify("Couldn't export this deck."); }
  }
  function copyText(text, n) {
    var ok = function () { notify('Copied ' + plural(n, 'card')); };
    var fallback = function () {
      try {
        var ta = h('textarea', { 'aria-hidden': 'true', style: 'position:fixed;opacity:0;top:0;left:0' });
        ta.value = text; document.body.appendChild(ta); ta.select();
        var r = document.execCommand('copy'); ta.remove(); focusK('ex-copy');
        if (r) ok(); else notify("Couldn't copy. Use Text to download instead.");
      } catch (e) { notify("Couldn't copy. Use Text to download instead."); }
    };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(ok, fallback);
      else fallback();
    } catch (e) { fallback(); }
  }

  // ---------- Review (spaced repetition) ----------
  function rvNext(d) {
    if (rv.cram) return rv.cram.i < rv.cram.order.length ? rv.cram.order[rv.cram.i] : null;
    var now = Date.now(), due = [], lrn = [], ah = [], nw = [], last = rv.last;
    cardPool(d).forEach(function (i) {
      var s = d.srs[i];
      if (!s.reps) nw.push(i);
      else if (s.due <= now) due.push(i);
      else if (s.ivl < 1 && s.due <= now + AHEAD) lrn.push(i);
      else if (rv.ahead && s.due <= rv.ahead && !rv.seen[d.cards[i].id]) ah.push(i);
    });
    var byDue = function (a, b) { return d.srs[a].due - d.srs[b].due; };
    var first = function (a) { a.sort(byDue); return a.length > 1 && a[0] === last ? a[1] : a[0]; };
    var nl = Math.min(nw.length, newLeft(d));
    if (due.length && !(nl && rv.n % 4 === 3)) return first(due);   // mix a new card in every fourth review
    if (nl) return nw[0];
    if (lrn.length && (!ah.length || d.srs[lrn[0]].due <= d.srs[ah[0]].due)) return first(lrn);
    if (ah.length) return first(ah);
    return lrn.length ? first(lrn) : null;
  }
  function reviewView(body) {
    var d = deck();
    if (!rv || rv.id !== d.id) rv = { id: d.id, c: null, shown: false, n: 0, seen: {}, ahead: 0, cram: null, last: null };
    if (rv.c != null && rv.c >= d.cards.length) rv.c = null;
    if (rv.c == null) { rv.c = rvNext(d); rv.shown = false; rv.f = dirFor(d); }
    var cn = counts(d);
    body.appendChild(h('div', { cls: 'st-prog' }, [
      h('div', { cls: 'st-pl' }, [h('span', { text: rv.cram ? 'Cram · schedule unchanged' : rv.ahead ? 'Studying ahead' : 'Review' }),
        h('b', { cls: 'num', text: rv.cram ? 'Card ' + Math.min(rv.cram.i + 1, rv.cram.order.length) + ' of ' + rv.cram.order.length : dueTxt(cn) })])
    ]));
    if (rv.c == null) return caughtUp(body, d);
    var i = rv.c, x = qa(d, i, rv.f), s = d.srs[i];
    var card = h('div', { cls: 'st-q st-rq' }, [h('small', { text: x.ql + (s.reps ? '' : ' · new') }),
      h('span', { cls: 'st-txt' + (x.q.length > 90 ? ' st-long' : ''), text: x.q })]);
    card.appendChild(corner(d, i, function () { return rv.shown ? x.a : x.q; }));
    var live = h('div', { cls: 'st-ans', 'aria-live': 'polite' });
    if (rv.shown) {
      live.appendChild(h('small', { text: x.al }));
      live.appendChild(h('span', { cls: 'st-txt' + (x.a.length > 90 ? ' st-long' : ''), text: x.a }));
    }
    card.appendChild(live);
    body.appendChild(card);
    if (!rv.shown) body.appendChild(btn('Show answer', 'btn pri big', rvShow, { 'data-k': 'rv-show' }));
    else {
      var now = Date.now(), g = h('div', { cls: 'st-grades', role: 'group', 'aria-label': 'How well did you know it?' });
      GRADES.forEach(function (lab, k) {
        var iv = rv.cram ? '' : ivlLabel(s, k + 1, now);
        var b = btn('', 'st-gb st-g' + (k + 1), function () { rvGrade(k + 1); },
          { 'data-k': 'gr-' + (k + 1), 'aria-label': lab + (iv ? ', next in ' + iv : '') + ' (key ' + (k + 1) + ')' });
        b.appendChild(h('b', { text: lab }));
        b.appendChild(h('small', { cls: 'num', 'aria-hidden': 'true', text: iv || String(k + 1) }));
        g.appendChild(b);
      });
      body.appendChild(g);
    }
    body.appendChild(rvTools(d, rv.shown ? '1–4 to grade' : 'Space shows answer'));
  }
  function rvTools(d, hint) {
    var sel = h('select', { cls: 'st-sel', 'data-k': 'np', 'aria-label': 'New cards per day' });
    var vals = [5, 10, 15, 20, 30, 50, 100, 200];
    if (vals.indexOf(d.opt.np) < 0) vals.push(d.opt.np);
    vals.sort(function (a, b) { return a - b; }).forEach(function (v) {
      sel.appendChild(h('option', { value: String(v), text: String(v), selected: v === d.opt.np ? true : null }));
    });
    sel.addEventListener('change', function () {
      var v = parseInt(sel.value, 10); d.opt.np = v >= 0 && v <= 9999 ? v : 20; if (rv && rv.c != null && !rv.shown) rv.c = null;
      changed(); render(); focusK('np');
    });
    return h('div', { cls: 'st-tools' }, [
      h('label', { cls: 'st-ansl' }, [h('span', { text: 'New per day' }), h('span', { cls: 'st-selw' }, [sel])]),
      hint ? h('span', { cls: 'st-hint st-kb', text: hint }) : null
    ]);
  }
  function caughtUp(body, d) {
    var P = cardPool(d), now = Date.now(), next = Infinity, sched_ = 0, nw = 0;
    P.forEach(function (i) { var s = d.srs[i]; if (!s.reps) nw++; else { sched_++; if (s.due > now && s.due < next) next = s.due; } });
    if (rv.cram) {
      body.appendChild(h('div', { cls: 'st-done', 'aria-live': 'polite' }, [h('h3', { text: 'Cram finished' }),
        h('p', { text: 'You went through ' + plural(rv.cram.order.length, 'card') + '. Your review schedule did not change.' }),
        btn('Back to reviews', 'btn pri big', function () { rv = null; render(); focusK(root.querySelector('[data-k="rv-show"]') ? 'rv-show' : 'rv-cram'); }, { 'data-k': 'rv-back' })]));
      return body.appendChild(rvTools(d));
    }
    var p = next < Infinity ? 'Next review in ' + fmtDur(next - now) + '.' : 'No reviews scheduled.';
    if (nw && !newLeft(d)) p += ' Daily limit of ' + plural(d.opt.np, 'new card') + ' reached.';
    var upcoming = rv.ahead ? 0 : P.filter(function (i) { return d.srs[i].reps && d.srs[i].due > now; }).length;
    body.appendChild(h('div', { cls: 'st-done', 'aria-live': 'polite' }, [
      h('h3', { text: 'All caught up' }), h('p', { text: p }),
      upcoming ? btn('Study ahead', 'btn pri big', function () {
        rv.ahead = Math.max(next, now) + DAY; rv.c = null; render(); focusK('rv-show');
      }, { 'data-k': 'rv-ahead' }) : null,
      btn('Cram all cards', 'btn big', function () {
        rv.cram = { order: shuffle(P), i: 0 }; rv.c = null; render(); focusK('rv-show');
      }, { 'data-k': 'rv-cram' })
    ]));
    body.appendChild(rvTools(d));
  }
  function rvShow() {
    if (!rv || rv.c == null || rv.shown) return;
    rv.shown = true; render(); focusK('gr-3');
  }
  function rvGrade(g) {
    var d = deck();
    if (!rv || rv.c == null || !rv.shown) return;
    var i = rv.c, s = d.srs[i];
    if (rv.cram) rv.cram.i++;
    else {
      if (!s.reps) { var k = dayKey(Date.now()); if (d.nd.k !== k) d.nd = { k: k, n: 0 }; d.nd.n++; }
      d.srs[i] = sched(s, g, Date.now());
      if (rv.ahead) rv.seen[d.cards[i].id] = 1;
    }
    rv.n++; rv.last = i; rv.c = null; rv.shown = false;
    changed(); logReview(d, g > 1 ? 1 : 0);
    render();
    if (root.querySelector('[data-k="rv-show"]')) focusK('rv-show');
    else focusK(root.querySelector('[data-k="rv-ahead"]') ? 'rv-ahead' : root.querySelector('[data-k="rv-back"]') ? 'rv-back' : 'rv-cram');
  }

  // ---------- Flashcards ----------
  function fcState() {
    var d = deck();
    if (!fc || fc.id !== d.id || fc.n !== d.cards.length) {
      var P = cardPool(d);
      fc = { id: d.id, n: d.cards.length, base: P, order: P, i: 0, flip: false, shuf: false, dirs: {}, seen: {} };
    }
    if (fc.i >= fc.order.length) fc.i = 0;
    return fc;
  }
  function fcQa() {
    var d = deck(), s = fcState(), ci = s.order[s.i];
    if (!s.dirs[ci]) s.dirs[ci] = dirFor(d);
    return qa(d, ci, s.dirs[ci]);
  }
  function flipSr(x, on) { return on ? ', showing ' + x.al.toLowerCase() + '. Activate to show ' + x.ql.toLowerCase() + '.' : ', activate to show ' + x.al.toLowerCase() + '.'; }
  function cardsView(body) {
    var d = deck(), s = fcState(), ci = s.order[s.i], n = s.order.length, x = fcQa();
    var front = h('span', { cls: 'st-face st-front', 'aria-hidden': String(s.flip) }, [
      h('small', { text: x.ql }), h('span', { cls: 'st-txt' + (x.q.length > 90 ? ' st-long' : ''), text: x.q })]);
    var back = h('span', { cls: 'st-face st-back', 'aria-hidden': String(!s.flip) }, [
      h('small', { text: x.al }), h('span', { cls: 'st-txt' + (x.a.length > 90 ? ' st-long' : ''), text: x.a })]);
    var card = btn('', 'st-flip' + (s.flip ? ' on' : ''), flip, { 'data-k': 'flip', 'aria-label': null });
    card.appendChild(h('span', { cls: 'st-in3' }, [front, back]));
    card.appendChild(h('span', { cls: 'st-sr', text: flipSr(x, s.flip) }));
    body.appendChild(h('div', { cls: 'st-cw' }, [card, corner(d, ci, function () { return fc && fc.flip ? x.a : x.q; })]));

    var bar = h('div', { cls: 'st-bar', 'aria-hidden': 'true' }, [h('i', { style: 'width:' + (100 * (s.i + 1) / n) + '%' })]);
    body.appendChild(h('div', { cls: 'st-nav' }, [
      btn('', 'btn st-sq', function () { go(-1); }, { icn: 'prev', 'aria-label': 'Previous card', disabled: s.i === 0 ? true : null, 'data-k': 'prev' }),
      h('div', { cls: 'st-pos' }, [h('span', { cls: 'num', 'aria-live': 'polite', text: 'Card ' + (s.i + 1) + ' of ' + n }), bar]),
      btn('', 'btn st-sq', function () { go(1); }, { icn: 'next', 'aria-label': 'Next card', disabled: s.i >= n - 1 ? true : null, 'data-k': 'next' })
    ]));
    body.appendChild(h('div', { cls: 'st-tools' }, [
      btn('Shuffle', 'btn st-sm', function () {
        s.shuf = !s.shuf; s.order = s.shuf ? shuffle(s.base) : s.base; s.i = 0; s.flip = false; render();
        notify(s.shuf ? 'Shuffled' : 'Back in order');
      }, { icn: 'shuffle', 'aria-pressed': String(s.shuf), 'data-k': 'shuf', disabled: n < 2 ? true : null }),
      h('span', { cls: 'st-hint st-kb', text: 'Space flips, arrows move' })
    ]));
  }
  function flip() {
    if (!fc) return;
    fc.flip = !fc.flip;
    var d = deck(), c = d.cards[fc.order[fc.i]];
    if (fc.flip && c && !fc.seen[c.id]) { fc.seen[c.id] = 1; logReview(d, null); }
    var el = root && root.querySelector('.st-flip');
    if (!el) return render();
    el.classList.toggle('on', fc.flip);
    el.querySelector('.st-front').setAttribute('aria-hidden', String(fc.flip));
    el.querySelector('.st-back').setAttribute('aria-hidden', String(!fc.flip));
    el.querySelector('.st-sr').textContent = flipSr(fcQa(), fc.flip);
  }
  function go(dir) {
    var s = fcState(), j = s.i + dir;
    if (j < 0 || j >= s.order.length) return false;
    s.i = j; s.flip = false; render(); return true;
  }

  // ---------- multiple choice helpers ----------
  function choices(d, ci, f) {
    var right = d.cards[ci][f], seen = Object.create(null), pool = [];
    seen[right] = 1;
    shuffle(range(d.cards.length)).forEach(function (k) {
      if (k === ci || seen[d.cards[k][f]] || pool.length >= 3) return;
      seen[d.cards[k][f]] = 1; pool.push(k);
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
      b.appendChild(h('span', { cls: 'st-ot', text: d.cards[k][q.f] }));
      if (q.picked != null && (k === q.c || k === q.picked))
        b.appendChild(h('span', { cls: 'st-sr', text: k === q.c ? ' (correct answer)' : ' (your answer)' }));
      ul.appendChild(b);
    });
    return ul;
  }
  function prompt(text, label, d, i) {
    var e = h('div', { cls: 'st-q' }, [h('small', { text: label }), h('span', { cls: 'st-txt' + (text.length > 90 ? ' st-long' : ''), text: text })]);
    if (d) e.appendChild(corner(d, i, function () { return text; }));
    return e;
  }
  function mastery(body, d, arr) {
    var P = cardPool(d), n = P.length, m = P.filter(function (i) { return arr[i] >= 2; }).length, pct = Math.round(100 * m / n);
    body.appendChild(h('div', { cls: 'st-prog' }, [
      h('div', { cls: 'st-pl' }, [h('span', { text: 'Mastered' }), h('b', { cls: 'num', 'aria-live': 'polite', text: m + ' of ' + n + ' · ' + pct + '%' })]),
      h('div', { cls: 'st-bar st-g', 'aria-hidden': 'true' }, [h('i', { style: 'width:' + pct + '%' })])
    ]));
    return n;
  }
  function nextFrom(d, arr, last) {
    var pool = cardPool(d).filter(function (i) { return arr[i] < 2; });
    if (!pool.length) return null;
    if (pool.length > 1 && last != null) pool = pool.filter(function (i) { return i !== last; });
    var batch = pool.slice(0, 7);          // work through a small batch at a time, like Quizlet rounds
    return batch[Math.floor(Math.random() * batch.length)];
  }

  // ---------- Learn ----------
  function learnNext(d) {
    var c = nextFrom(d, d.stats.reps, ln && ln.c);
    if (c == null) return null;
    var f = dirFor(d);
    return { id: d.id, c: c, f: f, opts: choices(d, c, f), picked: null };
  }
  function learnView(body) {
    var d = deck();
    if (!ln || ln.id !== d.id || ln.c >= d.cards.length) ln = learnNext(d);
    var n = mastery(body, d, d.stats.reps);
    if (!ln) {
      body.appendChild(h('div', { cls: 'st-done' }, [
        h('h3', { text: 'You know every card' }),
        h('p', { text: (n === 1 ? 'Your card is' : 'All ' + n + ' cards are') + ' mastered. Test yourself, or start learning again.' }),
        btn('Take a test', 'btn pri big', function () { ui.mode = 'test'; ts = null; save(); render(); focusK('opt-0'); }, { 'data-k': 'ln-test' }),
        btn('Start over', 'btn big', function () {
          cardPool(d).forEach(function (i) { d.stats.reps[i] = 0; }); ln = null; changed(); render(); focusK('opt-0');
        }, { 'data-k': 'ln-reset' })
      ]));
      return;
    }
    var q = ln, x = qa(d, q.c, q.f), reps = d.stats.reps[q.c];
    body.appendChild(prompt(x.q, reps === 1 ? x.ql + ' · one more to master' : x.ql, d, q.c));
    if (q.opts.length < 2) body.appendChild(h('p', { cls: 'st-note', text: 'Add more cards to get more answer choices.' }));
    body.appendChild(optionList(d, q, learnPick, 'Choose the ' + x.al.toLowerCase()));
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
    changed(); logReview(d, k === ln.c ? 1 : 0); render(); focusK('ln-cont');
  }
  function learnContinue() {
    var d = deck(); if (!ln || ln.picked == null) return;
    ln = learnNext(d);
    render(); focusK(ln ? 'opt-0' : 'ln-test');
  }

  // ---------- Write ----------
  function writeNext(d) {
    var c = nextFrom(d, d.stats.wr, wt && wt.c);
    return { id: d.id, c: c, f: c == null ? 'd' : dirFor(d), miss: false, typed: '', msg: wt && wt.msg, lt: 0, before: 0 };
  }
  function writeView(body) {
    var d = deck();
    if (!wt || wt.id !== d.id || (wt.c != null && wt.c >= d.cards.length)) { wt = null; wt = writeNext(d); }
    var n = mastery(body, d, d.stats.wr);
    if (wt.c == null) {
      body.appendChild(h('div', { cls: 'st-done' }, [
        h('h3', { text: 'You can write every card' }),
        h('p', { text: (n === 1 ? 'Your card is' : 'All ' + n + ' cards are') + ' mastered in Write.' }),
        btn('Start over', 'btn pri big', function () {
          cardPool(d).forEach(function (i) { d.stats.wr[i] = 0; }); wt = null; changed(); render(); focusK('wr-in');
        }, { 'data-k': 'wr-reset' })
      ]));
      return;
    }
    var x = qa(d, wt.c, wt.f);
    body.appendChild(prompt(x.q, d.stats.wr[wt.c] === 1 ? x.ql + ' · one more to master' : x.ql, d, wt.c));
    var inp = h('input', { type: 'text', cls: 'st-in st-win' + (wt.miss ? ' st-bad' : ''), 'data-k': 'wr-in', maxlength: String(MAX_STR),
      placeholder: 'Type the ' + x.al.toLowerCase(), 'aria-label': 'Your answer: ' + x.al.toLowerCase(),
      autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', readonly: wt.miss ? true : null });
    inp.value = wt.miss ? wt.typed : '';
    inp.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' || e.isComposing) return;
      e.preventDefault();
      if (wt.miss) writeContinue(); else if (inp.value.trim()) writeSubmit(inp.value);
    });
    body.appendChild(inp);
    var fb = h('div', { cls: 'st-fb', 'aria-live': 'assertive' });
    if (wt.miss) {
      fb.className = 'st-fb st-fbad';
      fb.appendChild(h('b', { text: wt.typed ? 'Not quite' : 'Here’s the answer' }));
      body.appendChild(fb);
      body.appendChild(h('div', { cls: 'st-right' }, [h('em', { text: 'Correct ' + x.al.toLowerCase() }), h('span', { text: x.a })]));
      body.appendChild(h('div', { cls: 'st-two' }, [
        wt.typed ? btn('I was right', 'btn big', writeOverride, { 'data-k': 'wr-ok' }) : null,
        btn('Continue', 'btn pri big', writeContinue, { 'data-k': 'wr-cont' })]));
    } else {
      if (wt.msg) {
        fb.className = 'st-fb st-fok';
        fb.appendChild(h('b', { text: 'Correct' }));
        if (wt.msg !== true) fb.appendChild(h('span', { text: 'Exact answer: ' + wt.msg }));
      }
      body.appendChild(fb);
      body.appendChild(h('div', { cls: 'st-two' }, [
        btn('Don’t know', 'btn big', function () { writeSubmit(''); }, { 'data-k': 'wr-skip' }),
        btn('Check', 'btn pri big', function () {
          var v = root.querySelector('[data-k="wr-in"]'); if (v && v.value.trim()) writeSubmit(v.value); else focusK('wr-in');
        }, { 'data-k': 'wr-check' })]));
      body.appendChild(h('p', { cls: 'st-note', text: 'Case, punctuation and small typos are forgiven.' }));
    }
  }
  function writeSubmit(v) {
    var d = deck(); if (!wt || wt.c == null || wt.miss) return;
    var x = qa(d, wt.c, wt.f), ok = !!v && check(v, x.a), r = d.stats.wr[wt.c];
    wt.before = r;
    d.stats.wr[wt.c] = ok ? Math.min(2, r + 1) : Math.max(0, r - 1);
    changed(); wt.lt = logReview(d, ok ? 1 : 0);
    if (ok) {
      wt.msg = norm(v) === norm(x.a) && v.trim() === x.a ? true : x.a;
      wt = writeNext(d); render(); focusK(wt.c == null ? 'wr-reset' : 'wr-in');
    } else {
      wt.miss = true; wt.typed = clip(v, MAX_STR); wt.msg = null; render(); focusK('wr-cont');
    }
  }
  function writeOverride() {
    var d = deck(); if (!wt || !wt.miss) return;
    d.stats.wr[wt.c] = Math.min(2, wt.before + 1);
    changed(); logFix(d, wt.lt);
    wt.msg = true; wt.miss = false; wt = writeNext(d); render(); focusK(wt.c == null ? 'wr-reset' : 'wr-in');
  }
  function writeContinue() {
    var d = deck(); if (!wt || !wt.miss) return;
    wt.msg = null; wt.miss = false; wt = writeNext(d); render(); focusK(wt.c == null ? 'wr-reset' : 'wr-in');
  }

  // ---------- Match ----------
  function newMatch(d) {
    var seenT = Object.create(null), seenD = Object.create(null), picks = [];
    shuffle(cardPool(d)).forEach(function (k) {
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
  function newTest(d) { return { id: d.id, n: d.cards.length, order: shuffle(cardPool(d)), i: 0, ans: [], q: null }; }
  function testView(body) {
    var d = deck();
    if (!ts || ts.id !== d.id || ts.n !== d.cards.length) ts = newTest(d);
    var n = ts.order.length;
    if (ts.i >= n) return testSummary(body, d);
    if (!ts.q || ts.q.c !== ts.order[ts.i]) { var f = dirFor(d); ts.q = { c: ts.order[ts.i], f: f, opts: choices(d, ts.order[ts.i], f), picked: null }; }
    var x = qa(d, ts.q.c, ts.q.f);
    body.appendChild(h('div', { cls: 'st-prog' }, [
      h('div', { cls: 'st-pl' }, [h('span', { text: 'Test' }), h('b', { cls: 'num', 'aria-live': 'polite', text: 'Question ' + (ts.i + 1) + ' of ' + n })]),
      h('div', { cls: 'st-bar', 'aria-hidden': 'true' }, [h('i', { style: 'width:' + (100 * ts.i / n) + '%' })])
    ]));
    body.appendChild(prompt(x.q, x.ql, d, ts.q.c));
    body.appendChild(optionList(d, ts.q, testPick, 'Choose the ' + x.al.toLowerCase()));
    body.appendChild(h('p', { cls: 'st-note', text: 'Answers are scored at the end.' }));
  }
  function testPick(k) {
    if (!ts || !ts.q) return;
    var d = deck();
    ts.ans.push({ c: ts.q.c, k: k, f: ts.q.f });
    logReview(d, k === ts.q.c ? 1 : 0);
    ts.i++; ts.q = null;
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
        var x = qa(d, a.c, a.f);
        ul.appendChild(h('li', {}, [
          h('b', { text: x.q }),
          h('span', { cls: 'st-r' }, [h('em', { text: 'Answer' }), x.a]),
          h('span', { cls: 'st-w' }, [h('em', { text: 'You chose' }), d.cards[a.k][a.f]])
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
    var d = deck(); if (!d || listOpen || !cardPool(d).length) return false;
    var onCtl = tag === 'BUTTON' || tag === 'A';
    var k = e.key, done = false, sp = k === ' ' || k === 'Spacebar';
    if (ui.mode === 'cards') {
      if (sp && !onCtl) { flip(); done = true; }
      else if (k === 'ArrowLeft') { go(-1); done = true; }
      else if (k === 'ArrowRight') { go(1); done = true; }
    } else if (ui.mode === 'review' && rv && rv.c != null) {
      if (!rv.shown && ((sp || k === 'Enter') && !onCtl)) { rvShow(); done = true; }
      else if (rv.shown && /^[1-4]$/.test(k)) { rvGrade(+k); done = true; }
    } else if (ui.mode === 'learn' && ln) {
      if (ln.picked == null && /^[1-4]$/.test(k) && ln.opts[+k - 1] != null) { learnPick(ln.opts[+k - 1]); done = true; }
      else if (ln.picked != null && (k === 'ArrowRight' || (k === 'Enter' && !onCtl))) { learnContinue(); done = true; }
    } else if (ui.mode === 'write' && wt && wt.c != null) {
      if (wt.miss && k === 'Enter' && !onCtl) { writeContinue(); done = true; }
      else if (!wt.miss && k === 'Enter' && !onCtl) { focusK('wr-in'); done = true; }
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
    '.st-streak{color:var(--orange);font-weight:600;white-space:nowrap}',
    '.st-note{margin:0;font-size:13px;line-height:1.4;color:var(--ink2)}',
    '.st-note.st-err{color:var(--red);font-weight:500}',
    '.st-busy::before{content:"";display:inline-block;width:12px;height:12px;margin-right:8px;vertical-align:-1px;border-radius:50%;border:2px solid var(--fill);border-top-color:var(--blue);animation:st-spin .8s linear infinite}',
    '@keyframes st-spin{to{transform:rotate(360deg)}}',
    '.st-center{text-align:center}',
    '.st-status{margin:0;font-size:13px;color:var(--ink2);text-align:center}',
    /* head */
    '.st-head{display:flex;align-items:center;gap:8px}',
    '.st-ht{flex:1;min-width:0}',
    '.st-ht h3{margin:0;font-size:20px;font-weight:700;letter-spacing:-.02em;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.st-head .btn{min-height:36px;padding:0 14px;border-radius:18px;font-size:15px}',
    '.st-head .st-hb{width:36px;padding:0;flex:none}',
    /* deck list */
    '.st-decks{display:flex;flex-direction:column;gap:12px}',
    '.st-list,.st-clist{list-style:none;margin:0;padding:0;background:var(--s1);border-radius:18px;overflow:hidden}',
    '.st-row{display:flex;align-items:center;gap:2px;min-height:56px;padding:4px 6px 4px 10px;position:relative}',
    '.st-row+.st-row::before,.st-crow+.st-crow::before{content:"";position:absolute;top:0;left:40px;right:0;height:.5px;background:var(--sep)}',
    '.st-crow+.st-crow::before{left:14px}',
    '.st-tick{width:24px;flex:none;color:var(--blue);display:grid;place-items:center}',
    '.st-tick svg{width:18px;height:18px;stroke-width:2.6}',
    '.st-pick{flex:1;min-width:0;display:flex;flex-direction:column;align-items:flex-start;gap:1px;border:0;background:none;padding:8px 6px;text-align:left;border-radius:10px}',
    '.st-pick b{font-size:15px;font-weight:600;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.st-pick span{font-size:13px;color:var(--ink2)}',
    '.st-ib{flex:none;min-width:40px;height:40px;border:0;border-radius:10px;background:none;color:var(--ink2);display:grid;place-items:center;font-size:14px;font-weight:600;padding:0 10px}',
    '.st-ib svg{width:18px;height:18px}',
    '@media (hover:hover){.st-ib:hover,.st-cb:hover{background:var(--fill2);color:var(--ink)}}',
    '.st-ib.st-arm{background:var(--red);color:#fff}',
    '.st-row .st-in{margin:6px 4px 6px 30px}',
    '.st-in{flex:1;width:100%;height:42px;border:0;border-radius:11px;background:var(--fill);padding:0 12px;font-size:16px;color:var(--ink);font-family:inherit}',
    '.st-ta{width:100%;min-height:150px;resize:vertical;border:0;border-radius:12px;background:var(--fill);padding:10px 12px;font:15px/1.45 var(--font);color:var(--ink)}',
    '.st-ta.st-ta2{min-height:66px;font-size:16px}',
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
    '.st-newb{align-self:center;min-height:32px}',
    '.st-paste{display:flex;flex-direction:column;gap:8px;margin-top:2px;text-align:left}',
    '.st-paste .st-in,.st-cf .st-in{flex:none}',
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
    /* segmented + options */
    '.st-seg{margin-top:2px}',
    '.st-seg button{padding:0 2px;font-size:12.5px}',
    '.st-body{display:flex;flex-direction:column;gap:12px}',
    '.st-orow{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:-2px 0}',
    '.st-chip{display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 12px 0 9px;border:0;border-radius:16px;background:var(--fill);color:var(--ink);font-size:13px;font-weight:600;transition:background .2s}',
    '.st-chip svg{width:16px;height:16px}',
    '.st-chip[aria-pressed=true]{background:color-mix(in srgb,var(--yellow) 26%,var(--s1));box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--yellow) 60%,transparent)}',
    '.st-star[aria-pressed=true] svg{fill:var(--yellow);stroke:color-mix(in srgb,var(--yellow) 65%,var(--orange))}',
    '.st-ansl{display:inline-flex;align-items:center;gap:8px;font-size:13px;color:var(--ink2)}',
    '.st-selw{position:relative;display:inline-block}',
    '.st-selw::after{content:"";position:absolute;right:11px;top:50%;width:6px;height:6px;margin-top:-5px;border-right:2px solid var(--ink2);border-bottom:2px solid var(--ink2);transform:rotate(45deg);pointer-events:none}',
    '.st-sel{height:32px;border:0;border-radius:9px;background:var(--fill);color:var(--ink);font:600 13px var(--font);padding:0 28px 0 11px;-webkit-appearance:none;appearance:none;cursor:pointer}',
    '.st-sel option{color:initial}',
    /* flashcard */
    '.st-cw{position:relative}',
    '.st-flip{display:block;width:100%;height:240px;padding:0;border:0;background:none;perspective:1400px;border-radius:18px;text-align:center;color:var(--ink)}',
    '.st-in3{display:block;position:relative;width:100%;height:100%;transform-style:preserve-3d;transition:transform .6s var(--ease)}',
    '.st-flip.on .st-in3{transform:rotateY(180deg)}',
    '.st-face{position:absolute;inset:0;display:flex;flex-direction:column;padding:38px 22px 26px;border-radius:18px;background:var(--s1);overflow:auto;-webkit-backface-visibility:hidden;backface-visibility:hidden;box-shadow:0 1px 2px rgba(0,0,0,.1),0 10px 30px rgba(0,0,0,.14);scrollbar-width:thin}',
    '.st-back{transform:rotateY(180deg)}',
    '.st-face small,.st-q small{position:absolute;top:14px;left:18px;font-size:12px;font-weight:600;color:var(--ink2);letter-spacing:.01em}',
    '.st-back small{color:var(--blue)}',
    '.st-corner{position:absolute;top:5px;right:6px;display:flex;gap:0;z-index:2}',
    '.st-cb{width:36px;height:36px;border:0;border-radius:18px;background:none;color:var(--ink3);display:grid;place-items:center;padding:0}',
    '.st-cb svg{width:19px;height:19px}',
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
    '.st-rq{min-height:200px}',
    '.st-ans:empty{display:none}',
    '.st-ans{display:flex;flex-direction:column;gap:6px;margin-top:18px;padding-top:14px;border-top:.5px solid var(--sep)}',
    '.st-q .st-ans small{position:static;color:var(--blue)}',
    '.st-ans .st-txt{margin:0}',
    '.st-opts{display:flex;flex-direction:column;gap:8px}',
    '.st-opt{display:flex;align-items:flex-start;gap:12px;width:100%;min-height:52px;padding:13px 14px;border:0;border-radius:14px;background:var(--s1);color:var(--ink);text-align:left;font-size:15px;line-height:1.35;box-shadow:inset 0 0 0 1px var(--sep);transition:background .2s,box-shadow .2s,transform .15s var(--ease)}',
    '.st-opt:not(:disabled):active,.st-gb:active{transform:scale(.98)}',
    '@media (hover:hover){.st-opt:not(:disabled):hover,.st-gb:hover{background:color-mix(in srgb,var(--blue) 8%,var(--s1))}}',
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
    /* review grades */
    '.st-grades{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}',
    '.st-gb{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;min-height:58px;padding:6px 2px;border:0;border-radius:14px;background:var(--s1);box-shadow:inset 0 0 0 1px var(--sep);color:var(--c);transition:background .2s,transform .15s var(--ease)}',
    '.st-gb b{font-size:15px;font-weight:650}',
    '.st-gb small{font-size:12px;font-weight:500;color:var(--ink2)}',
    '.st-g1{--c:var(--red)}.st-g2{--c:var(--orange)}.st-g3{--c:var(--green)}.st-g4{--c:var(--blue)}',
    /* write */
    '.st-win{flex:none;height:50px;font-size:17px;border-radius:14px;padding:0 14px}',
    '.st-win:focus-visible{border-radius:14px}',
    '.st-right{display:flex;flex-direction:column;gap:2px;padding:12px 14px;border-radius:14px;background:color-mix(in srgb,var(--green) 14%,var(--s1));box-shadow:inset 0 0 0 1.5px var(--green);font-size:16px;font-weight:600;overflow-wrap:anywhere;white-space:pre-line}',
    '.st-right em{font-style:normal;font-size:12px;font-weight:600;color:var(--green)}',
    '.st-two{display:flex;gap:8px}.st-two .btn{flex:1;width:auto}',
    /* card list */
    '.st-lv{display:flex;flex-direction:column;gap:10px}',
    '.st-lbar{display:flex;align-items:center;gap:8px}',
    '.st-search{height:36px;border-radius:10px;font-size:15px}',
    '.st-search:focus-visible{border-radius:10px}',
    '.st-lv>.st-count{margin:0 4px -4px}',
    '.st-crow{display:flex;align-items:flex-start;gap:0;padding:6px 4px 6px 14px;position:relative}',
    '.st-cbody{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px;padding:4px 6px 4px 0;font-size:15px;line-height:1.35;overflow-wrap:anywhere}',
    '.st-cbody b{font-weight:600}',
    '.st-cbody span{font-size:14px;color:var(--ink2);white-space:pre-line;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}',
    '.st-crow .st-ib{min-width:36px;height:36px;padding:0 8px}',
    '.st-crow .st-cf{flex:1;padding:6px 10px 6px 0;background:none}',
    '.st-cf{display:flex;flex-direction:column;gap:8px;padding:12px;border-radius:18px;background:var(--s1)}',
    '.st-exp{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.st-exp .st-hint{flex:1}',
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
    '@media (prefers-reduced-motion:reduce){.st-in3,.st-tile,.st-opt,.st-gb,.st-chip,.st-bar i{transition:none!important}.st-tile.st-bad{animation:none}.st-busy::before{animation:none}}',
    '@media (max-width:380px){.st-tile{min-height:84px;font-size:12.5px}.st-flip{height:220px}.st-txt{font-size:20px}}'
  ].join('\n');
  function injectCss() {
    if (document.getElementById('studycss')) return;
    var s = document.createElement('style'); s.id = 'studycss'; s.textContent = CSS;
    document.head.appendChild(s);
  }

  // ---------- public ----------
  // Backup restore: sanitize + merge incoming decks / study log / ui state into storage. Returns counts, never throws.
  function importAll(o) {
    var r = { decks: 0, reviews: 0 };
    try {
      if (!o || typeof o !== 'object') return r;
      if (Array.isArray(o.decks)) {
        var cur = load(), inc = sanitize(o.decks.slice(0, 200)), pos = Object.create(null), revs = function (d) {
          return d.srs.reduce(function (n, s) { return n + (s && s.reps ? s.reps : 0); }, 0);
        };
        cur.forEach(function (d, i) { pos[d.id] = i; });
        inc.forEach(function (d) {
          if (d.id in pos) {
            var c = cur[pos[d.id]], a = revs(d), b = revs(c);
            if (a > b || (a === b && d.at > c.at)) { cur[pos[d.id]] = d; r.decks++; }   // whole-deck replacement keeps cards/srs/stats aligned
          } else if (cur.length < MAX_DECKS) { pos[d.id] = cur.length; cur.push(d); r.decks++; }
        });
        if (r.decks) localStorage.setItem(KEY, serial(cur));
      }
      if (Array.isArray(o.studylog)) {
        var L = loadLog(), seen = Object.create(null), add = 0;
        L.forEach(function (e) { seen[e[0] + '|' + e[1]] = 1; });
        o.studylog.slice(-20000).forEach(function (e) {
          if (Array.isArray(e) && typeof e[0] === 'number' && isFinite(e[0]) && typeof e[1] === 'string' && (e[2] === 0 || e[2] === 1 || e[2] === null)) {
            var k = e[0] + '|' + e[1].slice(0, 64);
            if (!seen[k]) { seen[k] = 1; L.push([e[0], e[1].slice(0, 64), e[2]]); add++; }
          }
        });
        if (add) { L.sort(function (a, b) { return a[0] - b[0]; }); saveLog(L); r.reviews = add; }
      }
      if (o.study && typeof o.study === 'object' && !Array.isArray(o.study) && localStorage.getItem(UIKEY) == null) {
        var u = {};
        if (typeof o.study.cur === 'string' && o.study.cur.length < 64) u.cur = o.study.cur;
        if (MODES.some(function (m) { return m[0] === o.study.mode; })) u.mode = o.study.mode;
        if (Object.keys(u).length) localStorage.setItem(UIKEY, JSON.stringify(u));
      }
    } catch (e) {}
    return r;
  }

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
    try { if (decks.length && localStorage.getItem(KEY) !== serial()) save(); } catch (e) {}   // migrate/repair silently
    showDecks = pasteOpen = newOpen = listOpen = addOpen = false; renaming = delArm = editId = null; busy = importErr = listQ = formMsg = '';
    draft = { t: '', d: '' };
    resetSessions();
    render();
  }
  // ---------- descent recall round (cabin.js): due cards reviewed outside the Study view ----------
  // pick(n, {deck:'cur'|'all'|[ids], mix}) -> [{deck, card, name, q, ql, a, al}] most overdue first. mix interleaves decks
  // (round robin); otherwise one deck at a time, the deck with the most due cards first. Only cards already in review.
  function pick(n, o) {
    o = o || {}; n = Math.max(0, Math.min(50, Math.floor(+n) || 0));
    var ds = load(), now = Date.now(), out = [], u = loadUi(), w = o.deck;
    var cur = typeof u.cur === 'string' && ds.some(function (d) { return d.id === u.cur; }) ? u.cur : ds[0] && ds[0].id;
    var per = ds.filter(function (d) { return w === 'all' || (Array.isArray(w) ? w.indexOf(d.id) >= 0 : d.id === cur); }).map(function (d) {
      var a = cardPool(d).filter(function (i) { var s = d.srs[i]; return s.reps > 0 && s.due <= now; });
      a.sort(function (x, y) { return d.srs[x].due - d.srs[y].due; });
      return { d: d, a: a };
    }).filter(function (x) { return x.a.length; });
    if (!o.mix) per.sort(function (x, y) { return y.a.length - x.a.length; });
    var take = function (x) {
      var i = x.a.shift(), c = qa(x.d, i, dirFor(x.d));
      out.push({ deck: x.d.id, card: x.d.cards[i].id, name: x.d.name, q: c.q, ql: c.ql, a: c.a, al: c.al });
    };
    if (o.mix) { while (out.length < n && per.some(function (x) { return x.a.length; })) per.forEach(function (x) { if (x.a.length && out.length < n) take(x); }); }
    else per.forEach(function (x) { while (x.a.length && out.length < n) take(x); });
    return out;
  }
  // grade(deckId, cardId, 1..4): the same SM-2 step and review log as the Review mode. Returns true when saved.
  function grade(deckId, cardId, g) {
    g = Math.round(+g); if (!(g >= 1 && g <= 4)) return false;
    var ds = load(), d = null, i;
    for (var k = 0; k < ds.length; k++) if (ds[k].id === deckId) { d = ds[k]; break; }
    if (!d || (i = idxOf(d, cardId)) < 0) return false;
    var s = d.srs[i];
    if (!s.reps) { var dk = dayKey(Date.now()); if (d.nd.k !== dk) d.nd = { k: dk, n: 0 }; d.nd.n++; }
    d.srs[i] = sched(s, g, Date.now());
    try { localStorage.setItem(KEY, serial(ds)); } catch (e) { return false; }
    if (root) { decks = ds; rv = null; }
    logReview(d, g > 1 ? 1 : 0);
    return true;
  }

  function unmount() {
    stopTick(); clearTimeout(delTimer); clearTimeout(statusTimer);
    if (canSpeak) try { window.speechSynthesis.cancel(); } catch (e) {}
    if (fileInput && fileInput.parentNode) fileInput.parentNode.removeChild(fileInput);
    if (root) root.textContent = '';
    root = null; opts = {};
  }

  window.STUDY = {
    mount: mount, unmount: unmount, handleKey: handleKey,
    dueCount: dueCount, stats: stats, streak: streak, pick: pick, grade: grade,
    _parseItems: parseItems, _parseText: parseText, _parseFile: parseFile, _sanitize: sanitize, importAll: importAll,
    _toCsv: toCsv, _toTsv: toTsv, _sched: sched, _check: check
  };
})();
