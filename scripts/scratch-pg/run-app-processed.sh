#!/bin/sh
# Proves application-processed-1-rule.sql and -2-backfill.sql on a THROWAWAY Postgres 16 (not Supabase, not the live project). Needs root.
#   sh scripts/scratch-pg/run-app-processed.sh
set -e
B=/usr/lib/postgresql/16/bin
HERE=$(cd "$(dirname "$0")" && pwd)
SQL="$HERE/../sql"
D=$(mktemp -d /tmp/apscratch.XXXXXX); chmod 777 "$D"; mkdir "$D/data"; chown postgres "$D/data"
PG="runuser -u postgres --"
$PG $B/initdb -D "$D/data" -A trust >/dev/null
$PG $B/pg_ctl -D "$D/data" -o "-p 5545 -k $D -c listen_addresses=''" -l "$D/pg.log" -w start >/dev/null
trap '$PG $B/pg_ctl -D "$D/data" -m fast stop >/dev/null; rm -rf "$D"' EXIT
for f in stub.sql app_processed_tests.sql; do cp "$HERE/$f" "$D/"; done
for f in application-processed-1-rule application-processed-2-backfill application-processed-3-review-read-only; do cp "$SQL/$f.sql" "$D/"; done
chmod 644 "$D"/*.sql
PSQL="$PG $B/psql -h $D -p 5545 -v ON_ERROR_STOP=1 -q"
$PSQL -d postgres -c "create database scratch" >/dev/null
$PSQL -d scratch -f "$D/stub.sql" >/dev/null
$PSQL -d scratch -v rule="$D/application-processed-1-rule.sql" -v fill="$D/application-processed-2-backfill.sql" -v review="$D/application-processed-3-review-read-only.sql" -f "$D/app_processed_tests.sql" 2>&1 | grep -E "ok |ERROR|exception" || true
