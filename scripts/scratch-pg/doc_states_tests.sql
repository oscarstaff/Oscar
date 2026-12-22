-- Scratch checks for document-states.sql (THROWAWAY Postgres only). Made-up data. :rule is the file to test, :form the real form functions. The guards are stand-ins for the live ones.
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
\i :rule
\i :rule
insert into public.nex_students values ('10000000-0000-0000-0000-000000000001', 'Test', 'Student', 'test@example.com');
insert into public.nex_qualifications values ('20000000-0000-0000-0000-000000000001', 'care');
insert into public.nex_doc_types values ('30000000-0000-0000-0000-000000000001', 'care', 'Passport'), ('30000000-0000-0000-0000-000000000002', 'care', 'Enrolment form');
insert into public.nex_enrolments values ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', null), ('40000000-0000-0000-0000-000000000009', '10000000-0000-0000-0000-000000000001', null, now());
create function public.st(doc int) returns text language sql security definer as $$ select coalesce((select 'received by ' || coalesce(created_by, '-') from public.nex_enrolment_docs where enrolment_id = '40000000-0000-0000-0000-000000000001' and right(doc_type_id::text, 1) = doc::text), '')
  || coalesce((select 'problem ' || note || ' by ' || coalesce(updated_by, created_by, '-') from public.nex_doc_problems where enrolment_id = '40000000-0000-0000-0000-000000000001' and right(doc_type_id::text, 1) = doc::text), '') $$;
create function public.ok(name text, got text, want text) returns void language plpgsql as $$ begin if got is distinct from want then raise exception 'FAIL %: got "%" wanted "%"', name, got, want; end if; raise notice 'ok %', name; end $$;
create function public.err(q text) returns text language plpgsql as $$ begin execute q; return 'no error'; exception when others then return sqlerrm; end $$;
create function public.sd(doc int, state text, note text default null) returns jsonb language sql as $$ select public.nex_set_doc('40000000-0000-0000-0000-000000000001', ('30000000-0000-0000-0000-00000000000' || doc)::uuid, state, note) $$;

