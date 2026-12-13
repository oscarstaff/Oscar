-- NOT APPLIED. Needs Sanny's go-ahead; run between 19:30 and 8:00 Sydney (the guard refuses otherwise). Safe to run twice. Changes one function, no data.
-- WHY: nex_admin_reset_mfa(p_staff) (Security page > Reset code) still tests the old "aal = aal2" rule. A passkey sign-in is aal1, so an admin who signed in with a passkey
-- gets "Confirm your 6-digit code first" and the page has no box to type a code. nex_admin_remove_passkey already uses nex_second_step_ok() (code OR a recent passkey
-- session for someone who has set up the authenticator app); this makes Reset code follow the same rule. The rest of the function is the live body, unchanged.
-- NOT changed: nex_set_mfa_required(boolean) (switching two-step on or off) stays code-only (aal2) on purpose.
begin;
do $$ begin
  if (now() at time zone 'Australia/Sydney')::time between time '08:00' and time '19:30' then raise exception 'Not now: run this between 19:30 and 8:00 Sydney time.'; end if;
  if to_regprocedure('public.nex_second_step_ok()') is null then raise exception 'nex_second_step_ok() is missing: run passkey-second-step.sql first.'; end if;
end $$;

create or replace function public.nex_admin_reset_mfa(p_staff text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare me text := public.current_staff_name(); uid uuid;
begin
  if not public.nex_open() or not public.is_current_user_yatra_admin() then raise exception 'Admin only'; end if;
  if public.nex_mfa_required() and not public.nex_second_step_ok() then raise exception 'Confirm your 6-digit code first'; end if;
  select auth_uid into uid from public.staff_credentials where staff_name = p_staff;
  if uid is null then raise exception 'Unknown staff member'; end if;
  if p_staff = me then raise exception 'Use Remove on your own card'; end if;
  delete from auth.mfa_factors where user_id = uid;
  insert into public.nex_audit(table_name,row_id,action,changed_by,old_row,new_row) values ('nex_mfa','reset','DELETE',me,jsonb_build_object('staff',p_staff),null);
end $function$;
commit;
-- VERIFY (read-only): select prosrc ilike '%nex_second_step_ok%' from pg_proc where proname = 'nex_admin_reset_mfa';   -- true
-- ROLLBACK: the only line that changed was
--   if coalesce(auth.jwt()->>'aal','') <> 'aal2' and public.nex_mfa_required() then raise exception 'Confirm your 6-digit code first'; end if;
