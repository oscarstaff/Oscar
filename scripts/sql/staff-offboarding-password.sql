-- APPLIED to the live project 28 Dec 2026. Safe to run twice. One transaction, no data touched.
-- WHAT IT CHANGES (Sanny, 28 Dec 2026): offboarding asks the hub admin for their password instead of the 6-digit code.
--   staff_offboard_ok(): a hub admin whose sign-in token was made by typing the password in the last 10 minutes. The sign-in service checks the password and limits wrong tries; it never comes near the database.
--   staff_offboard_check(): the same as yes or no, for the payroll mail script.
-- ROLLBACK: put back the older staff_offboard_ok() from git (scripts/sql/staff-offboarding.sql before 28 Dec 2026); drop function public.staff_offboard_check();
begin;
set local lock_timeout = '5s';
create or replace function public.staff_offboard_ok() returns text language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $function$
begin
  if not public.is_current_user_hub_admin() then raise exception 'Only hub admins can offboard staff'; end if;
  if not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(auth.jwt()->'amr') = 'array' then auth.jwt()->'amr' else '[]'::jsonb end) e
    where e->>'method' = 'password' and case when (e->>'timestamp') ~ '^[0-9]{1,12}$' then (e->>'timestamp')::bigint end > extract(epoch from now())::bigint - 600)
  then raise exception 'Type your password again to confirm'; end if;
  return public.current_staff_name();
end $function$;
-- for the payroll mail script: may this sign-in send the last-day email? yes or no, never why
create or replace function public.staff_offboard_check() returns boolean language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $function$
begin perform public.staff_offboard_ok(); return true; exception when others then return false; end $function$;
revoke all on function public.staff_offboard_ok(), public.staff_offboard_check() from public, anon, authenticated;
grant execute on function public.staff_offboard_check() to authenticated;
notify pgrst, 'reload schema';
commit;
