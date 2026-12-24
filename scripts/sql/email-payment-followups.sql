-- APPLIED to the live project 25 Dec 2026. The three payment follow-up emails (Sanny, 25 Dec 2026) can be saved in Admin > Emails. Apply BEFORE nex-send-followup and Yatra 333.
-- The saved wording, with the bank details, is put in by hand in the live table and is never in this repo.
-- ROLLBACK: delete from public.nex_email_templates where id like 'followup_pay_%'; then put the old check back without the three names.
begin;
set local lock_timeout = '5s';
do $$ declare c text; begin select conname into c from pg_constraint where conrelid = 'public.nex_email_templates'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%class_confirm%'; if c is not null then execute format('alter table public.nex_email_templates drop constraint %I', c); end if; end $$;
alter table public.nex_email_templates add constraint nex_email_templates_id_check check (id in ('class_confirm','placement_docs','followup_1','followup_2','followup_3','followup_later','followup_pay_1','followup_pay_2','followup_pay_later','welcome'));
commit;
