-- NOT APPLIED. Do NOT run on the live project (jcfgldqrdbfkgbixszds) until Sanny has said go. Run payments-routing-3-stuck-list-read-only.sql first and read the rows it would change.
-- Payments routing, CLEANUP: marks old queue rows as processed when the application was processed later. Run between 19:30 and 8:00 Sydney (the file refuses outside it).
-- Safe to run twice (a second run finds nothing). One transaction. Needs nothing else; it works with or without payments-routing-2-logic.sql.
--
-- WHAT IT MARKS: a queue row at draft_not_made, draft_made or ready_to_process, with a CONFIRMED payment, on an enrolment where ANOTHER confirmed payment of the SAME enrolment is already
-- processed and has a NEWER paid_on. updated_by becomes 'Auto: application processed'.
-- WHAT IT LEAVES ALONE: rows where the processed payment is OLDER or on the same day (real repeat payments waiting for Ready to Process), pending and rejected payments, other enrolments of the same student,
-- queue rows with no enrolment.
-- It switches off zz_queue_sibling_processed for this statement (flag nex.sibling_run), so marking an old row does not cascade to a newer repeat payment waiting in Ready.
-- Undo: the old step and updated_by of every row it changes are kept in the private table zz_payments_routing_stuck_bak (no policy, no grant). See ROLLBACK at the bottom.

begin;
-- >>> sydney guard
do $$ begin
  if (now() at time zone 'Australia/Sydney')::time between time '08:00' and time '19:30' then
    raise exception 'Not now: run this between 19:30 and 8:00 Sydney time.';
  end if;
end $$;
-- <<< sydney guard

create table if not exists public.zz_payments_routing_stuck_bak (
  queue_id uuid primary key, old_step text, old_updated_by text, new_updated_by text not null default 'Auto: application processed', saved_at timestamptz not null default now());
alter table public.zz_payments_routing_stuck_bak enable row level security;
revoke all on public.zz_payments_routing_stuck_bak from anon, authenticated;

-- the rows, frozen once (a row marked here is not "stuck" any more, so a second run adds nothing; ON CONFLICT keeps the first, true, old values)
create temp table zz_stuck_now on commit drop as
select q.id as queue_id, q.processing_step as old_step, q.updated_by as old_updated_by
  from public.nex_payment_queue q join public.nex_payments p on p.id = q.payment_id
 where q.processing_step in ('draft_not_made', 'draft_made', 'ready_to_process') and p.verify_status = 'confirmed' and q.enrolment_id is not null
   and exists (select 1 from public.nex_payment_queue q2 join public.nex_payments p2 on p2.id = q2.payment_id
                where q2.enrolment_id = q.enrolment_id and q2.id <> q.id and q2.processing_step = 'processed' and p2.verify_status = 'confirmed' and p2.paid_on > p.paid_on);

insert into public.zz_payments_routing_stuck_bak (queue_id, old_step, old_updated_by)
  select queue_id, old_step, old_updated_by from zz_stuck_now on conflict (queue_id) do nothing;

select set_config('nex.sibling_run', 'on', true);   -- no cascade to repeat payments
update public.nex_payment_queue q set processing_step = 'processed', updated_by = 'Auto: application processed'
  from zz_stuck_now s where q.id = s.queue_id and q.processing_step = s.old_step;
select set_config('nex.sibling_run', 'off', true);

select 'marked processed' as what, count(*) as rows from zz_stuck_now;
notify pgrst, 'reload schema';
commit;
-- VERIFY:  payments-routing-3-stuck-list-read-only.sql query 1 now shows nothing under "WILL BE MARKED". Query 2 returns no rows.
--          select count(*) from public.zz_payments_routing_stuck_bak;   -- the rows that were changed
-- ROLLBACK (puts back the step and updated_by, only for rows still as this file left them; run in one transaction):
--   begin;
--   select set_config('nex.sibling_run', 'on', true);
--   update public.nex_payment_queue q set processing_step = b.old_step, updated_by = b.old_updated_by
--     from public.zz_payments_routing_stuck_bak b
--    where q.id = b.queue_id and q.processing_step = 'processed' and q.updated_by = b.new_updated_by;
--   select set_config('nex.sibling_run', 'off', true);
--   commit;
--   -- keep the backup table until Sanny is happy; then:  drop table if exists public.zz_payments_routing_stuck_bak;
