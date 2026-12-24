// Tests for one shared status (nex_enrolments.stage) on Payments: pipeline/pl-core.js (PST, payTagOpts), pl-payments.js (the picker, the tag, filters, old links, inline, bulk, drawer), pl-ui.js, pl-students.js,
// pl-convreport.js, pl-teamact.js, pl-admin.js, pl-faq.js, and the source of scripts/sql/shared-status-*.sql. The SQL itself is proven by scripts/scratch-pg/run-shared-status.sh.
// The real files run in a node `vm` with a stub page. Every network call is stubbed: nothing here touches a database. Names are made up.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
const read = f => fs.readFileSync(f, 'utf8');
const stub = () => new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => '' : stub(), apply: () => stub(), set: () => true });
/* the page: the elements the code asks for by selector */
const PAGE = {}, ALL = {};
const doc = { hidden: false, activeElement: null, addEventListener() {}, querySelector: s => PAGE[s] || null, querySelectorAll: s => ALL[s] || [], getElementById: () => null, createElement: () => stub(), body: stub(), documentElement: stub() };
const ctx = vm.createContext({
  console, document: doc, window: stub(), navigator: {}, sessionStorage: { getItem() { return null; }, setItem() {} }, localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
  setTimeout, clearTimeout, setInterval() {}, route() {}, fetch: async () => { throw new Error('network is stubbed'); }, Element: { prototype: {} }, location: { hash: '' }, history: { state: null, replaceState() {} },
  URLSearchParams, AbortController, HRS: { locked: false }, BroadcastChannel: class { addEventListener() {} postMessage() {} close() {} }
});
['pl-core', 'pl-ui', 'pl-payments', 'pl-students', 'pl-convreport', 'pl-teamact', 'pl-faq'].forEach(f => vm.runInContext(read('pipeline/' + f + '.js').replace(/^route\(/m, 'route('), ctx, { filename: f }));
const R = s => vm.runInContext(s, ctx), J = x => JSON.parse(JSON.stringify(x));
R(`
  var lvChanged, LOG, ANSWER, YES = true, HTTP = null, REFLOADS = 0, READY = true;
  function fresh() { LOG = { rpc: [], upd: [], toast: [], err: [], confirm: [], modal: [], render: 0 }; YES = true; HTTP = null; ANSWER = null; }
  fresh();
  const O = (key, label, active) => ({ key, label, active: active !== false });
  function lists(on) {
    REF.status.enrolment = [O('checklist_sent', on ? 'Checklist sent; docs N/R' : 'Checklist sent'), O('incomplete_docs', 'Incomplete docs'), O('docs_completed', 'Docs completed'), O('processed', 'Processed'), O('placement', 'Placement'), O('certificate_issued', 'Certificate issued'), O('hold', 'Hold'), O('not_interested', 'Lost'), O('blended', 'Blended'), O('issue', 'Issue', false)].concat(on ? [O('evershine', 'Evershine')] : []);
  }
  REF.status.payment_queue = [O('not_found', 'Not Found'), O('less_payment', 'Insufficient Payment'), O('instalment', 'Instalment'), O('no_docs', 'No docs'), O('issues', 'Issues'), O('evershine', 'Evershine'), O('others', 'Others')];
  REF.status.processing = [O('draft_not_made', 'Draft not made'), O('draft_made', 'Draft made'), O('ready_to_process', 'Ready to process'), O('processed', 'Processed')];
  function mode(on) { lists(on); PST.ok = on; PST.p = null; PST.at = 0; PS.plc = true; PY.noQ = PY.noE = false; PY.min = 500; }
  api = async (path, o) => { LOG.rpc.push([path, o && JSON.parse(JSON.stringify(o.body))]); if (HTTP) { const e = new Error('Request failed'); e.status = HTTP; throw e; }
    if (path === 'rpc/nex_pay_status_ready') return { json: async () => READY };
    const b = o.body; return { json: async () => b.p_items.map(ANSWER || (x => ({ id: x.id, ok: true, changed: true, stage: b.p_stage, reason: null }))) }; };
  upd = async (t, m, p) => { LOG.upd.push([t, m, JSON.parse(JSON.stringify(p))]); if (HTTP) throw new Error('Offline'); return { id: 'x' }; };
  updAll = async (t, m, p) => { LOG.upd.push([t, m, JSON.parse(JSON.stringify(p))]); if (HTTP) throw new Error('Offline'); return (m.match(/"([^"]+)"/g) || []).map(id => ({ id })); };
  loadRef = async () => { REFLOADS++; lists(true); };
  confirmBox = async (t, m, ok) => { LOG.confirm.push([t, m, ok]); return YES; };
  toast = (m, bad, undo) => { LOG.toast.push([m, !!bad, undo]); };
  showError = (e, t) => { LOG.err.push([e.message || e, t]); };
  openModal = o => { LOG.modal.push(o); return {}; };
  render = () => { LOG.render++; };
  this.T = { ME, PY, PS, PST, PMT, PAYT, LOCK, PY_SEL };
`);
const T = ctx.T;
let n = 0; const t = async (name, fn) => { R('fresh()'); R('mode(true); PY_ST.done = []; PY_ST.busy = {}; PY.panel = null; PY.reload = null; PY.later = 0; lvChanged = undefined'); doc.activeElement = null; T.PY.f = {}; T.PY.view = 'all'; T.PY.rows = []; Object.keys(ALL).forEach(k => delete ALL[k]); Object.keys(PAGE).forEach(k => delete PAGE[k]); T.PAYT.ok = true; as({ team: 'Processing' }); await fn(); n++; console.log('ok  ' + name); };
const as = o => Object.assign(T.ME, { admin: false, hub: false, team: '', viewOnly: false, name: 'Test Person' }, o);
const pay = (id, stage, o) => Object.assign({ id, amount: 250, paid_on: '2026-12-10', student_id: 's1', verify_status: 'confirmed', nex_students: { first_name: 'Test', last_name: 'Student' }, nex_enrolments: { id: 'e1', stage, placement_status: 'plc_interested' },
  nex_payment_queue: [{ id: 'q' + id, queue_status: null, processing_step: 'draft_made' }] }, o);
const que = (id, enr, stage, o) => Object.assign({ id, payment_id: 'p' + id, enrolment_id: enr, queue_status: null, processing_step: 'draft_made', updated_at: '2026-12-18T01:00:00Z', nex_payments: { id: 'p' + id, amount: 250, paid_on: '2026-12-10', payer_name: 'Payer ' + id, verify_status: 'confirmed' },
  nex_enrolments: enr ? { id: enr, stage, placement_status: null, nex_students: { id: 's' + enr, first_name: 'Test', last_name: enr.toUpperCase() } } : null }, o);
const cell = r => R('pyStCell')(r), vals = h => [...h.matchAll(/<option value="([^"]*)"/g)].map(m => m[1]);
/* a list on the page, as the handlers use it */
const fakeSel = (data, value) => ({ dataset: { ...data }, value, disabled: false, attr: {}, classList: { toggle() {} }, setAttribute(k, v) { this.attr[k] = v; }, removeAttribute(k) { delete this.attr[k]; }, closest: () => null });
const fakeTd = (e, r) => ({ dataset: { ste: e, rid: r }, innerHTML: '', contains: () => false, querySelector: () => null });

await t('the picker offers only the four; Processed shows and can be moved back; no status reads Not set', () => {
  assert.deepEqual(vals(cell(pay('1', 'incomplete_docs'))), ['checklist_sent', 'incomplete_docs', 'docs_completed', 'evershine']);
  const h = cell(pay('1', 'processed')); assert.deepEqual(vals(h), ['checklist_sent', 'incomplete_docs', 'docs_completed', 'evershine', 'processed']); assert.match(h, /value="processed" selected>Processed/);
  assert.match(cell(pay('1', null)), /<option value="">Not set<\/option>/); assert.match(h, /aria-label="Status for Test Student"/); assert.match(cell(pay('1', 'checklist_sent')), /Checklist sent; docs N\/R/);
});
await t('Placement, Certificate issued, Hold, Lost, Blended and old stages are a plain word', () => {
  ['placement', 'certificate_issued', 'hold', 'not_interested', 'blended', 'issue', 'gone_word'].forEach(k => { const h = cell(pay('1', k)); assert.ok(!/<select/.test(h), k); assert.match(h, /nx-pill/); });
});
await t('no enrolment: Not linked and no picker; a payment that does not count, or is frozen, has no picker', () => {
  const h = cell(pay('1', null, { nex_enrolments: null })); assert.match(h, /Not linked/); assert.ok(!/<select|Placement:/.test(h));
  assert.ok(!/<select/.test(cell(pay('1', 'checklist_sent', { voided_at: 'x' })))); assert.ok(!/<select/.test(cell(pay('1', 'checklist_sent', { verify_status: 'rejected' }))));
  T.PMT.byPay['1'] = { id: 'r1' }; assert.ok(!/<select/.test(cell(pay('1', 'checklist_sent')))); delete T.PMT.byPay['1'];
  T.PY.noE = true; assert.match(cell(pay('1', 'checklist_sent')), /–/); assert.match(cell(que('a', 'e1', 'checklist_sent')), /<select/, 'Drafts reads the enrolment its own way');
});
await t('locks as today: other teams and view-only see it greyed with the reason', () => {
  as({ team: 'Enrolment' }); assert.match(cell(pay('1', 'checklist_sent')), /is-locked[^>]* disabled title="Processing and Accounts teams only"/);
  as({ team: 'Accounts', viewOnly: true }); assert.ok(cell(pay('1', 'checklist_sent')).includes('disabled title="' + T.LOCK.vo + '"'));
  as({ team: 'Accounts' }); assert.ok(!/disabled/.test(cell(pay('1', 'checklist_sent')))); as({ admin: true }); assert.ok(!/disabled/.test(cell(pay('1', 'checklist_sent'))));
});
await t('Placement status is one small word, view only', () => {
  const w = (k, plc) => cell(pay('1', 'docs_completed', { nex_enrolments: { id: 'e1', stage: 'docs_completed', placement_status: k } }));
  [['plc_nyc', 'Not decided'], [null, 'Not decided'], ['plc_interested', 'Yes'], ['confirmed_no_plc', 'No'], ['plc_done', 'Done']].forEach(([k, l]) => assert.ok(w(k).includes('<div class="nx-pyplc">Placement: ' + l + '</div>'), l));
  T.PS.plc = false; assert.ok(!/Placement:/.test(w('plc_done'))); assert.ok(!/placement_status/.test(R('pyTableSelect')('')));
});
await t('a row shows the status once; the tag sits in the Amount cell; the retired values are not offered but stay readable', () => {
  const h = R('pyTableRow')(pay('1', 'docs_completed'), 'all', null), q = R('pyQueueRow')(que('a', 'e1', 'docs_completed'), [], {}, true);
  [h, q].forEach(x => { assert.equal((x.match(/data-l="Status"/g) || []).length, 1); assert.equal((x.match(/data-st="/g) || []).length, 1); assert.match(x, /data-l="Amount"><div class="nx-pyamt"><span>\$250<\/span><div class="nx-pyamt2"><select[^>]*nx-pytag/); assert.ok(!/Queue status/.test(x)); });
  assert.deepEqual(vals(R('pyQSel')({ id: 'q1' }, 'queue_status', 'edit')), ['', 'not_found', 'less_payment', 'instalment']);
  assert.match(R('pyQSel')({ id: 'q1', queue_status: 'issues' }, 'queue_status', 'edit'), /value="issues" selected>Issues \(old\)</); assert.match(R('payTagPill')('issues'), /class="nx-pill bad">Issues \(old\)</); assert.match(R('payTagPill')('not_found'), />Not Found</);
});
await t('not in the database yet: the status is a word and the old queue list still works in full', () => {
  R('mode(false)'); const h = cell(pay('1', 'checklist_sent')); assert.ok(!/<select/.test(h)); assert.match(h, /Checklist sent</);
  assert.deepEqual(vals(R('pyQSel')({ id: 'q1' }, 'queue_status', 'edit')), ['', 'not_found', 'less_payment', 'instalment', 'no_docs', 'issues', 'evershine', 'others']); assert.match(R('pyQSel')({ id: 'q1' }, 'queue_status', 'edit'), /aria-label="Queue status"/);
  assert.ok(!/pyBkSg/.test(R('pyBulkHtml')())); assert.match(R('pyBulkHtml')(), /value="issues"/); assert.equal(R('pyStays')('checklist_sent'), false, 'the old database moves it at once, so no warning');
  assert.ok(!/evershine/.test(R('stageOpts')(true, null).map(o => o.key).join()));
});
await t('the readiness check: not there, there, the list read before the SQL, and a network problem', async () => {
  R('mode(false); HTTP = 404'); assert.equal(await R('payStatusReady()'), false); R('HTTP = null'); assert.equal(await R('payStatusReady()'), false, 'asked again only after two minutes');
  R('PST.at = 0; PST.p = null; REFLOADS = 0'); assert.equal(await R('payStatusReady()'), true); assert.equal(R('REFLOADS'), 1, 'the new option is read'); assert.equal(T.PST.ok, true);
  R('mode(false); READY = false'); assert.equal(await R('payStatusReady()'), false); R('READY = true; mode(false); HTTP = 500'); await assert.rejects(R('payStatusReady()')); R('HTTP = null'); assert.equal(await R('payStatusReady()'), true, 'a failure is asked again at once');
});
await t('filters: st goes to the enrolment, tag to the queue; the enrolment is always read on both kinds of list', () => {
  T.PY.f = { all: { st: 'evershine', tag: 'not_found' }, drafts: { st: '__none' } };
  assert.equal(R("pyFilterQ('all', false)"), '&nex_enrolments.stage=eq.evershine&qf.queue_status=eq.not_found'); assert.match(R("pyTableSelect(pyFilterQ('all', false))"), /,nex_enrolments!inner\(id,stage,placement_status\),/);
  assert.equal(R("pyFilterQ('drafts', true)"), '&nex_enrolments.stage=is.null'); assert.match(R("pyQueueSelect(pyFilterQ('drafts', true), true, false, '')"), /nex_enrolments!inner\(/);
  assert.deepEqual(J(R("pyChips('all')")), [[['st'], 'Status: Evershine'], [['tag'], 'Payment tag: Not Found']]);
  const h = R("pyFilterHtml('all')"); assert.match(h, /data-pf="st"/); assert.match(h, /data-pf="tag"/); assert.match(h, /Issue \(old\)/);
});
await t('saved links: qs= maps to the status or the tag', () => {
  const go = q => { R('pyHashRead')(q); return J(T.PY.f[T.PY.view]); };
  assert.deepEqual(go('view=drafts&qs=issues'), { st: 'incomplete_docs' }); assert.deepEqual(go('view=all&qs=no_docs'), { st: 'checklist_sent' }); assert.deepEqual(go('view=all&qs=evershine'), { st: 'evershine' });
  ['not_found', 'less_payment', 'instalment', 'others', '__none'].forEach(k => assert.deepEqual(go('view=processed&qs=' + k), { tag: k }));
  assert.deepEqual(go('view=all&qs=nonsense'), {}); assert.deepEqual(go('view=all&qs=issues&st=hold'), { st: 'hold' }, 'a new link wins');
  go('view=drafts&qs=issues'); assert.equal(R('pyHashOf()'), 'view=drafts&st=incomplete_docs'); R('mode(false)'); assert.deepEqual(go('view=all&qs=evershine'), { tag: 'evershine' }, 'before the SQL');
});
await t('a change is saved by enrolment and repaints every row of it, and no other', async () => {
  const rows = [pay('1', 'docs_completed'), pay('2', 'docs_completed'), pay('3', 'hold', { nex_enrolments: { id: 'e2', stage: 'hold' } })]; T.PY.rows = rows;
  const tds = [fakeTd('e1', '1'), fakeTd('e1', '2'), fakeTd('e2', '3')]; ALL['#pyBody [data-ste]'] = tds;
  await R('pyStSave')(fakeSel({ st: 'e1', old: 'docs_completed' }, 'evershine'), () => { throw new Error('no reload without a filter'); });
  assert.deepEqual(J(R('LOG').rpc), [['rpc/nex_pay_set_status', { p_items: [{ id: 'e1', from: 'docs_completed' }], p_stage: 'evershine' }]]);
  assert.deepEqual(rows.map(r => r.nex_enrolments.stage), ['evershine', 'evershine', 'hold']); assert.match(tds[0].innerHTML, /value="evershine" selected/); assert.match(tds[1].innerHTML, /value="evershine" selected/); assert.equal(tds[2].innerHTML, '');
  const L = R('LOG'); assert.equal(L.toast[0][0], 'Status saved'); assert.equal(L.upd.length, 0, 'the queue is not touched');
  await L.toast[0][2](); assert.deepEqual(J(R('LOG').rpc[1][1]), { p_items: [{ id: 'e1', from: 'evershine' }], p_stage: 'docs_completed' }, 'Undo goes the same way'); assert.equal(rows[1].nex_enrolments.stage, 'docs_completed');
});
await t('Docs completed can end at Processed; no Undo then, nor back to Processed or a blank', async () => {
  T.PY.rows = [pay('1', 'checklist_sent')]; R("ANSWER = x => ({ id: x.id, ok: true, changed: true, stage: 'processed' })");
  await R('pyStSave')(fakeSel({ st: 'e1', old: 'checklist_sent' }, 'docs_completed'), () => {});
  assert.equal(T.PY.rows[0].nex_enrolments.stage, 'processed'); assert.match(R('LOG').toast[0][0], /already processed, so it moved on to Processed/); assert.equal(R('LOG').toast[0][2], false);
  R('fresh()'); await R('pyStSave')(fakeSel({ st: 'e1', old: 'processed' }, 'docs_completed'), () => {}); assert.equal(R('LOG').toast[0][2], false); R('fresh()'); await R('pyStSave')(fakeSel({ st: 'e1', old: '' }, 'docs_completed'), () => {}); assert.equal(R('LOG').rpc[0][1].p_items[0].from, null); assert.equal(R('LOG').toast[0][2], false);
});
await t('a refusal shows the reason and the real status; a failure puts the old one back; never a toast', async () => {
  T.PY.rows = [pay('1', 'checklist_sent')]; R("ANSWER = x => ({ id: x.id, ok: false, changed: false, stage: 'hold', reason: 'Someone else has just changed it.' })");
  let s = fakeSel({ st: 'e1', old: 'checklist_sent' }, 'evershine'); await R('pyStSave')(s, () => {}); assert.deepEqual(J(R('LOG').err), [['Someone else has just changed it.', 'The status was not changed']]); assert.equal(T.PY.rows[0].nex_enrolments.stage, 'hold'); assert.equal(R('LOG').toast.length, 0);
  R('fresh(); HTTP = 500'); s = fakeSel({ st: 'e1', old: 'checklist_sent' }, 'evershine'); await R('pyStSave')(s, () => {}); assert.equal(s.value, 'checklist_sent'); assert.equal(s.disabled, false); assert.equal(R('LOG').err.length, 1); assert.equal(R('LOG').toast.length, 0);
  R('fresh(); HTTP = 404'); await R('pyStSave')(fakeSel({ st: 'e1', old: 'checklist_sent' }, 'evershine'), () => {}); assert.equal(T.PST.ok, false, 'rolled back: the words come back'); assert.match(R('LOG').err[0][0], /cannot be changed from Payments/);
  R('mode(true); fresh()'); as({ team: 'Enrolment' }); await R('pyStSave')(fakeSel({ st: 'e1', old: 'checklist_sent' }, 'evershine'), () => {}); assert.equal(R('LOG').rpc.length, 0); assert.equal(R('LOG').err.length, 1);
  as({ team: 'Processing' }); T.PY.f = { all: { st: 'checklist_sent' } }; let again = 0; await R('pyStSave')(fakeSel({ st: 'e1', old: 'checklist_sent' }, 'evershine'), () => { again++; }); assert.equal(again, 1, 'a status filter: the list loads again');
});
await t('Application to Processed: warns at Checklist sent and Incomplete docs, on both kinds of row; Cancel saves nothing', async () => {
  const go = (rows, qid, v) => { T.PY.rows = rows; const s = fakeSel({ qe: qid, qf: 'processing_step', old: 'draft_made' }, v || 'processed'); return R('pyInlineSave')(s, () => {}).then(() => s); };
  for (const [rows, q] of [[[pay('1', 'checklist_sent')], 'q1'], [[que('a', 'e1', 'incomplete_docs')], 'a']]) { R('fresh()'); await go(rows, q); assert.equal(R('LOG').confirm.length, 1); assert.match(R('LOG').confirm[0][1], /^Documents are still missing, so the status stays at .*\. It changes to Processed by itself once it is Docs completed\.$/); assert.equal(R('LOG').upd.length, 1); assert.equal(R('LOG').rpc.length, 0); assert.equal(R('LOG').render, 1); }
  R('fresh(); YES = false'); const s = await go([pay('1', 'checklist_sent')], 'q1'); assert.equal(s.value, 'draft_made'); assert.equal(R('LOG').upd.length, 0);
  for (const st of ['docs_completed', 'evershine', null, 'hold']) { R('fresh()'); await go([pay('1', st)], 'q1'); assert.equal(R('LOG').confirm.length, 0, String(st)); } R('fresh()'); await go([pay('1', 'checklist_sent')], 'q1', 'ready_to_process'); assert.equal(R('LOG').confirm.length, 0);
});
await t('the payment tag: saved on the queue row only; no Undo that would write a retired value back', async () => {
  T.PY.rows = [pay('1', 'docs_completed')]; await R('pyInlineSave')(fakeSel({ qe: 'q1', qf: 'queue_status', old: '' }, 'not_found'), () => {});
  assert.deepEqual(J(R('LOG').upd), [['nex_payment_queue', 'id=eq.q1', { queue_status: 'not_found', updated_by: 'Test Person' }]]); assert.equal(R('LOG').toast[0][0], 'Payment tag saved'); assert.equal(R('LOG').toast[0][2], undefined); assert.equal(R('LOG').render, 0);
  await R('pyInlineSave')(fakeSel({ qe: 'q1', qf: 'queue_status', old: 'issues' }, ''), () => {}); assert.equal(R('LOG').toast[1][2], false);
  R('fresh()'); as({ team: 'Placement' }); await R('pyInlineSave')(fakeSel({ qe: 'q1', qf: 'queue_status', old: '' }, 'not_found'), () => {}); assert.equal(R('LOG').upd.length, 0); assert.equal(R('LOG').err.length, 1);
});
await t('bulk: each enrolment once, the skipped ones by name with the reason', async () => {
  const rows = [que('a', 'e1', 'docs_completed'), que('b', 'e1', 'docs_completed'), que('c', 'e2', null), que('d', null, null)];
  R("ANSWER = x => x.id === 'e2' ? { id: x.id, ok: false, reason: 'The student has not paid $200 yet.' } : { id: x.id, ok: true, changed: true, stage: 'evershine' }");
  assert.equal(await R('pyBulkApply')(['a', 'b', 'c', 'd'], null, 'evershine', rows), true); const L = R('LOG');
  assert.deepEqual(J(L.rpc[0][1]), { p_items: [{ id: 'e1', from: 'docs_completed' }, { id: 'e2', from: null }], p_stage: 'evershine' }); assert.equal(L.upd.length, 0);
  assert.equal(L.toast[0][0], 'Status saved for 1 enrolment'); assert.equal(L.modal.length, 1); assert.equal(L.modal[0].title, '2 statuses were not changed'); assert.match(L.modal[0].body, /Test E2<\/b><small>The student has not paid \$200 yet/); assert.match(L.modal[0].body, /Payer d<\/b><small>This payment is not linked/);
});
await t('bulk: the status first, then the queue rows; the Processed question says what stays; a half save says so', async () => {
  const rows = [que('a', 'e1', 'checklist_sent'), que('b', 'e2', 'evershine')], P = { processing_step: 'processed' };
  await R('pyBulkApply')(['a', 'b'], P, '', rows); assert.equal(R('LOG').confirm.length, 1); assert.match(R('LOG').confirm[0][1], /marks 2 rows as Processed.* 1 enrolment still has documents missing, so its status stays as it is/);
  R('fresh()'); await R('pyBulkApply')(['a', 'b'], P, 'docs_completed', rows); assert.ok(!/stays/.test(R('LOG').confirm[0][1]), 'they become Docs completed first'); assert.equal(R('LOG').rpc.length, 1); assert.equal(R('LOG').upd.length, 1);
  R('fresh()'); await R('pyBulkApply')(['a'], P, '', rows.slice(0, 1)); assert.equal(R('LOG').confirm[0][0], 'Mark the application as Processed?'); R('fresh()'); await R('pyBulkApply')(['b'], P, '', rows.slice(1)); assert.equal(R('LOG').confirm.length, 0);
  R('fresh(); YES = false'); assert.equal(await R('pyBulkApply')(['a', 'b'], P, 'incomplete_docs', rows), false); assert.equal(R('LOG').rpc.length + R('LOG').upd.length, 0, 'Cancel saves nothing at all');
  R("fresh(); updAll = async () => { throw new Error('Offline'); }"); await R('pyBulkApply')(['a', 'b'], { queue_status: 'not_found' }, 'evershine', rows); assert.match(R('LOG').modal[0].body, /The status was saved, but the application and tag were not\. Offline/);
  R('fresh()'); as({ team: 'Enrolment' }); assert.equal(await R('pyBulkApply')(['a'], null, 'evershine', rows), false); assert.equal(R('LOG').rpc.length, 0);
});
await t('student page and reports: Evershine for students only, not a stop for follow-ups, in the report, the tag beside the amount', () => {
  const k = (s, c) => R('stageOpts')(s, c).map(o => o.key); assert.ok(k(true).includes('evershine')); assert.ok(!k(false).includes('evershine')); assert.ok(!k(true).includes('incomplete_docs') && !k(true).includes('placement'), 'as before');
  assert.ok(!R('FU_STAGE_OFF').includes('evershine')); assert.ok(!R('ENR_CLOSED').includes('evershine')); assert.equal(R('CR_ORDER').length + 1, R('CR_COLORS').length); assert.equal(new Set(R('CR_COLORS')).size, R('CR_COLORS').length); assert.ok(R('CR_ORDER').includes('evershine')); assert.match(R("pill('enrolment', 'evershine')"), /nx-pill info">Evershine/);
  assert.equal(R('taPhrase')({ kind: 'queue', detail: 'not_found', n: 1, student: 'x' }), 'set the payment tag to Not Found'); assert.equal(R('taPhrase')({ kind: 'queue', detail: '', n: 1, student: 'x' }), 'set the payment tag to blank');
  const st = read('pipeline/pl-students.js'); assert.match(st, /money\(p\.amount\) \+ \(q && q\.queue_status && !p\.voided_at && !own \? ' ' \+ payTagPill/); assert.match(st, /queue_status: 'payment tag'/); assert.match(read('pipeline/pl-admin.js'), /payment_queue: 'Payment tags'/); assert.match(read('pipeline/pl-help.js'), /What is a payment tag\?/);
});
await t('the answer is asked for again after two minutes, so a rollback is noticed and a late SQL is picked up', async () => {
  R('PST.ok = false; PST.p = null; PST.at = 0; lists(true); REFLOADS = 0'); assert.equal(await R('payStatusReady()'), true); const n1 = R('LOG.rpc.length'); await R('payStatusReady()'); assert.equal(R('LOG.rpc.length'), n1, 'kept for a short while');
  R('HTTP = 404; PST.at -= PST_AGE + 1'); assert.equal(await R('payStatusReady()'), false, 'taken out: noticed'); assert.equal(T.PST.ok, false); assert.equal(R('REFLOADS'), 1, 'and the lists are read again');
  R('mode(true); PST.p = null; HTTP = 500'); await assert.rejects(R('payStatusReady()')); assert.equal(T.PST.ok, true, 'could not ask: the last answer stands');
  R("mode(false); HTTP = null; var CH = 0; lvChanged = () => { CH++; }"); await R('pyStAsk()'); assert.equal(T.PST.ok, true); assert.equal(R('CH'), 1, 'the page is drawn again when it is safe'); R('PST.at = 0'); await R('pyStAsk()'); assert.equal(R('CH'), 1, 'no change, no redraw');
  assert.ok(R('PST_AGE') <= 180000); assert.match(read('pipeline/pl-payments.js'), /setInterval\([^\n]*pyStAsk\(\)[^\n]*PST_AGE\)/);
});
await t('bulk: a payment whose status was refused keeps its application and tag; the refused are listed once', async () => {
  const rows = [que('a', 'e1', 'docs_completed'), que('b', 'e1', 'docs_completed'), que('c', 'e2', 'docs_completed'), que('d', null, null)], P = { processing_step: 'ready_to_process', queue_status: 'not_found' };
  R("ANSWER = x => x.id === 'e1' ? { id: x.id, ok: false, stage: 'hold', reason: 'Someone else has just changed it.' } : { id: x.id, ok: true, changed: true, stage: 'evershine' }; updAll = async (t, m, p) => { LOG.upd.push([t, m, p]); return (m.match(/\"([^\"]+)\"/g) || []).map(id => ({ id })); }");
  assert.equal(await R('pyBulkApply')(['a', 'b', 'c', 'd'], P, 'evershine', rows), true); let L = R('LOG');
  assert.equal(L.upd.length, 1); assert.equal(L.upd[0][1], 'id=in.("c")'); assert.equal(L.modal.length, 1); assert.equal((L.modal[0].body.match(/Test E1/g) || []).length, 1); assert.match(L.modal[0].body, /application and payment tag were left as they were too/); assert.equal(L.modal[0].title, '2 statuses were not changed');
  R("fresh(); ANSWER = x => ({ id: x.id, ok: false, stage: 'hold', reason: 'No.' })"); await R('pyBulkApply')(['a', 'b'], P, 'evershine', rows.slice(0, 2)); assert.equal(R('LOG').upd.length, 0, 'all refused: nothing is sent'); assert.equal(R('LOG').toast.length, 0);
  R("fresh(); ANSWER = x => ({ id: x.id, ok: true, changed: false, stage: 'evershine' })"); await R('pyBulkApply')(['a'], P, 'evershine', rows.slice(0, 1)); assert.equal(R('LOG').upd.length, 1, 'already there counts as accepted');
  R('fresh()'); await R('pyBulkApply')(['a', 'd'], P, '', [rows[0], rows[3]]); assert.equal(R('LOG').upd[0][1], 'id=in.("a","d")', 'no status asked for: every ticked row');
});
/* the side panel with real fields */
const panel = (r, now) => { const f = v => ({ value: v, disabled: false, dataset: {}, querySelectorAll: () => [], setAttribute() {} }); const d = { hidden: true, innerHTML: '', querySelectorAll: () => [], querySelector: () => null };
  Object.assign(PAGE, { '#pyDrawer': d, '#pdX': f(''), '#pdSave': f(''), '#pdQs': f(r.queue_status || ''), '#pdSt': f(r.processing_step || ''), '#pdNote': f(r.note || ''), '#pdStg': Object.assign(f((r.nex_enrolments || {}).stage || ''), { dataset: { old: (r.nex_enrolments || {}).stage || '' } }), '#pdStBox': { dataset: { ste: r.enrolment_id }, innerHTML: '' } });
  T.PY.rows = [r]; R('openQueueDrawer')(r, () => {}); return d; };
await t('side panel: when only the status was saved it stays open, with everything typed in it', async () => {
  const r = que('a', 'e1', 'docs_completed'), d = panel(r); assert.equal(R('pyHolding()'), false, 'just opened: a live refresh may run');
  PAGE['#pdStg'].value = 'evershine'; PAGE['#pdNote'].value = 'a long note'; PAGE['#pdQs'].value = 'not_found'; assert.equal(R('pyHolding()'), true, 'something typed: it waits');
  R("upd = async (t, m, p) => { LOG.upd.push([t, m, JSON.parse(JSON.stringify(p))]); if (BAD) throw new Error('Offline'); return {}; }; var BAD = true"); await PAGE['#pdSave'].onclick(); let L = R('LOG');
  assert.equal(d.hidden, false); assert.equal(L.render, 0); assert.equal(PAGE['#pdNote'].value, 'a long note'); assert.equal(PAGE['#pdQs'].value, 'not_found'); assert.match(L.err[0][0], /The status was saved\. The rest was not, and is still here in the panel\. Offline/); assert.equal(L.err[0][1], 'Not everything was saved'); assert.equal(L.toast.length, 0);
  assert.equal(r.nex_enrolments.stage, 'evershine'); assert.match(PAGE['#pdStBox'].innerHTML, /value="evershine" selected/, 'the new status shows'); assert.equal(PAGE['#pdSave'].disabled, false);
  PAGE['#pdStg'].dataset.old = 'evershine'; R('BAD = false'); await PAGE['#pdSave'].onclick(); L = R('LOG'); assert.equal(L.rpc.length, 1, 'the second Save sends only the rest'); assert.deepEqual(J(L.upd[1][2]), { queue_status: 'not_found', note: 'a long note', updated_by: 'Test Person' }); assert.equal(d.hidden, true); assert.equal(L.render, 1);
});
await t('a list read before a save finished gets the saved status, on every row of the enrolment and in the panel', async () => {
  const before = Date.now() - 50, r = que('a', 'e1', 'docs_completed'); panel(r); T.PY.rows = [];   /* the row has left the list; the panel is still open */
  await R('pyStSave')(fakeSel({ st: 'e1', old: 'docs_completed' }, 'evershine'), () => {}); assert.equal(r.nex_enrolments.stage, 'evershine'); assert.match(PAGE['#pdStBox'].innerHTML, /value="evershine" selected/);
  const late = [que('a', 'e1', 'docs_completed'), que('b', 'e1', 'docs_completed'), que('c', 'e2', 'hold')]; R('pyStCatchUp')(late, before); assert.deepEqual(late.map(x => x.nex_enrolments.stage), ['evershine', 'evershine', 'hold']);
  const fresh = [que('a', 'e1', 'docs_completed')]; R('pyStCatchUp')(fresh, Date.now() + 50); assert.equal(fresh[0].nex_enrolments.stage, 'docs_completed', 'a list read afterwards is believed');
  const js = read('pipeline/pl-payments.js'); assert.match(js, /const tok = \+\+PY\.tok, readAt = Date\.now\(\)/); assert.equal((js.match(/pyStCatchUp\(rows, readAt\); if \(tok === PY\.tok\) PY\.rows = rows;/g) || []).length, 2);
});
await t('Undo says Undone only when the old status is back; otherwise what it is now, and why; a filtered list loads again', async () => {
  const undo = () => R('pyStUndo')('e1', 'docs_completed', 'evershine', () => { loads++; }); let loads = 0; T.PY.rows = [pay('1', 'evershine')];
  await undo(); assert.equal(loads, 0); T.PY.f = { all: { st: 'docs_completed' } }; R('PY_ST.done = []'); await undo(); assert.equal(loads, 1);
  const no = async (a, re) => { R('PY_ST.done = []; ANSWER = ' + a); await assert.rejects(undo(), e => { assert.equal(e.title, 'The status was not put back'); assert.match(e.message, re); return true; }); };
  await no("x => ({ id: x.id, ok: true, changed: true, stage: 'processed' })", /^It is now Processed\. The application is already marked Processed/); await no("x => ({ id: x.id, ok: false, stage: 'hold', reason: 'Someone else has just changed it.' })", /^It is now Hold\. Someone else/);
  R("PY_ST.done = [{ id: 'e1', stage: 'incomplete_docs', at: 1 }]; fresh()"); await assert.rejects(undo(), /It is now Incomplete docs\. It was changed again/); assert.equal(R('LOG').rpc.length, 0);
  assert.match(read('pipeline/pl-ui.js'), /await undo\(\); close\(\); toast\('Undone'\); \} catch \(e\) \{ close\(\); showError\(e\.message \|\| 'Could not undo that', e\.title\)/);
});
await t('two quick changes of one enrolment wait for each other; someone else\'s change is still refused', async () => {
  R("var NOW = 'checklist_sent', WHO = null; ANSWER = x => { if (NOW !== x.from) return { id: x.id, ok: false, stage: NOW, reason: 'Someone else has just changed it.' }; return { id: x.id, ok: true, changed: true }; }; var api0 = api; api = async (p, o) => { await new Promise(z => setTimeout(z, 15)); const r = await (await api0(p, o)).json(); r.forEach(x => { if (x.ok) { NOW = o.body.p_stage; x.stage = NOW; } }); return { json: async () => r }; }");
  const [a, b, c] = await Promise.all([R('pyStSet')([{ id: 'e1', from: 'checklist_sent' }], 'evershine'), R('pyStSet')([{ id: 'e1', from: 'checklist_sent' }], 'docs_completed'), R('pyStSet')([{ id: 'e1', from: 'checklist_sent' }], 'incomplete_docs')]);
  assert.deepEqual([a[0].stage, b[0].stage, c[0].stage], ['evershine', 'docs_completed', 'incomplete_docs']); assert.deepEqual(J(R('LOG').rpc).map(x => x[1].p_items[0].from), ['checklist_sent', 'evershine', 'docs_completed']); assert.deepEqual(Object.keys(R('PY_ST').busy), []);
  R("NOW = 'hold'"); const [d, e] = await Promise.all([R('pyStSet')([{ id: 'e1', from: 'incomplete_docs' }], 'evershine'), R('pyStSet')([{ id: 'e1', from: 'incomplete_docs' }], 'docs_completed')]); assert.ok(!d[0].ok && !e[0].ok, 'neither writes over the other person');
  R('api = api0; fresh()'); let k = 0; R("var K = 0; api = async (p, o) => { if (!K++) throw new Error('Offline'); return api0(p, o); }"); const x = await Promise.allSettled([R('pyStSet')([{ id: 'e1', from: 'hold' }], 'evershine'), R('pyStSet')([{ id: 'e1', from: 'hold' }], 'docs_completed')]); assert.deepEqual(x.map(y => y.status), ['rejected', 'fulfilled'], 'a failure does not hold up the next one'); R('api = api0');
});
await t('keys on a closed list open it; the choice is saved once, by the change; no showPicker: the browser does what it does', async () => {
  let saves = [], shown = 0; const mk = o => { saves = []; shown = 0; const s = Object.assign({ dataset: { old: 'a' }, value: 'a', isOpen: false, matches() { return this.isOpen; }, showPicker() { shown++; this.isOpen = true; } }, o); R('pyPick')(s, () => saves.push(s.value)); return s; };
  const press = (s, k, o) => { const e = Object.assign({ key: k, p: 0, preventDefault() { this.p = 1; } }, o); s.onkeydown(e); return e.p; };
  for (const k of ['ArrowDown', 'ArrowUp', 'Home', 'End', 'PageUp', 'PageDown', 'e', ' ', 'Enter']) { const s = mk(); assert.equal(press(s, k), 1, k); assert.equal(shown, 1, k); assert.equal(press(s, 'ArrowDown'), 0, 'open: left alone'); assert.equal(shown, 1); assert.deepEqual(saves, []); }
  for (const [k, o] of [['Tab'], ['Escape'], ['Shift'], ['a', { ctrlKey: true }], ['ArrowDown', { altKey: true }], ['a', { metaKey: true }]]) { const s = mk(); assert.equal(press(s, k, o), 0, k); assert.equal(shown, 0, k); }
  let s = mk({ showPicker: undefined }); assert.equal(press(s, 'ArrowDown'), 0); s = mk({ showPicker() { throw new Error('no'); } }); assert.equal(press(s, 'ArrowDown'), 0);
  s = mk({ matches() { throw new Error('no :open'); } }); press(s, 'ArrowDown'); assert.equal(press(s, 'ArrowDown'), 0); press(s, 'Escape'); assert.equal(press(s, 'ArrowDown'), 1, 'an older browser: open again after Escape');
  s = mk(); s.value = 'c'; s.onchange(); await null; assert.deepEqual(saves, ['c']); s = mk(); s.onchange(); s.onblur(); await null; assert.deepEqual(saves, [], 'nothing chosen, or leaving: nothing saved');
  s = mk({ isConnected: true }); s.value = 'c'; s.onchange(); s.isConnected = false; await null; assert.deepEqual(saves, [], 'taken away by a redraw while open: nothing saved');
  const js = read('pipeline/pl-payments.js'); assert.match(js, /pyPick\(s, \(\) => pyInlineSave\(s, load\)\)/); assert.match(js, /pyPick\(s, \(\) => pyStSave\(s, reload\)\)/); assert.ok(!/data-pend|dataset\.pend/.test(js + read('nex.html')));
});
const inMain = o => Object.assign({ tagName: 'INPUT', type: 'search', disabled: false, dataset: {}, isConnected: true, closest: q => q === 'main.nx-main' ? {} : null }, o);
await t('a redraw after a row save waits while the person is typing or in another list; the row itself is up to date', async () => {
  R("var LV0 = 0; lvChanged = () => { LV0++; }; upd = async (t, m, p) => { LOG.upd.push([t, m, p]); return {}; }; sel = async () => [{ id: 'e1', stage: 'processed' }]");
  const save = (k, v) => R('pyInlineSave')(fakeSel({ qe: 'qa', qf: k, old: k === 'queue_status' ? '' : 'draft_made' }, v), () => { loads++; }); let loads = 0;
  for (const a of [inMain(), inMain({ tagName: 'TEXTAREA', type: '' }), inMain({ tagName: 'SELECT', type: 'select-one' })]) { R('fresh(); LV0 = 0'); const r = que('qa', 'e1', 'docs_completed'); T.PY.rows = [r]; doc.activeElement = a; await save('processing_step', 'processed'); await new Promise(z => setTimeout(z, 5));
    assert.equal(R('LOG').render, 0, a.tagName); assert.equal(R('LV0'), 1); assert.equal(R('pyHolding()'), true); assert.equal(r.processing_step, 'processed'); assert.equal(r.nex_enrolments.stage, 'processed', 'the status Processed moved is shown'); }
  doc.activeElement = null; assert.equal(R('pyHolding()'), false, 'the person has left: it may run'); doc.activeElement = inMain(); R('PY.later -= 60001'); assert.equal(R('pyHolding()'), false, 'a minute at most');
  for (const a of [null, inMain({ type: 'checkbox' }), inMain({ closest: () => null })]) { R('fresh(); LV0 = 0'); T.PY.rows = [que('qa', 'e1', 'hold')]; doc.activeElement = a; await save('processing_step', 'draft_not_made'); assert.equal(R('LOG').render, 1); assert.equal(R('LV0'), 0); }
  T.PY.view = 'drafts'; T.PY.f = { drafts: { tag: '__none', st: 'hold' } }; doc.activeElement = inMain(); await save('queue_status', 'not_found'); await R('pyStSave')(fakeSel({ st: 'e1', old: 'hold' }, 'evershine'), () => { loads++; }); assert.equal(loads, 0); doc.activeElement = null; await save('queue_status', 'less_payment'); assert.equal(loads, 1);
});
await t('the open panel: unsaved words hold the redraw; a tag or Application saved in its row is followed, a field changed there is kept', async () => {
  R("var LV0 = 0; lvChanged = () => { LV0++; }; upd = async (t, m, p) => { LOG.upd.push([t, m, p]); return {}; }; sel = async () => []"); const r = que('qa', 'e1', 'hold'), d = panel(r); PAGE['#pdNote'].value = 'half a note';
  const save = (k, old, v) => R('pyInlineSave')(fakeSel({ qe: 'qa', qf: k, old }, v), () => {}); await save('processing_step', 'draft_made', 'ready_to_process'); assert.equal(R('LOG').render, 0); assert.equal(R('LV0'), 1); assert.equal(d.hidden, false); assert.equal(PAGE['#pdNote'].value, 'half a note'); assert.equal(PAGE['#pdSt'].value, 'ready_to_process');
  PAGE['#pdQs'].value = 'instalment'; await save('queue_status', '', 'not_found'); assert.equal(PAGE['#pdQs'].value, 'instalment'); await PAGE['#pdSave'].onclick(); assert.deepEqual(J(R('LOG').upd.pop()[2]), { queue_status: 'instalment', note: 'half a note', updated_by: 'Test Person' }, 'the step is not put back');
});
await t('Undo waits for a newer save that is still running, and never writes over it', async () => {
  R("var api1 = api; api = async (p, o) => { if (o.body.p_stage === 'incomplete_docs') await new Promise(z => setTimeout(z, 30)); return api1(p, o); }"); T.PY.rows = [pay('1', 'evershine')]; R("PY_ST.done = [{ id: 'e1', stage: 'evershine', at: 1 }]");
  const newer = R('pyStSet')([{ id: 'e1', from: 'evershine' }], 'incomplete_docs'); await assert.rejects(R('pyStUndo')('e1', 'docs_completed', 'evershine', () => {}), /It is now Incomplete docs\. It was changed again/); await newer; assert.deepEqual(J(R('LOG').rpc).map(x => x[1].p_stage), ['incomplete_docs'], 'only the newer choice was sent'); R('api = api1');
});
await t('no answer for 20 seconds: the request is stopped, the person is told it is not known, the list loads again, the next change works', async () => {
  assert.equal(R('PY_ST_WAIT'), 20000); assert.match(read('pipeline/pl-core.js'), /signal: opt\.signal/); let loads = 0; const re = () => { loads++; };
  R("var api1 = api, SIG = null, setT = setTimeout; setTimeout = (f, ms) => setT(f, ms === 20000 ? 20 : ms); api = async (p, o) => { LOG.rpc.push([p, o.body]); SIG = o.signal; return new Promise(() => {}); }"); T.PY.rows = [pay('1', 'docs_completed')];
  const s = fakeSel({ st: 'e1', old: 'docs_completed' }, 'evershine'), a = R('pyStSave')(s, re), b = R('pyStSet')([{ id: 'e1', from: 'docs_completed' }], 'incomplete_docs').catch(e => e); await a; const e = await b;
  assert.equal(R('SIG').aborted, true, 'really stopped'); assert.equal(R('LOG').err.length, 1); assert.match(R('LOG').err[0][0], /it is not known whether the status was saved/); assert.equal(R('LOG').err[0][1], 'Not known whether it saved'); assert.equal(loads, 1); assert.equal(s.disabled, false);
  assert.match(e.message, /this one was not sent/); assert.equal(R('LOG').rpc.length, 1); assert.deepEqual(Object.keys(R('PY_ST').busy), []);
  R('api = api1; setTimeout = setT; fresh()'); assert.equal((await R('pyStSet')([{ id: 'e1', from: 'docs_completed' }], 'incomplete_docs'))[0].ok, true);
});
await t('after a tag is saved by keyboard the focus is on that row\'s tag again', async () => {
  T.PY.rows = [pay('1', 'docs_completed')]; const s = Object.assign(fakeSel({ qe: 'q1', qf: 'queue_status', old: '' }, 'not_found'), { isConnected: true, focus() { this.f = 1; doc.activeElement = this; } }); doc.activeElement = s;
  R("upd = async () => { document.activeElement = null; return {}; }"); await R('pyInlineSave')(s, () => {}); assert.equal(s.f, 1); assert.equal(s.disabled, false);
});
await t('the payments-to-enrolment join refused: the Status filter goes from the payment lists, not from Drafts and Processed', () => {
  T.PY.f = { all: { st: 'evershine', method: 'Cash' }, drafts: { st: 'evershine' } }; T.PY.noE = true; assert.ok(!R("pyKeys('all')").includes('st')); assert.ok(R("pyKeys('drafts')").includes('st')); assert.equal(R("pyFilterQ('all', false)"), '&method=ilike.Cash'); assert.ok(!/nex_enrolments/.test(R("pyTableSelect(pyFilterQ('all', false))"))); assert.ok(!/data-pf="st"/.test(R("pyFilterHtml('all')")));
  assert.match(read('pipeline/pl-payments.js'), /PY\.noE = true; const fq2 = pyFilterQ\(PY\.view, false\);[\s\S]{0,300}fdraw\(\); pyHashWrite\(\);/);
});
await t('Edit enrolment sends the status only when it was changed in the form', async () => {
  R("upd = async (t, m, p) => { LOG.upd.push([t, m, p]); return {}; }; var FORM = null; formModal = (title, f, save) => { FORM = save; return { el: { querySelector: () => null } }; }; standardFee = () => {}; var INS = []; ins = async (t, r) => { INS.push(r); }"); const S = { id: 's1' }, e = { id: 'e1', stage: 'docs_completed', fee: 100, enrolled_on: '2026-12-01' };
  R('enrolmentForm')(S, e, true); await R('FORM')({ stage: 'docs_completed', enrolled_on: '2026-12-01', notes: 'x' }, {}); assert.ok(!('stage' in R('LOG').upd[0][2])); assert.equal(R('LOG').upd[0][2].notes, 'x');
  await R('FORM')({ stage: 'hold', enrolled_on: '2026-12-01' }, {}); assert.equal(R('LOG').upd[1][2].stage, 'hold'); R('enrolmentForm')(S, { id: 'e2', stage: null }, true); await R('FORM')({ stage: '', enrolled_on: '' }, {}); assert.ok(!('stage' in R('LOG').upd[2][2]));
  R('enrolmentForm')(S, null, true); await R('FORM')({ stage: '', enrolled_on: '2026-12-20' }, {}); assert.ok('stage' in R('INS')[0], 'a new enrolment sends what the form says');
});
await t('Evershine students stay in the placement batch picker and in Ready', () => {
  assert.match(read('pipeline/pl-batches.js'), /or=\(stage\.is\.null,stage\.not\.in\.\(' \+ RD_STAGES_OFF/); assert.match(read('pipeline/pl-readyq.js'), /const PP_ENDED = 'blended,certificate_issued,not_interested,issue'/);
});
await t('the SQL files: headers, one transaction, and the carve-out is one status, one enrolment, one transaction', () => {
  const f = k => read('scripts/sql/shared-status-' + k + '.sql'), one = f('1-logic'), body = one.replace(/^\s*--.*$/gm, '');
  ['0-read-only', '1-logic', '2-retire', 'rollback'].forEach(k => assert.match(f(k), /^-- (NOT APPLIED\. Needs Sanny's go-ahead|APPLIED on Sydney)/, k)); assert.ok(!/\b(insert into|update public|delete from|create |alter |drop )/i.test(f('0-read-only').replace(/^--.*$/gm, '')), 'step 0 only reads');
  ['1-logic', '2-retire', 'rollback'].forEach(k => { assert.match(f(k), /\nbegin;\nset local lock_timeout/); assert.match(f(k), /\ncommit;/); });
  assert.match(body, /new\.stage = 'incomplete_docs' and tg_op = 'UPDATE' and coalesce\(current_setting\('nex\.pay_set_status', true\), ''\) = txid_current\(\)::text \|\| ':' \|\| new\.id::text/);
  assert.equal((body.match(/set_config\('nex\.pay_set_status', '', true\)/g) || []).length, 3, 'off after the save and on both kinds of error'); assert.match(body, /revoke all on function public\.nex_pay_set_status\(jsonb, text\) from public, anon, service_role/);
  /* the re-run check knows this file's own bodies: change a function here and its number has to follow, in both files */
  ['nex_enrol_stage_rules', 'nex_plc_of', 'nex_queue_app_processed', 'nex_queue_stage_sync'].forEach(fn => { const src = one.split('create or replace function public.' + fn + '(')[1].split('$function$')[1], md5 = crypto.createHash('md5').update(src).digest('hex');
    [one, f('rollback')].forEach(x => assert.match(x, new RegExp("\\('" + fn + "', '[0-9a-f]{32}', '" + md5 + "'\\)"), fn + ' is now ' + md5)); });
  assert.match(body, /tg_op = 'INSERT' and coalesce\(auth\.role\(\), ''\) = 'authenticated' and not coalesce\(public\.nex_team_ok\(array\['Processing', 'Accounts'\]\), false\) then return new/);
  assert.ok(body.indexOf('order by n.id for update') > 0 && body.indexOf('order by n.id for update') < body.indexOf('for it in select'), 'every enrolment is locked before the first change'); assert.match(one, /1\. THE PAGE FIRST/); assert.match(f('0-read-only'), /FOR A PERSON TO CHECK/);
  assert.ok(!/update public\.nex_enrolments set stage[^;]*;\s*commit/.test(body)); assert.match(read('.github/workflows/check.yml'), /test-sharedstatus\.mjs/);
});
console.log('\ntest-sharedstatus: all ' + n + ' tests passed');
