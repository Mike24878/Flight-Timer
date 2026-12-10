import type { Config } from "@netlify/functions"

import GRID from "../../site/grid.json"

// Air traffic for the coverage grid. The free feeds only answer 250 nm circles, so the world is covered by
// a hexagonal grid of circle centres (site/grid.json, ~400 nm apart: no gaps) over every area with traffic.
//   /api/world?c=12,13,14   up to 3 grid cells by index (the browser decides which cells are due)
//   /api/world?s=0&of=36    legacy: slice s of the grid split into `of` interleaved groups
// Reply: { now, n, cells, ac: [[hex, callsign, lat, lon, alt, gs, track, rate, type, reg, seenPos, category], ...] }
const C = GRID as [number, number][]

const num = (v: unknown, d = 1) => (typeof v === "number" && isFinite(v) ? Math.round(v * d) / d : null)
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "")

const SLICES = 12 // legacy default for ?s=

// Two free community feeds with the same data format (airplanes.live refuses Netlify's addresses, so the browser
// asks it directly). Each limits bursts, so regions alternate between them, a refused region tries the other,
// and regions refused by both get one more try after a short pause.
const FEEDS = [
  { name: "adsb.fi", url: (la: number, lo: number) => `https://opendata.adsb.fi/api/v2/lat/${la}/lon/${lo}/dist/250` },
  { name: "adsb.lol", url: (la: number, lo: number) => `https://api.adsb.lol/v2/point/${la}/${lo}/250` },
]
const used: Record<string, number> = {}
// feed name -> when it last answered (per instance). From Cloudflare adsb.fi never answers, so the feed that
// worked most recently goes first; with no history the regions alternate between feeds to spread the load.
const lastOk = new Map<string, number>()
async function tile([la, lo]: [number, number], k: number, deadline: number): Promise<{ now: number; ac: Record<string, unknown>[] }> {
  let last = "no feed"
  const order = lastOk.size ? [...FEEDS].sort((a, b) => (lastOk.get(b.name) || 0) - (lastOk.get(a.name) || 0)) : [FEEDS[k % 2], FEEDS[(k + 1) % 2]]
  for (const f of order) {
    if (Date.now() > deadline - 1200) break
    try {
      const r = await fetch(f.url(la, lo), { headers: { accept: "application/json", "user-agent": "flight-timer/3.0" }, signal: AbortSignal.timeout(3500) })
      if (!r.ok) { last = `${f.name} ${r.status}`; continue }
      const d = (await r.json()) as { now?: number; aircraft?: Record<string, unknown>[]; ac?: Record<string, unknown>[] }
      const list = d.aircraft || d.ac
      if (!Array.isArray(list)) { last = `${f.name} empty`; continue }
      used[f.name] = (used[f.name] || 0) + 1
      lastOk.set(f.name, Date.now())
      const n = d.now || Date.now()
      return { now: n < 1e11 ? Math.round(n * 1000) : n, ac: list } // some feeds report seconds
    } catch (e) { last = `${f.name} ${(e as Error).name === "TimeoutError" ? "timeout" : "error"}` }
  }
  throw new Error(last)
}

export default async (req: Request) => {
  const deadline = Date.now() + 8000 // Netlify cuts synchronous functions off at 10 s
  const q = new URL(req.url).searchParams
  let mine: (readonly [[number, number], number])[]
  if (q.has("c")) {
    const ids = [...new Set((q.get("c") || "").split(",").map(Number))]
    if (!ids.length || ids.length > 3 || !ids.every(i => Number.isInteger(i) && i >= 0 && i < C.length))
      return new Response(JSON.stringify({ error: `Give c= up to 3 cell numbers 0..${C.length - 1}.`, cells: C.length }), { status: 400, headers: { "content-type": "application/json" } })
    mine = ids.map(i => [C[i], i] as const)
  } else {
    const s = Number(q.get("s")), of = Number(q.get("of"))
    const SL = Number.isInteger(of) && of >= SLICES && of <= 400 ? of : SLICES
    if (!(Number.isInteger(s) && s >= 0 && s < SL)) return new Response(JSON.stringify({ error: `Give s=0..${SL - 1}.`, slices: SL }), { status: 400, headers: { "content-type": "application/json" } })
    mine = C.map((c, k) => [c, k] as const).filter(([, k]) => k % SL === s)
  }
  for (const k of Object.keys(used)) delete used[k]
  const seen = new Map<string, unknown[]>()
  let now = 0, ok = 0, i = 0; const fails: string[] = [], retry: [[number, number], number][] = []
  const add = (list: Record<string, unknown>[]) => {
    for (const a of list) {
      if (typeof a.lat !== "number" || typeof a.lon !== "number") continue
      const hex = str(a.hex), seenPos = num(a.seen_pos, 10) ?? 0, old = seen.get(hex)
      if (old && (old[10] as number) <= seenPos) continue
      seen.set(hex, [hex, str(a.flight), num(a.lat, 1e3), num(a.lon, 1e3), a.alt_baro === "ground" ? -1 : num(a.alt_baro, 0.01),
        num(a.gs), num(a.track), num(a.baro_rate ?? a.geom_rate, 0.01), str(a.t), str(a.r), seenPos, str(a.category)])
    }
  }
  const work = async () => {
    while (i < mine.length && Date.now() < deadline - 1500) {
      const [c, n] = mine[i++]
      try { const t = await tile(c, n, deadline); ok++; now = Math.max(now, t.now); add(t.ac) }
      catch (e) { fails.push(String((e as Error).message)); retry.push([c, n]) }
    }
  }
  await Promise.all(Array.from({ length: 2 }, work))
  // second chance for refused regions, one at a time, once the feeds' short rate windows have passed
  for (const [c, n] of retry) {
    if (Date.now() > deadline - 2500) break
    await new Promise(r => setTimeout(r, 700))
    try { const t = await tile(c, n + 1, deadline); ok++; now = Math.max(now, t.now); add(t.ac) } catch {}
  }
  const complete = ok === mine.length
  console.log(JSON.stringify({ cells: mine.map(([, k]) => k).join(","), regions: ok, of: mine.length, aircraft: seen.size, fails: fails.slice(0, 4), feeds: used, ms: 8000 - (deadline - Date.now()) }))
  if (!ok) return new Response(JSON.stringify({ error: "Live data unavailable." }), { status: 502, headers: { "content-type": "application/json", "cache-control": "no-store" } })
  return new Response(JSON.stringify({ now: now || Date.now(), n: seen.size, cells: mine.map(([, k]) => k), regions: ok, failed: fails.length, ac: [...seen.values()] }), {
    headers: {
      "content-type": "application/json",
      // a partial sweep is kept only briefly so the missing regions get another try soon
      "cache-control": `public, max-age=${complete ? 30 : 8}`,
      "netlify-cdn-cache-control": complete ? "public, durable, s-maxage=60, stale-while-revalidate=120" : "public, durable, s-maxage=10",
    },
  })
}

export const config: Config = { path: "/api/world", method: "GET" }
