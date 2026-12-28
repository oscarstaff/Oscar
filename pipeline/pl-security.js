'use strict';
/* pl-security.js · Yatra · Two-step login check and the Admin security card.
   One of the Yatra files loaded by nex.html (list and order: PL_FILES in the loader). All of them share one global scope. */
/* =========================================================
   Two-step login, Yatra side. Yatra holds its own session (own sign-in page, pl-signin.js) and asks for the second step itself (secondStep below):
   the person's passkey (fingerprint, face or screen lock) or the 6-digit code from the authenticator app. Nexus sign-in does not ask for either,
   and nothing from a Nexus session counts as this second step. This file (1) refuses to open without a verified second step when the switch is on,
   and (2) shows the admin card: switch, who has set up, reset, passkeys.
   Yatra can use a passkey as the second step, with the code as a fallback. The passkey card shows only for people who have an authenticator app and a passkey that counts
   (pkEligible); everyone else sees the code card as before. Yatra has no sign-in library, so the passkey steps are plain requests to the login service (pkOptions, pkVerify).
   The database enforces the rule (nex_open() needs a code checked by the database or the login service, or a passkey sign-in, in the last 16 hours). For a passkey session this file asks the same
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
      if (st && st.required && !(await secStepOk())) {   /* the database's own answer, so the screen and the database cannot disagree */
        if (!ownMode()) { endSession('gone'); return; }   /* a tab with no sign-in of its own is never opened: it goes back to the sign-in card */
        /* the page asks for the code itself (the card cannot be closed: the only way out is signing out) */
        if (await stepUpCode({ must: true })) { resolve(true); return; }   /* the passkey card or the code card */
        return;
      }
    } catch (e) { if (e.message === 'session') return; }
    resolve(true);
  });
}
/* ---------- The code card (own mode only) ----------
   codeStep draws the 6-digit code card, or the set-up card when the person has no authenticator app yet, into host (a .gate-card element).
   It talks to the login service directly: GET user (the factor list), POST factors/{id}/challenge then /verify; the reply to /verify is the same session at aal2 (new access and refresh token).
   Resolves {ok:true, same:true} (the database checked it: keep the tokens you have), {ok:true, s:{access_token, refresh_token}} (the login service did: take these) or {ok:false, why:'cancel'|'tries'|'error'}. Every problem shows on the card, never in a toast. Nothing is logged: not the code, not a token.
   o: tok (act as this token; default the page's own), icon (html kept at the top), note (a plain sentence above the code box; also hides the passkey hint), text, cancelText, lockedText, lockedCancelText, abort (an object that gets .cancel() to close the card from outside), enrol (false = never offer set-up). */
