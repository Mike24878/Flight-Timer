// Flight Timer widget for iPhone and iPad. Runs in the free Scriptable app.
// Shows your flight's countdown to landing and your next calendar event.
// Name this script exactly: Flight Timer
// Widget parameter (optional): "flight" = only the flight, "next" = only the calendar, empty = both.
// The flight comes from the app's "Send to widget" button. Calendar events are read on this device and never sent anywhere.
const BASE = 'https://flight-timer.hanebuthm4.workers.dev'
const KEY = 'flight-timer.flight', MIN = 6e4
const AMBER = new Color('#FFB000'), GREEN = new Color('#30D158'), INK = new Color('#FFFFFF'), DIM = new Color('#9A9AA2')

const num = (v, lo, hi) => { const n = Number(v); return v !== '' && v != null && isFinite(n) && n >= lo && n <= hi ? n : null }
const txt = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n)
const hm = t => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })

// ---------- the saved flight ----------
// Checks what arrived in the link; returns null if it isn't a usable flight.
function readFlight(q, now) {
  const f = { fn: txt(q.fn, 12), o: txt(q.o, 4).toUpperCase(), d: txt(q.d, 4).toUpperCase(), city: txt(q.city, 40), hex: txt(q.hex, 7).toLowerCase(),
    la: num(q.la, -90, 90), lo: num(q.lo, -180, 180), eta: num(q.eta, now - 864e5, now + 2 * 864e5), base: num(q.base, 0.5, 3000), ck: num(q.ck, 100, 700) || 450, at: now }
  if (!f.fn || !/^[A-Z0-9]{3,4}$/.test(f.d) || f.la == null || f.lo == null || f.eta == null) return null
  if (!/^[0-9a-f]{6}$/.test(f.hex)) f.hex = ''
  f.k = f.base ? Math.min(1.4, Math.max(0.7, (f.eta - now) / MIN / f.base)) : 1 // keeps the app's own correction (wind, speed history)
  return f
}
function loadFlight() { try { return Keychain.contains(KEY) ? JSON.parse(Keychain.get(KEY)) : null } catch (e) { return null } }
function saveFlight(f) { Keychain.set(KEY, JSON.stringify(f)) }

const R = Math.PI / 180
function nm(a, b, c, d) { const s = Math.sin((c - a) * R / 2) ** 2 + Math.cos(a * R) * Math.cos(c * R) * Math.sin((d - b) * R / 2) ** 2; return 6880.1 * Math.asin(Math.min(1, Math.sqrt(s))) }
// Same formula as etaBase() in the app, without its speed history: minutes left from distance, speed and height.
function minutesLeft(left, gs, alt, rate, ck) {
  const cruise = alt >= 25000 && Math.abs(rate || 0) < 300 && gs >= 100
  const far = cruise ? gs : Math.max(gs, ck * Math.min(1, 0.75 + left / 2000)), near = Math.max(gs, 160), w = Math.min(1, Math.max(0, (left - 150) / 100))
  return left / (near + (far - near) * w) * 60 + Math.min(10, left / 20)
}
// Asks the app's own live feed where the plane is now. Any failure keeps the last known landing time.
async function refreshFlight(f, now) {
  if (!f.hex || f.landed || now - f.at < 2 * MIN) return f
  try {
    const r = new Request(BASE + '/api/traffic?hex=' + f.hex); r.timeoutInterval = 8
    const j = await r.loadJSON(), a = j && Array.isArray(j.ac) && j.ac[0]
    if (!a || typeof a[2] !== 'number' || typeof a[3] !== 'number' || a[10] > 120) return f
    const left = nm(a[2], a[3], f.la, f.lo), alt = a[4]
    if (alt === -1) { if (left < 8) { f.landed = Math.min(now, f.eta); f.at = now; saveFlight(f) } return f }
    if (typeof alt !== 'number' || typeof a[5] !== 'number') return f
    f.eta = now + minutesLeft(left, a[5], alt, a[7], f.ck) * f.k * MIN; f.at = now; saveFlight(f)
  } catch (e) { /* offline: keep the last estimate */ }
  return f
}
// Old flights leave the widget: an hour after landing, or three hours after the expected time.
const flightOver = (f, now) => !f || (f.landed ? now - f.landed > 60 * MIN : now - f.eta > 180 * MIN)

// ---------- the calendar ----------
async function nextEvent(now) {
  try {
    const list = await CalendarEvent.between(new Date(now - 12 * 60 * MIN), new Date(now + 36 * 60 * MIN))
    const ev = list.filter(e => !e.isAllDay && e.endDate.getTime() > now).map(e => ({ t: txt(e.title, 80) || 'Event', s: e.startDate.getTime(), e: e.endDate.getTime(), l: txt(e.location, 60) })).sort((a, b) => a.s - b.s)
    const up = ev.find(e => e.s > now), on = ev.filter(e => e.s <= now).pop()
    // an event you are in stays up until the next one is 15 minutes away
    return on && !(up && up.s - now <= 15 * MIN) ? on : up || null
  } catch (e) { return null }
}

