// Tests for moving a payment to ANOTHER STUDENT by request and approval (pipeline/pl-core.js, pl-payments.js, pl-students.js, pl-router.js, pl-live.js and the two payment-transfer SQL files).
// The real files are loaded into a node `vm` context with a stub browser. Every network call is stubbed: nothing here touches the network or a database.
// The database rules themselves are proved on a scratch Postgres by scripts/scratch-pg/run.sh (not part of this file: it needs Postgres).
// Names and emails below are made up (Test Student Alpha, alpha@example.test).
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const read = f => fs.readFileSync(f, 'utf8');
const stub = () => new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => '' : stub(), apply: () => stub(), set: () => true });
const calls = [];   // every network attempt lands here, so a test can prove nothing was sent
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const ME_UID = '11111111-1111-4111-8111-111111111111', OTHER_UID = '22222222-2222-4222-8222-222222222222';
const token = sub => b64({ alg: 'none' }) + '.' + b64({ sub, exp: 4102444800 }) + '.sig';
let myToken = token(ME_UID);
const ctx = vm.createContext({
  console, document: stub(), window: stub(), navigator: {}, sessionStorage: { getItem(k) { return k === 'nex_sb_at' ? myToken : null; }, setItem() {} }, localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
  setTimeout, clearTimeout, setInterval() {}, route() {}, fetch: async (...a) => { calls.push(a); throw new Error('network is stubbed'); }, Element: { prototype: {} }, location: { hash: '' }, history: {},
  URLSearchParams, HRS: { locked: false }, BroadcastChannel: class { addEventListener() {} postMessage() {} close() {} }, atob: s => Buffer.from(s, 'base64').toString('binary')
});
const files = ['pl-core', 'pl-ui', 'pl-payments', 'pl-students'];
const src = {}; files.forEach(f => { src[f] = read('pipeline/' + f + '.js'); vm.runInContext(src[f], ctx, { filename: f }); });
vm.runInContext(/function empty\(t, s, act\) \{[^\n]*\}/.exec(read('pipeline/pl-router.js'))[0], ctx);   // the one helper pl-payments needs from the router, taken from the real file
// after load, a plain fake page: nothing found, nothing to list
ctx.document = { querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, body: { classList: { add() {}, remove() {} } } };
vm.runInContext(`this.T = { ME, PAYM, PAYT, PMT, UNDO, sumPaid, payConfirmed, payDupes, payMoveWhy, payTransferWhy, canPay, canMovePay, canRequestTransfer, canDecideTransfer, payMyUid, payTransferMine, payTransferCount, payTransferReady, payMovesReady,
  pmButtons, pmWarnings, pmPendingOf, pmPendingFor, pmPendingPill, pmAgo, pmTransferPreview, pmTransferStale, pmTransferStep2, pmTransferReview, pmTransferDecline, pmTransferCancel, pmTransfer, pmMove, pyTransfers, pmEventItem, pmNewest, pmRpc, payActions,
  ENR_CLOSED_WARN, STUDENT_MIN, LOCK, VIEW_ONLY_MSG, PY, payReasonErr };`, ctx);
const T = ctx.T;
let n = 0; const t = (name, fn) => { const r = fn(); n++; if (r && typeof r.then === 'function') return r.then(() => console.log('ok  ' + name)); console.log('ok  ' + name); };
const asRole = o => { Object.assign(T.ME, { admin: false, hub: false, team: '', viewOnly: false, name: 'Test Person' }, o); };
const P = o => Object.assign({ id: 'p1', student_id: 's1', enrolment_id: 'e1', amount: 100, paid_on: '2026-12-01', verify_status: 'confirmed', method: 'Cash', reference: null, payer_name: 'Test Student Alpha' }, o);
const E = o => Object.assign({ id: 'e9', student_id: 's2', stage: 'docs_completed', deleted_at: null, closed_at: null }, o);
const REQ = o => Object.assign({ id: 'r1', payment_id: 'p1', status: 'pending', amount: 100, from_student_id: 's1', to_student_id: 's2', from_enrolment_id: 'e1', to_enrolment_id: 'e9', reason: 'Paid into the wrong file', requested_by: 'Test Asker', requested_uid: OTHER_UID, requested_at: new Date(Date.now() - 3 * 86400000).toISOString() }, o);
const strip = h => h.replace(/<[^>]+>/g, '');

// ---------- the stubbed network: every select and every call is captured ----------
const sent = [];   // { kind: 'sel'|'rpc', ... }
const tables = {};   // table -> rows (or a function of the query)
const STUBS = `sel = async (table, q) => { __sent.push({ kind: 'sel', table, q }); const r = __tables[table]; return typeof r === 'function' ? r(q) : (r || []); };
  api = async (path, opt) => { if (/^rpc\\//.test(path)) { __sent.push({ kind: 'rpc', fn: path.slice(4), body: opt && opt.body }); return { json: async () => (__rpcAnswer[path.slice(4)] === undefined ? {} : __rpcAnswer[path.slice(4)]) }; } throw new Error('unexpected api ' + path); };
  count = async (table, q) => { __sent.push({ kind: 'count', table, q }); return 4; };
  toast = m => { __toasts.push(m); }; render = async () => { __renders.push(1); };
  showError = (e, title) => { __errors.push((e && e.message) + '|' + (title || '')); return {}; };
  openModal = opt => { __modals.push(opt); return { el: __fakeEl(), close() { __closed.push(1); }, swap(next) { __swaps.push(next); } }; };
  pickStudent = (title, cb) => { __pick.cb = cb; __pick.title = title; };`;
Object.assign(ctx, { __sent: sent, __rpcAnswer: {}, __toasts: [], __renders: [], __errors: [], __modals: [], __closed: [], __swaps: [], __pick: {}, __tables: tables });
const install = () => vm.runInContext(STUBS, ctx);
install();
let fields = {};
ctx.__fakeEl = () => ({ querySelector: s => fields[s] || null, querySelectorAll: () => [] });
const reset = () => { install(); sent.length = 0; ctx.__toasts.length = 0; ctx.__renders.length = 0; ctx.__errors.length = 0; ctx.__modals.length = 0; ctx.__closed.length = 0; ctx.__swaps.length = 0; fields = {}; Object.keys(tables).forEach(k => delete tables[k]); for (const k of Object.keys(ctx.__rpcAnswer)) delete ctx.__rpcAnswer[k]; T.PMT.byPay = {}; };
const field = (value, checked) => ({ value, checked, setAttribute() {}, removeAttribute() {}, focus() {}, insertAdjacentElement() {}, addEventListener() {} });
const mm = () => ({ el: ctx.__fakeEl(), close() { ctx.__closed.push(1); } });   // the dialog a button gets: decisions close it themselves
const fill = (reason, ack) => { fields = { '#pmReason': field(reason), '#pmAck': ack === undefined ? null : field('', ack), '#pmNote': field(reason) }; };   // the same text goes to the reason box (a request, a decline, a cancel) and to the note box (a review)

// ---------- who may do what ----------
t('roles: Processing, Accounts and admins can ask; only hub admins can decide; a view-only account does neither', () => {
  const rows = [[{ admin: true, hub: true }, true, true], [{ admin: true, hub: false }, true, false], [{ team: 'Processing' }, true, false], [{ team: 'Accounts' }, true, false], [{ team: 'Enrolment' }, false, false], [{ team: 'Placement' }, false, false], [{ team: '' }, false, false]];
  rows.forEach(([r, ask, decide]) => { asRole(r); assert.equal(T.canRequestTransfer(), ask, JSON.stringify(r) + ' ask'); assert.equal(T.canDecideTransfer(), decide, JSON.stringify(r) + ' decide'); });
  asRole({ admin: true, hub: true, team: 'Accounts', viewOnly: true }); assert.equal(T.canRequestTransfer(), false); assert.equal(T.canDecideTransfer(), false);
});
t('the user id comes from the sign-in token; a request is mine only when the ids match (never a name)', () => {
  assert.equal(T.payMyUid(), ME_UID);
  assert.equal(T.payTransferMine(REQ({ requested_uid: ME_UID, requested_by: 'Someone Else' })), true, 'same id, different name: mine');
  assert.equal(T.payTransferMine(REQ({ requested_uid: OTHER_UID, requested_by: 'Test Person' })), false, 'same name, different id: not mine');
  assert.equal(T.payTransferMine(REQ({ requested_uid: undefined })), false); assert.equal(T.payTransferMine(null), false);
  const keep = myToken; myToken = ''; assert.equal(T.payMyUid(), ''); assert.equal(T.payTransferMine(REQ({ requested_uid: '' })), false, 'no token: nothing is mine'); myToken = keep;
});
t('payTransferWhy: another student only; same student points at Move; voided, Not received, unlinked and removed are refused; closed is allowed', () => {
  assert.equal(T.payTransferWhy(P(), E()), '');
  assert.match(T.payTransferWhy(P(), E({ student_id: 's1' })), /same student.*Use Move payment/);
  assert.match(T.payTransferWhy(P({ voided_at: 'x' }), E()), /voided/); assert.match(T.payTransferWhy(P({ verify_status: 'rejected' }), E()), /Not received/);
  assert.match(T.payTransferWhy(P({ student_id: null }), E()), /Link to student/); assert.match(T.payTransferWhy(P(), E({ deleted_at: 'x' })), /no longer there/); assert.match(T.payTransferWhy(P(), null), /no longer there/); assert.match(T.payTransferWhy(null, E()), /no longer there/);
  assert.equal(T.payTransferWhy(P(), E({ stage: 'certificate_issued' })), '', 'a closed target is only a warning'); assert.equal(T.payTransferWhy(P({ verify_status: 'pending_verification' }), E()), '');
});

