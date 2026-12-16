-- NOT APPLIED. Do NOT run on the live project (jcfgldqrdbfkgbixszds) until Sanny has said go. Needs payment-moves-1-schema.sql, payment-moves-2-logic.sql and payment-transfer-1-schema.sql first (it refuses without them).
-- Payment transfers to ANOTHER STUDENT, STEP 2 of 2: the rules. Run between 19:30 and 8:00 Sydney (the file refuses outside it). Safe to run twice. One transaction.
--
-- THE RULE (Sanny): moving a payment to a different student's enrolment is a request, not an immediate move.
--  1. nex_request_payment_transfer(p_payment, p_to_enrolment, p_reason, p_force_duplicate, p_ack_closed)
--       Processing, Accounts and admins (the same people as nex_move_payment). The payment does NOT move. A request row and a 'transfer_request' history row are written.
--       The target student is read from the target enrolment, never from the browser. Refused: a voided, Not received or unlinked payment; a missing or removed target enrolment or student;
--       the SAME student (that is Move payment); a payment that already has a request waiting; and a database with no OTHER hub admin to check it.
--       A possible duplicate on the TARGET student (same date and amount, and reference when both have one; voided and rejected ignored) is refused, unless a hub admin passes p_force_duplicate.
--       A closed target enrolment (the same list as nex_move_payment) needs p_ack_closed.
--  2. nex_approve_payment_transfer(p_request, p_note, p_force_duplicate, p_ack_closed)     HUB ADMINS ONLY, and never the person who asked (user ids are compared, never names).
--       Locks in one order (payment, request, queue rows, target enrolment), then checks everything again against the live rows: the payment is where it was, not voided, not Not received,
--       same amount and date; the target enrolment is there and still belongs to the target student; the duplicate rule and the closed tick again (the approver ticks again).
--       Then it does what nex_move_payment does, across students: the student and the enrolment change together, the link stamp is cleared, every queue row of the payment follows (even one that sits on another enrolment of the old student; a processed row goes back to a new
--       draft; a confirmed payment with no queue row gets a draft), every refund linked to the payment moves to the target enrolment, the verification state is left alone. Writes a 'transfer' history row.
--       A second approver, or an approver and a decliner, at the same moment: the first wins, the other hears "Already decided by ...".
--  3. nex_decline_payment_transfer(p_request, p_reason)     hub admins, not the person who asked. A reason is needed. Touches only the request, so it works even when the payment is gone.
--  4. nex_cancel_payment_transfer(p_request, p_reason)      only the login that asked, only while it waits.
--  5. nex_payment_transfers_ready()                         true when both steps are in. The app asks it.
--  6. Freeze: zz_pay_pending_guard on nex_payments. While a request waits, the payment cannot be changed or deleted (a hand edit, Verify, Void, Delete, Move, Move back): one friendly message.
--     Only the approval can change it. The updated_at stamp and the auto_review_* acknowledgement still work, so Accounts' list does not stick.
--     Same trusted callers as payment-moves-2 (no login and not an API request, or the service role). It is security definer so row level security can never hide a waiting request from it.
--     Two more guards (B2): nex_refunds and nex_payment_queue rows tied to a waiting payment cannot be re-pointed by hand (zz_refund_pending_guard, zz_queue_pending_guard), so the
--     refund and queue row that travel with the payment cannot be swapped for others while it waits. A request is also capped at 5 waiting per person, and needs another hub admin who can sign in.
--  7. nex_undo_payment_event is made again (same as payment-moves-2) with two changes: the "newest change" lookup skips the request, decline and cancel rows (otherwise a declined request
--     would block Move back and Restore for good), and Restore / Move back are refused while a request waits.
--  No undo of an approved transfer. To put it back, a hub admin raises a new request the other way.
--  Every function needs a signed-in staff user (auth.uid() is not null): the SQL editor and the service role cannot call them. To test one by hand, see the VERIFY block.
--
-- NOT CHANGED: nex_move_payment, nex_void_payment, nex_delete_payment, nex_pay_status, nex_pay_guard, nex_paid_after_payment (which recalculates the paid total of BOTH the old and the new student on an UPDATE).
-- NOT KNOWN (not readable from the repo): the signature of nex_recalc_paid. It is called for both students only when public.nex_recalc_paid(uuid) exists.

