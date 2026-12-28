-- Scratch checks for enrolment-form-match-email.sql (THROWAWAY Postgres only). Made-up people.
\set ON_ERROR_STOP 1
create role anon; create role authenticated; set t.scratch = 'on';
create table nex_intake_keys (key_hash text); insert into nex_intake_keys values (encode(sha256(convert_to('k','utf8')),'hex'));
create table nex_students (id uuid primary key default gen_random_uuid(), first_name text, last_name text, email text, email2 text, phone text, phone2 text, deleted_at timestamptz, created_at timestamptz default clock_timestamp());
create table nex_enrolments (student_id uuid, deleted_at timestamptz);
create table nex_enrolment_form_log (id uuid primary key default gen_random_uuid(), dedupe_key text unique, name text, email text, phone text, student_id uuid, matched_by text, ticked int, reason text, created_at timestamptz default clock_timestamp(), qualification text);
create table nex_enrolment_form_rows (log_id uuid primary key, student_id uuid, row_text text, created_at timestamptz default now());
create table filled (sid uuid, rw text, how text);
create function nex_tick_enrolment_form(uuid) returns int language sql as $$ select 1 $$;
create function nex_fill_details_from_form(uuid, text) returns void language sql as $$ insert into filled values ($1, $2, 'form') $$; create function nex_fill_details_blanks(uuid, text) returns void language sql as $$ insert into filled values ($1, $2, 'blanks') $$;
\i :rule
\i :rule
create function send(nm text, em text, em2 text, ph text) returns text language plpgsql as $$ declare r jsonb; begin
  r := nex_enrolment_form_intake('k', jsonb_build_object('name', nm, 'email', em, 'email2', em2, 'phone', ph, 'row', 'Email Address: ' || coalesce(em2, em) || E'\nFull Name: ' || nm), gen_random_uuid()::text);
  return coalesce((select s.last_name from nex_enrolment_form_log g left join nex_students s on s.id = g.student_id order by g.created_at desc limit 1), '-') || ' ' || coalesce(r->>'matched_by', r->>'result'); end $$;
