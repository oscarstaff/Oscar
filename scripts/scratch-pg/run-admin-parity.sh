#!/bin/sh
# Proves yatra-admin-parity.sql on a THROWAWAY Postgres 16 (not Supabase, not the live project). Same setup as run.sh, then
# admin_parity_stub.sql, then yatra-admin-parity.sql twice (the second run must change nothing), then admin_parity_tests.py.
#   sh scripts/scratch-pg/run-admin-parity.sh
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
cp "$HERE/admin_parity_stub.sql" "$SQL/yatra-admin-parity.sql" "$PT_DIR/"; chmod 644 "$PT_DIR"/*.sql
$PSQL -d scratch -f "$PT_DIR/admin_parity_stub.sql" >/dev/null
$PSQL -d scratch -f "$PT_DIR/yatra-admin-parity.sql"
SKIPPED=$($PSQL -d scratch -f "$PT_DIR/yatra-admin-parity.sql" 2>&1 | grep -c "already changed, skipped" || true)
[ "$SKIPPED" = 11 ] || { echo "FAIL second run skipped $SKIPPED of 11"; exit 1; }
echo "ok  second run changed nothing (11 skipped)"
python3 -I "$HERE/admin_parity_tests.py"
