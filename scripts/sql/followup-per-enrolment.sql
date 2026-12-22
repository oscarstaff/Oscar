-- APPLIED 22 Dec 2026, 12:06 Sydney time, with Sanny's go-ahead (he chose midday, so the time check below was left out for that run). One transaction. Safe to run again.
-- WHAT IT DOES: the lead follow-ups (1st, 2nd, 3rd ...) belong to ONE ENROLMENT instead of to the person.
-- RULES (Sanny's decisions, 22 Dec 2026):
--   1. An existing lead added again gets a new enrolment, fresh follow-ups, and goes to the top of Leads. The same course again restarts the enrolment they have (nex_return_lead),
--      because a person can have only one live enrolment per course.
--   2. Old follow-up history is tied to one enrolment per student. Nothing new is made for their other enrolments.
--   3. An "Enrolled on" date starts follow-ups only when it is within the last 7 days and not after tomorrow (Sydney).
--   4. Two courses enrolled on the same day get one set, on the main course (Cert III, Cert IV or AIN).
--   5. $200 confirmed stops the set of a Cert III, Cert IV or AIN enrolment (or one with no course yet), counted per enrolment. Any confirmed payment stops the set of any other course.
--   6. A booked or attended class stops only the follow-ups of the enrolment it is linked to.
--   7. Payment follow-ups (Add payment follow-up in the app) are not stopped by a class or by rule 5: they stop once the person has paid the placement minimum, the app's own rule for offering them.
-- HOW: nex_followups.enrolment_id (already there) says whose steps they are. nex_followups.cycle stays numbered per student, so the unique index (student_id, cycle, step) does not change.
-- PARTS: A backup, B columns, C helper functions, D changed functions and two new triggers, E tie the old history to an enrolment.
--   Step F (closing steps that are already stopped by the new rules) is a separate file with a preview: followup-per-enrolment-2-close-stopped.sql
-- RELEASE ORDER: this file, then redeploy the edge function nex-send-followup, then merge the app.
-- ROLLBACK: followup-per-enrolment-rollback.sql (put the old app back first).
-- PREFLIGHT (read only, save the output): select p.oid::regprocedure, p.prosecdef, p.proacl, pg_get_functiondef(p.oid) from pg_proc p where p.pronamespace = 'public'::regnamespace
--   (also: select relacl from pg_class where oid = 'public.nex_lead_followup'::regclass)
--   and p.proname in ('nex_enrolment_new_cycle','nex_start_lead_cycle','nex_done_followup','nex_close_cycle_on_docs','nex_recalc_paid','nex_lead_fu_refresh');
-- VERIFY (read only) is at the end of this file.

begin;
set local lock_timeout = '10s';
set local statement_timeout = '15min';
do $$ begin
  if (now() at time zone 'Australia/Sydney')::time between time '08:00' and time '19:30' then
    raise exception 'Not now: run this between 19:30 and 8:00 Sydney time.';
  end if;
end $$;
do $$ begin
  if to_regprocedure('public.nex_can_act()') is null or to_regprocedure('public.nex_placement_min_paid()') is null or to_regprocedure('public.nex_open()') is null or to_regprocedure('public.yatra_lock_ok()') is null then
    raise exception 'A helper function is missing (nex_can_act, nex_placement_min_paid, nex_open or yatra_lock_ok).';
  end if;
end $$;
-- the paid stop is counted per enrolment, so the payment trigger must also run when only the enrolment of a payment changes
do $$ begin
  if not exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
                  where t.tgrelid = 'public.nex_payments'::regclass and p.proname = 'nex_paid_after_payment' and (t.tgtype & 16) <> 0
                    and (coalesce(array_length(t.tgattr::int2[], 1), 0) = 0
                         or (select attnum from pg_attribute where attrelid = 'public.nex_payments'::regclass and attname = 'enrolment_id') = any (t.tgattr::int2[]))) then
    raise exception 'The payment trigger (nex_paid_after_payment) does not run when a payment moves to another enrolment. Fix that trigger first.';
  end if;
end $$;

-- =====================================================================================================================================================
-- A. BACKUP. Only the first run fills it, so running this file again never overwrites the true "before". Nobody but the database owner can read it.
--    22 Dec 2026: keep for two weeks, then remove (from 5 Jan 2027, if nothing had to be put back): drop table public.zz_fpe_followups_bak, public.zz_fpe_lead_followup_bak;
-- =====================================================================================================================================================
create table if not exists public.zz_fpe_followups_bak as select * from public.nex_followups;
create table if not exists public.zz_fpe_lead_followup_bak as select * from public.nex_lead_followup;
alter table public.zz_fpe_followups_bak enable row level security;
alter table public.zz_fpe_lead_followup_bak enable row level security;
revoke all on public.zz_fpe_followups_bak, public.zz_fpe_lead_followup_bak from public, anon, authenticated;

-- =====================================================================================================================================================
-- B. COLUMNS. No row of nex_students is updated (the generated column is filled by the database without firing triggers).
-- =====================================================================================================================================================
alter table public.nex_students add column if not exists relead_at timestamptz;
alter table public.nex_students add column if not exists lead_on date generated always as (greatest(first_contact_on, (relead_at at time zone 'Australia/Sydney')::date)) stored;
alter table public.nex_student_paid add column if not exists relead boolean not null default false;
alter table public.nex_student_paid add column if not exists on_leads boolean generated always as (paid_total < 200 or relead) stored;
comment on column public.nex_students.relead_at is 'When this person last came back with a new enrolment. first_contact_on is never changed by coming back.';
comment on column public.nex_students.lead_on is 'The day the Leads list sorts by: first contact, or the day they came back if later.';
comment on column public.nex_student_paid.relead is 'True while a follow-up is open on an enrolment that is still to be chased (nex_enrol_stopped is false). Kept by nex_lead_fu_refresh.';
comment on column public.nex_student_paid.on_leads is 'On the Leads list: under $200 in total, or back for another course.';
-- the Leads summary is kept by the database only (nex_lead_fu_refresh); staff read it
revoke all on public.nex_lead_followup from anon;
revoke insert, update, delete, truncate, references, trigger on public.nex_lead_followup from authenticated;
create index if not exists nex_followups_enrolment_idx on public.nex_followups (enrolment_id) where kind = 'lead_cycle';

