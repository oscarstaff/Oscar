'use strict';
/* pl-classes.js · Yatra · Class attendance, booking a lead into a class, no-show follow-ups.
   One of the Yatra files loaded by nex.html (list and order: PL_FILES in the loader). All of them share one global scope. */
/* =========================================================
   Class attendance, booking a lead into a class, and the no show follow-up list
   ========================================================= */
const BK_OFF = ['no_show', 'cancelled', 'rescheduled'];
const bkOff = s => BK_OFF.indexOf(s) >= 0;
const BK_WORD = { no_show: 'No show', cancelled: 'Cancelled', rescheduled: 'Rescheduled', attended: 'Attended', booked: 'Booked' };

/* upcoming class days to move or book into. A renewal booking only moves to renewal days; everything else goes to full class days. */
async function bkKindOf(b) {
  if (b.nex_class_sessions && b.nex_class_sessions.kind) return b.nex_class_sessions.kind;
  try { const r = await sel('nex_class_sessions', 'select=kind&id=eq.' + b.session_id); return (r[0] && r[0].kind) || 'full'; } catch (e) { return 'full'; }
}
async function bkUpcoming(excludeSession, kind) {
  const today = sydToday();
  const ss = await sel('nex_class_sessions', 'select=id,class_date,kind,seats,trainer,schedule&kind=' + (kind === 'renewal' ? 'eq.renewal' : 'neq.renewal') + '&class_date=gte.' + today + '&order=class_date.asc,kind.asc&limit=40');
  if (!ss.length) return [];
  const rows = await selAll('nex_class_bookings', 'select=session_id,status&session_id=in.' + inList(ss.map(s => s.id)));
  const n = {}; rows.forEach(b => { if (!bkOff(b.status)) n[b.session_id] = (n[b.session_id] || 0) + 1; });
  return ss.filter(s => s.id !== excludeSession).map(s => Object.assign({ taken: n[s.id] || 0 }, s));
}
const bkDayShort = s => { const d = fmtDay(s.class_date); return d.wd + ' ' + d.dm; };
function bkDayLabel(s) { return bkDayShort(s) + ' · ' + (s.kind === 'renewal' ? 'Renewal' : 'Full class') + ' · ' + Math.max(0, s.seats - s.taken) + ' seats left'; }
function bkMark(b, status, newSession, note) {
  return api('rpc/nex_mark_attendance', { method: 'POST', body: { p_booking: b.id, p_status: status, p_new_session: newSession || null, p_note: note || null } });
}

/* No show, cancelled or rescheduled. Rescheduled can pick the new class day straight away. */
async function attendanceModal(b, preset, after) {
  const kind = await bkKindOf(b);
  let days = []; try { days = await bkUpcoming(b.session_id, kind); } catch (e) { days = []; }
  const radio = (v, l, hint) => '<label><input type="radio" name="bkSt" value="' + v + '"' + (v === (preset || 'no_show') ? ' checked' : '') + '><span><b>' + l + '</b><small>' + hint + '</small></span></label>';
  const body = '<div class="nx-radios" role="radiogroup" aria-label="Attendance">' +
    radio('no_show', 'No show', 'Did not come. Goes on the follow-up list.') +
    radio('cancelled', 'Cancelled', 'Told us they cannot come. Goes on the follow-up list.') +
    radio('rescheduled', 'Rescheduled', 'Moving to another class day.') + '</div>' +
    '<div id="bkNewWrap"><label class="nx-lbl" for="bkNew">New class day</label><select class="nx-sel" id="bkNew">' + selectOpts(days.map(s => ({ id: s.id, label: bkDayLabel(s) })), '', 'Not decided yet (follow up)') + '</select></div>' +
    '<div style="margin-top:12px"><label class="nx-lbl" for="bkNote">Note</label><input class="nx-in" id="bkNote" autocomplete="off" placeholder="Optional"></div>' +
    '<div class="nx-help" style="margin-top:10px">A follow-up task is created for the next working day. Your name is kept as the person who marked it.</div>';
  const m = openModal({ title: 'Mark ' + esc(b.name || 'booking'), body, buttons: [{ label: 'Cancel', close: true }, { label: 'Save', primary: true, run: async mm => {
    const st = ($('input[name=bkSt]:checked', mm.el) || {}).value || 'no_show';
    const ns = st === 'rescheduled' ? $('#bkNew', mm.el).value : '';
    await bkMark(b, st, ns, $('#bkNote', mm.el).value.trim());
    toast(st === 'rescheduled' && ns ? 'Moved to the new class day' : BK_WORD[st] + ' saved'); if (after) after(); else render();
  } }] });
  const sync = () => { const st = ($('input[name=bkSt]:checked', m.el) || {}).value; $('#bkNewWrap', m.el).hidden = st !== 'rescheduled'; };
  $$('input[name=bkSt]', m.el).forEach(r => r.onchange = sync); sync();
  return m;
}
async function bkAttended(b, after) {
  try { await bkMark(b, 'attended'); toast('Marked attended', false, async () => { await bkMark(b, 'booked'); if (after) after(); else render(); }); if (after) after(); else render(); } catch (e) { toast(e.message, true); }
}
/* who made the booking, and when. A booking made by the system (an import or an automatic job) says so. */
/* a booking made by rescheduling another one says which class day it came from. from_day is filled by bkFromDays; without it the tag still shows. */
async function bkFromDays(books) {
  const ids = [...new Set(books.map(b => b.rescheduled_from).filter(Boolean))]; if (!ids.length) return books;
  const old = await psChunks(ids, c => sel('nex_class_bookings', 'select=id,nex_class_sessions(class_date)&id=in.' + inList(c))).catch(() => []), by = new Map(old.map(x => [x.id, (x.nex_class_sessions || {}).class_date]));
  books.forEach(b => { if (b.rescheduled_from) b.from_day = by.get(b.rescheduled_from) || null; });
  return books;
}
function bkFromTag(b) {
  if (!b || !b.rescheduled_from) return '';
  return '<span class="nx-tag resched"' + (b.from_day ? ' title="' + esc('They were booked on ' + fmtDate(b.from_day) + ' first') + '"' : '') + '>Rescheduled' + (b.from_day ? ' from ' + esc(fmtDay(b.from_day).dm) : '') + '</span>';
}
function bkBookedBy(b) { return 'Booked by ' + (b.created_by || 'System (automatic)') + (b.created_at ? ' · ' + fmtDate(b.created_at) : ''); }
/* an attendance mark can be changed or undone by whoever made it, or by an admin; not by another person or team */
const bkCanChange = b => !!(ME.admin || !b || !b.attendance_by || b.attendance_by === ME.name);
const bkUndoBtn = (b, cls) => '<button class="nx-btn sm ' + (cls || '') + '" data-ud="' + b.id + '"' + (bkCanChange(b) ? '' : ' disabled title="Marked by ' + esc(b.attendance_by) + '. Only they or an admin can undo it."') + '>Undo</button>';
/* A cancelled, no-show or rescheduled booking loses its seat. When it is put back to Booked, give a seat back: the one it had
   (found in its change history) if that seat is still free, otherwise the lowest free seat. A booking that never had a seat stays
   without one. This never blocks the rebooking itself: it returns the seat number, or null (the Allocate button still works). */
