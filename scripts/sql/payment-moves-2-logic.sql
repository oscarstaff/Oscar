-- NOT APPLIED. Do NOT run on the live project (kokvtrlhdbxwtbcppzuo) until Sanny has said go. Needs payment-moves-1-schema.sql first (it refuses without it).
-- Payment moves, voids and deletes, STEP 2 of 2: the rules. Run between 19:30 and 8:00 Sydney (the file refuses outside it). Safe to run twice. One transaction.
-- Written from the plan and from the live facts read on 16 Dec 2026 (triggers on nex_payments, nex_pay_guard, nex_pay_status, nex_paid_after_payment, the nex_payments_del policy, nex_touch).
--
-- WHAT IT DOES
--  1. nex_void_payment(p_payment, p_reason)         HUB ADMINS ONLY (is_current_user_hub_admin(); nex_admin_ok() is wider: it also takes Yatra-only admins).
--                                                    Every function below needs a signed-in staff user (auth.uid() is not null): the SQL editor and the service role cannot call them, which is stricter on purpose.
--                                                    Keeps the row, sets verify_status = 'rejected' AND voided_at / voided_by / void_reason, so it never counts.
--                                                    An auto-verified payment nobody has reviewed is stamped as reviewed, so it leaves the Accounts banner. A history row is written first.
--  2. nex_move_payment(p_payment, p_to_enrolment, p_reason, p_force_duplicate)
--                                                    SAME STUDENT ONLY (another enrolment of the student the payment is already on). Processing, Accounts and admins.
--                                                    The payment's queue row follows it; a PROCESSED queue row is reset to a new draft so Processing checks it again. A payment with no enrolment
--                                                    and no queue row (and confirmed) gets a new draft queue row on the target, as Record payment does. Refunds linked to the payment move with it.
--                                                    Only rows that sit on the payment's current enrolment are touched. A possible duplicate (same student, date, amount, and reference when both have one;
--                                                    voided and rejected ignored) is refused unless a hub admin passes p_force_duplicate. A closed target is NOT refused: the app warns and asks for a tick.
--                                                    Cross-student move is NOT built. Its name will be nex_transfer_payment, its history rows use kind 'transfer', and a request/approval table (two staff) can be added beside nex_payment_events.
--  3. nex_delete_payment(p_payment, p_reason)       HUB ADMINS ONLY. Writes the history row with the whole payment, its queue rows and its refund links FIRST, then erases the payment and its queue rows.
--                                                    Linked refunds stay on the enrolment (their payment link is cleared).
--  4. nex_undo_payment_event(p_event, p_reason, p_force_duplicate)
--                                                    Restore (undoes a void; hub admins; the duplicate rule is checked again) and Move back (undoes a move; Processing, Accounts, admins).
--                                                    Only the NEWEST history row of a payment can be undone, and only while the payment is still where that row left it. Move back also refuses when
--                                                    Processing has changed the queue row since the move. A delete cannot be undone (the snapshot stays in the history).
--  5. nex_payment_moves_ready()                     true when steps 1 and 2 are in. The app asks it, so the buttons stay hidden until now.
--  6. Guards (security INVOKER). Trusted callers are the SQL editor, migrations and the service role: no signed-in user, and either not an API request (session_user is not 'authenticator') or the service role.
--     Inside the functions above the guards are told "this change is mine" by a marker (below), because current_user there is the function owner.
--       zz_pay_move_guard    student_id / enrolment_id change only through the functions above, or: a payment with no student can be linked (Link to student; the database stamps linked_at, linked_by and linked_by_uid),
--                            only the person who linked it (same user id, not just the same name) can unlink it, within 2 minutes (the Undo toast); an unlinked payment has no enrolment, and a payment with no enrolment can be given one of the same student. An enrolment must belong
--                            to the payment's student. The browser cannot set linked_at / linked_by.
--       zz_pay_link_ins      a new payment starts with no link stamp, the real creation time, and created_uid / created_by from the signed-in user; its enrolment must belong to its student.
--       zz_pay_created_guard id, created_at, created_by and created_uid cannot be changed by hand.
--       zz_pay_void_ins / zz_pay_void_guard   voided_* cannot be set or changed by hand; nothing on a voided payment can be changed by hand (only its updated_at moves).
--       zz_pay_delete_guard  a payment is deleted only by nex_delete_payment, or by the Undo of a payment you added (same user id) under 2 minutes ago (no refund, no history), or by the SQL editor / service role.
--                            A payment added before created_uid existed has no such Undo.
--                            The existing policy nex_payments_del is left as it is: the guard is what closes the direct delete.
--  The functions tell the guards "this change is mine" with a setting that holds the current transaction id, so it cannot be set ahead of time or carried to another request.
--
-- nex_pay_status (read live on 16 Dec 2026) does not raise: on UPDATE, unless the transaction-local setting nex.pay_verify = 'on', it copies the old verify_status, verified_* and handover_* back over the new row.
-- So Void and Restore switch nex.pay_verify on just for their one UPDATE and switch it off straight after. It also puts a bank payment back to pending_verification when the amount or method changes: no function here touches either.
--
-- NOT CHANGED: nex_pay_guard, nex_pay_status, nex_verify_payment, nex_paid_after_payment, nex_recalc_paid, the nex_payments_del policy.
-- NOT KNOWN (not readable from the repo): nex_view_only() is called as a boolean function with no arguments (the file refuses to install if it is not).

