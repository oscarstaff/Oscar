-- NOT APPLIED. Needs Sanny's go-ahead. Run outside Yatra opening hours (8:00 to 19:30 Sydney). Safe to run twice.
-- Class needed, Phase 1: nex_enrolments.class_needed ('full' | 'fcpr_mh' | 'none', default 'full').
-- Run the SQL BEFORE merging the app (the new report query selects class_needed; without the column it returns 400). The old app keeps working after the SQL.
--
-- PART 1 below is the deliverable and is live-ready. PART 2 is OPTIONAL and is written out as comments on purpose, so running this whole file
-- cannot apply it by accident. Do not uncomment it until step 0 of Part 2 has been done.
--
-- This file does not touch nex_placement_queue, nex_placement_ready, nex_placement_docs, nex_placement_docs_gate, nex_enrol_stage_rules or
-- nex_close_cycle_on_docs. The placement and document checks do not use class_needed.
-- The existing audit trigger (t_audit), live ping, view-only lock (a_view_only) and the opening-hours lock (yatra_lock_hours) already cover the new column
-- (they work on the row and the table). There are no column grants. Insert paths that do not name the column (nex_enrolment_form_intake, nex_form_intake,
-- the merge) get 'full' from the default.

-- ===== PART 1: column, check, guard =====
begin;
alter table public.nex_enrolments
  add column if not exists class_needed text not null default 'full'
  constraint nex_enrolments_class_needed_chk check (class_needed in ('full','fcpr_mh','none'));
comment on column public.nex_enrolments.class_needed is 'full = any live class booking; fcpr_mh = attended bookings must cover first aid, CPR and manual handling; none = no class needed';
create or replace function public.nex_enrol_class_needed_guard() returns trigger
language plpgsql set search_path to 'public','pg_temp' as $f$
begin
  if auth.uid() is null then return new; end if;                         -- SQL editor, cron, service key (no login)
  if tg_op = 'INSERT' then
    if new.class_needed = 'full' then return new; end if;
  elsif new.class_needed is not distinct from old.class_needed then
    return new;
  end if;
  if coalesce(public.nex_admin_ok(), false) or coalesce(public.nex_team_ok(array['Placement','Processing','Evershine']), false) then return new; end if;
  raise exception 'Only the Placement, Processing and Evershine teams (and admins) can change Class needed.' using errcode = '42501';
end $f$;
revoke all on function public.nex_enrol_class_needed_guard() from public, anon, authenticated;
drop trigger if exists zz_enrol_class_needed_guard on public.nex_enrolments;
create trigger zz_enrol_class_needed_guard before insert or update of class_needed on public.nex_enrolments
  for each row execute function public.nex_enrol_class_needed_guard();
notify pgrst, 'reload schema';
commit;

-- CHECKS after running Part 1:
--   select column_name, column_default, is_nullable from information_schema.columns where table_name = 'nex_enrolments' and column_name = 'class_needed';
--   select count(*) filter (where class_needed = 'full') as full_rows, count(*) as all_rows from public.nex_enrolments;   -- both the same
--   select tgname from pg_trigger where tgrelid = 'public.nex_enrolments'::regclass and not tgisinternal order by 1;      -- zz_enrol_class_needed_guard is last

-- ROLLBACK: revert the app (v207 -> v206); then
--   drop trigger if exists zz_enrol_class_needed_guard on public.nex_enrolments; drop function if exists public.nex_enrol_class_needed_guard(); alter table public.nex_enrolments drop column class_needed; notify pgrst, 'reload schema';
-- (If Part 2 was ever applied: restore nex_lead_open first, then drop the column, or the Leads page breaks at run time.)

-- ===== PART 2 (OPTIONAL). DO NOT RUN until the live body of nex_lead_open has been read; step 0 not yet done. =====
-- Step 0 (not done): read the live function bodies and triggers first, and check this against them:
--   select pg_get_functiondef('public.nex_lead_open(uuid)'::regprocedure);
--   select tgname, pg_get_triggerdef(oid) from pg_trigger where tgrelid in ('public.nex_enrolments'::regclass, 'public.nex_class_bookings'::regclass) and not tgisinternal;
-- What it does: stops the book-a-class chase when the student has at least one live enrolment and every live enrolment is none. It appends one clause to the LIVE body.
-- If a trigger on nex_enrolments runs the lead refresh on "UPDATE OF stage, ...", add class_needed to its column list by hand. Do not do this blind.
-- Until Part 2 is applied, marking a class as not needed does NOT end the chase.
--
-- do $$
-- declare r record; def text; newsrc text;
--   clause constant text := E'\n     and not (exists (select 1 from nex_enrolments e where e.student_id = p_student and e.deleted_at is null)\n              and not exists (select 1 from nex_enrolments e where e.student_id = p_student and e.deleted_at is null and e.class_needed <> ''none''))';
-- begin
--   select p.oid, p.prosrc into r from pg_proc p
--    where p.pronamespace = 'public'::regnamespace and p.proname = 'nex_lead_open' and pg_get_function_identity_arguments(p.oid) = 'p_student uuid';
--   if not found then raise exception 'nex_lead_open(uuid) not found'; end if;
--   if r.prosrc like '%class_needed%' then raise notice 'already patched'; return; end if;
--   if r.prosrc !~ ';\s*$' then raise exception 'unexpected body, patch by hand'; end if;
--   newsrc := regexp_replace(r.prosrc, ';\s*$', '') || clause || E';\n';
--   def := pg_get_functiondef(r.oid);
--   if position(r.prosrc in def) = 0 then raise exception 'cannot locate body'; end if;
--   execute replace(def, r.prosrc, newsrc);
-- end $$;
