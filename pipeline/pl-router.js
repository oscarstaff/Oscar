'use strict';
/* pl-router.js · Yatra · router, tabs, press feedback and boot().
   One of the Yatra files loaded by nex.html (list and order: PL_FILES in the loader). All of them share one global scope. */
/* ---------- router ---------- */
const ROUTES = [];
function route(re, fn) { ROUTES.push({ re, fn }); }
let navToken = 0, lastRouteH = null, afters = [], viewWaits = [];
/* Keep your place in a long list. The scroll position of each page is remembered as you leave it, and put back when you come
   BACK to that page (the browser's Back or Forward, or a Back button on a record). Opening a page a new way starts at the top,
   as before. The browser's own restore is switched off so it cannot fight this one.
   How a step back is told apart from a step forward: every history entry is stamped with a number the first time it is drawn
   (history.state.nxi). An entry that already carries a number is one you have been on before, so it is Back or Forward and the
   place is put back. popstate is NOT used for this: Chrome fires it when the address hash changes forwards as well. */
try { if ('scrollRestoration' in history) history.scrollRestoration = 'manual'; } catch (e) {}
const SCROLLY = Object.create(null);
let SCROLL_KEYS = [], NAV_SEQ = 0, NAV_FIRST = 0;
function scrollRemember(h, y) {
  if (!h) return;
  if (SCROLLY[h] == null) { SCROLL_KEYS.push(h); if (SCROLL_KEYS.length > 24) delete SCROLLY[SCROLL_KEYS.shift()]; }
  SCROLLY[h] = y;
}
/* this history entry's number, and whether it is one we have drawn before. Stamping keeps anything else in history.state. */
function navMark() {
  const st = history.state, had = !!(st && typeof st.nxi === 'number');
  let i;
  if (had) i = st.nxi;
  else { i = ++NAV_SEQ; try { history.replaceState(Object.assign({}, st || {}, { nxi: i }), ''); } catch (e) {} if (!NAV_FIRST) NAV_FIRST = i; }
  if (i > NAV_SEQ) NAV_SEQ = i;
  return { i: i, seen: had };
}
/* tabs: Admin is only listed for Yatra admins. Task Manager is general tasks; the 1st, 2nd and 3rd lead follow-ups are on the Leads tab. */
const NAV = [['#/', 'Overview'], ['#/leads', 'Leads'], ['#/students', 'Students'], ['#/payments', 'Payments'], ['#/firstaid', 'Class'], ['#/placement', 'Placement'], ['#/tasks', 'Task Manager'], ['misc', 'More', 'menu'], ['#/admin', 'Admin', 'admin']];
/* the staff pages copied from Nexus sit together under the More button, in three labelled groups. A fourth word 'hub' = only hub admins see the page (its route checks too) */
const NAV_ICO = { '#/': 'home', '#/leads': 'user', '#/students': 'cap', '#/payments': 'cash', '#/firstaid': 'aid', '#/placement': 'pin', '#/tasks': 'list', '#/admin': 'admin' };
const MISC_ICO = { '#/quizzes': 'book', '#/documents': 'doc', '#/calls': 'phone', '#/logbooks': 'notebook', '#/teamreport': 'users', '#/convreport': 'trend', '#/sentemails': 'mail', '#/achievements': 'trophy' };
const MISC = [['#/calls', 'Calls', 'Work'], ['#/documents', 'Documents', 'Work'], ['#/logbooks', 'Logbook receipts', 'Work'], ['#/teamreport', 'Team report', 'Reports'], ['#/convreport', 'Conversion report', 'Reports', 'hub'], ['#/sentemails', 'Follow-up emails', 'Reports', 'hub'], ['#/quizzes', 'Quizzes', 'Staff'], ['#/achievements', 'Achievements', 'Staff']];
const miscPages = () => MISC.filter(x => x[3] !== 'hub' || ME.hub);
/* icon and title per section, so a loading page can show its real heading straight away */
const HEADS = { '/': ['home', 'Overview'], '/sentemails': ['mail', 'Follow-up emails'], '/cashemails': ['mail', 'Cash receipt emails'], '/leads': ['user', 'Leads'], '/students': ['cap', 'Students'], '/search': ['search', 'Search'], '/payments': ['cash', 'Payment queue'], '/firstaid': ['aid', 'Class'], '/visitors': ['aid', 'Class'], '/placement': ['pin', 'Placement'], '/tasks': ['list', 'Task Manager'], '/followups': ['list', 'Task Manager'], '/admin': ['admin', 'Lists and settings'], '/quizzes': ['book', 'Quizzes'], '/documents': ['doc', 'Documents'], '/calls': ['phone', 'Calls'], '/logbooks': ['notebook', 'Logbook receipts'], '/teamreport': ['users', 'Team report'], '/convreport': ['trend', 'Conversion report'], '/profile': ['user', 'Profile'], '/achievements': ['trophy', 'Team achievements'], '/staff': ['user', 'Profile'] };
function baseOf(h) { return '/' + ((h.split('/')[1] || '').split('?')[0]); }
function isRecord(h) { return /^\/students\/[0-9a-f-]{36}$/.test(h); }
/* after a page paints: name it for the browser tab and screen readers, and move keyboard focus to it when the page (not just its data) changed */
function tidyView(v) { v.querySelectorAll('th:not([scope])').forEach(th => th.setAttribute('scope', 'col')); lockViewOnly(v); lockPlacement(v); backWire(v); tabIcons(v); }
/* A Back button on a record page: it goes back the way the browser's Back does, so your place in the list comes back with it.
   Opened straight from a link, with nothing to go back to inside Yatra, it goes to the page named in data-fb instead. */
function backBar(fallback, label) {
  return '<div class="nx-crumbs"><button type="button" class="nx-btn quiet sm nx-back" data-fb="' + esc(fallback || '#/') + '">' + ico('back') + esc(label || 'Back') + '</button></div>';
}
function backWire(v) {
  (v || document).querySelectorAll('.nx-back').forEach(b => {
    b.onclick = () => { const st = history.state; if (st && typeof st.nxi === 'number' && st.nxi > NAV_FIRST && history.length > 1) history.back(); else go(b.dataset.fb || '#/'); };
  });
}
function pageArrived(h) {
  const hd = HEADS[baseOf(h)];
  document.title = (hd && !isRecord(h) ? hd[1] + ' · ' : '') + 'Yatra';
  if (lastRouteH !== null && lastRouteH.split('?')[0] !== h.split('?')[0]) { const v = $('#view'); if (v && !modalStack.length) { try { v.focus({ preventScroll: true }); } catch (e) {} } }
  lastRouteH = h;
}
function go(h) { if (location.hash === h) render(); else location.hash = h; }
/* Open a page in a new tab without losing the sign-in. Yatra keeps the sign-in in this tab's own session storage, and a tab opened with
   Ctrl/Cmd+click or the middle button starts with none of it. window.open from the page hands the new tab a copy, so those clicks
   are opened this way instead. The new tab cannot reach this one (opener cleared). The copy holds only the access token: an own sign-in keeps its one
   refresh token in localStorage (nx_yt_rt), so two tabs never hold separate ones. Right-click, Open in new tab cannot be caught: after an own sign-in
   that tab finds the stored session and carries on by itself (pl-signin.js). */
