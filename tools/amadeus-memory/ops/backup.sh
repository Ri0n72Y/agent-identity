#!/usr/bin/env bash
# Export the dedicated production database to a mounted backup disk.
set -euo pipefail
umask 077

if [[ $# -ne 1 ]]; then
  echo "Usage: bash ops/backup.sh /absolute/backup-disk-mountpoint" >&2
  exit 2
fi
disk=$(realpath -e -- "$1")
if [[ "$disk" == / ]] || ! mountpoint -q -- "$disk"; then
  echo "Backup disk is not mounted; refusing to write to the system disk." >&2
  exit 1
fi
destination="$disk/backups/amadeus-memory"
mkdir -p -- "$destination"
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."
tmp=$(mktemp --suffix=.partial "$destination/memory-$(date -u +%Y%m%dT%H%M%SZ)-XXXXXX")
trap 'rm -f -- "$tmp"' EXIT

# Credentials are already in the running surreal container environment.
# -T ensures that stdout is the export, not a terminal stream.
docker compose -p amadeus-memory exec -T surreal /surreal db export \
  --endpoint http://127.0.0.1:8000 --namespace amadeus --database memory - > "$tmp"
test -s "$tmp"
grep -Eq '^[[:space:]]*OPTION[[:space:]]+IMPORT[[:space:]]*;' "$tmp"
mv -- "$tmp" "${tmp%.partial}.surql"
printf 'Backup written: %s\n' "${tmp%.partial}.surql"
