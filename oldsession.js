/* oldsession.js - drop a sign-in that was made on the old Seoul database (Dec 2026 move to Sydney).
   Loaded first by index.html, nex.html, shiftops.html, formcraft.html and slip.html, before idleguard.js.
   A saved sign-in from the old project is refused by Sydney (every read and punch gets "401"), and the apps treat that as
   being offline: Nexus keeps clock-ins on the phone ("Clock-in not synced yet") and shows nothing. So when a stored access
   token was issued by another Supabase project, it is removed here and the page shows its normal sign-in.
   Nothing else is touched: queued clock-ins stay on the phone and are sent after the person signs in again.
   Only the token's issuer is read (no signature check is needed: the token is only ever thrown away, never trusted). */
(function () {
  'use strict';
  var HOME = 'kokvtrlhdbxwtbcppzuo';
  function claims(t) {
    try {
      var p = String(t || '').split('.')[1]; if (!p) return null;
      p = p.replace(/-/g, '+').replace(/_/g, '/'); while (p.length % 4) p += '=';
      return JSON.parse(atob(p));
    } catch (e) { return null; }
  }
  /* true only for a Supabase sign-in token from another project; anything unreadable is left alone */
  function foreign(t) {
    var c = claims(t); if (!c) return false;
    var iss = String(c.iss || '');
    return /^https:\/\/[a-z0-9]+\.supabase\.co\/auth\/v1$/.test(iss) && iss.indexOf('https://' + HOME + '.') !== 0;
  }
  var dropped = false;
  function ls(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function ss(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }
  function ssDel(k) { try { sessionStorage.removeItem(k); } catch (e) {} }

  /* Nexus: supabase-js keeps the session under 'oscars_auth' */
  try {
    var raw = ls('oscars_auth');
    if (raw) {
      var s = JSON.parse(raw), at = s && (s.access_token || (s.currentSession && s.currentSession.access_token));
      if (foreign(at)) { ['oscars_auth', 'oscars_auth-user', 'oscars_auth-code-verifier'].forEach(lsDel); dropped = true; }
    }
  } catch (e) {}
  /* Yatra (and its own refresh token), Oprs EMS, and the slip page keep a token for this tab */
  if (foreign(ss('nex_sb_at'))) { ['nex_sb_at', 'nex_sb_rt'].forEach(ssDel); lsDel('nx_yt_rt'); lsDel('nx_yt_t0'); dropped = true; }
  if (foreign(ss('so_sb_at'))) { ssDel('so_sb_at'); dropped = true; }
  if (foreign(ss('slip_sb_at'))) { ssDel('slip_sb_at'); dropped = true; }
  if (dropped) { try { sessionStorage.setItem('nx_session_ended', 'moved'); } catch (e) {} }
  window.OscarOldSession = { dropped: dropped, foreign: foreign };
})();
