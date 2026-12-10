import type { Config } from "@netlify/functions"

// Second, free route database: adsb.lol's "standing data" route files (the old /api/0/routeset lookup now answers
// 201 with an empty body and its per-callsign endpoint redirects here). One small JSON file per callsign:
//   https://vrs-standing-data.adsb.lol/routes/<first 2 letters>/<CALLSIGN>.json
// Going through our own origin avoids browser cross-site limits and lets us log how often it helps.
// Body: {planes:[{callsign, lat, lng}]}, at most 40. Reply: [{callsign, airline_code, number, _airports:[{iata, icao, name, location, lat, lon}]}]
type Ap = { iata: string; icao: string; name: string; location: string; lat: number; lon: number }

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "")
function airport(a: any): Ap | null {
  if (!a || typeof a !== "object") return null
  const lat = Number(a.lat ?? a.latitude), lon = Number(a.lon ?? a.lng ?? a.longitude)
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null
  return { iata: str(a.iata ?? a.iata_code), icao: str(a.icao ?? a.icao_code), name: str(a.name), location: str(a.location ?? a.municipality ?? a.city), lat, lon }
}
let logged = false
async function one(cs: string) {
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
    const b = await req.json()
    list = [...new Set<string>((Array.isArray(b?.planes) ? b.planes : []).map((p: any) => str(p?.callsign).toUpperCase()).filter((c: string) => /^[A-Z0-9]{3,8}$/.test(c)))].slice(0, 40)
  } catch {}
  if (!list.length) return Response.json([])
  const out: unknown[] = []; let i = 0, fails = 0, last = ""
  const work = async () => { while (i < list.length) { const cs = list[i++]; try { const r = await one(cs); if (r) out.push(r) } catch (e) { fails++; last = (e as Error).message } } }
  await Promise.all(Array.from({ length: 8 }, work))
  console.log(JSON.stringify({ routeset: list.length, withRoute: out.length, fails, last, ms: Date.now() - t0 }))
  return Response.json(out, { headers: { "cache-control": "no-store" } })
}

export const config: Config = { path: "/api/routeset", method: "POST" }
