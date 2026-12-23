'use strict';
/* pl-lock.js · Yatra · opening-hours lock: the lock screen, the checks that decide it, and the Admin card.
   One of the Yatra files loaded by nex.html (list and order: PL_FILES in the loader). All of them share one global scope.

   The rules live in the database (scripts/sql/yatra-lock-*.sql), judged on SERVER time (Australia/Sydney):
     Yatra is usable only when it is between the opening and closing time (8:00 am to 7:30 pm, every day), the person is on the PUBLISHED
     roster for today (or has a one-day pass), and their latest clock_log punch is a clock-in from today. Overseas people (yatra_lock_exempt)
     skip all three. Admins are NOT exempt. Mode off / warn / on is yatra_lock_config.mode.
   The database refuses the changes itself when the mode is On. This file only explains it: it asks yatra_session_state() and draws the answer.

   The lock is an OVERLAY over a frozen page (#app and #modalRoot are inert), so typing that is not saved yet survives, and the page comes
   back without a reload when the rules pass again. It is NOT endSession(): the sign-in stays alive. While it is up, api() and fn() refuse
   everything except the few calls in HRS_OPEN, and live updates wait (pl-live.js).
   Checks: on boot, every 60 s (every 15 s while locked), on focus / visibility / coming back online, and at the opening and closing time
   using the server-time offset. If a check cannot be made (offline, slow) the last good answer is kept for 5 minutes, then Yatra stays open
   with a small "could not check" banner: in On mode the database still decides. */
const HRS = { st: null, locked: false, soft: '', offset: 0, goodAt: 0, sodAt: -1, tryAt: 0, fails: 0, busy: null, started: false, stale: false, absent: false, prevFocus: null, sig: '', armed: null, armedAt: 0, hintAt: 0 };
const HRS_KEEP_MS = 5 * 60 * 1000;
/* calls that still work while the lock screen is up: the lock's own check and switch, the view-only test, the two-step login, and the token gate */
const HRS_OPEN = /^rpc\/(yatra_session_state|yatra_lock_set_mode|nex_can_act|nex_mfa_[a-z_]+|nex_second_step_ok|current_staff_name|has_app_access)(\?|$)/;
/* answers that mean "no lock applies to this person" */
const HRS_FREE = ['service', 'overseas_exempt', 'team_not_locked', 'no_config'];

