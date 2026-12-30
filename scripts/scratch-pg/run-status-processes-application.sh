#!/bin/sh
# Proves status-processes-application.sql on a THROWAWAY Postgres 16 (not Supabase, not the live project). Needs root.
#   sh scripts/scratch-pg/run-status-processes-application.sh
set -e
B=/usr/lib/postgresql/16/bin
HERE=$(cd "$(dirname "$0")" && pwd)
D=$(mktemp -d /tmp/pnscratch.XXXXXX); chmod 777 "$D"; mkdir "$D/data"; chown postgres "$D/data"
PG="runuser -u postgres --"
$PG $B/initdb -D "$D/data" -A trust >/dev/null
$PG $B/pg_ctl -D "$D/data" -o "-p 5549 -k $D -c listen_addresses=''" -l "$D/pg.log" -w start >/dev/null
trap '$PG $B/pg_ctl -D "$D/data" -m fast stop >/dev/null; rm -rf "$D"' EXIT
cp "$HERE/status_processes_application_tests.sql" "$HERE/../sql/status-processes-application.sql" "$D/"; sed -n '/^create or replace function public.nex_enrol_docs_processed()/,/^end \$function\$;/p' "$HERE/../sql/shared-status-1-logic.sql" > "$D/docs.sql"; chmod 644 "$D"/*.sql
$PG $B/psql -h "$D" -p 5549 -d postgres -v ON_ERROR_STOP=1 -q -v rule="$D/status-processes-application.sql" -v docs="$D/docs.sql" -f "$D/status_processes_application_tests.sql" 2>&1 | grep -E "NOTICE|ERROR|FAIL"
