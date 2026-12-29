// Tests: phone and email required on a new lead, the address fields, and Outside Sydney from the postcode (pipeline/pl-suburb.js, pl-students.js, scripts/sql/lead-outside-sydney.sql).
// The real files run in a node `vm` with a small fake page. Every network call is stubbed. Names are made up. The database side is proved by scripts/scratch-pg/run-lead-outside-sydney.sh.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const read = f => fs.readFileSync(f, 'utf8'), src = read('pipeline/pl-students.js'), sub = read('pipeline/pl-suburb.js'), sql = read('scripts/sql/lead-outside-sydney.sql');
const between = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); assert.ok(i >= 0 && j > i, a + ' not found'); return s.slice(i, j); };
const win = {}; vm.runInNewContext(read('vendor/au-suburbs.js'), { window: win });

/* a page element with only what the form uses */
function el(o) { const L = {}; return Object.assign({ value: '', checked: false, hidden: false, textContent: '', attrs: {}, classList: { add() {} }, setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; }, getAttribute(k) { return this.attrs[k]; },
  set innerHTML(h) { this.html = h; this.textContent = h.replace(/<[^>]*>/g, ''); }, get innerHTML() { return this.html; }, insertAdjacentHTML() {}, scrollIntoView() {}, querySelectorAll: () => [], get selectionStart() { return 0; }, get selectionEnd() { return this.value.length; },
  addEventListener(k, f) { (L[k] = L[k] || []).push(f); }, fire(k, e) { e = Object.assign({ preventDefault() { this.stopped = true; }, stopPropagation() { this.kept = true; } }, e); (L[k] || []).forEach(f => f(e)); return e; } }, o); }
function make(fail) {
  const c = vm.createContext({ console, Promise, Map, Number, String, location: { search: '?v=1' }, window: { AU_SUBURBS: win.AU_SUBURBS }, esc: x => String(x), ico: () => '', $: (s, r) => r.q(s), $$: () => [],
    document: { activeElement: null, createElement: () => ({}), head: { appendChild(s) { c.asked = s.src; setImmediate(fail ? s.onerror : s.onload); } } } });
  vm.runInContext(sub, c); return c;
}
const wait = () => new Promise(r => setTimeout(r, 5));
async function form(v, fail) {
  const c = make(fail), els = {}, wrap = el(), root = { q: s => els[s] || (els[s] = el()) }; wrap.q = root.q;
  for (const k of ['address', 'suburb', 'state', 'postcode']) els['#f_' + k] = el({ value: (v && v[k]) || '', parentElement: wrap }); els['#f_outside_sydney'] = el({ checked: !!(v && v.out) });
  root.addEventListener = (k, h) => { root.press = () => h({ target: { closest: x => x === '.modal-f' } }); }; c.sb = c.sbBind(root); await wait();
  const f = k => els['#f_' + k]; return { c, f, sb: c.sb, now: () => [f('suburb').value, f('state').value, f('postcode').value, f('outside_sydney').checked], flag: () => els['#sbFlag'].textContent, help: () => els['.nx-help'].textContent,
    type: (k, x) => { f(k).value = x; f(k).fire('input'); }, key: k => f('suburb').fire('keydown', { key: k }), leave: () => f('suburb').fire('blur'), save: () => root.press(), tick: x => { f('outside_sydney').checked = x; f('outside_sydney').fire('change'); }, list: () => els['#sbList'], paste: (k, t) => { c.document.activeElement = f(k); return f(k).fire('paste', { clipboardData: { getData: () => t } }); } };
}
const C = make(); await C.sbLoad(); const zone = p => C.outsideSydney(p), parse = t => { const r = C.sbParse(t); return r && [r.address, r.suburb, r.state, r.postcode].join('|'); };
let n = 0; const T = async (name, f) => { await f(); n++; console.log('ok  ' + name); };

