-- APPLIED to the live project 2 Jan 2027 (18 USI warnings added, 1 enrolment moved).
-- Asked by Sanny 2 Jan 2027: the status follows the ticks. Every document ticked = Docs completed, not every document ticked = Incomplete docs. Nothing in yet = Checklist sent.
-- 1. nex_enrol_stage_rules: when a person picks Checklist sent, Incomplete docs or Docs completed, the ticks decide which of the three it is. Any staff member who can edit may pick them, paid or not.
--    Also for a new enrolment added by hand. Only when a status is changed: an enrolment that is at Docs completed with documents missing today stays as it is. A course with no document list is as before.
-- 2. nex_doc_first_in and nex_return_lead: the USI on its own counts as something in, too.
-- 3. nex_doc_state_guard: a person can tick USI number only when a real USI is saved in the personal details (it then ticks itself). Ticks already there stay.
-- 4. nex_usi_sync: a form with anything but a real USI ("None", "12345") shows a Problem on the USI, not only one that looks like a typing mistake. What staff ticked is not touched.
-- 5. once: that warning for the forms already in, and the enrolments at Checklist sent with only a USI.
-- ROLLBACK: nex_enrol_stage_rules from incomplete-docs-leads.sql (the same as below without the "ticks" block); nex_doc_first_in and nex_return_lead from form-means-incomplete-docs.sql; nex_doc_state_guard from document-states.sql; nex_usi_sync from usi-check.sql. Then, for what step 5 changed: delete from nex_doc_problems, and put back to checklist_sent, the ids in nex_bak_ticks_20270102.
begin;
set local lock_timeout = '5s';

create or replace function public.nex_enrol_stage_rules()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare paid numeric; n_all int; n_miss int; any_in boolean;
begin
  if pg_trigger_depth() > 1 then return new; end if;
  if coalesce(auth.role(), '') in ('', 'service_role') then return new; end if;
  if tg_op = 'UPDATE' and new.stage is not distinct from old.stage then return new; end if;
  -- ticks: the three document statuses say what is ticked, whoever picks them (2 Jan 2027). Read from the new row, because the course or care work can change in the same save.
  if new.stage in ('checklist_sent', 'incomplete_docs', 'docs_completed') then
    select count(*) filter (where need), count(*) filter (where need and not tick), coalesce(bool_or(tick), false) into n_all, n_miss, any_in
      from (select (t.only_if is null or (t.only_if = 'care_work' and new.care_work is true)) as need, exists (select 1 from public.nex_enrolment_docs d where d.enrolment_id = new.id and d.doc_type_id = t.id) as tick
              from public.nex_qualifications q join public.nex_doc_types t on t.group_key = q.doc_group and t.active where q.id = new.qualification_id) x;
    if n_all > 0 then
      new.stage := case when n_miss = 0 then 'docs_completed'
                        when new.stage = 'checklist_sent' and not any_in and not exists (select 1 from public.nex_enrolment_form_log l where l.student_id = new.student_id) then 'checklist_sent'
                        else 'incomplete_docs' end;
      return new;
    end if;
  end if;
  -- Incomplete docs while this enrolment is not paid: anyone may pick it (25 Dec 2026)
  if new.stage = 'incomplete_docs' and (tg_op = 'INSERT' or not public.nex_enrol_paid_stop(new.id)) then return new; end if;
  -- A lead (paid under $200) cannot go past Docs completed. Applies to everyone, hub admins included.
  -- Blended stays allowed: the app already offers it to leads (STAGE_LEAD_OK).
  if new.stage in ('processed', 'placement', 'certificate_issued', 'evershine', 'incomplete_docs') then
    select coalesce(paid_total, 0) into paid from public.nex_student_paid where student_id = new.student_id;
    if coalesce(paid, 0) < 200 then
      raise exception 'A lead can be at Checklist sent, Incomplete docs or Docs completed until they have paid $200 in total';
    end if;
  end if;
  if coalesce(public.is_current_user_yatra_admin(), false) then return new; end if;
  -- Incomplete docs picked in Payments. nex_pay_set_status sets nex.pay_set_status to "this transaction : this enrolment" just around its own update and clears it straight after.
  -- A browser cannot set it: the API only runs functions in the public schema (set_config is in pg_catalog, and no public function passes a setting name through), the only settings the API itself
  -- fills are request.*, and every request is its own transaction, so a value could not carry over to a later one either. It opens this one status and nothing else.
  if new.stage = 'incomplete_docs' and tg_op = 'UPDATE' and coalesce(current_setting('nex.pay_set_status', true), '') = txid_current()::text || ':' || new.id::text then return new; end if;
  if new.stage in ('incomplete_docs', 'placement') then
    raise exception 'Incomplete docs and Placement are set automatically (from the payment sheet and from placement batches)';
  end if;
  return new;
