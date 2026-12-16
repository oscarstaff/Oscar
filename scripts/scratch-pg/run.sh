#!/bin/sh
# Proves the payment-transfer SQL on a THROWAWAY Postgres 16 (not Supabase, not the live project).
# Needs Postgres 16 in /usr/lib/postgresql/16/bin and root (it runs the server as the postgres user). Takes about a minute.
#   sh scripts/scratch-pg/run.sh
# It builds a stand-in for the few live tables and helpers (stub.sql), applies payment-moves-1, payment-moves-2, payment-transfer-1 and payment-transfer-2
# (with only the Sydney-hours check taken out, so it can run at any hour), then runs run_tests.py (requests, approve, decline, cancel, freeze, races, the $200 line).
set -e
B=/usr/lib/postgresql/16/bin
HERE=$(cd "$(dirname "$0")" && pwd)
SQL="$HERE/../sql"
export PT_DIR=$(mktemp -d /tmp/ptscratch.XXXXXX)
chmod 777 "$PT_DIR"; mkdir "$PT_DIR/data"; chown postgres "$PT_DIR/data"
PG="runuser -u postgres --"
$PG $B/initdb -D "$PT_DIR/data" -A trust >/dev/null
$PG $B/pg_ctl -D "$PT_DIR/data" -o "-p 5544 -k $PT_DIR -c listen_addresses=''" -l "$PT_DIR/pg.log" -w start >/dev/null
trap '$PG $B/pg_ctl -D "$PT_DIR/data" -m fast stop >/dev/null; rm -rf "$PT_DIR"' EXIT
PSQL="$PG $B/psql -h $PT_DIR -p 5544 -v ON_ERROR_STOP=1 -q"
$PSQL -d postgres -c "create database scratch" >/dev/null
$PSQL -d scratch -f "$HERE/stub.sql" >/dev/null
for f in payment-moves-1-schema payment-moves-2-logic payment-transfer-1-schema payment-transfer-2-logic; do
  python3 "$HERE/strip_hours_guard.py" "$SQL/$f.sql" "$PT_DIR/$f.sql"
  chmod 644 "$PT_DIR/$f.sql"
  $PSQL -d scratch -f "$PT_DIR/$f.sql" 2>&1 | grep -v NOTICE || true
done
python3 "$HERE/run_tests.py"
