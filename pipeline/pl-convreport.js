'use strict';
/* pl-convreport.js · Yatra · Conversion report.
   One of the Yatra files loaded by nex.html (list and order: PL_FILES in the loader). All of them share one global scope. */
/* ---------- Conversion report: the enrolment team's weekly numbers, worked out from Yatra ----------
   Status table and pie: enrolments created in the range (enrolment date, else the day it was added), by stage now.
   Follow-ups: follow-ups marked done in the range, by step. Payments: payments dated in the range (not rejected). Class: see the note printed under the block. */
const CR = { from: '', to: '' };
const CR_ORDER = ['processed', 'placement', 'not_interested', 'hold', 'docs_completed', 'blended', 'incomplete_docs', 'evershine', 'issue', 'checklist_sent', 'certificate_issued'];
const CR_COLORS = ['#2f6fed', '#e5484d', '#8b5e3c', '#f5a524', '#8e4ec6', '#12a594', '#d6409f', '#8fae1b', '#6e7787', '#30a46c', '#3a8eca', '#9aa3b2'];
function crOffset(d) {
  try {
    const p = new Intl.DateTimeFormat('en-US', { timeZone: TZ, timeZoneName: 'longOffset' }).formatToParts(new Date(d + 'T12:00:00Z')).find(x => x.type === 'timeZoneName');
    const m = /GMT([+-])(\d\d):?(\d\d)?/.exec(p ? p.value : '');
    return m ? m[1] + m[2] + ':' + (m[3] || '00') : '+10:00';
  } catch (e) { return '+10:00'; }
}
function crStart(d) { return d + 'T00:00:00' + crOffset(d); }
function crNext(d) { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10); }
function crShift(d, n) { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }
function crPreset(k) {
  const t = sydToday(), mon = trMonday(t);
  if (k === 'week') return [mon, t];
  if (k === 'last') return [crShift(mon, -7), crShift(mon, -1)];
  if (k === '7') return [crShift(t, -6), t];
  return [t.slice(0, 8) + '01', t];
}
function crLong(d) { const x = new Date(d + 'T12:00:00'); return x.toLocaleDateString('en-AU', { day: '2-digit', month: 'short', year: 'numeric' }).replace(/ /g, '-'); }

/* every payment dated in the range, fetched a page at a time (the server hands out at most 1,000 rows per request) */
async function crPayments(from, to) {
  const q = 'select=amount,student_id,verify_status&paid_on=gte.' + from + '&paid_on=lte.' + to + '&or=(verify_status.is.null,verify_status.neq.rejected)&order=paid_on,id';
  let all = [];
  for (let off = 0; off < 20000; off += 1000) {
    const rows = await sel('nex_payments', q + '&limit=1000&offset=' + off);
    all = all.concat(rows);
    if (rows.length < 1000) break;
  }
  return all;
}

/* Returning students: people with an enrolment added in the range who, before that day, already had an earlier enrolment and had paid $200 or more (confirmed) on something else.
   inR = the enrolments in the range, all = every live enrolment of those people, pays = their confirmed payments. Paid for the new course is the same rule that takes them off Leads (fuPaidStop):
   $200 for Cert III, Cert IV and AIN, any payment for other courses; a payment linked to no enrolment counts for the new course when it came on or after the day they came back. */
function crReturning(inR, all, pays) {
  const day = e => e.enrolled_on || new Date(e.created_at).toLocaleDateString('sv-SE', { timeZone: TZ }), who = {}, courses = {};
  inR.forEach(e => {
    const d = day(e), mine = pays.filter(p => p.student_id === e.student_id);
    if (!all.some(o => o.student_id === e.student_id && o.id !== e.id && day(o) < d)) return;
    if (sumPaid(mine.filter(p => p.enrolment_id !== e.id && p.paid_on && p.paid_on < d)) < STUDENT_MIN) return;
    const paid = fuPaidStop({ pays: mine.map(p => !p.enrolment_id && p.paid_on >= d ? Object.assign({}, p, { enrolment_id: e.id }) : p) }, e);
    who[e.student_id] = who[e.student_id] || paid;
    const k = e.qualification_id || ''; (courses[k] = courses[k] || new Set()).add(e.student_id);
  });
  const ids = Object.keys(who), paid = ids.filter(i => who[i]).length;
  return { n: ids.length, paid, open: ids.length - paid, courses: Object.keys(courses).map(k => ({ id: k, n: courses[k].size })).sort((a, b) => b.n - a.n) };
}

