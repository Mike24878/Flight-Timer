// Parsers for /api/conditions: the FAA NAS Status airport feed (XML) and aviationweather.gov METARs (JSON).
// Plain JavaScript with no dependencies, so the Netlify function, the Cloudflare Worker and the Node tests share it.

// "37 minutes", "1 hour and 11 minutes", "2 hours", "1 hr 5 min" -> minutes (null when nothing matches)
export function durMin(s) {
  if (s == null) return null
  const t = String(s).toLowerCase()
  const h = /(\d+(?:\.\d+)?)\s*(?:hours?|hrs?|h)\b/.exec(t), m = /(\d+)\s*(?:minutes?|mins?|m)\b/.exec(t)
  if (!h && !m) return /^\s*\d+\s*$/.test(t) ? Number(t) : null
  return Math.round((h ? Number(h[1]) * 60 : 0) + (m ? Number(m[1]) : 0))
}

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" }
const cp = (n, all) => Number.isInteger(n) && n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : all
const unent = s => String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e) =>
  e[0] === "#" ? cp(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1)), all) : ENT[e.toLowerCase()] ?? all)
// all <tag ...>...</tag> blocks (non-nested use only; the feed never nests a tag inside itself)
function blocks(xml, tag) {
  const out = [], re = new RegExp(`<${tag}(\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "g")
  let m
  while ((m = re.exec(xml))) out.push({ attrs: m[1] || "", body: m[2] })
  return out
}
const text = (xml, tag) => { const b = blocks(xml, tag)[0]; return b ? unent(b.body.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")).replace(/\s+/g, " ").trim() : "" }
const attr = (attrs, name) => { const m = new RegExp(`${name}\\s*=\\s*"([^"]*)"`, "i").exec(attrs); return m ? unent(m[1]) : "" }

const MON = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 }
// "Wed Nov 4 17:05:45 2026 GMT" -> ms
export function nasTime(s) {
  const m = /([A-Za-z]{3})\s+(\d{1,2})\s+(\d{1,2}):(\d{2}):(\d{2})\s+(\d{4})/.exec(s || "")
  if (!m || MON[m[1].toLowerCase()] == null) return null
  return Date.UTC(+m[6], MON[m[1].toLowerCase()], +m[2], +m[3], +m[4], +m[5])
}
// "Nov 03 at 07:30 UTC." -> ms, the year taken from the feed's own update time (a date far in the future is last year's)
export function closureTime(s, ref) {
  const m = /([A-Za-z]{3})\s+(\d{1,2})\s+at\s+(\d{1,2}):(\d{2})/.exec(s || "")
  if (!m || MON[m[1].toLowerCase()] == null || !ref) return null
  const y = new Date(ref).getUTCFullYear()
  let t = Date.UTC(y, MON[m[1].toLowerCase()], +m[2], +m[3], +m[4])
  if (t - ref > 200 * 864e5) t = Date.UTC(y - 1, MON[m[1].toLowerCase()], +m[2], +m[3], +m[4])
  else if (ref - t > 200 * 864e5) t = Date.UTC(y + 1, MON[m[1].toLowerCase()], +m[2], +m[3], +m[4])
  return t
}

// The whole NAS Status feed -> { updated, airports: { LID: [items] } }. Items:
//   {kind:'gs', reason, end}                      ground stop (flights to this airport held at their origin)
//   {kind:'gdp', reason, avg, max}                 ground delay program (minutes)
//   {kind:'arr'|'dep', reason, min, max, trend}   general arrival / departure delay (minutes)
//   {kind:'closed', reason, start, reopen, ga, daily}  closure NOTAM (ga: only closed to transient general aviation)
export function parseNas(xml) {
  const s = String(xml || "")
  if (!/<AIRPORT_STATUS_INFORMATION[\s>]/.test(s)) throw new Error("not a NAS status document")
  const updated = nasTime(text(s, "Update_Time"))
  const airports = {}
  const add = (lid, item) => { lid = String(lid || "").trim().toUpperCase(); if (!/^[A-Z0-9]{3,4}$/.test(lid)) return; (airports[lid] ||= []).push(item) }
  for (const list of blocks(s, "Ground_Stop_List")) for (const p of blocks(list.body, "Program"))
    add(text(p.body, "ARPT"), { kind: "gs", reason: text(p.body, "Reason"), end: text(p.body, "End_Time") })
  for (const list of blocks(s, "Ground_Delay_List")) for (const p of blocks(list.body, "Ground_Delay"))
    add(text(p.body, "ARPT"), { kind: "gdp", reason: text(p.body, "Reason"), avg: durMin(text(p.body, "Avg")), max: durMin(text(p.body, "Max")) })
  for (const list of blocks(s, "Arrival_Departure_Delay_List")) for (const d of blocks(list.body, "Delay")) {
    const lid = text(d.body, "ARPT"), reason = text(d.body, "Reason")
    for (const ad of blocks(d.body, "Arrival_Departure")) {
      const type = attr(ad.attrs, "Type").toLowerCase()
      add(lid, { kind: type.startsWith("arr") ? "arr" : "dep", reason, min: durMin(text(ad.body, "Min")), max: durMin(text(ad.body, "Max")), trend: text(ad.body, "Trend") })
    }
  }
  for (const list of blocks(s, "Airport_Closure_List")) for (const a of blocks(list.body, "Airport")) {
    const reason = text(a.body, "Reason"), start = closureTime(text(a.body, "Start"), updated), reopen = closureTime(text(a.body, "Reopen"), updated)
    const daily = /\bDLY\s+(\d{4})-(\d{4})\b/.exec(reason)
    add(text(a.body, "ARPT"), { kind: "closed", reason, start, reopen: reopen != null && start != null && reopen < start ? reopen + 365 * 864e5 : reopen,
      ga: /TRANSIENT|NON[\s-]*SKED|\bGA\b|GENERAL AVIATION/i.test(reason), daily: daily ? daily[1] + "-" + daily[2] : null })
  }
  return { updated, airports }
}