async function bkSeatBack(b) {
  try {
    const was = await sel('nex_audit', 'select=old_row&table_name=eq.nex_class_bookings&row_id=eq.' + b.id + '&action=eq.UPDATE&old_row->>seat_no=not.is.null&order=changed_at.desc&limit=1');
    const prev = was[0] && was[0].old_row ? parseInt(was[0].old_row.seat_no, 10) : 0;
    if (!prev) return null;
    const ses = await sel('nex_class_sessions', 'select=seats&id=eq.' + b.session_id);
    const cap = (ses[0] && ses[0].seats) || 50;
    for (let t = 0; t < 4; t++) {
      const taken = new Set((await sel('nex_class_bookings', 'select=seat_no&session_id=eq.' + b.session_id + '&seat_no=not.is.null&limit=1000')).map(r => r.seat_no));
      let n = prev; if (taken.has(n) || n > cap) { n = 1; while (taken.has(n) && n <= cap) n++; }
      if (n > cap) return null;
      try { await upd('nex_class_bookings', 'id=eq.' + b.id, { seat_no: n }); b.seat_no = n; return n; }
      catch (e) { if (!/duplicate|unique/i.test(e.message)) return null; }   /* somebody took that seat a moment ago: look again */
    }
  } catch (e) { /* the booking is already back on the list */ }
  return null;
}
async function bkUndo(b, after) {
  if (!bkCanChange(b)) return toast('Marked by ' + b.attendance_by + '. Only they or an admin can undo it.', true);
  try { const wasOff = bkOff(b.status); await bkMark(b, 'booked'); const seat = wasOff ? await bkSeatBack(b) : null; toast('Back to booked' + (seat ? ' · seat ' + seat : '')); if (after) after(); else render(); } catch (e) { toast(e.message, true); }
}
/* ---------- Full course or Class only ----------
   A fact about the person (nex_students.course_type, needs scripts/sql/placement-status-enrolment.sql), set on Edit contact or the New lead form, and asked when a
   person is booked into a class, but only if their record does not have it yet. A person whose record already has it is shown it read-only and never asked again.
   A Class only student is not doing placement, so Yatra never prompts for their placement email. Booking a class never touches an enrolment. */
async function psCourseOf(sid) {
  if (!sid || !PS.ready) return { type: null };
  const r = await sel('nex_students', 'select=course_type&id=eq.' + sid);
  return { type: (r[0] && r[0].course_type) || null };
}
/* save the answer on the person, only when their record has none: an answer already there is never overwritten */
async function psSaveCourse(sid, type) {
  if (!sid || !type || !PS.ready) return;
  if ((await psCourseOf(sid)).type) return;
  try { await upd('nex_students', 'id=eq.' + sid + '&course_type=is.null', { course_type: type }); }
  catch (e) {
    if (!/did not change anything/.test(e.message || '')) throw e;
    /* "did not change anything" is either someone filling it in a moment ago (theirs stays) or the database refusing the change (no permission): look again to tell which */
    if (!(await psCourseOf(sid)).type) throw e;
  }
}
/* the Course type select on the booking form: when the chosen person already has one it is filled in and locked, otherwise it is open (sid null = nobody chosen) */
async function psCourseLock(m, sid, id) {
  const el = $('#' + id, m.el); if (!el) return;
  const my = el._psTok = (el._psTok || 0) + 1;
  let c = { type: null };
  if (sid) { try { c = await psCourseOf(sid); } catch (e) {} }
  if (my !== el._psTok || m.gone) return;
  const old = $('#' + id + '_lk', m.el); if (old) old.remove();
  const wrap = el.parentElement, lbl = $('label', wrap), help = $('.nx-help:not(.nx-lockhelp)', wrap);
  if (lbl && lbl.dataset.txt == null) lbl.dataset.txt = lbl.textContent;
  /* locked: no asterisk and no "needed once" note (it is already on their record); Not them brings both back */
  if (lbl) lbl.textContent = c.type ? lbl.dataset.txt.replace(/ \*$/, '') : lbl.dataset.txt;
  if (help) help.hidden = !!c.type;
  if (c.type) { el.value = c.type; el.disabled = true; el.setAttribute('aria-describedby', id + '_lk'); el.insertAdjacentHTML('afterend', '<div class="nx-help nx-lockhelp" id="' + id + '_lk">' + ico('link') + 'From their record. Change it with Edit on their contact details.</div>'); }
  else { if (el.disabled) el.value = ''; el.disabled = false; el.removeAttribute('aria-describedby'); }
}

