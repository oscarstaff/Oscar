// Tests for moving, voiding, restoring and deleting a payment (pipeline/pl-core.js, pl-ui.js, pl-payments.js, pl-students.js and the two payment-moves SQL files).
// The real files are loaded into a node `vm` context with a stub browser. Every network call is stubbed: nothing here touches the network or a database.
// Names and emails below are made up (Test Student Alpha, alpha@example.test).
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const read = f => fs.readFileSync(f, 'utf8');
const stub = () => new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => '' : stub(), apply: () => stub(), set: () => true });
const calls = [];   // every network attempt lands here, so a test can prove nothing was sent
const ctx = vm.createContext({
  console, document: stub(), window: stub(), navigator: {}, sessionStorage: { getItem() { return null; }, setItem() {} }, localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
  setTimeout, clearTimeout, setInterval() {}, route() {}, fetch: async (...a) => { calls.push(a); throw new Error('network is stubbed'); }, Element: { prototype: {} }, location: { hash: '' }, history: {},
  URLSearchParams, HRS: { locked: false }, BroadcastChannel: class { addEventListener() {} postMessage() {} close() {} }
});
const files = ['pl-core', 'pl-ui', 'pl-payments', 'pl-students'];
const src = {}; files.forEach(f => { src[f] = read('pipeline/' + f + '.js'); vm.runInContext(src[f], ctx, { filename: f }); });
vm.runInContext(`this.T = { ME, PAYM, UNDO, sumPaid, sumPending, payConfirmed, payStatusHtml, payVoidNote, payVoided, payMoveWhy, payDupes, payDupKey, payReasonErr, PAY_REASON, canPay, canVoidPay, canMovePay,
  enrClosed, ENR_CLOSED, ENR_CLOSED_WARN, STUDENT_MIN, kindOf, pmButtons, pmWarnings, pmMovePreview, pmPaidOn, pmAfterPaid, pmKindWord, pmRpc, payMovesReady, payVoidReady, payQueueFilter, payVoidQ, PAY_NOT_VOID, pmEventItem, pmNewestOf, payActions, pmVoid, pmDelete, pmMove, pmUndo, canMovePay, canEditPay, payLockWhy, LOCK, VIEW_ONLY_MSG };`, ctx);
const T = ctx.T;
const strip = h => h.replace(/<[^>]+>/g, '');
let n = 0; const t = (name, fn) => { const r = fn(); n++; if (r && typeof r.then === 'function') return r.then(() => console.log('ok  ' + name)); console.log('ok  ' + name); };
const asRole = (o) => { Object.assign(T.ME, { admin: false, hub: false, team: '', viewOnly: false, name: 'Test Person' }, o); };
const P = (o) => Object.assign({ id: 'p1', student_id: 's1', enrolment_id: 'e1', amount: 100, paid_on: '2026-12-01', verify_status: 'confirmed', method: 'Cash', reference: null, payer_name: 'Test Student Alpha' }, o);
const E = (o) => Object.assign({ id: 'e2', student_id: 's1', stage: 'docs_completed', deleted_at: null, closed_at: null }, o);

// ---------- a voided payment never counts and never reads Confirmed ----------
t('a voided payment is ignored by sumPaid and payConfirmed, even if verify_status still says confirmed', () => {
  const list = [P({ amount: 150 }), P({ id: 'p2', amount: 80, voided_at: '2026-12-02T00:00:00Z', verify_status: 'confirmed' })];
  assert.equal(T.sumPaid(list), 150);
  assert.equal(T.payConfirmed(list[1]), false);
  assert.equal(T.payConfirmed(list[0]), true);
  assert.equal(T.payConfirmed(null), true, 'old behaviour for a missing row is unchanged');
  assert.equal(T.sumPaid([P({ voided_at: 'x', verify_status: 'rejected' })]), 0);
});
t('a voided pending payment is not counted as pending either', () => assert.equal(T.sumPending([P({ amount: 40, verify_status: 'pending_verification', voided_at: 'x' }), P({ amount: 10, verify_status: 'pending_verification' })]), 10));
t('payStatusHtml: a voided payment shows Voided, never Confirmed, whatever else is set', () => {
  const h = T.payStatusHtml(P({ voided_at: '2026-12-02T00:00:00Z', verify_status: 'confirmed', auto_verified: true, handover_status: 'awaiting' }));
  assert.match(h, />Voided</); assert.ok(!/Confirmed|Auto-verified|Cash: admin/.test(h), h);
});
t('payStatusHtml: the old statuses are unchanged', () => {
  assert.match(T.payStatusHtml(P()), />Confirmed</); assert.match(T.payStatusHtml(P({ verify_status: 'pending_verification' })), />Pending verification</); assert.match(T.payStatusHtml(P({ verify_status: 'rejected' })), />Not received</);
});
t('the void reason is shown as escaped text, never as markup', () => {
  const bad = '<img src=x onerror=alert(1)> "quoted"';
  const h = T.payStatusHtml(P({ voided_at: 'x', void_reason: bad })) + T.payVoidNote(P({ voided_at: '2026-12-02T00:00:00Z', voided_by: '<b>Admin</b>', void_reason: bad }));
  assert.ok(!/<img|<b>Admin/.test(h), h); assert.match(h, /&lt;img/);
  assert.equal(T.payVoidNote(P()), '');
});

// ---------- move rules ----------
t('move matrix: what is allowed and what is refused', () => {
  assert.equal(T.payMoveWhy(P(), E()), '', 'a normal move to another enrolment of the same student');
  assert.match(T.payMoveWhy(P(), E({ id: 'e1' })), /already on that enrolment/, 'same enrolment');
  assert.match(T.payMoveWhy(P({ student_id: null }), E()), /Link to student/, 'no student');
  assert.match(T.payMoveWhy(P({ voided_at: 'x' }), E()), /voided/, 'voided');
  assert.match(T.payMoveWhy(P({ verify_status: 'rejected' }), E()), /Not received/, 'rejected');
  assert.match(T.payMoveWhy(P(), E({ student_id: 's2' })), /same student/, 'another student is not in this part');
  assert.match(T.payMoveWhy(P(), E({ deleted_at: '2026-12-01' })), /no longer there/, 'a removed enrolment');
  assert.match(T.payMoveWhy(P(), null), /no longer there/);
  assert.match(T.payMoveWhy(null, E()), /no longer there/);
  assert.equal(T.payMoveWhy(P({ verify_status: 'pending_verification' }), E()), '', 'a pending payment can move');
});
t('a closed target is NOT refused (Sanny, 16 Dec): it only warns', () => {
  assert.equal(T.payMoveWhy(P(), E({ stage: 'certificate_issued' })), '');
  assert.equal(T.payMoveWhy(P(), E({ closed_at: '2026-11-01' })), '');
});
t('enrClosed: closed_at, or one of the four closing stages', () => {
  assert.deepEqual([...T.ENR_CLOSED], ['certificate_issued', 'not_interested', 'blended', 'issue']);
  T.ENR_CLOSED.forEach(s => assert.equal(T.enrClosed({ stage: s }), true, s));
  assert.equal(T.enrClosed({ stage: 'docs_completed' }), false); assert.equal(T.enrClosed({ stage: 'placement' }), false);
  assert.equal(T.enrClosed({ stage: 'processed', closed_at: '2026-01-01T00:00:00Z' }), true);
  assert.equal(T.enrClosed(null), false); assert.equal(T.enrClosed({}), false);
});
t('moving into a closed enrolment warns and needs the tick', () => {
  const w = T.pmWarnings('move', P(), { pays: [P()], refunds: [], queue: [] }, E({ stage: 'certificate_issued' }));
  const c = w.find(x => x.text === T.ENR_CLOSED_WARN); assert.ok(c && c.ack === true);
  assert.equal(T.pmWarnings('move', P(), { pays: [P()], refunds: [], queue: [] }, E()).length, 0, 'an open target has no warning');
});
t('a processed queue row and a linked refund are named in the move preview', () => {
  const w = T.pmWarnings('move', P(), { pays: [P()], refunds: [{ id: 'r1', amount: 25, payment_id: 'p1', enrolment_id: 'e1' }], queue: [{ processing_step: 'processed' }] }, E());
  assert.ok(w.some(x => /goes back to Drafts/.test(x.text))); assert.ok(w.some(x => /refund of \$25 .* moves with the payment/.test(x.text)));
});

