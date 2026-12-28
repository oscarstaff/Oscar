-- APPLIED to the live project on 28 Dec 2026 (practice run first). Safe to run again. One transaction.
-- Later on 28 Dec 2026 (Sanny): 18 months became 3 years for Certificate IV in Baking, the national entry rule.
-- WHAT IT DOES (Sanny, 28 Dec 2026): adds the courses the team has checklists for, each with its own document list, so the enrolment email asks for the right documents. Names are the national ones (training.gov.au) or the ones in the team's 2026 certificate sheet.
--   'Building and Construction' becomes 'Certificate IV in Building and Construction'. Carpentry and Bricklaying use the same list as it. No fee is set: hub admins set it in Yatra > Admin > Qualifications.
--   Bathroom Renovation is not here: there is no national certificate by that name.
-- No enrolment, fee or received document is changed. ROLLBACK: set the new courses to active = false, and rename BUILD-CON back.
begin;
set local lock_timeout = '5s';
do $$ declare n int; begin
  if exists (select 1 from public.nex_qualifications where code = 'CPC30220') then return; end if;   -- run before
  update public.nex_qualifications set name = 'Certificate IV in Building and Construction' where code = 'BUILD-CON' and name = 'Building and Construction' and doc_group = 'building';
  get diagnostics n = row_count; if n <> 1 then raise exception 'Building and Construction is not as expected. Nothing was changed.'; end if;
  insert into public.nex_qualifications (code, name, doc_group, position, active) values
    ('CPC30220', 'Certificate III in Carpentry', 'building', 16, true), ('CPC33020', 'Certificate III in Bricklaying and Blocklaying', 'building', 17, true), ('CPC32620', 'Certificate III in Roof Plumbing', 'roofing', 18, true),
    ('AHC30921', 'Certificate III in Landscape Construction', 'landscaping', 19, true), ('UEE32225', 'Certificate III in Air Conditioning and Refrigeration', 'aircon', 20, true),
    ('AUR30620', 'Certificate III in Light Vehicle Mechanical Technology', 'automotive', 21, true), ('MEM30219', 'Certificate III in Engineering - Mechanical Trade', 'mechanical', 22, true),
    ('FBP40221', 'Certificate IV in Baking', 'baking4', 23, true), ('CPP20218', 'Certificate II in Security Operations', 'security', 24, true), ('CPP31318', 'Certificate III in Security Operations', 'security', 25, true),
    ('SHB30121', 'Certificate III in Beauty Services', 'beauty', 26, true), ('SHB40121', 'Certificate IV in Beauty Therapy', 'beauty', 27, true),
    ('CHC53315', 'Diploma of Mental Health', 'mentalhealth', 28, true), ('CHC40421', 'Certificate IV in Youth Work', 'youthwork', 29, true);
  insert into public.nex_doc_types (group_key, name, note, position, only_if, active)
  select g, d.name, d.note, d.pos, d.only_if, true from (values
    ('{roofing,landscaping,aircon,automotive,mechanical,baking4,security,beauty,mentalhealth,youthwork}'::text[], 0, 'Enrolment form', 'The student''s Google Form. Ticks itself when they submit it', null),
    ('{roofing,landscaping,aircon,automotive,mechanical,baking4,security,beauty,mentalhealth,youthwork}', 1, 'Passport', null, null),
    ('{roofing,landscaping,aircon,security}', 2, 'White card', null, null),
    ('{roofing,aircon,automotive,baking4,security}', 3, '100 point IDs', 'For non-Australian residents', null),
    ('{landscaping,mechanical}', 3, 'Three more Australian IDs', 'Such as Medicare card, driver licence, proof of age card, Key Pass, bank card with the CVC covered, or a utility bill', null),
    ('{beauty}', 3, 'Two or three more Australian IDs', 'Such as Medicare card, driver licence, proof of age card, Key Pass, bank card with the CVC covered, or a utility bill', null),
    ('{mentalhealth,youthwork}', 3, 'One Australian ID', 'Bank card with the CVC covered, driver licence or photo card', null),
    ('{roofing,aircon,automotive,baking4,security,mentalhealth,youthwork}', 4, 'Visa copy', 'Old visa as well as current', null), ('{landscaping,mechanical,beauty}', 4, 'Visa copy', 'Old visa as well as current, if you are not an Australian citizen', null),
    ('{roofing,aircon,automotive,baking4,security,mentalhealth,youthwork}', 5, 'Academic certificate', 'Onshore or offshore', null), ('{landscaping,mechanical,beauty}', 5, 'Academic certificate and transcript', 'Onshore or offshore', null),
    ('{baking4}', 6, 'Certificate III in Baking, or proof of 3 years full time baking experience', null, null),
    ('{roofing,landscaping,aircon,automotive,mechanical,baking4,security,beauty,mentalhealth,youthwork}', 7, 'Most recent resume', 'Word file', null),
    ('{roofing,aircon,automotive,security}', 8, 'Reference letters', 'Current and previous, from the same kind of work', null), ('{landscaping,mechanical,beauty}', 8, 'Reference letter', '2 signed letters, or 1 letter signed by 2 referees', null),
    ('{baking4}', 8, 'Reference letter', 'Current or previous', null), ('{mentalhealth,youthwork}', 8, 'Reference letter', null, null),
    ('{aircon}', 9, 'Referee''s driver licence', null, null), ('{aircon}', 10, 'Referee''s contractor licence', null, null), ('{aircon}', 11, 'Referee''s ARC licence', null, null),
    ('{roofing,landscaping,aircon,automotive,mechanical,baking4,security,beauty,mentalhealth,youthwork}', 12, 'USI number', 'Create or retrieve at usi.gov.au', null),
    ('{landscaping,mechanical}', 13, 'Job description', null, null), ('{youthwork}', 13, 'First Aid and CPR certificate', null, null),
    ('{roofing,automotive,baking4}', 14, 'Working videos', '10 to 15, face must be visible', null), ('{aircon}', 14, 'Working videos', '10, face must be visible', null), ('{landscaping,mechanical,beauty}', 14, 'Working videos', '5 to 10, up to 2 minutes each, face must be visible', null),
    ('{roofing,automotive,baking4}', 15, 'Working photos', '10 to 15, face must be visible', null), ('{aircon}', 15, 'Working photos', '10, face must be visible', null), ('{landscaping,mechanical,beauty}', 15, 'Working photos', '15 to 20, face must be visible', null),
    ('{baking4}', 16, 'Payslips', '2 to 3, most recent preferred', null), ('{landscaping,mechanical,beauty}', 16, 'Payslips', 'Last 4 weeks. Not needed for volunteer work', null), ('{roofing,aircon,automotive,security,mentalhealth,youthwork}', 16, 'Payslips', null, 'optional'),
    ('{landscaping,mechanical,beauty}', 17, 'Employment contract', null, 'optional'), ('{landscaping,mechanical,beauty}', 18, 'Other certificates and transcripts', null, 'optional')
  ) d(gs, pos, name, note, only_if) cross join unnest(d.gs) g;
  get diagnostics n = row_count; if n <> 121 then raise exception 'expected 121 documents, got %', n; end if;
  update public.nex_doc_types set note = 'Current and previous, from the same kind of work' where group_key = 'building' and name = 'Reference letters';   -- Carpentry and Bricklaying read this too
  update public.nex_doc_types set note = 'Last 4 weeks. Not needed for volunteer work' where group_key in ('cookery', 'kitchen') and name = 'Payslips';   -- as on the team's Hospitality checklist
end $$;
commit;
