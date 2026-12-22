-- APPLIED on Sydney 22 Dec 2026.
-- Only hub admins can switch the Yatra lock Off, Warn or On, or change its hours, rules and teams (Sanny, 22 Dec 2026). Before this, Yatra admins could too.
-- Not changed: one-day passes and the overseas list (one person at a time) stay with Yatra admins and hub admins. The lock itself, its rules and its mode are not touched.
-- One transaction, safe to run again.
begin;
drop policy if exists yl_config_admin on public.yatra_lock_config;
create policy yl_config_admin on public.yatra_lock_config for update to authenticated
  using ((select public.is_current_user_hub_admin())) with check ((select public.is_current_user_hub_admin()));

create or replace function public.yatra_lock_set_mode(p_mode text) returns jsonb
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
begin
  -- the SQL editor and the service key carry no person; anyone signed in must be a hub admin
  if coalesce(auth.role(), '') not in ('', 'service_role') and not coalesce(public.is_current_user_hub_admin(), false) then
    raise exception 'Only hub admins can change the Yatra lock.' using errcode = '42501';
  end if;
  if p_mode is null or p_mode not in ('off', 'warn', 'on') then raise exception 'Mode must be off, warn or on.' using errcode = '22023'; end if;
  update public.yatra_lock_config set mode = p_mode where id = 1;
  return jsonb_build_object('mode', p_mode);
end $function$;

-- yatra_session_state tells the lock screen whether to show the two switches. Only that word changes.
do $$
declare d text := pg_get_functiondef('public.yatra_session_state()'::regprocedure); a text := 'coalesce(public.nex_admin_ok(), false))'; b text := 'coalesce(public.is_current_user_hub_admin(), false))';
begin
  if position(b in d) > 0 then return; end if;
  if (length(d) - length(replace(d, a, ''))) <> length(a) then raise exception 'yatra_session_state is not as expected. Read it before running this.'; end if;
  execute replace(d, a, b);
end $$;
commit;
-- To undo: the same three with public.nex_admin_ok() (scripts/sql/yatra-lock-1-schema.sql line 99, yatra-lock-2-functions.sql lines 175 and 203).
