-- NOT APPLIED (nothing to apply: READ ONLY). Checks V1 to V9 for the Placement status move. Run each on its own, between 19:30 and 8:00 Sydney, and show Sanny the answers.
-- Which to run when:  after step 2: V1, V2, V3, V4, V5, V6   after step 4: V3, V7   about 14 days after the app is live (before step 9): V9.
-- V8 (stage drift) is dropped: Stage = 'placement' is already set by the live triggers nex_placement_stage_sync / nex_placement_stage_revert.

-- V1  every non-null new_value is on the enrolment (expect 0; a non-zero row can only be an enrolment staff changed after step 2 ran)
select count(*) as v1 from public.zz_placement_move_bak b join public.nex_enrolments e on e.id = b.enrolment_id
 where b.new_value is not null and e.placement_status is distinct from b.new_value;

-- V2  Stage untouched by the backfill (expect 0)
select count(*) as v2 from public.zz_placement_move_bak b join public.nex_enrolments e on e.id = b.enrolment_id where e.stage is distinct from b.stage;

-- V3  parity: the rule the database uses today and the rule the enrolment gives must agree on every enrolment (expect 0, before AND after step 4)
--     before step 4 nex_plc_off_enrol still reads the queue; after step 4 it reads the enrolment, so this then compares the enrolment with itself and must be 0 too.
select count(*) as v3 from public.nex_enrolments e
 where coalesce(public.nex_plc_off_enrol(e.id), false) is distinct from coalesce(public.nex_plc_off(null, e.placement_status), false);
-- the rows, if not 0 (a tie on updated_at and created_at, where the old function picked one at random, is the usual cause):
-- select e.id, e.placement_status, public.nex_plc_off_enrol(e.id) as old_rule from public.nex_enrolments e
--  where coalesce(public.nex_plc_off_enrol(e.id), false) is distinct from coalesce(public.nex_plc_off(null, e.placement_status), false);

-- V4  values valid (only the five keys and null)
select placement_status, count(*) from public.nex_enrolments group by 1 order by 2 desc;

-- V5  the unlinked queue rows (27 expected). Not touched; the count must be the same before and after.
select count(*) as v5_unlinked from public.nex_payment_queue where enrolment_id is null;
-- select q.id, q.payment_id, q.placement_status, p.student_id from public.nex_payment_queue q left join public.nex_payments p on p.id = q.payment_id where q.enrolment_id is null order by q.created_at;

-- V6  the sheet for Sanny: enrolments whose queue rows disagreed (676 expected). The newest row won; nothing else is changed.
select b.* from public.zz_placement_move_bak b where b.distinct_vals > 1 order by b.enrolment_id;
-- newest row blank, an older row has a value:
select b.enrolment_id, b.queue_id from public.zz_placement_move_bak b
 where b.queue_value is null and exists (select 1 from public.nex_payment_queue q where q.enrolment_id = b.enrolment_id and q.placement_status is not null);
-- newest row is an "off" value, an older row is interested:
select b.enrolment_id, b.queue_value from public.zz_placement_move_bak b
 where b.queue_value in ('plc_nyc', 'confirmed_no_plc', 'plc_not_required')
   and exists (select 1 from public.nex_payment_queue q where q.enrolment_id = b.enrolment_id and q.placement_status = 'plc_interested');
-- ties on updated_at and created_at (the tie-break case):
select q.enrolment_id, count(*) from public.nex_payment_queue q where q.enrolment_id is not null group by q.enrolment_id, q.updated_at, q.created_at having count(*) > 1;

-- V7  triggers: after step 3 expect zz_plc_mirror; after step 4 also zz_plc_mirror_enrol and zz_plc_back_enrol, and NO t_plc_back
select tgrelid::regclass as tbl, tgname, tgenabled from pg_trigger
 where not tgisinternal and tgname in ('zz_plc_mirror', 'zz_plc_mirror_enrol', 'zz_plc_back_enrol', 't_plc_back', 't_plc_queue_ins', 't_plc_sync') order by tgname;

-- V9  old-tab use, before step 9: queue values changed after the cutover that do not match the enrolment (expect 0; replace the time with the step 4 time)
select count(*) as v9 from public.nex_payment_queue q join public.nex_enrolments e on e.id = q.enrolment_id
 where q.updated_at > '<CUTOVER TIME, e.g. 2026-12-14 20:00+11>'::timestamptz and q.placement_status is distinct from e.placement_status;
-- and the Payments page and Activity feed showed no errors for the two weeks.