-- =====================================================================================================================================================
-- C. HELPERS. All with a fixed search_path. Only nex_enrol_lead_open may be called by staff.
-- =====================================================================================================================================================
-- a main course: Cert III, Cert IV or AIN
create or replace function public.nex_course_main(p_qualification uuid)
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp'
as $fn$
  select coalesce((select q.code ~ '^(AIN|CERT3|CERT4)-' from public.nex_qualifications q where q.id = p_qualification), false);
$fn$;

-- the enrolment a payment or booking with no enrolment link counts for: the newest live one that had started no more than 7 days after it, so an old unlinked row never stops a new course.
-- An enrolment started on the EARLIER of its enrolled date and the day it was entered, so giving it a new date does not cut it off from its older payments and bookings.
-- An enrolment that had already started on the day of the row comes before one that started after it, so last week's unlinked booking or payment never stops a course added today when an older course was there.
-- Newest = its enrolled date, or that start when the enrolled date is later than the row.
create or replace function public.nex_row_enrolment(p_student uuid, p_on date)
returns uuid language sql stable security definer set search_path to 'public', 'pg_temp'
as $fn$
  select e.id from public.nex_enrolments e
   cross join lateral (select least(e.enrolled_on, (e.created_at at time zone 'Australia/Sydney')::date) as began) d
   where e.student_id = p_student and e.deleted_at is null and d.began <= p_on + 7
   order by (d.began <= p_on) desc, (case when e.enrolled_on <= p_on + 7 then e.enrolled_on else d.began end) desc, public.nex_course_main(e.qualification_id) desc, e.created_at desc, e.id desc
   limit 1;
$fn$;

-- has enough been paid on this enrolment to stop its follow-ups?
create or replace function public.nex_enrol_paid_stop(p_enrolment uuid)
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp'
as $fn$
  select coalesce((
    select case when e.qualification_id is null or public.nex_course_main(e.qualification_id) then t.paid >= 200 else t.paid > 0 end
      from public.nex_enrolments e
      cross join lateral (
        select coalesce(sum(p.amount), 0) as paid from public.nex_payments p
         where p.student_id = e.student_id and p.verify_status = 'confirmed'
           and (p.enrolment_id = e.id
                or (p.enrolment_id is null and public.nex_row_enrolment(p.student_id, coalesce(p.paid_on, (p.created_at at time zone 'Australia/Sydney')::date)) = e.id))) t
     where e.id = p_enrolment), false);
$fn$;

-- is a class booked or attended for this enrolment?
create or replace function public.nex_enrol_booked(p_enrolment uuid)
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp'
as $fn$
  select exists (select 1 from public.nex_enrolments e join public.nex_class_bookings b on b.student_id = e.student_id and b.status in ('booked', 'attended')
                  where e.id = p_enrolment
                    and (b.enrolment_id = e.id or (b.enrolment_id is null and public.nex_row_enrolment(b.student_id, (b.created_at at time zone 'Australia/Sydney')::date) = e.id)));
$fn$;

-- is there any reason not to chase this enrolment? (removed, a stage that is past or out of chasing, paid, class booked)
-- KEEP IN STEP: the stage list must be the same as FU_STAGE_OFF in pipeline/pl-students.js (scripts/test-followups.mjs checks it).
create or replace function public.nex_enrol_stopped(p_enrolment uuid)
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp'
as $fn$
  select coalesce((
    select e.deleted_at is not null
        or coalesce(e.stage in ('hold', 'not_interested', 'docs_completed', 'processed', 'incomplete_docs', 'placement', 'certificate_issued', 'blended', 'issue'), false)
        or public.nex_enrol_paid_stop(e.id)
        or public.nex_enrol_booked(e.id)
      from public.nex_enrolments e where e.id = p_enrolment), true);
$fn$;

-- a payment follow-up: addFollowup in pipeline/pl-students.js writes "4th follow-up: Payment ..."
create or replace function public.nex_fu_is_payment(p_note text)
returns boolean language sql immutable set search_path to 'public', 'pg_temp'
as $fn$ select position('follow-up: Payment' in coalesce(p_note, '')) > 0; $fn$;

-- has the person paid enough for payment follow-ups to stop? The rule the app offers them by (fuPayDue): confirmed payments less refunds have reached the placement minimum.
create or replace function public.nex_fu_pay_done(p_student uuid)
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp'
as $fn$
  select coalesce((select sum(p.amount) from public.nex_payments p where p.student_id = p_student and p.verify_status = 'confirmed'), 0)
       - coalesce((select sum(r.amount) from public.nex_refunds r join public.nex_enrolments e on e.id = r.enrolment_id where e.student_id = p_student and e.deleted_at is null), 0)
      >= coalesce(public.nex_placement_min_paid(), 500);
$fn$;

-- the one staff may call (through nex_start_lead_cycle and nex_done_followup): Yatra is open to them and the enrolment is still to be chased
create or replace function public.nex_enrol_lead_open(p_enrolment uuid)
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp'
as $fn$
  select coalesce((select public.nex_open()), false) and not public.nex_enrol_stopped(p_enrolment);
$fn$;

