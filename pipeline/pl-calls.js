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
const callDay = r => new Date(r.created_at).toLocaleDateString('en-CA', { timeZone: TZ });
/* the calls this person's scope shows (their team, or everyone); the tabs, date and search then narrow these */
function callScoped() {
  const my = callMyTeam().toLowerCase();
  return CL.rows.filter(r => !(CL.scope === 'team' && my && String(r.for_team || r.team || '').toLowerCase() !== my));
}
function callVisible() {
  const q = CL.q.trim().toLowerCase();
  return callScoped().filter(r => {
    if (CL.tab === 'wait' && r.resolved_at) return false;
    if (CL.tab === 'mine' && r.logged_by !== ME.name) return false;
    if (CL.today && callDay(r) !== sydToday()) return false;
    if (CL.date && callDay(r) !== CL.date) return false;
    if (q && ![r.caller_name, callName(r), r.for_other ? callStudentName(r) : '', r.phone_e164, callLocal(r.phone_e164), r.reason, r.note, r.logged_by, r.for_team].join(' ').toLowerCase().includes(q)) return false;
    return true;
  });
}
function callCanEdit(r) { return r.logged_by === ME.name && Date.now() - new Date(r.created_at).getTime() < CL_EDIT_MIN * 60000; }
/* Archive: admins any time; staff only their own call, in the same first minutes as Edit. After that the button goes away
   (the database enforces the same rule). Archived calls leave the log, the person's Activity and the number's history. */
function callCanArchive(r) { return !!ME.admin || callCanEdit(r); }

