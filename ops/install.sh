#!/usr/bin/env bash
# First start on a server, and every later release:
#   sudo APP_USER=<linux user> bash ops/install.sh      (the first time; it makes the user when needed)
#   sudo bash ops/install.sh                            (later: it remembers the user)
# Makes the secrets, builds, prepares the database and starts three services: lms-api, lms-worker and lms-web.
# It has its own Linux user, its own database and its own ports. Running it again keeps the secrets and the data.
set -Eeuo pipefail
cd "$(dirname "$0")/.."
APP=$PWD DOMAIN=${PLATFORM_DOMAIN:-topsolves.com} FROM=${EMAIL_FROM:-Nepaus Driving Centre <no-reply@nepausdrivingcentre.com>}
stop() { echo "$1 Nothing was changed." >&2; exit 1; }

# Look first
[ "$(id -u)" = 0 ] || stop "Start it with sudo."
[ ! -f .env ] || APP_USER=$(stat -c %G .env)
[[ ${APP_USER:-} =~ ^[a-z][a-z0-9-]{1,30}$ ]] || stop "Say which Linux user it gets: sudo APP_USER=<name> bash ops/install.sh"
[ "$APP_USER" != root ] || stop "The system may not run as root."
DATA=/var/lib/$APP_USER
[[ $APP != /home/* && $APP != /root/* ]] || stop "Put the project in /var/www: the services may not read home folders."
NODE=$(readlink -f "$(command -v node || true)")
[ -n "$NODE" ] && "$NODE" -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 12) ? 0 : 1)' || stop "Node 22.12 or newer is needed for the whole server."
[[ $NODE != /home/* && $NODE != /root/* ]] || stop "Node is inside a home folder (nvm), and the services may not read it."
db() { (cd / && runuser -u postgres -- psql -XAtq -v ON_ERROR_STOP=1 "$@"); }
[ "$(db -c 'SHOW server_version_num')" -ge 160000 ] || stop "PostgreSQL 16 or newer is needed."
PGPORT=$(db -c 'SHOW port')
if [ ! -f .env ]; then
  [ -z "$(db -c "SELECT 1 FROM pg_database WHERE datname = 'lms' UNION SELECT 1 FROM pg_roles WHERE rolname LIKE 'lms\_%'")" ] || stop "A database or login with the name lms already exists."
  for port in 3460 4300; do [ -z "$(ss -Hltn "sport = :$port")" ] || stop "Port $port is used by another program."; done
  [ -n "${RESEND_API_KEY:-}" ] || { read -rsp "Resend API key (it stays invisible): " RESEND_API_KEY; echo; }
  [ -n "$RESEND_API_KEY" ] || stop "The key is empty."
fi

# The Linux user and its folders. A user that is already there is kept, with its SSH keys. A new one has no password.
id "$APP_USER" > /dev/null 2>&1 || useradd --create-home --user-group --shell /bin/bash "$APP_USER"
[ "$(id -gn "$APP_USER")" = "$APP_USER" ] || { echo "The user $APP_USER needs its own group with the same name." >&2; exit 1; }
install -d -o "$APP_USER" -g "$APP_USER" -m 755 "$DATA" /srv/sites
install -d -o "$APP_USER" -g "$APP_USER" -m 700 "$DATA/files"
r() { openssl rand -hex 32; }
if [ ! -f .env ]; then
  (umask 077; cat > .env.new <<X
NODE_ENV=production
DATABASE_URL=postgresql://lms_app:$(r)@127.0.0.1:$PGPORT/lms
PLATFORM_DATABASE_URL=postgresql://lms_platform:$(r)@127.0.0.1:$PGPORT/lms
MIGRATE_DATABASE_URL=postgresql://lms_owner:$(r)@127.0.0.1:$PGPORT/lms
API_URL=http://127.0.0.1:4300
PLATFORM_DOMAIN=$DOMAIN
ACCESS_TOKEN_SECRET=$(r)
TOTP_ENCRYPTION_KEY=$(openssl rand -base64 32)
WEB_TO_API_SECRET=$(r)
FILES_DIR=$DATA/files
SITES_DIR=/srv/sites
EMAIL_TRANSPORT=provider
RESEND_API_KEY=$RESEND_API_KEY
EMAIL_FROM="$FROM"
X
  )
  mv .env.new .env
fi
chown -R "$APP_USER:$APP_USER" "$APP"
chown "root:$APP_USER" .env && chmod 640 .env

# Its own database. Logins of other projects may not connect to it, and these logins see no other project's tables.
password() { sed -nE "s#^[A-Z_]+=postgresql://$1:([0-9a-f]+)@.*#\1#p" .env; }
db <<X
SELECT format('CREATE ROLE %I', n) FROM unnest(ARRAY['lms_owner', 'lms_app', 'lms_platform']) n WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = n) \gexec
ALTER ROLE lms_owner LOGIN PASSWORD '$(password lms_owner)' NOSUPERUSER NOBYPASSRLS;
ALTER ROLE lms_app LOGIN PASSWORD '$(password lms_app)' NOSUPERUSER NOBYPASSRLS;
ALTER ROLE lms_platform LOGIN PASSWORD '$(password lms_platform)' NOSUPERUSER NOBYPASSRLS;
SELECT 'CREATE DATABASE lms OWNER lms_owner' WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'lms') \gexec
REVOKE CONNECT ON DATABASE lms FROM PUBLIC;
GRANT CONNECT ON DATABASE lms TO lms_app, lms_platform;
X
db -d lms -c "ALTER SCHEMA public OWNER TO lms_owner" -c "SET client_min_messages = warning" -c "CREATE EXTENSION IF NOT EXISTS btree_gist"

# Build, with low priority so that the other projects stay fast
as_user() { runuser -u "$APP_USER" -- env HOME="$(getent passwd "$APP_USER" | cut -d: -f6)" NEXT_TELEMETRY_DISABLED=1 nice -n 15 "$@"; }
as_user npm ci -w @lms/api -w @lms/web -w @lms/shared --include-workspace-root --include=dev --no-audit --no-fund
(cd apps/api && as_user npx prisma generate)
(cd apps/web && as_user npx next build)
(cd apps/api && as_user npx prisma migrate deploy && as_user bash -c 'set -a; . ../../.env; exec node --import tsx scripts/prepare-jobs.ts')

service() { # name, folder, memory, command, one more setting
  cat > "/etc/systemd/system/lms-$1.service" <<X
[Unit]
Description=Driving school system: $1
After=network-online.target postgresql.service
Wants=network-online.target

[Service]
User=$APP_USER
WorkingDirectory=$APP/apps/$2
EnvironmentFile=$APP/.env
${5:-}
ExecStart=$NODE $4
Restart=always
RestartSec=3
# A problem here cannot take the other projects down
MemoryMax=$3
NoNewPrivileges=true
PrivateTmp=true
ProtectHome=true
ProtectSystem=strict
ReadWritePaths=$DATA /srv/sites -$APP/apps/web/.next

[Install]
WantedBy=multi-user.target
X
}
service api api 768M "--import tsx src/main.ts"
service worker api 768M "--import tsx src/worker.ts"
# "localhost" and not 127.0.0.1: otherwise Next.js behind HTTPS takes its own pages for another website (error 500).
# The option makes localhost mean 127.0.0.1, where Nginx looks.
service web web 768M "../../node_modules/next/dist/bin/next start -H localhost -p 3460" "Environment=NODE_OPTIONS=--dns-result-order=ipv4first"
systemctl daemon-reload
systemctl enable --quiet lms-api lms-worker lms-web
systemctl restart lms-api lms-worker lms-web
for _ in $(seq 30); do curl -fsS http://127.0.0.1:4300/health > /dev/null 2>&1 && break; sleep 2; done
curl -fsS http://127.0.0.1:4300/health > /dev/null || { echo "The API does not answer. Look: journalctl -u lms-api -n 50" >&2; exit 1; }
echo "Started. Nothing is public until Nginx is set up."
