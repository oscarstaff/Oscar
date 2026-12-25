-- Scratch checks for staff-yatra-summary.sql (THROWAWAY Postgres only). Made-up people.
\set ON_ERROR_STOP 1
create role anon; create role authenticated; alter default privileges in schema public grant execute on functions to anon, authenticated;
create function public.is_current_user_hub_admin() returns boolean language sql stable as $$ select coalesce(current_setting('t.who', true), '') = 'Hub Admin' $$;
create table staff_names(name text); create table app_access(app text, staff_name text); create table staff_settings(name text, is_hub_admin boolean, is_yatra_admin boolean);
create table nex_followups(done_by text, done_at timestamptz); create table nex_email_log(sent_by text, sent_at timestamptz); create table nex_students(id int, created_by text, created_at timestamptz, deleted_at timestamptz);
create table nex_enrolments(created_by text, created_at timestamptz, deleted_at timestamptz); create table nex_enrolment_docs(created_by text, created_at timestamptz); create table nex_payments(created_by text, created_at timestamptz, voided_at timestamptz);
create table nex_class_bookings(created_by text, created_at timestamptz); create table call_log(logged_by text, created_at timestamptz, deleted_at timestamptz); create table nex_audit(changed_by text, changed_at timestamptz);
create table nex_lead_followup(student_id int, assigned_to text, open_count int, due_day date); create table nex_tasks(assigned_to text, status text);
\i :rule
\i :rule
create function public.ok(n text, got text, want text) returns void language plpgsql as $$ begin if got is distinct from want then raise exception 'FAIL %: got "%" wanted "%"', n, got, want; end if; raise notice 'ok %', n; end $$;
create function public.err(q text) returns text language plpgsql as $$ begin execute q; return 'no error'; exception when others then return sqlstate; end $$;
insert into staff_names values ('Asha Sample'), ('Ben Example'); insert into app_access values ('nex', 'Asha Sample');
insert into nex_followups values ('Asha Sample', now()), ('Asha Sample', now() - interval '10 days'), ('Asha Sample', now() - interval '40 days'), ('Nex (class booked)', now()), ('Ben Example', now());
insert into nex_payments values ('Asha Sample', now(), null), ('Asha Sample', now(), now()), ('Import 1', now(), null);
insert into nex_students values (1, 'Asha Sample', now() - interval '3 days', null), (2, 'x', now(), null), (3, 'Asha Sample', now(), now()), (4, 'x', now(), null);
insert into nex_lead_followup values (1, 'Asha Sample', 2, current_date - 5), (2, 'Asha Sample', 1, current_date + 9), (3, 'Asha Sample', 1, current_date - 9), (4, 'Asha Sample', 0, current_date - 9);
insert into nex_tasks values ('Asha Sample', 'done'), ('Asha Sample', 'todo');
grant execute on function err(text), ok(text, text, text) to authenticated, anon;
set role authenticated; set t.who = 'Hub Admin';
select ok('7 and 30 day counts; older, automatic, voided and removed ones are left out', (staff_yatra_summary(' asha  sample') -> 'found')::text || (staff_yatra_summary('asha sample ') -> 'kinds')::text, 'false{"payments": [1, 1], "students": [1, 1], "followups": [1, 2]}');
select ok('waiting now, later, and open tasks; a removed student is not counted', (select (j ->> 'due') || '/' || (j ->> 'later') || '/' || (j ->> 'tasks') || '/' || (j ->> 'access') || '/' || (j ->> 'admin') from staff_yatra_summary('Asha Sample') j), '1/1/1/true/false');
select ok('the days add up to the counts', (select sum(v::int)::text from jsonb_each_text(staff_yatra_summary('Asha Sample') -> 'days') t(k, v)), '4');
select ok('someone with nothing gets zeros, not an error', (select (j -> 'kinds')::text || (j ->> 'due') || coalesce(j ->> 'oldest', '-') from staff_yatra_summary('Ben Example') j), '{"followups": [1, 1]}0-');
set t.who = 'Team Lead'; select ok('a team lead is refused', err('select staff_yatra_summary(''Asha Sample'')'), '42501');
set role anon; select ok('signed out is refused', err('select staff_yatra_summary(''Asha Sample'')'), '42501');
