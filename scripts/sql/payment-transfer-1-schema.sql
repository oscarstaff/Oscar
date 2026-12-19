-- NOT APPLIED. Do NOT run on the live project (kokvtrlhdbxwtbcppzuo) until Sanny has said go. Needs payment-moves-1-schema.sql AND payment-moves-2-logic.sql first (it refuses without them).
-- Payment transfers to ANOTHER STUDENT, STEP 1 of 2: the request table and the history columns. Additive. No behaviour changes until payment-transfer-2-logic.sql.
-- Run between 19:30 and 8:00 Sydney (the file refuses outside it). Safe to run twice. One transaction.
--
-- The rule: moving a payment to a different student's enrolment is a REQUEST, not a move. Any Processing, Accounts or admin user asks (with a reason); any ONE hub admin other
-- than the person who asked approves (that carries the move out) or declines (with a reason). The asker can cancel while it waits. The payment is frozen while a request waits.
--
-- nex_payment_transfer_requests   one row per request. payment_id has NO foreign key on purpose (the record must outlive a hard-deleted payment). Only the security definer
--                                 functions in step 2 write to it: nobody gets insert, update or delete. The ids of both students and enrolments are set by the database from the target
--                                 enrolment, never taken from the browser. preview is a copy of the before/after totals shown at the time, for the audit only: nothing reads it back to decide.
-- nex_payment_events.request_id   links a history row to its request. The kind check now also allows 'transfer_request', 'transfer_decline' and 'transfer_cancel'
--                                 ('transfer' was already allowed: it is the row written when an approval carries the move out).
-- The app (payTransferReady() in pipeline/pl-core.js) asks for these and shows nothing new until step 2 is in, so the app works before and after.

begin;
-- >>> sydney guard
do $$ begin
  if (now() at time zone 'Australia/Sydney')::time between time '08:00' and time '19:30' then
    raise exception 'Not now: run this between 19:30 and 8:00 Sydney time.';
  end if;
  if to_regclass('public.nex_payment_events') is null or to_regprocedure('public.nex_payment_moves_ready()') is null
     or to_regprocedure('public.nex_move_payment(uuid,uuid,text,boolean)') is null or to_regprocedure('public.nex_undo_payment_event(uuid,text,boolean)') is null then
    raise exception 'Run payment-moves-1-schema.sql and payment-moves-2-logic.sql first.';
  end if;
  if to_regprocedure('public.nex_open()') is null or to_regprocedure('public.yatra_lock_ok()') is null then
    raise exception 'nex_open() or yatra_lock_ok() is missing. Run the yatra-lock files first.';
  end if;
end $$;
-- <<< sydney guard

-- the history table may now hold the four request kinds. The check is the one payment-moves-1 made (named by Postgres: nex_payment_events_kind_check).
alter table public.nex_payment_events drop constraint if exists nex_payment_events_kind_check;
alter table public.nex_payment_events add constraint nex_payment_events_kind_check
  check (kind in ('transfer', 'move', 'void', 'restore', 'delete', 'transfer_request', 'transfer_decline', 'transfer_cancel'));
do $$ begin   -- a second check on kind under another name would still refuse the new words: stop if there is one
  if exists (select 1 from pg_constraint c where c.conrelid = 'public.nex_payment_events'::regclass and c.contype = 'c' and c.conname <> 'nex_payment_events_kind_check'
               and pg_get_constraintdef(c.oid) ~ '\mkind\M') then
    raise exception 'nex_payment_events has another check on kind. Read it first (select conname, pg_get_constraintdef(oid) from pg_constraint where conrelid = ''public.nex_payment_events''::regclass).';
  end if;
end $$;
alter table public.nex_payment_events add column if not exists request_id uuid;
comment on column public.nex_payment_events.request_id is 'The transfer request this row belongs to (payment_id has no foreign key, and neither has this).';
create index if not exists nex_payment_events_request_idx on public.nex_payment_events (request_id) where request_id is not null;

