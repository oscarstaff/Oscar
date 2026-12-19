// Tests: Placement > Ready (pipeline/pl-readyq.js). A table, one row per student: who is left out, the row itself, the filter pills,
// the payment cell, logging a Placement call (nex_log_call, stubbed) and editing the placement note (ppSave, stubbed).
// Pure functions with stubbed helpers, no network, no browser.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const src = fs.readFileSync('pipeline/pl-readyq.js', 'utf8'), bt = fs.readFileSync('pipeline/pl-batches.js', 'utf8'), core = fs.readFileSync('pipeline/pl-core.js', 'utf8'), calls = fs.readFileSync('pipeline/pl-calls.js', 'utf8');
function lift(s, name) {
  const a = s.includes('async function ' + name + '(') ? 'async function ' : 'function ', start = s.indexOf(a + name + '(');
  assert.ok(start >= 0, name + ' not found');
  let depth = 0, end = -1;
  for (let j = s.indexOf('{', start); j < s.length; j++) { if (s[j] === '{') depth++; else if (s[j] === '}' && --depth === 0) { end = j + 1; break; } }
  return s.slice(start, end);
}
const line = (s, start) => { const i = s.indexOf(start); assert.ok(i >= 0, start + ' not found'); return s.slice(i, s.indexOf('\n', i)).replace(/^const |^let /, 'var '); };
const ctx = { Array, Set, Map, String, Number, Math, Date, Object, Promise, Error, JSON, console };
vm.createContext(ctx);
vm.runInContext([
  'var BT_WAIT_DAYS = 21; var BT_SHIFTS = [["am","AM"],["pm","PM"],["night","Night"]]; var PS = { plc: true };',
  'function esc(v){ return String(v == null ? "" : v).replace(/[&<>"\']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", \'"\': "&quot;", "\'": "&#39;" }[c])); }',
  'function fmtDate(d){ return d ? "D:" + d : ""; } function btShort(d){ return "S:" + d; }',
  'function money(n){ return "$" + Number(n).toLocaleString("en-AU"); }',
  'function ico(n){ return "<i>" + n + "</i>"; } function qualName(id){ return id ? "Q:" + id : ""; } function fullName(s){ return [s.first_name, s.last_name].filter(Boolean).join(" ") || "(no name)"; }',
  'function statusLabel(c,k){ return "Yes"; } function psReady(){ return Promise.resolve(true); }',
  'var ENR = {}; function selAll(t, q){ return Promise.resolve(Object.keys(ENR).filter(id => q.includes(id)).map(id => ({ id, placement_status: ENR[id] }))); }',
  'function inList(ids){ return "(" + ids.join(",") + ")"; }',
  /* the dialog, the gate, the RPC, toasts and saves are recorded, never sent */
  'var LOG = { api: [], toast: [], save: [], modal: null, modals: 0 }, GATE = { ok: true }, API_FAIL = null, SAVE_FAIL = null;',
  'function openModal(opt){ LOG.modals++; const m = { el: {}, gone: false, opt, close(){ if (m.gone) return; m.gone = true; if (opt.onClose) opt.onClose(); } }; LOG.modal = m; return m; }',
  'function fieldHtml(f, p){ return "<field " + p + "_" + f.k + ">"; } var FORMV = {}; function readFields(fields, root, p){ return Object.assign({}, FORMV); }',
  'function callGate(){ return Promise.resolve(GATE); }',
  'async function api(path, opt){ if (API_FAIL) throw new Error(API_FAIL); LOG.api.push({ path, body: opt.body }); return { json: async () => ({}) }; }',
  'function toast(msg, bad){ LOG.toast.push([msg, !!bad]); }',
  'async function ppSave(id, patch){ if (SAVE_FAIL) throw new Error(SAVE_FAIL); LOG.save.push([id, patch]); return Object.assign({ student_id: id }, patch); }',
  /* a tiny stand-in for a table cell: $ finds the editor parts once the cell holds the editor */
  'function $(sel, root){ return root && root._find ? root._find(sel) : null; }',
  lift(bt, 'btAddDays'), lift(core, 'psPlcOf'), lift(calls, 'callWords'), line(calls, 'const CL_DAYS'),
  'async function psChunks(ids, fn){ return [].concat(...(await Promise.all([fn(ids)]))); }',
  line(src, 'const PP_STATES'), line(src, 'const PP_READY'), line(src, 'const PP_ENDED'), lift(src, 'ppReadyLabel'), lift(src, 'ppShiftText'),
  line(src, 'const RD = '), line(src, 'const RD_STAGES_OFF'), line(src, 'const RD_PILLS'), line(src, 'const RD_READY_TONE'), line(src, 'let PL_MIN'), line(src, 'let RD_DOCS'), line(src, 'let RD_CALLING'),
  lift(src, 'rdWaitOf'), lift(src, 'rdPaid'), lift(src, 'rdMissing'), lift(src, 'rdFlagged'), lift(src, 'rdPillHas'), lift(src, 'rdHay'), lift(src, 'rdFilter'), lift(src, 'rdSort'),
  lift(src, 'rdOnePerStudent'), lift(src, 'rdByPlacementStatus'), lift(src, 'rdAsked'), lift(src, 'rdNoteCell'), lift(src, 'rdRow'),
  lift(src, 'rdCallBody'), lift(src, 'rdLogCall'), lift(src, 'rdNoteEdit')
].join('\n'), ctx);
const R = s => vm.runInContext(s, ctx);
const plain = v => JSON.parse(JSON.stringify(v));   /* objects made inside the sandbox, compared as plain data */
let n = 0; const ok = async (name, f) => { await f(); n++; console.log('ok  ' + name); };
const row = o => Object.assign({ enrolment_id: 'e1', student_id: 's1', first_name: 'Ana', last_name: 'Lee', qualification_id: 'q', placement_docs_missing: 0, docs_complete_on: '2026-11-20', paid_total: 600, fee: 1300, paid_ok: true, calls: 0, pref_shifts: [], availability: 'regular' }, o);
const T = '2026-12-19';
const cells = h => (h.match(/<td\b[^>]*>/g) || []);
const reset = () => R('LOG = { api: [], toast: [], save: [], modal: null, modals: 0 }; GATE = { ok: true }; API_FAIL = null; SAVE_FAIL = null; RD_CALLING = false; RD.view = "ready"; RD.q = ""; RD.pill = "all"; FORMV = {}');

