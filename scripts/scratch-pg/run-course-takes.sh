#!/bin/sh
# Proves class-placement-by-course.sql on a THROWAWAY Postgres 16 (not Supabase, not the live project). Needs root.
#   sh scripts/scratch-pg/run-course-takes.sh
set -e
B=/usr/lib/postgresql/16/bin
HERE=$(cd "$(dirname "$0")" && pwd)
D=$(mktemp -d /tmp/pnscratch.XXXXXX); chmod 777 "$D"; mkdir "$D/data"; chown postgres "$D/data"
PG="runuser -u postgres --"
$PG $B/initdb -D "$D/data" -A trust >/dev/null
$PG $B/pg_ctl -D "$D/data" -o "-p 5557 -k $D -c listen_addresses=''" -l "$D/pg.log" -w start >/dev/null
trap '$PG $B/pg_ctl -D "$D/data" -m fast stop >/dev/null; rm -rf "$D"' EXIT
cp "$HERE/course_takes_tests.sql" "$HERE/../sql/class-placement-by-course.sql" "$D/"; chmod 644 "$D"/*.sql
$PG $B/psql -h "$D" -p 5557 -d postgres -v ON_ERROR_STOP=1 -q -v s="$D/class-placement-by-course.sql" -f "$D/course_takes_tests.sql" 2>&1 | grep -E "NOTICE:  ok|ERROR|FAIL"
