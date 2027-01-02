'use strict';
/* pl-students.js · Yatra · Overview, Leads / Students / Search lists, the student record.
   One of the Yatra files loaded by nex.html (list and order: PL_FILES in the loader). All of them share one global scope. */
/* =========================================================
   Overview, Students list, Student record
   ========================================================= */
const PATH = ['checklist_sent', 'docs_completed', 'processed', 'placement', 'certificate_issued'];

/* ---------- Overview ---------- */
route(/^\/$/, async () => {
  const today = sydToday();
  const vq = payVoidQ(await payVoidReady().catch(() => false));   /* voided payments never count in the lists below once the column exists */
  const tOn = !!(canDecideTransfer() && await payTransferReady().catch(() => false));   /* admins see the transfers waiting for a check, once payment-transfer-*.sql is in */
  const [nStu, nLead, nOpenEnr, nQueue, nUnm, nDue, sessions, pmRows, psRows, nVer, nCash, nFu, nReady, nAuto, nCm, nTr] = await Promise.all([
    countKind('student'),
    countKind('lead'),
    count('nex_enrolments', 'deleted_at=is.null&stage=not.in.(certificate_issued,not_interested)'),
    payQueueCount('ready'),   /* the same count as Payments > Drafts > Ready to Process (confirmed payments only) */
    count('nex_payments', 'student_id=is.null' + vq),
    count('nex_tasks', 'status=neq.done&due_on=lte.' + today + '&assigned_to=eq.' + encodeURIComponent(ME.name)),
    sel('nex_class_sessions', 'select=*&kind=neq.renewal&class_date=gte.' + today + '&order=class_date&limit=4'),
    placementMailLoad().catch(() => null),   /* null: could not be read, which the box says */
    psMailLoad().catch(() => null),   /* Placement status: Sydney ready to send, outside Sydney reached the minimum (empty until the SQL has been run) */
    canVerify() ? count('nex_payments', 'verify_status=eq.pending_verification' + vq) : 0,
    ME.admin ? count('nex_payments', 'handover_status=eq.awaiting' + vq) : 0,
    leadFuCount('due').catch(() => 0),
    count('nex_placement_queue', 'has_placement=eq.false&hold=eq.false&placement_docs_missing=eq.0&stage=not.in.(' + PP_ENDED + ')', 'enrolment_id').catch(() => 0),
    canVerify() ? payReady().then(ok => ok ? count('nex_payments', PAY_AUTO_Q + vq) : 0).catch(() => 0) : 0,   /* payments a hub admin added, waiting for Accounts (0 until payments-routing-1-schema.sql has been run) */
    cashMailCount(),   /* cash receipt emails nobody has sent yet; null when the list is not there */
    tOn ? payTransferCount().catch(() => 0) : 0   /* moves of a payment to another student that wait for me, an admin (not my own requests) */
  ]);
  let counts = {};
  if (sessions.length) {
    const bk = await sel('nex_class_bookings', 'select=session_id&session_id=in.' + inList(sessions.map(s => s.id)));
    bk.forEach(b => counts[b.session_id] = (counts[b.session_id] || 0) + 1);
  }
  const forTeams = (...t) => ME.admin || !String(ME.team || '').trim() || teamIs(...t);   /* Needs attention shows each person only what their team works on; admins (and anyone with no team set) see everything */
  const att = (href, n, label, sub, tone) => '<a class="nx-att' + (n ? '' : ' zero') + '" href="' + href + '"><span class="nx-big n ' + (n ? tone : '') + '">' + (n ? Number(n).toLocaleString('en-AU') : ico('check')) + '</span><span class="t"><b>' + label + '</b><small>' + (n ? sub : 'All clear') + '</small></span>' + ico('next') + '</a>';
  const first = (ME.name || '').split(' ')[0] || 'Overview';
  let tipsGone = false; try { tipsGone = localStorage.getItem('nex_tips_v1') === '1'; } catch (e) {}
  const tips = tipsGone ? '' : '<div class="nx-card nx-tips"><div class="nx-card-h"><h3>Finding your way around</h3><button class="nx-btn quiet sm" id="tipsHide">Hide this</button></div><ul class="nx-tiplist"><li><b>Search from anywhere.</b> Type a name, email or phone number in the bar at the top.</li><li><b>Everything about a person is on their page.</b> Enrolments, payments, bookings, placement and follow-ups, with a history of every change.</li><li><b>Book First Aid seats from First Aid.</b> Pick the day, press a free seat, and the flags show what is still outstanding.</li><li><b>Leads become students at $200.</b> New people start under Leads and move to Students once their payments reach $200.</li></ul></div>';
  afterRender(() => bindPlacementMail(pmRows));
  const psShow = psDedupe(psRows, pmRows);   /* a student on the older Placement plan box is not listed twice */
  afterRender(() => bindPsMail(psShow));
  afterRender(() => { const r = $('#attReady'); if (r) r.addEventListener('click', () => { PL.tab = 'ready'; PL.page = 0; PL.status = ''; }); });
  afterRender(() => { const h = $('#tipsHide'); if (h) h.onclick = () => { try { localStorage.setItem('nex_tips_v1', '1'); } catch (e) {} const c = h.closest('.nx-tips'); if (c) c.remove(); }; });
  return pageHead('home', nStu.toLocaleString('en-AU') + (nStu === 1 ? ' student' : ' students') + ' and ' + nLead.toLocaleString('en-AU') + (nLead === 1 ? ' lead' : ' leads'), 'Welcome back, ' + first, '<a class="nx-btn primary" href="#/leads?new=1" data-w>' + ico('plus') + 'New lead</a>') +
    tips + placementMailCard(pmRows) + psMailCard(psShow) + '<div class="nx-two"><div class="nx-stack"><div class="nx-card"><div class="nx-card-h"><h3>Needs attention</h3></div><div class="nx-attlist">' +
    att('#/tasks', nDue, 'My tasks due', 'today or overdue', 'bad') +
    (forTeams('Enrolment') ? att('#/leads?fu=due', nFu, 'Lead follow-ups due', '1st, 2nd or 3rd, today or overdue', 'bad') : '') +
    (forTeams('Accounts', 'Processing') ? att('#/payments?view=unmatched', nUnm, 'Unmatched payments', 'no student linked', 'warn') : '') +
    (forTeams('Processing', 'Accounts') ? att('#/payments?view=drafts&sub=ready', nQueue, 'Payments to process', 'marked Ready for Processing', 'accent') : '') +
    (canVerify() ? att('#/payments?view=verify', nVer, 'Bank payments to verify', 'waiting for Accounts', 'warn') : '') +
    (canVerify() && PAYX.auto ? att('#/payments?view=autoreview', nAuto, 'Payments added by non-Accounts to review', 'verified for a hub admin, waiting for you', 'warn') : '') +
    (ME.admin ? att('#/payments?view=cash', nCash, 'Cash receipts to check', 'handover waiting for an admin', 'warn') : '') +
    (nCm == null ? '' : att('#/cashemails', nCm, cashMailDue(nCm), 'the student has not been emailed yet', 'warn')) +
    (tOn ? att('#/payments?view=transfers', nTr, 'Payment transfers to check', 'moving a payment to another student, waiting for you', 'warn') : '') +
    (forTeams('Placement') ? att('#/placement', nReady, 'Ready to place', 'placement documents all received', 'accent').replace('<a class="nx-att', '<a id="attReady" class="nx-att') : '') +
    (forTeams('Enrolment', 'Processing', 'Accounts') ? att('#/students', nOpenEnr, 'Open enrolments', 'not yet issued or closed', 'accent') : '') + '</div></div></div>' +
    '<div class="nx-stack"><div class="nx-card"><div class="nx-card-h"><h3>Upcoming classes</h3><a href="#/firstaid">All classes</a></div>' +
    (sessions.length ? '<ul class="nx-list">' + sessions.map(s => { const d = fmtDay(s.class_date); const n = counts[s.id] || 0; const kind = s.kind === 'renewal' ? 'Renewal' : 'First Aid & CPR', tod = s.class_date === today; return '<li><span class="nx-qday' + (tod ? ' is-today' : '') + '" aria-hidden="true"><small>' + (tod ? 'Today' : d.wd) + '</small>' + d.dm + '</span><a href="#/firstaid/' + s.id + '"><b><span class="nx-qdt">' + d.wd + ' ' + d.dm + '</span><span class="nx-qkind" aria-hidden="true">' + kind + '</span></b><small><span class="nx-qdup">' + kind + (s.trainer ? ' · ' : '') + '</span>' + (s.trainer ? esc(s.trainer) : '') + '</small></a><span class="nx-qfill" aria-hidden="true"><i class="' + (n >= s.seats ? 'bad' : n >= s.seats - 5 ? 'warn' : '') + '" style="width:' + (s.seats ? Math.min(100, Math.round(n / s.seats * 100)) : 0) + '%"></i></span><span class="nx-pill ' + (n >= s.seats ? 'bad' : n >= s.seats - 5 ? 'warn' : 'accent') + '">' + n + ' / ' + s.seats + '</span></li>'; }).join('') + '</ul>' : empty('No classes scheduled', 'Add the next class day in First Aid.')) + '</div>' + teamActCard() + '</div>' +   /* team activity (pl-teamact.js): loads after the page is up */
    '</div>';
});

const AUD_NAMES = { nex_students: 'student', nex_student_details: 'student details', nex_enrolments: 'enrolment', nex_payments: 'payment', nex_payment_queue: 'payment queue', nex_refunds: 'refund', nex_class_sessions: 'class', nex_placement_profile: 'placement profile', nex_class_bookings: 'booking', nex_placement_requests: 'placement request', nex_placement_doc_mail: 'placement documents email', nex_placements: 'placement', nex_facilities: 'facility', nex_blacklist: 'blacklist entry', nex_followups: 'follow-up', nex_tasks: 'task', nex_enrolment_docs: 'document record', nex_doc_problems: 'document problem', nex_welcome_mail: 'enrolment email', nex_batches: 'batch', nex_batch_facilities: 'batch facility', nex_trainers: 'trainer', nex_logbook_receipts: 'logbook receipt', nex_logbook_handouts: 'logbook handout', nex_mail_attachments: 'email attachment', nex_class_confirm_mail: 'class confirmation email' };
const SKIP_KEYS = new Set(['updated_at', 'created_at', 'created_by', 'id', 'updated_by']);
/* The Activity feed is read by staff, so it never shows a column name, an id or a code. Each change reads as "course: Cert III → Cert IV".
   An id that cannot be turned into a name is not shown; the line just says that the field changed. */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const AUD_LABEL = { avail_days: 'days they can do', confirmed: 'class confirmation', qualification_id: 'course', class_needed: 'class needed', other_college: 'doing the course at a different college', agent_id: 'agent', doc_type_id: 'document type', session_id: 'class', facility_id: 'facility', want_facility_id: 'wanted facility', batch_id: 'batch', batch_facility_id: 'batch facility', enrolment_id: 'enrolment', student_id: 'student', payment_id: 'payment', booking_id: 'booking', rescheduled_to: 'rescheduled to', rescheduled_from: 'rescheduled from', usi: 'USI', dob: 'date of birth', phone2: 'second phone', email2: 'second email', use_email2: 'use the second email', for_other: 'calling for someone else', student_no: 'student number', outside_sydney: 'outside Sydney', stage: 'status', queue_status: 'payment tag', processing_step: 'processing step', placement_status: 'placement status', course_type: 'course type', verify_status: 'verification', handover_status: 'handover', deleted_at: 'deleted on', archived_at: 'archived on', fee_note: 'fee note', pref_shifts: 'preferred shifts', english_check: 'English check', english_note: 'English note', english_by: 'English checked by', english_on: 'English checked on', is_others: 'others confirmed', geo_exact: 'exact location', form_url: 'form link', form_info: 'form answers', storage_path: 'file', size_bytes: 'file size', content_type: 'file type', to_email: 'email to', last_error: 'last error', quota_am: 'morning places', quota_pm: 'afternoon places', quota_night: 'night places', sent_qualification_id: 'logbook given', enrolled_qualification_id: 'enrolled course', qualification_mismatch: 'not the logbook given', sent_source: 'logbook checked against' };
const AUD_STATUS = { stage: 'enrolment', queue_status: 'payment_queue', processing_step: 'processing', placement_status: 'placement_queue', 'nex_placement_requests.status': 'placement', 'nex_placements.status': 'placement_stage', 'nex_class_bookings.status': 'booking' };
function audWords(t) { const x = String(t).replace(/_/g, ' ').trim(); return x ? x.charAt(0).toUpperCase() + x.slice(1) : x; }
/* on a logbook receipt the course is the logbook it is for, not an enrolment's course */
function audLabel(k, t) { if (t === 'nex_logbook_receipts' && k === 'qualification_id') return 'logbook received for'; return AUD_LABEL[k] || String(k).replace(/_id$/, '').replace(/_/g, ' '); }
function audRef(k, id, c, t) {
  c = c || {};
  if (k === 'sent_qualification_id' || k === 'enrolled_qualification_id' || (k === 'qualification_id' && t === 'nex_logbook_receipts')) return qualName(id) || 'a logbook';   /* a logbook whose course was deleted still reads as words */
  if (k === 'qualification_id') return qualName(id);
  if (k === 'agent_id') return agentName(id);
  if (k === 'doc_type_id') { const d = (REF.docTypes || []).find(x => x.id === id); return d ? d.name : ''; }
  if (k === 'enrolment_id') { const e = (c.enr || []).find(x => x.id === id); return e ? (qualName(e.qualification_id) || 'Enrolment') + (e.year ? ' · ' + e.year : '') : ''; }
  if (k === 'student_id') return c.s && c.s.id === id ? fullName(c.s) : '';
  if (k === 'facility_id' || k === 'want_facility_id') { const r = (c.reqs || []).concat(c.plcs || []).find(x => x.facility_id === id && x.nex_facilities); return r ? r.nex_facilities.name : ''; }
  return '';
}
/* one value in plain words; null means "this is a block of details, say it was updated" */
function audVal(t, k, v, c) {
  if ((v == null || v === '') && k === 'placement_status' && t === 'nex_enrolments') return 'Not decided';   /* a blank Placement status is shown as Not decided */
  if (v == null || v === '') return 'blank';
  if (k === 'confirmed' && t === 'nex_class_bookings') return v ? 'Replied yes' : 'Sent';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (Array.isArray(v)) return v.length ? v.map(audWords).join(', ') : 'blank';
  if (typeof v === 'object') return null;
  const s = String(v);
  if (k === 'class_needed') return classNeedLabel(s);
  if (k === 'avail_days') return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].filter((d, i) => s[i] === '1').join(', ') || 'none';
  if (UUID_RE.test(s)) return audRef(k, s, c, t);
  if (k === 'fee' || k === 'amount') return money(s);
  if (k === 'course_type') return s === 'full' ? 'Full course' : s === 'class_only' ? 'Class only' : audWords(s);
  if (k === 'sent_source') return s === 'handed_out' ? 'the logbook handed out' : s === 'enrolled' ? 'the enrolled course' : audWords(s);
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return fmtDT(s);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return fmtDate(s);
  if (/^\d{2}:\d{2}(:\d{2})?$/.test(s)) return s.slice(0, 5);
  const ctx = AUD_STATUS[t + '.' + k] || AUD_STATUS[k];
  if (ctx) return statusLabel(ctx, s);
  return /^[a-z0-9]+(_[a-z0-9]+)+$/.test(s) ? audWords(s) : s;
}
/* An enrolment's Placement status that changed in the same save as the Placement plan flag on one of the student's class bookings (same person, within 5 seconds, and the new status is what the flag
   stands for: Yes = plc_interested, No = confirmed_no_plc, Done = plc_done) is the Evershine class entry rule (database trigger nex_plc_sync_booking). The feed says so. Read from the audit rows
   already loaded (c.aud, the booking rows included); nothing is stored for it. Returns the flag word or ''.
   A staff member's own change to Yes must not read as a class entry: the "documents are back" trigger writes the booking's flag to yes in the same save. So an UPDATE of the flag only counts when the
   new status is not Yes (that trigger only fires for a change to Yes); a booking INSERT always counts. The cost: an Evershine flag update TO Yes is not labelled. */
const PLC_FLAG = { yes: ['Yes', 'plc_interested'], no: ['No', 'confirmed_no_plc'], done: ['Done', 'plc_done'] };
function plcClassEntry(a, c) {
  const t = Date.parse(a.changed_at); if (!t || !a.new_row) return '';
  const hit = ((c && c.aud) || []).find(x => x.table_name === 'nex_class_bookings' && x.new_row && (x.changed_by || null) === (a.changed_by || null) && Math.abs(Date.parse(x.changed_at) - t) <= 5000
    && (x.action === 'INSERT' || (x.action === 'UPDATE' && x.old_row && x.old_row.placement_plan !== x.new_row.placement_plan && a.new_row.placement_status !== 'plc_interested')) && (PLC_FLAG[x.new_row.placement_plan] || [])[1] === a.new_row.placement_status);
  return hit ? PLC_FLAG[hit.new_row.placement_plan][0] : '';
}
function diffHtml(a, c) {
  if (a.action !== 'UPDATE' || !a.old_row || !a.new_row) return '';
  const ch = Object.keys(a.new_row).filter(k => !SKIP_KEYS.has(k) && JSON.stringify(a.new_row[k]) !== JSON.stringify(a.old_row[k]));
  const rows = ch.slice(0, 6).map(k => {
    const o = audVal(a.table_name, k, a.old_row[k], c), n = audVal(a.table_name, k, a.new_row[k], c);
    if (o == null || n == null || o === '' || n === '') return '<div class="nx-diff">' + esc(audLabel(k, a.table_name)) + ' changed</div>';
    /* the one-off move of the value from the payment queue to the enrolment is done by the database: no staff name on the audit row and none in updated_by either */
    const moved = k === 'placement_status' && a.table_name === 'nex_enrolments' && a.old_row[k] == null && !a.changed_by && !a.old_row.updated_by && !a.new_row.updated_by ? ' <span class="nx-muted">(moved from the payment queue)</span>' : '';
    const entry = k === 'placement_status' && a.table_name === 'nex_enrolments' ? plcClassEntry(a, c) : '';
    return '<div class="nx-diff">' + esc(audLabel(k, a.table_name)) + ': <s>' + esc(o) + '</s> → <ins>' + esc(n) + '</ins>' + (entry ? ' <span class="nx-muted">(Evershine class entry: placement plan flag ' + esc(entry) + ')</span>' : moved) + '</div>';
  });
  if (ch.length > 6) rows.push('<div class="nx-diff">and ' + (ch.length - 6) + ' more changes</div>');
  return rows.join('');
}
/* Marking a document Received or Problem can remove its other row in the same save, so the history has two rows with one time. These find the partner, so the feed says it in one line.
   docGotWith: the received row made as a problem was removed. docGoneWith: the history row of the received document that went as a problem was marked. docFolded: true for that second row. */
const docSame = (o, p, t, u) => !!o && o.enrolment_id === p.enrolment_id && o.doc_type_id === p.doc_type_id && Math.abs(Date.parse(t) - Date.parse(u)) <= 1500;
function docGotWith(a, c) {
  return ((c && c.docs) || []).concat(((c && c.aud) || []).filter(x => x.table_name === 'nex_enrolment_docs' && x.action === 'DELETE').map(x => x.old_row)).find(d => docSame(d, a.old_row || {}, d && d.created_at, a.changed_at)) || null;
}
const docGoneWith = (a, c) => ((c && c.aud) || []).find(x => x.table_name === 'nex_enrolment_docs' && x.action === 'DELETE' && docSame(x.old_row, a.new_row || {}, x.changed_at, a.changed_at)) || null;
const docFolded = (a, c) => a.table_name === 'nex_enrolment_docs' && a.action === 'DELETE' && ((c && c.aud) || []).some(x => x.table_name === 'nex_doc_problems' && x.action === 'INSERT' && docSame(x.new_row, a.old_row || {}, x.changed_at, a.changed_at));
function docProblemItem(a, c) {
  const o = a.old_row || {}, n = a.new_row || {}, name = '<b>' + esc(lookupDocName(n.doc_type_id || o.doc_type_id)) + '</b>', note = t => '<div class="nx-diff">' + t + '</div>';
  let who = a.changed_by, words, dot = 'warn', ic = 'edit';
  if (a.action === 'INSERT') { const g = (docGoneWith(a, c) || {}).old_row; words = 'marked a problem with the document ' + name + (g && g.received_on ? ' (it was received on ' + esc(fmtDate(g.received_on)) + ')' : '') + note(esc(n.note)); }
  else if (a.action === 'UPDATE') { dot = 'info'; words = 'changed the problem note on the document ' + name + note('<s>' + esc(o.note) + '</s> → <ins>' + esc(n.note) + '</ins>'); }
  else { const d = docGotWith(a, c); if (d) { who = who || d.created_by; dot = ''; ic = 'check'; } else ic = 'x';
    words = (d ? 'marked the document ' + name + ' as received' : 'cleared the problem with the document ' + name + ' (now missing)') + note('The problem was: ' + esc(o.note)); }
  return '<li><span class="dot ' + dot + '">' + ico(ic) + '</span><div><b>' + esc(who || 'System (automatic)') + '</b> ' + words + '<time>' + fmtDT(a.changed_at) + '</time></div></li>';
}
function feedItem(a, c) {
  if (a.table_name === 'nex_doc_problems') return docProblemItem(a, c);
  if (a.table_name === 'nex_enrolment_docs' && a.action === 'DELETE') { const o = a.old_row || {};
    return '<li><span class="dot warn">' + ico('x') + '</span><div><b>' + esc(a.changed_by || 'System (automatic)') + '</b> ' + (DS.ready ? 'marked as missing' : 'unticked') + ' the document <b>' + esc(lookupDocName(o.doc_type_id)) + '</b>' + (o.received_on ? ' (it was received on ' + esc(fmtDate(o.received_on)) + ')' : '') + '<time>' + fmtDT(a.changed_at) + '</time></div></li>'; }
  const what = AUD_NAMES[a.table_name] || String(a.table_name).replace(/^nex_/, '').replace(/_/g, ' ');
  const verb = a.action === 'INSERT' ? 'Added' : a.action === 'DELETE' ? 'Deleted' : 'Updated';
  return '<li><span class="dot ' + (a.action === 'DELETE' ? 'warn' : a.action === 'INSERT' ? '' : 'info') + '">' + ico(a.action === 'INSERT' ? 'plus' : a.action === 'DELETE' ? 'x' : 'edit') + '</span><div><b>' + esc(a.changed_by || 'System (automatic)') + '</b> ' + verb.toLowerCase() + (/^[aeiou]/i.test(what) ? ' an ' : ' a ') + esc(what) + diffHtml(a, c) + '<time>' + fmtDT(a.changed_at) + '</time></div></li>';
}

/* ---------- FormCraft and Slip, opened from the student record ----------
   Whoever has FormCraft or Slip access in the Nexus hub (app_access) sees the button. The app opens on top of the record with this student already chosen:
   FormCraft autofills from the student's enrolment form row, Slip starts an invoice for the enrolment. Nothing about the student is put in the address. */
const TOOL_URL = { formcraft: 'https://oscarstaff.github.io/Oscar/formcraft.html', slip: 'https://oscarstaff.github.io/Oscar/slip.html' };
const TOOL_GATE = 'oscars_nexus_gate_v1_8f3a2c91';   /* the same launch-token key the Nexus hub uses; the apps still check access on the server with the person's own sign-in */
const TOOL_ACCESS = {};
function hasTool(app) {
  if (!TOOL_ACCESS[app]) TOOL_ACCESS[app] = api('rpc/has_app_access', { method: 'POST', body: { p_app: app } }).then(r => r.json()).then(v => v === true).catch(() => { delete TOOL_ACCESS[app]; return false; });
  return TOOL_ACCESS[app];
}
function revealTools(root) {
  $$('[data-tool]', root || document).forEach(b => hasTool(b.dataset.tool).then(ok => { if (ok) b.style.display = ''; }));
}
async function toolToken(app) {
  const payload = { app, name: ME.name, is_admin: !!ME.hub, exp: Date.now() + 5 * 60000, sb_at: await bearer() };
  const b64 = btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(TOOL_GATE), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = Array.from(new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(b64)))).map(x => x.toString(16).padStart(2, '0')).join('');
  return b64 + '.' + sig;
}
/* FormCraft and Slip open on top of the record, inside Yatra: a full-screen panel with the app in a frame. Close it (button or Esc) to be back on the record exactly where you were. */
async function openTool(app, params) {
  if (!(await hasTool(app))) throw new Error('You do not have access to ' + (app === 'slip' ? 'Slip' : 'FormCraft') + '.');
  const qs = Object.keys(params || {}).filter(k => /^[0-9a-f-]{36}$/i.test(params[k])).map(k => k + '=' + params[k]).join('&');
  const url = TOOL_URL[app] + (qs ? '?' + qs : '') + '#t=' + encodeURIComponent(await toolToken(app));
  const old = document.getElementById('nx-tool-panel'); if (old) old.remove();
  const name = app === 'slip' ? 'Invoice' : 'Fill form';
  const box = document.createElement('div');
  box.id = 'nx-tool-panel'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', name);
  box.style.cssText = 'position:fixed;inset:0;z-index:2000;display:flex;flex-direction:column;background:var(--nx-bg,#fff);color:var(--nx-ink,#111)';
  box.innerHTML = '<div style="display:flex;align-items:center;gap:10px;padding:10px 14px;border-bottom:1px solid var(--nx-field-line,#ddd);background:var(--nx-card,#fff)"><b style="flex:1">' + esc(name) + '</b><a class="nx-btn sm" data-new target="_blank" rel="noopener noreferrer" style="text-decoration:none">Open in new tab</a><button class="nx-btn sm primary" data-close>Close</button></div>' +
    '<iframe title="' + esc(name) + '" style="flex:1;border:0;width:100%" allow="clipboard-write"></iframe>';
  const fr = box.querySelector('iframe'), prevFocus = document.activeElement;
  const close = () => { document.removeEventListener('keydown', onKey, true); box.remove(); try { prevFocus && prevFocus.focus(); } catch (e) {} };
  const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  box.querySelector('[data-close]').onclick = close;
  box.querySelector('[data-new]').onclick = e => { e.preventDefault(); window.open(url, '_blank', 'noopener,noreferrer'); close(); };
  document.addEventListener('keydown', onKey, true);
  document.body.appendChild(box);
  fr.src = url;
  box.querySelector('[data-close]').focus();
}
/* Did the student pick the course we have set? Compared by level (III or IV) and the main words, so small wording differences do not flag. */
const QUAL_STOP = new Set(['certificate', 'cert', 'the', 'and', 'with', 'for', 'course', 'qualification', 'chc33021', 'chc43015', 'chc43115', 'chc50121']);
function qualKey(t) {
  const s = String(t || '').toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^a-z0-9 ]/g, ' ');
  const lvl = /\b(iii|3)\b/.test(s) ? '3' : /\b(iv|4)\b/.test(s) ? '4' : /\bdiploma\b/.test(s) ? 'd' : '';
  return { lvl, words: new Set(s.split(/\s+/).filter(w => w.length > 2 && !QUAL_STOP.has(w) && !/^(iii|iv)$/.test(w))) };
}
function sameQual(formText, ourName) {
  const a = qualKey(formText), b = qualKey(ourName);
  if (a.lvl && b.lvl && a.lvl !== b.lvl) return false;
  if (!a.words.size || !b.words.size) return true;   /* cannot tell, so do not flag */
  const sub = (x, y) => Array.from(x).every(w => y.has(w));
  return sub(a.words, b.words) || sub(b.words, a.words);
}
/* A form's course against ours. 'ain' = we still have "AIN course (Cert III or IV)", which only means nobody has chosen yet, and the student named a real course, so it can be set (28 Dec 2026: this used to pass as a match);
   'diff' = a different course; '' = the same, or nothing to compare. */
function courseGap(formText, ourName) {
  if (!String(formText || '').trim() || !ourName) return '';
  if (/\bain\b/i.test(ourName)) return /\bain\b|not sure|unsure|undecided|don.?t know/i.test(formText) || /^\W*(n\W?a|no|none|nil|yes)?\W*$/i.test(formText) ? '' : 'ain';
  return sameQual(formText, ourName) ? '' : 'diff';
}
/* the course on a self-sought placement form, from the lines kept in the request's note */
const reqCourse = r => ((String((r || {}).note || '').match(/^What Certificate are you enrolled in\?:[ \t]*(.+)$/im) || [])[1] || '').trim();
/* the banner for a record where the course on the form is not one of the enrolments' courses, or the enrolment still says AIN; '' when it matches or there is nothing to compare.
   The enrolment form decides; the self-sought placement form is used when there is none. */
const courseIds = c => Array.from(new Set((c.enr || []).map(e => e.qualification_id).filter(Boolean))).sort().join(',');   /* the same text nex_course_ok stores (scripts/sql/course-checked.sql) */
function courseFlag(c) {
  const log = (c.formLog || []).find(x => x.qualification), rq = log ? null : (c.reqs || []).find(r => reqCourse(r)), said = log ? log.qualification : rq ? reqCourse(rq) : ''; if (!said) return '';
  const enr = (c.enr || []).filter(e => qualName(e.qualification_id)), gaps = enr.map(e => courseGap(said, qualName(e.qualification_id)));
  if (!enr.length || gaps.includes('')) return '';
  const okd = c.courseOk, checked = okd && okd.said === said.trim() && okd.ours === courseIds(c);   /* somebody checked exactly this: the same course on the form and the same course in Yatra */
  const start = 'On the ' + (log ? 'enrolment form' : 'self-sought placement form') + ' (' + esc(fmtDate((log || rq).created_at)) + ') the student chose <b>' + esc(said) + '</b>, but we ', ain = enr[gaps.indexOf('ain')];
  if (ain) return bigFlag('warn', 'Set the course', start + 'still have <b>' + esc(qualName(ain.qualification_id)) + '</b>. Change the enrolment to the right course, and check the agreed fee.', '<button type="button" class="nx-btn sm" data-a="editEnr" data-id="' + esc(ain.id) + '">' + ico('edit') + 'Edit enrolment</button>');
  if (checked) return '';
  return bigFlag('bad', 'Check the course', start + 'have <b>' + enr.map(e => esc(qualName(e.qualification_id))).join('</b> and <b>') + '</b>. Ask the student which one is right. If the enrolment is wrong, change it. If it is right, press the button.',
    c.courseOk === undefined ? '' : '<button type="button" class="nx-btn sm" data-a="courseOk" data-said="' + esc(said.trim()) + '"' + lockIf(!ME.viewOnly, LOCK.vo) + '>' + ico('check') + 'Checked, it’s correct</button>');
}
/* a warning at the top of a person's page that cannot be missed: red (bad) or amber (warn). words and btn are ready-made HTML, so escape what goes in */
function bigFlag(tone, title, words, btn) {
  return '<div class="nx-bigflag ' + tone + '" role="note"><span class="nx-bigflag-i" aria-hidden="true">!</span><div class="nx-bigflag-t"><b>' + title + '</b><span>' + words + '</span></div>' + (btn || '') + '</div>';
}
/* Is the name in Yatra the name on the enrolment form? Capitals, spaces, accents, dots and the order of the names do not count. '' = the same, 'part' = one of them has a name more (a middle name left out), 'diff' = a name is different. */
function nameGap(form, ours) {
  const w = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f'’.]/g, '').toLowerCase().split(/[^\p{L}]+/u).filter(Boolean), a = w(form), b = w(ours), srt = l => l.slice().sort().join(' ');
  if (!a.length || !b.length || a.join('') === b.join('') || srt(a) === srt(b)) return '';
  const has = (x, y) => x.every(k => y.includes(k));
  return has(a, b) || has(b, a) ? 'part' : 'diff';
}
function nameFlag(c) {
  if (c.limited) return '';
  const row = formAnswerRows(c.formText).find(r => /^full name\b/i.test(r[0])), ours = fullName(c.s).trim(), gap = row ? nameGap(row[1], ours) : ''; if (!gap) return '';
  const okd = c.nameOk; if (okd && okd.said === row[1] && okd.ours === ours) return '<div class="nx-help" style="margin:0 0 12px">ID checked: the name in Yatra is right. The enrolment form says ' + esc(row[1]) + ', so correct the name if you use Fill form.</div>';   /* somebody checked the ID against exactly these two names (scripts/sql/name-checked.sql). The line stays because Fill form copies the name from the form */
  const can = c.nameOk !== undefined && !!((c.s.first_name || '').trim() || (c.s.last_name || '').trim());   /* no button when the check could not be read, or there is no name in Yatra to call right */
  return bigFlag(gap === 'diff' ? 'bad' : 'warn', gap === 'diff' ? 'The name does not match the enrolment form' : 'The name on the form is not the same', 'Form: <b>' + esc(row[1]) + '</b>. Yatra: <b>' + esc(ours) + '</b>. Check their ID. If Yatra is wrong, edit the name to match the ID.' + (can ? ' If the ID matches Yatra, press Checked ID.' : '') + (gap === 'diff' ? ' If it is another person\u2019s form, do neither and tell an admin.' : ''),
    (!can ? '' : '<button type="button" class="nx-btn sm" data-a="nameOk" data-said="' + esc(row[1]) + '" data-ours="' + esc(ours) + '"' + lockIf(!ME.viewOnly, LOCK.vo) + '>' + ico('check') + 'Checked ID, name is right</button>') +
    '<button type="button" class="nx-btn sm" data-a="editStu">' + ico('edit') + 'Edit name</button>');
}

/* ---------- Leads, Students and Search (one list, three pages) ----------
   Leads: paid under $200 in total, or back for another course with a follow-up still open (Returning, see feReady in pl-core.js). Students: paid $200 or more. Search: everyone, labelled. */
/* The lead follow-up cycle is for chasing documents, so it closes when the enrolment reaches Docs completed. Payment chasing after that is done by filtering the Leads list by stage.
   The lead follow-up cycle: a 1st, 2nd and 3rd follow-up, 2, 4 and 6 days after the enrolment date. Each cycle belongs to ONE ENROLMENT (nex_followups.enrolment_id); the database starts it when an
   enrolment dated in the last 7 days is added (nex_enrolment_new_cycle), and staff can start one by hand (nex_start_lead_cycle).
   nex_lead_followup holds one row per lead: the first open step of the newest cycle that is still to be chased, when it is due, and how many steps of that cycle are still open.
   It is kept up to date by a trigger on nex_followups, so the Leads list can filter and sort on it. */
