-- made-up people only
create role anon; create role authenticated;
create table nex_agents(id uuid primary key default gen_random_uuid(), name text);
create table nex_students(id uuid primary key default gen_random_uuid(), first_name text, last_name text, email text, email2 text, phone text, agent_id uuid, deleted_at timestamptz);
create table nex_class_sessions(id uuid primary key default gen_random_uuid(), class_date date, kind text, trainer text, seats int default 50, schedule jsonb, created_at timestamptz default now());
create table nex_class_bookings(id uuid primary key default gen_random_uuid(), session_id uuid, student_id uuid, name text, phone text, email text, agent_id uuid, seat_no int, status text, quiz_sent boolean, quiz_done boolean, created_by text, placement_plan text, education_plan text, attendance_by text, sections text[], use_email2 boolean, note text, rescheduled_from uuid);
create table nex_class_confirm_mail(booking_id uuid, status text);
create table nex_payments(student_id uuid, amount numeric, verify_status text, voided_at timestamptz);
\i :rule
\i :rule
create function ok(n text, a text, b text) returns void language plpgsql as $$ begin if a is distinct from b then raise exception 'FAIL %: got [%] wanted [%]', n, a, b; end if; raise notice 'ok %', n; end $$;
create function ask(k text, d int default 30) returns text language plpgsql as $$ begin return nex_bookings_for_sheet(k, d)->>'rows'; exception when others then return sqlerrm; end $$;
insert into nex_agents(name) values ('Sample Agents'); insert into nex_class_sessions(class_date, kind, trainer) values ((now() at time zone 'Australia/Sydney')::date + 3, 'full', 'T. Trainer'), ((now() at time zone 'Australia/Sydney')::date - 60, 'full', null);
insert into nex_students(first_name, last_name, email, email2, phone, agent_id) select 'Robin', 'Sample', 'main@example.com', 'second@example.com', '0400000001', id from nex_agents;
insert into nex_class_bookings(session_id, student_id, name, phone, email, seat_no, status, quiz_sent, created_by, placement_plan, attendance_by, sections, use_email2) select (select id from nex_class_sessions where trainer is not null), s.id, 'Old Name', '1', 'old@example.com', 4, 'attended', true, 'Test Staff', 'yes', 'Test Staff', '{cpr,manual}', true from nex_students s;
insert into nex_class_bookings(session_id, name, phone, email, status, note) select id, 'Walk In', '0400000009', 'w@example.com', 'booked', ' Bring ID ' from nex_class_sessions where trainer is not null;
insert into nex_class_bookings(session_id, name, status) select id, 'Long Ago', 'attended' from nex_class_sessions where trainer is null;
insert into nex_payments select id, x.a, x.v, x.d from nex_students, (values (150.00, 'confirmed', null::timestamptz), (50.50, 'confirmed', null), (75, 'pending_verification', null), (999, 'confirmed', now())) x(a, v, d);
insert into nex_sheet_keys(name, key_hash) values ('First Aid sheet', encode(sha256(convert_to(repeat('k', 64), 'utf8')), 'hex'));
insert into nex_class_confirm_mail select id, 'sent' from nex_class_bookings where status = 'attended' and seat_no = 4; insert into nex_class_confirm_mail select id, 'failed' from nex_class_bookings where name = 'Walk In';
set role anon;
select ok('confirmed only when the email really went', (ask(repeat('k', 64))::jsonb->0->>17) || (ask(repeat('k', 64))::jsonb->1->>17), 'truefalse');
select ok('no key', ask(null), 'Not allowed'); select ok('wrong key', ask(repeat('x', 64)), 'Not allowed'); select ok('the stored fingerprint is not a key', ask(encode(sha256(convert_to(repeat('k', 64), 'utf8')), 'hex')), 'Not allowed');
select ok('two bookings, the old day is left out', jsonb_array_length(ask(repeat('k', 64))::jsonb)::text, '2'); select ok('more days on request', jsonb_array_length(ask(repeat('k', 64), 9999)::jsonb)::text, '3');
select ok('the record wins, second email used, money right', ((ask(repeat('k', 64))::jsonb->0) - 17 - 16 - 0)::text, '["Full class", "T. Trainer", "Robin Sample", "4", "Sample Agents", "0400000001", "Test Staff", "Yes - Test Staff", "Paid $200.50, $75 pending", "second@example.com", "Sent", "Yes", "", "CPR, Manual Handling", ""]');
select ok('no student record: what was typed', ((ask(repeat('k', 64))::jsonb->1) - 17 - 16 - 0)::text, '["Full class", "T. Trainer", "Walk In", "", "", "0400000009", "", "", "", "w@example.com", "", "", "", "Whole day", "Bring ID"]');
select ok('class days come too, the old one only on request', jsonb_array_length(nex_bookings_for_sheet(repeat('k', 64))->'days')::text || jsonb_array_length(nex_bookings_for_sheet(repeat('k', 64), 90)->'days')::text, '12');
reset role;
select ok('the keys table and staff access', has_table_privilege('anon', 'nex_sheet_keys', 'select')::text || has_table_privilege('authenticated', 'nex_sheet_keys', 'select')::text || has_function_privilege('authenticated', 'nex_bookings_for_sheet(text,integer)', 'execute')::text, 'falsefalsefalse');
create function names() returns text language sql as $$ select coalesce(string_agg((z->>3) || coalesce(' ' || nullif(z->>8, ''), ''), ', ' order by z->>3, z->>8), '') from jsonb_array_elements(ask(repeat('k', 64))::jsonb) z where z->>3 like 'Mo%' $$;
insert into nex_class_bookings(id, session_id, name, status) select '00000000-0000-4000-8000-000000000001', id, 'Mo Ved', 'rescheduled' from nex_class_sessions where trainer is not null;
select ok('rescheduled with no new day stays', names(), 'Mo Ved Rescheduled');
insert into nex_class_bookings(session_id, name, status, rescheduled_from) select id, 'Mo Ved', 'booked', '00000000-0000-4000-8000-000000000001' from nex_class_sessions where trainer is not null;
select ok('moved: only the new booking shows', names(), 'Mo Ved');
update nex_class_bookings set status = 'booked' where id = '00000000-0000-4000-8000-000000000001';
select ok('old booking put back to Booked shows again', names(), 'Mo Ved, Mo Ved');
update nex_class_bookings set status = 'rescheduled' where id = '00000000-0000-4000-8000-000000000001'; delete from nex_class_bookings where rescheduled_from is not null;
select ok('new booking removed: the old one is back, so it is not lost', names(), 'Mo Ved Rescheduled');
delete from nex_sheet_keys; select ok('a sheet can be shut out', ask(repeat('k', 64)), 'Not allowed');
