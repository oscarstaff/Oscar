#!/bin/sh
# Proves course-checked.sql, course-document-lists.sql and welcome-email-per-course.sql on a THROWAWAY Postgres 16 (not Supabase, not the live project). Needs root.
#   sh scripts/scratch-pg/run-course-checked.sh
set -e
B=/usr/lib/postgresql/16/bin
HERE=$(cd "$(dirname "$0")" && pwd)
D=$(mktemp -d /tmp/pnscratch.XXXXXX); chmod 777 "$D"; mkdir "$D/data"; chown postgres "$D/data"
PG="runuser -u postgres --"
$PG $B/initdb -D "$D/data" -A trust >/dev/null
$PG $B/pg_ctl -D "$D/data" -o "-p 5557 -k $D -c listen_addresses=''" -l "$D/pg.log" -w start >/dev/null
trap '$PG $B/pg_ctl -D "$D/data" -m fast stop >/dev/null; rm -rf "$D"' EXIT
cp "$HERE/course_checked_tests.sql" "$HERE/../sql/course-checked.sql" "$HERE/../sql/course-document-lists.sql" "$HERE/../sql/welcome-email-per-course.sql" "$D/"; chmod 644 "$D"/*.sql
$PG $B/psql -h "$D" -p 5557 -d postgres -v ON_ERROR_STOP=1 -q -v chk="$D/course-checked.sql" -v docs="$D/course-document-lists.sql" -v tpl="$D/welcome-email-per-course.sql" -f "$D/course_checked_tests.sql" 2>&1 | grep -E "NOTICE:  ok|ERROR|FAIL"
