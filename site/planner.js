/* Flight Timer — Planner (tasks, courses, exams) and the in-session scratch pad.
 * window.PLAN = {
 *   mount(el, opts)          render the Planner into el. opts: {toast(msg), onChange(), onFocus(taskTitle)}
 *   unmount()                stop timers and clear the container
 *   handleKey(e)             call from the app's keydown listener; returns true if handled ("n" = new task)
 *   upcoming(n=5)            open items sorted by due (overdue first, undated last):
 *                            [{id, title, course, due, kind}]  course is the course name or '' ; never throws
 *   complete(id)             mark a task done; returns true if it was open
 *   mountScratch(el, sid)    compact scratch pad for focus session sid
 *   unmountScratch()
 *   scratch(sid)             open scratch items as strings
 *   scratchToTasks(sid)      open scratch items -> undated Planner tasks; removes them; returns count
 *   importAll({plan,scratch})   sanitize + merge a backup into storage -> {tasks, courses, scratch}
 *   _sanitize(raw), _sanitizeScratch(raw), _dueText(due, now), _bucket(due, now)   pure helpers for tests
 * }
 * Storage: 'ft2.plan'    = {v:1, tasks:[{id,title,course,due,note,kind,done,at}], courses:[{id,name,color}]}
 *          'ft2.scratch' = {[sessionId]: [{t, done}]}   (20 most recent sessions, insertion order = recency)
 * No dependencies. All user text is written with textContent; innerHTML is used only for static SVG icons.
 */
