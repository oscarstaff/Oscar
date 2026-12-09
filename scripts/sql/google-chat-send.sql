-- APPLIED to live on 2026-12-09 as migration google_chat_send (after a rolled-back dry run).
-- Send to Google Chat (Yatra): chat spaces (one webhook link each), a send log, and the admin functions.
-- Run once in the Supabase SQL editor. Safe to run again. Then deploy scripts/edge/nex-send-chat.ts by hand (verify_jwt OFF; the function checks the token itself).
--
-- How the secret is kept:
--   * nex_chat_spaces holds the webhook link. RLS is on with NO policies, and staff roles have NO grants, so the browser can never read it.
--   * Only the edge function reads it (service key), and only after it has proved who the caller is.
--   * The admin list function returns the last 4 characters of the space id (the "hint"), never the link.
-- nex_chat_log keeps who sent what to which space and whether it worked. It does NOT keep the message text.

begin;

-- 0. preflight: stop with a clear message if something this file leans on is missing
do $$
begin
  if to_regprocedure('public.nex_open()') is null then raise exception 'Missing nex_open(). Run the yatra-lock files first.'; end if;
  if to_regprocedure('public.nex_admin_ok()') is null then raise exception 'Missing nex_admin_ok(). Run yatra-admin-flag.sql first.'; end if;
  if to_regprocedure('public.current_staff_name()') is null then raise exception 'Missing current_staff_name().'; end if;
  if to_regclass('public.nex_students') is null then raise exception 'Missing table nex_students.'; end if;
end $$;

-- 1. the one rule for what a Google Chat webhook link looks like (the edge function and Admin check the same shape)
create or replace function public.nex_chat_url_ok(u text) returns boolean
language sql immutable
as $$
  select coalesce(length(u) <= 700 and u ~ '^https://chat\.googleapis\.com/v1/spaces/[A-Za-z0-9_-]{4,64}/messages\?[A-Za-z0-9_%=&.~-]{10,255}$', false)
$$;

-- 2. the spaces
create table if not exists public.nex_chat_spaces (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (length(btrim(name)) between 1 and 60),
  webhook_url   text not null check (public.nex_chat_url_ok(webhook_url)),
  hint          text not null,                       -- last 4 characters of the space id, to tell links apart
  active        boolean not null default true,
  last_ok_at    timestamptz,
  last_error    text,
  last_error_at timestamptz,
  created_by    text default public.current_staff_name(),
  created_at    timestamptz not null default now(),
  updated_by    text,                                -- who last saved it (a changed link is the sensitive edit)
  updated_at    timestamptz not null default now()
);
create unique index if not exists nex_chat_spaces_name_uq on public.nex_chat_spaces (lower(btrim(name)));
create unique index if not exists nex_chat_spaces_url_uq  on public.nex_chat_spaces (webhook_url);
alter table public.nex_chat_spaces enable row level security;   -- no policies on purpose: nobody but the service key can read or write it directly
revoke all on public.nex_chat_spaces from public, anon, authenticated, service_role;
grant select, update on public.nex_chat_spaces to service_role;

