#!/usr/bin/env bash
# Starts n8n and Mailpit, creates the shared secrets, and loads credentials and workflows.
# Safe to run again: existing secrets are kept.
# Usage: ./n8n/setup.sh https://your-deployment.convex.site
set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -f n8n/.env ]; then
  [[ "${1:-}" =~ ^https://[a-z0-9.-]+$ ]] || { echo "Usage: $0 https://your-deployment.convex.site" >&2; exit 1; }
  (umask 077; cat > n8n/.env <<EOF
CONVEX_SITE_URL=$1
CONVEX_TO_N8N_SECRET=$(openssl rand -hex 32)
N8N_TO_CONVEX_SECRET=$(openssl rand -hex 32)
EOF
  )
fi
source n8n/.env
compose() { docker compose --env-file n8n/.env "$@"; }

compose up -d n8n mailpit
echo "Waiting for n8n..."
for _ in $(seq 60); do
  curl -sf http://localhost:5678/healthz/readiness > /dev/null && ready=1 && break
  sleep 1
done
[ -n "${ready:-}" ] || { echo "n8n did not start. See: docker compose logs n8n" >&2; exit 1; }

# Piped through stdin, so secrets never appear in arguments or in the container's environment.
compose exec -T n8n sh -c '
  trap "rm -f /tmp/credentials.json" EXIT
  umask 077; cat > /tmp/credentials.json
  n8n import:credentials --input=/tmp/credentials.json' <<EOF
[
  {"id": "lendloopVerify01", "name": "LendLoop: verify Convex", "type": "crypto", "data": {"hmacSecret": "$CONVEX_TO_N8N_SECRET"}},
  {"id": "lendloopSign0001", "name": "LendLoop: sign for Convex", "type": "crypto", "data": {"hmacSecret": "$N8N_TO_CONVEX_SECRET"}},
  {"id": "lendloopSmtp0001", "name": "LendLoop: email", "type": "smtp", "data": {"user": "", "password": "", "host": "mailpit", "port": 1025, "secure": false, "disableStartTls": true}}
]
EOF
compose exec -T n8n n8n import:workflow --separate --input=/workflows
for id in lendloopError001 lendloopNotify01 lendloopRemind01; do
  compose exec -T n8n n8n publish:workflow --id="$id"
done

for name in CONVEX_TO_N8N_SECRET N8N_TO_CONVEX_SECRET; do
  printf %s "${!name}" | npx convex env set "$name"
done
echo "Ready. n8n: http://localhost:5678  Emails: http://localhost:8025"
