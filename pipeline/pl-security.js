'use strict';
/* pl-security.js · Yatra · Two-step login check and the Admin security card.
   One of the Yatra files loaded by nex.html (list and order: PL_FILES in the loader). All of them share one global scope. */
/* =========================================================
   Two-step login, Yatra side. Launched from Nexus ('hub' mode), the 6-digit code is asked in Nexus (it holds the refresh token that a code
   check swaps), so Yatra never confirms codes itself. Signed in on Yatra's own page ('own' mode, pl-signin.js) Yatra holds its own session
   and asks for the code itself (stepUpCode below); passkeys stay in Nexus. Either way this file (1) refuses to open without a code-verified
   session when the switch is on, and (2) shows the admin card: switch, who has set up, reset, passkeys.
   A passkey sign-in (the session token's amr list, last 16 hours) counts as the second step for people who also have an authenticator app,
   so those people are not asked for a code. The database enforces the rule (nex_open() needs aal2 or that passkey). For a passkey session this file asks the same
   database function (nex_second_step_ok) and believes its answer, so the screen and the database cannot disagree: any doubt (an error, no function yet) means the code is asked.
   ========================================================= */
function aalNow() { const c = tokenPayload(ss.get('nex_sb_at')); return (c && c.aal) || 'aal1'; }
/* true when this session started with a passkey in the last 16 hours (the same test as Nexus and the database) */
function passkeyNow() {
  const c = tokenPayload(ss.get('nex_sb_at')), now = Date.now() / 1000;
  return !!(c && Array.isArray(c.amr) && c.amr.some(a => a && a.method === 'passkey' && Number(a.timestamp) > 0 && now - Number(a.timestamp) < 57600));
}
/* The database's own answer to "has this session done the second step?". Only a real true/false is remembered (60 seconds, for this token), so opening a card is not slowed.
   Anything else (an error, a non-OK reply, the function missing) counts as false and is asked again next time. A dead session still ends as usual. */
let secStepMemo = null;
async function secStepOk(tok) {
  if (tok) {   /* sign-in page: ask as this token, before the page holds it (nothing remembered, nothing ends) */
    try { const r = await fetch(SB + '/rest/v1/rpc/nex_second_step_ok', { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: '{}' }); return r.ok && (await r.json()) === true; }
    catch (e) { return false; }
  }
  const t = ss.get('nex_sb_at');
  if (secStepMemo && secStepMemo.t === t && Date.now() - secStepMemo.at < 60000) return secStepMemo.ok;
  let ok = false;
  try {
    const v = await (await api('rpc/nex_second_step_ok', { method: 'POST', body: {} })).json();
    if (typeof v === 'boolean') { ok = v; secStepMemo = { t: t, ok: ok, at: Date.now() }; }
  } catch (e) { if (e && e.message === 'session') throw e; }
  return ok;
}
/* true when a fresh passkey sign-in counts as the second step: the person has an authenticator app AND the database agrees */
async function passkeyStrong() {
  if (!passkeyNow()) return false;
  try { return !!(await mfaList()).length && await secStepOk(); }
  catch (e) { if (e && e.message === 'session') throw e; return false; }
}
/* tok (optional) = act as that token (the sign-in page, before the session is kept); a dead session then only throws, it does not end the page */
async function authApi(path, tok) {
  const r = await fetch(SB + '/auth/v1/' + path, { headers: { apikey: KEY, Authorization: 'Bearer ' + (tok || await bearer()) } });
  let j = null; try { j = await r.json(); } catch (e) {}
  if (!tok && !r.ok && j && (j.error_code === 'session_not_found' || /session from session_id claim.*does not exist/i.test(j.msg || j.message || ''))) { endSession('gone'); throw new Error('session'); }
  if (!r.ok) { const e = new Error((j && (j.msg || j.message)) || ('Request failed (' + r.status + ')')); e.status = r.status; throw e; }
  return j;
}
/* the token stays valid for up to an hour after Supabase ends the session, so ask the login service now and then */
async function sessionAlive() { if (locked) return; try { await authApi('user'); } catch (e) { /* only a dead session locks (authApi does that); a network blip does not */ } }
async function mfaList(tok) { const u = await authApi('user', tok); return ((u && u.factors) || []).filter(f => f.factor_type === 'totp' && f.status === 'verified'); }
/* runs once before the app is drawn; never resolves when a code is needed and missing */
function mfaGate() {
  return new Promise(async resolve => {
    try {
      const st = await (await api('rpc/nex_mfa_state', { method: 'POST', body: {} })).json();
      if (st && st.required && !(!ownMode() && aalNow() === 'aal2') && !(await secStepOk())) {   /* the database's own answer, so the screen and the database cannot disagree */
        if (ownMode()) {
          /* this page signed in on its own, so it asks for the code itself (the card cannot be closed: the only way out is signing out) */
          if (await stepUpCode({ must: true })) { resolve(true); return; }
          return;
        }
        const box = $('#mfa'), card = $('#mfaCard');
        card.innerHTML = '<div class="gate-t mfa-t">Enter your code in Nexus</div><p class="mfa-p">Yatra needs your 6-digit code. Go back to Nexus, open the Yatra card on the Nodes page, and enter the code from your authenticator app (or set it up if this is your first time).</p>';
        box.hidden = false; return;
      }
    } catch (e) { if (e.message === 'session') return; }
    resolve(true);
  });
}
/* ---------- The code card (own mode only) ----------
   codeStep draws the 6-digit code card, or the set-up card when the person has no authenticator app yet, into host (a .gate-card element).
   It talks to the login service directly: GET user (the factor list), POST factors/{id}/challenge then /verify; the reply to /verify is the same session at aal2 (new access and refresh token).
   Resolves {ok:true, s:{access_token, refresh_token}} or {ok:false, why:'cancel'|'tries'|'error'}. Every problem shows on the card, never in a toast. Nothing is logged: not the code, not a token.
   o: tok (act as this token; default the page's own), icon (html kept at the top), text, cancelText, lockedText, lockedCancelText, abort (an object that gets .cancel() to close the card from outside), enrol (false = never offer set-up). */
