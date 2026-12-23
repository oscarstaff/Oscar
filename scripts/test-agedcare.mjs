// Tests: the Add an aged care form, Edit details and Remove on a student's row (pipeline/pl-batches.js, formModal and fieldHtml in pl-ui.js), and the source of scripts/sql/placement-unassign.sql.
// The real files run in a node `vm` with a stub page. Every network call is stubbed: nothing here touches a database. Names are made up.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const read = f => fs.readFileSync(f, 'utf8');
const stub = () => new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => '' : stub(), apply: () => stub(), set: () => true });
const PAGE = {}, ALL = {}, ROUTES = [];
const doc = { hidden: false, activeElement: null, addEventListener() {}, querySelector: s => PAGE[s] || null, querySelectorAll: s => ALL[s] || [], getElementById: () => null, createElement: () => stub(), body: stub(), documentElement: stub() };
const ctx = vm.createContext({ console, document: doc, window: stub(), navigator: {}, sessionStorage: { getItem() { return null; }, setItem() {} }, localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
  setTimeout, clearTimeout, setInterval() {}, route: (re, f) => ROUTES.push([re, f]), fetch: async () => { throw new Error('network is stubbed'); }, Element: { prototype: {} }, location: { hash: '' }, history: { state: null, replaceState() {} },
  URLSearchParams, AbortController, HRS: { locked: false }, BroadcastChannel: class { addEventListener() {} postMessage() {} close() {} }, Option: class { constructor(l, v) { this.label = l; this.value = v; } } });
['pl-core', 'pl-ui', 'pl-placement', 'pl-batches', 'pl-readyq', 'pl-pip'].forEach(f => vm.runInContext(read('pipeline/' + f + '.js'), ctx, { filename: f }));
const R = s => vm.runInContext(s, ctx), J = x => JSON.parse(JSON.stringify(x));
R(`
  var W, DB, HTTP, REPLY, AFTER;
  function fresh() { W = { ins: [], upd: [], rpc: [], del: [], toast: [], modal: [], fac: [], render: 0, order: [] }; HTTP = null; REPLY = {}; AFTER = null; BT.rowLock = 0; BT.tab = 'not_confirmed';
    DB = { nex_facilities: [{ id: 'f1', name: 'Test Lodge' }, { id: 'f2', name: 'Sample House' }], nex_batch_facilities: [], nex_batches: [], nex_placements: [], nex_logbook_handouts: [] }; }
  fresh();
  sydToday = () => '2026-12-23';
  sel = async (t, q) => { W.order.push('sel ' + t); const rows = DB[t] || [], m = /starts_on=eq\\.([\\d-]+)/.exec(q), f = /facility_id=eq\\.(\\w+)/.exec(q); return rows.filter(r => (t !== 'nex_batches' || !m || r.starts_on === m[1]) && (t !== 'nex_batch_facilities' || !f || r.facility_id === f[1])); };
  ins = async (t, r) => { W.order.push('ins ' + t); if (HTTP && t === 'nex_batch_facilities') { const e = new Error('duplicate key'); e.status = HTTP; throw e; } W.ins.push([t, r]); return Object.assign({ id: 'new-' + t }, r); };
  upd = async (t, m, p) => { W.upd.push([t, m, p]); return { id: 'x' }; };
  del = async (...a) => { W.del.push(a); };
  api = async (p, o) => { W.rpc.push([p, o.body]); if (HTTP) { const e = new Error(HTTP === 404 ? 'Could not find the function' : 'Already removed. Refresh.'); e.status = HTTP; throw e; } return { json: async () => REPLY }; };
  toast = (m, bad) => { W.toast.push([m, !!bad]); };
  openModal = o => { const m = { opt: o, el: MODALROOT }; W.modal.push(o); return m; };
  render = async () => { W.render++; }; btRefresh = () => { W.render++; };
  facilityForm = (r, after) => { W.fac.push(after); }; clearErr = () => {};
  afterRender = f => { AFTER = f; }; ppAskedRows = async () => [];
`.replace('MODALROOT', '{ querySelector: s => ROOT[s] || null, querySelectorAll: () => [] }'));
ctx.ROOT = {};
const W = () => ctx.W, DB = o => Object.assign(ctx.DB, o);
let n = 0; const t = async (name, f) => { R('fresh()'); ctx.ROOT = {}; [PAGE, ALL].forEach(o => Object.keys(o).forEach(k => delete o[k])); await f(); n++; console.log('ok  ' + name); };
/* put values in the form, then press the main button the way openModal does */
const fill = v => { for (const [k, x] of Object.entries(v)) ctx.ROOT['#f_' + k] = Object.assign(ctx.ROOT['#f_' + k] || {}, { value: String(x), removeAttribute() {}, insertAdjacentHTML(w, h) { this.after = h; }, add(o) { (this.added = this.added || []).push(o); } }); };
const press = async o => { try { await o.buttons.find(b => b.primary).run({ el: { querySelector: s => ctx.ROOT[s] || null, querySelectorAll: () => [] } }); return null; } catch (e) { return e; } };
const BLANK = { facility_id: 'f1', orientation_on: '2027-01-11', orientation_time: '09:30', quota_am: 2, quota_pm: 1, quota_night: 0, shift_note: 'AM 7–3', orientation_note: 'Bring ID' };
const add = async v => { fill(Object.assign({}, BLANK, v)); await R('agedCareNew()'); ctx.ROOT['#acNewFac'] = ctx.ROOT['#acNewFac'] || {}; return W().modal.at(-1); };
const labels = h => [...h.matchAll(/<label class="nx-lbl"[^>]*>([^<]*)/g)].map(m => m[1]);