/* ---------- every word the lock shows, in one place ---------- */
const HRS_TEXT = {
  /* one heading per reason: it says what is wrong. The body says what to do next and when it opens again. */
  title: {
    outside_hours: 'Yatra is closed', not_rostered: 'You are not on the roster today', week_not_published: 'This week’s roster is not published',
    not_clocked_in: 'Clock in to use Yatra', clocked_out: 'You have clocked out', no_staff_record: 'Your login has no staff profile', other: 'Yatra is locked'
  },
  refused: 'Yatra is locked, so it did not save your change. Follow the steps on the lock screen.',
  closed: s => 'Yatra reopens at ' + hrsClock(s.opens) + (s.next_open_day === 'tomorrow' ? ' tomorrow' : s.next_open_day === 'today' ? ' today' : '') + ' if you are on the roster and clocked in.',
  notRostered: s => 'You are not on the roster for ' + hrsDay(s.today) + '. Ask your team lead to add your shift, or ask an admin for a one-day pass.',
  notPublished: () => 'Ask your team lead or an admin to publish it.',
  notClockedIn: s => (s.shift ? 'You are on the roster today (' + hrsClock(s.shift.start) + ' to ' + hrsClock(s.shift.end) + ') but have not clocked in. ' : 'You have not clocked in. ')
    + 'Clock in on Nexus, then return to this tab. Yatra opens when you clock in.',
  clockedOut: s => 'You clocked out' + (hrsTime(s.clocked_out_at) ? ' at ' + hrsTime(s.clocked_out_at) : '') + '. To use Yatra again, clock in on Nexus, then return to this tab.',
  noStaff: () => 'Ask an admin to link your login to your staff profile.',
  other: () => 'Ask an admin for help.',
  hours: s => s && s.opens && s.closes ? 'Open ' + hrsClock(s.opens) + ' to ' + hrsClock(s.closes) + ' every day (Sydney time)' : '',
  remoteTag: 'Remote shift',
  remoteHint: ' Your shift is remote, so Nexus will not check your location.',
  openNexus: 'Open Nexus',
  again: 'Check again',
  checking: 'Checking…',
  note: 'This page rechecks every 15 seconds.',
  stillLocked: t => 'Checked at ' + t + '. Still locked.',
  welcome: 'Welcome back',
  welcomeBody: 'Yatra is open again.',
  adminLabel: 'Hub admins only',
  adminHelp: 'These change the lock for everyone.',
  adminWarn: 'Set to warn',
  adminOff: 'Switch lock off',
  armed: 'Press again to confirm',
  adminFail: 'The lock did not change. ',
  /* the one-line reasons for the Warn banner ("Yatra would lock you now because ...") */
  short: {
    outside_hours: 'it is outside opening hours', not_rostered: 'you are not on the roster today', week_not_published: 'this week’s roster is not published',
    not_clocked_in: 'you have not clocked in', clocked_out: 'you have clocked out', no_staff_record: 'your login has no staff profile',
    overseas_exempt: 'overseas (no rules apply)', mode_changed: 'an admin changed the lock'
  },
  /* the same reasons in the third person, for the admin list of who was (or would have been) locked */
  logWhy: {
    outside_hours: 'Outside opening hours', not_rostered: 'Not on the roster', week_not_published: 'Week not published',
    not_clocked_in: 'Not clocked in', clocked_out: 'Clocked out', no_staff_record: 'Login has no staff profile'
  },
  warnBar: why => 'Test mode: Yatra would lock you now because ' + why + '. Nothing is blocked.',
  /* the visible words carry the real minutes left and change quietly; only the first one (15 minutes) and the urgent one (5) are read out */
  soonBar: (t, n) => 'Yatra closes at ' + t + ', in ' + n + (n === 1 ? ' minute' : ' minutes') + '. Finish and save your work.',
  soonBar5: (t, n) => 'Yatra closes at ' + t + ', in ' + n + (n === 1 ? ' minute' : ' minutes') + '. Save your work before it closes.',
  maybeLocked: 'The request failed. Checking whether Yatra is locked.',
  verifyBar: 'Yatra cannot check the opening hours. Check your connection. You can keep working while Yatra retries.',
  hide: 'Hide',
  openAgain: 'Yatra is open again'
};
/* ---------- small helpers ---------- */
function hrsClock(hm) {   /* '19:30' -> '7:30 pm' */
  const p = String(hm || '').split(':'), h = Number(p[0]), m = Number(p[1] || 0);
  if (isNaN(h)) return '';
  return ((h % 12) || 12) + ':' + String(m).padStart(2, '0') + (h < 12 ? ' am' : ' pm');
}
function hrsDay(iso) { if (!iso) return 'today'; const d = fmtDay(iso); return d.wd + ' ' + d.dm; }
function hrsTime(v) { const d = new Date(v); return isNaN(d) ? '' : d.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit', timeZone: TZ }); }
function hrsSecs(hm) { const p = String(hm || '').split(':'); return (Number(p[0]) || 0) * 3600 + (Number(p[1]) || 0) * 60; }
/* seconds since midnight, Sydney, on the SERVER's clock (the browser clock plus the offset learned from the last answer) */
function hrsSod() {
  const p = new Date(Date.now() + HRS.offset).toLocaleTimeString('en-GB', { timeZone: TZ, hourCycle: 'h23' }).split(':').map(Number);
  return (p[0] || 0) * 3600 + (p[1] || 0) * 60 + (p[2] || 0);
}
function hrsRefusal() { const e = new Error(HRS_TEXT.refused); e.hrs = true; return e; }
const hrsAdmin = s => !!(ME.hub || (s && s.admin));   /* who may change the lock for everyone: hub admins only (Sanny, 22 Dec 2026). The database checks it too (scripts/sql/yatra-lock-hub-only.sql) */

/* the heading and the plain words for a reason */
function lockMsgFor(reason, s) {
  s = s || HRS.st || {};
  const T = HRS_TEXT;
  switch (reason) {
    case 'outside_hours': return { title: T.title.outside_hours, body: T.closed(s) };
    case 'not_rostered': return { title: T.title.not_rostered, body: T.notRostered(s) };
    case 'week_not_published': return { title: T.title.week_not_published, body: T.notPublished(s) };
    case 'not_clocked_in': return { title: T.title.not_clocked_in, body: T.notClockedIn(s) + (s.shift && s.shift.remote ? T.remoteHint : '') };
    case 'clocked_out': return { title: T.title.clocked_out, body: T.clockedOut(s) };
    case 'no_staff_record': return { title: T.title.no_staff_record, body: T.noStaff(s) };
    default: return { title: T.title.other, body: T.other(s) };
  }
}

/* ---------- ask the database ---------- */
function lockCheck(why) {
  if (locked) return Promise.resolve(HRS.st);
  if (HRS.busy) return HRS.busy;
  if (why !== 'manual' && why !== 'boot' && Date.now() - HRS.tryAt < 1500) return Promise.resolve(HRS.st);   /* focus and visibility fire together */
  HRS.tryAt = Date.now();
  HRS.busy = (async () => {
    try {
      const t0 = Date.now();
      const s = await Promise.race([
        api('rpc/yatra_session_state', { method: 'POST', body: {} }).then(r => r.json()),
        new Promise((_, no) => setTimeout(() => no(Object.assign(new Error('slow'), { slow: true })), 8000))
      ]);
      if (!s || typeof s.ok !== 'boolean') throw new Error('bad answer');
      const t1 = Date.now();
      if (typeof s.server_now === 'number') HRS.offset = s.server_now * 1000 - (t0 + t1) / 2;
      HRS.fails = 0; HRS.absent = false; HRS.goodAt = t1; HRS.sodAt = hrsSod();
      lockApply(s, '');
    } catch (e) {
      if (e && e.message === 'session') return HRS.st;
      if (e && e.status === 404) { HRS.absent = true; lockApply(null, ''); return null; }   /* the lock is not installed in the database yet: nothing to show */
      HRS.fails++;
      if (HRS.st && Date.now() - HRS.goodAt < HRS_KEEP_MS) return HRS.st;                      /* keep the last good answer for a while */
      lockApply(null, 'verify');                                                                /* then stay open and say so */
    } finally { HRS.busy = null; }
    return HRS.st;
  })();
  return HRS.busy;
}
function lockApply(s, soft) { HRS.st = s || null; HRS.soft = soft || ''; lockPaint(s); }

/* ---------- draw ---------- */
/* the one place that decides what the person sees: the lock screen, or a small banner, or nothing */
function lockPaint(s) {
  if (locked) { lockClear(); return; }
  if (s && s.enforced && s.ok === false) lockEngage(s); else lockLift();
  lockBar(s);
}

/* ---------- how the lock screen arrives and leaves ----------
   Same motion family as the rest of Yatra (pl-motion.js): a spring from wherever the screen is right now, so a lock that arrives while the
   "Welcome back" is leaving (or the other way round) carries on from that point instead of jumping. In: the page behind goes soft while the
   card materialises (opacity, scale and blur together, from its own centre). Out: the same properties back the way they came, quickly.
   Reduced motion: a short crossfade only. No motion support: it simply shows and hides. */
const HRS_V = { seq: 0, timer: 0, welcome: false, wired: false, said: '' };
const HRS_BLUR = 'blur(8px)';
function hrsTween(node, to, o) {
  if (!node) return null;
  const from = liveFrom(node);   /* where it really is right now, mid-animation included */
  if (!('transform' in to)) delete from.transform;
  if ('filter' in to) { const f = getComputedStyle(node).filter; from.filter = f && f !== 'none' ? f : 'blur(0px)'; }
  if (o.from) Object.assign(from, o.from);
  node.getAnimations().forEach(a => { try { a.cancel(); } catch (e) {} });
  return node.animate([from, to], { duration: o.duration, easing: o.easing, fill: 'forwards' });
}
function hrsMotion(el, card, on, fresh) {
  const full = motionOk(el), fade = !full && motionFadeOk(el);
  if (!full && !fade) return null;
  const sp = nxSpring(0.34);
  const o = on ? { duration: fade ? 150 : sp.duration, easing: fade ? 'linear' : sp.easing } : { duration: fade ? 150 : 170, easing: fade ? 'linear' : NX_IN };
  const gone = { opacity: 0, transform: 'scale(.94)', filter: HRS_BLUR }, rest = { opacity: 1, transform: 'none', filter: 'blur(0px)' };
  const a = hrsTween(el, { opacity: on ? 1 : 0 }, fresh ? Object.assign({ from: { opacity: 0 } }, o) : o);
  if (full) hrsTween(card, on ? rest : gone, fresh ? Object.assign({ from: { opacity: 0, transform: 'scale(.94)', filter: HRS_BLUR } }, o) : o);
  return a;
}
function hrsRest(el, card) { [el, card].forEach(n => { if (n) n.getAnimations().forEach(a => { try { a.cancel(); } catch (e) {} }); }); }
function hrsIn(el, card, fresh) {
  HRS_V.seq++; clearTimeout(HRS_V.timer); HRS_V.welcome = false; el.classList.remove('is-welcome');
  const busy = el.getAnimations().length > 0;
  if (!fresh && !busy) return;
  const a = hrsMotion(el, card, true, fresh), my = HRS_V.seq;
  if (!a) { hrsRest(el, card); return; }
  a.finished.then(() => { if (HRS_V.seq === my) hrsRest(el, card); }, () => {});   /* at rest: nothing left in the animation list */
}
function hrsOut(el, card) {
  const my = ++HRS_V.seq; clearTimeout(HRS_V.timer);
  const end = () => { if (HRS_V.seq !== my) return; el.hidden = true; el.classList.remove('is-welcome'); HRS_V.welcome = false; hrsRest(el, card); };
  const a = hrsMotion(el, card, false, false);
  if (!a) return end();
  a.finished.then(end, () => {});
  setTimeout(end, 400);   /* never stays up because an animation did not report back */
}
/* the "Welcome back" beat: the card says so for a moment, then leaves. A press on it, or Escape, skips the wait. */
function hrsWelcome(el, card) {
  const T = HRS_TEXT, body = $('#hrsBody');
  HRS.sig = ''; HRS_V.welcome = true; el.classList.add('is-welcome');
  if (body) { body.innerHTML = '<div class="hrs-head"><div class="hrs-ic is-ok">' + ico('check') + '</div></div><h2 class="hrs-t" id="hrsT">' + esc(T.welcome) + '</h2><p class="hrs-m" id="hrsM">' + esc(T.welcomeBody) + '</p>'; if (typeof swapIn === 'function') swapIn(body); }
  clearTimeout(HRS_V.timer);
  HRS_V.timer = setTimeout(() => { if (HRS_V.welcome && !HRS.locked) hrsOut(el, card); }, motionReduced() ? 450 : 650);
}
function hrsSkipWelcome() { const el = $('#hrsLock'); if (el && HRS_V.welcome && !HRS.locked) hrsOut(el, $('#hrsCard')); }
/* a quiet announcement for screen readers (the heads-up banners, the unlock). It is one element that stays in the page, so every change is read. */
function hrsSay(msg, urgent) {
  let r = $('#hrsLive');
  if (!r) { r = document.createElement('div'); r.id = 'hrsLive'; r.className = 'nx-sr'; r.setAttribute('role', 'status'); r.setAttribute('aria-atomic', 'true'); document.body.appendChild(r); }
  r.setAttribute('aria-live', urgent ? 'assertive' : 'polite');
  r.textContent = '';
  setTimeout(() => { r.textContent = msg; }, 60);
}
/* keep the keyboard inside the lock screen: Tab goes round its own controls, and nothing behind it can take focus */
function hrsTab(e) {
  const el = $('#hrsLock');
  if (!el || el.hidden) return;
  if (e.key === 'Escape') { hrsSkipWelcome(); return; }
  if (e.key !== 'Tab' || !HRS.locked) return;
  const f = $$('a[href], button', el).filter(n => !n.disabled && n.getClientRects().length), t = $('#hrsT'), a = document.activeElement;
  if (!f.length) { e.preventDefault(); if (t) t.focus({ preventScroll: true }); return; }
  const first = f[0], last = f[f.length - 1];
  if (!el.contains(a)) { e.preventDefault(); (e.shiftKey ? last : first).focus({ preventScroll: true }); }
  else if (e.shiftKey && (a === first || a === t)) { e.preventDefault(); last.focus({ preventScroll: true }); }
  else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus({ preventScroll: true }); }
}
function hrsFocusIn(e) {
  const el = $('#hrsLock');
  if (!HRS.locked || !el || el.hidden || el.contains(e.target)) return;
  const t = $('#hrsT'); if (t) t.focus({ preventScroll: true });
}

