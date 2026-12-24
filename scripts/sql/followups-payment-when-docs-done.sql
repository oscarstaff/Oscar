-- APPLIED to the live project 25 Dec 2026, after followups-docs-after-payment.sql. Safe to run again. Changes no rows by itself.
-- Sanny's rule, 25 Dec 2026: documents completed and not paid = still a lead, and the follow-ups are about the payment.
--   Moving an enrolment to Docs completed (or adding it there) while it is not paid (nex_enrol_pay_due: under $200 for Cert III, Cert IV and AIN, nothing for the rest) turns its open follow-ups into payment follow-ups
--   (note "Nth follow-up: Payment"). None open: one is made, due in 2 days. From the 3rd on, Done asks for the next date until they pay. They close at the placement minimum in total, as payment follow-ups always have
--   (someone back for another course: once that course is paid). Paid already: Docs completed closes them, as before.
-- Enrolments that were at Docs completed before this are not touched.
-- ROLLBACK: run the functions of followups-docs-after-payment.sql again, and nex_done_followup of followup-per-enrolment.sql, then drop function public.nex_fu_to_payment(uuid, boolean); drop function public.nex_enrol_pay_due(uuid);
begin;
set local lock_timeout = '5s';

create or replace function public.nex_enrol_pay_due(p_enrolment uuid) returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
  select exists (select 1 from public.nex_enrolments e where e.id = p_enrolment and e.deleted_at is null and e.stage = 'docs_completed') and not public.nex_enrol_paid_stop(p_enrolment);
$function$;
/* the open steps become payment follow-ups, keeping what staff typed. p_make: with none open, make one, due in 2 days */
create or replace function public.nex_fu_to_payment(p_enrolment uuid, p_make boolean) returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare sid uuid; cy smallint; st int; asg text; who text := public.current_staff_name();
begin
  select student_id into sid from public.nex_enrolments where id = p_enrolment;
  if sid is null then return; end if;
  update public.nex_followups set note = public.nex_ordinal(step) || ' follow-up: Payment' || coalesce(' - ' || nullif(btrim(regexp_replace(coalesce(note, ''), '^\s*\d+(st|nd|rd|th) follow-up\s*:?\s*', '', 'i')), ''), '')
   where enrolment_id = p_enrolment and kind = 'lead_cycle' and done_at is null and step is not null and not public.nex_fu_is_payment(note);
  if not p_make or exists (select 1 from public.nex_followups where enrolment_id = p_enrolment and kind = 'lead_cycle' and done_at is null) then return; end if;
  perform pg_advisory_xact_lock(hashtextextended('nex_fu:' || sid::text, 0));
  select max(cycle) into cy from public.nex_followups where enrolment_id = p_enrolment and kind = 'lead_cycle';
  if cy is null then select coalesce(max(cycle), 0) + 1 into cy from public.nex_followups where student_id = sid and kind = 'lead_cycle'; end if;
  select coalesce(max(step), 0) + 1 into st from public.nex_followups where student_id = sid and kind = 'lead_cycle' and cycle = cy;
  select assigned_to into asg from public.nex_followups where student_id = sid and kind = 'lead_cycle' and cycle = cy and assigned_to is not null order by step desc limit 1;
  insert into public.nex_followups (student_id, enrolment_id, due_at, note, assigned_to, kind, step, cycle, created_by)
  values (sid, p_enrolment, (((now() at time zone 'Australia/Sydney')::date + 2)::timestamp + time '09:00') at time zone 'Australia/Sydney', public.nex_ordinal(st) || ' follow-up: Payment', coalesce(asg, who), 'lead_cycle', st, cy, coalesce(who, 'Nex'))
  on conflict (student_id, cycle, step) where kind = 'lead_cycle' do nothing;
end $function$;
revoke all on function public.nex_enrol_pay_due(uuid), public.nex_fu_to_payment(uuid, boolean) from public, anon, authenticated;

create or replace function public.nex_enrol_lead_open(p_enrolment uuid) returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
  select coalesce((select public.nex_open()), false) and (not public.nex_enrol_stopped(p_enrolment) or public.nex_enrol_docs_due(p_enrolment) or public.nex_enrol_pay_due(p_enrolment));
