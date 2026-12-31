'use strict';
/* pl-live.js · Yatra · live updates.
   One of the Yatra files loaded by nex.html (list and order: PL_FILES in the loader). All of them share one global scope.

   How it works: every write to a main table leaves a one-line "ping" in nex_live_ping (a database trigger). This file keeps one
   WebSocket open to Supabase Realtime, listens for new pings, and refreshes the page you are on when a ping is about a table that page
   shows. No student data travels over the socket: a ping is only "table X changed, by Y". RLS means only people allowed into
   Yatra receive pings.

   Nothing on the page is touched unless something it shows has changed (lvCompare). It never refreshes while you are typing, while a dialog is open, or a moment after you click. Your own saves are skipped (the page
   already refreshed itself). If the socket cannot connect (a strict network), the page refreshes itself every minute instead.
   The browser's own WebSocket is used, not a library, because the page's security policy allows no outside scripts. */
const LV = { ws: null, ok: false, tries: 0, tok: '', hb: null, retry: null, due: null, dirty: false, wrote: 0, touched: 0, keyed: 0, ref: 0, quiet: 0, off: 0, tbls: new Set(), reads: null, pre: null };
const LV_TOPIC = 'realtime:yl-live';
const LV_MIN_GAP = 4000;        /* never refresh the page more often than this */
const LV_PLAIN = ['nex_students', 'nex_student_details', 'nex_enrolments', 'nex_enrolment_docs', 'nex_doc_problems', 'nex_payments', 'nex_payment_events', 'nex_payment_transfer_requests', 'nex_payment_queue', 'nex_refunds', 'nex_followups', 'nex_class_bookings', 'nex_tasks', 'nex_placements', 'nex_placement_profile', 'nex_logbook_handouts'];
/* which tables each page shows (null = any table). A page that is not listed (admin, quizzes, profile…) is never refreshed. */
const LV_PAGES = [
  [/^\/$/, null],
  [/^\/(students|leads|search)(\?|$)/, LV_PLAIN.concat(['nex_booking_notes'])],
  [/^\/students\/[0-9a-f-]{36}$/, LV_PLAIN.concat(['nex_class_sessions', 'nex_placement_requests', 'nex_batches'])],
  [/^\/payments/, ['nex_payments', 'nex_payment_events', 'nex_payment_transfer_requests', 'nex_payment_queue', 'nex_enrolments', 'nex_enrolment_docs', 'nex_doc_problems', 'nex_refunds', 'nex_students']],
  [/^\/visitors/, ['nex_students', 'nex_class_bookings', 'nex_class_sessions', 'nex_payments']],
  [/^\/firstaid/, ['nex_class_sessions', 'nex_class_bookings', 'nex_trainers', 'nex_payments', 'nex_followups', 'nex_students']],
  [/^\/placement/, ['nex_placement_profile', 'nex_form_responses', 'nex_placements', 'nex_placement_requests', 'nex_batches', 'nex_batch_facilities', 'nex_facilities', 'nex_blacklist', 'nex_logbook_handouts', 'nex_enrolments', 'nex_enrolment_docs', 'nex_doc_problems', 'nex_payments', 'nex_students']],
  [/^\/cashemails/, ['nex_cash_mail', 'nex_payments', 'nex_students']],
  [/^\/tasks/, ['nex_tasks', 'nex_students']],
  [/^\/calls$/, ['call_log']],
  [/^\/logbooks/, ['nex_logbook_receipts', 'nex_logbook_handouts', 'nex_students', 'nex_enrolments']],
  [/^\/followups/, ['nex_followups', 'nex_students', 'nex_enrolments']],
  [/^\/documents/, ['nex_enrolment_docs', 'nex_doc_problems', 'nex_enrolments', 'nex_students']]
];

/* called by api() after the person saves something */
function lvWrote() { LV.wrote = Date.now(); }

