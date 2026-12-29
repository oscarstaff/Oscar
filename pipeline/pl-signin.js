'use strict';
/* pl-signin.js · Yatra · Yatra's own sign-in page (name and password, then a passkey or the authenticator code), and Sign Out.
   One of the Yatra files loaded by nex.html (list and order: PL_FILES in the loader). All of them share one global scope. */
/* =========================================================
   Nothing is handed over from Nexus (a launch token, #t=, in the address is ignored). The inline gate in nex.html keeps its card up unless this tab already holds
   an own session, and fires 'nex-login' (it also sets window.__nexLogin, because this file loads after the gate has run). This file then draws the sign-in form in that card. KEEP IN STEP with the gate: the same checks after a sign-in
   (has_app_access, current_staff_name, the two admin flags) and the same sessionStorage keys, plus nex_mode = 'own'.

   Order: (1) try to carry on a visit that is already signed in (the refresh token in localStorage nx_yt_rt, while it is under 12 hours old);
   (2) the form; (3) the same checks the gate makes; (4) the second step (secondStep in pl-security.js), only when the database wants one and does not have it
   (nex_second_step_ok): the passkey card for people with a passkey that counts, otherwise the authenticator code, or the set-up card when the person has no authenticator app yet;
   (5) keep the session and open Yatra. Yatra can use a passkey as the second step, with the code as a fallback. A passkey makes a new session of the same person: it replaces the password's session
   (that one is ended at the login service, for this browser only). Yatra's sign-in page asks for the password first. Words on this page are plain and every problem shows on the card, never in a toast. Nothing here logs a password, a token or a code.

   Keys written (own mode): sessionStorage ngate_nex, nex_user, nex_sb_at, nex_is_admin, nex_is_hub, nex_t0, nex_mode;
   localStorage nx_yt_rt (the one refresh token) and nx_yt_t0 (when the visit began). The refresh token is never in sessionStorage.
   ========================================================= */
