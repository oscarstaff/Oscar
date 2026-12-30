-- Scratch checks for doc-status-automatic.sql (THROWAWAY Postgres only). Made-up data.
\set ON_ERROR_STOP 1
create role anon; create role authenticated; create schema auth; create function auth.role() returns text language sql as $$ select current_setting('t.role', true) $$;
create table nex_students(id int, deleted_at timestamptz);
create table nex_qualifications(id int, doc_group text); insert into nex_qualifications values (1, 'care'), (2, null), (3, 'empty');
create table nex_doc_types(id int, group_key text, name text, only_if text, active boolean default true);
insert into nex_doc_types values (1, 'care', 'Passport', null, true), (2, 'care', 'Payslips', 'care_work', true), (3, 'placement', 'Police check', null, true), (4, 'care', 'Old one', null, false), (5, 'care', 'USI number', null, true);
create table nex_enrolments(id uuid primary key default gen_random_uuid(), n int, student_id int, qualification_id int default 1, stage text, care_work boolean, deleted_at timestamptz);
create table nex_enrolment_docs(enrolment_id uuid, doc_type_id int); create table nex_doc_problems(enrolment_id uuid, doc_type_id int, note text);
create table nex_followups(id serial, enrolment_id uuid, kind text default 'lead_cycle', note text, done_at timestamptz);
create function e(int) returns uuid language sql as $$ select id from nex_enrolments where n = $1 $$; create function st(int) returns text language sql as $$ select coalesce(stage, 'empty') from nex_enrolments where n = $1 $$;
create function mk(k int, s text, c boolean, docs int[]) returns void language sql as $$ insert into nex_enrolments(n, stage, care_work) values (k, s, c); insert into nex_enrolment_docs select e(k), unnest(docs) $$;
create function add(k int, d int) returns text language sql as $$ insert into nex_enrolment_docs values (e(k), d); select st(k) $$; create function rem(k int, d int) returns text language sql as $$ delete from nex_enrolment_docs where enrolment_id = e(k) and doc_type_id = d; select st(k) $$;
create function public.ok(n text, got text, want text) returns void language plpgsql as $$ begin if got is distinct from want then raise exception 'FAIL %: got "%" wanted "%"', n, got, want; end if; raise notice 'ok %', n; end $$;
create function care(k int, v boolean) returns text language sql as $$ update nex_enrolments set care_work = v where n = k; select st(k) $$;
\i :rule
\i :rule
set t.role = 'authenticated';
select mk(1, 'checklist_sent', null, '{}'), mk(2, 'incomplete_docs', true, '{1}'), mk(3, 'hold', null, '{1}'), mk(4, null, null, '{1}'), mk(5, 'processed', null, '{1,5}'), mk(6, 'docs_completed', null, '{1,3,4,5}'), mk(7, 'docs_completed', null, '{}'), mk(8, 'checklist_sent', null, '{1}');
select ok('one of two in: not completed', add(1, 1), 'checklist_sent'); select ok('the last one completes it; care work not asked yet does not hold it back', add(1, 5), 'docs_completed');
select ok('worked in care: payslips are needed too', add(2, 5), 'incomplete_docs'); select ok('and then it completes', add(2, 2), 'docs_completed');
select ok('hold, an empty status and processed stay', concat_ws(',', add(3, 5), add(4, 5), rem(5, 3)), 'hold,empty,processed');
select ok('Processed: the only missing one, just taken away, goes back; the next one changes nothing more', rem(5, 1) || ',' || rem(5, 5), 'incomplete_docs,incomplete_docs');
select mk(11, 'processed', null, '{1}'), mk(12, 'processed', true, '{1,2,5}'), mk(13, 'certificate_issued', null, '{1,5}'); select ok('Processed with others already missing stays; care work documents count; later steps stay', concat_ws(',', rem(11, 1), rem(12, 2), rem(13, 1)), 'processed,incomplete_docs,certificate_issued');
insert into nex_enrolments(n, stage) values (14, 'processed'); insert into nex_enrolment_docs values (e(14), 1), (e(14), 5); insert into nex_doc_problems values (e(14), 3, 'x'); select ok('a problem alone on Processed changes nothing', st(14), 'processed');
select ok('placement and switched-off documents move nothing', rem(6, 3) || rem(6, 4), 'docs_completeddocs_completed');
insert into nex_followups(enrolment_id, note, done_at) values (e(6), '1st follow-up: Payment', now()), (e(6), '2nd follow-up: Payment', null), (e(6), '3rd follow-up: Payment - call her', null), (e(7), '1st follow-up: Payment', null);
select ok('a needed one unticked: back to incomplete', rem(6, 1), 'incomplete_docs'); select ok('ticked again: completed again', add(6, 1), 'docs_completed');
select ok('open payment follow-ups became ordinary ones, done ones and other people stay', string_agg(note, '|' order by id), '1st follow-up: Payment|2nd follow-up|3rd follow-up: call her|1st follow-up: Payment') from nex_followups;
insert into nex_doc_problems values (e(6), 1, 'blurry'); select ok('a problem moves it back too', st(6), 'incomplete_docs');
select ok('worked in care, Yes: payslips missing', care(1, true), 'incomplete_docs'); select ok('No: completed again', care(1, false), 'docs_completed');
select ok('set by hand with documents missing: stays, and No changes nothing', st(7) || ',' || care(7, false), 'docs_completed,docs_completed');
set t.role = 'service_role'; select ok('the form ticking the last one completes it', add(8, 5), 'docs_completed'); delete from nex_enrolment_docs where enrolment_id = e(8) and doc_type_id = 5; insert into nex_doc_problems values (e(8), 5, 'by itself'); select ok('Yatra taking a tick away by itself does not move it back', st(8), 'docs_completed');
insert into nex_enrolments(n, stage, qualification_id) values (9, 'checklist_sent', 2), (10, 'checklist_sent', 3); select ok('no document list: nothing', add(9, 1) || add(10, 1), 'checklist_sentchecklist_sent');
