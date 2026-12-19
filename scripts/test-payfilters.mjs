// Tests for the Payments tab filters, inline and bulk queue edits (pipeline/pl-payments.js: pyKeys, pyFilterQ, pyTableSelect, pyQueueSelect, pyHashRead, pyHashOf, pyClean,
// pyQuick, pyQuickOf, pyChips, pyInlineState, pyQSel, pyQueueCells, pyBulkPatch, pyBulkAsk, pyBulkApply) and the payment follow-up rule (pipeline/pl-students.js: fuPayDue).
// The real files are loaded into a node `vm` context with a stub browser. Every network call is stubbed: nothing here touches a database. Names are made up.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const read = f => fs.readFileSync(f, 'utf8');
const stub = () => new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => '' : stub(), apply: () => stub(), set: () => true });
const NET = [];
const ctx = vm.createContext({
  console, document: stub(), window: stub(), navigator: {}, sessionStorage: { getItem() { return null; }, setItem() {} }, localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
  setTimeout, clearTimeout, setInterval() {}, route() {}, fetch: async (u, o) => { NET.push([u, o]); throw new Error('network is stubbed'); }, Element: { prototype: {} }, location: { hash: '' }, history: { state: null, replaceState() {} },
  URLSearchParams, HRS: { locked: false }, BroadcastChannel: class { addEventListener() {} postMessage() {} close() {} }
});
['pl-core', 'pl-ui', 'pl-payments', 'pl-students'].forEach(f => vm.runInContext(read('pipeline/' + f + '.js'), ctx, { filename: f }));
vm.runInContext(`
  REF.status.payment_queue = [{ key: 'instalment', label: 'Instalment', active: true }, { key: 'not_found', label: 'Not found', active: true }, { key: 'old_one', label: 'Old one', active: false }];
  REF.status.processing = [{ key: 'draft_not_made', label: 'Draft not made', active: true }, { key: 'draft_made', label: 'Draft made', active: true }, { key: 'ready_to_process', label: 'Ready to process', active: true }, { key: 'processed', label: 'Processed', active: true }];
  REF.staff = ['Test Staff One', 'Test Staff Two'];
  PS.plc = true;
  this.T = { ME, PY, PS, PAYT, PMT, REF, pyKeys, pyFilterQ, pyTableSelect, pyQueueSelect, pyHashRead, pyHashOf, pyClean, pyQuick, pyQuickOf, pyChips, pyFilterHtml, pyInlineState, pyQSel, pyQueueCells, pyQueueRow,
    pyBulkPatch, pyBulkAsk, pyBulkApply, pyMinPaid, fuPayDue, fuMin, sydToday };
  this.SET = { upd: null, confirm: null };
`, ctx);
/* the saves and the confirm box, recorded and never sent */
vm.runInContext(`
  var LOG = { upd: [], toast: [], confirm: [] }, CONFIRM_ANSWER = true;
  upd = async (t, m, p) => { LOG.upd.push([t, m, JSON.parse(JSON.stringify(p))]); return { id: 'x' }; };
  confirmBox = async (title, msg, ok) => { LOG.confirm.push([title, msg, ok]); return CONFIRM_ANSWER; };
  toast = (m, bad) => { LOG.toast.push([m, !!bad]); };
`, ctx);
const T = ctx.T, R = s => vm.runInContext(s, ctx);
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
const asRole = o => Object.assign(T.ME, { admin: false, hub: false, team: '', teams: [], viewOnly: false, name: 'Test Person' }, o);
const setF = (view, f, sub) => { T.PY.f = {}; T.PY.f[view] = Object.assign({}, f); T.PY.sub = sub || 'new'; T.PY.min = 500; T.PY.noQ = false; };
const parts = q => q ? q.slice(1).split('&') : [];