const FU_NTH = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10 > 3 ? 0 : n % 10]);   /* 1st, 2nd, 3rd, 4th ... after the 3rd the staff pick each next date */
const FU_EMBED = 'nex_lead_followup(step,due_at,due_day,assigned_to,open_count,total_count)';
const FU_SORT = {
  /* "Newest first" means the newest LEAD, not the newest row. A lead added to Yatra long after the person first got in touch
     (a back-filled spreadsheet, say) belongs where they came in, not at the top above today's real leads. First contact decides;
     the date the row was made only breaks a tie. A lead with no first contact date keeps its old place at the bottom. */
  newest: 'first_contact_on.desc.nullslast,created_at.desc',
  /* the same once lead_on exists: lead_on is first contact, or the day they came back with a new enrolment if that is later, and within a day the latest is first, whether they are new or came back (lead_top_at, scripts/sql/lead-top-order.sql) */
  back: 'lead_on.desc.nullslast,lead_top_at.desc.nullslast',
  due: 'nex_lead_followup(due_day).asc.nullslast,created_at.desc',
  step: 'nex_lead_followup(step).desc.nullslast,nex_lead_followup(due_day).asc.nullslast,created_at.desc',
  name: 'first_name.asc,last_name.asc'
};
const fuOrder = sort => sort === 'newest' || !FU_SORT[sort] ? (FE.ready ? FU_SORT.back : FU_SORT.newest) : FU_SORT[sort];
/* the status tag for one lead: { key, label, tone, sub } */
function fuInfo(raw, today) {
  const fu = Array.isArray(raw) ? raw[0] : raw;
  if (!fu || !fu.total_count) return { key: 'none', label: 'No follow-ups set', tone: '', sub: '' };
  if (!fu.open_count || !fu.step) return { key: 'complete', label: 'Follow-ups finished', tone: 'ok', sub: '', tip: fu.total_count + ' done · booked, on hold, not interested or docs completed' };   /* the reason is a hover, not a second line */
  const nth = FU_NTH(fu.step), who = '';   /* follow-ups are not assigned to anyone: whoever has the lead open works them */   /* first name only so it fits on one line; the full name is in the hover title */
  if (fu.due_day < today) { const n = Math.round((new Date(today + 'T12:00:00') - new Date(fu.due_day + 'T12:00:00')) / 864e5); return { key: 'due' + fu.step, label: nth + ' Follow Up Due', tone: 'bad', sub: n + (n === 1 ? ' day' : ' days') + ' overdue' + who }; }
  if (fu.due_day === today) return { key: 'due' + fu.step, label: nth + ' Follow Up Due', tone: 'warn', sub: 'Due today' + who };
  return { key: 'upcoming', label: nth + ' follow-up', tone: 'info', sub: 'Due ' + fmtDay(fu.due_day).dm + who };
}
function fuCellHtml(raw, today) {
  const i = fuInfo(raw, today);
  return '<span class="nx-pill ' + i.tone + '"' + (i.tip ? ' title="' + esc(i.tip) + '"' : '') + '>' + esc(i.label) + '</span>' + (i.sub ? '<div class="nx-muted nx-fusub" title="' + esc(i.sub) + '">' + esc(i.sub) + '</div>' : '');
}
/* the filter text for one follow-up state, to add to a nex_students query that embeds nex_lead_followup!inner */
function fuFilter(which, today) {
  const E = '&nex_lead_followup.', due = E + 'open_count=gt.0' + E + 'due_day=lte.' + today;
  if (which === 'due') return due;
  if (which === '1' || which === '2') return due + E + 'step=eq.' + which;
  if (which === '3') return due + E + 'step=gte.3';
  if (which === 'upcoming') return E + 'open_count=gt.0' + E + 'due_day=gt.' + today;
  if (which === 'complete') return E + 'open_count=eq.0';
  return '';
}
/* New leads (under $200 so far) and Returning students ($200 or more before, back for another course) on the Leads list. Needs on_leads, so nothing before that SQL has been run. */
const leadWho = view => !FE.ready ? '' : view === 'new' ? '&nex_student_paid.paid_total=lt.' + STUDENT_MIN : view === 'back' ? '&nex_student_paid.paid_total=gte.' + STUDENT_MIN : '';
/* how many leads (on the Leads list, not archived) are in one follow-up state: 'due', '1', '2', '3' */
async function leadFuCount(which, view) {
  await feReady();
  const r = await api('nex_students?select=id,nex_student_paid!inner(paid_total),nex_lead_followup!inner(step)&deleted_at=is.null' + kindQ('lead') + leadWho(view) + fuFilter(which, sydToday()), { method: 'HEAD', headers: { Prefer: 'count=exact', Range: '0-0', 'Range-Unit': 'items' } });
  const n = parseInt((r.headers.get('Content-Range') || '').split('/')[1], 10);
  return isNaN(n) ? 0 : n;
}
/* Students > Follow-ups: paid, and a follow-up is still open (documents missing, or one staff added). The number is how many are due now. */
const FU_STU = '&nex_lead_followup.open_count=gt.0';
async function stuFuCount() {
  const r = await api('nex_students?select=id,nex_student_paid!inner(paid_total),nex_lead_followup!inner(step)&deleted_at=is.null' + kindQ('student') + fuFilter('due', sydToday()), { method: 'HEAD', headers: { Prefer: 'count=exact', Range: '0-0', 'Range-Unit': 'items' } });
  const n = parseInt((r.headers.get('Content-Range') || '').split('/')[1], 10); return isNaN(n) ? 0 : n;
}
/* A lead at Incomplete docs: which documents are still missing, the same rule as the checklist (docNeed). null = the course has no document list. */
function ldDocs(e) {
  const ts = e ? docTypesFor(e).filter(t => docNeed(t, e) === 'need') : []; if (!ts.length) return null;
  const got = new Set((e.nex_enrolment_docs || []).map(d => d.doc_type_id)), miss = ts.filter(t => !got.has(t.id)).map(t => t.name.trim());
  return { miss, none: miss.length === ts.length };
}
/* for the sort: the fewest missing first; nothing ticked, or no list, last */
const ldMiss = s => Math.min(...(s.nex_enrolments || []).filter(e => e.stage === 'incomplete_docs').map(e => { const d = ldDocs(e); return !d || d.none ? 999 : d.miss.length; }), 1000);
function ldLine(e) {
  const d = e && e.stage === 'incomplete_docs' ? ldDocs(e) : null; if (!d) return '';
  const all = d.miss.join(', '), t = d.none ? 'No documents ticked' : !d.miss.length ? 'All in. Check, then set Docs completed' : d.miss.length + ' missing: ' + d.miss.slice(0, 2).join(', ') + (d.miss.length > 2 ? ' and ' + (d.miss.length - 2) + ' more' : '');
  return '<div class="nx-sub nx-ldmiss"' + (d.miss.length ? ' title="Missing: ' + esc(all) + '"' : '') + '>' + esc(t) + '</div>';
}
/* The Docs completed filter: the day each enrolment last became Docs completed (nex_status_history), newest first. { enrolment id: time }. The newest 1,000 changes are read; anyone older comes last. */
async function docsDoneAt() {
  const rows = await sel('nex_status_history', 'select=entity_id,changed_at&entity_table=eq.nex_enrolments&to_status=eq.docs_completed&order=changed_at.desc&limit=1000'), m = {};
  rows.forEach(h => { if (!m[h.entity_id]) m[h.entity_id] = h.changed_at; }); return m;
}
const ldDoneAt = (s, at) => (s.nex_enrolments || []).filter(e => e.stage === 'docs_completed').map(e => at[e.id] || '').sort().pop() || '';
/* how many leads are at Incomplete docs or Docs completed, for the buttons above the list */
async function leadDocsCount(view, stage) {
  await feReady();
  const r = await api('nex_students?select=id,nex_student_paid!inner(paid_total),nex_enrolments!inner(id)&deleted_at=is.null&nex_enrolments.deleted_at=is.null&nex_enrolments.stage=eq.' + stage + kindQ('lead') + leadWho(view), { method: 'HEAD', headers: { Prefer: 'count=exact', Range: '0-0', 'Range-Unit': 'items' } });
  const n = parseInt((r.headers.get('Content-Range') || '').split('/')[1], 10); return isNaN(n) ? null : n;
}
/* the follow-up controls on the Leads toolbar */
function fuControlsHtml() {
  const st = [['due', 'Any follow-up due now'], ['1', '1st Follow Up Due'], ['2', '2nd Follow Up Due'], ['3', '3rd or later Follow Up Due'], ['upcoming', 'Follow-up coming up, not due yet'], ['complete', 'Follow-ups finished'], ['none', 'No follow-ups set']].map(([id, label]) => ({ id, label }));
  const sorts = [['newest', 'Sort: newest first'], ['due', 'Sort: follow-up due soonest'], ['step', 'Sort: latest follow-up first'], ['name', 'Sort: name A to Z'], ['docs', 'Sort: fewest documents missing'], ['done', 'Sort: docs completed most recently']].map(([id, label]) => ({ id, label }));
  return {
    fu: '<select class="nx-sel sm" id="slFu" aria-label="Follow-up status">' + selectOpts(st, SL.fu, 'All follow-up statuses') + '</select>',
    sort: '<select class="nx-sel sm" id="slSort" aria-label="Sort leads">' + selectOpts(sorts, SL.sort) + '</select>'
  };
}
/* The toolbar after the search box: what is used all day (on Leads the sort, and the follow-up buttons below), then the Filters button (fpBtn, pl-ui.js). */
/* the enrolment years to filter by: this year back to 2025, when the first checklist was kept */
const slYears = () => { const y = new Date().getFullYear(), o = []; for (let i = y; i >= 2025; i--) o.push({ id: String(i), label: String(i) }); return o; };
function slFilterBar(kind) {
  const stage = '<select class="nx-sel sm" id="slStage">' + selectOpts(stageFilterOpts(kind), SL.stage, 'Any status') + '</select>';
  const qual = '<select class="nx-sel sm" id="slQual">' + selectOpts(REF.quals.filter(q => q.active), SL.qual, 'Any qualification') + '</select>';
  const yr = '<select class="nx-sel sm" id="slYear" aria-label="Enrolment year">' + selectOpts(slYears(), SL.year, 'Any year') + '</select>';
  const fld = (l, h) => '<label class="nx-fld"><span>' + l + '</span>' + h + '</label>', lead = kind === 'lead', f = lead ? fuControlsHtml() : null;
  const unf = '<select class="nx-sel sm" id="slUnf" aria-label="Unfinished leads"><option value=""' + (SL.unf ? '' : ' selected') + '>All leads</option><option value="mine"' + (SL.unf === 'mine' ? ' selected' : '') + '>Unfinished, flagged to me</option><option value="all"' + (SL.unf === 'all' ? ' selected' : '') + '>Unfinished, anyone</option></select>';
  const out = '<select class="nx-sel sm" id="slOut">' + selectOpts([{ id: '1', label: 'Outside Sydney' }], SL.out, 'Anywhere') + '</select>';
  const fields = fld('Status', stage) + fld('Qualification', qual) + fld(lead ? 'Year' : 'Enrolment year', yr) + (lead ? fld('Unfinished leads', unf) + fld('Location', out) + '<div class="full">' + fld('Follow-up status', f.fu) + '</div>' + fld('First contact, from', '<input class="nx-in sm" type="date" id="slFrom" value="' + esc(SL.from) + '">') + fld('First contact, to', '<input class="nx-in sm" type="date" id="slTo" value="' + esc(SL.to) + '">') : '');
  return (lead ? f.sort : '') + fpBtn('slMore', 'slPanel', slOn(kind).length) + '</div>' + fpBox('slPanel', fields) + (lead ? '<div class="nx-toolbar" id="slChips" role="group" aria-label="Follow-ups due" style="padding-top:0;border-top:0"></div>' : '') +
    '<div class="nx-toolbar nx-pychips" id="slOn" role="group" aria-label="Filters on"></div>';
}
/* the filters that are on, as [key, words]. A follow-up step that has its own button above the list (due, 1st, 2nd, 3rd) is not said twice. */
function slOn(kind) {
  const lead = kind === 'lead', out = [], add = (k, t) => { if (SL[k]) out.push([k, t]); };
  add('stage', 'Status: ' + statusLabel('enrolment', SL.stage)); add('qual', 'Qualification: ' + (qualShort(SL.qual) || 'one course')); add('year', 'Year: ' + SL.year);
  if (!lead) return out;
  add('unf', SL.unf === 'mine' ? 'Unfinished, flagged to me' : 'Unfinished, anyone');
  add('out', 'Outside Sydney');
  if (!['due', '1', '2', '3'].includes(SL.fu)) add('fu', ({ upcoming: 'Follow-up coming up', complete: 'Follow-ups finished', none: 'No follow-ups set' })[SL.fu] || 'Follow-up status');
  add('from', 'First contact from ' + fmtDate(SL.from)); add('to', 'First contact up to ' + fmtDate(SL.to));
  return out;
}
/* on the Leads list although they have paid $200 or more: they came back for another course */
const returnPill = () => ' <span class="nx-pill accent" title="Paid $200 or more before, and back for another course. They are on Students too.">Returning</span>';
const outPill = () => ' <span class="nx-pill warn" title="Lives outside Greater Sydney. Worked out from the postcode, or ticked by hand.">Outside Sydney</span>';
/* ---------- Leads > Unsynced forms ----------
   Enrolment forms from Google that no email or phone in Yatra matches (nex_enrolment_form_log with no student). One links by itself when that person is added, or when their email or phone is put right.
   Here staff can also link it to a student they pick (nex_enrolment_form_link_by_hand), or add the person as a lead with the form's name, email and phone filled in. */
