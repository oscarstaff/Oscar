-- APPLIED to the live project 2 Jan 2027.
-- Asked by Sanny 2 Jan 2027: an optional roster on an aged care's page (Placement > Batches > an aged care), with the days each student can do.
-- One new column on nex_placements: 7 characters, Monday first, 1 = can do that day. null = nobody has asked the student yet. '0000000' is never saved (the page saves null).
-- Who can change it: the same people as the rest of a placement (trigger b_placement_team, view-only and opening hours). Nothing already saved is changed.
-- ROLLBACK: alter table public.nex_placements drop column avail_days;   (this loses the days typed in)
begin;
set local lock_timeout = '5s';
alter table public.nex_placements add column if not exists avail_days text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'nex_placements_avail_days_ok') then
    alter table public.nex_placements add constraint nex_placements_avail_days_ok check (avail_days is null or (avail_days ~ '^[01]{7}$' and avail_days <> '0000000'));
  end if;
end $$;
comment on column public.nex_placements.avail_days is 'Roster: days the student can do, Monday first, 1 = yes. null = not asked yet.';
notify pgrst, 'reload schema';
commit;