const CC_TRIES = 5;
const ccDigits = v => String(v || '').replace(/\D/g, '').slice(0, 6);
function ccMsg(kind) {
  return kind === 'rate' ? 'Too many tries. Wait a minute and try again.'
    : kind === 'net' ? "Couldn't reach the sign-in service. Try again."
    : kind === 'wrong' ? "That code did not match. Check your phone's clock is set automatically."
    : 'Something went wrong. Try again.';
}
async function ccPost(path, tok, body) {
  let r, j = null;
  try { r = await fetch(SB + '/auth/v1/' + path, { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }); }
  catch (e) { return { kind: 'net' }; }
  try { j = await r.json(); } catch (e) {}
  if (r.status === 429) return { kind: 'rate' };
  if (!r.ok) return { kind: (r.status === 400 || r.status === 422) ? 'wrong' : 'other', status: r.status };
  return { ok: true, j: j };
}
/* challenge, then verify. kind: 'wrong' (counts as a wrong code), 'rate', 'net', 'other' (neither counts) */
async function ccVerify(tok, factorId, code) {
  const c = await ccPost('factors/' + encodeURIComponent(factorId) + '/challenge', tok, {});
  if (!c.ok) return { kind: c.kind === 'wrong' ? 'other' : c.kind };
  if (!c.j || !c.j.id) return { kind: 'other' };
  const v = await ccPost('factors/' + encodeURIComponent(factorId) + '/verify', tok, { challenge_id: c.j.id, code: code });
  if (!v.ok) return { kind: v.kind };
  if (!v.j || !v.j.access_token || !v.j.refresh_token) return { kind: 'other' };
  return { ok: true, s: { access_token: v.j.access_token, refresh_token: v.j.refresh_token } };
}
/* start set-up: drop half-finished ones first (a person can leave the card), then ask for a new one */
async function ccEnrolStart(tok) {
  try {
    const u = await authApi('user', tok);
    for (const f of ((u && u.factors) || []).filter(x => x.status !== 'verified')) {
      try { await fetch(SB + '/auth/v1/factors/' + encodeURIComponent(f.id), { method: 'DELETE', headers: { apikey: KEY, Authorization: 'Bearer ' + tok } }); } catch (e) {}
    }
  } catch (e) { return null; }
  const r = await ccPost('factors', tok, { factor_type: 'totp', friendly_name: 'Yatra ' + Date.now(), issuer: 'Oscars Yatra' });
  if (!r.ok || !r.j || !r.j.id || !r.j.totp) return null;
  const qr = String(r.j.totp.qr_code || ''), at = qr.search(/<svg[\s>]/i);
  return { id: r.j.id, secret: String(r.j.totp.secret || ''), img: at >= 0 ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(qr.slice(at)) : '' };
}
function codeStep(host, o) {
  o = o || {};
  return new Promise(async resolve => {
    let done = false, factor = null, enrol = null, wrong = 0, busy = false, shut = false;   /* shut = too many wrong codes: nothing more is sent */
    const finish = r => { if (done) return; done = true; resolve(r); };
    const icon = o.icon || '';
    const paint = html => { host.innerHTML = icon + html; };
    if (o.abort) o.abort.cancel = () => finish({ ok: false, why: 'cancel' });
    const errCard = (msg, label) => { paint('<div class="gate-t mfa-t">Two-step login</div><p class="mfa-p" role="alert">' + esc(msg) + '</p><div class="mfa-f"><button type="button" class="mfa-btn" id="ccBack">' + esc(label || 'Back') + '</button></div>'); const b = host.querySelector('#ccBack'); if (b) { b.onclick = () => finish({ ok: false, why: 'error' }); b.focus(); } };
    paint('<div class="gate-t mfa-t">Two-step login</div><p class="mfa-p">Checking…</p>');
    const tok = o.tok || (await bearer().catch(() => ''));
    if (!tok) { errCard('Your sign-in has ended. Sign in again.'); return; }
    try { factor = (await mfaList(tok))[0] || null; } catch (e) { errCard("Couldn't check two-step login. Check your connection and try again."); return; }
    if (!factor && o.enrol !== false) {
      enrol = await ccEnrolStart(tok);
      if (!enrol) { errCard("Couldn't start two-step setup. Try again."); return; }
    }
    if (!factor && !enrol) { errCard("Couldn't check two-step login. Try again."); return; }
    const cancelText = o.cancelText || 'Cancel';
    const secret = enrol ? enrol.secret.replace(/(.{4})/g, '$1 ').trim() : '';
    paint('<div class="gate-t mfa-t">' + (enrol ? 'Set up two-step login' : 'Enter your code') + '</div>' +
      (enrol
        ? '<p class="mfa-p">' + esc(o.setupText || 'Yatra asks for a 6-digit code as well as your password.') + '</p><ol class="mfa-ol"><li>Install an authenticator app on your phone (Google Authenticator, Microsoft Authenticator or Authy).</li><li>In the app, add a new account. Scan the picture, or copy the key below and paste it into the app.</li><li>Type the 6 digits the app shows.</li></ol>' +
          (enrol.img ? '<div class="mfa-qr"><img src="' + enrol.img + '" alt="QR code for your authenticator app" width="168" height="168"></div>' : '') +
          '<p class="mfa-small" style="margin:0 0 4px">Cannot scan the picture? Use this key instead:</p><div class="mfa-key" id="ccKey">' + esc(secret) + '</div><button type="button" class="si-link" id="ccCopy">Copy key</button>'
        : '<p class="mfa-p">' + esc(o.text || 'Enter the 6-digit code from your authenticator app.') + '</p>') +
      '<form class="mfa-f" id="ccForm" novalidate><label class="si-l" for="ccCode">6-digit code</label><input class="mfa-in" id="ccCode" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="14" placeholder="000000" aria-describedby="ccErr">' +
      '<div class="mfa-err" id="ccErr" role="alert" hidden></div><button type="submit" class="mfa-btn" id="ccGo">' + (enrol ? 'Turn on' : 'Continue') + '</button><button type="button" class="si-link" id="ccNo">' + esc(cancelText) + '</button></form>' +
      (enrol ? '' : '<p class="mfa-small">Lost your phone? Ask an admin to reset your two-step login.</p>'));
    const form = host.querySelector('#ccForm'), inp = host.querySelector('#ccCode'), err = host.querySelector('#ccErr'), go = host.querySelector('#ccGo'), no = host.querySelector('#ccNo');
    const say = m => { err.textContent = m; err.hidden = !m; if (m) inp.setAttribute('aria-invalid', 'true'); else inp.removeAttribute('aria-invalid'); };
    inp.addEventListener('input', () => { const v = ccDigits(inp.value); if (v !== inp.value) inp.value = v; });
    no.onclick = () => { if (!busy) finish({ ok: false, why: 'cancel' }); };
    const cp = host.querySelector('#ccCopy');
    if (cp) cp.onclick = async () => {   /* the key goes to the clipboard; if the phone refuses, the key text is selected so it can be copied by hand */
      let ok = false;
      try { await navigator.clipboard.writeText(enrol.secret); ok = true; } catch (e) {
        try { const k = host.querySelector('#ccKey'), rg = document.createRange(); rg.selectNodeContents(k); const sl = getSelection(); sl.removeAllRanges(); sl.addRange(rg); ok = document.execCommand('copy'); } catch (e2) {}
      }
      cp.textContent = ok ? 'Copied' : 'Touch and hold the key to copy it';
      setTimeout(() => { if (document.body.contains(cp)) cp.textContent = 'Copy key'; }, 3000);
    };
    form.addEventListener('submit', async ev => {
      ev.preventDefault(); if (busy || done || shut) return;
      const code = ccDigits(inp.value);
      if (code.length !== 6) { say('Enter the 6 digits shown in your app.'); inp.focus(); return; }
      busy = true; go.disabled = true; no.disabled = true; go.textContent = 'Checking…'; say('');
      const r = await ccVerify(tok, enrol ? enrol.id : factor.id, code);
      busy = false; go.disabled = false; no.disabled = false; go.textContent = enrol ? 'Turn on' : 'Continue';
      if (r.ok) { finish({ ok: true, s: r.s }); return; }
      if (r.kind === 'wrong') wrong++;
      if (wrong >= CC_TRIES) {   /* locked for this attempt: only the way out is left */
        shut = true; say(o.lockedText || 'Too many wrong codes. Sign in again.'); inp.value = ''; inp.disabled = true; go.hidden = true; no.textContent = o.lockedCancelText || 'Sign in again'; no.onclick = () => finish({ ok: false, why: 'tries' }); no.focus(); return;
      }
      say(ccMsg(r.kind)); inp.value = ''; inp.focus();
    });
    if (!enrol) setTimeout(() => { try { inp.focus(); } catch (e) {} }, 30);   /* set-up: no auto focus, the keyboard would hide the picture and the key */
  });
}
/* Ask for the code on the page's own session (own mode only; in a Nexus launch the code is asked in Nexus, so this says no at once).
   Used to open Yatra after a switch-on, for "Stay signed in", and for the admin actions the database wants a code check for.
   o.must: the card cannot be closed (opening Yatra); its only way out is signing out. o.abort: see codeStep. o.high: show above the red idle panel.
   Resolves true when the session is now code-verified (the new tokens are kept like any renewal), false otherwise. */
