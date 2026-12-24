// Flight Timer widget for iPhone and iPad. Runs in the free Scriptable app.
// Shows your flight's countdown to landing and your next calendar event.
// Name this script exactly: Flight Timer
// Widget parameter (optional): "flight" = only the flight, "next" = only the calendar, empty = both.
// The flight comes from the app's "Send to widget" button. Calendar events are read on this device and never sent anywhere.
const BASE = 'https://flight-timer.hanebuthm4.workers.dev'
const KEY = 'flight-timer.flight', MIN = 6e4
const AMBER = new Color('#FFB000'), GREEN = new Color('#30D158'), INK = new Color('#FFFFFF'), DIM = new Color('#9A9AA2')

const num = (v, lo, hi) => { const n = Number(v); return v !== '' && v != null && isFinite(n) && n >= lo && n <= hi ? n : null }
const txt = v => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim()
const cut = (v, n) => Array.from(txt(v)).slice(0, n).join('') // never splits an emoji in half
const hm = t => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
// a time on another day says which one
const when = (t, now) => (new Date(t).toDateString() === new Date(now).toDateString() ? '' : new Date(t).toLocaleDateString([], { weekday: 'short' }) + ' ') + hm(t)

// ---------- the saved flight ----------
// Checks what arrived in the link; returns null if it isn't a usable flight.
function readFlight(q, now) {
  const f = { fn: cut(q.fn, 12), o: cut(q.o, 4).toUpperCase(), d: cut(q.d, 4).toUpperCase(), city: cut(q.city, 40), hex: cut(q.hex, 7).toLowerCase(),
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
// Same table as etaCorr() in the app
const ECD = [0, 5, 10, 30, 60, 100, 150, 250, 400, 700], EC = [[0,0,0,0,0,-17,71,74,45,35,-39,80,117,78,62,-11,19,99,96,77,15,21,35,71,78,-36,20,37,37,52,-71,-26,12,23,15,-23,-4,-2,-2,0,14,25,28,10,12,11,9,9,14,10],[0,0,0,0,0,14,45,45,36,31,3,46,67,61,55,12,41,66,69,66,-16,15,43,56,61,-93,-19,22,37,44,-166,-72,-4,7,19,-33,-40,-31,-1,6,24,2,-6,23,28,7,-14,-20,19,26]]
function etaCorr(alt, rate, left) {
  let i = 0; while (i < 8 && left >= ECD[i + 1]) i++
  const f = Math.min(1, Math.max(0, (left - ECD[i]) / (ECD[i + 1] - ECD[i]))), h = Math.min(40, Math.max(0, (alt || 0) / 1e3)), j = Math.min(3, Math.floor(h / 10)), g = h / 10 - j, c = Math.min(1, Math.max(0, (rate || 0) / 1e3))
  const at = T => (T[i * 5 + j] * (1 - f) + T[i * 5 + 5 + j] * f) * (1 - g) + (T[i * 5 + 1 + j] * (1 - f) + T[i * 5 + 6 + j] * f) * g
  return (at(EC[0]) * (1 - c) + at(EC[1]) * c) / 10
}
// Same formula as etaBase() in the app, without its speed history: minutes left from distance, speed and height.
function minutesLeft(left, gs, alt, rate, ck) {
  const cruise = alt >= 25000 && Math.abs(rate || 0) < 300 && gs >= 100
  const far = cruise ? gs : Math.max(gs, ck * Math.min(1, 0.75 + left / 2000)), near = Math.max(gs, 160), w = Math.min(1, Math.max(0, (left - 150) / 100))
  return Math.max(Math.min(0.2, left / 10), left / (near + (far - near) * w) * 60 + Math.min(10, left / 20) + etaCorr(alt, rate, left))
}
// True when the track (degrees) points away from the destination.
function headingAway(a, b, c, d, trk) {
  const y = Math.sin((d - b) * R) * Math.cos(c * R), x = Math.cos(a * R) * Math.sin(c * R) - Math.sin(a * R) * Math.cos(c * R) * Math.cos((d - b) * R)
  return Math.abs((trk - Math.atan2(y, x) / R + 900) % 360 - 180) > 100
}
// Asks the app's own live feed where the plane is now. Any failure keeps the last known landing time.
async function refreshFlight(f, now) {
  if (!f.hex || f.landed || now - f.at < 2 * MIN) return f
  try {
    const r = new Request(BASE + '/api/traffic?hex=' + f.hex); r.timeoutInterval = 8
    const j = await r.loadJSON(), a = j && Array.isArray(j.ac) && j.ac[0]
    if (!a || typeof a[2] !== 'number' || typeof a[3] !== 'number' || a[10] > 120) return f
    const left = nm(a[2], a[3], f.la, f.lo), alt = a[4], seen = typeof f.min === 'number' // f.min: closest it has been seen in the air
    // Gone from the destination: after being close that means it landed and flew on; otherwise it is going elsewhere.
    const gone = () => { if (f.min < 15) f.landed = Math.min(now, f.eta); else f.away = true; f.at = now; saveFlight(f); return f }
    if (alt === -1) { if (left < 8) { f.landed = Math.min(now, f.eta); f.at = now; saveFlight(f) } else if (seen) return gone(); return f }
    if (typeof alt !== 'number' || typeof a[5] !== 'number') return f
    // the same airframe soon flies its next leg, and a diverted one turns off: neither is a new landing time
    if ((seen && left > f.min + 60) || (now - f.eta > 20 * MIN && left > 40 && typeof a[6] === 'number' && headingAway(a[2], a[3], f.la, f.lo, a[6]))) return gone()
    f.away = false; f.min = seen ? Math.min(f.min, left) : left
    f.eta = now + minutesLeft(left, a[5], alt, a[7], f.ck) * f.k * MIN; f.at = now; saveFlight(f)
  } catch (e) { /* offline: keep the last estimate */ }
  return f
}
// Old flights leave the widget: an hour after landing, or three hours after the expected time.
const flightOver = (f, now) => !f || (f.landed ? now - f.landed > 60 * MIN : now - f.eta > 180 * MIN)

// ---------- the calendar ----------
let calendarOff = false
async function nextEvent(now) {
  calendarOff = false
  try {
    const list = await CalendarEvent.between(new Date(now - 12 * 60 * MIN), new Date(now + 36 * 60 * MIN))
    const ev = list.filter(e => !e.isAllDay && e.endDate.getTime() > now).map(e => ({ t: cut(e.title, 80) || 'Event', s: e.startDate.getTime(), e: e.endDate.getTime(), l: cut(e.location, 60) })).sort((a, b) => a.s - b.s)
    const up = ev.find(e => e.s > now), on = ev.filter(e => e.s <= now).pop()
    // an event you are in stays up until the next one is 15 minutes away
    return on && !(up && up.s - now <= 15 * MIN) ? on : up || null
  } catch (e) { calendarOff = true; return null }
}

// ---------- drawing ----------
function timer(box, t, size, color) { const d = box.addDate(new Date(t)); d.applyTimerStyle(); d.font = Font.boldMonospacedSystemFont(size); d.textColor = color; d.lineLimit = 1; d.minimumScaleFactor = 0.5; return d }
function line(box, s, size, color, bold) { const x = box.addText(s); x.font = bold ? Font.semiboldSystemFont(size) : Font.regularSystemFont(size); x.textColor = color; x.lineLimit = 1; x.minimumScaleFactor = 0.7; return x }
function drawFlight(box, f, now, size) {
  line(box, f.fn + '  ' + (f.o ? f.o + ' \u2192 ' : 'to ') + f.d, 12, DIM, true); box.addSpacer(2)
  if (f.landed) { line(box, 'Landed', size, GREEN, true); line(box, hm(f.landed) + (f.city ? ' in ' + f.city : ''), 12, DIM) }
  else if (f.away) { line(box, 'Off course', size, AMBER, true); line(box, 'Open the app to check', 12, DIM) }
  else if (f.eta <= now) { line(box, 'Landing', size, AMBER, true); line(box, 'Expected ' + hm(f.eta), 12, DIM) }
  else { timer(box, f.eta, size, AMBER); line(box, 'Lands ' + hm(f.eta) + (now - f.at > 30 * MIN ? ', as of ' + hm(f.at) : ''), 12, DIM) }
}
function drawEvent(box, e, now, size) {
  const on = e.s <= now
  line(box, on ? 'Now, ends in' : 'Next, starts in', 12, DIM, true); box.addSpacer(2)
  timer(box, on ? e.e : e.s, size, on ? GREEN : AMBER)
  line(box, e.t, 14, INK, true); line(box, when(e.s, now) + (e.l ? ' \u00b7 ' + e.l : ''), 12, DIM)
}
function build(family, f, e, now) {
  const w = new ListWidget(), soon = [now + 10 * MIN]
  const flying = f && !f.landed && !f.away && f.eta > now
  if (flying) soon.push(f.eta); if (e) soon.push(e.s > now ? e.s : e.e)
  w.refreshAfterDate = new Date(Math.max(now + MIN, Math.min(...soon)))
  if (family === 'accessoryInline') { // one line of text above the clock
    w.addText(f ? (f.landed ? 'Landed in ' + f.d : f.away ? f.d + ' off course' : f.d + (flying ? ' lands ' : ' due ') + hm(f.eta)) : e ? when(e.s, now) + ' ' + e.t : 'No flight'); return w
  }
  if (family === 'accessoryCircular') {
    w.addAccessoryWidgetBackground = true
    const t = flying ? f.eta : !f && e ? (e.s > now ? e.s : e.e) : 0, a = w.addText(f ? f.d : e ? (e.s > now ? 'NEXT' : 'NOW') : 'FLT'); a.font = Font.semiboldSystemFont(11); a.centerAlignText()
    if (t) { const d = timer(w, t, 13, INK); d.centerAlignText() } else { const x = w.addText(!f ? '--' : f.landed ? 'Landed' : f.away ? 'Off' : 'Due'); x.font = Font.semiboldSystemFont(11); x.centerAlignText() }
    return w
  }
  if (family === 'accessoryRectangular') {
    if (f) { line(w, f.fn + ' to ' + f.d, 13, INK, true); if (flying) timer(w, f.eta, 20, INK); else line(w, f.landed ? 'Landed ' + hm(f.landed) : f.away ? 'Off course' : 'Landing now', 15, INK, true); if (e) line(w, when(e.s, now) + ' ' + e.t, 12, INK) }
    else if (e) { line(w, e.t, 13, INK, true); timer(w, e.s > now ? e.s : e.e, 20, INK); line(w, e.s > now ? 'Starts ' + when(e.s, now) : 'Ends ' + when(e.e, now), 12, INK) }
    else line(w, 'No flight or event', 13, INK)
    return w
  }
  w.backgroundColor = new Color('#0B0B0D'); w.setPadding(14, 14, 14, 14); w.url = BASE + '/'
  if (!f && !e) { line(w, 'FLIGHT TIMER', 12, AMBER, true); w.addSpacer(6); const x = w.addText(mode !== 'next' ? 'Board a flight in the app, then tap Send to widget.' : calendarOff ? 'Calendar access is off. Allow it for Scriptable in Settings.' : 'No upcoming events.'); x.font = Font.regularSystemFont(13); x.textColor = INK; return w }
  if (family === 'small') { f ? drawFlight(w, f, now, 28) : drawEvent(w, e, now, 28); if (f && e) { w.addSpacer(); line(w, when(e.s, now) + ' ' + e.t, 12, INK, true) } return w }
  if (family === 'large' || family === 'extraLarge') { if (f) drawFlight(w, f, now, 44); if (f && e) w.addSpacer(18); if (e) drawEvent(w, e, now, 36); w.addSpacer(); return w }
  const row = w.addStack(); if (!(f && e)) { const c = row.addStack(); c.layoutVertically(); f ? drawFlight(c, f, now, 40) : drawEvent(c, e, now, 40); return w }
  const a = row.addStack(); a.layoutVertically(); drawFlight(a, f, now, 28); row.addSpacer(14); const b = row.addStack(); b.layoutVertically(); drawEvent(b, e, now, 28)
  return w
}

// ---------- run ----------
const now = Date.now(), q = args.queryParameters || {}, mode = cut(args.widgetParameter, 10).toLowerCase()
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
