-- NOT APPLIED. DRAFT. Needs Sanny's go-ahead. Apply to SYDNEY (kokvtrlhdbxwtbcppzuo) only, AFTER the Seoul -> Sydney cutover.
--   Do NOT run on Seoul before the move: cutover.sh refuses to run when Seoul's structure differs from Sydney's.
-- Run between 19:30 and 8:00 Sydney (the guard refuses otherwise). Safe to run twice. Each step is its own transaction.
--
-- WHY: the enrolment form has filled Personal and sensitive details (DOB, USI, address, emergency contact, disability, Indigenous status) only since
--   14 Dec 2026, when enrolment-form-fills-details.sql went live. Read on 21 Dec 2026 (Seoul, read only):
--   * 650 matched students submitted the form before 14 Dec and have no USI in Yatra (no backfill was chosen on 13 Dec).
--   * 246 submissions matched nobody when they came in. 183 of them now match a student by email (the student was added after the form).
--     Nothing links them later, so those students show no form, no tick and no details.
--
-- WHAT IT DOES
--   STEP 1  nex_fill_details_blanks(student, row): the same reading as nex_fill_details_from_form, but it only fills EMPTY boxes.
--           Anything already stored (typed by staff or filled earlier) is kept.
--   STEP 2  nex_enrolment_form_link(log_id): links one unmatched submission to the student it now matches (email, then mobile, then exact unique name,
--           the same order the form uses), ticks "Enrolment form" and fills empty details. Plus a trigger on nex_students so a submission links itself the
--           moment a matching student is added or gets that email or mobile.
--   STEP 3  One-off backfill: links the old unmatched submissions, then fills empty details for every student from their form answers, oldest first
--           so the newest answer wins among blanks.
--   STEP 4  nex_get_details (the logged read behind Personal and sensitive) also returns the student's newest form answers, so every Yatra staff member
--           sees them in Personal Details (Sanny's choice, 21 Dec 2026). Same checks as now: Yatra open, nex_open, and the bulk-opening limit.
--
-- ROLLBACK: step 4: put nex_get_details back as in the comment at step 4. Then: drop trigger t_nex_students_link_form on public.nex_students; drop function public.nex_students_link_form();
--           drop function public.nex_enrolment_form_link(uuid); drop function public.nex_fill_details_blanks(uuid, text);
--           (Filled values stay; staff can edit them. Snapshot below lets you put them back.)
-- PREFLIGHT (read only):
--   select count(*) from nex_enrolment_form_log where student_id is null;
--   select count(*) from nex_student_details where usi is not null;
-- VERIFY (read only): run the two PREFLIGHT counts again. The first should drop by about 183, the second rise by about 600+.

-- =====================================================================================================================================================
-- STEP 1. Fill empty boxes only. Reuses the live reader, then puts back anything that was already stored.
-- =====================================================================================================================================================
begin;
do $$ begin
  if (now() at time zone 'Australia/Sydney')::time between time '08:00' and time '19:30' then raise exception 'Not now: run this between 19:30 and 8:00 Sydney time.'; end if;
  if to_regprocedure('public.nex_fill_details_from_form(uuid,text)') is null then raise exception 'nex_fill_details_from_form is missing: apply enrolment-form-fills-details.sql first.'; end if;
end $$;

create or replace function public.nex_fill_details_blanks(p_student uuid, p_row text)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp'
as $fn$
declare pre public.nex_student_details%rowtype; had boolean;
begin
  if p_student is null or p_row is null then return; end if;
  select * into pre from public.nex_student_details where student_id = p_student;
  had := found;
  perform public.nex_fill_details_from_form(p_student, p_row);
  if had then
    update public.nex_student_details d set
      dob = coalesce(pre.dob, d.dob), usi = coalesce(pre.usi, d.usi), address = coalesce(pre.address, d.address),
      suburb = coalesce(pre.suburb, d.suburb), state = coalesce(pre.state, d.state), postcode = coalesce(pre.postcode, d.postcode),
      emergency_name = coalesce(pre.emergency_name, d.emergency_name), emergency_phone = coalesce(pre.emergency_phone, d.emergency_phone),
      emergency_relation = coalesce(pre.emergency_relation, d.emergency_relation), disability = coalesce(pre.disability, d.disability),
      indigenous_status = coalesce(pre.indigenous_status, d.indigenous_status)
    where d.student_id = p_student;
  end if;
end $fn$;
revoke all on function public.nex_fill_details_blanks(uuid, text) from public, anon, authenticated;
commit;

-- =====================================================================================================================================================
-- STEP 2. Link a submission that matched nobody, and do it by itself from now on.
-- =====================================================================================================================================================
begin;
do $$ begin
  if (now() at time zone 'Australia/Sydney')::time between time '08:00' and time '19:30' then raise exception 'Not now: run this between 19:30 and 8:00 Sydney time.'; end if;
  if to_regprocedure('public.nex_fill_details_blanks(uuid,text)') is null then raise exception 'Run step 1 first.'; end if;
end $$;

create or replace function public.nex_enrolment_form_link(p_log uuid)
returns uuid language plpgsql security definer set search_path to 'public', 'pg_temp'
as $fn$
declare g public.nex_enrolment_form_log%rowtype; rw text; em2 text; d9 text; sid uuid; how text; n int;
begin
  select * into g from public.nex_enrolment_form_log where id = p_log and student_id is null;
  if not found then return null; end if;
  select row_text into rw from public.nex_enrolment_form_rows where log_id = p_log;
  -- the sign-in email is kept only in the answers ("Email Address: ...")
  em2 := lower(nullif(btrim((regexp_match(coalesce(rw, ''), '(?:^|\n)Email Address: ([^\n]+)'))[1]), ''));
  if g.email is not null or em2 is not null then
    select id into sid from public.nex_students where deleted_at is null and lower(email) in (coalesce(g.email, ''), coalesce(em2, ''))
      order by (lower(email) = coalesce(g.email, '')) desc, created_at limit 1;
    if sid is not null then how := 'email'; end if;
  end if;
  d9 := right(regexp_replace(coalesce(g.phone, ''), '\D', '', 'g'), 9); if length(d9) < 8 then d9 := null; end if;
  if sid is null and d9 is not null then
    select id into sid from public.nex_students where deleted_at is null
      and (right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 9) = d9 or right(regexp_replace(coalesce(phone2, ''), '\D', '', 'g'), 9) = d9) order by created_at limit 1;
    if sid is not null then how := 'phone'; end if;
  end if;
  if sid is null and g.name is not null then
    select count(*) into n from public.nex_students where deleted_at is null and lower(btrim(first_name || ' ' || coalesce(last_name, ''))) = lower(g.name);
    if n = 1 then select id into sid from public.nex_students where deleted_at is null and lower(btrim(first_name || ' ' || coalesce(last_name, ''))) = lower(g.name); how := 'name'; end if;
  end if;
  if sid is null then return null; end if;
  update public.nex_enrolment_form_log set student_id = sid, matched_by = how || ' (later)', reason = null where id = p_log;
  update public.nex_enrolment_form_rows set student_id = sid where log_id = p_log and student_id is null;
  begin
    update public.nex_enrolment_form_log set ticked = public.nex_tick_enrolment_form(sid) where id = p_log;
  exception when others then null; end;
  if rw is not null then
    begin perform public.nex_fill_details_blanks(sid, rw); exception when others then null; end;
  end if;
  return sid;
