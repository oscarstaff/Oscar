-- NOT APPLIED. Run only with Sanny's go-ahead. Safe to run again. Until it is run, the Yatra tab and card on the employee profile (Oprs EMS) stay hidden.
-- What one staff member did in Yatra in the last 30 days, and what is waiting on them. Hub admins only. Counts and times only: no student, no name, no amount. Reads, never writes.
-- Imports and automatic steps are signed "Import ...", "Google Form" or "Nex (...)", never with a person's name, so they are not counted for anyone.
-- ROLLBACK: drop function public.staff_yatra_summary(text);
create or replace function public.staff_yatra_summary(p_name text) returns jsonb
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $function$
declare v_day date := (now() at time zone 'Australia/Sydney')::date; v_from timestamptz := (v_day - 29)::timestamp at time zone 'Australia/Sydney'; v_name text; v jsonb;
begin
  if not coalesce(public.is_current_user_hub_admin(), false) then raise exception 'Only hub admins can see this.' using errcode = '42501'; end if;
  select n.name into v_name from public.staff_names n where lower(btrim(n.name)) = lower(btrim(p_name)) limit 1;
  if v_name is null then return jsonb_build_object('found', false); end if;
  with raw as (
    select 'followups' k, done_at at from public.nex_followups where done_by = v_name and done_at >= v_from
    union all select 'emails', sent_at from public.nex_email_log where sent_by = v_name and sent_at >= v_from
    union all select 'students', created_at from public.nex_students where created_by = v_name and created_at >= v_from and deleted_at is null
    union all select 'enrolments', created_at from public.nex_enrolments where created_by = v_name and created_at >= v_from and deleted_at is null
    union all select 'documents', created_at from public.nex_enrolment_docs where created_by = v_name and created_at >= v_from
    union all select 'payments', created_at from public.nex_payments where created_by = v_name and created_at >= v_from and voided_at is null
    union all select 'bookings', created_at from public.nex_class_bookings where created_by = v_name and created_at >= v_from
    union all select 'calls', created_at from public.call_log where logged_by = v_name and created_at >= v_from and deleted_at is null
  ), d as (select k, (at at time zone 'Australia/Sydney')::date dy, at from raw)
  select jsonb_build_object('found', true, 'today', v_day,
    'kinds', coalesce((select jsonb_object_agg(k, jsonb_build_array(w, m)) from (select k, count(*) filter (where dy > v_day - 7) w, count(*) m from d group by k) x), '{}'::jsonb),
    'days', coalesce((select jsonb_object_agg(dy, n) from (select dy, count(*) n from d group by dy) x), '{}'::jsonb),
    'last_at', greatest((select max(at) from d), (select max(changed_at) from public.nex_audit where changed_by = v_name and changed_at >= v_from)),
    'due', (select count(*) from public.nex_lead_followup f join public.nex_students s on s.id = f.student_id and s.deleted_at is null where f.assigned_to = v_name and f.open_count > 0 and f.due_day <= v_day),
    'oldest', (select min(f.due_day) from public.nex_lead_followup f join public.nex_students s on s.id = f.student_id and s.deleted_at is null where f.assigned_to = v_name and f.open_count > 0 and f.due_day <= v_day),
    'later', (select count(*) from public.nex_lead_followup f join public.nex_students s on s.id = f.student_id and s.deleted_at is null where f.assigned_to = v_name and f.open_count > 0 and f.due_day > v_day),
    'tasks', (select count(*) from public.nex_tasks where assigned_to = v_name and status <> 'done'),
    'access', exists (select 1 from public.app_access where app = 'nex' and staff_name = v_name),
    'admin', coalesce((select coalesce(s.is_hub_admin, false) or coalesce(s.is_yatra_admin, false) from public.staff_settings s where s.name = v_name limit 1), false)) into v;
  return v;
end $function$;
revoke all on function public.staff_yatra_summary(text) from public, anon;
grant execute on function public.staff_yatra_summary(text) to authenticated;
