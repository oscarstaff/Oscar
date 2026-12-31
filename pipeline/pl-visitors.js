/* Class visitors, and money for a class or a renewal (Sanny, 30 Dec 2026; scripts/sql/class-visitor.sql).
   A class visitor only comes for a class, a renewal or a signature: not a lead, no follow-ups, never on Leads. Adding a course makes them a lead (the database does that itself).
   A payment with pay_for 'class' is for a visit (booking_id says which): it never counts towards a course or the $200 that makes a Student. VS.ready, payClass and sumCourse are in pl-core.js. */
const vsIs = s => VS.ready && !!(s && s.class_visitor);
/* the word and pill colour for a person: paid = what they have paid towards a course */
const vsKind = (s, isStudent) => isStudent ? ['Student', 'accent'] : vsIs(s) ? ['Class visitor', ''] : ['Lead', 'info'];

/* ---------- which money belongs to which booking ---------- */
/* a booking moved to a new day keeps the money paid for the old day: each booking gets .line, its own id and the ids it was moved from. PURE part: vsLines. */
function vsLines(books, olds) {
  const up = new Map(books.concat(olds || []).map(b => [b.id, b.rescheduled_from]));
  books.forEach(b => { const l = new Set([b.id]); let x = b.rescheduled_from; while (x && !l.has(x) && l.size < 10) { l.add(x); x = up.get(x); } b.line = l; });
  return books;
}
async function vsLoadLines(books) {
  const have = new Set(books.map(b => b.id)), olds = []; let want = [...new Set(books.map(b => b.rescheduled_from).filter(x => x && !have.has(x)))];
  for (let i = 0; want.length && i < 9; i++) {
    const got = await psChunks(want, c => sel('nex_class_bookings', 'select=id,rescheduled_from&id=in.' + inList(c))); got.forEach(b => { have.add(b.id); olds.push(b); });
    want = [...new Set(got.map(b => b.rescheduled_from).filter(x => x && !have.has(x)))];
  }
  return vsLines(books, olds);
}
/* the payments of one person, split for one booking. mine: paid for this visit. old: everything else. near: old money that was not marked and came in around this booking, so it may have been for it. PURE. */
function vsSplit(b, list, day) {
  const line = b.line || new Set([b.id]), mine = [], old = [], near = [], made = String(b.created_at || '').slice(0, 10), shift = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  (list || []).forEach(p => {
    if (payClass(p) && line.has(p.booking_id)) { mine.push(p); return; }
    old.push(p);
    if (!(payClass(p) && p.booking_id) && payConfirmed(p) && p.paid_on && day && made && p.paid_on >= shift(made < day ? made : day, -14) && p.paid_on <= shift(day, 14)) near.push(p);
  });
  return { mine, old, near };
}
const PAY_FA_COLS = () => 'student_id,amount,method,verify_status,handover_status' + (VS.ready ? ',pay_for,booking_id,enrolment_id,paid_on' : '');
/* the payment on a booking row. A renewal shows only what was paid for that visit, with older money in small text; a full class shows course money, plus anything paid for that class. */
function vsPayPills(cur, b, list) {
  const ren = cur.kind === 'renewal', x = vsSplit(b, list, cur.class_date), now = ren ? x.mine : x.mine.concat(x.old.filter(p => !payClass(p)));
  const ok = sumPaid(now), pend = sumPending(now), before = ren ? sumPaid(x.old) : 0, crs = before && x.old.some(p => payConfirmed(p) && p.enrolment_id);
  const sign = Array.isArray(b.sections) && b.sections.length === 1 && b.sections[0] === 'signature';
  let h = ok ? '<span class="nx-pill ok">Paid ' + money(ok) + '</span>' : '';
  if (pend) h += '<span class="nx-pill warn" title="Waiting for verification">' + money(pend) + ' pending</span>';
  if (!h && ren && x.near.length) h = '<span class="nx-pill warn" title="This payment was saved before Yatra kept renewal money apart, so it does not say what it was for. Open their page to check.">Check: ' + money(sumPaid(x.near)) + ' paid ' + esc(fmtDay(x.near[0].paid_on).dm) + '</span>';
  if (!h) h = ren && !sign ? '<span class="nx-pill warn">Not paid for this visit</span>' : '<span class="nx-muted">No payment yet</span>';
  return [h, before ? '<span class="nx-sub">Paid before: ' + money(before) + (crs ? ' (course)' : '') + '</span>' : ''];
}

