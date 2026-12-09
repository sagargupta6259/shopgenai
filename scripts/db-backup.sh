#!/usr/bin/env bash
set -euo pipefail

# ShopGen AI — Safe Local PostgreSQL Backup Script
# Creates a compressed custom-format pg_dump archive and SHA-256 checksum
# under .backups/postgres/ without printing DATABASE_URL or credentials.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKUP_DIR="${BACKUP_DIR:-"$ROOT_DIR/.backups/postgres"}"
mkdir -p "$BACKUP_DIR"

if [[ -z "${DATABASE_URL:-}" ]]; then
  ENV_SOURCE=""
  if [[ -f "$ROOT_DIR/apps/api/.env.migrate.local" ]]; then
    ENV_SOURCE="$ROOT_DIR/apps/api/.env.migrate.local"
  elif [[ -f "$ROOT_DIR/apps/api/.env" ]]; then
    ENV_SOURCE="$ROOT_DIR/apps/api/.env"
  fi
  if [[ -n "$ENV_SOURCE" ]]; then
    RAW_URL="$(grep -E '^DATABASE_URL=' "$ENV_SOURCE" | head -n 1 | cut -d '=' -f 2-)"
    RAW_URL="${RAW_URL#\"}"
    RAW_URL="${RAW_URL%\"}"
    RAW_URL="${RAW_URL#\'}"
    RAW_URL="${RAW_URL%\'}"
    export DATABASE_URL="$RAW_URL"
  fi
fi

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "ERROR: DATABASE_URL is not set and was not found in apps/api/.env" >&2
  exit 1
fi

# Strip Prisma-specific ?schema= query parameters so pg_dump accepts the libpq URI cleanly
CLEAN_PG_URL="$(node -e "
  const u = new URL(process.env.DATABASE_URL);
  u.searchParams.delete('schema');
  console.log(u.toString());
")"

TIMESTAMP="$(date -u +%Y%m%d_%H%M%S)"
DUMP_FILE="$BACKUP_DIR/shopgen_ai_${TIMESTAMP}.dump"
SUM_FILE="${DUMP_FILE}.sha256"

pg_dump \
  --format=custom \
  --no-owner \
  --no-privileges \
  --file="$DUMP_FILE" \
  "$CLEAN_PG_URL"

shasum -a 256 "$DUMP_FILE" > "$SUM_FILE"
chmod 600 "$DUMP_FILE" "$SUM_FILE"

SIZE_BYTES="$(wc -c < "$DUMP_FILE" | tr -d ' ')"
echo "Backup created: $DUMP_FILE ($SIZE_BYTES bytes)"
echo "Checksum saved: $SUM_FILE"
