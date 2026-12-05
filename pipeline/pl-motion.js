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
/* a short rise for content that has just changed. Restarting it mid-way is fine. */
function swapIn(el) {
  if (!el || window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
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
        const t = m.target; if (!(t instanceof Element) || !swapWatch.card.contains(t) || t.closest('.nx-toolbar, .nx-tabs, .nx-seg, .nx-card-h')) continue;
        if (swapWatch.seen.has(t)) continue; swapWatch.seen.add(t); swapIn(t);
      }
    }
    queue();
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

/* A row leaves toward where it goes: a short slide (dir -1 left, 1 right, 0 none) with a fade, then its height closes so the rows below
   move up into the gap. Returns null when it did nothing, otherwise { done, undo }:
   done resolves once it has gone (never later than ~0.45s), undo() brings it back (for a failed save). opt.remove: take it out of the page at the end. */
function rowLeave(el, dir, opt) {
  opt = opt || {};
  if (!motionOk(el) || el.dataset.leaving) return null;
  const cs = getComputedStyle(el), h = el.getBoundingClientRect().height, delay = opt.delay || 0;
  el.dataset.leaving = '1'; el.style.overflow = 'hidden'; el.style.pointerEvents = 'none';
  const slide = el.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(' + (Math.sign(dir || 0) * 32) + 'px)' }],
    { duration: 160, delay, easing: NX_IN, fill: 'forwards' });
  const shut = el.animate([
    { height: h + 'px', paddingTop: cs.paddingTop, paddingBottom: cs.paddingBottom, borderBottomWidth: cs.borderBottomWidth, marginTop: cs.marginTop, marginBottom: cs.marginBottom },
    { height: '0px', paddingTop: '0px', paddingBottom: '0px', borderBottomWidth: '0px', marginTop: '0px', marginBottom: '0px' }
  ], { duration: 260, delay: delay + 60, easing: NX_MOVE, fill: 'forwards' });
  let undone = false;
  const done = motionWait(shut, 450 + delay).then(() => { if (opt.remove && !undone) el.remove(); });
  return { done, undo() {
    if (undone) return; undone = true;
    const tidy = () => { slide.cancel(); shut.cancel(); el.style.overflow = ''; el.style.pointerEvents = ''; delete el.dataset.leaving; };
    try { if (!el.isConnected) return tidy(); slide.reverse(); shut.reverse(); motionWait(shut, 450).then(tidy); } catch (e) { tidy(); }
  } };
}

/* Content swapped by a re-render slides in from the side the person moved toward (dir 1 = from the right). The old content leaves
   quickly the other way while the page reloads, the new content arrives after run() resolves (Yatra's render() rebuilds the page, so
   the element is looked up again by selector). A newer swap wins; a render that did not replace the element just shows it again. */
let swapSeq = 0;
async function slideSwap(sel, dir, run) {
  const my = ++swapSeq, old = document.querySelector(sel); let out = null;
  try { if (dir && motionOk(old)) out = old.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(' + (-dir * 16) + 'px)' }], { duration: 110, easing: NX_IN, fill: 'forwards' });  if (out) old.inert = true; } catch (e) { out = null; }
  try { return await run(); } finally {
    try {
      const nu = document.querySelector(sel);
      if (out && old.isConnected && (my !== swapSeq || nu === old)) { out.cancel(); old.inert = false; }   /* nothing replaced it: show it again */
      if (my === swapSeq && dir && nu && nu !== old && motionOk(nu)) nu.animate([{ opacity: 0, transform: 'translateX(' + (dir * 16) + 'px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: NX_MOVE, fill: 'backwards' });
    } catch (e) {}
  }
}

/* A brief tint on a tab, no movement: "this is where it went". */
function tabFlash(el) {
  if (!motionOk(el)) return;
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
  if (!box.isConnected || typeof box.animate !== 'function' || motionReduced()) return snap();
  box.style.display = ''; box.style.overflow = 'hidden'; box.inert = !on;
  const full = box.getBoundingClientRect().height, f = from == null ? (on ? 0 : full) : from, k = full ? Math.min(1, f / full) : 0;
  const at = x => ({ height: (full * x) + 'px', opacity: x });
  let a;
  try { a = box.animate([at(k), at(on ? 1 : 0)], { duration: on ? 240 : 200, easing: on ? NX_MOVE : NX_IN, fill: 'forwards' }); } catch (e) { return snap(); }
  box._nxAnim = a;
  a.finished.then(() => { if (box._nxAnim !== a) return; box._nxAnim = null; box.style.display = on ? '' : 'none'; box.style.overflow = ''; box.inert = false; a.cancel(); if (on && then) then(); }, () => {});
}

/* Disabled buttons that just turned on ease up to full strength instead of popping. */
function easeEnabled(btns) {
  (btns || []).forEach(b => { if (motionOk(b) && !b.disabled) { try { b.animate([{ opacity: 0.45 }, { opacity: 1 }], { duration: 220, easing: NX_MOVE }); } catch (e) {} } });
}
