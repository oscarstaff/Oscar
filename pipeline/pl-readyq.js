'use strict';
/* pl-readyq.js · Yatra · Placement "Ready" list, "On hold" list, and each student's placement profile.
   One of the Yatra files loaded by nex.html (list and order: PL_FILES in the loader). All of them share one global scope.

   The profile (table nex_placement_profile, one row per student) holds what the Placement team needs to know before sending someone out:
   preferred shift, irregular availability, English check, state / area they want, readiness, a hold, and a start date or aged care they asked for.
   The Ready list reads the view nex_placement_queue (everyone who has paid $200+, has no live placement, with their documents and profile),
   so a student appears there by themselves the moment their last placement document is ticked. */

const PP_STATES = ['NSW', 'NSW REGIONAL', 'ACT', 'VIC', 'QLD', 'WA', 'SA', 'NT', 'TAS'];
const PP_READY = [['desperate_ll', 'Desperate - LL'], ['desperate', 'Desperate'], ['can_go', 'Can go'], ['cant_go', "Can't go"]];
const PP_WAYS = [['call', 'By call'], ['email', 'By email'], ['both', 'By call and email'], ['other', 'Another way']];
const PP_ENDED = 'blended,certificate_issued,not_interested,issue';      /* enrolment stages that are over: never in the Ready list */
const PP_NEAR = 3;                                                       /* a batch counts as "their date" when it starts within this many days of the date they asked for */

function ppReadyLabel(k) { const x = PP_READY.find(r => r[0] === k); return x ? x[1] : ''; }
function ppWays(k) { const x = PP_WAYS.find(r => r[0] === k); return x ? x[1] : ''; }
function ppShiftText(r) {
  const s = (r.pref_shifts || []).map(k => (BT_SHIFTS.find(x => x[0] === k) || [0, k])[1]);
  const t = s.join(' + ') || '';
  return (t || r.availability !== 'irregular' ? (t || 'Not noted') : '') + (r.availability === 'irregular' ? (t ? ' + ' : '') + 'Irregular' : '');
}
function ppPills(r) {
  return (r.hold ? '<span class="nx-pill warn">On hold</span> ' : '') +
    (r.english_check === 'flagged' ? '<span class="nx-pill bad" title="' + esc(r.english_note || '') + '">English to be assessed</span> ' : '') +
    (r.availability === 'irregular' ? '<span class="nx-pill warn" title="' + esc(r.availability_note || '') + '">Irregular availability</span> ' : '') +
    (r.want_start || r.want_facility_id || r.want_facility_text ? '<span class="nx-pill info" title="Asked for a start date or aged care">Has a request</span> ' : '');
}
async function ppLoad(studentId) { const r = await sel('nex_placement_profile', 'select=*&student_id=eq.' + studentId); return r[0] || null; }
async function ppSave(studentId, patch) {
  const r = await api('nex_placement_profile?on_conflict=student_id', { method: 'POST', body: Object.assign({ student_id: studentId }, patch), headers: { Prefer: 'resolution=merge-duplicates,return=representation' } });
  const j = await r.json(); return Array.isArray(j) ? j[0] : j;
}

/* missing placement documents are a flag, never a stop (24 Dec 2026): a red pill with the names, and a line in the check below */
function ppMissN(r) { return r.placement_docs_missing + (r.placement_docs_missing === 1 ? ' document' : ' documents'); }
function ppMissPill(r) { return r && r.placement_docs_missing > 0 ? '<span class="nx-pill bad" title="' + esc('Still needed: ' + (r.placement_docs_missing_names || '')) + '">Missing ' + ppMissN(r) + '</span>' : ''; }
/* a phone number to press and call */
function ppPhone(p) { return p ? '<a class="nx-tel" href="tel:' + esc(String(p).replace(/[^\d+]/g, '')) + '">' + esc(fmtPhone(p)) + '</a>' : '<span class="nx-muted">No phone number</span>'; }
/* the views have no phone number: read it from the student record and put it on each row. A failed read leaves it empty, never breaks the list. */
async function ppPhones(rows) {
  const ids = [...new Set(rows.filter(r => r.phone === undefined).map(r => r.student_id))]; if (!ids.length) return rows;
  const got = await psChunks(ids, c => sel('nex_students', 'select=id,phone&id=in.' + inList(c))).catch(() => []), by = new Map(got.map(s => [s.id, s.phone]));
  rows.forEach(r => { if (by.has(r.student_id)) r.phone = by.get(r.student_id); });
  return rows;
}

/* ---------- the check before someone is sent to placement ----------
   Shows what the team has noted about this student (on hold, English to be assessed, irregular availability, asked for another date or aged care).
   Resolves true to carry on. A student on hold can only be placed by an admin. `where` = { facility_id, start } of the place they are going into. */
function ppGate(r, name, where) {
  r = r || {}; where = where || {};
  const items = [];
  if (r.placement_docs_missing > 0) items.push('<b>Missing ' + ppMissN(r) + '.</b> ' + esc(r.placement_docs_missing_names || '') + '<br>You can still place them. The aged care page keeps showing what is missing.');
  if (r.hold) items.push('<b>On hold.</b> ' + esc([r.hold_reason, r.hold_contact ? 'told ' + ppWays(r.hold_contact).toLowerCase() : '', r.hold_until ? 'back around ' + fmtDate(r.hold_until) : ''].filter(Boolean).join(' · ')) + (r.hold_note ? '<br>' + esc(r.hold_note) : ''));
  if (r.english_check === 'flagged') items.push('<b>English needs to be assessed.</b>' + (r.english_note ? ' ' + esc(r.english_note) : ''));
  if (r.availability === 'irregular') items.push('<b>Irregular availability.</b>' + (r.availability_note ? ' ' + esc(r.availability_note) : ' Check the shift with them first.'));
  if (r.want_start && where.start && Math.abs((new Date(r.want_start) - new Date(where.start)) / 864e5) > PP_NEAR) items.push('<b>Asked to start on ' + esc(fmtDate(r.want_start)) + '</b>, not this date.');
  if (r.want_facility_id && where.facility_id && r.want_facility_id !== where.facility_id) items.push('<b>Asked for a different aged care</b>' + (r.want_facility_text ? ': ' + esc(r.want_facility_text) : '') + '.');
  if (!items.length) return Promise.resolve(true);
  const blocked = r.hold && !ME.admin;
  return new Promise(res => {
    let done = false;
    openModal({ title: (blocked ? 'Cannot place ' : 'Before you place ') + (name || 'this student'), noFocus: true, onClose() { if (!done) res(false); },
      body: '<ul class="nx-list">' + items.map(x => '<li><div>' + x + '</div></li>').join('') + '</ul>' + (blocked ? '<div class="nx-help" style="margin-top:8px">Take them off hold first (Placement, On hold), or ask an admin.</div>' : ''),
      buttons: blocked ? [{ label: 'OK', close: true }] : [{ label: 'Cancel', close: true }, { label: 'Place anyway', primary: true, run: () => { done = true; res(true); } }] });
  });
}