begin;
-- >>> sydney guard
do $$ begin
  if (now() at time zone 'Australia/Sydney')::time between time '08:00' and time '19:30' then
    raise exception 'Not now: run this between 19:30 and 8:00 Sydney time.';
  end if;
  if to_regprocedure('public.nex_payment_moves_ready()') is null or to_regprocedure('public.nex_move_payment(uuid,uuid,text,boolean)') is null
     or to_regprocedure('public.nex_undo_payment_event(uuid,text,boolean)') is null or to_regclass('public.nex_payment_events') is null then
    raise exception 'Run payment-moves-1-schema.sql and payment-moves-2-logic.sql first.';
  end if;
  if to_regclass('public.nex_payment_transfer_requests') is null
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'nex_payment_events' and column_name = 'request_id') then
    raise exception 'Run payment-transfer-1-schema.sql first.';
  end if;
  if to_regprocedure('public.yatra_lock_ok()') is null or to_regprocedure('public.nex_admin_ok()') is null or to_regprocedure('public.nex_team_ok(text[])') is null
     or to_regprocedure('public.current_staff_name()') is null or to_regprocedure('public.nex_view_only()') is null or to_regprocedure('public.is_current_user_hub_admin()') is null then
    raise exception 'A helper function is missing (yatra_lock_ok, nex_admin_ok, nex_team_ok, current_staff_name, nex_view_only or is_current_user_hub_admin).';
  end if;
  if (select prorettype from pg_proc where oid = to_regprocedure('public.nex_view_only()')) <> 'boolean'::regtype then
    raise exception 'nex_view_only() does not return a boolean. Read its body first.';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'staff_settings' and column_name = 'is_hub_admin')
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'staff_settings' and column_name = 'name') then
    raise exception 'staff_settings.name or staff_settings.is_hub_admin is missing. Stop and read the live columns first.';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'staff_credentials' and column_name = 'auth_uid')
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'staff_credentials' and column_name = 'staff_name')
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'nex_refunds' and column_name = 'payment_id')
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'nex_payment_queue' and column_name = 'payment_id') then
    raise exception 'staff_credentials.auth_uid or staff_name, nex_refunds.payment_id or nex_payment_queue.payment_id is missing. Stop and read the live columns first.';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'nex_students' and column_name = 'deleted_at')
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'nex_enrolments' and column_name = 'deleted_at') then
    raise exception 'nex_students.deleted_at or nex_enrolments.deleted_at is missing. Stop and read the live columns first.';
  end if;
end $$;
-- <<< sydney guard

-- ---------- A. ready check (the app asks this; it says yes only when both steps and the freeze are in) ----------
create or replace function public.nex_payment_transfers_ready() returns boolean
language sql stable set search_path to 'public', 'pg_temp' as $f$
  select to_regclass('public.nex_payment_transfer_requests') is not null
     and public.nex_payment_moves_ready()
     and exists (select 1 from pg_attribute where attrelid = 'public.nex_payment_events'::regclass and attname = 'request_id' and not attisdropped)
     and exists (select 1 from pg_trigger where tgrelid = 'public.nex_payments'::regclass and tgname = 'zz_pay_pending_guard' and not tgisinternal)
     and exists (select 1 from pg_trigger where tgrelid = 'public.nex_refunds'::regclass and tgname = 'zz_refund_pending_guard' and not tgisinternal)
     and exists (select 1 from pg_trigger where tgrelid = 'public.nex_payment_queue'::regclass and tgname = 'zz_queue_pending_guard' and not tgisinternal)
$f$;
revoke all on function public.nex_payment_transfers_ready() from public, anon;
grant execute on function public.nex_payment_transfers_ready() to authenticated;

-- ---------- B. the freeze ----------
create or replace function public.nex_pay_pending_guard() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
begin
  if auth.uid() is null and (session_user <> 'authenticator' or auth.role() = 'service_role') then return case when tg_op = 'DELETE' then old else new end; end if;   -- trusted: the SQL editor, a migration or the service role
  if coalesce(current_setting('nex.pay_transfer', true), '') = txid_current()::text then return case when tg_op = 'DELETE' then old else new end; end if;   -- the approval: "this change is mine"
  if exists (select 1 from public.nex_payment_transfer_requests r where r.payment_id = old.id and r.status = 'pending') then
    if tg_op = 'UPDATE' and (to_jsonb(old) - array['updated_at', 'auto_review_by', 'auto_review_at']) = (to_jsonb(new) - array['updated_at', 'auto_review_by', 'auto_review_at']) then return new; end if;   -- only the time stamp or the Accounts acknowledgement
    raise exception 'A transfer to another student is waiting for an admin to check. Ask the person who raised it to cancel it, or wait for an admin to decide.' using errcode = '42501';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $f$;
revoke all on function public.nex_pay_pending_guard() from public, anon, authenticated;
drop trigger if exists zz_pay_pending_guard on public.nex_payments;
create trigger zz_pay_pending_guard before update or delete on public.nex_payments for each row execute function public.nex_pay_pending_guard();