const CC_TRIES = 5;
const ccDigits = v => String(v || '').replace(/\D/g, '').slice(0, 6);
function ccMsg(kind) {
  return kind === 'wait' ? 'Too many wrong codes. Wait 10 minutes and try again, or ask an admin.'
    : kind === 'used' ? 'That code was already used. Wait for the next one, then type it.'
    : kind === 'rate' ? 'Too many tries. Wait a minute and try again.'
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
/* 28 Dec 2026: the database checks the code itself (scripts/sql/own-code-check.sql) and marks this sign-in as done. The login service's own check ends every other sign-in of the person that has no code,
   on every device, so staff were signed out of Nexus on their phone. Same app, same code. {ok, same:true} = the tokens did not change. 'none' = it cannot be checked there: the login service is used, as before. */
async function ccOwn(tok, code) {
  let r, j = null;
  try { r = await fetch(SB + '/rest/v1/rpc/nex_check_code', { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_code: code }) }); }
  catch (e) { return { kind: 'net' }; }
  try { j = await r.json(); } catch (e) {}
  if (!r.ok || !j) return { kind: 'none' };
  if (j.ok === true) return { ok: true, same: true };
  return { kind: j.why === 'wrong' || j.why === 'used' ? j.why : j.why === 'rate' ? 'wait' : 'none' };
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
      (o.note && !enrol ? '<p class="mfa-p si-note" id="ccNote" role="status">' + esc(o.note) + '</p>' : '') +
      (enrol
        ? '<p class="mfa-p">' + esc(o.setupText || 'Yatra asks for a 6-digit code as well as your password.') + '</p><ol class="mfa-ol"><li>Install an authenticator app on your phone (Google Authenticator, Microsoft Authenticator or Authy).</li><li>In the app, add a new account. Scan the picture, or copy the key below and paste it into the app.</li><li>Type the 6 digits the app shows.</li></ol>' +
          (enrol.img ? '<div class="mfa-qr"><img src="' + enrol.img + '" alt="QR code for your authenticator app" width="168" height="168"></div>' : '') +
          '<p class="mfa-small" style="margin:0 0 4px">Cannot scan the picture? Use this key instead:</p><div class="mfa-key" id="ccKey">' + esc(secret) + '</div><button type="button" class="si-link" id="ccCopy">Copy key</button>'
        : '<p class="mfa-p">' + esc(o.text || 'Enter the 6-digit code from your authenticator app.') + '</p>') +
      '<form class="mfa-f" id="ccForm" novalidate><label class="si-l" for="ccCode">6-digit code</label><input class="mfa-in" id="ccCode" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="14" placeholder="000000" aria-describedby="ccErr">' +
      '<div class="mfa-err" id="ccErr" role="alert" hidden></div><button type="submit" class="mfa-btn" id="ccGo">' + (enrol ? 'Turn on' : 'Continue') + '</button><button type="button" class="si-link" id="ccNo">' + esc(cancelText) + '</button></form>' +
      (enrol ? '' : '<p class="mfa-small">Lost your phone? Ask an admin to reset your two-step login.</p>' + (o.note || o.hideHint ? '' : '<p class="mfa-small" id="ccHint">Faster next time: add a passkey in Nexus &gt; Profile &gt; Passkeys.</p>')));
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
      let r = enrol || o.codeOnly ? { kind: 'none' } : await ccOwn(tok, code);   /* first set-up, and the one admin action that wants a login service code, go to the login service */
      if (r.kind === 'none') r = await ccVerify(tok, enrol ? enrol.id : factor.id, code);
      busy = false; go.disabled = false; no.disabled = false; go.textContent = enrol ? 'Turn on' : 'Continue';
      if (r.ok) { finish(r.same ? { ok: true, same: true } : { ok: true, s: r.s }); return; }
      if (r.kind === 'wrong') wrong++;
      if (wrong >= CC_TRIES) {   /* locked for this attempt: only the way out is left */
        shut = true; say(o.lockedText || 'Too many wrong codes. Sign in again.'); inp.value = ''; inp.disabled = true; go.hidden = true; no.textContent = o.lockedCancelText || 'Sign in again'; no.onclick = () => finish({ ok: false, why: 'tries' }); no.focus(); return;
      }
      say(ccMsg(r.kind)); inp.value = ''; inp.focus();
    });
    if (!enrol) setTimeout(() => { try { inp.focus(); } catch (e) {} }, 30);   /* set-up: no auto focus, the keyboard would hide the picture and the key */
  });
}
/* ---------- The passkey card (own mode only) ----------
   pkStep draws "Confirm it is you" with two equal buttons, "Use my passkey" and "Use code instead", into host (a .gate-card element).
   It talks to the login service directly: POST passkeys/authentication/options, the browser's own passkey prompt, POST passkeys/authentication/verify.
   The reply to /verify is a NEW session for the same person (access and refresh token), not the one the password made. The caller swaps to it (sign-in: pl-signin.js, "Stay signed in": ownSwap in pl-core.js).
   The options are fetched BEFORE the card is shown, so the browser prompt opens straight from the tap (Safari needs that).
   Resolves {ok:true, s, agreed} (agreed = the database counts this session as having done the second step), {code:true} (go on to the code card),
   or {ok:false, why:'cancel'|'other', msg}. A cancelled prompt is not a failed try. Every problem shows on the card, never in a toast. Nothing is logged: not a token, not the passkey.
   o: tok (the password session, to compare the person), icon, pkText, cancelText, abort (an object that gets .cancel() to close the card from outside). */
