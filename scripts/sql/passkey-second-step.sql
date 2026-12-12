-- APPLIED to the live project on 12 Dec 2026 (migration passkey_second_step_and_admin_tools). Safe to run again.
-- Passkey sign-in, database side. Safe to run again.
--
-- WHAT IT DOES
--   1. nex_second_step_ok(): the one test for "has this session done the second step?". True when the session is code-verified
--      (aal2), OR when it started with a passkey in the last 16 hours AND the person has a verified authenticator app (the bootstrap rule:
--      a passkey counts only for people who already set up the app, so adding the first passkey always takes password + code),
--      AND none of their passkeys was registered before that authenticator app (those do not count).
--      A passkey session is aal1 with amr [{method:'passkey', timestamp}], so the old aal2-only test would refuse it.
--   2. nex_open() calls nex_second_step_ok() in place of its aal2 test (written below from the live body read on 12 Dec 2026; the only change is that one test).
--   3. passkey_admin_log + two admin functions: list everyone's passkey count (with the passkeys themselves, so an admin can pick the lost one)
--      and remove one passkey for a staff member. Removing also ends that person's passkey-started sessions. Every removal is logged.
--      These three need nex_admin_ok() and, only while two-step is required (nex_mfa_required()), also nex_second_step_ok(). With two-step off an admin
--      is not asked for a second step here, the same as everywhere else. The service-role / SQL-editor path is not checked either way.
--
-- RUN ORDER: this file only. It already contains the nex_open() change. Do NOT also run yatra-lock-5-nex-open.sql for this: the live nex_open() already includes the opening-hours lock, so that file is not needed for passkeys.
-- Order of work: preflight (done 12 Dec 2026: the auth column names below all exist, auth.webauthn_credentials exists, authenticated can run nex_mfa_required()), then this file, then merge the code.
-- Dashboard settings (Authentication > Passkeys) are separate; see the plan.
--
-- PREFLIGHT (read-only; run these first and check the answers):
--   select to_regclass('auth.webauthn_credentials');                 -- must not be null (passkeys switched on for the project)
--   select pg_get_functiondef('public.nex_open'::regproc);           -- save this: it is the body to finish step 2 and the rollback
--   select pg_get_functiondef('public.nex_mfa_required'::regproc);
--   select has_function_privilege('authenticated', 'public.nex_mfa_required()', 'execute');   -- must be true: the passkey_admin_log policy calls it as the signed-in user
--   select pg_get_functiondef('public.nex_admin_reset_mfa(text)'::regprocedure);
--   select schemaname, tablename, policyname from pg_policies where qual ilike '%aal2%' or with_check ilike '%aal2%';   -- any other aal2 tests
--   select proname from pg_proc where prosrc ilike '%aal2%' and pronamespace = 'public'::regnamespace;                 -- functions that test aal2
--   select column_name, data_type from information_schema.columns where table_schema = 'auth'
--     and table_name in ('webauthn_credentials','mfa_factors','mfa_amr_claims','sessions') order by table_name, ordinal_position;
-- The auth.* column names used below (webauthn_credentials: id, user_id, friendly_name, created_at, last_used_at; mfa_factors: user_id,
-- factor_type, status, created_at; mfa_amr_claims: session_id, authentication_method; sessions: id, user_id) come from the Supabase Auth server
-- migrations, not from this project. Check them against the last query above before running.

begin;

do $$ begin
  if to_regclass('auth.webauthn_credentials') is null then
    raise exception 'Passkeys are not switched on for this project (auth.webauthn_credentials is missing). Turn them on under Authentication > Passkeys first.';
  end if;
  if to_regprocedure('public.nex_admin_ok()') is null or to_regprocedure('public.current_staff_name()') is null then
    raise exception 'nex_admin_ok() or current_staff_name() is missing. Run yatra-admin-flag.sql first.';
  end if;
end $$;

-- 1. the second-step test
create or replace function public.nex_second_step_ok()
returns boolean language sql stable security definer
set search_path to 'public','pg_temp'
as $$
  select coalesce(auth.jwt()->>'aal','') = 'aal2'
      or ( exists (
             select 1
             from jsonb_array_elements(case when jsonb_typeof(auth.jwt()->'amr') = 'array' then auth.jwt()->'amr' else '[]'::jsonb end) e
             where e->>'method' = 'passkey'
               and case when (e->>'timestamp') ~ '^[0-9]+$' then (e->>'timestamp')::bigint end
                   > extract(epoch from now())::bigint - 57600)
           and exists (select 1 from auth.mfa_factors f   -- bootstrap rule: remove this line if Sanny says no
                       where f.user_id = auth.uid() and f.factor_type = 'totp' and f.status = 'verified')
           -- passkeys registered before the authenticator app do not count (kept across a code reset, they stop counting;
           -- passkeys added after the app was set up still count)
           and not exists (select 1 from auth.webauthn_credentials w
                           join auth.mfa_factors f on f.user_id = w.user_id and f.factor_type = 'totp' and f.status = 'verified'
                           where w.user_id = auth.uid() and w.created_at < f.created_at) )
$$;
revoke all on function public.nex_second_step_ok() from public, anon;
grant execute on function public.nex_second_step_ok() to authenticated, service_role;