// ---------- duplicates ----------
t('duplicate key: same student, date and amount (100 and 100.00 are the same)', () => {
  assert.equal(T.payDupKey(P({ amount: '100.00' })), T.payDupKey(P({ amount: 100 })));
  assert.notEqual(T.payDupKey(P({ amount: 100.01 })), T.payDupKey(P()));
  assert.notEqual(T.payDupKey(P({ paid_on: '2026-12-02' })), T.payDupKey(P()));
  assert.notEqual(T.payDupKey(P({ student_id: 's9' })), T.payDupKey(P()));
});
t('duplicates: reference is compared only when both have one; voided and rejected are ignored; the payment is not its own duplicate', () => {
  const me = P({ reference: 'ABC1' });
  assert.equal(T.payDupes([me], me).length, 0, 'itself');
  assert.equal(T.payDupes([me, P({ id: 'p2', reference: 'abc1 ' })], me).length, 1, 'same reference, case and spaces ignored');
  assert.equal(T.payDupes([me, P({ id: 'p2', reference: 'ZZZ' })], me).length, 0, 'different references');
  assert.equal(T.payDupes([me, P({ id: 'p2', reference: null })], me).length, 1, 'one has no reference');
  assert.equal(T.payDupes([P({ reference: null }), P({ id: 'p2', reference: 'ZZZ' })], P({ reference: null })).length, 1, 'mine has none');
  assert.equal(T.payDupes([me, P({ id: 'p2', voided_at: 'x' })], me).length, 0, 'voided');
  assert.equal(T.payDupes([me, P({ id: 'p2', verify_status: 'rejected' })], me).length, 0, 'rejected');
  assert.equal(T.payDupes([me, P({ id: 'p2', amount: 101 })], me).length, 0, 'other amount');
});
t('a duplicate move: an admin (Yatra or hub) may continue (with the tick), anyone else is blocked', () => {
  const imp = { pays: [P(), P({ id: 'p2' })], refunds: [], queue: [] };
  asRole({ admin: false, team: 'Processing' }); let w = T.pmWarnings('move', P(), imp, E()).find(x => x.dup);
  assert.ok(w && w.ack === false && /Only an admin/.test(w.text));
  asRole({ admin: true, hub: false }); w = T.pmWarnings('move', P(), imp, E()).find(x => x.dup);
  assert.ok(w && w.ack === true, 'a Yatra-only admin may continue too (19 Dec 2026)');
  asRole({ admin: true, hub: true }); w = T.pmWarnings('move', P(), imp, E()).find(x => x.dup);
  assert.ok(w && w.ack === true);
});

// ---------- reason length ----------
t('reason: 4 is too short, 5 and 500 pass, 501 is too long, spaces do not count', () => {
  assert.ok(T.payReasonErr('abcd')); assert.equal(T.payReasonErr('abcde'), ''); assert.equal(T.payReasonErr('a'.repeat(500)), ''); assert.ok(T.payReasonErr('a'.repeat(501)));
  assert.ok(T.payReasonErr('  ab  ')); assert.ok(T.payReasonErr('   ')); assert.ok(T.payReasonErr('')); assert.ok(T.payReasonErr(null)); assert.equal(T.payReasonErr('  abcde  '), '');
  assert.equal(T.PAY_REASON.min, 5); assert.equal(T.PAY_REASON.max, 500);
});

// ---------- roles ----------
t('role matrix: void, restore and delete are admins (Yatra or hub); move is admin, Processing and Accounts', () => {
  const rows = [[{ admin: true, hub: true }, true, true], [{ admin: true, hub: false }, true, true], [{ team: 'Processing' }, false, true], [{ team: 'Accounts' }, false, true], [{ team: 'Enrolment' }, false, false], [{ team: 'Placement' }, false, false], [{ team: 'Evershine' }, false, false], [{ team: '' }, false, false]];
  rows.forEach(([r, vd, mv]) => { asRole(r); assert.equal(T.canVoidPay(), vd, JSON.stringify(r) + ' void'); assert.equal(T.canMovePay(), mv, JSON.stringify(r) + ' move'); });
});
t('buttons: hidden until the database has the functions, greyed for the wrong role', () => {
  T.PAYM.ok = false; asRole({ admin: true, hub: true }); assert.equal(T.pmButtons(P()), '', 'hidden before the SQL is run');
  T.PAYM.ok = true;
  asRole({ team: 'Processing' }); let h = T.pmButtons(P());
  assert.match(h, /data-pm="move"[^>]*>/); assert.ok(!/data-pm="move"[^>]*aria-disabled/.test(h), 'Processing may move');
  assert.ok(!/data-pm="void"|data-pm="del"/.test(h), 'Void and Delete are not on the row: they are inside Edit');
  asRole({ admin: true, hub: false }); h = T.pmButtons(P()); assert.ok(!/data-pm="void"|data-pm="del"/.test(h), 'no Void or Delete on the row for anyone'); assert.ok(!/data-pm="move"[^>]*aria-disabled/.test(h), 'a Yatra-only admin can move');
  asRole({ team: 'Enrolment' }); h = T.pmButtons(P()); assert.match(h, /data-pm="move"[^>]*aria-disabled="true"/);
  asRole({ admin: true, hub: true }); h = T.pmButtons(P()); assert.ok(!/aria-disabled/.test(h));
  h = T.pmButtons(P({ voided_at: 'x' }), { id: 'ev1', kind: 'void', reverses: null });
  assert.match(h, /data-pm="restore"[^>]*data-ev="ev1"|data-ev="ev1"[^>]*>/); assert.ok(!/data-pm="move"|data-pm="void"|data-pm="del"/.test(h), 'a voided payment: Restore, and More for an admin (Delete is behind it)'); assert.match(h, /data-pm="more"/, 'a hub admin gets More');
  asRole({ admin: true, hub: false }); h = T.pmButtons(P({ voided_at: 'x' }), { id: 'ev1', kind: 'void', reverses: null }); assert.match(h, /data-pm="more"/, 'a Yatra-only admin gets More too'); asRole({ admin: true, hub: true });
  h = T.pmButtons(P({ voided_at: 'x' }), { id: 'ev1', kind: 'void', reverses: 'ev0' }); assert.ok(!/restore/.test(h), 'an undone void has no Restore');
  h = T.pmButtons(P(), { id: 'ev2', kind: 'move', reverses: null }); assert.match(h, /data-pm="back"/);
  h = T.pmButtons(P(), { id: 'ev3', kind: 'move', reverses: 'ev2' }); assert.ok(!/data-pm="back"/.test(h), 'a move back cannot be moved back again');
  h = T.pmButtons(P({ student_id: null })); assert.ok(!/data-pm="move"/.test(h), 'no student: no Move');
  h = T.pmButtons(P({ verify_status: 'rejected' })); assert.ok(!/data-pm="move"/.test(h), 'not received: no Move');
  T.PAYM.ok = false;
});
t('payActions on a voided row offers no Edit, Verify or Link', () => {
  T.PAYM.ok = true; asRole({ admin: true, hub: true });
  const h = T.payActions(P({ voided_at: 'x', student_id: null, verify_status: 'pending_verification' }), 'all', { id: 'e', kind: 'void', reverses: null });
  assert.ok(!/data-editpay|data-vok|data-link/.test(h)); T.PAYM.ok = false;
});