(function () {
  'use strict';

  var KEY = 'ft2.plan', SKEY = 'ft2.scratch';
  var MAX_TASKS = 2000, MAX_COURSES = 50, MAX_STR = 500, MAX_TITLE = 200, MAX_NAME = 60;
  var MAX_SESS = 20, MAX_SCRATCH = 200;
  var MIN = 6e4, HOUR = 36e5, DAY = 864e5, DONE_KEEP = 30 * DAY, UNDO_MS = 5000;
  var KINDS = [['assignment', 'Assignment'], ['exam', 'Exam'], ['reading', 'Reading'], ['other', 'Other']];
  var COLORS = [['blue', 'Blue'], ['green', 'Green'], ['orange', 'Orange'], ['red', 'Red'],
    ['purple', 'Purple'], ['teal', 'Teal'], ['pink', 'Pink'], ['indigo', 'Indigo']];
  var GROUPS = [['over', 'Overdue'], ['today', 'Today'], ['tom', 'Tomorrow'], ['week', 'This week'], ['later', 'Later'], ['none', 'No date']];

  var ICON = {
    plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
    check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>',
    trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
    x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    chev: '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>',
    plane: '<svg viewBox="0 0 24 24"><path d="M21 15.5v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0v5l-8 5v2l8-2.5V18l-2 1.5V21l3.5-1 3.5 1v-1.5L13 18v-5z"/></svg>',
    list: '<svg viewBox="0 0 48 48"><rect x="8" y="7" width="32" height="36" rx="6"/><path d="M15 18l3 3 5-5M15 30l3 3 5-5M28 19h6M28 31h6"/></svg>'
  };

  // ---------- pure helpers ----------
  function clip(s, n) {
    s = String(s == null ? '' : s);
    return s.length > n ? s.slice(0, n) : s;
  }
  function line(s, n) { return clip(String(s == null ? '' : s).replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim(), n); }
  function text(s, n) { return clip(String(s == null ? '' : s).replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, ' ').trim(), n); }
  function uid(p) { return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function okId(x) { return typeof x === 'string' && /^[\w-]{1,64}$/.test(x); }
  function okMs(x) { return typeof x === 'number' && isFinite(x) && x > 0 && x < 8.64e15; }
  function hasKind(k) { return KINDS.some(function (x) { return x[0] === k; }); }
  function hasColor(c) { return COLORS.some(function (x) { return x[0] === c; }); }
  function kindLabel(k) { for (var i = 0; i < KINDS.length; i++) if (KINDS[i][0] === k) return KINDS[i][1]; return 'Other'; }
  function colorLabel(c) { for (var i = 0; i < COLORS.length; i++) if (COLORS[i][0] === c) return COLORS[i][1]; return ''; }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }
  function quote(s) { return '“' + s + '”'; }

  function sanitize(raw, now) {
    now = now || Date.now();
    var out = { v: 1, tasks: [], courses: [] };
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    var seen = {}, cids = {};
    if (Array.isArray(raw.courses)) {
      for (var i = 0; i < raw.courses.length && out.courses.length < MAX_COURSES; i++) {
        var c = raw.courses[i];
        if (!c || typeof c !== 'object') continue;
        var name = typeof c.name === 'string' ? line(c.name, MAX_NAME) : '';
        if (!name) continue;
        var cid = okId(c.id) && !seen[c.id] ? c.id : uid('c');
        seen[cid] = cids[cid] = 1;
        out.courses.push({ id: cid, name: name, color: hasColor(c.color) ? c.color : COLORS[out.courses.length % COLORS.length][0] });
      }
    }
    if (Array.isArray(raw.tasks)) {
      for (var j = 0; j < raw.tasks.length && out.tasks.length < MAX_TASKS; j++) {
        var t = raw.tasks[j];
        if (!t || typeof t !== 'object') continue;
        var title = typeof t.title === 'string' ? line(t.title, MAX_TITLE) : '';
        if (!title) continue;
        var done = okMs(t.done) ? t.done : (t.done === true ? now : null);
        if (done && now - done > DONE_KEEP) continue;               // finished more than 30 days ago
        var id = okId(t.id) && !seen[t.id] ? t.id : uid('t');
        seen[id] = 1;
        out.tasks.push({
          id: id, title: title,
          course: typeof t.course === 'string' && cids[t.course] ? t.course : null,
          due: okMs(t.due) ? Math.round(t.due) : null,
          note: typeof t.note === 'string' ? text(t.note, MAX_STR) : '',
          kind: hasKind(t.kind) ? t.kind : 'assignment',
          done: done, at: okMs(t.at) ? t.at : now
        });
      }
    }
    return out;
  }

  function sanitizeScratch(raw) {
    var out = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    var keys = Object.keys(raw).filter(function (k) { return k && k !== '__proto__' && k.length <= 100 && Array.isArray(raw[k]); });
    keys.slice(-MAX_SESS).forEach(function (k) {
      var list = [];
      raw[k].forEach(function (x) {
        if (list.length >= MAX_SCRATCH || !x || typeof x !== 'object' || typeof x.t !== 'string') return;
        var t = line(x.t, MAX_STR);
        if (t) list.push({ t: t, done: x.done === true });
      });
      if (list.length) out[k] = list;
    });
    return out;
  }

  // ---------- dates ----------
  function dayStart(ms) { var d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); }
  function dayDiff(a, b) { return Math.round((dayStart(b) - dayStart(a)) / DAY); }
  function isEod(ms) { var d = new Date(ms); return d.getHours() === 23 && d.getMinutes() === 59; }
  function fmtTime(ms) {
    try { return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }
    catch (e) { var d = new Date(ms); return d.getHours() + ':' + pad(d.getMinutes()); }
  }
  function fmtDate(ms, now, wd) {
    var d = new Date(ms), o = { month: 'short', day: 'numeric' };
    if (wd) o.weekday = 'short';
    if (d.getFullYear() !== new Date(now).getFullYear()) o.year = 'numeric';
    try { return d.toLocaleDateString([], o); } catch (e) { return d.toDateString(); }
  }
  function fmtWeekday(ms) {
    try { return new Date(ms).toLocaleDateString([], { weekday: 'long' }); } catch (e) { return fmtDate(ms, ms); }
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function withTime(s, ms) { return isEod(ms) ? s : s + ' ' + fmtTime(ms); }

  function bucket(due, now) {
    if (due == null) return 'none';
    if (due < now) return 'over';
    var d = dayDiff(now, due);
    return d <= 0 ? 'today' : d === 1 ? 'tom' : d < 7 ? 'week' : 'later';
  }
  function dueText(due, now) {
    var diff = due - now, dd = dayDiff(now, due);
    if (diff < 0) {
      var o = -diff;
      if (o < HOUR) return 'Overdue by ' + Math.max(1, Math.floor(o / MIN)) + ' min';
      if (o < DAY) return 'Overdue by ' + Math.floor(o / HOUR) + 'h';
      return 'Overdue by ' + plural(Math.floor(o / DAY), 'day');
    }
    if (diff < HOUR) return 'Due in ' + Math.max(1, Math.ceil(diff / MIN)) + ' min';
    if (diff < 6 * HOUR) return 'Due in ' + Math.floor(diff / HOUR) + 'h';
    if (dd <= 0) return withTime('Due today', due);
    if (dd === 1) return withTime('Due tomorrow', due);
    if (dd < 7) return withTime('Due ' + fmtWeekday(due), due);
    return withTime('Due ' + fmtDate(due, now), due);
  }
  // Exam countdown: [big, small, phrase]
  function countdown(due, now) {
    var diff = due - now, dd = dayDiff(now, due);
    if (diff < 6 * HOUR) {
      var hrs = Math.floor(diff / HOUR);
      return hrs < 1 ? [String(Math.max(1, Math.ceil(diff / MIN))), 'min', 'in ' + Math.max(1, Math.ceil(diff / MIN)) + ' min']
        : [String(hrs), hrs === 1 ? 'hour' : 'hours', 'in ' + hrs + 'h'];
    }
    if (dd <= 0) return ['Today', isEod(due) ? '' : fmtTime(due), withTime('today', due)];
    if (dd === 1) return ['1', 'day', withTime('tomorrow', due)];
    return [String(dd), 'days', 'in ' + dd + ' days'];
  }
  function dateVal(ms) { var d = new Date(ms); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function timeVal(ms) { var d = new Date(ms); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function parseDue(dv, tv) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dv || '');
    if (!m) return null;
    var tm = /^(\d{1,2}):(\d{2})/.exec(tv || '') || [0, '23', '59'];
    var ms = new Date(+m[1], +m[2] - 1, +m[3], Math.min(23, +tm[1]), Math.min(59, +tm[2]), 0, 0).getTime();
    return okMs(ms) ? ms : null;
  }

  // ---------- storage ----------
  function load() {
    try { return sanitize(JSON.parse(localStorage.getItem(KEY) || 'null')); } catch (e) { return sanitize(null); }
  }
  function loadScratch() {
    try { return sanitizeScratch(JSON.parse(localStorage.getItem(SKEY) || 'null')); } catch (e) { return {}; }
  }

  // ---------- module state ----------
  var st = null;                                  // {v, tasks, courses}
  var root = null, wrapEl = null, statusEl = null, opts = {};
  var filter = null, editId = null, doneOpen = false, adding = false, coursesOpen = false;
  var cEdit = null, cDelArm = null, cNewColor = null, delArm = null, flashId = null;
  var pend = {};                                  // task id -> undo timeout
  var delTimer = 0, saveTimer = 0, statusTimer = 0, flashTimer = 0, clockTimer = 0;

  function data() { if (!st) st = load(); return st; }
  function save() {
    clearTimeout(saveTimer); saveTimer = 0;
    if (!st) return;
    try { localStorage.setItem(KEY, JSON.stringify(st)); }
    catch (e) { notify("Couldn't save. Storage may be full."); }
  }
  function fire() { if (typeof opts.onChange === 'function') try { opts.onChange(); } catch (e) {} }
  function changed() { save(); fire(); }
  function changedSoon() { clearTimeout(saveTimer); saveTimer = setTimeout(function () { save(); fire(); }, 400); }
  function findTask(id) { var a = data().tasks; for (var i = 0; i < a.length; i++) if (a[i].id === id) return a[i]; return null; }
  function findCourse(id) { var a = data().courses; for (var i = 0; i < a.length; i++) if (a[i].id === id) return a[i]; return null; }
  function courseName(id) { var c = id && findCourse(id); return c ? c.name : ''; }

  function announce(msg) {
    if (!statusEl) return;
    statusEl.textContent = '';
    clearTimeout(statusTimer);
    setTimeout(function () { if (statusEl) statusEl.textContent = msg; }, 30);
    statusTimer = setTimeout(function () { if (statusEl) statusEl.textContent = ''; }, 5000);
  }
  function notify(msg) {
    if (typeof opts.toast === 'function') { try { opts.toast(msg); return; } catch (e) {} }
    announce(msg);
  }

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
    var icn = a.icn; delete a.icn;
    var b = h('button', a);
    if (icn) b.innerHTML = ICON[icn];
    if (label) b.appendChild(document.createTextNode(label));
    return b;
  }
  function q(el, k) { return el ? el.querySelector('[data-k="' + k + '"]') : null; }
  function focusK(k) { var e = q(root, k); if (e && !e.disabled) { e.focus({ preventScroll: false }); return true; } return false; }

  // Rebuild the Planner, keeping focus on the element with the same data-k (or the fallback) if it exists.
  function render(fallback) {
    if (!root) return;
    var ae = document.activeElement, fk = ae && root.contains(ae) ? ae.getAttribute('data-k') : null;
    var w = h('div', { cls: 'pl-wrap' });
    buildView(w);
    wrapEl.parentNode.replaceChild(w, wrapEl);
    wrapEl = w;
    if (fk || fallback) {
      var f = (fk && q(root, fk)) || (fallback && q(root, fallback));
      if (f && !f.disabled) f.focus({ preventScroll: true });
    }
    scheduleClock();
  }
  // Due texts are relative; refresh them every minute while mounted (not while editing, to keep the caret).
  function scheduleClock() {
    clearTimeout(clockTimer);
    if (!root) return;
    clockTimer = setTimeout(function () {
      if (!root) return;
      var ae = document.activeElement;
      if (editId || cEdit || (ae && root.contains(ae) && /INPUT|TEXTAREA|SELECT/.test(ae.tagName))) return scheduleClock();
      render();
    }, 60000 - (Date.now() % 60000) + 50);
  }

  // ---------- planner views ----------
  function openTasks() {
    return data().tasks.filter(function (t) { return (!t.done || pend[t.id]) && (!filter || t.course === filter); });
  }

  // Undated tasks: newest first (array position breaks ties for tasks added in the same millisecond).
  function newest(a, b) { return b.at - a.at || st.tasks.indexOf(b) - st.tasks.indexOf(a); }

  function buildView(w) {
    var d = data(), now = Date.now();
    if (filter && !findCourse(filter)) filter = null;
    var all = d.tasks.length;
    w.appendChild(headView(now));
    if (coursesOpen) w.appendChild(coursesView());
    if (!all && !adding) { w.appendChild(emptyView()); return; }
    var ex = examsView(now);
    if (ex) w.appendChild(ex);
    if (d.courses.length) w.appendChild(chipsView());
    w.appendChild(addView());
    var open = openTasks(), groups = {};
    open.forEach(function (t) { var b = bucket(t.due, now); (groups[b] = groups[b] || []).push(t); });
    var any = false;
    GROUPS.forEach(function (g) {
      var list = groups[g[0]];
      if (!list) return;
      any = true;
      list.sort(g[0] === 'none' ? newest : function (a, b) { return a.due - b.due || a.at - b.at; });
      w.appendChild(groupView(g[0], g[1], list, now));
    });
    if (!any && all) {
      w.appendChild(h('p', { cls: 'pl-note pl-center', text: filter ? 'Nothing open for ' + courseName(filter) + '.' : 'All caught up. Nothing open.' }));
    }
    var cutoff = now - DONE_KEEP;
    var done = d.tasks.filter(function (t) { return t.done && !pend[t.id] && t.done >= cutoff && (!filter || t.course === filter); });
    if (done.length) w.appendChild(doneView(done, now));
  }

  function headView(now) {
    var d = data(), open = d.tasks.filter(function (t) { return !t.done; });
    var over = 0, today = 0;
    open.forEach(function (t) { var b = bucket(t.due, now); if (b === 'over') over++; else if (b === 'today') today++; });
    var sub = open.length ? plural(open.length, 'open task') : (d.tasks.length ? 'All caught up' : 'Nothing planned yet');
    if (over) sub += ' · ' + over + ' overdue';
    if (today) sub += ' · ' + today + ' due today';
    return h('div', { cls: 'pl-head' }, [
      h('div', { cls: 'pl-ht' }, [h('h3', { text: 'Planner' }), h('div', { cls: 'pl-sub', text: sub })]),
      btn(coursesOpen ? 'Done' : 'Courses', 'btn pl-pill', function () {
        coursesOpen = !coursesOpen; cEdit = null; cDelArm = null; cNewColor = null;
        render(); focusK(coursesOpen ? 'c-new' : 'courses');
      }, { 'data-k': 'courses', 'aria-expanded': String(coursesOpen), 'aria-controls': 'plCourses' })
    ]);
  }

  function emptyView() {
    return h('div', { cls: 'pl-empty' }, [
      h('div', { cls: 'pl-eic', 'aria-hidden': 'true', icon: 'list' }),
      h('h3', { text: 'Plan your study' }),
      h('p', { text: 'Keep assignments, readings and exams in one place, then fly a focus session on any of them.' }),
      btn('Add task', 'btn pri big', function () { adding = true; render(); focusK('add'); }, { icn: 'plus', 'data-k': 'empty-add' })
    ]);
  }

  function examsView(now) {
    var ex = data().tasks.filter(function (t) {
      return t.kind === 'exam' && !t.done && t.due != null && t.due >= now && (!filter || t.course === filter);
    }).sort(function (a, b) { return a.due - b.due; }).slice(0, 3);
    if (!ex.length) return null;
    var box = h('div', { cls: 'pl-exams', role: 'list', 'aria-label': 'Upcoming exams' });
    ex.forEach(function (t, i) {
      var c = findCourse(t.course), cd = countdown(t.due, now);
      var sub = fmtDate(t.due, now, true) + (isEod(t.due) ? '' : ' · ' + fmtTime(t.due)) + (c ? ' · ' + c.name : '');
      var b = btn('', 'pl-exam pl-c-' + (c ? c.color : 'purple') + (i === 0 ? ' pl-first' : ''), function () {
        openEditor(t.id);
      }, { 'data-k': 'exam-' + t.id, 'aria-label': t.title + ' · ' + cd[2] + '. Edit', role: 'listitem' });
      b.appendChild(h('span', { cls: 'pl-ex-l' }, [
        h('small', { text: 'Exam' }),
        h('b', { text: t.title }),
        h('span', { text: sub })
      ]));
      b.appendChild(h('span', { cls: 'pl-ex-r', 'aria-hidden': 'true' }, [h('b', { cls: 'num', text: cd[0] }), cd[1] ? h('span', { text: cd[1] }) : null]));
      box.appendChild(b);
    });
    return box;
  }

  function chipsView() {
    var row = h('div', { cls: 'pl-chips', role: 'group', 'aria-label': 'Filter by course' });
    var mk = function (id, label, color) {
      var b = btn('', 'pl-chip' + (color ? ' pl-c-' + color : ''), function () {
        filter = id; editId = null; render(); focusK('f-' + (id || 'all'));
      }, { 'aria-pressed': String(filter === id), 'data-k': 'f-' + (id || 'all') });
      if (color) b.appendChild(h('i', { cls: 'pl-dot', 'aria-hidden': 'true' }));
      b.appendChild(document.createTextNode(label));
      return b;
    };
    row.appendChild(mk(null, 'All'));
    data().courses.forEach(function (c) { row.appendChild(mk(c.id, c.name, c.color)); });
    return row;
  }

  function addView() {
    var inp = h('input', { type: 'text', cls: 'pl-in', 'data-k': 'add', maxlength: String(MAX_TITLE), autocomplete: 'off',
      enterkeyhint: 'done', placeholder: filter ? 'Add a task to ' + courseName(filter) : 'Add a task', 'aria-label': 'New task title' });
    var add = btn('', 'pl-addb', function () { addTask(inp.value); }, { icn: 'plus', 'aria-label': 'Add task', 'data-k': 'add-b', disabled: true });
    inp.addEventListener('input', function () { add.disabled = !inp.value.trim(); });
    inp.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); addTask(inp.value); }
      else if (e.key === 'Escape') {
        e.preventDefault(); e.stopPropagation();
        if (inp.value) { inp.value = ''; add.disabled = true; } else inp.blur();
      }
    });
    return h('div', { cls: 'pl-add' }, [inp, add]);
  }

  function addTask(v) {
    var title = line(v, MAX_TITLE), d = data();
    if (!title) return;
    if (d.tasks.length >= MAX_TASKS) { notify('You have ' + MAX_TASKS + ' tasks. Delete some to add more.'); return; }
    var t = { id: uid('t'), title: title, course: filter, due: null, note: '', kind: 'assignment', done: null, at: Date.now() };
    d.tasks.push(t);
    adding = false; flashId = t.id;
    clearTimeout(flashTimer); flashTimer = setTimeout(function () { flashId = null; }, 1500);
    changed(); render('add');
    var inp = q(root, 'add'); if (inp) { inp.value = ''; inp.focus({ preventScroll: true }); }
    announce('Added ' + quote(title) + '. Open it to set a due date.');
  }

  function groupView(key, label, list, now) {
    var sec = h('section', { cls: 'pl-group pl-g-' + key, 'aria-label': label });
    sec.appendChild(h('h4', { cls: 'pl-gh' }, [label, h('span', { cls: 'num', text: String(list.length) })]));
    var ul = h('ul', { cls: 'pl-list' });
    list.forEach(function (t) { ul.appendChild(rowView(t, now)); });
    sec.appendChild(ul);
    return sec;
  }

  function doneView(list, now) {
    list.sort(function (a, b) { return b.done - a.done; });
    var sec = h('section', { cls: 'pl-group pl-g-done', 'aria-label': 'Done' });
    var head = btn('', 'pl-gh pl-dtog' + (doneOpen ? ' on' : ''), function () { doneOpen = !doneOpen; if (!doneOpen) editId = null; render(); },
      { 'aria-expanded': String(doneOpen), 'data-k': 'done-tog' });
    head.appendChild(document.createTextNode('Done'));
    head.appendChild(h('span', { cls: 'num', text: String(list.length) }));
    head.appendChild(h('i', { cls: 'pl-chev', 'aria-hidden': 'true', icon: 'chev' }));
    sec.appendChild(head);
    if (doneOpen) {
      var ul = h('ul', { cls: 'pl-list' });
      list.forEach(function (t) { ul.appendChild(rowView(t, now)); });
      sec.appendChild(ul);
      sec.appendChild(h('p', { cls: 'pl-note pl-foot', text: 'Finished tasks are kept for 30 days.' }));
    }
    return sec;
  }

  function metaView(m, t, now) {
    m.textContent = '';
    if (t.done && !pend[t.id]) {
      var dd = dayDiff(t.done, now);
      m.appendChild(h('span', { text: dd === 0 ? 'Done today' : dd === 1 ? 'Done yesterday' : 'Done ' + fmtDate(t.done, now) }));
    } else if (t.due != null) {
      var b = bucket(t.due, now);
      m.appendChild(h('span', { cls: 'pl-due' + (b === 'over' ? ' pl-over' : b === 'today' ? ' pl-today' : ''), text: dueText(t.due, now) }));
    }
    var c = findCourse(t.course);
    if (c) m.appendChild(h('span', { cls: 'pl-cn pl-c-' + c.color }, [h('i', { cls: 'pl-dot', 'aria-hidden': 'true' }), c.name]));
    if (t.kind === 'exam' || t.kind === 'reading') m.appendChild(h('span', { cls: 'pl-kind pl-k-' + t.kind, text: kindLabel(t.kind) }));
    if (t.note && editId !== t.id) m.appendChild(h('span', { cls: 'pl-hasnote', text: 'Note' }));
    m.hidden = !m.childNodes.length;
  }

  function rowView(t, now) {
    var c = findCourse(t.course), isDone = !!t.done, open = editId === t.id;
    var li = h('li', { cls: 'pl-row' + (c ? ' pl-c-' + c.color + ' pl-hasc' : '') + (isDone ? ' pl-done' : '') + (open ? ' pl-open' : '') + (flashId === t.id ? ' pl-new' : ''),
      'data-id': t.id });
    var chk = btn('', 'pl-chk', function () { toggleDone(t, li); },
      { role: 'checkbox', 'aria-checked': String(isDone), 'aria-label': t.title, 'data-k': 'chk-' + t.id, icn: 'check' });
    var main = btn('', 'pl-main', function () { if (editId === t.id) closeEditor(); else openEditor(t.id); },
      { 'aria-expanded': String(open), 'data-k': 'main-' + t.id, 'aria-label': null });
    main.appendChild(h('span', { cls: 'pl-tw' }, [h('span', { cls: 'pl-tt', text: t.title })]));
    var meta = h('span', { cls: 'pl-meta' });
    metaView(meta, t, now);
    main.appendChild(meta);
    main.appendChild(h('span', { cls: 'pl-sr', text: open ? ', editing' : ', edit details' }));
    var lineEl = h('div', { cls: 'pl-line' }, [chk, main]);
    if (pend[t.id]) lineEl.appendChild(undoBtn(t));
    li.appendChild(lineEl);
    if (open) li.appendChild(editorView(t, li));
    return li;
  }
  function undoBtn(t) {
    return btn('Undo', 'pl-undo', function () { undo(t); }, { 'data-k': 'undo-' + t.id, 'aria-label': 'Undo complete ' + t.title });
  }

  // ---------- complete / undo ----------
  function toggleDone(t, li) {
    if (pend[t.id]) return undo(t);
    if (t.done) {                                   // reopen from the Done list
      t.done = null; changed(); render('done-tog');
      announce(quote(t.title) + ' moved back to open tasks.');
      return;
    }
    t.done = Date.now();
    if (editId === t.id) editId = null;
    changed();
    pend[t.id] = setTimeout(function () { settle(t.id); }, UNDO_MS);
    if (li && li.isConnected) {
      li.classList.add('pl-done');
      var ed = li.querySelector('.pl-ed'); if (ed) { ed.remove(); li.classList.remove('pl-open'); }
      var chk = li.querySelector('.pl-chk'); chk.setAttribute('aria-checked', 'true');
      var main = li.querySelector('.pl-main'); main.setAttribute('aria-expanded', 'false');
      li.querySelector('.pl-line').appendChild(undoBtn(t));
      updateHeadSub();
    } else render();
    announce('Completed ' + quote(t.title) + '. Undo is available for 5 seconds.');
  }
  function undo(t) {
    clearTimeout(pend[t.id]); delete pend[t.id];
    t.done = null; changed(); render('chk-' + t.id);
    focusK('chk-' + t.id);
    announce(quote(t.title) + ' is open again.');
  }
  function settle(id) {
    delete pend[id];
    if (!root) return;
    var li = root.querySelector('.pl-row[data-id="' + id + '"]');
    var ae = document.activeElement, fb = null;
    if (li && ae && li.contains(ae)) {
      var nx = li.nextElementSibling || li.previousElementSibling;
      fb = nx ? 'chk-' + nx.getAttribute('data-id') : 'add';
    }
    if (editId || cEdit) {                          // don't yank an open editor; just drop the row
      if (li) { li.remove(); }
      if (fb) focusK(fb);
      return;
    }
    render(fb);
  }
  function updateHeadSub() {
    var old = wrapEl && wrapEl.querySelector('.pl-head');
    if (old) old.parentNode.replaceChild(headView(Date.now()), old);
  }

  // ---------- editor ----------
  function openEditor(id) {
    if (editId && editId !== id) commitEditor();
    var t = findTask(id);
    if (!t) return;
    if (t.done && !pend[t.id]) doneOpen = true;
    editId = id; delArm = null;
    render();
    var m = q(root, 'main-' + id);
    if (m) {
      m.focus({ preventScroll: true });
      var li = m.closest('.pl-row');
      if (li && li.scrollIntoView) try { li.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' }); } catch (e) {}
    }
  }
  function commitEditor() {
    var t = editId && findTask(editId);
    if (t && saveTimer) changed();
    editId = null; delArm = null; clearTimeout(delTimer);
  }
  function closeEditor() {
    var id = editId;
    commitEditor();
    render('main-' + id);
    focusK('main-' + id);
  }
  function reduced() { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } }

  function refreshRow(li, t) {
    var tt = li.querySelector('.pl-tt'); if (tt) tt.textContent = t.title;
    var chk = li.querySelector('.pl-chk'); if (chk) chk.setAttribute('aria-label', t.title);
    var m = li.querySelector('.pl-meta'); if (m) metaView(m, t, Date.now());
    var c = findCourse(t.course);
    li.className = li.className.replace(/\bpl-c-\w+|\bpl-hasc\b/g, '').replace(/\s+/g, ' ').trim() + (c ? ' pl-c-' + c.color + ' pl-hasc' : '');
  }

  function editorView(t, li) {
    var id = t.id;
    var ed = h('div', { cls: 'pl-ed', role: 'group', 'aria-label': 'Edit ' + t.title });
    var onEsc = function (e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeEditor(); } };
    ed.addEventListener('keydown', onEsc);

    var title = h('input', { type: 'text', cls: 'pl-in', value: t.title, maxlength: String(MAX_TITLE), 'aria-label': 'Title', 'data-k': 'ed-title', autocomplete: 'off' });
    title.addEventListener('input', function () {
      var v = line(title.value, MAX_TITLE);
      if (v) { t.title = v; refreshRow(li, t); changedSoon(); }
    });
    title.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); closeEditor(); } });
    title.addEventListener('blur', function () { if (!title.value.trim()) title.value = t.title; });
    ed.appendChild(title);

    var seg = h('div', { cls: 'seg pl-seg', role: 'group', 'aria-label': 'Kind' });
    KINDS.forEach(function (k) {
      seg.appendChild(btn(k[1], '', function (e) {
        t.kind = k[0]; changed();
        [].forEach.call(seg.children, function (b) { b.setAttribute('aria-pressed', String(b === e.currentTarget)); });
        refreshRow(li, t);
      }, { 'aria-pressed': String(t.kind === k[0]), 'data-k': 'ed-kind-' + k[0] }));
    });
    ed.appendChild(seg);

    var dIn = h('input', { type: 'date', cls: 'pl-in pl-date', 'aria-label': 'Due date', 'data-k': 'ed-date', value: t.due != null ? dateVal(t.due) : null });
    var tIn = h('input', { type: 'time', cls: 'pl-in pl-time', 'aria-label': 'Due time', 'data-k': 'ed-time', value: t.due != null ? timeVal(t.due) : null });
    var clr = btn('', 'pl-ib pl-clr', function () {
      t.due = null; dIn.value = ''; tIn.value = ''; clr.disabled = true; changed(); refreshRow(li, t); dIn.focus();
    }, { icn: 'x', 'data-k': 'ed-clear', disabled: t.due == null ? true : null, 'aria-label': 'Clear due date' });
    var setDue = function () {
      t.due = parseDue(dIn.value, tIn.value);
      clr.disabled = t.due == null;
      changed(); refreshRow(li, t);
    };
    dIn.addEventListener('change', function () {
      if (dIn.value && !tIn.value) tIn.value = '23:59';
      if (!dIn.value) tIn.value = '';
      setDue();
    });
    tIn.addEventListener('change', function () {
      if (!tIn.value) { if (dIn.value) tIn.value = '23:59'; }
      else if (!dIn.value) {
        var now = Date.now(), cand = parseDue(dateVal(now), tIn.value);
        dIn.value = dateVal(cand != null && cand < now ? now + DAY : now);
      }
      setDue();
    });
    ed.appendChild(h('div', { cls: 'pl-dt' }, [dIn, tIn, clr]));

    var sel = h('select', { cls: 'pl-in pl-sel', 'aria-label': 'Course', 'data-k': 'ed-course' });
    sel.appendChild(h('option', { value: '', text: 'No course' }));
    data().courses.forEach(function (c) {
      var o = h('option', { value: c.id, text: c.name });
      if (c.id === t.course) o.selected = true;
      sel.appendChild(o);
    });
    sel.addEventListener('change', function () { t.course = findCourse(sel.value) ? sel.value : null; changed(); refreshRow(li, t); });
    ed.appendChild(sel);

    var note = h('textarea', { cls: 'pl-ta', rows: '2', maxlength: String(MAX_STR), placeholder: 'Add a note', 'aria-label': 'Note', 'data-k': 'ed-note' });
    note.value = t.note;
    note.addEventListener('input', function () { t.note = text(note.value, MAX_STR); changedSoon(); });
    ed.appendChild(note);

    var armed = delArm === id;
    var del = btn(armed ? 'Tap again to delete' : 'Delete', 'btn danger pl-del' + (armed ? ' pl-arm' : ''), function () {
      if (delArm !== id) {
        delArm = id; clearTimeout(delTimer);
        del.textContent = 'Tap again to delete'; del.classList.add('pl-arm');
        delTimer = setTimeout(function () {
          if (delArm === id) { delArm = null; if (del.isConnected) { del.textContent = 'Delete'; del.classList.remove('pl-arm'); } }
        }, 3000);
        return;
      }
      clearTimeout(delTimer); delArm = null;
      deleteTask(t, li);
    }, { 'data-k': 'ed-del' });
    var foot = h('div', { cls: 'pl-efoot' }, [
      !t.done ? btn('Focus on this', 'btn pri pl-focus', function () {
        commitEditor(); save();
        if (typeof opts.onFocus === 'function') try { opts.onFocus(t.title); } catch (e) {}
        if (root) render();
      }, { icn: 'plane', 'data-k': 'ed-focus' }) : null,
      del
    ]);
    ed.appendChild(foot);
    return ed;
  }

  function deleteTask(t, li) {
    var a = data().tasks, i = a.indexOf(t);
    if (i < 0) return;
    var nx = li && (li.nextElementSibling || li.previousElementSibling);
    a.splice(i, 1);
    clearTimeout(pend[t.id]); delete pend[t.id];
    if (editId === t.id) editId = null;
    changed(); render();
    if (!(nx && focusK('main-' + nx.getAttribute('data-id')))) focusK('add') || focusK('empty-add');
    announce('Deleted ' + quote(t.title) + '.');
  }

  // ---------- courses ----------
  function swatches(cur, onPick, label, prefix) {
    var g = h('div', { cls: 'pl-sw', role: 'radiogroup', 'aria-label': label });
    COLORS.forEach(function (c) {
      var b = btn('', 'pl-swb pl-c-' + c[0], function () {
        [].forEach.call(g.children, function (x) { x.setAttribute('aria-checked', String(x === b)); x.tabIndex = x === b ? 0 : -1; });
        onPick(c[0]);
      }, { role: 'radio', 'aria-checked': String(cur === c[0]), 'aria-label': c[1], tabindex: cur === c[0] ? '0' : '-1', 'data-k': prefix + c[0], icn: 'check' });
      g.appendChild(b);
    });
    g.addEventListener('keydown', function (e) {
      var k = e.key, dir = k === 'ArrowRight' || k === 'ArrowDown' ? 1 : k === 'ArrowLeft' || k === 'ArrowUp' ? -1 : 0;
      if (!dir) return;
      e.preventDefault();
      var items = [].slice.call(g.children), i = items.indexOf(document.activeElement);
      var nx = items[(i + dir + items.length) % items.length];
      nx.focus(); nx.click();
    });
    return g;
  }
  function nextColor() {
    var used = {}; data().courses.forEach(function (c) { used[c.color] = (used[c.color] || 0) + 1; });
    var best = COLORS[0][0], n = Infinity;
    COLORS.forEach(function (c) { var u = used[c[0]] || 0; if (u < n) { n = u; best = c[0]; } });
    return best;
  }

  function coursesView() {
    var d = data();
    var box = h('div', { cls: 'pl-courses', id: 'plCourses' });
    box.appendChild(h('h4', { cls: 'pl-gh', text: 'Courses' }));
    if (d.courses.length) {
      var ul = h('ul', { cls: 'pl-list' });
      d.courses.forEach(function (c) {
        var li = h('li', { cls: 'pl-crow pl-c-' + c.color });
        if (cEdit && cEdit.id === c.id) {
          var inp = h('input', { type: 'text', cls: 'pl-in', value: cEdit.name, maxlength: String(MAX_NAME), 'aria-label': 'Course name', 'data-k': 'cren-' + c.id, autocomplete: 'off' });
          inp.addEventListener('input', function () { cEdit.name = inp.value; });
          var commit = function (keep) {
            var v = line(inp.value, MAX_NAME);
            if (keep) {
              if (!v) { inp.focus(); return; }
              c.name = v; c.color = cEdit.color; changed();
            }
            cEdit = null; render(); focusK('cedit-' + c.id);
          };
          inp.addEventListener('keydown', function (e) {
            if (e.key === 'Enter') { e.preventDefault(); commit(true); }
            else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); commit(false); }
          });
          li.classList.add('pl-cedit');
          li.appendChild(inp);
          li.appendChild(swatches(cEdit.color, function (col) { cEdit.color = col; }, 'Color for ' + c.name, 'csw-' + c.id + '-'));
          li.appendChild(h('div', { cls: 'pl-cfoot' }, [
            btn('Cancel', 'btn plain', function () { commit(false); }, { 'data-k': 'ccancel-' + c.id }),
            btn('Save', 'btn pri', function () { commit(true); }, { 'data-k': 'csave-' + c.id })
          ]));
        } else {
          var n = d.tasks.filter(function (t) { return t.course === c.id && !t.done; }).length;
          li.appendChild(h('i', { cls: 'pl-dot pl-big', 'aria-hidden': 'true' }));
          li.appendChild(h('span', { cls: 'pl-cname' }, [h('b', { text: c.name }), h('span', { text: plural(n, 'open task') + ' · ' + colorLabel(c.color) })]));
          li.appendChild(btn('', 'pl-ib', function () { cEdit = { id: c.id, name: c.name, color: c.color }; cDelArm = null; render(); focusK('cren-' + c.id); },
            { icn: 'edit', 'aria-label': 'Edit ' + c.name, 'data-k': 'cedit-' + c.id }));
          var armed = cDelArm === c.id;
          li.appendChild(btn(armed ? 'Delete' : '', 'pl-ib' + (armed ? ' pl-arm' : ''), function () {
            if (cDelArm !== c.id) {
              cDelArm = c.id; clearTimeout(delTimer);
              delTimer = setTimeout(function () { cDelArm = null; render(); }, 3000);
              render(); focusK('cdel-' + c.id); return;
            }
            clearTimeout(delTimer); cDelArm = null;
            var i = d.courses.indexOf(c);
            d.courses.splice(i, 1);
            d.tasks.forEach(function (t) { if (t.course === c.id) t.course = null; });
            if (filter === c.id) filter = null;
            changed(); render();
            var nx = d.courses[Math.min(i, d.courses.length - 1)];
            focusK(nx ? 'cedit-' + nx.id : 'c-new');
            notify('Deleted ' + quote(c.name) + '. Its tasks were kept.');
          }, { icn: armed ? null : 'trash', 'aria-label': armed ? 'Confirm delete ' + c.name : 'Delete ' + c.name, 'data-k': 'cdel-' + c.id }));
        }
        ul.appendChild(li);
      });
      box.appendChild(ul);
    }
    // add course
    if (!cNewColor) cNewColor = nextColor();
    var full = d.courses.length >= MAX_COURSES;
    var nin = h('input', { type: 'text', cls: 'pl-in', maxlength: String(MAX_NAME), placeholder: 'New course name', 'aria-label': 'New course name', 'data-k': 'c-new', autocomplete: 'off', disabled: full ? true : null });
    var addB = btn('Add', 'btn pri pl-cadd', function () { addCourse(nin.value); }, { 'data-k': 'c-add', disabled: true });
    nin.addEventListener('input', function () { addB.disabled = !nin.value.trim(); });
    nin.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); addCourse(nin.value); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); coursesOpen = false; render(); focusK('courses'); }
    });
    box.appendChild(h('div', { cls: 'pl-cnew' }, [
      h('div', { cls: 'pl-add' }, [nin, addB]),
      swatches(cNewColor, function (col) { cNewColor = col; }, 'Color for new course', 'cnsw-'),
      full ? h('p', { cls: 'pl-note', text: 'You have ' + MAX_COURSES + ' courses. Delete one to add another.' })
        : (!d.courses.length ? h('p', { cls: 'pl-note', text: 'Courses color-code your tasks and let you filter the list.' }) : null)
    ]));
    return box;
  }
  function addCourse(v) {
    var name = line(v, MAX_NAME), d = data();
    if (!name || d.courses.length >= MAX_COURSES) return;
    var c = { id: uid('c'), name: name, color: cNewColor || nextColor() };
    d.courses.push(c);
    cNewColor = null;
    changed(); render(); focusK('c-new');
    announce('Added course ' + quote(name) + '.');
  }

  // ---------- keys ----------
  function handleKey(e) {
    if (!root || !root.isConnected || !e || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return false;
    if (!root.getClientRects().length) return false;                    // section hidden
    var t = e.target, tag = t && t.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable)) return false;
    var done = false;
    if (e.key === 'n' || e.key === 'N') {
      if (!focusK('add')) { adding = true; render(); focusK('add'); }
      done = true;
    } else if (e.key === 'Escape' && editId && root.contains(t)) { closeEditor(); done = true; }
    if (done) e.preventDefault();
    return done;
  }

  // ---------- public: data ----------
  function upcoming(n) {
    try {
      n = Math.max(1, Math.min(50, Math.floor(+n) || 5));
      return data().tasks.filter(function (t) { return !t.done; }).sort(function (a, b) {
        if (a.due == null || b.due == null) return a.due == null && b.due == null ? newest(a, b) : a.due == null ? 1 : -1;
        return a.due - b.due || a.at - b.at;
      }).slice(0, n).map(function (t) {
        return { id: t.id, title: t.title, course: courseName(t.course), due: t.due, kind: t.kind };
      });
    } catch (e) { return []; }
  }
  function complete(id) {
    try {
      var t = findTask(id);
      if (!t || t.done) return false;
      t.done = Date.now();
      if (editId === id) editId = null;
      changed();
      if (root) render();
      return true;
    } catch (e) { return false; }
  }

  // ---------- scratch pad ----------
  var sroot = null, ssid = null, sStatus = null, sBody = null, sTimer = 0;
  function sidOf(x) { return (typeof x === 'string' || typeof x === 'number') && String(x) ? clip(String(x), 100) : null; }
  function scratchList(sid) { var m = loadScratch(); return sid && m[sid] ? m[sid] : []; }
  function writeScratch(sid, list) {
    var m = loadScratch();
    delete m[sid];
    if (list.length) m[sid] = list.slice(0, MAX_SCRATCH);   // re-insert = most recent
    var keys = Object.keys(m);
    keys.slice(0, Math.max(0, keys.length - MAX_SESS)).forEach(function (k) { delete m[k]; });
    try { localStorage.setItem(SKEY, JSON.stringify(m)); return true; } catch (e) { return false; }
  }
  function sAnnounce(msg) {
    if (!sStatus) return;
    sStatus.textContent = '';
    clearTimeout(sTimer);
    setTimeout(function () { if (sStatus) sStatus.textContent = msg; }, 30);
    sTimer = setTimeout(function () { if (sStatus) sStatus.textContent = ''; }, 4000);
  }
  function renderScratch(fallback) {
    if (!sroot || !sBody) return;
    var ae = document.activeElement, fk = ae && sroot.contains(ae) ? ae.getAttribute('data-k') : null;
    var list = scratchList(ssid);
    var nb = h('div', { cls: 'pl-sp-b' });
    if (list.length) {
      var ul = h('ul', { cls: 'pl-sp-list', 'aria-label': 'Scratch items' });
      list.forEach(function (it, i) {
        ul.appendChild(h('li', { cls: 'pl-sp-it' + (it.done ? ' pl-done' : '') }, [
          btn('', 'pl-chk pl-sm', function () {
            var l = scratchList(ssid); if (!l[i]) return;
            l[i].done = !l[i].done; writeScratch(ssid, l); renderScratch();
            sAnnounce(l[i].done ? 'Checked off.' : 'Unchecked.');
          }, { role: 'checkbox', 'aria-checked': String(it.done), 'aria-label': it.t, icn: 'check', 'data-k': 'sp-chk-' + i }),
          h('span', { cls: 'pl-sp-t' }, [h('span', { cls: 'pl-tt', text: it.t })]),
          btn('', 'pl-ib pl-sp-x', function () {
            var l = scratchList(ssid); if (!l[i]) return;
            l.splice(i, 1); writeScratch(ssid, l);
            renderScratch(l.length ? 'sp-x-' + Math.min(i, l.length - 1) : 'sp-in');
            sAnnounce('Removed.');
          }, { icn: 'x', 'aria-label': 'Remove ' + it.t, 'data-k': 'sp-x-' + i })
        ]));
      });
      nb.appendChild(ul);
    }
    var inp = h('input', { type: 'text', cls: 'pl-in pl-sp-in', 'data-k': 'sp-in', maxlength: String(MAX_STR), autocomplete: 'off', enterkeyhint: 'enter',
      placeholder: list.length ? 'Another thought' : 'Jot a thought, press Enter', 'aria-label': 'New scratch item' });
    var add = function () {
      var v = line(inp.value, MAX_STR);
      if (!v) return;
      var l = scratchList(ssid);
      if (l.length >= MAX_SCRATCH) { sAnnounce('The scratch pad is full.'); return; }
      l.push({ t: v, done: false });
      if (!writeScratch(ssid, l)) { sAnnounce("Couldn't save. Storage may be full."); return; }
      inp.value = '';
      renderScratch('sp-in');
      var ni = sroot && sroot.querySelector('.pl-sp-list');
      if (ni) ni.scrollTop = ni.scrollHeight;
      sAnnounce('Saved for after landing.');
    };
    inp.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); e.stopPropagation(); add(); }
      else if (e.key === 'Escape' && inp.value) { e.preventDefault(); e.stopPropagation(); inp.value = ''; }
    });
    nb.appendChild(h('div', { cls: 'pl-add pl-sp-add' }, [inp, btn('', 'pl-addb', add, { icn: 'plus', 'aria-label': 'Add to scratch pad', 'data-k': 'sp-add' })]));
    sBody.parentNode.replaceChild(nb, sBody);
    sBody = nb;
    var open = list.filter(function (x) { return !x.done; }).length;
    var cnt = sroot.querySelector('.pl-sp-n'); if (cnt) cnt.textContent = open ? String(open) : '';
    if (fk || fallback) {
      var f = (fk && sroot.querySelector('[data-k="' + fk + '"]')) || (fallback && sroot.querySelector('[data-k="' + fallback + '"]'));
      if (f) f.focus({ preventScroll: true });
    }
  }
  function mountScratch(el, sid) {
    if (!el) return;
    if (sroot) unmountScratch();
    injectCss(el.ownerDocument || document);
    ssid = sidOf(sid) || 'default';
    sroot = el;
    el.textContent = '';
    sStatus = h('p', { cls: 'pl-sr', role: 'status', 'aria-live': 'polite' });
    sBody = h('div');
    el.appendChild(h('div', { cls: 'pl pl-sp' }, [
      h('div', { cls: 'pl-sp-h' }, [
        h('b', {}, ['Scratch pad', h('span', { cls: 'pl-sp-n num', 'aria-hidden': 'true' })]),
        h('span', { text: 'Jot it down, deal with it after landing.' })
      ]),
      sBody, sStatus
    ]));
    renderScratch();
  }
  function unmountScratch() {
    clearTimeout(sTimer);
    if (sroot) sroot.textContent = '';
    sroot = ssid = sStatus = sBody = null;
  }
  function scratch(sid) {
    try {
      sid = sidOf(sid); if (!sid) return [];
      return scratchList(sid).filter(function (x) { return !x.done; }).map(function (x) { return x.t; });
    } catch (e) { return []; }
  }
  function scratchToTasks(sid) {
    try {
      sid = sidOf(sid); if (!sid) return 0;
      var l = scratchList(sid), d = data(), n = 0, now = Date.now(), keep = [];
      l.forEach(function (x) {
        if (x.done || d.tasks.length >= MAX_TASKS) { keep.push(x); return; }
        d.tasks.push({ id: uid('t'), title: clip(x.t, MAX_TITLE), course: null, due: null, note: '', kind: 'other', done: null, at: now + n });
        n++;
      });
      if (!n) return 0;
      changed();
      writeScratch(sid, keep);
      if (root) render();
      if (sroot && ssid === sid) renderScratch();
      return n;
    } catch (e) { return 0; }
  }

  // ---------- CSS ----------
  var CSS = [
    ':root{--pl-pink:#FF375F;--pl-indigo:#5E5CE6}',
    ':root[data-theme=light]{--pl-pink:#D30F45;--pl-indigo:#3634A3}',
    '.pl{color:var(--ink);font-family:var(--font)}',
    '.pl-wrap{display:flex;flex-direction:column;gap:12px}',
    '.pl-sr{position:absolute!important;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);clip-path:inset(50%);white-space:nowrap;border:0}',
    '.pl svg{fill:none;stroke:currentColor;stroke-width:2.1;stroke-linecap:round;stroke-linejoin:round}',
    '.pl .btn svg{width:18px;height:18px;flex:none}',
    '.pl-c-blue{--c:var(--blue)}.pl-c-green{--c:var(--green)}.pl-c-orange{--c:var(--orange)}.pl-c-red{--c:var(--red)}',
    '.pl-c-purple{--c:var(--purple)}.pl-c-teal{--c:var(--teal)}.pl-c-pink{--c:var(--pl-pink)}.pl-c-indigo{--c:var(--pl-indigo)}',
    '.pl-dot{display:inline-block;flex:none;width:8px;height:8px;border-radius:50%;background:var(--c,var(--ink3))}',
    '.pl-dot.pl-big{width:12px;height:12px}',
    '.pl-note{margin:0;font-size:13px;line-height:1.4;color:var(--ink2)}',
    '.pl-center{text-align:center;padding:8px 0}',
    '.pl-foot{padding:0 4px}',
    /* head */
    '.pl-head{display:flex;align-items:center;gap:12px}',
    '.pl-ht{flex:1;min-width:0}',
    '.pl-ht h3{margin:0;font-size:20px;font-weight:700;letter-spacing:-.02em;line-height:1.2}',
    '.pl-sub{font-size:13px;color:var(--ink2)}',
    '.pl-pill{min-height:36px;padding:0 14px;border-radius:18px;font-size:15px}',
    /* inputs */
    '.pl-in{width:100%;height:42px;border:0;border-radius:11px;background:var(--fill);padding:0 12px;font-size:16px;color:var(--ink);font-family:inherit}',
    '.pl-ta{display:block;width:100%;min-height:64px;resize:vertical;border:0;border-radius:11px;background:var(--fill);padding:10px 12px;font:15px/1.4 var(--font);color:var(--ink)}',
    '.pl-in::placeholder,.pl-ta::placeholder{color:var(--ink3)}',
    '.pl-in:focus-visible,.pl-ta:focus-visible{outline:2.5px solid var(--blue);outline-offset:0;border-radius:11px}',
    '.pl-in:disabled{opacity:.5}',
    '.pl-sel{-webkit-appearance:none;appearance:none;padding-right:34px;cursor:pointer;background-image:linear-gradient(45deg,transparent 50%,var(--ink2) 50%),linear-gradient(135deg,var(--ink2) 50%,transparent 50%);background-position:calc(100% - 18px) 18px,calc(100% - 13px) 18px;background-size:5px 5px;background-repeat:no-repeat}',
    '.pl-sel option{background:var(--s1);color:var(--ink)}',
    '.pl-date,.pl-time{font-size:15px;padding:0 10px;font-variant-numeric:tabular-nums}',
    '.pl-date::-webkit-calendar-picker-indicator,.pl-time::-webkit-calendar-picker-indicator{opacity:.6;cursor:pointer}',
    ':root:not([data-theme=light]) .pl-date::-webkit-calendar-picker-indicator,:root:not([data-theme=light]) .pl-time::-webkit-calendar-picker-indicator{filter:invert(1)}',
    '.pl-add{display:flex;gap:8px;align-items:center}',
    '.pl-addb{flex:none;width:42px;height:42px;border:0;border-radius:21px;background:var(--btn);color:#fff;display:grid;place-items:center;transition:transform .18s var(--ease),background .18s}',
    '.pl-addb svg{width:20px;height:20px;stroke-width:2.4}',
    '.pl-addb:disabled{background:var(--fill);color:var(--ink3);cursor:default}',
    '.pl-addb:not(:disabled):active{transform:scale(.92)}',
    /* empty */
    '.pl-empty{background:var(--s1);border-radius:18px;padding:26px 18px 18px;text-align:center;display:flex;flex-direction:column;gap:6px}',
    '.pl-eic{width:56px;height:56px;margin:0 auto 6px;border-radius:15px;display:grid;place-items:center;color:var(--blue);background:color-mix(in srgb,var(--blue) 14%,transparent)}',
    '.pl-eic svg{width:32px;height:32px;stroke-width:2.6}',
    '.pl-empty h3{margin:0;font-size:20px;font-weight:700;letter-spacing:-.02em}',
    '.pl-empty p{margin:0 0 12px;font-size:15px;line-height:1.4;color:var(--ink2)}',
    /* exams */
    '.pl-exams{display:flex;flex-direction:column;gap:8px}',
    '.pl-exam{display:flex;align-items:center;gap:12px;width:100%;padding:12px 16px;border:0;border-radius:16px;text-align:left;color:var(--ink);background:color-mix(in srgb,var(--c) 15%,var(--s1));box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--c) 30%,transparent);transition:transform .18s var(--ease)}',
    '.pl-exam:active{transform:scale(.98)}',
    '.pl-exam.pl-first{padding:16px}',
    '.pl-ex-l{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}',
    '.pl-ex-l small{font-size:12px;font-weight:700;color:var(--c);letter-spacing:.01em}',
    '.pl-ex-l b{font-size:16px;font-weight:600;line-height:1.3;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.pl-first .pl-ex-l b{font-size:17px}',
    '.pl-ex-l span{font-size:13px;color:var(--ink2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.pl-ex-r{flex:none;display:flex;flex-direction:column;align-items:flex-end;line-height:1.05;color:var(--c)}',
    '.pl-ex-r b{font-size:24px;font-weight:700;letter-spacing:-.03em}',
    '.pl-first .pl-ex-r b{font-size:32px}',
    '.pl-ex-r span{font-size:12px;font-weight:600}',
    /* chips */
    '.pl-chips{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;margin:0 -16px;padding:0 16px}',
    '.pl-chips::-webkit-scrollbar{display:none}',
    '.pl-chip{flex:none;height:32px;padding:0 13px;border-radius:16px;border:0;background:var(--fill);font-size:13.5px;font-weight:600;color:var(--ink);display:inline-flex;align-items:center;gap:6px;max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;transition:transform .18s var(--ease),background .18s}',
    '.pl-chip:active{transform:scale(.95)}',
    '.pl-chip[aria-pressed=true]{background:var(--ink);color:var(--s1)}',
    /* groups + rows */
    '.pl-group{display:flex;flex-direction:column;gap:6px}',
    '.pl-gh{display:flex;align-items:baseline;gap:6px;margin:4px 4px 0;font-size:15px;font-weight:700;letter-spacing:-.01em;color:var(--ink)}',
    '.pl-gh .num{font-size:13px;font-weight:600;color:var(--ink2)}',
    '.pl-g-over>.pl-gh{color:var(--red)}.pl-g-today>.pl-gh{color:var(--orange)}',
    '.pl-dtog{border:0;background:none;padding:6px 4px;margin:0;width:100%;text-align:left;border-radius:10px}',
    '.pl-chev{margin-left:auto;display:grid;place-items:center;color:var(--ink3);align-self:center}',
    '.pl-chev svg{width:16px;height:16px;stroke-width:2.4;transition:transform .25s var(--ease)}',
    '.pl-dtog.on .pl-chev svg{transform:rotate(90deg)}',
    '.pl-list{list-style:none;margin:0;padding:0;background:var(--s1);border-radius:16px;overflow:hidden}',
    '.pl-row{position:relative;transition:background .3s}',
    '.pl-row+.pl-row::before,.pl-crow+.pl-crow::before{content:"";position:absolute;top:0;left:48px;right:0;height:.5px;background:var(--sep)}',
    '.pl-line{display:flex;align-items:flex-start;gap:2px;padding:4px 8px 4px 6px}',
    '.pl-chk{flex:none;width:40px;height:44px;border:0;background:none;padding:0;display:grid;place-items:center;color:#fff;border-radius:10px}',
    '.pl-chk::before{content:"";grid-area:1/1;width:22px;height:22px;border-radius:50%;box-shadow:inset 0 0 0 1.75px var(--ink3);transition:background .25s,box-shadow .25s}',
    '.pl-hasc .pl-chk::before{box-shadow:inset 0 0 0 1.75px var(--c)}',
    '.pl-chk svg{grid-area:1/1;width:14px;height:14px;stroke-width:3;opacity:0;transform:scale(.4);transition:opacity .2s,transform .3s var(--ease);position:relative}',
    '.pl-done .pl-chk::before,.pl-chk[aria-checked=true]::before{background:var(--c,var(--blue));box-shadow:none}',
    '.pl-done .pl-chk svg,.pl-chk[aria-checked=true] svg{opacity:1;transform:none}',
    '.pl-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px;border:0;background:none;padding:11px 4px 10px;text-align:left;color:var(--ink);border-radius:10px}',
    '.pl-tw{display:block;font-size:16px;line-height:1.3;overflow-wrap:anywhere}',
    '.pl-tt{background:linear-gradient(currentColor,currentColor) no-repeat 0 58%/0 1.5px;transition:background-size .35s var(--ease),color .3s}',
    '.pl-done .pl-tt{background-size:100% 1.5px;color:var(--ink2)}',
    '.pl-meta{display:flex;flex-wrap:wrap;align-items:center;font-size:13px;line-height:1.35;color:var(--ink2)}',
    '.pl-meta>span{display:inline-flex;align-items:center;gap:5px}',
    '.pl-meta>span+span::before{content:"·";margin:0 6px;color:var(--ink3)}',
    '.pl-over{color:var(--red);font-weight:600}.pl-today{color:var(--orange);font-weight:600}',
    '.pl-k-exam{color:var(--purple);font-weight:600}',
    '.pl-undo{flex:none;align-self:center;height:32px;padding:0 12px;border:0;border-radius:16px;background:var(--fill);color:var(--blue);font-size:14px;font-weight:600}',
    '.pl-new{animation:pl-flash 1.4s var(--ease)}',
    '@keyframes pl-flash{0%,30%{background:color-mix(in srgb,var(--blue) 16%,transparent)}}',
    '.pl-open{background:color-mix(in srgb,var(--fill2) 60%,transparent)}',
    /* editor */
    '.pl-ed{display:flex;flex-direction:column;gap:10px;padding:2px 14px 14px 48px}',
    '.pl-seg{grid-auto-columns:auto}',
    '.pl-seg button{padding:0 8px}',
    '.pl-dt{display:grid;grid-template-columns:1fr 118px 36px;gap:6px;align-items:center}',
    '.pl-clr{min-width:36px;width:36px;height:42px;padding:0}',
    '.pl-clr:disabled{opacity:.35;cursor:default}',
    '.pl-efoot{display:flex;gap:8px;margin-top:2px}',
    '.pl-focus{flex:1}',
    '.pl-del{padding:0 14px}',
    '.pl-del.pl-arm{background:var(--red);color:#fff}',
    /* courses */
    '.pl-courses{display:flex;flex-direction:column;gap:8px;padding:12px;border-radius:18px;background:var(--fill2)}',
    '.pl-courses>.pl-gh{margin-top:0}',
    '.pl-crow{position:relative;display:flex;align-items:center;gap:4px;min-height:56px;padding:4px 6px 4px 18px}',
    '.pl-crow .pl-dot{margin-right:12px}',
    '.pl-crow+.pl-crow::before{left:48px}',
    '.pl-cname{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px;padding:8px 0}',
    '.pl-cname b{font-size:15px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.pl-cname span{font-size:13px;color:var(--ink2)}',
    '.pl-ib{flex:none;min-width:40px;height:40px;border:0;border-radius:10px;background:none;color:var(--ink2);display:grid;place-items:center;font-size:14px;font-weight:600;padding:0 10px}',
    '.pl-ib svg{width:18px;height:18px}',
    '@media (hover:hover){.pl-ib:hover{background:var(--fill2);color:var(--ink)}}',
    '.pl-ib.pl-arm{background:var(--red);color:#fff}',
    '.pl-crow.pl-cedit{flex-direction:column;align-items:stretch;gap:10px;padding:12px}',
    '.pl-cfoot{display:flex;justify-content:flex-end;gap:6px}',
    '.pl-cfoot .btn{min-height:38px;padding:0 16px;font-size:15px}',
    '.pl-cnew{display:flex;flex-direction:column;gap:10px}',
    '.pl-cadd{min-height:42px;padding:0 16px}',
    '.pl-sw{display:grid;grid-template-columns:repeat(8,minmax(0,1fr));gap:4px}',
    '.pl-swb{height:36px;border:0;background:none;padding:0;display:grid;place-items:center;color:#fff;border-radius:10px}',
    '.pl-swb::before{content:"";grid-area:1/1;width:26px;height:26px;border-radius:50%;background:var(--c);transition:transform .18s var(--ease),box-shadow .18s}',
    '.pl-swb svg{grid-area:1/1;width:14px;height:14px;stroke-width:3;opacity:0;position:relative}',
    '.pl-swb[aria-checked=true]::before{box-shadow:0 0 0 2px var(--s1),0 0 0 4px var(--c)}',
    '.pl-courses .pl-swb[aria-checked=true]::before{box-shadow:0 0 0 2px var(--s2),0 0 0 4px var(--c)}',
    '.pl-crow .pl-swb[aria-checked=true]::before{box-shadow:0 0 0 2px var(--s1),0 0 0 4px var(--c)}',
    '.pl-swb[aria-checked=true] svg{opacity:1}',
    '.pl-swb:active::before{transform:scale(.9)}',
    /* scratch pad */
    '.pl-sp{display:flex;flex-direction:column;gap:10px;padding:14px;border-radius:16px;background:var(--s1)}',
    '.pl-sp-h{display:flex;flex-direction:column;gap:1px}',
    '.pl-sp-h b{display:flex;align-items:center;gap:8px;font-size:15px;font-weight:700}',
    '.pl-sp-n{font-size:12px;font-weight:700;color:var(--ink2);background:var(--fill);border-radius:9px;min-width:20px;height:18px;padding:0 6px;display:inline-grid;place-items:center}',
    '.pl-sp-n:empty{display:none}',
    '.pl-sp-h>span{font-size:13px;color:var(--ink2)}',
    '.pl-sp-b{display:flex;flex-direction:column;gap:8px}',
    '.pl-sp-list{list-style:none;margin:0 -6px;padding:0;max-height:240px;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin}',
    '.pl-sp-it{display:flex;align-items:flex-start;gap:2px;position:relative}',
    '.pl-sp-it+.pl-sp-it::before{content:"";position:absolute;top:0;left:38px;right:0;height:.5px;background:var(--sep)}',
    '.pl-chk.pl-sm{width:36px;height:38px}',
    '.pl-chk.pl-sm::before{width:20px;height:20px}',
    '.pl-sp-t{flex:1;min-width:0;padding:9px 2px 8px;font-size:15px;line-height:1.35;overflow-wrap:anywhere}',
    '.pl-sp-x{min-width:36px;height:38px;padding:0;color:var(--ink3)}',
    '.pl-sp-x svg{width:16px;height:16px}',
    '.pl-sp-in{height:40px;font-size:15px}',
    '.pl-sp-add .pl-addb{width:40px;height:40px}',
    '@media (prefers-reduced-motion:reduce){.pl-tt,.pl-chk::before,.pl-chk svg,.pl-chev svg,.pl-row,.pl-exam,.pl-chip,.pl-addb,.pl-swb::before{transition:none!important}.pl-new{animation:none}}'
  ].join('\n');
  function injectCss(doc) {
    doc = doc || document;
    if (doc.getElementById('plancss')) return;
    var s = doc.createElement('style'); s.id = 'plancss'; s.textContent = CSS;
    doc.head.appendChild(s);
  }

  // ---------- public: mount ----------
  function mount(el, o) {
    if (!el) return;
    if (root) unmount();
    injectCss(el.ownerDocument || document);
    root = el; opts = o || {};
    st = load();
    editId = null; adding = false; coursesOpen = false; flashId = null; cEdit = cDelArm = delArm = null; cNewColor = null;
    root.textContent = '';
    var shell = h('div', { cls: 'pl' });
    wrapEl = h('div', { cls: 'pl-wrap' });
    statusEl = h('p', { cls: 'pl-sr', role: 'status', 'aria-live': 'polite' });
    shell.appendChild(wrapEl); shell.appendChild(statusEl);
    root.appendChild(shell);
    render();
  }
  function unmount() {
    if (saveTimer) save();
    Object.keys(pend).forEach(function (id) { clearTimeout(pend[id]); });
    pend = {};
    clearTimeout(delTimer); clearTimeout(statusTimer); clearTimeout(flashTimer); clearTimeout(clockTimer);
    if (root) root.textContent = '';
    root = wrapEl = statusEl = null; opts = {}; editId = null; flashId = null;
  }

  // Other tabs: pick up changes when nothing is being edited here.
  try {
    window.addEventListener('storage', function (e) {
      if (e.key === KEY || e.key === null) {
        st = null;
        if (root && !editId && !cEdit) { data(); render(); }
      }
      if ((e.key === SKEY || e.key === null) && sroot) renderScratch();
    });
  } catch (e) {}

  // Backup restore: sanitize + merge incoming plan / scratch into storage. Returns counts, never throws.
  function importAll(o) {
    var r = { tasks: 0, courses: 0, scratch: 0 };
    try {
      if (!o || typeof o !== 'object') return r;
      if (o.plan && typeof o.plan === 'object' && !Array.isArray(o.plan)) {
        var raw = { courses: Array.isArray(o.plan.courses) ? o.plan.courses.slice(0, 500) : [], tasks: Array.isArray(o.plan.tasks) ? o.plan.tasks.slice(0, 20000) : [] };
        var inc = sanitize(raw), cur = load(), cid = Object.create(null), tid = Object.create(null);
        cur.courses.forEach(function (c) { cid[c.id] = c; });
        cur.tasks.forEach(function (t, i) { tid[t.id] = i; });
        inc.courses.forEach(function (c) { if (!cid[c.id] && cur.courses.length < MAX_COURSES) { cid[c.id] = c; cur.courses.push(c); r.courses++; } });
        inc.tasks.forEach(function (t) {
          if (t.course && !cid[t.course]) t.course = null;
          if (t.id in tid) { var c = cur.tasks[tid[t.id]]; if (t.at > c.at) { cur.tasks[tid[t.id]] = t; r.tasks++; } }
          else if (cur.tasks.length < MAX_TASKS) { tid[t.id] = cur.tasks.length; cur.tasks.push(t); r.tasks++; }
        });
        if (r.tasks || r.courses) { localStorage.setItem(KEY, JSON.stringify(cur)); st = null; if (root && !editId && !cEdit) { data(); render(); } }
      }
      if (o.scratch && typeof o.scratch === 'object' && !Array.isArray(o.scratch)) {
        var si = sanitizeScratch(o.scratch), sc = loadScratch(), nk = Object.keys(si).filter(function (k) { return !Object.prototype.hasOwnProperty.call(sc, k); });
        if (nk.length) {
          nk.forEach(function (k) { sc[k] = si[k]; });
          var ks = Object.keys(sc); if (ks.length > MAX_SESS) ks.slice(0, ks.length - MAX_SESS).forEach(function (k) { delete sc[k]; });
          localStorage.setItem(SKEY, JSON.stringify(sc));
          r.scratch = nk.filter(function (k) { return k in sc; }).length;
          if (sroot) renderScratch();
        }
      }
    } catch (e) {}
    return r;
  }

  window.PLAN = {
    mount: mount, unmount: unmount, handleKey: handleKey,
    upcoming: upcoming, complete: complete,
    mountScratch: mountScratch, unmountScratch: unmountScratch, scratch: scratch, scratchToTasks: scratchToTasks,
    importAll: importAll, _sanitize: sanitize, _sanitizeScratch: sanitizeScratch, _dueText: dueText, _bucket: bucket
  };
})();