revoke all on function public.nex_course_main(uuid), public.nex_row_enrolment(uuid, date), public.nex_enrol_paid_stop(uuid), public.nex_enrol_stopped(uuid), public.nex_enrol_lead_open(uuid), public.nex_enrol_booked(uuid), public.nex_fu_is_payment(text), public.nex_fu_pay_done(uuid) from public, anon, authenticated;
grant execute on function public.nex_course_main(uuid), public.nex_row_enrolment(uuid, date), public.nex_enrol_paid_stop(uuid), public.nex_enrol_stopped(uuid), public.nex_enrol_lead_open(uuid), public.nex_enrol_booked(uuid), public.nex_fu_is_payment(text), public.nex_fu_pay_done(uuid) to service_role;
grant execute on function public.nex_enrol_lead_open(uuid) to authenticated;

-- =====================================================================================================================================================
-- D. CHANGED FUNCTIONS
-- =====================================================================================================================================================
-- the one-row summary the Leads list reads: the earliest open step of the newest set that is still to be chased; a set on a stopped enrolment shows only when there is no other. So someone who came
-- back shows the new set's 1st follow-up, and an older course's open steps stay on their record. The counts are those of that set.
create or replace function public.nex_lead_fu_refresh(p_student uuid)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp'
as $fn$
declare tot int; opn int; cur smallint; back boolean;
begin
  if not public.yatra_lock_ok() then raise exception 'Yatra is closed.' using errcode = '42501'; end if;
  if p_student is null then return; end if;
  -- back for another course: an open step on an enrolment that is still to be chased
  back := exists (select 1 from public.nex_enrolments e
                   where e.student_id = p_student and e.deleted_at is null
                     and exists (select 1 from public.nex_followups f where f.enrolment_id = e.id and f.kind = 'lead_cycle' and f.done_at is null)
                     and not public.nex_enrol_stopped(e.id));
  update public.nex_student_paid set relead = back where student_id = p_student and relead is distinct from back;
  select cycle into cur from public.nex_followups where student_id = p_student and kind = 'lead_cycle' and done_at is null
   order by (case when enrolment_id is null then false else public.nex_enrol_stopped(enrolment_id) end), cycle desc, step limit 1;
  if cur is null then select max(cycle) into cur from public.nex_followups where student_id = p_student and kind = 'lead_cycle'; end if;
  select count(*), count(*) filter (where done_at is null) into tot, opn from public.nex_followups where student_id = p_student and kind = 'lead_cycle' and cycle = cur;
  if tot = 0 then delete from public.nex_lead_followup where student_id = p_student; return; end if;
  insert into public.nex_lead_followup (student_id, step, due_at, due_day, assigned_to, open_count, total_count, updated_at)
  select p_student, f.step, f.due_at, (f.due_at at time zone 'Australia/Sydney')::date, f.assigned_to, opn, tot, now()
  from (select 1) x
  left join lateral (select step, due_at, assigned_to from public.nex_followups where student_id = p_student and kind = 'lead_cycle' and cycle = cur and done_at is null order by step limit 1) f on true
  on conflict (student_id) do update set step = excluded.step, due_at = excluded.due_at, due_day = excluded.due_day, assigned_to = excluded.assigned_to, open_count = excluded.open_count, total_count = excluded.total_count, updated_at = now();
end $fn$;
revoke all on function public.nex_lead_fu_refresh(uuid) from public, anon, authenticated;
grant execute on function public.nex_lead_fu_refresh(uuid) to service_role;

-- an enrolment took over steps, or its course changed: close them if it is already paid, booked into a class or done with documents. Payment follow-ups stay.
create or replace function public.nex_fu_recheck(p_enrolment uuid)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp'
as $fn$
declare why text;
begin
  if not exists (select 1 from public.nex_followups where enrolment_id = p_enrolment and kind = 'lead_cycle' and done_at is null) then return; end if;
  why := case when public.nex_enrol_paid_stop(p_enrolment) then 'Nex (now a student)' when public.nex_enrol_booked(p_enrolment) then 'Nex (class booked)'
              when exists (select 1 from public.nex_enrolments where id = p_enrolment and stage = 'docs_completed') then 'Nex (docs completed)' end;
  if why is null then return; end if;
  update public.nex_followups set done_at = now(), done_by = why where enrolment_id = p_enrolment and kind = 'lead_cycle' and done_at is null and not public.nex_fu_is_payment(note);
end $fn$;