await t('Add: the fields, their order, the note and the wide four-column layout', async () => {
  ctx.ROOT['#acNewFac'] = {}; const o = await add();
  assert.deepEqual(labels(o.body), ['Aged care *', 'Orientation date *', 'Orientation time', 'AM places', 'PM places', 'Night places', 'Shift times', 'Orientation notes']);
  assert.doesNotMatch(o.body, /Target placement|Start time|f_starts_on|f_start_time/);
  assert.match(o.body, /id="f_orientation_time"[^]*Orientation date and time also set the placement start\.[^]*id="f_quota_am"/); assert.match(o.body, /placeholder="e\.g\. AM 7–3, PM 2–10"/);
  assert.equal(o.wide, true); assert.match(o.body, /class="nx-form ac-form"/); assert.equal((o.body.match(/<div class="ac-half">/g) || []).length, 2);
  assert.match(o.body, /id="f_orientation_on" type="date" value=""/, 'the date starts empty');
  assert.match(ctx.ROOT['#f_facility_id'].after, /Not in the list\? Add a new aged care/, 'the link is under the Aged care field');
  const css = read('nex.html'); assert.match(css, /@media \(min-width:761px\)\{\.nx-form\.ac-form\{grid-template-columns:repeat\(4,minmax\(0,1fr\)\)\}\.ac-form \.ac-half\{grid-column:span 2\}\}/);
});
await t('Add: orientation is saved as the start too; the card keeps no date of its own', async () => {
  ctx.ROOT['#acNewFac'] = {}; assert.equal(await press(await add()), null);
  assert.deepEqual(J(W().ins), [['nex_batches', { starts_on: '2027-01-11' }], ['nex_batch_facilities', { batch_id: 'new-nex_batches', facility_id: 'f1', orientation_on: '2027-01-11', orientation_time: '09:30', quota_am: 2, quota_pm: 1, quota_night: 0, shift_note: 'AM 7–3', orientation_note: 'Bring ID', start_time: '09:30' }]]);
  R('fresh()'); assert.equal(await press(await add({ orientation_time: '' })), null); assert.equal(W().ins[1][1].start_time, null);
});
await t('Add: no orientation date, nothing is saved', async () => {
  ctx.ROOT['#acNewFac'] = {}; const e = await press(await add({ orientation_on: '' })); assert.equal(e.message, 'Orientation date is required.'); assert.equal(W().ins.length, 0);
});
await t('Add: the same aged care on the same day is refused before a batch is made; a moved card counts on its own day', async () => {
  ctx.ROOT['#acNewFac'] = {}; const card = (s, b) => DB({ nex_batch_facilities: [{ id: 'c1', facility_id: 'f1', starts_on: s, nex_batches: { starts_on: b } }] });
  card(null, '2027-01-11'); let e = await press(await add()); assert.equal(e.field, 'orientation_on'); assert.match(e.message, /already has a card for that date/); assert.equal(W().ins.length, 0);
  card('2027-01-11', '2027-01-04'); assert.ok(await press(await add())); assert.equal(W().ins.length, 0);
  assert.equal(await press(await add({ facility_id: 'f2' })), null);
  R('fresh()'); card('2027-01-12', '2027-01-11'); assert.equal(await press(await add()), null, 'its card was moved off that day');
  R('fresh()'); ctx.HTTP = 409; e = await press(await add()); assert.equal(e.field, 'orientation_on', 'the database refusing a double says the same');
});
await t('Add a new aged care: the Add form stays open and the new one is chosen', async () => {
  const link = ctx.ROOT['#acNewFac'] = {}; await add(); link.onclick(); assert.equal(W().fac.length, 1); assert.equal(W().modal.length, 1);
  const s = ctx.ROOT['#f_facility_id']; assert.equal(s.value, 'f1', 'Cancel leaves everything'); W().fac[0]({ id: 'f9', name: 'New Place' });
  assert.equal(s.value, 'f9'); assert.equal(s.added[0].label, 'New Place'); assert.equal(ctx.ROOT['#f_shift_note'].value, 'AM 7–3'); assert.equal(W().modal.length, 1);
});

