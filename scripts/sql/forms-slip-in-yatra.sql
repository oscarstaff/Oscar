-- Forms and invoices in Yatra: NOT APPLIED. Needs Sanny's go-ahead.
-- What it does:
--   1. nex_enrolments.other_college  - the "Diff" tick: the student is doing the course at a different college, so no FormCraft form is needed.
--   2. nex_enrolment_form_log.qualification - the course the student picked on the Google enrolment form, so Yatra can flag a different one.
--   3. nex_enrolment_form_rows - the form's answers as "Heading: value" lines, for FormCraft's autofill. Only people with FormCraft access can read it.
--   4. nex_enrolment_form_intake - also stores the course and the answers, and fills them in for a form that was logged before (a repeat send).
-- Safe to run twice. Run it BEFORE merging the Yatra change, and before pasting the new Apps Script.

alter table public.nex_enrolments add column if not exists other_college boolean not null default false;
alter table public.nex_enrolment_form_log add column if not exists qualification text;

create table if not exists public.nex_enrolment_form_rows (
  log_id uuid primary key references public.nex_enrolment_form_log(id) on delete cascade,
  student_id uuid,
  row_text text not null,
  created_at timestamptz not null default now()
);
create index if not exists nex_enrolment_form_rows_student on public.nex_enrolment_form_rows(student_id, created_at desc);

alter table public.nex_enrolment_form_rows enable row level security;
revoke all on public.nex_enrolment_form_rows from anon, public;
revoke all on public.nex_enrolment_form_rows from authenticated;
grant select on public.nex_enrolment_form_rows to authenticated;

-- readable only by someone who has FormCraft access (the same list as the Nexus hub), and never while Yatra is locked
drop policy if exists nex_form_rows_read on public.nex_enrolment_form_rows;
create policy nex_form_rows_read on public.nex_enrolment_form_rows for select to authenticated
  using ((select public.has_app_access('formcraft')));
drop policy if exists yatra_lock_hours on public.nex_enrolment_form_rows;
create policy yatra_lock_hours on public.nex_enrolment_form_rows as restrictive for all to authenticated
  using ((select public.yatra_lock_ok())) with check ((select public.yatra_lock_ok()));

create or replace function public.nex_enrolment_form_intake(p_key text, p_fields jsonb, p_dedupe text default null)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
  nm text := nullif(regexp_replace(btrim(coalesce(p_fields->>'name','')), '\s+', ' ', 'g'), '');
  em text := lower(nullif(btrim(coalesce(p_fields->>'email','')), ''));
  em2 text := lower(nullif(btrim(coalesce(p_fields->>'email2','')), ''));
  ph text := nullif(btrim(coalesce(p_fields->>'phone','')), '');
  ql text := left(nullif(btrim(coalesce(p_fields->>'qualification','')), ''), 300);
  rw text := left(nullif(btrim(coalesce(p_fields->>'row','')), ''), 20000);
  d9 text; sid uuid; how text; n int; t int := 0; why text; lid uuid; sid0 uuid;
begin
  if p_key is null or not exists (select 1 from public.nex_intake_keys where key_hash = encode(sha256(convert_to(p_key,'utf8')),'hex')) then raise exception 'Not allowed'; end if;
  if p_dedupe is not null then
    select id, student_id into lid, sid0 from public.nex_enrolment_form_log where dedupe_key = p_dedupe;
    if lid is not null then
      -- sent before: only add what the first send did not have (the course and the answers)
      update public.nex_enrolment_form_log set qualification = coalesce(qualification, ql) where id = lid;
      if rw is not null then
        insert into public.nex_enrolment_form_rows(log_id, student_id, row_text) values (lid, sid0, rw)
          on conflict (log_id) do update set row_text = excluded.row_text, student_id = coalesce(public.nex_enrolment_form_rows.student_id, excluded.student_id);
      end if;
      return jsonb_build_object('result','duplicate');
    end if;
  end if;
  d9 := right(regexp_replace(coalesce(ph,''), '\D', '', 'g'), 9); if length(d9) < 8 then d9 := null; end if;
  if em is not null or em2 is not null then
    select id into sid from public.nex_students where deleted_at is null and lower(email) in (coalesce(em,''), coalesce(em2,'')) order by (lower(email) = coalesce(em,'')) desc, created_at limit 1;
    if sid is not null then how := 'email'; end if;
  end if;
  if sid is null and d9 is not null then
    select id into sid from public.nex_students where deleted_at is null
      and (right(regexp_replace(coalesce(phone,''), '\D', '', 'g'), 9) = d9 or right(regexp_replace(coalesce(phone2,''), '\D', '', 'g'), 9) = d9) order by created_at limit 1;
    if sid is not null then how := 'phone'; end if;
  end if;
  if sid is null and nm is not null then
    select count(*) into n from public.nex_students where deleted_at is null and lower(btrim(first_name || ' ' || coalesce(last_name,''))) = lower(nm);
    if n = 1 then select id into sid from public.nex_students where deleted_at is null and lower(btrim(first_name || ' ' || coalesce(last_name,''))) = lower(nm); how := 'name'; end if;
  end if;
  if sid is null then why := 'No student matched the name or email on the form';
  else
    t := public.nex_tick_enrolment_form(sid);
    if t = 0 and not exists (select 1 from public.nex_enrolments where student_id = sid and deleted_at is null) then why := 'The student has no enrolment yet; it ticks when one is added'; end if;
  end if;
  insert into public.nex_enrolment_form_log(dedupe_key, name, email, phone, student_id, matched_by, ticked, reason, qualification)
    values (p_dedupe, nm, coalesce(em, em2), ph, sid, how, t, why, ql) returning id into lid;
  if rw is not null then insert into public.nex_enrolment_form_rows(log_id, student_id, row_text) values (lid, sid, rw); end if;
  return jsonb_build_object('result', case when sid is null then 'not_matched' when t > 0 then 'ticked' else 'already_or_no_enrolment' end, 'matched_by', how, 'ticked', t, 'reason', why);
end $function$;
