#!/usr/bin/env bash
# Apply only after a complete git pull/edit. No container restart or database mutation.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
backend_only=false
if [[ "${1:-}" == --backend-only ]]; then
  backend_only=true
  shift
fi
compose=(docker compose -p amadeus-memory -f compose.yaml "$@" -f compose.live.yaml)

# The running container must actually be in live mode, with matching immutable dependencies.
# Check package and lockfile content without exposing .env or credentials.
host_hash=$(sha256sum package.json pnpm-lock.yaml pnpm-workspace.yaml)
image_hash=$("${compose[@]}" exec -T memory sh -c 'test "$MEMORY_LIVE" = 1 && cd /app && sha256sum package.json pnpm-lock.yaml pnpm-workspace.yaml')
if [[ "$host_hash" != "$image_hash" ]]; then
  echo 'Dependencies changed; rebuild the Memory image instead of hot reloading.' >&2
  exit 1
fi
# Use the pinned host toolchain; never install dependencies into the live container.
pnpm typecheck
# Retain older content-hashed chunks for already-open browser pages.
# With a running Vite watcher, wait for its successful build before using --backend-only.
if ! $backend_only; then
  pnpm build:admin --no-emptyOutDir
fi
"${compose[@]}" kill -s SIGHUP memory
echo 'Reload signal sent. Confirm live.reload.complete (or live.unchanged) in the service logs; live.reload_failed/restart_required means the change is not fully applied.'