const UF = { q: '' };
const ufPhone = p => cleanPhone(p) || p || '';
async function ufCount() { try { return await count('nex_enrolment_form_log', 'student_id=is.null'); } catch (e) { return null; } }
async function ufLoad(body, foot, after) {
  const all = await selAll('nex_enrolment_form_log', 'select=id,name,email,phone,qualification,created_at&student_id=is.null&order=created_at.desc');
  if (!all.length) { body.innerHTML = empty('Every form is linked', 'Enrolment forms show up here when their email and phone match nobody in Yatra.'); foot.innerHTML = '<span></span>'; return 0; }
  body.innerHTML = '<div class="nx-toolbar" style="border-top:0"><input class="nx-in sm" type="search" id="ufQ" style="min-width:240px" aria-label="Search the forms" placeholder="Search name, email or phone" autocomplete="off" value="' + esc(UF.q) + '">' +
    '<span class="nx-help" style="margin:0">A form links by itself when someone with its email or phone is added. If the email in Yatra has a typo, fix it on their record.</span></div><div id="ufList"></div>';
  const ok = !ME.viewOnly, draw = () => {
    const q = UF.q.trim().toLowerCase(), d = q.replace(/\D/g, ''), rows = all.filter(r => !q || [r.name, r.email, r.qualification].join(' ').toLowerCase().includes(q) || (d.length >= 4 && String(ufPhone(r.phone)).replace(/\D/g, '').includes(d)));
    $('#ufList', body).innerHTML = rows.length ? '<div class="nx-tablewrap"><table class="nx-table tight nx-trtable"><thead><tr><th>Name on the form</th><th>Email</th><th>Phone</th><th>Course they picked</th><th>Sent</th><th><span class="nx-sr">Actions</span></th></tr></thead><tbody>' + rows.map(r => {
      const nm = r.name || 'No name';
      return '<tr><td data-l="Name on the form"><b>' + esc(nm) + '</b></td><td data-l="Email">' + esc(r.email || '–') + '</td><td data-l="Phone" class="nx-nw">' + esc(fmtPhone(ufPhone(r.phone)) || '–') + '</td><td data-l="Course">' + esc(r.qualification || '–') + '</td><td data-l="Sent" class="nx-nw">' + esc(fmtDate(r.created_at)) + '</td>' +
        '<td><div class="nx-btnrow"><button type="button" class="nx-btn sm primary' + lockCls(ok) + '" data-ufl="' + r.id + '" aria-label="' + esc('Link the form of ' + nm + ' to a student') + '"' + lockIf(ok, LOCK.vo) + '>' + lockIco(ok, 'link') + 'Link</button>' +
        '<button type="button" class="nx-btn sm' + lockCls(ok) + '" data-ufa="' + r.id + '" aria-label="' + esc('Add ' + nm + ' as a lead') + '"' + lockIf(ok, LOCK.vo) + '>' + lockIco(ok, 'plus') + 'Add as lead</button></div></td></tr>'; }).join('') + '</tbody></table></div>' : empty('Nobody matches', 'Try another name, email or phone.');
    foot.innerHTML = '<span>' + (q ? rows.length + ' of ' : '') + all.length + (all.length === 1 ? ' form' : ' forms') + ' not linked</span>';
    if (!ok) return;
    $$('[data-ufl]', body).forEach(b => b.onclick = () => ufLink(all.find(r => r.id === b.dataset.ufl), after));
    $$('[data-ufa]', body).forEach(b => b.onclick = () => ufLead(all.find(r => r.id === b.dataset.ufa)));
  };
  $('#ufQ', body).addEventListener('input', e => { UF.q = e.target.value; draw(); });
  draw(); return all.length;
}
/* pick the student, then see the form and the student side by side before anything is saved */
function ufLink(r, after) {
  pickStudent('Whose form is this? ' + (r.name || ''), st => {
    const same = (a, b) => !!a && !!b && a === b, line = (l, f, s, m) => '<tr><th scope="row">' + l + '</th><td>' + esc(f || '–') + '</td><td>' + esc(s || '–') + (m ? ' <span class="nx-pill ok">Same</span>' : '') + '</td></tr>';
    const em = same(ctLow(r.email), ctLow(st.email)) || same(ctLow(r.email), ctLow(st.email2)), ph = same(cleanPhone(r.phone), cleanPhone(st.phone)), nm = same(ctLow(r.name), ctLow(fullName(st)));
    openModal({ title: 'Link this form to ' + fullName(st) + '?', hold: true, noFocus: true,
      body: '<table class="nx-table tight" style="min-width:0;width:100%;table-layout:fixed;overflow-wrap:anywhere"><thead><tr><th style="width:72px"></th><th>On the form</th><th>In Yatra</th></tr></thead><tbody>' + line('Name', r.name, fullName(st), nm) + line('Email', r.email, st.email, em) + line('Phone', fmtPhone(ufPhone(r.phone)), fmtPhone(st.phone), ph) + '</tbody></table>' +
        (em || ph ? '' : '<div class="nx-warnbox" style="margin-top:12px">The email and phone are both different. Two people can share a name, so check with them first.</div>') +
        '<p class="nx-help" style="margin:12px 0 0">This ticks Enrolment form and fills in their empty personal details from the form. Details they already have stay as they are.</p>',
      buttons: [{ label: 'Cancel', close: true }, { label: 'Link form', primary: true, run: async () => {
        try { await api('rpc/nex_enrolment_form_link_by_hand', { method: 'POST', body: { p_log: r.id, p_student: st.id } }); }
        catch (e) { if (e && e.status === 404) throw new Error('Linking by hand is not switched on yet. Nothing was changed.'); throw e; }
        toast('Form linked to ' + fullName(st), false, false); if (after) after();
      } }] });
  }, safeQ(r.name || ''));
}
/* New lead with what the form says. Once it is saved the database links the form by the email or phone. */
async function ufLead(r) {
  const m = await newStudent(); if (!m || !m.el) return;
  const w = String(r.name || '').trim().split(/\s+/), put = (k, v) => { const i = $('#f_' + k, m.el); if (i && v) { i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); } };
  put('first_name', w.length > 1 ? w.slice(0, -1).join(' ') : w[0]); put('last_name', w.length > 1 ? w[w.length - 1] : ''); put('email', ctLow(r.email)); put('phone', ufPhone(r.phone));
}
/* Paid and fee on the Leads, Students and Search lists: green for what is verified, red for what is still waiting to be verified (it does not count as paid yet). A small amount still shows a sliver. */
function payMeter(paid, wait, fee) {
  if (!fee && !paid && !wait) return '<span class="nx-muted">–</span>';
  const all = Math.max(fee, paid + wait, 1), red = wait > 0 ? Math.max(8, Math.min(100, Math.round(wait / all * 100))) : 0, green = paid > 0 ? Math.min(100 - red, Math.max(8, Math.round(paid / all * 100))) : 0, words = wait > 0 ? money(wait) + ' waiting to be verified' : '';   /* the amount shows under the line; the hover says it in full */
  return '<div class="nx-meter"' + (words ? ' title="' + money(paid) + ' verified, ' + words + '"' : '') + '><div class="nx-meter-bar nx-paybar">' + (green ? '<i style="width:' + green + '%"></i>' : '') + (red ? '<i class="wait" style="width:' + red + '%"></i>' : '') + '</div><small>' + money(paid) + ' of ' + money(fee) + '</small>' + (words ? '<span class="nx-paywait">' + money(wait) + ' waiting<span class="nx-sr"> to be verified</span></span>' : '') + '</div>';
}
const payKey = () => '<div class="nx-paykey" id="slPayKey"><b>Paid and fee:</b><span><i></i>Verified</span><span><i class="wait"></i>Waiting to be verified</span></div>';
const SL_ALONE = ['follow', 'forms'];   /* Leads tabs that are lists of their own: the search, filters and follow-up counts above are not theirs */
/* The numbers above the list as last read. The page is drawn again whenever someone saves something (pl-live.js), and it starts from these, so nothing disappears and comes back; a number only changes when it is different. */
const SL_KEEP = { chips: {}, slFuN: null, slUfN: null, slStuN: null };
function slNum(id, n) { if (n != null) SL_KEEP[id] = n; const c = $('#' + id), k = SL_KEEP[id]; if (c && k != null) { if (c.textContent !== String(k)) c.textContent = k; c.hidden = !k; } }
const SL = { q: '', stage: '', qual: '', year: '', unf: '', out: '', fu: '', from: '', to: '', sort: 'newest', kind: 'student', view: 'all', page: 0, size: 50 };
route(/^\/(students|leads|search)(?:\?(.*))?$/, async m => {
  const mode = m[1], qs = new URLSearchParams(m[2] || '');
  const kind = mode === 'leads' ? 'lead' : mode === 'students' ? 'student' : 'all';
  if (SL.kind !== kind) { SL.kind = kind; SL.page = 0; SL.view = 'all'; SL.q = SL.stage = SL.qual = SL.year = SL.unf = SL.out = SL.fu = SL.from = SL.to = ''; SL.sort = 'newest'; }
  const redraw = typeof lastRouteH !== 'undefined' && lastRouteH === m[0];   /* the page they are already on, drawn again (a live refresh): the tab and filters they have now stay. The address counts only on arrival, or a filter they took off would come back. */
  if (kind === 'lead' && !redraw) { if (SL_ALONE.includes(qs.get('view'))) SL.view = qs.get('view'); else if (![...qs.keys()].length) SL.view = 'all'; }   /* a plain #/leads opens All leads, not the tab left open last time */
  if (kind === 'student' && !redraw) { SL.view = qs.get('view') === 'fu' ? 'fu' : 'all'; if (qs.get('view')) SL.page = 0; }
  if (qs.get('fu') && kind === 'lead' && !redraw) { SL.fu = qs.get('fu'); SL.view = 'all'; SL.page = 0; if (SL.sort === 'newest') SL.sort = 'due'; }
  if (qs.get('unf') && !redraw) { SL.unf = qs.get('unf'); SL.page = 0; }
  if (qs.has('q') && !redraw) { SL.q = qs.get('q'); SL.page = 0; }
  const openNew = qs.get('new') === '1';
  const noun = kind === 'lead' ? 'leads' : kind === 'student' ? 'students' : 'people';
  afterRender(() => {
    const body = $('#slBody');
    const syncView = () => {
      if (!FE.ready && (SL.view === 'new' || SL.view === 'back')) SL.view = 'all';
      $$('#slSeg button').forEach(b => { b.setAttribute('aria-pressed', String(b.dataset.v === SL.view)); if (b.dataset.v === 'new' || b.dataset.v === 'back') b.hidden = !FE.ready; });
      $$('#slQ,#slSort,#slMore,#slChips,#slOn,#slPayKey').forEach(x => { x.hidden = SL_ALONE.includes(SL.view); });
    };
    /* the follow-up status tags with a count each; pressing one filters the list to it */
    const drawChips = (n) => {
      const el = $('#slChips'); if (!el) return;
      const items = [['due', 'Due now'], ['1', '1st Follow Up Due'], ['2', '2nd Follow Up Due'], ['3', '3rd Follow Up Due']];
      const put = (b, c, on) => { const x = $('b', b), t = c != null ? String(c) : '–'; if (x.textContent !== t) x.textContent = t; b.setAttribute('aria-pressed', String(on)); };
      if ($('[data-fu]', el)) { $$('[data-fu]', el).forEach(b => put(b, n[b.dataset.fu], SL.fu === b.dataset.fu)); $$('[data-docs]', el).forEach(b => put(b, b.dataset.docs === 'docs_completed' ? n.done : n.docs, SL.stage === b.dataset.docs)); return; }   /* already there: only the numbers change */
      el.innerHTML = '<span class="nx-muted" style="font-size:12px">Follow-ups due</span>' + items.map(([k, l]) => '<button type="button" class="nx-chip" data-fu="' + k + '" aria-pressed="' + (SL.fu === k) + '">' + esc(l) + ' <b>' + (n[k] != null ? n[k] : '–') + '</b></button>').join('') +
        '<span class="nx-muted" style="font-size:12px;margin-left:8px">Documents</span>' + [['incomplete_docs', n.docs], ['docs_completed', n.done]].map(([k, c]) => '<button type="button" class="nx-chip" data-docs="' + k + '" aria-pressed="' + (SL.stage === k) + '">' + esc(statusLabel('enrolment', k)) + ' <b>' + (c != null ? c : '–') + '</b></button>').join('');
      $$('[data-docs]', el).forEach(b => b.onclick = () => { slStage(SL.stage === b.dataset.docs ? '' : b.dataset.docs); load(); });
      $$('[data-fu]', el).forEach(b => b.onclick = () => { SL.fu = SL.fu === b.dataset.fu ? '' : b.dataset.fu; SL.page = 0; if (SL.fu && SL.sort === 'newest') SL.sort = 'due'; const f = $('#slFu'), so = $('#slSort'); if (f) f.value = SL.fu; if (so) so.value = SL.sort; $$('[data-fu]', el).forEach(x => x.setAttribute('aria-pressed', String(x.dataset.fu === SL.fu))); load(); });
    };
    /* the status filter and the sort go together: fewest missing first is for Incomplete docs, most recent first for Docs completed */
    const slStage = v => { SL.stage = v; SL.page = 0; if (kind === 'lead') { if (v === 'incomplete_docs') SL.sort = 'docs'; else if (v === 'docs_completed') SL.sort = 'done'; else if (SL.sort === 'docs' || SL.sort === 'done') SL.sort = 'newest'; } const a = $('#slStage'), b = $('#slSort'); if (a) a.value = SL.stage; if (b) b.value = SL.sort; };
    const refreshChips = async () => {
      if (kind !== 'lead') return;
      const view = SL.view, n = Object.assign({}, SL_KEEP.chips[view]); drawChips(n); await Promise.all(['due', '1', '2', '3'].map(async k => { try { n[k] = await leadFuCount(k, view); } catch (e) {} }).concat(leadDocsCount(view, 'incomplete_docs').then(x => { n.docs = x; }).catch(() => {}), leadDocsCount(view, 'docs_completed').then(x => { n.done = x; }).catch(() => {})));
      SL_KEEP.chips[view] = n; if (view === SL.view) drawChips(n);   /* they moved to another tab meanwhile: its own counts are on the way */
    };
    const refreshN = async () => { await Promise.all([leadsFollowupCount().then(n => slNum('slFuN', n)).catch(() => {}), ufCount().then(n => slNum('slUfN', n))]); };
    const CTL = { stage: '#slStage', qual: '#slQual', year: '#slYear', unf: '#slUnf', out: '#slOut', fu: '#slFu', from: '#slFrom', to: '#slTo' };
    const clearAll = () => { Object.keys(CTL).forEach(k => { SL[k] = ''; const el = $(CTL[k]); if (el) el.value = ''; }); slStage(''); load(); };
    const syncMore = () => {   /* the count on the Filters button and the chips of what is on */
      const on = slOn(kind), l = $('#slMore span'), c = $('#slOn'); if (l) l.textContent = fpLabel(on.length); if (!c) return;
      c.innerHTML = fpChips(on);
      $$('[data-clr]', c).forEach(b => b.onclick = () => { const k = b.dataset.clr, el = $(CTL[k]); SL[k] = ''; if (el) el.value = ''; SL.page = 0; if (k === 'stage') slStage(''); load(); ($('.nx-chip', c) || $('#slMore')).focus({ preventScroll: true }); });
      const x = $('[data-fpclear]', c); if (x) x.onclick = () => { clearAll(); $('#slMore').focus({ preventScroll: true }); };
    };
    fpBind('slPanel', clearAll);
    const load = async () => {
      holdBody(body);
      try {
        if (kind === 'lead' && SL.view === 'follow') { syncView(); await leadsFollowupLoad(body, $('#slFoot'), () => { load(); }); refreshN(); return; }
        if (kind === 'lead' && SL.view === 'forms') { syncView(); await ufLoad(body, $('#slFoot'), () => { load(); }); refreshN(); return; }
        if (kind === 'lead') syncView();
        if (kind === 'student') { $$('#slSeg button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === SL.view))); const c = stuFuCount().then(n => slNum('slStuN', n)).catch(() => {}); if (SL_KEEP.slStuN == null) viewWait(c); }
        const stuFu = kind === 'student' && SL.view === 'fu', fuCol = kind === 'lead' || stuFu;
        syncMore();
        await Promise.all([SL.q ? ctReady() : 0, kind === 'lead' ? feReady() : vsReady()]);
        if (kind === 'lead') syncView();   /* the New leads and Returning students buttons show once the check above has answered */
        const q = safeQ(SL.q); const digits = cleanPhone(q); const today = sydToday();
        const fuInner = kind === 'lead' && ['due', '1', '2', '3', 'upcoming', 'complete'].includes(SL.fu);
        let query = 'select=id,student_no,first_name,last_name,email,phone,agent_id,referred_by,outside_sydney,created_at,needs_details,flagged_to' + (VS.ready ? ',class_visitor' : '') + ',nex_student_paid!inner(paid_total),nex_enrolments' + (SL.stage || SL.qual || SL.year ? '!inner' : '') + '(id,stage,qualification_id,fee,year,enrolled_on' + (kind === 'lead' ? (CW.ready ? ',care_work' : '') + ',nex_enrolment_docs(doc_type_id)' : '') + ')' + (fuCol ? ',' + (fuInner || stuFu ? FU_EMBED.replace('nex_lead_followup(', 'nex_lead_followup!inner(') : FU_EMBED) : '') + '&deleted_at=is.null&order=' + (kind === 'lead' ? fuOrder(SL.sort) : stuFu ? FU_SORT.due : 'created_at.desc') + (stuFu ? FU_STU : '');
        if (kind !== 'all') query += kindQ(kind);
        if (kind === 'lead') query += leadWho(SL.view);
        if (kind === 'lead' && SL.out) query += '&outside_sydney=is.true';
        if (kind === 'lead' && SL.unf) query += '&needs_details=eq.true' + (SL.unf === 'mine' ? '&flagged_to=eq.' + encodeURIComponent(ME.name) : '');
        if (kind === 'lead') {
          query += fuFilter(SL.fu, today);
          if (SL.fu === 'none') query += '&nex_lead_followup=is.null';
        }
        if (kind === 'lead' && (SL.from || SL.to)) {   /* the day they first got in touch, from and to (both ends included); if the two are the wrong way round they are swapped */
          const a = SL.from && SL.to && SL.from > SL.to ? SL.to : SL.from, b = SL.from && SL.to && SL.from > SL.to ? SL.from : SL.to;
          if (a) query += '&first_contact_on=gte.' + a; if (b) query += '&first_contact_on=lte.' + b;
        }
        query += '&nex_enrolments.deleted_at=is.null';   /* a removed enrolment is not counted, shown or added to the fee */
        if (SL.stage) query += '&nex_enrolments.stage=eq.' + encodeURIComponent(SL.stage);
        if (SL.qual) query += '&nex_enrolments.qualification_id=eq.' + SL.qual;
        if (SL.year) query += '&nex_enrolments.year=eq.' + SL.year;
        if (q) query += '&or=(' + personSearchParts(q, digits).join(',') + ')';
        /* fewest documents missing first: worked out here, so every lead at Incomplete docs is read (a few hundred at most) and one page of them is shown */
        const byDocs = kind === 'lead' && SL.sort === 'docs', byDone = SL.stage === 'docs_completed' && (kind !== 'lead' || SL.sort === 'done'), whole = byDocs || byDone;   /* Docs completed: the most recent first, on Students too */
        const at = whole ? 0 : SL.page * SL.size, [got, doneAt] = await Promise.all([selPage('nex_students', query, at, whole ? 999 : at + SL.size - 1), byDone ? docsDoneAt().catch(() => ({})) : {}]), total = got.total;
        const rows = whole ? got.rows.map((r, i) => [byDone ? -(Date.parse(ldDoneAt(r, doneAt)) || 0) : ldMiss(r), i, r]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(SL.page * SL.size, (SL.page + 1) * SL.size).map(x => x[2]) : got.rows;
        const twinN = {};   /* same-name flag: how many other people in Yatra share this name (same letters, any order); same name is not always the same person */
        const ids = rows.map(r => r.id);   /* the payments and the same-name flags are fetched together, not one after the other */
        const bkBy = {}, needBy = {}, enrBy = {};   /* needBy: Class needed on ALL their live enrolments (a finished course does not ask for a class once a new one is open), read apart because a Status, Course or Year filter leaves some out of the rows */
        const [pays] = rows.length ? await Promise.all([
          sel('nex_payments', 'select=student_id,enrolment_id,amount,verify_status&student_id=in.' + inList(ids) + (VS.ready ? '&pay_for=is.null' : '')),   /* course money only */
          sel('nex_class_bookings', 'select=student_id,session_id,status,nex_class_sessions(class_date,kind)&student_id=in.' + inList(ids) + '&limit=1000')
            .then(bs => bs.forEach(b => { if (b.student_id) (bkBy[b.student_id] = bkBy[b.student_id] || []).push(b); })).catch(() => {}),
          sel('nex_enrolments', 'select=id,student_id,stage,class_needed&deleted_at=is.null&student_id=in.' + inList(ids) + '&limit=1000').then(es => { es.forEach(e => { (enrBy[e.student_id] = enrBy[e.student_id] || []).push(e); }); Object.keys(enrBy).forEach(k => { needBy[k] = enrNow(enrBy[k]).map(e => e.class_needed); }); }).catch(() => {}),
          sel('nex_name_twins', 'select=student_id&student_id=in.' + inList(ids)).then(tw => tw.forEach(t => { twinN[t.student_id] = (twinN[t.student_id] || 0) + 1; })).catch(() => {})
        ]) : [[]];
        const mny = {}, payBy = {}; pays.forEach(p => { (payBy[p.student_id] = payBy[p.student_id] || []).push(p); }); rows.forEach(r => { mny[r.id] = courseMoney(r.nex_enrolments, enrBy[r.id], payBy[r.id]); });   /* a finished course and its money are left out once a new one is open */
        const paid = {}, waiting = {}; pays.forEach(p => { if (!mny[p.student_id].has(p)) return; const to = payConfirmed(p) ? paid : p.verify_status === 'pending_verification' ? waiting : null; if (to) to[p.student_id] = (to[p.student_id] || 0) + Number(p.amount); });
        const filtered = SL.q || SL.stage || SL.qual || SL.year || SL.fu || (kind === 'lead' && (SL.from || SL.to || SL.unf || SL.out));
        body.innerHTML = rows.length ? '<div class="nx-tablewrap"><table class="nx-table' + (kind === 'lead' ? ' nx-leads' : '') + '"><thead><tr><th class="nx-c-date">Enrolled</th><th class="nx-c-name">' + (kind === 'lead' ? 'Lead' : kind === 'student' ? 'Student' : 'Name') + '</th>' + (kind === 'lead' ? '' : '<th class="nx-c-phone">Phone</th>') + '<th class="nx-c-qual">Qualification</th><th class="nx-c-stage">Status</th><th class="nx-c-class">Class</th><th class="nx-c-fee">Paid and fee</th>' + (fuCol ? '<th class="nx-c-fu">Follow-up</th>' : '') + (kind === 'lead' ? '' : '<th class="nx-c-agent">Agent</th>') + '</tr></thead><tbody>' +
          rows.map(s => {
            const en = (s.nex_enrolments || []).slice().sort((a, b) => String(b.enrolled_on || '').localeCompare(String(a.enrolled_on || '')))[0] || {};
            const fee = mny[s.id].fee, pd = paid[s.id] || 0;
            const idx = PATH.indexOf(en.stage === 'incomplete_docs' ? 'checklist_sent' : en.stage), isStu = kindOf(s.nex_student_paid) === 'student';
            return '<tr class="nx-tr" data-id="' + s.id + '"><td class="nx-c-date">' + esc(fmtDate(en.enrolled_on) || '–') + '</td><td class="nx-c-name"><div class="nx-who"><span class="nx-avatar">' + esc(initials(fullName(s))) + '</span><div><b>' + esc(fullName(s)) + (twinN[s.id] ? ' <span class="nx-pill warn" title="' + twinN[s.id] + ' other ' + (twinN[s.id] === 1 ? 'person' : 'people') + ' in Yatra with the same or a similar name (same letters, any order). Open the profile to compare; it is not always the same person.">Same name' + (twinN[s.id] > 1 ? ' ×' + (twinN[s.id] + 1) : '') + '</span>' : '') + (s.needs_details ? ' <span class="nx-pill warn" title="Started from a call; details still needed. Flagged to ' + esc(s.flagged_to || 'the logger') + '">Unfinished' + (s.flagged_to ? ' · ' + esc(s.flagged_to) : '') + '</span>' : '') + (kind === 'lead' && isStu ? returnPill() : '') + (kind === 'lead' && s.outside_sydney ? outPill() : '') + (kind === 'all' ? ' <span class="nx-pill ' + vsKind(s, isStu)[1] + '">' + vsKind(s, isStu)[0] + '</span>' : '') + '</b><span>' + esc(kind === 'lead' ? [s.email || 'No email', fmtPhone(s.phone)].filter(Boolean).join(' · ') : (s.email || 'No email')) + (s.nex_enrolments && s.nex_enrolments.length > 1 ? ' · ' + s.nex_enrolments.length + ' enrolments' : '') + '</span></div></div></td>' +
              (kind === 'lead' ? '' : '<td class="nx-num nx-c-phone">' + esc(fmtPhone(s.phone)) + '</td>') + '<td class="nx-c-qual"><span class="nx-clamp">' + esc(qualShort(en.qualification_id) || '–') + '</span>' + (kind === 'lead' ? (t => t ? '<div class="nx-sub" title="' + esc(t) + '">' + esc(t) + '</div>' : '')([agentName(s.agent_id), s.referred_by ? 'Referred by ' + s.referred_by : ''].filter(Boolean).join(' · ')) : '') + '</td>' +
              '<td class="nx-c-stage">' + (en.stage ? '<div class="nx-stagecell">' + pill('enrolment', en.stage) + '<div class="nx-mini">' + PATH.map((p, i) => '<i class="' + (idx >= 0 && i <= idx ? 'on' : '') + '"></i>').join('') + '</div></div>' : '<span class="nx-muted">–</span>') + (kind === 'lead' ? ldLine(en) : '') + (byDone && ldDoneAt(s, doneAt) ? '<div class="nx-sub">Completed ' + esc(fmtDate(new Date(ldDoneAt(s, doneAt)).toLocaleDateString('sv-SE', { timeZone: TZ }))) + '</div>' : '') + '</td>' +
              '<td class="nx-c-class">' + bkListCell(bkBy[s.id], today, needBy[s.id]) + '</td>' +
              '<td class="nx-c-fee">' + payMeter(pd, waiting[s.id] || 0, fee) + '</td>' +
              (fuCol ? '<td class="nx-c-fu">' + fuCellHtml(s.nex_lead_followup, today) + '</td>' : '') +
              (kind === 'lead' ? '' : '<td class="nx-c-agent">' + esc(agentName(s.agent_id) || '–') + '</td>') + '</tr>';
          }).join('') + '</tbody></table></div>' :
          empty('No ' + noun + ' found', filtered ? 'Try a different search or clear the filters.' : kind === 'lead' && SL.view === 'back' ? 'Nobody who has paid before is back for another course right now.' : kind === 'lead' && SL.view === 'new' ? 'There is nobody who has paid less than $200.' : stuFu ? 'No student has a follow-up open. They show here while their documents are missing.' : kind === 'lead' ? 'Everyone in Yatra has paid $200 or more, and nobody is back for another course.' : kind === 'student' ? 'Nobody has paid $200 yet. New people start as leads.' : 'Nobody is in Yatra yet.', kind === 'lead' && !filtered ? '<a class="nx-btn primary" href="#/leads?new=1">' + ico('plus') + 'New lead</a>' : '');
        const from = total ? SL.page * SL.size + 1 : 0, to = SL.page * SL.size + rows.length;
        const more = total != null && to < total;
        $('#slFoot').innerHTML = '<span>' + (total != null ? (total ? from + '–' + to + ' of ' + total.toLocaleString('en-AU') + ' ' + (kind === 'lead' && SL.view === 'back' ? 'returning students' : noun) : '') : rows.length + ' shown') + '</span>' + (SL.page || more ? '<span class="nx-btnrow"><button class="nx-btn sm" id="slPrev"' + (SL.page ? '' : ' disabled') + '>Previous</button><button class="nx-btn sm" id="slNext"' + (more ? '' : ' disabled') + '>Next</button></span>' : '');
        const pv = $('#slPrev'), nx = $('#slNext');
        if (pv) pv.onclick = () => { SL.page--; load(); }; if (nx) nx.onclick = () => { SL.page++; load(); };
        $$('.nx-tr', body).forEach(tr => {
          tr.onclick = () => go('#/students/' + tr.dataset.id);
          tr.tabIndex = 0;   /* reachable by keyboard: Enter or Space opens it (the row keeps its table-row role for screen readers) */
          tr.onkeydown = e => { if (e.target === tr && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); go('#/students/' + tr.dataset.id); } };
        });
        if (kind === 'lead') refreshN();
        if (kind === 'lead') { $$('[data-fu]', $('#slChips')).forEach(x => x.setAttribute('aria-pressed', String(x.dataset.fu === SL.fu))); $$('[data-docs]', $('#slChips')).forEach(x => x.setAttribute('aria-pressed', String(x.dataset.docs === SL.stage))); }
      } catch (e) { body.innerHTML = empty('Could not load ' + noun, e.message); }
    };
    let t = 0;
    $('#slQ').addEventListener('input', e => { clearTimeout(t); t = setTimeout(() => { SL.q = e.target.value; SL.page = 0; load(); }, 300); });
    $('#slStage').onchange = e => { slStage(e.target.value); load(); };
    $('#slQual').onchange = e => { SL.qual = e.target.value; SL.page = 0; load(); };
    $('#slYear').onchange = e => { SL.year = e.target.value; SL.page = 0; load(); };
    [['#slFrom', 'from'], ['#slTo', 'to']].forEach(([id, key]) => { const el = $(id); if (el) el.onchange = e => { SL[key] = e.target.value; SL.page = 0; load(); }; });
    const ou = $('#slOut'); if (ou) ou.onchange = e => { SL.out = e.target.value; SL.page = 0; load(); };
    const un = $('#slUnf'); if (un) un.onchange = e => { SL.unf = e.target.value; SL.page = 0; load(); };
    $$('#slSeg button').forEach(b => b.onclick = () => { SL.view = b.dataset.v; SL.page = 0; load(); if (!SL_ALONE.includes(SL.view)) refreshChips(); });
    [['#slFu', 'fu'], ['#slSort', 'sort']].forEach(([id, key]) => { const el = $(id); if (el) el.onchange = e => { SL[key] = e.target.value; SL.page = 0; if (key === 'fu' && SL.fu && SL.sort === 'newest') { SL.sort = 'due'; $('#slSort').value = 'due'; } if (key === 'sort' && SL.sort === 'docs' && SL.stage !== 'incomplete_docs') slStage('incomplete_docs'); if (key === 'sort' && SL.sort === 'done' && SL.stage !== 'docs_completed') slStage('docs_completed'); load(); }; });
    const nb = $('#slNew'); if (nb) nb.onclick = () => newStudent();
    ['slFuN', 'slUfN', 'slStuN'].forEach(id => slNum(id));
    const first = kind === 'lead' && SL_KEEP.slFuN == null, chipsIn = refreshChips();   /* the first time there are no numbers to start from, so the page waits for them and appears whole */
    viewWait(load()); if (first) { viewWait(refreshN()); viewWait(chipsIn); }
    if (openNew) { history.replaceState(null, '', '#/leads'); newStudent(); }
  });
  const head = kind === 'lead' ? pageHead('user', 'Paid less than $200 so far, or back for another course', 'Leads', '<button class="nx-btn primary" id="slNew" data-w>' + ico('plus') + 'New lead</button>')
    : kind === 'student' ? pageHead('cap', 'Paid $200 or more', 'Students', '')
    : pageHead('search', 'Leads and students', 'Search', '');
  return head +
    '<div class="nx-card"><div class="nx-toolbar" style="border-top:0">' + (kind === 'lead' ? '<div class="nx-seg" id="slSeg" role="group" aria-label="Show"><button type="button" data-v="all" aria-pressed="' + (SL.view === 'all') + '">All leads</button><button type="button" data-v="new" hidden aria-pressed="' + (SL.view === 'new') + '">New leads</button><button type="button" data-v="back" hidden aria-pressed="' + (SL.view === 'back') + '">Returning students</button><button type="button" data-v="follow" aria-pressed="' + (SL.view === 'follow') + '">No Show <span class="nx-count" id="slFuN" hidden></span></button><button type="button" data-v="forms" aria-pressed="' + (SL.view === 'forms') + '">Unsynced forms <span class="nx-count" id="slUfN" hidden></span></button></div>' : kind === 'student' ? '<div class="nx-seg" id="slSeg" role="group" aria-label="Show"><button type="button" data-v="all" aria-pressed="' + (SL.view !== 'fu') + '">All students</button><button type="button" data-v="fu" aria-pressed="' + (SL.view === 'fu') + '">Follow-ups <span class="nx-count" id="slStuN" title="Due now" hidden></span></button></div>' : '') + '<input class="nx-in sm" style="min-width:280px" id="slQ" placeholder="Search ' + (kind === 'all' ? 'name, email or phone' : noun + ' by name, email or phone') + '" value="' + esc(SL.q) + '">' + slFilterBar(kind) +
    payKey() + '<div id="slBody"></div><div class="nx-foot" id="slFoot"><span></span></div></div>';
});

function studentFields(s) {
  s = s || {};
  return [
    { k: 'first_name', label: 'First name', value: s.first_name, required: true }, { k: 'last_name', label: 'Last name', value: s.last_name },
    { k: 'phone', label: 'Phone', type: 'tel', value: s.phone }, { k: 'email', label: 'Email', type: 'email', value: s.email },
    ...(CT.ready ? [{ k: 'email2', label: 'Second email', type: 'email', value: s.email2 }] : []),
    { k: 'phone2', label: 'Second phone', type: 'tel', value: s.phone2 }, { k: 'agent_id', label: 'Agent', type: 'select', options: REF.agents.filter(a => a.active), value: s.agent_id, blank: 'Self / no agent' },
    { k: 'referred_by', label: 'Referred by', value: s.referred_by, placeholder: 'Name of the person who sent them to us' },
    { k: 'outside_sydney', type: 'check', label: 'Outside Sydney', value: s.outside_sydney, full: true, help: 'Set from the postcode. Change it only if that is wrong.' },
    /* Full course or Class only is about the person, so it is here and not on the enrolment (hidden until scripts/sql/placement-status-enrolment.sql has been run) */
    ...(PS.ready ? [{ k: 'course_type', label: 'Course type', type: 'select', options: PS_COURSE, value: s.course_type, blank: 'Not set', help: 'Class only means no placement, so Placement is never prompted for them.' }] : [])
  ];
}
/* Placement status on an enrolment (nex_enrolments.placement_status). Any staff member can set Yes, No or Done (28 Dec 2026); only the Placement team and admins (canPlc) can put it back to Not decided. The database checks the same (nex_plc_status_guard).
   Only the four words (Not decided, Yes, No, Done), no empty choice. A blank status is shown as Not decided and STAYS blank unless someone picks something else:
   plcSame says that picking Not decided on a blank status is no change, so saving an unrelated form never turns a blank into Not decided (which switches documents off).
   A new record (fresh) starts on Yes. */
const plcShown = e => (e && e.placement_status) || 'plc_nyc';
const plcSame = (e, chosen) => (chosen || 'plc_nyc') === plcShown(e);
function placementStatusOpts(e) {
  const cur = e && e.placement_status, list = PLC_STATUS.filter(o => o.key !== 'plc_nyc' || canPlc() || !e || !e.id || plcShown(e) === 'plc_nyc');   /* Not decided shows for others only while it is what is saved */
  if (cur && !list.some(o => o.key === cur)) list.push({ key: cur, label: statusLabel('placement_queue', cur) });   /* a value from before the four words is never lost from the list */
  return list;
}
function placementStatusField(e, fresh) {
  e = e || {};
  const f = { k: 'placement_status', label: 'Placement status', type: 'select', options: placementStatusOpts(e), value: fresh ? 'plc_interested' : plcShown(e), noBlank: true, full: true, help: 'Saving this sends no email. You can set it before they pay. The Evershine placement plan flag on a class booking also sets it when the person enters class, and wins.' };
  if (ME.viewOnly) f.locked = LOCK.vo;
  return f;
}
/* Choosing Not decided or No switches placement documents off. If the student already has a live placement, the first Save press warns and
   the second saves. A live placement is one that is not withdrawn, cancelled, denied, not accommodated, rejected or Didn't Agree (btHolds). Pure: rows = that enrolment's placements. */
function plcLivePlacement(value, rows) { return plcOff(value) && Array.isArray(rows) ? (rows.find(btHolds) || null) : null; }
/* the live placement to warn about, or null. A lookup that fails never blocks the save: it just does not warn. */
async function plcWarnLookup(e, value) {
  if (!plcOff(value) || !e || !e.id) return null;
  try {
    const p = plcLivePlacement(value, await sel('nex_placements', 'select=id,status,confirmation,facility_text,facility_id&enrolment_id=eq.' + e.id));
    if (!p) return null;
    let name = p.facility_text || '';
    if (!name && p.facility_id) { try { name = ((await sel('nex_facilities', 'select=name&id=eq.' + p.facility_id))[0] || {}).name || ''; } catch (x) {} }
    return { name: name || 'a facility', stage: statusLabel('placement_stage', p.status) };
  } catch (err) { return null; }
}
/* a plain inline note in the dialog, centred (not a toast, not an error): nothing was saved and why */
function plcNote(m, text) {
  let b = $('.nx-plcnote', m.el);
  if (!b) { b = document.createElement('div'); b.className = 'nx-help nx-plcnote'; b.setAttribute('role', 'status'); b.style.cssText = 'text-align:center;margin:12px 0 0'; $('.modal-b', m.el).appendChild(b); }
  b.textContent = text;
}
/* the yellow box and "Save anyway": shown once, inside the dialog. role="alert" so a screen reader reads it; focus goes back to the Save button. */
function plcWarnBox(m, w, onReset) {
  let b = $('.nx-plcwarn', m.el);
  if (!b) { b = document.createElement('div'); b.className = 'nx-warnbox nx-plcwarn'; b.setAttribute('role', 'alert'); b.style.margin = '0 0 12px'; b.style.display = 'none'; $('.modal-b', m.el).prepend(b); }
  b.textContent = 'This student already has a placement at ' + w.name + ' (' + w.stage + '). Documents will stop being asked for and they leave the Ready list, but the placement stays. Press Save anyway to continue.';
  boxToggle(b, true);
  const sv = $('.modal-f .primary', m.el), pick = $('#f_placement_status', m.el);
  if (sv) { sv.textContent = 'Save anyway'; setTimeout(() => { try { sv.focus({ preventScroll: true }); } catch (x) {} }, 60); }   /* the button is off while it saves, so focus moves just after */
  if (pick) pick.addEventListener('change', () => { boxToggle(b, false); if (sv) sv.textContent = 'Save'; onReset(); }, { once: true });   /* a different choice starts again */
}
function tidyStudent(v) {
  if (v.email) v.email = v.email.toLowerCase();
  if (v.email2) v.email2 = v.email2.toLowerCase();
  if (v.phone) v.phone = cleanPhone(v.phone) || v.phone;
  if (v.phone2) v.phone2 = cleanPhone(v.phone2) || v.phone2;
  return v;
}
/* anyone already in Yatra with the same phone, the same email, or the same first and last name (exceptId leaves one person out, for edits) */
async function findDupes(v, exceptId) {
  const parts = [], two = await ctReady();
  Array.from(new Set([v.email, v.email2].filter(Boolean))).forEach(e => { parts.push('email.eq.' + encodeURIComponent(e)); if (two) parts.push('email2.eq.' + encodeURIComponent(e)); });
  if (v.phone && v.phone.length >= 8) parts.push('phone.eq.' + v.phone, 'phone2.eq.' + v.phone);
  if (v.first_name && v.last_name) parts.push('and(first_name.ilike.' + encodeURIComponent(safeQ(v.first_name)) + ',last_name.ilike.' + encodeURIComponent(safeQ(v.last_name)) + ')');
  if (!parts.length) return [];
  const rows = await sel('nex_students', 'select=id,first_name,last_name,email,phone,agent_id' + (two ? ',email2' : '') + (VS.ready ? ',class_visitor,course_type' : '') + ',phone2' + STU_ENR + '&deleted_at=is.null&or=(' + parts.join(',') + ')' + STU_ENRQ + '&limit=' + STU_READ).then(stuNewest);
  /* the same phone or email first, then the same name; the newest enrolment first in each */
  const ph = v.phone && v.phone.length >= 8 ? v.phone : '', em = [v.email, v.email2].filter(Boolean).map(ctLow), strong = r => (ph && (r.phone === ph || r.phone2 === ph)) || em.includes(ctLow(r.email)) || (!!r.email2 && em.includes(ctLow(r.email2)));
  return rows.filter(r => r.id !== exceptId).map((r, i) => [strong(r) ? 0 : 1, i, r]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, 6).map(x => x[2]);
}
/* Someone already in Yatra with the same email AND the same phone as a new lead (either of the two emails, either of the two phones). Add lead refuses these:
   a second record for the same person splits their payments and follow-ups. A looser match (only the phone, only the email, only the name) still just warns. */
async function findSameContact(v) {
  const two = await ctReady();
  const em = Array.from(new Set([v.email, v.email2].filter(Boolean))), ph = Array.from(new Set([v.phone, v.phone2].filter(x => x && x.length >= 8)));
  if (!em.length || !ph.length) return [];
  const eo = em.map(e => 'email.eq.' + encodeURIComponent(e)).concat(two ? em.map(e => 'email2.eq.' + encodeURIComponent(e)) : []).join(','), po = ph.map(p => 'phone.eq.' + encodeURIComponent(p) + ',phone2.eq.' + encodeURIComponent(p)).join(',');
  return sel('nex_students', 'select=id,first_name,last_name,email,phone' + STU_ENR + '&deleted_at=is.null&and=(or(' + eo + '),or(' + po + '))' + STU_ENRQ + '&limit=5').then(stuNewest);
}
/* the red "not added" box (the modal's own .nx-err look): no button overrides it, the person is opened instead */
function sameContactBox(m, d, edit) {
  const y = $('.nx-warnbox', m.el); if (y) y.remove();   /* the softer yellow warning is replaced */
  let b = $('.nx-samebox', m.el); if (!b) { b = document.createElement('div'); b.className = 'nx-err nx-samebox'; b.style.marginBottom = '12px'; $('.modal-b', m.el).prepend(b); }
  b.setAttribute('role', 'alert');
  b.innerHTML = '<b>' + (edit ? 'Not saved.' : 'Not added.') + '</b> ' + d.map(x => '<a href="#/students/' + x.id + '">' + esc(fullName(x)) + '</a> (' + esc(stuSay(x)) + ')').join(', ') + (d.length > 1 ? ' are' : ' is') + ' already in Yatra with this same email and phone. ' + (edit ? 'Two records for one person split their payments and follow-ups, so open them instead, or keep this person\'s own email or phone.' : 'Pick them in the box at the top, or open them, and add the new course there.');
}
/* New lead, a course they already have that cannot be restarted (nex_return_lead said no): why, and a link to the student. Nothing was saved. */
const RETURN_NO = { paid: 'It has been paid for, so it does not need follow-ups.', class_booked: 'A class is already booked or attended for it.', docs_completed: 'Their documents for it are already complete.', removed: 'That enrolment has just been removed. Refresh the page and try again.' };
function returnNoBox(m, s, reason, stage, book) {
  let b = $('.nx-returnbox', m.el); if (!b) { b = document.createElement('div'); b.className = 'nx-err nx-returnbox'; b.style.marginBottom = '12px'; $('.modal-b', m.el).prepend(b); }
  b.setAttribute('role', 'alert');
  b.innerHTML = '<b>Nothing was changed.</b> ' + esc(fullName(s)) + ' already has this course and it cannot be restarted. ' + esc(RETURN_NO[reason] || 'It is already at the status ' + (statusLabel('enrolment', stage) || stage || 'after enrolment') + '.') + ' <a href="#/students/' + s.id + '">Open ' + esc(fullName(s)) + '</a>, or choose another course.' + (book ? ' To book a class, open them and press Book class.' : '');
  try { b.scrollIntoView({ block: 'nearest' }); } catch (x) {}
}
/* the yellow "this looks like someone already in Yatra" box inside a form; the person presses Save again if it really is someone new */
function dupeBox(m, d, again) {
  let b = $('.nx-warnbox', m.el); if (!b) { b = document.createElement('div'); b.className = 'nx-warnbox'; b.style.marginBottom = '12px'; $('.modal-b', m.el).prepend(b); }
  b.innerHTML = 'This looks like someone already in Yatra: ' + d.map(x => '<a href="#/students/' + x.id + '">' + esc(fullName(x)) + '</a>' + ' (' + esc([stuSay(x), fmtPhone(x.phone), x.email, x.email2].filter(Boolean).join(' · ')) + ')').join(', ') + '. ' + again + ' if this is a different person.';
}
/* Phone and email. An Australian number has 10 digits (0… or 1300 / 1800, or +61 and 9); an overseas one starts with + or 00 and has 8 to 15 digits. Checked before tidyStudent, which takes the + off. 00 is saved as +. */
const EMAIL_OK = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
function checkPhone(raw, m, px) {
  const v = String(raw || '').trim().replace(/^00/, '+'), d = v.replace(/\D/g, '');
  if (/[a-z]/i.test(v) || !(/^(0[2-578]\d{8}|1[38]00\d{6})$/.test(cleanPhone(v)) || (v[0] === '+' && !d.startsWith('61') && d.length >= 8 && d.length <= 15))) { const e = new Error('That phone number does not look right. Use 10 digits, or start with + and the country code.'); e.fieldEl = $('#' + (px || 'f') + '_phone', m.el); throw e; }
  return v;
}
function checkEmail(v, m, px) { if (!EMAIL_OK.test(v)) { const e = new Error('That email does not look right. It should look like name@example.com.'); e.fieldEl = $('#' + (px || 'f') + '_email', m.el); throw e; } }
/* a second email must look like one and differ from the main one; px = the id prefix of the form's fields */
function checkEmail2(v, m, px) {
  if (!v.email2) return;
  const bad = !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.email2) ? 'That second email does not look right.' : v.email2 === v.email ? 'The second email is the same as the main one. Change it or leave it blank.' : '';
  if (bad) { const e = new Error(bad); e.fieldEl = $('#' + (px || 'f') + '_email2', m.el); throw e; }
}
/* The record's contact editor, opened with Edit on the person's own page: the one place contact details are changed. */
function editContact(s, enr) {
  let warned = false;
  const px = modalStack.length ? 'ec' : 'f';   /* on top of another form the ids must not repeat */
  const fields = studentFields(s).filter(f => f.k !== 'course_type' || personTakes(enr));
  fields.forEach(f => { if ((f.k === 'phone' || f.k === 'email') && f.value) f.required = true; });   /* one that is saved can be changed but not emptied; one that was never there does not stop a save */
  return openModal({ title: 'Edit contact', body: '<div class="nx-form">' + fields.map(f => fieldHtml(f, px)).join('') + '</div>',
    buttons: [{ label: 'Cancel', close: true }, { label: 'Save', primary: true, run: async m => {
      const v = readFields(fields, m.el, px);
      if (v.phone && cleanPhone(v.phone) !== cleanPhone(s.phone)) v.phone = checkPhone(v.phone, m, px);   /* only when it changed */
      if (v.email && v.email.toLowerCase() !== String(s.email || '').toLowerCase()) checkEmail(v.email, m, px);
      tidyStudent(v); checkEmail2(v, m, px);
      if ('course_type' in v && (v.course_type || null) === (s.course_type || null)) delete v.course_type;   /* unchanged: do not send it, so a stale form cannot clear a Course type saved at a class booking meanwhile */
      /* a new email or phone that puts this person on someone else's email AND phone is refused, as Add lead does (the database refuses it too). Someone they already shared both with before this edit is left out. */
      const s0 = tidyStudent({ email: s.email, email2: s.email2, phone: s.phone, phone2: s.phone2 });   /* the stored values tidied the same way as the form's, so a name-only edit is not taken for a contact change */
      if (['phone', 'phone2', 'email', 'email2'].some(k => (v[k] || '') !== (s0[k] || ''))) {
        const was = new Set((await findSameContact(s0)).map(x => x.id)), same = (await findSameContact(v)).filter(x => x.id !== s.id && !was.has(x.id));
        if (same.length) { sameContactBox(m, same, true); return false; }
      }
      if (!warned && ['first_name', 'last_name', 'phone', 'email', 'email2'].some(k => (v[k] || '') !== (s[k] || ''))) { const d = await findDupes(v, s.id); if (d.length) { warned = true; dupeBox(m, d, 'Press Save again'); return false; } }
      await upd('nex_students', 'id=eq.' + s.id, v); toast('Saved'); render();
    } }] });
}
/* the readiness probe is asked again first, so a one-off failure of the first probe does not hide the Placement status field */
let NL_OPENING = false;
async function newStudent() {
  if (NL_OPENING) return; NL_OPENING = true;   /* a fast second press must not open a second form */
  const days = bkUpcoming(null).catch(() => null);   /* the class days fill in after the form has opened; null = could not load, and the lead can still be added */
  try { await Promise.all([psReady(), cwReady(), feReady()]); return newStudentForm(days); } finally { NL_OPENING = false; }
}
/* Right after a lead is added without a qualification: ask which one. Without it the enrolment is only called "Enrolment" and has no document list.
   Cancel means "choose later". The fee follows the qualification's standard fee unless the enrolment already has one. */
function qualPrompt(s) {
  const f = [{ k: 'qualification_id', label: 'Qualification', type: 'select', options: REF.quals.filter(q => q.active), blank: 'Choose', required: true, full: true },
             { k: 'fee', label: 'Agreed fee ($)', type: 'number', full: true }];
  const m = formModal('Which qualification is ' + fullName(s) + ' enrolling in?', f, async v => {
    const cur = (await sel('nex_enrolments', 'select=id,fee,qualification_id&student_id=eq.' + s.id + '&deleted_at=is.null&order=created_at.desc&limit=1'))[0];
    if (cur && cur.qualification_id) { toast('A qualification is already set.'); return render(); }
    const patch = { qualification_id: v.qualification_id }; if (v.fee != null && !(cur && cur.fee != null)) patch.fee = v.fee;
    if (cur) await upd('nex_enrolments', 'id=eq.' + cur.id, patch);
    else await ins('nex_enrolments', Object.assign({ student_id: s.id, stage: 'checklist_sent', enrolled_on: sydToday(), year: new Date().getFullYear(), created_by: ME.name }, patch), true);
    toast('Qualification saved.'); render();
  }, 'Save qualification', '<p class="nx-help" style="margin:0 0 12px">Without a qualification the enrolment is just called "Enrolment" and has no document list. Press Cancel to choose later.</p>');
  standardFee(m, 'f_qualification_id', 'f_fee');
  return m;
}
/* the qualification a new lead gets when staff leave it empty: the AIN course */
function defaultQual() { return (REF.quals || []).find(q => q.active && q.code === 'AIN-PLACEHOLDER') || (REF.quals || []).find(q => q.active && /^AIN course/i.test(q.name || '')) || null; }
/* ---------- the New lead dialog ----------
   One wide card, laid out in groups so it fits a laptop screen without scrolling: Contact details and Book a class on the left, Source and course on the right,
   then a row for Outside Sydney, Placement status, Course type and the care work question, and the enrolment email tick in the footer.
   The fields are the same objects as before (fieldHtml / readFields, ids f_<key>), so the save, the lookup and the standard fee work as they did.
   Below 760px wide everything is one column. Closing it (X, Cancel, Escape, a click outside) asks first once anything has been typed. */
const NL_CONTACT = ['first_name', 'last_name', 'phone', 'email'], NL_MORE = ['email2', 'phone2'], NL_BOOK = ['class_day'], NL_ADDR = ['address', 'suburb', 'state', 'postcode'], NL_SOURCE = ['agent_id', 'referred_by', 'qualification_id', 'fee', 'class_needed'];
/* the words on the main button: who it adds, and the class day when one is picked */
const nlBtnText = (s, day) => (s ? 'Add to ' + fullName(s) : 'Add lead') + (day ? ' and book ' + bkDayShort(day) : '');
/* the reason inside a longer message, always ending in a full stop */
const nlWhy = e => ((e && e.message) || 'Something went wrong').replace(/([^.!?])$/, '$1.');
const NL_BOOK_AGAIN = ' Check their record, then press Book class.';
function newLeadModal(f, save) {
  const by = k => f.find(x => x && x.k === k), put = ks => ks.map(by).filter(Boolean).map(x => fieldHtml(x)).join('');
  const used = new Set(NL_CONTACT.concat(NL_MORE, NL_BOOK, NL_ADDR, NL_SOURCE, ['send_welcome']));
  const rest = f.filter(x => x && !used.has(x.k)).map(x => Object.assign({}, x, { full: false }));   /* Outside Sydney, Course type, Placement status */
  const more = NL_MORE.map(by).filter(Boolean), moreWord = more.length > 1 ? 'Add a second phone or email' : 'Add a second phone';
  const cw = CW.ready ? '<div class="nx-nl-cw" id="nlCw" hidden><span class="nx-lbl" id="nlCwL">Worked in aged care or disability care?</span><div class="nx-seg" role="group" aria-labelledby="nlCwL">' +
    CARE_WORK.map(o => '<button type="button" data-cw="' + o.key + '" aria-pressed="' + String(o.key === '') + '">' + esc(o.label) + '</button>').join('') + '</div><div class="nx-help" id="nlCwHelp" aria-live="polite"></div></div>' : '';
  const body = idBoxHtml('Type the name, phone and email. If they are already in Yatra, they show up here and their details fill in.') +
    '<div class="nx-nl-cols">' +
      '<section aria-labelledby="nlH1"><h4 class="nx-nl-h" id="nlH1">Contact details</h4><div class="nx-form">' + put(NL_CONTACT) + '</div>' +
        '<div class="nx-nl-book" role="group" aria-labelledby="nlH4"><h4 class="nx-nl-h" id="nlH4">Book a class</h4>' + put(NL_BOOK) + '<div aria-live="polite"><div class="nx-note nx-note-in" id="nlDayNote" hidden>' + ico('info') + '<span>Class needed is set to No class needed. You can still book them.</span></div></div></div>' +
        (more.length ? '<button type="button" class="nx-nl-more" id="nlMore" aria-expanded="false" aria-controls="nlMoreBox">' + ico('plus') + '<span>' + esc(moreWord) + '</span></button>' +
          '<div class="nx-form nx-nl-morebox" id="nlMoreBox" hidden>' + more.map(x => fieldHtml(x)).join('') + '</div>' : '') + '</section>' +
      '<section aria-labelledby="nlH2"><h4 class="nx-nl-h" id="nlH2">Source and course</h4><div class="nx-form nx-nl-src">' + put(NL_SOURCE) + '</div></section>' +
    '</div>' +
    '<section class="nx-nl-opts" id="nlAddr" aria-labelledby="nlH5"><h4 class="nx-nl-h" id="nlH5">Address (optional)</h4><div class="nx-form nx-nl-addr">' + put(NL_ADDR) + '</div></section>' +
    '<section class="nx-nl-opts" aria-labelledby="nlH3"><h4 class="nx-nl-h" id="nlH3">Placement and documents</h4><div class="nx-form nx-nl-optgrid">' + rest.map(x => fieldHtml(x)).join('') + '</div>' + cw + '</section>';
  const m = openModal({ title: 'New lead', wide: true, hold: true, body,
    buttons: [{ label: 'Cancel', close: true }, { label: 'Add lead', primary: true, run: async m => save(readFields(f, m.el), m) }] });
  m.el.classList.add('nx-nlm');
  m.sb = sbBind(m.el);
  /* someone new needs a phone and an email (checked in save()). Someone already in Yatra needs neither, and their address is on their record, so those fields go. */
  m.nlNeed = on => {
    [['phone', 'Phone'], ['email', 'Email']].forEach(([k, l]) => { const i = $('#f_' + k, m.el); $('label[for="f_' + k + '"]', m.el).textContent = on ? l + ' *' : l; if (on) i.setAttribute('aria-required', 'true'); else i.removeAttribute('aria-required'); });
    $('#nlAddr', m.el).hidden = !on; m.sb.off(!on);
  };
  m.nlNeed(true);
  /* the enrolment email tick sits in the footer, on the left of the buttons; it is off until an email is typed */
  const wf = by('send_welcome'), foot = $('.modal-f', m.el);
  if (wf && foot) {
    foot.insertAdjacentHTML('afterbegin', '<div class="nx-nl-mail">' + fieldHtml(Object.assign({}, wf, { full: false })) + '</div>');
    const tick = $('#f_send_welcome', m.el), mail = $('#f_email', m.el), help = $('.nx-nl-mail .nx-help:not(.nx-lockhelp)', m.el);
    const sync = () => {
      if (wf.locked || !tick || !mail) return;
      const ok = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail.value.trim());
      tick.disabled = !ok; if (!ok) tick.checked = false;
      if (help) help.textContent = ok ? 'Emails the steps and documents list once the lead is added.' : 'Type an email address to send the enrolment email.';
    };
    if (mail) { mail.addEventListener('input', sync); mail.addEventListener('change', sync); }   /* the lookup fills the email without an input event, so it calls m.nlSync too */
    m.nlSync = sync; sync();
  }
  /* the second phone and email: hidden behind a link until needed */
  const mb = $('#nlMore', m.el), box = $('#nlMoreBox', m.el);
  /* Remove empties the two fields, so nothing hidden is saved and no error can land on a hidden field */
  if (mb && box) mb.onclick = () => {
    const open = box.hidden; box.hidden = !open; mb.setAttribute('aria-expanded', String(open)); $('span', mb).textContent = open ? 'Remove the second contact' : moreWord; mb.classList.toggle('is-open', open);
    if (open) { const i = $('input', box); if (i) i.focus(); }
    else { $$('input', box).forEach(i => { i.value = ''; i.removeAttribute('aria-invalid'); }); $$('.nx-ferr', box).forEach(x => x.remove()); }
  };
  /* a class day is picked: how many seats, a note when no class is needed, and Course type becomes required (dataset.txt is the label psCourseLock puts back) */
  const dy = $('#f_class_day', m.el), cn = $('#f_class_needed', m.el), ct = $('#f_course_type', m.el), ctL = ct && $('label', ct.parentElement), ctL0 = ctL ? ctL.textContent : '';
  const dayPaint = () => {
    const days = m.days, d = (days || []).find(x => x.id === dy.value), left = d ? d.seats - d.taken : 0;
    $('.nx-help', dy.parentElement).textContent = days === undefined ? 'Optional. You can add the lead without waiting for these.' : !days ? 'Could not load the class days. You can still add the lead and book them from their record.' : !days.length ? 'No upcoming class days yet. Add one on the First Aid and CPR page.'
      : !d ? 'Optional. Pick a day to book them in when you add the lead.' : left > 0 ? 'They take ' + (left === 1 ? 'the last seat' : 'one of the ' + left + ' seats left') + ' when you press the button.' : 'This class is full. You will be asked before they go on the waiting list.';
    $('#nlDayNote', m.el).hidden = !(d && cn && cn.value === 'none');
    if (!ctL) return;
    ctL.dataset.txt = ctL0 + (d ? ' *' : ''); if (!ct.disabled) ctL.textContent = ctL.dataset.txt;
    ctL.classList.toggle('is-need', !!d);
    if (d) ct.setAttribute('aria-required', 'true'); else { ct.removeAttribute('aria-required'); ct.removeAttribute('aria-invalid'); $$('.nx-ferr', ct.parentElement).forEach(x => x.remove()); }
  };
  if (dy) { dy.addEventListener('change', dayPaint); if (cn) cn.addEventListener('change', dayPaint); dayPaint(); }
  /* m.days: undefined while they load, then the upcoming class days, or null when they could not be loaded. The list stays reachable while loading (so focus is never lost), with nothing to pick in it.
     Only this list and its help line change when they arrive: nothing typed is touched. */
  /* Class day, Class needed, Course type and Placement status show only for a course that has them (courseTakes). Hidden, the class day is emptied, so nobody is booked by accident. */
  const tq = $('#f_qualification_id', m.el), pl = $('#f_placement_status', m.el), bookBox = $('.nx-nl-book', m.el); let plMine = false;
  if (pl) pl.addEventListener('change', () => { plMine = true; });
  const takesPaint = () => {
    const t = courseTakes(tq && tq.value);
    [bookBox, cn && cn.parentElement, ct && ct.parentElement].forEach(b => { if (b) b.hidden = t === 'none'; });
    const h3 = $('#nlH3', m.el); if (h3) h3.textContent = t === 'both' ? 'Placement and documents' : 'Other';
    if (t === 'none' && dy && dy.value) { dy.value = ''; dy.dispatchEvent(new Event('change')); }
    if (pl) { pl.parentElement.hidden = t !== 'both'; if (!plMine && !pl.disabled) pl.value = plcStart(tq && tq.value); }
  };
  if (tq) { tq.addEventListener('change', takesPaint); takesPaint(); }
  m.nlDays = v => {
    if (m.gone || !dy) return;
    m.days = v; dy.removeAttribute('aria-busy');
    dy.innerHTML = selectOpts((v || []).map(s => ({ id: s.id, label: bkDayLabel(s) })), '', 'Not yet'); dayPaint();
  };
  /* the care work question shows for a course whose document list has care work documents (an empty choice means the AIN course) */
  const q = $('#f_qualification_id', m.el), cwBox = $('#nlCw', m.el);
  m.cw = '';
  const cwPaint = () => {
    if (!cwBox) return;
    const docs = m.nlExisting && !(q && q.value) ? [] : careWorkDocs(nlGroup(q ? q.value : ''));   /* someone already in Yatra is never given a course by default */
    cwBox.hidden = !docs.length;
    $$('[data-cw]', cwBox).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.cw === m.cw)));
    const names = docs.map(t => t.name.trim()).join(' and ');
    $('#nlCwHelp', cwBox).textContent = !docs.length ? '' : m.cw === 'yes' ? 'Also needed: ' + names + '.' : m.cw === 'no' ? names + ' will not be asked for.' : names + ' stay optional until someone asks.';
  };
  if (cwBox) { cwBox.onclick = e => { const b = e.target.closest('[data-cw]'); if (!b) return; m.cw = b.dataset.cw; cwPaint(); }; if (q) q.addEventListener('change', cwPaint); cwPaint(); }
  /* someone already in Yatra was picked (or unpicked): the course has to be chosen. Unpicking puts the form back as it was. */
  const blank0 = q && q.options[0] ? q.options[0].textContent : '', lbl = q && $('label[for="f_qualification_id"]', m.el), lbl0 = lbl ? lbl.textContent : '';
  /* the course picked is one they already have: that enrolment is restarted, not doubled, and the form says so before saving */
  let mine = [], ask = 0;
  const same = document.createElement('div'); same.className = 'nx-help'; same.id = 'nlSame'; same.setAttribute('aria-live', 'polite'); same.hidden = true; if (q) q.insertAdjacentElement('afterend', same);
  const samePaint = () => {
    const box = $('.nx-returnbox', m.el); if (box) box.remove();   /* the refusal was about another person or course */
    const e = q && q.value ? mine.find(x => x.qualification_id === q.value) : null;
    same.hidden = !e; same.textContent = e ? 'They already have this course. That enrolment will be restarted from today with new follow-ups. Its fee, placement status and class needed stay as they are.' : '';
  };
  if (q) q.addEventListener('change', samePaint);
  m.nlExist = s => {
    const ex = !!s, my = ++ask;
    mine = []; samePaint();
    if (ex && FE.ready) sel('nex_enrolments', 'select=id,qualification_id&student_id=eq.' + s.id + '&deleted_at=is.null').then(r => { if (my === ask) { mine = r; samePaint(); } }).catch(() => {});   /* only the note: saving asks again */
    if (!!m.nlExisting === ex) return;
    m.nlExisting = ex; if (m.nlNeed) m.nlNeed(!ex); clearErr(m);   /* "Choose the course" must not stay up for someone it no longer applies to */
    if (q && q.options[0]) q.options[0].textContent = ex ? 'Choose the course' : blank0;
    if (lbl) lbl.textContent = ex ? lbl0 + ' *' : lbl0;
    if (q) { if (ex) q.setAttribute('aria-required', 'true'); else { q.removeAttribute('aria-required'); q.removeAttribute('aria-invalid'); } }
    cwPaint();
  };
  /* ask before throwing away what was typed. A close that comes from a save (the Add lead button is busy then) goes straight through. */
  const snap = () => JSON.stringify($$('input,select,textarea', m.el).map(x => x.type === 'checkbox' ? x.checked : x.value).concat(m.cw));
  let base = null; setTimeout(() => { base = snap(); }, 0);
  const close = m.close.bind(m);
  m.close = () => {
    const add = $('.modal-f .nx-btn.primary', m.el);
    if (m.asking) return;   /* the question is already up */
    if (m.gone || base === null || (add && add.classList.contains('busy')) || snap() === base) return close();
    m.asking = true;
    /* close once the question has gone, so focus goes back to the New lead button */
    confirmBox('Discard this lead?', 'What you typed in New lead is not saved.', 'Discard').then(ok => { m.asking = false; if (ok) setTimeout(close, 180); });
  };
  return m;
}
/* the doc group of the qualification chosen on New lead; an empty choice is the AIN course the lead is given (defaultQual) */
function nlGroup(qid) { const q = qid ? (REF.quals || []).find(x => x.id === qid) : defaultQual(); return q ? q.doc_group || '' : ''; }
/* the care work answer on New lead: true / false, or null for Not asked yet, for a form without the question, or for a course with no care work documents */
function nlCareWork(m, qid) { return m && m.cw && careWorkDocs(nlGroup(qid)).length ? cwVal(m.cw) : null; }
/* queue the enrolment email for a person just added, or added again, and give the words for the message after saving. The lead is already saved, so a problem here is only told. */
async function queueWelcomeNote(id, email) {
  if (!email) return ' No email address, so the enrolment email was not sent.';
  try { await api('rpc/nex_queue_welcome', { method: 'POST', body: { p_student: id } }); return ' The enrolment email is queued to send.'; } catch (e) { return ' The enrolment email could not be queued: ' + e.message; }
}
/* book the person New lead just saved, against that enrolment. Their second email is used only when it is their only one. */
async function nlBook(p, day, enrolmentId) {
  if (!enrolmentId) throw new Error('The new enrolment could not be read back.');
  await bkInsert(p, day.id, { enrolmentId, second: ctTxt(p.email) ? '' : ctTxt(p.email2) });
}
/* something after the save failed: close the form first (an error shown in it would close with it), open their record, then say it */
function nlOpen(m, id, msg) { m.close(); go('#/students/' + id); setTimeout(() => showError(new Error(msg)), 350); }
/* loading: a promise of the upcoming class days (bkUpcoming), or of null when they could not be loaded. The form does not wait for it. */
function newStudentForm(loading) {
  const base = studentFields(), by = k => base.find(x => x.k === k);
  const f = [by('first_name'), by('last_name'), by('phone'), by('email'), by('email2'), by('phone2'), by('agent_id'), by('referred_by')].filter(Boolean).concat(sbFields({}), [
    { k: 'class_day', label: 'Class day', type: 'select', options: [], blank: 'Loading class days…', help: ' ' },   /* filled by m.nlDays; the help line is written by dayPaint */
    { k: 'qualification_id', label: 'Qualification', type: 'select', options: REF.quals.filter(q => q.active), blank: defaultQual() ? defaultQual().name + ' (if left empty)' : 'Add later' },
    { k: 'fee', label: 'Agreed fee ($)', type: 'number' },
    { k: 'class_needed', label: 'Class needed', type: 'select', options: CLASS_NEED, value: 'full', blank: 'Choose', required: true, help: 'Any class booking they already have stays as it is.' },
    by('outside_sydney'),
    ...[by('course_type')].filter(Boolean),
    ...(PS.plc ? [placementStatusField({}, true)] : []),
    { k: 'send_welcome', label: 'Send the enrolment email', type: 'check', value: false, full: true, help: 'Emails the steps and documents list once the lead is added. Needs an email address.', locked: canWelcomeMail() ? '' : LOCK.welcome }
  ]);
  let warned = false, existing = null, lk = null;
  const save = async (v, m) => {
    existing = lk ? lk.get() : null;
    const { qualification_id, fee, send_welcome, placement_status, class_needed, class_day, address, suburb, state, postcode, ...stu } = v;
    const today = sydToday(), day = class_day ? (m.days || []).find(s => s.id === class_day) || null : null;   /* the enrolment is always dated today */
    const cwAns = nlCareWork(m, qualification_id);   /* the care work answer (true / false), or null when it was not asked or the course has no care work documents */
    const stage = 'checklist_sent';   /* every new lead starts here (the form used to ask; Class needed took that place) */
    /* Placement status belongs to the enrolment. Outside Sydney and Course type (Full course / Class only) stay on the person, so they are in stu.
       Saving any of them sends and queues no email: the placement email is only ever offered later, once the student has paid (see psPlacementState in pl-placement.js). */
    const takes = courseTakes(qualification_id); if (takes === 'none') delete stu.course_type;
    const psx = {}; if (takes !== 'both') { if (PS.plc) psx.placement_status = 'confirmed_no_plc'; } else if (placement_status !== undefined) psx.placement_status = placement_status || 'plc_interested';   /* nothing chosen = Yes */
    if (takes === 'none') psx.class_needed = 'none'; else if (class_needed && class_needed !== 'full') psx.class_needed = class_needed;   /* 'full' is the database default */
    if (cwAns != null) psx.care_work = cwAns;   /* only Yes or No is sent: Not asked yet is the database default (null) */
    const psAny = !!((psx.placement_status && psx.placement_status !== 'plc_interested') || psx.class_needed || psx.care_work != null);
    if (stu.course_type == null) delete stu.course_type;
    const needType = () => { if (day && PS.ready && !stu.course_type) throw fieldError('course_type', 'Choose Full course or Class only.'); };   /* asked only when booking, as Book class does */
    if (existing) {
      /* they are already in Yatra: a new enrolment for the course staff picked, dated today, or the one they already have in that course, restarted (a person has one live enrolment per course). The database starts its follow-ups and puts them at the top of Leads (nex_enrolment_new_cycle). */
      if (!qualification_id) throw fieldError('#f_qualification_id', 'Choose the course they are enrolling in.');
      /* with a class day, every check comes before the first write */
      let had = null;   /* their Course type on record, once it has been read */
      if (day) {
        if (PS.ready) { try { had = await psCourseOf(existing.id); } catch (e) { throw new Error('Could not check Course type. Try again.'); } if (!had.type) needType(); }
        if (await bkOnDay(existing.id, day.id)) throw fieldError('class_day', fullName(existing) + ' is already booked on that day.');
        if (!(await bkFullOk(day))) return false;
      }
      const have = FE.ready ? (await sel('nex_enrolments', 'select=id,stage&student_id=eq.' + existing.id + '&qualification_id=eq.' + qualification_id + '&deleted_at=is.null&limit=1'))[0] : null, saved = [];
      let done = '', eid = have && have.id, miss = '';
      if (have) {   /* its fee, placement status and class needed are not touched */
        const r = await (await api('rpc/nex_return_lead', { method: 'POST', body: { p_enrolment: have.id } })).json();
        if (!r || !r.ok) { returnNoBox(m, existing, r && r.reason, have.stage, !!day); return false; }
        done = r.reason === 'already' ? fullName(existing) + ' was already started on this course today, so nothing new was made.' : 'Restarted the enrolment ' + fullName(existing) + ' already had.' + (day ? '' : r.reason === 'same_day' ? ' The follow-ups are on the other course added today.' : r.reason === 'same_day_none' ? ' No follow-ups were started, because the main course added today has none open.' : ' New follow-ups have started.');   /* booking a class stops them, so then they are not mentioned */
      } else { saved.push('a new enrolment'); const en = await ins('nex_enrolments', Object.assign({ student_id: existing.id, qualification_id, fee, stage, enrolled_on: today, year: Number(today.slice(0, 4)), created_by: ME.name }, psx), !day); eid = en && en.id; }
      try {
        if (stu.outside_sydney && !((await sel('nex_students', 'select=outside_sydney&id=eq.' + existing.id))[0] || {}).outside_sydney) { await upd('nex_students', 'id=eq.' + existing.id, { outside_sydney: true }); saved.push('Outside Sydney'); }
        if (stu.course_type && !(had || await psCourseOf(existing.id)).type) { await psSaveCourse(existing.id, stu.course_type); saved.push('Course type'); }   /* a Course type already on their record is kept */
        if (day) await nlBook(existing, day, eid);   /* the details on their record, not what was typed */
      } catch (e) { if (!day) throw e; miss = 'The enrolment was saved, but the class was not booked: ' + nlWhy(e) + NL_BOOK_AGAIN; }
      const mailNote = send_welcome ? await queueWelcomeNote(existing.id, existing.email) : '';   /* someone already in Yatra: it goes to the address on their record */
      if (miss) return nlOpen(m, existing.id, miss + mailNote);
      toast((done ? done + (saved.length ? ' Saved ' + saved.join(', ') + '.' : '') : saved.length ? 'Added to ' + fullName(existing) + ': saved ' + saved.join(', ') + '.' : 'Opened ' + fullName(existing)) + (day ? ' Booked into class on ' + bkDayShort(day) + '.' : '') + mailNote); go('#/students/' + existing.id); return;
    }
    if (!stu.first_name) { const e = $('#f_first_name', m.el); if (e) { e.setAttribute('aria-invalid', 'true'); try { e.focus(); } catch (x) {} } throw new Error('First name is required.'); }
    if (!stu.phone) throw fieldError('phone', 'Phone is required.');
    stu.phone = checkPhone(stu.phone, m);
    if (!stu.email) throw fieldError('email', 'Email is required.');
    checkEmail(stu.email, m);
    needType(); tidyStudent(stu); checkEmail2(stu, m);
    const same = await findSameContact(stu);
    if (same.length) { sameContactBox(m, same); return false; }   /* same email and phone: no second lead, and pressing the button again does not get past it */
    if (!warned) {
      const d = await findDupes(stu);
      if (d.length) { warned = true; dupeBox(m, d, 'Press ' + nlBtnText(null, day) + ' again'); return false; }
    }
    if (!(await bkFullOk(day))) return false;   /* someone new cannot be on that day already */
    warned = false;   /* if the insert fails, the next press runs every check again */
    /* the first contact date is the day the lead is added. The follow-ups (1st, 2nd, 3rd, due 2, 4 and 6 days after today) are started by the database when the enrolment below is saved,
       for whoever added it; a class booking stops them again. */
    const s = await ins('nex_students', Object.assign(stu, { created_by: ME.name, first_contact_on: today }));
    /* the lead is saved. From here a problem never leaves the form open, because pressing the button again would add them twice: it is told on their record instead */
    const bad = []; let en = null, enOk = true;
    const addr = Object.fromEntries(Object.entries({ address, suburb, state, postcode }).filter(x => x[1]));
    if (Object.keys(addr).length) {
      try {
        await api('rpc/nex_save_details', { method: 'POST', body: { p_student: s.id, p: addr } });
        /* the database has just set the tick from the postcode; the one changed by hand wins */
        if (m.sb && m.sb.hand()) { try { await upd('nex_students', 'id=eq.' + s.id, { outside_sydney: !!stu.outside_sydney }); } catch (e) { bad.push('The lead and the address were saved, but your change to the Outside Sydney tick was not: ' + nlWhy(e) + ' Press Edit on their record to set it.'); } }
      } catch (e) { bad.push('The lead was added, but the address was not saved: ' + nlWhy(e) + ' Press Edit personal details on their record to add it.'); }
    }
    /* before followup-per-enrolment.sql has run the database starts nothing for a new lead, so it is asked to here, from today, as before */
    if (!FE.ready) { try { await api('rpc/nex_start_lead_cycle', { method: 'POST', body: { p_student: s.id, p_first: today, p_assignee: ME.name } }); } catch (e) { bad.push('The lead was added, but the follow-ups could not be started: ' + nlWhy(e) + ' Press Start follow-ups on their record.'); } }
    /* a brand-new lead with no qualification chosen gets the AIN course (and its standard fee), so the enrolment is never empty. Someone already in Yatra is not given one: that branch is above. */
    const dq = !qualification_id ? defaultQual() : null, qid = qualification_id || (dq && dq.id) || null, efee = (fee == null && dq && dq.default_fee != null) ? Number(dq.default_fee) : fee;
    if (qid || efee != null || stage || psAny) {
      try { en = await ins('nex_enrolments', Object.assign({ student_id: s.id, qualification_id: qid, fee: efee, stage, enrolled_on: today, year: Number(today.slice(0, 4)), created_by: ME.name }, psx), !day); }
      catch (e) { enOk = false; bad.push('The lead was added, but the enrolment was not saved' + (day ? ' and the class was not booked' : '') + ': ' + nlWhy(e) + ' Check their record, then press Enrolment to add it' + (day ? ' and Book class.' : '.') + (send_welcome ? ' The enrolment email was not sent.' : '')); }
    }
    let booked = false;
    if (day && enOk) { try { await nlBook(Object.assign({}, stu, { id: s.id }), day, en && en.id); booked = true; } catch (e) { bad.push('The lead was added, but the class was not booked: ' + nlWhy(e) + NL_BOOK_AGAIN); } }
    const mailNote = send_welcome && enOk ? await queueWelcomeNote(s.id, stu.email) : '';
    if (!enOk || (day && !booked)) return nlOpen(m, s.id, bad.join(' ') + mailNote);
    toast('Lead added' + (dq ? ' with the ' + dq.name + '. Change it on the enrolment if it is a different course.' : '.') + (booked ? ' Booked into class on ' + bkDayShort(day) + '.' : '') + mailNote);
    if (bad.length) return nlOpen(m, s.id, bad.join(' '));
    go('#/students/' + s.id);
    if (!qid) setTimeout(() => qualPrompt(s), 350);   /* no qualification at all (the AIN course is missing from the list): ask for it straight away */
  };
  /* first name is checked in save() so that picking an existing person does not need it */
  f.find(x => x.k === 'first_name').required = false; f.find(x => x.k === 'first_name').label = 'First name *';
  const m = newLeadModal(f, save);
  /* the one place the main button gets its words */
  const dy = $('#f_class_day', m.el), btn = () => { const b = $('.modal-f .nx-btn.primary', m.el); if (b) b.textContent = nlBtnText(lk && lk.get(), (m.days || []).find(s => s.id === (dy && dy.value))); };
  if (dy) dy.addEventListener('change', btn);
  standardFee(m, 'f_qualification_id', 'f_fee');
  lk = identityLookup(m, { ids: { phone: 'f_phone', email: 'f_email', first: 'f_first_name', last: 'f_last_name' }, onChange: s => { if (m.nlSync) m.nlSync(); if (m.nlExist) m.nlExist(s); psCourseLock(m, s ? s.id : null, 'f_course_type'); btn(); } });
  if (dy) dy.setAttribute('aria-busy', 'true');
  Promise.resolve(loading).then(m.nlDays);
  return m;
}

