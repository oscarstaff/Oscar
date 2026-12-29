'use strict';
/* pl-emails.js · Yatra · Admin > Emails: hub admins edit the wording of the emails Yatra sends (table nex_email_templates).
   One of the Yatra files loaded by nex.html (list and order: PL_FILES in the loader). All of them share one global scope.
   No row = the original wording. The four senders in scripts/edge read the same table and fill the tags with the same code. */
/* SHARED-EMAIL-START: this block is the same, letter for letter, in scripts/edge/email-template.ts and pipeline/pl-emails.js (scripts/test-emails.mjs checks it). Plain JavaScript on purpose. */
const ET_TAGS = {
  class_confirm: ['First name', 'Class date', 'Class time', 'Sections', 'Course and fee', 'Staff name'],
  placement_docs: ['First name', 'Year'],
  followup_1: ['First name', 'Course', 'Document request', 'Missing documents', 'Signature'],
  followup_2: ['First name', 'Course', 'Missing documents', 'Signature'],
  followup_3: ['First name', 'Course', 'Missing documents', 'Process', 'Signature'],
  followup_later: ['First name', 'Course', 'Subject line', 'Opening', 'Documents', 'Class update', 'Closing', 'Signature'],
  followup_pay_1: ['First name', 'Course', 'Application note', 'Fee details', 'Placement note', 'Signature'],
  followup_pay_2: ['First name', 'Course', 'Application note', 'Fee details', 'Placement note', 'Signature'],
  followup_pay_later: ['First name', 'Course', 'Application note', 'Fee details', 'Placement note', 'Signature'],
  welcome: ['First name', 'Staff name'],
  welcome_course: ['First name', 'Course', 'First step', 'Document list', 'Staff name']
};
/* what stops an email being used: '' = fine, otherwise { field, msg }. The page refuses to save it; the sender ignores it and uses the original wording. */
function etProblem(key, subject, body) {
  const ok = ET_TAGS[key], s = String(subject || '').trim(), b = String(body || '').trim();
  if (!ok) return { field: 'body', msg: 'This email is not known.' };
  if (s.length < 3) return { field: 'subject', msg: 'Write a subject.' };
  if (s.length > 150 || /[\r\n]/.test(s)) return { field: 'subject', msg: 'Keep the subject to one line, up to 150 characters.' };
  if (b.length < 20) return { field: 'body', msg: 'Write the email.' };
  const max = /^followup_/.test(key) ? 6000 : 8000;   /* a follow-up grows when its tags are filled, and is cut at 8,000 */
  if (b.length > max) return { field: 'body', msg: 'The email is too long. Keep it under ' + max.toLocaleString('en-AU') + ' characters.' };
  for (const [field, t] of [['subject', s], ['body', b]]) {
    for (const m of t.matchAll(/\[([^\[\]\n]*)\]/g)) if (ok.indexOf(m[1]) < 0) return { field, msg: '[' + m[1] + '] is not one of the tags for this email. Use the buttons to add a tag, or take the square brackets out.' };
    if (/[\[\]]/.test(t.replace(/\[[^\[\]\n]*\]/g, ''))) return { field, msg: 'A square bracket is missing its other half. Check your tags.' };
  }
  return '';
}
/* Tags become the student's details in one pass, so a detail can never bring in another tag. A line that is only an empty tag goes, and so does a paragraph with nothing left. */
function etFill(text, vals) {
  const put = t => t.replace(/\[([^\[\]\n]*)\]/g, (x, k) => (k in vals ? String(vals[k] == null ? '' : vals[k]) : x));
  return String(text || '').replace(/\r\n?/g, '\n').trim().split(/\n[ \t]*\n+/).map(p => p.split('\n')
    .filter(l => { const m = /^\s*\[([^\[\]\n]*)\]\s*$/.exec(l); return !(m && m[1] in vals && !String(vals[m[1]] || '').trim()); }).map(put).join('\n').trim()).filter(Boolean).join('\n\n');
}
const etSubject = (t, vals) => etFill(t, vals).replace(/\s+/g, ' ').trim().slice(0, 200);
/* **bold** marks are only for the styled copy */
const etPlain = t => String(t).replace(/\*\*([^*\n]+)\*\*/g, '$1');
const etEsc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/* Filled wording -> the styled copy. Blank line = new paragraph, "* " = bullet, "1. " = numbered, **words** = bold, web addresses become links. Nothing else: typed HTML is shown as text. */
function etHtml(text, key) {
  const inl = s => etEsc(s).replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>').replace(/https?:\/\/(?:(?!&quot;|&lt;|&gt;)[^\s<])+/g, w => { const u = w.replace(/[.,;:!?)]+$/, ''); return '<a href="' + u + '">' + u + '</a>' + w.slice(u.length); });
  const out = [];
  String(text).split(/\n{2,}/).forEach(p => {
    let run = [], kind = '', start = 1;
    const flush = () => {
      if (!run.length) return;
      out.push(kind === 'ul' ? '<ul style="margin:0 0 14px;padding-left:24px">' + run.map(l => '<li style="margin:0 0 4px">' + inl(l) + '</li>').join('') + '</ul>'
        : kind === 'ol' ? '<ol start="' + start + '" style="margin:0 0 14px;padding-left:24px">' + run.map(l => '<li style="margin:0 0 6px">' + inl(l) + '</li>').join('') + '</ol>'
        : '<p style="margin:0 0 14px">' + run.map(inl).join('<br>') + '</p>');
      run = [];
    };
    p.split('\n').forEach(l => {
      const u = /^\s*\* (.*)$/.exec(l), o = (/^followup_/.test(key) ? /^(\d{1,2})\) (.*)$/ : /^\s*(\d{1,2})[.)] (.*)$/).exec(l), k = u ? 'ul' : o ? 'ol' : 'p';
      if (k !== kind) { flush(); kind = k; if (o) start = Number(o[1]); }
      run.push(u ? u[1] : o ? o[2] : l);
    });
    flush();
  });
  const css = 'font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.5;color:#222222', logo = (f, w, alt) => '<p style="margin:14px 0 0"><img src="https://oscarstaff.github.io/Oscar/assets/' + f + '" width="' + w + '" alt="' + alt + '" style="display:block;width:' + w + 'px;max-width:100%;height:auto;border:0"></p>';
  const sc = logo('students-center-email-logo.png', 190, 'Students Center, Journey to Excellence');
  /* the class confirmation looks like an email typed by hand: no card, no colours, no picture from the web. The designed one went to spam while the same words sent by hand did not (25 Dec 2026). */
  if (key === 'class_confirm') return '<div style="' + css + '">' + out.join('\n') + '</div>';
  if (key === 'placement_docs') return '<div style="' + css + '">' + out.join('\n') + logo('otc-email-logo.png', 200, 'Oscars Training Centre') + '</div>';
  return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f3f4f6;border-collapse:collapse"><tr><td align="center" style="padding:28px 12px"><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:100%;background-color:#ffffff;border:1px solid #e5e7eb;border-radius:8px;border-collapse:separate"><tr><td style="padding:32px 36px;' + css + ';text-align:left">' + out.join('\n') + sc + '</td></tr></table></td></tr></table>';
}
/* SHARED-EMAIL-END */