// ---------- the Lead and Student line ($200) ----------
t('the line is exactly 200: 199.99 is a Lead, 200 is a Student', () => {
  assert.equal(T.STUDENT_MIN, 200);
  assert.equal(T.pmKindWord(199.99), 'Lead'); assert.equal(T.pmKindWord(200), 'Student'); assert.equal(T.pmKindWord(200.01), 'Student');
  assert.equal(T.kindOf({ paid_total: 199.99 }), 'lead'); assert.equal(T.kindOf({ paid_total: 200 }), 'student');
});
t('adding cents in the browser does not fall just under 200', () => {
  assert.equal(T.sumPaid([P({ amount: 109.22 }), P({ amount: 70.8 }), P({ amount: 19.98 })]), 200);
  assert.equal(T.kindOf({ paid_total: T.sumPaid([P({ amount: 189.17 }), P({ amount: 10.32 }), P({ amount: 0.51 })]) }), 'student');
});
t('voiding takes a student below 200: the preview says they become a Lead', () => {
  const a = P({ id: 'a', amount: 199.99 }), b = P({ id: 'b', amount: 0.01 });
  assert.equal(T.pmAfterPaid([a, b], b), 199.99);
  let w = T.pmWarnings('void', b, { pays: [a, b], refunds: [], queue: [] });
  assert.ok(w.some(x => /become a Lead/.test(x.text)), 'from 200 to 199.99');
  const c = P({ id: 'c', amount: 200 }), d = P({ id: 'd', amount: 50 });
  w = T.pmWarnings('void', d, { pays: [c, d], refunds: [], queue: [] });
  assert.ok(!w.some(x => /become a Lead/.test(x.text)), 'from 250 to 200 stays a Student');
  w = T.pmWarnings('delete', c, { pays: [c, d], refunds: [], queue: [] });
  assert.ok(w.some(x => /become a Lead/.test(x.text)), 'delete: from 250 to 50');
  assert.ok(w.some(x => /erases the payment/.test(x.text)), 'delete wording is stronger');
  w = T.pmWarnings('void', P({ id: 'z', verify_status: 'pending_verification', amount: 30 }), { pays: [c, P({ id: 'z', verify_status: 'pending_verification', amount: 30 })], refunds: [], queue: [] });
  assert.ok(!w.some(x => /become a Lead/.test(x.text)), 'a pending payment never counted, so nothing changes');
});
t('void and delete warnings: processed, placement, refund and bank-verified', () => {
  const p = P({ method: 'Bank transfer', verified_by: 'Test Accounts' });
  const w = T.pmWarnings('void', p, { pays: [p], refunds: [{ id: 'r', amount: 40, payment_id: 'p1' }], queue: [{ processing_step: 'processed' }], placed: true }).map(x => x.text).join(' | ');
  assert.match(w, /already processed/); assert.match(w, /placement is already set up/); assert.match(w, /refund of \$40 .* stays on record/); assert.match(w, /verified this against the bank statement \(Test Accounts\)/);
});
t('move preview: before and after on both enrolments, refunds linked to the payment travel with it', () => {
  const pays = [P({ id: 'p1', amount: 300, enrolment_id: 'e1' }), P({ id: 'p9', amount: 50, enrolment_id: 'e1' }), P({ id: 'p5', amount: 120, enrolment_id: 'e2' })];
  const refunds = [{ id: 'r1', amount: 20, enrolment_id: 'e1', payment_id: 'p1' }, { id: 'r2', amount: 10, enrolment_id: 'e1', payment_id: null }];
  assert.equal(T.pmPaidOn(pays, refunds, 'e1'), 320);
  const pv = T.pmMovePreview(pays[0], 'e1', 'e2', pays, refunds);
  assert.deepEqual(JSON.parse(JSON.stringify(pv)), { from: { before: 320, after: 40 }, to: { before: 120, after: 400 } });
  const pend = T.pmMovePreview(P({ id: 'p1', amount: 300, enrolment_id: 'e1', verify_status: 'pending_verification' }), 'e1', 'e2', [P({ id: 'p1', amount: 300, enrolment_id: 'e1', verify_status: 'pending_verification' })], []);
  assert.deepEqual(JSON.parse(JSON.stringify(pend)), { from: { before: 0, after: 0 }, to: { before: 0, after: 0 } }, 'a pending payment does not count on either side');
});

// ---------- the Activity line ----------
t('a history line names who, what and why, as escaped text', () => {
  const c = { s: { id: 's1' }, enr: [{ id: 'e1', qualification_id: 'q1', year: 2026 }, { id: 'e2', qualification_id: 'q2', year: 2026 }] };
  const h = T.pmEventItem({ kind: 'move', by_name: '<i>Admin</i>', amount: 100, from_enrolment_id: 'e1', to_enrolment_id: 'e2', from_student_id: 's1', to_student_id: 's1', reason: 'Wrong course <script>', created_at: '2026-12-01T01:00:00Z' }, c);
  assert.ok(!/<i>Admin|<script>/.test(h)); assert.match(h, /moved \$100/); assert.match(h, /Wrong course &lt;script&gt;/);
  assert.match(T.pmEventItem({ kind: 'delete', by_name: 'A', amount: 5, reason: 'dup entry', created_at: '2026-12-01T01:00:00Z' }, c), /deleted \$5 for good/);
  assert.match(T.pmEventItem({ kind: 'void', by_name: 'A', amount: 5, reason: 'dup entry', created_at: '2026-12-01T01:00:00Z' }, c), /voided/);
  assert.match(T.pmEventItem({ kind: 'restore', by_name: 'A', amount: 5, reason: 'dup entry', created_at: '2026-12-01T01:00:00Z' }, c), /restored/);
  assert.deepEqual(JSON.parse(JSON.stringify(T.pmNewestOf([{ payment_id: 'a', id: '2' }, { payment_id: 'a', id: '1' }, { payment_id: 'b', id: '3' }]))), { a: { payment_id: 'a', id: '2' }, b: { payment_id: 'b', id: '3' } }, 'the list is newest first, so the first one wins');
});

