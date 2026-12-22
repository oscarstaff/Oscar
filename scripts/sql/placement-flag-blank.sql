-- APPLIED on Sydney 22 Dec 2026, 10:30 pm. One transaction, safe to run again. Page and database can go live in either order.
-- A CLASS BOOKING WITH NO PLACEMENT FLAG CHANGES NOTHING (Sanny, 22 Dec 2026). Before this, a blank flag was read as Yes, so booking a class turned a student who said No (or Done) back to Yes.
--   nex_plc_sync_booking     the flag not set, or cleared: nothing changes. Yes, No and Done work as before, and now also reach a student who has not paid yet (there was no payment queue row to carry it).
--   nex_plc_on_queue_insert  a new payment's row takes the enrolment's own Placement status. Only when that is blank does it use the newest booking's flag, and a blank flag gives nothing.
-- No student row is changed by running this. The two bodies are checked first, so a later change by someone else is never overwritten.
begin;
set local lock_timeout = '5s';
do $$
declare r record; h text;
begin
  for r in select * from (values ('nex_plc_sync_booking', 'bc0de81fd34f7d2d0bfe307b7e11d9f1'), ('nex_plc_on_queue_insert', 'aedf3bcce0463f1204334dc363defbe0')) x(fn, was) loop
    select md5(prosrc) || case when prosrc like '%placement-flag-blank%' then ' own' else '' end into h from pg_proc where pronamespace = 'public'::regnamespace and proname = r.fn;
    if h is null or not (h = r.was or h like '% own') then raise exception '% has changed since this was written. Read it again first. Nothing was changed.', r.fn; end if;
  end loop;
end $$;

create or replace function public.nex_plc_sync_booking()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare want text; was_back text := coalesce(current_setting('nex.plc_back', true), '');   -- placement-flag-blank.sql
begin
  if new.status in ('no_show','cancelled','rescheduled') then return new; end if;
  if tg_op = 'UPDATE' and new.placement_plan is not distinct from old.placement_plan then return new; end if;
  if new.placement_plan is null then return new; end if;   -- not set, or cleared: nobody said anything about placement
  if not exists (select 1 from public.nex_class_sessions s where s.id = new.session_id and s.kind <> 'renewal') then return new; end if;
  want := public.nex_plc_of(new.placement_plan);
  perform set_config('nex.plc_sync', 'on', true);
  perform set_config('nex.plc_back', 'on', true);   -- this flag is the answer: "documents are back" (nex_plc_back_on) must not write Yes on a booking because of it (it turned Done into Yes)
  update public.nex_payment_queue q set placement_status = want
   where q.placement_status is distinct from want
     and q.enrolment_id in (select e.id from public.nex_enrolments e
                             where e.deleted_at is null
                               and ((new.enrolment_id is not null and e.id = new.enrolment_id)
                                 or (new.enrolment_id is null and e.student_id = new.student_id)));
  perform set_config('nex.plc_sync', 'off', true);
  perform set_config('nex.plc_back', was_back, true);
  if want = 'plc_interested' and was_back <> 'on' then delete from public.nex_placement_doc_mail where booking_id = new.id and status = 'skipped'; end if;   -- set to Yes again: a skipped email comes back, as before
  -- the student's own status too: someone who has not paid has no queue row to pass it on. Only the booking's enrolment, or the student's one live enrolment; a refused write never stops a booking.
  begin
    update public.nex_enrolments e set placement_status = want
     where e.deleted_at is null and e.placement_status is distinct from want and e.student_id = new.student_id
       and (e.id = new.enrolment_id or (new.enrolment_id is null and (select count(*) from public.nex_enrolments x where x.student_id = new.student_id and x.deleted_at is null) = 1));
  exception when others then null;
  end;
  return new;
end $function$;

create or replace function public.nex_plc_on_queue_insert()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare pp text; cur text; sid uuid;   -- placement-flag-blank.sql
begin
  if new.placement_status is not null or new.enrolment_id is null then return new; end if;
  select e.student_id, e.placement_status into sid, cur from public.nex_enrolments e where e.id = new.enrolment_id;
  if cur is not null then new.placement_status := cur; return new; end if;
  select b.placement_plan into pp
    from public.nex_class_bookings b join public.nex_class_sessions s on s.id = b.session_id and s.kind <> 'renewal'
   where b.status not in ('no_show','cancelled','rescheduled') and b.placement_plan is not null
     and (b.enrolment_id = new.enrolment_id or (b.enrolment_id is null and b.student_id = sid))
   order by b.created_at desc limit 1;
  if pp is not null then new.placement_status := public.nex_plc_of(pp); end if;
  return new;
end $function$;
commit;
-- To undo: the two bodies in the rollback part of scripts/sql/placement-status-enrolment-step4-switch.sql are the ones that were live before this.
