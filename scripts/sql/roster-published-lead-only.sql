-- NOT APPLIED - Sanny must approve this before it is run.
-- Only team leads and admins may publish or unpublish a roster week.
--
-- Today any signed-in staff member can write to roster_published (policy rp_write: all, using true). The Yatra lock now depends on it:
-- a person is only "rostered" if their week is published, so anyone who can publish a week can unlock themselves or others.
-- This keeps everyone able to READ it (the roster pages and the lock need that) and limits writing to is_current_user_lead_or_admin(),
-- the same check roster_shifts uses for writes. Oprs EMS publishes as a lead or admin, so normal use does not change.
-- Safe to run again. Check first: select * from pg_policies where tablename = 'roster_published';

begin;

drop policy if exists rp_write on public.roster_published;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'roster_published' and policyname = 'rp_read') then
    create policy rp_read on public.roster_published for select to authenticated using (true);
  end if;
end $$;

drop policy if exists rp_insert_lead on public.roster_published;
create policy rp_insert_lead on public.roster_published for insert to authenticated
  with check ((select public.is_current_user_lead_or_admin()));
drop policy if exists rp_update_lead on public.roster_published;
create policy rp_update_lead on public.roster_published for update to authenticated
  using ((select public.is_current_user_lead_or_admin())) with check ((select public.is_current_user_lead_or_admin()));
drop policy if exists rp_delete_lead on public.roster_published;
create policy rp_delete_lead on public.roster_published for delete to authenticated
  using ((select public.is_current_user_lead_or_admin()));

commit;

-- ROLLBACK (back to anyone signed in can publish):
-- begin;
--   drop policy if exists rp_insert_lead on public.roster_published;
--   drop policy if exists rp_update_lead on public.roster_published;
--   drop policy if exists rp_delete_lead on public.roster_published;
--   create policy rp_write on public.roster_published for all to authenticated using (true) with check (true);
-- commit;
