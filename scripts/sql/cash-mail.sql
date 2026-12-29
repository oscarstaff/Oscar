-- APPLIED to the live project on 30 Dec 2026 (switched off: start_at is empty). Additive only. Safe to run again.
-- The cash receipt email (Sanny, 30 Dec 2026): after a cash payment is saved Yatra asks whether to email the student. Nothing here sends anything by itself.
-- New table nex_cash_mail: one row for each cash payment that somebody recorded after the switch-on time, so nothing is forgotten and nobody is emailed twice for one payment.
-- Rows are made only by the database (a trigger on nex_payments) and changed only by the functions below. Staff can read it. Imports, bulk SQL and older payments never get a row (created_uid is empty, or too old).
-- It starts SWITCHED OFF. Switch on (after the mailbox is connected and tested):  update public.nex_cash_mail_config set start_at = now();
-- Pause:  update public.nex_cash_mail_config set start_at = null;     Rollback:  drop trigger zz_cash_mail on public.nex_payments;  (keep the table: it says who was emailed)
begin;
set local lock_timeout = '5s';   -- never holds up staff who are saving payments: it gives up instead, and can be run again
create table if not exists public.nex_cash_mail_config (id boolean primary key default true check (id), start_at timestamptz);
insert into public.nex_cash_mail_config (id) values (true) on conflict do nothing;
alter table public.nex_cash_mail_config enable row level security;
revoke all on public.nex_cash_mail_config from public, anon, authenticated;

