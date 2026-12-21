-- NOT APPLIED. Do NOT run on the live project (kokvtrlhdbxwtbcppzuo) until Sanny has said go for EACH step below.
-- Every step runs between 19:30 and 8:00 Sydney (Sanny's rule; each step refuses to run outside it). Safe to run twice. Each step is its own transaction.
--
-- Placement status moves from nex_payment_queue.placement_status (one value per payment) to nex_enrolments.placement_status (one value per enrolment).
-- This file is Steps 1, 2 and 3. Step 4 (the behaviour switch) is placement-status-enrolment-step4-switch.sql. Step 9 (retire the queue column, two weeks later)
-- is placement-status-enrolment-retire.sql. Read-only checks: placement-status-enrolment-step0-read-only.sql and placement-status-enrolment-verify.sql.
-- There is NO Stage step: Stage = 'placement' is already set by the live triggers nex_placement_stage_sync / nex_placement_stage_revert (a placement that gets a batch).
--
-- Release order:  Step 0 (read only, done for queries 1, 2, 3, 7; 4, 5, 6, 9 still to read)  ->  Step 1  ->  Step 2  ->  Step 3  ->  verify V1 to V5
--                 ->  Step 4 (own go-ahead)  ->  verify V3, V6, V7  ->  merge the app (nex.html?v=213)  ->  two weeks  ->  Step 9.
-- The app hides the Placement status control until the column exists (psReady() in pl-core.js, flag PS.plc), so the app can be merged before or after Step 1.
-- But the app reads and writes ONLY the enrolment, so merge it only after Step 4, or the database rules (documents, Ready list) would still follow the queue.
-- #274's placement-status-enrolment.sql (First Aid held, Course type) is independent. It is NOT applied live and does not have to be run first: plc_status (Yes / No) is not created any more.
--
-- Time check used by every step:   select (now() at time zone 'Australia/Sydney')::time;   -- must be before 08:00 or after 19:30

-- =====================================================================================================================================================
-- STEP 1. Column, check, index, private backup tables. Additive; no behaviour change.
-- =====================================================================================================================================================
begin;
do $$ begin
  if (now() at time zone 'Australia/Sydney')::time between time '08:00' and time '19:30' then
    raise exception 'Not now: run this between 19:30 and 8:00 Sydney time.';
  end if;
  -- the new column is covered by the table-level grant. If the table were using column grants it would not be: stop and add the grant line below.
  if not (has_table_privilege('authenticated', 'public.nex_enrolments', 'SELECT') and has_table_privilege('authenticated', 'public.nex_enrolments', 'UPDATE') and has_table_privilege('authenticated', 'public.nex_enrolments', 'INSERT')) then
    raise exception 'nex_enrolments does not have table-level grants for authenticated. After this step run: grant select, insert, update (placement_status) on public.nex_enrolments to authenticated;  (and read step0 query 4, column grants).';
  end if;
  if exists (select 1 from public.nex_payment_queue where placement_status is not null
              and placement_status not in ('plc_interested', 'plc_nyc', 'plc_done', 'confirmed_no_plc')) then
    raise exception 'The payment queue holds a placement_status that is not one of the four keys (plc_interested, plc_nyc, plc_done, confirmed_no_plc). Map it with Sanny first (step0 query 5).';
  end if;
end $$;

alter table public.nex_enrolments add column if not exists placement_status text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'nex_enrolments_placement_status_chk') then
    alter table public.nex_enrolments add constraint nex_enrolments_placement_status_chk
      check (placement_status in ('plc_interested', 'plc_nyc', 'plc_done', 'confirmed_no_plc'));   -- shown as Yes, Not decided, Done, No. The old plc_not_required is gone.
  end if;
end $$;
comment on column public.nex_enrolments.placement_status is 'Placement status of this enrolment (was nex_payment_queue.placement_status). Set by anyone with Yatra access. NULL = not set.';
create index if not exists nex_enrolments_placement_status_idx on public.nex_enrolments (placement_status) where placement_status is not null;

-- backups: private (RLS on, no policy, no grant). Their names start zz_, so the policy loops over nex_% tables never touch them.
create table if not exists public.zz_placement_move_fn_bak  (sig text primary key, def text not null, saved_at timestamptz not null default now());
create table if not exists public.zz_placement_move_trg_bak (tgname text, relname text, def text, saved_at timestamptz not null default now(), primary key (tgname, relname));
create table if not exists public.zz_placement_move_bak (
  enrolment_id uuid primary key, stage text, placement_status_before text,
  queue_rows int, distinct_vals int, queue_id uuid, queue_value text, new_value text, saved_at timestamptz not null default now());
