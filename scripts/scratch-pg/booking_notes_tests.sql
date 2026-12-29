-- Checks for booking-notes.sql (THROWAWAY Postgres only). Made-up data.
\set ON_ERROR_STOP 1
create role anon; create role authenticated; create table nex_class_bookings (id uuid primary key);
create function f(k text) returns boolean language sql as $$ select coalesce(nullif(current_setting('t.' || k, true), ''), 'on') = 'on' $$;
create function current_staff_name() returns text language sql as $$ select nullif(current_setting('t.me', true), '') $$; create function yatra_lock_ok() returns boolean language sql as $$ select f('lock') $$;
create function nex_open() returns boolean language sql as $$ select f('open') $$; create function is_current_user_yatra_admin() returns boolean language sql as $$ select coalesce(current_setting('t.admin', true), '') = 'on' $$;
create function nex_view_only_guard() returns trigger language plpgsql as $$ begin if not f('act') then raise exception 'view only'; end if; if tg_op = 'DELETE' then return old; end if; return new; end $$;
create function nex_guard_row() returns trigger language plpgsql as $$ begin new.created_by := current_staff_name(); return new; end $$;
create function nex_audit_row() returns trigger language plpgsql as $$ begin return null; end $$; create function nex_live_ping_fn() returns trigger language plpgsql as $$ begin return null; end $$;
create function ok(n text, got text, want text) returns void language plpgsql as $$ begin if got is distinct from want then raise exception 'FAIL %: got "%" wanted "%"', n, got, want; end if; raise notice 'ok %', n; end $$;
create function try(q text) returns text language plpgsql as $$ declare n int; begin execute q; get diagnostics n = row_count; return n::text; exception when others then return sqlstate; end $$;
insert into nex_class_bookings values ('00000000-0000-0000-0000-000000000001');
\i :s
\i :s
\set add 'insert into nex_booking_notes (booking_id, body, created_by) values (''00000000-0000-0000-0000-000000000001'', ''NA, texted'', ''Somebody Else'')'
set role authenticated; set t.me = 'Asha Sample';
select ok('add', try(:'add'), '1'); select ok('it is in the name of who wrote it', (select created_by from nex_booking_notes), 'Asha Sample');
select ok('no time from the browser', try('insert into nex_booking_notes (booking_id, body, created_at) values (''00000000-0000-0000-0000-000000000001'', ''x'', ''2020-01-01'')'), '42501');
select ok('no editing', try('update nex_booking_notes set body = ''x'''), '42501'); select ok('not empty', try('insert into nex_booking_notes (booking_id, body) values (''00000000-0000-0000-0000-000000000001'', ''  '')'), '23514');
set t.act = 'off'; select ok('view only', try(:'add'), 'P0001'); set t.act = 'on'; set t.open = 'off'; select ok('no Yatra access: cannot add', try(:'add'), '42501'); select ok('or read', (select count(*)::text from nex_booking_notes), '0'); set t.open = 'on';
set t.lock = 'off'; select ok('closed: cannot add', try(:'add'), '42501'); select ok('closed: cannot read', (select count(*)::text from nex_booking_notes), '0'); set t.lock = 'on';
set t.me = 'Ben Example'; select ok('not somebody else''s note', try('delete from nex_booking_notes'), '0'); set t.admin = 'on'; select ok('an admin can', try('delete from nex_booking_notes'), '1'); set t.admin = 'off'; select ok('add again', try(:'add'), '1'); select ok('your own', try('delete from nex_booking_notes'), '1');
reset role; select ok('signed-out visitors have nothing', has_table_privilege('anon', 'nex_booking_notes', 'select')::text || has_any_column_privilege('anon', 'nex_booking_notes', 'insert')::text, 'falsefalse');
