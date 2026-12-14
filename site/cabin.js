/* Flight Timer — in-flight study tools ("cabin"): the descent recall round, seatbelt-sign breaks, and the
 * boarding plan with its landing debrief. app.js loads this at idle (like pass.js) and calls in; nothing here
 * runs a timer or touches the network on its own. Every feature sits behind an ft2.* setting.
 * window.CABIN = {
 *   init(api)        helpers and state from app.js, called once right after load
 *   cfg()            current settings (validated with app.js's SETTING_OK, cached)   reload() drops the cache
 *   onFix(p)         each fix of the boarded plane, real or simulated
 *   tick(now)        once a second while a session is on (from renderFocus): offers, break countdown, strip
 *   board(el)        boarding plan line + pre-flight checklist under "What are you working on?"
 *   boarding()       plan text for a new session ('' when off or empty)
 *   debrief(el, e)   landing debrief in the landed card; e = the session's logbook entry
 *   settings(el)     the "In-flight study" settings card (Logbook)
 *   T                tunable thresholds (see the notes on each: most are design guesses)
 *   _dqStep, _tocStep, _brkNext, _brkLen   pure logic, exposed for tests
 * }
 * Session state lives on the session object (S.focus.cab, .intent, .hid), so a reload carries on where it was.
 */
(function () {
  'use strict';
  const MIN = 6e4;
  // Starting points to tune on real flights. Items marked "guess" are design guesses, not sourced values.
  const T = {
    DQ_HIGH_FT: 10000,    // guess: the plane must have been above this...
    DQ_HIGH_MIN: 5,       // guess: ...for this many minutes before a descent counts
    DQ_DROP_FT: 2000,     // guess: a sustained descent loses at least this much altitude...
    DQ_DROP_MIN: 2,       // guess: ...over at least this many minutes, without climbing in between
    DQ_WIN_MIN: 8,        // altitude history kept for that check
    DQ_NEAR_NM: 250,      // guess: and it is within this distance of the destination...
    DQ_ETA_MIN: 35,       // guess: ...or lands within this many minutes
    DQ_FALLBACK_ETA: 25,  // guess: fallback trigger (short hops, sparse altitude data)
    DQ_MIN_AGE: 15,       // guess: never in a session's first 15 minutes
    TOC_FT: 18000,        // guess: level at or above this after climbing = top of climb
    BRK_AFTER_TOC: 10,    // guess: first phase-timed break this long after top of climb...
    BRK_FIRST_LEFT: 40,   // guess: ...only if this much of the session is left
    BRK_CRUISE_EVERY: 50, // guess: then one per this many minutes of cruise
    BRK_ETA_GUARD: 20,    // guess: none this close to landing (the descent round owns it)
    BRK_MIN_FLIGHT: 60,   // guess: no phase-timed breaks on sessions shorter than this
    BRK_OFFER_MIN: 5,     // an unanswered break offer is logged as skipped after this
    BRK_PER10: 1, BRK_LEN_MIN: 2, BRK_LEN_MAX: 10,  // design choice: auto length ~1 min per 10 min studied, 2–10 min
    HIDE_GRACE_S: 15      // hiding the app this soon after boarding (Foqos opens in another app) isn't counted
  };
  const DEF = { descentQuiz: true, descentQuizN: 5, descentQuizDeck: 'cur', descentQuizMix: false, breaks: 'off', breakEvery: 50,
    breakLen: 'auto', intent: true, debrief: true, cabinCount: false };
  const PRE = ['write the thought on the scratch pad', 'do one more flashcard', 'keep going until the next phase'];
  const PF = [['foc', 'Focus mode or Foqos on'], ['ntf', 'Notifications silenced'], ['wat', 'Water within reach'], ['mat', 'Materials out']];
  let A = null, cache = null;
  const $ = id => document.getElementById(id);
  const plu = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  const isN = v => typeof v === 'number' && isFinite(v);

  // ---------- settings ----------
  function cfg() {
    if (cache) return cache;
    const c = {};
    for (const k in DEF) { const v = A ? A.store.get(k, undefined) : undefined; c[k] = v !== undefined && v !== null && (!A.ok[k] || A.ok[k](v)) ? v : DEF[k]; }
    return cache = c;
  }
  function set(k, v) { A.store.set(k, v); cache = null; }

  // ---------- pure logic ----------
  // One fix of the boarded plane -> 'desc' (sustained descent), 'eta' (fallback) or null. st is kept on the session.
  // x = {t, alt, rate, ph (simulated phase), sim}; c = {start, eta, dist (nm to the destination)}
  function dqStep(st, x, c) {
    if (st.fired) return null;
    const t = x.t, a = x.alt;
    if (isN(a) && a > 0) {
      if (st.lt && a > T.DQ_HIGH_FT && st.la > T.DQ_HIGH_FT && t - st.lt < 3 * MIN) st.hi = (st.hi || 0) + (t - st.lt);
      st.lt = t; st.la = a;
      const h = st.h || (st.h = []);
      if (!h.length || t - h[h.length - 1][0] >= 15e3) h.push([t, a]);
      while (h.length && t - h[0][0] > T.DQ_WIN_MIN * MIN) h.shift();
    }
    if (t - c.start < T.DQ_MIN_AGE * MIN) return null;
    let down = false;
    if (x.sim) down = x.ph === 'Descent';
    else if ((st.hi || 0) >= T.DQ_HIGH_MIN * MIN && isN(a) && a > 0) {
      // walk back through the samples with no climb in between; top = the last sample at the highest level reached
      const h = st.h || [], n = h.length;
      if (n > 1) {
        let top = n - 1, mx = h[n - 1][1];
        for (let j = n - 2; j >= 0; j--) { if (h[j][1] < h[j + 1][1] - 100) break; if (h[j][1] > mx + 100) { mx = h[j][1]; top = j; } }
        const still = (x.rate || 0) <= -300 || h[n - 1][1] < h[n - 2][1] - 50;
        down = still && mx - a >= T.DQ_DROP_FT && t - h[top][0] >= T.DQ_DROP_MIN * MIN;
      }
    }
    const em = isN(c.eta) ? (c.eta - t) / MIN : Infinity;
    if (down && (x.sim || c.dist <= T.DQ_NEAR_NM || em <= T.DQ_ETA_MIN)) { st.fired = 1; return 'desc'; }
    if (em <= T.DQ_FALLBACK_ETA) { st.fired = 1; return 'eta'; }
    return null;
  }
  // top of climb / descent for phase-timed breaks. b is kept on the session; x = {t, alt, rate, ph, sim, phase}
  function tocStep(b, x, start) {
    const first = !b.seen; b.seen = 1;
    const climb = x.sim ? x.ph === 'Climb' : isN(x.alt) && x.alt > 0 && (x.rate || 0) > 500;
    const level = x.sim ? x.ph === 'Cruise' : isN(x.alt) && x.alt >= T.TOC_FT && Math.abs(x.rate || 0) < 500;
    const desc = x.sim ? x.ph === 'Descent' : /Descen|Final|Approach/.test(x.phase || '');
    if (climb) b.cl = 1;
    if (!b.toc && level) { if (b.cl) b.toc = x.t; else if (first) { b.toc = start; b.crz0 = 1; } }
    if (desc && b.toc) b.dsc = 1;
  }
  // when the next break should be offered (ms), or null. c = settings
  function brkNext(b, c, start, eta) {
    let nx;
    if (c.breaks === 'fixed') nx = (b.last || start) + c.breakEvery * MIN;
    else if (c.breaks === 'phase') {
      if (b.dsc || !b.toc || (isN(eta) && eta - start < T.BRK_MIN_FLIGHT * MIN)) return null;
      if (!b.n && !b.crz0) { nx = b.toc + T.BRK_AFTER_TOC * MIN; if (isN(eta) && eta - nx < T.BRK_FIRST_LEFT * MIN) return null; }
      else nx = (b.last || b.toc) + T.BRK_CRUISE_EVERY * MIN;
    } else return null;
    if (isN(eta) && eta - nx < T.BRK_ETA_GUARD * MIN) return null;
    return nx;
  }
  // break length in minutes: fixed, or ~1 min per 10 min studied since the last break, 2–10
  function brkLen(c, b, start, now) {
    if (c.breakLen !== 'auto') return c.breakLen;
    const m = (now - (b.end || start)) / MIN;
    return Math.min(T.BRK_LEN_MAX, Math.max(T.BRK_LEN_MIN, Math.round(m / 10 * T.BRK_PER10)));
  }

  // ---------- session hooks ----------
  const cab = f => f.cab || (f.cab = { d: {}, b: {} });
  function onFix(p) {
    const S = A.S, f = S.focus;
    if (!f || f.logged || S.landedAt || !p || p.hex !== f.hex) return;
    const c = cfg(), k = cab(f), now = Date.now(), sim = p.hex === 'sim';
    const x = { t: sim ? now : Math.min(isN(p.t) ? p.t : now, now), alt: p.alt, rate: p.rate || 0, ph: p.simPh || '', sim, phase: A.phaseOf(p) };
    tocStep(k.b || (k.b = {}), x, f.start);
    if (c.descentQuiz && !k.dq && f.route && f.route.d) {
      const why = dqStep(k.d || (k.d = {}), x, { start: f.start, eta: S.eta || f.eta, dist: A.gcd([p.lon, p.lat], f.route.d.ll) });
      if (why) dqStart(f, why);
    }
  }
  let dqL = null;   // cards picked for this round (in memory; re-picked after a reload)
  function hasDecks() { try { const r = localStorage.getItem('ft2.decks'); return !!r && r !== '[]' && r !== 'null'; } catch (e) { return false; } }
  function dqPick(n) { const c = cfg(); return window.STUDY && STUDY.pick ? STUDY.pick(n, { deck: c.descentQuizDeck, mix: c.descentQuizMix }) : []; }
  function dqStart(f, why) {
    const k = cab(f), c = cfg();
    k.dq = { at: Date.now(), why, n: 0, g: 0, ok: 0 };
    A.save();
    if (!hasDecks()) return;   // no decks: nothing to offer, and no need to load the flashcards module
    A.loadStudy().then(() => {
      if (A.S.focus !== f) return;
      dqL = dqPick(c.descentQuizN); k.dq.n = dqL.length; A.save();
      if (dqL.length) { A.chime([587, 740]); A.render(); }   // the app's chime only sounds when Alerts are on
    }).catch(() => {});
  }
  let sess = null;   // start time of the flight the per-session state below belongs to
  function reset(keepBoard) {   // forget everything that belongs to one flight: round cards, open panels, the typed boarding plan, the debrief target
    clearTimeout(dqDone); clearTimeout(debT); dqL = null; dqShown = false; debId = null;
    const q = $('cabDq'); if (q) { q.hidden = true; q.innerHTML = ''; }
    closeBrk();
    if (boardEl && !keepBoard) { boardEl.innerHTML = ''; delete boardEl.dataset.on; }
  }
  function end() { sess = null; reset(); }
  function tick(now) {
    const S = A.S, f = S.focus, el = $('xCab');
    if (!f) { closeBrk(); return; }
    if (f.start !== sess) { if (sess != null) reset(true); sess = f.start; }
    const done = !!S.landedAt, c = cfg(), k = cab(f), b = k.b || (k.b = {}), eta = S.eta || f.eta;
    if (!done && !f.logged && c.breaks !== 'off' && !b.on) {
      if (b.off && now - b.off > T.BRK_OFFER_MIN * MIN) { b.s = (b.s || 0) + 1; b.last = b.at || b.off; b.off = 0; A.save(); }   // unanswered: skipped
      if (!b.off) { const nx = brkNext(b, c, f.start, eta); if (nx && now >= nx) { b.off = now; b.at = nx; b.n = (b.n || 0) + 1; A.save(); } }
    }
    if ((done || f.logged) && b.off) { b.off = 0; A.save(); }
    if (el) { const h = done ? '' : strip(f, now); if (el.dataset.v !== h) { el.dataset.v = h; el.innerHTML = h; } el.hidden = !h; }
    if (b.on && !done) brkTick(f, b, now); else { if (b.on && done) { b.last = b.end = now; b.on = null; A.save(); } closeBrk(); }
  }
  function strip(f, now) {
    const k = f.cab || {}, c = cfg(), q = k.dq, b = k.b || {}, out = [];
    if (q && q.n && !q.done) {
      const left = q.n - q.g;
      out.push(q.later ? `<button class="chip cab-chip" data-cab="dqGo">Descent review · ${plu(left, 'card')}</button>`
        : `<div class="cab-card" role="group" aria-label="Descent review"><div class="cab-k">Top of descent</div><b>${plu(left, 'card')} due</b><span>A quick recall round before landing. The timer keeps running.</span><div class="cab-acts"><button class="btn" data-cab="dqLater">Later</button><button class="btn pri" data-cab="dqGo">Review now</button></div></div>`);
    }
    if (b.off && !b.on) {
      const m = brkLen(c, b, f.start, now);
      out.push(`<div class="cab-card" role="group" aria-label="Break"><div class="cab-k">Seatbelt sign off</div><b>Stretch for ${m} min?</b><span>Stand up, look out a real window, drink some water.</span><div class="cab-acts"><button class="btn" data-cab="bkSkip">Skip</button><button class="btn pri" data-cab="bkGo">Start break</button></div></div>`);
    }
    return out.join('');
  }

  // ---------- break overlay ----------
  function brkEl() {
    let el = $('cabBrk');
    if (!el) {
      el = document.createElement('div'); el.id = 'cabBrk'; el.className = 'cab-brk'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Break');
      el.innerHTML = '<div class="cab-bin"><div class="cab-k">Seatbelt sign off</div><b class="num cab-big" aria-live="off"></b><p class="cab-msg">Stand up, look out a real window, drink some water.</p><p class="cab-fl num"></p><button class="btn pri big" data-cab="bkEnd">Back to study</button></div>';
      document.body.appendChild(el);
    }
    return el;
  }
  function brkTick(f, b, now) {
    const el = brkEl(), opening = el.hidden || !el.dataset.on, left = Math.max(0, b.on.e - now), s = Math.ceil(left / 1000);
    el.hidden = false; el.dataset.on = '1';
    el.querySelector('.cab-big').textContent = left ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : 'Break over';
    el.querySelector('.cab-msg').textContent = left ? 'Stand up, look out a real window, drink some water.' : 'Welcome back. Pick up where you left off.';
    const eta = A.S.eta || f.eta;
    el.querySelector('.cab-fl').textContent = isN(eta) ? `Your flight keeps flying: lands in ${A.durS(eta - now)}` : '';
    if (!left && !b.on.rang) { b.on.rang = 1; A.chime([659, 784, 988]); A.save(); }
    if (opening) { const bt = el.querySelector('button'); if (bt) bt.focus({ preventScroll: true }); }
  }
  function closeBrk() { const el = $('cabBrk'); if (el && !el.hidden) { el.hidden = true; delete el.dataset.on; } }

  // ---------- descent review panel ----------
  let dqShown = false, dqDone = 0;
  function dqEl() {
    let el = $('cabDq');
    if (!el) { el = document.createElement('div'); el.id = 'cabDq'; el.className = 'cab-dqp'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Descent review'); el.hidden = true; document.body.appendChild(el); }
    return el;
  }
  function dqOpen() {
    const f = A.S.focus, q = f && f.cab && f.cab.dq;
    if (!q || !q.n || q.done) return;
    const go = () => { dqShown = false; dqRender(true); };
    if (dqL && dqL.length) return go();
    A.loadStudy().then(() => {
      dqL = dqPick(q.n - q.g);
      if (!dqL.length) { q.done = 1; A.save(); A.render(); return; }
      go();
    }).catch(() => {});
  }
  function dqRender(focus) {
    const f = A.S.focus, q = f && f.cab && f.cab.dq, el = dqEl(), e = A.esc;
    if (!q) { dqClose(); return; }
    if (q.done || !dqL || !dqL.length) {
      el.innerHTML = `<div class="cab-sheet cab-fin" aria-live="polite"><b>${q.ok}/${q.g}</b><span>· back to it</span></div>`;
      el.hidden = false; clearTimeout(dqDone); dqDone = setTimeout(dqClose, 2500); return;
    }
    const x = dqL[0];
    el.innerHTML = `<div class="cab-sheet"><div class="cab-hd"><span class="cab-k">Descent review</span><span class="num cab-n">Card ${q.g + 1} of ${q.n}</span><button class="ib" data-cab="dqClose" aria-label="Close, review later"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>
      <div class="cab-q"><small>${e(x.ql)} · ${e(x.name)}</small><span>${e(x.q)}</span></div>
      <div class="cab-a" aria-live="polite">${dqShown ? `<small>${e(x.al)}</small><span>${e(x.a)}</span>` : ''}</div>
      ${dqShown ? `<div class="cab-gr" role="group" aria-label="How well did you know it?">${['Again', 'Hard', 'Good', 'Easy'].map((l, i) => `<button class="cab-g cab-g${i + 1}" data-cab="dqG" data-g="${i + 1}" aria-label="${l} (key ${i + 1})">${l}</button>`).join('')}</div>`
        : '<button class="btn pri big" data-cab="dqShow">Show answer</button>'}</div>`;
    el.hidden = false;
    if (focus) { const b = el.querySelector(dqShown ? '[data-g="3"]' : '[data-cab="dqShow"]'); if (b) b.focus({ preventScroll: true }); }
  }
  function dqGrade(g) {
    const f = A.S.focus, q = f && f.cab && f.cab.dq;
    if (!q || !dqShown || !dqL || !dqL.length) return;
    const x = dqL.shift();
    try { if (window.STUDY && STUDY.grade) STUDY.grade(x.deck, x.card, g); } catch (e) {}
    q.g++; if (g > 1) q.ok++;
    if (q.g >= q.n || !dqL.length) q.done = 1;
    A.save(); dqShown = false; dqRender(true); A.render();
  }
  function dqClose() { clearTimeout(dqDone); const el = $('cabDq'); if (el) { el.hidden = true; el.innerHTML = ''; } const x = $('xCab'); if (x) { const b = x.querySelector('[data-cab]'); if (b && document.activeElement === document.body) b.focus({ preventScroll: true }); } }
  document.addEventListener('keydown', e => {
    const el = $('cabDq'), br = $('cabBrk');
    if (br && !br.hidden && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); brkEnd(); return; }
    if (!el || el.hidden || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); later(); dqClose(); return; }
    if (/INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || '')) return;
    if (!dqShown && (e.key === ' ' || e.key === 'Enter') && el.querySelector('[data-cab="dqShow"]')) { e.preventDefault(); e.stopPropagation(); dqShown = true; dqRender(true); return; }
    if (dqShown && /^[1-4]$/.test(e.key)) { e.preventDefault(); e.stopPropagation(); dqGrade(+e.key); }
  }, true);
  function later() { const f = A.S.focus, q = f && f.cab && f.cab.dq; if (q && !q.later) { q.later = 1; A.save(); } A.render(); }
  function brkEnd() { const f = A.S.focus, b = f && f.cab && f.cab.b; if (b && b.on) { b.last = b.end = Date.now(); b.on = null; A.save(); } closeBrk(); A.render(); const x = $('xT'); if (x && x.focus) try { $('xTitle').focus({ preventScroll: true }); } catch (e) {} }

  // ---------- clicks ----------
  document.addEventListener('click', e => {
    const t = e.target.closest && e.target.closest('[data-cab],[data-int],[data-deb],[data-cset]');
    if (!t || !A) return;
    if (t.dataset.int != null) { const v = PRE[+t.dataset.int] || '', inp = $('fIntent'); if (inp) { inp.value = inp.value === v ? '' : v; syncChips(); } return; }
    if (t.dataset.deb) { debSave({ focus: +t.dataset.deb }); for (const b of t.parentNode.querySelectorAll('[data-deb]')) b.setAttribute('aria-pressed', String(b === t)); return; }
    if (t.dataset.cset && t.tagName === 'BUTTON') { setFrom(t.dataset.cset, t.dataset.v); return; }
    const k = t.dataset.cab, S = A.S, f = S.focus;
    if (!k || !f) return;
    const b = cab(f).b || (f.cab.b = {});
    if (k === 'dqGo') { dqOpen(); return; }
    if (k === 'dqLater') { later(); return; }
    if (k === 'dqClose') { later(); dqClose(); return; }
    if (k === 'dqShow') { dqShown = true; dqRender(true); return; }
    if (k === 'dqG') { dqGrade(+t.dataset.g); return; }
    if (k === 'bkSkip') { if (b.off) { b.s = (b.s || 0) + 1; b.last = b.at || b.off; b.off = 0; A.save(); } A.render(); return; }
    if (k === 'bkGo') { if (!b.off) return; const now = Date.now(), m = brkLen(cfg(), b, f.start, now); b.t = (b.t || 0) + 1; b.off = 0; b.on = { s: now, e: now + m * MIN, m }; A.save(); A.render(); return; }
    if (k === 'bkEnd') { brkEnd(); }
  });

  // ---------- "times the app was hidden" ----------
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden || !A) return;
    const S = A.S, f = S.focus;
    if (!f || f.logged || S.landedAt || !cfg().cabinCount || !isN(f.hid) || Date.now() - f.start < T.HIDE_GRACE_S * 1000) return;
    f.hid++; A.save();
  });

  // ---------- boarding plan ----------
  function syncChips() { const inp = $('fIntent'), v = inp ? inp.value.trim() : ''; document.querySelectorAll('[data-int]').forEach(b => b.setAttribute('aria-pressed', String(PRE[+b.dataset.int] === v))); }
  function pfSet() { try { const v = A.store.get('preflight', []); return new Set(Array.isArray(v) ? v.filter(x => PF.some(p => p[0] === x)) : []); } catch (e) { return new Set(); } }
  let boardEl = null;
  function board(el) {
    if (!el || !A) return;
    boardEl = el;
    const c = cfg();
    if (!c.intent) { el.hidden = true; el.innerHTML = ''; delete el.dataset.on; return; }
    el.hidden = false;
    if (el.dataset.on) return;   // built once per visit to the flight view; keeps what was typed
    el.dataset.on = '1';
    const e = A.esc, last = (v => typeof v === 'string' ? v.slice(0, 80) : '')(A.store.get('intentLast', '')), pf = pfSet(), S = A.S;
    const fq = S.fq ? (S.fqOn ? ' <small>(Foqos starts when you board)</small>' : ` <a href="${e(S.fq)}" target="_blank" rel="noopener noreferrer">Start Foqos</a>`) : '';
    el.innerHTML = `<label class="task cab-int" for="fIntent"><span>If I want to check my phone, then I will…</span><input id="fIntent" type="text" maxlength="80" placeholder="${e(last ? 'Last time: ' + last : 'Optional: pick one or type your own')}" autocomplete="off" enterkeyhint="go" value=""></label>
      <div class="cab-pre" role="group" aria-label="Plan suggestions">${PRE.map((t, i) => `<button type="button" class="chip" data-int="${i}" aria-pressed="false">${e(t)}</button>`).join('')}</div>
      <details class="cab-pf"><summary>Pre-flight checklist <small class="num" id="cabPfN">${pf.size} of ${PF.length}</small></summary><div class="cab-pfl">${PF.map(([k, l]) => `<label><input type="checkbox" data-pf="${k}" ${pf.has(k) ? 'checked' : ''}> <span>${e(l)}${k === 'foc' ? fq : ''}</span></label>`).join('')}</div></details>`;
  }
  document.addEventListener('input', e => { if (e.target && e.target.id === 'fIntent') syncChips(); else if (e.target && e.target.id === 'debL') { clearTimeout(debT); debT = setTimeout(() => debSave({ learned: e.target.value }), 500); } });
  document.addEventListener('change', e => {
    const t = e.target; if (!t || !A) return;
    if (t.dataset && t.dataset.pf) { const s = pfSet(); t.checked ? s.add(t.dataset.pf) : s.delete(t.dataset.pf); A.store.set('preflight', [...s]); const n = $('cabPfN'); if (n) n.textContent = `${s.size} of ${PF.length}`; return; }
    if (t.id === 'debL') { clearTimeout(debT); debSave({ learned: t.value }); return; }
    if (t.dataset && t.dataset.cset && t.type === 'checkbox') { set(t.dataset.cset, t.checked); rerender(t.dataset.cset); return; }
    if (t.dataset && t.dataset.cdeck) { const c = cfg(), a = Array.isArray(c.descentQuizDeck) ? c.descentQuizDeck.slice() : []; const i = a.indexOf(t.dataset.cdeck); if (t.checked && i < 0) a.push(t.dataset.cdeck); if (!t.checked && i >= 0) a.splice(i, 1); set('descentQuizDeck', a.slice(0, 50)); }
  });
  function boarding() {
    if (!A || !cfg().intent) return '';
    const el = $('fIntent'); if (!el) return '';
    const v = el.value.replace(/\s+/g, ' ').trim().slice(0, 80);
    A.store.set('intentLast', v);
    return v;
  }

  // ---------- landing debrief ----------
  let debT = 0, debId = null;
  function debrief(el, ent) {
    if (!el || !A) return;
    const c = cfg(), e = A.esc, hid = c.cabinCount && ent && isN(ent.hidden);
    if (!ent || !(c.debrief || hid)) { el.hidden = true; el.innerHTML = ''; return; }
    debId = ent.id;
    el.innerHTML = `<div class="deb">${c.debrief ? `<label class="deb-l" for="debL"><span>What did you learn? <small>One line</small></span><input id="debL" type="text" maxlength="280" autocomplete="off" enterkeyhint="done" placeholder="Optional" value="${e(ent.learned || '')}"></label>
      <div class="deb-f" role="group" aria-label="How focused were you, 1 to 5"><span>Focus</span>${[1, 2, 3, 4, 5].map(n => `<button type="button" data-deb="${n}" aria-pressed="${ent.focus === n}" aria-label="Focus ${n} of 5">${n}</button>`).join('')}</div>` : ''}${hid ? `<p class="deb-h">Times the app was hidden: <b class="num">${ent.hidden}</b></p>` : ''}<div class="deb-s" aria-live="polite"></div></div>`;
    el.hidden = false;
  }
  function debSave(o) {
    if (debId == null || !A) return;
    const p = {};
    if ('learned' in o) p.learned = String(o.learned || '').replace(/\s+/g, ' ').trim().slice(0, 280);
    if ('focus' in o && o.focus >= 1 && o.focus <= 5) p.focus = Math.round(o.focus);
    if (!Object.keys(p).length) return;
    if (A.logPatch(debId, p)) { const s = document.querySelector('.deb-s'); if (s) s.textContent = 'Saved to your logbook'; }
  }

  // ---------- settings card ----------
  let setEl = null;
  function deckList() { try { const a = JSON.parse(localStorage.getItem('ft2.decks') || '[]'); return Array.isArray(a) ? a.filter(d => d && typeof d.id === 'string' && d.id.length < 64).slice(0, 50).map(d => ({ id: d.id, name: typeof d.name === 'string' && d.name.trim() ? d.name.trim().slice(0, 80) : 'Untitled deck' })) : []; } catch (e) { return []; } }
  function settings(el) {
    if (!el || !A) return;
    setEl = el;
    const c = cfg(), e = A.esc;
    const seg = (k, lab, opts, cur) => `<div class="cab-row2"><span id="cs-${k}">${lab}</span><div class="seg cab-seg" role="group" aria-labelledby="cs-${k}">${opts.map(([v, l]) => `<button type="button" data-cset="${k}" data-v="${v}" aria-pressed="${String(cur === undefined ? c[k] : cur) === String(v)}">${l}</button>`).join('')}</div></div>`;
    const tg = (k, lab, note) => `<label class="sw">${lab}<input type="checkbox" class="tog" data-cset="${k}" ${c[k] ? 'checked' : ''}></label>${note ? `<p class="cab-note">${note}</p>` : ''}`;
    const dk = Array.isArray(c.descentQuizDeck) ? 'pick' : c.descentQuizDeck, decks = deckList();
    el.innerHTML = `<div class="card cab-set"><div class="hd"><h3>In-flight study</h3></div>
      ${tg('descentQuiz', 'Descent review', 'When your plane starts its descent, offer a few flashcards that are due. Nothing shows when none are due.')}
      ${c.descentQuiz ? `<div class="cab-sub">${seg('descentQuizN', 'Cards', [[3, '3'], [5, '5'], [10, '10']])}${seg('descentQuizDeck', 'Decks', [['cur', 'Current'], ['all', 'All'], ['pick', 'Chosen']], dk)}
        ${dk === 'pick' ? `<div class="cab-decks">${decks.length ? decks.map(d => `<label><input type="checkbox" data-cdeck="${e(d.id)}" ${c.descentQuizDeck.indexOf(d.id) >= 0 ? 'checked' : ''}> <span>${e(d.name)}</span></label>`).join('') : '<p class="cab-note">No decks yet. Add one under Study.</p>'}</div>` : ''}
        ${dk !== 'cur' ? tg('descentQuizMix', 'Mix decks', 'Mixing helps with similar problem types; it can hurt plain word lists, so it starts off.') : ''}</div>` : ''}
      ${seg('breaks', 'Breaks', [['off', 'Off'], ['phase', 'Flight phases'], ['fixed', 'Timer']])}
      ${c.breaks === 'off' ? '<p class="cab-note">Optional short breaks: a quiet offer you can skip. Off suits people who prefer to break when they choose.</p>'
        : `<div class="cab-sub">${c.breaks === 'fixed' ? seg('breakEvery', 'Every', [[25, '25 min'], [50, '50 min'], [90, '90 min']]) : '<p class="cab-note">About 10 min after top of climb, then every 50 min of cruise. None in the last 20 min or on flights under an hour.</p>'}${seg('breakLen', 'Length', [['auto', 'Auto'], [3, '3 min'], [5, '5 min'], [10, '10 min']])}${c.breakLen === 'auto' ? '<p class="cab-note">Auto: about 1 minute per 10 minutes studied, 2 to 10 minutes.</p>' : ''}</div>`}
      ${tg('intent', 'Boarding plan', 'An if-then line for when you reach for your phone, printed on your boarding pass, with a pre-flight checklist.')}
      ${tg('debrief', 'Landing debrief', 'One line on what you learned and a 1 to 5 focus rating, saved to your logbook.')}
      ${tg('cabinCount', 'Count times the app was hidden', 'Shown after landing as a plain number. Locking the screen counts too.')}</div>`;
  }
  function setFrom(k, raw) {
    let v = raw;
    if (k === 'descentQuizN' || k === 'breakEvery' || (k === 'breakLen' && raw !== 'auto')) v = +raw;
    if (k === 'descentQuizDeck' && raw === 'pick') v = Array.isArray(cfg().descentQuizDeck) ? cfg().descentQuizDeck : [];
    if (A.ok[k] && !A.ok[k](v)) return;
    set(k, v); rerender(k, raw);
  }
  function rerender(k, v) {
    if (!setEl || !setEl.isConnected) return;
    settings(setEl);
    const b = setEl.querySelector(v != null ? `[data-cset="${k}"][data-v="${v}"]` : `[data-cset="${k}"]`); if (b) b.focus({ preventScroll: true });
  }

  // ---------- styles ----------
  function css() {
    if ($('cabcss')) return;
    const s = document.createElement('style'); s.id = 'cabcss';
    s.textContent = `#xCab{display:grid;gap:8px;margin-top:12px}#xCab[hidden]{display:none}
.cab-card{padding:12px 14px;border-radius:14px;background:var(--s1);box-shadow:0 0 0 .5px var(--sep);display:grid;gap:3px;animation:cabUp .45s var(--ease) both}
.cab-card b{font-size:16px}.cab-card>span{font-size:13px;color:var(--ink2)}
.cab-k{font-size:11.5px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:var(--blue)}
.cab-acts{display:flex;gap:8px;margin-top:8px}.cab-acts .btn{min-height:40px}
.cab-chip{justify-self:start}
@keyframes cabUp{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
.cab-dqp{position:fixed;z-index:40;left:0;right:0;bottom:0;display:flex;justify-content:center;padding:0 8px calc(8px + env(safe-area-inset-bottom));pointer-events:none}
.cab-dqp[hidden]{display:none}
.cab-sheet{pointer-events:auto;width:100%;max-width:520px;max-height:72vh;overflow:auto;box-sizing:border-box;background:var(--s1);color:var(--ink);border-radius:20px;padding:14px 16px 16px;box-shadow:0 12px 40px rgba(0,0,0,.35),0 0 0 .5px var(--sep);animation:cabUp .35s var(--ease) both}
.cab-hd{display:flex;align-items:center;gap:8px}.cab-hd .cab-n{margin-left:auto;font-size:13px;color:var(--ink2)}
.cab-hd .ib svg{width:16px;height:16px;stroke:currentColor;stroke-width:2.2;fill:none;stroke-linecap:round}
.cab-q,.cab-a{display:grid;gap:4px;margin-top:12px}.cab-q small,.cab-a small{font-size:12px;font-weight:600;color:var(--ink2)}
.cab-q span{font-size:19px;font-weight:700;line-height:1.3;overflow-wrap:anywhere}.cab-a span{font-size:16px;line-height:1.4;overflow-wrap:anywhere}
.cab-a:empty{display:none}.cab-sheet>.btn{width:100%;margin-top:14px}
.cab-gr{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin-top:14px}
.cab-g{min-height:46px;border:0;border-radius:12px;background:var(--fill);color:var(--ink);font:inherit;font-size:14px;font-weight:700;cursor:pointer}
.cab-g1{color:#FF453A}.cab-g2{color:var(--orange)}.cab-g3{color:var(--green)}.cab-g4{color:var(--blue)}
:root[data-theme=light] .cab-g1{color:#C5221F}
.cab-fin{display:flex;gap:6px;align-items:baseline;justify-content:center;font-size:17px}.cab-fin b{font-size:24px}
.cab-brk{position:fixed;z-index:45;inset:0;display:grid;place-items:center;padding:24px;background:color-mix(in srgb,var(--bg) 92%,transparent);-webkit-backdrop-filter:blur(18px);backdrop-filter:blur(18px)}
.cab-brk[hidden]{display:none}
.cab-bin{width:100%;max-width:420px;text-align:center;display:grid;gap:10px;justify-items:center}
.cab-big{font-size:clamp(56px,16vw,96px);font-weight:800;letter-spacing:-.03em;line-height:1}
.cab-msg{margin:0;font-size:17px;font-weight:600}.cab-fl{margin:0;font-size:14px;color:var(--ink2)}.cab-bin .btn{width:100%;margin-top:8px}
.cab-int{margin-top:12px}.cab-pre{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}.cab-pre .chip{height:auto;min-height:32px;white-space:normal;text-align:left}
.cab-pre .chip[aria-pressed=true]{background:var(--btn);color:#fff}
.cab-pf{margin-top:10px;font-size:14px}.cab-pf summary{cursor:pointer;font-weight:600;color:var(--ink2);padding:6px 2px}.cab-pf summary small{font-weight:500;margin-left:4px}
.cab-pfl{display:grid;gap:2px;padding:2px 2px 4px}.cab-pfl label,.cab-decks label{display:flex;gap:10px;align-items:center;min-height:36px}.cab-pfl input,.cab-decks input{width:20px;height:20px;accent-color:var(--btn);flex:none}
.cab-pfl small{color:var(--ink2)}.cab-pfl a{color:var(--blue)}
.cab-set .sw{padding:10px 0 0}.cab-note{margin:4px 0 0;font-size:12.5px;color:var(--ink2)}
.cab-row2{display:grid;grid-template-columns:72px 1fr;align-items:center;gap:10px;margin-top:12px;font-size:15px}
.cab-sub{margin:2px 0 4px;padding-left:12px;border-left:2px solid var(--sep)}.cab-decks{display:grid;margin-top:6px}
.deb{margin:0 0 14px;text-align:left;display:grid;gap:10px}
.deb-l span{display:block;font-size:13px;font-weight:600;margin:0 0 6px 2px}.deb-l small{font-weight:500;opacity:.8}
.deb-l input{width:100%;box-sizing:border-box;height:44px;border-radius:12px;border:0;background:rgba(255,255,255,.92);color:#0b2a14;padding:0 14px;font-size:16px;outline:none}
.deb-f{display:flex;align-items:center;gap:6px}.deb-f span{font-size:13px;font-weight:600;margin-right:4px}
.deb-f button{flex:1;min-height:40px;border:0;border-radius:11px;background:rgba(255,255,255,.2);color:#fff;font:inherit;font-size:15px;font-weight:700;cursor:pointer}
.deb-f button[aria-pressed=true]{background:#fff;color:#16632F}
.deb-h{margin:0;font-size:13.5px;opacity:.9}.deb-s{font-size:12.5px;min-height:1em;opacity:.85}.deb-s:empty{display:none}
@media (prefers-reduced-motion:reduce){.cab-card,.cab-sheet{animation:none}}`;
    document.head.appendChild(s);
  }

  function init(api) { A = api; cache = null; css(); window.addEventListener('storage', e => { if (e.key && e.key.startsWith('ft2.')) cache = null; }); }
  window.CABIN = { init, cfg, reload: () => { cache = null; }, onFix, tick, end, board, boarding, debrief, settings, T, DEF,
    _dqStep: dqStep, _tocStep: tocStep, _brkNext: brkNext, _brkLen: brkLen };
})();
