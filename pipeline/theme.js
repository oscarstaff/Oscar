/* Yatra appearance: Light or Dark, with the New look (default) or the older one. The see-through look and its Lite version were taken out on 23 Dec 2026.
   Loaded from <head> so the mode is set before first paint. Self-contained: no globals, no app helpers. */
(function () {
  var KEY = 'yl_theme', MODES = ['pro', 'pro-dark'], DEFAULT = 'pro';
  var LEGACY = { light: 'pro', dark: 'pro-dark', glass: 'pro', 'glass-dark': 'pro-dark' };   /* choices saved before: a dark one stays dark */
  var BAR = { 'pro': '#ffffff', 'pro-dark': '#151b25' };
  var root = document.documentElement;
  function saved() { try { var v = localStorage.getItem(KEY); v = LEGACY[v] || v; return MODES.indexOf(v) > -1 ? v : DEFAULT; } catch (e) { return DEFAULT; } }
  function isDark(mode) { return /-dark$/.test(mode); }
  function apply(mode) {
    root.setAttribute('data-theme', mode);
    var m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute('content', BAR[mode]);
    var dark = isDark(mode), bs = document.querySelectorAll('[data-theme-set]'), i;
    for (i = 0; i < bs.length; i++) bs[i].setAttribute('aria-pressed', bs[i].getAttribute('data-theme-set') === mode ? 'true' : 'false');
    bs = document.querySelectorAll('[data-theme-tone]');   /* Light and Dark buttons */
    for (i = 0; i < bs.length; i++) bs[i].setAttribute('aria-pressed', (bs[i].getAttribute('data-theme-tone') === 'dark') === dark ? 'true' : 'false');
    if (window.ylLook) window.ylLook.apply();
  }
  /* New look (Quiet workspace, 20 Dec 2026): the default since 20 Dec, a layer over Pro and Pro dark, set as html[data-look="quiet"].
     The menu becomes a left sidebar that can fold to icons only (html[data-nav="folded"]). Both choices are kept per browser. */
  var LOOKKEY = 'yl_look', NAVKEY = 'yl_nav';
  function lookOn() { try { return localStorage.getItem(LOOKKEY) !== 'pro'; } catch (e) { return true; } }   /* on for everyone (20 Dec 2026) unless they switched back to the old look */
  function applyLook() {
    var on = lookOn(); if (on) root.setAttribute('data-look', 'quiet'); else root.removeAttribute('data-look');
    var folded = false; try { folded = localStorage.getItem(NAVKEY) === 'folded'; } catch (e) {}
    if (folded) root.setAttribute('data-nav', 'folded'); else root.removeAttribute('data-nav');
    var bs = document.querySelectorAll('[data-look-toggle]'); for (var i = 0; i < bs.length; i++) bs[i].setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  window.ylLook = { on: lookOn, apply: applyLook, fold: function (f) { try { localStorage.setItem(NAVKEY, f ? 'folded' : 'open'); } catch (e) {} applyLook(); } };
  /* My view (pl-view.js): page size and row spacing, set here so the first paint is already right. These two keys are copies of the last person's choices on this
     computer; the person's own set is in yl_view_<name> and is applied before the app shows. No choice = no attribute: the New look is then at Medium (85%, set in nex.html) and the older one at full size. */
  var SIZEKEY = 'yl_size', ROWSKEY = 'yl_rows', SIZES = ['small', 'medium', 'large'];
  function copyOf(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function keep(k, v) { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) {} }
  function setView(size, rows) {
    if (SIZES.indexOf(size) > -1) root.setAttribute('data-size', size); else root.removeAttribute('data-size');
    if (rows === 'compact') root.setAttribute('data-rows', 'compact'); else root.removeAttribute('data-rows');
  }
  window.ylView = {
    mine: false,   /* true once pl-view.js has applied the signed-in person's own choices: the copies are then ignored here */
    set: function (size, rows) { setView(size, rows); keep(SIZEKEY, root.getAttribute('data-size')); keep(ROWSKEY, root.getAttribute('data-rows')); }
  };
  setView(copyOf(SIZEKEY), copyOf(ROWSKEY));
  try { localStorage.removeItem('yl_fx'); } catch (e) {}   /* the old Lite choice */
  apply(saved());
  applyLook();
  document.addEventListener('DOMContentLoaded', applyLook);
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-look-toggle]'); if (!b) return;
    try { localStorage.setItem(LOOKKEY, lookOn() ? 'pro' : 'quiet'); } catch (er) {}
    applyLook();
  });
  document.addEventListener('DOMContentLoaded', function () { apply(root.getAttribute('data-theme') || DEFAULT); });
  document.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target : null, b = t && t.closest('[data-theme-set],[data-theme-tone]'); if (!b) return;
    var mode = b.hasAttribute('data-theme-set') ? b.getAttribute('data-theme-set') : b.getAttribute('data-theme-tone') === 'dark' ? 'pro-dark' : 'pro';
    if (MODES.indexOf(mode) < 0) return;
    try { localStorage.setItem(KEY, mode); } catch (er) {}
    if (root.getAttribute('data-theme') === mode) return;
    var calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (calm) { apply(mode); return; }
    /* Cross-fade the whole page so the colours never pop. View Transitions where supported,
       otherwise a short colour transition on everything. */
    if (document.startViewTransition) { document.startViewTransition(function () { apply(mode); }); return; }
    root.classList.add('yl-fade'); apply(mode);
    setTimeout(function () { root.classList.remove('yl-fade'); }, 520);
  });
  window.addEventListener('storage', function (e) { if (e.key === KEY) { apply(saved()); applyLook(); } if (e.key === LOOKKEY || e.key === NAVKEY) applyLook(); if ((e.key === SIZEKEY || e.key === ROWSKEY) && !window.ylView.mine) setView(copyOf(SIZEKEY), copyOf(ROWSKEY)); }); /* other tab changed it */
})();
