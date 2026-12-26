-- NOT APPLIED YET. Asked by Sanny 26 Dec 2026: placement work is for the Placement team and admins only. Everyone can still look. Run it BEFORE the app is merged, or straight after.
-- 1. Adding, changing and deleting: batches, aged care cards, placements, facilities, requests, preferences and holds, blacklist. Deleting was for admins only; the Placement team can now do it too.
-- 2. Logbook receipts: anyone can still record one (and logbooks given out); the Placement team can now delete one, as admins can.
-- 3. The Placement status of an enrolment. Whoever added the enrolment can still set it in the first 15 minutes (New lead saves it just after the enrolment).
-- Still allowed for everyone, because Yatra does it by itself (a trigger inside a trigger, or the service role): the placement plan Evershine sets on a class booking, the Google Form for self-placement, statuses that follow a payment.
-- ROLLBACK: drop trigger b_placement_team on each table below; drop trigger b_plc_status_team on public.nex_enrolments and on public.nex_payment_queue; drop function public.nex_placement_team_guard(); drop function public.nex_plc_status_guard();
--           then make each _del policy again with (select is_current_user_yatra_admin()) in place of nex_team_ok.
set local lock_timeout = '5s';
create or replace function public.nex_placement_team_guard()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $fn$
begin
  if coalesce(auth.role(), '') not in ('', 'service_role') and pg_trigger_depth() <= 1 and not coalesce(public.nex_team_ok(array['Placement']), false) then
    raise exception 'Only the Placement team and admins can change placements. Nothing was changed.' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end $fn$;
revoke all on function public.nex_placement_team_guard() from public, anon, authenticated;

create or replace function public.nex_plc_status_guard()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $fn$
begin
  if coalesce(auth.role(), '') in ('', 'service_role') or pg_trigger_depth() > 1 or coalesce(public.nex_team_ok(array['Placement']), false) then return new; end if;
  if old.created_at > now() - interval '15 minutes' and to_jsonb(old)->>'created_by' = public.current_staff_name() then return new; end if;
  raise exception 'Only the Placement team and admins can change the Placement status.' using errcode = '42501';
end $fn$;
revoke all on function public.nex_plc_status_guard() from public, anon, authenticated;
drop trigger if exists b_plc_status_team on public.nex_enrolments;
create trigger b_plc_status_team before update of placement_status on public.nex_enrolments for each row
  when (old.placement_status is distinct from new.placement_status) execute function public.nex_plc_status_guard();
-- the payment queue holds a copy of the status that is passed on to the enrolment: the same rule, or it would be a way round
drop trigger if exists b_plc_status_team on public.nex_payment_queue;
create trigger b_plc_status_team before update of placement_status on public.nex_payment_queue for each row
  when (old.placement_status is distinct from new.placement_status) execute function public.nex_plc_status_guard();

drop trigger if exists b_placement_team on public.nex_placements;
create trigger b_placement_team before insert or update or delete on public.nex_placements for each row execute function public.nex_placement_team_guard();
drop trigger if exists b_placement_team on public.nex_batches;
create trigger b_placement_team before insert or update or delete on public.nex_batches for each row execute function public.nex_placement_team_guard();
drop trigger if exists b_placement_team on public.nex_batch_facilities;
create trigger b_placement_team before insert or update or delete on public.nex_batch_facilities for each row execute function public.nex_placement_team_guard();
drop trigger if exists b_placement_team on public.nex_facilities;
create trigger b_placement_team before insert or update or delete on public.nex_facilities for each row execute function public.nex_placement_team_guard();
drop trigger if exists b_placement_team on public.nex_placement_requests;
create trigger b_placement_team before insert or update or delete on public.nex_placement_requests for each row execute function public.nex_placement_team_guard();
drop trigger if exists b_placement_team on public.nex_placement_profile;
create trigger b_placement_team before insert or update or delete on public.nex_placement_profile for each row execute function public.nex_placement_team_guard();
drop trigger if exists b_placement_team on public.nex_blacklist;
create trigger b_placement_team before insert or update or delete on public.nex_blacklist for each row execute function public.nex_placement_team_guard();

alter policy nex_placements_del on public.nex_placements using ((select public.nex_open()) and (select public.nex_team_ok(array['Placement'])));
alter policy nex_batches_del on public.nex_batches using ((select public.nex_open()) and (select public.nex_team_ok(array['Placement'])));
alter policy nex_batch_facilities_del on public.nex_batch_facilities using ((select public.nex_open()) and (select public.nex_team_ok(array['Placement'])));
alter policy nex_facilities_del on public.nex_facilities using ((select public.nex_open()) and (select public.nex_team_ok(array['Placement'])));
alter policy nex_placement_requests_del on public.nex_placement_requests using ((select public.nex_open()) and (select public.nex_team_ok(array['Placement'])));
alter policy nex_placement_profile_del on public.nex_placement_profile using ((select public.nex_open()) and (select public.nex_team_ok(array['Placement'])));
alter policy nex_blacklist_del on public.nex_blacklist using ((select public.nex_open()) and (select public.nex_team_ok(array['Placement'])));
alter policy nex_logbook_receipts_del on public.nex_logbook_receipts using ((select public.nex_open()) and (select public.nex_team_ok(array['Placement'])));
