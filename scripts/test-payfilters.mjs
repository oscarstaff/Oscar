// Tests for the Payments tab filters, inline and bulk queue edits (pipeline/pl-payments.js: pyKeys, pyFilterQ, pyTableSelect, pyQueueSelect, pyHashRead, pyHashOf, pyClean,
// pyQuick, pyQuickOf, pyRange, pyDateSet, pyChips, pyInlineState, pyQSel, pyStepCell, pyAmtCell, pySelBox, pySelAllHtml, pyBulkHtml, pyBulkBind, pyBulkPatch, pyBulkAsk, pyBulkApply, pyBulkSaid),
// lvBusy (pipeline/pl-live.js) and the payment follow-up rule (pipeline/pl-students.js: fuPayDue).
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
  PS.plc = true; PST.ok = true;   /* the shared status is in the database; scripts/test-sharedstatus.mjs covers both */
  this.T = { ME, PY, PS, PAYT, PMT, REF, LOCK, PY_SEL, VIEW_ONLY_MSG, pyKeys, pyFilterQ, pyTableSelect, pyQueueSelect, pyHashRead, pyHashOf, pyClean, pyQuick, pyQuickOf, pyRange, pyDateSet, pyChips, pyFilterHtml,
    pyInlineState, pyQSel, pyStepCell, pyAmtCell, pyQueueRow, pySelBox, pySelAllHtml, pySelPrune, pyBulkHtml, pyBulkBind, pyBulkPatch, pyBulkAsk, pyBulkApply, pyBulkSaid, pyMinPaid, fuPayDue, fuMin, sydToday };
  this.SET = { upd: null, confirm: null };
