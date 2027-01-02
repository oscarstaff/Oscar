/* ── ONE POPUP AT A TIME, AND NEVER BEFORE CLOCKING IN ────────────────────
   Every popup that Nexus opens by itself asks nxPop.ok(kind, retry) first. True means "show it now".
   False means "not yet": nxPop keeps the retry and runs that check again when its turn comes.
   Rules (change the numbers here and nowhere else):
     1. On a work day, nothing opens until the person has clocked in. It stops waiting when they clock in, when the
        shift is over, or HOLD_MAX after they first open Nexus in that shift (so a notice is never hidden from someone who forgets).
     2. Only one popup is open at a time, in the order of ORDER.
     3. After one is closed, the next waits GAP. A staff notice does not wait for the gap.
     4. The small reminders (everything in NUDGES) share one turn a day.
   Popups a person opens with their own tap (early clock-in, break question, dialogs) do not ask, and the others wait for them.
   If the roster or clock can't be read, nothing is held back. */
(function () {
  const ORDER = ['notice', 'roster', 'autoout', 'birthday', 'wellbeing', 'forget', 'profile'];
  const NUDGES = { autoout: 1, wellbeing: 1, forget: 1, profile: 1 };
  const OWN = { notice: 'snModal', roster: 'rcnModal', autoout: 'autoOutNotice', birthday: 'bdayOverlay', wellbeing: 'wbModal', forget: 'forgetPopup', profile: 'profilePromptOverlay' };
  const MIN = 60000, GAP = 10 * MIN, HOLD_MAX = 15 * MIN, SETTLE = 4000, BEFORE = 180 * MIN, GIVE_UP = 15000;
  const waiting = {};
  let current = null, busy = false, wasOpen = false, inSince = 0, day = null, loading = false;

  function who() { try { return (typeof me !== 'undefined' && me) || null; } catch (e) { return null; } }
  const kept = {};                                                         /* a copy for browsers that refuse to save */
  function get(k) { const n = k + '_' + who(); let v = null; try { v = localStorage.getItem(n); } catch (e) { /* use the copy */ } return v === null ? (kept[n] || null) : v; }
  function set(k, v) { const n = k + '_' + who(); kept[n] = String(v); try { localStorage.setItem(n, String(v)); } catch (e) { /* the copy is enough */ } }
  function seen(el) { return !!(el && el.getClientRects && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden'); }   /* the Nexi panel stays on the page, hidden, after it is closed */
  function limit(p) { return Promise.race([p, new Promise(function (ok, no) { setTimeout(function () { no(new Error('no answer')); }, GIVE_UP); })]); }   /* one request that never answers must not stop the rest */
  function isOpen() {
    if (Object.keys(OWN).some(function (k) { return seen(document.getElementById(OWN[k])); })) return true;
    if (seen(document.getElementById('spotlightTour')) || seen(document.getElementById('onboardLockOverlay')) || seen(document.getElementById('xmModal'))) return true;
    return Array.prototype.some.call(document.querySelectorAll('[aria-modal="true"]'), seen);
  }

  /* today = { key, name, from, to, punched, at }: their own shift today and whether they have clocked in */
  async function loadDay() {
    const name = who(); if (!name || loading) return;
    loading = true;
    const key = _tzKey(Date.now()), q = encodeURIComponent(name), d = { key: key, name: name, from: 0, to: 0, punched: false, at: Date.now() };
    try {
      const r = await limit(Promise.all([
        sbGet('roster_shifts', '?staff_name=eq.' + q + '&status=eq.assigned&shift_date=eq.' + key + '&select=start_time,end_time&limit=10'),
        sbGet('clock_log', '?staff_name=eq.' + q + '&action=eq.in&ts=gte.' + encodeURIComponent(_tzIso(key, '00:00')) + '&select=ts&limit=1')
      ]));
      (r[0] || []).forEach(function (s) {
        if (!s.start_time || !s.end_time) return;
        const a = Date.parse(_tzIso(key, String(s.start_time).slice(0, 5))), b = Date.parse(_tzIso(key, String(s.end_time).slice(0, 5)));
        if (!d.from || a < d.from) d.from = a;
        if (b > d.to) d.to = b;
      });
      d.punched = !!(r[1] && r[1].length);
    } catch (e) { /* could not read: d says "no shift", so nothing is held back */ }
    day = d; loading = false;
  }

  function saving() { try { return ccSync.mode() === 'saving'; } catch (e) { return false; } }

  function held() {
    const now = Date.now(), name = who();
    if (!name) return true;
    let st = null, pend = null;
    try { st = _clockState; pend = _clockPending; } catch (e) { /* not loaded yet */ }
    if (st === 'in') { if (!inSince) inSince = now; return now - inSince < SETTLE || ((!!pend || saving()) && now - inSince < HOLD_MAX); }   /* let the clock-in save first */
    inSince = 0;
    if (!day || day.name !== name || day.key !== _tzKey(now)) { loadDay(); return true; }
    if (!day.to && now - day.at > 2 * MIN) loadDay();                     /* a refused read looks like 'no shift': ask again */
    if (day.punched || !day.to) return false;
    if (now < day.from - BEFORE || now >= day.to) return false;
    if (now < day.from) return true;
    const first = String(get('nx_pop_first') || '').split('|');           /* when they first opened Nexus in this shift: kept, so short visits add up */
    if (first[0] !== day.key) { if (!document.hidden) set('nx_pop_first', day.key + '|' + now); return true; }
    return now - Number(first[1]) < HOLD_MAX;
  }

  function may(kind) {
    if (held() || isOpen()) return false;
    const now = Date.now();
    if (kind !== 'notice' && now - (Number(get('nx_pop_closed')) || 0) < GAP) return false;
    if (NUDGES[kind] && get('nx_pop_nudge') === _tzKey(now)) return false;
    return true;
  }

  function ok(kind, retry) {
    if (seen(document.getElementById(OWN[kind]))) return true;            /* already open: it may update itself */
    if (current === kind && may(kind)) { set('nx_pop_closed', Date.now()); if (NUDGES[kind]) set('nx_pop_nudge', _tzKey(Date.now())); return true; }
    waiting[kind] = retry;
    return false;
  }

  async function tick() {
    const open = isOpen();
    if (wasOpen && !open) set('nx_pop_closed', Date.now());
    wasOpen = open && Object.keys(OWN).some(function (k) { return seen(document.getElementById(OWN[k])); });
    if (busy || open || document.hidden) return;
    const kind = ORDER.filter(function (k) { return waiting[k] && may(k); })[0];
    if (!kind) return;
    const job = waiting[kind]; delete waiting[kind];
    busy = true; current = kind;
    try { await limit(Promise.resolve(job())); } catch (e) { console.warn('popup', kind, e); }
    finally { current = null; busy = false; }
  }

  setInterval(tick, 1500);
  window.nxPop = { ok: ok, tick: tick };
})();
