-- The live function bodies read on 22 Dec 2026, unchanged, for run-shared-status.sh (THROWAWAY Postgres only). Never run this on the live project.
CREATE OR REPLACE FUNCTION public.nex_team_ok(p_teams text[])
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select public.nex_admin_ok()
      or (not public.nex_view_only()
          and exists (select 1 from public.staff_credentials c
                       where c.auth_uid = auth.uid()
                         and lower(c.team) in (select lower(t) from unnest(p_teams) t)))
$function$;

CREATE OR REPLACE FUNCTION public.nex_status_log()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  ctx text := tg_argv[0];
  col text := tg_argv[1];
  old_v text;
  new_v text := to_jsonb(new)->>col;
begin
  if tg_op = 'UPDATE' then old_v := to_jsonb(old)->>col; end if;
  if tg_op = 'INSERT' or old_v is distinct from new_v then
    insert into public.nex_status_history(context, entity_table, entity_id, from_status, to_status, changed_by)
      values (ctx, tg_table_name, (to_jsonb(new)->>'id')::uuid, old_v, new_v, public.current_staff_name());
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.nex_close_cycle_on_docs()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.stage = 'docs_completed' and new.deleted_at is null and (tg_op = 'INSERT' or old.stage is distinct from new.stage) then
    update nex_followups set done_at = now(), done_by = 'Nex (docs completed)'
     where student_id = new.student_id and enrolment_id = new.id and kind = 'lead_cycle' and done_at is null;
  end if;
  return null;
end $function$;

