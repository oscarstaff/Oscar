'use strict';
/* pl-motion.js · Yatra · Motion: sliding tabs and page arrivals.
   One of the Yatra files loaded by nex.html (list and order: PL_FILES in the loader). All of them share one global scope. */
/* ---------- Motion: tabs slide, pages arrive, nothing snaps ----------
   Corporate personality: one easing (ease-out, no overshoot), three speeds (quick 110, standard 260-320, slow 400).
   - The underline under the active tab, and the thumb behind the active pill button, are ONE element that glides to the next one.
     It starts moving on press, not on release, and it can be interrupted: a new press just re-targets it from where it is.
   - A page leaves quickly (110ms, ease-in) and the next one rises into place (280ms, ease-out) top to bottom, 45ms apart.
   - Content inside a page (record tabs, the pill-button lists) does the same short rise when it changes.
   Everything here is progressive: without it, tabs and pages still work, they just do not glide. */
const INK = [
  { box: '.nx-nav', item: 'a[aria-current="page"], #navMisc.on', pad: 10 },
  { box: '.nx-tabs', item: '.nx-tab[aria-selected="true"]', pad: 8 },
  { box: '.nx-seg', item: 'button[aria-pressed="true"]', pad: 0 }
];
function inkPlace(box, it, pad) {
  if (!it || !it.offsetWidth) return;
  const x = it.offsetLeft + pad, w = Math.max(0, it.offsetWidth - pad * 2), y = it.offsetTop, h = it.offsetHeight;
  const s = box.style;
  if (s.getPropertyValue('--ink-x') === x + 'px' && s.getPropertyValue('--ink-w') === w + 'px' && s.getPropertyValue('--ink-y') === y + 'px') return;
  s.setProperty('--ink-x', x + 'px'); s.setProperty('--ink-w', w + 'px'); s.setProperty('--ink-y', y + 'px'); s.setProperty('--ink-h', h + 'px');
  if (!box.dataset.ink) {
    /* first placement: put it there without gliding from nowhere, then allow gliding from the next change on */
    box.dataset.ink = 'set'; void box.offsetWidth;
    requestAnimationFrame(() => { box.dataset.ink = 'on'; });
  }
}
function inkRefresh() {
  INK.forEach(k => document.querySelectorAll(k.box).forEach(box => {
    if (box.closest('[hidden]')) return;
    inkPlace(box, box.querySelector(k.item), k.pad);
  }));
}
/* a short rise for content that has just changed. Restarting it mid-way is fine.
   fade: a plain 120ms fade-in with no movement (the record tab body uses this). */
