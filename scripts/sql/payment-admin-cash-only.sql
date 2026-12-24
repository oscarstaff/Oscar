-- NOT APPLIED. Run only with Sanny's go-ahead. Safe to run again. Changes no rows.
-- WHAT IT DOES: a payment an admin adds is no longer verified at once, unless it is cash.
--   Bank transfer, card, agent and other: Pending verification, for Accounts (or a different admin) to check. Hub admins and Yatra admins alike.
--   (Without the CASH ONLY lines a hub admin's payment is auto-verified, and an admin's card, agent or other payment is confirmed by nex_pay_status.)
--   Cash is unchanged: a hub admin's cash is verified at once; a Yatra admin's cash waits for the handover check.
-- New payments only: payments already verified stay as they are. Processing and Accounts staff who are not admins are untouched.
-- ROLLBACK: run the function again without the lines marked CASH ONLY.
begin;
create or replace function public.nex_pay_auto_verify() returns trigger
language plpgsql set search_path to 'public', 'pg_temp' as $function$
declare nm text;
begin
  if auth.uid() is null and current_user not in ('anon', 'authenticated') then return new; end if;
  new.auto_verified := false; new.auto_verified_by := null; new.auto_verified_at := null; new.auto_review_by := null; new.auto_review_at := null;
  if new.verify_status = 'rejected' then return new; end if;   -- NOT FOUND: nex_pay_status ran first and only leaves this mark when there is a reason
  if lower(btrim(coalesce(new.method, ''))) <> 'cash' then   -- CASH ONLY
    if auth.uid() is not null and (coalesce(public.is_current_user_hub_admin(), false) or coalesce(public.nex_admin_ok(), false)) then new.verify_status := 'pending_verification'; end if;   -- CASH ONLY
    return new;   -- CASH ONLY
  end if;   -- CASH ONLY
  if auth.uid() is null or not coalesce(public.is_current_user_hub_admin(), false) then return new; end if;
  nm := coalesce(nullif(btrim(public.current_staff_name()), ''), 'Hub admin');
  new.verify_status := 'confirmed'; new.verified_by := nm; new.verified_at := now(); new.verify_note := 'Auto-verified: added by a hub admin';
  new.auto_verified := true; new.auto_verified_by := nm; new.auto_verified_at := now();
  if lower(btrim(coalesce(new.method, ''))) = 'cash' then
    new.handover_status := 'verified'; new.handover_by := nm; new.handover_at := now(); new.handover_note := 'Not checked by a second person: added by a hub admin';
  end if;
  if exists (select 1 from public.staff_credentials c where c.auth_uid = auth.uid() and lower(c.team) = 'accounts') then new.auto_review_by := nm; new.auto_review_at := now(); end if;
  return new;
end $function$;
commit;
