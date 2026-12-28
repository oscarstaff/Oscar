// Tests for Yatra admins = hub admins inside Yatra (19 Dec 2026): pl-core (canVoidPay, canDecideTransfer, payMine), pl-payments (payActions: never your own
// payment), pl-teamreport (weekly report lead), pl-admin (wording), and the SQL file scripts/sql/yatra-admin-parity.sql. Network and database are stubbed. Names are made up.
// The database side is proved on a throwaway Postgres: sh scripts/scratch-pg/run-admin-parity.sh
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const read = f => fs.readFileSync(f, 'utf8');
const stub = () => new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => '' : stub(), apply: () => stub(), set: () => true });
const ctx = vm.createContext({
  console, document: stub(), window: stub(), navigator: {}, sessionStorage: { getItem() { return null; }, setItem() {} }, localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
  setTimeout, clearTimeout, setInterval() {}, route() {}, fetch: async () => { throw new Error('network is stubbed'); }, Element: { prototype: {} }, location: { hash: '' }, history: {},
  URLSearchParams, HRS: { locked: false }, BroadcastChannel: class { addEventListener() {} postMessage() {} close() {} }
});
['pl-core', 'pl-ui', 'pl-payments', 'pl-students'].forEach(f => vm.runInContext(read('pipeline/' + f + '.js'), ctx, { filename: f }));
vm.runInContext('payMyUid = () => "u-me"; this.T = { ME, payActions, payMine, canVoidPay, canDecideTransfer, canVerify, LOCK }', ctx);
const T = ctx.T;
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok  ' + name); };
const asRole = o => Object.assign(T.ME, { admin: false, hub: false, team: '', viewOnly: false, name: 'Test Person' }, o);
const P = o => Object.assign({ id: 'p1', student_id: 's1', enrolment_id: 'e1', amount: 100, paid_on: '2026-12-01', verify_status: 'confirmed', method: 'Cash', payer_name: 'Test Student Alpha' }, o);
const btn = (h, attr) => (h.match(new RegExp('<button[^>]*' + attr + '[^>]*>')) || [''])[0];