/* ---------- hold ---------- */
function ppHoldForm(stu, pp, done) {
  pp = pp || {};
  const f = [{ k: 'hold_reason', label: 'Why is the placement on hold?', value: pp.hold_reason, required: true, full: true },
    { k: 'hold_contact', label: 'How did they tell us / how were they told?', type: 'select', options: PP_WAYS.map(([id, label]) => ({ id, label })), value: pp.hold_contact, required: true },
    { k: 'hold_until', label: 'Expected back around (optional)', type: 'date', value: pp.hold_until },
    { k: 'hold_note', label: 'Note', type: 'textarea', value: pp.hold_note, full: true }];
  return formModal(pp.hold ? 'Update hold' : 'Put placement on hold: ' + fullName(stu), f, async v => {
    const row = await ppSave(stu.id, Object.assign({ hold: true }, v)); toast('Saved'); await done(row);
  });
}
async function ppUnhold(stu, done) {
  if (!await confirmBox('Take off hold', fullName(stu) + ' goes back to the Ready list.', 'Take off hold')) return;
  try { const row = await ppSave(stu.id, { hold: false }); toast(fullName(stu) + ' is off hold'); await done(row); } catch (e) { toast(e.message, true); }
}

/* ---------- the Placement tab on a student ---------- */
function ppBadge(c) {
  const pp = c.pp || {}; let miss = 0, any = false;
  c.enr.forEach(e => { const st = placementDocState(c, e); if (st.rows.length) { any = true; miss += st.miss; } });
  return pp.hold ? ' · on hold' : (pp.english_check === 'flagged' ? ' · English check' : (any ? (miss ? ' · ' + miss + ' docs missing' : ' · docs complete') : ''));
}
const PP_OTHER = 'other';   /* "Another one" in the aged care list: only for the page, never saved */
function tabPlacement(c) {
  const pp = c.pp || {}, s = c.s;
  const chk = (k, l) => '<label class="nx-check"><input type="checkbox" data-pps="' + k + '"' + ((pp.pref_shifts || []).includes(k) ? ' checked' : '') + '> ' + l + '</label>';
  const facOpts = (c.facs || []).map(x => ({ id: x.id, label: x.label }));
  /* four short groups. Notes only show when there is something to note, and "Another one" in the aged care list opens a box for its name (28 Dec 2026) */
  const other = !pp.want_facility_id && !!pp.want_facility_text, grp = (t, inner) => '<fieldset class="pp-grp"><legend>' + t + '</legend><div class="pp-row">' + inner + '</div></fieldset>', f = x => fieldHtml(x, 'pp');
  const form = grp('Shifts',
    '<div><span class="nx-lbl">Preferred shift</span><div class="nx-btnrow pp-shifts">' + BT_SHIFTS.map(([k, l]) => chk(k, l)).join('') + '</div><div class="nx-help">Leave empty for no preference.</div></div>' +
    f({ k: 'availability', label: 'Availability', type: 'select', options: [{ id: 'regular', label: 'Regular' }, { id: 'irregular', label: 'Irregular (flagged when booking)' }], value: pp.availability || 'regular', noBlank: true }) +
    f({ k: 'availability_note', label: 'What is irregular?', value: pp.availability_note, placeholder: 'e.g. only Tue to Thu, works weekends' })) +
  grp('Where and when',
    f({ k: 'state', label: 'State', type: 'select', options: PP_STATES.map(x => ({ id: x, label: x })), value: pp.state, blank: 'Not set' }) +
    f({ k: 'interest_area', label: 'Area they want', value: pp.interest_area, placeholder: 'e.g. Strathfield' }) +
    f({ k: 'want_start', label: 'Wants to start on', type: 'date', value: pp.want_start }) +
    f({ k: 'want_facility_id', label: 'Aged care they want', type: 'select', options: facOpts.concat({ id: PP_OTHER, label: 'Another one (type its name)' }), value: other ? PP_OTHER : pp.want_facility_id, blank: 'No particular one' }) +
    f({ k: 'want_facility_text', label: 'Name of that aged care', value: pp.want_facility_text }) +
    f({ k: 'want_note', label: 'About their request', value: pp.want_note, placeholder: 'e.g. promised by an agent' })) +
  grp('Ready to go',
    f({ k: 'readiness', label: 'Readiness', type: 'select', options: PP_READY.map(([id, label]) => ({ id, label })), value: pp.readiness, blank: 'Not set' }) +
    f({ k: 'english_check', label: 'English', type: 'select', options: [{ id: 'flagged', label: 'Needs to be assessed (flagged when placing)' }, { id: 'assessed', label: 'Assessed, no concern' }], value: pp.english_check, blank: 'Nothing noted' }) +
    f({ k: 'english_note', label: 'English note', value: pp.english_note, placeholder: 'What did you notice?' })) +
  grp('Placement note', '<div class="full"><textarea class="nx-ta" id="pp_placement_note" rows="2" aria-label="Placement note" placeholder="Anything else the Placement team should know">' + esc(pp.placement_note || '') + '</textarea></div>');
  const hold = pp.hold
    ? '<div class="nx-warnbox"><b>On hold</b> since ' + esc(fmtDate(pp.hold_on)) + (pp.hold_by ? ' (' + esc(pp.hold_by) + ')' : '') + '. ' + esc(pp.hold_reason || '') + (pp.hold_contact ? ' · ' + esc(ppWays(pp.hold_contact)) : '') + (pp.hold_until ? ' · back around ' + esc(fmtDate(pp.hold_until)) : '') + (pp.hold_note ? '<br>' + esc(pp.hold_note) : '') +
      '<div class="nx-btnrow" style="margin-top:8px"><button class="nx-btn sm" id="ppHoldEdit">Update hold</button><button class="nx-btn sm primary" id="ppUnhold">Take off hold</button></div></div>'
    : '<div style="padding:16px"><button class="nx-btn" id="ppHold">' + ico('lock') + 'Put placement on hold</button><div class="nx-help">Use this when the student asks to wait and has been told by call or email. They move to Placement, On hold.</div></div>';
  const docs = c.enr.length && !c.enr.some(e => courseTakes(e.qualification_id) === 'both') ? section('Placement documents', '<div style="padding:16px" class="nx-muted">Not needed. ' + (c.enr.length > 1 ? 'Their courses have' : 'Their course has') + ' no placement.</div>') : c.enr.length ? c.enr.map(e => placementDocsSection(c, e, (qualName(e.qualification_id) || 'Enrolment') + (e.year ? ' · ' + e.year : ''))).join('') : section('Placement documents', '<div style="padding:16px" class="nx-muted">Add an enrolment to track the documents needed before placement.</div>');
  const reqs = (c.reqs || []).map(r => '<li><div><b>' + esc((r.nex_facilities || {}).name || r.facility_text || 'Request') + '</b> ' + pill('placement', r.status) + '<small>Request' + (r.emailed_on ? ' · emailed ' + esc(fmtDate(r.emailed_on)) : '') + '</small></div></li>');
  const plcs = (c.plcs || []).map(p => '<li><div><b>' + esc((p.nex_facilities || {}).name || p.facility_text || 'Placement') + '</b> ' + pill('placement_stage', p.status) + '<small>' + esc([p.start_date ? 'starts ' + fmtDate(p.start_date) : '', BT_SHIFT_L[p.shift] || ''].filter(Boolean).join(' · ')) + '</small></div></li>');
  return (hold.indexOf('nx-warnbox') > -1 ? hold : '') +
    section('Placement preferences and flags', '<div id="ppForm" class="pp-form">' + form + '<div class="pp-save"><button class="nx-btn primary" id="ppSave">Save</button></div></div>') +
    (pp.hold ? '' : section('Hold', hold)) + docs +
    (reqs.length || plcs.length ? section('Placement requests and placements', '<ul class="nx-list">' + plcs.concat(reqs).join('') + '</ul>') : '');
}
function ppBindTab(c, root, redraw) {
  const stu = c.s, again = async row => { c.pp = row || (await ppLoad(stu.id)); redraw(); };
  const q = id => $(id, root);
  if (q('#ppHold')) q('#ppHold').onclick = () => ppHoldForm(stu, c.pp, again);
  if (q('#ppHoldEdit')) q('#ppHoldEdit').onclick = () => ppHoldForm(stu, c.pp, again);
  if (q('#ppUnhold')) q('#ppUnhold').onclick = () => ppUnhold(stu, again);
  const av = q('#pp_availability'), an = q('#pp_availability_note');
  const sync = () => { if (an) an.closest('div').hidden = av.value !== 'irregular'; };
  if (av) { av.onchange = sync; sync(); }
  const en = q('#pp_english_check'), enn = q('#pp_english_note');
  const sync2 = () => { if (enn) enn.closest('div').hidden = !en.value; };
  if (en) { en.onchange = sync2; sync2(); }
  const fa = q('#pp_want_facility_id'), ft = q('#pp_want_facility_text');
  const sync3 = () => { ft.closest('div').hidden = fa.value !== PP_OTHER; };
  if (fa) { fa.onchange = () => { sync3(); if (fa.value === PP_OTHER) ft.focus(); }; sync3(); }
  if (q('#ppSave')) q('#ppSave').onclick = async () => {
    const btn = q('#ppSave'); btn.disabled = true;
    try {
      const get = k => { const el = q('#pp_' + k); const v = el ? el.value.trim() : ''; return v === '' ? null : v; };
      const patch = { pref_shifts: $$('[data-pps]', root).filter(x => x.checked).map(x => x.dataset.pps), availability: get('availability') || 'regular', availability_note: get('availability_note'),
        english_check: get('english_check'), english_note: get('english_note'), state: get('state'), interest_area: get('interest_area'), readiness: get('readiness'),
        want_start: get('want_start'), want_facility_id: get('want_facility_id'), want_facility_text: get('want_facility_text'), want_note: get('want_note'), placement_note: get('placement_note') };
      if (patch.want_facility_id === PP_OTHER) { patch.want_facility_id = null; if (!patch.want_facility_text) { btn.disabled = false; return showError(new Error('Type the name of the aged care, or choose No particular one.'), 'Which aged care?'); } }
      else patch.want_facility_text = null;
      c.pp = await ppSave(stu.id, patch); toast('Saved'); redraw();
    } catch (e) { toast(e.message, true); btn.disabled = false; }
  };
}

