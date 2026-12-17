// Tests: Add lead refuses a lead whose email AND phone are already on someone in Yatra (pipeline/pl-students.js).
// Functions are lifted from the real file and run against a fake database call. No network.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const file = 'pipeline/pl-students.js', src = fs.readFileSync(file, 'utf8');
function lift(name) {
  const a = src.includes('async function ' + name + '(') ? 'async function ' : 'function ', start = src.indexOf(a + name + '(');
  assert.ok(start >= 0, name + ' not found');
  let depth = 0, end = -1;
  for (let j = src.indexOf('{', start); j < src.length; j++) { if (src[j] === '{') depth++; else if (src[j] === '}' && --depth === 0) { end = j + 1; break; } }
  return src.slice(start, end);
}
const calls = [];
const ctx = { Array, Set, encodeURIComponent, String, ctReady: async () => true, esc: s => String(s).replace(/</g, '&lt;'), fullName: s => s.first_name + ' ' + s.last_name,
  sel: async (t, q) => { calls.push([t, q]); return ctx.ROWS || []; } };
vm.createContext(ctx); ctx.REF = { quals: [] };
vm.runInContext(['findSameContact', 'sameContactBox', 'defaultQual'].map(lift).join('\n'), ctx);
const find = v => vm.runInContext('findSameContact', ctx)(v);

let n = 0; const T = async (name, f) => { calls.length = 0; ctx.ROWS = []; await f(); n++; console.log('ok  ' + name); };

await T('the lookup needs BOTH an email and a phone, and asks the database for both at once (and=(or(emails),or(phones)))', async () => {
  await find({ email: 'a@b.com', phone: '0412345678' });
  assert.equal(calls.length, 1); const q = calls[0][1];
  assert.ok(q.includes('deleted_at=is.null'));
  assert.ok(q.includes('&and=(or(email.eq.a%40b.com,email2.eq.a%40b.com),or(phone.eq.0412345678,phone2.eq.0412345678))'), q);
});
await T('with only an email, or only a phone, it asks nothing and finds nothing (those only warn, as before)', async () => {
  assert.equal((await find({ email: 'a@b.com' })).length, 0); assert.equal((await find({ phone: '0412345678' })).length, 0);
  assert.equal((await find({ email: 'a@b.com', phone: '123' })).length, 0, 'a phone under 8 digits does not count');
  assert.equal(calls.length, 0);
});
await T('a second email and a second phone are checked against both of the other person\'s', async () => {
  await find({ email: 'a@b.com', email2: 'c@d.com', phone: '0412345678', phone2: '0298765432' });
  const q = calls[0][1];
  for (const x of ['email.eq.a%40b.com', 'email2.eq.a%40b.com', 'email.eq.c%40d.com', 'email2.eq.c%40d.com', 'phone.eq.0412345678', 'phone2.eq.0412345678', 'phone.eq.0298765432', 'phone2.eq.0298765432']) assert.ok(q.includes(x), x);
});
await T('the person found comes back, and the red box names them with a link and no way past it', async () => {
  ctx.ROWS = [{ id: 'u1', first_name: 'Test', last_name: 'Person' }];
  const d = await find({ email: 'a@b.com', phone: '0412345678' }); assert.equal(d.length, 1);
  const body = { prepended: null, prepend(el) { this.prepended = el; } }, yellow = { removed: false, remove() { this.removed = true; } };
  const el = { made: null }; ctx.document = { createElement: () => { const e = { attrs: {}, style: {}, className: '', setAttribute(k, v) { this.attrs[k] = v; } }; el.made = e; return e; } };
  ctx.$ = (sel, root) => sel === '.nx-warnbox' ? yellow : sel === '.nx-samebox' ? null : body;
  vm.runInContext('sameContactBox', ctx)({ el: {} }, d);
  assert.equal(el.made.className, 'nx-err nx-samebox'); assert.equal(el.made.attrs.role, 'alert'); assert.equal(body.prepended, el.made); assert.equal(yellow.removed, true, 'the yellow warning goes');
  assert.match(el.made.innerHTML, /Not added\./); assert.match(el.made.innerHTML, /<a href="#\/students\/u1">Test Person<\/a> is already in Yatra with this same email and phone/);
  assert.ok(!/Press Add lead again/.test(el.made.innerHTML), 'no override');
});
await T('wiring: Add lead checks it before the old yellow warning and before anything is inserted, and stops there', () => {
  const save = src.slice(src.indexOf("tidyStudent(stu); checkEmail2(stu, m);"), src.indexOf("const s = await ins('nex_students'"));
  assert.ok(save.includes('const same = await findSameContact(stu);'));
  assert.ok(/if \(same\.length\) \{ sameContactBox\(m, same\); return false; \}/.test(save), 'it returns false before the insert');
  assert.ok(save.indexOf('findSameContact') < save.indexOf('if (!warned)'), 'checked before the soft warning, and not skipped when the warning was already shown');
  assert.ok(!/ins\('nex_students'/.test(save), 'nothing is inserted before the check');
  assert.equal((src.match(/ins\('nex_students'/g) || []).length, 1, 'Add lead is the only place a lead is created from the client');
  const ix = fs.readFileSync('index.html', 'utf8'); assert.ok(Number(/nex\.html\?v=(\d+)/.exec(ix)[1]) >= 269);
});
await T('a lead with no qualification gets the AIN course and its standard fee; an existing person does not', () => {
  const dq = vm.runInContext('defaultQual', ctx);
  ctx.REF.quals = [{ id: 'q1', code: 'CERT3-IS', name: 'Certificate III', active: true }, { id: 'q2', code: 'AIN-PLACEHOLDER', name: 'AIN course (Cert III or IV)', active: true, default_fee: '1500.00' }];
  assert.equal(dq().id, 'q2');
  ctx.REF.quals = [{ id: 'q3', code: 'X', name: 'AIN course (Cert III or IV)', active: true }]; assert.equal(dq().id, 'q3', 'falls back to the name');
  ctx.REF.quals = [{ id: 'q2', code: 'AIN-PLACEHOLDER', name: 'AIN', active: false }]; assert.equal(dq(), null, 'an inactive AIN course is not used');
  const nb = src.slice(src.indexOf('if (qualification_id || fee != null) {'), src.indexOf('if (!stu.first_name)'));
  assert.ok(!/defaultQual/.test(nb), 'the existing-person branch never defaults');
  const mk = src.slice(src.indexOf("tidyStudent(stu); checkEmail2(stu, m);"), src.indexOf("go('#/students/' + s.id);"));
  assert.ok(/const dq = !qualification_id \? defaultQual\(\) : null, qid = qualification_id \|\| \(dq && dq\.id\) \|\| null, efee = \(fee == null && dq && dq\.default_fee != null\) \? Number\(dq\.default_fee\) : fee;/.test(mk));
  assert.ok(/qualification_id: qid, fee: efee/.test(mk), 'the enrolment uses the defaulted values');
  assert.ok(/if \(!qid\) setTimeout\(\(\) => qualPrompt/.test(src), 'the which-qualification prompt only when there is still none');
});
console.log('\ntest-leaddup: all ' + n + ' tests passed');
