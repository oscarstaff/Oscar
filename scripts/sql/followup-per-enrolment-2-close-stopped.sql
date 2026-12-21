-- NOT APPLIED - needs Sanny's go-ahead, after looking at the preview. Step F of the follow-ups per enrolment change; run followup-per-enrolment.sql first.
-- WHAT IT DOES: closes follow-ups still open on enrolments that the new rules already stop (enough paid, or a class booked or attended). New payments and bookings do this by themselves.
-- STEP 1 below only reads. STEP 2 is commented out: run it only once the preview has been agreed.
-- ROLLBACK: reopen exactly the steps it closed (the backup still has them open):
--   update public.nex_followups f set done_at = null, done_by = null from public.zz_fpe_followups_bak b where b.id = f.id and b.done_at is null and f.done_by in ('Nex (class booked)', 'Nex (now a student)') and f.done_at = '<the time STEP 2 ran>';

-- STEP 1. PREVIEW (read only)
with open_enr as (
  select enrolment_id, count(*) as open_steps, min(due_at) as first_due from public.nex_followups where kind = 'lead_cycle' and done_at is null and enrolment_id is not null group by 1
)
select e.id as enrolment_id, e.student_id, q.code as course, e.enrolled_on, o.open_steps, o.first_due, public.nex_enrol_paid_stop(e.id) as paid,
       exists (select 1 from public.nex_class_bookings b where b.student_id = e.student_id and b.status in ('booked', 'attended')
                and coalesce(b.enrolment_id, public.nex_row_enrolment(b.student_id, (b.created_at at time zone 'Australia/Sydney')::date)) = e.id) as class_booked
  from open_enr o join public.nex_enrolments e on e.id = o.enrolment_id left join public.nex_qualifications q on q.id = e.qualification_id
 where public.nex_enrol_paid_stop(e.id)
    or exists (select 1 from public.nex_class_bookings b where b.student_id = e.student_id and b.status in ('booked', 'attended')
                and coalesce(b.enrolment_id, public.nex_row_enrolment(b.student_id, (b.created_at at time zone 'Australia/Sydney')::date)) = e.id)
 order by o.first_due;

-- STEP 2. CLOSE THEM (take the comment marks off to run)
-- begin;
-- update public.nex_followups f set done_at = now(), done_by = case when public.nex_enrol_paid_stop(e.id) then 'Nex (now a student)' else 'Nex (class booked)' end
--   from public.nex_enrolments e
--  where e.id = f.enrolment_id and f.kind = 'lead_cycle' and f.done_at is null
--    and (public.nex_enrol_paid_stop(e.id)
--         or exists (select 1 from public.nex_class_bookings b where b.student_id = e.student_id and b.status in ('booked', 'attended')
--                     and coalesce(b.enrolment_id, public.nex_row_enrolment(b.student_id, (b.created_at at time zone 'Australia/Sydney')::date)) = e.id))
-- returning f.id, f.enrolment_id, f.step, f.done_by, f.done_at;
-- commit;