const PK_OLD = 'Your passkey needs adding again. Use your code now, then add it again in Nexus > Profile > Passkeys.';
const PK_HDR = { apikey: KEY, 'Content-Type': 'application/json', 'X-Supabase-Api-Version': '2024-01-01' };
function pkMsg(kind) {
  return kind === 'rate' ? 'Too many attempts. Wait a few minutes and try again.'
    : kind === 'net' ? "Couldn't reach the sign-in service. Try again."
    : kind === 'cancel' ? 'No passkey was used. Try again, or use your code instead.'
    : kind === 'expired' ? 'That took too long. Press Use my passkey to try again.'
    : 'This device could not use the passkey. Use your code instead.';
}
const pkBuf = str => { let b = String(str || '').replace(/-/g, '+').replace(/_/g, '/'); while (b.length % 4) b += '='; const bin = atob(b), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer; };
const pkB64 = buf => { const u = new Uint8Array(buf); let bin = ''; for (let i = 0; i < u.length; i++) bin += String.fromCharCode(u[i]); return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const pkCan = () => !!(window.PublicKeyCredential && navigator.credentials && typeof navigator.credentials.get === 'function');
/* the service's JSON request options -> what the browser wants */
function pkBuild(o) {
  let pub;
  if (typeof window.PublicKeyCredential.parseRequestOptionsFromJSON === 'function') pub = window.PublicKeyCredential.parseRequestOptionsFromJSON(o);
  else {
    pub = Object.assign({}, o, { challenge: pkBuf(o.challenge) });
    if (Array.isArray(o.allowCredentials) && o.allowCredentials.length) pub.allowCredentials = o.allowCredentials.map(c => Object.assign({}, c, { id: pkBuf(c.id), type: c.type || 'public-key' }));
    else delete pub.allowCredentials;
  }
  pub.userVerification = 'required';   /* the fingerprint, face or screen lock is always asked for */
  return pub;
}
/* what the browser gave back -> what the service wants (every binary field base64url) */
function pkWire(c) {
  if (typeof c.toJSON === 'function') return c.toJSON();
  const r = c.response || {}, out = { id: c.id, rawId: c.id, type: 'public-key', response: { authenticatorData: pkB64(r.authenticatorData), clientDataJSON: pkB64(r.clientDataJSON), signature: pkB64(r.signature) }, clientExtensionResults: typeof c.getClientExtensionResults === 'function' ? c.getClientExtensionResults() : {} };
  if (r.userHandle) out.response.userHandle = pkB64(r.userHandle);
  if (c.authenticatorAttachment) out.authenticatorAttachment = c.authenticatorAttachment;
  return out;
}
async function pkPost(path, body) {
  let r, j = null;
  try { r = await fetch(SB + '/auth/v1/' + path, { method: 'POST', headers: PK_HDR, body: JSON.stringify(body) }); }
  catch (e) { return { kind: 'net' }; }
  try { j = await r.json(); } catch (e) {}
  if (r.status === 429) return { kind: 'rate' };
  if (!r.ok) return { kind: (j && (j.error_code || j.code) === 'webauthn_challenge_expired') ? 'expired' : 'other' };
  return { ok: true, j: j };
}
/* a new challenge and the browser options for it. A challenge works once. */
async function pkOptions() {
  const r = await pkPost('passkeys/authentication/options', { gotrue_meta_security: { captcha_token: null } });
  if (!r.ok) return r;
  const j = r.j || {};
  if (!j.challenge_id || !j.options || !j.options.challenge) return { kind: 'other' };
  try { return { ok: true, id: j.challenge_id, pub: pkBuild(j.options), at: Date.now() }; } catch (e) { return { kind: 'other' }; }
}
async function pkVerify(id, cred) { return pkPost('passkeys/authentication/verify', { challenge_id: id, credential: cred }); }
/* this browser only; best effort */
async function pkEnd(tok) {
  if (!tok) return;
  try { await Promise.race([fetch(SB + '/auth/v1/logout?scope=local', { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + tok } }), ownSleep(1500)]); } catch (e) {}
}
/* the person's passkeys, read as that person. Resolves an array; throws when they cannot be read. */
async function pkList(tok) {
  const r = await fetch(SB + '/auth/v1/passkeys', { headers: { apikey: KEY, Authorization: 'Bearer ' + tok, 'X-Supabase-Api-Version': '2024-01-01' } });
  if (!r.ok) throw new Error('list');
  const d = await r.json();
  const a = Array.isArray(d) ? d : ((d && (d.passkeys || d.credentials || d.data)) || []);
  if (!Array.isArray(a)) throw new Error('list');
  return a;
}
const pkWhen = (p, a, b) => { const v = p ? (p[a] != null ? p[a] : p[b]) : null, t = v ? Date.parse(v) : NaN; return t > 0 ? t : 0; };
/* 'ok' = the person has an authenticator app and every passkey is newer than it (the database ignores passkeys added before the app, so one old one means none counts);
   'old' = there is a passkey but it does not count; 'none' = no passkey, no app, or anything could not be read (then the code card shows, with no mention). A missing date counts. */