/* ---------- Student record ---------- */
/* A person's record opens on Overview, the first tab. Saving something redraws the page and stays on the tab being used; opening someone else starts on Overview again.
   next: a link that wants another tab this once (a name on the Placement lists opens Placement). */
const SR = { tab: 'details', id: null, next: '' };
function srOpen(id) { if (id !== SR.id) ACT.who = 'all'; if (SR.next || id !== SR.id) SR.tab = SR.next || 'details'; SR.id = id; SR.next = ''; }
route(/^\/students\/([0-9a-f-]{36})$/, async m => {
  const id = m[1], readAt = Date.now(); srOpen(id);
  const [two] = await Promise.all([ctReady(), feReady(), psReady(), cwReady(), dsReady(), payMovesReady().then(ok => ok ? payTransferReady() : false).catch(() => false), payStatusReady().catch(() => false)]);   /* payStatusReady: which payment tags the list offers. psReady: the Placement status item on the enrolment card shows for everyone, not only the Placement team */
  const [stu, det, enr, pays, books, followups, tasks, ppRows, facs] = await Promise.all([
    sel('nex_students', 'select=*&id=eq.' + id), api('rpc/nex_get_details', { method: 'POST', body: { p_student: id } }).then(r => r.json()).catch(e => ({ failed: e })),   /* a student that is gone makes this fail first: say "not found" below, not "could not load" */
    sel('nex_enrolments', 'select=*&student_id=eq.' + id + '&deleted_at=is.null&order=enrolled_on.desc.nullslast,created_at.desc'),
    sel('nex_payments', 'select=*&student_id=eq.' + id + '&order=paid_on.desc.nullslast'),
    sel('nex_class_bookings', 'select=*,nex_class_sessions(class_date,kind)&student_id=eq.' + id),
    sel('nex_followups', 'select=*&student_id=eq.' + id + '&order=created_at.desc'),
    sel('nex_tasks', 'select=*&student_id=eq.' + id + '&status=neq.done&order=due_on.asc.nullslast').catch(() => []),
    sel('nex_placement_profile', 'select=*&student_id=eq.' + id).catch(() => []),
    facilityOptions().catch(() => [])
  ]);
  const s = stu[0]; if (!s) return empty('Student not found', 'They may have been archived.');
  await pdMark(pays).catch(() => {});   /* the Possible duplicate tags */
  if (det && det.failed) throw det.failed;   /* the student is there, so a real failure (closed, no access) still shows as before */
  books.forEach(b => { b.nex_students = s; ctApplyBooking(b); });   /* their bookings show and send with the details on this record */
  /* the sensitive details come through a function that logs who looked (admins see this) and stops bulk opening */
  const limited = !!(det && det.limited), d = (det && det.details) || {};
  const eids = enr.map(e => e.id);
  const [queue, refunds, reqs, plcs, hist, docs, welcome, notes, twins, plcMail, plcLog, confMail, formLog, pevents, pnewest, ppending, psInfo, formRows, minPaid, problems, fuMails, courseOk, nameOk] = await Promise.all([
    eids.length ? sel('nex_payment_queue', 'select=*&enrolment_id=in.' + inList(eids)) : [],
    eids.length ? sel('nex_refunds', 'select=*&enrolment_id=in.' + inList(eids) + '&order=refunded_on.desc') : [],
    eids.length ? sel('nex_placement_requests', 'select=*,nex_facilities(name)&enrolment_id=in.' + inList(eids) + '&order=created_at.desc') : [],
    eids.length ? sel('nex_placements', 'select=*,nex_facilities(name)&archived_at=is.null&enrolment_id=in.' + inList(eids) + '&order=created_at.desc') : [],
    eids.length ? sel('nex_status_history', 'select=*&entity_id=in.' + inList(eids) + '&order=changed_at.desc&limit=40') : [],
    eids.length ? sel('nex_enrolment_docs', 'select=*&enrolment_id=in.' + inList(eids)).catch(() => []) : [],
    sel('nex_welcome_mail', 'select=status,to_email,sent_at,last_error,created_by,attempts&student_id=eq.' + id).catch(() => []),   /* the enrolment email sent when the lead was added */
    sel('nex_student_notes', 'select=*&student_id=eq.' + id + '&order=created_at.desc&limit=200').catch(() => []),   /* notes staff typed on the Overview tab */
    sel('nex_name_twins', 'select=twin_id&student_id=eq.' + id).then(async t => t.length ? sel('nex_students', 'select=id,first_name,last_name,email,phone,student_no' + (VS.ready ? ',class_visitor' : '') + ',nex_student_paid(paid_total)' + STU_ENR + '&deleted_at=is.null&id=in.' + inList(t.map(x => x.twin_id)) + STU_ENRQ).then(stuNewest) : []).catch(() => []),   /* same-name card */
    sel('nex_placement_doc_mail', 'select=to_email,created_by,updated_by,updated_at&status=eq.sent&student_id=eq.' + id).catch(() => []),   /* placement checklist emails sent from the Placement box */
    sel('nex_placement_email_log', 'select=to_email,created_by,updated_by:created_by,updated_at:created_at&status=eq.sent&student_id=eq.' + id).catch(() => []),   /* ...and from this page (table is made by scripts/sql/email-resend-team-lock.sql) */
    books.length ? sel('nex_class_confirm_mail', 'select=booking_id,created_by,updated_by,updated_at&status=eq.sent&booking_id=in.' + inList(books.map(b => b.id))).catch(() => []) : [],   /* class confirmation emails */
    sel('nex_enrolment_form_log', 'select=qualification,created_at&student_id=eq.' + id + '&order=created_at.desc&limit=5').catch(() => []),
    PAYM.ok ? sel('nex_payment_events', 'select=*&or=(from_student_id.eq.' + id + ',to_student_id.eq.' + id + ')&order=created_at.desc,id.desc&limit=100').catch(() => []) : [],   /* moves, voids, restores and deletes of this student's payments (table is made by scripts/sql/payment-moves-1-schema.sql) */
    PAYM.ok && pays.length ? pmNewest(pays.map(x => x.id)).catch(() => ({})) : {},   /* the newest entry of each payment shown (Restore and Move back), however long the Activity list is */
    PAYT.ok && pays.length ? pmPendingOf(pays.map(x => x.id)).catch(() => ({})) : {},   /* payments waiting for a transfer check: they show that instead of their buttons (pmButtons reads PMT.byPay) */
    psRecordLoad(id).catch(() => null),   /* paid and minimum, for the placement email hint (Placement team and admins only; null until the SQL has been run) */
    sel('nex_enrolment_form_rows', 'select=log_id&student_id=eq.' + id + '&limit=1').catch(() => []),   /* has the enrolment form been recorded? Only people with FormCraft access can see this, and they are the only ones shown the button */   /* the course the student picked on the Google enrolment form (the column is made by scripts/sql/forms-slip-in-yatra.sql) */
    (typeof btMin === 'function' ? btMin() : Promise.resolve(500)).catch(() => 500),   /* the placement minimum: a follow-up is about payment only while the student has paid less than this */
    DS.ready && eids.length ? sel('nex_doc_problems', 'select=*&enrolment_id=in.' + inList(eids)).catch(e => { if (e && e.status === 404) { dsOff(); return []; } return null; }) : [],   /* documents with a problem. null: could not be read, which the list says */
    sel('nex_email_log', 'select=*&kind=in.(lead_followup,offer_ny2027,cash_receipt)&student_id=eq.' + id + '&order=sent_at.desc&limit=50').catch(() => []),   /* follow-up emails: what was sent, and what Yatra wrote */
    sel('nex_course_checks', 'select=said,ours,checked_by,checked_at&student_id=eq.' + id).then(r => r[0] || null, () => undefined),   /* "Checked, it's correct" on the course warning. undefined: could not be read, so no button */
    sel('nex_name_checks', 'select=said,ours,checked_by,checked_at&student_id=eq.' + id).then(r => r[0] || null, () => undefined),   /* "Checked ID, name is right" on the name warning. undefined: could not be read (or name-checked.sql is not in yet), so no button */
  ]);
  const main = enr[0] || {};
  const idx = PATH.indexOf(main.stage);
  const grossPaid = sumCourse(pays);   /* class and renewal money does not make anyone a Student */
  const isStudent = grossPaid >= STUDENT_MIN, kind = vsKind(s, isStudent), isVis = kind[0] === 'Class visitor', home = isStudent ? ['#/students', 'Students'] : isVis ? ['#/visitors', 'Class visitors'] : ['#/leads', 'Leads'];
  const totalPaid = grossPaid - refunds.reduce((t, r) => t + Number(r.amount), 0);   /* everything they ever paid: placement and follow-ups go by this */
  const mny = courseMoney(enr, enr, pays), linePaid = sumCourse(pays.filter(mny.has)) - refunds.filter(mny.has).reduce((t, r) => t + Number(r.amount), 0);   /* the Paid and fee line: the open course only */
  const payLine = mny.fee || linePaid ? money(linePaid) + ' of ' + money(mny.fee) : '';
  const ctx = { pp: ppRows[0] || null, facs, s, d, limited, formText: (det && det.form) || '', formAt: (det && det.form_at) || null, enr, pays, books, followups: followups.filter(f => f.kind !== 'moved_to_task'), tasks, queue, refunds, reqs, plcs, hist, docs, problems: problems || [], probsBad: !problems, readAt, pevents, fuMails, courseOk, nameOk, pnewest, isStudent, welcome: welcome[0] || null, notes, plcMail, plcLog, confMail, formLog, psInfo, hasForm: !!(formRows && formRows.length), paidNet: totalPaid, minPaid };

  afterRender(() => { bindStudent(ctx); $('#srTab').addEventListener('click', e => { const b = e.target.closest('[data-fm]'); if (b) fmOpen((fuMails || []).find(x => x.id === b.dataset.fm), fullName(s)); }); setNav(isStudent ? '!/students' : isVis ? '!/firstaid' : '!/leads'); });
  const fact = (k, v) => '<div><dt>' + k + '</dt><dd>' + (v || '<span class="nx-muted">–</span>') + '</dd></div>';
  /* New look: the same facts again, in a property panel at the top of the side column, with an icon per label. Only the New look shows it
     (and hides the facts row in the header card), so the older record page is unchanged. */
  const QF_ICO = { 'Email': 'mail', 'Second email': 'mail', 'Phone': 'phone', 'Agent': 'users', 'Referred by': 'link', 'Paid and fee': 'cash', 'Added': 'calendar', 'First contact': 'clock', 'Stage': 'flag' };
  const qfact = (k, v) => '<div><dt>' + ico(QF_ICO[k] || 'info') + '<span>' + k + '</span></dt><dd>' + (v || '<span class="nx-muted">–</span>') + '</dd></div>';
  const qprops = '<div class="nx-card nx-qprops"><div class="nx-card-h"><h3>' + kind[0] + ' details</h3></div><dl class="nx-qfacts">' +
    (main.stage ? qfact('Status', pill('enrolment', main.stage)) : '') + qfact('Email', mailCopy(s.email, 'student', 'Copy')) + (s.email2 ? qfact('Second email', mailCopy(s.email2, 'second', 'Copy')) : '') + qfact('Phone', esc(fmtPhone(s.phone))) + qfact('Agent', esc(agentName(s.agent_id))) + (s.referred_by ? qfact('Referred by', esc(s.referred_by)) : '') + qfact('Paid and fee', payLine) + qfact('Added', esc(fmtDate(s.created_at))) + (!isStudent && s.first_contact_on ? qfact('First contact', esc(fmtDate(s.first_contact_on))) : '') + '</dl></div>';
  return '<div class="nx-crumbs"><button type="button" class="nx-btn quiet sm nx-back" data-fb="' + home[0] + '">' + ico('back') + 'Back</button><a href="' + home[0] + '">' + home[1] + '</a> / <span>' + esc(fullName(s)) + '</span></div>' +
    nameFlag(ctx) +
    (twins.length ? bigFlag('warn', 'Same or similar name in Yatra', twins.map(x => '<a href="#/students/' + x.id + '">' + esc(fullName(x)) + '</a> (' + vsKind(x, kindOf(x.nex_student_paid) === 'student')[0] + ' ' + esc(String(x.student_no || '')) + ' · <b>' + esc(stuSay(x)) + '</b>' + (x.email || x.phone ? ' · ' + esc([x.email, fmtPhone(x.phone)].filter(Boolean).join(' · ')) : '') + ')').join(', ') + '. Same or similar name does not always mean the same person; check the email and phone before merging or paying anyone.') : '') +
    courseFlag(ctx) +
    (s.needs_details ? bigFlag('warn', 'Unfinished lead', 'Started from a call' + (s.flagged_to ? ' logged by <b>' + esc(s.flagged_to) + '</b>' : '') + '. Add their email, course and any other details, then mark it complete.', '<button class="nx-btn sm" data-a="doneDetails">' + ico('check') + 'Mark complete</button>') : '') +
    '<div class="nx-card"><div class="nx-hl"><span class="nx-avatar">' + esc(initials(fullName(s))) + '</span><div><div class="nx-eyebrow">' + kind[0] + ' ' + esc(String(s.student_no || '')) + '</div><h1 class="nx-title">' + esc(fullName(s)) + ' <span class="nx-pill ' + kind[1] + '">' + kind[0] + '</span>' + (isStudent && fuReturning(ctx) ? returnPill() : '') + (s.outside_sydney ? outPill() : '') + agentTag(s.agent_id) + '</h1></div>' +
    '<dl class="nx-facts">' + fact('Email', mailCopy(s.email, 'student', 'Copy')) + (s.email2 ? fact('Second email', mailCopy(s.email2, 'second', 'Copy')) : '') + fact('Phone', esc(fmtPhone(s.phone))) + fact('Agent', esc(agentName(s.agent_id))) + (s.referred_by ? fact('Referred by', esc(s.referred_by)) : '') + fact('Paid and fee', payLine) + fact('Added', esc(fmtDate(s.created_at))) + (!isStudent && s.first_contact_on ? fact('First contact', esc(fmtDate(s.first_contact_on))) : '') + '</dl>' +
    '<div class="nx-btnrow"><button class="nx-btn" data-a="editStu">' + ico('edit') + 'Edit</button><button type="button" class="nx-btn" data-a="copyInfo">' + ico('copy') + 'Copy info</button>' + (/@/.test(s.email || '') ? '<button type="button" class="nx-btn" data-cm="' + esc(s.email) + '">' + ico('mail') + 'Copy email</button>' : '') + (isStudent ? '' : '<button class="nx-btn' + (isVis ? '' : ' primary') + '" data-a="bookFA">' + ico('aid') + 'Book class</button>') + (isVis ? '<button type="button" class="nx-btn primary" data-a="vsInt" data-w' + lockIf(!ME.viewOnly, LOCK.vo) + '>' + ico('cap') + 'Interested in a course</button>' : vsCanBe(ctx) ? '<button type="button" class="nx-btn quiet" data-a="vsMake" data-w title="For someone who only comes for a class or a renewal"' + lockIf(!ME.viewOnly, LOCK.vo) + '>' + (s.visitor_until ? 'Put back to Class visitor' : 'Make Class visitor') + '</button>' : '') + (isStudent ? (!enr.length || enr.some(e => !e.other_college) ? (ctx.hasForm ? '<button class="nx-btn" data-a="fillForm" data-tool="formcraft" style="display:none">' + ico('notebook') + 'Fill form</button>' : '<button class="nx-btn" disabled aria-disabled="true" data-tool="formcraft" style="display:none" title="The student has not filled in the enrolment form yet.">' + ico('notebook') + 'Fill form</button><span class="nx-muted" data-tool="formcraft" style="display:none">Form not filled</span>') : '<span class="nx-pill info" title="They are doing the course at a different college, so no form is needed.">Form not needed: different college</span>') : '') + '' + '<button class="nx-btn quiet' + lockCls(ME.admin) + '" data-a="archive"' + lockIf(ME.admin, LOCK.admin) + '>' + lockIco(ME.admin, 'archive') + 'Archive</button><button class="nx-btn quiet' + lockCls(ME.admin) + '" data-a="wipe"' + lockIf(ME.admin, LOCK.admin) + '>' + lockIco(ME.admin, 'trash') + 'Delete permanently</button>' + '</div></div>' +
    (main.id ? '<div style="padding:0 16px 16px"><ol class="nx-path">' + PATH.map((p, i) => '<li class="' + (i < idx ? 'done' : i === idx ? 'now' : '') + '" title="' + esc(statusLabel('enrolment', p)) + '">' + (i < idx ? ico('check') : '') + esc(statusLabel('enrolment', p)) + '</li>').join('') + '</ol>' + (idx < 0 && main.stage ? '<div style="margin-top:8px">Current stage: ' + pill('enrolment', main.stage) + '</div>' : '') + '</div>' : '') + '</div>' +
    '<div class="nx-cols"><div class="nx-colmain"><div class="nx-card"><div class="nx-tabs" role="tablist">' +
    [['details', 'Overview'], ['money', 'Enrolments and payments' + docsBadge(ctx)], ['placement', 'Placement' + ppBadge(ctx)], ['activity', 'Activity']].map(([k, l]) => '<button class="nx-tab" role="tab" data-tab="' + k + '" aria-selected="' + (SR.tab === k) + '">' + l + '</button>').join('') + '</div><div id="srTab"></div></div></div>' +
    '<div class="nx-colside">' + qprops + sideCards(ctx) + '</div></div>';
});


/* an email with a labelled copy button beside it: the student record ("Copy") and Self-Requests ("Copy email"). Only something with an @ in it gets the button (some people type a phone number or "no" there). */
const mailCopy = (m, whose, label) => /@/.test(m || '') ? '<span class="nx-rqm"><span>' + esc(m).replace('@', '<wbr>@') + '</span><button type="button" class="nx-cmail" data-cm="' + esc(m) + '" aria-label="' + (label || 'Copy email') + ': the ' + whose + ' email">' + (label || 'Copy email') + '</button></span>' : esc(m || '');
document.addEventListener('click', async e => {
  const b = e.target.closest && e.target.closest('[data-cm]'); if (!b) return;
  try { await navigator.clipboard.writeText(b.dataset.cm.trim()); toast('Copied ' + b.dataset.cm.trim(), false, false); } catch (x) { toast('Could not copy. Select the email and copy it by hand.', true); }
});
/* "Copy info" on a lead or student: the block staff paste into Google Chat. Note is left empty for them to type. */
function contactText(c) {
  const s = c.s, quals = [...new Set((c.enr || []).map(e => qualName(e.qualification_id)).filter(Boolean))];
  return ['Name: ' + fullName(s), 'Phone: ' + fmtPhone(s.phone), 'Email: ' + (s.email || ''), 'Qualification: ' + quals.join(', '), 'Note: '].join('\n');
}
async function copyInfo(c) {
  const text = contactText(c);
  try { await navigator.clipboard.writeText(text); }
  catch (e) {
    /* the browser refused: show the block already selected so it can be copied by hand */
    const m = openModal({ title: 'Could not copy', noFocus: true, buttons: [{ label: 'Close', primary: true, close: true }],
      body: '<p style="margin:0 0 8px" role="alert">Your browser did not allow copying. The text below is selected: press Ctrl+C (Command+C on a Mac), or hold it and choose Copy.</p><textarea class="nx-ta" id="copyText" rows="6" style="min-height:11em" readonly aria-label="Contact details to copy">' + esc(text) + '</textarea>' });
    setTimeout(() => { const t = $('#copyText', m.el); if (t) { t.focus(); t.select(); } }, 40);
    return;
  }
  toast('Info copied', false, false);
}

