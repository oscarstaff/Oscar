-- NOT APPLIED. Run only with Sanny's go-ahead. Safe to run again. Until it is run, Oprs EMS hides "HR files" and the HR file tab by itself.
-- WHAT IT ADDS: one HR file per staff member (start date, position, phone, emergency contact, notes) and the dates that run out (police check, visa, first aid ...).
-- WHO: hub admins only, for reading and writing. Team leads and staff get nothing, not even an empty list of names. Signed-out visitors have no rights at all.
-- HISTORY: staff_hr_log keeps who changed which fields and when, never the values. Nobody can change it from the app.
-- ROLLBACK: drop table public.staff_hr_expiries, public.staff_hr_files, public.staff_hr_log; drop function public.staff_hr_stamp(), public.staff_hr_log_row();
begin;
create table if not exists public.staff_hr_files (
  staff_name text primary key check (char_length(btrim(staff_name)) between 1 and 120),
  start_date date, position text check (char_length(position) <= 120), phone text check (char_length(phone) <= 40),
  emergency_name text check (char_length(emergency_name) <= 120), emergency_phone text check (char_length(emergency_phone) <= 40), emergency_relation text check (char_length(emergency_relation) <= 60),
  notes text check (char_length(notes) <= 4000), updated_by text, updated_at timestamptz not null default now());
create table if not exists public.staff_hr_expiries (
  staff_name text not null check (char_length(btrim(staff_name)) between 1 and 120),
  kind text not null check (kind in ('police_check', 'visa', 'first_aid', 'cpr', 'wwcc', 'flu', 'licence', 'contract', 'other')),
  expires_on date not null check (expires_on between date '2000-01-01' and date '2100-01-01'), note text check (char_length(note) <= 200), updated_by text, updated_at timestamptz not null default now(), primary key (staff_name, kind));
create table if not exists public.staff_hr_log (id bigint generated always as identity primary key, at timestamptz not null default now(), by_name text, staff_name text, what text, fields text);
create or replace function public.staff_hr_stamp() returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$ begin new.updated_at := now(); new.updated_by := coalesce(public.current_staff_name(), new.updated_by); return new; end $function$;
create or replace function public.staff_hr_log_row() returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare o jsonb := case when tg_op = 'INSERT' then '{}' else to_jsonb(old) end; n jsonb := case when tg_op = 'DELETE' then '{}' else to_jsonb(new) end; f text;
begin
  select string_agg(k, ', ' order by k) into f from (select jsonb_object_keys(o || n) k) x where k not in ('updated_at', 'updated_by') and (o -> k) is distinct from (n -> k) and not (coalesce(o -> k, 'null') = 'null' and coalesce(n -> k, 'null') = 'null');
  if f is not null then insert into public.staff_hr_log (by_name, staff_name, what, fields) values (public.current_staff_name(), coalesce(n ->> 'staff_name', o ->> 'staff_name'), tg_table_name || ' ' || lower(tg_op) || coalesce(' ' || coalesce(n ->> 'kind', o ->> 'kind'), ''), f); end if;
  return null;
end $function$;
revoke all on function public.staff_hr_stamp(), public.staff_hr_log_row() from public, anon, authenticated;
do $$ declare t text; begin
  foreach t in array array['staff_hr_files', 'staff_hr_expiries'] loop
    execute format('alter table public.%I enable row level security; revoke all on public.%I from public, anon, authenticated; grant select, insert, update, delete on public.%I to authenticated;', t, t, t);
    execute format('drop policy if exists hub_admins on public.%I; create policy hub_admins on public.%I for all to authenticated using ((select public.is_current_user_hub_admin())) with check ((select public.is_current_user_hub_admin()));', t, t);
    execute format('drop trigger if exists a_stamp on public.%I; create trigger a_stamp before insert or update on public.%I for each row execute function public.staff_hr_stamp();', t, t);
    execute format('drop trigger if exists t_log on public.%I; create trigger t_log after insert or update or delete on public.%I for each row execute function public.staff_hr_log_row();', t, t);
  end loop;
end $$;
alter table public.staff_hr_log enable row level security; revoke all on public.staff_hr_log from public, anon, authenticated; grant select on public.staff_hr_log to authenticated;
drop policy if exists hub_admins_read on public.staff_hr_log; create policy hub_admins_read on public.staff_hr_log for select to authenticated using ((select public.is_current_user_hub_admin()));
notify pgrst, 'reload schema';
commit;
