// Tests: the Class column in Leads, Students and Search (pl-classes.js bkListCell). Real functions, no network.
import fs from 'node:fs'; import vm from 'node:vm'; import assert from 'node:assert/strict';
const c = fs.readFileSync('pipeline/pl-classes.js', 'utf8'), st = fs.readFileSync('pipeline/pl-students.js', 'utf8');
const ctx = vm.createContext({ esc: String, fmtDay: d => ({ dm: d }), bkOff: s => ['cancelled', 'no_show', 'rescheduled'].includes(s) });
vm.runInContext(c.slice(c.indexOf('function bkListPick('), c.indexOf('/* One person for the Conversion report')), ctx);
const cell = (b, n) => ctx.bkListCell(b, '2026-12-26', n).replace(/<[^>]+>/g, ''), bk = s => [{ status: s, session_id: 'x', nex_class_sessions: { class_date: '2027-01-05', kind: 'full' } }];
assert.equal(cell([], ['none']), 'Not needed'); assert.equal(cell(undefined, ['none', 'none']), 'Not needed'); assert.equal(cell(bk('cancelled'), ['none']), 'Not needed');
assert.equal(cell([], ['none', 'full']), 'Not booked', 'another course still needs a class'); assert.equal(cell([], ['full']), 'Not booked'); assert.equal(cell([], ['fcpr_mh']), 'Not booked'); assert.equal(cell([], [null]), 'Not booked', 'no setting is a full class');
assert.equal(cell([], []), 'Not booked'); assert.equal(cell([], undefined), 'Not booked', 'the setting could not be read'); assert.equal(cell(bk('booked'), ['none']), '2027-01-05', 'a booking they have is still shown');
assert.ok(st.includes("bkListCell(bkBy[s.id], today, needBy[s.id])")); assert.ok(st.includes("sel('nex_enrolments', 'select=id,student_id,stage,class_needed&deleted_at=is.null&student_id=in.'"), 'read apart from the filtered rows');
console.log('test-classcell: all passed');