t('a Yatra admin can void, restore, delete and decide transfers; Processing and Accounts cannot; view-only never', () => {
  asRole({ admin: true, hub: false }); assert.equal(T.canVoidPay(), true); assert.equal(T.canDecideTransfer(), true);
  asRole({ admin: true, hub: true }); assert.equal(T.canVoidPay(), true); assert.equal(T.canDecideTransfer(), true);
  asRole({ team: 'Processing' }); assert.equal(T.canVoidPay(), false); assert.equal(T.canDecideTransfer(), false);
  asRole({ team: 'Accounts' }); assert.equal(T.canVoidPay(), false); assert.equal(T.canDecideTransfer(), false);
  asRole({ admin: true, viewOnly: true }); assert.equal(T.canVoidPay(), false); assert.equal(T.canDecideTransfer(), false);
});
t('payMine: only a payment whose created_uid is mine; an import (no created_uid) is never mine', () => {
  assert.equal(T.payMine(P({ created_uid: 'u-me' })), true);
  assert.equal(T.payMine(P({ created_uid: 'u-other' })), false);
  assert.equal(T.payMine(P({ created_uid: null })), false); assert.equal(T.payMine(null), false);
});
t('Verify and Not found are locked on a bank payment I added, with the reason; open on someone else\'s', () => {
  asRole({ admin: true });
  let h = T.payActions(P({ method: 'Bank transfer', verify_status: 'pending_verification', created_uid: 'u-me' }), 'verify');
  assert.match(btn(h, 'data-vok'), /aria-disabled="true"/); assert.match(btn(h, 'data-vok'), /Someone else verifies a payment you added/); assert.match(btn(h, 'data-vno'), /aria-disabled="true"/);
  h = T.payActions(P({ method: 'Bank transfer', verify_status: 'pending_verification', created_uid: 'u-other' }), 'verify');
  assert.ok(!/aria-disabled/.test(btn(h, 'data-vok')));
  asRole({ team: 'Enrolment' }); h = T.payActions(P({ method: 'Bank transfer', verify_status: 'pending_verification', created_uid: 'u-me' }), 'verify');
  assert.match(btn(h, 'data-vok'), /Accounts team only/, 'a person without the role still sees the role reason');
});
t('Handover checked is locked on cash I added, with the reason; open on someone else\'s and on imports', () => {
  asRole({ admin: true });
  let h = T.payActions(P({ handover_status: 'awaiting', created_uid: 'u-me' }), 'cash');
  assert.match(btn(h, 'data-hand'), /aria-disabled="true"/); assert.match(btn(h, 'data-hand'), /A different admin checks cash you added/);
  h = T.payActions(P({ handover_status: 'awaiting', created_uid: 'u-other' }), 'cash'); assert.ok(!/aria-disabled/.test(btn(h, 'data-hand')));
  h = T.payActions(P({ handover_status: 'awaiting', created_uid: null }), 'cash'); assert.ok(!/aria-disabled/.test(btn(h, 'data-hand')));
});
t('team report: the weekly lead sections are hub admins, or the lead of that team (not every Yatra admin)', () => {
  const src = read('pipeline/pl-teamreport.js');
  assert.match(src, /const isLead = ME\.hub \|\| \(\(me\.shiftAdmin \|\| me\.shiftops\) && tKey\(me\.team\) === tKey\(team\)\);/);
  assert.ok(!/const isLead = ME\.admin/.test(src));
  assert.match(src, /const teamPick = ME\.hub && teams\.length > 1/); assert.match(src, /const canEnter = ME\.hub \|\|/); assert.ok(!/ME\.admin/.test(src), 'no Yatra-admin-wide team access left');
});
t('Admin page: choosing admins stays hub-only, and the card says what a Yatra admin can and cannot do', () => {
  const a = read('pipeline/pl-admin.js');
  assert.match(a, /function yaCard\(\) \{\n  if \(!ME\.hub\) return '';/);
  assert.match(a, /their payments wait for verification, their cash waits for another admin to check the handover, and they cannot choose admins/);
});
t('no screen still says only hub admins can void, delete, restore or decide a transfer', () => {
  const s = ['pl-payments', 'pl-core'].map(f => read('pipeline/' + f + '.js')).join('\n');
  assert.ok(!/Only hub admins can (void|delete|restore|decline|check)/.test(s)); assert.ok(!/different hub admin/.test(s)); assert.ok(!/Only a hub admin can/.test(s));
  assert.ok(!/ME\.hub \? ' You are a hub admin/.test(s));
});
t('auto-verify and the hub-only cash wording stay as they were', () => {
  const s = read('pipeline/pl-core.js'); assert.match(s, /Added by a hub admin, so no second person checked the handover/); assert.match(s, /: ME\.hub && PAYX\.auto \? 'Cash you record is verified at once/);
});
t('the SQL: every change is checked against the live text, backed up, reversible, and leaves admin choice and auto-verify alone', () => {
  const q = read('scripts/sql/yatra-admin-parity.sql');
  assert.match(q, /^-- NOT APPLIED until Sanny says go/); assert.match(q, /\nbegin;\n[\s\S]*\ncommit;\n/);
  assert.match(q, /if n <> r\.c then raise exception/); assert.match(q, /zz_admin_parity_bak/); assert.match(q, /revoke all on public\.zz_admin_parity_bak from anon, authenticated;/);
  assert.match(q, /-- ROLLBACK/); assert.ok(!/guard_staff_admin_flags\(|nex_pay_auto_verify\(/.test(q.split('\nbegin;')[1]), 'neither function is touched');
  ['nex_approve_payment_transfer', 'nex_decline_payment_transfer', 'nex_delete_payment', 'nex_void_payment', 'nex_move_payment', 'nex_request_payment_transfer', 'nex_undo_payment_event', 'nex_verify_payment', 'nex_verify_cash_handover', 'team_lead_ok', 'nex_pay_status']
    .forEach(f => assert.match(q, new RegExp("array\\['public\\." + f + '\\(')));
});
t('index.html loads the new Yatra version, and the check workflow runs this file', () => {
  assert.match(read('index.html'), /nex\.html\?v=373/); assert.match(read('.github/workflows/check.yml'), /test-adminparity\.mjs/);
});
console.log('test-adminparity: all ' + n + ' tests passed');
/* Self-Requests: the row spacing has to beat the general .nx-table td rule, which had set it to 0 (28 Dec 2026) */
{ const h = fs.readFileSync('nex.html', 'utf8'), p = fs.readFileSync('pipeline/pl-placement.js', 'utf8'); assert.match(h, /\.nx-table\.nx-reqs td\{height:auto;padding-top:12px/); assert.match(p, /<th>Received<\/th>/); assert.match(p, /id="plChips"/); assert.match(p, /const chips = async/); assert.match(p, /nex_students\(id,first_name,last_name,phone,email\)\)&order=created_at\.desc/); }
{ const p = fs.readFileSync('pipeline/pl-placement.js', 'utf8'), f = p.slice(p.indexOf('function sydMidnight'), p.indexOf('const plWhen')); const m = vm.runInNewContext("const TZ='Australia/Sydney';" + f + ';sydMidnight');
  assert.equal(m(0, '2026-12-28'), '2026-12-27T13:00:00.000Z'); assert.equal(m(0, '2026-07-01'), '2026-06-30T14:00:00.000Z'); assert.equal(m(29, '2026-10-20'), '2026-09-20T14:00:00.000Z'); assert.equal(m(0, '2026-10-04'), '2026-10-03T14:00:00.000Z'); assert.equal(m(0, '2027-04-04'), '2027-04-03T13:00:00.000Z'); }
/* the course flag: an AIN enrolment with a real course on the form is flagged, a match or an unsure answer is not (28 Dec 2026) */
{ const p = fs.readFileSync('pipeline/pl-students.js', 'utf8'), f = p.slice(p.indexOf('const QUAL_STOP'), p.indexOf("/* a warning at the top of a person's page")); const Q = { a: 'AIN course (Cert III or IV)', t: 'Certificate III in Individual Support (Ageing/Disability)', q: 'Certificate IV in Ageing Support with Medication' };
  const o = vm.runInNewContext("const esc=x=>x,fmtDate=x=>x,ico=()=>'',lockIf=()=>'',ME={},LOCK={},bigFlag=(t,h,w,b)=>t+'|'+h+'|'+w+'|'+(b||'');" + f + ';({courseGap,courseFlag,reqCourse})', { qualName: k => Q[k] || '' });
  const c3 = 'CHC33021 CERTIFICATE III IN INDIVIDUAL SUPPORT (AGEING / DISABILITY)', c4 = 'CHC43015 CERTIFICATE IV IN AGEING SUPPORT', run = (said, ...q) => o.courseFlag({ formLog: said ? [{ qualification: said, created_at: 'D' }] : [], enr: q.map((k, i) => ({ id: 'e' + i, qualification_id: k })), reqs: [{ note: 'Your Address: 1 St\nWhat Certificate are you enrolled in?: Certificate IV in Ageing Support\nYour Full Name: A', created_at: 'R' }] });
  assert.match(run(c3, 'a'), /^warn\|Set the course.*CERTIFICATE III.*still have <b>AIN course.*data-a="editEnr" data-id="e0"/); assert.match(run(c4, 'a'), /^warn/); assert.equal(run(c3, 't'), ''); assert.equal(run(c3, 'a', 't'), ''); assert.match(run(c4, 't'), /^bad\|Check the course/); assert.match(run(c4, 't', 'a'), /^warn.*data-id="e1"/);
  assert.equal(run('AIN', 'a'), ''); assert.equal(run('Not sure yet', 'a'), ''); assert.equal(run(c3), ''); assert.match(run('', 'a'), /self-sought placement form \(R\).*Certificate IV/); { const one = (said, q, ok) => o.courseFlag({ formLog: [{ qualification: said, created_at: 'D' }], enr: [{ id: 'e', qualification_id: q }], reqs: [], courseOk: ok }), ok = { said: c4, ours: 't' };   /* "Checked, it's correct": hides only the same answer against the same course */
    assert.match(one(c4, 't', null), /data-a="courseOk" data-said="CHC43015/); assert.doesNotMatch(one(c4, 't'), /courseOk/); assert.equal(one(c4 + ' ', 't', ok), ''); assert.match(one('Certificate III in Baking', 't', ok), /^bad/); assert.match(one(c3, 'q', { said: c3, ours: 't' }), /^bad/); assert.match(one(c3, 'a', { said: c3, ours: 'a' }), /^warn/); }
  assert.equal(run('', 'q'), ''); assert.equal(o.courseGap('', Q.a), ''); }
/* a copy button beside the student's email (record and Self-Requests) and the facility's (28 Dec 2026) */
{ const p = fs.readFileSync('pipeline/pl-students.js', 'utf8'), l = p.match(/const mailCopy = (.*);\n/)[1], m = vm.runInNewContext('(' + l + ')', { esc: x => String(x).replace(/"/g, '&quot;').replace(/</g, '&lt;'), ico: () => '' });
  assert.match(m('a@b.com', 'facility'), /data-cm="a@b\.com" aria-label="Copy email: the facility email">Copy email</); assert.equal(m('no', 'facility'), 'no'); assert.match(m('a@b.com', 'x'), /<span>a<wbr>@b\.com<\/span>/); assert.equal(m(null, 'student'), ''); assert.doesNotMatch(m('"><i>@', 'student'), /"><i>/);
  assert.equal((p.match(/fact\('(Email|Second email)', mailCopy\(/g) || []).length, 4); assert.equal((fs.readFileSync('pipeline/pl-placement.js', 'utf8').match(/mailCopy\(/g) || []).length, 3); }
/* the status buttons on Self-Requests are drawn once and only their numbers change, and a short list does not pull the page up (28 Dec 2026) */
{ const p = fs.readFileSync('pipeline/pl-placement.js', 'utf8'), c = p.slice(p.indexOf('const chips = async'), p.indexOf('const load = async')); assert.equal((c.match(/innerHTML/g) || []).length, 1); assert.match(c, /if \(bs\(\)\.length !== list\.length\)/); assert.match(fs.readFileSync('pipeline/pl-motion.js', 'utf8'), /\.nx-seg button, \.nx-rqf button'/); }
/* Leads and Students start from the last numbers when the page draws itself again, and only change a number that is different (28 Dec 2026) */
{ const p = fs.readFileSync('pipeline/pl-students.js', 'utf8'), els = { slFuN: { textContent: '', hidden: true } }, f = p.slice(p.indexOf('const SL_KEEP'), p.indexOf("const SL = { q: ''")); const o = vm.runInNewContext(f + ';({SL_KEEP,slNum})', { $: k => els[k.slice(1)] || null });
  o.slNum('slFuN'); assert.equal(els.slFuN.hidden, true); o.slNum('slFuN', 12); els.slFuN = { textContent: '', hidden: true }; o.slNum('slFuN'); assert.equal(els.slFuN.textContent, 12); assert.equal(els.slFuN.hidden, false); o.slNum('slFuN', 0); assert.equal(els.slFuN.hidden, true); o.slNum('slUfN', 3);
  assert.match(p, /n = Object\.assign\(\{\}, SL_KEEP\.chips\[view\]\); drawChips\(n\)/); assert.match(p, /data-cm="' \+ esc\(s\.email\) \+ '">' \+ ico\('mail'\) \+ 'Copy email/); }
/* Paid and fee: green for verified, red for waiting, and a legend (28 Dec 2026) */
{ const p = fs.readFileSync('pipeline/pl-students.js', 'utf8'), m = vm.runInNewContext(p.slice(p.indexOf('function payMeter('), p.indexOf('const payKey')) + ';payMeter', { money: n => '$' + n }), w = h => [...h.matchAll(/<i( class="wait")? style="width:(\d+)%"/g)].map(x => (x[1] ? 'red' : 'green') + x[2]).join();
  assert.equal(w(m(0, 0, 1180)), ''); assert.match(m(0, 0, 1180), /\$0 of \$1180/); assert.equal(w(m(0, 590, 1180)), 'red50'); assert.match(m(0, 590, 1180), /title="\$0 verified, \$590 waiting to be verified"/); assert.match(m(0, 590, 1180), /class="nx-paywait">\$590 waiting</); assert.doesNotMatch(m(590, 0, 1180), /nx-paywait/); assert.equal(w(m(590, 0, 1180)), 'green50'); assert.equal(w(m(500, 250, 1000)), 'green50,red25'); assert.equal(w(m(1000, 0, 1000)), 'green100'); assert.equal(w(m(1000, 500, 1000)), 'green67,red33'); assert.equal(w(m(0, 10, 1500)), 'red8'); assert.equal(m(0, 0, 0).includes('nx-meter'), false); assert.equal(w(m(200, 0, 0)), 'green100');
  assert.match(p, /p\.verify_status === 'pending_verification' \? waiting : null/); assert.match(p, /payKey\(\) \+ '<div id="slBody">/); }