/* ---------- what is this payment for? ---------- */
/* one visit as a choice in a payment form: its id carries the booking */
const vsVisitOpt = (b, d, kind) => ({ id: 'class:' + b.id, label: (kind === 'renewal' ? 'Renewal' : 'This class only') + ' · ' + fmtDate(d) });
/* the visits money can be put against: not cancelled, newest first. A full class is offered only to someone with no course on it (a class visitor, or Class only). */
function vsVisitOpts(books, all) {
  return (books || []).filter(b => !bkOff(b.status) && (b.nex_class_sessions || {}).class_date && (all || b.nex_class_sessions.kind === 'renewal'))
    .sort((a, b) => b.nex_class_sessions.class_date.localeCompare(a.nex_class_sessions.class_date)).slice(0, 8).map(b => vsVisitOpt(b, b.nex_class_sessions.class_date, b.nex_class_sessions.kind));
}
/* the answer as columns: a visit, 'class' with no visit, or the course */
function vsPayFor(v, enrolmentId) {
  const s = String(v || ''); if (s === 'class') return { pay_for: 'class', booking_id: null, enrolment_id: null };
  return s.startsWith('class:') ? { pay_for: 'class', booking_id: s.slice(6), enrolment_id: null } : { enrolment_id: enrolmentId || null };
}
const vsIsClassPick = v => /^class/.test(String(v || ''));
/* the choices on the + button of a booking. cur: the class day, b: the booking, e: their newest course (or null) */
function vsBookingChoices(cur, b, e) {
  const s = ctRec(b) || {}, visit = vsVisitOpt(b, cur.class_date, cur.kind), course = { id: 'course', label: 'Their course: ' + (e ? qualName(e.qualification_id) || 'no course chosen yet' : 'none chosen yet') };
  if (cur.kind !== 'renewal') visit.label = 'This class only';
  if (vsIs(s)) return { list: [visit], value: visit.id };
  const list = cur.kind === 'renewal' ? (e ? [visit, course] : [visit]) : [course, visit];
  return { list, value: cur.kind === 'renewal' || (!e && s.course_type === 'class_only') ? visit.id : 'course' };
}

/* ---------- adding someone from Add booking ---------- */
/* "Is this them?": people already in Yatra with the same phone, email or full name, asked before anyone is added. pick(person | null): null = someone new */
function vsAskBox(m, found, pick) {
  let b = $('.nx-vsask', m.el); if (!b) { b = document.createElement('div'); b.className = 'nx-warnbox nx-vsask'; b.setAttribute('role', 'alert'); b.style.marginBottom = '12px'; $('.modal-b', m.el).prepend(b); }
  b.innerHTML = '<b>Is this them?</b><div>Yatra already has someone with the same name, phone or email.</div>' + found.map((x, i) => '<div class="nx-vsrow"><span><b>' + esc(fullName(x)) + '</b>' + (vsIs(x) ? ' <span class="nx-pill">Class visitor</span>' : '') + agentTag(x.agent_id) + '<br><small>' + esc([fmtPhone(x.phone), x.email].filter(Boolean).join(' · ') || 'No contact details') + '<br><b>' + esc(stuSay(x)) + '</b></small></span><button type="button" class="nx-btn sm" data-vsy="' + i + '">Yes, this is them</button></div>').join('') + '<button type="button" class="nx-btn sm" data-vsn>No, someone new</button>';
  $$('[data-vsy]', b).forEach(x => x.onclick = () => { b.remove(); pick(found[Number(x.dataset.vsy)]); });
  $('[data-vsn]', b).onclick = () => { b.remove(); pick(null); };
  try { b.scrollIntoView({ block: 'nearest' }); $('[data-vsy]', b).focus(); } catch (e) {}
}
/* the phone or email typed for someone already in Yatra: fills an empty one, or goes in as their second one. Their own details are never replaced. Answers what was left out. */
async function vsAddContact(id, v) {
  const r = (await sel('nex_students', 'select=phone,phone2,email' + (CT.ready ? ',email2' : '') + '&id=eq.' + id))[0]; if (!r) return;
  const p = {}, ph = cleanPhone(v.phone), em = ctLow(v.email);
  if (ph && cleanPhone(r.phone) !== ph && cleanPhone(r.phone2) !== ph) { if (!ctTxt(r.phone)) p.phone = ph; else if (!ctTxt(r.phone2)) p.phone2 = ph; }
  if (em && ctLow(r.email) !== em && ctLow(r.email2) !== em) { if (!ctTxt(r.email)) p.email = em; else if (CT.ready && !ctTxt(r.email2)) p.email2 = em; }
  if (Object.keys(p).length) await upd('nex_students', 'id=eq.' + id, p);
}
/* full name, phone and email, all needed on a new booking (Sanny, 30 Dec 2026) */
function vsNeedAll(m, v, known) {   /* known: someone already in Yatra. What is on their record is taken as it is; only an empty phone or email is asked for */
  const n = ctTxt(v.name).split(/\s+/).filter(Boolean);
  if (!known) {
  if (!n.length) throw fieldError('name', 'Type their full name.');
  if (n.length < 2 && !v.one_name) throw fieldError('name', 'Type their first and last name. If they only have one name, tick the box.');
  }
  if (!ctTxt(v.phone)) throw fieldError('phone', 'Add their phone number.');
  if (!(known && ctTxt(known.phone))) checkPhone(v.phone, m);
  if (!ctTxt(v.email)) throw fieldError('email', 'Add their email address.');
  if (!(known && (ctTxt(known.email) || ctTxt(known.email2)))) checkEmail(ctTxt(v.email), m);
}

