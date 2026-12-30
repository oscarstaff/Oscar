-- NOT APPLIED YET. Safe to run again. One transaction. Run it BEFORE the page that uses it (the page works without it: the new parts stay hidden).
-- WHAT IT DOES (Sanny, 30 Dec 2026)
--   1. nex_payments.pay_for = 'class' marks money for a renewal, a signature or a class, and booking_id says which visit. Everything else (null) is as before: course money.
--   2. That money never counts as paid on a course, towards the $200 that makes someone a Student, or towards the placement minimum.
--   3. nex_students.class_visitor: someone who only comes for a class, a renewal or a signature. Not a lead, no follow-ups. Adding an enrolment makes them a lead by itself.
-- NOTHING OLD IS CHANGED: no payment is marked and nobody is made a visitor by this file.
-- SECURITY: class_visitor and visitor_until can only change through the functions here. booking_id has no foreign key on purpose: removing a booking would then update the payment as the person removing it, and the payment guard would refuse.
-- ROLLBACK: put back the older bodies of the functions (git history of the files that made them), drop the triggers zz_pay_what_for, b_visitor_guard and a_visitor_to_lead, then the three functions. The columns can stay.
begin;
set local lock_timeout = '5s';

-- ---------- 1. what a payment is for ----------
alter table public.nex_payments add column if not exists pay_for text;
alter table public.nex_payments add column if not exists booking_id uuid;
alter table public.nex_students add column if not exists class_visitor boolean not null default false;
alter table public.nex_students add column if not exists visitor_until timestamptz;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'nex_payments_pay_for_chk') then
    alter table public.nex_payments add constraint nex_payments_pay_for_chk check (pay_for is null or (pay_for = 'class' and enrolment_id is null));
  end if;
end $$;
comment on column public.nex_payments.pay_for is 'class = for a renewal, signature or class visit, never course money. Null = course money, as always.';
comment on column public.nex_payments.booking_id is 'The class booking a class payment is for. No foreign key (see scripts/sql/class-visitor.sql).';
comment on column public.nex_students.class_visitor is 'Only comes for a class, a renewal or a signature: not a lead, no follow-ups.';
comment on column public.nex_students.visitor_until is 'When a class visitor became a lead. Class bookings made before this do not stop the follow-ups.';

create or replace function public.nex_pay_what_for() returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare moved boolean := tg_op = 'INSERT' or new.student_id is distinct from old.student_id;
begin
  if new.student_id is null then new.pay_for := null; new.booking_id := null; return new; end if;
  if new.booking_id is not null and (moved or new.booking_id is distinct from old.booking_id)
     and not exists (select 1 from public.nex_class_bookings b where b.id = new.booking_id and b.student_id = new.student_id) then
    if tg_op = 'INSERT' or new.booking_id is distinct from old.booking_id then raise exception 'That class booking does not belong to this payment''s student.' using errcode = '22023'; end if;
    new.booking_id := null;
  end if;
  if new.enrolment_id is not null then
    -- given to a course (Move payment, a transfer, Edit): from then on it is course money. booking_id stays, so undoing the move brings it back.
    if new.pay_for = 'class' and tg_op = 'INSERT' then raise exception 'A payment for a class or renewal cannot also be on a course.' using errcode = '22023'; end if;
    new.pay_for := null; return new;
  end if;
  if tg_op = 'UPDATE' and old.enrolment_id is not null and new.booking_id is not null then new.pay_for := 'class'; end if;
  if tg_op = 'INSERT' and new.booking_id is not null then new.pay_for := 'class'; end if;
  if moved and new.pay_for is null and exists (select 1 from public.nex_students s where s.id = new.student_id and s.class_visitor) then new.pay_for := 'class'; end if;   -- a class visitor has no course to pay for
  return new;
end $$;
drop trigger if exists zz_pay_what_for on public.nex_payments;
create trigger zz_pay_what_for before insert or update of pay_for, booking_id, enrolment_id, student_id on public.nex_payments for each row execute function public.nex_pay_what_for();