function openInTab(a) {
  try { const w = window.open(new URL(a.getAttribute('href'), location.href).href, '_blank'); if (w) w.opener = null; return !!w; } catch (e) { return false; }
}
(function () {
  const link = e => { const a = e.target && e.target.closest && e.target.closest('a[href^="#/"]'); return a && !a.target ? a : null; };
  document.addEventListener('click', e => { if (e.button === 0 && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) { const a = link(e); if (a && openInTab(a)) e.preventDefault(); } });
  document.addEventListener('auxclick', e => { if (e.button === 1) { const a = link(e); if (a && openInTab(a)) e.preventDefault(); } });
})();
/* Draws the menu from navMenu(), which asks viewMenu() (pl-view.js: this person's own order, groups and hidden pages; the standard menu when they have not changed it).
   Runs once at the start and again after each change in My view. The highlight, the Payments dot and an open Hidden pages list are put back. */
let NAV_CUR = null, NAV_HIDOPEN = false;
/* My view is an extra: whatever goes wrong in it, or if its file did not load, the menu falls back to the standard one. The menu is only ever read through these. */
function navStd() {
  const more = [];
  miscPages().forEach(x => { let g = more.find(y => y.name === x[2]); if (!g) more.push(g = { name: x[2], items: [] }); g.items.push({ k: x[0].slice(1), label: x[1], ico: MISC_ICO[x[0]] || 'list' }); });
  return { top: { name: '', head: false, items: NAV.filter(n => !n[2] && n[0] !== '#/').map(n => ({ k: n[0].slice(1), label: n[1], ico: NAV_ICO[n[0]] || 'list' })) }, more, hidden: [] };
}
function navMenu() {
  try { const M = viewMenu(), ok = a => Array.isArray(a) && a.every(x => x && x.k && x.label); if (ok(M.top.items) && ok(M.hidden) && M.more.every(g => ok(g.items))) return M; } catch (e) {}
  return navStd();
}
function navIsHid(k) { return navMenu().hidden.some(x => x.k === k); }
function navIsStd() { try { return viewIsStd(); } catch (e) { return true; } }
/* run one step of My view; a failure is noted in the console and Yatra goes on. Returns whether it worked. */
function navTry(fn) { try { fn(); return true; } catch (e) { try { console.warn('[my view] skipped', e); } catch (x) {} return false; } }
/* boot(): this person's own view. If it cannot be applied they get the standard size and menu for this visit; what they saved is left as it is. */
function navViewBoot() {
  if (navTry(() => viewBoot())) return;
  try { ['data-size', 'data-rows'].forEach(a => document.documentElement.removeAttribute(a)); VW.d = {}; } catch (e) {}
}
function navBuild() {
  const nav = $('#nav'); if (!nav) return;
  miscClose();
  /* Labels sit in their own span so the folded sidebar (New look) can hide them and keep the icons. The sidebar's head (Yatra and the fold button)
     and the More pages listed inline under their group names are built here too. */
  const lbl = t => '<span class="nx-navlbl">' + esc(t) + '</span>', M = navMenu();
  const link = (x, cls) => '<a' + (cls ? ' class="' + cls + '"' : '') + ' href="#' + x.k + '" data-k="' + x.k + '" title="' + esc(x.label) + '">' + ico(x.ico) + lbl(x.label) + '</a>';
  const head = g => '<span class="nx-navgrp" role="presentation">' + esc(g.name) + '</span>';
  nav.innerHTML = '<div class="nx-navhead"><a class="nx-navbrand" href="#/" aria-label="Yatra home"><span class="nx-navmark" aria-hidden="true"><svg viewBox="0 0 512 512" aria-hidden="true"><rect width="512" height="512" fill="#121214"/><path d="M424 956C379 922 323 892 265 853C210 815 155 767 119 707C82 644 69 569 83 506C98 443 135 395 174 366C212 337 249 325 277 316C305 308 325 303 339 297C354 290 363 284 368 277C374 270 376 262 375 254C374 247 369 239 362 233C355 226 345 220 334 213C323 206 311 197 302 186C293 175 289 160 289 147C290 135 296 124 303 117C310 110 318 106 324 104L336 128C332 131 328 134 327 137C325 140 325 144 327 147C328 150 330 153 335 156C340 159 346 162 356 165C366 168 380 171 396 179C412 187 430 200 443 221C456 244 461 275 453 305C446 336 425 364 401 385C378 405 352 419 330 433C307 448 288 463 276 480C265 497 261 515 265 532C269 549 279 565 298 580C317 595 345 609 388 623C432 637 493 651 570 681Z" fill="#d7142f"/><circle cx="346" cy="110" r="36" fill="#fff"/><rect x="2" y="2" width="508" height="508" rx="114" fill="none" stroke="#2b2b30" stroke-width="4"/></svg></span>' + lbl('Yatra') + '</a><button type="button" class="nx-navfold" id="navFold" aria-controls="nav" aria-expanded="true" aria-label="Collapse menu" title="Collapse menu">' + ico('panel') + '</button></div>' +
    link({ k: '/', label: 'Overview', ico: NAV_ICO['#/'] }) + (M.top.head && M.top.items.length ? head(M.top) : '') + M.top.items.map(x => link(x)).join('') +
    (M.more.length || M.hidden.length ? '<button type="button" class="nx-navbtn" id="navMisc" aria-haspopup="menu" aria-expanded="false" aria-controls="miscMenu">' + ico('grid') + lbl('More') + ico('chev') + '</button>' : '') +
    M.more.map(g => head(g) + g.items.map(x => link(x, 'nx-navx')).join('')).join('') +
    (ME.admin ? link({ k: '/admin', label: 'Admin', ico: NAV_ICO['#/admin'] }) : '') +
    (M.hidden.length ? '<button type="button" class="nx-navhid" id="navHid" aria-expanded="false" aria-controls="navHidList" title="Hidden pages">' + ico('eye') + lbl('Hidden pages (' + M.hidden.length + ')') + ico('chev') + '</button><div class="nx-navhidl" id="navHidList" hidden>' + M.hidden.map(x => link(x, 'nx-navx')).join('') + '</div>' : '') +
    '<button type="button" class="nx-navview" id="navView" data-view-open aria-haspopup="dialog" title="My view">' + ico('sliders') + lbl('My view') + '</button>' +
    '<button type="button" class="nx-navtour" id="navTour" title="Take the tour">' + ico('help') + lbl('Take the tour') + '</button>';
  navSideInit(nav);
  const tb = $('#navTour', nav); if (tb) tb.onclick = () => { navDrawer(false); tourStart(); };
  const hb = $('#navHid', nav); if (hb) hb.onclick = () => navHidShow(!NAV_HIDOPEN, true);
  miscInit();
  nav.dataset.built = '1';
  if (NAV_CUR !== null) { navPaint(NAV_CUR); if (navIsHid(NAV_CUR)) NAV_HIDOPEN = true; }
  navHidShow(NAV_HIDOPEN);
  NAVT.at = 0; navDotPaint();   /* the last known answer goes on the new buttons now; the next page change asks again */
}
/* the closed "Hidden pages (n)" list at the foot of the side menu */
function navHidShow(on, ease) {   /* ease: the person pressed it, so it opens and closes with a height ease; a page change just sets it */
  const b = $('#navHid'), l = $('#navHidList'); NAV_HIDOPEN = !!on && !!b; if (!b || !l) return;
  hidToggle(l, !!on, ease); b.setAttribute('aria-expanded', String(!!on));
}
function navPaint(cur) {
  const nav = $('#nav'); if (!nav) return;
  $$('a', nav).forEach(a => { if (a.dataset.k === cur) { if (a.getAttribute('aria-current') !== 'page') a.setAttribute('aria-current', 'page'); } else a.removeAttribute('aria-current'); });
  const mb = $('#navMisc'); if (mb) { const M = navMenu(), on = navIsHid(cur) || M.more.some(g => g.items.some(x => x.k === cur)); if (on) { if (!mb.classList.contains('on')) mb.classList.add('on'); } else mb.classList.remove('on'); }
}
/* The tab bar is built once (and again when My view changes the menu); otherwise only the highlight moves, so it never flickers between pages.
   setNav('!/leads') forces a tab; a person's record keeps the Leads or Students tab it was opened from until the record says which it is. */
