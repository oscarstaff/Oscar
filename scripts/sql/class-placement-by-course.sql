-- APPLIED to the live project on 29 Dec 2026 (212 enrolments changed, copy in zz_course_takes_bak). Safe to run again.
-- WHAT IT DOES (Sanny, 29 Dec 2026): the First Aid and CPR class, placement and logbook belong to Cert III and Cert IV in ageing and disability (with the AIN course) and childcare, where staff choose. Nobody else.
--   1. nex_course_takes(course): 'both' for the document groups care and childcare, 'class' for a First Aid or CPR course, 'none' for every other course. No course yet = 'both'. The same rule as courseTakes in pipeline/pl-ui.js: keep them in step.
--   2. A trigger on nex_enrolments: a new enrolment, or one whose course changes, on a 'none' course gets No class needed and placement No; on a 'class' course placement No. Moving to a 'both' course takes those two back to Full class and Not decided. Done is never overwritten.
--   3. The enrolments already on those courses, once. A copy of what they had is kept in zz_course_takes_bak (nobody but the project owner can read it; drop it from 5 Jan 2027).
-- Status, follow-ups, payments and class bookings are not touched.
-- ROLLBACK: drop trigger c_course_takes on public.nex_enrolments; drop function public.nex_course_takes_trg(); drop function public.nex_course_takes(uuid);
--   update public.nex_enrolments e set class_needed = b.class_needed, placement_status = b.placement_status from public.zz_course_takes_bak b where b.id = e.id;
create or replace function public.nex_course_takes(p_course uuid) returns text language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
  select coalesce((select case when q.doc_group in ('care', 'childcare') then 'both' when q.code in ('FACPR', 'CPR-RENEW', 'FACPR-MH-RENEW') then 'class' else 'none' end from public.nex_qualifications q where q.id = p_course), 'both') $function$;
revoke all on function public.nex_course_takes(uuid) from public, anon, authenticated;

create or replace function public.nex_course_takes_trg() returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare t text := public.nex_course_takes(new.qualification_id); was text;
begin
  if tg_op = 'UPDATE' then was := public.nex_course_takes(old.qualification_id); end if;
  if t = 'none' then new.class_needed := 'none';
  elsif was = 'none' and new.class_needed = 'none' and old.class_needed = 'none' then new.class_needed := 'full'; end if;
  if t <> 'both' then
    if new.placement_status is distinct from 'plc_done' then new.placement_status := 'confirmed_no_plc'; end if;
  elsif was <> 'both' and new.placement_status = 'confirmed_no_plc' and old.placement_status = 'confirmed_no_plc' then new.placement_status := null; end if;
  return new;
end $function$;
revoke all on function public.nex_course_takes_trg() from public, anon, authenticated;
drop trigger if exists c_course_takes on public.nex_enrolments;
create trigger c_course_takes before insert or update of qualification_id on public.nex_enrolments for each row execute function public.nex_course_takes_trg();

create table if not exists public.zz_course_takes_bak (id uuid primary key, class_needed text, placement_status text, saved_at timestamptz not null default now());
alter table public.zz_course_takes_bak enable row level security;
revoke all on public.zz_course_takes_bak from public, anon, authenticated;
with x as (select e.id, e.class_needed, e.placement_status, public.nex_course_takes(e.qualification_id) t from public.nex_enrolments e where e.deleted_at is null and e.qualification_id is not null)
insert into public.zz_course_takes_bak (id, class_needed, placement_status) select id, class_needed, placement_status from x
 where (t = 'none' and class_needed <> 'none') or (t <> 'both' and placement_status is distinct from 'confirmed_no_plc' and placement_status is distinct from 'plc_done') on conflict (id) do nothing;
update public.nex_enrolments e set class_needed = case when public.nex_course_takes(e.qualification_id) = 'none' then 'none' else e.class_needed end,
       placement_status = case when e.placement_status = 'plc_done' then e.placement_status else 'confirmed_no_plc' end
 where e.deleted_at is null and e.id in (select id from public.zz_course_takes_bak);
