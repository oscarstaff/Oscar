-- APPLIED 28 Dec 2026. Safe to run again.
-- 1. Nexus tables are for people on the staff list: rule "staff_only" sits on top of each table's own rules.
-- 2. The late clock-in reminder timer also covers Monday mornings (its times are UTC).
-- 3. staff_consolidated keeps only current staff, and offboarding clears it.
-- ROLLBACK: drop policy staff_only on each table in: select tablename from pg_policies where policyname = 'staff_only'; then drop function public.nexus_is_staff();
begin;
create or replace function public.nexus_is_staff() returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $f$
  select exists (select 1 from public.staff_credentials c where c.auth_uid = auth.uid()) $f$;
revoke all on function public.nexus_is_staff() from public, anon; grant execute on function public.nexus_is_staff() to authenticated;
do $d$ declare t text; begin
  for t in select distinct p.tablename from pg_policies p where p.schemaname = 'public' and p.permissive = 'PERMISSIVE' and p.tablename not like 'nex\_%' and (p.qual = 'true' or p.with_check = 'true') and p.roles && array['authenticated', 'public']::name[] loop
    execute format('drop policy if exists staff_only on public.%I', t);
    execute format('create policy staff_only on public.%I as restrictive for all to authenticated using ((select public.nexus_is_staff())) with check ((select public.nexus_is_staff()))', t);
  end loop;
end $d$;
select cron.alter_job((select jobid from cron.job where jobname = 'late-clockin-nudge'), schedule := '*/15 21-23,0-1 * * *');
delete from public.staff_consolidated c where not exists (select 1 from public.staff_credentials s where s.auth_uid = c.auth_uid);
create or replace function public.staff_consolidated_gone() returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
begin delete from public.staff_consolidated where auth_uid = old.auth_uid; return null; end $f$;
revoke all on function public.staff_consolidated_gone() from public, anon, authenticated;
drop trigger if exists trg_staff_consolidated_gone on public.staff_credentials;
create trigger trg_staff_consolidated_gone after delete on public.staff_credentials for each row execute function public.staff_consolidated_gone();
notify pgrst, 'reload schema';
commit;
