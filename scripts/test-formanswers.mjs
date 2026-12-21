// Enrolment form answers in Personal Details (21 Dec 2026): formAnswerRows reads the "Heading: value" lines that scripts/enrolment-form-sync.gs sends,
// joins a heading that runs over several lines, drops bracketed help text and empty answers, and formAnswersBlock escapes what it shows. No network.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const src = fs.readFileSync('pipeline/pl-students.js', 'utf8');
const pick = name => { const i = src.indexOf('function ' + name + '('); assert.ok(i >= 0, name); let d = 0, j = src.indexOf('{', i); for (; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(i, j + 1); };
const ctx = { esc: s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'), fmtDT: s => 'DT(' + s + ')' };
vm.runInNewContext(pick('formAnswerRows') + pick('formAnswersBlock') + pick('field') + ';this.formAnswerRows=formAnswerRows;this.formAnswersBlock=formAnswersBlock;', ctx);

const text = 'Title: Ms\nFull Name: Ann Lee\nUSI (Unique Student Identifier): AB12CD34EF\nAre you an Australian citizen? (If no, please specify your country of citizenship): No, Nepal\n' +
  'Email (Please provide primary email address and only use one email address throughout the course): ann@x.com\n' +
  'Availability For First Aid, CPR and Manual Handling training (Training will be held in Rockdale)\n\nUsing other, please specify the dates you are available to attend the class (Tuesday or Wednesday only).: 7 Jan\nf: 12/12/2026 10:00\nGender: ';
const rows = ctx.formAnswerRows(text);
assert.equal(JSON.stringify(rows.map(r => r[0])), JSON.stringify(['Title', 'Full Name', 'USI', 'Are you an Australian citizen?', 'Email', 'Availability For First Aid, CPR and Manual Handling training']));
assert.equal(rows[3][1], 'No, Nepal');
assert.equal(rows[5][1], '7 Jan');
assert.equal(ctx.formAnswerRows('').length, 0);
assert.equal(ctx.formAnswersBlock({ formText: '' }), '');
const html = ctx.formAnswersBlock({ formText: 'Title: <b>x</b>', formAt: '2026-12-21' });
assert.ok(html.includes('&lt;b&gt;x&lt;/b&gt;') && !html.includes('<b>x'));
assert.ok(html.includes('sent DT(2026-12-21)'));
console.log('formanswers: all checks pass');
