-- Checks for course-checked.sql, course-document-lists.sql and welcome-email-per-course.sql (THROWAWAY Postgres only). Made-up people.
\set ON_ERROR_STOP 1
create role anon; create role authenticated; create schema auth;
create table nex_students (id uuid primary key, deleted_at timestamptz); create table nex_qualifications (id uuid primary key default gen_random_uuid(), code text, doc_group text);
create table nex_enrolments (id uuid primary key default gen_random_uuid(), student_id uuid, qualification_id uuid, stage text, care_work boolean, deleted_at timestamptz);
create table nex_doc_types (id uuid primary key default gen_random_uuid(), group_key text not null, name text not null, note text, position int not null default 0, active boolean not null default true, created_at timestamptz default now(), only_if text, constraint nex_doc_types_only_if_chk check (only_if is null or only_if = 'care_work'));
create table nex_enrolment_docs (enrolment_id uuid, doc_type_id uuid); create table nex_email_templates (id text primary key check (id in ('class_confirm', 'welcome')), body text);
create function current_staff_name() returns text language sql as $$ select nullif(current_setting('t.me', true), '') $$; create function yatra_lock_ok() returns boolean language sql as $$ select coalesce(current_setting('t.lock', true), 'on') = 'on' $$;
create function nex_open() returns boolean language sql as $$ select coalesce(current_setting('t.open', true), 'on') = 'on' $$; create function nex_can_act() returns boolean language sql as $$ select coalesce(current_setting('t.act', true), 'on') = 'on' $$;
create function nex_docs_missing(p_enrolment uuid, p_care boolean) returns bigint language sql stable as $$ select case when count(*) = 0 then null else count(*) filter (where (t.only_if is null and not p_care or t.only_if = 'care_work' and e.care_work is true) and not exists (select 1 from nex_enrolment_docs d where d.enrolment_id = e.id and d.doc_type_id = t.id)) end
  from nex_enrolments e join nex_qualifications q on q.id = e.qualification_id join nex_doc_types t on t.group_key = q.doc_group and t.active where e.id = p_enrolment $$;
create function ok(n text, got text, want text) returns void language plpgsql as $$ begin if got is distinct from want then raise exception 'FAIL %: got "%" wanted "%"', n, got, want; end if; raise notice 'ok %', n; end $$;
insert into nex_qualifications (id, code, doc_group) values ('00000000-0000-0000-0000-0000000000a1', 'BUILD-CON', 'rpl_other'), ('00000000-0000-0000-0000-0000000000a2', 'BAKERY', 'rpl_other'), ('00000000-0000-0000-0000-0000000000a3', 'CERT3 Cookery', 'rpl_other'), ('00000000-0000-0000-0000-0000000000a4', 'CERT4-KITCH', 'rpl_other');
insert into nex_doc_types (group_key, name, position) select 'rpl_other', n, o from unnest(array['Enrolment form','Passport','100 point IDs','Visa copy','Academic certificate','Most recent resume','Reference letter','USI number','Working videos','Working photos','Payslips']) with ordinality x(n, o);
insert into nex_doc_types (group_key, name) values ('childcare', 'Reference letter from childcare');
insert into nex_students values ('00000000-0000-0000-0000-000000000001'), ('00000000-0000-0000-0000-000000000002'); insert into nex_enrolments (id, student_id, qualification_id) values ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000a3');
insert into nex_enrolment_docs select '00000000-0000-0000-0000-0000000000e1', id from nex_doc_types where name = 'USI number';
\i :docs
\i :docs
select ok('four lists', (select string_agg(g || ' ' || n || '/' || o, ', ' order by g) from (select group_key g, count(*) n, count(*) filter (where only_if = 'optional') o from nex_doc_types where group_key <> 'childcare' group by 1) x), 'baking 11/0, building 12/1, cookery 15/2, kitchen 14/2');
select ok('courses point at them', (select string_agg(code || '=' || doc_group, ' ' order by code) from nex_qualifications), 'BAKERY=baking BUILD-CON=building CERT3 Cookery=cookery CERT4-KITCH=kitchen');
select ok('a received document stays, optional ones do not count', nex_docs_missing('00000000-0000-0000-0000-0000000000e1', false)::text, '12');
\i :tpl
\i :tpl
insert into nex_email_templates values ('welcome_course', 'x'); do $$ begin insert into nex_email_templates values ('nope', 'x'); raise exception 'FAIL'; exception when check_violation then raise notice 'ok only known emails'; end $$;
\i :chk
\i :chk
grant usage on schema public to authenticated, anon; grant select on nex_students, nex_enrolments to authenticated;
create function try(s text, t text) returns text language plpgsql as $$ declare r jsonb; begin r := nex_course_ok(s::uuid, t); return r->>'checked_by' || '|' || (r->>'said') || '|' || (r->>'ours'); exception when others then return sqlerrm; end $$;
set role authenticated;
select ok('signed out', try('00000000-0000-0000-0000-000000000001', 'Cert IV'), 'You cannot change this right now.'); set t.me = 'Test Staff';
select ok('saved with who and which course', try('00000000-0000-0000-0000-000000000001', ' Cert IV '), 'Test Staff|Cert IV|00000000-0000-0000-0000-0000000000a3');
set t.me = 'Bee Staff'; select ok('checked again: one row', try('00000000-0000-0000-0000-000000000001', 'Other') || (select count(*) from nex_course_checks), 'Bee Staff|Other|00000000-0000-0000-0000-0000000000a31');
select ok('no course', try('00000000-0000-0000-0000-000000000002', 'x'), 'Set their course first.'); select ok('nothing said', try('00000000-0000-0000-0000-000000000001', ' '), 'There is no course on the form to check.'); select ok('no such person', try(gen_random_uuid()::text, 'x'), 'That person is not in Yatra any more.');
set t.act = 'off'; select ok('view-only', try('00000000-0000-0000-0000-000000000001', 'x'), 'You cannot change this right now.'); set t.act = 'on'; set t.lock = 'off'; select ok('locked', try('00000000-0000-0000-0000-000000000001', 'x') || (select count(*) from nex_course_checks), 'Yatra is closed.0'); set t.lock = 'on';
do $$ begin update nex_course_checks set checked_by = 'x'; raise exception 'FAIL'; exception when insufficient_privilege then raise notice 'ok nobody writes the table directly'; end $$; do $$ begin insert into nex_course_checks values (gen_random_uuid(), 'a', 'b', 'c'); raise exception 'FAIL'; exception when insufficient_privilege then raise notice 'ok nor adds to it'; end $$;
reset role; select ok('signed-out visitors have nothing', has_table_privilege('anon', 'nex_course_checks', 'select')::text || has_function_privilege('anon', 'nex_course_ok(uuid,text)', 'execute')::text, 'falsefalse');
