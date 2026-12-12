-- NOT APPLIED. Do not run on the live project until Sanny has confirmed it.
-- YatraLine: Placement Status and "already has First Aid and CPR" on the enrolment, and Full course / Class only on the person.
-- Additive and safe to run more than once. Nothing here rewrites existing rows (everything stays "not set" / false until someone fills it in).
--
-- What it does:
--   1. nex_enrolments.plc_status       text, 'yes' or 'no', null = not set.   The Placement Status staff set on the New lead form and on Edit enrolment.
--                                      NOT called placement_status: that name is already nex_payment_queue.placement_status (plc_interested, plc_nyc ...),
--                                      and the History labels in pl-students.js map that name to the payment queue list. The two are separate on purpose.
--   2. nex_enrolments.has_first_aid    boolean, default false.   The student already holds First Aid and CPR, so they need no class before the placement email.
--   3. nex_students.course_type        text, 'full' or 'class_only', null = not set.   A fact about the person, not about one enrolment: asked once when a class
--                                      is booked (if the record does not have it yet) and editable on Edit contact. A 'class_only' student is never prompted
--                                      for the placement email, however many enrolments they have.
--   4. A small partial index so the Overview can find "Placement Status = Yes" enrolments quickly.
--
-- Not changed (checked, nothing to do):
--   * No new table, view, function or trigger. nex_placement_queue and nex_placement_ready list their columns by name, so they are untouched.
--   * Row level security is per row, not per column, so the existing nex_enrolments and nex_students policies (and the restrictive yatra_lock_hours policy from
--     yatra-lock-3-enforce.sql, which names both tables) already cover the new columns. Same people can change them as can change an enrolment or a contact today.
--   * Table-level grants cover new columns. If the project ever switched to column-level grants, run the check in the preflight below.
--   * wipe-student.sql deletes whole nex_enrolments and nex_students rows, so it needs no change.
--   * Audit: nex_audit is written by a row trigger that records the whole changed row, so the new columns show up in History by themselves
--     (the app gives them plain labels in AUD_LABEL). Confirm with preflight query 2.
--   * No email is sent or queued by this file. The placement email is still sent by hand from the app (edge function nex-send-placement-docs).
--
-- Release order: this file first, then merge the app. The app also works before this file is run: it asks the database once whether the columns exist
-- (psReady() in pl-core.js, which probes both tables) and, until they do, hides the new fields and shows no placement prompt and no error.
--
-- Preflight (read only, run these first and look at the answers):
--   1. select table_name, column_name from information_schema.columns where table_schema = 'public' and table_name in ('nex_enrolments', 'nex_students') and column_name in ('plc_status', 'has_first_aid', 'course_type');
--        -- expect no rows before this file, three rows after
--   2. select tgname, pg_get_triggerdef(oid) from pg_trigger where tgrelid in ('public.nex_enrolments'::regclass, 'public.nex_students'::regclass) and not tgisinternal;
--        -- expect the audit trigger (nex_audit_row) and nex_guard_row to be row level and not limited to "update of <columns>"; if one lists columns, add the new ones
--   3. select table_name, grantee, privilege_type, column_name from information_schema.column_privileges where table_schema = 'public' and table_name in ('nex_enrolments', 'nex_students') and grantee = 'authenticated' and column_name in ('stage', 'fee', 'phone2');
--        -- expect update and insert for these (table-level grants). If they are listed per column, grant the new columns the same way:
--        --   grant select, insert, update (plc_status, has_first_aid) on public.nex_enrolments to authenticated;
--        --   grant select, insert, update (course_type) on public.nex_students to authenticated;
--   4. select policyname, cmd, roles, permissive, qual, with_check from pg_policies where tablename in ('nex_enrolments', 'nex_students');
--        -- expect row-level policies only (no policy that lists columns), and the restrictive yatra_lock_hours policy on both. Nobody gains access to these columns that they did not have to the row.
--   5. select viewname from pg_views where schemaname = 'public' and definition ~* 'nex_enrolments|nex_students';
--        -- then read each hit (select pg_get_viewdef('public.<view>'::regclass)) for "select *" / "e.*" / "s.*". The owner-run views nex_placement_queue and nex_placement_ready bypass
--        -- row level security: nex_placement_queue lists its columns by name (checked in placement-queue-placement-calls.sql), so the new columns do not leak through it.
--        -- A view that does select * from either table would expose the new columns to everyone who can read the view: change it to name its columns before running this file.

begin;

alter table public.nex_enrolments add column if not exists plc_status    text    constraint nex_enrolments_plc_status_chk    check (plc_status in ('yes', 'no'));
alter table public.nex_enrolments add column if not exists has_first_aid boolean not null default false;
alter table public.nex_students   add column if not exists course_type   text    constraint nex_students_course_type_chk     check (course_type in ('full', 'class_only'));

create index if not exists nex_enrolments_plc_yes on public.nex_enrolments (student_id) where plc_status = 'yes' and deleted_at is null;

commit;

notify pgrst, 'reload schema';

-- Rollback (only if nothing has been saved in these columns yet that you want to keep):
-- drop index if exists public.nex_enrolments_plc_yes;
-- alter table public.nex_enrolments drop column if exists plc_status, drop column if exists has_first_aid;
-- alter table public.nex_students drop column if exists course_type;
-- notify pgrst, 'reload schema';
