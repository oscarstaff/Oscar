// Tests: lead follow-ups per enrolment (pipeline/pl-core.js, pl-students.js, pl-convreport.js, scripts/edge/nex-send-followup.ts).
// Functions are lifted from the real files and run with stubbed helpers. No network, no browser. The SQL side is scripts/scratch-pg/run-followup-enrolment.sh.
import fs from 'node:fs';
import vm from 'node:vm';
import mod from 'node:module';
import assert from 'node:assert/strict';

const src = fs.readFileSync('pipeline/pl-students.js', 'utf8'), core = fs.readFileSync('pipeline/pl-core.js', 'utf8'), rep = fs.readFileSync('pipeline/pl-convreport.js', 'utf8');
function lift(s, name) {
  const a = s.includes('async function ' + name + '(') ? 'async function ' : 'function ', start = s.indexOf(a + name + '(');
  assert.ok(start >= 0, name + ' not found');
  let depth = 0, end = -1;
  for (let j = s.indexOf(') {', start) + 2; j < s.length; j++) { if (s[j] === '{') depth++; else if (s[j] === '}' && --depth === 0) { end = j + 1; break; } }
  return s.slice(start, end);
}
const line = (s, start) => { const i = s.indexOf(start); assert.ok(i >= 0, start + ' not found'); return s.slice(i, s.indexOf('\n', i)).replace(/^const /, 'var '); };
const between = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); assert.ok(i >= 0 && j > i, a + ' not found'); return s.slice(i, j); };

const TODAY = '2026-12-22', LOG = { api: [], sel: [], ins: [], upd: [], toast: [], fn: [], err: [], modal: null, go: [], render: 0 };
const X = { selFail: null, rpc: 3, fnFail: null, done: [], rows: [] };
const ctx = { console, setTimeout: f => X.done.push(f), Array, Set, Map, String, Number, Math, Date, Object, Promise, Error, JSON, encodeURIComponent, isNaN, parseInt, LOG, X, TZ: 'Australia/Sydney', ME: { name: 'Test Staff' }, PS: { ready: true, plc: true }, CW: { ready: false },
  REF: { quals: [{ id: 'c3', code: 'CERT3-IS', name: 'Certificate III' }, { id: 'fa', code: 'FA-CPR', name: 'First Aid' }] },
  sydToday: () => TODAY, esc: v => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'), ico: () => '', fmtDate: d => 'D:' + String(d).slice(0, 10), money: n => '$' + n, empty: t => '[' + t + ']', pill: () => '',
  qualName: id => (ctx.REF.quals.find(q => q.id === id) || {}).name || '', qualShort: id => ({ c3: 'Cert III', fa: 'First Aid' }[id] || ''), fullName: s => s.first_name + ' ' + s.last_name,
  payCents: n => Math.round(n * 100) / 100, crOffset: () => '+11:00', render: () => { LOG.render++; }, go: h => LOG.go.push(h), toast: (...a) => LOG.toast.push(a), showError: e => LOG.err.push(e.message),
  canFlag: () => false, BK_WORD: {}, tkLabel: () => '', TK_PRI: [], fmtPhone: p => p,
  fieldError: (key, msg) => { const e = new Error(msg); e.field = key; return e; },
  sel: async (t, q) => { LOG.sel.push([t, q]); if (X.selFail) throw Object.assign(new Error('x'), { status: X.selFail }); return X.rows; },
  ins: async (t, r) => { LOG.ins.push([t, r]); return { id: t === 'nex_students' ? 'new1' : t === 'nex_enrolments' ? 'enr1' : 'bk1' }; }, upd: async (t, m, p) => { LOG.upd.push([t, m, p]); },
  api: async (p, o) => { LOG.api.push([p, o]); return { json: async () => X.rpc, headers: { get: () => '0-0/7' } }; },
  bkFromTag: () => '', BK_WORD: {},
  formModal: (title, fields, save, label) => (LOG.modal = { title, fields, save, label }) };
vm.createContext(ctx); { const u_ = fs.readFileSync('pipeline/pl-ui.js', 'utf8'); vm.runInContext(u_.slice(u_.indexOf('const TAKES_GROUPS'), u_.indexOf('function classNeedLabel(')).replace(/^const (\w+) =/gm, 'var $1 =').replace(', TAKES_CLASS =', '; var TAKES_CLASS ='), ctx); }
vm.runInContext([
  line(core, 'const STUDENT_MIN'), line(core, 'const payConfirmed'), line(core, 'const sumPaid'), line(core, 'const payCents'), 'var VS = { ready: false }, payClass = p => p.pay_for === "class", vsIs = () => false, vsDueCard = () => "", vsReady = async () => false;', line(core, 'const sumCourse'), line(core, 'const FE ='), lift(core, 'feProbe').replace('feProbe', 'feReady'), line(core, 'const kindQ'), lift(core, 'kindOf'), lift(core, 'countKind'),
  line(src, 'const FU_NTH'), between(src, 'const FU_SORT = {', '/* the status tag for one lead').replace(/^const /gm, 'var '), lift(src, 'fuFilter'), line(src, 'const leadWho'), lift(src, 'leadFuCount'),
  line(src, 'const FU_AUTO'), line(src, 'const fuLead'), lift(src, 'fuCourseTag'), line(src, 'const fuReturning'), line(src, 'const FU_STAGE_OFF'), lift(src, 'fuPaidStop'), line(src, 'const fuStopped'), line(src, 'const fuDocsDue'), line(src, 'const fuChasePay'), line(src, 'const FU_DOCS_IN'), line(src, 'const fuOwed'), line(src, 'const fuAllDone'), line(src, 'const fuOwes'), line(src, 'const fuOpenEnr'), line(src, 'const fuNoneLeft'), lift(src, 'fuStartable'), line(src, 'const fuCanStart'),
  lift(src, 'fuNextSlot'), line(src, 'const fuEnrOpts'), lift(src, 'startFollowups'), lift(src, 'fuDocsDone'), line(src, 'const fuMin'), lift(src, 'fuPayDue'), lift(src, 'fuDueAt'), lift(src, 'addFollowup'), 'function nyOfferBox() { return ""; } function freshTake() { return null; }', lift(src, 'sideCards'),
  line(src, 'const nlBtnText'), line(src, 'const nlWhy'), lift(src, 'nlOpen'), line(src, 'const returnPill'), lift(rep, 'crReturning')
].join('\n'), ctx);
const R = n => vm.runInContext(n, ctx), plain = v => JSON.parse(JSON.stringify(v));
const fu = o => Object.assign({ id: 'f' + (o.cycle || 1) + o.step, kind: 'lead_cycle', cycle: 1, note: o.step + 'th follow-up', due_at: '2026-12-24T09:00:00+11:00', done_at: null, enrolment_id: null }, o);
const C = o => Object.assign({ s: { id: 's1', created_at: '2026-01-05T00:00:00Z', first_contact_on: '2026-01-05' }, enr: [], pays: [], books: [], followups: [], tasks: [], plcs: [], reqs: [], isStudent: false, paidNet: 0, minPaid: 500 }, o);
const E = (id, q, o) => Object.assign({ id, qualification_id: q, stage: 'checklist_sent', enrolled_on: TODAY }, o);

