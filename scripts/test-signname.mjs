// Tests: how a staff member's name signs off emails (signName in pipeline/pl-core.js, 21 Dec 2026).
// The same cases are checked against the database function public.staff_sign_name() by scripts/scratch-pg/run-sign-name.sh,
// so the profile preview and the emails say the same thing. Both read the cases from scripts/scratch-pg/sign_name_cases.json.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const core = fs.readFileSync('pipeline/pl-core.js', 'utf8');
const start = core.indexOf('const SIGN_STYLES');
const end = core.indexOf('\n}\n', core.indexOf('function signName')) + 3;
assert.ok(start > 0 && end > start, 'signName not found in pl-core.js');
const ctx = { String };
vm.createContext(ctx);
vm.runInContext(core.slice(start, end).replace(/^const /gm, 'var '), ctx);

const cases = JSON.parse(fs.readFileSync('scripts/scratch-pg/sign_name_cases.json', 'utf8'));
let n = 0;
for (const c of cases) {
  const got = ctx.signName(c.name, c.style, c.lw);
  assert.equal(got, c.want, `${JSON.stringify(c.name)} ${c.style} lw=${c.lw}`);
  n++;
}
assert.deepEqual([...ctx.SIGN_STYLES], ['initial_last', 'first', 'full', 'first_initial']);
console.log(`ok  ${n} sign-off name cases`);
