-- Scratch checks for staff-hr-files.sql (THROWAWAY Postgres only). Made-up people.
\set ON_ERROR_STOP 1
create role anon; create role authenticated; create role service_role bypassrls; create schema auth; grant usage on schema public, auth to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated; alter default privileges in schema public grant execute on functions to anon, authenticated;
create function public.current_staff_name() returns text language sql stable as $$ select nullif(current_setting('t.who', true), '') $$;
create function public.is_current_user_hub_admin() returns boolean language sql stable as $$ select coalesce(current_setting('t.who', true), '') = 'Hub Admin' $$;
\i :rule
\i :rule
create function public.ok(n text, got text, want text) returns void language plpgsql as $$ begin if got is distinct from want then raise exception 'FAIL %: got "%" wanted "%"', n, got, want; end if; raise notice 'ok %', n; end $$;
create function public.err(q text) returns text language plpgsql as $$ begin execute q; return 'no error'; exception when others then return sqlstate; end $$;
set role authenticated; set t.who = 'Hub Admin';
insert into public.staff_hr_files (staff_name, start_date, emergency_phone, updated_by) values ('Asha Sample', '2025-01-01', '0400000000', 'Somebody Else');
insert into public.staff_hr_expiries (staff_name, kind, expires_on) values ('Asha Sample', 'visa', '2027-01-01');
select ok('a hub admin saves; the name on it is theirs, not what was sent', (select updated_by from public.staff_hr_files), 'Hub Admin');
insert into public.staff_hr_files (staff_name, notes) values ('Asha Sample', 'x') on conflict (staff_name) do update set notes = excluded.notes;
update public.staff_hr_expiries set expires_on = '2028-01-01'; update public.staff_hr_files set notes = 'x'; delete from public.staff_hr_expiries;
select ok('the log says who, what and which fields, never the values, and nothing for a save with no change', (select string_agg(what || ': ' || fields, ' | ' order by id) from public.staff_hr_log), 'staff_hr_files insert: emergency_phone, staff_name, start_date | staff_hr_expiries insert visa: expires_on, kind, staff_name | staff_hr_files update: notes | staff_hr_expiries update visa: expires_on | staff_hr_expiries delete visa: expires_on, kind, staff_name');
select ok('a hub admin cannot change the log', err('delete from public.staff_hr_log'), '42501');
select ok('an unknown kind is refused', err($$insert into public.staff_hr_expiries values ('Asha Sample', 'nope', '2027-01-01')$$), '23514');
set t.who = 'Team Lead';
select ok('anyone else reads nothing', (select (select count(*) from public.staff_hr_files) || '/' || (select count(*) from public.staff_hr_expiries) || '/' || (select count(*) from public.staff_hr_log)), '0/0/0');
select ok('and cannot add', err($$insert into public.staff_hr_files (staff_name) values ('Team Lead')$$), '42501');
with u as (update public.staff_hr_files set notes = 'y' returning 1) select ok('or change', count(*)::text, '0') from u;
with u as (delete from public.staff_hr_files returning 1) select ok('or remove', count(*)::text, '0') from u;
select ok('staff cannot call the helpers', err('select public.staff_hr_stamp()'), '42501');
set role anon; select ok('signed out: no access at all', err('select * from public.staff_hr_files') || err('select * from public.staff_hr_log'), '4250142501');
