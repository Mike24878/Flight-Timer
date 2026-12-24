import type { Config } from "@netlify/functions"
import traffic from "./traffic.mts"
import routeset from "./routeset.mts"

// One live flight for the Claude widget, which has no map and can't work this out itself.
//   /api/pick?min=60[&not=a1b2c3]     up to 3 airborne flights that land in about 60 minutes, best first
//   /api/pick?hex=a1b2c3&to=40.64,-73.78   the same plane again: minutes left to that airport, or landed
// Without lat/lon it searches near the visitor (Cloudflare's approximate place), then other busy regions.
type Row = [string, string, number, number, number | null, number | null, number | null, number | null, ...unknown[]]
type Ap = { iata: string; icao: string; name: string; location: string; lat: number; lon: number }
const R = 3440.065, rad = Math.PI / 180
export function nm(a: number, b: number, c: number, d: number) {
  const x = Math.sin((c - a) * rad / 2) ** 2 + Math.cos(a * rad) * Math.cos(c * rad) * Math.sin((d - b) * rad / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)))
}
function bearing(a: number, b: number, c: number, d: number) {
  const y = Math.sin((d - b) * rad) * Math.cos(c * rad), x = Math.cos(a * rad) * Math.sin(c * rad) - Math.sin(a * rad) * Math.cos(c * rad) * Math.cos((d - b) * rad)
  return (Math.atan2(y, x) / rad + 360) % 360
}
// etaBase() in site/app.js, with one cruise speed for all types
export function minutesLeft(alt: number, gs: number, rate: number, left: number) {
  const cr = alt >= 25000 && Math.abs(rate) < 300 && gs >= 100
  const far = cr ? gs : Math.max(gs, 440 * Math.min(1, 0.75 + left / 2000)), near = Math.max(gs, 160)
  const w = Math.min(1, Math.max(0, (left - 150) / 100))
  return left / (near + (far - near) * w) * 60 + Math.min(10, left / 20)
}
// The leg of a route that the plane is flying: little detour and pointing at the end. Null when none fits.
export function legFor(aps: Ap[], lat: number, lon: number, trk: number | null) {
  let best: { o: Ap; d: Ap; left: number; len: number } | null = null, cost = Infinity
  for (let i = 0; i + 1 < aps.length; i++) {
    const o = aps[i], d = aps[i + 1], len = nm(o.lat, o.lon, d.lat, d.lon), left = nm(lat, lon, d.lat, d.lon), extra = nm(o.lat, o.lon, lat, lon) + left - len
    if (len < 60 || extra > Math.max(40, len * 0.1)) continue
    if (left > 60 && trk != null) { const t = Math.abs(((trk - bearing(lat, lon, d.lat, d.lon)) % 360 + 540) % 360 - 180); if (t > 45) continue }
    if (extra < cost) { cost = extra; best = { o, d, left, len } }
  }
  return best
}
const AIRLINES: Record<string, string> = { AAL: "American", UAL: "United", DAL: "Delta", SWA: "Southwest", JBU: "JetBlue", ASA: "Alaska", FFT: "Frontier", NKS: "Spirit", AAY: "Allegiant", HAL: "Hawaiian", ACA: "Air Canada", WJA: "WestJet", BAW: "British Airways", VIR: "Virgin Atlantic", DLH: "Lufthansa", AFR: "Air France", KLM: "KLM", RYR: "Ryanair", UAE: "Emirates", QTR: "Qatar", THY: "Turkish", AMX: "Aeromexico" }
const code = (a: Ap) => a.iata || a.icao, city = (a: Ap) => (a.location || a.name || code(a)).split(",")[0].slice(0, 40)
const HUBS = [[39.5, -98.4], [40.2, -75.4], [34, -84.5], [36.5, -118], [51, 0]]
const out = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } })
const live = async (q: string) => { const r = await traffic(new Request("https://flight-timer.internal/api/traffic?" + q)); if (!r.ok) throw new Error("live " + r.status); return (await r.json()) as { now: number; ac: Row[] } }

