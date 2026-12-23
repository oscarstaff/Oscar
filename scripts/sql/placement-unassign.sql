-- NOT APPLIED. Do NOT run on the live project until Sanny has said go. Safe to run twice. One transaction. Changes no rows when it is run.
-- WHAT IT DOES: adds nex_placement_unassign(), used by the Remove button on a student's row inside an aged care card in Yatra.
--   It is for a student who was added to a card by mistake. It takes that one placement away, so the student is unassigned again.
--   It never marks anyone withdrawn or "Didn't agree". A placement that is under way is refused: that is a withdrawal.
-- The triggers already on nex_placements do the rest: the enrolment's status goes back to what it was, and nex_audit keeps the removed row and who removed it.
-- The caller passes the card, confirmation and stage it saw. If any of them has changed since, nothing is removed.
begin;

do $$
begin
  if to_regprocedure('public.nex_open()') is null or to_regprocedure('public.nex_view_only()') is null then
    raise exception 'nex_open() or nex_view_only() is missing. Nothing was changed.';
  end if;
  if to_regclass('public.nex_logbook_handouts') is null then raise exception 'Run logbook-qualification.sql first. Nothing was changed.'; end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.nex_placements'::regclass and tgfoid = to_regprocedure('public.nex_placement_stage_revert()') and tgenabled <> 'D') then
    raise exception 'The trigger that puts the enrolment status back is missing on nex_placements. Nothing was changed.';
  end if;
end $$;

create or replace function public.nex_placement_unassign(p_id uuid, p_card uuid, p_confirmation text, p_status text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $f$
declare
  off text[] := array['withdrawn', 'cancelled', 'denied', 'not_accommodated', 'rejected'];   -- the same list as nex_placement_queue
  pl public.nex_placements%rowtype;
  others boolean; starts date; stg text; still boolean;
begin
  if auth.uid() is null or coalesce(public.nex_view_only(), false) or not coalesce(public.nex_open(), false) then
    raise exception 'You cannot change placements right now.' using errcode = '42501';
  end if;
  select * into pl from public.nex_placements where id = p_id for update;
  if not found then raise exception 'Already removed. Refresh.' using errcode = 'P0001'; end if;
  if pl.batch_facility_id is null or pl.batch_facility_id is distinct from p_card or pl.confirmation is distinct from p_confirmation or pl.status is distinct from p_status then
    raise exception 'Someone changed this placement since you opened the page. Refresh and check it first.' using errcode = 'P0001';
  end if;
  if pl.archived_at is not null then raise exception 'This placement is archived, so it cannot be removed.' using errcode = 'P0001'; end if;
  if coalesce(pl.status, '') = any (off) then raise exception 'This placement is already closed, so there is nothing to remove.' using errcode = 'P0001'; end if;
  if pl.status in ('started', 'completed') then raise exception 'This placement has already started. Use Withdraw instead.' using errcode = 'P0001'; end if;
  if pl.confirmation = 'didnt_agree' then raise exception 'This student did not agree to the placement. Move them back to Not Confirmed first.' using errcode = 'P0001'; end if;
  select coalesce(c.is_others, false), coalesce(pl.start_date, c.starts_on, b.starts_on) into others, starts
    from public.nex_batch_facilities c left join public.nex_batches b on b.id = c.batch_id where c.id = pl.batch_facility_id;
  if others then raise exception 'Students in Others confirmed cannot be removed here. Use Withdraw instead.' using errcode = 'P0001'; end if;
  if starts is null then raise exception 'This placement has no start date, so it cannot be removed here. Set the date first.' using errcode = 'P0001'; end if;
  if starts < (now() at time zone 'Australia/Sydney')::date then raise exception 'The start date has passed. Use Withdraw instead.' using errcode = 'P0001'; end if;
  if exists (select 1 from public.nex_logbook_handouts h where h.placement_id = pl.id) then
    raise exception 'A logbook was already given for this placement. Use Withdraw instead.' using errcode = 'P0001';
  end if;

  delete from public.nex_placements where id = pl.id;
  if not found then raise exception 'Nothing was removed. Try again.' using errcode = 'P0001'; end if;

  select e.stage into stg from public.nex_enrolments e where e.id = pl.enrolment_id;
  still := exists (select 1 from public.nex_placements x where x.enrolment_id = pl.enrolment_id and (x.status is null or x.status <> all (off)));
  return jsonb_build_object('id', pl.id, 'enrolment_id', pl.enrolment_id, 'stage', stg, 'still_placed', still);
end $f$;

revoke all on function public.nex_placement_unassign(uuid, uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.nex_placement_unassign(uuid, uuid, text, text) to authenticated;

notify pgrst, 'reload schema';
commit;

-- VERIFY (read only):
--   select prosecdef, proconfig, proacl from pg_proc where oid = 'public.nex_placement_unassign(uuid,uuid,text,text)'::regprocedure;
--   select has_function_privilege('anon', 'public.nex_placement_unassign(uuid,uuid,text,text)', 'execute') as anon_no, has_function_privilege('authenticated', 'public.nex_placement_unassign(uuid,uuid,text,text)', 'execute') as staff_yes;
-- ROLLBACK (the button then says it is not switched on yet):
--   begin; drop function if exists public.nex_placement_unassign(uuid, uuid, text, text); notify pgrst, 'reload schema'; commit;
