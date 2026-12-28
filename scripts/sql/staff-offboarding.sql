-- APPLIED to the live project 26 Dec 2026. Safe to run again. Until it is run, Oprs EMS hides Offboard by itself.
-- WHAT IT ADDS: a hub admin picks a staff member's last day. At 9 pm Sydney time that day the database removes their access by itself:
--   deleted: the login (with its sessions, authenticator and passkeys), staff_credentials, staff_settings, staff_names, app_access, push_subscriptions, availability, lock passes, and shifts AFTER the last day.
--   kept: clock-ins, hours, leave, payroll rates, HR file, calls, and everything they did in Yatra. The final payrun still lists anyone who worked in its dates.
-- WHO: hub admins who typed their password in the last 10 minutes (Oprs EMS asks each time; scripts/sql/staff-offboarding-password.sql, 28 Dec 2026). Nobody can pick themselves, and the only hub admin can never be removed.
-- What was deleted is copied to staff_offboarding.removed first, without password or security-answer hashes.
-- ROLLBACK: select cron.unschedule('staff-offboarding'); drop function public.staff_offboard_run(), public.staff_offboard_set(text, date, text), public.staff_offboard_cancel(uuid), public.staff_offboard_emailed(uuid, text, text, text), public.staff_offboard_check(), public.staff_offboard_ok(); drop table public.staff_offboarding;
begin;
create table if not exists public.staff_offboarding (
  id uuid primary key default gen_random_uuid(),
  staff_name text not null, auth_uid uuid, last_day date not null, note text check (char_length(note) <= 500),
  status text not null default 'scheduled' check (status in ('scheduled', 'done', 'cancelled')),
  created_by text not null, created_at timestamptz not null default now(), updated_by text, updated_at timestamptz not null default now(),
  emailed_to text, emailed_at timestamptz, emailed_by text, email_subject text, email_body text, email_day date,
  done_at timestamptz, last_error text, removed jsonb);
create unique index if not exists staff_offboarding_one on public.staff_offboarding (staff_name) where status = 'scheduled';
alter table public.staff_offboarding enable row level security;
revoke all on public.staff_offboarding from public, anon, authenticated;
grant select (id, staff_name, last_day, note, status, created_by, created_at, updated_by, updated_at, emailed_to, emailed_at, emailed_by, email_subject, email_body, email_day, done_at, last_error) on public.staff_offboarding to authenticated;
drop policy if exists hub_admins_read on public.staff_offboarding;
create policy hub_admins_read on public.staff_offboarding for select to authenticated using ((select public.is_current_user_hub_admin()));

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

-- pick or change the last day
create or replace function public.staff_offboard_set(p_staff text, p_last_day date, p_note text default null) returns uuid language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare me text := public.staff_offboard_ok(); c public.staff_credentials%rowtype; v uuid; today date := (now() at time zone 'Australia/Sydney')::date;
begin
  select * into c from public.staff_credentials where staff_name = p_staff;
  if not found then raise exception 'That person is not on the staff list'; end if;
  if p_staff = me then raise exception 'You cannot offboard yourself. Ask another hub admin'; end if;
  if p_last_day is null or p_last_day < today then raise exception 'Pick today or a later date'; end if;
  if p_last_day > today + 366 then raise exception 'Pick a date within the next 12 months'; end if;
  update public.staff_offboarding set last_day = p_last_day, note = nullif(btrim(left(p_note, 500)), ''), auth_uid = c.auth_uid, updated_by = me, updated_at = now(), last_error = null
   where staff_name = p_staff and status = 'scheduled' returning id into v;
  if v is null then
    insert into public.staff_offboarding (staff_name, auth_uid, last_day, note, created_by, updated_by) values (p_staff, c.auth_uid, p_last_day, nullif(btrim(left(p_note, 500)), ''), me, me) returning id into v;
  end if;
  return v;
end $function$;

create or replace function public.staff_offboard_cancel(p_id uuid) returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare me text := public.staff_offboard_ok();
begin
  update public.staff_offboarding set status = 'cancelled', updated_by = me, updated_at = now() where id = p_id and status = 'scheduled';
  if not found then raise exception 'This is already finished or cancelled'; end if;
end $function$;

-- called by the payroll mail script (scripts/payroll-mail-offboard.gs) after the email has gone
create or replace function public.staff_offboard_emailed(p_id uuid, p_to text, p_subject text, p_body text) returns void language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare me text := public.staff_offboard_ok();
begin
  update public.staff_offboarding set emailed_to = left(p_to, 200), emailed_at = now(), emailed_by = me, email_subject = left(p_subject, 200), email_body = left(p_body, 8000), email_day = last_day where id = p_id and status = 'scheduled';
