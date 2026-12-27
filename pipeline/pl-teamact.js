'use strict';
/* pl-teamact.js · Yatra · the "What the team has been up to" card on the Overview.
   One of the Yatra files loaded by nex.html (list and order: PL_FILES in the loader). All of them share one global scope.
   The database decides who sees what (rpc nex_team_activity, scripts/sql/team-activity.sql): your own team's people, admins everyone or one team, no team = only you.
   Nothing is recorded for this card: it reads the change history (nex_audit) and the follow-up, note, call and email logs that Yatra already keeps.
   Until the SQL is in, the function is missing (404) and the card stays hidden; asked again after 5 minutes. */

const TA = { off: false, offAt: 0, team: '', who: '', more: false, data: null, seq: 0 };
const TA_SHOW = 8;   /* lines shown before "Show more" */

/* one line of the feed in plain words; n > 1 with no student is bulk work (an import, a bulk edit) */
function taPhrase(it) {
  const d = String(it.detail || ''), n = Number(it.n || 1), bulk = n > 1 && !it.student;
  const [dk, ds] = d.split(':'), step = Number(ds) || 0;
  const many = (one, more) => bulk ? more.replace('{n}', n.toLocaleString('en-AU')) : one;
  switch (it.kind) {
    case 'lead_added': return many('added a lead', 'added {n} leads');
    case 'archived': return many('archived a record', 'archived {n} records');
    case 'record_updated': return many("updated a student's details", "updated {n} students' details");
    case 'record_deleted': return many('deleted a record', 'deleted {n} records');
    case 'enrolment_added': return many('added an enrolment', 'added {n} enrolments');
    case 'stage': return many('moved an enrolment to ', 'moved {n} enrolments to ') + statusLabel('enrolment', d);
    case 'placement_status': { const p = PLC_STATUS.find(x => x.key === d); return many('set placement status to ', 'set placement status on {n} enrolments to ') + (p ? p.label : 'Not decided'); }
    case 'fee': return many('updated a fee', 'updated {n} fees');
    case 'enrolment_updated': return many('updated an enrolment', 'updated {n} enrolments');
    case 'payment_added': return many('recorded a payment', 'recorded {n} payments');
    case 'payment_verified': return d === 'confirmed' ? many('verified a bank payment', 'verified {n} bank payments') : d === 'rejected' ? many('marked a payment not received', 'marked {n} payments not received') : many('changed a payment check', 'changed {n} payment checks');
    case 'cash_checked': return many('checked a cash handover', 'checked {n} cash handovers');
    case 'payment_voided': return many('voided a payment', 'voided {n} payments');
    case 'payment_linked': return many('linked a payment', 'linked {n} payments');
    case 'payment_deleted': return many('deleted a payment', 'deleted {n} payments');
    case 'processing': return many('set processing to ', 'set processing on {n} payments to ') + statusLabel('processing', d);
    case 'queue': return many('set the payment tag to ', 'set the payment tag on {n} payments to ') + (d ? payTagLabel(d) : 'blank');
    case 'doc_added': return many('received a document', 'received {n} documents');
    case 'doc_removed': return many('removed a document', 'removed {n} documents');
    case 'class_booked': return many('booked a class', 'booked {n} class seats');
    case 'attendance': return many('marked a class booking ', 'marked {n} class bookings ') + statusLabel('booking', d);
    case 'placement_plan': return many('set the placement plan to ', 'set the placement plan on {n} bookings to ') + (d === 'yes' ? 'Yes' : d === 'no' ? 'No' : d === 'done' ? 'Done' : 'blank');
    case 'booking_removed': return many('removed a class booking', 'removed {n} class bookings');
    case 'class_day': return many('added a class day', 'added {n} class days');
    case 'placed': return many('placed a student', 'placed {n} students');
    case 'placement_updated': return many('updated a placement', 'updated {n} placements');
    case 'placement_request': return many('added a placement request', 'added {n} placement requests');
    case 'placement_mail': return many('sent the placement documents', 'sent placement documents to {n} students');
    case 'class_mail': return many('sent a class confirmation', 'sent {n} class confirmations');
    case 'batch': return 'updated a placement batch';
    case 'logbook': return many('recorded a logbook', 'recorded {n} logbooks');
    case 'followup_done': return dk === 'lead_cycle' && step ? many('did the ' + ordinal(step) + ' lead follow-up', 'did {n} lead follow-ups') : dk === 'class_followup' ? many('did a class follow-up', 'did {n} class follow-ups') : many('finished a follow-up', 'finished {n} follow-ups');
    case 'followup_added': return many('added a follow-up', 'added {n} follow-ups');
    case 'note': return many('added a note', 'added {n} notes');
    case 'call': return many('logged a call', 'logged {n} calls');
    case 'email': return dk === 'lead_followup' && step ? many('sent the ' + ordinal(step) + ' follow-up email', 'sent {n} follow-up emails') : many('sent an email', 'sent {n} emails');
    default: return 'made a change';
  }
}
const TA_ICO = { lead_added: 'plus', enrolment_added: 'plus', stage: 'next', processing: 'check', queue: 'check', payment_added: 'cash', payment_verified: 'shield', cash_checked: 'shield', payment_voided: 'ban', payment_deleted: 'trash', record_deleted: 'trash', archived: 'archive', doc_added: 'doc', doc_removed: 'doc', class_booked: 'aid', attendance: 'aid', booking_removed: 'aid', class_day: 'calendar', placed: 'pin', placement_updated: 'pin', placement_request: 'pin', placement_status: 'pin', placement_plan: 'pin', batch: 'pin', placement_mail: 'mail', class_mail: 'mail', email: 'mail', followup_done: 'check', followup_added: 'list', note: 'edit', call: 'phone', logbook: 'notebook' };
const TA_WARN = { payment_voided: 1, payment_deleted: 1, record_deleted: 1, booking_removed: 1, doc_removed: 1 };

