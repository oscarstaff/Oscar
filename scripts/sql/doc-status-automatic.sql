-- WAITING (30 Dec 2026): the Processed part of nex_doc_taken_away below, and the nex_enrol_docs_processed change in shared-status-1-logic.sql, are NOT on the live project yet. Run the two together.
-- APPLIED to the live project 26 Dec 2026. Asked by Sanny 26 Dec 2026: Docs completed and Incomplete docs set themselves. Run it after nex-send-followup is redeployed.
-- 1. The last document the course needs is marked received: Checklist sent or Incomplete docs becomes Docs completed. Paid or not. What follows is what a press on Docs completed always did:
--    not paid = payment follow-ups, paid = the follow-ups close, and an application already Processed moves the enrolment to Processed (nex_enrol_docs_processed).
-- 2. A needed document is unticked or marked as a problem: Docs completed becomes Incomplete docs. Only when a staff member does it: the USI check (nex_usi_sync) also does this by itself.
--    30 Dec 2026 (Sanny): Processed goes back to Incomplete docs too, when the document taken away was the only one missing, so all of them were in a moment ago. The last tick can move someone to Docs completed and
--    straight on to Processed, and a tick taken back then left them at Processed. A Processed person who already had others missing stays (thousands of older records). When it comes back in they are at Docs completed, and go on to Processed as before if a confirmed payment of theirs is already processed and they have paid $200.
-- 3. Worked in care: Yes with a payslip or reference letter missing = Incomplete docs; No (or not asked) with everything else in = Docs completed. Not asked yet does not hold it back.
-- Never touched: an empty status, Hold, Processed (except as in 2) and everything after it, and placement documents. Staff can still pick a status by hand, and it stays until the next document is changed.
-- Nobody is moved when this file runs: that is doc-status-automatic-once.sql.
-- ROLLBACK: drop trigger t_docs_all_in on public.nex_enrolment_docs; drop trigger t_doc_taken_away on public.nex_enrolment_docs; drop trigger t_doc_problem_back on public.nex_doc_problems;
--           drop trigger t_care_work_docs on public.nex_enrolments; drop trigger t_fu_back_to_docs on public.nex_enrolments;
--           drop function public.nex_docs_all_in(); drop function public.nex_doc_taken_away(); drop function public.nex_care_work_docs(); drop function public.nex_fu_back_to_docs(); drop function public.nex_docs_missing(uuid, boolean);

-- how many documents the course still needs (p_care: only the ones for people who worked in care). null = the course has no document list.
create or replace function public.nex_docs_missing(p_enrolment uuid, p_care boolean)
returns bigint language sql stable security definer set search_path to 'public', 'pg_temp'
as $fn$
  select case when count(*) = 0 then null else count(*) filter (where (t.only_if is null and not p_care or t.only_if = 'care_work' and e.care_work is true)
           and not exists (select 1 from public.nex_enrolment_docs d where d.enrolment_id = e.id and d.doc_type_id = t.id)) end
    from public.nex_enrolments e join public.nex_qualifications q on q.id = e.qualification_id join public.nex_doc_types t on t.group_key = q.doc_group and t.active
   where e.id = p_enrolment;
$fn$;
revoke all on function public.nex_docs_missing(uuid, boolean) from public, anon, authenticated;

create or replace function public.nex_docs_all_in()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $fn$
begin
  if not exists (select 1 from public.nex_enrolments e join public.nex_qualifications q on q.id = e.qualification_id join public.nex_doc_types t on t.group_key = q.doc_group and t.active
                  where e.id = new.enrolment_id and t.id = new.doc_type_id and e.deleted_at is null and e.stage in ('checklist_sent', 'incomplete_docs')) then return null; end if;
  perform 1 from public.nex_enrolments where id = new.enrolment_id for update;   -- two people marking the last two documents at once: the second one sees the first one's
  if public.nex_docs_missing(new.enrolment_id, false) = 0 then
    begin
      update public.nex_enrolments set stage = 'docs_completed' where id = new.enrolment_id and deleted_at is null and stage in ('checklist_sent', 'incomplete_docs');
    exception when others then
      if coalesce(auth.role(), '') not in ('', 'service_role') then raise; end if;   -- the form or the USI check ticking by itself: the tick is never lost because the status could not move
    end;
  end if;
  return null;
end $fn$;
revoke all on function public.nex_docs_all_in() from public, anon, authenticated;
drop trigger if exists t_docs_all_in on public.nex_enrolment_docs;
create trigger t_docs_all_in after insert on public.nex_enrolment_docs for each row execute function public.nex_docs_all_in();

create or replace function public.nex_doc_taken_away()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $fn$
declare r record;
begin
  if coalesce(auth.role(), '') in ('', 'service_role') then return null; end if;   -- only a staff member's own press: the USI check (nex_usi_sync) also takes ticks away and marks problems by itself
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  update public.nex_enrolments e set stage = 'incomplete_docs'
    from public.nex_doc_types t, public.nex_qualifications q
   where e.id = r.enrolment_id and e.deleted_at is null and (e.stage = 'docs_completed' or (tg_op = 'DELETE' and e.stage = 'processed' and public.nex_docs_missing(e.id, false) = 1))
     and t.id = r.doc_type_id and t.active and q.id = e.qualification_id and t.group_key = q.doc_group
     and (t.only_if is null or (t.only_if = 'care_work' and e.care_work is true));
  return null;
end $fn$;
revoke all on function public.nex_doc_taken_away() from public, anon, authenticated;
drop trigger if exists t_doc_taken_away on public.nex_enrolment_docs;
create trigger t_doc_taken_away after delete on public.nex_enrolment_docs for each row execute function public.nex_doc_taken_away();
drop trigger if exists t_doc_problem_back on public.nex_doc_problems;
create trigger t_doc_problem_back after insert on public.nex_doc_problems for each row execute function public.nex_doc_taken_away();

create or replace function public.nex_care_work_docs()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $fn$
begin
  if coalesce(auth.role(), '') in ('', 'service_role') or new.deleted_at is not null then return null; end if;
  if new.care_work is true and new.stage = 'docs_completed' and public.nex_docs_missing(new.id, true) > 0 then
    update public.nex_enrolments set stage = 'incomplete_docs' where id = new.id and stage = 'docs_completed';
  elsif new.care_work is not true and new.stage in ('checklist_sent', 'incomplete_docs') and public.nex_docs_missing(new.id, false) = 0 then
    update public.nex_enrolments set stage = 'docs_completed' where id = new.id and stage in ('checklist_sent', 'incomplete_docs');
  end if;
  return null;
end $fn$;
revoke all on function public.nex_care_work_docs() from public, anon, authenticated;
drop trigger if exists t_care_work_docs on public.nex_enrolments;
create trigger t_care_work_docs after update of care_work on public.nex_enrolments for each row when (old.care_work is distinct from new.care_work) execute function public.nex_care_work_docs();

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
