-- Each person can read their OWN lines in the wellbeing popup log, so Nexus knows when it last showed them one, on any device.
-- Hub admins still see everyone's (wpl_select_admin). Nobody else's lines become visible. Safe to re-run.
drop policy if exists wpl_select_self on public.wellbeing_popup_log;
create policy wpl_select_self on public.wellbeing_popup_log
  for select to authenticated
  using (staff_name = (select public.current_staff_name()));
