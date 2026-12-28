-- APPLIED to the live project on 28 Dec 2026 (practice run first). Safe to run again.
-- WHAT IT DOES (Sanny, 28 Dec 2026): only the courses with the First Aid and CPR class (Certificate III and IV in care, and childcare) need the Google enrolment form. It leaves every other document list, so it is not counted as missing or chased there,
--   and the enrolment email of those courses asks for the student's details in the reply instead (scripts/edge/welcome-email.ts). A form somebody already sent stays on record. ROLLBACK: set active = true on the same rows.
update public.nex_doc_types set active = false where name = 'Enrolment form' and group_key not in ('care', 'childcare', 'placement') and active;