/* ---------- who is listed (kept from the card version) ---------- */
await ok('the enrolment stage hold is left out with the ended stages', () => {
  assert.equal(R('RD_STAGES_OFF'), 'blended,certificate_issued,not_interested,issue,hold');
});
await ok('one row per student: the enrolment with fewer documents missing, then the older complete date, and the count of enrolments', () => {
  const out = R('rdOnePerStudent')([row({ enrolment_id: 'a', placement_docs_missing: 3, docs_complete_on: null }), row({ enrolment_id: 'b', docs_complete_on: '2026-11-25' }), row({ enrolment_id: 'c', docs_complete_on: '2026-11-21' }), row({ student_id: 's2', enrolment_id: 'd' })]);
  assert.equal(out.length, 2);
  const a = out.find(r => r.student_id === 's1');
  assert.equal(a.enrolment_id, 'c'); assert.equal(a.n_enr, 3);
  assert.equal(out.find(r => r.student_id === 's2').n_enr, 1);
  reset(); assert.match(R('rdRow')(a, T), /3 enrolments/); assert.doesNotMatch(R('rdRow')(out.find(r => r.student_id === 's2'), T), /enrolments/);
});
await ok('Ready to place leaves out Not decided, No and Done and keeps Yes and blank', async () => {
  R('ENR = { y: "plc_interested", b: null, n: "confirmed_no_plc", d: "plc_done", u: "plc_nyc" }');
  const rows = ['y', 'b', 'n', 'd', 'u'].map(id => row({ enrolment_id: id, student_id: id }));
  assert.deepEqual((await R('rdByPlacementStatus')(rows, false)).map(r => r.enrolment_id), ['y', 'b']);
});
await ok('Collecting docs keeps only Placement status Yes', async () => {
  const rows = ['y', 'b', 'n', 'd', 'u'].map(id => row({ enrolment_id: id, student_id: id }));
  assert.deepEqual((await R('rdByPlacementStatus')(rows, true)).map(r => r.enrolment_id), ['y']);
});
await ok('before placement_status exists nothing is filtered by it', async () => {
  R('PS.plc = false'); const rows = [row({ enrolment_id: 'n' })];
  assert.equal((await R('rdByPlacementStatus')(rows, true)).length, 1); R('PS.plc = true');
});
await ok('waiting: green from 3 weeks (day 21 counts), amber before with the day they can go', () => {
  const w = R('rdWaitOf')(row({ docs_complete_on: '2026-11-17' }), T);
  assert.equal(w.k, 'over'); assert.equal(w.days, 32);
  assert.equal(R('rdWaitOf')(row({ docs_complete_on: '2026-11-28' }), T).k, 'over');   /* day 21 exactly */
  assert.equal(R('rdWaitOf')(row({ docs_complete_on: '2026-11-29' }), T).k, 'under');  /* day 20 */
  const u = R('rdWaitOf')(row({ docs_complete_on: '2026-12-10' }), T);
  assert.equal(u.k, 'under'); assert.equal(u.due, '2026-12-31'); assert.equal(u.days, 9);
});
await ok('sort: paid enough first, then can go now, then readiness, then longest waiting', () => {
  const out = R('rdSort')([row({ student_id: 'late', docs_complete_on: '2026-12-10' }), row({ student_id: 'unpaid', paid_ok: false, docs_complete_on: '2026-11-01' }), row({ student_id: 'old', docs_complete_on: '2026-11-01' }), row({ student_id: 'des', docs_complete_on: '2026-11-25', readiness: 'desperate' })], T);
  assert.deepEqual(out.map(r => r.student_id), ['des', 'old', 'late', 'unpaid']);
});