alter table public.zz_placement_move_fn_bak  enable row level security;
alter table public.zz_placement_move_trg_bak enable row level security;
alter table public.zz_placement_move_bak     enable row level security;
revoke all on public.zz_placement_move_fn_bak, public.zz_placement_move_trg_bak, public.zz_placement_move_bak from anon, authenticated;

-- the live bodies and triggers as they are BEFORE any step changes them (Step 4 and the rollbacks use these)
insert into public.zz_placement_move_fn_bak (sig, def)
  select p.oid::regprocedure::text, pg_get_functiondef(p.oid) from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('nex_plc_off', 'nex_plc_of', 'nex_plc_off_enrol', 'nex_plc_back_on', 'nex_plc_on_queue_insert', 'nex_plc_sync_booking', 'nex_pay_guard',
                       'nex_enrol_stage_rules', 'nex_placement_docs', 'nex_placement_docs_gate', 'nex_close_cycle_on_docs')
  on conflict (sig) do nothing;
insert into public.zz_placement_move_trg_bak (tgname, relname, def)
  select tgname, tgrelid::regclass::text, pg_get_triggerdef(oid) from pg_trigger
   where not tgisinternal and tgrelid in ('public.nex_enrolments'::regclass, 'public.nex_payment_queue'::regclass, 'public.nex_placements'::regclass, 'public.nex_class_bookings'::regclass)
  on conflict do nothing;
notify pgrst, 'reload schema';
commit;
-- VERIFY step 1:  select column_name, data_type from information_schema.columns where table_name = 'nex_enrolments' and column_name = 'placement_status';   -- one row
--                 select count(*) from public.zz_placement_move_fn_bak;   -- 8 or more rows (functions that exist)
--                 select count(*) from public.nex_enrolments where placement_status is not null;   -- 0
-- ROLLBACK step 1 (only before step 2 matters; after step 2 keep the column; NEVER after step 4: it drops zz_placement_move_fn_bak, the only saved copy of the live function bodies):
--   drop table if exists public.zz_placement_move_bak, public.zz_placement_move_trg_bak, public.zz_placement_move_fn_bak;
--   drop index if exists public.nex_enrolments_placement_status_idx;
--   alter table public.nex_enrolments drop constraint if exists nex_enrolments_placement_status_chk;
--   alter table public.nex_enrolments drop column if exists placement_status;
--   notify pgrst, 'reload schema';

-- =====================================================================================================================================================
-- STEP 2. Backfill. Data is written; behaviour must not change (nex_plc_off_enrol still reads the queue until Step 4).
-- Rule, copied from the LIVE nex_plc_off_enrol: for each enrolment the NEWEST queue row decides: order by updated_at desc nulls last, created_at desc (the live function has no
-- tie-break; this adds id desc, and V3 lists any enrolment where that makes a difference). The newest row's value is used even when it is null (null = "not off" today, so "not set").
-- Queue rows with no enrolment are never copied.
-- =====================================================================================================================================================
-- 2a. Plan table (no change to live rows). Run, then READ the counts and the exception lists with Sanny before 2b.
-- 2a and 2b belong together: run them in the same session, the same night. The plan is a picture of the queue at that moment; if 2b waits for another night, build 2a again (it starts by emptying
-- the plan table). It refuses to empty the plan once 2b has written anything, because then it would lose the "before" values the step 2 rollback needs.
begin;
do $$ begin
  if (now() at time zone 'Australia/Sydney')::time between time '08:00' and time '19:30' then raise exception 'Not now: run this between 19:30 and 8:00 Sydney time.'; end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'nex_enrolments' and column_name = 'placement_status') then raise exception 'Run step 1 first.'; end if;
  if exists (select 1 from public.nex_enrolments where placement_status is not null) then raise exception 'Step 2b has already written. Do not rebuild the plan; it holds the before values.'; end if;
end $$;
delete from public.zz_placement_move_bak;   -- our own private plan table, not live data: a fresh picture of the queue
with agg as (
  select enrolment_id, count(*) as n, count(distinct coalesce(placement_status, '~')) as nd
    from public.nex_payment_queue where enrolment_id is not null group by 1),
