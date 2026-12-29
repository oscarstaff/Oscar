// Tests: book a class while adding a lead (newStudentForm and newLeadModal in pipeline/pl-students.js, the booking steps in pipeline/pl-classes.js).
// The real functions are lifted and run against a fake database that keeps the order of every call. No network, no browser.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const src = fs.readFileSync('pipeline/pl-students.js', 'utf8'), cls = fs.readFileSync('pipeline/pl-classes.js', 'utf8'), core = fs.readFileSync('pipeline/pl-core.js', 'utf8');
function lift(s, name) {
  const a = s.includes('async function ' + name + '(') ? 'async function ' : 'function ', start = s.indexOf(a + name + '(');
  assert.ok(start >= 0, name + ' not found');
  let depth = 0, end = -1;
  for (let j = s.indexOf(') {', start) + 2; j < s.length; j++) { if (s[j] === '{') depth++; else if (s[j] === '}' && --depth === 0) { end = j + 1; break; } }
  return s.slice(start, end);
}
const line = (s, start) => { const i = s.indexOf(start); assert.ok(i >= 0, start + ' not found'); return s.slice(i, s.indexOf('\n', i)).replace(/^const /, 'var '); };
const between = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); assert.ok(i >= 0 && j > i, a + ' not found'); return s.slice(i, j); };

const TODAY = '2026-12-23', DAY = { id: 'cs1', class_date: '2026-12-24', kind: 'full', seats: 30, taken: 3 }, FULL = { id: 'cs2', class_date: '2026-12-29', kind: 'full', seats: 30, taken: 30 };
const OLD = { id: 'p9', first_name: 'Old', last_name: 'Sample', phone: '0400000011', email: 'old@example.com' };
let W, X, m;   /* W = what happened, in order; X = what the fake database answers */
const wrote = () => W.filter(x => x[0] !== 'sel' && x[0] !== 'ask'), order = () => wrote().filter(x => ['ins', 'upd', 'rpc'].includes(x[0])).map(x => x[1]), rows = t => W.filter(x => x[0] === 'ins' && x[1] === t).map(x => x[2]);
const fail = k => { if (X.fail[k]) throw new Error(X.fail[k]); };
const ctx = { console, Array, Set, Map, String, Number, Object, Promise, Error, JSON, encodeURIComponent, ME: { name: 'Test Staff' }, PS: { ready: true, plc: true }, FE: { ready: true }, CT: { ready: true }, existing: null, lk: null, warned: false,
  REF: { quals: [] }, sydToday: () => TODAY, defaultQual: () => ({ id: 'ain', name: 'AIN course', default_fee: '1500' }), nlCareWork: x => x.cw === 'yes' ? true : null, qualPrompt() {},
  fullName: s => [s.first_name, s.last_name].filter(Boolean).join(' '), ctTxt: v => String(v == null ? '' : v).trim(), fmtDay: d => ({ wd: d === '2026-12-24' ? 'Thu' : 'Tue', dm: Number(d.slice(8)) + ' Dec' }),
  fieldError: (k, msg) => Object.assign(new Error(msg), { field: k }), tidyStudent: v => v, checkPhone: v => v, checkEmail() {}, checkEmail2() {}, $: () => null,
  findSameContact: async () => { W.push(['sel', 'same']); return X.same; }, findDupes: async () => { W.push(['sel', 'dupes']); return X.dupes; }, sameContactBox: () => W.push(['box', 'same']), dupeBox: (a, d, t) => W.push(['box', 'dupe', t]), returnNoBox: (...a) => W.push(['box', 'return', a[4]]),
  confirmBox: async t => { W.push(['ask', t]); return X.sayYes; }, toast: t => W.push(['toast', t]), go: h => W.push(['go', h]), showError: e => W.push(['error', e.message, m.gone]), setTimeout: f => X.later.push(f),
  sel: async (t, q) => { W.push(['sel', t, q]); if (/course_type/.test(q)) { fail('course'); return [{ course_type: X.course }]; } if (t === 'nex_class_bookings') { fail('onday'); return X.on; } if (t === 'nex_enrolments') return X.have; return [{ outside_sydney: false }]; },
  selAll: async (t, q) => { fail('seats'); return Array.from({ length: /cs2/.test(q) ? 30 : X.taken }, () => ({ status: 'booked' })).concat({ status: 'cancelled' }); },
  ins: async (t, r, none) => { W.push(['ins', t, r]); fail(t); return none ? null : { id: { nex_students: 'new1', nex_enrolments: 'enr1' }[t] }; },
  upd: async (t, q, p) => { W.push(['upd', t, p, q]); fail('upd'); },
  api: async (p, o) => { W.push(['rpc', p, o.body]); fail(p); return { json: async () => X.rpc }; } };