function taAgo(v) {
  const t = Date.parse(v); if (!t) return '';
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return m + ' min ago';
  if (m < 6 * 60) return Math.round(m / 60) + ' h ago';
  return fmtDT(v);
}
const taFirst = w => String(w || '').trim().split(/\s+/)[0] || w;

/* the card's frame; the Overview puts it in its right-hand column and loads it after the page is up, so the Overview never waits for it */
function teamActCard() {
  if (TA.off && Date.now() - TA.offAt < 5 * 60000) return '';
  afterRender(() => { if (TA.data) taPaint(); teamActLoad(); });   /* the page draws itself again when someone saves something: start from the last list, so the box does not shrink and grow back */
  return '<div class="nx-card nx-teamact" id="taCard"><div class="nx-card-h"><h3>What the team has been up to</h3><span id="taPick"></span></div><div id="taBody">' + taSkel() + '</div></div>';
}
function taSkel() { return '<div class="nx-muted" style="padding:16px">Loading the last 7 days…</div>'; }

async function teamActLoad() {
  const card = $('#taCard'); if (!card) return;
  const mine = ++TA.seq;
  let r;
  try {
    UNDO.mute++;   /* a read, not an action: it must not stop an Undo that is on screen */
    const ask = api('rpc/nex_team_activity?p_days=7&p_limit=40' + (ME.admin && TA.team ? '&p_team=' + encodeURIComponent(TA.team) : ''));   /* a GET: the function is stable, so it is a plain read (never a save, fine for view-only accounts) */
    UNDO.mute--;
    r = await (await ask).json();
  } catch (e) {
    if (mine !== TA.seq) return;
    if (e && (e.status === 404 || e.status === 400)) { TA.off = true; TA.offAt = Date.now(); card.remove(); return; }   /* the SQL is not in yet */
    const b = $('#taBody'); if (b) b.innerHTML = '<div class="nx-muted" style="padding:16px">' + esc(e && e.message ? e.message : 'Could not load team activity.') + '</div>';
    return;
  }
  if (mine !== TA.seq || !$('#taCard')) return;
  const same = TA.data && $('.nx-ta-people,li,a', $('#taBody')) && JSON.stringify(TA.data) === JSON.stringify(r || {}); TA.off = false; if (same) return; TA.data = r || {}; if (TA.who && !(TA.data.people || []).some(p => p.who === TA.who)) TA.who = '';
  taPaint();
}

