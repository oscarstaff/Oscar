-- APPLIED 28 Dec 2026 with Sanny's go-ahead. Safe to run again. Run after childcare-docs-like-ain.sql.
-- WHAT IT DOES: the childcare list keeps the First aid certificate (HLTAID012) and the Working with children check, which childcare-docs-like-ain.sql had switched off. 11 documents with the enrolment form.
-- ROLLBACK: set active = false on the same two rows.
update public.nex_doc_types t set active = true, position = x.pos
  from (values ('First aid certificate', 10), ('Working with children check', 11)) x(name, pos)
 where t.group_key = 'childcare' and t.name = x.name;