-- start (or restart) the set of one enrolment, counted from its enrolled date. The callers hold the per-student lock and have checked the enrolment is to be chased.
-- p_fresh: always a new set, for whoever is doing it (nex_return_lead). Answers 'started', 'moved', 'unchanged', 'same_day' (the set of another course enrolled the same day stands for both) or 'same_day_none' (that main course has nothing open: it is paid, booked or finished).
create or replace function public.nex_fu_start(p_enrolment uuid, p_fresh boolean)
returns text language plpgsql security definer set search_path to 'public', 'pg_temp'
as $fn$
declare e public.nex_enrolments%rowtype; cur smallint; nxt smallint; mv smallint; base date; asg text; who text := public.current_staff_name(); s int; is_main boolean; own_open boolean; other_open boolean;
begin
  select * into e from public.nex_enrolments where id = p_enrolment;
  is_main := public.nex_course_main(e.qualification_id);
  own_open := exists (select 1 from public.nex_followups where enrolment_id = e.id and kind = 'lead_cycle' and done_at is null);
  -- another live enrolment with the same date: one set between them, on the main course. One that is on hold or not interested does not count, but its untouched steps are taken over.
  if exists (select 1 from public.nex_enrolments o where o.student_id = e.student_id and o.id <> e.id and o.deleted_at is null and o.enrolled_on = e.enrolled_on and coalesce(o.stage, '') not in ('hold', 'not_interested')
              and public.nex_course_main(o.qualification_id) and (public.nex_enrol_stopped(o.id) or exists (select 1 from public.nex_followups f where f.enrolment_id = o.id and f.kind = 'lead_cycle'))) then
    other_open := exists (select 1 from public.nex_enrolments o join public.nex_followups f on f.enrolment_id = o.id and f.kind = 'lead_cycle' and f.done_at is null
                           where o.student_id = e.student_id and o.id <> e.id and o.deleted_at is null and o.enrolled_on = e.enrolled_on and coalesce(o.stage, '') not in ('hold', 'not_interested') and public.nex_course_main(o.qualification_id));
    if own_open and other_open then   -- this date was moved onto the other course's day: the main course keeps the only open set
      update public.nex_followups set done_at = now(), done_by = 'Nex (new enrolment date)' where enrolment_id = e.id and kind = 'lead_cycle' and done_at is null;
    end if;
    return case when other_open then 'same_day' else 'same_day_none' end;
  end if;
  if not is_main and exists (select 1 from public.nex_enrolments o join public.nex_followups f on f.enrolment_id = o.id and f.kind = 'lead_cycle' and f.done_at is null
                              where o.student_id = e.student_id and o.id <> e.id and o.deleted_at is null and o.enrolled_on = e.enrolled_on and coalesce(o.stage, '') not in ('hold', 'not_interested')) then
    update public.nex_followups set done_at = now(), done_by = 'Nex (new enrolment date)' where enrolment_id = e.id and kind = 'lead_cycle' and done_at is null;
    return 'same_day';
  end if;
  select max(f.cycle) into mv from public.nex_enrolments o join public.nex_followups f on f.enrolment_id = o.id and f.kind = 'lead_cycle' and f.done_at is null
   where o.student_id = e.student_id and o.id <> e.id and o.deleted_at is null and o.enrolled_on = e.enrolled_on
     and (coalesce(o.stage, '') not in ('hold', 'not_interested')
          or not exists (select 1 from public.nex_followups d where d.student_id = e.student_id and d.kind = 'lead_cycle' and d.cycle = f.cycle and d.done_at is not null));
  if mv is not null and not own_open then
    update public.nex_followups set enrolment_id = e.id where student_id = e.student_id and kind = 'lead_cycle' and cycle = mv;
    return 'moved';
  elsif mv is not null then   -- this course already has its own open set: the other one's is closed
    update public.nex_followups set done_at = now(), done_by = 'Nex (new enrolment date)' where student_id = e.student_id and kind = 'lead_cycle' and cycle = mv and done_at is null;
  end if;
  -- this enrolment's own newest cycle
  select max(cycle) into cur from public.nex_followups where enrolment_id = e.id and kind = 'lead_cycle';
  if cur is not null and not p_fresh then
    select (due_at at time zone 'Australia/Sydney')::date - 2 into base from public.nex_followups where student_id = e.student_id and kind = 'lead_cycle' and cycle = cur and step = 1;
    if base is null then select first_contact_on into base from public.nex_students where id = e.student_id; end if;
    if base is not null and e.enrolled_on <= base then return 'unchanged'; end if;
    -- nothing in this cycle has been worked yet: move its steps to the new date instead of starting another cycle
    if not exists (select 1 from public.nex_followups where student_id = e.student_id and kind = 'lead_cycle' and cycle = cur and done_at is not null) then
      update public.nex_followups set due_at = ((e.enrolled_on + step * 2)::timestamp + time '09:00') at time zone 'Australia/Sydney'
       where student_id = e.student_id and kind = 'lead_cycle' and cycle = cur and done_at is null and step between 1 and 3;
      return 'unchanged';
    end if;
    select assigned_to into asg from public.nex_followups where student_id = e.student_id and kind = 'lead_cycle' and cycle = cur and assigned_to is not null order by step limit 1;
  end if;
  update public.nex_followups set done_at = now(), done_by = 'Nex (new enrolment date)' where enrolment_id = e.id and kind = 'lead_cycle' and done_at is null;
  select coalesce(max(cycle), 0) + 1 into nxt from public.nex_followups where student_id = e.student_id and kind = 'lead_cycle';
  for s in 1..3 loop
    insert into public.nex_followups (student_id, enrolment_id, due_at, note, assigned_to, kind, step, cycle, created_by)
    values (e.student_id, e.id, ((e.enrolled_on + s * 2)::timestamp + time '09:00') at time zone 'Australia/Sydney',
            (case s when 1 then '1st' when 2 then '2nd' else '3rd' end) || ' follow-up', coalesce(asg, who), 'lead_cycle', s, nxt, coalesce(who, 'Nex'))
    on conflict (student_id, cycle, step) where kind = 'lead_cycle' do nothing;
  end loop;
  return 'started';
end $fn$;

