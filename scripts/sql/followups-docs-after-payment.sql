-- APPLIED to the live project 25 Dec 2026 (after followup-per-enrolment.sql). Safe to run again. Changes no rows by itself: the one row it is meant to fix is at the end, commented out.
-- Sanny's rules, 25 Dec 2026:
--   1. DOCUMENTS STILL MISSING: a payment or a class booking no longer closes the follow-ups of an enrolment whose documents are not in. Not in = its course has a document list and its status is empty,
--      Checklist sent or Incomplete docs (nex_enrol_docs_due). They close at Docs completed, or when a paid (or booked) enrolment goes past it. Staff can also start or add follow-ups on it after payment.
--      The person still leaves Leads at $200 as before: they are on Students > Follow-ups.
--   2. BACK FOR ANOTHER COURSE, DOCUMENTS COMPLETE, NOT PAID (nex_enrol_chase_pay): on Leads as Returning until they pay, with follow-ups. Only for courses added since relead_at was set, so nobody from the old lists appears.
-- Courses with no document list (first aid, no course yet) work as before.
-- ROLLBACK: run the functions below again from scripts/sql/followup-per-enrolment.sql (nex_enrol_lead_open, nex_lead_fu_refresh, nex_fu_recheck, nex_enrolment_new_cycle, nex_close_cycle_on_docs, nex_recalc_paid, nex_fu_on_booking), then
--   drop function public.nex_enrol_docs_due(uuid); drop function public.nex_enrol_chase_pay(uuid);
begin;
set local lock_timeout = '5s';

create or replace function public.nex_enrol_docs_due(p_enrolment uuid) returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
  select exists (select 1 from public.nex_enrolments e join public.nex_qualifications q on q.id = e.qualification_id
                  where e.id = p_enrolment and e.deleted_at is null and q.doc_group is not null and coalesce(e.stage, '') in ('', 'checklist_sent', 'incomplete_docs'));
$function$;
create or replace function public.nex_enrol_chase_pay(p_enrolment uuid) returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
  select exists (select 1 from public.nex_enrolments e join public.nex_students s on s.id = e.student_id
                  where e.id = p_enrolment and e.deleted_at is null and e.stage = 'docs_completed'
                    and (e.created_at >= s.relead_at or e.enrolled_on >= (s.relead_at at time zone 'Australia/Sydney')::date)
                    and exists (select 1 from public.nex_enrolments o where o.student_id = e.student_id and o.id <> e.id))
     and not public.nex_enrol_paid_stop(p_enrolment);
$function$;
revoke all on function public.nex_enrol_docs_due(uuid), public.nex_enrol_chase_pay(uuid) from public, anon, authenticated;

create or replace function public.nex_enrol_lead_open(p_enrolment uuid) returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
  select coalesce((select public.nex_open()), false) and (not public.nex_enrol_stopped(p_enrolment) or public.nex_enrol_docs_due(p_enrolment) or public.nex_enrol_chase_pay(p_enrolment));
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
   order by (case when enrolment_id is null then false else public.nex_enrol_stopped(enrolment_id) and not public.nex_enrol_docs_due(enrolment_id) and not public.nex_enrol_chase_pay(enrolment_id) end), cycle desc, step limit 1;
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
  if public.nex_enrol_docs_due(p_enrolment) or public.nex_enrol_chase_pay(p_enrolment) then return; end if;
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
  -- 2. only a date within the last 7 days, and not after tomorrow, on an enrolment that is still to be chased: not stopped, or a new course of someone who was here before, documents in and not paid
  if new.enrolled_on < today - 7 or new.enrolled_on > today + 1 then return null; end if;
  pay_only := new.stage = 'docs_completed' and not public.nex_enrol_paid_stop(new.id)
    and (tg_op = 'UPDATE' and public.nex_enrol_chase_pay(new.id) or tg_op = 'INSERT' and exists (select 1 from public.nex_enrolments where student_id = new.student_id and id <> new.id));
  if public.nex_enrol_stopped(new.id) and not coalesce(pay_only, false) then return null; end if;
  -- 3. someone who was here before goes to the top of Leads. A set made earlier today is this same lead being added (New lead, a call), not a return.
  if tg_op = 'INSERT' and (exists (select 1 from public.nex_enrolments where student_id = new.student_id and id <> new.id)
      or exists (select 1 from public.nex_followups where student_id = new.student_id and kind = 'lead_cycle' and (created_at at time zone 'Australia/Sydney')::date < today)) then
    update public.nex_students set relead_at = now() where id = new.student_id;
  end if;
  -- 4. and 5. one set for courses enrolled the same day, then this enrolment's own set
  perform public.nex_fu_start(new.id, false);
  perform public.nex_lead_fu_refresh(new.student_id);
  return null;
end $function$;

create or replace function public.nex_close_cycle_on_docs() returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
begin
  if new.deleted_at is not null or (tg_op = 'UPDATE' and old.stage is not distinct from new.stage) then return null; end if;
  if new.stage = 'docs_completed' then
    if public.nex_enrol_chase_pay(new.id) then return null; end if;   -- back for another course and not paid: now it is the payment that is followed up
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
  -- enough paid on an enrolment stops that enrolment's follow-ups, unless its documents are still missing; follow-ups on no enrolment stop at $200 in total, as before; payment follow-ups stop at the placement minimum
  update public.nex_followups f set done_at = now(), done_by = 'Nex (now a student)'
   where f.student_id = p_student and f.kind = 'lead_cycle' and f.done_at is null
     and (case when public.nex_fu_is_payment(f.note) then public.nex_fu_pay_done(p_student) when f.enrolment_id is null then coalesce(tot, 0) >= 200
               else public.nex_enrol_paid_stop(f.enrolment_id) and not public.nex_enrol_docs_due(f.enrolment_id) end);
  perform public.nex_lead_fu_refresh(p_student);
end $function$;

create or replace function public.nex_fu_on_booking() returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare enr uuid;
begin
  if new.student_id is null or not coalesce(public.yatra_lock_ok(), false) then return null; end if;
  if new.status in ('booked', 'attended') then
    enr := coalesce(new.enrolment_id, public.nex_row_enrolment(new.student_id, (new.created_at at time zone 'Australia/Sydney')::date));
    if not public.nex_enrol_docs_due(enr) and not public.nex_enrol_chase_pay(enr) then
      update public.nex_followups set done_at = now(), done_by = 'Nex (class booked)'
       where enrolment_id = enr and student_id = new.student_id and kind = 'lead_cycle' and done_at is null and not public.nex_fu_is_payment(note);
    end if;
  end if;
  perform public.nex_lead_fu_refresh(new.student_id);   -- any change of status can stop or free the enrolment
  return null;
end $function$;
commit;

-- ONE ENROLMENT added at Docs completed before this rule (students coming back, last 7 days, nothing paid): put it where it would be now. Run once, after a practice run.
-- with e as (select n.id, n.student_id, n.created_at from public.nex_enrolments n where n.deleted_at is null and n.stage = 'docs_completed' and n.created_at > now() - interval '7 days' and n.created_by not ilike 'import%'
--   and exists (select 1 from public.nex_enrolments o where o.student_id = n.student_id and o.id <> n.id) and not public.nex_enrol_paid_stop(n.id) and not exists (select 1 from public.nex_followups f where f.enrolment_id = n.id)),
--  u as (update public.nex_students s set relead_at = e.created_at from e where s.id = e.student_id returning s.id) select count(*) from u;
-- then, for each: select public.nex_fu_start('<enrolment>', false); select public.nex_lead_fu_refresh('<student>');
