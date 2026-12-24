-- NOT APPLIED. Run only with Sanny's go-ahead. Safe to run again. Changes no rows.
-- WHAT IT DOES: when an enrolment's status is changed to Processed, the Application step of its confirmed payments (Draft not made, Draft made, Ready to process) becomes Processed too.
--   The other direction (Application -> status) is nex_queue_app_processed and stays as it is.
-- Never touched: payments that are pending, not received or voided, another student's payment, and payments added after the status is already Processed (a new instalment still waits in Ready to process).
-- Only for Processing, Accounts and admins (the same people who may change the step by hand). Anyone else's status change is saved as before and the step stays: nex_pay_guard would refuse it, and that must not block their save.
-- ROLLBACK: drop trigger zz_enrol_status_processed on public.nex_enrolments; drop function public.nex_enrol_status_processed();
begin;
create or replace function public.nex_enrol_status_processed() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare was text := coalesce(current_setting('nex.sibling_run', true), '');
begin
  if new.stage is distinct from 'processed' or old.stage is not distinct from new.stage or new.deleted_at is not null then return null; end if;
  if was = 'on' then return null; end if;   -- the payments of this enrolment are already being processed together (nex_queue_sibling_processed)
  if auth.uid() is not null and not coalesce(public.nex_team_ok(array['Processing', 'Accounts']), false) then return null; end if;
  perform set_config('nex.sibling_run', 'on', true);
  update public.nex_payment_queue q set processing_step = 'processed', updated_by = 'Auto: status Processed'
   where q.enrolment_id = new.id and q.processing_step in ('draft_not_made', 'draft_made', 'ready_to_process')
     and exists (select 1 from public.nex_payments p where p.id = q.payment_id and p.student_id = new.student_id and p.verify_status = 'confirmed' and p.voided_at is null);
  perform set_config('nex.sibling_run', 'off', true);
  return null;
end $function$;
revoke all on function public.nex_enrol_status_processed() from public, anon, authenticated;
drop trigger if exists zz_enrol_status_processed on public.nex_enrolments;
create trigger zz_enrol_status_processed after update of stage on public.nex_enrolments for each row
  when (new.stage = 'processed' and old.stage is distinct from new.stage) execute function public.nex_enrol_status_processed();
commit;