async function crData(from, to) {
  await vsReady();
  const A = crStart(from), B = crStart(crNext(to));
  const orQ = encodeURIComponent('(and(enrolled_on.gte.' + from + ',enrolled_on.lte.' + to + '),and(enrolled_on.is.null,created_at.gte.' + A + ',created_at.lt.' + B + '))');
  const [enr, fus, bks, pays] = await Promise.all([
    sel('nex_enrolments', 'select=id,stage,student_id,class_needed,qualification_id,enrolled_on,created_at,nex_students!inner(outside_sydney)&nex_students.deleted_at=is.null&deleted_at=is.null&or=' + orQ + '&limit=1000'),
    sel('nex_followups', 'select=step,kind&done_at=gte.' + encodeURIComponent(A) + '&done_at=lt.' + encodeURIComponent(B) + '&or=' + encodeURIComponent('(done_by.is.null,done_by.not.in.("Nex (new enrolment date)","Nex (class booked)","Nex (enrolment removed)","Nex (class visitor)"))') + '&limit=1000'),
    sel('nex_class_bookings', 'select=student_id,name&created_at=gte.' + encodeURIComponent(A) + '&created_at=lt.' + encodeURIComponent(B) + '&status=not.in.(cancelled,info_only)&limit=1000'),
    crPayments(from, to)
  ]);
  const people = Array.from(new Set(enr.map(e => e.student_id)));
  /* Class needed: each person is judged on ALL their live enrolments (not only the ones added in these dates) and all their bookings */
  const needsOf = {}, booksOf = {}, allEnr = [], allPays = [];
  for (let i = 0; i < people.length; i += 80) {
    const ids = people.slice(i, i + 80).join(',');
    const [ens, rows, ps] = await Promise.all([
      selAll('nex_enrolments', 'select=id,student_id,class_needed,enrolled_on,created_at&deleted_at=is.null&student_id=in.(' + ids + ')&order=id'),
      selAll('nex_class_bookings', 'select=id,student_id,status,sections,nex_class_sessions(kind)&student_id=in.(' + ids + ')&order=id'),
      selAll('nex_payments', 'select=id,student_id,enrolment_id,amount,paid_on,verify_status' + (VS.ready ? ',pay_for' : '') + '&verify_status=eq.confirmed&student_id=in.(' + ids + ')&order=id')
    ]);
    allEnr.push(...ens); allPays.push(...ps.filter(p => !payClass(p)));   /* renewal money is not course money */
    ens.forEach(r => { (needsOf[r.student_id] = needsOf[r.student_id] || []).push(r.class_needed || 'full'); });
    rows.forEach(r => { (booksOf[r.student_id] = booksOf[r.student_id] || []).push(r); });
  }
  const cn = { done: 0, without: 0, notneeded: 0 };
  people.forEach(p => { cn[classPersonFor(needsOf[p], booksOf[p] || [])]++; });
  const byStage = {}; enr.forEach(e => { const k = e.stage || ''; byStage[k] = (byStage[k] || 0) + 1; });
  const steps = {}; let other = 0;
  fus.forEach(f => { if (f.kind === 'lead_cycle' && f.step) steps[f.step] = (steps[f.step] || 0) + 1; else other++; });
  const outside = new Set(enr.filter(e => e.nex_students && e.nex_students.outside_sydney).map(e => e.student_id)).size;
  const classBooked = new Set(bks.map(b => b.student_id || ('n:' + String(b.name || '').toLowerCase()))).size;
  const pay = { n: pays.length, amt: 0, people: new Set(), unN: 0, unAmt: 0, ver: 0 };
  pays.forEach(p => { const a = Number(p.amount) || 0; pay.amt += a; if (p.student_id) pay.people.add(p.student_id); else { pay.unN++; pay.unAmt += a; } if (p.verify_status === 'pending_verification') pay.ver++; });
  pay.people = pay.people.size;
  return { ret: crReturning(enr, allEnr, allPays), pay, total: enr.length, byStage, steps, other, fuTotal: fus.length, classDone: cn.done, without: cn.without, notNeeded: cn.notneeded, peopleN: people.length, classBooked, outside, capped: enr.length >= 1000 || fus.length >= 1000 };
}

function crPie(rows, total) {
  const live = rows.filter(r => r.n > 0);
  if (!total || !live.length) return '<div class="nx-muted" style="padding:40px 0;text-align:center">Nothing in this range yet.</div>';
  let a0 = -Math.PI / 2, out = '';
  const pt = a => (100 + 90 * Math.cos(a)).toFixed(2) + ' ' + (100 + 90 * Math.sin(a)).toFixed(2);
  live.forEach(r => {
    const f = r.n / total, tip = '<title>' + esc(r.label) + ': ' + r.n + ' (' + Math.round(f * 1000) / 10 + '%)</title>';
    if (f >= 0.9999) { out += '<circle cx="100" cy="100" r="90" fill="' + r.color + '">' + tip + '</circle>'; return; }
    const a1 = a0 + f * 2 * Math.PI;
    out += '<path d="M100 100 L' + pt(a0) + ' A90 90 0 ' + (f > 0.5 ? 1 : 0) + ' 1 ' + pt(a1) + ' Z" fill="' + r.color + '">' + tip + '</path>'; a0 = a1;
  });
  return '<svg class="nx-pie" viewBox="0 0 200 200" role="img" aria-label="Share of each stage: ' + esc(live.map(r => r.label + ' ' + r.n).join(', ')) + '">' + out + '</svg>';
}

