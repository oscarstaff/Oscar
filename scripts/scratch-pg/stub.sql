-- scratch stand-in for the live project: only what the payment files touch
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create role authenticator login noinherit; grant anon, authenticated, service_role to authenticator;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select nullif(current_setting('request.jwt.claim.role', true), '') $$;
grant usage on schema auth, public to anon, authenticated, service_role;
create table public.config (k text primary key, v text);
insert into public.config values ('view_only', 'off'), ('lock', 'open');
create table public.staff_settings (name text primary key, is_hub_admin boolean not null default false, is_yatra_admin boolean not null default false);
create table public.staff_credentials (staff_name text primary key, team text, auth_uid uuid unique);
grant select on public.staff_settings, public.staff_credentials, public.config to authenticated;
create function public.current_staff_name() returns text language sql stable security definer set search_path = public as $$ select staff_name from public.staff_credentials where auth_uid = auth.uid() $$;
create function public.is_current_user_hub_admin() returns boolean language sql stable security definer set search_path = public as $$ select coalesce((select is_hub_admin from public.staff_settings where name = public.current_staff_name()), false) $$;
create function public.nex_admin_ok() returns boolean language sql stable security definer set search_path = public as $$ select coalesce((select is_hub_admin or is_yatra_admin from public.staff_settings where name = public.current_staff_name()), false) $$;
create function public.nex_team_ok(t text[]) returns boolean language sql stable security definer set search_path = public as $$ select coalesce((select team = any (t) from public.staff_credentials where auth_uid = auth.uid()), false) $$;
create function public.nex_view_only() returns boolean language sql stable security definer set search_path = public as $$ select (select v from public.config where k = 'view_only') = 'on' $$;
create function public.yatra_lock_ok() returns boolean language sql stable security definer set search_path = public as $$ select (select v from public.config where k = 'lock') = 'open' $$;
create function public.nex_open() returns boolean language sql stable security definer set search_path = public as $$ select auth.uid() is not null $$;
create table public.nex_live_ping (id bigserial primary key, tbl text);
create function public.nex_live_ping_fn() returns trigger language plpgsql security definer as $$ begin insert into public.nex_live_ping (tbl) values (tg_table_name); return null; end $$;

create table public.nex_students (id uuid primary key default gen_random_uuid(), first_name text, last_name text, deleted_at timestamptz);
create table public.nex_enrolments (id uuid primary key default gen_random_uuid(), student_id uuid not null references public.nex_students, stage text, closed_at timestamptz, deleted_at timestamptz);
create table public.nex_payments (
  id uuid primary key default gen_random_uuid(), student_id uuid, enrolment_id uuid, payer_name text, amount numeric not null, paid_on date, method text, reference text, note text,
  created_by text, created_at timestamptz default now(), updated_at timestamptz default now(),
  verify_status text not null default 'confirmed', verified_by text, verified_at timestamptz, verify_note text, handover_status text, handover_by text, handover_at timestamptz, handover_note text,
  auto_verified boolean default false, auto_verified_by text, auto_verified_at timestamptz, auto_review_by text, auto_review_at timestamptz);
create table public.nex_payment_queue (id uuid primary key default gen_random_uuid(), enrolment_id uuid, payment_id uuid, processing_step text default 'draft_not_made', queue_status text, instalment_no integer, updated_by text, updated_at timestamptz default now());
create table public.nex_refunds (id uuid primary key default gen_random_uuid(), payment_id uuid, enrolment_id uuid not null, amount numeric, reason text, approved_by text, refunded_on date, created_by text, created_at timestamptz default now());
create table public.nex_student_paid (student_id uuid primary key, paid_total numeric not null default 0);
grant select, insert, update, delete on public.nex_students, public.nex_enrolments, public.nex_payments, public.nex_payment_queue, public.nex_refunds to authenticated;
grant select on public.nex_student_paid to authenticated;

create function public.nex_recalc_paid(p uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if p is null then return; end if;
  insert into public.nex_student_paid (student_id, paid_total) values (p, coalesce((select sum(amount) from public.nex_payments where student_id = p and verify_status = 'confirmed'), 0))
  on conflict (student_id) do update set paid_total = excluded.paid_total;
end $$;
create function public.nex_paid_after_payment() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then perform public.nex_recalc_paid(old.student_id); end if;
  if tg_op in ('UPDATE', 'INSERT') then perform public.nex_recalc_paid(new.student_id); end if;
  return null;
end $$;
create trigger t_paid_payment after insert or update or delete on public.nex_payments for each row execute function public.nex_paid_after_payment();
create function public.nex_touch() returns trigger language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
create trigger t_touch before update on public.nex_payments for each row execute function public.nex_touch();
create function public.nex_pay_status() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and coalesce(current_setting('nex.pay_verify', true), '') <> 'on' then
    new.verify_status := old.verify_status; new.verified_by := old.verified_by; new.verified_at := old.verified_at; new.verify_note := old.verify_note;
  end if;
  return new;
end $$;
create trigger nex_pay_status before update on public.nex_payments for each row execute function public.nex_pay_status();
create function public.nex_pay_guard() returns trigger language plpgsql security invoker as $$
begin
  if auth.uid() is null then return coalesce(new, old); end if;
  if not (public.nex_team_ok(array['Processing', 'Accounts']) or public.nex_admin_ok()) then raise exception 'Only the Processing and Accounts teams can change payments.'; end if;
  return coalesce(new, old);
end $$;
create trigger nex_pay_guard before insert or update or delete on public.nex_payments for each row execute function public.nex_pay_guard();
-- the Accounts acknowledge function (only touches auto_review_*)
create function public.nex_ack_stub(p uuid) returns void language plpgsql security definer set search_path = public as $$ begin update public.nex_payments set auto_review_by = 'Test Accounts', auto_review_at = now() where id = p; end $$;
grant execute on function public.nex_ack_stub(uuid) to authenticated;
