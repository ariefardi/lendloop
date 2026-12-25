#!/usr/bin/env bash
# Lets a cloud Convex deployment reach the local n8n through a temporary Cloudflare
# address. Only /webhook/ is reachable, never the n8n editor. Run ./n8n/setup.sh first.
# Usage: ./n8n/tunnel.sh        opens it and points Convex at it
#        ./n8n/tunnel.sh stop   closes it
set -euo pipefail
cd "$(dirname "$0")/.."
compose() { docker compose --env-file n8n/.env --profile tunnel "$@"; }

if [ "${1:-}" = stop ]; then
  compose rm -sf gateway tunnel
  npx convex env remove N8N_WEBHOOK_URL
  exit
fi

# Recreated each time, so the log holds only the current address.
compose up -d --force-recreate gateway tunnel
for _ in $(seq 30); do
  url=$(compose logs tunnel 2>&1 | grep -oE 'https://[a-z0-9-]+\.trycloudflare\.com' | tail -1 || true)
  [ -n "$url" ] && break
  sleep 1
done
[ -n "$url" ] || { echo "No tunnel address. See: docker compose logs tunnel" >&2; exit 1; }
npx convex env set N8N_WEBHOOK_URL "$url/webhook/lendloop-loan"
echo "Convex now sends loan events to $url"