const EM_CLASS = 'First Aid and CPR class confirmation';
const EM = {
  class_confirm: { name: EM_CLASS, when: 'Sent by the Evershine team with Email confirmation. Signed with the sender’s name.', fnName: 'nex-send-class-confirm' },
  welcome: { name: 'Welcome (enrolment) email: AIN and care courses', when: 'Goes out when Send the enrolment email is ticked on a new lead. Also used for a course with no document list yet.', fnName: 'nex-send-welcome' },
  welcome_course: { name: 'Welcome (enrolment) email: other courses', when: 'The same, for childcare, cookery, baking, building and medication. It asks for the documents on that course\'s own list. Step 1 is the enrolment form for childcare, and a checklist file to fill in (attached) for the rest.', fnName: 'nex-send-welcome' },
  followup_1: { name: '1st follow-up', when: 'Staff see it and can change it before they send it.', fnName: 'nex-send-followup' },
  followup_2: { name: '2nd follow-up', when: 'Staff see it and can change it before they send it.', fnName: 'nex-send-followup' },
  followup_3: { name: '3rd follow-up', when: 'Staff see it and can change it before they send it.', fnName: 'nex-send-followup' },
  followup_later: { name: '4th follow-up and later', when: 'Yatra writes most of this one from each student’s record.', fnName: 'nex-send-followup' },
  followup_pay_1: { name: '1st payment follow-up', when: 'Documents completed, not paid. Staff see it and can change it before they send it.', fnName: 'nex-send-followup' },
  followup_pay_2: { name: '2nd payment follow-up', when: 'Documents completed, not paid. Staff see it and can change it before they send it.', fnName: 'nex-send-followup' },
  followup_pay_later: { name: '3rd payment follow-up and later', when: 'Documents completed, not paid. Staff see it and can change it before they send it.', fnName: 'nex-send-followup' },
  placement_docs: { name: 'Placement documents', when: 'Sent by the Placement team to ask for documents.', fnName: 'nex-send-placement-docs' }
};
/* the original wording, as tags (scripts/test-emails.mjs checks it against what the senders write without a saved row) */
const EM_ORIG = {
  class_confirm: { subject: 'Your First Aid and CPR class on [Class date]', body: 'Dear [First name],\n\nThank you for booking with Oscars Training Centre. **Your class is confirmed.**\n\n**Date:** [Class date]\n**Time:** [Class time]\n**Place:** Unit 5, 5 King Street, Rockdale NSW 2216\n**Parking:** 1 Market Street, Rockdale\n\n[Sections]\n\n**Please arrive 10 to 15 minutes early** to register. The attached PDF explains how to open your quiz.\n\nPlease **reply "Yes"** to this email so we know you got it.\n\nAny questions, including about payment, reply here or call **0402 462 830**.\n\nKind regards,\n[Staff name]\n**First Aid Team**\n**Oscars Training Centre**\n**Phone:** 0402 462 830\n**Email:** firstaidcpr.oscarstraining@gmail.com\n**Address:** Unit 5, 5 King Street, Rockdale NSW 2216' },
  welcome: { subject: 'Your enrolment with Oscars Training Centre', body: 'Dear [First name],\n\nThanks for your interest in training with us. To start your enrolment:\n\n**Step 1:** Complete the RPL Enrolment Form\nhttps://forms.gle/i5GjLWhp2CzGeCEt8\n\n**Step 2:** Reply to this email with these documents:\n1. Passport\n2. One Australian photo ID (Driver Licence, Photo Card, or bank card, cover the CVC)\n3. Current visa, plus any old visas\n4. Most recent academic certificate (onshore or offshore)\n5. COE if you are currently a student\n6. Most recent resume (Word file)\n7. USI number (create or retrieve at www.usi.gov.au)\n\nIf you are working or have worked as a Support Worker in Aged Care or Disability Care, please also send:\n8. Current and previous reference letters\n9. Payslips\n\n**Please note:**\n* Certificate IV in Disability applicants must have completed CHC33021 Certificate III in Individual Support (Ageing & Disability). Please include a copy.\n* First Aid, CPR and Manual Handling classes are held at Rockdale.\n\n**We can\'t process your enrolment until we receive the form and all documents.** If you have any questions, please do not hesitate to contact us at 0481487715.\n\nBest Regards,\n[Staff name]\n**Student Centre Team**\nPhone: 0481487715 / 0481487720\nLandline: 0295997373\nEmail: support@studentscenter.com.au\nSecondary email: studentcentres2020@gmail.com\nAddress: Suite 5/5 King St, Rockdale, NSW, 2216' },
  /* the same words as COURSE_BODY in scripts/edge/welcome-email.ts (scripts/test-emails.mjs checks it) */
  welcome_course: { subject: 'Your enrolment with Oscars Training Centre', body: 'Dear [First name],\n\nThanks for your interest in [Course]. To start your enrolment:\n\n[First step]\n\n**Step 2:** Reply to this email with these documents:\n\n[Document list]\n\n**We can\'t process your enrolment until we receive everything above.** If you have any questions, please do not hesitate to contact us at 0481487715.\n\nBest Regards,\n[Staff name]\n**Student Centre Team**\nPhone: 0481487715 / 0481487720\nLandline: 0295997373\nEmail: support@studentscenter.com.au\nSecondary email: studentcentres2020@gmail.com\nAddress: Suite 5/5 King St, Rockdale, NSW, 2216' },
  followup_1: { subject: 'Remaining Documents', body: 'Dear [First name],\n\n[Document request]\n\nPlease send the required documents at your earliest convenience.\n\nIf you have any questions or require assistance, please do not hesitate to contact us.\n\n[Signature]' },
  followup_2: { subject: 'Reminder to Send the Remaining Documents', body: 'Dear [First name],\n\nThis is a reminder to send us the following documents to complete your enrolment for [Course]:\n\n[Missing documents]\n\nKindly send us the documents at your earliest convenience.\n\nIf you have any questions or require assistance, please do not hesitate to contact us.\n\n[Signature]' },
  followup_3: { subject: 'Reminder to Send the Remaining Documents for Enrolment', body: 'Dear [First name],\n\nHope you are well. This is another reminder to send us the following documents required for your enrolment for [Course]:\n\n[Missing documents]\n\nKindly send us the documents at your earliest convenience.\n\nPlease refer to the process below:\n\n[Process]\n\nIf you have any questions or require assistance, please do not hesitate to contact us.\n\n[Signature]' },
  followup_later: { subject: '[Subject line]', body: 'Dear [First name],\n\n[Opening]\n\n[Documents]\n\n[Class update]\n\n[Closing]\n\n[Signature]' },
  followup_pay_1: { subject: 'Payment Details', body: 'Dear [First name],\n\nThank you for providing the required documents.\n\nWe are pleased to confirm that your documents for the [Course] have been approved.\n\n[Application note]\n\nYour outstanding amount for the certification is:\n[Fee details]\n\nDESCRIPTION/REFERENCE: Applicant Name + The Certificate you are proceeding with\n\nPlease reply to this email and we will send you the payment details.\n\nPlease share the screenshot of the payment and mention the account holder name you paid from if paying from someone else\'s bank account.\n\n[Placement note]\n\n[Signature]' },
  followup_pay_2: { subject: 'Payment Reminder', body: 'Dear [First name],\n\nThis is a reminder to make the payment so we can move forward with issuing your [Course].\n\n[Application note]\n\nYour outstanding amount for the certification is:\n[Fee details]\n\nDESCRIPTION/REFERENCE: Applicant Name + The Certificate you are proceeding with\n\nPlease reply to this email and we will send you the payment details.\n\nPlease share the screenshot of the payment and mention the account holder name you paid from if paying from someone else\'s bank account.\n\n[Placement note]\n\n[Signature]' },
  followup_pay_later: { subject: 'Payment Reminder', body: 'Dear [First name],\n\nHope you are well. This is another reminder to make the payment so we can move forward with issuing your [Course].\n\n[Application note]\n\nYour outstanding amount for the certification is:\n[Fee details]\n\nDESCRIPTION/REFERENCE: Applicant Name + The Certificate you are proceeding with\n\nPlease reply to this email and we will send you the payment details.\n\nPlease share the screenshot of the payment and mention the account holder name you paid from if paying from someone else\'s bank account.\n\n[Placement note]\n\nIf you have any concerns regarding the payment, let us know so we can assist you.\n\n[Signature]' },
  placement_docs: { subject: 'Documents required before your placement', body: 'Dear [First name],\n\nPlease ensure these documents are ready before placement and send them to us as soon as possible. **Your placement waiting time begins once all required documents are submitted.** Please check the **attachment** for help in accessing the online learning modules.\n\n**Required Documents:**\n\n1. **COVID-19 Vaccination Certificate** (an additional COVID vaccine is **not** mandatory). International vaccines must be updated in IHI (students with Medicare can update it in Medicare).\nTo register your vaccine with IHI:\n* Go to myGov: https://my.gov.au\n* Register a new ID\n* Link service to Individual Healthcare Identifier\n* Get an IHI number\n* Go to the nearest GP or pharmacy with your passport, vaccine certificate and IHI number\n\n2. **[Year] Flu Vaccine Proof**\n\n3. **Recent Police Check**: select "Commonwealth Employment" (Reason 37). Apply here: https://afpnationalpolicechecks.converga.com.au/\n\n4. **Australian ID**: photo ID or Australian Driver\'s Licence\n\n5. **Hand Hygiene Certificate**: from the Aged Care modules (Hand hygiene for clinical healthcare workers or Hand Hygiene Hand Dermatitis Online Learning Module). **Not Dental.** Complete here: https://nhhi.southrock.com/cgi-bin-secure/Home.cgi\n\n6. **Basics of Infection Control Module for Aged Care** (not the "Train the Trainer" module). Complete here: https://nhhi.southrock.com/cgi-bin-secure/Home.cgi\n\n7. **NDIS Orientation Module**. Complete here: https://www.ndiscommission.gov.au/workforce/ndis-commission-worker-training-portal/request-access\n\nIf you haven\'t already submitted your **Passport and Visa**, please submit them now as they are requirements for placement.\n\nPlease complete the modules on a **laptop or PC** so the certificates download properly.\n\nIf you have questions, please call us at **0402 608 052**. Thank you.\n\nRegards,\nOscars Training Centre' }
};
/* made-up details for the preview */
const EM_SAMPLE = {
  'First name': 'Robin', 'Staff name': 'S. Staff', 'Class date': 'Saturday 09/01/2027', 'Class time': '11 AM - 4 PM', 'Sections': '**Your sections and times:**\n* First Aid: 11 AM - 1 PM\n* CPR: 2 PM - 4 PM', 'Course and fee': '**Your course:** Certificate III in Individual Support (Ageing/Disability)\n**Course fee:** $1,300\n**Included:** First Aid, CPR and Manual Handling', 'Year': '2027',
  'Course': 'Certificate III in Individual Support', 'Subject line': 'Follow Up on Remaining Documents: Certificate III in Individual Support',
  'Process': '* Attend the required First Aid & CPR training. (1-2 Days)\n* Complete and return the required placement documents. (We will send the requirement list)\n* We will then arrange 120 hours of placement based on availability, timing and location, with your approval.\n* If you are currently studying and unable to commence placement, we can arrange placement around your study break, provided all required documents and information are completed and submitted beforehand. Alternative options may also be available.\n* Your Certificate will be issued once the placement logbook is completed and full payment has been made.',
  'Document request': 'Thank you for providing the documents for Certificate III in Individual Support.\n\nHowever, to complete your documentation, we still require the following:\n\n1) Passport\n\n2) Editable Resume (Word document)', 'First step': '**Step 1:** Fill in the attached checklist (your details and your work details) and save it. Send it back to us with your documents.', 'Document list': '1. Passport\n2. Visa copy (Old visa as well as current)\n3. Most recent resume (Word file)\n\nPlease also send these if you have them:\n* Payslips', 'Missing documents': '1) Passport\n\n2) Editable Resume (Word document)',
  'Opening': 'I hope you are doing well. I just wanted to follow up regarding your enrolment for Certificate III in Individual Support.', 'Documents': 'Thank you for providing the documents. However, to complete your documentation, we still require the following:\n\n1) Passport\n\n2) Editable Resume (Word document)',
  'Class update': 'For your First Aid and CPR class booking, kindly contact our team at 0402 462 830 | firstaidcpr.oscarstraining@gmail.com', 'Closing': 'Kindly send us the required documents at your earliest convenience. If you have any questions or need any assistance, please do not hesitate to contact us at 0481487715.',
  'Fee details': 'Amount: $1300\nTotal amount paid so far: $500\nOutstanding Balance: $800', 'Application note': 'We will process your application without placement.', 'Placement note': 'Please note that you cannot complete the placement component after your certificate has been processed.',
  'Signature': 'Best Regards,\nS. Staff\nStudent Centre Team\nPhone: 0481487715 / 0481487720\nLandline: 0295997373\nEmail: support@studentscenter.com.au\nSecondary email: studentcentres2020@gmail.com\nAddress: Suite 5/5 King St, Rockdale, NSW, 2216'
};
/* worth a second look before saving, but allowed */
function emWarn(key, subject, body) {
  const w = [], t = subject + '\n' + body;
  if (/\bBSB\b|\baccount\s*(no|num|number|name)\b/i.test(t)) w.push('It looks like bank details. They make an email look like a scam, so it is more likely to land in spam.');
  if (/^followup_/.test(key) && !/\[Signature\]\s*$/.test(body)) w.push('It does not end with [Signature], so it goes out without the staff member’s name and the contact details.');
  if (/^followup_/.test(key) && /\*\*/.test(body)) w.push('Follow-up emails have no bold, so the ** marks are left out.');
  if (body.indexOf('[First name]') < 0) w.push('It does not use [First name], so it will not greet the student by name.');
  return w;
}
function emailsCard() {
  return '<div class="nx-card"><div class="nx-card-h"><div><h3>Email wording</h3><div class="nx-muted">What students read. A change is used for every email sent after you save it. Emails already sent stay as they are.' + (ME.hub ? '' : ' Only hub admins can change these.') + '</div></div></div><div id="emList"><div class="nx-muted" style="padding:16px">Loading…</div></div></div>';
}
async function bindEmails() {
  const box = $('#emList'); if (!box) return;
  let rows;
  try { rows = await sel('nex_email_templates', 'select=id,subject,body,updated_at,updated_by'); }
  catch (e) { if (e.message !== 'session') box.innerHTML = empty('Could not load the emails', e.message); return; }
  const by = {}; rows.forEach(r => { by[r.id] = r; });
  box.innerHTML = '<ul class="nx-list">' + Object.keys(EM).map(k => { const r = by[k];
    return '<li><span><b>' + esc(EM[k].name) + '</b><small>' + esc(EM[k].when) + ' ' + (r ? 'Changed by ' + esc(r.updated_by || 'a hub admin') + ' on ' + esc(fmtDate(r.updated_at)) + '.' : 'Original wording.') + '</small></span><button class="nx-btn sm' + lockCls(ME.hub) + '" data-em="' + k + '"' + lockIf(ME.hub, LOCK.hub) + ' aria-label="Edit: ' + esc(EM[k].name) + '">' + lockIco(ME.hub) + 'Edit</button></li>'; }).join('') + '</ul>';
  $$('[data-em]', box).forEach(b => b.onclick = () => { if (ME.hub) emailEdit(b.dataset.em, by[b.dataset.em] || null); });
}
function emailEdit(key, row) {
  const smp = key === 'class_confirm' ? Object.assign({}, EM_SAMPLE, { 'Staff name': '**S. Staff**' }) : EM_SAMPLE;   /* the class email signs the name in bold */
  const orig = EM_ORIG[key], cur = row || orig, tags = ET_TAGS[key], fup = /^followup_/.test(key);   /* follow-ups are shown to staff as plain text first, so they have no bold */
  const read = m => ({ subject: $('#emSubj', m.el).value.trim(), body: $('#emBody', m.el).value.replace(/\r\n?/g, '\n').trim() });
  const check = m => { const v = read(m), bad = etProblem(key, v.subject, v.body); if (bad) throw fieldError(bad.field === 'subject' ? '#emSubj' : '#emBody', bad.msg); return v; };
  const buttons = [{ label: 'Cancel', close: true }];
  if (row) buttons.push({ label: 'Put back the original', run: async m => {
    if (!await confirmBox('Put back the original wording?', 'Your version of this email is removed, and the original goes out from now on.', 'Put it back', true)) return false;
    await del('nex_email_templates', 'id=eq.' + key); toast('Original wording is back'); bindEmails();
  } });
  buttons.push({ label: 'Send me a test', run: async m => {
    clearErr(m); const v = check(m), r = await fn(EM[key].fnName, { test: true, key, subject: v.subject, body: v.body });
    const s = $('#emSent', m.el); s.hidden = false; s.textContent = 'Test sent to ' + r.to + '. It uses made-up details.'; return false;
  } }, { label: 'Save', primary: true, run: async m => {
    clearErr(m); const v = check(m);
    if (v.subject === orig.subject && v.body === orig.body) { if (row) await del('nex_email_templates', 'id=eq.' + key); }
    else if (row) await upd('nex_email_templates', 'id=eq.' + key, v);
    else await ins('nex_email_templates', Object.assign({ id: key }, v));
    toast('Saved. New emails use this wording.'); bindEmails();
  } });
  const m = openModal({ title: 'Edit: ' + EM[key].name, wide: true, hold: true, buttons,
    body: '<div class="nx-form"><div class="full"><label class="nx-lbl" for="emSubj">Subject</label><input class="nx-in" id="emSubj" maxlength="150"></div>' +
      '<div class="full"><label class="nx-lbl" for="emBody">Email</label><div class="nx-btnrow" style="margin:0 0 8px;flex-wrap:wrap" role="group" aria-label="Add a tag">' + tags.map(t => '<button type="button" class="nx-chip" data-tag="' + esc(t) + '">[' + esc(t) + ']</button>').join('') + '</div>' +
      '<textarea class="nx-in" id="emBody" rows="16" maxlength="8000" style="height:auto;min-height:300px;line-height:1.5" aria-describedby="emHow"></textarea>' +
      '<div class="nx-help" id="emHow">Press a tag to add it where your cursor is. Yatra fills it in for each student. Leave an empty line between paragraphs. ' + (fup ? '' : 'Put ** on both sides of words to make them bold. ') + 'Start a line with * and a space for a bullet.</div></div></div>' +
      '<div id="emWarn" role="status"></div><div class="nx-help" id="emSent" role="status" hidden></div>' +
      '<h4 style="margin:16px 0 8px">Preview, with made-up details</h4><div class="nx-help" id="emPSub" style="margin-bottom:8px"></div><iframe id="emPrev" title="Preview of the email" sandbox="" style="width:100%;height:420px;border:1px solid var(--nx-line);border-radius:8px;background:#fff"></iframe>' });
  const S = $('#emSubj', m.el), B = $('#emBody', m.el); S.value = cur.subject; B.value = cur.body;
  const leave = m.leave; let asking = false;   /* closing with changes that are not saved asks first */
  m.leave = async () => { const v = read(m); if (asking) return; if (v.subject !== cur.subject.trim() || v.body !== cur.body.trim()) { asking = true; const ok = await confirmBox('Close without saving?', 'Your changes to this email will be lost.', 'Close without saving', true); asking = false; if (!ok) return; } leave(); };
  let last = B, t = 0; S.onfocus = () => { last = S; }; B.onfocus = () => { last = B; };
  const paint = () => {
    if (m.gone) return;
    const v = read(m);
    $('#emPSub', m.el).textContent = 'Subject: ' + etSubject(v.subject, smp);
    $('#emPrev', m.el).srcdoc = '<!DOCTYPE html><meta charset="utf-8"><body style="margin:16px;background:#fff">' + etHtml(fup ? etPlain(etFill(v.body, smp)) : etFill(v.body, smp), key) + '</body>';
    $('#emWarn', m.el).innerHTML = emWarn(key, v.subject, v.body).map(x => '<div class="nx-help" style="color:var(--nx-warn);margin-top:8px"><b>Check this:</b> ' + esc(x) + '</div>').join('');
  };
  S.oninput = B.oninput = () => { $('#emSent', m.el).hidden = true; clearTimeout(t); t = setTimeout(paint, 250); };
  $$('[data-tag]', m.el).forEach(b => b.onclick = () => { const i = last, tag = '[' + b.dataset.tag + ']', a = i.selectionStart == null ? i.value.length : i.selectionStart; i.setRangeText(tag, a, i.selectionEnd == null ? a : i.selectionEnd, 'end'); i.focus(); clearErr(m); S.oninput(); });
  paint();
  return m;
}

