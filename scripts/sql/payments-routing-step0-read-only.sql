-- NOT APPLIED. READ ONLY. Nothing in this file changes data, schema, functions or triggers. It is Step 0 of Payments verification routing.
-- Run each numbered query on its own in the Supabase SQL editor on the live project (jcfgldqrdbfkgbixszds), between 19:30 and 8:00 Sydney (Sanny's rule),
-- BEFORE payments-routing-1-schema.sql, and paste ALL the answers back. The live function bodies are not in the repo: payments-routing-2-logic.sql was written from the
-- plan, the docs and the nex_pay_guard body read on 13 Dec 2026, so every "Read for" line below is something to confirm before Step 2 is approved.
--
-- Order of the whole release:  Step 0 (this file)  ->  payments-routing-1-schema.sql  ->  payments-routing-2-logic.sql  ->  merge the app (nex.html?v=N).
-- The app hides the new banner and badge until the Step 1 columns exist (payReady() in pl-core.js), so the app can go out before or after Step 1; the new Drafts tabs and the
-- "confirmed only" filter work without any SQL.

select now() at time zone 'Australia/Sydney' as sydney_now;   -- 0. confirm it is between 19:30 and 8:00 before anything else

-- 1. The live bodies. Read for:
--    nex_verify_payment: who may call it (Accounts only, or admins too), what it does on 'confirmed' and on 'rejected', whether it refuses a payment that is not pending_verification,
--                        whether it writes anything but verify_status / verified_by / verified_at / verify_note (it must not clear the auto_* columns Step 1 adds).
--    nex_pay_status:     a BEFORE INSERT trigger. How it decides "normal staff" (auth.uid() is null = trusted?), what it sets for cash (handover_status 'awaiting'?) and for bank transfer.
--                        The new trigger zz_pay_auto_verify fires AFTER it (name order) and overrides it for hub admins only.
--    nex_pay_guard:      on 13 Dec 2026 it read: Processing or Accounts team -> allowed; INSERT -> allowed; anything else raises. Is it the same now? Is it on nex_payments as well as nex_payment_queue?
--    nex_team_ok / nex_admin_ok: does nex_team_ok(array['Accounts']) return true for an admin who is not on Accounts? (The plan assumes NOT. If it does, a hub admin would always look like Accounts
--                        and nothing would ever reach the banner.)
--    current_staff_name / is_current_user_hub_admin: security definer or invoker; what they return with no login (the SQL editor).
--    nex_verify_cash_handover: who may call it, which columns it sets (handover_status, handover_by, handover_at, handover_note), whether it needs handover_status = 'awaiting'.
select p.oid::regprocedure as sig, p.prosecdef as security_definer, p.proconfig as settings, p.proacl as grants, pg_get_functiondef(p.oid) as def
  from pg_proc p
 where p.pronamespace = 'public'::regnamespace
   and p.proname in ('nex_verify_payment', 'nex_pay_status', 'nex_pay_guard', 'nex_team_ok', 'nex_admin_ok', 'current_staff_name', 'is_current_user_hub_admin',
                     'is_current_user_yatra_admin', 'nex_verify_cash_handover', 'yatra_lock_ok')
 order by p.proname;

-- 2. Triggers on nex_payments and nex_payment_queue, in the order they fire (name order, per timing and event). Read for: nex_pay_guard on both tables? any trigger that sets verify_status,
--    handover_status or processing_step; any trigger whose name sorts after 'zz_' (the new ones are zz_pay_auto_verify, zz_pay_auto_cols_guard, zz_pay_route_verify, zz_queue_route_ins, zz_queue_route_relink).
select c.relname as table_name, t.tgname,
       case when (t.tgtype & 2) <> 0 then 'BEFORE' when (t.tgtype & 64) <> 0 then 'INSTEAD OF' else 'AFTER' end as timing,
       concat_ws(' ', case when (t.tgtype & 4) <> 0 then 'INSERT' end, case when (t.tgtype & 16) <> 0 then 'UPDATE' end, case when (t.tgtype & 8) <> 0 then 'DELETE' end) as events,
       t.tgenabled, pg_get_triggerdef(t.oid) as def, t.tgfoid::regproc as fn
  from pg_trigger t join pg_class c on c.oid = t.tgrelid
 where c.relnamespace = 'public'::regnamespace and c.relname in ('nex_payments', 'nex_payment_queue') and not t.tgisinternal
 order by c.relname, case when (t.tgtype & 2) <> 0 then 0 else 1 end, t.tgname;

-- 3. Check constraints, so the new values fit. Read for: allowed processing_step values (draft_not_made, draft_made, ready_to_process, processed), allowed verify_status values
--    (confirmed, pending_verification, rejected), allowed handover_status values ('awaiting', 'verified'; the plan sets 'verified' for a hub admin's cash).
select conrelid::regclass as table_name, conname, pg_get_constraintdef(oid) as def
  from pg_constraint
 where conrelid in ('public.nex_payments'::regclass, 'public.nex_payment_queue'::regclass) and contype in ('c', 'u', 'f', 'p')
 order by 1, 2;

-- 4. Is nex_payment_queue.payment_id unique (one queue row per payment)? Read for: a unique index or constraint on payment_id alone. The routing handles more than one row per payment either way.
--    Also the existing indexes (the new ones are nex_pq_enrol_processed_idx and nex_pay_autoreview_idx).
select tablename, indexname, indexdef from pg_indexes
 where schemaname = 'public' and tablename in ('nex_payments', 'nex_payment_queue') order by tablename, indexname;

-- 5. Column list, defaults and grants of the two tables. Read for: any processed_at / processed_by style column on nex_payment_queue (none is known in the repo; the Process action only sets
--    processing_step, queue_status, note and updated_by). If there is one, zz_queue_sibling_processed in payments-routing-2-logic.sql must fill it the same way for the auto rows. (Step 1 refuses to run unless authenticated has table-level SELECT, INSERT and UPDATE on both).
select table_name, column_name, data_type, column_default, is_nullable
  from information_schema.columns
 where table_schema = 'public' and table_name in ('nex_payments', 'nex_payment_queue') order by table_name, ordinal_position;
select table_name, grantee, string_agg(privilege_type, ', ' order by privilege_type) as privileges
  from information_schema.table_privileges
 where table_schema = 'public' and table_name in ('nex_payments', 'nex_payment_queue') and grantee in ('anon', 'authenticated', 'service_role') group by 1, 2 order by 1, 2;

-- 6. Row level security policies on both tables. Read for: who may INSERT a payment and a queue row (the plan assumes any signed-in Yatra user), and whether any policy depends on verify_status.
select tablename, policyname, cmd, roles, qual, with_check from pg_policies
 where schemaname = 'public' and tablename in ('nex_payments', 'nex_payment_queue') order by tablename, policyname;

-- 7. Who is a hub admin, by flag only (no names): how many staff have is_hub_admin, and how many of those are also on the Accounts team. No student data.
--    The plan treats every hub admin as a Yatra admin. Read for: any hub admin whose is_yatra_admin flag is off (they would still auto-verify: the rule is the hub flag).
select count(*) filter (where is_hub_admin) as hub_admins,
       count(*) filter (where is_hub_admin and not coalesce(is_yatra_admin, false)) as hub_not_yatra_flag
  from public.staff_settings;
-- (If that query errors on a column name, run:  select column_name from information_schema.columns where table_name = 'staff_settings';  and adjust.)

-- 8. Does the opening-hours lock exist (so the new rpc can carry the yatra_lock_ok() guard)? One row = yes. No row: payments-routing-2-logic.sql still installs, without the guard line, and
--    yatra-lock-4-rpc-guards.sql adds it later (it lists nex_review_auto_verified).
select to_regprocedure('public.yatra_lock_ok()') as yatra_lock_ok_present;