/* ---------- the row ---------- */
await ok('a row is a <tr> with nine cells; every cell but Actions has a phone label, in the agreed order', () => {
  reset();
  const h = R('rdRow')(row({}), T);
  assert.match(h, /^<tr class="rd-tr[^"]*" data-rq="s1">/); assert.match(h, /<\/tr>$/);
  const c = cells(h); assert.equal(c.length, 9);
  assert.deepEqual(c.map(t => (t.match(/data-l="([^"]*)"/) || [])[1] || null), ['Student', 'Documents', 'State & area', 'Shift', 'Readiness', 'Payment', 'Calls', 'Notes', null]);
  assert.doesNotMatch(h, /nx-bcard|nx-rdcard/);
});
await ok('Ready view: green edge and Complete + 3w+ once waited; amber edge and From <day> before; date in muted below', () => {
  reset();
  const over = R('rdRow')(row({ docs_complete_on: '2026-11-28' }), T), under = R('rdRow')(row({ docs_complete_on: '2026-12-10' }), T);
  assert.match(over, /class="rd-tr rd-over"/); assert.match(over, /nx-pill ok">Complete</); assert.match(over, />3w\+</); assert.match(over, /rd-sub">D:2026-11-28</);
  assert.match(under, /class="rd-tr rd-under"/); assert.match(under, /nx-pill warn"[^>]*>From S:2026-12-31</); assert.doesNotMatch(under, /3w\+/);
});
await ok('Collecting view: no row edge, "N of M in" and what is still needed (full list in the title)', () => {
  reset(); R('RD.view = "collect"; RD_DOCS = 9');
  const h = R('rdRow')(row({ placement_docs_missing: 2, placement_docs_missing_names: 'Police check, NDIS', docs_complete_on: null }), T);
  assert.match(h, /class="rd-tr" /); assert.doesNotMatch(h, /rd-over|rd-under/);
  assert.match(h, /nx-pill warn">7 of 9 in</); assert.match(h, /title="Still needed: Police check, NDIS">Police check, NDIS</);
  R('RD.view = "ready"');
});
await ok('student cell: name link to the record (opens the Placement tab), E and IR badges with their notes, course below', () => {
  reset();
  const h = R('rdRow')(row({ english_check: 'flagged', english_note: 'shy on the phone', availability: 'irregular', availability_note: 'Tue to Thu', pref_shifts: ['am'] }), T);
  assert.match(h, /<a href="#\/students\/s1" data-ppgo="1"><b>Ana Lee<\/b><\/a>/);
  assert.match(h, /class="rd-flag bad" role="img" title="English to be assessed: shy on the phone" aria-label="English to be assessed: shy on the phone">E</);
  assert.match(h, /class="rd-flag warn" role="img" title="Irregular availability: Tue to Thu"[^>]*>IR</);
  assert.match(h, /rd-course">Q:q</);
  assert.match(h, /rd-shift">AM \+ Irregular</);   /* irregular shows as the IR badge and in the Shift */
  assert.doesNotMatch(R('rdRow')(row({}), T), /rd-flag/);
});
await ok('empty profile: "—" for State & area and Readiness, "Not noted" (muted) for Shift; state pill with area below', () => {
  reset();
  const h = R('rdRow')(row({}), T);
  assert.equal((h.match(/rd-dash/g) || []).length, 2); assert.match(h, /<span class="rd-none">Not noted<\/span>/);
  const f = R('rdRow')(row({ state: 'NSW', interest_area: 'Strathfield', pref_shifts: ['pm'] }), T);
  assert.match(f, /nx-pill rd-state">NSW</); assert.match(f, /rd-sub">Strathfield</); assert.match(f, /rd-shift">PM</);
});
await ok('readiness tones: Desperate - LL bad, Desperate warn, Can go ok, Can\'t go neutral', () => {
  reset();
  const t = k => (R('rdRow')(row({ readiness: k }), T).match(/<td data-l="Readiness"><span class="([^"]*)">/) || [])[1];
  assert.equal(t('desperate_ll'), 'nx-pill bad'); assert.equal(t('desperate'), 'nx-pill warn'); assert.equal(t('can_go'), 'nx-pill ok'); assert.equal(t('cant_go'), 'nx-pill');
});
await ok('calls: count (muted at 0) and a "+" named for the student', () => {
  reset();
  const z = R('rdRow')(row({}), T), two = R('rdRow')(row({ calls: 2 }), T);
  assert.match(z, /<span class="rd-n zero">0<\/span>/); assert.match(two, /<span class="rd-n">2<\/span>/);
  assert.match(z, /data-call="s1"[^>]*aria-label="Log a placement call for Ana Lee"/);
});
await ok('notes: "+ Note" when empty, the note when set, "Asked for" read-only above; Hold button', () => {
  reset();
  assert.match(R('rdRow')(row({}), T), /class="rd-addnote" data-note="s1"[^>]*>\+ Note</);
  const h = R('rdRow')(row({ placement_note: 'Prefers Ryde', want_start: '2027-01-04', want_facility_text: 'Ryde Gardens' }), T);
  assert.match(h, /class="rd-note" data-note="s1"[^>]*>Prefers Ryde</); assert.match(h, /rd-asked"[^>]*>Asked for D:2027-01-04, Ryde Gardens</);
  assert.match(h, /data-hold="s1">Hold</);
});

/* ---------- payment ---------- */
await ok('payment: bold paid, muted "of fee", thin bar; green in full, accent part, red under the minimum with what is needed', () => {
  R('PL_MIN = 500');
  const full = R('rdPaid')(row({ paid_total: 1300, fee: 1300 }));
  assert.match(full, /rd-pay full/); assert.match(full, /<b>\$1,300<\/b><span>paid in full<\/span>/); assert.match(full, /width:100%/);
  const part = R('rdPaid')(row({ paid_total: 650, fee: 1300 }));
  assert.match(part, /rd-pay part/); assert.match(part, /<b>\$650<\/b><span>of \$1,300<\/span>/); assert.match(part, /width:50%/); assert.doesNotMatch(part, /Needs/);
  const low = R('rdPaid')(row({ paid_total: 300, paid_ok: false }));
  assert.match(low, /rd-pay low/); assert.match(low, /Needs \$200 more/);
  assert.match(R('rdPaid')(row({ paid_total: 2000, fee: 1300 })), /width:100%/);   /* capped */
  const nofee = R('rdPaid')(row({ paid_total: 700, fee: 0 }));
  assert.match(nofee, /<b>\$700<\/b><span>paid<\/span>/); assert.doesNotMatch(nofee, /rd-bar/);
  assert.doesNotMatch(R('rdPaid')(row({ paid_total: 700, fee: null })), /rd-bar/);
});

/* ---------- pills and search ---------- */
await ok('pills: 3+ weeks only on Ready; Flagged = English flagged or irregular; Missing info as agreed', () => {
  reset();
  const has = (r, p) => R('rdPillHas')(row(r), p, T);
  assert.equal(has({ docs_complete_on: '2026-11-01' }, 'priority'), true); assert.equal(has({ docs_complete_on: '2026-12-10' }, 'priority'), false);
  R('RD.view = "collect"'); assert.equal(has({ docs_complete_on: '2026-11-01' }, 'priority'), false); R('RD.view = "ready"');
  assert.equal(has({ english_check: 'flagged' }, 'flagged'), true); assert.equal(has({ availability: 'irregular' }, 'flagged'), true); assert.equal(has({ english_check: 'assessed' }, 'flagged'), false);
  assert.equal(has({ state: 'NSW', readiness: 'can_go', pref_shifts: ['am'] }, 'missing'), false);
  assert.equal(has({ interest_area: 'Ryde', readiness: 'can_go', pref_shifts: ['am'] }, 'missing'), false);   /* an area without a state is enough */
  assert.equal(has({ readiness: 'can_go', pref_shifts: ['am'] }, 'missing'), true);                           /* no state, no area */
  assert.equal(has({ state: 'NSW', pref_shifts: ['am'] }, 'missing'), true);                                 /* no readiness */
  assert.equal(has({ state: 'NSW', readiness: 'can_go' }, 'missing'), true);                                 /* no shift, regular */
  assert.equal(has({ state: 'NSW', readiness: 'can_go', availability: 'irregular' }, 'missing'), false);     /* irregular counts as a shift answer */
  assert.equal(has({}, 'all'), true);
});
await ok('search covers name, course, state, area, suburb, postcode, shift, readiness and the note; it combines with the pill', () => {
  reset();
  const rows = [row({ student_id: 'a', state: 'QLD', interest_area: 'Logan', placement_note: 'call after 3', readiness: 'desperate_ll', pref_shifts: ['night'] }),
    row({ student_id: 'b', first_name: 'Bo', suburb: 'Kogarah', postcode: '2217', english_check: 'flagged' })];
  const find = q => { R('RD.q = ' + JSON.stringify(q)); return R('rdFilter')(rows, T).map(r => r.student_id); };
  assert.deepEqual(find('qld'), ['a']); assert.deepEqual(find('logan'), ['a']); assert.deepEqual(find('after 3'), ['a']); assert.deepEqual(find('desperate - ll'), ['a']);
  assert.deepEqual(find('night'), ['a']); assert.deepEqual(find('kogarah'), ['b']); assert.deepEqual(find('2217'), ['b']); assert.deepEqual(find('bo lee'), ['b']); assert.deepEqual(find('q:q'), ['a', 'b']);
  R('RD.pill = "flagged"'); assert.deepEqual(find(''), ['b']); assert.deepEqual(find('qld'), []);
  reset();
});

/* ---------- "+": log a Placement call ---------- */
await ok('the call goes to nex_log_call with exactly the agreed arguments (Placement, the student, no phone, no lead)', () => {
  const b = R('rdCallBody')(row({}), { reason: 'Asked about dates', direction: 'out', note: null });
  assert.deepEqual(plain(b), { p_name: 'Ana Lee', p_phone: null, p_reason: 'Asked about dates', p_note: null, p_direction: 'out', p_for_team: 'Placement', p_callback: false,
    p_plc_offered: false, p_plc_remarks: null, p_student: 's1', p_email: null, p_make_lead: false });
  const long = R('rdCallBody')(row({}), { reason: 'one two three four five six seven eight nine ten', direction: 'in', note: 'left a message' });
  assert.equal(long.p_reason, 'one two three four five six seven eight'); assert.equal(long.p_note, 'nine ten · left a message'); assert.equal(long.p_direction, 'in');
  assert.equal(R('rdCallBody')(row({}), { reason: 'x', direction: 'sideways' }).p_direction, 'out');
});
await ok('"+" logs one call: one dialog even on a double press, one RPC, the count goes up, a toast names the student', async () => {
  reset();
  const r = row({ calls: 1 }); let done = 0;
  const m = R('rdLogCall')(r, () => done++);
  assert.ok(m); assert.equal(R('rdLogCall')(r, () => done++), null); assert.equal(R('LOG.modals'), 1);   /* the second press does nothing */
  assert.match(m.opt.title, /Log a placement call: Ana Lee/);
  R('FORMV = { reason: "Checked shift", direction: "out", note: null }');
  await m.opt.buttons[1].run(m);
  const api = R('LOG.api'); assert.equal(api.length, 1); assert.equal(api[0].path, 'rpc/nex_log_call');
  assert.equal(api[0].body.p_for_team, 'Placement'); assert.equal(api[0].body.p_student, 's1'); assert.equal(api[0].body.p_phone, null); assert.equal(api[0].body.p_make_lead, false);
  assert.equal(r.calls, 2); assert.equal(done, 1); assert.deepEqual(plain(R('LOG.toast')[0]), ['Placement call logged for Ana Lee', false]);
  m.close(); assert.ok(R('rdLogCall')(r, () => {}), 'a new dialog opens once the first has closed');
});
await ok('outside hours or not clocked in: no call, the reason is shown; an RPC error changes nothing', async () => {
  reset();
  const r = row({ calls: 0 });
  let m = R('rdLogCall')(r);
  R('GATE = { ok: false, why: "Clock in on Nexus first, then you can log calls here." }; FORMV = { reason: "x", direction: "out" }');
  assert.equal(await m.opt.buttons[1].run(m), false);   /* the dialog stays open with the reason in its box (shown once) */
  assert.equal(R('LOG.api').length, 0); assert.equal(r.calls, 0); m.close();
  R('GATE = { ok: true, admin: true }; API_FAIL = "Name is required"');
  m = R('rdLogCall')(r);
  await assert.rejects(m.opt.buttons[1].run(m), /Name is required/);
  assert.equal(r.calls, 0); assert.equal(R('LOG.toast').length, 0); m.close();
});

/* ---------- the note, edited in its cell ---------- */
function fakeCell() {
  const mk = () => ({ disabled: false, classList: { add() {}, remove() {} }, focus() {}, onclick: null });
  const ta = { value: '', focus() {}, setSelectionRange() {}, kd: null, addEventListener(k, f) { if (k === 'keydown') this.kd = f; } };
  return { innerHTML: '', sv: mk(), cn: mk(), ta, note: mk(),
    querySelector(s) { return s === '.rd-noteed' && /rd-noteed/.test(this.innerHTML) ? {} : null; },
    _find(s) { if (/rd-noteed/.test(this.innerHTML)) { if (s === 'textarea') return ta; if (s === '[data-nsave]') return this.sv; if (s === '[data-ncancel]') return this.cn; } if (s === '[data-note]') return this.note; return null; } };
}
const key = (td, k, shift) => { let stopped = false; td.ta.kd({ key: k, shiftKey: !!shift, isComposing: false, preventDefault() {}, stopPropagation() { stopped = true; } }); return stopped; };
const tick = () => new Promise(r => setTimeout(r, 0));
await ok('note: Enter saves (trimmed) to the profile and shows it; Shift+Enter does not save', async () => {
  reset();
  const r = row({ placement_note: 'old' }), td = fakeCell();
  R('rdNoteEdit')(r, td);
  assert.match(td.innerHTML, /rd-noteed/); assert.match(td.innerHTML, />old<\/textarea>/);
  assert.equal(R('rdNoteEdit')(r, td), null);   /* one editor per cell */
  td.ta.value = '  call Monday  ';
  key(td, 'Enter', true); await tick(); assert.equal(R('LOG.save').length, 0);
  key(td, 'Enter'); await tick();
  assert.deepEqual(plain(R('LOG.save')), [['s1', { placement_note: 'call Monday' }]]);
  assert.equal(r.placement_note, 'call Monday'); assert.match(td.innerHTML, /class="rd-note"[^>]*>call Monday</); assert.deepEqual(plain(R('LOG.toast')[0]), ['Note saved for Ana Lee', false]);
});
await ok('note: empty saves null; Escape and Cancel leave it as it was', async () => {
  reset();
  const r = row({ placement_note: 'keep me' }), td = fakeCell();
  R('rdNoteEdit')(r, td); td.ta.value = 'changed'; assert.equal(key(td, 'Escape'), true);
  assert.equal(R('LOG.save').length, 0); assert.equal(r.placement_note, 'keep me'); assert.match(td.innerHTML, />keep me</);
  R('rdNoteEdit')(r, td); td.ta.value = 'changed'; td.cn.onclick(); assert.equal(R('LOG.save').length, 0); assert.match(td.innerHTML, />keep me</);
  R('rdNoteEdit')(r, td); td.ta.value = '   '; await td.sv.onclick();
  assert.deepEqual(plain(R('LOG.save')), [['s1', { placement_note: null }]]); assert.equal(r.placement_note, null); assert.match(td.innerHTML, /\+ Note/);
});
await ok('note: a failed save shows the error and keeps the typed text in the editor', async () => {
  reset(); R('SAVE_FAIL = "You don\'t have permission to do that."');
  const r = row({ placement_note: 'old' }), td = fakeCell();
  R('rdNoteEdit')(r, td); td.ta.value = 'new text';
  await td.sv.onclick();
  assert.deepEqual(plain(R('LOG.toast')[0]), ["You don't have permission to do that.", true]);
  assert.equal(r.placement_note, 'old'); assert.equal(td.ta.value, 'new text'); assert.match(td.innerHTML, /rd-noteed/); assert.equal(td.sv.disabled, false);
});

/* ---------- escaping ---------- */
await ok('names, flag notes, state, area, request, note and missing documents are escaped', () => {
  reset();
  const evil = '"><img src=x onerror=alert(1)>';
  const h = R('rdRow')(row({ first_name: evil, english_check: 'flagged', english_note: evil, availability: 'irregular', availability_note: evil, state: evil, interest_area: evil, placement_note: evil, want_facility_text: evil, want_note: evil }), T);
  assert.doesNotMatch(h, /<img/);
  R('RD.view = "collect"; RD_DOCS = 3');
  assert.doesNotMatch(R('rdRow')(row({ placement_docs_missing: 1, placement_docs_missing_names: evil, docs_complete_on: null }), T), /<img/);
  const td = fakeCell(); R('rdNoteEdit')(row({ placement_note: '</textarea><script>x</script>' }), td); assert.doesNotMatch(td.innerHTML, /<script>|<\/textarea><script/);
  reset();
});
console.log(n + ' passed');