/* ---------- the card page ---------- */
const ID = '00000000-0000-0000-0000-0000000000c1', CARD = { id: ID, facility_id: 'f1', starts_on: null, start_time: null, orientation_on: null, orientation_time: null, quota_am: 2, quota_pm: 0, quota_night: 0, is_others: false, nex_facilities: { name: 'Test Lodge' }, nex_batches: { id: 'b1', starts_on: '2027-01-11' } };
const P = (id, o) => Object.assign({ id, enrolment_id: 'e' + id, batch_facility_id: ID, shift: 'am', status: 'site_date_allocated', confirmation: 'not_confirmed', start_date: '2027-01-11', note: null, archived_at: null, nex_enrolments: { student_id: 's' + id, qualification_id: null, nex_students: { id: 's' + id, first_name: 'Test', last_name: 'Student' + id } } }, o);
const page = async (c, places, tab, hand) => {
  DB({ nex_batch_facilities: [Object.assign({}, CARD, c)], nex_placements: places || [], nex_logbook_handouts: hand || [] }); R('BT').tab = tab || 'not_confirmed';
  const r = ROUTES.find(([re]) => re.test('/placement/aged-care/' + ID)); return r[1](r[0].exec('/placement/aged-care/' + ID));
};
const wire = () => { ['#acAdd', '#acEdit'].forEach(k => { PAGE[k] = {}; }); ctx.AFTER(); };
const edit = async (c, v, others) => { await page(c); if (others) DB({ nex_batch_facilities: ctx.DB.nex_batch_facilities.concat(others) }); wire(); PAGE['#acEdit'].onclick(); const o = W().modal.at(-1); fill(Object.assign({ orientation_on: '2027-01-11', orientation_time: '' }, v)); return [o, await press(o)]; };

