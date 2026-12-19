// Tests for the decluttered Payments list (pipeline/pl-payments.js: pyName, pyWho, pyNoteParts, pyRefNote, pyStatusCell, pyRowCls, payActions, pyMenu; and its CSS in nex.html).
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
vm.runInContext('this.T = { ME, PAYM, payStatusHtml, payActions, pmButtons, pyName, pyWho, pyNoteParts, pyRefNote, pyStatusCell, pyRowCls, pyMenu, canEditPay }', ctx);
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
  assert.match(h, /href="#\/students\/s2"/); assert.match(h, />Test Student New<\/a>/); assert.match(h, /class="nx-paidby">Paid by Test Payer Old</);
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
t('Payments list query embeds the student name', () => {
  const js = read('pipeline/pl-payments.js');
  assert.match(js, /select=\*,nex_students\(first_name,last_name\)&order=paid_on\.desc/);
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
t('pyRefNote: reference chip, note, sheet chip; the hover text holds the whole note; nothing to show gives a dash', () => {
  const h = T.pyRefNote(P({ reference: 'TRF-99812', note: 'Imported from the bank payment sheet (row 475) | Not found: x' }));
  assert.match(h, /class="nx-ref">TRF-99812</); assert.match(h, /class="nx-impchip"[^>]*>Sheet row 475</); assert.match(h, /class="nx-paynote" title="Imported from the bank payment sheet \(row 475\) \| Not found: x">Not found: x</);
  assert.ok(!/nx-paynote/.test(T.pyRefNote(P({ note: 'Imported from the bank payment sheet (row 475)' }))), 'an import-only note has no empty note text');
  assert.equal(strip(T.pyRefNote(P())), '–');
  const x = T.pyRefNote(P({ reference: '<b>x</b>', note: '<i>y</i>' })); assert.ok(!/<b>|<i>/.test(x));
});
// every pill the old row showed is still readable in the new status cell, for every combination of the fields that decide them
t('pyStatusCell: one pill per row, and every word the old row showed is still there', () => {
  let cases = 0;
  for (const v of ['confirmed', 'pending_verification', 'rejected']) for (const auto of [false, true]) for (const ho of [null, 'awaiting', 'verified']) {
    const p = P({ verify_status: v, auto_verified: auto, handover_status: ho, auto_verified_by: 'Test Admin', handover_by: 'Test Admin' });
    const cell = T.pyStatusCell(p), text = strip(cell), pills = (cell.match(/class="nx-pill /g) || []).length;
    assert.equal(pills, 1, 'one pill: ' + JSON.stringify({ v, auto, ho }));
    (strip(T.payStatusHtml(p)).match(/Confirmed|Pending verification|Not received|Auto-verified|Cash handover not checked|Cash: admin to check|Cash handover checked/g) || []).forEach(w => assert.ok(text.includes(w), w + ' missing for ' + JSON.stringify({ v, auto, ho }) + ' got ' + text));
    cases++;
  }
  assert.equal(cases, 18);
});
t('pyStatusCell: the main pill follows what needs doing, and the control gaps stay loud', () => {
  assert.match(T.pyStatusCell(P({ verify_status: 'pending_verification' })), /nx-pill warn">Pending verification</);
  assert.match(T.pyStatusCell(P({ handover_status: 'awaiting' })), /nx-pill warn"[^>]*>Cash: admin to check</);
  assert.match(T.pyStatusCell(P({ verify_status: 'rejected', verify_note: 'nope' })), /nx-pill bad" title="nope">Not received</);
  assert.match(T.pyStatusCell(P()), /nx-pill ok">Confirmed</);
  assert.match(T.pyStatusCell(P({ auto_verified: true, handover_status: 'verified' })), /class="w"[^>]*>Cash handover not checked</, 'a hub admin cash payment is never shown as checked');
  assert.ok(!/Cash handover checked/.test(T.pyStatusCell(P({ auto_verified: true, handover_status: 'verified' }))));
  assert.match(T.pyStatusCell(P({ handover_status: 'verified', handover_by: 'Test Admin' })), /title="Checked by Test Admin">Cash handover checked</);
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
  assert.match(js, /<th>Date<\/th><th>Student<\/th><th class="nx-r">Amount<\/th><th>Method<\/th><th>Reference and note<\/th><th>Status<\/th><th><span class="nx-sr">Actions<\/span><\/th>/);
  assert.ok(!/<a href="#\/students\/' \+ p\.student_id \+ '">Open<\/a>/.test(js));
  ['.nx-rowmenu-l{', '.nx-rowmenu-l.is-on{visibility:visible}', 'th.nx-r', '.nx-impchip{', '.nx-substat', 'tr.nx-needs'].forEach(k => assert.ok(css.includes(k), k));
  assert.match(css, /visibility:hidden[^}]*\}/); assert.match(css, /@media \(max-width:760px\),\(pointer:coarse\)\{\.nx-rowmenu>summary\.nx-btn\.sm\{[^}]*44px/);
  assert.ok(css.includes('.nx-rowmenu-l .nx-btn.sm:not(.primary):not(.quiet){width:100%'), 'list items beat the theme and table button rules'); assert.ok(css.includes('.nx-acts .nx-btnrow,.nx-acts .nx-btnrow.nx-pmacts{display:flex;flex-wrap:nowrap'), 'the buttons on a payment row are always one line, even where a phone rule makes a grid'); assert.ok(js.includes('<td class="nx-acts">') && js.includes('<td class="nx-nw">'));
  assert.match(css, /@media \(prefers-reduced-motion:no-preference\)\{\.nx-rowmenu-l\.is-on\{animation/);
});
console.log('\n' + n + ' tests passed');
