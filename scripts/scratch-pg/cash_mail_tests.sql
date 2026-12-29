-- Checks for cash-mail.sql (THROWAWAY Postgres only). Made-up data.
\set ON_ERROR_STOP 1
create role anon; create role authenticated; create role service_role; create schema auth;
create function f(k text) returns boolean language sql as $$ select coalesce(nullif(current_setting('t.' || k, true), ''), 'on') = 'on' $$;
create function auth.uid() returns uuid language sql as $$ select '00000000-0000-0000-0000-0000000000aa'::uuid where f('in') $$; grant usage on schema auth to authenticated;
create function current_staff_name() returns text language sql as $$ select 'Asha Sample' $$; create function yatra_lock_ok() returns boolean language sql as $$ select f('lock') $$;
create function nex_open() returns boolean language sql as $$ select f('open') $$; create function nex_can_act() returns boolean language sql as $$ select f('act') $$;
create function nex_touch() returns trigger language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
create function nex_audit_row() returns trigger language plpgsql as $$ begin return null; end $$; create function nex_live_ping_fn() returns trigger language plpgsql as $$ begin return null; end $$;
create table nex_payments (id uuid primary key, student_id uuid, amount numeric, paid_on date, method text, verify_status text, voided_at timestamptz, created_uid uuid, created_at timestamptz default now());
grant select, insert, update, delete on nex_payments to authenticated;
create function ok(n text, got text, want text) returns void language plpgsql as $$ begin if got is distinct from want then raise exception 'FAIL %: got "%" wanted "%"', n, got, want; end if; raise notice 'ok   %', n; end $$;
create function try(q text) returns text language plpgsql as $$ begin execute q; return 'done'; exception when others then return sqlstate; end $$;
create function u(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pay(n int, m text default 'Cash', v text default 'confirmed', who uuid default u(9), s uuid default u(8), at timestamptz default now()) returns void language sql as $$ insert into nex_payments values (u(n), s, 500, '2026-12-30', m, v, null, who, at) $$;
\i :s
\i :s
create function st(n int) returns text language sql as $$ select status from nex_cash_mail where payment_id = u(n) $$;
select pay(1); select ok('switched off: nothing is made', (select count(*)::text from nex_cash_mail), '0');
update nex_cash_mail_config set start_at = now() - interval '1 minute';
select pay(2), pay(3, ' cash '), pay(4, 'Bank transfer'), pay(5, 'Cash', 'pending_verification'), pay(6, 'Cash', 'confirmed', null), pay(7, 'Cash', 'confirmed', u(9), null), pay(10, 'Cash', 'confirmed', u(9), u(8), now() - interval '1 day');
select ok('cash on a student', st(2), 'open'); select ok('any spelling of cash', st(3), 'open'); select ok('a bank payment', st(4), null); select ok('not confirmed', st(5), null); select ok('an import', st(6), null); select ok('no student yet', st(7), null); select ok('from before', st(10), null);
update nex_payments set student_id = u(8) where id = u(7); select ok('linked to a student later', st(7), 'open'); update nex_payments set verify_status = 'confirmed' where id = u(5); select ok('confirmed later', st(5), 'open'); update nex_payments set method = 'Cash' where id = u(4); select ok('changed to cash', st(4), 'open');
update nex_payments set student_id = u(7) where id = u(10); select ok('an old one edited', st(10), null);
-- sending
select ok('claim', nex_cash_mail_claim(u(2), 'a@example.com', 'Asha', u(8), 500, '2026-12-30'), 'ok'); select ok('a second press', nex_cash_mail_claim(u(2), 'a@example.com', 'Ben', u(8), 500, '2026-12-30'), 'busy'); select ok('even when told to send again', nex_cash_mail_claim(u(2), 'a@example.com', 'Ben', u(8), 500, '2026-12-30', true), 'busy');
select nex_cash_mail_finish(u(2), 'sent'); select ok('sent', st(2), 'sent'); select ok('never twice', nex_cash_mail_claim(u(2), 'a@example.com', 'Ben', u(8), 500, '2026-12-30', true), 'sent'); select ok('with a time', (select (sent_at is not null)::text from nex_cash_mail where payment_id = u(2)), 'true');
select nex_cash_mail_claim(u(3), 'a@example.com', 'Asha', u(8), 500, '2026-12-30'); select nex_cash_mail_finish(u(3), 'open', 'refused'); select ok('refused: back on the list', st(3), 'open'); select ok('and can be tried again', nex_cash_mail_claim(u(3), 'a@example.com', 'Asha', u(8), 500, '2026-12-30'), 'ok');
select nex_cash_mail_finish(u(3), 'check'); select ok('unsure', nex_cash_mail_claim(u(3), 'a@example.com', 'Asha', u(8), 500, '2026-12-30'), 'maybe'); select ok('unsure, sent on purpose', nex_cash_mail_claim(u(3), 'a@example.com', 'Asha', u(8), 500, '2026-12-30', true), 'ok');
alter table nex_cash_mail disable trigger t_touch; update nex_cash_mail set updated_at = now() - interval '11 minutes' where payment_id = u(3); alter table nex_cash_mail enable trigger t_touch; select ok('stuck: may have gone', nex_cash_mail_claim(u(3), 'a@example.com', 'Asha', u(8), 500, '2026-12-30'), 'maybe');
update nex_payments set voided_at = now() where id = u(4); select ok('voided', nex_cash_mail_claim(u(4), 'a@example.com', 'Asha', u(8), 500, '2026-12-30'), 'gone'); delete from nex_payments where id = u(4); select ok('deleted', nex_cash_mail_claim(u(4), 'a@example.com', 'Asha', u(8), 500, '2026-12-30'), 'gone');
select ok('a bad result', try('select nex_cash_mail_finish(u(5), ''nope'')'), 'P0001');
select pay(30); select ok('another student since the preview', nex_cash_mail_claim(u(30), 'a@example.com', 'Asha', u(7), 500, '2026-12-30'), 'changed'); select ok('another amount', nex_cash_mail_claim(u(30), 'a@example.com', 'Asha', u(8), 400, '2026-12-30'), 'changed'); select ok('another date', nex_cash_mail_claim(u(30), 'a@example.com', 'Asha', u(8), 500, '2026-12-29'), 'changed'); select ok('nothing said', nex_cash_mail_claim(u(30), 'a@example.com', 'Asha', null, null, null), 'changed'); select ok('still waiting', st(30), 'open');
begin; select set_config('nex.pay_move', txid_current()::text, true); select pay(31); commit; select ok('part of an older payment being split', st(31), null);
-- staff
set role authenticated;
select ok('staff read it', (select (count(*) > 0)::text from nex_cash_mail), 'true'); select ok('cannot write it', try('update nex_cash_mail set status = ''sent'''), '42501'); select ok('cannot add', try('insert into nex_cash_mail (payment_id) values (u(1))'), '42501');
select ok('cannot claim', try('select nex_cash_mail_claim(u(5), ''a'', ''b'', u(8), 500, ''2026-12-30'')'), '42501'); select ok('cannot finish', try('select nex_cash_mail_finish(u(5), ''sent'')'), '42501'); select ok('cannot see the switch', try('select * from nex_cash_mail_config'), '42501');
select ok('mark by hand', try('select nex_cash_mail_mark(u(5), ''by_hand'')'), 'done'); select ok('twice', try('select nex_cash_mail_mark(u(5), ''not_needed'')'), 'P0001'); select ok('put back', try('select nex_cash_mail_mark(u(5), ''open'')'), 'done'); select ok('a sent one stays sent', try('select nex_cash_mail_mark(u(2), ''open'')'), 'P0001'); select ok('only those three', try('select nex_cash_mail_mark(u(5), ''sent'')'), 'P0001');
select ok('no such payment', try('select nex_cash_mail_mark(u(99), ''open'')'), 'P0001');
set t.act = 'off'; select ok('view only', try('select nex_cash_mail_mark(u(5), ''by_hand'')'), '42501'); set t.act = 'on'; set t.lock = 'off'; select ok('closed', try('select nex_cash_mail_mark(u(5), ''by_hand'')'), '42501'); select ok('closed: reads nothing', (select count(*)::text from nex_cash_mail), '0'); set t.lock = 'on';
set t.open = 'off'; select ok('no Yatra access', (select count(*)::text from nex_cash_mail), '0'); set t.open = 'on';
select pay(20); select ok('saving as staff still makes the row', st(20), 'open');
reset role; select ok('signed-out visitors have nothing', has_table_privilege('anon', 'nex_cash_mail', 'select')::text || has_function_privilege('anon', 'nex_cash_mail_mark(uuid,text)', 'execute')::text, 'falsefalse');
-- a fault in here never stops a payment
alter table nex_cash_mail rename to gone; select ok('a payment still saves', try('select pay(21)'), 'done');
