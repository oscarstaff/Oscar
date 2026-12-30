-- APPLIED on Sydney 22 Dec 2026, 9:45 pm. One transaction, safe to run twice. It replaces functions that every payment and enrolment save uses, so run it after closing (19:30 to 8:00 Sydney).
-- ONE SHARED STATUS (Dec 2026): nex_enrolments.stage is the only status. The student page and every Payments list show it. nex_payment_queue.queue_status keeps only the payment tags.
-- RELEASE ORDER:
--   1. THE PAGE FIRST (v303). Until this file is in, it shows the status as a plain word and keeps the old queue list, so nobody loses anything.
--   2. THIS FILE, after closing the same evening. Open pages notice within a few minutes and offer the list by themselves. (Not the other way round: an older page would not know the new rules or the new words.)
--   3. shared-status-2-retire.sql, a day or two later.
--   Before step 2 a PERSON goes through the lists in shared-status-0-read-only.sql. This file corrects none of them.
-- NO student row is changed by running this. Documents never change the status.
--
-- WHAT IT DOES
--   1. Options: 'checklist_sent' reads "Checklist sent; docs N/R"; a new enrolment status 'evershine'.
--   2. nex_pay_set_status(p_items, p_stage): how Payments changes the status. Processing, Accounts and admins; never a view-only account; only while Yatra is open. nex_pay_status_ready(): is this file in?
--   3. nex_enrol_stage_rules: Incomplete docs may come from the function above (nobody else's rules change), and Evershine and Incomplete docs need $200 paid, for everyone.
--   4. nex_queue_app_processed: an application marked Processed moves the status at once from blank, Docs completed or Evershine. At Checklist sent or Incomplete docs the status stays.
--   5. nex_enrol_docs_processed (new): the status moves to Processed by itself when it later becomes Docs completed.
--   6. nex_queue_stage_sync: a one-way bridge for tabs opened before v303, which still pick Issues, No docs or Evershine in the queue.
--   7. nex_plc_of: a class booking with placement plan No saves Placement status No (confirmed_no_plc), not Not decided.
-- FOLLOW-UPS are not touched: nex_close_cycle_on_docs and nex_fu_on_enrol_changed still run for the step to Docs completed itself, because the new trigger's name sorts last.
--   Evershine is not in nex_enrol_stopped, so it does not stop a lead's follow-ups by itself.
--
-- VERIFY (read only):
--   select kind, name from public.zz_shared_status_fn_bak order by 1, 2;                                                       -- 4 functions and their triggers
--   select key, label, active from public.nex_status_options where context = 'enrolment' order by position;                    -- the new label, and evershine
--   select has_function_privilege('anon', 'public.nex_pay_set_status(jsonb,text)', 'execute'), has_function_privilege('authenticated', 'public.nex_pay_set_status(jsonb,text)', 'execute');   -- false, true
--   select tgname from pg_trigger where tgname = 'zz_enrol_docs_processed' and not tgisinternal;                               -- one row
-- UNDO: shared-status-rollback.sql

begin;
set local lock_timeout = '5s';

-- ---------- stop here if the live project is not what this was written from ----------
do $$
declare r record; c text; body text; again boolean := to_regclass('public.zz_shared_status_fn_bak') is not null;
begin
  if to_regclass('public.nex_student_paid') is null or to_regprocedure('public.nex_open()') is null or to_regprocedure('public.nex_team_ok(text[])') is null or to_regprocedure('public.nex_view_only()') is null then
    raise exception 'A table or function this needs is missing. Nothing was changed.';
  end if;
  -- first run: only the body this was written from. A second run (the backup is there): that one, or the one this file writes. Anything else is somebody's later change, and stops here.
  for r in select * from (values
    ('nex_enrol_stage_rules', '8b48e08c82305d1b8e97204d61a42907', '95b317be4aca5a1bcfd4b1c4bbf6bdad'),
    ('nex_plc_of', '7915ba61def170f87a9a0cc654abd195', 'c93fad808cb070e40d25f7ad514a1a75'),
    ('nex_queue_app_processed', 'f1804df06b03e348c301a3e5e1a77f97', '255e821ed5e00cb0617c028a9a2e4176'),
    ('nex_queue_stage_sync', 'a58e45064ecfb80154a80165f75b5e43', '4f3ccb3e2ef07c9ce18d514858f6303c')) x(fn, was, own) loop
    select md5(p.prosrc) into body from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = r.fn;
    if body is null or not (body = r.was or (again and body = r.own)) then
      raise exception '% has changed since this file was written. Read the live body again first. Nothing was changed.', r.fn;
    end if;
  end loop;
  select conname into c from pg_constraint where conrelid = 'public.nex_enrolments'::regclass and contype = 'c' and pg_get_constraintdef(oid) ~ '\mstage\M' and pg_get_constraintdef(oid) !~ 'evershine' limit 1;
  if c is not null then raise exception 'The check % on nex_enrolments does not allow the status evershine. Nothing was changed.', c; end if;
end $$;

-- ---------- 0. backups, taken on the first run only ----------
create table if not exists public.zz_shared_status_fn_bak (kind text not null, name text not null, def text not null, saved_at timestamptz not null default now(), primary key (kind, name));
create table if not exists public.zz_shared_status_opt_bak (context text not null, key text not null, existed boolean not null, label text, active boolean, saved_at timestamptz not null default now(), primary key (context, key));
alter table public.zz_shared_status_fn_bak enable row level security;
alter table public.zz_shared_status_opt_bak enable row level security;
revoke all on public.zz_shared_status_fn_bak, public.zz_shared_status_opt_bak from public, anon, authenticated, service_role;

insert into public.zz_shared_status_fn_bak (kind, name, def)
select 'function', p.proname, pg_get_functiondef(p.oid) from pg_proc p
 where p.pronamespace = 'public'::regnamespace and p.proname in ('nex_enrol_stage_rules', 'nex_plc_of', 'nex_queue_app_processed', 'nex_queue_stage_sync')
on conflict do nothing;
insert into public.zz_shared_status_fn_bak (kind, name, def)
select 'trigger', t.tgname || ' on ' || t.tgrelid::regclass, pg_get_triggerdef(t.oid) from pg_trigger t join pg_proc p on p.oid = t.tgfoid
 where not t.tgisinternal and p.pronamespace = 'public'::regnamespace and p.proname in ('nex_enrol_stage_rules', 'nex_queue_app_processed', 'nex_queue_stage_sync')
on conflict do nothing;
insert into public.zz_shared_status_opt_bak (context, key, existed, label, active)
select x.context, x.key, o.key is not null, o.label, o.active
  from (values ('enrolment', 'checklist_sent'), ('enrolment', 'evershine')) x(context, key) left join public.nex_status_options o on o.context = x.context and o.key = x.key
on conflict do nothing;

-- ---------- 1. options ----------
update public.nex_status_options set label = 'Checklist sent; docs N/R' where context = 'enrolment' and key = 'checklist_sent' and label is distinct from 'Checklist sent; docs N/R';
update public.nex_status_options set active = true where context = 'enrolment' and key = 'evershine' and not active;
insert into public.nex_status_options (context, key, label, position, meaning, is_closed, active)
select 'enrolment', 'evershine', 'Evershine', coalesce(max(position), 0) + 1, 'The Evershine team is looking after this student. Lead follow-ups carry on.', false, true
  from public.nex_status_options where context = 'enrolment'
having not exists (select 1 from public.nex_status_options where context = 'enrolment' and key = 'evershine');

-- ---------- 3. the stage rules: the live body, with the two lines marked NEW ----------
create or replace function public.nex_enrol_stage_rules()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare paid numeric;
begin
  if pg_trigger_depth() > 1 then return new; end if;
  if coalesce(auth.role(), '') in ('', 'service_role') then return new; end if;
  if tg_op = 'UPDATE' and new.stage is not distinct from old.stage then return new; end if;
  -- A lead (paid under $200) cannot go past Docs completed. Applies to everyone, hub admins included.
  -- Blended stays allowed: the app already offers it to leads (STAGE_LEAD_OK).
  if new.stage in ('processed', 'placement', 'certificate_issued', 'evershine', 'incomplete_docs') then   -- NEW: evershine and incomplete_docs
    select coalesce(paid_total, 0) into paid from public.nex_student_paid where student_id = new.student_id;
    if coalesce(paid, 0) < 200 then
      raise exception 'A lead can be at Checklist sent or Docs completed until they have paid $200 in total';
    end if;
  end if;
  if coalesce(public.is_current_user_yatra_admin(), false) then return new; end if;
  -- NEW: Incomplete docs picked in Payments. nex_pay_set_status sets nex.pay_set_status to "this transaction : this enrolment" just around its own update and clears it straight after.
  -- A browser cannot set it: the API only runs functions in the public schema (set_config is in pg_catalog, and no public function passes a setting name through), the only settings the API itself
  -- fills are request.*, and every request is its own transaction, so a value could not carry over to a later one either. It opens this one status and nothing else.
  if new.stage = 'incomplete_docs' and tg_op = 'UPDATE' and coalesce(current_setting('nex.pay_set_status', true), '') = txid_current()::text || ':' || new.id::text then return new; end if;
  if new.stage in ('incomplete_docs', 'placement') then
    raise exception 'Incomplete docs and Placement are set automatically (from the payment sheet and from placement batches)';
  end if;
  return new;
end $function$;

-- ---------- 2. how Payments changes the status ----------
-- p_items: [{ "id": enrolment id, "from": the status the person saw, or null }], up to 200. p_stage: one of the four Payments may set.
-- Returns one { id, ok, changed, stage, reason } per enrolment. stage is read back after every trigger has run, so a move to Docs completed can answer "processed".
-- One that cannot be changed is skipped with a plain reason; the others still go through.
create or replace function public.nex_pay_set_status(p_items jsonb, p_stage text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare it record; e record; res jsonb := '[]'::jsonb; why text; did boolean; fin text; paid numeric;
        picks constant text[] := array['checklist_sent', 'incomplete_docs', 'docs_completed', 'evershine'];
begin
  if auth.uid() is null or coalesce(public.nex_view_only(), false) then raise exception 'This account cannot change payments.' using errcode = '42501'; end if;
  if not coalesce(public.nex_open(), false) then raise exception 'Yatra is closed, or this account cannot open it.' using errcode = '42501'; end if;
  if not coalesce(public.nex_team_ok(array['Processing', 'Accounts']), false) then
    raise exception 'Only the Processing and Accounts teams can change the status from Payments.' using errcode = '42501';
  end if;
  if p_stage is null or not p_stage = any (picks) or not exists (select 1 from public.nex_status_options o where o.context = 'enrolment' and o.key = p_stage and o.active) then
    raise exception 'That status cannot be picked in Payments. Refresh the page.' using errcode = '22023';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then raise exception 'Nothing was picked to change.' using errcode = '22023'; end if;
  if jsonb_array_length(p_items) > 200 then raise exception 'Change up to 200 at a time.' using errcode = '22023'; end if;

  -- Two people's bulk changes must not block each other for good. Every enrolment is locked first, always in id order, before anything is changed. Then they are changed student by student,
  -- because each change also refreshes that student's lead summary: two lists with different enrolments of the same students would otherwise meet there.
  perform 1 from public.nex_enrolments n
    where n.id in (select (x ->> 'id')::uuid from jsonb_array_elements(p_items) x where x ->> 'id' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')
    order by n.id for update;
  for it in select i.id, i.was from (select distinct on (lower(x ->> 'id')) lower(x ->> 'id') as id, x ->> 'from' as was from jsonb_array_elements(p_items) x order by lower(x ->> 'id')) i
             left join public.nex_enrolments n on n.id::text = i.id order by n.student_id, n.id, i.id loop
    why := null; did := false; fin := null;
    begin
      if it.id is null or it.id !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
        why := 'That enrolment is not there any more.';
      else
        select n.id, n.student_id, n.stage, n.deleted_at into e from public.nex_enrolments n where n.id = it.id::uuid;   -- locked above
        if not found then
          why := 'That enrolment is not there any more.';
        else
          fin := e.stage;
          select coalesce(max(sp.paid_total), 0) into paid from public.nex_student_paid sp where sp.student_id = e.student_id;
          if e.deleted_at is not null or not exists (select 1 from public.nex_students s where s.id = e.student_id and s.deleted_at is null) then
            why := 'It has been archived.';
          elsif not exists (select 1 from public.nex_payments p where p.enrolment_id = e.id and p.student_id = e.student_id and p.voided_at is null and p.verify_status is distinct from 'rejected') then
            why := 'It has no payment, so its status is changed on the student page.';
          elsif e.stage is not distinct from p_stage then
            null;   -- already there: nothing to do, and nothing to complain about
          elsif e.stage is distinct from it.was then
            why := 'Someone else has just changed it. Check the status, then try again.';
          elsif e.stage is not null and not e.stage = any (picks || 'processed'::text) then
            why := 'It is at ' || coalesce((select o.label from public.nex_status_options o where o.context = 'enrolment' and o.key = e.stage), replace(e.stage, '_', ' ')) || ', which is not changed from Payments.';
          elsif p_stage in ('incomplete_docs', 'evershine') and paid < 200 then
            why := 'The student has not paid $200 yet.';
          else
            perform set_config('nex.pay_set_status', txid_current()::text || ':' || e.id::text, true);
            update public.nex_enrolments set stage = p_stage where id = e.id;
            perform set_config('nex.pay_set_status', '', true);
            select n.stage into fin from public.nex_enrolments n where n.id = e.id;
            did := true;
          end if;
        end if;
      end if;
    exception
      when raise_exception then perform set_config('nex.pay_set_status', '', true); did := false; why := sqlerrm;   -- one of Yatra's own rules, already in plain words
      when others then perform set_config('nex.pay_set_status', '', true); did := false; why := 'It did not save. Try again.';
    end;
    res := res || jsonb_build_object('id', it.id, 'ok', why is null, 'changed', did, 'stage', fin, 'reason', why);
  end loop;
  return res;
end $function$;
revoke all on function public.nex_pay_set_status(jsonb, text) from public, anon, service_role;
grant execute on function public.nex_pay_set_status(jsonb, text) to authenticated;

create or replace function public.nex_pay_status_ready()
 returns boolean
 language sql
 stable security definer
 set search_path to 'public', 'pg_temp'
as $function$
  select exists (select 1 from public.nex_status_options where context = 'enrolment' and key = 'evershine' and active)
$function$;
revoke all on function public.nex_pay_status_ready() from public, anon, service_role;
grant execute on function public.nex_pay_status_ready() to authenticated;

-- ---------- 4. the application is marked Processed ----------
create or replace function public.nex_queue_app_processed()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare sid uuid; cur text; paid numeric;
begin
  if new.processing_step is distinct from 'processed' or new.enrolment_id is null then return new; end if;
  if tg_op = 'UPDATE' and old.processing_step is not distinct from 'processed' and old.enrolment_id is not distinct from new.enrolment_id then return new; end if;
  -- the row is held until this save ends, so a move to Docs completed saved at the same moment cannot be missed by both sides
  select e.student_id, e.stage into sid, cur from public.nex_enrolments e where e.id = new.enrolment_id and e.deleted_at is null for no key update;
  if sid is null then return new; end if;
  -- the payment must be confirmed, not voided, and the same student's (a queue row cannot move someone else's application)
  if not exists (select 1 from public.nex_payments p where p.id = new.payment_id and p.student_id = sid and p.verify_status = 'confirmed' and p.voided_at is null) then return new; end if;
  if cur is not null and cur not in ('docs_completed', 'evershine') then return new; end if;   -- Checklist sent and Incomplete docs wait for Docs completed (nex_enrol_docs_processed)
  select coalesce(paid_total, 0) into paid from public.nex_student_paid where student_id = sid;
  if coalesce(paid, 0) < 200 then return new; end if;
  update public.nex_enrolments set stage = 'processed'
   where id = new.enrolment_id and deleted_at is null and (stage is null or stage in ('docs_completed', 'evershine'));
  return new;
end $function$;

-- ---------- 5. the documents are completed after the application was marked Processed ----------
-- Not when it comes from Processed (someone stepped it back by hand, and that stays) nor from Placement (nex_placement_stage_revert) or the closed statuses.
-- The name sorts after t_close_cycle_on_docs, t_fu_enrolment_changed and t_status: those see Docs completed first, close the open lead follow-ups as today, and the history keeps both steps.
create or replace function public.nex_enrol_docs_processed()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare paid numeric; was text := coalesce(current_setting('nex.sibling_run', true), '');
begin
  if new.stage is distinct from 'docs_completed' or new.deleted_at is not null or old.stage is not distinct from new.stage then return null; end if;
  if old.stage is not null and old.stage not in ('checklist_sent', 'incomplete_docs', 'evershine', 'hold') then return null; end if;
  if not exists (select 1 from public.nex_payment_queue q join public.nex_payments p on p.id = q.payment_id
                  where q.enrolment_id = new.id and q.processing_step = 'processed' and p.student_id = new.student_id and p.verify_status = 'confirmed' and p.voided_at is null) then return null; end if;
  select coalesce(paid_total, 0) into paid from public.nex_student_paid where student_id = new.student_id;
  if coalesce(paid, 0) < 200 then return null; end if;
  -- 30 Dec 2026: only the status moves. Without this, nex_enrol_status_processed also marked every other payment of the enrolment Processed, so a new instalment waiting in Drafts left the list when a document was ticked.
  perform set_config('nex.sibling_run', 'on', true);
  update public.nex_enrolments set stage = 'processed' where id = new.id and deleted_at is null and stage = 'docs_completed';
  perform set_config('nex.sibling_run', was, true);
  return null;
end $function$;
revoke all on function public.nex_enrol_docs_processed() from public, anon, authenticated, service_role;
drop trigger if exists zz_enrol_docs_processed on public.nex_enrolments;
create trigger zz_enrol_docs_processed after update of stage on public.nex_enrolments
  for each row when (new.stage = 'docs_completed' and old.stage is distinct from new.stage) execute function public.nex_enrol_docs_processed();

-- ---------- 6. the bridge for older open tabs: queue -> status, one way ----------
-- Only a person's own change of the queue status counts. Payment tags, Others and clearing the value do nothing, and Issues being cleared no longer completes the documents.
create or replace function public.nex_queue_stage_sync()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare cur text; sid uuid; paid numeric; want text;
begin
  if new.enrolment_id is null then return new; end if;
  if tg_op = 'UPDATE' and new.queue_status is not distinct from old.queue_status then return new; end if;
  -- anyone with Yatra access may ADD a queue row (a payment they record joins the queue), and nex_pay_guard only watches changes. So a signed-in person outside Processing and Accounts moves nothing by adding one.
  if tg_op = 'INSERT' and coalesce(auth.role(), '') = 'authenticated' and not coalesce(public.nex_team_ok(array['Processing', 'Accounts']), false) then return new; end if;
  want := case new.queue_status when 'issues' then 'incomplete_docs' when 'no_docs' then 'checklist_sent' when 'evershine' then 'evershine' end;
  if want is null then return new; end if;
  if coalesce(current_setting('nex.pay_move', true), '') = txid_current()::text then return new; end if;   -- a payment move or its undo puts an old value back: nobody picked it
  select e.stage, e.student_id into cur, sid from public.nex_enrolments e where e.id = new.enrolment_id and e.deleted_at is null;
  if sid is null or cur is not distinct from want then return new; end if;
  if cur is not null and cur not in ('checklist_sent', 'incomplete_docs', 'docs_completed', 'evershine') then return new; end if;
  select coalesce(paid_total, 0) into paid from public.nex_student_paid where student_id = sid;
  if coalesce(paid, 0) < 200 then return new; end if;
  update public.nex_enrolments set stage = want where id = new.enrolment_id and deleted_at is null and stage is not distinct from cur;
  return new;
end $function$;

-- ---------- 7. placement plan No is Placement status No ----------
create or replace function public.nex_plc_of(pp text)
 returns text
 language sql
 immutable
 set search_path to 'public', 'pg_temp'
as $function$ select case pp when 'no' then 'confirmed_no_plc' when 'done' then 'plc_done' else 'plc_interested' end $function$;

notify pgrst, 'reload schema';
commit;
