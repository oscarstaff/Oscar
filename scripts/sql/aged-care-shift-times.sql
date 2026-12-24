-- NOT APPLIED. Run only with Sanny's go-ahead. Additive only, one transaction, safe to run again. Changes no rows (every card starts as "same orientation time for all shifts", which is how they work today).
-- WHAT IT DOES: an aged care card can hold when each shift starts and finishes, and a different orientation time for each shift.
--   nex_aged_care_rollover (Recur aged care) copies them to the next intake.
-- ORDER: run this before the app that uses it (Yatra 325).
-- ROLLBACK: put the older app back first, run nex_aged_care_rollover from aged-care-recur.sql, then drop the ten columns.
begin;
do $$ declare m text := md5((select prosrc from pg_proc where oid = 'public.nex_aged_care_rollover(uuid,date)'::regprocedure)); begin
  if m not in ('bf78ac7c305d8ba0e2e05183c06009ac', '6f05bdc1390315491c3b5c9a14198192') /* live, and the same with its comments (aged-care-recur.sql) */ and position('orientation_same' in (select prosrc from pg_proc where oid = 'public.nex_aged_care_rollover(uuid,date)'::regprocedure)) = 0 then
    raise exception 'nex_aged_care_rollover is not the version this file was written from. Nothing was changed.'; end if;
end $$;
alter table public.nex_batch_facilities
  add column if not exists am_start time, add column if not exists am_end time, add column if not exists pm_start time, add column if not exists pm_end time,
  add column if not exists night_start time, add column if not exists night_end time,
  add column if not exists orientation_same boolean not null default true,
  add column if not exists orientation_am time, add column if not exists orientation_pm time, add column if not exists orientation_night time;
create or replace function public.nex_aged_care_rollover(p_card uuid, p_start date)
returns uuid
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $f$
declare
  today date := (now() at time zone 'Australia/Sydney')::date;
  c public.nex_batch_facilities%rowtype;
  t public.nex_batch_facilities.orientation_time%type;
  batch uuid; made uuid;
begin
  if auth.uid() is null or coalesce(public.nex_view_only(), false) or not coalesce(public.nex_open(), false) then
    raise exception 'You cannot change placements right now.' using errcode = '42501';
  end if;
  if p_start is null then raise exception 'Choose the new start date.' using errcode = 'P0001'; end if;
  if p_start < today then raise exception 'The new start date has passed. Choose today or later.' using errcode = 'P0001'; end if;
  if p_start > today + interval '1 year' then raise exception 'The new start date is more than a year away. Check the year.' using errcode = 'P0001'; end if;

  -- one at a time per aged care: a double click or a second tab waits here, then finds that the card is no longer due
  perform 1 from public.nex_facilities where id = (select facility_id from public.nex_batch_facilities where id = p_card) for update;
  if not exists (select 1 from public.nex_recur_due d where d.id = p_card) then
    raise exception 'This intake has already been started or is no longer due. Refresh.' using errcode = 'P0001';
  end if;
  select * into c from public.nex_batch_facilities where id = p_card;
  t := coalesce(c.orientation_time, c.start_time);   -- an older card may only have a start time: the form shows that one too

  select id into batch from public.nex_batches where starts_on = p_start limit 1;
  if batch is null then
    insert into public.nex_batches (starts_on) values (p_start) on conflict do nothing returning id into batch;
    if batch is null then select id into batch from public.nex_batches where starts_on = p_start limit 1; end if;   -- someone made it a moment ago
  end if;

  begin
    insert into public.nex_batch_facilities (batch_id, facility_id, quota_am, quota_pm, quota_night, shift_note, orientation_on, orientation_time, orientation_note, start_time, recur_aged_care,
      am_start, am_end, pm_start, pm_end, night_start, night_end, orientation_same, orientation_am, orientation_pm, orientation_night)
    values (batch, c.facility_id, c.quota_am, c.quota_pm, c.quota_night, c.shift_note, p_start, case when c.orientation_same then t end, c.orientation_note, t, true,
      c.am_start, c.am_end, c.pm_start, c.pm_end, c.night_start, c.night_end, c.orientation_same, c.orientation_am, c.orientation_pm, c.orientation_night)
    returning id into made;
  exception when unique_violation then
    raise exception 'This aged care already has a card first made for that date. Choose another day.' using errcode = 'P0001';
  end;
  return made;
end $f$;
commit;
