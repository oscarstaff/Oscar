-- YatraLine: team locks for the emails, and a log for the placement email sent from a student's page.
-- Run once in the Supabase SQL editor. Safe to run again.
--
-- Who may send (or send again):
--   Enrolment email ........ Enrolment and Follow-Up teams (and admins)   <- NOT in this file any more (see the note at the bottom)
--   Placement checklist .... Placement team (and admins)                  <- the edge function nex-send-placement-docs checks it; this file locks the log table
--   First Aid + CPR confirm  Evershine team (and admins)                  <- the edge function nex-send-class-confirm checks it
-- To change a team, change the list in nex_queue_welcome below and WELCOME_TEAMS in pipeline/pl-core.js (canWelcomeMail).

-- 1. a log of placement emails sent from a student's page (a student may have no class booking, so nex_placement_doc_mail cannot hold it)
create table if not exists public.nex_placement_email_log (
  id          uuid primary key default gen_random_uuid(),
  student_id  uuid not null references public.nex_students(id) on delete cascade,
  to_email    text,
  subject     text,
  status      text not null default 'sent',
  created_by  text default public.current_staff_name(),
  created_at  timestamptz not null default now()
);
create index if not exists nex_placement_email_log_student on public.nex_placement_email_log(student_id, created_at desc);
alter table public.nex_placement_email_log enable row level security;

drop policy if exists nex_placement_email_log_sel on public.nex_placement_email_log;
create policy nex_placement_email_log_sel on public.nex_placement_email_log for select using ((select public.nex_open()));
-- only the Placement team (and admins) can add a row, so the lock holds even if someone calls the table directly
drop policy if exists nex_placement_email_log_ins on public.nex_placement_email_log;
create policy nex_placement_email_log_ins on public.nex_placement_email_log for insert with check ((select public.nex_open()) and public.nex_team_ok(array['Placement']));
drop policy if exists nex_placement_email_log_del on public.nex_placement_email_log;
create policy nex_placement_email_log_del on public.nex_placement_email_log for delete using ((select public.nex_open()) and (select public.is_current_user_hub_admin()));

grant select, insert, delete on public.nex_placement_email_log to authenticated;

-- 2. the Yatra opening-hours lock on the new table (the same policy the other Yatra tables have, see yatra-lock-3-enforce.sql)
drop policy if exists yatra_lock_hours on public.nex_placement_email_log;
create policy yatra_lock_hours on public.nex_placement_email_log as restrictive for all to authenticated using ((select public.yatra_lock_ok())) with check ((select public.yatra_lock_ok()));
revoke all on public.nex_placement_email_log from anon, public;
notify pgrst, 'reload schema';

-- APPLIED to live on 2026-12-10 as migration placement_email_log.
-- The enrolment email function nex_queue_welcome used to be replaced here. That part was removed: the live function now has the
-- Yatra opening-hours check (yatra_lock_ok), and running the old version would take it out. Do not add it back from old copies.