-- a booking and the ones it was moved from: money paid for the old day counts for the new one
create or replace function public.nex_booking_line(p_booking uuid) returns uuid[] language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  with recursive l as (select b.id, b.rescheduled_from, 1 n from public.nex_class_bookings b where b.id = p_booking
                       union all select b.id, b.rescheduled_from, l.n + 1 from l join public.nex_class_bookings b on b.id = l.rescheduled_from where l.n < 10)
  select array_agg(id) from l;
$$;
revoke all on function public.nex_booking_line(uuid), public.nex_pay_what_for() from public, anon, authenticated;

-- ---------- 2. renewal and class money is never course money ----------
CREATE OR REPLACE FUNCTION public.nex_recalc_paid(p_student uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare tot numeric;
begin
  if not public.yatra_lock_ok() then raise exception 'Yatra is closed.' using errcode = '42501'; end if;
  if p_student is null then return; end if;
  insert into public.nex_student_paid(student_id, paid_total, updated_at)
  select p_student, coalesce(sum(amount), 0), now() from public.nex_payments where student_id = p_student and verify_status = 'confirmed' and pay_for is distinct from 'class'
  on conflict (student_id) do update set paid_total = excluded.paid_total, updated_at = now();
  select paid_total into tot from public.nex_student_paid where student_id = p_student;
  -- enough paid on an enrolment stops that enrolment's follow-ups, unless its documents are still missing; follow-ups on no enrolment stop at $200 in total, as before; payment follow-ups stop at the placement minimum, but not while a new course of someone who came back is unpaid
  update public.nex_followups f set done_at = now(), done_by = 'Nex (now a student)'
   where f.student_id = p_student and f.kind = 'lead_cycle' and f.done_at is null
     and (case when public.nex_fu_is_payment(f.note) then public.nex_fu_pay_done(p_student) and not coalesce(public.nex_enrol_chase_pay(f.enrolment_id), false) when f.enrolment_id is null then coalesce(tot, 0) >= 200
               else public.nex_enrol_paid_stop(f.enrolment_id) and not public.nex_enrol_docs_due(f.enrolment_id) end);
  perform public.nex_lead_fu_refresh(p_student);
end $function$;
CREATE OR REPLACE FUNCTION public.nex_enrol_paid_stop(p_enrolment uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce((
    select case when e.qualification_id is null or public.nex_course_main(e.qualification_id) then t.paid >= 200 else t.paid > 0 end
      from public.nex_enrolments e
      cross join lateral (
        select coalesce(sum(p.amount), 0) as paid from public.nex_payments p
         where p.student_id = e.student_id and p.verify_status = 'confirmed' and p.pay_for is distinct from 'class'
           and (p.enrolment_id = e.id
                or (p.enrolment_id is null and public.nex_row_enrolment(p.student_id, coalesce(p.paid_on, (p.created_at at time zone 'Australia/Sydney')::date)) = e.id))) t
     where e.id = p_enrolment), false);
$function$;
CREATE OR REPLACE FUNCTION public.nex_fu_pay_done(p_student uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce((select sum(p.amount) from public.nex_payments p where p.student_id = p_student and p.verify_status = 'confirmed' and p.pay_for is distinct from 'class'), 0)
       - coalesce((select sum(r.amount) from public.nex_refunds r join public.nex_enrolments e on e.id = r.enrolment_id where e.student_id = p_student and e.deleted_at is null), 0)
      >= coalesce(public.nex_placement_min_paid(), 500);
$function$;
CREATE OR REPLACE FUNCTION public.nex_enrol_fu_done(p_enrolment uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce((
    select e.stage in ('docs_completed', 'processed', 'placement', 'certificate_issued') and e.fee > 0
       and exists (select 1 from public.nex_class_bookings b where b.student_id = e.student_id and b.status = 'attended')
       and coalesce((select sum(p.amount) from public.nex_payments p where p.student_id = e.student_id and p.verify_status = 'confirmed' and p.voided_at is null and p.pay_for is distinct from 'class'
                      and (p.enrolment_id = e.id or (p.enrolment_id is null and public.nex_row_enrolment(p.student_id, coalesce(p.paid_on, (p.created_at at time zone 'Australia/Sydney')::date)) = e.id))), 0)
         - coalesce((select sum(r.amount) from public.nex_refunds r where r.enrolment_id = e.id), 0) >= e.fee
      from public.nex_enrolments e where e.id = p_enrolment and e.deleted_at is null), false);
$function$;
CREATE OR REPLACE FUNCTION public.nex_request_payment_transfer(p_payment uuid, p_to_enrolment uuid, p_reason text, p_force_duplicate boolean DEFAULT false, p_ack_closed boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare pay public.nex_payments; tgt public.nex_enrolments; nm text; rsn text := btrim(coalesce(p_reason, '')); closed boolean; dup boolean; pv jsonb; fb numeric; tb numeric; cnt numeric;
        rid uuid := gen_random_uuid(); evid uuid := gen_random_uuid();
        closing constant text[] := array['certificate_issued', 'not_interested', 'blended', 'issue'];
begin
  if not public.yatra_lock_ok() then raise exception 'Yatra is closed.' using errcode = '42501'; end if;
  if auth.uid() is null or coalesce(public.nex_view_only(), false) then raise exception 'This account cannot change payments.' using errcode = '42501'; end if;
  if not (coalesce(public.nex_team_ok(array['Processing', 'Accounts']), false) or coalesce(public.nex_admin_ok(), false)) then
    raise exception 'Only the Processing and Accounts teams can ask to move a payment to another student.' using errcode = '42501';
  end if;
  if char_length(rsn) not between 5 and 500 then raise exception 'Say why, in 5 to 500 characters.' using errcode = '22023'; end if;
  nm := coalesce(nullif(btrim(public.current_staff_name()), ''), 'Staff');
  select * into pay from public.nex_payments where id = p_payment for update;
  if not found then raise exception 'That payment no longer exists.' using errcode = 'P0002'; end if;
  if pay.voided_at is not null then raise exception 'This payment is voided. Restore it first.' using errcode = 'P0001'; end if;
  if pay.verify_status = 'rejected' then raise exception 'This payment is marked Not received, so it does not count. It cannot be moved.' using errcode = 'P0001'; end if;
  if pay.student_id is null then raise exception 'This payment is not linked to a student yet. Use Link to student.' using errcode = 'P0001'; end if;
  select * into tgt from public.nex_enrolments where id = p_to_enrolment for update;
  if not found or tgt.deleted_at is not null then raise exception 'That enrolment is no longer there.' using errcode = 'P0002'; end if;
  if not exists (select 1 from public.nex_students s where s.id = tgt.student_id and s.deleted_at is null) then raise exception 'That student is no longer there.' using errcode = 'P0002'; end if;
  if tgt.student_id = pay.student_id then raise exception 'That is the same student. Use Move payment to move it to another enrolment of this student.' using errcode = 'P0001'; end if;
  if exists (select 1 from public.nex_payment_transfer_requests r where r.payment_id = pay.id and r.status = 'pending') then
    raise exception 'A transfer to another student is already waiting for an admin to check for this payment.' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext(auth.uid()::text));
  if (select count(*) from public.nex_payment_transfer_requests r where r.requested_uid = auth.uid() and r.status = 'pending') >= 5 and coalesce(current_setting('nex.move_list', true), '') <> txid_current()::text then
    raise exception 'You already have 5 transfers waiting for a check. Wait for them to be decided, or cancel one.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.staff_settings s join public.staff_credentials c on c.staff_name = s.name
                  where (coalesce(s.is_hub_admin, false) or coalesce(s.is_yatra_admin, false)) and c.auth_uid is not null and c.auth_uid <> auth.uid()) then
    raise exception 'There is no other admin to check this, so it cannot be sent. Ask an admin for help.' using errcode = 'P0001';
  end if;
  closed := nullif(to_jsonb(tgt) ->> 'closed_at', '') is not null or tgt.stage = any (closing);
  if closed and not coalesce(p_ack_closed, false) then raise exception 'That enrolment is closed. Tick the box to say you know, then send it again.' using errcode = 'P0001'; end if;
  dup := exists (select 1 from public.nex_payments x
                  where x.student_id = tgt.student_id and x.id <> pay.id and x.voided_at is null and x.verify_status is distinct from 'rejected'
                    and x.paid_on is not distinct from pay.paid_on and x.amount is not distinct from pay.amount
                    and (nullif(btrim(pay.reference), '') is null or nullif(btrim(x.reference), '') is null or lower(btrim(x.reference)) = lower(btrim(pay.reference))));
  if dup then
    if not coalesce(p_force_duplicate, false) then
      raise exception 'This looks like a duplicate of another payment for that student (same date and amount). Check it before you ask to move it.' using errcode = 'P0001';
    end if;
    if not coalesce(public.is_current_user_yatra_admin(), false) then raise exception 'Only an admin can move a possible duplicate.' using errcode = '42501'; end if;
  end if;
  select coalesce(sum(x.amount) filter (where x.verify_status = 'confirmed' and x.voided_at is null), 0) into fb from public.nex_payments x where x.student_id = pay.student_id and x.pay_for is distinct from 'class';
  select coalesce(sum(x.amount) filter (where x.verify_status = 'confirmed' and x.voided_at is null), 0) into tb from public.nex_payments x where x.student_id = tgt.student_id and x.pay_for is distinct from 'class';
  cnt := case when pay.verify_status = 'confirmed' then coalesce(pay.amount, 0) else 0 end;
  pv := jsonb_build_object('from', jsonb_build_object('before', fb, 'after', fb - case when pay.pay_for = 'class' then 0 else cnt end), 'to', jsonb_build_object('before', tb, 'after', tb + cnt));
  insert into public.nex_payment_transfer_requests (id, payment_id, status, amount, from_student_id, to_student_id, from_enrolment_id, to_enrolment_id, reason, dup_override, closed_ack, preview, requested_by, requested_uid, request_event_id)
  values (rid, pay.id, 'pending', pay.amount, pay.student_id, tgt.student_id, pay.enrolment_id, tgt.id, rsn, dup, closed, pv, nm, auth.uid(), evid);
  insert into public.nex_payment_events (id, payment_id, kind, amount, from_student_id, to_student_id, from_enrolment_id, to_enrolment_id, reason, by_name, by_uid, verify_status_before, verified_by_before, verified_at_before, verify_note_before, row_snapshot, request_id)
  values (evid, pay.id, 'transfer_request', pay.amount, pay.student_id, tgt.student_id, pay.enrolment_id, tgt.id, rsn, nm, auth.uid(), pay.verify_status, pay.verified_by, pay.verified_at, pay.verify_note, to_jsonb(pay), rid);
  return jsonb_build_object('request_id', rid, 'event_id', evid, 'closed_target', closed, 'duplicate', dup);
end $function$;

-- the Google sheet: a renewal row shows what was paid for that visit, and older money as Paid before
CREATE OR REPLACE FUNCTION public.nex_bookings_for_sheet(p_key text, p_days integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare k text; back int := least(greatest(coalesce(p_days, 30), 0), 120); today date := (now() at time zone 'Australia/Sydney')::date; r jsonb; d jsonb;
begin
  select name into k from public.nex_sheet_keys where p_key is not null and length(p_key) >= 40 and key_hash = encode(sha256(convert_to(p_key, 'utf8')), 'hex');
  if k is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  update public.nex_sheet_keys set last_used_at = now() where name = k and (last_used_at is null or last_used_at < now() - interval '1 hour');
  select coalesce(jsonb_agg(jsonb_build_array(
      q.class_date, q.kind, q.trainer, q.nm, q.seat_no, q.agent, q.phone, q.created_by, q.att, q.pay, q.email, q.quiz, q.pp, q.ep, q.sec, q.note, q.session_id, q.conf
    ) order by q.class_date, q.kind, lower(q.nm), q.id), '[]'::jsonb) into r
  from (
    select b.id, b.session_id, exists (select 1 from public.nex_class_confirm_mail m where m.booking_id = b.id and m.status = 'sent') or exists (select 1 from public.nex_class_confirmed f where f.booking_id = b.id) conf,   -- staff send it only after the student says yes
      coalesce(btrim(b.note), '') note, c.class_date::text class_date, case when c.kind = 'renewal' then 'Renewal and signature' else 'Full class' end kind, coalesce(c.trainer, '') trainer,
      coalesce(nullif(btrim(concat_ws(' ', nullif(btrim(s.first_name), ''), nullif(btrim(s.last_name), ''))), ''), b.name, '') nm,   -- the student's record wins over what was typed on the booking, as on the First Aid page
      coalesce(b.seat_no::text, '') seat_no, coalesce(a.name, '') agent, coalesce(nullif(btrim(s.phone), ''), b.phone, '') phone,
      coalesce(case when b.use_email2 then nullif(btrim(s.email2), '') end, nullif(btrim(s.email), ''), b.email, '') email, coalesce(b.created_by, '') created_by,
      case coalesce(b.status, 'booked') when 'attended' then concat_ws(' - ', 'Yes', nullif(b.attendance_by, '')) when 'no_show' then 'No show' when 'cancelled' then 'Cancelled' when 'rescheduled' then 'Rescheduled' when 'booked' then '' else b.status end att,
      case when coalesce(p.ok, 0) > 0 or coalesce(p.pend, 0) > 0 or coalesce(p.old, 0) > 0 then concat_ws(', ', case when p.ok > 0 then 'Paid $' || replace(to_char(p.ok, 'FM999999990.00'), '.00', '') end, case when p.pend > 0 then '$' || replace(to_char(p.pend, 'FM999999990.00'), '.00', '') || ' pending' end, case when p.old > 0 then 'Paid before: $' || replace(to_char(p.old, 'FM999999990.00'), '.00', '') end) else '' end pay,
      case when b.quiz_done then 'Done' when b.quiz_sent then 'Sent' else '' end quiz, initcap(coalesce(b.placement_plan, '')) pp, initcap(coalesce(b.education_plan, '')) ep,
      case when b.sections is null then case when c.kind = 'renewal' then '' else 'Whole day' end else (select string_agg(case x when 'info' then 'Info' when 'first_aid' then 'First Aid' when 'cpr' then 'CPR' when 'manual' then 'Manual Handling' else x end, ', ' order by o) from unnest(b.sections) with ordinality u(x, o)) end sec
    from public.nex_class_bookings b
    join public.nex_class_sessions c on c.id = b.session_id
    left join public.nex_students s on s.id = b.student_id and s.deleted_at is null
    left join public.nex_agents a on a.id = coalesce(b.agent_id, s.agent_id)
    left join lateral (select sum(y.amount) filter (where coalesce(y.verify_status, 'confirmed') = 'confirmed' and v.this) ok, sum(y.amount) filter (where y.verify_status = 'pending_verification' and v.this) pend,
                              sum(y.amount) filter (where coalesce(y.verify_status, 'confirmed') = 'confirmed' and not v.this and c.kind = 'renewal') old
                       from public.nex_payments y
                       cross join lateral (select case when y.pay_for = 'class' then coalesce(y.booking_id = any (public.nex_booking_line(b.id)), false) else c.kind <> 'renewal' end as this) v
                       where y.student_id = b.student_id and y.voided_at is null) p on true
    where c.class_date >= today - back
      and not (coalesce(b.status, '') = 'rescheduled' and exists (select 1 from public.nex_class_bookings n where n.rescheduled_from = b.id))   -- moved to a new day: only the new day shows. No new day yet: it stays, so somebody rebooks them
  ) q;
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'date', c.class_date, 'renewal', c.kind = 'renewal', 'trainer', coalesce(c.trainer, ''), 'seats', c.seats, 'plan', c.schedule) order by c.class_date, c.kind, c.created_at), '[]'::jsonb) into d
  from public.nex_class_sessions c where c.class_date >= today - back;
  return jsonb_build_object('today', today, 'days', d, 'rows', r);
end $function$;

-- ---------- 3. class visitors ----------
create or replace function public.nex_visitor_guard() returns trigger language plpgsql set search_path to 'public', 'pg_temp' as $$
begin
  if auth.uid() is null or coalesce(current_setting('nex.visitor', true), '') = txid_current()::text then return new; end if;
  if tg_op = 'INSERT' then new.class_visitor := false; new.visitor_until := null;
  else new.class_visitor := old.class_visitor; new.visitor_until := old.visitor_until; end if;
  return new;
end $$;
drop trigger if exists b_visitor_guard on public.nex_students;
create trigger b_visitor_guard before insert or update of class_visitor, visitor_until on public.nex_students for each row execute function public.nex_visitor_guard();

-- a course is added (by anyone, any way): they are a lead from now on. BEFORE, and named to run first, so the follow-ups that start with the enrolment see a lead.
create or replace function public.nex_visitor_to_lead() returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
begin
  if new.student_id is null or new.deleted_at is not null then return new; end if;
  if exists (select 1 from public.nex_students where id = new.student_id and class_visitor) then
    perform set_config('nex.visitor', txid_current()::text, true);
    update public.nex_students set class_visitor = false, visitor_until = now(), relead_at = now() where id = new.student_id and class_visitor;
    perform set_config('nex.visitor', '', true);
  end if;
  return new;
end $$;
drop trigger if exists a_visitor_to_lead on public.nex_enrolments;
create trigger a_visitor_to_lead before insert or update of deleted_at, student_id on public.nex_enrolments for each row execute function public.nex_visitor_to_lead();

-- Add booking, for someone who was not picked from Yatra. Finds them by email, then phone, or adds them. p_new: staff looked at the match and said it is someone else.
create or replace function public.nex_book_person(p_name text, p_phone text, p_email text, p_visitor boolean, p_new boolean default false) returns jsonb
 language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare n text := nullif(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), ''); em text := lower(nullif(btrim(coalesce(p_email, '')), '')); ph text := nullif(btrim(coalesce(p_phone, '')), '');
  d9 text; sid uuid; fn text; today date := (now() at time zone 'Australia/Sydney')::date;
