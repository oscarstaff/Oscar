-- NOT APPLIED. Do NOT run on the live project (jcfgldqrdbfkgbixszds) until Sanny has said go. Needs payments-routing-1-schema.sql first (it refuses without it).
-- Payments verification routing, STEP 2 of 2: the rules. Run between 19:30 and 8:00 Sydney (the file refuses outside it). Safe to run twice. One transaction.
-- Written from the plan and from the nex_pay_guard body read on 13 Dec 2026. The live bodies of nex_pay_status, nex_verify_payment, nex_team_ok were read on 13 Dec 2026 (nex_team_ok is true for every admin, so the 'also on Accounts' test reads staff_credentials.team directly). Earlier note:
-- read payments-routing-step0-read-only.sql and paste its answers back before this step is approved.
--
-- WHAT IT DOES
--  1. A payment added by a HUB ADMIN (staff_settings.is_hub_admin, public.is_current_user_hub_admin()) is verified at once, whatever the method:
--       verify_status = 'confirmed', verified_by / verified_at / verify_note filled in, auto_verified = true (trigger zz_pay_auto_verify, BEFORE INSERT on nex_payments).
--       Everyone else (Yatra-only admins, Processing, Accounts, Enrolment ...) keeps the normal rules (nex_pay_status). The browser can never set the auto_* columns (the trigger clears them).
--       If that hub admin is also on the Accounts team, the payment is stamped as reviewed at once, so it never reaches the Accounts banner.
--  2. CASH BY A HUB ADMIN: SANNY'S DECISION, A REDUCTION IN CONTROL. A hub admin's cash payment skips the cash handover check by a second admin. The database writes
--       handover_status = 'verified', handover_by = the hub admin, handover_at = now, handover_note = 'Not checked by a second person: added by a hub admin'
--     so it does not sit in "Cash receipts to check", and the note says plainly that nobody else checked the money. The payment still counts as auto_verified, so Accounts see it in the banner
--     and can Acknowledge it or mark it Not found -- except when the hub admin is also on Accounts, when nobody else sees it at all. nex_verify_cash_handover is not changed.
--  3. When a payment becomes confirmed, its queue row is routed (nex_route_queue): count the earlier PROCESSED payments of the SAME ENROLMENT.
--       0 earlier -> stays in Drafts > New (instalment_no 1).   1 or more -> instalment_no = count + 1 and the row goes straight to Ready to Process (updated_by 'Auto: instalment').
--     Only a queue row at draft_not_made is ever moved. Running it again changes nothing. Triggers: zz_pay_route_verify (payment becomes confirmed), zz_queue_route_ins (queue row inserted for an
--     already confirmed payment: cash, card, a hub admin's payment), zz_queue_route_relink (a draft is linked to another enrolment).
--     A payment verified while NO other payment of the enrolment is processed is never labelled 2nd instalment (instalment_no 1 is internal; the app labels only 2 or more) and stays in New next to the first one.
--  3b. PROCESSING IS ABOUT THE APPLICATION (the enrolment), NOT EACH PAYMENT (trigger zz_queue_sibling_processed, AFTER UPDATE OF processing_step on nex_payment_queue): when a queue row BECOMES
--     'processed', every OTHER queue row of the SAME ENROLMENT (same enrolment_id, never the whole student) that is still draft_not_made, draft_made or ready_to_process AND whose payment is confirmed
--     is marked 'processed' too, in the same transaction, updated_by 'Auto: application processed'. Pending and rejected payments are never touched, rows only ever move forward, a second processing is a no-op,
--     and the cascade does not loop (flag nex.sibling_run). It does not run on INSERT. There is no processed_at / processed_by column in the repo or the app: the Process action only sets processing_step,
--     queue_status, note, updated_by (the drawer Save in pl-payments.js) and the touch trigger sets updated_at, so the auto rows get the same (step0 query 5 lists the live columns; if the live table has more, add them here).
--  4. zz_pay_auto_cols_guard: nobody can change the five auto_* columns by hand. The only way is nex_review_auto_verified (below), the SQL editor and the service role.
--  5. nex_review_auto_verified(p_ids, p_action 'ok' | 'reject', p_note): Accounts and admins acknowledge auto-verified payments (up to 200 at a time), or mark one Not found (note required;
--     verify_status becomes 'rejected', so it stops counting as received and leaves Drafts). It carries the opening-hours guard yatra_lock_ok() when that function exists.
--
-- NOT CHANGED: nex_pay_guard, nex_pay_status, nex_verify_payment, nex_verify_cash_handover. No old payment is touched (no backfill).
-- KNOWN LIMIT: the trigger that routes on verify updates the queue row, and nex_pay_guard lets only Processing and Accounts change the queue. If someone verifies who is neither, the
-- payment is still verified, the routing is skipped with a warning, and the row stays in Drafts > New (a person moves it by hand). The same guard applies to nex_review_auto_verified
-- updating nex_payments for an admin who is not Processing or Accounts: if step0 shows nex_team_ok does not count admins, that call will be refused with the guard's own message.

begin;
-- >>> sydney guard
do $$ begin
  if (now() at time zone 'Australia/Sydney')::time between time '08:00' and time '19:30' then
    raise exception 'Not now: run this between 19:30 and 8:00 Sydney time.';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'nex_payments' and column_name = 'auto_review_at')
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'nex_payment_queue' and column_name = 'instalment_no') then
    raise exception 'Run payments-routing-1-schema.sql first.';
  end if;
  if to_regprocedure('public.is_current_user_hub_admin()') is null or to_regprocedure('public.current_staff_name()') is null or to_regprocedure('public.nex_team_ok(text[])') is null then
    raise exception 'A helper function is missing (is_current_user_hub_admin, current_staff_name or nex_team_ok). Read step0 query 1.';
  end if;
