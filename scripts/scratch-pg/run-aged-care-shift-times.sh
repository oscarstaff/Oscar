#!/bin/sh
# Proves aged-care-shift-times.sql on a THROWAWAY Postgres 16 (not Supabase, not the live project). Needs root.
#   sh scripts/scratch-pg/run-aged-care-shift-times.sh
# Every aged-care-recur check runs again on top of the new version, then the new columns are checked.
set -e
B=/usr/lib/postgresql/16/bin
HERE=$(cd "$(dirname "$0")" && pwd)
D=$(mktemp -d /tmp/shiftscratch.XXXXXX); chmod 777 "$D"; mkdir "$D/data"; chown postgres "$D/data"
PG="runuser -u postgres --"
$PG $B/initdb -D "$D/data" -A trust >/dev/null
$PG $B/pg_ctl -D "$D/data" -o "-p 5553 -k $D -c listen_addresses=''" -l "$D/pg.log" -w start >/dev/null
trap '$PG $B/pg_ctl -D "$D/data" -m fast stop >/dev/null; rm -rf "$D"' EXIT
cat "$HERE/../sql/aged-care-recur.sql" "$HERE/../sql/aged-care-shift-times.sql" "$HERE/../sql/aged-care-shift-times.sql" > "$D/rule.sql"
cp "$HERE/aged_care_recur_tests.sql" "$HERE/aged_care_shift_times_tests.sql" "$D/"; chmod 644 "$D"/*.sql
PSQL="$PG $B/psql -h $D -p 5553 -d postgres -v ON_ERROR_STOP=1 -q"
$PSQL -v rule="$D/rule.sql" -f "$D/aged_care_recur_tests.sql" -f "$D/aged_care_shift_times_tests.sql" > "$D/out" 2>&1 && ok=1 || ok=0
grep -oE "NOTICE:  ok .*|ERROR.*" "$D/out" || true
[ $ok = 1 ] || { tail -5 "$D/out"; exit 1; }