end $fn$;
revoke all on function public.nex_enrolment_form_link(uuid) from public, anon, authenticated;

-- When a student is added, or gets a new email or mobile, link any waiting submission that matches. Never blocks the save.
create or replace function public.nex_students_link_form()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $fn$
declare l uuid; d9 text := right(regexp_replace(coalesce(new.phone, ''), '\D', '', 'g'), 9); d9b text := right(regexp_replace(coalesce(new.phone2, ''), '\D', '', 'g'), 9);
begin
  if new.deleted_at is not null then return new; end if;
  for l in
    select g.id from public.nex_enrolment_form_log g
    where g.student_id is null
      and ((new.email is not null and g.email = lower(new.email))
        or (length(d9) >= 8 and right(regexp_replace(coalesce(g.phone, ''), '\D', '', 'g'), 9) = d9)
        or (length(d9b) >= 8 and right(regexp_replace(coalesce(g.phone, ''), '\D', '', 'g'), 9) = d9b))
    order by g.created_at
  loop
    begin perform public.nex_enrolment_form_link(l); exception when others then null; end;
  end loop;
  return new;
exception when others then return new;
end $fn$;
revoke all on function public.nex_students_link_form() from public, anon, authenticated;
drop trigger if exists t_nex_students_link_form on public.nex_students;
create trigger t_nex_students_link_form after insert or update of email, phone, phone2, deleted_at on public.nex_students
  for each row execute function public.nex_students_link_form();