end $$;
-- <<< sydney guard

-- ---------- A. how many EARLIER processed payments does this enrolment have? (counts a payment once, only if it is still confirmed) ----------
create or replace function public.nex_route_prior(p_enrol uuid, p_payment uuid) returns integer
language sql stable security definer set search_path to 'public', 'pg_temp' as $f$
  select count(distinct q.payment_id)::integer
    from public.nex_payment_queue q
    join public.nex_payments p on p.id = q.payment_id
   where q.enrolment_id = p_enrol and q.processing_step = 'processed'
     and q.payment_id <> p_payment and p.verify_status = 'confirmed'
$f$;

-- ---------- B. route the queue row(s) of one payment. Only draft_not_made rows; only when the payment is confirmed; running it twice changes nothing ----------
create or replace function public.nex_route_queue(p_payment uuid) returns integer
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
declare r record; prior integer; n integer := 0;
begin
  if p_payment is null then return 0; end if;
  if not exists (select 1 from public.nex_payments where id = p_payment and verify_status = 'confirmed') then return 0; end if;
  for r in select id, enrolment_id from public.nex_payment_queue
            where payment_id = p_payment and processing_step = 'draft_not_made' and enrolment_id is not null order by id for update loop
    prior := public.nex_route_prior(r.enrolment_id, p_payment);
    if prior >= 1 then
      update public.nex_payment_queue set instalment_no = least(prior + 1, 32000), processing_step = 'ready_to_process', updated_by = 'Auto: instalment'
       where id = r.id and processing_step = 'draft_not_made';
      n := n + 1;
    else
      update public.nex_payment_queue set instalment_no = 1 where id = r.id and processing_step = 'draft_not_made' and instalment_no is distinct from 1;
      if found then n := n + 1; end if;
    end if;
  end loop;
  return n;
end $f$;
revoke all on function public.nex_route_prior(uuid, uuid), public.nex_route_queue(uuid) from public, anon, authenticated;

