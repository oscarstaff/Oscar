-- NOT APPLIED. Needs Sanny's go-ahead. Additive only. Safe to run twice. One transaction.
-- WHAT IT DOES: gives nex_students one more worked-out column, lead_top_at: the later of when the person was added and when they last came back as a lead.
--   Leads sorts by lead_on (the day), then lead_top_at (the time), so today's list is in time order for new and returning leads alike.
--   The database works it out, for everyone already there and from now on. Nobody can type it. No existing value is changed.
-- ORDER: run this before the app that sorts by it.
begin;
set local lock_timeout = '5s';   -- if the table is busy it stops here and nothing is changed
alter table public.nex_students add column if not exists lead_top_at timestamptz generated always as (greatest(created_at, relead_at)) stored;
notify pgrst, 'reload schema';
commit;
-- VERIFY (read only): select count(*) as wrong from public.nex_students where lead_top_at is distinct from greatest(created_at, relead_at);   -- 0
-- ROLLBACK (put the older app back first): alter table public.nex_students drop column if exists lead_top_at; notify pgrst, 'reload schema';
