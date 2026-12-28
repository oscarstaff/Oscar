-- APPLIED to the live project on 29 Dec 2026 (its checks ran on a made-up payment that was undone). Safe to run again.
-- WHAT IT DOES (Sanny, 29 Dec 2026): nex_split_payment() shares one payment that is already in Yatra between people, for when Accounts record $1,000 on one student and it was for two. The payment keeps the first
--   person's share and a new payment is made for each other person: same date, method, reference, payer, and the same verified and cash marks, because it is the same money. The shares must add up to the payment, so no money is made or lost.
--   Processing, Accounts and admins. Not for a payment that is voided, not verified yet, not linked, already shared, refunded, or waiting for a transfer check. Everything happens or nothing does. Written to the history of both students (kind 'split').
--   If Processing had processed it, its row goes back to Drafts, the same as a move.
-- The note 'Part of one $1,000 payment: Name $500, Name $500.' is how the page knows shared payments (shParse in pipeline/pl-payments.js, splitSave): keep the wording in step.
-- ROLLBACK: drop function public.nex_split_payment(uuid, jsonb); (leave the 'split' kind in the check: history rows may use it)
do $$ declare c text; begin
  select conname into c from pg_constraint where conrelid = 'public.nex_payment_events'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%transfer_request%';
  if c is null then raise exception 'the kind check on nex_payment_events was not found'; end if;
  if pg_get_constraintdef((select oid from pg_constraint where conname = c and conrelid = 'public.nex_payment_events'::regclass)) not like '%''split''%' then
    execute format('alter table public.nex_payment_events drop constraint %I', c);
    execute format('alter table public.nex_payment_events add constraint %I check (kind = any (array[''transfer'', ''move'', ''void'', ''restore'', ''delete'', ''transfer_request'', ''transfer_decline'', ''transfer_cancel'', ''split'']))', c);
  end if;
end $$;

