#!/bin/sh
# Proves lead-outside-sydney.sql on a THROWAWAY Postgres 16 (not Supabase, not the live project). Needs root.
#   sh scripts/scratch-pg/run-lead-outside-sydney.sh
set -e
B=/usr/lib/postgresql/16/bin
HERE=$(cd "$(dirname "$0")" && pwd)
D=$(mktemp -d /tmp/outscratch.XXXXXX); chmod 777 "$D"; mkdir "$D/data"; chown postgres "$D/data"
PG="runuser -u postgres --"
$PG $B/initdb -D "$D/data" -A trust >/dev/null
$PG $B/pg_ctl -D "$D/data" -o "-p 5567 -k $D -c listen_addresses=''" -l "$D/pg.log" -w start >/dev/null
trap '$PG $B/pg_ctl -D "$D/data" -m fast stop >/dev/null; rm -rf "$D"' EXIT
cp "$HERE/lead_outside_sydney_tests.sql" "$HERE/../sql/lead-outside-sydney.sql" "$D/"
sed -n 's/^--   \(begin; drop trigger.*commit;\)$/\1/p' "$HERE/../sql/lead-outside-sydney.sql" > "$D/rollback.sql"   # the commented rollback, run for real at the end
chmod 644 "$D"/*.sql
PSQL="$PG $B/psql -h $D -p 5567 -d postgres -v ON_ERROR_STOP=1 -q"
$PSQL -v rule="$D/lead-outside-sydney.sql" -f "$D/lead_outside_sydney_tests.sql" > "$D/out" 2>&1 && ok=1 || ok=0
grep -oE "NOTICE:  ok .*|ERROR.*" "$D/out" || true
[ $ok = 1 ] || { tail -5 "$D/out"; exit 1; }
$PSQL -f "$D/rollback.sql" && [ "$($PSQL -Atc "select count(*) from pg_proc where proname in ('nex_outside_sydney','nex_details_zone')")" = 0 ] || { echo "ERROR rollback"; exit 1; }
echo "ok rollback"
