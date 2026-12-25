-- NOT APPLIED. Run only with Sanny's go-ahead. Safe to run again. Asked by Sanny 25 Dec 2026: no follow-up can be added once the student has attended class, paid in full for the course and has their documents completed.
-- All three are needed. Class: any class this student attended. Payment: confirmed payments on this enrolment less refunds have reached its agreed fee; with no fee on it nobody knows, so nothing is blocked. Documents: Docs completed, Processed, Placement or Certificate issued.
-- KEEP IN STEP: fuAllDone in pipeline/pl-students.js. Follow-ups already open are left for staff to finish. Missed-class follow-ups and tasks are not touched.
-- ROLLBACK: drop trigger b_no_followup on public.nex_followups; drop function public.nex_followup_done_guard(); drop function public.nex_enrol_fu_done(uuid);
create or replace function public.nex_enrol_fu_done(p_enrolment uuid)
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp'
as $fn$
  select coalesce((
    select e.stage in ('docs_completed', 'processed', 'placement', 'certificate_issued') and e.fee > 0
       and exists (select 1 from public.nex_class_bookings b where b.student_id = e.student_id and b.status = 'attended')
       and coalesce((select sum(p.amount) from public.nex_payments p where p.student_id = e.student_id and p.verify_status = 'confirmed' and p.voided_at is null
                      and (p.enrolment_id = e.id or (p.enrolment_id is null and public.nex_row_enrolment(p.student_id, coalesce(p.paid_on, (p.created_at at time zone 'Australia/Sydney')::date)) = e.id))), 0)
         - coalesce((select sum(r.amount) from public.nex_refunds r where r.enrolment_id = e.id), 0) >= e.fee
      from public.nex_enrolments e where e.id = p_enrolment and e.deleted_at is null), false);
$fn$;
revoke all on function public.nex_enrol_fu_done(uuid) from public, anon, authenticated;

create or replace function public.nex_followup_done_guard()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $fn$
begin
  if new.kind is distinct from 'lead_cycle' or new.done_at is not null or new.enrolment_id is null or coalesce(auth.role(), '') in ('', 'service_role') then return new; end if;
  if not public.nex_enrol_fu_done(new.enrolment_id) then return new; end if;
  if pg_trigger_depth() > 1 then return null; end if;   -- one Yatra makes by itself is left out quietly, so the change that caused it still saves
  raise exception 'No follow-up is needed for this course: the documents are completed, the class is attended and the fee is paid in full.';
end $fn$;
revoke all on function public.nex_followup_done_guard() from public, anon, authenticated;
drop trigger if exists b_no_followup on public.nex_followups;
create trigger b_no_followup before insert on public.nex_followups for each row execute function public.nex_followup_done_guard();
