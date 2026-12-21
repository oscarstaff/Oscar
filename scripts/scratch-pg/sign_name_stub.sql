-- Stand-in for the live schema that scripts/sql/staff-sign-name.sql needs: the roles and the staff_credentials columns it touches.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin; end if;
end $$;
create table public.staff_credentials (id uuid primary key default gen_random_uuid(), staff_name text unique, team text, password_hash text);
grant usage on schema public to authenticated, anon;
grant select (id, staff_name, team), update (id, staff_name, team) on public.staff_credentials to authenticated;