-- ---------- C. queue triggers: a new or re-linked DRAFT row for a payment that is already confirmed is routed on the spot (BEFORE, so it is one write) ----------
create or replace function public.nex_queue_route_new() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
declare prior integer;
begin
  if new.processing_step is distinct from 'draft_not_made' then return new; end if;
  if tg_op = 'UPDATE' then
    if new.enrolment_id is not distinct from old.enrolment_id then return new; end if;
  end if;
  new.instalment_no := null;   -- worked out here or when the payment is verified, never taken from the browser
  if new.payment_id is null or new.enrolment_id is null then return new; end if;
  if not exists (select 1 from public.nex_payments where id = new.payment_id and verify_status = 'confirmed') then return new; end if;
  prior := public.nex_route_prior(new.enrolment_id, new.payment_id);
  new.instalment_no := least(prior + 1, 32000);
  if prior >= 1 then new.processing_step := 'ready_to_process'; new.updated_by := 'Auto: instalment'; end if;
  return new;
end $f$;
revoke all on function public.nex_queue_route_new() from public, anon, authenticated;
drop trigger if exists zz_queue_route_ins on public.nex_payment_queue;
create trigger zz_queue_route_ins before insert on public.nex_payment_queue for each row execute function public.nex_queue_route_new();
drop trigger if exists zz_queue_route_relink on public.nex_payment_queue;
create trigger zz_queue_route_relink before update of enrolment_id on public.nex_payment_queue for each row execute function public.nex_queue_route_new();

-- ---------- D. payment trigger: the moment a payment becomes confirmed, route its queue row. A routing problem never undoes the verification ----------
create or replace function public.nex_pay_route_verify() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
begin
  if new.verify_status = 'confirmed' and old.verify_status is distinct from 'confirmed' then
    begin
      perform public.nex_route_queue(new.id);
    exception when others then
      raise warning 'nex_route_queue skipped for payment %: %', new.id, sqlerrm;   -- stays in Drafts > New; a person moves it by hand
    end;
  end if;
  return new;
end $f$;
revoke all on function public.nex_pay_route_verify() from public, anon, authenticated;
drop trigger if exists zz_pay_route_verify on public.nex_payments;
create trigger zz_pay_route_verify after update of verify_status on public.nex_payments for each row
  when (new.verify_status = 'confirmed' and old.verify_status is distinct from 'confirmed') execute function public.nex_pay_route_verify();

-- ---------- D2. processing one payment processes the application: the other confirmed, unfinished queue rows of the SAME enrolment follow ----------
-- nex.sibling_run: set while this runs (no loop) and by payments-routing-3-cleanup-stuck.sql (which must not cascade).
create or replace function public.nex_queue_sibling_processed() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
begin
  if new.processing_step is distinct from 'processed' or old.processing_step is not distinct from 'processed' then return new; end if;
  if new.enrolment_id is null then return new; end if;
  if coalesce(current_setting('nex.sibling_run', true), '') = 'on' then return new; end if;
  perform set_config('nex.sibling_run', 'on', true);
  update public.nex_payment_queue q set processing_step = 'processed', updated_by = 'Auto: application processed'
   where q.enrolment_id = new.enrolment_id and q.id <> new.id
     and q.processing_step in ('draft_not_made', 'draft_made', 'ready_to_process')
     and exists (select 1 from public.nex_payments p where p.id = q.payment_id and p.verify_status = 'confirmed');
  perform set_config('nex.sibling_run', 'off', true);
  return new;
end $f$;
revoke all on function public.nex_queue_sibling_processed() from public, anon, authenticated;
drop trigger if exists zz_queue_sibling_processed on public.nex_payment_queue;
create trigger zz_queue_sibling_processed after update of processing_step on public.nex_payment_queue for each row
  when (new.processing_step = 'processed' and old.processing_step is distinct from 'processed') execute function public.nex_queue_sibling_processed();