/* ---------- Follow-up emails that were sent: Yatra's wording next to what went out (nex_email_log orig_subject, orig_body: scripts/sql/email-edit-record.sql) ----------
   Staff may edit a follow-up email before it goes. The edge function keeps what Yatra wrote, so an edit can be seen afterwards. Spaces and empty lines alone do not count as an edit. */
const fmLines = t => String(t || '').split('\n').map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
/* 'none' = sent before Yatra kept its own wording, 'same' = sent as written, 'edited' */
function fmState(x) {
  if (x.orig_body == null) return 'none';
  return fmLines(x.subject).join('\n') === fmLines(x.orig_subject).join('\n') && fmLines(x.body).join('\n') === fmLines(x.orig_body).join('\n') ? 'same' : 'edited';
}
const fmPill = x => { const k = fmState(x); return k === 'edited' ? '<span class="nx-pill warn">Edited by ' + esc(x.sent_by || 'staff') + '</span>' : k === 'same' ? '<span class="nx-pill ok">Sent as written</span>' : '<span class="nx-pill">Not recorded</span>'; };
/* line by line, in order: [' ' both, '-' Yatra wrote it and it was taken out, '+' added by hand] */
function fmDiff(a, b) {
  const x = fmLines(a), y = fmLines(b), n = x.length, m = y.length, L = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0)), out = [];
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  let i = 0, j = 0;
  while (i < n || j < m) { if (i < n && j < m && x[i] === y[j]) { out.push([' ', x[i]]); i++; j++; } else if (i < n && (j >= m || L[i + 1][j] >= L[i][j + 1])) out.push(['-', x[i++]]); else out.push(['+', y[j++]]); }
  return out;
}
/* which email it was */
const fmName = x => x.kind === 'cash_receipt' ? 'Cash receipt' : x.kind === 'offer_ny2027' ? 'New Year offer' : FU_NTH(x.step) + ' follow-up';
function fmOpen(x, who) {
  if (!x) return;
  const k = fmState(x), row = d => d[0] === ' ' ? '<div>' + esc(d[1]) + '</div>'
    : '<div style="padding:2px 8px;margin:2px 0;border-left:3px solid var(--nx-' + (d[0] === '-' ? 'bad' : 'ok') + ',' + (d[0] === '-' ? '#c0392b' : '#1e8e5a') + ')"><b>' + (d[0] === '-' ? 'Taken out: ' : 'Added: ') + '</b>' + esc(d[1]) + '</div>';
  const body = k === 'edited' ? fmDiff(x.orig_body, x.body).map(row).join('') : fmLines(x.body).map(l => row([' ', l])).join('');
  const sub = k === 'edited' ? fmDiff(x.orig_subject, x.subject).map(row).join('') : row([' ', x.subject || '']);
  openModal({ title: fmName(x) + ' email' + (who ? ' to ' + who : ''), wide: true, noFocus: true, buttons: [{ label: 'Close', close: true }],
    body: '<p style="margin:0 0 10px">' + fmPill(x) + ' <span class="nx-muted">' + esc(fmtDT(x.sent_at)) + ' to ' + esc(x.to_email || '') + ' · sent by ' + esc(x.sent_by || 'staff') + '</span></p>' +
      (k === 'none' ? '<div class="nx-help" style="margin-bottom:10px">This was sent before Yatra kept its own wording, so an edit cannot be shown. This is what was sent.</div>' : '') +
      '<div class="nx-lbl">Subject</div>' + sub + '<div class="nx-lbl" style="margin-top:10px">Message</div><div style="display:grid;gap:6px">' + body + '</div>' });
}
function fuMailSection(c) {
  const l = (c.fuMails || []).filter(x => x.kind !== 'cash_receipt'), r = (c.fuMails || []).filter(x => x.kind === 'cash_receipt'); if (!l.length && !r.length) return '';
  return (l.length ? fuMailList('Follow-up emails', l) : '') + (r.length ? fuMailList('Cash receipt emails', r) : '');
}
function fuMailList(title, l) {
  return mailBlock(title, '<ul class="nx-list">' + l.map(x => '<li><span><b>' + esc(fmName(x)) + '</b> ' + fmPill(x) + '<small class="nx-muted" style="display:block">Sent ' + esc(fmtDT(x.sent_at)) + ' by ' + esc(x.sent_by || 'staff') + '</small></span><button type="button" class="nx-btn sm" data-fm="' + esc(x.id) + '" aria-label="' + esc('View the ' + fmName(x) + ' email') + '">View</button></li>').join('') + '</ul>');
}
/* More > Follow-up emails, hub admins only: who sent what, and which ones were edited */
const FM = { only: false };
route(/^\/sentemails$/, async () => {
  if (!ME.hub) { go('#/'); return null; }
  const all = await sel('nex_email_log', 'select=*,nex_students(id,first_name,last_name)&kind=in.(lead_followup,offer_ny2027)&order=sent_at.desc&limit=500');
  const n = k => all.filter(x => fmState(x) === k).length, rows = FM.only ? all.filter(x => fmState(x) === 'edited') : all;
  afterRender(() => {
    $$('#fmSeg button').forEach(b => b.onclick = () => { FM.only = b.dataset.v === 'edited'; render(); });
    $$('#fmList [data-fm]').forEach(b => b.onclick = () => { const x = all.find(y => y.id === b.dataset.fm); fmOpen(x, x.nex_students ? fullName(x.nex_students) : ''); });
  });
  return pageHead('mail', 'Reports', 'Follow-up emails', '') +
    '<div class="nx-card"><div class="nx-toolbar" style="border-top:0"><div class="nx-seg" id="fmSeg"><button type="button" data-v="all" aria-pressed="' + !FM.only + '">All <span class="nx-count">' + all.length + '</span></button><button type="button" data-v="edited" aria-pressed="' + FM.only + '">Edited <span class="nx-count">' + n('edited') + '</span></button></div>' +
    '<span class="nx-help">Staff can change a follow-up email before it goes. Edited shows what was taken out or added. Not recorded = sent before 26 December 2026, when Yatra started keeping its own wording.</span></div><div id="fmList">' +
    (rows.length ? '<div class="nx-tablewrap"><table class="nx-table tight nx-trtable"><thead><tr><th>Sent</th><th>Student</th><th>Email</th><th>Sent by</th><th>Wording</th><th><span class="nx-sr">View</span></th></tr></thead><tbody>' + rows.map(x => { const s = x.nex_students;
      return '<tr><td data-l="Sent">' + esc(fmtDT(x.sent_at)) + '</td><td data-l="Student">' + (s ? '<a href="#/students/' + s.id + '"><b>' + esc(fullName(s)) + '</b></a>' : '–') + '</td><td data-l="Email">' + esc(fmName(x)) + '</td><td data-l="Sent by">' + esc(x.sent_by || '–') + '</td><td data-l="Wording">' + fmPill(x) + '</td><td><button type="button" class="nx-btn sm" data-fm="' + esc(x.id) + '">View</button></td></tr>'; }).join('') + '</tbody></table></div>'
      : empty(FM.only ? 'No edited emails yet' : 'No follow-up emails yet')) + '</div></div>';
});

