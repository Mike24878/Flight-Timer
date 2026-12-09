import type { Config, Context } from "@netlify/functions"

// Approximate visitor location from Netlify's edge, so the map can open nearby without a permission prompt.
export default async (_req: Request, context: Context) => {
  const g = context.geo || {}
  return Response.json(
    { lat: g.latitude ?? null, lon: g.longitude ?? null, city: g.city ?? null, country: g.country?.code ?? null },
    { headers: { "cache-control": "no-store" } },
  )
}

export const config: Config = { path: "/api/geo", method: "GET" }