/* ---------- Placement > Ready ----------
   A table, one row per student (a student with two open enrolments shows once, on the enrolment furthest along). Cards are only for Batches.
   Two views:
     Ready to place:   every placement document is in. Green row edge and "3w+" once the 3 weeks (BT_WAIT_DAYS) since the last one have passed
                       and they can go into a batch; amber edge and "From <day>" before that.
     Collecting docs:  Placement status Yes and at least one placement document in, but not all. Shows how many are in and what is still needed.
   Never listed: anyone with a live placement, on placement hold, at an ended enrolment stage or with the enrolment itself on hold (stage hold),
   and anyone whose Placement status is Not decided, No or Done (psPlcOf 'no'). A blank Placement status still shows on Ready to place.
   The Placement status check needs nex_enrolments.placement_status (PS.plc); until it exists the lists are not filtered by it.
   Calls = calls logged for the Placement team only (nex_placement_queue.calls). "+" logs one more with nex_log_call, the same as the Call Log. */
const RD = { view: 'ready', q: '', pill: 'all', sets: null };
const RD_STAGES_OFF = PP_ENDED + ',hold';
const RD_FRESH = 60000;   /* the lists are kept this long; opening the tab again inside it draws at once */
const RD_PILLS = [['all', 'All'], ['priority', '3+ weeks'], ['flagged', 'Flagged E/IR'], ['missing', 'Missing info']];
const RD_READY_TONE = { desperate_ll: 'bad', desperate: 'warn', can_go: 'ok', cant_go: '' };
function rdWaitOf(r, today) {
  if (r.placement_docs_missing > 0 || !r.docs_complete_on) return { k: 'none', due: null, days: 0 };
  const due = btAddDays(r.docs_complete_on, BT_WAIT_DAYS), days = Math.max(0, Math.round((new Date(today + 'T12:00:00Z') - new Date(r.docs_complete_on + 'T12:00:00Z')) / 864e5));
  return { k: due <= today ? 'over' : 'under', due, days };
}
let PL_MIN = 500;
/* the Payment cell: paid, of the fee, and a thin bar. Green when paid in full, accent part paid, red below the placement minimum (with what is still needed). */
function rdPaid(r) {
  const paid = Number(r.paid_total || 0), fee = Number(r.fee || 0), low = !r.paid_ok, full = !low && fee > 0 && paid >= fee;
  const tone = low ? 'low' : full ? 'full' : 'part', pct = fee > 0 ? Math.min(100, Math.max(0, Math.round(paid / fee * 100))) : 0;
  const need = low ? '<div class="rd-need">Needs ' + esc(money(Math.max(0, (Number(PL_MIN) || 500) - paid))) + ' more</div>' : '';
  if (!(fee > 0)) return '<div class="rd-pay ' + tone + '"><div class="rd-pay-t"><b>' + esc(money(paid)) + '</b><span>paid</span></div>' + need + '</div>';
  return '<div class="rd-pay ' + tone + '"><div class="rd-pay-t"><b>' + esc(money(paid)) + '</b><span>' + (full ? 'paid in full' : 'of ' + esc(money(fee))) + '</span></div>' +
    '<span class="rd-bar" aria-hidden="true"><i style="width:' + pct + '%"></i></span>' + need + '</div>';
}
/* which filter pills a row belongs to */
function rdMissing(r) { return !!((!r.state && !r.interest_area) || !r.readiness || (!(r.pref_shifts || []).length && r.availability !== 'irregular')); }
function rdFlagged(r) { return r.english_check === 'flagged' || r.availability === 'irregular'; }
function rdPillHas(r, pill, today) {
  if (pill === 'priority') return RD.view === 'ready' && rdWaitOf(r, today).k === 'over';
  if (pill === 'flagged') return rdFlagged(r);
  if (pill === 'missing') return rdMissing(r);
  return true;
}
function rdHay(r) {
  return [fullName(r), qualName(r.qualification_id), r.state, r.interest_area, r.suburb, r.postcode, ppShiftText(r), ppReadyLabel(r.readiness), r.placement_note, r.phone, fmtPhone(r.phone)].filter(Boolean).join(' ').toLowerCase();
}
function rdFilter(rows, today) {
  const q = RD.q.trim().toLowerCase();
  return rows.filter(r => rdPillHas(r, RD.pill, today) && (!q || rdHay(r).includes(q)));
}
function rdSort(rows, today) {
  const rank = r => ({ over: 0, under: 1, none: 2 })[rdWaitOf(r, today).k], rr = r => { const i = ['desperate_ll', 'desperate', 'can_go', null, 'cant_go'].indexOf(r.readiness || null); return i < 0 ? 3 : i; };
  return rows.slice().sort((a, b) => (a.paid_ok ? 0 : 1) - (b.paid_ok ? 0 : 1) || rank(a) - rank(b) || (a.placement_docs_missing || 0) - (b.placement_docs_missing || 0) || rr(a) - rr(b) ||
    String(a.docs_complete_on || '9').localeCompare(String(b.docs_complete_on || '9')) || b.calls - a.calls || fullName(a).localeCompare(fullName(b)));
}
/* one row per student: the enrolment with the fewest documents missing, then the one complete longest; n = how many open enrolments they have here */
function rdOnePerStudent(rows) {
  const by = new Map();
  rows.forEach(r => { const a = by.get(r.student_id); if (!a) { by.set(r.student_id, Object.assign({ n_enr: 1 }, r)); return; }
    const better = (r.placement_docs_missing || 0) < (a.placement_docs_missing || 0) || ((r.placement_docs_missing || 0) === (a.placement_docs_missing || 0) && String(r.docs_complete_on || '9') < String(a.docs_complete_on || '9'));
    by.set(r.student_id, Object.assign({}, better ? r : a, { n_enr: a.n_enr + 1 })); });
  return [...by.values()];
}
/* leave out anyone whose Placement status says they are not going (Not decided, No, Done); `only` = keep just Yes */
async function rdByPlacementStatus(rows, only) {
  if (!rows.length || !(await psReady().then(() => PS.plc, () => false))) return rows;
  const ids = [...new Set(rows.map(r => r.enrolment_id))];
  const got = await psChunks(ids, c => selAll('nex_enrolments', 'select=id,placement_status&id=in.' + inList(c)));
  const st = new Map(got.map(e => [e.id, psPlcOf(e.placement_status)]));
  return rows.filter(r => only ? st.get(r.enrolment_id) === 'yes' : st.get(r.enrolment_id) !== 'no');
}
let RD_DOCS = 0, RD_SEQ = 0, RD_LOADING = null;
/* Both lists, kept in RD.sets with the time they were read. A fresh copy (under RD_FRESH) is reused; force reads again.
   Two callers at once share one read (the Placement page fills the Ready count while the tab itself may be loading). */
