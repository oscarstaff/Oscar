// Tests: Payments > To check > Wrong student list. No network, made-up ids.
import fs from 'node:fs'; import vm from 'node:vm'; import assert from 'node:assert/strict';
const read = f => fs.readFileSync(f, 'utf8'), py = read('pipeline/pl-payments.js'), sql = read('scripts/sql/payment-move-list.sql');
const cut = a => { const i = py.indexOf(a); assert.ok(i > 0, a); return py.slice(i, py.indexOf('\n}\n', i) + 2); };
const ctx = vm.createContext({ payTransferMine: r => r.requested_uid === 'me' }); vm.runInContext(cut('function pmlState('), ctx);
const st = (o, req, enrs) => { ctx.a = [{ to_student_id: 's2' }, o, req, enrs || ['e']]; return vm.runInContext('pmlState(...a)', ctx); }, P = { student_id: 's1' };
assert.equal(st(null), 'gone'); assert.equal(st({ student_id: 's1', voided_at: 'x' }), 'gone'); assert.equal(st({ student_id: 's2' }), 'moved');
assert.equal(st(P), 'ask'); assert.equal(st(P, null, []), 'course'); assert.equal(st(P, { to_student_id: 's2', requested_uid: 'me' }), 'mine', 'whoever asked cannot approve');
assert.equal(st(P, { to_student_id: 's2', requested_uid: 'them' }), 'approve'); assert.equal(st(P, { to_student_id: 's3', requested_uid: 'them' }), 'other');
assert.match(sql, /public\.nex_request_payment_transfer\(r\.payment_id, enr, r\.why, false, false\)/); assert.match(sql, /public\.nex_approve_payment_transfer\(x, null, false, false\)/, 'every row keeps the normal approval, with no override');
assert.equal((sql.match(/is_current_user_yatra_admin\(\)/g) || []).length, 3); assert.doesNotMatch(sql, /grant (insert|update|delete|all)/i); assert.doesNotMatch(sql, /insert into public\.nex_payment_move_list/, 'the list itself never goes in the repo');
assert.match(read('.github/workflows/check.yml'), /test-movelist\.mjs/);
console.log('wrong student list: ok');
