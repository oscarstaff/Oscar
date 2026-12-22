-- AFTER RUNNING THIS FILE AGAIN, run yatra-lock-hub-only.sql again: it lets only hub admins change the lock for everyone, and this file would undo that.
-- NOT APPLIED - needs Sanny's go-ahead.
-- Yatra lock, step 2 of 5: the rules and the functions that answer "may this person use Yatra right now?".
-- Needs yatra-lock-1-schema.sql first. Safe to run again. Nothing is refused by this file alone: steps 3, 4 and 5 call these functions,
-- and even then only while yatra_lock_config.mode = 'on'.
--
-- THE RULES (all judged on SERVER time, Australia/Sydney; the browser clock is never used). Yatra is usable only when ALL are true:
--   1. Window:   opens <= Sydney time < closes (08:00 to 19:30), every day Monday to Sunday.
--   2. Rostered: a roster_shifts row for the person's Sydney date with status 'assigned' or 'pending_release' ('open' never counts),
--                names matched with trim + lower case + collapsed spaces on both sides, AND that shift's week is published
--                (roster_published.week_start = the Monday of shift_date) while require_published is true.
--                Overnight: a shift dated yesterday whose end_time <= start_time still counts until its end time. Only a shift that ends
--                AFTER the opening time can matter here (the window test below runs first), and the shift editor cannot make one today.
--                A one-day admin pass (yatra_lock_passes) counts as rostered.
--   3. Clocked in: the person's latest clock_log row (exact staff_name) is action 'in' AND its Sydney date is today
--                (a forgotten 'in' from yesterday fails, except for the overnight shift above).
--   Clock-out locks Yatra on the next check on screen. In the database, saves are still accepted for grace_seconds (90) after a clock-out
--   or after the closing time, so a save already on its way is not lost. The shift end time does NOT lock it (overtime is fine).
--   THE CLOCK-IN RULE IS A POLICY CONTROL, NOT A SECURITY ONE: a signed-in person can write their own 'in' row to clock_log by REST, so a
--   determined person can satisfy rule 3 (the existing clock_log triggers only limit how far the time can be moved). Rules 1 and 2 are firm,
--   but only once roster-published-lead-only.sql is applied: until then ANY signed-in person can publish a week. A Yatra admin can also add a
--   one-day pass for themselves (passes are admin-written); every pass is logged with who added it.
-- Exemptions: ADMINS ARE NOT EXEMPT. The only bypass in the database is no auth at all (auth.uid() is null: SQL editor, cron, edge function
-- with the service key), the same as the clock_log triggers. People in yatra_lock_exempt (overseas) skip all three rules.
-- Break-glass: `update public.yatra_lock_config set mode = 'off';` in the SQL editor, or an admin uses yatra_lock_set_mode() from the lock screen.
--   (If the audit trigger ever gets in the way: alter table public.yatra_lock_config disable trigger yatra_lock_config_audit; update ...; then enable it again.)

begin;

-- Refuse to run if an earlier step has not been applied
do $$ begin
  if to_regclass('public.yatra_lock_config') is null or to_regclass('public.yatra_lock_passes') is null or to_regclass('public.yatra_lock_exempt') is null or to_regclass('public.yatra_lock_log') is null then
    raise exception 'Run yatra-lock-1-schema.sql first.';
  end if;
end $$;

-- 1. the full answer for the signed-in person, as jsonb. Read-only. p_with_grace widens the closing edge (and a just-made clock-out)
--    by grace_seconds, so a save that was already on its way at 19:30 is not refused; the on-screen check uses false.
create or replace function public.yatra_lock_eval(p_with_grace boolean default false)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  cfg      public.yatra_lock_config%rowtype;
  v_tz     constant text := 'Australia/Sydney';
  v_today  date := (now() at time zone 'Australia/Sydney')::date;
  v_time   time := (now() at time zone 'Australia/Sydney')::time;
  v_grace  interval := interval '0';
  v_close  time;
  v_name   text;
  v_key    text;
  v_team   text;
  sh       record;
  lastc    record;
  v_any    boolean := false;      -- some roster row exists for today (even if its week is not published)
  v_found  boolean := false;      -- a qualifying shift or a pass
  v_night  boolean := false;      -- the qualifying shift is yesterday's overnight one
  v_pass   boolean := false;
  v_shift  jsonb := null;
  v_since  timestamptz := null;
  v_outat  timestamptz := null;
  base     jsonb;
