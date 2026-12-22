-- NOT APPLIED - needs Sanny's go-ahead, after looking at the preview. Step F of the follow-ups per enrolment change; run followup-per-enrolment.sql first.
-- WHAT IT DOES: closes follow-ups still open on enrolments that the new rules already stop (enough paid, or a class booked or attended). New payments and bookings do this by themselves.
--   Payment follow-ups are never closed here. Steps on an enrolment that is only at a finished stage are not closed either.
-- STEP 1 below only reads. STEP 2 is commented out: run it only once the preview has been agreed.
-- ROLLBACK: keep the time STEP 2 returns in done_at (the same for every row, with its decimals); it reopens exactly the steps STEP 2 closed:
--   update public.nex_followups set done_at = null, done_by = null where kind = 'lead_cycle' and done_by in ('Nex (class booked)', 'Nex (now a student)') and done_at = '<that done_at>';

-- STEP 1. PREVIEW (read only): one row per step that STEP 2 would close
select f.id as followup_id, e.id as enrolment_id, e.student_id, q.code as course, e.enrolled_on, e.stage, f.cycle, f.step, f.due_at, f.note, f.created_by,
       public.nex_enrol_paid_stop(e.id) as paid, public.nex_enrol_booked(e.id) as class_booked
  from public.nex_followups f join public.nex_enrolments e on e.id = f.enrolment_id left join public.nex_qualifications q on q.id = e.qualification_id
 where f.kind = 'lead_cycle' and f.done_at is null and not public.nex_fu_is_payment(f.note) and (public.nex_enrol_paid_stop(e.id) or public.nex_enrol_booked(e.id))
 order by e.student_id, f.cycle, f.step;

-- STEP 2. CLOSE THEM (take the comment marks off to run)
-- begin;
-- update public.nex_followups f set done_at = now(), done_by = case when public.nex_enrol_paid_stop(e.id) then 'Nex (now a student)' else 'Nex (class booked)' end
--   from public.nex_enrolments e
--  where e.id = f.enrolment_id and f.kind = 'lead_cycle' and f.done_at is null and not public.nex_fu_is_payment(f.note) and (public.nex_enrol_paid_stop(e.id) or public.nex_enrol_booked(e.id))
-- returning f.id, f.enrolment_id, f.step, f.done_by, f.done_at;
-- commit;
