// The class confirmation email has the welcome email's card and one logo; the wording stays plain (no bank details, prices or links) and the text and HTML versions say the same thing.
import { readFileSync } from 'fs';
import assert from 'assert/strict';
import { stripTypeScriptTypes } from 'module';
const src = readFileSync(new URL('./edge/class-confirm-email.ts', import.meta.url), 'utf8');
const url = t => 'data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(t)).toString('base64'), tpl = readFileSync(new URL('./edge/email-template.ts', import.meta.url), 'utf8');
const m = await import(url(src.replace('"./template.ts"', JSON.stringify(url(tpl))))), html1 = m.classConfirmHtml('Robin', '09/01/2027', '9', {}, 'S. Sample');
const info = { iso: '2027-01-09', span: '11 AM - 4 PM', lines: ['First Aid: 11 AM - 1 PM', 'CPR: 2 PM - 4 PM'] };
for (const c of [info, { iso: '2027-01-09' }]) {
  const text = m.classConfirmText('Robin', '09/01/2027', '8:45 AM - 5 PM', c), html = m.classConfirmHtml('Robin', '09/01/2027', '8:45 AM - 5 PM', c);
  for (const t of [text, html]) {
    assert(!/BSB|062235|11104627|\$\d|account n|date of birth|screenshot|<a |https?:/i.test(t.replace(/<img [^>]*>/, '')));
    assert(t.includes('Saturday 09/01/2027') && t.includes('0402 462 830') && t.includes('attached PDF') && t.includes(c.span || '8:45 AM - 5 PM'));
    assert.equal(t.includes('CPR: 2 PM - 4 PM'), !!c.lines);
  }
  const plain = html.replace(/<li[^>]*>/g, '\n* ').replace(/<br>|<\/p>/g, '\n').replace(/<[^>]+>/g, '').replace(/&quot;/g, '"');
  assert.equal(plain.replace(/\s+/g, ' ').trim(), text.replace(/\s+/g, ' ').trim());
}
const wel = readFileSync(new URL('./edge/welcome-email.ts', import.meta.url), 'utf8'), frame = /<table role="presentation" width="100%"[\s\S]*?text-align:left">/;
assert.equal(frame.exec(html1), null, 'no card: it looks typed by hand (the designed one went to spam)'); assert(frame.exec(wel), 'the welcome email keeps its card');
assert.equal((m.classConfirmHtml('Robin', '09/01/2027', '9').match(/<img /g) || []).length, 0);
// signed by whoever sends it, in their own sign-off style, and just the team when nobody is known
assert(html1.includes('Kind regards,<br><b>S. Sample</b><br><b>First Aid Team</b>') && /firstaidcpr\.oscarstraining@gmail\.com/.test(html1));
assert(m.classConfirmText('Robin', '09/01/2027', '9').includes('Kind regards,\nFirst Aid Team'));
assert(!m.classConfirmHtml('Robin', '09/01/2027', '9', {}, '<img src=x>').includes('<img src=x'));
assert(!m.classConfirmHtml('<b>x', '09/01/2027', '9').includes('<b>x'));
assert.equal(m.classConfirmSubject('09/01/2027', '2027-01-09'), 'Your First Aid and CPR class on Saturday 09/01/2027');
// the course and fee of the one student, from their own enrolment
{ const f = m.classCourseFee, c3 = { id: 'a', fee: 1180, nex_qualifications: { name: 'Certificate III in Sample Support', code: 'C3', default_fee: 1300 } }, c4 = { id: 'b', fee: null, nex_qualifications: { name: 'Certificate IV in Sample [First name] **Support**', code: 'C4', default_fee: 1500 } }, INC = '\n**Included:** First Aid, CPR and Manual Handling';
  assert.equal(f({ enrolments: [c3] }), '**Your course:** Certificate III in Sample Support\n**Course fee:** $1,180' + INC, 'the fee agreed on the enrolment, not the usual one');
  assert.equal(f({ enrolments: [c3, c4], enrolmentId: 'b' }), '**Your course:** Certificate IV in Sample First name Support\n**Course fee:** $1,500' + INC, 'the booking says which; no fee yet = the usual fee; nothing in a name can act as a tag or bold');
  for (const o of [{ enrolments: [c3, c4] }, { enrolments: [] }, { enrolments: null }, {}, { enrolments: [c3], classOnly: true }]) assert.equal(f(o), '**Fee:** please ask us how much to pay');
  const ain = fee => ({ id: 'n', fee, nex_qualifications: { name: 'AIN course (Cert III or IV)', code: 'AIN-PLACEHOLDER', default_fee: 1500 } }); assert.match(f({ enrolments: [ain(1500)] }), /Certificate III or IV\)\n\*\*Course fee:\*\* \$1,300 for Certificate III or \$1,500 for Certificate IV\n/); assert.match(f({ enrolments: [ain(1180)] }), /fee:\*\* \$1,180\n/);
  assert.equal(f({ enrolments: [c3], agent: true }), '**Your course:** Certificate III in Sample Support' + INC, 'an agent student is told the course, never a fee'); assert.equal(f({ enrolments: [], agent: true }), ''); assert.match(f({ enrolments: [{ id: 'x', fee: 0, nex_qualifications: { name: 'Bakery', default_fee: null } }] }), /fee:\*\* please ask us before you pay$/); assert.equal(f({ enrolments: [{ id: 'u', fee: 125, nex_qualifications: { name: 'HLTAID011 Provide First Aid', default_fee: 125 } }] }), '**Your course:** HLTAID011 Provide First Aid\n**Course fee:** $125', 'a unit does not say Included'); }
