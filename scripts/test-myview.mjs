// My view (22 Dec 2026): each person's own size, row spacing, menu and start page. Runs the real functions from pipeline/pl-view.js, the menu part of
// pipeline/pl-router.js and pipeline/theme.js against a small fake page (below). Made-up names only, no network.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const read = f => fs.readFileSync(f, 'utf8');

/* ---------- a small fake page: enough HTML and selectors for the menu ---------- */
const VOID = /^(input|br|path|rect|circle|img)$/;
class El {
  constructor(tag) { this.tag = tag; this.attrs = {}; this.kids = []; this.parent = null; this.on = {}; this.style = {}; }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; } setAttribute(k, v) { this.attrs[k] = String(v); } removeAttribute(k) { delete this.attrs[k]; } hasAttribute(k) { return k in this.attrs; }
  get id() { return this.attrs.id || ''; } set id(v) { this.attrs.id = v; } get className() { return this.attrs.class || ''; } set className(v) { this.attrs.class = v; }
  get hidden() { return 'hidden' in this.attrs; } set hidden(v) { if (v) this.attrs.hidden = ''; else delete this.attrs.hidden; }
  get dataset() { const at = this.attrs, n = k => 'data-' + k.replace(/[A-Z]/g, c => '-' + c.toLowerCase()); return new Proxy({}, { get: (_, k) => at[n(k)], set: (_, k, v) => { at[n(k)] = String(v); return true; } }); }
  get classList() { const s = () => new Set(this.className.split(' ').filter(Boolean)); return { contains: c => s().has(c), add: c => { this.className = [...s().add(c)].join(' '); }, remove: c => { const x = s(); x.delete(c); this.className = [...x].join(' '); } }; }
  get textContent() { return this.kids.map(k => typeof k === 'string' ? k : k.textContent).join(''); }
  get lastElementChild() { return this.kids.filter(k => k instanceof El).pop(); }
  set innerHTML(h) { this.kids = parse(h, this); }
  insertAdjacentHTML(w, h) { if (w === 'beforeend') this.kids.push(...parse(h, this)); else { const p = this.parent; p.kids.splice(p.kids.indexOf(this) + (w === 'afterend' ? 1 : 0), 0, ...parse(h, p)); } }
  appendChild(e) { e.parent = this; this.kids.push(e); } remove() { this.parent.kids = this.parent.kids.filter(k => k !== this); }
  all() { return this.kids.flatMap(k => k instanceof El ? [k, ...k.all()] : []); }
  querySelectorAll(s) { return this.all().filter(e => e.matches(s)); } querySelector(s) { return this.querySelectorAll(s)[0] || null; }
  matches(s) { return s.split(',').some(x => { const p = x.trim().split(/\s+/); let e = this; if (!e.one(p.pop())) return false; while (p.length) { const q = p.pop(); do { e = e.parent; } while (e && !e.one(q)); if (!e) return false; } return true; }); }
  one(s) { return (s.match(/[#.]?[\w-]+|\[[^\]]+\]/g) || []).every(t => t[0] === '#' ? this.id === t.slice(1) : t[0] === '.' ? this.classList.contains(t.slice(1)) : t[0] === '[' ? (m => m[2] === undefined ? this.hasAttribute(m[1]) : this.attrs[m[1]] === m[2])(/^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(t)) : this.tag === t); }
  closest(s) { let e = this; while (e && !e.matches(s)) e = e.parent; return e; } contains(x) { while (x && x !== this) x = x.parent; return !!x; }
  addEventListener(t, f) { (this.on[t] = this.on[t] || []).push(f); } fire(t, o) { (this.on[t] || []).forEach(f => f(Object.assign({ target: this, preventDefault() {}, stopPropagation() {} }, o))); if (t === 'click' && this.onclick) this.onclick(); }
  focus() { this.doc.activeElement = this; } get doc() { let e = this; while (e.parent) e = e.parent; return e; } getBoundingClientRect() { return { left: 10, top: 0, right: 90, bottom: 40, width: 80, height: 40 }; } get offsetWidth() { return 80; }
}
function parse(html, parent) {
  const top = [], st = []; const un = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  const put = n => { if (st.length) { st[st.length - 1].kids.push(n); if (n instanceof El) n.parent = st[st.length - 1]; } else { top.push(n); if (n instanceof El) n.parent = parent; } };
  for (const m of html.matchAll(/<\/(\w+)>|<(\w+)((?:\s+[\w-]+(?:="[^"]*")?)*)\s*(\/?)>|([^<]+|<)/g)) {
    if (m[1]) st.pop(); else if (m[2]) { const e = new El(m[2]); for (const a of (m[3] || '').matchAll(/([\w-]+)(?:="([^"]*)")?/g)) e.attrs[a[1]] = un(a[2] || ''); put(e); if (!m[4] && !VOID.test(m[2])) st.push(e); } else put(un(m[5]));
  }
  return top;
}
const router = read('pipeline/pl-router.js'), cut = (a, b) => { const i = router.indexOf(a), j = router.indexOf(b, i); assert.ok(i > -1 && j > i, a); return router.slice(i, j); };
const CODE = [cut('const SCROLLY', 'let SCROLL_KEYS'), cut('const NAV = [', '/* icon and title per section'), cut('function baseOf', '/* after a page paints'), cut('/* Draws the menu', '/* ---------- New look sidebar'), cut('function miscClose', '/* placeholder shaped like'), cut('const TOUR = [', 'const TOUR_ST')].join('\n'), VIEW = read('pipeline/pl-view.js');
const STD = ['/leads', '/students', '/payments', '/firstaid', '/placement', '/tasks', '/calls', '/documents', '/logbooks', '/teamreport', '/convreport', '/sentemails', '/quizzes', '/achievements'];

function page(o = {}) {   // o.noView: pl-view.js did not load; o.after: code run once everything is loaded (to break something)
  const store = o.store || {}, body = new El('body'), doc = new El('html'), att = {}, win = {}, S = { store, body, asked: 0, count: 0, scrolled: [], went: [], z: null };
  doc.appendChild(body); body.innerHTML = '<button id="viewBtn" data-view-open>My view</button><nav id="nav"></nav>'; doc.activeElement = body;
  const root = { getAttribute: k => (k in att ? att[k] : null), setAttribute: (k, v) => { att[k] = String(v); }, removeAttribute: k => { delete att[k]; }, hasAttribute: k => k in att, classList: { add() {}, remove() {} } };
  const document = { documentElement: root, body, get activeElement() { return doc.activeElement; }, createElement: t => new El(t), querySelector: s => doc.querySelector(s), querySelectorAll: s => doc.querySelectorAll(s), getElementById: i => doc.querySelector('#' + i), addEventListener: (t, f) => { (S.doc[t] = S.doc[t] || []).push(f); } }; S.doc = {}; S.win = win; S.att = att;
  const localStorage = { getItem: k => { if (o.dead) throw new Error('SecurityError'); return k in store ? store[k] : null; }, setItem: (k, v) => { if (o.dead || o.full) throw new Error('QuotaExceededError'); store[k] = String(v); }, removeItem: k => { if (o.dead) throw new Error('SecurityError'); delete store[k]; } };
  const zoom = () => ({ small: 0.7, medium: 0.85, large: 1 })[att['data-size']] || (att['data-look'] === 'quiet' ? 0.85 : 1);
  const ctx = { console: { ...console, warn() {} }, document, localStorage, navigator: {}, Date, JSON, Math, setTimeout, location: { hash: o.hash || '' }, matchMedia: () => ({ matches: true }), innerWidth: 1366, innerHeight: 800, scrollY: 700, scrollTo: (x, y) => S.scrolled.push(y), dispatchEvent: e => { S.resized = (S.resized || 0) + 1; }, Event: class {},
    addEventListener: (t, f) => { (win[t] = win[t] || []).push(f); }, history: { state: o.state || null, replaceState: (s, t, u) => { S.went.push(u); ctx.location.hash = u; } },
    ME: { name: o.name || 'Test Staff', admin: !!o.admin, hub: o.hub !== false }, $: (s, r) => (r || document).querySelector(s), $$: (s, r) => [...(r || document).querySelectorAll(s)], esc: s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'), ico: n => '<svg class="nx-ico" data-i="' + n + '"></svg>',
    bodyZoom: zoom, plMapResize: () => { S.map = (S.map || 0) + 1; }, hidToggle: (l, on) => { l.hidden = !on; }, pageFade: f => f(), navDrawer() {}, navSideInit() {}, tourStart() {}, isRecord: () => false, canDecideTransfer: () => true, payTransferReady: async () => true, payTransferCount: async () => { S.asked++; return S.count; } };
  ctx.window = ctx; ctx.globalThis = ctx; vm.createContext(ctx); if (o.old) store.yl_look = 'pro';
  vm.runInContext(read('pipeline/theme.js'), ctx); vm.runInContext(CODE, ctx); if (!o.noView) vm.runInContext(VIEW, ctx); if (o.after) vm.runInContext(o.after, ctx);
  S.r = x => vm.runInContext(x, ctx); S.j = x => JSON.parse(S.r('JSON.stringify(' + x + ')')); S.nav = doc.querySelector('#nav'); S.q = s => doc.querySelector(s); S.qa = s => doc.querySelectorAll(s);
  S.links = () => S.qa('#nav a[data-k]').map(a => a.dataset.k); S.saved = () => JSON.parse(store['yl_view_' + ctx.ME.name] || 'null');
  if (!o.noBoot) { S.r('navViewBoot()'); S.r('setNav("' + (o.at || '/') + '")'); }
  return S;
}
const groups = (gs, hidden) => ({ 'yl_view_Test Staff': JSON.stringify({ v: 1, menu: { groups: gs, hidden: hidden || [] } }) });
let n = 0; const T = async (name, f) => { await f(); n++; console.log('ok  ' + name); };
const boom = (f, re) => { let e = null; try { f(); } catch (x) { e = x; } assert.ok(e && re.test(e.message), 'expected ' + re + ', got ' + (e && e.message)); };

await T('1. nothing saved: no size or row attribute, nothing written, and the menu is the standard one', () => {
  const p = page({ admin: true }); assert.equal(p.att['data-size'], undefined); assert.equal(p.att['data-rows'], undefined); assert.deepEqual(Object.keys(p.store), []);
  assert.deepEqual(p.links(), ['/', ...STD, '/admin']); assert.deepEqual(p.qa('#nav .nx-navgrp').map(x => x.textContent), ['Work', 'Reports', 'Staff']); assert.equal(p.q('#navHid'), null); assert.equal(p.scrolled.length, 0);
  p.q('#navMisc').fire('click'); assert.deepEqual(p.qa('#miscMenu a').map(x => x.textContent), ['Calls', 'Documents', 'Logbook receipts', 'Team report', 'Conversion report', 'Follow-up emails', 'Quizzes', 'Achievements']); assert.equal(p.q('#miscMenu .nx-menu-hid'), null);
});
await T('2. damaged, unknown and repeated entries are dropped; missing pages go back to their own group', () => {
  for (const bad of ['{', 'null', '7', '"x"', '[]', '{"menu":5}', '{"menu":{"groups":"x"}}', '{"menu":{"groups":[]}}', '{"menu":{"groups":[null,3,{"id":"A!","name":"X"}]}}', '{"size":"huge","rows":9,"start":{},"menu":[]}']) {
    const p = page({ store: { 'yl_view_Test Staff': bad } }); assert.deepEqual(p.links(), ['/', ...STD], bad); assert.equal(p.att['data-size'], undefined); assert.equal(p.att['data-rows'], undefined);
  }
  const p = page({ store: groups([{ id: 'main', name: 'Main', items: ['/tasks', '/tasks', '/nope', 5, '/', '/admin'] }, { id: 'work', name: 'Work', items: ['/tasks', '/leads'] }, { id: 'work', name: 'Copy', items: ['/calls'] }, { id: 'x', name: 'work', items: [] }], ['/nope', '/calls', '/calls', '/']) });
  const L = p.j('viewLayout()'); assert.deepEqual(L.groups.map(g => g.id), ['main', 'work']); assert.deepEqual(L.hidden, ['/calls']);
  assert.deepEqual(L.groups[0].items, ['/tasks', '/students', '/payments', '/firstaid', '/placement', '/teamreport', '/convreport', '/sentemails', '/quizzes', '/achievements'], 'pages of a removed group join the first'); assert.deepEqual(L.groups[1].items, ['/leads', '/calls', '/documents', '/logbooks']);
  assert.equal(L.groups.flatMap(g => g.items).length, STD.length);
});
await T('2b. the Conversion report is in the menu, the hidden list and the start pages of hub admins only, even when it was saved there, and its page refuses everyone else', () => {
  const store = groups([{ id: 'main', name: 'Main', items: ['/convreport', '/tasks'] }], ['/convreport']); const p = page({ store: { ...store }, hub: false, admin: true });
  assert.ok(!p.links().includes('/convreport')); assert.ok(!p.r('JSON.stringify([viewMenu(), viewStarts(), viewStd(), navStd()])').includes('convreport')); assert.ok(page({}).links().includes('/convreport'));
  assert.ok(!page({ hub: false, noView: true }).links().includes('/convreport'));
  assert.match(read('pipeline/pl-convreport.js'), /route\(\/\^\\\/convreport\$\/, async \(\) => \{\n  if \(!ME\.hub\) \{ go\('#\/'\); return null; \}/);
});
await T('3. a non-admin with /admin saved gets no Admin link or start page, and the route still refuses', () => {
  const store = { 'yl_view_Test Staff': JSON.stringify({ start: '/admin', menu: { groups: [{ id: 'main', name: 'Main', items: ['/admin'] }], hidden: ['/admin'] } }) };
  const p = page({ store }); assert.ok(!p.links().includes('/admin')); p.r('viewStart()'); assert.deepEqual(p.went, []); assert.ok(!p.r('viewMenuHtml()').includes('Admin')); assert.ok(!p.j('viewStarts()').some(x => x[0] === '/admin'));
  const a = page({ store: { ...store }, admin: true }); assert.equal(a.links().pop(), '/admin'); assert.equal(a.links().filter(k => k === '/admin').length, 1); a.r('viewStart()'); assert.deepEqual(a.went, ['#/admin']);
  assert.match(read('pipeline/pl-admin.js'), /route\(\/\^\\\/admin\$\/, async \(\) => \{\n  if \(!ME\.admin\) \{ go\('#\/'\); return null; \}/);
});
await T('4. on a hidden page the Hidden list opens and lights it; another page closes it; a redraw leaves it as it is', () => {
  const p = page({ at: '/calls' }); p.r('viewShow("/calls", false)'); const l = () => p.q('#navHidList').hidden;
  assert.equal(l(), false); assert.equal(p.q('#navHidList a[aria-current="page"]').dataset.k, '/calls'); assert.equal(p.q('#navHid').getAttribute('aria-expanded'), 'true'); assert.ok(p.q('#navMisc').classList.contains('on'));
  p.q('#navHid').fire('click'); assert.equal(l(), true); p.r('setNav("/calls")'); assert.equal(l(), true); p.r('setNav("/leads")'); assert.equal(l(), true); assert.equal(p.qa('#nav a[aria-current="page"]').length, 1); p.r('setNav("/calls")'); assert.equal(l(), false);
  assert.match(p.q('#navHid').textContent, /Hidden pages \(1\)/);
  p.r('location.hash = "#/calls"'); p.q('#navMisc').fire('click'); assert.equal(p.q('#miscMenu .nx-menu-hidl').hidden, false); p.q('#miscMenu').fire('click', { target: p.q('#miscMenu .nx-menu-hid') }); assert.equal(p.q('#miscMenu .nx-menu-hidl').hidden, true); assert.equal(p.q('#miscMenu').hidden, false);
});
await T('4b. a transfer waiting: the dot stays on Payments after a rebuild, and shows on Hidden pages (and More) when Payments is hidden', async () => {
  const p = page({ admin: true }); p.count = 2; p.r('NAVT.at = 0'); await p.r('navTransferDot()'); const at = () => p.qa('#nav .nx-navdot').map(d => d.parent.id || d.parent.dataset.k);
  assert.deepEqual(at(), ['/payments']); assert.match(p.q('#nav a[data-k="/payments"]').textContent, /2 payment transfers wait for you/);
  const asked = p.asked; p.r('viewMove("/leads", 1)'); assert.deepEqual(at(), ['/payments']); assert.equal(p.r('NAVT.at'), 0); assert.equal(p.asked, asked);
  p.r('viewShow("/payments", false)'); assert.deepEqual(at().sort(), ['/payments', 'navHid', 'navMisc']); p.r('viewShow("/payments", true)'); p.r('viewRegroup("/payments", "work")'); assert.deepEqual(at().sort(), ['/payments', 'navMisc']);
  p.count = 0; p.r('NAVT.at = 0'); await p.r('navTransferDot()'); assert.deepEqual(at(), []);
});
await T('5. everything hidden: Overview, Hidden pages and My view remain', () => {
  const p = page(); STD.forEach(k => p.r('viewShow("' + k + '", false)')); assert.equal(p.qa('#nav .nx-navgrp').length, 0); assert.equal(p.qa('#navHidList a').length, STD.length); assert.ok(p.q('#navView') && p.q('#navMisc') && p.q('#navTour')); assert.equal(p.links()[0], '/');
});
await T('6. groups: names 1 to 24 characters, unique, escaped; six at most; removing moves pages to the first; empty ones do not show', () => {
  const p = page(); boom(() => p.r('viewAddGroup("  ")'), /Type a name/); boom(() => p.r('viewAddGroup("' + 'a'.repeat(25) + '")'), /24 characters/); boom(() => p.r('viewAddGroup(" wORK ")'), /already have a group called Work/); boom(() => p.r('viewRename("staff", "Reports")'), /already have/);
  p.r('viewAddGroup("' + 'a'.repeat(24) + '")'); p.r('viewAddGroup("<img src=x>")'); assert.equal(p.j('viewLayout()').groups.length, 6); boom(() => p.r('viewAddGroup("Seven")'), /up to 6 groups/);
  assert.equal(p.qa('#nav .nx-navgrp').length, 3, 'empty groups are not drawn'); p.r('viewRegroup("/leads", "g2")'); assert.equal(p.qa('#nav .nx-navgrp').pop().textContent, '<img src=x>'); assert.equal(p.qa('img').length, 0); assert.ok(!p.r('viewMenuHtml()').includes('<img')); p.q('#navMisc').fire('click'); assert.equal(p.qa('#miscMenu img').length, 0);
  p.r('viewRemove("g2")'); assert.equal(p.j('viewLayout()').groups[0].items.pop(), '/leads'); p.r('viewRemove("main")'); assert.equal(p.j('viewLayout()').groups[0].id, 'main');
  p.r('viewRemove("work")'); assert.ok(p.j('viewLayout()').groups[0].items.includes('/calls')); p.r('viewRename("main", "Mine")'); assert.equal(p.qa('#nav .nx-navgrp')[0].textContent, 'Mine');
  const many = page({ store: groups(Array.from({ length: 9 }, (_, i) => ({ id: 'g' + i, name: 'G' + i, items: [] }))) }); assert.equal(many.j('viewLayout()').groups.length, 6);
});
await T('6b. groups move up and down: whatever is first is the top bar, the first cannot be removed, and the ends stay put', () => {
  const p = page({ admin: true }), ids = () => p.j('viewLayout()').groups.map(g => g.id), top = () => p.j('viewMenu()').top;
  p.r('viewGroupMove("main", -1)'); p.r('viewGroupMove("staff", 1)'); p.r('viewGroupMove("nope", 1)'); assert.equal(p.saved(), null);
  p.r('viewGroupMove("work", -1)'); assert.deepEqual(ids(), ['work', 'main', 'reports', 'staff']); assert.deepEqual(p.links().slice(0, 5), ['/', '/calls', '/documents', '/logbooks', '/leads']); assert.equal(p.links().pop(), '/admin');
  assert.equal(top().name, 'Work'); assert.equal(top().head, true); assert.deepEqual(p.qa('#nav .nx-navgrp').map(x => x.textContent), ['Work', 'Main', 'Reports', 'Staff']); assert.ok(!p.q('#nav a[data-k="/calls"]').classList.contains('nx-navx')); assert.ok(p.q('#nav a[data-k="/leads"]').classList.contains('nx-navx'));
  p.q('#navMisc').fire('click'); assert.ok(p.qa('#miscMenu a').some(a => a.textContent === 'Leads')); assert.ok(!p.qa('#miscMenu a').some(a => a.textContent === 'Calls'));
  const again = page({ store: p.store, admin: true }); assert.deepEqual(again.j('viewLayout()').groups.map(g => g.id), ids(), 'kept after a reload');
  const d = new El('div'); d.innerHTML = p.r('viewMenuHtml()'); const b = (g, v) => d.querySelector('[data-g="' + g + '"]').querySelector('[data-gmv="' + v + '"]');
  assert.ok(b('work', -1).hasAttribute('disabled') && !b('work', 1).hasAttribute('disabled') && b('staff', 1).hasAttribute('disabled')); assert.equal(b('main', -1).getAttribute('aria-label'), 'Move group Main up'); assert.equal(d.querySelectorAll('[data-rm]').length, 3); assert.equal(d.querySelector('[data-g="work"]').querySelector('[data-rm]'), null);
  p.r('viewRemove("work")'); assert.equal(ids()[0], 'work'); p.r('viewRemove("main")'); assert.deepEqual(ids(), ['work', 'reports', 'staff']); assert.ok(p.j('viewLayout()').groups[0].items.includes('/leads'));
  const q = page(); q.r('viewGroupMove("staff", -1)'); q.r('viewGroupMove("staff", 1)'); assert.equal(q.saved(), null, 'back to the standard order: nothing kept');
});
await T('7. two people on one computer each get their own view, before the app shows', () => {
  const store = {}; const a = page({ store, name: 'Maya Sample' }); a.r('viewSet("size", "large")'); a.r('viewSet("rows", "compact")'); a.r('viewShow("/quizzes", false)'); assert.equal(store.yl_size, 'large'); assert.equal(store.yl_rows, 'compact');
  const b = page({ store, name: 'Tom Example' }); assert.equal(b.att['data-size'], undefined); assert.equal(b.att['data-rows'], undefined); assert.equal(b.q('#navHid'), null); assert.equal(store.yl_size, undefined);
  const a2 = page({ store, name: 'Maya Sample' }); assert.equal(a2.att['data-size'], 'large'); assert.equal(a2.att['data-rows'], 'compact'); assert.ok(a2.q('#navHid'));
  const bt = router.slice(router.indexOf('async function boot()')); assert.ok(bt.indexOf('navViewBoot()') > 0 && bt.indexOf('navViewBoot()') < bt.indexOf("$('#app').hidden = false")); assert.ok(bt.indexOf('viewStart()') < bt.indexOf('\n  render();'));
});
await T('8. storage blocked or full: it works for this visit and says it is not saved', () => {
  for (const o of [{ dead: true }, { full: true }]) { const p = page(o); p.r('viewSet("size", "medium")'); assert.equal(p.att['data-size'], 'medium'); p.r('viewShow("/calls", false)'); assert.ok(p.q('#navHid')); assert.equal(p.r('VW.blocked'), true); assert.equal(p.r('viewCanSave()'), false); p.r('viewReset()'); assert.equal(p.att['data-size'], undefined); }
});
await T('9. the start page applies only to a fresh opening with no page in the address', () => {
  const store = () => ({ 'yl_view_Test Staff': JSON.stringify({ start: '/leads' }) }), go = o => { const p = page({ store: store(), ...o }); p.r('viewStart()'); return p.went; };
  assert.deepEqual(go({}), ['#/leads']); assert.deepEqual(go({ hash: '#' }), ['#/leads']); for (const hash of ['#/', '#/payments', '#/students?q=x']) assert.deepEqual(go({ hash }), []); assert.deepEqual(go({ state: { nxi: 3 } }), [], 'refresh and Back');
  const p = page({ store: { 'yl_view_Test Staff': JSON.stringify({ start: '/gone' }) } }); p.r('viewStart()'); assert.deepEqual(p.went, []);
  assert.match(read('pipeline/pl-live.js'), /q\.toString\(\) \+ \(location\.hash \|\| '#\/'\)/, 'the version refresh keeps the Overview as a page');
});
await T('10. Reset puts back size, rows, menu and start page, and keeps Light or Dark and the look', () => {
  const p = page({ store: { yl_theme: 'pro-dark', yl_look: 'pro' } }); p.r('viewSet("size", "small")'); p.r('viewSet("rows", "compact")'); p.r('viewSet("start", "/tasks")'); p.r('viewShow("/leads", false)'); assert.deepEqual(Object.keys(p.saved()).sort(), ['menu', 'rows', 'size', 'start', 'v']);
  p.r('viewReset()'); assert.deepEqual(p.store, { yl_theme: 'pro-dark', yl_look: 'pro' }); assert.equal(p.att['data-size'], undefined); assert.equal(p.att['data-theme'], 'pro-dark'); assert.deepEqual(p.links(), ['/', ...STD]);
});
await T('11. ten menu edits: one More menu, one set of page listeners, and the button still works', () => {
  const p = page(), count = () => JSON.stringify([Object.entries(p.doc).map(([k, v]) => k + v.length), Object.entries(p.win).map(([k, v]) => k + v.length)]), before = count();
  for (let i = 0; i < 10; i++) p.r('viewMove("/leads", ' + (i % 2 ? -1 : 1) + ')'); assert.equal(count(), before); assert.equal(p.qa('#miscMenu').length, 1); assert.equal(p.qa('#navMisc').length, 1); assert.equal(p.q('#navMisc').on.click.length, 1); assert.equal(p.saved(), null, 'back to the standard order: nothing kept');
  p.q('#navMisc').fire('click'); assert.equal(p.q('#miscMenu').hidden, false); p.doc.pointerdown.forEach(f => f({ target: p.q('#navMisc') })); assert.equal(p.q('#miscMenu').hidden, false); p.doc.pointerdown.forEach(f => f({ target: p.body })); assert.equal(p.q('#miscMenu').hidden, true);
  for (let i = 0; i < 3; i++) p.r('viewBoot()'); assert.equal(count(), before);
});
await T('12. a new size scales the remembered places and the current one, and the map measures again', () => {
  const p = page(); p.r('SCROLLY["/leads"] = 140'); p.r('viewSet("size", "large")'); assert.ok(Math.abs(p.r('SCROLLY["/leads"]') - 140 / 0.85) < 1e-9); assert.ok(Math.abs(p.scrolled[0] - 700 / 0.85) < 1e-9); assert.equal(p.map, 1); assert.equal(p.resized, 1); p.r('viewSet("rows", "compact")'); assert.equal(p.map, 1);
});
await T('13. My view broken or missing: the standard menu, "not hidden", and nothing stops', async () => {
  const std = page({ admin: true }), saved = groups([{ id: 'main', name: 'Mine', items: ['/calls'] }], ['/payments', '/leads']), boomIn = n => n + ' = function () { throw new Error("broken"); };';
  const bad = [{ noView: true }, ...['viewLoad', 'viewApply', 'viewBoot', 'viewStart', 'viewLayout', 'viewMenu', 'viewHidden', 'viewIsStd', 'viewPages', 'viewStd'].map(n => ({ after: boomIn(n) })), { after: 'viewMenu = () => null;' }, { after: 'viewMenu = () => ({ top: { items: [undefined] }, more: [], hidden: [] });' }];
  for (const b of bad) {
    const own = /viewLoad|viewApply|viewBoot|viewLayout|viewMenu|viewPages|viewStd/.test(b.after || 'viewLayout'), p = page({ ...b, admin: true, store: { ...saved } }), why = b.after || 'no file';
    if (own) { assert.equal(p.nav.textContent, std.nav.textContent, why); assert.deepEqual(p.links(), std.links(), why); assert.equal(p.q('#navHid'), null); }
    p.count = 1; await p.r('navTransferDot()'); p.r('setNav("/calls")'); assert.equal(p.q('#nav a[aria-current="page"]').dataset.k, '/calls', why); p.q('#navMisc').fire('click'); assert.equal(p.q('#miscMenu').hidden, false, why); assert.ok(p.qa('#miscMenu a').length > 0, why);
    assert.equal(typeof p.r('navTry(() => viewStart())'), 'boolean'); assert.equal(typeof p.r('TOUR.find(x => /No more More/.test(x.t)).w()'), 'boolean');
  }
  assert.ok(!page({ noView: true }).att.hasOwnProperty('data-myview')); assert.ok(page().att.hasOwnProperty('data-myview'), 'the buttons show only once it works');
  const bt = router.slice(router.indexOf('async function boot()')); assert.match(bt, /\n  navViewBoot\(\);/); assert.equal(page({ after: boomIn('viewApply'), noBoot: true, store: { ...saved, yl_size: 'large' } }).r('navViewBoot(); document.documentElement.getAttribute("data-size")'), null); assert.match(bt, /\n  navTry\(\(\) => viewStart\(\)\);\n  render\(\);/);
  assert.equal((router.match(/viewMenu\(\)|viewHidden\(|viewIsStd\(/g) || []).length, 3, 'read only inside the safe wrappers (and one comment)');
  const h = read('nex.html'); assert.match(h, /s\.onerror=function\(\)\{ if\(n==='pl-view'\)\{.*?return;\} broke\(n\); \};/); assert.match(h, /html:not\(\[data-myview\]\) \[data-view-open\]\[data-view-open\]\{display:none!important\}/);
});
await T('14. a sign-in in the same tab counts as a fresh opening; a page in the address always wins', () => {
  const src = read('pipeline/pl-signin.js'), line = src.split('\n').find(l => l.startsWith('  if (fresh) try {')); assert.ok(line);
  const run = (fresh, hash) => { let st = { nxi: 4 }; vm.runInNewContext(line, { fresh, location: { hash }, history: { replaceState: s => { st = s; } } }); return st; };
  assert.equal(run(true, ''), null); assert.equal(run(true, '#'), null); assert.deepEqual(run(true, '#/leads'), { nxi: 4 }); assert.deepEqual(run(false, ''), { nxi: 4 }, 'carrying on a kept session is not a sign-in');
  assert.ok(src.indexOf(line) < src.indexOf('if (siReload) { try { location.reload()'), 'before the page starts over');
});
await T('15. a group renamed here after it was removed in another tab says so', () => { const p = page(); boom(() => p.r('viewRename("g9", "New")'), /removed in another tab/); });
await T('16. the listeners the panel adds to the page are taken off again when it closes', () => {
  const c = VIEW.slice(VIEW.indexOf('    onClose() {'), VIEW.indexOf('    buttons: [{ label: ')); assert.match(c, /window\.removeEventListener\('resize', press\)/); assert.match(c, /document\.removeEventListener\('pointerdown', down, true\)/); assert.match(c, /'pointercancel'\]\.forEach\(n => document\.removeEventListener\(n, up, true\)\)/);
});
await T('17. room: the top bar button is an icon to 1100px, the tables scroll up to 1570 (Large) and 1330 (Medium), and the payment buttons stay in view', () => {
  const h = read('nex.html'); assert.match(h, /@media \(max-width:1100px\)\{html\[data-theme\] \.nx-theme \.nx-viewbtn\{width:30px/); assert.match(h, /id="viewBtn"[^>]*aria-label="My view"/);
  assert.match(h, /max-width:1330px\)\{[^\n]*:not\(\[data-size="small"\],\[data-size="large"\]\) #slBody/); assert.match(h, /max-width:1570px\)\{[^\n]*data-size="large"\] #slBody/); assert.match(h, /td\.nx-acts\)\{position:sticky;right:0/);
});
await T('theme.js: first paint from the copies, and other tabs follow until the person is known', () => {
  const p = page({ noBoot: true, store: { yl_size: 'medium', yl_rows: 'compact' } }); assert.equal(p.att['data-size'], 'medium'); assert.equal(p.att['data-rows'], 'compact');
  const say = (key, v) => { if (v === null) delete p.store[key]; else p.store[key] = v; p.win.storage.forEach(f => f({ key })); }; say('yl_size', 'large'); assert.equal(p.att['data-size'], 'large'); say('yl_size', 'nonsense'); assert.equal(p.att['data-size'], undefined); say('yl_rows', null); assert.equal(p.att['data-rows'], undefined);
  p.r('viewBoot()'); say('yl_size', 'large'); assert.equal(p.att['data-size'], undefined, 'someone else\'s copy is ignored'); p.r('setNav("/")'); say('yl_view_Test Staff', '{"size":"medium","menu":' + JSON.stringify({ groups: [], hidden: [] }) + '}'); assert.equal(p.att['data-size'], 'medium');
});
await T('the tour: the More step only with the standard menu, and a My view step', () => {
  const p = page(), more = () => p.r('TOUR.find(x => /No more More/.test(x.t)).w()'); assert.equal(more(), true); p.r('viewShow("/calls", false)'); assert.equal(more(), false); assert.ok(p.r('TOUR.some(x => x.s === "#viewBtn")')); assert.match(router, /\(!x\.w \|\| x\.w\(\)\) && tourVisible/);
});
await T('wiring: the page, the loader, the size rules (computers only) and the help', () => {
  const h = read('nex.html'); assert.match(h, /id="viewBtn"[^>]*data-view-open/); assert.match(h, /'pl-view',/);
  assert.match(h, /@media screen and \(min-width:761px\)\{\n  html\[data-size="small"\]\[data-size\] body\.nx\{zoom:\.7\}html\[data-size="medium"\]\[data-size\] body\.nx\{zoom:\.85\}html\[data-size="large"\]\[data-size\] body\.nx\{zoom:1\}/);
  assert.match(h, /html\[data-rows="compact"\]\[data-look="quiet"\]\[data-theme\^="pro"\] #slBody \.nx-table td\{height:40px;padding-top:4px/, 'the New look sizes list rows by padding, so compact has to change that');
  const f = read('pipeline/pl-help.js'); assert.ok(!f.includes('Press More in the tab bar')); assert.ok(f.includes('Press My view at the top of the page'));
});
console.log('\ntest-myview: all ' + n + ' tests passed');
