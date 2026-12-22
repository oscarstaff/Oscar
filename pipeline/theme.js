/* Yatra appearance: Pro (default) or Liquid Glass, each in Light or Dark.
   Loaded from <head> so the mode is set before first paint. Self-contained: no globals, no app helpers. */
(function () {
  var KEY = 'yl_theme', MODES = ['pro', 'pro-dark', 'glass', 'glass-dark'], DEFAULT = 'pro';
  var LEGACY = { light: 'glass', dark: 'glass-dark' };   /* earlier saved choices carry over to the glass equivalent */
  var BAR = { 'pro': '#ffffff', 'pro-dark': '#151b25', 'glass': '#1d3a78', 'glass-dark': '#070d1a' };
  var root = document.documentElement;
  function saved() { try { var v = localStorage.getItem(KEY); v = LEGACY[v] || v; return MODES.indexOf(v) > -1 ? v : DEFAULT; } catch (e) { return DEFAULT; } }
  function isDark(mode) { return /-dark$/.test(mode); }
  function isGlass(mode) { return mode.indexOf('glass') === 0; }
  function build(glass, dark) { return (glass ? 'glass' : 'pro') + (dark ? '-dark' : ''); }   /* Light/Dark plus the Liquid Glass toggle give one of the four modes */
  function apply(mode) {
    root.setAttribute('data-theme', mode);
    var m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute('content', BAR[mode]);
    var dark = isDark(mode), glass = isGlass(mode), bs = document.querySelectorAll('[data-theme-set]'), i;
    for (i = 0; i < bs.length; i++) bs[i].setAttribute('aria-pressed', bs[i].getAttribute('data-theme-set') === mode ? 'true' : 'false');
    bs = document.querySelectorAll('[data-theme-tone]');   /* Light and Dark buttons */
    for (i = 0; i < bs.length; i++) bs[i].setAttribute('aria-pressed', (bs[i].getAttribute('data-theme-tone') === 'dark') === dark ? 'true' : 'false');
    bs = document.querySelectorAll('[data-theme-glass]');   /* Liquid Glass toggle */
    for (i = 0; i < bs.length; i++) bs[i].setAttribute('aria-pressed', glass ? 'true' : 'false');
    if (window.ylLook) window.ylLook.apply();
  }
  /* Lite effects (no blur or gradients): the saved choice, otherwise automatic on low-end machines */
  var FXKEY = 'yl_fx';
  function lowEnd() { try { var n = navigator; return !!((n.hardwareConcurrency && n.hardwareConcurrency <= 4) || (n.deviceMemory && n.deviceMemory <= 4)); } catch (e) { return false; } }
  function fxLite() { try { var v = localStorage.getItem(FXKEY); if (v === 'lite') return true; if (v === 'full') return false; } catch (e) {} return lowEnd(); }
  function applyFx() {
    var lite = fxLite(); root.setAttribute('data-fx', lite ? 'lite' : 'full');
    var bs = document.querySelectorAll('[data-fx-toggle]'); for (var i = 0; i < bs.length; i++) bs[i].setAttribute('aria-pressed', lite ? 'true' : 'false');
  }
  /* New look (Quiet workspace, 20 Dec 2026): the default since 20 Dec, a layer over Pro and Pro dark, set as html[data-look="quiet"].
     The menu becomes a left sidebar that can fold to icons only (html[data-nav="folded"]). Both choices are kept per browser. */
  var LOOKKEY = 'yl_look', NAVKEY = 'yl_nav';
  function lookOn() { try { return localStorage.getItem(LOOKKEY) !== 'pro'; } catch (e) { return true; } }   /* on for everyone (20 Dec 2026) unless they switched back to the old look */
  function applyLook() {
    var on = lookOn(); if (on) root.setAttribute('data-look', 'quiet'); else root.removeAttribute('data-look');
    var folded = false; try { folded = localStorage.getItem(NAVKEY) === 'folded'; } catch (e) {}
    if (folded) root.setAttribute('data-nav', 'folded'); else root.removeAttribute('data-nav');
    var bs = document.querySelectorAll('[data-look-toggle]'); for (var i = 0; i < bs.length; i++) bs[i].setAttribute('aria-pressed', on && !isGlass(root.getAttribute('data-theme') || DEFAULT) ? 'true' : 'false');
  }
  window.ylLook = { on: lookOn, apply: applyLook, fold: function (f) { try { localStorage.setItem(NAVKEY, f ? 'folded' : 'open'); } catch (e) {} applyLook(); } };
  /* My view (pl-view.js): page size and row spacing, set here so the first paint is already right. These two keys are copies of the last person's choices on this
     computer; the person's own set is in yl_view_<name> and is applied before the app shows. No choice = no attribute, so every look is as it was. */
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
  applyFx();
  apply(saved());
  applyLook();
  document.addEventListener('DOMContentLoaded', applyLook);
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-look-toggle]'); if (!b) return;
    var cur = root.getAttribute('data-theme') || DEFAULT, turnOn = !lookOn() || isGlass(cur);
    try { localStorage.setItem(LOOKKEY, turnOn ? 'quiet' : 'pro'); } catch (er) {}
    if (turnOn && isGlass(cur)) { var m = build(false, isDark(cur)); try { localStorage.setItem(KEY, m); } catch (er) {} apply(m); }   /* the new look is built on Pro, so it leaves Liquid Glass */
    applyLook();
  });
  document.addEventListener('DOMContentLoaded', function () { apply(root.getAttribute('data-theme') || DEFAULT); applyFx(); });
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-fx-toggle]'); if (!b) return;
    try { localStorage.setItem(FXKEY, fxLite() ? 'full' : 'lite'); } catch (er) {}
    applyFx();
  });
  document.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target : null, b = t && t.closest('[data-theme-set],[data-theme-tone],[data-theme-glass]'); if (!b) return;
    var cur = root.getAttribute('data-theme') || DEFAULT, mode;
    if (b.hasAttribute('data-theme-set')) mode = b.getAttribute('data-theme-set');
    else if (b.hasAttribute('data-theme-tone')) mode = build(isGlass(cur), b.getAttribute('data-theme-tone') === 'dark');
    else mode = build(!isGlass(cur), isDark(cur));
    if (MODES.indexOf(mode) < 0) return;
    try { localStorage.setItem(KEY, mode); } catch (er) {}
    if (root.getAttribute('data-theme') === mode) return;
    var calm = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (calm) { apply(mode); return; }
    /* Cross-fade the whole page so a gradient or backdrop blur never pops. View Transitions where supported,
       otherwise a short colour transition on everything. */
    if (document.startViewTransition) { document.startViewTransition(function () { apply(mode); }); return; }
    root.classList.add('yl-fade'); apply(mode);
    setTimeout(function () { root.classList.remove('yl-fade'); }, 520);
  });
  window.addEventListener('storage', function (e) { if (e.key === KEY) { apply(saved()); applyLook(); } if (e.key === FXKEY) applyFx(); if (e.key === LOOKKEY || e.key === NAVKEY) applyLook(); if ((e.key === SIZEKEY || e.key === ROWSKEY) && !window.ylView.mine) setView(copyOf(SIZEKEY), copyOf(ROWSKEY)); }); /* other tab changed it */
})();
