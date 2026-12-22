-- NOT APPLIED - needs Sanny's go-ahead. Run BEFORE the app change is merged. Safe to run again. Changes no rows.
-- WHAT IT DOES: "Money not found" on the Record payment form. A new payment that arrives marked rejected WITH a reason keeps that mark, so it never counts as paid.
--   Until now the database replaced the mark: cash became confirmed, and anything a hub admin added was verified at once.
-- Never for cash: cash that was handed over must reach the admins' Cash receipts, so a cash payment ignores the mark and is saved as it is today. The form refuses it first.
-- Anyone who may add a payment may do this: it can only make a payment count for less. Confirming one is still only for Accounts (nex_verify_payment) and hub admins. Updates are untouched.
-- ROLLBACK: run the two functions again without the lines marked NOT FOUND.
begin;
create or replace function public.nex_pay_status() returns trigger
language plpgsql set search_path to 'public', 'pg_temp' as $function$
declare m text := lower(btrim(coalesce(new.method, ''))); via boolean := coalesce(current_setting('nex.pay_verify', true), '') = 'on';
begin
  if coalesce(auth.role(), '') in ('', 'service_role') then return new; end if;   -- imports and the SQL editor are trusted
  if tg_op = 'INSERT' then
    if new.verify_status = 'rejected' and m <> 'cash' and nullif(btrim(coalesce(new.verify_note, '')), '') is not null then   -- NOT FOUND
      new.verify_note := btrim(new.verify_note); new.verified_by := public.current_staff_name(); new.verified_at := now();   -- NOT FOUND
      new.handover_status := null; new.handover_by := null; new.handover_at := null; new.handover_note := null;   -- NOT FOUND
      return new;   -- NOT FOUND
    end if;   -- NOT FOUND
    new.verify_status := case when m like '%bank%' then 'pending_verification'
                              when m = 'cash' or public.nex_team_ok(array['Processing','Accounts']) then 'confirmed'
                              else 'pending_verification' end;
    new.verified_by := null; new.verified_at := null; new.verify_note := null;
    new.handover_status := case when m = 'cash' then 'awaiting' else null end;
    new.handover_by := null; new.handover_at := null; new.handover_note := null;
    return new;
  end if;
  if not via then
    new.verify_status := old.verify_status; new.verified_by := old.verified_by; new.verified_at := old.verified_at; new.verify_note := old.verify_note;
    new.handover_status := old.handover_status; new.handover_by := old.handover_by; new.handover_at := old.handover_at; new.handover_note := old.handover_note;
    if m = 'cash' and lower(btrim(coalesce(old.method, ''))) <> 'cash' and old.handover_status is distinct from 'awaiting' then new.handover_status := 'awaiting'; new.handover_by := null; new.handover_at := null; new.handover_note := null; end if;
    if (new.amount is distinct from old.amount or new.method is distinct from old.method) and m like '%bank%' and old.verify_status <> 'pending_verification' then
      new.verify_status := 'pending_verification'; new.verified_by := null; new.verified_at := null; new.verify_note := null;
    end if;
  end if;
  return new;
end $function$;

create or replace function public.nex_pay_auto_verify() returns trigger
language plpgsql set search_path to 'public', 'pg_temp' as $function$
declare nm text;
begin
  if auth.uid() is null and current_user not in ('anon', 'authenticated') then return new; end if;
  new.auto_verified := false; new.auto_verified_by := null; new.auto_verified_at := null; new.auto_review_by := null; new.auto_review_at := null;
  if new.verify_status = 'rejected' then return new; end if;   -- NOT FOUND: nex_pay_status ran first and only leaves this mark when there is a reason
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
