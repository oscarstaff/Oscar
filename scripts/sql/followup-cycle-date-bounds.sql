-- APPLIED to the live project on 14 Dec 2026, 21:00 Sydney, with Sanny's go-ahead. Kept here as the record of what ran. Safe to run again; one transaction.
-- Verified after running: the guard line is in the live function, it is still SECURITY DEFINER with a fixed search_path, one trigger uses it, and only postgres and service_role may execute it.
-- WHAT IT DOES: security review fix. Any staff member who can edit an enrolment could set its date far in the future (e.g. 2099) and so close a lead's open
--   follow-ups and start new ones due decades away. The new-cycle trigger now ignores an enrolment date later than tomorrow (Sydney). Nothing else changes.
-- ROLLBACK: run followup-cycle-untouched-shift.sql again (it puts this function's previous body back).
-- VERIFY (read only): select prosrc like '%+ 1%then return null%' from pg_proc where proname = 'nex_enrolment_new_cycle';   -- true
begin;
do $$ begin
  if (now() at time zone 'Australia/Sydney')::time between time '08:00' and time '19:30' then raise exception 'Not now: run this between 19:30 and 8:00 Sydney time.'; end if;
end $$;

create or replace function public.nex_enrolment_new_cycle()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $fn$
declare cur smallint; base date; asg text; who text := public.current_staff_name(); s int;
begin
  if new.deleted_at is not null or new.enrolled_on is null or new.student_id is null then return null; end if;
  if tg_op = 'UPDATE' and new.enrolled_on is not distinct from old.enrolled_on then return null; end if;
  if new.enrolled_on > (now() at time zone 'Australia/Sydney')::date + 1 then return null; end if;   -- ignore far-future dates
  if not coalesce(public.nex_lead_open(new.student_id), false) then return null; end if;
  select max(cycle) into cur from public.nex_followups where student_id = new.student_id and kind = 'lead_cycle';
  if cur is null then return null; end if;
  select (due_at at time zone 'Australia/Sydney')::date - 2 into base from public.nex_followups where student_id = new.student_id and kind = 'lead_cycle' and cycle = cur and step = 1;
  if base is null then select first_contact_on into base from public.nex_students where id = new.student_id; end if;
  if base is not null and new.enrolled_on <= base then return null; end if;
  -- nothing in this cycle has been worked yet: move its steps to the new date instead of starting another cycle
  if not exists (select 1 from public.nex_followups where student_id = new.student_id and kind = 'lead_cycle' and cycle = cur and done_at is not null) then
    update public.nex_followups set due_at = ((new.enrolled_on + step * 2)::timestamp + time '09:00') at time zone 'Australia/Sydney'
     where student_id = new.student_id and kind = 'lead_cycle' and cycle = cur and done_at is null and step between 1 and 3;
    return null;
  end if;
  select assigned_to into asg from public.nex_followups where student_id = new.student_id and kind = 'lead_cycle' and cycle = cur and assigned_to is not null order by step limit 1;
  update public.nex_followups set done_at = now(), done_by = 'Nex (new enrolment date)' where student_id = new.student_id and kind = 'lead_cycle' and cycle = cur and done_at is null;
  for s in 1..3 loop
    insert into public.nex_followups (student_id, due_at, note, assigned_to, kind, step, cycle, created_by)
    values (new.student_id, ((new.enrolled_on + s * 2)::timestamp + time '09:00') at time zone 'Australia/Sydney',
            (case s when 1 then '1st' when 2 then '2nd' else '3rd' end) || ' follow-up', asg, 'lead_cycle', s, cur + 1, coalesce(who, 'Nex'))
    on conflict (student_id, cycle, step) where kind = 'lead_cycle' do nothing;
  end loop;
  return null;
end $fn$;
revoke all on function public.nex_enrolment_new_cycle() from public, anon, authenticated;
commit;