export default async (req: Request) => {
  const q = new URL(req.url).searchParams, hex = (q.get("hex") || "").toLowerCase()
  try {
    if (hex) {
      const [la, lo] = (q.get("to") || "").split(",").map(Number)
      if (!/^[0-9a-f]{6}$/.test(hex) || !(Math.abs(la) <= 90 && Math.abs(lo) <= 180)) return out({ error: "Give hex and to=lat,lon." }, 400)
      const j = await live("hex=" + hex), p = j.ac[0]
      if (!p) return out({ now: j.now, seen: false })
      const left = nm(p[2], p[3], la, lo)
      return out({ now: j.now, seen: true, landed: p[4] === -1 && left < 8, ground: p[4] === -1, left: Math.round(left), min: p[4] === -1 ? 0 : Math.round(minutesLeft(p[4] || 0, p[5] || 0, p[7] || 0, left) * 10) / 10 })
    }
    const min = Number(q.get("min"))
    if (!(min >= 15 && min <= 600)) return out({ error: "min is 15 to 600." }, 400)
    const cf = (req as any).cf || {}, not = (q.get("not") || "").toLowerCase()
    const near = cf.latitude != null && cf.longitude != null ? [[Number(cf.latitude), Number(cf.longitude)]] : []
    const flights: any[] = []; let now = Date.now()
    // 2 regions at most: each costs 1 live request and 20 route lookups, and Workers' free plan allows 50 a request
    for (const [la, lo] of [...near, ...[...HUBS].sort(() => Math.random() - 0.5)].slice(0, 2)) {
      let j; try { j = await live(`lat=${la.toFixed(1)}&lon=${lo.toFixed(1)}`) } catch { continue }
      now = j.now
      const can = j.ac.filter(p => /^[A-Z]{3}\d[A-Z0-9]*$/.test(p[1]) && p[0] !== not && /^[0-9a-f]{6}$/.test(p[0]) && (p[4] || 0) > 8000 && (p[5] || 0) > 200 && (min > 45 || (p[7] || 0) < 300))
        // short sessions want planes on their way down, long ones want cruise; the big airlines have the best route data
        .map(p => ({ p, k: Math.random() + (AIRLINES[p[1].slice(0, 3)] ? 1 : 0) + (min <= 45 ? ((p[7] || 0) < -500 ? 0.7 : 0) : (p[4] || 0) > 28000 && Math.abs(p[7] || 0) < 300 ? 0.7 : 0 + (min > 150 && p[11] === "A5" ? 1.5 : 0)) }))
        .sort((a, b) => b.k - a.k).slice(0, 18).map(x => x.p)
      if (!can.length) continue
      const rs = await routeset(new Request("https://flight-timer.internal/api/routeset", { method: "POST", body: JSON.stringify({ planes: can.map(p => ({ callsign: p[1] })) }) }))
      const routes = new Map(((await rs.json()) as any[]).map(r => [r.callsign, r]))
      for (const p of can) {
        const r = routes.get(p[1]), leg = r && legFor(r._airports, p[2], p[3], p[6])
        if (!leg) continue
        const m = minutesLeft(p[4] || 0, p[5] || 0, p[7] || 0, leg.left), al = AIRLINES[p[1].slice(0, 3)]
        flights.push({ hex: p[0], fn: al ? al + " " + r.number : p[1], from: code(leg.o), to: code(leg.d), city: city(leg.d), at: [leg.d.lat, leg.d.lon].map(x => Math.round(x * 1e3) / 1e3), len: Math.round(leg.len), left: Math.round(leg.left), min: Math.round(m * 10) / 10 })
      }
      if (flights.some(f => Math.abs(f.min - min) <= Math.max(5, min * 0.15))) break
    }
    flights.sort((a, b) => Math.abs(a.min - min) - Math.abs(b.min - min))
    return out({ now, flights: flights.filter(f => Math.abs(f.min - min) <= Math.max(10, min * 0.4)).slice(0, 3) })
  } catch (e) { return out({ error: "Live data unavailable." }, 502) }
}

export const config: Config = { path: "/api/pick", method: "GET" }
