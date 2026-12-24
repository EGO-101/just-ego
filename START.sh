#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")"
node -e "if(Number(process.versions.node.split('.')[0])<24)process.exit(1)"
[ -d node_modules/fastify ] || npm ci --omit=dev --no-audit --no-fund
exec node server.mjs