-- an enrolment was added, or its Enrolled-on date changed (same trigger as before: t_enrolment_new_cycle)
create or replace function public.nex_enrolment_new_cycle()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $fn$
declare today date := (now() at time zone 'Australia/Sydney')::date;
begin
  if new.deleted_at is not null or new.student_id is null then return null; end if;
  if coalesce(current_setting('nex.fu_skip', true), '') = 'on' then return null; end if;   -- nex_return_lead starts the set itself
  if not coalesce(public.yatra_lock_ok(), false) then return null; end if;
  -- one change at a time per student, so two enrolments saved together cannot both start a set
  perform pg_advisory_xact_lock(hashtextextended('nex_fu:' || new.student_id::text, 0));
  -- 1. their only live enrolment takes over follow-ups that belong to no enrolment, whatever the date
  if not exists (select 1 from public.nex_enrolments where student_id = new.student_id and id <> new.id and deleted_at is null) then
    update public.nex_followups set enrolment_id = new.id where student_id = new.student_id and kind = 'lead_cycle' and enrolment_id is null;
    if found then perform public.nex_fu_recheck(new.id); perform public.nex_lead_fu_refresh(new.student_id); end if;
  end if;
  if new.enrolled_on is null then return null; end if;
  if tg_op = 'UPDATE' then
    if new.enrolled_on is not distinct from old.enrolled_on then return null; end if;
    -- a changed date never brings back an enrolment that has no follow-ups of its own: those start when it is added, by nex_return_lead, or by hand
    if not exists (select 1 from public.nex_followups where enrolment_id = new.id and kind = 'lead_cycle') then return null; end if;
  end if;
  -- 2. only a date within the last 7 days, and not after tomorrow, on an enrolment that is still to be chased
  if new.enrolled_on < today - 7 or new.enrolled_on > today + 1 then return null; end if;
  if public.nex_enrol_stopped(new.id) then return null; end if;
  -- 3. someone who was here before goes to the top of Leads. A set made earlier today is this same lead being added (New lead, a call), not a return.
  if tg_op = 'INSERT' and (exists (select 1 from public.nex_enrolments where student_id = new.student_id and id <> new.id)
      or exists (select 1 from public.nex_followups where student_id = new.student_id and kind = 'lead_cycle' and (created_at at time zone 'Australia/Sydney')::date < today)) then
    update public.nex_students set relead_at = now() where id = new.student_id;
  end if;
  -- 4. and 5. one set for courses enrolled the same day, then this enrolment's own set
  perform public.nex_fu_start(new.id, false);
  perform public.nex_lead_fu_refresh(new.student_id);
  return null;
end $fn$;
revoke all on function public.nex_enrolment_new_cycle(), public.nex_fu_recheck(uuid), public.nex_fu_start(uuid, boolean) from public, anon, authenticated;
grant execute on function public.nex_enrolment_new_cycle(), public.nex_fu_recheck(uuid), public.nex_fu_start(uuid, boolean) to service_role;

-- NEW: an existing lead is added again for a course they already have. A person can have only one live enrolment per course, so that one is restarted: back from on hold or not interested, enrolled
-- today, a fresh set, top of Leads. Its fee, placement status and class needed are not touched. The table's own guards (stage rules, view-only) still run and can refuse the save.
-- Answers {ok, reason}. ok: restarted | same_day (another course enrolled today has the set) | already (done today). Not ok, nothing changed: paid | class_booked | docs_completed | stage | removed.
create or replace function public.nex_return_lead(p_enrolment uuid)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp'
as $fn$
declare e public.nex_enrolments%rowtype; sid uuid; today date := (now() at time zone 'Australia/Sydney')::date; keep boolean; r text; how text;
begin
  if not coalesce(public.yatra_lock_ok(), false) then raise exception 'Yatra is closed.' using errcode = '42501'; end if;
  if not coalesce(public.nex_open(), false) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if not coalesce(public.nex_can_act(), false) then raise exception 'Yatra is view-only right now, so nothing was changed.' using errcode = '42501'; end if;
  select student_id into sid from public.nex_enrolments where id = p_enrolment for update;   -- the row first, then the person's lock: the same order as a direct edit, so the two cannot deadlock
  if sid is null then raise exception 'Enrolment not found'; end if;
  perform pg_advisory_xact_lock(hashtextextended('nex_fu:' || sid::text, 0));
  select * into e from public.nex_enrolments where id = p_enrolment for update;
  if not found or e.deleted_at is not null or exists (select 1 from public.nex_students where id = sid and deleted_at is not null) then return jsonb_build_object('ok', false, 'reason', 'removed'); end if;
  if e.stage = 'docs_completed' then return jsonb_build_object('ok', false, 'reason', 'docs_completed'); end if;
  if coalesce(e.stage, '') not in ('', 'checklist_sent', 'hold', 'not_interested') then return jsonb_build_object('ok', false, 'reason', 'stage'); end if;
  if public.nex_enrol_paid_stop(e.id) then return jsonb_build_object('ok', false, 'reason', 'paid'); end if;
  if public.nex_enrol_booked(e.id) then return jsonb_build_object('ok', false, 'reason', 'class_booked'); end if;
  -- a set already counted from today, with steps still open, is the fresh set
  keep := exists (select 1 from public.nex_followups f where f.enrolment_id = e.id and f.kind = 'lead_cycle' and f.step = 1 and (f.due_at at time zone 'Australia/Sydney')::date - 2 = today
                   and f.cycle = (select max(cycle) from public.nex_followups where enrolment_id = e.id and kind = 'lead_cycle')
                   and exists (select 1 from public.nex_followups o where o.enrolment_id = e.id and o.kind = 'lead_cycle' and o.cycle = f.cycle and o.done_at is null));
  if keep and e.enrolled_on = today and coalesce(e.stage, '') in ('', 'checklist_sent') then return jsonb_build_object('ok', true, 'reason', 'already'); end if;
  perform set_config('nex.fu_skip', 'on', true);
  update public.nex_enrolments set enrolled_on = today, stage = case when stage in ('hold', 'not_interested') then 'checklist_sent' else stage end where id = e.id;
  perform set_config('nex.fu_skip', '', true);
  if public.nex_enrol_stopped(e.id) then raise exception 'This enrolment could not be put back to be followed up. Open the student and check its stage.'; end if;
  update public.nex_students set relead_at = now() where id = sid;
  r := 'restarted';
  if not keep then
    update public.nex_followups set done_at = now(), done_by = 'Nex (new enrolment date)' where enrolment_id = e.id and kind = 'lead_cycle' and done_at is null;
    how := public.nex_fu_start(e.id, true);
    if how in ('same_day', 'same_day_none') then r := how; end if;
  end if;
  perform public.nex_lead_fu_refresh(sid);
  return jsonb_build_object('ok', true, 'reason', r);