await T('Greater Sydney ends at Penrith, Richmond, Berowra, Campbelltown and Heathcote', () => {
  for (const p of ['2000', '2750', '2753', '2756', '2081', '2560', '2570', '2233', '2108', '2174', '2179', '2762', '1235', '2058']) assert.equal(zone(p), false, p + ' is Sydney');
  for (const p of ['2250', '2259', '2780', '2773', '2571', '2574', '2500', '2508', '2576', '2790', '2300', '2309', '3000', '4000', '0800', '2600']) assert.equal(zone(p), true, p + ' is outside');
  for (const p of ['', null, '9', '44600', 'SW1A', '2003', '0000', '2890']) assert.equal(zone(p), null, p + ' decides nothing');
});
await T('the app and the database hold the same two lists, for every number from 0000 to 9999', () => {
  const [syd, known] = [...sql.matchAll(/<@ '\{([^']*)\}'::int4multirange/g)].map(m => [...m[1].matchAll(/\[(\d+),(\d+)\]/g)].map(x => [Number(x[1]), Number(x[2])])), has = (l, x) => l.some(([a, b]) => x >= a && x <= b);
  for (let i = 0; i < 10000; i++) assert.equal(zone(String(i).padStart(4, '0')), has(syd, i) ? false : has(known, i) ? true : null, String(i));
});
await T('the picker: suburb, postcode, or either with a state; NSW first; the whole name before longer ones', () => {
  const top = q => { const r = C.sbSearch(q)[0]; return r && r.n + ' ' + r.s + ' ' + r.p; };
  assert.equal(top('richmond'), 'Richmond NSW 2753'); assert.equal(top('Richmond VIC'), 'Richmond VIC 3121'); assert.equal(top('parramatta'), 'Parramatta NSW 2150'); assert.equal(top('2780'), 'Katoomba NSW 2780'); assert.equal(top('katoomba 2780'), 'Katoomba NSW 2780'); assert.equal(top('north'), 'North Balgowlah NSW 2093', 'Greater Sydney first'); assert.equal(top("mcmahon"), 'McMahons Point NSW 2060');
  assert.equal(C.sbSearch('r').length, 0); assert.equal(C.sbSearch('zzzz').length, 0); assert.equal(C.sbSearch('').length, 0); assert.ok(!C.sbSearch('lithgow').some(r => / Dc$/.test(r.n)));
});
await T('a pasted address splits into street, suburb, state and postcode', () => {
  assert.equal(parse('12 Example St, Katoomba NSW 2780'), '12 Example St|Katoomba|NSW|2780'); assert.equal(parse('12 Example St Katoomba nsw 2780'), '12 Example St|Katoomba|NSW|2780'); assert.equal(parse('Unit 2, 12 Example St\nNorth Richmond\nNew South Wales, 2754, Australia'), 'Unit 2, 12 Example St|North Richmond|NSW|2754');
  assert.equal(parse('Unit 2, 12 Example St NSW 2780'), 'Unit 2, 12 Example St||NSW|2780'); assert.equal(parse('Katoomba NSW 2780'), '|Katoomba|NSW|2780'); assert.equal(parse('1 Example St, Madeup NSW 2780'), '1 Example St|Madeup|NSW|2780');
  for (const t of ['12 Example St', 'Kathmandu 44600, Nepal', '', '1 Example St, London SW1A 1AA']) assert.equal(parse(t), null, t);
});
await T('pick a suburb: the rest fills in, the tick follows, the note shows; a different suburb takes its postcode away and puts the tick back', async () => {
  const f = await form(); f.type('suburb', 'wollongong'); assert.match(f.list().html, /<b>Wollongong NSW 2500<\/b> · Outside Sydney/); assert.equal(f.f('suburb').attrs['aria-expanded'], 'true');
  f.key('ArrowDown'); assert.equal(f.f('suburb').attrs['aria-activedescendant'], 'sbO0'); f.key('Enter'); assert.deepEqual(f.now(), ['Wollongong', 'NSW', '2500', true]); assert.equal(f.flag(), 'Flagged as Outside Sydney'); assert.equal(f.sb.hand(), false);
  f.type('suburb', 'Wollong'); assert.equal(f.now()[2], '2500', 'not while typing'); f.leave(); assert.deepEqual(f.now(), ['Wollong', '', '', false]); assert.equal(f.flag(), '');
});
await T('Enter picks the only match without an arrow key, but never guesses between several', async () => {
  const f = await form(); f.type('suburb', 'katoomba'); f.key('Enter'); assert.deepEqual(f.now(), ['Katoomba', 'NSW', '2780', true]);
  const g = await form(); g.type('suburb', 'richmond'); g.key('Enter'); assert.deepEqual(g.now(), ['richmond', '', '', false]);
});
await T('Escape closes the list and not the form; with the list closed it reaches the form', async () => {
  const f = await form(); f.type('suburb', 'katoomba'); assert.equal(f.key('Escape').kept, true); assert.equal(f.list().hidden, true); assert.ok(!f.key('Escape').kept);
});
await T('free text and an unknown or overseas postcode are allowed and leave the tick alone', async () => {
  for (const out of [true, false]) { const f = await form({ out }); f.type('suburb', 'Madeup Town'); f.type('postcode', '44600'); assert.deepEqual(f.now(), ['Madeup Town', '', '44600', out]); assert.match(f.help(), /You can keep what you typed/); }
});
await T('a tick changed by hand lasts until the postcode changes', async () => {
  const f = await form(); f.type('postcode', '2500'); f.tick(false); assert.equal(f.sb.hand(), true); assert.equal(f.flag(), ''); f.type('suburb', 'Somewhere'); assert.equal(f.now()[3], false); f.type('postcode', '2780'); assert.equal(f.now()[3], true); assert.equal(f.sb.hand(), false);
});
await T('an old record opens as it was saved, even when its tick and postcode do not agree', async () => {
  const f = await form({ suburb: 'Katoomba', state: 'NSW', postcode: '2780', out: false }); assert.equal(f.now()[3], false); f.type('postcode', '2000'); f.type('postcode', '2780'); assert.equal(f.now()[3], false); f.type('postcode', '2500'); assert.equal(f.now()[3], true);
});
await T('paste into an empty box splits; text that is not an address pastes as usual', async () => {
  const f = await form(); assert.equal(f.paste('address', '12 Example St\nKatoomba NSW 2780').stopped, true); assert.equal(f.f('address').value, '12 Example St'); assert.deepEqual(f.now(), ['Katoomba', 'NSW', '2780', true]); assert.ok(!f.paste('address', '12 Example St').stopped);
});
await T('someone already in Yatra is picked: an automatic tick goes and comes back, one made by hand stays', async () => {
  const f = await form(); f.type('postcode', '2500'); f.sb.off(true); assert.equal(f.now()[3], false); assert.equal(f.flag(), ''); f.sb.off(false); assert.equal(f.now()[3], true);
  const g = await form(); g.tick(true); g.sb.off(true); assert.equal(g.now()[3], true);
});
await T('the list does not load: it says so, and the plain fields work', async () => {
  const f = await form(null, true); assert.match(f.help(), /Could not load the suburb list/); f.type('suburb', 'Katoomba'); f.type('postcode', '2780'); assert.deepEqual(f.now(), ['Katoomba', '', '2780', false]); f.tick(true); assert.equal(f.sb.hand(), true); assert.match(f.c.asked, /^vendor\/au-suburbs\.js\?v=1$/);
});

