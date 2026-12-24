// Leads > Unsynced forms (pipeline/pl-students.js: ufLoad, ufLink, ufLead). The real files in a node `vm` with a stub page; nothing touches a database. Names are made up.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const read = f => fs.readFileSync(f, 'utf8'), stub = () => new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => '' : stub(), apply: () => stub(), set: () => true });
const ctx = vm.createContext({ console, document: stub(), window: stub(), navigator: {}, sessionStorage: { getItem() { return null; }, setItem() {} }, localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} }, setTimeout, clearTimeout, setInterval() {}, route() {},
  fetch: async () => { throw new Error('network is stubbed'); }, Element: { prototype: {} }, location: { hash: '' }, history: {}, URLSearchParams, HRS: { locked: false }, Event: class { constructor(t) { this.type = t; } }, BroadcastChannel: class { addEventListener() {} postMessage() {} close() {} } });
['pl-core', 'pl-ui', 'pl-payments', 'pl-students'].forEach(f => vm.runInContext(read('pipeline/' + f + '.js'), ctx, { filename: f }));
const R = s => vm.runInContext(s, ctx);
R(`var empty = (a, b) => a + ' ' + b; var ROWS = [], RPC = [], MODAL = null, PICK = null, TOAST = [], FAIL = null;
  selAll = async (t, q) => { ASK = [t, q]; return ROWS; }; var ASK = null; pickStudent = (t, cb, first) => { PICK = { t, cb, first }; }; openModal = o => { MODAL = o; return { el: {} }; }; toast = m => { TOAST.push(m); };
  api = async (p, o) => { if (FAIL) throw FAIL; RPC.push([p, o.body]); return {}; };`);
let n = 0; const t = async (name, f) => { await f(); n++; console.log('ok  ' + name); };
const page = () => { const el = {}, q = s => (el[s] = el[s] || { innerHTML: '', dataset: {}, addEventListener(k, f) { this.on = f; } }); return { innerHTML: '', querySelector: q, querySelectorAll: s => { const k = /\[data-(\w+)\]/.exec(s)[1], h = q('#ufList').innerHTML; const got = [...h.matchAll(new RegExp('data-' + k + '="([^"]+)"', 'g'))].map(m => ({ dataset: { [k]: m[1] } })); return (el['_' + k] = got); }, el }; };
const F = (id, o) => Object.assign({ id, name: 'Robin Sample', email: 'robin@example.com', phone: '0400 000 001', qualification: 'Sample course', created_at: '2026-12-20T01:00:00Z' }, o);
ctx.ROWS = [F('f1'), F('f2', { name: '<img src=x>', email: null, phone: null, qualification: null }), F('f3', { name: 'Eli Pretend', email: 'eli@example.com', phone: '0400000003' })];

await t('every form with no student is listed, newest first, and what students typed is escaped', async () => {
  const b = page(), foot = {}; await R('ufLoad')(b, foot, () => {}); assert.equal(ctx.ASK[0], 'nex_enrolment_form_log'); assert.match(ctx.ASK[1], /student_id=is\.null&order=created_at\.desc/); assert.doesNotMatch(ctx.ASK[1], /row_text/, 'the personal answers are not read');
  const h = b.el['#ufList'].innerHTML; assert.equal((h.match(/data-ufl=/g) || []).length, 3); assert.equal((h.match(/data-ufa=/g) || []).length, 3); assert.doesNotMatch(h, /<img/); assert.match(foot.innerHTML, /3 forms not linked/);
  b.el['#ufQ'].on({ target: { value: '0400000003' } }); assert.equal((b.el['#ufList'].innerHTML.match(/data-ufl=/g) || []).length, 1); assert.match(foot.innerHTML, /1 of 3 forms/); b.el['#ufQ'].on({ target: { value: '' } });
});
await t('none left: it says so', async () => { const keep = ctx.ROWS; ctx.ROWS = []; const b = page(), f = {}; assert.equal(await R('ufLoad')(b, f), 0); assert.match(b.innerHTML, /Every form is linked/); ctx.ROWS = keep; });
await t('a view-only account sees the buttons locked', async () => { R('ME.viewOnly = true'); const b = page(); await R('ufLoad')(b, {}); assert.equal((b.el['#ufList'].innerHTML.match(/aria-disabled="true"/g) || []).length, 6); assert.equal(b.el._ufl, undefined); R('ME.viewOnly = false'); });
await t('Link: the search starts on the name; both sides are shown and a warning when neither email nor phone agree', async () => {
  let done = 0; R('ufLink')(ctx.ROWS[0], () => { done++; }); assert.equal(ctx.PICK.first, 'Robin Sample');
  ctx.PICK.cb({ id: 's1', first_name: 'Robin', last_name: 'Sample', email: 'other@example.com', phone: '0499999999' }); assert.match(ctx.MODAL.body, /The email and phone are both different/); assert.equal((ctx.MODAL.body.match(/>Same</g) || []).length, 1, 'only the name'); assert.equal(ctx.RPC.length, 0, 'nothing is saved yet');
  ctx.PICK.cb({ id: 's1', first_name: 'Rob', last_name: 'Sample', email: 'x@example.com', phone: '0400000001' }); assert.doesNotMatch(ctx.MODAL.body, /both different/);
  await ctx.MODAL.buttons[1].run(); assert.deepEqual(JSON.parse(JSON.stringify(ctx.RPC)), [['rpc/nex_enrolment_form_link_by_hand', { p_log: 'f1', p_student: 's1' }]]); assert.equal(done, 1); assert.match(ctx.TOAST[0], /Form linked to Rob Sample/);
  ctx.FAIL = Object.assign(new Error('x'), { status: 404 }); await assert.rejects(ctx.MODAL.buttons[1].run(), /not switched on yet/); ctx.FAIL = null; assert.equal(done, 1);
});
await t('Add as lead: the New lead form opens with the name, email and phone from the form', async () => {
  const box = {}; ctx.M = { el: { querySelector: s => (box[s] = box[s] || { value: '', seen: [], dispatchEvent(e) { this.seen.push(e.type); } }) } }; R('newStudent = async () => M');
  await R('ufLead')(F('f9', { name: ' Robin  Middle Sample ', email: 'Robin@Example.com' })); assert.deepEqual(['first_name', 'last_name', 'email', 'phone'].map(k => box['#f_' + k].value), ['Robin Middle', 'Sample', 'robin@example.com', '0400000001']); assert.deepEqual(box['#f_email'].seen, ['input', 'change'], 'so the lookup for an existing person runs');
});
console.log(n + ' passed');