// a student who came through an agent gets nothing about payment, whatever the saved wording is (made-up bank details)
{ const W = 'Dear [First name],\n\n**Date:** [Class date]\n**Fee:** pay on the day\n\n[Sections]\n\n**Please arrive 10 to 15 minutes early** to register.\n\n**Payment:** please pay the day before.\n\n[Course and fee]\n\n**Bank:** Sample Bank\n**BSB:** 000 000\n**Reference:** your name\n\nPlease reply with a screenshot once you have paid.\n\nPlease **reply "Yes"** to this email.\n\nAny questions, including about payment, reply here or call **0400 000 000**.\n\nKind regards,\n[Staff name]\n**Phone:** 0400 000 000';
  const o = m.classNoPayment(W); assert.equal(o, 'Dear [First name],\n\n**Date:** [Class date]\n\n[Sections]\n\n**Please arrive 10 to 15 minutes early** to register.\n\n[Course and fee]\n\nPlease **reply "Yes"** to this email.\n\nAny questions, reply here or call **0400 000 000**.\n\nKind regards,\n[Staff name]\n**Phone:** 0400 000 000');
  assert.equal(m.classNoPayment('Pay this: [Course and fee]\n\nBye'), '[Course and fee]\n\nBye'); }
const fn = readFileSync(new URL('./edge/nex-send-class-confirm.ts', import.meta.url), 'utf8');
stripTypeScriptTypes(fn);
// what they have already paid is known (26 Dec 2026)
{ const q = { name: 'Certificate III in Sample Support', code: 'C3', default_fee: 1300 }, e = { id: 'a', fee: 1300, nex_qualifications: q }, two = [e, { id: 'b', fee: 500, nex_qualifications: q }], pay = (amount, enrolment_id = 'a', verify_status = 'confirmed') => ({ amount, enrolment_id, verify_status }), g = o => m.classPaid({ enrolments: [e], refunds: [], pays: [], ...o });
  assert.deepEqual(g({ pays: [pay(800), pay(500, null)] }), { paid: 1300, waiting: 0, full: true, enough: true }); assert.deepEqual(g({ pays: [pay(1300)], refunds: [{ enrolment_id: 'a', amount: 100 }] }), { paid: 1200, waiting: 0, full: false, enough: true });
  assert.deepEqual(g({ pays: [pay(1300, 'a', 'pending_verification')] }), { paid: 0, waiting: 1300, full: false, enough: false }, 'not checked yet is never called paid'); assert.equal(g({ pays: [{ ...pay(1300), voided_at: 'x' }] }).full, false);
  assert.equal(g({ enrolments: two, enrolmentId: 'a', pays: [pay(1300, null)] }).paid, null, 'could be for either course'); assert.equal(g({ enrolments: two, enrolmentId: 'a', pays: [pay(1300, 'b')] }).paid, 0); assert.equal(g({ pays: null }).full, false); assert.equal(g({ refunds: null }).full, false); assert.equal(g({ classOnly: true, pays: [pay(1300)] }).full, false);
  { const k = o => g(o).enough; assert.equal(k({ pays: [pay(500)] }), true, '$500 is enough'); assert.equal(k({ pays: [pay(499)] }), false); assert.equal(k({ pays: [pay(166.67), pay(166.67), pay(166.66)] }), true, 'cents'); assert.equal(k({ pays: [pay(200), pay(300, null)] }), true); assert.equal(k({ pays: [pay(500)], refunds: [{ enrolment_id: 'a', amount: 50 }] }), false, 'a refund is taken off'); assert.equal(k({ pays: [pay(500, 'a', 'pending_verification')] }), false, 'not checked yet');
    assert.equal(k({ enrolments: two, enrolmentId: 'b', pays: [pay(900, 'a')] }), false, 'paid on their other course'); assert.equal(k({ enrolments: two, enrolmentId: 'a', pays: [pay(500, 'a'), pay(100, null)] }), true, 'surely on this one'); assert.equal(k({ enrolments: two, pays: [pay(900, 'a')] }), true, 'the booking names no course'); assert.equal(k({ enrolments: two, pays: [pay(300, 'a'), pay(300, 'b')] }), false);
    assert.equal(k({ pays: null }), false); assert.equal(k({ refunds: null, pays: [pay(900)] }), false); assert.equal(k({ classOnly: true, pays: [pay(900)] }), false); assert.equal(k({ enrolments: [{ ...e, nex_qualifications: { ...q, code: 'AIN-PLACEHOLDER' } }], pays: [pay(500)] }), true); }
  assert.equal(g({ enrolments: [{ ...e, nex_qualifications: { ...q, code: 'AIN-PLACEHOLDER' } }], pays: [pay(1300)] }).full, false, 'the certificate is not chosen, so the fee is not final');
  assert.match(m.classCourseFee({ enrolments: [e], paid: 500 }), /fee:\*\* \$1,300\n\*\*Paid so far:\*\* \$500\n\*\*Left to pay:\*\* \$800\n/); for (const paid of [0, null]) assert.doesNotMatch(m.classCourseFee({ enrolments: [e], paid }), /so far|Left/); }
assert(/noPay = agent \|\| money\.full \|\| money\.enough;/.test(fn)); assert(/course_type === "class_only"/.test(fn), 'the word Yatra uses'); assert(/wantsFee \?/.test(fn)); assert(/etMake\(noPay \? \{ \.\.\.tpl, body: classNoPayment\(tpl\.body\) \} : tpl,/.test(fn)); assert(/rec\.agent_id\) \|\| own\.some/.test(fn));
assert(!/draft\(|062235|11104627/.test(fn));
console.log('class confirmation email: ok');