/* the Call Log feed: one card per call, grouped by day, newest first */
function callTable() {
  const rows = callVisible();
  if (!rows.length) return empty(CL.tab === 'wait' ? 'Nobody is waiting for a call back' : 'No calls to show', 'Change the tabs, date or search above to see more. Calls from the last ' + CL_DAYS + ' days are loaded.');
  const dayFmt = new Intl.DateTimeFormat('en-AU', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' });
  let last = '';
  return '<div class="nx-cfeed">' + rows.map(r => {
    const day = callDay(r), head = day !== last ? '<h2 class="nx-cday"><span>' + esc(dayFmt.format(new Date(r.created_at))) + '</span></h2>' : '';
    last = day;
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
    return head + '<article class="nx-ccard' + (r.resolved_at ? '' : ' is-wait') + '"><div class="nx-cava" aria-hidden="true">' + esc(adbInit(nm)) + '</div><div class="nx-cmain">' +
      '<div class="nx-chead"><b>' + who + '</b>' + (r.resolved_at ? '<span class="nx-pill ok">Handled</span>' : '<span class="nx-pill warn">Waiting</span>') + (asTyped ? '<span class="nx-muted">logged as ' + esc(asTyped) + '</span>' : '') + '</div>' +
      '<div class="nx-cmeta"><span class="nx-dirtag">' + (r.direction === 'out' ? 'Out' : 'In') + '</span><span class="nx-cphone">' + esc(callPhoneFmt(r.phone_e164) || 'No number') + (callOffRecord(r) ? ' · not on their record' : '') + '</span>' +
      (r.reason ? '<span class="nx-creason">' + esc(r.reason) + '</span>' : '') +
      '<span class="nx-muted">' + esc(r.logged_by || '–') + ' · ' + esc(r.for_team || r.team || '–') + ' · ' + esc(fmtDT(r.created_at)) + (r.resolved_at ? ' · Done by ' + esc(r.resolved_by || '') : '') + '</span></div>' +
      (r.note ? '<div class="nx-cnote">' + esc(r.note) + '</div>' : '') + (r.plc_offered ? '<div class="nx-cnote">PLC offered' + (r.plc_remarks ? ': ' + esc(r.plc_remarks) : '') + '</div>' : '') +
      '</div><div class="nx-cacts">' + acts.join('') + '</div></article>';
  }).join('') + '</div>';
}
function callCounts() {
  const sc = callScoped(), today = sydToday();
  return { today: sc.filter(r => callDay(r) === today).length, wait: sc.filter(r => !r.resolved_at).length, mine: sc.filter(r => r.logged_by === ME.name).length, all: sc.length };
}

route(/^\/calls$/, async () => {
  await loadMe();
  const two = await ctReady();
  const teams = await callTeams();
  CL.gate = await callGate();
  let loadErr = null;
  try { await callLoad(); } catch (e) { CL.rows = []; if (e.message !== 'session') loadErr = e; }
  afterRender(() => {
    if (loadErr) showError(loadErr);
    const root = $('#clPage'); if (!root) return;
    const f = $('#clForm', root), phone = $('#clPhone'), name = $('#clName'), email = $('#clEmail'), reason = $('#clReason'), note = $('#clNote');
    const forTeam = $('#clFor'), plcBox = $('#clPlc'), notStu = $('#clNotStu'), save = $('#clSave'), cnt = $('#clWords');
    const forBox = $('#clOther');   /* only there once the database has the column */
    let forStu = null;
    const forSomeone = () => !!(forBox && forBox.checked);
    const lk = identityLookup({ el: f }, { ids: { phone: 'clPhone', name: 'clName', email: 'clEmail' }, off: forSomeone, newMsg: 'Not in Yatra yet. Logging this will start an unfinished lead flagged to you.' });
    const stuErr = msg => {
      const box = $('#clStuErr'); if (!box) return;
      box.textContent = msg || ''; box.hidden = !msg;
    };
    /* a submit error: shown under the Log call button (inline) and in a dialog (modal). Cleared on each new try. */
    const clErr = msg => { const b = $('#clErr', root); if (b) { b.textContent = msg || ''; b.hidden = !msg; } };
    const stuPaint = () => {
      if (!forBox) return;
      const on = forSomeone();
      $('#clStuRow').hidden = !on;
      email.closest('div').hidden = on;   /* the student is chosen by hand, so the caller's email is not used */
      if (on) notStu.checked = false;
      notStu.disabled = on;
      $('#clStuName').textContent = forStu ? fullName(forStu) + (forStu.phone ? ' · ' + fmtPhone(forStu.phone) : '') : 'No student chosen.';
      $('#clStuPick').textContent = forStu ? 'Change student' : 'Choose student';
    };
    if (forBox) {
      forBox.addEventListener('change', () => { forStu = null; stuErr(''); lk.clear(); if (forSomeone()) email.value = ''; stuPaint(); sync(); if (!forSomeone()) phone.dispatchEvent(new Event('input')); });
      /* picking the student never touches the typed caller name or number */
      $('#clStuPick').onclick = () => pickStudent('Who is the call about?', s => { forStu = s; stuErr(''); stuPaint(); });
    }
    const sync = () => {
      const plc = callIsPlc(forTeam.value);
      plcBox.hidden = !plc;
      $('#clPhoneReq').textContent = plc ? '' : ' *';
      f.classList.toggle('nostu', notStu.checked);
      const n = callWords(reason.value).length;
      cnt.textContent = n + ' of ' + CL_MAX_WORDS + ' words' + (n > CL_MAX_WORDS ? '. The rest goes into the note.' : '');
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
    const reloadTable = async () => { try { await callLoad(); } catch (e) { toast(e.message, true); } paint(); };
    const paint = () => {
      const c = callCounts();
      $$('#clTabs button').forEach(b => { b.setAttribute('aria-pressed', String(b.dataset.t === CL.tab)); const n = $('.nx-count', b); if (n) n.textContent = c[b.dataset.t]; });
      $$('#clScopeSeg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.s === CL.scope)));
      $$('[data-stat]').forEach(e => { e.textContent = c[e.dataset.stat]; });
      const td = $('#clToday'); if (td) td.setAttribute('aria-pressed', String(CL.today));
      $('#clTable').innerHTML = callTable();
      bindRows();
    };
    const bindRows = () => {
      $$('[data-cr]').forEach(b => b.onclick = () => relog(CL.rows.find(r => String(r.id) === b.dataset.cr)));
      $$('[data-cb]').forEach(b => b.onclick = () => calledBack(CL.rows.find(r => String(r.id) === b.dataset.cb)));
      $$('[data-ce]').forEach(b => b.onclick = () => editCall(CL.rows.find(r => String(r.id) === b.dataset.ce)));
      $$('[data-cd]').forEach(b => b.onclick = () => deleteCall(CL.rows.find(r => String(r.id) === b.dataset.cd)));
      $$('[data-cl]').forEach(b => b.onclick = () => linkCall(CL.rows.find(r => String(r.id) === b.dataset.cl)));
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
        if (other && !forStu) { stuErr('Choose the student this call is about.'); showError('Choose the student this call is about.'); $('#clStuPick').focus(); return; }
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
        f.reset(); lk.clear(); forStu = null; stuErr(''); stuPaint(); sync(); archFlag();
        await reloadTable();
      } catch (err) { const msg = err.message || 'Could not log the call.'; clErr(msg); showError(msg); }
      finally { save.disabled = !(CL.gate && CL.gate.ok); save.classList.remove('busy'); }
    };

    $$('#clTabs button').forEach(b => b.onclick = () => { CL.tab = b.dataset.t; paint(); });
    $$('#clScopeSeg button').forEach(b => b.onclick = () => { CL.scope = b.dataset.s; paint(); });
    $('#clSearch').oninput = e => { CL.q = e.target.value; paint(); };
    $('#clToday').onclick = () => { CL.today = !CL.today; if (CL.today) { CL.date = ''; $('#clDate').value = ''; } paint(); };
    $('#clDate').onchange = e => { CL.date = e.target.value; if (CL.date) CL.today = false; paint(); };
    $('#clRefresh').onclick = reloadTable;
    $('#clContacts').onclick = adbOpen;
    stuPaint();
    paint();
  });

  const c = callCounts(), g = CL.gate || { ok: true }, my = callMyTeam();
  const teamOpts = ['<option value=""' + (my ? '' : ' selected') + '>Not sure</option>'].concat(teams.map(t => '<option' + (t.toLowerCase() === my.toLowerCase() ? ' selected' : '') + '>' + esc(t) + '</option>')).join('');
  const scopeBtn = (v, l) => '<button type="button" data-s="' + v + '" aria-pressed="' + (CL.scope === v) + '">' + l + '</button>';
  return '<div id="clPage" class="nx-cl"><div class="nx-card nx-pagehead nx-clbar"><div class="nx-objico">' + ico('phone') + '</div><div><div class="nx-eyebrow">Staff</div><h1 class="nx-title">Call Log</h1></div>' +
    '<div class="nx-clstats"><span><b data-stat="today">' + c.today + '</b> today</span><span class="warn"><b data-stat="wait">' + c.wait + '</b> waiting</span><span><b data-stat="mine">' + c.mine + '</b> mine</span></div><div class="nx-grow"></div>' +
    '<div class="nx-seg" id="clScopeSeg" role="group" aria-label="Whose calls">' + scopeBtn('team', my ? esc(my) : 'My team') + scopeBtn('all', 'Everyone') + '</div>' +
    '<button class="nx-btn" id="clContacts" type="button">' + ico('users') + 'Contacts</button></div>' +
    '<div class="nx-cl-body"><aside class="nx-cl-form">' +
    '<div class="nx-card"><div class="nx-card-h"><div><h3>New call</h3><div class="nx-muted">Someone already in Yatra gets the call on their Activity. A new number starts an unfinished lead flagged to you.</div></div></div><div class="nx-card-b">' +
    '<div class="nx-note nx-calllock" id="clLock"' + (g.ok ? ' hidden' : '') + ' role="status">' + esc(g.ok ? '' : g.why) + '</div>' +
    '<form id="clForm" class="nx-callform" novalidate><fieldset class="nx-fs" ' + (g.ok ? '' : 'disabled') + '><div class="nx-form">' +
    (two ? '<div class="full"><label class="nx-check"><input type="checkbox" id="clOther"> Calling for someone else</label><div id="clStuRow" hidden style="margin-top:8px"><div class="nx-help" style="margin:0 0 6px">Type the caller’s own name and number below. The call goes on the student’s record.</div><div class="nx-btnrow"><button type="button" class="nx-btn sm" id="clStuPick" aria-describedby="clStuName clStuErr">Choose student</button><span id="clStuName" aria-live="polite">No student chosen.</span></div><div class="nx-ferr" id="clStuErr" role="alert" hidden></div></div></div>' : '') +
    '<div><label class="nx-lbl" for="clName">Caller name *</label><input class="nx-in" id="clName" autocomplete="off"></div>' +
    '<div><label class="nx-lbl" for="clPhone">Phone<span id="clPhoneReq"> *</span></label><input class="nx-in" id="clPhone" type="tel" inputmode="tel" autocomplete="off" placeholder="0412 345 678"><div class="nx-help nx-callarch" id="clArch" role="note" hidden></div></div>' +
    '<div><label class="nx-lbl" for="clEmail">Email</label><input class="nx-in" id="clEmail" type="email" autocomplete="off" placeholder="Optional"></div>' +
    '<div class="full">' + idBoxHtml('') + '</div>' +
    '<div><label class="nx-lbl" id="clDirLbl">Direction</label><div class="nx-seg nx-cl-dir" id="clDirSeg" role="group" aria-labelledby="clDirLbl"><button type="button" data-d="in" aria-pressed="true">Incoming</button><button type="button" data-d="out" aria-pressed="false">Outgoing</button></div><select id="clDir" hidden aria-hidden="true" tabindex="-1"><option value="in">Incoming</option><option value="out">Outgoing</option></select></div>' +
    '<div class="full"><label class="nx-lbl" for="clReason">Reason *</label><input class="nx-in" id="clReason" autocomplete="off" placeholder="Wants to book first aid class"><div class="nx-help" id="clWords" aria-live="polite"></div></div>' +
    '<div><label class="nx-lbl" for="clFor">For team</label><select class="nx-sel" id="clFor">' + teamOpts + '</select></div>' +
    '<div><label class="nx-lbl" for="clNote">Note</label><input class="nx-in" id="clNote" autocomplete="off" placeholder="Optional"></div>' +
    '<div class="full" id="clPlc" hidden><div class="nx-form"><div><label class="nx-check"><input type="checkbox" id="clPlcOffered"> PLC offered</label></div><div><label class="nx-lbl" for="clPlcRemarks">PLC remarks</label><input class="nx-in" id="clPlcRemarks"></div></div></div>' +
    '<div class="full nx-callchecks"><label class="nx-check"><input type="checkbox" id="clCb"> Needs a call back</label><label class="nx-check"><input type="checkbox" id="clNotStu"> Not a student (agent, facility or other). Do not start a lead.</label></div>' +
    '</div><div class="nx-err" id="clErr" role="alert" hidden></div><div class="nx-btnrow" style="margin-top:14px"><button class="nx-btn primary" id="clSave" type="submit"' + (g.ok ? '' : ' disabled') + '>' + ico('phone') + 'Log call</button></div></fieldset></form></div></div>' +
    '</aside><section class="nx-cl-feed" aria-label="Calls"><div class="nx-cltools"><div class="nx-seg" id="clTabs" role="group" aria-label="Show">' + [['wait', 'Waiting'], ['mine', 'Mine'], ['all', 'All']].map(([v, l]) => '<button type="button" data-t="' + v + '" aria-pressed="' + (CL.tab === v) + '">' + l + ' <span class="nx-count">' + c[v] + '</span></button>').join('') + '</div><span class="nx-grow"></span>' +
    '<button class="nx-btn sm" id="clToday" type="button" aria-pressed="' + CL.today + '">Today</button><input class="nx-in sm nx-cldate" id="clDate" type="date" aria-label="Show one day" value="' + esc(CL.date) + '">' +
    '<input class="nx-in sm nx-clsearch" id="clSearch" type="search" placeholder="Search name, number, reason" aria-label="Search calls" value="' + esc(CL.q) + '"><button class="nx-btn sm" id="clRefresh" type="button" aria-label="Refresh">' + ico('refresh') + '</button></div>' +
    '<div id="clTable"></div></section></div></div>';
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
