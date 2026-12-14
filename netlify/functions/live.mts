import type { Config } from "@netlify/functions"
import DATA from "../../site/airport_live.json" with { type: "json" }

// Which live airport cameras can be shown right now, for the "Watch arrival live" panel.
//   GET /api/live?iata=LAX  ->  { iata, at, items: [{ v, st, title? }] }
// st for each YouTube video in site/airport_live.json:
//   "up"       YouTube's public oEmbed endpoint answers: the video exists, is public and may be embedded
//   "gone"     oEmbed says it doesn't exist (404) or isn't public / can't be embedded (401, 403)
//   "unknown"  no answer (timeout, 5xx, rate limit)
// oEmbed can't tell whether a stream is live this minute. Checking that would mean reading YouTube's watch or embed
// pages, which YouTube's Developer Policies forbid (III.E.6 scraping, III.D.7 undocumented APIs), so the app labels
// streams that aren't 24/7 "May be offline" instead. No API key is used. Answers are cached for 10 minutes.

type Item = { k: string; v?: string; s?: string }
const TABLE = DATA as unknown as Record<string, Item[]>
const TTL = 600 // seconds
const mem = new Map<string, { exp: number; st: string; title?: string }>()

export async function oembed(v: string, fetchImpl: typeof fetch = fetch): Promise<{ st: string; title?: string }> {
  const hit = mem.get(v)
  if (hit && hit.exp > Date.now()) return { st: hit.st, title: hit.title }
  let st = "unknown", title: string | undefined
  try {
    const u = "https://www.youtube.com/oembed?format=json&url=" + encodeURIComponent("https://www.youtube.com/watch?v=" + v)
    const r = await fetchImpl(u, { headers: { accept: "application/json", "user-agent": "FlightTimer/1.0 (live airport camera check)" }, signal: AbortSignal.timeout(4000) })
    if (r.ok) {
      const j = (await r.json().catch(() => null)) as { title?: unknown; html?: unknown } | null
      if (j && typeof j.html === "string") { st = "up"; if (typeof j.title === "string") title = j.title.slice(0, 140) }
    } else if (r.status === 404 || r.status === 401 || r.status === 403) st = "gone"
  } catch (e) { /* stays unknown */ }
  // an unknown answer is retried sooner, so a blip doesn't hide a camera for 10 minutes
  mem.set(v, { exp: Date.now() + (st === "unknown" ? 60 : TTL) * 1000, st, title })
  if (mem.size > 500) for (const [k, x] of mem) if (x.exp <= Date.now() || mem.size > 500) mem.delete(k)
  return { st, title }
}

const reply = (body: unknown, status: number, ttl: number) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": ttl ? `public, max-age=${ttl}` : "no-store",
      "netlify-cdn-cache-control": ttl ? `public, durable, s-maxage=${ttl}` : "no-store",
    },
  })

export async function handle(req: Request, table: Record<string, Item[]> = TABLE, fetchImpl: typeof fetch = fetch) {
  const iata = (new URL(req.url).searchParams.get("iata") || "").toUpperCase()
  if (!/^[A-Z]{3}$/.test(iata)) return reply({ error: "Give iata, e.g. ?iata=LAX" }, 400, 0)
  const list = Object.prototype.hasOwnProperty.call(table, iata) ? table[iata] || [] : []
  // only the videos the app lists for this airport: this is not an open oEmbed relay
  const vids = [...new Set(list.filter(x => x && x.k === "yt" && typeof x.v === "string" && /^[\w-]{11}$/.test(x.v)).map(x => x.v as string))].slice(0, 6)
  const items = await Promise.all(vids.map(async v => ({ v, ...(await oembed(v, fetchImpl)) })))
  // a short cache when any check failed, so the next request tries again
  return reply({ iata, at: Date.now(), items }, 200, items.some(x => x.st === "unknown") ? 60 : TTL)
}

export default (req: Request) => handle(req)

export const config: Config = { path: "/api/live", method: "GET" }
