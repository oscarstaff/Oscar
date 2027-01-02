// The pets (23 Dec 2026): Pip, Yognose, Nekky, Ibby and Vipex come out to play after 10 quiet minutes and run home on any input.
// Runs the real pipeline/pl-pip.js and pipeline/pl-pipplay.js (and the pet part of pl-view.js) in a small fake page with a fake clock.
// Every rule in the build brief has a check below. Made-up names only, no network, no debug switch in the shipped code.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const read = f => fs.readFileSync(f, 'utf8');
const MIN = 60000;

/* ---------- a fake clock: timers and animations both run on it ---------- */
function clock() {
  const C = { now: 1_800_000_000_000, seq: 0, timers: new Map(), anims: new Set() };
  C.setTimeout = (f, ms) => { const id = ++C.seq; C.timers.set(id, { at: C.now + Math.max(0, ms || 0), f }); return id; };
  C.clearTimeout = id => { C.timers.delete(id); };
  C.flush = () => new Promise(r => setImmediate(r));
  /* run everything due up to now + ms, in time order. late: the computer was asleep, so a timer fires that much after it was due */
  C.go = async (ms, late) => {
    const end = C.now + ms;
    for (;;) {
      await C.flush(); await C.flush();
      let next = null, kind = '';
      for (const [id, t] of C.timers) if (t.at <= end && (!next || t.at < next.at)) { next = Object.assign({ id }, t); kind = 't'; }
      for (const a of C.anims) if (a.at <= end && (!next || a.at < next.at)) { next = a; kind = 'a'; }
      if (!next) break;
      C.now = Math.max(C.now, next.at + (late && kind === 't' ? late : 0)); late = 0;
      if (kind === 't') { C.timers.delete(next.id); next.f(); } else { C.anims.delete(next); next.done(); }
    }
    C.now = Math.max(C.now, end); await C.flush(); await C.flush();
  };
  return C;
}

/* ---------- a small fake page ---------- */
class El {
  constructor(tag, P) { this.tag = tag; this.P = P; this.attrs = {}; this.kids = []; this.parent = null; this.style = {}; this.cls = new Set(); this.dataset = {}; this.rect = { left: 0, top: 0, width: 0, height: 0 }; }
  get id() { return this.attrs.id || ''; } set id(v) { this.attrs.id = v; }
  get className() { return [...this.cls].join(' '); } set className(v) { this.cls = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get classList() { const c = this.cls; return { add: (...x) => x.forEach(y => c.add(y)), remove: (...x) => x.forEach(y => c.delete(y)), contains: x => c.has(x), toggle: (x, on) => { if (on === undefined ? !c.has(x) : on) c.add(x); else c.delete(x); } }; }
  get hidden() { return 'hidden' in this.attrs; } set hidden(v) { if (v) this.attrs.hidden = ''; else delete this.attrs.hidden; }
  setAttribute(k, v) { if (k === 'class') this.className = v; else this.attrs[k] = String(v); } getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  get firstChild() { return this.kids[0] || null; }
  set innerHTML(h) {   /* only the tags that matter here: elements with a class, and the first svg */
    this.kids.forEach(k => { k.parent = null; }); this.kids = []; const st = [this];
    for (const m of String(h).matchAll(/<(\/?)(\w+)([^>]*?)(\/?)>/g)) {
      if (m[1]) { if (st.length > 1) st.pop(); continue; }
      if (m[2] === 'rect') continue;
      const e = new El(m[2], this.P), c = /class="([^"]*)"/.exec(m[3]); if (c) e.className = c[1];
      e.parent = st[st.length - 1]; st[st.length - 1].kids.push(e); if (!m[4]) st.push(e);
    }
    this.html = String(h);
  }
  get innerHTML() { return this.html || ''; }
  appendChild(e) { if (e.parent) e.remove(); e.parent = this; this.kids.push(e); return e; }
  remove() { if (this.parent) this.parent.kids = this.parent.kids.filter(k => k !== this); this.parent = null; }
  all() { return this.kids.flatMap(k => [k, ...k.all()]); }
  querySelector(s) { return this.all().find(e => e.is(s)) || null; }
  querySelectorAll(s) { const q = s.split(','); return this.all().filter(e => q.some(x => e.is(x.trim()))); }
  get offsetWidth() { return (this.textContent || '').length * 8 + 24; } get offsetHeight() { return 30; }
  addEventListener(t, f) { (this.on = this.on || []).push({ t, f }); }
  fire(t, e = {}) { (this.on || []).filter(x => x.t === t).forEach(x => x.f(Object.assign({ type: t, isTrusted: true, detail: 1, pointerType: 'mouse' }, e))); }
  is(s) { return s[0] === '#' ? this.id === s.slice(1) : s[0] === '.' ? this.cls.has(s.slice(1)) : this.tag === s; }
  getBoundingClientRect() { const r = this.rect; return { left: r.left, top: r.top, width: r.width, height: r.height, right: r.left + r.width, bottom: r.top + r.height }; }
  getClientRects() { return this.style.display === 'none' || this.attrs.hidden !== undefined ? [] : [this.getBoundingClientRect()]; }
  animate(keys, o) {   /* the Web Animations API, run on the fake clock */
    const P = this.P, C = P.C; let res, rej; const finished = new Promise((a, b) => { res = a; rej = b; }); finished.catch(() => {});
    const inf = o && o.iterations === Infinity, rec = { at: inf ? Infinity : C.now + ((o && o.duration) || 0), done: () => res() };
    P.animCount++; P.lastKeys = keys; if (!inf) C.anims.add(rec);
    const an = { finished, cancel: () => { if (C.anims.delete(rec) || inf) rej(new Error('AbortError')); }, keys, el: this, o };
    P.anims.push(an); return an;
  }
}
function page(o = {}) {
  const C = clock(), P = { C, anims: [], animCount: 0, store: Object.assign({}, o.store), warns: [], listeners: { win: [], doc: [] } };
  const body = new El('body', P), app = new El('div', P); app.id = 'app'; body.appendChild(app);
  for (const id of ['mfa', 'lock', '__gate']) { const e = new El('div', P); e.id = id; e.hidden = true; body.appendChild(e); }
  const fab = new El('button', P); fab.id = 'nexiFab'; fab.className = 'nx-nexifab'; fab.rect = { left: 1300, top: 720, width: 52, height: 52 }; body.appendChild(fab);
  const find = s => s === 'body' ? body : body.all().find(e => s[0] === '#' ? e.id === s.slice(1) : e.cls.has(s.slice(1))) || null;
  const add = (list, t, f, opt) => list.push({ t, f, opt });
  const del = (list, t, f) => { const i = list.findIndex(x => x.t === t && x.f === f); if (i > -1) list.splice(i, 1); };
  const document = { hidden: !!o.hidden, body, createElement: t => new El(t, P), getElementById: id => find('#' + id), querySelector: s => find(s),
    addEventListener: (t, f, opt) => add(P.listeners.doc, t, f, opt), removeEventListener: (t, f) => del(P.listeners.doc, t, f) };
  const localStorage = { getItem: k => (k in P.store ? P.store[k] : null), setItem: (k, v) => { P.store[k] = String(v); P.wrote = (P.wrote || []).concat(k); }, removeItem: k => { delete P.store[k]; } };
  const ctx = { console: { log() {}, warn: (...a) => P.warns.push(a), error: (...a) => P.warns.push(a) }, Math: Object.create(Math), Date: { now: () => C.now }, JSON, Object, Array, Promise, Number, String, Map, Set,
    setTimeout: C.setTimeout, clearTimeout: C.clearTimeout, document, localStorage, innerWidth: o.w || 1366, innerHeight: o.h || 800,
    matchMedia: q => ({ matches: /reduce/.test(q) ? !!o.reduce : false }), getComputedStyle: () => ({ transform: 'none' }),
    addEventListener: (t, f, opt) => add(P.listeners.win, t, f, opt), removeEventListener: (t, f) => del(P.listeners.win, t, f),
    bodyZoom: () => o.zoom || 1, modalStack: [], locked: false, HRS: { locked: false }, $$: () => [], ME: { name: o.me || 'Sanskar Pokharel' }, esc: s => String(s) };
  P.audio = []; P.noises = 0;   /* a fake browser sound: counts what was made and started */
  const node = () => ({ connect() {}, disconnect() {}, start() { P.noises++; }, stop() {}, frequency: { value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} }, gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, Q: { value: 0 } });
  ctx.AudioContext = class { constructor() { this.state = 'suspended'; this.currentTime = 0; this.sampleRate = 100; P.audio.push(this); } resume() { this.state = 'running'; return Promise.resolve(); } suspend() { this.state = 'suspended'; return Promise.resolve(); } close() { this.state = 'closed'; return Promise.resolve(); }
    createOscillator() { return node(); } createGain() { return node(); } createBiquadFilter() { return node(); } createBufferSource() { return node(); } createBuffer(a, n) { return { getChannelData: () => new Array(n).fill(0) }; } };
  let seed = 7; ctx.Math.random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  ctx.window = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
  vm.runInContext(read('pipeline/pl-pip.js'), ctx, { filename: 'pl-pip' });
  if (o.view) vm.runInContext(viewPart(), ctx, { filename: 'pl-view' });
  if (!o.noPlay) vm.runInContext(read('pipeline/pl-pipplay.js'), ctx, { filename: 'pl-pipplay' });
  Object.assign(P, { ctx, body, app, fab, document, r: s => vm.runInContext(s, ctx) });
  P.layer = () => find('#petLayer');
  P.stage = () => P.r('PLAY.stage');
  P.fire = (t, e = {}, where = 'win') => P.listeners[where].filter(x => x.t === t).forEach(x => x.f(Object.assign({ type: t, isTrusted: true, screenX: 0, screenY: 0, preventDefault() { P.prevented = true; }, stopPropagation() { P.stopped = true; } }, e)));
  P.move = (x, y) => P.fire('pointermove', { screenX: x, screenY: y });
  P.hide = on => { document.hidden = on; P.fire('visibilitychange', {}, 'doc'); };
  P.timers = () => C.timers.size - (o.noPlay || !C.timers.has(P.r('PR.mt')) ? 0 : 1);   /* the muttering has one long timer of its own (tests 26) */
  P.pop = () => find('#petPop'); P.say = () => { const b = P.pop() && P.pop().querySelector('.pr-say'); return b ? b.textContent : null; };
  if (!o.noPlay && !o.visits) P.r('petRoam = () => "away"');   /* tests 1 to 28 are about coming out when nobody is there; visits while someone works have their own (29 on) */
  if (!o.noInit) P.r('petPlayInit(document.getElementById("nexiFab"))');
  return P;
}
/* only the pet part of pl-view.js: loading, saving and resetting */
function viewPart() {
  const s = read('pipeline/pl-view.js'), cut = (a, b) => { const i = s.indexOf(a), j = s.indexOf(b, i); assert.ok(i > -1 && j > i, a); return s.slice(i, j); };
  return 'const VW = { d: {}, blocked: false, panel: null, bound: false };\nconst VW_SIZES = [["small"],["medium"],["large"]];\nfunction viewKey() { return "yl_view_Test Staff"; }\nfunction viewSaveNote() {}\nfunction viewApply() {}\nfunction pageFade(f) { f(); }\nfunction navBuild() {}\n' +
    cut('function viewLoad()', 'function viewCanSave()') + cut('/* the pet (pet:', 'function viewNameCheck') .replace(/\/\* a new name[\s\S]*/, '') + cut('function viewReset()', '\n');
}
let n = 0; const T = async (name, f) => { await f(); n++; console.log('ok  ' + name); };
const out = P => !!P.layer();

