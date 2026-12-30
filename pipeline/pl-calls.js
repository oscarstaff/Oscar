'use strict';
/* pl-calls.js · Yatra · Call Log (copied from Nexus).
   One of the Yatra files loaded by nex.html (list and order: PL_FILES in the loader). All of them share one global scope. */
/* ---------- Calls: the Nexus Call Log, copied into Yatra ----------
   Logging a call for someone already in Yatra adds it to their Activity. A number Yatra has never seen starts an UNFINISHED lead,
   flagged to whoever logged the call. All of that happens in the database function nex_log_call, so it is one step.
   The "clocked in and inside office hours" lock is a convenience on this page only. The database does not enforce it.
   A linked call shows the record's current name ("logged as X" when different); the number is always the one logged for that call.
   "Calling for someone else" (for_other) goes on the student's record but keeps the caller's own name and number (database function nex_log_call_for). */
const CL = { tab: 'wait', scope: 'team', q: '', today: false, date: '', rows: [], teams: null, gate: null };
const CL_DAYS = 60, CL_EDIT_MIN = 15, CL_MAX_WORDS = 8;

/* Australian numbers only. Same rule as the Nexus call log: +61 + nine digits, typed as 04xx, 4xx, 61 4xx or +61 4xx. */
function callE164(v) {
  let d = String(v || '').replace(/\D/g, '');
  if (d.startsWith('61') && d.length >= 11) d = d.slice(2);
  if (d.length === 9 && d[0] !== '0') d = '0' + d;
  return /^0\d{9}$/.test(d) ? '+61' + d.slice(1) : null;
}
function callLocal(e) { return e && /^\+61\d{9}$/.test(e) ? '0' + e.slice(3) : (e || ''); }
function callPhoneFmt(e) { const l = callLocal(e); return /^0[2-9]\d{8}$/.test(l) ? (l[1] === '4' ? l.replace(/(\d{4})(\d{3})(\d{3})/, '$1 $2 $3') : l.replace(/(\d{2})(\d{4})(\d{4})/, '$1 $2 $3')) : l; }
function callWords(t) { return String(t || '').trim().split(/\s+/).filter(Boolean); }
const callIsPlc = t => /^placement$/i.test(String(t || '').trim());

