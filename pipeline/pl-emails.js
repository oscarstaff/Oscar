'use strict';
/* pl-emails.js · Yatra · Admin > Emails: hub admins edit the wording of the emails Yatra sends (table nex_email_templates).
   One of the Yatra files loaded by nex.html (list and order: PL_FILES in the loader). All of them share one global scope.
   No row = the original wording. The four senders in scripts/edge read the same table and fill the tags with the same code. */
/* SHARED-EMAIL-START: this block is the same, letter for letter, in scripts/edge/email-template.ts and pipeline/pl-emails.js (scripts/test-emails.mjs checks it). Plain JavaScript on purpose. */
const ET_TAGS = {
  class_confirm: ['First name', 'Class date', 'Class time', 'Sections', 'Course and fee', 'Staff name'],
  placement_docs: ['First name', 'Year'],
  followup_1: ['First name', 'Signature'],
  followup_2: ['First name', 'Course', 'Document request', 'Signature'],
  followup_3: ['First name', 'Course', 'Missing documents', 'Signature'],
  followup_later: ['First name', 'Course', 'Subject line', 'Opening', 'Documents', 'Class update', 'Closing', 'Signature'],
  followup_pay_1: ['First name', 'Course', 'Fee details', 'Placement note', 'Signature'],
  followup_pay_2: ['First name', 'Course', 'Fee details', 'Placement note', 'Signature'],
  followup_pay_later: ['First name', 'Course', 'Paid note', 'Fee details', 'Placement note', 'Signature'],
  welcome: ['First name', 'Staff name']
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
  const inl = s => etEsc(s).replace(/\*\*([^*\n]+)\*\*/g, key === 'class_confirm' ? '<b style="color:#21477d">$1</b>' : '<b>$1</b>').replace(/https?:\/\/(?:(?!&quot;|&lt;|&gt;)[^\s<])+/g, w => { const u = w.replace(/[.,;:!?)]+$/, ''); return '<a href="' + u + '">' + u + '</a>' + w.slice(u.length); });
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
  const css = 'font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#222222', logo = (f, w, alt) => '<p style="margin:14px 0 0"><img src="https://oscarstaff.github.io/Oscar/assets/' + f + '" width="' + w + '" alt="' + alt + '" style="display:block;width:' + w + 'px;max-width:100%;height:auto;border:0"></p>';
  const sc = logo('students-center-email-logo.png', 190, 'Students Center, Journey to Excellence');
  if (key === 'placement_docs') return '<div style="' + css + '">' + out.join('\n') + logo('otc-email-logo.png', 200, 'Oscars Training Centre') + '</div>';
  const cls = key === 'class_confirm';   /* the class confirmation: the same card as the welcome email, bold words in the blue of the Oscars logo, and that logo because the First Aid Team signs it */
  return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f3f4f6;border-collapse:collapse"><tr><td align="center" style="padding:28px 12px"><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:100%;background-color:#ffffff;border:1px solid #e5e7eb;border-radius:8px;border-collapse:separate"><tr><td style="padding:32px 36px;' + (cls ? css.replace('14px;line-height:1.55;color:#222222', '15px;line-height:1.6;color:#2b2b2b') : css) + ';text-align:left">' + out.join('\n') + (cls ? logo('otc-email-logo.png', 200, 'Oscars Training Centre') : sc) + '</td></tr></table></td></tr></table>';
}
/* SHARED-EMAIL-END */

