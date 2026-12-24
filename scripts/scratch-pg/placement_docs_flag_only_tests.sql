-- Scratch checks for placement-docs-flag-only.sql (THROWAWAY Postgres only). Made-up data.
\set ON_ERROR_STOP 1
create schema auth; create function auth.role() returns text language sql as $$ select current_setting('t.role', true) $$;
create function public.yatra_lock_ok() returns boolean language sql as $$ select coalesce(current_setting('t.lock', true), 'ok') = 'ok' $$;
create function public.is_current_user_yatra_admin() returns boolean language sql as $$ select current_setting('t.admin', true) = 'yes' $$;
create table nex_config (key text, value text); insert into nex_config values ('placement_min_paid', '500'), ('placement_docs_required', 'on');
create table nex_enrolments (id uuid primary key, student_id uuid); create table nex_student_paid (student_id uuid, paid_total numeric);
create table nex_batches (id int primary key, starts_on date); create table nex_batch_facilities (id int primary key, batch_id int, facility_id int, is_others boolean, starts_on date);
create table nex_placements (enrolment_id uuid, batch_id int, batch_facility_id int, facility_id int, shift text, start_date date);
-- every student here is missing documents
create function public.nex_placement_docs_gate(p uuid) returns void language plpgsql as $$ begin raise exception 'Missing placement documents (2): Police check, Flu vaccine proof.'; end $$;
create function public.nex_batch_guard() returns trigger language plpgsql as $$ begin return new; end $$;
create trigger nex_batch_guard before insert or update on nex_placements for each row execute function nex_batch_guard();
\i :rule
\i :rule
insert into nex_enrolments values ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-0000000000a2');
insert into nex_student_paid values ('00000000-0000-0000-0000-0000000000a1', 600), ('00000000-0000-0000-0000-0000000000a2', 300);
insert into nex_batches values (1, '2027-01-11'), (2, '2027-01-18'); insert into nex_batch_facilities values (10, 1, 7, false, null), (11, 1, null, true, null), (20, 2, 8, false, '2027-01-20');
create function public.t(name text, who text, enr int, batch int, card int, sh text, want text) returns void language plpgsql as $$ declare got text; begin
  delete from nex_placements;
  perform set_config('t.role', case when who = 'sql' then '' else 'authenticated' end, true), set_config('t.admin', case when who = 'admin' then 'yes' else 'no' end, true), set_config('t.lock', case when who = 'closed' then 'shut' else 'ok' end, true);
  begin insert into nex_placements values (('00000000-0000-0000-0000-00000000000' || enr)::uuid, batch, card, null, sh, null) returning 'saved ' || coalesce(facility_id::text, '-') || ' ' || start_date into got;
  exception when others then got := sqlerrm; end;
  if got is distinct from want then raise exception 'FAIL %: got % wanted %', name, got, want; end if; raise notice 'ok %: %', name, got; end $$;
select t('staff can place a student with documents missing', 'staff', 1, 1, 10, 'am', 'saved 7 2027-01-11');
select t('the aged care''s own start date is used', 'staff', 1, 2, 20, 'pm', 'saved 8 2027-01-20');
select t('Others confirmed needs no shift', 'staff', 1, 1, 11, null, 'saved - 2027-01-11');
select t('the $500 minimum still stops staff', 'staff', 2, 1, 10, 'am', 'A student needs at least $500 received before they can be placed in a batch');
select t('an admin can go under the minimum, as before', 'admin', 2, 1, 10, 'am', 'saved 7 2027-01-11');
select t('a shift is still needed', 'staff', 1, 1, 10, null, 'Pick a shift (AM, PM or Night)');
select t('an aged care from another batch is still refused', 'staff', 1, 1, 20, 'am', 'That aged care is not part of this batch');
select t('Yatra closed still stops everyone', 'closed', 1, 1, 10, 'am', 'Yatra is closed.');
