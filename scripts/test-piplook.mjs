// Tests: Pip looks up one person (pipeline/pl-piplook.js, the panel in pl-faq.js, the lock in pl-lock.js). The real files run in a stub page.
// Every network call goes to a small made-up table set in this file: nothing here touches a database, Google or the live site. Names, numbers and emails are made up.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const read = f => fs.readFileSync(f, 'utf8'), J = x => JSON.parse(JSON.stringify(x));
let n = 0; const T = async (name, f) => { fresh(); await f(); n++; console.log('ok  ' + name); };
const stub = () => new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => '' : stub(), apply: () => stub(), set: () => true });
const STORED = [], SAID = [], store = { getItem() { return null; }, setItem: (k, v) => STORED.push(k + v), removeItem() {} }, say = (...a) => SAID.push(a.join(' '));
const loc = { hash: '' };
const ctx = vm.createContext({ console: { log: say, warn: say, error: say, info: say }, document: { hidden: false, addEventListener() {}, querySelector: s => ctx.PAGE[s] || null, querySelectorAll: () => [], getElementById: () => null, createElement: () => stub(), body: stub(), documentElement: stub() }, PAGE: {}, window: stub(), navigator: {}, sessionStorage: store, localStorage: store,
  setTimeout, clearTimeout, setInterval() {}, route() {}, fetch: async (u, o) => ctx.NET(String(u), o || {}), Element: { prototype: {} }, location: loc, history: { state: null, replaceState() {} }, URLSearchParams, AbortController, Headers, BroadcastChannel: class { addEventListener() {} postMessage() {} close() {} } });
['pl-core', 'pl-ui', 'pl-students', 'pl-payments', 'pl-batches', 'pl-classes', 'pl-help', 'pl-piplook', 'pl-faq', 'pl-lock', 'pl-pip'].forEach(f => vm.runInContext(read('pipeline/' + f + '.js'), ctx, { filename: f }));
const R = s => vm.runInContext(s, ctx), P = R('PIPQ'), sort = R('pipSort'), ask = R('pipAsk'), run = R('pipRun'), html = R('pipItemHtml');
R('bearer = async () => "jwt"; TOASTS = []; toast = (...a) => TOASTS.push(a); go = h => { location.hash = h; }; lockSuspect = () => false');

