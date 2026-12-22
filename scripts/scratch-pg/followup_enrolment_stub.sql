-- scratch stand-in for the live project: only what followup-per-enrolment.sql touches. Fake data only. The functions it replaces are loaded after this file by run-followup-enrolment.sh.
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth, public to anon, authenticated, service_role;
-- Supabase gives every new table and function in public to these roles, so a missing revoke shows up here as it would live
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
create table public.config (k text primary key, v text);
insert into public.config values ('lock', 'open'), ('view_only', 'off');
create table public.staff_credentials (staff_name text primary key, auth_uid uuid unique);
insert into public.staff_credentials values ('Test Staff', '00000000-0000-0000-0000-000000000001');
create function public.current_staff_name() returns text language sql stable security definer set search_path = public as $$ select staff_name from public.staff_credentials where auth_uid = auth.uid() $$;
-- as live: true with no login (SQL editor, cron, service key)
create function public.yatra_lock_ok() returns boolean language sql stable security definer set search_path = public as $$ select auth.uid() is null or (select v from public.config where k = 'lock') = 'open' $$;
create function public.nex_open() returns boolean language sql stable security definer set search_path = public as $$ select public.current_staff_name() is not null and public.yatra_lock_ok() $$;
create function public.nex_ordinal(n int) returns text language sql immutable as $$ select n || case when n % 100 between 11 and 13 then 'th' when n % 10 = 1 then 'st' when n % 10 = 2 then 'nd' when n % 10 = 3 then 'rd' else 'th' end $$;

create table public.nex_qualifications (id uuid primary key default gen_random_uuid(), code text, name text);
insert into public.nex_qualifications (id, code, name) values
  ('a0000000-0000-0000-0000-000000000001', 'AIN-PLACEHOLDER', 'AIN course'), ('a0000000-0000-0000-0000-000000000003', 'CERT3-IS', 'Certificate III'),
  ('a0000000-0000-0000-0000-000000000004', 'CERT4-AS', 'Certificate IV'), ('a0000000-0000-0000-0000-000000000005', 'FA-CPR', 'First Aid'), ('a0000000-0000-0000-0000-000000000006', 'MH-1', 'Manual Handling');
create table public.nex_students (id uuid primary key default gen_random_uuid(), first_name text, first_contact_on date, created_at timestamptz not null default now(), deleted_at timestamptz);
create table public.nex_student_paid (student_id uuid primary key references public.nex_students on delete cascade, paid_total numeric not null default 0, updated_at timestamptz);
create function public.stub_paid_row() returns trigger language plpgsql security definer as $$ begin insert into public.nex_student_paid (student_id) values (new.id); return null; end $$;
create trigger t_stub_paid after insert on public.nex_students for each row execute function public.stub_paid_row();
create table public.stub_student_updates (n bigserial, id uuid);
create function public.stub_student_upd() returns trigger language plpgsql security definer as $$ begin insert into public.stub_student_updates (id) values (new.id); return null; end $$;
create trigger t_stub_audit after update on public.nex_students for each row execute function public.stub_student_upd();
create table public.nex_enrolments (id uuid primary key default gen_random_uuid(), student_id uuid references public.nex_students on delete cascade, qualification_id uuid references public.nex_qualifications, stage text, enrolled_on date, created_at timestamptz not null default clock_timestamp(), deleted_at timestamptz);
-- as live: one live enrolment per person and course, refused by a trigger and by a unique index
create unique index nex_enrolments_one_per_course on public.nex_enrolments (student_id, qualification_id) where deleted_at is null and qualification_id is not null;
create function public.nex_enrolment_no_repeat() returns trigger language plpgsql security definer set search_path = public as $$ begin
  if new.deleted_at is null and new.qualification_id is not null and exists (select 1 from public.nex_enrolments where student_id = new.student_id and qualification_id = new.qualification_id and deleted_at is null and id <> new.id) then
    raise exception 'This person already has an enrolment in this course.' using errcode = '23505'; end if;
  return new; end $$;
