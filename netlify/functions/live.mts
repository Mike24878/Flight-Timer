import type { Config } from "@netlify/functions"

// Relays live ADS-B positions from adsb.lol (free, no key) to the page.
// The browser cannot call adsb.lol directly: it sends no CORS headers.
//   /api/live?cs=UAL975                      one callsign, anywhere
//   /api/live?hex=a4493f                     one airframe, anywhere
//   /api/live?lat=40.7&lon=-74.2&num=4959    United-family flights within 250 nm, optional flight-number filter
const UPSTREAM = "https://api.adsb.lol/v2/"
const FAMILY = /^(UAL|SKW|RPA|ASH|GJS|UCA|AWI)\d/
const KEEP = ["hex", "flight", "r", "t", "lat", "lon", "alt_baro", "gs", "track", "baro_rate", "seen_pos", "squawk"] as const

const json = (body: unknown, status = 200, cache = 15) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": cache ? `public, max-age=${cache}` : "no-store",
      "netlify-cdn-cache-control": cache ? `public, durable, s-maxage=${cache}` : "no-store",
    },
  })

export default async (req: Request) => {
  const q = new URL(req.url).searchParams
  const cs = (q.get("cs") || "").toUpperCase()
  const hex = (q.get("hex") || "").toLowerCase()
  const lat = Number(q.get("lat")), lon = Number(q.get("lon"))
  const num = q.get("num") || ""
  let path: string
  if (/^[A-Z]{3}\d{1,4}[A-Z]?$/.test(cs)) path = `callsign/${cs}`
  else if (/^~?[0-9a-f]{6}$/.test(hex)) path = `hex/${hex}`
  else if (q.has("lat") && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) path = `point/${lat.toFixed(1)}/${lon.toFixed(1)}/250`
  else return json({ error: "Give cs, hex, or lat and lon." }, 400, 0)
  if (num && !/^\d{1,4}$/.test(num)) return json({ error: "num must be a flight number." }, 400, 0)

  let r: Response
  try {
    r = await fetch(UPSTREAM + path, { headers: { accept: "application/json", "user-agent": "flight-timer/1.0" }, signal: AbortSignal.timeout(15000) })
  } catch {
    return json({ error: "Live data source did not answer." }, 504, 0)
  }
  if (r.status === 429) return json({ error: "Live data limit reached." }, 429, 60)
  if (!r.ok) return json({ error: `Live data source error ${r.status}.` }, 502, 0)
  let data: { now?: number; ac?: Record<string, unknown>[] }
  try { data = await r.json() } catch { return json({ error: "Live data source sent bad data." }, 502, 0) }

  let ac = (data.ac || []).filter(a => typeof a.lat === "number" && typeof a.lon === "number")
  if (path.startsWith("point/")) {
    ac = ac.filter(a => FAMILY.test(String(a.flight || "").trim()))
    if (num) ac = ac.filter(a => String(a.flight || "").trim().replace(/^[A-Z]+0*/, "") === String(+num))
  }
  const out = ac.map(a => Object.fromEntries(KEEP.filter(k => a[k] !== undefined).map(k => [k, a[k]])))
  return json({ now: data.now || Date.now(), source: "adsb.lol", ac: out })
}

export const config: Config = { path: "/api/live", method: "GET" }