vm.createContext(ctx); { const u_ = fs.readFileSync('pipeline/pl-ui.js', 'utf8'); vm.runInContext(u_.slice(u_.indexOf('const TAKES_GROUPS'), u_.indexOf('function classNeedLabel(')).replace(/^const (\w+) =/gm, 'var $1 =').replace(', TAKES_CLASS =', '; var TAKES_CLASS ='), ctx); }
vm.runInContext([line(cls, 'const BK_OFF'), line(cls, 'const bkOff'), line(cls, 'const bkDayShort'), ...['bkDayLabel', 'bkOnDay', 'bkFullOk', 'bkInsert', 'psCourseOf', 'psSaveCourse'].map(f => lift(cls, f)),
  line(src, 'const nlBtnText'), line(src, 'const nlWhy'), line(src, 'const NL_BOOK_AGAIN'), lift(src, 'queueWelcomeNote'), lift(src, 'nlBook'), lift(src, 'nlOpen'),
  between(src, 'const save = async (v, m) => {', '  /* first name is checked in save()').replace('const save = ', 'SAVE = ')].join('\n'), ctx);
const form = { first_name: 'Sita', last_name: 'Example', phone: '0400000099', email: 'sita@example.com', email2: null, phone2: null, agent_id: null, referred_by: null, outside_sydney: false, course_type: 'full', qualification_id: null, fee: null, class_needed: 'full', placement_status: 'plc_interested', send_welcome: false, class_day: 'cs1' };
/* the main button, as openModal runs it: off while it saves, and off for good once the form has closed */
const start = (o, person) => { W = []; X = Object.assign({ same: [], dupes: [], on: [], have: [], course: null, sayYes: true, taken: 3, rpc: { ok: true, reason: 'restarted' }, fail: {}, later: [] }, o); ctx.PS.ready = ctx.FE.ready = true; ctx.warned = false; ctx.lk = { get: () => person || null };
  m = { el: {}, days: [DAY, FULL], cw: '', gone: false, off: false, close() { if (!this.gone) { this.gone = true; W.push(['close']); } } }; };
async function press(v) {
  if (m.off) return null;
  m.off = true; const me = m; let err = null;
  try { if (await ctx.SAVE(Object.assign({}, form, v), me) !== false) me.close(); } catch (e) { err = e; } finally { if (!me.gone) me.off = false; }
  X.later.splice(0).forEach(f => f()); return err;
}
const errors = () => W.filter(x => x[0] === 'error'), toasts = () => W.filter(x => x[0] === 'toast').map(x => x[1]);
const dayCode = between(src, "  const dy = $('#f_class_day', m.el), cn", '  /* the care work question shows for a course');
const selectOpts = (l, cur, blank) => '<option value="">' + blank + '</option>' + l.map(o => '<option value="' + o.id + '">' + o.label + '</option>').join('');
let n = 0; const T = async (name, f) => { await f(); n++; console.log('ok  ' + name); };

