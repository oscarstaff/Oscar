-- APPLIED to the live project 31 Dec 2026 (279 enrolments moved, 166 of them paid).
-- Asked by Sanny 31 Dec 2026: as soon as the enrolment form is received the status is Incomplete docs, for everyone, paid or not.
-- 1. nex_doc_first_in: any document ticked, the enrolment form included, moves Checklist sent to Incomplete docs, paid or not. The USI number alone still does not (it is a number, not a document).
-- 2. nex_tick_enrolment_form (runs when a form comes in, and when a student who has sent one gets an enrolment): moves the course too when Enrolment form is not on its document list (the trades).
--    A status that cannot move never stops the form from being saved.
-- 3. nex_return_lead: a lead at Incomplete docs can be added again (New lead) too. On hold or Not interested comes back as Incomplete docs when a form or a document is in.
-- Only from Checklist sent, and only while a document is still missing. A course with no document list is left alone. Docs completed still sets itself at the last document. Payments, applications and ticks do not change.
-- 4. Those already in that place are moved once. The list is kept in nex_bak_formdocs_20261231. Running it again moves nobody a second time.
-- ROLLBACK: run nex_doc_first_in from incomplete-docs-leads.sql and nex_return_lead from followup-per-enrolment.sql, run nex_tick_enrolment_form below without its "moved" block (not the older copy in
--   welcome-email-enrolment-form.sql, which has no yatra_lock_ok check), then
--   update public.nex_enrolments e set stage = 'checklist_sent' from public.nex_bak_formdocs_20261231 b where b.id = e.id and e.stage = 'incomplete_docs';
--   That puts back only the ones moved in step 4, also those who sent a document since; forms that came in later stay at Incomplete docs.
begin;
set local lock_timeout = '5s';

create or replace function public.nex_doc_first_in()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $fn$
begin
  begin
    update public.nex_enrolments e set stage = 'incomplete_docs'
      from public.nex_doc_types t, public.nex_qualifications q
     where e.id = new.enrolment_id and e.deleted_at is null and e.stage = 'checklist_sent'
       and t.id = new.doc_type_id and q.id = e.qualification_id and t.group_key = q.doc_group
       and t.name !~* '^\s*usi\M';
  exception when others then
    if coalesce(auth.role(), '') not in ('', 'service_role') then raise; end if;   -- the form ticking by itself: the tick is never lost because the status could not move (as in nex_docs_all_in)
  end;
  return null;
end $fn$;
revoke all on function public.nex_doc_first_in() from public, anon, authenticated;

create or replace function public.nex_tick_enrolment_form(p_student uuid)
returns integer language plpgsql security definer set search_path to 'public', 'pg_temp'
as $fn$
declare n int := 0; old text := current_setting('request.jwt.claims', true);
BEGIN
  if not public.yatra_lock_ok() then raise exception 'Yatra is closed.' using errcode = '42501'; end if;
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  insert into public.nex_enrolment_docs(enrolment_id, doc_type_id, created_by)
  select e.id, t.id, 'Google Form'
  from public.nex_enrolments e
  join public.nex_qualifications q on q.id = e.qualification_id
  join public.nex_doc_types t on t.group_key = q.doc_group and t.name = 'Enrolment form' and t.active
  where e.student_id = p_student and e.deleted_at is null
    and not exists (select 1 from public.nex_enrolment_docs d where d.enrolment_id = e.id and d.doc_type_id = t.id);
  get diagnostics n = row_count;
  -- moved: the form is in, so the status says so, also where the form has no tick box of its own
  begin
    update public.nex_enrolments e set stage = 'incomplete_docs' from public.nex_qualifications q
     where e.student_id = p_student and e.deleted_at is null and e.stage = 'checklist_sent' and q.id = e.qualification_id and q.doc_group is not null and public.nex_docs_missing(e.id, false) > 0;
  exception when others then raise warning 'nex_tick_enrolment_form: status not moved: %', sqlerrm;   -- the form is always saved
  end;
  perform set_config('request.jwt.claims', coalesce(old, ''), true);
  return n;
end $fn$;

create or replace function public.nex_return_lead(p_enrolment uuid)
 returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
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
  if coalesce(e.stage, '') not in ('', 'checklist_sent', 'incomplete_docs', 'hold', 'not_interested') then return jsonb_build_object('ok', false, 'reason', 'stage'); end if;
  if public.nex_enrol_paid_stop(e.id) then return jsonb_build_object('ok', false, 'reason', 'paid'); end if;
  if public.nex_enrol_booked(e.id) then return jsonb_build_object('ok', false, 'reason', 'class_booked'); end if;
  -- a set already counted from today, with steps still open, is the fresh set
  keep := exists (select 1 from public.nex_followups f where f.enrolment_id = e.id and f.kind = 'lead_cycle' and f.step = 1 and (f.due_at at time zone 'Australia/Sydney')::date - 2 = today
                   and f.cycle = (select max(cycle) from public.nex_followups where enrolment_id = e.id and kind = 'lead_cycle')
                   and exists (select 1 from public.nex_followups o where o.enrolment_id = e.id and o.kind = 'lead_cycle' and o.cycle = f.cycle and o.done_at is null));
  if keep and e.enrolled_on = today and coalesce(e.stage, '') in ('', 'checklist_sent', 'incomplete_docs') then return jsonb_build_object('ok', true, 'reason', 'already'); end if;
  perform set_config('nex.fu_skip', 'on', true);
  update public.nex_enrolments set enrolled_on = today, stage = case when stage not in ('hold', 'not_interested') then stage
      when public.nex_docs_missing(e.id, false) > 0 and (exists (select 1 from public.nex_enrolment_form_log l where l.student_id = sid)
        or exists (select 1 from public.nex_enrolment_docs d join public.nex_doc_types t on t.id = d.doc_type_id join public.nex_qualifications q on q.id = e.qualification_id and q.doc_group = t.group_key where d.enrolment_id = e.id and t.name !~* '^\s*usi\M')) then 'incomplete_docs'
      else 'checklist_sent' end where id = e.id;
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
end $function$;

-- the ones already there
create table if not exists public.nex_bak_formdocs_20261231 (id uuid primary key, stage text, saved_at timestamptz default now());
alter table public.nex_bak_formdocs_20261231 enable row level security;
revoke all on public.nex_bak_formdocs_20261231 from public, anon, authenticated;
with m as (
  insert into public.nex_bak_formdocs_20261231 (id, stage)
  select e.id, e.stage from public.nex_enrolments e join public.nex_students s on s.id = e.student_id and s.deleted_at is null
    join public.nex_qualifications q on q.id = e.qualification_id and q.doc_group is not null
   where e.deleted_at is null and e.stage = 'checklist_sent' and public.nex_docs_missing(e.id, false) > 0
     and not exists (select 1 from public.nex_bak_formdocs_20261231)   -- once only
     and (exists (select 1 from public.nex_enrolment_form_log l where l.student_id = e.student_id)
          or exists (select 1 from public.nex_enrolment_docs d join public.nex_doc_types t on t.id = d.doc_type_id and t.group_key = q.doc_group where d.enrolment_id = e.id and t.name !~* '^\s*usi\M'))
  on conflict do nothing returning id)
update public.nex_enrolments e set stage = 'incomplete_docs' from m where m.id = e.id and e.stage = 'checklist_sent';
commit;
