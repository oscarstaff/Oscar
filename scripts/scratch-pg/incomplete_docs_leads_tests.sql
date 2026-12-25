-- Scratch checks for incomplete-docs-leads.sql (THROWAWAY Postgres only). Made-up data.
\set ON_ERROR_STOP 1
create role anon; create role authenticated; create schema auth; create function auth.role() returns text language sql as $$ select current_setting('t.role', true) $$;
create function public.is_current_user_yatra_admin() returns boolean language sql as $$ select coalesce(current_setting('t.admin', true), '') = 'on' $$;
create table nex_students(id int, deleted_at timestamptz); create table nex_student_paid(student_id int, paid_total numeric); create table nex_qualifications(id int, doc_group text);
create table nex_doc_types(id int, group_key text, name text, only_if text, active boolean default true);
create table nex_enrolments(id uuid primary key default gen_random_uuid(), n int, student_id int, qualification_id int, stage text, care_work boolean, deleted_at timestamptz, paid boolean default false, booked boolean default false);
create table nex_enrolment_docs(id serial, enrolment_id uuid, doc_type_id int);
create function nex_enrol_paid_stop(uuid) returns boolean language sql stable as $$ select coalesce((select paid from nex_enrolments where id = $1), false) $$; create function nex_enrol_booked(uuid) returns boolean language sql stable as $$ select coalesce((select booked from nex_enrolments where id = $1), false) $$;
insert into nex_qualifications values (1, 'care'); insert into nex_students select g, null from generate_series(1, 20) g; insert into nex_student_paid select g, case when g in (5, 9) then 900 else 0 end from generate_series(1, 20) g;
insert into nex_doc_types values (1, 'care', 'Enrolment form', null), (2, 'care', 'USI number', null), (3, 'care', 'Passport', null), (4, 'care', 'Payslips', 'care_work'), (5, 'placement', 'Police check', null);
insert into nex_enrolments(n, student_id, qualification_id, stage, paid) select g, g, 1, 'checklist_sent', g = 5 from generate_series(1, 9) g; update nex_enrolments set stage = 'hold' where n = 6; update nex_enrolments set care_work = true where n = 8;
create function e(int) returns uuid language sql as $$ select id from nex_enrolments where n = $1 $$; create function st(int) returns text language sql as $$ select stage from nex_enrolments where n = $1 $$;
insert into nex_enrolment_docs(enrolment_id, doc_type_id) select e(a), b from (values (1, 1), (2, 3), (7, 1), (7, 2), (7, 3), (8, 1), (8, 2), (8, 3)) v(a, b);
\i :rule
\i :rule
create trigger rules before insert or update on nex_enrolments for each row execute function nex_enrol_stage_rules();
create function public.ok(n text, got text, want text) returns void language plpgsql as $$ begin if got is distinct from want then raise exception 'FAIL %: got "%" wanted "%"', n, got, want; end if; raise notice 'ok %', n; end $$;
create function public.err(q text) returns text language plpgsql as $$ begin execute q; return 'saved'; exception when others then return 'refused'; end $$;
select ok('moved once: a real document in and one missing; not form only, not all in, and care work documents count when they worked in care', concat_ws(',', st(1), st(2), st(7), st(8)), 'checklist_sent,incomplete_docs,checklist_sent,incomplete_docs');
set t.role = 'authenticated';
insert into nex_enrolment_docs(enrolment_id, doc_type_id) values (e(3), 1), (e(3), 2), (e(3), 5); select ok('form, USI and placement documents do not move it', st(3), 'checklist_sent');
insert into nex_enrolment_docs(enrolment_id, doc_type_id) values (e(3), 3); select ok('the first real document does', st(3), 'incomplete_docs');
delete from nex_enrolment_docs where enrolment_id = e(3) and doc_type_id = 3; select ok('taking it away does not move it back', st(3), 'incomplete_docs');
insert into nex_enrolment_docs(enrolment_id, doc_type_id) values (e(5), 3), (e(6), 3); select ok('paid, or on hold: not touched', st(5) || ',' || st(6), 'checklist_sent,hold');
select ok('staff may pick it for an unpaid one', err($$update nex_enrolments set stage = 'incomplete_docs' where n = 4$$) || err($$update nex_enrolments set stage = 'checklist_sent' where n = 4$$), 'savedsaved');
select ok('back for another course, unpaid on it: allowed too', err($$update nex_enrolments set stage = 'incomplete_docs' where n = 9$$), 'saved');
select ok('not for a paid one, unless an admin or Payments', err($$update nex_enrolments set stage = 'incomplete_docs' where n = 5$$), 'refused');
select ok('Payments still can', err($$select set_config('nex.pay_set_status', txid_current()::text || ':' || e(5)::text, true); update nex_enrolments set stage = 'incomplete_docs' where n = 5$$), 'saved');
select ok('a lead still cannot go further', err($$update nex_enrolments set stage = 'processed' where n = 4$$) || err($$update nex_enrolments set stage = 'evershine' where n = 4$$) || err($$update nex_enrolments set stage = 'placement' where n = 4$$), 'refusedrefusedrefused');
select ok('follow-ups go on at Incomplete docs, and stop when paid, booked or on hold', concat_ws(',', nex_enrol_stopped(e(3)), nex_enrol_stopped(e(5)), nex_enrol_stopped(e(6))), 'f,t,t');
