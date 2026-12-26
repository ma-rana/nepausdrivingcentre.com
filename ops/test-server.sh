#!/usr/bin/env bash
# For the automatic tests only: installs on a fresh Ubuntu 24.04 with its own PostgreSQL and Nginx, like the real server.
set -Eeuo pipefail
cd "$(dirname "$0")/.."
[ -z "${CI:-}" ] && { echo "Only for CI: it installs services" >&2; exit 1; }
# GitHub shows annotations without a login, so the reason for a failure can be read there.
LOG=$(mktemp); exec > >(tee "$LOG") 2>&1
report() {
  trap - ERR; set +eu +o pipefail # the report itself must never stop early
  { echo "FAILED at line $1: $2"; grep -vE "Mapped|RoutesResolver" "$LOG" | tail -n 15; echo "--- services"; sudo journalctl -u lms-api -u lms-worker -u lms-web -n 400 --no-pager -o cat | grep -vE "Mapped|RoutesResolver|InstanceLoader" | tail -n 12; echo "--- nginx"; sudo journalctl -u nginx -n 8 --no-pager -o cat; } 2>&1 | cut -c1-200 > /tmp/why
  sleep 1; echo; echo "::error::$(tail -c 3500 /tmp/why | sed ':a;N;$!ba;s/%/%25/g;s/\r//g;s/\n/%0A/g')"
  sleep 1; exit 1
}
trap 'report $LINENO "$BASH_COMMAND"' ERR
sudo systemctl start postgresql
for tool in node npm npx; do sudo ln -sf "$(command -v $tool)" /usr/local/bin/$tool; done
APP=/var/www/nepausdrivingcentre.com; sudo mkdir -p /var/www; sudo cp -r . $APP
if sudo bash $APP/ops/install.sh; then echo "it must ask for a user"; false; fi; [ ! -f $APP/.env ]
sudo APP_USER=nadc PLATFORM_DOMAIN=example.test EMAIL_FROM=no-reply@example.test RESEND_API_KEY=not-a-real-key bash $APP/ops/install.sh
before=$(sudo sha256sum $APP/.env)
sudo bash $APP/ops/install.sh # a second time must work, and keep the secrets
[ "$before" = "$(sudo sha256sum $APP/.env)" ]; [ "$(sudo stat -c '%a %U %G' $APP/.env)" = "640 root nadc" ]; echo "ok secrets kept"

ok() { for _ in $(seq "$2"); do curl -fsS "$1" "${@:3}" > /dev/null 2>&1 && { echo "ok $1"; return; }; sleep 2; done; echo "NOT OK $1"; curl -sS "$1" "${@:3}" | head -c 400 || true; echo " (status $(curl -s -o /dev/null -w '%{http_code}' "$1" "${@:3}" || true))"; return 1; }
ok http://127.0.0.1:4300/health/worker 60 # its first job comes within a minute
# Only this server may reach the ports directly
[ "$(ss -Hltn | awk '$4 ~ /:(3460|4300)$/ {print $4}' | sort | tr '\n' ' ')" = "127.0.0.1:3460 127.0.0.1:4300 " ]; echo "ok ports are private"
[ "$(ps -o user= -p "$(systemctl show -p MainPID --value lms-api)")" = nadc ]; sudo -u nadc git -C $APP status > /dev/null; echo "ok runs as its own user"
sudo -u postgres psql -XAtqc "CREATE ROLE other_project LOGIN PASSWORD 'x'"
if PGPASSWORD=x psql -h 127.0.0.1 -U other_project lms -c 'SELECT 1' > /dev/null 2>&1; then echo "another project can open our database"; false; fi; echo "ok database is private"

# Nginx with the real files and an invented certificate
for name in lms-platform lms-nepaus-portals nepausdrivingcentre.com; do sudo mkdir -p /etc/letsencrypt/live/$name; sudo openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=test -keyout /etc/letsencrypt/live/$name/privkey.pem -out /etc/letsencrypt/live/$name/fullchain.pem 2> /dev/null; done
sudo cp ops/nginx.platform.conf /etc/nginx/conf.d/a.conf; sudo cp ops/nginx.school.conf /etc/nginx/conf.d/b.conf; sudo cp ops/nginx.site.conf /etc/nginx/conf.d/c.conf
sudo systemctl stop apache2 2> /dev/null || true # GitHub's machine brings its own web server
echo "ports 80 and 443: $(sudo ss -Hltnp | awk '$4 ~ /:(80|443)$/ {print $4, $6}' | tr '\n' ' ')"
sudo nginx -t; sudo systemctl restart nginx
ok https://api.nadc.topsolves.com/health 10 -k --resolve api.nadc.topsolves.com:443:127.0.0.1
ok https://portal.nepausdrivingcentre.com/login 10 -k --resolve portal.nepausdrivingcentre.com:443:127.0.0.1

# A school, the services after a restart, and a backup
(cd $APP && sudo -u nadc npm run create-school -w @lms/api -- --name "Test School" --subdomain nadc --owner-name "Test Owner" --owner-email owner@example.test --invoice-prefix TEST) | grep "School id" > /dev/null; echo "ok school"
(cd $APP && sudo -u nadc npm run school-domain -w @lms/api -- nadc nepausdrivingcentre.com) | grep "portal.nepausdrivingcentre.com" > /dev/null; echo "ok own domain"
# The wrong password proves that the portal's address finds the school
[ "$(curl -s -o /dev/null -w '%{http_code}' -H 'content-type: application/json' -d '{"school":{"host":"portal.nepausdrivingcentre.com"},"audience":"OWNER_PORTAL","email":"x@example.test","password":"not-the-password"}' http://127.0.0.1:4300/auth/login)" = 401 ]; echo "ok own domain finds the school"
sudo gpg --batch --quiet --passphrase '' --quick-gen-key backup@example.test
sudo BACKUP_KEY=backup@example.test bash $APP/ops/backup.sh; [ "$(sudo ls /var/backups/lms | wc -l)" = 2 ]; [ "$(sudo -u postgres psql -XAt lms -c "SELECT count(*) FROM webhook_events WHERE provider = 'backup'")" = 1 ]; echo "ok backup"