let ccRun = null;
function stepUpCode(o) {
  if (ccRun) return ccRun;   /* one card at a time: a second ask joins the one that is open */
  ccRun = stepUpRun(o || {}).finally(() => { ccRun = null; });
  return ccRun;
}
async function stepUpRun(o) {
  const box = $('#mfa'), card = $('#mfaCard');
  if (!ownMode() || !box || !card) return false;
  const prevZ = box.style.zIndex; if (o.high) box.style.zIndex = '100700';
  box.hidden = false;
  let ok = false;
  try {
    const r = await codeStep(card, {
      abort: o.abort,
      text: o.text || 'Enter the 6-digit code from your authenticator app.',
      setupText: 'Yatra now asks for a 6-digit code as well as your password.',
      cancelText: o.must ? 'Sign out' : 'Cancel', lockedText: o.must ? 'Too many wrong codes. Sign out and sign in again.' : 'Too many wrong codes. Close this and try again.', lockedCancelText: o.must ? 'Sign out' : 'Close'
    });
    if (r.ok) { ownStore(r.s); secStepMemo = null; ok = true; }
    else if (o.must && !locked && typeof siSignOut === 'function') { await siSignOut(); }   /* the person chose to leave (or ran out of tries) */
  } finally { if (!locked) { box.hidden = true; card.innerHTML = ''; } box.style.zIndex = prevZ; }
  return ok;
}

