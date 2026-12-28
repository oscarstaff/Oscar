-- APPLIED to the live project on 28 Dec 2026 (practice run first). Safe to run again.
-- WHAT IT DOES: lets hub admins save their own wording for the new course enrolment email (Admin > Emails, id 'welcome_course'). Same rules as the others: scripts/sql/email-templates.sql. ROLLBACK: delete that row, put the old list back.
begin;
set local lock_timeout = '5s';
do $$ declare c text; begin
  for c in select conname from pg_constraint where conrelid = 'public.nex_email_templates'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%class_confirm%' loop execute format('alter table public.nex_email_templates drop constraint %I', c); end loop;
end $$;
alter table public.nex_email_templates add constraint nex_email_templates_id_check check (id in ('class_confirm', 'placement_docs', 'followup_1', 'followup_2', 'followup_3', 'followup_later', 'followup_pay_1', 'followup_pay_2', 'followup_pay_later', 'welcome', 'welcome_course'));
commit;
