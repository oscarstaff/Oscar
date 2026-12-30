// Tests: a payment added on the class day goes to the course the student enrolled in most recently (pl-firstaid.js, pl-students.js). Real functions, fake database. No network.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const fa = fs.readFileSync('pipeline/pl-firstaid.js', 'utf8'), st = fs.readFileSync('pipeline/pl-students.js', 'utf8');
const lift = (s, name) => { const m = new RegExp('(async )?function ' + name + '\\(').exec(s); assert.ok(m, name); let d = 0, i = s.indexOf(') {', m.index) + 2; for (let j = i; ; j++) { if (s[j] === '{') d++; else if (s[j] === '}' && --d === 0) return s.slice(m.index, j + 1); } };
const L = { sel: [], ins: [], queue: [], err: [], forms: [] }; let rows = [], fail = false;
const ctx = { console, Object, String, Promise, ME: { name: 'Test Staff' }, sydToday: () => '2026-12-22', payMethodOpts: () => [], payMethodHelp: () => '', canPay: () => false, enrClosed: () => false, ENR_CLOSED_WARN: '', fullName: s => s.first_name + ' ' + s.last_name,
  esc: v => String(v).replace(/</g, '&lt;'), qualName: id => ({ fa: 'First Aid', c3: '<Cert III' }[id] || ''), payDoneMsg: () => '', toast() {}, render() {}, showError: e => L.err.push(e.message), queuePayment: async (e, p) => { L.queue.push([e, p]); },
  sel: async (t, q) => { L.sel.push([t, q]); if (fail) throw new Error('no connection'); return rows; }, ins: async (t, r) => { L.ins.push([t, r]); return { id: 'p1' }; }, formModal: (title, f, save, label, extra) => { L.forms.push({ title, save, extra }); return {}; } };
vm.createContext(ctx); vm.runInContext([lift(fa, 'newestEnrolment'), lift(fa, 'bookingPay'), lift(st, 'paymentForm'), 'var VS = { ready: false }, vsBookingChoices = () => null; var payFoundFields = () => [], payFoundWire = () => {}, payFoundRead = v => ({ pay: v, extra: {} }), payFoundSaved = () => false; var pdAsk = async () => true, splitField = {}, splitWire = () => {}, cashMailAfter = p => { cashAsked = p; }, cashAsked = null;'].join('\n'), ctx);
const x = { student_id: 's1', name: 'Test Person', enrolment_id: 'old', nex_students: { first_name: 'Test', last_name: 'Person' } }, pay = b => vm.runInContext('bookingPay', ctx)({ kind: 'full' }, x, b || {}, () => { L.after = true; });
let n = 0; const T = async (name, f) => { for (const k of ['sel', 'ins', 'queue', 'err', 'forms']) L[k].length = 0; L.after = false; fail = false; await f(); n++; console.log('ok  ' + name); };
await T('asks for the newest live enrolment, saves the payment on it, puts it in the queue and redraws the row', async () => {
  rows = [{ id: 'e2', student_id: 's1', qualification_id: 'fa' }]; await pay();
  assert.equal(L.sel[0][0], 'nex_enrolments'); assert.match(L.sel[0][1], /student_id=eq\.s1&deleted_at=is\.null&order=enrolled_on\.desc\.nullslast,created_at\.desc&limit=1$/);
  assert.match(L.forms[0].extra, /goes to <b>First Aid<\/b>, the course they enrolled in most recently/);
  await L.forms[0].save({ amount: 125, method: 'Cash' }, {}); assert.deepEqual([L.ins[0][0], L.ins[0][1].student_id, L.ins[0][1].enrolment_id, L.ins[0][1].amount], ['nex_payments', 's1', 'e2', 125]); assert.deepEqual(L.queue, [['e2', 'p1']]); assert.equal(L.after, true); assert.equal(ctx.cashAsked[0].id, 'p1', 'asks about the cash receipt email');
});
await T('the course name is escaped, and an enrolment with no course says so', async () => { rows = [{ id: 'e', qualification_id: 'c3' }]; await pay(); assert.ok(L.forms[0].extra.includes('&lt;Cert III')); rows = [{ id: 'e', qualification_id: null }]; await pay(); assert.match(L.forms[1].extra, /no course chosen yet/); });
await T('no enrolment at all: the form says so and it is saved on the student', async () => { rows = []; await pay(); assert.match(L.forms[0].extra, /no enrolment yet/); await L.forms[0].save({ amount: 1 }, {}); assert.equal(L.ins[0][1].enrolment_id, null); assert.equal(L.queue.length, 0); });
await T('the courses cannot be read: an error, no form, and the button works again', async () => { fail = true; const b = {}; await pay(b); assert.deepEqual(L.err, ['no connection']); assert.equal(L.forms.length, 0); assert.equal(b.disabled, false); });
await T('a double click opens one form', async () => { rows = [{ id: 'e2', qualification_id: 'fa' }]; const b = {}; await Promise.all([pay(b), pay(b)]); assert.equal(L.forms.length, 1); });
await T('the student record form is unchanged, and the class page has no other way to add a payment', () => { ctx.paymentForm({ student: { first_name: 'A', last_name: 'B' }, enrolment: { id: 'z' } }); assert.equal(L.forms[0].extra, ''); assert.equal((fa.match(/paymentForm\(/g) || []).length, 1); assert.ok(fa.includes('bookingPay(cur, x, b, () => payDone(x))')); });
await T('the enrolment email is no longer held for students, and the New lead tick works for someone already in Yatra too', async () => {
  assert.ok(!/WELCOME_PAUSED|Paused for students/.test(st)); const sec = lift(st, 'welcomeSection'); assert.ok(!/isStudent|disabled/.test(sec)); assert.ok(sec.includes('lockIf(mine, LOCK.welcome)'), 'still only for the Enrolment team');
  assert.ok(st.includes('send_welcome ? await queueWelcomeNote(existing.id, existing.email)') && st.includes('send_welcome && enOk ? await queueWelcomeNote(s.id, stu.email)'));
  const calls = []; ctx.api = async (p, o) => { calls.push([p, o.body.p_student]); if (fail) throw new Error('closed'); }; vm.runInContext(lift(st, 'queueWelcomeNote'), ctx);
  assert.match(await ctx.queueWelcomeNote('s1', 'a@example.test'), /queued to send/); assert.deepEqual(calls, [['rpc/nex_queue_welcome', 's1']]);
  assert.match(await ctx.queueWelcomeNote('s1', null), /No email address/); assert.equal(calls.length, 1); fail = true; assert.match(await ctx.queueWelcomeNote('s1', 'a@example.test'), /could not be queued: closed/);
});
console.log('\ntest-classpay: all ' + n + ' tests passed');