async function pkEligible(tok) {
  if (!pkCan()) return 'none';
  let list, apps;
  try { list = await pkList(tok); if (!list.length) return 'none'; apps = await mfaList(tok); } catch (e) { return 'none'; }
  if (!apps.length) return 'none';
  const appAt = Math.max.apply(null, apps.map(f => pkWhen(f, 'created_at', 'createdAt')));
  return list.every(p => { const t = pkWhen(p, 'created_at', 'createdAt'); return !appAt || !t || t >= appAt; }) ? 'ok' : 'old';
}
function pkStep(host, o) {
  o = o || {};
  return new Promise(async resolve => {
    let done = false, busy = false, verifying = false, ready = null, ctl = null, timer = null;
    const finish = r => { if (done) return; done = true; clearTimeout(timer); if (ctl) { try { ctl.abort(); } catch (e) {} } resolve(r); };
    if (o.abort) o.abort.cancel = () => finish({ ok: false, why: 'cancel' });
    /* a challenge does not last for ever: while the card waits, a new one is fetched every 2 minutes */
    const topUp = () => { clearTimeout(timer); timer = setTimeout(async () => { if (done) return; if (!busy) { const f = await pkOptions(); if (!done && !busy && f.ok) ready = f; } if (!done) topUp(); }, 120000); };
    const first = await pkOptions();
    if (done) return;
    if (!first.ok && first.kind === 'other') { finish({ code: true }); return; }   /* the service cannot do passkeys right now: the code card */
    if (first.ok) ready = first;
    const sub = tokenPayload(o.tok) && tokenPayload(o.tok).sub;
    const cancelText = o.cancelText || 'Cancel';
    host.innerHTML = (o.icon || '') + '<div class="gate-t mfa-t">Confirm it is you</div><p class="mfa-p">' + esc(o.pkText || 'Use your passkey to finish signing in. Your device will ask for your fingerprint, face or screen lock.') + '</p>' +
      '<div class="mfa-f"><div class="mfa-err" id="pkErr" role="alert" hidden></div><span class="nx-sr" id="pkLive" role="status"></span><button type="button" class="mfa-btn" id="pkUse">Use my passkey</button><button type="button" class="mfa-btn" id="pkCode">Use code instead</button><button type="button" class="si-link" id="pkNo">' + esc(cancelText) + '</button></div>';
    const use = host.querySelector('#pkUse'), code = host.querySelector('#pkCode'), no = host.querySelector('#pkNo'), err = host.querySelector('#pkErr'), live = host.querySelector('#pkLive');
    const say = m => { err.textContent = m || ''; err.hidden = !m; };
    const rest = () => { busy = false; verifying = false; use.disabled = false; code.disabled = false; no.disabled = false; use.textContent = 'Use my passkey'; use.removeAttribute('aria-busy'); use.removeAttribute('aria-disabled'); live.textContent = ''; };
    const bad = kind => {   /* back to the card with the reason; nothing is counted against the person */
      rest(); say(pkMsg(kind)); try { use.focus(); } catch (e) {}
      if (!ready) pkOptions().then(f => { if (!done && !busy && f.ok) ready = f; });   /* the next tap should open the prompt at once */
    };
    const run = async again => {
      if (busy || done) return;
      busy = true; say(''); use.setAttribute('aria-disabled', 'true'); use.textContent = 'Waiting for your passkey...'; use.setAttribute('aria-busy', 'true'); live.textContent = 'Waiting for your passkey';   /* aria-disabled, not disabled: the keyboard focus stays on the button; the busy flag stops a second tap */
      let opt = ready; ready = null;   /* when it is ready, the prompt opens in this same tap (the first await is below it) */
      let cred;
      if (!opt) { const f = await pkOptions(); if (done) return; if (!f.ok) { bad(f.kind); return; } opt = f; }
      try { ctl = typeof AbortController === 'function' ? new AbortController() : null; } catch (e) { ctl = null; }
      try { cred = await navigator.credentials.get(ctl ? { publicKey: opt.pub, signal: ctl.signal } : { publicKey: opt.pub }); }
      catch (e) {
        if (done) return;
        const n = (e && e.name) || '';
        bad(n === 'NotAllowedError' || n === 'AbortError' ? 'cancel' : 'other'); return;
      }
      if (done) return;
      if (!cred) { bad('cancel'); return; }
      verifying = true; code.disabled = true; no.disabled = true;
      let v; try { v = await pkVerify(opt.id, pkWire(cred)); } catch (e) { v = { kind: 'other' }; }
      if (done) { if (v && v.ok && v.j && v.j.access_token) pkEnd(v.j.access_token); return; }   /* the card was closed meanwhile: end the session just made */
      if (v.kind === 'expired' && !again) { const f = await pkOptions(); if (done) return; if (f.ok) { ready = f; busy = false; verifying = false; return run(true); } bad(f.kind); return; }
      if (!v.ok) { bad(v.kind); return; }
      const b = v.j || {};
      if (!b.access_token || !b.refresh_token) { bad('other'); return; }
      if (!sub || !ownSameStrict(o.tok, b.access_token)) {   /* a passkey of somebody else: that new sign-in is ended here at once */
        await pkEnd(b.access_token);
        finish({ ok: false, why: 'other', msg: 'That passkey belongs to a different person. Sign in again.' }); return;
      }
      const agreed = await secStepOk(b.access_token);   /* the database's own answer for the new session */
      if (done) { pkEnd(b.access_token); return; }
      finish({ ok: true, s: { access_token: b.access_token, refresh_token: b.refresh_token }, agreed: agreed });
    };
    use.onclick = () => run(false);
    code.onclick = () => { if (verifying || done) return; finish({ code: true }); };
    no.onclick = () => { if (verifying || done) return; finish({ ok: false, why: 'cancel' }); };
    if (!first.ok) say(pkMsg(first.kind));
    topUp();
    setTimeout(() => { try { use.focus(); } catch (e) {} }, 30);
  });
}
/* The second step: the passkey card for people who have a passkey that counts, otherwise the code card (codeStep). Same answer as codeStep, plus fresh:true when the tokens
   belong to a NEW session (the passkey's own): the caller must swap to it and end the old one. A passkey the database does not count falls through to the code card on that new session.
   o: everything codeStep takes, plus pkText (the words on the passkey card). */
