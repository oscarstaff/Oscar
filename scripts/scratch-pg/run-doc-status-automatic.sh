#!/bin/sh
# Proves doc-status-automatic.sql on a THROWAWAY Postgres 16 (not Supabase, not the live project). Needs root.
#   sh scripts/scratch-pg/run-doc-status-automatic.sh
set -e
B=/usr/lib/postgresql/16/bin
HERE=$(cd "$(dirname "$0")" && pwd)
D=$(mktemp -d /tmp/dtscratch.XXXXXX); chmod 777 "$D"; mkdir "$D/data"; chown postgres "$D/data"
PG="runuser -u postgres --"
$PG $B/initdb -D "$D/data" -A trust >/dev/null
$PG $B/pg_ctl -D "$D/data" -o "-p 5587 -k $D -c listen_addresses=''" -l "$D/pg.log" -w start >/dev/null
trap '$PG $B/pg_ctl -D "$D/data" -m fast stop >/dev/null; rm -rf "$D"' EXIT
cp "$HERE/doc_status_automatic_tests.sql" "$HERE/../sql/doc-status-automatic.sql" "$D/"; chmod 644 "$D"/*.sql
$PG $B/psql -h "$D" -p 5587 -d postgres -v ON_ERROR_STOP=1 -q -v rule="$D/doc-status-automatic.sql" -f "$D/doc_status_automatic_tests.sql" > "$D/out" 2>&1 && ok=1 || ok=0
grep -oE "NOTICE:  ok .*|ERROR.*" "$D/out" || true
[ $ok = 1 ] || { tail -5 "$D/out"; exit 1; }