// ---------- drawing ----------
function timer(box, t, size, color) { const d = box.addDate(new Date(t)); d.applyTimerStyle(); d.font = Font.boldMonospacedSystemFont(size); d.textColor = color; d.lineLimit = 1; d.minimumScaleFactor = 0.5; return d }
function line(box, s, size, color, bold) { const x = box.addText(s); x.font = bold ? Font.semiboldSystemFont(size) : Font.regularSystemFont(size); x.textColor = color; x.lineLimit = 1; x.minimumScaleFactor = 0.7; return x }
function drawFlight(box, f, now, size) {
  line(box, f.fn + '  ' + (f.o ? f.o + ' \u2192 ' : 'to ') + f.d, 12, DIM, true); box.addSpacer(2)
  if (f.landed) { line(box, 'Landed', size, GREEN, true); line(box, hm(f.landed) + (f.city ? ' in ' + f.city : ''), 12, DIM) }
  else if (f.eta <= now) { line(box, 'Landing', size, AMBER, true); line(box, 'Expected ' + hm(f.eta), 12, DIM) }
  else { timer(box, f.eta, size, AMBER); line(box, 'Lands ' + hm(f.eta) + (now - f.at > 30 * MIN ? ', as of ' + hm(f.at) : ''), 12, DIM) }
}
function drawEvent(box, e, now, size) {
  const on = e.s <= now
  line(box, on ? 'Now, ends in' : 'Next, starts in', 12, DIM, true); box.addSpacer(2)
  timer(box, on ? e.e : e.s, size, on ? GREEN : AMBER)
  line(box, e.t, 14, INK, true); line(box, hm(e.s) + (e.l ? ' \u00b7 ' + e.l : ''), 12, DIM)
}
function build(family, f, e, now) {
  const w = new ListWidget(), soon = [now + 10 * MIN]
  if (f && !f.landed && f.eta > now) soon.push(f.eta); if (e) soon.push(e.s > now ? e.s : e.e)
  w.refreshAfterDate = new Date(Math.max(now + MIN, Math.min(...soon)))
  const flying = f && !f.landed && f.eta > now
  if (family === 'accessoryInline') { // one line of text above the clock
    w.addText(flying ? f.d + ' lands ' + hm(f.eta) : f && f.landed ? 'Landed in ' + f.d : e ? hm(e.s) + ' ' + e.t : 'No flight'); return w
  }
  if (family === 'accessoryCircular') {
    w.addAccessoryWidgetBackground = true
    const t = flying ? f.eta : e ? (e.s > now ? e.s : e.e) : 0, a = w.addText(flying ? f.d : f && f.landed ? f.d : e ? 'NEXT' : 'FLT'); a.font = Font.semiboldSystemFont(11); a.centerAlignText()
    if (t && !(f && f.landed)) { const d = timer(w, t, 13, INK); d.centerAlignText() } else { const x = w.addText(f && f.landed ? 'Landed' : '--'); x.font = Font.semiboldSystemFont(11); x.centerAlignText() }
    return w
  }
  if (family === 'accessoryRectangular') {
    if (f) { line(w, f.fn + ' to ' + f.d, 13, INK, true); if (flying) timer(w, f.eta, 20, INK); else line(w, f.landed ? 'Landed ' + hm(f.landed) : 'Landing now', 15, INK, true); if (e) line(w, hm(e.s) + ' ' + e.t, 12, INK) }
    else if (e) { line(w, e.t, 13, INK, true); timer(w, e.s > now ? e.s : e.e, 20, INK); line(w, e.s > now ? 'Starts ' + hm(e.s) : 'Ends ' + hm(e.e), 12, INK) }
    else line(w, 'No flight or event', 13, INK)
    return w
  }
  w.backgroundColor = new Color('#0B0B0D'); w.setPadding(14, 14, 14, 14); w.url = BASE + '/'
  if (!f && !e) { line(w, 'FLIGHT TIMER', 12, AMBER, true); w.addSpacer(6); const x = w.addText('Board a flight in the app, then tap Send to widget.'); x.font = Font.regularSystemFont(13); x.textColor = INK; return w }
  if (family === 'small') { f ? drawFlight(w, f, now, 28) : drawEvent(w, e, now, 28); if (f && e) { w.addSpacer(); line(w, hm(e.s) + ' ' + e.t, 12, INK, true) } return w }
  if (family === 'large' || family === 'extraLarge') { if (f) drawFlight(w, f, now, 44); if (f && e) w.addSpacer(18); if (e) drawEvent(w, e, now, 36); w.addSpacer(); return w }
  const row = w.addStack(); if (!(f && e)) { const c = row.addStack(); c.layoutVertically(); f ? drawFlight(c, f, now, 40) : drawEvent(c, e, now, 40); return w }
  const a = row.addStack(); a.layoutVertically(); drawFlight(a, f, now, 28); row.addSpacer(14); const b = row.addStack(); b.layoutVertically(); drawEvent(b, e, now, 28)
  return w
}

// ---------- run ----------
const now = Date.now(), q = args.queryParameters || {}, mode = txt(args.widgetParameter, 10).toLowerCase()
let note = ''
if (q.fn) { const f = readFlight(q, now); if (f) saveFlight(f); else note = 'That link had no usable flight.' }
else if (q.clear === '1' && Keychain.contains(KEY)) Keychain.remove(KEY)
let flight = mode === 'next' ? null : loadFlight()
if (flight) flight = await refreshFlight(flight, now)
if (flightOver(flight, now)) flight = null
const event = mode === 'flight' ? null : await nextEvent(now)
const widget = build(config.widgetFamily || 'medium', flight, event, now)
if (config.runsInWidget) Script.setWidget(widget)
else { if (note) { const a = new Alert(); a.title = 'Flight Timer'; a.message = note; a.addAction('OK'); await a.presentAlert() } await widget.presentMedium() }
Script.complete()