async function rdLoad(force) {
  if (!force && RD.sets && Date.now() - RD.sets.at < RD_FRESH) return RD.sets;
  if (!force && RD_LOADING) return RD_LOADING;
  const seq = ++RD_SEQ;
  const run = (async () => {
    const base = 'nex_placement_queue', q0 = 'select=*&has_placement=eq.false&hold=eq.false&stage=not.in.(' + RD_STAGES_OFF + ')';
    const types = await sel('nex_doc_types', 'select=id&group_key=eq.placement&active=eq.true');
    const nDocs = types.length;
    /* "some in" = fewer missing than there are placement documents; a student with none in is missing all of them and is left out by the database */
    const [done, some, min] = await Promise.all([
      selAll(base, q0 + '&placement_docs_missing=eq.0&order=enrolment_id'),
      nDocs > 1 ? selAll(base, q0 + '&placement_docs_missing=gt.0&placement_docs_missing=lt.' + nDocs + '&order=enrolment_id') : Promise.resolve([]),
      btMin().catch(() => 500)
    ]);
    const [a, b] = await Promise.all([rdByPlacementStatus(done, false), rdByPlacementStatus(some, true)]);
    const ready = rdOnePerStudent(a), readyIds = new Set(ready.map(x => x.student_id));
    const sets = { ready, collect: rdOnePerStudent(b).filter(r => !readyIds.has(r.student_id)), at: Date.now() };   /* someone ready on one enrolment is not also listed as collecting */
    await ppPhones(sets.ready.concat(sets.collect));
    if (seq === RD_SEQ) { RD_DOCS = nDocs; PL_MIN = min; RD.sets = sets; rdTabCount(); }   /* a newer read wins */
    return sets;
  })();
  RD_LOADING = run;
  try { return await run; } finally { if (RD_LOADING === run) RD_LOADING = null; }
}
/* the number on the Placement page's "Ready" button */
function rdTabCount() {
  const el = typeof document !== 'undefined' && document.getElementById('plReadyN'); if (!el || !RD.sets) return;
  const was = el.textContent, n = String(RD.sets.ready.length);
  if (was === n) return;
  el.textContent = n;
  if (was && typeof countTick === 'function') countTick(el, Number(n) > Number(was) ? 1 : -1);
}
function rdAsked(r) {
  const want = [r.want_start ? fmtDate(r.want_start) : '', r.want_facility_text || (r.want_facility_id ? 'a particular aged care' : '')].filter(Boolean).join(', ');
  return want ? '<div class="rd-asked" title="' + esc(r.want_note || '') + '">Asked for ' + esc(want) + '</div>' : '';
}
function rdNoteCell(r) {
  const id = esc(r.student_id);
  return rdAsked(r) + (r.placement_note
    ? '<button type="button" class="rd-note" data-note="' + id + '" title="Edit the placement note" aria-label="Edit the placement note for ' + esc(fullName(r)) + ': ' + esc(r.placement_note) + '">' + esc(r.placement_note) + '</button>'
    : '<button type="button" class="rd-addnote" data-note="' + id + '" aria-label="Add a placement note for ' + esc(fullName(r)) + '">+ Note</button>');
}
function rdRow(r, today) {
  const ready = RD.view === 'ready', w = rdWaitOf(r, today), id = esc(r.student_id), name = fullName(r), dash = '<span class="rd-dash" aria-label="Not set">—</span>';
  const edge = ready ? (w.k === 'over' ? ' rd-over' : ' rd-under') : '';
  const eB = r.english_check === 'flagged' ? '<span class="rd-flag bad" role="img" title="' + esc('English to be assessed' + (r.english_note ? ': ' + r.english_note : '')) + '" aria-label="' + esc('English to be assessed' + (r.english_note ? ': ' + r.english_note : '')) + '">E</span>' : '';
  const irB = r.availability === 'irregular' ? '<span class="rd-flag warn" role="img" title="' + esc('Irregular availability' + (r.availability_note ? ': ' + r.availability_note : '')) + '" aria-label="' + esc('Irregular availability' + (r.availability_note ? ': ' + r.availability_note : '')) + '">IR</span>' : '';
  const stu = '<td data-l="Student" class="rd-stu"><div class="rd-who"><a href="#/students/' + id + '" data-ppgo="1"><b>' + esc(name) + '</b></a>' + eB + irB +
    (r.n_enr > 1 ? '<span class="rd-sub">' + r.n_enr + ' enrolments</span>' : '') + '</div><div class="rd-sub rd-course">' + esc(qualName(r.qualification_id) || 'Course not set') + '</div><div class="rd-sub">' + ppPhone(r.phone) + '</div></td>';
  let docs;
  if (ready) {
    docs = (w.k === 'over' ? '<span class="nx-pill ok">Complete</span><span class="rd-tag" title="Waited 3 weeks: can go into a batch now">3w+</span>'
      : '<span class="nx-pill warn" title="' + esc('Every document is in. Can go into a batch from ' + btShort(w.due)) + '">From ' + esc(btShort(w.due)) + '</span>') +
      (r.docs_complete_on ? '<div class="rd-sub">' + esc(fmtDate(r.docs_complete_on)) + '</div>' : '');
  } else {
    const total = RD_DOCS || 0, inN = Math.max(0, total - (r.placement_docs_missing || 0)), miss = r.placement_docs_missing_names || '';
    docs = '<span class="nx-pill warn">' + inN + ' of ' + total + ' in</span>' + (miss ? '<div class="rd-sub rd-clamp" title="' + esc('Still needed: ' + miss) + '">' + esc(miss) + '</div>' : '');
  }
  const where = r.state || r.interest_area ? (r.state ? '<span class="nx-pill rd-state">' + esc(r.state) + '</span>' : '') + (r.interest_area ? '<div class="rd-sub">' + esc(r.interest_area) + '</div>' : '') : dash;
  const sh = ppShiftText(r), shift = sh === 'Not noted' ? '<span class="rd-none">Not noted</span>' : esc(sh);
  const rl = ppReadyLabel(r.readiness), rdy = rl ? '<span class="nx-pill' + (RD_READY_TONE[r.readiness] ? ' ' + RD_READY_TONE[r.readiness] : '') + '">' + esc(rl) + '</span>' : dash;
  const calls = Number(r.calls) || 0;
  return '<tr class="rd-tr' + edge + '" data-rq="' + id + '">' + stu +
    '<td data-l="Documents" class="rd-docs">' + docs + '</td>' +
    '<td data-l="State & area">' + where + '</td>' +
    '<td data-l="Shift" class="rd-shift">' + shift + '</td>' +
    '<td data-l="Readiness">' + rdy + '</td>' +
    '<td data-l="Payment" class="rd-paycell">' + rdPaid(r) + '</td>' +
    '<td data-l="Calls" class="rd-calls" title="Calls with the Placement team, from the Call Log"><span class="rd-n' + (calls ? '' : ' zero') + '">' + calls + '</span></td>' +
    '<td data-l="Notes" class="rd-notes">' + rdNoteCell(r) + '</td>' +
    '<td class="rd-act"><span class="nx-btnrow"><button type="button" class="nx-btn sm primary" data-place="' + id + '" aria-label="' + esc('Place ' + name) + '">Place</button><button type="button" class="nx-btn sm" data-hold="' + id + '">Hold</button></span></td></tr>';
}
/* the note in the Notes cell, edited where it is: Enter saves, Shift+Enter starts a new line, Escape or Cancel leaves it as it was.
   Same field as "Placement note" on the student's Placement tab. Empty saves nothing (null). */
