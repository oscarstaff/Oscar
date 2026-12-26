// Tests: Recur aged care, Pip's question above the Placement tabs (pipeline/pl-batches.js recur*, the yesno field in pl-ui.js) and the source of scripts/sql/aged-care-recur.sql.
// The real files run in a node `vm` with a stub page. Every network call is stubbed: nothing here touches a database. Names are made up.
// What is due, whose it is and what is copied is decided in the database: see scripts/scratch-pg/run-aged-care-recur.sh.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const read = f => fs.readFileSync(f, 'utf8');
const stub = () => new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => '' : stub(), apply: () => stub(), set: () => true });
const CLICK = [], PAGE = {};
const doc = { hidden: false, activeElement: null, addEventListener: (ev, f) => { if (ev === 'click') CLICK.push(f); }, querySelector: s => PAGE[s] || null, querySelectorAll: () => [], getElementById: () => null, createElement: () => stub(), body: stub(), documentElement: stub() };
const ctx = vm.createContext({ console, document: doc, window: stub(), navigator: {}, sessionStorage: { getItem() { return null; }, setItem() {} }, localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
  setTimeout, clearTimeout, setInterval() {}, route() {}, fetch: async () => { throw new Error('network is stubbed'); }, Element: { prototype: {} }, location: { hash: '' }, history: { state: null, replaceState() {} },
  URLSearchParams, AbortController, HRS: { locked: false }, BroadcastChannel: class { addEventListener() {} postMessage() {} close() {} } });
['pl-core', 'pl-ui', 'pl-placement', 'pl-batches', 'pl-pip'].forEach(f => vm.runInContext(read('pipeline/' + f + '.js'), ctx, { filename: f }));
const R = s => vm.runInContext(s, ctx), J = x => JSON.parse(JSON.stringify(x));
R(`
  var W, DUE, COL, HTTP, ROOT;
  function fresh() { W = { sel: [], ins: [], upd: [], rpc: [], toast: [], err: [], modal: [], render: 0 }; DUE = []; COL = true; HTTP = null; ROOT = {}; ME.name = 'Test Person'; ME.viewOnly = false; ME.admin = true; Object.assign(RECUR, { ready: false, p: null, at: 0 }); }
  fresh();
  sydToday = () => '2026-12-28';
  const fail = s => { const e = new Error('no'); e.status = s; throw e; };
  sel = async (t, q) => { W.sel.push([t, q]); if (t === 'nex_recur_due') return DUE === null ? fail(404) : DUE; if (/^select=recur_aged_care/.test(q)) return COL === true ? [] : fail(COL); return t === 'nex_facilities' ? [{ id: 'f1', name: 'Test Lodge' }] : []; };
  ins = async (t, r) => { W.ins.push([t, r]); return Object.assign({ id: 'new' }, r); };
  upd = async (t, m, p) => { if (HTTP) fail(HTTP); W.upd.push([t, m, p]); return { id: 'x' }; };
  api = async (p, o) => { W.rpc.push([p, o.body]); if (HTTP) fail(HTTP); return { json: async () => 'new' }; };
  toast = m => { W.toast.push(m); }; showError = (e, t) => { W.err.push(t); }; render = () => { W.render++; }; btRefresh = () => {};
  openModal = o => { const m = { opt: o, el: { querySelector: s => ROOT[s] || null, querySelectorAll: () => [] } }; W.modal.push(o); return m; };
`);
let n = 0; const t = async (name, f) => { R('fresh()'); Object.keys(PAGE).forEach(k => delete PAGE[k]); await f(); n++; console.log('ok  ' + name); };
const fill = v => { ctx.ROOT['#acNewFac'] = {}; for (const [k, x] of Object.entries(v)) ctx.ROOT['#f_' + k] = { value: String(x), removeAttribute() {}, insertAdjacentHTML() {} }; };
const press = async o => { try { await o.buttons.find(b => b.primary).run({ el: { querySelector: s => ctx.ROOT[s] || null } }); return null; } catch (e) { return e; } };
const DUE = (id, name) => ({ id, facility: name || 'Test Lodge', start: '2026-12-14' });
/* #plPip: enough of an element for the buttons in it */
const box = () => { const els = {}; return { html: '', set innerHTML(h) { this.html = h; for (const k of ['#pipYes', '#pipNo']) { if (h.includes('id="' + k.slice(1) + '"')) els[k] = { focus() { this.focused = true; } }; else delete els[k]; } }, get innerHTML() { return this.html; }, querySelector: s => els[s] || null, querySelectorAll: () => Object.values(els) }; };
const YN = v => new RegExp('value="' + v + '" aria-pressed="true"');