function setNav(h) {
  const nav = $('#nav'); if (!nav) return;
  if (!nav.dataset.built) navBuild();
  let cur;
  if (h[0] === '!') cur = h.slice(1);
  else if (isRecord(h)) { const on = $('a[aria-current="page"]', nav); cur = on && (on.dataset.k === '/leads' || on.dataset.k === '/students') ? on.dataset.k : ''; }
  else cur = baseOf(h);
  navTransferDot();
  navPaint(cur);
  if (cur !== NAV_CUR) { NAV_CUR = cur; navHidShow(navIsHid(cur)); }   /* a hidden page opens the Hidden pages list; any other page closes it. A redraw of the same page leaves it as it is. */
  miscClose();
}
/* Admins: a small dot on the Payments tab while a request to move a payment to another student waits for them (the number is on Payments > To check, and on the Overview).
   Asked at most once a minute, and only once payment-transfer-*.sql is in, so before that nothing changes and nothing is asked. A failed ask changes nothing on screen. */
const NAVT = { at: 0, n: 0 };   /* n: the last count, so a rebuilt menu shows the dot at once */
async function navTransferDot() {
  if (!canDecideTransfer() || Date.now() - NAVT.at < 60000) return;
  NAVT.at = Date.now();
  try {
    if (!(await payTransferReady())) return;
    NAVT.n = await payTransferCount(); navDotPaint();
  } catch (e) { NAVT.at = 0; }
}
function navDotHtml() { return '<span class="nx-navdot"><span class="nx-sr">, ' + NAVT.n + (NAVT.n === 1 ? ' payment transfer waits' : ' payment transfers wait') + ' for you</span></span>'; }   /* the words a screen reader says after "Payments" */
/* on Payments, and on the button Payments sits behind when it is a hidden page under More */
function navDotPaint() {
  const nav = $('#nav'); if (!nav) return;
  $$('.nx-navdot', nav).forEach(d => d.remove());
  if (!NAVT.n) return;
  const a = $('a[data-k="/payments"]', nav), hid = navIsHid('/payments'), hb = $('#navHid', nav), mb = $('#navMisc', nav);
  if (a) a.insertAdjacentHTML('beforeend', navDotHtml());
  if (hid && hb) hb.lastElementChild.insertAdjacentHTML('beforebegin', navDotHtml());
  if (mb && (hid || (a && a.classList.contains('nx-navx')))) mb.lastElementChild.insertAdjacentHTML('beforebegin', navDotHtml());
}
/* ---------- New look sidebar (html[data-look="quiet"], set by theme.js) ----------
   Fold button: the sidebar folds to icons only and back; the choice is kept in this browser. On a phone the sidebar is a drawer opened from the
   menu button in the top bar; it closes on a pick, on Escape, on a tap outside it and when the window widens. Nothing here runs a database call. */
