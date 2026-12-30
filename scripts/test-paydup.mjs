// Tests: the possible duplicate payment warnings (pl-payments.js pd*). Real functions, fake database. Made-up data, no network.
import fs from 'node:fs'; import vm from 'node:vm'; import assert from 'node:assert/strict';
const py = fs.readFileSync('pipeline/pl-payments.js', 'utf8'), st = fs.readFileSync('pipeline/pl-students.js', 'utf8');
const code = py.slice(py.indexOf('const PD_DAYS = 3'), py.indexOf('/* only one of them is on the statement.'));
let db = [], enr = [], refs = [], diff = [], bad = null; const L = [];
let can = true, me = 'u9'; const ctx = { console, ME: { viewOnly: false }, canVerify: () => can, payMine: p => p.created_uid === me, Object, Set, Map, Promise, Date, Math, TZ: 'Australia/Sydney', document: { addEventListener() {} }, SR: {}, location: {}, payCents: n => Math.round(n * 100) / 100, inList: a => '(' + a.join() + ')', money: v => '$' + v, esc: v => String(v == null ? '' : v).replace(/</g, '&lt;'), fmtDate: d => d,
  sel: async (t, q) => { L.push([t, q]); if (bad) throw bad; if (t === 'nex_payment_different') return diff; if (t === 'nex_enrolments') return enr; if (t === 'nex_refunds') return refs;
    const e = /[&?]enrolment_id=eq\.(\w+)/.exec(q), s = /student_id=eq\.(\w+)/.exec(q), a = /amount=eq\.([\d.]+)/.exec(q); return db.filter(p => !p.voided_at && (!e || p.enrolment_id === e[1]) && (!s || p.student_id === s[1]) && (!a || p.amount === Number(a[1])) && (!/student_id=is\.null/.test(q) || !p.student_id)); } };
vm.createContext(ctx); vm.runInContext(code + '\nthis.X = { PD, pdSame, pdFind, pdOver, pdMark, pdTag, pdKey, pdDay, pdList, shParse, shOther, shParts, shTag };', ctx); const X = ctx.X;
const P = (id, o) => Object.assign({ id, student_id: 's1', enrolment_id: 'e1', amount: 200, paid_on: '2026-12-25', method: 'Bank transfer', reference: '', payer_name: 'Test Person', verify_status: 'pending_verification', voided_at: null }, o);
let n = 0; const T = async (name, f) => { db = []; enr = []; refs = []; diff = []; bad = null; L.length = 0; X.PD.off = false; await f(); n++; console.log('ok  ' + name); };
await T('a link to one payment turns to the page it is on, once, and says so when it is not waiting any more', async () => {
  const f = py.slice(py.indexOf('async function pdTurn('), py.indexOf('function pdPoint(')), PY = { size: 50, page: 0 }, PD = { find: 'z' }; let said = 0, q = '', list = Array.from({ length: 70 }, (_, i) => ({ id: i === 63 ? 'z' : 'x' + i }));
  const turn = new Function('PY', 'PD', 'sel', 'toast', f + 'return pdTurn;')(PY, PD, async (t, x) => { q = x; return list; }, () => said++);
  assert.equal(await turn([{ id: 'x1' }], 'select=*,a(b)&order=paid_on.desc', () => true), true); assert.equal(PY.page, 1); assert.equal(PD.find, ''); assert.match(q, /^select=id&order=paid_on\.desc&limit=1000$/);
  PD.find = 'z'; assert.equal(await turn([{ id: 'z' }], '', () => true), false); assert.equal(PD.find, ''); PD.find = 'z'; assert.equal(await turn([], '', () => false), false); assert.equal(PD.find, 'z', 'a newer load looks for it');
  list = []; assert.equal(await turn([], '', () => true), false); assert.equal(said, 1); assert.match(st, /payStatusHtml\(p, true\)/);
});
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
await T('a shared payment is found from the whole amount, and the whole amount from a part', async () => {
  const note = 'Part of one $1,000 payment: Test Person $500, Sita Example $500.', part = (id, o) => P(id, Object.assign({ amount: 500, note }, o));
  assert.deepEqual({ ...X.shParse({ note: note + ' own words' }) }, { total: 1000, key: note }); assert.equal(X.shParse({ note: 'Part of one $x' }), null); assert.equal(X.shParse({}), null); assert.equal(X.shParse({ note: 'Part of one $1,000.50 payment: A $500.25, B $500.25. x' }).total, 1000.5); assert.match(X.shTag(part('a')), /Part of \$1000</); assert.equal(X.shTag(P('a')), ''); assert.equal(X.shTag(part('a', { voided_at: 'x' })), '');
  const keep = ctx.sel; let got = []; ctx.sel = async (t, q) => { L.push(q); return got; };
  got = [part('a'), part('b', { student_id: 's2' })]; const whole = async o => (await X.shOther(P(undefined, Object.assign({ amount: 1000 }, o)))).length;
  assert.equal(await whole({}), 2, 'for one of the two: both parts are shown'); assert.equal(await whole({ student_id: 's2', payer_name: 'Zed' }), 2); assert.equal(await whole({ student_id: null, payer_name: 'SITA' }), 2, 'their name as the payer'); assert.equal(await whole({ student_id: null, payer_name: '' }), 2, 'nobody named yet');
  assert.equal(await whole({ student_id: 's9', payer_name: 'Other Student' }), 0, 'another student with the same amount is a different payment'); assert.equal(await whole({ student_id: null, payer_name: 'Zed' }), 0);
  got.push(part('c', { student_id: 's8', payer_name: 'Third One', note: note.replace('Test Person', 'Third One').replace('Sita Example', 'Fourth One') })); assert.equal(await whole({}), 2, 'not the parts of somebody else’s payment'); got.pop(); await whole({}); assert.match(decodeURIComponent(L.at(-1)), /note=like\.Part of one \$1000 payment:\*&paid_on=gte\.2026-12-22&paid_on=lte\.2026-12-28&voided_at=is\.null&verify_status=neq\.rejected/);
  assert.deepEqual(Array.from(await X.shParts(part('a')), p => p.id), ['b']);
  const w = o => P('w', Object.assign({ amount: 1000 }, o)); for (const [o, n1] of [[{}, 1], [{ student_id: null, payer_name: 'Zed' }, 0], [{ student_id: null, payer_name: '' }, 1], [{ student_id: 's9', payer_name: 'sita  example' }, 1], [{ student_id: 's9', payer_name: 'Zed' }, 0], [{ note }, 0]]) { got = [w(o)]; assert.equal((await X.shOther(part('a'))).length, n1, JSON.stringify(o)); }
  got = [w({ student_id: 's2', payer_name: 'Zed' })]; assert.equal((await X.shOther(Object.assign({ _ids: ['s1', 's2'] }, part(undefined)))).length, 1); ctx.sel = keep;
});
await T('the shared question is asked when adding, linking and verifying', () => { assert.equal((py.match(/await shOk\((p|as), /g) || []).length, 2); assert.match(py, /shOk\(as, 'Yes, link it'\)/); assert.match(py, /if \(!await pdAsk\(m, Object\.assign\(\{ _ids/); assert.match(py, /p\.verify_status === 'confirmed' && !shParse\(p\)\) b\.push\(btn\('split'/); });
console.log('\ntest-paydup: all ' + n + ' tests passed');