function rdNoteEdit(r, td) {
  if (!td || td.querySelector('.rd-noteed')) return null;
  const name = fullName(r), tid = 'rdNote_' + String(r.student_id).replace(/[^a-z0-9-]/gi, '');
  td.innerHTML = rdAsked(r) + '<div class="rd-noteed"><label class="nx-sr" for="' + tid + '">Placement note for ' + esc(name) + '</label>' +
    '<textarea class="nx-ta rd-ta" id="' + tid + '" rows="2" placeholder="Add a placement note">' + esc(r.placement_note || '') + '</textarea>' +
    '<div class="rd-noteb"><button type="button" class="nx-btn sm primary" data-nsave>Save</button><button type="button" class="nx-btn sm quiet" data-ncancel>Cancel</button><span class="nx-help">Enter saves · Shift+Enter new line</span></div></div>';
  const ta = $('textarea', td), sv = $('[data-nsave]', td), cn = $('[data-ncancel]', td);
  let busy = false;
  const back = () => { td.innerHTML = rdNoteCell(r); const b = $('[data-note]', td); if (b) b.focus({ preventScroll: true }); };
  const save = async () => {
    if (busy) return; busy = true; sv.disabled = cn.disabled = true; sv.classList.add('busy');
    const v = ta.value.trim() || null;
    try {
      await ppSave(r.student_id, { placement_note: v });
      r.placement_note = v; back();
      toast(v ? 'Note saved for ' + name : 'Note cleared for ' + name);
      if (typeof swapIn === 'function') swapIn(td, true);
    } catch (e) { busy = false; sv.disabled = cn.disabled = false; sv.classList.remove('busy'); toast(e.message || 'Could not save the note. Try again.', true); }
  };
  ta.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (!busy) back(); return; }
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); save(); }
  });
  sv.onclick = save; cn.onclick = () => { if (!busy) back(); };
  ta.focus(); try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch (e) {}
  return { save, cancel: back };
}
/* Place: pick an aged care that has not started yet and a shift, straight from this list. It saves the same way as "Add student" on the aged care's page. */
function rdCards(cards, today) {
  return cards.filter(c => !c.is_others && c.nex_batches && btStart(c.nex_batches, c) >= today)
    .sort((a, b) => btStart(a.nex_batches, a).localeCompare(btStart(b.nex_batches, b)) || btCardName(a).localeCompare(btCardName(b)));
}
async function rdPlace(r, done) {
  const name = fullName(r), today = sydToday(), w = rdWaitOf(r, today), need = await btMin(), short = need - Number(r.paid_total || 0);
  let cards = [], places = [];
  const m = openModal({ title: 'Place ' + name, noFocus: true,
    body: '<p style="margin:0 0 10px">' + esc(qualName(r.qualification_id) || 'Course not set') + ' · ' + ppPhone(r.phone) + ' ' + ppMissPill(r) + '</p>' +
      (w.k === 'under' ? '<div class="nx-help" style="margin-bottom:8px">Their 3 weeks are up on ' + esc(btShort(w.due)) + '.</div>' : '') +
      (short > 0 ? '<div class="nx-help" style="margin-bottom:8px">They have ' + esc(money(r.paid_total || 0)) + ' received. The minimum is ' + esc(money(need)) + (ME.admin ? '.' : ', so only an admin can place them.') + '</div>' : '') +
      '<div class="nx-form"><div class="full"><label class="nx-lbl" for="rp_card">Aged care *</label><select class="nx-sel" id="rp_card" disabled><option value="">Loading…</option></select></div>' +
      '<div class="full"><label class="nx-lbl" for="rp_shift">Shift *</label><select class="nx-sel" id="rp_shift" disabled><option value="">Choose the aged care first</option></select></div></div>',
    buttons: [{ label: 'Cancel', close: true }, { label: 'Place', primary: true, run: async () => {
      const card = cards.find(c => c.id === $('#rp_card', m.el).value), shift = $('#rp_shift', m.el).value;
      if (!card) throw fieldError('#rp_card', 'Choose an aged care.');
      if (!shift) throw fieldError('#rp_shift', btShiftsFor(card).length ? 'Choose a shift.' : BT_NO_SHIFTS);
      const start = btStart(card.nex_batches, card);
      if (!await ppGate(r, name, { facility_id: card.facility_id, start })) return false;
      await ppInsert(card.nex_batches, card, r, shift);
      toast(name + ' placed at ' + btCardName(card)); done();
    } }] });
  const cs = $('#rp_card', m.el), ss = $('#rp_shift', m.el);
  const shifts = () => {
    clearErr(m);
    const card = cards.find(c => c.id === cs.value), list = card ? btShiftsFor(card) : [], want = (r.pref_shifts || []).find(k => list.some(x => x[0] === k)) || '';
    ss.disabled = !list.length;
    ss.innerHTML = '<option value="">' + (!card ? 'Choose the aged care first' : list.length ? 'Choose a shift' : 'No shifts with places') + '</option>' +
      list.map(([k, l]) => '<option value="' + k + '"' + (k === want ? ' selected' : '') + '>' + l + ' (' + btCount(places, card.id, k) + ' of ' + (card['quota_' + k] || 0) + ')</option>').join('');
  };
  cs.onchange = shifts;
  try {
    const all = await sel('nex_batch_facilities', 'select=*,nex_facilities(name,suburb),nex_batches(id,starts_on)&limit=1000');
    cards = rdCards(all, today);
    if (cards.length) places = await sel('nex_placements', 'select=id,status,shift,confirmation,batch_facility_id&batch_facility_id=in.' + inList(cards.map(c => c.id)) + '&limit=2000');
    if (m.gone) return;
    const asked = cards.filter(c => r.want_facility_id && c.facility_id === r.want_facility_id)[0];
    cs.innerHTML = '<option value="">' + (cards.length ? 'Choose an aged care' : 'No aged care is coming up. Add one in Batches first.') + '</option>' +
      cards.map(c => '<option value="' + c.id + '"' + (asked === c ? ' selected' : '') + '>' + esc(btCardName(c) + ' · ' + btShort(btStart(c.nex_batches, c)) + ' · ' + btCount(places, c.id) + ' of ' + (c.quota_am + c.quota_pm + c.quota_night) + ' places taken' + (asked === c ? ' (asked for)' : '')) + '</option>').join('');
    cs.disabled = !cards.length; shifts();
  } catch (e) { cs.innerHTML = '<option value="">Could not load</option>'; showErr(m, e); }
  return m;
}
async function renderReady(body) {
  const today = sydToday();
  const segBtn = (v, l) => '<button type="button" data-rdv="' + v + '" aria-pressed="' + (RD.view === v) + '">' + l + ' <span class="nx-count"><span class="nx-tabn" id="rdN_' + v + '">…</span></span></button>';
  const chip = ([k, l]) => '<button type="button" class="nx-chip" data-rdp="' + k + '" aria-pressed="' + (RD.pill === k) + '"' + (k === 'priority' ? ' title="Waited 3 weeks or more since the last document: place first"' : k === 'missing' ? ' title="No state or area, no readiness, or no shift noted"' : '') + '>' + l + ' <span class="nx-count" id="rdP_' + k + '"></span></button>';
  body.innerHTML = '<div class="nx-toolbar rd-bar1" style="border-top:0">' +
      '<div class="nx-seg" role="group" aria-label="Which students">' + segBtn('ready', 'Ready to place') + segBtn('collect', 'Collecting docs') + '</div>' +
      '<input class="nx-in sm rd-q" id="rdQ" type="search" aria-label="Search the list" placeholder="Search name, phone, state, shift or note" value="' + esc(RD.q) + '" autocomplete="off"></div>' +
    '<div class="nx-toolbar rd-bar2" role="group" aria-label="Show only">' + RD_PILLS.map(chip).join('') + '</div>' +
    '<div class="rd-legend" id="rdLegend"><span><span class="rd-flag bad" aria-hidden="true">E</span>English to be assessed</span><span><span class="rd-flag warn" aria-hidden="true">IR</span>Irregular availability</span>' +
      '<span class="rd-key rd-k-ok">Waited 3 weeks, place first</span><span class="rd-key rd-k-warn">Still in the 3 weeks</span></div>' +
    '<div class="rd-sum nx-muted" id="rdSum" aria-live="polite">Loading…</div>' +
    '<div id="rdList"></div>';   /* the toolbar stays put while the list loads, so nothing jumps */
  const list = $('#rdList', body);
  let loaded = false, sraf = 0;
  const rowsNow = () => (RD.sets && RD.sets[RD.view]) || [];
  const syncBar = () => {
    $$('[data-rdv]', body).forEach(b => b.setAttribute('aria-pressed', String(b.dataset.rdv === RD.view)));
    $$('[data-rdp]', body).forEach(b => { b.setAttribute('aria-pressed', String(b.dataset.rdp === RD.pill)); if (b.dataset.rdp === 'priority') b.hidden = RD.view !== 'ready'; });
    $$('.rd-key', body).forEach(x => { x.hidden = RD.view !== 'ready'; });
  };
  const draw = anim => {
    if (!loaded) return;
    const rows = rowsNow(), ready = RD.view === 'ready';
    /* pill counts are for the whole view (not the search), so they do not jump while typing */
    RD_PILLS.forEach(([k]) => { const el = $('#rdP_' + k, body); if (el) el.textContent = rows.filter(r => rdPillHas(r, k, today)).length; });
    ['ready', 'collect'].forEach(k => { const el = $('#rdN_' + k, body); if (el && RD.sets) el.textContent = RD.sets[k].length; });
    const shown = rdSort(rdFilter(rows, today), today), cap = 300;
    $('#rdSum', body).textContent = shown.length + ' of ' + rows.length + (rows.length === 1 ? ' student ' : ' students ') + (ready ? 'ready to place' : 'collecting documents');
    if (!shown.length) {
      list.innerHTML = rows.length
        ? empty('Nobody matches', 'Try another search or show everyone.', '<button type="button" class="nx-btn sm" id="rdReset">Reset filters</button>')
        : empty(ready ? 'Nobody is ready to place' : 'Nobody is collecting documents', ready ? 'Students appear here once all their placement documents are in.' : 'Students with Placement status ' + statusLabel('placement_queue', 'plc_interested') + ' appear here once their first placement document is ticked.');
    } else {
      list.innerHTML = '<div class="nx-tablewrap"><table class="nx-table tight nx-trtable rd-table"><thead><tr><th>Student</th><th>Documents</th><th>State &amp; area</th><th>Shift</th><th>Readiness</th><th>Payment</th>' +
        '<th title="Calls with the Placement team">Calls</th><th>Notes</th><th><span class="nx-sr">Actions</span></th></tr></thead><tbody>' + shown.slice(0, cap).map(r => rdRow(r, today)).join('') + '</tbody></table></div>' +
        (shown.length > cap ? '<div class="nx-card-b nx-muted">Showing the first ' + cap + '. Search or pick a filter to see the rest.</div>' : '');
    }
    if (anim && typeof swapIn === 'function') swapIn($('tbody', list) || list);
  };
  const find = id => rowsNow().find(x => x.student_id === id);
  /* one listener for every row: name link, "+", note, Hold */
  list.addEventListener('click', e => {
    const t = e.target.closest('[data-ppgo],[data-note],[data-hold],[data-place],#rdReset'); if (!t || !list.contains(t)) return;
    if (t.id === 'rdReset') { RD.q = ''; RD.pill = 'all'; $('#rdQ', body).value = ''; syncBar(); draw(true); $('#rdQ', body).focus(); return; }
    if (t.dataset.ppgo) { if (typeof SR !== 'undefined') SR.next = 'placement'; return; }
    const r = find(t.dataset.note || t.dataset.hold || t.dataset.place); if (!r) return;
    if (t.dataset.note) { rdNoteEdit(r, t.closest('td')); return; }
    /* placed or put on hold: the row leaves (placed: toward Batches on the left; hold: toward On hold on the right) and the counts follow */
    const leave = async dir => {
      const tr = t.closest('tr'), lv = tr && typeof rowLeave === 'function' ? rowLeave(tr, dir) : null;
      if (RD.sets) ['ready', 'collect'].forEach(k => { RD.sets[k] = RD.sets[k].filter(x => x.student_id !== r.student_id); });
      rdTabCount();
      if (lv) await lv.done;
      if (body.isConnected && !$('.rd-noteed', list)) draw(false);   /* an open note editor keeps its text */
      rdLoad(true).then(() => { if (body.isConnected && !$('.rd-noteed', list)) draw(false); }, () => {});
    };
    if (t.dataset.place) { rdPlace(r, () => leave(-1)); return; }
    ppHoldForm({ id: r.student_id, first_name: r.first_name, last_name: r.last_name }, null, () => leave(1));
  });
  $$('[data-rdv]', body).forEach(b => b.onclick = () => { if (RD.view === b.dataset.rdv) return; RD.view = b.dataset.rdv; RD.pill = 'all'; syncBar(); draw(true); });
  $$('[data-rdp]', body).forEach(b => b.onclick = () => { if (RD.pill === b.dataset.rdp) return; RD.pill = b.dataset.rdp; syncBar(); draw(true); });
  $('#rdQ', body).addEventListener('input', e => { RD.q = e.target.value; if (!sraf) sraf = requestAnimationFrame(() => { sraf = 0; draw(false); }); });   /* once per frame, no animation while typing */
  syncBar();
  try { const s = await rdLoad(); if (!RD.sets && s) RD.sets = s; }   /* a newer read that lost the race still leaves a list to draw */
  catch (e) {
    if (body.isConnected && list.isConnected) { $('#rdSum', body).textContent = ''; ['ready', 'collect'].forEach(k => { const el = $('#rdN_' + k, body); if (el) el.textContent = '–'; }); list.innerHTML = '<div class="nx-card-b">' + empty('Could not load the list', (e && e.message) || 'Check your connection and try again.', '<button type="button" class="nx-btn sm" id="rdRetry">Try again</button>') + '</div>'; const b = $('#rdRetry', list); if (b) b.onclick = () => renderReady(body); }
    return;
  }
  if (!body.isConnected || !list.isConnected) return;
  rdTabCount();
  loaded = true;
  draw(false);
}

