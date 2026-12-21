-- NOT APPLIED. Do NOT run on the live project (kokvtrlhdbxwtbcppzuo) until Sanny has said go for THIS step. Run between 19:30 and 8:00 Sydney (the file refuses outside it).
-- STEP 4 of the Placement status move: the behaviour switch. After it, the database rules (placement documents, the Ready list, the "documents are back" email) follow
-- nex_enrolments.placement_status instead of the newest payment queue row. Needs Steps 1, 2 and 3 of placement-status-enrolment-move.sql done and verified (V1 to V5).
--
-- Written from the LIVE bodies read on 13 Dec 2026 (nex_plc_off, nex_plc_of, nex_plc_off_enrol, nex_pay_guard, nex_plc_back_on, nex_plc_on_queue_insert, nex_plc_sync_booking).
-- Each function keeps its name and signature (create or replace), so the views, policies and triggers that call them (nex_placement_docs, nex_placement_docs_gate, nex_placement_ready,
-- nex_close_cycle_on_docs) need no change and none of them is edited. nex_plc_off(queue, plc) and nex_plc_of(text) are not changed.
--
-- STILL TO READ BEFORE SANNY SAYS GO (step0 queries 4, 5, 6 and 9, not yet run):
--   * query 9: the bodies of nex_guard_row, nex_del_guard, a_view_only. They decide whether an Evershine (or any) user may update an enrolment's placement_status from
--     nex_plc_sync_booking, and a Processing / Accounts / any user from the app. Nothing here adds a team check on nex_enrolments.placement_status. If nex_guard_row has one, this step needs a carve-out.
--   * query 4: the enrolment MERGE function (19 Nov merge). If it moves queue rows to the surviving enrolment it must also keep the survivor's placement_status (4g below is a contract only).
--   * query 4: any other function that reads nex_payment_queue.placement_status (this step assumes only the ones named here do; step 9's preflight stops the rename if not).
--
-- What changes:
--   a. nex_plc_off_enrol(enrolment)   reads nex_enrolments.placement_status (was: the newest queue row)
--   b. zz_plc_back_enrol trigger      replaces t_plc_back: a change from Not decided or No to YES on the enrolment puts the booking's Placement plan back to Yes and removes a skipped placement-documents email row.
--                                     (The live t_plc_back also fired for a change to Done and wrote the plan 'yes', which would overwrite an Evershine flag of Done; it now acts for Yes only.)
--   c. nex_plc_sync_booking()         Evershine's Placement plan flag on a class booking sets the ENROLMENT's placement_status when the person enters class (booking INSERT) and when the flag changes
--                                     (UPDATE). Yes -> plc_interested, No -> confirmed_no_plc, Done -> plc_done (new helper nex_plc_of_flag; the live nex_plc_of maps No to plc_nyc and is not changed).
--                                     The flag WINS: if the enrolment's status differs (blank and Not decided included) it is set to match. A flag that is not set does nothing.
--                                     Scope is only the enrolment the booking belongs to, and it must be the same student's (a booking cannot set another student's enrolment).
--                                     A booking with no enrolment follows only when the student has exactly one live enrolment; otherwise it does nothing
--                                     (the old rule changed every live enrolment of the student, which could change one the booking was never about).
--                                     It does nothing while the "documents are back" trigger (b) is running (nex.plc_back = on). Every write inside it is wrapped, so a refused write can never fail a booking.
--   d. nex_plc_on_queue_insert()      a new payment's queue row no longer decides the status: it takes the enrolment's value; a blank enrolment is filled once from the BOOKING FLAG only
--                                     (never from a value the client put on the queue row). The write is wrapped, so a refused write never fails a payment.
--   e. zz_plc_mirror_enrol trigger    TEMPORARY (until step 9): enrolment -> newest queue row, so an OLD open tab (which reads the queue) shows the same value
--   f. nex_pay_guard                  NOT changed now. Its nex.plc_sync carve-out (live body) is what lets (e) write the queue column for people who are not Processing / Accounts. Step 9 removes it.
--   g. nex_enrol_stage_rules          NOT changed: it fires only on UPDATE OF stage and returns early when stage is unchanged (step 0), so a placement_status save can never be refused by it.
--   h. Stage = 'placement'            NOT changed: already set by nex_placement_stage_sync / nex_placement_stage_revert (live).
--   i. Activity history               nex_audit records every enrolment change (the app shows "placement status: A -> B" with the staff name). No nex_status_history trigger is added: the live
--                                     nex_status_log arguments were not read. Old history rows with context placement_queue still show.
-- One deliberate improvement: a payment no longer resets the status. Today the newest queue row decides, so a new payment's row (derived from the booking flag) could replace what staff chose.
-- Behaviour change on purpose: today (live) moving from an off value to plc_done puts the booking's Placement plan back to Yes, and the booking sync then rewrites the status to plc_interested.
--   After this step only a change to Yes does that, and the sync is switched off while it runs, so the FINAL status stays what staff chose (Done stays Done). Verify: V10.
-- Evershine's flag wins at class entry and on a flag change (c). Staff can change the status again afterwards; it is not locked.
-- The old-tab gate for step 9 (V9) is a snapshot of every queue row's value taken in this step (zz_placement_queue_snap). Step 9 compares the queue with that snapshot, and for every row that
--   differs reads who made the last placement_status change in nex_audit: the marker 'Placement status (automatic)' is the mirror (fine); a person's name is a real old-tab save.