function crHtml(d, from, to) {
  const known = CR_ORDER.filter(k => (REF.status.enrolment || []).some(o => o.key === k));
  const extra = (REF.status.enrolment || []).map(o => o.key).filter(k => !known.includes(k) && d.byStage[k]);
  const keys = known.concat(extra);
  const rows = keys.map((k, i) => ({ label: statusLabel('enrolment', k), n: d.byStage[k] || 0, color: CR_COLORS[i % CR_COLORS.length] }));
  const none = d.byStage[''] || 0; if (none) rows.push({ label: 'No status set', n: none, color: CR_COLORS[11] });
  const pct = n => d.total ? (Math.round(n / d.total * 1000) / 10) + '%' : '–';
  const statusTable = '<div class="nx-tablewrap"><table class="nx-table auto tight"><thead><tr><th>Status</th><th class="nx-num">Number</th><th class="nx-num">Share</th></tr></thead><tbody>' +
    rows.map(r => '<tr><td><span class="nx-swatch" style="background:' + r.color + '"></span>' + esc(r.label) + '</td><td class="nx-num">' + r.n + '</td><td class="nx-num">' + (r.n ? pct(r.n) : '–') + '</td></tr>').join('') +
    '<tr class="nx-totrow"><td>Total</td><td class="nx-num">' + d.total + '</td><td class="nx-num"></td></tr></tbody></table></div>';
  const ord = n => n + (n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th');
  let fu = '<tr class="nx-totrow"><td>Follow-ups done</td><td class="nx-num">' + d.fuTotal + '</td></tr>';
  for (let i = 1; i <= 9; i++) fu += '<tr><td>' + ord(i) + ' follow-up</td><td class="nx-num">' + (d.steps[i] || 0) + '</td></tr>';
  fu += '<tr><td>Other (added by hand)</td><td class="nx-num">' + d.other + '</td></tr>';
  const P = d.pay;
  const pays = '<tr class="nx-totrow"><td>Money received</td><td class="nx-num">' + money(Math.round(P.amt * 100) / 100) + '</td></tr><tr><td>Payments</td><td class="nx-num">' + P.n + '</td></tr><tr><td>People who paid</td><td class="nx-num">' + P.people + '</td></tr><tr><td>Not linked to a person yet</td><td class="nx-num">' + P.unN + (P.unN ? ' (' + money(Math.round(P.unAmt * 100) / 100) + ')' : '') + '</td></tr><tr><td>Waiting to be verified</td><td class="nx-num">' + P.ver + '</td></tr>';
  const cls = '<tr class="nx-totrow"><td>People added in these dates</td><td class="nx-num">' + d.peopleN + '</td></tr><tr><td>Class done</td><td class="nx-num">' + d.classDone + '</td></tr><tr><td>Without First Aid and CPR</td><td class="nx-num">' + d.without + '</td></tr><tr><td>Class not needed</td><td class="nx-num">' + d.notNeeded + '</td></tr><tr><td>Class booked</td><td class="nx-num">' + d.classBooked + '</td></tr><tr><td>Outside Sydney</td><td class="nx-num">' + d.outside + '</td></tr>';
  const R = d.ret, back = '<tr class="nx-totrow"><td>Came back for another course</td><td class="nx-num">' + R.n + '</td></tr><tr><td>Paid for the new course</td><td class="nx-num">' + R.paid + '</td></tr><tr><td>Not paid for it yet</td><td class="nx-num">' + R.open + '</td></tr>' +
    R.courses.map(c => '<tr><td>Came back for ' + esc(c.id ? qualShort(c.id) || 'another course' : 'a course not chosen yet') + '</td><td class="nx-num">' + c.n + '</td></tr>').join('');
  return '<div class="nx-report nx-crep">' +
    '<div class="nx-crhead"><div><span class="nx-muted">From</span><b>' + esc(crLong(from)) + '</b></div><div><span class="nx-muted">To</span><b>' + esc(crLong(to)) + '</b></div></div>' +
    (d.capped ? '<div class="nx-note">This range has more rows than Yatra can count in one go (1,000). Pick a shorter range for exact numbers.</div>' : '') +
    '<div class="nx-crgrid"><div><h3>Student conversion</h3>' + statusTable + '</div><div class="nx-crpie">' + crPie(rows, d.total) + '</div></div>' +
    '<div class="nx-crgrid2"><div><h3>Follow-ups</h3><div class="nx-tablewrap"><table class="nx-table auto tight"><thead><tr><th>Follow-up</th><th class="nx-num">Number</th></tr></thead><tbody>' + fu + '</tbody></table></div></div>' +
    '<div><h3>Class status</h3><div class="nx-tablewrap"><table class="nx-table auto tight"><thead><tr><th>Class status</th><th class="nx-num">Number</th></tr></thead><tbody>' + cls + '</tbody></table></div>' +
    '<p class="nx-muted nx-crnote">Status: enrolments added in these dates, by the stage they are in now. Follow-ups: marked done in these dates. Class status: Class done, Without First Aid and CPR and Class not needed add up to People added in these dates. Class done means a class is booked (for First Aid, CPR and Manual Handling only: attended). Class not needed: every enrolment is set to No class needed. Class booked: bookings made in these dates. Outside Sydney: ticked on their record. Payments: dated in these dates, not counting rejected ones. Returning students: added to a course in these dates, after an earlier course and $200 or more already paid. Paid for the new course: $200 for Cert III, Cert IV and AIN, any payment for other courses.</p></div>' +
    '<div><h3>Payments</h3><div class="nx-tablewrap"><table class="nx-table auto tight"><thead><tr><th>Payments</th><th class="nx-num">Number</th></tr></thead><tbody>' + pays + '</tbody></table></div></div>' +
    '<div><h3>Returning students</h3><div class="nx-tablewrap"><table class="nx-table auto tight"><thead><tr><th>Returning students</th><th class="nx-num">Number</th></tr></thead><tbody>' + back + '</tbody></table></div></div></div></div>';
}

route(/^\/convreport$/, async () => {
  if (!ME.hub) { go('#/'); return null; }   /* hub admins only (Sanny, 24 Dec 2026) */
  if (!CR.from) { const p = crPreset('week'); CR.from = p[0]; CR.to = p[1]; }
  afterRender(() => {
    const out = $('#crOut'), f = $('#crFrom'), t = $('#crTo'), pr = $('#crPrint');
    let seq = 0;
    const run = async () => {
      if (!f.value || !t.value) return;
      if (f.value > t.value) { out.innerHTML = empty('Check the dates', 'The From date is after the To date.'); pr.hidden = true; return; }
      CR.from = f.value; CR.to = t.value;
      const my = ++seq; out.setAttribute('aria-busy', 'true');
      try { const d = await crData(CR.from, CR.to); if (my !== seq) return; out.innerHTML = crHtml(d, CR.from, CR.to); pr.hidden = false; }
      catch (e) { if (my === seq) { out.innerHTML = empty('Could not build the report', e.message); pr.hidden = true; } }
      out.removeAttribute('aria-busy');
    };
    f.onchange = t.onchange = run;
    $$('[data-crp]').forEach(b => { b.onclick = () => { const p = crPreset(b.dataset.crp); f.value = p[0]; t.value = p[1]; run(); }; });
    pr.onclick = () => nxPrintReport();
    run();
  });
  const today = sydToday();
  return pageHead('chart', 'From lead to student', 'Conversion report', '') +
    '<div class="nx-card nx-noprint"><div class="nx-card-h"><div><h3>Dates</h3><div class="nx-muted">Numbers are worked out from Yatra for the dates you pick.</div></div><span class="nx-btnrow"><button class="nx-btn sm" data-crp="week">This week</button><button class="nx-btn sm" data-crp="last">Last week</button><button class="nx-btn sm" data-crp="7">Last 7 days</button><button class="nx-btn sm" data-crp="month">This month</button></span></div>' +
    '<div class="nx-card-b"><div class="nx-form"><div><label class="nx-lbl" for="crFrom">From</label><input class="nx-in" type="date" id="crFrom" max="' + today + '" value="' + esc(CR.from) + '"></div><div><label class="nx-lbl" for="crTo">To</label><input class="nx-in" type="date" id="crTo" max="' + today + '" value="' + esc(CR.to) + '"></div></div></div></div>' +
    '<div class="nx-card nx-printwrap"><div class="nx-card-h nx-noprint"><div><h3>Report</h3></div><span class="nx-btnrow"><button class="nx-btn sm" id="crPrint" hidden>' + ico('print') + 'Print or save as PDF</button></span></div><div id="crOut"><div class="nx-skel" style="height:240px;margin:16px"></div></div></div>';
});
