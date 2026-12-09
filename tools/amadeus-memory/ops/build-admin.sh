#!/usr/bin/env bash
# Clean release by default; pass --no-emptyOutDir for a running deployment.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
pnpm exec vite build "$@"
pnpm exec tsdown --config-loader native
