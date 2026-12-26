-- APPLIED to the live project 26 Dec 2026. The three payment follow-ups in the Student Centre Team's own wording (Sanny, 26 Dec 2026). Run it straight after nex-send-followup is redeployed.
-- The bank details are NOT in this file: they are carried over from the saved wording. A wording a hub admin has changed by hand (updated_by is set) is left alone.
-- ROLLBACK: the wording before this is in zz_pay_mail_bak2_20261226.
create table if not exists public.zz_pay_mail_bak2_20261226 as select * from public.nex_email_templates where id in ('followup_pay_1', 'followup_pay_2', 'followup_pay_later');
alter table public.zz_pay_mail_bak2_20261226 enable row level security;
revoke all on public.zz_pay_mail_bak2_20261226 from public, anon, authenticated;
update public.nex_email_templates t set subject = n.subject, body = replace(n.body, '{{PAY}}', 'Payment details (CommBank)' || chr(10) || 'Acc Name: ' || substring(t.body from 'Account name: ([^\n]*)') || chr(10)
    || 'BSB: ' || replace(substring(t.body from 'BSB: ([^\n]*)'), ' ', '') || chr(10) || 'Acc No: ' || replace(substring(t.body from 'Account number: ([^\n]*)'), ' ', ''))
  from (values
('followup_pay_1', 'Payment Details', $b$Dear [First name],

Thank you for providing the required documents.

We are pleased to confirm that your documents for the [Course] have been approved.

[Application note]

Your outstanding amount for the certification is:
[Fee details]

DESCRIPTION/REFERENCE: Applicant Name + The Certificate you are proceeding with

{{PAY}}

Please share the screenshot of the payment and mention the account holder name you paid from if paying from someone else's bank account.

[Placement note]

[Signature]$b$),
('followup_pay_2', 'Payment Reminder', $b$Dear [First name],

This is a reminder to make the payment so we can move forward with issuing your [Course].

[Application note]

Your outstanding amount for the certification is:
[Fee details]

DESCRIPTION/REFERENCE: Applicant Name + The Certificate you are proceeding with

{{PAY}}

Please share the screenshot of the payment and mention the account holder name you paid from if paying from someone else's bank account.

[Placement note]

[Signature]$b$),
('followup_pay_later', 'Payment Reminder', $b$Dear [First name],

Hope you are well. This is another reminder to make the payment so we can move forward with issuing your [Course].

[Application note]

Your outstanding amount for the certification is:
[Fee details]

DESCRIPTION/REFERENCE: Applicant Name + The Certificate you are proceeding with

{{PAY}}

Please share the screenshot of the payment and mention the account holder name you paid from if paying from someone else's bank account.

[Placement note]

If you have any concerns regarding the payment, let us know so we can assist you.

[Signature]$b$)) n(id, subject, body)
 where t.id = n.id and t.updated_by is null and t.body ~ 'Account name: ' and t.body ~ 'BSB: ' and t.body ~ 'Account number: ';
