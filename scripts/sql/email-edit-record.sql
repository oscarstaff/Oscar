-- APPLIED 26 Dec 2026, just before Yatra 347. Asked by Sanny 26 Dec 2026: keep the wording Yatra wrote next to the wording that was sent, for every follow-up email. Run it BEFORE deploying nex-send-followup.
-- orig_subject and orig_body are filled by the edge function only. Emails sent before this stay empty (shown as "Not recorded").
-- Nobody signed in can add, change or delete a row: there was no policy for it already, and now no grant either. The service role (the edge function) and the student wipe are not affected.
-- ROLLBACK: alter table public.nex_email_log drop column orig_subject, drop column orig_body; grant insert, update, delete on public.nex_email_log to authenticated;
set local lock_timeout = '5s';
alter table public.nex_email_log add column if not exists orig_subject text, add column if not exists orig_body text;
revoke insert, update, delete, truncate on public.nex_email_log from anon, authenticated;
