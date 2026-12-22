#!/bin/sh
# Proves shared-status-0, -1, -2 and -rollback.sql on a THROWAWAY Postgres 16 (not Supabase, not the live project). Needs root.
# The functions being replaced, and the ones they work with, are the real live bodies (shared_status_live.sql); the rest are small stand-ins.
#   sh scripts/scratch-pg/run-shared-status.sh
set -e
B=/usr/lib/postgresql/16/bin
HERE=$(cd "$(dirname "$0")" && pwd)
D=$(mktemp -d /tmp/ssscratch.XXXXXX); chmod 777 "$D"; mkdir "$D/data"; chown postgres "$D/data"
PG="runuser -u postgres --"
$PG $B/initdb -D "$D/data" -A trust >/dev/null
$PG $B/pg_ctl -D "$D/data" -o "-p 5557 -k $D -c listen_addresses=''" -l "$D/pg.log" -w start >/dev/null
trap '$PG $B/pg_ctl -D "$D/data" -m fast stop >/dev/null; rm -rf "$D"' EXIT
cp "$HERE/shared_status_tests.sql" "$HERE/shared_status_live.sql" "$HERE/../sql/"shared-status-*.sql "$D/"; chmod 644 "$D"/*.sql
$PG $B/psql -h "$D" -p 5557 -d postgres -v ON_ERROR_STOP=1 -q -v sock="$D" -v live="$D/shared_status_live.sql" -v look="$D/shared-status-0-read-only.sql" -v logic="$D/shared-status-1-logic.sql" \
  -v retire="$D/shared-status-2-retire.sql" -v undo="$D/shared-status-rollback.sql" -f "$D/shared_status_tests.sql" > "$D/out" 2>&1 && ok=1 || ok=0
grep -oE "NOTICE:  ok .*" "$D/out" || true   # the refusals that are tested print errors on purpose, so errors are shown only when the run stops
[ $ok = 1 ] || { grep -E "ERROR" "$D/out" | tail -3; tail -8 "$D/out"; exit 1; }
