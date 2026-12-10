# Moving Flight Timer from Netlify to Cloudflare

Cloudflare Workers' free plan covers 100,000 requests a day, and static files are free and unlimited.
The app open for hours makes a few thousand API requests, so there is no meter to watch.

## What moves

| Netlify | Cloudflare |
| --- | --- |
| `site/` static files | Workers Static Assets (`[assets]` in `wrangler.toml`) |
| `netlify/functions/traffic, world, routeset` | Same code, imported by `cloudflare/worker.ts` |
| `config`, `geo` functions | Written inline in `cloudflare/worker.ts` (`geo` reads `request.cf`) |
| Netlify CDN cache (`netlify-cdn-cache-control`) | `caches.default`, same TTLs |

The world sweep uses 36 smaller slices on Cloudflare (12 on Netlify) to stay under the free plan's CPU limit per request.

## Steps

1. Create a Cloudflare API token: dashboard → My Profile → API Tokens → Create Token → "Edit Cloudflare Workers".
   Add it to this Claude environment as a network secret for `api.cloudflare.com`, or run step 2 yourself after `npx wrangler login`.
2. Run `scripts/move-to-cloudflare.sh`. It deploys, smoke-tests the new `*.workers.dev` address, and builds `build/moved/`.
3. Spotify: in your Spotify developer app, add `https://<new address>/` to Redirect URIs.
4. Deploy `build/moved/` to Netlify once. Every old page then shows "Flight Timer has moved" and hands your
   logbook, saved flights and settings to the new address in the URL fragment (never sent to a server).
   Netlify functions are gone after this deploy, so usage there drops to almost nothing.
5. Open the old address once on each device you use, tap **Open Flight Timer**, then re-add it to the Home Screen.

## Backup

Logbook → **Back up** downloads a JSON file. **Restore** merges one back in (no duplicates).

## Watch after go-live

- **CPU limit.** The free plan allows 10 ms of CPU per request. Each `/api/world` slice parses three feed responses.
  If `npx wrangler tail` shows error 1102 (CPU exceeded), raise `WORLD_SLICES` in `cloudflare/worker.ts` (max 48)
  or move to the $5/month Workers Paid plan (30 s CPU).
- **Caching.** The shared edge cache (`caches.default`) only works on a custom domain, not on `*.workers.dev`.
  The Worker also keeps a small in-memory cache, which covers one user. Add a custom domain later if others use the app.
