#!/bin/sh
# Proves usi-check.sql on a THROWAWAY Postgres 16 (not Supabase, not the live project). Needs root.
#   sh scripts/scratch-pg/run-usi-check.sh
set -e
B=/usr/lib/postgresql/16/bin
HERE=$(cd "$(dirname "$0")" && pwd)
D=$(mktemp -d /tmp/usiscratch.XXXXXX); chmod 777 "$D"; mkdir "$D/data"; chown postgres "$D/data"
PG="runuser -u postgres --"
$PG $B/initdb -D "$D/data" -A trust >/dev/null
$PG $B/pg_ctl -D "$D/data" -o "-p 5567 -k $D -c listen_addresses=''" -l "$D/pg.log" -w start >/dev/null
trap '$PG $B/pg_ctl -D "$D/data" -m fast stop >/dev/null; rm -rf "$D"' EXIT
# the real form functions, cut out of their own files, so the re-tick rule is tested against them
{ sed -n '/^create or replace function public.nex_tick_enrolment_form/,/^end \$f\$;/p' "$HERE/../sql/welcome-email-enrolment-form.sql"
  sed -n '/^create or replace function public.nex_enrolment_form_intake/,/^end \$f\$;/p' "$HERE/../sql/welcome-email-enrolment-form.sql"
  sed -n '/^create or replace function public.nex_enrolment_form_on_enrol/,/^create trigger t_form_on_enrol/p' "$HERE/../sql/welcome-email-enrolment-form.sql"
  sed -n '/^create or replace function public.nex_enrolment_form_link/,/^end \$fn\$;/p' "$HERE/../sql/enrolment-form-backfill-and-relink.sql"; } > "$D/form.sql"
cp "$HERE/usi_check_tests.sql" "$HERE/../sql/usi-check.sql" "$HERE/../sql/document-states.sql" "$D/"; chmod 644 "$D"/*.sql
$PG $B/psql -h "$D" -p 5567 -d postgres -v ON_ERROR_STOP=1 -q -v rule="$D/usi-check.sql" -v states="$D/document-states.sql" -v form="$D/form.sql" -f "$D/usi_check_tests.sql" > "$D/out" 2>&1 && ok=1 || ok=0
grep -oE "NOTICE:  ok .*|ERROR.*" "$D/out" || true
[ $ok = 1 ] || { tail -5 "$D/out"; exit 1; }