const K = { suburb: 'Katoomba', state: 'NSW', postcode: '2780', out: true }, ODD = /That postcode doesn't match the suburb\. Check it\./;
await T('a saved postcode is never blanked: a letter typed and deleted changes nothing, another suburb keeps it and says so', async () => {
  const f = await form(K); f.type('suburb', 'Katoombax'); f.type('suburb', 'Katoomba'); f.save(); assert.deepEqual(f.now(), ['Katoomba', 'NSW', '2780', true]); assert.equal(f.flag(), 'Flagged as Outside Sydney');
  f.type('suburb', 'Parramatta'); f.save(); assert.deepEqual(f.now(), ['Parramatta', 'NSW', '2780', true]); assert.match(f.flag(), ODD); f.type('suburb', 'Madeup'); f.leave(); assert.equal(f.now()[2], '2780'); assert.match(f.flag(), ODD); f.type('suburb', 'katoomba'); f.leave(); assert.doesNotMatch(f.flag(), ODD);
});
await T('a picked suburb: the same name typed back brings back state, postcode and tick, a tick changed by hand too', async () => {
  for (const hand of [false, true]) { const f = await form(); f.type('suburb', 'wollongong'); f.key('ArrowDown'); f.key('Enter'); f.leave(); if (hand) f.tick(false); f.type('suburb', 'Madeup'); f.leave(); assert.deepEqual(f.now(), ['Madeup', '', '', false]); f.type('suburb', 'Wollongong'); f.leave(); assert.deepEqual(f.now(), ['Wollongong', 'NSW', '2500', !hand]); assert.equal(f.sb.hand(), hand); }
});
await T('a pasted postcode stays when the suburb is typed after it', async () => {
  const f = await form(); f.paste('address', '10 Madeup NSW 2786'); assert.deepEqual(f.now(), ['', 'NSW', '2786', true]); f.type('suburb', 'Mt Victoria'); f.leave(); assert.deepEqual(f.now(), ['Mt Victoria', 'NSW', '2786', true]); assert.equal(f.flag(), 'Flagged as Outside Sydney');
});
await T('no comma: the street is cut at the right place, however the suburb is written, or left whole when it is not clear', () => {
  for (const s of ['Brighton-Le-Sands', 'brighton le sands', 'BRIGHTON LE-SANDS', 'BrightonLeSands']) assert.equal(parse('9 Beach Rd ' + s + ' NSW 2216'), '9 Beach Rd|Brighton-Le-Sands|NSW|2216', s);
  assert.equal(parse('10 Station St Mt Victoria NSW 2786'), '10 Station St|Mount Victoria|NSW|2786'); assert.equal(parse("Unit 2, 5 Example Rd St Leonard's NSW 2065"), 'Unit 2, 5 Example Rd|St Leonards|NSW|2065'); assert.equal(parse("5 Example St McMahon's Point NSW 2060"), '5 Example St|McMahons Point|NSW|2060');
  assert.equal(parse('12 Example St Leonards NSW 2065'), '12 Example St Leonards||NSW|2065', 'Example St, or St Leonards?'); assert.equal(parse('9 Katoomba NSW 2780'), '9 Katoomba||NSW|2780'); assert.equal(parse('5 Example St North Richmond NSW 2753'), '5 Example St North Richmond||NSW|2753'); assert.equal(parse('Unit 2, Example St NSW 2780'), 'Unit 2, Example St||NSW|2780');
});
await T("the picker finds McMahon's Point, St. Leonard's, Saint Marys, Mt Druitt, Mt Colah and Mt Victoria", () => {
  for (const [q, want] of [["McMahon's Point", 'McMahons Point 2060'], ['McMahon’s P', 'McMahons Point 2060'], ["St. Leonard's", 'St Leonards 2065'], ['Saint Marys', 'St Marys 2760'], ['Mt Druitt', 'Mount Druitt 2770'], ['Mt. Colah', 'Mount Colah 2079'], ['mt victoria', 'Mount Victoria 2786']]) { const r = C.sbSearch(q)[0]; assert.equal(r && r.n + ' ' + r.p, want, q); }
  assert.equal(C.sbSearch('brighton le sands').length, 1, 'listed once');
});
await T('typed in full but not picked: filled in when one NSW suburb has that name, on leaving the box or on Save; otherwise left', async () => {
  for (const how of ['leave', 'save']) { const f = await form(); f.type('suburb', 'katoomba'); f[how](); assert.deepEqual(f.now(), ['Katoomba', 'NSW', '2780', true]); }
  for (const s of ['Summer Hill', 'Madeup']) { const f = await form(); f.type('suburb', s); f.leave(); assert.deepEqual(f.now(), [s, '', '', false]); } const f = await form(); f.type('state', 'VIC'); f.type('suburb', 'Katoomba'); f.leave(); assert.equal(f.now()[2], '');
});
await T('a suburb and postcode that do not belong together: a quiet line, and nothing is changed; no state needed when they do', async () => {
  for (const [t, now] of [['1 Example St, Katoomba NSW 2000', ['Katoomba', 'NSW', '2000', false]], ['Richmond VIC 2753', ['Richmond', 'VIC', '2753', false]]]) { const f = await form(); f.paste('address', t); assert.deepEqual(f.now(), now); assert.match(f.flag(), ODD); }
  const f = await form(); f.paste('address', '1 Example St, Katoomba NSW 2780'); assert.doesNotMatch(f.flag(), ODD);
  assert.equal(parse('Katoomba 2780'), '|Katoomba|NSW|2780'); assert.equal(parse('12 Example St Katoomba 2780'), '12 Example St|Katoomba|NSW|2780'); assert.equal(parse('Katoomba 2000'), null); assert.equal(parse('12 Example St 2780'), null);
});

