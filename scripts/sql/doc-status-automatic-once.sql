-- APPLIED to the live project 26 Dec 2026. Run once, straight after doc-status-automatic.sql: the enrolments at Checklist sent or Incomplete docs with every needed document already in go to Docs completed.
-- ROLLBACK: update public.nex_enrolments e set stage = b.stage from public.zz_doc_status_bak_20261226 b where b.id = e.id and e.stage = 'docs_completed';
create table public.zz_doc_status_bak_20261226 as
  select e.id, e.stage from public.nex_enrolments e join public.nex_students s on s.id = e.student_id and s.deleted_at is null
   where e.deleted_at is null and e.stage in ('checklist_sent', 'incomplete_docs') and public.nex_docs_missing(e.id, false) = 0;
alter table public.zz_doc_status_bak_20261226 enable row level security;
revoke all on public.zz_doc_status_bak_20261226 from public, anon, authenticated;
update public.nex_enrolments e set stage = 'docs_completed' from public.zz_doc_status_bak_20261226 b where b.id = e.id and e.stage = b.stage;
