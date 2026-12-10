#!/usr/bin/env bash
# Deploy Flight Timer to Cloudflare Workers, then build the one-page "moved" site for the old Netlify address.
# Needs CLOUDFLARE_API_TOKEN (or a network secret for api.cloudflare.com) with the "Edit Cloudflare Workers" template.
set -euo pipefail
cd "$(dirname "$0")/.."
export WRANGLER_SEND_METRICS=false
# In a Claude cloud session the proxy injects the real token for api.cloudflare.com; wrangler only needs a value set.
export CLOUDFLARE_API_TOKEN="${CLOUDFLARE_API_TOKEN:-injected-by-proxy}"
out=$(npx -y wrangler@4 deploy 2>&1 | tee /dev/stderr)
url=$(grep -oE 'https://[a-z0-9.-]+\.workers\.dev' <<<"$out" | head -1)
[ -n "$url" ] || { echo "No workers.dev URL in wrangler output" >&2; exit 1; }
echo "Live at $url"
# Smoke test the new address.
for p in / /app.js /api/config "/api/world?s=0&of=36"; do
  printf '%-24s %s\n' "$p" "$(curl -s -o /dev/null -w '%{http_code}' "$url$p")"
done
rm -rf build/moved && mkdir -p build/moved
cp moved/_redirects moved/gone.json moved/netlify.toml build/moved/
sed "s#__NEW_URL__#$url#g" moved/index.html > build/moved/index.html
echo "Old-address page ready in build/moved (deploy that folder to Netlify once)."
