import type { Config } from "@netlify/functions"

// Live aircraft positions for the map, relayed from free community ADS-B feeds.
// Browsers cannot call these feeds directly (no CORS headers).
//   /api/traffic?lat=40.7&lon=-74.2   every aircraft within 250 nm
//   /api/traffic?hex=a1d18f           one airframe, anywhere
//   /api/traffic?cs=UAL916            one callsign, anywhere
// Reply: { now, src, ac: [[hex, callsign, lat, lon, alt, gs, track, rate, type, reg, seenPos, category, desc, operator, squawk], ...] }
// alt is feet, or -1 when the aircraft reports it is on the ground.

type Raw = Record<string, unknown>
const SOURCES = [
  { name: "adsb.fi", point: (la: string, lo: string) => `https://opendata.adsb.fi/api/v2/lat/${la}/lon/${lo}/dist/250`, hex: (h: string) => `https://opendata.adsb.fi/api/v2/hex/${h}`, cs: (c: string) => `https://opendata.adsb.fi/api/v2/callsign/${c}`, list: (d: Raw) => (d.aircraft || d.ac) as Raw[] | undefined },
  { name: "adsb.lol", point: (la: string, lo: string) => `https://api.adsb.lol/v2/point/${la}/${lo}/250`, hex: (h: string) => `https://api.adsb.lol/v2/hex/${h}`, cs: (c: string) => `https://api.adsb.lol/v2/callsign/${c}`, list: (d: Raw) => d.ac as Raw[] | undefined },
  { name: "airplanes.live", point: (la: string, lo: string) => `https://api.airplanes.live/v2/point/${la}/${lo}/250`, hex: (h: string) => `https://api.airplanes.live/v2/hex/${h}`, cs: (c: string) => `https://api.airplanes.live/v2/callsign/${c}`, list: (d: Raw) => d.ac as Raw[] | undefined },
]

// source name -> when it last answered (per instance; resets when the instance restarts)
const lastOk = new Map<string, number>()

const reply = (body: unknown, status: number, cache: number) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": cache ? `public, max-age=${Math.min(cache, 5)}` : "no-store",
      "netlify-cdn-cache-control": cache ? `public, durable, s-maxage=${cache}, stale-while-revalidate=${cache}` : "no-store",
    },
  })

const num = (v: unknown, d = 1) => (typeof v === "number" && isFinite(v) ? Math.round(v * d) / d : null)
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "")

function pack(a: Raw) {
  const alt = a.alt_baro === "ground" ? -1 : num(a.alt_baro)
  return [
    str(a.hex), str(a.flight), num(a.lat, 1e4), num(a.lon, 1e4), alt, num(a.gs), num(a.track),
    num(a.baro_rate ?? a.geom_rate), str(a.t), str(a.r), num(a.seen_pos, 10), str(a.category),
    str(a.desc), str(a.ownOp), str(a.squawk),
  ]
}

export default async (req: Request) => {
  const q = new URL(req.url).searchParams
  const hex = (q.get("hex") || "").toLowerCase()
  const cs = (q.get("cs") || "").toUpperCase()
  const lat = Number(q.get("lat")), lon = Number(q.get("lon"))
  let pick: (s: typeof SOURCES[number]) => string, cache: number
  if (/^~?[0-9a-f]{6}$/.test(hex)) { pick = s => s.hex(hex); cache = 4 }
  else if (/^[A-Z0-9]{2,8}$/.test(cs)) { pick = s => s.cs(cs); cache = 4 }
  else if (q.has("lat") && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
    const la = lat.toFixed(1), lo = lon.toFixed(1)
    pick = s => s.point(la, lo); cache = 8
  } else return reply({ error: "Give lat and lon, hex, or cs." }, 400, 0)

  const deadline = Date.now() + 8500 // stay inside the 10 s function limit, leaving the fallback a fair share
  // The source that answered most recently goes first: from Cloudflare, adsb.fi times out and
  // airplanes.live answers 403, and trying them first would cost seconds on every request.
  const order = [...SOURCES].sort((a, b) => (lastOk.get(b.name) || 0) - (lastOk.get(a.name) || 0))
  const errs: string[] = []
  // one retry of a source that has worked before: a single blip shouldn't blank the map
  const tries = lastOk.has(order[0].name) ? [...order, order[0]] : order
  for (const s of tries) {
    if (deadline - Date.now() < 800) break
    try {
      const r = await fetch(pick(s), { headers: { accept: "application/json", "user-agent": "flight-timer/2.0" }, signal: AbortSignal.timeout(Math.max(1000, Math.min(4500, deadline - Date.now()))) })
      if (!r.ok) { errs.push(`${s.name} ${r.status}`); continue }
      const d = (await r.json()) as Raw
      const list = (s.list(d) || []).filter(a => typeof a.lat === "number" && typeof a.lon === "number")
      const n = num(d.now) || Date.now()
      lastOk.set(s.name, Date.now())
      // adsb.fi reports seconds, adsb.lol milliseconds
      return reply({ now: n < 1e11 ? Math.round(n * 1000) : n, src: s.name, ac: list.map(pack) }, 200, cache)
    } catch (e) {
      errs.push(`${s.name} ${(e as Error).name}`)
    }
  }
  return reply({ error: `Live data unavailable (${errs.join(", ") || "no source answered"}).` }, 502, 0)
}

export const config: Config = { path: "/api/traffic", method: "GET" }