begin;
-- >>> sydney guard
do $$ begin
  if (now() at time zone 'Australia/Sydney')::time between time '08:00' and time '19:30' then
    raise exception 'Not now: run this between 19:30 and 8:00 Sydney time.';
  end if;
  if to_regclass('public.nex_payment_events') is null
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'nex_payments' and column_name = 'voided_at')
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'nex_payments' and column_name = 'linked_by_uid')
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'nex_payments' and column_name = 'created_uid')
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'nex_payment_events' and column_name = 'queue_after') then
    raise exception 'Run payment-moves-1-schema.sql first.';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'nex_payments' and column_name = 'auto_review_at')
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'nex_payment_queue' and column_name = 'instalment_no') then
    raise exception 'Run payments-routing-1-schema.sql first (auto_review_at / instalment_no are missing).';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'nex_payments' and column_name = 'created_by')
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'nex_refunds' and column_name = 'payment_id') then
    raise exception 'nex_payments.created_by or nex_refunds.payment_id is missing. Stop and read the live columns first.';
  end if;
  if to_regprocedure('public.yatra_lock_ok()') is null or to_regprocedure('public.nex_admin_ok()') is null or to_regprocedure('public.nex_team_ok(text[])') is null
     or to_regprocedure('public.current_staff_name()') is null or to_regprocedure('public.nex_view_only()') is null or to_regprocedure('public.is_current_user_hub_admin()') is null then
    raise exception 'A helper function is missing (yatra_lock_ok, nex_admin_ok, nex_team_ok, current_staff_name, nex_view_only or is_current_user_hub_admin).';
  end if;
  if (select prorettype from pg_proc where oid = to_regprocedure('public.nex_view_only()')) <> 'boolean'::regtype then
    raise exception 'nex_view_only() does not return a boolean. Read its body first.';
  end if;
end $$;
-- <<< sydney guard

-- the earlier two-argument version of the undo function would stay beside the new one: drop it first
drop function if exists public.nex_undo_payment_event(uuid, text);

-- ---------- A. ready check (the app asks this; it only says yes when the schema step is in) ----------
create or replace function public.nex_payment_moves_ready() returns boolean
language sql stable set search_path to 'public', 'pg_temp' as $f$
  select to_regclass('public.nex_payment_events') is not null
     and exists (select 1 from pg_attribute where attrelid = 'public.nex_payments'::regclass and attname = 'voided_at' and not attisdropped)
     and exists (select 1 from pg_attribute where attrelid = 'public.nex_payments'::regclass and attname = 'linked_at' and not attisdropped)
$f$;
revoke all on function public.nex_payment_moves_ready() from public, anon;
grant execute on function public.nex_payment_moves_ready() to authenticated;