set role authenticated;
set request.jwt.claims = '{"sub":"50000000-0000-0000-0000-000000000001","role":"authenticated","who":"Alex Example"}';
select ok('missing to received', (sd(1, 'received')->'doc'->>'created_by') || st(1), 'Alex Examplereceived by Alex Example');
select ok('received again changes nothing', (sd(1, 'received')->'problem')::text || st(1), 'nullreceived by Alex Example');
select ok('received to problem, note trimmed', (sd(1, 'problem', E'  Blurry \n')->'doc')::text || st(1), 'nullproblem Blurry by Alex Example');
set request.jwt.claims = '{"sub":"50000000-0000-0000-0000-000000000002","role":"authenticated","who":"Sam Staff"}';
select ok('same note again is not a change', coalesce(sd(1, 'problem', 'Blurry')->'problem'->>'updated_by', 'none'), 'none');
select ok('problem note edited', (sd(1, 'problem', 'Expired')->'problem'->>'updated_by') || st(1), 'Sam Staffproblem Expired by Sam Staff');
select ok('problem to received', (sd(1, 'received')->'problem')::text || st(1), 'nullreceived by Sam Staff');
select ok('received to missing', sd(1, 'missing')::text || st(1), '{"doc": null, "problem": null}');
select ok('an older tab inserting the row clears the problem', (sd(1, 'problem', 'Blurry') is not null)::text, 'true');
insert into public.nex_enrolment_docs (enrolment_id, doc_type_id, created_by) values ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'Sam Staff');
select ok('  only received is left', st(1), 'received by Sam Staff');
insert into public.nex_doc_problems (enrolment_id, doc_type_id, note) values ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'Blurry');
select ok('a problem added directly removes received', st(1), 'problem Blurry by Sam Staff');
select ok('nobody can sign a problem as someone else', err($$insert into public.nex_doc_problems (enrolment_id, doc_type_id, note, updated_by) values ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 'x', 'Jo Sample')$$), 'permission denied for table nex_doc_problems');
select sd(1, 'received');
select ok('unknown state', err($$select sd(1, 'lost')$$), 'That is not a document state.');
select ok('no state', err($$select sd(1, null)$$), 'That is not a document state.');
select ok('blank note', err($$select sd(1, 'problem', E' \n ')$$), 'Say what the problem is.');
select ok('long note', err($$select sd(1, 'problem', repeat('x', 301))$$), 'Keep the note to 300 characters.');
select ok('a refused change keeps the document', st(1), 'received by Sam Staff');
select ok('unknown document', err($$select sd(7, 'received')$$), 'That document is not on the list any more. Refresh the page.');
select ok('archived enrolment', err($$select nex_set_doc('40000000-0000-0000-0000-000000000009', '30000000-0000-0000-0000-000000000001', 'received')$$), 'That enrolment is not there any more. Refresh the page.');
set t.vo = 'on';
select ok('view-only: problem refused', err($$select sd(1, 'problem', 'Blurry')$$), 'view only');
select ok('view-only: missing refused', err($$select sd(1, 'missing')$$), 'view only');
select ok('view-only: received refused', err($$select sd(2, 'received')$$), 'view only');
set t.vo = '';
set t.lock = 'off';
select ok('opening-hours lock', err($$select sd(1, 'missing')$$), 'That enrolment is not there any more. Refresh the page.');
select ok('opening-hours lock on the table', (select count(*)::text from public.nex_doc_problems) || ' ' || (err($$insert into public.nex_doc_problems (enrolment_id, doc_type_id, note) values ('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 'x')$$) like '%row-level security%')::text, '0 true');
set t.lock = 'on'; set t.open = 'off';
select ok('no Yatra access', err($$select sd(1, 'missing')$$), 'That enrolment is not there any more. Refresh the page.');
set t.open = 'on';
set role anon;
select ok('anon cannot call it', err($$select nex_set_doc('40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'missing')$$), 'permission denied for function nex_set_doc');
select ok('anon cannot read the table', err($$select * from public.nex_doc_problems$$), 'permission denied for table nex_doc_problems');
reset role;
select ok('only four rights for staff', (select string_agg(privilege_type, ',' order by privilege_type) from information_schema.role_table_grants where table_name = 'nex_doc_problems' and grantee = 'authenticated'), 'DELETE,SELECT');
select ok('history: a received-to-problem save shares one time', (select count(*)::text from public.nex_audit p join public.nex_audit d on d.changed_at = p.changed_at and d.table_name = 'nex_enrolment_docs' and d.action = 'DELETE' where p.table_name = 'nex_doc_problems' and p.action = 'INSERT' and p.new_row->>'note' = 'Blurry' and p.changed_by = 'Alex Example'), '1');

-- the Google Form. As live: it comes in as anon; the tick runs again when an enrolment's course is saved by staff.
create function public.form(k text, em text) returns jsonb language sql as $$ select public.nex_enrolment_form_intake('test-key', jsonb_build_object('name', 'Test Student', 'email', em), k) $$;
set request.jwt.claims = '{"role":"anon"}'; set role anon;
select ok('a new form ticks Enrolment form', form('k1', 'test@example.com')->>'result', 'ticked');
select ok('  signed by the form', st(2), 'received by Google Form');
set role authenticated; set request.jwt.claims = '{"sub":"50000000-0000-0000-0000-000000000001","role":"authenticated","who":"Alex Example"}';
select ok('staff mark a problem on the form', (sd(2, 'problem', 'Page missing')->'doc')::text, 'null');
update public.nex_enrolments set qualification_id = qualification_id where id = '40000000-0000-0000-0000-000000000001';
select ok('saving the enrolment runs the old form again: the problem stays', st(2), 'problem Page missing by Alex Example');
set role anon; set request.jwt.claims = '{"role":"anon"}';
select ok('the same form sent twice', form('k1', 'test@example.com')->>'result', 'duplicate');
select ok('  the problem stays', st(2), 'problem Page missing by Alex Example');
reset role;
insert into public.nex_enrolment_form_log (id, dedupe_key, name, email, created_at) values ('60000000-0000-0000-0000-000000000001', 'old', 'No Match', 'test@example.com', now() - interval '9 days');
create or replace function public.nex_fill_details_blanks(uuid, text) returns void language sql as $$ select $$;
select public.nex_enrolment_form_link('60000000-0000-0000-0000-000000000001');
select ok('an old form linked later: the problem stays', st(2), 'problem Page missing by Alex Example');
set role anon;
select ok('a genuinely new form is accepted', (form('k2', 'test@example.com') is not null)::text, 'true');
reset role;
select ok('  the problem stays until staff look', st(2), 'problem Page missing by Alex Example');
select ok('  the caller''s own identity is put back', current_setting('request.jwt.claims', true), '{"role":"anon"}');
set role authenticated; set request.jwt.claims = '{"sub":"50000000-0000-0000-0000-000000000001","role":"authenticated","who":"Alex Example"}';
select sd(2, 'received'); select sd(2, 'problem', 'Wrong name'); reset role;
delete from public.nex_students;
select ok('wiping a student takes the rows along', (select count(*) from public.nex_doc_problems)::text || (select count(*) from public.nex_enrolment_docs), '00');