create function last() returns text language sql as $$ select coalesce((select s.last_name || ' ' || g.matched_by from nex_enrolment_form_log g left join nex_students s on s.id = g.student_id order by g.created_at desc limit 1), 'waiting') $$;
create function ok(n text, got text, want text) returns void language plpgsql as $$ begin if got is distinct from want then raise exception 'FAIL %: got "%" wanted "%"', n, got, want; end if; raise notice 'ok %', n; end $$;
insert into nex_students (first_name, last_name, email, email2, phone) values ('Sam', 'Old', 'old@example.com', null, '0400000001'), ('Two', 'Mails', 'main@example.com', 'Second@example.com', '0400000002');
select ok('by email', split_part(send('X', 'OLD@example.com', null, null), ' ', 2), 'email');
select ok('by second email', send('X', 'second@example.com', null, null), 'Mails email');
select ok('by the sign-in email', send('X', 'nobody@example.com', 'main@example.com', null), 'Mails email');
select ok('by phone, any format', send('X', 'nobody@example.com', null, '+61 400 000 001'), 'Old phone');
delete from nex_enrolment_form_log; delete from nex_enrolment_form_rows; delete from filled;
select ok('same name, other email and phone: it waits', send('Sam Old', 'new@example.com', null, '0400000099'), '- not_matched');
select ok('nothing is filled in while it waits', (select count(*)::text from filled), '0');
select ok('the reason says so', (select reason from nex_enrolment_form_log), 'Nobody in Yatra has this email or phone yet. It links by itself when they are added.');
insert into nex_students (first_name, last_name, email) values ('Sam', 'Right', 'New@example.com');
select ok('it links when the right person is added', last(), 'Right email (later)');
select ok('and fills only blanks', (select how from filled), 'blanks');
select send('Pat One', 'pat@example.com', null, null); insert into nex_students (first_name, last_name, email) values ('Pat', 'One', 'p1@example.com');
select ok('still waiting when only the name fits', last(), 'waiting');
update nex_students set email2 = 'pat@example.com' where last_name = 'One';
select ok('it links when a second email is added', last(), 'One email (later)');
select send('Kim', 'typo@example.com', 'signin@example.com', null); insert into nex_students (first_name, last_name, email) values ('Kim', 'Sign', 'signin@example.com');
select ok('it links later by the sign-in email', last(), 'Sign email (later)');
select ok('no email and no phone never matches', send('Sam Old', null, null, null), '- not_matched');
select ok('staff cannot call the matcher', has_function_privilege('authenticated', 'public.nex_enrolment_form_who(text,text,text)', 'execute')::text, 'false');
-- enrolment-form-course-refresh.sql
create function again(q text) returns text language plpgsql as $$ begin perform nex_enrolment_form_intake('k', jsonb_build_object('name', 'C C', 'email', 'cc@example.com', 'qualification', q, 'row', E'Full Name: C C\nPlease choose the qualification you are proceeding with: ' || coalesce(q, '')), 'same-form'); return (select qualification from nex_enrolment_form_log where dedupe_key = 'same-form'); end $$;
select ok('the first answer', again('CERT IV'), 'CERT IV'); select ok('before: the old course stayed', again('CERT III'), 'CERT IV');
\i :course
select ok('a form already in that state is put right', (select qualification from nex_enrolment_form_log where dedupe_key = 'same-form'), 'CERT III');
\i :course
select ok('sent again with another course', again('CERT IV'), 'CERT IV'); select ok('sent again with none: kept', again(null), 'CERT IV');
select ok('other forms are not touched', (select count(*)::text from nex_enrolment_form_log where qualification is not null), '1');
-- enrolment-form-link-by-hand.sql
create function yatra_lock_ok() returns boolean language sql as $$ select true $$; create function nex_open() returns boolean language sql as $$ select true $$; create function nex_can_act() returns boolean language sql as $$ select coalesce(current_setting('t.act', true), 'yes') <> 'no' $$; create function current_staff_name() returns text language sql as $$ select current_setting('t.me', true) $$;
\i :hand
\i :hand
create function hand(l uuid, s uuid) returns text language plpgsql as $$ begin return nex_enrolment_form_link_by_hand(l, s)::text; exception when others then return sqlerrm; end $$;
create function wait_id() returns uuid language sql as $$ select id from nex_enrolment_form_log where student_id is null order by created_at limit 1 $$; create function sam() returns uuid language sql as $$ select id from nex_students where last_name = 'Old' $$;
select send('Hand Made', 'hand@example.com', null, null); delete from filled; select set_config('t.w', (select id::text from nex_enrolment_form_log where email = 'hand@example.com'), false);
select ok('signed out is refused', hand(current_setting('t.w')::uuid, sam()), 'You cannot link forms right now.'); set t.me = 'Test Staff';
set t.act = 'no'; select ok('view-only is refused', hand(current_setting('t.w')::uuid, sam()), 'You cannot link forms right now.'); set t.act = 'yes';
select ok('a student who is gone is refused', hand(current_setting('t.w')::uuid, gen_random_uuid()), 'That student is no longer in Yatra.');
select ok('staff link it', hand(current_setting('t.w')::uuid, sam()), '{"ticked": 1}');
select ok('who did it is kept, and only blanks are filled', (select matched_by || ' ' || (select string_agg(how, ',') from filled) from nex_enrolment_form_log where email = 'hand@example.com'), 'by hand: Test Staff blanks');
select ok('a linked form cannot be moved', hand(current_setting('t.w')::uuid, sam()), 'Someone has already linked this form. Refresh.');
select ok('grants', has_function_privilege('anon', 'public.nex_enrolment_form_link_by_hand(uuid,uuid)', 'execute')::text || ' ' || has_function_privilege('authenticated', 'public.nex_enrolment_form_link_by_hand(uuid,uuid)', 'execute')::text, 'false true');
