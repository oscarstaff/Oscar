-- NOT APPLIED YET. Asked by Sanny 26 Dec 2026. Run it with (in either order) a redeploy of nex-send-followup.
-- 1. A course document taken away, or marked as a problem, moves an unpaid enrolment from Docs completed back to Incomplete docs, so the payment emails stop and the documents are asked for.
--    Only when someone takes a document away: most enrolments at Docs completed never had every document ticked, and those are left alone. A paid enrolment is not touched. Placement documents do not count.
-- 2. When an enrolment goes from Docs completed back to Checklist sent or Incomplete docs, its open payment follow-ups become ordinary ones again.
-- ROLLBACK: drop trigger t_doc_taken_away on public.nex_enrolment_docs; drop trigger t_doc_problem_back on public.nex_doc_problems; drop trigger t_fu_back_to_docs on public.nex_enrolments;
--           drop function public.nex_doc_taken_away(); drop function public.nex_fu_back_to_docs();
create or replace function public.nex_doc_taken_away()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $fn$
declare r record;
begin
  if coalesce(auth.role(), '') in ('', 'service_role') then return null; end if;   -- only a staff member's own press: the USI check (nex_usi_sync) also takes ticks away and marks problems by itself
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  update public.nex_enrolments e set stage = 'incomplete_docs'
    from public.nex_doc_types t, public.nex_qualifications q
   where e.id = r.enrolment_id and e.deleted_at is null and e.stage = 'docs_completed'
     and t.id = r.doc_type_id and t.active and q.id = e.qualification_id and t.group_key = q.doc_group
     and (t.only_if is null or (t.only_if = 'care_work' and e.care_work is true))
     and not public.nex_enrol_paid_stop(e.id);
  return null;
end $fn$;
revoke all on function public.nex_doc_taken_away() from public, anon, authenticated;
drop trigger if exists t_doc_taken_away on public.nex_enrolment_docs;
create trigger t_doc_taken_away after delete on public.nex_enrolment_docs for each row execute function public.nex_doc_taken_away();
drop trigger if exists t_doc_problem_back on public.nex_doc_problems;
create trigger t_doc_problem_back after insert on public.nex_doc_problems for each row execute function public.nex_doc_taken_away();

create or replace function public.nex_fu_back_to_docs()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $fn$
begin
  update public.nex_followups set note = regexp_replace(regexp_replace(note, 'follow-up: Payment - ', 'follow-up: '), 'follow-up: Payment', 'follow-up')
   where enrolment_id = new.id and kind = 'lead_cycle' and done_at is null and position('follow-up: Payment' in coalesce(note, '')) > 0;
  return null;
end $fn$;
revoke all on function public.nex_fu_back_to_docs() from public, anon, authenticated;
drop trigger if exists t_fu_back_to_docs on public.nex_enrolments;
create trigger t_fu_back_to_docs after update of stage on public.nex_enrolments for each row
  when (old.stage = 'docs_completed' and new.stage in ('checklist_sent', 'incomplete_docs')) execute function public.nex_fu_back_to_docs();