/* ---------- Placement > On hold ---------- */
const HD = { q: '' };
async function renderHold(body) {
  const rows = await sel('nex_placement_profile', 'select=*,nex_students(id,first_name,last_name,phone,email,deleted_at)&hold=eq.true&order=hold_on.desc.nullslast&limit=500');
  if (PL.tab !== 'hold' || !body.isConnected) return;   /* the person has moved to another tab while this loaded */
  const today = sydToday();
  body.innerHTML = '<div class="nx-toolbar" style="border-top:0"><input class="nx-in sm" id="hdQ" placeholder="Search a name or reason" value="' + esc(HD.q) + '" style="min-width:200px"><span class="nx-muted">' + rows.length + ' on hold</span>' +
    '<span class="nx-btnrow" style="margin-left:auto"><button class="nx-btn sm primary" id="hdAdd">' + ico('plus') + 'Put a student on hold</button></span></div><div id="hdList"></div>';
  const draw = () => {
    const q = HD.q.trim().toLowerCase();
    const list = rows.filter(r => r.nex_students && !r.nex_students.deleted_at && (!q || (fullName(r.nex_students) + ' ' + (r.hold_reason || '') + ' ' + (r.hold_note || '')).toLowerCase().includes(q)));
    $('#hdList', body).innerHTML = list.length ? '<div class="nx-tablewrap"><table class="nx-table tight"><thead><tr><th>Student</th><th>On hold since</th><th>Told</th><th>Reason and note</th><th>Back around</th><th>Shift</th><th></th></tr></thead><tbody>' + list.map(r => {
      const s = r.nex_students;
      return '<tr><td><a href="#/students/' + s.id + '" data-ppgo="1"><b>' + esc(fullName(s)) + '</b></a><div class="nx-muted" style="font-size:12px">' + esc([fmtPhone(s.phone), s.email].filter(Boolean).join(' · ')) + '</div></td>' +
        '<td>' + esc(fmtDate(r.hold_on) || '') + '<div class="nx-muted" style="font-size:12px">' + esc(r.hold_by || '') + '</div></td><td>' + esc(ppWays(r.hold_contact) || '–') + '</td>' +
        '<td>' + esc(r.hold_reason || '') + (r.hold_note ? '<div class="nx-muted" style="font-size:12px">' + esc(r.hold_note) + '</div>' : '') + '</td>' +
        '<td>' + (r.hold_until ? esc(fmtDate(r.hold_until)) + (r.hold_until <= today ? ' <span class="nx-pill warn">Check in</span>' : '') : '<span class="nx-muted">–</span>') + '</td><td>' + esc(ppShiftText(r)) + '</td>' +
        '<td><span class="nx-btnrow"><button class="nx-btn sm" data-ed="' + s.id + '">Update</button><button class="nx-btn sm primary" data-off="' + s.id + '">Take off hold</button></span></td></tr>'; }).join('') + '</tbody></table></div>' : empty('Nobody is on hold', 'When a student asks to wait for their placement, put them on hold here or from their Placement tab.');
    $$('[data-ppgo]', body).forEach(a => a.addEventListener('click', () => { if (typeof SR !== 'undefined') SR.next = 'placement'; }));
    $$('[data-ed]', body).forEach(b => b.onclick = () => { const r = rows.find(x => x.nex_students && x.nex_students.id === b.dataset.ed); ppHoldForm(r.nex_students, r, () => renderHold(body)); });
    $$('[data-off]', body).forEach(b => b.onclick = () => { const r = rows.find(x => x.nex_students && x.nex_students.id === b.dataset.off); ppUnhold(r.nex_students, () => renderHold(body)); });
  };
  $('#hdQ', body).addEventListener('input', e => { HD.q = e.target.value; draw(); });
  $('#hdAdd', body).onclick = () => pickStudent('Put which student on hold?', async st => { const pp = await ppLoad(st.id); ppHoldForm(st, pp && pp.hold ? pp : null, () => renderHold(body)); });
  draw();
}