async function secondStep(host, o) {
  o = o || {};
  if (!pkCan() || o.codeOnly) return codeStep(host, o);   /* codeOnly: the database action wants a real code (aal2) */
  let gone = false; if (o.abort) o.abort.cancel = () => { gone = true; };
  host.innerHTML = (o.icon || '') + '<div class="gate-t mfa-t">Two-step login</div><p class="mfa-p">Checking…</p>';
  const tok = o.tok || (await bearer().catch(() => ''));
  if (!tok) return codeStep(host, o);   /* it shows "Your sign-in has ended" */
  let st = 'none'; try { st = await pkEligible(tok); } catch (e) { st = 'none'; }
  if (gone) return { ok: false, why: 'cancel' };
  const base = Object.assign({}, o, { tok: tok });
  if (st === 'old') return codeStep(host, Object.assign(base, { note: PK_OLD }));
  if (st !== 'ok') return codeStep(host, base);
  const p = await pkStep(host, base);
  if (p.code) return codeStep(host, Object.assign({}, base, { hideHint: true }));   /* they already use passkeys: no hint */
  if (!p.ok) return p;
  if (p.agreed) return { ok: true, s: p.s, fresh: true };
  const c = await codeStep(host, Object.assign({}, o, { tok: p.s.access_token }));   /* the code check upgrades the passkey session */
  if (!c.ok) { await pkEnd(p.s.access_token); return c; }
  return { ok: true, s: c.same ? p.s : c.s, fresh: true };
}
/* Ask for the second step (passkey or code) on the page's own session.
   Used to open Yatra after a switch-on, for "Stay signed in", and for the admin actions the database wants a code check for.
   o.must: the card cannot be closed (opening Yatra); its only way out is signing out. o.abort: see codeStep. o.high: show above the red idle panel.
   Resolves true when the session has now done the second step, false otherwise. A code check keeps the new tokens like any renewal; a passkey makes a new session of the same person,
   which replaces this one (ownSwap: the other Yatra tabs follow, the old session ends at the login service). */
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
    const r = await secondStep(card, {
      abort: o.abort, codeOnly: o.codeOnly,
      pkText: o.pkText || (o.must ? 'Use your passkey to open Yatra. Your device will ask for your fingerprint, face or screen lock.' : o.abort ? 'Use your passkey to stay signed in. Your device will ask for your fingerprint, face or screen lock.' : 'Use your passkey to carry on. Your device will ask for your fingerprint, face or screen lock.'),
      text: o.text || 'Enter the 6-digit code from your authenticator app.',
      setupText: 'Yatra now asks for a 6-digit code as well as your password.',
      cancelText: o.must ? 'Sign out' : 'Cancel', lockedText: o.must ? 'Too many wrong codes. Sign out and sign in again.' : 'Too many wrong codes. Close this and try again.', lockedCancelText: o.must ? 'Sign out' : 'Close'
    });
    if (r.ok && r.fresh) {
      if (await ownSwap(r.s)) { secStepMemo = null; ok = true; } else { await pkEnd(r.s.access_token); if (o.must && !locked && typeof siSignOut === 'function') await siSignOut(); }   /* never a different person's session */
    }
    else if (r.ok) { if (!r.same) ownStore(r.s); secStepMemo = null; ok = true; }
    else if (r.why === 'other') {   /* the passkey was somebody else's: say so on the card, then it closes (opening Yatra signs out) */
      await new Promise(done => { card.innerHTML = '<div class="gate-t mfa-t">Two-step login</div><p class="mfa-p" role="alert">' + esc(r.msg) + '</p><div class="mfa-f"><button type="button" class="mfa-btn" id="ccBack">' + (o.must ? 'Sign out' : 'Close') + '</button></div>'; const b = card.querySelector('#ccBack'); if (b) { b.onclick = () => done(); b.focus(); } else done(); });
      if (o.must && !locked && typeof siSignOut === 'function') { await siSignOut(); }
    }
    else if (o.must && !locked && typeof siSignOut === 'function') { await siSignOut(); }   /* the person chose to leave (or ran out of tries) */
  } finally { if (!locked) { box.hidden = true; card.innerHTML = ''; } box.style.zIndex = prevZ; }
  return ok;
}