function lockEngage(s) {
  const m = lockMsgFor(s.reason, s), admin = hrsAdmin(s), T = HRS_TEXT;
  const sig = [s.reason, s.today, s.opens, s.closes, s.next_open_day, s.shift && s.shift.start, s.shift && s.shift.end, s.shift && s.shift.remote, s.clocked_out_at, admin].join('|');
  const first = !HRS.locked;
  if (first) { HRS.prevFocus = document.activeElement; if (typeof miscClose === 'function') miscClose(); if (typeof lockTipClose === 'function') lockTipClose(); if (typeof pipForget === 'function') pipForget(); if (typeof petStop === 'function') petStop(); }   /* pipForget: what Pip looked up goes too; petStop: a pet out playing goes at once */
  HRS.locked = true;
  ['#app', '#modalRoot', '#drawerRoot'].forEach(q => { const n = $(q); if (n) n.inert = true; });
  let el = $('#hrsLock'), card, made = false;
  if (!el) {
    made = true; el = document.createElement('div'); el.id = 'hrsLock'; el.className = 'lockov hrs-ov'; el.setAttribute('role', 'alertdialog'); el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-labelledby', 'hrsT'); el.setAttribute('aria-describedby', 'hrsM');
    el.innerHTML = '<div class="hrs-card" id="hrsCard"><div id="hrsBody"></div></div>';
    el.addEventListener('click', () => hrsSkipWelcome());
    document.body.appendChild(el);
  }
  card = $('#hrsCard');
  if (!HRS_V.wired) { HRS_V.wired = true; document.addEventListener('keydown', hrsTab); document.addEventListener('focusin', hrsFocusIn); }
  const body = $('#hrsBody'), fresh = made || el.hidden, hadFocus = !fresh && el.contains(document.activeElement);
  if (sig !== HRS.sig || !body.firstChild) {
    HRS.sig = sig;
    const hours = T.hours(s);
    body.innerHTML = '<div class="hrs-head"><div class="hrs-ic">' + ico('lock') + '</div>' + (s.shift && s.shift.remote ? '<span class="nx-pill info">' + esc(T.remoteTag) + '</span>' : '') + '</div>' +
      '<h2 class="hrs-t" id="hrsT" tabindex="-1">' + esc(m.title) + '</h2>' +
      '<p class="hrs-m" id="hrsM">' + esc(m.body) + '</p>' +
      (hours ? '<p class="hrs-hours">' + ico('clock') + '<span>' + esc(hours) + '</span></p>' : '') +
      '<div class="hrs-btns"><a class="nx-btn primary" href="./" target="_blank" rel="noopener">' + esc(T.openNexus) + '</a><button type="button" class="nx-btn" id="hrsAgain">' + esc(T.again) + '</button></div>' +
      '<p class="hrs-note" id="hrsNote" role="status" aria-live="polite">' + esc(T.note) + '</p>' +
      (admin ? '<div class="hrs-adm" role="group" aria-labelledby="hrsAdmT"><div class="hrs-adm-t" id="hrsAdmT">' + esc(T.adminLabel) + '</div><div class="hrs-adm-h">' + esc(T.adminHelp) + '</div><div class="hrs-adm-b"><button type="button" class="nx-btn sm hrs-lk" data-m="warn">' + esc(T.adminWarn) + '</button><button type="button" class="nx-btn sm hrs-lk" data-m="off">' + esc(T.adminOff) + '</button></div></div>' : '');
    $('#hrsAgain', el).onclick = async () => {
      const b = $('#hrsAgain'); if (b) { b.disabled = true; b.textContent = T.checking; }
      await lockCheck('manual');
      const b2 = $('#hrsAgain'); if (b2) { const had = !document.activeElement || document.activeElement === document.body; b2.disabled = false; b2.textContent = T.again; if (had && HRS.locked) b2.focus({ preventScroll: true }); }
      if (HRS.locked) lockNote(T.stillLocked(hrsTime(Date.now())));
    };
    $$('.hrs-lk', el).forEach(b => b.onclick = () => lockAdminMode(b));
    if (!fresh && typeof swapIn === 'function') swapIn(body);   /* the reason changed while it is up: the new words rise in */
  }
  el.hidden = false;
  hrsIn(el, card, fresh);
  if (first || hadFocus) { const h = $('#hrsT'); if (h) { try { h.focus({ preventScroll: true }); } catch (e) {} } }
}
function lockNote(t) { const n = $('#hrsNote'); if (n) n.textContent = t; }
/* the admin's way out from the lock screen: two presses (the dialogs of the page are frozen, so there is no confirm box here) */
function lockAdminMode(b) {
  const T = HRS_TEXT, mode = b.dataset.m;
  const rearm = x => { x.textContent = x.dataset.t; x.removeAttribute('aria-label'); x.classList.remove('is-armed'); };
  if (HRS.armed === b && Date.now() - HRS.armedAt < 500) return;   /* a double click is one press: it must not confirm itself */
  if (HRS.armed !== b) {
    if (HRS.armed) rearm(HRS.armed);
    HRS.armed = b; HRS.armedAt = Date.now(); b.dataset.t = b.textContent; b.textContent = T.armed; b.classList.add('is-armed'); b.setAttribute('aria-label', b.dataset.t + '. ' + T.armed);
    hrsSay(b.dataset.t + '. ' + T.armed);
    setTimeout(() => { if (HRS.armed === b && b.isConnected) { rearm(b); HRS.armed = null; } }, 4000);
    return;
  }
  HRS.armed = null; b.disabled = true;
  api('rpc/yatra_lock_set_mode', { method: 'POST', body: { p_mode: mode } })
    .then(() => lockCheck('manual'))
    .catch(e => { b.disabled = false; rearm(b); lockNote(e.message === 'session' ? '' : T.adminFail + e.message); });
}
function lockLift() {
  const el = $('#hrsLock');
  if (!HRS.locked) { if (el && !el.hidden && !HRS_V.welcome) el.hidden = true; return; }
  HRS.locked = false; HRS.sig = ''; HRS.armed = null;
  const a = $('#app'); if (a) a.inert = (typeof modalStack !== 'undefined' && modalStack.length > 0);   /* an open dialog keeps the page inert by itself */
  ['#modalRoot', '#drawerRoot'].forEach(q => { const n = $(q); if (n) n.inert = false; });
  const f = HRS.prevFocus; HRS.prevFocus = null;
  if (f && f.isConnected && typeof f.focus === 'function') { try { f.focus({ preventScroll: true }); } catch (e) {} }
  if (el && !el.hidden) hrsWelcome(el, $('#hrsCard'));   /* "Welcome back", then the screen leaves the way it came */
  if (a && !a.hidden) hrsSay(HRS_TEXT.openAgain);
  /* things that could not run while locked */
  if (!STAFF.loaded) loadMe(true).then(() => { ME.team = STAFF.team || ''; }).catch(() => {});
  if (HRS.stale) { HRS.stale = false; render(); }
  if (typeof LV !== 'undefined' && LV.dirty) lvChanged();
}
/* the sign-in ended (endSession): take the overlay away so the "session ended" screen is the one on top */
function lockClear() {
  clearTimeout(HRS_V.timer); HRS_V.seq++; HRS_V.welcome = false;
  const el = $('#hrsLock'); if (el) el.remove();
  const b = $('#hrsBar'); if (b) b.remove();
  HRS.locked = false;
  ['#app', '#modalRoot', '#drawerRoot'].forEach(q => { const n = $(q); if (n) n.inert = false; });
}
/* the small bar under the tabs. Three kinds, one look (the same bar as "View only"):
   closing time (amber, no Hide: it goes by itself and sits in the page, so it never covers a Save button), "would be locked" in Warn (blue, can be
   hidden for this visit), "could not check" (grey). It slides in from the top and out the same way; a change of words rises in. */
