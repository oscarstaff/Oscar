-- NOT APPLIED. Do NOT run on the live project (kokvtrlhdbxwtbcppzuo) until Sanny has said go.
-- Payment moves, voids and deletes, STEP 1 of 2: columns and the history table only. Additive. No behaviour changes until payment-moves-2-logic.sql.
-- Run between 19:30 and 8:00 Sydney (the file refuses outside it). Safe to run twice. One transaction.
--
-- nex_payments.voided_at / voided_by / void_reason   a VOIDED payment: the row is kept, it never counts as received, it shows greyed with the reason.
--                                                    Step 2 also sets verify_status = 'rejected' when it voids, so every old query that counts only confirmed money stays right.
-- nex_payment_events                                 one row for every move, void, restore and delete of a payment: who, when, why, and the payment row as it was.
--                                                    payment_id has NO foreign key on purpose: the history of a hard-deleted payment must stay.
--                                                    Only the security definer functions in step 2 write to it. Nobody gets insert, update or delete on it.
--   linked_at / linked_by / linked_by_uid on nex_payments   who linked the payment to a student and when (database-set; the name is for display, the user id is what is checked). Only that user can undo the link, within 2 minutes.
--   created_uid on nex_payments            the login that added the payment (database-set by step 2). Only that user can delete it again in the first 2 minutes. Older rows have none, so they never qualify.
--   kind 'move'      same-student move to another enrolment (step 2).
--   kind 'transfer'  reserved for a move to another STUDENT. Not built in this part: Sanny wants two staff to check it first. The check list already allows the word.
--   kind 'void' / 'restore' / 'delete'.
--   reverses         set on an event that undoes an earlier one (a Restore points at its void, a Move back at its move).
-- The app (payMovesReady() in pipeline/pl-core.js) asks for these and hides the Move, Void, Restore and Delete buttons until step 2 is in, so the app works before and after.

begin;
-- >>> sydney guard
do $$ begin
  if (now() at time zone 'Australia/Sydney')::time between time '08:00' and time '19:30' then
    raise exception 'Not now: run this between 19:30 and 8:00 Sydney time.';
  end if;
  if to_regprocedure('public.nex_open()') is null or to_regprocedure('public.yatra_lock_ok()') is null then
    raise exception 'nex_open() or yatra_lock_ok() is missing. Run the yatra-lock files first.';
  end if;
  if not (has_table_privilege('authenticated', 'public.nex_payments', 'SELECT') and has_table_privilege('authenticated', 'public.nex_payments', 'UPDATE')) then
    raise exception 'nex_payments does not have table-level grants for authenticated: stop and check before adding columns.';
  end if;
end $$;
-- <<< sydney guard

alter table public.nex_payments
  add column if not exists voided_at   timestamptz,
  add column if not exists voided_by   text,
  add column if not exists void_reason text,
  add column if not exists linked_at   timestamptz,
  add column if not exists linked_by   text,
  add column if not exists created_uid uuid,
  add column if not exists linked_by_uid uuid;
comment on column public.nex_payments.created_uid is 'The signed-in user who added the payment (auth.uid()), stamped by the database. Names can match between people; this cannot. Payments added before this column existed have none.';
comment on column public.nex_payments.linked_by_uid is 'The signed-in user who linked the payment to its student (auth.uid()), stamped with linked_at by the database.';
comment on column public.nex_payments.linked_at is 'When the payment was linked to its student, and linked_by who did it. Set by the database (zz_pay_move_guard) and never by the browser. It is what allows the 6-second Undo of a link: only the person who linked it, within 2 minutes. Payments linked before this column existed have no value and cannot be unlinked.';
comment on column public.nex_payments.voided_at is 'Set when an admin voided this payment (nex_void_payment). A voided payment is kept, never counts as received, and can be restored (nex_undo_payment_event).';

