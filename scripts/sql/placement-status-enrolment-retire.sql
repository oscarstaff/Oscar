-- NOT APPLIED. Do NOT run until Sanny says go AND the app has been live with Step 4 for about 14 days. Run between 19:30 and 8:00 Sydney (the file refuses outside it).
-- STEP 9: retire the payment queue's placement_status. The column is RENAMED, not dropped, so nothing is lost. A real DROP COLUMN, the zz_ backup tables and the old function
-- nex_plc_back_on() are a later, separate decision.
-- Before running: V9 in placement-status-enrolment-verify.sql is 0 (nobody still uses an old tab) and the Payments page has shown no errors.
-- The gate compares the queue with the snapshot taken in step 4 (zz_placement_queue_snap), NOT updated_at with the enrolment: the enrolment-to-queue mirror moves the newest queue row
-- and its updated_at whenever staff change the status, so updated_at says nothing about old tabs. A real old-tab write is a queue row that differs from the snapshot whose last
-- placement_status change in nex_audit carries a person's name; the mirror always writes the marker 'Placement status (automatic)' in updated_by. Written out at V9 in the verify file.
begin;
do $$
declare bad text; oldtab int;
begin
  if (now() at time zone 'Australia/Sydney')::time between time '08:00' and time '19:30' then raise exception 'Not now: run this between 19:30 and 8:00 Sydney time.'; end if;
  if not exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'zz_placement_queue_snap') then raise exception 'The step 4 snapshot (zz_placement_queue_snap) is missing. Step 4 must have run.'; end if;
  select count(*) into oldtab from public.nex_payment_queue q join public.zz_placement_queue_snap s on s.id = q.id
   where q.placement_status is distinct from s.placement_status
     and coalesce((select a.new_row->>'updated_by' from public.nex_audit a
                    where a.table_name = 'nex_payment_queue' and a.action = 'UPDATE' and a.row_id::text = q.id::text
                      and a.new_row->>'placement_status' is distinct from a.old_row->>'placement_status'
                    order by a.changed_at desc limit 1), '') <> 'Placement status (automatic)';
  if oldtab > 0 then
    raise exception 'V9: % queue rows differ from the step 4 snapshot and were last changed by a person, not by the mirror. Someone is still using an old tab. Stop and read V9.', oldtab;
  end if;
  -- the rename breaks any function that still names the queue column in its text. Only these may mention placement_status:
  select string_agg(p.proname, ', ') into bad from pg_proc p
   where p.pronamespace = 'public'::regnamespace and p.prosrc ilike '%placement_status%'
     and p.proname not in ('nex_plc_off_enrol', 'nex_plc_back_on_enrol', 'nex_plc_sync_booking', 'nex_plc_on_queue_insert', 'nex_plc_mirror_queue', 'nex_plc_mirror_enrol',
                           'nex_plc_back_on', 'nex_pay_guard');
  if bad is not null then raise exception 'These functions mention placement_status and were not reviewed for the rename: %. Read them first.', bad; end if;
end $$;

create table if not exists public.zz_queue_placement_bak as
  select id, enrolment_id, payment_id, placement_status, updated_at, now() as saved_at from public.nex_payment_queue where placement_status is not null;
alter table public.zz_queue_placement_bak enable row level security;
revoke all on public.zz_queue_placement_bak from anon, authenticated;

drop trigger if exists zz_plc_mirror on public.nex_payment_queue;
drop trigger if exists zz_plc_mirror_enrol on public.nex_enrolments;
drop function if exists public.nex_plc_mirror_queue();
drop function if exists public.nex_plc_mirror_enrol();

-- a payment's queue row no longer carries a status: the new insert function only fills a blank enrolment (same body as step 4 d, minus the queue column)
create or replace function public.nex_plc_on_queue_insert() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
declare pp text; found_bk boolean := false; sid uuid; cur text;
begin
  if new.enrolment_id is null then return new; end if;
  select e.student_id, e.placement_status into sid, cur from public.nex_enrolments e where e.id = new.enrolment_id;
  if cur is null then
    select b.placement_plan, true into pp, found_bk
      from public.nex_class_bookings b join public.nex_class_sessions s on s.id = b.session_id and s.kind <> 'renewal'
     where b.status not in ('no_show', 'cancelled', 'rescheduled')
       and (b.enrolment_id = new.enrolment_id or (b.enrolment_id is null and b.student_id = sid))
     order by b.created_at desc limit 1;
    if found_bk then update public.nex_enrolments set placement_status = public.nex_plc_of_flag(pp) where id = new.enrolment_id and placement_status is null; end if;
  end if;
  return new;
end $f$;

-- nex_pay_guard without the nex.plc_sync carve-out (live body of 13 Dec 2026, minus the second rule): only Processing and Accounts change payments
create or replace function public.nex_pay_guard() returns trigger
language plpgsql set search_path to 'public', 'pg_temp' as $f$
begin
  if public.nex_team_ok(array['Processing', 'Accounts']) then return new; end if;
  if tg_op = 'INSERT' then return new; end if;
  raise exception 'Only the Processing and Accounts teams can change payments';
end $f$;

alter table public.nex_payment_queue rename column placement_status to placement_status_retired;
notify pgrst, 'reload schema';
commit;
-- VERIFY: select column_name from information_schema.columns where table_name = 'nex_payment_queue' and column_name like 'placement_status%';   -- placement_status_retired only
--         the Payments page loads; add a test payment to a test enrolment and the enrolment's Placement status is unchanged.
-- ROLLBACK:  (do this in one transaction; never run the step 1 or step 2 rollback after step 4 or 9: step 1's drops the only copy of the live bodies, step 2's overwrites later staff changes)
--   alter table public.nex_payment_queue rename column placement_status_retired to placement_status;
--   -- the live nex_pay_guard as read on 13 Dec 2026 (the only other copy is in zz_placement_move_fn_bak, saved in step 1):
--   create or replace function public.nex_pay_guard() returns trigger language plpgsql set search_path to 'public', 'pg_temp' as $f$
--   begin
--     if public.nex_team_ok(array['Processing','Accounts']) then return new; end if;
--     if tg_op = 'INSERT' then return new; end if;
--     if tg_op = 'UPDATE' and coalesce(current_setting('nex.plc_sync', true), '') = 'on'
--        and (to_jsonb(new) - 'placement_status' - 'updated_at' - 'updated_by') = (to_jsonb(old) - 'placement_status' - 'updated_at' - 'updated_by') then
--       return new;
--     end if;
--     raise exception 'Only the Processing and Accounts teams can change payments';
--   end $f$;
--   -- nex_plc_on_queue_insert: the step 4 body (d) in placement-status-enrolment-step4-switch.sql.
--   -- the mirrors: step 3 (zz_plc_mirror, nex_plc_mirror_queue) in placement-status-enrolment-move.sql and step 4 (e) (zz_plc_mirror_enrol, nex_plc_mirror_enrol) in the step 4 file, if the two weeks are to be repeated.
