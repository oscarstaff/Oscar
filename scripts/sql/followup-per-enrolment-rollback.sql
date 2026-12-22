-- ROLLBACK of followup-per-enrolment.sql. NOT APPLIED. Run between 19:30 and 8:00 Sydney time. One transaction.
-- ORDER: put the old app back FIRST (the new one reads lead_on and on_leads), then run this. The edge function can stay: followup_id is optional.
-- WHAT IT DOES: removes the three new triggers, puts the six functions back word for word as they were on 22 Dec 2026, refreshes the Leads summary, keeps a copy of relead_at, then drops the new columns
--   and helpers. Follow-ups made or finished since the change are kept, and so is the enrolment each one belongs to (the old functions ignore it). The backup table is never copied over newer work.
--   nex_lead_followup stays read-only for staff: only the database ever wrote to it.
-- AFTER IT: a person with open steps on two enrolments shows only the newest set on the Leads list, as the old functions count only that one.
--   If the change is put on again later, relead_at can be filled from the copy:
--   update public.nex_students s set relead_at = b.relead_at from public.zz_fpe_relead_bak b where b.id = s.id and s.relead_at is null;
--   Two weeks after this ran, if nobody needs them: drop table public.zz_fpe_relead_bak, public.zz_fpe_followups_bak, public.zz_fpe_lead_followup_bak;
begin;
set local lock_timeout = '10s';
set local statement_timeout = '15min';
do $$ begin
  if (now() at time zone 'Australia/Sydney')::time between time '08:00' and time '19:30' then
    raise exception 'Not now: run this between 19:30 and 8:00 Sydney time.';
  end if;
end $$;

drop trigger if exists t_fu_class_booked on public.nex_class_bookings;
drop trigger if exists t_fu_enrolment_removed on public.nex_enrolments;
drop trigger if exists t_fu_enrolment_changed on public.nex_enrolments;
drop function if exists public.nex_fu_on_booking();
drop function if exists public.nex_fu_on_enrol_removed();
drop function if exists public.nex_fu_on_enrol_changed();
drop function if exists public.nex_return_lead(uuid);

create or replace function public.nex_enrolment_new_cycle()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $fn$
declare cur smallint; base date; asg text; who text := public.current_staff_name(); s int;
begin
  if new.deleted_at is not null or new.enrolled_on is null or new.student_id is null then return null; end if;
  if tg_op = 'UPDATE' and new.enrolled_on is not distinct from old.enrolled_on then return null; end if;
  if new.enrolled_on > (now() at time zone 'Australia/Sydney')::date + 1 then return null; end if;   -- ignore far-future dates
  if not coalesce(public.nex_lead_open(new.student_id), false) then return null; end if;
  select max(cycle) into cur from public.nex_followups where student_id = new.student_id and kind = 'lead_cycle';
  if cur is null then return null; end if;
  select (due_at at time zone 'Australia/Sydney')::date - 2 into base from public.nex_followups where student_id = new.student_id and kind = 'lead_cycle' and cycle = cur and step = 1;
  if base is null then select first_contact_on into base from public.nex_students where id = new.student_id; end if;
  if base is not null and new.enrolled_on <= base then return null; end if;
  -- nothing in this cycle has been worked yet: move its steps to the new date instead of starting another cycle
  if not exists (select 1 from public.nex_followups where student_id = new.student_id and kind = 'lead_cycle' and cycle = cur and done_at is not null) then
    update public.nex_followups set due_at = ((new.enrolled_on + step * 2)::timestamp + time '09:00') at time zone 'Australia/Sydney'
     where student_id = new.student_id and kind = 'lead_cycle' and cycle = cur and done_at is null and step between 1 and 3;
    return null;
  end if;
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

drop function if exists public.nex_start_lead_cycle(uuid, date, text, uuid);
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

