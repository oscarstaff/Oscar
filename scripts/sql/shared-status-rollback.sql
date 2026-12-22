-- NOT APPLIED. Needs Sanny's go-ahead. Puts back what shared-status-1-logic.sql and shared-status-2-retire.sql changed, from the backups they took. One transaction. Run it outside opening hours.
-- The page (v303) stays as it is: within a few minutes, or on a reload, the status is a plain word again and the old queue list is back.
-- STUDENTS ARE NOT TOUCHED. Someone already at Evershine stays there: if there is anyone, the option is hidden, not deleted, so the word stays readable. Look first, and move them by hand:
--   select id, student_id from public.nex_enrolments where stage = 'evershine' and deleted_at is null;
-- The two backup tables are removed at the end, so a later run of step 1 takes fresh ones. A second run of this file stops with a message and changes nothing.

begin;
set local lock_timeout = '5s';
do $$
declare r record; body text;
begin
  if to_regclass('public.zz_shared_status_fn_bak') is null or to_regclass('public.zz_shared_status_opt_bak') is null or (select count(*) from public.zz_shared_status_fn_bak where kind = 'function') <> 4 then
    raise exception 'There is no complete backup to go back to. Nothing was changed.';
  end if;
  -- only the bodies step 1 wrote, or the originals, are put back. Anything else is a later change that this would wipe out, so it stops.
  for r in select * from (values
    ('nex_enrol_stage_rules', '8b48e08c82305d1b8e97204d61a42907', '95b317be4aca5a1bcfd4b1c4bbf6bdad'),
    ('nex_plc_of', '7915ba61def170f87a9a0cc654abd195', 'c93fad808cb070e40d25f7ad514a1a75'),
    ('nex_queue_app_processed', 'f1804df06b03e348c301a3e5e1a77f97', '255e821ed5e00cb0617c028a9a2e4176'),
    ('nex_queue_stage_sync', 'a58e45064ecfb80154a80165f75b5e43', '4f3ccb3e2ef07c9ce18d514858f6303c')) x(fn, was, own) loop
    select md5(p.prosrc) into body from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = r.fn;
    if body is null or body not in (r.was, r.own) then raise exception '% has been changed since step 1. Look at that change first. Nothing was changed.', r.fn; end if;
  end loop;
  drop trigger if exists zz_enrol_docs_processed on public.nex_enrolments;
  drop function if exists public.nex_enrol_docs_processed();
  drop function if exists public.nex_pay_set_status(jsonb, text);
  drop function if exists public.nex_pay_status_ready();
  for r in select def from public.zz_shared_status_fn_bak where kind = 'function' loop execute r.def; end loop;   -- "create or replace": the triggers and rights stay as they are
  -- the triggers were backed up as a record; step 1 never changed them, so there is only something to do if one has gone missing since
  for r in select b.def from public.zz_shared_status_fn_bak b where b.kind = 'trigger' and not exists (select 1 from pg_trigger t where not t.tgisinternal and t.tgname || ' on ' || t.tgrelid::regclass = b.name) loop execute r.def; end loop;
  update public.nex_status_options o set label = b.label, active = b.active from public.zz_shared_status_opt_bak b where b.existed and o.context = b.context and o.key = b.key;
  if exists (select 1 from public.zz_shared_status_opt_bak where context = 'enrolment' and key = 'evershine' and not existed) then
    if exists (select 1 from public.nex_enrolments where stage = 'evershine') then
      update public.nex_status_options set active = false where context = 'enrolment' and key = 'evershine';
    else
      delete from public.nex_status_options where context = 'enrolment' and key = 'evershine';
    end if;
  end if;
end $$;
drop table public.zz_shared_status_fn_bak;
drop table public.zz_shared_status_opt_bak;
notify pgrst, 'reload schema';
commit;
