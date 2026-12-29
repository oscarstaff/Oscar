// Tests: follow-up notes on the No Show tab (pl-classes.js bkn*). Real functions, fake database. Made-up data, no network.
import fs from 'node:fs'; import vm from 'node:vm'; import assert from 'node:assert/strict';
const src = fs.readFileSync('pipeline/pl-classes.js', 'utf8'), code = src.slice(src.indexOf('const BKN = {'), src.indexOf('function bknBind('));
let rows = [], bad = null, toasts = 0; const ctx = { ME: { name: 'Asha Sample', admin: false, viewOnly: false }, inList: a => '(' + a.join() + ')', selAll: async () => { if (bad) throw bad; return rows; }, toast: () => { toasts++; }, esc: v => String(v == null ? '' : v).replace(/</g, '&lt;').replace(/"/g, '&quot;'), fmtDT: v => v, fmtDate: v => v.slice(0, 10), ico: () => '' };
vm.createContext(ctx); vm.runInContext(code + '\nthis.X = { BKN, bknLoad, bknWho, bknCell };', ctx); const X = ctx.X;
const N = (id, b, o) => Object.assign({ id, booking_id: b, body: 'note ' + id, created_by: 'Asha Sample', created_at: '2026-12-0' + id + 'T01:00:00Z' }, o);
assert.equal(X.bknWho('Asha Sample'), 'Asha S'); assert.equal(X.bknWho('Asha'), 'Asha'); assert.equal(X.bknWho(null), 'Staff');
rows = [N(3, 'b1'), N(1, 'old', { created_by: 'Ben Example', body: 'NA, texted <b>' }), N(2, 'b1'), N(4, 'b1')]; await X.bknLoad([{ id: 'b1', rescheduled_from: 'old' }, { id: 'b2' }]);
assert.deepEqual(Array.from(X.BKN.by.get('b1'), n => n.id), [1, 2, 3, 4], 'the notes from the first class they missed come along, oldest first');
let h = X.bknCell('b1'); assert.match(h, /Show 1 earlier/); assert.ok(!/NA, texted/.test(h)); assert.match(h, /note 4.*Asha S, 2026-12-04/); assert.ok(!/To follow up/.test(h)); assert.match(h, /data-bknadd="b1"/);
X.BKN.all.add('b1'); h = X.bknCell('b1'); assert.match(h, /NA, texted &lt;b>/); assert.equal((h.match(/data-bkndel/g) || []).length, 3, 'only your own can be deleted'); ctx.ME.admin = true; assert.equal((X.bknCell('b1').match(/data-bkndel/g) || []).length, 4);
assert.match(X.bknCell('b2'), /To follow up/); ctx.ME.viewOnly = true; assert.ok(!/data-bkn(add|del)/.test(X.bknCell('b1'))); ctx.ME.viewOnly = false;
bad = Object.assign(new Error('x'), { status: 404 }); await X.bknLoad([{ id: 'b1' }]); assert.equal(X.BKN.on, false); assert.equal(toasts, 0, 'before the table exists: the list without notes'); assert.ok(!/data-bknadd/.test(X.bknCell('b1'))); bad = new Error('y'); await X.bknLoad([{ id: 'b1' }]); assert.equal(toasts, 1);
assert.match(X.bknCell('b9', '2026-12-29T03:00:00Z'), /Taken off 2026-12-29/); assert.ok(!/To follow up/.test(X.bknCell('b9', true)));
{ const c2 = {}; vm.createContext(c2); vm.runInContext(src.slice(src.indexOf('const BK_OFF_WHY'), src.indexOf('async function bkTakeOff')) + src.slice(src.indexOf('const BK_FU_Q'), src.indexOf('const bkFuLive')) + '\nthis.X = { bkOffText, BK_FU_Q, BK_OFF_Q };', c2);
  assert.equal(c2.X.bkOffText('Lives too far away', 'lives in QLD'), 'Taken off the list: Lives too far away. lives in QLD'); assert.equal(c2.X.bkOffText('Other reason', 'moved back home'), 'Taken off the list: moved back home'); assert.equal(c2.X.bkOffText('Not interested', ''), 'Taken off the list: Not interested');
  assert.match(c2.X.BK_FU_Q, /followup_done_at=is\.null/); assert.match(c2.X.BK_OFF_Q, /followup_done_at=not\.is\.null&rescheduled_to=is\.null/); }
{ const c3 = { enrClosed: e => ['certificate_issued', 'blended'].includes(e.stage) }; vm.createContext(c3); vm.runInContext(src.slice(src.indexOf('function bkNiList('), src.indexOf('const bkOffText')) + '\nthis.f = bkNiList;', c3);
  const f = (b, l) => c3.f(b, l).map(x => x.e.id + (x.on ? '+' : '-')).join(' '), E = (id, stage) => ({ id, stage });
  assert.equal(f({}, [E('a', 'checklist_sent')]), 'a+', 'their only course'); assert.equal(f({ enrolment_id: 'b' }, [E('a', null), E('b', 'docs_completed')]), 'a- b+', 'the course the booking is for'); assert.equal(f({}, [E('a', null), E('b', null)]), 'a- b-', 'two courses: staff pick');
  assert.equal(f({}, [E('a', 'processed')]), 'a-'); assert.equal(f({}, [E('a', 'certificate_issued'), E('b', 'hold')]), 'b+', 'a finished course is never offered'); assert.equal(f({ nex_class_sessions: { kind: 'renewal' } }, [E('a', null)]), 'a-', 'a renewal is not about the course'); assert.equal(f({}, null), ''); }
assert.match(fs.readFileSync('pipeline/pl-ui.js', 'utf8'), /STAGE_LEAD_OK = new Set\(\[[^\]]*'not_interested'/); assert.ok(src.indexOf("updAll('nex_enrolments', 'id=in.'") < src.indexOf("followup_done_by: ME.name });\n    try { await ins"));
assert.ok(!/Mark handled|bkHandled|data-hd/.test(src)); assert.match(fs.readFileSync('.github/workflows/check.yml', 'utf8'), /test-bknotes\.mjs/);
console.log('test-bknotes: all passed');
