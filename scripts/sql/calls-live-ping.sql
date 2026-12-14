-- Live updates for the Yatra Call Log. APPLIED live on 15 Dec 2026 07:24 Sydney (with Sanny's go-ahead; step 1 check passed: nex_live_ping_fn is SECURITY DEFINER with a fixed search_path and swallows its own errors).
-- The page side (pipeline/pl-live.js lists call_log for /calls; pipeline/pl-calls.js has CL.live) is already in the PR and does nothing until this trigger exists.
--
-- What it does: after anyone adds, edits or archives a call, one "ping" row is written (the same thing every other main table does with
-- t_live_ping), and every open Call Log refreshes its list in place. No call data travels in the ping.
--
-- STEP 1 (read only, run first): check that the ping function can be fired by whoever writes call_log. If it is not SECURITY DEFINER, the
-- trigger could make a call save fail for a role that cannot write nex_live_ping. Do NOT run step 2 until this shows security_definer = true.
--   select p.proname, p.prosecdef as security_definer, pg_get_functiondef(p.oid) as def
--   from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'nex_live_ping_fn';
--   select tgname, tgenabled from pg_trigger where tgrelid = 'public.call_log'::regclass and not tgisinternal;
--
-- STEP 2 (the change; safe to run again):
drop trigger if exists t_live_ping on public.call_log;
create trigger t_live_ping after insert or delete or update on public.call_log for each statement execute function public.nex_live_ping_fn();
--
-- To undo:  drop trigger if exists t_live_ping on public.call_log;