function navDrawer(open, refocus) {
  const r = document.documentElement, b = $('#navOpen');
  if (open) r.setAttribute('data-navopen', ''); else r.removeAttribute('data-navopen');
  if (b) { b.setAttribute('aria-expanded', String(!!open)); b.setAttribute('aria-label', open ? 'Close menu' : 'Open menu'); if (!open && refocus) b.focus(); }
  if (open) { const f = $('#nav a[aria-current="page"]') || $('#nav a'); if (f) try { f.focus({ preventScroll: true }); } catch (e) {} }
}
function navFoldSync() {
  const f = $('#navFold'), folded = document.documentElement.getAttribute('data-nav') === 'folded'; if (!f) return;
  f.setAttribute('aria-expanded', String(!folded)); const t = folded ? 'Expand menu' : 'Collapse menu'; f.setAttribute('aria-label', t); f.title = t;
}
function navSideInit(nav) {
  const f = $('#navFold', nav);
  if (f) f.onclick = () => { const folded = document.documentElement.getAttribute('data-nav') === 'folded'; if (window.ylLook) window.ylLook.fold(!folded); navFoldSync(); };
  navFoldSync();
  const b = $('#navOpen');
  if (b && !b.dataset.bound) {
    b.dataset.bound = '1';
    b.addEventListener('click', () => navDrawer(!document.documentElement.hasAttribute('data-navopen')));
    nav.addEventListener('click', e => { if (e.target.closest('a')) navDrawer(false); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.documentElement.hasAttribute('data-navopen')) { e.preventDefault(); navDrawer(false, true); } });
    document.addEventListener('pointerdown', e => { if (document.documentElement.hasAttribute('data-navopen') && !nav.contains(e.target) && !b.contains(e.target)) navDrawer(false); });
    window.addEventListener('resize', () => { if (window.innerWidth > 760 && document.documentElement.hasAttribute('data-navopen')) navDrawer(false); });
  }
}
/* Icons on the page tabs (record tabs and the segmented tab rows on Payments, Placement, the lists and Class). They carry class nx-tabico,
   kept apart from the words. Runs after every paint; a tab that already has one is left alone. */
const TAB_ICO = {
  details: 'lines', money: 'cash', placement: 'pin', activity: 'pulse',
  all: 'list', drafts: 'edit', processed: 'check', verify: 'shield', cash: 'receipt', unmatched: 'question', transfers: 'refresh', autoreview: 'eye',
  ready: 'check', batches: 'layers', requests: 'inbox', placements: 'building', hold: 'hold', facilities: 'building', blacklist: 'ban',
  new: 'plus', waiting: 'hourglass', decided: 'check'
};
function tabIcons(v) {
  (v || document).querySelectorAll('.nx-tab[data-tab], #pySeg button, #pySub button, #pyTsub button, #plSeg button').forEach(b => {
    if (b.querySelector('.nx-tabico')) return;
    const k = b.dataset.tab || b.dataset.v || b.dataset.sub || b.dataset.ts, n = TAB_ICO[k]; if (!n) return;
    b.insertAdjacentHTML('afterbegin', ico(n).replace('class="nx-ico"', 'class="nx-ico nx-tabico"'));
  });
}
/* Coloured initials: each avatar gets one of nine colours from its letters, so the same person always has the same colour.
   The colour is --av. Also catches tab rows drawn after the first paint. */