await T('1. nothing before 10 quiet minutes; out at 10', async () => {
  const P = page(); await P.C.go(9 * MIN + 59000); assert.equal(out(P), false); assert.equal(P.stage(), 'wait');
  await P.C.go(1000); assert.ok(out(P)); assert.equal(P.stage(), 'play'); assert.equal(P.layer().dataset.pet, 'pip'); assert.ok(P.fab.cls.has('pet-out'));
});
await T('2. trusted pointer, key, touch and wheel count; a pointermove that did not move, untrusted events and scrolling do not', async () => {
  const P = page(); await P.C.go(5 * MIN); P.move(10, 10); await P.C.go(9 * MIN); assert.equal(out(P), false, 'the move restarted the 10 minutes');
  P.move(10, 10); P.fire('keydown', { isTrusted: false }); await P.C.go(MIN + 1000); assert.ok(out(P), 'same place and untrusted do not count');
  for (const t of ['pointermove', 'pointerdown', 'keydown', 'touchstart', 'touchmove', 'wheel']) assert.ok(P.listeners.win.some(x => x.t === t && x.opt && x.opt.capture && x.opt.passive), t + ' listened, capture and passive');
  assert.ok(!P.listeners.win.concat(P.listeners.doc).some(x => x.t === 'scroll'), 'no scroll listener');
  assert.doesNotMatch(read('pipeline/pl-pipplay.js'), /addEventListener\('scroll'/);
});
await T('3. any input sends it home within a second: a fright, then a dash; the click is untouched', async () => {
  for (const t of ['pointerdown', 'keydown', 'touchstart', 'touchmove', 'wheel']) {
    const P = page(); await P.C.go(10 * MIN + 5000); assert.ok(out(P));
    P.prevented = P.stopped = false; P.fire(t); assert.equal(P.stage(), 'home'); assert.equal(P.prevented, false); assert.equal(P.stopped, false);
    assert.doesNotMatch(read('pipeline/pl-pipplay.js'), /preventDefault|stopPropagation|\.focus\(|\.blur\(/, 'nothing held up, no focus change');
    assert.ok(P.layer().querySelector('.pet-me').cls.has('pet-caught'), 'the fright shows first');
    await P.C.go(P.r('PLAY_MS.home')); assert.equal(out(P), false, t); assert.ok(P.r('PLAY_MS.home') <= 1000); assert.equal(P.fab.cls.has('pet-out'), false); assert.equal(P.stage(), 'wait');
    await P.C.go(9 * MIN); assert.equal(out(P), false, 'a fresh 10 minutes');
  }
  const P = page(); await P.C.go(10 * MIN + 5000); P.move(500, 300); await P.C.go(P.r('PET_MS.fright') + 5); assert.ok(P.anims.some(a => a.keys.length === 3 && a.o.duration <= P.r('PET_MS.dash')), 'the dash home is its own animation');
});
await T('4. the layer never takes a click, is hidden from screen readers and print, and causes no scrollbars', async () => {
  const P = page(); await P.C.go(10 * MIN + 1000); const L = P.layer();
  assert.equal(L.getAttribute('aria-hidden'), 'true'); assert.ok(L.cls.has('nx-noprint'));
  const css = read('nex.html'); assert.match(css, /#petLayer\{position:fixed;left:0;top:0;z-index:8001;overflow:hidden;pointer-events:none;contain:strict\}/);
  assert.match(css, /#petLayer \*\{pointer-events:none\}/); assert.match(css, /@media print\{#petLayer\{display:none!important\}\}/);
  assert.equal(L.style.width, '1366px'); assert.equal(L.style.height, '800px');
});
await T('5. never shows over a dialog, the tour, a lock or sign-in screen, or a hidden app; leaves within 1 second', async () => {
  const blocks = {
    dialog: P => { P.ctx.modalStack.push({}); }, tour: P => { const t = new El('div', P); t.className = 'nx-tour'; P.body.appendChild(t); },
    mfa: P => { P.document.getElementById('mfa').hidden = false; }, lock: P => { P.document.getElementById('lock').hidden = false; }, gate: P => { P.document.getElementById('__gate').hidden = false; },
    hrsLock: P => { const e = new El('div', P); e.id = 'hrsLock'; P.body.appendChild(e); }, ogPanel: P => { const e = new El('div', P); e.id = 'ogPanel'; P.body.appendChild(e); },
    ogCover: P => { const e = new El('div', P); e.id = 'ogCover'; P.body.appendChild(e); }, app: P => { P.app.hidden = true; }, hours: P => { P.ctx.HRS.locked = true; }
  };
  for (const [k, f] of Object.entries(blocks)) {
    const P = page(); f(P); await P.C.go(25 * MIN); assert.equal(out(P), false, k + ': never shows');
    const Q = page(); await Q.C.go(10 * MIN + 1000); assert.ok(out(Q)); f(Q); await Q.C.go(1000); assert.equal(out(Q), false, k + ': gone within a second');
  }
  const P = page(); const g = P.document.getElementById('__gate'); g.hidden = false; g.style.display = 'none'; await P.C.go(10 * MIN + 1000); assert.ok(out(P), 'a gate that is not shown does not block');
});
await T('6. signing out or locking removes it at once; after sign-out it never returns', async () => {
  const P = page(); await P.C.go(10 * MIN + 1000); P.ctx.locked = true; P.r('petStop()'); assert.equal(out(P), false); assert.equal(P.stage(), 'off'); assert.equal(P.timers(), 0);
  await P.C.go(60 * MIN); assert.equal(out(P), false);
  const Q = page(); await Q.C.go(10 * MIN + 1000); Q.r('petStop()'); assert.equal(out(Q), false); Q.ctx.HRS.locked = true; await Q.C.go(30 * MIN); assert.equal(out(Q), false, 'not over the opening-hours lock');
  const s = x => read('pipeline/' + x); assert.match(s('pl-core.js'), /function endSession[\s\S]{0,1500}petStop\(\)/); assert.match(s('pl-lock.js'), /if \(first\) \{[^\n]*petStop\(\)/);
});
await T('7. the 72-hour sign-out is left alone: the shared stamp is only read', async () => {
  const P = page({ store: { oscars_idle_last: String(1_800_000_000_000) } }); await P.C.go(12 * MIN); P.fire('keydown'); await P.C.go(12 * MIN);
  assert.deepEqual(P.wrote || [], []); assert.doesNotMatch(read('pipeline/pl-pipplay.js'), /setItem|removeItem/);
});
await T('8. activity in another tab counts; a stamp far in the future does not', async () => {
  const P = page(); await P.C.go(8 * MIN); P.store.oscars_idle_last = String(P.C.now); await P.C.go(3 * MIN); assert.equal(out(P), false); await P.C.go(7 * MIN + 1000); assert.ok(out(P));
  P.store.oscars_idle_last = String(P.C.now + 1000); await P.C.go(1000); assert.equal(P.stage(), 'home', 'another tab was used: home');
  P.store.oscars_idle_last = String(P.C.now); P.fire('storage', { key: 'oscars_idle_last' });
  const Q = page({ store: { oscars_idle_last: String(1_800_000_000_000 + 90 * MIN) } }); await Q.C.go(10 * MIN + 1000); assert.ok(out(Q), 'a stamp more than 60 seconds ahead is ignored');
  const R = page(); await R.C.go(10 * MIN + 1000); R.store.oscars_idle_last = String(R.C.now); R.fire('storage', { key: 'oscars_idle_last' }); assert.equal(R.stage(), 'home', 'the storage event sends it home straight away');
});
await T('9. a hidden tab removes it and stops its timers; coming back starts a fresh 10 minutes', async () => {
  const P = page(); await P.C.go(10 * MIN + 1000); P.hide(true); assert.equal(out(P), false); assert.equal(P.timers(), 0); assert.equal(P.stage(), 'off');
  await P.C.go(30 * MIN); P.hide(false); await P.C.go(9 * MIN); assert.equal(out(P), false); await P.C.go(MIN + 1000); assert.ok(out(P));
  const Q = page({ hidden: true }); await Q.C.go(20 * MIN); assert.equal(out(Q), false); assert.equal(Q.timers(), 0);
});
await T('10. a computer waking from sleep does not bring it out', async () => {
  const P = page(); await P.C.go(10 * MIN + 5000, 3 * 3600000); assert.equal(out(P), false); assert.equal(P.stage(), 'wait'); await P.C.go(9 * MIN); assert.equal(out(P), false); await P.C.go(MIN + 1000); assert.ok(out(P));
  const Q = page(); await Q.C.go(10 * MIN + 1000); assert.ok(out(Q)); await Q.C.go(1000, 2 * 3600000); assert.equal(out(Q), false, 'out, then the computer slept: gone');
});
await T('11. reduced motion: it sleeps still beside the button', async () => {
  const P = page({ reduce: true }); await P.C.go(10 * MIN + 1000); assert.ok(out(P)); assert.equal(P.stage(), 'still');
  const me = P.layer().querySelector('.pet-me'); assert.ok(me.cls.has('zz'), 'asleep'); assert.match(me.style.transform, /translate\(/);
  assert.ok(!P.anims.some(a => a.el === me), 'no movement'); await P.C.go(20 * MIN); assert.equal(P.stage(), 'still');
  P.fire('keydown'); await P.C.go(1); assert.equal(out(P), false, 'goes at once, no run');
});
await T('12. it plays about 75 seconds, naps 2 to 4 minutes, and after 30 minutes plays once every 10', async () => {
  const P = page(); await P.C.go(10 * MIN + 100); const t0 = P.C.now; const log = [];
  let last = P.stage(); for (let i = 0; i < 70 * 60 + 5; i++) { await P.C.go(1000); const s = P.stage(); if (s !== last) { log.push([s, P.C.now - t0]); last = s; } if (P.C.now - t0 > 70 * MIN) break; }
  assert.equal(log[0][0], 'rest'); assert.ok(log[0][1] >= 75000 && log[0][1] < 77000, 'first play about 75 s');
  assert.equal(log[1][0], 'play'); const nap = log[1][1] - log[0][1]; assert.ok(nap >= 2 * MIN && nap <= 4 * MIN + 1000, 'nap 2 to 4 minutes: ' + nap);
  const plays = log.filter(x => x[0] === "play" && x[1] >= 31 * MIN).map(x => x[1]); assert.ok(plays.length >= 3, JSON.stringify(log));
  for (let i = 1; i < plays.length; i++) assert.ok(Math.abs(plays[i] - plays[i - 1] - 10 * MIN) < 2000, 'every 10 minutes after 30');
  assert.ok(P.timers() <= 2, 'one timer for the clock, one for the pet');
});
await T('13. light on the computer: one clock timer, movement by transform only', async () => {
  const P = page(); await P.C.go(5 * MIN); assert.equal(P.timers(), 1); await P.C.go(5 * MIN + 1000);
  const keys = P.anims.flatMap(a => a.keys); assert.ok(keys.length); for (const k of keys) for (const p of Object.keys(k)) assert.ok(['transform', 'opacity', 'offset'].includes(p), 'animates ' + p);
  assert.doesNotMatch(read('pipeline/pl-pipplay.js'), /setInterval|requestAnimationFrame/);
});
await T('14. no leftovers after 50 starts and stops', async () => {
  const P = page(); const lw = P.listeners.win.length, ld = P.listeners.doc.length;
  for (let i = 0; i < 50; i++) { await P.C.go(10 * MIN + 3000); assert.ok(out(P), 'start ' + i); P.fire(i % 2 ? 'keydown' : 'pointerdown'); await P.C.go(1100); assert.equal(out(P), false, 'stop ' + i); }
  assert.equal(P.listeners.win.length, lw); assert.equal(P.listeners.doc.length, ld); assert.equal(P.body.all().filter(e => e.id === 'petLayer').length, 0);
  assert.equal(P.timers(), 1); assert.equal(P.C.anims.size, 0); assert.equal(P.fab.cls.has('pet-out'), false); assert.deepEqual(P.warns, []);
  P.r('petPlayInit(document.getElementById("nexiFab"))'); assert.equal(P.listeners.win.length, lw, 'init twice binds once');
});
await T('15. if the pets file does not load, Yatra still opens and the helper is Pip', async () => {
  const html = read('nex.html'); assert.match(html, /'pl-pip','pl-pipplay','pl-motion'/); assert.match(html, /if\(n==='pl-pipplay'\)\{try\{console\.warn\([^)]*\);\}catch\(e\)\{\} return;\}/);
  assert.match(read('pipeline/pl-pip.js'), /if \(typeof petPlayInit === 'function'\) \{ try \{ petPlayInit\(fab\); \} catch/);
  const P = page({ noPlay: true, noInit: true, view: true, store: { 'yl_view_Test Staff': '{"pet":"ibby"}' } }); P.r('viewLoad()');
  assert.equal(P.r('petName()'), 'Pip', 'no pictures for Ibby: Pip'); assert.match(P.r('petFace()'), /class="pip /);
  const s = read('pipeline/pl-core.js') + read('pipeline/pl-lock.js'); assert.match(s, /typeof petStop === 'function'/);
});
await T('16. each person picks their pet in My view and can switch pets off; Reset brings back Pip, switched on', async () => {
  const P = page({ view: true, store: { 'yl_view_Test Staff': '{"pet":"nekky"}' } }); P.r('viewLoad()');
  assert.equal(P.r('petName()'), 'Nekky'); assert.match(P.r('petFace()'), /class="pip pet-face/);
  P.r('viewPet("pet", "ibby")'); assert.equal(JSON.parse(P.store['yl_view_Test Staff']).pet, 'ibby'); assert.equal(P.fab.getAttribute('aria-label'), 'Pat Ibby, your pet');
  await P.C.go(10 * MIN + 1000); assert.equal(P.layer().dataset.pet, 'ibby');
  P.r('viewPet("pet", "yognose")'); assert.equal(out(P), false, 'a new pick takes the old pet away'); await P.C.go(10 * MIN + 1000); assert.equal(P.layer().dataset.pet, 'yognose');
  P.r('viewPet("pets", "off")'); await P.C.go(1000); assert.equal(out(P), false); await P.C.go(30 * MIN); assert.equal(out(P), false, 'switched off');
  P.r('viewReset()'); assert.equal(P.store['yl_view_Test Staff'], undefined); assert.equal(P.r('petName()'), 'Pip'); assert.equal(P.r('petOn()'), true);
  for (const bad of ['{"pet":"cat"}', '{"pet":"<b>"}', '{"pet":7,"pets":"maybe"}', '{"pets":true}']) { P.store['yl_view_Test Staff'] = bad; P.r('viewLoad()'); assert.equal(P.r('petName()'), 'Pip', bad); assert.equal(P.r('petOn()'), true, bad); }
});
await T('16b. every pet is for everyone, but Nexi is one person’s own: nobody else is offered her, or has her even if it was saved', async () => {
  const P = page({ view: true }), Q = page({ view: true, me: 'Asha Sample' }); assert.equal(P.r('PETS.length'), 9);
  for (const p of P.r('PETS')) { assert.equal(P.r('petHas("' + p.id + '")'), true, p.id); assert.equal(Q.r('petHas("' + p.id + '")'), p.id !== 'nexi', p.id); Q.r('VW.d.pet = "' + p.id + '"'); assert.equal(Q.r('petName()'), p.id === 'nexi' ? 'Pip' : p.name); }
  assert.match(read('pipeline/pl-view.js'), /PETS\.filter\(p => petHas\(p\.id\)\)/);
});
await T('17. the chosen pet: name, button and greeting', async () => {
  const P = page({ view: true }); P.r('VW.d.pet = "ibby"');
  assert.equal(P.r('petWords("What can I ask Pip?")'), 'What can I ask Ibby?'); assert.equal(P.r("petWords('Pip’s panel')"), 'Ibby’s panel'); assert.equal(P.r('petWords("Pipeline")'), 'Pipeline');
  assert.match(read('pipeline/pl-pip.js'), /fab\.innerHTML = petFace\(\);/);
  assert.match(read('pipeline/pl-pip.js'), /'! I am ' \+ petName\(\) \+ '\.', 6500/);
  assert.match(read('pipeline/pl-batches.js'), /nx-pipask">' \+ petFace\(\)/); assert.match(read('pipeline/pl-batches.js'), /toast\(petName\(\) \+ ' will ask again on '/);
});
await T('18. the drawings: nine pets, a button face each, Pip keeps his own button, and his full body has its own head', async () => {
  const P = page();
  for (const id of ['pip', 'yognose', 'nekky', 'ibby', 'vipex', 'beaky', 'gappy', 'snowflake', 'nexi']) { const A = P.r('PET_ART.' + id); for (const p of ['walk', 'run', 'stand', 'sleep', 'fright']) assert.ok(A.pose[p], id + ' ' + p); assert.ok(A.fps.fright, id); for (const k of A.order) assert.equal(typeof A.acts[k], 'function', id + ' ' + k); }
  for (const id of ['yognose', 'nekky', 'ibby', 'vipex', 'beaky', 'gappy', 'snowflake', 'nexi']) assert.match(P.r('petFace("", "' + id + '")'), new RegExp('^<svg class="pip pet-face pet-' + id + ' " viewBox="[\\d ]+"'));
  assert.equal(P.r('petFace("", "pip")'), P.r('pipSVG("")'), "Pip's button picture is unchanged");
  const src = read('pipeline/pl-pipplay.js').replace(/\/\*[\s\S]*?\*\//g, ''); assert.doesNotMatch(src, /PIP_MAP/, 'the full body never uses the button picture (its bottom rows are paws on the rim)');
  for (const id of ['yognose', 'vipex']) { const sp = P.r('PET_ART.' + id + '.sp'); assert.ok(sp[0] <= 50 && sp[1] <= 130, id + ': the snakes take it slowly'); }
  const head = P.r('PP_HEAD'); assert.equal(head.length, 20); const frame = P.r('PP_POSE.stand()[0]'); assert.equal(frame.length, 58); assert.equal(frame[0].length, 72);
  const cells = frame.flat(); assert.ok(cells.includes('w'), 'white chest patch'); assert.ok(cells.includes('T') && cells.includes('L'), 'tan legs and chest');
});
await T('19. phone and zoom: smaller on a phone, and placed in page pixels at 70%, 85% and 100%', async () => {
  for (const z of [0.7, 0.85, 1]) {
    const P = page({ zoom: z }); await P.C.go(10 * MIN + 1000); assert.ok(Math.abs(parseFloat(P.layer().style.width) - 1366 / z) < 0.01, 'layer in page pixels');
    const first = P.anims.find(a => a.el.cls && a.el.cls.has('pet-me')); const m = /translate\((-?\d+)px,(-?\d+)px\)/.exec(first.keys[0].transform);
    assert.ok(Math.abs(Number(m[1]) - Math.round((1326 / z) - 90)) <= 1, 'starts at the button, in page pixels: ' + z);
  }
  const Q = page({ w: 375, h: 667 }); await Q.C.go(10 * MIN + 1000); assert.equal(Q.layer().querySelector('.pet-me').style.width, '108px', 'phone size');
  const S = page(); S.body.rect = { left: 0, top: 0, width: 1351, height: 800 }; await S.C.go(10 * MIN + 1000); assert.equal(S.layer().style.width, '1351px', 'not under the scrollbar');
  assert.match(read('nex.html'), /html\[data-theme\$="-dark"\] #petLayer \.pet-me,html\[data-theme\$="-dark"\] #petLayer \.pet-prop\{filter:drop-shadow\(0 0 1px/);
});
await T('20. a broken drawing takes the pet away and Yatra carries on', async () => {
  const P = page(); P.r('PET_ART.pip.acts.wander = async () => { throw new Error("drawing broke"); }'); await P.C.go(10 * MIN + 3000);
  assert.equal(out(P), false); assert.equal(P.stage(), 'wait'); assert.equal(P.warns.length, 1);
});
await T('21. wired into the build: the version bump, the CI job, and the architecture notes', async () => {
  assert.match(read('index.html'), /nex\.html\?v=413/); assert.match(read('.github/workflows/check.yml'), /test-pipplay\.mjs/); assert.match(read('docs/ARCHITECTURE.md'), /`pl-pipplay`/);
  assert.doesNotMatch(read('pipeline/pl-pipplay.js'), /debug|PET_DEBUG|\?pets=/i, 'no debug switch shipped');
});
await T('22. Yognose, Nekky, Ibby and Vipex have Pip’s life on the button: eyes that look and blink, a reaction on hover, and a nap', async () => {
  const P = page(); const css = read('nex.html');
  for (const id of ['yognose', 'nekky', 'ibby', 'vipex', 'beaky', 'gappy', 'snowflake', 'nexi']) {
    const svg = P.r('petFace("", "' + id + '")'), parts = P.r('JSON.stringify(petFaceParts("' + id + '"))'), F = JSON.parse(parts), cells = g => g.flat().filter(c => c !== '.').length;
    for (const g of ['pip-b', 'pet-awake', 'pip-eyes', 'pip-shut', 'pip-tongue', 'pet-nap']) assert.ok(svg.includes('class="' + g + '"'), id + ' ' + g);
    assert.ok(cells(F.eyes) > 0, id + ': pupils to follow the pointer'); assert.ok(cells(F.shut) > 0, id + ': eyes that close'); assert.ok(cells(F.perk) > 0, id + ': a reaction');
    F.eyes.forEach((r, y) => r.forEach((c, x) => { if (c !== '.') assert.equal(F.base[y][x], 'e', id + ': the eye shows under a pupil that moves'); }));
    const box = P.r('PET_FACE.' + id + '.box'), [tx, ty, k] = F.fit; let x0 = 99, x1 = -1, y0 = 99, y1 = -1;
    F.nap.forEach((r, y) => r.forEach((c, x) => { if (c !== '.') { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } }));
    assert.ok(k > 0 && k <= 1); assert.ok(tx + x0 * k >= box[0] - .01 && tx + (x1 + 1) * k <= box[0] + box[2] + .01, id + ': the nap fits across'); assert.ok(ty + y0 * k >= box[1] - .01 && ty + (y1 + 1) * k <= box[1] + box[3] + .01, id + ': the nap fits down');
  }
  assert.match(css, /\.pet-face \.pet-nap\{display:none\}/); assert.match(css, /\.pet-face\.sleep \.pet-nap\{display:inline\}/); assert.match(css, /\.pet-face\.sleep \.pet-awake\{display:none\}/);
  assert.match(css, /\.pip\.perk \.pip-tongue\{display:inline\}/); assert.match(css, /\.pip\.blink \.pip-shut,\.pip\.sleep \.pip-shut\{display:inline\}/);
  assert.match(css, /prefers-reduced-motion:reduce\)\{[^}]*\.pet-yognose\.perk \.pip-tongue\{animation:none\}/);
  const pip = read('pipeline/pl-pip.js'); assert.match(pip, /const all = \(\) => \$\$\('\.pip'\)/, 'pipLife reaches every .pip, so the other pets blink, perk and sleep the same way');
});
await T('23. pointing at the button: a trick with a bubble, never the same twice running; leaving lets it finish; touch does nothing', async () => {
  for (const id of ['pip', 'yognose', 'nekky', 'ibby', 'vipex', 'beaky', 'gappy', 'snowflake', 'nexi']) {
    const P = page({ view: true }); P.r('VW.d.pet = "' + id + '"'); const L = P.r('PET_TRICKS.' + id); assert.equal(L.length, 4); for (const k of L) { assert.ok(P.r('PET_ART.' + id + '.pose["' + k[0] + '"]'), id + ' ' + k[0]); assert.ok(P.r('PET_ART.' + id + '.fps["' + k[0] + '"]')); assert.equal(P.r('typeof PET_NOISE["' + k[2] + '"]'), 'function', k[2]); }
    let last = null; const seen = new Set(); P.fab.fire('pointerenter');
    let told = 0; for (let i = 0; i < 400; i++) { await P.C.go(100); const s = P.say(); if (s && s !== last) { seen.add(s); told++; } last = s; if (P.pop()) assert.ok(P.r('PR.pop.ans.length') <= 3, 'old pictures are let go'); }
    assert.equal(told, 8, 'a parked mouse: 8 tricks, then it rests'); assert.equal(P.pop(), null); assert.ok(seen.size >= 3, id + ' varies'); P.fab.fire('pointerleave'); P.fab.fire('pointerenter'); await P.C.go(300); assert.ok(P.fab.cls.has('pr-up'), 'pointed at again'); assert.deepEqual(P.warns, []);
    const runs = []; for (let i = 0; i < 60; i++) { P.r('prNext(PR.over)'); runs.push(P.r('PR.last.' + id)); } for (let i = 1; i < runs.length; i++) assert.notEqual(runs[i], runs[i - 1]);
    P.fab.fire('pointerleave'); assert.ok(P.pop(), 'the trick is finished first'); await P.C.go(4000); assert.equal(P.pop(), null); assert.equal(P.fab.cls.has('pr-up'), false, 'the button has its face back'); assert.equal(P.timers(), 1);
  }
  const P = page(); P.fab.fire('pointerenter', { pointerType: 'touch' }); await P.C.go(1000); assert.equal(P.pop(), null);
  P.fab.fire('pointerenter'); await P.C.go(100); P.fab.fire('pointerleave'); await P.C.go(1000); assert.equal(P.pop(), null, 'a quick pass does nothing');
});
await T('24. a press gets a thank-you with hearts, from a mouse, a finger or the keyboard; five fast ones get a pet that has had enough; there is no help panel', async () => {
  for (const e of [{}, { detail: 0 }, { pointerType: 'touch' }]) { const P = page(); P.fab.fire('pointerdown', e); P.fab.fire('click', e); assert.equal(P.say(), P.r('PET_PETTED.pip[1]')); assert.equal(P.pop().querySelectorAll('.pr-heart').length, 4); await P.C.go(3000); assert.equal(P.pop(), null); }
  const Q = page(); for (let i = 0; i < 5; i++) { Q.fab.fire('click'); await Q.C.go(100); } assert.equal(Q.say(), Q.r('PET_POKED.pip[1]'), 'had enough');
  const N = page(); N.fab.fire('click', { isTrusted: false }); assert.equal(N.pop(), null); assert.doesNotMatch(read('nex.html') + read('pipeline/pl-pip.js') + read('pipeline/pl-pipplay.js'), /nexiPanel|pl-faq|pl-piplook|pl-help|get stuck/);
});
await T('25. sound is off to start with: nothing is even made; on, it plays, is saved, and Reset switches it off', async () => {
  const P = page({ view: true }); P.r('viewLoad()'); P.fab.fire('pointerenter'); await P.C.go(12 * MIN); assert.equal(P.audio.length, 0); P.fab.fire('pointerleave');
  P.r('viewPet("petsound", "on")'); assert.equal(JSON.parse(P.store['yl_view_Test Staff']).petsound, 'on'); assert.equal(P.r('petSoundOn()'), true); await P.C.go(4000);
  P.fire('keydown'); await P.C.go(2000); P.fab.fire('pointerenter'); await P.C.go(400); assert.equal(P.audio.length, 1); assert.ok(P.noises > 0); assert.equal(P.audio[0].state, 'running');
  P.hide(true); assert.equal(P.audio[0].state, 'suspended', 'silent in a hidden tab'); assert.equal(P.pop(), null); const n = P.noises; await P.C.go(30 * MIN); assert.equal(P.noises, n);
  P.r('viewReset()'); assert.equal(P.r('petSoundOn()'), false); for (const k of P.r('Object.keys(PET_NOISE)')) assert.match(k, /^[a-z]+$/);
  P.store['yl_view_Test Staff'] = '{"petsound":true}'; P.r('viewLoad()'); assert.equal(P.r('petSoundOn()'), false, 'only "on" counts');
  const v = read('pipeline/pl-view.js'); assert.match(v, /id="vwNoise"/); assert.match(v, /if \(t\.checked\) petHello\(\);/);
});
await T('26. muttering: about every 15 to 20 minutes, only when someone is there and nothing is in the way', async () => {
  const run = async (f, o) => { const P = page(o); if (f) f(P); let k = 0, was = null, at = []; for (let i = 0; i < 61 * 60; i++) { if (!P.idle && i % 30 === 0) P.fire('keydown'); await P.C.go(1000); const s = P.say(); if (s && !was) { k++; at.push(i); } was = s; } return { k, at, P }; };
  const A = await run(); assert.ok(A.k >= 3 && A.k <= 4, 'in an hour: ' + A.k); for (let i = 1; i < A.at.length; i++) assert.ok(A.at[i] - A.at[i - 1] >= 899 && A.at[i] - A.at[i - 1] <= 1202);
  assert.equal((await run(P => { P.ctx.modalStack.push({}); })).k, 0, 'a dialog'); assert.equal((await run(P => { P.r('VW.d.pets = "off"'); }, { view: true })).k, 0, 'switched off');
  const I = page(); let m = 0; for (let i = 0; i < 200; i++) { await I.C.go(20000); if (I.pop()) m++; } assert.equal(m, 0, 'nobody there');
  const O = page({ view: true }); O.r('VW.d.pets = "off"'); O.fab.fire('pointerenter'); await O.C.go(500); assert.ok(O.pop(), 'pointing still works with play switched off');
});
await T('27. a dialog, a lock or signing out takes it away at once, sound too; anything else within a moment; the shared stamp is never written', async () => {
  const up = async () => { const P = page({ view: true }); P.r('VW.d.petsound = "on"'); P.fab.fire('pointerenter'); await P.C.go(400); assert.ok(P.pop()); return P; };
  let P = await up(); P.r('petHush()'); assert.equal(P.pop(), null); assert.equal(P.audio[0].state, 'suspended'); assert.match(read('pipeline/pl-ui.js'), /petHush\(\)/);
  P = await up(); P.ctx.locked = true; P.r('petStop()'); assert.equal(P.pop(), null); assert.equal(P.audio[0].state, 'closed'); assert.equal(P.C.timers.size, 0); await P.C.go(60 * MIN); assert.equal(P.pop(), null);
  P = await up(); const og = new El('div', P); og.id = 'ogPanel'; P.body.appendChild(og); await P.C.go(200); assert.equal(P.pop(), null, 'the red sign-out panel');
  P = await up(); assert.deepEqual(P.wrote || [], []); assert.equal(P.pop().getAttribute('aria-hidden'), 'true'); assert.ok(P.pop().cls.has('nx-noprint')); assert.match(read('nex.html'), /#petPop\{[^}]*pointer-events:none/);
  assert.doesNotMatch(read('pipeline/pl-pipplay.js'), /XMLHttp|sendBeacon|https?:/, 'nothing leaves the browser'); assert.deepEqual(read('pipeline/pl-pipplay.js').match(/fetch\([^)]*/g), ["fetch('pet-sounds/' + k + '.mp3?v=' + PET_SND.v"], 'only its own sound files are read');
});
await T('28. out playing it says its noises; reduced motion gets a still picture and a bubble; 50 visits leave nothing behind; it stays on screen', async () => {
  const P = page({ view: true }); P.r('VW.d.pet = "yognose"'); await P.C.go(10 * MIN); const said = new Set(); for (let i = 0; i < 700; i++) { await P.C.go(100); P.layer().querySelectorAll('.pr-say').forEach(b => { said.add(b.textContent); assert.ok(!b.parent.cls.has('pet-face'), 'never mirrored with the pet'); }); } assert.ok(said.size >= 2, [...said].join());
  const R = page({ reduce: true }); R.fab.fire('pointerenter'); await R.C.go(500); assert.ok(R.say()); assert.equal(R.anims.length, 0);
  const Q = page(), kids = Q.body.all().length; for (let i = 0; i < 50; i++) { Q.fab.fire('pointerenter'); await Q.C.go(300); Q.fab.fire('pointerleave'); await Q.C.go(4000); } assert.equal(Q.body.all().length, kids); assert.equal(Q.timers(), 1); assert.deepEqual(Q.warns, []);
  for (const o of [{ w: 375, h: 667 }, { zoom: .7 }, { zoom: .85 }, {}]) { const Z = page(o), z = o.zoom || 1, W = (o.w || 1366) / z, H = (o.h || 800) / z; Z.fab.rect = { left: (o.w || 1366) - 72, top: (o.h || 800) - 72, width: 52, height: 52 }; for (let i = 0; i < 4; i++) { Z.r('prTrick({ btn: PLAY.fab, at: PLAY.fab, id: "pip" }, PET_TRICKS.pip[' + i + '])'); for (const c of ['.pr-stage', '.pr-say']) { const e = Z.pop().querySelector(c), x = parseFloat(e.style.left), y = parseFloat(e.style.top), w = parseFloat(e.style.width) || e.offsetWidth; assert.ok(x >= 0 && x + w <= W && y >= 0 && y < H, c + JSON.stringify(o)); } } }
});
const busy = async (P, ms, f) => { for (let t = 0; t < ms; t += 500) { P.fire('pointermove', { screenX: 5 + t % 7, screenY: 9, clientX: 5, clientY: 9 }); if (f) f(t); await P.C.go(500); } };
await T('29. visits while someone works: out after 45 seconds, stays through mouse, clicks and keys, home by itself after a minute, back in 4 to 6', async () => {
  const P = page({ visits: true, view: true }); await busy(P, 44000); assert.equal(out(P), false); await busy(P, 2500); assert.ok(out(P)); assert.equal(P.layer().dataset.visit, '1');
  P.prevented = P.stopped = false; for (const t of ['pointerdown', 'keydown', 'wheel', 'touchstart']) P.fire(t, { clientX: 5, clientY: 5 }); assert.equal(P.stage(), 'play', 'work does not send it home'); assert.equal(P.prevented, false); assert.equal(P.stopped, false);
  await busy(P, 55000); assert.ok(out(P)); await busy(P, 9000); assert.equal(out(P), false); assert.equal(P.fab.cls.has('pet-out'), false);
  let gone = 0; while (!out(P) && gone < 400) { await busy(P, 1000); gone++; } assert.ok(gone >= 235 && gone <= 365, 'back after ' + gone + ' s'); assert.deepEqual(P.warns, []);
});
await T('30. how often: all the time has short breaks, only when away never visits; saved, and anything else counts as now and then', async () => {
  const P = page({ visits: true, view: true }); P.r('viewPet("petroam", "lots")'); assert.equal(JSON.parse(P.store['yl_view_Test Staff']).petroam, 'lots'); await busy(P, 3000); assert.ok(out(P), 'soon after it is picked');
  let on = 0; for (let i = 0; i < 1200; i++) { await busy(P, 500); if (out(P)) on++; } assert.ok(on / 1200 > .7, 'around most of the time: ' + on / 1200);
  P.r('viewPet("petroam", "away")'); await busy(P, 20 * MIN); assert.equal(out(P), false); await P.C.go(10 * MIN + 1000); assert.ok(out(P), 'still plays when nobody is there'); assert.equal(P.layer().dataset.visit, undefined);
  P.store['yl_view_Test Staff'] = '{"petroam":"party"}'; P.r('viewLoad()'); assert.equal(P.r('petRoam()'), ''); P.r('viewPet("pets", "off")'); await busy(P, 12 * MIN); assert.equal(out(P), false, 'switched off');
});
await T('31. the pointer coming close: a fright and away, never home; every pet gets through its whole list; typing keeps it at the bottom', async () => {
  for (const id of ['pip', 'yognose', 'nekky', 'ibby', 'vipex', 'beaky', 'gappy', 'snowflake']) {
    const P = page({ visits: true, view: true }); P.r('VW.d.pet = "' + id + '"; viewPet("petroam", "lots")'); for (const k of P.r('PET_ROAM.' + id)) assert.ok(P.r('!!(PET_ART.' + id + '.acts["' + k + '"] || PET_ROAM.acts["' + k + '"])'), id + ' ' + k); assert.equal(P.r('typeof PET_NOISE[PET_YELP.' + id + ']'), 'function');
    await busy(P, 6000); assert.ok(out(P)); const me = P.layer().querySelector('.pet-me'); me.rect = { left: 400, top: 300, width: 126, height: 101 }; let scares = 0, was = false;
    for (let i = 0; i < 200; i++) { P.fire('pointermove', { screenX: 460 + i % 3, screenY: 350, clientX: 460, clientY: 350 }); await P.C.go(200); const c = me.cls.has('pet-caught'); if (c && !was) scares++; was = c; assert.ok(out(P) && P.stage() === 'play'); } assert.ok(scares > 3, id + ' scared ' + scares);
    me.rect = { left: 0, top: 0, width: 0, height: 0 }; await busy(P, 90000); assert.deepEqual(P.warns, [], id);
  }
  const Q = page({ visits: true }); await busy(Q, 47000); Q.fire('keydown'); assert.equal(Q.r('playNow() - PLAY.typed < PLAY_MS.typing'), true);
});
await T('31b. Nexi is tame: the pointer never scares her, stroking or clicking her is a pat, she asks for more, and too much gets a nibble', async () => {
  const P = page({ visits: true, view: true }); P.r('VW.d.pet = "nexi"; viewPet("petroam", "lots")'); for (const k of P.r('PET_ROAM.nexi')) assert.ok(P.r('!!PET_ART.nexi.acts["' + k + '"]'), k); for (const k of P.r('PET_ART.nexi.still')) assert.ok(P.r('!!PET_ART.nexi.pose["' + k + '"]'), k);
  await busy(P, 6000); assert.ok(out(P)); const me = P.layer().querySelector('.pet-me'), said = new Set(); me.rect = { left: 400, top: 300, width: 126, height: 101, right: 526, bottom: 401 };
  const poses = () => { const b = P.layer() && P.layer().querySelectorAll('.pr-say')[0]; if (b) said.add(b.textContent); };
  for (let i = 0; i < 150; i++) { P.fire('pointermove', { screenX: i, screenY: 350, clientX: 430 + (i % 2) * 50, clientY: 350 }); await P.C.go(200); poses(); assert.equal(me.cls.has('pet-caught'), false); assert.ok(out(P)); }
  const all = k => P.r('[].concat(PET_OUTSAY.nexi.' + k + '[1])'); assert.ok(all('purr').some(w => said.has(w)), 'she purrs'); assert.ok(all('belly').some(w => said.has(w)), 'she rolls over'); assert.ok(said.has('Nibble!'), 'enough is enough: ' + [...said]);
  me.rect = { left: 0, top: 0, width: 0, height: 0 }; await busy(P, 60000, poses); assert.deepEqual(P.warns, []);
  const hit = P.layer() && P.layer().querySelector('.pet-hit'); if (hit) { hit.fire('click', { isTrusted: false }); hit.fire('click'); await busy(P, 4000); } assert.deepEqual(P.warns, []);
  const A = page({ view: true }); A.r('petRoam = () => ""; VW.d.pet = "nexi"; playVisitDue = () => Infinity'); await A.C.go(10 * MIN + 3000); assert.ok(out(A)); A.move(5, 6); assert.equal(A.stage(), 'play', 'you are back: she stays'); assert.equal(A.layer().dataset.visit, '1'); await busy(A, 75000); assert.equal(out(A), false, 'and goes home by herself'); assert.deepEqual(A.warns, []);
  assert.match(read('nex.html'), /#petLayer \.pet-still \.pet-hit\{display:block;pointer-events:auto/); for (const id of ['pip', 'snowflake']) assert.equal(P.r('PET_ART.' + id + '.tame'), undefined);
});
await T('32. a visit carries on behind a dialog, and makes way for help, a lock, sign-out and a hidden tab; reduced motion and touch', async () => {
  const up = async () => { const P = page({ visits: true, view: true }); await busy(P, 47000); assert.ok(out(P)); return P; };
  let P = await up(); P.ctx.modalStack.push({}); P.r('petHush()'); assert.ok(out(P), 'it stays, behind the dialog'); await busy(P, 3000); assert.ok(out(P)); P.ctx.modalStack.length = 0; await busy(P, 2000); assert.ok(out(P)); assert.ok(/#petLayer\{[^}]*z-index:8001/.test(read('nex.html')) && /\.modal-bg\{[^}]*z-index:9000/.test(read('nex.html')), 'dialogs are over the pet');
  P = await up(); P.ctx.locked = true; P.r('petStop()'); assert.equal(out(P), false); assert.equal(P.C.timers.size, 0); P = await up(); P.hide(true); assert.equal(out(P), false); P.hide(false); await busy(P, 7000); assert.equal(out(P), false, 'not the moment they come back');
  const D = page({ visits: true }); D.ctx.modalStack.push({}); await busy(D, 60000); assert.equal(out(D), false, 'waits behind a dialog'); D.ctx.modalStack.length = 0; await busy(D, 5000); assert.ok(out(D));
  const R = page({ visits: true, reduce: true }); await busy(R, 9 * MIN); assert.equal(out(R), false); const X = page({ visits: true }); X.fire('pointermove', { screenX: 1, clientX: 5, clientY: 5, pointerType: 'touch' }); assert.equal(X.r('playPtr()'), null);
  const K = page({ visits: true, view: true }); K.r('viewPet("petroam", "lots")'); const kids = K.body.all().length; await busy(K, 40 * MIN); K.r('VW.d.petroam = "away"; playWait()'); assert.equal(K.body.all().length, kids, 'nothing left behind'); assert.deepEqual(K.warns, []);
});
await T('33. the sounds: a real recording for every noise, small, credited, and a made noise if one is missing', async () => {
  const P = page({ visits: true }), dir = 'pet-sounds/', files = fs.readdirSync(dir).filter(f => /\.mp3$/.test(f)); let kb = 0;
  for (const k of P.r('Object.keys(PET_NOISE)')) assert.ok(files.includes(k + '.mp3'), k); for (const f of files) { assert.equal(P.r('typeof PET_NOISE["' + f.slice(0, -4) + '"]'), 'function', f); kb += fs.statSync(dir + f).size / 1024; } assert.ok(kb < 250, kb + ' KB'); assert.match(read(dir + 'README.md'), /CC0/);
  assert.match(read('nex.html'), /connect-src 'self'/);
});
console.log(n + ' passed');