end $function$;

create or replace function public.nex_doc_first_in()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $fn$
begin
  begin
    update public.nex_enrolments e set stage = 'incomplete_docs'
      from public.nex_doc_types t, public.nex_qualifications q
     where e.id = new.enrolment_id and e.deleted_at is null and e.stage = 'checklist_sent'
       and t.id = new.doc_type_id and q.id = e.qualification_id and t.group_key = q.doc_group;
  exception when others then
    if coalesce(auth.role(), '') not in ('', 'service_role') then raise; end if;   -- the form ticking by itself: the tick is never lost because the status could not move (as in nex_docs_all_in)
  end;
  return null;
end $fn$;
revoke all on function public.nex_doc_first_in() from public, anon, authenticated;

create or replace function public.nex_doc_state_guard()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $fn$
begin
  perform pg_advisory_xact_lock(hashtextextended('nex_doc:' || new.enrolment_id || ':' || new.doc_type_id, 0));
  if new.created_by = 'Google Form'
     and exists (select 1 from public.nex_doc_problems p where p.enrolment_id = new.enrolment_id and p.doc_type_id = new.doc_type_id) then
    return null;   -- the form ticking by itself: keep the Problem until staff press Received
  end if;
  -- a person ticking USI number: only when a real one is saved (2 Jan 2027)
  if coalesce(auth.role(), '') not in ('', 'service_role')
     and exists (select 1 from public.nex_doc_types t where t.id = new.doc_type_id and t.name = 'USI number')
     and not exists (select 1 from public.nex_enrolment_docs d where d.enrolment_id = new.enrolment_id and d.doc_type_id = new.doc_type_id)
     and not exists (select 1 from public.nex_enrolments e join public.nex_student_details d on d.student_id = e.student_id where e.id = new.enrolment_id and public.nex_usi_ok(public.nex_usi_norm(d.usi))) then
    raise exception 'Type the student''s USI first. Refresh the page, then press Received on the USI.' using errcode = 'P0001';
  end if;
  return new;
end $fn$;
revoke all on function public.nex_doc_state_guard() from public, anon, authenticated;

create or replace function public.nex_usi_sync(p_student uuid) returns text language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v text; raw text; twin text; why text; good boolean := false; old text := current_setting('request.jwt.claims', true);
begin
  if p_student is null or not exists (select 1 from public.nex_students where id = p_student and deleted_at is null) then return 'no student'; end if;
  select public.nex_usi_norm(usi) into v from public.nex_student_details where student_id = p_student;
  if v is null then   -- only to say that it is wrong: a form is never a reason to tick what is not in the details
    select public.nex_usi_norm((regexp_match(r.row_text, '(?:^|\n)USI \(Unique Student Identifier\): ([^\n]*)'))[1]) into raw
      from public.nex_enrolment_form_rows r join public.nex_enrolment_form_log l on l.id = r.log_id where r.student_id = p_student order by l.created_at desc limit 1;
    if raw is not null and not public.nex_usi_ok(raw) then why := 'There is no real USI on their form. Ask the student for it, then type it in.'; end if;
  elsif not public.nex_usi_ok(v) then why := 'The USI looks wrong (typing mistake). Ask the student for it, then type it in again.';
  else
    select string_agg(s.student_no::text, ', ' order by s.student_no) into twin from public.nex_student_details d join public.nex_students s on s.id = d.student_id and s.deleted_at is null
     where d.usi is not null and public.nex_usi_norm(d.usi) = v and d.student_id <> p_student;
    if twin is not null then why := left('Another student has the same USI (student ' || twin || '). Check whose it is.', 300); else good := true; end if;
  end if;
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);   -- as nex_tick_enrolment_form does, so it is saved as the form's and not as the person who happened to press Save
  if good or why is null then
    delete from public.nex_doc_problems p using public.nex_enrolments e, public.nex_doc_types t where p.enrolment_id = e.id and p.doc_type_id = t.id and e.student_id = p_student and t.name = 'USI number' and p.created_by = 'Google Form';
  end if;
  if good then
    insert into public.nex_enrolment_docs(enrolment_id, doc_type_id, created_by)
    select e.id, t.id, 'Google Form' from public.nex_enrolments e join public.nex_qualifications q on q.id = e.qualification_id join public.nex_doc_types t on t.group_key = q.doc_group and t.name = 'USI number' and t.active
     where e.student_id = p_student and e.deleted_at is null
       and not exists (select 1 from public.nex_enrolment_docs d where d.enrolment_id = e.id and d.doc_type_id = t.id) and not exists (select 1 from public.nex_doc_problems p where p.enrolment_id = e.id and p.doc_type_id = t.id);
  else   -- its own tick goes when the USI is no longer good
    delete from public.nex_enrolment_docs d using public.nex_enrolments e, public.nex_doc_types t where d.enrolment_id = e.id and d.doc_type_id = t.id and e.student_id = p_student and t.name = 'USI number' and d.created_by = 'Google Form';
    if why is not null then
      update public.nex_doc_problems p set note = why from public.nex_enrolments e, public.nex_doc_types t where p.enrolment_id = e.id and p.doc_type_id = t.id and e.student_id = p_student and t.name = 'USI number' and p.created_by = 'Google Form' and p.note is distinct from why;
      insert into public.nex_doc_problems(enrolment_id, doc_type_id, note, created_by)
      select e.id, t.id, why, 'Google Form' from public.nex_enrolments e join public.nex_qualifications q on q.id = e.qualification_id join public.nex_doc_types t on t.group_key = q.doc_group and t.name = 'USI number' and t.active
       where e.student_id = p_student and e.deleted_at is null
         and not exists (select 1 from public.nex_enrolment_docs d where d.enrolment_id = e.id and d.doc_type_id = t.id) and not exists (select 1 from public.nex_doc_problems p where p.enrolment_id = e.id and p.doc_type_id = t.id);
    end if;
  end if;
  perform set_config('request.jwt.claims', coalesce(old, ''), true);
  return case when good then 'good' when why is null then 'none' else 'problem' end;