-- 2. nex_open(): the live body (read 12 Dec 2026) with ONE change, the aal test becomes nex_second_step_ok().
--   (was) and (not public.nex_mfa_required() or coalesce(auth.jwt()->>'aal', '') = 'aal2')
--   (now) and (not public.nex_mfa_required() or public.nex_second_step_ok())
-- If nex_open() has changed since, re-read it (pg_get_functiondef) and redo only that one line.
create or replace function public.nex_open()
returns boolean
language sql
stable security definer
set search_path to 'public', 'pg_temp'
as $$
  select coalesce(public.has_app_access('nex'), false)
     and (not public.nex_mfa_required() or public.nex_second_step_ok())
     and coalesce(public.yatra_lock_ok(), true)
$$;
-- ROLLBACK for this step (the live body before this change):
--   create or replace function public.nex_open() returns boolean language sql stable security definer set search_path to 'public','pg_temp' as $f$
--     select coalesce(public.has_app_access('nex'), false)
--        and (not public.nex_mfa_required() or coalesce(auth.jwt()->>'aal', '') = 'aal2')
--        and coalesce(public.yatra_lock_ok(), true) $f$;

-- 3. admin log and functions
create table if not exists public.passkey_admin_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor text not null, target text not null,
  passkey_id uuid, passkey_name text,
  action text not null default 'remove');
alter table public.passkey_admin_log enable row level security;
revoke all on public.passkey_admin_log from anon, public, authenticated;
grant select on public.passkey_admin_log to authenticated;
drop policy if exists passkey_admin_log_sel on public.passkey_admin_log;
create policy passkey_admin_log_sel on public.passkey_admin_log for select to authenticated using ((select public.nex_admin_ok()) and (not (select public.nex_mfa_required()) or (select public.nex_second_step_ok())));

-- Adds `items` to the plan's shape: the admin screen needs each passkey's id and name to pick the lost one.
drop function if exists public.nex_admin_passkey_roster();
create function public.nex_admin_passkey_roster()
returns table(staff_name text, passkeys int, last_used_at timestamptz, items jsonb)
language plpgsql stable security definer set search_path to 'public','pg_temp' as $$
begin
  if not coalesce(public.nex_admin_ok(), false) then raise exception 'Only admins can see passkeys.' using errcode='42501'; end if;
  if coalesce(auth.role(),'') not in ('','service_role') and coalesce(public.nex_mfa_required(), true) and not coalesce(public.nex_second_step_ok(), false) then
    raise exception 'Confirm your code or passkey first.' using errcode='P0001'; end if;
  return query select c.staff_name, count(w.id)::int, max(w.last_used_at),
                      coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'name', w.friendly_name, 'created_at', w.created_at, 'last_used_at', w.last_used_at)
                                         order by w.created_at) filter (where w.id is not null), '[]'::jsonb)
               from public.staff_credentials c left join auth.webauthn_credentials w on w.user_id = c.auth_uid
               group by c.staff_name order by 1;
end $$;

create or replace function public.nex_admin_remove_passkey(p_staff text, p_passkey uuid)
returns void language plpgsql security definer set search_path to 'public','pg_temp' as $$
declare v_uid uuid; v_name text;
begin
  if not coalesce(public.nex_admin_ok(), false) then raise exception 'Only admins can remove passkeys.' using errcode='42501'; end if;
  if coalesce(auth.role(),'') not in ('','service_role') and coalesce(public.nex_mfa_required(), true) and not coalesce(public.nex_second_step_ok(), false) then
    raise exception 'Confirm your code or passkey first.' using errcode='P0001'; end if;
  select auth_uid into v_uid from public.staff_credentials where staff_name = p_staff;
  if v_uid is null then raise exception 'No such staff member.'; end if;
  delete from auth.webauthn_credentials where id = p_passkey and user_id = v_uid returning friendly_name into v_name;
  if not found then raise exception 'Passkey not found.'; end if;
  delete from auth.sessions s where s.user_id = v_uid
    and exists (select 1 from auth.mfa_amr_claims a where a.session_id = s.id and a.authentication_method = 'passkey');
  insert into public.passkey_admin_log(actor, target, passkey_id, passkey_name)
    values (coalesce(public.current_staff_name(), 'sql editor'), p_staff, p_passkey, v_name);
end $$;
revoke all on function public.nex_admin_passkey_roster(), public.nex_admin_remove_passkey(text, uuid) from public, anon;
grant execute on function public.nex_admin_passkey_roster(), public.nex_admin_remove_passkey(text, uuid) to authenticated, service_role;

commit;

-- CHECKS (as an admin, signed in):
--   select * from public.nex_admin_passkey_roster();
--   select public.nex_second_step_ok();      -- true for a code-verified session
-- ROLLBACK: restore nex_open() to the live body saved from the PREFLIGHT query (only needed once step 2 is done), then:
-- begin;
--   drop function if exists public.nex_admin_remove_passkey(text, uuid);
--   drop function if exists public.nex_admin_passkey_roster();
--   drop table if exists public.passkey_admin_log;
--   drop function if exists public.nex_second_step_ok();   -- only after nex_open() and yatra-lock-5-nex-open.sql no longer call it
-- commit;
