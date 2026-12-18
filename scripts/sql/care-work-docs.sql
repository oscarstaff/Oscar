-- care-work-docs.sql · Yatra · the reference letter and payslips on the aged care course list are needed only from students
-- who have worked in aged care or disability care.
--
-- Safe to run more than once. Adds nothing that the current app reads, so it can go in before or after the app change.
--
-- 1. nex_enrolments.care_work: has this student worked in aged care or disability care?
--      null  = not asked yet (the default; every enrolment starts here)
--      true  = yes: the care work documents are needed
--      false = no: the care work documents are not needed and are not shown
--    It is on the enrolment, next to Placement status and Class needed, so each course keeps its own answer.
alter table public.nex_enrolments add column if not exists care_work boolean;
comment on column public.nex_enrolments.care_work is
  'Worked in aged care or disability care? null = not asked yet, true = yes (care work documents needed), false = no (not needed). Set on New lead and on the enrolment''s document list.';

-- 2. nex_doc_types.only_if: a document that is needed only in one case. The one case so far is 'care_work'
--    (needed only when the enrolment's care_work is true). null = always needed, as before.
alter table public.nex_doc_types add column if not exists only_if text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'nex_doc_types_only_if_chk') then
    alter table public.nex_doc_types add constraint nex_doc_types_only_if_chk check (only_if is null or only_if in ('care_work'));
  end if;
end $$;
comment on column public.nex_doc_types.only_if is
  'null = always needed. care_work = needed only when the enrolment''s care_work is true.';

-- 3. On the aged care list (group 'care') the reference letter and payslips become care work documents.
--    The childcare, medication, placement and RPL lists keep them as always needed: those courses require them.
update public.nex_doc_types
   set only_if = 'care_work'
 where group_key = 'care'
   and only_if is null
   and lower(trim(name)) in ('reference letter', 'payslips');

notify pgrst, 'reload schema';

-- Check: expect two rows (Reference letter and Payslips, group care), both care_work. Fewer means a name on the live list is different.
-- select id, group_key, name, note, only_if from public.nex_doc_types where only_if is not null;

-- To undo:
-- alter table public.nex_doc_types drop constraint if exists nex_doc_types_only_if_chk;
-- alter table public.nex_doc_types drop column if exists only_if;
-- alter table public.nex_enrolments drop column if exists care_work;