`, ctx);
/* the saves and the confirm box, recorded and never sent */
vm.runInContext(`
  var LOG = { upd: [], toast: [], confirm: [] }, CONFIRM_ANSWER = true, RLS_DROP = [];
  upd = async (t, m, p) => { LOG.upd.push([t, m, JSON.parse(JSON.stringify(p))]); return { id: 'x' }; };
  /* the bulk save: answers the rows it changed. RLS_DROP = ids the database would not let through. */
  updAll = async (t, m, p) => { LOG.upd.push([t, m, JSON.parse(JSON.stringify(p))]); const ids = (m.match(/"([^"]+)"/g) || []).map(x => x.slice(1, -1)).filter(i => RLS_DROP.indexOf(i) < 0); if (!ids.length) throw new Error('Yatra did not change anything. You may not have permission.'); return ids.map(id => ({ id })); };
  confirmBox = async (title, msg, ok) => { LOG.confirm.push([title, msg, ok]); return CONFIRM_ANSWER; };
  toast = (m, bad) => { LOG.toast.push([m, !!bad]); };
  showError = e => { LOG.toast.push([e.message || e, true]); };
  openModal = o => { LOG.toast.push([o.body, true]); return { el: null }; };
`, ctx);
const T = ctx.T, R = s => vm.runInContext(s, ctx);
let n = 0; const t = async (name, fn) => { await fn(); n++; console.log('ok  ' + name); };
const asRole = o => Object.assign(T.ME, { admin: false, hub: false, team: '', teams: [], viewOnly: false, name: 'Test Person' }, o);
const setF = (view, f, sub) => { T.PY.f = {}; T.PY.f[view] = Object.assign({}, f); T.PY.sub = sub || 'new'; T.PY.min = 500; T.PY.noQ = false; };
const parts = q => q ? q.slice(1).split('&') : [];

await t('pyKeys: each tab shows only the filters that make sense there', () => {
  T.PY.sub = 'new';
  assert.deepEqual([...T.pyKeys('all')], ['d', 'from', 'to', 'method', 'st', 'tag', 'step', 'by', 'below']);
  assert.deepEqual([...T.pyKeys('drafts')], ['d', 'from', 'to', 'method', 'st', 'tag', 'step', 'plc', 'by', 'below']);
  T.PY.sub = 'ready'; assert.ok(!T.pyKeys('drafts').includes('step'), 'Ready to Process has one step, so no step filter'); T.PY.sub = 'new';
  assert.ok(!T.pyKeys('processed').includes('step'), 'Processed is all one step');
  assert.deepEqual([...T.pyKeys('cash')], ['d', 'from', 'to', 'by']); assert.deepEqual([...T.pyKeys('transfers')], []);
  ['verify', 'unmatched', 'autoreview', 'cash'].forEach(v => assert.ok(!T.pyKeys(v).some(k => ['st', 'tag', 'step', 'plc', 'below'].includes(k)), v));
  T.PS.plc = false; assert.ok(!T.pyKeys('drafts').includes('plc'), 'no Placement filter before the column exists'); T.PS.plc = true;
  assert.ok(!Object.values(R('PY_FKEYS')).some(l => l.includes('agent')), 'no Agent filter');
});
await t('pyFilterQ on a payment list: each filter, as PostgREST text', () => {
  const one = (f, view) => { setF(view || 'all', f); return T.pyFilterQ(view || 'all', false); };
  assert.equal(one({}), '');
  assert.equal(one({ from: '2026-12-01' }), '&paid_on=gte.2026-12-01');
  assert.equal(one({ to: '2026-12-19' }), '&paid_on=lte.2026-12-19', 'paid_on is a date: lte takes the whole day');
  assert.equal(one({ method: 'Bank transfer' }), '&method=ilike.Bank%20transfer');
  assert.equal(one({ tag: 'not_found' }), '&qf.queue_status=eq.not_found', 'on the filter copy of the queue (qf), not the shown one');
  assert.equal(one({ tag: '__none' }), '&qf.queue_status=is.null');
  assert.equal(one({ step: 'draft_made' }), '&qf.processing_step=eq.draft_made');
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
  assert.equal(one({ tag: 'instalment' }), '&queue_status=eq.instalment'); assert.equal(one({ tag: '__none' }), '&queue_status=is.null');
  assert.equal(one({ step: 'draft_made' }), '&processing_step=eq.draft_made');
  assert.equal(one({ step: 'draft_made' }, 'drafts', 'ready'), '', 'a step filter left over from New is not used on Ready to Process');
  assert.equal(one({ plc: 'plc_done' }), '&nex_enrolments.placement_status=eq.plc_done');
  assert.equal(one({ plc: 'plc_nyc' }, 'processed'), '&nex_enrolments.or=(placement_status.is.null,placement_status.eq.plc_nyc)');
  assert.equal(one({ by: 'import' }), '&nex_payments.created_by=like.Import*');
  assert.equal(one({ by: 'yatra' }), '&nex_payments.or=(created_by.is.null,created_by.not.like.Import*)');
  assert.equal(one({ below: '1' }), '&nex_enrolments.nex_students.nex_student_paid.paid_total=lt.500');
  assert.equal(one({ tag: 'instalment', step: 'draft_made' }, 'processed'), '&queue_status=eq.instalment', 'Processed has no step filter');
  setF('verify', { tag: 'instalment', below: '1', from: '2026-12-01' }); assert.equal(T.pyFilterQ('verify', false), '&paid_on=gte.2026-12-01', 'To verify ignores the filters it does not show');
  setF('transfers', { from: '2026-12-01' }); assert.equal(T.pyFilterQ('transfers', false), '');
});
await t('the select: an embed is !inner only when a filter needs it', () => {
  setF('all', {});
  assert.equal(T.pyTableSelect(''), 'select=*,nex_students(first_name,last_name,email),nex_enrolments(id,stage,placement_status),nex_payment_queue(id,queue_status,processing_step,updated_at,updated_by)');
  assert.equal(T.pyTableSelect('&qf.queue_status=is.null'), 'select=*,nex_students(first_name,last_name,email),nex_enrolments(id,stage,placement_status),nex_payment_queue(id,queue_status,processing_step,updated_at,updated_by),qf:nex_payment_queue!inner(id)',
    'the filter goes on an aliased copy: the shown queue rows stay whole');
  assert.equal(T.pyTableSelect('&nex_students.nex_student_paid.paid_total=lt.500'), 'select=*,nex_students!inner(first_name,last_name,email,nex_student_paid!inner(paid_total)),nex_enrolments(id,stage,placement_status),nex_payment_queue(id,queue_status,processing_step,updated_at,updated_by)');
  T.PY.noQ = T.PY.noE = true; assert.equal(T.pyTableSelect(''), 'select=*,nex_students(first_name,last_name,email)', 'without the queue join the list still loads'); T.PY.noQ = T.PY.noE = false;
  const base = T.pyQueueSelect('', false, false, '');
  assert.ok(base.startsWith('select=*,nex_payments(id,amount,') && /nex_enrolments\(id,student_id,qualification_id,stage,fee,nex_students\(id,first_name,last_name,email\)\)$/.test(base), base);
  assert.ok(!/pays:nex_payments/.test(base), 'the fee figures are no longer read');
  assert.match(T.pyQueueSelect('', true, false, ''), /^select=\*,nex_payments!inner\(/, 'Drafts always need a confirmed payment');
  assert.match(T.pyQueueSelect('&nex_payments.paid_on=gte.2026-12-01', false, false, ''), /nex_payments!inner\(/);
  assert.match(T.pyQueueSelect('&nex_enrolments.placement_status=eq.plc_done', false, false, ',placement_status'), /nex_enrolments!inner\(id,student_id,qualification_id,stage,fee,placement_status,nex_students\(/);
  assert.match(T.pyQueueSelect('&nex_enrolments.nex_students.nex_student_paid.paid_total=lt.500', false, false, ''), /nex_enrolments!inner\(.*nex_students!inner\(id,first_name,last_name,email,nex_student_paid!inner\(paid_total\)\)\)$/);
});
await t('the address: filters go in and come back out the same', () => {
  T.PY.f = {}; T.PY.page = 3; T.PY.sel = 'row1';
  assert.equal(T.pyHashRead('view=drafts&from=2026-12-01&to=2026-12-19&tag=not_found&step=draft_made&plc=plc_done&method=Cash&by=Test+Staff+One&below=1'), true);
  assert.equal(T.PY.view, 'drafts'); assert.equal(T.PY.sub, 'new'); assert.equal(T.PY.page, 0); assert.equal(T.PY.sel, null);
  assert.deepEqual({ ...T.PY.f.drafts }, { from: '2026-12-01', to: '2026-12-19', method: 'Cash', tag: 'not_found', step: 'draft_made', plc: 'plc_done', by: 'Test Staff One', below: '1' });
  const h = T.pyHashOf(); assert.equal(h, 'view=drafts&from=2026-12-01&to=2026-12-19&method=Cash&tag=not_found&step=draft_made&plc=plc_done&by=Test+Staff+One&below=1');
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
  T.pyHashRead('view=all&from=19-12-2026&to=2026-12-19);drop&method=Cheque&st=drop_table&tag=drop_table&step=x&by=Somebody+Else&below=yes&plc=zz');
  assert.deepEqual({ ...T.PY.f.all }, {}, 'nothing the list does not offer is kept');
  ['from', 'to'].forEach(k => assert.equal(T.pyClean(k, '2026-02-30'), '2026-02-30', 'shape only: the database answers an impossible day'));
  assert.equal(T.pyClean('by', 'import'), 'import'); assert.equal(T.pyClean('by', 'yatra'), 'yatra'); assert.equal(T.pyClean('tag', '__none'), '__none');
  assert.equal(T.pyClean('tag', 'old_one'), 'old_one', 'a retired queue status can still be looked for');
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
  assert.equal(T.pyQuickOf({ d: 'week' }), 'week'); assert.equal(T.pyQuickOf({ d: 'old' }), 'old');
  assert.equal(T.pyQuickOf({ from: '2026-12-13', to: D }), 'custom', 'dates chosen stay dates, even when they match a pick today');
  assert.equal(T.pyQuickOf({ from: '2026-12-02' }), 'custom'); assert.equal(T.pyQuickOf({}), ''); assert.equal(T.pyQuickOf({ d: 'nonsense' }), '');
  /* sydToday is the Sydney date, not the UTC one: at 15:30 UTC on 19 Dec it is already 20 Dec in Sydney */
  assert.equal(R(`(() => { const RD = Date; Date = class extends RD { constructor(...a) { if (!a.length) return new RD('2026-12-19T15:30:00Z'); super(...a); } };
    try { return sydToday(); } finally { Date = RD; } })()`), '2026-12-20');
  setF('all', T.pyQuick('today', D)); assert.equal(T.pyFilterQ('all', false), '&paid_on=gte.2026-12-19&paid_on=lte.2026-12-19', 'Today is one whole day');
});
await t('the chips: what is on, removable, with a quick pick as one chip', () => {
  const D = T.sydToday();
  setF('drafts', { d: 'week', method: 'Cash', tag: '__none', by: 'import', below: '1', plc: 'plc_nyc' });
  const c = JSON.parse(JSON.stringify(T.pyChips('drafts').map(([k, w]) => [[...k].join(','), w])));
  assert.deepEqual(c, [['d', 'Paid: Last 7 days'], ['method', 'Method: Cash'], ['tag', 'Payment tag: Not set'], ['plc', 'Placement: Not decided'], ['by', 'Recorded by: Sheet import'], ['below', 'Paid below $500']]);
  const html = T.pyFilterHtml('drafts');
  assert.match(html, /id="pyChips"/); assert.match(html, /id="pyClr">Clear filters</); assert.match(html, /data-clr="d" aria-label="Remove the filter Paid: Last 7 days"/);
  assert.match(html, /<option value="week" selected>Last 7 days/); assert.match(html, /data-pf="below" checked/);
  const wk = T.pyQuick('week', D); assert.match(html, new RegExp('id="pyFrom" value="' + wk.from + '"')); assert.match(html, new RegExp('id="pyTo" value="' + wk.to + '"'), 'the pick shows its days');
  setF('all', T.pyQuick('week', D)); assert.deepEqual([...T.pyChips('all').map(x => x[1])], ['Paid from ' + R('fmtDate')(wk.from), 'Paid up to ' + R('fmtDate')(wk.to)], 'dates chosen show as dates');
  setF('all', { from: '2026-12-02' }); assert.equal(T.pyChips('all')[0][1].indexOf('Paid from '), 0);
  setF('drafts', {}); assert.match(T.pyFilterHtml('drafts'), /id="pyChips"[^>]*><\/div>$/, 'no chips and no Clear beside the list when nothing is on');
  assert.ok(!/data-pf="step"/.test((setF('processed', {}), T.pyFilterHtml('processed'))), 'no step list on Processed');
  assert.ok(!/data-pf="agent"|<span>Agent<\/span>/.test(T.pyFilterHtml('all')), 'no Agent filter (Agent stays as a payment method)');
  assert.equal(T.pyFilterHtml('transfers'), '');
  setF('all', { by: '<img src=x>' }); assert.ok(!/<img/.test(T.pyChips('all').map(x => x[1]).join('') && T.pyFilterHtml('all')), 'escaped');
});
await t('student page: the Application and tag lists, for the same people as on Payments', async () => {
  asRole({ admin: true }); T.PAYT.ok = true; Object.keys(T.PMT.byPay).forEach(k => delete T.PMT.byPay[k]);
  const cell = R('srAppCell'), save = R('srQueueSave'), L = R('LOG'), p = { id: 'p1', amount: 500, paid_on: '2026-12-01' }, q = { id: 'q1', payment_id: 'p1', enrolment_id: 'e1', processing_step: 'draft_made', queue_status: null }, c = { queue: [q], enr: [{ id: 'e1', stage: 'incomplete_docs' }] };
  const n = h => (h.match(/<select /g) || []).length;
  assert.equal(n(cell(c, p)), 2); assert.ok(!/ disabled/.test(cell(c, p))); assert.equal(n(cell(c, Object.assign({ voided_at: 'x' }, p))), 0); assert.match(cell({ queue: [] }, p), /–/); assert.match(cell({ queue: [q, Object.assign({}, q, { id: 'q2' })] }, p), /In the queue 2 times/);
  asRole({ team: 'Placement', teams: ['Placement'] }); assert.equal((cell(c, p).match(/ disabled title="Processing and Accounts teams only"/g) || []).length, 2);
  R('var DREW = 0; var render = () => { DREW++; }'); const S = (qf, v, old) => ({ value: v, dataset: { qe: 'q1', qf, old: old || '' }, setAttribute() {}, removeAttribute() {} });
  L.upd = []; let s = S('processing_step', 'ready_to_process', 'draft_made'); await save(s, c); assert.equal(L.upd.length, 0, 'another team cannot save'); assert.equal(s.value, 'draft_made');
  asRole({ admin: true }); await save(S('processing_step', 'ready_to_process', 'draft_made'), c); await save(S('queue_status', 'instalment'), c); await save(S('queue_status', '', 'instalment'), c);
  assert.deepEqual(JSON.parse(JSON.stringify(L.upd)), [['nex_payment_queue', 'id=eq.q1', { processing_step: 'ready_to_process', updated_by: 'Test Person' }], ['nex_payment_queue', 'id=eq.q1', { queue_status: 'instalment', updated_by: 'Test Person' }], ['nex_payment_queue', 'id=eq.q1', { queue_status: null, updated_by: 'Test Person' }]]); assert.equal(R('DREW'), 3);
  L.upd = []; L.confirm = []; R('CONFIRM_ANSWER = false'); s = S('processing_step', 'processed', 'draft_made'); await save(s, c); assert.equal(L.confirm.length, 1, 'documents still missing: it asks'); assert.equal(L.upd.length, 0); assert.equal(s.value, 'draft_made'); R('CONFIRM_ANSWER = true');
  await save(S('processing_step', '', 'draft_made'), c); assert.equal(L.upd.length, 0, 'the Application cannot be emptied');
  R('var U0 = upd; upd = async () => { throw new Error("refused"); }'); s = S('processing_step', 'ready_to_process', 'draft_made'); await save(s, c); assert.equal(s.value, 'draft_made'); assert.equal(s.disabled, false); R('upd = U0; delete globalThis.render; LOG.upd = []; LOG.confirm = []; LOG.toast = [];');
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
  assert.match(h, /^<select class="nx-sel sm nx-pytag is-blank" data-qe="q1" data-qf="queue_status" data-old="" aria-label="Payment tag for Test Student">/); assert.match(h, /<option value="">Add tag<\/option>/);
  assert.ok(!/Old one/.test(h), 'a retired status is not offered'); assert.match(T.pyQSel({ id: 'q1', queue_status: 'old_one' }, 'queue_status', 'edit'), /value="old_one" selected>Old one/, 'but stays readable when set');
  h = T.pyQSel(q, 'processing_step', 'locked'); assert.match(h, / is-locked"/); assert.match(h, / disabled title="Processing and Accounts teams only"/);
  assert.match(T.pyQSel(q, 'processing_step', 'ro'), /^<span class="nx-pill[^>]*>Draft made<\/span>$/);
  assert.equal(T.pyQSel(q, 'queue_status', 'ro'), '', 'no tag, nothing to read');
  assert.match(T.pyStepCell({ id: 'p1', nex_payment_queue: [] }), /Not in queue/);
  assert.match(T.pyStepCell({ id: 'p1', nex_payment_queue: [q, { id: 'q2' }] }), /2 rows/);
  assert.equal(((T.pyAmtCell({ id: 'p1' }, [q]) + T.pyStepCell({ id: 'p1', nex_payment_queue: [q] })).match(/<select /g) || []).length, 2);
  assert.ok(!/<select/.test(T.pyStepCell({ id: 'p1', voided_at: 'x', nex_payment_queue: [q] })), 'no list on a voided payment');
  assert.match(T.pyStepCell({ id: 'p1' }), /–/, 'the queue was not read');
});
await t('Drafts and Processed rows: tick box only on a row that can be edited', () => {
  asRole({ admin: true }); T.PY.sel = null;
  const r = { id: 'q1', enrolment_id: 'e1', payment_id: 'p1', queue_status: 'instalment', processing_step: 'draft_made', updated_at: '2026-12-18T01:00:00Z', updated_by: 'Test Staff One', instalment_no: 2,
    nex_payments: { id: 'p1', amount: 250, paid_on: '2026-12-10', method: 'Card' }, nex_enrolments: { nex_students: { id: 's1', first_name: 'Test', last_name: 'Student', email: 'ts@example.test' } } };
  let h = T.pyQueueRow(r, [r], {}, true);
  assert.match(h, /data-pysel="q1"/); assert.match(h, /nx-pymail has-cp"[^>]*><span>ts@example.test<\/span><button[^>]*data-cm="ts@example.test"/); assert.match(h, /nx-pymeth">Card</); assert.match(h, /2nd instalment/); assert.match(h, /nx-pymail">Test Staff One</);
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
  assert.deepEqual(JSON.parse(JSON.stringify(L.toast)), [['2 rows changed', false]]);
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
  assert.match(st, /\(fuPayDue\(c\) \|\| \(fuOpenEnr.*? \? 'Add payment follow-up' : c\.isStudent && c\.enr\.some\(fuDocsDue\) \? 'Add document follow-up' : 'Add follow-up'\)/); assert.match(st, /pay = fuPayDue\(c\) \|\| fuOwes\(c, def\)/);
  assert.match(st, /paidNet: totalPaid, minPaid \}/, 'the Paid figure on the page (confirmed less refunds)');
  assert.match(st, /typeof btMin === 'function' \? btMin\(\) : Promise\.resolve\(500\)\)\.catch\(\(\) => 500\)/);
  assert.match(st, /data-a="emailFu"/, 'Send email is still there');
});
await t('fix: a quick pick is kept as its name and worked out from today when the list loads', () => {
  const at = (iso, fn) => R(`(() => { const RD = Date; Date = class extends RD { constructor(...a) { if (!a.length) return new RD('${iso}'); super(...a); } static now() { return new RD('${iso}').getTime(); } };
    try { return (${fn})(); } finally { Date = RD; } })()`);
  setF('all', { d: 'today' });
  assert.equal(at('2026-12-19T02:00:00Z', '() => pyFilterQ("all", false)'), '&paid_on=gte.2026-12-19&paid_on=lte.2026-12-19');
  assert.equal(at('2026-12-21T02:00:00Z', '() => pyFilterQ("all", false)'), '&paid_on=gte.2026-12-21&paid_on=lte.2026-12-21', 'two days later "Today" is that day');
  setF('drafts', { d: 'old' });
  assert.equal(at('2026-12-19T02:00:00Z', '() => pyFilterQ("drafts", true)'), '&nex_payments.paid_on=lte.2026-11-18');
  setF('all', { from: '2026-12-02', to: '2026-12-05' }); assert.equal(T.pyFilterQ('all', false), '&paid_on=gte.2026-12-02&paid_on=lte.2026-12-05', 'dates chosen stay fixed');
  T.pyHashRead('view=all&d=week'); assert.deepEqual({ ...T.PY.f.all }, { d: 'week' }); assert.equal(T.pyHashOf(), 'view=all&d=week', 'the address carries the pick, not its dates');
  T.pyHashRead('view=processed&d=month&from=2026-01-01&to=2026-01-31'); assert.deepEqual({ ...T.PY.f.processed }, { d: 'month' }, 'a pick wins over dates');
  T.pyHashRead('view=all&d=yesterday&from=2026-12-01'); assert.deepEqual({ ...T.PY.f.all }, { from: '2026-12-01' }, 'an unknown pick is dropped');
  setF('verify', { d: 'month' }); assert.deepEqual([...T.pyChips('verify').map(x => x[1])], ['Paid: This month']);
  assert.ok(T.pyFilterQ('transfers', false) === '');
});
await t('fix: pyDateSet: a pick clears the dates, a typed date turns a pick into dates chosen', () => {
  const D = T.sydToday(), wk = T.pyQuick('week', D);
  let f = { from: '2026-12-01', to: '2026-12-02' };
  assert.equal(T.pyDateSet(f, 'd', 'week'), true); assert.deepEqual({ ...f }, { d: 'week' });
  assert.equal(T.pyDateSet(f, 'd', 'week'), false, 'the same pick again: nothing changed');
  assert.equal(T.pyDateSet(f, 'from', wk.from), false, 'the day the pick already shows: nothing changed'); assert.deepEqual({ ...f }, { d: 'week' });
  assert.equal(T.pyDateSet(f, 'from', '2026-11-01'), true); assert.deepEqual({ ...f }, { from: '2026-11-01', to: wk.to }, 'keeps the pick\'s other day');
  f = { d: 'old' }; assert.equal(T.pyDateSet(f, 'to', '2026-10-01'), true); assert.deepEqual({ ...f }, { to: '2026-10-01' });
  assert.equal(T.pyDateSet(f, 'd', ''), true); assert.deepEqual({ ...f }, {}, 'Any date clears everything');
  assert.equal(T.pyDateSet(f, 'd', ''), false);
  f = { from: '2026-12-01' }; assert.equal(T.pyDateSet(f, 'from', ''), true); assert.deepEqual({ ...f }, {});
  assert.equal(T.pyDateSet(f, 'd', 'bogus'), false, 'a pick the list does not offer');
  const js = read('pipeline/pl-payments.js');
  assert.match(js, /qk\.onchange = \(\) => \{ if \(qk\.value === 'custom'\) return; pyDateSet\(pyF\(PY\.view\), 'd', qk\.value\); fchanged\(\); \}/);
  assert.match(js, /if \(!pyDateSet\(pyF\(PY\.view\), k, v\)\) return; fchanged\(\);/);
});
await t('fix: All payments: a queue filter does not trim the shown queue rows (a payment with 2 rows stays "2 rows")', () => {
  setF('all', { tag: 'instalment', step: 'draft_made' });
  const fq = T.pyFilterQ('all', false), sl = T.pyTableSelect(fq);
  assert.equal(fq, '&qf.queue_status=eq.instalment&qf.processing_step=eq.draft_made');
  assert.ok(sl.includes(',nex_payment_queue(id,queue_status,processing_step,updated_at,updated_by)'), 'the shown embed is plain (all rows)');
  assert.ok(sl.endsWith(',qf:nex_payment_queue!inner(id)'), 'the filter embed is aliased and !inner');
  assert.ok(!/nex_payment_queue!inner\(id,queue_status/.test(sl));
  asRole({ admin: true }); const two = { id: 'p1', nex_payment_queue: [{ id: 'q1', queue_status: 'instalment' }, { id: 'q2', queue_status: null }], qf: [{ id: 'q1' }] };
  assert.match(T.pyStepCell(two), /2 rows/); assert.ok(!/<select/.test(T.pyStepCell(two)), 'not editable');
  T.PY.noQ = T.PY.noE = true; assert.equal(T.pyTableSelect(''), 'select=*,nex_students(first_name,last_name,email)'); T.PY.noQ = T.PY.noE = false;
  assert.match(read('pipeline/pl-payments.js'), /!PY\.noQ && !pyHas\(fq, 'qf\.'\) && \/relationship/);
  setF('drafts', { tag: 'instalment' }); assert.equal(T.pyFilterQ('drafts', true), '&queue_status=eq.instalment', 'the queue lists filter their own column');
});
/* a stand-in page for pyBulkBind: the tick boxes, the header box, the bar and its parts */
function fakePage(ids) {
  const el = o => Object.assign({ hidden: false, textContent: '', checked: false, indeterminate: false, value: '__keep', disabled: false, dataset: {} }, o);
  const boxes = ids.map(id => el({ dataset: { pysel: id } }));
  const m = { '#pyBulk': el({ hidden: true }), '#pySelAll': el({}), '#pyBkN': el({}), '#pyBkC': el({}), '#pyBkClr': el({}), '#pyBkGo': el({}), '#pyBkQs': el({}), '#pyBkSt': el({}) };
  const root = { querySelector: s => m[s] || null, querySelectorAll: s => s === '[data-pysel]' ? boxes : [] };
  Object.values(m).forEach(x => { x.querySelector = root.querySelector; x.querySelectorAll = root.querySelectorAll; });
  /* a click as the browser does it: the box flips, the dash goes, then onchange runs */
  const press = b => { b.checked = !b.checked; b.indeterminate = false; b.onchange(); };
  return { root, m, boxes, press };
}
const rowOf = id => ({ id, enrolment_id: 'e-' + id, nex_payments: { id: 'p-' + id } });
await t('fix: a redraw keeps the ticks (a live refresh), drops rows no longer on the page, and a filter, page or tab change clears them', () => {
  asRole({ admin: true }); T.PAYT.ok = false; T.PY_SEL.clear();
  ['q1', 'q3', 'gone'].forEach(i => T.PY_SEL.add(i));
  const P = fakePage(['q1', 'q2', 'q3']); T.pyBulkBind(P.root, ['q1', 'q2', 'q3'].map(rowOf));
  assert.deepEqual([...T.PY_SEL].sort(), ['q1', 'q3'], 'an id not on the page is dropped');
  assert.deepEqual(P.boxes.map(b => b.checked), [true, false, true], 'the boxes are ticked again');
  assert.equal(P.m['#pyBulk'].hidden, false); assert.equal(P.m['#pyBkC'].textContent, '2 selected'); assert.equal(P.m['#pyBkN'].textContent, '2 selected');
  assert.equal(P.m['#pySelAll'].indeterminate, true);
  T.PY_SEL.clear(); T.PY_SEL.add('q1'); T.PY_SEL.add('x9'); T.pySelPrune([rowOf('q1'), rowOf('q2')]); assert.deepEqual([...T.PY_SEL], ['q1'], 'pySelPrune keeps the editable rows on the page');
  T.pySelPrune([]); assert.equal(T.PY_SEL.size, 0);
  T.PY_SEL.add('q1'); T.pyHashRead('view=drafts&tag=instalment'); assert.equal(T.PY_SEL.size, 0, 'a new address clears them');
  const js = read('pipeline/pl-payments.js'), load = js.slice(js.indexOf('const load = async () => {'), js.indexOf('mine = ++seq'));
  assert.ok(!/^\s*PY_SEL\.clear\(\);/m.test(load), 'the load itself does not clear them');
  assert.match(load, /if \(!pyQueueView\(PY\.view\)\) PY_SEL\.clear\(\);/, 'only on a list with no tick boxes');
  assert.match(js, /const fchanged = \(\) => \{ PY\.page = 0; PY\.sel = null; PY_SEL\.clear\(\);/);
  assert.match(js, /\$\('#pyPrev'\)\.onclick = \(\) => \{ PY\.page--; PY_SEL\.clear\(\); load\(\); \}; \$\('#pyNext'\)\.onclick = \(\) => \{ PY\.page\+\+; PY_SEL\.clear\(\); load\(\); \};/);
  assert.match(js, /\$\$\('#pySeg button'\)\.forEach\(b => b\.onclick = \(\) => \{ PY\.view = b\.dataset\.v; PY\.page = 0; PY\.sel = null; PY_SEL\.clear\(\);/);
  assert.match(js, /\$\$\('#pySub button'\)\.forEach\(b => b\.onclick = \(\) => \{ PY\.sub = b\.dataset\.sub; PY\.page = 0; PY\.sel = null; PY_SEL\.clear\(\);/);
  assert.match(js, /if \(await pyBulkApply\(ids, patch, stage, [^\n]+\)\) \{ PY_SEL\.clear\(\); render\(\); \}/, 'after Apply');
  assert.equal((js.match(/data-clr[^\n]*PY_SEL\.clear\(\)/g) || []).length, 1, 'removing a chip'); assert.match(js, /PY\.f\[PY\.view\] = \{\}; PY\.page = 0; PY\.sel = null; PY_SEL\.clear\(\);/, 'Clear filters');
  T.PY_SEL.clear();
});
await t('fix: lvBusy waits while Payments rows are ticked', () => {
  const sel = new Set(), doc = { checked: false, body: { classList: { contains: () => false } }, activeElement: null, querySelector(s) { return s === '#pyBody input[data-pysel]:checked' && this.checked ? {} : null; } };
  const lc = vm.createContext({ console, document: doc, PY_SEL: sel, Date, setTimeout, clearTimeout });
  vm.runInContext('var PY_SEL = this.PY_SEL;' + read('pipeline/pl-live.js') + ';this.lvBusy = lvBusy; this.LV = LV;', lc);
  assert.equal(lc.lvBusy(), false);
  sel.add('q1'); doc.checked = true; assert.equal(lc.lvBusy(), true, 'a ticked row holds the refresh');
  doc.checked = false; assert.equal(lc.lvBusy(), false, 'an id with no ticked box on the page does not hold it forever');
  sel.clear(); doc.checked = true; assert.equal(lc.lvBusy(), false);
});
await t('fix: the select-all box: none ticks all; a dash (some) or all clears them', () => {
  asRole({ admin: true }); T.PY_SEL.clear();
  const P = fakePage(['q1', 'q2', 'q3']), all = P.m['#pySelAll']; T.pyBulkBind(P.root, ['q1', 'q2', 'q3'].map(rowOf));
  P.press(all); assert.equal(T.PY_SEL.size, 3, 'none: ticks all'); assert.equal(all.checked, true); assert.equal(all.indeterminate, false);
  P.press(all); assert.equal(T.PY_SEL.size, 0, 'all: clears'); assert.ok(P.boxes.every(b => !b.checked));
  P.press(P.boxes[1]); assert.equal(all.indeterminate, true); assert.equal(all.checked, false); assert.equal(P.m['#pyBkN'].textContent, '1 selected');
  P.press(all); assert.equal(T.PY_SEL.size, 0, 'a dash: the press clears them, as the comment says'); assert.ok(P.boxes.every(b => !b.checked)); assert.equal(all.indeterminate, false); assert.equal(all.checked, false);
  assert.equal(P.m['#pyBulk'].hidden, true); assert.equal(P.m['#pyBkN'].textContent, '');
  P.press(P.boxes[0]); P.press(P.boxes[1]); P.press(P.boxes[2]); assert.equal(all.checked, true, 'every box ticked by hand shows as all');
  P.m['#pyBkClr'].onclick(); assert.equal(T.PY_SEL.size, 0);
});
await t('fix: the bulk toast counts the rows the database changed', async () => {
  asRole({ admin: true, name: 'Test Staff One' });
  R('LOG = { upd: [], toast: [], confirm: [] }; CONFIRM_ANSWER = true; RLS_DROP = ["q2"]');
  assert.equal(await T.pyBulkApply(['q1', 'q2', 'q3'], { queue_status: 'instalment' }), true);
  assert.deepEqual(JSON.parse(JSON.stringify(R('LOG').toast)), [['<p role="alert" style="margin:0 0 10px">2 of 3 rows changed. 1 row was not changed: you may not have permission, or someone else changed it first. Check the list.</p>', true]]);
  R('LOG = { upd: [], toast: [], confirm: [] }; RLS_DROP = []');
  await T.pyBulkApply(['q1'], { queue_status: 'instalment' }); assert.deepEqual(JSON.parse(JSON.stringify(R('LOG').toast)), [['1 row changed', false]]);
  R('RLS_DROP = ["q1", "q2"]');
  await assert.rejects(T.pyBulkApply(['q1', 'q2'], { queue_status: 'instalment' }), /did not change anything/, 'none through: the Apply button says nothing was changed');
  R('RLS_DROP = []');
  assert.equal(T.pyBulkSaid(1, 4), '1 of 4 rows changed. 3 rows were not changed: you may not have permission, or someone else changed them first. Check the list.');
  assert.equal(T.pyBulkSaid(5, 5), '5 rows changed');
  const core = read('pipeline/pl-core.js');
  assert.match(core, /async function updAll\(table, match, patch\) \{[\s\S]*?Prefer: 'return=representation'[\s\S]*?return j;\n\}/, 'the PATCH answers the changed rows');
  assert.match(core, /async function upd\(table, match, patch\) \{ return \(await updAll\(table, match, patch\)\)\[0\]; \}/, 'upd is unchanged for everyone else');
  assert.match(read('pipeline/pl-payments.js'), /const done = await updAll\('nex_payment_queue', 'id=in\.' \+ inList\(ids\)/);
});
await t('fix: the page load reads the Placement column and the minimum with the counts, not one after the other', () => {
  const js = read('pipeline/pl-payments.js');
  assert.match(js, /const \[, min, cNew, cReady, cDone, cUnm, cVer, cCash, cAuto, cTr\] = await Promise\.all\(\[\n\s+Promise\.all\(\[psReady\(\)\.catch\(\(\) => false\), payStatusReady\(\)\.catch\(\(\) => false\)\]\),[^\n]*\n\s+pyMinLoad\(\),\n\s+payQueueCount\('new'\),/);
  assert.ok(!/await psReady\(\)\.catch\(\(\) => false\);\s+\/\* PS\.plc/.test(js) && !/PY\.min = await pyMinLoad\(\)/.test(js));
  assert.match(js, /PY\.min = min;\n\s+PY\.cn = /);
});
await t('fix: phone cards hide an empty labelled cell (no bare label)', () => {
  const css = read('nex.html'), m = css.indexOf('@media (max-width:760px){\n  .nx-pybk{flex'), r = css.indexOf('.nx-table.nx-pytable td[data-l]:empty{display:none}');
  assert.ok(m > 0 && r > m && r < css.indexOf('\n}', m), 'inside the phone block only: a desktop table keeps its columns');
});
await t('fix: the spoken count sits outside the hidden bar; a step from the address must be one the tab offers', () => {
  T.PY_SEL.clear(); let h = T.pyBulkHtml();
  assert.match(h, /^<span class="nx-sr" id="pyBkN" role="status" aria-live="polite"><\/span><div class="nx-pybulk" id="pyBulk" role="group" aria-label="Change the ticked rows" hidden><b id="pyBkC" aria-hidden="true"><\/b>/);
  assert.ok(!/<div class="nx-pybulk"[^]*aria-live/.test(h), 'no live region inside the bar');
  T.PY_SEL.add('q1'); T.PY_SEL.add('q2'); h = T.pyBulkHtml();
  assert.match(h, /id="pyBkN" role="status" aria-live="polite">2 selected<\/span><div class="nx-pybulk" id="pyBulk" role="group" aria-label="Change the ticked rows"><b id="pyBkC" aria-hidden="true">2 selected</, 'a redraw with ticks: the bar shows, and the count is already said'); T.PY_SEL.clear();
  assert.equal(T.pyClean('step', 'processed', 'drafts'), '', 'Drafts offers only Draft not made and Draft made');
  assert.equal(T.pyClean('step', 'draft_made', 'drafts'), 'draft_made'); assert.equal(T.pyClean('step', 'processed', 'all'), 'processed');
  T.pyHashRead('view=drafts&step=ready_to_process&method=Cash'); assert.deepEqual({ ...T.PY.f.drafts }, { method: 'Cash' });
  T.pyHashRead('view=all&step=ready_to_process'); assert.deepEqual({ ...T.PY.f.all }, { step: 'ready_to_process' });
});
await t('fix: the lock reason says view-only to a view-only account; people who cannot edit see the tick boxes greyed', () => {
  const q = { id: 'q1', queue_status: null, processing_step: 'draft_made' }, vo = T.VIEW_ONLY_MSG;
  asRole({ team: 'Accounts', teams: ['Accounts'], viewOnly: true });
  let h = T.pyQSel(q, 'queue_status', 'locked', 'Test Student');
  assert.ok(h.includes(' disabled title="' + vo + '"') && h.includes('(' + vo + ')'), 'view-only, not "Processing and Accounts teams only"'); assert.ok(!h.includes(T.LOCK.pay));
  asRole({ team: 'Placement', teams: ['Placement'] });
  h = T.pyQSel(q, 'queue_status', 'locked'); assert.ok(h.includes(' disabled title="' + T.LOCK.pay + '"'), 'another team: the team reason');
  const r = { id: 'q1', enrolment_id: 'e1', payment_id: 'p1', processing_step: 'draft_made', nex_payments: { id: 'p1', amount: 250, paid_on: '2026-12-10' }, nex_enrolments: { nex_students: { id: 's1', first_name: 'Test', last_name: 'Student' } } };
  h = T.pyQueueRow(r, [r], {}, true);
  assert.match(h, /<td class="nx-chk"><input type="checkbox" class="is-locked" disabled title="Processing and Accounts teams only" aria-label="Select Test Student, \$250(\.00)? paid [^"]*\(Processing and Accounts teams only\)"><\/td>/);
  assert.ok(!/data-pysel/.test(h), 'a greyed box is not part of the bulk change');
  assert.match(T.pySelAllHtml(false), /^<input type="checkbox" id="pySelAll" class="is-locked" disabled title="Processing and Accounts teams only" aria-label="Select every row on this page \(Processing and Accounts teams only\)">$/);
  asRole({ team: 'Processing', teams: ['Processing'], viewOnly: true }); assert.ok(T.pySelAllHtml(false).includes('title="' + vo + '"'));
  asRole({ admin: true }); assert.equal(T.pySelAllHtml(true), '<input type="checkbox" id="pySelAll" aria-label="Select every row on this page">');
  T.PY_SEL.clear(); T.PY_SEL.add('q1'); assert.match(T.pyQueueRow(r, [r], {}, true), /data-pysel="q1" checked/, 'a redraw draws the tick'); T.PY_SEL.clear();
  T.PAYT.ok = true; T.PMT.byPay.p1 = { id: 'r1' }; assert.equal(T.pySelBox(r, 'ro', 'x'), '', 'a frozen row has no box'); delete T.PMT.byPay.p1;
  const js = read('pipeline/pl-payments.js');
  assert.match(js, /const chk = rows\.some\(r => \['edit', 'locked'\]\.indexOf\(pyInlineState\(r\.nex_payments, \[r\]\)\) >= 0\), bulk = chk && canEditPay\(\);/);
  assert.match(js, /\(chk \? '<th class="nx-chk">' \+ pySelAllHtml\(bulk\) \+ '<\/th>' : ''\)/);
  assert.match(js, /pySelPrune\(bulk \? rows : \[\]\);/);
});
await t('the page source: plan rules that live in the route and the bind', async () => {
  const js = read('pipeline/pl-payments.js'), html = read('index.html'), css = read('nex.html');
  assert.ok(!/#pyPlc|data-pc=|PY_PLC\.forEach/.test(js), 'the Placement button row and its five counts are gone');
  assert.match(js, /ME\.admin && \(cCash \|\| PY\.view === 'cash'\) \? \[\['cash', 'Cash receipts', cCash\]\]/, 'Cash receipts hidden while empty');
  assert.match(js, /history\.replaceState\(history\.state, '', h\)/); assert.match(js, /if \(raw !== PY\.hq\) pyHashRead\(raw\)/);
  assert.ok(js.includes("'&order=nex_payments(paid_on).desc.nullslast,nex_payments(created_at).desc.nullslast"), 'Processed: the newest payment date is first');
  assert.match(js, /drafts \? await pyDraftPage\(qSel, query, from, to\)/, 'Drafts: the payment verified last is first');
  { const grab = (x, y) => js.slice(js.indexOf(x), js.indexOf(y)); const F = new Function('selPage', 'sel', 'inList', grab('const pyWhenIn', '/* the filters that are on, as removable chips') + '; return { pyQueueLight, pyDraftPage };');
    const P = (id, v, c) => ({ id, nex_payments: { verified_at: v, created_at: c, paid_on: '2026-12-29' } }), all = [P('old', '2026-12-29T01:00:00Z', '2026-12-29T00:00:00Z'), P('justnow', '2027-01-01T22:54:51Z', '2026-12-28T00:00:00Z'), P('atonce', null, '2026-12-31T04:00:00Z')], log = [];
    const q = F(async (t, x, a, b) => { log.push(x); return { rows: all, total: q0.total }; }, async (t, x) => { log.push(x); return all.filter(r => x.includes(r.id)); }, l => '(' + l.join(',') + ')'), q0 = { total: 3 };
    const full = 'select=*,nex_payments!inner(id,amount,paid_on),nex_enrolments!inner(id,student_id,stage,nex_students!inner(id,first_name,last_name,email,nex_student_paid!inner(paid_total)))';
    assert.equal(q.pyQueueLight(full), 'select=id,created_at,nex_payments!inner(verified_at,created_at,paid_on),nex_enrolments!inner(id,nex_students!inner(id,nex_student_paid!inner(paid_total)))');
    const r = await q.pyDraftPage(full, '&x=1', 0, 49); assert.deepEqual(r.rows.map(x => x.id), ['justnow', 'atonce', 'old']); assert.equal(r.total, 3); assert.ok(log[1].includes('&x=1&id=in.(justnow,atonce,old)'));
    assert.deepEqual((await q.pyDraftPage(full, '', 1, 1)).rows.map(x => x.id), ['atonce'], 'page two carries on in the same order'); q0.total = 5000; await q.pyDraftPage(full, '', 0, 49); assert.match(log.at(-1), /verified_at\)\.desc\.nullslast/); }
  const cols = /function pyQueueSelect[\s\S]*?nex_payments' \+ \(payIn \? '!inner' : ''\) \+ '\(([a-z_,]+)\)/.exec(js)[1].split(',');
  ['created_at', 'paid_on', 'created_by'].forEach(c => assert.ok(cols.includes(c), 'the list is sorted by the payment\'s ' + c + ', so it has to be read too: without it the database refuses the list'));
  assert.match(js, /e\.target\.closest\('select,input,label,a,button'\)\) return; openQueueDrawer/, 'a list or tick box in a row does not open the drawer');
  assert.ok(!/Agreed fee/.test(js)); assert.match(js, /id="pdNote"/); assert.match(js, /Link to student/);
  assert.match(html, /nex\.html\?v=409/);
  ['.nx-fpop{', '.nx-fpop:not(.is-on){display:none}', '.nx-pybulk{', '.nx-pymail{', '.nx-pymeth{', '.nx-table.nx-pytable td[data-l]::before'].forEach(k => assert.ok(css.includes(k), k));
  assert.equal(NET.length, 0, 'no network call was made');
});
console.log('\n' + n + ' tests passed');