create table if not exists public.nex_cash_mail (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null unique references public.nex_payments(id) on delete cascade,
  status text not null default 'open' check (status in ('open','sending','sent','check','by_hand','not_needed')),   -- check = it may have gone: look in the Sent folder
  last_error text,
  to_email text, sent_amount numeric, sent_paid_on date, sent_at timestamptz,
  handled_by text, handled_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists nex_cash_mail_status_idx on public.nex_cash_mail (status, created_at desc);
alter table public.nex_cash_mail enable row level security;
revoke all on public.nex_cash_mail from public, anon, authenticated;
grant select on public.nex_cash_mail to authenticated;
grant select, insert, update, delete on public.nex_cash_mail to service_role;
drop policy if exists nex_cash_mail_sel on public.nex_cash_mail;
create policy nex_cash_mail_sel on public.nex_cash_mail for select to authenticated using ((select public.nex_open()));
drop policy if exists yatra_lock_hours on public.nex_cash_mail;
create policy yatra_lock_hours on public.nex_cash_mail as restrictive for all to authenticated using ((select public.yatra_lock_ok())) with check ((select public.yatra_lock_ok()));
drop trigger if exists t_touch on public.nex_cash_mail;
create trigger t_touch before update on public.nex_cash_mail for each row execute function public.nex_touch();
drop trigger if exists t_audit on public.nex_cash_mail;
create trigger t_audit after insert or update or delete on public.nex_cash_mail for each row execute function public.nex_audit_row();
drop trigger if exists t_live_ping on public.nex_cash_mail;
create trigger t_live_ping after insert or update or delete on public.nex_cash_mail for each statement execute function public.nex_live_ping_fn();

-- cash that has come in, not voided, on a student
create or replace function public.nex_cash_mail_ok(p public.nex_payments) returns boolean
language sql immutable set search_path to 'public', 'pg_temp' as $f$
  select lower(btrim(coalesce(p.method, ''))) = 'cash' and coalesce(p.verify_status, '') = 'confirmed' and p.voided_at is null and p.student_id is not null $f$;

create or replace function public.nex_cash_mail_queue() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
declare s timestamptz;
begin
  begin
    select start_at into s from public.nex_cash_mail_config;
    if s is not null and coalesce(current_setting('nex.pay_move', true), '') <> txid_current()::text   -- not a move or split of money that was recorded before
       and new.created_uid is not null and new.created_at >= s and public.nex_cash_mail_ok(new) then
      insert into public.nex_cash_mail (payment_id) values (new.id) on conflict (payment_id) do nothing;
    end if;
  exception when others then raise warning 'cash mail: %', sqlerrm;   -- never stops a payment from saving
  end;
  return null;
end $f$;
drop trigger if exists zz_cash_mail on public.nex_payments;
create trigger zz_cash_mail after insert or update of student_id, method, verify_status, voided_at on public.nex_payments for each row execute function public.nex_cash_mail_queue();

-- the email function (service role only) takes the row before it sends, so two people pressing Send together send once.
-- p_again: staff were told it may already have gone, looked, and want to send it. A row left on "sending" for 10 minutes counts as "may have gone".
create or replace function public.nex_cash_mail_claim(p_payment uuid, p_to text, p_staff text, p_student uuid, p_amount numeric, p_paid_on date, p_again boolean default false) returns text
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
declare m public.nex_cash_mail; p public.nex_payments;
begin
  select * into p from public.nex_payments where id = p_payment for share;   -- the payment first, then its row: the same order as an edit or a delete
  if not found or not public.nex_cash_mail_ok(p) then return 'gone'; end if;
  select * into m from public.nex_cash_mail where payment_id = p_payment for update;
  if not found then return 'gone'; end if;
  if m.status = 'sent' then return 'sent'; end if;
  if m.status in ('by_hand','not_needed') then return 'done'; end if;
  if m.status = 'sending' and m.updated_at > now() - interval '10 minutes' then return 'busy'; end if;
  if m.status in ('sending','check') and not coalesce(p_again, false) then return 'maybe'; end if;
  if (p.student_id, p.amount, p.paid_on) is distinct from (p_student, p_amount, p_paid_on) then return 'changed'; end if;   -- what staff read is no longer true
  update public.nex_cash_mail set status = 'sending', last_error = null, to_email = p_to, sent_amount = p.amount, sent_paid_on = p.paid_on, handled_by = p_staff, handled_at = now() where id = m.id;
  return 'ok';
end $f$;

create or replace function public.nex_cash_mail_finish(p_payment uuid, p_result text, p_error text default null) returns void
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
begin
  if p_result is null or p_result not in ('sent','open','check') then raise exception 'bad result'; end if;
  update public.nex_cash_mail set status = p_result, sent_at = case when p_result = 'sent' then now() end, last_error = left(p_error, 300)
   where payment_id = p_payment and status = 'sending';
end $f$;

-- the list's own buttons: Already sent, Not needed, Put back
create or replace function public.nex_cash_mail_mark(p_payment uuid, p_to text) returns void
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
declare st text; at timestamptz;
begin
  if auth.uid() is null or not coalesce(public.nex_open(), false) or not coalesce(public.yatra_lock_ok(), false) or not coalesce(public.nex_can_act(), false) then
    raise exception 'You cannot change this right now.' using errcode = '42501'; end if;
  select status, updated_at into st, at from public.nex_cash_mail where payment_id = p_payment for update;
  if p_to in ('by_hand','not_needed') and (st in ('open','check') or (st = 'sending' and at < now() - interval '10 minutes')) then null;
  elsif p_to = 'open' and st in ('by_hand','not_needed') then null;
  else raise exception 'This one has already changed. Refresh and look again.' using errcode = 'P0001'; end if;
  update public.nex_cash_mail set status = p_to, last_error = null, handled_by = public.current_staff_name(), handled_at = now() where payment_id = p_payment;
end $f$;

revoke all on function public.nex_cash_mail_ok(public.nex_payments), public.nex_cash_mail_queue(), public.nex_cash_mail_claim(uuid, text, text, uuid, numeric, date, boolean), public.nex_cash_mail_finish(uuid, text, text), public.nex_cash_mail_mark(uuid, text) from public, anon, authenticated;
grant execute on function public.nex_cash_mail_claim(uuid, text, text, uuid, numeric, date, boolean), public.nex_cash_mail_finish(uuid, text, text) to service_role;
grant execute on function public.nex_cash_mail_mark(uuid, text) to authenticated;
commit;
notify pgrst, 'reload schema';
