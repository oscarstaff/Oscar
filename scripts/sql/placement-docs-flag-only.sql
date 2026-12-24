-- NOT APPLIED. Run only with Sanny's go-ahead. Safe to run again. Changes no rows.
-- WHAT IT DOES: missing placement documents no longer stop staff putting a student in an aged care. The app flags them instead (pl-readyq.js ppGate / ppMissPill).
-- Kept as they were: Yatra must be open (that check used to run inside nex_placement_docs_gate, so it is written out here), the shift, the aged care belonging to the batch,
--   and the minimum received ($500) for everyone but admins. Placement REQUESTS still need every document (nex_placement_request_docs_guard is not touched).
-- ROLLBACK: put "perform public.nex_placement_docs_gate(new.enrolment_id);" back in place of the yatra_lock_ok line.
begin;
do $$ begin
  if md5((select prosrc from pg_proc where oid = 'public.nex_batch_guard()'::regprocedure)) <> '2fb5d031b038f2e9b7c20a04ddd1e89e'
     and position('nex_placement_docs_gate' in (select prosrc from pg_proc where oid = 'public.nex_batch_guard()'::regprocedure)) > 0 then
    raise exception 'nex_batch_guard is not the version this file was written from. Stop and compare first.'; end if;
end $$;
create or replace function public.nex_batch_guard() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare bf record; need numeric; paid numeric; sid uuid;
begin
  if new.batch_id is null then
    if new.batch_facility_id is not null or new.shift is not null then raise exception 'A shift needs a batch'; end if;
    return new;
  end if;
  if tg_op = 'UPDATE' and new.batch_id is not distinct from old.batch_id and new.batch_facility_id is not distinct from old.batch_facility_id then
    return new;
  end if;
  select * into bf from public.nex_batch_facilities where id = new.batch_facility_id;
  if bf.id is null or bf.batch_id is distinct from new.batch_id then raise exception 'That aged care is not part of this batch'; end if;
  -- students who found their own aged care (Others confirmed) are moved in from a granted self-placement request, which has a start date but no shift
  if new.shift is null and not coalesce(bf.is_others, false) then raise exception 'Pick a shift (AM, PM or Night)'; end if;
  if bf.facility_id is not null then new.facility_id := bf.facility_id; end if;
  if new.start_date is null then select coalesce(bf.starts_on, b.starts_on) into new.start_date from public.nex_batches b where b.id = new.batch_id; end if;
  if not public.yatra_lock_ok() then raise exception 'Yatra is closed.' using errcode = '42501'; end if;
  if coalesce(auth.role(), '') in ('', 'service_role') or coalesce(public.is_current_user_yatra_admin(), false) then return new; end if;
  select coalesce((select value::numeric from public.nex_config where key = 'placement_min_paid'), 500) into need;
  select student_id into sid from public.nex_enrolments where id = new.enrolment_id;
  select coalesce(paid_total, 0) into paid from public.nex_student_paid where student_id = sid;
  if coalesce(paid, 0) < need then
    raise exception 'A student needs at least $% received before they can be placed in a batch', need;
  end if;
  return new;
end $function$;
commit;
