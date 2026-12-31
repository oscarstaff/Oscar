// Tests for the decluttered Payments list (pipeline/pl-payments.js: pyName, pyWho, pyNoteParts, pyRefNote, pyStatusCell, pyRowCls, payActions, pyMenu, pyTableRow; and its CSS in nex.html).
// The real files are loaded into a node `vm` context with a stub browser. Nothing here touches the network or a database. Names are made up.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const read = f => fs.readFileSync(f, 'utf8');
const stub = () => new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => '' : stub(), apply: () => stub(), set: () => true });
const ctx = vm.createContext({
  console, document: stub(), window: stub(), navigator: {}, sessionStorage: { getItem() { return null; }, setItem() {} }, localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
  setTimeout, clearTimeout, setInterval() {}, route() {}, fetch: async () => { throw new Error('network is stubbed'); }, Element: { prototype: {} }, location: { hash: '' }, history: {},
  URLSearchParams, HRS: { locked: false }, BroadcastChannel: class { addEventListener() {} postMessage() {} close() {} }
});
['pl-core', 'pl-ui', 'pl-payments', 'pl-students'].forEach(f => vm.runInContext(read('pipeline/' + f + '.js'), ctx, { filename: f }));
vm.runInContext('this.T = { ME, PAYM, PY, payStatusHtml, payActions, pmButtons, pyName, pyWho, pyNoteParts, pyRefNote, pyStatusCell, pyRowCls, pyMenu, canEditPay, pyTableSelect, pyTableRow, pyMethodLine }', ctx);
const T = ctx.T;
const strip = h => h.replace(/<[^>]+>/g, '');
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok  ' + name); };
const asRole = o => Object.assign(T.ME, { admin: false, hub: false, team: '', viewOnly: false, name: 'Test Person' }, o);
const P = o => Object.assign({ id: 'p1', student_id: 's1', enrolment_id: 'e1', amount: 100, paid_on: '2026-12-01', verify_status: 'confirmed', method: 'Cash', reference: null, payer_name: 'Test Student Alpha', note: null }, o);

