-- NOT APPLIED. Do NOT run until Sanny says go AND the app has been live with Step 4 for about 14 days. Run between 19:30 and 8:00 Sydney (the file refuses outside it).
-- STEP 9: retire the payment queue's placement_status. The column is RENAMED, not dropped, so nothing is lost. A real DROP COLUMN, the zz_ backup tables and the old function
-- nex_plc_back_on() are a later, separate decision.
-- Before running: V9 in placement-status-enrolment-verify.sql is 0 (nobody still uses an old tab) and the Payments page has shown no errors.
-- Edit the cutover time on the line marked EDIT below; if it is left as it is, the file stops.
begin;
do $$
declare bad text;
begin
  if (now() at time zone 'Australia/Sydney')::time between time '08:00' and time '19:30' then raise exception 'Not now: run this between 19:30 and 8:00 Sydney time.'; end if;
  if exists (select 1 from public.nex_payment_queue q join public.nex_enrolments e on e.id = q.enrolment_id
              where q.updated_at > '<EDIT: the step 4 time>'::timestamptz and q.placement_status is distinct from e.placement_status) then   -- EDIT
    raise exception 'V9: a queue value newer than step 4 does not match its enrolment. Someone is still using an old tab. Stop.';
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
    if found_bk then update public.nex_enrolments set placement_status = public.nex_plc_of(pp) where id = new.enrolment_id and placement_status is null; end if;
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
-- ROLLBACK: alter table public.nex_payment_queue rename column placement_status_retired to placement_status;
--           then run the step 4 rollback bodies for nex_plc_on_queue_insert and nex_pay_guard (live bodies, saved in zz_placement_move_fn_bak), and recreate the mirrors from step 3 and step 4 (e) if needed.
