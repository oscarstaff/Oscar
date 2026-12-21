-- NOT APPLIED until Sanny says go (live project kokvtrlhdbxwtbcppzuo). Safe to run twice. One transaction. No data changes on its own.
-- A PROCESSED PAYMENT MEANS A PROCESSED APPLICATION (Sanny, 19 Dec 2026: "the processing step means the application basically so when a payment is processed the application is also processed").
--
-- WHAT IT DOES
--  When a payment queue row becomes 'processed' (drawer, the list, ticked rows, an import, or the zz_queue_sibling_processed cascade), its application (nex_enrolments, by the row's enrolment_id)
--  moves to stage 'processed', but only when ALL of these hold:
--   - the payment is confirmed and not voided;
--   - the enrolment is not archived (deleted_at is null);
--   - its stage is empty, checklist_sent, incomplete_docs or docs_completed. Placement, certificate_issued, hold, blended and the closed stages are never moved;
--   - the student has paid $200 in total (nex_student_paid, all their enrolments), the same rule nex_enrol_stage_rules applies to a person setting Processed by hand;
--   - the payment belongs to the same student as the application;
--   - the queue row is not marked 'issues' (documents with issues keep the application at Incomplete docs).
--  It is checked only at the moment the row becomes processed: a payment confirmed later, or a total that reaches $200 later, does not move the application.
--  Taking a row back from Processed does NOT move the application back. A moved payment is reset to draft_not_made by nex_move_payment, so it does not fire here.
--  nex_enrol_stage_rules skips nested triggers (pg_trigger_depth() > 1), so the $200 check is repeated here. nex_guard_row stamps updated_by on the enrolment; t_status logs the stage change.
-- ROLLBACK: drop trigger zz_queue_app_processed on public.nex_payment_queue; drop function public.nex_queue_app_processed();

begin;

create or replace function public.nex_queue_app_processed() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
declare sid uuid; cur text; paid numeric;
begin
  if new.processing_step is distinct from 'processed' or new.enrolment_id is null then return new; end if;
  if new.queue_status is not distinct from 'issues' then return new; end if;   -- documents still have issues: the application stays at Incomplete docs
  if tg_op = 'UPDATE' and old.processing_step is not distinct from 'processed' and old.enrolment_id is not distinct from new.enrolment_id then return new; end if;
  select e.student_id, e.stage into sid, cur from public.nex_enrolments e where e.id = new.enrolment_id and e.deleted_at is null;
  if sid is null then return new; end if;
  -- the payment must be confirmed, not voided, and the same student's (a queue row cannot move someone else's application)
  if not exists (select 1 from public.nex_payments p where p.id = new.payment_id and p.student_id = sid and p.verify_status = 'confirmed' and p.voided_at is null) then return new; end if;
  if cur is not null and cur not in ('checklist_sent', 'incomplete_docs', 'docs_completed') then return new; end if;
  select coalesce(paid_total, 0) into paid from public.nex_student_paid where student_id = sid;
  if coalesce(paid, 0) < 200 then return new; end if;
  update public.nex_enrolments set stage = 'processed'
   where id = new.enrolment_id and deleted_at is null and (stage is null or stage in ('checklist_sent', 'incomplete_docs', 'docs_completed'));
  return new;
end $f$;

revoke all on function public.nex_queue_app_processed() from public, anon, authenticated;

drop trigger if exists zz_queue_app_processed on public.nex_payment_queue;
create trigger zz_queue_app_processed after insert or update of processing_step, enrolment_id on public.nex_payment_queue
  for each row when (new.processing_step = 'processed') execute function public.nex_queue_app_processed();

commit;