end $fn$;
revoke all on function public.nex_return_lead(uuid) from public, anon;
grant execute on function public.nex_return_lead(uuid) to authenticated, service_role;

-- start a cycle by hand. nex_find_or_create_lead and nex_log_call call it with three arguments; without p_enrolment it still counts from first contact and stops at $200 in total.
-- Dropped first: a second version beside the old one would make the call ambiguous for the app.
drop function if exists public.nex_start_lead_cycle(uuid, date, text);
create or replace function public.nex_start_lead_cycle(p_student uuid, p_first date default null, p_assignee text default null, p_enrolment uuid default null)
returns integer language plpgsql set search_path to 'public', 'pg_temp'
as $fn$
declare d date; who text; n integer; paid numeric; cy smallint; enr uuid; eon date; own uuid;
begin
  if p_enrolment is not null then
    select enrolled_on into eon from nex_enrolments where id = p_enrolment and student_id = p_student and deleted_at is null;
    if not found then raise exception 'That enrolment is not on this person.'; end if;
  end if;
  select coalesce(p_first, eon, first_contact_on, (created_at at time zone 'Australia/Sydney')::date) into d from nex_students where id = p_student and deleted_at is null;
  if d is null then raise exception 'Person not found'; end if;
  perform pg_advisory_xact_lock(hashtextextended('nex_fu:' || p_student::text, 0));
  who := coalesce(nullif(p_assignee, ''), public.current_staff_name());
  if p_enrolment is not null then
    if not public.nex_enrol_lead_open(p_enrolment) then return 0; end if;
    enr := p_enrolment;
    select max(cycle) into cy from nex_followups where enrolment_id = p_enrolment and kind = 'lead_cycle';
    if cy is null then select coalesce(max(cycle), 0) + 1 into cy from nex_followups where student_id = p_student and kind = 'lead_cycle'; end if;
  else
    select coalesce(paid_total, 0) into paid from nex_student_paid where student_id = p_student;
    if coalesce(paid, 0) >= 200 then return 0; end if;
    update nex_students set first_contact_on = d where id = p_student and first_contact_on is distinct from d;
    -- the steps go on one enrolment, never beside it: the live one that owns their newest set, else their newest live one. No live enrolment: on the person.
    select max(cycle) into cy from nex_followups where student_id = p_student and kind = 'lead_cycle';
    select f.enrolment_id into own from nex_followups f where f.student_id = p_student and f.kind = 'lead_cycle' and f.cycle = cy and f.enrolment_id is not null limit 1;
    select id into enr from nex_enrolments where student_id = p_student and deleted_at is null
     order by (id is not distinct from own) desc, coalesce(enrolled_on, (created_at at time zone 'Australia/Sydney')::date) desc, created_at desc, id desc limit 1;
    if cy is null then cy := 1;
    elsif own is null and enr is not null then update nex_followups set enrolment_id = enr where student_id = p_student and kind = 'lead_cycle' and cycle = cy and enrolment_id is null;   -- a set on nobody
    elsif own is not null and enr is null then return 0;   -- their only sets belong to a removed enrolment
    elsif own is distinct from enr then select coalesce((select max(cycle) from nex_followups where enrolment_id = enr and kind = 'lead_cycle'), cy + 1) into cy; end if;   -- the newest set belongs to a removed enrolment
  end if;
  insert into nex_followups (student_id, enrolment_id, due_at, note, assigned_to, kind, step, cycle, created_by)
  select p_student, enr, ((d + s * 2)::timestamp + time '09:00') at time zone 'Australia/Sydney',
         (case s when 1 then '1st' when 2 then '2nd' else '3rd' end) || ' follow-up', who, 'lead_cycle', s, cy, who
  from generate_series(1, 3) s
  on conflict (student_id, cycle, step) where kind = 'lead_cycle' do nothing;
  get diagnostics n = row_count;
  return n;
end $fn$;
revoke all on function public.nex_start_lead_cycle(uuid, date, text, uuid) from public, anon;
grant execute on function public.nex_start_lead_cycle(uuid, date, text, uuid) to authenticated, service_role;

-- finish a follow-up; from the 3rd on, the next one is made in the same cycle, on the same enrolment
create or replace function public.nex_done_followup(p_id uuid, p_next date default null)
returns jsonb language plpgsql set search_path to 'public', 'pg_temp'
as $fn$
declare f nex_followups%rowtype; who text := public.current_staff_name(); today date := (now() at time zone 'Australia/Sydney')::date; made boolean := false;
begin
  select * into f from nex_followups where id = p_id for update;
  if not found then raise exception 'Follow-up not found'; end if;
  if f.done_at is not null then return jsonb_build_object('ok', true, 'already', true); end if;
  if f.kind = 'lead_cycle' and coalesce(f.step, 0) >= 3
     and (case when f.enrolment_id is not null then public.nex_enrol_lead_open(f.enrolment_id) else public.nex_lead_open(f.student_id) end) then
    if p_next is null then raise exception 'NEXT_DATE_NEEDED: pick the date of the next follow-up'; end if;
    if p_next < today then raise exception 'Pick a date from today on.'; end if;
    insert into nex_followups (student_id, enrolment_id, due_at, note, assigned_to, kind, step, cycle, created_by)
    values (f.student_id, f.enrolment_id, (p_next::timestamp + time '09:00') at time zone 'Australia/Sydney', public.nex_ordinal(f.step + 1) || ' follow-up', f.assigned_to, 'lead_cycle', f.step + 1, f.cycle, who)
    on conflict (student_id, cycle, step) where kind = 'lead_cycle' do nothing;
    made := true;
  end if;
  update nex_followups set done_at = now(), done_by = coalesce(who, done_by) where id = p_id;
  return jsonb_build_object('ok', true, 'next_created', made);
