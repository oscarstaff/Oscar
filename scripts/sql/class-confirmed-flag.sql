-- APPLIED to the live project on 31 Dec 2026 (tested first on a copy, then a practice run). Confirmation status on a class booking: did the student say they are coming? (Sanny, 31 Dec 2026)
-- MEANING SINCE yatra 401: false = CS, the confirmation was sent and they have not replied yet (it was N, said no, for one hour and nobody had used it).
-- WHAT IT DOES: three new columns on nex_class_bookings. confirmed: true = Y, they said yes; false = N, they said no; null = not asked yet.
--   confirmed_by and confirmed_at are written by the database, never by the page, so they always say who really pressed it.
-- NOTHING OLD CHANGES: every booking starts as "not asked yet". A booking moved to another day is a new booking, so it is asked again.
-- WHO: the rules of nex_class_bookings as they are (any staff member who may change a booking; view-only staff and closed hours are refused).
-- Safe to run again. Run before or after the page: the page shows the column only once it is here.
-- ROLLBACK: drop trigger zz_confirm_stamp on public.nex_class_bookings; drop function public.nex_class_confirm_stamp(); alter table public.nex_class_bookings drop column confirmed, drop column confirmed_by, drop column confirmed_at;
begin;
set local lock_timeout = '5s';
alter table public.nex_class_bookings add column if not exists confirmed boolean, add column if not exists confirmed_by text, add column if not exists confirmed_at timestamptz;
comment on column public.nex_class_bookings.confirmed is 'Did the student say they are coming? true = yes, false = no, null = not asked yet.';

create or replace function public.nex_class_confirm_stamp() returns trigger language plpgsql set search_path to 'public', 'pg_temp' as $$
begin
  if tg_op = 'UPDATE' and new.confirmed is not distinct from old.confirmed then
    new.confirmed_by := old.confirmed_by; new.confirmed_at := old.confirmed_at;
  elsif new.confirmed is null then
    new.confirmed_by := null; new.confirmed_at := null;
  else
    new.confirmed_by := coalesce(nullif(btrim(public.current_staff_name()), ''), 'System'); new.confirmed_at := now();
  end if;
  return new;
end $$;
revoke all on function public.nex_class_confirm_stamp() from public, anon, authenticated;
drop trigger if exists zz_confirm_stamp on public.nex_class_bookings;
create trigger zz_confirm_stamp before insert or update on public.nex_class_bookings for each row execute function public.nex_class_confirm_stamp();
notify pgrst, 'reload schema';
commit;