create table if not exists public.nex_payment_transfer_requests (
  id                  uuid primary key default gen_random_uuid(),
  payment_id          uuid not null,   -- NO foreign key: the record must outlive a hard-deleted payment
  status              text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'cancelled')),
  amount              numeric not null,
  from_student_id     uuid not null,
  to_student_id       uuid not null,
  from_enrolment_id   uuid,            -- null when the payment had no enrolment
  to_enrolment_id     uuid not null,
  reason              text not null check (char_length(btrim(reason)) between 5 and 500),   -- the requester's reason
  dup_override        boolean not null default false,   -- a hub admin asked to go ahead although the target student seems to have the same payment already
  closed_ack          boolean not null default false,   -- the requester ticked "the target enrolment is closed"
  preview             jsonb,           -- the before/after totals as shown when it was asked. Audit only.
  requested_by        text,            -- the name, for display only
  requested_uid       uuid not null,   -- the login that asked. This is what is checked, never the name.
  requested_at        timestamptz not null default clock_timestamp(),
  decided_by          text,
  decided_uid         uuid,
  decided_at          timestamptz,
  decision_note       text check (decision_note is null or char_length(btrim(decision_note)) between 5 and 500),
  request_event_id    uuid,            -- the history row written when it was asked
  event_id            uuid,            -- the history row written when it was decided
  constraint nex_ptr_two_students   check (from_student_id <> to_student_id),
  constraint nex_ptr_decided_pair   check ((status = 'pending') = (decided_at is null) and (status = 'pending') = (decided_uid is null)),
  constraint nex_ptr_decline_note   check (status <> 'declined' or decision_note is not null),
  constraint nex_ptr_two_people     check (status not in ('approved', 'declined') or decided_uid <> requested_uid),   -- the person who asked never approves or declines their own
  constraint nex_ptr_cancel_self    check (status <> 'cancelled' or decided_uid = requested_uid)
);
comment on table public.nex_payment_transfer_requests is 'Requests to move a payment to another student. Written only by the security definer functions in payment-transfer-2-logic.sql.';
-- one waiting request per payment
create unique index if not exists nex_ptr_one_pending on public.nex_payment_transfer_requests (payment_id) where status = 'pending';
create index if not exists nex_ptr_payment_idx  on public.nex_payment_transfer_requests (payment_id, requested_at desc);
create index if not exists nex_ptr_status_idx   on public.nex_payment_transfer_requests (status, requested_at);
create index if not exists nex_ptr_from_stu_idx on public.nex_payment_transfer_requests (from_student_id);
create index if not exists nex_ptr_to_stu_idx   on public.nex_payment_transfer_requests (to_student_id);

alter table public.nex_payment_transfer_requests enable row level security;
revoke all on public.nex_payment_transfer_requests from public, anon, authenticated;
grant select on public.nex_payment_transfer_requests to authenticated;   -- read only. There is deliberately no insert, update or delete grant or policy.
drop policy if exists nex_ptr_sel on public.nex_payment_transfer_requests;
create policy nex_ptr_sel on public.nex_payment_transfer_requests for select to authenticated using ((select public.nex_open()));
drop policy if exists yatra_lock_hours on public.nex_payment_transfer_requests;
create policy yatra_lock_hours on public.nex_payment_transfer_requests as restrictive for all to authenticated using ((select public.yatra_lock_ok())) with check ((select public.yatra_lock_ok()));

-- live updates: a change to a request leaves one ping, like every other main table (only when the ping function exists; it carries no data)
do $$ begin
  if to_regprocedure('public.nex_live_ping_fn()') is not null then
    drop trigger if exists t_live_ping on public.nex_payment_transfer_requests;
    create trigger t_live_ping after insert or delete or update on public.nex_payment_transfer_requests for each statement execute function public.nex_live_ping_fn();
  end if;
end $$;

notify pgrst, 'reload schema';
commit;
-- VERIFY:  select column_name from information_schema.columns where table_schema = 'public' and table_name = 'nex_payment_events' and column_name = 'request_id';   -- one row
--          select pg_get_constraintdef(oid) from pg_constraint where conname = 'nex_payment_events_kind_check';   -- lists all eight kinds
--          select has_table_privilege('authenticated', 'public.nex_payment_transfer_requests', 'SELECT'), has_table_privilege('authenticated', 'public.nex_payment_transfer_requests', 'INSERT'),
--                 has_table_privilege('authenticated', 'public.nex_payment_transfer_requests', 'UPDATE'), has_table_privilege('authenticated', 'public.nex_payment_transfer_requests', 'DELETE');   -- true, false, false, false
--          select has_table_privilege('anon', 'public.nex_payment_transfer_requests', 'SELECT');   -- false
--          select policyname, permissive, cmd from pg_policies where tablename = 'nex_payment_transfer_requests';   -- nex_ptr_sel (SELECT) and yatra_lock_hours (restrictive, ALL)
--          select indexname from pg_indexes where tablename = 'nex_payment_transfer_requests' order by 1;   -- includes nex_ptr_one_pending
-- ROLLBACK (only after step 2's rollback, which removes the functions and the trigger that use these. Requests and their history rows are erased: take a copy first,
--           select * from public.nex_payment_transfer_requests; and select * from public.nex_payment_events where kind like 'transfer_%';):
--   drop trigger if exists t_live_ping on public.nex_payment_transfer_requests;
--   drop table if exists public.nex_payment_transfer_requests;
--   delete from public.nex_payment_events where kind in ('transfer_request', 'transfer_decline', 'transfer_cancel');   -- the old check cannot hold these words ('transfer' rows stay: the old check allows that word, and a transfer that was carried out stays carried out)
--   alter table public.nex_payment_events drop constraint if exists nex_payment_events_kind_check;
--   alter table public.nex_payment_events add constraint nex_payment_events_kind_check check (kind in ('transfer', 'move', 'void', 'restore', 'delete'));
--   drop index if exists public.nex_payment_events_request_idx;
--   alter table public.nex_payment_events drop column if exists request_id;
--   notify pgrst, 'reload schema';
