-- Signature name choice (21 Dec 2026, Sanny): each staff member picks how their name signs off emails to students.
-- NOT APPLIED. Run on the live project (Sydney) only with Sanny's go-ahead.
--
-- For "Testing Yuzu" the four styles are:
--   initial_last   T. Yuzu        (the default when nothing is chosen, Sanny 21 Dec 2026)
--   first          Testing
--   full           Testing Yuzu   (the whole name as stored, middle names included)
--   first_initial  Testing Y
-- First name = first word of staff_name. Last name = last word, or the last two words when sign_last_words = 2
-- (for surnames like "Gharti Magar"); only used when the name has three or more words. A one-word name signs as itself.
-- Keep in step: signName() in pipeline/pl-core.js builds the same text for the profile preview.
--
-- Who can change it: the person themselves (policy sc_self_write) and hub admins (sc_admin_write). The guard trigger
-- guard_staff_credentials only blocks name, team and permission changes, so these columns pass it.
-- Rollback: drop function public.staff_sign_name(text); alter table public.staff_credentials drop column sign_style, drop column sign_last_words;

alter table public.staff_credentials
  add column if not exists sign_style text,
  add column if not exists sign_last_words smallint;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'staff_credentials_sign_style_chk') then
    alter table public.staff_credentials add constraint staff_credentials_sign_style_chk
      check (sign_style is null or sign_style in ('initial_last', 'first', 'full', 'first_initial'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'staff_credentials_sign_last_words_chk') then
    alter table public.staff_credentials add constraint staff_credentials_sign_last_words_chk
      check (sign_last_words is null or sign_last_words in (1, 2));
  end if;
end $$;

-- staff_credentials uses column grants (password and answer hashes are not readable), so the new columns need their own.
grant select (sign_style, sign_last_words), update (sign_style, sign_last_words) on public.staff_credentials to authenticated;

-- The sign-off text for one staff name. Returns null when the name is blank.
-- Called by the edge functions nex-send-followup (the sender) and nex-send-welcome (who added the lead).
create or replace function public.staff_sign_name(p_name text) returns text
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  nm text := btrim(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]<>&"]', '', 'g'));
  w text[];
  n int;
  st text;
  lw smallint;
  fst text;
  lst text;
  out text;
begin
  nm := regexp_replace(nm, '\s+', ' ', 'g');
  if nm = '' then return null; end if;
  select c.sign_style, c.sign_last_words into st, lw from public.staff_credentials c where c.staff_name = p_name limit 1;
  w := string_to_array(nm, ' ');
  n := array_length(w, 1);
  if n = 1 then return left(nm, 60); end if;
  fst := w[1];
  lst := case when coalesce(lw, 1) = 2 and n >= 3 then w[n - 1] || ' ' || w[n] else w[n] end;
  out := case coalesce(st, 'initial_last')
    when 'first' then fst
    when 'full' then nm
    when 'first_initial' then fst || ' ' || upper(left(lst, 1))
    else upper(left(fst, 1)) || '. ' || lst
  end;
  return left(out, 60);
end $$;
revoke all on function public.staff_sign_name(text) from public, anon;
grant execute on function public.staff_sign_name(text) to authenticated, service_role;

-- Check after running (read-only): every staff member and what they sign as now.
-- select staff_name, sign_style, sign_last_words, public.staff_sign_name(staff_name) from public.staff_credentials order by 1;
