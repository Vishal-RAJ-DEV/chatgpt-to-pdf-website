#!/bin/sh
# Run from the checkout containing the active Compose project.
set -eu
docker compose ps
df -h .
docker compose exec -T caddy caddy validate --config /etc/caddy/Caddyfile
docker compose exec -T app node -e '
  fetch("http://127.0.0.1:" + process.env.PORT + "/api/health", {
    signal: AbortSignal.timeout(5000)
  }).then(async response => {
    if (!response.ok || (await response.json()).status !== "ok") {
      throw new Error("Application health check failed")
    }
    console.log("Application healthy on " + process.arch)
  })
'
