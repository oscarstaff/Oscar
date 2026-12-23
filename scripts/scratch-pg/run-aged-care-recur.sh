#!/bin/sh
# Proves aged-care-recur.sql on a THROWAWAY Postgres 16 (not Supabase, not the live project). Needs root.
#   sh scripts/scratch-pg/run-aged-care-recur.sh
set -e
B=/usr/lib/postgresql/16/bin
HERE=$(cd "$(dirname "$0")" && pwd)
D=$(mktemp -d /tmp/recscratch.XXXXXX); chmod 777 "$D"; mkdir "$D/data"; chown postgres "$D/data"
PG="runuser -u postgres --"
$PG $B/initdb -D "$D/data" -A trust >/dev/null
$PG $B/pg_ctl -D "$D/data" -o "-p 5552 -k $D -c listen_addresses=''" -l "$D/pg.log" -w start >/dev/null
trap '$PG $B/pg_ctl -D "$D/data" -m fast stop >/dev/null; rm -rf "$D"' EXIT
cp "$HERE/aged_care_recur_tests.sql" "$HERE/../sql/aged-care-recur.sql" "$D/"
sed -n 's/^--   //p' "$HERE/../sql/aged-care-recur.sql" | sed -n '/^begin; drop function/,/commit;$/p' > "$D/rollback.sql"   # the commented rollback, run for real at the end
chmod 644 "$D"/*.sql
PSQL="$PG $B/psql -h $D -p 5552 -d postgres -v ON_ERROR_STOP=1 -q"
$PSQL -v rule="$D/aged-care-recur.sql" -f "$D/aged_care_recur_tests.sql" > "$D/out" 2>&1 && ok=1 || ok=0
grep -oE "NOTICE:  ok .*|ERROR.*" "$D/out" || true
[ $ok = 1 ] || { tail -5 "$D/out"; exit 1; }
# two tabs at once: the first holds its lock for a second, the second waits and is refused
ROLL="set role authenticated; select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false); begin; select public.nex_aged_care_rollover('c0000000-0000-0000-0000-0000000000f2', public.day(20)); select pg_sleep(1); commit;"
( $PSQL -c "$ROLL" > "$D/one" 2>&1 || true ) & sleep 0.4; $PSQL -c "$ROLL" > "$D/two" 2>&1 || true; wait $!
[ "$(cat "$D/one" "$D/two" | grep -c 'already been started')" = 1 ] && [ "$($PSQL -Atc "select count(*) from public.nex_batch_facilities where facility_id = 'f0000000-0000-0000-0000-000000000002'")" = 2 ] || { echo "ERROR two tabs"; cat "$D/one" "$D/two"; exit 1; }
echo "ok two tabs at once make one card"
$PSQL -f "$D/rollback.sql" > "$D/out" 2>&1 && [ "$($PSQL -Atc "select count(*) from information_schema.columns where table_name = 'nex_batch_facilities' and column_name in ('recur_aged_care','created_by_uid','recur_snooze_until')")" = 0 ] || { echo "ERROR rollback"; cat "$D/out"; exit 1; }
echo "ok rollback"