/* The three steps of a booking, shared by Book class and the New lead form. Is this person already on that day? */
async function bkOnDay(studentId, sessionId) {
  const r = await sel('nex_class_bookings', 'select=id,status&session_id=eq.' + sessionId + '&student_id=eq.' + studentId + '&limit=5');
  return r.some(x => !bkOff(x.status));
}
/* a full day asks first; false = they chose not to. The seats are counted again here: the form may have been open while someone else took the last one. If they cannot be counted this throws, and nothing is booked. */
async function bkFullOk(day) {
  if (day) day.taken = (await selAll('nex_class_bookings', 'select=session_id,status&session_id=eq.' + day.id)).filter(b => !bkOff(b.status)).length;
  return !(day && day.taken >= day.seats) || !!(await confirmBox('Class is full', 'All ' + day.seats + ' seats are taken. Book them on the waiting list anyway?', 'Book anyway'));
}
/* o: { enrolmentId, sections (a renewal: what they are here for), note, second: their second email, when the booking uses that one } */
async function bkInsert(p, sessionId, o) {
  const row = { session_id: sessionId, student_id: p.id, name: fullName(p), phone: p.phone || null, email: p.email || null, booking_type: 'student', status: 'booked', note: o.note || null, created_by: ME.name };
  if (o.enrolmentId) row.enrolment_id = o.enrolmentId;
  if (o.sections) row.sections = o.sections;
  if (o.second) { row.use_email2 = true; row.email = o.second; }
  await ins('nex_class_bookings', row, true);
}
/* Put a person into a class day. Leads become students on their own once they pay $200 or more. */
async function bookClassModal(p, enrolmentId, after) {
  let days = [], rdays = [], bad = false; await Promise.all([bkUpcoming(null).then(x => { days = x; }, () => { bad = true; }), bkUpcoming(null, 'renewal').then(x => { rdays = x; }, () => { bad = true; })]);
  if (bad) return showError(new Error('The class days could not be loaded. Check the internet and try again.'));   /* never "no days" when nobody knows */
  if (!days.length && !rdays.length) return openModal({ title: 'Book class', body: '<p>No upcoming class days yet. Add a class day on the First Aid and CPR page first.</p>', buttons: [{ label: 'Close', close: true }, { label: 'Go to First Aid and CPR', primary: true, run: async () => { go('#/firstaid'); } }] });
  /* a record with a second email: the booking can use either one, the main one unless chosen */
  let second = '';
  if (await ctReady()) { if (p.email2 !== undefined) second = ctTxt(p.email2); else { try { const r = await sel('nex_students', 'select=email2&id=eq.' + p.id); second = ctTxt(r[0] && r[0].email2); } catch (e) { second = ''; } } }
  /* Class needed set to none on this enrolment (or on every live one): a small note. Booking is still allowed; a failed lookup shows nothing and never blocks. */
  let noneNote = false;
  try {
    const en = await sel('nex_enrolments', 'select=id,class_needed&student_id=eq.' + p.id + '&deleted_at=is.null');
    const mine = enrolmentId ? en.find(x => x.id === enrolmentId) : null;
    noneNote = mine ? mine.class_needed === 'none' : (!enrolmentId && en.length > 0 && en.every(x => x.class_needed === 'none'));
  } catch (e) { noneNote = false; }
  let course = null, courseErr = false;   /* { type } once Full course / Class only exists (PS.ready); type is null when their record does not have it yet */
  if (await psReady()) { try { course = await psCourseOf(p.id); } catch (e) { courseErr = true; } }   /* if we cannot tell, nobody is booked blind: the dialog says so and Book stays off */
  const body = '<div class="nx-help" style="margin-bottom:10px">' + esc(fullName(p)) + (p.phone ? ' · ' + esc(fmtPhone(p.phone)) : '') + '</div>' +
    (noneNote ? '<div class="nx-note nx-note-in">' + ico('info') + '<span>' + (enrolmentId ? 'This enrolment' : 'Every enrolment they have') + ' is set to No class needed. You can still book them.</span></div>' : '') +
    '<div class="nx-lbl" id="bkKindL">What is it?</div><div class="nx-seg" id="bkKind" role="group" aria-labelledby="bkKindL" style="margin-bottom:12px">' + [['full', 'Full class', days], ['renewal', 'Renewal', rdays]].map(([k, l, d]) => '<button type="button" data-v="' + k + '" aria-pressed="false"' + (d.length ? '' : ' disabled title="No upcoming days yet"') + '>' + l + '</button>').join('') + '</div>' +
    '<label class="nx-lbl" for="bkDay">Class day</label><select class="nx-sel" id="bkDay"></select>' +
    (second ? '<div style="margin-top:12px"><label class="nx-lbl" for="bkMail">Email</label><select class="nx-sel" id="bkMail">' + selectOpts([{ id: '2', label: second + ' (second)' }], ctTxt(p.email) ? '' : '2', p.email ? p.email + ' (main)' : 'No main email') + '</select></div>' : '') +
    '<div id="bkRen" style="margin-top:12px" hidden>' + renTicksHtml(null) + '</div><div id="bkFull">' +
    (courseErr ? '<div class="nx-err" role="alert" style="margin-top:12px">Could not check Course type. Try again.</div>' : '') +
    (course ? (course.type ? '<div style="margin-top:12px"><div class="nx-lbl">Course type</div><div><b>' + esc((PS_COURSE.find(x => x.id === course.type) || {}).label || course.type) + '</b></div><div class="nx-help nx-lockhelp">' + ico('link') + 'From their record. Change it with Edit on their contact details.</div></div>'
      : '<div style="margin-top:12px"><label class="nx-lbl" for="bkCourse">Course type *</label><select class="nx-sel" id="bkCourse" aria-required="true">' + selectOpts(PS_COURSE, '', 'Choose') + '</select><div class="nx-help">Needed once. It is saved on their record, so they are not asked again.</div></div>') : '') + '<div id="bkPart" style="margin-top:12px"></div></div>' +
    '<div style="margin-top:12px"><label class="nx-lbl" for="bkNote">Note</label><input class="nx-in" id="bkNote" autocomplete="off" placeholder="Optional"></div>' +
    '<div class="nx-help" style="margin-top:10px">After the class, mark them Attended, No show, Cancelled or Rescheduled. Paying $200 or more towards a course makes them a student automatically.</div>';
  let kind = '';
  const bm = openModal({ title: 'Book class', body, buttons: [{ label: 'Cancel', close: true }, { label: 'Book', primary: true, run: async mm => {
    const ren = kind === 'renewal';
    if (courseErr && !ren) throw new Error('Could not check Course type. Try again.');
    const sid = $('#bkDay', mm.el).value; if (!sid) throw fieldError('#bkDay', 'Choose a class day.');
    const ctype = !ren && course && !course.type ? $('#bkCourse', mm.el).value : '', why = ren ? renTicksRead($('#bkRen', mm.el)) : partTicksRead($('#bkPart', mm.el), days.find(s => s.id === sid));
    if (ren && !why.length) throw fieldError('#bkRen [data-ren]', renNeedMsg);
    if (!ren && why && !why.length) throw fieldError('#bkPart [data-ren]', 'Tick at least one part they are doing.');
    if (!ren && course && !course.type && !ctype) throw fieldError('#bkCourse', 'Choose Full course or Class only.');
    if (VS.ready && p.phone !== undefined && p.email !== undefined && (!ctTxt(p.phone) || !(ctTxt(p.email) || second))) throw new Error('Their record has no ' + [ctTxt(p.phone) ? '' : 'phone number', ctTxt(p.email) || second ? '' : 'email'].filter(Boolean).join(' or ') + '. Press Edit on their page to add it, then book them.');
    if (await bkOnDay(p.id, sid)) throw fieldError('#bkDay', fullName(p) + ' is already booked on that day.');
    if (!(await bkFullOk((ren ? rdays : days).find(s => s.id === sid)))) return false;
    if (ctype) await psSaveCourse(p.id, ctype);   /* on the person, only when their record has none; no enrolment is made or changed */
    /* a visitor doing the full course is a lead. Before the booking, so a failure leaves nothing half done */
    const nowLead = vsIs(p) && !ren && (ctype || (course && course.type)) === 'full'; if (nowLead) await api('rpc/nex_visitor_lead', { method: 'POST', body: { p_student: p.id } });
    await bkInsert(p, sid, { enrolmentId: ren ? null : enrolmentId, sections: why, note: $('#bkNote', mm.el).value.trim(), second: second && $('#bkMail', mm.el).value === '2' ? second : '' });
    if (nowLead) toast('Booked into class. ' + fullName(p) + ' is now a lead, because they are doing the full course.', false, false);
    else toast(ren ? 'Booked for renewal' : 'Booked into class');
    if (after) after(); else render();
  } }] });
  /* Full class or Renewal: the day list and the questions follow */
  const parts = () => { const x = $('#bkPart', bm.el); if (kind === 'renewal') return; x.innerHTML = partTicksHtml(days.find(s => s.id === $('#bkDay', bm.el).value)); renTicksBind(x); };   /* what runs can differ from day to day */
  const pick = k => {
    kind = k; const l = k === 'renewal' ? rdays : days, bk = $('.modal-f .nx-btn.primary', bm.el);
    $$('#bkKind button', bm.el).forEach(x => x.setAttribute('aria-pressed', String(x.dataset.v === k)));
    $('#bkDay', bm.el).innerHTML = selectOpts(l.map(s => ({ id: s.id, label: bkDayLabel(s) })), (l.find(s => s.seats > s.taken) || l[0]).id);
    $('#bkRen', bm.el).hidden = k !== 'renewal'; $('#bkFull', bm.el).hidden = k === 'renewal'; if (bk) bk.disabled = courseErr && k !== 'renewal'; parts();
  };
  $$('#bkKind button', bm.el).forEach(x => x.onclick = () => pick(x.dataset.v)); renTicksBind($('#bkRen', bm.el)); $('#bkDay', bm.el).addEventListener('change', parts); pick(days.length ? 'full' : 'renewal');
  return bm;
}
/* off-status booking: book a fresh class day, the old one drops off the No Show list */
async function rebookModal(b, after) {
  const kind = await bkKindOf(b);
  let days = []; try { days = await bkUpcoming(null, kind); } catch (e) { days = []; }
  if (!days.length) { toast('No upcoming ' + (kind === 'renewal' ? 'renewal' : 'full class') + ' days. Add one on the First Aid and CPR page.', true); return; }
  return openModal({ title: 'Rebook ' + esc(b.name || ''), body: '<label class="nx-lbl" for="bkDay">New ' + (kind === 'renewal' ? 'renewal day' : 'class day') + '</label><select class="nx-sel" id="bkDay">' + selectOpts(days.map(s => ({ id: s.id, label: bkDayLabel(s) })), days[0].id) + '</select><div class="nx-help">' + (kind === 'renewal' ? 'This was a renewal booking, so it is rebooked onto a renewal day.' : 'Rebooked onto a full class day.') + (Array.isArray(b.sections) && b.sections.length ? ' They keep their sections (' + esc(bkSecText(b)) + ' only).' : '') + '</div>', buttons: [{ label: 'Cancel', close: true }, { label: 'Rebook', primary: true, run: async mm => {
    const sid = $('#bkDay', mm.el).value; if (!sid) throw fieldError('#bkDay', 'Choose a class day.');
    await bkMark(b, 'rescheduled', sid, null);
    toast('Rebooked'); if (after) after(); else render();
  } }] });
}

