-- NOT APPLIED. Run only with Sanny's go-ahead. Safe to run again. Changes no rows.
-- WHAT IT DOES: the Evershine team can remove a First Aid / CPR booking for good, only while it still says Booked and its class is today or later. Admins keep removing any booking.
-- Unchanged: Yatra must be open to the person, view-only accounts are refused, and every removal is written to nex_audit (t_audit).
-- ROLLBACK: drop policy nex_class_bookings_del_evershine on public.nex_class_bookings;
begin;
drop policy if exists nex_class_bookings_del_evershine on public.nex_class_bookings;
create policy nex_class_bookings_del_evershine on public.nex_class_bookings for delete to authenticated
  using ((select public.nex_open()) and (select public.nex_team_ok(array['Evershine'])) and status = 'booked'
    and exists (select 1 from public.nex_class_sessions s where s.id = session_id and s.class_date >= (now() at time zone 'Australia/Sydney')::date));
commit;
