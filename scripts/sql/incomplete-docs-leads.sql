-- APPLIED to the live project 25 Dec 2026 (24 enrolments moved). Safe to run again. Asked by Sanny 25 Dec 2026: a lead who has sent some documents is an easier lead than one who has sent none, so it gets its own status.
-- 1. Incomplete docs can be picked by any staff member while an enrolment is not paid. For a paid enrolment nothing changes: Payments sets it (Processing, Accounts and admins).
-- 2. Incomplete docs no longer stops the lead follow-ups. A paid or booked enrolment is still stopped by its own rules.
-- 3. The first real document marked received moves an unpaid enrolment from Checklist sent to Incomplete docs. The enrolment form and the USI alone do not count: the Google Form ticks those by itself.
--    Only from Checklist sent, never back, never to Docs completed. Placement documents do not count.
-- 4. Those already in that place are moved once (the ones with every document in are left for staff to check).
-- ROLLBACK: drop trigger t_doc_first_in on public.nex_enrolment_docs; drop function public.nex_doc_first_in(); then run nex_enrol_stopped from followup-per-enrolment.sql and nex_enrol_stage_rules from shared-status-1-logic.sql.

create or replace function public.nex_enrol_stage_rules()
 returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare paid numeric;
begin
  if pg_trigger_depth() > 1 then return new; end if;
  if coalesce(auth.role(), '') in ('', 'service_role') then return new; end if;
  if tg_op = 'UPDATE' and new.stage is not distinct from old.stage then return new; end if;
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

-- KEEP IN STEP: the stage list must be the same as FU_STAGE_OFF in pipeline/pl-students.js (scripts/test-followups.mjs checks it).
create or replace function public.nex_enrol_stopped(p_enrolment uuid)
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp'
as $fn$
  select coalesce((
    select e.deleted_at is not null
        or coalesce(e.stage in ('hold', 'not_interested', 'docs_completed', 'processed', 'placement', 'certificate_issued', 'blended', 'issue'), false)
        or public.nex_enrol_paid_stop(e.id)
        or public.nex_enrol_booked(e.id)
      from public.nex_enrolments e where e.id = p_enrolment), true);
$fn$;

create or replace function public.nex_doc_first_in()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $fn$
begin
  update public.nex_enrolments e set stage = 'incomplete_docs'
    from public.nex_doc_types t, public.nex_qualifications q
   where e.id = new.enrolment_id and e.deleted_at is null and e.stage = 'checklist_sent'
     and t.id = new.doc_type_id and q.id = e.qualification_id and t.group_key = q.doc_group
     and t.name !~* '^\s*((completed )?enrolment form|usi\M)'
     and not public.nex_enrol_paid_stop(e.id);
  return null;
end $fn$;
revoke all on function public.nex_doc_first_in() from public, anon, authenticated;
drop trigger if exists t_doc_first_in on public.nex_enrolment_docs;
create trigger t_doc_first_in after insert on public.nex_enrolment_docs for each row execute function public.nex_doc_first_in();

-- the ones already there
update public.nex_enrolments x set stage = 'incomplete_docs'
  from (select e.id from public.nex_enrolments e join public.nex_students s on s.id = e.student_id and s.deleted_at is null
          join public.nex_qualifications q on q.id = e.qualification_id join public.nex_doc_types t on t.group_key = q.doc_group and t.active
          left join public.nex_enrolment_docs d on d.enrolment_id = e.id and d.doc_type_id = t.id
         where e.deleted_at is null and e.stage = 'checklist_sent' and not public.nex_enrol_paid_stop(e.id)
         group by e.id
        having bool_or(d.id is not null and t.name !~* '^\s*((completed )?enrolment form|usi\M)')
           and bool_or(d.id is null and (t.only_if is null or e.care_work is true))) m
 where x.id = m.id and x.stage = 'checklist_sent';
