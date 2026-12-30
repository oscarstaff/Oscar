// The New look, polish of 23 Dec 2026: one colour per status, and the helpers it leans on.
import fs from 'node:fs';
import assert from 'node:assert/strict';
const css = fs.readFileSync('nex.html', 'utf8'), ui = fs.readFileSync('pipeline/pl-ui.js', 'utf8'), router = fs.readFileSync('pipeline/pl-router.js', 'utf8');
/* a status keeps its colour on a pill and on the list in Payments, and no two steps of the path share one */
const st = Object.fromEntries([...css.matchAll(/:is\(\.nx-pill\[data-stk="(\w+)"\],\.nx-pyqe\[data-st\]:has\(option\[value="(\w+)"\]:checked\)\)\{--st:var\(--q-(\w+)\)\}/g)].map(m => { assert.equal(m[1], m[2]); return [m[1], m[3]]; }));
const path = ['checklist_sent', 'incomplete_docs', 'docs_completed', 'processed', 'placement', 'certificate_issued', 'evershine'].map(k => st[k]);
assert.ok(path.every(Boolean), 'every step has a colour'); assert.equal(new Set(path).size, path.length, 'and its own one');
const pill = new Function('esc', 'statusLabel', ui.slice(ui.indexOf('const TONE'), ui.indexOf('/* Stages a person')) + 'return pill;')(x => String(x), (c, k) => k);
assert.match(pill('enrolment', 'placement'), /^<span data-stk="placement" class="nx-pill accent">/); assert.doesNotMatch(pill('booking', 'placement'), /data-stk/);
/* the colours and tab icons are still added after the page has changed: render() puts a new #view in, so what holds it is watched */
const src = router.slice(router.indexOf('const AV_C'), router.indexOf('/* ---------- New look tour')); let watched = null;
const holder = { dataset: {} }, view = { id: 'view', dataset: {}, parentNode: holder, querySelectorAll: () => [] };
new Function('document', 'MutationObserver', 'requestAnimationFrame', 'tabIcons', src)({ readyState: 'complete', getElementById: () => view }, function () { this.observe = (n, o) => { watched = n; assert.ok(o.subtree && o.childList); }; }, f => f(), () => {});
assert.equal(watched, holder);
console.log('ok  status colours and the colour helper');
/* a live refresh of Leads keeps the tab and the filters the person has now: the address is read only on arrival */
const stu = fs.readFileSync('pipeline/pl-students.js', 'utf8'), head = stu.slice(stu.indexOf('  const redraw = '), stu.indexOf("  const openNew = qs.get('new')"));
const go = (last, path, SL) => { new Function('lastRouteH', 'm', 'kind', 'qs', 'SL', "const SL_ALONE = ['follow', 'forms'];" + head)(last, [path], 'lead', new URLSearchParams(path.split('?')[1] || ''), SL); return SL; };
assert.equal(go('/leads', '/leads', { view: 'follow' }).view, 'follow', 'No Show stays open'); assert.equal(go('/tasks', '/leads', { view: 'follow' }).view, 'all', 'arriving opens All leads');
assert.equal(go('/tasks', '/leads?view=forms', { view: 'all' }).view, 'forms'); assert.equal(go('/leads', '/leads', { view: 'forms' }).view, 'forms', 'Unsynced forms stays open');
assert.equal(go('/tasks', '/leads?unf=mine', { unf: '' }).unf, 'mine'); assert.equal(go('/leads?unf=mine', '/leads?unf=mine', { unf: '' }).unf, '', 'a filter taken off does not come back');
console.log('ok  Leads keeps its tab and filters on a refresh');
/* Course type can be switched on without the Overview list of everyone never emailed */
const plc = fs.readFileSync('pipeline/pl-placement.js', 'utf8'); assert.match(plc, /const PS_LIST = false;/); assert.match(plc, /async function psMailLoad\(\) \{[^\n]*\n  if \(!PS_LIST \|\|/);
console.log('ok  the placement email list stays off');
/* the First Aid tick is gone (0 rows used it): No class needed counts instead, First Aid, CPR and Manual Handling only does not */
for (const f of fs.readdirSync('pipeline')) assert.ok(!/has_first_aid|firstAidField/.test(fs.readFileSync('pipeline/' + f, 'utf8')), f + ' still uses the First Aid tick');
assert.equal((plc.match(/aid: e\.class_needed === 'none'/g) || []).length, 3, 'the list (twice) and the hint on the record');
const state = new Function(plc.slice(plc.indexOf('function psPlacementState'), plc.indexOf('const psLive')) + 'return psPlacementState;')(), kind = need => state({ plc: 'yes', paid: 500, min: 500, aid: need === 'none' });
assert.equal(kind('none'), 'ready'); assert.equal(kind('fcpr_mh'), ''); assert.equal(kind('full'), '');
assert.match(fs.readFileSync('pipeline/pl-core.js', 'utf8'), /PS\.ready = true; \}, sel\('nex_students', 'select=id,course_type&limit=1'\)\)/, 'only the course type column is asked for');
console.log('ok  No class needed counts as ready, the First Aid tick is gone');
/* Book class is on the record and the No Show list, not on the rows of the Leads list */
const list = stu.slice(stu.indexOf('const load = async'), stu.indexOf("$('#slQ').addEventListener"));
assert.ok(list.length > 1000 && !/data-bk=|\[data-bk\]/.test(list) && !/<th><\/th>/.test(list) && !/\.nx-btn\[data-bk\]/.test(css)); assert.match(stu, /data-a="bookFA"/);
console.log('ok  no Book class button on the rows of Leads');
/* a name that opens a record is blue in this theme, so a name with no profile can be told apart (Class, and everywhere else) */
assert.match(css, /a\[href\^="#\/students\/"\]:not\(\.nx-btn,\.nx-pill,\.nx-bigflag a\)\{color:var\(--q-blue\)\}/);