/* the sections a part-day booking attends, e.g. "FA + CPR" */
const bkSecText = b => (b.sections || []).includes('signature') ? renText(b.sections) : FA_SECTIONS.filter(x => (b.sections || []).includes(x[0])).map(x => x[2]).join(' + ');

/* Class needed: has this enrolment's class requirement been met? PURE (no page, no network), so it can be tested on its own.
   need: 'full' | 'fcpr_mh' | 'none' (anything else counts as full).
   books: the person's class bookings, each { status, sections, nex_class_sessions: { kind } }.
   full: any booking that is not cancelled and not info only (as the Conversion report always counted it, renewals too), except someone who only comes to sign.
   fcpr_mh: attended bookings on a full class day must between them cover First Aid, CPR and Manual Handling.
     No sections (null) means the whole day. A booking with only Info covers nothing. Renewal days never count.
   none: always met. */
const BK_NEED_ALL = ['first_aid', 'cpr', 'manual'];
function classDoneFor(need, books) {
  books = Array.isArray(books) ? books : [];
  if (need === 'none') return true;
  if (need === 'fcpr_mh') {
    const got = new Set();
    books.forEach(b => {
      if (!b || b.status !== 'attended') return;
      if (((b.nex_class_sessions || {}).kind) === 'renewal') return;
      if (b.sections == null) { BK_NEED_ALL.forEach(x => got.add(x)); return; }
      if (Array.isArray(b.sections)) b.sections.forEach(x => got.add(x));
    });
    return BK_NEED_ALL.every(x => got.has(x));
  }
  return books.some(b => !!b && !!b.status && b.status !== 'cancelled' && b.status !== 'info_only' && !(Array.isArray(b.sections) && b.sections.length === 1 && b.sections[0] === 'signature'));   /* a blank status never counted in the old query either */
}
/* The class booking shown in the people list: the soonest day from today on, and if there is none, the most recent day that has passed.
   Cancelled, no show and rescheduled bookings are skipped, and so is an info session, because none of them is a class the person is booked into.
   PURE (no page, no network), so it can be tested on its own. Returns the booking, or null when there is nothing to show. */
