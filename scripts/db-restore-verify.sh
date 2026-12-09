#!/usr/bin/env bash
set -euo pipefail

# ShopGen AI — Isolated Disposable Restore Verification Script
# Restores a pg_dump archive ONLY into a newly created temporary database
# (*_restore_test_*) and drops that temporary database when finished.
# NEVER modifies or deletes the primary shopgen_ai database.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKUP_DIR="${BACKUP_DIR:-"$ROOT_DIR/.backups/postgres"}"
DUMP_FILE="${1:-}"

if [[ -z "$DUMP_FILE" ]]; then
  DUMP_FILE="$(ls -1t "$BACKUP_DIR"/*.dump 2>/dev/null | head -n 1 || true)"
fi

if [[ -z "$DUMP_FILE" || ! -f "$DUMP_FILE" ]]; then
  echo "ERROR: No .dump backup file found. Run 'npm run db:backup' first or pass a path." >&2
  exit 1
fi

if [[ -f "${DUMP_FILE}.sha256" ]]; then
  (cd "$(dirname "$DUMP_FILE")" && shasum -a 256 -c "$(basename "$DUMP_FILE").sha256")
fi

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
  echo "ERROR: DATABASE_URL is not set." >&2
  exit 1
fi

TEST_DB_NAME="shopgen_ai_restore_test_$(date -u +%Y%m%d_%H%M%S)"
if [[ "$TEST_DB_NAME" == "shopgen_ai" ]]; then
  echo "ABORT: Refusing to operate on primary database." >&2
  exit 1
fi

URLS="$(TEST_DB_NAME="$TEST_DB_NAME" node -e "
  const u = new URL(process.env.DATABASE_URL);
  u.searchParams.delete('schema');
  const srcUrl = u.toString();
  const srcDb = u.pathname.replace(/^\//, '');
  const admin = new URL(srcUrl);
  admin.pathname = '/postgres';
  const target = new URL(srcUrl);
  target.pathname = '/' + process.env.TEST_DB_NAME;
  console.log(JSON.stringify({ srcUrl, srcDb, adminUrl: admin.toString(), targetUrl: target.toString() }));
")"

SRC_URL="$(node -e "console.log(JSON.parse(process.argv[1]).srcUrl)" "$URLS")"
ADMIN_URL="$(node -e "console.log(JSON.parse(process.argv[1]).adminUrl)" "$URLS")"
TARGET_URL="$(node -e "console.log(JSON.parse(process.argv[1]).targetUrl)" "$URLS")"

cleanup() {
  psql "$ADMIN_URL" -v ON_ERROR_STOP=1 -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$TEST_DB_NAME' AND pid <> pg_backend_pid();" >/dev/null 2>&1 || true
  psql "$ADMIN_URL" -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"$TEST_DB_NAME\";" >/dev/null 2>&1 || true
}
trap cleanup EXIT

echo "Creating disposable verification DB: $TEST_DB_NAME"
psql "$ADMIN_URL" -v ON_ERROR_STOP=1 -c "CREATE DATABASE \"$TEST_DB_NAME\";" >/dev/null

echo "Restoring archive into disposable DB..."
pg_restore --no-owner --no-privileges --dbname="$TARGET_URL" "$DUMP_FILE"

echo "Applying PostgreSQL RLS policies to disposable DB..."
psql "$TARGET_URL" -v ON_ERROR_STOP=1 -f "$ROOT_DIR/apps/api/prisma/rls.sql" >/dev/null

SRC_COUNTS="$(psql "$SRC_URL" -t -A -c "SELECT (SELECT count(*) FROM users) || ',' || (SELECT count(*) FROM organizations) || ',' || (SELECT count(*) FROM businesses) || ',' || (SELECT count(*) FROM products) || ',' || (SELECT count(*) FROM sales) || ',' || (SELECT count(*) FROM audit_logs);")"
DST_COUNTS="$(psql "$TARGET_URL" -t -A -c "SELECT (SELECT count(*) FROM users) || ',' || (SELECT count(*) FROM organizations) || ',' || (SELECT count(*) FROM businesses) || ',' || (SELECT count(*) FROM products) || ',' || (SELECT count(*) FROM sales) || ',' || (SELECT count(*) FROM audit_logs);")"
RLS_TABLES="$(psql "$TARGET_URL" -t -A -c "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity = true;")"

echo "Row parity (users,orgs,businesses,products,sales,audit_logs):"
echo "  source:   $SRC_COUNTS"
echo "  restored: $DST_COUNTS"
echo "  RLS-enabled tables: $RLS_TABLES"

if [[ "$SRC_COUNTS" != "$DST_COUNTS" ]]; then
  echo "ERROR: Restored row counts do not match source!" >&2
  exit 1
fi

echo "Restore verification PASSED cleanly. Disposable DB will now be dropped."
