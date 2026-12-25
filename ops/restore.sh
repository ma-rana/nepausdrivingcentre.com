#!/usr/bin/env bash
# ops/restore.sh <file.dump.gpg> <new database>: restores into a NEW, empty database and counts the rows.
# It never touches an existing database. Run it where the private key is, not on the live server.
set -euo pipefail
FILE=${1:?file} DB=${2:?new database name} URL=${RESTORE_URL:?Set RESTORE_URL to a superuser address, without the database name}
[ -s "$FILE" ] || { echo "There is no file $FILE. Nothing was changed." >&2; exit 1; }
[[ "$DB" =~ ^[a-z_]+$ ]] || { echo "Use small letters and _ in the name" >&2; exit 1; }
if [ "$(psql -XAt "$URL/postgres" -c "SELECT count(*) FROM pg_database WHERE datname = '$DB'")" != 0 ]; then echo "$DB already exists. Choose a new name." >&2; exit 1; fi
psql -XAtq "$URL/postgres" -c "CREATE DATABASE $DB"
gpg --batch --quiet --decrypt "$FILE" | pg_restore --exit-on-error --dbname "$URL/$DB"
for t in schools users students bookings credit_entries payments invoices audit_log; do echo "$t: $(psql -XAt "$URL/$DB" -c "SELECT count(*) FROM $t")"; done
echo "tables without school separation: $(psql -XAt "$URL/$DB" -c "SELECT count(*) FROM information_schema.columns c JOIN pg_class p ON p.relname = c.table_name WHERE c.table_schema = 'public' AND c.column_name = 'school_id' AND NOT p.relforcerowsecurity")"