end $fn$;
revoke all on function public.nex_done_followup(uuid, date) from public, anon;
grant execute on function public.nex_done_followup(uuid, date) to authenticated, service_role;

-- documents completed: only that enrolment's follow-ups stop
create or replace function public.nex_close_cycle_on_docs()
returns trigger language plpgsql security definer set search_path to 'public'
as $fn$
begin
  if new.stage = 'docs_completed' and new.deleted_at is null and (tg_op = 'INSERT' or old.stage is distinct from new.stage) then
    update nex_followups set done_at = now(), done_by = 'Nex (docs completed)'
     where student_id = new.student_id and enrolment_id = new.id and kind = 'lead_cycle' and done_at is null;
  end if;
  return null;
end $fn$;

-- the paid total per student is unchanged; the follow-ups now stop per enrolment
create or replace function public.nex_recalc_paid(p_student uuid)
returns void language plpgsql security definer set search_path to 'public'
as $fn$
declare tot numeric;
begin
  if not public.yatra_lock_ok() then raise exception 'Yatra is closed.' using errcode = '42501'; end if;
  if p_student is null then return; end if;
  insert into public.nex_student_paid(student_id, paid_total, updated_at)
  select p_student, coalesce(sum(amount), 0), now() from public.nex_payments where student_id = p_student and verify_status = 'confirmed'
  on conflict (student_id) do update set paid_total = excluded.paid_total, updated_at = now();
  select paid_total into tot from public.nex_student_paid where student_id = p_student;
  -- enough paid on an enrolment stops that enrolment's follow-ups; follow-ups on no enrolment stop at $200 in total, as before; payment follow-ups stop at the placement minimum
  update public.nex_followups f set done_at = now(), done_by = 'Nex (now a student)'
   where f.student_id = p_student and f.kind = 'lead_cycle' and f.done_at is null
     and (case when public.nex_fu_is_payment(f.note) then public.nex_fu_pay_done(p_student) when f.enrolment_id is null then coalesce(tot, 0) >= 200 else public.nex_enrol_paid_stop(f.enrolment_id) end);
  perform public.nex_lead_fu_refresh(p_student);
end $fn$;
revoke all on function public.nex_recalc_paid(uuid), public.nex_close_cycle_on_docs() from public, anon, authenticated;
grant execute on function public.nex_recalc_paid(uuid), public.nex_close_cycle_on_docs() to service_role;

-- NEW: a booked or attended class stops the follow-ups of its enrolment, payment follow-ups excepted. It never makes the booking fail.
create or replace function public.nex_fu_on_booking()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $fn$
declare enr uuid;
begin
  if new.student_id is null or not coalesce(public.yatra_lock_ok(), false) then return null; end if;
  if new.status in ('booked', 'attended') then
    enr := coalesce(new.enrolment_id, public.nex_row_enrolment(new.student_id, (new.created_at at time zone 'Australia/Sydney')::date));
    update public.nex_followups set done_at = now(), done_by = 'Nex (class booked)'
     where enrolment_id = enr and student_id = new.student_id and kind = 'lead_cycle' and done_at is null and not public.nex_fu_is_payment(note);
  end if;
  perform public.nex_lead_fu_refresh(new.student_id);   -- any change of status can stop or free the enrolment
  return null;
end $fn$;
drop trigger if exists t_fu_class_booked on public.nex_class_bookings;
create trigger t_fu_class_booked after insert or update of status, enrolment_id, student_id on public.nex_class_bookings
  for each row execute function public.nex_fu_on_booking();

-- NEW: a removed enrolment. Its open set moves to a live enrolment of the same date that is still to be chased and has no open set, else it is closed.
create or replace function public.nex_fu_on_enrol_removed()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $fn$
declare tgt uuid;
begin
  if new.student_id is null or not coalesce(public.yatra_lock_ok(), false) then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('nex_fu:' || new.student_id::text, 0));
  if exists (select 1 from public.nex_followups where enrolment_id = new.id and kind = 'lead_cycle' and done_at is null) then
    select e.id into tgt from public.nex_enrolments e
     where e.student_id = new.student_id and e.id <> new.id and e.deleted_at is null and e.enrolled_on = new.enrolled_on and not public.nex_enrol_stopped(e.id)
       and not exists (select 1 from public.nex_followups f where f.enrolment_id = e.id and f.kind = 'lead_cycle' and f.done_at is null)
     order by public.nex_course_main(e.qualification_id) desc, e.created_at desc, e.id desc limit 1;
    if tgt is not null then
      update public.nex_followups set enrolment_id = tgt where enrolment_id = new.id and kind = 'lead_cycle'
        and cycle in (select cycle from public.nex_followups where enrolment_id = new.id and kind = 'lead_cycle' and done_at is null);
    else
      update public.nex_followups set done_at = now(), done_by = 'Nex (enrolment removed)' where enrolment_id = new.id and kind = 'lead_cycle' and done_at is null;
    end if;
  end if;
  perform public.nex_lead_fu_refresh(new.student_id);
  return null;
end $fn$;
drop trigger if exists t_fu_enrolment_removed on public.nex_enrolments;
create trigger t_fu_enrolment_removed after update of deleted_at on public.nex_enrolments
  for each row when (old.deleted_at is null and new.deleted_at is not null) execute function public.nex_fu_on_enrol_removed();