CREATE OR REPLACE FUNCTION public.nex_close_cycle_on_docs()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
begin
  if new.stage = 'docs_completed' and new.deleted_at is null and (tg_op = 'INSERT' or old.stage is distinct from new.stage) then
    update nex_followups set done_at = now(), done_by = 'Nex (docs completed)'
     where student_id = new.student_id and kind = 'lead_cycle' and done_at is null;
  end if;
  return null;
end $function$;

CREATE OR REPLACE FUNCTION public.nex_recalc_paid(p_student uuid)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
declare tot numeric;
BEGIN
  if not public.yatra_lock_ok() then raise exception 'Yatra is closed.' using errcode = '42501'; end if;
  if p_student is null then return; end if;
  insert into public.nex_student_paid(student_id, paid_total, updated_at)
  select p_student, coalesce(sum(amount), 0), now() from public.nex_payments where student_id = p_student and verify_status = 'confirmed'
  on conflict (student_id) do update set paid_total = excluded.paid_total, updated_at = now();
  select paid_total into tot from public.nex_student_paid where student_id = p_student;
  -- once someone has paid $200 they are a student, so the lead follow-up cycle stops
  if coalesce(tot, 0) >= 200 then
    update public.nex_followups set done_at = now(), done_by = 'Nex (now a student)'
    where student_id = p_student and kind = 'lead_cycle' and done_at is null;
  end if;
end $function$;

revoke all on function public.nex_enrolment_new_cycle(), public.nex_lead_fu_refresh(uuid), public.nex_close_cycle_on_docs(), public.nex_recalc_paid(uuid) from public, anon, authenticated;
revoke all on function public.nex_start_lead_cycle(uuid, date, text), public.nex_done_followup(uuid, date) from public, anon;
grant execute on function public.nex_start_lead_cycle(uuid, date, text), public.nex_done_followup(uuid, date) to authenticated, service_role;
grant execute on function public.nex_enrolment_new_cycle(), public.nex_lead_fu_refresh(uuid), public.nex_close_cycle_on_docs(), public.nex_recalc_paid(uuid) to service_role;

do $$ declare s uuid; begin
  for s in select distinct student_id from public.nex_followups where kind = 'lead_cycle' and student_id is not null loop perform public.nex_lead_fu_refresh(s); end loop;
end $$;

drop function if exists public.nex_fu_start(uuid, boolean);
drop function if exists public.nex_fu_recheck(uuid);
drop function if exists public.nex_fu_pay_done(uuid);
drop function if exists public.nex_fu_is_payment(text);
drop function if exists public.nex_enrol_lead_open(uuid);
drop function if exists public.nex_enrol_stopped(uuid);
drop function if exists public.nex_enrol_paid_stop(uuid);
drop function if exists public.nex_enrol_booked(uuid);
drop function if exists public.nex_row_enrolment(uuid, date);
drop function if exists public.nex_course_main(uuid);
drop index if exists public.nex_followups_enrolment_idx;
-- keep who came back and when, before the column goes
create table if not exists public.zz_fpe_relead_bak (id uuid primary key, relead_at timestamptz);
alter table public.zz_fpe_relead_bak enable row level security;
revoke all on public.zz_fpe_relead_bak from public, anon, authenticated;
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'nex_students' and column_name = 'relead_at') then
    insert into public.zz_fpe_relead_bak (id, relead_at) select id, relead_at from public.nex_students where relead_at is not null on conflict (id) do update set relead_at = excluded.relead_at;
  end if;
end $$;
alter table public.nex_student_paid drop column if exists on_leads;
alter table public.nex_student_paid drop column if exists relead;
alter table public.nex_students drop column if exists lead_on;
alter table public.nex_students drop column if exists relead_at;
notify pgrst, 'reload schema';
commit;
-- VERIFY (read only): select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('nex_enrol_lead_open','nex_enrol_stopped','nex_enrol_paid_stop','nex_row_enrolment','nex_course_main','nex_enrol_booked',
--   'nex_fu_is_payment','nex_fu_pay_done','nex_fu_recheck','nex_fu_start','nex_return_lead','nex_fu_on_booking','nex_fu_on_enrol_removed','nex_fu_on_enrol_changed');   -- 0
