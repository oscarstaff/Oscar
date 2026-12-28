// Edit enrolment: the agreed fee follows the course (courseFee in pipeline/pl-students.js). A tiny stub page; no network.
import fs from 'node:fs'; import assert from 'node:assert/strict';
const src = fs.readFileSync('pipeline/pl-students.js', 'utf8'), i = src.indexOf('function courseFee('), fn = src.slice(i, src.indexOf('\n}\n', i) + 2);
const REF = { quals: [{ id: 'ain', default_fee: '1500.00' }, { id: 'c3', default_fee: '1300.00' }, { id: 'c4', default_fee: 1500 }, { id: 'none', default_fee: null }] };
const el = value => ({ value, on: {}, addEventListener(t, f) { this.on[t] = f; }, parentElement: { appendChild(n) { note = n; } } }); let note;
const form = (course, fee) => { const q = el(course), f = el(fee), $ = s => s === '#f_qualification_id' ? q : f; new Function('$', 'REF', 'document', fn + '\nreturn courseFee;')($, REF, { createElement: () => ({ textContent: '', setAttribute() {} }) })({ el: null }, {});
  return { pick(c) { q.value = c; q.on.change(); return [f.value, note.textContent]; }, type(v) { f.value = v; f.on.input(); } }; };
let x = form('c3', '1300'); assert.deepEqual(x.pick('c4'), ['1500', 'Changed from $1300 to $1500, the standard fee for this course.']); assert.deepEqual(x.pick('c3'), ['1300', '']);
x = form('c4', '1500'); assert.equal(x.pick('c3')[0], '1300'); x = form('ain', '1500'); assert.equal(x.pick('c3')[0], '1300'); assert.deepEqual(x.pick('c4'), ['1500', '']);
x = form('c3', '1100'); assert.deepEqual(x.pick('c4'), ['1100', 'Kept at $1100. The standard fee for this course is $1500.'], 'an agreed fee is kept');
x = form('c3', '1300'); x.type('1250'); assert.equal(x.pick('c4')[0], '1250', 'a typed fee is kept'); x = form('c3', '1300'); assert.deepEqual(x.pick('none'), ['', 'There is no standard fee for this course yet. Type the fee agreed with the student.'], 'never the old course\'s fee'); { const y = form('c3', '1100'); assert.equal(y.pick('none')[0], '1100', 'an agreed fee is kept'); } assert.equal(x.pick('c4')[0], '1500');
x = form('c3', '1300'); x.pick('c4'); x.type('1400'); assert.equal(x.pick('c3')[0], '1400');
assert.match(src, /standardFee\(em, 'f_qualification_id', 'f_fee', !e\.id\); else courseFee\(em, e\);/); 
/* New lead and New enrolment: a course with no standard fee empties the filled-in fee, and keeps a typed one */
{ const j = src.indexOf('function standardFee('), g = src.slice(j, src.indexOf('\n}\n', j) + 2), make = fee => { const q = el('ain'), f = el(fee); new Function('$', 'REF', g + '\nreturn standardFee;')(s => s === '#q' ? q : f, REF)({ el: null }, 'q', 'f'); return { q, f }; };
  let y = make(''); assert.equal(y.f.value, '1500'); y.q.value = 'none'; y.q.on.change(); assert.equal(y.f.value, ''); y.q.value = 'c3'; y.q.on.change(); assert.equal(y.f.value, '1300'); y.f.value = '900'; y.f.on.input(); y.q.value = 'none'; y.q.on.change(); assert.equal(y.f.value, '900'); }
console.log('course fee: ok');