let n = 0;
const T = async (name, f) => {
  Object.assign(LOG, { api: [], sel: [], ins: [], upd: [], toast: [], fn: [], err: [], modal: null, go: [], render: 0 }); Object.assign(X, { selFail: null, rpc: 3, fnFail: null, done: [], rows: [] });
  Object.assign(R('FE'), { ready: true, p: null, at: 0 }); await f(); n++; console.log('ok  ' + name);
};

await T('readiness: asks for the three columns once; a missing column means not ready, asked again after 5 minutes; another failure is asked again at once', async () => {
  const FE = R('FE'); FE.ready = false;
  assert.equal(await R('feReady')(), true); assert.deepEqual(LOG.sel, [['nex_students', 'select=lead_on,lead_top_at&limit=1'], ['nex_student_paid', 'select=on_leads&limit=1']]);
  await R('feReady')(); assert.equal(LOG.sel.length, 2, 'not asked again');
  Object.assign(FE, { ready: false, p: null, at: 0 }); X.selFail = 400; LOG.sel.length = 0;
  assert.equal(await R('feReady')(), false); assert.equal(await R('feReady')(), false); assert.equal(LOG.sel.length, 2);
  FE.at -= 6 * 60000; await R('feReady')(); assert.equal(LOG.sel.length, 4);
  Object.assign(FE, { ready: false, p: null, at: 0 }); X.selFail = 500; LOG.sel.length = 0; await R('feReady')(); await R('feReady')(); assert.equal(LOG.sel.length, 4);
});
await T('the Leads count uses on_leads; Students stays paid $200 or more; before the SQL Leads is under $200', async () => {
  assert.equal(await R('countKind')('lead'), 7); assert.ok(LOG.api[0][0].endsWith('&deleted_at=is.null&nex_student_paid.on_leads=is.true'), LOG.api[0][0]);
  await R('countKind')('student'); assert.ok(LOG.api[1][0].endsWith('&nex_student_paid.paid_total=gte.200'));
  await R('leadFuCount')('due'); assert.ok(LOG.api[2][0].includes('&nex_student_paid.on_leads=is.true&nex_lead_followup.open_count=gt.0'));
  R('FE').ready = true; assert.equal(R('leadWho')('new'), '&nex_student_paid.paid_total=lt.200'); assert.equal(R('leadWho')('back'), '&nex_student_paid.paid_total=gte.200'); assert.equal(R('leadWho')('all'), '');
  R('FE').ready = false; X.selFail = 400; await R('countKind')('lead'); assert.ok(LOG.api[3][0].endsWith('&nex_student_paid.paid_total=lt.200'));
  assert.equal(R('leadWho')('back'), '', 'before the SQL the two extra tabs do nothing');
});
await T('newest first: the day, then the time, for new and returning leads alike: a lead added later today goes above someone who came back earlier', () => {
  const o = R('fuOrder'); assert.equal(o('newest'), 'lead_on.desc.nullslast,lead_top_at.desc.nullslast'); assert.equal(o('nonsense'), o('newest'));
  assert.equal(o('name'), 'first_name.asc,last_name.asc'); assert.match(o('due'), /^nex_lead_followup\(due_day\)/);
  const rows = [{ n: 'back today', lead_on: TODAY, lead_top_at: '2' }, { n: 'new, later today', lead_on: TODAY, lead_top_at: '3' }, { n: 'new, earlier today', lead_on: TODAY, lead_top_at: '1' }, { n: 'yesterday', lead_on: '2026-12-21', lead_top_at: '9' }, { n: 'no date', lead_on: null, lead_top_at: '5' }];
  const keys = o('newest').split(',').map(k => k.split('.')[0]);
  rows.sort((a, b) => { for (const k of keys) { if (a[k] === b[k]) continue; if (a[k] == null) return 1; if (b[k] == null) return -1; return a[k] < b[k] ? 1 : -1; } return 0; });
  assert.deepEqual(rows.map(r => r.n), ['new, later today', 'back today', 'new, earlier today', 'yesterday', 'no date']);
  R('FE').ready = false; assert.equal(o('newest'), 'first_contact_on.desc.nullslast,created_at.desc');
});
await T('the Leads list is wired to both, waits for the answer first, and shows the Returning pill only on Leads for someone at $200 or more', () => {
  const load = between(src, 'const load = async () => {', "} catch (e) { body.innerHTML = empty('Could not load '");
  assert.ok(load.indexOf('feReady()') > 0 && load.indexOf('feReady()') < load.indexOf('fuOrder(SL.sort)')); assert.ok(load.includes("if (kind !== 'all') query += kindQ(kind);"));
  assert.ok(load.includes("(kind === 'lead' && isStu ? returnPill() : '')")); assert.match(R('returnPill')(), />Returning<\/span>$/);
  assert.equal((src.match(/paid_total=lt\./g) || []).length, 1, 'only leadWho (the New leads tab) adds a test of its own'); assert.ok(load.includes('query += leadWho(SL.view)'));
});