create or replace function public.nex_split_payment(p_payment uuid, p_parts jsonb)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare pay public.nex_payments; nm text; say text; n integer; tot numeric; el jsonb; i integer := 0; sid uuid; eid uuid; amt numeric; nid uuid; n_reset integer := 0; later boolean; ids uuid[] := '{}';
begin
  if not coalesce(public.yatra_lock_ok(), false) then raise exception 'Yatra is closed.' using errcode = '42501'; end if;
  if auth.uid() is null or not coalesce(public.nex_open(), false) or coalesce(public.nex_view_only(), false) then raise exception 'This account cannot change payments.' using errcode = '42501'; end if;
  if not (coalesce(public.nex_team_ok(array['Processing', 'Accounts']), false) or coalesce(public.nex_admin_ok(), false)) then
    raise exception 'Only the Processing and Accounts teams can split a payment.' using errcode = '42501'; end if;
  if jsonb_typeof(p_parts) is distinct from 'array' or jsonb_array_length(p_parts) not between 2 and 6 then raise exception 'Choose between 2 and 6 people.' using errcode = '22023'; end if;
  select * into pay from public.nex_payments where id = p_payment for update;
  if not found then raise exception 'That payment no longer exists.' using errcode = 'P0002'; end if;
  if pay.voided_at is not null then raise exception 'This payment is voided. Restore it first.' using errcode = 'P0001'; end if;
  if pay.verify_status is distinct from 'confirmed' then raise exception 'Accounts have to verify this payment before it can be split.' using errcode = 'P0001'; end if;
  if pay.student_id is null then raise exception 'This payment is not linked to a student yet. Use Link to student first.' using errcode = 'P0001'; end if;
  if coalesce(pay.note, '') like 'Part of one %' then raise exception 'This payment is already part of a shared one.' using errcode = 'P0001'; end if;
  if exists (select 1 from public.nex_refunds r where r.payment_id = pay.id) then raise exception 'This payment has a refund, so it cannot be split. Ask an admin.' using errcode = 'P0001'; end if;
  if exists (select 1 from public.nex_payment_transfer_requests r where r.payment_id = pay.id and r.status = 'pending') then raise exception 'A transfer to another student is waiting for an admin to check. Cancel it first.' using errcode = 'P0001'; end if;
  select count(distinct x ->> 'student_id'), sum((x ->> 'amount')::numeric) into n, tot from jsonb_array_elements(p_parts) x;
  if n <> jsonb_array_length(p_parts) then raise exception 'The same person is on this payment twice.' using errcode = '22023'; end if;
  if tot is distinct from pay.amount then raise exception 'The shares have to add up to the payment.' using errcode = '22023'; end if;
  if (p_parts -> 0 ->> 'student_id')::uuid is distinct from pay.student_id then raise exception 'The first person has to be the student the payment is on.' using errcode = '22023'; end if;
  for el in select value from jsonb_array_elements(p_parts) loop
    sid := (el ->> 'student_id')::uuid; eid := nullif(el ->> 'enrolment_id', '')::uuid; amt := (el ->> 'amount')::numeric;
    if amt is null or amt <= 0 or amt <> round(amt, 2) then raise exception 'Every share has to be more than $0.' using errcode = '22023'; end if;
    if not exists (select 1 from public.nex_students s where s.id = sid and s.deleted_at is null) then raise exception 'One of these people is no longer in Yatra.' using errcode = 'P0002'; end if;
    if sid <> pay.student_id and eid is not null and not exists (select 1 from public.nex_enrolments e where e.id = eid and e.student_id = sid and e.deleted_at is null) then raise exception 'That course is not this person''s.' using errcode = '22023'; end if;
  end loop;
  select 'Part of one ' || public.nex_money_text(pay.amount) || ' payment: ' || string_agg(coalesce(nullif(concat_ws(' ', nullif(s.first_name, ''), nullif(s.last_name, '')), ''), '(no name)') || ' ' || public.nex_money_text((x.value ->> 'amount')::numeric), ', ' order by x.ordinality) || '.'
    into say from jsonb_array_elements(p_parts) with ordinality x join public.nex_students s on s.id = (x.value ->> 'student_id')::uuid;
  say := say || coalesce(' ' || nullif(btrim(pay.note), ''), '');
  nm := coalesce(nullif(btrim(public.current_staff_name()), ''), 'Staff');
  perform set_config('nex.pay_move', txid_current()::text, true); perform set_config('nex.pay_verify', 'on', true); perform set_config('nex.auto_ack', 'on', true);
  update public.nex_payments set amount = (p_parts -> 0 ->> 'amount')::numeric, note = say where id = pay.id;
  update public.nex_payment_queue set processing_step = 'draft_not_made', instalment_no = null, updated_by = nm where payment_id = pay.id and processing_step = 'processed';
  get diagnostics n_reset = row_count;
  for el in select value from jsonb_array_elements(p_parts) loop
    i := i + 1; continue when i = 1;
    sid := (el ->> 'student_id')::uuid; eid := nullif(el ->> 'enrolment_id', '')::uuid; amt := (el ->> 'amount')::numeric;
    insert into public.nex_payments (student_id, enrolment_id, payer_name, amount, paid_on, method, reference, note, created_by)
      values (sid, eid, pay.payer_name, amt, pay.paid_on, pay.method, pay.reference, say, nm) returning id into nid;
    -- the same money, already checked: the marks of the payment it came from, whatever the person splitting it would normally get
    update public.nex_payments set verify_status = pay.verify_status, verified_by = pay.verified_by, verified_at = pay.verified_at, verify_note = pay.verify_note,
           handover_status = pay.handover_status, handover_by = pay.handover_by, handover_at = pay.handover_at, handover_note = pay.handover_note,
           auto_verified = pay.auto_verified, auto_verified_by = pay.auto_verified_by, auto_verified_at = pay.auto_verified_at, auto_review_by = pay.auto_review_by, auto_review_at = pay.auto_review_at
     where id = nid;
    if eid is not null then
      later := exists (select 1 from public.nex_payments x where x.enrolment_id = eid and x.id <> nid and x.verify_status <> 'rejected');
      insert into public.nex_payment_queue (enrolment_id, payment_id, processing_step, updated_by, queue_status) values (eid, nid, 'draft_not_made', nm, case when later then 'instalment' end);
    end if;
    insert into public.nex_payment_events (payment_id, kind, amount, from_student_id, to_student_id, from_enrolment_id, to_enrolment_id, reason, by_name, by_uid, verify_status_before, verified_by_before, verified_at_before, verify_note_before, row_snapshot)
      values (pay.id, 'split', amt, pay.student_id, sid, pay.enrolment_id, eid, left(say, 500), nm, auth.uid(), pay.verify_status, pay.verified_by, pay.verified_at, pay.verify_note, to_jsonb(pay));
    ids := ids || nid;
  end loop;
  perform set_config('nex.pay_move', '', true); perform set_config('nex.pay_verify', '', true); perform set_config('nex.auto_ack', 'off', true);
  if (select sum(amount) from public.nex_payments where id = pay.id or id = any (ids)) is distinct from pay.amount then raise exception 'The shares do not add up. Nothing was changed.'; end if;
  return jsonb_build_object('new', to_jsonb(ids), 'queue_reset', n_reset);
end $function$;
-- $1,000 or $1,000.50: the same as money() on the page
create or replace function public.nex_money_text(p numeric) returns text language sql immutable set search_path to 'pg_catalog' as $$ select '$' || to_char(p, case when p = trunc(p) then 'FM999,999,990' else 'FM999,999,990.00' end) $$;
revoke all on function public.nex_money_text(numeric) from public, anon;
revoke all on function public.nex_split_payment(uuid, jsonb) from public, anon;
grant execute on function public.nex_split_payment(uuid, jsonb) to authenticated;