const HRS_BAR_KEY = 'nex_hrs_hide';
function lockBar(s) {
  let msg = '', kind = '';
  if (HRS.soft === 'verify') { msg = HRS_TEXT.verifyBar; kind = 'verify'; }
  else if (s && !HRS.locked) {
    if (s.mode === 'warn' && s.ok === false) { msg = HRS_TEXT.warnBar(HRS_TEXT.short[s.reason] || 'a rule is not met'); kind = 'warn'; if (ss.get(HRS_BAR_KEY) === msg) msg = ''; }
    else if (s.enforced && s.ok && HRS_FREE.indexOf(s.reason) < 0) {
      const left = hrsSecs(s.closes) - hrsSod();
      const mins = Math.max(1, Math.ceil(left / 60));
      if (left > 0 && left <= 300) { msg = HRS_TEXT.soonBar5(hrsClock(s.closes), mins); kind = 'soon5'; }
      else if (left > 300 && left <= 900) { msg = HRS_TEXT.soonBar(hrsClock(s.closes), mins); kind = 'soon'; }
    }
  }
  let el = $('#hrsBar');
  if (!msg) {
    HRS_V.said = '';
    if (el && !el.dataset.out) {
      el.dataset.out = '1'; boxToggle(el, false); hrsBarSlide(el, false);
      setTimeout(() => { if (el.dataset.out) el.remove(); }, motionReduced() ? 40 : 420);
    }
    return;
  }
  const cls = 'nx-vobar hrs-bar ' + (kind === 'warn' ? 'is-info' : kind === 'verify' ? 'is-quiet' : kind === 'soon5' ? 'is-urgent' : '');
  const fill = () => {
    el.className = cls;
    el.innerHTML = '<span class="hrs-bar-t"></span>' + (kind === 'warn' ? '<button type="button" class="nx-btn sm quiet hrs-bar-x">' + esc(HRS_TEXT.hide) + '</button>' : '');
    $('.hrs-bar-t', el).textContent = msg; el.dataset.msg = msg;
    const x = $('.hrs-bar-x', el); if (x) x.onclick = () => { ss.set(HRS_BAR_KEY, msg); lockBar(HRS.st); };
  };
  if (!el) {
    const n = $('#nav'); if (!n) return;
    n.insertAdjacentHTML('afterend', '<div id="hrsBar" style="display:none"></div>'); el = $('#hrsBar'); fill();
    boxToggle(el, true); hrsBarSlide(el, true);
  } else if (el.dataset.out) {   /* it was on its way out and the words came back: carry on from where it is */
    delete el.dataset.out; if (el.dataset.msg !== msg) fill(); boxToggle(el, true); hrsBarSlide(el, true);
  } else if (el.dataset.msg !== msg) { fill(); if (typeof swapIn === 'function') swapIn(el); }
  /* read out once per kind: 'soon' (15 minutes) and 'soon5' (5 minutes) each once; the minute count in between changes on screen only */
  const sayKey = (kind === 'soon' || kind === 'soon5') ? kind : msg;
  if (HRS_V.said !== sayKey) { HRS_V.said = sayKey; hrsSay(msg, kind === 'soon5'); }
}
/* the sideways half of the bar's arrival: it comes down from the top edge and goes back up the same way */
function hrsBarSlide(el, on) {
  if (!motionOk(el)) return;
  const now = liveFrom(el).transform, up = 'translateY(-12px)', sp = nxSpring(on ? 0.3 : 0.2);
  el.getAnimations().forEach(a => { if (a.id === 'hrs-slide') a.cancel(); });
  try {
    const a = el.animate([{ transform: now === 'none' && on ? up : now }, { transform: on ? 'none' : up }], { duration: on ? sp.duration : 140, easing: on ? sp.easing : NX_IN, fill: on ? 'none' : 'forwards' });
    a.id = 'hrs-slide';
  } catch (e) {}
}

