// Flight Timer on Cloudflare Workers.
// Static files in /site are served by Workers Static Assets (free, not counted as Worker requests);
// only /api/* runs this code. The handlers are the same ones the Netlify functions use: they take a
// standard Request and return a Response. Responses that say they may be shared are kept in
// Cloudflare's edge cache for as long as their netlify-cdn-cache-control header allows, so repeat
// requests from the same region don't reach the free feeds again.
import traffic from "../netlify/functions/traffic.mts"
import world from "../netlify/functions/world.mts"
import GRID from "../site/grid.json"
import routeset from "../netlify/functions/routeset.mts"
import conditions from "../netlify/functions/conditions.mts"
import live from "../netlify/functions/live.mts"
import ics from "../netlify/functions/ics.mts"
import pick from "../netlify/functions/pick.mts"
import { cacheKey, methodNotAllowed } from "./cachekey.ts"
import { handlePush, runCron, adsbdbRoute } from "./push.ts"
import type { PushEnv, Budget } from "./push.ts"

interface Env extends PushEnv {
  ASSETS: { fetch: (req: Request) => Promise<Response> }
  SPOTIFY_CLIENT_ID?: string
}
type Ctx = { waitUntil: (p: Promise<unknown>) => void }

// Smaller world slices: Workers' free plan allows about 10 ms of CPU per request.
const WORLD_SLICES = 36
// the browser asks for up to 3 grid cells per /api/world request (see netlify/functions/world.mts)
const GRID_CELLS = (GRID as unknown[]).length

const json = (body: unknown, cache = "no-store", status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": cache } })

// Seconds a response may sit in the shared cache, read from the header the handlers already set for Netlify's CDN.
function edgeTtl(res: Response): number {
  const h = res.headers.get("netlify-cdn-cache-control") || ""
  const m = /s-maxage=(\d+)/.exec(h)
  return res.ok && m ? Number(m[1]) : 0
}

// Small per-isolate memory cache. caches.default does nothing on *.workers.dev addresses, so this is what
// dedupes repeat requests there; on a custom domain the edge cache below shares responses across visitors too.
const mem = new Map<string, { exp: number; body: ArrayBuffer; status: number; headers: [string, string][] }>()
const MEM_MAX = 500

async function cached(req: Request, ctx: Ctx, run: () => Promise<Response>): Promise<Response> {
  if (req.method !== "GET") return run()
  const url = cacheKey(req.url) // canonical: only the parameters the handler reads, folded the way it folds them
  if (!url) return run()
  const m = mem.get(url)
  if (m && m.exp > Date.now()) return new Response(m.body, { status: m.status, headers: m.headers })
  const cache = (globalThis as any).caches?.default as Cache | undefined
  const key = new Request(url, { method: "GET" })
  if (cache) {
    const hit = await cache.match(key)
    if (hit) {
      // the stored copy carries the edge TTL; give browsers the handler's own header back
      const out = new Response(hit.body, hit)
      const client = hit.headers.get("x-client-cache-control")
      if (client) out.headers.set("cache-control", client)
      out.headers.delete("x-client-cache-control")
      return out
    }
  }
  const res = await run()
  const ttl = edgeTtl(res)
  if (ttl > 0) {
    const body = await res.clone().arrayBuffer()
    const headers = [...res.headers].filter(([k]) => k !== "netlify-cdn-cache-control") as [string, string][]
    if (mem.size >= MEM_MAX) { for (const [k, v] of mem) if (v.exp <= Date.now()) mem.delete(k) }
    while (mem.size >= MEM_MAX) mem.delete(mem.keys().next().value as string) // evict the oldest
    mem.set(url, { exp: Date.now() + ttl * 1000, body, status: res.status, headers })
    if (cache) {
      const copy = new Response(body, { status: res.status, headers })
      copy.headers.set("x-client-cache-control", res.headers.get("cache-control") || "no-store")
      copy.headers.set("cache-control", `public, max-age=${ttl}`) // what the edge cache obeys
      ctx.waitUntil(cache.put(key, copy).catch(() => {}))
    }
  }
  return res
}

export default {
  async fetch(req: Request, env: Env, ctx: Ctx): Promise<Response> {
    const url = new URL(req.url)
    try {
    // read-only endpoints answer other methods with 405 + Allow (OPTIONS is left as it was)
    const bad = methodNotAllowed(req.method, url.pathname)
    if (bad) return bad
    switch (url.pathname) {
      case "/api/traffic":
        return cached(req, ctx, () => traffic(req))
      case "/api/world":
        return cached(req, ctx, () => world(req))
      case "/api/conditions":
        // destination airport status (FAA NAS) and METAR; cached 5 min at the edge, see netlify/functions/conditions.mts
        return cached(req, ctx, () => conditions(req))
      case "/api/live":
        // which live airport cameras still exist (YouTube oEmbed, no key); cached 10 minutes like the handler says
        return cached(req, ctx, () => live(req))
      case "/api/ics":
        // calendar relay for the Ramp board: allow-listed https hosts only; the address is a secret, so never cached or logged
        return ics(req)
      case "/api/pick":
        // one flight for the Claude widget; it reads req.cf for a rough place, so it is never cached
        return pick(req)
      case "/api/routeset":
        return req.method === "POST" ? routeset(req) : json({ error: "POST only" }, "no-store", 405)
      case "/api/config":
        return json({ spotifyClientId: env.SPOTIFY_CLIENT_ID || "", worldSlices: WORLD_SLICES, gridCells: GRID_CELLS }, "public, max-age=300")
      case "/api/geo": {
        // Cloudflare's approximate visitor location (no permission prompt), like Netlify's context.geo
        const cf = (req as any).cf || {}
        const n = (v: unknown) => (v == null || v === "" ? null : Number(v))
        return json({ lat: n(cf.latitude), lon: n(cf.longitude), city: cf.city ?? null, country: cf.country ?? null })
      }
    }
    // Web Push for planned flights (cloudflare/push.ts); answers 501 until the PUSH KV namespace and VAPID keys are set
    if (url.pathname.startsWith("/api/push/")) return handlePush(req, env)
    if (url.pathname.startsWith("/api/")) return json({ error: "Not found" }, "no-store", 404)
    return env.ASSETS.fetch(req)
    } catch (e) {
      console.error("worker", url.pathname, e)
      return json({ error: "server" }, "no-store", 502)
    }
  },
  // Cron Trigger (wrangler.toml [triggers]): checks planned flights for devices with push alerts on
  async scheduled(_ev: unknown, env: Env, ctx: Ctx): Promise<void> {
    ctx.waitUntil(runCron(env, pushIO).then(() => {}, e => console.error("push cron", e)))
  },
}

// Live data for the cron: the same /api/traffic handler the page uses, and adsbdb for the route.
// `budget` is the cron's shared subrequest counter (see runCron); lookups stop when it is used up.
const pushIO = {
  async lookup(cs: string, budget?: Budget) {
    if (budget && !budget.take(4)) return null // traffic() may try up to four feeds
    const r = await traffic(new Request("https://flight-timer.internal/api/traffic?cs=" + encodeURIComponent(cs)))
    return r.ok ? ((await r.json()) as { now?: number; ac?: unknown[][] }) : null // a failed feed keeps the previous state
  },
  route: (cs: string, budget?: Budget) => { if (budget && !budget.take()) throw new Error("subrequest budget"); return adsbdbRoute(cs) },
}