create table if not exists public.nex_payment_events (
  id                    uuid primary key default gen_random_uuid(),
  payment_id            uuid not null,   -- NO foreign key: the history must outlive a hard-deleted payment
  kind                  text not null check (kind in ('transfer', 'move', 'void', 'restore', 'delete')),
  amount                numeric,
  from_student_id       uuid,
  to_student_id         uuid,
  from_enrolment_id     uuid,
  to_enrolment_id       uuid,
  reason                text not null check (char_length(btrim(reason)) between 5 and 500),
  by_name               text,
  by_uid                uuid,
  verify_status_before  text,
  verified_by_before    text,            -- the verification marks as they were, so Restore can put them back
  verified_at_before    timestamptz,
  verify_note_before    text,
  queue_before          jsonb,           -- the payment's queue row(s) as they were, so a Move back can put them back
  queue_after           jsonb,           -- id, enrolment_id and processing_step of those rows (and of one the move added) as the move left them: Move back refuses if Processing has changed them since
  queue_inserted        text,            -- the queue row a move added for a payment that had none (Move back removes it)
  refunds_before        jsonb,           -- the refund rows linked to the payment as they were
  row_snapshot          jsonb,           -- the whole payment row as it was before this event (the only copy left after a delete)
  reverses              uuid,            -- the event this one undoes
  created_at            timestamptz not null default clock_timestamp()
);
comment on table public.nex_payment_events is 'History of moves, voids, restores and deletes of payments. Written only by the security definer functions in payment-moves-2-logic.sql.';
create index if not exists nex_payment_events_payment_idx on public.nex_payment_events (payment_id, created_at desc);
create index if not exists nex_payment_events_from_stu_idx on public.nex_payment_events (from_student_id, created_at desc);
create index if not exists nex_payment_events_to_stu_idx   on public.nex_payment_events (to_student_id, created_at desc);

alter table public.nex_payment_events enable row level security;
revoke all on public.nex_payment_events from public, anon, authenticated;
grant select on public.nex_payment_events to authenticated;   -- read only. There is deliberately no insert, update or delete grant or policy.
drop policy if exists nex_payment_events_sel on public.nex_payment_events;
create policy nex_payment_events_sel on public.nex_payment_events for select to authenticated using ((select public.nex_open()));
drop policy if exists yatra_lock_hours on public.nex_payment_events;
create policy yatra_lock_hours on public.nex_payment_events as restrictive for all to authenticated using ((select public.yatra_lock_ok())) with check ((select public.yatra_lock_ok()));

-- live updates: a change to the history leaves one ping, like every other main table (only when the ping function exists; it carries no data)
do $$ begin
  if to_regprocedure('public.nex_live_ping_fn()') is not null then
    drop trigger if exists t_live_ping on public.nex_payment_events;
    create trigger t_live_ping after insert or delete or update on public.nex_payment_events for each statement execute function public.nex_live_ping_fn();
  end if;
end $$;

notify pgrst, 'reload schema';
commit;
-- VERIFY:  select column_name from information_schema.columns where table_schema = 'public' and table_name = 'nex_payments' and column_name in ('voided_at','voided_by','void_reason','linked_at','linked_by','created_uid','linked_by_uid') order by 1;   -- seven rows
--          select column_name from information_schema.columns where table_schema = 'public' and table_name = 'nex_payment_events' and column_name in ('verified_by_before','verified_at_before','verify_note_before','queue_after','queue_inserted') order by 1;   -- five rows
--          select has_table_privilege('authenticated', 'public.nex_payment_events', 'INSERT'), has_table_privilege('authenticated', 'public.nex_payment_events', 'SELECT');   -- false, true
--          select has_table_privilege('anon', 'public.nex_payment_events', 'SELECT');   -- false
--          select policyname, permissive, cmd from pg_policies where tablename = 'nex_payment_events';   -- nex_payment_events_sel (SELECT) and yatra_lock_hours (restrictive, ALL)
-- ROLLBACK (only after step 2's rollback, which removes the functions and triggers that use these):
--   drop trigger if exists t_live_ping on public.nex_payment_events;
--   drop table if exists public.nex_payment_events;
--   alter table public.nex_payments drop column if exists linked_by_uid, drop column if exists created_uid, drop column if exists linked_by, drop column if exists linked_at, drop column if exists void_reason, drop column if exists voided_by, drop column if exists voided_at;
--   notify pgrst, 'reload schema';
--   (Dropping the table erases the history of every move, void and delete. Take a copy first: select * from public.nex_payment_events;)
