'use strict';
/* pl-motion.js · Yatra · Motion: sliding tabs and page arrivals.
   One of the Yatra files loaded by nex.html (list and order: PL_FILES in the loader). All of them share one global scope. */
/* ---------- Motion: tabs slide, pages arrive, nothing snaps ----------
   Corporate personality: one easing (ease-out, no overshoot), short speeds: quick 100-120 (leaving), standard 140-160 (arriving, gliding). Nothing here runs longer than 160ms.
   - The underline under the active tab, and the thumb behind the active pill button, are ONE element that glides to the next one (160ms).
     It starts moving on press, not on release, and it can be interrupted: a new press just re-targets it from where it is.
   - A page leaves quickly (110ms, ease-in) and the next one fades into place (140ms, ease-out), all at once.
   - Content inside a page (record tabs, the pill-button lists) does the same short fade when it changes.
   Everything here is progressive: without it, tabs and pages still work, they just do not glide. */
const INK = [
  { box: '.nx-nav', item: 'a[aria-current="page"], #navMisc.on', pad: 10 },
  { box: '.nx-tabs', item: '.nx-tab[aria-selected="true"]', pad: 8 },
  { box: '.nx-seg:not(.nx-doc3)', item: 'button[aria-pressed="true"]', pad: 0 }   /* not a document's Missing, Received, Problem: its highlight has the state's own colour and only moves once it is saved */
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
    /* the first match that is on screen: in the New look sidebar the More button is hidden and the page's own link is listed further down */
    const it = Array.prototype.find.call(box.querySelectorAll(k.item), e => e.offsetWidth > 0);
    box.classList.toggle('nx-ink-none', !it);
    inkPlace(box, it, k.pad);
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
/* A tab with less on it makes the page shorter, and a page that was scrolled down then jumps up under the pointer. So the card keeps reaching the bottom of the window for as long as it is needed:
   the tabs stay exactly where they were pressed. Worked out again on every tab press, and dropped when the page is not scrolled. */
function holdPlace(card) {
  let n = card.parentElement, down = (window.scrollY || 0) > 0;
  while (n && !down) { down = n.scrollTop > 0; n = n.parentElement; }
  card.style.minHeight = down ? Math.max(0, Math.ceil((window.innerHeight - card.getBoundingClientRect().top) / (typeof bodyZoom === 'function' ? bodyZoom() : 1))) + 'px' : '';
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
  document.addEventListener('click', e => {
    const t = e.target.closest && e.target.closest('.nx-tab, .nx-toolbar .nx-seg button, .nx-rqf button'), card = t && t.closest('.nx-card'); if (card) holdPlace(card);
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
/* One short ease-out, no overshoot, no long tail. This used to sample a critically damped spring, which settled in 300 to 450ms and felt floaty.
   The name and the "response" argument are kept so every caller still works: response 0.2 to 0.34 now gives 100 to 160ms with the NX_MOVE ease-out. */
const nxSpring = response => ({ duration: Math.round(Math.min(160, Math.max(100, (response || 0.3) * 500))), easing: NX_MOVE });
/* Where an element really is on screen right now (mid-animation included), so a new motion starts from there instead of jumping. */
function liveFrom(el) {
  try { const cs = getComputedStyle(el); return { opacity: cs.opacity, transform: cs.transform === 'none' ? 'none' : cs.transform }; } catch (e) { return { opacity: 1, transform: 'none' }; }
}
/* Reduced motion: no sliding, but changes still fade so the eye can follow them (a gentler version, not nothing). */
const motionFadeOk = el => !!(el && el.isConnected && typeof el.animate === 'function' && motionReduced());

/* A row leaves toward where it goes: a short slide (12px; dir -1 left, 1 right, 0 none) with a fade over 120ms, and its height closes over 140ms
   (starting at 40ms) so the rows below move up into the gap. Returns null when it did nothing, otherwise { done, undo }:
   done resolves once it has gone (about 180ms, never later than ~0.3s), undo() brings it back (for a failed save). opt.remove: take it out of the page at the end. */
function rowLeave(el, dir, opt) {
  opt = opt || {};
  if (el && el.dataset.leaving) return null;
  const fadeOnly = motionFadeOk(el);
  if (!motionOk(el) && !fadeOnly) return null;
  const cs = getComputedStyle(el), h = el.getBoundingClientRect().height / bodyZoom(), delay = opt.delay || 0;
  el.dataset.leaving = '1'; el.style.overflow = 'hidden'; el.style.pointerEvents = 'none';
  /* dir: -1 / 1 slide toward that tab, 'down' sink toward the list below (withdrawn), 0 just fade */
  const to = fadeOnly ? 'none' : dir === 'down' ? 'translateY(6px)' : 'translateX(' + (Math.sign(dir || 0) * 12) + 'px)';
  const slide = el.animate([liveFrom(el), { opacity: 0, transform: to }], { duration: 120, delay, easing: NX_IN, fill: 'forwards' });
  if (fadeOnly) {   /* fade, then let the rows below close up at once: no movement */
    let undone = false;
    const done = motionWait(slide, 250 + delay).then(() => { if (opt.remove && !undone) el.remove(); });
    return { done, undo() { if (undone) return; undone = true; slide.cancel(); el.style.overflow = ''; el.style.pointerEvents = ''; delete el.dataset.leaving; } };
  }
  const shut = el.animate([
    { height: h + 'px', paddingTop: cs.paddingTop, paddingBottom: cs.paddingBottom, borderBottomWidth: cs.borderBottomWidth, marginTop: cs.marginTop, marginBottom: cs.marginBottom },
    { height: '0px', paddingTop: '0px', paddingBottom: '0px', borderBottomWidth: '0px', marginTop: '0px', marginBottom: '0px' }
  ], { duration: 140, delay: delay + 40, easing: NX_MOVE, fill: 'forwards' });
  let undone = false;
  const done = motionWait(shut, 140 + 120 + delay).then(() => { if (opt.remove && !undone) el.remove(); });
  return { done, undo() {
    if (undone) return; undone = true;
    const tidy = () => { slide.cancel(); shut.cancel(); el.style.overflow = ''; el.style.pointerEvents = ''; delete el.dataset.leaving; };
    try { if (!el.isConnected) return tidy(); slide.reverse(); shut.reverse(); motionWait(shut, 140 + 120).then(tidy); } catch (e) { tidy(); }
  } };
}

/* Content swapped by a re-render (a tab change) never goes blank. On press the old content dims to 45% over 100ms and ignores clicks, while
   Yatra's render() rebuilds the page and reloads its data. The new content then arrives from that same 45% to full over 140ms, moving 6px in from the side
   the person moved toward (dir 1 = from the right). The element is looked up again by selector. A newer swap wins; a render that did not replace the
   element just shows it again. Reduced motion: the same dim and fade, with no movement. */
let swapSeq = 0;
async function slideSwap(sel, dir, run) {
  const my = ++swapSeq, old = document.querySelector(sel); let out = null;
  const fade = dir && motionFadeOk(old);
  try {
    if (dir && (motionOk(old) || fade)) {
      const from = liveFrom(old);   /* a second press mid-swap carries on from here, no jump */
      old.getAnimations().forEach(a => { try { a.cancel(); } catch (e) {} });
      out = old.animate([from, { opacity: 0.45, transform: 'none' }], { duration: 100, easing: NX_MOVE, fill: 'forwards' });
    }
    if (out) old.inert = true;
  } catch (e) { out = null; }
  try { return await run(); } finally {
    try {
      const nu = document.querySelector(sel);
      if (out && old.isConnected && (my !== swapSeq || nu === old)) { out.cancel(); old.inert = false; }   /* nothing replaced it: show it again */
      if (my === swapSeq && dir && nu && nu !== old) {
        if (motionOk(nu)) nu.animate([{ opacity: 0.45, transform: 'translateX(' + (dir * 6) + 'px)' }, { opacity: 1, transform: 'none' }], { duration: 140, easing: NX_MOVE, fill: 'backwards' });
        else if (motionFadeOk(nu)) nu.animate([{ opacity: 0.45 }, { opacity: 1 }], { duration: 120, easing: 'linear', fill: 'backwards' });
      }
    } catch (e) {}
  }
}

/* A brief tint on a tab, no movement: "this is where it went". */
function tabFlash(el) {
  if (!motionOk(el) && !motionFadeOk(el)) return;   /* a colour change, not movement: kept with reduced motion */
  try { el.animate([{ backgroundColor: getComputedStyle(document.documentElement).getPropertyValue('--nx-accent-weak').trim() || '#e4edfc' }, { backgroundColor: getComputedStyle(el).backgroundColor }], { duration: 240, easing: NX_MOVE }); } catch (e) {}
}

/* Show or hide a field box with a height ease instead of a snap. Hidden at rest is display:none, exactly as before (not focusable,
   not seen); while closing it is inert. Interruptible: a new call starts from wherever the last one had got to. then() runs once it is open. */
function boxToggle(box, on, then) {
  if (!box) return;
  const run = box._nxAnim; box._nxAnim = null;
  const from = run ? box.getBoundingClientRect().height / bodyZoom() : null;   /* mid-way: start from where it has got to */
  if (run) { try { run.cancel(); } catch (e) {} }
  const snap = () => { box.style.display = on ? '' : 'none'; box.style.overflow = ''; box.inert = false; if (on && then) then(); };
  const hidden = getComputedStyle(box).display === 'none';
  if (from == null && hidden === !on) { if (on && then) then(); return; }   /* already where it should be */
  if (!box.isConnected || typeof box.animate !== 'function') return snap();
  if (motionReduced()) {   /* no height change, just a short fade when it opens */
    snap(); if (on) { try { box.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: 'linear' }); } catch (e) {} } return;
  }
  box.style.display = ''; box.style.overflow = 'hidden'; box.inert = !on;
  const full = box.getBoundingClientRect().height / bodyZoom(), f = from == null ? (on ? 0 : full) : from, k = full ? Math.min(1, f / full) : 0;
  const at = x => ({ height: (full * x) + 'px', opacity: x });
  let a;
  const sp = nxSpring(on ? 0.3 : 0.26);
  try { a = box.animate([at(k), at(on ? 1 : 0)], { duration: sp.duration, easing: sp.easing, fill: 'forwards' }); } catch (e) { return snap(); }
  box._nxAnim = a;
  if (on && then) then();   /* respond at once: the cursor is in the box while it opens, not after the spring settles */
  a.finished.then(() => { if (box._nxAnim !== a) return; box._nxAnim = null; box.style.display = on ? '' : 'none'; box.style.overflow = ''; box.inert = false; a.cancel(); }, () => {});
}

/* The same height ease for a list that is hidden with the hidden attribute (Hidden pages in the menu). ease false: it is just set, and any ease under way stops there. */
function hidToggle(el, on, ease) {
  const run = el._nxAnim, set = () => { el.hidden = !on; el.style.display = ''; el.style.overflow = ''; el.inert = false; };
  if (!ease) { if (run) { el._nxAnim = null; try { run.cancel(); } catch (e) {} } return set(); }
  if (on && !run) el.style.display = 'none';
  el.hidden = false; boxToggle(el, on);
  const a = el._nxAnim; if (!a) return set();
  a.finished.then(() => { if (!el._nxAnim) set(); }, () => {});
}

/* A change to the whole page (My view: Size) cross-fades (200ms, the same fade as Light and Dark). Reduced motion or no support: it just changes. */
function pageFade(change) {
  if (motionReduced() || !document.startViewTransition) return change();
  const t = document.startViewTransition(change); t.ready.catch(() => {}); t.finished.catch(() => {});   /* a newer change ends this fade early: nothing to report */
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
    if (motionOk(el)) { const sp = nxSpring(0.22); el.animate([{ opacity: 0, transform: 'translateY(' + (dir > 0 ? 4 : -4) + 'px)' }, { opacity: 1, transform: 'none' }], { duration: sp.duration, easing: sp.easing }); }
    else if (motionFadeOk(el)) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, easing: 'linear' });
  } catch (e) {}
}

