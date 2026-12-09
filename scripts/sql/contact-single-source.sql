-- NOT APPLIED. Do not run on the live project without Sanny's go-ahead.
-- YatraLine: the student record (nex_students) is the one source of a student's name, phone and email.
-- Additive and safe to run more than once. Nothing here copies contact details into other rows and nothing rewrites existing data.
--
-- What it does:
--   1. nex_students.email2              a second email on the record
--      nex_class_bookings.use_email2    "this booking uses the second email" (a choice, not a copied address)
--      call_log.for_other               "calling for someone else": the call is on a student's record, the name and number are the caller's
--   2. A rescheduled booking keeps the second-email choice (trigger; nex_mark_attendance itself is not changed).
--   3. Once a booking, logbook receipt or call has a student, only a Yatra admin (or the service role / SQL editor) can change or remove it.
--      Adding a first link stays open to everyone. Deleting a student record still unlinks (ON DELETE SET NULL).
--      The same goes for "calling for someone else" (for_other) on a linked call; nex_log_call_for sets it as the call is made.
--   4. nex_log_call_for: logs a call for someone else, using the existing nex_log_call, and never makes a lead for the caller.
--
--   5. nex_find_or_create_lead, nex_log_call and nex_form_intake also match on email2. Someone's main email beats another person's second one.
--
-- Not changed: nex_enrolment_form_intake does not match on email2.
--
-- Release order: this file first. Then deploy the three edge functions (nex-send-class-confirm, nex-send-placement-docs, nex-send-welcome)
-- and merge the app close together, outside opening hours. The app also works before this file is run (the new controls stay hidden).

begin;

-- 1. columns
alter table public.nex_students       add column if not exists email2     text;
alter table public.nex_class_bookings add column if not exists use_email2 boolean not null default false;
alter table public.call_log           add column if not exists for_other  boolean not null default false;

-- 2. nex_mark_attendance copies a booking into a new row with rescheduled_from set: carry the choice across (same person only)
create or replace function public.nex_booking_rebook_email() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.rescheduled_from is not null and not new.use_email2 then
    new.use_email2 := coalesce((select o.use_email2 from public.nex_class_bookings o
                                 where o.id = new.rescheduled_from and o.student_id is not distinct from new.student_id), false);
  end if;
  return new;
end $$;
revoke all on function public.nex_booking_rebook_email() from public, anon, authenticated;
drop trigger if exists zz_booking_rebook_email on public.nex_class_bookings;
create trigger zz_booking_rebook_email before insert on public.nex_class_bookings
  for each row execute function public.nex_booking_rebook_email();

-- 3. the link lock. Security definer so the "is the student really gone?" check is not narrowed by row security.
create or replace function public.nex_contact_link_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  -- "calling for someone else" on a linked call is part of the link. The one exception: nex_log_call_for turns it on for the call it
  -- has just made (created_at = now() is true only inside the transaction that inserted the row). Nested ifs: only call_log has for_other.
  if tg_table_name = 'call_log' then
    if old.student_id is not null and new.for_other is distinct from old.for_other
       and not (new.for_other and old.created_at = now())
       and not public.nex_admin_ok() then
      raise exception 'Only a Yatra admin can change or remove who this is linked to.' using errcode = '42501';
    end if;
  end if;
  if old.student_id is null or new.student_id is not distinct from old.student_id then return new; end if;
  -- ON DELETE SET NULL: the record has just been deleted, so the link has to go whoever (or whatever) deleted it
  if not (new.student_id is null and not exists (select 1 from public.nex_students s where s.id = old.student_id))
     and not public.nex_admin_ok() then
    raise exception 'Only a Yatra admin can change or remove who this is linked to.' using errcode = '42501';
  end if;
  -- what belonged to the old link goes with it (unless the same update set something new)
  if tg_table_name = 'nex_class_bookings' then
    if new.enrolment_id is not distinct from old.enrolment_id then new.enrolment_id := null; end if;
    if new.use_email2 is not distinct from old.use_email2 then new.use_email2 := false; end if;
  elsif tg_table_name = 'call_log' then
    if new.student_id is null then new.for_other := false; end if;
  end if;
  return new;
end $$;
revoke all on function public.nex_contact_link_guard() from public, anon, authenticated;

-- zz_ so it runs after the other BEFORE UPDATE triggers and sees the final student_id
drop trigger if exists zz_contact_link_guard on public.nex_class_bookings;
create trigger zz_contact_link_guard before update on public.nex_class_bookings
  for each row execute function public.nex_contact_link_guard();
