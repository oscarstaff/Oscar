-- Scratch checks for no-followup-when-done.sql (THROWAWAY Postgres only). Made-up data.
\set ON_ERROR_STOP 1
create role anon; create role authenticated; create schema auth; create function auth.role() returns text language sql as $$ select current_setting('t.role', true) $$;
create table nex_enrolments(id uuid primary key default gen_random_uuid(), n int, student_id int, stage text, fee numeric default 1300, deleted_at timestamptz); create table nex_refunds(enrolment_id uuid, amount numeric); create table nex_class_bookings(student_id int, status text);
create table nex_payments(student_id int, enrolment_id uuid, amount numeric, verify_status text, voided_at timestamptz, paid_on date, created_at timestamptz default now()); create table nex_followups(id serial, enrolment_id uuid, kind text, done_at timestamptz);
create function nex_enrol_paid_stop(e uuid) returns boolean language sql stable as $$ select coalesce((select sum(amount) >= 200 from nex_payments where enrolment_id = e and verify_status = 'confirmed'), false) $$;
create function nex_row_enrolment(s int, d date) returns uuid language sql stable as $$ select id from nex_enrolments where student_id = s order by n limit 1 $$;
insert into nex_enrolments(n, student_id, stage) values (1, 1, 'docs_completed'), (2, 2, 'docs_completed'), (3, 3, 'docs_completed'), (4, 4, 'incomplete_docs'), (5, 5, 'processed'), (6, 6, 'docs_completed'), (7, 7, 'docs_completed'), (8, 7, 'docs_completed'), (9, 9, 'docs_completed'), (10, 10, 'docs_completed'), (11, 11, 'docs_completed'); update nex_enrolments set fee = null where n = 10;
insert into nex_class_bookings values (1, 'attended'), (2, 'booked'), (3, 'attended'), (4, 'attended'), (5, 'attended'), (6, 'attended'), (7, 'attended'), (9, 'attended'), (10, 'attended'), (11, 'attended');
create function e(int) returns uuid language sql as $$ select id from nex_enrolments where n = $1 $$;
insert into nex_payments(student_id, enrolment_id, amount, verify_status) values (1, e(1), 1300, 'confirmed'), (2, e(2), 1300, 'confirmed'), (4, e(4), 1300, 'confirmed'), (5, null, 1300, 'confirmed'), (6, e(6), 1300, 'pending_verification'), (7, e(7), 1300, 'confirmed'), (9, e(9), 300, 'confirmed'), (10, e(10), 300, 'confirmed'), (11, e(11), 1300, 'confirmed'); insert into nex_refunds values (e(11), 100);
\i :rule
\i :rule
create function public.ok(n text, got text, want text) returns void language plpgsql as $$ begin if got is distinct from want then raise exception 'FAIL %: got "%" wanted "%"', n, got, want; end if; raise notice 'ok %', n; end $$;
create function public.add(x int, k text default 'lead_cycle') returns text language plpgsql as $$ begin insert into nex_followups(enrolment_id, kind) values (e(x), k); return 'added'; exception when others then return 'refused'; end $$;
set t.role = 'authenticated';
select ok('attended, paid in full, documents completed: refused, also when the payment names no course', add(1) || ',' || add(5), 'refused,refused');
select ok('one of the three missing: class not attended, nothing paid, documents not in, payment not confirmed yet', concat_ws(',', add(2), add(3), add(4), add(6)), 'added,added,added,added');
select ok('two courses: only the finished one is blocked', add(7) || ',' || add(8), 'refused,added');
select ok('a missed-class follow-up is not touched', add(1, 'class_followup'), 'added');
select ok('money still owed: paid $300 of $1,300, or a refund took it under the fee; and no fee on it', concat_ws(',', add(9), add(11), add(10)), 'added,added,added');
create function auto() returns trigger language plpgsql as $$ begin insert into nex_followups(enrolment_id, kind) values (new.id, 'lead_cycle'); return null; end $$; create trigger auto after update on nex_enrolments for each row execute function auto();
update nex_enrolments set deleted_at = null where n = 1; select ok('one Yatra would make by itself is left out, and the change that caused it saves', count(*)::text, '0') from nex_followups where enrolment_id = e(1) and kind = 'lead_cycle';