create trigger nex_enrolment_no_repeat before insert or update on public.nex_enrolments for each row execute function public.nex_enrolment_no_repeat();
-- stand-ins for the table's own guards: view-only, and a stage rule that can refuse a save
create function public.nex_can_act() returns boolean language sql stable security definer set search_path = public as $$ select (select v from public.config where k = 'view_only') = 'off' $$;
create function public.stub_view_only() returns trigger language plpgsql security definer set search_path = public as $$ begin if auth.uid() is not null and not public.nex_can_act() then raise exception 'view only'; end if; return new; end $$;
create trigger a_view_only before insert or update on public.nex_enrolments for each row execute function public.stub_view_only();
create function public.stub_stage_rule() returns trigger language plpgsql security definer set search_path = public as $$ begin if new.stage is distinct from old.stage and exists (select 1 from public.config where k = 'stage_rule') then raise exception 'stage rule says no'; end if; return new; end $$;
create trigger b_stage_rule before update of stage on public.nex_enrolments for each row execute function public.stub_stage_rule();
create table public.nex_refunds (id uuid primary key default gen_random_uuid(), enrolment_id uuid not null, amount numeric);
create function public.nex_placement_min_paid() returns numeric language sql stable security definer set search_path = public as $$ select 500::numeric $$;
create table public.nex_payments (id uuid primary key default gen_random_uuid(), student_id uuid, enrolment_id uuid, amount numeric not null, paid_on date, verify_status text not null default 'confirmed', created_at timestamptz not null default now());
create table public.nex_class_bookings (id uuid primary key default gen_random_uuid(), student_id uuid, enrolment_id uuid, status text, created_at timestamptz not null default now());
create table public.nex_followups (id uuid primary key default gen_random_uuid(), student_id uuid references public.nex_students on delete cascade, enrolment_id uuid references public.nex_enrolments on delete cascade, due_at timestamptz, note text, assigned_to text, kind text, step smallint,
  cycle smallint not null default 1, done_at timestamptz, done_by text, created_by text, created_at timestamptz not null default now());
create unique index nex_followups_lead_cycle_uq2 on public.nex_followups (student_id, cycle, step) where kind = 'lead_cycle';
create table public.nex_lead_followup (student_id uuid primary key, step smallint, due_at timestamptz, due_day date, assigned_to text, open_count int, total_count int, updated_at timestamptz);
alter table public.nex_students enable row level security; alter table public.nex_enrolments enable row level security; alter table public.nex_payments enable row level security; alter table public.nex_class_bookings enable row level security;
alter table public.nex_followups enable row level security; alter table public.nex_lead_followup enable row level security; alter table public.nex_student_paid enable row level security;
create policy p on public.nex_students for all to authenticated using ((select public.nex_open())) with check ((select public.nex_open()));
create policy p on public.nex_enrolments for all to authenticated using ((select public.nex_open())) with check ((select public.nex_open()));
create policy p on public.nex_payments for all to authenticated using ((select public.nex_open())) with check ((select public.nex_open()));
create policy p on public.nex_class_bookings for all to authenticated using ((select public.nex_open())) with check ((select public.nex_open()));
create policy p on public.nex_followups for all to authenticated using ((select public.nex_open())) with check ((select public.nex_open()));
create policy p on public.nex_lead_followup for select to authenticated using ((select public.nex_open()));
create policy p on public.nex_student_paid for select to authenticated using ((select public.nex_open()));

-- these two are the live text of 22 Dec 2026; the change does not touch them
CREATE OR REPLACE FUNCTION public.nex_paid_after_payment()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
begin
  if tg_op in ('UPDATE','DELETE') then perform public.nex_recalc_paid(old.student_id); end if;
  if tg_op in ('INSERT','UPDATE') and (tg_op = 'INSERT' or new.student_id is distinct from old.student_id or true) then perform public.nex_recalc_paid(new.student_id); end if;
  return null;
end $function$;
CREATE OR REPLACE FUNCTION public.nex_lead_fu_sync()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if tg_op <> 'DELETE' and new.kind = 'lead_cycle' then perform public.nex_lead_fu_refresh(new.student_id); end if;
  if tg_op <> 'INSERT' and old.kind = 'lead_cycle' and (tg_op = 'DELETE' or old.student_id is distinct from new.student_id) then perform public.nex_lead_fu_refresh(old.student_id); end if;
  return null;
end $function$;
revoke all on function public.nex_paid_after_payment(), public.nex_lead_fu_sync() from public, anon, authenticated;
create trigger t_lead_fu_sync after insert or update or delete on public.nex_followups for each row execute function public.nex_lead_fu_sync();
create trigger t_paid_payment after insert or update or delete on public.nex_payments for each row execute function public.nex_paid_after_payment();
-- what nex_find_or_create_lead and nex_log_call do: three positional arguments
create function public.stub_call_lead(p uuid) returns integer language plpgsql as $$ begin return public.nex_start_lead_cycle(p, (now() at time zone 'Australia/Sydney')::date, 'Test Staff'); end $$;
