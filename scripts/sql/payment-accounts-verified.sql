-- APPLIED to the live project 28 Dec 2026 with Sanny's go-ahead. Safe to run again. Changes no rows.
-- WHAT IT DOES (Sanny, 28 Dec 2026): a payment added by someone on the Accounts team is verified as soon as it is saved, whatever the method. Nobody else checks it.
--   verified_by is their own name and the note says "Added by Accounts". Not found stays not found. Changing the amount or method of a bank payment later still sends it back to Pending verification (nex_pay_status).
--   Team is read from staff_credentials for the person signed in, so an admin on another team is not included: theirs still wait.
--   Cash is unchanged: a hub admin's cash is verified at once; other people's cash waits for the handover check.
-- New payments only. ROLLBACK: run the function again without the lines marked ACCOUNTS (scripts/sql/payment-admin-cash-only.sql).
begin;
set local lock_timeout = '5s';
create or replace function public.nex_pay_auto_verify() returns trigger
language plpgsql set search_path to 'public', 'pg_temp' as $function$
declare nm text;
begin
  if auth.uid() is null and current_user not in ('anon', 'authenticated') then return new; end if;
  new.auto_verified := false; new.auto_verified_by := null; new.auto_verified_at := null; new.auto_review_by := null; new.auto_review_at := null;
  if new.verify_status = 'rejected' then return new; end if;   -- NOT FOUND: nex_pay_status ran first and only leaves this mark when there is a reason
  if lower(btrim(coalesce(new.method, ''))) <> 'cash' then   -- CASH ONLY
    if auth.uid() is not null and exists (select 1 from public.staff_credentials c where c.auth_uid = auth.uid() and lower(btrim(c.team)) = 'accounts') then   -- ACCOUNTS
      new.verify_status := 'confirmed'; new.verified_by := coalesce(nullif(btrim(public.current_staff_name()), ''), 'Accounts'); new.verified_at := now(); new.verify_note := 'Added by Accounts';   -- ACCOUNTS
      return new;   -- ACCOUNTS
    end if;   -- ACCOUNTS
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