const EM_CLASS = 'First Aid and CPR class confirmation';
const EM = {
  class_confirm: { name: EM_CLASS, when: 'Sent by the Evershine team with Email confirmation. Signed with the sender’s name.', fnName: 'nex-send-class-confirm' },
  welcome: { name: 'Welcome (enrolment) email', when: 'Goes out when Send the enrolment email is ticked on a new lead.', fnName: 'nex-send-welcome' },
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
  followup_1: { subject: 'Action Required: Outstanding Documents for Enrolment', body: 'Dear [First name],\n\nI hope this email finds you well.\n\nI am following up regarding the required enrolment documents that are due for submission. Please send us the outstanding documents at your earliest convenience so that we can proceed with your enrolment.\n\nIf you have any questions or require assistance with the documentation, please do not hesitate to contact us. We are happy to assist you.\n\n[Signature]' },
  followup_2: { subject: 'Important Reminder: Pending Enrolment Documentation', body: 'Dear [First name],\n\nI hope you are well.\n\nWe are following up regarding your enrolment for the [Course]. [Document request]\n\nIf you have any questions or require assistance, please feel free to contact us.\n\n[Signature]' },
  followup_3: { subject: 'Immediate Action Required to Complete Enrolment', body: 'Dear [First name],\n\nI hope you are well.\n\nThis is a follow-up regarding your [Course] enrolment. Please send any outstanding documents required to finalise your application.\n\n[Missing documents]\n\nIf you are unsure about the process, please refer to the details below:\n\nProcess:\n\n* Attend the required First Aid & CPR training. (1-2 Days)\n* Complete and return the required placement documents. (We will send the requirement list)\n* We will then arrange 120 hours of placement based on availability, timing and location, with your approval.\n* If you are currently studying and unable to commence placement, we can arrange placement around your study break, provided all required documents and information are completed and submitted beforehand. Alternative options may also be available.\n* Your Certificate will be issued once the placement logbook is completed and full payment has been made.\n\nPlease contact us if you require any assistance.\n\n[Signature]' },
  followup_later: { subject: '[Subject line]', body: 'Dear [First name],\n\n[Opening]\n\n[Documents]\n\n[Class update]\n\n[Closing]\n\n[Signature]' },
  followup_pay_1: { subject: 'Good news, [First name]! Your documents are all done', body: 'Hi [First name],\n\nGreat news: we have all your documents for the [Course]. Thank you for getting them to us!\n\nThe next step is your payment. Here is where things are:\n\n[Fee details]\n\n[Placement note]\n\nReply to this email and we will send you our bank details. Please use your full name and your course as the reference.\n\nOnce you\'ve paid, just reply with a screenshot and we\'ll take it from there. Already paid? Thank you! Send us the screenshot so we can match it to you.\n\nWant to pay in parts, or have a question? Reply here or call us on 0481 487 715. We\'re happy to help.\n\n[Signature]' },
  followup_pay_2: { subject: 'A quick reminder about your [Course]', body: 'Hi [First name],\n\nHope you\'re having a good week! Your documents are all in, so we\'re ready for the next step as soon as your payment comes through. Here are the details again to make it easy:\n\n[Fee details]\n\n[Placement note]\n\nReply to this email and we will send you our bank details. Please use your full name and your course as the reference.\n\nOnce you\'ve paid, just reply with a screenshot and we\'ll take it from there. Already paid? Thank you! Send us the screenshot so we can match it to you.\n\nWant to pay in parts, or have a question? Reply here or call us on 0481 487 715. We\'re happy to help.\n\n[Signature]' },
  followup_pay_later: { subject: 'Still keen to start your [Course]?', body: 'Hi [First name],\n\nJust checking in, as we\'d love to have you with us! [Paid note] If money is tight or the timing isn\'t right, that\'s okay. Let us know and we can talk about paying in parts, or put your enrolment on hold until you\'re ready.\n\n[Fee details]\n\n[Placement note]\n\nReply to this email and we will send you our bank details. Please use your full name and your course as the reference.\n\nOnce you\'ve paid, just reply with a screenshot and we\'ll take it from there. Already paid? Thank you! Send us the screenshot so we can match it to you.\n\nWant to pay in parts, or have a question? Reply here or call us on 0481 487 715. We\'re happy to help.\n\n[Signature]' },
  placement_docs: { subject: 'Documents required before your placement', body: 'Dear [First name],\n\nPlease ensure these documents are ready before placement and send them to us as soon as possible. **Your placement waiting time begins once all required documents are submitted.** Please check the **attachment** for help in accessing the online learning modules.\n\n**Required Documents:**\n\n1. **COVID-19 Vaccination Certificate** (an additional COVID vaccine is **not** mandatory). International vaccines must be updated in IHI (students with Medicare can update it in Medicare).\nTo register your vaccine with IHI:\n* Go to myGov: https://my.gov.au\n* Register a new ID\n* Link service to Individual Healthcare Identifier\n* Get an IHI number\n* Go to the nearest GP or pharmacy with your passport, vaccine certificate and IHI number\n\n2. **[Year] Flu Vaccine Proof**\n\n3. **Recent Police Check**: select "Commonwealth Employment" (Reason 37). Apply here: https://afpnationalpolicechecks.converga.com.au/\n\n4. **Australian ID**: photo ID or Australian Driver\'s Licence\n\n5. **Hand Hygiene Certificate**: from the Aged Care modules (Hand hygiene for clinical healthcare workers or Hand Hygiene Hand Dermatitis Online Learning Module). **Not Dental.** Complete here: https://nhhi.southrock.com/cgi-bin-secure/Home.cgi\n\n6. **Basics of Infection Control Module for Aged Care** (not the "Train the Trainer" module). Complete here: https://nhhi.southrock.com/cgi-bin-secure/Home.cgi\n\n7. **NDIS Orientation Module**. Complete here: https://www.ndiscommission.gov.au/workforce/ndis-commission-worker-training-portal/request-access\n\nIf you haven\'t already submitted your **Passport and Visa**, please submit them now as they are requirements for placement.\n\nPlease complete the modules on a **laptop or PC** so the certificates download properly.\n\nIf you have questions, please call us at **0402 608 052**. Thank you.\n\nRegards,\nOscars Training Centre' }
};
/* made-up details for the preview */
const EM_SAMPLE = {
  'First name': 'Robin', 'Staff name': 'S. Staff', 'Class date': 'Saturday 09/01/2027', 'Class time': '11 AM - 4 PM', 'Sections': '**Your sections and times:**\n* First Aid: 11 AM - 1 PM\n* CPR: 2 PM - 4 PM', 'Course and fee': '**Your course:** Certificate III in Individual Support (Ageing/Disability)\n**Course fee:** $1,300\n**Included:** First Aid, CPR and Manual Handling', 'Year': '2027',
  'Course': 'Certificate III in Individual Support', 'Subject line': 'Checking In: Your Certificate III in Individual Support Enrolment',
  'Document request': 'To finalise your enrolment, please provide the following outstanding documents:\n\n1) Passport\n\n2) Resume', 'Missing documents': 'Still outstanding:\n\n1) Passport\n\n2) Resume',
  'Opening': 'I hope you are well. I am following up on your Certificate III in Individual Support enrolment.', 'Documents': 'Thank you for the 3 documents you have sent so far. To finalise your application, we still need:\n\n1) Passport\n\n2) Resume',
  'Class update': 'Your First Aid and CPR class has not been booked yet. Just reply to this email and we will book you into the earliest date.', 'Closing': 'If you have any questions, please reply to this email or call us on 0481487715.',
  'Fee details': 'Course fee: $1,300\nPaid so far: $0\nLeft to pay: $1,300', 'Placement note': 'You don\'t need to pay it all in one go. Once you have paid $500, we can start looking at your placement.', 'Paid note': 'We haven\'t seen your payment yet.',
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
    const s = $('#emSent', m.el); s.hidden = false; s.textContent = 'Test sent to ' + r.to + '. It uses made-up details, and any attachments are left out.'; return false;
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
