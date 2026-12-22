-- AFTER RUNNING THIS FILE AGAIN, run yatra-lock-hub-only.sql again: it lets only hub admins change the lock for everyone, and this file would undo that.
-- NOT APPLIED - needs Sanny's go-ahead.
-- Yatra lock, step 1 of 5: tables, columns and guard triggers. Additive and safe to run again. Nothing here locks anyone:
-- the lock stays OFF (mode = 'off') until step 2 is applied AND an admin switches it to Warn or On in Yatra > Admin.
--
-- Run order:  yatra-lock-preflight.sql (read only)  ->  1-schema  ->  2-functions  ->  [switch the mode to Warn in Yatra > Admin and watch the list for a few days]
--              ->  roster-published-lead-only.sql (needs Sanny's approval)  ->  3-enforce  ->  4-rpc-guards  ->  5-nex-open  ->  switch the mode to On.
-- Five SQL files in all (1 to 5). Steps 3, 4 and 5 are the ones that actually refuse things; they do nothing while the mode is not 'on'.
--
-- The rules (judged on SERVER time, Australia/Sydney, never the browser clock) are in yatra-lock-2-functions.sql.
-- Roster_shifts.is_remote: a rostered shift worked from outside the office. It only skips the GPS test when clocking in
-- (nexus-clock.js). Only admins can set it (trigger below). It never skips the roster or the clock-in rule.
-- Overseas people are a PERSON-level exemption (yatra_lock_exempt): they skip hours, roster and clock-in.
-- Deploy order: apply this file BEFORE the new nexus-clock.js / Oprs EMS scripts go live (they read roster_shifts.is_remote).

begin;

-- 0. one name-matching rule used everywhere: trim, lower case, collapse runs of spaces
create or replace function public.yatra_lock_norm(t text) returns text
language sql immutable parallel safe set search_path = pg_catalog
as $$ select btrim(regexp_replace(lower(coalesce(t, '')), '\s+', ' ', 'g')) $$;

-- 1. remote shifts
alter table public.roster_shifts add column if not exists is_remote boolean not null default false;
alter table public.roster_shifts add column if not exists remote_set_by text;
alter table public.roster_shifts add column if not exists remote_set_at timestamptz;

-- 2. indexes the lock check leans on (it runs on every guarded request)
create index if not exists roster_shifts_shift_date_idx on public.roster_shifts (shift_date);
create index if not exists clock_log_staff_ts_idx on public.clock_log (staff_name, ts desc);

-- 3. settings: one row. Everyone signed in can read it; only admins change it (or the break-glass RPC in step 2).
create table if not exists public.yatra_lock_config (
  id               int primary key default 1 check (id = 1),
  mode             text not null default 'off' check (mode in ('off', 'warn', 'on')),
  opens            time not null default '08:00',
  closes           time not null default '19:30',
  grace_seconds    int  not null default 90 check (grace_seconds between 0 and 900),
  require_published boolean not null default true,
  require_clock_in boolean not null default true,
  only_teams       text[],
  updated_by       text,
  updated_at       timestamptz not null default now()
);
insert into public.yatra_lock_config (id) values (1) on conflict (id) do nothing;
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.yatra_lock_config'::regclass and conname = 'yatra_lock_config_hours_check') then
    alter table public.yatra_lock_config add constraint yatra_lock_config_hours_check check (opens < closes);
  end if;
end $$;

-- 4. one-day passes (an admin says "this person may use Yatra today even if the roster does not show them")
create table if not exists public.yatra_lock_passes (
  id         uuid primary key default gen_random_uuid(),
  staff_name text not null,
  pass_date  date not null,
  reason     text,
  created_by text,
  created_at timestamptz not null default now(),
  unique (staff_name, pass_date)
);
create index if not exists yatra_lock_passes_date_idx on public.yatra_lock_passes (pass_date);

-- 5. overseas staff: no shifts, no clock-in, work whenever. They skip ALL THREE rules.
create table if not exists public.yatra_lock_exempt (
  staff_name text primary key,
  reason     text,
  set_by     text,
  created_at timestamptz not null default now()
);

-- 6. what the lock did (or would have done in Warn mode). Written only by the functions in step 2.
create table if not exists public.yatra_lock_log (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  staff_name text,
  reason     text not null,
  mode       text,
  detail     jsonb
);
create index if not exists yatra_lock_log_at_idx on public.yatra_lock_log (at desc);
create index if not exists yatra_lock_log_who_idx on public.yatra_lock_log (staff_name, reason, at desc);

-- 7. who may touch them. None of these tables is covered by the restrictive lock policy (step 3), so a locked admin can still fix the lock.
alter table public.yatra_lock_config  enable row level security;
alter table public.yatra_lock_passes  enable row level security;
alter table public.yatra_lock_exempt  enable row level security;
alter table public.yatra_lock_log     enable row level security;

revoke all on public.yatra_lock_config, public.yatra_lock_passes, public.yatra_lock_exempt, public.yatra_lock_log from anon, public;
revoke all on public.yatra_lock_config, public.yatra_lock_passes, public.yatra_lock_exempt, public.yatra_lock_log from authenticated;
grant select, update on public.yatra_lock_config to authenticated;
grant select, insert, update, delete on public.yatra_lock_passes to authenticated;
grant select, insert, update, delete on public.yatra_lock_exempt to authenticated;
grant select on public.yatra_lock_log to authenticated;

drop policy if exists yl_config_read on public.yatra_lock_config;
create policy yl_config_read on public.yatra_lock_config for select to authenticated using (true);
drop policy if exists yl_config_admin on public.yatra_lock_config;
create policy yl_config_admin on public.yatra_lock_config for update to authenticated
  using ((select public.nex_admin_ok())) with check ((select public.nex_admin_ok()));

drop policy if exists yl_passes_read on public.yatra_lock_passes;
create policy yl_passes_read on public.yatra_lock_passes for select to authenticated
  using ((select public.nex_admin_ok()) or public.yatra_lock_norm(staff_name) = public.yatra_lock_norm((select public.current_staff_name())));
drop policy if exists yl_passes_admin on public.yatra_lock_passes;
create policy yl_passes_admin on public.yatra_lock_passes for all to authenticated
  using ((select public.nex_admin_ok())) with check ((select public.nex_admin_ok()));

drop policy if exists yl_exempt_read on public.yatra_lock_exempt;
create policy yl_exempt_read on public.yatra_lock_exempt for select to authenticated
  using ((select public.nex_admin_ok()) or public.yatra_lock_norm(staff_name) = public.yatra_lock_norm((select public.current_staff_name())));
drop policy if exists yl_exempt_admin on public.yatra_lock_exempt;
create policy yl_exempt_admin on public.yatra_lock_exempt for all to authenticated
  using ((select public.nex_admin_ok())) with check ((select public.nex_admin_ok()));

drop policy if exists yl_log_admin_read on public.yatra_lock_log;
create policy yl_log_admin_read on public.yatra_lock_log for select to authenticated using ((select public.nex_admin_ok()));
-- no insert, update or delete policy on the log: only the security-definer functions write to it.

-- 8. stamp who changed the settings and when
create or replace function public.yatra_lock_config_stamp() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  new.updated_at := now();
  if auth.uid() is not null then new.updated_by := public.current_staff_name(); end if;
  return new;
end $$;
revoke all on function public.yatra_lock_config_stamp() from public, anon, authenticated;
drop trigger if exists yatra_lock_config_stamp on public.yatra_lock_config;
create trigger yatra_lock_config_stamp before update on public.yatra_lock_config
  for each row execute function public.yatra_lock_config_stamp();

-- 9. only admins may set roster_shifts.is_remote. The roster write policy already lets team leads and shift admins
--    add and edit shifts, so this trigger guards just that one column (and its two stamp columns); everything else is left alone.
--    Bypass: no auth (SQL editor, cron, service key). Admin = nex_admin_ok() or a hub admin.
create or replace function public.roster_remote_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare ok boolean;
begin
  ok := auth.uid() is null or coalesce(public.nex_admin_ok(), false) or coalesce(public.is_current_user_hub_admin(), false);
  if tg_op = 'INSERT' then
    new.is_remote := coalesce(new.is_remote, false);
    if not ok then
      if new.is_remote then raise exception 'Only admins can mark a shift as remote.' using errcode = '42501'; end if;
      new.remote_set_by := null; new.remote_set_at := null;
    elsif new.is_remote and auth.uid() is not null then
      new.remote_set_by := public.current_staff_name(); new.remote_set_at := now();
    end if;
    return new;
  end if;
  -- UPDATE
  new.is_remote := coalesce(new.is_remote, old.is_remote);
  -- a non-admin who moves a remote shift to another person or day (the roster write policy lets leads do that) must not carry the
  -- remote tag with it: it is cleared, and an admin ticks it again if it should stay remote.
  if not ok and old.is_remote and (new.staff_name is distinct from old.staff_name or new.shift_date is distinct from old.shift_date) then
    new.is_remote := false; new.remote_set_by := null; new.remote_set_at := null;
    return new;
  end if;
  if new.is_remote is distinct from old.is_remote then
    if not ok then raise exception 'Only admins can mark a shift as remote.' using errcode = '42501'; end if;
    if auth.uid() is not null then new.remote_set_by := public.current_staff_name(); new.remote_set_at := now(); end if;
  elsif not ok then
    new.remote_set_by := old.remote_set_by; new.remote_set_at := old.remote_set_at;   -- cannot forge the stamp
  end if;
  return new;
end $$;
revoke all on function public.roster_remote_guard() from public, anon, authenticated;
drop trigger if exists roster_shifts_remote_guard on public.roster_shifts;
create trigger roster_shifts_remote_guard before insert or update on public.roster_shifts
  for each row execute function public.roster_remote_guard();

-- 10. clock_log.origin = 'remote' cannot be trusted from the browser (the existing trg_clock_log_guard_ts leaves it alone),
--     so a non-admin may only save a remote punch when roster_shifts says they have a remote shift today (Sydney),
--     or yesterday's overnight shift (end time not after start time) for a clock-out after midnight.
--     The lock itself never reads clock_log.origin; it only trusts roster_shifts.is_remote.
--     Triggers fire in name order: the two existing ones (trg_clock_log_guard_ts, trg_clock_log_zalternate) run first.
create or replace function public.clock_log_remote_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_today date := (now() at time zone 'Australia/Sydney')::date;
begin
  if new.origin is distinct from 'remote' then return new; end if;
  if auth.uid() is null or coalesce(public.nex_admin_ok(), false) then return new; end if;
  if exists (
    select 1 from public.roster_shifts s
     where public.yatra_lock_norm(s.staff_name) = public.yatra_lock_norm(new.staff_name)
       and s.is_remote = true
       and s.status in ('assigned', 'pending_release')
       and (s.shift_date = v_today or (s.shift_date = v_today - 1 and s.end_time <= s.start_time))
  ) then return new; end if;
  raise exception 'clock_log: you are not marked remote today';
end $$;
revoke all on function public.clock_log_remote_guard() from public, anon, authenticated;
drop trigger if exists trg_clock_log_zzremote on public.clock_log;
create trigger trg_clock_log_zzremote before insert on public.clock_log
  for each row execute function public.clock_log_remote_guard();

-- 11. who granted a pass / listed an overseas person is stamped by the database, not taken from the browser.
--     (With no login, e.g. the SQL editor, the value you give is kept.)
create or replace function public.yatra_lock_stamp_actor() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is not null then
    if tg_table_name = 'yatra_lock_passes' then new.created_by := public.current_staff_name();
    else new.set_by := public.current_staff_name(); end if;
  end if;
  return new;
end $$;
revoke all on function public.yatra_lock_stamp_actor() from public, anon, authenticated;
drop trigger if exists yatra_lock_passes_actor on public.yatra_lock_passes;
create trigger yatra_lock_passes_actor before insert on public.yatra_lock_passes
  for each row execute function public.yatra_lock_stamp_actor();
drop trigger if exists yatra_lock_exempt_actor on public.yatra_lock_exempt;
create trigger yatra_lock_exempt_actor before insert on public.yatra_lock_exempt
  for each row execute function public.yatra_lock_stamp_actor();

-- 12. every change to passes, the overseas list and the settings leaves a row in yatra_lock_log, naming who did it
--     (log.staff_name = the person who made the change; detail says who or what it was about).
--     Reasons: pass_added, pass_changed, pass_removed, exempt_added, exempt_changed, exempt_removed, mode_changed, config_changed.
--     The log has no triggers of its own and these are security definer (owner), so nothing here can loop or be blocked by the lock policy.
--     If the log ever cannot be written, the change still goes through (a warning is raised). Break-glass for the trigger itself:
--       alter table public.yatra_lock_config disable trigger yatra_lock_config_audit;  (update, then ... enable trigger yatra_lock_config_audit)
--     Mode changes are logged here (also when an admin edits the row directly), so yatra_lock_set_mode in step 2 does not log them itself.
create or replace function public.yatra_lock_audit() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare who text := coalesce(case when auth.uid() is not null then public.current_staff_name() end, '(no login)');
begin
  -- a logging problem must never block a mode change, a pass or the overseas list: it becomes a warning instead
  begin
  if tg_table_name = 'yatra_lock_passes' then
    insert into public.yatra_lock_log (staff_name, reason, mode, detail) values (who,
      case tg_op when 'INSERT' then 'pass_added' when 'UPDATE' then 'pass_changed' else 'pass_removed' end, null,
      jsonb_build_object('person', coalesce(new.staff_name, old.staff_name), 'date', coalesce(new.pass_date, old.pass_date), 'note', coalesce(new.reason, old.reason)));
  elsif tg_table_name = 'yatra_lock_exempt' then
    insert into public.yatra_lock_log (staff_name, reason, mode, detail) values (who,
      case tg_op when 'INSERT' then 'exempt_added' when 'UPDATE' then 'exempt_changed' else 'exempt_removed' end, null,
      jsonb_build_object('person', coalesce(new.staff_name, old.staff_name), 'note', coalesce(new.reason, old.reason)));
  else
    if new.mode is distinct from old.mode then
      insert into public.yatra_lock_log (staff_name, reason, mode, detail) values (who, 'mode_changed', new.mode, jsonb_build_object('from', old.mode, 'to', new.mode));
    end if;
    if (new.opens, new.closes, new.grace_seconds, new.require_published, new.require_clock_in, new.only_teams)
       is distinct from (old.opens, old.closes, old.grace_seconds, old.require_published, old.require_clock_in, old.only_teams) then
      insert into public.yatra_lock_log (staff_name, reason, mode, detail) values (who, 'config_changed', new.mode,
        jsonb_build_object('opens', new.opens, 'closes', new.closes, 'grace_seconds', new.grace_seconds, 'require_published', new.require_published,
                           'require_clock_in', new.require_clock_in, 'only_teams', new.only_teams));
    end if;
  end if;
  exception when others then
    raise warning 'yatra_lock_audit: %', sqlerrm;
  end;
  return null;
end $$;
revoke all on function public.yatra_lock_audit() from public, anon, authenticated;
drop trigger if exists yatra_lock_passes_audit on public.yatra_lock_passes;
create trigger yatra_lock_passes_audit after insert or update or delete on public.yatra_lock_passes
  for each row execute function public.yatra_lock_audit();
drop trigger if exists yatra_lock_exempt_audit on public.yatra_lock_exempt;
create trigger yatra_lock_exempt_audit after insert or update or delete on public.yatra_lock_exempt
  for each row execute function public.yatra_lock_audit();
drop trigger if exists yatra_lock_config_audit on public.yatra_lock_config;
create trigger yatra_lock_config_audit after update on public.yatra_lock_config
  for each row execute function public.yatra_lock_audit();

commit;

-- ROLLBACK (run by hand if needed). Safe: none of this is read by anything that existed before.
-- STEP 0: run the STEP 5 rollback FIRST (nex_open() and nex_lead_open() call yatra_lock_ok()), then the step 4 and step 3 rollbacks, then this one.
-- begin;
--   drop trigger if exists yatra_lock_config_audit on public.yatra_lock_config;
--   drop trigger if exists yatra_lock_exempt_audit on public.yatra_lock_exempt;
--   drop trigger if exists yatra_lock_passes_audit on public.yatra_lock_passes;
--   drop trigger if exists yatra_lock_exempt_actor on public.yatra_lock_exempt;
--   drop trigger if exists yatra_lock_passes_actor on public.yatra_lock_passes;
--   drop function if exists public.yatra_lock_audit();
--   drop function if exists public.yatra_lock_stamp_actor();
--   alter table public.yatra_lock_config drop constraint if exists yatra_lock_config_hours_check;
--   drop trigger if exists trg_clock_log_zzremote on public.clock_log;
--   drop trigger if exists roster_shifts_remote_guard on public.roster_shifts;
--   drop trigger if exists yatra_lock_config_stamp on public.yatra_lock_config;
--   drop function if exists public.clock_log_remote_guard();
--   drop function if exists public.roster_remote_guard();
--   drop function if exists public.yatra_lock_config_stamp();
--   drop table if exists public.yatra_lock_log, public.yatra_lock_exempt, public.yatra_lock_passes, public.yatra_lock_config;
--   alter table public.roster_shifts drop column if exists remote_set_at, drop column if exists remote_set_by, drop column if exists is_remote;
--   drop index if exists public.roster_shifts_shift_date_idx;  -- optional: harmless to keep
--   drop index if exists public.clock_log_staff_ts_idx;        -- optional: harmless to keep
--   drop function if exists public.yatra_lock_norm(text);      -- only after step 2's functions are dropped
-- commit;
