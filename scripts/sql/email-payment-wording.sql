-- APPLIED to the live project 26 Dec 2026. Clearer wording for the three payment follow-ups (Sanny, 26 Dec 2026). Run it AFTER nex-send-followup is redeployed.
-- The bank details are NOT in this file: the lines from "Bank:" to "Reference:" are carried over from the saved wording. A wording a hub admin has changed by hand (updated_by is set) is left alone.
-- ROLLBACK: the old wording is in zz_pay_mail_bak_20261226; copy subject and body back.
create table if not exists public.zz_pay_mail_bak_20261226 as select * from public.nex_email_templates where id in ('followup_pay_1', 'followup_pay_2', 'followup_pay_later');
alter table public.zz_pay_mail_bak_20261226 enable row level security;
revoke all on public.zz_pay_mail_bak_20261226 from public, anon, authenticated;
update public.nex_email_templates set subject = $s$Next step for your [Course]$s$, body = replace($b$Hi [First name],

Thank you for sending your documents. We now have everything we need for your [Course].

The next step is your payment:

[Fee details]

[Placement note]

{{BANK}}

Once you have paid, please reply with a screenshot of the payment. If you have already paid, thank you. Just send us the screenshot so we can match it to you.

[Questions]

[Signature]$b$, '{{BANK}}', substring(body from '(Bank: .*Reference: [^\n]*)'))
 where id = 'followup_pay_1' and updated_by is null and body ~ 'Bank: ' and body ~ 'Reference: ';
update public.nex_email_templates set subject = $s$Payment reminder: [Course]$s$, body = replace($b$Hi [First name],

This is a friendly reminder about the payment for your [Course]. Your documents are complete, so we can move ahead once it comes through.

[Fee details]

[Placement note]

{{BANK}}

Once you have paid, please reply with a screenshot of the payment. If you have already paid, thank you. Just send us the screenshot so we can match it to you.

[Questions]

[Signature]$b$, '{{BANK}}', substring(body from '(Bank: .*Reference: [^\n]*)'))
 where id = 'followup_pay_2' and updated_by is null and body ~ 'Bank: ' and body ~ 'Reference: ';
update public.nex_email_templates set subject = $s$Would you like to go ahead with your [Course]?$s$, body = replace($b$Hi [First name],

I am checking in to see if you would still like to go ahead with your [Course]. [Paid note] [Hold offer]

[Fee details]

[Placement note]

{{BANK}}

Once you have paid, please reply with a screenshot of the payment. If you have already paid, thank you. Just send us the screenshot so we can match it to you.

[Questions]

[Signature]$b$, '{{BANK}}', substring(body from '(Bank: .*Reference: [^\n]*)'))
 where id = 'followup_pay_later' and updated_by is null and body ~ 'Bank: ' and body ~ 'Reference: ';
