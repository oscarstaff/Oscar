-- Yatra: no two live students with the same email AND the same phone, now also on edits, restores and saves at the same moment.
-- NOT APPLIED. Needs Sanny's go-ahead. Run in the Supabase SQL editor. Safe to run twice. Changes no rows. Takes a second.
--
-- Already live (lead-same-contact-guard.sql): a BEFORE INSERT trigger refuses a NEW student who shares one email (email or email2)
-- AND one phone (phone or phone2, last 9 digits) with a live student. Every insert path goes through it: Add lead, the call log,
-- class booking leads, imports and the SQL editor. The enrolment form never creates students (it only matches them).
--
-- What this version adds:
--   1. EDITS. Changing someone's email or phone so that it now matches another live person is refused too.
--      A pair that already shared both before the edit is left alone, so the two old pairs can still be edited (and fixed).
--   2. RESTORES. Bringing a removed student back (deleted_at cleared) is refused when a live person already has that email and phone.
--   3. SAME MOMENT. Two saves of the same email at the same moment (a double click, two tabs, two staff) wait for each other,
--      so the second one sees the first and is refused. Before, both could get through.
--   4. The error's detail names the email that clashed, so an import or a SQL editor run shows which row stopped it.
--      Staff in Yatra still see only the plain message.
--   5. An index on lower(email2) (lower(email) already has one), so the check stays quick for imports.
-- Edits that do not touch email, email2, phone, phone2 or deleted_at do not run it at all.
--
-- PREFLIGHT (read only, save the output first):  select pg_get_functiondef('public.nex_block_same_contact()'::regprocedure);
-- VERIFY (read only):  select pg_get_triggerdef(oid) from pg_trigger where tgname = 't_same_contact_guard';   -- ... BEFORE INSERT OR UPDATE OF email, email2, phone, phone2, deleted_at ...
-- ROLLBACK to the insert-only version:  run lead-same-contact-guard.sql again, then  drop index if exists public.nex_students_email2_idx;
-- Turn it off completely:  drop trigger t_same_contact_guard on public.nex_students;

begin;

create index if not exists nex_students_email2_idx on public.nex_students (lower(email2));

create or replace function public.nex_block_same_contact() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  ems text[]; d9s text[]; oems text[] := '{}'; od9s text[] := '{}'; d1 text; d2 text; k bigint; hit uuid; hit_em text; was_live boolean := false;
begin
  if new.deleted_at is not null then return new; end if;
  ems := array_remove(array[nullif(lower(btrim(coalesce(new.email, ''))), ''), nullif(lower(btrim(coalesce(new.email2, ''))), '')], null);
  d1 := right(regexp_replace(coalesce(new.phone, ''), '\D', '', 'g'), 9); if length(d1) < 8 then d1 := null; end if;
  d2 := right(regexp_replace(coalesce(new.phone2, ''), '\D', '', 'g'), 9); if length(d2) < 8 then d2 := null; end if;
  d9s := array_remove(array[d1, d2], null);
  if coalesce(cardinality(ems), 0) = 0 or coalesce(cardinality(d9s), 0) = 0 then return new; end if;

  if tg_op = 'UPDATE' and old.deleted_at is null then
    was_live := true;
    oems := array_remove(array[nullif(lower(btrim(coalesce(old.email, ''))), ''), nullif(lower(btrim(coalesce(old.email2, ''))), '')], null);
    d1 := right(regexp_replace(coalesce(old.phone, ''), '\D', '', 'g'), 9); if length(d1) < 8 then d1 := null; end if;
    d2 := right(regexp_replace(coalesce(old.phone2, ''), '\D', '', 'g'), 9); if length(d2) < 8 then d2 := null; end if;
    od9s := array_remove(array[d1, d2], null);
    if ems <@ oems and d9s <@ od9s then return new; end if;   -- no new email or phone: nothing new can clash
  end if;

  -- one save at a time for each email, so two saves at the same moment cannot both pass (held until the save commits).
  -- Emails share 256 slots, so a big import holds at most 256 locks however many rows it has.
  for k in select distinct abs(hashtext('nex_same_contact:' || x)) % 256 from unnest(ems) x order by 1 loop
    perform pg_advisory_xact_lock(4711, k::int);
  end loop;

  select s.id, coalesce(case when lower(s.email) = any(ems) then lower(s.email) end, lower(s.email2)) into hit, hit_em
    from public.nex_students s
   where s.deleted_at is null and s.id is distinct from new.id
     and (lower(s.email) = any(ems) or lower(s.email2) = any(ems))
     and (right(regexp_replace(coalesce(s.phone, ''), '\D', '', 'g'), 9) = any(d9s) or right(regexp_replace(coalesce(s.phone2, ''), '\D', '', 'g'), 9) = any(d9s))
     -- an edit leaves alone a person this record already shared an email and a phone with before the edit
     and not (was_live
              and (lower(btrim(coalesce(s.email, ''))) = any(oems) or lower(btrim(coalesce(s.email2, ''))) = any(oems))
              and (right(regexp_replace(coalesce(s.phone, ''), '\D', '', 'g'), 9) = any(od9s) or right(regexp_replace(coalesce(s.phone2, ''), '\D', '', 'g'), 9) = any(od9s)))
   limit 1;
  if hit is not null then
    raise exception 'Someone with this email and phone is already in Yatra' using errcode = '23505', detail = 'Email: ' || coalesce(hit_em, '');
  end if;
  return new;
end $$;

revoke all on function public.nex_block_same_contact() from public, anon, authenticated;

drop trigger if exists t_same_contact_guard on public.nex_students;
create trigger t_same_contact_guard before insert or update of email, email2, phone, phone2, deleted_at on public.nex_students
  for each row execute function public.nex_block_same_contact();

commit;