begin
  if not coalesce(public.yatra_lock_ok(), false) then raise exception 'Yatra is closed.' using errcode = '42501'; end if;
  if not coalesce(public.nex_open(), false) or not coalesce(public.nex_can_act(), false) or coalesce(btrim(public.current_staff_name()), '') = '' then raise exception 'You cannot change this right now.' using errcode = '42501'; end if;
  if n is null then raise exception 'Type their full name.' using errcode = '22023'; end if;
  d9 := right(regexp_replace(coalesce(ph, ''), '\D', '', 'g'), 9);
  if length(d9) < 8 then raise exception 'Add their phone number.' using errcode = '22023'; end if;
  if em is null or em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Add their email address.' using errcode = '22023'; end if;
  if not coalesce(p_new, false) then
    select id into sid from public.nex_students where deleted_at is null and (lower(email) = em or lower(email2) = em) order by (lower(email) = em) desc nulls last, created_at limit 1;
    if sid is null then
      select id into sid from public.nex_students where deleted_at is null
        and (right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 9) = d9 or right(regexp_replace(coalesce(phone2, ''), '\D', '', 'g'), 9) = d9) order by created_at limit 1;
    end if;
    if sid is not null then return jsonb_build_object('id', sid, 'created', false); end if;
  end if;
  fn := split_part(n, ' ', 1);
  perform set_config('nex.visitor', txid_current()::text, true);
  insert into public.nex_students (first_name, last_name, email, phone, source_note, first_contact_on, class_visitor)
  values (fn, nullif(btrim(substr(n, length(fn) + 1)), ''), em, ph, 'From class booking', today, coalesce(p_visitor, false)) returning id into sid;
  perform set_config('nex.visitor', '', true);
  if not coalesce(p_visitor, false) then perform public.nex_start_lead_cycle(sid, today, null); end if;
  return jsonb_build_object('id', sid, 'created', true);
