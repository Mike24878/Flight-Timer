import type { Config } from "@netlify/functions"

// Public client settings. SPOTIFY_CLIENT_ID is the id of a Spotify developer app (not a secret: PKCE needs no secret).
export default async () =>
  Response.json(
    { spotifyClientId: process.env.SPOTIFY_CLIENT_ID || "" },
    { headers: { "cache-control": "public, max-age=300" } },
  )

export const config: Config = { path: "/api/config", method: "GET" }