// ---------- the queries leave voided payments out (source checks on the real files) ----------
t('every list query carries the voided filter once the column exists', () => {
  const py = src['pl-payments'];
  assert.match(py, /'&student_id=is\.null' \+ vq/, 'Unmatched'); assert.match(py, /'&handover_status=eq\.awaiting' \+ vq/, 'Cash receipts');
  assert.match(py, /PAY_AUTO_Q \+ vq/, 'Auto-review'); assert.match(py, /'&verify_status=eq\.pending_verification' \+ vq/, 'To verify');
  assert.match(py, /processing_step=eq\.processed' \+ \(noVoid \? '&nex_payments\.voided_at=is\.null' : ''\)/, 'Processed list');
  assert.match(py, /processing_step=eq\.processed' \+ \(vr \? '&nex_payments\.voided_at=is\.null' : ''\)/, 'Processed count');
  assert.match(py, /'!inner' : ''\) \+ '\(id,amount/, 'the Processed embed is inner so the filter drops the rows');
  assert.match(py, /PAY_AUTO_Q \+ vq/, 'Auto-review count and banner');
  const st = src['pl-students'];
  assert.match(st, /'student_id=is\.null' \+ vq/, 'Overview Unmatched'); assert.match(st, /PAY_AUTO_Q \+ vq/, 'Overview banner'); assert.match(st, /handover_status=eq\.awaiting' \+ vq/, 'Overview cash');
  assert.match(src['pl-core'], /nex_payments\.voided_at=is\.null/, 'Drafts');
  assert.equal(T.PAY_NOT_VOID, 'voided_at=is.null'); assert.equal(T.payVoidQ(true), '&voided_at=is.null'); assert.equal(T.payVoidQ(false), '', 'nothing asked for before the SQL is run');
});
t('before the SQL is run no query asks for voided_at', () => {
  T.PAYM.col = false; assert.ok(!/voided_at/.test(T.payQueueFilter('new') + T.payQueueFilter('ready')));
  T.PAYM.col = true; assert.match(T.payQueueFilter('ready'), /nex_payments\.voided_at=is\.null/); T.PAYM.col = false;
});
t('the voided_at read is a plain read, so a view-only sign-in can ask too', () => assert.match(src['pl-core'], /sel\('nex_payments', 'select=voided_at&limit=1'\)/));

// ---------- readiness and the call wrappers (all stubbed) ----------
await t('payMovesReady: a missing column or function (400 or 404) means not ready, and the buttons stay hidden', async () => {
  T.PAYM.col = false; T.PAYM.cp = null; T.PAYM.ok = false; T.PAYM.p = null;
  const err = s => Object.assign(new Error('x'), { status: s });
  vm.runInContext('sel = async () => { throw Object.assign(new Error("no column"), { status: 400 }); };', ctx);
  assert.equal(await T.payMovesReady(), false); assert.equal(T.PAYM.ok, false);
  T.PAYM.cp = null; T.PAYM.p = null; T.PAYM.at = 0; T.PAYM.cat = 0;
  vm.runInContext('sel = async () => []; api = async () => { throw Object.assign(new Error("not found"), { status: 404 }); };', ctx);
  assert.equal(await T.payMovesReady(), false); assert.equal(T.PAYM.ok, false); assert.equal(T.PAYM.col, true, 'the column is there, the functions are not');
  T.PAYM.p = null; T.PAYM.at = 0;
  vm.runInContext('api = async () => ({ json: async () => true });', ctx);
  assert.equal(await T.payMovesReady(), true); assert.equal(T.PAYM.ok, true);
  assert.equal(T.UNDO.mute, 0, 'the check never leaves Undo muted');
});
await t('a function that is not there (404) says what to do and hides the buttons again', async () => {
  T.PAYM.ok = true;
  vm.runInContext('api = async () => { throw Object.assign(new Error("Request failed (404)"), { status: 404 }); };', ctx);
  await assert.rejects(T.pmRpc('nex_void_payment', {}), /not switched on yet.*Ask an admin/); assert.equal(T.PAYM.ok, false);
  vm.runInContext('api = async () => { throw Object.assign(new Error("Say why, in 5 to 500 characters."), { status: 400 }); };', ctx);
  await assert.rejects(T.pmRpc('nex_void_payment', {}), /Say why/, 'the database words pass through');
});
await t('a button pressed by the wrong role asks nothing and sends nothing', async () => {
  calls.length = 0; let shown = [];
  vm.runInContext('sel = async () => { throw new Error("must not read"); }; api = async () => { throw new Error("must not call"); }; showError = function (e) { this.__e = e && e.message; };', ctx);
  asRole({ team: 'Processing' }); await T.pmVoid(P()); assert.match(ctx.__e, /Only admins can void/);
  asRole({ team: 'Accounts' }); await T.pmVoid(P()); assert.match(ctx.__e, /Only admins can void/);
  asRole({ team: 'Processing' }); await T.pmDelete(P()); assert.match(ctx.__e, /Only admins can delete/);
  asRole({ team: 'Enrolment' }); await T.pmMove(P()); assert.match(ctx.__e, /Only the Processing and Accounts teams can move/);
  asRole({ admin: true, hub: true }); await T.pmMove(P({ voided_at: 'x' })); assert.match(ctx.__e, /voided/);
  assert.equal(calls.length, 0);
});

// ---------- the wording and the plumbing in the real files ----------
t('errors are never shown in a toast: the dialogs use showError, and pl-ui routes toast(msg, true) to it too', () => {
  const tail = src['pl-payments'].slice(src['pl-payments'].indexOf('Move, Void, Restore and Delete a payment'));
  assert.ok(!/toast\([^)]*,\s*true\)/.test(tail), 'the new code never calls toast(..., true)');
  assert.match(src['pl-ui'], /if \(bad\) \{ showError\(msg\); return; \}/);
});
t('the help text and the docs say admins (Yatra or hub, 19 Dec 2026)', () => {
  const f = read('pipeline/pl-help.js'); assert.match(f, /Only admins can void\./); assert.match(f, /Only admins \(open Edit on the payment\), and only when/); assert.match(f, /Only admins can void, restore or delete a payment/); assert.ok(!/hub admin/i.test(f.split('\n').filter(l => !l.includes('"id":"conversion-report"')).join('\n')), 'no hub-only wording left in the help, except for the Conversion report');
  assert.match(read('docs/ARCHITECTURE.md'), /ADMINS: `is_current_user_yatra_admin\(\)` since 19 Dec 2026/); assert.match(read('docs/ARCHITECTURE.md'), /nex\.pay_verify/);
});
t('the help entries are in pl-help.js', () => {
  const f = read('pipeline/pl-help.js');
  ['How do I move a payment to another enrolment?', 'How do I void a wrong payment?', 'Can a payment be deleted for good?', 'Where can I see what was moved, voided or deleted?'].forEach(q => assert.ok(f.includes(q), q));
});
t('the page, its docs and its workflow are wired', () => {
  assert.match(read('docs/ARCHITECTURE.md'), /Moving, voiding and deleting a payment/);
  assert.match(read('.github/workflows/check.yml'), /test-paymoves\.mjs/);
  const v = /nex\.html\?v=(\d+)/.exec(read('index.html'))[1]; assert.ok(Number(v) >= 257, 'the cache-buster was bumped, now ' + v);
});

// ---------- the SQL files (read as text; nothing is run) ----------
const s1 = read('scripts/sql/payment-moves-1-schema.sql'), s2 = read('scripts/sql/payment-moves-2-logic.sql');
t('both SQL files say NOT APPLIED first and carry a rollback and a verify block', () => {
  [s1, s2].forEach(s => { assert.match(s.split('\n')[0], /^-- NOT APPLIED/); assert.match(s, /-- ROLLBACK/); assert.match(s, /-- VERIFY/); });
});
t('schema: the events table has no foreign key, read-only for staff, anon locked out, a restrictive lock policy', () => {
  assert.match(s1, /payment_id\s+uuid not null,/); assert.ok(!/references/i.test(s1), 'no foreign key anywhere');
  assert.match(s1, /kind in \('transfer', 'move', 'void', 'restore', 'delete'\)/); assert.match(s1, /between 5 and 500/);
  assert.match(s1, /enable row level security/); assert.match(s1, /revoke all on public\.nex_payment_events from public, anon, authenticated/);
  assert.match(s1, /grant select on public\.nex_payment_events to authenticated/); assert.ok(!/grant (insert|update|delete|all)/i.test(s1));
  assert.ok(!/create policy [^;]* for (insert|update|delete)/i.test(s1)); assert.match(s1, /as restrictive for all to authenticated using \(\(select public\.yatra_lock_ok\(\)\)\)/);
  assert.match(s1, /using \(\(select public\.nex_open\(\)\)\)/); assert.match(s1, /add column if not exists voided_at/);
});
t('logic: every function is security definer, pins search_path, starts with the lock check, is revoked from public and anon', () => {
  ['nex_void_payment', 'nex_move_payment', 'nex_delete_payment', 'nex_undo_payment_event'].forEach(fn => {
    const i = s2.indexOf('create or replace function public.' + fn + '('); assert.ok(i > 0, fn);
    const body = s2.slice(i, s2.indexOf('$f$;', s2.indexOf('as $f$', i) + 6));
    assert.match(body, /security definer set search_path to 'public', 'pg_temp'/, fn);
    const first = body.slice(body.indexOf('begin\n') + 6).split('\n')[0]; assert.match(first, /yatra_lock_ok\(\)/, fn + ' first line');
    assert.match(body, /nex_view_only\(\)/, fn); assert.match(body, /auth\.uid\(\) is null/, fn);
    assert.match(s2, new RegExp('revoke all on function public\\.' + fn + '\\([^)]*\\) from public, anon;')); assert.match(s2, new RegExp('grant execute on function public\\.' + fn + '\\([^)]*\\) to authenticated;'));
    assert.match(body, /for update/, fn + ' locks the row');
  });
});
t('logic: who may do what', () => {
  const sect = name => { const i = s2.indexOf('create or replace function public.' + name + '('); return s2.slice(i, s2.indexOf('$f$;', s2.indexOf('as $f$', i) + 6)); };
  const HUB = /not coalesce\(public\.is_current_user_hub_admin\(\), false\)/;
  assert.match(sect('nex_void_payment'), HUB); assert.match(sect('nex_delete_payment'), HUB);
  assert.ok(!/nex_admin_ok/.test(sect('nex_void_payment')) && !/nex_admin_ok/.test(sect('nex_delete_payment')), 'void and delete do not use the wider nex_admin_ok');
  assert.match(sect('nex_move_payment'), /nex_team_ok\(array\['Processing', 'Accounts'\]\)/);
  assert.match(sect('nex_undo_payment_event'), /ev\.kind = 'void' and not coalesce\(public\.is_current_user_hub_admin\(\), false\)/);
  assert.match(sect('nex_move_payment'), /Only a hub admin can move a possible duplicate/);
  const mv = sect('nex_move_payment');
  assert.ok(!/if\s+(not\s+)?closed\b|closed\s+then|raise exception '[^']*(enrolment is closed|closed enrolment)/i.test(mv), 'a closed target is never refused (it is only reported back as closed_target)');
  assert.match(mv, /raise exception 'A payment can only be moved to another enrolment of the same student\./); assert.match(mv, /closing constant text\[\] := array\['certificate_issued', 'not_interested', 'blended', 'issue'\]/);
  assert.match(mv, /processing_step = case when qr\.processing_step = 'processed' then 'draft_not_made'/); assert.match(mv, /update public\.nex_refunds set enrolment_id = tgt\.id where payment_id = p_payment/);
  assert.match(sect('nex_delete_payment'), /insert into public\.nex_payment_events[\s\S]*delete from public\.nex_payments/, 'the history row is written before the delete');
  assert.match(sect('nex_void_payment'), /verify_status = 'rejected', voided_at = now\(\)/); assert.match(sect('nex_void_payment'), /nex\.auto_ack/);
  assert.match(sect('nex_undo_payment_event'), /A newer change was made to this payment/); assert.match(sect('nex_undo_payment_event'), /no longer where that move left it/);
});
t('logic: Void and Restore switch nex.pay_verify on for their UPDATE and off after (nex_pay_status would otherwise put verify_status back)', () => {
  const sect = name => { const i = s2.indexOf('create or replace function public.' + name + '('); return s2.slice(i, s2.indexOf('$f$;', s2.indexOf('as $f$', i) + 6)); };
  const around = (body, upd) => { const u = body.indexOf(upd); assert.ok(u > 0, upd); const on = body.lastIndexOf("set_config('nex.pay_verify', 'on', true)", u), off = body.indexOf("set_config('nex.pay_verify', '', true)", u); assert.ok(on > 0 && on < u && off > u, 'on before, off after: ' + upd); assert.ok(u - on < 400, 'on is right before the update'); };
  const v = sect('nex_void_payment'); around(v, "update public.nex_payments set verify_status = 'rejected'");
  const r = sect('nex_undo_payment_event'); around(r, "update public.nex_payments set verify_status = coalesce(ev.verify_status_before, 'confirmed')");
  const mv = sect('nex_move_payment'); assert.ok(!/pay_verify/.test(mv) && !/set (amount|method|verify_status)/.test(mv), 'a move touches neither amount, method nor verify_status');
  assert.match(s2, /VERIFY[\s\S]*verify_status reads 'rejected'[\s\S]*Restore: verify_status, verified_by, verified_at and verify_note read exactly as before the void/, 'the VERIFY block proves both');
  assert.match(s2, /nex_student_paid sp/, 'and compares the paid total'); assert.match(s2, /4\. Delete: .*paid_total has dropped/, 'for a delete too');
});
t('logic: the guards exist and close the direct routes', () => {
  ['zz_pay_move_guard', 'zz_pay_void_ins', 'zz_pay_void_guard', 'zz_pay_delete_guard'].forEach(g => assert.match(s2, new RegExp('create trigger ' + g + ' ')));
  assert.match(s2, /before delete on public\.nex_payments/); assert.match(s2, /interval '2 minutes'/); assert.match(s2, /txid_current\(\)::text/);
  assert.ok(!/drop policy[^;]*nex_payments_del/i.test(s2), 'the old policy is left as it is');
  assert.ok(!/create or replace function public\.nex_pay_(move|void|delete)_guard\(\) returns trigger\s+language plpgsql security definer/.test(s2), 'the guards are security invoker so they can tell a browser from the SQL editor');
});
t('UI: each payment button names its payment, Void and Delete sit in one red group, and the delete dialog button is the danger kind', () => {
  T.PAYM.ok = true; asRole({ admin: true, hub: true });
  const h = T.pmButtons(P());
  assert.match(h, /data-pm="move"[^>]*aria-label="Move payment of \$100/);
  assert.ok(!/data-pm="void"|data-pm="del"/.test(h), 'Void and Delete are not on the row');
  const ex = src['pl-payments'].match(/function pmEditExtras[^]*?\n}\n/)[0];
  assert.match(ex, /!canVoidPay\(\)/, 'only hub admins get them inside Edit'); assert.match(ex, /!PAYM\.ok/, 'and only once the database has them'); assert.match(ex, /p\.voided_at/, 'not on a voided payment');
  assert.match(ex, /nx-pmbad" data-pmx="void"[^]*nx-pmbad" data-pmx="del"/); assert.match(ex, /pmVoid\(p\)[^]*pmDelete\(p\)/);
  assert.match(src['pl-payments'], /pmEditExtras\(m, p\);\s*return m;/, 'Edit adds them');
  assert.match(src['pl-payments'], /label: 'Delete for good', primary: true, cls: 'nx-danger'/);
  assert.match(src['pl-ui'], /m\.swap = next =>/);
});
// ---------- the round of fixes: link stamp, immutable created_*, enrolment belongs to the student, queue rules, refund tick, restore duplicates ----------
const TRUSTED = "auth\\.uid\\(\\) is null and \\(session_user <> 'authenticator' or auth\\.role\\(\\) = 'service_role'\\)";
const sect2 = name => { const i = s2.indexOf('create or replace function public.' + name + '('); assert.ok(i > 0, name); return s2.slice(i, s2.indexOf('$f$;', s2.indexOf('as $f$', i) + 6)); };
t('link and unlink: the database stamps who linked it, and only that person can undo it within 2 minutes', () => {
  const g = sect2('nex_pay_move_guard');
  assert.match(g, /new\.linked_at := old\.linked_at; new\.linked_by := old\.linked_by; new\.linked_by_uid := old\.linked_by_uid;/, 'the browser never sets the stamp');
  assert.match(g, /elsif old\.student_id is null then[\s\S]*new\.linked_at := now\(\); new\.linked_by := nullif\(btrim\(public\.current_staff_name\(\)\), ''\); new\.linked_by_uid := auth\.uid\(\)/, 'Link to student stamps it, name and user id');
  assert.match(g, /new\.student_id is null and auth\.uid\(\) is not null and old\.linked_by_uid = auth\.uid\(\) and old\.linked_at > now\(\) - interval '2 minutes'/, 'unlink: the same signed-in user id, within 2 minutes (a same-name colleague cannot)');
  assert.ok(!/lower\(btrim\(coalesce\(old\.linked_by/.test(g), 'the name is for display only, never the check');
  assert.match(g, /new\.linked_at := null; new\.linked_by := null; new\.linked_by_uid := null;\s+new\.enrolment_id := null;/, 'the stamp is cleared and the enrolment goes with the link, so an unlink cannot name another student enrolment');
  assert.ok(!/updated_at/.test(g), 'the old "2 minutes since the last update" rule is gone');
  assert.match(s2, /create trigger zz_pay_move_guard before update on public\.nex_payments for each row\s+when \(old\.student_id is distinct from new\.student_id or old\.enrolment_id is distinct from new\.enrolment_id or old\.linked_at is distinct from new\.linked_at or old\.linked_by is distinct from new\.linked_by or old\.linked_by_uid is distinct from new\.linked_by_uid\)/, 'a hand-set stamp wakes the guard');
  assert.match(s1, /add column if not exists linked_at\s+timestamptz,\s+add column if not exists linked_by\s+text/); assert.match(s1, /add column if not exists linked_by_uid uuid/); assert.match(s1, /drop column if exists linked_by_uid, drop column if exists created_uid, drop column if exists linked_by, drop column if exists linked_at/, 'rolled back too');
  assert.match(sect2('nex_pay_link_ins'), /new\.linked_at := null; new\.linked_by := null; new\.linked_by_uid := null; new\.created_at := now\(\); new\.created_uid := auth\.uid\(\);/, 'a new payment starts clean and is stamped with its creator login');
});
t('created_at and created_by cannot be changed by hand (the fresh-payment Undo relies on them)', () => {
  const g = sect2('nex_pay_created_guard');
  assert.match(g, /new\.id := old\.id; new\.created_at := old\.created_at; new\.created_by := old\.created_by; new\.created_uid := old\.created_uid;/, 'id is immutable too'); assert.match(g, new RegExp(TRUSTED), 'the SQL editor and service role are still trusted');
  assert.match(s2, /create trigger zz_pay_created_guard before update on public\.nex_payments for each row\s+when \(old\.id is distinct from new\.id or old\.created_at is distinct from new\.created_at or old\.created_by is distinct from new\.created_by or old\.created_uid is distinct from new\.created_uid\)/);
  assert.match(sect2('nex_pay_delete_guard'), /old\.created_at > now\(\) - interval '2 minutes' and old\.created_at <= now\(\)/, 'the window needs a creation time that is not in the future');
});
t('an enrolment must belong to the payment student: in the guard, Move, and Move back', () => {
  const g = sect2('nex_pay_move_guard'); assert.ok((g.match(/e\.student_id = new\.student_id/g) || []).length >= 3, 'checked on the function route, the attach route and the link route');
  assert.match(sect2('nex_move_payment'), /tgt\.student_id is distinct from pay\.student_id/); assert.match(sect2('nex_undo_payment_event'), /src\.student_id is distinct from pay\.student_id/);
});
t('voided payments are locked: amount, method, handover, verification, student and enrolment', () => {
  assert.match(s2, /or \(old\.voided_at is not null and \(to_jsonb\(old\) - 'updated_at'\) is distinct from \(to_jsonb\(new\) - 'updated_at'\)\)\)/, 'every column, not a list');
  assert.match(sect2('nex_pay_void_guard'), /if old\.voided_at is not null then raise exception 'A voided payment cannot be changed/);
});
t('move: only rows on the current enrolment travel; instalment_no is cleared only on a processed row; an enrolment-less payment gets a draft', () => {
  const mv = sect2('nex_move_payment');
  assert.match(mv, /where payment_id = p_payment and enrolment_id is not distinct from pay\.enrolment_id order by id loop/, 'queue rows');
  assert.match(mv, /update public\.nex_refunds set enrolment_id = tgt\.id where payment_id = p_payment and enrolment_id is not distinct from pay\.enrolment_id/, 'refunds');
  assert.match(mv, /instalment_no = case when qr\.processing_step = 'processed' then null else instalment_no end/);
  assert.ok(!/set enrolment_id = tgt\.id, instalment_no = null/.test(mv), 'no blanket reset');
  assert.match(mv, /pay\.enrolment_id is null and pay\.verify_status = 'confirmed' and not exists \(select 1 from public\.nex_payment_queue where payment_id = p_payment\)/);
  assert.match(mv, /values \(tgt\.id, p_payment, 'draft_not_made', nm, 'instalment'\)/, 'an instalment when the enrolment already has another payment, like queuePayment()');
  assert.match(mv, /values \(tgt\.id, p_payment, 'draft_not_made', nm\)/); assert.match(mv, /queue_after, queue_inserted/);
  assert.match(src['pl-payments'], /const row = \{ enrolment_id: enrolmentId, payment_id: paymentId, processing_step: 'draft_not_made', updated_by: ME\.name \};\s+if \(later\) row\.queue_status = 'instalment';/, 'queuePayment() still does what the SQL copies');
  assert.match(s1, /queue_after\s+jsonb/); assert.match(s1, /queue_inserted\s+text/);
});
t('move back refuses when Processing has worked on the row since, and removes the draft the move added', () => {
  const u = sect2('nex_undo_payment_event');
  assert.match(u, /Processing has worked on this payment since it was moved, so it cannot be moved back/); assert.match(u, /x\.processing_step::text is not distinct from el ->> 'processing_step'/); assert.match(u, /delete from public\.nex_payment_queue where id::text = ev\.queue_inserted/);
  assert.match(u, /update public\.nex_payments set enrolment_id = ev\.from_enrolment_id/, 'back to no enrolment when it had none');
  assert.match(s2, /After Processing has changed the row: Move back refuses/, 'the VERIFY wording says so');
});
t('restore puts the verification marks back and checks duplicates; the function takes p_force_duplicate', () => {
  const u = sect2('nex_undo_payment_event');
  assert.match(u, /verified_by = ev\.verified_by_before, verified_at = ev\.verified_at_before, verify_note = ev\.verify_note_before/);
  assert.match(u, /Check it before you restore it/); assert.match(u, /p_force_duplicate boolean default false/);
  assert.match(s1, /verified_by_before\s+text,[\s\S]*verified_at_before\s+timestamptz,[\s\S]*verify_note_before\s+text,/);
  assert.match(s2, /drop function if exists public\.nex_undo_payment_event\(uuid, text\);/);
});
t('void and delete with a linked refund need the tick, and say the paid figure may go lower', () => {
  const imp = { pays: [P({ id: 'a', amount: 500 })], refunds: [{ id: 'r', amount: 40, payment_id: 'a' }], queue: [] };
  ['void', 'delete'].forEach(k => { const w = T.pmWarnings(k, P({ id: 'a', amount: 500 }), imp).find(x => /refund of \$40/.test(x.text)); assert.ok(w && w.ack === true, k); assert.match(w.text, /stays on record, and the enrolment.s paid figure may go lower/); });
  const none = T.pmWarnings('void', P({ id: 'a', amount: 500 }), { pays: [P({ id: 'a', amount: 500 })], refunds: [], queue: [] }); assert.ok(!none.some(x => x.ack), 'no refund: no extra tick needed from the warnings');
  const mv = T.pmWarnings('move', P({ id: 'a', amount: 500 }), imp, E()); assert.ok(mv.some(x => /moves with the payment/.test(x.text)) && !mv.some(x => x.ack), 'a move carries the refund and needs no tick for it');
});
t('restore warns about a duplicate, and about a closed enrolment, with a tick', () => {
  const v = P({ id: 'v', voided_at: 'x', verify_status: 'rejected' });
  const dupe = P({ id: 'o', amount: 100 }), me = P({ id: 'v', amount: 100, voided_at: 'x' });
  let w = T.pmWarnings('restore', me, { pays: [dupe, me], refunds: [], queue: [] }, E());
  assert.ok(w.some(x => x.dup && x.ack), 'duplicate');
  w = T.pmWarnings('restore', me, { pays: [me], refunds: [], queue: [] }, E({ stage: 'issue' })); assert.ok(w.some(x => x.text === T.ENR_CLOSED_WARN && x.ack), 'closed');
  assert.equal(T.pmWarnings('restore', me, { pays: [me], refunds: [], queue: [] }, E()).length, 0);
});
t('an enrolment-less move says a new draft is added', () => {
  const p = P({ enrolment_id: null }); assert.ok(T.pmWarnings('move', p, { pays: [p], refunds: [], queue: [] }, E()).some(x => /new draft is added for Processing/.test(x.text)));
  assert.ok(!T.pmWarnings('move', p, { pays: [p], refunds: [], queue: [{ processing_step: 'draft_made' }] }, E()).some(x => /new draft is added/.test(x.text)), 'not when a queue row exists');
  assert.ok(!T.pmWarnings('move', P({ enrolment_id: null, verify_status: 'pending_verification' }), { pays: [], refunds: [], queue: [] }, E()).some(x => /new draft is added/.test(x.text)), 'not for a pending payment');
});
t('the Lead and Student numbers at exactly 200 in the warnings', () => {
  const a = P({ id: 'a', amount: 150 }), b = P({ id: 'b', amount: 49.99 }), c = P({ id: 'c', amount: 50 });
  assert.ok(T.pmWarnings('void', b, { pays: [a, b], refunds: [], queue: [] }).some(x => /\$199\.99 to \$150/.test(x.text) || /goes from \$199\.99/.test(x.text)) === true);
  assert.ok(!T.pmWarnings('void', b, { pays: [a, b], refunds: [], queue: [] }).some(x => /become a Lead/.test(x.text)), '199.99 to 150: already a Lead');
  assert.ok(T.pmWarnings('void', c, { pays: [a, c], refunds: [], queue: [] }).some(x => /goes from \$200 to \$150\. That is under \$200, so they become a Lead/.test(x.text)), '200 to 150');
  assert.ok(!T.pmWarnings('void', P({ id: 'z', amount: 0.01 }), { pays: [P({ id: 'y', amount: 200 }), P({ id: 'z', amount: 0.01 })], refunds: [], queue: [] }).some(x => /become a Lead/.test(x.text)), '200.01 to 200 stays a Student');
});
t('the live list has the history table, and the schema pings on it', () => {
  const lv = read('pipeline/pl-live.js'); assert.ok((lv.match(/'nex_payment_events'/g) || []).length >= 2, 'both the student page and the Payments page'); assert.match(s1, /on public\.nex_payment_events for each statement execute function public\.nex_live_ping_fn\(\)/); assert.match(s1, /drop trigger if exists t_live_ping on public\.nex_payment_events/);
});
t('the lists recover when voided_at goes away, and the ready check is a plain read', () => {
  assert.match(src['pl-core'], /r\.status === 400 && \/voided_at\/\.test\(m\) && \(PAYM\.col \|\| PAYM\.ok\)\) payVoidReset\(\)/);
  assert.match(src['pl-core'], /api\('rpc\/nex_payment_moves_ready'\);/); assert.ok(!/nex_payment_moves_ready', \{ method: 'POST'/.test(src['pl-core']), 'no POST, so lvWrote is not called');
  T.PAYM.col = true; T.PAYM.ok = true; vm.runInContext('payVoidReset()', ctx); assert.equal(T.PAYM.col, false); assert.equal(T.PAYM.ok, false);
});
t('Back to step 1 keeps the reason; the newest event comes from the shown payments; a voided payment shows no processing pills', () => {
  assert.match(src['pl-payments'], /draft\.reason = r\.value; back\(\)/); assert.match(src['pl-payments'], /pmReasonHtml\(draft\.reason\)/);
  assert.match(src['pl-students'], /pmNewest\(pays\.map\(x => x\.id\)\)/); assert.match(src['pl-students'], /pev = c\.pnewest \|\| \{\}/); assert.ok(!/pmNewestOf\(c\.pevents\)/.test(src['pl-students']));
  assert.match(src['pl-students'], /p\.voided_at \? '<span class="nx-muted">Voided<\/span>' : q && q\.processing_step \?/);
});
t('the public repo files carry no real person: only Test and example names', () => {
  [s1, s2, read('scripts/test-paymoves.mjs'), read('pipeline/pl-payments.js')].forEach(s => assert.ok(!/@(gmail|hotmail|outlook|yahoo)\./i.test(s)));
});

// ---------- the final guard round: who counts as trusted, the creator and linker ids, the enrolment check on insert ----------
t('trusted callers: no login and not an API request (or the service role); a definer function run by an API user is still checked', () => {
  ['nex_pay_move_guard', 'nex_pay_link_ins', 'nex_pay_created_guard', 'nex_pay_void_guard', 'nex_pay_delete_guard'].forEach(fn => assert.match(sect2(fn), new RegExp(TRUSTED), fn));
  assert.ok(!/current_user not in/.test(s2), 'the old current_user test is gone from every guard');
  assert.ok(!/auth\.role\(\), ''\) in/.test(s2), 'no role-or-service clause in the functions');
  assert.ok(!/payments-routing-2-logic/.test(s2.replace(/--.*$/gm, '')), 'the routing file is not touched by this change');
});
t('insert: the enrolment must belong to the student, and the creator is stamped by the database', () => {
  const g = sect2('nex_pay_link_ins');
  assert.match(g, /new\.enrolment_id is not null and not exists \(select 1 from public\.nex_enrolments e where e\.id = new\.enrolment_id and e\.student_id = new\.student_id\)/, 'a null student with an enrolment is refused too');
  assert.match(g, /new\.created_by := btrim\(public\.current_staff_name\(\)\)/);
  assert.match(s1, /add column if not exists created_uid uuid/);
});
t('fresh-payment delete and unlink compare user ids, never names; a row with no created_uid never qualifies', () => {
  const d = sect2('nex_pay_delete_guard');
  assert.match(d, /old\.created_uid is not null and old\.created_uid = auth\.uid\(\)/); assert.ok(!/created_by/.test(d), 'the name is not the check');
});
t('id is immutable for staff', () => {
  assert.match(sect2('nex_pay_created_guard'), /new\.id := old\.id;/);
});
t('the headers say the functions need a signed-in hub admin', () => {
  assert.match(s2, /needs a signed-in staff user \(auth\.uid\(\) is not null\)|need a signed-in staff user \(auth\.uid\(\) is not null\)/);
  assert.match(s2, /request\.jwt\.claim\.sub/); assert.ok(!/SQL editor \/ service role\)? can (run|call) (them|it)/i.test(s2));
  assert.ok(!/or the SQL editor \/ service role/.test(read('docs/ARCHITECTURE.md')), 'the doc no longer says the editor can void');
});
t('view-only accounts: Move, Move back, Void, Restore, Delete and Edit are locked with the view-only message', () => {
  T.PAYM.ok = true; T.PAYM.col = true;
  const lock = (h, k) => { const m = h.match(new RegExp('<button[^>]*data-pm="' + k + '"[^>]*>')); assert.ok(m, k + ' is drawn'); return m[0]; };
  asRole({ admin: true, hub: true, team: 'Accounts', viewOnly: true });
  assert.equal(T.canMovePay(), false); assert.equal(T.canVoidPay(), false); assert.equal(T.canEditPay(), false);
  let h = T.pmButtons(P(), { kind: 'move', id: 'ev1' });
  assert.ok(!/data-pm="void"|data-pm="del"/.test(h), 'no Void or Delete on the row');
  ['move', 'back'].forEach(k => { const b = lock(h, k); assert.match(b, /aria-disabled="true"/, k); assert.ok(b.includes('data-lock="' + T.LOCK.vo + '"'), k + ' says view-only: ' + b); });
  h = T.pmButtons(P({ voided_at: 'x' }), { kind: 'void', id: 'ev2' });
  assert.ok(lock(h, 'restore').includes('data-lock="' + T.LOCK.vo + '"'), 'restore'); assert.ok(!/data-pm="more"/.test(h), 'view-only: no More');
  assert.match(T.payActions(P(), 'all', null), /data-editpay="p1"[^>]*aria-disabled="true"/, 'Edit is locked too');
  // the same person without the view-only flag can do it all
  asRole({ admin: true, hub: true, team: 'Accounts' });
  assert.equal(T.canMovePay(), true); assert.equal(T.canVoidPay(), true); assert.equal(T.canEditPay(), true);
  h = T.pmButtons(P(), null); assert.ok(!/aria-disabled/.test(lock(h, 'move')));
  // a team that cannot move still hears the role reason, not the view-only one
  asRole({ team: 'Enrolment' }); assert.ok(lock(T.pmButtons(P(), null), 'move').includes('data-lock="' + T.LOCK.pay + '"'));
  assert.match(src['pl-students'], /lockIf\(canEditPay\(\), payLockWhy\(LOCK\.pay\)\)/);
});
await t('view-only: the dialogs refuse before they read anything, with the view-only message and no network call', async () => {
  asRole({ admin: true, hub: true, team: 'Accounts', viewOnly: true }); const before = calls.length;
  await T.pmVoid(P()); await T.pmDelete(P()); await T.pmMove(P()); await T.pmUndo(P(), 'ev1', 'move'); await T.pmUndo(P(), 'ev1', 'void');
  assert.equal(calls.length, before, 'no network call'); assert.match(src['pl-payments'], /if \(ME\.viewOnly\) return showError\(new Error\(VIEW_ONLY_MSG\), 'Not allowed'\)/);
  assert.ok((src['pl-payments'].match(/if \(ME\.viewOnly\) return showError\(new Error\(VIEW_ONLY_MSG\), 'Not allowed'\);/g) || []).length >= 4, 'the four #331 dialogs, and the transfer dialogs after them');
  asRole({});
});
t('phone: the 44px rule beats .nx-btn.sm (36px) for the payment buttons', () => {
  const css = read('nex.html'); const m = css.match(/@media \(max-width:760px\),\(pointer:coarse\)\{\s*([^}]*\.nx-pmacts[^}]*)\}/); assert.ok(m, 'rule found');
  assert.match(m[1], /\.nx-pmacts \.nx-btn\.sm/); assert.match(m[1], /\.nx-btn\.sm\[data-pm\]/); assert.match(m[1], /min-height:44px/);
});
console.log('test-paymoves: all ' + n + ' tests passed');
