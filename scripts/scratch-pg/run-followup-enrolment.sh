#!/bin/sh
# Proves followup-per-enrolment.sql, its step F and its rollback on a THROWAWAY Postgres 16 (not Supabase, not the live project). Needs Postgres 16 in /usr/lib/postgresql/16/bin and root.
#   sh scripts/scratch-pg/run-followup-enrolment.sh
# Loads followup_enrolment_stub.sql and today's functions, adds old data, runs the change twice, then followup_enrolment_tests.py (which also runs step F and the rollback).
set -e
B=/usr/lib/postgresql/16/bin
HERE=$(cd "$(dirname "$0")" && pwd)
SQL="$HERE/../sql"
export PT_DIR=$(mktemp -d /tmp/fpescratch.XXXXXX)
export PT_SQL="$SQL"
chmod 777 "$PT_DIR"; mkdir "$PT_DIR/data"; chown postgres "$PT_DIR/data"
PG="runuser -u postgres --"
$PG $B/initdb -D "$PT_DIR/data" -A trust >/dev/null
$PG $B/pg_ctl -D "$PT_DIR/data" -o "-p 5548 -k $PT_DIR -c listen_addresses=''" -l "$PT_DIR/pg.log" -w start >/dev/null
trap '$PG $B/pg_ctl -D "$PT_DIR/data" -m fast stop >/dev/null; rm -rf "$PT_DIR"' EXIT
PSQL="$PG $B/psql -h $PT_DIR -p 5548 -v ON_ERROR_STOP=1 -q"
$PSQL -d postgres -c "create database scratch" >/dev/null
for f in followup-per-enrolment followup-per-enrolment-rollback; do python3 -I "$HERE/strip_hours_guard.py" "$SQL/$f.sql" "$PT_DIR/$f.sql"; done
cp "$HERE/followup_enrolment_stub.sql" "$HERE/followup_enrolment_triggers.sql" "$SQL/followup-per-enrolment-2-close-stopped.sql" "$PT_DIR/"; chmod 644 "$PT_DIR"/*.sql
export PT_PSQL="$PSQL -d scratch"
python3 -I "$HERE/followup_enrolment_tests.py"
