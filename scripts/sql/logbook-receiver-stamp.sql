-- NOT APPLIED. Needs Sanny's go-ahead; read the live trigger order on nex_logbook_receipts first.
-- Why: the app now sends the signed-in name as the Logbook receiver and never changes it on edit.
-- This trigger makes the database enforce the same, so a hand-made request cannot choose another receiver.
-- Trigger name starts with b_ so it runs after any a_ triggers and before the others (BEFORE triggers fire in name order).
-- Check first (read-only): (1) what creates the receipts that show "System (automatic)" (no receiver); if it runs inside a staff sign-in
-- (e.g. a SECURITY DEFINER RPC) this trigger would stamp a name over it or reject it, so give it an explicit bypass.
-- (2) public.current_staff_name() must return the same spelling as the name Yatra shows (ME.name), or "Received by me" will miss rows.
-- Rollback: drop trigger b_receipt_receiver on public.nex_logbook_receipts; drop function public.nex_receipt_receiver_stamp();

create or replace function public.nex_receipt_receiver_stamp() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  -- Service role, SQL editor and relays keep full control. Signed-in staff (and anon) are stamped.
  if coalesce(auth.role(), '') in ('', 'service_role') then return new; end if;
  if tg_op = 'INSERT' then
    new.receiver := public.current_staff_name();
    if new.receiver is null then
      raise exception 'Your sign-in is not linked to a staff name.' using errcode = '42501';
    end if;
  elsif new.receiver is distinct from old.receiver then
    new.receiver := old.receiver;
  end if;
  return new;
end $$;
revoke all on function public.nex_receipt_receiver_stamp() from public, anon, authenticated;
drop trigger if exists b_receipt_receiver on public.nex_logbook_receipts;
create trigger b_receipt_receiver before insert or update on public.nex_logbook_receipts
  for each row execute function public.nex_receipt_receiver_stamp();