function bkListPick(books, today) {
  const dayOf = b => ((b && b.nex_class_sessions) || {}).class_date || '';
  const live = (Array.isArray(books) ? books : []).filter(b => b && b.status && b.status !== 'info_only' && !bkOff(b.status) && dayOf(b));
  if (!live.length) return null;
  const soon = live.filter(b => dayOf(b) >= today).sort((a, b) => dayOf(a).localeCompare(dayOf(b)))[0];
  return soon || live.slice().sort((a, b) => dayOf(b).localeCompare(dayOf(a)))[0];
}
/* that booking as the text for the list cell: the day and month, with the kind of day under it.
   needs: the Class needed setting of every live enrolment. With no booking it reads Not needed only when all of them say so (the same rule as the Conversion report and Pip). */
function bkListCell(books, today, needs) {
  const b = bkListPick(books, today);
  if (!b) return '<span class="nx-muted">' + (Array.isArray(needs) && needs.length && needs.every(x => x === 'none') ? 'Not needed' : 'Not booked') + '</span>';
  const ss = b.nex_class_sessions || {}, d = fmtDay(ss.class_date);
  const sub = (ss.kind === 'renewal' ? 'Renewal' : '') + (b.status === 'attended' ? (ss.kind === 'renewal' ? ' · attended' : 'Attended') : '');
  return '<a href="#/firstaid/' + esc(b.session_id || '') + '">' + esc(d.dm) + '</a>' + (sub ? '<div class="nx-sub">' + esc(sub) + '</div>' : '');
}
/* One person for the Conversion report, from ALL their live enrolments' settings (needs) and all their bookings.
   'notneeded': every live enrolment is none. 'without': some enrolment that needs a class is not met yet. Otherwise 'done'. No enrolments reads as full. */
function classPersonFor(needs, books) {
  const n = Array.isArray(needs) && needs.length ? needs : ['full'];
  if (n.every(x => x === 'none')) return 'notneeded';
  return n.some(x => x !== 'none' && !classDoneFor(x, books)) ? 'without' : 'done';
}

/* ---------- follow-up notes on the No Show tab (nex_booking_notes, scripts/sql/booking-notes.sql) ----------
   A running list on each booking, oldest first, like the booking sheet: "NA, texted  Asha S, 9 Dec 2026". Somebody who missed a second class keeps the notes of the first one.
   BKN.on is false until the table exists: the list then shows without notes. */
