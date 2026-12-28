#!/bin/sh
# Proves scripts/sql/own-code-check.sql on a THROWAWAY Postgres 16 (not Supabase, not the live project). Needs root.
#   sh scripts/scratch-pg/run-own-code-check.sh
set -e
B=/usr/lib/postgresql/16/bin
HERE=$(cd "$(dirname "$0")" && pwd)
D=$(mktemp -d /tmp/pnscratch.XXXXXX); chmod 777 "$D"; mkdir "$D/data"; chown postgres "$D/data"
PG="runuser -u postgres --"
$PG $B/initdb -D "$D/data" -A trust >/dev/null
$PG $B/pg_ctl -D "$D/data" -o "-p 5557 -k $D -c listen_addresses=''" -l "$D/pg.log" -w start >/dev/null
trap '$PG $B/pg_ctl -D "$D/data" -m fast stop >/dev/null; rm -rf "$D"' EXIT
cp "$HERE/own_code_check_tests.sql" "$HERE/../sql/own-code-check.sql" "$D/"; chmod 644 "$D"/*.sql
$PG $B/psql -h "$D" -p 5557 -d postgres -v ON_ERROR_STOP=1 -q -v chk="$D/own-code-check.sql" -f "$D/own_code_check_tests.sql" 2>&1 | grep -E "NOTICE:  ok|ERROR|FAIL"