$function$;

create or replace function public.nex_lead_fu_refresh(p_student uuid) returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare tot int; opn int; cur smallint; back boolean;
begin
  if not public.yatra_lock_ok() then raise exception 'Yatra is closed.' using errcode = '42501'; end if;
  if p_student is null then return; end if;
  -- back for another course: an open step on an enrolment that is still to be chased, or a new course with the documents in and nothing paid
  back := exists (select 1 from public.nex_enrolments e
                   where e.student_id = p_student and e.deleted_at is null
                     and exists (select 1 from public.nex_followups f where f.enrolment_id = e.id and f.kind = 'lead_cycle' and f.done_at is null)
                     and not public.nex_enrol_stopped(e.id))
       or exists (select 1 from public.nex_enrolments e where e.student_id = p_student and e.deleted_at is null and e.stage = 'docs_completed' and public.nex_enrol_chase_pay(e.id));
  update public.nex_student_paid set relead = back where student_id = p_student and relead is distinct from back;
  select cycle into cur from public.nex_followups where student_id = p_student and kind = 'lead_cycle' and done_at is null
   order by (case when enrolment_id is null then false else public.nex_enrol_stopped(enrolment_id) and not public.nex_enrol_docs_due(enrolment_id) and not public.nex_enrol_pay_due(enrolment_id) end), cycle desc, step limit 1;
  if cur is null then select max(cycle) into cur from public.nex_followups where student_id = p_student and kind = 'lead_cycle'; end if;
  select count(*), count(*) filter (where done_at is null) into tot, opn from public.nex_followups where student_id = p_student and kind = 'lead_cycle' and cycle = cur;
  if tot = 0 then delete from public.nex_lead_followup where student_id = p_student; return; end if;
  insert into public.nex_lead_followup (student_id, step, due_at, due_day, assigned_to, open_count, total_count, updated_at)
  select p_student, f.step, f.due_at, (f.due_at at time zone 'Australia/Sydney')::date, f.assigned_to, opn, tot, now()
  from (select 1) x
  left join lateral (select step, due_at, assigned_to from public.nex_followups where student_id = p_student and kind = 'lead_cycle' and cycle = cur and done_at is null order by step limit 1) f on true
  on conflict (student_id) do update set step = excluded.step, due_at = excluded.due_at, due_day = excluded.due_day, assigned_to = excluded.assigned_to, open_count = excluded.open_count, total_count = excluded.total_count, updated_at = now();
end $function$;

create or replace function public.nex_fu_recheck(p_enrolment uuid) returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare why text;
begin
  if not exists (select 1 from public.nex_followups where enrolment_id = p_enrolment and kind = 'lead_cycle' and done_at is null) then return; end if;
  if public.nex_enrol_docs_due(p_enrolment) or public.nex_enrol_pay_due(p_enrolment) then return; end if;
  why := case when public.nex_enrol_paid_stop(p_enrolment) then 'Nex (now a student)' when public.nex_enrol_booked(p_enrolment) then 'Nex (class booked)'
              when exists (select 1 from public.nex_enrolments where id = p_enrolment and stage = 'docs_completed') then 'Nex (docs completed)' end;
  if why is null then return; end if;
  update public.nex_followups set done_at = now(), done_by = why where enrolment_id = p_enrolment and kind = 'lead_cycle' and done_at is null and not public.nex_fu_is_payment(note);
end $function$;

create or replace function public.nex_enrolment_new_cycle() returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare today date := (now() at time zone 'Australia/Sydney')::date; pay_only boolean;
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
  -- 2. only a date within the last 7 days, and not after tomorrow, on an enrolment that is still to be chased: not stopped, or documents in and not paid
  if new.enrolled_on < today - 7 or new.enrolled_on > today + 1 then return null; end if;
  pay_only := public.nex_enrol_pay_due(new.id);
  if public.nex_enrol_stopped(new.id) and not coalesce(pay_only, false) then return null; end if;
  -- 3. someone who was here before goes to the top of Leads. A set made earlier today is this same lead being added (New lead, a call), not a return.
  if tg_op = 'INSERT' and (exists (select 1 from public.nex_enrolments where student_id = new.student_id and id <> new.id)
      or exists (select 1 from public.nex_followups where student_id = new.student_id and kind = 'lead_cycle' and (created_at at time zone 'Australia/Sydney')::date < today)) then
    update public.nex_students set relead_at = now() where id = new.student_id;
  end if;
  -- 4. and 5. one set for courses enrolled the same day, then this enrolment's own set
  perform public.nex_fu_start(new.id, false);
  if pay_only then perform public.nex_fu_to_payment(new.id, false); end if;
  perform public.nex_lead_fu_refresh(new.student_id);
  return null;