newest as (
  select distinct on (enrolment_id) id, enrolment_id, placement_status
    from public.nex_payment_queue where enrolment_id is not null
   order by enrolment_id, updated_at desc nulls last, created_at desc, id desc)
insert into public.zz_placement_move_bak (enrolment_id, stage, placement_status_before, queue_rows, distinct_vals, queue_id, queue_value, new_value)
select e.id, e.stage, e.placement_status, coalesce(a.n, 0), coalesce(a.nd, 0), n.id, n.placement_status, n.placement_status
  from public.nex_enrolments e
  left join agg a on a.enrolment_id = e.id
  left join newest n on n.enrolment_id = e.id
on conflict (enrolment_id) do nothing;
commit;
-- READ (2a):
--   select count(*) as enrolments, count(*) filter (where new_value is not null) as will_get_a_value, count(*) filter (where queue_rows = 0) as no_queue_row,
--          count(*) filter (where distinct_vals > 1) as disagreeing from public.zz_placement_move_bak;           -- expect the number from step0 query 6
--   select new_value, count(*) from public.zz_placement_move_bak group by 1 order by 2 desc;                      -- only the four keys and null
-- Sheet for Sanny (nothing here is changed beyond "the newest row wins"): the disagreeing ones, the ones where the newest row is blank but an older row has a value, and the ones where the newest
-- row is an "off" value but an older one is interested:  see placement-status-enrolment-verify.sql V6.
-- If Sanny says "leave the disagreeing ones blank":   update public.zz_placement_move_bak set new_value = null where distinct_vals > 1;

-- 2b. Write. First a batch of 20, check, then repeat the 500 batch until it says UPDATE 0. Triggers stay ON so the audit table records each change.
-- Only blank enrolments are filled, so running it again never overwrites a value staff have set since. Each run takes the next rows that are still blank.
-- (batch of 20)
begin;
do $$ begin
  if (now() at time zone 'Australia/Sydney')::time between time '08:00' and time '19:30' then raise exception 'Not now: run this between 19:30 and 8:00 Sydney time.'; end if;
end $$;
update public.nex_enrolments e set placement_status = b.new_value
  from public.zz_placement_move_bak b
 where b.enrolment_id = e.id and e.placement_status is null and b.new_value is not null
   and e.id in (select b2.enrolment_id from public.zz_placement_move_bak b2 join public.nex_enrolments e2 on e2.id = b2.enrolment_id
                 where b2.new_value is not null and e2.placement_status is null order by b2.enrolment_id limit 20);