-- B2. while a request waits, the refunds linked to the payment and its queue row cannot be pointed somewhere else by hand (the approval moves them itself).
--     Same trusted callers and the same "this change is mine" markers as the guards above; security definer so row level security cannot hide a waiting request.
--     A refund may not be linked to a waiting payment, unlinked from it, or moved to another enrolment. A queue row of a waiting payment may not change enrolment or payment.
--     Its processing_step, queue_status and instalment_no stay free: Processing can keep working a row while a request waits.
create or replace function public.nex_refund_pending_guard() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
begin
  if auth.uid() is null and (session_user <> 'authenticator' or auth.role() = 'service_role') then return new; end if;
  if coalesce(current_setting('nex.pay_transfer', true), '') = txid_current()::text or coalesce(current_setting('nex.pay_move', true), '') = txid_current()::text then return new; end if;
  if tg_op = 'INSERT' or new.payment_id is distinct from old.payment_id or new.enrolment_id is distinct from old.enrolment_id then
    if exists (select 1 from public.nex_payment_transfer_requests r where r.status = 'pending' and r.payment_id in (new.payment_id, case when tg_op = 'UPDATE' then old.payment_id end)) then
      raise exception 'A transfer to another student is waiting for an admin to check this payment, so its refund cannot be linked or moved now. Cancel the transfer first.' using errcode = '42501';
    end if;
  end if;
  return new;
end $f$;
revoke all on function public.nex_refund_pending_guard() from public, anon, authenticated;
drop trigger if exists zz_refund_pending_guard on public.nex_refunds;
create trigger zz_refund_pending_guard before insert or update on public.nex_refunds for each row execute function public.nex_refund_pending_guard();

create or replace function public.nex_queue_pending_guard() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
begin
  if auth.uid() is null and (session_user <> 'authenticator' or auth.role() = 'service_role') then return new; end if;
  if coalesce(current_setting('nex.pay_transfer', true), '') = txid_current()::text or coalesce(current_setting('nex.pay_move', true), '') = txid_current()::text then return new; end if;
  if tg_op = 'INSERT' or new.payment_id is distinct from old.payment_id or new.enrolment_id is distinct from old.enrolment_id then
    if exists (select 1 from public.nex_payment_transfer_requests r where r.status = 'pending' and r.payment_id in (new.payment_id, case when tg_op = 'UPDATE' then old.payment_id end)) then
      raise exception 'A transfer to another student is waiting for an admin to check this payment, so its Processing row cannot be moved now. Cancel the transfer first.' using errcode = '42501';
    end if;
  end if;
  return new;
end $f$;
revoke all on function public.nex_queue_pending_guard() from public, anon, authenticated;
drop trigger if exists zz_queue_pending_guard on public.nex_payment_queue;
create trigger zz_queue_pending_guard before insert or update on public.nex_payment_queue for each row execute function public.nex_queue_pending_guard();

-- ---------- C. REQUEST ----------
create or replace function public.nex_request_payment_transfer(p_payment uuid, p_to_enrolment uuid, p_reason text, p_force_duplicate boolean default false, p_ack_closed boolean default false) returns jsonb
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
declare pay public.nex_payments; tgt public.nex_enrolments; nm text; rsn text := btrim(coalesce(p_reason, '')); closed boolean; dup boolean; pv jsonb; fb numeric; tb numeric; cnt numeric;
        rid uuid := gen_random_uuid(); evid uuid := gen_random_uuid();
        closing constant text[] := array['certificate_issued', 'not_interested', 'blended', 'issue'];   -- the same list as ENR_CLOSED in pipeline/pl-core.js
