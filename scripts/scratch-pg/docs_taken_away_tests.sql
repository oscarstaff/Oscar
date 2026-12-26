-- Scratch checks for followup-docs-taken-away.sql (THROWAWAY Postgres only). Made-up data.
\set ON_ERROR_STOP 1
create role anon; create role authenticated; create schema auth; create function auth.role() returns text language sql as $$ select current_setting('t.role', true) $$;
create table nex_qualifications(id int, doc_group text); insert into nex_qualifications values (1, 'care');
create table nex_doc_types(id int, group_key text, name text, only_if text, active boolean default true);
insert into nex_doc_types values (1, 'care', 'Passport', null, true), (2, 'care', 'Payslips', 'care_work', true), (3, 'placement', 'Police check', null, true), (4, 'care', 'Old one', null, false);
create table nex_enrolments(id int primary key, qualification_id int default 1, stage text, care_work boolean, deleted_at timestamptz, paid boolean default false);
create table nex_enrolment_docs(enrolment_id int, doc_type_id int); create table nex_doc_problems(enrolment_id int, doc_type_id int, note text);
create table nex_followups(id serial, enrolment_id int, kind text default 'lead_cycle', note text, done_at timestamptz);
create function nex_enrol_paid_stop(int) returns boolean language sql stable as $$ select coalesce((select paid from nex_enrolments where id = $1), false) $$;
insert into nex_enrolments(id, stage, care_work, paid) values (1, 'docs_completed', null, false), (2, 'docs_completed', null, true), (3, 'docs_completed', false, false), (4, 'docs_completed', true, false), (5, 'processed', true, false), (6, 'docs_completed', null, false), (7, 'docs_completed', null, false);
insert into nex_enrolment_docs select e, d from generate_series(1, 7) e, generate_series(1, 4) d;
insert into nex_followups(enrolment_id, note, done_at) values (1, '1st follow-up: Payment', now()), (1, '2nd follow-up: Payment', null), (1, '3rd follow-up: Payment - call her', null), (6, '1st follow-up: Payment', null);
\i :rule
\i :rule
insert into nex_enrolments(id, stage) values (8, 'docs_completed'); insert into nex_enrolment_docs values (8, 1); set t.role = 'service_role'; delete from nex_enrolment_docs where enrolment_id = 8; insert into nex_doc_problems values (8, 1, 'by itself'); set t.role = 'authenticated';
create function st(int) returns text language sql as $$ select stage from nex_enrolments where id = $1 $$;
create function public.ok(n text, got text, want text) returns void language plpgsql as $$ begin if got is distinct from want then raise exception 'FAIL %: got "%" wanted "%"', n, got, want; end if; raise notice 'ok %', n; end $$;
delete from nex_enrolment_docs where doc_type_id in (3, 4); select ok('placement and switched-off documents move nothing', string_agg(stage, ',' order by id), 'docs_completed,docs_completed,docs_completed,docs_completed,processed,docs_completed,docs_completed,docs_completed') from nex_enrolments;
delete from nex_enrolment_docs where doc_type_id = 2; select ok('payslips count only when they worked in care', concat_ws(',', st(1), st(3), st(4), st(5)), 'docs_completed,docs_completed,incomplete_docs,processed');
delete from nex_enrolment_docs where enrolment_id in (1, 2, 5); select ok('a passport moves the unpaid one, not a paid or a processed one', concat_ws(',', st(1), st(2), st(5)), 'incomplete_docs,docs_completed,processed');
select ok('open payment follow-ups become ordinary ones, done ones and other people stay', string_agg(note, '|' order by id), '1st follow-up: Payment|2nd follow-up|3rd follow-up: call her|1st follow-up: Payment') from nex_followups;
insert into nex_doc_problems values (7, 1, 'blurry'); select ok('a problem moves it too', st(7), 'incomplete_docs');
select ok('nothing Yatra does by itself moves it', st(8), 'docs_completed');
