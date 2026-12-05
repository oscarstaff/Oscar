-- APPLIED to the live project on 5 Dec 2026 (migration role_gates_calls_quiz_reports), with Sanny's go-ahead.
-- Role gates the database was not enforcing (found 5 Dec 2026 while greying out role-locked buttons in Yatra).
-- Before this, any signed-in staff member (any app) could:
--   call_log            archive, restore or permanently delete anyone's call, at any time
--   *_quiz_results      write a pass for themselves or someone else, retake, or delete results
--   processing_reports  write or change anyone's daily report
--   processing_metrics  add, rename, reorder or archive any team's metrics
--   placement_weekly    write or change any team's weekly placement report
-- Each fix only adds a check; normal use by the right people is unchanged.
-- "Admin" = nex_admin_ok(): Yatra admin or hub admin (and imports / the SQL editor).
-- Run as one transaction. Rollback lines are at the bottom.

begin;

-- 1. Calls: archiving (deleted_at) is for admins any time, or for the person who logged the call in its first
--    15 minutes (same window as Edit; covers DialTrac's Undo too). Only admins delete a call for good.
--    Editing, linking and resolving stay open, because DialTrac and Yatra let staff resolve and relink other people's calls.
create or replace function public.call_log_admin_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    if not public.nex_admin_ok() then raise exception 'Only admins can delete calls.' using errcode = '42501'; end if;
    return old;
  end if;
  if (new.deleted_at is distinct from old.deleted_at or new.deleted_by is distinct from old.deleted_by)
     and not public.nex_admin_ok()
     and not (lower(btrim(coalesce(old.logged_by, ''))) = lower(btrim(coalesce(public.current_staff_name(), '-')))
              and old.created_at > now() - interval '15 minutes') then
    raise exception 'You can only archive your own call in its first 15 minutes.' using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public.call_log_admin_guard() from public, anon, authenticated;
drop trigger if exists zz_call_log_admin_guard on public.call_log;
create trigger zz_call_log_admin_guard before update or delete on public.call_log
  for each row execute function public.call_log_admin_guard();

-- 2. Quiz results: you can only add your own result, once per quiz (admins can reopen by deleting it).
--    Only admins change or delete results. Reading stays as it is.
drop policy if exists cqr_auth on public.custom_quiz_results;
create policy cqr_read on public.custom_quiz_results for select to authenticated using (true);
create policy cqr_add_own on public.custom_quiz_results for insert to authenticated
  with check (
    (select public.nex_admin_ok())
    or (lower(btrim(staff_name)) = lower(btrim((select public.current_staff_name())))
        and not exists (select 1 from public.custom_quiz_results r
                         where r.quiz_id = custom_quiz_results.quiz_id
                           and lower(btrim(r.staff_name)) = lower(btrim(custom_quiz_results.staff_name)))));
create policy cqr_admin_change on public.custom_quiz_results for update to authenticated
  using ((select public.nex_admin_ok())) with check ((select public.nex_admin_ok()));
create policy cqr_admin_delete on public.custom_quiz_results for delete to authenticated
  using ((select public.nex_admin_ok()));

drop policy if exists tqr_auth on public.training_quiz_results;
create policy tqr_read on public.training_quiz_results for select to authenticated using (true);
create policy tqr_add_own on public.training_quiz_results for insert to authenticated
  with check (
    (select public.nex_admin_ok())
    or (lower(btrim(staff_name)) = lower(btrim((select public.current_staff_name())))
        and not exists (select 1 from public.training_quiz_results r
                         where r.quiz_id = training_quiz_results.quiz_id
                           and lower(btrim(r.staff_name)) = lower(btrim(training_quiz_results.staff_name)))));
create policy tqr_admin_change on public.training_quiz_results for update to authenticated
  using ((select public.nex_admin_ok())) with check ((select public.nex_admin_ok()));
create policy tqr_admin_delete on public.training_quiz_results for delete to authenticated
  using ((select public.nex_admin_ok()));

-- 3. Daily team reports: you write your own row; admins can write anyone's. Reading stays open
--    (team leads and the weekly view read the whole team).
drop policy if exists pr_auth on public.processing_reports;
create policy pr_read on public.processing_reports for select to authenticated using (true);
create policy pr_write_own on public.processing_reports for insert to authenticated
  with check ((select public.nex_admin_ok())
              or lower(btrim(staff_name)) = lower(btrim((select public.current_staff_name()))));
create policy pr_change_own on public.processing_reports for update to authenticated
  using ((select public.nex_admin_ok()) or lower(btrim(staff_name)) = lower(btrim((select public.current_staff_name()))))
  with check ((select public.nex_admin_ok()) or lower(btrim(staff_name)) = lower(btrim((select public.current_staff_name()))));
create policy pr_delete_own on public.processing_reports for delete to authenticated
  using ((select public.nex_admin_ok()) or lower(btrim(staff_name)) = lower(btrim((select public.current_staff_name()))));

-- 4. Team metrics and weekly placement reports: the team's lead (shift admin, or Oprs EMS access, in that team)
--    or an admin. Same rule Nexus and Yatra already use on screen (trIsLead / isLead).
create or replace function public.team_lead_ok(p_team text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.nex_admin_ok()
      or exists (select 1 from public.staff_credentials c
                  where c.auth_uid = auth.uid()
                    and lower(btrim(c.team)) = lower(btrim(p_team))
                    and (coalesce(c.is_shift_admin, false) or coalesce(public.has_app_access('shiftops'), false)))
$$;
revoke all on function public.team_lead_ok(text) from public, anon;
grant execute on function public.team_lead_ok(text) to authenticated;

drop policy if exists pm_auth on public.processing_metrics;
create policy pm_read on public.processing_metrics for select to authenticated using (true);
create policy pm_lead_write on public.processing_metrics for all to authenticated
  using ((select public.team_lead_ok(team))) with check ((select public.team_lead_ok(team)));

drop policy if exists placement_weekly_write on public.placement_weekly;
create policy placement_weekly_lead_write on public.placement_weekly for all to authenticated
  using ((select public.team_lead_ok(team))) with check ((select public.team_lead_ok(team)));
-- placement_weekly_read (select, true) is kept as it is.

commit;

-- Rollback (run all of it to go back to how it was):
-- begin;
-- drop trigger if exists zz_call_log_admin_guard on public.call_log; drop function if exists public.call_log_admin_guard();
-- drop policy if exists cqr_read on public.custom_quiz_results; drop policy if exists cqr_add_own on public.custom_quiz_results;
-- drop policy if exists cqr_admin_change on public.custom_quiz_results; drop policy if exists cqr_admin_delete on public.custom_quiz_results;
-- create policy cqr_auth on public.custom_quiz_results for all to authenticated using (true) with check (true);
-- drop policy if exists tqr_read on public.training_quiz_results; drop policy if exists tqr_add_own on public.training_quiz_results;
-- drop policy if exists tqr_admin_change on public.training_quiz_results; drop policy if exists tqr_admin_delete on public.training_quiz_results;
-- create policy tqr_auth on public.training_quiz_results for all to authenticated using (true) with check (true);
-- drop policy if exists pr_read on public.processing_reports; drop policy if exists pr_write_own on public.processing_reports;
-- drop policy if exists pr_change_own on public.processing_reports; drop policy if exists pr_delete_own on public.processing_reports;
-- create policy pr_auth on public.processing_reports for all to authenticated using (true) with check (true);
-- drop policy if exists pm_read on public.processing_metrics; drop policy if exists pm_lead_write on public.processing_metrics;
-- create policy pm_auth on public.processing_metrics for all to authenticated using (true) with check (true);
-- drop policy if exists placement_weekly_lead_write on public.placement_weekly;
-- create policy placement_weekly_write on public.placement_weekly for all to authenticated using (true) with check (true);
-- drop function if exists public.team_lead_ok(text);
-- commit;