-- ---------- B. guards ----------
-- B1. who may change the student or the enrolment of a payment, and the link stamp
create or replace function public.nex_pay_move_guard() returns trigger
language plpgsql set search_path to 'public', 'pg_temp' as $f$
begin
  if auth.uid() is null and (session_user <> 'authenticator' or auth.role() = 'service_role') then return new; end if;   -- trusted: the SQL editor, a migration or the service role (no signed-in user, and not an API request)
  if coalesce(current_setting('nex.pay_move', true), '') = txid_current()::text then   -- one of the functions below: it keeps the link stamp, and the enrolment must still belong to the student
    if new.enrolment_id is not null and not exists (select 1 from public.nex_enrolments e where e.id = new.enrolment_id and e.student_id = new.student_id) then
      raise exception 'That enrolment does not belong to this payment''s student.' using errcode = '42501';
    end if;
    return new;
  end if;
  new.linked_at := old.linked_at; new.linked_by := old.linked_by; new.linked_by_uid := old.linked_by_uid;   -- the browser never sets the link stamp
  if new.student_id is not distinct from old.student_id then
    if new.enrolment_id is not distinct from old.enrolment_id then return new; end if;   -- only the stamp was touched: nothing changes
    if old.enrolment_id is null then   -- give a payment with no enrolment one (an enrolment of this payment's student)
      if not exists (select 1 from public.nex_enrolments e where e.id = new.enrolment_id and e.student_id = new.student_id) then
        raise exception 'That enrolment does not belong to this payment''s student.' using errcode = '42501';
      end if;
      return new;
    end if;
  elsif old.student_id is null then   -- Link to student
    if new.enrolment_id is not null and not exists (select 1 from public.nex_enrolments e where e.id = new.enrolment_id and e.student_id = new.student_id) then
      raise exception 'That enrolment does not belong to this student.' using errcode = '42501';
    end if;
    new.linked_at := now(); new.linked_by := nullif(btrim(public.current_staff_name()), ''); new.linked_by_uid := auth.uid();
    return new;
  elsif new.student_id is null and auth.uid() is not null and old.linked_by_uid = auth.uid() and old.linked_at > now() - interval '2 minutes' then   -- Undo of a link, by the same signed-in user
    new.linked_at := null; new.linked_by := null; new.linked_by_uid := null;
    new.enrolment_id := null;   -- an unlinked payment belongs to no enrolment
    return new;
  end if;
  raise exception 'A payment cannot be moved here. Use Move payment on the Payments page or the student''s Money tab.' using errcode = '42501';
end $f$;
revoke all on function public.nex_pay_move_guard() from public, anon, authenticated;
drop trigger if exists zz_pay_move_guard on public.nex_payments;
create trigger zz_pay_move_guard before update on public.nex_payments for each row
  when (old.student_id is distinct from new.student_id or old.enrolment_id is distinct from new.enrolment_id or old.linked_at is distinct from new.linked_at or old.linked_by is distinct from new.linked_by or old.linked_by_uid is distinct from new.linked_by_uid)
  execute function public.nex_pay_move_guard();

-- B1b. a new payment starts with no link stamp, the real creation time and the signed-in user as its creator; its enrolment must belong to its student
create or replace function public.nex_pay_link_ins() returns trigger
language plpgsql set search_path to 'public', 'pg_temp' as $f$
begin
  if auth.uid() is null and (session_user <> 'authenticator' or auth.role() = 'service_role') then return new; end if;
  new.linked_at := null; new.linked_by := null; new.linked_by_uid := null; new.created_at := now(); new.created_uid := auth.uid();
  if nullif(btrim(public.current_staff_name()), '') is not null then new.created_by := btrim(public.current_staff_name()); end if;
  if new.enrolment_id is not null and not exists (select 1 from public.nex_enrolments e where e.id = new.enrolment_id and e.student_id = new.student_id) then
    raise exception 'That enrolment does not belong to this payment''s student.' using errcode = '42501';
  end if;
  return new;
end $f$;
revoke all on function public.nex_pay_link_ins() from public, anon, authenticated;
drop trigger if exists zz_pay_link_ins on public.nex_payments;
create trigger zz_pay_link_ins before insert on public.nex_payments for each row execute function public.nex_pay_link_ins();

-- B1c. id, created_at, created_by and created_uid cannot be changed by hand (the fresh-payment Undo relies on them)
create or replace function public.nex_pay_created_guard() returns trigger
language plpgsql set search_path to 'public', 'pg_temp' as $f$
begin
  if auth.uid() is null and (session_user <> 'authenticator' or auth.role() = 'service_role') then return new; end if;
  new.id := old.id; new.created_at := old.created_at; new.created_by := old.created_by; new.created_uid := old.created_uid;
  return new;
end $f$;
revoke all on function public.nex_pay_created_guard() from public, anon, authenticated;
drop trigger if exists zz_pay_created_guard on public.nex_payments;
create trigger zz_pay_created_guard before update on public.nex_payments for each row
  when (old.id is distinct from new.id or old.created_at is distinct from new.created_at or old.created_by is distinct from new.created_by or old.created_uid is distinct from new.created_uid)
  execute function public.nex_pay_created_guard();

-- B2. the voided_* columns, and everything about a voided payment
create or replace function public.nex_pay_void_guard() returns trigger
language plpgsql set search_path to 'public', 'pg_temp' as $f$
begin
  if auth.uid() is null and (session_user <> 'authenticator' or auth.role() = 'service_role') then return new; end if;   -- trusted: the SQL editor, a migration or the service role (no signed-in user, and not an API request)
  if tg_op = 'INSERT' then   -- a new payment is never born voided
    new.voided_at := null; new.voided_by := null; new.void_reason := null;
    return new;
  end if;
  if coalesce(current_setting('nex.pay_move', true), '') = txid_current()::text then return new; end if;
  if old.voided_at is not null then raise exception 'A voided payment cannot be changed. A hub admin can Restore it first.' using errcode = '42501'; end if;
  raise exception 'A payment can only be voided or restored with Void payment or Restore on the Payments page.' using errcode = '42501';
end $f$;
revoke all on function public.nex_pay_void_guard() from public, anon, authenticated;
drop trigger if exists zz_pay_void_ins on public.nex_payments;
create trigger zz_pay_void_ins before insert on public.nex_payments for each row
  when (new.voided_at is not null or new.voided_by is not null or new.void_reason is not null)
  execute function public.nex_pay_void_guard();
drop trigger if exists zz_pay_void_guard on public.nex_payments;
create trigger zz_pay_void_guard before update on public.nex_payments for each row
  when (old.voided_at is distinct from new.voided_at or old.voided_by is distinct from new.voided_by or old.void_reason is distinct from new.void_reason
        or (old.voided_at is not null and (to_jsonb(old) - 'updated_at') is distinct from (to_jsonb(new) - 'updated_at')))
  execute function public.nex_pay_void_guard();

-- B3. a payment is deleted only by nex_delete_payment, or by the Undo of a payment you just added (same signed-in user)
create or replace function public.nex_pay_delete_guard() returns trigger
language plpgsql set search_path to 'public', 'pg_temp' as $f$
begin
  if coalesce(current_setting('nex.pay_move', true), '') = txid_current()::text then return old; end if;
  if auth.uid() is null and (session_user <> 'authenticator' or auth.role() = 'service_role') then return old; end if;
  if old.created_at > now() - interval '2 minutes' and old.created_at <= now()
     and old.created_uid is not null and old.created_uid = auth.uid()
     and not exists (select 1 from public.nex_refunds r where r.payment_id = old.id)
     and not exists (select 1 from public.nex_payment_events e where e.payment_id = old.id) then
    return old;   -- the 6-second Undo of a payment you just added
  end if;
  raise exception 'A payment cannot be deleted here. A hub admin can use Delete payment on the Payments page.' using errcode = '42501';
end $f$;
revoke all on function public.nex_pay_delete_guard() from public, anon, authenticated;
drop trigger if exists zz_pay_delete_guard on public.nex_payments;
create trigger zz_pay_delete_guard before delete on public.nex_payments for each row execute function public.nex_pay_delete_guard();

-- ---------- C. VOID (hub admins only) ----------
create or replace function public.nex_void_payment(p_payment uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
declare pay public.nex_payments; nm text; rsn text := btrim(coalesce(p_reason, '')); q jsonb; rf jsonb; ev uuid; stamp boolean;
begin
  if not public.yatra_lock_ok() then raise exception 'Yatra is closed.' using errcode = '42501'; end if;
  if auth.uid() is null or coalesce(public.nex_view_only(), false) then raise exception 'This account cannot change payments.' using errcode = '42501'; end if;
  if not coalesce(public.is_current_user_hub_admin(), false) then raise exception 'Only hub admins can void a payment.' using errcode = '42501'; end if;
  if char_length(rsn) not between 5 and 500 then raise exception 'Say why, in 5 to 500 characters.' using errcode = '22023'; end if;
  select * into pay from public.nex_payments where id = p_payment for update;
  if not found then raise exception 'That payment no longer exists.' using errcode = 'P0002'; end if;
  if pay.voided_at is not null then raise exception 'This payment is already voided.' using errcode = 'P0001'; end if;
  perform 1 from public.nex_payment_queue where payment_id = p_payment for update;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]'::jsonb) into q from public.nex_payment_queue x where x.payment_id = p_payment;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]'::jsonb) into rf from public.nex_refunds x where x.payment_id = p_payment;
  nm := coalesce(nullif(btrim(public.current_staff_name()), ''), 'Admin');
  stamp := coalesce(pay.auto_verified, false) and pay.auto_review_at is null;   -- an auto-verified payment nobody reviewed leaves the Accounts banner
  perform set_config('nex.pay_move', txid_current()::text, true);
  if stamp then perform set_config('nex.auto_ack', 'on', true); end if;
  perform set_config('nex.pay_verify', 'on', true);   -- nex_pay_status silently puts verify_status back unless this is on
  update public.nex_payments set verify_status = 'rejected', voided_at = now(), voided_by = nm, void_reason = rsn,
         auto_review_by = case when stamp then nm else auto_review_by end, auto_review_at = case when stamp then now() else auto_review_at end
   where id = p_payment;
  perform set_config('nex.pay_verify', '', true);
  perform set_config('nex.auto_ack', 'off', true);
  perform set_config('nex.pay_move', '', true);
  insert into public.nex_payment_events (payment_id, kind, amount, from_student_id, to_student_id, from_enrolment_id, to_enrolment_id, reason, by_name, by_uid, verify_status_before, verified_by_before, verified_at_before, verify_note_before, queue_before, refunds_before, row_snapshot)
  values (p_payment, 'void', pay.amount, pay.student_id, pay.student_id, pay.enrolment_id, pay.enrolment_id, rsn, nm, auth.uid(), pay.verify_status, pay.verified_by, pay.verified_at, pay.verify_note, q, rf, to_jsonb(pay))
  returning id into ev;
  return jsonb_build_object('event_id', ev, 'refund_on_record', jsonb_array_length(rf) > 0);