const BKN = { on: false, by: new Map(), all: new Set() }, BKN_SHOW = 3;
async function bknLoad(rows) {
  BKN.by = new Map(); const own = new Map(); rows.forEach(b => { own.set(b.id, b.id); if (b.rescheduled_from) own.set(b.rescheduled_from, b.id); });
  const ids = [...own.keys()], got = [];
  try { for (let i = 0; i < ids.length; i += 100) got.push(...await selAll('nex_booking_notes', 'select=*&booking_id=in.' + inList(ids.slice(i, i + 100)) + '&order=created_at,id')); BKN.on = true; }
  catch (e) { BKN.on = false; if (e.status !== 404) toast('The follow-up notes did not load. Refresh to try again.', true); return; }
  got.forEach(n => { const k = own.get(n.booking_id); if (!BKN.by.has(k)) BKN.by.set(k, []); BKN.by.get(k).push(n); });
  BKN.by.forEach(l => l.sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))));
}
const bknWho = n => { const w = String(n || 'Staff').trim().split(/\s+/); return w[0] + (w.length > 1 ? ' ' + w[w.length - 1][0] : ''); };
function bknCell(id, off) {
  const l = BKN.by.get(id) || [], hide = BKN.all.has(id) ? 0 : Math.max(0, l.length - BKN_SHOW);
  return (off ? '<span class="nx-pill">Taken off' + (off === true ? '' : ' ' + esc(fmtDate(off))) + '</span>' : l.length ? '' : '<span class="nx-pill warn">To follow up</span>') +
    (hide ? '<button type="button" class="nx-linkbtn" data-bknall="' + id + '">Show ' + hide + ' earlier</button>' : '') +
    (l.length ? '<ul class="nx-bkn">' + l.slice(hide).map(n => '<li><span>' + esc(n.body) + '</span> <small title="' + esc((n.created_by || 'Staff') + ', ' + fmtDT(n.created_at)) + '">' + esc(bknWho(n.created_by)) + ', ' + esc(fmtDate(n.created_at)) + (!ME.viewOnly && (ME.admin || n.created_by === ME.name) ? ' <button type="button" class="nx-linkbtn" data-bkndel="' + n.id + '" aria-label="Delete the note: ' + esc(n.body.slice(0, 60)) + '">Delete</button>' : '') + '</small></li>').join('') + '</ul>' : '') +
    (BKN.on && !ME.viewOnly ? '<button type="button" class="nx-btn sm" data-bknadd="' + id + '">' + ico('plus') + 'Add note</button>' : '');
}
function bknBind(td, b) {
  const id = b.id, paint = focus => { td.innerHTML = bknCell(id, b.followup_done_at); bknBind(td, b); const a = focus && $('[data-bknadd]', td); if (a) a.focus({ preventScroll: true }); };
  td.onclick = e => { if (e.target.closest('button,input,form')) e.stopPropagation(); };   /* the rest of the row opens the student */
  const all = $('[data-bknall]', td); if (all) all.onclick = () => { BKN.all.add(id); paint(true); };
  $$('[data-bkndel]', td).forEach(x => x.onclick = async () => {
    if (!await confirmBox('Delete this note', 'It disappears for everyone.', 'Delete')) return;
    try { UNDO.mute++; try { await del('nex_booking_notes', 'id=eq.' + x.dataset.bkndel); } finally { UNDO.mute--; } /* no Undo: the database sets who and when, so a deleted note cannot be put back as it was */ BKN.by.set(id, (BKN.by.get(id) || []).filter(n => n.id !== x.dataset.bkndel)); toast('Note deleted'); paint(true); } catch (e) { toast(e.message, true); }
  });
  const add = $('[data-bknadd]', td); if (!add) return;
  add.onclick = () => {
    add.outerHTML = '<form class="nx-bknf"><input class="nx-in" maxlength="1000" autocomplete="off" aria-label="Follow-up note for ' + esc(b.name || 'this person') + '" placeholder="For example: NA, texted"><button class="nx-btn sm primary">Save</button><button type="button" class="nx-btn sm" data-x>Cancel</button></form>';
    const f = $('form', td), i = $('input', f), go_ = $('.primary', f); i.focus({ preventScroll: true });
    $('[data-x]', f).onclick = () => paint(true); i.onkeydown = e => { if (e.key === 'Escape') { e.stopPropagation(); paint(true); } };
    f.onsubmit = async e => {
      e.preventDefault(); const body = i.value.trim(); if (!body) { i.setAttribute('aria-invalid', 'true'); i.focus(); return; }
      if (go_.disabled) return; go_.disabled = true;
      try { const n = await ins('nex_booking_notes', { booking_id: id, body, created_by: ME.name }); BKN.by.set(id, (BKN.by.get(id) || []).concat(n)); toast('Note saved'); paint(true); }
      catch (err) { go_.disabled = false; toast(err.message, true); }
    };
  };
}

/* ---------- Take off list ----------
   For somebody who is not going to be rebooked (lives interstate, not interested). followup_done_at takes the booking off the list and closes its follow-up reminder (nex_class_followup_sync); the reason is kept as a note. Put back clears it. */
const BK_OFF_WHY = ['Lives too far away', 'Not interested', 'Doing the class somewhere else', 'Does not need the class', 'Other reason'];
/* Not interested also closes the course: which enrolments it offers, and which are ticked to begin with. PURE.
   Never one that is already closed (certificate issued, lost). Ticked: the course this booking is for, or their only one. Not ticked: a renewal (it is not about the course), or a course already Processed or on Placement. */
