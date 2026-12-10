import type { Config } from "@netlify/functions"

// Whole-world air traffic for zoomed-out map views.
// The free feed only answers 250 nm circles and limits bursts, so the busiest regions
// are split into SLICES interleaved groups: /api/world?s=0 .. s=11. Each slice spreads
// across the globe and is cached by the CDN for 60 s, shared by every visitor.
// Reply: { now, n, regions, ac: [[hex, callsign, lat, lon, alt, gs, track, rate, type, reg, seenPos, category], ...] }

const C: [number, number][] = [
  // North America
  [47.5, -122.3], [37.6, -122.0], [34.0, -118.0], [33.4, -112.0], [39.8, -104.7], [32.9, -97.0], [29.8, -95.3],
  [44.9, -93.2], [41.9, -87.9], [39.0, -84.5], [33.6, -84.4], [35.2, -80.9], [27.9, -81.8], [25.8, -80.3],
  [38.9, -77.0], [40.7, -74.0], [42.4, -71.0], [45.5, -73.7], [43.7, -79.6], [49.2, -123.2], [51.1, -114.0],
  [36.1, -115.2], [40.8, -111.9], [30.0, -90.1], [19.4, -99.1], [21.0, -87.0], [18.4, -66.0],
  // North Atlantic tracks
  [53.0, -50.0], [55.0, -35.0], [55.0, -20.0],
  // Europe
  [51.5, -0.5], [53.4, -6.3], [48.9, 2.4], [52.3, 4.8], [50.0, 8.6], [48.3, 11.8], [47.4, 8.5], [45.5, 9.2],
  [41.8, 12.3], [40.4, -3.6], [38.8, -9.1], [41.3, 2.1], [52.5, 13.4], [55.6, 12.6], [59.6, 17.9], [60.3, 25.0],
  [52.2, 21.0], [48.1, 16.6], [44.5, 26.1], [37.9, 23.9], [41.3, 28.8], [55.8, 37.4], [43.0, 5.0],
  // Middle East, Africa, South and East Asia, Oceania
  [25.3, 55.4], [25.3, 51.6], [24.5, 46.7], [32.0, 35.0], [30.1, 31.4], [35.7, 51.4], [33.3, 44.4], [-26.1, 28.2], [-33.9, 18.6],
  [6.6, 3.3], [9.0, 38.8], [-1.3, 36.9], [36.7, 3.2], [33.4, -7.6], [19.1, 72.9], [28.6, 77.1], [13.0, 77.6], [22.6, 88.4], [24.9, 67.2],
  [13.7, 100.7], [1.4, 104.0], [3.1, 101.6], [-6.1, 106.7], [21.2, 105.8], [10.8, 106.7], [22.3, 114.2], [31.2, 121.5], [40.1, 116.6],
  [30.6, 104.0], [34.4, 108.9], [37.5, 127.0], [35.6, 139.8], [34.4, 135.2], [43.1, 141.4], [25.1, 121.2], [14.5, 121.0],
  [43.3, 76.9], [41.3, 69.3], [55.0, 82.9], [-33.9, 151.2], [-37.7, 144.8], [-27.4, 153.1], [-31.9, 116.0], [-36.9, 174.8], [21.3, -157.9],
  // South America
  [-23.4, -46.5], [-22.8, -43.2], [-15.8, -47.9], [-8.1, -34.9], [-34.8, -58.5], [4.7, -74.1], [10.6, -66.9], [-12.0, -77.1], [-33.4, -70.8], [-0.1, -78.4],
]

const num = (v: unknown, d = 1) => (typeof v === "number" && isFinite(v) ? Math.round(v * d) / d : null)
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "")

const SLICES = 12
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

async function tile([la, lo]: [number, number], retry = true): Promise<{ now: number; ac: Record<string, unknown>[] }> {
  const r = await fetch(`https://opendata.adsb.fi/api/v2/lat/${la}/lon/${lo}/dist/250`, {
    headers: { accept: "application/json", "user-agent": "flight-timer/3.0" }, signal: AbortSignal.timeout(4000),
  })
  if (r.status === 429 && retry) { await sleep(900); return tile([la, lo], false) }
  if (!r.ok) throw new Error(String(r.status))
  const d = (await r.json()) as { now?: number; aircraft?: Record<string, unknown>[] }
  const n = d.now || Date.now()
  return { now: n < 1e11 ? Math.round(n * 1000) : n, ac: d.aircraft || [] } // adsb.fi reports seconds
}

export default async (req: Request) => {
  const deadline = Date.now() + 8000 // Netlify cuts synchronous functions off at 10 s
  const s = Number(new URL(req.url).searchParams.get("s"))
  if (!(Number.isInteger(s) && s >= 0 && s < SLICES)) return new Response(JSON.stringify({ error: `Give s=0..${SLICES - 1}.`, slices: SLICES }), { status: 400, headers: { "content-type": "application/json" } })
  const mine = C.filter((_, k) => k % SLICES === s)
  const seen = new Map<string, unknown[]>()
  let now = 0, ok = 0, i = 0; const fails: string[] = []
  const work = async () => {
    while (i < mine.length && Date.now() < deadline - 1500) {
      const c = mine[i++]
      try {
        const t = await tile(c); ok++; now = Math.max(now, t.now)
        for (const a of t.ac) {
          if (typeof a.lat !== "number" || typeof a.lon !== "number") continue
          const hex = str(a.hex), seenPos = num(a.seen_pos, 10) ?? 0, old = seen.get(hex)
          if (old && (old[10] as number) <= seenPos) continue
          seen.set(hex, [hex, str(a.flight), num(a.lat, 1e3), num(a.lon, 1e3), a.alt_baro === "ground" ? -1 : num(a.alt_baro, 0.01),
            num(a.gs), num(a.track), num(a.baro_rate ?? a.geom_rate, 0.01), str(a.t), str(a.r), seenPos, str(a.category)])
        }
      } catch (e) { fails.push(String((e as Error).message)) }
    }
  }
  await Promise.all(Array.from({ length: 3 }, work))
  const complete = ok === mine.length
  console.log(JSON.stringify({ world: s, regions: ok, of: mine.length, aircraft: seen.size, fails: fails.slice(0, 4), ms: 8000 - (deadline - Date.now()) }))
  if (!ok) return new Response(JSON.stringify({ error: "Live data unavailable." }), { status: 502, headers: { "content-type": "application/json", "cache-control": "no-store" } })
  return new Response(JSON.stringify({ now: now || Date.now(), n: seen.size, slice: s, slices: SLICES, regions: ok, failed: fails.length, ac: [...seen.values()] }), {
    headers: {
      "content-type": "application/json",
      // a partial sweep is kept only briefly so the missing regions get another try soon
      "cache-control": `public, max-age=${complete ? 30 : 8}`,
      "netlify-cdn-cache-control": complete ? "public, durable, s-maxage=60, stale-while-revalidate=120" : "public, durable, s-maxage=10",
    },
  })
}

export const config: Config = { path: "/api/world", method: "GET" }