/* api() calls this when a request is refused in a way that looks like the lock (403, 42501, "Yatra is closed", row-level security).
   It starts one extra check (never more than one every 5 seconds) and says whether the person should be told "Yatra may be locked".
   False when the lock is Off or Warn or not installed, or the last check said yes less than 15 seconds ago (a refusal is then a genuine permission problem). */
function lockSuspect() {
  if (HRS.locked || HRS.absent || locked) return false;
  if (HRS.st && HRS.st.mode !== 'on') return false;
  if (HRS.st && HRS.st.ok && Date.now() - HRS.goodAt < 15000) return false;   /* a check said yes a moment ago: this is an ordinary permission refusal */
  if (Date.now() - HRS.hintAt >= 5000) { HRS.hintAt = Date.now(); lockCheck('manual'); }
  return true;
}

/* ---------- keep checking ---------- */
function lockTick() {
  if (locked) { lockClear(); return; }
  if (document.hidden) return;   /* the tab comes back with its own check (visibilitychange) */
  const now = Date.now();
  let due = now - HRS.tryAt >= (HRS.locked ? 15000 : 60000);
  if (!due && HRS.st && HRS.sodAt >= 0) {
    const sod = hrsSod();
    if (sod < HRS.sodAt) due = true;   /* midnight went by */
    else [HRS.st.opens, HRS.st.closes].forEach(h => { const m = hrsSecs(h); if (HRS.sodAt < m && sod >= m) due = true; });   /* the opening or closing time went by */
  }
  if (due && now - HRS.tryAt >= 3000) lockCheck('tick'); else lockBar(HRS.st);
}
function lockStart() {
  if (HRS.started) return; HRS.started = true;
  setInterval(lockTick, 5000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) lockCheck('visible'); });
  window.addEventListener('focus', () => lockCheck('focus'));
  window.addEventListener('online', () => lockCheck('online'));
}

