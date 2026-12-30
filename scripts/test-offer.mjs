// The New Year offer (28 Dec 2026): who is asked about on the Follow-ups card, and what the sender allows. The real scripts/edge/nex-send-offer.ts runs here with a pretend database and mailbox: no network, no email. Made-up names.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { stripTypeScriptTypes } from 'node:module';
const read = f => fs.readFileSync(f, 'utf8'), stu = read('pipeline/pl-students.js'), ts = read('scripts/edge/nex-send-offer.ts');
let n = 0; const ok = async (name, f) => { await f(); n++; console.log('ok  ' + name); };
const ID = '00000000-0000-4000-8000-000000000001', KEYS = { SUPABASE_URL: 'http://db', SUPABASE_ANON_KEY: 'a', SUPABASE_SERVICE_ROLE_KEY: 's', NEX_MAIL_URL: 'http://mail', NEX_MAIL_KEY: 'k' };
let handler; globalThis.Deno = { env: { get: k => KEYS[k] } }; globalThis.__serve = f => { handler = f; };
const js = stripTypeScriptTypes(ts.replace(/import \{ serve \}[^\n]*\n/, 'const serve = globalThis.__serve;\n')), tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'offer-')), 'offer.mjs'); fs.writeFileSync(tmp, js);
const E = await import('file://' + tmp);
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url'), jwt = 'x.' + b64({ role: 'authenticated', sub: 'u', exp: 4102444800 }) + '.y';
const RealDate = Date; const at = iso => { globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [iso])); } static now() { return new RealDate(iso).getTime(); } }; };
const four = Array.from({ length: 4 }, () => ({ done_by: 'Sam Staff' }));
function world(o) {
  const D = Object.assign({ nex_students: [{ id: ID, first_name: 'ROBIN', email: 'robin@example.com' }], nex_enrolments: [{ stage: 'checklist_sent' }], nex_followups: four, nex_student_paid: [{ paid_total: 0 }], nex_email_log: [], lock: true, act: true, staff: 'Sam Staff', mail: { ok: true, remaining: 90 }, logFails: 0 }, o), W = { mails: [], logs: [], D };
  globalThis.fetch = async (u, x = {}) => {
    const res = (d, s = 200) => new Response(typeof d === 'string' ? d : JSON.stringify(d), { status: s }); if (u === 'http://mail') { W.mails.push(JSON.parse(x.body)); return res(D.mail); }
    const t = u.replace('http://db/rest/v1/', '').split('?')[0]; if (t === 'rpc/yatra_lock_ok') return res(D.lock); if (t === 'rpc/nex_can_act') return res(D.act); if (t === 'rpc/current_staff_name') return res(D.staff); if (t === 'rpc/staff_sign_name') return res('S. Staff');
    if (t === 'nex_email_log' && x.method === 'POST') { if (D.logFails-- > 0) return res({ message: 'no' }, 500); assert.equal(x.headers.Authorization, 'Bearer s'); W.logs.push(JSON.parse(x.body)); return new Response(null, { status: 201 }); }
    if (D[t] === 'bad') return res({ message: 'cannot read' }, 500); return res(D[t]);
  };
  W.call = async (b, tok = jwt) => { const r = await handler(new Request('http://fn', { method: 'POST', headers: { Authorization: 'Bearer ' + tok }, body: JSON.stringify(Object.assign({ student_id: ID }, b)) })); return Object.assign(await r.json(), { status: r.status }); };
  return W;
}
at('2026-12-29T01:00:00Z');
await ok('preview then send: one email to the address on the record, recorded with who sent it and what Yatra wrote', async () => {
  const W = world(), p = await W.call({ preview: true }); assert.equal(W.mails.length, 0); assert.equal(p.to, 'robin@example.com'); assert.match(p.body, /^Dear Robin,\n/); assert.match(p.body, /unsubscribe/); assert.doesNotMatch(p.subject + p.body, /\$|congratulations|limited|\bfee\b/i, 'no prices, nothing that reads like spam');
  assert.ok(p.body.endsWith('Address: Suite 5/5 King St, Rockdale, NSW, 2216')); assert.match(p.body, /Best Regards,\nS\. Staff\nStudent Centre Team/);
  const r = await W.call({ subject: p.subject, body: p.body.replace('Happy', 'Happy') + '', sig: p.sig, orig_subject: p.subject, orig_body: p.body, to: 'someone@else.example' }); assert.equal(r.sent, true); assert.equal(W.mails.length, 1); assert.equal(W.mails[0].to, 'robin@example.com');
  assert.match(W.mails[0].html, /<li style="margin:0 0 6px">Certificate IV in Disability Support<\/li>/); assert.match(W.mails[0].html, /students-center-email-logo/); assert.deepEqual([W.logs[0].kind, W.logs[0].sent_by, W.logs[0].orig_body === p.body, W.logs[0].step], ['offer_ny2027', 'Sam Staff', true, undefined]);
});
await ok('no follow-ups yet: it can still be sent', async () => { const W = world({ nex_followups: [] }), p = await W.call({ preview: true }); assert.equal(p.ok, true); assert.equal((await W.call({ subject: p.subject, body: p.body })).sent, true); assert.equal(W.mails.length, 1); });
await ok('who it is refused for, whatever the page shows', async () => {
  for (const [o, re] of [[{ nex_student_paid: [{ paid_total: 200 }] }, /already paid/], [{ nex_enrolments: [{ stage: null }, { stage: 'not_interested' }] }, /not interested/], [{ nex_email_log: [{ id: 'x' }] }, /already been sent/], [{ lock: false }, /closed/], [{ act: false }, /view-only/], [{ staff: '' }, /who you are/], [{ nex_students: [{ id: ID, first_name: 'R', email: 'not an email' }] }, /valid email/], [{ nex_email_log: 'bad' }, /cannot read/], [{ nex_enrolments: 'bad' }, /cannot read/]]) {
    const W = world(o), r = await W.call({ body: 'Hello there, unsubscribe any time' }); assert.match(r.message, re); assert.notEqual(r.status, 200); assert.equal(W.mails.length, 0, String(re)); assert.equal(W.logs.length, 0);
  }
  const W = world(); assert.equal((await W.call({}, 'x.' + b64({ role: 'anon' }) + '.y')).status, 401); assert.equal((await W.call({ student_id: "1' or 1" })).status, 400); assert.equal(W.mails.length, 0);
});
await ok('it ends after 31 January 2027, Sydney time', async () => {
  at('2027-01-31T12:59:00Z'); assert.equal((await world().call({ preview: true })).ok, true); at('2027-01-31T13:00:00Z'); assert.match((await world().call({ preview: true })).message, /ended/); at('2026-12-29T01:00:00Z');
});
await ok('the unsubscribe line has to stay; typed HTML is only text; a made-up "what Yatra wrote" is not believed', async () => {
  let W = world(), r = await W.call({ body: 'Come and study with us' }); assert.equal(r.error, 'no_unsubscribe'); assert.equal(W.mails.length, 0);
  r = await W.call({ subject: 'Hi\nBcc: x@y.z', body: '<script>x</script> reply unsubscribe', sig: 'nope', orig_subject: 'x', orig_body: 'fake' }); assert.equal(r.sent, true); assert.doesNotMatch(W.mails[0].html, /<script>/); assert.doesNotMatch(W.mails[0].subject, /\n/); assert.match(W.logs[0].orig_body, /^Dear Robin/);
});
await ok('a mailbox that says no is a failure; a record that will not save is not told as one', async () => {
  let W = world({ mail: { ok: false, error: 'daily_limit' } }), r = await W.call({}); assert.equal(r.status, 429); assert.equal(W.logs.length, 0);
  W = world({ logFails: 1 }); r = await W.call({}); assert.equal(r.logged, true); W = world({ logFails: 2 }); r = await W.call({}); assert.equal(r.sent, true); assert.equal(r.logged, false); assert.equal(W.mails.length, 1);
});
globalThis.Date = RealDate;
await ok('the card asks the same question the sender checks', () => {
  const store = {}, i = stu.indexOf('const NY_OFFER ='), j = stu.indexOf('async function emailOffer'), g = { today: '2026-12-29', localStorage: { getItem: k => store[k] || null, setItem: (k, v) => { store[k] = v; } }, ME: { viewOnly: false }, LOCK: { vo: 'vo' }, lockIf: a => a ? '' : ' data-lock', ico: () => '', esc: String, fmtDate: String, fuLead: c => c.followups.filter(f => f.kind === 'lead_cycle') };
  vm.createContext(g); vm.runInContext('const sydToday = () => today, vsIs = () => false;\n' + stu.slice(i, j), g); const R = s => vm.runInContext(s, g);
  assert.deepEqual([R('NY_OFFER.kind'), R('NY_OFFER.ends'), [...R('NY_OFFER.off')].join()], [E.KIND, E.ENDS, E.OFF.join()]);
  const c = o => Object.assign({ s: { id: 'p1', email: 'a@b.co' }, isStudent: false, enr: [{ stage: 'checklist_sent' }], fuMails: [], followups: four.map(f => ({ kind: 'lead_cycle', done_at: 'x', done_by: f.done_by })) }, o), box = R('nyOfferBox');
  assert.match(box(c()), /Send the New Year offer email\?/); for (const l of [c().followups.slice(1), []]) { const h = box(c({ followups: l })); assert.match(h, /data-a="nyOffer"[^>]*>Send New Year offer/, 'before the 4th follow-up: a small button'); assert.doesNotMatch(h, /email\?/); } assert.equal(box(c({ isStudent: true })), ''); assert.equal(box(c({ enr: [{ stage: 'not_interested' }] })), ''); assert.equal(box(c({ s: { id: 'p1', email: '' } })), '');
  assert.match(box(c({ fuMails: [{ kind: 'offer_ny2027', sent_at: 'today', sent_by: 'Sam' }] })), /offer sent today by Sam/); assert.doesNotMatch(box(c({ fuMails: [{ kind: 'offer_ny2027', sent_at: 'today' }] })), /<button/);
  R('nyOfferNo')('p1', true); assert.doesNotMatch(box(c()), /email\?/); assert.match(box(c()), /Send New Year offer/, 'still one press away'); assert.match(box(c({ s: { id: 'p2', email: 'a@b.co' } })), /email\?/); g.today = '2027-02-01'; assert.equal(box(c()), '');
  assert.match(read('.github/workflows/check.yml'), /test-offer\.mjs/);
});
console.log(n + ' passed');
