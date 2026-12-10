import type { Config } from "@netlify/functions"

// Forwards a batch of callsigns to adsb.lol's route lookup (a second, free route database).
// Going through our own origin avoids browser cross-site limits and lets us log how often it helps.
// Body: {planes:[{callsign, lat, lng}]}, at most 40. Returns adsb.lol's array unchanged, or [] on any failure.
export default async (req: Request) => {
  const t0 = Date.now()
  let planes: { callsign: string; lat: number; lng: number }[] = []
  try {
    const b = await req.json()
    planes = (Array.isArray(b?.planes) ? b.planes : [])
      .filter((p: any) => typeof p?.callsign === "string" && /^[A-Z0-9]{3,8}$/.test(p.callsign.trim()) && Number.isFinite(+p.lat) && Number.isFinite(+p.lng))
      .slice(0, 40)
      .map((p: any) => ({ callsign: p.callsign.trim(), lat: +p.lat, lng: +p.lng }))
  } catch {}
  if (!planes.length) return Response.json([])
  let out: unknown[] = [], status = 0
  try {
    const r = await fetch("https://api.adsb.lol/api/0/routeset", {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "flight-timer" },
      body: JSON.stringify({ planes }),
      signal: AbortSignal.timeout(7000),
    })
    status = r.status
    const txt = await r.text()
    const j = txt ? JSON.parse(txt) : []
    if (Array.isArray(j)) out = j
  } catch {}
  const withRoute = out.filter((x: any) => Array.isArray(x?._airports) && x._airports.length >= 2).length
  console.log(JSON.stringify({ routeset: planes.length, status, answered: out.length, withRoute, ms: Date.now() - t0 }))
  return Response.json(out, { headers: { "cache-control": "no-store" } })
}

export const config: Config = { path: "/api/routeset", method: "POST" }