/* ---------- which enrolment a follow-up belongs to ---------- */
/* steps the database closed by itself, and how the history says it (convreport leaves them out too) */
const FU_AUTO = { 'Nex (new enrolment date)': 'replaced: the enrolment date moved', 'Nex (class booked)': 'closed: a class was booked', 'Nex (enrolment removed)': 'closed: the enrolment was removed', 'Nex (class visitor)': 'closed: they only come for a class or renewal' };
const fuLead = c => c.followups.filter(f => f.kind === 'lead_cycle');
/* the course in front of a step, only when the person has two or more enrolments */
function fuCourseTag(c, f) {
  if (c.enr.length < 2 || !f.enrolment_id) return '';
  const e = c.enr.find(x => x.id === f.enrolment_id);
  return e ? '<b>' + esc(qualShort(e.qualification_id) || 'No course yet') + '</b> · ' : '';
}
/* paid $200 or more, but a follow-up is still open on an enrolment that is still to be chased: back for another course */
const fuReturning = c => FE.ready && (fuLead(c).some(f => !f.done_at && c.enr.some(e => e.id === f.enrolment_id && !fuStopped(c, e))) || c.enr.some(e => fuChasePay(c, e)));
/* the stages that are not chased. KEEP IN STEP: the same list is in nex_enrol_stopped (scripts/sql/incomplete-docs-leads.sql); scripts/test-followups.mjs checks it */
const FU_STAGE_OFF = ['hold', 'not_interested', 'docs_completed', 'processed', 'placement', 'certificate_issued', 'blended', 'issue'];
/* paid enough on this enrolment to stop its follow-ups: $200 for Cert III, Cert IV and AIN (or no course yet), any confirmed payment for the rest. The same rule as nex_enrol_paid_stop. */
function fuPaidStop(c, e) {
  const q = REF.quals.find(x => x.id === e.qualification_id), paid = sumPaid(c.pays.filter(p => p.enrolment_id === e.id));
  return !e.qualification_id || (q && /^(AIN|CERT3|CERT4)-/.test(q.code || '')) ? paid >= STUDENT_MIN : paid > 0;
}
/* no longer to be chased, the same rule as nex_enrol_stopped. The database has the last word: it also counts payments and bookings with no enrolment. */
const fuStopped = (c, e) => FU_STAGE_OFF.includes(e.stage || '') || fuPaidStop(c, e) || c.books.some(b => b.enrolment_id === e.id && ['booked', 'attended'].includes(b.status));
/* its documents are not in yet: a payment or a class booking does not end its follow-ups. The same rule as nex_enrol_docs_due (scripts/sql/followups-docs-after-payment.sql). */
const fuDocsDue = e => !!(REF.quals.find(x => x.id === e.qualification_id) || {}).doc_group && ['', 'checklist_sent', 'incomplete_docs'].includes(e.stage || '');
/* back for another course, documents in, not paid: on Leads until they pay. The same rule as nex_enrol_chase_pay. */
const fuChasePay = (c, e) => e.stage === 'docs_completed' && !!(c.s && c.s.relead_at) && c.enr.length > 1 && !fuPaidStop(c, e) && (Date.parse(e.created_at) >= Date.parse(c.s.relead_at) || String(e.enrolled_on || '') >= new Date(c.s.relead_at).toLocaleDateString('sv-SE', { timeZone: TZ }));
/* nothing left to chase on this course: documents completed, a class attended and the fee paid in full. No follow-up can be added (Sanny, 25 Dec 2026). The same rule as nex_enrol_fu_done (scripts/sql/no-followup-when-done.sql), which has the last word. */
const FU_DOCS_IN = ['docs_completed', 'processed', 'placement', 'certificate_issued'];
/* what is still owed on a course: null when there is no fee on it, so nobody knows */
const fuOwed = (c, e) => !(Number(e.fee) > 0) ? null : Math.max(0, Number(e.fee) - sumCourse(c.pays.filter(p => p.enrolment_id === e.id || (!p.enrolment_id && c.enr.length === 1))) + (c.refunds || []).filter(r => r.enrolment_id === e.id).reduce((t, r) => t + Number(r.amount || 0), 0));
const fuAllDone = (c, e) => FU_DOCS_IN.includes(e.stage || '') && c.books.some(b => b.status === 'attended') && fuOwed(c, e) === 0;
/* documents in and money still owed: a follow-up on it is about the payment, whatever has been paid so far */
const fuOwes = (c, e) => !!e && FU_DOCS_IN.includes(e.stage || '') && fuOwed(c, e) > 0;
/* the courses a follow-up can still be added to */
const fuOpenEnr = c => c.enr.filter(e => !fuAllDone(c, e));
const fuNoneLeft = c => c.enr.length > 0 && !fuOpenEnr(c).length;
/* the live enrolments that never had follow-ups and are still to be chased */
function fuStartable(c) {
  const lc = fuLead(c);
  return fuOpenEnr(c).filter(e => (!fuStopped(c, e) || fuDocsDue(e) || fuChasePay(c, e)) && !lc.some(f => f.enrolment_id === e.id));
}
const fuCanStart = c => !vsIs(c.s) && (FE.ready && c.enr.length ? fuStartable(c).length > 0 : !c.isStudent && !fuLead(c).length);
/* ---------- the New Year offer (28 Dec 2026) ----------
   Any lead can be sent it, from the Follow-ups card: a small button at first, and from the 4th follow-up done the card asks. Never sent by itself. nex-send-offer checks all of this again. KEEP IN STEP with scripts/edge/nex-send-offer.ts (scripts/test-offer.mjs). */