end $$;

-- a lead who only comes for classes: off Leads, open follow-ups closed. Someone moved to Leads by mistake goes back the same way: a course added since then with nothing on it is taken off again.
create or replace function public.nex_make_visitor(p_student uuid) returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare s public.nex_students; n_enr int := 0; n_fu int := 0;
begin
  if not coalesce(public.yatra_lock_ok(), false) then raise exception 'Yatra is closed.' using errcode = '42501'; end if;
  if not coalesce(public.nex_open(), false) or not coalesce(public.nex_can_act(), false) or coalesce(btrim(public.current_staff_name()), '') = '' then raise exception 'You cannot change this right now.' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('nex_fu:' || p_student::text, 0));
  select * into s from public.nex_students where id = p_student and deleted_at is null for update;
  if not found then raise exception 'That person is not in Yatra any more.' using errcode = 'P0002'; end if;
  if s.class_visitor then return jsonb_build_object('ok', true, 'already', true); end if;
  if exists (select 1 from public.nex_payments p where p.student_id = s.id and p.voided_at is null and p.verify_status is distinct from 'rejected' and p.pay_for is distinct from 'class' and p.enrolment_id is not null)
     or coalesce((select paid_total from public.nex_student_paid where student_id = s.id), 0) >= 200 then raise exception 'They have paid for a course, so they cannot be a Class visitor.' using errcode = 'P0001'; end if;
  if exists (select 1 from public.nex_enrolments e where e.student_id = s.id and e.deleted_at is null and (s.visitor_until is null or e.created_at < s.visitor_until or coalesce(e.stage, '') not in ('', 'checklist_sent')
       or exists (select 1 from public.nex_enrolment_docs d where d.enrolment_id = e.id) or exists (select 1 from public.nex_payments p where p.enrolment_id = e.id) or exists (select 1 from public.nex_refunds r where r.enrolment_id = e.id)
       or exists (select 1 from public.nex_payment_queue q where q.enrolment_id = e.id) or exists (select 1 from public.nex_placements p where p.enrolment_id = e.id) or exists (select 1 from public.nex_placement_requests r where r.enrolment_id = e.id)
       or exists (select 1 from public.nex_class_bookings b where b.enrolment_id = e.id))) then
    raise exception 'They have an enrolment, so they stay a lead. If it is a mistake, an admin can remove the enrolment first.' using errcode = 'P0001';
  end if;
  perform set_config('nex.visitor', txid_current()::text, true);
  update public.nex_enrolments set deleted_at = now() where student_id = s.id and deleted_at is null; get diagnostics n_enr = row_count;
  update public.nex_followups set done_at = now(), done_by = 'Nex (class visitor)' where student_id = s.id and kind = 'lead_cycle' and done_at is null; get diagnostics n_fu = row_count;
  update public.nex_students set class_visitor = true, visitor_until = null where id = s.id;
  perform set_config('nex.visitor', '', true);
  perform public.nex_lead_fu_refresh(s.id);
  return jsonb_build_object('ok', true, 'enrolments', n_enr, 'followups', n_fu);
