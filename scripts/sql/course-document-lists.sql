-- APPLIED to the live project on 28 Dec 2026 (practice run first). Safe to run again. One transaction.
-- WHAT IT DOES (Sanny, 28 Dec 2026, from the team's own checklists): Building, Baking, Cookery and Kitchen Management each get their own document list. They shared one ('rpl_other').
--   'rpl_other' becomes 'cookery' in place, so what is already received on Cookery enrolments stays. The other three are new lists (nothing had been ticked on them).
--   only_if = 'optional': asked for in the enrolment email ("if you have them"), shown on the list, never counted as missing and never holds up Documents completed. nex_docs_missing already counts only only_if null (and care work said Yes).
-- No enrolment, status or received document is changed.
-- ROLLBACK: set the four courses' doc_group and the 'cookery' rows' group_key back to 'rpl_other', and the 'building', 'baking' and 'kitchen' rows to active = false.
begin;
set local lock_timeout = '5s';
alter table public.nex_doc_types drop constraint if exists nex_doc_types_only_if_chk;
alter table public.nex_doc_types add constraint nex_doc_types_only_if_chk check (only_if is null or only_if in ('care_work', 'optional'));
do $$ declare n int; begin
  if exists (select 1 from public.nex_doc_types where group_key = 'cookery') then return; end if;   -- run before
  if (select count(*) from public.nex_doc_types where group_key = 'rpl_other' and active) <> 11 then raise exception 'The shared list is not the one this file was written from. Nothing was changed.'; end if;
  insert into public.nex_doc_types (group_key, name, note, position, only_if, active)
  select g.k, d.name, d.note, d.pos, d.only_if, true
    from (values ('building'), ('baking'), ('kitchen')) g(k)
    join (values
      ('all', 0, 'Enrolment form', 'The student''s Google Form. Ticks itself when they submit it', null),
      ('all', 1, 'Passport', null, null),
      ('building', 2, 'White card', null, null),
      ('building', 3, '100 point IDs', 'For non-Australian residents', null), ('baking', 3, '100 point IDs', 'For non-Australian residents', null),
      ('kitchen', 3, 'Three more Australian IDs', 'Such as Medicare card, driver licence, proof of age card, Key Pass, bank card with the CVC covered, or a utility bill', null),
      ('building', 4, 'Visa copy', 'Old visa as well as current', null), ('baking', 4, 'Visa copy', 'Old visa as well as current', null), ('kitchen', 4, 'Visa copy', 'Old visa as well as current, if you are not an Australian citizen', null),
      ('building', 5, 'Academic certificate', 'Onshore or offshore', null), ('baking', 5, 'Academic certificate', 'Onshore or offshore', null), ('kitchen', 5, 'Academic certificate and transcript', 'Onshore or offshore', null),
      ('all', 6, 'Most recent resume', 'Word file', null),
      ('building', 7, 'Reference letters', 'Current and previous, from your building work', null), ('baking', 7, 'Reference letter', 'Current or previous', null), ('kitchen', 7, 'Reference letter', '2 signed letters, or 1 letter signed by 2 referees', null),
      ('all', 8, 'USI number', 'Create or retrieve at usi.gov.au', null),
      ('kitchen', 9, 'Job description', null, null),
      ('building', 11, 'Working videos', '2 to 5, face must be visible', null), ('baking', 11, 'Working videos', '10 to 15, face must be visible', null), ('kitchen', 11, 'Working videos', '5 to 10, up to 2 minutes each, face must be visible', null),
      ('building', 12, 'Working photos', '10 to 15, face must be visible', null), ('baking', 12, 'Working photos', '10 to 15, face must be visible', null), ('kitchen', 12, 'Working photos', '15 to 20, face must be visible', null),
      ('building', 13, 'Payslips', null, 'optional'), ('baking', 13, 'Payslips', '2 to 3, most recent preferred', null), ('kitchen', 13, 'Payslips', 'Last 4 weeks', null),
      ('kitchen', 14, 'Employment contract', null, 'optional'), ('kitchen', 15, 'Other certificates and transcripts', null, 'optional')
    ) d(g, pos, name, note, only_if) on d.g in ('all', g.k);
  get diagnostics n = row_count; if n <> 37 then raise exception 'expected 37 new rows, got %', n; end if;
  update public.nex_doc_types t set group_key = 'cookery', name = x.new, note = x.note, position = x.pos from (values
      ('Enrolment form', 'Enrolment form', 'The student''s Google Form. Ticks itself when they submit it', 0), ('Passport', 'Passport', null, 1),
      ('100 point IDs', 'Three more Australian IDs', 'Such as Medicare card, driver licence, proof of age card, Key Pass, bank card with the CVC covered, or a utility bill', 3),
      ('Visa copy', 'Visa copy', 'Old visa as well as current, if you are not an Australian citizen', 4), ('Academic certificate', 'Academic certificate and transcript', 'Onshore or offshore', 5),
      ('Most recent resume', 'Most recent resume', 'Word file', 6), ('Reference letter', 'Reference letter', '2 signed letters, or 1 letter signed by 2 referees', 7), ('USI number', 'USI number', 'Create or retrieve at usi.gov.au', 8),
      ('Working videos', 'Working videos', '5 to 10, up to 2 minutes each, face must be visible', 11), ('Working photos', 'Working photos', '15 to 20, face must be visible', 12), ('Payslips', 'Payslips', 'Last 4 weeks', 13)) x(old, new, note, pos)
   where t.group_key = 'rpl_other' and t.name = x.old;
  get diagnostics n = row_count; if n <> 11 then raise exception 'expected 11 to become Cookery, got %', n; end if;
  insert into public.nex_doc_types (group_key, name, note, position, only_if, active) values ('cookery', 'Job description', null, 9, null, true), ('cookery', 'Restaurant menu', null, 10, null, true),
      ('cookery', 'Employment contract', null, 14, 'optional', true), ('cookery', 'Other certificates and transcripts', null, 15, 'optional', true);
  update public.nex_qualifications q set doc_group = x.g from (values ('BUILD-CON', 'building'), ('BAKERY', 'baking'), ('CERT3 Cookery', 'cookery'), ('CERT4-KITCH', 'kitchen')) x(code, g) where q.code = x.code and q.doc_group = 'rpl_other';
  get diagnostics n = row_count; if n <> 4 then raise exception 'expected 4 courses, got %', n; end if;
  update public.nex_doc_types set note = 'From where you work or have worked in childcare' where group_key = 'childcare' and name = 'Reference letter from childcare';   -- students read this now
end $$;
commit;
