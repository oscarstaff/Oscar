-- Scratch checks for payment-not-found.sql (THROWAWAY Postgres only). Made-up data. :rule is the file to test.
\set ON_ERROR_STOP 1
create role anon; create role authenticated; create role service_role; create schema auth;
create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
create function auth.role() returns text language sql as $$ select nullif(current_setting('t.role', true), '') $$;
create function public.current_staff_name() returns text language sql as $$ select 'Test Staff'::text $$;
create function public.nex_team_ok(text[]) returns boolean language sql as $$ select coalesce(current_setting('t.team', true), '') = any ($1) $$;
create function public.is_current_user_hub_admin() returns boolean language sql as $$ select coalesce(current_setting('t.hub', true), '') = 'on' $$;
create table public.staff_credentials (auth_uid uuid, team text);
create table public.nex_payments (id serial primary key, amount numeric, method text, verify_status text not null default 'confirmed', verified_by text, verified_at timestamptz, verify_note text,
  handover_status text, handover_by text, handover_at timestamptz, handover_note text, auto_verified boolean default false, auto_verified_by text, auto_verified_at timestamptz, auto_review_by text, auto_review_at timestamptz);
\i :rule
\i :rule
create trigger nex_pay_status before insert or update on public.nex_payments for each row execute function public.nex_pay_status();
create trigger zz_pay_auto_verify before insert on public.nex_payments for each row execute function public.nex_pay_auto_verify();
create function public.t(name text, team text, hub text, meth text, st text, note text, want text) returns void language plpgsql as $$
declare p public.nex_payments%rowtype; got text;
begin
  perform set_config('t.uid', '00000000-0000-0000-0000-000000000001', true), set_config('t.role', 'authenticated', true), set_config('t.team', team, true), set_config('t.hub', hub, true);
  insert into public.nex_payments (amount, method, verify_status, verify_note, handover_status) values (100, meth, coalesce(st, 'confirmed'), note, 'verified') returning * into p;
  got := concat_ws(' ', p.verify_status, coalesce(p.handover_status, '-'), case when p.auto_verified then 'auto' end, coalesce(p.verified_by, '-'), coalesce(p.verify_note, '-'));
  if got is distinct from want then raise exception 'FAIL %: got "%" wanted "%"', name, got, want; end if;
  raise notice 'ok %', name;
end $$;
select t('not found, card, Enrolment', 'Enrolment', '', 'Card', 'rejected', ' not on statement ', 'rejected - Test Staff not on statement');
select t('cash cannot be not found: it goes to the admins as before', 'Enrolment', '', ' CASH ', 'rejected', 'x', 'confirmed awaiting - -');
select t('not found, bank', 'Enrolment', '', 'Bank transfer', 'rejected', 'x', 'rejected - Test Staff x');
select t('not found, Accounts', 'Accounts', '', 'Card', 'rejected', 'x', 'rejected - Test Staff x');
select t('not found, hub admin: not verified at once', '', 'on', 'Bank transfer', 'rejected', 'x', 'rejected - Test Staff x');
select t('no reason: the mark is ignored, cash as before', 'Enrolment', '', 'Cash', 'rejected', '  ', 'confirmed awaiting - -');
select t('nobody can confirm their own bank payment this way', 'Enrolment', '', 'Bank transfer', 'confirmed', 'trust me', 'pending_verification - - -');
select t('normal cash as before', 'Enrolment', '', 'Cash', null, null, 'confirmed awaiting - -');
select t('normal card, other team as before', 'Enrolment', '', 'Card', null, null, 'pending_verification - - -');
select t('normal card, Processing as before', 'Processing', '', 'Card', null, null, 'confirmed - - -');
select t('hub admin cash as before', '', 'on', 'Cash', null, null, 'confirmed verified auto Test Staff Auto-verified: added by a hub admin');
do $$ declare s text; begin
  perform set_config('t.uid', '00000000-0000-0000-0000-000000000001', true), set_config('t.role', 'authenticated', true);
  update public.nex_payments set verify_status = 'confirmed', verify_note = 'changed' where id = 1 returning verify_status || verify_note into s;
  if s <> 'rejectednot on statement' then raise exception 'FAIL an edit changed the mark: %', s; end if; raise notice 'ok an ordinary edit cannot turn it into a confirmed payment';
  update public.nex_payments set amount = 90 where id = 3 returning verify_status into s; raise notice 'info bank amount edited after not found: %', s;
end $$;
