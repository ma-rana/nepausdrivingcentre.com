#!/usr/bin/env bash
# Daily backup: dump, encrypt with the PUBLIC key, upload. The private key is never on the server.
# Cron: 15 17 * * * bash /var/www/<project>/ops/backup.sh, as root   (17:15 UTC is night in both cities)
# Settings in ops/backup.env (root only, mode 600):
#   BACKUP_KEY   gpg key id or email
#   B2_ENDPOINT, B2_BUCKET, B2_KEY_ID, B2_KEY   from ops/backup-bucket.mjs; the key can only add files
#   BACKUP_PING  optional: an address that is told when it worked
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
[ -f ops/backup.env ] && . ops/backup.env
: "${BACKUP_KEY:?Set BACKUP_KEY in ops/backup.env}"
# Sends one file with plain curl. The key goes in through stdin, so it is not visible in the list of processes.
b2() { # <file> <folder>
  printf 'user = "%s:%s"\n' "$B2_KEY_ID" "$B2_KEY" | curl -K - -fsS --retry 3 --connect-timeout 20 -o /dev/null -T "$1" \
    --aws-sigv4 "aws:amz:$(cut -d. -f2 <<< "$B2_ENDPOINT"):s3" -H "x-amz-content-sha256: $(sha256sum < "$1" | cut -d' ' -f1)" \
    -H "Content-MD5: $(openssl dgst -md5 -binary "$1" | base64)" "${B2_SCHEME:-https}://$B2_ENDPOINT/$B2_BUCKET/$2/$(basename "$1")"
}
DIR=${BACKUP_DIR:-/var/backups/lms}
DUMP=${BACKUP_DUMP:-runuser -u postgres -- pg_dump -Fc lms}
mkdir -p "$DIR"
FILE="$DIR/lms-$(date -u +%Y%m%dT%H%M%SZ).dump.gpg"
trap 'rm -f "$FILE.part"' EXIT
$DUMP | gpg --batch --yes --trust-model always --encrypt --recipient "$BACKUP_KEY" --output "$FILE.part"
[ "$(wc -c < "$FILE.part")" -gt 10000 ] || { echo "The backup is too small" >&2; exit 1; }
mv "$FILE.part" "$FILE"
# Photos of sketches: the whole folder, encrypted in the same way.
PHOTOS="${FILE%.dump.gpg}.files.tar.gpg"
${BACKUP_FILES:-tar -C $(sed -n s/^FILES_DIR=//p .env) -cf - .} | gpg --batch --yes --trust-model always --encrypt --recipient "$BACKUP_KEY" --output "$PHOTOS"
for f in "$FILE" "$PHOTOS"; do
  if [ -n "${B2_BUCKET:-}" ]; then
    b2 "$f" daily
    [ "${BACKUP_DAY:-$(date -u +%d)}" != 01 ] || b2 "$f" monthly
  elif [ -n "${BACKUP_UPLOAD:-}" ]; then ${BACKUP_UPLOAD//\{\}/$f}; else echo "Not uploaded: no storage in ops/backup.env" >&2; fi
done
# The service portal shows when the last good backup was. A problem with this note must not spoil the backup.
[ -n "${BACKUP_DUMP:-}" ] || runuser -u postgres -- psql -Xq lms -c "INSERT INTO webhook_events (id, provider, event_id) VALUES (gen_random_uuid(), 'backup', '$(basename "$FILE")')" || echo "The time of this backup was not noted" >&2
# Two days stay here. The storage keeps 14 daily and 6 monthly copies by its own rules.
find "$DIR" -name 'lms-*.gpg' -mtime +2 -delete
[ -z "${BACKUP_PING:-}" ] || curl -fsS -m 10 "$BACKUP_PING" > /dev/null # tells the outside service that it worked
echo "$FILE"
