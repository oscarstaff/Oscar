#!/bin/sh
# Proves payment-duplicates.sql on a THROWAWAY Postgres 16 (not Supabase, not the live project). Needs root.
#   sh scripts/scratch-pg/run-payment-duplicates.sh
set -e
B=/usr/lib/postgresql/16/bin
HERE=$(cd "$(dirname "$0")" && pwd)
D=$(mktemp -d /tmp/pdscratch.XXXXXX); chmod 777 "$D"; mkdir "$D/data"; chown postgres "$D/data"
PG="runuser -u postgres --"
$PG $B/initdb -D "$D/data" -A trust >/dev/null
$PG $B/pg_ctl -D "$D/data" -o "-p 5575 -k $D -c listen_addresses=''" -l "$D/pg.log" -w start >/dev/null
trap '$PG $B/pg_ctl -D "$D/data" -m fast stop >/dev/null; rm -rf "$D"' EXIT
cp "$HERE/payment_duplicates_tests.sql" "$HERE/../sql/payment-duplicates.sql" "$D/"; chmod 644 "$D"/*.sql
$PG $B/psql -h "$D" -p 5575 -d postgres -v ON_ERROR_STOP=1 -q -v rule="$D/payment-duplicates.sql" -f "$D/payment_duplicates_tests.sql" > "$D/out" 2>&1 && ok=1 || ok=0
grep -oE "NOTICE:  ok .*|ERROR.*" "$D/out" || true
[ $ok = 1 ] || { tail -5 "$D/out"; exit 1; }
