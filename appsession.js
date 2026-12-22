/* appsession.js - an app tab renews its own sign-in when no Nexus tab answers. Loaded by formcraft.html.

   Before this, FormCraft lived on an access token (about an hour) and only a Nexus tab could hand it a new one. With Nexus closed, or put
   to sleep by the browser, FormCraft locked mid-form with "Your session ended".

   HOW IT IS SAFE
   Nexus keeps the sign-in in localStorage 'oscars_auth' (supabase-js 2.120, same site). That stored copy is the only source of truth:
   - If it already holds a fresh token (any tab renewed it) that token is used and nothing is sent.
   - Otherwise it is renewed once, under a browser lock, and written back in the same shape, but only if nobody changed it meanwhile. This is the
     library's own rule for several tabs, so Nexus carries on with the renewed sign-in.
   - Only the very same sign-in (session_id) of the same person. A new sign-in is stored before its code step is finished, so it is never picked up
     here: Nexus hands its token over once the person is really in.
   - Never when the stored sign-in is gone (Sign Out removes it), or after 72 hours with no activity (idleguard.js).
   It never removes the stored sign-in: a refused renewal only means this tab locks.

   tryRenew(currentToken) resolves to { at } (a fresh token for the same person), { ended: true } (sign in again) or { retry: true } (no internet, or a server problem). */
(function () {
  'use strict';
  var KEY = 'oscars_auth', FRESH_MS = 5 * 60 * 1000, WAIT_MS = 15000;
  var refused = '';   /* a saved sign-in the server has refused is not sent again */

  function claims(t) {
    try {
      var p = String(t || '').split('.')[1]; if (!p) return {};
      p = p.replace(/-/g, '+').replace(/_/g, '/'); while (p.length % 4) p += '=';
      return JSON.parse(atob(p)) || {};
    } catch (e) { return {}; }
  }
  function left(t) { return (claims(t).exp || 0) * 1000 - Date.now(); }
  function read() { try { var s = JSON.parse(localStorage.getItem(KEY)); return s && s.access_token && s.refresh_token ? s : null; } catch (e) { return null; } }
  function idle() { try { return !window.OscarIdle || OscarIdle.staleOnLoad(); } catch (e) { return true; } }   /* no idle guard on the page = no renewal */

  function same(a, b) { var x = claims(a), y = claims(b); return !!x.sub && !!x.session_id && x.sub === y.sub && x.session_id === y.session_id; }

  async function work(cur) {
    var s = read();
    if (!s || idle() || !same(cur, s.access_token)) return { ended: true };
    if (left(s.access_token) > FRESH_MS) return { at: s.access_token };
    if (s.refresh_token === refused) return { ended: true };
    var ctl = new AbortController(), to = setTimeout(function () { ctl.abort(); }, WAIT_MS), r, j;
    try {
      r = await fetch(window.NEXUS_SB + '/auth/v1/token?grant_type=refresh_token', { method: 'POST', signal: ctl.signal,
        headers: { apikey: window.NEXUS_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: s.refresh_token }) });
      j = await r.json();
    } catch (e) { return { retry: true }; } finally { clearTimeout(to); }
    var now = read();
    if (!now) return { ended: true };                                   /* signed out while we waited: do not bring it back */
    if (now.refresh_token !== s.refresh_token) {                        /* another tab renewed it first: use that one */
      if (!same(cur, now.access_token)) return { ended: true };
      return left(now.access_token) > 30000 ? { at: now.access_token } : { retry: true };
    }
    if (r.ok && j && j.access_token && j.refresh_token && same(cur, j.access_token)) {
      j.expires_at = j.expires_at || claims(j.access_token).exp;
      if (!j.user && s.user) j.user = s.user;
      try { localStorage.setItem(KEY, JSON.stringify(j)); } catch (e) { }
      return { at: j.access_token };
    }
    if (left(s.access_token) > 30000) return { at: s.access_token };    /* the old one still works for a few minutes */
    if (r.status === 400 || r.status === 401 || r.status === 403) { refused = s.refresh_token; return { ended: true }; }
    return { retry: true };
  }
  function tryRenew(cur) {
    if (!claims(cur).sub) return Promise.resolve({ ended: true });
    try { if (navigator.locks && navigator.locks.request) return navigator.locks.request('oscars-app-renew', function () { return work(cur); }).catch(function () { return { retry: true }; }); } catch (e) { }
    return work(cur).catch(function () { return { retry: true }; });
  }
  window.AppSession = { tryRenew: tryRenew, samePerson: function (a, b) { var x = claims(a).sub; return !!x && x === claims(b).sub; } };
})();
