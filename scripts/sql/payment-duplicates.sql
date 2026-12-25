-- NOT APPLIED. Run only with Sanny's go-ahead. Safe to run again. Asked by Sanny 25 Dec 2026.
-- 1. A place to keep "these two are different payments", so the Possible duplicate tag goes away for good. Accounts and admins say it, through the function only. The warnings themselves need no SQL.
-- 2. A payment changed from Cash to something else loses its cash marks and waits for Accounts like any other. Before, a hub admin's cash changed to Bank transfer kept "Auto-verified" and "Cash handover not checked", and one changed to Card stayed confirmed with nobody checking it.
-- ROLLBACK: drop function public.nex_payments_different(uuid, uuid[]); drop table public.nex_payment_different; then run nex_pay_status from payment-not-found.sql and nex_pay_auto_cols_guard without the one new line.
create table if not exists public.nex_payment_different (
  payment_a uuid not null references public.nex_payments(id) on delete cascade, payment_b uuid not null references public.nex_payments(id) on delete cascade,
  by_name text, by_uid uuid, created_at timestamptz not null default now(), primary key (payment_a, payment_b), check (payment_a < payment_b));
create index if not exists nex_payment_different_b_idx on public.nex_payment_different (payment_b);
alter table public.nex_payment_different enable row level security;
revoke all on public.nex_payment_different from public, anon, authenticated; grant select on public.nex_payment_different to authenticated;
drop policy if exists nex_payment_different_sel on public.nex_payment_different;
create policy nex_payment_different_sel on public.nex_payment_different for select to authenticated using ((select public.nex_open()));
drop policy if exists yatra_lock_hours on public.nex_payment_different;
create policy yatra_lock_hours on public.nex_payment_different as restrictive for all to authenticated using ((select public.yatra_lock_ok())) with check ((select public.yatra_lock_ok()));

create or replace function public.nex_payments_different(p_payment uuid, p_others uuid[])
returns integer language plpgsql security definer set search_path to 'public', 'pg_temp'
as $fn$
declare n integer; sid public.nex_payments.student_id%type;
begin
  if not coalesce(public.yatra_lock_ok(), false) then raise exception 'Yatra is closed.' using errcode = '42501'; end if;
  if auth.uid() is null or not coalesce(public.nex_open(), false) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if not coalesce(public.nex_can_act(), false) then raise exception 'Yatra is view-only right now, so nothing was changed.' using errcode = '42501'; end if;
  if not coalesce(public.nex_team_ok(array['Accounts']), false) then raise exception 'Only Accounts and admins can say two payments are different.' using errcode = '42501'; end if;
  if p_others is null or cardinality(p_others) not between 1 and 20 then raise exception 'Nothing to mark.'; end if;
  select student_id into sid from public.nex_payments where id = p_payment;
  if not found then raise exception 'Payment not found'; end if;
  insert into public.nex_payment_different (payment_a, payment_b, by_name, by_uid)
  select distinct least(p_payment, o.id), greatest(p_payment, o.id), public.current_staff_name(), auth.uid() from public.nex_payments o
   where o.id = any (p_others) and o.id <> p_payment and (o.student_id is not distinct from sid or o.student_id is null or sid is null)
  on conflict do nothing;
  get diagnostics n = row_count; return n;
end $fn$;
revoke all on function public.nex_payments_different(uuid, uuid[]) from public, anon; grant execute on function public.nex_payments_different(uuid, uuid[]) to authenticated;

create or replace function public.nex_pay_status()
 returns trigger language plpgsql set search_path to 'public', 'pg_temp'
as $function$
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
    if m <> 'cash' and lower(btrim(coalesce(old.method, ''))) = 'cash' then   -- NOT CASH ANY MORE: the cash marks go and Accounts check it
      new.handover_status := null; new.handover_by := null; new.handover_at := null; new.handover_note := null;
      new.auto_verified := false; new.auto_verified_by := null; new.auto_verified_at := null; new.auto_review_by := null; new.auto_review_at := null;
      if old.verify_status is distinct from 'rejected' then new.verify_status := 'pending_verification'; new.verified_by := null; new.verified_at := null; new.verify_note := null; end if;
    end if;
  end if;
  return new;
end $function$;

create or replace function public.nex_pay_auto_cols_guard()
 returns trigger language plpgsql set search_path to 'public', 'pg_temp'
as $function$
begin
  if coalesce(current_setting('nex.auto_ack', true), '') = 'on' then return new; end if;
  if auth.uid() is null and current_user not in ('anon', 'authenticated') then return new; end if;
  -- cleared by nex_pay_status because the payment is not cash any more: it waits for Accounts, so nothing is confirmed this way
  if lower(btrim(coalesce(old.method, ''))) = 'cash' and lower(btrim(coalesce(new.method, ''))) <> 'cash' and not coalesce(new.auto_verified, false) and num_nulls(new.auto_verified_by, new.auto_verified_at, new.auto_review_by, new.auto_review_at) = 4 and new.verify_status is distinct from 'confirmed' then return new; end if;
  raise exception 'The auto-verified marks cannot be changed here. Use Acknowledge or Not found on the Payments page.' using errcode = '42501';
end $function$;
