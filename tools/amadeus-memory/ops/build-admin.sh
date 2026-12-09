#!/usr/bin/env bash
# Build into the checkout only. Publication retains old production assets separately.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
pnpm exec vite build "$@"
pnpm exec tsdown --config-loader native