CREATE OR REPLACE FUNCTION public.nex_enrol_stage_rules()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare paid numeric;
begin
  if pg_trigger_depth() > 1 then return new; end if;
  if coalesce(auth.role(), '') in ('', 'service_role') then return new; end if;
  if tg_op = 'UPDATE' and new.stage is not distinct from old.stage then return new; end if;
  -- A lead (paid under $200) cannot go past Docs completed. Applies to everyone, hub admins included.
  -- Blended stays allowed: the app already offers it to leads (STAGE_LEAD_OK).
  if new.stage in ('processed', 'placement', 'certificate_issued') then
    select coalesce(paid_total, 0) into paid from public.nex_student_paid where student_id = new.student_id;
    if coalesce(paid, 0) < 200 then
      raise exception 'A lead can be at Checklist sent or Docs completed until they have paid $200 in total';
    end if;
  end if;
  if coalesce(public.is_current_user_yatra_admin(), false) then return new; end if;
  if new.stage in ('incomplete_docs', 'placement') then
    raise exception 'Incomplete docs and Placement are set automatically (from the payment sheet and from placement batches)';
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.nex_enrol_stopped(p_enrolment uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce((
    select e.deleted_at is not null
        or coalesce(e.stage in ('hold', 'not_interested', 'docs_completed', 'processed', 'incomplete_docs', 'placement', 'certificate_issued', 'blended', 'issue'), false)
        or public.nex_enrol_paid_stop(e.id)
        or public.nex_enrol_booked(e.id)
      from public.nex_enrolments e where e.id = p_enrolment), true);
$function$;

CREATE OR REPLACE FUNCTION public.nex_fu_on_enrol_changed()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if new.student_id is null or new.deleted_at is not null or not coalesce(public.yatra_lock_ok(), false) then return null; end if;
  if new.qualification_id is distinct from old.qualification_id then perform public.nex_fu_recheck(new.id); end if;
  perform public.nex_lead_fu_refresh(new.student_id);
  return null;
end $function$;

CREATE OR REPLACE FUNCTION public.nex_fu_recheck(p_enrolment uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare why text;
begin
  if not exists (select 1 from public.nex_followups where enrolment_id = p_enrolment and kind = 'lead_cycle' and done_at is null) then return; end if;
  why := case when public.nex_enrol_paid_stop(p_enrolment) then 'Nex (now a student)' when public.nex_enrol_booked(p_enrolment) then 'Nex (class booked)'
              when exists (select 1 from public.nex_enrolments where id = p_enrolment and stage = 'docs_completed') then 'Nex (docs completed)' end;
  if why is null then return; end if;
  update public.nex_followups set done_at = now(), done_by = why where enrolment_id = p_enrolment and kind = 'lead_cycle' and done_at is null and not public.nex_fu_is_payment(note);
end $function$;

CREATE OR REPLACE FUNCTION public.nex_pay_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if public.nex_team_ok(array['Processing','Accounts']) then return new; end if;
  if tg_op = 'INSERT' then return new; end if;
  if tg_op = 'UPDATE' and coalesce(current_setting('nex.plc_sync', true), '') = 'on'
     and (to_jsonb(new) - 'placement_status' - 'updated_at' - 'updated_by') = (to_jsonb(old) - 'placement_status' - 'updated_at' - 'updated_by') then
    return new;
  end if;
  raise exception 'Only the Processing and Accounts teams can change payments';
end $function$;

CREATE OR REPLACE FUNCTION public.nex_placement_stage_revert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  eid uuid := old.enrolment_id;
  off text[] := array['withdrawn','cancelled','denied','not_accommodated','rejected'];
  was_live boolean := old.batch_id is not null and coalesce(old.status, '') <> all (off);
  now_live boolean := false;
  prev text;
begin
  if tg_op = 'UPDATE' then
    now_live := new.batch_id is not null and coalesce(new.status, '') <> all (off) and new.enrolment_id is not distinct from old.enrolment_id;
  end if;
  if not was_live or now_live then return coalesce(new, old); end if;

  -- another live batch placement for the same enrolment keeps it at 'placement'
  if exists (select 1 from public.nex_placements p
              where p.enrolment_id = eid and p.id <> old.id and p.batch_id is not null and coalesce(p.status, '') <> all (off)) then
    return coalesce(new, old);
  end if;

  select h.from_status into prev from public.nex_status_history h
   where h.context = 'enrolment' and h.entity_id = eid and h.to_status = 'placement'
   order by h.changed_at desc, h.id desc limit 1;
  if prev is null or prev = 'placement' then prev := 'docs_completed'; end if;

  update public.nex_enrolments set stage = prev
   where id = eid and deleted_at is null and stage = 'placement';
  return coalesce(new, old);
end
$function$;

CREATE OR REPLACE FUNCTION public.nex_placement_stage_sync()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if new.batch_id is null then return new; end if;
  update public.nex_enrolments set stage = 'placement'
   where id = new.enrolment_id and deleted_at is null
     and stage is distinct from 'placement' and coalesce(stage, '') not in ('certificate_issued', 'hold', 'blended');
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.nex_plc_off(p_queue text, p_plc text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce(p_plc in ('plc_nyc','confirmed_no_plc','plc_not_required'), false)
$function$;

CREATE OR REPLACE FUNCTION public.nex_plc_off_enrol(p_enrol uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce((select public.nex_plc_off(q.queue_status, q.placement_status) from public.nex_payment_queue q
                    where q.enrolment_id = p_enrol order by q.updated_at desc nulls last, q.created_at desc limit 1), false)
$function$;

CREATE OR REPLACE FUNCTION public.nex_plc_of(pp text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$ select case pp when 'no' then 'plc_nyc' when 'done' then 'plc_done' else 'plc_interested' end $function$;

CREATE OR REPLACE FUNCTION public.nex_plc_back_on()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare sid uuid; bid uuid;
begin
  if coalesce(current_setting('nex.plc_back', true), '') = 'on' then return new; end if;
  if new.enrolment_id is null then return new; end if;
  if not (public.nex_plc_off(old.queue_status, old.placement_status) and not public.nex_plc_off(new.queue_status, new.placement_status)) then return new; end if;
  if public.nex_plc_off_enrol(new.enrolment_id) then return new; end if;
  select e.student_id into sid from public.nex_enrolments e where e.id = new.enrolment_id;
  select b.id into bid from public.nex_class_bookings b join public.nex_class_sessions s on s.id = b.session_id and s.kind <> 'renewal'
   where b.status not in ('no_show','cancelled','rescheduled')
     and (b.enrolment_id = new.enrolment_id or (b.enrolment_id is null and b.student_id = sid))
   order by b.created_at desc limit 1;
  if bid is null then return new; end if;
  perform set_config('nex.plc_back', 'on', true);
  perform set_config('nex.flag_bypass', 'on', true);
  update public.nex_class_bookings set placement_plan = 'yes' where id = bid and placement_plan is distinct from 'yes';
  delete from public.nex_placement_doc_mail where booking_id = bid and status = 'skipped';
  perform set_config('nex.flag_bypass', 'off', true);
  perform set_config('nex.plc_back', 'off', true);
  return new;
exception when others then
  perform set_config('nex.flag_bypass', 'off', true); perform set_config('nex.plc_back', 'off', true);
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.nex_plc_sync_booking()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare want text;
begin
  if new.status in ('no_show','cancelled','rescheduled') then return new; end if;
  if tg_op = 'UPDATE' and new.placement_plan is not distinct from old.placement_plan then return new; end if;
  if not exists (select 1 from public.nex_class_sessions s where s.id = new.session_id and s.kind <> 'renewal') then return new; end if;
  want := public.nex_plc_of(new.placement_plan);
  perform set_config('nex.plc_sync', 'on', true);
  update public.nex_payment_queue q set placement_status = want
   where q.placement_status is distinct from want
     and q.enrolment_id in (select e.id from public.nex_enrolments e
                             where e.deleted_at is null
                               and ((new.enrolment_id is not null and e.id = new.enrolment_id)
                                 or (new.enrolment_id is null and e.student_id = new.student_id)));
  perform set_config('nex.plc_sync', 'off', true);
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.nex_queue_app_processed()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare sid uuid; cur text; paid numeric;
begin
  if new.processing_step is distinct from 'processed' or new.enrolment_id is null then return new; end if;
  if new.queue_status is not distinct from 'issues' then return new; end if;   -- documents still have issues: the application stays at Incomplete docs
  if tg_op = 'UPDATE' and old.processing_step is not distinct from 'processed' and old.enrolment_id is not distinct from new.enrolment_id then return new; end if;
  select e.student_id, e.stage into sid, cur from public.nex_enrolments e where e.id = new.enrolment_id and e.deleted_at is null;
  if sid is null then return new; end if;
  -- the payment must be confirmed, not voided, and the same student's (a queue row cannot move someone else's application)
  if not exists (select 1 from public.nex_payments p where p.id = new.payment_id and p.student_id = sid and p.verify_status = 'confirmed' and p.voided_at is null) then return new; end if;
  if cur is not null and cur not in ('checklist_sent', 'incomplete_docs', 'docs_completed') then return new; end if;
  select coalesce(paid_total, 0) into paid from public.nex_student_paid where student_id = sid;
  if coalesce(paid, 0) < 200 then return new; end if;
  update public.nex_enrolments set stage = 'processed'
   where id = new.enrolment_id and deleted_at is null and (stage is null or stage in ('checklist_sent', 'incomplete_docs', 'docs_completed'));
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.nex_queue_sibling_processed()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if new.processing_step is distinct from 'processed' or old.processing_step is not distinct from 'processed' then return new; end if;
  if new.enrolment_id is null then return new; end if;
  if coalesce(current_setting('nex.sibling_run', true), '') = 'on' then return new; end if;
  perform set_config('nex.sibling_run', 'on', true);
  update public.nex_payment_queue q set processing_step = 'processed', updated_by = 'Auto: application processed'
   where q.enrolment_id = new.enrolment_id and q.id <> new.id
     and q.processing_step in ('draft_not_made', 'draft_made', 'ready_to_process')
     and exists (select 1 from public.nex_payments p where p.id = q.payment_id and p.verify_status = 'confirmed');
  perform set_config('nex.sibling_run', 'off', true);
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public.nex_queue_stage_sync()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare cur text; sid uuid; paid numeric;
begin
  if new.enrolment_id is null then return new; end if;
  select e.stage, e.student_id into cur, sid from public.nex_enrolments e where e.id = new.enrolment_id and e.deleted_at is null;
  if sid is null then return new; end if;
  select coalesce(paid_total, 0) into paid from public.nex_student_paid where student_id = sid;
  if coalesce(paid, 0) < 200 then return new; end if;
  if new.queue_status = 'issues' then
    if cur is null or cur in ('checklist_sent', 'docs_completed') then
      update public.nex_enrolments set stage = 'incomplete_docs' where id = new.enrolment_id;
    end if;
  elsif tg_op = 'UPDATE' and old.queue_status = 'issues' and cur = 'incomplete_docs' then
    if not exists (select 1 from public.nex_payment_queue q where q.enrolment_id = new.enrolment_id and q.queue_status = 'issues' and q.id <> new.id) then
      update public.nex_enrolments set stage = 'docs_completed' where id = new.enrolment_id;
    end if;
  end if;
  return new;
end $function$;