/* the New lead form */
const nlx = between(src, "  const blank0 = q && q.options[0]", '  /* ask before throwing away');
function form(rows) {
  const el = v => ({ value: v, disabled: false, parentElement: 'date', dataset: {}, attrs: {}, html: '', setAttribute(k, x) { this.attrs[k] = x; }, removeAttribute(k) { delete this.attrs[k]; }, insertAdjacentHTML(w, h) { this.html = h; } });
  const q = Object.assign(el(''), { options: [{ textContent: 'AIN course (if left empty)' }] }), lbl = { textContent: 'Qualification' }, m = { el: {}, close() {} }; let paints = 0, cleared = 0, box = null, same = null; const asked = [], change = [];
  Object.assign(q, { addEventListener: (k, h) => change.push(h), insertAdjacentElement: (w, e) => { same = e; } });
  const $ = s => s === '.nx-returnbox' ? box : lbl;
  new Function('$', 'm', 'q', 'cwPaint', 'sydToday', 'ico', 'clearErr', 'document', 'sel', 'FE', nlx)($, m, q, () => { paints++; }, () => TODAY, () => '', () => { cleared++; }, { createElement: () => el('') }, async (tb, qs) => { asked.push(qs); return typeof rows === 'function' ? rows(qs) : rows || []; }, R('FE'));
  return { asked, same: () => same, pick: v => { q.value = v; change.forEach(h => h()); }, refuse: () => { box = { remove() { box = null; } }; }, box: () => box, m, q, lbl, cleared: () => cleared, paints: () => paints };
}
await T('New lead, someone already in Yatra picked: Choose the course, required; unpicked puts everything back', () => {
  const f = form(); f.m.nlExist(null); assert.equal(f.paints(), 0, 'nothing to undo');
  f.m.nlExist({ id: 's9' }); assert.equal(f.q.options[0].textContent, 'Choose the course'); assert.equal(f.lbl.textContent, 'Qualification *'); assert.equal(f.q.attrs['aria-required'], 'true');
  f.m.nlExist({ id: 's9' }); assert.equal(f.lbl.textContent, 'Qualification *', 'picking someone else does not add a second star');
  f.q.attrs['aria-invalid'] = 'true'; f.m.nlExist(null); assert.equal(f.cleared(), 2, 'an old error goes when the person changes');
  assert.equal(f.q.options[0].textContent, 'AIN course (if left empty)'); assert.equal(f.lbl.textContent, 'Qualification'); assert.deepEqual(f.q.attrs, {});
  assert.ok(/onChange: s => \{[^\n]*if \(m\.nlExist\) m\.nlExist\(s\);/.test(src)); assert.ok(src.includes("m.nlExisting && !(q && q.value) ? [] : careWorkDocs"));
});
const tick = () => new Promise(r => setImmediate(r));
await T('A. New lead says before saving that a course they already have will be restarted; the note goes with another course or another person', async () => {
  const f = form([{ id: 'e1', qualification_id: 'c3' }]); assert.equal(f.same().hidden, true); f.pick('c3'); assert.equal(f.same().hidden, true, 'a new person: no note');
  f.m.nlExist({ id: 's9' }); await tick(); assert.match(f.asked[0], /student_id=eq\.s9&deleted_at=is\.null/); assert.equal(f.same().hidden, false); assert.match(f.same().textContent, /already have this course\. That enrolment will be restarted.*fee, placement status and class needed stay as they are/); assert.equal(f.same().attrs['aria-live'], 'polite');
  f.refuse(); f.pick('fa'); assert.equal(f.same().hidden, true); assert.equal(f.box(), null, 'the refusal goes when the course changes'); f.pick('c3'); assert.equal(f.same().hidden, false);
  f.m.nlExist(null); assert.equal(f.same().hidden, true);
  let slow; const g = form(qs => qs.includes('s1') ? new Promise(r => { slow = r; }) : []); g.pick('c3'); g.m.nlExist({ id: 's1' }); g.m.nlExist({ id: 's2' }); await tick(); slow([{ id: 'e1', qualification_id: 'c3' }]); await tick(); assert.equal(g.same().hidden, true, 'a late answer about the person before is ignored');
  R('FE').ready = false; const h = form([]); h.m.nlExist({ id: 's9' }); assert.equal(h.asked.length, 0);
});
const saveSrc = between(src, 'const save = async (v, m) => {', '  /* first name is checked in save()').replace('const save = ', 'SAVE = ');
function saver(existing, extra) {
  const c = vm.createContext(Object.assign({}, ctx, { SAVE: null, existing, warned: false, lk: { get: () => existing }, nlCareWork: () => null, defaultQual: () => ({ id: 'ain', name: 'AIN course', default_fee: '1500' }), tidyStudent() {}, checkPhone: v => v, checkEmail() {}, checkEmail2() {}, bkFullOk: async () => true, psCourseOf: async () => ({ type: null }), findSameContact: async () => [], findDupes: async () => [], qualPrompt() {}, setTimeout: f => X.done.push(f), $: () => null }, extra));
  vm.runInContext(saveSrc, c); return c.SAVE;
}
const form0 = { first_name: 'Test', last_name: 'Person', phone: '0400000099', email: 'test@example.com', qualification_id: null, fee: null, send_welcome: false, class_needed: 'full', placement_status: 'plc_interested' };
await T('saving for someone already in Yatra: refused without a course, and nothing is written', async () => {
  await assert.rejects(saver({ id: 's9', first_name: 'Old', last_name: 'Lead' })(Object.assign({}, form0, { fee: 100, class_needed: 'none' }), {}), e => e.field === '#f_qualification_id' && /Choose the course/.test(e.message));
  assert.equal(LOG.ins.length + LOG.upd.length + LOG.api.length, 0);
});
await T('saving with a course always adds an enrolment dated today, and never touches first contact', async () => {
  await saver({ id: 's9', first_name: 'Old', last_name: 'Lead' })(Object.assign({}, form0, { qualification_id: 'fa' }), {});
  assert.equal(LOG.sel.length, 1); assert.match(LOG.sel[0][1], /student_id=eq\.s9&qualification_id=eq\.fa&deleted_at=is\.null/, 'it looks for the same course first');
  assert.equal(LOG.ins.length, 1); assert.equal(LOG.ins[0][0], 'nex_enrolments');
  const r = LOG.ins[0][1]; assert.equal(r.student_id, 's9'); assert.equal(r.qualification_id, 'fa'); assert.equal(r.enrolled_on, TODAY); assert.equal(r.year, 2026); assert.equal(r.stage, 'checklist_sent');
  assert.equal(LOG.upd.length + LOG.api.length, 0); assert.match(LOG.toast[0][0], /Added to Old Lead: saved a new enrolment\./); assert.deepEqual(LOG.go, ['#/students/s9']);
});
await T('A. the same course again: nex_return_lead instead of a second enrolment, and nothing else on it is written', async () => {
  const P = { id: 's9', first_name: 'Old', last_name: 'Lead' }, go = v => saver(P)(Object.assign({}, form0, { qualification_id: 'c3', fee: 999, class_needed: 'none', placement_status: 'plc_nyc' }, v), {});
  X.rows = [{ id: 'e7', stage: 'hold' }]; X.rpc = { ok: true, reason: 'restarted' }; await go();
  assert.deepEqual(plain(LOG.api), [['rpc/nex_return_lead', { method: 'POST', body: { p_enrolment: 'e7' } }]]); assert.equal(LOG.ins.length + LOG.upd.length, 0); assert.equal(LOG.toast[0][0], 'Restarted the enrolment Old Lead already had. New follow-ups have started.'); assert.deepEqual(LOG.go, ['#/students/s9']);
  X.rpc = { ok: true, reason: 'already' }; await go(); assert.match(LOG.toast[1][0], /already started on this course today, so nothing new was made/);
  X.rpc = { ok: true, reason: 'same_day' }; await go(); assert.match(LOG.toast[2][0], /The follow-ups are on the other course added today/);
  X.rpc = { ok: true, reason: 'same_day_none' }; await go(); assert.match(LOG.toast[3][0], /No follow-ups were started/);
});
await T('A. when it is refused the form stays open with the reason and a link, not a toast, and nothing is saved', async () => {
  const made = [], c = { statusLabel: (x, k) => k === 'placement' ? 'Placement <b>' : '', document: { createElement: () => { const e = { style: {}, setAttribute(k, v) { this[k] = v; }, scrollIntoView() {} }; made.push(e); return e; } }, $: s => s === '.modal-b' ? { prepend() {} } : null };
  const box = vm.runInNewContext(line(src, 'const RETURN_NO') + '\n' + lift(src, 'returnNoBox') + '\nreturnNoBox', Object.assign({ esc: ctx.esc, fullName: ctx.fullName }, c));
  const want = { paid: /has been paid for/, class_booked: /class is already booked/, docs_completed: /documents for it are already complete/, stage: /already at the status Placement &lt;b>/, removed: /just been removed/ };
  for (const [reason, re] of Object.entries(want)) {
    X.rows = [{ id: 'e7', stage: 'placement' }]; X.rpc = { ok: false, reason }; made.length = 0;
    assert.equal(await saver({ id: 's9', first_name: 'Old', last_name: 'Lead' }, { returnNoBox: box })(Object.assign({}, form0, { qualification_id: 'c3', outside_sydney: true }), { el: {}, close() {} }), false);
    assert.match(made[0].innerHTML, /^<b>Nothing was changed\.<\/b>/); assert.match(made[0].innerHTML, re); assert.match(made[0].innerHTML, /<a href="#\/students\/s9">Open Old Lead<\/a>/); assert.equal(made[0].role, 'alert');
  }
  assert.equal(LOG.ins.length + LOG.upd.length + LOG.toast.length + LOG.go.length, 0);
});
await T('H. before the SQL has run a new lead starts its follow-ups from the app, as before; a failure is an error box, not a toast', async () => {
  R('FE').ready = false; await saver(null)(Object.assign({}, form0), { el: {}, close() {} });
  assert.deepEqual(plain(LOG.api), [['rpc/nex_start_lead_cycle', { method: 'POST', body: { p_student: 'new1', p_first: TODAY, p_assignee: 'Test Staff' } }]]); assert.equal(LOG.ins.length, 2);
  const was = ctx.api; LOG.toast.length = 0; X.done.length = 0;
  await saver(null, { api: async () => { throw new Error('no answer.'); } })(Object.assign({}, form0), { el: {}, close() {} }); X.done.forEach(f => f());
  assert.equal(LOG.ins.length, 4, 'the enrolment is still added'); assert.match(LOG.err[0], /lead was added, but the follow-ups could not be started: no answer\./); assert.ok(!/follow-ups/.test(LOG.toast[0][0])); assert.equal(ctx.api, was);
  assert.match(src, /async function newStudent\(\) \{[\s\S]{0,400}?await Promise\.all\(\[[^\n]*feReady\(\)/);
  LOG.ins.length = LOG.sel.length = 0; X.rows = [{ id: 'e7' }]; await saver({ id: 's9', first_name: 'Old', last_name: 'Lead' })(Object.assign({}, form0, { qualification_id: 'c3' }), {}); assert.equal(LOG.ins.length, 1, 'no nex_return_lead yet: the insert, and the database answers');
});
await T('B and M. Edit enrolment never dates an undated enrolment by itself; a new one starts on today with the help line', async () => {
  const c = vm.createContext(Object.assign({}, ctx, { $: () => null, selectOpts() {}, stageOpts: () => [], classPlacementFields: () => [], plcSame: () => true, standardFee() {}, courseFee() {} })); vm.runInContext(lift(src, 'enrolmentForm'), c); ctx.REF.agents = []; ctx.REF.staff = [];
  const field = () => LOG.modal.fields.find(f => f.k === 'enrolled_on'), S = { id: 's1' };
  c.enrolmentForm(S, { id: 'e1' }, false); assert.equal(field().value, ''); assert.equal(field().help, ''); await LOG.modal.save({ enrolled_on: null, notes: 'x' }, {}); assert.ok(!('enrolled_on' in LOG.upd[0][2]));
  await LOG.modal.save({ enrolled_on: TODAY }, {}); assert.equal(LOG.upd[1][2].enrolled_on, TODAY, 'picked by staff: saved');
  c.enrolmentForm(S, { id: 'e1', enrolled_on: '2026-01-05' }, false); await LOG.modal.save({ enrolled_on: '2026-01-05' }, {}); assert.ok(!('enrolled_on' in LOG.upd[2][2])); await LOG.modal.save({ enrolled_on: null }, {}); assert.equal(LOG.upd[3][2].enrolled_on, null, 'cleared by staff: saved');
  c.enrolmentForm(S, null, false); assert.equal(field().value, TODAY); assert.equal(field().help, 'A date in the last 7 days starts follow-ups.'); await LOG.modal.save({ enrolled_on: TODAY }, {}); assert.equal(LOG.ins[0][1].enrolled_on, TODAY);
});
await T('a brand-new lead: the person, then the enrolment dated today; the app starts no follow-ups itself (the database does)', async () => {
  await saver(null)(Object.assign({}, form0), { el: {}, close() {} });
  assert.deepEqual(LOG.ins.map(x => x[0]), ['nex_students', 'nex_enrolments']); assert.equal(LOG.ins[0][1].first_contact_on, TODAY); assert.equal(LOG.ins[1][1].enrolled_on, TODAY); assert.equal(LOG.ins[1][1].year, 2026); assert.equal(LOG.ins[1][1].qualification_id, 'ain');
  assert.equal(LOG.api.filter(a => /nex_start_lead_cycle/.test(a[0])).length, 0);
  assert.ok(!/k: 'enrolled_on', label: 'Enquiry date'/.test(src), 'New lead has no date field');
});

/* the record page */
const two = o => C(Object.assign({ enr: [E('e2', 'fa'), E('e1', 'c3', { enrolled_on: '2026-01-05' })] }, o));
await T('the course shows on each step, open and done, only when they have two or more enrolments', () => {
  const list = [fu({ step: 1, cycle: 2, enrolment_id: 'e2' }), fu({ step: 1, enrolment_id: 'e1', done_at: '2026-12-01T00:00:00Z', done_by: 'Test Staff' })];
  const h = R('sideCards')(two({ followups: list })); assert.match(h, /<b>First Aid<\/b> · Due /); assert.match(h, /<b>Cert III<\/b> · D:2026-12-01/); assert.match(h, /data-a="emailFu" data-id="f21" aria-label="Send email: 1th follow-up, First Aid"/); assert.match(h, /data-id="f21" aria-label="Done: 1th follow-up, First Aid">Done</);
  assert.ok(!/<b>First Aid<\/b> · Due/.test(R('sideCards')(C({ enr: [E('e2', 'fa')], followups: [list[0]] }))));
});
await T('steps the database closed are one line per set with the reason, not follow-ups someone did', () => {
  const x = (step, cycle, by) => fu({ step, cycle, enrolment_id: 'e1', done_at: '2026-12-01T00:00:00Z', done_by: by });
  const h = R('sideCards')(two({ followups: [x(1, 1, 'Test Staff'), x(2, 1, 'Nex (class booked)'), x(3, 1, 'Nex (class booked)'), x(1, 2, 'Nex (enrolment removed)'), x(1, 3, 'Nex (new enrolment date)')] }));
  assert.match(h, /2 unfinished follow-ups closed: a class was booked/); assert.match(h, /1 unfinished follow-up closed: the enrolment was removed/); assert.match(h, /1 unfinished follow-up replaced: the enrolment date moved/); assert.match(h, /All done<\/span><span>1 follow-up /);
});
await T('Start follow-ups shows for a live enrolment that never had any and is still to be chased', () => {
  const can = o => R('fuCanStart')(two(o)); const f1 = fu({ step: 1, enrolment_id: 'e1' }), f2 = fu({ step: 1, cycle: 2, enrolment_id: 'e2' });
  assert.equal(can({ followups: [f1, f2] }), false); assert.equal(can({ followups: [f1] }), true);
  assert.equal(can({ followups: [f1], pays: [{ enrolment_id: 'e2', amount: 5, verify_status: 'confirmed' }] }), false, 'any confirmed payment on First Aid');
  assert.equal(can({ followups: [f1], pays: [{ enrolment_id: 'e2', amount: 5, verify_status: 'pending_verification' }] }), true);
  assert.equal(can({ followups: [f2], pays: [{ enrolment_id: 'e1', amount: 199 }] }), true); assert.equal(can({ followups: [f2], pays: [{ enrolment_id: 'e1', amount: 200 }] }), false, '$200 on Cert III');
  assert.equal(can({ followups: [f1], books: [{ enrolment_id: 'e2', status: 'booked' }] }), false);
  assert.equal(R('fuCanStart')(C({ enr: [E('e1', 'c3', { stage: 'hold' })] })), false);
  assert.equal(R('fuCanStart')(C({})), true, 'a lead with no enrolment'); assert.equal(R('fuCanStart')(C({ isStudent: true })), false);
});
await T('Start follow-ups sends the enrolment; with two to choose from it asks which course; when the database starts none it says so in the form', async () => {
  R('startFollowups')(two({ followups: [fu({ step: 1, enrolment_id: 'e1' })] })); let m = LOG.modal;
  assert.deepEqual(plain(m.fields.map(f => f.k)), ['first']); assert.equal(m.fields[0].value, TODAY); assert.match(m.fields[0].help, /^For First Aid\. The 1st/, 'the only course it can be is named');
  await m.save({ first: TODAY }); assert.deepEqual(plain(LOG.api[0]), ['rpc/nex_start_lead_cycle', { method: 'POST', body: { p_student: 's1', p_first: TODAY, p_enrolment: 'e2' } }]); assert.equal(LOG.toast[0][0], '3 follow-ups set');
  R('startFollowups')(two({})); m = LOG.modal; assert.deepEqual(plain(m.fields.map(f => f.k)), ['enrolment', 'first']); await m.save({ first: TODAY, enrolment: 'e1' }); assert.equal(LOG.api[1][1].body.p_enrolment, 'e1');
  X.rpc = 0; await assert.rejects(m.save({ first: TODAY, enrolment: 'e1' }), /No follow-ups were started/); assert.equal(LOG.toast.length, 2, 'the error is not a toast');
  X.rpc = 3; R('startFollowups')(C({})); m = LOG.modal; assert.equal(m.fields[0].value, '2026-01-05'); await m.save({ first: '2026-01-05' }); assert.ok(!('p_enrolment' in LOG.api[3][1].body), 'no enrolment: on the person, as before');
});
await T('Add follow-up carries on that enrolment\'s own set, and starts a new set number for one that has none', async () => {
  const lc = [1, 2, 3].map(s => fu({ step: s, enrolment_id: 'e1', done_at: 'x' })).concat(fu({ step: 1, cycle: 2, enrolment_id: 'e2', done_at: 'x' }));
  const slot = (l, e) => plain(R('fuNextSlot')(l, e));
  assert.deepEqual(slot(lc, 'e1'), { cycle: 1, step: 4 }); assert.deepEqual(slot(lc, 'e2'), { cycle: 2, step: 2 }); assert.deepEqual(slot(lc, 'e3'), { cycle: 3, step: 1 }); assert.deepEqual(slot([], null), { cycle: 1, step: 1 });
  await R('addFollowup')(two({ followups: lc })); const m = LOG.modal; assert.equal(m.fields[0].k, 'enrolment'); assert.equal(m.fields[0].value, 'e2', 'the one followed up last');
  await m.save({ due: TODAY, enrolment: 'e1' }); let r = LOG.ins[0][1]; assert.equal(r.enrolment_id, 'e1'); assert.equal(r.step, 4); assert.ok(!('cycle' in r)); assert.equal(r.note, '4th follow-up');
  await m.save({ due: TODAY, enrolment: 'e2' }); r = LOG.ins[1][1]; assert.deepEqual([r.enrolment_id, r.cycle, r.step], ['e2', 2, 2]);
  await R('addFollowup')(C({ enr: [E('e1', 'c3')], followups: lc.slice(0, 3) })); assert.deepEqual(plain(LOG.modal.fields.map(f => f.k)), ['due', 'note'], 'one enrolment: no question');
  await LOG.modal.save({ due: TODAY }); assert.equal(LOG.ins[2][1].enrolment_id, 'e1');
});
await T('Returning on the record: an open step on a live enrolment that is not paid enough', () => {
  const r = o => R('fuReturning')(two(Object.assign({ isStudent: true }, o))), open = [fu({ step: 1, enrolment_id: 'e2' })];
  assert.equal(r({ followups: open }), true); assert.equal(r({ followups: [fu({ step: 1, enrolment_id: 'e2', done_at: 'x' })] }), false); assert.equal(r({ followups: [fu({ step: 1, enrolment_id: 'gone' })] }), false);
  assert.equal(r({ followups: open, pays: [{ enrolment_id: 'e2', amount: 1 }] }), false); assert.ok(src.includes("(isStudent && fuReturning(ctx) ? returnPill() : '')"));
});
await T('C. the stages that are not chased are the same list in the app and in the database, and take someone off Returning', () => {
  const sql = fs.readFileSync('scripts/sql/incomplete-docs-leads.sql', 'utf8'), list = [...between(sql, 'function public.nex_enrol_stopped(', '$fn$;').matchAll(/e\.stage in \(([^)]*)\)/g)][0][1].match(/[a-z_]+/g);
  assert.deepEqual(list, plain(R('FU_STAGE_OFF')));
  for (const st of list) assert.equal(R('fuReturning')(C({ isStudent: true, enr: [E('e2', 'fa', { stage: st })], followups: [fu({ step: 1, enrolment_id: 'e2' })] })), false, st);
});
await T('no follow-up can be added once documents are completed, a class is attended and the fee is paid in full; with one of the three missing it can', async () => {
  const mk = o => C(Object.assign({ isStudent: true, enr: [E('e1', 'c3', { stage: 'docs_completed', fee: 1300 })], books: [{ status: 'attended', enrolment_id: 'e1', session_id: 'x' }], pays: [{ enrolment_id: 'e1', amount: 1300, verify_status: 'confirmed' }], paidNet: 1300 }, o)), html = o => R('sideCards')(mk(o));
  assert.ok(!/data-a="(addFu|startCycle)"/.test(html())); assert.match(html(), /No follow-up needed/);
  for (const o of [{ books: [{ status: 'booked', enrolment_id: 'e1', session_id: 'x' }] }, { pays: [], paidNet: 0 }, { enr: [E('e1', 'c3', { stage: 'incomplete_docs', fee: 1300 })] }, { enr: [E('e1', 'c3', { stage: 'docs_completed' })] }, { refunds: [{ enrolment_id: 'e1', amount: 100 }] }]) { assert.match(html(o), /data-a="(addFu|startCycle)"/); assert.ok(!/No follow-up needed/.test(html(o))); }
  const n = R('fuOpenEnr')(mk({ enr: [E('e1', 'c3', { stage: 'docs_completed', fee: 1300 }), E('e2', 'fa', { stage: 'checklist_sent' })] })).map(e => e.id); assert.deepEqual(plain(n), ['e2'], 'another course can still be followed up');
  const part = { pays: [{ enrolment_id: 'e1', amount: 900, verify_status: 'confirmed' }], paidNet: 900 }; assert.match(html(part), /Add payment follow-up/, 'paid $900 of $1,300'); await R('addFollowup')(mk(part)); assert.match(LOG.modal.fields[0].help, /\$400 is still owed/); await LOG.modal.save({ due: TODAY }); assert.match(LOG.ins.at(-1)[1].note, /follow-up: Payment$/, 'so the email is the payment one');
  const sql = fs.readFileSync('scripts/sql/no-followup-when-done.sql', 'utf8'); assert.deepEqual(/e\.stage in \(([^)]*)\)/.exec(sql)[1].match(/[a-z_]+/g), plain(R('FU_DOCS_IN'))); assert.match(sql, /b\.status = 'attended'/); assert.match(sql, /p\.verify_status = 'confirmed'/);
});
await T('E. the note the app writes on a payment follow-up is the one the database looks for', async () => {
  await R('addFollowup')(C({ enr: [E('e1', 'c3', { stage: 'docs_completed' })], paidNet: 250 })); await LOG.modal.save({ due: TODAY, note: 'balance' }); assert.match(LOG.ins[0][1].note, /follow-up: Payment - balance$/);
  assert.ok(fs.readFileSync('scripts/sql/followup-per-enrolment.sql', 'utf8').includes("position('follow-up: Payment' in"));
  await R('addFollowup')(C({ enr: [E('e1', 'c3', { stage: 'docs_completed' })], paidNet: 500 })); await LOG.modal.save({ due: TODAY }); assert.ok(!/Payment/.test(LOG.ins[1][1].note), 'at the placement minimum it is an ordinary one');
});
await T('K. nothing in the app or the edge functions writes to the Leads summary table', () => {
  const files = ['pipeline', 'scripts/edge'].flatMap(d => fs.readdirSync(d).map(f => d + '/' + f)).filter(f => /\.(js|ts)$/.test(f));
  for (const f of files) assert.ok(!/(ins|upd|updAll|del)\('nex_lead_followup'|(api|rest)\([`']nex_lead_followup/.test(fs.readFileSync(f, 'utf8')), f);
});
await T('Send email names the follow-up it is for in the preview and the send, and the 3rd is finished by its own id', async () => {
  const els = {}; const mk = () => ({ classList: { add() {}, remove() {} }, appendChild(b) { els[b.textContent] = b; }, value: 'text' });
  const c = vm.createContext(Object.assign({}, ctx, { document: { createElement: mk }, $: k => els[k] || (els[k] = mk()), openModal: () => ({ el: {}, gone: false, close() { this.gone = true; } }), doneFollowup: async id => { X.done.push(id); if (X.doneFail) throw new Error('nope'); },
    fn: async (name, b) => { LOG.fn.push([name, b]); return b.preview ? { to: 'a@example.com', subject: 's', body: 'b', missing: [] } : { ok: true }; } }));
  vm.runInContext(line(src, 'const FU_NTH') + '\n' + lift(src, 'emailFollowup'), c);
  await c.emailFollowup({ id: 's1', email: 'a@example.com' }, fu({ id: 'F3', step: 3 })); await els['Send email'].onclick();
  const b = LOG.fn.map(x => x[1]).filter(x => !x.quota); assert.equal(b.length, 2); b.forEach(x => { assert.equal(x.followup_id, 'F3'); assert.equal(x.step, 3); assert.equal(x.student_id, 's1'); });
  assert.deepEqual(X.done, ['F3']); assert.equal(LOG.sel.length, 0, 'it does not look for "some open step 3"');
  X.doneFail = true; await c.emailFollowup({ id: 's1', email: 'a@example.com' }, fu({ id: 'F4', step: 4 })); await els['Send email'].onclick(); X.doneFail = false; assert.deepEqual(LOG.err, ['nope'], 'a failure is shown as an error, not a toast');
  assert.ok(src.includes("emailFollowup(s, c.followups.find(f => f.id === ds.id))"));
});
await T('the Conversion report leaves out the steps the database closed, the same three the history folds', () => {
  const f = /encodeURIComponent\('(\(done_by\.is\.null,[^']+)'\)/.exec(rep)[1]; assert.equal(f, '(done_by.is.null,done_by.not.in.("Nex (new enrolment date)","Nex (class booked)","Nex (enrolment removed)","Nex (class visitor)"))');
  assert.deepEqual([...f.matchAll(/"([^"]+)"/g)].map(m => m[1]), Object.keys(R('FU_AUTO')));
  const sql = fs.readFileSync('scripts/sql/followup-per-enrolment.sql', 'utf8') + fs.readFileSync('scripts/sql/class-visitor.sql', 'utf8'); Object.keys(R('FU_AUTO')).forEach(k => assert.ok(sql.includes("'" + k + "'"), k));
});

/* the edge function */
const edge = fs.readFileSync('scripts/edge/nex-send-followup.ts', 'utf8');
await T('the email function reads followup_id as the caller, before anything is built, and ticks only that one', () => {
  const chk = between(edge, 'const followupId =', '// everything below is independent'); assert.match(chk, /rest\(`nex_followups\?id=eq\.\$\{followupId\}[^`]*`, jwt\)/); assert.ok(!/true\)\)\[0\]/.test(chk), 'not with the service key');
  assert.ok(edge.indexOf('yatraLockOk(jwt)))') < edge.indexOf('const followupId ='), 'after the opening-hours lock'); assert.ok(edge.includes('&done_at=is.null&id=eq.${tickId}`, jwt, {')); assert.ok(edge.includes('&order=cycle.desc&limit=1`, jwt)'));
});
if (mod.stripTypeScriptTypes) await T('the email function: a follow-up of someone else, another step, another kind, unreadable or done is refused and nothing is sent; the right one is sent and ticked; without an id only the newest set is ticked', async () => {
  const tpl = mod.stripTypeScriptTypes(fs.readFileSync('scripts/edge/email-template.ts', 'utf8')).replace(/^export \{.*$/m, '').replace(/^export /gm, '');   /* the shared email wording code it imports */
  const js = tpl + mod.stripTypeScriptTypes(edge).replace(/^import .*$/gm, '').replace(/^export /gm, ''), S = '11111111-1111-4111-8111-111111111111', F = '22222222-2222-4222-8222-222222222222'; let row, calls, handler;
  const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s });
  const fetchStub = async (u, o = {}) => {
    calls.push([o.method || 'GET', String(u), (o.headers || {}).Authorization]); u = String(u);
    if (u === 'https://mail.test/') return J({ ok: true, remaining: 9 }); if (u.includes('yatra_lock_ok') || u.includes('nex_can_act')) return J(true); if (u.includes('current_staff_name')) return J('Test Staff'); if (u.includes('staff_sign_name')) return J('T. Staff');
    if (u.includes('nex_followups?id=')) return J(row ? [row] : []); if (u.includes('nex_followups?')) return J([{ id: F }]); if (u.includes('nex_students?')) return J([{ id: S, first_name: 'Test', email: 'a@example.com' }]); return J([]);
  };
  new Function('serve', 'Deno', 'fetch', js)(h => { handler = h; }, { env: { get: k => ({ SUPABASE_URL: 'https://db.test', NEX_MAIL_URL: 'https://mail.test/', NEX_MAIL_KEY: 'k', SUPABASE_ANON_KEY: 'a', SUPABASE_SERVICE_ROLE_KEY: 'svc' }[k]) } }, fetchStub);
  const jwt = 'x.' + Buffer.from(JSON.stringify({ role: 'authenticated', sub: 'u', exp: Date.now() / 1000 + 600 })).toString('base64') + '.x';
  const send = async (body, r) => { row = r; calls = []; const x = await handler(new Request('https://f.test', { method: 'POST', headers: { Authorization: 'Bearer ' + jwt }, body: JSON.stringify(Object.assign({ student_id: S, step: 2 }, body)) })); return [x.status, await x.json()]; };
  const good = { id: F, student_id: S, step: 2, kind: 'lead_cycle', done_at: null }, mailed = () => calls.some(c => c[1] === 'https://mail.test/');
  for (const [r, st] of [[null, 400], [{ ...good, student_id: F }, 400], [{ ...good, step: 1 }, 400], [{ ...good, kind: 'class_followup' }, 400], [{ ...good, done_at: 'x' }, 409]]) for (const preview of [true, false]) { const [s, j] = await send({ followup_id: F, preview }, r); assert.equal(s, st); assert.ok(j.message); assert.equal(mailed(), false); }
  assert.equal((await send({ followup_id: 'x&id=neq.y' }, good))[0], 400); assert.equal(calls.some(c => c[1].includes('nex_followups')), false, 'a bad id never reaches the database');
  let [s, j] = await send({ followup_id: F }, good); assert.equal(s, 200); assert.equal(j.ticked, true); assert.equal(mailed(), true);
  assert.ok(calls.filter(c => c[1].includes('nex_followups')).every(c => c[2] === 'Bearer ' + jwt), 'always the caller\'s own token'); assert.ok(calls.find(c => c[0] === 'PATCH')[1].endsWith('&done_at=is.null&id=eq.' + F));
  [s, j] = await send({}, null); assert.equal(s, 200); assert.equal(j.ticked, true); assert.ok(calls.some(c => c[0] === 'GET' && c[1].endsWith('&order=cycle.desc&limit=1'))); assert.ok(calls.find(c => c[0] === 'PATCH')[1].endsWith('&step=eq.2&done_at=is.null&id=eq.' + F), 'only the newest set');
});
else console.log('--  skipped: running the email function needs Node 22.13 or later');
await T('Conversion report, returning students: an earlier course and $200 paid before; not a new person, an unpaid lead, or two courses added together', () => {
  const E2 = (id, s, q, on) => ({ id, student_id: s, qualification_id: q, enrolled_on: on, created_at: '2026-12-10T00:00:00Z' }), P2 = (s, e, amount, on) => ({ student_id: s, enrolment_id: e, amount, paid_on: on, verify_status: 'confirmed' });
  const inR = [E2('a2', 'a', 'fa', '2026-12-10'), E2('b2', 'b', 'c3', '2026-12-10'), E2('c1', 'c', 'c3', '2026-12-10'), E2('d2', 'd', 'fa', '2026-12-10'), E2('e1', 'e', 'c3', '2026-12-10'), E2('e2', 'e', 'fa', '2026-12-10'), E2('g2', 'g', 'fa', null)];
  const all = inR.concat([E2('a1', 'a', 'c3', '2026-01-05'), E2('b1', 'b', 'fa', '2026-01-05'), E2('d1', 'd', 'c3', '2026-01-05'), E2('g1', 'g', 'c3', '2026-01-05')]);
  const pays = [P2('a', 'a1', 1300, '2026-01-06'), P2('a', 'a2', 125, '2026-12-11'), P2('b', 'b1', 200, '2026-01-06'), P2('b', null, 199, '2026-12-10'), P2('c', 'c1', 1300, '2026-12-01'), P2('d', 'd1', 199.99, '2026-01-06'), P2('e', 'e1', 1300, '2026-12-10'), P2('g', null, 1300, '2026-01-06')];
  assert.deepEqual(plain(R('crReturning')(inR, all, pays)), { n: 3, paid: 1, open: 2, courses: [{ id: 'fa', n: 2 }, { id: 'c3', n: 1 }] });
  pays.push(P2('b', 'b2', 1, '2026-12-12')); assert.equal(R('crReturning')(inR, all, pays).paid, 2, 'the $200 for a Cert III is reached');
  assert.deepEqual(plain(R('crReturning')([], [], [])), { n: 0, paid: 0, open: 0, courses: [] });
});
await T('the page version moved on', () => { assert.ok(Number(/nex\.html\?v=(\d+)/.exec(fs.readFileSync('index.html', 'utf8'))[1]) >= 289); });
console.log('\ntest-followups: all ' + n + ' tests passed');