-- ---------- E. hub admin: verify at insert. SECURITY INVOKER on purpose (it only edits NEW, and current_user tells a signed-in browser from the SQL editor or the service role) ----------
-- Fires after nex_pay_status (name order), so for a hub admin this wins; for everyone else it only clears the auto_* columns.
create or replace function public.nex_pay_auto_verify() returns trigger
language plpgsql set search_path to 'public', 'pg_temp' as $f$
declare nm text;
begin
  -- no login and not the browser's role = the SQL editor, a migration or the service role: trusted, values stay as given
  if auth.uid() is null and current_user not in ('anon', 'authenticated') then return new; end if;
  new.auto_verified := false; new.auto_verified_by := null; new.auto_verified_at := null; new.auto_review_by := null; new.auto_review_at := null;   -- the browser cannot send these
  if auth.uid() is null or not coalesce(public.is_current_user_hub_admin(), false) then return new; end if;
  nm := coalesce(nullif(btrim(public.current_staff_name()), ''), 'Hub admin');
  new.verify_status := 'confirmed'; new.verified_by := nm; new.verified_at := now(); new.verify_note := 'Auto-verified: added by a hub admin';
  new.auto_verified := true; new.auto_verified_by := nm; new.auto_verified_at := now();
  if lower(btrim(coalesce(new.method, ''))) = 'cash' then   -- Sanny's decision: a hub admin's cash skips the second-person handover check (see the header)
    new.handover_status := 'verified'; new.handover_by := nm; new.handover_at := now(); new.handover_note := 'Not checked by a second person: added by a hub admin';
  end if;
  if exists (select 1 from public.staff_credentials c where c.auth_uid = auth.uid() and lower(c.team) = 'accounts') then new.auto_review_by := nm; new.auto_review_at := now(); end if;   /* team check only: nex_team_ok() is true for every admin, which would stamp every hub-admin payment as reviewed */   -- also on Accounts: not counted in the banner
  return new;
end $f$;
revoke all on function public.nex_pay_auto_verify() from public, anon, authenticated;
drop trigger if exists zz_pay_auto_verify on public.nex_payments;
create trigger zz_pay_auto_verify before insert on public.nex_payments for each row execute function public.nex_pay_auto_verify();

-- ---------- F. the auto_* columns change only through nex_review_auto_verified (or the SQL editor / service role) ----------
create or replace function public.nex_pay_auto_cols_guard() returns trigger
language plpgsql set search_path to 'public', 'pg_temp' as $f$
begin
  if coalesce(current_setting('nex.auto_ack', true), '') = 'on' then return new; end if;
  if auth.uid() is null and current_user not in ('anon', 'authenticated') then return new; end if;
  raise exception 'The auto-verified marks cannot be changed here. Use Acknowledge or Not found on the Payments page.' using errcode = '42501';
end $f$;
revoke all on function public.nex_pay_auto_cols_guard() from public, anon, authenticated;
drop trigger if exists zz_pay_auto_cols_guard on public.nex_payments;
create trigger zz_pay_auto_cols_guard before update on public.nex_payments for each row
  when ((old.auto_verified, old.auto_verified_by, old.auto_verified_at, old.auto_review_by, old.auto_review_at)
        is distinct from (new.auto_verified, new.auto_verified_by, new.auto_verified_at, new.auto_review_by, new.auto_review_at))
  execute function public.nex_pay_auto_cols_guard();

-- ---------- G. Accounts and admins review auto-verified payments. The yatra_lock_ok() line is the first statement when the lock exists ----------
do $do$
declare g text := '';
begin
  if to_regprocedure('public.yatra_lock_ok()') is not null then
    g := E'  if not public.yatra_lock_ok() then raise exception ''Yatra is closed.'' using errcode = ''42501''; end if;\n';
  else
    raise notice 'yatra_lock_ok() does not exist yet: nex_review_auto_verified is created without the opening-hours guard. Run yatra-lock-4-rpc-guards.sql later (it lists this function) or run this file again.';
  end if;
  execute $f$