end $f$;
revoke all on function public.nex_void_payment(uuid, text) from public, anon;
grant execute on function public.nex_void_payment(uuid, text) to authenticated;

-- ---------- D. MOVE to another enrolment of the SAME student ----------
create or replace function public.nex_move_payment(p_payment uuid, p_to_enrolment uuid, p_reason text, p_force_duplicate boolean default false) returns jsonb
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
declare pay public.nex_payments; tgt public.nex_enrolments; nm text; rsn text := btrim(coalesce(p_reason, '')); q jsonb; rf jsonb; qa jsonb; ev uuid;
        qr record; n_reset integer := 0; n_ref integer := 0; closed boolean; moved text[] := '{}'; ins_id text := null; later boolean;
        closing constant text[] := array['certificate_issued', 'not_interested', 'blended', 'issue'];   -- the same list as ENR_CLOSED in pipeline/pl-core.js
begin
  if not public.yatra_lock_ok() then raise exception 'Yatra is closed.' using errcode = '42501'; end if;
  if auth.uid() is null or coalesce(public.nex_view_only(), false) then raise exception 'This account cannot change payments.' using errcode = '42501'; end if;
  if not (coalesce(public.nex_team_ok(array['Processing', 'Accounts']), false) or coalesce(public.nex_admin_ok(), false)) then
    raise exception 'Only the Processing and Accounts teams can move a payment.' using errcode = '42501';
  end if;
  if char_length(rsn) not between 5 and 500 then raise exception 'Say why, in 5 to 500 characters.' using errcode = '22023'; end if;
  select * into pay from public.nex_payments where id = p_payment for update;
  if not found then raise exception 'That payment no longer exists.' using errcode = 'P0002'; end if;
  if pay.voided_at is not null then raise exception 'This payment is voided. Restore it first.' using errcode = 'P0001'; end if;
  if pay.verify_status = 'rejected' then raise exception 'This payment is marked Not received, so it does not count. It cannot be moved.' using errcode = 'P0001'; end if;
  if pay.student_id is null then raise exception 'This payment is not linked to a student yet. Use Link to student.' using errcode = 'P0001'; end if;
  select * into tgt from public.nex_enrolments where id = p_to_enrolment for update;
  if not found or tgt.deleted_at is not null then raise exception 'That enrolment is no longer there.' using errcode = 'P0002'; end if;
  if tgt.student_id is distinct from pay.student_id then raise exception 'A payment can only be moved to another enrolment of the same student.' using errcode = 'P0001'; end if;
  if pay.enrolment_id is not distinct from tgt.id then raise exception 'The payment is already on that enrolment.' using errcode = 'P0001'; end if;
  closed := nullif(to_jsonb(tgt) ->> 'closed_at', '') is not null or tgt.stage = any (closing);   -- a closed target is allowed: the app warns and asks for a tick
  if exists (select 1 from public.nex_payments x
              where x.student_id = pay.student_id and x.id <> pay.id and x.voided_at is null and x.verify_status is distinct from 'rejected'
                and x.paid_on is not distinct from pay.paid_on and x.amount is not distinct from pay.amount
                and (nullif(btrim(pay.reference), '') is null or nullif(btrim(x.reference), '') is null or lower(btrim(x.reference)) = lower(btrim(pay.reference)))) then
    if not coalesce(p_force_duplicate, false) then
      raise exception 'This looks like a duplicate of another payment for this student (same date and amount). Check it before you move it.' using errcode = 'P0001';
    end if;
    if not coalesce(public.is_current_user_hub_admin(), false) then raise exception 'Only a hub admin can move a possible duplicate.' using errcode = '42501'; end if;
  end if;
  perform 1 from public.nex_payment_queue where payment_id = p_payment for update;
  -- only rows that sit on the payment's current enrolment travel with it
  select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]'::jsonb) into q from public.nex_payment_queue x where x.payment_id = p_payment and x.enrolment_id is not distinct from pay.enrolment_id;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]'::jsonb) into rf from public.nex_refunds x where x.payment_id = p_payment and x.enrolment_id is not distinct from pay.enrolment_id;
  nm := coalesce(nullif(btrim(public.current_staff_name()), ''), 'Staff');
  perform set_config('nex.pay_move', txid_current()::text, true);
  update public.nex_payments set enrolment_id = tgt.id where id = p_payment;
  for qr in select id, processing_step from public.nex_payment_queue where payment_id = p_payment and enrolment_id is not distinct from pay.enrolment_id order by id loop
    -- a processed row goes back to a new draft so Processing checks it again (the route trigger then works out the instalment); any other row just follows the payment
    update public.nex_payment_queue set enrolment_id = tgt.id, updated_by = nm,
           processing_step = case when qr.processing_step = 'processed' then 'draft_not_made' else processing_step end,
           instalment_no = case when qr.processing_step = 'processed' then null else instalment_no end
     where id = qr.id;
    moved := array_append(moved, qr.id::text);
    if qr.processing_step = 'processed' then n_reset := n_reset + 1; end if;
  end loop;
  -- a payment with no enrolment (and so no queue row) that counts as received gets a new draft on the target, the way Record payment does it
  if pay.enrolment_id is null and pay.verify_status = 'confirmed' and not exists (select 1 from public.nex_payment_queue where payment_id = p_payment) then
    later := exists (select 1 from public.nex_payments x where x.enrolment_id = tgt.id and x.id <> p_payment);
    if later then
      insert into public.nex_payment_queue (enrolment_id, payment_id, processing_step, updated_by, queue_status) values (tgt.id, p_payment, 'draft_not_made', nm, 'instalment') returning id::text into ins_id;
    else
      insert into public.nex_payment_queue (enrolment_id, payment_id, processing_step, updated_by) values (tgt.id, p_payment, 'draft_not_made', nm) returning id::text into ins_id;
    end if;
    moved := array_append(moved, ins_id);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'enrolment_id', x.enrolment_id, 'processing_step', x.processing_step) order by x.id), '[]'::jsonb) into qa
    from public.nex_payment_queue x where x.payment_id = p_payment and x.id::text = any (moved);   -- the rows as the move left them
  update public.nex_refunds set enrolment_id = tgt.id where payment_id = p_payment and enrolment_id is not distinct from pay.enrolment_id;
  get diagnostics n_ref = row_count;
  perform set_config('nex.pay_move', '', true);
  insert into public.nex_payment_events (payment_id, kind, amount, from_student_id, to_student_id, from_enrolment_id, to_enrolment_id, reason, by_name, by_uid, verify_status_before, verified_by_before, verified_at_before, verify_note_before, queue_before, queue_after, queue_inserted, refunds_before, row_snapshot)
  values (p_payment, 'move', pay.amount, pay.student_id, pay.student_id, pay.enrolment_id, tgt.id, rsn, nm, auth.uid(), pay.verify_status, pay.verified_by, pay.verified_at, pay.verify_note, q, qa, ins_id, rf, to_jsonb(pay))
  returning id into ev;
  return jsonb_build_object('event_id', ev, 'queue_reset', n_reset, 'queue_added', ins_id is not null, 'refunds_moved', n_ref, 'closed_target', closed);