/* office hours in Sydney: Mon to Fri 9:00 to 19:00, Sat and Sun 9:00 to 16:00 */
function callOpenNow(now) {
  const p = new Intl.DateTimeFormat('en-AU', { timeZone: TZ, weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(now || new Date());
  const g = t => (p.find(x => x.type === t) || {}).value || '';
  const wd = g('weekday').slice(0, 3), mins = (Number(g('hour')) % 24) * 60 + Number(g('minute'));
  const weekend = wd === 'Sat' || wd === 'Sun';
  return mins >= 9 * 60 && mins < (weekend ? 16 : 19) * 60;
}
async function callGate() {
  if (ME.admin) return { ok: true, admin: true };
  if (!callOpenNow()) return { ok: false, why: 'Calls are logged between 9:00 am and 7:00 pm on weekdays, and 9:00 am to 4:00 pm on weekends (Sydney time).' };
  try {
    const r = await sel('clock_log', 'select=action,ts&staff_name=eq.' + encodeURIComponent(ME.name) + '&order=ts.desc&limit=1');
    if (!r.length || r[0].action !== 'in') return { ok: false, why: 'Clock in on Nexus first, then you can log calls here.' };
  } catch (e) { return { ok: true, unsure: true }; }   /* if the clock cannot be read, do not block the work */
  return { ok: true };
}

async function callTeams() {
  if (CL.teams) return CL.teams;
  try { const r = await sel('staff_credentials', 'select=team'); CL.teams = Array.from(new Set((r || []).map(x => x.team).filter(Boolean))).sort(); }
  catch (e) { CL.teams = []; }
  return CL.teams;
}
async function callLoad() {
  const since = new Date(Date.now() - CL_DAYS * 86400000).toISOString();
  const q = '&deleted_at=is.null&created_at=gte.' + encodeURIComponent(since) + '&order=created_at.desc&limit=600';
  /* if the database cannot join the records to the calls (400), the log still loads with what was typed on each; any other failure is reported */
  CL.rows = await sel('call_log', 'select=*,nex_students(id,first_name,last_name,phone,phone2,deleted_at)' + q).catch(e => { if (e.status !== 400) throw e; return sel('call_log', 'select=*' + q); });
}
/* the name to show for a call: the record's current one, except on a call made for someone else (that is the caller's own) */
function callName(r) { return (!r.for_other && r.student_id && ctName(ctRec(r))) || r.caller_name || ''; }
/* the student a call made for someone else is about (an archived record still has a name to show) */
function callStudentName(r) { const s = Array.isArray(r.nex_students) ? r.nex_students[0] : r.nex_students; return ctName(s) || 'a student'; }
/* what the name was typed as, when the record now says something else */
function callLoggedAs(r) { return !r.for_other && r.student_id && r.caller_name && ctLow(r.caller_name) !== ctLow(callName(r)) ? r.caller_name : ''; }
/* the logged number is not one of the record's two numbers */
function callOffRecord(r) { const rc = r.student_id && !r.for_other ? ctRec(r) : null; return !!(rc && r.phone_e164 && ![rc.phone, rc.phone2].some(p => callE164(p) === r.phone_e164)); }
function callMyTeam() { return STAFF.team || ''; }
/* Speed: building a date formatter takes longer than formatting with one, and the old code built one per call, several times per redraw
   (600 calls = thousands of formatters on every keystroke). Each formatter is made once here, and what is worked out for a call (its day,
   its time, the text searched) is kept in a WeakMap keyed by the call row, so a reload (new row objects) starts fresh and nothing is added to the rows. */
const CL_F = {}, CL_C = new WeakMap();
const clFmt = (k, loc, o) => CL_F[k] || (CL_F[k] = new Intl.DateTimeFormat(loc, Object.assign({ timeZone: TZ }, o)));
const clc = r => { let c = CL_C.get(r); if (!c) CL_C.set(r, c = {}); return c; };
const callDay = r => { const c = clc(r); return c.day || (c.day = clFmt('day', 'sv-SE', {}).format(new Date(r.created_at))); };
const callWhen = r => { const c = clc(r); return c.when || (c.when = clFmt('when', 'en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(r.created_at))); };
const callToday = () => clFmt('day', 'sv-SE', {}).format(new Date());
const callHay = r => { const c = clc(r); return c.hay || (c.hay = [r.caller_name, callName(r), r.for_other ? callStudentName(r) : '', r.phone_e164, callLocal(r.phone_e164), r.reason, r.note, r.logged_by, r.for_team].join(' ').toLowerCase()); };
/* the calls this person's scope shows (their team, or everyone); the tabs, date and search then narrow these */
function callScoped() {
  const my = callMyTeam().toLowerCase();
  if (CL.scope !== 'team' || !my) return CL.rows;
  return CL.rows.filter(r => String(r.for_team || r.team || '').toLowerCase() === my);
}
function callVisible() {
  const q = CL.q.trim().toLowerCase(), today = CL.today ? callToday() : '';
  return callScoped().filter(r => {
    if (CL.tab === 'wait' && r.resolved_at) return false;
    if (CL.tab === 'mine' && r.logged_by !== ME.name) return false;
    if (CL.today && callDay(r) !== today) return false;
    if (CL.date && callDay(r) !== CL.date) return false;
    if (q && !callHay(r).includes(q)) return false;
    return true;
  });
}
function callCanEdit(r) { return r.logged_by === ME.name && Date.now() - new Date(r.created_at).getTime() < CL_EDIT_MIN * 60000; }
/* Archive: admins any time; staff only their own call, in the same first minutes as Edit. After that the button goes away
   (the database enforces the same rule). Archived calls leave the log, the person's Activity and the number's history. */
function callCanArchive(r) { return !!ME.admin || callCanEdit(r); }

/* the Call Log feed: one card per call, grouped by day, newest first.
   Only the first CL_PAGE cards are drawn; the rest are added CL_CHUNK at a time as the list is scrolled (see more() below), so a busy
   week costs the same as a quiet one. The day heading is repeated correctly across the join because it looks at the card before. */
const CL_PAGE = 30, CL_CHUNK = 40;
function callCard(r, i) {
  const link = text => '<a href="#/students/' + esc(r.student_id) + '">' + esc(text) + '</a>';
  const nm = callName(r) || r.caller_name || '';
  const who = !r.student_id ? esc(r.caller_name || '–') : r.for_other ? esc(r.caller_name || 'Someone') + ' called for ' + link(callStudentName(r)) : link(callName(r) || 'Open record');
  const asTyped = callLoggedAs(r);
  const acts = [];
  if (!r.resolved_at) acts.push('<button class="nx-btn sm primary" data-cb="' + esc(r.id) + '">' + ico('phone') + 'Called back</button>');
  acts.push('<button class="nx-btn sm" data-cr="' + esc(r.id) + '" title="Fill the New call form with this caller">' + ico('phone') + 'Relog</button>');
  if (callCanEdit(r)) acts.push('<button class="nx-btn sm" data-ce="' + esc(r.id) + '">' + ico('edit') + 'Edit</button>');
  /* admins only: shown locked for everyone else (role-lock pattern), and the label says why */
  if (r.student_id) acts.push('<button class="nx-btn sm quiet' + lockCls(ME.admin) + '" data-cl="' + esc(r.id) + '" aria-label="' + lockLabel(ME.admin, 'Change or remove the link', LOCK.admin) + '" title="' + lockLabel(ME.admin, 'Change or remove the link', LOCK.admin) + '"' + lockIf(ME.admin, LOCK.admin) + '>' + ico('link') + '</button>');
  if (callCanArchive(r)) acts.push('<button class="nx-btn sm quiet" data-cd="' + esc(r.id) + '" aria-label="Archive this call" title="' + (ME.admin ? 'Archive this call' : 'Archive this call, for the first ' + CL_EDIT_MIN + ' minutes') + '">' + ico('archive') + '</button>');
  return '<article class="nx-ccard' + (r.resolved_at ? '' : ' is-wait') + '"><div class="nx-cava" aria-hidden="true">' + esc(adbInit(nm)) + '</div><div class="nx-cmain">' +
    '<div class="nx-chead"><b>' + who + '</b>' + (r.resolved_at ? '<span class="nx-pill ok">Handled</span>' : '<span class="nx-pill warn">Waiting</span>') + (asTyped ? '<span class="nx-muted">logged as ' + esc(asTyped) + '</span>' : '') +
    '<span class="nx-muted nx-cwho">' + esc(r.logged_by || '–') + ' · ' + esc(r.for_team || r.team || '–') + ' · ' + esc(callWhen(r)) + (r.resolved_at ? ' · Done by ' + esc(r.resolved_by || '') : '') + '</span></div>' +
    '<div class="nx-cmeta"><span class="nx-dirtag ' + (r.direction === 'out' ? 'is-out' : 'is-in') + '">' + (r.direction === 'out' ? '↗ Outgoing' : '↙ Incoming') + '</span><span class="nx-cphone">' + esc(callPhoneFmt(r.phone_e164) || 'No number') + (callOffRecord(r) ? ' · not on their record' : '') + '</span>' +
    (r.phone_e164 ? '<button type="button" class="nx-ccopy" data-cp="' + esc(r.id) + '" aria-label="Copy the number" title="Copy the number">' + ico('clipboard') + '</button>' : '') +
    (r.reason ? '<span class="nx-creason">' + esc(r.reason) + '</span>' : '') +
    '</div>' +
    (r.note ? '<div class="nx-cnote">' + esc(r.note) + '</div>' : '') + (r.plc_offered ? '<div class="nx-cnote">PLC offered' + (r.plc_remarks ? ': ' + esc(r.plc_remarks) : '') + '</div>' : '') +
    '</div><div class="nx-cacts">' + acts.join('') + '</div></article>';
}
/* the cards for rows[from..to), with a day heading wherever the day changes */
function callCards(rows, from, to) {
  const dayFmt = clFmt('dayLong', 'en-AU', { weekday: 'long', day: 'numeric', month: 'long' });
  let last = from ? callDay(rows[from - 1]) : '', h = '';
  for (let i = from; i < to; i++) {
    const r = rows[i], day = callDay(r);
    if (day !== last) { h += '<h2 class="nx-cday"><span>' + esc(dayFmt.format(new Date(r.created_at))) + '</span></h2>'; last = day; }
    h += callCard(r, i);
  }
  return h;
}
const callMoreHtml = (rows, n) => n >= rows.length ? '' : '<div class="nx-cmore" id="clMore"><button class="nx-btn sm" id="clMoreBtn" type="button">Show ' + Math.min(CL_CHUNK, rows.length - n) + ' more · ' + (rows.length - n) + ' not shown</button></div>';
function callTable(rows, n) {
  rows = rows || callVisible(); n = Math.min(rows.length, n || CL_PAGE);
  if (!rows.length) return (CL.tab === 'wait' ? '<div class="nx-cclear">' : '') + empty(CL.tab === 'wait' ? 'All caught up' : 'No calls to show', (CL.tab === 'wait' ? 'No calls are waiting for a call back. ' : '') + 'Change the tabs, date or search above to see more. Calls from the last ' + CL_DAYS + ' days are loaded.', CL.tab === 'all' ? '' : '<button type="button" class="nx-btn sm" id="clAllBtn">View all recent calls</button>') + (CL.tab === 'wait' ? '</div>' : '');
  return '<div class="nx-cfeed" id="clFeed">' + callCards(rows, 0, n) + '</div>' + callMoreHtml(rows, n);
}
function callCounts() {
  const sc = callScoped(), today = callToday(), c = { today: 0, wait: 0, mine: 0, all: sc.length };
  for (const r of sc) { if (callDay(r) === today) c.today++; if (!r.resolved_at) c.wait++; if (r.logged_by === ME.name) c.mine++; }
  return c;
}

route(/^\/calls$/, async () => {
  await loadMe();
  CL.vis = null; CL.n = 0;   /* nothing is drawn yet on this visit */
  /* the four things this page needs do not depend on each other, so they are asked together (one wait instead of four in a row) */
  let loadErr = null;
  const [two, teams, gate] = await Promise.all([ctReady(), callTeams(), callGate(), callLoad().catch(e => { CL.rows = []; if (e.message !== 'session') loadErr = e; })]);
  CL.gate = gate;
  afterRender(() => {
    if (loadErr) showError(loadErr);
    const root = $('#clPage'); if (!root) return;
    const f = $('#clForm', root), phone = $('#clPhone'), name = $('#clName'), email = $('#clEmail'), reason = $('#clReason'), note = $('#clNote');
    const forTeam = $('#clFor'), plcBox = $('#clPlc'), notStu = $('#clNotStu'), save = $('#clSave'), cnt = $('#clWords');
    const forBox = $('#clOther');   /* only there once the database has the column */
    let forStu = null;
    const forSomeone = () => !!(forBox && forBox.checked);
    const lk = identityLookup({ el: f }, { ids: { phone: 'clPhone', name: 'clName', email: 'clEmail' }, off: forSomeone, onChange: () => emailPaint(), newMsg: 'Not in Yatra yet. Logging this will start an unfinished lead flagged to you.' });
    const stuErr = msg => {
      const box = $('#clStuErr'); if (!box) return;
      box.textContent = msg || ''; box.hidden = !msg;
    };
    /* a submit error: shown under the Log call button (inline) and in a dialog (modal). Cleared on each new try. */
    const clErr = msg => { const b = $('#clErr', root); if (b) { b.textContent = msg || ''; b.hidden = !msg; } };
    const stu = $('#clStu'), stuList = $('#clStuList'), stuX = $('#clStuX');
    /* Email and Note stay folded away until wanted. Email opens by itself when a record's email is filled in by the lookup. */
    const emailAdd = $('#clEmailAdd'), emailBox = $('#clEmailBox'), noteAdd = $('#clNoteAdd'), noteBox = $('#clNoteBox');
    const fold = (add, box, input, on, focus) => { box.hidden = !on; add.hidden = on; if (on && focus) input.focus(); };
    emailAdd.onclick = () => fold(emailAdd, emailBox, email, true, true);
    noteAdd.onclick = () => fold(noteAdd, noteBox, note, true, true);
    const emailPaint = () => { if (email.value.trim()) fold(emailAdd, emailBox, email, true); };
    const stuPaint = () => {
      if (!forBox) return;
      const on = forSomeone();
      $('#clStuRow').hidden = !on;
      $('#clWho').classList.toggle('is-other', on);
      $('#clPhoneT').textContent = on ? 'Caller phone' : 'Phone';
      name.placeholder = on ? 'e.g. Jane (Mother)' : 'e.g. Sarah Jenkins';
      const bd = $('#clBadge'); bd.textContent = on ? 'Logs to student' : 'Auto-match'; bd.classList.toggle('is-other', on);
      $('#clEmailRow').hidden = on;   /* the student is chosen by hand, so the caller's email is not used */
      if (on) notStu.checked = false;     /* a call for a student's record can never be "not a student": the option is hidden and off */
      notStu.disabled = on; notStu.closest('label').hidden = on;
      stu.classList.toggle('is-set', !!forStu);
      if (!on) { stu.value = ''; stuShow(''); }
      stuX.hidden = !stu.value;
    };
    /* the student search: results open in the form (not over it), after a short pause in typing; the person is chosen from the list */
    let stuT = 0, stuTok = 0, stuRows = [];
    const stuShow = html => { stuList.innerHTML = html; stuList.hidden = !html; stu.setAttribute('aria-expanded', String(!!html)); };
    const stuPick = s => {
      forStu = s; stuRows = []; stu.value = fullName(s) + (s.phone ? ' · ' + fmtPhone(s.phone) : '');
      stuErr(''); stu.removeAttribute('aria-invalid'); stuShow(''); stu.classList.add('is-set'); stuX.hidden = false;
      name.focus();
    };
    const stuSearch = () => {
      clearTimeout(stuT);
      const q = safeQ(stu.value), tok = ++stuTok;
      if (q.length < 2) { stuShow(q.length ? '<div class="nx-help" role="status">Type at least 2 letters.</div>' : ''); return; }
      stuShow('<div class="nx-help" role="status">Searching…</div>');
      stuT = setTimeout(async () => {
        try {
          const two2 = await ctReady(), parts = personSearchParts(q, cleanPhone(q));
          const rows = await sel('nex_students', 'select=id,first_name,last_name,email,phone' + (two2 ? ',email2' : '') + STU_ENR + '&deleted_at=is.null&or=(' + parts.join(',') + ')' + STU_ENRQ + '&limit=' + STU_READ).then(l => stuNewest(l).slice(0, 8));   /* newest enrolment first */
          if (tok !== stuTok) return;
          stuRows = rows;
          stuShow(rows.length ? rows.map(s => '<button type="button" role="option" class="nx-pick" data-id="' + esc(s.id) + '"><span><b>' + esc(fullName(s)) + '</b><small>' + esc([s.email, s.email2, fmtPhone(s.phone)].filter(Boolean).join(' · ') || 'No contact details') + '</small></span>' + stuWhen(s) + '</button>').join('') : '<div class="nx-help" role="status">No student found. Try their phone number or email.</div>');
        } catch (err) { if (tok === stuTok) stuShow('<div class="nx-ferr">' + esc(err.message || 'Search failed.') + '</div>'); }
      }, 220);
    };
    if (forBox) {
      forBox.addEventListener('change', () => { forStu = null; stuErr(''); lk.clear(); stu.value = ''; stuShow(''); if (forSomeone()) email.value = ''; stuPaint(); sync(); if (!forSomeone()) phone.dispatchEvent(new Event('input')); else stu.focus(); });
      /* typing again after choosing someone starts a new search (the earlier choice is dropped, never silently kept) */
      stu.addEventListener('input', () => { if (forStu) { forStu = null; stu.classList.remove('is-set'); } stuErr(''); stu.removeAttribute('aria-invalid'); stuX.hidden = !stu.value; stuSearch(); });
      stuX.onclick = () => { forStu = null; stu.value = ''; stu.classList.remove('is-set'); stuShow(''); stuX.hidden = true; stu.focus(); };
      stu.addEventListener('focus', () => { if (forStu) stu.select(); });
      stuList.addEventListener('click', e => { const b = e.target.closest('.nx-pick'); if (b) { const s = stuRows.find(x => String(x.id) === b.dataset.id); if (s) stuPick(s); } });
      /* keys: Enter takes the first match (and never submits the form from this box), Down moves into the list, Up and Down move through it, Escape closes it */
      stu.addEventListener('keydown', e => {
        const items = $$('.nx-pick', stuList);
        if (e.key === 'Enter') { e.preventDefault(); if (items[0] && !forStu) items[0].click(); }
        else if (e.key === 'ArrowDown' && items[0]) { e.preventDefault(); items[0].focus(); }
        else if (e.key === 'Escape' && !stuList.hidden) { e.stopPropagation(); stuShow(''); }
      });
      stuList.addEventListener('keydown', e => {
        const items = $$('.nx-pick', stuList), i = items.indexOf(document.activeElement);
        if (e.key === 'ArrowDown' && i < items.length - 1) { e.preventDefault(); items[i + 1].focus(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); (i > 0 ? items[i - 1] : stu).focus(); }
        else if (e.key === 'Escape') { e.stopPropagation(); stuShow(''); stu.focus(); }
      });
    }
    /* back to an empty form (after a call is logged, and for the Reset button) */
    const resetForm = () => {
      f.reset(); lk.clear(); forStu = null; stuErr(''); clErr(''); phone.removeAttribute('aria-invalid');
      fold(emailAdd, emailBox, email, false); fold(noteAdd, noteBox, note, false);
      stuPaint(); sync(); archFlag();
    };
    const sync = () => {
      const plc = callIsPlc(forTeam.value);
      plcBox.hidden = !plc;
      $('#clPhoneReq').textContent = plc ? '' : ' *';
      f.classList.toggle('nostu', notStu.checked);
      const n = callWords(reason.value).length;
      cnt.hidden = n < 5;   /* the count only appears once the reason is getting long */
      cnt.textContent = n + ' / ' + CL_MAX_WORDS + ' words' + (n > CL_MAX_WORDS ? ' · the rest goes into the note' : '');
      cnt.classList.toggle('over', n > CL_MAX_WORDS);
      $$('#clDirSeg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.d === $('#clDir').value)));
    };
    $$('#clDirSeg button').forEach(b => b.onclick = () => { $('#clDir').value = b.dataset.d; sync(); });
    [forTeam, notStu, reason].forEach(e => { e.addEventListener('input', sync); e.addEventListener('change', sync); });
    /* archived calls for this number: not shown, only counted */
    let archT = null, archFor = '';
    const archFlag = () => {
      const e164 = callE164(phone.value.trim()), box = $('#clArch'); if (!box) return;
      if (!e164) { archFor = ''; box.hidden = true; return; }
      if (e164 === archFor) return; archFor = e164;
      clearTimeout(archT); archT = setTimeout(async () => {
        try {
          const rows = await sel('call_log', 'select=id&phone_e164=eq.' + encodeURIComponent(e164) + '&deleted_at=not.is.null&limit=100');
          if (archFor !== e164) return;
          const n = (rows || []).length;
          box.textContent = n ? 'This number has ' + n + (n >= 100 ? '+' : '') + ' archived call' + (n === 1 ? '' : 's') + '.' : '';
          box.hidden = !n;
        } catch (e) { box.hidden = true; }
      }, 350);
    };
    phone.addEventListener('input', archFlag); phone.addEventListener('change', archFlag);
    sync();
    /* Refresh: the button shows it is working the moment it is pressed, and the list stays where it is (same cards, same scroll) until the new calls arrive */
    const reloadTable = async () => {
      const rb = $('#clRefresh'), tb = $('#clTable');
      if (rb) rb.classList.add('busy'); if (tb) tb.setAttribute('aria-busy', 'true');
      try { await callLoad(); } catch (e) { toast(e.message, true); }
      if (rb) rb.classList.remove('busy'); if (tb) tb.removeAttribute('aria-busy');
      paint(false, true);
    };
    /* Live updates (pl-live.js) call this when someone else logs, edits or archives a call: fetch the list again and redraw it in place,
       with no loading placeholder, no slide-in, and the same scroll, tab and search. A failed fetch is ignored; the next ping or Refresh tries again. */
    CL.live = async () => { try { await callLoad(); } catch (e) { return; } if (location.hash === '#/calls') paint(false, true); };
    /* What is on screen: the visible calls (CL.vis) and how many of them are drawn (CL.n). A redraw is skipped when nothing about the list changed.
       anim = the list changed because of a tab, scope or date choice, so the first cards ease in; typing in the search never animates (it must feel instant).
       keep = a reload: keep as many cards drawn as before so the page does not jump. */
    let io = null;
    const paint = (anim, keep) => {
      const c = callCounts();
      $$('#clTabs button').forEach(b => { b.setAttribute('aria-pressed', String(b.dataset.t === CL.tab)); const n = $('.nx-count', b); if (n) n.textContent = c[b.dataset.t]; });
      $$('#clScopeSeg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.s === CL.scope)));
      $$('[data-stat]').forEach(e => { e.textContent = c[e.dataset.stat]; });
      const td = $('#clToday'); if (td) td.setAttribute('aria-pressed', String(CL.today));
      const vis = callVisible(), prev = CL.vis;
      const sm = $('#clSum'); if (sm) sm.textContent = 'Showing ' + vis.length + (vis.length === 1 ? ' call' : ' calls') + (CL.tab === 'wait' ? ' waiting for a call back' : CL.tab === 'mine' ? ' you logged' : '') + (CL.today ? ' today' : CL.date ? ' on ' + CL.date.split('-').reverse().join('/') : '');
      if (!anim && !keep && prev && prev.length === vis.length && vis.every((r, i) => r === prev[i])) return;   /* the same calls are already drawn */
      CL.vis = vis; CL.n = keep && CL.n ? Math.min(vis.length, Math.max(CL_PAGE, CL.n)) : Math.min(vis.length, CL_PAGE);
      const box = $('#clTable'); box.innerHTML = callTable(vis, CL.n);
      const fd = $('#clFeed'); if (fd && anim) fd.classList.add('is-in');
      watchMore();
    };
    /* the rest of the list arrives as it is scrolled to (or when "Show more" is pressed) */
    const more = () => {
      const vis = CL.vis || [], from = CL.n || 0, to = Math.min(vis.length, from + CL_CHUNK), fd = $('#clFeed');
      if (!fd || from >= to) return;
      CL.n = to; fd.insertAdjacentHTML('beforeend', callCards(vis, from, to));
      const m = $('#clMore'); if (m) m.remove();
      $('#clTable').insertAdjacentHTML('beforeend', callMoreHtml(vis, to));
      watchMore();
    };
    const watchMore = () => {
      if (io) io.disconnect();
      const m = $('#clMore'); if (!m || !('IntersectionObserver' in window)) return;
      io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) more(); }, { rootMargin: '800px 0px' });
      io.observe(m);
    };
    /* one listener for every button on every card (the cards are replaced all the time, so nothing is bound per card) */
    $('#clTable').addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.id === 'clMoreBtn') { more(); return; }
      if (b.id === 'clAllBtn') { CL.tab = 'all'; paint(true); return; }
      const d = b.dataset, find = id => CL.rows.find(r => String(r.id) === id);
      if (d.cp !== undefined) copyNum(find(d.cp));
      else if (d.cr !== undefined) relog(find(d.cr));
      else if (d.cb !== undefined) calledBack(find(d.cb));
      else if (d.ce !== undefined) editCall(find(d.ce));
      else if (d.cd !== undefined) deleteCall(find(d.cd));
      else if (d.cl !== undefined) linkCall(find(d.cl));
    });
    /* copy a caller's number as it is shown; if the browser refuses, say so in a dialog (an error is never a toast) */
    const copyNum = async r => {
      if (!r || !r.phone_e164) return;
      try { await navigator.clipboard.writeText(callPhoneFmt(r.phone_e164)); toast('Number copied', false, false); }
      catch (e) { showError(new Error('Your browser did not allow copying. Select the number on the card and press Ctrl+C (Command+C on a Mac).')); }
    };
    /* admins only: move a call to another record, or take it off this one. The caller name and number stay as logged. */
    const linkCall = r => {
      if (!r || !ME.admin || !r.student_id) return;
      const who = callStudentName(r);
      const o = { table: 'call_log', id: r.id, sid: r.student_id, noun: 'call', who, done: reloadTable,
        reset: async st => !st && (await ctReady()) ? { for_other: false } : {} };   /* unlinked, it is no longer "for" anyone */
      openModal({ title: 'Call link', noFocus: true,
        body: '<p style="margin:0">' + esc(callName(r) || 'This call') + ' · ' + esc(callPhoneFmt(r.phone_e164) || 'No number') + ' · linked to <a href="#/students/' + esc(r.student_id) + '" target="_blank" rel="opener">' + esc(who) + '</a>.</p>',
        buttons: [{ label: 'Cancel', close: true }, { label: 'Remove link', run: mm => { mm.close(); ctRemoveLink(o); return false; } }, { label: 'Change link', primary: true, run: mm => { mm.close(); ctChangeLink(o); return false; } }] });
    };
    /* Relog: fill the New call form with this caller, then ask for the reason. Nothing is saved until Log call. */
    const relog = r => {
      if (!r) return;
      if (forBox && forBox.checked) { forBox.checked = false; forBox.dispatchEvent(new Event('change')); }
      name.value = r.for_other ? (r.caller_name || '') : (callName(r) || r.caller_name || '');
      phone.value = r.phone_e164 ? callLocal(r.phone_e164) : '';
      $('#clDir').value = r.direction === 'out' ? 'out' : 'in';
      [phone, name].forEach(e => { e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); });
      sync();
      try { f.scrollIntoView({ block: 'nearest' }); } catch (e) {}
      reason.focus();
    };
    const calledBack = r => {
      if (!r) return;
      const m = openModal({ title: 'Called back', body: '<p class="nx-muted" style="margin-top:0">' + esc(r.for_other ? (r.caller_name || 'Someone') + ' called for ' + callStudentName(r) : callName(r)) + ' · ' + esc(callPhoneFmt(r.phone_e164)) + ' · ' + esc(r.reason) + '</p><label class="nx-lbl" for="cbNote">What happened? (optional)</label><textarea class="nx-ta" id="cbNote" placeholder="Spoke to them, sent the form"></textarea>', noFocus: false,
        buttons: [{ label: 'Cancel', close: true }, { label: 'Mark as called back', primary: true, run: async mm => {
          const n = $('#cbNote', mm.el).value.trim() || null, now = new Date().toISOString();
          await upd('call_log', 'id=eq.' + encodeURIComponent(r.id), { resolved_at: now, resolved_by: ME.name });
          await ins('call_log', { caller_name: r.caller_name, phone_e164: r.phone_e164, reason: 'Callback', note: n, logged_by: ME.name, direction: 'out', team: callMyTeam() || r.team, for_team: r.for_team, resolved_at: now, resolved_by: ME.name, student_id: r.student_id || null, ...(r.for_other ? { for_other: true } : {}) }, true);
          toast('Marked as called back'); await reloadTable();
        } }] });
      return m;
    };
    const editCall = r => {
      if (!r) return;
      if (!callCanEdit(r)) { toast('You can only change your own call in the first ' + CL_EDIT_MIN + ' minutes.', true); return; }
      openModal({ title: 'Edit call', body: '<div class="nx-form"><div class="full"><label class="nx-lbl" for="ecName">Caller name</label><input class="nx-in" id="ecName" value="' + esc(r.caller_name || '') + '">' + (r.student_id && !r.for_other ? '<div class="nx-help">As typed for this call. The log shows the name on their record.</div>' : '') + '</div><div class="full"><label class="nx-lbl" for="ecReason">Reason (up to ' + CL_MAX_WORDS + ' words)</label><input class="nx-in" id="ecReason" value="' + esc(r.reason || '') + '"></div><div class="full"><label class="nx-lbl" for="ecNote">Note</label><textarea class="nx-ta" id="ecNote">' + esc(r.note || '') + '</textarea></div></div>',
        buttons: [{ label: 'Cancel', close: true }, { label: 'Save', primary: true, run: async mm => {
          const nm = $('#ecName', mm.el).value.trim(), ws = callWords($('#ecReason', mm.el).value);
          if (!nm) throw new Error('Caller name is required.');
          if (!ws.length) throw new Error('Reason is required.');
          if (ws.length > CL_MAX_WORDS) throw new Error('Keep the reason to ' + CL_MAX_WORDS + ' words. Put the rest in the note.');
          await upd('call_log', 'id=eq.' + encodeURIComponent(r.id), { caller_name: nm, reason: ws.join(' '), note: $('#ecNote', mm.el).value.trim() || null, edited_at: new Date().toISOString() });
          toast('Call updated'); await reloadTable();
        } }] });
    };
    const deleteCall = async r => {
      if (!r) return;
      if (!callCanArchive(r)) { toast('You can only archive your own call in its first ' + CL_EDIT_MIN + ' minutes.', true); return; }
      if (!(await confirmBox('Archive this call?', (r.resolved_at ? '' : 'This caller is still waiting for a call back, so nobody will ring them. ') + 'It leaves the log, the person’s Activity and this number’s history. An admin can restore it.', 'Archive', true))) return;
      try { await upd('call_log', 'id=eq.' + encodeURIComponent(r.id), { deleted_at: new Date().toISOString(), deleted_by: ME.name }); }
      catch (e) { toast(e.message || 'Could not archive the call.', true); return; }
      toast('Call archived'); await reloadTable();
    };

    /* quick reasons fill the Reason box; the word counter and anything else listening sees it as typed */
    $('#clChips').addEventListener('click', e => {
      const b = e.target.closest('.nx-clchip'); if (!b) return;
      reason.value = b.textContent; reason.dispatchEvent(new Event('input', { bubbles: true })); reason.focus();
    });
    /* Ctrl+Enter (Command+Return on a Mac) logs the call from any box */
    if (/Mac|iPhone|iPad/.test(navigator.platform || '')) $('#clKbd').textContent = '⌘↵ to log';
    f.addEventListener('keydown', e => {
      if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey) || e.isComposing) return;
      e.preventDefault(); if (!save.disabled) f.requestSubmit();
    });
    f.onsubmit = async e => {
      e.preventDefault();
      if (save.disabled) return;
      save.disabled = true; save.classList.add('busy');   /* before the first await, so a double click logs one call; released in finally */
      clErr('');
      try {
        const g = await callGate(); CL.gate = g;
        if (!g.ok) { $('#clLock').textContent = g.why; $('#clLock').hidden = false; throw new Error(g.why); }
        const plc = callIsPlc(forTeam.value), raw = phone.value.trim(), e164 = raw ? callE164(raw) : null;
        const nm = name.value.trim(), ws = callWords(reason.value), em = email.value.trim();
        if (raw && !e164) { phone.setAttribute('aria-invalid', 'true'); phone.focus(); throw new Error('Phone must be an Australian number, like 0412 345 678.'); }
        if (!e164 && !plc) { phone.setAttribute('aria-invalid', 'true'); phone.focus(); throw new Error('Phone number is required (only Placement calls can go without one).'); }
        phone.removeAttribute('aria-invalid');
        if (!nm) { name.focus(); throw new Error('Caller name is required.'); }
        if (!ws.length) { reason.focus(); throw new Error('Reason is required.'); }
        if (em && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) { email.focus(); throw new Error('That email does not look right.'); }
        const other = forSomeone();
        if (other && !forStu) { stuErr('Choose the student this call is about.'); stu.setAttribute('aria-invalid', 'true'); showError('Choose the student this call is about.'); stu.focus(); return; }
        const rest = ws.slice(CL_MAX_WORDS).join(' ');
        const noteTxt = [rest, note.value.trim()].filter(Boolean).join(' · ') || null;
        const body = { p_name: nm, p_phone: e164, p_reason: ws.slice(0, CL_MAX_WORDS).join(' '), p_note: noteTxt, p_direction: $('#clDir').value, p_for_team: forTeam.value || null, p_callback: $('#clCb').checked,
          p_plc_offered: plc ? $('#clPlcOffered').checked : false, p_plc_remarks: plc ? ($('#clPlcRemarks').value.trim() || null) : null, p_student: lk.get() ? lk.get().id : null, p_email: em || null, p_make_lead: !notStu.checked };
        let r;
        if (other) {
          /* no lead is ever made for the caller, and their name and number are kept as typed */
          const { p_email, p_make_lead, ...args } = body;
          r = await api('rpc/nex_log_call_for', { method: 'POST', body: Object.assign(args, { p_student: forStu.id }) });
        } else {
          r = await api('rpc/nex_log_call', { method: 'POST', body });
        }
        const j = await r.json();
        const who = lk.get() ? fullName(lk.get()) : nm;
        let msg;
        if (other) msg = 'Call logged. ' + nm + ' called for ' + fullName(forStu) + '.';
        else if (j && j.created_student) msg = 'Call logged. New unfinished lead started for ' + nm + ', flagged to you.';
        else if (j && j.student_id) msg = 'Call logged and added to ' + who + '’s activity.';
        else msg = 'Call logged.';
        if (j && j.cleared) msg += ' ' + j.cleared + ' earlier call' + (j.cleared === 1 ? '' : 's') + ' from this number cleared.';
        toast(msg);
        resetForm();
        await reloadTable();
      } catch (err) { const msg = err.message || 'Could not log the call.'; showError(err && err.message ? err : msg); }
      finally { save.disabled = !(CL.gate && CL.gate.ok); save.classList.remove('busy'); }
    };

    /* the tab, scope and Today buttons act when the pointer goes DOWN (a click only arrives on release); the click still works for keyboard use */
    const onPress = (btn, fn) => { let did = 0; btn.addEventListener('pointerdown', e => { if (e.button === 0 && e.pointerType !== 'touch') { did = Date.now(); fn(); } }); btn.addEventListener('click', () => { if (Date.now() - did > 700) fn(); }); };
    $$('#clTabs button').forEach(b => onPress(b, () => { if (CL.tab === b.dataset.t) return; CL.tab = b.dataset.t; paint(true); }));
    $$('#clScopeSeg button').forEach(b => onPress(b, () => { if (CL.scope === b.dataset.s) return; CL.scope = b.dataset.s; paint(true); }));
    /* typing: the box updates at once and the list is redrawn once per frame, however fast the keys come */
    let sraf = 0;
    $('#clSearch').oninput = e => { CL.q = e.target.value; if (!sraf) sraf = requestAnimationFrame(() => { sraf = 0; paint(false); }); };
    $('#clToday').onclick = () => { CL.today = !CL.today; if (CL.today) { CL.date = ''; $('#clDate').value = ''; } paint(true); };
    $('#clDate').onchange = e => { CL.date = e.target.value; if (CL.date) CL.today = false; paint(true); };
    $('#clRefresh').onclick = reloadTable;
    $('#clContacts').onclick = adbOpen;
    $('#clReset').onclick = () => { resetForm(); name.focus(); };
    stuPaint();
    paint(true);
  });

  const c = callCounts(), g = CL.gate || { ok: true }, my = callMyTeam();
  const teamOpts = ['<option value=""' + (my ? '' : ' selected') + '>Not sure</option>'].concat(teams.map(t => '<option' + (t.toLowerCase() === my.toLowerCase() ? ' selected' : '') + '>' + esc(t) + '</option>')).join('');
  const scopeBtn = (v, l) => '<button type="button" data-s="' + v + '" aria-pressed="' + (CL.scope === v) + '">' + l + '</button>';
  /* no title block or totals here: the page name is in the menu, and the counts are on the Waiting / Mine / All tabs; the heading stays for screen readers */
  return '<div id="clPage" class="nx-cl"><h1 class="nx-sr">Call Log</h1><div class="nx-clbar"><div class="nx-grow"></div>' +
    '<div class="nx-seg" id="clScopeSeg" role="group" aria-label="Whose calls">' + scopeBtn('team', my ? esc(my) : 'My team') + scopeBtn('all', 'Everyone') + '</div>' +
    '<button class="nx-btn" id="clContacts" type="button">' + ico('users') + 'Contacts</button></div>' +
    '<div class="nx-cl-body"><aside class="nx-cl-form">' +
    '<div class="nx-card"><div class="nx-card-h"><div><h3>New call</h3><div class="nx-muted">Existing Yatra contacts log to their Activity; new numbers start a flagged lead.</div></div><span class="nx-clbadge" id="clBadge">Auto-match</span></div><div class="nx-card-b">' +
    '<div class="nx-note nx-calllock" id="clLock"' + (g.ok ? ' hidden' : '') + ' role="status">' + esc(g.ok ? '' : g.why) + '</div>' +
    '<form id="clForm" class="nx-callform" novalidate><fieldset class="nx-fs" ' + (g.ok ? '' : 'disabled') + '><div class="nx-form">' +
    (two ? '<div class="full"><label class="nx-check"><input type="checkbox" id="clOther"> Calling for someone else</label></div>' : '') +
    '<div class="full nx-clwho" id="clWho">' +
    (two ? '<div class="full" id="clStuRow" hidden><div class="nx-help nx-clwho-hint">Enter the caller’s details below; the call logs to the selected student.</div><label class="nx-lbl" for="clStu" style="margin-top:12px">Student *</label><div class="nx-clstu"><span class="nx-clstu-ic" aria-hidden="true">' + ico('search') + '</span><input class="nx-in" id="clStu" type="text" role="combobox" aria-expanded="false" aria-controls="clStuList" aria-autocomplete="list" aria-describedby="clStuErr" autocomplete="off" placeholder="Search student by name or phone..."><button type="button" class="nx-clstu-x" id="clStuX" aria-label="Clear student" hidden>' + ico('x') + '</button></div><div class="nx-sel-opt nx-clpick" id="clStuList" role="listbox" aria-label="Matching students" hidden></div><div class="nx-ferr" id="clStuErr" role="alert" hidden></div></div>' : '') +
    '<div><label class="nx-lbl" for="clName" id="clNameLbl">Caller name *</label><input class="nx-in" id="clName" autocomplete="off"></div>' +
    '<div><label class="nx-lbl" for="clPhone"><span id="clPhoneT">Phone</span><span id="clPhoneReq"> *</span></label><input class="nx-in" id="clPhone" type="tel" inputmode="tel" autocomplete="off" placeholder="0412 345 678"><div class="nx-help nx-callarch" id="clArch" role="note" hidden></div></div>' +
    '</div>' +
    '<div class="full" id="clEmailRow"><button type="button" class="nx-clmore" id="clEmailAdd">' + ico('plus') + 'Add email</button><div id="clEmailBox" hidden><label class="nx-lbl" for="clEmail">Email <span class="nx-muted">(optional)</span></label><input class="nx-in" id="clEmail" type="email" autocomplete="off" placeholder="sarah@example.com.au"></div></div>' +
    idBoxHtml('') + '<hr class="nx-clhr">' +
    '<div class="full"><label class="nx-lbl" id="clDirLbl">Direction</label><div class="nx-seg nx-cl-dir" id="clDirSeg" role="group" aria-labelledby="clDirLbl"><button type="button" data-d="in" aria-pressed="true">Incoming</button><button type="button" data-d="out" aria-pressed="false">Outgoing</button></div><select id="clDir" hidden aria-hidden="true" tabindex="-1"><option value="in">Incoming</option><option value="out">Outgoing</option></select></div>' +
    '<div class="full"><div class="nx-lblrow"><label class="nx-lbl" for="clReason">Reason *</label><span class="nx-help nx-clwords" id="clWords" aria-live="polite" hidden></span></div><input class="nx-in" id="clReason" autocomplete="off" placeholder="Wants to book first aid class"><div class="nx-clchips" id="clChips" role="group" aria-label="Quick reasons">' + ['Book first aid class', 'Reschedule class', 'Certificate or USI', 'Payment or invoice'].map(t => '<button type="button" class="nx-clchip">' + esc(t) + '</button>').join('') + '</div></div>' + '<hr class="nx-clhr">' +
    '<div class="full"><label class="nx-lbl" for="clFor">For team</label><select class="nx-sel" id="clFor">' + teamOpts + '</select></div>' +
    '<div class="full" id="clNoteRow"><button type="button" class="nx-clmore" id="clNoteAdd">' + ico('plus') + 'Add note</button><div id="clNoteBox" hidden><label class="nx-lbl" for="clNote">Note <span class="nx-muted">(optional)</span></label><input class="nx-in" id="clNote" autocomplete="off" placeholder="Extra context for the team..."></div></div>' +
    '<div class="full" id="clPlc" hidden><div class="nx-form"><div><label class="nx-check"><input type="checkbox" id="clPlcOffered"> PLC offered</label></div><div><label class="nx-lbl" for="clPlcRemarks">PLC remarks</label><input class="nx-in" id="clPlcRemarks"></div></div></div>' +
    '<div class="full nx-callchecks"><label class="nx-check"><input type="checkbox" id="clCb"> Needs a call back</label><label class="nx-check" title="An agent, facility or anyone else who is not a student"><input type="checkbox" id="clNotStu"> Non-student contact <span class="nx-muted">(don’t start a lead)</span></label></div>' +
    '</div><div class="nx-err" id="clErr" role="alert" hidden></div><div class="nx-btnrow nx-clfoot"><button class="nx-btn primary" id="clSave" type="submit"' + (g.ok ? '' : ' disabled') + '>' + ico('phone') + 'Log call</button><button class="nx-btn quiet" id="clReset" type="button">Reset</button><span class="nx-help nx-clkbd" id="clKbd">Ctrl+Enter to log</span></div></fieldset></form></div></div>' +
    '</aside><section class="nx-cl-feed" aria-label="Calls"><div class="nx-cltools"><div class="nx-seg" id="clTabs" role="group" aria-label="Show">' + [['wait', 'Waiting'], ['mine', 'Mine'], ['all', 'All']].map(([v, l]) => '<button type="button" data-t="' + v + '" aria-pressed="' + (CL.tab === v) + '">' + l + ' <span class="nx-count">' + c[v] + '</span></button>').join('') + '</div><span class="nx-grow"></span>' +
    '<button class="nx-btn sm" id="clToday" type="button" aria-pressed="' + CL.today + '">Today</button><input class="nx-in sm nx-cldate" id="clDate" type="date" aria-label="Show one day" value="' + esc(CL.date) + '">' +
    '<input class="nx-in sm nx-clsearch" id="clSearch" type="search" placeholder="Search name, number, reason" aria-label="Search calls" value="' + esc(CL.q) + '"><button class="nx-btn sm" id="clRefresh" type="button" aria-label="Refresh">' + ico('refresh') + '</button></div>' +
    '<div class="nx-clsum" id="clSum" aria-live="polite"></div><div id="clTable"></div></section></div></div>';
});


