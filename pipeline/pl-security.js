'use strict';
/* pl-security.js · Yatra · Two-step login check and the Admin security card.
   One of the Yatra files loaded by nex.html (list and order: PL_FILES in the loader). All of them share one global scope. */
/* =========================================================
   Two-step login, Yatra side. The 6-digit code is asked in Nexus (it holds the refresh token that a code
   check swaps), so Yatra never confirms codes itself. It only (1) refuses to open without a code-verified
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
async function secStepOk() {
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
async function authApi(path) {
  const r = await fetch(SB + '/auth/v1/' + path, { headers: { apikey: KEY, Authorization: 'Bearer ' + await bearer() } });
  let j = null; try { j = await r.json(); } catch (e) {}
  if (!r.ok && j && (j.error_code === 'session_not_found' || /session from session_id claim.*does not exist/i.test(j.msg || j.message || ''))) { endSession('gone'); throw new Error('session'); }
  if (!r.ok) { const e = new Error((j && (j.msg || j.message)) || ('Request failed (' + r.status + ')')); e.status = r.status; throw e; }
  return j;
}
/* the token stays valid for up to an hour after Supabase ends the session, so ask the login service now and then */
async function sessionAlive() { if (locked) return; try { await authApi('user'); } catch (e) { /* only a dead session locks (authApi does that); a network blip does not */ } }
async function mfaList() { const u = await authApi('user'); return ((u && u.factors) || []).filter(f => f.factor_type === 'totp' && f.status === 'verified'); }
/* runs once before the app is drawn; never resolves when a code is needed and missing */
function mfaGate() {
  return new Promise(async resolve => {
    try {
      const st = await (await api('rpc/nex_mfa_state', { method: 'POST', body: {} })).json();
      if (st && st.required && aalNow() !== 'aal2' && !(await passkeyStrong())) {
        const box = $('#mfa'), card = $('#mfaCard');
        card.innerHTML = '<div class="gate-t mfa-t">Enter your code in Nexus</div><p class="mfa-p">Yatra needs your 6-digit code. Go back to Nexus, open the Yatra card on the Nodes page, and enter the code from your authenticator app (or set it up if this is your first time).</p>';
        box.hidden = false; return;
      }
    } catch (e) { if (e.message === 'session') return; }
    resolve(true);
  });
}

