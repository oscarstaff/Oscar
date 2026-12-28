#!/bin/sh
# Proves payment-accounts-verified.sql on a THROWAWAY Postgres 16 (not Supabase, not the live project). Needs root.
#   sh scripts/scratch-pg/run-pay-accounts-verified.sh
set -e
B=/usr/lib/postgresql/16/bin
HERE=$(cd "$(dirname "$0")" && pwd)
D=$(mktemp -d /tmp/pnscratch.XXXXXX); chmod 777 "$D"; mkdir "$D/data"; chown postgres "$D/data"
PG="runuser -u postgres --"
$PG $B/initdb -D "$D/data" -A trust >/dev/null
$PG $B/pg_ctl -D "$D/data" -o "-p 5551 -k $D -c listen_addresses=''" -l "$D/pg.log" -w start >/dev/null
trap '$PG $B/pg_ctl -D "$D/data" -m fast stop >/dev/null; rm -rf "$D"' EXIT
cp "$HERE/pay_accounts_verified_tests.sql" "$HERE/../sql/payment-not-found.sql" "$HERE/../sql/payment-admin-cash-only.sql" "$HERE/../sql/payment-accounts-verified.sql" "$D/"; chmod 644 "$D"/*.sql
$PG $B/psql -h "$D" -p 5551 -d postgres -v ON_ERROR_STOP=1 -q -v base="$D/payment-not-found.sql" -v cash="$D/payment-admin-cash-only.sql" -v rule="$D/payment-accounts-verified.sql" -f "$D/pay_accounts_verified_tests.sql" 2>&1 | grep -E "NOTICE|ERROR|FAIL"
