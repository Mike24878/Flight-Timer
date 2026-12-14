import type { Config } from "@netlify/functions"

// Second, free route database: adsb.lol's "standing data" route files (the old /api/0/routeset lookup now answers
// 201 with an empty body and its per-callsign endpoint redirects here). One small JSON file per callsign:
//   https://vrs-standing-data.adsb.lol/routes/<first 2 letters>/<CALLSIGN>.json
// Going through our own origin avoids browser cross-site limits and lets us log how often it helps.
// If the mirror fails, the same data is read from vradarserver/standing-data on GitHub (see vrsOne).
// Body: {planes:[{callsign, lat, lng}]}, at most 20 callsigns, 8 KB, 40 outgoing fetches. Reply: [{callsign, airline_code, number, _airports:[{iata, icao, name, location, lat, lon}]}]
type Ap = { iata: string; icao: string; name: string; location: string; lat: number; lon: number }

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "")
function airport(a: any): Ap | null {
  if (!a || typeof a !== "object") return null
  const lat = Number(a.lat ?? a.latitude), lon = Number(a.lon ?? a.lng ?? a.longitude)
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
  return { iata: str(a.iata ?? a.iata_code), icao: str(a.icao ?? a.icao_code), name: str(a.name), location: str(a.location ?? a.municipality ?? a.city), lat, lon }
}
let logged = false
// The same VRS standing data (CC0) straight from its GitHub repository, used when the adsb.lol mirror fails or is down.
// Files: routes/schema-01/<first letter>/<CODE>-all.csv (or <CODE>-<first digit>.csv for codes with over 10,000 routes)
// and airports/schema-01/<first char>/<first 2 chars>.csv. Each file is fetched once per instance and kept 6 hours.
const VRS = "https://raw.githubusercontent.com/vradarserver/standing-data/main"
const vrsFiles = new Map<string, { exp: number; p: Promise<Map<string, string[]> | null> }>()
let mirrorOff = 0
// CSV rows (quoted fields allowed); the first row is the header and is dropped
export function csvRows(t: string): string[][] {
  const out: string[][] = []
  for (const line of t.replace(/^\uFEFF/, "").split(/\r?\n/).slice(1)) {
    if (!line.trim()) continue
    const row: string[] = []; let f = "", q = false
    for (let i = 0; i < line.length; i++) {
      const c = line[i]
      if (q) { if (c === '"' && line[i + 1] === '"') { f += '"'; i++ } else if (c === '"') q = false; else f += c }
      else if (c === '"') q = true; else if (c === ",") { row.push(f); f = "" } else f += c
    }
    row.push(f); out.push(row)
  }
  return out
}
// VRS's normalised callsign: code + number without leading zeros ("AMX090" -> AMX, 90)
export function vrsKey(cs: string) {
  const m = /^([A-Z]{3})(\d[A-Z0-9]*)$/.exec(cs)
  if (!m) return null
  const n = m[2].replace(/^0+/, "")
  return { code: m[1], num: !n || /^[A-Z]+$/.test(n) ? "0" + n : n }
}
function vrsFile(path: string): Promise<Map<string, string[]> | null> {
  const c = vrsFiles.get(path)
  if (c && c.exp > Date.now()) return c.p
  const p = (async () => {
    const r = await fetch(`${VRS}/${path}`, { headers: { "user-agent": "flight-timer" }, signal: AbortSignal.timeout(6000) })
    if (r.status === 404) return null
    if (!r.ok) throw new Error("vrs " + r.status)
    return new Map(csvRows(await r.text()).map((row) => [row[0], row] as [string, string[]]))
  })()
  vrsFiles.set(path, { exp: Date.now() + 6 * 3600e3, p })
  p.catch(() => vrsFiles.delete(path))
  if (vrsFiles.size > 300) vrsFiles.delete(vrsFiles.keys().next().value as string)
  return p
}
export async function vrsOne(cs: string) {
  const k = vrsKey(cs)
  if (!k) return null
  const call = k.code + k.num
  let routes = await vrsFile(`routes/schema-01/${k.code[0]}/${k.code}-all.csv`)
  if (!routes) routes = await vrsFile(`routes/schema-01/${k.code[0]}/${k.code}-${k.num[0]}.csv`)
  const row = routes && routes.get(call)
  if (!row || !row[4]) return null
  const aps: Ap[] = []
  for (const code of row[4].split("-")) {
    const t = await vrsFile(`airports/schema-01/${code[0]}/${code.slice(0, 2)}.csv`)
    const a = t && t.get(code)// Code,Name,ICAO,IATA,Location,CountryISO2,Latitude,Longitude,AltitudeFeet
    const ap = a && a[6] && a[7] && airport({ icao: a[2] || a[0], iata: a[3], name: a[1], location: a[4], lat: a[6], lon: a[7] })
    if (!ap) return null
    aps.push(ap)
  }
  if (aps.length < 2) return null
  return { callsign: cs, airline_code: str(row[3] || k.code), number: str(row[2] || k.num), _airports: aps }
}
// Per request: at most BUDGET outgoing fetches in all, and the (multi-file) VRS CSV fallback for at most MAX_VRS callsigns.
const BUDGET = 40, MAX_VRS = 3
type Lim = { left: number; vrs: number }
async function vrsLimited(cs: string, lim: Lim) {
  if (lim.vrs <= 0 || lim.left < 4) return null // a CSV lookup is up to 2 route files and 2 airport files
  lim.vrs--; lim.left -= 4
  return vrsOne(cs)
}
async function one(cs: string, lim: Lim) {
  if (Date.now() < mirrorOff) return vrsLimited(cs, lim)
  if (lim.left < 1) return null
  lim.left--
  try { return await mirror(cs) } catch (e) { mirrorOff = Date.now() + 5 * 60e3; return vrsLimited(cs, lim) }
}
async function mirror(cs: string) {
  const r = await fetch(`https://vrs-standing-data.adsb.lol/routes/${cs.slice(0, 2)}/${cs}.json`, { headers: { accept: "application/json", "user-agent": "flight-timer" }, signal: AbortSignal.timeout(5000) })
  if (r.status === 404) return null
  if (!r.ok) throw new Error(String(r.status))
  const j: any = await r.json()
  if (!logged) { logged = true; console.log(JSON.stringify({ routeShape: Object.keys(j || {}), sample: JSON.stringify(j).slice(0, 400) })) }
  const aps = (Array.isArray(j?._airports) ? j._airports : Array.isArray(j?.airports) ? j.airports : []).map(airport).filter(Boolean) as Ap[]
  if (aps.length < 2) return null
  return { callsign: cs, airline_code: str(j.airline_code ?? j.AirlineCode ?? cs.slice(0, 3)), number: str(j.number ?? j.Number ?? cs.slice(3)), _airports: aps }
}