await t('pyKeys: each tab shows only the filters that make sense there', () => {
  T.PY.sub = 'new';
  assert.deepEqual([...T.pyKeys('all')], ['from', 'to', 'method', 'qs', 'step', 'by', 'below']);
  assert.deepEqual([...T.pyKeys('drafts')], ['from', 'to', 'method', 'qs', 'step', 'plc', 'by', 'below']);
  T.PY.sub = 'ready'; assert.ok(!T.pyKeys('drafts').includes('step'), 'Ready to Process has one step, so no step filter'); T.PY.sub = 'new';
  assert.ok(!T.pyKeys('processed').includes('step'), 'Processed is all one step');
  assert.deepEqual([...T.pyKeys('cash')], ['from', 'to', 'by']); assert.deepEqual([...T.pyKeys('transfers')], []);
  ['verify', 'unmatched', 'autoreview', 'cash'].forEach(v => assert.ok(!T.pyKeys(v).some(k => ['qs', 'step', 'plc', 'below'].includes(k)), v));
  T.PS.plc = false; assert.ok(!T.pyKeys('drafts').includes('plc'), 'no Placement filter before the column exists'); T.PS.plc = true;
  assert.ok(!Object.values(R('PY_FKEYS')).some(l => l.includes('agent')), 'no Agent filter');
});
await t('pyFilterQ on a payment list: each filter, as PostgREST text', () => {
  const one = (f, view) => { setF(view || 'all', f); return T.pyFilterQ(view || 'all', false); };
  assert.equal(one({}), '');
  assert.equal(one({ from: '2026-12-01' }), '&paid_on=gte.2026-12-01');
  assert.equal(one({ to: '2026-12-19' }), '&paid_on=lte.2026-12-19', 'paid_on is a date: lte takes the whole day');
  assert.equal(one({ method: 'Bank transfer' }), '&method=ilike.Bank%20transfer');
  assert.equal(one({ qs: 'not_found' }), '&nex_payment_queue.queue_status=eq.not_found');
  assert.equal(one({ qs: '__none' }), '&nex_payment_queue.queue_status=is.null');
  assert.equal(one({ step: 'draft_made' }), '&nex_payment_queue.processing_step=eq.draft_made');
  assert.equal(one({ by: 'import' }), '&created_by=like.Import*');
  assert.equal(one({ by: 'yatra' }), '&and=(or(created_by.is.null,created_by.not.like.Import*))', 'not "or=": that key is the search\'s');
  assert.equal(one({ by: 'Test Staff One' }), '&created_by=eq.Test%20Staff%20One');
  assert.equal(one({ below: '1' }), '&nex_students.nex_student_paid.paid_total=lt.500');
  T.PY.min = 650; assert.equal(T.pyFilterQ('all', false), '&nex_students.nex_student_paid.paid_total=lt.650', 'the minimum from the database');
  T.PY.min = null; assert.equal(T.pyFilterQ('all', false), '&nex_students.nex_student_paid.paid_total=lt.500', 'falls back to $500');
  assert.deepEqual(parts(one({ from: '2026-12-01', to: '2026-12-19', method: 'Cash', by: 'import' })), ['paid_on=gte.2026-12-01', 'paid_on=lte.2026-12-19', 'method=ilike.Cash', 'created_by=like.Import*']);
});
await t('pyFilterQ on the queue (Drafts, Processed): the payment\'s columns sit under nex_payments, the student under the enrolment', () => {
  const one = (f, view, sub) => { setF(view || 'drafts', f, sub); return T.pyFilterQ(view || 'drafts', true); };
  assert.equal(one({ from: '2026-12-01', to: '2026-12-02' }), '&nex_payments.paid_on=gte.2026-12-01&nex_payments.paid_on=lte.2026-12-02');
  assert.equal(one({ method: 'Cash' }), '&nex_payments.method=ilike.Cash');
  assert.equal(one({ qs: 'instalment' }), '&queue_status=eq.instalment'); assert.equal(one({ qs: '__none' }), '&queue_status=is.null');
  assert.equal(one({ step: 'draft_made' }), '&processing_step=eq.draft_made');
  assert.equal(one({ step: 'draft_made' }, 'drafts', 'ready'), '', 'a step filter left over from New is not used on Ready to Process');
  assert.equal(one({ plc: 'plc_done' }), '&nex_enrolments.placement_status=eq.plc_done');
  assert.equal(one({ plc: 'plc_nyc' }, 'processed'), '&nex_enrolments.or=(placement_status.is.null,placement_status.eq.plc_nyc)');
  assert.equal(one({ by: 'import' }), '&nex_payments.created_by=like.Import*');
  assert.equal(one({ by: 'yatra' }), '&nex_payments.or=(created_by.is.null,created_by.not.like.Import*)');
  assert.equal(one({ below: '1' }), '&nex_enrolments.nex_students.nex_student_paid.paid_total=lt.500');
  assert.equal(one({ qs: 'instalment', step: 'draft_made' }, 'processed'), '&queue_status=eq.instalment', 'Processed has no step filter');
  setF('verify', { qs: 'instalment', below: '1', from: '2026-12-01' }); assert.equal(T.pyFilterQ('verify', false), '&paid_on=gte.2026-12-01', 'To verify ignores the filters it does not show');
  setF('transfers', { from: '2026-12-01' }); assert.equal(T.pyFilterQ('transfers', false), '');
});
await t('the select: an embed is !inner only when a filter needs it', () => {
  setF('all', {});
  assert.equal(T.pyTableSelect(''), 'select=*,nex_students(first_name,last_name,email),nex_payment_queue(id,queue_status,processing_step,updated_at,updated_by)');
  assert.equal(T.pyTableSelect('&nex_payment_queue.queue_status=is.null'), 'select=*,nex_students(first_name,last_name,email),nex_payment_queue!inner(id,queue_status,processing_step,updated_at,updated_by)');
  assert.equal(T.pyTableSelect('&nex_students.nex_student_paid.paid_total=lt.500'), 'select=*,nex_students!inner(first_name,last_name,email,nex_student_paid!inner(paid_total)),nex_payment_queue(id,queue_status,processing_step,updated_at,updated_by)');
  T.PY.noQ = true; assert.equal(T.pyTableSelect(''), 'select=*,nex_students(first_name,last_name,email)', 'without the queue join the list still loads'); T.PY.noQ = false;
  const base = T.pyQueueSelect('', false, false, '');
  assert.ok(base.startsWith('select=*,nex_payments(id,amount,') && /nex_enrolments\(id,student_id,qualification_id,fee,nex_students\(id,first_name,last_name,email\)\)$/.test(base), base);
  assert.ok(!/pays:nex_payments/.test(base), 'the fee figures are no longer read');
  assert.match(T.pyQueueSelect('', true, false, ''), /^select=\*,nex_payments!inner\(/, 'Drafts always need a confirmed payment');
  assert.match(T.pyQueueSelect('&nex_payments.paid_on=gte.2026-12-01', false, false, ''), /nex_payments!inner\(/);
  assert.match(T.pyQueueSelect('&nex_enrolments.placement_status=eq.plc_done', false, false, ',placement_status'), /nex_enrolments!inner\(id,student_id,qualification_id,fee,placement_status,nex_students\(/);
  assert.match(T.pyQueueSelect('&nex_enrolments.nex_students.nex_student_paid.paid_total=lt.500', false, false, ''), /nex_enrolments!inner\(.*nex_students!inner\(id,first_name,last_name,email,nex_student_paid!inner\(paid_total\)\)\)$/);
});
await t('the address: filters go in and come back out the same', () => {
  T.PY.f = {}; T.PY.page = 3; T.PY.sel = 'row1';
  assert.equal(T.pyHashRead('view=drafts&from=2026-12-01&to=2026-12-19&qs=not_found&step=draft_made&plc=plc_done&method=Cash&by=Test+Staff+One&below=1'), true);
  assert.equal(T.PY.view, 'drafts'); assert.equal(T.PY.sub, 'new'); assert.equal(T.PY.page, 0); assert.equal(T.PY.sel, null);
  assert.deepEqual({ ...T.PY.f.drafts }, { from: '2026-12-01', to: '2026-12-19', method: 'Cash', qs: 'not_found', step: 'draft_made', plc: 'plc_done', by: 'Test Staff One', below: '1' });
  const h = T.pyHashOf(); assert.equal(h, 'view=drafts&from=2026-12-01&to=2026-12-19&method=Cash&qs=not_found&step=draft_made&plc=plc_done&by=Test+Staff+One&below=1');
  const keep = JSON.stringify(T.PY.f.drafts); T.PY.f = {}; T.pyHashRead(h); assert.equal(JSON.stringify(T.PY.f.drafts), keep, 'round trip');
  T.pyHashRead('view=processed&from=2026-11-01'); assert.equal(T.pyHashOf(), 'view=processed&from=2026-11-01');
  T.pyHashRead('view=all'); assert.equal(T.pyHashOf(), 'view=all');
  T.pyHashRead('view=drafts&sub=ready&step=draft_made'); assert.equal(T.pyHashOf(), 'view=drafts&sub=ready', 'Ready to Process writes no step');
});
await t('the address: old links keep working, and a bad value is dropped', () => {
  T.pyHashRead('view=toprocess'); assert.equal(T.PY.view, 'drafts'); assert.equal(T.PY.sub, 'ready');
  T.pyHashRead('view=attention'); assert.equal(T.PY.view, 'drafts'); assert.equal(T.PY.sub, 'ready');
  T.pyHashRead('sub=ready'); assert.equal(T.PY.view, 'drafts'); assert.equal(T.PY.sub, 'ready');
  T.pyHashRead('view=drafts'); assert.equal(T.PY.sub, 'new', 'a link to Drafts opens New');
  T.pyHashRead('view=drafts&sub=ready'); assert.equal(T.PY.sub, 'ready'); assert.equal(T.pyHashOf(), 'view=drafts&sub=ready', 'the Overview link is already the canonical address');
  T.PY.view = 'processed'; T.PY.f.processed = { method: 'Cash' };
  assert.equal(T.pyHashRead(''), false, 'a plain #/payments keeps the tab and its filters'); assert.equal(T.PY.view, 'processed'); assert.equal(T.PY.f.processed.method, 'Cash');
  T.pyHashRead('view=nonsense'); assert.equal(T.PY.view, 'all');
  T.pyHashRead('view=all&from=19-12-2026&to=2026-12-19);drop&method=Cheque&qs=drop_table&step=x&by=Somebody+Else&below=yes&plc=zz');
  assert.deepEqual({ ...T.PY.f.all }, {}, 'nothing the list does not offer is kept');
  ['from', 'to'].forEach(k => assert.equal(T.pyClean(k, '2026-02-30'), '2026-02-30', 'shape only: the database answers an impossible day'));
  assert.equal(T.pyClean('by', 'import'), 'import'); assert.equal(T.pyClean('by', 'yatra'), 'yatra'); assert.equal(T.pyClean('qs', '__none'), '__none');
  assert.equal(T.pyClean('qs', 'old_one'), 'old_one', 'a retired queue status can still be looked for');
});
await t('Sydney days: the quick picks and their bounds', () => {
  const D = '2026-12-19';
  assert.deepEqual({ ...T.pyQuick('today', D) }, { from: D, to: D });
  assert.deepEqual({ ...T.pyQuick('week', D) }, { from: '2026-12-13', to: D }, 'seven days counting today');
  assert.deepEqual({ ...T.pyQuick('month', D) }, { from: '2026-12-01', to: D });
  assert.deepEqual({ ...T.pyQuick('old', D) }, { from: '', to: '2026-11-18' }, 'paid 31 or more days ago');
  assert.deepEqual({ ...T.pyQuick('week', '2026-03-03') }, { from: '2026-02-25', to: '2026-03-03' }, 'across a month end');
  assert.deepEqual({ ...T.pyQuick('month', '2027-01-01') }, { from: '2027-01-01', to: '2027-01-01' });
  assert.deepEqual({ ...T.pyQuick('week', '2026-10-06') }, { from: '2026-09-30', to: '2026-10-06' }, 'the daylight saving change (4 Oct) does not shift a day');
  assert.equal(T.pyQuickOf({ from: '2026-12-13', to: D }, D), 'week'); assert.equal(T.pyQuickOf({ to: '2026-11-18' }, D), 'old');
  assert.equal(T.pyQuickOf({ from: '2026-12-02' }, D), 'custom'); assert.equal(T.pyQuickOf({}, D), '');
  /* sydToday is the Sydney date, not the UTC one: at 15:30 UTC on 19 Dec it is already 20 Dec in Sydney */
  assert.equal(R(`(() => { const RD = Date; Date = class extends RD { constructor(...a) { if (!a.length) return new RD('2026-12-19T15:30:00Z'); super(...a); } };
    try { return sydToday(); } finally { Date = RD; } })()`), '2026-12-20');
  setF('all', T.pyQuick('today', D)); assert.equal(T.pyFilterQ('all', false), '&paid_on=gte.2026-12-19&paid_on=lte.2026-12-19', 'Today is one whole day');
});
await t('the chips: what is on, removable, with a quick pick as one chip', () => {
  const D = T.sydToday();
  setF('drafts', Object.assign({ method: 'Cash', qs: '__none', by: 'import', below: '1', plc: 'plc_nyc' }, T.pyQuick('week', D)));
  const c = JSON.parse(JSON.stringify(T.pyChips('drafts').map(([k, w]) => [[...k].join(','), w])));
  assert.deepEqual(c, [['from,to', 'Last 7 days'], ['method', 'Method: Cash'], ['qs', 'Queue status: Not set'], ['plc', 'Placement: Not decided'], ['by', 'Recorded by: Sheet import'], ['below', 'Paid below $500']]);
  const html = T.pyFilterHtml('drafts');
  assert.match(html, /id="pyChips"/); assert.match(html, /id="pyClr">Clear filters</); assert.match(html, /data-clr="from,to" aria-label="Remove the filter Last 7 days"/);
  assert.match(html, /<option value="week" selected>Last 7 days/); assert.match(html, /data-pf="below" checked/);
  setF('all', { from: '2026-12-02' }); assert.equal(T.pyChips('all')[0][1].indexOf('Paid from '), 0);
  setF('drafts', {}); assert.ok(!/Clear filters/.test(T.pyFilterHtml('drafts')), 'no chips and no Clear when nothing is on');
  assert.ok(!/data-pf="step"/.test((setF('processed', {}), T.pyFilterHtml('processed'))), 'no step list on Processed');
  assert.ok(!/data-pf="agent"|<span>Agent<\/span>/.test(T.pyFilterHtml('all')), 'no Agent filter (Agent stays as a payment method)');
  assert.equal(T.pyFilterHtml('transfers'), '');
  setF('all', { by: '<img src=x>' }); assert.ok(!/<img/.test(T.pyChips('all').map(x => x[1]).join('') && T.pyFilterHtml('all')), 'escaped');
});
await t('inline edit: who and which rows', () => {
  asRole({ admin: true }); T.PAYT.ok = true; Object.keys(T.PMT.byPay).forEach(k => delete T.PMT.byPay[k]);
  const p = { id: 'p1' }, q = { id: 'q1', queue_status: null, processing_step: 'draft_made' };
  assert.equal(T.pyInlineState(p, []), 'none'); assert.equal(T.pyInlineState(p, undefined), 'none');
  assert.equal(T.pyInlineState(p, [q]), 'edit');
  assert.equal(T.pyInlineState(p, [q, { id: 'q2' }]), 'many');
  assert.equal(T.pyInlineState({ id: 'p1', voided_at: '2026-12-01T00:00:00Z' }, [q]), 'ro', 'voided');
  T.PMT.byPay.p1 = { id: 'r1', payment_id: 'p1' }; assert.equal(T.pyInlineState(p, [q]), 'ro', 'waiting for a transfer check'); delete T.PMT.byPay.p1;
  asRole({ team: 'Placement', teams: ['Placement'] }); assert.equal(T.pyInlineState(p, [q]), 'locked', 'canPay false');
  asRole({ admin: true, viewOnly: true }); assert.equal(T.pyInlineState(p, [q]), 'locked', 'view-only');
  asRole({ admin: true });
  let h = T.pyQSel(q, 'queue_status', 'edit', 'Test Student');
  assert.match(h, /^<select class="nx-sel sm nx-pyqe" data-qe="q1" data-qf="queue_status" data-old="" aria-label="Queue status for Test Student">/); assert.match(h, /<option value="">Not set<\/option>/);
  assert.ok(!/Old one/.test(h), 'a retired status is not offered'); assert.match(T.pyQSel({ id: 'q1', queue_status: 'old_one' }, 'queue_status', 'edit'), /value="old_one" selected>Old one/, 'but stays readable when set');
  h = T.pyQSel(q, 'processing_step', 'locked'); assert.match(h, / is-locked"/); assert.match(h, / disabled title="Processing and Accounts teams only"/);
  assert.match(T.pyQSel(q, 'processing_step', 'ro'), /^<span class="nx-pill[^>]*>Draft made<\/span>$/);
  assert.match(T.pyQSel(q, 'queue_status', 'ro'), /Not set/);
  assert.match(T.pyQueueCells({ id: 'p1', nex_payment_queue: [] }), /Not in queue/);
  assert.match(T.pyQueueCells({ id: 'p1', nex_payment_queue: [q, { id: 'q2' }] }), /2 rows/);
  assert.equal((T.pyQueueCells({ id: 'p1', nex_payment_queue: [q] }).match(/<select /g) || []).length, 2);
  assert.ok(!/<select/.test(T.pyQueueCells({ id: 'p1', voided_at: 'x', nex_payment_queue: [q] })), 'no list on a voided payment');
  assert.match(T.pyQueueCells({ id: 'p1' }), /–/, 'the queue was not read');
});
await t('Drafts and Processed rows: tick box only on a row that can be edited', () => {
  asRole({ admin: true }); T.PY.sel = null;
  const r = { id: 'q1', enrolment_id: 'e1', payment_id: 'p1', queue_status: 'instalment', processing_step: 'draft_made', updated_at: '2026-12-18T01:00:00Z', updated_by: 'Test Staff One', instalment_no: 2,
    nex_payments: { id: 'p1', amount: 250, paid_on: '2026-12-10', method: 'Card' }, nex_enrolments: { nex_students: { id: 's1', first_name: 'Test', last_name: 'Student', email: 'ts@example.test' } } };
  let h = T.pyQueueRow(r, [r], {}, true);
  assert.match(h, /data-pysel="q1"/); assert.match(h, /nx-pymail">ts@example.test</); assert.match(h, /nx-pymeth">Card</); assert.match(h, /2nd instalment/); assert.match(h, /nx-pymail">Test Staff One</);
  assert.ok(!/nx-avatar|nx-steps|to go/.test(h), 'no avatar, step dots or fee line');
  T.PAYT.ok = true; T.PMT.byPay.p1 = { id: 'r1' }; h = T.pyQueueRow(r, [r], {}, true); assert.ok(!/data-pysel/.test(h) && !/<select/.test(h), 'frozen while a transfer waits'); delete T.PMT.byPay.p1;
  assert.ok(!/nx-chk/.test(T.pyQueueRow(r, [r], {}, false)), 'no tick column for someone who cannot edit');
});
await t('bulk: the patch, the Processed question, one save for the ticked rows', async () => {
  assert.equal(T.pyBulkPatch('__keep', '__keep'), null);
  assert.deepEqual({ ...T.pyBulkPatch('__none', '__keep') }, { queue_status: null });
  assert.deepEqual({ ...T.pyBulkPatch('not_found', 'processed') }, { queue_status: 'not_found', processing_step: 'processed' });
  assert.equal(T.pyBulkAsk(3), 'This marks 3 rows as Processed. Any other drafts of the same enrolments become Processed too, because an application is processed as a whole.');
  asRole({ admin: true, name: 'Test Staff One' }); R('LOG = { upd: [], toast: [], confirm: [] }; CONFIRM_ANSWER = true');
  assert.equal(await T.pyBulkApply(['q1', 'q2'], { processing_step: 'processed' }), true);
  let L = R('LOG'); assert.equal(L.confirm.length, 1); assert.equal(L.confirm[0][0], 'Mark 2 rows as Processed?'); assert.equal(L.confirm[0][1], T.pyBulkAsk(2));
  assert.deepEqual(JSON.parse(JSON.stringify(L.upd)), [['nex_payment_queue', 'id=in.("q1","q2")', { processing_step: 'processed', updated_by: 'Test Staff One' }]]);
  R('LOG = { upd: [], toast: [], confirm: [] }; CONFIRM_ANSWER = false');
  assert.equal(await T.pyBulkApply(['q1', 'q2'], { processing_step: 'processed' }), false); assert.equal(R('LOG').upd.length, 0, 'Cancel saves nothing');
  R('LOG = { upd: [], toast: [], confirm: [] }; CONFIRM_ANSWER = false');
  assert.equal(await T.pyBulkApply(['q1'], { processing_step: 'processed' }), true, 'one row: no question'); assert.equal(R('LOG').confirm.length, 0);
  R('LOG = { upd: [], toast: [], confirm: [] }');
  await T.pyBulkApply(['q1', 'q2', 'q3'], { queue_status: 'instalment' }); L = R('LOG'); assert.equal(L.confirm.length, 0, 'only Processed asks'); assert.equal(L.upd.length, 1);
  R('LOG = { upd: [], toast: [], confirm: [] }'); asRole({ team: 'Placement', teams: ['Placement'] });
  assert.equal(await T.pyBulkApply(['q1'], { queue_status: 'instalment' }), false); assert.equal(R('LOG').upd.length, 0); assert.equal(R('LOG').toast[0][1], true);
  asRole({ admin: true });
  assert.equal(await T.pyBulkApply([], { queue_status: 'instalment' }), false); assert.equal(await T.pyBulkApply(['q1'], null), false);
});
await t('fuPayDue: a payment follow-up only while the student has paid under the minimum', () => {
  const C = o => Object.assign({ enr: [{ stage: 'docs_completed' }], paidNet: 0, minPaid: 500 }, o);
  assert.equal(T.fuPayDue(C({ paidNet: 499.99 })), true, 'below');
  assert.equal(T.fuPayDue(C({ paidNet: 500 })), false, 'at the minimum');
  assert.equal(T.fuPayDue(C({ paidNet: 900 })), false, 'above');
  assert.equal(T.fuPayDue(C({ paidNet: 100, enr: [{ stage: 'enrolled' }] })), false, 'documents not done: a documents follow-up');
  assert.equal(T.fuPayDue(C({ paidNet: 650, minPaid: 700 })), true, 'the minimum from the database');
  assert.equal(T.fuPayDue(C({ paidNet: 499, minPaid: null })), true); assert.equal(T.fuPayDue(C({ paidNet: 500, minPaid: undefined })), false, 'falls back to $500');
  assert.equal(T.fuMin({ minPaid: 'x' }), 500); assert.equal(T.fuMin({ minPaid: -1 }), 500); assert.equal(T.fuMin({ minPaid: 0 }), 0);
  const st = read('pipeline/pl-students.js');
  assert.match(st, /\(fuPayDue\(c\) \? 'Add payment follow-up' : 'Add follow-up'\)/); assert.match(st, /pay = fuPayDue\(c\)/);
  assert.match(st, /paidNet: totalPaid, minPaid \}/, 'the Paid figure on the page (confirmed less refunds)');
  assert.match(st, /typeof btMin === 'function' \? btMin\(\) : Promise\.resolve\(500\)\)\.catch\(\(\) => 500\)/);
  assert.match(st, /data-a="emailFu"/, 'Send email is still there');
});
await t('the page source: plan rules that live in the route and the bind', () => {
  const js = read('pipeline/pl-payments.js'), html = read('index.html'), css = read('nex.html');
  assert.ok(!/#pyPlc|data-pc=|PY_PLC\.forEach/.test(js), 'the Placement button row and its five counts are gone');
  assert.match(js, /ME\.admin && \(cCash \|\| PY\.view === 'cash'\) \? \[\['cash', 'Cash receipts', cCash\]\]/, 'Cash receipts hidden while empty');
  assert.match(js, /history\.replaceState\(history\.state, '', h\)/); assert.match(js, /if \(raw !== PY\.hq\) pyHashRead\(raw\)/);
  assert.match(js, /order=nex_payments\(paid_on\)\.desc\.nullslast/, 'Processed: newest paid first'); assert.match(js, /order=nex_payments\(paid_on\)\.asc\.nullslast/, 'Drafts: as before');
  assert.match(js, /e\.target\.closest\('select,input,label,a,button'\)\) return; openQueueDrawer/, 'a list or tick box in a row does not open the drawer');
  assert.ok(!/Agreed fee/.test(js)); assert.match(js, /id="pdNote"/); assert.match(js, /Link to student/);
  assert.match(html, /nex\.html\?v=276/);
  ['.nx-pyfilt{', '.nx-pyfbtn{display:none}', '.nx-pyfbox:not(.is-open) .nx-pyfilt{display:none}', '.nx-pybulk{', '.nx-pymail{', '.nx-pymeth{', '.nx-table.nx-pytable td[data-l]::before'].forEach(k => assert.ok(css.includes(k), k));
  assert.equal(NET.length, 0, 'no network call was made');
});
console.log('\n' + n + ' tests passed');
