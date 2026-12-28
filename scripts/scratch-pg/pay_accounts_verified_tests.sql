-- Scratch checks for payment-accounts-verified.sql (THROWAWAY Postgres only). Made-up data. :rule is the file to test.
\set ON_ERROR_STOP 1
create role anon; create role authenticated; create role service_role; create schema auth;
create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
create function auth.role() returns text language sql as $$ select nullif(current_setting('t.role', true), '') $$;
create function public.current_staff_name() returns text language sql as $$ select 'Test Staff'::text $$;
create function public.nex_team_ok(text[]) returns boolean language sql as $$ select coalesce(current_setting('t.hub', true), '') in ('on', 'yatra') or coalesce(current_setting('t.team', true), '') = any ($1) $$;
create function public.is_current_user_hub_admin() returns boolean language sql as $$ select coalesce(current_setting('t.hub', true), '') = 'on' $$;
create function public.nex_admin_ok() returns boolean language sql as $$ select coalesce(current_setting('t.hub', true), '') in ('on', 'yatra') $$;
create table public.staff_credentials (auth_uid uuid, team text);
create table public.nex_payments (id serial primary key, amount numeric, method text, verify_status text not null default 'confirmed', verified_by text, verified_at timestamptz, verify_note text,
  handover_status text, handover_by text, handover_at timestamptz, handover_note text, auto_verified boolean default false, auto_verified_by text, auto_verified_at timestamptz, auto_review_by text, auto_review_at timestamptz);
\i :base
\i :cash
\i :rule
\i :rule
create trigger nex_pay_status before insert or update on public.nex_payments for each row execute function public.nex_pay_status();
create trigger zz_pay_auto_verify before insert on public.nex_payments for each row execute function public.nex_pay_auto_verify();
create function public.t(name text, team text, hub text, meth text, st text, note text, want text) returns void language plpgsql as $$
declare p public.nex_payments%rowtype; got text;
begin
  perform set_config('t.uid', '00000000-0000-0000-0000-000000000001', true), set_config('t.role', 'authenticated', true), set_config('t.team', team, true), set_config('t.hub', hub, true);
  delete from public.staff_credentials; insert into public.staff_credentials values ('00000000-0000-0000-0000-000000000001', team), ('00000000-0000-0000-0000-000000000002', 'Accounts');
  insert into public.nex_payments (amount, method, verify_status, verify_note, handover_status) values (100, meth, coalesce(st, 'confirmed'), note, 'verified') returning * into p;
  got := concat_ws(' ', p.verify_status, coalesce(p.handover_status, '-'), case when p.auto_verified then 'auto' end, coalesce(p.verified_by, '-'), coalesce(p.verify_note, '-'));
  if got is distinct from want then raise exception 'FAIL %: got "%" wanted "%"', name, got, want; end if;
  raise notice 'ok %', name;
