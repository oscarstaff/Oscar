#!/bin/sh
# Proves lead-same-contact-guard-2.sql on a THROWAWAY Postgres 16 (not Supabase, not the live project). Fake names only.
# Needs Postgres 16 in /usr/lib/postgresql/16/bin and root (it runs the server as the postgres user).
#   sh scripts/scratch-pg/run-contact-guard.sh
set -e
B=/usr/lib/postgresql/16/bin
HERE=$(cd "$(dirname "$0")" && pwd)
export PT_DIR=$(mktemp -d /tmp/cgscratch.XXXXXX)
chmod 777 "$PT_DIR"; mkdir "$PT_DIR/data"; chown postgres "$PT_DIR/data"
PG="runuser -u postgres --"
$PG $B/initdb -D "$PT_DIR/data" -A trust >/dev/null
$PG $B/pg_ctl -D "$PT_DIR/data" -o "-p 5545 -k $PT_DIR -c listen_addresses=''" -l "$PT_DIR/pg.log" -w start >/dev/null
trap '$PG $B/pg_ctl -D "$PT_DIR/data" -m fast stop >/dev/null; rm -rf "$PT_DIR"' EXIT
PSQL="$PG $B/psql -h $PT_DIR -p 5545 -v ON_ERROR_STOP=1 -q"
$PSQL -d postgres -c "create database scratch" >/dev/null
$PSQL -d scratch -c "create role anon nologin; create role authenticated nologin;
  create table public.nex_students (id uuid primary key default gen_random_uuid(), first_name text, last_name text,
    email text, email2 text, phone text, phone2 text, note text, deleted_at timestamptz, created_at timestamptz default now());
  create index nex_students_email_idx on public.nex_students (lower(email));" >/dev/null
cp "$HERE/../sql/lead-same-contact-guard.sql" "$HERE/../sql/lead-same-contact-guard-2.sql" "$PT_DIR/"; chmod 644 "$PT_DIR"/*.sql
python3 "$HERE/contact_guard_tests.py"
