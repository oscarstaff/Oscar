-- Scratch checks for payment-duplicates.sql (THROWAWAY Postgres only). Made-up data.
\set ON_ERROR_STOP 1
create role anon; create role authenticated; create schema auth; grant usage on schema public, auth to anon, authenticated;
create function auth.role() returns text language sql as $$ select nullif(current_setting('t.role', true), '') $$; create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
create function yatra_lock_ok() returns boolean language sql as $$ select true $$; create function nex_open() returns boolean language sql as $$ select true $$; create function nex_can_act() returns boolean language sql as $$ select coalesce(current_setting('t.view', true), '') <> 'on' $$;
create function current_staff_name() returns text language sql as $$ select 'Test Staff'::text $$; create function nex_team_ok(text[]) returns boolean language sql as $$ select coalesce(current_setting('t.team', true), '') = any ($1) $$;
create table nex_payments(id uuid primary key, student_id int, amount numeric, method text, verify_status text, verified_by text, verified_at timestamptz, verify_note text, handover_status text, handover_by text, handover_at timestamptz, handover_note text, auto_verified boolean default false, auto_verified_by text, auto_verified_at timestamptz, auto_review_by text, auto_review_at timestamptz);

\i :rule
\i :rule
create trigger nex_pay_status before insert or update on nex_payments for each row execute function nex_pay_status();
create trigger zz_guard before update on nex_payments for each row when (old.auto_verified is distinct from new.auto_verified or old.auto_verified_by is distinct from new.auto_verified_by or old.auto_verified_at is distinct from new.auto_verified_at or old.auto_review_by is distinct from new.auto_review_by or old.auto_review_at is distinct from new.auto_review_at) execute function nex_pay_auto_cols_guard();
grant all on nex_payments to authenticated;
create function u(int) returns uuid language sql as $$ select ('00000000-0000-4000-8000-00000000000' || $1)::uuid $$;
insert into nex_payments(id, student_id, amount, method, verify_status, verified_by, handover_status, handover_by, handover_note, auto_verified, auto_verified_by, auto_verified_at) select u(g), case when g = 6 then 2 when g = 7 then null else 1 end, 200, 'Cash', 'confirmed', 'Hub', 'verified', 'Hub', 'Not checked', true, 'Hub', now() from generate_series(1, 7) g;
create function public.ok(n text, got text, want text) returns void language plpgsql as $$ begin if got is distinct from want then raise exception 'FAIL %: got "%" wanted "%"', n, got, want; end if; raise notice 'ok %', n; end $$;
create function public.err(q text) returns text language plpgsql as $$ begin execute q; return 'saved'; exception when others then return 'refused'; end $$;
create function st(int) returns text language sql as $$ select concat_ws('/', method, verify_status, coalesce(handover_status, '-'), auto_verified, coalesce(auto_verified_by, '-')) from nex_payments where id = u($1) $$;
set t.role = 'authenticated'; set t.uid = '11111111-1111-4111-8111-111111111111'; set role authenticated;
update nex_payments set method = 'Bank transfer' where id = u(1); select ok('cash changed to bank transfer: waits for Accounts, no cash marks left', st(1), 'Bank transfer/pending_verification/-/f/-');
update nex_payments set method = 'Card' where id = u(2); select ok('cash changed to card: the same', st(2), 'Card/pending_verification/-/f/-');
update nex_payments set amount = 250 where id = u(3); select ok('still cash: nothing changes', st(3), 'Cash/confirmed/verified/t/Hub');
select ok('the marks cannot be changed by hand, nor slipped in with a method change', err('update nex_payments set auto_verified = false where id = u(3)') || err('update nex_payments set auto_review_by = ''x'' where id = u(3)'), 'refusedrefused');
select ok('sent as confirmed with the change: it still waits', err('update nex_payments set method = ''Card'', verify_status = ''confirmed'', auto_verified = true where id = u(4)') || st(4), 'savedCard/pending_verification/-/f/-');
select ok('only Accounts say they are different', err('select nex_payments_different(u(1), array[u(2)])'), 'refused'); set t.team = 'Accounts'; set t.view = 'on'; select ok('not while view-only', err('select nex_payments_different(u(1), array[u(2)])'), 'refused'); set t.view = '';
select ok('saved once whichever way round; not for another student, yes for one with no student yet', nex_payments_different(u(2), array[u(1)]) || ',' || nex_payments_different(u(1), array[u(2)]) || ',' || nex_payments_different(u(1), array[u(6)]) || ',' || nex_payments_different(u(1), array[u(7)]), '1,0,0,1');
select ok('nobody writes the table directly', err('insert into nex_payment_different(payment_a, payment_b) values (u(3), u(4))'), 'refused');
set role anon; select ok('signed out: nothing', err('select * from nex_payment_different') || err('select nex_payments_different(u(1), array[u(2)])'), 'refusedrefused');