/* ---------- Admin page card ---------- */
function secCard() {
  return '<div class="nx-card"><div class="nx-card-h"><div><h3>Two-step login</h3><div class="nx-muted">A 6-digit code from an authenticator app, asked in Nexus when a person opens Yatra. People who have set up the code and sign in with a passkey are not asked for it.</div></div></div><div id="adSec" class="nx-card-b"><div class="nx-skel" style="width:50%"></div></div></div>';
}
async function bindSec() {
  const box = $('#adSec'); if (!box) return;
  try {
    const st = await (await api('rpc/nex_mfa_state', { method: 'POST', body: {} })).json();
    const mine = (await mfaList())[0] || null, strong = aalNow() === 'aal2' || await passkeyStrong();
    let h = '<div class="nx-row-s"><div><b>Your account</b><div class="nx-muted">' + (mine ? 'Two-step login is set up for you.' : 'Not set up yet. Open Yatra from the Nexus Nodes page to set it up.') + '</div></div></div>';
    const pkBy = {};   /* staff name -> their passkeys, filled for admins below */
    let pkKnown = false;   /* false when the passkey list could not be read: the column then says so instead of claiming nobody has one */
    if (ME.admin) {
      let roster = [];
      try { roster = await (await api('rpc/nex_mfa_roster', { method: 'POST', body: {} })).json(); } catch (e) {} if (!Array.isArray(roster)) roster = [];
      const unset = roster.filter(r => !r.enrolled).length;
      h += '<hr class="nx-hr"><div class="nx-row-s"><div><b>Required for everyone: ' + (st.required ? 'On' : 'Off') + '</b><div class="nx-muted">' +
        (st.required ? 'Yatra shows nothing to anyone who has not entered a code this sign-in.' : (mine && strong ? 'Once you turn this on, each person is walked through setup when they next open Yatra from Nexus.' + (unset ? ' ' + unset + ' of ' + roster.length + ' have not set up yet.' : '') : 'Set up your own code first (open Yatra from Nexus), then you can turn this on.')) +
        '</div></div><div class="nx-btnrow"><button class="nx-btn ' + (st.required ? '' : 'primary') + ' sm" id="secReq"' + (!st.required && !(mine && strong) ? ' disabled' : '') + '>' + (st.required ? 'Turn off' : 'Require for everyone') + '</button></div></div>';
      let pks = []; try { pks = await (await api('rpc/nex_admin_passkey_roster', { method: 'POST', body: {} })).json(); pkKnown = Array.isArray(pks); } catch (e) {} if (!Array.isArray(pks)) pks = [];
      pks.forEach(x => { pkBy[x.staff_name] = x; });
      h += roster.length ? '<div class="nx-tablewrap" style="margin-top:10px"><table class="nx-table auto tight"><thead><tr><th>Staff member</th><th>Code</th><th>Passkeys</th><th></th></tr></thead><tbody>' +
        roster.map(r => { const k = pkBy[r.staff_name], n = k ? Number(k.passkeys) || 0 : 0; return '<tr><td>' + esc(r.staff_name) + '</td><td>' + (r.enrolled ? '<span class="nx-pill ok">Set up</span>' : '<span class="nx-pill">Not yet</span>') + '</td><td>' + (!pkKnown ? '<span class="nx-muted">Not available</span>' : n ? '<span class="nx-pill ok">' + n + (n === 1 ? ' passkey' : ' passkeys') + '</span> <button class="nx-btn sm" data-pk="' + esc(r.staff_name) + '" aria-label="Remove a passkey for ' + esc(r.staff_name) + '">Remove</button>' : '<span class="nx-muted">None</span>') + '</td><td>' + (r.enrolled && r.staff_name !== ME.name ? '<button class="nx-btn sm" data-reset="' + esc(r.staff_name) + '">Reset</button>' : '') + '</td></tr>'; }).join('') + '</tbody></table></div>' : '';
    }
    box.innerHTML = h;
    const again = () => bindSec();
    if ($('#secReq')) $('#secReq').onclick = async () => {
      const on = !st.required;
      if (!await confirmBox(on ? 'Require the 6-digit code for everyone?' : 'Stop requiring the code?', on ? 'Each person sets up an authenticator app the next time they open Yatra from Nexus (about a minute). Until they do, they see nothing in Yatra.' : 'Yatra goes back to protecting student data with passwords only.', on ? 'Require it' : 'Turn off', !on)) return;
      try { await api('rpc/nex_set_mfa_required', { method: 'POST', body: { p_on: on } }); toast(on ? 'Required for everyone' : 'No longer required'); } catch (e) { toast(e.message, true); }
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
          try { await api('rpc/nex_admin_remove_passkey', { method: 'POST', body: { p_staff: who, p_passkey: $('#pkSel').value } }); }
          catch (e) {
            const t = String(e && e.message || '');
            if (/code or passkey first/i.test(t)) throw new Error('Your own sign-in needs its code check first. Open Yatra from the Nexus Nodes page, enter your 6-digit code, then try again.');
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
      if (!await confirmBox('Reset ' + who + '’s code?', 'Use this when they have lost their phone. They set up a new code the next time they open Yatra from Nexus.', 'Reset', true)) return;
      try { await api('rpc/nex_admin_reset_mfa', { method: 'POST', body: { p_staff: who } }); toast('Reset'); }
      catch (e) {
        const t = String(e && e.message || '');   /* the database wants the admin's own code check first; say what to do (an error is never a toast) */
        showError(new Error(/code (or passkey )?first/i.test(t) ? 'Your own sign-in needs its code check first. Open Yatra from the Nexus Nodes page, enter your 6-digit code, then reset ' + who + ' again.' : t));
      }
      again();
    });
  } catch (e) { if (e.message !== 'session') box.innerHTML = empty('Could not load', e.message); }
}
