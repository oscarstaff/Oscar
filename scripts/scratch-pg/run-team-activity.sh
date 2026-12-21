#!/bin/sh
# Proves scripts/sql/team-activity.sql on a THROWAWAY Postgres 16 (not Supabase, not the live project). Needs Postgres 16 in /usr/lib/postgresql/16/bin and root.
#   sh scripts/scratch-pg/run-team-activity.sh
set -e
B=/usr/lib/postgresql/16/bin
HERE=$(cd "$(dirname "$0")" && pwd)
export PT_DIR=$(mktemp -d /tmp/tascratch.XXXXXX)
chmod 777 "$PT_DIR"; mkdir "$PT_DIR/data"; chown postgres "$PT_DIR/data"
PG="runuser -u postgres --"
$PG $B/initdb -D "$PT_DIR/data" -A trust >/dev/null
$PG $B/pg_ctl -D "$PT_DIR/data" -o "-p 5544 -k $PT_DIR -c listen_addresses=''" -l "$PT_DIR/pg.log" -w start >/dev/null
trap '$PG $B/pg_ctl -D "$PT_DIR/data" -m fast stop >/dev/null; rm -rf "$PT_DIR"' EXIT
PSQL="$PG $B/psql -h $PT_DIR -p 5544 -v ON_ERROR_STOP=1 -q"
$PSQL -d postgres -c "create database scratch" >/dev/null
cp "$HERE/team_activity_stub.sql" "$HERE/../sql/team-activity.sql" "$PT_DIR/"; chmod 644 "$PT_DIR"/*.sql
$PSQL -d scratch -f "$PT_DIR/team_activity_stub.sql" >/dev/null
$PSQL -d scratch -f "$PT_DIR/team-activity.sql" >/dev/null
$PSQL -d scratch -f "$PT_DIR/team-activity.sql" 2>&1 | grep -v NOTICE || true   # safe to run twice
python3 "$HERE/team_activity_tests.py"
