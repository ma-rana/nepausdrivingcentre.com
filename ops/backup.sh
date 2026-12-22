#!/usr/bin/env bash
# Daily backup: dump, encrypt with the PUBLIC key, upload. The private key is never on the server.
# Cron: 15 17 * * * /srv/lms/ops/backup.sh   (17:15 UTC is night in both cities)
# Needs: BACKUP_KEY (gpg key id or email). BACKUP_UPLOAD is a command that gets the file's path, such as
#   BACKUP_UPLOAD='aws s3 cp --region ap-southeast-2 {} s3://<bucket>/daily/'
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
[ -f ops/backup.env ] && . ops/backup.env
: "${BACKUP_KEY:?Set BACKUP_KEY in ops/backup.env}"
DIR=${BACKUP_DIR:-/var/backups/lms}
DUMP=${BACKUP_DUMP:-docker compose -f ops/docker-compose.yml exec -T db pg_dump -U postgres -Fc lms}
mkdir -p "$DIR"
FILE="$DIR/lms-$(date -u +%Y%m%dT%H%M%SZ).dump.gpg"
trap 'rm -f "$FILE.part"' EXIT
$DUMP | gpg --batch --yes --trust-model always --encrypt --recipient "$BACKUP_KEY" --output "$FILE.part"
[ "$(wc -c < "$FILE.part")" -gt 10000 ] || { echo "The backup is too small" >&2; exit 1; }
mv "$FILE.part" "$FILE"
# Photos of sketches: the whole folder, encrypted in the same way.
PHOTOS="${FILE%.dump.gpg}.files.tar.gpg"
${BACKUP_FILES:-docker compose -f ops/docker-compose.yml exec -T api tar -C /files -cf - .} | gpg --batch --yes --trust-model always --encrypt --recipient "$BACKUP_KEY" --output "$PHOTOS"
for f in "$FILE" "$PHOTOS"; do
  if [ -n "${BACKUP_UPLOAD:-}" ]; then ${BACKUP_UPLOAD//\{\}/$f}; else echo "Not uploaded: BACKUP_UPLOAD is not set" >&2; fi
done
# Two days stay here. The storage keeps 14 daily and 6 monthly copies by its own rules.
find "$DIR" -name 'lms-*.gpg' -mtime +2 -delete
[ -z "${BACKUP_PING:-}" ] || curl -fsS -m 10 "$BACKUP_PING" > /dev/null # tells the outside service that it worked
echo "$FILE"