/* ---------- visitor to lead, and back ---------- */
async function vsInterested(s) {
  const list = REF.quals.filter(q => q.active), today = sydToday();
  const m = formModal('Interested in a course: ' + fullName(s), [
    { k: 'qualification_id', label: 'Which course?', type: 'select', options: list, blank: 'Choose', required: true, full: true },
    { k: 'fee', label: 'Agreed fee ($)', type: 'number', full: true },
    { type: 'help', text: 'They move to Leads and Enrolment gets 3 follow-ups. Their visits and payments stay on this page.' }], async v => {
    if (!v.qualification_id) throw fieldError('qualification_id', 'Choose a course.');
    const takes = courseTakes(v.qualification_id), x = {};
    if (PS.plc) x.placement_status = takes === 'both' ? plcStart(v.qualification_id) : 'confirmed_no_plc';
    if (takes === 'none') x.class_needed = 'none';
    await ins('nex_enrolments', Object.assign({ student_id: s.id, qualification_id: v.qualification_id, fee: v.fee === '' || v.fee == null ? null : Number(v.fee), enrolled_on: today, year: Number(today.slice(0, 4)), created_by: ME.name }, x));
    let note = '';
    if (PS.ready && s.course_type === 'class_only' && takes === 'both') { try { await upd('nex_students', 'id=eq.' + s.id, { course_type: 'full' }); } catch (e) { note = ' Their Course type still says Class only: change it with Edit.'; } }
    toast(fullName(s) + ' is now a lead.' + note, false, false); render();
  }, 'Move to Leads');
  standardFee(m, 'f_qualification_id', 'f_fee');
  return m;
}
/* can this lead be a class visitor? Nothing paid towards a course, and no course on them, or only the one added when they were moved to Leads */
const vsCanBe = c => VS.ready && !c.isStudent && !vsIs(c.s) && !c.pays.some(p => p.enrolment_id && !p.voided_at && p.verify_status !== 'rejected') && c.enr.every(e => c.s.visitor_until && Date.parse(e.created_at) >= Date.parse(c.s.visitor_until) && ['', 'checklist_sent'].includes(e.stage || ''));
async function vsMake(c) {
  const back = !!c.s.visitor_until;
  if (!await confirmBox(back ? 'Put back to Class visitor?' : 'Make them a Class visitor?', fullName(c.s) + ' leaves Leads and their open follow-ups are closed.' + (c.enr.length ? ' The course added when they were moved to Leads is taken off.' : '') + ' They stay in Class, Payments and Search.', back ? 'Put back' : 'Make Class visitor')) return;
  await api('rpc/nex_make_visitor', { method: 'POST', body: { p_student: c.s.id } });
  toast(fullName(c.s) + ' is a Class visitor.', false, false); render();
}

