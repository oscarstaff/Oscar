// Tests: the possible duplicate payment warnings (pl-payments.js pd*). Real functions, fake database. Made-up data, no network.
import fs from 'node:fs'; import vm from 'node:vm'; import assert from 'node:assert/strict';
const py = fs.readFileSync('pipeline/pl-payments.js', 'utf8'), st = fs.readFileSync('pipeline/pl-students.js', 'utf8');
const code = py.slice(py.indexOf('const PD_DAYS = 3'), py.indexOf('/* only one of them is on the statement.'));
let db = [], enr = [], refs = [], diff = [], bad = null; const L = [];
let can = true, me = 'u9'; const ctx = { console, ME: { viewOnly: false }, canVerify: () => can, payMine: p => p.created_uid === me, Object, Set, Map, Promise, Date, Math, TZ: 'Australia/Sydney', document: { addEventListener() {} }, SR: {}, location: {}, payCents: n => Math.round(n * 100) / 100, inList: a => '(' + a.join() + ')', money: v => '$' + v, esc: v => String(v == null ? '' : v).replace(/</g, '&lt;'), fmtDate: d => d,
  sel: async (t, q) => { L.push([t, q]); if (bad) throw bad; if (t === 'nex_payment_different') return diff; if (t === 'nex_enrolments') return enr; if (t === 'nex_refunds') return refs;
    const e = /[&?]enrolment_id=eq\.(\w+)/.exec(q), s = /student_id=eq\.(\w+)/.exec(q), a = /amount=eq\.([\d.]+)/.exec(q); return db.filter(p => !p.voided_at && (!e || p.enrolment_id === e[1]) && (!s || p.student_id === s[1]) && (!a || p.amount === Number(a[1])) && (!/student_id=is\.null/.test(q) || !p.student_id)); } };
vm.createContext(ctx); vm.runInContext(code + '\nthis.X = { PD, pdSame, pdFind, pdOver, pdMark, pdTag, pdKey, pdDay, pdList };', ctx); const X = ctx.X;
const P = (id, o) => Object.assign({ id, student_id: 's1', enrolment_id: 'e1', amount: 200, paid_on: '2026-12-25', method: 'Bank transfer', reference: '', payer_name: 'Test Person', verify_status: 'pending_verification', voided_at: null }, o);
let n = 0; const T = async (name, f) => { db = []; enr = []; refs = []; diff = []; bad = null; L.length = 0; X.PD.off = false; await f(); n++; console.log('ok  ' + name); };
await T('what counts as a match', () => {
  const a = P('a'), y = o => X.pdSame(a, P('b', o));
  assert.equal(y({}), true); assert.equal(y({ paid_on: '2026-12-28', method: 'Card' }), true, '3 days, another method'); assert.equal(y({ paid_on: '2026-12-29' }), false, '4 days'); assert.equal(y({ amount: 201 }), false); assert.equal(y({ student_id: 's2' }), false);
  assert.equal(y({ voided_at: 'x' }), false); assert.equal(y({ verify_status: 'rejected' }), false, 'Money not found does not count'); assert.equal(X.pdSame(a, a), false);
  assert.equal(X.pdSame(P('a', { reference: 'R1' }), P('b', { reference: 'R2' })), false, 'two references are two payments'); assert.equal(X.pdSame(P('a', { reference: 'r1 ' }), P('b', { reference: 'R1' })), true); assert.equal(X.pdSame(P('a', { reference: 'R1' }), P('b')), true);
  assert.equal(y({ student_id: null, payer_name: ' test  PERSON' }), true, 'an unmatched one in the same name'); assert.equal(y({ student_id: null, payer_name: '' }), false);
});
await T('adding: read now, over the new year too', async () => { db = [P('old', { paid_on: '2026-12-30' }), P('gone', { voided_at: 'x' })]; const hit = await X.pdFind(P(undefined, { paid_on: '2027-01-02' })); assert.deepEqual(Array.from(hit, p => p.id), ['old']); assert.match(L[0][1], /paid_on=gte\.2026-12-30&paid_on=lte\.2027-01-05/); });
await T('the fee: only when something was paid before and it goes past the fee; refunds and Money not found are taken off', async () => {
  enr = [{ fee: 500 }]; db = []; assert.equal(await X.pdOver(P(undefined, { amount: 900 })), null, 'first payment');
  db = [P('a', { amount: 400 })]; assert.deepEqual({ ...await X.pdOver(P(undefined, { amount: 200 })) }, { fee: 500, now: 600 }); assert.equal(await X.pdOver(P(undefined, { amount: 100 })), null, 'exactly the fee');
  refs = [{ amount: 100 }]; assert.equal(await X.pdOver(P(undefined, { amount: 200 })), null); refs = []; db[0].verify_status = 'rejected'; assert.equal(await X.pdOver(P(undefined, { amount: 200 })), null); enr = [{ fee: null }]; db[0].verify_status = 'confirmed'; assert.equal(await X.pdOver(P(undefined)), null, 'no fee set');
});
await T('the tag is on both, and goes when Accounts say they are different', async () => {
  const l = [P('a'), P('b'), P('c', { amount: 50 })]; await X.pdMark(l, true); assert.match(X.pdTag(l[0]), /Possible duplicate/); assert.match(X.pdTag(l[1]), /Possible duplicate/); assert.equal(X.pdTag(l[2]), '');
  diff = [{ payment_a: 'a', payment_b: 'b' }]; await X.pdMark(l); assert.equal(X.pdTag(l[0]), ''); db = l; assert.equal((await X.pdFind(l[0])).length, 0, 'nor is it asked again when verifying');
});
await T('before the database step is run the warnings still work', async () => { const l = [P('a'), P('b')]; bad = Object.assign(new Error('x'), { status: 404 }); await X.pdMark(l, true); assert.equal(X.PD.off, true); assert.match(X.pdTag(l[0]), /Possible duplicate/); });
await T('asked in both forms, when linking and when verifying; never for a payment saved as Money not found', () => {
  assert.equal((py.match(/if \(found !== 'money' && !await pdAsk\(m, row\)\) return false;/g) || []).length, 1); assert.equal((st.match(/if \(found !== 'money' && !await pdAsk\(m, row\)\) return false;/g) || []).length, 1);
  assert.match(py, /!await pdConfirmLink\(st, hit, over\)\) return;/); assert.match(py, /Are there two of these on the bank statement\?/);
});
await T('Verify is on the warning itself: for Accounts, on one still waiting, never on your own', () => {
  const v = o => /data-pdv="a"/.test(X.pdList([P('a', o)], true)); assert.equal(v({ created_uid: 'u1' }), true); assert.equal(v({ created_uid: 'u1', verify_status: 'confirmed' }), false);
  assert.equal(v({ created_uid: 'u9' }), false); assert.match(X.pdList([P('a', { created_uid: 'u9' })], true), /You added this one, so someone else has to verify it/); can = false; assert.equal(v({ created_uid: 'u1' }), false); can = true; ctx.ME.viewOnly = true; assert.equal(v({ created_uid: 'u1' }), false); ctx.ME.viewOnly = false;
  assert.ok(!/data-pdv/.test(X.pdList([P('a')])), 'not in the verify question, which has its own buttons'); assert.equal((py.match(/pdWire\((b|m\.el), /g) || []).length, 3);
});
console.log('\ntest-paydup: all ' + n + ' tests passed');
