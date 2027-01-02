// Tests: the optional roster on an aged care's page (pl-batches.js, rg...). Real functions, no network. Names are made up.
import fs from 'node:fs'; import vm from 'node:vm'; import assert from 'node:assert/strict';
const src = fs.readFileSync('pipeline/pl-batches.js', 'utf8'), sql = fs.readFileSync('scripts/sql/placement-roster-days.sql', 'utf8');
const part = src.slice(src.indexOf('const RG_DAYS ='), src.indexOf('async function btCopyEmails('));
const W = { upd: [], toast: [], render: 0 }; let fail = null, gate = null;
const ctx = vm.createContext({ Map, Set, W, console, btHolds: p => p.status !== 'withdrawn' && p.confirmation !== 'didnt_agree', btStudent: p => p.s, fullName: s => s.n, BT_SHIFTS: [['am', 'AM'], ['pm', 'PM']], BT_SHIFT_L: { am: 'AM', pm: 'PM' }, acSlot: (c, k) => k === 'am' ? '6:30 AM – 2:30 PM' : '', btDate: d => d, btCardName: () => 'Sample Gardens', canPlc: () => ctx.can, can: true, LOCK: { placement: 'Placement team only' }, ico: () => '', esc: s => String(s), fmtPhone: s => s || '',
  toast: (m, bad) => W.toast.push([m, !!bad]), render: () => { W.render++; }, $: () => ({}), $$: () => [], upd: async (t, m, p) => { W.upd.push([t, m, p.avail_days]); if (gate) await gate; if (fail) throw new Error(fail); return {}; } });
vm.runInContext(part, ctx); const R = s => vm.runInContext(s, ctx);
const P = (id, n, shift, avail_days, x) => Object.assign({ id, shift, avail_days, s: { id: 's' + id, n, phone: '0400', email: n + '@example.com' } }, x);
ctx.card = { quota_am: 5, quota_pm: 2 }; ctx.live = [P('1', 'Zed', 'am', '1100000'), P('2', 'Amy', 'am', null), P('3', 'Pat', 'pm', '1000001'), P('4', 'Gone', 'am', '1111111', { status: 'withdrawn' }), P('5', 'No', 'pm', '1111111', { confirmation: 'didnt_agree' })];
const g = R('rgGroups(card, live)'); assert.deepEqual([...g].map(x => [x.l, ...x.list.map(p => p.s.n)].join()), ['AM,Amy,Zed', 'PM,Pat'], 'by shift then name; withdrawn and did not agree are left out');
assert.deepEqual([...R('rgSum(rgGroups(card, live))')], [2, 1, 0, 0, 0, 0, 1]);
const h = R("rgHtml(card, '2027-01-05', live)"); assert.equal((h.match(/type="checkbox"/g) || []).length, 21); assert.equal((h.match(/ checked/g) || []).length, 4); assert.equal((h.match(/ hidden>Not asked yet/g) || []).length, 2); assert.match(h, /2 of 5 students/); assert.doesNotMatch(h, / disabled/);
ctx.can = false; assert.equal((R("rgHtml(card, '2027-01-05', live)").match(/ disabled/g) || []).length, 21, 'other teams can look, not tick'); ctx.can = true;
assert.match(R("rgHtml(card, '2027-01-05', [])"), /Nobody is placed here yet/); assert.doesNotMatch(R("rgHtml(card, '2027-01-05', [])"), /rgCopy/);
const t = R("rgTable(card, '2027-01-05', rgGroups(card, live), 'Yes')"); assert.equal(t[0][0], 'Sample Gardens'); assert.equal(t[1][0], 'Date of induction: 2027-01-05'); assert.equal(t[3][0], 'AM 6:30 AM to 2:30 PM'); assert.deepEqual([...t[5]], ['Zed', '0400', 'Zed@example.com', 'Yes', 'Yes', '', '', '', '', '']);
// the button: only once the column is there
assert.equal(R('rgReady([])'), true); assert.equal(R("rgReady([{ id: 1 }])"), false); assert.equal(R("rgReady([{ id: 1, avail_days: null }])"), true);
// saving: a run of ticks is one save, on top of what is in the database now, and another person's days are kept
const DBV = { 2: null, 1: '1100000' }; ctx.RGT = 1; R('RG.wait = 5');
ctx.setTimeout = setTimeout; ctx.api = async (path, o) => { if (fail) throw new Error(fail); const id = /id=eq\.(\w+)/.exec(path)[1], m = /avail_days=(?:eq\.(\d+)|is\.null)/.exec(path), was = m[1] || null; W.upd.push([id, was, o.body.avail_days]); const hit = DBV[id] === was && !deny; if (hit) DBV[id] = o.body.avail_days; return { json: async () => hit ? [{ id }] : [] }; };
ctx.sel = async (t, q) => { const id = /id=eq\.(\w+)/.exec(q)[1]; return id in DBV ? [{ id, avail_days: DBV[id] }] : []; }; let deny = false;
R('RG.live = live'); const press = (id, d, v) => R("{ const c = (RG.want.get('" + id + "') || Array(7).fill(null)).slice(); c[" + d + "] = '" + v + "'; RG.want.set('" + id + "', c); rgSave('" + id + "'); }"), idle = async () => { while (R('RG.busy.size')) await new Promise(r => setTimeout(r, 3)); };
press('2', 0, 1); press('2', 1, 1); assert.equal(R("rgDays({ id: '2', avail_days: null })"), '1100000', 'shown straight away'); await idle(); assert.deepEqual(W.upd, [['2', null, '1100000']]); assert.equal(R('live[1].avail_days'), '1100000'); assert.equal(W.render, 0);
W.upd.length = 0; DBV[2] = '1100001'; press('2', 2, 1); await idle(); assert.equal(DBV[2], '1110001', 'the Sunday someone else ticked stays'); assert.equal(W.render, 1, 'and is shown');
press('1', 0, 0); press('1', 1, 0); await idle(); assert.equal(DBV[1], null, 'nothing ticked is not asked yet');
const rs = W.render; deny = true; press('1', 3, 1); await idle(); assert.match(W.toast.pop()[0], /did not save\. You may not have permission/); assert.equal(W.render, rs + 1); deny = false; fail = 'Yatra is closed.'; press('1', 3, 1); await idle(); assert.deepEqual(W.toast.pop(), ['Those days did not save. Yatra is closed.', true]); assert.equal(R('RG.want.size + RG.busy.size'), 0);
const st = fs.readFileSync('pipeline/pl-students.js', 'utf8'); assert.match(st, /avail_days: 'days they can do'/); assert.match(st, /if \(k === 'avail_days'\) return/);
assert.match(sql, /\^\[01\]\{7\}\$/); assert.match(sql, /avail_days <> '0000000'/);
assert.match(src, /card\.is_others \|\| !rgReady\(places\) \? ''/, 'not on Others confirmed'); assert.match(src, /roster: ''/, 'closed to start with');
console.log('test-roster: all passed');
