// Tests: the reference letter and payslips on the aged care list are needed only after a Yes to "worked in aged care or disability care"
// (docNeed, careWorkDocs, cwKey, cwVal in pipeline/pl-core.js; docsBadge, nlGroup, nlCareWork in pipeline/pl-students.js). Pure functions, no network.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const core = fs.readFileSync('pipeline/pl-core.js', 'utf8'), stu = fs.readFileSync('pipeline/pl-students.js', 'utf8');
function lift(src, name) {
  const a = src.includes('async function ' + name + '(') ? 'async function ' : 'function ', start = src.indexOf(a + name + '(');
  assert.ok(start >= 0, name + ' not found');
  let depth = 0, end = -1;
  for (let j = src.indexOf('{', start); j < src.length; j++) { if (src[j] === '{') depth++; else if (src[j] === '}' && --depth === 0) { end = j + 1; break; } }
  return src.slice(start, end);
}
const line = (src, start) => { const i = src.indexOf(start); assert.ok(i >= 0, start + ' not found'); return src.slice(i, src.indexOf('\n', i)); };
const ctx = { Array, Set, String };
vm.createContext(ctx);
vm.runInContext([
  'var CW = { ready: true };',
  line(core, 'const CARE_WORK = ').replace('const ', 'var '), line(core, 'const cwKey = ').replace('const ', 'var '), line(core, 'const cwVal = ').replace('const ', 'var '),
  line(core, 'const careWorkDocs = ').replace('const ', 'var '),
  lift(core, 'docNeed'), lift(stu, 'docTypesFor'), lift(stu, 'docsBadge'), lift(stu, 'defaultQual'), lift(stu, 'nlGroup'), lift(stu, 'nlCareWork')
].join('\n'), ctx);
const R = (s) => vm.runInContext(s, ctx);
const T = [
  { id: 'enr', group_key: 'care', name: 'Enrolment form' }, { id: 'pp', group_key: 'care', name: 'Passport' },
  { id: 'ref', group_key: 'care', name: 'Reference letter', only_if: 'care_work' }, { id: 'pay', group_key: 'care', name: 'Payslips', only_if: 'care_work' },
  { id: 'cref', group_key: 'childcare', name: 'Reference letter' }
];
ctx.REF = { docTypes: T, quals: [{ id: 'ain', active: true, code: 'AIN-PLACEHOLDER', name: 'AIN course', doc_group: 'care' }, { id: 'cc', active: true, name: 'Cert III ECEC', doc_group: 'childcare' }] };
let n = 0; const ok = (name, f) => { f(); n++; console.log('ok  ' + name); };

ok('a care work document: not asked = maybe, Yes = need, No = off; any other document is always needed', () => {
  const t = T[2];
  assert.equal(R('docNeed')(t, { care_work: null }), 'maybe'); assert.equal(R('docNeed')(t, {}), 'maybe');
  assert.equal(R('docNeed')(t, { care_work: true }), 'need'); assert.equal(R('docNeed')(t, { care_work: false }), 'off');
  assert.equal(R('docNeed')(T[0], { care_work: false }), 'need'); assert.equal(R('docNeed')(T[4], { care_work: false }), 'need');
});
ok('before the SQL has been run (CW.ready false) every document counts as before', () => {
  R('CW.ready = false'); assert.equal(R('docNeed')(T[2], { care_work: false }), 'need'); assert.equal(R('careWorkDocs')('care').length, 0); R('CW.ready = true');
});
ok('the missing count leaves out care work documents until they say Yes', () => {
  const c = care => ({ enr: [{ id: 'e1', qualification_id: 'ain', care_work: care }], docs: [{ enrolment_id: 'e1', doc_type_id: 'enr' }] });
  assert.equal(R('docsBadge')(c(null)), ' · 1 missing');
  assert.equal(R('docsBadge')(c(false)), ' · 1 missing');
  assert.equal(R('docsBadge')(c(true)), ' · 3 missing');
});
ok('the childcare list still needs its reference letter whatever the answer', () => {
  assert.equal(R('docsBadge')({ enr: [{ id: 'e2', qualification_id: 'cc', care_work: false }], docs: [] }), ' · 1 missing');
});
ok('the three answers map to null, true and false and back', () => {
  assert.equal(R('cwVal')(''), null); assert.equal(R('cwVal')('yes'), true); assert.equal(R('cwVal')('no'), false);
  assert.equal(R('cwKey')(null), ''); assert.equal(R('cwKey')(true), 'yes'); assert.equal(R('cwKey')(false), 'no');
  assert.deepEqual(Array.from(R('CARE_WORK'), o => o.key), ['', 'yes', 'no']);
});
ok('New lead: an empty qualification means the AIN course, so the question applies; a childcare course has no care work documents', () => {
  assert.equal(R('nlGroup')(''), 'care'); assert.equal(R('nlGroup')('cc'), 'childcare');
  assert.equal(R('nlCareWork')({ cw: 'yes' }, ''), true); assert.equal(R('nlCareWork')({ cw: 'no' }, 'ain'), false);
  assert.equal(R('nlCareWork')({ cw: '' }, 'ain'), null, 'Not asked yet sends nothing');
  assert.equal(R('nlCareWork')({ cw: 'yes' }, 'cc'), null, 'a course without care work documents sends nothing');
});
console.log(n + ' passed');