end $function$;

create or replace function public.nex_close_cycle_on_docs() returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
begin
  if new.deleted_at is not null or (tg_op = 'UPDATE' and old.stage is not distinct from new.stage) then return null; end if;
  if new.stage = 'docs_completed' then
    if public.nex_enrol_pay_due(new.id) then   -- not paid: from here it is the payment that is followed up. A new enrolment gets its set from nex_enrolment_new_cycle, which runs after this.
      if tg_op = 'UPDATE' then perform public.nex_fu_to_payment(new.id, true); end if;
      return null;
    end if;
    update public.nex_followups set done_at = now(), done_by = 'Nex (docs completed)'
     where student_id = new.student_id and enrolment_id = new.id and kind = 'lead_cycle' and done_at is null;
  elsif new.stage in ('processed', 'placement', 'certificate_issued', 'blended') and (public.nex_enrol_paid_stop(new.id) or public.nex_enrol_booked(new.id)) then   -- past the documents without stopping at Docs completed
    update public.nex_followups set done_at = now(), done_by = 'Nex (docs completed)'
     where student_id = new.student_id and enrolment_id = new.id and kind = 'lead_cycle' and done_at is null and not public.nex_fu_is_payment(note);
  end if;
  return null;
end $function$;

create or replace function public.nex_recalc_paid(p_student uuid) returns void language plpgsql security definer set search_path to 'public' as $function$
declare tot numeric;
begin
  if not public.yatra_lock_ok() then raise exception 'Yatra is closed.' using errcode = '42501'; end if;
  if p_student is null then return; end if;
  insert into public.nex_student_paid(student_id, paid_total, updated_at)
  select p_student, coalesce(sum(amount), 0), now() from public.nex_payments where student_id = p_student and verify_status = 'confirmed'
  on conflict (student_id) do update set paid_total = excluded.paid_total, updated_at = now();
  select paid_total into tot from public.nex_student_paid where student_id = p_student;
  -- enough paid on an enrolment stops that enrolment's follow-ups, unless its documents are still missing; follow-ups on no enrolment stop at $200 in total, as before; payment follow-ups stop at the placement minimum, but not while a new course of someone who came back is unpaid
  update public.nex_followups f set done_at = now(), done_by = 'Nex (now a student)'
   where f.student_id = p_student and f.kind = 'lead_cycle' and f.done_at is null
     and (case when public.nex_fu_is_payment(f.note) then public.nex_fu_pay_done(p_student) and not coalesce(public.nex_enrol_chase_pay(f.enrolment_id), false) when f.enrolment_id is null then coalesce(tot, 0) >= 200
               else public.nex_enrol_paid_stop(f.enrolment_id) and not public.nex_enrol_docs_due(f.enrolment_id) end);
  perform public.nex_lead_fu_refresh(p_student);
end $function$;

create or replace function public.nex_done_followup(p_id uuid, p_next date default null)
returns jsonb language plpgsql set search_path to 'public', 'pg_temp'
as $function$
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
    values (f.student_id, f.enrolment_id, (p_next::timestamp + time '09:00') at time zone 'Australia/Sydney', public.nex_ordinal(f.step + 1) || ' follow-up' || case when position('follow-up: Payment' in coalesce(f.note, '')) > 0 then ': Payment' else '' end, f.assigned_to, 'lead_cycle', f.step + 1, f.cycle, who)
    on conflict (student_id, cycle, step) where kind = 'lead_cycle' do nothing;
    made := true;
  end if;
  update nex_followups set done_at = now(), done_by = coalesce(who, done_by) where id = p_id;
  return jsonb_build_object('ok', true, 'next_created', made);
end $function$;
commit;