await T('a new lead: the person, the enrolment, the booking, in that order, the booking on that enrolment', async () => {
  start(); assert.equal(await press(), null); assert.deepEqual(order(), ['nex_students', 'nex_enrolments', 'nex_class_bookings']);
  const b = rows('nex_class_bookings')[0]; assert.deepEqual({ ...b }, { session_id: 'cs1', student_id: 'new1', name: 'Sita Example', phone: '0400000099', email: 'sita@example.com', booking_type: 'student', status: 'booked', note: null, created_by: 'Test Staff', enrolment_id: 'enr1' });
  const p = rows('nex_students')[0]; assert.ok(!('class_day' in p) && !('enrolled_on' in p)); assert.equal(p.course_type, 'full'); assert.equal(p.first_contact_on, TODAY);
  const e = rows('nex_enrolments')[0]; assert.equal(e.enrolled_on, TODAY); assert.equal(e.year, 2026); assert.equal(e.qualification_id, 'ain'); assert.ok(!('has_first_aid' in e) && !('class_day' in e));
  assert.match(toasts()[0], /Booked into class on Thu 24 Dec\.$/); assert.equal(m.gone, true); assert.equal(errors().length, 0); assert.ok(!W.some(x => x[0] === 'rpc'), 'no email for the booking');
});
await T('no day picked: nothing is booked, and Course type is not asked for', async () => {
  start(); assert.equal(await press({ class_day: null, course_type: null }), null); assert.deepEqual(order(), ['nex_students', 'nex_enrolments']); assert.ok(!/class/i.test(toasts()[0])); assert.ok(!W.some(x => x[1] === 'nex_class_bookings'));
});
await T('Course type is required only with a day, and only once it exists; nothing is written', async () => {
  start(); let e = await press({ course_type: null }); assert.equal(e.field, 'course_type'); assert.equal(e.message, 'Choose Full course or Class only.'); assert.equal(W.length, 0);
  start(null, OLD); e = await press({ course_type: null, qualification_id: 'c3' }); assert.equal(e.field, 'course_type'); assert.equal(wrote().length, 0);
  start(); ctx.PS.ready = false; assert.equal(await press({ course_type: null }), null); assert.equal(rows('nex_class_bookings').length, 1);
});
await T('every check comes before the first write', async () => {
  start({ have: [{ id: 'e7' }] }, OLD); await press({ qualification_id: 'c3' });
  const first = W.findIndex(x => ['ins', 'upd', 'rpc'].includes(x[0])), at = f => W.findIndex(f); assert.ok(at(x => /course_type/.test(x[2])) < at(x => x[1] === 'nex_class_bookings') && at(x => x[0] === 'sel' && x[1] === 'nex_class_bookings') < first);
  start(); await press({ class_day: 'cs2' }); assert.deepEqual(W.slice(0, 4).map(x => x[1]), ['same', 'dupes', 'Class is full', 'nex_students']);
});
await T('a full class: Cancel saves nothing and the form stays; Book anyway books', async () => {
  for (const p of [null, OLD]) { start({ sayYes: false }, p); assert.equal(await press({ class_day: 'cs2', qualification_id: 'c3' }), null); assert.equal(wrote().length, 0); assert.equal(m.gone, false); assert.equal(m.off, false); X.sayYes = true; await press({ class_day: 'cs2', qualification_id: 'c3' }); assert.equal(rows('nex_class_bookings')[0].session_id, 'cs2'); }
});
await T('the seats are counted again when the button is pressed; if they cannot be, nothing is saved', async () => {
  start({ taken: 30, sayYes: false }); await press(); assert.ok(W.some(x => x[1] === 'Class is full'), 'the last seat went while the form was open'); assert.equal(wrote().length, 0);
  start({ fail: { seats: 'Offline' } }); assert.ok(await press()); assert.equal(wrote().length, 0); assert.equal(m.gone, false);
});
await T('Escape, the cross, Cancel or a press outside do not close the form while it saves', async () => {
  const ui = fs.readFileSync('pipeline/pl-ui.js', 'utf8'); assert.match(ui, /m\.leave = \(\) => \{ if \(!\(opt\.hold && m\.saving && Date\.now\(\) - m\.saving < 12000\)\) m\.close\(\); \};/); assert.equal((ui.match(/m\.leave\(\)/g) || []).length, 3); assert.match(ui, /top\.leave \? top\.leave\(\)/); assert.match(src, /title: 'New lead', wide: true, hold: true/);
});
await T('the same email and phone, or a likely match: nothing is saved, and the next press runs every check again', async () => {
  start({ same: [OLD] }); await press(); await press(); assert.equal(W.filter(x => x[1] === 'same' && x[0] === 'sel').length, 2); assert.equal(order().length, 0); assert.equal(m.gone, false);
  start({ dupes: [OLD] }); await press(); assert.deepEqual(W.at(-1), ['box', 'dupe', 'Press Add lead and book Thu 24 Dec again']); assert.equal(order().length, 0);
  X.fail.nex_students = 'No answer.'; assert.equal((await press()).message, 'No answer.'); assert.equal(m.gone, false); assert.equal(ctx.warned, false, 'the insert failed: the likely match is asked about again');
  X.fail = {}; await press(); assert.equal(rows('nex_enrolments').length, 0); await press(); assert.equal(rows('nex_class_bookings').length, 1); assert.equal(W.filter(x => x[0] === 'sel' && x[1] === 'same').length, 4);
});
await T('two presses make one lead and one booking, whether it worked or failed', async () => {
  start(); await Promise.all([press(), press()]); await press(); assert.deepEqual(order(), ['nex_students', 'nex_enrolments', 'nex_class_bookings']);
  start({ fail: { nex_class_bookings: 'No answer' } }); await press(); await press(); assert.deepEqual(order(), ['nex_students', 'nex_enrolments', 'nex_class_bookings']);
  start({ fail: { nex_enrolments: 'No answer' } }); await press(); await press(); assert.deepEqual(order(), ['nex_students', 'nex_enrolments'], 'the enrolment failed: the booking is not tried');
});
await T('the booking failed: the form closes, the record opens, then the error shows; never a toast', async () => {
  start({ fail: { nex_class_bookings: 'No answer' } }); assert.equal(await press({ send_welcome: true }), null);
  assert.deepEqual(W.slice(-3).map(x => x[0]), ['close', 'go', 'error']); assert.equal(W.at(-2)[1], '#/students/new1'); assert.equal(errors()[0][2], true); assert.equal(toasts().length, 0);
  assert.equal(errors()[0][1], 'The lead was added, but the class was not booked: No answer. Check their record, then press Book class. The enrolment email is queued to send.');
  start({ fail: { nex_enrolments: 'No answer.' } }); await press({ send_welcome: true }); assert.match(errors()[0][1], /^The lead was added, but the enrolment was not saved and the class was not booked: No answer\. .*The enrolment email was not sent\.$/); assert.ok(!W.some(x => x[0] === 'rpc'));
  start({ fail: { nex_enrolments: 'No answer.' } }); await press({ class_day: null }); assert.equal(m.gone, true); assert.match(errors()[0][1], /enrolment was not saved: No answer\. Check their record, then press Enrolment to add it\.$/);
});
await T('follow-ups that could not start are told after the form has closed, beside the booking', async () => {
  start({ fail: { 'rpc/nex_start_lead_cycle': 'No answer.' } }); ctx.FE.ready = false; await press(); assert.equal(rows('nex_class_bookings').length, 1); assert.deepEqual(W.slice(-4).map(x => x[0]), ['toast', 'close', 'go', 'error']); assert.match(errors()[0][1], /follow-ups could not be started: No answer\. Press Start/);
});
await T('someone already in Yatra: booked on the new enrolment with the details on their record; Course type is saved only when they have none', async () => {
  start(null, OLD); await press({ qualification_id: 'c3', phone: '0499999999', email: 'typed@example.com' }); assert.deepEqual(order(), ['nex_enrolments', 'nex_students', 'nex_class_bookings']);
  const b = rows('nex_class_bookings')[0]; assert.equal(b.student_id, 'p9'); assert.equal(b.enrolment_id, 'enr1'); assert.equal(b.phone, OLD.phone); assert.equal(b.email, OLD.email);
  const u = W.find(x => x[0] === 'upd'); assert.deepEqual({ ...u[2] }, { course_type: 'full' }); assert.match(u[3], /course_type=is\.null/); assert.match(toasts()[0], /saved a new enrolment, Course type\. Booked into class on Thu 24 Dec\./);
  start({ course: 'class_only' }, OLD); await press({ qualification_id: 'c3', course_type: null }); assert.deepEqual(order(), ['nex_enrolments', 'nex_class_bookings'], 'on their record already: not asked, not overwritten');
  start({ course: 'class_only' }, OLD); await press({ qualification_id: 'c3', class_day: null }); assert.deepEqual(order(), ['nex_enrolments']);
});
await T('a course they already have: booked on the restarted enrolment, and no word about new follow-ups (a booking stops them)', async () => {
  start({ have: [{ id: 'e7', stage: 'hold' }] }, OLD); await press({ qualification_id: 'c3' }); assert.equal(rows('nex_class_bookings')[0].enrolment_id, 'e7'); assert.equal(rows('nex_enrolments').length, 0); assert.ok(!/follow-ups/.test(toasts()[0]));
  start({ have: [{ id: 'e7', stage: 'placement' }], rpc: { ok: false, reason: 'stage' } }, OLD); await press({ qualification_id: 'c3' }); assert.deepEqual(W.at(-1), ['box', 'return', true]); assert.deepEqual(order(), ['rpc/nex_return_lead']); assert.equal(m.gone, false);
  assert.match(lift(src, 'returnNoBox'), /book \? ' To book a class, open them and press Book class\.'/);
});
await T('already on that day: the error is under Class day and nothing is written; an old cancelled booking does not count', async () => {
  start({ on: [{ id: 'b1', status: 'booked' }] }, OLD); const e = await press({ qualification_id: 'c3' }); assert.equal(e.field, 'class_day'); assert.match(e.message, /Old Sample is already booked on that day/); assert.equal(wrote().length, 0);
  start({ on: [{ id: 'b1', status: 'cancelled' }] }, OLD); await press({ qualification_id: 'c3' }); assert.equal(rows('nex_class_bookings').length, 1);
});
await T('a check that cannot be read stops before writing', async () => {
  for (const k of ['course', 'onday']) { start({ fail: { [k]: 'No answer.' } }, OLD); const e = await press({ qualification_id: 'c3' }); assert.match(e.message, k === 'course' ? /Could not check Course type/ : /No answer/); assert.equal(wrote().length, 0); assert.equal(m.gone, false); }
});
await T('someone already in Yatra, the booking failed: it was the last write, the form closes and says so; the email comes after it', async () => {
  start({ fail: { nex_class_bookings: 'No answer.' } }, OLD); await press({ qualification_id: 'c3' }); await press({ qualification_id: 'c3' }); assert.equal(order().filter(x => x === 'nex_class_bookings').length, 1); assert.equal(order().at(-1), 'nex_class_bookings');
  assert.deepEqual(W.slice(-3).map(x => x[0]), ['close', 'go', 'error']); assert.equal(errors()[0][1], 'The enrolment was saved, but the class was not booked: No answer. Check their record, then press Book class.'); assert.equal(toasts().length, 0);
  start(null, OLD); await press({ qualification_id: 'c3', send_welcome: true }); assert.deepEqual(order().slice(-2), ['nex_class_bookings', 'rpc/nex_queue_welcome']);
});
await T('someone new with only a second email is asked for the main one; No class needed with a day is allowed', async () => {
  start(); const e = await press({ email: null, email2: 'two@example.com' }); assert.equal(e.field, 'email'); assert.equal(wrote().length, 0); let b;
  start(null, Object.assign({}, OLD, { email2: 'two@example.com' })); await press({ qualification_id: 'c3' }); b = rows('nex_class_bookings')[0]; assert.ok(!('use_email2' in b)); assert.equal(b.email, OLD.email);
  start(); await press({ class_needed: 'none' }); assert.equal(rows('nex_enrolments')[0].class_needed, 'none'); assert.equal(rows('nex_class_bookings').length, 1);
});
await T('the button says what it will do', () => {
  assert.equal(ctx.nlBtnText(null, null), 'Add lead'); assert.equal(ctx.nlBtnText(null, DAY), 'Add lead and book Thu 24 Dec'); assert.equal(ctx.nlBtnText(OLD, null), 'Add to Old Sample'); assert.equal(ctx.nlBtnText(OLD, FULL), 'Add to Old Sample and book Tue 29 Dec');
});
await T('Class day in the form: the help line, the No class needed note, and Course type required only with a day, also beside a locked Course type', () => {
  const el = v => ({ value: v, attrs: {}, on: [], addEventListener(k, f) { this.on.push(f); }, setAttribute(k, x) { this.attrs[k] = x; }, removeAttribute(k) { delete this.attrs[k]; } });
  const mk = days => { const dy = el(''), cn = el('full'), ct = Object.assign(el(''), { disabled: false, parentElement: 'ct' }), help = {}, note = {}, lbl = { textContent: 'Course type', dataset: {}, classList: { toggle() {} } }; dy.parentElement = 'dy';
    const m = { el: {}, days }, $ = (s, r) => r === 'dy' ? help : r === 'ct' ? lbl : { '#f_class_day': dy, '#f_class_needed': cn, '#f_course_type': ct, '#nlDayNote': note }[s];
    new Function('$', '$$', 'm', 'selectOpts', 'bkDayLabel', dayCode)($, () => [], m, selectOpts, x => x.id);
    return { m, dy, cn, ct, help, note, lbl, set: (e, v) => { e.value = v; e.on.forEach(f => f()); } }; };
  const f = mk([DAY, FULL, Object.assign({}, DAY, { id: 'cs3', taken: 29 })]); assert.match(f.help.textContent, /^Optional\./); assert.equal(f.note.hidden, true);
  f.set(f.dy, 'cs1'); assert.match(f.help.textContent, /one of the 27 seats/); assert.equal(f.lbl.textContent, 'Course type *'); assert.equal(f.ct.attrs['aria-required'], 'true'); f.set(f.cn, 'none'); assert.equal(f.note.hidden, false);
  f.set(f.dy, 'cs2'); assert.match(f.help.textContent, /This class is full/); f.set(f.dy, 'cs3'); assert.match(f.help.textContent, /the last seat/);
  f.set(f.dy, ''); assert.equal(f.lbl.textContent, 'Course type'); assert.deepEqual(f.ct.attrs, {}); assert.equal(f.note.hidden, true);
  f.ct.disabled = true; f.set(f.dy, 'cs1'); assert.equal(f.lbl.textContent, 'Course type', 'from their record: no star'); assert.equal(f.lbl.dataset.txt, 'Course type *', 'and it comes back with Not them');
  assert.match(mk([]).help.textContent, /No upcoming class days/); assert.match(mk(null).help.textContent, /Could not load the class days/);
});
await T('the form opens before the class days: nothing to pick until they arrive, then the list fills; a closed form is left alone', () => {
  const run = v => { const dy = { value: '', innerHTML: 'Loading', attrs: { 'aria-busy': 'true' }, addEventListener() {}, removeAttribute(k) { delete this.attrs[k]; }, parentElement: 'dy' }, help = {}, note = {}, m = { el: {} };
    const $ = (s, r) => r === 'dy' ? help : { '#f_class_day': dy, '#nlDayNote': note }[s];
    new Function('$', '$$', 'm', 'selectOpts', 'bkDayLabel', dayCode)($, () => [], m, selectOpts, x => x.id); const before = help.textContent; if (v === 'closed') { m.gone = true; m.nlDays([DAY]); } else m.nlDays(v); return { dy, help, before, m }; };
  let f = run([DAY]); assert.match(f.before, /without waiting/); assert.match(f.dy.innerHTML, /<option value="">Not yet<\/option><option value="cs1"/); assert.ok(!('aria-busy' in f.dy.attrs)); assert.match(f.help.textContent, /^Optional\. Pick a day/);
  f = run([]); assert.equal(f.dy.innerHTML, '<option value="">Not yet</option>'); assert.match(f.help.textContent, /No upcoming/); f = run(null); assert.equal(f.dy.innerHTML, '<option value="">Not yet</option>'); assert.match(f.help.textContent, /Could not load/);
  f = run('closed'); assert.equal(f.dy.innerHTML, 'Loading'); assert.equal(f.m.days, undefined);
  assert.ok(src.includes("options: [], blank: 'Loading class days…'")); assert.ok(src.includes('Promise.resolve(loading).then(m.nlDays)')); assert.ok(!/await[^\n]*bkUpcoming/.test(lift(src, 'newStudent')));
});
await T('a lead without a day is added while the days are loading, and when they could not be loaded', async () => {
  for (const d of [undefined, null]) { start(); m.days = d; assert.equal(await press({ class_day: null, course_type: null }), null); assert.deepEqual(order(), ['nex_students', 'nex_enrolments']); assert.equal(m.gone, true); }
});
await T('two fast presses on New lead open one form', async () => {
  let opened = 0; const c = vm.createContext({ Promise, psReady: async () => true, cwReady: async () => true, feReady: async () => true, bkUpcoming: async () => [], newStudentForm: () => { opened++; } });
  vm.runInContext(line(src, 'let NL_OPENING') + '\n' + lift(src, 'newStudent'), c); await Promise.all([c.newStudent(), c.newStudent()]); assert.equal(opened, 1); await c.newStudent(); assert.equal(opened, 2);
});
await T('wiring: a class list that cannot load does not stop the form; picking a person locks Course type; Book class uses the same steps', () => {
  assert.ok(src.includes('bkUpcoming(null).catch(() => null)')); assert.ok(src.includes("psCourseLock(m, s ? s.id : null, 'f_course_type'); btn();")); assert.ok(!/k: 'enrolled_on', label: 'Enquiry date'/.test(src));
  const b = lift(cls, 'bookClassModal'); let at = -1; for (const x of ['bkOnDay(p.id, sid)', 'bkFullOk(', 'psSaveCourse(p.id', 'bkInsert(p, sid']) { const i = b.indexOf(x); assert.ok(i > at, x); at = i; }
  assert.match(src, /id="nlCw"[^\n]*Worked in aged care or disability care\?/); assert.match(src, /k: 'class_needed', label: 'Class needed', type: 'select', options: CLASS_NEED, value: 'full'/);
});
console.log('\ntest-leadbook: all ' + n + ' tests passed');
