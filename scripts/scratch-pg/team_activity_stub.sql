-- stand-ins for scripts/sql/team-activity.sql (run-team-activity.sh). Only the columns the function reads. Fake names only.
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create role authenticator login noinherit; grant anon, authenticated, service_role to authenticator;
create schema auth; grant usage on schema auth to anon, authenticated;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema public to anon, authenticated;
create table public.staff_credentials (staff_name text primary key, team text, auth_uid uuid);
create table public.staff_settings (name text primary key, is_hub_admin boolean, is_yatra_admin boolean);
create table public.nex_config (open boolean);
insert into public.nex_config values (true);
create function public.current_staff_name() returns text language sql stable security definer set search_path = public, pg_temp as $$ select c.staff_name from public.staff_credentials c where c.auth_uid = auth.uid() limit 1 $$;
create function public.is_current_user_yatra_admin() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select coalesce(s.is_hub_admin, false) or coalesce(s.is_yatra_admin, false) from public.staff_settings s where s.name = public.current_staff_name() limit 1), false) $$;
create function public.nex_open() returns boolean language sql stable security definer set search_path = public, pg_temp as $$ select auth.uid() is not null and (select open from public.nex_config) $$;
create table public.nex_students (id uuid primary key, first_name text, last_name text, deleted_at timestamptz);
create table public.nex_enrolments (id uuid primary key, student_id uuid);
create table public.nex_audit (id bigserial primary key, table_name text, row_id text, action text, changed_by text, changed_at timestamptz default now(), old_row jsonb, new_row jsonb);
create table public.nex_followups (id uuid primary key default gen_random_uuid(), student_id uuid, kind text, step smallint, done_at timestamptz, done_by text, created_by text, created_at timestamptz default now());
create table public.nex_student_notes (id uuid primary key default gen_random_uuid(), student_id uuid, body text, created_by text, created_at timestamptz default now());
create table public.call_log (id uuid primary key default gen_random_uuid(), student_id uuid, logged_by text, created_at timestamptz default now(), deleted_at timestamptz);
create table public.nex_email_log (id uuid primary key default gen_random_uuid(), student_id uuid, kind text, step smallint, sent_by text, sent_at timestamptz default now());
-- the live tables are not readable by the function's callers directly in this harness: only the function reads them (definer)