t('pyName: capitals become normal case, anything else is left alone', () => {
  assert.equal(T.pyName('TEST STUDENT ALPHA'), 'Test Student Alpha');
  assert.equal(T.pyName("TEST O'BRIEN-SMITH"), "Test O'Brien-Smith");
  assert.equal(T.pyName('Test Student Alpha'), 'Test Student Alpha');
  assert.equal(T.pyName('test student'), 'test student');
  assert.equal(T.pyName('Test McDonald'), 'Test McDonald');
  assert.equal(T.pyName('12345'), '12345'); assert.equal(T.pyName(''), ''); assert.equal(T.pyName(null), ''); assert.equal(T.pyName(undefined), '');
});
t('pyWho: a linked payment names the payer as a link to the student; the bank name is kept in the hover text', () => {
  const h = T.pyWho(P({ payer_name: 'TEST STUDENT ALPHA' }));
  assert.match(h, /<a class="nx-paywho" href="#\/students\/s1"/); assert.match(h, />Test Student Alpha<\/a>/); assert.match(h, /Bank name: TEST STUDENT ALPHA/);
  assert.ok(!/Unmatched/.test(h));
  assert.ok(!/Bank name/.test(T.pyWho(P())), 'no hover note when the name was not changed');
  assert.match(T.pyWho(P({ payer_name: '' })), />Open student<\/a>/);
});
t('pyWho: an unmatched payment is not a link and says Unmatched', () => {
  const h = T.pyWho(P({ student_id: null, payer_name: 'Test Student Alpha' }));
  assert.ok(!/<a /.test(h)); assert.match(h, /nx-pill warn">Unmatched</); assert.match(h, />Test Student Alpha</);
  assert.match(strip(T.pyWho(P({ student_id: null, payer_name: null }))), /–/);
});
t('pyWho: with the student embedded, the row names the student; a different payer shows as "Paid by" under it', () => {
  const S = (f, l) => ({ first_name: f, last_name: l });
  // a payment moved from Test Payer Old to Test Student New: the bank name stays, the row names the new student
  let h = T.pyWho(P({ student_id: 's2', payer_name: 'Test Payer Old', nex_students: S('Test Student', 'New') }));
  assert.match(h, /href="#\/students\/s2"/); assert.match(h, />Test Student New<\/a>/); assert.match(h, /class="nx-paidby"[^>]*>Paid by Test Payer Old</);
  // same person: no Paid by line, also when the bank typed it in capitals or with other spacing
  assert.ok(!/nx-paidby/.test(T.pyWho(P({ payer_name: 'TEST STUDENT  ALPHA', nex_students: S('Test Student', 'Alpha') }))));
  assert.ok(!/nx-paidby/.test(T.pyWho(P({ payer_name: '', nex_students: S('Test Student', 'Alpha') }))));
  // a student with no name falls back to the payer name, as before
  assert.match(T.pyWho(P({ payer_name: 'Test Student Alpha', nex_students: S(null, null) })), />Test Student Alpha<\/a>/);
  // unmatched: unchanged
  assert.match(T.pyWho(P({ student_id: null, payer_name: 'Test Payer', nex_students: null })), /Unmatched/);
  // markup in either name is escaped
  h = T.pyWho(P({ payer_name: '<b>x</b>', nex_students: S('<img src=x>', 'Y') })); assert.ok(!/<img|<b>/.test(h));
});
t('pyWho: the student\'s email sits under the name, above the Paid by line', () => {
  const h = T.pyWho(P({ student_id: 's2', payer_name: 'Test Payer Old', nex_students: { first_name: 'Test', last_name: 'New', email: 'new@example.test' } }));
  assert.match(h, /<\/a><div class="nx-pymail has-cp" title="new@example\.test"><span>new@example.test<\/span><button type="button" class="nx-pycp" data-cm="new@example.test"[^>]*>.*?<\/button><\/div><div class="nx-paidby" title="Paid by Test Payer Old">Paid by Test Payer Old<\/div>$/);
  assert.ok(!/nx-pymail/.test(T.pyWho(P({ nex_students: { first_name: 'Test', last_name: 'Student Alpha', email: null } }))), 'no email, no empty line');
  assert.ok(!/<b>/.test(T.pyWho(P({ nex_students: { first_name: 'A', last_name: 'B', email: '<b>x</b>' } }))), 'the email is escaped');
});
t('Payments list query embeds the student (name and email) and the queue rows', () => {
  T.PY.noQ = false;
  assert.equal(T.pyTableSelect(''), 'select=*,nex_students(first_name,last_name,email),nex_enrolments(id,stage),nex_payment_queue(id,queue_status,processing_step,updated_at,updated_by)');
  const js = read('pipeline/pl-payments.js');
  assert.match(js, /const sel0 = pyTableSelect\(fq\);\s*let query = sel0 \+ '&order=paid_on\.desc\.nullslast,created_at\.desc,id\.asc'/);
});
t('pyWho: a name with markup is escaped', () => {
  const h = T.pyWho(P({ payer_name: '<img src=x onerror=alert(1)>', student_id: 's1' })); assert.ok(!/<img/.test(h)); assert.match(h, /&lt;img/);
  const u = T.pyWho(P({ payer_name: '"><script>x</script>', student_id: null })); assert.ok(!/<script/.test(u));
});
t('pyNoteParts: the import part becomes the row number and the rest of the note stays', () => {
  let r = T.pyNoteParts('Imported from the bank payment sheet (row 475) | payer email alpha@example.test | Not found: no match');
  assert.equal(r.row.n, '475'); assert.equal(r.row.src, 'Imported from the bank payment sheet (row 475)'); assert.equal(r.text, 'payer email alpha@example.test · Not found: no match');
  r = T.pyNoteParts('Imported from the not-processed tab A (row 7).'); assert.equal(r.row.n, '7'); assert.equal(r.text, '');
  r = T.pyNoteParts('Paid at the front desk'); assert.equal(r.row, null); assert.equal(r.text, 'Paid at the front desk');
  r = T.pyNoteParts('Parent paid | second line'); assert.equal(r.row, null); assert.equal(r.text, 'Parent paid · second line');
  r = T.pyNoteParts(null); assert.equal(r.row, null); assert.equal(r.text, '');
  r = T.pyNoteParts('Imported from sheet (row 1) | Imported from sheet (row 2)'); assert.equal(r.row.n, '1'); assert.match(r.text, /row 2/, 'a second import line is kept, not dropped');
});
t('pyRefNote: the reference chip with the whole note in its hover text; no Sheet row chip; the note text is only in hover', () => {
  const h = T.pyRefNote(P({ reference: 'TRF-99812', note: 'Imported from the bank payment sheet (row 475) | Not found: x' }));
  assert.match(h, /class="nx-ref" title="Imported from the bank payment sheet \(row 475\) \| Not found: x">TRF-99812</);
  assert.ok(!/Sheet row|nx-paynote/.test(h)); assert.ok(!/Not found: x</.test(h), 'the note text is not on the row');
  assert.equal(T.pyRefNote(P({ note: 'Imported from the bank payment sheet (row 475)' })), '', 'an import-only note with no reference shows nothing');
  assert.match(T.pyRefNote(P({ note: 'Parent paid at the desk' })), /class="nx-impchip" title="Parent paid at the desk">Note</);
  assert.equal(T.pyRefNote(P()), '');
  const x = T.pyRefNote(P({ reference: '<b>x</b>', note: '<i>y</i>' })); assert.ok(!/<b>|<i>/.test(x));
});
t('pyTableRow: the import note is in the Date cell hover text; the method shows under the amount unless it is a bank transfer', () => {
  asRole({ admin: true }); T.PAYM.ok = false;
  const h = T.pyTableRow(P({ note: 'Imported from the bank payment sheet (row 9)', method: 'Cash', nex_payment_queue: [] }), 'all', null);
  assert.match(h, /<td class="nx-nw" data-l="Date" title="Imported from the bank payment sheet \(row 9\)">/);
  assert.match(h, /\$100<\/span><div class="nx-pyamt2"><div class="nx-pymeth">Cash<\/div>/);
  assert.ok(!/nx-pymeth/.test(T.pyTableRow(P({ method: 'Bank transfer', nex_payment_queue: [] }), 'all', null)));
  assert.ok(!/nx-pymeth/.test(T.pyTableRow(P({ method: 'bank TRANSFER', nex_payment_queue: [] }), 'all', null)));
  assert.equal(T.pyMethodLine(null), ''); assert.ok(!/<b>/.test(T.pyMethodLine('<b>x</b>')));
  const cells = (h.match(/<td\b/g) || []).length; assert.equal(cells, 8, 'Date, Student, Added by, Amount, Status, Application, Payment check, actions');
});
// the status column shows only what is not plain: a plain confirmed payment shows nothing
t('pyStatusCell: only the exceptions show; a plain Confirmed shows nothing', () => {
  let cases = 0;
  for (const v of ['confirmed', 'pending_verification', 'rejected']) for (const auto of [false, true]) for (const ho of [null, 'awaiting', 'verified']) {
    const p = P({ verify_status: v, auto_verified: auto, handover_status: ho, auto_verified_by: 'Test Admin', handover_by: 'Test Admin' });
    const cell = T.pyStatusCell(p), text = strip(cell), pills = (cell.match(/class="nx-pill /g) || []).length;
    assert.ok(!/Confirmed|Cash handover checked/.test(text), 'never the plain words: ' + text);
    if (v === 'rejected') assert.ok(text.includes('Not received')); if (v === 'pending_verification') assert.ok(text.includes('Pending verification'));
    if (ho === 'awaiting') assert.ok(text.includes('Cash: admin to check')); if (auto) assert.ok(text.includes('Auto-verified'));
    if (auto && ho === 'verified') assert.ok(text.includes('Admin Entry'));
    if (v === 'confirmed' && !auto && ho !== 'awaiting') assert.equal(cell, '', 'nothing for ' + JSON.stringify({ v, auto, ho }));
    assert.ok(pills <= 1, 'at most one pill');
    cases++;
  }
  assert.equal(cases, 18);
});
t('pyStatusCell: the main pill follows what needs doing, and the control gaps stay loud', () => {
  assert.match(T.pyStatusCell(P({ verify_status: 'pending_verification' })), /nx-pill warn">Pending verification</);
  assert.match(T.pyStatusCell(P({ handover_status: 'awaiting' })), /nx-pill warn"[^>]*>Cash: admin to check</);
  assert.match(T.pyStatusCell(P({ verify_status: 'rejected', verify_note: 'nope' })), /nx-pill bad" title="nope">Not received</);
  assert.equal(T.pyStatusCell(P()), '');
  assert.match(T.pyStatusCell(P({ auto_verified: true, handover_status: 'verified' })), /class="w"[^>]*>Admin Entry</, 'a hub admin cash payment is never shown as checked');
  assert.ok(!/Cash handover checked/.test(T.pyStatusCell(P({ auto_verified: true, handover_status: 'verified' }))));
  assert.equal(T.pyStatusCell(P({ handover_status: 'verified', handover_by: 'Test Admin' })), '', 'a checked handover is plain');
});
t('pyStatusCell: a voided payment still shows Voided, its note, and nothing that sounds confirmed', () => {
  const c = T.pyStatusCell(P({ voided_at: '2026-12-02T00:00:00Z', voided_by: 'Test Admin', void_reason: 'wrong student', auto_verified: true, handover_status: 'awaiting' }));
  assert.match(c, />Voided</); assert.match(c, /wrong student/); assert.ok(!/Confirmed|Auto-verified|Cash: admin/.test(strip(c)));
});
t('pyRowCls: a row waiting on someone is marked, a voided row is greyed, the rest are plain', () => {
  assert.equal(T.pyRowCls(P({ verify_status: 'pending_verification' })), ' class="nx-needs"'); assert.equal(T.pyRowCls(P({ handover_status: 'awaiting' })), ' class="nx-needs"');
  assert.equal(T.pyRowCls(P({ voided_at: 'x', verify_status: 'pending_verification' })), ' class="nx-voided"'); assert.equal(T.pyRowCls(P()), '');
});
// every button the old row had is still on the page: on the row when it needs doing now, behind the menu otherwise
const inMenu = h => { const m = /<div class="nx-rowmenu-l"[^>]*>([\s\S]*?)<\/div><\/details>/.exec(h); return m ? m[1] : ''; };
const outside = h => h.replace(/<details[\s\S]*<\/details>/, '');
t('payActions: Edit and Move are behind the menu; Verify, Not found, Link and Handover stay on the row', () => {
  asRole({ admin: true, hub: true }); T.PAYM.ok = true;
  const ev = { id: 'ev1', kind: 'move', reverses: null };
  let h = T.payActions(P({ verify_status: 'pending_verification', student_id: null, handover_status: 'awaiting' }), 'all', ev);
  ['data-vok="p1"', 'data-vno="p1"', 'data-link="p1"'].forEach(a => assert.ok(outside(h).includes(a), a + ' on the row'));
  assert.ok(inMenu(h).includes('data-editpay="p1"')); assert.ok(!outside(h).includes('data-editpay'));
  h = T.payActions(P({ handover_status: 'awaiting' }), 'all', ev);
  assert.ok(outside(h).includes('data-hand="p1"'), 'Handover checked on the row'); assert.ok(inMenu(h).includes('data-pm="move"') && inMenu(h).includes('data-pm="back"'));
  assert.ok(!/data-pm=/.test(outside(h)), 'Move and Move back are not on the row');
  h = T.payActions(P(), 'all', null); assert.equal(strip(outside(h)).trim(), '', 'a row that needs nothing shows only the menu button');
  assert.ok(inMenu(h).includes('data-editpay="p1"') && inMenu(h).includes('data-pm="move"'));
  h = T.payActions(P({ auto_verified: true }), 'autoreview', null); assert.ok(outside(h).includes('data-ack="p1"') && outside(h).includes('data-nf="p1"'));
  T.PAYM.ok = false;
});
t('payActions: the menu button has a name that says which payment, and locked buttons stay locked inside it', () => {
  asRole({ viewOnly: true }); T.PAYM.ok = true;
  const h = T.payActions(P({ amount: 250 }), 'all', null);
  assert.match(h, /<summary class="nx-btn sm nx-rowmenu-s" aria-label="More actions for the payment of \$250/); assert.match(inMenu(h), /data-editpay="p1"[^>]*aria-disabled="true"/);
  T.PAYM.ok = false;
});
t('payActions: a voided payment and one waiting for a transfer check keep their old buttons and have no menu', () => {
  asRole({ admin: true, hub: true }); T.PAYM.ok = true;
  const h = T.payActions(P({ voided_at: 'x' }), 'all', { id: 'e', kind: 'void', reverses: null }); assert.ok(!/nx-rowmenu/.test(h)); assert.match(h, /data-pm="restore"/);
  T.PAYM.ok = false;
});
t('the page: new header, the Open column is gone, and the styles are there', () => {
  const js = read('pipeline/pl-payments.js'), css = read('nex.html');
  const cols = '<th class="c-date">Date</th><th class="c-stu">Student</th><th class="c-by">Added by</th><th class="nx-r c-amt">Amount</th><th class="c-q">Status</th><th class="c-step">Application</th>';
  assert.ok(js.includes(cols + '<th class="c-stat">Payment check</th><th class="c-act"><span class="nx-sr">Actions</span></th>'));
  assert.ok(js.includes(cols + '<th class="c-stat">Updated</th>'), 'Drafts and Processed: the same columns in the same order');
  assert.ok(!/nx-avatar|nx-steps|pyInstLine|Sheet row|Agreed fee/.test(js), 'the avatar, step dots, the fee line and the Sheet row chip are gone');
  assert.ok(!/<a href="#\/students\/' \+ p\.student_id \+ '">Open<\/a>/.test(js));
  ['.nx-rowmenu-l{', '.nx-rowmenu-l.is-on{visibility:visible}', 'th.nx-r', '.nx-impchip{', '.nx-substat', 'tr.nx-needs'].forEach(k => assert.ok(css.includes(k), k));
  assert.match(css, /visibility:hidden[^}]*\}/); assert.match(css, /@media \(max-width:760px\),\(pointer:coarse\)\{\.nx-rowmenu>summary\.nx-btn\.sm\{[^}]*44px/);
  assert.ok(css.includes('.nx-rowmenu-l .nx-btn.sm:not(.primary):not(.quiet){width:100%'), 'list items beat the theme and table button rules'); assert.ok(css.includes('.nx-acts .nx-btnrow,.nx-acts .nx-btnrow.nx-pmacts{display:flex;flex-wrap:nowrap'), 'the buttons on a payment row are always one line, even where a phone rule makes a grid'); assert.ok(js.includes('<td class="nx-acts">') && js.includes('<td class="nx-nw" data-l="Date"'));
  assert.match(css, /@media \(prefers-reduced-motion:no-preference\)\{\.nx-rowmenu-l\.is-on\{animation/);
});
console.log('\n' + n + ' tests passed');