// a closure is in force now: inside its dates and, for a daily closure ("DLY 0730-1415"), inside the daily window (UTC)
export function closureActive(c, now) {
  if (c.start != null && now < c.start) return false
  if (c.reopen != null && now >= c.reopen) return false
  if (!c.daily) return true
  const [a, b] = c.daily.split("-").map(x => +x.slice(0, 2) * 60 + +x.slice(2)), d = new Date(now), t = d.getUTCHours() * 60 + d.getUTCMinutes()
  return a <= b ? t >= a && t < b : t >= a || t < b
}

// US airports (and territories) the NAS feed covers, keyed by FAA location id: KJFK -> JFK; Alaska, Hawaii,
// Guam, Puerto Rico and the Virgin Islands use the IATA-style code the caller passes as faa (PANC -> ANC).
export function nasId(icao, faa) {
  icao = String(icao || "").toUpperCase(); faa = String(faa || "").toUpperCase()
  if (/^K[A-Z0-9]{3}$/.test(icao)) return icao.slice(1)
  if (/^(P[AFHGOPW]|TJ|TI)[A-Z0-9]{2}$/.test(icao) && /^[A-Z0-9]{3}$/.test(faa)) return faa
  return null
}

// The items for one airport, trimmed to what matters to an arriving airliner, plus a one-number arrival delay summary.
export function nasFor(doc, lid, now = Date.now()) {
  const raw = (doc && doc.airports[lid]) || []
  const items = raw.filter(x => x.kind !== "closed" || (!x.ga && closureActive(x, now)))
    .map(x => x.kind === "closed" ? { kind: "closed", reopen: x.reopen, daily: x.daily } : x)
  const gdp = items.find(x => x.kind === "gdp" && x.avg != null), arr = items.find(x => x.kind === "arr" && (x.min != null || x.max != null))
  const arrDelay = gdp ? { src: "gdp", avg: gdp.avg, max: gdp.max } : arr ? { src: "arr", min: arr.min, max: arr.max, trend: arr.trend || "" } : null
  return { lid, updated: doc && doc.updated, items, arrDelay }
}

// ---------- METAR ----------
const num = v => (typeof v === "number" && isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && isFinite(Number(v)) ? Number(v) : null)
// visibility in statute miles: 10, "10+", "6+", "1/2", "1 1/2", "P6SM", "M1/4"
export function visSm(v) {
  if (typeof v === "number") return isFinite(v) ? { sm: v, plus: false } : null
  const t = String(v ?? "").trim().toUpperCase().replace(/SM$/, "")
  if (!t) return null
  const plus = /\+$|^P/.test(t), s = t.replace(/\+$/, "").replace(/^[PM]/, "")
  const m = /^(\d+)?\s*(?:(\d+)\/(\d+))?$/.exec(s)
  if (!m || (!m[1] && !m[2])) return null
  return { sm: (m[1] ? +m[1] : 0) + (m[2] ? +m[2] / +m[3] : 0), plus }
}
// lowest broken or overcast layer, or the vertical visibility into an obscured sky (feet above ground)
export function ceilingFt(m) {
  let c = null
  for (const l of Array.isArray(m.clouds) ? m.clouds : []) {
    const b = num(l && l.base)
    if (l && /^(BKN|OVC|OVX|VV)$/i.test(String(l.cover)) && b != null) c = c == null ? b : Math.min(c, b)
  }
  const vv = num(m.vertVis)
  if (vv != null) c = c == null ? vv : Math.min(c, vv)
  if (c == null && /^(OVX|VV)$/i.test(String(m.cover || ""))) c = 0
  return c
}
// FAA flight categories: LIFR ceiling < 500 ft or vis < 1 sm; IFR < 1000 / < 3; MVFR <= 3000 / <= 5; else VFR
export function flightCat(ceil, vis) {
  if ((ceil != null && ceil < 500) || (vis != null && vis < 1)) return "LIFR"
  if ((ceil != null && ceil < 1000) || (vis != null && vis < 3)) return "IFR"
  if ((ceil != null && ceil <= 3000) || (vis != null && vis <= 5)) return "MVFR"
  return ceil == null && vis == null ? null : "VFR"
}
// one METAR record (aviationweather.gov /api/.../metar?format=json returns an array of these) -> compact fields
export function parseMetar(list) {
  const m = Array.isArray(list) ? list[0] : list
  if (!m || typeof m !== "object" || !m.icaoId) return null
  const v = visSm(m.visib), ceil = ceilingFt(m)
  const wdir = m.wdir === "VRB" || String(m.wdir).toUpperCase() === "VRB" ? "VRB" : num(m.wdir)
  const cat = /^(VFR|MVFR|IFR|LIFR)$/.test(String(m.fltCat || "")) ? m.fltCat : flightCat(ceil, v && v.sm)
  const obs = num(m.obsTime)
  return {
    icao: String(m.icaoId), name: typeof m.name === "string" ? m.name : "", raw: typeof m.rawOb === "string" ? m.rawOb : "",
    obs: obs != null ? obs * 1000 : (Date.parse(m.reportTime) || null),
    wdir, wspd: num(m.wspd), wgst: num(m.wgst), vis: v ? v.sm : null, visPlus: !!(v && v.plus), ceil, cat,
    temp: num(m.temp), wx: typeof m.wxString === "string" ? m.wxString : "",
  }
}
