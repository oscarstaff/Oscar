-- NOT APPLIED. Run only with Sanny's go-ahead, and only AFTER nex-send-followup is redeployed (an older one does not know these tags and would use its built-in wording).
-- The saved payment follow-ups: two sentences about paying in parts become tags, so a student whose Placement status is No is asked for the full fee.
-- ROLLBACK: put the two sentences back in Yatra > Admin > Emails.
update public.nex_email_templates set body = replace(replace(body,
  'Want to pay in parts, or have a question? Reply here or call us on 0481 487 715. We''re happy to help.', '[Questions]'),
  'If money is tight or the timing isn''t right, that''s okay. Let us know and we can talk about paying in parts, or put your enrolment on hold until you''re ready.', '[Hold offer]')
 where id in ('followup_pay_1', 'followup_pay_2', 'followup_pay_later');
