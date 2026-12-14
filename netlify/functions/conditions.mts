import type { Config } from "@netlify/functions"
import { parseNas, nasFor, nasId, parseMetar } from "../lib/conditions.mjs"
import { ICAO } from "../lib/icao.mjs"

// Destination airport conditions for the end of a tracked flight.
//   /api/conditions?icao=KJFK            (faa=ANC for Alaska, Hawaii and territories, whose FAA id isn't the ICAO code minus K)
// Reply: { icao, at, nas: {lid, updated, items, arrDelay} | null, metar: {...} | null, err: [] }
// nas is null outside the US. Sources:
//   FAA NAS Status  https://nasstatus.faa.gov/api/airport-status-information  (one XML document for every US airport)
//   aviationweather.gov Data API  /api/site/metar?ids=KJFK&format=json  (asks for a custom User-Agent, <= 100 requests/min)
// Both are cached in memory per instance (NAS 5 min, METAR 10 min) and the reply is cached at the edge for 5 min,
// so a busy airport costs at most one NAS fetch per 5 min and one METAR fetch per 10 min per instance.

const NAS_URL = "https://nasstatus.faa.gov/api/airport-status-information"
const METAR_URL = (icao: string) => `https://aviationweather.gov/api/site/metar?ids=${icao}&format=json`
const UA = "flight-timer/2.0 (destination conditions; low volume, cached)"
const NAS_TTL = 5 * 60e3, METAR_TTL = 10 * 60e3, STALE = 30 * 60e3, FAIL_TTL = 60e3
// aviationweather.gov allows 100 requests a minute in all; keep this instance well under that
const METAR_PER_MIN = 30

type Nas = ReturnType<typeof parseNas>
let nas: { t: number; doc: Nas | null; fail: number; busy: Promise<void> | null } = { t: 0, doc: null, fail: 0, busy: null }
const metars = new Map<string, { t: number; m: ReturnType<typeof parseMetar>; fail: number }>()
let metarWin = { t: 0, n: 0 }

async function get(url: string, accept: string): Promise<Response> {
  return fetch(url, { headers: { accept, "user-agent": UA }, signal: AbortSignal.timeout(6000) })
}

async function loadNas(now: number, err: string[]): Promise<Nas | null> {
  if (nas.doc && now - nas.t < NAS_TTL) return nas.doc
  if (now - nas.fail < FAIL_TTL) { err.push("nas backoff"); return nas.doc && now - nas.t < STALE ? nas.doc : null }
  if (!nas.busy) nas.busy = (async () => {
    try {
      const r = await get(NAS_URL, "application/xml,text/xml")
      if (!r.ok) throw new Error("FAA " + r.status)
      nas.doc = parseNas(await r.text()); nas.t = Date.now(); nas.fail = 0
    } catch (e) { nas.fail = Date.now(); err.push("nas " + ((e as Error).message || (e as Error).name)) }
    finally { nas.busy = null }
  })()
  await nas.busy
  return nas.doc && Date.now() - nas.t < STALE ? nas.doc : null
}

async function loadMetar(icao: string, now: number, err: string[]) {
  const c = metars.get(icao)
  if (c && c.t && now - c.t < METAR_TTL) return c.m // also remembers "no recent report"
  if (c && now - c.fail < FAIL_TTL) { err.push("metar backoff"); return c.m && now - c.t < STALE ? c.m : null }
  if (now - metarWin.t > 60e3) metarWin = { t: now, n: 0 }
  if (++metarWin.n > METAR_PER_MIN) { err.push("metar busy"); return c && c.m && now - c.t < STALE ? c.m : null }
  try {
    const r = await get(METAR_URL(icao), "application/json")
    // 204: no recent report for this station
    const m = r.status === 204 ? null : r.ok ? parseMetar(await r.json()) : (() => { throw new Error("AWC " + r.status) })()
    if (metars.size > 300) for (const [k, v] of metars) if (now - v.t > STALE) metars.delete(k)
    metars.set(icao, { t: now, m, fail: 0 })
    return m
  } catch (e) {
    metars.set(icao, { t: c ? c.t : 0, m: c ? c.m : null, fail: now })
    err.push("metar " + ((e as Error).message || (e as Error).name))
    return c && c.m && now - c.t < STALE ? c.m : null
  }
}

const reply = (body: unknown, status: number, cache: number) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": cache ? `public, max-age=${Math.min(cache, 60)}` : "no-store",
      "netlify-cdn-cache-control": cache ? `public, durable, s-maxage=${cache}` : "no-store",
    },
  })

export default async (req: Request) => {
  const q = new URL(req.url).searchParams
  const icao = (q.get("icao") || "").toUpperCase(), faa = (q.get("faa") || "").toUpperCase()
  if (!/^[A-Z][A-Z0-9]{3}$/.test(icao) || !ICAO.has(icao)) return reply({ error: "Give icao, e.g. icao=KJFK." }, 400, 0)
  const now = Date.now(), err: string[] = [], lid = nasId(icao, faa)
  const [doc, metar] = await Promise.all([lid ? loadNas(now, err) : Promise.resolve(null), loadMetar(icao, now, err)])
  const body = { icao, at: now, nas: lid && doc ? nasFor(doc, lid, now) : null, metar, err }
  // a reply missing a part it should have had is kept only briefly, so the next visitor tries again
  return reply(body, 200, !err.length && (!lid || doc) ? 300 : 60)
}

export const config: Config = { path: "/api/conditions", method: "GET" }
