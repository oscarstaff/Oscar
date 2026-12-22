// Tick boxes, used until scripts/sql/document-states.sql has been run (after it: test-docstates.mjs). Any staff member can untick a document, only after saying yes; a view-only account cannot tick or untick.
import fs from 'node:fs';
import assert from 'node:assert/strict';
const src = fs.readFileSync('pipeline/pl-students.js', 'utf8');
const ask = 'const DS = { ready: false };' + src.slice(src.indexOf('const lookupDocName ='), src.indexOf('function field(k, v)'));
const from = src.indexOf('view.onchange = async e => {'), hand = src.slice(from, src.indexOf('const sel_ = e.target.closest', from)) + '};';
async function run({ checked, both = false, viewOnly = false, yes = true, fail = false }) {
  const log = [], dc = { checked, disabled: false, dataset: { enr: 'e1', doc: 'd1' }, closest: () => dc }, view = {};
  const c = { enr: [{ id: 'e1' }], docs: checked ? [] : [{ enrolment_id: 'e1', doc_type_id: 'd1', received_on: '2026-12-01', created_by: 'Sam Staff' }, { enrolment_id: 'e2', doc_type_id: 'd1' }] };
  const during = [];
  new Function('view', 'c', 'ME', 'REF', 'VIEW_ONLY_MSG', 'confirmBox', 'fmtDate', 'ins', 'del', 'showError', 'showTab', 'placementDocState', ask + hand)(view, c, { admin: false, viewOnly, name: 'Alex Example' },
    { docTypes: [{ id: 'd1', name: 'Passport' }] }, 'view only', async (t, m) => { during.push(dc.checked); log.push('ask ' + m); return yes; }, d => d,
    async (t, r) => { log.push('ins'); return r; }, async (t, m) => { if (fail) throw new Error('no'); log.push('del ' + m); }, e => log.push('error ' + e.message), () => log.push('draw'),
    () => ({ rows: both ? [{ other: true, t: { id: 'p1', name: 'passport ' } }] : [] }));
  await view.onchange({ target: dc });
  return { log, c, dc, during };
}
let r = await run({ checked: false });
assert.match(r.log[0], /^ask "Passport" will no longer be marked as received\. It was ticked for 2026-12-01 by Sam Staff\./);
assert.equal(r.log[1], 'del enrolment_id=eq.e1&doc_type_id=eq.d1'); assert.equal(r.c.docs.length, 1); assert.equal(r.c.docs[0].enrolment_id, 'e2'); assert.deepEqual(r.during, [true]);
r = await run({ checked: false, both: true }); assert.match(r.log[0], /received, here and in the placement documents\./);
r = await run({ checked: false, yes: false });
assert.equal(r.log.length, 1); assert.equal(r.c.docs.length, 2); assert.equal(r.dc.checked, true); assert.equal(r.dc.disabled, false);
r = await run({ checked: false, fail: true }); assert.deepEqual(r.log.slice(1), ['error no', 'draw']); assert.equal(r.c.docs.length, 2);
r = await run({ checked: true }); assert.deepEqual(r.log, ['ins', 'draw']); assert.equal(r.c.docs.length, 1);
for (const checked of [true, false]) { r = await run({ checked, viewOnly: true }); assert.deepEqual(r.log, ['error view only']); assert.equal(r.dc.checked, !checked); }
assert.ok(!/Ask an admin to untick/.test(src), 'no lock is left on a ticked document');
console.log('ok  staff can untick a document after a yes, and view-only accounts cannot');