await t('the toggle: a labelled group of two real buttons, No unless the card says Yes', () => {
  const F = v => R('fieldHtml')({ k: 'recur_aged_care', label: 'Recur aged care', type: 'yesno', value: v, help: 'Why' });
  assert.match(F(undefined), YN('false')); assert.match(F(false), /id="f_recur_aged_care" value="false"/); assert.match(F(true), YN('true')); assert.equal((F(true).match(/aria-pressed="true"/g) || []).length, 1);
  assert.match(F(), /role="group" aria-labelledby="f_recur_aged_care_lb" aria-describedby="f_recur_aged_care_hp"/); assert.match(F(), /id="f_recur_aged_care_lb">Recur aged care</); assert.equal((F().match(/type="button"/g) || []).length, 2);
  const input = { value: 'false' }, mk = v => ({ value: v, attr: '', setAttribute(k, x) { this.attr = x; }, closest() { return this; } }), yes = mk('true'), no = mk('false'), seg = { querySelectorAll: () => [yes, no], nextElementSibling: input }; yes.parentElement = no.parentElement = seg;
  CLICK.forEach(f => { try { f({ target: yes }); } catch (e) {} }); assert.equal(input.value, 'true'); assert.equal(yes.attr + no.attr, 'truefalse');
});
await t('Add: shown once the column is there, and saved as true or false', async () => {
  for (const v of ['false', 'true']) { R('fresh()'); fill({ facility_id: 'f1', orientation_on: '2027-01-11', orientation_time: '09:30', recur_aged_care: v }); await R('agedCareNew()'); const o = ctx.W.modal[0];
    assert.match(o.body, YN('false'), 'starts on No'); assert.match(o.body, /Pip asks the person who added this card about a new intake, 2 weeks after the start/); assert.equal(await press(o), null); assert.strictEqual(ctx.W.ins[1][1].recur_aged_care, v === 'true'); assert.ok(!('created_by_uid' in ctx.W.ins[1][1])); }
});
await t('before the SQL: no toggle, the key is never sent, no question, no error', async () => {
  for (const code of [400, 0]) { R('fresh()'); ctx.COL = code; fill({ facility_id: 'f1', orientation_on: '2027-01-11' }); await R('agedCareNew()'); const o = ctx.W.modal[0]; assert.doesNotMatch(o.body, /Recur/); assert.equal(await press(o), null); assert.ok(!('recur_aged_care' in ctx.W.ins[1][1]));
    assert.deepEqual(J(await R('recurLoad()')), []); assert.ok(!ctx.W.sel.some(x => x[0] === 'nex_recur_due')); assert.equal(ctx.W.err.length, 0); }
  R('fresh()'); ctx.DUE = null; assert.deepEqual(J(await R('recurLoad()')), [], 'the view is gone: quietly nothing');
});
await t('Edit: only when the card has the column, showing what it is; never on Others', () => {
  const F = c => R('acFields')(c).find(f => f.k === 'recur_aged_care'); assert.equal(F({}), undefined); assert.equal(F({ recur_aged_care: false }).value, false); assert.equal(F({ recur_aged_care: true }).value, true);
  assert.match(read('pipeline/pl-batches.js'), /F = card\.is_others \? \[\{ k: 'note'[^\]]*\] : acFields\(/);
});
await t('the question: only what the view returns, snoozed ones left out, and never for a view-only account', async () => {
  ctx.DUE = [DUE('c1')]; assert.equal((await R('recurLoad()')).length, 1); const q = ctx.W.sel.at(-1); assert.equal(q[0], 'nex_recur_due'); assert.match(q[1], /or=\(recur_snooze_until\.is\.null,recur_snooze_until\.lte\.2026-12-28\)/); assert.match(q[1], /order=start\.asc,id\.asc/); assert.equal(ctx.W.rpc.length, 0, 'a read, so an Undo on screen stays');
  R("fresh(); ME.admin = false; ME.team = 'Processing'"); ctx.DUE = [DUE('c1')]; assert.equal((await R('recurLoad()')).length, 0, 'only the Placement team is asked');
  R('fresh(); ME.viewOnly = true'); ctx.DUE = [DUE('c1')]; assert.equal((await R('recurLoad()')).length, 0); assert.equal(ctx.W.sel.length, 0);
});
await t('the words, one at a time with the number after it, names escaped', () => {
  const H = r => R('recurHtml')(r), text = h => h.replace(/<svg.*?<\/svg>/g, '').replace(/<[^>]+>/g, '|').replace(/\|+/g, '|');
  assert.equal(H([]), ''); assert.match(text(H([DUE('1')])), /Hi Test, your recurring placement at \|Test Lodge\| is coming up again\. Would you like to start a new intake\?\|Open this aged care\| to change it or turn this off\|Yes, start a new intake\|Not yet\|/); assert.doesNotMatch(H([DUE('1')]), /after this/);
  assert.match(H([DUE('1'), DUE('2', 'Sample House'), DUE('3')]), /2 more after this/); assert.doesNotMatch(H([DUE('1'), DUE('2', 'Sample House')]), /Sample House/); assert.match(H([DUE('1')]), /class="pip /);
  R("ME.name = '<i>x'"); assert.doesNotMatch(H([DUE('1', '<b>x')]), /<b>x|<i>x/); R("recurAsk({ id: '1', facility: '<b>x' })"); assert.doesNotMatch(ctx.W.modal[0].body, /<b>x/);
});
await t('Not yet: hidden for 7 days, then the next one is asked; a failure keeps the question', async () => {
  const b = box(); R('recurDraw')(b, [DUE('c1'), DUE('c2', 'Sample House')]); await b.querySelector('#pipNo').onclick();
  assert.deepEqual(J(ctx.W.upd), [['nex_batch_facilities', 'id=eq.c1', { recur_snooze_until: '2027-01-04' }]]); assert.match(ctx.W.toast[0], /Pip will ask again on Mon 4 Jan|Pip will ask again on Mon,? 4 Jan/); assert.match(b.html, /Sample House/); assert.equal(b.querySelector('#pipYes').focused, true);
  const sent = JSON.stringify(ctx.W); await b.querySelector('#pipNo').onclick(); assert.equal(JSON.stringify(ctx.W), sent, 'the second press of a double click does not skip the next question'); assert.match(b.html, /Sample House/); R('BT').rowLock = 0;
  ctx.HTTP = 500; await b.querySelector('#pipNo').onclick(); assert.match(b.html, /Sample House/); assert.equal(ctx.W.err.length, 1); assert.equal(b.querySelector('#pipNo').disabled, false);
  ctx.HTTP = null; await b.querySelector('#pipNo').onclick(); assert.equal(b.html, ''); R('BT').rowLock = 0;
});
await t('Yes: asks only for an empty, required start date, then makes the intake', async () => {
  const b = box(); R('recurDraw')(b, [DUE('c1')]); b.querySelector('#pipYes').onclick(); const o = ctx.W.modal[0]; assert.match(o.body, /class="pip /); assert.match(o.body, /id="f_start_on" type="date" value=""/); assert.match(o.body, /also the new orientation date/); assert.equal((o.body.match(/<input/g) || []).length, 1);
  fill({ start_on: '' }); assert.equal((await press(o)).message, 'New start date is required.'); assert.equal(ctx.W.rpc.length, 0);
  fill({ start_on: '2027-01-11' }); assert.equal(await press(o), null); assert.deepEqual(J(ctx.W.rpc), [['rpc/nex_aged_care_rollover', { p_card: 'c1', p_start: '2027-01-11' }]]); assert.match(ctx.W.toast[0], /^New intake added for Mon,? 11 Jan 2027$/); assert.equal(ctx.W.render, 1); assert.equal(ctx.W.ins.length + ctx.W.upd.length, 0);
  for (const [code, msg] of [[404, 'Starting a new intake is not switched on yet. Nothing was changed.'], [400, 'no']]) { ctx.HTTP = code; assert.equal((await press(o)).message, msg); } assert.equal(ctx.W.render, 1);
});
await t('the page: above the tabs card, in place before the page shows', () => {
  const p = read('pipeline/pl-placement.js'); assert.match(p, /<div id="plPip" aria-live="polite"><\/div><div class="nx-card">/); assert.match(p, /viewWait\(recurLoad\(\)/); const css = read('nex.html'); assert.match(css, /#plPip:empty\{display:none\}/); assert.match(css, /\.nx-btn\.nx-touch44\{min-height:44px\}/);
  assert.match(read('pipeline/pl-help.js'), /What does Recur aged care do\?/); assert.match(read('.github/workflows/check.yml'), /test-recur\.mjs/);
});
await t('the SQL: says whether it was applied, only adds, signed-in staff only, the reader\'s own rows', () => {
  const s = read('scripts/sql/aged-care-recur.sql'), code = s.replace(/--.*$/gm, ''); assert.match(s, /^-- (NOT )?APPLIED/); assert.match(code, /with \(security_invoker = true\)/); assert.match(code, /created_by_uid = \(select auth\.uid\(\)\)/); assert.match(code, /'Australia\/Sydney'\)::date - 14/);
  assert.equal((code.match(/security definer\s+set search_path to 'public', 'pg_temp'/g) || []).length, 2); assert.equal((code.match(/revoke all on [^;]* from public, anon, authenticated, service_role;/g) || []).length, 3); assert.deepEqual(code.match(/grant [^;]*;/g), ['grant select on public.nex_recur_due to authenticated;', 'grant execute on function public.nex_aged_care_rollover(uuid, date) to authenticated;']);
  assert.match(code, /auth\.uid\(\) is null or coalesce\(public\.nex_view_only\(\), false\) or not coalesce\(public\.nex_open\(\), false\)/); assert.match(code, /for update;/); assert.doesNotMatch(code, /drop (table|column)|delete from|\bupdate public\./);
});
console.log(n + ' passed');
