-- APPLIED to the live project on 30 Dec 2026 (practice run first). Safe to run again. One transaction. Without it the page only leaves the button out.
-- WHAT IT DOES (Sanny, 30 Dec 2026): the name warning on a person's page ("Part of the name is missing", "The name does not match the enrolment form") gets a "Checked ID, name is right" button, for when the FORM is wrong.
--   One row per person: the name on the form, the name in Yatra, who checked and when. The page hides the warning only while BOTH are still the same, so it comes back when either changes.
-- SECURITY: staff read it (nex_open and the opening-hours lock, like the rest of Yatra). Nobody writes it directly: nex_name_ok() writes who and when itself, and refuses when the name on screen is not the name in Yatra now.
-- ROLLBACK: drop function public.nex_name_ok(uuid, text, text); drop table public.nex_name_checks;
begin;
set local lock_timeout = '5s';
create table if not exists public.nex_name_checks (
  student_id uuid primary key references public.nex_students(id) on delete cascade,
  said text not null check (char_length(said) between 1 and 300), ours text not null check (char_length(ours) between 1 and 300), checked_by text not null, checked_at timestamptz not null default now());
alter table public.nex_name_checks enable row level security;
revoke all on public.nex_name_checks from anon, authenticated;
grant select on public.nex_name_checks to authenticated;
drop policy if exists nex_name_checks_sel on public.nex_name_checks; create policy nex_name_checks_sel on public.nex_name_checks for select to authenticated using ((select public.nex_open()));
drop policy if exists yatra_lock_hours on public.nex_name_checks; create policy yatra_lock_hours on public.nex_name_checks as restrictive for all to authenticated using ((select public.yatra_lock_ok())) with check ((select public.yatra_lock_ok()));
create or replace function public.nex_name_ok(p_student uuid, p_said text, p_ours text) returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare who text := public.current_staff_name(); n text; r public.nex_name_checks; s text := btrim(coalesce(p_said, '')); o text := btrim(coalesce(p_ours, ''));
begin
  if not coalesce(public.yatra_lock_ok(), false) then raise exception 'Yatra is closed.' using errcode = '42501'; end if;
  if coalesce(btrim(who), '') = '' or not coalesce(public.nex_open(), false) or not coalesce(public.nex_can_act(), false) then raise exception 'You cannot change this right now.' using errcode = '42501'; end if;
  if s = '' or char_length(s) > 300 then raise exception 'There is no name on the form to check.'; end if;
  select concat_ws(' ', first_name, last_name) into n from public.nex_students where id = p_student and deleted_at is null for share;
  if not found then raise exception 'That person is not in Yatra any more.'; end if;
  if o = '' or btrim(regexp_replace(n, '\s+', ' ', 'g')) is distinct from btrim(regexp_replace(o, '\s+', ' ', 'g')) then raise exception 'The name in Yatra has changed since you opened this page. Refresh the page and check it again.'; end if;
  insert into public.nex_name_checks as c (student_id, said, ours, checked_by) values (p_student, s, o, who)
    on conflict (student_id) do update set said = excluded.said, ours = excluded.ours, checked_by = excluded.checked_by, checked_at = now() returning * into r;
  return to_jsonb(r);
end $$;
revoke all on function public.nex_name_ok(uuid, text, text) from public, anon; grant execute on function public.nex_name_ok(uuid, text, text) to authenticated;
commit;