end $$;
select t('hub admin Bank transfer: waits', '', 'on', 'Bank transfer', 'confirmed', 'trust me', 'pending_verification - - -');
select t('hub admin on Accounts, Bank transfer: verified at once', 'Accounts', 'on', 'Bank transfer', null, null, 'confirmed - Test Staff Added by Accounts');
select t('Accounts, not an admin, Bank transfer: verified at once', 'Accounts', '', 'Bank transfer', null, null, 'confirmed - Test Staff Added by Accounts');
select t('Yatra admin Bank transfer: waits', '', 'yatra', 'Bank transfer', null, null, 'pending_verification - - -');
select t('Processing Bank transfer: as before', 'Processing', '', 'Bank transfer', null, null, 'pending_verification - - -');
select t('Enrolment Bank transfer: as before', 'Enrolment', '', 'Bank transfer', null, null, 'pending_verification - - -');
select t('hub admin Card: waits', '', 'on', 'Card', 'confirmed', 'trust me', 'pending_verification - - -');
select t('hub admin on Accounts, Card: verified at once', 'Accounts', 'on', 'Card', null, null, 'confirmed - Test Staff Added by Accounts');
select t('Accounts, not an admin, Card: verified at once', 'Accounts', '', 'Card', null, null, 'confirmed - Test Staff Added by Accounts');
select t('Yatra admin Card: waits', '', 'yatra', 'Card', null, null, 'pending_verification - - -');
select t('Processing Card: as before', 'Processing', '', 'Card', null, null, 'confirmed - - -');
select t('Enrolment Card: as before', 'Enrolment', '', 'Card', null, null, 'pending_verification - - -');
select t('hub admin Agent: waits', '', 'on', 'Agent', 'confirmed', 'trust me', 'pending_verification - - -');
select t('hub admin on Accounts, Agent: verified at once', 'Accounts', 'on', 'Agent', null, null, 'confirmed - Test Staff Added by Accounts');
select t('Accounts, not an admin, Agent: verified at once', 'Accounts', '', 'Agent', null, null, 'confirmed - Test Staff Added by Accounts');
select t('Yatra admin Agent: waits', '', 'yatra', 'Agent', null, null, 'pending_verification - - -');
select t('Processing Agent: as before', 'Processing', '', 'Agent', null, null, 'confirmed - - -');
select t('Enrolment Agent: as before', 'Enrolment', '', 'Agent', null, null, 'pending_verification - - -');
select t('hub admin Other: waits', '', 'on', 'Other', 'confirmed', 'trust me', 'pending_verification - - -');
select t('hub admin on Accounts, Other: verified at once', 'Accounts', 'on', 'Other', null, null, 'confirmed - Test Staff Added by Accounts');
select t('Accounts, not an admin, Other: verified at once', 'Accounts', '', 'Other', null, null, 'confirmed - Test Staff Added by Accounts');
select t('Yatra admin Other: waits', '', 'yatra', 'Other', null, null, 'pending_verification - - -');
select t('Processing Other: as before', 'Processing', '', 'Other', null, null, 'confirmed - - -');
select t('Enrolment Other: as before', 'Enrolment', '', 'Other', null, null, 'pending_verification - - -');
select t('hub admin cash: verified at once', '', 'on', 'Cash', null, null, 'confirmed verified auto Test Staff Auto-verified: added by a hub admin');
select t('hub admin cash, odd spelling', '', 'on', ' CASH ', null, null, 'confirmed verified auto Test Staff Auto-verified: added by a hub admin');
select t('Yatra admin cash: handover check as before', '', 'yatra', 'Cash', null, null, 'confirmed awaiting - -');
select t('Enrolment cash as before', 'Enrolment', '', 'Cash', null, null, 'confirmed awaiting - -');
select t('hub admin, no method: waits', '', 'on', '', null, null, 'pending_verification - - -');
select t('hub admin, not found: as before', '', 'on', 'Card', 'rejected', 'x', 'rejected - Test Staff x');
select t('Accounts cash, not an admin: handover check as before', 'Accounts', '', 'Cash', null, null, 'confirmed awaiting - -');
select t('Accounts, not found stays not found', 'Accounts', 'on', 'Card', 'rejected', 'x', 'rejected - Test Staff x');
select t('Accounts typed with spaces and capitals', ' ACCOUNTS ', 'on', 'Bank transfer', null, null, 'confirmed - Test Staff Added by Accounts');
do $$ declare i int; s text; begin   -- a changed amount waits again
  perform set_config('t.uid', '00000000-0000-0000-0000-000000000001', true), set_config('t.role', 'authenticated', true); insert into public.nex_payments (amount, method) values (5, 'Bank transfer') returning id into i;
  update public.nex_payments set amount = 6 where id = i returning verify_status into s; if s <> 'pending_verification' then raise exception 'FAIL edit: %', s; end if; raise notice 'ok a changed amount waits again';
end $$;
do $$ declare s text; begin   -- no login (imports and the SQL editor): untouched
  perform set_config('t.uid', '', true), set_config('t.role', '', true), set_config('t.hub', '', true);
  insert into public.nex_payments (amount, method, verify_status) values (5, 'Bank transfer', 'confirmed') returning verify_status into s;
  if s <> 'confirmed' then raise exception 'FAIL import changed: %', s; end if; raise notice 'ok imports as before';
end $$;