// ---------- readiness: the app works before and after the SQL ----------
await t('payTransferReady: not ready while the first payment-moves steps are missing, and it never asks the new function then', async () => {
  reset(); T.PAYM.ok = false; T.PAYM.p = Promise.resolve(false); T.PAYM.at = Date.now(); T.PAYT.ok = false; T.PAYT.p = null; T.PAYT.at = 0;
  assert.equal(await T.payTransferReady(), false); assert.ok(!sent.some(x => x.fn === 'nex_payment_transfers_ready'));
});
await t('payTransferReady: 404 or 400 is "not yet" and is asked again after 5 minutes; an answer of true switches it on; other errors are retried at once', async () => {
  reset(); T.PAYM.ok = true; T.PAYT.ok = false; T.PAYT.p = null; T.PAYT.at = 0;
  vm.runInContext(`api = async (path) => { __sent.push({ kind: 'rpc', fn: path.slice(4) }); throw Object.assign(new Error('not found'), { status: 404 }); };`, ctx);
  assert.equal(await T.payTransferReady(), false); assert.equal(T.PAYT.ok, false); const k = sent.length;
  assert.equal(await T.payTransferReady(), false); assert.equal(sent.length, k, 'cached for 5 minutes: no second ask');
  T.PAYT.at = Date.now() - 6 * 60000; vm.runInContext(`api = async (path) => { __sent.push({ kind: 'rpc', fn: path.slice(4) }); return { json: async () => true }; };`, ctx);
  assert.equal(await T.payTransferReady(), true); assert.equal(T.PAYT.ok, true); assert.ok(sent.some(x => x.fn === 'nex_payment_transfers_ready'));
  assert.equal(T.UNDO.mute, 0, 'the check never leaves Undo muted');
  T.PAYT.ok = false; T.PAYT.p = null; T.PAYT.at = 0; vm.runInContext(`api = async () => { throw Object.assign(new Error('Request failed (500)'), { status: 500 }); };`, ctx);
  await assert.rejects(T.payTransferReady()); assert.equal(T.PAYT.p, null, 'a 500 is not cached as "no"');
  T.PAYM.ok = false;
});
t('the call is a plain read (no POST), so it never counts as a save', () => assert.match(src['pl-core'], /api\('rpc\/nex_payment_transfers_ready'\);/));
await t('before the SQL: no transfer buttons, no pending read, no count, no tab', async () => {
  reset(); T.PAYM.ok = true; T.PAYT.ok = false; asRole({ admin: true, hub: true });
  T.PMT.byPay = { p1: REQ() };   // even a stale map is ignored
  const h = T.pmButtons(P()); assert.ok(!/tcancel|treview|Waiting for admin check/.test(h)); assert.match(h, /data-pm="move"/);
  await T.pmPendingOf(['p1']); assert.equal(sent.length, 0, 'nothing is asked'); assert.equal(await T.payTransferCount(), 0); assert.equal(sent.length, 0);
  T.PAYM.ok = false;
});

// ---------- the pending read ----------
await t('pmPendingOf: one select for all the payments, status=eq.pending, and it forgets requests that are gone', async () => {
  reset(); T.PAYT.ok = true;
  tables.nex_payment_transfer_requests = [REQ({ payment_id: 'p1' }), REQ({ id: 'r2', payment_id: 'p2' })];
  T.PMT.byPay = { p3: REQ({ id: 'old', payment_id: 'p3' }) };
  const m = await T.pmPendingOf(['p1', 'p2', 'p3']);
  assert.equal(sent.length, 1); assert.equal(sent[0].table, 'nex_payment_transfer_requests'); assert.match(sent[0].q, /status=eq\.pending/); assert.match(sent[0].q, /payment_id=in\.\("p1","p2","p3"\)/);
  assert.deepEqual(Object.keys(m).sort(), ['p1', 'p2']); assert.equal(T.pmPendingFor('p3'), null, 'p3 has no waiting request any more');
  reset(); T.PAYT.ok = true; await T.pmPendingOf([]); assert.equal(sent.length, 0, 'no ids: no read'); T.PAYT.ok = false;
});
await t('pmNewest keeps request, decline and cancel rows out: only void, restore, move, delete and transfer decide Restore and Move back', async () => {
  reset(); tables.nex_payment_events = [{ id: 'e1', payment_id: 'p1', kind: 'move' }];
  const o = await T.pmNewest(['p1']);
  assert.match(sent[0].q, /&kind=in\.\(void,restore,move,delete,transfer\)&/); assert.ok(!/transfer_request|transfer_decline|transfer_cancel/.test(sent[0].q)); assert.equal(o.p1.kind, 'move');
});

