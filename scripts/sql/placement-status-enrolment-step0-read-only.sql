-- NOT APPLIED. READ ONLY. Nothing in this file changes data, schema, functions or triggers. It is Step 0 of the Placement status move.
-- Run it on the live project (jcfgldqrdbfkgbixszds) in the Supabase SQL editor, between 19:30 and 8:00 Sydney (Sanny's rule), BEFORE any other
-- placement-status-enrolment-* file, and paste ALL the answers back. Step 4 (repointing the live-only function bodies) and the bypass line of
-- Step 5 are not written until these answers have been read. See docs/ARCHITECTURE.md section 3 ("Placement status on the enrolment").
--
-- Run each numbered query on its own and keep the output. Query 2 returns long function bodies: copy them whole.
--
-- STATUS (13 Dec 2026): the first run answered queries 1, 2, 3 and 7 (see the build report). Still to be run and read BEFORE Step 4 is applied:
--   query 4 (everything that mentions placement_status, the enrolment merge function, views over nex_enrolments), query 5 (values on the queue), query 6 (unlinked rows and disagreeing enrolments),
--   and query 9 below (the bodies of nex_guard_row, nex_del_guard, a_view_only, nex_status_log, nex_team_ok, which decide whether Evershine / Education staff may update an
--   enrolment's placement_status and where the Activity history comes from). Step 4 is written from the live bodies of the functions it replaces, but it cannot be approved until these are read.

select now() at time zone 'Australia/Sydney' as sydney_now;   -- 0. confirm it is between 19:30 and 8:00 before anything else

-- 1. Is PR #274's SQL (placement-status-enrolment.sql) live?  Expect three rows (plc_status, has_first_aid, course_type) and NO placement_status.
select table_name, column_name from information_schema.columns
 where table_schema = 'public'
   and ((table_name = 'nex_enrolments' and column_name in ('plc_status', 'has_first_aid', 'placement_status'))
     or (table_name = 'nex_students' and column_name = 'course_type'));
-- If plc_status is missing: placement-status-enrolment.sql has to be run first (with its own preflight).

-- 2. The live function bodies (the repo copies are stale). Read all of them.
select p.oid::regprocedure as sig, pg_get_functiondef(p.oid) as def
  from pg_proc p
 where p.pronamespace = 'public'::regnamespace
   and p.proname in ('nex_plc_off', 'nex_plc_off_enrol', 'nex_plc_back_on', 'nex_plc_on_queue_insert', 'nex_plc_sync_booking',
                     'nex_pay_guard', 'nex_enrol_stage_rules', 'nex_placement_docs', 'nex_placement_docs_gate', 'nex_close_cycle_on_docs')
 order by p.proname;
-- Confirm by reading: nex_plc_off(null, 'plc_nyc' | 'confirmed_no_plc') is true (the live function also lists plc_not_required, which the app no longer offers; harmless); (null, 'plc_interested' | 'plc_done' | null) is false.
select public.nex_plc_off(null, 'plc_nyc')          as nyc_true,
       public.nex_plc_off(null, 'confirmed_no_plc') as confirmed_true,
       public.nex_plc_off(null, 'plc_interested')   as interested_false,
       public.nex_plc_off(null, 'plc_done')         as done_false,
       public.nex_plc_off(null, null)               as null_false;

-- 3. Triggers on the four tables the move touches. Look for:
--    * a BEFORE UPDATE trigger on nex_enrolments with no column list (the stage rules): does it return early when Stage did not change?
--    * any team check that would stop Education / Enrolment staff changing a column that is not Stage
--    * any trigger that writes nex_status_history (the Activity feed reads it by enrolment id with context 'placement_queue')
--    * the audit trigger covers nex_enrolments as a whole row (no "update of" column list)
select tgrelid::regclass as tbl, tgname, tgenabled, pg_get_triggerdef(oid) as def
  from pg_trigger
 where not tgisinternal
   and tgrelid in ('public.nex_enrolments'::regclass, 'public.nex_payment_queue'::regclass, 'public.nex_placements'::regclass, 'public.nex_class_bookings'::regclass)
 order by tgrelid::regclass::text, tgname;

-- 4. Everything else that mentions the column.
--    Expect only the functions named in the plan. Look for the enrolment MERGE function (19 Nov 2026 merge, nex_enrolment_merge_log): if it moves queue rows
--    to the surviving enrolment it must also keep the survivor's placement_status (added to Step 4).
select proname from pg_proc where pronamespace = 'public'::regnamespace and prosrc ilike '%placement_status%' order by proname;
select proname from pg_proc where pronamespace = 'public'::regnamespace and (proname ilike '%merge%' or prosrc ilike '%nex_enrolment_merge_log%') order by proname;
select viewname from pg_views where schemaname = 'public' and definition ilike '%placement_status%' order by viewname;
-- views that select * from nex_enrolments would expose the new column to everyone who can read the view: read each hit
select viewname from pg_views where schemaname = 'public' and definition ~* 'nex_enrolments' order by viewname;
select schemaname, tablename, policyname, qual, with_check from pg_policies where qual ilike '%placement_status%' or with_check ilike '%placement_status%';
-- column-level grants on nex_enrolments (the new column needs none if grants are table-level)
select grantee, privilege_type, column_name from information_schema.column_privileges
 where table_schema = 'public' and table_name = 'nex_enrolments' and grantee = 'authenticated' and column_name in ('stage', 'fee', 'plc_status') order by column_name, privilege_type;

-- 5. Values on the queue. Every non-null value must be one of the four keys (plc_interested, plc_nyc, plc_done, confirmed_no_plc). Anything else, including plc_not_required (an old key left behind), STOPS the move: map it with Sanny first.
select placement_status, count(*) from public.nex_payment_queue group by 1 order by 2 desc;

-- 6. Re-count: unlinked queue rows, and enrolments whose queue rows disagree.
select count(*) as unlinked_queue_rows from public.nex_payment_queue where enrolment_id is null;
select count(*) as enrolments_with_disagreeing_rows from (
  select enrolment_id from public.nex_payment_queue where enrolment_id is not null
   group by 1 having count(distinct coalesce(placement_status, '~')) > 1) x;

-- 7. Who sets Stage to 'placement' today, and the bypass the stage rule honours.
select tgname, tgrelid::regclass as tbl, pg_get_triggerdef(oid) as def from pg_trigger
 where not tgisinternal and pg_get_triggerdef(oid) ilike '%nex_enrol_stage_rules%';
-- then read the body of nex_enrol_stage_rules (query 2) for: the word 'placement'; any set_config(...) / current_setting(...) bypass it honours;
-- whether it returns early when new.stage = old.stage; whether it reads nex_payment_queue.placement_status.
-- Also: does anything fire when nex_placements.confirmation becomes 'confirmed'? (query 3 on nex_placements, and the bodies behind those triggers)
select tgname, pg_get_triggerdef(oid) as def from pg_trigger where not tgisinternal and tgrelid = 'public.nex_placements'::regclass;

-- 8. (dropped) Stage = 'placement' is already set by the live triggers nex_placement_stage_sync / nex_placement_stage_revert (a placement that gets a batch), so no Stage trigger is added.
--    Informational only: placements with a batch whose enrolment is not at 'placement' (expect none, apart from certificate_issued / hold / blended):
select count(*) as batch_placement_not_at_placement_stage from public.nex_placements p join public.nex_enrolments e on e.id = p.enrolment_id
 where p.batch_id is not null and p.status not in ('withdrawn', 'cancelled', 'denied', 'not_accommodated', 'rejected') and e.deleted_at is null
   and coalesce(e.stage, '') not in ('placement', 'certificate_issued', 'hold', 'blended');

-- 9. Bodies of the guards that sit on nex_enrolments and nex_payment_queue
select p.oid::regprocedure as sig, pg_get_functiondef(p.oid) as def from pg_proc p
 where p.pronamespace = 'public'::regnamespace
   and p.proname in ('nex_guard_row', 'nex_del_guard', 'a_view_only', 'nex_status_log', 'nex_team_ok', 'nex_open', 'nex_audit_row')
 order by p.proname;