commit;

-- =====================================================================================================================================================
-- STEP 3. One-off backfill. Keeps a snapshot of the details first, so it can be undone.
-- =====================================================================================================================================================
begin;
do $$ begin
  if (now() at time zone 'Australia/Sydney')::time between time '08:00' and time '19:30' then raise exception 'Not now: run this between 19:30 and 8:00 Sydney time.'; end if;
  if to_regprocedure('public.nex_enrolment_form_link(uuid)') is null then raise exception 'Run step 2 first.'; end if;
end $$;
create table if not exists public.zz_backup_student_details_20261221 as select * from public.nex_student_details;
revoke all on public.zz_backup_student_details_20261221 from public, anon, authenticated;
alter table public.zz_backup_student_details_20261221 enable row level security;

do $$
declare r record; linked int := 0; filled int := 0;
begin
  for r in select id from public.nex_enrolment_form_log where student_id is null order by created_at loop
    if public.nex_enrolment_form_link(r.id) is not null then linked := linked + 1; end if;
  end loop;
  for r in select coalesce(g.student_id, w.student_id) sid, w.row_text from public.nex_enrolment_form_rows w join public.nex_enrolment_form_log g on g.id = w.log_id
           where coalesce(g.student_id, w.student_id) is not null order by w.created_at loop
    begin perform public.nex_fill_details_blanks(r.sid, r.row_text); filled := filled + 1; exception when others then null; end;
  end loop;
  raise notice 'Linked % waiting submissions; read % sets of answers.', linked, filled;
end $$;
commit;
-- Drop the snapshot once Sanny is happy:  drop table public.zz_backup_student_details_20261221;

-- =====================================================================================================================================================
-- STEP 4. Personal Details shows the full form answers to all Yatra staff. Body read live on 21 Dec 2026, plus the form answers (marked ADDED).
-- Previous body, for rollback:
--   begin if not public.yatra_lock_ok() then raise exception 'Yatra is closed.' using errcode = '42501'; end if;
--     if not coalesce(public.nex_open(), false) then raise exception 'No access'; end if;
--     if not public.nex_view_allowed(p_student) then return jsonb_build_object('limited', true, 'details', null); end if;
--     return jsonb_build_object('limited', false, 'details', (select to_jsonb(d) from public.nex_student_details d where d.student_id = p_student)); end
-- =====================================================================================================================================================
begin;
CREATE OR REPLACE FUNCTION public.nex_get_details(p_student uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare fr record;
BEGIN
  if not public.yatra_lock_ok() then raise exception 'Yatra is closed.' using errcode = '42501'; end if;
  if not coalesce(public.nex_open(), false) then raise exception 'No access'; end if;
  if not public.nex_view_allowed(p_student) then return jsonb_build_object('limited', true, 'details', null); end if;
  -- ADDED: the newest enrolment form answers for this student
  select w.row_text, g.created_at into fr from public.nex_enrolment_form_rows w join public.nex_enrolment_form_log g on g.id = w.log_id
    where coalesce(g.student_id, w.student_id) = p_student order by g.created_at desc limit 1;
  return jsonb_build_object('limited', false, 'details', (select to_jsonb(d) from public.nex_student_details d where d.student_id = p_student),
    'form', fr.row_text, 'form_at', fr.created_at);
end $function$;
commit;
