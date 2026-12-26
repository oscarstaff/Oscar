-- APPLIED 26 Dec 2026, just before Yatra 346. Asked by Sanny 26 Dec 2026: a list of payments found on the wrong student, so many can be asked for and approved in one go. Needs payment-transfer-1 and -2.
-- The second check stays: every row still goes through nex_request_payment_transfer and nex_approve_payment_transfer, so whoever asked can never approve (that refusal is in nex_approve_payment_transfer).
-- What is different, for rows on the list only: more than 5 can wait at once, and a payment whose application was already processed is not sent back to Drafts.
-- The list itself (ids and the reason) is added by hand with SQL and never kept in this public repo. Nobody can add to it from the app.
-- ROLLBACK: drop function nex_move_list_ask(uuid[]), nex_move_list_approve(uuid[]); drop table nex_payment_move_list; put back nex_request_payment_transfer from payment-transfer-2-logic.sql.
set local lock_timeout = '5s';
create table if not exists public.nex_payment_move_list (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null unique references public.nex_payments(id) on delete cascade,
  to_student_id uuid not null references public.nex_students(id) on delete cascade,
  to_enrolment_id uuid references public.nex_enrolments(id) on delete set null,   -- empty: the student's only live enrolment
  why text not null check (char_length(btrim(why)) between 5 and 500),
  added_at timestamptz not null default now()
);
alter table public.nex_payment_move_list enable row level security;
revoke all on public.nex_payment_move_list from public, anon, authenticated;
grant select on public.nex_payment_move_list to authenticated;
drop policy if exists nex_payment_move_list_sel on public.nex_payment_move_list;
create policy nex_payment_move_list_sel on public.nex_payment_move_list for select to authenticated using ((select public.nex_open()) and (select public.is_current_user_yatra_admin()));

-- the limit of 5 waiting requests does not count while nex_move_list_ask is asking. A browser cannot set nex.move_list (same reasoning as nex.pay_set_status in nex_enrol_stage_rules).
do $x$
declare d text := pg_get_functiondef('public.nex_request_payment_transfer(uuid,uuid,text,boolean,boolean)'::regprocedure); a text := 'r.status = ''pending'') >= 5 then';
begin
  if position('nex.move_list' in d) > 0 then return; end if;
  if length(d) - length(replace(d, a, '')) <> length(a) then raise exception 'nex_request_payment_transfer is not the version this was written from. Nothing was changed.'; end if;
  execute replace(d, a, 'r.status = ''pending'') >= 5 and coalesce(current_setting(''nex.move_list'', true), '''') <> txid_current()::text then');
end $x$;

create or replace function public.nex_move_list_ask(p_ids uuid[]) returns jsonb
language plpgsql security definer set search_path to 'public', 'pg_temp'
as $fn$
declare r public.nex_payment_move_list; enr uuid; cnt int; out jsonb := '[]'; x uuid;
begin
  if not coalesce(public.nex_open(), false) or coalesce(public.nex_view_only(), false) or not coalesce(public.is_current_user_yatra_admin(), false) then raise exception 'Only admins can use this list.' using errcode = '42501'; end if;
  if coalesce(cardinality(p_ids), 0) not between 1 and 20 then raise exception 'Choose 1 to 20 payments.' using errcode = '22023'; end if;
  foreach x in array p_ids loop
    begin
      select * into r from public.nex_payment_move_list where id = x;
      if not found then raise exception 'It is no longer on the list.'; end if;
      enr := r.to_enrolment_id;
      if enr is null then
        select count(*), (array_agg(e.id))[1] into cnt, enr from public.nex_enrolments e where e.student_id = r.to_student_id and e.deleted_at is null;
        if cnt = 0 then raise exception 'The student has no course yet. Add it first.'; end if;
        if cnt > 1 then raise exception 'The student has more than one course. Use Move on the payment and pick the course.'; end if;
      elsif not exists (select 1 from public.nex_enrolments e where e.id = enr and e.student_id = r.to_student_id) then raise exception 'That course is not this student''s any more.';
      end if;
      perform set_config('nex.move_list', txid_current()::text, true);
      perform public.nex_request_payment_transfer(r.payment_id, enr, r.why, false, false);
      perform set_config('nex.move_list', '', true);
      out := out || jsonb_build_object('id', x, 'ok', true);
    exception when others then
      perform set_config('nex.move_list', '', true);
      out := out || jsonb_build_object('id', x, 'ok', false, 'msg', sqlerrm);
    end;
  end loop;
  return out;
end $fn$;

create or replace function public.nex_move_list_approve(p_requests uuid[]) returns jsonb
language plpgsql security definer set search_path to 'public', 'pg_temp'
as $fn$
declare q record; out jsonb := '[]'; x uuid; was boolean; r jsonb; nm text := coalesce(nullif(btrim(public.current_staff_name()), ''), 'Admin');
begin
  if not coalesce(public.nex_open(), false) or coalesce(public.nex_view_only(), false) or not coalesce(public.is_current_user_yatra_admin(), false) then raise exception 'Only admins can approve a transfer.' using errcode = '42501'; end if;
  if coalesce(cardinality(p_requests), 0) not between 1 and 20 then raise exception 'Choose 1 to 20 payments.' using errcode = '22023'; end if;
  foreach x in array p_requests loop
    begin
      select t.payment_id, t.to_enrolment_id into q from public.nex_payment_transfer_requests t
        join public.nex_payment_move_list l on l.payment_id = t.payment_id and l.to_student_id = t.to_student_id where t.id = x;
      if not found then raise exception 'This request is not from the list. Use Review.'; end if;
      was := exists (select 1 from public.nex_payment_queue where payment_id = q.payment_id and processing_step = 'processed');
      r := public.nex_approve_payment_transfer(x, null, false, false);   -- refuses the person who asked, and anything that changed since
      if (was or coalesce((r ->> 'queue_added')::boolean, false)) and exists (select 1 from public.nex_enrolments e where e.id = q.to_enrolment_id and e.stage in ('processed', 'placement', 'certificate_issued')) then
        update public.nex_payment_queue set processing_step = 'processed', updated_by = nm where payment_id = q.payment_id and enrolment_id = q.to_enrolment_id and processing_step is distinct from 'processed';
      end if;
      out := out || jsonb_build_object('id', x, 'ok', true);
    exception when others then out := out || jsonb_build_object('id', x, 'ok', false, 'msg', sqlerrm);
    end;
  end loop;
  return out;
end $fn$;
revoke all on function public.nex_move_list_ask(uuid[]), public.nex_move_list_approve(uuid[]) from public, anon;
grant execute on function public.nex_move_list_ask(uuid[]), public.nex_move_list_approve(uuid[]) to authenticated;
