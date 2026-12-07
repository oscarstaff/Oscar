-- READ ONLY (select statements only). Run these in the SQL editor before and after the Yatra lock files, one block at a time.
-- They re-check the facts the lock was designed around. Nothing here changes anything.
-- Full run order: this file  ->  yatra-lock-1-schema.sql  ->  2-functions  ->  [mode Warn, watch the list]  ->  roster-published-lead-only.sql
--                  ->  3-enforce  ->  4-rpc-guards  ->  5-nex-open  ->  mode On. (Five yatra-lock files in all.)

-- 1. Roster statuses (only assigned and pending_release can count; open never does)
select status, count(*) from public.roster_shifts group by status order by 2 desc;

-- 2. Roster names that do not match any login (after trim + lower case + collapsed spaces). Should be EMPTY.
--    A name listed here is locked out the moment the lock is On.
select r.staff_name, count(*) as shifts
  from public.roster_shifts r
 where r.status in ('assigned', 'pending_release')
   and not exists (select 1 from public.staff_credentials c
                    where btrim(regexp_replace(lower(c.staff_name), '\s+', ' ', 'g')) = btrim(regexp_replace(lower(r.staff_name), '\s+', ' ', 'g')))
 group by r.staff_name order by 2 desc;

-- 3. Which weeks have shifts and are NOT published. Anyone rostered in an unpublished week is locked out while "require published" is on.
select w.week_start, count(*) as shifts,
       exists (select 1 from public.roster_published p where p.week_start = w.week_start) as published
  from (select date_trunc('week', shift_date::timestamp)::date as week_start
          from public.roster_shifts
         where shift_date >= (now() at time zone 'Australia/Sydney')::date - 7 and status in ('assigned', 'pending_release')) w
 group by w.week_start order by w.week_start;

-- 4. Overnight shifts (end time not after start time). The editor does not allow them today; the lock handles them anyway.
select staff_name, shift_date, start_time, end_time from public.roster_shifts where end_time <= start_time order by shift_date desc limit 20;

-- 4b. clock_log names (last 30 days) with no exact match in staff_credentials. The lock reads clock_log by EXACT staff_name, so anyone listed
--     here can never count as clocked in. Fix the name in clock_log or in staff_credentials before the lock goes On.
select c.staff_name, count(*) as punches, max(c.ts) as last_punch
  from public.clock_log c
 where c.ts > now() - interval '30 days'
   and not exists (select 1 from public.staff_credentials sc where sc.staff_name = c.staff_name)
 group by c.staff_name order by 2 desc;

-- 5. Today's staff: rostered today, and whether the newest clock_log row is an 'in' from today (what the lock would see)
select r.staff_name, r.start_time, r.end_time,
       (select c.action || ' ' || to_char(c.ts at time zone 'Australia/Sydney', 'DD Mon HH24:MI') from public.clock_log c where c.staff_name = r.staff_name order by c.ts desc limit 1) as latest_punch
  from public.roster_shifts r
 where r.shift_date = (now() at time zone 'Australia/Sydney')::date and r.status in ('assigned', 'pending_release')
 order by r.staff_name;

-- 6. Staff with no team (only_teams treats them as outside the list) and with no auth link (current_staff_name() would be empty)
select staff_name, team, auth_uid is not null as has_login from public.staff_credentials where coalesce(btrim(team), '') = '' or auth_uid is null order by 1;

-- 7. Tables the lock will cover (base tables) and the ones it cannot (views, or no row level security)
select c.relname, c.relkind, c.relrowsecurity as rls_on
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relname like 'nex\_%' and c.relkind in ('r', 'p', 'v', 'm') order by c.relkind, c.relname;

-- 8. The functions step 4 will guard (all overloads) and their language / type
select p.proname, pg_get_function_identity_arguments(p.oid) as args, l.lanname, p.prosecdef as security_definer, p.prorettype::regtype as returns,
       pg_get_functiondef(p.oid) like '%yatra_lock_ok%' as already_guarded
  from pg_proc p join pg_language l on l.oid = p.prolang
 where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
   and p.proname in ('nex_get_details','nex_save_details','nex_mark_attendance','nex_queue_welcome','nex_verify_payment','nex_verify_cash_handover',
                     'nex_lead_open','nex_wipe_student','nex_recalc_paid','nex_tick_enrolment_form','nex_lead_fu_refresh','nex_placement_docs_gate')
 order by 1, 2;

-- 9. Triggers on clock_log and roster_shifts (the new ones must come after the existing two, by name)
select event_object_table as tbl, trigger_name, event_manipulation as event, action_timing as timing
  from information_schema.triggers where event_object_table in ('clock_log', 'roster_shifts') order by 1, 2;