begin
  select * into cfg from public.yatra_lock_config where id = 1;
  if not found then
    return jsonb_build_object('ok', true, 'reason', 'no_config', 'mode', 'off', 'today', v_today);
  end if;
  if p_with_grace then v_grace := make_interval(secs => cfg.grace_seconds); end if;
  v_close := case when cfg.closes + v_grace < cfg.closes then time '23:59:59.999999' else cfg.closes + v_grace end;   -- no wrap past midnight
  base := jsonb_build_object('mode', cfg.mode, 'today', v_today, 'opens', to_char(cfg.opens, 'HH24:MI'), 'closes', to_char(cfg.closes, 'HH24:MI'),
                             'next_open_day', case when v_time < cfg.opens then 'today' else 'tomorrow' end,
                             'exempt', false, 'shift', null::jsonb, 'clocked_since', null::timestamptz);

  -- no login at all (SQL editor, cron, service key): not a person, never locked
  if auth.uid() is null then return base || jsonb_build_object('ok', true, 'reason', 'service'); end if;

  v_name := public.current_staff_name();
  if v_name is null or btrim(v_name) = '' then return base || jsonb_build_object('ok', false, 'reason', 'no_staff_record'); end if;
  v_key := public.yatra_lock_norm(v_name);

  -- only_teams: when it lists teams, everyone outside them is treated as open
  if cfg.only_teams is not null and cardinality(cfg.only_teams) > 0 then
    select c.team into v_team from public.staff_credentials c where public.yatra_lock_norm(c.staff_name) = v_key limit 1;
    if not exists (select 1 from unnest(cfg.only_teams) t where public.yatra_lock_norm(t) = public.yatra_lock_norm(v_team)) then
      return base || jsonb_build_object('ok', true, 'reason', 'team_not_locked');
    end if;
  end if;

  -- overseas: skips all three rules
  if exists (select 1 from public.yatra_lock_exempt x where public.yatra_lock_norm(x.staff_name) = v_key) then
    return base || jsonb_build_object('ok', true, 'reason', 'overseas_exempt', 'exempt', true);
  end if;

  -- rule 1: the window
  if v_time < cfg.opens or v_time >= v_close then
    return base || jsonb_build_object('ok', false, 'reason', 'outside_hours');
  end if;

  -- rule 2: rostered (or a pass), and the week is published
  v_pass := exists (select 1 from public.yatra_lock_passes p where p.pass_date = v_today and public.yatra_lock_norm(p.staff_name) = v_key);
  for sh in
    select s.shift_date, s.start_time, s.end_time, coalesce(s.is_remote, false) as is_remote,
           exists (select 1 from public.roster_published rp where rp.week_start = date_trunc('week', s.shift_date::timestamp)::date) as published
      from public.roster_shifts s
     where s.shift_date in (v_today, v_today - 1)
       and s.status in ('assigned', 'pending_release')
       and public.yatra_lock_norm(s.staff_name) = v_key
       and (s.shift_date = v_today or (s.end_time <= s.start_time and v_time < s.end_time))
     order by s.shift_date desc, s.start_time
  loop
    v_any := true;
    if (not cfg.require_published) or sh.published then
      if not v_found then
        v_found := true; v_night := sh.shift_date < v_today;
        v_shift := jsonb_build_object('date', sh.shift_date, 'start', to_char(sh.start_time, 'HH24:MI'), 'end', to_char(sh.end_time, 'HH24:MI'), 'remote', sh.is_remote);
      end if;
    end if;
  end loop;
  base := base || jsonb_build_object('shift', v_shift, 'pass', v_pass);
  if not v_found and not v_pass then
    return base || jsonb_build_object('ok', false, 'reason', case when v_any then 'week_not_published' else 'not_rostered' end);
  end if;

  -- rule 3: clocked in today (exact staff_name; the newest punch decides)
  if cfg.require_clock_in then
    select action, ts into lastc from public.clock_log where staff_name = v_name order by ts desc limit 1;
    if not found then
      return base || jsonb_build_object('ok', false, 'reason', 'not_clocked_in');
    end if;
    if lastc.action <> 'in' then
      if (lastc.ts at time zone v_tz)::date = v_today then
        if p_with_grace and now() - lastc.ts <= v_grace then
          return base || jsonb_build_object('ok', true, 'reason', 'grace');
        end if;
        return base || jsonb_build_object('ok', false, 'reason', 'clocked_out', 'clocked_out_at', lastc.ts);
      end if;
      return base || jsonb_build_object('ok', false, 'reason', 'not_clocked_in');
    end if;
    if (lastc.ts at time zone v_tz)::date <> v_today and not v_night then
      return base || jsonb_build_object('ok', false, 'reason', 'not_clocked_in');
    end if;
    v_since := lastc.ts;
  end if;

  return base || jsonb_build_object('ok', true, 'reason', null::text, 'clocked_since', v_since);
end $$;

