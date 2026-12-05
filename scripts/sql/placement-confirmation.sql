-- Placement confirmation (is the student going?) and the reason a student withdrew.
-- ALREADY APPLIED to the live database on 2026-12-05 (migration nex_placements_confirmation_and_withdraw_reason).
-- Kept here so the change is in the repo. Safe to run again: additive only, existing rows get 'not_confirmed'.
alter table public.nex_placements
  add column if not exists confirmation text not null default 'not_confirmed',
  add column if not exists withdrawn_reason text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'nex_placements_confirmation_check') then
    alter table public.nex_placements
      add constraint nex_placements_confirmation_check
      check (confirmation in ('not_confirmed', 'confirmed', 'didnt_agree'));
  end if;
end $$;

comment on column public.nex_placements.confirmation is 'not_confirmed | confirmed | didnt_agree. Withdrawn is only offered once confirmed (enforced in Yatra).';
comment on column public.nex_placements.withdrawn_reason is 'Why the student withdrew; required by Yatra when the stage is set to withdrawn.';