end $function$;

-- every 15 minutes: whoever's last day has reached 9 pm Sydney time. One person failing never stops the next, and nothing is half removed.
create or replace function public.staff_offboard_run() returns integer language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare r record; c public.staff_credentials%rowtype; n int := 0; nm text; nms text[]; uid uuid; k jsonb;
begin
  for r in select * from public.staff_offboarding where status = 'scheduled' and now() >= (last_day + time '21:00') at time zone 'Australia/Sydney' order by last_day for update skip locked loop
    begin
      -- by login first, so a name changed since then is still the right person
      c := null; select * into c from public.staff_credentials where r.auth_uid is not null and auth_uid = r.auth_uid;
      if c.id is null then select * into c from public.staff_credentials where staff_name = r.staff_name and (r.auth_uid is null or auth_uid is null); end if;
      nm := coalesce(c.staff_name, r.staff_name); uid := coalesce(c.auth_uid, r.auth_uid);
      if c.id is null and exists (select 1 from public.staff_credentials where staff_name = r.staff_name) then raise exception 'The login has changed since the date was picked. Pick the date again'; end if;
      if exists (select 1 from public.staff_settings where name = nm and is_hub_admin) and not exists (select 1 from public.staff_settings s join public.staff_credentials x on x.staff_name = s.name where s.is_hub_admin and s.name <> nm and x.auth_uid is not null) then raise exception 'This is the only hub admin'; end if;
      -- rows still under an older spelling go too, unless someone else has that name now
      nms := array[nm] || case when exists (select 1 from public.staff_credentials where staff_name = r.staff_name and staff_name <> nm) then '{}'::text[] else array[r.staff_name] end;
      k := jsonb_build_object(
        'credentials', case when c.id is null then null else to_jsonb(c) - array['password_hash', 'reset_key_hash', 'sq1_question', 'sq1_answer_hash', 'sq2_question', 'sq2_answer_hash'] end,
        'settings', (select jsonb_agg(to_jsonb(t)) from public.staff_settings t where t.name = any(nms)),
        'access', (select jsonb_agg(t.app) from public.app_access t where lower(btrim(t.staff_name)) in (select lower(btrim(x)) from unnest(nms) x)),
        'availability', (select jsonb_agg(to_jsonb(t)) from public.staff_availability t where t.staff_name = any(nms)),
        'oneoffs', (select jsonb_agg(to_jsonb(t)) from public.availability_oneoffs t where t.staff_name = any(nms)),
        'shifts', (select jsonb_agg(to_jsonb(t) order by t.shift_date) from public.roster_shifts t where t.staff_name = any(nms) and t.shift_date > r.last_day));
      delete from public.roster_shifts where staff_name = any(nms) and shift_date > r.last_day;
      delete from public.push_subscriptions where staff_name = any(nms);
      delete from public.staff_availability where staff_name = any(nms);
      delete from public.availability_oneoffs where staff_name = any(nms);
      delete from public.yatra_lock_exempt where staff_name = any(nms);
      delete from public.yatra_lock_passes where staff_name = any(nms) and pass_date > r.last_day;
      delete from public.app_access where lower(btrim(staff_name)) in (select lower(btrim(x)) from unnest(nms) x);
      delete from public.staff_settings where name = any(nms);
      delete from public.staff_names where name = any(nms);
      delete from public.staff_credentials where staff_name = any(nms);
      if uid is not null then delete from auth.users where id = uid; end if;
      update public.staff_offboarding set status = 'done', done_at = now(), removed = k, last_error = null where id = r.id;
      n := n + 1;
    exception when others then
      update public.staff_offboarding set last_error = left(sqlerrm, 300) where id = r.id;
    end;
  end loop;
  return n;
end $function$;

revoke all on function public.staff_offboard_ok(), public.staff_offboard_check(), public.staff_offboard_run(), public.staff_offboard_set(text, date, text), public.staff_offboard_cancel(uuid), public.staff_offboard_emailed(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.staff_offboard_check(), public.staff_offboard_set(text, date, text), public.staff_offboard_cancel(uuid), public.staff_offboard_emailed(uuid, text, text, text) to authenticated;
select cron.schedule('staff-offboarding', '*/15 * * * *', 'select public.staff_offboard_run()');
notify pgrst, 'reload schema';
commit;