/* saving */
const core = read('pipeline/pl-core.js'), S = vm.createContext({ $: () => null }); vm.runInContext(between(core, 'function cleanPhone', 'function fmtPhone') + between(src, 'const EMAIL_OK', '/* a second email must look like one'), S);
const phone = v => { try { return S.checkPhone(v, { el: 1 }); } catch (e) { return e.message; } };
await T('phone: 10 Australian digits, or overseas with + or 00 and 8 to 15 digits', () => {
  for (const v of ['0412 345 678', '02 9876 5432', '+61 412 345 678', '61412345678', '412345678', '1300 123 456', '+977 9841234567', '+6591234567']) assert.equal(phone(v), v, v); assert.equal(phone('00977 9841234567'), '+977 9841234567');
  for (const v of ['12345', '04123456789', '9841234567', '+61 0412 345 678', '+1234567', '+1234567890123456', 'ask Sita 0412345678', '041234567']) assert.match(phone(v), /does not look right/, v);
});
const FORM = { first_name: 'Sita', last_name: 'Example', phone: '+977 9841234567', email: 'sita@example.com', qualification_id: null, fee: null, send_welcome: false, class_needed: 'full', outside_sydney: true, address: '12 Example St', suburb: 'Katoomba', state: 'NSW', postcode: '2780' };
async function save(v, o) {
  o = o || {}; const W = [], person = o.existing || null;
  const c = vm.createContext({ Object, String, Number, Promise, Error, SAVE: null, existing: null, warned: false, lk: { get: () => person }, ME: { name: 'Test Staff' }, PS: { ready: true }, FE: { ready: true }, NL_BOOK_AGAIN: '', nlCareWork: () => null, courseTakes: () => 'both', sydToday: () => '2026-12-23', defaultQual: () => null, $: () => null, cleanPhone: S.cleanPhone,
    fieldError: (k, t) => Object.assign(new Error(t), { field: k }), checkPhone: S.checkPhone, checkEmail: S.checkEmail, checkEmail2() {}, tidyStudent: x => { x.phone = S.cleanPhone(x.phone); return x; }, findSameContact: async () => [], findDupes: async () => [], bkFullOk: async () => true, psCourseOf: async () => ({}), fullName: () => 'Old Lead', toast() {}, go() {}, qualPrompt() {}, setTimeout() {},
    nlWhy: e => e.message, nlOpen: (m, id, t) => W.push(['open', id, t]), sel: async () => [], ins: async (t, r) => { W.push(['ins', t, r]); return { id: 'x1' }; }, upd: async (t, q, r) => { W.push(['upd', t, r]); if (o.tickFail) throw new Error('No answer.'); }, api: async (p, b) => { W.push(['rpc', p, b.body]); if (o.fail) throw new Error('No answer.'); return { json: async () => ({ ok: true }) }; } });
  vm.runInContext(between(src, 'const save = async (v, m) => {', '  /* first name is checked in save()').replace('const save = ', 'SAVE = '), c);
  let err = null; try { await c.SAVE(Object.assign({}, FORM, v), { el: 1, sb: { hand: () => !!o.hand } }); } catch (e) { err = e; } return { W, err };
}
await T('someone new: phone and email are required, checked beside the field, before anything is saved', async () => {
  for (const [v, field, re] of [[{ phone: null }, 'phone', /^Phone is required\.$/], [{ email: null }, 'email', /^Email is required\.$/]]) { const r = await save(v); assert.equal(r.err.field, field); assert.match(r.err.message, re); assert.equal(r.W.length, 0); }
  for (const v of [{ phone: '123' }, { email: 'sita' }]) { const r = await save(v); assert.match(r.err.message, /does not look right/); assert.equal(r.W.length, 0); }
});
await T('the person is saved first, then the address on their details; the tick is saved again only when changed by hand', async () => {
  let r = await save(); assert.deepEqual(r.W.map(x => x[1]), ['nex_students', 'rpc/nex_save_details', 'nex_enrolments']); assert.ok(!('postcode' in r.W[0][2]) && !('address' in r.W[0][2])); assert.equal(r.W[0][2].phone, '9779841234567'); assert.equal(r.W[0][2].outside_sydney, true);
  assert.equal(JSON.stringify(r.W[1][2]), JSON.stringify({ p_student: 'x1', p: { address: '12 Example St', suburb: 'Katoomba', state: 'NSW', postcode: '2780' } }));
  r = await save({ outside_sydney: false }, { hand: true }); assert.deepEqual(r.W.slice(1, 3).map(x => x[1]), ['rpc/nex_save_details', 'nex_students']); assert.equal(r.W[2][2].outside_sydney, false);
  r = await save({ address: null, suburb: null, state: null, postcode: null }); assert.deepEqual(r.W.map(x => x[1]), ['nex_students', 'nex_enrolments'], 'the address is optional');
});
await T('the address could not be saved: the enrolment still is, the form closes and says so, and nobody is added twice', async () => {
  const r = await save({}, { fail: true }); assert.equal(r.err, null); assert.equal(r.W.filter(x => x[1] === 'nex_students').length, 1); assert.ok(r.W.some(x => x[1] === 'nex_enrolments')); assert.match(r.W.at(-1)[2], /^The lead was added, but the address was not saved: No answer\. Press Edit personal details/); assert.equal(r.W.at(-1)[0], 'open');
});
await T('the address saved but the tick changed by hand did not: that is what it says', async () => {
  const r = await save({}, { hand: true, tickFail: true }), t = r.W.at(-1)[2]; assert.match(t, /^The lead and the address were saved, but your change to the Outside Sydney tick was not: No answer\./); assert.doesNotMatch(t, /address was not saved/); assert.ok(r.W.some(x => x[1] === 'nex_enrolments'));
});
await T('someone already in Yatra: no phone or email asked for, and no address saved', async () => {
  const r = await save({ phone: null, email: null, qualification_id: 'c3', outside_sydney: false }, { existing: { id: 'p9' } }); assert.equal(r.err, null); assert.deepEqual(r.W.map(x => x[1]), ['nex_enrolments']); assert.ok(!('postcode' in r.W[0][2]));
});
await T('Edit contact: only a saved phone or email is required, and only a changed one is checked', async () => {
  const run = async (s, v) => { let f, b; const U = [], c = vm.createContext({ modalStack: [], personTakes: () => true, $: () => null, cleanPhone: S.cleanPhone, checkPhone: S.checkPhone, checkEmail: S.checkEmail, checkEmail2() {}, tidyStudent: x => x, findSameContact: async () => [], findDupes: async () => [], fieldHtml: () => '', toast() {}, render() {}, readFields: () => v, upd: async (t, q, r) => { U.push(r); },
    studentFields: x => (f = ['phone', 'email'].map(k => ({ k, value: x[k] }))), openModal: o => { b = o.buttons[1]; } }); vm.runInContext(between(src, 'function editContact(s, enr) {', '/* the readiness probe'), c); c.editContact(s); let err = ''; try { await b.run({ el: 1 }); } catch (e) { err = e.message; } return [f.map(x => !!x.required), err, U.length]; };
  assert.deepEqual(await run({ phone: '123', email: '' }, { phone: '123', email: null }), [[true, false], '', 1], 'an old odd number does not block'); assert.match((await run({ phone: '123' }, { phone: '1234' }))[1], /phone number does not look right/); assert.match((await run({ email: 'a@example.com' }, { email: 'bad' }))[1], /email does not look right/);
});
await T('Edit personal details saves the tick after the details; the list, the record and the Filters show the flag', () => {
  const ed = between(src, "if (a === 'editDet') {", "if (a === 'archive')"); assert.ok(ed.indexOf('nex_save_details') < ed.indexOf("upd('nex_students'")); assert.match(ed, /async \(\{ outside_sydney, \.\.\.v \}\)/);
  assert.equal((src.match(/outside_sydney \? outPill\(\)/g) || []).length, 2); assert.match(src, /if \(kind === 'lead' && SL\.out\) query \+= '&outside_sydney=is\.true'/); assert.match(src, /out: '#slOut'/); assert.match(src, /add\('out', 'Outside Sydney'\)/);
});
await T('the SQL: header, no access for staff, additive; the wiring; the credit', () => {
  assert.match(sql, /^-- (NOT APPLIED|APPLIED)/); assert.equal((sql.match(/^revoke all on function [^;]+ from public, anon, authenticated;$/gm) || []).length, 2); assert.doesNotMatch(sql.replace(/^--.*$/gm, ''), /alter table|delete from|not null;/i);
  assert.match(read('nex.html'), /'pl-suburb','pl-students'/); assert.match(read('.github/workflows/check.yml'), /test-leadaddress\.mjs/); assert.match(read('vendor/au-suburbs.js').slice(0, 300), /GeoNames .*CC BY 4\.0/);
});
console.log('\ntest-leadaddress: all ' + n + ' tests passed');