function bkNiList(b, enr) {
  const l = (enr || []).filter(e => !enrClosed(e)), renewal = ((b.nex_class_sessions || {}).kind) === 'renewal', own = l.find(e => e.id === b.enrolment_id);
  return l.map(e => ({ e, on: !renewal && !['processed', 'placement'].includes(e.stage) && (own ? e === own : l.length === 1) }));
}
const bkOffText = (why, more) => 'Taken off the list: ' + (why === 'Other reason' ? more : why + (more ? '. ' + more : ''));
async function bkTakeOff(b, after) {
  let ni = [], niErr = false;
  if (b.student_id) { try { ni = bkNiList(b, await sel('nex_enrolments', 'select=id,stage,qualification_id&student_id=eq.' + b.student_id + '&deleted_at=is.null&order=enrolled_on.desc.nullslast')); } catch (e) { niErr = true; } }
  const qn = id => ((REF.quals || []).find(q => q.id === id) || {}).name || 'Course not set';
  const body = '<div class="nx-radios" role="radiogroup" aria-label="Why">' + BK_OFF_WHY.map((w, i) => '<label><input type="radio" name="bkWhy" value="' + i + '"><span><b>' + w + '</b></span></label>').join('') + '</div>' +
    '<div id="bkNi" hidden style="margin-top:12px">' + (ni.length ? '<div class="nx-lbl">Set their status to Not interested</div>' + ni.map(x => '<label class="nx-check"><input type="checkbox" data-ni="' + x.e.id + '"' + (x.on ? ' checked' : '') + '><span>' + esc(qn(x.e.qualification_id)) + ' <small class="nx-muted">now ' + esc(x.e.stage ? statusLabel('enrolment', x.e.stage) : 'Not set') + '</small></span></label>').join('') + '<div class="nx-help">A ticked course is no longer followed up.</div>'
      : '<div class="nx-help">' + (niErr ? 'Their courses could not be loaded, so their status will not change. Close this and try again.' : b.student_id ? 'They have no open course, so there is no status to change.' : 'They have no profile in Yatra, so there is no status to change.') + '</div>') + '</div>' +
    '<div style="margin-top:12px"><label class="nx-lbl" for="bkMore">Note</label><input class="nx-in" id="bkMore" maxlength="800" autocomplete="off" placeholder="For example: lives in QLD"></div>' +
    '<div class="nx-help" style="margin-top:10px">They leave this list and their class reminder is closed. <span id="bkKeep">Their profile, course and payments stay as they are.</span> You can put them back from Taken off.</div>';
  const mo = openModal({ title: 'Take ' + (b.name || 'this person') + ' off the list', body, buttons: [{ label: 'Cancel', close: true }, { label: 'Take off list', primary: true, run: async m => {
    const c = $('input[name=bkWhy]:checked', m.el), more = $('#bkMore', m.el).value.trim(); if (!c) throw new Error('Choose a reason.');
    const why = BK_OFF_WHY[+c.value]; if (why === 'Other reason' && !more) throw fieldError('#bkMore', 'Write the reason.');
    const ids = why === 'Not interested' ? $$('[data-ni]:checked', m.el).map(x => x.dataset.ni) : [];
    if (ids.length) { const got = await updAll('nex_enrolments', 'id=in.' + inList(ids), { stage: 'not_interested' }); if (got.length !== ids.length) throw new Error('Their status could not be changed. Refresh and try again.'); }   /* first: if this is refused, nothing else changes */
    await upd('nex_class_bookings', 'id=eq.' + b.id, { followup_done_at: new Date().toISOString(), followup_done_by: ME.name });
    try { await ins('nex_booking_notes', { booking_id: b.id, body: bkOffText(why, more), created_by: ME.name }); toast('Taken off the list' + (ids.length ? ' and set to Not interested' : '')); } catch (e) { toast('Taken off the list, but the reason was not saved: ' + e.message, true); }
    if (after) after(); else render();
  } }] });
  $$('input[name=bkWhy]', mo.el).forEach(r => r.onchange = () => { const on = BK_OFF_WHY[+r.value] === 'Not interested'; $('#bkNi', mo.el).hidden = !on; $('#bkKeep', mo.el).textContent = on && ni.length ? 'Their profile and payments stay as they are.' : 'Their profile, course and payments stay as they are.'; });
  return mo;
}
async function bkPutBack(b, after) {
  try { await upd('nex_class_bookings', 'id=eq.' + b.id, { followup_done_at: null, followup_done_by: null }); toast('Back on the list' + ((BKN.by.get(b.id) || []).some(n => /^Taken off the list: Not interested/.test(n.body)) ? '. If they changed their mind, update their status on their profile too.' : '')); if (after) after(); else render(); } catch (e) { toast(e.message, true); }
}

/* the follow-up rows: a booking card line used on the First Aid section and the Leads tab */
function bkFollowRow(b, opt) {
  opt = opt || {}; const ss_ = b.nex_class_sessions || {}; const st = b.nex_students || {};
  const moved = b.rescheduled_to ? (opt.movedTo && opt.movedTo[b.rescheduled_to]) : null;
  return '<tr class="nx-tr" data-bk="' + b.id + '"><td><b>' + (b.student_id ? '<a href="#/students/' + b.student_id + '">' + esc(b.name) + '</a>' : esc(b.name)) + '</b><div class="nx-muted" style="font-size:12px">' + esc(fmtPhone(b.phone) || b.email || '') + '</div><div class="nx-muted" style="font-size:12px">' + esc(bkBookedBy(b)) + '</div></td>' +
    '<td>' + pill('booking', b.status) + '</td><td>' + (ss_.class_date ? esc(fmtDate(ss_.class_date)) : '') + '<div class="nx-muted" style="font-size:12px">' + (ss_.kind === 'renewal' ? '<span class="nx-tag walk" title="A renewal booking. It is rebooked onto a renewal day.">Renewal only</span>' : 'Full class') + (Array.isArray(b.sections) && b.sections.length ? ' <span class="nx-tag part" title="Was attending only these sections. Kept when rebooked.">' + esc(bkSecText(b)) + ' only</span>' : '') + '</div></td>' +
    '<td><span class="nx-att-by">' + esc(b.attendance_by || '') + (b.attendance_at ? ' · ' + esc(fmtDT(b.attendance_at)) : '') + '</span></td>' +
    '<td class="nx-bkntd" data-bkn="' + b.id + '">' + (moved ? '<span class="nx-pill ok">Moved to ' + esc(fmtDate(moved)) + '</span>' : '') + bknCell(b.id, b.followup_done_at) + '</td>' +
    '<td><div class="nx-btnrow nx-bkacts">' + (moved ? '' : b.followup_done_at ? '<button type="button" class="nx-btn sm" data-pb="' + b.id + '">Put back</button>' : '<button class="nx-btn sm primary" data-rb="' + b.id + '">Rebook</button><button type="button" class="nx-btn sm" data-to="' + b.id + '">Take off list</button>') + (b.followup_done_at ? '' : bkUndoBtn(b, 'quiet')) + '</div></td></tr>';
}
async function bkMovedMap(rows) {
  const ids = rows.map(b => b.rescheduled_to).filter(Boolean); const out = {};
  if (!ids.length) return out;
  const r = await sel('nex_class_bookings', 'select=id,nex_class_sessions(class_date)&id=in.' + inList(ids));
  r.forEach(x => { out[x.id] = (x.nex_class_sessions || {}).class_date; });
  return out;
}
function bkFollowTable(rows, moved) {
  return '<div class="nx-tablewrap"><table class="nx-table tight"><thead><tr><th>Name</th><th>Status</th><th>Class day</th><th>Marked by</th><th>Follow-up notes</th><th></th></tr></thead><tbody>' + rows.map(b => bkFollowRow(b, { movedTo: moved })).join('') + '</tbody></table></div>';
}
function bkBindFollow(root, rows, after) {
  const by = id => rows.find(x => x.id === id);
  $$('[data-rb]', root).forEach(b => b.onclick = e => { e.stopPropagation(); rebookModal(by(b.dataset.rb), after); });
  $$('[data-to]', root).forEach(b => b.onclick = e => { e.stopPropagation(); bkTakeOff(by(b.dataset.to), after); });
  $$('[data-pb]', root).forEach(b => b.onclick = e => { e.stopPropagation(); bkPutBack(by(b.dataset.pb), after); });
  $$('[data-bkn]', root).forEach(td => bknBind(td, by(td.dataset.bkn)));
  $$('[data-ud]', root).forEach(b => b.onclick = e => { e.stopPropagation(); bkUndo(by(b.dataset.ud), after); });
}

