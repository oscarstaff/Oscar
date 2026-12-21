#!/bin/sh
# Proves scripts/sql/staff-sign-name.sql on a THROWAWAY Postgres 16 (not Supabase, not the live project). Needs Postgres 16 in /usr/lib/postgresql/16/bin and root.
#   sh scripts/scratch-pg/run-sign-name.sh
# Checks staff_sign_name() against the same cases as scripts/test-signname.mjs (sign_name_cases.json), the column checks, and that it runs twice.
set -e
B=/usr/lib/postgresql/16/bin
HERE=$(cd "$(dirname "$0")" && pwd)
export PT_DIR=$(mktemp -d /tmp/snscratch.XXXXXX)
chmod 777 "$PT_DIR"; mkdir "$PT_DIR/data"; chown postgres "$PT_DIR/data"
PG="runuser -u postgres --"
$PG $B/initdb -D "$PT_DIR/data" -A trust >/dev/null
$PG $B/pg_ctl -D "$PT_DIR/data" -o "-p 5546 -k $PT_DIR -c listen_addresses=''" -l "$PT_DIR/pg.log" -w start >/dev/null
trap '$PG $B/pg_ctl -D "$PT_DIR/data" -m fast stop >/dev/null; rm -rf "$PT_DIR"' EXIT
PSQL="$PG $B/psql -h $PT_DIR -p 5546 -v ON_ERROR_STOP=1 -q"
$PSQL -d postgres -c "create database scratch" >/dev/null
cp "$HERE/sign_name_stub.sql" "$HERE/../sql/staff-sign-name.sql" "$HERE/sign_name_cases.json" "$PT_DIR/"; chmod 644 "$PT_DIR"/*.sql "$PT_DIR"/*.json
$PSQL -d scratch -f "$PT_DIR/sign_name_stub.sql" >/dev/null
$PSQL -d scratch -f "$PT_DIR/staff-sign-name.sql" >/dev/null
$PSQL -d scratch -f "$PT_DIR/staff-sign-name.sql" 2>&1 | grep -v NOTICE || true   # safe to run twice
PT_PSQL="$PSQL -d scratch" python3 -I "$HERE/sign_name_tests.py"
