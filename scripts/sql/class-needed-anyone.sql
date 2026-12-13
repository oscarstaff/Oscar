-- NOT APPLIED. Needs Sanny's go-ahead. Run outside Yatra opening hours (8:00 to 19:30 Sydney). Safe to run twice.
-- Class needed: anyone with Yatra access may change it (Sanny, 13 Dec 2026). Removes the team guard added by class-needed.sql Part 1.
-- The column, its check and its default stay. The existing audit trigger, view-only lock and opening-hours lock still apply to the column.
-- Run this BEFORE (or right after) the app release that opens the button to everyone: until it runs, people outside Placement, Processing and Evershine get the old error on save.

begin;
drop trigger if exists zz_enrol_class_needed_guard on public.nex_enrolments;
drop function if exists public.nex_enrol_class_needed_guard();
notify pgrst, 'reload schema';
commit;

-- CHECK after: select tgname from pg_trigger where tgrelid = 'public.nex_enrolments'::regclass and not tgisinternal and tgname like 'zz_enrol_class%';   -- no rows
-- ROLLBACK: run PART 1 of class-needed.sql again (it recreates the function and the trigger).
