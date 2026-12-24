/* Flight Timer: Ramp board. A dot-matrix ramp sign (amber on black) for the next thing on your calendar.
 * Lazy-loaded by app.js. window.BOARD = { open(ctx), close(), refresh(), _: pure helpers for tests }
 *   ctx() -> { fl: {to, eta} | null  (plane of the running session), wx: {code, t, w, F} | null  (the app's weather) }
 * Sources (all stay on this device, key 'ft2.board', which is NOT in the app's backup list, so it never reaches backups or share links):
 *   the Planner's dated tasks (read from 'ft2.plan'), imported .ics files, and one .ics subscription address,
 *   fetched through /api/ics (an allow-listed relay; the address is a secret and is only ever shown masked).
 * User text is written with textContent only.
 */
(function (g) {
  'use strict';
  var KEY = 'ft2.board', MIN = 6e4, HOUR = 36e5, DAY = 864e5, REFRESH = 15 * MIN, MAX_EV = 4000, MAX_FILES = 5, MAX_TXT = 5e6, MAX_WORK = 4e5;
  var HOSTS = /^(calendar\.google\.com|outlook\.office365\.com|outlook\.live\.com|p\d{1,3}-caldav\.icloud\.com)$/i;
  var pad = function (n) { return (n < 10 ? '0' : '') + n; };

  // ---------- time zones (no library: Intl does the work) ----------
  // Windows zone names, as Outlook and Exchange write them (the Unicode CLDR windowsZones list)
  var WIN = Object.create(null);
  ('AUS Central Standard Time=Australia/Darwin|AUS Eastern Standard Time=Australia/Sydney|Afghanistan Standard Time=Asia/Kabul|Alaskan Standard Time=America/Anchorage|Aleutian Standard Time=America/Adak|Altai Standard Time=Asia/Barnaul|Arab Standard Time=Asia/Riyadh|Arabian Standard Time=Asia/Dubai|Arabic Standard Time=Asia/Baghdad|Argentina Standard Time=America/Buenos_Aires|Astrakhan Standard Time=Europe/Astrakhan|Atlantic Standard Time=America/Halifax|Aus Central W. Standard Time=Australia/Eucla|Azerbaijan Standard Time=Asia/Baku|Azores Standard Time=Atlantic/Azores|Bahia Standard Time=America/Bahia|Bangladesh Standard Time=Asia/Dhaka|Belarus Standard Time=Europe/Minsk|Bougainville Standard Time=Pacific/Bougainville|Canada Central Standard Time=America/Regina|Cape Verde Standard Time=Atlantic/Cape_Verde|Caucasus Standard Time=Asia/Yerevan|Cen. Australia Standard Time=Australia/Adelaide|Central America Standard Time=America/Guatemala|Central Asia Standard Time=Asia/Bishkek|Central Brazilian Standard Time=America/Cuiaba|Central Europe Standard Time=Europe/Budapest|Central European Standard Time=Europe/Warsaw|Central Pacific Standard Time=Pacific/Guadalcanal|Central Standard Time=America/Chicago|Central Standard Time (Mexico)=America/Mexico_City|Chatham Islands Standard Time=Pacific/Chatham|China Standard Time=Asia/Shanghai|Cuba Standard Time=America/Havana|Dateline Standard Time=Etc/GMT+12|E. Africa Standard Time=Africa/Nairobi|E. Australia Standard Time=Australia/Brisbane|E. Europe Standard Time=Europe/Chisinau|E. South America Standard Time=America/Sao_Paulo|Easter Island Standard Time=Pacific/Easter|Eastern Standard Time=America/New_York|Eastern Standard Time (Mexico)=America/Cancun|Egypt Standard Time=Africa/Cairo|Ekaterinburg Standard Time=Asia/Yekaterinburg|FLE Standard Time=Europe/Kiev|Fiji Standard Time=Pacific/Fiji|GMT Standard Time=Europe/London|GTB Standard Time=Europe/Bucharest|Georgian Standard Time=Asia/Tbilisi|Greenland Standard Time=America/Godthab|Greenwich Standard Time=Atlantic/Reykjavik|Haiti Standard Time=America/Port-au-Prince|Hawaiian Standard Time=Pacific/Honolulu|India Standard Time=Asia/Calcutta|Iran Standard Time=Asia/Tehran|Israel Standard Time=Asia/Jerusalem|Jordan Standard Time=Asia/Amman|Kaliningrad Standard Time=Europe/Kaliningrad|Korea Standard Time=Asia/Seoul|Libya Standard Time=Africa/Tripoli|Line Islands Standard Time=Pacific/Kiritimati|Lord Howe Standard Time=Australia/Lord_Howe|Magadan Standard Time=Asia/Magadan|Magallanes Standard Time=America/Punta_Arenas|Marquesas Standard Time=Pacific/Marquesas|Mauritius Standard Time=Indian/Mauritius|Middle East Standard Time=Asia/Beirut|Montevideo Standard Time=America/Montevideo|Morocco Standard Time=Africa/Casablanca|Mountain Standard Time=America/Denver|Mountain Standard Time (Mexico)=America/Mazatlan|Myanmar Standard Time=Asia/Rangoon|N. Central Asia Standard Time=Asia/Novosibirsk|Namibia Standard Time=Africa/Windhoek|Nepal Standard Time=Asia/Katmandu|New Zealand Standard Time=Pacific/Auckland|Newfoundland Standard Time=America/St_Johns|Norfolk Standard Time=Pacific/Norfolk|North Asia East Standard Time=Asia/Irkutsk|North Asia Standard Time=Asia/Krasnoyarsk|North Korea Standard Time=Asia/Pyongyang|Omsk Standard Time=Asia/Omsk|Pacific SA Standard Time=America/Santiago|Pacific Standard Time=America/Los_Angeles|Pacific Standard Time (Mexico)=America/Tijuana|Pakistan Standard Time=Asia/Karachi|Paraguay Standard Time=America/Asuncion|Qyzylorda Standard Time=Asia/Qyzylorda|Romance Standard Time=Europe/Paris|Russia Time Zone 10=Asia/Srednekolymsk|Russia Time Zone 11=Asia/Kamchatka|Russia Time Zone 3=Europe/Samara|Russian Standard Time=Europe/Moscow|SA Eastern Standard Time=America/Cayenne|SA Pacific Standard Time=America/Bogota|SA Western Standard Time=America/La_Paz|SE Asia Standard Time=Asia/Bangkok|Saint Pierre Standard Time=America/Miquelon|Sakhalin Standard Time=Asia/Sakhalin|Samoa Standard Time=Pacific/Apia|Sao Tome Standard Time=Africa/Sao_Tome|Saratov Standard Time=Europe/Saratov|Singapore Standard Time=Asia/Singapore|South Africa Standard Time=Africa/Johannesburg|South Sudan Standard Time=Africa/Juba|Sri Lanka Standard Time=Asia/Colombo|Sudan Standard Time=Africa/Khartoum|Syria Standard Time=Asia/Damascus|Taipei Standard Time=Asia/Taipei|Tasmania Standard Time=Australia/Hobart|Tocantins Standard Time=America/Araguaina|Tokyo Standard Time=Asia/Tokyo|Tomsk Standard Time=Asia/Tomsk|Tonga Standard Time=Pacific/Tongatapu|Transbaikal Standard Time=Asia/Chita|Turkey Standard Time=Europe/Istanbul|Turks And Caicos Standard Time=America/Grand_Turk|US Eastern Standard Time=America/Indianapolis|US Mountain Standard Time=America/Phoenix|UTC=Etc/UTC|UTC+12=Etc/GMT-12|UTC+13=Etc/GMT-13|UTC-02=Etc/GMT+2|UTC-08=Etc/GMT+8|UTC-09=Etc/GMT+9|UTC-11=Etc/GMT+11|Ulaanbaatar Standard Time=Asia/Ulaanbaatar|Venezuela Standard Time=America/Caracas|Vladivostok Standard Time=Asia/Vladivostok|Volgograd Standard Time=Europe/Volgograd|W. Australia Standard Time=Australia/Perth|W. Central Africa Standard Time=Africa/Lagos|W. Europe Standard Time=Europe/Berlin|W. Mongolia Standard Time=Asia/Hovd|West Asia Standard Time=Asia/Tashkent|West Bank Standard Time=Asia/Hebron|West Pacific Standard Time=Pacific/Port_Moresby|Yakutsk Standard Time=Asia/Yakutsk|Yukon Standard Time=America/Whitehorse').split('|').forEach(function (p) { var i = p.indexOf('='); WIN[p.slice(0, i)] = p.slice(i + 1); });
  WIN['tzone://Microsoft/Utc'] = 'UTC';
  var dtf = Object.create(null), bad = Object.create(null), offs = Object.create(null);
  function zone(tz) { // canonical IANA name the device understands, or null
    if (!tz) return null;
    var name = WIN[tz] || tz;
    if (dtf[name]) return name;
    if (bad[tz]) return null;
    var cand = [name, name.split('/').slice(-3).join('/'), name.split('/').slice(-2).join('/')]; // "/mozilla.org/20050126_1/America/New_York"
    for (var i = 0; i < cand.length; i++) {
      if (dtf[cand[i]]) return cand[i];
      try { dtf[cand[i]] = new Intl.DateTimeFormat('en-US', { timeZone: cand[i], hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }); return cand[i]; } catch (e) { /* next */ }
    }
    bad[tz] = 1; return null;
  }
  // day number (days since 1970); month is 0-based and may overflow
  function dayNo(y, mo, d) { return Math.floor(Date.UTC(y, mo, d) / DAY); }
  function weekday(dn) { return ((dn + 4) % 7 + 7) % 7; } // 0 = Sunday
  function nthDay(y, mo, nth, dow) { // the nth (-1 = last) such weekday of a month
    if (nth > 0) { var a = dayNo(y, mo, 1); return a + (dow - weekday(a) + 7) % 7 + (nth - 1) * 7; }
    var z = dayNo(y, mo + 1, 0); return z - (weekday(z) - dow + 7) % 7 + (nth + 1) * 7;
  }
  // offset of a zone described by the calendar's own VTIMEZONE: {std: ms, dst: ms, on: [month, nth, weekday, hour, minute], off: [...]}
  function ruleOffset(ms, z) {
    if (!z.on || !z.off) return z.std;
    var y = new Date(ms + z.std).getUTCFullYear();
    var at = function (r, before) { return nthDay(y, r[0] - 1, r[1], r[2]) * DAY + r[3] * HOUR + r[4] * MIN - before; };
    var a = at(z.on, z.std), b = at(z.off, z.dst);
    return (a < b ? ms >= a && ms < b : ms >= a || ms < b) ? z.dst : z.std;
  }
  function offsetAt(ms, tz) { // zone offset in ms at an instant (east of UTC is positive)
    if (typeof tz !== 'string') return ruleOffset(ms, tz);
    if (tz === 'UTC') return 0;
    var c = offs[tz] || (offs[tz] = new Map()), day = Math.floor(ms / DAY), o = c.get(day);
    if (o === undefined) { // the same at both ends of the day means the same all day
      var a = edge(c, day, tz);
      o = a === edge(c, day + 1, tz) ? a : null;
      if (c.size > 20000) c.clear();
      c.set(day, o);
    }
    return o === null ? readOffset(ms, tz) : o;
  }
  function edge(c, day, tz) { var k = 'e' + day, o = c.get(k); if (o === undefined) c.set(k, o = readOffset(day * DAY, tz)); return o; }
  function readOffset(ms, tz) {
    var p = {}, s = Math.floor(ms / 1000) * 1000;
    dtf[tz].formatToParts(new Date(s)).forEach(function (x) { p[x.type] = +x.value; });
    return Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second) - s;
  }
  // wall-clock fields in a zone (or the device's own zone when tz is null) -> instant.
  // As RFC 5545 says: a time that happens twice means the first; a time skipped by the clocks uses the offset from before.
  function wallToMs(w, tz) {
    if (!tz || typeof tz === 'string') tz = zone(tz);
    if (!tz) return new Date(w[0], w[1] - 1, w[2], w[3], w[4], w[5]).getTime();
    var guess = Date.UTC(w[0], w[1] - 1, w[2], w[3], w[4], w[5]), o1 = offsetAt(guess - DAY, tz), o2 = offsetAt(guess + DAY, tz);
    if (o1 === o2) return guess - o1;
    var t1 = guess - o1, t2 = guess - o2, ok1 = offsetAt(t1, tz) === o1, ok2 = offsetAt(t2, tz) === o2;
    return ok1 && ok2 ? Math.min(t1, t2) : ok2 ? t2 : t1;
  }

  // ---------- ICS parsing ----------
  function unfold(text) { return String(text).replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n'); }
  function unesc(v) { return String(v).replace(/\\([nN,;\\])/g, function (_, c) { return c === 'n' || c === 'N' ? '\n' : c; }); }
  function parseLine(line) {
    var q = false, i, c, colon = -1;
    for (i = 0; i < line.length; i++) { c = line[i]; if (c === '"') q = !q; else if (c === ':' && !q) { colon = i; break; } }
    if (colon < 1) return null;
    var head = line.slice(0, colon), v = line.slice(colon + 1), parts = [], cur = '';
    q = false;
    for (i = 0; i < head.length; i++) { c = head[i]; if (c === '"') { q = !q; cur += c; } else if (c === ';' && !q) { parts.push(cur); cur = ''; } else cur += c; }
    parts.push(cur);
    var p = {};
    for (i = 1; i < parts.length; i++) { var k = parts[i].indexOf('='); if (k > 0) p[parts[i].slice(0, k).toUpperCase()] = parts[i].slice(k + 1).replace(/^"|"$/g, ''); }
    return { n: parts[0].toUpperCase(), p: p, v: v };
  }
  // one DTSTART/DTEND/EXDATE/UNTIL value -> {ms, allDay, tz, w, q}  (tz null = the device's zone; q: the zone is unknown)
  function parseDT(pr, floatTz, vz) {
    var v = pr.v.trim(), m;
    if (pr.p.VALUE === 'DATE' || /^\d{8}$/.test(v)) {
      m = /^(\d{4})(\d\d)(\d\d)/.exec(v); if (!m) return null;
      var w0 = [+m[1], +m[2], +m[3], 0, 0, 0]; return { ms: wallToMs(w0, null), allDay: true, tz: null, w: w0 };
    }
    m = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)?(Z)?$/i.exec(v); if (!m) return null;
    var w = [+m[1], +m[2], +m[3], +m[4], +m[5], +(m[6] || 0)];
    if (w[1] < 1 || w[1] > 12 || w[2] < 1 || w[2] > 31 || w[3] > 24 || w[4] > 59 || w[5] > 60) return null;
    var id = m[7] ? null : pr.p.TZID, tz = m[7] ? 'UTC' : id ? zone(id) || (vz && vz[id]) || null : null;
    return { ms: wallToMs(w, tz || floatTz || null), allDay: false, tz: tz, w: w, q: !!id && !tz };
  }
  var DOW = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
  // {f, i, c, u, d: [[ordinal or 0, weekday]], md, m, sp, ws}; bad: a repeat this board cannot work out
  function parseRule(v) {
    var o = {};
    String(v).split(';').forEach(function (kv) { var i = kv.indexOf('='); if (i > 0) o[kv.slice(0, i).trim().toUpperCase()] = kv.slice(i + 1).trim(); });
    if (!/^(DAILY|WEEKLY|MONTHLY|YEARLY)$/.test(o.FREQ || '')) return { bad: 1 };
    if (o.BYYEARDAY || o.BYWEEKNO || o.BYHOUR || o.BYMINUTE || o.BYSECOND) return { bad: 1 };
    var r = { f: o.FREQ, i: Math.max(1, Math.min(999, parseInt(o.INTERVAL, 10) || 1)) }, ok = true;
    if (o.COUNT && +o.COUNT > 0) r.c = Math.min(5000, +o.COUNT | 0);
    // lists are de-duplicated: a list of a thousand MOs is one MO, not a thousand times the work
    var list = function (s, one) { var seen = Object.create(null), out = []; s.split(',').forEach(function (x) { x = x.trim().toUpperCase(); if (seen[x]) return; seen[x] = 1; if (out.length < 70) out.push(one(x)); else ok = false; }); return out; };
    var nums = function (s, max) { return list(s, function (x) { var n = +x; if (!n || n % 1 || Math.abs(n) > max) ok = false; return n; }); };
    if (o.BYDAY) r.d = list(o.BYDAY, function (d) { var m = /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/.exec(d); if (!m) { ok = false; return [0, 0]; } return [+(m[1] || 0), DOW[m[2]]]; });
    if (o.BYMONTHDAY) r.md = nums(o.BYMONTHDAY, 31);
    if (o.BYMONTH) r.m = nums(o.BYMONTH, 12);
    if (o.BYSETPOS) r.sp = nums(o.BYSETPOS, 366);
    if (o.WKST && DOW[o.WKST.toUpperCase()] != null) r.ws = DOW[o.WKST.toUpperCase()];
    if (o.UNTIL) r.u = o.UNTIL.slice(0, 20);
    return ok ? r : { bad: 1 };
  }
  // a repeat that cannot be worked out (the second test is for events saved by the older version, which kept no ordinals)
  function unreadable(r) { return !!r && (!!r.bad || !!r.nth && !(r.d && typeof r.d[0] === 'object')); }
  // the calendar's own zone definitions, for names the device does not know ("Customized Time Zone" and the like)
  function vzOffset(v) { var m = /^([+-])(\d\d)(\d\d)/.exec(String(v).trim()); return m ? (m[1] === '-' ? -1 : 1) * (m[2] * HOUR + m[3] * MIN) : null; }
  function readZones(lines) {
    var out = Object.create(null), id = null, obs = null, list = [];
    for (var i = 0; i < lines.length; i++) {
      if (!/^(BEGIN|END|TZID|TZOFFSET|DTSTART|RRULE|RDATE)/i.test(lines[i])) continue;
      var pl = parseLine(lines[i]); if (!pl) continue;
      var v = pl.v.trim().toUpperCase();
      if (pl.n === 'BEGIN' && v === 'VTIMEZONE') { id = ''; list = []; obs = null; }
      else if (id === null) continue;
      else if (pl.n === 'BEGIN') obs = { kind: v };
      else if (pl.n === 'END' && v === 'VTIMEZONE') { var z = makeZone(list); if (id && z) out[id] = z; id = null; }
      else if (pl.n === 'END') { if (obs && list.length < 200) list.push(obs); obs = null; }
      else if (pl.n === 'TZID') id = pl.v;
      else if (obs) obs[pl.n] = pl.v.trim();
    }
    return out;
  }
  function makeZone(list) {
    var last = {}, year = new Date().getUTCFullYear();
    list.forEach(function (o) {
      var u = /UNTIL=(\d{4})/i.exec(o.RRULE || ''); if (u && +u[1] < year) return; // a rule that has ended
      if (!last[o.kind] || String(o.DTSTART) > String(last[o.kind].DTSTART)) last[o.kind] = o;
    });
    var st = last.STANDARD, dl = last.DAYLIGHT;
    if (!st && !dl) return null;
    var std = vzOffset((st || dl).TZOFFSETTO); if (std === null) return null;
    if (!st || !dl) return { std: std };
    // summer time given as a list of dates, newer than the winter rule: not worked out here, so the event is flagged
    if (!dl.RRULE) return dl.RDATE || String(dl.DTSTART) > String(st.DTSTART) ? null : { std: std };
    var when = function (o) {
      var r = parseRule(o.RRULE || ''), t = /T(\d\d)(\d\d)/.exec(o.DTSTART || '');
      return r.f === 'YEARLY' && r.m && r.d && r.d[0][0] && !r.md && t ? [r.m[0], r.d[0][0], r.d[0][1], +t[1], +t[2]] : null;
    };
    var dst = vzOffset(dl.TZOFFSETTO), on = when(dl), off = when(st);
    return dst !== null && on && off ? { std: std, dst: dst, on: on, off: off } : null;
  }
  // text -> raw events [{u, t, l, s, e, a, tz, w, r, x, o}] (never throws; unknown parts are ignored)
  function parseICS(text, now) {
    var out = [];
    try {
      var lines = unfold(text), vz = readZones(lines), depth = 0, cur = null;
      for (var li = 0; li < lines.length && out.length < 6 * MAX_EV; li++) {
        var ln = lines[li]; if (!ln) continue;
        var pl = parseLine(ln); if (!pl) continue;
        if (pl.n === 'BEGIN') { if (cur) depth++; else if (pl.v.trim().toUpperCase() === 'VEVENT') { cur = { pr: Object.create(null) }; depth = 0; } continue; }
        if (pl.n === 'END') { if (!cur) continue; if (depth > 0) { depth--; continue; } if (pl.v.trim().toUpperCase() === 'VEVENT') { try { var ev = build(cur.pr, vz); if (ev) out.push(ev); } catch (x) { /* skip this one */ } cur = null; } continue; }
        if (cur && depth === 0) (cur.pr[pl.n] = cur.pr[pl.n] || []).push(pl);
      }
    } catch (e) { /* keep what we have */ }
    return out.length > MAX_EV ? trim(out, now == null ? Date.now() : now) : out;
  }
  // too many to keep: repeating and coming events first (soonest first), then the latest of the old ones
  function trim(raws, now) {
    var old = now - 2 * DAY, oldDay = new Date(old).toISOString().slice(0, 10).replace(/-/g, '');
    var rank = function (r) {
      if (r.r && !(r.r.u && r.r.u.slice(0, 8) < oldDay)) return 0;
      return Math.max(r.e, r.o || 0) > old || (r.rd && r.rd.some(function (d) { return d[0] > old; })) ? 1 : 2;
    };
    return raws.map(function (r) { return { r: r, k: rank(r) }; }).sort(function (a, b) { return a.k - b.k || (a.k === 2 ? b.r.s - a.r.s : a.r.s - b.r.s); }).slice(0, MAX_EV).map(function (x) { return x.r; });
  }
  function addDays(w, n, tz) { return wallToMs([w[0], w[1], w[2] + n, w[3], w[4], w[5]], tz); }
  function build(pr, vz) {
    var one = function (k) { return pr[k] && pr[k][0]; };
    var gone = one('STATUS') && /^CANCELLED$/i.test(one('STATUS').v.trim()), rid = one('RECURRENCE-ID');
    if (gone && !rid) return null; // a cancelled single instance is kept (k), to hide the one it replaces
    var ds = one('DTSTART') || rid; if (!ds) return null;
    var s = parseDT(ds, null, vz); if (!s) return null;
    var e = null, de = one('DTEND'), du = one('DURATION'), m, nd = null;
    if (de) { e = parseDT(de, s.tz, vz); if (e && e.ms < s.ms) e = null; }
    else if (du && (m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(du.v.trim())) && m[1] !== '-') {
      // days and weeks are calendar days (the clock time stays); hours and minutes are exact
      var days = (+m[2] || 0) * 7 + (+m[3] || 0), rest = (+m[4] || 0) * HOUR + (+m[5] || 0) * MIN + (+m[6] || 0) * 1000;
      nd = [days, rest]; e = { ms: (days ? addDays(s.w, days, s.tz) : s.ms) + rest };
    }
    var end = e ? e.ms : s.allDay ? addDays(s.w, 1, null) : s.ms;
    if (s.allDay && end <= s.ms) end = addDays(s.w, 1, null);
    var title = unesc((one('SUMMARY') || { v: '' }).v).replace(/\s+/g, ' ').trim().slice(0, 120) || 'Untitled';
    var raw = { u: (one('UID') ? one('UID').v : '').slice(0, 200), t: title, l: unesc((one('LOCATION') || { v: '' }).v).replace(/\s+/g, ' ').trim().slice(0, 120), s: s.ms, e: end, a: s.allDay ? 1 : 0, tz: s.tz, w: s.w };
    if (nd) raw.nd = nd;
    var rr = one('RRULE'); if (rr && !rid) raw.r = parseRule(rr.v);
    if (s.q || unreadable(raw.r)) { raw.q = 1; raw.t = title.slice(0, 100) + ' (check time)'; } // never a doubtful time without saying so
    var each = function (k, fn) { var n = 0; (pr[k] || []).forEach(function (x) { x.v.split(',').forEach(function (v) { if (n++ < 4000) fn(x.p, v.trim()); }); }); };
    each('EXDATE', function (p, v) { var t = parseDT({ n: 'EXDATE', p: p, v: v }, s.tz, vz); if (!t) return; if (t.allDay && !s.allDay) (raw.xd = raw.xd || []).push(dayNo(t.w[0], t.w[1] - 1, t.w[2])); else (raw.x = raw.x || []).push(t.ms); });
    each('RDATE', function (p, v) {
      var part = v.split('/'), t = parseDT({ n: 'RDATE', p: p.VALUE === 'PERIOD' ? { TZID: p.TZID } : p, v: part[0] }, s.tz, vz); if (!t) return;
      var u = part[1] ? parseDT({ n: 'RDATE', p: { TZID: p.TZID }, v: part[1] }, t.tz, vz) : null; (raw.rd = raw.rd || []).push([t.ms, u ? u.ms : t.ms + (end - s.ms)]);
    });
    if (rid) {
      var o = parseDT(rid, s.tz, vz);
      if (o) { raw.o = o.ms; if (/^THISANDFUTURE$/i.test(rid.p.RANGE || '')) raw.f = dayNo(s.w[0], s.w[1] - 1, s.w[2]) - dayNo(o.w[0], o.w[1] - 1, o.w[2]); }
      if (gone) raw.k = 1;
    }
    return raw;
  }

  // ---------- recurrence ----------
  // the days (day numbers) a rule picks in its k-th period, in order
  function period(rule, w, dn0, k) {
    var f = rule.f, out = [], i;
    var dows = rule.d && rule.d.map(function (x) { return typeof x === 'number' ? x : x[1]; }); // (numbers: saved by the older version)
    var nth = function (x, i0, n) { return !x[0] || x[0] === Math.floor(i0 / 7) + 1 || x[0] === -(Math.floor((n - 1 - i0) / 7) + 1); }; // day i0 of a span of n days
    var byDay = function (dn, i0, n) { return rule.d.some(function (x) { return x[1] === weekday(dn) && nth(x, i0, n); }); };
    var inMonth = function (y, mo) { // mo 0-based
      var first = dayNo(y, mo, 1), len = dayNo(y, mo + 1, 1) - first;
      for (var d = 1; d <= len; d++) {
        if (rule.md) { if (rule.md.indexOf(d) < 0 && rule.md.indexOf(d - len - 1) < 0) continue; }
        else if (!rule.d && d !== w[2]) continue;
        if (rule.d && !byDay(first + d - 1, d - 1, len)) continue;
        out.push(first + d - 1);
      }
    };
    var monthOk = function (mo) { return !rule.m || rule.m.indexOf(mo + 1) >= 0; };
    var dayOk = function (dn) {
      if (!rule.m && !rule.md) return true;
      var d = new Date(dn * DAY), mo = d.getUTCMonth(), date = d.getUTCDate();
      return monthOk(mo) && (!rule.md || rule.md.indexOf(date) >= 0 || rule.md.indexOf(date - new Date(Date.UTC(d.getUTCFullYear(), mo + 1, 0)).getUTCDate() - 1) >= 0);
    };
    if (f === 'DAILY') { var day = dn0 + k * rule.i; if (dayOk(day) && (!dows || dows.indexOf(weekday(day)) >= 0)) out.push(day); }
    else if (f === 'WEEKLY') {
      var ws = rule.ws == null ? 1 : rule.ws, start = dn0 - (weekday(dn0) - ws + 7) % 7 + k * 7 * rule.i;
      for (i = 0; i < 7; i++) if ((dows || [weekday(dn0)]).indexOf(weekday(start + i)) >= 0 && dayOk(start + i)) out.push(start + i);
    } else if (f === 'MONTHLY') {
      var at = w[1] - 1 + k * rule.i, mm = at % 12;
      if (monthOk(mm)) inMonth(w[0] + Math.floor(at / 12), mm);
    } else {
      var year = w[0] + k * rule.i;
      if (rule.d && !rule.m && !rule.md) { // "20th Monday of the year", or every such weekday
        var a = dayNo(year, 0, 1), n = dayNo(year + 1, 0, 1) - a;
        for (i = 0; i < n; i++) if (byDay(a + i, i, n)) out.push(a + i);
      } else {
        var months = rule.m ? rule.m.slice().sort(function (p, q) { return p - q; }) : rule.md ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [w[1]];
        for (i = 0; i < months.length; i++) inMonth(year, months[i] - 1);
      }
    }
    if (rule.sp) out = out.filter(function (x, j) { return rule.sp.indexOf(j + 1) >= 0 || rule.sp.indexOf(j - out.length) >= 0; });
    return out;
  }
  // raw events -> concrete instances [{id, t, l, s, e, a}] that touch [from, to]
  function expand(raws, from, to) {
    var out = [], skip = Object.create(null), later = Object.create(null), budget = MAX_WORK;
    raws.forEach(function (r) { if (r.o == null) return; skip[r.u + '|' + r.o] = 1; if (r.f != null) (later[r.u] = later[r.u] || []).push(r); });
    Object.keys(later).forEach(function (u) { later[u].sort(function (a, b) { return a.o - b.o; }); });
    var fits = function (s, e) { return e > from && s < to || e === s && s >= from && s < to; };
    var fromDay = Math.floor(from / DAY), last = Math.ceil(to / DAY) + 2;
    var series = function (r) {
      var dur = r.e - r.s, rule = r.r, w = r.w, dn0 = dayNo(w[0], w[1] - 1, w[2]), ex = Object.create(null), seen = Object.create(null), made = 0;
      (r.x || []).forEach(function (x) { ex[x] = 1; });
      // one instance that would start at s (dn: its date in the event's zone, when it comes from the rule)
      var add = function (s, e, dn) {
        if (ex[s] || seen[s] || skip[r.u + '|' + s] || (r.xd && dn != null && r.xd.indexOf(dn) >= 0)) return;
        seen[s] = 1;
        var src = r, mv = later[r.u];
        if (mv && dn != null) for (var j = 0; j < mv.length; j++) if (mv[j].o < s) src = mv[j]; // "this and all following" changes
        if (src !== r) {
          if (src.k) return;
          var at = new Date((dn + src.f) * DAY);
          s = wallToMs([at.getUTCFullYear(), at.getUTCMonth() + 1, at.getUTCDate(), src.w[3], src.w[4], src.w[5]], src.tz);
          e = s + (src.e - src.s);
        }
        if (fits(s, e) && made < 400) { made++; out.push(inst(src, s, e)); }
      };
      (r.rd || []).forEach(function (d) { add(d[0], d[1], null); });
      if (!rule || unreadable(rule)) { add(r.s, r.e, null); return; } // an unreadable repeat: the first one only
      var f = rule.f, n = 0, until = Infinity, untilDay = Infinity;
      if (rule.u) { var t = parseDT({ n: 'UNTIL', p: {}, v: rule.u }, r.tz); if (t) { if (t.allDay) untilDay = dayNo(t.w[0], t.w[1] - 1, t.w[2]); else until = /Z$/i.test(rule.u) ? t.ms : wallToMs(t.w, r.tz); } }
      var first = fromDay - Math.ceil(dur / DAY) - 2;
      var one = function (dn) { // false: the rule has finished
        if (dn > untilDay || dn > last || rule.c && n >= rule.c) return false;
        n++; budget--;
        if (dn < first) return true; // long ago: counted, not worked out
        var d = new Date(dn * DAY), wall = [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), w[3], w[4], w[5]], s = dn === dn0 ? r.s : wallToMs(wall, r.tz);
        if (s > until) return false;
        var e = r.a ? addDays(wall, Math.round(dur / DAY), null) : r.nd ? (r.nd[0] ? addDays(wall, r.nd[0], r.tz) : s) + r.nd[1] : s + dur;
        add(s, e, dn); return true;
      };
      if (!one(dn0)) return; // DTSTART is always the first one, as calendar apps show it
      var k = 0;
      if (!rule.c && first > dn0) { // jump to just before the window, a whole number of intervals
        var gap = first - dn0;
        k = Math.max(0, Math.floor((f === 'DAILY' ? gap : f === 'WEEKLY' ? gap / 7 : f === 'MONTHLY' ? gap / 31 : gap / 366) / rule.i) - 1);
      }
      for (; budget > 0; k++) {
        budget -= f === 'YEARLY' ? 12 : f === 'MONTHLY' ? 4 : 1;
        // stop once the period itself starts past the end (this also ends rules that never match, like 30 February)
        var near = f === 'DAILY' ? dn0 + k * rule.i : f === 'WEEKLY' ? dn0 - 6 + k * 7 * rule.i : f === 'MONTHLY' ? dayNo(w[0], w[1] - 1 + k * rule.i, 1) : dayNo(w[0] + k * rule.i, 0, 1);
        if (!(near <= last && near <= untilDay + 1 && near * DAY <= until + 2 * DAY)) return;
        var days = period(rule, w, dn0, k);
        for (var i = 0; i < days.length; i++) if (days[i] > dn0 && !one(days[i])) return;
      }
    };
    raws.forEach(function (r) {
      if (r.k) return;
      if (!r.r && !r.rd) { if (fits(r.s, r.e)) out.push(inst(r, r.s, r.e)); return; }
      // past the work limit only the first date is shown
      if (budget > 0) series(r); else if (fits(r.s, r.e)) out.push(inst(r, r.s, r.e));
    });
    return out;
  }
  function inst(r, s, e) { return { id: (r.u || r.t) + '@' + s, t: r.t, l: r.l, s: s, e: e, a: !!r.a }; }

  // ---------- next event, tags, countdown ----------
  // The event on the board: the one running (the latest to have started), else the soonest to start.
  function pick(events, now) {
    var timed = events.filter(function (x) { return !x.a && Math.max(x.e, x.s + 5 * MIN) > now; }).sort(function (a, b) { return a.s - b.s || a.t.localeCompare(b.t); });
    var run = timed.filter(function (x) { return x.s <= now; }), up = timed.filter(function (x) { return x.s > now; });
    var cur = run.length ? run[run.length - 1] : up[0] || null;
    var next = up.filter(function (x) { return x !== cur; })[0] || null;
    var today = events.filter(function (x) { return x.a && x.s <= now && x.e > now; }).map(function (x) { return x.t; });
    return { cur: cur, next: next, today: today };
  }
  var STOP = /^(THE|A|AN|OF|TO|AND|WITH|FOR|IN|ON|AT|MY)$/;
  function tagOf(title, map) {
    var key = String(title || '').trim().toLowerCase();
    if (map && Object.prototype.hasOwnProperty.call(map, key) && /^[A-Z0-9]{1,3}$/.test(map[key])) return map[key];
    var words = String(title || '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').split(/\s+/).filter(Boolean), keep = words.filter(function (w) { return !STOP.test(w); });
    if (keep.length) words = keep;
    if (!words.length) return '---';
    if (words.length >= 3) return words[0][0] + words[1][0] + words[2][0];
    var t = words[0].slice(0, 3);
    if (t.length < 3 && words[1]) t = (t + words[1]).slice(0, 3);
    return (t + '---').slice(0, 3);
  }
  // msToStart > 0: "-0:12" counting down; at or after the start: "+0:05"
  function fmtCount(d) {
    var up = d <= 0, m = up ? Math.floor(-d / MIN) : Math.ceil(d / MIN), h = Math.floor(m / 60), sign = up ? '+' : '-';
    return { sign: sign, up: up, text: h >= 100 ? sign + Math.floor(h / 24) + 'D' + pad(h % 24) + 'H' : sign + h + ':' + pad(m % 60) };
  }
  var hm = function (ms) { var m = Math.max(0, Math.ceil(ms / MIN)); return Math.floor(m / 60) + ':' + pad(m % 60); };
  var DOWS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  function stamp(ms, now) { var d = new Date(ms), n = new Date(now), t = pad(d.getHours()) + ':' + pad(d.getMinutes()); return d.toDateString() === n.toDateString() ? t : DOWS[d.getDay()] + ' ' + t; }
  function say(x, now) { var d = new Date(x.s); return x.t + ' at ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + (d.toDateString() === new Date(now).toDateString() ? '' : ' on ' + d.toLocaleDateString([], { weekday: 'long' })); }

  // ---------- storage ----------
  function blank() { return { v: 1, plan: true, url: '', urlRaw: [], urlAt: 0, files: [], tags: {} }; }
  function load() {
    var b = blank();
    try {
      var j = JSON.parse(localStorage.getItem(KEY)); if (!j || typeof j !== 'object') return b;
      if (j.plan === false) b.plan = false;
      if (typeof j.url === 'string' && /^https:\/\//.test(j.url) && j.url.length <= 2048) b.url = j.url;
      var okRaw = function (a) { return Array.isArray(a) ? a.filter(function (r) { return r && isFinite(r.s) && isFinite(r.e) && typeof r.t === 'string' && Array.isArray(r.w); }).slice(0, MAX_EV) : []; };
      b.urlRaw = b.url ? okRaw(j.urlRaw) : []; b.urlAt = +j.urlAt > 0 ? +j.urlAt : 0;
      if (Array.isArray(j.files)) b.files = j.files.slice(0, MAX_FILES).map(function (f) { return f && typeof f.id === 'string' ? { id: f.id.slice(0, 20), name: String(f.name || 'calendar').slice(0, 80), at: +f.at || 0, raw: okRaw(f.raw) } : null; }).filter(Boolean);
      if (j.tags && typeof j.tags === 'object') Object.keys(j.tags).slice(0, 200).forEach(function (k) { if (/^[A-Z0-9]{1,3}$/.test(j.tags[k])) b.tags[k.slice(0, 120)] = j.tags[k]; });
    } catch (e) { /* defaults */ }
    return b;
  }
  function save(b) { try { localStorage.setItem(KEY, JSON.stringify(b)); return true; } catch (e) { return false; } }
  function planEvents(now) { // dated Planner tasks, read where the Planner keeps them
    var out = [];
    try {
      var j = JSON.parse(localStorage.getItem('ft2.plan')), courses = {};
      ((j && j.courses) || []).forEach(function (c) { if (c && c.id) courses[c.id] = c.name; });
      ((j && j.tasks) || []).forEach(function (t) {
        if (!t || t.done || !isFinite(t.due) || typeof t.title !== 'string') return;
        var d = new Date(t.due), allDay = !d.getHours() && !d.getMinutes();
        out.push({ id: 'plan@' + t.id, t: ('Due: ' + t.title).slice(0, 120), l: String(courses[t.course] || t.course || '').slice(0, 120), s: allDay ? t.due : t.due, e: allDay ? t.due + DAY : t.due + 5 * MIN, a: allDay, plan: true });
      });
    } catch (e) { /* none */ }
    return out;
  }
  // everything the board knows about, as concrete events around `now`
  function gather(b, now) {
    var raws = [].concat(b.urlRaw);
    b.files.forEach(function (f) { raws = raws.concat(f.raw); });
    var evs = expand(raws, now - DAY, now + 60 * DAY);
    if (b.plan) evs = evs.concat(planEvents(now));
    return evs;
  }
  function maskUrl(u) { try { var x = new URL(u); return x.hostname + '/' + '\u2022'.repeat(10); } catch (e) { return '\u2022'.repeat(12); } }
  function normUrl(s) {
    s = String(s || '').trim().replace(/^webcals?:\/\//i, 'https://');
    try { var u = new URL(s); return u.protocol === 'https:' && !u.username && !u.password && (!u.port || u.port === '443') && HOSTS.test(u.hostname) && s.length <= 2048 ? u.href : ''; } catch (e) { return ''; }
  }

  var API = { open: open, close: close, refresh: refreshUrl, _: { parseICS: parseICS, expand: expand, pick: pick, fmtCount: fmtCount, tagOf: tagOf, wallToMs: wallToMs, normUrl: normUrl, maskUrl: maskUrl, stamp: stamp, hm: hm, gather: gather, blank: blank } };
  g.BOARD = API;
  // the event on the board right now, for the Windows widget (site/sw.js); works while the board is closed
  API.current = function (now) { var s = load(); return pick(gather(s, now), now).cur; };
  if (typeof document === 'undefined') return;

  // ---------- view ----------
  var CSS = '\
dialog.rb{max-width:none;width:100vw;height:100vh;height:100dvh;max-height:none;margin:0;border-radius:0;background:var(--bg,#000);color:var(--ink,#fff);overflow:hidden;animation:none}\
dialog.rb[open]{display:flex;flex-direction:column;animation:none}\
.rb *{box-sizing:border-box}\
.rb-bar{display:flex;align-items:center;gap:8px;padding:max(10px,env(safe-area-inset-top)) max(14px,env(safe-area-inset-right)) 8px max(14px,env(safe-area-inset-left))}\
.rb-bar h2{margin:0;flex:1;font-size:17px;font-weight:700;letter-spacing:-.01em}\
.rb-bar button,.rb-pan button,.rb-pan label.btn{min-height:44px;min-width:44px;border:0;border-radius:12px;padding:0 14px;background:var(--fill,rgba(118,118,128,.2));color:var(--ink,#fff);font:600 15px/1 var(--font,system-ui);cursor:pointer}\
.rb-bar button[aria-pressed=true]{background:var(--btn,#0071E3);color:#fff}\
.rb-main{flex:1;min-height:0;display:flex;flex-direction:column;padding:6px max(14px,env(safe-area-inset-right)) max(14px,env(safe-area-inset-bottom)) max(14px,env(safe-area-inset-left));gap:12px;overflow:auto}\
.rb-sign{position:relative;flex:1;min-height:260px;display:flex;flex-direction:column;justify-content:center;gap:clamp(8px,2.2vh,22px);background:#050403;color:#ffb000;border-radius:18px;padding:clamp(14px,3.5vw,44px);font-family:ui-monospace,"SF Mono",SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace;font-weight:700;text-transform:uppercase;border:2px solid #2a2418;overflow:hidden}\
.rb-sign::after{content:"";position:absolute;inset:0;pointer-events:none;background-image:radial-gradient(circle at 50% 50%,transparent 0 46%,rgba(0,0,0,.62) 62%);background-size:4px 4px}\
.rb-sign>*{text-shadow:0 0 .35em currentColor}\
.rb-r1{display:flex;justify-content:space-between;gap:16px;font-size:clamp(15px,min(3.4vw,4.4vh),38px);color:#f6f0dc;letter-spacing:.04em}\
.rb-r1 span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}\
.rb-big{display:flex;align-items:baseline;justify-content:space-between;gap:.35em;font-size:clamp(44px,min(14vw,25vh),230px);line-height:1;letter-spacing:.02em;white-space:nowrap}\
.rb-cd{color:#ffb000}.rb-cd.up{color:#6dff8a}.rb-tag{color:#f6f0dc}\
.rb-blink .rb-cd{animation:rbb 1s steps(1) infinite}@keyframes rbb{50%{opacity:.25}}\
.rb-info{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:.35em;font-size:clamp(14px,min(3.3vw,4.2vh),36px);color:#d9d2bd;letter-spacing:.04em}\
.rb-info li{display:flex;gap:1em;min-width:0}.rb-info b{flex:none;width:5.2em;color:#ffb000;font-weight:700}.rb-info span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\
.rb-info .gr{color:#6dff8a}\
.rb-sr{text-transform:none;position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}\
.rb-pan{background:var(--s1,#1c1c1e);border-radius:18px;padding:16px;display:flex;flex-direction:column;gap:14px}\
.rb-pan h3{margin:0;font-size:15px}.rb-pan p,.rb-pan small{margin:0;color:var(--ink2,#aaa);font-size:13px;line-height:1.4}\
.rb-pan .row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}\
.rb-pan input[type=password],.rb-pan input[type=text]{flex:1;min-width:180px;height:44px;border-radius:12px;border:0;background:var(--fill,rgba(118,118,128,.2));padding:0 14px;font-size:16px;color:var(--ink,#fff);outline:none}\
.rb-pan .rb-st{color:var(--ink2,#aaa);font-size:13px}\
.rb-pan label.sw2{display:flex;gap:10px;align-items:center;font-size:15px;min-height:44px}\
.rb button:focus-visible,.rb input:focus-visible,.rb label:focus-within{outline:3px solid var(--blue,#0A84FF);outline-offset:2px}\
@media (prefers-reduced-motion:reduce){.rb-blink .rb-cd{animation:none}}\
@media (max-width:560px){.rb-info b{width:4.4em}.rb-big{font-size:clamp(40px,min(15vw,25vh),230px)}.rb-info{font-size:clamp(16px,4.4vw,36px)}.rb-r1{font-size:clamp(16px,4.2vw,38px)}}';

  var el = null, st = null, tickT = 0, urlT = 0, lastLive = 0, lastLiveText = '', wake = null, getCtx = null, status = '', evCache = null, evAt = 0, panelOpen = false;
  var $ = function (c) { return el.querySelector(c); };
  function mk(tag, cls, text) { var x = document.createElement(tag); if (cls) x.className = cls; if (text != null) x.textContent = text; return x; }

  function buildView() {
    if (!document.getElementById('boardcss')) { var s = document.createElement('style'); s.id = 'boardcss'; s.textContent = CSS; document.head.appendChild(s); }
    el = mk('dialog', 'rb'); el.setAttribute('aria-label', 'Ramp board: your next event');
    var bar = mk('div', 'rb-bar'), h = mk('h2', '', 'Ramp board'), set = mk('button', '', 'Calendars'), cls = mk('button', '', 'Close');
    set.type = cls.type = 'button'; set.id = 'rbSet'; set.setAttribute('aria-pressed', 'false'); set.setAttribute('aria-controls', 'rbPan'); cls.id = 'rbClose';
    bar.append(h, set, cls);
    var main = mk('div', 'rb-main'), sign = mk('div', 'rb-sign'), vis = mk('div'); // the dots are for eyes; screen readers get the sentence below
    vis.style.cssText = 'display:contents'; vis.setAttribute('aria-hidden', 'true');
    var r1 = mk('div', 'rb-r1'); r1.append(mk('span', '', ''), mk('span', '', ''));
    var big = mk('div', 'rb-big'); big.append(mk('span', 'rb-tag', ''), mk('span', 'rb-cd', ''));
    vis.append(r1, big, mk('ul', 'rb-info'));
    var sr = mk('div', 'rb-sr'); sr.setAttribute('role', 'status'); sr.setAttribute('aria-live', 'polite'); sr.id = 'rbLive';
    sign.append(vis, sr);
    var pan = mk('div', 'rb-pan'); pan.id = 'rbPan'; pan.hidden = true;
    main.append(sign, pan); el.append(bar, main); document.body.appendChild(el);
    cls.addEventListener('click', close);
    set.addEventListener('click', function () { panelOpen = !panelOpen; set.setAttribute('aria-pressed', String(panelOpen)); pan.hidden = !panelOpen; if (panelOpen) panel(); });
    el.addEventListener('close', onClosed);
    el.addEventListener('click', function (e) { if (e.target === el) close(); });
    pan.addEventListener('click', onPanel); pan.addEventListener('change', onPanelChange);
    pan.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target.id === 'rbUrl') { e.preventDefault(); saveUrl(); } if (e.key === 'Enter' && e.target.id === 'rbTag') { e.preventDefault(); saveTag(); } });
  }

  function open(ctx) {
    getCtx = ctx || null; st = load();
    if (!el) buildView();
    if (!el.open) el.showModal();
    lastLive = 0; lastLiveText = ''; evCache = null;
    render(true); clearInterval(tickT); tickT = setInterval(function () { if (!document.hidden) render(false); }, 2000);
    clearInterval(urlT); urlT = setInterval(function () { refreshUrl(); }, REFRESH);
    if (st.url && Date.now() - st.urlAt > REFRESH) refreshUrl();
    try { if (navigator.wakeLock) navigator.wakeLock.request('screen').then(function (l) { wake = l; if (!el.open) l.release().catch(function () {}); }, function () {}); } catch (e) { /* optional */ }
  }
  function close() { if (el && el.open) el.close(); else onClosed(); }
  function onClosed() { clearInterval(tickT); clearInterval(urlT); tickT = urlT = 0; if (wake) { wake.release().catch(function () {}); wake = null; } }

  function events(now) { if (!evCache || now - evAt > 5 * MIN) { evCache = gather(st, now); evAt = now; } return evCache; }
  function render(force) {
    if (!el || !st) return;
    var now = Date.now(), p = pick(events(now), now), c = p.cur, ctx = {}; try { ctx = (getCtx && getCtx()) || {}; } catch (e) { /* none */ }
    var r1 = $('.rb-r1').children, big = $('.rb-big'), info = $('.rb-info'), sign = $('.rb-sign');
    var rows = [], sr;
    if (c) {
      var f = fmtCount(c.s - now), tag = tagOf(c.t, st.tags);
      r1[0].textContent = c.t; r1[1].textContent = stamp(c.s, now);
      big.children[0].textContent = tag; big.children[1].textContent = f.text; big.children[1].className = 'rb-cd' + (f.up ? ' up' : '');
      sign.classList.toggle('rb-blink', !f.up && c.s - now < MIN);
      if (c.l) rows.push(['Gate', c.l]);
      if (p.next) rows.push(['Then', tagOf(p.next.t, st.tags) + ' ' + stamp(p.next.s, now) + ' ' + p.next.t]);
      sr = (f.up ? 'Now: ' + c.t + ', started ' + Math.floor((now - c.s) / MIN) + ' minutes ago' : 'Next: ' + say(c, now) + ', in ' + durSay(c.s - now)) + (c.l ? '. Location: ' + c.l : '') + (p.next ? '. Then: ' + say(p.next, now) : '') + '.';
    } else {
      r1[0].textContent = 'Ramp clear'; r1[1].textContent = stamp(now, now);
      big.children[0].textContent = '---'; big.children[1].textContent = '-:--'; big.children[1].className = 'rb-cd'; sign.classList.remove('rb-blink');
      rows.push(['Gate', 'Nothing scheduled']);
      sr = 'Nothing scheduled. Add a calendar under Calendars.';
    }
    if ([st.urlRaw].concat(st.files.map(function (f) { return f.raw; })).some(function (a) { return a.some(function (r) { return unreadable(r.r); }); })) rows.push(['Note', 'Some repeats cannot be read: check your calendar']);
    if (p.today.length) rows.push(['Today', p.today.slice(0, 3).join(', ')]);
    var fl = ctx.fl;
    if (fl && isFinite(fl.eta) && fl.eta > now) { rows.push(['Flt', (fl.to || '---') + '  LANDS ' + hm(fl.eta - now), 'gr']); sr += ' Your flight to ' + (fl.to || 'its destination') + ' lands in ' + durSay(fl.eta - now) + '.'; }
    var wx = ctx.wx;
    if (wx && isFinite(wx.t)) { var T = wx.F ? wx.t * 9 / 5 + 32 : wx.t; rows.push(['Temp', Math.round(T) + '\u00b0' + (wx.F ? 'F' : 'C') + (wx.w ? ' ' + wx.w : '') + (wx.code ? ' ' + wx.code : '')]); }
    var key = JSON.stringify(rows);
    if (force || info.dataset.k !== key) { info.dataset.k = key; info.textContent = ''; rows.slice(0, 5).forEach(function (r) { var li = mk('li'), b = mk('b', '', r[0]), s = mk('span', r[2] || '', r[1]); li.append(b, s); info.appendChild(li); }); }
    // the spoken text changes at most once a minute (the visual sign can move faster)
    if (now - lastLive >= 60000 || force) { if (sr !== lastLiveText) { $('#rbLive').textContent = sr; lastLiveText = sr; } lastLive = now; }
    if (panelOpen && force) panel();
  }
  function durSay(ms) { var m = Math.max(1, Math.ceil(ms / MIN)), h = Math.floor(m / 60), d = Math.floor(h / 24); return d >= 2 ? d + ' days' : h ? h + (h === 1 ? ' hour ' : ' hours ') + (m % 60 ? m % 60 + ' minutes' : '').trim() : m + (m === 1 ? ' minute' : ' minutes'); }

  // ---------- calendars panel ----------
  function panel() {
    var pan = $('#rbPan'); pan.textContent = '';
    var a = mk('div'); a.append(mk('h3', '', 'Planner tasks'));
    var lab = mk('label', 'sw2'), cb = mk('input'); cb.type = 'checkbox'; cb.id = 'rbPlan'; cb.checked = st.plan; lab.append(cb, mk('span', '', 'Show Planner tasks that have a due date')); a.append(lab);
    var b = mk('div'); b.append(mk('h3', '', 'Calendar file (.ics)'));
    var row = mk('div', 'row'), fl = mk('label', 'btn', 'Import a file'); fl.setAttribute('role', 'button'); fl.tabIndex = 0; fl.setAttribute('for', 'rbFile');
    var inp = mk('input'); inp.type = 'file'; inp.id = 'rbFile'; inp.accept = '.ics,text/calendar'; inp.hidden = true; row.append(fl, inp); b.append(row);
    st.files.forEach(function (f) { var r = mk('div', 'row'), n = mk('span', '', f.name + ' \u00b7 ' + shown(f.raw) + ' events'), x = mk('button', '', 'Remove'); x.type = 'button'; x.dataset.rm = f.id; x.setAttribute('aria-label', 'Remove ' + f.name); r.append(n, x); b.appendChild(r); });
    var c = mk('div'); c.append(mk('h3', '', 'Calendar address (Google, Apple, Outlook)'));
    if (st.url) {
      var r2 = mk('div', 'row'), m = mk('span', '', maskUrl(st.url)), rf = mk('button', '', 'Refresh'), rm = mk('button', '', 'Remove'); rf.type = rm.type = 'button'; rf.dataset.act = 'refresh'; rm.dataset.act = 'rmurl'; m.setAttribute('aria-label', 'Saved calendar address, hidden'); r2.append(m, rf, rm); c.appendChild(r2);
    } else {
      var r3 = mk('div', 'row'), u = mk('input'); u.type = 'password'; u.id = 'rbUrl'; u.autocomplete = 'off'; u.spellcheck = false; u.placeholder = 'Paste the secret iCal address'; u.setAttribute('aria-label', 'Secret iCal address');
      var sv = mk('button', '', 'Add'); sv.type = 'button'; sv.dataset.act = 'saveurl'; r3.append(u, sv); c.appendChild(r3);
    }
    c.append(mk('small', '', 'Google: Settings, your calendar, Integrate calendar, Secret address in iCal format. Refreshes every 15 minutes while this board is open.'));
    var d = mk('div'); d.append(mk('h3', '', 'Tag for the event on the board'));
    var r4 = mk('div', 'row'), t = mk('input'); t.type = 'text'; t.id = 'rbTag'; t.maxLength = 3; t.autocomplete = 'off'; t.placeholder = 'ABC'; t.setAttribute('aria-label', 'Three letter tag'); t.style.textTransform = 'uppercase';
    var tb = mk('button', '', 'Set tag'); tb.type = 'button'; tb.dataset.act = 'tag'; r4.append(t, tb); d.append(r4);
    var p = mk('p', 'rb-st', status); p.id = 'rbStatus'; p.setAttribute('role', 'status');
    var priv = mk('p', '', 'Private: calendars stay on this device. They are left out of backups and share links. A calendar address goes through our relay only to fetch the file; it is not stored or logged there.');
    pan.append(a, b, c, d, p, priv);
    var cur = pick(events(Date.now()), Date.now()).cur; if (cur) t.value = tagOf(cur.t, st.tags);
  }
  function setStatus(s) { status = s; var e = el && $('#rbStatus'); if (e) e.textContent = s; }
  function persist() { if (!save(st)) setStatus('Not enough room to keep that on this device.'); evCache = null; render(true); }
  function onPanelChange(e) {
    if (e.target.id === 'rbPlan') { st.plan = e.target.checked; persist(); }
    else if (e.target.id === 'rbFile' && e.target.files[0]) importFile(e.target.files[0]);
  }
  function onPanel(e) {
    var b = e.target.closest('button'); if (!b) return;
    if (b.dataset.rm) { st.files = st.files.filter(function (f) { return f.id !== b.dataset.rm; }); persist(); panel(); }
    else if (b.dataset.act === 'rmurl') { st.url = ''; st.urlRaw = []; st.urlAt = 0; setStatus('Calendar address removed.'); persist(); panel(); }
    else if (b.dataset.act === 'refresh') refreshUrl(true);
    else if (b.dataset.act === 'saveurl') saveUrl();
    else if (b.dataset.act === 'tag') saveTag();
  }
  function saveTag() {
    var t = ($('#rbTag').value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3), cur = pick(events(Date.now()), Date.now()).cur;
    if (!cur) { setStatus('No event on the board to tag.'); return; }
    var k = cur.t.trim().toLowerCase().slice(0, 120);
    if (t) st.tags[k] = t; else delete st.tags[k];
    setStatus(t ? 'Tag saved: ' + t : 'Tag reset.'); persist();
  }
  function importFile(f) {
    if (f.size > MAX_TXT) { setStatus('That file is too large.'); return; }
    var rd = new FileReader();
    rd.onload = function () {
      var raw = parseICS(String(rd.result || ''));
      if (!raw.length) { setStatus('No events found in that file.'); return; }
      if (st.files.length >= MAX_FILES) st.files.shift();
      st.files.push({ id: Date.now().toString(36), name: f.name.replace(/[^\w .\-()]/g, '').slice(0, 80) || 'calendar.ics', at: Date.now(), raw: raw });
      setStatus('Imported ' + shown(raw) + ' events.' + unsure(raw)); persist(); panel();
    };
    rd.onerror = function () { setStatus('Could not read that file.'); };
    rd.readAsText(f);
  }
  function saveUrl() {
    var u = normUrl($('#rbUrl').value);
    if (!u) { setStatus('That is not a Google, Apple or Outlook calendar address (https only).'); return; }
    st.url = u; st.urlRaw = []; st.urlAt = 0; refreshUrl(true);
  }
  function shown(raw) { return raw.filter(function (r) { return !r.k; }).length; }
  function unsure(raw) { var n = raw.filter(function (r) { return r.q; }).length; return n ? ' \u00b7 ' + n + ' with a time zone or repeat this board cannot read: check those in your calendar app.' : ''; }
  var busy = false;
  function refreshUrl(show) {
    if (!st || !st.url || busy) return Promise.resolve();
    busy = true; if (show) setStatus('Fetching\u2026');
    return fetch('/api/ics', { method: 'POST', headers: { 'content-type': 'application/json', 'x-flight-timer': '1' }, body: JSON.stringify({ u: st.url }), cache: 'no-store', referrerPolicy: 'no-referrer' }).then(function (r) {
      if (!r.ok) throw new Error(r.status === 404 ? 'The address did not work. Check the secret iCal address.' : r.status === 413 ? 'That calendar is over 2 MB.' : 'Could not reach the calendar.');
      return r.text();
    }).then(function (txt) {
      var raw = parseICS(txt); if (!raw.length && !/BEGIN:VCALENDAR/i.test(txt)) throw new Error('That address is not a calendar.');
      if (!/END:VCALENDAR/i.test(txt)) throw new Error('The calendar arrived cut off. Keeping the last copy.');
      st.urlRaw = raw; st.urlAt = Date.now(); setStatus('Updated ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + ' \u00b7 ' + shown(raw) + ' events' + unsure(raw)); persist(); if (panelOpen) panel();
    }).catch(function (e) { setStatus(String(e && e.message || 'Could not reach the calendar.').slice(0, 120)); if (panelOpen) panel(); }).then(function () { busy = false; });
  }
})(typeof window !== 'undefined' ? window : this);