/* ---------- Motion for the payment screens (Move, Void, Restore, Delete) ----------
   Same family: ease-out, no overshoot, nothing over ~300ms. Every one is a no-op when motion is reduced or unsupported (a fade stands in), and none of them waits for, or runs before, a database write:
   they run after the answer is in. */
/* Step 1 to step 2 of a dialog, in the same card. The card's height is measured before and after, and eases between the two (200ms); the new content arrives with a short rise (6px, 160ms).
   A second swap mid-way starts from where the card has got to. Reduced motion: no height change, a 120ms fade. change() does the actual swap and always runs. */
function modalSwap(bg, change) {
  const card = bg && bg.querySelector('.modal');
  if (!card || !motionOk(card) && !motionFadeOk(card)) return change();
  const body = card.querySelector('.modal-b');
  if (motionFadeOk(card)) { change(); try { card.animate([{ opacity: 0.45 }, { opacity: 1 }], { duration: 120, easing: 'linear' }); } catch (e) {} return; }
  let from; try { from = card.getBoundingClientRect().height / bodyZoom(); (card._nxSwap || { cancel() {} }).cancel(); } catch (e) { return change(); }
  change();
  try {
    const to = card.getBoundingClientRect().height / bodyZoom();
    if (body) body.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 160, easing: NX_MOVE });
    if (Math.abs(to - from) < 2) return;
    card.style.overflow = 'hidden';
    const a = card._nxSwap = card.animate([{ height: from + 'px' }, { height: to + 'px' }], { duration: 200, easing: NX_MOVE });
    const end = () => { if (card._nxSwap === a) { card._nxSwap = null; card.style.overflow = ''; } };
    a.finished.then(end, end);
  } catch (e) { card.style.overflow = ''; }
}

