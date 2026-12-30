/* A live update (someone else saved something) redraws the page without the loading cursor or the line at the top; opening a page or pressing Refresh still shows them. */
import { readFileSync } from 'node:fs'; import assert from 'node:assert/strict';
const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8'), html = read('nex.html'), live = read('pipeline/pl-live.js'), router = read('pipeline/pl-router.js');
/* only the quiet kind is left out, in both places */
assert.match(html, /body\.nx-busy:not\(\.nx-quiet\)\{cursor:progress\}/); assert.match(html, /body\.nx-busy:not\(\.nx-quiet\)::before\{opacity:1/);
assert.doesNotMatch(html, /body\.nx-busy\{cursor/);
/* a ping: the page's own reads are asked again, and the page is drawn only when an answer is different */
const core = read('pipeline/pl-core.js'), A = core.slice(core.indexOf('async function api('), core.indexOf('/* call a Yatra edge function')), L = live.slice(live.indexOf('const LV ='), live.indexOf('function lvPing('));
const make = () => new Function('W', `const {fetch,render,rfStamp,setTimeout,document,location,lvBusyX}=W;let locked=false;const HRS={locked:false},ME={},SB='',KEY='',VO_OPEN=/x/,PLC_WRITE=/zz/,PAYM={};const bearer=async()=>'t',undoBad=()=>{W.undo++},offlineError=()=>new Error('offline'),canPlc=()=>true,HRS_OPEN=/x/;${L.replace('function lvBusy() {', 'function lvBusy() { return W.busy; ')}\n${A}\nreturn {LV,api,lvFresh,lvLook,lvTry};`);
const world = db => { const W = { n: 0, undo: 0, draws: 0, stamps: 0, busy: false, asked: [], timers: [], document: { hidden: false }, location: { hash: '#/' }, rfStamp() { W.stamps++; }, setTimeout(f, t) { W.timers.push(t); return 1; },
  async fetch(u, o) { W.n++; const k = u.replace('/rest/v1/', ''); W.asked.push(o.method + ' ' + k); if (db.down) throw new Error('net'); const v = db[k]; return v === undefined ? new Response('{}', { status: 404 }) : new Response(o.method === 'HEAD' ? null : JSON.stringify(v), { status: 200, headers: { 'Content-Range': '0-0/' + (v.n || 0) } }); } };
  W.page = async () => {}; W.render = () => { W.draws++; W.bg = X.LV.bg; X.lvFresh(X.LV.bg); return W.page(); }; const X = make()(W); W.X = X; return W; };
const settle = () => new Promise(r => setTimeout(r, 5));
const open = async (db, page) => { const W = world(db); W.page = () => page(W.X.api); await W.render(); await settle(); W.n = W.draws = 0; W.asked = []; return W; };
const pg = async api => { await (await api('nex_students?id=1')).json(); await api('nex_payments?c', { method: 'HEAD', headers: { Prefer: 'count=exact' } }); };
{ const db = { 'nex_students?id=1': [{ a: 1 }], 'nex_payments?c': { n: 5 } }, W = await open(db, pg);
  await W.X.lvLook(); await settle(); assert.equal(W.draws, 0, 'nothing changed: not drawn'); assert.equal(W.n, 2); assert.equal(W.stamps, 1);
  db['nex_payments?c'] = { n: 6 }; await W.X.lvLook(); await settle(); assert.equal(W.draws, 1, 'a count changed: drawn'); assert.equal(W.bg, true); assert.equal(W.X.LV.bg, false); assert.equal(W.n, 4, 'and nothing asked twice'); assert.equal(W.X.LV.pre, null);
  await W.X.lvLook(); await settle(); assert.equal(W.draws, 1, 'then still again');
  db['nex_students?id=1'] = [{ a: 2 }]; W.busy = true; await W.X.lvLook(); assert.equal(W.draws, 1, 'busy: later'); assert.equal(W.X.LV.dirty, true); assert.equal(W.X.LV.pre, null); W.busy = false; W.X.LV.due = null; await W.X.lvLook(); await settle(); assert.equal(W.draws, 2);
  db.down = true; W.X.LV.due = null; await W.X.lvLook(); assert.equal(W.draws, 2, 'offline: the page stays'); assert.equal(W.X.LV.dirty, true); assert.ok(W.timers.includes(15000)); }
{ /* a save on the page, an edge function, a failed read, a new day: drawn as before */
  const db = () => ({ 'nex_students?id=1': [1], 'nex_payments?c': { n: 1 }, nex_tasks: [1], 'nex_x': undefined });
  let W = await open(db(), pg); await W.X.api('nex_tasks', { method: 'PATCH', body: {} }); await W.X.lvLook(); assert.equal(W.draws, 1);
  W = await open(db(), pg); await W.X.api('nex_x').catch(() => {}); await W.X.lvLook(); assert.equal(W.draws, 0, 'a table that is not there yet does not count');
  W = await open(db(), pg); W.X.LV.reads.day = 'x'; await W.X.lvLook(); assert.equal(W.draws, 1);
  W = await open(db(), pg); W.X.LV.dirty = false; const p = W.X.lvLook(); W.X.lvFresh(false); await p; assert.equal(W.draws, 0, 'the page was opened again meanwhile'); }
{ /* personal details: a look is counted, so it is never repeated just to compare */
  const db = { 'nex_students?id=1': [1], 'nex_payments?c': { n: 1 }, 'rpc/nex_get_details': { u: 1 } }, W = await open(db, async api => { await pg(api); await api('rpc/nex_get_details', { method: 'POST', body: {} }); });
  W.X.LV.tbls.add('nex_payments'); await W.X.lvLook(); assert.equal(W.draws, 0); assert.ok(!W.asked.some(x => /details/.test(x)));
  W.X.LV.tbls.add('nex_student_details'); await W.X.lvLook(); assert.equal(W.draws, 1); }
assert.match(router, /const tok = \+\+navToken; lvFresh\(LV\.bg\);/); assert.match(core, /if \(!read && typeof lvSaw === 'function'\) lvSaw\('edge\/'/);
assert.match(router, /classList\.toggle\('nx-quiet', same && LV\.bg\)/); assert.match(router, /classList\.remove\('nx-busy', 'nx-quiet'\)/);
/* a live redraw still counts as busy, so two never overlap */
assert.match(live, /classList\.contains\('nx-busy'\)/);
console.log('test-livequiet: ok');
