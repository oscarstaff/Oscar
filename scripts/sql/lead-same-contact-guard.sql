-- Yatra: no second student with the same email AND the same phone.
-- Run in the Supabase SQL editor. Safe to run twice. Takes a moment, changes no rows.
--
-- What it does: before a new student is inserted, look for a live (not removed) student that shares
-- BOTH one email (email or email2) AND one phone (phone or phone2, compared on the last 9 digits).
-- If there is one, the insert is refused with a plain message. It names nobody.
-- It only runs on INSERT, so people already in Yatra (including any existing pairs) and every edit are untouched.
-- The Add lead form checks the same thing first, so staff see the friendly red box, not this message.
--
-- Undo:  drop trigger t_same_contact_guard on public.nex_students;

create or replace function public.nex_block_same_contact() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  ems text[]; d9s text[]; d1 text; d2 text;
begin
  if new.deleted_at is not null then return new; end if;
  ems := array_remove(array[nullif(lower(btrim(coalesce(new.email, ''))), ''), nullif(lower(btrim(coalesce(new.email2, ''))), '')], null);
  d1 := right(regexp_replace(coalesce(new.phone, ''), '\D', '', 'g'), 9); if length(d1) < 8 then d1 := null; end if;
  d2 := right(regexp_replace(coalesce(new.phone2, ''), '\D', '', 'g'), 9); if length(d2) < 8 then d2 := null; end if;
  d9s := array_remove(array[d1, d2], null);
  if coalesce(cardinality(ems), 0) = 0 or coalesce(cardinality(d9s), 0) = 0 then return new; end if;
  if exists (
    select 1 from public.nex_students s
     where s.deleted_at is null and s.id is distinct from new.id
       and (lower(s.email) = any(ems) or lower(s.email2) = any(ems))
       and (right(regexp_replace(coalesce(s.phone, ''), '\D', '', 'g'), 9) = any(d9s) or right(regexp_replace(coalesce(s.phone2, ''), '\D', '', 'g'), 9) = any(d9s))
  ) then
    raise exception 'Someone with this email and phone is already in Yatra' using errcode = '23505';
  end if;
  return new;
end $$;

revoke all on function public.nex_block_same_contact() from public, anon, authenticated;

drop trigger if exists t_same_contact_guard on public.nex_students;
create trigger t_same_contact_guard before insert on public.nex_students
  for each row execute function public.nex_block_same_contact();