begin;
do $$
declare drift int;
begin
  if (now() at time zone 'Australia/Sydney')::time between time '08:00' and time '19:30' then raise exception 'Not now: run this between 19:30 and 8:00 Sydney time.'; end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'nex_enrolments' and column_name = 'placement_status') then raise exception 'Run step 1 first.'; end if;
  if not exists (select 1 from pg_trigger where tgname = 'zz_plc_mirror' and not tgisinternal) then raise exception 'Run step 3 (the queue -> enrolment mirror) first.'; end if;
  if not exists (select 1 from public.zz_placement_move_fn_bak where sig like 'nex_plc_off_enrol(%') then raise exception 'The backup of the old function bodies is missing (step 1).'; end if;
  if not (public.nex_plc_off(null, 'plc_nyc') and public.nex_plc_off(null, 'confirmed_no_plc') 
          and not public.nex_plc_off(null, 'plc_interested') and not public.nex_plc_off(null, 'plc_done') and not public.nex_plc_off(null, null)) then
    raise exception 'nex_plc_off does not behave as read on 13 Dec 2026. Stop and read it again.';
  end if;
  -- parity BEFORE the switch: the old rule (newest queue row) and the new rule (the enrolment's value) must agree on every enrolment
  select count(*) into drift from public.nex_enrolments e
   where coalesce(public.nex_plc_off_enrol(e.id), false) is distinct from coalesce(public.nex_plc_off(null, e.placement_status), false);
  if drift > 0 then raise exception 'V3 parity: % enrolments disagree between the queue and the enrolment. Run V3 in placement-status-enrolment-verify.sql and read them before this step.', drift; end if;
end $$;

-- the old-tab gate for step 9: every queue row's value as it is NOW, before anything can write the queue column again. Not rewritten if it exists (a second run keeps the first picture).
create table if not exists public.zz_placement_queue_snap (id uuid primary key, enrolment_id uuid, placement_status text, snapped_at timestamptz not null default now());
alter table public.zz_placement_queue_snap enable row level security;
revoke all on public.zz_placement_queue_snap from anon, authenticated;
insert into public.zz_placement_queue_snap (id, enrolment_id, placement_status) select id, enrolment_id, placement_status from public.nex_payment_queue on conflict (id) do nothing;

-- the mapping of Evershine's Placement plan flag to the status (null = flag not set, nothing to follow). The live nex_plc_of is not touched.
create or replace function public.nex_plc_of_flag(pp text) returns text
language sql immutable set search_path to 'public', 'pg_temp' as $f$
  select case pp when 'yes' then 'plc_interested' when 'no' then 'confirmed_no_plc' when 'done' then 'plc_done' else null end
$f$;

-- a. the one rule every document check, the Ready list and the close-cycle trigger use
create or replace function public.nex_plc_off_enrol(p_enrol uuid) returns boolean
language sql stable set search_path to 'public', 'pg_temp' as $f$
  select coalesce((select public.nex_plc_off(null, e.placement_status) from public.nex_enrolments e where e.id = p_enrol), false)
$f$;

-- b. "documents are back": same logic as the live nex_plc_back_on(), with the enrolment as the subject
create or replace function public.nex_plc_back_on_enrol() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
declare bid uuid;
begin
  if coalesce(current_setting('nex.plc_back', true), '') = 'on' then return new; end if;
  if not (public.nex_plc_off(null, old.placement_status) and not public.nex_plc_off(null, new.placement_status)) then return new; end if;
  if new.placement_status is distinct from 'plc_interested' then return new; end if;   -- Yes only: Done must not rewrite an Evershine flag of Done
  select b.id into bid from public.nex_class_bookings b join public.nex_class_sessions s on s.id = b.session_id and s.kind <> 'renewal'
   where b.status not in ('no_show', 'cancelled', 'rescheduled')
     and (b.enrolment_id = new.id or (b.enrolment_id is null and b.student_id = new.student_id))
   order by b.created_at desc limit 1;
  if bid is null then return new; end if;
  perform set_config('nex.plc_back', 'on', true);
  perform set_config('nex.flag_bypass', 'on', true);
  update public.nex_class_bookings set placement_plan = 'yes' where id = bid and placement_plan is distinct from 'yes';
  delete from public.nex_placement_doc_mail where booking_id = bid and status = 'skipped';
  perform set_config('nex.flag_bypass', 'off', true);
  perform set_config('nex.plc_back', 'off', true);
  return new;
exception when others then
  perform set_config('nex.flag_bypass', 'off', true); perform set_config('nex.plc_back', 'off', true);
  return new;   -- it must never stop the status change itself
end $f$;
revoke all on function public.nex_plc_back_on_enrol() from public, anon, authenticated;
drop trigger if exists zz_plc_back_enrol on public.nex_enrolments;
create trigger zz_plc_back_enrol after update of placement_status on public.nex_enrolments
  for each row when (old.placement_status is distinct from new.placement_status) execute function public.nex_plc_back_on_enrol();
drop trigger if exists t_plc_back on public.nex_payment_queue;   -- the old trigger. The function nex_plc_back_on() stays, for the rollback.

-- c. Evershine's Placement plan flag on a class booking -> the enrolment's Placement status, at class entry (booking INSERT) and when the flag changes (UPDATE). The flag wins.
--    Scope: only the enrolment the booking belongs to. No enrolment on the booking: only when the student has exactly one live enrolment, else nothing.
--    Skipped while nex_plc_back_on_enrol (b) is working, so that cascade cannot rewrite what staff chose.
create or replace function public.nex_plc_sync_booking() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
declare want text; eid uuid;
begin
  if coalesce(current_setting('nex.plc_back', true), '') = 'on' then return new; end if;
  if new.status in ('no_show', 'cancelled', 'rescheduled') then return new; end if;
  if tg_op = 'UPDATE' and new.placement_plan is not distinct from old.placement_plan then return new; end if;
  if not exists (select 1 from public.nex_class_sessions s where s.id = new.session_id and s.kind <> 'renewal') then return new; end if;
  want := public.nex_plc_of_flag(new.placement_plan);
  if want is null then return new; end if;   -- the flag is not set: nothing to follow
  eid := new.enrolment_id;
  if eid is null and new.student_id is not null then
    select e.id into eid from public.nex_enrolments e
     where e.student_id = new.student_id and e.deleted_at is null
       and (select count(*) from public.nex_enrolments x where x.student_id = new.student_id and x.deleted_at is null) = 1;   -- exactly one live enrolment, else eid stays null
  end if;
  if eid is null then return new; end if;
  begin
    update public.nex_enrolments e set placement_status = want
     where e.id = eid and e.deleted_at is null and e.placement_status is distinct from want
       and (new.student_id is null or e.student_id = new.student_id);   -- a booking can never set another student's enrolment
  exception when others then null;   -- a refused write must never fail the booking
  end;
  return new;
end $f$;

-- d. a new payment's queue row. It never decides the status. It carries the enrolment's current value (so an old open tab and the queue column stay in line until step 9).
--    A blank enrolment is filled once, from the booking flag only, exactly as the old body derived it for the queue row. A value is never overwritten, and a value the client
--    put on the queue row is never copied to the enrolment. A refused write never fails the payment.
create or replace function public.nex_plc_on_queue_insert() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
declare pp text; found_bk boolean := false; sid uuid; cur text; derived text;
begin
  if new.enrolment_id is null then return new; end if;
  select e.student_id, e.placement_status into sid, cur from public.nex_enrolments e where e.id = new.enrolment_id;
  if cur is null then
    select b.placement_plan, true into pp, found_bk
      from public.nex_class_bookings b join public.nex_class_sessions s on s.id = b.session_id and s.kind <> 'renewal'
     where b.status not in ('no_show', 'cancelled', 'rescheduled')
       and (b.enrolment_id = new.enrolment_id or (b.enrolment_id is null and b.student_id = sid))
     order by b.created_at desc limit 1;
    if found_bk then derived := public.nex_plc_of_flag(pp); end if;
    if derived is not null then
      begin
        update public.nex_enrolments set placement_status = derived where id = new.enrolment_id and placement_status is null;
        cur := derived;
      exception when others then null;   -- a refused write must never fail the payment
      end;
    end if;
  end if;
  new.placement_status := cur;
  return new;
end $f$;

-- e. TEMPORARY: enrolment -> the enrolment's newest queue row (the row the old rule read), so old open tabs show the same value. Removed by step 9.
--    It sets nex.plc_sync, the switch the live nex_pay_guard already honours for a change to placement_status alone, so a person who is not Processing / Accounts does not hit the payment guard.
--    The copy is cosmetic: if it fails the status change itself still stands (when others). It moves that queue row's updated_at (t_touch) and sets its updated_by to the marker
--    'Placement status (automatic)' (the live nex_pay_guard ignores updated_by in the carve-out), so an old-tab save, which always carries a person's name, can be told apart in nex_audit.
create or replace function public.nex_plc_mirror_enrol() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
declare qid uuid;
begin
  select q.id into qid from public.nex_payment_queue q where q.enrolment_id = new.id
   order by q.updated_at desc nulls last, q.created_at desc, q.id desc limit 1;
  if qid is null then return new; end if;
  perform set_config('nex.plc_sync', 'on', true);
  update public.nex_payment_queue set placement_status = new.placement_status, updated_by = 'Placement status (automatic)'   -- the marker V9 and step 9 use to tell this copy from a real old-tab save
   where id = qid and placement_status is distinct from new.placement_status;
  perform set_config('nex.plc_sync', 'off', true);
  return new;
exception when others then
  perform set_config('nex.plc_sync', 'off', true);
  return new;
end $f$;
revoke all on function public.nex_plc_mirror_enrol() from public, anon, authenticated;
drop trigger if exists zz_plc_mirror_enrol on public.nex_enrolments;
create trigger zz_plc_mirror_enrol after update of placement_status on public.nex_enrolments
  for each row when (old.placement_status is distinct from new.placement_status) execute function public.nex_plc_mirror_enrol();
-- No loop: the queue update fires zz_plc_mirror (step 3), which updates the enrolment only where the value differs, and it does not.

-- 4g. CONTRACT ONLY (not written): the enrolment merge function. See "STILL TO READ" above.

notify pgrst, 'reload schema';
commit;

-- VERIFY step 4 (read only):
--   placement-status-enrolment-verify.sql V3 (0), V7 (zz_plc_mirror, zz_plc_mirror_enrol and zz_plc_back_enrol present; t_plc_back absent).
--   Then, on a TEST enrolment only, with Sanny watching (V10 and V11 in the verify file): set its status to plc_nyc, check select public.nex_plc_off_enrol('<id>') is true and nex_placement_ready no longer lists it;
--   set it to plc_interested and check it is false again and (if it has a class booking) the booking's placement_plan is 'yes'.
-- ROLLBACK step 4 (the app must be reverted first if it is live: index.html back to nex.html?v=212).
--   This rollback uses the verbatim bodies below, so it does not depend on the backup tables. Do NOT run the step 1 rollback or the step 2 rollback after step 4: step 1's drops the only copy
--   of the live bodies (zz_placement_move_fn_bak), and step 2's would overwrite values staff set after the switch.
--   -- 1. copy the enrolment values back to the newest queue row, so the old rule sees what staff set after the switch. Show Sanny this number first:
--   --    select count(*) from public.nex_payment_queue q join public.nex_enrolments e on e.id = q.enrolment_id
--   --     where q.id = (select x.id from public.nex_payment_queue x where x.enrolment_id = e.id order by x.updated_at desc nulls last, x.created_at desc, x.id desc limit 1)
--   --       and q.placement_status is distinct from e.placement_status;
--   begin;
--   drop trigger if exists zz_plc_mirror_enrol on public.nex_enrolments;
--   drop trigger if exists zz_plc_back_enrol on public.nex_enrolments;
--   select set_config('nex.plc_sync', 'on', true);
--   update public.nex_payment_queue q set placement_status = e.placement_status from public.nex_enrolments e
--    where q.enrolment_id = e.id and q.placement_status is distinct from e.placement_status
--      and q.id = (select x.id from public.nex_payment_queue x where x.enrolment_id = e.id order by x.updated_at desc nulls last, x.created_at desc, x.id desc limit 1);
--   select set_config('nex.plc_sync', 'off', true);
--   -- 2. the live bodies as read on 13 Dec 2026 (also saved in zz_placement_move_fn_bak):
--   create or replace function public.nex_plc_off_enrol(p_enrol uuid) returns boolean
--   language sql stable set search_path to 'public', 'pg_temp' as $f$
--     select coalesce((select public.nex_plc_off(q.queue_status, q.placement_status) from public.nex_payment_queue q
--                       where q.enrolment_id = p_enrol order by q.updated_at desc nulls last, q.created_at desc limit 1), false)
--   $f$;
--   create or replace function public.nex_plc_on_queue_insert() returns trigger
--   language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
--   declare pp text; found_bk boolean := false; sid uuid;
--   begin
--     if new.placement_status is not null or new.enrolment_id is null then return new; end if;
--     select e.student_id into sid from public.nex_enrolments e where e.id = new.enrolment_id;
--     select b.placement_plan, true into pp, found_bk
--       from public.nex_class_bookings b join public.nex_class_sessions s on s.id = b.session_id and s.kind <> 'renewal'
--      where b.status not in ('no_show', 'cancelled', 'rescheduled')
--        and (b.enrolment_id = new.enrolment_id or (b.enrolment_id is null and b.student_id = sid))
--      order by b.created_at desc limit 1;
--     if found_bk then new.placement_status := public.nex_plc_of(pp); end if;
--     return new;
--   end $f$;
--   create or replace function public.nex_plc_sync_booking() returns trigger
--   language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
--   declare want text;
--   begin
--     if new.status in ('no_show', 'cancelled', 'rescheduled') then return new; end if;
--     if tg_op = 'UPDATE' and new.placement_plan is not distinct from old.placement_plan then return new; end if;
--     if not exists (select 1 from public.nex_class_sessions s where s.id = new.session_id and s.kind <> 'renewal') then return new; end if;
--     want := public.nex_plc_of(new.placement_plan);
--     perform set_config('nex.plc_sync', 'on', true);
--     update public.nex_payment_queue q set placement_status = want
--      where q.placement_status is distinct from want
--        and q.enrolment_id in (select e.id from public.nex_enrolments e
--                                where e.deleted_at is null
--                                  and ((new.enrolment_id is not null and e.id = new.enrolment_id)
--                                    or (new.enrolment_id is null and e.student_id = new.student_id)));
--     perform set_config('nex.plc_sync', 'off', true);
--     return new;
--   end $f$;
--   -- 3. the old trigger (nex_plc_back_on() was never dropped):
--   create trigger t_plc_back after update of queue_status, placement_status on public.nex_payment_queue for each row execute function public.nex_plc_back_on();
--      -- compare with the saved definition: select def from public.zz_placement_move_trg_bak where tgname = 't_plc_back';
--   drop function if exists public.nex_plc_back_on_enrol();
--   drop function if exists public.nex_plc_of_flag(text);
--   drop function if exists public.nex_plc_mirror_enrol();
--   notify pgrst, 'reload schema';
--   commit;