commit;
-- CHECK after the first 20 (must be 0: an update that fired a stage trigger would show here; step0 query 3 says none should):
--   select count(*) from public.nex_enrolments e join public.zz_placement_move_bak b on b.enrolment_id = e.id where e.stage is distinct from b.stage;
-- If it is not 0, stop and undo the batch with the 2 rollback below.
-- (batches of 500: the same statement with  limit 500  instead of  limit 20, run until UPDATE 0)
-- begin; ...same do-block...
-- update public.nex_enrolments e set placement_status = b.new_value from public.zz_placement_move_bak b
--  where b.enrolment_id = e.id and e.placement_status is null and b.new_value is not null
--    and e.id in (select b2.enrolment_id from public.zz_placement_move_bak b2 join public.nex_enrolments e2 on e2.id = b2.enrolment_id
--                  where b2.new_value is not null and e2.placement_status is null order by b2.enrolment_id limit 500);
-- commit;
-- Side effects to expect and accept: one audit row per changed enrolment, no staff name (the Activity feed reads "System (automatic) ... placement status: blank -> X (moved from the payment queue)");
-- updated_at on those enrolments moves; a Live update ping goes out (night, harmless); nex_status_history gets no rows.
-- VERIFY step 2: placement-status-enrolment-verify.sql V1 (0), V2 (0), V3 (0: the old nex_plc_off_enrol and the new rule agree on every enrolment), V4, V5.
-- IF V3 IS NOT 0, BEFORE STEP 4: a payment added, or a booking flag changed, between 2b and now can leave the newest queue row different from the enrolment (the step 3 mirror only follows
-- UPDATES of a queue row, not new rows). Re-sync from the queue (the old rule, which is still live until step 4), then run V3 again. Only before step 4, never after it:
--   begin;
--   update public.nex_enrolments e set placement_status = n.placement_status
--     from (select distinct on (enrolment_id) enrolment_id, placement_status from public.nex_payment_queue where enrolment_id is not null
--            order by enrolment_id, updated_at desc nulls last, created_at desc, id desc) n
--    where n.enrolment_id = e.id and e.placement_status is distinct from n.placement_status;
--   commit;
-- IF V3 STILL SHOWS DISAGREEMENTS AFTER THE RESYNC, THE CAUSE IS TIES: two queue rows of one enrolment with the same updated_at and the same created_at. The old function picked either of them,
-- the resync picks the higher id, and the two can differ. Remedy, per enrolment, decided by Sanny (nothing here is automatic):
--   1. list the tied rows with their values (one line per tied queue row):
--        select q.enrolment_id, q.id as queue_id, q.placement_status, q.updated_at, q.created_at, e.placement_status as enrolment_value
--          from public.nex_payment_queue q join public.nex_enrolments e on e.id = q.enrolment_id
--         where (q.enrolment_id, q.updated_at, q.created_at) in
--               (select enrolment_id, updated_at, created_at from public.nex_payment_queue where enrolment_id is not null group by 1, 2, 3 having count(*) > 1)
--         order by q.enrolment_id, q.id;
--   2. Sanny picks the value for each enrolment (the status the student should really have).
--   3. set it, one enrolment at a time (replace both placeholders; use null to clear):
--        update public.nex_enrolments set placement_status = '<one of the four keys, or null>' where id = '<enrolment id>';
--      Also set the SAME value on the queue row the old rule reads, or V3 keeps showing the difference until step 4 (a queue update fires the step 3 mirror, which is harmless):
--        update public.nex_payment_queue set placement_status = '<same value>' where id = '<queue id Sanny chose as the winner>';
--   4. run V3 again. It must be 0 before step 4 (the step 4 file stops by itself otherwise).
-- ROLLBACK step 2 (only before step 4 and before the app is live; NEVER after step 4: it would overwrite what staff set after the switch; it also writes audit rows):
--   update public.nex_enrolments e set placement_status = b.placement_status_before from public.zz_placement_move_bak b
--    where b.enrolment_id = e.id and e.placement_status is distinct from b.placement_status_before;

-- =====================================================================================================================================================
-- STEP 3. Temporary mirror, queue -> enrolment, so a Placement change made in an OLD open Yatra tab (the old Payments drawer) still reaches the enrolment.
-- Created right after the backfill, the same night. Removed by Step 9. Only when the queue value really changes, only for the enrolment's newest queue row, and linking a queue row
-- to an enrolment (or an old tab re-sending the old value) never copies anything.
-- =====================================================================================================================================================
begin;
do $$ begin
  if (now() at time zone 'Australia/Sydney')::time between time '08:00' and time '19:30' then raise exception 'Not now: run this between 19:30 and 8:00 Sydney time.'; end if;
end $$;
create or replace function public.nex_plc_mirror_queue() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
begin
  if new.enrolment_id is null or new.enrolment_id is distinct from old.enrolment_id then return new; end if;
  if new.placement_status is not distinct from old.placement_status then return new; end if;
  if new.id is distinct from (select q.id from public.nex_payment_queue q where q.enrolment_id = new.enrolment_id
                               order by q.updated_at desc nulls last, q.created_at desc, q.id desc limit 1) then return new; end if;
  begin
    update public.nex_enrolments set placement_status = new.placement_status
     where id = new.enrolment_id and placement_status is distinct from new.placement_status;
  exception when others then null;   -- a refused copy must never fail the person's save of the queue row
  end;
  return new;
end $f$;
revoke all on function public.nex_plc_mirror_queue() from public, anon, authenticated;
drop trigger if exists zz_plc_mirror on public.nex_payment_queue;
create trigger zz_plc_mirror after update of placement_status, enrolment_id on public.nex_payment_queue
  for each row execute function public.nex_plc_mirror_queue();
commit;
-- VERIFY step 3: select tgname from pg_trigger where tgname = 'zz_plc_mirror' and not tgisinternal;   -- one row
-- ROLLBACK step 3:  drop trigger if exists zz_plc_mirror on public.nex_payment_queue;  drop function if exists public.nex_plc_mirror_queue();
