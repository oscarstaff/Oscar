-- APPLIED to the live project on 29 Dec 2026. Additive only. Safe to run again.
-- Follow-up notes on the Leads > No Show tab (Sanny, 29 Dec 2026), the way the team wrote them on the booking sheet: "NA, texted (PS 20 Sep) / Texted (BL 9 Dec)".
-- New table nex_booking_notes: one row for each note, on a class booking, so a walk-in with no student record can have them too. Who and when are set by the database.
-- Read and add: anyone who can open Yatra. Delete: the person who wrote it, or a Yatra admin. No editing. Nothing else in the database changes.
-- ROLLOUT: run this first, then merge the page. Before it has run the page shows the list without notes.
-- ROLLBACK: drop table public.nex_booking_notes;
create table if not exists public.nex_booking_notes (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.nex_class_bookings(id) on delete cascade,
  body text not null check (length(btrim(body)) between 1 and 1000),
  created_by text not null default public.current_staff_name(),
  created_at timestamptz not null default now()
);
create index if not exists nex_booking_notes_booking_idx on public.nex_booking_notes (booking_id, created_at);
alter table public.nex_booking_notes enable row level security;
drop policy if exists nex_booking_notes_sel on public.nex_booking_notes;
drop policy if exists nex_booking_notes_ins on public.nex_booking_notes;
drop policy if exists nex_booking_notes_del on public.nex_booking_notes;
create policy nex_booking_notes_sel on public.nex_booking_notes for select to authenticated using ((select public.nex_open()));
create policy nex_booking_notes_ins on public.nex_booking_notes for insert to authenticated with check ((select public.nex_open()));
create policy nex_booking_notes_del on public.nex_booking_notes for delete to authenticated using ((select public.nex_open()) and ((select public.is_current_user_yatra_admin()) or created_by = public.current_staff_name()));
-- the opening-hours lock, as on every other nex_ table
drop policy if exists yatra_lock_hours on public.nex_booking_notes;
create policy yatra_lock_hours on public.nex_booking_notes as restrictive for all to authenticated using ((select public.yatra_lock_ok())) with check ((select public.yatra_lock_ok()));
-- the default grants are broad: take them back, then give only what is used. The browser cannot send the time, or change a note.
revoke all on public.nex_booking_notes from public, anon, authenticated;
grant select, delete on public.nex_booking_notes to authenticated;
grant insert (booking_id, body, created_by) on public.nex_booking_notes to authenticated;
drop trigger if exists a_view_only on public.nex_booking_notes;
create trigger a_view_only before insert or delete or update on public.nex_booking_notes for each row execute function public.nex_view_only_guard();
drop trigger if exists nex_guard on public.nex_booking_notes;   -- stamps created_by with the signed-in person
create trigger nex_guard before insert or update on public.nex_booking_notes for each row execute function public.nex_guard_row();
drop trigger if exists t_audit on public.nex_booking_notes;
create trigger t_audit after insert or delete or update on public.nex_booking_notes for each row execute function public.nex_audit_row();
drop trigger if exists t_live_ping on public.nex_booking_notes;
create trigger t_live_ping after insert or delete or update on public.nex_booking_notes for each statement execute function public.nex_live_ping_fn();
notify pgrst, 'reload schema';