end $$;
revoke all on function public.nex_visitor_guard(), public.nex_visitor_to_lead() from public, anon, authenticated;
revoke all on function public.nex_book_person(text, text, text, boolean, boolean), public.nex_make_visitor(uuid) from public, anon;
grant execute on function public.nex_book_person(text, text, text, boolean, boolean), public.nex_make_visitor(uuid) to authenticated;

-- a visitor who books the full class for a full course, with no course picked yet: a lead with three follow-ups, the same as someone new
create or replace function public.nex_visitor_lead(p_student uuid) returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare n int; today date := (now() at time zone 'Australia/Sydney')::date;
begin
  if not coalesce(public.yatra_lock_ok(), false) then raise exception 'Yatra is closed.' using errcode = '42501'; end if;
  if not coalesce(public.nex_open(), false) or not coalesce(public.nex_can_act(), false) or coalesce(btrim(public.current_staff_name()), '') = '' then raise exception 'You cannot change this right now.' using errcode = '42501'; end if;
  perform set_config('nex.visitor', txid_current()::text, true);
  update public.nex_students set class_visitor = false, visitor_until = now(), relead_at = now() where id = p_student and class_visitor and deleted_at is null; get diagnostics n = row_count;
  perform set_config('nex.visitor', '', true);
  if n = 0 then return jsonb_build_object('ok', true, 'already', true); end if;
  update public.nex_followups set done_at = now(), done_by = 'Nex (class visitor)' where student_id = p_student and kind = 'lead_cycle' and done_at is null;
  perform public.nex_start_lead_cycle(p_student, today, null);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.nex_visitor_lead(uuid) from public, anon; grant execute on function public.nex_visitor_lead(uuid) to authenticated;