const SI_WRONG_MAX = 5, SI_COOLDOWN_MS = 30000;   /* 5 wrong passwords in a row, then the form waits 30 seconds (a courtesy, the login service has its own limit) */
const SI_BAD = "Wrong name or password. Check your spelling and caps lock, or use 'Forgot password' below.";   /* the same for a wrong name and a wrong password, so the page does not say who has an account (29 Dec 2026). Keep in step with SIGNIN_WRONG in nexus-core.js */
const SI_NET = "Couldn't reach the sign-in service. Check your connection and try again.";
let siWrong = 0, siUntil = 0, siBusy = false, siStarted = false, siReload = false, siTick = null, siIcon = '';
(function () { const g = document.querySelector('#__gate .gate-ic') || document.querySelector('#lock .gate-ic'); siIcon = g ? g.outerHTML : ''; })();
const siScene = (document.querySelector('#__gate .gate-scene') || {}).outerHTML || '';   /* the drawing behind the card, kept for a card that is made again after a sign-out */
/* the drawing leans gently away from the mouse, nearer layers more; it stays still for anyone who asked for less motion */
if (typeof matchMedia === 'function' && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.addEventListener('pointermove', e => {
  const g = e.pointerType === 'mouse' && document.getElementById('__gate'); if (!g) return;
  g.style.setProperty('--gx', (0.5 - e.clientX / innerWidth).toFixed(3)); g.style.setProperty('--gy', (0.5 - e.clientY / innerHeight).toFixed(3));
}, { passive: true });

/* a copy of synthEmailFromName in nexus-core.js (keep in step): the sign-in email is made from the name */
function siEmailFromName(name) {
  const local = String(name).trim().toLowerCase().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, '.').replace(/\.+/g, '.').replace(/^\.|\.$/g, '');
  return local + '@oscars.local';
}
/* The card to draw in: the gate's card, or a new one when the gate is gone (after a sign-out or a lock). */
function siHost() {
  let g = document.getElementById('__gate');
  if (!g) { g = document.createElement('div'); g.id = '__gate'; g.innerHTML = siScene + '<div class="gate-card"></div>'; document.body.insertBefore(g, document.body.firstChild); }
  return g.querySelector('.gate-card');
}
const siPaint = (card, html, still) => { card.classList.toggle('si-still', !!still); card.innerHTML = siIcon + html; };   /* still = the same form again (a wrong password): it does not fade in a second time */
/* Name check: the typed name must equal a name in the staff list, ignoring capitals. Done here in plain JS on the whole list, never with a database "like" (where % and _ are wildcards). */
async function siMatchName(typed) {
  const r = await fetch(SB + '/rest/v1/staff_names?select=name&order=name.asc', { headers: { apikey: KEY, Authorization: 'Bearer ' + KEY } });
  if (!r.ok) throw new Error('names');
  const rows = await r.json(), want = String(typed).trim().toLowerCase();
  if (!want || !Array.isArray(rows)) return null;
  const hit = rows.find(x => x && String(x.name || '').trim().toLowerCase() === want);
  return hit ? hit.name : null;
}
/* password -> session. The words for each failure are the ones Nexus shows (nexus-core.js, doLoginWork). */
async function siPassword(name, pass) {
  let r, j = null;
  try {
    r = await fetch(SB + '/auth/v1/token?grant_type=password', { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: siEmailFromName(name), password: pass }) });
    try { j = await r.json(); } catch (e) {}
  } catch (e) { return { msg: SI_NET }; }
  if (r.ok && j && j.access_token && j.refresh_token) return { ok: true, s: { access_token: j.access_token, refresh_token: j.refresh_token }, full: j };   /* full: siHubKeep only */
  const e = String((j && (j.error_description || j.msg || j.message || j.error)) || '').toLowerCase(), c = String((j && j.error_code) || '');
  if (c === 'invalid_credentials' || e.indexOf('invalid login') !== -1 || e.indexOf('invalid credentials') !== -1) return { msg: SI_BAD, wrong: true };
  if (e.indexOf('email not confirmed') !== -1) return { msg: "Your account isn't activated yet. Ask an admin to set your password." };
  if (r.status === 429 || e.indexOf('rate') !== -1 || e.indexOf('too many') !== -1) return { msg: 'Too many attempts. Wait a few minutes and try again.' };
  if (!e) return { msg: SI_NET };
  return { msg: "Couldn't sign you in. If this keeps happening, ask an admin." };
}
/* ---------- keep Nexus signed in after the 6-digit code (28 Dec 2026) ----------
   A correct code makes the login service end every other sign-in of that person that has no code, on every device (its own rule; a passkey does not do it). Nexus signs in with a password only, so it was
   signed out about an hour after each code. Here the password that was just typed, and proved by the code, makes a new Nexus sign-in in place of the ended one. The password is not kept.
   Only when Nexus is signed in on THIS browser as the SAME person (never a new Nexus sign-in where there was none, never over someone else's), and not while Nexus is halfway through its own sign-in
   (nx_pk_due). If Nexus signed out or renewed meanwhile, theirs stands and the new one is ended. Nexus reads the stored copy again by itself (nexus-core.js, _checkSessionAlive), as it does for
   appsession.js. Best effort: whatever fails here, Yatra opens and Nexus asks for a sign-in later, as before.
   Since Yatra 375 the database checks the code itself (ccOwn in pl-security.js) and nobody is signed out anywhere, so this only runs after a first set-up, or if the database could not check. */
