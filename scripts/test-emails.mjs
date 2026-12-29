// Tests: Admin > Emails (pipeline/pl-emails.js, scripts/edge/email-template.ts and the four senders). No network, no browser. The SQL is proven by scripts/scratch-pg/run-email-templates.sh.
import fs from 'node:fs'; import vm from 'node:vm'; import mod from 'node:module'; import assert from 'node:assert/strict';
const read = f => fs.readFileSync(f, 'utf8'), strip = s => mod.stripTypeScriptTypes(s), url = s => 'data:text/javascript;base64,' + Buffer.from(s).toString('base64');
const page = read('pipeline/pl-emails.js'), edge = read('scripts/edge/email-template.ts'), block = s => s.slice(s.indexOf('/* SHARED-EMAIL-START'), s.indexOf('/* SHARED-EMAIL-END */'));
const ctx = { console, route() {} }; vm.createContext(ctx); vm.runInContext(page + ';globalThis.X = { ET_TAGS, etProblem, etFill, etSubject, etPlain, etHtml, EM, EM_ORIG, EM_SAMPLE, emWarn };', ctx); const X = ctx.X;
const tplUrl = url(strip(edge)), T0 = await import(tplUrl);
let n = 0; const T = async (name, f) => { await f(); n++; console.log('ok  ' + name); };
await T('the page and the senders share the same code, letter for letter', () => { assert.ok(block(page).length > 3000); assert.equal(block(page), block(edge)); });
await T('every email has a name, tags, a usable original and made-up details for each tag', () => {
  assert.deepEqual(Object.keys(X.EM).sort(), Object.keys(X.ET_TAGS).sort()); assert.deepEqual(Object.keys(X.EM_ORIG).sort(), Object.keys(X.ET_TAGS).sort());
  for (const k of Object.keys(X.EM_ORIG)) { const o = X.EM_ORIG[k]; assert.equal(X.etProblem(k, o.subject, o.body), '', k); X.ET_TAGS[k].forEach(t => assert.ok(X.EM_SAMPLE[t], t)); assert.ok(!/\[/.test(X.etFill(o.subject + '\n\n' + o.body, X.EM_SAMPLE)), k); assert.equal(X.emWarn(k, o.subject, o.body).length, 0, k); }
  const sql = read('scripts/sql/welcome-email-per-course.sql'); Object.keys(X.EM).forEach(k => assert.ok(sql.includes("'" + k + "'")));
});
await T('mistakes are refused: unknown and half tags, empty, long, two-line subject', () => {
  const b = 'Dear [First name], this is long enough.', p = (s, t) => X.etProblem('followup_1', s, t);
  assert.equal(p('Hello there', b), ''); assert.match(p('Hello there', b + ' [Class date]').msg, /not one of the tags/); assert.match(p('Hello there', 'Dear [first name], this is long enough').msg, /not one/); assert.match(p('Hello there', 'Dear [First name, this is long enough').msg, /other half/);
  assert.equal(p('Hi [Phone]', b).field, 'subject'); assert.ok(p('', b) && p('Hello', '') && p('a\nb c', b) && p('x'.repeat(151), b) && p('Hello', 'x'.repeat(8001)) && X.etProblem('nope', 'Hello', b));
});
await T('filling: one pass, empty parts go, a student detail cannot add a tag, bold or HTML', () => {
  assert.equal(X.etFill('A [First name]\n[Staff name]\nB\n\n[Sections]\n\nC', { 'First name': '[Staff name]', 'Staff name': '', 'Sections': '' }), 'A [Staff name]\nB\n\nC');
  assert.equal(T0.etFirst('**Bo<b>b [Year] Smith'), 'Bobb'); const h = X.etHtml(X.etFill('Hi [First name] <script>alert(1)</script> **ok** https://a.test/x?y=1&z="2.', { 'First name': '<img src=x onerror=1>' }), 'class_confirm');
  assert.ok(!/<script|<img src=x/.test(h)); assert.match(h, /<b>ok<\/b>/); assert.match(h, /<a href="https:\/\/a\.test\/x\?y=1&amp;z=/); assert.ok(!/href="[^"]*javascript/i.test(X.etHtml('javascript:alert(1)', 'welcome')));
  { const c = X.etHtml('x', 'class_confirm'); assert.ok(!/<img|<table|background/.test(c), 'the class email looks typed by hand: no card, no picture from the web (it went to spam with them)'); assert.match(X.etHtml('x', 'welcome'), /<table role/); }
});
await T('bank details, a missing signature and a missing name are warned about, not refused', () => {
  assert.match(X.emWarn('class_confirm', 's', 'Dear [First name] BSB: 000000')[0], /bank details/); assert.match(X.emWarn('followup_1', 's', 'Dear [First name]')[0], /Signature/); assert.match(X.emWarn('welcome', 's', 'Dear you')[0], /First name/);
});
/* the originals say what the senders say with no saved row */
const load = async (f, extra = s => s) => import(url(extra(strip(read(f))).replace('"./template.ts"', JSON.stringify(tplUrl)).replace(/^import \{ serve \}.*$/m, 'const serve = () => {};')).replace(/$/, ''));
globalThis.Deno = { env: { get: () => 'x' } };
const norm = s => s.replace(/\s+/g, ' ').trim();
await T('the original wording is what goes out today: class confirmation and every follow-up, in every situation', async () => {
  const c = await load('scripts/edge/class-confirm-email.ts');
  for (const lines of [null, ['First Aid: 11 AM - 1 PM', 'CPR: 2 PM - 4 PM']]) { const o = X.EM_ORIG.class_confirm, v = { 'First name': 'Robin', 'Class date': 'Saturday 09/01/2027', 'Class time': '9 AM - 5 PM', 'Sections': c.classSections(lines), 'Staff name': c.classSigner(lines ? 'Sample Person' : '') };
    assert.equal(X.etPlain(X.etFill(o.body, v)), c.classConfirmText('Robin', '09/01/2027', '9 AM - 5 PM', { iso: '2027-01-09', lines }, lines ? 'Sample Person' : '')); assert.equal(X.etHtml(X.etFill(o.body, v), 'class_confirm'), c.classConfirmHtml('Robin', '09/01/2027', '9 AM - 5 PM', { iso: '2027-01-09', lines }, lines ? 'Sample Person' : '')); assert.equal(X.etSubject(o.subject, v), c.classConfirmSubject('09/01/2027', '2027-01-09')); }
  const f = await load('scripts/edge/nex-send-followup.ts'), G = [[], [{ course: 'Course A', docs: ['Enrolment form', 'Passport'], hasList: true }], [{ course: 'Course A', docs: [], hasList: true }], [{ course: 'Course A', docs: ['Passport'], hasList: true, maybe: ['Payslips'] }, { course: 'Course B', docs: ['Resume'], hasList: true }], [{ course: 'Course C', docs: [], hasList: false }]];
  for (let step = 1; step <= 8; step++) for (const g of G) for (const form of [null, true, false]) for (const x of [{}, { classCourse: true, classNeeded: 'full', outsideSydney: true, received: 2, total: 4 }, { noPlacement: true }]) {
    const d = f.draftEmail(step, 'Robin', g, form, { ...x, sender: 'S. Staff', today: '2026-12-24', since: '2026-01-05' }), w = f.withTemplate(d, X.EM_ORIG[f.followupKey(step)], 'Robin', 'S. Staff'); assert.equal(w.subject, d.subject); assert.equal(w.body, d.body, 'step ' + step); assert.equal(f.followupHtml(w.body, 'S. Staff'), f.followupHtml(d.body, 'S. Staff')); }
  assert.match(f.draftEmail(3, 'Robin', G[1], null, {}).body, /120 hours of placement/); for (let k = 1; k <= 8; k++) for (const g of G) assert.doesNotMatch(f.draftEmail(k, 'Robin', g, null, { noPlacement: true, classCourse: true }).body, /placement/i, 'Placement status No: step ' + k);
  assert.equal(f.withTemplate({ subject: 'a', body: 'b' }, null, 'R', '').body, 'b');
});
await T('the original welcome and placement wording matches what goes out today', async () => {
  const w = await load('scripts/edge/welcome-email.ts'), o = X.EM_ORIG.welcome; assert.equal(o.subject, w.WELCOME_SUBJECT);
  for (const staff of ['S. Staff', '']) assert.equal(norm(X.etPlain(X.etFill(o.body, { 'First name': 'Robin', 'Staff name': staff }))), norm(w.welcomeText('Robin', staff)));
  const p = await load('scripts/edge/placement-docs-email.ts'), txt = h => norm(h.replace(/<(br|\/p|\/li|li|ul|\/ul)[^>]*>/g, ' ').replace(/<[^>]+>/g, '').replace(/&ldquo;|&rdquo;|&quot;/g, '"').replace(/&rsquo;|&#39;/g, "'").replace(/&amp;/g, '&')).replace(/ (\.|,)/g, '$1');
  assert.equal(txt(X.etHtml(X.etFill(X.EM_ORIG.placement_docs.body, { 'First name': 'Robin', Year: '2027' }), 'placement_docs')), txt(p.placementDocsHtml('Robin', '2027')));
});
await T('a saved email that is broken, missing or cannot be read is ignored: the built-in wording goes out', async () => {
  const good = { subject: 'Hello there', body: 'Dear [First name], this is long enough.' };
  assert.deepEqual(await T0.etLoad(async () => [good], 'welcome'), good); assert.equal(await T0.etLoad(async () => [], 'welcome'), null); assert.equal(await T0.etLoad(async () => [{ ...good, body: good.body + ' [Nope]' }], 'welcome'), null); assert.equal(await T0.etLoad(async () => { throw new Error('x'); }, 'welcome'), null);
});
await T('after the review: nothing left to send uses the built-in wording; links in quotes; a name cannot be a link; follow-up bullets and previews match', async () => {
  assert.equal(T0.etMake({ subject: '[Staff name]', body: 'Hello there everyone today' }, 'welcome', { 'Staff name': '' }), null); assert.equal(T0.etMake({ subject: 'Hi', body: '[Sections]' }, 'class_confirm', { Sections: '' }), null);
  assert.ok(X.etHtml('See "https://a.test/x", ok', 'welcome').includes('&quot;<a href="https://a.test/x">https://a.test/x</a>&quot;, ok')); assert.ok(!/<a /.test(X.etHtml(T0.etFirst('https://evil.test/a'), 'class_confirm')));
  assert.ok(X.etProblem('followup_1', 'Hello', 'x'.repeat(6001)) && !X.etProblem('welcome', 'Hello', 'x'.repeat(6001)));
  const f = await load('scripts/edge/nex-send-followup.ts'), h = f.followupHtml('Process:\n* one\n* two', ''); assert.match(h, /Process:<\/p>\n<ul[^>]*><li[^>]*>one<\/li>/); assert.ok(!h.includes('* one'));
  assert.equal(f.withTemplate({ subject: 'a', body: 'b', tags: { Documents: '' } }, { subject: 'Hi there', body: '[Documents]' }, 'R', '').body, 'b'); assert.ok(!page.slice(0, page.indexOf('The cash receipt email')).includes('m.leave()'));
});
await T('a test goes only to the hub admin’s own email: refused for anyone else, when closed, with a bad tag, or with no address', async () => {
  const uid = '11111111-1111-4111-8111-111111111111', jwt = 'x.' + Buffer.from(JSON.stringify({ sub: uid })).toString('base64') + '.x'; let A, mails;
  globalThis.fetch = async (u, o = {}) => { u = String(u); const J = (x, s = 200) => new Response(JSON.stringify(x), { status: s }); if (u === 'https://mail.test/') { mails.push(JSON.parse(o.body)); return J({ ok: true }); } assert.equal(o.headers.Authorization, 'Bearer ' + jwt); if (u.includes('hub_admin')) return J(A.hub, A.hub === 'x' ? 401 : 200); if (u.includes('lock_ok')) return J(A.open); if (u.includes('can_act')) return J(true); if (u.includes('nex_open')) return J(A.inn !== false); assert.ok(u.endsWith('staff_credentials?auth_uid=eq.' + uid + '&select=email')); return J([{ email: A.email }]); };
  const go = async (a, extra) => { A = { hub: true, open: true, email: 'admin@example.com', ...a }; mails = []; return T0.etTest({ SB: 'https://db.test', ANON: 'a', jwt, key: 'welcome', subject: 'Hello there', body: 'Dear [First name], this is long enough.', mailUrl: 'https://mail.test/', mailKey: 'k', fromName: 'F', make: t => T0.etMake(t, 'welcome', { 'First name': 'Robin' }), to: 'student@example.com', ...extra }); };
  let [r, s] = await go({}); assert.equal(s, 200); assert.equal(mails.length, 1); assert.equal(mails[0].to, 'admin@example.com'); assert.match(mails[0].subject, /^Test: /); assert.match(mails[0].text, /Dear Robin/);
  for (const [a, x, st] of [[{ hub: false }, {}, 403], [{ hub: 'x' }, {}, 403], [{ open: false }, {}, 403], [{ inn: false }, {}, 403], [{}, { body: 'Dear [Nope], this is long enough.' }, 400], [{ email: 'x@oscars.local' }, {}, 422], [{}, { jwt: 'junk' }, 401], [{}, { mailUrl: '' }, 503]]) { [r, s] = await go(a, x); assert.equal(s, st); assert.equal(mails.length, 0); }
});
await T('wiring: loaded, on the Emails section, hub admins only, and each sender reads the saved wording', () => {
  assert.match(read('nex.html'), /'pl-admin','pl-emails'/); assert.match(read('pipeline/pl-admin.js'), /adPanel\('emails', emailsCard\(\)/); assert.match(page, /b\.onclick = \(\) => \{ if \(ME\.hub\) emailEdit/); assert.match(read('.github/workflows/check.yml'), /test-emails\.mjs/);
  for (const [f, k] of [['class-confirm', '"class_confirm"'], ['placement-docs', '"placement_docs"'], ['welcome', '"welcome"'], ['followup', 'followupKey(step)']]) { const s = read('scripts/edge/nex-send-' + f + '.ts'); assert.ok(s.includes('etLoad((q: string) => rest(q') && s.includes(k)); assert.ok(s.indexOf('if (b.test)') > 0 || s.indexOf('b.test') > 0); }
  assert.ok(!/toast\([^)]*true\)/.test(page), 'errors never in a toast');
});
await T('payment follow-ups: the original wording is what goes out; amounts are never guessed; which email; only once the documents are done', async () => {
  const f = await load('scripts/edge/nex-send-followup.ts'), base = { name: 'Certificate III in Individual Support', code: 'CERT3-IS', fee: 1300, paid: 0, placement: true, plc: 'plc_interested', min: 500 };
  for (const nn of [1, 2, 3, 7]) for (const o of [{}, { paid: 300 }, { paid: null }, { paid: 500 }, { fee: null }, { agent: true }, { placement: false }, { plc: null }, { plc: 'plc_done' }, { plc: 'confirmed_no_plc' }, { plc: 'confirmed_no_plc', paid: 300 }, { code: 'AIN-PLACEHOLDER', fee: 1500, defaultFee: 1500 }]) for (const who of ['S. Staff', '']) {
    const d = f.paymentDraft(nn, 'Robin', { ...base, ...o }, who), w = f.withTemplate(d, X.EM_ORIG[f.paymentKey(nn)], 'Robin', who); assert.equal(w.subject, d.subject); assert.equal(w.body, d.body); assert.ok(!/\[|undefined|NaN|\u2014/.test(d.body + d.subject)); assert.ok(!/BSB/.test(d.body), 'no bank details in the public code'); }
  const g = o => f.paymentTags({ ...base, ...o }); assert.equal(g({})['Fee details'], 'Amount: $1300'); assert.equal(g({ paid: 300.5 })['Fee details'], 'Amount: $1300\nTotal amount paid so far: $300.50\nOutstanding Balance: $999.50');
  assert.equal(g({ paid: null })['Fee details'], 'Amount: $1300'); assert.equal(g({ paid: 1300 })['Fee details'], 'Amount: $1300'); assert.match(g({ fee: 0 })['Fee details'], /contact us to confirm/); assert.match(g({ code: 'AIN-PLACEHOLDER', fee: 1500, defaultFee: 1500 })['Fee details'], /\$1300 for Certificate III or/);
  assert.equal(g({ agent: true })['Fee details'], 'Amount: as agreed with your agent'); assert.equal(g({ agent: true })['Placement note'], ''); assert.match(g({ paid: 499 })['Placement note'], /\$500/); assert.equal(g({ paid: 500 })['Placement note'], ''); assert.equal(g({ placement: false })['Placement note'], '');
  const r = [[1, 1, '1st follow-up'], [1, 2, '2nd follow-up: Payment'], [1, 3, '3rd follow-up: Payment'], [1, 4, '4th follow-up: Payment - x']].map(([cycle, step, note]) => ({ cycle, step, note })); assert.deepEqual([2, 3, 4].map(s => f.paymentKey(f.paymentNumber(r, 1, s))), ['followup_pay_1', 'followup_pay_2', 'followup_pay_later']); assert.equal(f.paymentNumber(null, 1, 3), 1);
  assert.equal(f.isPaymentFollowup('1st follow-up: Payment', 'docs_completed'), true); assert.equal(f.isPaymentFollowup('1st follow-up: Payment', 'checklist_sent'), false); assert.equal(f.isPaymentFollowup('1st follow-up', 'docs_completed'), false);
  const h = f.followupHtml('The Course <A> here, Course <A>\n\nDESCRIPTION/REFERENCE: x\n\nReference: <img src=x>', '', ['Course <A>']); assert.match(h, /The <b>Course &lt;A&gt;<\/b> here, Course &lt;A&gt;/); assert.match(h, /<b>DESCRIPTION\/REFERENCE: x<\/b>/); assert.ok(!/<img src=x/.test(h));
});
await T('payment follow-ups go by the placement status: No = the full fee, never $500 or paying in parts', async () => {
  const f = await load('scripts/edge/nex-send-followup.ts'), base = { name: 'Certificate III in Individual Support', fee: 1300, paid: 0, placement: true, min: 500 }, out = (nn, o) => { const d = f.paymentDraft(nn, 'Robin', { ...base, ...o }, 'S'); return f.withTemplate(d, X.EM_ORIG[f.paymentKey(nn)], 'Robin', 'S').body; };
  for (const nn of [1, 2, 3]) { const no = out(nn, { plc: 'confirmed_no_plc' }); assert.doesNotMatch(no, /\$500|in parts|arrange placement/); assert.match(no, /without placement/); assert.match(no, /cannot complete the placement component/); assert.match(out(nn, { plc: 'confirmed_no_plc', paid: 300 }), /Total amount paid so far: \$300\nOutstanding Balance: \$1000/); assert.match(out(nn, { plc: 'plc_interested' }), /at least \$500 for our team to arrange placement/); assert.doesNotMatch(out(nn, { plc: 'plc_done' }), /\$500|placement/); assert.match(out(nn, { plc: null }), /confirm whether you want to proceed with placement/); }
  assert.doesNotMatch(out(1, { plc: 'confirmed_no_plc', agent: true }), /placement component/); for (const nn of [1, 2, 3]) assert.doesNotMatch(out(nn, { plc: 'confirmed_no_plc', placement: false }), /placement/i, 'a course with no placement never mentions it'); assert.match(read('scripts/edge/nex-send-followup.ts'), /agent_id,placement_status,/);
});
await T('the sender end to end: a preview of a payment follow-up reads that enrolment only; documents still missing, or a plain follow-up, gets the usual email', async () => {
  let H; globalThis.__serve = h => { H = h; }; const src = strip(read('scripts/edge/nex-send-followup.ts')).replace('"./template.ts"', JSON.stringify(tplUrl)).replace(/^import \{ serve \}.*$/m, 'const serve = globalThis.__serve;'); await import(url(src + '\n// e2e'));
  const S = '11111111-1111-4111-8111-111111111111', F = '22222222-2222-4222-8222-222222222222', jwt = 'x.' + Buffer.from(JSON.stringify({ sub: S, role: 'authenticated', email: 'a@example.com' })).toString('base64') + '.x'; let A;
  globalThis.fetch = async u => { u = String(u); const J = x => new Response(JSON.stringify(x)); const has = k => u.includes(k);
    if (has('yatra_lock_ok')) return J(true); if (has('current_staff_name')) return J('Test Staff'); if (has('staff_sign_name')) return J('T. Staff'); if (has('nex_placement_min_paid')) return J(500);
    if (has('nex_followups?id=')) return J([{ id: F, student_id: S, step: A.step || 1, kind: 'lead_cycle', done_at: null, note: A.note, cycle: 1, enrolment_id: 'e1' }]); if (has('nex_followups?enrolment_id=')) return J([{ cycle: 1, step: 1, note: A.note }]);
    if (has('nex_enrolments?id=')) return J([{ id: 'e1', stage: A.stage, fee: 1500, agent_id: null, placement_status: A.plc, nex_students: { agent_id: A.agent || null }, nex_qualifications: { name: 'Certificate IV in Sample', code: 'CERT4-DIS-MED', default_fee: 1500, doc_group: 'care' } }]);
    if (has('nex_enrolments?student_id=')) return J([{ id: 'e1', stage: A.stage, fee: 1500, qualification_id: 'q', placement_status: A.plc }, ...(A.single ? [] : [{ id: 'e0', qualification_id: 'q0' }])]); if (has('nex_students?')) return J([{ id: S, first_name: 'Robin', email: 'robin@example.com' }]);
    if (has('nex_payments?')) return J(A.pays); if (has('nex_refunds?')) return J([{ amount: 50 }]); if (has('nex_qualifications?')) return J([{ id: 'q', name: 'Certificate IV in Sample', doc_group: 'care' }]); if (has('nex_class_bookings?')) return J(A.book || []); if (has('nex_doc_types?')) return J([{ id: 't1', group_key: 'care', name: 'Passport' }]); return J([]); };
  const go = async a => { A = { note: '1st follow-up: Payment', stage: 'docs_completed', pays: [{ amount: 900, enrolment_id: 'e0' }, { amount: 150, enrolment_id: 'e1' }], ...a }; A.pays = A.pays.map(p => ({ verify_status: 'confirmed', ...p })); return (await H(new Request('https://x.test', { method: 'POST', headers: { Authorization: 'Bearer ' + jwt }, body: JSON.stringify({ student_id: S, step: A.step || 1, followup_id: F, preview: true }) }))).json(); };
  let r = await go({}); assert.equal(r.payment, true); assert.match(r.subject, /^Payment Details$/); assert.match(r.body, /Amount: \$1500\nTotal amount paid so far: \$100\nOutstanding Balance: \$1400/); assert.match(r.body, /T\. Staff/);
  r = await go({ pays: [{ amount: 900, enrolment_id: null }] }); assert.ok(!/paid so far/.test(r.body)); r = await go({ agent: 'a1' }); assert.match(r.body, /as agreed with your agent/);
  r = await go({ plc: 'confirmed_no_plc' }); assert.match(r.body, /without placement/); assert.doesNotMatch(r.body, /\$500/); r = await go({ step: 3, stage: 'checklist_sent', note: '3rd follow-up', plc: 'confirmed_no_plc' }); assert.doesNotMatch(r.body, /placement/i); r = await go({ step: 3, stage: 'checklist_sent', note: '3rd follow-up' }); assert.match(r.body, /120 hours/);
  r = await go({ stage: 'checklist_sent' }); assert.equal(r.payment, false); assert.match(r.subject, /^Remaining Documents$/); r = await go({ note: '1st follow-up' }); assert.deepEqual([r.empty, r.past, r.body], [true, true, ''], 'past the documents: no email');
  /* never asked for money they have paid (26 Dec 2026): $50 has been refunded in every case */
  const W = 'pending_verification', P = (amount, o) => ({ amount, enrolment_id: 'e1', ...o }), sendIt = async () => { const x = await H(new Request('https://x.test', { method: 'POST', headers: { Authorization: 'Bearer ' + jwt }, body: JSON.stringify({ student_id: S, step: 1, followup_id: F }) })); return [x.status, (await x.json()).message]; };
  r = await go({ pays: [P(1550)] }); assert.deepEqual([r.empty, r.pay_stop, r.body], [true, 'settled', '']); let no = await sendIt(); assert.equal(no[0], 409); assert.match(no[1], /paid in full/);
  r = await go({ pays: [P(1549)] }); assert.match(r.body, /Outstanding Balance: \$1\n/);
  r = await go({ pays: [P(500, { verify_status: W })] }); assert.deepEqual([r.empty, r.pay_stop, r.waiting], [true, 'waiting', 500]); no = await sendIt(); assert.equal(no[0], 409); assert.match(no[1], /waiting to be checked/);
  r = await go({ pays: [P(500, { verify_status: W, enrolment_id: 'e0' })] }); assert.ok(r.body && !r.pay_stop, 'a payment waiting on another course does not stop this one');
  r = await go({ pays: [P(500, { verify_status: W, enrolment_id: null })] }); assert.equal(r.pay_stop, 'waiting', 'one on no course might be for this one');
  const third = o => go({ step: 3, stage: 'checklist_sent', note: '3rd follow-up', single: true, ...o });
  r = await third({ pays: [P(1550)] }); assert.match(r.body, /once the placement logbook is completed\./); assert.doesNotMatch(r.body, /payment|balance/i);
  r = await third({ pays: [P(550)] }); assert.match(r.body, /completed and the remaining balance has been paid\./); r = await third({ pays: [P(550, { verify_status: W })] }); assert.match(r.body, /completed and full payment has been made\./);
  r = await third({ pays: [], book: [{ status: 'booked', nex_class_sessions: { class_date: '2099-01-06', kind: 'full' } }] }); assert.match(r.body, /\* Attend your First Aid and CPR class on Tuesday 6 January\./); assert.doesNotMatch(r.body, /Attend the required/);
  r = await third({ pays: [], book: [{ status: 'attended', nex_class_sessions: { class_date: '2026-01-06', kind: 'full' } }] }); assert.doesNotMatch(r.body, /First Aid/);
  /* a real send (the mail script is stubbed): the log keeps the wording that was shown next to what went out, and a made-up "original" is not believed */
  const logs = [], base = globalThis.fetch; globalThis.fetch = async (u, o) => { u = String(u); if (u.includes('nex_can_act')) return new Response('true'); if (u.includes('nex_email_log') && o && o.method === 'POST') { logs.push(JSON.parse(o.body)); return new Response(null, { status: 201 }); }
    if (u === 'x') return new Response(JSON.stringify({ ok: true, remaining: 9 })); return base(u, o); };
  A = { note: '3rd follow-up', stage: 'checklist_sent', pays: [], step: 3 }; const post = async b => (await H(new Request('https://x.test', { method: 'POST', headers: { Authorization: 'Bearer ' + jwt }, body: JSON.stringify({ student_id: S, step: 3, followup_id: F, ...b }) }))).json();
  const pv = await post({ preview: true }); assert.ok(pv.sig && pv.body);
  r = await post({ subject: pv.subject, body: 'Only the resume please', sig: pv.sig, orig_subject: pv.subject, orig_body: pv.body }); assert.equal(r.sent, true, JSON.stringify(r)); assert.deepEqual([logs[0].body, logs[0].orig_body, logs[0].sent_by], ['Only the resume please', pv.body, 'Test Staff']);
  await post({ subject: pv.subject, body: 'x y z', sig: pv.sig, orig_subject: pv.subject, orig_body: 'x y z' }); assert.equal(logs[1].orig_body, pv.body, 'a forged original is replaced by what Yatra writes'); await post({ subject: pv.subject, body: pv.body }); assert.equal(logs[2].orig_body, logs[2].body, 'an app tab from before still gets a record');
});
await T('a returning student is asked only for the course being followed up, never for a finished one', async () => {
  const f = await import(url(strip(read('scripts/edge/nex-send-followup.ts')).replace('"./template.ts"', JSON.stringify(tplUrl)).replace(/^import \{ serve \}.*$/m, 'const serve = () => {};') + '\n// chased'));
  const a = { id: 'old', stage: 'certificate_issued' }, b = { id: 'new', stage: 'incomplete_docs' }, c = { id: 'c', stage: 'checklist_sent' }, ids = (...x) => f.chasedOf(...x).map(e => e.id).join();
  assert.equal(ids([a, b, c], 'new'), 'new'); assert.equal(ids([a, b, c], null), 'new,c'); assert.equal(ids([a, b], 'gone'), 'new'); assert.equal(ids([a], null), 'old'); assert.equal(ids([], null), '');
  const d1 = { id: 'x', stage: 'checklist_sent', enrolled_on: '2026-12-20' }, d2 = { id: 'y', stage: 'checklist_sent', enrolled_on: '2026-12-20' }, d3 = { id: 'z', stage: 'docs_completed', enrolled_on: '2026-12-20' }; assert.equal(ids([d1, d2, d3, b], 'x'), 'x,y', 'two courses on one day share one set');
  const src = read('scripts/edge/nex-send-followup.ts'); assert.match(src, /for \(const e of chased\)/); assert.match(src, /in\.\(\$\{chased\.map/);
  const run = read('scripts/sql/email-payment-wording.sql'); assert.doesNotMatch(run, /BSB|Account number/);
});
await T('after the full check: nothing is asked for that is in, done or not needed; names, classes and paid students', async () => {
  const f = await import(url(strip(read('scripts/edge/nex-send-followup.ts')).replace('"./template.ts"', JSON.stringify(tplUrl)).replace(/^import \{ serve \}.*$/m, 'const serve = () => {};') + '\n// full'));
  const C3 = d => [{ course: 'Certificate III in Sample', docs: d, hasList: true }], tpl = X.EM_ORIG.followup_1, B = (s, k, x = {}) => f.draftEmail(s, 'Robin', C3(k), true, { today: '2026-12-26', classCourse: true, classNeeded: 'full', ...x }).body;
  for (const s of [1, 2, 3]) { const d = f.draftEmail(s, 'Robin', C3([]), true, {}); assert.match(d.body, /Thank you for providing the documents/); assert.doesNotMatch(d.body + d.subject, /still require|reminder/i); assert.equal(f.withTemplate(d, tpl, 'Robin', '').body, d.body); }
  for (const s of [1, 2, 3, 4, 5, 6]) { assert.equal(f.draftEmail(s, 'Robin', C3([]), true, {}).empty, true, 'nothing to ask: no email'); assert.ok(!f.draftEmail(s, 'Robin', C3(['Passport']), true, {}).empty); assert.ok(!f.draftEmail(s, 'Robin', [{ ...C3([])[0], maybe: ['Payslips'] }], true, {}).empty, 'payslips are still asked for'); }
  assert.match(B(1, ['Passport', 'Most recent resume'], { docsSent: true }), /^Dear Robin,\n\nThank you for providing the documents for Certificate III in Sample\.\n\nHowever, to complete your documentation, we still require the following:\n\n1\) Passport\n\n2\) Editable Resume \(Word document\)/); assert.match(B(1, ['Passport']), /This is a follow up regarding the documents/);
  assert.match(B(2, ['One Australian ID (there was a problem with the one we have, please send it again)']), /Bank Card\) \(there was a problem/);
  for (let s = 1; s <= 9; s++) assert.doesNotMatch(B(s, ['Passport']), /[\u2014!]|keeping well|holding you back|happy to help/, 'the team’s wording only');
  assert.match(B(3, ['Passport']), /Attend the required First Aid/); assert.match(B(3, ['Passport'], { booking: { status: 'booked', date: '2026-12-29' } }), /class on Tuesday 29 December/);
  for (const x of [{ booking: { status: 'attended', date: '2026-12-01' } }, { classNeeded: 'none' }, { booking: { status: 'booked', date: '2026-12-20' } }, { classCourse: false }]) assert.doesNotMatch(B(3, ['Passport'], x), /First Aid/);
  for (const x of [{ classCourse: false }, { placementDone: true }, { noPlacement: true }]) assert.doesNotMatch(B(3, ['Passport'], x), /120 hours|logbook/);
  assert.doesNotMatch(B(4, ['Passport'], { booking: { status: 'booked', date: '2026-12-20' } }), /class booking/); assert.match(B(6, ['Passport']), /still interested/); assert.doesNotMatch(B(6, ['Passport'], { paid: true }), /still interested|on hold/);
  const cpr = f.draftEmail(2, 'Robin', [{ course: 'HLTAID009 Sample', docs: [], hasList: false }], null, {}); assert.doesNotMatch(cpr.body, /Passport/); assert.match(cpr.body, /book your class/);
  assert.deepEqual(['ROBIN SAMPLE', 'robin', 'Robin', 'McRobin', "O'ROBIN", 'ROBIN FOR HIS WIFE x@example.com', '', null].map(f.greetName), ['Robin', 'Robin', 'Robin', 'McRobin', "O'Robin", '', '', '']);
  const c = (status, class_date, kind = 'full') => ({ status, nex_class_sessions: { class_date, kind } }), day = '2026-12-26', of = l => f.classOf(l, day);
  assert.equal(of([c('cancelled', '2026-12-30'), c('attended', '2026-12-01')]).booking.status, 'attended'); assert.equal(of([c('no_show', '2026-12-20'), c('booked', '2026-12-29')]).booking.date, '2026-12-29'); assert.deepEqual(of([c('booked', '2026-12-29', 'renewal')]), { booking: null, renewal: true }); assert.equal(of(null).booking, null);
});
console.log(n + ' passed');