/* ---------- batches: students who asked for this aged care and date ---------- */
function ppAskedFor(batch, card, rows) {
  if (!card.facility_id) return [];
  return rows.filter(r => r.want_facility_id === card.facility_id && r.want_start && Math.abs((new Date(r.want_start) - new Date(btStart(batch, card))) / 864e5) <= PP_NEAR);
}
async function ppAskedRows(batch) {
  const a = btAddDays(batch.starts_on, -PP_NEAR - 7), b = btAddDays(batch.starts_on, PP_NEAR + 7);   /* a little wider: an aged care can start a few days after the batch */
  return sel('nex_placement_queue', 'select=*&has_placement=eq.false&hold=eq.false&want_start=gte.' + a + '&want_start=lte.' + b + '&order=enrolment_id&limit=500').then(ppPhones).catch(() => []);
}
function ppInsert(batch, card, r, shift, more) {
  RD.sets = null;   /* the Ready list is read again next time it opens */
  return ins('nex_placements', Object.assign({ enrolment_id: r.enrolment_id, batch_id: batch.id, batch_facility_id: card.id, facility_id: card.facility_id || null, shift, status: 'site_date_allocated', start_date: btStart(batch, card) }, more), true);
}
/* place one student on a card (checks the flags first); used by the batch card's "asked for this aged care" list */
async function ppPlace(batch, card, r, shift) {
  if (!await ppGate(r, fullName(r), { facility_id: card.facility_id, start: btStart(batch, card) })) return false;
  try { await ppInsert(batch, card, r, shift); toast(fullName(r) + ' added'); return true; }
  catch (e) { showError(e, 'Could not add ' + fullName(r)); return false; }
}
