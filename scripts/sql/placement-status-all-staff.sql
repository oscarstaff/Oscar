-- APPLIED 28 Dec 2026, just before Yatra 355. -- Asked by Sanny, 28 Dec 2026: any staff member can set the Placement status to Yes, No or Done. Going back to Not decided stays with the Placement team and admins.
-- Replaces the function from placement-team-only.sql, used by b_plc_status_team on nex_enrolments and nex_payment_queue. View-only accounts are still stopped by a_view_only.
-- ROLLBACK: run the nex_plc_status_guard part of placement-team-only.sql again.
create or replace function public.nex_plc_status_guard()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $fn$
begin
  if coalesce(auth.role(), '') in ('', 'service_role') or pg_trigger_depth() > 1 or coalesce(public.nex_team_ok(array['Placement']), false) then return new; end if;
  if new.placement_status in ('plc_interested', 'confirmed_no_plc', 'plc_done') then return new; end if;
  if old.created_at > now() - interval '15 minutes' and to_jsonb(old)->>'created_by' = public.current_staff_name() then return new; end if;
  raise exception 'Only the Placement team and admins can set the Placement status back to Not decided. You can choose Yes, No or Done.' using errcode = '42501';
end $fn$;
