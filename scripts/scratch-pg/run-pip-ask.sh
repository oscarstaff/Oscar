#!/bin/sh
# Proves pip-ask.sql on a THROWAWAY Postgres 16 (not Supabase, not the live project). Needs root.
#   sh scripts/scratch-pg/run-pip-ask.sh
set -e
B=/usr/lib/postgresql/16/bin
HERE=$(cd "$(dirname "$0")" && pwd)
D=$(mktemp -d /tmp/pipscratch.XXXXXX); chmod 777 "$D"; mkdir "$D/data"; chown postgres "$D/data"
PG="runuser -u postgres --"
$PG $B/initdb -D "$D/data" -A trust >/dev/null
$PG $B/pg_ctl -D "$D/data" -o "-p 5553 -k $D -c listen_addresses=''" -l "$D/pg.log" -w start >/dev/null
trap '$PG $B/pg_ctl -D "$D/data" -m fast stop >/dev/null; rm -rf "$D"' EXIT
cp "$HERE/pip_ask_tests.sql" "$HERE/../sql/pip-ask.sql" "$D/"
sed -n 's/^-- ROLLBACK[^:]*: //p' "$HERE/../sql/pip-ask.sql" > "$D/rollback.sql"   # the commented rollback, run for real at the end
chmod 644 "$D"/*.sql
PSQL="$PG $B/psql -h $D -p 5553 -d postgres -v ON_ERROR_STOP=1 -q"
# Supabase gives anon and authenticated everything on new tables and functions by default, so the stub does too
$PSQL -c "create role anon; create role authenticated; grant usage on schema public to anon, authenticated; alter default privileges in schema public grant all on tables to anon, authenticated; alter default privileges in schema public grant execute on functions to anon, authenticated;
  create schema auth; grant usage on schema auth to anon, authenticated; create function auth.uid() returns uuid language sql stable as \$\$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid \$\$;
  create function public.nex_open() returns boolean language sql stable as \$\$ select current_setting('t.open', true) = 'on' \$\$; create function public.nex_admin_ok() returns boolean language sql stable as \$\$ select current_setting('t.admin', true) = 'on' \$\$;"
$PSQL -f "$D/pip-ask.sql"; $PSQL -f "$D/pip-ask.sql" >/dev/null 2>&1; echo "ok runs twice"
$PSQL -f "$D/pip_ask_tests.sql" > "$D/out" 2>&1 && ok=1 || ok=0
grep -oE "NOTICE:  ok .*|ERROR.*" "$D/out" || true
[ $ok = 1 ] || { tail -5 "$D/out"; exit 1; }
# at the same moment: $1 connections, one question each; $2 = same (one person) or each (a person each)
ask() { i=0; pids=; while [ $i -lt "$1" ]; do i=$((i + 1)); [ "$2" = same ] && u=1 || u=$i
  $PSQL -Atc "select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-' || lpad('$u', 12, '0'), false), set_config('t.open', 'on', false); set role authenticated; select 'got ' || public.nex_pip_take();" > "$D/p$i" 2>&1 & pids="$pids $!"; done; for p in $pids; do wait $p || true; done; cat "$D"/p* | grep -c "got $3" || true; rm -f "$D"/p*; }
is() { [ "$2" = "$3" ] || { echo "ERROR $1: got $2, wanted $3"; exit 1; }; echo "ok $1"; }
is "12 at once from one person: 5 get through" "$(ask 12 same ok)" 5
DAY="(now() at time zone 'Australia/Sydney')::date"
$PSQL -c "truncate public.nex_pip_usage; insert into public.nex_pip_usage (user_id, day, n) values ('00000000-0000-0000-0000-000000000001', $DAY, 28)"
is "28 asked, 12 at once: 2 get through" "$(ask 12 same ok)" 2
$PSQL -c "truncate public.nex_pip_usage; insert into public.nex_pip_usage (user_id, day, n) values (gen_random_uuid(), $DAY, 297)"
is "297 asked by all, 12 people at once: 3 get through" "$(ask 12 each ok)" 3
is "the count is exactly 300" "$($PSQL -Atc "select sum(n) from public.nex_pip_usage")" 300
$PSQL -f "$D/rollback.sql"; is "rollback" "$($PSQL -Atc "select (select count(*) from pg_class where relname like 'nex_pip%') + (select count(*) from pg_proc where proname like 'nex_pip%')")" 0
