-- APPLIED to the live project 25 Dec 2026. Publishing or unpublishing a roster week: team leads and admins only (it was any signed-in staff member, by going around the app). Everyone can still read it.
-- ROLLBACK: alter policy rp_write on public.roster_published using (true) with check (true);
alter policy rp_write on public.roster_published using ((select public.is_current_user_lead_or_admin())) with check ((select public.is_current_user_lead_or_admin()));