function taPaint() {
  const r = TA.data || {}, body = $('#taBody'), pick = $('#taPick'); if (!body) return;
  if (pick) {
    const teams = Array.isArray(r.teams) ? r.teams : [];
    pick.innerHTML = teams.length ? '<select class="nx-sel sm" id="taTeam" aria-label="Whose activity">' + '<option value="">All teams</option>' + teams.map(t => '<option value="' + esc(t) + '"' + (String(t).toLowerCase() === String(TA.team).toLowerCase() ? ' selected' : '') + '>' + esc(t) + '</option>').join('') + '</select>' : '';
    const s = $('#taTeam'); if (s) s.onchange = () => { TA.team = s.value; TA.who = ''; TA.more = false; const b = $('#taBody'); if (b) b.innerHTML = taSkel(); teamActLoad(); };
  }
  const scope = r.scope === 'all' ? 'Everyone' : r.scope === 'me' ? 'Just you (no team set on your profile)' : (r.team ? r.team + ' team' : 'Your team');
  const people = (r.people || []).slice().sort((a, b) => (b.today - a.today) || String(b.last_at).localeCompare(String(a.last_at)));
  const items = (r.items || []).filter(i => !TA.who || i.who === TA.who);
  const shown = TA.more ? items : items.slice(0, TA_SHOW);
  const chips = people.length > 1 ? '<div class="nx-ta-people" role="group" aria-label="Show one person">' + people.map(p =>
    '<button type="button" class="nx-ta-person' + (TA.who === p.who ? ' on' : '') + '" data-who="' + esc(p.who) + '" aria-pressed="' + (TA.who === p.who) + '" title="' + esc(p.who) + (p.team && r.scope === 'all' ? ' · ' + esc(p.team) : '') + '"><span class="nx-avatar">' + esc(initials(p.who)) + '</span><span><b>' + esc(taFirst(p.who)) + '</b><small>' + (p.today ? p.today + ' today' : 'quiet today') + '</small></span></button>').join('') + '</div>' : '';
  const line = it => {
    const who = '<b>' + esc(taFirst(it.who)) + '</b>';
    const stu = it.student && it.student_id ? ' · <a href="#/students/' + encodeURIComponent(it.student_id) + '">' + esc(it.student) + '</a>' : '';
    const times = it.n > 1 && it.student ? ' <span class="nx-muted">(' + it.n + ' times)</span>' : '';
    return '<li><span class="dot' + (TA_WARN[it.kind] ? ' warn' : '') + '">' + ico(TA_ICO[it.kind] || 'edit') + '</span><div>' + who + ' ' + esc(taPhrase(it)) + stu + times + '<time datetime="' + esc(it.at) + '" title="' + esc(fmtDT(it.at)) + '">' + esc(taAgo(it.at)) + (r.scope === 'all' && it.team ? ' · ' + esc(it.team) : '') + '</time></div></li>';
  };
  body.innerHTML = '<div class="nx-ta-scope nx-muted">' + esc(scope) + ' · last 7 days</div>' + chips +
    (items.length ? '<ul class="nx-feed">' + shown.map(line).join('') + '</ul>' + (items.length > TA_SHOW ? '<div class="nx-ta-more"><button type="button" class="nx-btn quiet sm" id="taMore">' + (TA.more ? 'Show less' : 'Show ' + (items.length - TA_SHOW) + ' more') + '</button></div>' : '')
      : empty(TA.who ? 'Nothing from ' + taFirst(TA.who) + ' this week' : 'Nothing yet this week', 'Leads, enrolments, payments, classes, placements, follow-ups, notes and calls show here as people save them.'));
  body.querySelectorAll('.nx-ta-person').forEach(b => b.onclick = () => { TA.who = TA.who === b.dataset.who ? '' : b.dataset.who; TA.more = false; taPaint(); });
  const m = $('#taMore'); if (m) m.onclick = () => { TA.more = !TA.more; taPaint(); };
}
