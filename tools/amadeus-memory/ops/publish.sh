#!/usr/bin/env bash
# Explicit publication only. Never called by build, test or watch scripts.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
mode=${1:-all}
if [[ $# -gt 1 || ! "$mode" =~ ^(all|--backend-only|--client-only)$ ]]; then
  echo "Usage: bash ops/publish.sh [--backend-only|--client-only]" >&2; exit 2
fi
runtime=$(realpath -m ../../../memory)
repo=$(git rev-parse --show-toplevel)
if [[ "$runtime" == "$repo" || "$runtime" == "$repo/"* ]]; then
  echo "Runtime directory must be outside the checkout." >&2; exit 1
fi
# Check all selected completion pointers before touching published files.
if [[ "$mode" != --client-only ]]; then
  test -s dist/host/host-build.json
  test -s prompts/task_summary.md
fi
if [[ "$mode" != --backend-only ]]; then
  test -s dist/admin/index.html
  for part in shell short task tsp debug; do test -s "dist/admin/client-$part.json"; done
  test -d dist/admin/assets
fi
# Preserve old content-addressed artifacts for running fibers and browser tabs.
# Atomic per-file replacement: never truncate a file a consumer may be reading.
atomic_copy() (
  set -e
  local src=$1 dest=$2 temp
  temp=$(mktemp "$(dirname "$dest")/.publish.XXXXXX")
  trap 'rm -f -- "$temp"' EXIT
  install -m 0644 -- "$src" "$temp"
  mv -T -- "$temp" "$dest"
)
immutable_copy() {
  if [[ -e "$2" ]]; then
    cmp -s -- "$1" "$2" || { echo "Immutable artifact collision: $2" >&2; return 1; }
  else
    atomic_copy "$1" "$2"
  fi
}
if [[ "$mode" != --client-only ]]; then
  mkdir -p "$runtime/host" "$runtime/prompts"
  for file in dist/host/*.js; do immutable_copy "$file" "$runtime/host/${file##*/}"; done
fi
if [[ "$mode" != --backend-only ]]; then
  mkdir -p "$runtime/admin/assets"
  for file in dist/admin/assets/*; do immutable_copy "$file" "$runtime/admin/assets/${file##*/}"; done
fi
# Publish metadata only after all selected artifacts have been copied.
if [[ "$mode" != --client-only ]]; then
  atomic_copy prompts/task_summary.md "$runtime/prompts/task_summary.md"
  atomic_copy dist/host/host-build.json "$runtime/host/host-build.json"
fi
if [[ "$mode" != --backend-only ]]; then
  atomic_copy dist/admin/index.html "$runtime/admin/index.html"
  atomic_copy dist/admin/client-shell.json "$runtime/admin/client-shell.json"
  for part in short task tsp debug; do
    atomic_copy "dist/admin/client-$part.json" "$runtime/admin/client-$part.json"
  done
fi
printf "Published %s to %s\n" "$mode" "$runtime"