/* ---------- Contacts: the shared address book from the Nexus Call Log, copied into Yatra ----------
   Same `contacts` table Nexus uses, so a contact saved in either place shows in both. Nexus keeps its own copy of this dialog for now.
   Details on the left (list, then the details form), that contact's calls on the right.
   Calls for a contact are the ones linked to it plus any logged from either of its two numbers.
   Only admins delete a contact; deleting one first unlinks its calls (the calls stay in the log). Errors show inline in the dialog. */
const ADB = { rows: null, q: '', sel: null, isNew: false, calls: null, tok: 0, m: null };
const ADB_SHOW = 100, ADB_TYPES = ['student', 'agent', 'other'];
async function adbLoad(force) {
  if (ADB.rows && !force) return ADB.rows;
  ADB.rows = await selAll('contacts', 'select=*&order=name.asc');
  return ADB.rows;
}
const adbInit = n => String(n || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0] || '').join('').toUpperCase() || '?';
const adbPhone = e => callPhoneFmt(e) || e || '';
function adbMatch(c, q) {
  const t = q.trim().toLowerCase(); if (!t) return true;
  const d = t.replace(/\D/g, '');
  return String(c.name || '').toLowerCase().includes(t) || String(c.email || '').toLowerCase().includes(t) ||
    (d.length >= 3 && [c.phone_primary, c.phone_secondary].some(p => String(p || '').replace(/\D/g, '').includes(d)));
}
async function adbOpen() {
  ADB.q = ''; ADB.sel = null; ADB.isNew = false; ADB.calls = null; ADB.rows = null;
  const m = ADB.m = openModal({ title: 'Contacts', wide: true, footer: false, noFocus: true, onClose() { ADB.m = null; ADB.tok++; },
    body: '<div class="adb"><section class="adb-l" id="adbL" aria-label="Contacts"></section><section class="adb-r" id="adbR" aria-label="Calls" aria-live="polite"></section></div>' });
  m.el.querySelector('.modal').classList.add('adb-modal');
  $('#adbL', m.el).innerHTML = '<div class="nx-muted" style="padding:8px 0">Loading contacts…</div>';
  adbRight();
  try { await adbLoad(true); } catch (e) { if (ADB.m === m) $('#adbL', m.el).innerHTML = '<div class="nx-err" role="alert">' + esc(e.message || 'Could not load contacts.') + '</div>'; return; }
  if (ADB.m === m) adbLeft();
}
/* left: the list, or the details form for one contact */
function adbLeft() {
  const m = ADB.m; if (!m) return;
  const L = $('#adbL', m.el);
  if (ADB.sel || ADB.isNew) return adbForm(L);
  const all = ADB.rows || [];
  L.innerHTML = '<div class="adb-tools"><input class="nx-in" id="adbQ" type="search" autocomplete="off" placeholder="Search name, number or email" aria-label="Search contacts" value="' + esc(ADB.q) + '">' +
    '<button type="button" class="nx-btn primary" id="adbNew">' + ico('plus') + 'New contact</button></div><div id="adbList" class="adb-list"></div>';
  $('#adbNew', L).onclick = () => { ADB.sel = null; ADB.isNew = true; ADB.calls = null; adbLeft(); adbRight(); };
  const paint = () => {
    const h = all.filter(c => adbMatch(c, ADB.q)), sh = h.slice(0, ADB_SHOW), box = $('#adbList', L);
    box.innerHTML = !h.length ? empty(ADB.q.trim() ? 'No contacts match' : 'No contacts yet', ADB.q.trim() ? 'Try a different name or number.' : 'Add one, or they build up as calls are logged.') :
      sh.map(c => '<button type="button" class="adb-row" data-id="' + esc(c.id) + '"><span class="adb-ava" aria-hidden="true">' + esc(adbInit(c.name)) + '</span><span class="adb-main"><b>' + esc(c.name) + '</b>' +
        '<span>' + esc(adbPhone(c.phone_primary) || 'No number') + (c.email ? ' · ' + esc(c.email) : '') + '</span></span>' + (c.type ? '<span class="adb-type">' + esc(c.type) + '</span>' : '') + '</button>').join('') +
      (h.length > sh.length ? '<div class="nx-muted adb-more">Showing ' + sh.length + ' of ' + h.length + '. Search to narrow the list.</div>' : '');
    $$('.adb-row', box).forEach(b => b.onclick = () => { ADB.sel = all.find(c => c.id === b.dataset.id) || null; ADB.isNew = false; adbLeft(); adbRight(); });
  };
  $('#adbQ', L).oninput = e => { ADB.q = e.target.value; paint(); };
  paint();
}
function adbForm(L) {
  const c = ADB.sel, isEdit = !!c, v = k => esc(c && c[k] != null ? c[k] : '');
  const lk = ME.admin;
  L.innerHTML = '<div class="adb-back"><button type="button" class="nx-btn sm quiet" id="adbBack">' + ico('chev') + 'All contacts</button></div>' +
    '<h4 class="adb-h">' + (isEdit ? 'Contact details' : 'New contact') + '</h4>' +
    '<div class="nx-form adb-form">' +
    '<div class="full"><label class="nx-lbl" for="adbName">Name *</label><input class="nx-in" id="adbName" autocomplete="off" value="' + v('name') + '"></div>' +
    '<div><label class="nx-lbl" for="adbType">Type</label><select class="nx-sel" id="adbType"><option value="">None</option>' + ADB_TYPES.map(t => '<option value="' + t + '"' + (c && c.type === t ? ' selected' : '') + '>' + t[0].toUpperCase() + t.slice(1) + '</option>').join('') + '</select></div>' +
    '<div><label class="nx-lbl" for="adbP1">Phone</label><input class="nx-in" id="adbP1" type="tel" inputmode="tel" autocomplete="off" placeholder="0412 345 678" value="' + esc(c ? callLocal(c.phone_primary) : '') + '"></div>' +
    '<div><label class="nx-lbl" for="adbP2">Second phone</label><input class="nx-in" id="adbP2" type="tel" inputmode="tel" autocomplete="off" placeholder="Optional" value="' + esc(c ? callLocal(c.phone_secondary) : '') + '"></div>' +
    '<div><label class="nx-lbl" for="adbEmail">Email</label><input class="nx-in" id="adbEmail" type="email" autocomplete="off" placeholder="Optional" value="' + v('email') + '"></div>' +
    '<div class="full"><label class="nx-lbl" for="adbNotes">Notes</label><textarea class="nx-ta" id="adbNotes" rows="2">' + v('notes') + '</textarea></div></div>' +
    '<div class="nx-btnrow adb-act"><button type="button" class="nx-btn primary" id="adbSave">' + (isEdit ? 'Save changes' : 'Create contact') + '</button><button type="button" class="nx-btn" id="adbCancel">Cancel</button><span class="nx-grow"></span>' +
    (isEdit ? '<button type="button" class="nx-btn quiet' + lockCls(lk) + '" id="adbDel"' + lockIf(lk, LOCK.admin) + ' aria-label="' + lockLabel(lk, 'Delete this contact', LOCK.admin) + '">' + lockIco(lk, 'trash') + 'Delete</button>' : '') + '</div>';
  const back = () => { ADB.sel = null; ADB.isNew = false; ADB.calls = null; adbLeft(); adbRight(); };
  $('#adbBack', L).onclick = back; $('#adbCancel', L).onclick = back;
  $('#adbSave', L).onclick = () => adbSave(L);
  const d = $('#adbDel', L); if (d) d.onclick = () => adbDelete();
  setTimeout(() => { const n = $('#adbName', L); if (n && !isEdit) n.focus(); }, 30);
}
async function adbSave(L) {
  const m = ADB.m, btn = $('#adbSave', L), c = ADB.sel;
  clearErr(m);
  btn.disabled = true; btn.classList.add('busy');
  try {
    const val = id => ($('#' + id, L).value || '').trim();
    const name = val('adbName'); if (!name) throw fieldError('#adbName', 'Enter a name.');
    /* a number must be an Australian one, unless it is exactly what is already saved (older contacts may hold other numbers) */
    const phone = (id, was) => { const t = val(id); if (!t) return null; if (c && was && (t === was || t === callLocal(was))) return was; const e = callE164(t); if (!e) throw fieldError('#' + id, 'Enter an Australian number like 0412 345 678.'); return e; };
    const p1 = phone('adbP1', c && c.phone_primary), p2 = phone('adbP2', c && c.phone_secondary);
    const email = val('adbEmail'); if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw fieldError('#adbEmail', 'That email does not look right.');
    const row = { name, type: $('#adbType', L).value || null, phone_primary: p1, phone_secondary: p2, email: email || null, notes: val('adbNotes') || null, updated_at: new Date().toISOString() };
    if (p1) {
      const dup = (ADB.rows || []).find(x => x.phone_primary === p1 && (!c || x.id !== c.id));
      if (dup && !(await confirmBox('Possible duplicate', 'Another contact already has this number: ' + dup.name + '. Save anyway?', 'Save anyway'))) return;
    }
    let saved;
    if (c) saved = await upd('contacts', 'id=eq.' + encodeURIComponent(c.id), row);
    else { row.created_by = ME.name; saved = await ins('contacts', row); }
    await adbLoad(true);
    ADB.sel = (ADB.rows || []).find(x => saved && x.id === saved.id) || saved || null; ADB.isNew = false;
    if (ADB.m === m) { adbLeft(); adbRight(); }
    toast(c ? 'Contact updated' : 'Contact created');
  } catch (e) { if (ADB.m === m) showErr(m, e); }
  finally { btn.disabled = false; btn.classList.remove('busy'); }
}
async function adbDelete() {
  const m = ADB.m, c = ADB.sel; if (!m || !c) return;
  clearErr(m);
  if (!ME.admin) return showErr(m, new Error(LOCK.admin));
  if (!(await confirmBox('Delete contact “' + c.name + '”?', 'Calls already linked to them stay in the log but lose the link.', 'Delete', true))) return;
  try {
    await api('call_log?contact_id=eq.' + encodeURIComponent(c.id), { method: 'PATCH', body: { contact_id: null } });
    await del('contacts', 'id=eq.' + encodeURIComponent(c.id));
    undoBad();   /* the calls were unlinked too, which Undo cannot put back */
    await adbLoad(true);
    ADB.sel = null; ADB.isNew = false; ADB.calls = null;
    if (ADB.m === m) { adbLeft(); adbRight(); }
    toast('Contact deleted');
  } catch (e) { if (ADB.m === m) showErr(m, e); }
}
/* right: that contact's calls */
async function adbRight() {
  const m = ADB.m; if (!m) return;
  const R = $('#adbR', m.el), c = ADB.sel, tok = ++ADB.tok;
  if (!c) { R.innerHTML = empty(ADB.isNew ? 'Calls show here' : 'Pick a contact', ADB.isNew ? 'Once the contact is saved with a number, its calls show here.' : 'Open a contact on the left to see its calls.'); return; }
  R.innerHTML = '<h4 class="adb-h">Calls</h4><div class="nx-muted">Loading calls…</div>';
  const nums = [c.phone_primary, c.phone_secondary].filter(Boolean);
  const or = ['contact_id.eq.' + c.id].concat(nums.map(n => 'phone_e164.eq.' + n)).join(',');
  let rows;
  try { rows = await sel('call_log', 'select=id,created_at,direction,reason,note,logged_by,resolved_at,resolved_by,phone_e164&deleted_at=is.null&or=(' + encodeURIComponent(or) + ')&order=created_at.desc&limit=50'); }
  catch (e) { if (tok === ADB.tok && ADB.m === m) R.innerHTML = '<h4 class="adb-h">Calls</h4><div class="nx-err" role="alert">' + esc(e.message || 'Could not load calls.') + '</div>'; return; }
  if (tok !== ADB.tok || ADB.m !== m) return;
  R.innerHTML = '<h4 class="adb-h">Calls <span class="nx-muted">' + rows.length + (rows.length === 50 ? ' (latest)' : '') + '</span></h4>' + (!rows.length ? empty('No calls yet', 'Nothing has been logged for this contact or its numbers.') :
    '<ul class="adb-calls">' + rows.map(r =>
      '<li><div class="adb-call-top"><span class="nx-dirtag">' + (r.direction === 'out' ? 'Out' : 'In') + '</span><b>' + esc(fmtDT(r.created_at)) + '</b><span class="nx-grow"></span>' +
      (r.resolved_at ? '<span class="nx-muted">Done · ' + esc(r.resolved_by || '') + '</span>' : '<span class="nx-pill warn">Waiting</span>') + '</div>' +
      '<div class="adb-call-why">' + esc(r.reason || '') + '</div>' + (r.note ? '<div class="nx-muted adb-call-note">' + esc(r.note) + '</div>' : '') +
      '<div class="nx-muted">Logged by ' + esc(r.logged_by || '–') + '</div></li>').join('') + '</ul>');
}