/* Leads, "No Show" tab (kept as view=follow): everyone who was a no show, cancelled or rescheduled without a new class day (leads, students, walk-ins) */
const BK_FU_Q = '&status=in.(no_show,cancelled,rescheduled)&followup_done_at=is.null&rescheduled_to=is.null', BK_OFF_Q = BK_FU_Q.replace('followup_done_at=is.null', 'followup_done_at=not.is.null');
const bkFuLive = r => !r.nex_students || !r.nex_students.deleted_at;   /* people moved to the archive drop off the list; walk-ins have no student record and stay */
let BKF_DAY = '', BKF_OFF = false;   /* the class day picked on the No Show tab ('' = every day), and whether it shows the people taken off the list */
async function leadsFollowupLoad(body, foot, after) {
  await ctReady();
  const all = (await selAll('nex_class_bookings', 'select=*,nex_class_sessions(class_date,kind),' + ctCols() + (BKF_OFF ? BK_OFF_Q + '&order=followup_done_at.desc' : BK_FU_Q + '&order=attendance_at.desc.nullslast'))).filter(bkFuLive).map(ctApplyBooking);
  const seg = '<div class="nx-seg" role="group" aria-label="Show"><button type="button" data-bkoff="" aria-pressed="' + !BKF_OFF + '">To follow up</button><button type="button" data-bkoff="1" aria-pressed="' + BKF_OFF + '">Taken off</button></div>';
  const segBind = () => $$('[data-bkoff]', body).forEach(b => b.onclick = () => { BKF_OFF = !!b.dataset.bkoff; BKF_DAY = ''; if (after) after(); });
  if (!all.length) { BKF_DAY = ''; body.innerHTML = '<div class="nx-toolbar" style="border-top:0">' + seg + '</div>' + (BKF_OFF ? empty('Nobody has been taken off', 'People you take off the No Show list show up here, so they can be put back.') : empty('Nobody to follow up','No shows, cancellations and reschedules without a new class day show up here.')); foot.innerHTML = '<span></span>'; segBind(); return 0; }
  const dayOf = r => (r.nex_class_sessions || {}).class_date || '', cnt = {};
  all.forEach(r => { const d = dayOf(r); if (d) cnt[d] = (cnt[d] || 0) + 1; });
  const days = Object.keys(cnt).sort().reverse();
  if (BKF_DAY && !cnt[BKF_DAY]) BKF_DAY = '';   /* that day has been cleared since */
  const rows = BKF_DAY ? all.filter(r => dayOf(r) === BKF_DAY) : all;
  const bar = '<div class="nx-toolbar" style="border-top:0">' + seg + '<label class="nx-fld" style="flex-direction:row;align-items:center;gap:8px"><span>Class day</span><select class="nx-sel sm" id="bkfDay" aria-label="Class day">' +
    '<option value="">All class days (' + all.length + ')</option>' + days.map(d => { const f = fmtDay(d); return '<option value="' + d + '"' + (d === BKF_DAY ? ' selected' : '') + '>' + esc(f.wd + ' ' + f.dm + ' (' + cnt[d] + ')') + '</option>'; }).join('') + '</select></label></div>';
  await bknLoad(rows);
  body.innerHTML = bar + bkFollowTable(rows, {}); foot.innerHTML = '<span>' + rows.length + (rows.length === 1 ? ' person' : ' people') + (BKF_OFF ? ' taken off' : ' to follow up') + (BKF_DAY ? ' from ' + esc(fmtDate(BKF_DAY)) : '') + '</span>';
  const sel_ = $('#bkfDay', body); if (sel_) sel_.onchange = () => { BKF_DAY = sel_.value; if (after) after(); };
  segBind(); bkBindFollow(body, rows, after); $$('.nx-tr', body).forEach(tr => tr.onclick = e => { const b = rows.find(x => x.id === tr.dataset.bk); if (b && b.student_id) go('#/students/' + b.student_id); });
  return rows.length;
}
async function leadsFollowupCount() {
  try { const r = await sel('nex_class_bookings', 'select=id,nex_students(deleted_at)' + BK_FU_Q + '&limit=1000'); return r.filter(bkFuLive).length; } catch (e) { return null; }
}
