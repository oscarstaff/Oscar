// Tests: a document on the student page is Missing, Received or Problem (scripts/sql/document-states.sql).
// The real pipeline/pl-core.js and pl-students.js run in a sandbox; every call to the server is stubbed. Made-up names only.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const read = p => fs.readFileSync(p, 'utf8');
const core = read('pipeline/pl-core.js'), stu = read('pipeline/pl-students.js'), readyq = read('pipeline/pl-readyq.js'), live = read('pipeline/pl-live.js'), sql = read('scripts/sql/document-states.sql');
function lift(src, name) {
  const at = ['async function ', 'function '].map(k => src.indexOf(k + name + '(')).find(i => i >= 0); assert.ok(at >= 0, name + ' not found');
  let depth = 0; for (let j = src.indexOf('{', src.indexOf(')', at)); j < src.length; j++) { if (src[j] === '{') depth++; else if (src[j] === '}' && --depth === 0) return src.slice(at, j + 1); }
}
const between = (src, a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return src.slice(i, j); };
const line = (src, a) => between(src, a, '\n');
const T = [
  { id: 'c1', group_key: 'care', name: 'Passport' }, { id: 'c2', group_key: 'care', name: 'Enrolment form' }, { id: 'c3', group_key: 'care', name: 'Payslips', only_if: 'care_work' },
  { id: 'p1', group_key: 'placement', name: 'passport ' }, { id: 'p2', group_key: 'placement', name: 'Police check <new>' }
];
function world(o) {
  o = Object.assign({ ready: true, viewOnly: false, yes: true }, o);
  const W = { log: [], modal: null, btns: [], draws: 0, reply: null, fail: null };
  const g = {
    console, Date, Promise, setTimeout, document: { activeElement: null, body: {} }, ME: { name: 'Alex Example', viewOnly: o.viewOnly }, REF: { docTypes: T, quals: [{ id: 'q', doc_group: 'care' }] }, CW: { ready: true, p: null, at: 0 },
    VIEW_ONLY_MSG: 'view only', LOCK: { vo: 'view only' }, ico: n => '[' + n + ']', esc: s => String(s == null ? '' : s).replace(/[&<>"]/g, x => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[x])),
    fmtDate: d => String(d).slice(0, 10), fmtDT: d => String(d), plcOff: s => s === 'no', statusLabel: (a, b) => b, section: (t, i) => '#' + t + '#' + i, cwKey: () => '', CARE_WORK: [],
    lockIf: (ok, r) => ok ? '' : ' aria-disabled="true" data-lock="' + r + '"', lockLabel: (ok, l, r) => g.esc(ok ? l : l + ' (' + r + ')'),
    confirmBox: async (t, m, y) => { W.log.push('ask ' + t + ' | ' + m + ' | ' + y); return o.yes; }, showError: e => { W.log.push('error ' + e.message); },
    toast: m => { W.log.push('toast ' + m); }, clearErr() {}, fieldError: (f, m) => Object.assign(new Error(m), { field: f }),
    openModal: x => { W.modal = x; W.note = { value: (/<textarea[^>]*>([^]*?)<\/textarea>/.exec(x.body) || [])[1], focus() {} }; W.picks = [...x.body.matchAll(/data-docreason="([^"]+)"/g)].map(m => ({ dataset: { docreason: m[1] } })); return { el: 'modal' }; },
    $: () => W.note, $$: q => /docreason/.test(q) ? W.picks : W.btns,
    api: async (p, x) => { W.log.push('call ' + p + ' ' + JSON.stringify(x.body)); W.during = W.btns.map(b => b.disabled); if (W.fail) throw W.fail; return { json: async () => W.reply }; },
    sel: async t => { if (W.probe) throw W.probe; return (W.db && W.db[t]) || []; }
  };
  g.usiSay = v => ({ v: String(v || ''), ok: v ? v === 'GOODUSI' : null, say: 'x' }); g.usiBind = () => {}; g.$ = g.$ || (() => null); g.formModal = (title, f, run) => { W.log.push('form ' + title); W.form = run; return { el: {} }; };
  vm.createContext(g); { const u_ = fs.readFileSync('pipeline/pl-ui.js', 'utf8'); vm.runInContext(u_.slice(u_.indexOf('const TAKES_GROUPS'), u_.indexOf('function classNeedLabel(')).replace(/^const (\w+) =/gm, 'var $1 =').replace(', TAKES_CLASS =', '; var TAKES_CLASS ='), g); }
  vm.runInContext([
    between(core, 'const DS = {', '/* the record embed for a query'), lift(core, 'docNeed'), 'let SR_REDRAW = null, SR_NOW = null;', line(stu, 'const UUID_RE'), between(stu, 'const docSame =', 'function feedItem'), lift(stu, 'feedItem'),
    between(stu, 'const lookupDocName =', 'function field(k, v)'), line(stu, 'const PLC_MIRROR'), lift(stu, 'placementMirror'), lift(stu, 'docTypesFor'), lift(stu, 'docsBadge'), lift(stu, 'courseDocsBlock'), 'function careWorkQuestion() { return ""; }',
    lift(stu, 'placementDocState'), lift(stu, 'placementDocsSection'), lift(readyq, 'ppBadge')
  ].join('\n'), g);
  W.R = s => vm.runInContext(s, g); W.R('DS.ready = ' + o.ready); g.redraw = () => W.draws++; W.R('SR_REDRAW = redraw');
  W.btns = ['missing', 'received', 'problem'].map(v => ({ v, disabled: false, dataset: { v }, classList: { add() {}, remove() {}, toggle() {} }, getAttribute: () => String(v === 'received'), focus() { W.focused = v; } }));
  W.press = (c, doc, to) => W.R('pressDocState')({ enr: 'e1', doc, v: to }, c);
  return W;
}
const got = (id, x) => Object.assign({ enrolment_id: 'e1', doc_type_id: id, received_on: '2026-12-01', created_by: 'Sam Staff', created_at: '2026-12-01T00:00:00Z' }, x);
const bad = (id, x) => Object.assign({ enrolment_id: 'e1', doc_type_id: id, note: 'Blurry <b>', created_by: 'Sam Staff', updated_by: 'Jo Sample', created_at: '2026-12-02T00:00:00Z', updated_at: '2026-12-03T00:00:00Z' }, x);
const ctx = (docs, problems, e) => ({ enr: [Object.assign({ id: 'e1', qualification_id: 'q', care_work: null }, e)], docs: docs || [], problems: problems || [], aud: [] });
const rowOf = (html, name) => html.split('<li').find(x => x.includes('<b>' + name + '</b>'));
const pressed = r => [...r.matchAll(/data-v="(\w+)" aria-pressed="true"/g)].map(m => m[1]).join();
let n = 0; const ok = async (name, f) => { await f(); n++; console.log('ok  ' + name); };

await ok('missing to received: one press, no question; the page follows the answer', async () => {
  const W = world(), c = ctx([got('c2')]); W.reply = { doc: got('c1', { created_by: 'Alex Example' }), problem: null };
  await W.press(c, 'c1', 'received');
  assert.deepEqual(W.log, ['call rpc/nex_set_doc {"p_enrolment":"e1","p_doc_type":"c1","p_state":"received","p_note":null}']);
  assert.deepEqual(W.during, [true, true, true], 'buttons are off while saving'); assert.equal(c.docs.length, 2); assert.equal(c.docs[1].created_by, 'Alex Example'); assert.equal(W.draws, 1); assert.equal(W.focused, 'received');
  await W.press(c, 'c1', 'received'); assert.equal(W.log.length, 1, 'pressing the state it is in does nothing');
});
await ok('a refresh that overlaps a save never shows the old state', async () => {
  const W = world(), old = ctx(), now = ctx(), other = Object.assign(ctx(), { enr: [{ id: 'e2' }] }); now.readAt = Date.now() - 50; W.reply = { doc: got('c1'), problem: null };
  W.R('x => { SR_NOW = x; }')(now); await W.press(old, 'c1', 'received'); assert.equal(now.docs.length, 1, 'refreshed while saving');
  const mid = ctx(); mid.readAt = Date.now() - 50; W.R('docCatchUp')(mid); assert.equal(mid.docs.length, 1, 'started reading before the save finished');
  const later = ctx(); later.readAt = Date.now() + 1000; W.R('docCatchUp')(later); assert.equal(later.docs.length, 0, 'read afterwards: the database is right');
  other.readAt = 0; W.R('docCatchUp')(other); assert.equal(other.docs.length, 0, 'never put on another student');
});
await ok('a failure is told even when the dialog was closed, and names the document', async () => {
  const W = world(), c = ctx(); await W.press(c, 'c1', 'problem'); W.note.value = 'Blurry'; W.fail = new Error('No connection.');
  await W.modal.buttons[1].run({ gone: true, el: 'modal' }); assert.equal(W.log.at(-1), 'error "Passport" was not saved. No connection.');
});
await ok('problem notes that could not be read are said so, and are not written over', async () => {
  const W = world(), c = ctx(); c.probsBad = true; await W.press(c, 'c1', 'problem'); assert.equal(W.modal, null); assert.match(W.log[0], /could not be loaded/);
});
await ok('the answer wins over what was asked for', async () => {
  const W = world(), c = ctx(); W.reply = { doc: null, problem: bad('c1') }; await W.press(c, 'c1', 'received'); assert.equal(c.docs.length, 0); assert.equal(c.problems.length, 1);
});
await ok('received to missing asks first; no = nothing happens', async () => {
  let W = world({ yes: false }), c = ctx([got('c1')]); await W.press(c, 'c1', 'missing');
  assert.equal(W.log.length, 1); assert.match(W.log[0], /^ask Mark this document as missing\? \| "Passport" will no longer be marked as received, here and in the placement documents\. It was received on 2026-12-01 \(Sam Staff\)\. If it is marked received again, the received date will be that day\./); assert.equal(c.docs.length, 1);
  W = world(); W.reply = { doc: null, problem: null }; await W.press(c, 'c1', 'missing'); assert.match(W.log[1], /"p_state":"missing"/); assert.equal(c.docs.length, 0);
});
await ok('problem to missing asks first and says the note goes; problem to received does not ask', async () => {
  let W = world({ yes: false }), c = ctx([], [bad('c2')]); await W.press(c, 'c2', 'missing'); assert.match(W.log[0], /note will be removed: Blurry <b>/); assert.equal(W.log.length, 1); assert.equal(c.problems.length, 1);
  W = world(); W.reply = { doc: got('c2'), problem: null }; await W.press(c, 'c2', 'received'); assert.equal(W.log.length, 1); assert.match(W.log[0], /^call/); assert.equal(c.problems.length, 0); assert.equal(c.docs.length, 1);
});
await ok('a problem needs a note, up to 300 characters, with quick picks', async () => {
  const W = world(), c = ctx(); W.reply = { doc: null, problem: bad('c2', { note: 'Expired' }) }; await W.press(c, 'c2', 'problem');
  assert.equal(W.log.length, 0); assert.match(W.modal.body, /maxlength="300"/); assert.doesNotMatch(W.modal.body, /received date/);
  const save = W.modal.buttons[1].run; W.note.value = '  '; await assert.rejects(save({}), e => e.field === '#docNote'); assert.equal(W.log.length, 0);
  assert.deepEqual(W.picks.map(p => p.dataset.docreason), ['Blurry', 'Expired', 'Wrong name', 'Wrong document', 'Page missing']);
  W.picks[0].onclick(); assert.equal(W.note.value, 'Blurry'); W.picks[1].onclick(); assert.equal(W.note.value, 'Expired', 'a pick replaces a pick');
  W.note.value = 'Page 2 is cut off.'; W.picks[0].onclick(); assert.equal(W.note.value, 'Page 2 is cut off, blurry'); W.picks[0].onclick(); assert.equal(W.note.value, 'Page 2 is cut off, blurry');
  W.note.value = ' Expired '; await save({}); assert.match(W.log[0], /"p_state":"problem","p_note":"Expired"/); assert.equal(c.problems[0].note, 'Expired');
});
await ok('received to problem says the date goes, and the placement wait when it counts for placement', async () => {
  const W = world(); await W.press(ctx([got('c2')]), 'c2', 'problem'); assert.match(W.modal.body, /received date \(2026-12-01\) is removed.*date will be that day/); assert.doesNotMatch(W.modal.body, /3-week/);
  await W.press(ctx([got('p2')]), 'p2', 'problem'); assert.match(W.modal.body, /can restart the 3-week placement wait/);
  await W.press(ctx([got('c1')]), 'c1', 'problem'); assert.match(W.modal.body, /can restart the 3-week placement wait/, 'the course passport also counts for placement');
});
await ok('problem again edits the note (escaped); the same note saves nothing', async () => {
  const W = world(), c = ctx([], [bad('c2')]); await W.press(c, 'c2', 'problem'); assert.match(W.modal.body, />Blurry &lt;b&gt;<\/textarea>/);
  W.note.value = 'Blurry <b>'; await W.modal.buttons[1].run({}); assert.equal(W.log.length, 0);
  W.reply = { doc: null, problem: bad('c2', { note: 'New' }) }; W.note.value = 'New'; await W.modal.buttons[1].run({}); assert.equal(c.problems.length, 1); assert.equal(c.problems[0].note, 'New');
});
await ok('a problem is not received anywhere: counts, badges, placement readiness', () => {
  const W = world(), c = ctx([got('c2'), got('p2')], [bad('c1')]), b = W.R('courseDocsBlock')(c, c.enr[0]);
  assert.match(b.html, /Documents · 1 of 2 received · 1 problem</); assert.equal(b.note, ' · 1 of 2 documents · 1 problem'); assert.equal(W.R('docsBadge')(c), ' · 1 missing');
  const st = W.R('placementDocState')(c, c.enr[0]); assert.equal(st.miss, 1); assert.equal(st.last, null); assert.equal(W.R('ppBadge')(c), ' · 1 docs missing');
  assert.match(W.R('placementDocsSection')(c, c.enr[0], 'x'), /^#Placement documents · 1 of 2 received · 1 problem#/);
});
await ok('a problem shows its note, who and when, escaped; one state is pressed; every button is named', () => {
  const W = world(), c = ctx([got('c2')], [bad('c1')]), h = W.R('courseDocsBlock')(c, c.enr[0]).html, r = rowOf(h, 'Passport');
  assert.match(r, /Blurry &lt;b&gt;/); assert.match(r, /Jo Sample · 2026-12-03/); assert.equal(pressed(r), 'problem'); assert.equal(pressed(rowOf(h, 'Enrolment form')), 'received');
  assert.match(r, /aria-label="Passport: Missing"/); assert.match(r, /aria-label="Passport: Problem\. Press to change the note"/); assert.doesNotMatch(h, /checkbox/);
  assert.match(W.R('placementDocsSection')(c, c.enr[0], 'x'), /Police check &lt;new&gt;: Received/);
});
await ok('received in the course list: the placement one is received and cannot be changed there', async () => {
  const W = world(), c = ctx([got('c1')], [bad('p1')]), r = rowOf(W.R('placementDocsSection')(c, c.enr[0], 'x'), 'passport ');
  assert.equal(pressed(r), 'received'); assert.equal((r.match(/data-lock="Received in the course list/g) || []).length, 3); assert.match(r, /from the course list/);
  for (const v of ['missing', 'received', 'problem']) await W.press(c, 'p1', v); assert.equal(W.log.filter(x => /^error Received in the course list/.test(x)).length, 3); assert.equal(W.log.length, 3); assert.equal(W.modal, null);
});
await ok('a problem in the course list shows on the placement one, where only Received can be pressed; its own received row wins', async () => {
  const W = world(); let c = ctx([], [bad('c1')]), r = rowOf(W.R('placementDocsSection')(c, c.enr[0], 'x'), 'passport ');
  assert.equal(pressed(r), 'problem'); assert.match(r, /from the course list/); assert.equal((r.match(/data-lock/g) || []).length, 2);
  await W.press(c, 'p1', 'missing'); await W.press(c, 'p1', 'problem'); assert.equal(W.log.filter(x => /^error The problem is on the course list/.test(x)).length, 2); assert.equal(W.modal, null);
  W.reply = { doc: got('p1'), problem: null }; await W.press(c, 'p1', 'received'); r = rowOf(W.R('placementDocsSection')(c, c.enr[0], 'x'), 'passport ');
  assert.equal(pressed(r), 'received'); assert.doesNotMatch(r, /data-lock/); assert.equal(c.problems.length, 1, 'the course one keeps its problem');
  c = ctx([], [bad('c1'), bad('p1', { note: 'Own' })]); r = rowOf(W.R('placementDocsSection')(c, c.enr[0], 'x'), 'passport '); assert.match(r, /Own/); assert.doesNotMatch(r, /data-lock/);
});
await ok('only if worked in care: not counted, until received or a problem', () => {
  const W = world(); let c = ctx(); assert.match(W.R('courseDocsBlock')(c, c.enr[0]).html, /0 of 2 received<.*Only if worked in care/); assert.equal(W.R('docsBadge')(c), ' · 2 missing');
  c = ctx([], [bad('c3')]); assert.match(W.R('courseDocsBlock')(c, c.enr[0]).html, /0 of 3 received · 1 problem</); assert.equal(W.R('docsBadge')(c), ' · 3 missing');
  c = ctx([], [bad('c3')], { care_work: false }); assert.ok(rowOf(W.R('courseDocsBlock')(c, c.enr[0]).html, 'Payslips')); assert.equal(W.R('docsBadge')(c), ' · 3 missing');
});
await ok('Received and Problem differ by icon as well as colour; a long note folds; a redraw during a save keeps the buttons off', async () => {
  const W = world(), long = 'The bottom of the page is cut off and the number cannot be read', c = ctx([got('c2')], [bad('c1', { note: long })]), h = () => W.R('courseDocsBlock')(c, c.enr[0]).html;
  assert.match(rowOf(h(), 'Passport'), /\[warn\]Problem<\/button>/); assert.match(rowOf(h(), 'Enrolment form'), /\[check\]Received<\/button>/);
  assert.match(rowOf(h(), 'Passport'), new RegExp('<details class="nx-docmore"><summary.*' + long)); c.problems[0].note = 'Blurry'; assert.doesNotMatch(h(), /<details/);
  let go; W.reply = { doc: got('c1'), problem: null }; const api = W.R('api'); W.R('globalThis').api = async (p, x) => { await new Promise(r => { go = r; }); return api(p, x); };
  const p = W.press(c, 'c1', 'received'); assert.equal((rowOf(h(), 'Passport').match(/ disabled>/g) || []).length, 3); assert.doesNotMatch(rowOf(h(), 'Enrolment form'), / disabled>/);
  await W.press(c, 'c1', 'received'); go(); await p; assert.equal(W.log.length, 1, 'a second press while it saves does nothing'); assert.doesNotMatch(h(), / disabled>|nx-cnsettle/);
});
await ok('view-only: every button is locked and the handler refuses', async () => {
  const W = world({ viewOnly: true }), c = ctx([got('c1')], [bad('c2')]); assert.equal((W.R('courseDocsBlock')(c, c.enr[0]).html.match(/data-lock="view only"/g) || []).length, 9);
  for (const v of ['missing', 'received', 'problem']) await W.press(c, 'c1', v); assert.deepEqual(W.log, Array(3).fill('error view only')); assert.equal(W.modal, null);
});
await ok('a failed save says so, changes nothing and turns the buttons back on', async () => {
  const W = world(), c = ctx(); W.fail = Object.assign(new Error('no'), { status: 400 }); await W.press(c, 'c1', 'received');
  assert.equal(W.log[1], 'error "Passport" was not saved. no'); assert.equal(c.docs.length, 0); assert.ok(W.btns.every(b => !b.disabled)); assert.equal(W.R('DS.ready'), true);
  await W.press(c, 'c1', 'problem'); W.note.value = 'Blurry'; await assert.rejects(W.modal.buttons[1].run({}), /no/, 'in the dialog the error shows in the dialog');
});
await ok('not in the database yet: tick boxes, as before; a missing function goes back to them', async () => {
  let W = world({ ready: false }), c = ctx([got('c1')]), h = W.R('courseDocsBlock')(c, c.enr[0]).html;
  assert.match(h, /<input type="checkbox" data-doc="c1" data-enr="e1" checked>/); assert.match(h, /1 of 2 received</); assert.match(h, /nx-pill warn">Missing/); assert.doesNotMatch(h, /docState/);
  h = W.R('placementDocsSection')(c, c.enr[0], 'x'); assert.match(h, /data-doc="p1" data-enr="e1" checked disabled title="Ticked in the course list above"/);
  W.probe = Object.assign(new Error('x'), { status: 404 }); assert.equal(await W.R('dsReady')(), false); W.probe = null; assert.equal(await W.R('dsReady')(), false, 'not asked again at once');
  W = world({ ready: false }); W.probe = Object.assign(new Error('x'), { status: 500 }); assert.equal(await W.R('dsReady')(), false); W.probe = null; assert.equal(await W.R('dsReady')(), true, 'another failure is asked again');
  W = world(); c = ctx([], [bad('c2')]); W.fail = Object.assign(new Error('x'), { status: 404 }); await W.press(c, 'c1', 'received'); assert.match(W.log[1], /^error "Passport" was not saved\. Marking problems is switched off/); assert.equal(W.R('DS.ready'), false); assert.equal(c.problems.length, 0); assert.equal(W.draws, 1);
});
await ok('All docs received: everything still missing in one save, after a question; problems and care work not asked about stay', async () => {
  const W = world(), D = ctx([got('c2')]); W.db = { nex_enrolment_docs: [got('c2')], nex_doc_problems: [] }; W.R("REF.docTypes = REF.docTypes.concat({ id: 'c6', group_key: 'care', name: 'Resume' })");
  assert.match(W.R('courseDocsBlock')(D, D.enr[0]).html, /data-a="docsAll" data-enr="e1" data-g="course"[^>]*>\[check\]All docs received/);
  const save = () => { W.R('g => { api = g; }')(async (p, x) => { W.log.push('call ' + p + ' ' + JSON.stringify(x.body)); assert.match(x.headers.Prefer, /ignore-duplicates/); if (W.fail) throw W.fail; W.db.nex_enrolment_docs = W.db.nex_enrolment_docs.concat(x.body.map(b => got(b.doc_type_id))); }); }; save();
  W.db.nex_doc_problems = [bad('c6')];   /* someone else noted this one after the page opened */
  await W.R('pressDocsAll')({ enr: 'e1', g: 'course' }, D);
  assert.match(W.log[0], /^ask Mark this document as received\? .*Passport\. The document with a problem stays as it is\./); assert.equal(W.log[1], 'call nex_enrolment_docs?on_conflict=enrolment_id,doc_type_id [{"enrolment_id":"e1","doc_type_id":"c1"}]'); assert.equal(W.log[2], 'toast Marked as received');
  assert.equal(D.docs.length, 2); assert.equal(D.problems.length, 1); assert.doesNotMatch(W.R('courseDocsBlock')(D, D.enr[0]).html, /docsAll/, 'only the problem is left: no button');
  W.log.length = 0; await W.R('pressDocsAll')({ enr: 'e1', g: 'placement' }, D); assert.match(W.log[0], /Police check <new>\. The 3-week placement wait starts today/); assert.match(W.log[1], /"p2"/); assert.equal(W.log.filter(x => /^call/.test(x)).length, 1);
});
await ok('USI: Received asks for a real USI first; All docs received leaves it out and asks next', async () => {
  const W = world(), D = ctx(), T7 = "REF.docTypes = REF.docTypes.concat({ id: 'c7', group_key: 'care', name: 'USI number' })"; W.db = { nex_enrolment_docs: [], nex_doc_problems: [] }; W.R(T7); D.s = { id: 's1' };
  await W.press(D, 'c7', 'received'); assert.deepEqual(W.log, ['form What is their USI?']); assert.equal(D.docs.length, 0);
  W.log.length = 0; W.R('g => { api = g; }')(async (p, x) => { W.log.push('call ' + p + ' ' + JSON.stringify(x.body)); return { json: async () => ({}) }; });
  await W.R('pressDocsAll')({ enr: 'e1', g: 'course' }, D); assert.match(W.log[0], /^ask Mark 2 documents.*The USI is not included/); assert.ok(W.log.some(x => /^call nex_enrolment_docs/.test(x) && !/c7/.test(x))); assert.equal(W.log.at(-1), 'form What is their USI?');
  D.d = { usi: 'GOODUSI' }; W.log.length = 0; await W.R('pressDocsAll')({ enr: 'e1', g: 'course' }, D); assert.ok(W.log.some(x => /"c7"/.test(x)), 'with a real USI saved it is one of them'); assert.ok(!W.log.some(x => /^form/.test(x)));
  await assert.rejects(W.form({ usi: 'None' })); await assert.rejects(W.form({ usi: '' }), /Type the USI/);
});
await ok('All docs received: no, a view-only sign-in, a failed save and a failed read change nothing', async () => {
  let W = world({ yes: false }), c = ctx(); W.db = {}; await W.R('pressDocsAll')({ enr: 'e1', g: 'course' }, c); assert.equal(W.log.length, 1); assert.match(W.log[0], /^ask Mark 2 documents/);
  W = world({ viewOnly: true }); c = ctx(); await W.R('pressDocsAll')({ enr: 'e1', g: 'course' }, c); assert.deepEqual(W.log, ['error view only']); assert.match(W.R('courseDocsBlock')(c, c.enr[0]).html, /docsAll[^>]*data-lock/);
  W = world(); W.db = {}; W.fail = new Error('No connection.'); await W.R('pressDocsAll')({ enr: 'e1', g: 'course' }, c = ctx()); assert.equal(W.log.at(-1), 'error The documents were not saved. No connection.'); assert.equal(c.docs.length, 0); assert.equal(W.R('DOC_ALL'), '');
  W = world(); W.probe = new Error('x'); await W.R('pressDocsAll')({ enr: 'e1', g: 'course' }, ctx()); assert.match(W.log[0], /^error Nothing was changed/); assert.equal(W.log.length, 1);
  const N = ctx([], [], { placement_status: 'no' }); assert.doesNotMatch(world().R('placementDocsSection')(N, N.enr[0], 'x'), /docsAll/);
});
await ok('Activity: marked, changed, cleared, and one line when a save did both', () => {
  const W = world(), at = '2026-12-05T01:00:00.123+00:00', f = (a, c) => W.R('feedItem')(Object.assign({ table_name: 'nex_doc_problems', changed_by: 'Jo Sample', changed_at: at }, a), c || ctx());
  assert.match(f({ action: 'INSERT', new_row: bad('c1') }), /<b>Jo Sample<\/b> marked a problem with the document <b>Passport<\/b><div class="nx-diff">Blurry &lt;b&gt;/);
  assert.match(f({ action: 'UPDATE', old_row: bad('c1', { note: 'A<' }), new_row: bad('c1', { note: 'B' }) }), /changed the problem note on the document <b>Passport<\/b><div class="nx-diff"><s>A&lt;<\/s> → <ins>B</);
  assert.match(f({ action: 'DELETE', old_row: bad('c1') }), /cleared the problem with the document <b>Passport<\/b> \(now missing\).*The problem was: Blurry &lt;b&gt;/);
  assert.match(f({ action: 'DELETE', old_row: bad('c1') }, ctx([got('c1', { created_at: at })])), /marked the document <b>Passport<\/b> as received.*The problem was/);
  assert.match(f({ action: 'DELETE', old_row: bad('c2'), changed_by: null }, ctx([got('c2', { created_at: at, created_by: 'Google Form' })])), /<b>Google Form<\/b> marked the document/);
  const gone = { table_name: 'nex_enrolment_docs', action: 'DELETE', old_row: got('c1'), changed_at: at, changed_by: 'Jo Sample' }, mark = { table_name: 'nex_doc_problems', action: 'INSERT', new_row: bad('c1'), changed_at: at }, c = ctx(); c.aud = [gone, mark];
  assert.equal(W.R('docFolded')(gone, c), true); assert.match(f(mark, c), /it was received on 2026-12-01/); c.aud = [gone]; assert.equal(W.R('docFolded')(gone, c), false); assert.match(W.R('feedItem')(gone, c), /marked as missing the document/);
});
await ok('passport and visa: shown on the placement list from the course list, not pressable, not counted', () => {
  const W = world(); W.R("REF.docTypes = REF.docTypes.filter(t => t.id !== 'p1').concat({ id: 'c4', group_key: 'care', name: 'Visa copy' }, { id: 'c5', group_key: 'care', name: 'Advisable course' })");
  let c = ctx([got('c1'), got('p2')]), h = W.R('placementDocsSection')(c, c.enr[0], 'x'), m = h.slice(h.indexOf('From the enrolment checklist'));
  assert.match(h, /1 of 1 received · complete 2026-12-01/); assert.match(m, /<b>Passport<\/b>[^]*Received<\/span>/); assert.match(m, /<b>Visa copy<\/b><\/div><span class="nx-pill">Missing/);
  assert.doesNotMatch(m, /<button|<input|Advisable/); assert.equal(W.R('docFeedsPlacement')(c, 'e1', 'c1'), false, 'no 3-week warning');
  c = ctx([got('p2')], [bad('c1')]); h = W.R('placementDocsSection')(c, c.enr[0], 'x'); assert.match(h, /1 of 1 received · complete/); assert.match(h, /Blurry &lt;b&gt;[^]*nx-pill bad">Problem/);
  c = ctx([got('p2')], [], { qualification_id: null }); assert.doesNotMatch(W.R('placementDocsSection')(c, c.enr[0], 'x'), /enrolment checklist/);
});
await ok('wiring: loader, live refresh, action, no stage change', () => {
  assert.equal((live.match(/'nex_enrolment_docs', 'nex_doc_problems'/g) || []).length, (live.match(/'nex_enrolment_docs'/g) || []).length);
  assert.match(stu, /if \(a === 'docState'\) return pressDocState\(ds, c\);/); assert.match(stu, /cwReady\(\), dsReady\(\)/); assert.match(stu, /docs, problems: problems \|\| \[\], probsBad: !problems, readAt, pevents,/);
  assert.doesNotMatch(between(stu, 'async function pressDocState', 'function field(k, v)'), /stage|toast\(|upd\(/);
});
await ok('SQL: one transaction, locked down, runs as the person, and no form can wipe a problem (proved in scripts/scratch-pg/run-doc-states.sh)', () => {
  assert.equal((sql.match(/^begin;$/gm) || []).length, 1); assert.equal((sql.match(/^commit;$/gm) || []).length, 1);
  assert.match(sql, /security invoker set search_path/); assert.match(sql, /revoke all on public\.nex_doc_problems from public, anon, authenticated;/); assert.match(sql, /enable row level security/); assert.match(sql, /as restrictive for all to authenticated/);
  assert.match(sql, /new\.created_by = 'Google Form'/); assert.match(sql, /grant insert \(enrolment_id, doc_type_id, note\)/); assert.doesNotMatch(sql, /security definer/);
});
console.log(n + ' passed');
