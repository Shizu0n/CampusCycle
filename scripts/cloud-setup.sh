#!/usr/bin/env bash
# Bootstrap for Claude Code cloud sessions (and any fresh Linux box with
# Node + a local PostgreSQL 16): installs deps, starts Postgres, creates the
# local DB, writes .env files with LOCAL values only, applies migrations.
# Idempotent: safe to run on every session start. Never touches a remote DB.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DB_USER=campuscycle DB_PASS=campuscycle DB_NAME=campuscycle
LOCAL_URL="postgresql://$DB_USER:$DB_PASS@localhost:5432/$DB_NAME"

log() { echo "[cloud-setup] $*"; }

# 1. Dependencies (lockfile-exact). Re-run npm ci only when the lockfile changed.
for dir in server web; do
  if [ ! -f "$ROOT/$dir/node_modules/.package-lock.json" ] ||
     [ "$ROOT/$dir/package-lock.json" -nt "$ROOT/$dir/node_modules/.package-lock.json" ]; then
    log "npm ci in $dir"
    (cd "$ROOT/$dir" && npm ci --no-audit --no-fund)
  else
    log "$dir/node_modules up to date"
  fi
done

# 2. Local Postgres + role + database (same credentials as docker-compose.yml).
service postgresql start >/dev/null
for _ in $(seq 1 20); do pg_isready -q -h localhost && break; sleep 0.5; done
psql_admin() { su postgres -c "psql -v ON_ERROR_STOP=1 -tAc \"$1\""; }
[ "$(psql_admin "SELECT 1 FROM pg_roles WHERE rolname='$DB_USER'")" = 1 ] ||
  psql_admin "CREATE ROLE $DB_USER LOGIN PASSWORD '$DB_PASS'"
[ "$(psql_admin "SELECT 1 FROM pg_database WHERE datname='$DB_NAME'")" = 1 ] ||
  psql_admin "CREATE DATABASE $DB_NAME OWNER $DB_USER"

# 3. .env files from the examples, only if missing (keeps the JWT secret stable).
if [ ! -f "$ROOT/server/.env" ]; then
  log "writing server/.env"
  sed -e "s|^DATABASE_URL=.*|DATABASE_URL=\"$LOCAL_URL\"|" \
      -e "s|^DIRECT_URL=.*|DIRECT_URL=\"$LOCAL_URL\"|" \
      -e "s|^PORT=.*|PORT=3001|" \
      -e "s|^WEB_ORIGIN=.*|WEB_ORIGIN=\"http://localhost:5173\"|" \
      -e "s|^JWT_SECRET=.*|JWT_SECRET=\"$(openssl rand -base64 48 | tr -d '\n')\"|" \
      "$ROOT/server/.env.example" > "$ROOT/server/.env"
fi
if [ ! -f "$ROOT/web/.env" ]; then
  log "writing web/.env"
  sed -e "s|^VITE_API_URL=.*|VITE_API_URL=\"http://localhost:3001\"|" \
      "$ROOT/web/.env.example" > "$ROOT/web/.env"
fi

# 4. Refuse to migrate anything that is not local (tests wipe this DB).
for var in DATABASE_URL DIRECT_URL; do
  if ! grep -E "^$var=" "$ROOT/server/.env" | grep -qE 'localhost|127\.0\.0\.1'; then
    echo "[cloud-setup] ABORT: $var in server/.env is not local; refusing to migrate." >&2
    exit 1
  fi
done

# 5. Prisma client + migrations against the local DB.
cd "$ROOT/server"
npx prisma generate >/dev/null
npx prisma migrate deploy
log "done: server/.env and web/.env point at local Postgres ($DB_NAME)"
