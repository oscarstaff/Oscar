-- NOT APPLIED - needs Sanny's go-ahead.
-- Yatra lock, step 5 of 5: fold the lock into nex_open(), the one check that Yatra's database rules already go through.
-- Apply AFTER steps 1 to 4 (see the run order in yatra-lock-1-schema.sql); it refuses to run unless steps 1 and 2 are in. Safe to run again.
-- Also apply AFTER passkey-second-step.sql: the two-step test in nex_open() is now public.nex_second_step_ok() (code-verified session, or a recent
-- passkey sign-in for someone with an authenticator app, not counting passkeys registered before that app), so this file cannot undo the passkey rule if it runs later.
--
-- WHY: nex_open() is the choke point. On the live project 133 policies use it (all but one wrapped as (select nex_open())), and so do:
--   - the views nex_placement_queue and nex_placement_ready. They are owner-run (no security_invoker), so they BYPASS the table
--     policies from step 3. Only a lock inside nex_open() closes them;
--   - the storage policies class_files_* and placement_files_*;
--   - nex_find_or_create_lead (security invoker; calls nex_open).
-- Putting `and coalesce(public.yatra_lock_ok(), true)` into nex_open() closes all of those at once, with no change to the callers.
-- yatra_lock_ok() is TRUE unless yatra_lock_config.mode = 'on' (and always true with no login: SQL editor, cron, service key), so while the
-- mode is 'off' or 'warn' this changes nothing anyone can see. coalesce(..., true) keeps nex_open() as it was if the function ever returned null.
-- Everything else about nex_open() is kept exactly as it is live today (language sql, stable, security definer, search_path), and
-- create or replace keeps the grants.
--
-- RECURSION CHECK (read from steps 1 and 2; nothing here can call nex_open back):
--   yatra_lock_ok()          reads yatra_lock_config, calls yatra_lock_eval()
--   yatra_lock_eval()        reads yatra_lock_config, yatra_lock_exempt, yatra_lock_passes, roster_shifts, roster_published, clock_log,
--                            staff_credentials, and calls current_staff_name(), yatra_lock_norm()
--   yatra_session_state()    calls yatra_lock_eval(), nex_admin_ok(), current_staff_name(); writes yatra_lock_log
--   yatra_lock_set_mode()    calls nex_admin_ok(), current_staff_name(); writes yatra_lock_config, yatra_lock_log
--   nex_admin_ok() -> is_current_user_yatra_admin() -> staff_settings, current_staff_name() -> staff_credentials
-- None of these calls nex_open(), has_app_access() or a nex_* table. The yatra_lock_* policies use only nex_admin_ok(),
-- current_staff_name() and yatra_lock_norm(). All of these functions are SECURITY DEFINER (owner runs them, so table policies are not
-- evaluated inside them), EXCEPT that this script cannot see whether current_staff_name() is security definer or invoker live.
-- *** FLAG: if current_staff_name() is SECURITY INVOKER AND a policy on staff_credentials / staff_settings / roster_shifts /
-- roster_published / clock_log uses nex_open(), then nex_open -> yatra_lock_ok -> eval -> current_staff_name -> that table -> nex_open
-- would loop. yatra-lock-preflight.sql (queries 12 and 13) checks both. Run them first. If either shows a problem, do not apply this file.

begin;

-- Refuse to run if an earlier step has not been applied
do $$ begin
  if to_regprocedure('public.yatra_lock_eval(boolean)') is null or to_regprocedure('public.yatra_lock_set_mode(text)') is null then
    raise exception 'Run yatra-lock-2-functions.sql first.';
  end if;
  if to_regclass('public.yatra_lock_config') is null or to_regclass('public.yatra_lock_passes') is null or to_regclass('public.yatra_lock_exempt') is null or to_regclass('public.yatra_lock_log') is null then
    raise exception 'Run yatra-lock-1-schema.sql (and then yatra-lock-2-functions.sql) first.';
  end if;
  if to_regprocedure('public.nex_second_step_ok()') is null then
    raise exception 'Run passkey-second-step.sql first (nex_second_step_ok() is missing).';
  end if;
  if to_regprocedure('public.yatra_lock_ok()') is null or to_regprocedure('public.yatra_session_state()') is null then
    raise exception 'Run yatra-lock-2-functions.sql first (yatra_lock_ok() is missing).';
  end if;
end $$;

-- 1. nex_open(): live body + the lock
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

-- 2. nex_lead_open(p_student): live body, with the lock as the first test. Locked means "not open" (false), the same
--    answer this function gives for a student who is not a lead.
create or replace function public.nex_lead_open(p_student uuid)
returns boolean
language sql
stable security definer
set search_path to 'public', 'pg_temp'
as $$
  select (select public.yatra_lock_ok())
     and not exists (select 1 from nex_class_bookings b where b.student_id = p_student and b.status in ('booked', 'attended'))
     and not exists (select 1 from nex_enrolments e where e.student_id = p_student and e.deleted_at is null and e.stage in ('hold', 'not_interested', 'docs_completed'))
     and coalesce((select paid_total from nex_student_paid where student_id = p_student), 0) < 200;
$$;

commit;

-- CHECKS: while mode is 'off' or 'warn', nex_open() gives what it gave before. With mode 'on' and a locked person it gives false:
--   select pg_get_functiondef('public.nex_open'::regproc);
--   select pg_get_functiondef('public.nex_lead_open(uuid)'::regprocedure);

-- ROLLBACK (removes the lock only). This restores nex_open() calling public.nex_second_step_ok(), so it is only valid while passkey-second-step.sql stays applied
-- (drop that function and this nex_open() breaks). To go all the way back to the original nex_open() with the aal2 test, paste the live body saved from
-- the PREFLIGHT query in passkey-second-step.sql (pg_get_functiondef('public.nex_open'::regproc)) instead of the nex_open() below.
-- nex_lead_open() below is the live body as it was on 7 Dec 2026. Run this FIRST of all the rollbacks (before steps 4, 3, 2 and 1):
-- begin;
--   create or replace function public.nex_open() returns boolean language sql stable security definer
--     set search_path to 'public', 'pg_temp'
--   as $$ select coalesce(public.has_app_access('nex'), false) and (not public.nex_mfa_required() or public.nex_second_step_ok()) $$;
--   create or replace function public.nex_lead_open(p_student uuid) returns boolean language sql stable security definer
--     set search_path to 'public'
--   as $$ select not exists (select 1 from nex_class_bookings b where b.student_id = p_student and b.status in ('booked','attended'))
--       and not exists (select 1 from nex_enrolments e where e.student_id = p_student and e.deleted_at is null and e.stage in ('hold','not_interested','docs_completed'))
--       and coalesce((select paid_total from nex_student_paid where student_id = p_student), 0) < 200; $$;
-- commit;