-- 10. Who can touch clock_log and roster_shifts (policies), and any anon access (should be none)
select tablename, policyname, cmd, roles from pg_policies where tablename in ('clock_log', 'roster_shifts', 'roster_published') order by 1, 2;
select grantee, table_name, privilege_type from information_schema.role_table_grants
 where table_schema = 'public' and grantee = 'anon' and table_name in ('clock_log', 'roster_shifts', 'roster_published') order by 2, 3;

-- 11. After step 1 and 2: the settings row, and who is on the overseas list
select * from public.yatra_lock_config;
select * from public.yatra_lock_exempt order by staff_name;

-- 12. nex_open(): the choke point step 5 changes. Its definition, and every policy / view / function that depends on it.
select pg_get_functiondef('public.nex_open'::regproc);
select schemaname, tablename, policyname, cmd, roles,
       (tablename not like 'nex\_%') as not_a_nex_table   -- true = step 5 will lock this table too (check each one is meant to be locked)
  from pg_policies where (coalesce(qual, '') || coalesce(with_check, '')) like '%nex_open%' order by not_a_nex_table desc, 1, 2, 3;
select p.proname, p.prosecdef as security_definer from pg_proc p
 where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.prosrc like '%nex_open%' order by 1;

-- 13. Recursion check for step 5. Must show NO policy using nex_open() on these tables, and all four functions security definer (prosecdef = true).
--     If either is wrong, do not apply step 5 (see its header).
select tablename, policyname from pg_policies
 where tablename in ('staff_credentials', 'staff_settings', 'roster_shifts', 'roster_published', 'clock_log', 'app_access')
   and (coalesce(qual, '') || coalesce(with_check, '')) like '%nex_open%';
select proname, prosecdef from pg_proc
 where pronamespace = 'public'::regnamespace and proname in ('current_staff_name', 'nex_admin_ok', 'is_current_user_yatra_admin', 'is_current_user_hub_admin', 'has_app_access') order by 1;

-- 14. Views: security_invoker or owner-run? (reloptions has security_invoker=true when it follows the table policies; empty means owner-run and bypasses them)
select c.relname, c.reloptions from pg_class c join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind = 'v' and c.relname like 'nex\_%' order by 1;

-- 15. Security-definer functions that signed-in staff can run and that carry neither the lock nor nex_open (candidates for a guard; uses the body text only)
select p.proname, pg_get_function_identity_arguments(p.oid) as args, l.lanname
  from pg_proc p join pg_language l on l.oid = p.prolang
 where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and p.prosecdef
   and has_function_privilege('authenticated', p.oid, 'execute')
   and p.prosrc not like '%yatra_lock_ok%' and p.prosrc not like '%nex_open%'
   and p.proname like 'nex\_%' order by 1, 2;

-- 16. staff_credentials: policies, and the trigger that stops people changing their own name, team, login link or admin flags
select policyname, cmd, roles, qual, with_check from pg_policies where tablename = 'staff_credentials' order by 1;
select tgname, pg_get_triggerdef(oid) from pg_trigger where tgrelid = 'public.staff_credentials'::regclass and not tgisinternal order by 1;

-- 17. Anything open to anon or public on the nex_* tables (should be only the form-intake paths you expect)
select tablename, policyname, cmd, roles from pg_policies
 where tablename like 'nex\_%' and (roles && array['anon', 'public']::name[]) order by 1, 2;

-- 18. call_log: its policies and whether rows carry student_id (the lock covers only student-linked calls)
select policyname, cmd, roles, qual from pg_policies where tablename = 'call_log' order by 1;
select count(*) filter (where student_id is not null) as linked_to_student, count(*) as all_calls from public.call_log;

-- 19. roster_published policies (step: roster-published-lead-only.sql changes these)
select policyname, cmd, roles, qual, with_check from pg_policies where tablename = 'roster_published' order by 1;

-- 20. Triggers on call_log, staff_credentials, app_access and staff_settings: are they security definer, and does their source touch nex_ tables?
--     (A trigger that writes a nex_* table as the signed-in person would be blocked while the lock is On.)
select c.relname as on_table, t.tgname, p.proname as function, p.prosecdef as security_definer, p.prosrc like '%nex\_%' as mentions_nex
  from pg_trigger t
  join pg_class c on c.oid = t.tgrelid
  join pg_proc p on p.oid = t.tgfoid
 where not t.tgisinternal and c.relnamespace = 'public'::regnamespace
   and c.relname in ('call_log', 'staff_credentials', 'app_access', 'staff_settings')
 order by 1, 2;