-- 2. what the Yatra page asks (on boot, every minute, on focus). Volatile because it writes the log:
--    - in Warn and On mode a failed check is logged once per person and reason per 30 minutes,
--    - an overseas person is logged once per day (reason 'overseas_exempt') so Sanny can review who worked outside the rules.
create or replace function public.yatra_session_state()
returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp
as $$
declare
  r jsonb; v_mode text; v_name text; v_why text; v_today date := (now() at time zone 'Australia/Sydney')::date;
begin
  r := public.yatra_lock_eval(false);
  v_mode := coalesce(r->>'mode', 'off');
  v_name := public.current_staff_name();
  v_why  := r->>'reason';
  if auth.uid() is not null and v_name is not null and v_mode <> 'off' then
    if (r->>'ok')::boolean is false then
      -- one at a time per person and reason, so two calls at once cannot both pass the "not logged yet" test and write twice
      perform pg_advisory_xact_lock(hashtextextended(v_name || ':' || v_why, 0));
      if not exists (select 1 from public.yatra_lock_log l where l.staff_name = v_name and l.reason = v_why and l.at > now() - interval '30 minutes') then
        insert into public.yatra_lock_log (staff_name, reason, mode, detail) values (v_name, v_why, v_mode, r - 'mode');
      end if;
    elsif v_why = 'overseas_exempt' then
      perform pg_advisory_xact_lock(hashtextextended(v_name || ':overseas_exempt', 0));
      if not exists (select 1 from public.yatra_lock_log l where l.staff_name = v_name and l.reason = 'overseas_exempt' and (l.at at time zone 'Australia/Sydney')::date = v_today) then
        insert into public.yatra_lock_log (staff_name, reason, mode, detail) values (v_name, 'overseas_exempt', v_mode, null);
      end if;
    end if;
  end if;
  return r || jsonb_build_object('server_now', extract(epoch from now()), 'enforced', v_mode = 'on', 'admin', auth.uid() is not null and coalesce(public.nex_admin_ok(), false));
end $$;

-- 3. the yes/no the database rules use. True unless mode = 'on'. Honours grace_seconds. Fails CLOSED in 'on' (an error means no),
--    so if this ever misbehaves, the break-glass is the SQL editor line at the top of this file.
create or replace function public.yatra_lock_ok()
returns boolean
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare v_mode text; r jsonb;
begin
  select mode into v_mode from public.yatra_lock_config where id = 1;
  if v_mode is distinct from 'on' then return true; end if;
  if auth.uid() is null then return true; end if;
  begin
    r := public.yatra_lock_eval(true);
  exception when others then
    return false;
  end;
  return coalesce((r->>'ok')::boolean, false);
end $$;

-- 4. break-glass: an admin switches the lock off or to warn from the lock screen. NOT blocked by the lock (it never calls yatra_lock_ok).
create or replace function public.yatra_lock_set_mode(p_mode text)
returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp
as $$
begin
  if not coalesce(public.nex_admin_ok(), false) then raise exception 'Only admins can change the Yatra lock.' using errcode = '42501'; end if;
  if p_mode is null or p_mode not in ('off', 'warn', 'on') then raise exception 'Mode must be off, warn or on.' using errcode = '22023'; end if;
  update public.yatra_lock_config set mode = p_mode where id = 1;   -- the audit trigger from step 1 writes the 'mode_changed' log row
  return jsonb_build_object('mode', p_mode);
end $$;

-- 5. who may call what
revoke all on function public.yatra_lock_eval(boolean) from public, anon;
revoke all on function public.yatra_session_state()    from public, anon;
revoke all on function public.yatra_lock_ok()          from public, anon;
revoke all on function public.yatra_lock_set_mode(text) from public, anon;
grant execute on function public.yatra_lock_eval(boolean) to authenticated, service_role;
grant execute on function public.yatra_session_state()    to authenticated, service_role;
grant execute on function public.yatra_lock_ok()          to authenticated, service_role;
grant execute on function public.yatra_lock_set_mode(text) to authenticated, service_role;

commit;

-- CHECKS (read only; run as yourself in the SQL editor they return "service" because there is no login):
--   select public.yatra_lock_eval(false);
-- To test a person, use Yatra in Warn mode: Yatra > Admin > Opening hours lock shows who WOULD have been locked.

-- ROLLBACK:
-- STEP 0: run the STEP 5 rollback FIRST (nex_open() and nex_lead_open() call yatra_lock_ok()), then the step 4 and step 3 rollbacks, then this one.
-- begin;
--   update public.yatra_lock_config set mode = 'off';
--   drop function if exists public.yatra_lock_set_mode(text);
--   drop function if exists public.yatra_lock_ok();      -- steps 5, 4 and 3 first (they call it)
--   drop function if exists public.yatra_session_state();
--   drop function if exists public.yatra_lock_eval(boolean);
-- commit;