begin
  if not public.yatra_lock_ok() then raise exception 'Yatra is closed.' using errcode = '42501'; end if;
  if auth.uid() is null or coalesce(public.nex_view_only(), false) then raise exception 'This account cannot change payments.' using errcode = '42501'; end if;
  if not (coalesce(public.nex_team_ok(array['Processing', 'Accounts']), false) or coalesce(public.nex_admin_ok(), false)) then
    raise exception 'Only the Processing and Accounts teams can ask to move a payment to another student.' using errcode = '42501';
  end if;
  if char_length(rsn) not between 5 and 500 then raise exception 'Say why, in 5 to 500 characters.' using errcode = '22023'; end if;
  nm := coalesce(nullif(btrim(public.current_staff_name()), ''), 'Staff');
  select * into pay from public.nex_payments where id = p_payment for update;
  if not found then raise exception 'That payment no longer exists.' using errcode = 'P0002'; end if;
  if pay.voided_at is not null then raise exception 'This payment is voided. Restore it first.' using errcode = 'P0001'; end if;
  if pay.verify_status = 'rejected' then raise exception 'This payment is marked Not received, so it does not count. It cannot be moved.' using errcode = 'P0001'; end if;
  if pay.student_id is null then raise exception 'This payment is not linked to a student yet. Use Link to student.' using errcode = 'P0001'; end if;
  select * into tgt from public.nex_enrolments where id = p_to_enrolment for update;
  if not found or tgt.deleted_at is not null then raise exception 'That enrolment is no longer there.' using errcode = 'P0002'; end if;
  if not exists (select 1 from public.nex_students s where s.id = tgt.student_id and s.deleted_at is null) then raise exception 'That student is no longer there.' using errcode = 'P0002'; end if;
  if tgt.student_id = pay.student_id then raise exception 'That is the same student. Use Move payment to move it to another enrolment of this student.' using errcode = 'P0001'; end if;
  if exists (select 1 from public.nex_payment_transfer_requests r where r.payment_id = pay.id and r.status = 'pending') then
    raise exception 'A transfer to another student is already waiting for an admin to check for this payment.' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtext(auth.uid()::text));   -- one request at a time per person, so two at once cannot both slip under the cap
  if (select count(*) from public.nex_payment_transfer_requests r where r.requested_uid = auth.uid() and r.status = 'pending') >= 5 then
    raise exception 'You already have 5 transfers waiting for a check. Wait for them to be decided, or cancel one.' using errcode = 'P0001';
  end if;
  -- another hub admin who can actually sign in (a login linked to their staff name), not just a name in the settings
  if not exists (select 1 from public.staff_settings s join public.staff_credentials c on c.staff_name = s.name
                  where coalesce(s.is_hub_admin, false) and c.auth_uid is not null and c.auth_uid <> auth.uid()) then
    raise exception 'There is no other hub admin to check this, so it cannot be sent. Ask an admin for help.' using errcode = 'P0001';
  end if;
  closed := nullif(to_jsonb(tgt) ->> 'closed_at', '') is not null or tgt.stage = any (closing);
  if closed and not coalesce(p_ack_closed, false) then raise exception 'That enrolment is closed. Tick the box to say you know, then send it again.' using errcode = 'P0001'; end if;
  dup := exists (select 1 from public.nex_payments x
                  where x.student_id = tgt.student_id and x.id <> pay.id and x.voided_at is null and x.verify_status is distinct from 'rejected'
                    and x.paid_on is not distinct from pay.paid_on and x.amount is not distinct from pay.amount
                    and (nullif(btrim(pay.reference), '') is null or nullif(btrim(x.reference), '') is null or lower(btrim(x.reference)) = lower(btrim(pay.reference))));
  if dup then
    if not coalesce(p_force_duplicate, false) then
      raise exception 'This looks like a duplicate of another payment for that student (same date and amount). Check it before you ask to move it.' using errcode = 'P0001';
    end if;
    if not coalesce(public.is_current_user_hub_admin(), false) then raise exception 'Only a hub admin can move a possible duplicate.' using errcode = '42501'; end if;
  end if;
  -- the before and after totals, for the record only (confirmed, not voided: the same as the paid figure the app shows)
  select coalesce(sum(x.amount) filter (where x.verify_status = 'confirmed' and x.voided_at is null), 0) into fb from public.nex_payments x where x.student_id = pay.student_id;
  select coalesce(sum(x.amount) filter (where x.verify_status = 'confirmed' and x.voided_at is null), 0) into tb from public.nex_payments x where x.student_id = tgt.student_id;
  cnt := case when pay.verify_status = 'confirmed' then coalesce(pay.amount, 0) else 0 end;
  pv := jsonb_build_object('from', jsonb_build_object('before', fb, 'after', fb - cnt), 'to', jsonb_build_object('before', tb, 'after', tb + cnt));
  insert into public.nex_payment_transfer_requests (id, payment_id, status, amount, from_student_id, to_student_id, from_enrolment_id, to_enrolment_id, reason, dup_override, closed_ack, preview, requested_by, requested_uid, request_event_id)
  values (rid, pay.id, 'pending', pay.amount, pay.student_id, tgt.student_id, pay.enrolment_id, tgt.id, rsn, dup, closed, pv, nm, auth.uid(), evid);
  insert into public.nex_payment_events (id, payment_id, kind, amount, from_student_id, to_student_id, from_enrolment_id, to_enrolment_id, reason, by_name, by_uid, verify_status_before, verified_by_before, verified_at_before, verify_note_before, row_snapshot, request_id)
  values (evid, pay.id, 'transfer_request', pay.amount, pay.student_id, tgt.student_id, pay.enrolment_id, tgt.id, rsn, nm, auth.uid(), pay.verify_status, pay.verified_by, pay.verified_at, pay.verify_note, to_jsonb(pay), rid);
  return jsonb_build_object('request_id', rid, 'event_id', evid, 'closed_target', closed, 'duplicate', dup);
