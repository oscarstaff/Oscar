-- APPLIED 26 Dec 2026, just before Yatra 345. Asked by Sanny 26 Dec 2026. "Didn't agree" works like Withdraw: the student is no longer placed.
-- 1. The enrolment status goes back to what it was before Placement, and to Placement again if the student is moved back to Not Confirmed or Confirmed.
-- 2. They return to the Ready list and can be placed again, the same week too. Their Didn't Agree row stays on the aged care as history.
-- 3. Moving someone back is refused when they are already placed somewhere else, so nobody holds two places.
-- 4. Once: enrolments left on Placement whose only open placement is a Didn't Agree one go back. The number expected is checked, or nothing changes.
-- ROLLBACK: put back nex_placement_stage_sync / nex_placement_stage_revert from the old text in git (shared-status-1-logic.sql), their triggers without "confirmation", the index and the view without the didnt_agree lines.
begin;
set local lock_timeout = '5s';

create or replace function public.nex_placement_holds(p_status text, p_confirmation text) returns boolean
language sql immutable set search_path to 'public', 'pg_temp'
as $fn$ select coalesce(p_confirmation, '') <> 'didnt_agree' and coalesce(p_status, '') <> all (array['withdrawn','cancelled','denied','not_accommodated','rejected']) $fn$;
comment on function public.nex_placement_holds(text, text) is 'Does this placement hold a place? Same rule as btHolds in pl-batches.js.';

create or replace function public.nex_placement_stage_revert() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp'
as $fn$
declare
  eid uuid := old.enrolment_id;
  was_live boolean := old.batch_id is not null and public.nex_placement_holds(old.status, old.confirmation);
  now_live boolean := false;
  prev text;
begin
  if tg_op = 'UPDATE' then
    now_live := new.batch_id is not null and public.nex_placement_holds(new.status, new.confirmation) and new.enrolment_id is not distinct from old.enrolment_id;
  end if;
  if not was_live or now_live then return coalesce(new, old); end if;

  -- another live batch placement for the same enrolment keeps it at 'placement'
  if exists (select 1 from public.nex_placements p
              where p.enrolment_id = eid and p.id <> old.id and p.batch_id is not null and public.nex_placement_holds(p.status, p.confirmation)) then
    return coalesce(new, old);
  end if;

  select h.from_status into prev from public.nex_status_history h
   where h.context = 'enrolment' and h.entity_id = eid and h.to_status = 'placement'
   order by h.changed_at desc, h.id desc limit 1;
  if prev is null or prev = 'placement' then prev := 'docs_completed'; end if;

  update public.nex_enrolments set stage = prev
   where id = eid and deleted_at is null and stage = 'placement';
  return coalesce(new, old);
end $fn$;

create or replace function public.nex_placement_stage_sync() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp'
as $fn$
begin
  if new.batch_id is null then return new; end if;
  if tg_op = 'UPDATE' and new.batch_id is not distinct from old.batch_id
     and not (old.confirmation = 'didnt_agree' and public.nex_placement_holds(new.status, new.confirmation)) then return new; end if;
  if not public.nex_placement_holds(null, new.confirmation) then return new; end if;
  update public.nex_enrolments set stage = 'placement'
   where id = new.enrolment_id and deleted_at is null
     and stage is distinct from 'placement' and coalesce(stage, '') not in ('certificate_issued', 'hold', 'blended');
  return new;
end $fn$;

create or replace function public.nex_placement_back_guard() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp'
as $fn$
begin
  perform 1 from public.nex_enrolments where id = new.enrolment_id for update;   -- two people at once: the second waits, then sees the first
  if exists (select 1 from public.nex_placements p where p.enrolment_id = new.enrolment_id and p.id <> new.id and p.archived_at is null and public.nex_placement_holds(p.status, p.confirmation)) then
    raise exception 'This student is already placed somewhere else. Withdraw or remove that placement first.' using errcode = 'P0001';
  end if;
  return new;
end $fn$;
revoke all on function public.nex_placement_back_guard() from public, anon, authenticated;

drop trigger if exists nex_placement_stage_revert_upd on public.nex_placements;
create trigger nex_placement_stage_revert_upd after update of status, confirmation, batch_id, enrolment_id on public.nex_placements for each row execute function public.nex_placement_stage_revert();
drop trigger if exists nex_placement_stage_sync on public.nex_placements;
create trigger nex_placement_stage_sync after insert or update of batch_id, confirmation on public.nex_placements for each row execute function public.nex_placement_stage_sync();
drop trigger if exists nex_placement_back on public.nex_placements;
create trigger nex_placement_back before update of confirmation on public.nex_placements for each row
  when (old.confirmation = 'didnt_agree' and new.confirmation <> 'didnt_agree') execute function public.nex_placement_back_guard();

drop index if exists public.nex_placements_one_per_batch;
create unique index nex_placements_one_per_batch on public.nex_placements (batch_id, enrolment_id)
  where batch_id is not null and confirmation is distinct from 'didnt_agree' and (status is null or status <> all (array['withdrawn','cancelled','denied','not_accommodated','rejected']));

do $x$
declare v text := pg_get_viewdef('public.nex_placement_queue'::regclass); a text := 'WHERE ((pl.enrolment_id = e.id) AND (';
begin
  if position('didnt_agree' in v) > 0 then return; end if;
  if (length(v) - length(replace(v, a, ''))) <> length(a) then raise exception 'nex_placement_queue is not the version this was written from. Nothing was changed.'; end if;
  execute 'create or replace view public.nex_placement_queue as ' || replace(v, a, 'WHERE ((pl.enrolment_id = e.id) AND (pl.confirmation IS DISTINCT FROM ''didnt_agree''::text) AND (');
end $x$;

-- once: the students left behind
do $x$
declare n int;
begin
  with stuck as (
    select e.id, coalesce((select nullif(h.from_status, 'placement') from public.nex_status_history h where h.context = 'enrolment' and h.entity_id = e.id and h.to_status = 'placement' order by h.changed_at desc, h.id desc limit 1), 'docs_completed') prev
      from public.nex_enrolments e
     where e.deleted_at is null and e.stage = 'placement'
       and exists (select 1 from public.nex_placements p where p.enrolment_id = e.id and p.batch_id is not null and p.confirmation = 'didnt_agree')
       and not exists (select 1 from public.nex_placements p where p.enrolment_id = e.id and p.batch_id is not null and public.nex_placement_holds(p.status, p.confirmation)))
  update public.nex_enrolments e set stage = s.prev from stuck s where e.id = s.id;
  get diagnostics n = row_count;
  if n <> 3 then raise exception 'expected 3 enrolments, got %. Nothing was changed.', n; end if;
end $x$;
commit;