-- 3. the send log (no message text)
create table if not exists public.nex_chat_log (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null default 'record' check (kind in ('record', 'test')),
  space_id    uuid references public.nex_chat_spaces(id) on delete set null,
  space_name  text not null,                         -- kept even if the space is removed later
  space_hint  text,                                  -- last 4 characters of the link used, so a changed link shows in the log
  student_id  uuid references public.nex_students(id) on delete cascade,   -- null for a test
  sent_by     text not null,
  status      text not null default 'pending' check (status in ('pending', 'sent', 'failed', 'unknown')),   -- unknown = no answer from Google (timeout or network): it may have been delivered
  http_status int,
  error       text,                                  -- a short code such as chat_gone, never the link
  note_chars  int,
  msg_chars   int,
  created_at  timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists nex_chat_log_student on public.nex_chat_log (student_id, space_id, created_at desc);
create index if not exists nex_chat_log_sender  on public.nex_chat_log (sent_by, created_at desc);
alter table public.nex_chat_log enable row level security;
revoke all on public.nex_chat_log from public, anon, authenticated, service_role;
grant select on public.nex_chat_log to authenticated;
grant select, insert, update on public.nex_chat_log to service_role;
drop policy if exists nex_chat_log_sel on public.nex_chat_log;
create policy nex_chat_log_sel on public.nex_chat_log for select to authenticated using ((select public.nex_open()) and (select public.nex_admin_ok()));

-- the opening-hours lock also covers this table, when the lock is installed
do $$
begin
  if to_regprocedure('public.yatra_lock_ok()') is not null then
    execute 'drop policy if exists yatra_lock_hours on public.nex_chat_log';
    execute 'create policy yatra_lock_hours on public.nex_chat_log as restrictive for all to authenticated using ((select public.yatra_lock_ok())) with check ((select public.yatra_lock_ok()))';
  end if;
end $$;

-- 4. functions. All run as the owner, so the tables above stay closed to staff roles.

-- 4a. the spaces staff can pick: names only
create or replace function public.nex_chat_spaces_list()
returns table (id uuid, name text)
language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  if not coalesce(public.nex_open(), false) then raise exception 'Not allowed' using errcode = '42501'; end if;
  return query select s.id, s.name from public.nex_chat_spaces s where s.active order by lower(s.name);
end $$;

-- 4b. the spaces for the Admin card. NEVER returns the link.
create or replace function public.nex_chat_spaces_admin()
returns table (id uuid, name text, hint text, active boolean, last_ok_at timestamptz, last_error text, last_error_at timestamptz, created_by text, created_at timestamptz)
language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
  if not coalesce(public.nex_open(), false) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if not coalesce(public.nex_admin_ok(), false) then raise exception 'Only admins can see chat space settings.' using errcode = '42501'; end if;
  return query select s.id, s.name, s.hint, s.active, s.last_ok_at, s.last_error, s.last_error_at, s.created_by, s.created_at
                 from public.nex_chat_spaces s order by lower(s.name);
end $$;

-- 4c. add or change a space. p_id null = add. On a change, a blank link keeps the current one.
create or replace function public.nex_chat_space_save(p_id uuid default null, p_name text default null, p_url text default null, p_active boolean default true)
returns uuid
language plpgsql volatile security definer set search_path = public, pg_temp
as $$
declare
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  v_url  text := nullif(btrim(coalesce(p_url, '')), '');
  v_old  public.nex_chat_spaces%rowtype;
  v_ok   boolean := true;
  v_id   uuid;
  v_hint text;
  v_con  text;
begin
  if not coalesce(public.nex_open(), false) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if not coalesce(public.nex_admin_ok(), false) then raise exception 'Only admins can change chat spaces.' using errcode = '42501'; end if;
  if to_regprocedure('public.yatra_lock_ok()') is not null then
    execute 'select public.yatra_lock_ok()' into v_ok;
    if not coalesce(v_ok, false) then raise exception 'Yatra is closed or locked for you right now.' using errcode = '42501'; end if;
  end if;
  if length(v_name) < 1 or length(v_name) > 60 then raise exception 'The space name must be 1 to 60 characters.' using errcode = '22023'; end if;
  if v_url is not null and not public.nex_chat_url_ok(v_url) then
    raise exception 'That is not a Google Chat webhook link. Copy it again from the space''s Webhooks setting.' using errcode = '22023';
  end if;
  if v_url is not null then v_hint := right(substring(v_url from '/spaces/([A-Za-z0-9_-]+)/messages'), 4); end if;

  if p_id is null then
    if v_url is null then raise exception 'The webhook link is required when you add a space.' using errcode = '22023'; end if;
    insert into public.nex_chat_spaces (name, webhook_url, hint, active)
      values (v_name, v_url, v_hint, coalesce(p_active, true))
      returning id into v_id;
    return v_id;
  end if;

  select * into v_old from public.nex_chat_spaces where id = p_id for update;
  if not found then raise exception 'That chat space was not found. Reload the page.' using errcode = 'P0002'; end if;
  update public.nex_chat_spaces set
      name        = v_name,
      active      = coalesce(p_active, active),
      webhook_url = coalesce(v_url, webhook_url),
      hint        = coalesce(v_hint, hint),
      last_error    = case when v_url is not null and v_url is distinct from v_old.webhook_url then null else last_error end,
      last_error_at = case when v_url is not null and v_url is distinct from v_old.webhook_url then null else last_error_at end,
      updated_by  = public.current_staff_name(),
      updated_at  = now()
    where id = p_id;
  return p_id;
exception
  when unique_violation then
    get stacked diagnostics v_con = constraint_name;
    if v_con = 'nex_chat_spaces_url_uq' then raise exception 'That link is already used by another chat space.' using errcode = '23505'; end if;
    raise exception 'A chat space with that name already exists.' using errcode = '23505';
  when check_violation or not_null_violation then
    raise exception 'The chat space could not be saved. Check the name and the link.' using errcode = '22023';   -- fixed words: the default message would repeat the row, link included
end $$;

-- 4d. remove a space (the log keeps its name; the link goes with the row)
create or replace function public.nex_chat_space_delete(p_id uuid)
returns void
language plpgsql volatile security definer set search_path = public, pg_temp
as $$
declare v_ok boolean := true;
begin
  if not coalesce(public.nex_open(), false) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if not coalesce(public.nex_admin_ok(), false) then raise exception 'Only admins can change chat spaces.' using errcode = '42501'; end if;
  if to_regprocedure('public.yatra_lock_ok()') is not null then
    execute 'select public.yatra_lock_ok()' into v_ok;
    if not coalesce(v_ok, false) then raise exception 'Yatra is closed or locked for you right now.' using errcode = '42501'; end if;
  end if;
  delete from public.nex_chat_spaces where id = p_id;
end $$;

-- 5. who may call what
revoke all on function public.nex_chat_spaces_list()  from public, anon;
revoke all on function public.nex_chat_spaces_admin() from public, anon;
revoke all on function public.nex_chat_space_save(uuid, text, text, boolean) from public, anon;
revoke all on function public.nex_chat_space_delete(uuid) from public, anon;
grant execute on function public.nex_chat_spaces_list()  to authenticated;
grant execute on function public.nex_chat_spaces_admin() to authenticated;
grant execute on function public.nex_chat_space_save(uuid, text, text, boolean) to authenticated;
grant execute on function public.nex_chat_space_delete(uuid) to authenticated;

commit;

-- Tell the API about the new tables and functions without waiting:
--   notify pgrst, 'reload schema';

-- ROLLBACK (run only to undo this file; it deletes the spaces and the send log):
-- begin;
--   drop function if exists public.nex_chat_space_delete(uuid);
--   drop function if exists public.nex_chat_space_save(uuid, text, text, boolean);
--   drop function if exists public.nex_chat_spaces_admin();
--   drop function if exists public.nex_chat_spaces_list();
--   drop table if exists public.nex_chat_log;
--   drop table if exists public.nex_chat_spaces;
--   drop function if exists public.nex_chat_url_ok(text);
-- commit;