end $f$;
revoke all on function public.nex_request_payment_transfer(uuid, uuid, text, boolean, boolean) from public, anon;
grant execute on function public.nex_request_payment_transfer(uuid, uuid, text, boolean, boolean) to authenticated;

-- ---------- D. APPROVE (hub admins, never the person who asked) ----------
create or replace function public.nex_approve_payment_transfer(p_request uuid, p_note text default null, p_force_duplicate boolean default false, p_ack_closed boolean default false) returns jsonb
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
declare req public.nex_payment_transfer_requests; pay public.nex_payments; tgt public.nex_enrolments; snap jsonb; nm text; note text := nullif(btrim(coalesce(p_note, '')), ''); pid uuid; pay_found boolean;
        q jsonb; rf jsonb; qa jsonb; ev uuid; qr record; n_reset integer := 0; n_ref integer := 0; closed boolean; moved text[] := '{}'; ins_id text := null; later boolean;
        closing constant text[] := array['certificate_issued', 'not_interested', 'blended', 'issue'];   -- the same list as ENR_CLOSED in pipeline/pl-core.js
begin
  if not public.yatra_lock_ok() then raise exception 'Yatra is closed.' using errcode = '42501'; end if;
  if auth.uid() is null or coalesce(public.nex_view_only(), false) then raise exception 'This account cannot change payments.' using errcode = '42501'; end if;
  if not coalesce(public.is_current_user_hub_admin(), false) then raise exception 'Only hub admins can approve a transfer.' using errcode = '42501'; end if;
  if note is not null and char_length(note) not between 5 and 500 then raise exception 'A note, if you add one, needs 5 to 500 characters.' using errcode = '22023'; end if;
  select r.payment_id into pid from public.nex_payment_transfer_requests r where r.id = p_request;
  if not found then raise exception 'That request no longer exists.' using errcode = 'P0002'; end if;
  -- lock order: payment, request, queue rows, enrolments (the same order everywhere)
  select * into pay from public.nex_payments where id = pid for update;
  pay_found := found;
  select * into req from public.nex_payment_transfer_requests where id = p_request for update;
  if req.status <> 'pending' then raise exception 'Already decided by %. It was %.', coalesce(req.decided_by, 'someone'), req.status using errcode = 'P0001'; end if;
  if req.requested_uid = auth.uid() then raise exception 'You asked for this transfer, so a different hub admin has to check it.' using errcode = '42501'; end if;
  if not pay_found then raise exception 'That payment no longer exists. Decline the request.' using errcode = 'P0002'; end if;
  -- everything again, against the live rows
  if pay.voided_at is not null then raise exception 'This payment has been voided since it was asked. Decline the request.' using errcode = 'P0001'; end if;
  if pay.verify_status = 'rejected' then raise exception 'This payment is now marked Not received. Decline the request.' using errcode = 'P0001'; end if;
  if pay.student_id is distinct from req.from_student_id or pay.enrolment_id is distinct from req.from_enrolment_id then
    raise exception 'The payment is no longer where it was when this was asked. Decline the request.' using errcode = 'P0001';
  end if;
  select e.row_snapshot into snap from public.nex_payment_events e where e.id = req.request_event_id;
  if snap is null or pay.amount is distinct from req.amount or (to_jsonb(pay) ->> 'paid_on') is distinct from (snap ->> 'paid_on') then
    raise exception 'The amount or date of the payment has changed since this was asked. Decline the request.' using errcode = 'P0001';
  end if;
  perform 1 from public.nex_payment_queue where payment_id = pay.id for update;
  select * into tgt from public.nex_enrolments where id = req.to_enrolment_id for update;
  if not found or tgt.deleted_at is not null then raise exception 'The enrolment it was going to is no longer there. Decline the request.' using errcode = 'P0002'; end if;
  if tgt.student_id is distinct from req.to_student_id then raise exception 'That enrolment now belongs to a different student. Decline the request.' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.nex_students s where s.id = tgt.student_id and s.deleted_at is null) then raise exception 'That student is no longer there. Decline the request.' using errcode = 'P0002'; end if;
  closed := nullif(to_jsonb(tgt) ->> 'closed_at', '') is not null or tgt.stage = any (closing);
  if closed and not coalesce(p_ack_closed, false) then raise exception 'That enrolment is closed. Tick the box to say you know, then approve again.' using errcode = 'P0001'; end if;
  if exists (select 1 from public.nex_payments x
              where x.student_id = tgt.student_id and x.id <> pay.id and x.voided_at is null and x.verify_status is distinct from 'rejected'
                and x.paid_on is not distinct from pay.paid_on and x.amount is not distinct from pay.amount
                and (nullif(btrim(pay.reference), '') is null or nullif(btrim(x.reference), '') is null or lower(btrim(x.reference)) = lower(btrim(pay.reference)))) then
    if not coalesce(p_force_duplicate, false) then
      raise exception 'This looks like a duplicate of another payment for that student (same date and amount). Check it, tick the box, then approve again.' using errcode = 'P0001';
    end if;
  end if;
  -- EVERY queue row and refund that points at this payment travels with it, wherever it sits now (unlike nex_move_payment, which moves only rows on the payment's current enrolment):
  -- when the payment goes to another student, nothing may be left pointing at it on the old student
  select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]'::jsonb) into q from public.nex_payment_queue x where x.payment_id = pay.id;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]'::jsonb) into rf from public.nex_refunds x where x.payment_id = pay.id;
  nm := coalesce(nullif(btrim(public.current_staff_name()), ''), 'Admin');
  perform set_config('nex.pay_move', txid_current()::text, true);       -- zz_pay_move_guard: this change is mine
  perform set_config('nex.pay_transfer', txid_current()::text, true);   -- zz_pay_pending_guard: this is the approval
  update public.nex_payments set student_id = tgt.student_id, enrolment_id = tgt.id, linked_at = null, linked_by = null, linked_by_uid = null where id = pay.id;   -- verify_status, verified_* and handover_* are not touched
  for qr in select id, processing_step from public.nex_payment_queue where payment_id = pay.id order by id loop
    -- a processed row goes back to a new draft so Processing checks it again on the new student (the route trigger then works out the instalment); any other row just follows the payment
    update public.nex_payment_queue set enrolment_id = tgt.id, updated_by = nm,
           processing_step = case when qr.processing_step = 'processed' then 'draft_not_made' else processing_step end,
           instalment_no = case when qr.processing_step = 'processed' then null else instalment_no end
     where id = qr.id;
    moved := array_append(moved, qr.id::text);
    if qr.processing_step = 'processed' then n_reset := n_reset + 1; end if;
  end loop;
  -- a confirmed payment with no enrolment (and so no queue row) gets a new draft on the target, as Record payment does
  if pay.enrolment_id is null and pay.verify_status = 'confirmed' and not exists (select 1 from public.nex_payment_queue where payment_id = pay.id) then
    later := exists (select 1 from public.nex_payments x where x.enrolment_id = tgt.id and x.id <> pay.id);
    if later then
      insert into public.nex_payment_queue (enrolment_id, payment_id, processing_step, updated_by, queue_status) values (tgt.id, pay.id, 'draft_not_made', nm, 'instalment') returning id::text into ins_id;
    else
      insert into public.nex_payment_queue (enrolment_id, payment_id, processing_step, updated_by) values (tgt.id, pay.id, 'draft_not_made', nm) returning id::text into ins_id;
    end if;
    moved := array_append(moved, ins_id);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'enrolment_id', x.enrolment_id, 'processing_step', x.processing_step) order by x.id), '[]'::jsonb) into qa
    from public.nex_payment_queue x where x.payment_id = pay.id and x.id::text = any (moved);
  update public.nex_refunds set enrolment_id = tgt.id where payment_id = pay.id;   -- a refund linked to the payment goes with it
  get diagnostics n_ref = row_count;
  perform set_config('nex.pay_transfer', '', true);
  perform set_config('nex.pay_move', '', true);
  if to_regprocedure('public.nex_recalc_paid(uuid)') is not null then   -- belt and braces: nex_paid_after_payment has already done both students on the UPDATE
    perform public.nex_recalc_paid(req.from_student_id);
    perform public.nex_recalc_paid(req.to_student_id);
  end if;
  ev := gen_random_uuid();
  insert into public.nex_payment_events (id, payment_id, kind, amount, from_student_id, to_student_id, from_enrolment_id, to_enrolment_id, reason, by_name, by_uid, verify_status_before, verified_by_before, verified_at_before, verify_note_before, queue_before, queue_after, queue_inserted, refunds_before, row_snapshot, request_id)
  values (ev, pay.id, 'transfer', pay.amount, pay.student_id, tgt.student_id, pay.enrolment_id, tgt.id, req.reason, nm, auth.uid(), pay.verify_status, pay.verified_by, pay.verified_at, pay.verify_note, q, qa, ins_id, rf, to_jsonb(pay), req.id);
  update public.nex_payment_transfer_requests set status = 'approved', decided_by = nm, decided_uid = auth.uid(), decided_at = now(), decision_note = note, event_id = ev where id = req.id;
  return jsonb_build_object('event_id', ev, 'queue_reset', n_reset, 'queue_added', ins_id is not null, 'refunds_moved', n_ref, 'closed_target', closed);
