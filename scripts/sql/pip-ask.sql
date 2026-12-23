-- NOT APPLIED. Needs Sanny's go-ahead. Additive only. Safe to run twice (a second run keeps the settings and the counts). One transaction.
-- WHAT IT DOES: the on/off switch and the limits for Pip's typed questions (edge function pip-ask). It starts OFF.
--   nex_pip_config: one row. mode off, admins or on; per_user and per_day = typed questions a day, for one person and for everyone.
--   nex_pip_usage: how many each person asked on each Sydney day. Only counts: never a question or an answer.
--   nex_pip_state(): should Yatra show the question box to me? nex_pip_take(): may I ask one now? It counts the question before it says ok, so a failed answer counts too.
-- Nobody can read or change the two tables from the app. View-only accounts may ask: nothing about a student is read or changed.
-- ORDER: any time. Until it is run, Yatra shows no box.
-- SWITCH: update public.nex_pip_config set mode = 'admins';   -- then 'on' for everyone, 'off' to stop at once
begin;
set local lock_timeout = '5s';
create table if not exists public.nex_pip_config (
  id boolean primary key default true check (id),
  mode text not null default 'off' check (mode in ('off', 'admins', 'on')),
  per_user integer not null default 30 check (per_user >= 0),
  per_day integer not null default 300 check (per_day >= 0)
);
insert into public.nex_pip_config (id) values (true) on conflict (id) do nothing;
create table if not exists public.nex_pip_usage (
  user_id uuid not null,
  day date not null,
  n integer not null default 0,
  min_at timestamptz,
  min_n integer not null default 0,
  primary key (day, user_id)
);
alter table public.nex_pip_config enable row level security;
alter table public.nex_pip_usage enable row level security;
revoke all on public.nex_pip_config, public.nex_pip_usage from public, anon, authenticated;

create or replace function public.nex_pip_state() returns boolean
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select auth.uid() is not null and coalesce(public.nex_open(), false)
     and exists (select 1 from public.nex_pip_config c where c.mode = 'on' or (c.mode = 'admins' and coalesce(public.nex_admin_ok(), false)))
$$;

create or replace function public.nex_pip_take() returns text
language plpgsql volatile security definer set search_path to 'public', 'pg_temp' as $$
declare
  me uuid := auth.uid(); c public.nex_pip_config; u public.nex_pip_usage; at timestamptz; today date; fresh boolean;
begin
  if me is null or not coalesce(public.nex_open(), false) then
    raise exception 'Yatra is closed or locked for you right now.' using errcode = '42501';
  end if;
  select * into c from public.nex_pip_config for update;   -- one at a time, so two questions together cannot both be the last one
  if not found or c.mode = 'off' or (c.mode = 'admins' and not coalesce(public.nex_admin_ok(), false)) then return 'off'; end if;
  at := clock_timestamp(); today := (at at time zone 'Australia/Sydney')::date;
  select * into u from public.nex_pip_usage where user_id = me and day = today;
  if coalesce(u.n, 0) >= c.per_user then return 'user'; end if;
  if (select coalesce(sum(n), 0) from public.nex_pip_usage where day = today) >= c.per_day then return 'all'; end if;
  fresh := u.min_at is null or u.min_at <= at - interval '1 minute';
  if not fresh and u.min_n >= 5 then return 'minute'; end if;
  insert into public.nex_pip_usage as x (user_id, day, n, min_at, min_n) values (me, today, 1, at, 1)
  on conflict (day, user_id) do update set n = x.n + 1, min_at = case when fresh then at else x.min_at end, min_n = case when fresh then 1 else x.min_n + 1 end;
  return 'ok';
end $$;

revoke all on function public.nex_pip_state(), public.nex_pip_take() from public, anon, authenticated;
grant execute on function public.nex_pip_state(), public.nex_pip_take() to authenticated;
notify pgrst, 'reload schema';
commit;
-- VERIFY (read only): select mode, per_user, per_day from public.nex_pip_config;   -- off, 30, 300
--   select has_table_privilege('authenticated', 'public.nex_pip_usage', 'select') as can_read, has_function_privilege('anon', 'public.nex_pip_take()', 'execute') as anon_can;   -- false, false
-- ROLLBACK (Yatra hides the box by itself): drop function if exists public.nex_pip_state(), public.nex_pip_take(); drop table if exists public.nex_pip_usage, public.nex_pip_config; notify pgrst, 'reload schema';