/* ---------- has anything on this page changed? ----------
   A ping says "someone changed a payment", not whose. So before a live redraw the page's own reads are asked again (LV.reads: what this page asked for, with a short
   fingerprint of each answer). All the same: nothing on the page is touched. Something different: the page draws itself, using the answers just fetched, so nothing is asked twice.
   Whenever this cannot be told for sure, the page is drawn again as before. */
const LV_SKIP = /^rpc\/(yatra_|nex_can_act|nex_mfa_|nex_second_step_ok|current_staff_name|has_app_access|nex_pip_state|nex_placement_min_paid)/;   /* not about what the page shows */
const LV_DET = /^rpc\/nex_get_details/;   /* every look at someone's personal details is counted, so it is never asked again just to compare: a change to details draws the page */
const lvKey = (path, m, h) => m + ' ' + path + ' ' + ((h || {}).Range || '') + ' ' + ((h || {}).Prefer || '');
function lvPrint(t) { let a = 5381, b = 52711; for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); a = (a * 33 ^ c) | 0; b = (b * 31 + c) | 0; } return t.length + '.' + a + '.' + b; }
const LV_WAIT = 30000;   /* a request that never answers must not stop live updates */
const lvDay = () => new Date().toDateString();
/* render() calls this at its start: a new page, a new list of reads. The answers fetched for the comparison belong to a live redraw only */
function lvFresh(bg) { LV.reads = { m: new Map(), day: lvDay(), at: Date.now(), full: false, det: false }; if (!bg) LV.pre = null; }
/* api() hands over every request. A save (or a server step) made on the page itself: the next ping draws it again, as before */
function lvSaw(path, opt) {
  const m = opt.method || 'GET', R = LV.reads;
  if (LV_SKIP.test(path)) return null;
  if (LV_DET.test(path)) { if (R) R.det = true; return null; }
  if (m !== 'GET' && m !== 'HEAD') { if (R) R.full = true; LV.pre = null; return null; }
  return R;
}
async function lvNote(R, path, opt, r) {
  try {
    const m = opt.method || 'GET', c = r.clone(), k = lvKey(path, m, opt.headers), p = lvPrint((r.headers.get('Content-Range') || '') + '|' + (m === 'HEAD' ? '' : await c.text())), had = R.m.get(k);
    if (had && had.p !== p) R.full = true;   /* a dialog asked the same thing and got a newer answer than the page behind it shows */
    R.m.set(k, { path, m, h: opt.headers, p });
  } catch (e) { R.full = true; }
}
/* the answer the comparison just fetched, once; null = ask the database */
function lvTake(path, opt) {
  if (!LV.pre || opt.signal) return null;
  const k = lvKey(path, opt.method || 'GET', opt.headers), x = LV.pre.get(k); if (!x) return null;
  LV.pre.delete(k); return new Response(x.head ? null : x.text, { status: 200, headers: { 'Content-Range': x.range, 'Content-Type': 'application/json' } });
}
/* 'same', 'diff' (LV.pre holds the answers) or 'offline' */
async function lvCompare(R) {
  if (!R || R.full || !R.m.size || R.m.size > 90 || R.day !== lvDay() || Date.now() - R.at > 30 * 60000 || (R.det && LV.tbls.has('nex_student_details'))) return 'diff';
  const todo = Array.from(R.m.entries()), got = new Map(); let diff = false;
  const one = async () => {
    for (let t; (t = todo.shift());) {
      const [k, x] = t, r = await api(x.path, { method: x.m === 'GET' ? undefined : x.m, headers: x.h, compare: true }), range = r.headers.get('Content-Range') || '', text = x.m === 'HEAD' ? '' : await r.text();
      if (lvPrint(range + '|' + text) !== x.p) diff = true;
      got.set(k, { head: x.m === 'HEAD', range, text });
    }
  };
  let late = null;
  try { await Promise.race([Promise.all([1, 2, 3, 4, 5, 6].map(one)), new Promise((res, no) => { late = setTimeout(() => no(new Error('late')), LV_WAIT); })]); } catch (e) { return e && e.status ? 'diff' : 'offline'; } finally { clearTimeout(late); }
  if (diff) LV.pre = got;
  return diff ? 'diff' : 'same';
}

