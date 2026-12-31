// Record payment: Same date or Free date, people with one name, and Added by (pl-payments.js, pl-ui.js). Run: node scripts/test-recordpay.mjs
import assert from 'node:assert/strict'; import fs from 'node:fs'; import vm from 'node:vm';
const read = f => fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8'), pay = read('pipeline/pl-payments.js'), ui = read('pipeline/pl-ui.js');
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok   ' + name); };
const cut = (s, a, b) => { const i = s.indexOf(a); assert.ok(i >= 0, a); return s.slice(i, s.indexOf(b, i)); };
const ctx = vm.createContext({ TZ: 'Australia/Sydney', esc: s => String(s), fmtDate: d => 'D' + d, fmtDT: d => 'T' + d, qualName: q => ({ is: 'Individual Support' })[q] || '' });
vm.runInContext(cut(ui, 'const STU_READ', 'function pickStudent') + cut(pay, 'const pyByText', 'function pyTableRow') + ';this.T={stuNewest,stuLast,stuWhen,pyByText,pyByCell}', ctx); const T = ctx.T;
const S = (id, ...e) => ({ id, nex_enrolments: e.map(d => ({ enrolled_on: d, created_at: '2020-01-01T00:00:00Z', qualification_id: 'is' })) });
t('the newest enrolment is first; no enrolment is last; ties keep their order', () => {
  assert.deepEqual(Array.from(T.stuNewest([S('none'), S('old', '2024-08-19'), S('two', '2023-01-01', '2026-12-20'), S('mid', '2025-03-04'), S('none2')]), x => x.id), ['two', 'mid', 'old', 'none', 'none2']);
});
t('each person says when they enrolled, and on what', () => {
  assert.match(T.stuWhen(S('a', '2026-12-20')), /Enrolled D2026-12-20.*Individual Support/); assert.match(T.stuWhen(S('b')), /Not enrolled yet.*No course/); assert.match(T.stuWhen({}), /Not enrolled yet/);
  assert.equal(T.stuLast({ nex_enrolments: [{ enrolled_on: null, created_at: '2026-05-01T00:00:00Z' }] }).d, '2026-05-01');
});
t('Added by: a person and the time, or the payment sheet and its import date', () => {
  assert.deepEqual([...T.pyByText({ created_by: 'Asha Sample', created_at: '2026-12-30T05:12:00Z' })], ['Asha Sample', '30 Dec, 4:12 pm']);
  assert.deepEqual([...T.pyByText({ created_by: 'Import 23 Nov 2026 (Jan-Sep) (not found)', created_at: '2026-11-23T05:12:00Z' })], ['Payment sheet', 'Imported 23 Nov 2026']);
  assert.equal(T.pyByText({})[0], 'Not recorded');
});
t('the search reads many people, not five by first name', () => {
  assert.ok(!/order=first_name&limit=(5|20)/.test(ui)); assert.equal((ui.match(/then\(stuNewest\)/g) || []).length, 3); assert.match(ui, /STU_ENRQ = '&nex_enrolments\.deleted_at=is\.null&order=lead_on\.desc/);
});
t('Same date: the date and method are locked, stay for the next payment, and the button asks first', () => {
  assert.match(pay, /\$\('#pyAdd'\)\.onclick = \(\) => payWhich\(\)/); const f = cut(pay, 'function globalAddPayment(same, said)', '/* The buttons on a payment row');
  assert.match(f, /d\.value = PAYR\.date; w\.value = PAYR\.method; lockd\(true\)/); assert.match(f, /PAYR\.date = p0\.paid_on/); assert.match(f, /if \(!same \|\| shut\) \{ cashMailAfter\(pays\)/);
  assert.match(cut(pay, 'async function payAgain', 'function globalAddPayment'), /await cashMailAfter\(pays\);[\s\S]*while \(modalStack\.length\)[\s\S]*globalAddPayment\(true, said\)/, 'the cash receipt question comes before the next form');
});
t('money not found is not in the running total', () => { assert.match(pay, /It is under Not received and does not count as paid\.', false\)/); });
t('a payment is never lost: no closing while it saves, and Done asks when an amount is typed', () => {
  const f = cut(pay, 'function globalAddPayment(same, said)', '/* The buttons on a payment row'); assert.match(f, /\{ hold: true \}/); assert.match(f, /m\.leave = async[\s\S]*confirmBox\('This payment is not saved'/); assert.match(ui, /hold: look\.hold/);
  assert.match(cut(pay, 'async function payAgain', 'function globalAddPayment'), /PAYR\.run === run/);
});
t('a person who was picked stays picked, with or without a phone or email', () => { const f = cut(ui, 'function identityLookup', '/* ---------- a saved entry'); assert.match(f, /clearTimeout\(timer\); token\+\+;/); assert.match(f, /if \(chosen && kept === typed\(\)\) return;/); });
t('every same-name flag says when they enrolled', () => {
  const stu = read('pipeline/pl-students.js'), g = { ui: (ui.match(/stuWhen\(x\.r\)/g) || []).length, stu: (stu.match(/stuSay\(x\)/g) || []).length };
  assert.deepEqual(g, { ui: 2, stu: 3 }, 'the lookup (2), the red box, the yellow box and the card on the student page');
  assert.match(read('pipeline/pl-visitors.js'), /stuSay\(x\)/); assert.match(read('pipeline/pl-calls.js'), /stuWhen\(s\)/);
  assert.equal((stu.match(/STU_ENRQ/g) || []).length, 3);
});
t('verifying a payment that was already there keeps a Same date run going', () => { assert.match(pay, /if \(m\.again\) return m\.again\(said\)/); assert.match(pay, /m\.again = said => \{ PAYR\.date = \$\('#f_paid_on', m\.el\)\.value[^;]*; PAYR\.method = [^;]*; render\(\); m\.close\(\); payAgain\(/); });
console.log(n + ' passed');
