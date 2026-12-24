// Canonical cache keys and the method guard for the Worker (kept free of other imports so tests can load it alone).

// Read-only endpoints: anything but GET, HEAD (or OPTIONS, which keeps its existing behaviour) is answered 405.
export const GET_ONLY = new Set(["/api/traffic", "/api/world", "/api/conditions", "/api/live", "/api/config", "/api/geo", "/api/pick"])

export function methodNotAllowed(method: string, path: string): Response | null {
  if (!GET_ONLY.has(path) || method === "GET" || method === "HEAD" || method === "OPTIONS") return null
  return new Response(JSON.stringify({ error: "GET only" }), {
    status: 405, headers: { "content-type": "application/json", "cache-control": "no-store", allow: "GET, HEAD" },
  })
}

// Cache key for a URL: only the query parameters the endpoint's handler reads, in a fixed order, with the
// handler's own case folding applied, so equivalent requests share one entry and stray parameters add none.
// Returns null for paths that are not cached. Mirrors netlify/functions/{traffic,world,conditions,live}.mts.
export function cacheKey(input: string | URL): string | null {
  const u = new URL(input)
  const q = u.searchParams
  const keep: [string, string][] = []
  switch (u.pathname) {
    case "/api/traffic": {
      // the handler tries hex, then cs, then lat/lon; later parameters are ignored once one is valid
      const hex = (q.get("hex") || "").toLowerCase(), cs = (q.get("cs") || "").toUpperCase()
      if (/^~?[0-9a-f]{6}$/.test(hex)) keep.push(["hex", hex])
      else if (/^[A-Z0-9]{2,8}$/.test(cs)) keep.push(["cs", cs])
      else if (q.has("lat")) {
        const lat = Number(q.get("lat")), lon = Number(q.get("lon"))
        if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) keep.push(["lat", lat.toFixed(1)], ["lon", lon.toFixed(1)]) // the handler rounds the same way
        else keep.push(["lat", q.get("lat") || ""], ["lon", q.get("lon") || ""])
      }
      break
    }
    case "/api/world":
      if (q.has("c")) keep.push(["c", [...new Set((q.get("c") || "").split(",").map(Number))].join(",")]) // s and of are ignored when c is given
      else { keep.push(["s", q.get("s") || ""]); if (q.has("of")) keep.push(["of", q.get("of") || ""]) }
      break
    case "/api/conditions":
      keep.push(["faa", (q.get("faa") || "").toUpperCase()], ["icao", (q.get("icao") || "").toUpperCase()])
      break
    case "/api/live":
      keep.push(["iata", (q.get("iata") || "").toUpperCase()])
      break
    default:
      return null
  }
  const p = new URLSearchParams()
  for (const [k, v] of keep) p.set(k, v)
  return `${u.origin}${u.pathname}?${p}`
}