function lvWants(tbl) {
  const h = location.hash.replace(/^#/, '') || '/';
  const p = LV_PAGES.find(x => x[0].test(h));
  if (!p) return false;
  return p[1] === null || p[1].indexOf(tbl) > -1;
}
/* true when refreshing now could get in the person's way */
function lvBusy() {
  if (typeof FP !== 'undefined' && FP.open && document.getElementById(FP.open)) return true;   /* someone is choosing filters */
  if (typeof modalStack !== 'undefined' && modalStack.length) return true;                    /* a dialog is open */
  if (document.body.classList.contains('nx-busy')) return true;                              /* a page is already loading */
  const now = Date.now();
  if (now - LV.touched < 1500) return true;                                                  /* just clicked or pressed something */
  if (typeof PY_SEL !== 'undefined' && PY_SEL.size > 0 && document.querySelector('#pyBody input[data-pysel]:checked')) return true;   /* Payments rows are ticked for a bulk change */
  if (typeof pyHolding === 'function' && pyHolding()) return true;                            /* Payments: something in the side panel is not saved yet, or a redraw after a save waits for the person (pyHolding) */
  const a = document.activeElement;
  if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.closest && a.closest('main.nx-main') && now - LV.keyed < 8000) return true;   /* typing in the page */
  return false;
}
/* no pings came for a while, so anything may have changed, personal details too */
function lvMissed() { LV.tbls.add('nex_student_details'); lvChanged(); }
/* something changed: refresh the page soon, but only when it is safe and not too often */
function lvChanged() {
  LV.dirty = true;
  if (LV.due) return;
  const wait = Math.max(600, LV_MIN_GAP - (Date.now() - LV.quiet));
  LV.due = setTimeout(lvTry, wait);
}
function lvTry() {
  LV.due = null;
  if (!LV.dirty || locked) return;
  if (HRS.locked) return;                            /* the opening-hours lock screen is up: refreshed when it lifts */
  if (document.hidden) return;                       /* refreshed when the tab is shown again */
  if (lvBusy()) { LV.due = setTimeout(lvTry, 1500); return; }
  if (location.hash === '#/calls' && typeof CL !== 'undefined' && CL.live) { LV.dirty = false; LV.tbls.clear(); LV.quiet = Date.now(); try { CL.live(); } catch (e) { console.warn('[live] refresh failed', e); } return; }   /* the Call Log redraws its list in place */
  lvLook();
}
let lvLooking = false;
async function lvLook() {
  if (lvLooking) return;   /* one comparison at a time: lvLook() looks again itself when more came in meanwhile */
  lvLooking = true; LV.dirty = false; LV.quiet = Date.now();
  const R = LV.reads, h = location.hash; let ans = 'diff';
  try { ans = await lvCompare(R); } catch (e) {}
  lvLooking = false;
  const again = LV.dirty;   /* another ping while asking: what was fetched may already be old */
  if (R !== LV.reads || h !== location.hash) { LV.pre = null; if (again) lvChanged(); return; }   /* the page was opened or drawn again meanwhile */
  if (ans === 'offline') { LV.pre = null; LV.dirty = true; if (!LV.due) LV.due = setTimeout(lvTry, 15000); return; }   /* keep what is on screen and try again */
  if (ans === 'same' && !R.full) { if (!again) LV.tbls.clear(); try { rfStamp(); } catch (e) {} if (again) { LV.dirty = false; lvChanged(); } return; }
  if (locked || HRS.locked || document.hidden || lvBusy()) { LV.pre = null; LV.dirty = true; if (!LV.due && !locked && !HRS.locked && !document.hidden) LV.due = setTimeout(lvTry, 1500); return; }   /* they started doing something: later */
  if (R.full) LV.pre = null;   /* they saved something meanwhile: the answers may be from before that */
  if (!again) LV.tbls.clear();
  LV.dirty = false;
  try { LV.bg = true; render().catch(() => {}).then(() => { LV.pre = null; }); } catch (e) { console.warn('[live] refresh failed', e); } finally { LV.bg = false; }
  if (again) lvChanged();   /* drawn with what was fetched, and looked at once more for what came in since */
}
function lvPing(rec) {
  if (!rec || !rec.tbl) return;
  if (rec.actor && rec.actor === ME.name && Date.now() - LV.wrote < 6000) return;           /* my own save: the page already refreshed */
  if (lvWants(rec.tbl)) { LV.tbls.add(rec.tbl); lvChanged(); }
}