/* ---------- The cash receipt email (30 Dec 2026) ----------
   After a cash payment is saved Yatra asks whether to email the student: read it, change it, send it, or leave it for later. Nothing goes by itself.
   The database keeps one row for each cash payment (nex_cash_mail, scripts/sql/cash-mail.sql) and hands the turn to one press, so nobody is emailed twice for one payment.
   scripts/edge/nex-send-cash-ack.ts writes the wording and sends from the studentcentres2020 mailbox. Until the SQL has run, or while it is switched off, there are no rows and nothing here shows. */
const CM = { tab: 'send' };
const vEmail = s => /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]{2,}$/.test(String(s || '').trim());   /* the same rule as the sender's */
const CM_OPEN = 'status=in.(open,check,sending)', CM_LIVE = '&nex_payments.voided_at=is.null&nex_payments.student_id=not.is.null&nex_payments.verify_status=eq.confirmed&nex_payments.method=ilike.cash';
const CM_SEL = 'select=*,nex_payments!inner(id,amount,paid_on,created_by,nex_students!nex_payments_student_id_fkey(id,first_name,last_name,email))';   /* the link is named: payments and students also meet in other tables */
/* null: not installed, or it could not be read. The Overview then leaves the line out, never "All clear" */
const cashMailCount = () => count('nex_cash_mail', CM_OPEN + CM_LIVE, 'id,nex_payments!inner(id)').catch(() => null);
const cashMailDue = n => n === 1 ? 'Cash receipt email to send' : 'Cash receipt emails to send';
const cmStuck = x => x.status === 'check' || (x.status === 'sending' && Date.now() - Date.parse(x.updated_at) > 600000);   /* it may have gone: nobody knows until they look in the Sent folder */
/* called with the payment (or payments, when one was split) that was just saved or linked. It never gets in the way: if anything goes wrong the payment is still saved and the Overview still has the email */
async function cashMailAfter(pays) {
  try {
    const ids = (pays || []).filter(p => p && p.id && p.student_id && /^\s*cash\s*$/i.test(p.method || '')).map(p => p.id); if (!ids.length) return;
    const rows = await sel('nex_cash_mail', CM_SEL + '&status=eq.open&payment_id=in.' + inList(ids) + CM_LIVE); if (!rows.length) return;
    rows.sort((a, b) => ids.indexOf(a.payment_id) - ids.indexOf(b.payment_id));
    for (let i = 0; i < 60 && modalStack.length; i++) await new Promise(r => setTimeout(r, 100));   /* the payment form closes first */
    if (!modalStack.length && !HRS.locked) cashMailAsk(rows, true);
  } catch (e) { console.warn('[cash email]', e); }
}
function cashMailAsk(rows, fresh) {
  const st = rows.map(x => { const p = x.nex_payments, s = p.nex_students || {}; return { x, p, s, name: fullName(s), to: s.email || '', bad: !vEmail(s.email), again: cmStuck(x), sent: false }; });
  let at = 0, edit = false, busy = false, err = '';
  const m = openModal({ title: (fresh ? 'Payment saved. ' : '') + 'Send the cash receipt email?', body: '', noFocus: true, hold: true, onClose: () => {
    const left = st.filter(z => !z.sent).length;
    if (left && (busy || unsure())) toast('Check the Cash receipt emails list on the Overview to see whether it went', false, false);
    else if (fresh && left) toast(left > 1 ? left + ' emails are waiting on the Overview' : 'Not sent. It is waiting on the Overview', false, false);
    if (!fresh || st.some(z => z.sent)) render();
  } });
  const unsure = () => st.some(z => z.maybe && !z.sent);   /* a press whose answer never came: it may have gone */
  const body = $('.modal-b', m.el), foot = $('.modal-f', m.el), left = () => st.filter(z => !z.sent), ready = () => left().every(z => z.text != null);
  const keep = () => { const z = st[at], q = k => $(k, body); if (q('#cmTo')) z.to = q('#cmTo').value.trim(); if (q('#cmSub')) z.sub = q('#cmSub').value; if (q('#cmBody')) z.text = q('#cmBody').value; };
  const load = async z => { z.fail = ''; try { const r = await fn('nex-send-cash-ack', { payment_id: z.p.id, preview: true }); keep(); z.sub = z.sub0 = r.subject; z.text = z.text0 = r.body; z.seen = r.seen; } catch (e) { z.fail = e.message || 'The email could not be prepared.'; } if (!m.gone) draw(); };
  /* closing with changed wording asks first, however it is closed */
  const leave = m.leave; let asking = false;
  m.leave = async () => { if (busy || asking) return leave(); keep(); if (st.some(z => !z.sent && z.text != null && (z.text !== z.text0 || z.sub !== z.sub0))) { asking = true; const ok = await confirmBox('Close without sending?', 'Your changes to the wording will be lost. The email stays on the Overview, with the usual wording.', 'Close', true); asking = false; if (!ok) return; } leave(); };
  function draw() {
    if (m.gone) return;
    const was = document.activeElement, back = was && body.contains(was) && was.id ? [was.id, was.selectionStart] : null;
    paint(); const f = back && document.getElementById(back[0]); if (f) { f.focus({ preventScroll: true }); try { if (back[1] != null) f.setSelectionRange(back[1], back[1]); } catch (e) { /* an email box has no cursor position to set */ } }
  }
  function paint() {
    const z = st[at], bold = t => esc(t).replace(/^Student Centre Team$/m, '<b>Student Centre Team</b>');
    body.innerHTML = (st.length > 1 ? '<div class="nx-seg cm-who" role="group" aria-label="Whose email">' + st.map((y, i) => '<button type="button" data-cmi="' + i + '" aria-pressed="' + (i === at) + '">' + esc(y.name) + ' <span class="nx-count">' + (y.sent ? 'Sent' : money(y.p.amount)) + '</span></button>').join('') + '</div>' : '') +
      (z.again && !z.sent ? '<div class="nx-note warn nx-note-in">This email may already have gone. Look in the Sent folder of studentcentres2020@gmail.com before you send it again.</div>' : '') +
      '<dl class="cm-head"><dt>To</dt><dd>' + (z.bad && !z.sent ? '<input class="nx-in" id="cmTo" type="email" autocomplete="off" aria-label="Email address of ' + esc(z.name) + '" placeholder="Type their email" value="' + esc(z.to) + '"><div class="nx-help">' + esc(z.s.first_name || z.name) + ' has no working email in Yatra. This also saves it to their record.</div>' : '<b>' + esc(z.name) + '</b> <span class="nx-muted">' + esc(z.to) + '</span>') +
      '</dd><dt>From</dt><dd>Student Centre <span class="nx-muted">studentcentres2020@gmail.com</span></dd><dt>Subject</dt><dd>' + (z.text == null ? '<span class="nx-muted">Preparing…</span>' : edit ? '<input class="nx-in" id="cmSub" maxlength="200" aria-label="Subject" value="' + esc(z.sub) + '">' : esc(z.sub)) + '</dd></dl>' +
      (z.fail ? '<div class="nx-err" role="alert">' + esc(z.fail) + ' <button type="button" class="nx-btn sm" data-cma="retry">Try again</button></div>' : z.text == null ? '<div class="cm-mail" aria-busy="true"><div class="nx-skel" style="width:30%"></div><div class="nx-skel" style="width:90%;margin-top:14px"></div><div class="nx-skel" style="width:45%;margin-top:14px"></div></div>'
        : edit ? '<textarea class="nx-ta" id="cmBody" aria-label="Message" maxlength="8000">' + esc(z.text) + '</textarea>' : '<div class="cm-mail" tabindex="0" role="group" aria-label="The email">' + z.text.trim().split(/\n{2,}/).map(p => '<p>' + bold(p).replace(/\n/g, '<br>') + '</p>').join('') + '</div>');
    const n = left().length;
    foot.innerHTML = '<button type="button" class="nx-btn quiet" data-cma="edit" style="margin-right:auto">' + ico(edit ? 'check' : 'edit') + (edit ? 'Show preview' : 'Edit wording') + '</button><button type="button" class="nx-btn" data-cma="later">Not now</button><button type="button" class="nx-btn primary' + (busy ? ' busy' : '') + '" data-cma="send">' + (busy ? 'Sending…' : n > 1 ? 'Send ' + n + ' emails' : left().some(y => y.again) ? 'Send it again' : 'Send email') + '</button>';
    $$('button', foot).forEach(b => { b.disabled = busy || (b.dataset.cma !== 'later' && !ready()); });
    $$('input,textarea,[data-cmi]', body).forEach(e => { e.disabled = busy; });
  }
  async function send() {
    if (busy) return; keep(); err = '';
    const wrong = left().find(z => (z.bad && !vEmail(z.to)) || !String(z.sub || '').trim() || !String(z.text || '').trim());
    if (wrong) { at = st.indexOf(wrong); const mail = wrong.bad && !vEmail(wrong.to); err = mail ? 'Type a full email address first.' : 'The subject and message cannot be empty.'; if (!mail) edit = true; draw(); errorModal(err, 'Check this first', () => { const f = $(mail ? '#cmTo' : '#cmBody', body); if (f) f.focus(); }); return; }
    busy = true; m.saving = Date.now(); draw(); const went = [];
    for (const z of left()) {
      m.saving = Date.now();
      try {
        z.asked = false;
        if (z.bad) { const to = z.to.toLowerCase(); try { UNDO.mute++; await upd('nex_students', 'id=eq.' + z.s.id, { email: to }); } finally { UNDO.mute--; } z.to = to; z.bad = false; }
        z.asked = true;   /* from here on, no clear answer means it may have gone */
        await fn('nex-send-cash-ack', { payment_id: z.p.id, to: z.to, seen: z.seen, subject: z.sub.trim(), body: z.text.trim(), again: z.again });
        z.sent = true; went.push(z);
      } catch (e) {
        if (e && e.message === 'session') return;
        if (e && e.code === 'sent') { z.sent = true; went.push(z); continue; }   /* somebody else sent it a moment ago: it has gone, which is what was wanted */
        z.maybe = z.asked && !!e && (e.code === 'maybe' || (!e.code && (!e.status || e.status >= 500)));
        if (e && e.code === 'maybe') z.again = true;
        at = st.indexOf(z); err = (st.length > 1 ? z.name + ': ' : '') + (e.message || 'The email did not go.') + (went.length ? ' ' + went.length + ' of ' + st.length + ' sent.' : ''); break;
      }
    }
    busy = false; m.saving = 0;
    if (left().length) { draw(); if (err && !m.gone) errorModal(err, unsure() ? 'It may have gone already' : 'The email was not sent'); return; }
    m.close(); toast(went.length > 1 ? went.length + ' emails sent' : 'Email sent to ' + st[0].to, false, false);
  }
  m.el.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    if (b.dataset.cmi) { keep(); at = Number(b.dataset.cmi); err = ''; return draw(); }
    const a = b.dataset.cma;
    if (a === 'edit') { keep(); edit = !edit; err = ''; draw(); const f = $('#cmBody', body); if (f) f.focus(); }
    else if (a === 'later') m.leave(); else if (a === 'send') send(); else if (a === 'retry') { st[at].fail = ''; draw(); load(st[at]); }
  });
  draw(); st.forEach(load); setTimeout(() => { const b = !m.gone && $('[data-cma="later"]', foot); if (b && !m.el.contains(document.activeElement)) b.focus(); }, 40);
  return m;
}
/* the list behind the Overview line: what has not gone, and the latest 200 that are done */
route(/^\/cashemails$/, async () => {
  const [open, done] = await Promise.all([
    selAll('nex_cash_mail', CM_SEL + '&' + CM_OPEN + CM_LIVE + '&order=created_at.desc'),
    sel('nex_cash_mail', CM_SEL + '&status=in.(sent,by_hand,not_needed)&order=updated_at.desc&limit=200')]);
  const go_ = CM.tab !== 'done', rows = go_ ? open : done, find = id => rows.find(x => x.payment_id === id);
  const why = x => cmStuck(x) ? ['warn', 'May have gone. Check the Sent folder'] : x.status === 'sending' ? ['', 'Sending now'] : !vEmail((x.nex_payments.nex_students || {}).email) ? ['warn', 'No email address'] : x.last_error ? ['warn', x.last_error] : ['', 'Not sent yet'];
  const word = { sent: ['ok', 'Sent'], by_hand: ['', 'Already sent by hand'], not_needed: ['', 'Not needed'] };
  afterRender(() => {
    $$('#cmSeg button').forEach(b => b.onclick = () => { CM.tab = b.dataset.v; render(); });
    $$('#cmList [data-cmdo]').forEach(b => b.onclick = async () => {
      const x = find(b.dataset.id), a = b.dataset.cmdo; if (!x) return;
      if (a === 'ask') return cashMailAsk([x], false);
      $$('button', b.parentNode).forEach(k => { k.disabled = true; });
      try { await api('rpc/nex_cash_mail_mark', { method: 'POST', body: { p_payment: x.payment_id, p_to: a } }); toast(a === 'by_hand' ? 'Marked as already sent' : a === 'open' ? 'Put back' : 'Marked as not needed', false, false); }
      catch (e) { showError(e); }
      render();
    });
  });
  const btn = (a, l, x, cls) => '<button type="button" class="nx-btn sm' + (cls || '') + '" data-cmdo="' + a + '" data-id="' + esc(x.payment_id) + '" aria-label="' + esc(l + ': ' + fullName(x.nex_payments.nex_students || {})) + '">' + l + '</button>';
  return pageHead('mail', 'Payments', 'Cash receipt emails', '') +
    '<div class="nx-card"><div class="nx-toolbar" style="border-top:0"><div class="nx-seg" id="cmSeg"><button type="button" data-v="send" aria-pressed="' + go_ + '">To send <span class="nx-count">' + open.length + '</span></button><button type="button" data-v="done" aria-pressed="' + !go_ + '">Done <span class="nx-count">' + done.length + '</span></button></div></div><div id="cmList">' +
    (rows.length ? '<div class="nx-tablewrap"><table class="nx-table tight nx-trtable"><thead><tr><th>Student</th><th>Amount</th><th>Paid on</th><th>Recorded by</th><th>' + (go_ ? 'Why it has not gone' : 'What happened') + '</th><th><span class="nx-sr">Actions</span></th></tr></thead><tbody>' + rows.map(x => {
      const p = x.nex_payments, s = p.nex_students || {}, w = go_ ? why(x) : word[x.status], moving = x.status === 'sending' && !cmStuck(x);
      return '<tr><td data-l="Student"><a href="#/students/' + esc(s.id) + '"><b>' + esc(fullName(s)) + '</b></a><small class="nx-muted" style="display:block">' + esc((!go_ && x.to_email) || s.email || 'No email address') + '</small></td><td data-l="Amount" class="nx-money">' + money(p.amount) + '</td><td data-l="Paid on">' + esc(fmtDate(p.paid_on)) + '</td><td data-l="Recorded by">' + esc(p.created_by || '–') + '</td><td data-l="Status"><span class="nx-pill ' + w[0] + '">' + esc(w[1]) + '</span>' + (go_ ? '' : '<small class="nx-muted" style="display:block">' + esc([x.handled_by, fmtDT(x.sent_at || x.handled_at || x.updated_at)].filter(Boolean).join(', ')) + '</small>') + '</td><td class="nx-acts"><div class="nx-btnrow">' +
        (moving || x.status === 'sent' ? '' : go_ ? btn('ask', 'Preview and send', x, ' primary') + btn('by_hand', 'Already sent', x) + btn('not_needed', 'Not needed', x) : btn('open', 'Put back', x)) + '</div></td></tr>'; }).join('') + '</tbody></table></div>'
      : empty(go_ ? 'No cash emails waiting' : 'Nothing here yet')) + '</div></div>';
});
