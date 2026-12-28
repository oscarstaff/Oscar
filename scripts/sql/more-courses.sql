-- APPLIED to the live project on 28 Dec 2026 (practice run first). Safe to run again. One transaction. Run after trade-courses.sql.
-- WHAT IT DOES (Sanny, 28 Dec 2026): adds barbering, hairdressing and the other courses found in the team's own emails, with the checklists the team sends for them. No fee is set. No enrolment is changed.
--   Same list as another course: Painting and Tiling (roofing), Certificate IV in Mental Health and Leisure and Health (mentalhealth), Diploma of Building and Construction (building), Diploma of Hospitality Management (kitchen).
-- ROLLBACK: set the new courses to active = false.
begin;
set local lock_timeout = '5s';
do $$ declare n int; begin
  if exists (select 1 from public.nex_qualifications where code = 'SHB30516') then return; end if;   -- run before
  if (select count(distinct group_key) from public.nex_doc_types where group_key in ('roofing', 'mentalhealth', 'building', 'kitchen') and active) <> 4 then raise exception 'Run trade-courses.sql first. Nothing was changed.'; end if;
  insert into public.nex_qualifications (code, name, doc_group, position, active) values
    ('SHB30516', 'Certificate III in Barbering', 'hair', 30, true), ('SHB30416', 'Certificate III in Hairdressing', 'hair', 31, true), ('CPC30620', 'Certificate III in Painting and Decorating', 'roofing', 32, true),
    ('CPC31320', 'Certificate III in Wall and Floor Tiling', 'roofing', 33, true), ('MSF30422', 'Certificate III in Glass and Glazing', 'glazing', 34, true), ('CPC50320', 'Diploma of Building and Construction (Management)', 'building', 35, true),
    ('HLT52021', 'Diploma of Remedial Massage', 'massage', 36, true), ('CHC43315', 'Certificate IV in Mental Health', 'mentalhealth', 37, true), ('CHC43415', 'Certificate IV in Leisure and Health', 'mentalhealth', 38, true),
    ('SIT50422', 'Diploma of Hospitality Management', 'kitchen', 39, true), ('TAE40122', 'Certificate IV in Training and Assessment', 'training', 40, true), ('CPP41419', 'Certificate IV in Real Estate Practice', 'realestate', 41, true);
  insert into public.nex_doc_types (group_key, name, note, position, only_if, active)
  select g, d.name, d.note, d.pos, d.only_if, true from (values
    ('{hair,glazing,massage,training,realestate}'::text[], 0, 'Enrolment form', 'The student''s Google Form. Ticks itself when they submit it', null), ('{hair,glazing,massage,training,realestate}', 1, 'Passport', null, null),
    ('{glazing}', 2, 'White card', null, null), ('{hair,glazing,realestate}', 3, '100 point IDs', 'For non-Australian residents', null), ('{massage,training}', 3, 'One Australian ID', 'Bank card with the CVC covered, driver licence or photo card', null),
    ('{hair,glazing,massage,training,realestate}', 4, 'Visa copy', 'Old visa as well as current', null), ('{hair,glazing,massage,training,realestate}', 5, 'Academic certificate', 'Onshore or offshore', null),
    ('{hair,glazing,massage,training,realestate}', 7, 'Most recent resume', 'Word file', null), ('{hair,glazing,massage,realestate}', 8, 'Reference letters', 'Current and previous, from the same kind of work', null), ('{training}', 8, 'Reference letter', null, null),
    ('{hair,glazing,massage,training,realestate}', 12, 'USI number', 'Create or retrieve at usi.gov.au', null), ('{massage}', 13, 'First aid certificate', null, null),
    ('{hair}', 14, 'Working videos', '10 to 12, face must be visible', null), ('{hair}', 15, 'Working photos', '10 to 12, face must be visible', null), ('{glazing}', 14, 'Working videos', '13 to 17, face must be visible', null), ('{glazing}', 15, 'Working photos', '10 to 15, face must be visible', null),
    ('{massage}', 14, 'Working videos', '5 to 10, face must be visible', null), ('{massage}', 15, 'Working photos', '5 to 10, face must be visible', null),
    ('{hair,glazing}', 16, 'Payslips', '1 to 3', null), ('{training}', 16, 'Payslips', '2 to 3', null), ('{massage,realestate}', 16, 'Payslips', null, 'optional'),
    ('{massage}', 17, 'CPR certificate', null, 'optional'), ('{massage}', 18, 'Previous massage or health training certificates', null, 'optional')
  ) d(gs, pos, name, note, only_if) cross join unnest(d.gs) g;
  get diagnostics n = row_count; if n <> 55 then raise exception 'expected 55 documents, got %', n; end if;
end $$;
commit;