end $f$;
revoke all on function public.nex_move_payment(uuid, uuid, text, boolean) from public, anon;
grant execute on function public.nex_move_payment(uuid, uuid, text, boolean) to authenticated;

-- ---------- E. DELETE for good (hub admins only). The history row, with the whole payment, is written FIRST ----------
create or replace function public.nex_delete_payment(p_payment uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
declare pay public.nex_payments; nm text; rsn text := btrim(coalesce(p_reason, '')); q jsonb; rf jsonb; ev uuid;
begin
  if not public.yatra_lock_ok() then raise exception 'Yatra is closed.' using errcode = '42501'; end if;
  if auth.uid() is null or coalesce(public.nex_view_only(), false) then raise exception 'This account cannot change payments.' using errcode = '42501'; end if;
  if not coalesce(public.is_current_user_hub_admin(), false) then raise exception 'Only hub admins can delete a payment.' using errcode = '42501'; end if;
  if char_length(rsn) not between 5 and 500 then raise exception 'Say why, in 5 to 500 characters.' using errcode = '22023'; end if;
  select * into pay from public.nex_payments where id = p_payment for update;
  if not found then raise exception 'That payment no longer exists.' using errcode = 'P0002'; end if;
  perform 1 from public.nex_payment_queue where payment_id = p_payment for update;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]'::jsonb) into q from public.nex_payment_queue x where x.payment_id = p_payment;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]'::jsonb) into rf from public.nex_refunds x where x.payment_id = p_payment;
  nm := coalesce(nullif(btrim(public.current_staff_name()), ''), 'Admin');
  insert into public.nex_payment_events (payment_id, kind, amount, from_student_id, to_student_id, from_enrolment_id, to_enrolment_id, reason, by_name, by_uid, verify_status_before, verified_by_before, verified_at_before, verify_note_before, queue_before, refunds_before, row_snapshot)
  values (p_payment, 'delete', pay.amount, pay.student_id, null, pay.enrolment_id, null, rsn, nm, auth.uid(), pay.verify_status, pay.verified_by, pay.verified_at, pay.verify_note, q, rf, to_jsonb(pay))
  returning id into ev;
  perform set_config('nex.pay_move', txid_current()::text, true);
  update public.nex_refunds set payment_id = null where payment_id = p_payment;   -- a refund stays on the enrolment's record; only its link to this payment goes
  delete from public.nex_payment_queue where payment_id = p_payment;
  delete from public.nex_payments where id = p_payment;
  perform set_config('nex.pay_move', '', true);
  return jsonb_build_object('event_id', ev, 'refund_on_record', jsonb_array_length(rf) > 0);