-- bookings they made as a visitor say nothing about the course they are asking about now
CREATE OR REPLACE FUNCTION public.nex_enrol_booked(p_enrolment uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select exists (select 1 from public.nex_enrolments e join public.nex_class_bookings b on b.student_id = e.student_id and b.status in ('booked', 'attended') and not exists (select 1 from public.nex_students s where s.id = b.student_id and b.created_at < s.visitor_until)
                  where e.id = p_enrolment
                    and (b.enrolment_id = e.id or (b.enrolment_id is null and public.nex_row_enrolment(b.student_id, (b.created_at at time zone 'Australia/Sydney')::date) = e.id)));
$function$;
CREATE OR REPLACE FUNCTION public.nex_fu_on_booking()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare enr uuid;
begin
  if new.student_id is null or not coalesce(public.yatra_lock_ok(), false) then return null; end if;
  if new.status in ('booked', 'attended') and not exists (select 1 from public.nex_students s where s.id = new.student_id and new.created_at < s.visitor_until) then
    enr := coalesce(new.enrolment_id, public.nex_row_enrolment(new.student_id, (new.created_at at time zone 'Australia/Sydney')::date));
    if not public.nex_enrol_docs_due(enr) and not public.nex_enrol_chase_pay(enr) then
      update public.nex_followups set done_at = now(), done_by = 'Nex (class booked)'
       where enrolment_id = enr and student_id = new.student_id and kind = 'lead_cycle' and done_at is null and not public.nex_fu_is_payment(note);
    end if;
  end if;
  perform public.nex_lead_fu_refresh(new.student_id);   -- any change of status can stop or free the enrolment
  return null;
end $function$;
CREATE OR REPLACE FUNCTION public.nex_lead_open(p_student uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select (select public.yatra_lock_ok())
     and not exists (select 1 from nex_class_bookings b where b.student_id = p_student and b.status in ('booked', 'attended') and not exists (select 1 from public.nex_students s where s.id = b.student_id and b.created_at < s.visitor_until))
     and not exists (select 1 from nex_enrolments e where e.student_id = p_student and e.deleted_at is null and e.stage in ('hold', 'not_interested', 'docs_completed'))
     and coalesce((select paid_total from nex_student_paid where student_id = p_student), 0) < 200;
$function$;
CREATE OR REPLACE FUNCTION public.nex_start_lead_cycle(p_student uuid, p_first date DEFAULT NULL::date, p_assignee text DEFAULT NULL::text, p_enrolment uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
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
    if coalesce(paid, 0) >= 200 or exists (select 1 from nex_students where id = p_student and class_visitor) then return 0; end if;   -- a class visitor is not followed up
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
end $function$;
CREATE OR REPLACE FUNCTION public.nex_del_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if new.deleted_at is distinct from old.deleted_at and not public.nex_admin_ok() and coalesce(current_setting('nex.visitor', true), '') <> txid_current()::text then
    raise exception 'Only hub admins can archive or delete records';
  end if;
  return new;
end $function$;
commit;