-- NEW: a changed stage or course. The course decides what payment stops the set, so it is checked again; both can put someone on, or take them off, the Leads list.
-- A stage closes no steps here (nex_close_cycle_on_docs still does, for documents completed).
create or replace function public.nex_fu_on_enrol_changed()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $fn$
begin
  if new.student_id is null or new.deleted_at is not null or not coalesce(public.yatra_lock_ok(), false) then return null; end if;
  if new.qualification_id is distinct from old.qualification_id then perform public.nex_fu_recheck(new.id); end if;
  perform public.nex_lead_fu_refresh(new.student_id);
  return null;
end $fn$;
drop trigger if exists t_fu_enrolment_changed on public.nex_enrolments;
create trigger t_fu_enrolment_changed after update of stage, qualification_id on public.nex_enrolments
  for each row when (old.stage is distinct from new.stage or old.qualification_id is distinct from new.qualification_id) execute function public.nex_fu_on_enrol_changed();
revoke all on function public.nex_fu_on_booking(), public.nex_fu_on_enrol_changed(), public.nex_fu_on_enrol_removed() from public, anon, authenticated;
grant execute on function public.nex_fu_on_booking(), public.nex_fu_on_enrol_changed(), public.nex_fu_on_enrol_removed() to service_role;

-- =====================================================================================================================================================
-- E. TIE THE OLD HISTORY TO ONE ENROLMENT PER STUDENT: the live one dated closest to the start of the newest cycle (ties: main course, then newest).
--    No live enrolment: left as it is. No step is added, closed or deleted: steps on an enrolment that is already stopped are closed by step F, after its preview.
--    A student who already has some history on an enrolment (this file run before): each blank set goes to its own owner, else to the live enrolment closest to that set's start.
-- =====================================================================================================================================================
with sets as (
  select student_id, cycle, max(cycle) over (partition by student_id) as newest, bool_or(bool_or(enrolment_id is not null)) over (partition by student_id) as linked, bool_or(enrolment_id is null) as blank
    from public.nex_followups where kind = 'lead_cycle' group by student_id, cycle
), start as (
  select s.student_id, s.cycle, coalesce(
           (select (f.due_at at time zone 'Australia/Sydney')::date - 2 from public.nex_followups f where f.student_id = s.student_id and f.kind = 'lead_cycle' and f.cycle = c.cy and f.step = 1),
           (select (min(f.created_at) at time zone 'Australia/Sydney')::date from public.nex_followups f where f.student_id = s.student_id and f.kind = 'lead_cycle' and f.cycle = c.cy)) as d
    from sets s cross join lateral (select case when s.linked then s.cycle else s.newest end as cy) c where s.blank
), pick as (
  select s.student_id, s.cycle, coalesce(
           (select f.enrolment_id from public.nex_followups f join public.nex_enrolments e on e.id = f.enrolment_id and e.deleted_at is null and e.student_id = s.student_id
             where f.student_id = s.student_id and f.kind = 'lead_cycle' and f.cycle = s.cycle order by f.step limit 1),
           (select e.id from public.nex_enrolments e where e.student_id = s.student_id and e.deleted_at is null
             order by abs(coalesce(e.enrolled_on, (e.created_at at time zone 'Australia/Sydney')::date) - s.d) nulls last, public.nex_course_main(e.qualification_id) desc, e.created_at desc, e.id desc limit 1)) as enr
    from start s
)
update public.nex_followups f set enrolment_id = p.enr from pick p
 where f.student_id = p.student_id and f.cycle = p.cycle and p.enr is not null and f.kind = 'lead_cycle' and f.enrolment_id is null;

do $$ declare s uuid; begin
  for s in select distinct student_id from public.nex_followups where kind = 'lead_cycle' and student_id is not null loop perform public.nex_lead_fu_refresh(s); end loop;
end $$;
notify pgrst, 'reload schema';
commit;

-- =====================================================================================================================================================
-- VERIFY (read only)
--   1. same number of steps as the backup (right after running): select (select count(*) from nex_followups where kind = 'lead_cycle') as now, (select count(*) from zz_fpe_followups_bak where kind = 'lead_cycle') as before;
--   2. no student has history on two enrolments (right after running; 0 rows): select student_id from nex_followups where kind = 'lead_cycle' and enrolment_id is not null group by 1 having count(distinct enrolment_id) > 1;
--   3. no step without an enrolment where a live one exists (0): select count(*) from nex_followups f where kind = 'lead_cycle' and enrolment_id is null and exists (select 1 from nex_enrolments e where e.student_id = f.student_id and e.deleted_at is null);
--   4. no enrolment has two open sets (0 rows): select enrolment_id from nex_followups where kind = 'lead_cycle' and done_at is null and enrolment_id is not null group by 1 having count(distinct cycle) > 1;
--   5. people on Leads again although they paid $200 or more: select student_id from nex_student_paid where relead and paid_total >= 200;
--   6. who may call what, and how it runs: select p.oid::regprocedure, p.prosecdef, p.proconfig, p.proacl from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('nex_enrolment_new_cycle',
--      'nex_start_lead_cycle','nex_done_followup','nex_close_cycle_on_docs','nex_recalc_paid','nex_lead_fu_refresh','nex_course_main','nex_row_enrolment','nex_enrol_paid_stop','nex_enrol_stopped','nex_enrol_lead_open',
--      'nex_enrol_booked','nex_fu_is_payment','nex_fu_pay_done','nex_fu_recheck','nex_fu_start','nex_return_lead','nex_fu_on_booking','nex_fu_on_enrol_changed','nex_fu_on_enrol_removed');
--      authenticated: only nex_start_lead_cycle, nex_done_followup, nex_enrol_lead_open, nex_return_lead. anon and public: none.
-- =====================================================================================================================================================