/* ---------- Admin page card ---------- */
function secCard() {
  return '<div class="nx-card"><div class="nx-card-h"><div><h3>Two-step login</h3><div class="nx-muted">A passkey or a 6-digit code from an authenticator app, asked each time a person signs in to Yatra. A passkey is used only by people who also have an authenticator app. Nexus sign-in does not ask for it.</div></div></div><div id="adSec" class="nx-card-b"><div class="nx-skel" style="width:50%"></div></div></div>';
}
/* The database wants this person's own second step first for some admin actions. In own mode the passkey or code is asked here and the action runs again;
   again = what to do after the code, in a few words. */
async function withStepUp(call, again, codeOnly) {
  try { return await call(); }
  catch (e) {
    const t = String(e && e.message || '');
    if (!/code (or passkey )?first/i.test(t)) throw e;
    if (await stepUpCode(codeOnly ? { codeOnly: true } : undefined)) return await call();
    throw new Error(codeOnly ? 'Your own sign-in needs its 6-digit code first. Enter it when it asks, then ' + again + '.' : 'Your own sign-in needs its second step first. Use your passkey or enter your 6-digit code when it asks, then ' + again + '.');
  }
}
async function bindSec() {
  const box = $('#adSec'); if (!box) return;
  try {
    const st = await (await api('rpc/nex_mfa_state', { method: 'POST', body: {} })).json();
    const mine = (await mfaList())[0] || null, strong = aalNow() === 'aal2' || await passkeyStrong() || (!!mine && await secStepOk());
    let h = '<div class="nx-row-s"><div><b>Your account</b><div class="nx-muted">' + (mine ? 'Two-step login is set up for you.' : 'Not set up yet.') + '</div></div>' + (!mine ? '<div class="nx-btnrow"><button class="nx-btn primary sm" id="secSetup">Set up now</button></div>' : '') + '</div>';
    const pkBy = {};   /* staff name -> their passkeys, filled for admins below */
    let pkKnown = false;   /* false when the passkey list could not be read: the column then says so instead of claiming nobody has one */
    if (ME.admin) {
      let roster = [];
      try { roster = await (await api('rpc/nex_mfa_roster', { method: 'POST', body: {} })).json(); } catch (e) {} if (!Array.isArray(roster)) roster = [];
      const unset = roster.filter(r => !r.enrolled).length;
      h += '<hr class="nx-hr"><div class="nx-row-s"><div><b>Required for everyone: ' + (st.required ? 'On' : 'Off') + '</b><div class="nx-muted">' +
        (st.required ? 'Yatra shows nothing to anyone who has not used a passkey or entered a code this sign-in.' : (mine && strong ? 'Once you turn this on, each person is walked through setup when they next open Yatra.' + (unset ? ' ' + unset + ' of ' + roster.length + ' have not set up yet.' : '') : 'Set up your own code first (press Set up now above), then you can turn this on.')) +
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
      if (!await confirmBox(on ? 'Require two-step login for everyone?' : 'Stop requiring two-step login?', on ? 'Each person sets up an authenticator app the next time they open Yatra (about a minute). Until they do, they see nothing in Yatra.' : 'Yatra goes back to protecting student data with passwords only.', on ? 'Require it' : 'Turn off', !on)) return;
      try { await withStepUp(() => api('rpc/nex_set_mfa_required', { method: 'POST', body: { p_on: on } }), on ? 'turn it on again' : 'turn it off again', true); toast(on ? 'Required for everyone' : 'No longer required'); } catch (e) { showError(e); }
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
