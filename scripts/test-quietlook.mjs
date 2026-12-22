// New look (Quiet workspace, 20 Dec 2026): theme.js turns html[data-look="quiet"] and html[data-nav="folded"] on and off from this browser's
// saved choices, and the sidebar parts exist in the router and the stylesheet.
// Runs pipeline/theme.js in a node vm with a tiny fake document; no network.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const read = f => fs.readFileSync(f, 'utf8');
function run(store) {
  const attrs = {}, ls = {}, clicks = [];
  const root = { setAttribute: (k, v) => { attrs[k] = String(v); }, getAttribute: k => (k in attrs ? attrs[k] : null), removeAttribute: k => { delete attrs[k]; }, classList: { add() {}, remove() {} } };
  const btn = { attrs: { 'data-look-toggle': '' }, setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k]; }, hasAttribute(k) { return k in this.attrs; } };
  const document = {
    documentElement: root, querySelector: () => null,
    querySelectorAll: sel => (sel === '[data-look-toggle]' ? [btn] : []),
    addEventListener: (t, f) => { if (t === 'click') clicks.push(f); }
  };
  const localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
  const ctx = { document, localStorage, navigator: {}, window: null, matchMedia: () => ({ matches: true }), setTimeout };
  ctx.window = ctx; ctx.window.addEventListener = () => {};
  vm.runInNewContext(read('pipeline/theme.js'), ctx);
  const click = () => clicks.forEach(f => f({ target: { closest: s => (s === '[data-look-toggle]' ? btn : null) } }));
  return { attrs, store, btn, click, ctx };
}

// 1. default (since 20 Dec 2026): Pro with the New look on, menu open
let r = run({});
assert.equal(r.attrs['data-theme'], 'pro');
assert.equal(r.attrs['data-look'], 'quiet');
assert.equal(r.attrs['data-nav'], undefined);
assert.equal(r.btn.attrs['aria-pressed'], 'true');
// 1b. someone who switched back to the old look keeps it
r = run({ yl_look: 'pro' });
assert.equal(r.attrs['data-look'], undefined);
assert.equal(r.btn.attrs['aria-pressed'], 'false');

// 2. saved New look and folded menu come back
r = run({ yl_theme: 'pro-dark', yl_look: 'quiet', yl_nav: 'folded' });
assert.equal(r.attrs['data-theme'], 'pro-dark');
assert.equal(r.attrs['data-look'], 'quiet');
assert.equal(r.attrs['data-nav'], 'folded');
assert.equal(r.btn.attrs['aria-pressed'], 'true');

// 3. the button turns it off and on and saves it
r = run({});
r.click(); assert.equal(r.attrs['data-look'], undefined); assert.equal(r.store.yl_look, 'pro');
r.click(); assert.equal(r.attrs['data-look'], 'quiet'); assert.equal(r.store.yl_look, 'quiet');

// 4. Liquid Glass and Lite effects are gone (23 Dec 2026): someone who had them saved gets the New look, and dark stays dark
r = run({ yl_theme: 'glass-dark', yl_fx: 'lite' }); assert.equal(r.attrs['data-theme'], 'pro-dark'); assert.equal(r.attrs['data-look'], 'quiet'); assert.equal(r.attrs['data-fx'], undefined); assert.equal(r.store.yl_fx, undefined);
r = run({ yl_theme: 'glass' }); assert.equal(r.attrs['data-theme'], 'pro'); assert.equal(r.btn.attrs['aria-pressed'], 'true');
// 5. nothing of them is left in the page
assert.ok(!/data-theme(\^)?="glass|data-theme-glass|data-fx|--gl-|Liquid Glass/.test(read('nex.html') + read('pipeline/pl-view.js')));

// 6. fold helper
r = run({ yl_look: 'quiet' });
r.ctx.ylLook.fold(true); assert.equal(r.attrs['data-nav'], 'folded'); assert.equal(r.store.yl_nav, 'folded');
r.ctx.ylLook.fold(false); assert.equal(r.attrs['data-nav'], undefined);

// 7. the parts the CSS and router need are there
const html = read('nex.html'), router = read('pipeline/pl-router.js');
assert.match(html, /data-look-toggle/);
assert.match(html, /id="navOpen"/);
assert.match(html, /#nav \.nx-navhead,#nav \.nx-navx,#nav \.nx-navgrp,#nav \.nx-navtour,\.nx-navopen,\.nx-qprops,\.nx-tabico\{display:none\}/);   // hidden outside the New look
assert.match(router, /class="nx-navlbl"/);
assert.match(router, /id="navFold"/);
assert.match(router, /function tabIcons\(/);
assert.match(router, /function tourStart\(/); assert.match(router, /yl_tour_done_/); assert.match(router, /id="navTour"/);
assert.ok(!/html\[data-look="quiet"\]\[data-theme\^="pro"\]\[data-theme="pro-dark"\]/.test(html), 'dark tokens selector is well formed');

// 8. My view: no choice leaves the New look at its own 85% (Medium); saved copies are set before first paint; the menu ends with My view, then the tour
assert.match(html, /html\[data-look="quiet"\]\[data-theme\^="pro"\] body\{zoom:\.85\}/);
r = run({}); assert.equal(r.attrs['data-size'], undefined); assert.equal(r.attrs['data-rows'], undefined);
r = run({ yl_size: 'large', yl_rows: 'compact' }); assert.equal(r.attrs['data-size'], 'large'); assert.equal(r.attrs['data-rows'], 'compact');
r.click(); assert.equal(r.attrs['data-size'], 'large');   // the size stays when the look changes
r = run({ yl_size: '<x>', yl_rows: 'tiny' }); assert.equal(r.attrs['data-size'], undefined); assert.equal(r.attrs['data-rows'], undefined);
assert.ok(router.indexOf('id="navView"') > 0 && router.indexOf('id="navView"') < router.indexOf('id="navTour"'));
assert.match(html, /#nav \.nx-navhid,#nav \.nx-navhidl,#nav \.nx-navview\{display:none\}/);
console.log('test-quietlook: all passed');