function swapIn(el, fade) {
  if (!el || window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (fade) { if (el.isConnected && typeof el.animate === 'function') { try { el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120, easing: 'linear' }); } catch (e) {} } return; }
  el.classList.remove('nx-swapin'); void el.offsetWidth; el.classList.add('nx-swapin');
  setTimeout(() => el.classList.remove('nx-swapin'), 360);
}
let swapWatch = null, inkQueued = false;
function motionInit() {
  if (document.body.dataset.motion) return; document.body.dataset.motion = '1';
  const queue = () => { if (inkQueued) return; inkQueued = true; requestAnimationFrame(() => { inkQueued = false; inkRefresh(); }); };
  /* press: the indicator moves now. If the press turns out not to be a click, the next refresh puts it back. */
  document.addEventListener('pointerdown', e => {
    const t = e.target.closest && e.target.closest('.nx-nav a, .nx-nav #navMisc, .nx-tab, .nx-seg button'); if (!t) return;
    const k = INK.find(x => t.closest(x.box)); if (!k) return;
    const box = t.closest(k.box); if (box.dataset.ink === 'on' || box.dataset.ink === 'set') inkPlace(box, t, k.pad);
    if (!t.matches('.nx-nav a, .nx-nav #navMisc')) {
      const card = t.closest('.nx-card'); if (card) swapWatch = { card, until: Date.now() + 900, seen: new WeakSet() };
    }
  }, true);
  document.addEventListener('pointerup', () => setTimeout(inkRefresh, 450), true);
  document.addEventListener('pointercancel', () => setTimeout(inkRefresh, 50), true);
  new MutationObserver(muts => {
    if (swapWatch && Date.now() < swapWatch.until) {
      for (const m of muts) {
        if (m.type !== 'childList' || !m.addedNodes.length) continue;
        const t = m.target; if (!(t instanceof Element) || t.id !== 'srTab' || !swapWatch.card.contains(t)) continue;   /* only the record tab body fades; nothing else moves on a tab press */
        if (swapWatch.seen.has(t)) continue; swapWatch.seen.add(t); swapIn(t, true);
      }
    }
    /* re-read the layout only when something that can move the sliding indicator changed: class and hidden changes elsewhere are ignored */
    const INK_BOX = '.nx-nav, .nx-tabs, .nx-seg';
    if (muts.some(m => m.type !== 'attributes' || m.attributeName.indexOf('aria-') === 0 || (m.target.closest && (m.target.closest(INK_BOX) || m.target.querySelector(INK_BOX))))) queue();
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-pressed', 'aria-selected', 'aria-current', 'class', 'hidden'] });
  let rz = 0;
  window.addEventListener('resize', () => { document.documentElement.classList.add('nx-ink-still'); clearTimeout(rz); rz = setTimeout(() => { inkRefresh(); document.documentElement.classList.remove('nx-ink-still'); }, 160); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { document.documentElement.classList.add('nx-ink-still'); inkRefresh(); setTimeout(() => document.documentElement.classList.remove('nx-ink-still'), 60); });
  queue();
}

/* ---------- Motion for lists that change under a press (placement confirmation, withdraw, reason box) ----------
   Same family as above: ease-out, no overshoot. Leaving is quick, arriving is standard. Web Animations only, so nothing is left behind
   in the stylesheet and every helper is a no-op (returns null) when motion is reduced or not supported: the feature then works exactly as before. */
const NX_MOVE = 'cubic-bezier(.2,0,0,1)', NX_IN = 'cubic-bezier(.4,0,1,1)';
function motionReduced() { try { return !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; } }
const motionOk = el => !!(el && el.isConnected && typeof el.animate === 'function' && !motionReduced());
const motionWait = (a, cap) => new Promise(res => { const t = setTimeout(res, cap); a.finished.then(() => { clearTimeout(t); res(); }, () => { clearTimeout(t); res(); }); });
/* Apple-style springs (WWDC "Designing Fluid Interfaces"): critically damped, damping 1.0, no overshoot, because none of these moves
   come from a flick. "response" is how quickly it gets there in seconds, not a duration; the settle time falls out of the physics.
   Sampled into a CSS linear() curve so it runs on the compositor like any other easing. Browsers without linear() get NX_MOVE. */
const nxSpring = (() => {
  const cache = {}; let lin = false;
  try { lin = !!(window.CSS && CSS.supports && CSS.supports('animation-timing-function', 'linear(0, 1)')); } catch (e) {}
  return (response) => {
    response = response || 0.35;
    if (cache[response]) return cache[response];
    const w = 2 * Math.PI / response, x = t => 1 - (1 + w * t) * Math.exp(-w * t);
    let end = 0; while (x(end) < 0.999 && end < 3) end += 0.005;   /* settled to within 0.1% */
    const n = 32, pts = []; for (let i = 0; i <= n; i++) pts.push(+x(end * i / n).toFixed(4));
    pts[n] = 1;
    return (cache[response] = { duration: Math.round(end * 1000), easing: lin ? 'linear(' + pts.join(', ') + ')' : NX_MOVE });
  };
})();
/* Where an element really is on screen right now (mid-animation included), so a new motion starts from there instead of jumping. */
function liveFrom(el) {
  try { const cs = getComputedStyle(el); return { opacity: cs.opacity, transform: cs.transform === 'none' ? 'none' : cs.transform }; } catch (e) { return { opacity: 1, transform: 'none' }; }
}
/* Reduced motion: no sliding, but changes still fade so the eye can follow them (a gentler version, not nothing). */
const motionFadeOk = el => !!(el && el.isConnected && typeof el.animate === 'function' && motionReduced());

/* A row leaves toward where it goes: a short slide (dir -1 left, 1 right, 0 none) with a fade, then its height closes so the rows below
   move up into the gap. Returns null when it did nothing, otherwise { done, undo }:
   done resolves once it has gone (never later than ~0.45s), undo() brings it back (for a failed save). opt.remove: take it out of the page at the end. */
function rowLeave(el, dir, opt) {
  opt = opt || {};
  if (el && el.dataset.leaving) return null;
  const fadeOnly = motionFadeOk(el);
  if (!motionOk(el) && !fadeOnly) return null;
  const cs = getComputedStyle(el), h = el.getBoundingClientRect().height, delay = opt.delay || 0;
  el.dataset.leaving = '1'; el.style.overflow = 'hidden'; el.style.pointerEvents = 'none';
  /* dir: -1 / 1 slide toward that tab, 'down' sink toward the list below (withdrawn), 0 just fade */
  const to = fadeOnly ? 'none' : dir === 'down' ? 'translateY(10px) scale(.985)' : 'translateX(' + (Math.sign(dir || 0) * 32) + 'px)';
  const slide = el.animate([liveFrom(el), { opacity: 0, transform: to }], { duration: fadeOnly ? 140 : 160, delay, easing: NX_IN, fill: 'forwards' });
  if (fadeOnly) {   /* fade, then let the rows below close up at once: no movement */
    let undone = false;
    const done = motionWait(slide, 300 + delay).then(() => { if (opt.remove && !undone) el.remove(); });
    return { done, undo() { if (undone) return; undone = true; slide.cancel(); el.style.overflow = ''; el.style.pointerEvents = ''; delete el.dataset.leaving; } };
  }
  const sp = nxSpring(0.24);
  const shut = el.animate([
    { height: h + 'px', paddingTop: cs.paddingTop, paddingBottom: cs.paddingBottom, borderBottomWidth: cs.borderBottomWidth, marginTop: cs.marginTop, marginBottom: cs.marginBottom },
    { height: '0px', paddingTop: '0px', paddingBottom: '0px', borderBottomWidth: '0px', marginTop: '0px', marginBottom: '0px' }
  ], { duration: sp.duration, delay: delay + 60, easing: sp.easing, fill: 'forwards' });
  let undone = false;
  const done = motionWait(shut, sp.duration + 120 + delay).then(() => { if (opt.remove && !undone) el.remove(); });
  return { done, undo() {
    if (undone) return; undone = true;
    const tidy = () => { slide.cancel(); shut.cancel(); el.style.overflow = ''; el.style.pointerEvents = ''; delete el.dataset.leaving; };
    try { if (!el.isConnected) return tidy(); slide.reverse(); shut.reverse(); motionWait(shut, sp.duration + 120).then(tidy); } catch (e) { tidy(); }
  } };
}

/* Content swapped by a re-render slides in from the side the person moved toward (dir 1 = from the right). The old content leaves
   quickly the other way while the page reloads, the new content arrives after run() resolves (Yatra's render() rebuilds the page, so
   the element is looked up again by selector). A newer swap wins; a render that did not replace the element just shows it again. */
let swapSeq = 0;
async function slideSwap(sel, dir, run) {
  const my = ++swapSeq, old = document.querySelector(sel); let out = null;
  const fade = dir && motionFadeOk(old);
  try {
    if (dir && (motionOk(old) || fade)) {
      const from = liveFrom(old);   /* a second press mid-slide carries on from here, no jump */
      old.getAnimations().forEach(a => { try { a.cancel(); } catch (e) {} });
      out = old.animate([from, { opacity: 0, transform: fade ? 'none' : 'translateX(' + (-dir * 16) + 'px)' }], { duration: 110, easing: NX_IN, fill: 'forwards' });
    }
    if (out) old.inert = true;
  } catch (e) { out = null; }
  try { return await run(); } finally {
    try {
      const nu = document.querySelector(sel);
      if (out && old.isConnected && (my !== swapSeq || nu === old)) { out.cancel(); old.inert = false; }   /* nothing replaced it: show it again */
      if (my === swapSeq && dir && nu && nu !== old) {
        if (motionOk(nu)) { const sp = nxSpring(0.28); nu.animate([{ opacity: 0, transform: 'translateX(' + (dir * 8) + 'px)' }, { opacity: 1, transform: 'none' }], { duration: sp.duration, easing: sp.easing, fill: 'backwards' }); }
        else if (motionFadeOk(nu)) nu.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: 'linear', fill: 'backwards' });
      }
    } catch (e) {}
  }
}

/* A brief tint on a tab, no movement: "this is where it went". */
function tabFlash(el) {
  if (!motionOk(el) && !motionFadeOk(el)) return;   /* a colour change, not movement: kept with reduced motion */
  try { el.animate([{ backgroundColor: getComputedStyle(document.documentElement).getPropertyValue('--nx-accent-weak').trim() || '#e4edfc' }, { backgroundColor: getComputedStyle(el).backgroundColor }], { duration: 400, easing: NX_MOVE }); } catch (e) {}
}

/* Show or hide a field box with a height ease instead of a snap. Hidden at rest is display:none, exactly as before (not focusable,
   not seen); while closing it is inert. Interruptible: a new call starts from wherever the last one had got to. then() runs once it is open. */
function boxToggle(box, on, then) {
  if (!box) return;
  const run = box._nxAnim; box._nxAnim = null;
  const from = run ? box.getBoundingClientRect().height : null;   /* mid-way: start from where it has got to */
  if (run) { try { run.cancel(); } catch (e) {} }
  const snap = () => { box.style.display = on ? '' : 'none'; box.style.overflow = ''; box.inert = false; if (on && then) then(); };
  const hidden = getComputedStyle(box).display === 'none';
  if (from == null && hidden === !on) { if (on && then) then(); return; }   /* already where it should be */
  if (!box.isConnected || typeof box.animate !== 'function') return snap();
  if (motionReduced()) {   /* no height change, just a short fade when it opens */
    snap(); if (on) { try { box.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: 'linear' }); } catch (e) {} } return;
  }
  box.style.display = ''; box.style.overflow = 'hidden'; box.inert = !on;
  const full = box.getBoundingClientRect().height, f = from == null ? (on ? 0 : full) : from, k = full ? Math.min(1, f / full) : 0;
  const at = x => ({ height: (full * x) + 'px', opacity: x });
  let a;
  const sp = nxSpring(on ? 0.3 : 0.26);
  try { a = box.animate([at(k), at(on ? 1 : 0)], { duration: sp.duration, easing: sp.easing, fill: 'forwards' }); } catch (e) { return snap(); }
  box._nxAnim = a;
  if (on && then) then();   /* respond at once: the cursor is in the box while it opens, not after the spring settles */
  a.finished.then(() => { if (box._nxAnim !== a) return; box._nxAnim = null; box.style.display = on ? '' : 'none'; box.style.overflow = ''; box.inert = false; a.cancel(); }, () => {});
}

/* Disabled buttons that just turned on ease up to full strength instead of popping. */
function easeEnabled(btns) {
  (btns || []).forEach(b => { if (motionOk(b) && !b.disabled) { try { const sp = nxSpring(0.3); b.animate([{ opacity: 0.45 }, { opacity: 1 }], { duration: sp.duration, easing: sp.easing }); } catch (e) {} } });
}

/* A count that just changed rolls to its new value: up when it went up, down when it went down (the number "hints" where the
   student went). Reduced motion: a short fade. el is the span holding the number. */
function countTick(el, dir) {
  if (!el || !dir) return;
  try {
    if (motionOk(el)) { const sp = nxSpring(0.22); el.animate([{ opacity: 0, transform: 'translateY(' + (dir > 0 ? 6 : -6) + 'px)' }, { opacity: 1, transform: 'none' }], { duration: sp.duration, easing: sp.easing }); }
    else if (motionFadeOk(el)) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: 'linear' });
  } catch (e) {}
}