const AV_C = ['indigo', 'blue', 'violet', 'green', 'red', 'amber', 'teal', 'pink', 'slate'];
function avColour(root) {
  (root || document).querySelectorAll('.nx-avatar:not([data-av]),.nx-cava:not([data-av])').forEach(a => {
    const t = (a.textContent || '').trim(); let h = 0; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) >>> 0;
    a.dataset.av = AV_C[h % AV_C.length]; a.style.setProperty('--av', 'var(--q-' + a.dataset.av + ')');
  });
}
(function () {
  let q = false;
  const run = () => { q = false; const v = document.getElementById('view'); if (v) { avColour(v); tabIcons(v); } };
  /* watches what holds #view, not #view itself: every page change puts a new #view in its place, and a watch on the old one sees nothing after the first page */
  const start = () => { const v = (document.getElementById('view') || {}).parentNode; if (!v || v.dataset.avw) return; v.dataset.avw = '1'; new MutationObserver(() => { if (!q) { q = true; requestAnimationFrame(run); } }).observe(v, { childList: true, subtree: true }); run(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
/* ---------- New look tour (20 Dec 2026) ----------
   A short spotlight walk through Yatra, like the Nexus tour: the page dims, a ring lights one part, and a card says what it is.
   Shown once per person in each browser (kept in localStorage, nothing is saved to the database), and again from
   "Take the tour" at the foot of the side menu. Steps whose part is not on screen (a phone, a hidden button) are skipped. Escape or Skip ends it. */
const TOUR = [
  { t: 'Welcome to Yatra', b: 'Here is a quick look around. It takes under a minute.' },
  { s: '#nav', t: 'Your menu is on the left', b: 'Every page is here, each with its own colour. The highlight shows where you are.' },
  { s: '#navOpen', t: 'Your menu', b: 'Tap here to open the menu with every page. Tap a page, or outside the menu, to close it.' },
  { s: '#navFold', t: 'Make room', b: 'Shrink the menu to icons only, and open it again here. Yatra remembers your choice.' },
  { s: '#nav a[data-k="/leads"]', t: 'Leads', b: 'Everyone who has paid under $200. Follow-ups due show at the top of the list.' },
  { s: '#nav a[data-k="/students"]', t: 'Students', b: 'Everyone who has paid $200 or more. Open a name for their record, with details on the right.' },
  { s: '#nav .nx-navgrp', w: () => navIsStd(), t: 'More pages', b: 'Calls, Documents, Logbook receipts, the reports, Quizzes and Achievements are listed here.' },
  { s: '#gSearchIn', t: 'Search everyone', b: 'Type a name, email or phone number to find any lead or student.' },
  { s: '#rfBtn', t: 'Refresh', b: 'Fetches the latest for this page. Yatra also updates by itself when someone else makes a change.' },
  { s: '.nx-theme', t: 'Appearance', b: 'Switch between light and dark here.' },
  { s: '#viewBtn', t: 'My view', b: 'Set your own page size, row spacing, menu order and the page Yatra opens on. It is saved for you on this device.' },
  { s: '#navTour', t: 'See this again', b: 'Take the tour again from here any time.' },
  { t: 'You are all set', b: 'Explore at your own pace. If something looks wrong, tell Sanny.', last: true }
];
const TOUR_ST = { i: 0, list: [], el: null, keys: null };
function tourKey() { return 'yl_tour_done_' + (ME.name || 'me'); }
function tourVisible(sel) { if (!sel) return true; const e = document.querySelector(sel); if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight; }
function tourMaybe() {
  try { if (localStorage.getItem(tourKey()) === '1') return; } catch (e) { return; }
  const blocked = () => (typeof modalStack !== 'undefined' && modalStack.length) || document.querySelector('.lockov:not([hidden]), #hrsLock:not([hidden])') || $('#app').hidden;
  if (blocked()) { setTimeout(tourMaybe, 4000); return; }
  tourStart();
}
function tourStart() {
  if (TOUR_ST.el) return;
  TOUR_ST.list = TOUR.filter(x => (!x.w || x.w()) && tourVisible(x.s)); TOUR_ST.i = 0;
  if (!TOUR_ST.list.length) return;
  const el = TOUR_ST.el = document.createElement('div');
  el.className = 'nx-tour'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'tourT');
  el.innerHTML = '<div class="nx-tour-dim"></div><div class="nx-tour-ring" aria-hidden="true"></div><div class="nx-tour-card"><div class="nx-tour-top"><span class="nx-tour-k" id="tourK"></span><button type="button" class="nx-tour-x" id="tourSkip">Skip tour</button></div>' +
    '<h2 class="nx-tour-t" id="tourT" tabindex="-1"></h2><p class="nx-tour-b" id="tourB"></p><div class="nx-tour-foot"><span class="nx-tour-dots" id="tourDots" aria-hidden="true"></span><span class="nx-tour-btns"><button type="button" class="nx-btn sm" id="tourBack">Back</button><button type="button" class="nx-btn sm primary" id="tourNext">Next</button></span></div></div>';
  document.body.appendChild(el);
  $('#tourSkip', el).onclick = () => tourEnd();
  $('#tourBack', el).onclick = () => { if (TOUR_ST.i > 0) { TOUR_ST.i--; tourShow(); } };
  $('#tourNext', el).onclick = () => { if (TOUR_ST.i < TOUR_ST.list.length - 1) { TOUR_ST.i++; tourShow(); } else tourEnd(); };
  TOUR_ST.keys = e => { if (e.key === 'Escape') { e.preventDefault(); tourEnd(); } else if (e.key === 'ArrowRight') $('#tourNext', el).click(); else if (e.key === 'ArrowLeft') $('#tourBack', el).click(); };
  document.addEventListener('keydown', TOUR_ST.keys, true);
  window.addEventListener('resize', tourPlace); window.addEventListener('scroll', tourPlace, true);
  requestAnimationFrame(() => el.classList.add('on'));
  tourShow();
}
function tourShow() {
  const el = TOUR_ST.el, st = TOUR_ST.list[TOUR_ST.i]; if (!el || !st) return;
  $('#tourK', el).textContent = TOUR_ST.i === 0 ? 'Welcome' : st.last ? 'All done' : 'Step ' + TOUR_ST.i + ' of ' + (TOUR_ST.list.length - 2);
  $('#tourT', el).textContent = st.t; $('#tourB', el).textContent = st.b;
  $('#tourDots', el).innerHTML = TOUR_ST.list.map((_, i) => '<i class="' + (i === TOUR_ST.i ? 'on' : '') + '"></i>').join('');
  $('#tourBack', el).hidden = TOUR_ST.i === 0;
  $('#tourNext', el).textContent = st.last ? 'Finish' : TOUR_ST.i === 0 ? 'Show me' : 'Next';
  const card = $('.nx-tour-card', el); card.classList.remove('nx-tour-in'); void card.offsetWidth; card.classList.add('nx-tour-in');
  tourPlace();
  try { $('#tourNext', el).focus({ preventScroll: true }); } catch (e) {}
}
function tourPlace() {
  const el = TOUR_ST.el; if (!el) return;
  const st = TOUR_ST.list[TOUR_ST.i], ring = $('.nx-tour-ring', el), card = $('.nx-tour-card', el), z = bodyZoom();
  const vw = innerWidth / z, vh = innerHeight / z;
  const t = st && st.s ? document.querySelector(st.s) : null;
  if (!t) { el.classList.remove('lit'); card.style.left = Math.max(12, (vw - card.offsetWidth) / 2) + 'px'; card.style.top = Math.max(12, (vh - card.offsetHeight) / 2) + 'px'; return; }
  const r0 = t.getBoundingClientRect(), pad = 6;
  let x = r0.left / z - pad, y = r0.top / z - pad, w = r0.width / z + pad * 2, h = r0.height / z + pad * 2;
  if (h > vh - 24) { y = 12; h = vh - 24; }   /* the whole side menu: keep the ring on screen */
  el.classList.add('lit');
  ring.style.transform = 'translate(' + x + 'px,' + y + 'px)'; ring.style.width = w + 'px'; ring.style.height = h + 'px';
  const cw = card.offsetWidth, ch = card.offsetHeight, gap = 14;
  let cx, cy;
  if (x + w + gap + cw <= vw - 12) { cx = x + w + gap; cy = Math.min(Math.max(12, y), vh - ch - 12); }   /* beside it on the right (the menu) */
  else if (y + h + gap + ch <= vh - 12) { cx = Math.min(Math.max(12, x + w / 2 - cw / 2), vw - cw - 12); cy = y + h + gap; }   /* below */
  else { cx = Math.min(Math.max(12, x + w / 2 - cw / 2), vw - cw - 12); cy = Math.max(12, y - gap - ch); }   /* above */
  card.style.left = cx + 'px'; card.style.top = cy + 'px';
}
function tourEnd() {
  const el = TOUR_ST.el; if (!el) return; TOUR_ST.el = null;
  try { localStorage.setItem(tourKey(), '1'); } catch (e) {}
  document.removeEventListener('keydown', TOUR_ST.keys, true); window.removeEventListener('resize', tourPlace); window.removeEventListener('scroll', tourPlace, true);
  el.classList.remove('on'); setTimeout(() => el.remove(), motionReduced() ? 0 : 220);
}
/* The screen's height in the page's own pixels (--q-vh). With the page zoom (My view > Size; 85% by itself), 100vh inside the page is smaller than the screen,
   so boxes that should fill the screen (the New call form, dialogs, Nexi) use this instead. Kept up to date on resize. */
(function () {
  const set = () => { try { document.documentElement.style.setProperty('--q-vh', Math.round(innerHeight / bodyZoom()) + 'px'); } catch (e) {} };
  window.addEventListener('resize', set);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', set); else set();
  new MutationObserver(set).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-size'] });
})();
/* More menu (was Misc). It is fixed to the page (not inside the scrolling tab bar, which would clip it) and opens from the button it belongs to. */
function miscClose(refocus) {
  const m = $('#miscMenu'), b = $('#navMisc'); if (!m || m.hidden) return;
  m.hidden = true; if (b) { b.setAttribute('aria-expanded', 'false'); if (refocus) b.focus(); }
}
function miscItems() { return $$('a,button', $('#miscMenu')).filter(x => !x.closest('[hidden]') && !(x.parentElement || {}).inert); }
function miscOpen(focusLast) {
  const b = $('#navMisc'), m = $('#miscMenu'); if (!b || !m) return;
  const cur = baseOf(location.hash.replace(/^#/, '') || '/'), M = navMenu(), hidOn = navIsHid(cur);
  const item = x => '<a role="menuitem" tabindex="-1" href="#' + x.k + '"' + (x.k === cur ? ' aria-current="page"' : '') + '>' + ico(x.ico) + esc(x.label) + (x.k === '/payments' && NAVT.n ? navDotHtml() : '') + '</a>';
  m.innerHTML = M.more.map(g => '<div class="nx-menu-h" role="presentation">' + esc(g.name) + '</div>' + g.items.map(item).join('')).join('') +
    (M.hidden.length ? '<button type="button" role="menuitem" tabindex="-1" class="nx-menu-hid" aria-expanded="' + hidOn + '">' + ico('eye') + '<span>Hidden pages (' + M.hidden.length + ')</span>' + (navIsHid('/payments') && NAVT.n ? navDotHtml() : '') + ico('chev') + '</button><div class="nx-menu-hidl" role="presentation"' + (hidOn ? '' : ' hidden') + '>' + M.hidden.map(item).join('') + '</div>' : '');
  const r = b.getBoundingClientRect(), z = bodyZoom(), top = Math.round(r.bottom / z + 4);
  m.hidden = false; m.style.top = top + 'px'; m.style.maxHeight = Math.round(window.innerHeight / z - top - 8) + 'px';
  m.style.left = Math.round(Math.max(8, Math.min(r.left / z, (document.documentElement.clientWidth || window.innerWidth) / z - m.offsetWidth - 8))) + 'px';
  b.setAttribute('aria-expanded', 'true');
  const it = miscItems(); if (it.length) it[focusLast ? it.length - 1 : 0].focus({ preventScroll: true });
}
/* The button is new after every navBuild(), so it is wired each time; the menu box and the page listeners are made once and look the button up. */
function miscInit() {
  const b = $('#navMisc');
  if (b && !b.dataset.bound) {
    b.dataset.bound = '1';
    b.addEventListener('click', () => { const m = $('#miscMenu'); if (m && m.hidden) miscOpen(); else miscClose(true); });
    b.addEventListener('keydown', e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); miscOpen(e.key === 'ArrowUp'); } });
  }
  if ($('#miscMenu')) return;
  const m = document.createElement('div'); m.id = 'miscMenu'; m.className = 'nx-menu nx-noprint'; m.setAttribute('role', 'menu'); m.setAttribute('aria-label', 'More'); m.hidden = true; document.body.appendChild(m);
  m.addEventListener('keydown', e => {
    const it = miscItems(), i = it.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); it[(i + 1) % it.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); it[(i - 1 + it.length) % it.length].focus(); }
    else if (e.key === 'Home') { e.preventDefault(); it[0].focus(); }
    else if (e.key === 'End') { e.preventDefault(); it[it.length - 1].focus(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); miscClose(true); }
    else if (e.key === 'Tab') miscClose();
  });
  m.addEventListener('click', e => {
    if (e.target.closest('a')) return miscClose();
    const h = e.target.closest('.nx-menu-hid'); if (h) { const on = h.getAttribute('aria-expanded') !== 'true'; hidToggle($('.nx-menu-hidl', m), on, true); h.setAttribute('aria-expanded', String(on)); }
  });
  document.addEventListener('pointerdown', e => { const nb = $('#navMisc'); if (!m.hidden && !m.contains(e.target) && !(nb && nb.contains(e.target))) miscClose(); });
  window.addEventListener('resize', () => miscClose());
  window.addEventListener('scroll', () => miscClose(), { passive: true });
}
/* placeholder shaped like the page that is coming: real heading, then rows */
function skelRows(n) { return Array.from({ length: n }, (_, i) => '<div class="nx-skrow"><div class="nx-skel" style="width:' + [34, 52, 41, 60, 38, 47, 55, 36][i % 8] + '%"></div></div>').join(''); }
function skeleton(h) {
  if (isRecord(h) || baseOf(h) === '/staff') return '<div class="nx-skel" style="width:160px;height:12px"></div><div class="nx-card"><div class="nx-hl"><span class="nx-avatar"></span><div style="flex:1"><div class="nx-skel" style="width:90px"></div><div class="nx-skel" style="width:260px;height:28px;margin-top:10px"></div></div></div></div><div class="nx-card">' + skelRows(6) + '</div>';
  const base = baseOf(h), hd = HEADS[base];
  const title = base === '/' ? 'Welcome back, ' + ((ME.name || '').split(' ')[0] || '') : hd ? hd[1] : '';
  return (hd ? pageHead(hd[0], ' ', title, '') : '') + '<div class="nx-card"><div class="nx-toolbar" style="border-top:0"><div class="nx-skel" style="width:240px;height:28px"></div></div>' + skelRows(8) + '</div>';
}
/* a page registers the data it is still fetching; the page is only shown once that has arrived, so it appears whole instead of piece by piece */
function viewWait(p) { if (p && p.then) viewWaits.push(Promise.resolve(p).catch(() => {})); return p; }
/* while a list reloads (filter, next page) keep the old rows in place instead of collapsing the table. They only dim if the reload
   takes longer than 150ms, and the body keeps its old height until the new rows arrive so the footer does not jump. */
