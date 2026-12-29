// The cash receipt email (30 Dec 2026). The real scripts/edge/nex-send-cash-ack.ts runs here with a pretend database and mailbox: no network, no email. Made-up people.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import assert from 'node:assert/strict'; import { stripTypeScriptTypes } from 'node:module';
const read = f => fs.readFileSync(f, 'utf8'), ts = read('scripts/edge/nex-send-cash-ack.ts');
let n = 0; const ok = async (name, f) => { await f(); n++; console.log('ok  ' + name); };
const ID = '00000000-0000-4000-8000-000000000001', KEYS = { SUPABASE_URL: 'http://db', SUPABASE_ANON_KEY: 'a', SUPABASE_SERVICE_ROLE_KEY: 's', NEX_MAIL5_URL: 'http://mail', NEX_MAIL5_KEY: 'k', NEX_MAIL_URL: 'http://wrong', NEX_MAIL_KEY: 'w' };
let handler; globalThis.Deno = { env: { get: k => KEYS[k] } }; globalThis.__serve = f => { handler = f; };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cash-')), js = stripTypeScriptTypes(ts.replace(/import \{ serve \}[^\n]*\n/, 'const serve = globalThis.__serve;\n'));
const boot = async name => { const f = path.join(dir, name + '.mjs'); fs.writeFileSync(f, js); return import('file://' + f); }; const E = await boot('one');
const jwt = o => 'x.' + Buffer.from(JSON.stringify(Object.assign({ role: 'authenticated', sub: 'u', exp: 4102444800 }, o))).toString('base64url') + '.y';
function world(o) {
  const D = Object.assign({ row: { status: 'open' }, pay: { amount: 500, paid_on: '2026-12-30', created_by: 'Asha Sample' }, stu: { id: ID, first_name: 'RAM', email: 'ram@example.com', deleted_at: null }, turn: 'ok', act: true, lock: true, mail: { ok: true, remaining: 80 }, finishFails: 0 }, o);
  const W = { mails: [], logs: [], claims: [], ends: [] };
  globalThis.fetch = async (u, x = {}) => {
    const res = (d, s = 200) => new Response(typeof d === 'string' ? d : JSON.stringify(d), { status: s }), svc = () => assert.equal(x.headers.Authorization, 'Bearer s');
    if (u === 'http://wrong') throw new Error('never the other mailbox');
    if (u === 'http://mail') { W.mails.push(JSON.parse(x.body)); if (D.mail === 'lost') throw new Error('reset'); return res(D.mail); }
    const t = u.replace('http://db/rest/v1/', '').split('?')[0];
    if (t === 'rpc/yatra_lock_ok') return res(D.lock); if (t === 'rpc/nex_can_act') return res(D.act); if (t === 'rpc/current_staff_name') return res(JSON.stringify('Ben Example')); if (t === 'rpc/staff_sign_name') return res(JSON.stringify(JSON.parse(x.body).p_name === 'Asha Sample' ? 'Asha S' : 'Ben E'));
    if (t === 'rpc/nex_cash_mail_claim') { svc(); W.claims.push(JSON.parse(x.body)); return res(JSON.stringify(D.turn)); }
    if (t === 'rpc/nex_cash_mail_finish') { svc(); if (D.finishFails-- > 0) return res({ message: 'no' }, 500); W.ends.push(JSON.parse(x.body).p_result); return new Response(null, { status: 204 }); }
    if (t === 'nex_email_log') { svc(); if (D.logBad) return res({ message: 'no' }, 500); W.logs.push(JSON.parse(x.body)); return new Response(null, { status: 201 }); }
    assert.equal(t, 'nex_cash_mail'); assert.notEqual(x.headers.Authorization, 'Bearer s'); return res(D.row ? [Object.assign({}, D.row, { nex_payments: Object.assign({}, D.pay, { nex_students: D.stu }) })] : []);
  };
  W.call = async (b, tok = jwt()) => { const r = await handler(new Request('http://fn', { method: 'POST', headers: { Authorization: 'Bearer ' + tok }, body: JSON.stringify(Object.assign({ payment_id: ID }, b)) })); return Object.assign(await r.json(), { http: r.status }); };
  return W;
}
const seen = { student: ID, amount: '500', paid_on: '2026-12-30' }, msg = { to: 'Ram@example.com', seen, subject: 'Cash Payment Received', body: 'Hi Ram,\n\nThanks.\n\nStudent Centre Team' };
await ok('the wording: first name, the amount, the date the Australian way, signed by whoever recorded it', async () => {
  const W = world(), p = await W.call({ preview: true }); assert.equal(p.subject, 'Cash Payment Received'); assert.equal(p.to, 'ram@example.com'); assert.match(p.body, /^Hi Ram,\n\nThis email is to confirm that we have received your cash payment of \$500 on 30-12-2026\.\n/); assert.match(p.body, /Best Regards,\n\nAsha S\nStudent Centre Team\nP: 0403031343/);
  assert.deepEqual([W.mails.length, W.claims.length], [0, 0]); assert.deepEqual([E.dollars(1250.5), E.dollars(1250), E.dollars('600')], ['$1,250.50', '$1,250', '$600']); assert.equal((await world({ stu: { id: 's', first_name: 'x@y.com', email: 'a@b.co' } }).call({ preview: true })).body.split('\n')[0], 'Hi,');
});
await ok('send: one email from the 2020 mailbox, to the address on the record, and it is written down', async () => {
  const W = world(), r = await W.call(msg); assert.equal(r.sent, true); assert.equal(W.mails.length, 1); assert.deepEqual([W.mails[0].to, W.mails[0].key, W.mails[0].fromName], ['ram@example.com', 'k', 'Student Centre']);
  assert.match(W.mails[0].html, /<b>Student Centre Team<\/b>/); assert.deepEqual(W.ends, ['sent']); assert.deepEqual([W.logs[0].kind, W.logs[0].sent_by, W.logs[0].student_id], ['cash_receipt', 'Ben Example', ID]); assert.deepEqual([W.claims[0].p_to, W.claims[0].p_staff, W.claims[0].p_again], ['ram@example.com', 'Ben Example', false]);
  assert.deepEqual([W.claims[0].p_student, W.claims[0].p_amount, W.claims[0].p_paid_on], [ID, '500', '2026-12-30']); assert.deepEqual((await world().call({ preview: true })).seen, seen);
});
await ok('when it is not this press\'s turn nothing is sent', async () => { for (const t of ['sent', 'busy', 'maybe', 'done', 'gone', 'changed', 'odd']) { const W = world({ turn: t }), r = await W.call(msg); assert.equal(r.http, 409); assert.equal(W.mails.length, 0, t); assert.equal(W.ends.length, 0); assert.equal(r.error, t); assert.ok(r.message.length > 20); } const W = world(); await W.call(Object.assign({ again: 'yes' }, msg)); assert.equal(W.claims[0].p_again, false); });
await ok('a clear no goes back on the list; no clear answer is "may have gone", never "failed"', async () => {
  let W = world({ mail: { ok: false, error: 'daily_limit' } }), r = await W.call(msg); assert.equal(r.http, 429); assert.deepEqual(W.ends, ['open']);
  W = world({ mail: { ok: false, error: 'Invalid recipient' } }); r = await W.call(msg); assert.equal(r.error, 'mail_failed'); assert.deepEqual(W.ends, ['open']);
  for (const mail of ['lost', '<html>error</html>', {}, { ok: false, error: 'Service timed out: Gmail' }, { ok: false }]) { W = world({ mail }); r = await W.call(msg); assert.equal(r.error, 'maybe'); assert.deepEqual(W.ends, ['check']); assert.equal(W.logs.length, 0); }
});
await ok('it went, but the note of it would not save: still told as sent', async () => { let W = world({ finishFails: 1 }), r = await W.call(msg); assert.equal(r.logged, true); W = world({ finishFails: 2, logBad: true }); r = await W.call(msg); assert.equal(r.sent, true); assert.equal(r.logged, false); assert.equal(W.mails.length, 1); });
await ok('what staff read is what goes: another address, or nothing said about what was read, sends nothing', async () => { for (const b of [{ to: 'someone@else.example' }, { to: '' }, { seen: null }, { seen: { student: 'x', amount: '500', paid_on: '2026-12-30' } }, { seen: { student: ID, amount: '500; drop', paid_on: '2026-12-30' } }]) { const W = world(), r = await W.call(Object.assign({}, msg, b)); assert.equal(r.error, 'changed'); assert.equal(W.mails.length + W.claims.length, 0); } });
await ok('who and what is refused', async () => {
  for (const [o, b, http] of [[{ act: false }, msg, 403], [{ lock: false }, msg, 403], [{ stu: { id: 's', first_name: 'A', email: '' } }, msg, 422], [{ row: null }, msg, 409], [{ stu: { id: 's', email: 'a@b.co', deleted_at: 'x' } }, msg, 409], [{}, { subject: '', body: 'x' }, 422], [{}, { subject: 'x', body: ' ' }, 422], [{}, Object.assign({}, msg, { payment_id: "1' or 1" }), 400]]) { const W = world(o), r = await W.call(b); assert.equal(r.http, http, JSON.stringify([o, b])); assert.equal(W.mails.length + W.claims.length, 0); }
  const W = world(); assert.equal((await W.call(msg, jwt({ role: 'anon' }))).http, 401); assert.equal((await W.call(msg, jwt({ exp: 5 }))).http, 401); assert.equal((await world({ stu: { id: 's', first_name: 'A', email: '' } }).call({ preview: true })).to, '');
});
await ok('typed HTML is only text, and the subject is one line', async () => { const W = world(); await W.call({ to: msg.to, seen, subject: 'Hi\nBcc: x@y.z', body: '<img src=x> & hello' }); assert.doesNotMatch(W.mails[0].html, /<img/); assert.doesNotMatch(W.mails[0].subject, /\n/); });
await ok('with no 2020 mailbox nothing is claimed or sent, and no other mailbox is used', async () => { const k = KEYS.NEX_MAIL5_URL; KEYS.NEX_MAIL5_URL = ''; await boot('two'); const W = world(), r = await W.call(msg); assert.equal(r.error, 'not_configured'); assert.equal(W.claims.length, 0); KEYS.NEX_MAIL5_URL = k; });
await ok('the page: every place a cash payment is saved asks, and imports never do', () => {
  const s = read('pipeline/pl-students.js'), p = read('pipeline/pl-payments.js'), e = read('pipeline/pl-emails.js');
  assert.equal((s.match(/cashMailAfter\(/g) || []).length, 2); assert.equal((p.match(/cashMailAfter\(/g) || []).length, 3); assert.match(s, /nCm == null \? '' : att\('#\/cashemails'/); assert.match(e, /again: z\.again/);
  assert.match(read('scripts/sql/cash-mail.sql'), /created_uid is not null/); assert.match(read('.github/workflows/check.yml'), /test-cashmail\.mjs/);
});
fs.rmSync(dir, { recursive: true }); console.log('test-cashmail: ' + n + ' passed');
