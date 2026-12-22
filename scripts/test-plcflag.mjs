// The placement documents email comes up once per student, and a blank placement flag changes nothing.
import fs from 'node:fs';
import assert from 'node:assert/strict';
const pl = fs.readFileSync('pipeline/pl-placement.js', 'utf8'), fa = fs.readFileSync('pipeline/pl-firstaid.js', 'utf8'), sql = fs.readFileSync('scripts/sql/placement-flag-blank.sql', 'utf8');
const cut = (s, a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return s.slice(i, j); };
const { one, skip } = new Function(cut(pl, 'function pmOnePerStudent', '/* The two Overview') + ' return { one: pmOnePerStudent, skip: pmSkipRows };')();
const bk = () => [{ id: 'b4', student_id: 's1', email: 'a@example.com' }, { id: 'b3', student_id: 's2' }, { id: 'b2', student_id: 's1' }, { id: 'b1', student_id: null }, { id: 'b0', student_id: null }];
let r = one(bk(), new Set(), new Set());
assert.deepEqual(r.map(b => b.id), ['b4', 'b3', 'b1', 'b0'], 'two class days, one line'); assert.deepEqual(skip(r[0]).map(x => x.booking_id), ['b4', 'b2'], 'Skip takes both off');
assert.deepEqual(one(bk(), new Set(), new Set(['s1'])).map(b => b.id), ['b3', 'b1', 'b0'], 'already emailed: not again, for any booking');
assert.deepEqual(one(bk(), new Set(['b4', 'b1']), new Set()).map(b => b.id), ['b3', 'b2', 'b0'], 'a booking already handled stays away');
const noUndo = new Function(fa.match(/^const planNoUndo = .*$/m)[0] + ' return planNoUndo;')();
assert.equal(noUndo([{ placement_plan: null }], 'no'), true); assert.equal(noUndo([{ placement_plan: 'yes' }, {}], 'no'), true); assert.equal(noUndo([{ placement_plan: 'yes' }], 'no'), false); assert.equal(noUndo([{}], null), false);
assert.equal((fa.match(/fixed \? false :/g) || []).length, 2);
assert.match(sql, /if new\.placement_plan is null then return new; end if;/); assert.match(sql, /if cur is not null then new\.placement_status := cur; return new; end if;/);
console.log('ok  one placement email per student; a blank flag changes nothing');