drop trigger if exists zz_contact_link_guard on public.nex_logbook_receipts;
create trigger zz_contact_link_guard before update on public.nex_logbook_receipts
  for each row execute function public.nex_contact_link_guard();
drop trigger if exists zz_contact_link_guard on public.call_log;
create trigger zz_contact_link_guard before update on public.call_log
  for each row execute function public.nex_contact_link_guard();

-- 4. calling for someone else: a wrapper, so nex_log_call keeps its own checks and body. One transaction: both happen or neither.
--    Security invoker, like nex_log_call: the caller's own row security applies.
create or replace function public.nex_log_call_for(
  p_name text, p_phone text, p_reason text, p_student uuid,
  p_note text default null, p_direction text default 'in', p_for_team text default null,
  p_callback boolean default false, p_plc_offered boolean default false, p_plc_remarks text default null
) returns jsonb
language plpgsql security invoker set search_path = public, pg_temp as $$
declare r jsonb; cid public.call_log.id%type;
begin
  if p_student is null or not exists (select 1 from public.nex_students s where s.id = p_student and s.deleted_at is null) then
    raise exception 'Choose the student this call is about.';
  end if;
  r := public.nex_log_call(p_name => p_name, p_phone => p_phone, p_reason => p_reason, p_note => p_note, p_direction => p_direction,
                           p_for_team => p_for_team, p_callback => p_callback, p_plc_offered => p_plc_offered, p_plc_remarks => p_plc_remarks,
                           p_student => p_student, p_email => null, p_make_lead => false);
  cid := r->>'call_id';
  update public.call_log set for_other = true where id = cid and student_id = p_student;
  if not found then raise exception 'The call was not logged. Try again.'; end if;
  return r;
end $$;
revoke all on function public.nex_log_call_for(text, text, text, uuid, text, text, text, boolean, boolean, text) from public, anon;
grant execute on function public.nex_log_call_for(text, text, text, uuid, text, text, text, boolean, boolean, text) to authenticated;

-- 5. matching by email also looks at the second email, and a main-email match comes before a second-email one. Only that condition and
--    its ordering are changed in each live function, so the rest of each body stays exactly as it is. Stops the whole file (nothing
--    applied) if a function no longer has the expected line.
do $do$
declare f text; r record; d text;
  was constant text := 'lower(email) = em order by created_at';
  now_ constant text := '(lower(email) = em or lower(email2) = em) order by (lower(email) = em) desc nulls last, created_at';
begin
  foreach f in array array['nex_find_or_create_lead', 'nex_log_call', 'nex_form_intake'] loop
    if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = f) then
      raise exception 'Function % was not found', f;
    end if;
    for r in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = f loop
      d := pg_get_functiondef(r.oid);
      continue when position(now_ in d) > 0;   -- already done
      if (length(d) - length(replace(d, was, ''))) / length(was) <> 1 then
        raise exception 'Function % does not match what was checked on 8 Dec 2026. Nothing was changed.', f;
      end if;
      execute replace(d, was, now_);
    end loop;
  end loop;
end $do$;

commit;

notify pgrst, 'reload schema';

-- Rollback. Put the old app back first (or it will keep asking for the columns until it is reloaded), then run:
-- begin;
-- drop trigger if exists zz_contact_link_guard on public.nex_class_bookings;
-- drop trigger if exists zz_contact_link_guard on public.nex_logbook_receipts;
-- drop trigger if exists zz_contact_link_guard on public.call_log;
-- drop function if exists public.nex_contact_link_guard();
-- drop trigger if exists zz_booking_rebook_email on public.nex_class_bookings;
-- drop function if exists public.nex_booking_rebook_email();
-- drop function if exists public.nex_log_call_for(text, text, text, uuid, text, text, text, boolean, boolean, text);
-- -- put the email matching back as it was (must run before any column is dropped)
-- do $do$ declare r record; begin
--   for r in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
--     where n.nspname = 'public' and p.proname in ('nex_find_or_create_lead', 'nex_log_call', 'nex_form_intake') loop
--     execute replace(pg_get_functiondef(r.oid), '(lower(email) = em or lower(email2) = em) order by (lower(email) = em) desc nulls last, created_at', 'lower(email) = em order by created_at');
--   end loop;
-- end $do$;
-- -- the three columns can stay (nothing reads them with the old app). Dropping them loses the second emails and choices:
-- -- alter table public.call_log drop column if exists for_other;
-- -- alter table public.nex_class_bookings drop column if exists use_email2;
-- -- alter table public.nex_students drop column if exists email2;
-- commit;
-- notify pgrst, 'reload schema';