export default async (req: Request) => {
  const t0 = Date.now()
  let list: string[] = []
  try {
    if (Number(req.headers.get("content-length")) > 8192) return Response.json({ error: "Too large" }, { status: 413 })
    const t = await req.text()
    if (t.length > 8192) return Response.json({ error: "Too large" }, { status: 413 })
    const b = JSON.parse(t)
    list = [...new Set<string>((Array.isArray(b?.planes) ? b.planes : []).slice(0, 100).map((p: any) => str(p?.callsign).toUpperCase()).filter((c: string) => /^[A-Z0-9]{3,8}$/.test(c)))].slice(0, 20)
  } catch {}
  if (!list.length) return Response.json([])
  const out: unknown[] = [], lim: Lim = { left: BUDGET, vrs: MAX_VRS }; let i = 0, fails = 0, last = ""
  const work = async () => { while (i < list.length) { const cs = list[i++]; try { const r = await one(cs, lim); if (r) out.push(r) } catch (e) { fails++; last = (e as Error).message } } }
  await Promise.all(Array.from({ length: 8 }, work))
  console.log(JSON.stringify({ routeset: list.length, withRoute: out.length, fails, last, ms: Date.now() - t0 }))
  return Response.json(out, { headers: { "cache-control": "no-store" } })
}

export const config: Config = { path: "/api/routeset", method: "POST" }