/* ---------- Admin page card ---------- */
function secCard() {
  return '<div class="nx-card"><div class="nx-card-h"><div><h3>Two-step login</h3><div class="nx-muted">A 6-digit code from an authenticator app, asked when a person opens Yatra (in Nexus, or on Yatra’s own sign-in page). People who have set up the code and sign in to Nexus with a passkey are not asked for it.</div></div></div><div id="adSec" class="nx-card-b"><div class="nx-skel" style="width:50%"></div></div></div>';
}
/* The database wants this person's own code check first for some admin actions. In own mode the code is asked here and the action runs again;
   after a Nexus launch the code can only be entered in Nexus, so the error says so. again = what to do after the code, in a few words. */
async function withStepUp(call, again) {
  try { return await call(); }
  catch (e) {
    const t = String(e && e.message || '');
    if (!/code (or passkey )?first/i.test(t)) throw e;
    if (ownMode()) { if (await stepUpCode()) return await call(); throw new Error('Your own sign-in needs its code check first. Enter your 6-digit code when it asks, then ' + again + '.'); }
    throw new Error('Your own sign-in needs its code check first. Open Yatra from the Nexus Nodes page, enter your 6-digit code, then ' + again + '.');
  }
}
async function bindSec() {
  const box = $('#adSec'); if (!box) return;
  try {
    const st = await (await api('rpc/nex_mfa_state', { method: 'POST', body: {} })).json();
    const mine = (await mfaList())[0] || null, strong = aalNow() === 'aal2' || await passkeyStrong();
    let h = '<div class="nx-row-s"><div><b>Your account</b><div class="nx-muted">' + (mine ? 'Two-step login is set up for you.' : (ownMode() ? 'Not set up yet.' : 'Not set up yet. Open Yatra from the Nexus Nodes page to set it up.')) + '</div></div>' + (!mine && ownMode() ? '<div class="nx-btnrow"><button class="nx-btn primary sm" id="secSetup">Set up now</button></div>' : '') + '</div>';
    const pkBy = {};   /* staff name -> their passkeys, filled for admins below */
    let pkKnown = false;   /* false when the passkey list could not be read: the column then says so instead of claiming nobody has one */
    if (ME.admin) {
      let roster = [];
      try { roster = await (await api('rpc/nex_mfa_roster', { method: 'POST', body: {} })).json(); } catch (e) {} if (!Array.isArray(roster)) roster = [];
      const unset = roster.filter(r => !r.enrolled).length;
      h += '<hr class="nx-hr"><div class="nx-row-s"><div><b>Required for everyone: ' + (st.required ? 'On' : 'Off') + '</b><div class="nx-muted">' +
        (st.required ? 'Yatra shows nothing to anyone who has not entered a code this sign-in.' : (mine && strong ? 'Once you turn this on, each person is walked through setup when they next open Yatra.' + (unset ? ' ' + unset + ' of ' + roster.length + ' have not set up yet.' : '') : 'Set up your own code first (' + (ownMode() ? 'press Set up now above' : 'open Yatra from Nexus') + '), then you can turn this on.')) +
        '</div></div><div class="nx-btnrow"><button class="nx-btn ' + (st.required ? '' : 'primary') + ' sm" id="secReq"' + (!st.required && !(mine && strong) ? ' disabled' : '') + '>' + (st.required ? 'Turn off' : 'Require for everyone') + '</button></div></div>';
      let pks = []; try { pks = await (await api('rpc/nex_admin_passkey_roster', { method: 'POST', body: {} })).json(); pkKnown = Array.isArray(pks); } catch (e) {} if (!Array.isArray(pks)) pks = [];
      pks.forEach(x => { pkBy[x.staff_name] = x; });
      h += roster.length ? '<div class="nx-tablewrap" style="margin-top:10px"><table class="nx-table auto tight"><thead><tr><th>Staff member</th><th>Code</th><th>Passkeys</th><th></th></tr></thead><tbody>' +
        roster.map(r => { const k = pkBy[r.staff_name], n = k ? Number(k.passkeys) || 0 : 0; return '<tr><td>' + esc(r.staff_name) + '</td><td>' + (r.enrolled ? '<span class="nx-pill ok">Set up</span>' : '<span class="nx-pill">Not yet</span>') + '</td><td>' + (!pkKnown ? '<span class="nx-muted">Not available</span>' : n ? '<span class="nx-pill ok">' + n + (n === 1 ? ' passkey' : ' passkeys') + '</span> <button class="nx-btn sm" data-pk="' + esc(r.staff_name) + '" aria-label="Remove a passkey for ' + esc(r.staff_name) + '">Remove</button>' : '<span class="nx-muted">None</span>') + '</td><td>' + (r.enrolled && r.staff_name !== ME.name ? '<button class="nx-btn sm" data-reset="' + esc(r.staff_name) + '">Reset</button>' : '') + '</td></tr>'; }).join('') + '</tbody></table></div>' : '';
    }
    box.innerHTML = h;
    const again = () => bindSec();
    if ($('#secSetup')) $('#secSetup').onclick = async () => { await stepUpCode(); again(); };
    if ($('#secReq')) $('#secReq').onclick = async () => {
      const on = !st.required;
      if (!await confirmBox(on ? 'Require the 6-digit code for everyone?' : 'Stop requiring the code?', on ? 'Each person sets up an authenticator app the next time they open Yatra (about a minute). Until they do, they see nothing in Yatra.' : 'Yatra goes back to protecting student data with passwords only.', on ? 'Require it' : 'Turn off', !on)) return;
      try { await api('rpc/nex_set_mfa_required', { method: 'POST', body: { p_on: on } }); toast(on ? 'Required for everyone' : 'No longer required'); } catch (e) { showError(e); }
      again();
    };
    /* an admin removes a lost passkey for someone else: the dialog names the person and the passkey, and any problem shows inside it */
    $$('[data-pk]', box).forEach(b => b.onclick = () => {
      const who = b.dataset.pk, k = pkBy[who], items = (k && Array.isArray(k.items)) ? k.items : [];
      if (!items.length) return;
      const nm = x => (x && x.name) || 'Passkey';
      const desc = x => nm(x) + ' (added ' + (fmtDate(x.created_at) || 'earlier') + ', ' + (x.last_used_at ? 'last used ' + fmtDate(x.last_used_at) : 'never used') + ')';
      const pick = items.length > 1
        ? '<label class="nx-lbl" for="pkSel">Which passkey?</label><select class="nx-sel" id="pkSel">' + items.map(x => '<option value="' + esc(x.id) + '">' + esc(desc(x)) + '</option>').join('') + '</select>'
        : '<div class="nx-lbl">Passkey</div><div>' + esc(desc(items[0])) + '</div><input type="hidden" id="pkSel" value="' + esc(items[0].id) + '">';
      const m = openModal({ title: 'Remove a passkey for ' + who,
        body: '<p style="margin:0 0 10px">Use this when ' + esc(who) + ' has lost a device. ' + esc(who) + ' can still sign in with their password, and any sign-in they started with a passkey ends. This is logged.</p>' + pick +
          '<p style="margin:12px 0 0" id="pkSum" aria-live="polite"></p>',
        buttons: [{ label: 'Cancel', close: true }, { label: 'Remove passkey', primary: true, run: async () => {
          try { await withStepUp(() => api('rpc/nex_admin_remove_passkey', { method: 'POST', body: { p_staff: who, p_passkey: $('#pkSel').value } }), 'try again'); }
          catch (e) {
            const t = String(e && e.message || '');
            if (/not found/i.test(t)) throw new Error('That passkey was already removed. Close this box and reload the page to see the latest list.');
            throw e;
          }
          toast('Passkey removed for ' + who); again();
        } }] });
      const sum = () => { const sel = $('#pkSel', m.el), x = items.find(i => String(i.id) === String(sel && sel.value)) || items[0]; $('#pkSum', m.el).innerHTML = 'You are about to remove <b>' + esc(nm(x)) + '</b> from <b>' + esc(who) + '</b>.'; };
      sum(); const sel = $('#pkSel', m.el); if (sel && sel.tagName === 'SELECT') sel.addEventListener('change', sum); else setTimeout(() => { const c = $('.modal-f .nx-btn', m.el); if (c) c.focus(); }, 40);   /* one passkey: nothing to pick, so focus Cancel (a stray Enter cannot remove it) */
    });
    $$('[data-reset]', box).forEach(b => b.onclick = async () => {
      const who = b.dataset.reset;
      if (!await confirmBox('Reset ' + who + '’s code?', 'Use this when they have lost their phone. They set up a new code the next time they open Yatra.', 'Reset', true)) return;
      try { await withStepUp(() => api('rpc/nex_admin_reset_mfa', { method: 'POST', body: { p_staff: who } }), 'reset ' + who + ' again'); toast('Reset'); }
      catch (e) { showError(e); }   /* an error is never a toast */
      again();
    });
  } catch (e) { if (e.message !== 'session') box.innerHTML = empty('Could not load', e.message); }
}
