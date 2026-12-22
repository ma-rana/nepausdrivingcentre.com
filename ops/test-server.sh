#!/usr/bin/env bash
# For the automatic tests only: invented secrets, a new database, every container, then the main addresses.
set -Eeuo pipefail
cd "$(dirname "$0")/.."
[ -z "${CI:-}" ] && { echo "Only for CI: it writes .env" >&2; exit 1; }
r() { openssl rand -hex 24; }
# GitHub shows annotations without a login, so the reason for a failure can be read there.
LOG=$(mktemp); exec > >(tee "$LOG") 2>&1
report() { docker compose logs --tail 25 --no-color api worker web 2>&1 | cut -c1-220 || true; sleep 1; echo "::error::$(tail -n 60 "$LOG" | tail -c 3500 | sed ':a;N;$!ba;s/%/%25/g;s/\r//g;s/\n/%0A/g')"; }
trap report ERR
mkdir -p secrets; r > secrets/pg_superuser; OWNER=$(r) APP=$(r) PLATFORM=$(r)
cat > .env <<X
NODE_ENV=production
DATABASE_URL=postgresql://lms_app:$APP@db:5432/lms
PLATFORM_DATABASE_URL=postgresql://lms_platform:$PLATFORM@db:5432/lms
MIGRATE_DATABASE_URL=postgresql://lms_owner:$OWNER@db:5432/lms
PLATFORM_DOMAIN=example.test
ACCESS_TOKEN_SECRET=$(r)
TOTP_ENCRYPTION_KEY=$(openssl rand -base64 32)
WEB_TO_API_SECRET=$(r)
EMAIL_TRANSPORT=provider
RESEND_API_KEY=not-a-real-key
EMAIL_FROM=no-reply@example.test
X
export COMPOSE_FILE=ops/docker-compose.yml
docker compose build --progress plain
docker compose up -d --wait db
docker compose exec -T db psql -U postgres -v ON_ERROR_STOP=1 lms <<X
CREATE ROLE lms_owner LOGIN PASSWORD '$OWNER' NOSUPERUSER NOBYPASSRLS;
CREATE ROLE lms_app LOGIN PASSWORD '$APP' NOSUPERUSER NOBYPASSRLS;
CREATE ROLE lms_platform LOGIN PASSWORD '$PLATFORM' NOSUPERUSER NOBYPASSRLS;
ALTER DATABASE lms OWNER TO lms_owner; ALTER SCHEMA public OWNER TO lms_owner; CREATE EXTENSION IF NOT EXISTS btree_gist;
X
docker compose run --rm migrate
docker compose up -d
ok() { for _ in $(seq "$2"); do curl -fsS "$1" "${@:3}" > /dev/null 2>&1 && { echo "ok $1"; return; }; sleep 2; done; echo "NOT OK $1"; curl -sS "$1" "${@:3}" | head -c 400; return 1; }
ok http://127.0.0.1:4300/health 30
ok http://127.0.0.1:3400/login 30 -H "Host: portal.example.org"
ok http://127.0.0.1:4300/health/worker 60 # its first job comes within a minute
docker compose exec -T api sh -c "touch /files/test && tar -C /files -cf - ." | tar -t | grep -q test && echo "ok private files"
docker compose exec -T db pg_dump -U postgres -Fc lms > /tmp/lms.dump && test -s /tmp/lms.dump