end $f$;
revoke all on function public.nex_delete_payment(uuid, text) from public, anon;
grant execute on function public.nex_delete_payment(uuid, text) to authenticated;

-- ---------- F. RESTORE a voided payment / MOVE BACK a moved one ----------
create or replace function public.nex_undo_payment_event(p_event uuid, p_reason text, p_force_duplicate boolean default false) returns jsonb
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
declare ev public.nex_payment_events; pay public.nex_payments; src public.nex_enrolments; nm text; rsn text := btrim(coalesce(p_reason, '')); q jsonb; rf jsonb; nid uuid; el jsonb; rec public.nex_payment_queue; n_ref integer := 0; auto boolean;
begin
  if not public.yatra_lock_ok() then raise exception 'Yatra is closed.' using errcode = '42501'; end if;
  if auth.uid() is null or coalesce(public.nex_view_only(), false) then raise exception 'This account cannot change payments.' using errcode = '42501'; end if;
  if char_length(rsn) not between 5 and 500 then raise exception 'Say why, in 5 to 500 characters.' using errcode = '22023'; end if;
  select * into ev from public.nex_payment_events where id = p_event;
  if not found then raise exception 'That history entry no longer exists.' using errcode = 'P0002'; end if;
  if ev.kind not in ('void', 'move') or ev.reverses is not null then raise exception 'That change cannot be undone here.' using errcode = 'P0001'; end if;
  if ev.kind = 'void' and not coalesce(public.is_current_user_hub_admin(), false) then raise exception 'Only hub admins can restore a payment.' using errcode = '42501'; end if;
  if ev.kind = 'move' and not (coalesce(public.nex_team_ok(array['Processing', 'Accounts']), false) or coalesce(public.nex_admin_ok(), false)) then
    raise exception 'Only the Processing and Accounts teams can move a payment.' using errcode = '42501';
  end if;
  select * into pay from public.nex_payments where id = ev.payment_id for update;
  if not found then raise exception 'This payment no longer exists.' using errcode = 'P0002'; end if;
  if (select id from public.nex_payment_events where payment_id = ev.payment_id order by created_at desc, id desc limit 1) is distinct from ev.id then
    raise exception 'A newer change was made to this payment. Undo that one first.' using errcode = 'P0001';
  end if;
  nm := coalesce(nullif(btrim(public.current_staff_name()), ''), 'Staff');
  perform 1 from public.nex_payment_queue where payment_id = pay.id for update;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]'::jsonb) into q from public.nex_payment_queue x where x.payment_id = pay.id;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]'::jsonb) into rf from public.nex_refunds x where x.payment_id = pay.id;
  if ev.kind = 'void' then
    if pay.voided_at is null then raise exception 'This payment is not voided any more.' using errcode = 'P0001'; end if;
    if pay.student_id is not null and exists (select 1 from public.nex_payments x
              where x.student_id = pay.student_id and x.id <> pay.id and x.voided_at is null and x.verify_status is distinct from 'rejected'
                and x.paid_on is not distinct from pay.paid_on and x.amount is not distinct from pay.amount
                and (nullif(btrim(pay.reference), '') is null or nullif(btrim(x.reference), '') is null or lower(btrim(x.reference)) = lower(btrim(pay.reference)))) and not coalesce(p_force_duplicate, false) then
      raise exception 'This looks like a duplicate of another payment for this student (same date and amount). Check it before you restore it.' using errcode = 'P0001';
    end if;
    perform set_config('nex.pay_move', txid_current()::text, true);
    auto := coalesce(pay.auto_verified, false);
    if auto then perform set_config('nex.auto_ack', 'on', true); end if;
    perform set_config('nex.pay_verify', 'on', true);   -- nex_pay_status silently puts verify_status back unless this is on
    update public.nex_payments set verify_status = coalesce(ev.verify_status_before, 'confirmed'), verified_by = ev.verified_by_before, verified_at = ev.verified_at_before, verify_note = ev.verify_note_before,
           voided_at = null, voided_by = null, void_reason = null,
           auto_review_by = case when auto then ev.row_snapshot ->> 'auto_review_by' else auto_review_by end,
           auto_review_at = case when auto then nullif(ev.row_snapshot ->> 'auto_review_at', '')::timestamptz else auto_review_at end   -- back in the Accounts banner if it was waiting there
     where id = pay.id;
    perform set_config('nex.pay_verify', '', true);
    perform set_config('nex.auto_ack', 'off', true);
    nid := gen_random_uuid();
    insert into public.nex_payment_events (id, payment_id, kind, amount, from_student_id, to_student_id, from_enrolment_id, to_enrolment_id, reason, by_name, by_uid, verify_status_before, verified_by_before, verified_at_before, verify_note_before, queue_before, refunds_before, row_snapshot, reverses)
    values (nid, pay.id, 'restore', pay.amount, ev.from_student_id, ev.to_student_id, ev.from_enrolment_id, ev.to_enrolment_id, rsn, nm, auth.uid(), pay.verify_status, pay.verified_by, pay.verified_at, pay.verify_note, q, rf, to_jsonb(pay), ev.id);
  else
    if pay.voided_at is not null or pay.student_id is distinct from ev.to_student_id or pay.enrolment_id is distinct from ev.to_enrolment_id then
      raise exception 'The payment is no longer where that move left it, so it cannot be moved back.' using errcode = 'P0001';
    end if;
    if ev.from_enrolment_id is not null then
      select * into src from public.nex_enrolments where id = ev.from_enrolment_id for update;
      if not found or src.deleted_at is not null then raise exception 'The enrolment it came from is no longer there.' using errcode = 'P0002'; end if;
      if src.student_id is distinct from pay.student_id then raise exception 'That enrolment does not belong to this payment''s student.' using errcode = '42501'; end if;
    end if;
    -- Processing must not have touched the queue row since the move
    for el in select value from jsonb_array_elements(coalesce(ev.queue_after, '[]'::jsonb)) loop
      if not exists (select 1 from public.nex_payment_queue x where x.id::text = el ->> 'id' and x.payment_id = pay.id
                      and x.enrolment_id::text is not distinct from el ->> 'enrolment_id' and x.processing_step::text is not distinct from el ->> 'processing_step') then
        raise exception 'Processing has worked on this payment since it was moved, so it cannot be moved back.' using errcode = 'P0001';
      end if;
    end loop;
    perform set_config('nex.pay_move', txid_current()::text, true);
    update public.nex_payments set enrolment_id = ev.from_enrolment_id where id = pay.id;
    perform set_config('nex.sibling_run', 'on', true);   -- putting a processed row back must not mark the other payments of that enrolment processed
    for el in select value from jsonb_array_elements(coalesce(ev.queue_before, '[]'::jsonb)) loop
      rec := jsonb_populate_record(null::public.nex_payment_queue, el);
      update public.nex_payment_queue set enrolment_id = rec.enrolment_id, processing_step = rec.processing_step, queue_status = rec.queue_status, instalment_no = rec.instalment_no, updated_by = nm
       where id = rec.id and payment_id = pay.id;
    end loop;
    if ev.queue_inserted is not null then delete from public.nex_payment_queue where id::text = ev.queue_inserted and payment_id = pay.id; end if;   -- the draft the move added
    perform set_config('nex.sibling_run', 'off', true);
    update public.nex_refunds set enrolment_id = ev.from_enrolment_id where payment_id = pay.id and enrolment_id = ev.to_enrolment_id;
    get diagnostics n_ref = row_count;
    nid := gen_random_uuid();
    insert into public.nex_payment_events (id, payment_id, kind, amount, from_student_id, to_student_id, from_enrolment_id, to_enrolment_id, reason, by_name, by_uid, verify_status_before, verified_by_before, verified_at_before, verify_note_before, queue_before, refunds_before, row_snapshot, reverses)
    values (nid, pay.id, 'move', pay.amount, ev.to_student_id, ev.from_student_id, ev.to_enrolment_id, ev.from_enrolment_id, rsn, nm, auth.uid(), pay.verify_status, pay.verified_by, pay.verified_at, pay.verify_note, q, rf, to_jsonb(pay), ev.id);
  end if;
  perform set_config('nex.pay_move', '', true);
  return jsonb_build_object('event_id', nid, 'refunds_moved', n_ref);