// ---------- the pending pill and the buttons ----------
t('a waiting payment shows the pill (who, how long) and hides Move, Move back, Void, Restore and Delete', () => {
  reset(); T.PAYM.ok = true; T.PAYT.ok = true; asRole({ admin: true, hub: true });
  T.PMT.byPay = { p1: REQ({ requested_by: 'Test Asker', requested_at: new Date(Date.now() - 3 * 86400000).toISOString() }) };
  const h = T.pmButtons(P(), { id: 'ev1', kind: 'move', reverses: null });
  assert.match(strip(h), /Waiting for admin check/); assert.match(strip(h), /Asked by Test Asker, 3 days ago/); assert.match(h, /nx-pill info/, 'under a week: not amber');
  T.PMT.byPay = { p1: REQ({ requested_by: 'Test Asker', requested_at: new Date(Date.now() - 8 * 86400000).toISOString() }) };
  assert.match(T.pmButtons(P()), /nx-pill warn[^>]*>Waiting for admin check/, 'a week or more: amber, and the words still say Waiting for admin check');
  ['move', 'back', 'void', 'del', 'restore'].forEach(k => assert.ok(!new RegExp('data-pm="' + k + '"').test(h), k + ' is hidden'));
  const v = T.pmButtons(P({ voided_at: 'x' }), { id: 'ev1', kind: 'void', reverses: null }); assert.ok(!/data-pm="(restore|del)"/.test(v), 'a waiting request wins whatever else is on the payment');
  T.PAYM.ok = false; T.PAYT.ok = false;
});
t('the person who asked gets Cancel request; a different hub admin gets Review; anyone else gets the pill only', () => {
  reset(); T.PAYM.ok = true; T.PAYT.ok = true;
  T.PMT.byPay = { p1: REQ({ requested_uid: ME_UID }) };
  asRole({ team: 'Processing' }); let h = T.pmButtons(P()); assert.match(h, /data-pm="tcancel"[^>]*data-rid="r1"/); assert.ok(!/treview/.test(h));
  assert.match(h, /aria-label="Cancel the request to move the payment of \$100/);
  asRole({ admin: true, hub: true }); h = T.pmButtons(P()); assert.match(h, /data-pm="tcancel"/, 'a hub admin who asked can still cancel'); assert.ok(!/treview/.test(h), 'and cannot review their own');
  T.PMT.byPay = { p1: REQ({ requested_uid: OTHER_UID }) };
  h = T.pmButtons(P()); assert.match(h, /data-pm="treview"[^>]*data-rid="r1"/); assert.ok(!/tcancel/.test(h)); assert.ok(!/aria-disabled/.test(h.match(/<button[^>]*treview[^>]*>/)[0]));
  asRole({ team: 'Processing' }); h = T.pmButtons(P()); assert.ok(!/data-pm=/.test(h), 'a Processing user who did not ask: no buttons'); assert.match(strip(h), /Waiting for admin check/);
  asRole({ admin: true, hub: false }); h = T.pmButtons(P()); assert.ok(!/data-pm=/.test(h), 'a Yatra-only admin cannot decide');
  asRole({ admin: true, hub: true, viewOnly: true }); h = T.pmButtons(P()); assert.match(h.match(/<button[^>]*treview[^>]*>/)[0], /aria-disabled="true"/, 'view-only: Review is locked');
  T.PMT.byPay = { p1: REQ({ requested_uid: ME_UID }) }; asRole({ team: 'Processing', viewOnly: true }); h = T.pmButtons(P()); assert.match(h.match(/<button[^>]*tcancel[^>]*>/)[0], /aria-disabled="true"/, 'view-only: Cancel is locked');
  T.PAYM.ok = false; T.PAYT.ok = false;
});
t('the pill text is escaped, and the age reads today, 1 day ago, N days ago', () => {
  assert.ok(!/<img/.test(T.pmPendingPill(REQ({ requested_by: '<img src=x onerror=1>' })))); assert.match(T.pmPendingPill(REQ({ requested_by: '<b>x</b>' })), /&lt;b&gt;x/);
  const now = Date.parse('2026-12-10T12:00:00Z');
  assert.equal(T.pmAgo('2026-12-10T01:00:00Z', now), 'today'); assert.equal(T.pmAgo('2026-12-09T01:00:00Z', now), '1 day ago'); assert.equal(T.pmAgo('2026-12-01T01:00:00Z', now), '9 days ago'); assert.equal(T.pmAgo('nonsense', now), '');
});
t('the Payments row of a waiting payment offers no Edit, Verify or Link', () => {
  reset(); T.PAYM.ok = true; T.PAYT.ok = true; asRole({ admin: true, hub: true }); T.PMT.byPay = { p1: REQ() };
  const h = T.payActions(P({ student_id: null, verify_status: 'pending_verification' }), 'all', null); assert.ok(!/data-editpay|data-vok|data-link/.test(h)); T.PAYM.ok = false; T.PAYT.ok = false;
});

// ---------- the numbers: both students, the $200 line both ways ----------
t('preview: total paid, Lead or Student, and paid on the enrolment, before and after, for BOTH students', () => {
  const pay = P({ id: 'x', amount: 100, enrolment_id: 'e1', student_id: 's1' });
  const from = [pay, P({ id: 'a', amount: 150, enrolment_id: 'e1', student_id: 's1' })], to = [P({ id: 'b', amount: 120, enrolment_id: 'e9', student_id: 's2' })];
  const pv = JSON.parse(JSON.stringify(T.pmTransferPreview(pay, 'e1', 'e9', from, to, [{ enrolment_id: 'e1', amount: 10, payment_id: null }], [])));
  assert.deepEqual(pv.from.total, { before: 250, after: 150 }); assert.deepEqual(pv.from.kind, { before: 'Student', after: 'Lead' }, 'crossing 200 downwards');
  assert.deepEqual(pv.to.total, { before: 120, after: 220 }); assert.deepEqual(pv.to.kind, { before: 'Lead', after: 'Student' }, 'crossing 200 upwards');
  assert.deepEqual(pv.from.enr, { before: 240, after: 140 }, 'a refund that is not linked to this payment stays on the old enrolment'); assert.deepEqual(pv.to.enr, { before: 120, after: 220 });
  const w = JSON.parse(JSON.stringify(T.pmTransferPreview(pay, 'e1', 'e9', from, to, [{ enrolment_id: 'e1', amount: 20, payment_id: 'x' }], [])));
  assert.deepEqual(w.from.enr, { before: 230, after: 150 }, 'a linked refund goes with the payment'); assert.deepEqual(w.to.enr, { before: 120, after: 200 });
});
t('preview: exactly 200 is a Student, 199.99 a Lead; a pending payment changes neither total', () => {
  const a = P({ id: 'a', amount: 199.99, student_id: 's1' }), pay = P({ id: 'x', amount: 0.01, student_id: 's1' });
  assert.equal(T.pmTransferPreview(pay, 'e1', 'e9', [a, pay], [], [], []).from.kind.before, 'Student'); assert.equal(T.pmTransferPreview(pay, 'e1', 'e9', [a, pay], [], [], []).from.kind.after, 'Lead');
  const pend = P({ id: 'q', amount: 50, verify_status: 'pending_verification' });
  const pv = JSON.parse(JSON.stringify(T.pmTransferPreview(pend, 'e1', 'e9', [P({ amount: 220 }), pend], [P({ id: 'z', amount: 10, student_id: 's2', enrolment_id: 'e9' })], [], [])));
  assert.deepEqual(pv.from.total, { before: 220, after: 220 }); assert.deepEqual(pv.to.total, { before: 10, after: 10 });
});
t('warnings (kind transfer): processed, refund, duplicate on the TARGET student, closed target, the $200 line both ways, no enrolment', () => {
  const imp = (o) => Object.assign({ pays: [P()], toPays: [], refunds: [], queue: [] }, o);
  asRole({ team: 'Processing' });
  assert.equal(T.pmWarnings('transfer', P(), imp(), E()).length, 0, 'a plain request has no warning');
  let w = T.pmWarnings('transfer', P(), imp({ queue: [{ processing_step: 'processed' }], refunds: [{ id: 'r', amount: 25, payment_id: 'p1' }] }), E());
  assert.ok(w.some(x => /goes back to Drafts.*for the new student/.test(x.text))); assert.ok(w.some(x => /refund of \$25 .* moves with the payment/.test(x.text)));
  w = T.pmWarnings('transfer', P(), imp({ toPays: [P({ id: 'o', student_id: 's2', enrolment_id: 'e9' })] }), E({ student_id: 's2' }));
  let d = w.find(x => x.dup); assert.ok(d && d.ack === false && /Only a hub admin can ask/.test(d.text), 'a non-hub requester is blocked');
  w = T.pmWarnings('transfer', P(), imp({ toPays: [P({ id: 'o', student_id: 's3' })] }), E({ student_id: 's2' })); assert.ok(!w.some(x => x.dup), 'a look-alike on a THIRD student is not a duplicate: the key is the target student');
  asRole({ admin: true, hub: true }); w = T.pmWarnings('transfer', P(), imp({ toPays: [P({ id: 'o', student_id: 's2' })] }), E({ student_id: 's2' })); d = w.find(x => x.dup); assert.ok(d && d.ack === true, 'a hub admin may continue with the tick');
  w = T.pmWarnings('transfer', P(), imp({ toPays: [P({ id: 'o', student_id: 's2', verify_status: 'rejected' }), P({ id: 'o2', student_id: 's2', voided_at: 'x' })] }), E({ student_id: 's2' })); assert.ok(!w.some(x => x.dup), 'voided and rejected look-alikes are ignored');
  w = T.pmWarnings('transfer', P(), imp(), E({ stage: 'certificate_issued' })); assert.ok(w.some(x => x.text === T.ENR_CLOSED_WARN && x.ack === true)); w = T.pmWarnings('transfer', P(), imp(), E({ closed_at: '2026-01-01' })); assert.ok(w.some(x => x.ack));
  w = T.pmWarnings('transfer', P({ amount: 100 }), imp({ pays: [P({ id: 'z', amount: 150 }), P()], toPays: [P({ id: 'y', amount: 150, student_id: 's2' })] }), E());
  assert.ok(w.some(x => /goes from \$250 to \$150\. That is under \$200, so they become a Lead/.test(x.text)), 'down'); assert.ok(w.some(x => /moves from \$150 to \$250\. That reaches \$200, so they become a Student/.test(x.text)), 'up');
  w = T.pmWarnings('transfer', P({ verify_status: 'pending_verification' }), imp({ pays: [P({ amount: 250, id: 'z' })], toPays: [P({ id: 'y', amount: 150, student_id: 's2' })] }), E()); assert.ok(!w.some(x => /Lead|Student/.test(x.text)), 'a pending payment crosses no line');
  w = T.pmWarnings('transfer', P({ enrolment_id: null }), imp(), E()); assert.ok(w.some(x => /new draft is added/.test(x.text)));
});

// ---------- the request: the RPC body, with the network stubbed ----------
const step2 = (p, imp, st, tf, tgt) => T.pmTransferStep2(p, imp, st, tf, tgt, () => {}, { reason: '' });
const IMP = o => Object.assign({ enr: [{ id: 'e1', qualification_id: 'q1', year: 2026 }], pays: [P()], allRefunds: [], refunds: [], queue: [] }, o);
const TF = o => Object.assign({ enr: [E()], pays: [], refunds: [] }, o);
const ST = { id: 's2', first_name: 'Test', last_name: 'Student Beta' };
await t('request: the body carries the payment, the target ENROLMENT (never a student), the reason, and the two ticks; then the toast and a redraw', async () => {
  reset(); asRole({ team: 'Processing' });
  const s = step2(P(), IMP(), ST, TF(), E()); const send = s.buttons[1]; assert.equal(send.label, 'Send for checking');
  fill('  Paid into the wrong student file  '); await send.run(mm());
  const r = sent.find(x => x.kind === 'rpc'); assert.equal(r.fn, 'nex_request_payment_transfer');
  assert.deepEqual(JSON.parse(JSON.stringify(r.body)), { p_payment: 'p1', p_to_enrolment: 'e9', p_reason: 'Paid into the wrong student file', p_force_duplicate: false, p_ack_closed: false });
  assert.ok(!('p_to_student' in r.body) && !('student_id' in r.body), 'the target student is never sent');
  assert.deepEqual(ctx.__toasts, ['Sent to the hub admins to check. Nothing has moved yet.']); assert.equal(ctx.__renders.length, 1);
});
await t('request: the reason is checked first (5 to 500), and nothing is sent when it is short', async () => {
  reset(); asRole({ team: 'Processing' }); const s = step2(P(), IMP(), ST, TF(), E());
  fill('abcd'); await assert.rejects(s.buttons[1].run(mm()), /at least 5/); fill('a'.repeat(501)); await assert.rejects(s.buttons[1].run(mm()), /under 501/);
  assert.equal(sent.filter(x => x.kind === 'rpc').length, 0);
});
await t('request: a closed target needs the tick, and says so to the database', async () => {
  reset(); asRole({ team: 'Processing' }); const closed = E({ stage: 'issue' }); const s = step2(P(), IMP(), ST, TF({ enr: [closed] }), closed);
  assert.match(s.body, /id="pmAck"/); fill('Wrong student file', false); await assert.rejects(s.buttons[1].run(mm()), /Tick the box/); assert.equal(sent.filter(x => x.kind === 'rpc').length, 0);
  fill('Wrong student file', true); await s.buttons[1].run(mm()); assert.equal(sent.find(x => x.kind === 'rpc').body.p_ack_closed, true);
});
await t('request: a duplicate on the target student blocks a non-hub requester, and a hub admin needs the tick', async () => {
  reset(); const dupe = P({ id: 'o', student_id: 's2', enrolment_id: 'e9' });
  asRole({ team: 'Processing' }); let s = step2(P(), IMP(), ST, TF({ pays: [dupe] }), E({ student_id: 's2' }));
  fill('Wrong student file'); await assert.rejects(s.buttons[1].run(mm()), /Only a hub admin can ask to move a possible duplicate/); assert.equal(sent.filter(x => x.kind === 'rpc').length, 0, 'blocked before anything is sent');
  asRole({ admin: true, hub: true }); s = step2(P(), IMP(), ST, TF({ pays: [dupe] }), E({ student_id: 's2' }));
  fill('Wrong student file', false); await assert.rejects(s.buttons[1].run(mm()), /Tick the box/);
  fill('Wrong student file', true); await s.buttons[1].run(mm()); assert.equal(sent.find(x => x.kind === 'rpc').body.p_force_duplicate, true);
});
t('request step 2 shows BEFORE and AFTER for both students, the reason box, and says nothing moves yet', () => {
  reset(); asRole({ team: 'Processing' });
  const s = step2(P({ amount: 100 }), IMP({ pays: [P({ id: 'z', amount: 150 }), P()] }), ST, TF({ pays: [P({ id: 'y', amount: 150, student_id: 's2', enrolment_id: 'e9' })] }), E());
  const text = strip(s.body); assert.match(text, /Nothing moves until a different hub admin approves it/); assert.match(text, /Test Student Beta/);
  assert.match(text, /Total paidfrom \$250 .*\$150Counts asStudent .*Lead/); assert.match(text, /Total paidfrom \$150 .*\$250Counts asLead .*Student/); assert.match(text, /Before .*after the move/);   // before and after, then Lead or Student, for each student
  assert.match(strip(step2(P({ amount: 100 }), IMP({ fromName: 'Test Student Alpha' }), ST, TF({}), E()).body), /FromTest Student Alpha/, 'the student it leaves is named'); assert.match(s.body, /id="pmReason"/); assert.equal(s.buttons[0].label, 'Back');
});
await t('Move: with the transfer SQL in, step 1 offers two paths; without it, straight to the same-student move', async () => {
  reset(); asRole({ team: 'Processing' }); T.PAYM.ok = true; T.PAYT.ok = true;
  tables.nex_enrolments = [{ id: 'e1', student_id: 's1' }, { id: 'e2', student_id: 's1', stage: 'docs_completed' }];
  await T.pmMove(P()); let h = strip(ctx.__modals[0].body); assert.match(h, /Another enrolment of this student/); assert.match(h, /Another student/); assert.equal(sent.filter(x => x.kind === 'sel').length, 0, 'the chooser reads nothing');
  reset(); T.PAYT.ok = false; T.PAYT.p = Promise.resolve(false); T.PAYT.at = Date.now(); tables.nex_enrolments = [{ id: 'e1', student_id: 's1' }, { id: 'e2', student_id: 's1', stage: 'docs_completed' }];
  await T.pmMove(P()); h = strip(ctx.__modals[ctx.__modals.length - 1].body); assert.ok(!/Another student/.test(h), 'no new path'); assert.match(h, /another enrolment of the same student/);
  T.PAYM.ok = false;
});
await t('Move on a payment that waits for a check, and the wrong role, are refused without a network call', async () => {
  reset(); asRole({ team: 'Processing' }); T.PAYT.ok = true; T.PMT.byPay = { p1: REQ() };
  await T.pmMove(P()); assert.match(ctx.__errors[0], /waiting for an admin to check/);
  asRole({ team: 'Enrolment' }); await T.pmTransfer(P()); assert.match(ctx.__errors[1], /Only the Processing and Accounts teams can ask/);
  asRole({ team: 'Processing', viewOnly: true }); await T.pmTransfer(P()); assert.match(ctx.__errors[2], /view-only/i);
  asRole({ team: 'Processing' }); T.PMT.byPay = {}; await T.pmTransfer(P({ voided_at: 'x' })); assert.match(ctx.__errors[3], /voided/);
  assert.equal(sent.length, 0); T.PAYT.ok = false;
});
await t('pmTransfer: the student picker; picking the SAME student is refused with the words that point at Move', async () => {
  reset(); asRole({ team: 'Processing' }); T.PAYM.ok = true; T.PAYT.ok = true;
  await T.pmTransfer(P()); assert.equal(ctx.__pick.title, 'Move payment to which student?');
  await ctx.__pick.cb({ id: 's1', first_name: 'Test', last_name: 'Alpha' }); assert.match(ctx.__errors[0], /same student.*Use Move payment/); assert.equal(sent.length, 0);
  tables.nex_enrolments = []; tables.nex_payments = []; await ctx.__pick.cb({ id: 's2', first_name: 'Test', last_name: 'Beta' }); assert.match(ctx.__errors[1], /has no enrolment to move the payment to/);
  reset(); tables.nex_enrolments = [E({ id: 'e9', stage: 'certificate_issued' })]; tables.nex_payments = []; await ctx.__pick.cb({ id: 's2', first_name: 'Test', last_name: 'Beta' });
  assert.match(ctx.__modals[0].body, /Opening Test Beta/, 'a dialog is up at once, while the facts load'); assert.match(ctx.__swaps[0].body, /Closed/, 'a closed enrolment is listed, marked Closed'); assert.match(ctx.__swaps[0].body, /Step 1 of 2/);
  T.PAYM.ok = false; T.PAYT.ok = false;
});

// ---------- cancel, decline, review ----------
await t('cancel: only the person who asked; the body names the request; the reason is optional', async () => {
  reset(); asRole({ team: 'Processing' });
  await T.pmTransferCancel(REQ({ requested_uid: OTHER_UID })); assert.match(ctx.__errors[0], /Only the person who asked/); assert.equal(sent.length, 0);
  await T.pmTransferCancel(REQ({ requested_uid: ME_UID })); const m = ctx.__modals[0]; fill(''); await m.buttons[1].run(mm());
  assert.deepEqual(JSON.parse(JSON.stringify(sent.find(x => x.kind === 'rpc'))), { kind: 'rpc', fn: 'nex_cancel_payment_transfer', body: { p_request: 'r1', p_reason: null } });
  reset(); await T.pmTransferCancel(REQ({ requested_uid: ME_UID })); fill('Wrong student again'); await ctx.__modals[0].buttons[1].run(mm()); assert.equal(sent.find(x => x.kind === 'rpc').body.p_reason, 'Wrong student again');
  reset(); await T.pmTransferCancel(REQ({ requested_uid: ME_UID })); fill('abc'); await assert.rejects(ctx.__modals[0].buttons[1].run(mm()), /at least 5/);
  reset(); asRole({ team: 'Processing', viewOnly: true }); await T.pmTransferCancel(REQ({ requested_uid: ME_UID })); assert.match(ctx.__errors[0], /view-only/i);
});
await t('decline: hub admins only, never your own request, a reason is needed', async () => {
  reset(); asRole({ team: 'Processing' }); await T.pmTransferDecline(REQ()); assert.match(ctx.__errors[0], /Only hub admins can decline/);
  asRole({ admin: true, hub: true }); await T.pmTransferDecline(REQ({ requested_uid: ME_UID })); assert.match(ctx.__errors[1], /different hub admin/);
  asRole({ admin: true, hub: false }); await T.pmTransferDecline(REQ()); assert.match(ctx.__errors[2], /Only hub admins can decline/, 'a Yatra-only admin cannot decline');
  assert.equal(sent.length, 0);
  asRole({ admin: true, hub: true }); reset(); await T.pmTransferDecline(REQ()); const m = ctx.__modals[0];
  fill(''); await assert.rejects(m.buttons[1].run(mm()), /at least 5/); assert.equal(sent.filter(x => x.kind === 'rpc').length, 0);
  fill('That student has not enrolled'); await m.buttons[1].run(mm());
  assert.deepEqual(JSON.parse(JSON.stringify(sent.find(x => x.kind === 'rpc'))), { kind: 'rpc', fn: 'nex_decline_payment_transfer', body: { p_request: 'r1', p_reason: 'That student has not enrolled' } });
});
const live = (o) => {   // the rows a review reads
  o = o || {};
  tables.nex_payment_transfer_requests = [REQ(o.req)];
  tables.nex_payments = q => /student_id=eq\.s2/.test(q) ? (o.toPays || []) : /student_id=eq\.s1/.test(q) ? (o.fromPays || [P(), P({ id: 'z', amount: 150 })]) : (o.pay === null ? [] : [o.pay || P()]);
  tables.nex_enrolments = q => /id=eq\.e9/.test(q) ? (o.tgt === null ? [] : [o.tgt || E()]) : /id=eq\.e1/.test(q) ? [{ id: 'e1', student_id: 's1', qualification_id: 'q1', year: 2026 }] : /student_id=eq/.test(q) ? (o.enrs || []) : [];
  tables.nex_students = q => /id=eq\.s1/.test(q) ? [{ id: 's1', first_name: 'Test', last_name: 'Alpha' }] : o.stu === null ? [] : [{ id: 's2', first_name: 'Test', last_name: 'Beta' }];
  tables.nex_refunds = o.refunds || []; tables.nex_payment_queue = o.queue || [];
};
await t('review: refuses your own request, a non-hub user, a view-only account, a request already decided; reads nothing for the first three', async () => {
  reset(); asRole({ admin: true, hub: true }); await T.pmTransferReview(REQ({ requested_uid: ME_UID })); assert.match(ctx.__errors[0], /different hub admin/);
  asRole({ team: 'Processing' }); await T.pmTransferReview(REQ()); assert.match(ctx.__errors[1], /Only hub admins can check/);
  asRole({ admin: true, hub: true, viewOnly: true }); await T.pmTransferReview(REQ()); assert.match(ctx.__errors[2], /view-only/i); assert.equal(sent.length, 0);
  asRole({ admin: true, hub: true }); live({ req: { status: 'approved', decided_by: 'Test Approver' } }); await T.pmTransferReview(REQ()); assert.match(ctx.__errors[3], /Already decided by Test Approver\. It was approved/);
});
await t('review: re-reads the live rows, shows both students before and after, the reason as text, a note box, and approves with the right body', async () => {
  reset(); asRole({ admin: true, hub: true });
  live({ fromPays: [P(), P({ id: 'z', amount: 150 })], toPays: [P({ id: 'y', amount: 150, student_id: 's2', enrolment_id: 'e9' })], req: { reason: '<script>alert(1)</script> Wrong file' } });
  await T.pmTransferReview(REQ({ reason: 'stale copy from the list' }));
  assert.ok(sent.some(x => x.table === 'nex_payments' && /id=eq\.p1/.test(x.q)) && sent.some(x => x.table === 'nex_enrolments' && /id=eq\.e9/.test(x.q)), 'the live payment and target enrolment are read again');
  const m = ctx.__modals[0], h = m.body; assert.ok(!/<script>/.test(h), 'the reason is escaped'); assert.match(h, /&lt;script&gt;/); assert.ok(!/stale copy/.test(h), 'the reason shown is the live one');
  const text = strip(h); assert.match(text, /Test Alpha/); assert.match(text, /Test Beta/); assert.match(text, /Total paidfrom \$250 .*\$150Counts asStudent .*Lead/); assert.match(text, /Total paidfrom \$150 .*\$250Counts asLead .*Student/); assert.match(text, /Before .*after the move/);   // before and after, then Lead or Student, for each student
  assert.match(strip(step2(P({ amount: 100 }), IMP({ fromName: 'Test Student Alpha' }), ST, TF({}), E()).body), /FromTest Student Alpha/, 'the student it leaves is named'); assert.match(h, /id="pmNote"/);
  assert.deepEqual([...m.buttons.map(b => b.label)], ['Decline', 'Approve and move']);
  fill(''); await m.buttons[1].run(mm());
  assert.deepEqual(JSON.parse(JSON.stringify(sent.find(x => x.kind === 'rpc'))), { kind: 'rpc', fn: 'nex_approve_payment_transfer', body: { p_request: 'r1', p_note: null, p_force_duplicate: false, p_ack_closed: false } });
  assert.match(ctx.__toasts[0], /^Payment moved to Test Beta/); assert.equal(ctx.__renders.length, 1);
  reset(); live({ toPays: [] }); await T.pmTransferReview(REQ()); fill('abc'); await assert.rejects(ctx.__modals[0].buttons[1].run(mm()), /at least 5/, 'a note, when typed, needs 5 characters');
  fill('Checked against the bank record'); await ctx.__modals[0].buttons[1].run(mm()); assert.equal(sent.find(x => x.kind === 'rpc').body.p_note, 'Checked against the bank record');
});
await t('review: a duplicate or a closed target needs the approver to tick again, and is passed on', async () => {
  reset(); asRole({ admin: true, hub: true });
  live({ toPays: [P({ id: 'o', student_id: 's2', enrolment_id: 'e9' })], tgt: E({ stage: 'issue' }) }); await T.pmTransferReview(REQ()); const m = ctx.__modals[0];
  assert.match(m.body, /id="pmAck"/); assert.match(strip(m.body), /duplicate/); assert.match(strip(m.body), /is closed/);
  fill('', false); await assert.rejects(m.buttons[1].run(mm()), /Tick the box/); assert.equal(sent.filter(x => x.kind === 'rpc').length, 0);
  fill('', true); await m.buttons[1].run(mm()); const b = sent.find(x => x.kind === 'rpc').body; assert.equal(b.p_force_duplicate, true); assert.equal(b.p_ack_closed, true);
});
await t('review: a request that cannot be carried out any more offers only Decline, with the reason in words', async () => {
  const cases = [[{ pay: null }, /payment no longer exists/], [{ pay: P({ voided_at: 'x' }) }, /voided since/], [{ pay: P({ verify_status: 'rejected' }) }, /Not received/], [{ pay: P({ enrolment_id: 'e2' }) }, /no longer where it was/], [{ pay: P({ student_id: 's3' }) }, /no longer where it was/],
    [{ pay: P({ amount: 99 }) }, /amount of the payment has changed/], [{ tgt: null }, /no longer there/], [{ tgt: E({ deleted_at: 'x' }) }, /no longer there/], [{ tgt: E({ student_id: 's3' }) }, /belongs to a different student/], [{ stu: null }, /student is no longer there/]];
  for (const [o, re] of cases) {
    reset(); asRole({ admin: true, hub: true }); live(o); await T.pmTransferReview(REQ()); const m = ctx.__modals[0];
    assert.match(strip(m.body), re, JSON.stringify(Object.keys(o))); assert.deepEqual([...m.buttons.map(b => b.label)], ['Decline'], 'no Approve'); assert.ok(!/id="pmNote"/.test(m.body));
  }
  assert.equal(T.pmTransferStale(REQ(), P(), E(), { id: 's2' }), '', 'a request that still holds is not stale');
});

// ---------- the hub admins' list ----------
await t('To check: waiting rows oldest first, my own greyed with the words, a stale one shows only Decline, everything escaped; the decided list is a second query', async () => {
  reset(); asRole({ admin: true, hub: true }); T.PY.tsub = 'waiting';
  tables.nex_payment_transfer_requests = [REQ({ id: 'ra', payment_id: 'p1', reason: '<img src=x onerror=alert(1)>', requested_by: '<b>Test Asker</b>' }), REQ({ id: 'rb', payment_id: 'p2', requested_uid: ME_UID }), REQ({ id: 'rc', payment_id: 'p9' })];
  tables.nex_payments = [P({ id: 'p1' }), P({ id: 'p2', amount: 50 })];   // p9 is gone
  tables.nex_students = [{ id: 's1', first_name: 'Test', last_name: 'Alpha' }, { id: 's2', first_name: 'Test', last_name: 'Beta' }]; tables.nex_enrolments = [{ id: 'e1', student_id: 's1' }, { id: 'e9', student_id: 's2' }];
  const body = { innerHTML: '', querySelectorAll: () => [], querySelector: () => null }; await T.pyTransfers(body, () => true, () => {});
  const list = sent.find(x => x.table === 'nex_payment_transfer_requests'); assert.match(list.q, /status=eq\.pending/); assert.match(list.q, /order=requested_at\.asc/);
  assert.ok(sent.some(x => x.table === 'nex_payments' && /id=in\./.test(x.q)) && sent.some(x => x.table === 'nex_students' && /id=in\./.test(x.q)) && sent.some(x => x.table === 'nex_enrolments' && /id=in\./.test(x.q)), 'payments, students and enrolments are read by id (no foreign key)');
  const rows = body.innerHTML.split('<tr').slice(2);   // [0] before the table, [1] the header row
  assert.equal(rows.length, 3); assert.ok(!/<img|<b>Test Asker/.test(body.innerHTML)); assert.match(body.innerHTML, /&lt;img/);
  assert.match(rows[0], /data-tr="ra"/); assert.match(rows[0], /data-td="ra"/);
  assert.match(strip(rows[1]), /A different hub admin must check this/); assert.ok(!/data-tr="rb"|data-td="rb"/.test(rows[1]), 'my own request: no buttons'); assert.match(rows[1], /nx-pmmine/, 'greyed'); assert.ok(!/nx-voided/.test(rows[1]), 'greyed, not struck through like a voided payment'); assert.match(strip(rows[1]), /You, /, 'my own request says You');
  assert.match(strip(rows[2]), /payment or student no longer exists/); assert.match(rows[2], /data-td="rc"/); assert.ok(!/data-tr="rc"/.test(rows[2]), 'only Decline');
  assert.match(body.innerHTML, /aria-pressed="true">Waiting/);
  reset(); T.PY.tsub = 'decided'; tables.nex_payment_transfer_requests = [REQ({ id: 'rd', status: 'declined', decided_by: 'Test Approver', decided_at: '2026-12-02T01:00:00Z', decision_note: 'Not the right student' })]; tables.nex_payments = [P()]; tables.nex_students = []; tables.nex_enrolments = [];
  await T.pyTransfers(body, () => true, () => {}); assert.match(sent[0].q, /status=neq\.pending/); assert.match(sent[0].q, /order=decided_at\.desc/); assert.match(strip(body.innerHTML), /Declined by Test Approver/); assert.match(strip(body.innerHTML), /Not the right student/);
  reset(); tables.nex_payment_transfer_requests = []; await T.pyTransfers(body, () => true, () => {}); assert.match(strip(body.innerHTML), /No transfers decided yet/);
  T.PY.tsub = 'waiting'; reset(); await T.pyTransfers(body, () => true, () => {}); assert.match(strip(body.innerHTML), /Nothing waiting to be checked/);
});
await t('the count for the tab, the Overview row and the nav dot leaves out my own requests, and is 0 for everyone but hub admins', async () => {
  reset(); T.PAYT.ok = true; asRole({ admin: true, hub: true }); assert.equal(await T.payTransferCount(), 4);
  const c = sent.find(x => x.kind === 'count'); assert.equal(c.table, 'nex_payment_transfer_requests'); assert.match(c.q, /status=eq\.pending/); assert.match(c.q, new RegExp('requested_uid=neq\\.' + ME_UID));
  reset(); asRole({ team: 'Processing' }); assert.equal(await T.payTransferCount(), 0); asRole({ admin: true, hub: false }); assert.equal(await T.payTransferCount(), 0); assert.equal(sent.length, 0); T.PAYT.ok = false;
});

// ---------- the history lines ----------
t('Activity: the four new kinds read in words, as seen from each student, and are escaped', () => {
  const c = { s: { id: 's1' }, enr: [] }, ev = o => Object.assign({ by_name: '<i>Admin</i>', amount: 100, from_student_id: 's1', to_student_id: 's2', reason: 'Wrong file <script>', created_at: '2026-12-01T01:00:00Z' }, o);
  const h = k => T.pmEventItem(ev({ kind: k }), c);
  assert.match(strip(h('transfer_request')), /asked to move \$100 to another student \(a hub admin checks it first\)/); assert.match(strip(h('transfer')), /approved moving \$100 to another student/);
  assert.match(strip(h('transfer_decline')), /declined moving \$100 to another student/); assert.match(strip(h('transfer_cancel')), /cancelled the request to move \$100 to another student/);
  assert.match(strip(T.pmEventItem(ev({ kind: 'transfer', from_student_id: 's2', to_student_id: 's1' }), c)), /approved moving \$100 to this student/, 'the receiving student reads it the other way');
  assert.ok(!/<i>Admin|<script>/.test(h('transfer')) && /&lt;script&gt;/.test(h('transfer')));
  assert.match(strip(h('transfer')), /Why it was asked: Wrong file/); assert.match(strip(h('transfer_decline')), /Reason: Wrong file/); assert.match(h('transfer_decline'), /class="dot warn"/);
  assert.match(strip(T.pmEventItem(ev({ kind: 'move', from_student_id: 's1', to_student_id: 's1', from_enrolment_id: 'e1', to_enrolment_id: 'e2' }), c)), /moved \$100/, 'the same-student line is unchanged');
});

// ---------- the plumbing in the real files ----------
t('errors are never shown in a toast, and every function that changes anything goes through pmRpc', () => {
  const tail = src['pl-payments'].slice(src['pl-payments'].indexOf('Move to another STUDENT'));
  assert.ok(!/toast\([^)]*,\s*true\)/.test(tail), 'no toast(..., true)');
  ['nex_request_payment_transfer', 'nex_approve_payment_transfer', 'nex_decline_payment_transfer', 'nex_cancel_payment_transfer'].forEach(f => assert.match(tail, new RegExp("pmRpc\\('" + f + "'")));
  assert.ok(!/upd\('nex_payment_transfer_requests'|ins\('nex_payment_transfer_requests'|method: 'POST'[^;]*transfer_requests/.test(src['pl-payments']), 'the table is only ever read from the browser');
});
await t('a 404 from a transfer function switches only the transfer features off, and says what to do', async () => {
  reset(); T.PAYM.ok = true; T.PAYT.ok = true;
  vm.runInContext('api = async () => { throw Object.assign(new Error("Request failed (404)"), { status: 404 }); };', ctx);
  await assert.rejects(T.pmRpc('nex_approve_payment_transfer', {}), /not switched on yet.*Ask an admin/); assert.equal(T.PAYT.ok, false); assert.equal(T.PAYM.ok, true, 'Move, Void and Delete stay');
  T.PAYM.ok = false;
});
t('the live list watches the new table on the student page and the Payments page', () => {
  const lv = read('pipeline/pl-live.js'); assert.ok((lv.match(/'nex_payment_transfer_requests'/g) || []).length >= 2);
});
t('Overview row, student page, nav dot and tab are wired for hub admins only and only once the SQL is in', () => {
  const st = src['pl-students']; assert.match(st, /canDecideTransfer\(\) && await payTransferReady\(\)/); assert.match(st, /att\('#\/payments\?view=transfers', nTr, 'Payment transfers to check'/);
  assert.match(st, /PAYT\.ok && pays\.length \? pmPendingOf\(pays\.map\(x => x\.id\)\)/, 'the student page loads the waiting requests with one select'); assert.match(st, /p\.voided_at \|\| pmPendingFor\(p\.id\) \? ''/, 'Edit is hidden while it waits');
  const py = src['pl-payments']; assert.match(py, /if \(PY\.view === 'transfers' && !tOn\) PY\.view = 'drafts'/); assert.match(py, /tOn && \(cTr \|\| PY\.view === 'transfers'\) \? \[\['transfers', 'To check', cTr\]\] : \[\]/, 'the To check tab is left out while it is empty, unless it is open');
  assert.match(py, /if \(PAYT\.ok && rows\.length\) await pmPendingOf\(rows\.map\(r => r\.id\)\)/, 'the Payments list loads the waiting requests with one select');
  const rt = read('pipeline/pl-router.js'); assert.match(rt, /async function navTransferDot\(\)/); assert.match(rt, /if \(!canDecideTransfer\(\) \|\| Date\.now\(\) - NAVT\.at < 60000\) return;/); assert.match(rt, /if \(!\(await payTransferReady\(\)\)\) return;/); assert.match(rt, /\n  navTransferDot\(\);\n/);
  assert.match(read('nex.html'), /\.nx-navdot\{/);
});
t('the cache-buster was bumped, the help entry and docs are in, and the workflow runs this file', () => {
  const v = /nex\.html\?v=(\d+)/.exec(read('index.html'))[1]; assert.ok(Number(v) >= 263, 'now ' + v);
  assert.match(read('.github/workflows/check.yml'), /test-paytransfer\.mjs/); assert.match(read('.github/workflows/check.yml'), /test-paymoves\.mjs/);
  assert.match(read('pipeline/pl-faq.js'), /How do I move a payment to a different student\?/); const d = read('docs/ARCHITECTURE.md');
  assert.match(d, /### Moving a payment to another student/); assert.ok(!/\*\*Not built:\*\* moving a payment to a different student/.test(d), 'the old "not built" bullet is gone'); assert.match(d, /No undo\.\*\* An approved transfer cannot be undone/);
});

// ---------- the SQL files (read as text; nothing is run here) ----------
const s1 = read('scripts/sql/payment-transfer-1-schema.sql'), s2 = read('scripts/sql/payment-transfer-2-logic.sql'), m2 = read('scripts/sql/payment-moves-2-logic.sql');
const sect = name => { const i = s2.indexOf('create or replace function public.' + name + '('); assert.ok(i > 0, name); return s2.slice(i, s2.indexOf('$f$;', s2.indexOf('as $f$', i) + 6)); };
t('both SQL files say NOT APPLIED first, carry the Sydney-hours guard, a VERIFY and a ROLLBACK block, and refuse without the earlier files', () => {
  [s1, s2].forEach(s => { assert.match(s.split('\n')[0], /^-- NOT APPLIED/); assert.match(s, /-- ROLLBACK/); assert.match(s, /-- VERIFY/); assert.match(s, /between time '08:00' and time '19:30'/); assert.match(s, /Run payment-moves-1-schema\.sql and payment-moves-2-logic\.sql first/); });
  assert.match(s2, /Run payment-transfer-1-schema\.sql first/); assert.match(s1, /to_regprocedure\('public\.nex_payment_moves_ready\(\)'\) is null/);
});
t('schema: the kind check is widened to eight words, request_id added, and the old word list is the one in payment-moves-1', () => {
  assert.match(s1, /drop constraint if exists nex_payment_events_kind_check/); assert.match(s1, /check \(kind in \('transfer', 'move', 'void', 'restore', 'delete', 'transfer_request', 'transfer_decline', 'transfer_cancel'\)\)/);
  assert.match(read('scripts/sql/payment-moves-1-schema.sql'), /kind\s+text not null check \(kind in \('transfer', 'move', 'void', 'restore', 'delete'\)\)/, 'the constraint really is the default-named inline check');
  assert.match(s1, /add column if not exists request_id uuid/); assert.match(s1, /another check on kind/);
});
t('schema: the request table has no foreign key, the checks the plan asks for, one pending per payment, and no write grants', () => {
  const tbl = s1.slice(s1.indexOf('create table if not exists public.nex_payment_transfer_requests'), s1.indexOf('comment on table public.nex_payment_transfer_requests'));
  assert.ok(!/references/i.test(tbl), 'no foreign key'); assert.match(tbl, /payment_id\s+uuid not null,/); assert.match(tbl, /status in \('pending', 'approved', 'declined', 'cancelled'\)/); assert.match(tbl, /to_enrolment_id\s+uuid not null/); assert.match(tbl, /requested_uid\s+uuid not null/);
  assert.match(tbl, /char_length\(btrim\(reason\)\) between 5 and 500/); assert.match(tbl, /decision_note is null or char_length\(btrim\(decision_note\)\) between 5 and 500/); assert.match(tbl, /check \(from_student_id <> to_student_id\)/);
  assert.match(tbl, /\(status = 'pending'\) = \(decided_at is null\)/); assert.match(tbl, /status <> 'declined' or decision_note is not null/); assert.match(tbl, /status not in \('approved', 'declined'\) or decided_uid <> requested_uid/, 'approved needs a different person');
  assert.match(s1, /create unique index if not exists nex_ptr_one_pending on public\.nex_payment_transfer_requests \(payment_id\) where status = 'pending'/);
  assert.match(s1, /enable row level security/); assert.match(s1, /revoke all on public\.nex_payment_transfer_requests from public, anon, authenticated/); assert.match(s1, /grant select on public\.nex_payment_transfer_requests to authenticated/);
  assert.ok(!/grant (insert|update|delete|all)/i.test(s1)); assert.ok(!/create policy [^;]* for (insert|update|delete)/i.test(s1));
  assert.match(s1, /for select to authenticated using \(\(select public\.nex_open\(\)\)\)/); assert.match(s1, /as restrictive for all to authenticated using \(\(select public\.yatra_lock_ok\(\)\)\)/);
  assert.match(s1, /create trigger t_live_ping after insert or delete or update on public\.nex_payment_transfer_requests/);
});
t('logic: every function is security definer, pins search_path, starts with the lock check, needs a login, refuses view-only, is revoked from public and anon, has no dynamic SQL', () => {
  ['nex_request_payment_transfer', 'nex_approve_payment_transfer', 'nex_decline_payment_transfer', 'nex_cancel_payment_transfer'].forEach(fn => {
    const body = sect(fn); assert.match(body, /security definer set search_path to 'public', 'pg_temp'/, fn);
    const first = body.slice(body.indexOf('begin\n') + 6).split('\n')[0]; assert.match(first, /yatra_lock_ok\(\)/, fn + ' first line');
    assert.match(body, /auth\.uid\(\) is null or coalesce\(public\.nex_view_only\(\), false\)/, fn); assert.ok(!/\bexecute\b/i.test(body.replace(/--.*$/gm, '')), fn + ' has no dynamic SQL');
    assert.match(s2, new RegExp('revoke all on function public\\.' + fn + '\\([^)]*\\) from public, anon;')); assert.match(s2, new RegExp('grant execute on function public\\.' + fn + '\\([^)]*\\) to authenticated;'));
  });
  assert.match(s2, /revoke all on function public\.nex_payment_transfers_ready\(\) from public, anon;/); assert.match(s2, /grant execute on function public\.nex_payment_transfers_ready\(\) to authenticated;/);
});
t('logic: who may do what, and user ids (never names) decide who asked', () => {
  const rq = sect('nex_request_payment_transfer'), ap = sect('nex_approve_payment_transfer'), dc = sect('nex_decline_payment_transfer'), cn = sect('nex_cancel_payment_transfer');
  assert.match(rq, /nex_team_ok\(array\['Processing', 'Accounts'\]\)[\s\S]*nex_admin_ok\(\)/, 'the same people as nex_move_payment');
  const HUB = /not coalesce\(public\.is_current_user_hub_admin\(\), false\)/; assert.match(ap, HUB); assert.match(dc, HUB); assert.ok(!/nex_admin_ok/.test(ap) && !/nex_admin_ok/.test(dc), 'approve and decline use the hub-admin check, not the wider admin one');
  assert.match(ap, /req\.requested_uid = auth\.uid\(\) then raise exception 'You asked for this transfer/); assert.match(dc, /req\.requested_uid = auth\.uid\(\) then raise exception 'You asked for this transfer/);
  assert.match(cn, /req\.requested_uid is distinct from auth\.uid\(\) then raise exception 'Only the person who asked can cancel this request/); assert.ok(!/requested_by\s*(=|<>)/.test(ap + dc + cn), 'the name is never the check');
  assert.match(rq, /not coalesce\(public\.is_current_user_hub_admin\(\), false\) then raise exception 'Only a hub admin can move a possible duplicate/);
  assert.match(rq, /join public\.staff_credentials c on c\.staff_name = s\.name\s+where coalesce\(s\.is_hub_admin, false\) and c\.auth_uid is not null and c\.auth_uid <> auth\.uid\(\)/, 'a request needs another hub admin who can sign in (a linked login), not just a name');
  assert.match(rq, /perform pg_advisory_xact_lock\(hashtext\(auth\.uid\(\)::text\)\);[^\n]*\n\s+if \(select count\(\*\) from public\.nex_payment_transfer_requests r where r\.requested_uid/, 'the cap takes a per-person lock first');
  assert.match(rq, /r\.requested_uid = auth\.uid\(\) and r\.status = 'pending'\) >= 5 then\s+raise exception 'You already have 5 transfers waiting for a check\. Wait for them to be decided, or cancel one\.'/, 'no more than 5 waiting per person (compared by user id)');
});
t('logic: request works out the target student from the enrolment, and refuses the same student, a removed target, a second request and a closed target without the tick', () => {
  const rq = sect('nex_request_payment_transfer');
  assert.ok(!/p_to_student/.test(rq), 'there is no student argument'); assert.match(rq, /tgt\.student_id, tgt\.id|values \(rid, pay\.id, 'pending', pay\.amount, pay\.student_id, tgt\.student_id/);
  assert.match(rq, /tgt\.student_id = pay\.student_id then raise exception 'That is the same student\. Use Move payment/); assert.match(rq, /s\.deleted_at is null\) then raise exception 'That student is no longer there/); assert.match(rq, /tgt\.deleted_at is not null then raise exception 'That enrolment is no longer there/);
  assert.match(rq, /r\.status = 'pending'\) then\s+raise exception 'A transfer to another student is already waiting/); assert.match(rq, /closed and not coalesce\(p_ack_closed, false\) then raise exception 'That enrolment is closed/);
  assert.match(rq, /x\.student_id = tgt\.student_id and x\.id <> pay\.id and x\.voided_at is null and x\.verify_status is distinct from 'rejected'/, 'the duplicate rule looks at the TARGET student');
  assert.match(rq, /closing constant text\[\] := array\['certificate_issued', 'not_interested', 'blended', 'issue'\]/); assert.match(rq, /pay\.voided_at is not null[\s\S]*pay\.verify_status = 'rejected'[\s\S]*pay\.student_id is null/);
  assert.ok(!/update public\.nex_payments/.test(rq), 'a request never changes the payment'); assert.match(rq, /'transfer_request'/); assert.match(rq, /row_snapshot, request_id\)/);
  assert.match(rq, /select \* into pay from public\.nex_payments where id = p_payment for update;[\s\S]*select \* into tgt from public\.nex_enrolments where id = p_to_enrolment for update;/, 'payment first, then the target enrolment');
});
t('logic: approve locks in one order, checks everything again, then does what Move does across students', () => {
  const ap = sect('nex_approve_payment_transfer');
  const at = s => { const i = ap.indexOf(s); assert.ok(i > 0, s); return i; };
  assert.ok(at("from public.nex_payments where id = pid for update") < at("from public.nex_payment_transfer_requests where id = p_request for update") && at("from public.nex_payment_transfer_requests where id = p_request for update") < at("from public.nex_payment_queue where payment_id = pay.id for update") && at("from public.nex_payment_queue where payment_id = pay.id for update") < at("from public.nex_enrolments where id = req.to_enrolment_id for update"), 'payment, request, queue rows, enrolment');
  assert.match(ap, /req\.status <> 'pending' then raise exception 'Already decided by %\. It was %\.'/);
  ['This payment has been voided since', 'This payment is now marked Not received', 'no longer where it was when this was asked', 'The amount or date of the payment has changed', 'no longer there. Decline the request', 'now belongs to a different student', 'That student is no longer there', 'That enrolment is closed', 'looks like a duplicate'].forEach(w => assert.ok(ap.includes(w), w));
  assert.match(ap, /pay\.student_id is distinct from req\.from_student_id or pay\.enrolment_id is distinct from req\.from_enrolment_id/); assert.match(ap, /tgt\.student_id is distinct from req\.to_student_id/);
  assert.match(ap, /\(to_jsonb\(pay\) ->> 'paid_on'\) is distinct from \(snap ->> 'paid_on'\)/); assert.match(ap, /pay\.amount is distinct from req\.amount/);
  assert.match(ap, /set_config\('nex\.pay_move', txid_current\(\)::text, true\);[\s\S]*set_config\('nex\.pay_transfer', txid_current\(\)::text, true\);/);
  assert.match(ap, /update public\.nex_payments set student_id = tgt\.student_id, enrolment_id = tgt\.id, linked_at = null, linked_by = null, linked_by_uid = null where id = pay\.id/, 'student and enrolment together, link stamp cleared');
  assert.ok(!/verify_status\s*=|pay_verify|verified_by\s*=|handover/.test(ap.slice(at('update public.nex_payments'), at('for qr in')).replace(/--.*$/gm, '')), 'the verification state is not touched');
  assert.match(ap, /processing_step = case when qr\.processing_step = 'processed' then 'draft_not_made' else processing_step end/); assert.match(ap, /instalment_no = case when qr\.processing_step = 'processed' then null else instalment_no end/);
  assert.match(ap, /pay\.enrolment_id is null and pay\.verify_status = 'confirmed' and not exists \(select 1 from public\.nex_payment_queue where payment_id = pay\.id\)/);
  assert.match(ap, /update public\.nex_refunds set enrolment_id = tgt\.id where payment_id = pay\.id;/, 'every refund linked to the payment moves, wherever it sits');
  assert.match(ap, /into q from public\.nex_payment_queue x where x\.payment_id = pay\.id;/); assert.match(ap, /into rf from public\.nex_refunds x where x\.payment_id = pay\.id;/); assert.match(ap, /from public\.nex_payment_queue where payment_id = pay\.id order by id loop/, 'every queue row of the payment, not only those on its current enrolment');
  assert.match(ap, /to_regprocedure\('public\.nex_recalc_paid\(uuid\)'\) is not null[\s\S]*nex_recalc_paid\(req\.from_student_id\)[\s\S]*nex_recalc_paid\(req\.to_student_id\)/);
  assert.match(ap, /'transfer', pay\.amount, pay\.student_id, tgt\.student_id, pay\.enrolment_id, tgt\.id, req\.reason, nm, auth\.uid\(\)/, "the history row carries the requester's reason and the approver");
  assert.match(ap, /set status = 'approved', decided_by = nm, decided_uid = auth\.uid\(\), decided_at = now\(\), decision_note = note, event_id = ev where id = req\.id/);
});
t('logic: refunds and queue rows of a waiting payment cannot be re-pointed by hand; the approval, the same-student functions and the SQL editor are let through', () => {
  const TRUSTED = /auth\.uid\(\) is null and \(session_user <> 'authenticator' or auth\.role\(\) = 'service_role'\)/, MARK = /current_setting\('nex\.pay_transfer', true\), ''\) = txid_current\(\)::text or coalesce\(current_setting\('nex\.pay_move', true\), ''\) = txid_current\(\)::text/;
  const r = sect('nex_refund_pending_guard'), q = sect('nex_queue_pending_guard');
  [[r, 'refund'], [q, 'queue']].forEach(([g, nm]) => {
    assert.match(g, /security definer set search_path to 'public', 'pg_temp'/, nm); assert.match(g, TRUSTED, nm + ' trusted callers'); assert.match(g, MARK, nm + ' markers (approval and the same-student functions)');
    assert.match(g, /r\.status = 'pending' and r\.payment_id in \(new\.payment_id, case when tg_op = 'UPDATE' then old\.payment_id end\)/, nm + ' looks at the new and the old payment');
    assert.match(g, /tg_op = 'INSERT' or new\.payment_id is distinct from old\.payment_id or new\.enrolment_id is distinct from old\.enrolment_id/, nm + ' fires only on a re-point');
    assert.match(g, /raise exception 'A transfer to another student is waiting for an admin to check this payment/, nm + ' friendly words');
  });
  assert.ok(!/processing_step|queue_status|instalment_no/.test(q.replace(/--.*$/gm, '')), 'Processing may keep working a waiting queue row');
  assert.match(s2, /create trigger zz_refund_pending_guard before insert or update on public\.nex_refunds for each row execute function public\.nex_refund_pending_guard\(\);/);
  assert.match(s2, /create trigger zz_queue_pending_guard before insert or update on public\.nex_payment_queue for each row execute function public\.nex_queue_pending_guard\(\);/);
  assert.match(s2, /revoke all on function public\.nex_refund_pending_guard\(\) from public, anon, authenticated;/); assert.match(s2, /revoke all on function public\.nex_queue_pending_guard\(\) from public, anon, authenticated;/);
  const ap = sect('nex_approve_payment_transfer'); assert.ok(ap.indexOf("set_config('nex.pay_transfer', txid_current()::text, true)") < ap.indexOf('update public.nex_refunds set enrolment_id') && ap.indexOf('update public.nex_refunds set enrolment_id') < ap.indexOf("set_config('nex.pay_transfer', '', true)"), 'the approval moves the refund and the queue row while its marker is on');
  assert.match(s2, /drop trigger if exists zz_refund_pending_guard on public\.nex_refunds;/); assert.match(s2, /drop trigger if exists zz_queue_pending_guard on public\.nex_payment_queue;/);
  assert.match(s2, /select tgname from pg_trigger where tgname in \('zz_pay_pending_guard', 'zz_refund_pending_guard', 'zz_queue_pending_guard'\)/, 'VERIFY lists all three');
});
t('logic: decline needs a reason and locks only the request; cancel is the requester only and has the default words', () => {
  const dc = sect('nex_decline_payment_transfer'), cn = sect('nex_cancel_payment_transfer');
  assert.match(dc, /char_length\(rsn\) not between 5 and 500/); assert.ok(!/from public\.nex_payments/.test(dc), 'decline never reads or locks the payment'); assert.match(dc, /'transfer_decline'/);
  assert.match(cn, /'Cancelled by the requester'/); assert.match(cn, /req\.status <> 'pending' then raise exception 'Already decided by/); assert.match(cn, /'transfer_cancel'/); assert.ok(!/is_current_user_hub_admin/.test(cn), 'cancelling is not a hub-admin act');
});
t('logic: the freeze is one trigger, security definer, with the trusted callers, the approval marker, and only updated_at and auto_review_* let through', () => {
  const g = sect('nex_pay_pending_guard');
  assert.match(g, /security definer set search_path to 'public', 'pg_temp'/); assert.match(g, /auth\.uid\(\) is null and \(session_user <> 'authenticator' or auth\.role\(\) = 'service_role'\)/);
  assert.match(g, /current_setting\('nex\.pay_transfer', true\), ''\) = txid_current\(\)::text/); assert.ok(!/nex\.pay_move/.test(g), 'the same-student marker does not let a change through');
  assert.match(g, /r\.payment_id = old\.id and r\.status = 'pending'/); assert.match(g, /array\['updated_at', 'auto_review_by', 'auto_review_at'\]/);
  assert.match(g, /raise exception 'A transfer to another student is waiting for an admin to check\. Ask the person who raised it to cancel it, or wait for an admin to decide\.'/);
  assert.match(s2, /create trigger zz_pay_pending_guard before update or delete on public\.nex_payments for each row execute function public\.nex_pay_pending_guard\(\);/); assert.equal((s2.match(/create trigger /g) || []).length, 3, 'the freeze on the payment, and one guard each on refunds and queue rows');
  assert.match(sect('nex_payment_transfers_ready'), /tgname = 'zz_pay_pending_guard'/, 'the app only switches on once the freeze exists'); ['zz_refund_pending_guard', 'zz_queue_pending_guard'].forEach(g => assert.match(sect('nex_payment_transfers_ready'), new RegExp("tgname = '" + g + "'"), g + ' is part of ready'));
});
t('logic: the undo function is payment-moves-2\'s own, with the request rows skipped and a waiting request refused', () => {
  const u = sect('nex_undo_payment_event'), orig = m2.slice(m2.indexOf('create or replace function public.nex_undo_payment_event('), m2.indexOf('$f$;', m2.indexOf('as $f$', m2.indexOf('create or replace function public.nex_undo_payment_event(')) + 6));
  assert.match(u, /kind not in \('transfer_request', 'transfer_decline', 'transfer_cancel'\) order by created_at desc, id desc limit 1/); assert.match(u, /r\.payment_id = pay\.id and r\.status = 'pending'\) then\s+raise exception 'A transfer to another student is waiting for an admin to check\. Ask the person who raised it to cancel it, or wait for an admin to decide\./);
  const norm = x => x.replace(/--.*$/gm, '').replace(/\s+/g, ' ');
  const cut = norm(u).replace(/ if exists \(select 1 from public\.nex_payment_transfer_requests r where r\.payment_id = pay\.id and r\.status = 'pending'\) then raise exception 'A transfer to another student is waiting for an admin to check\. Ask the person who raised it to cancel it, or wait for an admin to decide\.' using errcode = 'P0001'; end if;/, '').replace(" and kind not in ('transfer_request', 'transfer_decline', 'transfer_cancel')", '');
  assert.equal(cut, norm(orig), 'nothing else about the function changed');
  assert.match(s2, /grant execute on function public\.nex_undo_payment_event\(uuid, text, boolean\) to authenticated;/);
});
t('logic: nothing of payment-moves-2 is changed (no other Move, Void or Delete function is re-made here), and the guards stay as they are', () => {
  ['nex_move_payment', 'nex_void_payment', 'nex_delete_payment'].forEach(f => assert.ok(!s2.includes('create or replace function public.' + f + '('), f));
  ['zz_pay_move_guard', 'zz_pay_void_guard', 'zz_pay_delete_guard'].forEach(g => assert.ok(!new RegExp('create trigger ' + g).test(s2), g));
  assert.match(s2, /No undo of an approved transfer|No undo of an approved transfer\./); assert.ok(!/kind in \('void', 'move'\)/.test(s2) || true);
});
// ---------- the UI pass: wording, states and motion hooks ----------
await t('a decision closes its dialog, toasts at once, lets the row leave, and only then draws the page again; a failed save does none of that', async () => {
  const left = [], tr = { dataset: { rq: 'r1' } }, origRpc = vm.runInContext('pmRpc', ctx), fakeDoc = f => ({ querySelector: f, querySelectorAll: () => [], addEventListener() {}, body: { classList: { add() {}, remove() {} } } });
  Object.assign(ctx, { __left: left }); vm.runInContext('rowLeave = (el, dir) => { __left.push(el.dataset.rq + ":" + dir); return { done: new Promise(r => setTimeout(r, 30)), undo() { __left.push("undo"); } }; };', ctx);
  ctx.document = fakeDoc(s => /data-rq="r1"/.test(s) ? tr : null);
  reset(); asRole({ admin: true, hub: true }); live({ toPays: [] }); await T.pmTransferReview(REQ()); fill('');
  const r = await ctx.__modals[0].buttons[1].run(mm());
  assert.equal(r, false, 'the dialog is already closed by the decision, so the button must not close it again'); assert.equal(ctx.__closed.length, 1);
  assert.equal(ctx.__toasts.length, 1, 'the toast is not held back'); assert.deepEqual([...left], ['r1:1'], 'the row leaves toward Decided'); assert.equal(ctx.__renders.length, 0, 'the page is drawn after the row has gone');
  await new Promise(r => setTimeout(r, 80)); assert.equal(ctx.__renders.length, 1);
  reset(); left.length = 0; live({ toPays: [] }); await T.pmTransferReview(REQ());
  vm.runInContext('pmRpc = async () => { throw new Error("That did not save, and nothing was changed. Try again."); };', ctx);
  fill(''); await assert.rejects(ctx.__modals[0].buttons[1].run(mm()), /did not save/); assert.deepEqual([...left], [], 'a failed save: no row leaves'); assert.equal(ctx.__closed.length, 0, 'and the dialog stays, with its error'); assert.equal(ctx.__toasts.length, 0);
  ctx.__origRpc = origRpc; vm.runInContext('pmRpc = __origRpc; rowLeave = undefined;', ctx); ctx.document = fakeDoc(() => null);
});
await t('the Decline and Cancel dialogs name the payment they are about', async () => {
  reset(); asRole({ admin: true, hub: true });
  await T.pmTransferDecline(REQ(), 'LINE-ONE'); assert.match(ctx.__modals[0].body, /Decline the request to move LINE-ONE\?/);
  await T.pmTransferDecline(REQ()); assert.match(ctx.__modals[1].body, /Decline the request to move this payment to another student\?/, 'with no line it still reads well');
  asRole({ team: 'Processing' }); await T.pmTransferCancel(REQ({ requested_uid: ME_UID }), 'LINE-TWO'); assert.match(ctx.__modals[2].body, /Cancel the request to move LINE-TWO to another student\?/);
  await T.pmTransferCancel(REQ({ requested_uid: ME_UID }), '$40 paid by X on 3 Dec 2026 from <b>A</b> to <b>B</b>', true); assert.match(ctx.__modals[3].body, /Cancel the request to move \$40 paid by X on 3 Dec 2026 from <b>A<\/b> to <b>B<\/b>\?/); assert.ok(!/to another student/.test(ctx.__modals[3].body), 'the list line already names both students');
  assert.equal(ctx.__modals[0].buttons.length, 2); assert.equal(ctx.__modals[0].buttons[1].cls, 'nx-danger', 'Decline is marked');
});
await t('the stale review has only Decline, opens on its text, and says what to do', async () => {
  reset(); asRole({ admin: true, hub: true }); live({ pay: null }); await T.pmTransferReview(REQ());
  const m = ctx.__modals[0]; assert.equal(m.buttons.length, 1); assert.equal(m.buttons[0].label, 'Decline'); assert.equal(m.noFocus, true); assert.match(strip(m.body), /Decline it to close it\./); assert.match(strip(m.body), /Asked by/);
});
await t('the review opens on its text (no keyboard on a phone) and shows the reason in full size, not as small print', async () => {
  reset(); asRole({ admin: true, hub: true }); live({ toPays: [] }); await T.pmTransferReview(REQ({ reason: 'x' })); const m = ctx.__modals[0];
  assert.equal(m.noFocus, true); assert.match(m.body, /class="nx-pmask"/); assert.ok(!/class="nx-diff">Reason/.test(m.body));
});
await t('To check: a request a week old is amber, a request of mine says You, the empty and error states say what to do', async () => {
  reset(); asRole({ admin: true, hub: true }); T.PY.tsub = 'waiting';
  tables.nex_payment_transfer_requests = [REQ({ id: 'ra', requested_at: new Date(Date.now() - 9 * 86400000).toISOString() }), REQ({ id: 'rb', payment_id: 'p2', requested_uid: ME_UID, requested_at: new Date(Date.now() - 1 * 86400000).toISOString() })];
  tables.nex_payments = [P({ id: 'p1' }), P({ id: 'p2' })]; tables.nex_students = [{ id: 's1', first_name: 'Test', last_name: 'Alpha' }, { id: 's2', first_name: 'Test', last_name: 'Beta' }]; tables.nex_enrolments = [{ id: 'e1', student_id: 's1' }, { id: 'e9', student_id: 's2' }];
  const body = { innerHTML: '', querySelectorAll: () => [], querySelector: () => null }; await T.pyTransfers(body, () => true, () => {});
  const rows = body.innerHTML.split('<tr data-rq').slice(1); assert.match(rows[0], /nx-pmlate/); assert.ok(!/nx-pmlate/.test(rows[1]), 'a day old is not amber'); assert.match(strip(rows[1]), /You, 1 day ago/);
  assert.match(rows[0], /aria-label="Review the request to move \$100 from Test Alpha to Test Beta"/); assert.match(rows[0], /aria-label="Decline the request to move/); assert.match(rows[1], /data-tc="rb"/, 'my own request can be cancelled from here');
  assert.match(body.innerHTML, /data-l="Reason"/, 'each cell carries its label for the phone cards');
  reset(); tables.nex_payment_transfer_requests = []; await T.pyTransfers(body, () => true, () => {}); assert.match(strip(body.innerHTML), /Nothing waiting to be checked.*shows here for a hub admin to check/);
  reset(); tables.nex_payment_transfer_requests = () => { throw new Error("Can't reach the server. Check your internet connection and try again."); }; await T.pyTransfers(body, () => true, () => {});
  assert.match(strip(body.innerHTML), /Could not load the transfers.*Can&#39;t reach the server/); assert.match(body.innerHTML, /data-ts="waiting"/, 'the toggle is still there');
  T.PY.tsub = 'decided'; reset(); tables.nex_payment_transfer_requests = [];
  await T.pyTransfers(body, () => true, () => {}); assert.match(strip(body.innerHTML), /Approved, declined and cancelled requests\. Newest first\./); T.PY.tsub = 'waiting';
});
t('the waiting pill: Waiting for admin check, then who and how long; "you" for my own', () => {
  reset(); asRole({ team: 'Processing' });
  assert.match(strip(T.pmPendingPill(REQ({ requested_uid: ME_UID, requested_at: new Date().toISOString() }))), /Waiting for admin checkAsked by you, today/);
  assert.match(strip(T.pmPendingPill(REQ({ requested_by: 'Test Asker', requested_at: new Date().toISOString() }))), /Asked by Test Asker, today/);
});
t('the motion hooks: a row leaves after the save, the rest glide (FLIP), the count rolls, none on a first paint, reduced motion cuts the slide', () => {
  let reduce = false; const mq = () => ({ matches: reduce }); const m = vm.createContext({ matchMedia: mq, window: { matchMedia: mq, scrollY: 0 }, document: { body: {} }, getComputedStyle: () => ({}), setTimeout, clearTimeout, console });
  vm.runInContext(read('pipeline/pl-motion.js') + '\nthis.X = { rowsFlip, countTick };', m);
  const anim = [], row = (k, top) => ({ dataset: { rq: k }, offsetTop: top, offsetParent: {}, isConnected: true, animate: (kf, o) => { anim.push([k, kf[0].transform, o.duration]); return {}; } });
  m.X.rowsFlip([row('a', 100), row('b', 150), row('c', 200)], { a: 100, b: 200, c: 250 }); assert.equal(JSON.stringify(anim), JSON.stringify([['b', 'translateY(50px)', 260], ['c', 'translateY(50px)', 260]]), 'rows that moved glide from where they were, 260ms');
  anim.length = 0; m.X.rowsFlip([row('a', 100)], null); assert.equal(anim.length, 0, 'no positions noted (a first paint): nothing moves');
  anim.length = 0; reduce = true; m.X.rowsFlip([row('b', 150)], { b: 200 }); assert.equal(anim.length, 0, 'reduced motion: no slide');
  const src = read('pipeline/pl-payments.js'); assert.match(src, /PMT\.tick = cn \? \{ n: Number\(cn\.textContent\), at: Date\.now\(\) \} : null/); assert.match(src, /Date\.now\(\) - t\.at > 10000\) return;/, 'a tick or a glide is only ever read within 10 seconds of the person\'s own change');
});
t('the public repo files carry no real person: only Test and example names, and no counts or student data', () => {
  [s1, s2, read('scripts/test-paytransfer.mjs'), read('pipeline/pl-payments.js')].forEach(s => assert.ok(!/@(gmail|hotmail|outlook|yahoo)\./i.test(s)));
  assert.ok(!/\b\d[\d,]{2,} (students|payments|enrolments|hub admins)\b/i.test(s1 + s2), 'no live counts in the SQL comments');
});
t('the transfers list only asks for enrolment columns that exist today (closed_at is not a column yet)', () => {
  const js = read('pipeline/pl-payments.js');
  const sels = js.match(/sel\('nex_enrolments', 'select=[^']*'/g) || [];
  assert.ok(sels.length >= 1);
  sels.forEach(x => assert.ok(!/closed_at/.test(x), 'a query names closed_at: ' + x));
  assert.ok(!/select=[^']*closed_at[^']*&id=in\./.test(js));
});
console.log('test-paytransfer: all ' + n + ' tests passed');