end $f$;
revoke all on function public.nex_approve_payment_transfer(uuid, text, boolean, boolean) from public, anon;
grant execute on function public.nex_approve_payment_transfer(uuid, text, boolean, boolean) to authenticated;

-- ---------- E. DECLINE (hub admins, never the person who asked). Touches only the request ----------
create or replace function public.nex_decline_payment_transfer(p_request uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
declare req public.nex_payment_transfer_requests; nm text; rsn text := btrim(coalesce(p_reason, '')); ev uuid := gen_random_uuid();
begin
  if not public.yatra_lock_ok() then raise exception 'Yatra is closed.' using errcode = '42501'; end if;
  if auth.uid() is null or coalesce(public.nex_view_only(), false) then raise exception 'This account cannot change payments.' using errcode = '42501'; end if;
  if not coalesce(public.is_current_user_hub_admin(), false) then raise exception 'Only hub admins can decline a transfer.' using errcode = '42501'; end if;
  if char_length(rsn) not between 5 and 500 then raise exception 'Say why, in 5 to 500 characters.' using errcode = '22023'; end if;
  select * into req from public.nex_payment_transfer_requests where id = p_request for update;
  if not found then raise exception 'That request no longer exists.' using errcode = 'P0002'; end if;
  if req.status <> 'pending' then raise exception 'Already decided by %. It was %.', coalesce(req.decided_by, 'someone'), req.status using errcode = 'P0001'; end if;
  if req.requested_uid = auth.uid() then raise exception 'You asked for this transfer, so a different hub admin has to check it.' using errcode = '42501'; end if;
  nm := coalesce(nullif(btrim(public.current_staff_name()), ''), 'Admin');
  update public.nex_payment_transfer_requests set status = 'declined', decided_by = nm, decided_uid = auth.uid(), decided_at = now(), decision_note = rsn, event_id = ev where id = req.id;
  insert into public.nex_payment_events (id, payment_id, kind, amount, from_student_id, to_student_id, from_enrolment_id, to_enrolment_id, reason, by_name, by_uid, request_id)
  values (ev, req.payment_id, 'transfer_decline', req.amount, req.from_student_id, req.to_student_id, req.from_enrolment_id, req.to_enrolment_id, rsn, nm, auth.uid(), req.id);
  return jsonb_build_object('event_id', ev);
end $f$;
revoke all on function public.nex_decline_payment_transfer(uuid, text) from public, anon;
grant execute on function public.nex_decline_payment_transfer(uuid, text) to authenticated;

-- ---------- F. CANCEL (only the login that asked, only while it waits) ----------
create or replace function public.nex_cancel_payment_transfer(p_request uuid, p_reason text default null) returns jsonb
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
declare req public.nex_payment_transfer_requests; nm text; rsn text := coalesce(nullif(btrim(coalesce(p_reason, '')), ''), 'Cancelled by the requester'); ev uuid := gen_random_uuid();
begin
  if not public.yatra_lock_ok() then raise exception 'Yatra is closed.' using errcode = '42501'; end if;
  if auth.uid() is null or coalesce(public.nex_view_only(), false) then raise exception 'This account cannot change payments.' using errcode = '42501'; end if;
  if char_length(rsn) not between 5 and 500 then raise exception 'Say why, in 5 to 500 characters.' using errcode = '22023'; end if;
  select * into req from public.nex_payment_transfer_requests where id = p_request for update;
  if not found then raise exception 'That request no longer exists.' using errcode = 'P0002'; end if;
  if req.requested_uid is distinct from auth.uid() then raise exception 'Only the person who asked can cancel this request.' using errcode = '42501'; end if;
  if req.status <> 'pending' then raise exception 'Already decided by %. It was %.', coalesce(req.decided_by, 'someone'), req.status using errcode = 'P0001'; end if;
  nm := coalesce(nullif(btrim(public.current_staff_name()), ''), 'Staff');
  update public.nex_payment_transfer_requests set status = 'cancelled', decided_by = nm, decided_uid = auth.uid(), decided_at = now(), decision_note = rsn, event_id = ev where id = req.id;
  insert into public.nex_payment_events (id, payment_id, kind, amount, from_student_id, to_student_id, from_enrolment_id, to_enrolment_id, reason, by_name, by_uid, request_id)
  values (ev, req.payment_id, 'transfer_cancel', req.amount, req.from_student_id, req.to_student_id, req.from_enrolment_id, req.to_enrolment_id, rsn, nm, auth.uid(), req.id);
  return jsonb_build_object('event_id', ev);
end $f$;
revoke all on function public.nex_cancel_payment_transfer(uuid, text) from public, anon;
grant execute on function public.nex_cancel_payment_transfer(uuid, text) to authenticated;

-- ---------- G. Restore / Move back: the same function as payment-moves-2, with the request rows skipped and a waiting request refused ----------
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
  if exists (select 1 from public.nex_payment_transfer_requests r where r.payment_id = pay.id and r.status = 'pending') then
    raise exception 'A transfer to another student is waiting for an admin to check. Ask the person who raised it to cancel it, or wait for an admin to decide.' using errcode = 'P0001';
  end if;
  if (select id from public.nex_payment_events where payment_id = ev.payment_id and kind not in ('transfer_request', 'transfer_decline', 'transfer_cancel') order by created_at desc, id desc limit 1) is distinct from ev.id then   -- a request that was declined or cancelled does not count as a change to the payment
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
-- VERIFY (on TEST students and a test payment; never on real money). The functions need a signed-in staff user, so in the SQL editor first run, for the person asking:
--     select set_config('request.jwt.claim.sub', '<their auth user id>', false), set_config('request.jwt.claim.role', 'authenticated', false);   and   set role authenticated;   (reset role; to read as the owner)
--   Use two different hub admins for approve and decline, and a Processing user for the request. Before each step run, and keep the answers:
--     select p.student_id, p.enrolment_id, p.verify_status, p.verified_by, p.linked_at, sp.student_id as stu, sp.paid_total from public.nex_payments p
--       left join public.nex_student_paid sp on sp.student_id in ('<student A>', '<student B>') where p.id = '<test payment>';
--   select proname from pg_proc where proname in ('nex_request_payment_transfer','nex_approve_payment_transfer','nex_decline_payment_transfer','nex_cancel_payment_transfer','nex_payment_transfers_ready','nex_pay_pending_guard') order by 1;   -- six rows
--   select has_function_privilege('anon', 'public.nex_approve_payment_transfer(uuid,text,boolean,boolean)', 'execute');   -- false  (same for the other four)
--   select tgname from pg_trigger where tgname in ('zz_pay_pending_guard', 'zz_refund_pending_guard', 'zz_queue_pending_guard') and not tgisinternal order by 1;   -- three rows
--   While a request waits: update nex_refunds set enrolment_id = '<another>' where payment_id = '<test payment>';  and  update nex_payment_queue set enrolment_id = '<another>' where payment_id = '<test payment>';   -- both refused;
--   update nex_payment_queue set processing_step = 'draft_made' where payment_id = '<test payment>';   -- allowed. After a decline or cancel all three are allowed again.
--   A sixth request from the same person is refused ("You already have 5 transfers waiting").
--   1. Request: the payment has NOT moved; one 'transfer_request' row in nex_payment_events; one 'pending' row in nex_payment_transfer_requests. Edit, Verify, Void, Delete, Move and Move back on it are refused with
--      "A transfer to another student is waiting for an admin to check". A second request for the same payment is refused. A request to the SAME student is refused ("Use Move payment").
--   2. Approve as the person who asked: refused. As another hub admin: the payment is on the target student and enrolment, a 'transfer' row is written, paid_total of BOTH students is right
--      (check a case that crosses $200 both ways), a processed queue row is a draft again, a refund linked to the payment is on the target enrolment, verify_status / verified_by / verified_at are as before.
--      A second approve of the same request: "Already decided by ...".
--   3. Decline needs a reason; the payment can then be edited again, and Move back / Restore work again. Cancel works only for the person who asked.
--   4. A possible duplicate on the target student: refused for a non-hub requester; a hub admin must tick; the approver must tick again. A closed target needs the tick at both steps.
-- ROLLBACK (one transaction; nothing it did is undone: an approved transfer stays carried out, and a waiting request stays in the table with no freeze on the payment, so decline or cancel waiting requests first):
--   drop trigger if exists zz_pay_pending_guard on public.nex_payments;  drop function if exists public.nex_pay_pending_guard();
--   drop trigger if exists zz_refund_pending_guard on public.nex_refunds;  drop function if exists public.nex_refund_pending_guard();
--   drop trigger if exists zz_queue_pending_guard on public.nex_payment_queue;  drop function if exists public.nex_queue_pending_guard();
--   drop function if exists public.nex_cancel_payment_transfer(uuid, text);  drop function if exists public.nex_decline_payment_transfer(uuid, text);
--   drop function if exists public.nex_approve_payment_transfer(uuid, text, boolean, boolean);  drop function if exists public.nex_request_payment_transfer(uuid, uuid, text, boolean, boolean);
--   drop function if exists public.nex_payment_transfers_ready();
--   Then run the nex_undo_payment_event block of payment-moves-2-logic.sql again (it puts the old version back), and
--   notify pgrst, 'reload schema';
