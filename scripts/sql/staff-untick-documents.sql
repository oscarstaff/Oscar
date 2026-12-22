-- Any signed-in staff member can untick a document (Sanny, 22 Dec 2026). Before this, only admins could delete the row.
-- Not changed: view-only accounts (a_view_only), the opening-hours lock (yatra_lock_hours), and the history (t_audit keeps the removed row and who removed it).
-- Safe to run again.
begin;
drop policy if exists nex_enrolment_docs_del on public.nex_enrolment_docs;
create policy nex_enrolment_docs_del on public.nex_enrolment_docs for delete to authenticated using ((select public.nex_open()));
commit;
-- To undo: the same policy with  using ((select public.nex_open()) and (select public.is_current_user_yatra_admin()))