end $f$;
revoke all on function public.nex_undo_payment_event(uuid, text, boolean) from public, anon;
grant execute on function public.nex_undo_payment_event(uuid, text, boolean) to authenticated;

notify pgrst, 'reload schema';
commit;
-- VERIFY (on a TEST student with two enrolments and a test payment; never on real money). The functions need a signed-in staff user, so in the SQL editor first run, for a hub admin:
--     select set_config('request.jwt.claim.sub', '<the hub admin''s auth user id>', false), set_config('request.jwt.claim.role', 'authenticated', false);
--   and run  set role authenticated;  before calling them (and  reset role;  to read as the owner). Use a second, non-hub staff id the same way for the refusals.
--   Before each step run, and keep the answers to compare after:
--     select p.verify_status, p.verified_by, p.verified_at, p.verify_note, p.voided_at, p.enrolment_id, sp.paid_total
--       from public.nex_payments p left join public.nex_student_paid sp on sp.student_id = p.student_id where p.id = '<test payment>';
--   select tgname from pg_trigger where tgrelid = 'public.nex_payments'::regclass and tgname in ('zz_pay_move_guard','zz_pay_link_ins','zz_pay_created_guard','zz_pay_void_ins','zz_pay_void_guard','zz_pay_delete_guard') order by 1;   -- six rows
--   select proname from pg_proc where proname in ('nex_void_payment','nex_move_payment','nex_delete_payment','nex_undo_payment_event','nex_payment_moves_ready') order by 1;   -- five rows
--   select has_function_privilege('anon', 'public.nex_void_payment(uuid,text)', 'execute');   -- false  (same for the other four)
--   1. Move: the payment shows on the other enrolment, a 'move' row is in nex_payment_events, a processed queue row is a draft again, paid_total has not changed.
--      A payment with no enrolment and no queue row: a new draft appears on the target.
--   2. Move back from the history, before anyone has touched the queue row: everything is as it was (queue step, instalment, refunds; the added draft is gone).
--      After Processing has changed the row: Move back refuses with "Processing has worked on this payment since it was moved".
--   3. Void: verify_status reads 'rejected' (it must NOT still say confirmed), voided_at is set, paid_total drops by the amount; verified_by, verified_at and verify_note are unchanged.
--      Restore: verify_status, verified_by, verified_at and verify_note read exactly as before the void, voided_at is null, paid_total is back.
--   4. Delete: the payment is gone, paid_total has dropped by the amount, the history row holds the whole payment row, refund rows stay with their payment_id cleared.
--   5. As a non-hub-admin: Void and Delete are refused. As anyone: a direct  delete from nex_payments  or  update nex_payments set student_id = ...  through the API is refused.
--   6. Undo within the 6 seconds of a payment you just linked or added still works; Undo by someone else, or after 2 minutes, is refused.
-- ROLLBACK (one transaction; nothing it did is undone: voided payments stay voided, moved payments stay moved, deleted payments stay deleted. Use Restore / Move back in the app first if you need those undone):
--   drop trigger if exists zz_pay_move_guard on public.nex_payments;  drop trigger if exists zz_pay_link_ins on public.nex_payments;  drop trigger if exists zz_pay_created_guard on public.nex_payments;
--   drop trigger if exists zz_pay_void_ins on public.nex_payments;  drop trigger if exists zz_pay_void_guard on public.nex_payments;  drop trigger if exists zz_pay_delete_guard on public.nex_payments;
--   drop function if exists public.nex_undo_payment_event(uuid, text, boolean);  drop function if exists public.nex_delete_payment(uuid, text);
--   drop function if exists public.nex_move_payment(uuid, uuid, text, boolean);  drop function if exists public.nex_void_payment(uuid, text);
--   drop function if exists public.nex_pay_delete_guard();  drop function if exists public.nex_pay_void_guard();  drop function if exists public.nex_pay_created_guard();
--   drop function if exists public.nex_pay_link_ins();  drop function if exists public.nex_pay_move_guard();
--   drop function if exists public.nex_payment_moves_ready();
--   notify pgrst, 'reload schema';
