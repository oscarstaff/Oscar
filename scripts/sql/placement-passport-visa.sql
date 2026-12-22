-- NOT APPLIED. Needs Sanny's go-ahead. One transaction, safe to run again. Run it before v302 goes live.
-- Passport and Visa copy are collected by Enrolment, not by Placement (Sanny, 22 Dec 2026).
--   They leave the placement document list, so they no longer hold up a placement or its 3-week wait. The database rule, the ready list and the batch check all read
--   active placement documents only, so nothing else changes. Yatra shows the two from the enrolment checklist, to look at only.
--   A passport or visa ticked only on the placement list is first copied to the enrolment checklist, with the same date and name, so nobody is asked for it twice.
-- Not deleted: the old placement ticks stay in nex_enrolment_docs.
begin;
insert into public.nex_enrolment_docs (enrolment_id, doc_type_id, received_on, created_by, created_at)
select d.enrolment_id, ct.id, d.received_on, d.created_by, d.created_at
  from public.nex_enrolment_docs d
  join public.nex_doc_types pt on pt.id = d.doc_type_id and pt.group_key = 'placement' and pt.name in ('Passport', 'Visa copy') and pt.active   -- active: a second run copies nothing, so a tick staff removed since stays removed
  join public.nex_enrolments e on e.id = d.enrolment_id
  join public.nex_qualifications q on q.id = e.qualification_id
  join public.nex_doc_types ct on ct.group_key = q.doc_group and ct.name = pt.name and ct.active
 where not exists (select 1 from public.nex_doc_problems p where p.enrolment_id = d.enrolment_id and p.doc_type_id = ct.id)
on conflict (enrolment_id, doc_type_id) do nothing;
update public.nex_doc_types set active = false where group_key = 'placement' and name in ('Passport', 'Visa copy') and active;
commit;
-- To undo: update public.nex_doc_types set active = true where group_key = 'placement' and name in ('Passport', 'Visa copy');