const HUB_KEY = 'oscars_auth';
function siHub(at) {
  try { const s = JSON.parse(ytLs.get(HUB_KEY) || 'null'); return s && s.access_token && s.refresh_token && !ytLs.get('nx_pk_due') && ownSameStrict(s.access_token, at) ? s : null; } catch (e) { return null; }
}
async function siHubKeep(name, pass, at) {
  try {
    const had = siHub(at); if (!had) return;   /* read after the code passed: Nexus may have renewed its sign-in while the code was being typed */
    const t = await siPassword(name, pass); if (!t.ok) return;
    const j = t.full, now = siHub(at), p = tokenPayload(j.access_token);
    if (!now || now.refresh_token !== had.refresh_token || !ownSameStrict(j.access_token, at)) { await siLogoutTok(j.access_token); return; }
    ytLs.set(HUB_KEY, JSON.stringify(Object.assign({}, j, { expires_at: j.expires_at || (p && p.exp), user: j.user || now.user })));
  } catch (e) {}
}
/* the checks made once a password is accepted: access to Yatra, the person's name and the admin flags */
async function siCheck(at) {
  const call = (fn, body) => fetch(SB + '/rest/v1/rpc/' + fn, { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + at, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  const r = await call('has_app_access', { p_app: 'nex' });
  if (r.status === 401 || r.status === 403) return { msg: 'Your sign-in did not work. Try again.' };
  if (!(r.ok && (await r.json()) === true)) return { msg: 'You do not have access to Yatra. Ask an admin.' };
  const nr = await call('current_staff_name'), name = nr.ok ? await nr.json() : null;
  if (!name) return { msg: 'Could not verify your identity. Try again, or ask an admin.' };
  const hr = await call('is_current_user_hub_admin'), isHub = hr.ok ? (await hr.json()) === true : false;
  const ar = await call('is_current_user_yatra_admin'), isAdmin = ar.ok ? (await ar.json()) === true : isHub;   /* until the database has the Yatra admin check, hub admins stay admins */
  let mustReset = false;
  try {
    const cr = await fetch(SB + '/rest/v1/staff_credentials?staff_name=eq.' + encodeURIComponent(name) + '&select=must_reset', { headers: { apikey: KEY, Authorization: 'Bearer ' + at } });
    const rows = cr.ok ? await cr.json() : [];
    mustReset = Array.isArray(rows) && rows.length > 0 && rows[0].must_reset === true;
  } catch (e) {}
  return { ok: true, name, isAdmin, isHub, mustReset };
}
/* 'yes' = the database wants a code and does not have one; 'no'; 'error' = could not tell and the person has an authenticator app, so do not guess */
async function siNeedsCode(at) {
  let st = null;
  try { const r = await fetch(SB + '/rest/v1/rpc/nex_mfa_state', { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + at, 'Content-Type': 'application/json' }, body: '{}' }); st = r.ok ? await r.json() : null; } catch (e) { st = null; }
  if (st && st.required === false) return 'no';
  if (st && st.required === true) return (await secStepOk(at)) ? 'no' : 'yes';
  /* the state could not be read: ask for the code only if the person has an authenticator app and the database has not accepted this session */
  try { if (!(await mfaList(at)).length) return 'no'; } catch (e) { return 'error'; }
  return (await secStepOk(at)) ? 'no' : 'yes';
}
async function siLogoutTok(tok) {
  if (!tok) return;
  try { await Promise.race([fetch(SB + '/auth/v1/logout?scope=local', { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + tok } }), ownSleep(1500)]); } catch (e) {}   /* this browser only; the Nexus session is not touched */
}
/* keep the session: the same sessionStorage keys the gate writes, plus nex_mode; the refresh token goes to localStorage only */
function siKeep(s, info, t0) {
  ytLs.set(YT_T0, String(t0));
  ownStore(s, true);                            /* nx_yt_rt (localStorage) and nex_sb_at; true = other Yatra tabs of the same person take this session */
  ss.set('ngate_nex', '1');
  ss.set('nex_user', info.name);
  ss.set('nex_is_admin', info.isAdmin ? '1' : '0');
  ss.set('nex_is_hub', info.isHub ? '1' : '0');
  ss.set('nex_t0', String(t0));
  ss.set('nex_mode', 'own');
}
/* open Yatra. After a lock (the page was already running) the page starts over, so nothing from the last visit is left in memory. */
function siDone(fresh) {
  ytLs.del('nx_yt_hint');
  /* a real sign-in with no page in the address is a fresh opening, so this history entry forgets that it was drawn before (navMark): the person's start page may open (viewStart) */
  if (fresh) try { if (!(location.hash || '').replace(/^#/, '')) history.replaceState(null, ''); } catch (e) {}
  try { if (window.OscarIdle && typeof OscarIdle.start === 'function') OscarIdle.start(fresh ? undefined : { keep: true }); } catch (e) {}   /* a new sign-in starts the idle clock (72 hours; the 12 hour cap above still ends a Yatra session first); the idle guard would not notice a sign-in after a long wait on this card */
  const g = document.getElementById('__gate'), card = g && g.querySelector('.gate-card');
  const watch = typeof MutationObserver !== 'undefined';
  if (card && (watch || siReload)) siPaint(card, '<div class="gate-t">Yatra</div><div class="gate-m" role="status">Opening Yatra…</div>');   /* the page behind is still being drawn: no blank screen in between */
  if (siReload) { try { location.reload(); } catch (e) {} return; }
  if (!watch) { if (g) g.remove(); try { window.dispatchEvent(new Event('nex-unlocked')); } catch (e) {} return; }   /* a browser that cannot watch the page: the card just goes, as before */
  try { window.dispatchEvent(new Event('nex-unlocked')); } catch (e) {}   /* the database calls start now, the card only waits to be uncovered */
  if (!g) return;
  /* the card stays until Yatra is on screen (or its own code or lock card is), then fades out; with reduced motion it just goes */
  const quiet = () => { try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return true; } };
  const shown = () => { const a = document.getElementById('app'), m = document.getElementById('mfa'), l = document.getElementById('lock'); return (a && !a.hidden) || (m && !m.hidden) || (l && !l.hidden) || locked; };
  let over = false, obs = null, cap = null;
  const leave = () => {
    if (over) return; over = true; if (obs) obs.disconnect(); clearTimeout(cap);
    if (quiet()) { g.remove(); return; }
    g.style.pointerEvents = 'none'; g.style.animation = 'nxbgout .11s var(--nx-in, ease-in) both';   /* quick: it is leaving */
    setTimeout(() => g.remove(), 140);
  };
  if (shown()) { leave(); return; }
  try { obs = new MutationObserver(() => { if (shown()) leave(); }); ['app', 'mfa', 'lock'].forEach(id => { const el = document.getElementById(id); if (el) obs.observe(el, { attributes: true, attributeFilter: ['hidden'] }); }); } catch (e) {}
  cap = setTimeout(() => { if (!over) siPaint(card, '<div class="gate-t">Yatra</div><div class="gate-m" role="alert">Yatra is taking longer than usual to open. Check your connection, then refresh this page.</div>'); }, 20000);   /* never a card that says "Opening" for ever; if Yatra does open after this, the card still leaves */
}
/* (1) carry on a visit: the stored refresh token, while it is under the 12 hour cap. Returns {ok:true}, {msg} (it was good but the checks said no) or null (show the form). */
async function siResume(card) {
  const rt = ytLs.get(YT_RT), t0 = Number(ytLs.get(YT_T0)) || 0;
  if (!rt) return null;
  let stale = false; try { stale = !!(window.OscarIdle && OscarIdle.staleOnLoad && OscarIdle.staleOnLoad()); } catch (e) {}
  if (!t0 || Date.now() - t0 > MAX_SESSION_MS || stale) { ytWipe(); return null; }
  let ok = false; try { ok = await ownRefresh(true); } catch (e) { ok = false; }
  const at = ss.get('nex_sb_at');
  const soft = () => { try { sessionStorage.removeItem('nex_sb_at'); } catch (e) {} return null; };   /* a blip (offline, a 5xx): show the form, leave the stored sign-in for the other tabs */
  if (!ok || !at) return soft();   /* ownRefresh already wiped it if the login service said the sign-in is gone */
  const back = async msg => { await siLogoutTok(at); ytWipe(); try { sessionStorage.removeItem('nex_sb_at'); } catch (e) {} return msg ? { msg } : null; };
  let info; try { info = await siCheck(at); } catch (e) { return soft(); }
  if (!info.ok || info.mustReset) return back(info.ok ? '' : info.msg);
  let need; try { need = await siNeedsCode(at); } catch (e) { need = 'error'; }
  let s = { access_token: at, refresh_token: ytLs.get(YT_RT) };
  if (need === 'error') return soft();
  if (need === 'yes') {
    const c = await secondStep(card, { tok: at, icon: siIcon, pkText: 'Use your passkey to carry on. Your device will ask for your fingerprint, face or screen lock.', text: 'Enter the 6-digit code from your authenticator app to carry on.', cancelText: 'Cancel and sign out', lockedCancelText: 'Sign in again' });
    if (!c.ok) return back(c.why === 'other' ? c.msg : '');
    s = c.fresh || !c.same ? c.s : { access_token: ss.get('nex_sb_at') || at, refresh_token: ytLs.get(YT_RT) || s.refresh_token };   /* same = nothing changed; read again, another tab may have renewed it meanwhile */
    if (c.fresh && !(await ownSwap(s))) { await pkEnd(s.access_token); return back(''); }   /* a passkey session replaces the stored one; the old one is ended at the login service */
  }
  siKeep(s, info, t0);
  return { ok: true };
}
/* (2) to (5) for a typed name and password. Resolves {ok:true} or {msg, wrong?, nexus?}; throws never (the caller still guards). */
async function siAttempt(card, typed, pass) {
  let name; try { name = await siMatchName(typed); } catch (e) { return { msg: SI_NET }; }
  if (!name) return { msg: SI_BAD, wrong: true };   /* wrong: counts towards the wait too, or the wait would tell the two apart */
  const t = await siPassword(name, pass);
  if (!t.ok) return t;
  const at = t.s.access_token;
  let info; try { info = await siCheck(at); } catch (e) { await siLogoutTok(at); return { msg: SI_NET }; }
  if (!info.ok) { await siLogoutTok(at); return { msg: info.msg }; }
  if (info.mustReset) { await siLogoutTok(at); return { msg: 'Your password must be changed first. Open Nexus, sign in there and set a new one.', nexus: true }; }
  let need; try { need = await siNeedsCode(at); } catch (e) { need = 'error'; }
  if (need === 'error') { await siLogoutTok(at); return { msg: "Couldn't check two-step login. Check your connection and try again." }; }
  let s = t.s;
  if (need === 'yes') {
    const c = await secondStep(card, { tok: at, icon: siIcon, pkText: 'Use your passkey to finish signing in. Your device will ask for your fingerprint, face or screen lock.', text: 'Enter the 6-digit code from your authenticator app to finish signing in.', setupText: 'Yatra asks for a 6-digit code as well as your password.', cancelText: 'Cancel and sign out', lockedText: 'Too many wrong codes. Sign in again.', lockedCancelText: 'Sign in again' });
    if (!c.ok) {
      await siLogoutTok(at);   /* signed out of this browser only */
      return { msg: c.why === 'other' ? c.msg : c.why === 'tries' ? 'Too many wrong codes. Sign in again.' : c.why === 'error' ? "Couldn't check two-step login. Check your connection and try again." : 'You were signed out because the code was not entered. Sign in again to carry on.' };
    }
    if (!c.same) s = c.s;
    if (c.fresh) await siLogoutTok(at);   /* the passkey made a new session: the password's one ends here (this browser only), the new one is kept below */
    else if (!c.same) await Promise.race([siHubKeep(name, pass, at), ownSleep(4000)]);   /* a code ended the Nexus sign-in: put it back. Never holds Yatra up for more than 4 seconds */
  }
  siKeep(s, info, Date.now());
  return { ok: true };
}
/* the sign-in form. note: { text, bad, nexus } shows above the fields (bad = red). */
/* Yatra opened from a signed-in Nexus: Nexus leaves the name for 10 minutes (the name only, never a token). It is filled in for the person to check; the name is still matched and the password still asked. */
function siHint() {
  try { const j = JSON.parse(ytLs.get('nx_yt_hint') || 'null'); if (j && typeof j.n === 'string' && j.n && Date.now() - Number(j.t) < 10 * 60 * 1000) return j.n.slice(0, 80); } catch (e) {}
  return '';
}
function siForm(card, note, typed) {
  const again = !!card.querySelector('#siForm');
  siPaint(card, '<div class="gate-t">Yatra</div><div class="gate-m">Sign in with your Nexus name and password.</div>' +
    '<form class="si-f" id="siForm" method="post" action="#" novalidate>' +
    '<label class="si-l" for="siName">Your full name</label><input class="si-in" id="siName" name="username" type="text" autocomplete="username" autocapitalize="words" autocorrect="off" spellcheck="false" enterkeyhint="next">' +
    '<label class="si-l" for="siPass">Password</label><div class="si-pw"><input class="si-in" id="siPass" name="password" type="password" autocomplete="current-password" enterkeyhint="go"><button type="button" class="si-eye" id="siEye" aria-pressed="false" aria-label="Show password">Show</button></div>' +
    '<div class="si-note" id="siNote" role="status" hidden></div><div class="mfa-err" id="siErr" role="alert" hidden></div>' +
    '<button type="submit" class="mfa-btn" id="siGo">Sign in</button></form>' +
    '<p class="mfa-small"><a class="si-link" href="./">Forgot password? Open Nexus</a></p>', again);
  const form = card.querySelector('#siForm'), nameIn = card.querySelector('#siName'), passIn = card.querySelector('#siPass'), err = card.querySelector('#siErr'), nt = card.querySelector('#siNote'), go = card.querySelector('#siGo');
  nameIn.value = typed || siHint();
  const eye = card.querySelector('#siEye');
  eye.addEventListener('click', () => {   /* Show / Hide password, like Nexus; the field keeps its text and focus */
    const on = passIn.type === 'password';
    passIn.type = on ? 'text' : 'password'; eye.textContent = on ? 'Hide' : 'Show'; eye.setAttribute('aria-pressed', on ? 'true' : 'false'); eye.setAttribute('aria-label', on ? 'Hide password' : 'Show password');
    passIn.focus();
  });
  const say = (m, withLink, quiet) => {
    if (quiet) err.setAttribute('aria-live', 'off'); else err.removeAttribute('aria-live');   /* the countdown is read out once, not every second */
    err.textContent = m || ''; err.hidden = !m;
    if (m && withLink) { err.appendChild(document.createTextNode(' ')); const a = document.createElement('a'); a.className = 'si-link'; a.href = './'; a.textContent = 'Open Nexus'; err.appendChild(a); }
    if (m) { nameIn.setAttribute('aria-invalid', 'true'); passIn.setAttribute('aria-invalid', 'true'); } else { nameIn.removeAttribute('aria-invalid'); passIn.removeAttribute('aria-invalid'); }
  };
  if (note && note.text) { if (note.bad) say(note.text, note.nexus); else { nt.textContent = note.text; nt.hidden = false; } }
  /* the wait after too many wrong passwords: the button is off and the words count down */
  const waitLeft = () => Math.max(0, siUntil - Date.now());
  const waitText = () => 'Too many tries. Wait ' + Math.max(1, Math.ceil(waitLeft() / 1000)) + ' seconds and try again.';
  const waiting = () => {
    if (siTick) { clearInterval(siTick); siTick = null; }
    if (!waitLeft()) { go.disabled = false; return; }
    go.disabled = true; say(waitText());
    siTick = setInterval(() => { if (!document.body.contains(go)) { clearInterval(siTick); siTick = null; return; } if (!waitLeft()) { clearInterval(siTick); siTick = null; go.disabled = false; say(''); } else say(waitText(), false, true); }, 1000);
  };
  waiting();
  form.addEventListener('submit', async ev => {
    ev.preventDefault();
    if (siBusy) return;
    if (waitLeft()) { waiting(); return; }
    const typedName = nameIn.value.trim(), pass = passIn.value;
    if (!typedName) { say('Please enter your name.'); nameIn.focus(); return; }
    if (!pass) { say('Please enter your password.'); passIn.focus(); return; }
    siBusy = true; go.disabled = true; go.textContent = 'Signing in…'; say(''); card.classList.remove('si-still');   /* the next card (the code) fades in */
    let r; try { r = await siAttempt(card, typedName, pass); } catch (e) { r = { msg: SI_NET }; }
    siBusy = false;
    if (r.ok) { siWrong = 0; siDone(true); return; }
    if (r.wrong) { siWrong++; if (siWrong >= SI_WRONG_MAX) { siWrong = 0; siUntil = Date.now() + SI_COOLDOWN_MS; } }
    siForm(card, { text: r.msg, bad: true, nexus: r.nexus }, typedName);
    const p = card.querySelector('#siPass'); if (p) p.focus();
  });
  setTimeout(() => { try { (nameIn.value ? passIn : nameIn).focus(); } catch (e) {} }, 30);
}
/* the gate has no own session for this tab: try to carry on a stored one, otherwise show the form (note = a sentence to show above it) */
async function siStart(note) {
  if (siStarted) return; siStarted = true;
  const card = siHost();
  siPaint(card, '<div class="gate-t">Yatra</div><div class="gate-m">Checking access…</div>');
  let r = null; try { r = await siResume(card); } catch (e) { r = null; }
  if (r && r.ok) { siDone(false); return; }
  siForm(card, r && r.msg ? { text: r.msg, bad: true } : (note ? { text: note } : null));
}
/* after a sign-out or a lock: the sign-in card on top of everything, and the page starts over once the person is back in */
function siOpen(note) {
  siReload = true; siStarted = true;
  const l = document.getElementById('lock'); if (l) l.hidden = true;
  siForm(siHost(), note ? { text: note } : null);
}
/* Sign Out: this browser's Yatra session only (the Nexus session is not touched). No confirmation: it is one tap and signing in again is quick. */
async function siSignOut() {
  const at = ss.get('nex_sb_at'), rt = ytLs.get(YT_RT);
  await Promise.race([ownRevoke(at, rt), ownSleep(2500)]);   /* renews an expired access token first, so the logout is not refused */
  try { sessionStorage.removeItem('nex_sb_at'); } catch (e) {}   /* already revoked: endSession must not try again */
  if (!locked) endSession('out');   /* wipes the session keys, tells the other Yatra tabs, hides the page */
  ytWipe();                          /* nx_yt_rt and nx_yt_t0, even if the page was already locked */
  siOpen('');
}
window.addEventListener('nex-login', ev => { siStart(ev && ev.detail && ev.detail.note); });
if (window.__nexLogin) siStart(window.__nexLogin.note);
document.addEventListener('click', ev => {
  const a = ev.target && ev.target.closest && ev.target.closest('#lockGo');
  if (a && a.dataset.own) { ev.preventDefault(); siOpen(''); }   /* the lock screen of an own session: "Sign in" */
});
