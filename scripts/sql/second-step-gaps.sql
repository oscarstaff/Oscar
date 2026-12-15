-- APPLIED to the live project on 2026-12-15 (migration second_step_gaps_review_rpc_and_form_rows). Part of the "code only in Yatra" change.
-- Adds the same second-step check the other Yatra objects use to two more: the payment review function and reading enrolment form rows.
-- Nothing in Nexus or Oprs EMS reads them.
-- Rollback: part 1 re-create the function without the nex_open() line; part 2 re-create the policy with only the has_app_access test.

-- 1. Payment review function.
create or replace function public.nex_review_auto_verified(p_ids uuid[], p_action text default 'ok', p_note text default null)
returns integer
language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare n integer; nm text; act text := lower(coalesce(btrim(p_action), 'ok'));
begin
  if not public.yatra_lock_ok() then raise exception 'Yatra is closed.' using errcode = '42501'; end if;
  if not coalesce(public.nex_open(), false) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if auth.uid() is null or not (coalesce(public.nex_team_ok(array['Accounts']), false) or coalesce(public.nex_admin_ok(), false)) then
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
end $function$;

-- 2. Enrolment form rows: reading needs the second step as well as Formcraft access (Yatra opens Formcraft with its own signed-in token).
drop policy if exists nex_form_rows_read on public.nex_enrolment_form_rows;
create policy nex_form_rows_read on public.nex_enrolment_form_rows for select to authenticated
  using ((select public.nex_open()) and (select public.has_app_access('formcraft'::text)));
