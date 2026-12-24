-- Scratch checks for usi-check.sql (THROWAWAY Postgres only). Made-up data and made-up USI numbers.
\set ON_ERROR_STOP 1
create role anon; create role authenticated; create role service_role bypassrls; create schema auth;
grant usage on schema public, auth to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
create function auth.uid() returns uuid language sql stable as $$ select (nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub')::uuid $$;
create function public.current_staff_name() returns text language sql stable as $$ select case when auth.uid() is not null then nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'who' end $$;
create function public.nex_open() returns boolean language sql stable as $$ select auth.uid() is not null and coalesce(current_setting('t.open', true), 'on') <> 'off' $$;
create function public.yatra_lock_ok() returns boolean language sql stable as $$ select coalesce(current_setting('t.lock', true), 'on') <> 'off' $$;
create function public.nex_view_only_guard() returns trigger language plpgsql as $$ begin
  if coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role', '') <> 'service_role' and coalesce(current_setting('t.vo', true), '') = 'on' then raise exception 'view only'; end if;
  if tg_op = 'DELETE' then return old; end if; return new; end $$;
create function public.nex_guard_row() returns trigger language plpgsql as $$ declare w text := public.current_staff_name(); j jsonb := '{}'; begin
  if w is null then return new; end if;
  if tg_op = 'INSERT' then j := jsonb_build_object('created_by', w); else j := jsonb_build_object('updated_by', w); end if;
  return jsonb_populate_record(new, j); end $$;
create table public.nex_audit (id bigserial, table_name text, row_id text, action text, old_row jsonb, new_row jsonb, changed_by text, changed_at timestamptz default now());
create function public.nex_audit_row() returns trigger language plpgsql security definer as $$ begin
  insert into public.nex_audit (table_name, action, old_row, new_row, changed_by) values (tg_table_name, tg_op, case when tg_op <> 'INSERT' then to_jsonb(old) end, case when tg_op <> 'DELETE' then to_jsonb(new) end, public.current_staff_name()); return null; end $$;
create function public.nex_live_ping_fn() returns trigger language plpgsql as $$ begin return null; end $$;
create table public.nex_students (id uuid primary key, first_name text, last_name text, email text, phone text, phone2 text, deleted_at timestamptz, created_at timestamptz default now());
create table public.nex_qualifications (id uuid primary key, doc_group text);
create table public.nex_doc_types (id uuid primary key, group_key text, name text, active boolean default true);
create table public.nex_enrolments (id uuid primary key, student_id uuid references public.nex_students on delete cascade, qualification_id uuid, deleted_at timestamptz);
create table public.nex_enrolment_docs (id uuid primary key default gen_random_uuid(), enrolment_id uuid references public.nex_enrolments on delete cascade, doc_type_id uuid references public.nex_doc_types, received_on date default current_date, created_by text, created_at timestamptz default now(), unique (enrolment_id, doc_type_id));
create table public.nex_intake_keys (key_hash text); insert into public.nex_intake_keys values (encode(sha256(convert_to('test-key', 'utf8')), 'hex'));
create table public.nex_enrolment_form_log (id uuid primary key default gen_random_uuid(), dedupe_key text unique, name text, email text, phone text, student_id uuid, matched_by text, ticked int not null default 0, reason text, created_at timestamptz not null default now());
create table public.nex_enrolment_form_rows (log_id uuid, student_id uuid, row_text text);
alter table public.nex_enrolment_docs enable row level security; alter table public.nex_enrolments enable row level security;
create policy a on public.nex_enrolments for all to authenticated using ((select public.nex_open())); create policy l on public.nex_enrolments as restrictive for all to authenticated using ((select public.yatra_lock_ok()));
create policy a on public.nex_enrolment_docs for all to authenticated using ((select public.nex_open())) with check ((select public.nex_open())); create policy l on public.nex_enrolment_docs as restrictive for all to authenticated using ((select public.yatra_lock_ok()));
create trigger a_view_only before insert or update or delete on public.nex_enrolment_docs for each row execute function public.nex_view_only_guard();
create trigger nex_guard before insert or update on public.nex_enrolment_docs for each row execute function public.nex_guard_row();
create trigger t_audit after insert or update or delete on public.nex_enrolment_docs for each row execute function public.nex_audit_row();
\i :form
\i :states
create table public.nex_student_details (student_id uuid primary key references public.nex_students, usi text);
create trigger nex_guard before insert or update on public.nex_enrolments for each row execute function public.nex_guard_row();
\i :rule
\i :rule
create function public.ok(name text, got text, want text) returns void language plpgsql as $$ begin if got is distinct from want then raise exception 'FAIL %: got "%" wanted "%"', name, got, want; end if; raise notice 'ok %', name; end $$;
insert into public.nex_students select ('10000000-0000-0000-0000-00000000000' || n)::uuid, 'Test', 'Student' || n, 'test' || n || '@example.com' from generate_series(1, 4) n;
alter table public.nex_students add column if not exists student_no int; update public.nex_students set student_no = 100 + right(id::text, 1)::int;
insert into public.nex_qualifications values ('20000000-0000-0000-0000-000000000001', 'care'), ('20000000-0000-0000-0000-000000000002', 'childcare');
insert into public.nex_doc_types values ('30000000-0000-0000-0000-000000000001', 'care', 'USI number'), ('30000000-0000-0000-0000-000000000002', 'care', 'Passport'), ('30000000-0000-0000-0000-000000000003', 'childcare', 'USI');
create function public.st(n int) returns text language sql security definer as $$ select coalesce((select string_agg('tick ' || d.created_by, ',') from public.nex_enrolment_docs d join public.nex_enrolments e on e.id = d.enrolment_id where right(e.student_id::text, 1) = n::text), '')
  || coalesce((select string_agg('problem ' || split_part(p.note, '.', 1) || ' by ' || p.created_by, ',') from public.nex_doc_problems p join public.nex_enrolments e on e.id = p.enrolment_id where right(e.student_id::text, 1) = n::text), '') $$;
create function public.usi(n int, v text) returns void language sql security definer as $$ insert into public.nex_student_details values (('10000000-0000-0000-0000-00000000000' || n)::uuid, v) on conflict (student_id) do update set usi = excluded.usi $$;
create function public.en(n int, q int default 1) returns void language sql security definer as $$ insert into public.nex_enrolments (id, student_id, qualification_id) values (gen_random_uuid(), ('10000000-0000-0000-0000-00000000000' || n)::uuid, ('20000000-0000-0000-0000-00000000000' || q)::uuid) $$;
select ok('good USI', public.nex_usi_ok('TESTAAAA29')::text, 'true');
select ok('one letter wrong', public.nex_usi_ok('TESTAAAB29')::text, 'false');
select ok('two swapped', public.nex_usi_ok('TSETAAAA29')::text, 'false');
select ok('zero, short, empty', (public.nex_usi_ok('TESTAAAA20') or public.nex_usi_ok('TESTAAAA2') or public.nex_usi_ok('') or public.nex_usi_ok(null))::text, 'false');
set request.jwt.claims = '{"sub":"50000000-0000-0000-0000-000000000001","role":"authenticated","who":"Alex Example"}';
select en(1); select ok('no USI is Missing', st(1), '');
select usi(1, 'testaaaa 29'); select ok('good ticks by itself, spaces and small letters are fine', st(1), 'tick Google Form');
select ok('the person is still signed in after', public.current_staff_name(), 'Alex Example');
select usi(1, 'TESTAAAB29'); select ok('changed to a wrong one: Problem', st(1), 'problem The USI looks wrong (typing mistake) by Google Form');
select usi(1, 'TESTAAAA29'); select ok('put right: Problem goes, tick comes', st(1), 'tick Google Form');
select en(2); select usi(2, 'TESTAAAA29');
select ok('same USI on two: second', st(2), 'problem Another student has the same USI (student 101) by Google Form');
select ok('same USI on two: first', st(1), 'problem Another student has the same USI (student 102) by Google Form');
select usi(2, 'TESTBBBB3Z'); select ok('one is corrected: both tick', st(1) || st(2), 'tick Google Formtick Google Form');
select usi(2, null); select ok('taken out: back to Missing', st(2), '');
select usi(2, 'TESTAAAA29'); update public.nex_students set deleted_at = now() where student_no = 102; select ok('the double is deleted: first ticks', st(1), 'tick Google Form');
update public.nex_students set deleted_at = null where student_no = 102; select ok('and comes back: Problem', left(st(1), 23), 'problem Another student');
select usi(3, 'TESTCCCC4R'); select en(3); select ok('details first, enrolment later', st(3), 'tick Google Form');
select en(3, 2); select ok('childcare is left for staff', st(3), 'tick Google Form');
-- what staff did stays
select en(4); insert into public.nex_enrolment_docs (enrolment_id, doc_type_id, created_by) select id, '30000000-0000-0000-0000-000000000001', 'x' from public.nex_enrolments where right(student_id::text, 1) = '4';
select usi(4, 'TESTDDDD5X'); select ok('ticked by staff, wrong USI: left alone', st(4), 'tick Alex Example');
delete from public.nex_enrolment_docs where created_by = 'Alex Example'; insert into public.nex_doc_problems (enrolment_id, doc_type_id, note) select id, '30000000-0000-0000-0000-000000000001', 'Not on the USI site' from public.nex_enrolments where right(student_id::text, 1) = '4';
select usi(4, 'TESTDDDD5H'); select ok('Problem by staff, good USI: left alone', st(4), 'problem Not on the USI site by Alex Example');
-- the form had something too short, so the details are empty
delete from public.nex_doc_problems; select usi(4, null);
insert into public.nex_enrolment_form_log (id, dedupe_key, student_id) values ('60000000-0000-0000-0000-000000000001', 'k', '10000000-0000-0000-0000-000000000004');
insert into public.nex_enrolment_form_rows (log_id, student_id, row_text) values ('60000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000004', E'Name: Test\nUSI (Unique Student Identifier): TEST444\nPhone: 1');
select ok('short USI on the form: Problem', st(4), 'problem The USI on their form looks wrong by Google Form');
update public.nex_enrolment_form_rows set row_text = E'USI (Unique Student Identifier): N/A\nPhone: 1'; select ok('N/A on the form: Missing', st(4), '');
update public.nex_enrolment_form_rows set row_text = E'USI (Unique Student Identifier): \nPhone: 0400000000'; select ok('blank on the form: Missing', st(4), '');
select ok('no note holds a USI', (select count(*) from public.nex_audit where table_name = 'nex_doc_problems' and new_row->>'note' ~ '[2-9A-HJ-NP-Z]{10}')::text, '0');
set role authenticated;
do $$ begin perform public.nex_usi_sync('10000000-0000-0000-0000-000000000001'); raise exception 'FAIL staff can call it'; exception when insufficient_privilege then raise notice 'ok staff cannot call it'; end $$;