const NY_OFFER = { kind: 'offer_ny2027', ends: '2027-01-31', ask: 4, off: ['not_interested', 'processed', 'placement', 'certificate_issued', 'blended', 'issue'], no: 'yl_offer_no' };
const nyOfferSent = c => (c.fuMails || []).find(x => x.kind === NY_OFFER.kind) || null;
const nyOfferOk = c => !c.isStudent && !vsIs(c.s) && !!c.s.email && sydToday() <= NY_OFFER.ends && !nyOfferSent(c) && !c.enr.some(e => NY_OFFER.off.includes(e.stage || ''));
const nyOfferAsk = c => fuLead(c).filter(f => f.done_at && !/^Nex \(/.test(f.done_by || '')).length >= NY_OFFER.ask;
/* "Not now" folds the question to one small button, for this person on this computer */
function nyOfferNo(id, add) { try { const l = JSON.parse(localStorage.getItem(NY_OFFER.no) || '[]'); if (add) localStorage.setItem(NY_OFFER.no, JSON.stringify([id].concat(l.filter(x => x !== id)).slice(0, 500))); return l.includes(id); } catch (e) { return false; } }
function nyOfferBox(c) {
  const x = nyOfferSent(c); if (x) return '<div class="nx-offer is-sent">' + ico('mail') + '<span>New Year offer sent ' + esc(fmtDate(x.sent_at)) + (x.sent_by ? ' by ' + esc(x.sent_by) : '') + '</span></div>';
  if (!nyOfferOk(c)) return '';
  const btn = (w, cls) => '<button type="button" class="nx-btn sm' + (cls || '') + '" data-a="nyOffer"' + lockIf(!ME.viewOnly, LOCK.vo) + '>' + w + '</button>';
  if (!nyOfferAsk(c) || nyOfferNo(c.s.id)) return '<div class="nx-offer is-sent">' + btn(ico('mail') + 'Send New Year offer') + '</div>';
  return '<div class="nx-offer" role="group" aria-label="New Year offer"><b>Send the New Year offer email?</b><span>4 follow-ups are done and they are still a lead. You can read and change it first.</span><div class="nx-btnrow">' + btn('Yes, show me the email', ' primary') + '<button type="button" class="nx-btn sm" data-a="nyOfferNo">Not now</button></div></div>';
}
async function emailOffer(c) {
  const s = c.s; let sending = false, pv;
  const m = openModal({ title: 'New Year offer email', wide: true, noFocus: true,
    body: '<div class="nx-md"><div class="nx-muted" data-ef="top">Preparing the email…</div><div><label class="nx-lbl" for="efSub">Subject</label><input class="nx-in" id="efSub" maxlength="200" disabled></div><div style="flex:1;display:flex;flex-direction:column"><label class="nx-lbl" for="efBody">Message</label><textarea class="nx-ta" id="efBody" style="flex:1;min-height:320px" disabled></textarea><div class="nx-help">You can edit this before it goes. Keep the unsubscribe line. If they reply "unsubscribe", set their status to Not interested so nobody is asked to send it again.</div></div><div class="nx-err" data-ef="err" role="alert" hidden></div></div>' });
  const q = k => $('[data-ef="' + k + '"]', m.el), sub = $('#efSub', m.el), body = $('#efBody', m.el), foot = $('.modal-f', m.el), bad = t => { if (t) errorModal(t, 'The email was not sent'); };
  const cancel = document.createElement('button'); cancel.className = 'nx-btn'; cancel.textContent = 'Cancel'; cancel.onclick = () => m.close();
  const go = document.createElement('button'); go.className = 'nx-btn primary'; go.textContent = 'Send email'; go.disabled = true; foot.appendChild(cancel); foot.appendChild(go);
  try { pv = await fn('nex-send-offer', { student_id: s.id, preview: true }); }
  catch (e) { if (!m.gone) { q('top').textContent = e.message; q('top').classList.add('nx-neg'); [sub, body].forEach(x => { x.parentNode.hidden = true; }); go.hidden = true; cancel.textContent = 'Close'; } return; }
  if (m.gone) return;
  q('top').textContent = 'To ' + pv.to; sub.value = pv.subject; body.value = pv.body; sub.disabled = body.disabled = go.disabled = false;
  go.onclick = async () => {
    if (sending) return; const subject = sub.value.trim(), text = body.value.trim(); bad('');
    if (!subject || !text) return bad('The subject and message cannot be empty.');
    if (!/unsubscribe/i.test(text)) return bad('Keep the line about replying "unsubscribe". Australian spam rules need it in an offer.');
    sending = true; go.disabled = cancel.disabled = true; go.classList.add('busy'); go.textContent = 'Sending…';
    try { const r = await fn('nex-send-offer', { student_id: s.id, subject, body: text, sig: pv.sig, orig_subject: pv.subject, orig_body: pv.body }); toast('New Year offer sent to ' + pv.to + (r && r.logged === false ? '. It could not be recorded, so do not send it again.' : ''), !!(r && r.logged === false), false); m.close(); render(); }
    catch (e) { bad(e.message); sending = false; go.disabled = cancel.disabled = false; go.classList.remove('busy'); go.textContent = 'Send email'; }
  };
}
function sideCards(c) {
  const bk = c.books.slice().sort((a, b) => String((b.nex_class_sessions || {}).class_date || '').localeCompare(String((a.nex_class_sessions || {}).class_date || '')));
  const open = c.followups.filter(f => !f.done_at);
  /* every row has the same two buttons, so a screen reader hears which step (and course) each one is for */
  const fuBtnName = (word, f) => ' aria-label="' + word + ': ' + esc(f.note || 'follow-up') + (fuCourseTag(c, f) ? ', ' + esc(qualShort((c.enr.find(e => e.id === f.enrolment_id) || {}).qualification_id) || 'No course yet') : '') + '"';
  /* the done follow-ups are the history: the latest few show, the rest sit under a fold */
  const doneAll = c.followups.filter(f => f.done_at).sort((a, b) => String(b.done_at).localeCompare(String(a.done_at)) || (b.step || 0) - (a.step || 0));
  /* steps Yatra closed itself (the enrolment date moved and a new cycle took over, a class was booked, the enrolment was removed) are not follow-ups anyone did: they are one line per cycle, not "Follow-up done" rows */
  const replBy = {};
  doneAll.filter(f => FU_AUTO[f.done_by]).forEach(f => { const k = (f.cycle || 1) + f.done_by; (replBy[k] = replBy[k] || { repl: 0, why: FU_AUTO[f.done_by], enrolment_id: f.enrolment_id, done_at: f.done_at, id: 'r' + k }).repl++; });
  const doneN = doneAll.filter(f => !FU_AUTO[f.done_by]).length;
  const doneFu = doneAll.filter(f => !FU_AUTO[f.done_by]).concat(Object.values(replBy)).sort((a, b) => String(b.done_at).localeCompare(String(a.done_at)) || (b.step || 0) - (a.step || 0));
  /* history row: step badge, the note without its "Nth follow-up:" prefix, then who and when */
  const fuText = f => { let t = String(f.note || '').replace(/^\s*\d+(st|nd|rd|th)\s+follow-?up\s*:?\s*/i, '').trim(); if (t && t === t.toUpperCase() && /[A-Z]/.test(t)) t = t.charAt(0) + t.slice(1).toLowerCase(); return t || 'Follow-up done'; };
  const fuNum = f => f.step || ((String(f.note || '').match(/^\s*(\d+)(?:st|nd|rd|th)/i) || [])[1] || '');
  const fuDoneRow = f => f.repl ? '<li><span class="nx-fu-n" aria-hidden="true">↻</span><span class="nx-fu-t"><span>' + f.repl + (f.repl === 1 ? ' unfinished follow-up' : ' unfinished follow-ups') + ' ' + f.why + '</span><small>' + fuCourseTag(c, f) + esc(fmtDate(f.done_at)) + '</small></span></li>' : '<li><span class="nx-fu-n" aria-hidden="true">' + esc(fuNum(f) || '·') + '</span><span class="nx-fu-t"><span>' + esc(fuText(f)) + '</span><small>' + fuCourseTag(c, f) + esc(fmtDate(f.done_at)) + (f.done_by ? ' · ' + esc(f.done_by) : '') + '</small></span></li>';
  const fuShown = 3;
  const fuHistory = doneFu.length ? '<div class="nx-fu-hist">' +
    (open.length || !doneN ? '<div class="nx-fu-hist-h">' + (doneN ? 'Done · ' + doneN : 'History') + '</div>' : '<div class="nx-fu-sum"><span class="nx-pill ok">All done</span><span>' + doneN + (doneN === 1 ? ' follow-up' : ' follow-ups') + ' · last ' + esc(fmtDate(doneFu[0].done_at)) + '</span></div>') +
    '<ol class="nx-fu-list">' + doneFu.slice(0, fuShown).map(fuDoneRow).join('') + '</ol>' +
    (doneFu.length > fuShown ? '<details class="nx-fu-more"><summary><span class="nx-fu-show">Show ' + (doneFu.length - fuShown) + ' earlier</span><span class="nx-fu-hide">Hide earlier</span></summary><ol class="nx-fu-list">' + doneFu.slice(fuShown).map(fuDoneRow).join('') + '</ol></details>' : '') + '</div>' : '';
  return '<div class="nx-card"><div class="nx-card-h"><h3>First Aid and CPR</h3><button class="nx-btn sm" data-a="bookFA">Book</button></div>' +
    (bk.length ? '<div class="nx-related">' + bk.slice(0, 4).map(b => { const ss_ = b.nex_class_sessions || {}; return '<div><span><a href="#/firstaid/' + b.session_id + '"><b>' + esc(fmtDate(ss_.class_date)) + '</b></a><small>' + (ss_.kind === 'renewal' ? 'Renewal' : 'Full class') + (b.seat_no && canFlag() ? ' · seat ' + b.seat_no : '') + (b.created_by ? ' · booked by ' + esc(b.created_by) : '') + (b.attendance_by && BK_WORD[b.status] ? ' · marked by ' + esc(b.attendance_by) : '') + '</small>' + bkFromTag(b.rescheduled_from ? Object.assign({ from_day: ((c.books.find(x => x.id === b.rescheduled_from) || {}).nex_class_sessions || {}).class_date }, b) : null) + '</span>' + (b.status ? pill('booking', b.status) : '') + '</div>'; }).join('') + '</div>' : empty(c.enr.length && c.enr.every(e => e.class_needed === 'none') ? 'No class needed' : 'No class booked')) + '</div>' +
    vsDueCard(c) +
    '<div class="nx-card"><div class="nx-card-h"><h3>Placement</h3></div>' +
    (c.plcs.length || c.reqs.length ? '<div class="nx-related">' + c.plcs.slice(0, 3).map(p => '<div><span><b>' + esc((p.nex_facilities || {}).name || p.facility_text || 'Placement') + '</b><small>' + (p.start_date ? 'Starts ' + esc(fmtDate(p.start_date)) : 'No start date') + '</small></span>' + pill('placement_stage', p.status) + '</div>').join('') +
      c.reqs.slice(0, 3).map(r => '<div><span><b>' + esc((r.nex_facilities || {}).name || r.facility_text || 'Request') + '</b><small>' + (r.self_placement ? 'Self placement' : 'Request') + (r.emailed_on ? ' · emailed ' + esc(fmtDate(r.emailed_on)) : '') + '</small></span>' + pill('placement', r.status) + '</div>').join('') + '</div>' : empty('No placement yet')) + '</div>' +
    '<div class="nx-card"><div class="nx-card-h"><h3>Follow-ups</h3><span class="nx-btnrow">' + (fuCanStart(c) ? '<button class="nx-btn sm" data-a="startCycle">Start follow-ups</button>' : '') + (!open.length && !vsIs(c.s) && !fuNoneLeft(c) && (c.isStudent || c.followups.some(f => f.kind === 'lead_cycle')) ? '<button class="nx-btn sm" data-a="addFu">' + ico('plus') + (fuPayDue(c) || (fuOpenEnr(c).length && fuOpenEnr(c).every(e => fuOwes(c, e))) ? 'Add payment follow-up' : c.isStudent && c.enr.some(fuDocsDue) ? 'Add document follow-up' : 'Add follow-up') + '</button>' : '') + '</span></div>' +
    (open.length ? '<div class="nx-related">' + open.slice().sort((a, b) => String(a.due_at || '9').localeCompare(String(b.due_at || '9'))).map(f => { const late = f.due_at && new Date(f.due_at).toLocaleDateString('sv-SE', { timeZone: TZ }) < sydToday(); return '<div><span><b>' + esc(f.note) + '</b><small' + (late ? ' class="nx-neg"' : '') + '>' + fuCourseTag(c, f) + (f.due_at ? 'Due ' + esc(fmtDate(f.due_at)) + (late ? ' (overdue)' : '') : 'No date') + '</small></span><span class="nx-btnrow">' + (f.kind === 'lead_cycle' && f.step ? '<button class="nx-btn sm" data-a="emailFu" data-id="' + f.id + '"' + fuBtnName('Send email', f) + '>' + ico('mail') + 'Send email</button>' : '') + '<button class="nx-btn sm" data-a="doneFu" data-id="' + f.id + '"' + fuBtnName('Done', f) + '>Done</button></span></div>'; }).join('') + '</div>' : (fuNoneLeft(c) ? '<div class="nx-fu-none"><b>No follow-up needed</b><span>Documents completed, class attended and paid in full.</span></div>' : doneFu.length ? '' : empty(vsIs(c.s) ? 'None. Class visitors do not get any.' : 'Nothing to follow up'))) + nyOfferBox(c) + fuHistory + '</div>' +
    '<div class="nx-card"><div class="nx-card-h"><h3>Tasks</h3><button class="nx-btn sm" data-a="addTask">Add</button></div>' +
    (c.tasks.length ? '<div class="nx-related">' + c.tasks.map(t => { const late = t.due_on && t.due_on < sydToday(); return '<div><span><b>' + esc(t.title) + '</b><small' + (late ? ' class="nx-neg"' : '') + '>' + (t.due_on ? 'Due ' + esc(fmtDate(t.due_on)) + (late ? ' (overdue)' : '') : 'No date') + ' · ' + esc(tkLabel(TK_PRI, t.priority)) + (t.assigned_to ? ' · ' + esc(t.assigned_to) : '') + '</small></span><button class="nx-btn sm" data-a="doneTask" data-id="' + t.id + '">Done</button></div>'; }).join('') + '</div>' : empty('No open tasks')) + '</div>';
}


/* send a lead follow-up email (lists the documents not received yet) through the workspace mail script.
   The dialog opens at once at a fixed size and everything happens inside it: the preview loads in place, the mailbox's remaining sends
   load in the background, and "already sent" is a line in the dialog, not another dialog on top. */
/* Mark a follow-up done. After the 3rd follow-up a lead who has not booked a class, or been put on hold or not interested, stays in the cycle:
   the database asks for the date of the next one (NEXT_DATE_NEEDED) and this box collects it. */
/* once any enrolment has reached Docs completed the documents are done, so the next follow-up chases the payment, not documents */
function fuDocsDone(c) { return c.enr.some(e => FU_DOCS_IN.includes(e.stage)); }
/* a payment follow-up only while the documents are done AND the student has paid less than the placement minimum in total (confirmed payments less refunds,
   the Paid figure on this page). Once they have paid that much a payment follow-up is rare, so it is just a follow-up. The minimum is btMin(), $500 if it cannot be read. */
const fuMin = c => c && c.minPaid != null && Number(c.minPaid) >= 0 && !isNaN(Number(c.minPaid)) ? Number(c.minPaid) : 500;
function fuPayDue(c) { return (fuDocsDone(c) && Number(c.paidNet || 0) < fuMin(c)) || c.enr.some(e => fuChasePay(c, e)); }
function fuDueAt(d) { return d + 'T09:00:00' + crOffset(d); }
/* where the next follow-up goes: the newest cycle of that enrolment, or a new cycle number when the enrolment has none. Cycle numbers run per person (1, 2, 3 ...). */
function fuNextSlot(lc, enrId) {
  const mine = enrId ? lc.filter(f => f.enrolment_id === enrId) : lc, max = l => l.reduce((m, f) => Math.max(m, f.cycle || 1), 0);
  const cycle = mine.length ? max(mine) : max(lc) + 1;
  return { cycle, step: mine.filter(f => (f.cycle || 1) === cycle).reduce((m, f) => Math.max(m, f.step || 0), 0) + 1 };
}
const fuEnrOpts = list => list.map(e => ({ id: e.id, label: (qualShort(e.qualification_id) || 'No course yet') + (e.enrolled_on ? ' · ' + fmtDate(e.enrolled_on) : '') }));
/* Start follow-ups: on one enrolment. With no enrolment (or before followup-per-enrolment.sql has run) it is on the person, from first contact, as before. */
function startFollowups(c) {
  const s = c.s, list = FE.ready ? fuStartable(c) : [], e0 = list[0];
  return formModal('Start follow-ups', [
    ...(list.length > 1 ? [{ k: 'enrolment', label: 'Course', type: 'select', options: fuEnrOpts(list), value: e0.id, noBlank: true, required: true, full: true }] : []),
    { k: 'first', label: e0 ? 'Count from' : 'First contact', type: 'date', value: e0 ? sydToday() : s.first_contact_on || new Date(s.created_at).toLocaleDateString('sv-SE', { timeZone: TZ }), required: true, full: true, help: (list.length === 1 && c.enr.length > 1 ? 'For ' + (qualShort(e0.qualification_id) || 'the enrolment with no course yet') + '. ' : '') + 'The 1st follow-up is 2 days after this date, the 2nd 4 days after, the 3rd 6 days after.' }], async v => {
    const r = await api('rpc/nex_start_lead_cycle', { method: 'POST', body: Object.assign({ p_student: s.id, p_first: v.first }, e0 ? { p_enrolment: v.enrolment || e0.id } : {}) });
    if (Number(await r.json()) === 0) throw new Error('No follow-ups were started. This enrolment already has some, or it is finished, paid with nothing missing, or on hold. Close this and refresh the page.');
    toast('3 follow-ups set'); render();
  }, 'Start');
}
async function addFollowup(c) {
  const s = c.s, lc = fuLead(c), en = fuOpenEnr(c);
  if (fuNoneLeft(c)) return showError(new Error('No follow-up is needed: the documents are completed, the class is attended and the fee is paid in full.'));
  const last = lc.slice().sort((a, b) => (b.cycle || 1) - (a.cycle || 1))[0], def = (last && en.find(e => e.id === last.enrolment_id)) || en[0];   /* the enrolment followed up last, else the newest */
  const pay = fuPayDue(c) || fuOwes(c, def);
  const d2 = new Date(sydToday() + 'T12:00:00Z'); d2.setUTCDate(d2.getUTCDate() + 2);
  return formModal(pay ? 'Add a payment follow-up' : c.isStudent && c.enr.some(fuDocsDue) ? 'Add a document follow-up' : 'Add a follow-up', [
    ...(FE.ready && en.length > 1 ? [{ k: 'enrolment', label: 'Course', type: 'select', options: fuEnrOpts(en), value: def.id, noBlank: true, required: true, full: true }] : []),
    { k: 'due', label: pay ? 'Chase the payment on' : 'Follow up on', type: 'date', value: d2.toISOString().slice(0, 10), required: true, full: true, help: pay ? (fuOwes(c, def) ? 'Their documents are complete and ' + money(fuOwed(c, def)) + ' is still owed, so this follow-up is about payment.' : 'Their documents are complete and they have paid less than ' + money(fuMin(c)) + ', so this follow-up is about payment.') : 'It shows ' + (c.isStudent && !fuReturning(c) ? 'under Follow-ups on the Students list.' : 'on the Leads list when it is due, like the 1st to 3rd follow-ups.') },
    { k: 'note', label: 'Note (optional)', type: 'textarea', full: true, placeholder: pay ? 'e.g. balance still owing, promised to pay Friday' : 'e.g. waiting on their passport' }], async v => {
    if (!v.due) throw new Error('Pick a date.');
    if (v.due < sydToday()) throw new Error('Pick a date from today on.');
    const enrId = FE.ready ? v.enrolment || (def && def.id) || null : null, slot = fuNextSlot(lc, enrId), step = slot.step, text = (v.note || '').trim(), pick = c.enr.find(e => e.id === enrId), pay = fuOwes(c, pick) || (!(pick && fuDocsDue(pick)) && fuPayDue(c));   /* by the course they picked */
    await ins('nex_followups', Object.assign({ student_id: s.id, due_at: fuDueAt(v.due), note: FU_NTH(step) + ' follow-up' + (pay ? ': Payment' + (text ? ' - ' + text : '') : (text ? ': ' + text : '')), assigned_to: ME.name, kind: 'lead_cycle', step }, enrId ? { enrolment_id: enrId } : {}, slot.cycle > 1 ? { cycle: slot.cycle } : {}), true);
    toast('Follow-up added for ' + fmtDate(v.due)); render();
  }, 'Add follow-up');
}
async function doneFollowup(id) {
  const done = next => api('rpc/nex_done_followup', { method: 'POST', body: { p_id: id, p_next: next || null } });
  try { await done(); toast('Done'); return render(); }
  catch (err) {
    if (!/NEXT_DATE_NEEDED/.test(err.message || '')) throw err;
    return formModal('When is the next follow-up?', [{ k: 'next', label: 'Next follow-up date', type: 'date', required: true, full: true, help: 'They are still being followed up, so there is always a next date. It stops at Docs completed, or when the enrolment is put on hold or not interested. For a course with no documents, it stops when they pay or book a class.' }],
      async v => { await done(v.next); toast('Done. Next follow-up on ' + fmtDate(v.next)); render(); }, 'Save and mark done');
  }
}
/* ---------- "Write a fresh version" (4th follow-up email and later, 28 Dec 2026) ----------
   Gemini (scripts/edge/nex-fresh-words.ts) rewords the subject, the first line and the last line. Only those three go out, without the name and with [Course] and [Phone] in place of the real ones.
   Everything in between (documents, class, fees) stays exactly as Yatra wrote it. null = there is nothing in this email that can go out like that. */
const FW_PHONE = '0481487715';
function freshTake(s, subject, body) {
  const names = REF.quals.map(q => q.name).filter(Boolean).sort((a, b) => b.length - a.length).map(x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), re = new RegExp(names.concat(FW_PHONE).join('|'), 'g');
  const mine = [s.first_name, s.last_name].join(' ').toLowerCase().split(/[^\p{L}]+/u).filter(x => x.length > 2);
  const mask = t => { const was = { Course: [], Phone: [] }; return { t: t.replace(re, x => { const k = x === FW_PHONE ? 'Phone' : 'Course'; was[k].push(x); return '[' + k + ']'; }), was }; };
  /* one plain sentence or two: no list, number, address or link, not the person's name, and not a line that states a rule */
  const plain = m => m.t.length >= 25 && m.t.length <= 600 && !/[\n\d@$%|<>{}\\]|https?:|www\.|:$/i.test(m.t) && !/[[\]]/.test(m.t.replace(/\[(Course|Phone)\]/g, '')) && !/screenshot|reply to this email|placement|processed|DESCRIPTION/i.test(m.t) && !m.t.toLowerCase().split(/[^\p{L}]+/u).some(w => mine.includes(w));
  const P = String(body).split(/\n{2,}/), end = P.findIndex(p => /^Best Regards,/.test(p)), a = /^Dear /.test(P[0]) ? 1 : 0, z = (end < 0 ? P.length : end) - 1;
  const one = i => { const m = i >= a && i <= z ? mask(P[i]) : null; return m && plain(m) ? Object.assign(m, { i }) : null; }, o = one(a), c = z > a ? one(z) : null, sub = mask(String(subject));
  if ((!o && !c) || !/\S/.test(sub.t) || /[\d@$%|<>{}\\]/.test(sub.t) || sub.t.toLowerCase().split(/[^\p{L}]+/u).some(w => mine.includes(w))) return null;
  return { send: { subject: sub.t, opening: o ? o.t : '', closing: c ? c.t : '' }, put(r) {
    const back = (t, was) => { const n = { Course: 0, Phone: 0 }, x = String(t).replace(/\[(Course|Phone)\]/g, (w, k) => was[k][n[k]++] || ''); if (n.Course !== was.Course.length || n.Phone !== was.Phone.length) throw new Error('The fresh version did not come out right. Try again.'); return x; };
    const Q = P.slice(); if (o) Q[o.i] = back(r.opening, o.was); if (c) Q[c.i] = back(r.closing, c.was); return { subject: back(r.subject, sub.was), body: Q.join('\n\n') };
  } };
}
/* f: the follow-up itself, so the email ticks that one and not the same step of another course */
async function emailFollowup(s, f) {
  if (!f) return;
  const step = f.step;
  if (!s.email) { toast('Add an email address with Edit first.', true); return; }
  let force = false, sending = false;
  const m = openModal({ title: 'Email ' + FU_NTH(step) + ' follow-up', wide: true, noFocus: true,
    body: '<div class="nx-md"><div class="nx-muted" data-ef="top">Preparing the email…</div><div data-ef="note"></div><div><label class="nx-lbl" for="efSub">Subject</label><input class="nx-in" id="efSub" disabled></div><div style="flex:1;display:flex;flex-direction:column"><label class="nx-lbl" for="efBody">Message</label><textarea class="nx-ta" id="efBody" style="flex:1;min-height:250px" disabled></textarea><div class="nx-help">You can edit this before it goes. Yatra keeps its own wording and what you send. Replies go to the shared mailbox, not to you.</div></div><div class="nx-err" data-ef="err" role="alert" hidden></div></div>' });
  const q = k => $('[data-ef="' + k + '"]', m.el), foot = $('.modal-f', m.el);
  const cancel = document.createElement('button'); cancel.className = 'nx-btn'; cancel.textContent = 'Cancel'; cancel.onclick = () => m.close();
  const go = document.createElement('button'); go.className = 'nx-btn primary'; go.textContent = 'Send email'; go.disabled = true;
  foot.appendChild(cancel); foot.appendChild(go);
  let pv, left = null;
  try { pv = await fn('nex-send-followup', { student_id: s.id, step, followup_id: f.id, preview: true }); }
  catch (e) { if (!m.gone) { q('top').textContent = e.code === 'no_email' ? 'There is no valid email address on file.' : e.message; q('top').classList.add('nx-neg'); } return; }
  if (m.gone) return;
  const miss = (pv.missing || []).reduce((n, g) => n + g.docs.length, 0);
  const topText = () => 'To ' + pv.to + ' · ' + (pv.payment ? 'about their payment' : miss ? miss + ' document' + (miss === 1 ? '' : 's') + ' still missing' : 'no documents missing') + (pv.last_sent ? ' · sent before by ' + (pv.last_sent.sent_by || 'someone') + ' on ' + fmtDate(pv.last_sent.sent_at) : '') + (typeof left === 'number' ? ' · ' + left + ' more can be sent today' : '');
  q('top').textContent = topText();
  if (pv.empty) {   /* nothing to ask for: say what to change, and there is nothing to send */
    const wait = pv.pay_stop === 'waiting';
    q('top').textContent = wait ? 'Not yet. A payment of ' + money(pv.waiting) + ' is waiting to be checked.' : pv.pay_stop ? 'There is nothing to email. This course is already paid in full.' : pv.past ? 'There is nothing to email. This course is already past the documents.' : 'There is nothing to email. Every document for this course is marked received.';
    q('note').innerHTML = '<div class="nx-pill warn" style="white-space:normal;height:auto;padding:6px 10px">' + (wait ? 'Check it in Payments first. If they still owe money after that, open this again and the email will show what is left.' : pv.past || pv.pay_stop ? 'If nothing is left to chase, mark this follow-up as done.' : 'If a document is missing, mark that one as missing and open this again. The email will ask for it. If they are all here, set the status to Docs completed. If they have not paid, the email will then be about payment.') + '</div>';
    ['efSub', 'efBody'].forEach(id => { const x = $('#' + id, m.el); if (x) x.parentNode.hidden = true; }); go.hidden = true; cancel.textContent = 'Close'; return;
  }
  if (pv.all_in) q('note').innerHTML = '<div class="nx-pill warn" style="white-space:normal;height:auto;padding:6px 10px">Every document is in for this course. If you have checked them, change the status instead of sending this.</div>';
  $('#efSub', m.el).value = pv.subject; $('#efBody', m.el).value = pv.body;
  $('#efSub', m.el).disabled = false; $('#efBody', m.el).disabled = false; go.disabled = false;
  const fw = step >= 4 && freshTake(s, pv.subject, pv.body);
  if (fw) api('rpc/nex_pip_state').then(r => r.json()).then(on => {   /* shown only to the people it is switched on for (nex_pip_config.mode) */
    if (on !== true || m.gone || sending) return;
    const S = $('#efSub', m.el), B = $('#efBody', m.el), row = document.createElement('div'); let shown = { subject: pv.subject, body: pv.body };
    row.className = 'nx-btnrow nx-fresh'; row.innerHTML = '<button type="button" class="nx-btn sm" data-fw="new">' + ico('edit') + 'Write a fresh version</button><button type="button" class="nx-btn sm quiet" data-fw="back" hidden>Back to Yatra’s wording</button><span class="nx-help" role="status"></span>'; B.parentNode.insertBefore(row, B.previousSibling);
    const [nb, bb] = $$('[data-fw]', row), say = $('.nx-help', row), put = x => { S.value = x.subject; B.value = x.body; shown = x; bb.hidden = x.body === pv.body && x.subject === pv.subject; };
    /* words they typed themselves are never replaced without asking */
    const safe = () => S.value === shown.subject && B.value === shown.body ? true : confirmBox('Replace what you typed?', 'The changes you made to this email will be lost.', 'Replace it');
    nb.onclick = async () => {
      if (sending || nb.disabled || !await safe()) return; S.disabled = B.disabled = bb.disabled = nb.disabled = go.disabled = true; say.textContent = 'Writing…';
      try { const r = await fn('nex-fresh-words', fw.send); if (m.gone) return; put(fw.put(r)); say.textContent = 'Only the subject, first line and last line changed. Read it before you send.'; }
      catch (e) { say.textContent = e.message; }
      S.disabled = B.disabled = bb.disabled = nb.disabled = false; go.disabled = left != null && left <= 0;
    };
    bb.onclick = async () => { if (!sending && await safe()) { put({ subject: pv.subject, body: pv.body }); say.textContent = ''; } };
  }).catch(() => {});
  fn('nex-send-followup', { quota: true }).then(r => { if (typeof r.remaining === 'number') { left = r.remaining; if (!m.gone) { q('top').textContent = topText(); if (left <= 0) { go.disabled = true; q('err').hidden = false; q('err').textContent = 'The enrolment mailbox has reached its daily sending limit. Try again tomorrow.'; } } } }).catch(() => {});
  go.onclick = async () => {
    if (sending) return;
    const subject = $('#efSub', m.el).value.trim(), body = $('#efBody', m.el).value.trim();
    q('err').hidden = true;
    if (!subject || !body) { errorModal('The subject and message cannot be empty.', 'The email was not sent'); return; }
    sending = true; go.disabled = true; cancel.disabled = true; go.classList.add('busy'); go.textContent = 'Sending…';
    try {
      const r = await fn('nex-send-followup', { student_id: s.id, step, followup_id: f.id, subject, body, force, sig: pv.sig, orig_subject: pv.subject, orig_body: pv.body });
      toast('Email sent to ' + pv.to + (r && typeof r.remaining === 'number' && r.remaining <= 20 ? '. ' + r.remaining + ' more can be sent today.' : ''));
      m.close(); render();
      if (step >= 3 && !(r && r.ticked)) {   /* the 3rd and later follow-ups are finished here, so the date of the next one is asked for */
        try { await doneFollowup(f.id); } catch (e2) { showError(e2); }
      }
    } catch (e) {
      if (e.code === 'recent' && !force) { force = true; q('note').innerHTML = '<div class="nx-pill warn" style="white-space:normal;height:auto;padding:6px 10px">' + esc(e.message) + ' Press Send again to send it anyway.</div>'; go.textContent = 'Send again'; }
      else { errorModal(e.message, 'The email was not sent'); go.textContent = force ? 'Send again' : 'Send email'; }
      sending = false; go.disabled = false; cancel.disabled = false; go.classList.remove('busy');
    }
  };
}
let SR_REDRAW = null, SR_NOW = null;   /* SR_NOW: the data the open student page is drawn from */
function showActivity(c) { if (SR_REDRAW) SR_REDRAW(); }
function bindStudent(c) {
  const view = $('#view');
  const tabBody = $('#srTab');
  const showTab = () => {
    $$('.nx-tab', view).forEach(t => { t.setAttribute('aria-selected', String(t.dataset.tab === SR.tab)); if (t.dataset.tab === 'money') t.textContent = 'Enrolments and payments' + docsBadge(c); if (t.dataset.tab === 'placement') t.textContent = 'Placement' + ppBadge(c); });
    tabIcons(view);   /* the badge text above replaced the tab's icon */
    if (SR.tab === 'activity') { ACT.all = false; actOpen(c, tabBody); return; }
    tabBody.innerHTML = SR.tab === 'money' ? tabMoney(c) : SR.tab === 'placement' ? tabPlacement(c) : tabDetails(c);
    if (SR.tab === 'placement') ppBindTab(c, tabBody, showTab);
    if (ME.viewOnly) $$('[data-a="cneed"],[data-a="plcst"]', tabBody).forEach(b => lockEl(b, LOCK.vo));   /* tidyView only locks the first page draw, not a tab drawn later */
    if (SR.tab === 'money') { pmBind(tabBody, id => c.pays.find(p => p.id === id)); pmSettle(tabBody); pdPoint(tabBody); }   /* Move, Void, Restore, Delete (hidden until the database has them) */
    revealTools(tabBody);
  };
  SR_REDRAW = showTab; SR_NOW = c; docCatchUp(c);
  showTab();
  revealTools(view);
  view.onclick = async e => {
    const tb = e.target.closest('.nx-tab'); if (tb) { SR.tab = tb.dataset.tab; showTab(); return; }
    const ab = e.target.closest('[data-act]'); if (ab && c.act) { const k = ab.dataset.act; if (k === 'more') ACT.all = true; else { ACT.who = k; ACT.all = false; } tabBody.innerHTML = tabActivity(c); const f = tabBody.querySelector('[data-act="' + ACT.who + '"]'); if (f) f.focus({ preventScroll: true }); return; }
    const sh = e.target.closest('.nx-sec-h'); if (sh) { const open = sh.getAttribute('aria-expanded') !== 'false'; sh.setAttribute('aria-expanded', String(!open)); sh.nextElementSibling.hidden = open; if (sh.dataset.sk) SEC_OPEN[sh.dataset.sk] = !open; return; }
    const b = e.target.closest('[data-a]'); if (!b) return;
    try { await studentAction(b.dataset.a, b.dataset, c); } catch (err) { toast(err.message, true); }
  };
  view.onchange = async e => {
    const dc = e.target.closest('[data-doc]');
    if (dc) {
      const on = dc.checked;
      if (ME.viewOnly) { dc.checked = !on; return showError(new Error(VIEW_ONLY_MSG)); }
      /* Any staff member can untick, but only after saying yes (Sanny, 22 Dec 2026). The tick stays on until then, so closing the question changes nothing. */
      if (!on) {
        dc.checked = true;
        if (!await askUntickDoc(c, dc.dataset.enr, dc.dataset.doc)) return;
      }
      if (on && isUsiDoc(dc.dataset.doc) && !usiSaved(c)) { dc.checked = false; return usiAsk(c, dc.dataset.enr, dc.dataset.doc); }
      dc.disabled = true;
      try {
        if (on) { c.docs.push(await ins('nex_enrolment_docs', { enrolment_id: dc.dataset.enr, doc_type_id: dc.dataset.doc, created_by: ME.name })); await docStageRead(c, dc.dataset.enr); }
        else { await del('nex_enrolment_docs', 'enrolment_id=eq.' + dc.dataset.enr + '&doc_type_id=eq.' + dc.dataset.doc); c.docs = c.docs.filter(x => !(x.enrolment_id === dc.dataset.enr && x.doc_type_id === dc.dataset.doc)); await docStageRead(c, dc.dataset.enr); }
      } catch (err) { showError(err); }
      showTab(); return;
    }
    const qe = e.target.closest('select[data-qe]'); if (qe) return srQueueSave(qe, c);
    const sel_ = e.target.closest('[data-stage]'); if (!sel_) return;
    const was = (c.enr.find(x => x.id === sel_.dataset.stage) || {}).stage || '';
    sel_.disabled = true; sel_.setAttribute('aria-busy', 'true');
    try { await upd('nex_enrolments', 'id=eq.' + sel_.dataset.stage, { stage: sel_.value || null }); toast(await stageAfter(sel_.dataset.stage, sel_.value) || 'Status saved'); render(); }
    catch (err) { sel_.value = was; showError(err, 'The status was not changed'); }   /* the list goes back to what is saved */
    finally { sel_.disabled = false; sel_.removeAttribute('aria-busy'); }
  };
}

const lookupDocName = id => { const t = (REF.docTypes || []).find(x => x.id === id); return t ? t.name : (REF.docNames || {})[id] || 'a document'; };
/* the first document, the enrolment form included, moves an enrolment from Checklist sent to Incomplete docs in the database, paid or not (t_doc_first_in, scripts/sql/status-follows-ticks.sql), the last one to Docs completed, and one taken away back to Incomplete docs (scripts/sql/doc-status-automatic.sql): show it without a reload */
/* the status the database kept after one was picked: '' when it is the one picked, or when it could not be read */
async function stageAfter(id, want) { if (!STAGE_DOCS.includes(want)) return ''; try { return stageSaid(want, ((await sel('nex_enrolments', 'select=stage&id=eq.' + id))[0] || {}).stage); } catch (err) { return ''; } }
async function docStageRead(c, enrId) {
  const e = c.enr.find(x => x.id === enrId); if (!e || !['checklist_sent', 'incomplete_docs', 'docs_completed', 'processed'].includes(e.stage)) return;
  try { const r = (await sel('nex_enrolments', 'select=stage&id=eq.' + enrId))[0]; if (r && r.stage && r.stage !== e.stage) { [c, SR_NOW].forEach(k => { const x = k && k.enr && k.enr.find(y => y.id === enrId); if (x) x.stage = r.stage; }); toast('Status is now ' + statusLabel('enrolment', r.stage), false, false); } } catch (err) { /* the page shows it at the next refresh */ }
}
/* The question before a document is unticked: which document, whose tick, and what goes with it. True = go ahead.
   A course document also counts for the placement document of the same name (placementDocState), so the question says when both go. */
function askUntickDoc(c, enrId, docId) {
  const d = c.docs.find(x => x.enrolment_id === enrId && x.doc_type_id === docId) || {}, e = c.enr.find(x => x.id === enrId), st = e && placementDocState(c, e);
  const both = !!(st && !st.off && st.rows.some(r => r.other && r.t.id !== docId && r.t.name.trim().toLowerCase() === lookupDocName(docId).trim().toLowerCase()));
  if (DS.ready) return confirmBox('Mark this document as missing?', '"' + lookupDocName(docId) + '" will no longer be marked as received' + (both ? ', here and in the placement documents' : '') +
    (d.received_on ? '. It was received on ' + fmtDate(d.received_on) + (d.created_by ? ' (' + d.created_by + ')' : '') : '') +
    '. If it is marked received again, the received date will be that day.', 'Yes, mark it missing');
  return confirmBox('Untick this document?', '"' + lookupDocName(docId) + '" will no longer be marked as received' + (both ? ', here and in the placement documents' : '') +
    (d.received_on ? '. It was ticked for ' + fmtDate(d.received_on) + (d.created_by ? ' by ' + d.created_by : '') : '') +
    '. If it is ticked again, the received date will be that day.', 'Yes, untick it');
}
/* ---------- USI (Sanny, 2 Jan 2027) ----------
   The USI is ticked by a real USI, not by hand: pressing Received with none saved asks for it here, and saving it ticks the document (nex_usi_sync; the database refuses a tick without one, nex_doc_state_guard). */
const isUsiDoc = id => lookupDocName(id).trim() === 'USI number';
const usiSaved = c => usiSay((c.d || {}).usi).ok === true;
function usiAsk(c, enrId, docId) {
  if (c.limited) return showError(new Error('Personal details are paused for you for now, because you opened a lot of students in a short time. The USI cannot be checked, so it was not ticked. Try again later, or ask an admin.'));
  const s = c.s, m = formModal('What is their USI?', [{ k: 'usi', label: 'USI', value: (c.d || {}).usi || '', help: 'Unique Student Identifier, 10 characters', full: true }], async v => {
    const u = usiSay(v.usi); if (!u.ok) throw fieldError('#f_usi', u.ok === null ? 'Type the USI. If they have not sent it, press Cancel and leave it as missing.' : u.say);
    await api('rpc/nex_save_details', { method: 'POST', body: { p_student: s.id, p: { usi: u.v } } }); c.d = Object.assign({}, c.d, { usi: u.v });
    try {
      const q = '&enrolment_id=eq.' + enrId + '&doc_type_id=eq.' + docId, [on, bad] = await Promise.all([sel('nex_enrolment_docs', 'select=id' + q), DS.ready ? sel('nex_doc_problems', 'select=note,created_by' + q) : []]);
      if (bad.length && bad[0].created_by === 'Google Form') { toast('USI saved, but not ticked. ' + bad[0].note, true); render(); return; }
      if (!on.length) { if (DS.ready) await api('rpc/nex_set_doc', { method: 'POST', body: { p_enrolment: enrId, p_doc_type: docId, p_state: 'received', p_note: null } }); else await ins('nex_enrolment_docs', { enrolment_id: enrId, doc_type_id: docId, created_by: ME.name }); }
    } catch (err) { showError(new Error('The USI was saved, but it was not ticked. ' + ((err && err.message) || 'Try again.'))); render(); return; }
    toast('USI saved and ticked'); render();
  }, 'Save USI', '<p style="margin:0 0 12px">It is ticked once a real USI is saved.</p>');
  usiBind($('#f_usi', m.el)); return m;
}
/* ---------- All docs received (28 Dec 2026) ----------
   One button on a document list marks everything still missing as received today. A document marked Problem keeps its note, and a care work document nobody has asked about yet is left alone.
   group: 'placement' or 'course'. left = the documents it would mark, bad = how many have a problem. */
function docsLeft(c, e, group) {
  if (group === 'placement') { const r = placementDocState(c, e).rows; return { left: r.filter(x => !x.on && !x.prob).map(x => x.t), bad: r.filter(x => x.prob).length }; }
  const need = docTypesFor(e).filter(t => !docOf(c.docs, e.id, t.id)), hasBad = t => docOf(c.problems, e.id, t.id);
  return { left: need.filter(t => docNeed(t, e) === 'need' && !hasBad(t)), bad: need.filter(hasBad).length };
}
function docsAllBtn(c, e, group) {
  const busy = DOC_ALL === e.id; if (!busy && !docsLeft(c, e, group).left.length) return '';
  return '<button type="button" class="nx-btn sm" data-a="docsAll" data-enr="' + e.id + '" data-g="' + group + '"' + (busy ? ' disabled' : '') + lockIf(!ME.viewOnly, LOCK.vo) + '>' + ico('check') + (busy ? 'Saving' : 'All docs received') + '</button>';
}
let DOC_ALL = '';   /* the enrolment being saved */
async function pressDocsAll(ds, c) {
  if (ME.viewOnly) return showError(new Error(VIEW_ONLY_MSG));
  const e = c.enr.find(x => x.id === ds.enr); if (!e || DOC_ALL || Object.keys(DOC_BUSY).some(k => k.startsWith(e.id + '|'))) return;
  /* what the database has now: someone else may have marked one, or noted a problem, since this page opened */
  const read = async () => {
    const at = Date.now(), [docs, probs] = await Promise.all([sel('nex_enrolment_docs', 'select=*&enrolment_id=eq.' + e.id), DS.ready ? sel('nex_doc_problems', 'select=*&enrolment_id=eq.' + e.id) : []]);
    [c, SR_NOW].forEach(k => { if (!k || !k.enr.some(x => x.id === e.id)) return; const rest = l => (l || []).filter(x => x.enrolment_id !== e.id); k.docs = rest(k.docs).concat(docs); k.problems = rest(k.problems).concat(probs); });
    if (DS.ready) c.probsBad = false; return at;
  };
  try { await read(); } catch (err) { return showError(new Error('Nothing was changed. The documents could not be read. Check the internet and try again.')); }
  const all = docsLeft(c, e, ds.g), bad = all.bad, usi = usiSaved(c) ? null : all.left.find(t => isUsiDoc(t.id)), left = all.left.filter(t => t !== usi); if (SR_REDRAW) SR_REDRAW(); if (!left.length && usi) return usiAsk(c, e.id, usi.id); if (!left.length) return toast(bad ? 'Only documents with a problem are left. Check those one by one.' : 'They are all in already.', false, false);
  const n = left.length, many = n > 1;
  if (!await confirmBox(many ? 'Mark ' + n + ' documents as received?' : 'Mark this document as received?', 'Only do this if you have checked ' + (many ? 'them all' : 'it') + '. Marked as received today: ' + left.map(t => t.name.trim()).join(', ') + '.' +
    (bad ? ' ' + (bad === 1 ? 'The document with a problem stays' : 'The ' + bad + ' documents with a problem stay') + ' as ' + (bad === 1 ? 'it is.' : 'they are.') : ds.g === 'placement' ? ' The 3-week placement wait starts today.' : '') + (!usi ? '' : c.limited ? ' The USI is not included, because personal details are paused for you for now.' : ' The USI is not included: no real USI is saved for them, so you are asked for it next.'), many ? 'Yes, all received' : 'Yes, received')) return;
  DOC_ALL = e.id; if (SR_REDRAW) SR_REDRAW();
  let fail = null;
  try {
    /* one save: all of them or none */
    await api('nex_enrolment_docs?on_conflict=enrolment_id,doc_type_id', { method: 'POST', body: left.map(t => ({ enrolment_id: e.id, doc_type_id: t.id })), headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' } });
  } catch (err) { fail = new Error('The documents were not saved. ' + ((err && err.message) || 'Something went wrong.')); }
  if (!fail) try {
    await read(); left.forEach(t => { DOC_DONE.push({ enrId: e.id, docId: t.id, doc: docOf(c.docs, e.id, t.id), problem: docOf(c.problems, e.id, t.id), at: Date.now() }); }); while (DOC_DONE.length > 50) DOC_DONE.shift();
    await docStageRead(c, e.id);
  } catch (err) { fail = new Error('The documents were saved, but the page could not be refreshed. Reload it to see them.'); }
  DOC_ALL = ''; if (SR_REDRAW) SR_REDRAW();
  if (fail) return showError(fail);
  toast(many ? n + ' documents marked as received' : 'Marked as received', false, false);
  if (usi && !c.limited) usiAsk(c, e.id, usi.id);
}
/* ---------- Missing, Received, Problem (nex_set_doc in scripts/sql/document-states.sql) ---------- */
const docOf = (list, enrId, docId) => (list || []).find(x => x.enrolment_id === enrId && x.doc_type_id === docId) || null;
/* the placement row of a document (its course-list twin decides what may be pressed there), or null for a course document */
function docPlacementRow(c, enrId, docId) { const e = c.enr.find(x => x.id === enrId), st = e && placementDocState(c, e); return (st && st.rows.find(r => r.t.id === docId)) || null; }
const DOC_BUSY = {};       /* enrolment|document: the state being saved. A redraw in the meantime (another document, the live refresh) keeps its buttons off */
let DOC_SETTLE = '';       /* the document just saved: its new state fades in once (CSS .nx-cnsettle) */
const DOC_ICO = { received: 'check', problem: 'warn' };   /* Received and Problem differ by icon, word and place, not only by colour */
/* one document's name, one line about it, and three buttons. st: doc and prob (its rows), from = 'received' or 'problem' when that comes from the course list, maybe = only if worked in care.
   A document received in the course list is changed there; with a problem there, only Received can be pressed here. */
const maybeWords = t => t.only_if === 'optional' ? 'Only if they have it' : 'Only if worked in care';
function docStateRow(e, t, st) {
  const cur = st.doc ? 'received' : st.prob ? 'problem' : 'missing', key = e.id + '|' + t.id, busy = DOC_BUSY[key];
  const line = (parts, from) => { const x = parts.filter(Boolean).map(esc).concat(from ? ico('lock') + 'from the course list' : []).join(' · '); return x && '<small class="nx-docwho">' + x + '</small>'; };
  const info = st.doc ? line([t.note, fmtDate(st.doc.received_on), st.from ? '' : st.doc.created_by], st.from)
    : st.prob ? line([t.note]) + docProblemLine(st.prob.note, line([st.prob.updated_by || st.prob.created_by, fmtDate(st.prob.updated_at || st.prob.created_at)], st.from))
    : line([t.note, st.maybe ? maybeWords(t) : '']);
  return '<li class="nx-docrow"><div class="nx-docname"><b>' + esc(t.name) + '</b>' + info + '</div>' +
    '<div class="nx-seg nx-doc3' + (st.maybe && cur === 'missing' ? ' is-maybe' : '') + '" role="group" aria-label="' + esc(t.name) + '">' + DOC_STATES.map(o => {
      const on = o.key === cur, why = ME.viewOnly ? LOCK.vo : docFromCourse(st.from, o.key), label = on && cur === 'problem' && !st.from ? t.name + ': Problem. Press to change the note' : t.name + ': ' + o.label;
      const cls = [busy === o.key ? 'is-saving' : '', on && DOC_SETTLE === key ? 'nx-cnsettle' : ''].filter(Boolean).join(' ');
      return '<button type="button"' + (cls ? ' class="' + cls + '"' : '') + ' data-a="docState" data-enr="' + e.id + '" data-doc="' + t.id + '" data-v="' + o.key + '" aria-pressed="' + String(on) + '" aria-label="' + lockLabel(!why, label, why) + '"' + (!why && on && cur === 'problem' ? ' title="Press to change the note"' : '') + lockIf(!why, why) + (busy ? ' disabled' : '') + '>' + (on && DOC_ICO[cur] ? ico(DOC_ICO[cur]) : '') + o.label + '</button>'; }).join('') + '</div></li>';
}
/* what is wrong, then who and when. A long note is one line that opens to the whole note, so every row stays the same height. */
function docProblemLine(note, who) {
  const inner = ico('warn') + '<span class="nx-docnote">' + esc(note) + '</span>' + who;
  return String(note || '').length > 40 ? '<details class="nx-docmore"><summary class="nx-docprob">' + inner + ico('chev') + '</summary></details>' : '<div class="nx-docprob">' + inner + '</div>';
}
/* why a placement document cannot be set to `to` here, or '' when it can. from: what its course-list twin says */
const docFromCourse = (from, to) => from === 'received' ? 'Received in the course list. Change it there' : from === 'problem' && to !== 'received' ? 'The problem is on the course list. Change it there' : '';
const docProblemCount = n => n ? ' · ' + n + (n === 1 ? ' problem' : ' problems') : '';
/* names the document, as another document's dialog may be open when the answer comes */
const docNotSaved = (docId, e) => new Error('"' + lookupDocName(docId) + '" was not saved. ' + ((e && e.message) || 'Something went wrong.').replace(/^Nothing was saved\. /, ''));
/* a press on one of the three buttons */
async function pressDocState(ds, c) {
  if (ME.viewOnly) return showError(new Error(VIEW_ONLY_MSG));
  const enrId = ds.enr, docId = ds.doc, to = ds.v, doc = docOf(c.docs, enrId, docId), prob = docOf(c.problems, enrId, docId), row = docPlacementRow(c, enrId, docId);
  const why = row ? docFromCourse(row.from, to) : '';
  if (why) return showError(new Error(why + '.'));
  if (DOC_BUSY[enrId + '|' + docId]) return;   /* still saving */
  if (to === 'problem' && c.probsBad) return showError(new Error('The problem notes could not be loaded, so nothing was changed. Refresh the page and try again.'));
  if (to === 'problem') return docProblemModal(c, enrId, docId, doc, prob, row);
  if (to === 'received' ? doc : !doc && !prob) return;   /* already so */
  if (to === 'missing' && !(doc ? await askUntickDoc(c, enrId, docId) : await confirmBox('Mark this document as missing?', 'The problem with "' + lookupDocName(docId) + '" and its note will be removed: ' + prob.note, 'Yes, mark it missing'))) return;
  if (to === 'received' && isUsiDoc(docId) && !usiSaved(c)) return usiAsk(c, enrId, docId);
  try { await saveDocState(c, enrId, docId, to); } catch (e) { showError(docNotSaved(docId, e)); }
}
/* the note for a problem: required, up to 300 characters. Pressing Problem on a problem opens it again to change the note. */
function docProblemModal(c, enrId, docId, doc, prob, row) {
  const name = lookupDocName(docId), twin = doc && docFeedsPlacement(c, enrId, docId);
  const warn = doc ? '<p class="nx-help" style="margin:0 0 12px">Its received date (' + esc(fmtDate(doc.received_on)) + ') is removed. When it is marked received again, the date will be that day.' + (row || twin ? ' It counts for placement, so this can restart the 3-week placement wait.' : '') + '</p>' : '';
  const m = openModal({ title: prob ? 'Change the problem note' : 'Problem with a document',
    body: '<p style="margin:0 0 12px"><b>' + esc(name) + '</b></p>' + warn + '<label class="nx-lbl" for="docNote">What is wrong with it?</label><div class="nx-btnrow" style="margin:0 0 8px" role="group" aria-label="Common reasons">' + DOC_REASONS.map(r => '<button type="button" class="nx-chip" data-docreason="' + r + '">' + r + '</button>').join('') + '</div>' +
      '<textarea class="nx-ta" id="docNote" rows="4" maxlength="300">' + esc(prob ? prob.note : '') + '</textarea><div class="nx-help">Up to 300 characters. The document counts as not received until a good one comes in.</div>',
    buttons: [{ label: 'Cancel', close: true }, { label: prob ? 'Save note' : 'Mark as problem', primary: true, run: async mm => {
      const note = $('#docNote', mm.el).value.trim();
      if (!note) throw fieldError('#docNote', 'Say what is wrong with it, or pick a reason.');
      if (prob && note === prob.note) return;
      try { await saveDocState(c, enrId, docId, 'problem', note); }
      catch (e) { if (!mm.gone) throw e; showError(docNotSaved(docId, e)); }   /* closed while it was saving: the failure still has to be seen */
    } }], onClose: () => { if (document.activeElement === document.body) docFocus(enrId, docId); } });   /* the button that opened this was drawn again by the save */
  $$('[data-docreason]', m.el).forEach(b => b.onclick = () => { const t = $('#docNote', m.el); t.value = docReasonNote(t.value, b.dataset.docreason); clearErr(m); t.focus(); });
  return m;
}
/* a quick pick fills an empty note, replaces another quick pick, and is added after anything that was typed */
function docReasonNote(cur, pick) {
  const t = String(cur || '').trim();
  if (!t || DOC_REASONS.includes(t)) return pick;
  return t.toLowerCase().includes(pick.toLowerCase()) ? t : (t.replace(/[.,;]$/, '') + ', ' + pick.toLowerCase()).slice(0, 300);
}
/* does a received course document also stand in for the placement document of the same name? */
function docFeedsPlacement(c, enrId, docId) {
  const e = c.enr.find(x => x.id === enrId), st = e && placementDocState(c, e);
  return !!(st && !st.off && st.rows.some(r => r.other && r.other.doc_type_id === docId));
}
const docBtns = (enrId, docId) => $$('[data-a="docState"][data-enr="' + enrId + '"][data-doc="' + docId + '"]');
/* the list was drawn again: a keyboard stays on this document, unless the person has already moved on to something else */
function docFocus(enrId, docId, v) {
  const now = document.activeElement; if (now && now !== document.body) return;
  const b = docBtns(enrId, docId).find(x => v ? x.dataset.v === v : x.getAttribute('aria-pressed') === 'true'); if (b) b.focus({ preventScroll: true });
}
/* What the database last answered for each document. A refresh that started reading before a save finished holds the old state, so the answers that came after it started are put over it. */
const DOC_DONE = [];
function docApply(c, a) {
  if (!c.enr.some(e => e.id === a.enrId)) return;
  const rest = l => (l || []).filter(x => !(x.enrolment_id === a.enrId && x.doc_type_id === a.docId));
  c.docs = rest(c.docs).concat(a.doc || []); c.problems = rest(c.problems).concat(a.problem || []);
}
function docCatchUp(c) { DOC_DONE.forEach(a => { if (a.at >= (c.readAt || 0)) docApply(c, a); }); }
/* Save, then show what the database answered. The document's buttons are off while it saves. A failure is thrown to the caller. */
async function saveDocState(c, enrId, docId, state, note) {
  const key = enrId + '|' + docId;
  DOC_BUSY[key] = state;
  docBtns(enrId, docId).forEach(x => { x.disabled = true; x.classList.toggle('is-saving', x.dataset.v === state); });
  try {
    const r = await api('rpc/nex_set_doc', { method: 'POST', body: { p_enrolment: enrId, p_doc_type: docId, p_state: state, p_note: note == null ? null : note } }).then(x => x.json());
    const done = { enrId, docId, doc: (r && r.doc) || null, problem: (r && r.problem) || null, at: Date.now() };
    DOC_DONE.push(done); if (DOC_DONE.length > 50) DOC_DONE.shift();
    docApply(c, done); if (SR_NOW && SR_NOW !== c) docApply(SR_NOW, done);   /* the page was refreshed while this was saving: it is drawn from newer data now */
  } catch (e) {
    delete DOC_BUSY[key];
    docBtns(enrId, docId).forEach(x => { x.disabled = false; x.classList.remove('is-saving'); });   /* asked for again: the list may have been drawn again meanwhile */
    docFocus(enrId, docId, state);   /* the error opens over this button and gives the keyboard back to it */
    if (e && e.status === 404) { dsOff(); c.problems = []; if (SR_REDRAW) SR_REDRAW(); throw new Error('Nothing was saved. Marking problems is switched off right now, so the tick boxes are back. Use those, or tell an admin.'); }
    throw e;
  }
  await docStageRead(c, enrId);
  delete DOC_BUSY[key]; DOC_SETTLE = key;
  try { if (SR_REDRAW) SR_REDRAW(); } finally { DOC_SETTLE = ''; }
  docFocus(enrId, docId);
}
function field(k, v) { return '<div class="nx-field"><dt>' + k + '</dt><dd>' + (v || '<span class="nx-muted">–</span>') + '</dd></div>'; }
/* A collapsible section. opt.open = false starts it closed. What someone opens or closes stays that way through redraws (SEC_OPEN, until the page is reloaded):
   opt.key names a section whose title changes (a document count). */
const SEC_OPEN = {};
function section(title, inner, opt) {
  const key = (opt && opt.key) || title, open = key in SEC_OPEN ? SEC_OPEN[key] : !(opt && opt.open === false);
  return '<div class="nx-sec"><button type="button" class="nx-sec-h" data-sk="' + esc(key) + '" aria-expanded="' + open + '">' + ico('chev') + esc(title) + '</button><div' + (open ? '' : ' hidden') + '>' + inner + '</div></div>';
}
/* Every answer from the student's newest enrolment form (nex_get_details returns it with the details, so the look is logged the same way).
   The answers come as "Heading: value" lines from scripts/enrolment-form-sync.gs. A heading can run over more than one line (the First Aid availability
   question does), so lines with no ": " are joined onto the next heading. Long headings lose their bracketed help text. */
function formAnswerRows(text) {
  const out = []; let pre = [];
  String(text || '').split('\n').forEach(ln => {
    const i = ln.indexOf(': ');
    if (i < 0) { if (ln.trim()) pre.push(ln.trim()); return; }
    const head = (pre.length ? pre[0] : ln.slice(0, i)).trim(), v = ln.slice(i + 2).trim(); pre = [];
    const label = head.replace(/\s*\([^)]*\)?\s*/g, ' ').replace(/\s+([?.:])/g, '$1').replace(/\s+/g, ' ').trim();
    if (label.length < 3 || !v) return;
    out.push([label, v]);
  });
  return out;
}
function formAnswersBlock(c) {
  const rows = formAnswerRows(c.formText);
  if (!rows.length) return '';
  return '<div class="nx-formans"><div class="nx-sub-h">Enrolment form answers' + (c.formAt ? ' <span class="nx-muted">· sent ' + esc(fmtDT(c.formAt)) + '</span>' : '') + '</div><dl class="nx-fields">' + rows.map(r => field(esc(r[0]), esc(r[1]))).join('') + '</dl></div>';
}
/* every answer from the enrolment form: closed until asked for, as most of it repeats the fields above */
function formSection(c) {
  const block = c.limited ? '' : formAnswersBlock(c);
  return block ? section('Enrolment form', block, { open: false }) : '';
}
/* one email inside the Emails section: its name, then what has happened to it and its button */
function mailBlock(title, inner) { return '<div class="nx-subblock"><h4 class="nx-sub-t">' + title + '</h4>' + inner + '</div>'; }
/* The Overview tab (Sanny, 25 Dec 2026): what staff wrote and the big moments, then what the card on the right does not show, then the emails. Contact and personal details are not repeated here:
   contact is on the card, and the personal answers are in the enrolment form. Someone with no enrolment form in Yatra still has their personal details here, closed, or nobody could see them. */
function tabDetails(c) {
  const s = c.s, d = c.d;
  const info = '<dl class="nx-fields">' + (CT.ready ? field('Second email', esc(s.email2)) : '') + field('Second phone', esc(fmtPhone(s.phone2))) + field('Outside Sydney', s.outside_sydney ? 'Yes' : 'No') + (PS.ready && personTakes(c.enr) ? field('Course type', esc((PS_COURSE.find(x => x.id === s.course_type) || {}).label || '')) : '') + field('Added by', esc(s.created_by)) + (s.source_note ? field('Source note', esc(s.source_note)) : '') +
    '</dl><div class="nx-btnrow" style="padding:0 16px 16px"><button class="nx-btn sm" data-a="editStu">' + ico('edit') + 'Edit contact</button>' + (c.limited ? '' : '<button class="nx-btn sm" data-a="editDet">' + ico('edit') + 'Edit personal details</button>') + '</div>';
  const pers = [['Date of birth', d.dob ? fmtDate(d.dob) : ''], ['USI', d.usi], ['Address', [d.address, d.suburb, d.state, d.postcode].filter(Boolean).join(', ')], ['Emergency contact', [d.emergency_name, d.emergency_relation && '(' + d.emergency_relation + ')', fmtPhone(d.emergency_phone)].filter(Boolean).join(' ')], ['Disability', d.disability], ['Indigenous status', d.indigenous_status]].filter(x => x[1]);
  const note = '<div class="nx-note">' + ico('lock') + ' ';
  const personal = c.limited ? section('Personal details', note + 'You have opened a lot of student records in a short time, so personal details are paused for now. Try again later, or ask an admin.</div>')
    : pers.length && !formAnswerRows(c.formText).length ? section('Personal details', note + 'No enrolment form in Yatra, so their details are kept here. Every look and every change is logged.</div><dl class="nx-fields">' + pers.map(x => field(x[0], esc(x[1]))).join('') + '</dl>', { open: false }) : '';
  return section('Timeline', noteBox() + timeline(c)) + section('Other information', info) + personal + formSection(c) + section('Emails', welcomeSection(c) + fuMailSection(c) + placementMailSection(c) + classMailSection(c));
}
/* Timeline: notes and the big moments only (paid, moved, voided, refunded, placement, class, status), newest first, from the records themselves. The newest 4 show and the rest are under a fold.
   Everything else is on the Activity tab below, which starts from these items. stu = something the student did. */
const TL_SHOW = 4;
function timelineItems(c) {
  const out = [], by = who => who && !/^(import|sheet import|class sheet|added )/i.test(who) ? 'by ' + esc(who) : '';
  const day = x => String(x).length <= 10 ? x + 'T12:00:00+10:00' : x;   /* a date with no time sits in the middle of its day */
  const add = (t, tone, icon, html, who, more) => { if (t) out.push({ t: new Date(day(t)).getTime(), html: '<li><span class="dot ' + tone + '">' + ico(icon) + '</span><div>' + html + (more ? '<div class="nx-diff">' + more + '</div>' : '') + '<time>' + [esc(fmtDate(t)), by(who)].filter(Boolean).join(' · ') + '</time></div></li>' }); };
  const stu = (...a) => { const n = out.length; add(...a); if (out.length > n) out[n].stu = true; };
  (c.notes || []).forEach(n => out.push({ t: new Date(n.created_at).getTime(), html: noteItem(n) }));
  add(c.s.created_at, '', 'users', '<b>Added to Yatra</b>', c.s.created_by);
  (c.pays || []).forEach(p => { const off = !!p.voided_at, wait = !off && p.verify_status === 'pending_verification', no = !off && p.verify_status && !['confirmed', 'pending_verification'].includes(p.verify_status);
    stu(p.paid_on || p.created_at, off || no ? 'warn' : 'ok', 'cash', '<b>' + (no ? 'Payment not received: ' : 'Paid ') + money(p.amount) + '</b>' + (p.method ? ' · ' + esc(p.method) : '') + (off ? ' <span class="nx-pill bad">Voided</span>' : wait ? ' <a class="nx-pill warn" href="' + payGoHref(p) + '" title="Open this payment in Payments, To verify">Pending verification</a>' : ''), p.created_by, /^import/i.test(p.created_by || '') ? esc(pyByText(p).join(', ')) : ''); });   /* an imported payment has no person to name: say where it came from */
  (c.fuMails || []).filter(x => x.kind === 'cash_receipt').forEach(x => add(x.sent_at, 'ok', 'mail', '<b>Cash receipt emailed</b>', x.sent_by, esc(x.to_email)));
  (c.refunds || []).forEach(r => add(r.refunded_on || r.created_at, 'warn', 'cash', '<b>Refunded ' + money(r.amount) + '</b>', r.created_by, esc(r.reason)));
  (c.plcs || []).forEach(p => add(p.created_at, 'ok', 'flag', '<b>Placement allotted</b>' + ((p.nex_facilities || {}).name || p.facility_text ? ' at ' + esc((p.nex_facilities || {}).name || p.facility_text) : '') + (p.status ? ' ' + pill('placement_stage', p.status) : ''), p.created_by, p.start_date ? 'Starts ' + esc(fmtDate(p.start_date)) : ''));
  (c.books || []).forEach(b => { const cd = (b.nex_class_sessions || {}).class_date, on = cd ? ' for ' + esc(fmtDate(cd)) : '', word = BK_WORD[b.status], tone = b.status === 'attended' ? 'ok' : 'warn', did = ['attended', 'no_show'].includes(b.status) ? stu : add;
    if (cd && b.created_at && cd < new Date(b.created_at).toLocaleDateString('sv-SE', { timeZone: TZ })) { if (word) did(cd, tone, 'aid', '<b>Class: ' + esc(word) + '</b>', b.attendance_by); return; }   /* put into Yatra after the class (an old sheet): the class day is what counts, not the day it was typed in */
    add(b.created_at, '', 'aid', '<b>Class booked</b>' + on, b.created_by);
    if (b.attendance_at && word) did(b.attendance_at, tone, 'aid', '<b>Class: ' + esc(word) + '</b>' + on, b.attendance_by); });
  (c.hist || []).filter(h => h.context === 'enrolment' && h.to_status).forEach(h => add(h.changed_at, h.to_status === 'certificate_issued' ? 'ok' : '', 'list', '<b>Status:</b> ' + pill('enrolment', h.to_status), h.changed_by));
  (c.pevents || []).forEach(ev => out.push({ t: new Date(ev.created_at).getTime(), html: pmEventItem(ev, c) }));   /* moves, voids, restores and deletes of this student's payments: who, when and why */
  return out.sort((a, b) => b.t - a.t);
}
function timeline(c) {
  const it = timelineItems(c), list = l => '<ul class="nx-feed">' + l.map(x => x.html).join('') + '</ul>', old = it.slice(TL_SHOW);
  return (it.length ? list(it.slice(0, TL_SHOW)) : empty('Nothing here yet')) + (old.length ? '<details class="nx-fu-more nx-tl-more"><summary><span class="nx-fu-show">Show ' + old.length + ' older</span><span class="nx-fu-hide">Hide older</span></summary>' + list(old) + '</details>' : '');
}
/* ---------- Activity tab (Sanny, 28 Dec 2026) ----------
   Everything the student did and everything done for them, newest first. Notes are written on Overview; they are listed here too. Nothing is recorded for this tab: it is read when the tab is opened
   (actLoad), from the records and from nex_audit. Each item is { t, html, stu }: stu = the student did it (paid, came to class, sent a form, called, gave back a logbook). Who opened the record is not
   listed. Personal details: only the names of the fields that changed, never what was in them (the database shows those rows to admins only). */
const ACT = { who: 'all', all: false, run: 0 }, ACT_SHOW = 40, ACT_ROBOT = /^(import|sheet|class sheet|added |nex \(|system|google form)/i;
/* the changes other entries already tell, or that are only bookkeeping */
const ACT_HIDE = ['confirmed_by', 'confirmed_at', 'attendance_at', 'attendance_by', 'followup_done_at', 'followup_done_by', 'rescheduled_to', 'rescheduled_from', 'verified_at', 'verified_by', 'handover_at', 'handover_by', 'auto_verified', 'auto_verified_at', 'auto_verified_by', 'auto_review_at', 'auto_review_by', 'linked_at', 'linked_by', 'linked_by_uid', 'created_uid', 'voided_by', 'seat_no'];
const ACT_NEW = new Set(['nex_students', 'nex_payments', 'nex_class_bookings', 'nex_placements', 'nex_refunds', 'nex_payment_queue', 'nex_placement_requests', 'nex_student_details']);   /* "added" is told by the record itself (or, for a queue row and the details row, says nothing) */
async function actLoad(c) {
  let bad = false; const id = c.s.id, eids = c.enr.map(e => e.id), inE = inList(eids), get = (t, q) => sel(t, q).catch(() => { bad = true; return []; }), aud = (t, a, w, n) => get('nex_audit', 'select=*&table_name=eq.' + t + '&action=in.(' + a + ')&' + w + '&order=changed_at.desc&limit=' + (n || 60));
  const ids = [id].concat(eids, [c.pays, c.books, c.queue, c.reqs, c.plcs].flatMap(l => (l || []).map(x => x.id)));
  const [main, docGone, probIn, probOut, bookGone, plcGone, calls, tasks, logs, hands] = await Promise.all([
    get('nex_audit', 'select=*&table_name=in.(nex_students,nex_student_details,nex_placement_profile,nex_enrolments,nex_payments,nex_class_bookings,nex_payment_queue,nex_placement_requests,nex_placements)&row_id=in.' + inList(ids) + '&order=changed_at.desc&limit=500'),
    eids.length ? aud('nex_enrolment_docs', 'DELETE', 'old_row->>enrolment_id=in.' + inE) : [],
    eids.length ? aud('nex_doc_problems', 'INSERT,UPDATE', 'new_row->>enrolment_id=in.' + inE) : [],
    eids.length ? aud('nex_doc_problems', 'DELETE', 'old_row->>enrolment_id=in.' + inE) : [],
    aud('nex_class_bookings', 'DELETE', 'old_row->>student_id=eq.' + encodeURIComponent(id)),
    eids.length ? aud('nex_placements', 'DELETE', 'old_row->>enrolment_id=in.' + inE) : [],
    get('call_log', 'select=id,caller_name,phone_e164,reason,note,direction,logged_by,created_at,resolved_at' + (CT.ready ? ',for_other' : '') + '&student_id=eq.' + id + '&deleted_at=is.null&order=created_at.desc&limit=200'),
    get('nex_tasks', 'select=id,title,status,created_by,created_at,done_at,done_by&student_id=eq.' + id + '&order=created_at.desc&limit=100'),
    get('nex_logbook_receipts', 'select=*&student_id=eq.' + id + '&order=created_at.desc&limit=50'),
    get('nex_logbook_handouts', 'select=*&student_id=eq.' + id + '&order=created_at.desc&limit=50')
  ]);
  const seen = new Set();
  return { bad, calls, tasks, logs, hands, aud: [main, docGone, probIn, probOut, bookGone, plcGone].flat().filter(a => !seen.has(a.id) && seen.add(a.id)) };
}
function activityItems(c, x) {
  const cx = Object.assign({}, c, { aud: x.aud }), near = (a, b, ms) => Math.abs(Date.parse(a) - Date.parse(b)) <= ms, robot = w => !w || ACT_ROBOT.test(w), staff = w => '<b>' + esc(robot(w) ? 'System (automatic)' : w) + '</b> ', me = '<b>' + esc(fullName(c.s)) + '</b> ';
  /* a status change is in the change history with who did it; the status history fills in the older ones */
  const out = timelineItems(Object.assign({}, c, { hist: (c.hist || []).filter(h => !x.aud.some(a => a.table_name === 'nex_enrolments' && a.row_id === h.entity_id && near(a.changed_at, h.changed_at, 3000) && (a.action === 'INSERT' || (a.old_row || {}).stage !== (a.new_row || {}).stage))) }));
  const put = (t, tone, icon, words, more, stu) => { if (t) out.push({ t: Date.parse(t), stu: !!stu, html: '<li><span class="dot ' + tone + '">' + ico(icon) + '</span><div>' + words + (more ? '<div class="nx-diff">' + more + '</div>' : '') + '<time>' + fmtDT(t) + '</time></div></li>' }); };
  (c.pays || []).forEach(p => { if (!robot(p.created_by)) put(p.created_at, 'info', 'cash', staff(p.created_by) + 'recorded the payment of ' + money(p.amount), p.paid_on ? 'Paid on ' + esc(fmtDate(p.paid_on)) : ''); });
  (c.formLog || []).forEach(f => put(f.created_at, 'ok', 'inbox', me + 'sent the enrolment form', f.qualification ? 'Course chosen: ' + esc(f.qualification) : '', true));
  (c.reqs || []).forEach(r => { const where = (r.nex_facilities || {}).name || r.facility_text, form = r.created_by === 'Google Form'; put(r.created_at, form ? 'ok' : 'info', 'flag', (form ? me + 'sent a placement request' : staff(r.created_by) + 'added a placement request') + (where ? ' for ' + esc(where) : ''), '', form); });
  if (c.courseOk) put(c.courseOk.checked_at, 'ok', 'check', staff(c.courseOk.checked_by) + 'checked the course: ours is correct', 'The form said: ' + esc(c.courseOk.said));
  if (c.nameOk) put(c.nameOk.checked_at, 'ok', 'check', staff(c.nameOk.checked_by) + 'checked the ID: the name ' + esc(c.nameOk.ours) + ' is right', 'The form said: ' + esc(c.nameOk.said));
  /* documents ticked in one go (one person, one enrolment, within 10 minutes of each other) read as one line */
  const packs = []; (c.docs || []).slice().sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).forEach(d => { const p = packs[packs.length - 1]; if (p && p.by === d.created_by && p.enr === d.enrolment_id && near(p.last, d.created_at, 600000)) { p.docs.push(d); p.last = d.created_at; } else packs.push({ by: d.created_by, enr: d.enrolment_id, at: d.created_at, last: d.created_at, docs: [d] }); });
  packs.forEach(p => put(p.at, '', 'check', staff(p.by) + 'marked ' + (p.docs.length === 1 ? 'a document' : p.docs.length + ' documents') + ' as received', p.docs.map(d => esc(lookupDocName(d.doc_type_id))).join(', ')));
  (x.calls || []).forEach(k => { const inn = k.direction !== 'out', more = [k.for_other ? esc(k.caller_name || 'Someone') + ' called for ' + esc(fullName(c.s)) + (k.phone_e164 ? ' · ' + esc(callPhoneFmt(k.phone_e164)) : '') : '', esc(k.note), inn && k.logged_by ? 'Call logged by ' + esc(k.logged_by) : ''].filter(Boolean).join('<br>');
    put(k.created_at, 'info', 'phone', (inn ? (k.for_other ? '<b>' + esc(k.caller_name || 'Someone') + '</b> ' : me) + 'called us' : staff(k.logged_by) + 'called them') + (k.reason ? ': ' + esc(k.reason) : '') + (k.resolved_at ? '' : ' <span class="nx-pill warn">Waiting for a callback</span>'), more, inn && !k.for_other); });
  /* emails: what was sent, to whom, by whom */
  const mail = (t, by, what, to) => put(t, 'info', 'mail', staff(by) + 'sent the ' + what + ' email', to ? 'To ' + esc(to) : '');
  if (c.welcome && c.welcome.status === 'sent') mail(c.welcome.sent_at, c.welcome.created_by, 'enrolment', c.welcome.to_email);
  (c.plcMail || []).concat(c.plcLog || []).forEach(m => mail(m.updated_at, m.updated_by || m.created_by, 'placement', m.to_email));
  (c.confMail || []).forEach(m => mail(m.updated_at, m.updated_by || m.created_by, 'class details'));
  (c.fuMails || []).forEach(m => mail(m.sent_at, m.sent_by, m.kind === 'cash_receipt' ? 'cash receipt' : m.kind === 'offer_ny2027' ? 'New Year offer' : FU_NTH(m.step) + ' follow-up', m.to_email));
  (c.followups || []).forEach(f => { const step = f.kind === 'lead_cycle' && f.step ? FU_NTH(f.step) + ' follow-up' : 'follow-up', note = f.note ? esc(f.note) : '';
    if (f.kind !== 'lead_cycle' && !robot(f.created_by)) put(f.created_at, 'info', 'bell', staff(f.created_by) + 'set a follow-up for ' + esc(fmtDate(f.due_at)), note);
    if (f.done_at) put(f.done_at, '', 'check', FU_AUTO[f.done_by] ? 'The ' + step + ' was ' + esc(FU_AUTO[f.done_by].replace(/^replaced:/, 'replaced,').replace(/^closed:/, 'closed,')) : staff(f.done_by) + 'did the ' + step, f.kind === 'lead_cycle' ? '' : note); });
  (x.tasks || []).forEach(k => { put(k.created_at, 'info', 'list', staff(k.created_by) + 'added a task', esc(k.title)); if (k.done_at) put(k.done_at, '', 'check', staff(k.done_by) + 'finished a task', esc(k.title)); });
  (x.logs || []).forEach(k => put(k.created_at, k.qualification_mismatch ? 'warn' : 'ok', 'notebook', me + 'handed in their logbook' + (k.qualification_id ? ' for ' + esc(qualName(k.qualification_id) || 'a course') : ''), ['Received on ' + esc(fmtDate(k.received_on)) + (k.receiver ? ' by ' + esc(k.receiver) : ''), k.qualification_mismatch ? 'Not the logbook they were given' : '', esc(k.comments)].filter(Boolean).join('<br>'), true));
  (x.hands || []).forEach(h => put(h.created_at, 'info', 'notebook', staff(h.created_by) + 'gave them ' + (h.qualification_id ? 'the ' + esc(qualName(h.qualification_id) || '') + ' logbook' : 'a logbook'), esc(h.note)));
  x.aud.forEach(a => {
    if (a.action === 'INSERT' && ACT_NEW.has(a.table_name)) return;
    if (a.action === 'UPDATE' && a.table_name === 'nex_payments' && (c.pevents || []).some(ev => near(ev.created_at, a.changed_at, 3000))) return;   /* a move or a void: its own entry says who and why */
    if (docFolded(a, cx)) return;
    if (a.table_name === 'nex_student_details') { const ch = Object.keys(a.new_row || {}).filter(k => !SKIP_KEYS.has(k) && JSON.stringify(a.new_row[k]) !== JSON.stringify((a.old_row || {})[k])); if (a.action === 'UPDATE' && ch.length) put(a.changed_at, 'info', 'lock', staff(a.changed_by) + 'changed personal details', ch.map(k => esc(audLabel(k, a.table_name))).join(', ')); return; }
    if (a.table_name === 'nex_enrolments' && a.action === 'INSERT') { const n = a.new_row || {}; put(a.changed_at, '', 'plus', staff(a.changed_by || n.created_by) + 'added an enrolment', [esc(qualName(n.qualification_id) || 'No course yet'), n.fee != null ? 'fee ' + money(n.fee) : ''].filter(Boolean).join(' · ')); return; }
    if (a.action === 'UPDATE' && ['nex_students', 'nex_enrolments'].includes(a.table_name) && !(a.old_row || {}).deleted_at !== !(a.new_row || {}).deleted_at) { put(a.changed_at, 'warn', 'archive', staff(a.changed_by) + ((a.new_row || {}).deleted_at ? 'archived' : 'brought back') + (a.table_name === 'nex_students' ? ' this record' : ' an enrolment')); return; }
    let b = a; if (a.action === 'UPDATE' && a.table_name !== 'nex_doc_problems') { const lean = r => { const o = Object.assign({}, r); ACT_HIDE.forEach(k => delete o[k]); return o; }; b = Object.assign({}, a, { old_row: lean(a.old_row), new_row: lean(a.new_row) }); if (!diffHtml(b, cx)) return; }
    out.push({ t: Date.parse(a.changed_at), html: feedItem(b, cx) });
  });
  return out.sort((a, b) => b.t - a.t);
}
function tabActivity(c) {
  const x = c.act; if (!x) return '<div class="nx-act" aria-busy="true">' + empty('Loading the activity…') + '</div>';
  const it = activityItems(c, x), pick = { all: it, stu: it.filter(i => i.stu), us: it.filter(i => !i.stu) }, l = pick[ACT.who], show = ACT.all ? l : l.slice(0, ACT_SHOW), li = i => i.stu && ACT.who === 'all' ? i.html.replace('<div>', '<div><span class="nx-pill accent">Student</span> ') : i.html;
  return '<div class="nx-act"><div class="nx-act-h"><div class="nx-seg" role="group" aria-label="Whose activity to show">' + [['all', 'Everything'], ['stu', 'By the student'], ['us', 'By us']].map(([k, w]) => '<button type="button" data-act="' + k + '" aria-pressed="' + (ACT.who === k) + '">' + w + ' <small>' + pick[k].length + '</small></button>').join('') + '</div></div>' +
    (x.bad ? '<div class="nx-note" role="alert">' + ico('bell') + '<span>Some of the history could not be loaded, so this list may not be complete. Refresh to try again.</span></div>' : '') +
    (l.length ? '<ul class="nx-feed">' + show.map(li).join('') + '</ul>' : empty(ACT.who === 'stu' ? 'Nothing from the student yet' : 'Nothing here yet')) +
    (l.length > show.length ? '<div class="nx-act-more"><button type="button" class="nx-btn sm" data-act="more">Show ' + (l.length - show.length) + ' older</button></div>' : '') + '</div>';
}
/* opened: draw what is there, fetch, draw again. run: only the newest fetch may draw, and only while this person's Activity is still the open tab. */
function actOpen(c, box) {
  const run = ++ACT.run; box.innerHTML = tabActivity(c);
  actLoad(c).then(x => { if (run !== ACT.run || SR_NOW !== c) return; c.act = x; if (SR.tab === 'activity') box.innerHTML = tabActivity(c); }).catch(e => { if (run === ACT.run && SR.tab === 'activity') box.innerHTML = empty('The activity could not be loaded', e.message); });
}
/* the enrolment email (steps and documents list, from the support mailbox): sent when staff tick the box on the New lead form, or press the button here */
/* the enrolment email: leads and students alike (it was held for students until 22 Dec 2026, because the imported ones had already had theirs). Nothing is sent by itself. */
function welcomeSection(c) {
  const w = c.welcome, s = c.s, mine = canWelcomeMail();
  const when = w && w.sent_at ? fmtDT(w.sent_at) : '';
  const state = !w ? (s.email ? '<span class="nx-pill">Not sent</span> <span class="nx-muted">' + (mine ? 'It is not sent by itself. Tick "Send the enrolment email now" when adding a lead, or use the button.' : 'It has not been sent.') + '</span>' : '<span class="nx-muted">Add an email address to this person to send it.</span>')
    : w.status === 'sent' ? '<span class="nx-pill ok">Sent</span> <span class="nx-muted">' + esc(when) + ' to ' + esc(w.to_email) + ' from support' + (w.created_by ? ' · queued by ' + esc(w.created_by) : '') + '</span>'
    : w.status === 'failed' ? '<span class="nx-pill bad">Not sent</span> <span class="nx-muted">' + esc(w.last_error || 'It could not be sent.') + '</span>'
    : '<span class="nx-pill warn">Sending</span> <span class="nx-muted">To ' + esc((!s.deleted_at && s.email) || w.to_email) + '. It goes out within a few minutes.' + (w.last_error ? ' ' + esc(w.last_error) : '') + '</span>';
  /* the role decides locked or not; the state (no email, already queued) decides shown */
  const can = s.email && !(w && (w.status === 'pending' || w.status === 'sending'));
  return mailBlock('Enrolment email', '<div style="padding:16px">' + state + '</div>' + (can ? '<div style="padding:0 16px 16px"><button class="nx-btn sm' + lockCls(mine) + '" data-a="welcomeSend"' + lockIf(mine, LOCK.welcome) + '>' + lockIco(mine, 'mail') + (w && w.status === 'sent' ? 'Send again' : 'Send enrolment email') + '</button></div>' : ''));
}
/* the placement checklist email (documents needed before placement, from the placement mailbox). Only the Placement team (and admins) can send it or send it again.
   It is sent to the email on the student's record. If it was sent from the Placement box on the Overview, that shows here too. */
function lastPlacementMail(c) {
  return (c.plcMail || []).concat(c.plcLog || []).sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))[0] || null;
}
function placementMailSection(c) {
  const s = c.s, last = lastPlacementMail(c), mine = canPlacementMail(), by = last && (last.updated_by || last.created_by);
  const state = last ? '<span class="nx-pill ok">Sent</span> <span class="nx-muted">' + esc(fmtDT(last.updated_at)) + ' to ' + esc(last.to_email || s.email || '') + ' from placement' + (by ? ' · by ' + esc(by) : '') + '</span>'
    : s.email ? '<span class="nx-pill">Not sent</span>' : '<span class="nx-muted">Add an email address to this person to send it.</span>';
  /* Placement status: a prompt for the Placement team only (psRecordState is empty for everyone else, before the SQL has been run, and once the email is sent) */
  const ps = psRecordState(c), pm = c.psInfo ? money(c.psInfo.min) : '';
  const noMail = s.email ? '' : ' Add an email address first.';
  const prompt = ps === 'ready' ? '<div class="nx-note">' + ico('bell') + '<span><b>Ready to send.</b> Placement status is ' + esc(statusLabel('placement_queue', 'plc_interested')) + ', they have paid ' + esc(pm) + ' or more and finished class (or are set to No class needed).' + noMail + '</span></div>'
    : ps === 'hint' ? '<div class="nx-note">' + ico('bell') + '<span><b>Paid ' + esc(pm) + ' or more: send the placement email.</b> They are outside Sydney, so no class is needed.' + noMail + '</span></div>' : '';
  return mailBlock('Placement email', prompt + '<div style="padding:16px">' + state + '</div>' +
    (s.email ? '<div style="padding:0 16px 16px"><button class="nx-btn sm' + lockCls(mine) + '" data-a="plcSend"' + lockIf(mine, LOCK.placement) + '>' + lockIco(mine, 'mail') + (last ? 'Send again' : 'Send placement email') + '</button></div>' : ''));
}
/* the First Aid and CPR confirmation, one per class booking. Only the Evershine team (and admins) can send it or send it again. */
function classMailSection(c) {
  const live = (c.books || []).filter(b => !bkOff(b.status)); if (!live.length) return '';
  const by = {}; (c.confMail || []).forEach(x => { by[x.booking_id] = x; });
  const mine = canClassMail(), date = b => (b.nex_class_sessions || {}).class_date || '';
  const rows = live.slice().sort((a, b) => date(b).localeCompare(date(a))).map(b => {
    const x = by[b.id], to = (b.email || '').trim(), who = x && (x.updated_by || x.created_by);
    return '<li><span><b>Class ' + esc(date(b) ? fmtDate(date(b)) : 'date not set') + '</b><small class="nx-muted" style="display:block">' + (x ? 'Sent ' + esc(fmtDT(x.updated_at)) + (who ? ' by ' + esc(who) : '') : 'Not sent') + (to ? ' · ' + (x ? 'now ' : 'to ') + esc(to) : ' · no email address') + '</small></span>' +
      (to ? '<button type="button" class="nx-btn sm' + lockCls(mine) + '" data-a="confSend" data-id="' + esc(b.id) + '"' + lockIf(mine, LOCK.classMail) + '>' + lockIco(mine, 'mail') + (x ? 'Send again' : 'Send') + '</button>' : '') + '</li>';
  }).join('');
  return mailBlock('Class confirmation email', '<ul class="nx-list">' + rows + '</ul>');
}
/* the document list for an enrolment comes from its course (nex_qualifications.doc_group) */
function docTypesFor(e) {
  const q = REF.quals.find(x => x.id === e.qualification_id);
  return q && q.doc_group ? (REF.docTypes || []).filter(t => t.group_key === q.doc_group) : [];
}
function docsBadge(c) {
  let miss = 0, any = false;
  c.enr.forEach(e => { const ts = docTypesFor(e); if (!ts.length) return; any = true; const got = new Set(c.docs.filter(d => d.enrolment_id === e.id).map(d => d.doc_type_id)); const bad = new Set((c.problems || []).filter(p => p.enrolment_id === e.id).map(p => p.doc_type_id)); miss += ts.filter(t => (docNeed(t, e) === 'need' || bad.has(t.id)) && !got.has(t.id)).length; });   /* a care work document only counts once they have said Yes (docNeed in pl-core.js); a problem counts as missing */
  return any ? (miss ? ' · ' + miss + ' missing' : ' · complete') : '';
}
/* the course's document list (Missing, Received, Problem; tick boxes until DS.ready), inside its enrolment's section on the Enrolments and payments tab. note: what the section's heading says about it. */
function courseDocsBlock(c, e) {
  const types = docTypesFor(e);
  const wrap = (head, inner, btn) => '<div class="nx-subblock">' + (btn ? '<div class="nx-sub-r"><h4 class="nx-sub-t">' + head + '</h4>' + btn + '</div>' : '<h4 class="nx-sub-t">' + head + '</h4>') + inner + '</div>';
  if (!types.length) return { note: '', html: wrap('Documents', '<div style="padding:0 16px 16px" class="nx-muted">' + (e.qualification_id ? 'There is no document list for this course yet.' : 'Choose a qualification on this enrolment to see its document list.') + '</div>') };
  const got = {}; c.docs.filter(d => d.enrolment_id === e.id).forEach(d => { got[d.doc_type_id] = d; });
  const bad = {}; (c.problems || []).forEach(p => { if (p.enrolment_id === e.id && !got[p.doc_type_id]) bad[p.doc_type_id] = p; });   /* a problem counts as needed and not received */
  /* a care work document they said No to is not shown, unless it was ticked anyway. The count is out of the documents that are needed, plus any optional one already received or with a problem. */
  const shown = types.filter(t => docNeed(t, e) !== 'off' || got[t.id] || bad[t.id]), counted = shown.filter(t => docNeed(t, e) === 'need' || got[t.id] || bad[t.id]);
  const n = counted.filter(t => got[t.id]).length, np = docProblemCount(counted.filter(t => bad[t.id]).length);
  return { note: counted.length ? ' · ' + n + ' of ' + counted.length + ' documents' + np : '', html: wrap('Documents · ' + n + ' of ' + counted.length + ' received' + np,
    careWorkQuestion(e, types) + (c.probsBad ? '<div class="nx-help" role="alert" style="padding:0 16px 8px">Document problems could not be loaded, so some may show as Missing. Refresh the page.</div>' : '') +
    '<ul class="nx-list nx-doclist">' + shown.map(t => { const g = got[t.id], maybe = docNeed(t, e) === 'maybe';
      if (DS.ready) return docStateRow(e, t, { doc: g, prob: bad[t.id], maybe });
      return '<li><label class="nx-check"><input type="checkbox" data-doc="' + t.id + '" data-enr="' + e.id + '"' + (g ? ' checked' : '') + '> <span><b>' + esc(t.name) + '</b>' + (t.note ? '<small>' + esc(t.note) + '</small>' : '') + '</span></label>' +
        (g ? '<span class="nx-muted">' + esc(fmtDate(g.received_on)) + (g.created_by ? ' · ' + esc(g.created_by) : '') + '</span>' : maybe ? '<span class="nx-pill">' + maybeWords(t) + '</span>' : '<span class="nx-pill warn">Missing</span>') + '</li>'; }).join('') + '</ul>', docsAllBtn(c, e, 'course')) };
}
/* The question above an aged care document list: has this student worked in aged care or disability care? Three buttons (Not asked yet, Yes, No), saved on the enrolment
   (nex_enrolments.care_work) as soon as one is pressed. Shown only when the list has care work documents (and so only after scripts/sql/care-work-docs.sql). */