function holdBody(el) {
  if (!el) return;
  if (el.children.length && !el.querySelector('.nx-skrow')) {
    if (!window.MutationObserver) return;
    el.style.minHeight = el.offsetHeight + 'px';
    const t = setTimeout(() => el.classList.add('nx-reloading'), 150);
    const release = () => { clearTimeout(t); clearTimeout(guard); el.classList.remove('nx-reloading'); el.style.minHeight = ''; mo.disconnect(); };
    const mo = new MutationObserver(release);
    const guard = setTimeout(release, 10000);   /* if the caller never writes to the body, do not leave it dimmed and pinned */
    mo.observe(el, { childList: true });
  } else el.innerHTML = skelRows(6);
}
let firstPaint = true;
const SK_MIN = 450;   /* ms a placeholder stays once it has appeared */
/* The page redraw that follows a save. Modals wait for it (see openModal), so the screen changes once, behind the closing window,
   instead of showing the old text for half a second and then swapping to the new. */
let RENDER_P = Promise.resolve();
function render() { const p = renderNow(), tok = navToken; RENDER_P = p.catch(() => {}); p.then(() => { if (tok === navToken) rfStamp(); }, () => {}); return p; }
async function renderNow() {
  if (HRS.locked) { HRS.stale = true; return; }   /* the opening-hours lock screen is up: the page stays frozen and is drawn again when it lifts (pl-lock.js) */
  const h = location.hash.replace(/^#/, '') || '/';
  const tok = ++navToken; lvFresh(LV.bg);
  const r = ROUTES.find(x => x.re.test(h));
  if (!r) return go('#/');
  const m = h.match(r.re), same = lastRouteH === h, sk = $('#viewSkel');
  const nav = navMark(), back = nav.seen;   /* seen: this history entry has been drawn before, so it is a step back or forward */
  if (!same && lastRouteH) scrollRemember(lastRouteH, window.scrollY);   /* the old page is still the one on screen */
  document.body.classList.add('nx-busy'); document.body.classList.toggle('nx-quiet', same && LV.bg); setNav(h);   /* nx-quiet: a live update, so no loading cursor and no line at the top */
  /* the page you are on stays put for a moment; only a slow load swaps to the placeholder. A refresh of the same page never does. */
  let skShown = false, skAt = 0, fin = false;   /* fin: this render is over, so a placeholder that was still waiting its 110ms must not appear */
  const skT = same ? 0 : setTimeout(() => {
    if (tok !== navToken) return;
    const cur = $$('main.nx-main').filter(el => el !== sk && !el.hidden);
    const show = () => { if (tok !== navToken || fin) { cur.forEach(el => el.classList.remove('nx-leaving')); return; } skShown = true; skAt = Date.now(); sk.innerHTML = skeleton(h); sk.hidden = false; cur.forEach(el => { el.hidden = true; el.classList.remove('nx-leaving'); }); window.scrollTo(0, 0); };
    if (cur.length && !firstPaint) { cur.forEach(el => el.classList.add('nx-leaving')); setTimeout(show, 150); } else show();
  }, firstPaint ? 0 : 350);
  const done = () => { fin = true; clearTimeout(skT); sk.hidden = true; sk.innerHTML = ''; document.body.classList.remove('nx-busy', 'nx-quiet'); firstPaint = false; };
  try {
    await loadRef();
    afters = []; viewWaits = [];
    const html = await r.fn(m, tok);
    if (tok !== navToken) return;
    if (html == null) { done(); const cur = $('#viewOld') || $('#view'); if (cur) cur.hidden = false; return; }
    /* build the new page off screen, in front of the old one in the document so its ids win, and swap when its first data is in */
    const old = $('#view');
    const nv = document.createElement('main'); nv.className = 'nx-main'; nv.tabIndex = -1; nv.hidden = true; nv.innerHTML = html;
    old.id = 'viewOld'; nv.id = 'view'; old.parentNode.insertBefore(nv, old);
    tidyView(nv);
    const fs = afters; afters = [];
    fs.forEach(f => { try { f(); } catch (e) { console.warn('after', e); } });
    const ws = viewWaits; viewWaits = [];
    if (ws.length) await Promise.race([Promise.all(ws), new Promise(res => setTimeout(res, 4000))]);
    /* a placeholder that has appeared stays for at least SK_MIN, so it reads as the page getting ready and not as a flash */
    if (skShown && !fin) { const left = SK_MIN - (Date.now() - skAt); if (left > 0) await new Promise(res => setTimeout(res, left)); }
    if (tok !== navToken) { old.classList.remove('nx-leaving'); nv.remove(); if (!$('#view')) { const o = $('#viewOld'); if (o) o.id = 'view'; } return; }
    const y = same ? window.scrollY : (back && SCROLLY[h] != null ? SCROLLY[h] : 0);
    done();
    $$('main.nx-main').forEach(el => { if (el !== nv && el !== sk) el.remove(); });
    nv.hidden = false; if (!same) { nv.classList.add('nx-enter'); if (skShown) nv.classList.add('nx-enter-sk'); }
    try { motionInit(); } catch (e) {}
    window.scrollTo(0, y); pageArrived(h);
  } catch (e) {
    if (tok !== navToken || e.message === 'session') return;
    done();
    $$('main.nx-main').forEach((el, i) => { if (el !== sk && el.id !== 'view') el.remove(); });
    const v = $('#view'); v.hidden = false;
    v.innerHTML = '<div class="nx-card"><div class="nx-empty" role="alert"><b>Could not load this page</b>' + esc(e.message) + '<div style="margin-top:14px"><button class="nx-btn" id="retryLoad">Try again</button></div></div></div>';
    const rb = $('#retryLoad', v); if (rb) rb.onclick = () => { lastRouteH = null; render(); };
  }
}
function afterRender(fn) { afters.push(fn); }
function pageHead(icon, eyebrow, title, actions) {
  return '<div class="nx-card nx-pagehead"><div class="nx-objico" data-i="' + esc(icon) + '">' + ico(icon) + '</div><div><div class="nx-eyebrow">' + esc(eyebrow) + '</div><h1 class="nx-title">' + esc(title) + '</h1></div><div class="nx-grow"></div><div class="nx-btnrow">' + (actions || '') + '</div></div>';
}
function empty(t, s, act) { return '<div class="nx-empty"><b>' + esc(t) + '</b>' + esc(s || '') + (act ? '<div class="nx-empty-act">' + act + '</div>' : '') + '</div>'; }

/* ---------- Refresh button (top bar) ----------
   Like PowerChart: one Refresh button in the top bar for every page, next to a quiet "Updated 3 min ago". It re-runs the page you are on
   (render(), same as a live update, so the scroll position stays and no placeholder flashes). The time resets after every finished render,
   live or by hand; a render that ended on "Could not load this page" does not count. While a dialog is open the whole app is inert, so the
   button cannot be pressed then; if the page itself has typing that is not saved yet, it asks first. */
const RF = { at: 0, busy: false, tick: null };
function rfAgo() {
  if (!RF.at) return 'Loading…';
  const s = (Date.now() - RF.at) / 1000;
  if (s < 45) return 'Updated just now';
  if (s < 3600) return 'Updated ' + Math.max(1, Math.round(s / 60)) + ' min ago';
  return 'Updated at ' + new Date(RF.at).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' });
}
function rfPaint() { const t = $('#rfTime'); if (t && !RF.busy) { const s = rfAgo(); if (t.textContent !== s) t.textContent = s; } }
function rfStamp() {
  const v = $('#view'); if (v && $('#retryLoad', v)) return;   /* the page could not load: the time stays at the last good one */
  RF.at = Date.now(); rfPaint();
}
/* typing on the page itself that a refresh would wipe (filters and searches are kept by the page, so they do not count) */
function rfDirty() {
  const v = $('#view'); if (!v) return false;
  return $$('input,textarea', v).some(f => {
    if (f.disabled || f.readOnly || f.closest('.nx-toolbar')) return false;
    const t = (f.getAttribute('type') || 'text').toLowerCase();
    if (!/^(text|email|tel|number|url|date|time|datetime-local)$/.test(t) && f.tagName !== 'TEXTAREA') return false;
    return f.value !== f.defaultValue;
  });
}
async function rfGo() {
  const b = $('#rfBtn'); if (!b || RF.busy || locked || modalStack.length) return;
  if (rfDirty() && !(await confirmBox('Refresh this page?', 'This page has unsaved changes. Refreshing discards them.', 'Refresh anyway'))) return;
  RF.busy = true; b.setAttribute('aria-busy', 'true');
  const ic = $('.nx-ico', b), t = $('#rfTime');
  if (t) t.textContent = 'Refreshing…';
  if (ic && !motionReduced()) b.classList.add('is-spin');
  const before = RF.at;
  try {
    await render();
    for (let last = null; last !== RENDER_P;) { last = RENDER_P; await last; }   /* a newer render (live update, page change) took over: wait for that one */
  } catch (e) {}
  RF.busy = false; b.removeAttribute('aria-busy'); rfPaint();
  /* let the icon finish the turn it is on instead of snapping back to upright */
  if (b.classList.contains('is-spin')) {
    let off = null;
    const stop = () => { clearTimeout(off); ic.removeEventListener('animationiteration', stop); if (!RF.busy) b.classList.remove('is-spin'); };
    ic.addEventListener('animationiteration', stop); off = setTimeout(stop, 900);
  }
  /* the error itself is already on the page ("Could not load this page" with Try again) */
  if (RF.at !== before && !$('#retryLoad')) toast('Page updated', false, false);
}
function rfInit() {
  const me = $('.nx-top .nx-me'); if (!me || $('#rfBtn')) return;
  me.insertAdjacentHTML('beforebegin', '<div class="nx-rf"><span class="nx-rf-t" id="rfTime">' + rfAgo() + '</span><button type="button" class="nx-rf-b" id="rfBtn" aria-label="Refresh" title="Refresh this page" aria-describedby="rfTime">' + ico('refresh') + '</button></div>');
  $('#rfBtn').addEventListener('click', rfGo);
  RF.tick = setInterval(rfPaint, 30000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) rfPaint(); });   /* timers sleep in a hidden tab */
}

