-- NOT APPLIED - needs Sanny's go-ahead. Additive only. Safe to run again.
-- Logbook handed out (placement card, Confirmed tab) and "Logbook received for" on the logbook receipts.
--
-- 1. New table nex_logbook_handouts: one row each time the front desk records which logbook they gave a student.
--    The newest row for a placement is the current one; older rows stay as history. Whether it is "wrong" is worked out by
--    the app against the enrolment's qualification at the time of looking, so a later change of course re-judges it.
--    Built like nex_student_notes (docs-placement-notes.sql) plus the opening-hours lock policy (yatra-lock-3-enforce.sql).
-- 2. New columns on nex_logbook_receipts: qualification_id (what the receipt is for), sent_qualification_id (what Yatra
--    expected it to be), sent_source ('handed_out' = from a handout, 'enrolled' = from the enrolment), and qualification_mismatch
--    (generated: both known and different). Old receipts keep null and are not back-filled.
-- Nothing is dropped or changed on existing columns.
-- ROLLOUT ORDER: apply this file FIRST, then merge the app change. The old app keeps working with these columns in place.
-- The new app needs them: until this has run, pages still load, but saving a new receipt or recording a handout fails.
begin;

create table if not exists public.nex_logbook_handouts (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.nex_students(id) on delete cascade,
  enrolment_id uuid not null references public.nex_enrolments(id) on delete cascade,
  placement_id uuid references public.nex_placements(id) on delete set null,
  qualification_id uuid not null references public.nex_qualifications(id),
  enrolled_qualification_id uuid references public.nex_qualifications(id),   -- the enrolment's course when it was handed out (a snapshot)
  note text check (note is null or length(btrim(note)) <= 1000),
  created_by text default public.current_staff_name(),
  created_at timestamptz not null default now()
);
create index if not exists nex_logbook_handouts_student_idx on public.nex_logbook_handouts (student_id, created_at desc);
create index if not exists nex_logbook_handouts_placement_idx on public.nex_logbook_handouts (placement_id, created_at desc);

alter table public.nex_logbook_handouts enable row level security;
drop policy if exists nex_logbook_handouts_sel on public.nex_logbook_handouts;
drop policy if exists nex_logbook_handouts_ins on public.nex_logbook_handouts;
drop policy if exists nex_logbook_handouts_del on public.nex_logbook_handouts;
create policy nex_logbook_handouts_sel on public.nex_logbook_handouts for select using ((select public.nex_open()));
create policy nex_logbook_handouts_ins on public.nex_logbook_handouts for insert with check ((select public.nex_open()));
-- no update policy: a handout is never edited, a new one is recorded instead. Delete: admins, or the person who recorded it within 15 minutes (Undo).
create policy nex_logbook_handouts_del on public.nex_logbook_handouts for delete using (
  (select public.nex_open()) and ((select public.is_current_user_hub_admin())
    or (created_by = public.current_staff_name() and created_at > now() - interval '15 minutes')));
-- Supabase hands new tables broad default grants; take them back first, then give only what is used (same as yatra-lock-1-schema.sql)
revoke all on public.nex_logbook_handouts from anon, public;
revoke all on public.nex_logbook_handouts from authenticated;
grant select, insert, delete on public.nex_logbook_handouts to authenticated;

-- the opening-hours lock, the same restrictive policy yatra-lock-3-enforce.sql puts on every nex_ table
drop policy if exists yatra_lock_hours on public.nex_logbook_handouts;
create policy yatra_lock_hours on public.nex_logbook_handouts as restrictive for all to authenticated
  using ((select public.yatra_lock_ok())) with check ((select public.yatra_lock_ok()));

drop trigger if exists nex_guard on public.nex_logbook_handouts;
create trigger nex_guard before insert or update on public.nex_logbook_handouts for each row execute function public.nex_guard_row();
-- A handout's time, student and snapshot are set here, not by the browser: nex_guard_row stamps created_by but not created_at, and nothing else ties the
-- columns together. Named nex_h_check so it fires after nex_guard (triggers run in name order). It runs as the signed-in user (not security definer).
create or replace function public.nex_logbook_handout_check() returns trigger language plpgsql set search_path to 'public', 'pg_temp' as $f$
declare e record;
begin
  select student_id, qualification_id into e from public.nex_enrolments where id = new.enrolment_id and deleted_at is null;
  if not found then raise exception 'That enrolment was not found'; end if;
  if new.placement_id is not null and not exists (select 1 from public.nex_placements where id = new.placement_id and enrolment_id = new.enrolment_id) then
    raise exception 'That placement does not belong to this enrolment';
  end if;
  new.created_at := now();
  new.student_id := e.student_id;
  new.enrolled_qualification_id := e.qualification_id;
  return new;
end $f$;
drop trigger if exists nex_h_check on public.nex_logbook_handouts;
create trigger nex_h_check before insert on public.nex_logbook_handouts for each row execute function public.nex_logbook_handout_check();
drop trigger if exists t_audit on public.nex_logbook_handouts;
create trigger t_audit after insert or update or delete on public.nex_logbook_handouts for each row execute function public.nex_audit_row();
drop trigger if exists t_live_ping on public.nex_logbook_handouts;
create trigger t_live_ping after insert or delete or update on public.nex_logbook_handouts for each statement execute function public.nex_live_ping_fn();

-- the view-only lock (a_view_only): copy the trigger from nex_logbook_receipts so this table uses exactly the same function,
-- without this file having to know its name. If nex_logbook_receipts has no a_view_only trigger this stops, and nothing is applied.
do $$
declare def text;
begin
  select pg_get_triggerdef(t.oid) into def from pg_trigger t
   where t.tgrelid = 'public.nex_logbook_receipts'::regclass and t.tgname = 'a_view_only' and not t.tgisinternal;
  if def is null then raise exception 'a_view_only trigger not found on nex_logbook_receipts: stop and check before applying'; end if;
  execute 'drop trigger if exists a_view_only on public.nex_logbook_handouts';
  execute regexp_replace(def, ' ON (public\.)?nex_logbook_receipts ', ' ON public.nex_logbook_handouts ');   -- the definition may or may not print the schema name
end $$;

alter table public.nex_logbook_receipts
  add column if not exists qualification_id uuid references public.nex_qualifications(id),
  add column if not exists sent_qualification_id uuid references public.nex_qualifications(id),
  add column if not exists sent_source text check (sent_source in ('handed_out','enrolled'));
alter table public.nex_logbook_receipts
  add column if not exists qualification_mismatch boolean generated always as
    (qualification_id is not null and sent_qualification_id is not null and qualification_id <> sent_qualification_id) stored;

commit;
-- ROLLBACK (revert the app change first, or saving receipts will fail): drop table public.nex_logbook_handouts; drop function if exists public.nex_logbook_handout_check(); alter table public.nex_logbook_receipts drop column qualification_mismatch, drop column sent_source, drop column sent_qualification_id, drop column qualification_id;
-- NOTE: sent_qualification_id is set by the browser and is advisory (it only drives a warning pill). If it ever has to be trusted,
-- a before insert/update trigger can recompute it from nex_logbook_handouts / nex_enrolments.