/* A payment row that has just changed (moved here, voided, restored): it eases in at its new place with a short tint that says "this one" (accent for a move or restore, red for a void),
   and the page scrolls it into view if it is off screen. kind 'void': the text also eases from full strength to the greyed colour. Reduced motion: the tint only, and no smooth scroll. */
function rowArrive(tr, kind) {
  if (!tr || !tr.isConnected) return;
  try { const r = tr.getBoundingClientRect(); if (r.top < 70 || r.bottom > innerHeight) tr.scrollIntoView({ block: 'center', behavior: motionReduced() ? 'auto' : 'smooth' }); } catch (e) {}
  if (!motionOk(tr) && !motionFadeOk(tr)) return;
  const cs = getComputedStyle(document.documentElement), tint = (cs.getPropertyValue(kind === 'void' ? '--nx-bad-weak' : '--nx-accent-weak') || '').trim();
  const cells = [...tr.children];
  try {
    if (!motionReduced()) {
      if (kind === 'move') tr.animate([{ opacity: 0, transform: 'translateX(-12px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: NX_MOVE });   /* arrives from the side it came from */
      if (kind === 'void') cells.slice(0, -1).forEach(td => td.animate([{ color: cs.getPropertyValue('--nx-ink').trim() }, { color: getComputedStyle(td).color }], { duration: 260, easing: NX_MOVE }));
    }
    if (tint) cells.forEach(td => td.animate([{ backgroundColor: tint }, { backgroundColor: 'transparent' }], { duration: 320, easing: NX_MOVE }));
  } catch (e) {}
}

/* Rows that stay when a list is drawn again glide from where they were to where they are (FLIP): a decided row has left and the ones below close the gap, 260ms ease-out, no overshoot.
   before = { key: offsetTop of the row before the redraw }, key is the row's data-rq. A row that was not there, or did not move, is left alone. Reduced motion or no support: they simply stand
   in their new place (the leaving row has already faded). Never run on a first paint: the caller only passes positions it noted just before a change the person made. */
function rowsFlip(rows, before) {
  if (!before || motionReduced()) return;
  (rows || []).forEach(r => {
    if (!motionOk(r)) return;
    const was = before[r.dataset.rq]; if (was == null || !r.offsetParent) return;
    const d = was - r.offsetTop;   /* offsetTop: where the row sits in its table, whatever else is moving on the page */
    if (Math.abs(d) < 2 || Math.abs(d) > 600) return;
    try { r.animate([{ transform: 'translateY(' + d + 'px)' }, { transform: 'none' }], { duration: 260, easing: NX_MOVE }); } catch (e) {}
  });
}
/* the positions rowsFlip() starts from, noted just before a redraw. A row still gliding counts from where it is on screen, so quick presses do not jump. */
function rowsNote(rows) {
  const at = {};
  (rows || []).forEach(r => { let y = 0; try { const t = getComputedStyle(r).transform; if (t && t !== 'none') y = new DOMMatrixReadOnly(t).m42; } catch (e) {} at[r.dataset.rq] = r.offsetTop + y; });
  return at;
}