/* ---------- when CPR and First Aid run out ---------- */
const vsYears = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCFullYear(x.getUTCFullYear() + n); return x.toISOString().slice(0, 10); };
/* worked out from the last class they ATTENDED: CPR 1 year, First Aid 3. A full class with no sections is the whole day; a renewal with none never said, so it is left out. PURE. */
function vsDue(books) {
  let cpr = '', fa = '';
  (books || []).forEach(b => {
    const s = b.nex_class_sessions || {}, d = s.class_date; if (b.status !== 'attended' || !d) return;
    const has = k => Array.isArray(b.sections) && b.sections.length ? b.sections.includes(k) : s.kind !== 'renewal';
    if ((has('cpr') || has('first_aid')) && d > cpr) cpr = d; if (has('first_aid') && d > fa) fa = d;
  });
  return { cpr: cpr && vsYears(cpr, 1), fa: fa && vsYears(fa, 3) };
}
function vsDueHtml(d, today) {
  if (!d) return '<span class="nx-muted">Not known yet</span>';
  if (d < today) return '<span class="nx-pill bad">Expired ' + esc(fmtDate(d)) + '</span>';
  const soon = new Date(today + 'T12:00:00Z'); soon.setUTCDate(soon.getUTCDate() + 60);
  return d <= soon.toISOString().slice(0, 10) ? '<span class="nx-pill warn">' + esc(fmtDate(d)) + '</span>' : esc(fmtDate(d));
}
function vsDueCard(c) {
  const d = vsDue(c.books), t = sydToday(); if (!VS.ready || (!vsIs(c.s) && !d.cpr && !d.fa)) return '';
  return '<div class="nx-card"><div class="nx-card-h"><h3>Renewals due</h3></div><div class="nx-related"><div><span><b>CPR</b></span><span>' + vsDueHtml(d.cpr, t) + '</span></div><div><span><b>First Aid</b></span><span>' + vsDueHtml(d.fa, t) + '</span></div></div><div class="nx-help" style="padding:0 16px 14px">From the last class they attended in Yatra: CPR 1 year, First Aid 3 years. The date on their certificate is the one that counts.</div></div>';
}

