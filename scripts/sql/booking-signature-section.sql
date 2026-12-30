-- APPLIED to the live project on 30 Dec 2026 (practice run first). Safe to run again. One transaction. Changes no rows.
-- WHAT IT DOES (Sanny, 30 Dec 2026): a booking on a renewal and signature day can say the person is coming for a Signature (nex_class_bookings.sections may hold 'signature', beside info, first_aid, cpr and manual).
--   Nothing else reads it: the class emails go to full class days only, and the booking sheet shows the word as it is.
-- ROLLBACK (only when no booking holds it): the same two lines without 'signature'.
begin;
set local lock_timeout = '5s';
alter table public.nex_class_bookings drop constraint if exists nex_class_bookings_sections_ok;
alter table public.nex_class_bookings add constraint nex_class_bookings_sections_ok check (sections is null or sections <@ array['info', 'first_aid', 'cpr', 'manual', 'signature']);
commit;
