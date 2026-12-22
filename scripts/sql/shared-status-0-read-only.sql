-- NOT APPLIED. Needs Sanny's go-ahead. READ ONLY: it changes nothing and can be run at any time in the SQL editor.
-- ONE SHARED STATUS, list 0: where the payment queue and the enrolment disagree today. FOR A PERSON TO CHECK, before step 1: someone from Processing or Enrolment opens each student and sets the right status.
-- No other file corrects these rows. Release order: the page (v303) first, then shared-status-1-logic.sql after closing the same evening, then shared-status-2-retire.sql a day or two later.
-- The answers are live student data. Never copy them, or their counts, into this repo (it is public).

-- 1. The queue says Issues, but the enrolment is not at Incomplete docs
select 'queue Issues, enrolment differs' as list, q.enrolment_id, q.id as queue_id, e.stage, q.queue_status, q.processing_step, q.updated_at, q.updated_by
  from public.nex_payment_queue q join public.nex_enrolments e on e.id = q.enrolment_id and e.deleted_at is null
 where q.queue_status = 'issues' and e.stage is distinct from 'incomplete_docs'
 order by e.stage nulls first, q.updated_at desc;

-- 2. The queue says No docs, but the enrolment is not at Checklist sent
select 'queue No docs, enrolment differs' as list, q.enrolment_id, q.id as queue_id, e.stage, q.queue_status, q.processing_step, q.updated_at, q.updated_by
  from public.nex_payment_queue q join public.nex_enrolments e on e.id = q.enrolment_id and e.deleted_at is null
 where q.queue_status = 'no_docs' and e.stage is distinct from 'checklist_sent'
 order by e.stage nulls first, q.updated_at desc;

-- 3. The queue says Evershine or Others (both are retired as queue values; Evershine becomes an enrolment status)
select 'queue Evershine or Others' as list, q.enrolment_id, q.id as queue_id, e.stage, q.queue_status, q.processing_step, q.updated_at, q.updated_by
  from public.nex_payment_queue q join public.nex_enrolments e on e.id = q.enrolment_id and e.deleted_at is null
 where q.queue_status in ('evershine', 'others') and e.stage is distinct from 'evershine'
 order by q.queue_status, e.stage nulls first, q.updated_at desc;

-- 4. Payments of ONE enrolment whose queue rows say different things about the documents
select 'rows of one enrolment disagree' as list, q.enrolment_id, e.stage, count(*) as queue_rows, string_agg(distinct q.queue_status, ', ' order by q.queue_status) as says
  from public.nex_payment_queue q join public.nex_enrolments e on e.id = q.enrolment_id and e.deleted_at is null
 where q.queue_status in ('issues', 'no_docs', 'evershine', 'others')
 group by q.enrolment_id, e.stage having count(distinct q.queue_status) > 1
 order by q.enrolment_id;

-- 5. Class bookings with the placement plan No whose Placement status was saved as Not decided (plc_nyc) instead of No.
--    to_jsonb() is used so this runs whether the status sits on the enrolment, on the queue row or on both.
select 'plan No, status Not decided' as list, b.id as booking_id, b.student_id, e.id as enrolment_id, e.stage, to_jsonb(e) ->> 'placement_status' as on_enrolment,
       (select string_agg(distinct coalesce(to_jsonb(q) ->> 'placement_status', '(blank)'), ', ') from public.nex_payment_queue q where q.enrolment_id = e.id) as on_queue
  from public.nex_class_bookings b
  join public.nex_enrolments e on e.deleted_at is null and (e.id = b.enrolment_id or (b.enrolment_id is null and e.student_id = b.student_id))
 where b.placement_plan = 'no' and b.status not in ('no_show', 'cancelled', 'rescheduled')
   and (to_jsonb(e) ->> 'placement_status' = 'plc_nyc'
        or exists (select 1 from public.nex_payment_queue q where q.enrolment_id = e.id and to_jsonb(q) ->> 'placement_status' = 'plc_nyc'))
 order by b.created_at desc;

-- 6. Are the four functions still the ones step 1 was written from? Every row should say true (step 1 refuses to run otherwise).
select p.proname, md5(p.prosrc) = x.body as still_the_same
  from (values ('nex_enrol_stage_rules', '8b48e08c82305d1b8e97204d61a42907'), ('nex_plc_of', '7915ba61def170f87a9a0cc654abd195'),
               ('nex_queue_app_processed', 'f1804df06b03e348c301a3e5e1a77f97'), ('nex_queue_stage_sync', 'a58e45064ecfb80154a80165f75b5e43')) x(fn, body)
  left join pg_proc p on p.proname = x.fn and p.pronamespace = 'public'::regnamespace
 order by 1;

-- 7. The triggers that run when a stage or a queue row changes, in the order they run (Postgres goes by name)
select t.tgrelid::regclass as on_table, t.tgname, pg_get_triggerdef(t.oid) as definition
  from pg_trigger t where t.tgrelid in ('public.nex_enrolments'::regclass, 'public.nex_payment_queue'::regclass) and not t.tgisinternal
 order by 1, 2;
