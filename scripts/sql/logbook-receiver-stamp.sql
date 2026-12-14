-- NOT APPLIED. Needs Sanny's go-ahead; read the live trigger order on nex_logbook_receipts first.
-- Why: the app now sends the signed-in name as the Logbook receiver and never changes it on edit.
-- This trigger makes the database enforce the same, so a hand-made request cannot choose another receiver.
-- Trigger name starts with b_ so it runs after any a_ triggers and before the others (BEFORE triggers fire in name order).
-- Rollback: drop trigger b_receipt_receiver on public.nex_logbook_receipts; drop function public.nex_receipt_receiver_stamp();

create or replace function public.nex_receipt_receiver_stamp() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then return new; end if;
  if tg_op = 'INSERT' then
    new.receiver := coalesce(public.current_staff_name(), new.receiver);
  elsif new.receiver is distinct from old.receiver then
    new.receiver := old.receiver;
  end if;
  return new;
end $$;
revoke all on function public.nex_receipt_receiver_stamp() from public, anon, authenticated;
drop trigger if exists b_receipt_receiver on public.nex_logbook_receipts;
create trigger b_receipt_receiver before insert or update on public.nex_logbook_receipts
  for each row execute function public.nex_receipt_receiver_stamp();