create or replace function public.nex_review_auto_verified(p_ids uuid[], p_action text default 'ok', p_note text default null) returns integer
language plpgsql security definer set search_path to 'public', 'pg_temp' as $body$
declare n integer; nm text; act text := lower(coalesce(btrim(p_action), 'ok'));
begin
$f$ || g || $f$  if auth.uid() is null or not (coalesce(public.nex_team_ok(array['Accounts']), false) or coalesce(public.nex_admin_ok(), false)) then
    raise exception 'Only Accounts and admins can review these payments.' using errcode = '42501';
  end if;
  if act not in ('ok', 'reject') then raise exception 'Unknown action. Use ok or reject.'; end if;
  if p_ids is null or cardinality(p_ids) = 0 then return 0; end if;
  if cardinality(p_ids) > 200 then raise exception 'Review up to 200 payments at a time.'; end if;
  if act = 'reject' and nullif(btrim(coalesce(p_note, '')), '') is null then raise exception 'Say why the money was not found.'; end if;
  nm := coalesce(nullif(btrim(public.current_staff_name()), ''), 'Accounts');
  perform set_config('nex.auto_ack', 'on', true);
  if act = 'ok' then
    update public.nex_payments set auto_review_by = nm, auto_review_at = now()
     where id = any (p_ids) and auto_verified and auto_review_at is null;
  else
    update public.nex_payments set verify_status = 'rejected', verified_by = nm, verified_at = now(), verify_note = btrim(p_note), auto_review_by = nm, auto_review_at = now()
     where id = any (p_ids) and auto_verified and auto_review_at is null and verify_status is distinct from 'rejected';
  end if;
  get diagnostics n = row_count;
  perform set_config('nex.auto_ack', 'off', true);
  return n;
end $body$$f$;
end $do$;
revoke all on function public.nex_review_auto_verified(uuid[], text, text) from public, anon;
grant execute on function public.nex_review_auto_verified(uuid[], text, text) to authenticated;

notify pgrst, 'reload schema';
commit;
-- VERIFY:  select tgname, tgrelid::regclass from pg_trigger where tgname like 'zz\_pay\_%' or tgname like 'zz\_queue\_route%' or tgname = 'zz_queue_sibling_processed' order by 1;   -- six rows
--          select proname from pg_proc where proname in ('nex_route_prior','nex_route_queue','nex_queue_route_new','nex_pay_route_verify','nex_pay_auto_verify','nex_pay_auto_cols_guard','nex_review_auto_verified','nex_queue_sibling_processed');   -- eight rows
--          select pg_get_functiondef('public.nex_review_auto_verified(uuid[],text,text)'::regprocedure) like '%yatra_lock_ok%';   -- true once the lock is installed
--          as a hub admin add a test payment on a test enrolment: it is confirmed, auto_verified is true, and a second payment on an enrolment with a processed one lands in Ready to Process.
-- ROLLBACK (one transaction; nothing it did to payments or queue rows is undone: verified payments stay verified, routed rows stay where they went):
--   drop trigger if exists zz_pay_auto_verify on public.nex_payments;
--   drop trigger if exists zz_pay_auto_cols_guard on public.nex_payments;
--   drop trigger if exists zz_pay_route_verify on public.nex_payments;
--   drop trigger if exists zz_queue_route_ins on public.nex_payment_queue;
--   drop trigger if exists zz_queue_route_relink on public.nex_payment_queue;
--   drop trigger if exists zz_queue_sibling_processed on public.nex_payment_queue;
--   drop function if exists public.nex_queue_sibling_processed();
--   drop function if exists public.nex_review_auto_verified(uuid[], text, text);
--   drop function if exists public.nex_pay_auto_cols_guard();  drop function if exists public.nex_pay_auto_verify();  drop function if exists public.nex_pay_route_verify();
--   drop function if exists public.nex_queue_route_new();  drop function if exists public.nex_route_queue(uuid);  drop function if exists public.nex_route_prior(uuid, uuid);
--   notify pgrst, 'reload schema';
