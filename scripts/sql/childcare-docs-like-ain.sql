-- APPLIED 28 Dec 2026 with Sanny's go-ahead. Safe to run again. One transaction.
-- WHAT IT DOES (Sanny, 28 Dec 2026): the childcare course asks for the same documents as the AIN courses, plus payslips and a reference letter from childcare. It was 19 documents, it is now 9 with the enrolment form.
--   Documents that match are renamed, not replaced, so what staff already marked as received stays. Passport and Visa copy are new. The other 12 are switched off (active = false): kept, with their history, but no longer asked for.
--   The two childcare papers are always needed. The aged care question ("Has worked in aged care?") is not part of this list.
--   "USI number" now has the AIN name, so the USI check (usi-check.sql) covers childcare too.
-- No enrolment, status, received document or email is changed by this file.
-- ROLLBACK: set active = true on the childcare rows, the old names back (100 point ID, Resume, Reference letter, Payslip, Previous qualifications (all certificates and transcripts), USI), and Passport and Visa copy to active = false.
begin;
set local lock_timeout = '5s';
do $$ declare n int; begin
  if exists (select 1 from public.nex_doc_types where group_key = 'childcare' and name = 'Payslips from working in childcare') then return; end if;   -- run before
  if (select count(*) from public.nex_doc_types where group_key = 'childcare' and active) <> 19 then raise exception 'The childcare list is not the one this file was written from. Nothing was changed.'; end if;
  update public.nex_doc_types t set active = false where t.group_key = 'childcare' and t.name in ('Employer letter', 'Job contract letter', 'First aid certificate', 'Working with children check', 'Job description or responsibilities', 'Analysis and report of 5 children',
    'Staff roster documentation', 'Identify and respond to children and young people at risk', 'Outdoor and indoor event or activity report or worksheet', 'Logbook', 'Children food preparation and meal plan documents', 'Working as a team paperwork');
  get diagnostics n = row_count; if n <> 12 then raise exception 'expected 12 to switch off, got %', n; end if;
  update public.nex_doc_types t set name = x.new, note = x.note, position = x.pos
    from (values ('100 point ID', 'One Australian ID', 'Bank card with the CVC covered, driver licence or photo card', 2),
                 ('Previous qualifications (all certificates and transcripts)', 'Most recent academic certificate', 'Onshore or offshore', 4),
                 ('Resume', 'Most recent resume', 'Word file', 6), ('USI', 'USI number', 'Create or retrieve at usi.gov.au', 7),
                 ('Reference letter', 'Reference letter from childcare', 'From where they work or have worked in childcare', 8),
                 ('Payslip', 'Payslips from working in childcare', null, 9)) x(old, new, note, pos)
   where t.group_key = 'childcare' and t.name = x.old;
  get diagnostics n = row_count; if n <> 6 then raise exception 'expected 6 to rename, got %', n; end if;
  insert into public.nex_doc_types (group_key, name, note, position, active) select 'childcare', c.name, c.note, c.position, true from public.nex_doc_types c where c.group_key = 'care' and c.active and c.name in ('Passport', 'Visa copy');
  get diagnostics n = row_count; if n <> 2 then raise exception 'expected 2 to add, got %', n; end if;
end $$;
commit;
