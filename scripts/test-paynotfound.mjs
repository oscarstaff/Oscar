// Tests: Money not found and Student not found on the Record payment forms (pl-students.js, pl-payments.js). Real functions, fake page and database. No network.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const st = fs.readFileSync('pipeline/pl-students.js', 'utf8'), py = fs.readFileSync('pipeline/pl-payments.js', 'utf8');
const lift = (s, name) => { const m = new RegExp('(async )?function ' + name + '\\(').exec(s); assert.ok(m, name); let d = 0; for (let j = s.indexOf(') {', m.index) + 2; ; j++) { if (s[j] === '{') d++; else if (s[j] === '}' && --d === 0) return s.slice(m.index, j + 1); } };
const L = { ins: [], queue: [], toast: [], err: [], form: null }; let back = {}, picked = null, enr = [];
const els = {}; const el = id => els[id] || (els[id] = { value: '', hidden: false, parentElement: {}, closest: () => ({}), addEventListener(t, f) { this['on' + t] = f; }, setAttribute() {} });
const ctx = { console, Object, String, Promise, RegExp, ME: { name: 'Test Staff' }, sydToday: () => '2026-12-22', payMethodOpts: () => [], payMethodHelp: () => '', canPay: () => false, enrClosed: () => false, ENR_CLOSED_WARN: '', fullName: s => s.first_name, esc: String, qualName: () => '', idBoxHtml: () => '', selectOpts: () => '',
  payDoneMsg: () => 'Payment recorded', toast: m => L.toast.push(m), render() {}, showError: e => L.err.push(e.message), queuePayment: async (...a) => { L.queue.push(a); }, fieldError: (k, m) => Object.assign(new Error(m), { field: k }), $: id => el(id),
  sel: async () => enr, ins: async (t, r) => { L.ins.push([t, JSON.parse(JSON.stringify(r))]); return Object.assign({ id: 'p1', verify_status: r.verify_status }, back); }, identityLookup: (m, c) => { ctx.cfg = c; return { get: () => picked }; },
  formModal: (title, fields, save) => (L.form = { title, fields, save, el: {} }) };
vm.createContext(ctx);
vm.runInContext([st.slice(st.indexOf('const payFoundFields ='), st.indexOf('/* the reason shows only for Money')).replace('const ', 'var '), ...['payFoundWire', 'payFoundRead', 'payFoundSaved', 'paymentForm'].map(n => lift(st, n)), lift(py, 'globalAddPayment'), 'var VS = { ready: false }, vsIsClassPick = () => false; var pdAsk = async () => true, splitField = { k: "split_on" }, splitWire = m => { m.split = { draw() {} }; }, cashMailAfter = () => {};'].join('\n'), ctx);
let n = 0; const T = async (name, f) => { L.ins.length = L.queue.length = L.toast.length = L.err.length = 0; back = {}; picked = null; enr = []; for (const k in els) delete els[k]; await f(); n++; console.log('ok  ' + name); };
const S = { id: 's1', first_name: 'Test' }, E = { id: 'e1' };
await T('money not found on a student: saved as rejected with the reason, on the course, in no queue, and said plainly', async () => {
  ctx.paymentForm({ student: S, enrolment: E }); await L.form.save({ amount: 200, method: 'Bank transfer', found: 'money', found_why: 'not on the statement' });
  const r = L.ins[0][1]; assert.deepEqual([r.verify_status, r.verify_note, r.student_id, r.enrolment_id], ['rejected', 'not on the statement', 's1', 'e1']); assert.ok(!('found' in r) && !('found_why' in r)); assert.equal(L.queue.length, 0); assert.deepEqual(L.toast, ['Saved as Not received. It does not count as paid.']);
});
await T('no reason: refused, nothing saved', async () => { ctx.paymentForm({ student: S }); await assert.rejects(L.form.save({ amount: 1, found: 'money', found_why: null }), e => e.field === '#f_found_why'); assert.equal(L.ins.length, 0); });
await T('cash marked Money not found: refused, nothing saved', async () => { ctx.paymentForm({ student: S }); await assert.rejects(L.form.save({ amount: 1, method: 'Cash', found: 'money', found_why: 'x' }), /Cash cannot be marked/); assert.equal(L.ins.length, 0); });
await T('if the database did not keep the mark, an error box says so instead of a success message', async () => { back = { verify_status: 'confirmed' }; ctx.paymentForm({ student: S }); await L.form.save({ amount: 1, found: 'money', found_why: 'x' }); assert.equal(L.toast.length, 0); assert.match(L.err[0], /could not mark it/); });
await T('found: exactly as before, no status is sent', async () => { ctx.paymentForm({ student: S, enrolment: E }); await L.form.save({ amount: 1, found: 'yes', found_why: null }); assert.ok(!('verify_status' in L.ins[0][1])); assert.equal(L.queue.length, 1); assert.deepEqual(L.toast, ['Payment recorded']); });
await T('Student not found is offered only where the student is not known yet; the reason shows only for Money not found', () => {
  const ids = () => Array.from(L.form.fields.find(f => f.k === 'found').options, o => o.id).join(); ctx.paymentForm({ student: S }); assert.equal(ids(), 'yes,money'); assert.equal(els['#f_found_why'].parentElement.hidden, true); els['#f_found'].value = 'money'; els['#f_found'].onchange(); assert.equal(els['#f_found_why'].parentElement.hidden, false);
  ctx.globalAddPayment(); assert.equal(ids(), 'yes,money,student');
});
await T('student not found: saved on the payer name with no student, and says where it is', async () => { ctx.globalAddPayment(); await L.form.save({ payer_name: 'Someone', amount: 50, found: 'student' }); const r = L.ins[0][1]; assert.deepEqual([r.payer_name, r.student_id, r.enrolment_id], ['Someone', null, null]); assert.match(L.toast[0], /under Unmatched/); });
await T('a student is picked but Student not found is chosen: refused', async () => { picked = S; ctx.globalAddPayment(); await assert.rejects(L.form.save({ amount: 1, found: 'student' }), /You picked Test/); assert.equal(L.ins.length, 0); });
await T('money not found from the Payments page: no queue row', async () => { ctx.globalAddPayment(); enr = [E]; picked = S; await ctx.cfg.onChange(S); await L.form.save({ amount: 1, found: 'money', found_why: 'x' }); assert.equal(L.ins[0][1].enrolment_id, 'e1'); assert.equal(L.queue.length, 0); assert.match(L.toast[0], /Not received/); });
console.log('\ntest-paynotfound: all ' + n + ' tests passed');
