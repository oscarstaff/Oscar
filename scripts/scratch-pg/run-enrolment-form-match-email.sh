#!/bin/sh
# Proves enrolment-form-match-email.sql on a THROWAWAY Postgres 16 (not Supabase, not the live project). Needs root.
#   sh scripts/scratch-pg/run-enrolment-form-match-email.sh
set -e
B=/usr/lib/postgresql/16/bin
HERE=$(cd "$(dirname "$0")" && pwd)
D=$(mktemp -d /tmp/pnscratch.XXXXXX); chmod 777 "$D"; mkdir "$D/data"; chown postgres "$D/data"
PG="runuser -u postgres --"
$PG $B/initdb -D "$D/data" -A trust >/dev/null
$PG $B/pg_ctl -D "$D/data" -o "-p 5554 -k $D -c listen_addresses=''" -l "$D/pg.log" -w start >/dev/null
trap '$PG $B/pg_ctl -D "$D/data" -m fast stop >/dev/null; rm -rf "$D"' EXIT
cp "$HERE/enrolment_form_match_email_tests.sql" "$HERE/../sql/enrolment-form-match-email.sql" "$HERE/../sql/enrolment-form-link-by-hand.sql" "$HERE/../sql/enrolment-form-course-refresh.sql" "$D/"; chmod 644 "$D"/*.sql
$PG $B/psql -h "$D" -p 5554 -d postgres -v ON_ERROR_STOP=1 -q -v rule="$D/enrolment-form-match-email.sql" -v course="$D/enrolment-form-course-refresh.sql" -v hand="$D/enrolment-form-link-by-hand.sql" -f "$D/enrolment_form_match_email_tests.sql" 2>&1 | grep -E "NOTICE:  ok|ERROR|FAIL"
