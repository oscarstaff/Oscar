-- NOT APPLIED until Sanny says go (live project kokvtrlhdbxwtbcppzuo). Run AFTER application-processed-1-rule.sql. Safe to run twice. One transaction.
-- One-off: applications whose payments were already processed before the rule existed get stage 'processed', with the same conditions as the rule:
--   enrolment not archived; stage empty, checklist_sent, incomplete_docs or docs_completed; at least one confirmed, not voided payment of it is processed; the student has paid $200.
-- Read on 19 Dec 2026 with these exact conditions: 148 applications (119 docs_completed, 21 checklist_sent, 8 incomplete_docs).
-- BACKUP: public.zz_app_processed_bak keeps every changed enrolment and its old stage (RLS on, no policies: only the SQL editor reads it).
-- ROLLBACK (only rows still at 'processed'), in the SQL editor:
--   begin; update public.nex_enrolments e set stage = b.old_stage from public.zz_app_processed_bak b where e.id = b.enrolment_id and e.stage = 'processed'; commit;
--   Side effect: putting a row back to docs_completed fires nex_close_cycle_on_docs, which marks that student's open lead follow-ups done (as when it first reached docs_completed).
--   The SQL editor has no login, so nex_enrol_stage_rules lets it through; if Yatra is in view-only mode (nex_view_only), the a_view_only guard refuses this and the backfill: switch view-only off first.

begin;

create table if not exists public.zz_app_processed_bak (enrolment_id uuid primary key, old_stage text, done_at timestamptz not null default now());
alter table public.zz_app_processed_bak enable row level security;
revoke all on public.zz_app_processed_bak from anon, authenticated;

with t as (
  select e.id, e.stage from public.nex_enrolments e
   left join public.nex_student_paid sp on sp.student_id = e.student_id
   where e.deleted_at is null
     and (e.stage is null or e.stage in ('checklist_sent', 'incomplete_docs', 'docs_completed'))
     and coalesce(sp.paid_total, 0) >= 200
     and exists (select 1 from public.nex_payment_queue q join public.nex_payments p on p.id = q.payment_id
                  where q.enrolment_id = e.id and q.processing_step = 'processed' and coalesce(q.queue_status, '') <> 'issues'
                    and p.student_id = e.student_id and p.verify_status = 'confirmed' and p.voided_at is null)
), b as (
  insert into public.zz_app_processed_bak (enrolment_id, old_stage) select id, stage from t on conflict (enrolment_id) do nothing returning enrolment_id
)
update public.nex_enrolments e set stage = 'processed' from b where e.id = b.enrolment_id;

commit;
