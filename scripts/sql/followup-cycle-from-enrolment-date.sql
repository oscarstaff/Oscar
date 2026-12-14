-- APPLIED LIVE 14 Dec 2026 (Sanny said run it now, hours check skipped for this run; both steps). The guards below stay for any re-run. Safe to run twice. Each part is its own transaction. Run STEP 1, then STEP 2.
-- WHAT IT DOES: the lead follow-up cycle (1st, 2nd, 3rd follow-up at 2, 4, 6 days) is counted from the ENROLMENT date, not only from first contact.
--   When a lead's enrolment gets a LATER "Enrolled on" date than the date their current cycle counts from (an old lead comes back and staff edit the enrolment to today),
--   the steps still open in the current cycle are closed (kept in the history, done by "Nex (new enrolment date)") and a NEW cycle of 3 steps starts, counted from the new enrolled-on date.
--   The same happens when a new enrolment is added with a later date than the cycle counts from. A brand-new lead is unchanged: first contact and the enrolment are the same day.
-- RULES (Sanny's choices, 14 Dec 2026): starts only when the enrolment date moves to a later day; old open steps are closed, never deleted; the first cycle also follows the enrolment date.
--   Nothing starts for someone who is not an open lead (paid $200 or more, a class booked or attended, or an enrolment on hold / not interested / docs completed; nex_lead_open decides, as it does for step 4 on).
--   Nothing starts for a person who has never had a cycle (staff start it by hand, as today). An earlier or equal date does nothing. A removed enrolment does nothing.
-- HOW: a new column nex_followups.cycle (1, 2, 3 ...), the unique index becomes (student, cycle, step), the three functions that name that index are updated, and a trigger on nex_enrolments starts the new cycle.
--   The Leads list and the follow-up email function need no change: they look at the open steps only (the list counts only the newest cycle).
-- ROLLBACK (only while no student has a cycle 2; check first): see the end of this file.
-- PREFLIGHT (read only, saved before running): select proname, pg_get_functiondef(oid) from pg_proc where proname in ('nex_start_lead_cycle','nex_done_followup','nex_lead_fu_refresh') and pronamespace = 'public'::regnamespace;
-- VERIFY (read only, after STEP 1): select count(*) from nex_followups where cycle <> 1;   -- 0 until the first restart
--   after STEP 2: select tgname from pg_trigger where tgrelid = 'public.nex_enrolments'::regclass and tgname = 't_enrolment_new_cycle';   -- one row

-- =====================================================================================================================================================
-- STEP 1. The cycle column, the new unique index, and the three functions that named the old index. All in one transaction, so the old index is never missing.
-- =====================================================================================================================================================
begin;
do $$ begin
  if (now() at time zone 'Australia/Sydney')::time between time '08:00' and time '19:30' then raise exception 'Not now: run this between 19:30 and 8:00 Sydney time.'; end if;
end $$;

alter table public.nex_followups add column if not exists cycle smallint not null default 1;
create unique index if not exists nex_followups_lead_cycle_uq2 on public.nex_followups (student_id, cycle, step) where kind = 'lead_cycle';

-- start a cycle (the first one, or by hand): counted from p_first, written into the newest cycle number, and a repeat call is still a no-op
create or replace function public.nex_start_lead_cycle(p_student uuid, p_first date default null, p_assignee text default null)
returns integer language plpgsql set search_path to 'public', 'pg_temp'
as $fn$
declare d date; who text; n integer; paid numeric; cy smallint;
begin
  select coalesce(p_first, first_contact_on, (created_at at time zone 'Australia/Sydney')::date) into d from nex_students where id = p_student and deleted_at is null;
  if d is null then raise exception 'Person not found'; end if;
  select coalesce(paid_total, 0) into paid from nex_student_paid where student_id = p_student;
  if coalesce(paid, 0) >= 200 then return 0; end if;
  who := coalesce(nullif(p_assignee, ''), public.current_staff_name());
  update nex_students set first_contact_on = d where id = p_student and first_contact_on is distinct from d;
  select coalesce(max(cycle), 1) into cy from nex_followups where student_id = p_student and kind = 'lead_cycle';
  insert into nex_followups (student_id, due_at, note, assigned_to, kind, step, cycle, created_by)
  select p_student, ((d + s * 2)::timestamp + time '09:00') at time zone 'Australia/Sydney',
         (case s when 1 then '1st' when 2 then '2nd' else '3rd' end) || ' follow-up', who, 'lead_cycle', s, cy, who
  from generate_series(1, 3) s
  on conflict (student_id, cycle, step) where kind = 'lead_cycle' do nothing;
  get diagnostics n = row_count;
  return n;
end $fn$;

-- finish a follow-up; from the 3rd on, the next one is made in the same cycle
create or replace function public.nex_done_followup(p_id uuid, p_next date default null)
returns jsonb language plpgsql set search_path to 'public', 'pg_temp'
as $fn$
declare f nex_followups%rowtype; who text := public.current_staff_name(); today date := (now() at time zone 'Australia/Sydney')::date; made boolean := false;
begin
  select * into f from nex_followups where id = p_id for update;
  if not found then raise exception 'Follow-up not found'; end if;
  if f.done_at is not null then return jsonb_build_object('ok', true, 'already', true); end if;
  if f.kind = 'lead_cycle' and coalesce(f.step, 0) >= 3 and public.nex_lead_open(f.student_id) then
    if p_next is null then raise exception 'NEXT_DATE_NEEDED: pick the date of the next follow-up'; end if;
    if p_next < today then raise exception 'Pick a date from today on.'; end if;
    insert into nex_followups (student_id, due_at, note, assigned_to, kind, step, cycle, created_by)
    values (f.student_id, (p_next::timestamp + time '09:00') at time zone 'Australia/Sydney', public.nex_ordinal(f.step + 1) || ' follow-up', f.assigned_to, 'lead_cycle', f.step + 1, f.cycle, who)
    on conflict (student_id, cycle, step) where kind = 'lead_cycle' do nothing;
    made := true;
  end if;
  update nex_followups set done_at = now(), done_by = coalesce(who, done_by) where id = p_id;
  return jsonb_build_object('ok', true, 'next_created', made);
end $fn$;

-- the one-row summary the Leads list reads: only the NEWEST cycle counts, so an old closed cycle never shows as "3 done" or hides the new steps
create or replace function public.nex_lead_fu_refresh(p_student uuid)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp'
as $fn$
declare tot int; opn int; cur smallint;
begin
  if not public.yatra_lock_ok() then raise exception 'Yatra is closed.' using errcode = '42501'; end if;
  if p_student is null then return; end if;
  select max(cycle) into cur from public.nex_followups where student_id = p_student and kind = 'lead_cycle';
  select count(*), count(*) filter (where done_at is null) into tot, opn from public.nex_followups where student_id = p_student and kind = 'lead_cycle' and cycle = cur;
  if tot = 0 then delete from public.nex_lead_followup where student_id = p_student; return; end if;
  insert into public.nex_lead_followup (student_id, step, due_at, due_day, assigned_to, open_count, total_count, updated_at)
  select p_student, f.step, f.due_at, (f.due_at at time zone 'Australia/Sydney')::date, f.assigned_to, opn, tot, now()
  from (select 1) x
  left join lateral (select step, due_at, assigned_to from public.nex_followups where student_id = p_student and kind = 'lead_cycle' and cycle = cur and done_at is null order by step limit 1) f on true
  on conflict (student_id) do update set step = excluded.step, due_at = excluded.due_at, due_day = excluded.due_day, assigned_to = excluded.assigned_to, open_count = excluded.open_count, total_count = excluded.total_count, updated_at = now();
end $fn$;

drop index if exists public.nex_followups_lead_cycle_uq;
commit;

-- =====================================================================================================================================================
-- STEP 2. The trigger. Runs when an enrolment is added, or its Enrolled-on date changes.
-- =====================================================================================================================================================
begin;
do $$ begin
  if (now() at time zone 'Australia/Sydney')::time between time '08:00' and time '19:30' then raise exception 'Not now: run this between 19:30 and 8:00 Sydney time.'; end if;
end $$;

create or replace function public.nex_enrolment_new_cycle()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $fn$
declare cur smallint; base date; asg text; who text := public.current_staff_name(); s int;
begin
  if new.deleted_at is not null or new.enrolled_on is null or new.student_id is null then return null; end if;
  if tg_op = 'UPDATE' and new.enrolled_on is not distinct from old.enrolled_on then return null; end if;
  if not coalesce(public.nex_lead_open(new.student_id), false) then return null; end if;
  select max(cycle) into cur from public.nex_followups where student_id = new.student_id and kind = 'lead_cycle';
  if cur is null then return null; end if;
  -- the date the newest cycle counts from: its 1st follow-up is 2 days after it
  select (due_at at time zone 'Australia/Sydney')::date - 2 into base from public.nex_followups where student_id = new.student_id and kind = 'lead_cycle' and cycle = cur and step = 1;
  if base is null then select first_contact_on into base from public.nex_students where id = new.student_id; end if;
  if base is not null and new.enrolled_on <= base then return null; end if;
  select assigned_to into asg from public.nex_followups where student_id = new.student_id and kind = 'lead_cycle' and cycle = cur and assigned_to is not null order by step limit 1;
  update public.nex_followups set done_at = now(), done_by = 'Nex (new enrolment date)' where student_id = new.student_id and kind = 'lead_cycle' and cycle = cur and done_at is null;
  for s in 1..3 loop
    insert into public.nex_followups (student_id, due_at, note, assigned_to, kind, step, cycle, created_by)
    values (new.student_id, ((new.enrolled_on + s * 2)::timestamp + time '09:00') at time zone 'Australia/Sydney',
            (case s when 1 then '1st' when 2 then '2nd' else '3rd' end) || ' follow-up', asg, 'lead_cycle', s, cur + 1, coalesce(who, 'Nex'))
    on conflict (student_id, cycle, step) where kind = 'lead_cycle' do nothing;
  end loop;
  return null;
end $fn$;
revoke all on function public.nex_enrolment_new_cycle() from public, anon, authenticated;

drop trigger if exists t_enrolment_new_cycle on public.nex_enrolments;
create trigger t_enrolment_new_cycle after insert or update of enrolled_on on public.nex_enrolments
  for each row execute function public.nex_enrolment_new_cycle();
commit;

-- =====================================================================================================================================================
-- ROLLBACK (only while no student has a cycle 2: select count(*) from nex_followups where cycle <> 1; must be 0, else the old unique index cannot come back)
--   drop trigger if exists t_enrolment_new_cycle on public.nex_enrolments; drop function if exists public.nex_enrolment_new_cycle();
--   create unique index if not exists nex_followups_lead_cycle_uq on public.nex_followups (student_id, step) where kind = 'lead_cycle';
--   then put the three functions back from the PREFLIGHT copy (they name the old index), then: drop index if exists public.nex_followups_lead_cycle_uq2; alter table public.nex_followups drop column cycle;
-- =====================================================================================================================================================
