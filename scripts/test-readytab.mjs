// Tests: Placement > Ready (pipeline/pl-readyq.js). One card per student, who is left out by Placement status, the waiting tile and the card itself.
// Pure functions with stubbed helpers, no network.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const src = fs.readFileSync('pipeline/pl-readyq.js', 'utf8'), bt = fs.readFileSync('pipeline/pl-batches.js', 'utf8'), core = fs.readFileSync('pipeline/pl-core.js', 'utf8');
function lift(s, name) {
  const a = s.includes('async function ' + name + '(') ? 'async function ' : 'function ', start = s.indexOf(a + name + '(');
  assert.ok(start >= 0, name + ' not found');
  let depth = 0, end = -1;
  for (let j = s.indexOf('{', start); j < s.length; j++) { if (s[j] === '{') depth++; else if (s[j] === '}' && --depth === 0) { end = j + 1; break; } }
  return s.slice(start, end);
}
const line = (s, start) => { const i = s.indexOf(start); assert.ok(i >= 0, start + ' not found'); return s.slice(i, s.indexOf('\n', i)).replace(/^const |^let /, 'var '); };
const ctx = { Array, Set, Map, String, Number, Math, Date, Object, Promise, console };
vm.createContext(ctx);
vm.runInContext([
  'var BT_WAIT_DAYS = 21; var BT_SHIFTS = [["am","AM"],["pm","PM"],["night","Night"]]; var PS = { plc: true };',
  'function esc(v){ return String(v == null ? "" : v).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;"); }',
  'function fmtDate(d){ return d ? "D:" + d : ""; } function btShort(d){ return "S:" + d; } function money(n){ return "$" + Number(n); }',
  'function ico(n){ return "<i>" + n + "</i>"; } function qualName(id){ return id ? "Q:" + id : ""; } function fullName(s){ return [s.first_name, s.last_name].filter(Boolean).join(" ") || "(no name)"; }',
  'function statusLabel(c,k){ return "Yes"; } function psReady(){ return Promise.resolve(true); }',
  'var ENR = {}; function selAll(t, q){ return Promise.resolve(Object.keys(ENR).filter(id => q.includes(id)).map(id => ({ id, placement_status: ENR[id] }))); }',
  'function inList(ids){ return "(" + ids.join(",") + ")"; }',
  lift(bt, 'btAddDays'), lift(bt, 'acFact'), lift(core, 'psPlcOf'),
  'async function psChunks(ids, fn){ return [].concat(...(await Promise.all([fn(ids)]))); }',
  line(src, 'const PP_STATES'), line(src, 'const PP_READY'), line(src, 'const PP_ENDED'), lift(src, 'ppReadyLabel'),
  line(src, 'const RD = '), line(src, 'const RD_STAGES_OFF'), line(src, 'let PL_MIN'), line(src, 'let RD_DOCS'),
  lift(src, 'rdWaitOf'), lift(src, 'rdPaid'), lift(src, 'rdShift'), lift(src, 'rdFilter'), lift(src, 'rdSort'), lift(src, 'rdOnePerStudent'), lift(src, 'rdByPlacementStatus'), lift(src, 'rdCard')
].join('\n'), ctx);
const R = s => vm.runInContext(s, ctx);
let n = 0; const ok = async (name, f) => { await f(); n++; console.log('ok  ' + name); };
const row = o => Object.assign({ enrolment_id: 'e1', student_id: 's1', first_name: 'Ana', last_name: 'Lee', qualification_id: 'q', placement_docs_missing: 0, docs_complete_on: '2026-11-20', paid_total: 600, fee: 1300, paid_ok: true, calls: 0, pref_shifts: [] }, o);