function careWorkQuestion(e, types) {
  const cw = types.filter(t => t.only_if === 'care_work' && CW.ready);
  if (!cw.length) return '';
  const cur = cwKey(e.care_work), id = 'cwq_' + e.id, names = cw.map(t => t.name.trim().toLowerCase()).join(' and ');
  const help = cur === 'yes' ? 'The ' + names + ' are needed.' : cur === 'no' ? 'The ' + names + ' are not asked for.' : 'Until someone asks, the ' + names + ' are optional and do not count as missing.';
  return '<div class="nx-cwq"><span class="nx-lbl" id="' + id + '">Has worked in aged care or disability care?</span>' +
    '<div class="nx-seg" role="group" aria-labelledby="' + id + '">' + CARE_WORK.map(o => '<button type="button" data-a="careWork" data-enr="' + e.id + '" data-v="' + o.key + '" aria-pressed="' + String(o.key === cur) + '"' + lockIf(!ME.viewOnly, LOCK.vo) + '>' + esc(o.label) + '</button>').join('') + '</div>' +
    '<div class="nx-help">' + esc(help) + '</div></div>';
}
/* placement documents are not needed while the enrolment's Placement status is Not decided or No
   (the same rule as the database function nex_plc_off; PLC_OFF and plcOff are in pl-core.js). Yes or Done brings them back. A blank status does not switch them off. */
/* the documents needed before placement (doc group 'placement'). A course document of the same name also counts when it is received there,
   the same way the database rule counts them. A problem never counts (r.on stays empty); r.from says when the course list is where the row's state comes from. */
function placementDocState(c, e) {
  if (plcOff(e.placement_status) || courseTakes(e.qualification_id) !== 'both') return { rows: [], miss: 0, last: null, off: true };
  const types = (REF.docTypes || []).filter(t => t.group_key === 'placement');
  const nameOf = id => { const t = (REF.docTypes || []).find(x => x.id === id); return t ? t.name.trim().toLowerCase() : ''; };
  const mine = c.docs.filter(d => d.enrolment_id === e.id), bad = (c.problems || []).filter(p => p.enrolment_id === e.id);
  const rows = types.map(t => {
    const own = mine.find(d => d.doc_type_id === t.id), other = own ? null : mine.find(d => nameOf(d.doc_type_id) === t.name.trim().toLowerCase());
    const ownBad = own || other ? null : bad.find(p => p.doc_type_id === t.id), prob = own || other ? null : ownBad || bad.find(p => nameOf(p.doc_type_id) === t.name.trim().toLowerCase()) || null;
    return { t, own, other, prob, from: other ? 'received' : prob && !ownBad ? 'problem' : '', on: (own || other || {}).received_on || null };
  });
  const miss = rows.filter(r => !r.on).length, last = !miss && rows.length ? rows.map(r => r.on).sort().pop() : null;
  return { rows, miss, last };
}
/* Passport and visa: Enrolment asks for them at the start, so Placement only sees them (Sanny, 22 Dec 2026). They are not on the placement list in the database
   (scripts/sql/placement-passport-visa.sql), so they never hold up a placement or its 3-week wait. These rows copy the course list and cannot be pressed. */
const PLC_MIRROR = /^(passport|visa)\b/i;
function placementMirror(c, e, rows) {
  const types = docTypesFor(e).filter(t => PLC_MIRROR.test(t.name.trim()) && !rows.some(r => r.t.name.trim().toLowerCase() === t.name.trim().toLowerCase()));
  if (!types.length) return '';
  return '<div class="nx-help" style="padding:12px 16px 4px;border-top:1px solid var(--nx-line)"><b>From the enrolment checklist.</b> Enrolment collects these, so they are only shown here. They do not affect the 3-week wait.</div>' +
    '<ul class="nx-list nx-doclist">' + types.map(t => {
      const d = docOf(c.docs, e.id, t.id), p = d ? null : docOf(c.problems, e.id, t.id);
      const who = (at, by) => '<small class="nx-docwho">' + [fmtDate(at), by].filter(Boolean).map(esc).join(' · ') + '</small>';
      return '<li class="nx-docrow nx-docmirror"><div class="nx-docname"><b>' + esc(t.name) + '</b>' + (d ? who(d.received_on, d.created_by) : p ? docProblemLine(p.note, who(p.updated_at || p.created_at, p.updated_by || p.created_by)) : '') + '</div>' +
        (d ? '<span class="nx-pill ok">Received</span>' : p ? '<span class="nx-pill bad">Problem</span>' : '<span class="nx-pill">Missing</span>') + '</li>'; }).join('') + '</ul>';
}
function placementDocsSection(c, e, title) {
  if (courseTakes(e.qualification_id) !== 'both') return '';
  const st = placementDocState(c, e);
  if (st.off) { const why = statusLabel('placement_queue', e.placement_status);
    return section('Placement documents' + (c.enr.length > 1 ? ' (' + title + ')' : '') + ' · not needed', '<div class="nx-muted" style="padding:16px">Not needed while the Placement status is <b>' + esc(why) + '</b>. If it changes to Yes, the documents come back and the student goes into the placement email box on the Overview.</div>'); }
  if (!st.rows.length) return '';
  return section('Placement documents' + (c.enr.length > 1 ? ' (' + title + ')' : '') + ' · ' + (st.rows.length - st.miss) + ' of ' + st.rows.length + ' received' + docProblemCount(st.rows.filter(r => r.prob).length) + (st.last ? ' · complete ' + fmtDate(st.last) : ''),
    '<div class="nx-docall"><div class="nx-help">All of these are needed before a placement request is sent or a student goes in a batch. The 3-week wait counts from the day the last one arrives.</div>' + docsAllBtn(c, e, 'placement') + '</div>' +
    '<ul class="nx-list nx-doclist">' + st.rows.map(r => {
      if (DS.ready) return docStateRow(e, r.t, { doc: r.own || r.other, prob: r.prob, from: r.from });
      /* ticked in the course list: untick it there */
      return '<li><label class="nx-check"><input type="checkbox" data-doc="' + r.t.id + '" data-enr="' + e.id + '"' + (r.on ? ' checked' : '') + (r.other ? ' disabled title="Ticked in the course list above"' : '') + '> <span><b>' + esc(r.t.name) + '</b>' + (r.t.note ? '<small>' + esc(r.t.note) + '</small>' : '') + '</span></label>' +
        (r.on ? '<span class="nx-muted">' + esc(fmtDate(r.on)) + (r.own && r.own.created_by ? ' · ' + esc(r.own.created_by) : (r.other ? ' · from the course list' : '')) + '</span>' : '<span class="nx-pill warn">Missing</span>') + '</li>'; }).join('') + '</ul>' + placementMirror(c, e, st.rows));
}
/* Class needed and Placement status on an enrolment. The block is a row of label-and-value items (.nx-cnitem).
   Class needed: the setting and who may change it.
   The value shows once: plain text for Full class, a pill for the other two (the word is in the pill, so it never relies on colour). The Change button sits beside the value.
   Everyone sees it; Change is locked (padlock, reason on tap) for roles that may not use it, and for a view-only sign-in (data-w). */
let CN_SETTLE = null;   /* the enrolment whose value was just saved: its value fades in once (CSS .nx-cnsettle) */
let PC_SETTLE = null;   /* the same for Placement status */
function classPlacementBlock(c, e) {
  const takes = courseTakes(e.qualification_id); if (takes === 'none') return '';   /* this course has no class and no placement */
  const ok = canClassNeeded(), mine = e.class_needed || 'full', word = esc(classNeedLabel(mine)), fade = CN_SETTLE === e.id ? ' nx-cnsettle' : '';
  const val = mine === 'full' ? '<span' + (fade ? ' class="nx-cnsettle"' : '') + '>' + word + '</span>' : '<span class="nx-pill info nx-cnpill' + fade + '">' + word + '</span>';
  return '<div class="nx-cnblock"><div class="nx-cnitem"><div class="nx-lbl">Class needed</div><div class="nx-cnval">' + val +
    '<button type="button" class="nx-btn sm' + lockCls(ok) + '" data-a="cneed" data-id="' + e.id + '" data-w aria-label="' + lockLabel(ok, 'Change class needed', LOCK.classNeed) + '"' + lockIf(ok, LOCK.classNeed) + '>' + lockIco(ok, 'edit') + 'Change</button></div></div>' +
    (PS.plc && takes === 'both' ? plcStatusItem(e) : '') +
    (mine === 'none' && takes === 'both' ? '<p class="nx-muted nx-cnhint">Send the placement documents email yourself, from the Placement email section on the Overview tab.</p>' : '') + '</div>';
}
/* the Placement status item of that block: the status as a pill (the word is in the pill) or Not decided (a blank status), and Change, for everyone except view-only accounts. */
function plcStatusItem(e) {
  const ok = !ME.viewOnly, why = LOCK.vo, k = e.placement_status, fade = PC_SETTLE === e.id ? ' nx-cnsettle' : '';
  const val = k ? '<span class="' + fade.trim() + '">' + pill('placement_queue', k) + '</span>' : '<span class="nx-muted' + fade + '">Not decided</span>';
  return '<div class="nx-cnitem"><div class="nx-lbl">Placement status</div><div class="nx-cnval">' + val +
    '<button type="button" class="nx-btn sm' + lockCls(ok) + '" data-a="plcst" data-id="' + e.id + '" data-w aria-label="' + lockLabel(ok, 'Change placement status', why) + '"' + lockIf(ok, why) + '>' + lockIco(ok, 'edit') + 'Change</button></div></div>';
}
/* A payment's place in the payment queue, on the student page: the same Application and payment tag lists as on Payments (pyQSel), for the same people (Processing, Accounts, admins).
   Everyone else sees them greyed with the reason. One queue row for the payment, or it is only shown. */
