// Tests: the enrolment email per course (scripts/edge/nex-send-welcome.ts, welcome-email.ts) and optional documents. The real sender runs against a made-up database and mailbox. No network.
import fs from 'node:fs'; import mod from 'node:module'; import assert from 'node:assert/strict';
const read = f => fs.readFileSync(f, 'utf8'), url = s => 'data:text/javascript;base64,' + Buffer.from(s).toString('base64'), js = f => mod.stripTypeScriptTypes(read(f));
const mailUrl = url(js('scripts/edge/welcome-email.ts')), tplUrl = url(js('scripts/edge/email-template.ts')), W = await import(mailUrl);
const E = 'Enrolment form', care = [{ name: E }, { name: 'Passport' }], cook = [{ name: E, note: 'x' }, { name: 'Passport', note: null }, { name: 'Restaurant menu' }, { name: 'Payslips', note: 'Last 4 weeks' }, { name: 'Employment contract', only_if: 'optional' }];
assert.equal(W.courseDocList(cook), '1. Passport\n2. Restaurant menu\n3. Payslips (Last 4 weeks)\n\nPlease also send these if you have them:\n* Employment contract'); assert.equal(W.courseDocList([{ name: E }]), ''); assert.equal(W.courseDocList([{ name: 'A [b] <i>' }]), '1. A b i');
let handler, D, mails; globalThis.Deno = { env: { get: k => ({ SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 's', NEX_MAIL_URL: 'https://mail.test/', NEX_MAIL_KEY: 'k' })[k] } }; globalThis.__serve = h => { handler = h; };
globalThis.fetch = async (u, o = {}) => {
  u = String(u); const J = (x, s = 200) => new Response(JSON.stringify(x), { status: s });
  if (u === 'https://mail.test/') { mails.push(JSON.parse(o.body)); return J({ ok: true }); }
  const p = u.replace('https://db.test/rest/v1/', '');
  if (p.startsWith('rpc/cron')) return J(true); if (p.startsWith('rpc/staff_sign')) return J('T. Staff');
  if (p.startsWith('nex_welcome_mail')) { if (o.method === 'PATCH') { const b = JSON.parse(o.body); D.patch.push(b); return J(b.status === 'sending' ? [{}] : null); } return J([{ student_id: 's1', to_email: 'robin@example.com', attempts: 0, created_at: new Date().toISOString(), created_by: 'Test Staff' }]); }
  if (p.startsWith('nex_students')) return J([{ first_name: 'Robin', email: 'robin@example.com', deleted_at: null }]);
  if (p.startsWith('nex_email_templates')) return J(D.tpl[/id=eq\.(\w+)/.exec(p)[1]] || []);
  if (p.startsWith('nex_enrolments')) { assert.match(p, /deleted_at=is\.null.*order=created_at\.desc/); return D.broken ? J({ message: 'down' }, 500) : J(D.enr); }
  if (p.startsWith('nex_qualifications')) return J([D.qual]); if (p.startsWith('nex_doc_types')) { assert.match(p, /active=is\.true/); return J(D.types); } throw new Error(p);
};
await import(url(js('scripts/edge/nex-send-welcome.ts').replace(/import \{ serve \}[^\n]*/, 'const serve = globalThis.__serve;').replace('./email.ts', mailUrl).replace('./template.ts', tplUrl)));
const go = async d => { D = { tpl: {}, enr: [{ qualification_id: 'q' }], qual: { name: 'Certificate III in Commercial Cookery', doc_group: 'cookery' }, types: cook, patch: [], ...d }; mails = []; await handler(new Request('https://x.test', { method: 'POST', headers: { 'x-cron-secret': 'a' }, body: '{}' })); return mails[0]; };
{ const m = await go({}); assert.equal(m.to, 'robin@example.com'); assert.equal(m.subject, W.WELCOME_SUBJECT); assert.match(m.text, /^Dear Robin,\n\nThanks for your interest in Certificate III in Commercial Cookery\./); assert.match(m.text, /1\. Passport\n2\. Restaurant menu\n3\. Payslips \(Last 4 weeks\)\n\nPlease also send these if you have them:\n\* Employment contract\n\n/); assert.match(m.text, /Best Regards,\nT\. Staff\n/); assert.ok(!/[\[\]*]{2}|\[|Aged Care|Enrolment form/.test(m.text)); assert.match(m.html, /<ol start="1".*Restaurant menu/s); }
const std = W.welcomeText('Robin', 'T. Staff');
for (const d of [{ qual: { name: 'Certificate III in Individual Support', doc_group: 'care' }, types: care }, { enr: [] }, { enr: [{ qualification_id: null }] }, { qual: { name: 'Diploma', doc_group: null } }, { types: [] }]) assert.equal((await go(d)).text, std, 'the care email stays as it is');
{ const own = [{ subject: 'Hello [First name]', body: 'Dear [First name], this is our own wording. [Staff name]' }]; assert.match((await go({ tpl: { welcome: own }, enr: [] })).text, /our own wording\. T\. Staff/); assert.match((await go({ tpl: { welcome: own } })).text, /Restaurant menu/, 'the saved care wording is not used for another course');
  assert.equal((await go({ tpl: { welcome_course: [{ subject: 'For [Course]', body: 'Dear [First name], please send:\n\n[Document list]' }] } })).subject, 'For Certificate III in Commercial Cookery'); }
assert.equal(await go({ broken: true }), undefined); assert.equal(D.patch.at(-1).status, 'failed'); assert.equal(D.patch.at(-1).attempts, 1);   /* waits for the next try rather than asking for the wrong documents */
{ const p = read('pipeline/pl-emails.js'), i = p.indexOf('  welcome_course: { subject:'); assert.equal(new Function('return {' + p.slice(i, p.indexOf('\n', i)) + '}')().welcome_course.body, W.COURSE_BODY, 'the same original wording on the page and in the sender'); }
{ const c = read('pipeline/pl-core.js'), f = c.slice(c.indexOf('function docNeed'), c.indexOf('/* the care work document types')), n = new Function('CW', f + ';return docNeed')({ ready: false }); assert.equal(n({ only_if: 'optional' }, {}), 'maybe'); assert.equal(n({ only_if: null }, {}), 'need'); assert.match(read('scripts/edge/nex-send-followup.ts'), /only_if === "optional"\) return "off"/); assert.match(read('scripts/edge/nex-send-followup.ts'), /cwOff && t\.only_if === "care_work"/); }
console.log('test-course-welcome: all passed');
