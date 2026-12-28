-- APPLIED to the live project on 28 Dec 2026 (practice run first). Safe to run again. One transaction.
-- WHAT IT DOES (Sanny, 28 Dec 2026): the "Check the course" warning on a person's page gets a "Checked, it's correct" button. One row per person: what their form said, which courses they had, who checked and when.
--   The page hides the warning only while BOTH are still the same, so it comes back when they send a form with another course, or when their course in Yatra changes.
-- SECURITY: staff read it (nex_open and the opening-hours lock, like the rest of Yatra). Nobody writes it directly: nex_course_ok() writes who and when itself and works out the courses itself.
-- ROLLBACK: drop function public.nex_course_ok(uuid, text); drop table public.nex_course_checks;
begin;
set local lock_timeout = '5s';
create table if not exists public.nex_course_checks (
  student_id uuid primary key references public.nex_students(id) on delete cascade,
  said text not null check (char_length(said) between 1 and 300), ours text not null, checked_by text not null, checked_at timestamptz not null default now());
alter table public.nex_course_checks enable row level security;
revoke all on public.nex_course_checks from anon, authenticated;
grant select on public.nex_course_checks to authenticated;
drop policy if exists nex_course_checks_sel on public.nex_course_checks; create policy nex_course_checks_sel on public.nex_course_checks for select to authenticated using ((select public.nex_open()));
drop policy if exists yatra_lock_hours on public.nex_course_checks; create policy yatra_lock_hours on public.nex_course_checks as restrictive for all to authenticated using ((select public.yatra_lock_ok())) with check ((select public.yatra_lock_ok()));
create or replace function public.nex_course_ok(p_student uuid, p_said text) returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare who text := public.current_staff_name(); o text; r public.nex_course_checks; s text := btrim(coalesce(p_said, ''));
begin
  if not coalesce(public.yatra_lock_ok(), false) then raise exception 'Yatra is closed.' using errcode = '42501'; end if;
  if coalesce(btrim(who), '') = '' or not coalesce(public.nex_open(), false) or not coalesce(public.nex_can_act(), false) then raise exception 'You cannot change this right now.' using errcode = '42501'; end if;
  if s = '' or char_length(s) > 300 then raise exception 'There is no course on the form to check.'; end if;
  if not exists (select 1 from public.nex_students where id = p_student and deleted_at is null) then raise exception 'That person is not in Yatra any more.'; end if;
  select string_agg(q, ',' order by q collate "C") into o from (select distinct qualification_id::text q from public.nex_enrolments where student_id = p_student and deleted_at is null and qualification_id is not null) x;
  if o is null then raise exception 'Set their course first.'; end if;
  insert into public.nex_course_checks as c (student_id, said, ours, checked_by) values (p_student, s, o, who)
    on conflict (student_id) do update set said = excluded.said, ours = excluded.ours, checked_by = excluded.checked_by, checked_at = now() returning * into r;
  return to_jsonb(r);
end $$;
revoke all on function public.nex_course_ok(uuid, text) from public, anon; grant execute on function public.nex_course_ok(uuid, text) to authenticated;
commit;
