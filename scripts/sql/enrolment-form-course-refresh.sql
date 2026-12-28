-- APPLIED 28 Dec 2026 with Sanny's go-ahead. Safe to run again. One transaction.
-- WHAT IT DOES (Sanny, 28 Dec 2026): when the same enrolment form is sent again with a different course (staff or the student changed the answer), the course kept for the "Check the course" warning changes too.
--   Before, nex_enrolment_form_intake refreshed the answers but kept the first course, so the warning named a course the form no longer said.
--   1. The one line in nex_enrolment_form_intake: coalesce(qualification, ql) becomes coalesce(ql, qualification). An answer sent with no course still keeps the old one.
--   2. Forms already in that state take the course from their own saved answers. Only a different course counts, not spacing.
-- No enrolment, fee, document or email is touched. ROLLBACK: swap the two words back.
begin;
set local lock_timeout = '5s';
do $$ declare d text := pg_get_functiondef('public.nex_enrolment_form_intake(text,jsonb,text)'::regprocedure); a text := 'coalesce(qualification, ql)'; b text := 'coalesce(ql, qualification)'; begin
  if position(b in d) > 0 then return; end if;
  if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception 'The intake function is not the version this file was written from. Nothing was changed.'; end if;
  execute replace(d, a, b);
end $$;
update public.nex_enrolment_form_log l set qualification = x.v
  from (select r.log_id, left(btrim(m[1]), 300) v from public.nex_enrolment_form_rows r cross join lateral regexp_match(r.row_text, '(?:^|\n)Please choose the qualification you are proceeding with: *([^\n]+)') m) x
 where x.log_id = l.id and coalesce(x.v, '') <> '' and regexp_replace(x.v, '\s+', ' ', 'g') is distinct from regexp_replace(btrim(coalesce(l.qualification, '')), '\s+', ' ', 'g');
commit;