function srQueueRows(c, p) { return c.queue.filter(q => q.payment_id === p.id); }
function srAppCell(c, p) {
  if (p.voided_at) return '<span class="nx-muted">Voided</span>';
  const qr = srQueueRows(c, p), st = pyInlineState(p, qr), who = money(p.amount) + ' paid ' + fmtDate(p.paid_on);
  if (st === 'none') return '<span class="nx-muted">–</span>';
  if (st === 'many') return qr.map(q => q.processing_step ? pill('processing', q.processing_step) : '').join(' ') + ' <span class="nx-muted">In the queue ' + qr.length + ' times</span>';
  return '<div class="nx-srq">' + pyQSel(qr[0], 'processing_step', st, who) + (st === 'ro' ? '' : pyQSel(qr[0], 'queue_status', st, who)) + '</div>';
}
/* save one of the two. A failed save puts the old value back and says why. Processed also moves the other payments of the enrolment and its status (the database does that), so the page is drawn again. */
async function srQueueSave(s, c) {
  const k = s.dataset.qf, tag = k === 'queue_status', old = s.dataset.old || '', v = s.value || null, q = c.queue.find(x => x.id === s.dataset.qe);
  if (!q || (!tag && k !== 'processing_step') || (v || '') === old) return;
  if (!canEditPay()) { s.value = old; return showError(new Error(ME.viewOnly ? VIEW_ONLY_MSG : 'Only the Processing and Accounts teams can change the payment queue.')); }
  if (!tag && !v) { s.value = old; return; }
  const at = (c.enr.find(e => e.id === q.enrolment_id) || {}).stage || null;
  if (!tag && v === 'processed' && pyStays(at) && !(await confirmBox('Mark the application as Processed?', pyStayAsk(at), 'Mark as Processed'))) { s.value = old; return; }
  s.disabled = true; s.setAttribute('aria-busy', 'true');
  try {
    await upd('nex_payment_queue', 'id=eq.' + q.id, tag ? { queue_status: v, updated_by: ME.name } : { processing_step: v, updated_by: ME.name });
    toast((tag ? payTagWord() : 'Application') + ' saved', false, pyTagNoUndo(tag, old) ? false : undefined); render();
  } catch (e) { s.value = old; s.disabled = false; s.removeAttribute('aria-busy'); showError(e, 'That did not save, so it is back as it was'); }
}
function tabMoney(c) {
  /* + Enrolment lives here, not in the page header. With no enrolment the empty state below has its own Add enrolment button. */
  const addBar = '<div class="nx-btnrow nx-enradd"><button type="button" class="nx-btn sm' + lockCls(!ME.viewOnly) + '" data-a="addEnr" data-w aria-label="' + lockLabel(!ME.viewOnly, 'Add an enrolment', LOCK.vo) + '"' + lockIf(!ME.viewOnly, LOCK.vo) + '>' + lockIco(!ME.viewOnly, 'plus') + 'Enrolment</button></div>';
  const pev0 = c.pnewest || {}, payRow = p => '<tr' + (p.voided_at ? ' class="nx-voided"' : '') + ' data-payrow="' + p.id + '"><td>' + esc(fmtDate(p.paid_on)) + '</td><td class="nx-money">' + money(p.amount) + '</td>' + (payClass(p) ? (b => '<td>' + (b ? esc((b.nex_class_sessions.kind === 'renewal' ? (Array.isArray(b.sections) && b.sections.length ? renText(b.sections) : 'Renewal') : 'Class') + ' · ' + fmtDate(b.nex_class_sessions.class_date)) : 'Class or renewal') + '</td>')(c.books.find(x => x.id === p.booking_id && x.nex_class_sessions)) : '') + '<td>' + esc(p.reference || p.payer_name || '–') + '</td><td>' + payStatusHtml(p, true) + (pdTag(p) ? ' ' + pdTag(p) : '') + payVoidNote(p) + '</td><td><div class="nx-btnrow nx-pmacts">' + (p.voided_at || pmPendingFor(p.id) ? '' : '<button class="nx-btn sm' + lockCls(canEditPay()) + '" data-a="editPay" data-id="' + p.id + '"' + lockIf(canEditPay(), payLockWhy(LOCK.pay)) + '>' + lockIco(canEditPay(), 'edit') + 'Edit</button>') + pmButtons(p, pev0[p.id]) + '</div></td></tr>';
  /* money for a class or a renewal: its own section, so it never looks like course fees */
  const vp = c.pays.filter(payClass), visits = VS.ready && (vp.length || vsIs(c.s) || c.books.some(b => (b.nex_class_sessions || {}).kind === 'renewal' && !bkOff(b.status))) ? section('Classes and renewals' + (sumPaid(vp) ? ' · ' + money(sumPaid(vp)) + ' paid' : ''), (canCash() ? '<div class="nx-btnrow" style="padding:12px 16px"><button type="button" class="nx-btn sm" data-a="addVisitPay" data-w>' + ico('plus') + 'Payment</button></div>' : '') + (vp.length ? '<div class="nx-tablewrap"><table class="nx-table auto tight"><thead><tr><th>Date</th><th>Amount</th><th>What for</th><th>Reference</th><th>Payment check</th><th></th></tr></thead><tbody>' + vp.map(payRow).join('') + '</tbody></table></div>' : '<div class="nx-muted" style="padding:0 16px 16px">No class or renewal payments.</div>'), { key: 'visits' }) : '';
  const loose = l => l.length ? section('Payments not linked to an enrolment', '<div class="nx-tablewrap"><table class="nx-table auto tight"><tbody>' + l.map(payRow).join('') + '</tbody></table></div>') : '';
  if (!c.enr.length && vsIs(c.s)) return visits + loose(c.pays.filter(p => !payClass(p)));
  if (!c.enr.length) return empty('No enrolments', 'Add an enrolment to track the fee, stage and payments.') + '<div style="padding:0 16px 16px;text-align:center"><button type="button" class="nx-btn primary' + lockCls(!ME.viewOnly) + '" data-a="addEnr" data-w aria-label="' + lockLabel(!ME.viewOnly, 'Add an enrolment', LOCK.vo) + '"' + lockIf(!ME.viewOnly, LOCK.vo) + '>' + lockIco(!ME.viewOnly, 'plus') + 'Add enrolment</button></div>' + visits + loose(c.pays.filter(p => !payClass(p)));
  const linked = new Set(), pev = c.pnewest || {};   /* pev: the newest history entry of each payment (Restore, Move back) */
  const cards = c.enr.map(e => {
    const ps = c.pays.filter(p => p.enrolment_id === e.id); ps.forEach(p => linked.add(p.id));
    const rf = c.refunds.filter(r => r.enrolment_id === e.id);
    const paid = sumPaid(ps) - rf.reduce((t, r) => t + Number(r.amount), 0), pend = sumPending(ps);
    const fee = Number(e.fee || 0); const bal = fee - paid;
    const docs = courseDocsBlock(c, e), name = (qualName(e.qualification_id) || 'Enrolment') + (e.year ? ' · ' + e.year : '');
    return section(name + docs.note,
      '<div style="padding:16px;display:flex;flex-wrap:wrap;gap:16px;align-items:center"><div><label class="nx-lbl" for="enrSt' + e.id + '">Status</label><select class="nx-sel sm" id="enrSt' + e.id + '" data-stage="' + e.id + '">' + selectOpts(stageOpts(c.isStudent, e.stage), e.stage, 'Not set') + '</select>' + (c.isStudent ? '<div class="nx-muted" style="margin-top:4px;font-size:11px">' + 'Incomplete docs and Docs completed follow the documents ticked below. Placement sets itself.' + (payStOn() ? ' If the application is already processed, Docs completed moves on to Processed.' : '') + '</div>' : '<div class="nx-muted" style="margin-top:4px;font-size:11px">Incomplete docs and Docs completed follow the documents ticked below. Leads go up to Docs completed until $200 is paid.</div>') + '</div>' +
      '<div><div class="nx-lbl">Agreed fee</div><div class="nx-money">' + (fee ? money(fee) : '–') + '</div></div><div><div class="nx-lbl">Paid</div><div class="nx-money" data-paidof="' + e.id + '" data-v="' + paid + '">' + money(paid) + '</div>' + (pend ? '<div class="nx-muted" style="font-size:11px">' + '<a href="' + payGoHref(ps.find(p => !p.voided_at && p.verify_status === 'pending_verification') || {}) + '" title="Open it in Payments, To verify">' + money(pend) + ' pending verification</a></div>' : '') + '</div><div><div class="nx-lbl">Balance</div><div class="nx-money ' + (bal > 0 ? 'nx-neg' : 'nx-pos') + '">' + (fee ? money(bal) : '–') + '</div></div><div class="nx-grow"></div>' +
      '<div class="nx-btnrow">' + (canCash() ? '<button class="nx-btn sm" data-a="addPay" data-id="' + e.id + '">' + ico('plus') + 'Payment</button>' : '') + '<button class="nx-btn sm" data-a="refund" data-id="' + e.id + '">Refund</button>' + (fee > 0 && paid >= fee ? '<button class="nx-btn sm" data-a="invoice" data-id="' + e.id + '" data-tool="slip" style="display:none">' + ico('notebook') + 'Invoice</button>' : '') + '<button class="nx-btn sm" data-a="editEnr" data-id="' + e.id + '">' + ico('edit') + 'Edit</button><button type="button" class="nx-btn sm' + lockCls(ME.admin) + '" data-a="rmEnr" data-id="' + e.id + '"' + lockIf(ME.admin, LOCK.admin) + '>' + lockIco(ME.admin, 'archive') + 'Remove</button></div></div>' +
      (e.other_college ? '<div style="padding:0 16px 8px"><span class="nx-pill info">Course at a different college</span> <span class="nx-muted">No form needed.</span></div>' : '') +
      (enrClosed(e) ? '<div style="padding:0 16px 8px"><span class="nx-pill">Closed</span> <span class="nx-muted">' + esc(statusLabel('enrolment', e.stage)) + '</span></div>' : '') +
      classPlacementBlock(c, e) +
      (e.notes || e.follow_up_note ? '<div style="padding:0 16px 12px" class="nx-muted">' + esc(e.notes || '') + '</div>' : '') +
      (ps.length || rf.length ? '<div class="nx-tablewrap"><table class="nx-table auto tight nx-paytbl"><thead><tr><th>Date</th><th>Amount</th><th>Instalment</th><th>Method</th><th>Reference</th><th>Payment check</th><th>Application</th><th></th></tr></thead><tbody>' +
        ps.map(p => { const qr = srQueueRows(c, p), q = qr[0], own = ['edit', 'locked'].includes(pyInlineState(p, qr)); return '<tr' + (p.voided_at ? ' class="nx-voided"' : '') + ' data-payrow="' + p.id + '"><td>' + esc(fmtDate(p.paid_on)) + '</td><td class="nx-money">' + money(p.amount) + (q && q.queue_status && !p.voided_at && !own ? ' ' + payTagPill(q.queue_status) : '') + '</td><td>' + (x => x ? esc(x.label) : '–')(instalmentOf(e.fee, ps, p.id)) + '</td><td>' + esc(p.method || '–') + '</td><td>' + esc(p.reference || p.payer_name || '–') + '</td><td>' + payStatusHtml(p, true) + (pdTag(p) ? ' ' + pdTag(p) : '') + payVoidNote(p) + '</td><td>' + srAppCell(c, p) + '</td><td><div class="nx-btnrow nx-pmacts">' + (p.voided_at || pmPendingFor(p.id) ? '' : '<button class="nx-btn sm' + lockCls(canEditPay()) + '" data-a="editPay" data-id="' + p.id + '"' + lockIf(canEditPay(), payLockWhy(LOCK.pay)) + '>' + lockIco(canEditPay(), 'edit') + 'Edit</button>') + pmButtons(p, pev[p.id]) + '</div></td></tr>'; }).join('') +
        rf.map(r => '<tr><td>' + esc(fmtDate(r.refunded_on)) + '</td><td class="nx-money nx-neg">-' + money(r.amount).replace('-', '') + '</td><td></td><td>Refund</td><td>' + esc(r.reason || '–') + '</td><td></td><td>Approved by ' + esc(r.approved_by || '–') + '</td><td></td></tr>').join('') + '</tbody></table></div>' : '<div style="padding:0 16px 16px" class="nx-muted">No payments recorded.</div>') + docs.html, { key: 'enr:' + e.id });
  }).join('');
  return addBar + cards + visits + loose(c.pays.filter(p => !linked.has(p.id) && !payClass(p)));
}
/* the note box, at the top of the timeline on the Overview tab */
function noteBox() { return '<div class="nx-notebox"><label class="nx-lbl" for="noteText">Add a note</label><textarea class="nx-ta" id="noteText" rows="3" maxlength="4000" placeholder="Write something the rest of the team should know. Everyone on staff can see it."></textarea><div class="nx-btnrow"><button type="button" class="nx-btn primary sm" data-a="postNote">Post note</button><span class="nx-muted">Visible to all staff</span></div></div>'; }
function noteItem(n) {
  const mine = ME.admin || n.created_by === ME.name;
  return '<li><span class="dot info">' + ico('notebook') + '</span><div><b>' + esc(n.created_by || 'Staff') + '</b> added a note<div class="nx-note-body">' + esc(n.body) + '</div><time>' + fmtDT(n.created_at) + (mine ? ' · <button type="button" class="nx-linkbtn" data-a="delNote" data-id="' + n.id + '">Delete</button>' : '') + '</time></div></li>';
}
async function studentAction(a, ds, c) {
  const s = c.s;
  if (a === 'postNote') {
    const box = $('#noteText'), body = box ? box.value.trim() : '';
    if (!body) { if (box) { box.setAttribute('aria-invalid', 'true'); box.focus(); } toast('Write the note first', true); return; }
    const btn = $('[data-a="postNote"]'); if (btn) btn.disabled = true;
    try { const row = await ins('nex_student_notes', { student_id: s.id, body, created_by: ME.name }); c.notes = [row].concat(c.notes || []); toast('Note posted'); }
    catch (e) { if (btn) btn.disabled = false; throw e; }
    return showActivity(c);
  }
  if (a === 'delNote') {
    if (!await confirmBox('Delete this note', 'It disappears for everyone.', 'Delete')) return;
    await del('nex_student_notes', 'id=eq.' + ds.id); c.notes = (c.notes || []).filter(n => n.id !== ds.id); toast('Note deleted'); return showActivity(c);
  }
  if (a === 'docsAll') return pressDocsAll(ds, c);   /* everything still missing on one list */
  if (a === 'docState') return pressDocState(ds, c);   /* Missing, Received or Problem on a document */
  if (a === 'careWork') {   /* the care work answer on an enrolment's document list (careWorkQuestion) */
    if (ME.viewOnly) return toast(VIEW_ONLY_MSG, true);
    const e = c.enr.find(x => x.id === ds.enr); if (!e) return;
    const v = cwVal(ds.v); if (v === (e.care_work == null ? null : e.care_work)) return;
    const btns = $$('[data-a="careWork"][data-enr="' + e.id + '"]'); btns.forEach(x => { x.disabled = true; });   /* one answer at a time */
    try { await upd('nex_enrolments', 'id=eq.' + e.id, { care_work: v }); } catch (err) { btns.forEach(x => { x.disabled = false; }); throw err; }
    e.care_work = v; await docStageRead(c, e.id);
    toast(v === true ? 'Saved. The care work documents are now needed.' : v === false ? 'Saved. The care work documents are no longer asked for.' : 'Saved as not asked yet.'); return render();
  }
  if (a === 'copyInfo') return copyInfo(c);
  if (a === 'editStu') return editContact(s, c.enr);
  if (a === 'editDet') {
    const d = c.d;
    const f = [{ k: 'dob', label: 'Date of birth', type: 'date', value: d.dob }, { k: 'usi', label: 'USI', value: d.usi, help: 'Unique Student Identifier, 10 characters' },
      ...sbFields(d), studentFields(s).find(x => x.k === 'outside_sydney'),
      { k: 'emergency_name', label: 'Emergency contact', value: d.emergency_name }, { k: 'emergency_phone', label: 'Emergency phone', type: 'tel', value: d.emergency_phone }, { k: 'emergency_relation', label: 'Relationship', value: d.emergency_relation },
      { k: 'disability', label: 'Disability', value: d.disability }, { k: 'indigenous_status', label: 'Indigenous status', value: d.indigenous_status }];
    const m = formModal('Edit personal details', f, async ({ outside_sydney, ...v }) => {
      if (v.usi) { const u = usiSay(v.usi); if (u.ok === false && u.v !== usiSay(d.usi).v) throw fieldError('#f_usi', u.say); v.usi = u.v; }   /* a wrong one that was already there does not stop them saving something else */
      await api('rpc/nex_save_details', { method: 'POST', body: { p_student: s.id, p: v } });
      if (outside_sydney !== !!s.outside_sydney || sb.hand()) await upd('nex_students', 'id=eq.' + s.id, { outside_sydney });   /* after the details, so a tick changed by hand beats the one worked out from the postcode */
      toast('Saved'); render();
    }), sb = sbBind(m.el);
    usiBind($('#f_usi', m.el));
    return m;
  }
  if (a === 'archive') { if (!ME.admin) return toast('Only admins can archive records.', true); if (await confirmBox(c.isStudent ? 'Archive student' : 'Archive lead', fullName(s) + ' will be hidden from lists. Their records are kept.', 'Archive', true)) { await upd('nex_students', 'id=eq.' + s.id, { deleted_at: new Date().toISOString() }); toast('Archived'); go(c.isStudent ? '#/students' : '#/leads'); } return; }
  if (a === 'wipe') {
    if (!ME.admin) return toast('Only admins can permanently delete records.', true);
    const who = fullName(s), kind = c.isStudent ? 'student' : 'lead';
    const m = openModal({ title: 'Delete ' + kind + ' permanently', noFocus: true,
      body: '<p style="margin:0 0 10px"><b>' + esc(who) + '</b> and everything tied to them will be erased: enrolments, documents, bookings, calls, emails, notes and tasks. This cannot be undone.</p>' +
        '<p class="nx-muted" style="margin:0 0 10px">People with payments or refunds, or on the blacklist, cannot be wiped. Archive them instead. A record of who deleted what is kept in the audit log.</p>' +
        '<label class="nx-lbl" for="wipeConfirm">Type <b>DELETE</b> to confirm</label><input class="nx-in" id="wipeConfirm" autocomplete="off" spellcheck="false">',
      buttons: [{ label: 'Cancel', close: true }, { label: 'Delete permanently', primary: true, run: async mm => {
        if (($('#wipeConfirm', mm.el).value || '').trim() !== 'DELETE') throw new Error('Type DELETE (capital letters) to confirm.');
        await api('rpc/nex_wipe_student', { method: 'POST', body: { p_student: s.id } });
        toast('Deleted permanently'); go(c.isStudent ? '#/students' : '#/leads');
      } }] });
    return;
  }
  if (a === 'courseOk') {
    if (ME.viewOnly) throw new Error(VIEW_ONLY_MSG);
    await api('rpc/nex_course_ok', { method: 'POST', body: { p_student: s.id, p_said: ds.said } }); toast('Marked as checked. The warning is gone.'); return render();
  }
  if (a === 'nameOk') {
    if (ME.viewOnly) throw new Error(VIEW_ONLY_MSG);
    await api('rpc/nex_name_ok', { method: 'POST', body: { p_student: s.id, p_said: ds.said, p_ours: ds.ours } }); toast('Marked as checked. The warning is gone.'); return render();
  }
  if (a === 'welcomeSend') {
    if (!canWelcomeMail()) return toast('Only the Enrolment team can send the enrolment email.', true);
    if (c.welcome && c.welcome.status === 'sent' && !(await confirmBox('Send again', 'They were already sent the enrolment email. Send it to ' + s.email + ' again?', 'Send again'))) return;
    await api('rpc/nex_queue_welcome', { method: 'POST', body: { p_student: s.id } }); toast('Enrolment email is on its way'); return render();
  }
  if (a === 'plcSend') {
    if (!canPlacementMail()) return toast('Only the Placement team can send the placement email.', true);
    return mailDialog({ title: 'Placement email: ' + fullName(s), fn: 'nex-send-placement-docs', key: 'student_id', htmlPreview: true, empty: 'There is no email address on this record.', onDone: () => render(),
      load: async () => { const last = lastPlacementMail(c), by = last && (last.updated_by || last.created_by);
        return [{ id: s.id, name: fullName(s), sub: s.email || '', off: !s.email, offNote: 'No email address', sentNote: last ? 'Already sent' + (by ? ' by ' + by : '') + ' on ' + fmtDate(last.updated_at) + '. Tick to send again' : '' }]; } });
  }
  if (a === 'confSend') {
    if (!canClassMail()) return toast('Only the Evershine team can send the class confirmation.', true);
    const bk = c.books.find(b => b.id === ds.id); if (!bk) return;
    return confirmEmail(null, c.books, bk);
  }
  if (a === 'fillForm') return openTool('formcraft', { student: s.id });
  if (a === 'invoice') return openTool('slip', { student: s.id, enrolment: ds.id });
  if (a === 'addEnr') {
    await psReady();
    if (ENR_ASKING) return;   /* a second quick click while the check is open must not stack another */
    if (!c.enr.length) return enrolmentForm(s, null, c.isStudent);
    ENR_ASKING = true;
    let pick; try { pick = await enrolWarnModal(s, c); } finally { ENR_ASKING = false; }   /* they already have one: ask first, so a change to the last one is not entered as a second enrolment */
    if (pick === 'edit') return enrolmentForm(s, c.enr[0], c.isStudent);
    if (pick === 'new') return enrolmentForm(s, null, c.isStudent);
    return;
  }
  if (a === 'editEnr') { await psReady(); return enrolmentForm(s, c.enr.find(e => e.id === ds.id), c.isStudent); }
  if (a === 'cneed') return classNeededForm(c.enr.find(e => e.id === ds.id));
  if (a === 'plcst') return placementStatusForm(c.enr.find(e => e.id === ds.id));
  if (a === 'addPay') return paymentForm({ student: s, enrolment: c.enr.find(e => e.id === ds.id) });
  if (a === 'editPay') { if (!canEditPay()) return toast(ME.viewOnly ? VIEW_ONLY_MSG : 'Only the Processing and Accounts teams can edit a payment.', true); return editPayment(c.pays.find(p => p.id === ds.id), () => render()); }
  if (a === 'rmEnr') {
    if (!ME.admin) return showError(new Error('Only admins can remove enrolments.'));
    const en = c.enr.find(e => e.id === ds.id); if (!en) return;
    if ((c.pays || []).some(p => p.enrolment_id === en.id) || (c.refunds || []).some(r => r.enrolment_id === en.id) || (c.plcs || []).some(p => p.enrolment_id === en.id) || (c.reqs || []).some(r => r.enrolment_id === en.id) || (c.queue || []).some(q => q.enrolment_id === en.id)) return showError(new Error('This enrolment has payments, refunds or a placement on it, so it cannot be removed. Move them to another enrolment first, or leave it as it is.'));
    if (!await confirmBox('Remove enrolment', (qualName(en.qualification_id) || 'This enrolment') + (en.year ? ' ' + en.year : '') + ' for ' + fullName(s) + ' will be hidden from lists, the placement queue and reports. The student stays.', 'Remove', true)) return;
    await upd('nex_enrolments', 'id=eq.' + en.id, { deleted_at: new Date().toISOString() });
    toast('Enrolment removed'); return render();
  }
  if (a === 'refund') return refundForm(c.enr.find(e => e.id === ds.id), c.pays);
  if (a === 'addTask') return taskForm(null, () => render(), s);
  if (a === 'doneTask') { await upd('nex_tasks', 'id=eq.' + ds.id, { status: 'done' }); toast('Task done'); return render(); }
  if (a === 'startCycle') return startFollowups(c);
  if (a === 'addFu') return addFollowup(c);
  if (a === 'doneFu') return doneFollowup(ds.id);
  if (a === 'nyOffer') return ME.viewOnly ? toast(VIEW_ONLY_MSG, true) : emailOffer(c);
  if (a === 'nyOfferNo') { nyOfferNo(s.id, true); return render(); }
  if (a === 'emailFu') return emailFollowup(s, c.followups.find(f => f.id === ds.id));
  if (a === 'doneDetails') { await upd('nex_students', 'id=eq.' + s.id, { needs_details: false, flagged_to: null }); toast('Marked complete'); return render(); }
  if (a === 'vsInt') { await psReady(); return vsInterested(s); }
  if (a === 'vsMake') return vsMake(c);
  if (a === 'addVisitPay') { const l = vsVisitOpts(c.books, vsIs(s) || s.course_type === 'class_only' || !c.enr.length); return paymentForm({ student: s, enrolment: null, what: { list: l.concat([{ id: 'class', label: 'Another class or renewal' }]), value: l.length ? l[0].id : 'class' } }); }
  if (a === 'bookFA') return bookClassModal(s, (c.enr.find(e => e.id === ds.id) || c.enr[0] || {}).id || null, () => render());
}

/* picking a qualification fills the agreed fee with that course's standard fee, unless someone typed a different one */
function standardFee(m, qSel, feeSel, fillNow = true) {
  const q = $('#' + qSel, m.el), fe = $('#' + feeSel, m.el); if (!q || !fe) return;
  let auto = fe.value === '' ? true : (REF.quals.some(x => x.default_fee != null && String(Number(x.default_fee)) === fe.value));
  fe.addEventListener('input', () => { auto = false; });
  const apply = () => { const c = REF.quals.find(x => x.id === q.value); if (c && (auto || fe.value === '')) { fe.value = c.default_fee != null ? String(Number(c.default_fee)) : ''; auto = true; } };   /* a course with no standard fee yet: empty, never the last course's fee */
  q.addEventListener('change', apply);
  if (fillNow && fe.value === '') apply();
}
/* Edit enrolment: another course brings its standard fee when the fee on it was only the old course's standard fee. A fee agreed with the student (any other amount), or one typed just now, is kept, and the line under it says so.
   Going back to the first course puts the first fee back. Before 28 Dec 2026 the fee never moved, so a Certificate III kept the AIN course's $1500. */
function courseFee(m, e) {
  const q = $('#f_qualification_id', m.el), fe = $('#f_fee', m.el); if (!q || !fe) return;
  const std = id => { const c = REF.quals.find(x => x.id === id); return c && c.default_fee != null ? String(Number(c.default_fee)) : ''; }, first = q.value, was = fe.value === '' ? '' : String(Number(fe.value));
  let typed = false; const note = document.createElement('div'); note.className = 'nx-help'; note.setAttribute('role', 'status'); fe.parentElement.appendChild(note);
  fe.addEventListener('input', () => { typed = true; note.textContent = ''; });
  q.addEventListener('change', () => {
    const to = std(q.value); note.textContent = '';
    if (q.value === first) { if (!typed) fe.value = was; return; }
    if (!typed && was === std(first) && to) { fe.value = to; if (to !== was) note.textContent = 'Changed from $' + was + ' to $' + to + ', the standard fee for this course.'; }
    else if (!typed && was !== '' && was === std(first)) { fe.value = ''; note.textContent = 'There is no standard fee for this course yet. Type the fee agreed with the student.'; }
    else { if (!typed) fe.value = was; if (to && fe.value !== '' && String(Number(fe.value)) !== to) note.textContent = 'Kept at $' + Number(fe.value) + '. The standard fee for this course is $' + to + '.'; }
  });
}
/* the Class needed select: locked with its reason when this person's role (or a view-only sign-in) may not change it, otherwise with a line about existing bookings */
function classNeedField(e) {
  const f = { k: 'class_needed', label: 'Class needed', type: 'select', options: CLASS_NEED, value: (e && e.class_needed) || 'full', required: true, blank: 'Choose', full: true };
  if (ME.viewOnly) { f.locked = LOCK.vo; f.required = false; } else if (!canClassNeeded()) { f.locked = LOCK.classNeed; f.required = false; } else f.help = 'Any class booking they already have stays as it is.';
  return f;
}
/* the block of the Edit enrolment form about class and placement: Class needed, then Placement status (once the placement SQL has been run) */
function classPlacementFields(e) {
  return [{ k: 'class_head', type: 'head', label: 'Class and placement' }, classNeedField(e), ...(PS.plc ? [placementStatusField(e, !e.id)] : [])];
}
/* the Change button on the enrolment card: one select, saved on its own. Errors show inside the dialog (formModal), never in a toast. */
function classNeededForm(e) {
  if (!e) return;
  const f = classNeedField(e); delete f.locked;
  const who = '<div class="nx-help" style="margin:0 0 12px">' + esc((qualName(e.qualification_id) || 'Enrolment') + (e.year ? ' \u00b7 ' + e.year : '')) + '</div>';
  return formModal('Class needed', [f], async v => {
    if (!canClassNeeded()) throw new Error('View-only accounts cannot change Class needed.');
    const now = v.class_needed || 'full';
    if (now === (e.class_needed || 'full')) return;   /* nothing changed: the dialog just closes */
    await upd('nex_enrolments', 'id=eq.' + e.id, { class_needed: now });
    CN_SETTLE = e.id; toast('Class needed updated');
    Promise.resolve(render()).catch(() => {}).then(() => setTimeout(() => { if (CN_SETTLE === e.id) CN_SETTLE = null; }, 120));
  }, 'Save', who);
}
/* the Change button on the enrolment card for Placement status: one select, saved on its own. Errors show inside the dialog. */
function placementStatusForm(e) {
  if (!e) return;
  let warned = false;
  const f = placementStatusField(e); delete f.locked;
  const who = '<div class="nx-help" style="margin:0 0 12px">' + esc((qualName(e.qualification_id) || 'Enrolment') + (e.year ? ' \u00b7 ' + e.year : '')) + '</div>';
  return formModal('Placement status', [f], async (v, m) => {
    if (ME.viewOnly) throw new Error(VIEW_ONLY_MSG);
    const now = v.placement_status || null;
    if (plcSame(e, now)) {   /* nothing changed. A blank status counts as Not decided: say so in the dialog instead of closing as if it had been saved; an unchanged real value just closes */
      if (!e.placement_status && now === 'plc_nyc') { plcNote(m, 'No change: this is already Not decided.'); return false; }
      return;
    }
    if (!warned) { const w = await plcWarnLookup(e, now); if (w) { warned = true; plcWarnBox(m, w, () => { warned = false; }); return false; } }
    await upd('nex_enrolments', 'id=eq.' + e.id, { placement_status: now });
    PC_SETTLE = e.id; toast('Placement status updated');
    Promise.resolve(render()).catch(() => {}).then(() => setTimeout(() => { if (PC_SETTLE === e.id) PC_SETTLE = null; }, 120));
  }, 'Save', who);
}
/* Yellow check before a second enrolment. Resolves 'edit', 'new', or null (Cancel, Escape, click outside). The newest enrolment is c.enr[0]. */
let ENR_ASKING = false;
function enrolWarnModal(s, c) {
  const last = c.enr[0], more = c.enr.length - 1;
  const stg = last.stage ? statusLabel('enrolment', last.stage) : '';
  const what = (qualName(last.qualification_id) || 'a course') + (last.year ? ' · ' + last.year : '') + (stg ? ', ' + stg : '');
  const msg = fullName(s) + ' already has an enrolment (' + what + ')' + (more > 0 ? ' and ' + more + (more === 1 ? ' other' : ' others') : '') + '. This adds a NEW enrolment. It does not change the last one.';
  return new Promise(res => {
    let pick = null;
    const choose = v => m => { pick = v; m.close(); return false; };   /* false: openModal leaves the closing to us */
    const m = openModal({ title: 'Add a new enrolment?', noFocus: true, onClose() { res(pick); },
      body: '<div class="nx-warnbox" role="alert">' + esc(msg) + '</div>',
      buttons: [{ label: 'Cancel', close: true }, { label: 'Edit last enrolment', run: choose('edit') }, { label: 'Yes, add new', primary: true, run: choose('new') }] });
    m.el.classList.add('nx-enrwarn');
    const t0 = Date.now();   /* a double-click on + Enrolment lands its second click on the backdrop; ignore backdrop clicks for the first moment */
    m.el.addEventListener('mousedown', e => { if (e.target === m.el && Date.now() - t0 < 450) e.stopImmediatePropagation(); }, true);
    setTimeout(() => { const b = $$('.modal-f .nx-btn', m.el)[1]; if (b && !m.gone) b.focus({ preventScroll: true }); }, 40);   /* the safe choice has the focus, not Yes */
  });
}
function enrolmentForm(s, e, isStudent) {
  e = e || {};
  const f = [{ k: 'qualification_id', label: 'Qualification', type: 'select', options: REF.quals.filter(q => q.active || q.id === e.qualification_id), value: e.qualification_id, blank: 'Not set' },
    { k: 'year', label: 'Year', type: 'number', value: e.year || new Date().getFullYear() }, { k: 'stage', label: 'Status', type: 'select', options: stageOpts(isStudent, e.stage), value: e.stage, blank: 'Not set' },
    { k: 'fee', label: 'Agreed fee ($)', type: 'number', value: e.fee }, { k: 'enrolled_on', label: 'Enrolled on', type: 'date', value: e.enrolled_on || (e.id ? '' : sydToday()), help: e.id ? '' : 'A date in the last 7 days starts follow-ups.' },   /* an enrolment with no date shows none: saving the form must not date it today */
    { k: 'agent_id', label: 'Agent', type: 'select', options: REF.agents.filter(a => a.active), value: e.agent_id, blank: 'Self / no agent' },
    { k: 'owner', label: 'Looked after by', type: 'select', options: REF.staff, value: e.owner, blank: 'Nobody yet' }, { k: 'fee_note', label: 'Fee note', value: e.fee_note },
    { k: 'other_college', label: 'Doing the course at a different college (no form needed)', type: 'check', value: !!e.other_college, full: true },
    ...classPlacementFields(e),
    { k: 'notes', label: 'Notes', type: 'textarea', value: e.notes, full: true }];
  let warned = false, takes = courseTakes(e.qualification_id);
  const em = formModal(e.id ? 'Edit enrolment' : 'New enrolment', f, async (v, m) => {
    if (e.id && (v.enrolled_on || '') === (e.enrolled_on || '')) delete v.enrolled_on;   /* only sent when staff changed it */
    if (e.id && (v.stage || '') === (e.stage || '')) delete v.stage;   /* same: a form left open must not put an old status over the one Payments set meanwhile */
    if (!!v.other_college === !!e.other_college) delete v.other_college;   /* only sent when it changed */
    if (takes === 'none') delete v.class_needed; if (takes !== 'both') delete v.placement_status;   /* not shown for this course: the database sets them (nex_course_takes) */
    if ('class_needed' in v && (v.class_needed || 'full') === (e.class_needed || 'full')) delete v.class_needed;   /* same: only sent when it changed (a locked field is never in v) */
    if ('placement_status' in v && plcSame(e, v.placement_status)) delete v.placement_status;   /* same: only sent when it changed, so a stale form never undoes a newer value (a locked field is never in v) */
    if (e.id && v.placement_status !== undefined && !warned) { const w = await plcWarnLookup(e, v.placement_status); if (w) { warned = true; plcWarnBox(m, w, () => { warned = false; }); return false; } }
    if (e.id) { await upd('nex_enrolments', 'id=eq.' + e.id, v); const w = v.stage ? await stageAfter(e.id, v.stage) : ''; if (w) { toast(w); render(); return; } } else await ins('nex_enrolments', Object.assign({ student_id: s.id, created_by: ME.name }, v), true);
    toast('Saved'); render();
  });
  /* Class needed and Placement status show only for a course that has them. Picking such a course after one that has not puts them back to where a new enrolment starts. */
  const eq = $('#f_qualification_id', em.el), ecn = $('#f_class_needed', em.el), epl = $('#f_placement_status', em.el), hd = $('.nx-fhead', em.el); let mineSet = false;
  if (epl) epl.addEventListener('change', () => { mineSet = true; });
  const pick = (el, v) => { if (el && [...el.options].some(o => o.value === v)) el.value = v; };
  const takesPaint = first => {
    const was = takes; takes = courseTakes(eq.value);
    if (hd) hd.parentElement.hidden = takes === 'none'; if (ecn) ecn.parentElement.hidden = takes === 'none'; if (epl) epl.parentElement.hidden = takes !== 'both';
    if (first) return;
    if (was === 'none' && takes !== 'none' && ecn && !ecn.disabled) pick(ecn, 'full');
    if (epl && !epl.disabled && takes === 'both' && (was !== 'both' || (!e.id && !mineSet))) pick(epl, plcStart(eq.value));
  };
  if (eq) { eq.addEventListener('change', () => takesPaint(false)); takesPaint(true); }
  if (!e.id || e.fee == null || e.fee === '') standardFee(em, 'f_qualification_id', 'f_fee', !e.id); else courseFee(em, e);   /* a new enrolment, or an existing one with no fee yet: picking the course fills the standard fee (a fee someone already typed is never replaced) */
  return em;
}
/* shared: payment form. opts {student, enrolment} or none (global add with picker) */
/* "Was it found?" on both Record payment forms. Money not found: the student says they paid but it is not on the bank statement. It is saved as Not received with the reason, never counts as paid and
   joins no queue (the database keeps that mark on a new payment: scripts/sql/payment-not-found.sql). Student not found: the money came in and nobody knows whose it is, so it is saved on the payer's name
   under Unmatched. */
const payFoundFields = withStudent => [
  { k: 'found', label: 'Was it found?', type: 'select', options: [{ id: 'yes', label: 'Yes' }, { id: 'money', label: 'Money not found' }].concat(withStudent ? [{ id: 'student', label: 'Student not found' }] : []), value: 'yes', noBlank: true, required: true },
  { k: 'found_why', label: 'Why was the money not found? *', placeholder: 'For example: not on the statement yet', full: true, help: 'It is saved as Not received and does not count as paid. If the money turns up, record the payment again.' }];
/* the reason shows only for Money not found */
function payFoundWire(m, on) {
  const s = $('#f_found', m.el), w = $('#f_found_why', m.el).parentElement, go = () => { w.hidden = s.value !== 'money'; if (on) on(s.value); };
  s.addEventListener('change', go); go();
}
/* takes the two answers out of the form values: { pay, found, extra }. extra is what a Money not found payment is saved with */
function payFoundRead(v) {
  const { found, found_why, ...pay } = v;
  if (found === 'money' && !found_why) throw fieldError('#f_found_why', 'Say why the money was not found.');
  if (found === 'money' && String(pay.method || '').toLowerCase() === 'cash') throw fieldError('#f_found', 'Cash cannot be marked Money not found. If no cash was handed over, do not record a payment.');
  return { pay, found, extra: found === 'money' ? { verify_status: 'rejected', verify_note: found_why } : {} };
}
/* the database has the last word: if it did not keep the mark, the person is told, so nobody thinks the payment was left out of the totals */
function payFoundSaved(found, p) {
  if (found !== 'money') return false;
  if (p && p.verify_status === 'rejected') toast('Saved as Not received. It does not count as paid.');
  else showError(new Error('The payment was saved, but Yatra could not mark it as not found. Tell an admin so they can correct it.'));
  return true;
}
/* o.what: the choices for What is it for? ({ list, value }, see vsBookingChoices in pl-visitors.js). A visit is saved as pay_for 'class', never on the course. */
function paymentForm(o) {
  o = o || {};
  const what = o.student && VS.ready ? o.what : null;
  const f = (what ? [{ k: 'pay_what', label: 'What is it for?', type: 'select', options: what.list, value: what.value, noBlank: true, required: true, full: true, help: 'Class and renewal money is kept apart from course fees.' }] : []).concat([{ k: 'amount', label: 'Amount ($)', type: 'number', required: true }, { k: 'paid_on', label: 'Payment date', type: 'date', value: sydToday(), required: true },
    { k: 'method', label: 'Method', type: 'select', options: payMethodOpts(), value: canPay() ? '' : 'Cash', blank: 'Choose', required: true }, { k: 'reference', label: 'Reference', placeholder: 'Bank reference or receipt' },
    { k: 'method_help', type: 'help', text: payMethodHelp() },
    { k: 'payer_name', label: 'Paid by', value: o.student ? fullName(o.student) : '' }, { k: 'note', label: 'Note' }], o.student ? [splitField] : [], payFoundFields(false));
  const closed = enrClosed(o.enrolment);   /* a payment can be added to a closed enrolment: the form says so and asks for a tick */
  if (closed) f.push({ k: 'closed_ok', type: 'check', label: 'I understand and want to add it', full: true, help: ENR_CLOSED_WARN });
  const extra = o.student ? (o.showCourse && !what ? '<p class="nx-help" style="margin:0 0 12px">' + (o.enrolment ? 'This payment goes to <b>' + esc(qualName(o.enrolment.qualification_id) || 'their enrolment (no course chosen yet)') + '</b>, the course they enrolled in most recently.' : 'They have no enrolment yet, so this payment is saved on the student only.') + '</p>' : '') : '<div class="full" style="margin-bottom:12px"><div class="nx-warnbox">You will pick the student after you save this form. You can also leave the payment unmatched and link it later.</div></div>';
  const pm = formModal(o.student ? 'Record payment for ' + fullName(o.student) : 'Record payment', f, async (v0, m) => {
    const { closed_ok, split_on, pay_what, ...v1 } = v0, { pay: v, found, extra: nf } = payFoundRead(v1), visit = !!what && vsIsClassPick(pay_what), enr = visit ? null : o.enrolment;
    if (visit && split_on) throw fieldError('#f_pay_what', 'Class and renewal money is saved one person at a time. Untick the shared payment and record each person on their own.');
    if (closed && !visit && !closed_ok) throw fieldError('#f_closed_ok', 'Tick the box to add a payment to a closed enrolment.');
    const row = Object.assign({ student_id: o.student ? o.student.id : null, enrolment_id: enr ? enr.id : null, created_by: ME.name }, v, nf, visit ? vsPayFor(pay_what) : {});
    if (split_on) {
      if (found !== 'yes') throw fieldError('#f_found', 'A payment for more than one person can only be saved as found. Record each person on their own instead.');
      const all = await splitSave(m, row, splitRead(m, v.amount), o.addToQueue !== false); if (all === false) return false;
      cashMailAfter(all);
      if (o.after) o.after(all[0]); else render();
      return;
    }
    if (found !== 'money' && !await pdAsk(m, row)) return false;
    const p = await ins('nex_payments', row);
    if (found !== 'money' && enr && o.addToQueue !== false) await queuePayment(enr.id, p.id);
    if (!payFoundSaved(found, p)) toast(payDoneMsg(v.method, p));
    cashMailAfter([p]);
    if (o.after) o.after(p); else render();
  }, 'Save payment', extra);
  payFoundWire(pm);
  if (o.student) splitWire(pm, () => ({ s: o.student, e: o.enrolment || null, name: fullName(o.student) }));
  return pm;
}
function refundForm(e, pays) {
  if (!e) return;
  const mine = pays.filter(p => p.enrolment_id === e.id && payConfirmed(p));   /* only money that came in can be refunded */
  const f = [{ k: 'amount', label: 'Refund amount ($)', type: 'number', required: true }, { k: 'refunded_on', label: 'Refund date', type: 'date', value: sydToday(), required: true },
    { k: 'payment_id', label: 'Payment being refunded', type: 'select', options: mine.map(p => ({ id: p.id, label: fmtDate(p.paid_on) + ' · ' + money(p.amount) })), blank: 'Not linked' },
    { k: 'approved_by', label: 'Approved by', type: 'select', options: REF.staff, required: true, blank: 'Choose' }, { k: 'reason', label: 'Reason', type: 'textarea', full: true, required: true }];
  return formModal('Record refund', f, async v => { await ins('nex_refunds', Object.assign({ enrolment_id: e.id, created_by: ME.name }, v), true); toast('Refund recorded'); render(); });
}