await t('Edit details: the same fields and layout, plus its own; an old card shows its start date', async () => {
  let [o] = await edit({ start_time: '07:00' }); assert.deepEqual(labels(o.body), ['Orientation date *', 'Orientation time', 'AM places', 'PM places', 'Night places', 'Shift times', 'Orientation notes', 'Documents sent to the aged care on', 'Information sent to students on', 'Logbook', 'Note']);
  assert.equal(o.wide, true); assert.match(o.body, /id="f_orientation_on" type="date" value="2027-01-11"/); assert.match(o.body, /id="f_orientation_time" type="time" value="07:00"/);
  [o] = await edit({ orientation_on: '2027-01-12', orientation_time: '10:00', start_time: '07:00', starts_on: '2027-01-12' }); assert.match(o.body, /value="2027-01-12"/); assert.match(o.body, /value="10:00"/);
});
await t('Edit details: the start moves with orientation, and is null on the batch\'s own day', async () => {
  let e; [, e] = await edit({}, { orientation_on: '2027-01-13', orientation_time: '10:00' }); assert.equal(e, null); let p = W().upd.at(-1)[2]; assert.equal(p.starts_on, '2027-01-13'); assert.equal(p.orientation_on, '2027-01-13'); assert.equal(p.start_time, '10:00');
  [, e] = await edit({ starts_on: '2027-01-13' }, {}); assert.equal(e, null); p = W().upd.at(-1)[2]; assert.equal(p.starts_on, null); assert.equal(p.start_time, null); assert.equal(W().ins.length, 0);
});
await t('Edit details: not onto a day that aged care already has; saving the same day is fine', async () => {
  const other = [{ id: 'c2', facility_id: 'f1', starts_on: null, nex_batches: { starts_on: '2027-01-18' } }];
  let [, e] = await edit({}, { orientation_on: '2027-01-18' }, other); assert.equal(e.field, 'orientation_on'); assert.equal(W().upd.length, 0);
  [, e] = await edit({}, {}, other); assert.equal(e, null); assert.equal(W().upd.length, 1);
});
await t('students are grouped by shift, in the order of the day; an empty shift is left out and a student without one still shows', async () => {
  const h = await page({}, [P('1', { shift: 'night' }), P('2'), P('3', { shift: null }), P('4'), P('5', { shift: 'pm', confirmation: 'confirmed' }), P('6', { shift: 'pm', status: 'withdrawn' })]), g = h.split('<section class="ac-shift"').slice(1);
  assert.deepEqual(g.map(x => /aria-label="([^"]+)"/.exec(x)[1]), ['AM', 'Night', 'No shift']); assert.deepEqual(g.map(x => (x.split('</section>')[0].match(/Student\d/g) || []).filter((v, i, a) => a.indexOf(v) === i).join()), ['Student2,Student4', 'Student1', 'Student3']);
  assert.match(g[0], /AM <span class="nx-muted">2 students</); assert.match(g[1], />1 student</); assert.match(h, /Withdrawn or closed \(1\)[^]*Student6[^]*>PM</, 'a closed row says its own shift');
});
await t('Remove shows on live Not Confirmed and Confirmed rows, and nowhere else', async () => {
  const has = async (o, tab, c, h) => /data-rm="1"/.test(await page(c, [P('1', o)], tab, h));
  assert.equal(await has({}), true); assert.equal(await has({ confirmation: 'confirmed' }, 'confirmed'), true); assert.equal(await has({ start_date: '2026-12-23' }), true, 'on the start day'); assert.equal(await has({ status: null }), true);
  assert.equal(await has({ confirmation: 'didnt_agree' }, 'didnt_agree'), false); for (const s of ['started', 'completed', 'withdrawn', 'cancelled', 'denied', 'not_accommodated', 'rejected']) assert.equal(await has({ status: s }), false, s);
  assert.equal(await has({ start_date: '2026-12-22' }), false); assert.equal(await has({ start_date: null }, '', { starts_on: '2026-12-22' }), false); assert.equal(await has({}, '', {}, [{ id: 'h', placement_id: '1' }]), false, 'a logbook was given'); assert.equal(await has({ archived_at: '2026-12-20' }), false); assert.equal(await has({ confirmation: 'confirmed' }, '', { is_others: true }), false);
  const h = await page({}, [P('1', { confirmation: 'confirmed' })], 'confirmed'); assert.match(h, /aria-label="Remove Test Student1">Remove<\/button><span class="ac-sep"[^>]*><\/span><button[^>]*data-wd="1">Withdraw/, 'after Edit, before the line; Withdraw stays last'); assert.match(h, /data-ed="1">Edit<\/button><button[^>]*data-rm/);
});
const remove = async (o, c) => { await page(c, [P('1', o)], (o || {}).confirmation); const b = { dataset: { rm: '1' }, closest: () => null }; ALL['#acStu [data-rm]'] = [b]; wire(); b.onclick(); return W().modal.at(-1); };
await t('Remove asks first, in plain words, and says what is lost', async () => {
  let o = await remove(); assert.match(o.body, /Remove Test Student1 from Test Lodge\? Use this if they were added by mistake\. They go back to the unassigned list\. This is not a withdrawal\./); assert.doesNotMatch(o.body, /lost/); assert.equal(W().rpc.length, 0); assert.equal(o.hold, true);
  o = await remove({ confirmation: 'confirmed', note: 'Call first' }); assert.match(o.body, /Their Confirmed mark and note on this card will be lost\./); o = await remove({ note: 'x' }); assert.match(o.body, /Their note on this card/);
  o = await remove({ nex_enrolments: { nex_students: { id: 's', first_name: '<b>x', last_name: '' } } }); assert.doesNotMatch(o.body, /<b>x/);
});
await t('Remove calls the one function with what was on screen: never an update, a delete or a withdrawal', async () => {
  const o = await remove({ confirmation: 'confirmed' }); assert.equal(await press(o), null); await new Promise(r => setTimeout(r, 0));
  assert.deepEqual(J(W().rpc), [['rpc/nex_placement_unassign', { p_id: '1', p_card: ID, p_confirmation: 'confirmed', p_status: 'site_date_allocated' }]]); assert.equal(W().upd.length + W().del.length + W().ins.length, 0); assert.deepEqual(J(W().toast), [['Test Student1 removed', false]]); assert.equal(W().render, 1);
  R('fresh()'); const o2 = await remove(); ctx.REPLY = { still_placed: true }; await press(o2); assert.equal(W().toast[0][0], 'Test Student1 removed. They still have another placement.');
});
await t('Remove that fails: the reason shows in the dialog, the row stays, nothing else is tried', async () => {
  for (const [code, msg] of [[404, 'Remove is not switched on yet. Nothing was changed.'], [400, 'Already removed. Refresh.']]) { R('fresh()'); const o = await remove(); ctx.HTTP = code; const e = await press(o); assert.equal(e.message, msg); assert.equal(W().toast.length + W().upd.length + W().del.length + W().render, 0); assert.equal(W().rpc.length, 1); }
});
await t('the SQL: says whether it was applied, signed-in staff only, one row, never a status change', () => {
  const s = read('scripts/sql/placement-unassign.sql'), code = s.replace(/--.*$/gm, ''); assert.match(s, /^-- (NOT )?APPLIED/); assert.match(code, /security definer\s+set search_path to 'public', 'pg_temp'/); assert.match(code, /auth\.uid\(\) is null or coalesce\(public\.nex_view_only\(\), false\) or not coalesce\(public\.nex_open\(\), false\)/);
  assert.match(code, /revoke all on function [^;]* from public, anon, authenticated, service_role;\s*grant execute on function [^;]* to authenticated;/); assert.deepEqual(code.match(/delete from [^;]*;/g), ['delete from public.nex_placements where id = pl.id;']); assert.doesNotMatch(code, /\bupdate public\.|insert into/); assert.match(code, /for update;/);
  const view = read('scripts/sql/placement-queue-placement-calls.sql'); for (const k of R('BT_OFF')) { assert.ok(code.includes("'" + k + "'")); assert.ok(view.includes("'" + k + "'")); }
});
await t('no wording still asks for a separate start date', () => {
  for (const f of ['pl-batches', 'pl-help', 'pl-placement']) assert.doesNotMatch(read('pipeline/' + f + '.js'), /target (placement )?start|date you want students to start|day you want students to start/i, f);
  const f = read('pipeline/pl-help.js'); assert.match(f, /How do I add an aged care for placement\?/); assert.match(f, /press Remove on the student/); assert.match(read('.github/workflows/check.yml'), /test-agedcare\.mjs/);
});
console.log(n + ' passed');