/* ---------- the Class visitors list ---------- */
const VSL = { q: '', page: 0, size: 50 };
const vsCount = () => VS.ready ? count('nex_students', 'class_visitor=is.true&deleted_at=is.null').catch(() => null) : Promise.resolve(null);
const vsSeg = (on, n) => VS.ready ? '<div class="nx-seg" role="group" aria-label="Class pages" style="margin-bottom:14px">' + [['#/firstaid', 'Class days', 'days'], ['#/visitors', 'Class visitors' + (n == null ? '' : ' (' + n + ')'), 'visitors']].map(x => '<button type="button" data-vsgo="' + x[0] + '" aria-pressed="' + (on === x[2]) + '">' + x[1] + '</button>').join('') + '</div>' : '';
const vsSegBind = () => $$('[data-vsgo]').forEach(b => b.onclick = () => go(b.dataset.vsgo));
route(/^\/visitors$/, async () => {
  const head = pageHead('aid', 'First Aid and CPR', 'Class');
  if (!await vsReady()) return head + '<div class="nx-card">' + empty('Class visitors are not switched on yet', 'Ask Sanny to finish the update.') + '</div>';
  await ctReady();
  const ppl = await selAll('nex_students', 'select=id,first_name,last_name,phone,phone2,agent_id,email' + (CT.ready ? ',email2' : '') + ',created_at&class_visitor=is.true&deleted_at=is.null&order=created_at.desc,id'), ids = ppl.map(p => p.id);
  const [bks, pays] = await Promise.all([
    psChunks(ids, c => selAll('nex_class_bookings', 'select=id,student_id,status,sections,nex_class_sessions(class_date,kind)&student_id=in.' + inList(c) + '&order=id')),
    psChunks(ids, c => selAll('nex_payments', 'select=student_id,amount,verify_status&voided_at=is.null&student_id=in.' + inList(c) + '&order=id'))]);
  const by = l => l.reduce((o, x) => { (o[x.student_id] = o[x.student_id] || []).push(x); return o; }, {}), B = by(bks), P = by(pays), today = sydToday();
  ppl.forEach(p => { p.books = (B[p.id] || []).filter(b => (b.nex_class_sessions || {}).class_date).sort((a, b) => b.nex_class_sessions.class_date.localeCompare(a.nex_class_sessions.class_date)); p.due = vsDue(p.books); p.paid = sumPaid(P[p.id]); });
  ppl.sort((a, b) => (a.due.cpr || '9').localeCompare(b.due.cpr || '9') || fullName(a).localeCompare(fullName(b)));   /* whoever runs out first is first */
  const rows = () => {
    const q = ctLow(VSL.q), dg = cleanPhone(VSL.q), l = ppl.filter(p => !q || ctLow([fullName(p), p.email, p.email2].join(' ')).includes(q) || (dg.length >= 3 && [p.phone, p.phone2].some(x => cleanPhone(x).includes(dg))));
    VSL.page = Math.min(VSL.page, Math.max(0, Math.ceil(l.length / VSL.size) - 1)); const at = VSL.page * VSL.size, cut = l.slice(at, at + VSL.size);
    $('#vsRows').innerHTML = cut.length ? '<div class="nx-tablewrap"><table class="nx-table tight"><thead><tr><th scope="col">Name</th><th scope="col">Last visit</th><th scope="col">CPR due</th><th scope="col">First Aid due</th><th scope="col">Paid</th></tr></thead><tbody>' + cut.map(p => {
      const b = p.books.find(x => !bkOff(x.status)) || p.books[0], s = b ? b.nex_class_sessions : null, why = b ? (s.kind === 'renewal' ? (Array.isArray(b.sections) && b.sections.length ? renText(b.sections) : 'Renewal') : 'Full class') : '';
      return '<tr class="nx-tr"><td><a href="#/students/' + p.id + '"><b>' + esc(fullName(p)) + '</b></a>' + agentTag(p.agent_id) + '<div class="nx-sub">' + esc([fmtPhone(p.phone), p.email].filter(Boolean).join(' · ')) + '</div></td><td>' + (b ? esc(fmtDate(s.class_date)) + '<div class="nx-sub">' + esc(why + ' · ' + (statusLabel('booking', b.status) || 'Booked')) + '</div>' : '<span class="nx-muted">None</span>') + '</td><td>' + vsDueHtml(p.due.cpr, today) + '</td><td>' + vsDueHtml(p.due.fa, today) + '</td><td class="nx-money">' + (p.paid ? money(p.paid) : '–') + '</td></tr>'; }).join('') + '</tbody></table></div>' +
      (l.length > VSL.size ? '<div class="nx-foot" style="display:flex;justify-content:space-between;align-items:center;padding:12px 16px"><span class="nx-muted">' + (at + 1) + ' to ' + (at + cut.length) + ' of ' + l.length + '</span><span class="nx-btnrow"><button class="nx-btn sm" id="vsPrev"' + (VSL.page ? '' : ' disabled') + '>Previous</button><button class="nx-btn sm" id="vsNext"' + (at + cut.length < l.length ? '' : ' disabled') + '>Next</button></span></div>' : '')
      : ppl.length ? empty('Nobody matches', 'Try another name, phone or email.') : empty('No class visitors yet', 'Someone new booked for a renewal or a class only shows here.');
    if ($('#vsPrev')) $('#vsPrev').onclick = () => { VSL.page--; rows(); }; if ($('#vsNext')) $('#vsNext').onclick = () => { VSL.page++; rows(); };
  };
  afterRender(() => { setNav('!/firstaid'); vsSegBind(); const i = $('#vsQ'); i.oninput = () => { VSL.q = i.value; VSL.page = 0; rows(); }; rows(); });
  return head + vsSeg('visitors', ppl.length) + '<div class="nx-card"><div class="nx-card-h"><div><h3>Class visitors</h3><div class="nx-muted">People who only come for a class or a renewal. No follow-ups are made for them.</div></div></div><div class="nx-toolbar"><input class="nx-in sm" id="vsQ" aria-label="Search class visitors" placeholder="Search name, phone or email" value="' + esc(VSL.q) + '" style="max-width:320px"></div><div id="vsRows"></div></div>';
});