/* ---------- press feedback ----------
   A control reacts the moment it is pressed (not on release) and holds the pressed look long enough to be seen on a quick tap. */
function pressFeedback() {
  const SEL = '.nx-btn,.nx-chip,.nx-seg button,.nx-tab,.nx-nav a,.nx-navbtn,.nx-menu a,.nx-att,.nx-day,.nx-pick,.nx-sec-h';
  let el = null, t0 = 0;
  const up = () => { if (!el) return; const e = el, wait = Math.max(0, 90 - (performance.now() - t0)); el = null; setTimeout(() => e.classList.remove('is-down'), wait); };
  document.addEventListener('pointerdown', e => { if (e.button) return; const t = e.target.closest && e.target.closest(SEL); if (!t || t.disabled || t.getAttribute('aria-disabled') === 'true') return; up(); el = t; t0 = performance.now(); t.classList.add('is-down'); }, true);
  ['pointerup', 'pointercancel', 'dragend'].forEach(n => document.addEventListener(n, up, true));
  document.addEventListener('pointerout', e => { if (el && e.target === el) up(); }, true);
}

/* ---------- boot ---------- */
async function boot() {
  ME.name = ss.get('nex_user'); ME.admin = ss.get('nex_is_admin') === '1';   /* Yatra admin */
  ME.hub = ss.get('nex_is_hub') === null ? ME.admin : ss.get('nex_is_hub') === '1';   /* hub admin (an older session has no value yet: treat as the same) */
  watchSession();
  setInterval(keepToken, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) keepToken(); });
  /* these three do not depend on each other, so they go out together (each one used to wait for the one before it) */
  const mfa = mfaGate();
  const meP = loadMe().then(() => { ME.team = STAFF.team || ''; }, () => { ME.team = ''; });
  /* is Yatra view-only for this person? (admins never are) */
  /* the opening-hours lock (pl-lock.js) is asked at the same time; the page is not shown until it has answered, and the answer never throws */
  const hrsP = lockCheck('boot');
  const voP = ME.admin ? Promise.resolve() : api('rpc/nex_can_act', { method: 'POST', body: {} }).then(x => x.json()).then(v => { ME.viewOnly = v === false; }, () => {});   /* the team decides who may mark attendance and handle payments */
  await sessionAlive();
  if (locked) return;
  setInterval(sessionAlive, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sessionAlive(); });
  await mfa;
  if (locked) return;
  $('#whoName').textContent = ME.name || 'Signed in'; $('#whoAva').textContent = initials(ME.name);
  await voP;
  await hrsP;
  if (locked) return;
  if (ME.viewOnly) { const n = $('#nav'); if (n && !$('#voBar')) n.insertAdjacentHTML('afterend', '<div class="nx-vobar" id="voBar" role="status"><b>View only for now.</b> You can look around, but changes are switched off.</div>'); }
  navViewBoot();   /* this person's own size, row spacing and menu, before anything shows */
  $('#app').hidden = false;
  { const sk = $('#skipLink'); if (sk) sk.addEventListener('click', () => { const v = $('#view'); if (v) v.focus(); }); }
  $('#gSearch').addEventListener('submit', e => { e.preventDefault(); const q = $('#gSearchIn').value.trim(); go('#/search' + (q ? '?q=' + encodeURIComponent(q) : '')); });
  window.addEventListener('hashchange', render);
  pressFeedback();
  lockGuard();
  rfInit();
  nexiInit();
  await meP;
  lockStart();
  staffDir().then(d => { paintGlowWho(d); glowStart(); }).catch(() => {});   /* top-bar name shimmers once Glow is known; not worth holding the page for */
  navTry(() => viewStart());
  render();
  setTimeout(() => tourMaybe(), 1400);   /* the first-time tour, once the first page is up */
  try { liveStart(); } catch (e) { console.warn('[live] not started', e); }
}

/* press / to jump to search */
document.addEventListener('keydown', e => {
  if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
  const t = e.target, tag = t && t.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (t && t.isContentEditable) || modalStack.length) return;
  const i = document.querySelector('#gSearch input'); if (i) { e.preventDefault(); i.focus(); i.select(); }
});