/* ---------- a small stand-in for the database: eq, in, is.null and the or=(...) people filter ---------- */
const id = i => '00000000-0000-4000-8000-' + String(i).padStart(12, '0');
const DAY = d => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
const cut = t => { const out = ['']; let d = 0; for (const c of t) { if (c === ',' && !d) { out.push(''); continue; } if (c === '(') d++; if (c === ')') d--; out[out.length - 1] += c; } return out; };
const test1 = (r, f) => { let m; if ((m = /^(or|and)\((.*)\)$/.exec(f))) return cut(m[2])[m[1] === 'or' ? 'some' : 'every'](x => test1(r, x)); m = /^(\w+)\.ilike\.(.*)$/.exec(f); assert.ok(m, 'a filter the stand-in knows: ' + f); return new RegExp('^' + m[2].replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$', 'i').test(String(r[m[1]] || '')); };
let DB, CALLS, FAIL;
const person = (i, first_name, last_name, o) => Object.assign({ id: id(i), student_no: 900 + i, first_name, last_name, phone: '04000000' + String(i).padStart(2, '0'), email: first_name.toLowerCase().replace(/ /g, '') + i + '@example.com', email2: null, deleted_at: null }, o);
function fresh() {
  R('pipForget(); HRS.locked = false; REF.loaded = false; TOASTS.length = 0; Object.assign(DS, { ready: false, p: null }); Object.assign(CT, { ready: false, p: null })'); CALLS = []; FAIL = null; STORED.length = SAID.length = 0; loc.hash = ''; ctx.PAGE = {};
  DB = { nex_students: [person(1, 'Robin', 'Sample', { email: 'robin@example.com' }), person(2, 'Mark', 'Sample'), person(3, 'Laxmi', 'Shrestha'), person(4, 'Bishnu Bahadur', 'Thapa'), person(5, 'Grace', 'Example'), person(6, 'Sita', 'Example'), person(7, 'Sita', 'Placeholder'), person(8, 'Robinson', 'Demo'), person(9, 'Zelda', 'Archived', { deleted_at: '2026-01-01' }), person(10, 'Vikash', 'Demo'), person(11, 'Mina', "O'Mock"), ...Array.from({ length: 9 }, (_, i) => person(20 + i, 'Dana', 'Fictional' + 'abcdefghi'[i]))],
    nex_enrolments: [{ id: 'e1', student_id: id(1), qualification_id: 'q', stage: 'docs_completed', fee: 1300, class_needed: 'full', placement_status: 'plc_interested', deleted_at: null }],
    nex_payments: [{ id: 'p1', student_id: id(1), enrolment_id: 'e1', amount: 500, verify_status: 'confirmed', voided_at: null }], nex_refunds: [], nex_class_bookings: [], nex_placements: [], nex_placement_requests: [], nex_enrolment_docs: [], nex_doc_problems: [],
    nex_status_options: [['enrolment', 'docs_completed', 'Docs completed'], ['enrolment', 'processed', 'Processed'], ['placement_stage', 'started', 'Started'], ['booking', 'booked', 'Booked']].map(([context, key, label]) => ({ context, key, label, active: true })),
    nex_qualifications: [{ id: 'q', name: 'Certificate III in Sample Support', doc_group: 'care', active: true }, { id: 'q2', name: 'Certificate IV in Sample Support', doc_group: null, active: true }], nex_agents: [], staff_names: [], nex_trainers: [], call_log: [],
    nex_doc_types: [{ id: 'd1', name: 'Passport', group_key: 'care', active: true }, { id: 'd2', name: 'Photo', group_key: 'care', active: true }, { id: 'd3', name: 'Police check', group_key: 'placement', active: true }] };
}
ctx.NET = async (u, o) => {
  CALLS.push([u, o]); const res = (status, b) => ({ ok: status < 300, status, json: async () => J(b), headers: new Headers() });
  if (/\/functions\/v1\/pip-ask$/.test(u)) return res(200, { found: true, answer: 'Press Refund.', sources: ['refund'] });
  if (/\/rpc\/nex_pip_state$/.test(u)) return res(200, true);
  const m = /^(https:\/\/[a-z]+\.supabase\.co)\/rest\/v1\/(\w+)\?(.*)$/.exec(u); assert.ok(m, 'only the database is asked: ' + u); assert.ok(!o.method || o.method === 'GET', 'reads only');
  if (FAIL && FAIL.test(u)) return res(FAIL.status || 500, { message: 'inside words' });
  const [t, qs] = [m[2], new URLSearchParams(m[3])]; assert.ok(DB[t], 'a table the stand-in has: ' + t); let rows = DB[t];
  for (const [k, v] of qs) {
    if (['select', 'order', 'limit'].includes(k)) continue;
    if (k === 'or') rows = rows.filter(r => test1(r, 'or' + v));
    else if (/^eq\./.test(v)) rows = rows.filter(r => String(r[k]) === v.slice(3)); else if (v === 'is.null') rows = rows.filter(r => r[k] == null);
    else if (/^in\./.test(v)) rows = rows.filter(r => v.includes('"' + r[k] + '"')); else assert.fail('a filter the stand-in knows: ' + k + '=' + v);
  }
  const from = Number(/^\d+/.exec((o.headers || {}).Range || '0')[0]); return res(200, rows.slice(from, from + (Number(qs.get('limit')) || 1000)));
};
const google = () => CALLS.filter(c => /\/functions\//.test(c[0])), look = async q => { const x = ask(q); await run(x); return x; };
const pay = (amount, o) => Object.assign({ id: 'p' + Math.random(), student_id: id(1), enrolment_id: 'e1', amount, verify_status: 'confirmed', voided_at: null }, o);

/* ---------- sorting ---------- */
const PERSON = [['how much has Robin Sample paid', 'Robin Sample', 'pay'], ['robin sample paid?', 'robin sample', 'pay'], ['did 0400000000 pay', '400000000', 'pay'], ['status of robin@example.com', 'robin@example.com', ''], ['what does robin still owe', 'robin', 'pay'], ['is robin booked', 'robin', 'class'], ['Robin Sample', 'Robin Sample', ''], ['robin', 'robin', ''], ['grace', 'grace', ''], ['has will paid', 'will', 'pay'],
  ['mark sample balance', 'mark sample', 'pay'], ['laxmi shresta payments', 'laxmi shresta', 'pay'], ['bishnu bdr thapa', 'bishnu bdr thapa', ''], ["when is May Sample's class", 'May Sample', 'class'], ["robin's balance", 'robin', 'pay'], ['where is robin up to', 'robin', ''], ["is hope sample's placement confirmed", 'hope sample', 'place'], ['docs for sita example', 'sita example', 'docs'],
  ['can you check how much Robin Sample has paid', 'Robin Sample', 'pay'], ['Hey Pip, has Robin Sample paid yet?', 'Robin Sample', 'pay'], ['what is the balance of robin sample', 'robin sample', 'pay'], ['how much has the student Robin Sample paid', 'Robin Sample', 'pay'], ['what documents is robin missing', 'robin', 'docs'], ['+61 400 000 000 paid?', '400000000', 'pay'], ['robin’s balance', 'robin', 'pay'], ["Mina O'Mock paid", "Mina O'Mock", 'pay'], ['robin sample total paid', 'robin sample', 'pay'], ["is robin's payment pending", 'robin', 'pay'], ['Page Small', 'Page Small', ''], ['how much is left for robin sample', 'robin sample', 'pay']];
const HOW = ['how do i record a payment', 'how to refund robin sample', 'where do i mark attendance', 'what does QS mean', 'who can void a payment', 'can i make the text bigger', 'why cant i change anything', 'how do i mark grace attended', 'hw to setup fingerprint login', 'what is an unmatched payment', 'reserve a seat for first aid class', 'mark who turned up', 'undo please', 'wrong course payment', ...JSON.parse(read('scripts/pip-questions.json')).filter(x => x.want.length).map(x => x.ask)];
const NEITHER = [['how much did my student pay', 'ask'], ['and her class?', 'ask'], ['how many paid today', 'many'], ['hi', 'hi'], ['thanks', 'thanks'], ['what can you do', 'can'], ['ok', 'ok'], ['payment status', 'ask'], ['no class', 'ask'], ['robin asked me to email her sister', 'close']];
await T('rules 7 to 9: a question about a person finds the name (even Will or Grace) and what is asked, and never reaches Google', async () => {
  for (const [q, name, about] of PERSON) { const s = sort(q); assert.equal(s.kind, 'who', q); assert.deepEqual([s.mail || s.phone || s.name, s.about], [name.toLowerCase(), about], q); const x = await look(q); assert.equal(x.st, 'ok', q); }
  assert.equal(google().length, 0);
});
await T('rule 6: a how-to goes to Google, with names hidden; every quick question of the help too', async () => {
  P.on = true; for (const q of HOW) { assert.equal(sort(q).kind, 'how', q); const x = await look(q); assert.equal(x.st, 'ok', q); }
  assert.equal(google().length, HOW.length); assert.ok(CALLS.every(c => !/nex_students/.test(c[0]))); assert.doesNotMatch(JSON.stringify(google().map(c => c[1].body)), /robin|sample|grace/i);
  assert.deepEqual(['how to refund robin sample', 'how do i mark grace attended', 'how do I refund Mark Sample', 'how do I book Will into a class', 'how do i refund sita', 'how do i refund [email]', 'diffrence between void and delete payment'].map(R('pipNoNames')), ['how to refund [name]', 'how do i mark [name] attended', 'how do I refund [name]', 'how do I book [name] into a class', 'how do i refund [name]', 'how do i refund [email]', 'difference between void and delete payment']);
  assert.match(html(ask('how to refund robin sample')), /to refund \[name\]<\/div><div class="nx-help">Names and personal details were hidden/);
  for (const h of R('PIP_HELP')) if (h.id !== 'pip') { assert.equal(sort(h.q).kind, 'how', h.q); assert.doesNotMatch(R('pipNoNames')(h.q), /\[name\]/, h.q); }
});
await T('neither: Pip answers by itself, nothing is sent anywhere; "Ask as a how-to" only where it may have been one', async () => {
  for (const [q, kind] of NEITHER) { assert.equal(sort(q).kind, kind, q); const x = await look(q); assert.equal(x.st, 'ok'); assert.ok(x.a); assert.equal(!!x.how, kind === 'close', q); }
  assert.equal(CALLS.length, 0); assert.match(ask('and her class?').a, /type the name/); { const h = html(ask('how many paid today')); assert.match(h, /#\/payments/); assert.ok(!/convreport/.test(h), 'the Conversion report is for hub admins only'); } assert.match(html(ask('no class')), /Did you mean:/);
  const x = ask('robin asked me to email her sister'); assert.match(html(x), /data-how/); assert.doesNotMatch(x.how, /robin/i); assert.ok(ask('').no); assert.equal(ask('what can i ask pip').a, R("PIP_HELP.find(h => h.id === 'pip').a"));
});

/* ---------- who ---------- */
await T('rule 11: a card only for one whole-word match; several give up to 6 and See all in Search', async () => {
  let x = await look('robin'); assert.match(x.card, new RegExp('data-go href="#/students/' + id(1) + '"'), 'Robinson does not count as Robin');
  x = await look('sita'); assert.equal(x.card, ''); assert.deepEqual(J(x.pick.map(p => p.last_name)), ['Example', 'Placeholder']); assert.doesNotMatch(html(x), /See all in Search/); assert.match(html(x), /class="nx-chip" data-pick="0">Sita Example · 0400\u00a0000\u00a0006</);
  x = await look('has dana paid'); assert.equal(x.pick.length, 6); assert.match(x.a, /^9 people match/); assert.match(html(x), /See all in Search/); assert.equal(x.look.about, 'pay');
  x = await look('robins'); assert.equal(x.card, ''); assert.match(x.a, /Did you mean/); assert.equal((await look('sample balance')).pick.length, 2);
});
await T('rule 12: near spellings are only ever "Did you mean"; nobody at all says so and Google is not asked', async () => {
  for (const [q, want] of [['laxmi shresta payments', 'Laxmi'], ['bishnu bdr thapa', 'Bishnu Bahadur'], ['bikash demo', 'Vikash'], ['shita example', 'Sita'], ['seeta placeholder', 'Sita'], ['robin smaple paid', 'Robin']]) { const x = await look(q); assert.equal(x.card, '', q); assert.ok(x.pick && x.pick[0].first_name === want, q); assert.match(x.a, /Did you mean/); }
  P.on = true; const x = await look('zzyzx qwerty'); assert.equal(x.a, "I couldn't find that person. Check the spelling, or use Search."); assert.match(html(x), /Open Search/); assert.equal(google().length, 0);
});
await T('rule 13: archived people are not found; email, second email and phone find their person', async () => {
  assert.match((await look('zelda archived')).a, /couldn't find/); DB.nex_students[1].email2 = 'second@example.com';
  for (const [q, i] of [['robin@example.com', 1], ['SECOND@example.com paid', 2], ['0400 000 001', 1], ['has +61 400 000 005 paid', 5]]) assert.ok((await look(q)).card.includes(id(i)), q);
});

/* ---------- money ---------- */
const said = async (q = 'robin sample paid') => (await look(q)).a;
await T('rule 1 and 2: one course as on the record page: refunds come off, pending is apart, voided and rejected never count', async () => {
  assert.equal(await said(), 'Robin Sample has paid $500 of $1,300. Balance $800.');
  DB.nex_payments.push(pay(300, { verify_status: 'pending_verification' }), pay(70, { voided_at: '2026-12-01' }), pay(90, { verify_status: 'rejected' })); DB.nex_refunds.push({ enrolment_id: 'e1', amount: 50.5 });
  assert.equal(await said(), 'Robin Sample has paid $449.50 of $1,300. Balance $850.50. $300 more is pending verification.');
  const c = J({ enr: DB.nex_enrolments, pays: DB.nex_payments, refunds: DB.nex_refunds }), record = R('sumPaid')(c.pays) - 50.5; assert.equal(R('pipMoney')(c).total, record); assert.equal(R('pipMoney')(c).rows[0].paid, R('pmPaidOn')(c.pays, c.refunds, 'e1'));
});
await T('rules 3 and 4: several courses, no agreed fee, payments that are not linked, overpaid, no enrolment', async () => {
  DB.nex_enrolments.push({ id: 'e2', student_id: id(1), qualification_id: 'q2', stage: 'processed', fee: 1000, deleted_at: null }, { id: 'e3', student_id: id(1), qualification_id: 'q2', stage: 'processed', fee: 5000, deleted_at: '2026-01-01' }); DB.nex_payments.push(pay(200, { enrolment_id: 'e2' }));
  let x = await look('robin sample paid'); assert.equal(x.a, 'Robin Sample has paid $700 of $2,300 for 2 courses. Balance $1,600.'); assert.equal((x.card.match(/<dt>Course/g) || []).length, 2); assert.match(x.card, /Paid \$500 of \$1,300\. Balance \$800\./); assert.match(x.card, /<dt>Total paid<\/dt><dd>\$700</);
  DB.nex_enrolments[1].fee = null; x = await look('robin sample paid'); assert.equal(x.a, 'Robin Sample has paid $700 in total.'); assert.match(x.card, /Paid \$200\. No agreed fee set\./);
  DB.nex_enrolments.splice(1); DB.nex_payments = [pay(500), pay(200, { enrolment_id: null })]; assert.equal(await said(), 'Robin Sample has paid $700 in total. $200 of it is not linked to an enrolment.');
  DB.nex_payments = [pay(1400)]; assert.equal(await said(), 'Robin Sample has paid $1,400 of $1,300. Balance -$100.');
  DB.nex_enrolments[0].fee = 0; assert.equal(await said(), 'Robin Sample has paid $1,400. No agreed fee set.'); DB.nex_enrolments = []; assert.equal(await said(), 'Robin Sample has paid $1,400 in total. There is no enrolment yet.');
});
await T('rule 14: any read that fails says so with Retry, never a $0 and never a toast', async () => {
  for (const f of [/nex_students\?select=.*&or=/, /nex_students\?select=.*&id=eq/, /nex_enrolments\?select=\*/, /nex_payments/, /nex_class_bookings\?select=status/, /nex_refunds/, /nex_placements/, /nex_placement_requests/, /nex_enrolment_docs/, /nex_doc_problems\?select=enr/]) { fresh(); FAIL = f; const x = await look('robin sample paid'); assert.equal(x.st, 'err', String(f)); assert.equal(x.card, ''); assert.doesNotMatch(html(x), /\$|inside words/); assert.match(html(x), /could not read that from Yatra.*data-again/); assert.equal(P.busy, false); }
  assert.equal(R('TOASTS').length, 0); FAIL = null; const x = await look('robin sample paid'); assert.ok(x.card);
});

/* ---------- the other answers ---------- */
await T('class, placement, documents and status, in the words the app uses', async () => {
  assert.equal(await said('is robin sample booked'), 'Robin Sample is not booked for a class.'); const d = R('fmtDate')(DAY(9));
  DB.nex_class_bookings.push({ student_id: id(1), session_id: 's', status: 'booked', nex_class_sessions: { class_date: DAY(9), kind: 'full' } }); assert.equal(await said('is robin sample booked'), 'Robin Sample is booked for a class on ' + d + '.');
  DB.nex_class_bookings[0].status = 'cancelled'; DB.nex_enrolments[0].class_needed = 'none'; assert.equal(await said('is robin sample booked'), 'Robin Sample does not need a class.');
  assert.equal(await said('robin sample placement'), 'Robin Sample: not placed yet. Placement wanted: Yes.');
  DB.nex_placements.push({ enrolment_id: 'e1', status: 'withdrawn' }, { enrolment_id: 'e1', status: 'started', start_date: '2026-12-01', nex_facilities: { name: 'Sample Lodge' } }); assert.equal(await said('robin sample placement'), 'Robin Sample has a placement at Sample Lodge. Status: Started. Start date: 1 Dec 2026.');
  assert.equal(await said('docs for robin sample'), 'Robin Sample is missing 2 documents: Passport, Photo. Placement documents: 1 missing.');
  DB.nex_enrolment_docs.push({ enrolment_id: 'e1', doc_type_id: 'd1', received_on: '2026-12-01' }, { enrolment_id: 'e1', doc_type_id: 'd3', received_on: '2026-12-01' }); DB.nex_doc_problems.push({ enrolment_id: 'e1', doc_type_id: 'd2' }); assert.equal(await said('docs for robin sample'), 'Robin Sample is missing 1 document: Photo (problem).');
  DB.nex_doc_problems = []; DB.nex_enrolment_docs.push({ enrolment_id: 'e1', doc_type_id: 'd2', received_on: '2026-12-01' }); assert.equal(await said('docs for robin sample'), 'All course documents are in for Robin Sample.');
  assert.equal(await said('robin sample'), 'Robin Sample is a student. Status: Docs completed (Cert III: Sample Support).');
});

await T('a placement request counts, and each Placement status reads true', async () => {
  for (const [k, want] of [['confirmed_no_plc', 'not placed yet. Placement wanted: No.'], ['plc_nyc', 'not placed yet. Placement wanted: Not decided.'], [null, 'not placed yet. Placement wanted: Not decided.'], ['plc_done', 'marked Done, with no placement on record.']]) { DB.nex_enrolments[0].placement_status = k; assert.equal(await said('robin sample placement'), 'Robin Sample: ' + want); }
  DB.nex_placement_requests.push({ enrolment_id: 'e1', status: 'request_sent', facility_text: 'Sample Lodge' }); DB.nex_status_options.push({ context: 'placement', key: 'request_sent', label: 'Request sent', active: true }); R('REF').loaded = false;
  assert.equal(await said('robin sample placement'), 'Robin Sample has a placement request at Sample Lodge. Status: Request sent.'); assert.match((await look('robin sample')).card, /<dt>Placement<\/dt><dd>Request, Sample Lodge /);
});
await T('more than 1,000 payments still add up, read in one order', async () => {
  DB.nex_payments = Array.from({ length: 1205 }, () => pay(1)); assert.match(await said(), /has paid \$1,205 of \$1,300\. Balance \$95\./); const c = CALLS.filter(x => /nex_payments\?select=\*&/.test(x[0])); assert.equal(c.length, 2); assert.ok(c.every(x => /order=paid_on\.desc\.nullslast,id/.test(x[0])));
});

/* ---------- the wrong person ---------- */
await T('a card needs every word that could be part of the name; a small word beside it, or a second name, gives a list', async () => {
  DB.nex_students.push(person(40, 'Linh', 'Tran'), person(41, 'An', 'Nguyen'), person(42, 'Minh', 'Nguyen'), person(43, 'Hari', 'Mock'), person(44, 'Deepa', 'K.C.'));
  for (const q of ['My Tran paid', 'my tran', 'an tran paid', 'Do Tran', 'to tran paid', 'has him tran paid', 'her tran paid', 'sent tran paid', 'ready tran paid', 'has my tran paid', 'tran do paid', 'hari place paid', "how much did hari's brother pay", 'did hari pay for robin', 'robin and hari paid', "robin's sister hari paid", 'will tran paid', 'mark tran paid']) { const x = await look(q); assert.equal(x.card, '', q); assert.ok(x.pick && x.pick.length, q); }
  for (const [q, i] of [['has an nguyen paid', 41], ['linh tran paid', 40], ['tran paid', 40], ['deepa kc paid', 44], ['Deepa K.C. paid', 44]]) assert.ok((await look(q)).card.includes(id(i)), q);
});
await T('a name typed with a number or email of somebody else gives a list of both', async () => {
  let x = await look('robin sample 0400 000 002 paid'); assert.equal(x.card, ''); assert.deepEqual(J(x.pick.map(p => p.id)), [id(2), id(1)]); x = await look('grace example robin@example.com'); assert.equal(x.card, ''); assert.equal(x.pick.length, 2);
  assert.ok((await look('robin sample 0400000001 paid')).card); assert.ok((await look('grace example grace5@example.com')).card.includes(id(5)));
});
await T('phones match however they are typed or stored, the second phone too; Nepali spellings are offered', async () => {
  Object.assign(DB.nex_students[1], { phone: '+61 (0)412.345.678', phone2: '0498 765 432' });
  for (const q of ['0412345678', '0412 345 678 paid?', '+61 412 345 678', '+61 (0)412 345 678 paid', '0412.345.678', '(04) 1234 5678', '0061412345678', '412345678 paid', '0498765432']) assert.ok((await look(q)).card.includes(id(2)), q);
  for (const [q, want] of [['lakshmi shrestha', 'Laxmi'], ['laksmi srestha', 'Laxmi'], ['laxmi shresta', 'Laxmi'], ['bikash demo', 'Vikash'], ['vishnu bdr thapa', 'Bishnu Bahadur']]) { const x = await look(q); assert.equal(x.card, '', q); assert.equal(x.pick[0].first_name, want, q); }
});

/* ---------- more ways of asking ---------- */
await T('the ways staff really ask', async () => {
  for (const [q, name, about] of [['hari sharma paid how much till now', 'hari sharma', 'pay'], ['hari sharma remaining balance', 'hari sharma', 'pay'], ['sita rai second payment received?', 'sita rai', 'pay'], ['laxmi shrestha phone number', 'laxmi shrestha', 'contact'], ['sita rai application processed?', 'sita rai', ''], ['has grace lee cleared her fees', 'grace lee', 'pay'], ['is hari sharma fully paid', 'hari sharma', 'pay'], ['when is will young coming to class', 'will young', 'class'],
    ['open laxmi shrestha', 'laxmi shrestha', ''], ['whats happening with laxmi shrestha', 'laxmi shrestha', ''], ['need sita rai payment info', 'sita rai', 'pay'], ['student name sita rai how much paid', 'sita rai', 'pay'], ['has Amber paid', 'amber', 'pay'], ['Mark balance', 'mark', 'pay'], ['may did not show up', 'may', 'class'], ['page small paid twice', 'page small', 'pay'], ['sitar', 'sitar', ''], ['paige paid', 'paige', 'pay'], ['will did not come to class', 'will', 'class'], ['robin has paid but the payment is not showing', 'robin', 'pay']]) { const x = sort(q); assert.deepEqual([x.kind, x.name, x.about], ['who', name, about], q); }
  for (const q of ['i asked to check how much one student has paid', 'check how much a student paid', 'how much one student has paid', 'find a student', 'student 1007 paid']) assert.equal(sort(q).kind, 'ask', q);
  for (const q of ['cant find student', 'how add new lead', 'want to change course of student', 'where i put refund', 'how to book class']) assert.equal(sort(q).kind, 'how', q);
  assert.equal(await said('robin sample phone number'), 'Phone and email on the record of Robin Sample: 0400 000 001, robin@example.com.');
});

/* ---------- names and Google ---------- */
await T('only words from the lists leave: a slip goes as the word it stands for, the rest as [name], 4 or more digits as [number]', () => {
  const say = R('pipNoNames'), known = R('pipKnown'), N = q => say(R('pipMask')(q));
  for (const [q, want] of [['add studnt to batch', 'add student to batch'], ['how do i refund student 1007', 'how do i refund student [number]'], ['how do i refund $1,300', 'how do i refund $[number]'], ['is it Outside Sydney', 'is it Outside Sydney'], ['how do i book sydney smith', 'how do i book [name]'], ['how do i refund richmond', 'how do i refund [name]'], ['how to refund hari_sharma', 'how to refund [name]'], ["how do i refund o'brien", 'how do i refund [name]'], ['how do i refund राम', 'how do i refund [name]'], ['how do i refund 李娜', 'how do i refund [name]'], ['how do i record payment 2 for my tran', 'how do i record payment 2 for [name]'], ['how do i refund linh do', 'how do i refund [name]'], ['how do i \u202erefund', 'how do i refund']]) assert.equal(N(q), want, q);
  const names = 'will mark may june april august march amber page day green small bank boss price long star best prince case field light grace hope rose joy faith rich sunny king robin paige marc'.split(' ');
  const ways = ['how do i refund X', 'how can i add X to a batch', 'where do i book X', 'how do i move payment to X', 'how do i move a payment from X to another student', 'how to delete X', 'how do i mark X as attended', 'how do i change X phone number', 'X wants a refund what do i do', 'X did not come what do i do', 'what do i do if X has paid twice', 'why is X on the no show list', 'i added X to the wrong course', 'I booked X on the wrong day', 'student called X needs a new class how do i book', 'how do i merge X and robin', 'how do i find X', 'how do i transfer X to another batch', 'how do i open X', 'what to do when X cancels'];
  for (const x of names) for (const w of ways) { const out = N(w.replace('X', x)); assert.ok(out.includes('[name]'), w + ' ' + x + ': ' + out); assert.ok(!out.toLowerCase().split(/[^a-z]+/).slice().some((t, i, a) => t === x && a.filter(y => y === x).length > w.split(/[^a-z]+/).filter(y => y === x).length), w + ' ' + x + ': ' + out); for (const t of R('pipSplit')(out.replace(/\[\w+\]/g, ' '))) assert.ok(known(t), t); }
  for (const q of ['how will i know', 'where do i mark attendance', 'help page', 'how will the student know', 'will this send an email', 'what will happen if i void it', 'may i change a payment', 'how long does it take', 'how do i go to the next page', 'the page is not loading', 'how do i record a bank transfer', 'what is the price of first aid', 'what does the green edge mean', 'when will the class start', 'how do i see payments in april', 'student will not come to class what do i do', 'how do i filter the list', 'how do i mark a student as no show']) { assert.equal(N(q), q); assert.equal(sort(q).kind, 'how', q); }
  assert.match(read('pipeline/pl-faq.js'), /Don’t type student names in how-to questions\./);
});

/* ---------- privacy ---------- */
await T('rule 15: signing out and the lock clear everything, and a late result is dropped', async () => {
  for (const end of ['pipForget()', 'lockEngage({ reason: "closed" })']) {
    fresh(); const x = ask('robin sample paid'); P.log.push(x); P.draft = 'sita'; const p = run(x); ctx.PAGE = { '#nexiPanel': { hidden: false, innerHTML: 'Robin' } }; try { R(end); } catch (e) { assert.match(end, /lock/); }   /* the stub page cannot draw the lock screen itself */
    assert.equal(await p, false, end); assert.equal(x.a, ''); assert.deepEqual([P.log.length, P.draft, P.busy], [0, '', false]); assert.deepEqual([ctx.PAGE['#nexiPanel'].hidden, ctx.PAGE['#nexiPanel'].innerHTML], [true, '']);
  }
  assert.match(read('pipeline/pl-lock.js'), /if \(first\) \{[^\n]*pipForget\(\);[^\n]*petStop\(\); \}/);
});
await T('a name is never stored, written to the console or put in the page address; reads only; view-only accounts too; Undo is left alone', async () => {
  R('ME').viewOnly = true; R('undoFresh()'); await look('robin sample paid'); await look('laxmi shresta'); const x = await look('has dana paid'); R('pipSearch')(x.all); R('ME').viewOnly = false;
  assert.equal(loc.hash, '#/search'); assert.equal(R('SL.q'), 'dana'); assert.equal(R('SL.kind'), 'all'); assert.deepEqual([STORED, SAID], [[], []]); assert.equal(R('UNDO.bad'), false);
  assert.ok(CALLS.every(c => /^https:\/\/[a-z]+\.supabase\.co\/rest\/v1\//.test(c[0]) && !/nex_get_details|nex_view_log/.test(c[0]))); const src = read('pipeline/pl-piplook.js'); assert.doesNotMatch(src, /toast\(|console\.|Storage|\bss\.|method:|\bins\(|\bupd\(|\bfn\(|\(\?<[!=]/);
});
await T('what is drawn is escaped; no "get things wrong" line on a lookup; a slow lookup ends', async () => {
  DB.nex_students[0].last_name = '<img src=x>'; const x = await look('robin'); assert.doesNotMatch(html(x), /<img/); assert.doesNotMatch(html(x), /get things wrong/); assert.match(html({ q: 'a', look: {}, st: 'wait' }), /Looking in Yatra/);
  assert.match(html({ q: 'a', st: 'ok', a: 'b', src: ['undo'] }), /get things wrong/); assert.match(read('pipeline/pl-piplook.js'), /Promise\.race\(\[read\(\)/);
});
await T('wiring: load order, the hint, the version, the workflow', () => {
  assert.match(read('nex.html'), /'pl-help','pl-piplook','pl-faq'/); const f = read('pipeline/pl-faq.js'); assert.match(f, /Ask how to do something, or type a student’s name\./); assert.match(f, /How-to questions go to Google\. Student lookups stay in Yatra\./); assert.match(read('index.html'), /nex\.html\?v=348/); assert.match(read('.github/workflows/check.yml'), /test-piplook\.mjs/);
});
console.log(n + ' passed');