/* ---------- Admin page card ---------- */
function lockCard() {
  return '<div class="nx-card"><div class="nx-card-h"><div><h3>Opening hours lock</h3><div class="nx-muted">Yatra opens only during opening hours, and only for people who are on the published roster (or hold a one-day pass) and clocked in. Admins follow the same rules. Overseas people skip them.</div></div></div>' +
    '<div id="adLock" class="nx-card-b" aria-busy="true"><div class="nx-skel" style="width:60%"></div><div class="nx-skel" style="width:85%;margin-top:10px"></div><div class="nx-skel" style="width:45%;margin-top:10px"></div></div></div>';
}
function lockMonday(iso) { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); }
function lockAddDays(iso, n) { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
const LK_MODES = [['off', 'Off', 'Nothing is locked. Everyone can use Yatra at any time.'], ['warn', 'Warn', 'Test mode. Nobody is blocked. People see a notice, and the list below shows who would have been locked.'], ['on', 'On', 'Enforced. Anyone who breaks a rule sees the lock screen, and the database rejects their changes.']];
async function bindLock() {
  const box = $('#adLock'); if (!box) return;
  box.setAttribute('aria-busy', 'true'); if (box.querySelector('.nx-row-s')) box.classList.add('is-busy');   /* a reload after a change: the old content dims until the new one is ready */
  let cfg;
  try { cfg = (await sel('yatra_lock_config', 'select=*&id=eq.1'))[0]; }
  catch (e) { box.classList.remove('is-busy'); box.removeAttribute('aria-busy'); if (e.message === 'session') return; box.innerHTML = e.status === 404 ? empty('Not installed yet', 'Run scripts/sql/yatra-lock-1-schema.sql and yatra-lock-2-functions.sql in Supabase first.') : empty('Could not load the lock settings', 'Check your connection, then open this page again. (' + e.message + ')'); return; }
  if (!cfg) { box.classList.remove('is-busy'); box.removeAttribute('aria-busy'); box.innerHTML = empty('No settings found', 'The settings row is missing. Run scripts/sql/yatra-lock-1-schema.sql again.'); return; }
  const today = sydToday(), wk = [lockMonday(today), lockAddDays(lockMonday(today), 7)];
  const [log, passes, exempt, seen, people, pubs, counts] = await Promise.all([
    sel('yatra_lock_log', 'select=at,staff_name,reason,mode&reason=not.in.(overseas_exempt,mode_changed,config_changed,pass_added,pass_changed,pass_removed,exempt_added,exempt_changed,exempt_removed)&order=at.desc&limit=40').catch(() => []),
    sel('yatra_lock_passes', 'select=id,staff_name,pass_date,reason,created_by&pass_date=gte.' + today + '&order=pass_date.asc,staff_name.asc').catch(() => []),
    sel('yatra_lock_exempt', 'select=staff_name,reason,set_by&order=staff_name.asc').catch(() => []),
    sel('yatra_lock_log', 'select=at,staff_name&reason=eq.overseas_exempt&order=at.desc&limit=14').catch(() => []),
    sel('staff_credentials', 'select=staff_name,team&order=staff_name.asc').catch(() => []),
    sel('roster_published', 'select=week_start&week_start=in.(' + wk.join(',') + ')').catch(() => null),
    Promise.all(wk.map(w => count('roster_shifts', 'shift_date=gte.' + w + '&shift_date=lte.' + lockAddDays(w, 6) + '&status=in.(assigned,pending_release)').catch(() => 0)))
  ]);
  const names = (people || []).map(p => p.staff_name).filter(Boolean);
  const teams = Array.from(new Set((people || []).map(p => String(p.team || '').trim()).filter(Boolean))).sort();
  const picked = new Set((cfg.only_teams || []).map(t => String(t).trim().toLowerCase()));
  const hours = hrsClock(String(cfg.opens).slice(0, 5)) + ' to ' + hrsClock(String(cfg.closes).slice(0, 5));
  const cur = LK_MODES.find(m => m[0] === cfg.mode) || LK_MODES[0];
  let h = '<div class="nx-row-s"><div><b>Lock: ' + esc(cur[1]) + '</b><div class="nx-muted">Hours: ' + esc(hours) + ', every day, Sydney time.' + (ME.hub ? '' : ' Only hub admins can change the lock or its teams.') + '</div></div>' +
    '<div class="nx-seg" id="lkMode" role="group" aria-label="Lock mode">' + LK_MODES.map(m => '<button type="button" data-m="' + m[0] + '" aria-pressed="' + (cfg.mode === m[0]) + '"' + lockIf(ME.hub, LOCK.hub) + '>' + m[1] + '</button>').join('') + '</div></div>' +
    '<ul class="hrs-modes">' + LK_MODES.map(m => '<li' + (cfg.mode === m[0] ? ' class="is-now"' : '') + '><b>' + m[1] + (cfg.mode === m[0] ? '<span class="nx-pill info">Now</span>' : '') + '</b><span>' + esc(m[2]) + '</span></li>').join('') + '</ul>';
  /* a week with shifts that is not published locks everyone rostered in it */
  const warn = [];
  if (pubs) wk.forEach((w, i) => { if (counts[i] > 0 && !pubs.some(p => p.week_start === w)) warn.push('The roster for the week of ' + fmtDate(w) + ' is not published. ' + (cfg.mode === 'on' ? 'The lock is blocking everyone rostered that week.' : 'When the lock is On, it will block everyone rostered that week.') + ' Publish it in Oprs EMS.'); });
  if (warn.length) h += '<div class="nx-vobar hrs-warnbar" role="alert">' + warn.map(esc).join('<br>') + '</div>';
  /* teams */
  h += '<hr class="nx-hr"><div class="nx-row-s"><div><b>Which teams</b><div class="nx-muted">' + (picked.size ? 'The lock applies only to the ticked teams. Everyone else is unaffected.' : 'With no team ticked, the lock applies to every team.') + '</div></div><div class="nx-btnrow"><button type="button" class="nx-btn sm' + lockCls(ME.hub) + '" id="lkTeamsSave"' + lockIf(ME.hub, LOCK.hub) + '>' + lockIco(ME.hub, '') + 'Save teams</button></div></div>' +
    '<div class="hrs-teams">' + (teams.length ? '' : '<div class="nx-empty-s">No teams found.</div>') + teams.map(t => '<label class="nx-check"><input type="checkbox" data-lkteam="' + esc(t) + '"' + (picked.has(t.toLowerCase()) ? ' checked' : '') + (ME.hub ? '' : ' disabled') + '> ' + esc(t) + '</label>').join('') + '</div>';
  /* passes */
  h += '<hr class="nx-hr"><div class="nx-row-s"><div><b>One-day passes</b><div class="nx-muted">Lets one person use Yatra for one day without a rostered shift. They must still clock in.</div></div><div class="nx-btnrow"><button type="button" class="nx-btn sm" id="lkAddPass">' + ico('plus') + 'Add pass</button></div></div>' +
    (passes.length ? '<ul class="nx-list">' + passes.map(p => '<li><span><b>' + esc(p.staff_name) + (p.pass_date === today ? ' <span class="nx-pill info">Today</span>' : '') + '</b><small>' + esc(fmtDate(p.pass_date)) + (p.reason ? ' · ' + esc(p.reason) : '') + (p.created_by ? ' · by ' + esc(p.created_by) : '') + '</small></span><button type="button" class="nx-btn sm quiet" data-lkpass="' + esc(p.id) + '" aria-label="Remove pass for ' + esc(p.staff_name) + '">Remove</button></li>').join('') + '</ul>' : '<div class="nx-empty-s">No passes for today or later. Add one when someone covers a shift and is not on the roster.</div>');
  /* overseas */
  h += '<hr class="nx-hr"><div class="nx-row-s"><div><b>Overseas people</b><div class="nx-muted">They have no shifts or clock-in, so no rules apply to them. Yatra logs each day they use it.</div></div><div class="nx-btnrow"><button type="button" class="nx-btn sm" id="lkAddOv">' + ico('plus') + 'Add person</button></div></div>' +
    (exempt.length ? '<ul class="nx-list">' + exempt.map(x => '<li><span><b>' + esc(x.staff_name) + '</b>' + (x.reason || x.set_by ? '<small>' + esc([x.reason, x.set_by ? 'added by ' + x.set_by : ''].filter(Boolean).join(' · ')) + '</small>' : '') + '</span><button type="button" class="nx-btn sm quiet" data-lkov="' + esc(x.staff_name) + '" aria-label="Remove ' + esc(x.staff_name) + ' from the overseas list">Remove</button></li>').join('') + '</ul>' : '<div class="nx-empty-s">Nobody is listed. Add a person who works from overseas and has no shifts or clock-in.</div>') +
    (seen.length ? '<div class="nx-help" style="margin-top:8px">Recent overseas use: ' + esc(seen.map(x => x.staff_name + ' ' + fmtDate(x.at)).join(', ')) + '</div>' : '');
  /* who was (or would have been) locked */
  h += '<hr class="nx-hr"><div><b>' + (cfg.mode === 'on' ? 'Who was locked' : 'Who would have been locked') + '</b><div class="nx-muted">Shows the latest 40. Yatra lists the same person and reason once every 30 minutes.</div></div>' +
    (log.length ? '<div class="nx-tablewrap" style="margin-top:8px"><table class="nx-table auto tight"><thead><tr><th>When</th><th>Staff member</th><th>Why</th><th>Mode</th></tr></thead><tbody>' + log.map(r => '<tr><td>' + esc(fmtDT(r.at)) + '</td><td>' + esc(r.staff_name || '') + '</td><td>' + esc(HRS_TEXT.logWhy[r.reason] || (HRS_TEXT.short[r.reason] || r.reason || '').replace(/^./, c => c.toUpperCase())) + '</td><td>' + esc(r.mode === 'on' ? 'On' : r.mode === 'warn' ? 'Warn' : r.mode || '') + '</td></tr>').join('') + '</tbody></table></div>' : '<div class="nx-empty-s">No entries yet. Anyone who breaks a rule while the lock is on Warn or On appears here.</div>');
  box.innerHTML = h; box.classList.remove('is-busy'); box.removeAttribute('aria-busy');
  const again = () => bindLock();
  $$('#lkMode button', box).forEach(b => b.onclick = async () => {
    if (!ME.hub) return showError(new Error('Only hub admins can change the lock.'));
    const m = b.dataset.m; if (m === cfg.mode) return;
    const T = {
      on: ['Switch the lock on?', 'From the next check, anyone outside ' + hours + ', off the published roster, or not clocked in sees the lock screen and cannot save. Admins follow the same rules. If you are not rostered and clocked in, you will see the lock screen too, and it has a Switch lock off button for hub admins.', 'Switch on', true],
      warn: ['Switch to test mode?', 'Nobody is blocked. People who would be locked see a notice, and the list on this card shows who, so you can check the rules first.', 'Switch to Warn', false],
      off: ['Switch the lock off?', 'Everyone can use Yatra at any time.', 'Switch off', false]
    }[m];
    if (!await confirmBox(T[0], T[1], T[2], T[3])) return;
    const segs = $$('#lkMode button', box); segs.forEach(x => { x.disabled = true; });   /* one change at a time */
    try { await api('rpc/yatra_lock_set_mode', { method: 'POST', body: { p_mode: m } }); toast('Lock: ' + (LK_MODES.find(x => x[0] === m) || [m, m])[1], false, false); lockCheck('manual'); } catch (e) { segs.forEach(x => { x.disabled = false; }); toast(e.message, true); }
    again();
  });
  $('#lkTeamsSave', box).onclick = async () => {
    if (!ME.hub) return showError(new Error('Only hub admins can change the lock.'));
    const chosen = $$('[data-lkteam]', box).filter(c => c.checked).map(c => c.dataset.lkteam), sv = $('#lkTeamsSave', box);
    sv.disabled = true; sv.textContent = 'Saving…';
    try {
      const rows = await api('yatra_lock_config?id=eq.1', { method: 'PATCH', body: { only_teams: chosen.length ? chosen : null }, headers: { Prefer: 'return=representation' } }).then(r => r.json());
      if (!rows.length) throw new Error('Nothing was saved. Only hub admins can change the lock.');   /* the database skips the row without an error */
      toast(chosen.length ? 'The lock applies to ' + chosen.join(', ') + ' only' : 'The lock applies to every team', false, false);
    } catch (e) { showError(e); }
    again();
  };
  $('#lkAddPass', box).onclick = () => formModal('Add a one-day pass', [
    { k: 'staff_name', label: 'Person', type: 'select', options: names, blank: 'Choose a person', required: true },
    { k: 'pass_date', label: 'Day', type: 'date', value: today, required: true },
    { k: 'reason', label: 'Reason', value: '', help: 'For example: covering a shift, not on the roster yet.' }
  ], async v => {
    try { await ins('yatra_lock_passes', { staff_name: v.staff_name, pass_date: v.pass_date, reason: v.reason, created_by: ME.name }, true); }
    catch (e) { if (/duplicate|unique/i.test(e.message)) throw fieldError('staff_name', 'That person already has a pass for that day.'); throw e; }
    toast('Pass added'); again();
  }, 'Add pass');
  $$('[data-lkpass]', box).forEach(b => b.onclick = async () => {
    const p = passes.find(x => x.id === b.dataset.lkpass); if (!p) return;
    if (!await confirmBox('Remove this pass?', p.staff_name + ' must be on the roster on ' + fmtDate(p.pass_date) + '.', 'Remove', true)) return;
    try { await del('yatra_lock_passes', 'id=eq.' + encodeURIComponent(p.id)); toast('Removed'); } catch (e) { toast(e.message, true); }
    again();
  });
  $('#lkAddOv', box).onclick = () => formModal('Add an overseas person', [
    { k: 'staff_name', label: 'Person', type: 'select', options: names.filter(n => !exempt.some(x => x.staff_name === n)), blank: 'Choose a person', required: true },
    { k: 'reason', label: 'Note', value: '', help: 'For example: works from Nepal.' }
  ], async v => {
    try { await ins('yatra_lock_exempt', { staff_name: v.staff_name, reason: v.reason, set_by: ME.name }, true); }
    catch (e) { if (/duplicate|unique/i.test(e.message)) throw fieldError('staff_name', 'That person is already on the list.'); throw e; }
    toast('Added'); again();
  }, 'Add');
  $$('[data-lkov]', box).forEach(b => b.onclick = async () => {
    const who = b.dataset.lkov;
    if (!await confirmBox('Remove ' + who + '?', 'The opening hours, roster and clock-in rules apply to them again.', 'Remove', true)) return;
    try { await del('yatra_lock_exempt', 'staff_name=eq.' + encodeURIComponent(who)); toast('Removed'); } catch (e) { toast(e.message, true); }
    again();
  });
}
