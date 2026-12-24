-- APPLIED on live 24 Dec 2026, with Sanny's go-ahead. Safe to run again. Changes no rows.
-- WHAT IT DOES: Leads > Unsynced forms. Staff can link an enrolment form that nobody matched to the student they pick. It ticks Enrolment form on that student's enrolments and fills only their empty details.
-- A form that is already on a student cannot be moved with this. Who linked it is kept in matched_by. Needs enrolment-form-match-email.sql.
-- ROLLBACK: drop function public.nex_enrolment_form_link_by_hand(uuid, uuid);
begin;
create or replace function public.nex_enrolment_form_link_by_hand(p_log uuid, p_student uuid)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare who text := public.current_staff_name(); g public.nex_enrolment_form_log%rowtype; rw text; t int := 0;
begin
  if not public.yatra_lock_ok() then raise exception 'Yatra is closed.' using errcode = '42501'; end if;
  if coalesce(who, '') = '' or not coalesce(public.nex_open(), false) or not coalesce(public.nex_can_act(), false) then raise exception 'You cannot link forms right now.' using errcode = '42501'; end if;
  select * into g from public.nex_enrolment_form_log where id = p_log for update;
  if not found then raise exception 'That form is no longer here. Refresh.' using errcode = 'P0001'; end if;
  if g.student_id is not null then raise exception 'Someone has already linked this form. Refresh.' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.nex_students where id = p_student and deleted_at is null) then raise exception 'That student is no longer in Yatra.' using errcode = 'P0001'; end if;
  update public.nex_enrolment_form_log set student_id = p_student, matched_by = 'by hand: ' || who, reason = null where id = p_log;
  update public.nex_enrolment_form_rows set student_id = p_student where log_id = p_log returning row_text into rw;
  t := public.nex_tick_enrolment_form(p_student);
  update public.nex_enrolment_form_log set ticked = t where id = p_log;
  if rw is not null then perform public.nex_fill_details_blanks(p_student, rw); end if;
  return jsonb_build_object('ticked', t);
end $function$;
revoke all on function public.nex_enrolment_form_link_by_hand(uuid, uuid) from public, anon;
grant execute on function public.nex_enrolment_form_link_by_hand(uuid, uuid) to authenticated;
commit;