function lvSend(o) { try { if (LV.ws && LV.ws.readyState === 1) LV.ws.send(JSON.stringify(o)); } catch (e) {} }
function lvRef() { return String(++LV.ref); }
function lvClose() { const w = LV.ws; LV.ws = null; LV.ok = false; if (w) { try { w.onclose = w.onerror = w.onmessage = w.onopen = null; w.close(); } catch (e) {} } }
function lvLater() {
  clearTimeout(LV.retry);
  const wait = Math.min(30000, 1000 * Math.pow(2, Math.min(LV.tries, 5))) + Math.random() * 800;
  LV.tries++;
  LV.retry = setTimeout(lvOpen, wait);
}
async function lvOpen() {
  if (locked || LV.ws) return;
  let tok = '';
  try { tok = await bearer(); } catch (e) { return lvLater(); }
  if (locked) return;
  let ws;
  try { ws = new WebSocket(SB.replace(/^http/, 'ws') + '/realtime/v1/websocket?apikey=' + encodeURIComponent(KEY) + '&vsn=1.0.0'); } catch (e) { return lvLater(); }
  LV.ws = ws; LV.tok = tok;
  ws.onopen = () => {
    const r = lvRef();
    lvSend({ topic: LV_TOPIC, event: 'phx_join', ref: r, join_ref: r, payload: {
      config: { broadcast: { ack: false, self: false }, presence: { key: '' }, postgres_changes: [{ event: 'INSERT', schema: 'public', table: 'nex_live_ping' }] },
      access_token: tok } });
  };
  ws.onmessage = ev => {
    let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
    if (!m) return;
    LV.off = 0;
    if (m.event === 'postgres_changes') { const d = m.payload && m.payload.data; if (d && d.type === 'INSERT') lvPing(d.record); return; }
    if (m.event === 'phx_reply' && m.topic === LV_TOPIC) {
      if (m.payload && m.payload.status === 'ok') {
        const gap = LV.tries > 0 || LV.dirty;   /* we were away: anything could have changed */
        LV.ok = true; LV.tries = 0;
        if (gap && LV.wasDown) lvMissed();
        LV.wasDown = false;
      } else { console.warn('[live] join refused', m.payload); lvClose(); lvLater(); }
      return;
    }
    if (m.event === 'system' && m.payload && m.payload.status === 'error') { console.warn('[live]', m.payload.message); return; }
    if (m.event === 'phx_close' || m.event === 'phx_error') { lvClose(); LV.wasDown = true; lvLater(); }
  };
  ws.onerror = () => {};
  ws.onclose = () => { LV.ws = null; LV.ok = false; LV.wasDown = true; if (!locked) lvLater(); };
}
/* every 25 s: keep the socket alive, pass on a renewed sign-in token, and refresh by timer when there is no socket */
function lvBeat() {
  if (locked) { lvClose(); clearTimeout(LV.retry); return; }
  if (LV.ws && LV.ws.readyState === 1) {
    lvSend({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: lvRef() });
    const t = ss.get('nex_sb_at');
    if (t && t !== LV.tok && tokenAlive(t, 30000)) { LV.tok = t; lvSend({ topic: LV_TOPIC, event: 'access_token', payload: { access_token: t }, ref: lvRef() }); }
  }
  if (!LV.ok) { if (++LV.off >= 3) { LV.off = 0; lvMissed(); } }   /* no live socket for ~75 s: refresh the page by timer instead */
  else LV.off = 0;
}
/* ---------- a new version of Yatra ----------
   yatra-version.json holds the same number as nex.html?v=N in index.html (scripts/check.mjs keeps them equal), so every release says so by itself. An open Yatra asks for it every
   3 minutes and when its tab is shown again. When the number is higher than this code's own, the page loads itself again on the same screen, still signed in.
   It waits while someone is typing, has a dialog open or has unsaved text on the page: then a bar with a Refresh now button says so. */