end $function$;
revoke all on function public.nex_usi_sync(uuid) from public, anon, authenticated;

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
  if e.stage = 'docs_completed' or (e.stage in ('hold', 'not_interested') and public.nex_docs_missing(e.id, false) = 0) then return jsonb_build_object('ok', false, 'reason', 'docs_completed'); end if;   -- every document is in: open the student and pick Docs completed, then the payment is followed up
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
        or exists (select 1 from public.nex_enrolment_docs d join public.nex_doc_types t on t.id = d.doc_type_id join public.nex_qualifications q on q.id = e.qualification_id and q.doc_group = t.group_key where d.enrolment_id = e.id)) then 'incomplete_docs'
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

-- once: the forms already in with no real USI, and a USI on its own at Checklist sent. What it changed is kept in nex_bak_ticks_20270102 (kind problem: the id of the warning; kind stage: the id of the enrolment).
create table if not exists public.nex_bak_ticks_20270102 (kind text, id uuid, saved_at timestamptz default now(), primary key (kind, id));
alter table public.nex_bak_ticks_20270102 enable row level security;
revoke all on public.nex_bak_ticks_20270102 from public, anon, authenticated;
create temp table zz_probs on commit drop as select id from public.nex_doc_problems;
do $o$ declare x uuid; begin
  for x in select distinct r.student_id from public.nex_enrolment_form_rows r join public.nex_students s on s.id = r.student_id and s.deleted_at is null
            where not exists (select 1 from public.nex_student_details d where d.student_id = r.student_id and d.usi is not null) loop perform public.nex_usi_sync(x); end loop;
end $o$;
insert into public.nex_bak_ticks_20270102 (kind, id) select 'problem', p.id from public.nex_doc_problems p where not exists (select 1 from zz_probs z where z.id = p.id) on conflict do nothing;
with m as (
  insert into public.nex_bak_ticks_20270102 (kind, id)
  select 'stage', e.id from public.nex_enrolments e join public.nex_qualifications q on q.id = e.qualification_id and q.doc_group is not null
   where e.deleted_at is null and e.stage = 'checklist_sent' and public.nex_docs_missing(e.id, false) > 0
     and exists (select 1 from public.nex_enrolment_docs d join public.nex_doc_types t on t.id = d.doc_type_id and t.group_key = q.doc_group and t.active where d.enrolment_id = e.id)
  on conflict do nothing returning id)
update public.nex_enrolments e set stage = 'incomplete_docs' from m where m.id = e.id and e.stage = 'checklist_sent';
commit;
