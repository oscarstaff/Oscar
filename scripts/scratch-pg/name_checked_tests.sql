-- Checks for name-checked.sql (THROWAWAY Postgres only). Made-up people.
\set ON_ERROR_STOP 1
create role anon; create role authenticated;
create table nex_students (id uuid primary key, first_name text, last_name text, deleted_at timestamptz);
create function current_staff_name() returns text language sql as $$ select nullif(current_setting('t.me', true), '') $$; create function yatra_lock_ok() returns boolean language sql as $$ select coalesce(current_setting('t.lock', true), 'on') = 'on' $$;
create function nex_open() returns boolean language sql as $$ select coalesce(current_setting('t.open', true), 'on') = 'on' $$; create function nex_can_act() returns boolean language sql as $$ select coalesce(current_setting('t.act', true), 'on') = 'on' $$;
create function ok(n text, got text, want text) returns void language plpgsql as $$ begin if got is distinct from want then raise exception 'FAIL %: got "%" wanted "%"', n, got, want; end if; raise notice 'ok %', n; end $$;
insert into nex_students values ('00000000-0000-0000-0000-000000000001', 'Robin Kay', 'Sample', null), ('00000000-0000-0000-0000-000000000002', 'Solo', null, null), ('00000000-0000-0000-0000-000000000003', 'Gone', 'Sample', now());
\i :s
\i :s
grant usage on schema public to authenticated, anon;
create function try(i int, t text, o text) returns text language plpgsql as $$ declare r jsonb; begin r := nex_name_ok(('00000000-0000-0000-0000-00000000000' || i)::uuid, t, o); return r->>'checked_by' || '|' || (r->>'said') || '|' || (r->>'ours'); exception when others then return sqlerrm; end $$;
set role authenticated;
select ok('signed out', try(1, 'Robin Sample', 'Robin Kay Sample'), 'You cannot change this right now.'); set t.me = 'Test Staff';
select ok('saved with who and both names', try(1, ' Robin Sample ', 'Robin Kay Sample'), 'Test Staff|Robin Sample|Robin Kay Sample');
select ok('one name only', try(2, 'Solo X', 'Solo'), 'Test Staff|Solo X|Solo');
set t.me = 'Bee Staff'; select ok('checked again: still one row each', try(1, 'Robyn Sample', 'Robin Kay Sample') || (select count(*) from nex_name_checks), 'Bee Staff|Robyn Sample|Robin Kay Sample2');
select ok('the name changed meanwhile', left(try(1, 'x', 'Robin Sample'), 30), 'The name in Yatra has changed '); select ok('no name sent', left(try(1, 'x', null), 30), 'The name in Yatra has changed '); select ok('nothing on the form', try(1, ' ', 'Robin Kay Sample'), 'There is no name on the form to check.');
select ok('no such person', try(9, 'x', 'x'), 'That person is not in Yatra any more.'); select ok('a deleted person', try(3, 'x', 'Gone Sample'), 'That person is not in Yatra any more.');
set t.act = 'off'; select ok('view-only', try(1, 'x', 'Robin Kay Sample'), 'You cannot change this right now.'); set t.act = 'on'; set t.open = 'off'; select ok('no Yatra access', try(1, 'x', 'Robin Kay Sample') || (select count(*) from nex_name_checks), 'You cannot change this right now.0'); set t.open = 'on';
set t.lock = 'off'; select ok('locked', try(1, 'x', 'Robin Kay Sample') || (select count(*) from nex_name_checks), 'Yatra is closed.0'); set t.lock = 'on';
do $$ begin update nex_name_checks set checked_by = 'x'; raise exception 'FAIL'; exception when insufficient_privilege then raise notice 'ok nobody writes the table directly'; end $$; do $$ begin insert into nex_name_checks values (gen_random_uuid(), 'a', 'b', 'c'); raise exception 'FAIL'; exception when insufficient_privilege then raise notice 'ok nor adds to it'; end $$;
reset role; select ok('signed-out visitors have nothing', has_table_privilege('anon', 'nex_name_checks', 'select')::text || has_function_privilege('anon', 'nex_name_ok(uuid,text,text)', 'execute')::text, 'falsefalse');
delete from nex_students where id = '00000000-0000-0000-0000-000000000001'; select ok('goes with the person', (select count(*) from nex_name_checks)::text, '1');