const VR = { mine: 401,   /* the version of this code: the same number again (check.mjs) */ next: 0, at: 0, t: null };
const VR_KEY = 'nx_ver_try';
/* text typed into the page itself (a dialog is covered by lvBusy) that a reload would lose */
function vrTyped() {
  return $$('main.nx-main input, main.nx-main textarea').some(e => !/^(search|checkbox|radio|date|hidden|button|submit)$/.test(e.type) && e.id !== 'slQ' && String(e.value || '').trim() !== String(e.defaultValue || '').trim());
}
function vrReload() {
  ss.set(VR_KEY, String(VR.next));
  const q = new URLSearchParams(location.search); q.set('v', String(VR.next));
  location.replace(location.pathname + '?' + q.toString() + (location.hash || '#/'));   /* '#/' so a refresh on the Overview stays there and is not taken for a fresh opening (viewStart in pl-view.js) */
}
function vrBar() {
  if ($('#verBar')) return;
  const n = $('#nav'); if (!n) return;
  n.insertAdjacentHTML('afterend', '<div id="verBar" class="nx-vobar hrs-bar is-info" role="status"><span class="hrs-bar-t">Yatra has been updated. It refreshes by itself once you have finished what you are typing.</span><button type="button" class="nx-btn sm" id="verNow">Refresh now</button></div>');
  $('#verNow').onclick = vrReload;
}
function vrTry() {
  clearTimeout(VR.t);
  if (!VR.next || locked) return;
  if (ss.get(VR_KEY) === String(VR.next)) return vrBar();   /* it already reloaded for this version and still opened the old one: never loop, leave the button */
  if (!lvBusy() && !vrTyped()) return vrReload();
  vrBar(); VR.t = setTimeout(vrTry, 5000);
}
async function vrCheck() {
  if (!VR.mine || VR.next || locked || Date.now() - VR.at < 20000) return;
  VR.at = Date.now();
  try {
    const r = await fetch('yatra-version.json?t=' + VR.at, { cache: 'no-store', credentials: 'omit' });
    const v = r.ok ? Number((await r.json()).v) : 0;
    if (v > VR.mine) { VR.next = v; vrTry(); }
  } catch (e) { /* offline, or the file is not there: asked again later */ }
}

function liveStart() {
  if (LV.started) return; LV.started = true;
  const touch = () => { LV.touched = Date.now(); };
  ['pointerdown', 'pointerup', 'keydown', 'touchstart'].forEach(e => document.addEventListener(e, touch, { capture: true, passive: true }));
  document.addEventListener('input', () => { LV.keyed = Date.now(); LV.touched = Date.now(); }, true);
  document.addEventListener('keydown', () => { LV.keyed = Date.now(); }, true);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    vrCheck();
    if (!LV.ws && !locked) { clearTimeout(LV.retry); lvOpen(); }
    if (LV.wasDown) lvMissed(); else if (LV.dirty) lvChanged();
  });
  window.addEventListener('online', () => { if (!LV.ws && !locked) { clearTimeout(LV.retry); lvOpen(); } });
  setInterval(vrCheck, 180000); vrCheck();
  LV.hb = setInterval(lvBeat, 25000);
  lvOpen();
}
