-- APPLIED to the live project on 28 Dec 2026 (practice run first). Safe to run again. Needs scripts/sql/passkey-second-step.sql (applied).
-- WHY (28 Dec 2026): when a 6-digit code is checked by the login service (/factors/verify), the service ends every other sign-in of that person that has no code, on every device. Staff who typed a code to open Yatra
--   were signed out of Nexus on their phone and had to sign in again to clock out.
-- WHAT IT DOES: the database checks the same code from the same authenticator app itself and marks THIS sign-in (its session id) as done. Nobody is signed out anywhere.
--   1. nex_code_ok: sign-ins that passed (session, person, when). nex_code_tries: every try. Neither can be read or written from the page.
--   2. nex_check_code(code): the standard 30-second code (RFC 6238: SHA-1, 6 digits), one step of clock drift either way. A code works once. 10 wrong in 10 minutes or 30 in a day: refused until the time passes.
--      Answers {"ok":true} or {"ok":false,"why":"wrong|used|rate|none"}. The app's key never leaves the database and is never logged. 'none' = cannot be checked here: the page then uses the login service, as before.
--   3. nex_second_step_ok(): also true for a marked sign-in, for 16 hours (the same as a passkey), only while the person still has the authenticator app the code came from (an admin's Reset code ends it).
-- NOT changed: nex_set_mfa_required() still wants a login service code (aal2); setting up the app for the first time and adding a passkey still go through the login service.
-- ROLLBACK: put back nex_second_step_ok() from scripts/sql/passkey-second-step.sql, then drop function public.nex_check_code(text), public.nex_totp(text, bigint); drop table public.nex_code_ok, public.nex_code_tries.
create table if not exists public.nex_code_ok (session_id uuid primary key, user_id uuid not null, factor_id uuid not null, ok_at timestamptz not null default now());
create table if not exists public.nex_code_tries (id bigint generated always as identity primary key, user_id uuid not null, factor_id uuid not null, at timestamptz not null default now(), step bigint);
comment on column public.nex_code_tries.step is 'The 30-second step of a right code; null = a wrong code';
create index if not exists nex_code_tries_user on public.nex_code_tries (user_id, at);
alter table public.nex_code_ok enable row level security;
alter table public.nex_code_tries enable row level security;
revoke all on public.nex_code_ok, public.nex_code_tries from public, anon, authenticated;

-- the 6 digits for one 30-second step, or null when the key is not plain base32
create or replace function public.nex_totp(p_secret text, p_step bigint)
returns text language plpgsql immutable set search_path to 'public', 'extensions', 'pg_temp' as $$
declare s text := rtrim(upper(coalesce(p_secret, '')), '='); bits text := ''; k bytea := ''; h bytea; o int; i int;
begin
  if s !~ '^[A-Z2-7]{16,128}$' then return null; end if;
  for i in 1..length(s) loop bits := bits || (strpos('ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', substr(s, i, 1)) - 1)::bit(5)::text; end loop;
  for i in 0..length(bits) / 8 - 1 loop k := k || set_byte('\x00'::bytea, 0, substr(bits, i * 8 + 1, 8)::bit(8)::int); end loop;
  h := hmac(int8send(p_step), k, 'sha1');
  o := get_byte(h, 19) & 15;
  return lpad((((((get_byte(h, o) & 127)::bigint << 24) | (get_byte(h, o + 1) << 16) | (get_byte(h, o + 2) << 8) | get_byte(h, o + 3))) % 1000000)::text, 6, '0');
end $$;
revoke all on function public.nex_totp(text, bigint) from public, anon, authenticated;

create or replace function public.nex_check_code(p_code text)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare me uuid := auth.uid(); sid text := auth.jwt()->>'session_id'; f record; now_step bigint := floor(extract(epoch from clock_timestamp()) / 30); hit bigint; t bigint;
begin
  if me is null or coalesce(sid, '') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then return jsonb_build_object('ok', false, 'why', 'none'); end if;
  if not exists (select 1 from auth.sessions s where s.id = sid::uuid and s.user_id = me) then return jsonb_build_object('ok', false, 'why', 'none'); end if;   -- a sign-in that has ended
  perform pg_advisory_xact_lock(hashtext('nex_check_code'), hashtext(me::text));   -- one try at a time per person, so the counts below cannot be raced
  select id, secret into f from auth.mfa_factors where user_id = me and factor_type = 'totp' and status = 'verified' order by created_at limit 1;
  if not found or public.nex_totp(f.secret, now_step) is null then return jsonb_build_object('ok', false, 'why', 'none'); end if;
  if (select count(*) filter (where at > now() - interval '10 minutes') >= 10 or count(*) >= 30 from public.nex_code_tries where user_id = me and factor_id = f.id and step is null and at > now() - interval '1 day') then
    return jsonb_build_object('ok', false, 'why', 'rate'); end if;
  if coalesce(p_code, '') ~ '^[0-9]{6}$' then
    foreach t in array array[now_step, now_step - 1, now_step + 1] loop
      if hit is null and public.nex_totp(f.secret, t) = p_code then hit := t; end if;
    end loop;
  end if;
  if hit is null then
    insert into public.nex_code_tries (user_id, factor_id) values (me, f.id);
    return jsonb_build_object('ok', false, 'why', 'wrong');
  end if;
  if exists (select 1 from public.nex_code_tries where user_id = me and factor_id = f.id and step >= hit) then return jsonb_build_object('ok', false, 'why', 'used'); end if;
  insert into public.nex_code_tries (user_id, factor_id, step) values (me, f.id, hit);
  insert into public.nex_code_ok (session_id, user_id, factor_id) values (sid::uuid, me, f.id)
    on conflict (session_id) do update set ok_at = now(), factor_id = excluded.factor_id where nex_code_ok.user_id = excluded.user_id;
  delete from public.nex_code_ok where ok_at < now() - interval '2 days';
  delete from public.nex_code_tries where at < now() - interval '30 days';
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.nex_check_code(text) from public, anon;
grant execute on function public.nex_check_code(text) to authenticated;

-- the live body (read 28 Dec 2026) with one more way to pass, in the middle
create or replace function public.nex_second_step_ok()
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select coalesce(auth.jwt()->>'aal','') = 'aal2'
      or exists (select 1 from public.nex_code_ok k join auth.mfa_factors f on f.id = k.factor_id and f.user_id = k.user_id and f.factor_type = 'totp' and f.status = 'verified'
                 where k.session_id = case when (auth.jwt()->>'session_id') ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then (auth.jwt()->>'session_id')::uuid end and k.user_id = auth.uid() and k.ok_at > now() - interval '16 hours')
      or ( exists (
             select 1
             from jsonb_array_elements(case when jsonb_typeof(auth.jwt()->'amr') = 'array' then auth.jwt()->'amr' else '[]'::jsonb end) e
             where e->>'method' = 'passkey'
               and case when (e->>'timestamp') ~ '^[0-9]+$' then (e->>'timestamp')::bigint end
                   > extract(epoch from now())::bigint - 57600)
           and exists (select 1 from auth.mfa_factors f
                       where f.user_id = auth.uid() and f.factor_type = 'totp' and f.status = 'verified')
           and not exists (select 1 from auth.webauthn_credentials w
                           join auth.mfa_factors f on f.user_id = w.user_id and f.factor_type = 'totp' and f.status = 'verified'
                           where w.user_id = auth.uid() and w.created_at < f.created_at) )
$$;
