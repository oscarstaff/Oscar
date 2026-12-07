-- NOT APPLIED - needs Sanny's go-ahead.
-- Yatra lock, step 3 of 5: the database refuses to read or write the Yatra (nex_*) tables unless yatra_lock_ok() says yes.
-- Needs steps 1 and 2. Safe to run again. While yatra_lock_config.mode is 'off' or 'warn', yatra_lock_ok() is always true,
-- so applying this file changes nothing you can see until an admin switches the lock to On.
--
-- How: one RESTRICTIVE policy per table. A restrictive policy is ANDed with the policies that are already there, so nobody gets
-- more access, only less. The (select ...) wrapper makes Postgres run the check once per statement instead of once per row
-- (needed for nex_students and nex_audit, which have many rows).
-- It only applies to the 'authenticated' role (signed-in staff). The service key, the SQL editor and edge functions using the
-- service key are not affected. Anonymous form intake (anon key) is not affected either.
--
-- Not given a policy HERE on purpose: nex_config, nex_live_ping, nex_status_options, nex_doc_types, nex_facilities, nex_intake_keys
-- (reference / boot tables, and the form-sync tables that the anon intake uses).
-- BUT read this with step 5: once yatra-lock-5-nex-open.sql is applied, nex_open() itself says no while the lock is On, so any of those
-- tables whose existing policy calls nex_open() (nex_status_options, nex_doc_types, nex_facilities, the nex_live_ping read policy, and
-- so on) IS locked in 'on' mode too. nex_config and nex_intake_keys are not affected (their policies do not go through nex_open()).
-- VIEWS cannot have policies. nex_name_twins is security_invoker, so it follows the policies of the tables under it. But
-- nex_placement_queue and nex_placement_ready are OWNER-RUN (no security_invoker): they bypass the table policies below. They are
-- protected only through nex_open(), which yatra-lock-5-nex-open.sql changes to include the lock. Apply step 5 as well.
-- call_log (shared with DialTrac) gets its own, narrower policy at the end: only calls linked to a student are locked.
-- Also not covered: roster_shifts, roster_published, clock_log, staff_credentials, staff_settings, app_access, yatra_lock_*.
-- A person must always be able to clock in, read their own roster and see the lock screen.
--
-- *** FOR SANNY TO REVIEW BEFORE APPLYING ***
-- nex_form_responses, nex_enrolment_form_log (and the nex_form_intake / nex_enrolment_form_intake functions that write them):
-- the Google Apps Script form sync (scripts/enrolment-form-sync.gs, self-placement-form-sync.gs) calls those functions with the
-- ANON key, so this policy (which names only 'authenticated') should not touch it. Staff reading these two tables in Yatra's
-- Placement screen are covered, and are locked like everything else. If you want the intake tables left alone completely, delete
-- the two names from the list below before running.

begin;

-- Refuse to run if an earlier step has not been applied
do $$ begin
  if to_regclass('public.yatra_lock_config') is null then
    raise exception 'Run yatra-lock-1-schema.sql (and then yatra-lock-2-functions.sql) first.';
  end if;
  if to_regprocedure('public.yatra_lock_ok()') is null or to_regprocedure('public.yatra_session_state()') is null then
    raise exception 'Run yatra-lock-2-functions.sql first (yatra_lock_ok() is missing).';
  end if;
end $$;

do $$
declare
  t text;
  kind "char";
  rls boolean;
  covered text[] := array[
    'nex_agents', 'nex_audit', 'nex_batch_facilities', 'nex_batches', 'nex_blacklist', 'nex_class_bookings',
    'nex_class_confirm_mail', 'nex_class_sessions', 'nex_email_log', 'nex_enrolment_docs', 'nex_enrolment_form_log',
    'nex_enrolment_merge_log', 'nex_enrolments', 'nex_followups', 'nex_form_responses', 'nex_lead_followup',
    'nex_learnforge_dir', 'nex_learnforge_link', 'nex_learnforge_sync', 'nex_logbook_receipts', 'nex_mail_attachments',
    'nex_name_keys', 'nex_payment_queue', 'nex_payments', 'nex_placement_doc_mail', 'nex_placement_email_log', 'nex_placement_profile',
    'nex_placement_requests', 'nex_placements', 'nex_qualifications', 'nex_refunds', 'nex_status_history',
    'nex_student_details', 'nex_student_notes', 'nex_student_paid', 'nex_students', 'nex_tasks', 'nex_trainers',
    'nex_view_log', 'nex_welcome_mail'
  ];
begin
  foreach t in array covered loop
    select c.relkind, c.relrowsecurity into kind, rls
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relname = t;
    if kind is null then
      raise notice 'skipped % (not found)', t;
    elsif kind not in ('r', 'p') then
      raise notice 'skipped % (not a base table: relkind %)', t, kind;
    else
      if not rls then
        -- a table with no row level security would be left wide open by a restrictive policy alone; do not change it silently
        raise notice 'WARNING % has row level security OFF, so the lock cannot cover it. Not changed.', t;
        continue;
      end if;
      execute format('drop policy if exists yatra_lock_hours on public.%I', t);
      execute format('create policy yatra_lock_hours on public.%I as restrictive for all to authenticated using ((select public.yatra_lock_ok())) with check ((select public.yatra_lock_ok()))', t);
      raise notice 'covered %', t;
    end if;
    kind := null;
  end loop;
end $$;

-- call_log is shared with DialTrac, so only calls that are linked to a student (student_id is set) are locked.
-- General calls (no student) keep working at any time. Same wrapper rule: (select ...) so the check runs once per statement.
drop policy if exists yatra_lock_hours_calls on public.call_log;
create policy yatra_lock_hours_calls on public.call_log as restrictive for all to authenticated
  using (student_id is null or (select public.yatra_lock_ok()))
  with check (student_id is null or (select public.yatra_lock_ok()));

commit;

-- CHECK what is covered:
--   select tablename from pg_policies where policyname = 'yatra_lock_hours' order by 1;
-- Tables that exist but are not covered (read through the list above to be sure each one is meant to be left out):
--   select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
--    where n.nspname = 'public' and c.relkind in ('r','p') and c.relname like 'nex\_%'
--      and not exists (select 1 from pg_policies p where p.tablename = c.relname and p.policyname = 'yatra_lock_hours') order by 1;

-- ROLLBACK (one drop per table; or loop):
-- STEP 0: run the STEP 5 rollback FIRST (nex_open() and nex_lead_open() call yatra_lock_ok()), then the step 4 and step 3 rollbacks, then this one.
-- do $$ declare r record; begin
--   for r in select schemaname, tablename from pg_policies where policyname = 'yatra_lock_hours' loop
--     execute format('drop policy yatra_lock_hours on %I.%I', r.schemaname, r.tablename);
--   end loop;
-- end $$;
-- drop policy if exists yatra_lock_hours_calls on public.call_log;   -- the student-linked-calls rule
