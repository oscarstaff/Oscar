-- READ ONLY (select statements only). Run these in the SQL editor before and after the Yatra lock files, one block at a time.
-- They re-check the facts the lock was designed around. Nothing here changes anything.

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
select date_trunc('week', s.shift_date::timestamp)::date as week_start, count(*) as shifts,
       exists (select 1 from public.roster_published p where p.week_start = date_trunc('week', s.shift_date::timestamp)::date) as published
  from public.roster_shifts s
 where s.shift_date >= (now() at time zone 'Australia/Sydney')::date - 7 and s.status in ('assigned', 'pending_release')
 group by 1 order by 1;

-- 4. Overnight shifts (end time not after start time). The editor does not allow them today; the lock handles them anyway.
select staff_name, shift_date, start_time, end_time from public.roster_shifts where end_time <= start_time order by shift_date desc limit 20;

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