await ok('the enrolment stage hold is left out with the ended stages', () => {
  assert.equal(R('RD_STAGES_OFF'), 'blended,certificate_issued,not_interested,issue,hold');
});
await ok('one card per student: the enrolment with fewer documents missing, then the older complete date, and the count of enrolments', () => {
  const out = R('rdOnePerStudent')([row({ enrolment_id: 'a', placement_docs_missing: 3, docs_complete_on: null }), row({ enrolment_id: 'b', docs_complete_on: '2026-11-25' }), row({ enrolment_id: 'c', docs_complete_on: '2026-11-21' }), row({ student_id: 's2', enrolment_id: 'd' })]);
  assert.equal(out.length, 2);
  const a = out.find(r => r.student_id === 's1');
  assert.equal(a.enrolment_id, 'c'); assert.equal(a.n_enr, 3);
  assert.equal(out.find(r => r.student_id === 's2').n_enr, 1);
});
await ok('Ready to place leaves out Not decided, No and Done and keeps Yes and blank', async () => {
  R('ENR = { y: "plc_interested", b: null, n: "confirmed_no_plc", d: "plc_done", u: "plc_nyc" }');
  const rows = ['y', 'b', 'n', 'd', 'u'].map(id => row({ enrolment_id: id, student_id: id }));
  const keep = await R('rdByPlacementStatus')(rows, false);
  assert.deepEqual(keep.map(r => r.enrolment_id), ['y', 'b']);
});
await ok('Collecting docs keeps only Placement status Yes', async () => {
  const rows = ['y', 'b', 'n', 'd', 'u'].map(id => row({ enrolment_id: id, student_id: id }));
  assert.deepEqual((await R('rdByPlacementStatus')(rows, true)).map(r => r.enrolment_id), ['y']);
});
await ok('before placement_status exists nothing is filtered by it', async () => {
  R('PS.plc = false'); const rows = [row({ enrolment_id: 'n' })];
  assert.equal((await R('rdByPlacementStatus')(rows, true)).length, 1); R('PS.plc = true');
});
await ok('waiting: days since the last document, green from 3 weeks with "now", amber before with the day they can go', () => {
  const w = R('rdWaitOf')(row({ docs_complete_on: '2026-11-17' }), '2026-12-19');
  assert.equal(w.k, 'over'); assert.equal(w.days, 32);
  const u = R('rdWaitOf')(row({ docs_complete_on: '2026-12-10' }), '2026-12-19');
  assert.equal(u.k, 'under'); assert.equal(u.due, '2026-12-31'); assert.equal(u.days, 9);
  R('RD.view = "ready"');
  const over = R('rdCard')(row({ docs_complete_on: '2026-11-17' }), '2026-12-19'), under = R('rdCard')(row({ docs_complete_on: '2026-12-10' }), '2026-12-19');
  assert.match(over, /data-tone="now"/); assert.match(over, /<b>32<\/b><i>days<\/i>/); assert.match(over, /Can go into a batch now/);
  assert.match(under, /data-tone="soon"/); assert.match(under, /Can go into a batch from S:2026-12-31/);
});
await ok('empty profile fields say Not set; nothing is said twice; flags only when there is something to flag', () => {
  R('RD.view = "ready"');
  const h = R('rdCard')(row({}), '2026-12-19');
  assert.equal((h.match(/Not set/g) || []).length, 3);   /* shift, state and area, readiness */
  assert.doesNotMatch(h, /nx-bchk/); assert.doesNotMatch(h, /On hold/); assert.doesNotMatch(h, /calls?</);
  const f = R('rdCard')(row({ english_check: 'flagged', availability: 'irregular', pref_shifts: ['am'], want_start: '2027-01-04', calls: 2, n_enr: 2, state: 'NSW', interest_area: 'Strathfield', readiness: 'can_go' }), '2026-12-19');
  assert.match(f, /English to be assessed/); assert.match(f, /Irregular availability/); assert.match(f, /Asked for start D:2027-01-04/); assert.match(f, /2 calls/); assert.match(f, /2 enrolments/);
  assert.match(f, /<b>AM<\/b>/); assert.doesNotMatch(f, /AM \+ Irregular/);   /* irregular shows once, as its flag */
  assert.match(f, /NSW · Strathfield/); assert.match(f, /Can go/);
});
await ok('payment: a bar of paid against the fee, red with the amount still needed when under the minimum', () => {
  R('PL_MIN = 500');
  assert.match(R('rdPaid')(row({ paid_total: 1300, fee: 1300 })), /nx-rd-pay full/);
  assert.match(R('rdPaid')(row({ paid_total: 650, fee: 1300 })), /width:50%/);
  const low = R('rdPaid')(row({ paid_total: 300, paid_ok: false }));
  assert.match(low, /nx-rd-pay over/); assert.match(low, /Needs \$200 more/);
});
await ok('Collecting docs card: tile shows documents in of the total, and lists what is still needed', () => {
  R('RD.view = "collect"; RD_DOCS = 9');
  const h = R('rdCard')(row({ placement_docs_missing: 2, placement_docs_missing_names: 'Police check, NDIS', docs_complete_on: null }), '2026-12-19');
  assert.match(h, /<small>Docs<\/small><b>7<\/b><i>of 9<\/i>/); assert.match(h, /2 documents to go/); assert.match(h, /Police check, NDIS/);
  R('RD.view = "ready"');
});
await ok('names and notes are escaped', () => {
  const h = R('rdCard')(row({ first_name: '<img src=x>', placement_note: '"><script>' }), '2026-12-19');
  assert.doesNotMatch(h, /<img src=x>/); assert.doesNotMatch(h, /"><script>/);
});
await ok('sort: paid enough first, then can go now, then readiness, then longest waiting', () => {
  const t = '2026-12-19';
  const out = R('rdSort')([row({ student_id: 'late', docs_complete_on: '2026-12-10' }), row({ student_id: 'unpaid', paid_ok: false, docs_complete_on: '2026-11-01' }), row({ student_id: 'old', docs_complete_on: '2026-11-01' }), row({ student_id: 'des', docs_complete_on: '2026-11-25', readiness: 'desperate' })], t);
  assert.deepEqual(out.map(r => r.student_id), ['des', 'old', 'late', 'unpaid']);
});
console.log(n + ' passed');
