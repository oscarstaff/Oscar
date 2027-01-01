'use strict';
/* pl-firstaid.js · Yatra · First Aid and CPR class days and the seat map.
   One of the Yatra files loaded by nex.html (list and order: PL_FILES in the loader). All of them share one global scope. */
/* =========================================================
   First Aid and CPR
   ========================================================= */
/* Which class days the day strip shows, and how the booking list under it is sorted. They stay as set while you move around.
   The booking list is A to Z by name until someone picks another order. */
const CF = { trainer: '', from: '', to: '' };
const CB = { q: '', sort: 'name', type: '', att: '' };
const FB_SEL = new Set(); let FB_SEL_SID = '';   /* bookings ticked for the Mass flag setter; cleared when you change class day */
const FB_SORTS = [['name', 'Name A to Z'], ['name_desc', 'Name Z to A'], ['seat', 'Seat number'], ['new', 'Newest booking']];
/* the booking's student columns, plus the student's agent so the list can show who is an agent student */
const fbCols = () => ctCols().replace('deleted_at', 'deleted_at,agent_id' + (PS.ready ? ',course_type' : '') + (VS.ready ? ',class_visitor' : ''));
const bkAgentId = b => b.agent_id || (ctRec(b) || {}).agent_id || null;   /* the booking's own agent, else the student's (an archived student record does not count, like their name and email) */
const FB_TYPES = [['student', 'Student'], ['walk_in', 'Walk-in'], ['agent_group', 'Agent group']];
/* the plan for a full First Aid and CPR day, shown on the class card */
/* The plan for a class day. Each day can carry its own plan (nex_class_sessions.schedule); with none, the trainer's usual plan applies.
   Keep in step with STD_PLAN / ANJU_PLAN in scripts/edge/nex-send-class-confirm.ts, which builds each student's email from it. */
const FA_SECTIONS = [['info', 'Info session', 'Info'], ['first_aid', 'First Aid', 'FA'], ['cpr', 'CPR', 'CPR'], ['manual', 'Manual Handling', 'MH']];
/* What a person comes to a renewal and signature day for (Sanny, 30 Dec 2026). Kept in the booking's sections like a part-day booking; 'signature' needs scripts/sql/booking-signature-section.sql.
   No sections on a renewal booking = nobody said (older bookings), never "the whole day". */
const REN_KEYS = ['first_aid', 'cpr', 'manual', 'signature'];
const REN_OPTS = [['cpr', 'CPR only', ['cpr']], ['fa_cpr', 'First Aid + CPR', ['first_aid', 'cpr']], ['manual', 'Manual Handling', ['manual']]];   /* Signature is not a choice any more: signing is part of all three (Sanny, 30 Dec 2026). Older bookings that say it still show it. */
const renText = l => REN_OPTS.concat([['signature', 'Signature']]).filter(o => o[0] === 'cpr' ? l.includes('cpr') && !l.includes('first_aid') : o[0] === 'fa_cpr' ? l.includes('first_aid') : l.includes(o[0])).map(o => o[0] === 'cpr' ? 'CPR' : o[1]).join(', ');
/* the parts of a full class day someone can come for, on its own or together: CPR is issued with First Aid, so First Aid always comes with CPR */
const FULL_OPTS = [['info', 'Info session', ['info']], ['fa_cpr', 'First Aid + CPR', ['first_aid', 'cpr']], ['cpr', 'CPR only', ['cpr']], ['manual', 'Manual Handling', ['manual']]];
const fullOptsFor = day => { const runs = faRunning(day); return runs.length > 1 ? FULL_OPTS.filter(o => o[2].every(k => runs.includes(k))) : []; };
/* Book class: everything starts ticked = the whole day */
const partTicksHtml = day => fullOptsFor(day).length ? '<fieldset class="nx-renwhy"><legend class="nx-lbl">Which parts are they doing? *</legend>' + fullOptsFor(day).map(o => '<label class="nx-check"><input type="checkbox" data-ren="' + o[0] + '"' + (o[0] === 'cpr' ? '' : ' checked') + '> <span>' + o[1] + '</span></label>').join('') + '</fieldset><div class="nx-help">Leave them ticked for the whole day. Untick what they are not doing: their confirmation email lists only what is ticked.</div>' : '';
/* null = the whole day, [] = nothing ticked */
function partTicksRead(root, day) { const l = fullOptsFor(day); if (!l.length) return null; const got = new Set(); $$('[data-ren]', root).forEach(i => { if (i.checked) (l.find(o => o[0] === i.dataset.ren) || [0, 0, []])[2].forEach(k => got.add(k)); }); const runs = faRunning(day); return runs.every(k => got.has(k)) ? null : runs.filter(k => got.has(k)); }
const renNeedMsg = 'Tick what they are coming for.';
const FA_PLANS = {
  std: { info: ['09:00', '11:00'], first_aid: ['11:00', '13:00'], break: ['13:00', '14:00'], cpr: ['14:00', '16:00'], manual: ['16:00', '17:00'] },
  anju: { first_aid: ['09:00', '12:00'], cpr: ['12:00', '14:15'], break: ['13:00', '13:30'], manual: ['14:15', '15:00'], info: ['15:00', '17:00'] }
};
const faDefaultPlan = trainer => /\banju\b/i.test(trainer || '') ? FA_PLANS.anju : FA_PLANS.std;
const faPlan = c => (c && c.schedule && typeof c.schedule === 'object' && !Array.isArray(c.schedule)) ? c.schedule : faDefaultPlan(c && c.trainer);
const faOk = r => Array.isArray(r) && /^\d{1,2}:\d{2}/.test(r[0] || '') && /^\d{1,2}:\d{2}/.test(r[1] || '');
const faMin = t => { const m = /^(\d{1,2}):(\d{2})/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : 0; };
function faClock(t, bare) { const m = faMin(t), h = Math.floor(m / 60), mm = m % 60; return ((h % 12) || 12) + (mm ? ':' + String(mm).padStart(2, '0') : '') + (bare ? '' : (h < 12 ? 'am' : 'pm')); }
function faRange(a, z) { const sameHalf = (faMin(a) < 720) === (faMin(z) < 720); return sameHalf ? faClock(a, true) + '–' + faClock(z) : faClock(a) + '–' + faClock(z); }
function faRunning(c) { const pl = faPlan(c); return FA_SECTIONS.filter(x => faOk(pl[x[0]])).map(x => x[0]); }   /* the sections that run on this day */
function faPlanHtml(c) {
  const pl = faPlan(c);
  const rows = FA_SECTIONS.filter(x => faOk(pl[x[0]])).map(x => ({ label: x[1], r: pl[x[0]], brk: 0 }));
  if (faOk(pl.break)) rows.push({ label: 'Break', r: pl.break, brk: 1 });
  rows.sort((a, b) => faMin(a.r[0]) - faMin(b.r[0]));
  return rows.length ? '<div class="nx-dayplan" aria-label="Plan for the day">' + rows.map(x => '<span' + (x.brk ? ' class="brk"' : '') + '><b>' + faRange(x.r[0], x.r[1]) + '</b> ' + x.label + '</span>').join('') + '</div>' : '';
}
/* Which folded parts of the page are open: the class day filters, the timetable, the booking sort and filter, the flag key. They stay as set while you move around. */
const FA_UI = { days: false, plan: false, list: false, key: false };
const FA_TICK_FIRST = 'Tick one or more bookings first, then press this';
/* Free seats are the seats nobody has booked: seats minus live bookings. A seat number is a separate thing (where the person sits) and does not change the count. */
const faFree = (seats, booked) => Math.max(0, (+seats || 0) - booked);
const faSeatLine = (seats, booked) => '<b>' + booked + '</b> booked · ' + faFree(seats, booked) + ' free';
const faFiltLabel = n => '<span class="fa-lbl"><span class="fa-long">Sort and </span><span class="fa-cap">filter</span>' + (n ? ' (' + n + ')' : '') + '</span>';
const faBookingsText = (shown, total) => shown === total ? total + (total === 1 ? ' booking' : ' bookings') : shown + ' of ' + total + ' bookings';
/* the top row: Filter days, More (Export to Sheets, No Show, Past classes) and the one main button, New class day */
function faHeadActions() {
  const nF = [CF.trainer, CF.from, CF.to].filter(Boolean).length;
  return '<button type="button" class="nx-btn" id="faFilterBtn" aria-expanded="' + FA_UI.days + '" aria-controls="faFilters">' + ico('filter') + '<span>Filter<span class="fa-long"> days</span>' + (nF ? ' (' + nF + ')' : '') + '</span></button>' +
    '<div class="fa-menuwrap"><button type="button" class="nx-btn" id="faMore" aria-haspopup="menu" aria-expanded="false" aria-controls="faMenu">More' + ico('chev') + '</button>' +
    '<div class="nx-menu fa-menu" id="faMenu" role="menu" aria-label="More class actions" hidden>' +
    '<button type="button" role="menuitem" id="faExport"' + lockIf(canFlag(), LOCK.flag) + '>' + lockIco(canFlag(), 'download') + 'Export to Sheets</button>' +
    '<a role="menuitem" id="faNoShow" href="#/leads?view=follow" aria-label="No Show list">' + ico('ban') + 'No Show</a>' +
    '<button type="button" role="menuitem" id="faJump">' + ico('list') + 'Past classes</button></div></div>' +
    '<button type="button" class="nx-btn primary" id="faNew" data-w>' + ico('plus') + 'New class day</button>';
}
/* trainer and date range for the day strip; closed until asked for, and kept open once a filter is changed or when no day matches (so Clear is never hidden) */
function faFilterBar(names, o, filtered) {
  return '<div class="fa-fold" id="faFilters"' + (FA_UI.days ? '' : ' style="display:none"') + '><div class="nx-toolbar fa-filters"><select class="nx-sel sm" id="cfTrainer" aria-label="Trainer">' + o('', CF.trainer, 'All trainers') + names.map(n => o(n, CF.trainer, n)).join('') + '</select>' +
    '<label class="fa-date">From <input class="nx-in sm" type="date" id="cfFrom" value="' + esc(CF.from) + '"></label><label class="fa-date">To <input class="nx-in sm" type="date" id="cfTo" value="' + esc(CF.to) + '"></label>' +
    (filtered ? '<button type="button" class="nx-btn sm" id="cfClear">Clear</button>' : '') +
    '<span class="nx-help fa-range">' + (CF.from || CF.to ? 'Showing class days in this date range.' : 'Showing today and later. Pick a From date to look back.') + '</span></div></div>';
}
function fbRows(live) {
  const q = CB.q.trim().toLowerCase(), qd = q.replace(/\D/g, '');
  const list = live.filter(b => (!CB.type || b.booking_type === CB.type) && (!CB.att || (CB.att === 'attended') === (b.status === 'attended')) &&
    (!q || ctBookingHit(b, q, qd)));
  const nm = (a, c) => (a.name || '').localeCompare(c.name || '', 'en', { sensitivity: 'base' });
  const by = { name: nm, name_desc: (a, c) => nm(c, a), seat: (a, c) => ((a.seat_no || 1e9) - (c.seat_no || 1e9)) || nm(a, c), new: (a, c) => String(c.created_at || '').localeCompare(String(a.created_at || '')) || nm(a, c) };
  return list.sort(by[CB.sort] || nm);
}
/* Flags a person who is booked more than once. Same class day (twice in this class, or in another class that day) = red "Duplicate booking".
   Another upcoming class day = amber "Also booked 2 Dec" linking to that class (it can be right, e.g. CPR one day and First Aid the next, so it is only a heads-up).
   FB_DUP maps a booking id to the ready-made pill; it is rebuilt each time the day is opened. */
let FB_DUP = {};
async function fbDupFlags(cur, books, today) {
  FB_DUP = {};
  if (!cur || cur.class_date < today) return;   /* a class that has passed has nothing left to warn about */
  const live = books.filter(b => !bkOff(b.status) && b.booking_type !== 'agent_group');
  if (!live.length) return;
  /* every booking here is compared by its current details (ctApplyBooking); linked ones follow their record */
  const two = await ctReady();
  const sid = new Set(), em = new Set(), ph = new Set();
  live.forEach(b => { if (b.student_id) sid.add(b.student_id); ctEmails(b).forEach(e => em.add(e)); if (b.phone) ph.add(b.phone); });
  const inEnc = set => inList(Array.from(set).map(v => encodeURIComponent(String(v).replace(/["\\]/g, ''))));   /* a quote or backslash in one address would break the whole filter */
  /* a booking on another day may be linked to a record that holds one of these now, whatever was typed on it: find those records first */
  const rp = [];
  if (em.size) { rp.push('email.in.' + inEnc(em)); if (two) rp.push('email2.in.' + inEnc(em)); }
  if (ph.size) rp.push('phone.in.' + inEnc(ph));
  if (rp.length) (await sel('nex_students', 'select=id&deleted_at=is.null&or=(' + rp.join(',') + ')&limit=300').catch(() => [])).forEach(x => sid.add(x.id));
  const parts = [];
  if (sid.size) parts.push('student_id.in.' + inList(Array.from(sid)));
  if (em.size) parts.push('email.in.' + inEnc(em));
  if (ph.size) parts.push('phone.in.' + inEnc(ph));
  const others = parts.length ? (await sel('nex_class_bookings', 'select=id,session_id,student_id,name,email,phone,status,booking_type' + (two ? ',use_email2' : '') + ',' + ctCols() + ',nex_class_sessions!inner(class_date,kind)&nex_class_sessions.class_date=gte.' + today + '&nex_class_sessions.kind=neq.renewal&session_id=neq.' + cur.id + '&or=(' + parts.join(',') + ')&limit=1000')).map(ctApplyBooking) : [];
  const same = (a, c) => (a.student_id && a.student_id === c.student_id) || ctEmails(a).some(e => ctEmails(c).includes(e)) || (a.phone && cleanPhone(a.phone) === cleanPhone(c.phone));
  live.forEach(b => {
    const twin = live.some(x => x.id !== b.id && same(b, x));
    const mine = others.filter(o => !bkOff(o.status) && o.booking_type !== 'agent_group' && same(b, o));
    const sameDay = mine.filter(o => o.nex_class_sessions.class_date === cur.class_date);
    if (twin || sameDay.length) { FB_DUP[b.id] = '<span class="nx-pill bad" title="This person has more than one booking on this class day. Keep one and cancel the other.">Duplicate booking</span>'; return; }
    const days = new Map(); mine.forEach(o => { if (!days.has(o.session_id)) days.set(o.session_id, o.nex_class_sessions.class_date); });
    if (days.size) FB_DUP[b.id] = Array.from(days.entries()).sort((a, c) => a[1].localeCompare(c[1])).map(([id, d]) => '<a class="nx-pill warn" href="#/firstaid/' + id + '" title="Also booked on another class day. Open that class.">Also booked ' + esc(fmtDay(d).dm) + '</a>').join('');
  });
}
/* Only what is different gets a tag (Sanny, 31 Dec 2026: 33 people had 78 tags). An ordinary student has none. Who booked it stays on its own line.
   Renewal day: what they are here for, or a button that asks. Full class: Class only, for someone who comes without a course (a class visitor, or marked so on their record). */
function bkWhyTag(cur, b) {
  const ask = (k, w, l) => ME.viewOnly || bkOff(b.status) ? '<span class="nx-tag ask">' + w + '</span>' : '<button type="button" class="nx-tag ask" data-' + k + '="' + b.id + '" title="' + esc(l) + '" aria-label="' + esc(l + ': ' + (b.name || '')) + '">' + w + '</button>';
  if (cur.kind === 'renewal') return Array.isArray(b.sections) && b.sections.length ? '<span class="nx-tag part">' + esc(renText(b.sections)) + '</span>' : ask('why', 'Here for: not set', 'Press to say what they are here for');
  return b.booking_type !== 'agent_group' && ((b.nex_students || {}).course_type === 'class_only' || vsIs(ctRec(b))) ? '<span class="nx-tag" title="Comes for the class only, without a course">Class only</span>' : '';
}
/* Confirmation (Sanny, 31 Dec 2026): two tick boxes, Sent and Yes. nex_class_bookings.confirmed: true = they said yes, false = the confirmation was sent, null = neither yet.
   Yes comes after Sent, so ticking Yes ticks Sent too, and clearing Sent clears both. Sent also ticks by itself when the confirmation email went from Yatra (conf_sent), and then it cannot be cleared.
   Any staff member, as with attendance; the database writes who and when. cfOn: the columns are in the database (scripts/sql/class-confirmed-flag.sql). */
const cfOn = b => !!b && 'confirmed' in b;
const cfSent = b => b.confirmed != null || !!b.conf_sent;
const CF_WAS = {};   /* what a booking said before Yes was ticked here, so taking a wrong tick back leaves it as it was */
function cfNext(b, k, on) {
  if (k === 'yes') { if (on) { if (b.confirmed !== true) CF_WAS[b.id] = b.confirmed; return true; } const was = b.id in CF_WAS ? CF_WAS[b.id] : false; delete CF_WAS[b.id]; return was; }
  delete CF_WAS[b.id]; return on ? (b.confirmed === true ? true : false) : null;
}
function cfCell(b) {
  const by = b.confirmed_by ? ', marked by ' + b.confirmed_by + (b.confirmed_at ? ' · ' + fmtDT(b.confirmed_at) : '') : '', ok = !ME.viewOnly, who = b.name || 'This person', yes = b.confirmed === true;
  const box = (k, l, on, tip, fix) => '<label class="nx-cf' + (ok && !fix ? '' : ' is-fixed') + '" title="' + esc(ok ? tip : tip + ' (' + LOCK.vo + ')') + '"><input type="checkbox" data-cf="' + b.id + '" data-k="' + k + '"' + (on ? ' checked' : '') + (ok && !fix ? '' : ' disabled') + ' aria-label="' + esc(who + ': ' + tip) + '">' + l + '</label>';
  return '<div class="nx-cfs" role="group" aria-label="' + esc('Confirmation, ' + who) + '">' +
    box('sent', 'Sent', cfSent(b), b.conf_sent ? 'Confirmation sent: the email went from Yatra' : cfSent(b) ? 'Confirmation sent' + (yes ? '' : by) : 'Tick when the confirmation is sent', !!b.conf_sent) +
    box('yes', 'Yes', yes, yes ? 'Said yes' + by : 'Tick when they say yes') + '</div>';
}
const cfCount = l => { if (!l.length || !cfOn(l[0])) return ''; const y = l.filter(b => b.confirmed === true).length, c = l.filter(b => b.confirmed !== true && cfSent(b)).length; return ' · ' + y + ' yes, ' + c + ' waiting for a reply, ' + (l.length - y - c) + ' not sent'; };
function fbRow(cur, b, i, payBy, showSeats) {
  const off = bkOff(b.status);
  return '<tr class="nx-tr' + (b.conf_sent && !off ? ' nx-conf' : '') + '" data-b="' + b.id + '">' + (showSeats ? '<td class="nx-chk"><input type="checkbox" data-sel="' + b.id + '"' + (FB_SEL.has(b.id) ? ' checked' : '') + ' aria-label="Select ' + esc(b.name) + '"></td>' : '') + '<td class="nx-num">' + (i + 1) + '</td><td class="nx-namecell"><div class="nx-nameline' + (FB_DUP[b.id] || b.rescheduled_from ? ' wrap' : '') + '"><b>' + (b.nex_students ? '<a href="#/students/' + b.nex_students.id + '">' + esc(b.name) + '</a>' : esc(b.name)) + '</b>' + (FB_DUP[b.id] || '') + bkFromTag(b) + (b.booking_type === 'student' || !b.booking_type ? '' : '<span class="nx-tag walk" title="' + esc([b.agent_id ? agentName(b.agent_id) : '', b.created_by ? 'Booked by ' + b.created_by : ''].filter(Boolean).join(' · ')) + '">' + (b.booking_type === 'walk_in' ? 'Walk-in' : 'Agent group') + '</span>') + (bkAgentId(b) && b.booking_type !== 'agent_group' ? (nm => '<span class="nx-tag agent" title="Agent: ' + esc(nm || 'not found') + '">Agent' + (nm ? '<span class="ag-n">: ' + esc(nm) + '</span>' : '') + '</span>')(agentName(bkAgentId(b))) : '') + (cur.kind !== 'renewal' && Array.isArray(b.sections) && b.sections.length ? '<span class="nx-tag part" title="Attends only: ' + esc(FA_SECTIONS.filter(x => b.sections.includes(x[0])).map(x => x[1]).join(', ')) + '">' + esc(FA_SECTIONS.filter(x => b.sections.includes(x[0])).map(x => x[2]).join(' + ')) + '</span>' : '') + bkWhyTag(cur, b) + '</div><span class="nx-sub" title="' + esc([fmtPhone(b.phone), b.email].filter(Boolean).join(' · ')) + '">' + esc([fmtPhone(b.phone), b.email].filter(Boolean).join(' · ') || 'No contact details') + '</span><span class="nx-sub fb-byline">' + esc(bkBookedBy(b)) + '</span></td><td class="fb-bycol"><span>' + esc(b.created_by || 'System (automatic)') + '</span><small>' + esc(b.created_at ? fmtDate(b.created_at) : '') + '</small></td>' +
      '<td class="nx-paytd">' + bookingPayCell(cur, b, payBy[b.student_id], payBy.bad) + '</td>' + (cfOn(b) ? '<td class="nx-cftd">' + cfCell(b) + '</td>' : '') + '<td class="nx-atttd">' + attCell(b) + '</td>' +
      '<td class="nx-flagcell"><div class="nx-flags">' + bookingFlags(cur, b, showSeats && !off) + '</div></td>' +
      (showSeats && cur.kind !== 'renewal' ? '<td class="nx-seatcell">' + (b.seat_no ? '<span class="nx-seatv"><b>Seat ' + b.seat_no + '</b>' + (ME.viewOnly ? '' : '<button type="button" class="nx-seatx" data-unseat="' + b.id + '" title="Take back seat ' + b.seat_no + '" aria-label="' + esc('Take back seat ' + b.seat_no + ' from ' + (b.name || 'this person')) + '">' + ico('x') + '</button>') + '</span>' : (off ? '' : '<button class="nx-btn sm" data-seat="' + b.id + '" title="Give the next free seat">Allocate</button>')) + '</td>' : '') +
      '<td class="nx-actcell"><div class="nx-btnrow">' + (cur.kind !== 'renewal' && !off ? (fl => '<button class="nx-btn sm icon' + (b.conf_sent ? ' nx-sentbtn' : lockCls(fl)) + '" data-conf="' + b.id + '"' + (b.conf_sent ? ' disabled title="Confirmation email already sent"' : ' title="' + lockLabel(fl, 'Email confirmation', LOCK.flag) + '"' + lockIf(fl, LOCK.flag)) + ' aria-label="' + (b.conf_sent ? 'Confirmation email already sent to ' + esc(b.name) : lockLabel(fl, 'Email confirmation to ' + b.name, LOCK.flag)) + '">' + ico('mail') + '</button>')(canFlag()) : '') + '<button class="nx-btn sm" data-edit="' + b.id + '">Edit</button></div></td></tr>';
}
function fbTable(cur, live, payBy, showSeats) {
  const list = fbRows(live);
  if (!list.length) return empty(live.length ? 'Nobody matches' : 'No bookings yet', live.length ? 'Try clearing a filter.' : 'Press Add booking to add the first one.');
  return '<div class="nx-tablewrap"><table class="nx-table tight"><thead><tr>' + (showSeats ? '<th class="nx-chk"><input type="checkbox" id="fbSelAll" aria-label="Select everyone shown"></th>' : '') + '<th class="nx-num" scope="col">#</th><th>Name</th><th class="fb-bycol">Booked by</th><th>Payment</th>' + (cfOn(list[0]) ? '<th>Confirmation</th>' : '') + '<th>Attendance</th><th>Flags</th>' + (showSeats && cur.kind !== 'renewal' ? '<th>Seat</th>' : '')   /* nobody is given a seat on a renewal day (Sanny, 30 Dec 2026) */ + '<th><span class="nx-sr">Actions</span></th></tr></thead><tbody>' +
    list.map((b, i) => fbRow(cur, b, i, payBy, showSeats)).join('') + '</tbody></table></div>';
}

/* A flag set on a booking that had none changes the student's Placement status, and clearing the flag again does not change it back (a blank flag says nothing). So no Undo is offered there:
   an Undo that only cleared the flag would look as if it had worked. To correct it, press the flag again and pick the right one. */
const planNoUndo = (list, v) => !!v && list.some(x => !x.placement_plan);

route(/^\/firstaid(?:\/([0-9a-f-]{36}))?$/, async m => {
  const today = sydToday();
  const back = CF.from || today;   /* a class closes once its date has passed: the day strip starts today unless you ask for earlier dates; older days are also reached with Past classes */
  const [sess0, trs] = await Promise.all([
    sel('nex_class_sessions', 'select=*&kind=neq.renewal&class_date=gte.' + back + (CF.to ? '&class_date=lte.' + CF.to : '') + (CF.trainer ? '&trainer=eq.' + encodeURIComponent(CF.trainer) : '') + '&order=class_date.asc,kind.asc&limit=' + (CF.from || CF.to ? 200 : 60)),
    sel('nex_trainers', 'select=*&order=name').catch(() => REF.trainers || []),
    psReady(), vsReady(),   /* the course type and Class visitor are on each row */
  ]);
  let sessions = sess0; REF.trainers = trs;
  const trainerNames = Array.from(new Set(trs.filter(t => t.active).map(t => t.name))).sort((a, c) => a.localeCompare(c, 'en', { sensitivity: 'base' }));
  let want = m[1];
  if (want && !sessions.find(s => s.id === want)) { const one = await sel('nex_class_sessions', 'select=*&id=eq.' + want); if (one[0]) sessions = [one[0]].concat(sessions).sort((a, b) => a.class_date.localeCompare(b.class_date)); }
  const cur = sessions.find(s => s.id === want) || sessions.find(s => s.class_date >= today) || sessions[sessions.length - 1] || null;
  const cnt = {};
  if (sessions.length) { const rows = await selAll('nex_class_bookings', 'select=session_id,status&session_id=in.' + inList(sessions.map(s => s.id))); rows.forEach(b => { if (!bkOff(b.status)) cnt[b.session_id] = (cnt[b.session_id] || 0) + 1; }); }
  let books = [];
  await ctReady();
  if (cur) books = await bkFromDays((await sel('nex_class_bookings', 'select=*,' + fbCols() + '&session_id=eq.' + cur.id + '&order=created_at.asc')).map(ctApplyBooking));
  await fbDupFlags(cur, books, today).catch(() => { FB_DUP = {}; });
  const o = (v, cur, l) => '<option value="' + esc(v) + '"' + (cur === v ? ' selected' : '') + '>' + esc(l) + '</option>';
  const filtered = !!(CF.trainer || CF.from || CF.to);
  if (!cur && filtered) FA_UI.days = true;
  const head = pageHead('aid', 'First Aid and CPR', 'Class', faHeadActions());
  const bar = faFilterBar(trainerNames, o, filtered);
  afterRender(() => { vsSegBind(); bindFirstAid(cur, books, { payBy, live, payBad }); });
  if (!cur) return head + '<div class="nx-card fa-top">' + bar + (filtered ? empty('No class days match', 'Try clearing a filter or widening the dates.') : empty('No classes scheduled', 'Add the next class day to start taking bookings.')) + '</div>';
  var live = books.filter(b => !bkOff(b.status));
  /* the booking and the payment are separate things: a booking is confirmed whether or not anything is paid, and each payment has its own status */
  /* a booking whose confirmation email has been sent shows green (table nex_class_confirm_mail, status sent) */
  { const cm = live.length ? await sel('nex_class_confirm_mail', 'select=booking_id&status=eq.sent&booking_id=in.' + inList(live.map(b => b.id))).catch(() => []) : [], cs = new Set(cm.map(x => x.booking_id)); books.forEach(b => { b.conf_sent = cs.has(b.id); }); }
  var payBy = {}; const sids = live.map(b => b.student_id).filter(Boolean);
  var payBad = false;   /* the payments could not be read: every row says so, because an empty list would read as Not paid */
  if (sids.length) { try { (await sel('nex_payments', 'select=' + PAY_FA_COLS() + '&student_id=in.' + inList(sids))).forEach(p => (payBy[p.student_id] = payBy[p.student_id] || []).push(p)); if (VS.ready) await vsLoadLines(live); } catch (e) { payBad = true; } }
  const vsN = await vsCount();
  const offs = books.filter(b => bkOff(b.status));
  /* a renewal day belongs to the class on the same date: the full class links to it with one small button, and the renewal day links back */
  let renBtn = '';
  {
    const isRen = cur.kind === 'renewal';
    const pair = await sel('nex_class_sessions', 'select=id,class_date,kind,seats&class_date=eq.' + cur.class_date + '&kind=' + (isRen ? 'neq.renewal' : 'eq.renewal') + '&order=created_at.asc&limit=1').catch(() => []);
    if (isRen) renBtn = pair[0] ? '<a class="nx-btn sm fa-ren" href="#/firstaid/' + pair[0].id + '">' + ico('back') + 'Back to the full class</a>' : '';
    else if (pair[0]) {
      const rb = await selAll('nex_class_bookings', 'select=status&session_id=eq.' + pair[0].id).catch(() => []), rn = rb.filter(x => !bkOff(x.status)).length;
      renBtn = '<a class="nx-btn quiet sm fa-ren" href="#/firstaid/' + pair[0].id + '" title="Open the renewal day" aria-label="Open the renewal day, ' + rn + ' of ' + pair[0].seats + ' booked">Renewal day (' + rn + ' of ' + pair[0].seats + ')</a>';
    } else renBtn = '<button type="button" class="nx-btn quiet sm fa-ren' + lockCls(canFlag()) + '" id="faAddRen"' + lockIf(canFlag(), LOCK.flag) + '>' + lockIco(canFlag(), 'plus') + 'Add renewal day</button>';
  }
  const d = fmtDay(cur.class_date);
  const isRenDay = cur.kind === 'renewal';
  const closed = cur.class_date < today;   /* the database refuses new bookings into a class that has passed (admins can still add) */
  const showSeats = canFlag();   /* the seat numbers are where people sit on the day: only the Evershine team (and admins) see them */
  const walk = live.filter(b => b.booking_type !== 'student').length;
  const planBox = isRenDay ? '' : faPlanHtml(cur);
  const chips = sessions.filter(s => s.kind !== 'renewal').map(s => { const dd = fmtDay(s.class_date), n = cnt[s.id] || 0; return '<button type="button" class="nx-day" data-id="' + s.id + '" aria-pressed="' + (s.id === cur.id) + '" aria-label="' + dd.wd + ' ' + dd.dm + ', ' + n + ' of ' + s.seats + ' booked"><b>' + dd.wd + ' ' + dd.dm + '</b><span>' + n + ' / ' + s.seats + '</span></button>'; }).join('');
  const nB = (CB.sort !== 'name' ? 1 : 0) + (CB.type ? 1 : 0) + (CB.att ? 1 : 0);
  const hid = on => on ? '' : ' style="display:none"';
  const allSent = live.every(b => b.conf_sent), canAddBk = !closed || !!ME.admin;
  const massAttr = canFlag() ? ' aria-disabled="true" data-lock="' + FA_TICK_FIRST + '"' : lockIf(false, LOCK.flag);
  payBy.bad = payBad;
  return (m[1] ? backBar('#/firstaid') : '') + head + vsSeg('days', vsN) +
    '<div class="nx-card fa-top">' + bar +
    '<div class="fa-daysrow"><div class="nx-days" id="faDays">' + chips + '</div></div>' +
    '<div class="fa-sum"><h2 class="fa-sum-t">' + (isRenDay ? 'Renewal day · ' : '') + d.wd + ' ' + d.dm + (cur.trainer ? '<span class="nx-muted"> · ' + esc(cur.trainer) + '</span>' : '') + '</h2>' +
    '<span class="nx-muted fa-sum-n" title="' + cur.seats + ' seats in this class">' + faSeatLine(cur.seats, live.length) + (walk ? ' · ' + walk + ' walk-in or agent' : '') + (cur.start_time ? ' · ' + esc(cur.start_time) + (cur.end_time ? '–' + esc(cur.end_time) : '') : '') + '</span>' +
    '<span class="nx-btnrow fa-sum-act">' + (planBox ? '<button type="button" class="nx-btn quiet sm" id="faPlanBtn" aria-expanded="' + FA_UI.plan + '" aria-controls="faPlan">Timetable' + ico('chev') + '</button>' : '') + renBtn + '<button type="button" class="nx-btn sm" id="faEdit">' + ico('edit') + 'Edit class</button></span></div>' +
    (planBox ? '<div class="fa-fold" id="faPlan"' + hid(FA_UI.plan) + '><div class="fa-planrow">' + planBox + '</div></div>' : '') +
    (live.length > cur.seats ? '<div class="nx-warnbox fa-warn">This class has more bookings than seats. Move some people to another day.</div>' : '') +
    '</div>' +
    '<div class="nx-card" id="faBook"><div class="nx-card-h"><div class="fa-bh"><h3>Bookings</h3>' + (live.length ? '<span class="nx-muted" id="fbCount"></span>' : '') + '</div><div class="nx-btnrow">' +
    (!isRenDay && live.length ? '<button type="button" class="nx-btn sm' + (allSent ? ' nx-sentbtn' : lockCls(canFlag())) + '" id="faMail"' + (allSent ? ' disabled title="Every booking has had its confirmation email"' : lockIf(canFlag(), LOCK.flag)) + '>' + lockIco(canFlag() || allSent, 'mail') + 'Email confirmations</button>' : '') +
    (live.length ? '<button type="button" class="nx-btn sm" id="faMass"' + massAttr + '>' + (canFlag() ? '' : lockIco(false)) + 'Mass flag setter</button>' : '') +
    (closed && !ME.admin ? '<span class="nx-pill">Closed</span>' : '') + '<button type="button" class="nx-btn primary sm' + lockCls(canAddBk) + '" id="faAdd" data-w' + lockIf(canAddBk, 'This class has passed. Admins only.') + '>' + lockIco(canAddBk, 'plus') + 'Add booking</button></div></div>' +
    (closed ? '<div class="nx-card-b nx-muted fa-closed">This class has passed, so it is closed. Attendance and notes can still be updated' + (ME.admin ? '; as an admin you can still add a booking.' : '.') + '</div>' : '') +
    (live.length ? '<div class="nx-toolbar fa-btool"><input class="nx-in sm" id="fbQ" aria-label="Search bookings" placeholder="Search name, phone or email" value="' + esc(CB.q) + '">' +
      '<button type="button" class="nx-btn sm" id="fbFiltBtn" aria-expanded="' + FA_UI.list + '" aria-controls="fbFilters">' + ico('filter') + faFiltLabel(nB) + '</button>' +
      '<button type="button" class="nx-btn sm icon" id="fbKeyBtn" aria-expanded="' + FA_UI.key + '" aria-controls="fbKey" aria-label="What the flags and colours mean" title="What the flags and colours mean">' + ico('help') + '</button></div>' +
      '<div class="fa-fold" id="fbFilters"' + hid(FA_UI.list) + '><div class="nx-toolbar fa-btool2"><select class="nx-sel sm" id="fbSort" aria-label="Sort bookings">' + FB_SORTS.filter(x => !isRenDay || x[0] !== 'seat' || CB.sort === 'seat').map(([k, l]) => o(k, CB.sort, l)).join('') + '</select><select class="nx-sel sm" id="fbType" aria-label="Booking type">' + o('', CB.type, 'All booking types') + FB_TYPES.map(([k, l]) => o(k, CB.type, l)).join('') + '</select><select class="nx-sel sm" id="fbAtt" aria-label="Attendance">' + o('', CB.att, 'Any attendance') + o('attended', CB.att, 'Attended') + o('open', CB.att, 'Not marked attended') + '</select></div></div>' +
      '<div class="fa-fold" id="fbKey"' + hid(FA_UI.key) + '><div class="nx-legend nx-flaglegend">' + (cfOn(live[0]) ? '<span>Confirmation: tick Sent when it is sent, Yes when they say yes</span>' : '') + '<span>Quiz sent <b class="f-blue">Yes</b><b class="f-red">No</b></span>' + (!isRenDay ? '<span>Placement plan <b class="f-grey">Not set</b><b class="f-blue">Yes</b><b class="f-red">No</b><b class="f-brown">Done</b></span>' : '') + (canFlag() ? '<span class="nx-muted">Press a flag to change it.</span>' : '') + '<span class="nx-confkey"><i></i>Green row: confirmation email sent</span></div></div>' : '') +
    '<div id="fbRows">' + fbTable(cur, live, payBy, showSeats) + '</div></div>' +
    (offs.length ? '<div class="nx-card"><div class="nx-card-b" style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap"><span class="nx-muted"><b>' + offs.length + '</b> no show, cancelled or rescheduled on this day. They are not counted in the seats and now live in Leads, under No Show.</span><a class="nx-btn sm nx-touch44" href="#/leads?view=follow" aria-label="Open No Show list">Open No Show</a></div></div>' : '');
});

/* the course a payment taken on the class day belongs to: the one the student enrolled in most recently (Sanny, 22 Dec 2026). Removed enrolments do not count; one with no date comes last. */
async function newestEnrolment(sid) {
  return (await sel('nex_enrolments', 'select=id,student_id,qualification_id,stage,enrolled_on&student_id=eq.' + sid + '&deleted_at=is.null&order=enrolled_on.desc.nullslast,created_at.desc&limit=1'))[0] || null;
}
/* the + button on a booking: the form says which course the payment goes to. If the courses cannot be read, nothing opens, so a payment is never saved without its course by accident. */
async function bookingPay(cur, x, btn, after) {
  if (btn.disabled) return; btn.disabled = true;
  try {
    const s = x.nex_students || {}, e = await newestEnrolment(x.student_id);
    paymentForm({ student: { id: x.student_id, first_name: s.first_name || x.name, last_name: s.last_name || '' }, enrolment: e, showCourse: true, what: vsBookingChoices(cur, x, e), after });
  } catch (e) { showError(e); } finally { btn.disabled = false; }
}
/* the payment next to a booking: what is confirmed, what still waits for Accounts, and a button to enter a payment (cash or bank transfer for the Evershine team) */
function bookingPayCell(cur, b, list, bad) {
  list = list || [];
  const ok = sumPaid(list), pend = sumPending(list);
  let h = bad ? '<span class="nx-pill warn" title="The payments could not be loaded. Refresh the page.">Payments not loaded</span>' : ok ? '<span class="nx-pill ok">Paid ' + money(ok) + '</span>' : (pend ? '' : '<span class="nx-muted">No payment yet</span>');
  if (pend) h += '<span class="nx-pill warn" title="Waiting for verification">' + money(pend) + ' pending</span>';
  let under = ''; if (VS.ready && !bad) [h, under] = vsPayPills(cur, b, list);
  return '<div class="nx-paycell"><div class="nx-paytop">' + h + (b.student_id && canCash() ? '<button class="nx-btn sm icon" data-pay="' + b.id + '" title="Add a payment" aria-label="Add a payment for ' + esc(b.name) + '">' + ico('plus') + '</button>' : '') + '</div>' + under + '</div>';
}
function attCell(b) {
  if (b.status === 'attended') return '<div class="nx-stack-cell"><div class="nx-att-top"><span class="nx-pill ok">Attended</span>' + bkUndoBtn(b) + '</div><span class="nx-att-by">' + esc(b.attendance_by || '') + (b.attendance_at ? ' · ' + esc(fmtDT(b.attendance_at)) : '') + '</span></div>';
  return '<div class="nx-att-cell">' + (b.status === 'booked' || !b.status ? '' : pill('booking', b.status)) + '<select class="nx-sel sm" data-att="' + b.id + '" aria-label="Mark attendance for ' + esc(b.name) + '"><option value="">Mark attendance</option><option value="attended">Attended</option><option value="no_show">No show</option><option value="cancelled">Cancelled</option><option value="rescheduled">Rescheduled</option></select></div>';
}

/* the "More" menu in the top row: a few quiet actions behind one button. Opens on press (nothing needs hover), arrow keys move, Escape closes and puts focus back. */
let FA_MENU_OUT = false;
function faMenuBind() {
  const b = $('#faMore'), m = $('#faMenu'); if (!b || !m) return;
  const items = () => $$('[role="menuitem"]', m);
  /* keep the menu on screen: it hangs from the right of the button, so on a phone it can run off the left edge; shift it back in (measured from the button, not the menu, so the pop-in animation cannot skew it) */
  const fit = () => { m.style.right = ''; const z = bodyZoom(), r0 = b.parentElement.getBoundingClientRect(), w = { right: r0.right / z }, mw = m.offsetWidth, vw = document.documentElement.clientWidth / z; let sh = 0; if (w.right - mw < 8) sh = (w.right - mw) - 8; if (w.right + sh > vw - 8) sh -= (w.right + sh) - (vw - 8); if (sh) m.style.right = sh + 'px'; };
  const close = back => { if (m.hidden) return; m.hidden = true; b.setAttribute('aria-expanded', 'false'); if (back) b.focus(); };
  const open = last => { m.hidden = false; b.setAttribute('aria-expanded', 'true'); fit(); const it = items(); if (it.length) it[last ? it.length - 1 : 0].focus({ preventScroll: true }); };
  b.onclick = () => { if (m.hidden) open(); else close(true); };
  b.onkeydown = e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (m.hidden) open(e.key === 'ArrowUp'); } };
  m.onkeydown = e => {
    const it = items(), i = it.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); it[(i + 1) % it.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); it[(i - 1 + it.length) % it.length].focus(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
    else if (e.key === 'Tab') close();
  };
  m.onclick = e => { const it = e.target.closest('[role="menuitem"]'); if (it && it.getAttribute('aria-disabled') !== 'true') close(); };
  if (!FA_MENU_OUT) { FA_MENU_OUT = true; document.addEventListener('pointerdown', e => { const mm = document.getElementById('faMenu'), bb = document.getElementById('faMore'); if (mm && !mm.hidden && !mm.contains(e.target) && !(bb && bb.contains(e.target))) { mm.hidden = true; if (bb) bb.setAttribute('aria-expanded', 'false'); } }); }
}

function bindFirstAid(cur, books, ctx) {
  ctx = ctx || {};
  /* which class days are shown */
  [['cfTrainer', 'trainer'], ['cfFrom', 'from'], ['cfTo', 'to']].forEach(([id, k]) => { const el = $('#' + id); if (el) el.onchange = () => { CF[k] = el.value; FA_UI.days = true; render(); }; });
  if ($('#cfClear')) $('#cfClear').onclick = () => { Object.assign(CF, { trainer: '', from: '', to: '' }); render(); };
  /* the folded parts open and close with a measured height change (boxToggle in pl-motion.js); without it they simply show or hide */
  const fold = (btn, box, key) => {
    const b = $('#' + btn), x = $('#' + box); if (!b || !x) return;
    b.onclick = () => { const on = !FA_UI[key]; FA_UI[key] = on; b.setAttribute('aria-expanded', on); if (typeof boxToggle === 'function') boxToggle(x, on); else x.style.display = on ? '' : 'none'; };
  };
  fold('faFilterBtn', 'faFilters', 'days'); fold('faPlanBtn', 'faPlan', 'plan'); fold('fbFiltBtn', 'fbFilters', 'list'); fold('fbKeyBtn', 'fbKey', 'key');
  faMenuBind();
  if ($('#faNew')) $('#faNew').onclick = () => classForm(null);
  if ($('#faExport')) $('#faExport').onclick = () => { if (canFlag()) exportDay(cur); };
  if ($('#faJump')) $('#faJump').onclick = () => pastClasses();
  if (!cur) return;
  $$('#faDays .nx-day').forEach(b => b.onclick = () => go('#/firstaid/' + b.dataset.id));
  /* on a phone the strip scrolls sideways: bring the open day into view. The new page is still hidden while this runs, so wait until it is laid out */
  { const days = $('#faDays'), on = days && $('.nx-day[aria-pressed="true"]', days); let tries = 0;
    const fix = () => { if (!days.isConnected) return; if (!days.offsetParent && tries++ < 30) return requestAnimationFrame(fix); days.scrollLeft = Math.max(0, on.offsetLeft - 12); };
    if (on) requestAnimationFrame(fix); }
  $('#faEdit').onclick = () => classForm(cur);
  if ($('#faAddRen')) $('#faAddRen').onclick = async e => { if (!canFlag()) return; const btn = e.currentTarget; btn.disabled = true; try { await ensureRenewal(cur.class_date); toast('Renewal day added'); render(); } catch (err) { toast(err.message || 'Could not add the renewal day', true); btn.disabled = false; } };
  if ($('#faAdd')) $('#faAdd').onclick = () => { if (cur.class_date < sydToday() && !ME.admin) return; bookingForm(cur, null, books); };
  const fm = $('#faMail'); if (fm) fm.onclick = () => confirmEmail(cur, books);
  const by = id => books.find(x => x.id === id);
  if (FB_SEL_SID !== cur.id) { FB_SEL.clear(); FB_SEL_SID = cur.id; }
  (ctx.live || []).length || FB_SEL.clear();
  [...FB_SEL].forEach(id => { if (!(ctx.live || []).some(x => x.id === id)) FB_SEL.delete(id); });   /* someone marked no show is no longer on the list */
  /* One row changes at a time (Attended, Undo, a flag, a seat, a payment): redraw just that row, in place, so the page does not reload and nothing moves. */
  const patchRow = async (id, noFetch) => {
    const x = by(id), box = $('#fbRows'); if (!x || !box) return render();
    if (!noFetch) { try { const r = await sel('nex_class_bookings', 'select=*,' + fbCols() + '&id=eq.' + id); if (!r[0]) return render(); Object.assign(x, ctApplyBooking(r[0])); } catch (e) { return render(); } }
    const i = fbRows(ctx.live || []).findIndex(y => y.id === id), tr = $('tr[data-b="' + id + '"]', box);
    if (i < 0 || !tr) return redraw();
    const tb = document.createElement('tbody'); tb.innerHTML = fbRow(cur, x, i, ctx.payBy || {}, canFlag());
    tr.replaceWith(tb.firstElementChild); bindRows();
  };
  /* after a payment is saved: reload that student's payments only, then redraw their row */
  const payDone = async x => {
    try { const r = await sel('nex_payments', 'select=' + PAY_FA_COLS() + '&student_id=eq.' + x.student_id); if (ctx.payBy) ctx.payBy[x.student_id] = r; } catch (e) { return render(); }
    patchRow(x.id, true);
  };
  /* flags: press QS or PP in the list. It always asks first, so a stray click changes nothing. */
  const setFlags = async (list, patch) => {
    await upd('nex_class_bookings', 'id=in.' + inList(list.map(x => x.id)), patch);
    list.forEach(x => Object.assign(x, patch));
    if (list.length === 1) patchRow(list[0].id, true); else redraw();
  };
  const planModal = x => {
    const cur_ = x.placement_plan || '';
    const radio = (v, l, h) => '<label><input type="radio" name="ppv" value="' + v + '"' + (v === cur_ ? ' checked' : '') + '><span><b>' + l + '</b><small>' + h + '</small></span></label>';
    openModal({ title: 'Placement plan: ' + esc(x.name), noFocus: true,
      body: '<div class="nx-radios" role="radiogroup" aria-label="Placement plan">' + radio('yes', 'Yes', 'Going ahead with placement.') + radio('done', 'Done', 'Placement sorted.') + radio('no', 'No', 'Not doing placement.') + radio('', 'Not set', 'Clear the flag. The student’s Placement status stays as it is.') + '</div>',
      buttons: [{ label: 'Cancel', close: true }, { label: 'Save', primary: true, run: async mm => {
        const v = ($('input[name=ppv]:checked', mm.el) || {}).value || '';
        if (v === cur_) return;
        const fixed = planNoUndo([x], v);
        await setFlags([x], { placement_plan: v || null });
        toast('Placement plan saved' + (fixed ? '. To change it, press the flag again' : ''), false, fixed ? false : () => setFlags([x], { placement_plan: cur_ || null }));
      } }] });
  };
  const flagClick = async (x, key) => {
    if (key === 'quiz_sent') {
      const on = !x.quiz_sent;
      if (!(await confirmBox('Quiz sent', (on ? 'Mark the quiz as sent for ' : 'Clear "quiz sent" for ') + (x.name || 'this booking') + '?', on ? 'Yes, mark it sent' : 'Yes, clear it'))) return;
      try { await setFlags([x], { quiz_sent: on }); toast(on ? 'Marked quiz sent' : 'Quiz sent cleared', false, () => setFlags([x], { quiz_sent: !on })); } catch (e) { toast(e.message, true); }
    } else if (key === 'signature_done') {   /* one press, with Undo */
      if (!canFlag()) return; const on = !x.signature_done;
      try { await setFlags([x], { signature_done: on }); toast(on ? 'Signature done: ' + (x.name || '') : 'Signature cleared', false, () => setFlags([x], { signature_done: !on })); } catch (e) { showError(e); }
    } else if (key === 'placement_plan') planModal(x);
  };
  /* Allocate seat: the lowest free seat on this class day */
  const allocSeat = async x => {
    for (let t = 0; t < 4; t++) {
      let taken;
      try { taken = new Set((await sel('nex_class_bookings', 'select=seat_no&session_id=eq.' + cur.id + '&seat_no=not.is.null&limit=1000')).map(r => r.seat_no)); } catch (e) { return toast(e.message, true); }
      let n = 1; while (taken.has(n) && n <= cur.seats) n++;
      if (n > cur.seats) return toast('No seats left on this class day', true);
      try { await upd('nex_class_bookings', 'id=eq.' + x.id, { seat_no: n }); x.seat_no = n; toast('Seat ' + n + ' allocated to ' + (x.name || 'booking')); return patchRow(x.id, true); }
      catch (e) { if (!/duplicate|unique/i.test(e.message)) return toast(e.message, true); }   /* somebody took that seat a moment ago: try the next one */
    }
    toast('Yatra could not allocate a seat. Try again.', true);
  };
  /* Take back a seat (Sanny, 2 Jan 2027): the person stays booked, the seat is free for someone else. Only if it is still the seat shown here. Undo gives the same seat back when nobody has taken it. */
  const freeSeat = async x => {
    const n = x.seat_no, gone = e => /did not change anything/i.test(e.message); if (!n) return;
    try {
      await upd('nex_class_bookings', 'id=eq.' + x.id + '&seat_no=eq.' + n, { seat_no: null }); x.seat_no = null;
      toast('Seat ' + n + ' taken back from ' + (x.name || 'booking') + '. They are still booked.', false, async () => {
        try { await upd('nex_class_bookings', 'id=eq.' + x.id + '&seat_no=is.null', { seat_no: n }); x.seat_no = n; }
        catch (e) { await patchRow(x.id, true); throw /duplicate|unique/i.test(e.message) ? new Error('Seat ' + n + ' has been given to someone else. Press Allocate for the next free one.') : gone(e) ? new Error('The seat was changed again after you took it back.') : e; }
        await patchRow(x.id, true);
      });
    } catch (e) { await patchRow(x.id, true); return showError(gone(e) ? new Error('Someone else has just changed this seat. The list now shows what it is.') : e, 'The seat was not taken back'); }
    await patchRow(x.id, true); const f = $('[data-seat="' + x.id + '"]'); if (f && (!document.activeElement || document.activeElement === document.body)) f.focus({ preventScroll: true });
  };
  /* Mass flag setter: tick bookings, then set a flag on all of them at once */
  const massBtn = () => {
    const bt = $('#faMass'); if (!bt || !canFlag()) return;   /* others see it locked for a different reason (set when the page is drawn) */
    const n = FB_SEL.size; bt.textContent = n ? 'Mass flag setter (' + n + ')' : 'Mass flag setter';
    if (n) { bt.removeAttribute('aria-disabled'); delete bt.dataset.lock; } else { bt.setAttribute('aria-disabled', 'true'); bt.dataset.lock = FA_TICK_FIRST; }   /* stays focusable; pressing it says why it is off */
  };
  const massModal = () => {
    if (!canFlag()) return;
    const picked = (ctx.live || []).filter(x => FB_SEL.has(x.id)); if (!picked.length) return;
    const sl = (id, label, opts) => '<div style="margin-bottom:12px"><label class="nx-lbl" for="' + id + '">' + label + '</label><select class="nx-sel" id="' + id + '">' + opts.map(([v, l]) => '<option value="' + v + '">' + l + '</option>').join('') + '</select></div>';
    openModal({ title: 'Mass flag setter', noFocus: true,
      body: '<p style="margin:0 0 12px">These flags will change on <b>' + picked.length + ' booking' + (picked.length === 1 ? '' : 's') + '</b>. Anything left on "No change" stays as it is.</p>' +
        sl('mfQs', 'Quiz sent (QS)', [['', 'No change'], ['on', 'Mark as sent'], ['off', 'Clear']]) +
        (cur.kind !== 'renewal' ? sl('mfPp', 'Placement plan (PP)', [['', 'No change'], ['yes', 'Yes'], ['done', 'Done'], ['no', 'No'], ['clear', 'Not set']]) : sl('mfSg', 'Signature done', [['', 'No change'], ['on', 'Mark as done'], ['off', 'Clear']])),
      buttons: [{ label: 'Cancel', close: true }, { label: 'Apply to ' + picked.length, primary: true, run: async mm => {
        const patch = {}, q = ($('#mfQs', mm.el) || {}).value, pp = ($('#mfPp', mm.el) || {}).value, sg = ($('#mfSg', mm.el) || {}).value;
        if (q) patch.quiz_sent = q === 'on'; if (pp) patch.placement_plan = pp === 'clear' ? null : pp; if (sg) patch.signature_done = sg === 'on';
        if (!Object.keys(patch).length) throw new Error('Choose a flag to change, or press Cancel.');
        const fixed = planNoUndo(picked, patch.placement_plan);
        await setFlags(picked, patch); toast('Flags updated on ' + picked.length + ' booking' + (picked.length === 1 ? '' : 's'), false, fixed ? false : undefined);
      } }] });
  };
  const fbRoles = () => { const t = $('#fbRows table'); if (!t) return; t.setAttribute('role', 'table'); $$('thead,tbody', t).forEach(x => x.setAttribute('role', 'rowgroup')); $$('tr', t).forEach(x => x.setAttribute('role', 'row')); $$('th', t).forEach(x => x.setAttribute('role', 'columnheader')); $$('td', t).forEach(x => x.setAttribute('role', 'cell')); };   /* the phone layout turns the table into blocks, which drops its meaning for screen readers; say it again */
  const bindRows = () => {
    fbRoles();
    const box = $('#fbRows'); if (!box) return;
    $$('[data-pay]', box).forEach(b => b.onclick = e => { e.stopPropagation(); const x = by(b.dataset.pay); if (x && x.student_id) bookingPay(cur, x, b, () => payDone(x)); });
    $$('[data-edit]', box).forEach(b => b.onclick = e => { e.stopPropagation(); bookingForm(cur, by(b.dataset.edit), books); });
    $$('[data-conf]', box).forEach(b => b.onclick = e => { e.stopPropagation(); const x = by(b.dataset.conf); if (x) confirmEmail(cur, books, x); });
    $$('[data-att]', box).forEach(sl => { sl.onclick = e => e.stopPropagation(); sl.onchange = e => { e.stopPropagation(); const x = by(sl.dataset.att), v = sl.value; sl.value = ''; if (!x || !v) return; if (v === 'attended') bkAttended(x, () => patchRow(x.id)); else attendanceModal(x, v); }; });
    $$('[data-cf]', box).forEach(b => { b.closest('label').onclick = e => e.stopPropagation(); b.onchange = async () => {
      const x = by(b.dataset.cf), k = b.dataset.k; if (!x || ME.viewOnly) { b.checked = !b.checked; return; } const to = cfNext(x, k, b.checked);
      $$('[data-cf="' + x.id + '"]', box).forEach(y => { y.disabled = true; });
      try { await upd('nex_class_bookings', 'id=eq.' + x.id, { confirmed: to }); } catch (err) { showError(err, 'Not saved'); }
      await patchRow(x.id); cfNote(); const f = $('[data-cf="' + x.id + '"][data-k="' + k + '"]'); if (f && (!document.activeElement || document.activeElement === document.body)) f.focus({ preventScroll: true });   /* only if they have not gone on to something else: the next key they type must never press it again */
    }; });
    $$('[data-ud]', box).forEach(b => b.onclick = e => { e.stopPropagation(); bkUndo(by(b.dataset.ud), () => patchRow(b.dataset.ud)); });
    $$('[data-flag]', box).forEach(b => b.onclick = e => { e.stopPropagation(); const x = by(b.dataset.fb); if (x) flagClick(x, b.dataset.flag); });
    $$('[data-why]', box).forEach(b => b.onclick = e => { e.stopPropagation(); const x = by(b.dataset.why); if (x) renWhyModal(x, () => patchRow(x.id)); });
    $$('[data-seat]', box).forEach(b => b.onclick = e => { e.stopPropagation(); const x = by(b.dataset.seat); if (x) { b.disabled = true; allocSeat(x).then(() => { if (b.isConnected) b.disabled = false; }); } });
    $$('[data-unseat]', box).forEach(b => b.onclick = e => { e.stopPropagation(); const x = by(b.dataset.unseat); if (x) { b.disabled = true; freeSeat(x).finally(() => { if (b.isConnected) b.disabled = false; }); } });
    $$('[data-sel]', box).forEach(c => c.onchange = () => { if (c.checked) FB_SEL.add(c.dataset.sel); else FB_SEL.delete(c.dataset.sel); selAllState(); massBtn(); });
    const all = $('#fbSelAll'); if (all) all.onchange = () => { const shown = fbRows(ctx.live || []).map(x => x.id), some = shown.some(id => FB_SEL.has(id)) && !shown.every(id => FB_SEL.has(id));   /* a dash (some ticked): the next press clears them, it does not tick everyone */
      shown.forEach(id => all.checked && !some ? FB_SEL.add(id) : FB_SEL.delete(id)); $$('[data-sel]', box).forEach(c => c.checked = FB_SEL.has(c.dataset.sel)); selAllState(); massBtn(); };
    selAllState(); massBtn();
  };
  const cfNote = () => { const l = ctx.live || [], c = $('#fbCount'); if (c) c.textContent = faBookingsText(fbRows(l).length, l.length) + cfCount(l); };
  const selAllState = () => { const all = $('#fbSelAll'); if (!all) return; const shown = fbRows(ctx.live || []); all.checked = !!shown.length && shown.every(x => FB_SEL.has(x.id)); all.indeterminate = !all.checked && shown.some(x => FB_SEL.has(x.id)); };
  if ($('#faMass')) $('#faMass').onclick = massModal;
  /* the booking list: search, sort and filter in place (nothing is fetched again, so nothing jumps) */
  const live = ctx.live || [], payBy = ctx.payBy || {}, showSeats = canFlag();
  const redraw = () => {
    const box = $('#fbRows'); if (!box) return;
    box.innerHTML = fbTable(cur, live, payBy, showSeats); bindRows();
    const n = fbRows(live).length, c = $('#fbCount'); if (c) c.textContent = faBookingsText(n, live.length) + cfCount(live);
  };
  [['fbQ', 'q', 'input'], ['fbSort', 'sort'], ['fbType', 'type'], ['fbAtt', 'att']].forEach(([id, k, ev]) => { const el = $('#' + id); if (el) el.addEventListener(ev || 'change', () => { CB[k] = el.value; redraw(); const fb = $('#fbFiltBtn .fa-lbl'), nB = (CB.sort !== 'name' ? 1 : 0) + (CB.type ? 1 : 0) + (CB.att ? 1 : 0); if (fb) fb.outerHTML = faFiltLabel(nB); }); });
  redraw();
}

/* ---------- Export to Sheets: one class day, with the trainer's name on every row, for working out trainer pay ---------- */
function csvCell(v) {
  v = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(v)) v = "'" + v;   /* a spreadsheet would run text that starts like a formula */
  return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
}
function exportDay(cur) {
  formModal('Export a class day to Sheets', [{ k: 'd', label: 'Class day', type: 'date', value: cur ? cur.class_date : sydToday(), required: true, full: true,
    help: 'Every booking on that day (including no shows and cancellations, marked as such) with the class type and the trainer. Opens in Google Sheets or Excel. Pick any past day to build the pay history.' }], async v => {
    const sess = await sel('nex_class_sessions', 'select=*&class_date=eq.' + v.d + '&order=kind.asc');
    if (!sess.length) throw fieldError('d', 'There is no class on that day.');
    await ctReady();
    const rows = (await selAll('nex_class_bookings', 'select=*,' + fbCols() + '&session_id=in.' + inList(sess.map(s => s.id)) + '&order=created_at.asc')).map(ctApplyBooking);
    const head = ['Class date', 'Day', 'Class type', 'Trainer', 'Starts', 'Ends', 'Seats', 'Booked (not cancelled)', 'Attended', 'Name', 'Phone', 'Email', 'Booking type', 'Agent', 'Seat', 'Status', 'Attendance marked by', 'Attendance marked at', 'Quiz sent', 'Booked by', 'Note', 'Confirmation'];
    const yn = x => x ? 'Yes' : 'No', out = [head];
    const nm = (a, c) => (a.name || '').localeCompare(c.name || '', 'en', { sensitivity: 'base' });
    sess.forEach(s => {
      const mine = rows.filter(b => b.session_id === s.id).sort(nm), booked = mine.filter(b => !bkOff(b.status)).length, att = mine.filter(b => b.status === 'attended').length;
      const dd = fmtDay(s.class_date), kind = s.kind === 'renewal' ? 'Renewal' : 'Full class';
      mine.forEach(b => out.push([s.class_date, dd.wd, kind, s.trainer || 'Not set', s.start_time || '', s.end_time || '', s.seats, booked, att, b.name, fmtPhone(b.phone) || '', b.email || '',
        b.booking_type === 'student' ? 'Student' : b.booking_type === 'walk_in' ? 'Walk-in' : 'Agent group', bkAgentId(b) ? agentName(bkAgentId(b)) : '', b.seat_no || '', b.status ? statusLabel('booking', b.status) : 'Booked',
        b.attendance_by || '', b.attendance_at ? fmtDT(b.attendance_at) : '', yn(b.quiz_sent), b.created_by || '', b.note || '', b.confirmed === true ? 'Yes' : b.confirmed === false ? 'Sent' : '']));
      if (!mine.length) out.push([s.class_date, dd.wd, kind, s.trainer || 'Not set', s.start_time || '', s.end_time || '', s.seats, 0, 0, '(no bookings)'].concat(Array(12).fill('')));
    });
    const blob = new Blob(['﻿' + out.map(r => r.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'class-bookings-' + v.d + '.csv'; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast('Exported ' + (out.length - 1) + (out.length === 2 ? ' row' : ' rows') + ' for ' + fmtDate(v.d));
  }, 'Download');
}

/* "Past classes": the most recent class days, newest first, with how many were booked, so nobody has to search by date */
async function pastClasses() {
  const m = openModal({ title: 'Past classes', footer: false, body: '<div class="nx-sel-opt" id="pcList" style="max-height:60vh"><div class="nx-help">Loading…</div></div>' });
  const box = $('#pcList', m.el);
  try {
    const rows = await sel('nex_class_sessions', 'select=id,class_date,kind,trainer,seats&class_date=lt.' + sydToday() + '&order=class_date.desc&limit=60');
    if (!rows.length) { box.innerHTML = '<div class="nx-help">No past classes yet.</div>'; return; }
    const cnt = {}, att = {};
    (await selAll('nex_class_bookings', 'select=session_id,status&session_id=in.' + inList(rows.map(r => r.id)))).forEach(b => { if (!bkOff(b.status)) { cnt[b.session_id] = (cnt[b.session_id] || 0) + 1; if (b.status === 'attended') att[b.session_id] = (att[b.session_id] || 0) + 1; } });
    box.innerHTML = rows.map(r => { const d = fmtDay(r.class_date); return '<button type="button" class="nx-pick" data-id="' + r.id + '"><span><b>' + d.wd + ' ' + d.dm + ' ' + r.class_date.slice(0, 4) + '</b><small>' + esc([r.kind === 'renewal' ? 'Renewal' : 'Full class', r.trainer].filter(Boolean).join(' · ')) + '</small></span><span class="nx-tag">' + (cnt[r.id] || 0) + ' booked' + (att[r.id] ? ' · ' + att[r.id] + ' attended' : '') + '</span></button>'; }).join('') + (rows.length === 60 ? '<div class="nx-help">Showing the latest 60 classes.</div>' : '');
    $$('.nx-pick', box).forEach(b => b.onclick = () => { m.close(); go('#/firstaid/' + b.dataset.id); });
  } catch (e) { box.innerHTML = '<div class="nx-err">' + esc(e.message) + '</div>'; }
}

/* every full class day gets a renewal and signature day on the same date. It is created with the class, kept out of the day strip, and tucked inside the class. */
const RENEWAL_SEATS = 50;
async function ensureRenewal(date) {
  const have = await sel('nex_class_sessions', 'select=id&kind=eq.renewal&class_date=eq.' + date + '&limit=1');
  if (have.length) return false;   /* one renewal day per date, even when two full classes run that day */
  await ins('nex_class_sessions', { class_date: date, kind: 'renewal', seats: RENEWAL_SEATS }, true);
  return true;
}
/* the dropdown: active trainers, plus an older typed-in name kept as it is until someone changes it */
function trainerOptions(cur) {
  const list = (REF.trainers || []).filter(t => t.active).map(t => ({ id: t.name, label: t.name }));
  if (cur && !list.find(x => x.id === cur)) list.unshift({ id: cur, label: cur + ' (old entry)' });
  return list;
}
function classForm(c) {
  c = c || {};
  const plan = c.kind === 'renewal' ? null : faPlan(c);
  const f = [{ k: 'class_date', label: 'Class date', type: 'date', value: c.class_date, required: true }, { k: 'trainer', label: 'Trainer', type: 'select', options: trainerOptions(c.trainer), value: c.trainer || '', blank: 'Not set', help: 'Chosen from the Trainers list so the name is always spelled the same. Not there? An admin adds trainers under Admin.' }, { k: 'seats', label: 'Seats', type: 'number', value: c.seats || 50, required: true }];
  if (!plan) f.push({ k: 'start_time', label: 'Starts', type: 'time', value: c.start_time }, { k: 'end_time', label: 'Ends', type: 'time', value: c.end_time });
  else {
    f.push({ type: 'help', text: 'Plan for the day. It starts from the trainer\'s usual plan and you can change any time. Confirmation emails list each student\'s own sections with these times. Clear both times of a section that is not running.' });
    FA_SECTIONS.concat([['break', 'Break']]).forEach(x => { const r = faOk(plan[x[0]]) ? plan[x[0]] : ['', '']; f.push({ k: 'p_' + x[0] + '_a', label: x[1] + ' starts', type: 'time', value: r[0] }, { k: 'p_' + x[0] + '_z', label: x[1] + ' ends', type: 'time', value: r[1] }); });
  }
  f.push({ k: 'note', label: 'Note', type: 'textarea', value: c.note, full: true });
  const keys = FA_SECTIONS.map(x => x[0]).concat(['break']);
  const m = formModal(c.id ? 'Edit class day' : 'New class day', f, async v => {
    if (plan) {
      const sch = {};
      for (const k of keys) {
        const a = v['p_' + k + '_a'], z = v['p_' + k + '_z']; delete v['p_' + k + '_a']; delete v['p_' + k + '_z'];
        if (!a && !z) continue;
        if (!a || !z) throw fieldError('p_' + k + (a ? '_z' : '_a'), 'Give both a start and an end time, or clear both.');
        if (faMin(z) <= faMin(a)) throw fieldError('p_' + k + '_z', 'The end must be after the start.');
        sch[k] = [a.slice(0, 5), z.slice(0, 5)];
      }
      const runs = FA_SECTIONS.map(x => x[0]).filter(k => sch[k]);
      if (!runs.length) throw fieldError('p_first_aid_a', 'At least one section needs times.');
      v.start_time = runs.map(k => sch[k][0]).sort((x, y) => faMin(x) - faMin(y))[0];
      v.end_time = runs.map(k => sch[k][1]).sort((x, y) => faMin(y) - faMin(x))[0];
      const dflt = faDefaultPlan(v.trainer);
      v.schedule = keys.length === Object.keys(sch).length && keys.every(k => dflt[k] && dflt[k][0] === sch[k][0] && dflt[k][1] === sch[k][1]) ? null : sch;   /* same as the trainer's usual plan = keep following it */
    }
    if (c.id) { await upd('nex_class_sessions', 'id=eq.' + c.id, v); toast('Saved'); render(); }
    else {
      const s = await ins('nex_class_sessions', v);
      let ren = false; try { ren = await ensureRenewal(v.class_date); } catch (e) { /* the class is saved; the renewal day can be added from the class page */ }
      toast(ren ? 'Class and renewal day added' : 'Class added'); go('#/firstaid/' + s.id);
    }
  });
  if (plan) {
    /* choosing another trainer refills the plan with that trainer's usual times, unless the plan was already changed by hand */
    const tr = $('#f_trainer', m.el); let last = tr.value;
    const read = () => keys.map(k => ($('#f_p_' + k + '_a', m.el).value || '').slice(0, 5) + '-' + ($('#f_p_' + k + '_z', m.el).value || '').slice(0, 5)).join('|');
    const of = pl => keys.map(k => faOk(pl[k]) ? pl[k][0].slice(0, 5) + '-' + pl[k][1].slice(0, 5) : '-').join('|');
    tr.addEventListener('change', () => {
      if (read() === of(faPlan({ trainer: last, schedule: c.schedule && last === c.trainer ? c.schedule : null }))) {
        const nd = faDefaultPlan(tr.value);
        keys.forEach(k => { const r = faOk(nd[k]) ? nd[k] : ['', '']; $('#f_p_' + k + '_a', m.el).value = r[0]; $('#f_p_' + k + '_z', m.el).value = r[1]; });
      }
      last = tr.value;
    });
  }
  return m;
}

/* one small marker per yes/no on a booking; screen readers get the full words, sighted users get a hover title and the legend under the table */
const faQsTone = on => on ? 'blue' : 'red';
const faPpTone = v => v === 'yes' ? 'blue' : v === 'done' ? 'brown' : v === 'no' ? 'red' : 'grey';   /* not set = grey, yes = blue, no = red, done = brown */
function flagHtml(on, abbr, label, value, key, bid, tone) {
  const v = value || (on ? 'yes' : 'no'), cl = tone ? 'f-' + tone : (on ? 'on' : '');
  if (key) return '<button type="button" class="nx-flag nx-flagbtn ' + cl + '" data-flag="' + key + '" data-fb="' + bid + '" aria-label="' + esc(label + ': ' + v + '. Press to change') + '" title="' + esc(label + ': ' + v + '. Press to change') + '">' + abbr + '</button>';
  return '<span class="nx-flag ' + cl + '" role="img" aria-label="' + esc(label + ': ' + v) + '" title="' + esc(label + ': ' + v) + '">' + abbr + '</span>';
}
/* the flags are Quiz sent (QS) and Placement plan (PP). Evershine and admins can press one right in the list (it asks first). */
function bookingFlags(cur, b, click) {
  let h = flagHtml(b.quiz_sent, 'QS', 'Quiz sent', null, click ? 'quiz_sent' : '', b.id, faQsTone(b.quiz_sent));
  if (cur.kind !== 'renewal') h += flagHtml(b.placement_plan === 'yes' || b.placement_plan === 'done', 'PP', 'Placement plan', PLAN_PL[b.placement_plan] ? PLAN_PL[b.placement_plan].toLowerCase() : 'not set', click ? 'placement_plan' : '', b.id, faPpTone(b.placement_plan));
  else h += '<button type="button" class="nx-btn sm nx-signbtn' + (b.signature_done ? ' on' : '') + lockCls(click || canFlag()) + '" data-flag="signature_done" data-fb="' + b.id + '" aria-pressed="' + !!b.signature_done + '"' + lockIf(click || canFlag(), LOCK.flag) + ' title="' + (b.signature_done ? 'Signature done. Press to clear it' : 'Press when they have signed') + '">' + (b.signature_done ? ico('check') + 'Signature done' : 'Mark signed') + '</button>';
  return h;
}
/* "Email confirmation": one booking from its row, or everyone booked on the class day, through the shared email dialog
   (edge function nex-send-class-confirm, from the First Aid and CPR team mailbox; Evershine team and admins only). */
function confirmEmail(cur, books, only) {
  if (!canClassMail()) return toast('Only the Evershine team can send the class confirmation.', true);
  const list = books.filter(b => !bkOff(b.status) && (!only || b.id === only.id));
  mailDialog({ title: only ? 'Email confirmation: ' + only.name : 'Email class confirmations', fn: 'nex-send-class-confirm', htmlPreview: true, empty: 'No bookings on this class day.', onDone: () => render(),
    load: async () => {
      const sent = list.length ? await sel('nex_class_confirm_mail', 'select=booking_id,created_by,updated_at&booking_id=in.' + inList(list.map(b => b.id))) : [];
      const by = {}; sent.forEach(x => { by[x.booking_id] = x; });
      return list.map(b => { const x = by[b.id]; return { id: b.id, name: b.name, sub: (b.seat_no ? 'Seat ' + b.seat_no + ' · ' : '') + (b.email || 'Email from their student record'), off: !b.email && (!b.student_id || !!b.nex_students), offNote: 'No email address', sentNote: x ? 'Already sent' + (x.created_by ? ' by ' + x.created_by : '') + ' on ' + fmtDate(x.updated_at) : '' }; });
    } });
}
/* an agent group is not one person, so it has no course type: hide the field while that booking type is chosen */
function psCourseHide(m) {
  const bt = $('#f_booking_type', m.el), el = $('#f_course_type', m.el); if (!el || !el.parentElement) return;
  el.parentElement.hidden = !!bt && bt.value === 'agent_group';
}
const PLAN_PL = { yes: 'Yes', done: 'Done', no: 'No' };
/* The name, phone and email fields of the booking dialog. rec = the live record of a saved, linked booking: what it fills is read-only (never sent, so the
   booking keeps what was typed); what it leaves blank is read-only too, and is added on their profile. With a second email on the record, the dialog chooses which of the two to use. */
function ctBookingFields(b, rec) {
  const e = b.entered || b, from = 'From their record';
  const nm = ctName(rec), ph = rec ? ctTxt(rec.phone) : '', main = rec ? ctTxt(rec.email) : '', second = rec && CT.ready ? ctTxt(rec.email2) : '';
  /* read-only because the record fills them: a link icon, not the padlock that means "your role cannot change this" */
  const rd = { locked: from, lockIco: 'link' };
  /* not on the record: still read-only, showing what was typed on the booking (never sent), and saying where to add it */
  const gap = typed => ({ locked: ctTxt(typed) ? 'Typed on this booking. Add it on their profile.' : 'Not on their record. Add it on their profile.', lockIco: 'link' });
  const f = [nm ? { k: 'name', label: 'Name', value: nm, ...rd } : rec ? { k: 'name', label: 'Name', value: e.name, ...gap(e.name) } : { k: 'name', label: 'Name', value: e.name, required: true },
    ph ? { k: 'phone', label: 'Phone', type: 'tel', value: ph, ...rd } : { k: 'phone', label: 'Phone', type: 'tel', value: e.phone, ...(rec ? gap(e.phone) : {}) }];
  if (main && second) f.push({ k: 'use_email2', label: 'Email', type: 'select', blank: main + ' (main)', options: [{ id: '2', label: second + ' (second)' }], value: b.use_email2 ? '2' : '', help: 'Both are on their record. Emails for this booking go to the one chosen here.' });
  else if (main) f.push({ k: 'email', label: 'Email', type: 'email', value: main, ...rd });
  else {
    f.push({ k: 'email', label: 'Email', type: 'email', value: e.email, ...(rec ? gap(e.email) : {}) });
    if (second) f.push({ k: 'use_email2', label: 'Use their second email: ' + second, type: 'check', value: b.use_email2, full: true });
  }
  return f;
}
/* Class needed is none on every live enrolment of the person picked: a small note above the form. A failed lookup shows nothing and never blocks the booking. */
let BK_NOTE_SEQ = 0;
async function bkNoneNote(m, st) {
  const my = ++BK_NOTE_SEQ, old = $('#faNoneNote', m.el); if (old) old.remove();
  if (!st || !st.id) return;
  let en; try { en = await sel('nex_enrolments', 'select=id,class_needed&student_id=eq.' + st.id + '&deleted_at=is.null'); } catch (e) { return; }
  if (my !== BK_NOTE_SEQ || m.gone || !en.length || !en.every(x => x.class_needed === 'none')) return;
  const form = $('.nx-form', m.el); if (!form || $('#faNoneNote', m.el)) return;
  const n = document.createElement('div'); n.className = 'nx-note nx-note-in'; n.id = 'faNoneNote'; n.setAttribute('role', 'status');
  n.innerHTML = ico('info') + '<span>Every enrolment they have is set to No class needed. You can still book them.</span>';
  form.parentNode.insertBefore(n, form);
  if (typeof swapIn === 'function') swapIn(n, true);   /* arrives with a short fade (none with reduced motion) */
}
/* who may remove a booking for good: admins any time; Evershine while it still says Booked and the class has not passed (the database checks the same: scripts/sql/booking-remove-evershine.sql).
   Returns '' when allowed, otherwise the reason shown on the locked button. */
function bkRemoveWhy(cur, b) {
  if (ME.viewOnly) return LOCK.vo;
  if (ME.admin) return '';
  if (!teamIs('Evershine')) return LOCK.flag;
  if (cur.class_date < sydToday()) return 'This class has passed. Admins only.';
  return b.status === 'booked' ? '' : 'Only while it says Booked. Ask an admin.';
}
/* the tick boxes for a renewal, shared by Book class and the renewal list. on = the sections already saved */
const renTicksHtml = on => '<fieldset class="nx-renwhy"><legend class="nx-lbl">What are they here for? *</legend>' + REN_OPTS.map(o => '<label class="nx-check"><input type="checkbox" data-ren="' + o[0] + '"' + (on && (o[0] === 'cpr' ? on.includes('cpr') && !on.includes('first_aid') : o[0] === 'fa_cpr' ? on.includes('first_aid') : on.includes(o[0])) ? ' checked' : '') + '> <span>' + o[1] + '</span></label>').join('') + '</fieldset>';
function renTicksBind(root) { const x = k => $('[data-ren="' + k + '"]', root), a = x('fa_cpr'), c = x('cpr'); if (a && c) { a.addEventListener('change', () => { if (a.checked) c.checked = false; }); c.addEventListener('change', () => { if (c.checked) a.checked = false; }); } }   /* First Aid always comes with CPR, so only one of the two */
const renTicksRead = root => { const got = new Set(); $$('[data-ren]', root).forEach(i => { if (i.checked) REN_OPTS.find(o => o[0] === i.dataset.ren)[2].forEach(k => got.add(k)); }); return REN_KEYS.filter(k => got.has(k)); };
function renWhyModal(b, after) {
  const m = openModal({ title: 'What are they here for? ' + esc(b.name || ''), noFocus: true, body: renTicksHtml(b.sections), buttons: [{ label: 'Cancel', close: true }, { label: 'Save', primary: true, run: async mm => {
    const l = renTicksRead(mm.el); if (!l.length) throw fieldError('[data-ren]', renNeedMsg);
    await upd('nex_class_bookings', 'id=eq.' + b.id, { sections: l }); toast('Saved'); if (after) after();
  } }] });
  renTicksBind(m.el);
}
function bookingForm(cur, b, books) {
  b = b || {}; let studentId = b.student_id || null, lk = null;
  let someoneNew = '', vsTyped = null, madeId = null;   /* someoneNew: staff looked at the match and said it is somebody else (for these details only) */
  const askCourse = !b.id && cur.kind !== 'renewal' && PS.ready;   /* Full course / Class only, for a new booking on a full class day (not renewals) */
  const rec = b.id && studentId ? ctRec(b) : null;   /* a saved, linked booking: the record's details win */
  const need = !b.id && VS.ready;   /* a new booking needs a full name, phone and email (agent groups do not) */
  const f = ctBookingFields(b, rec).concat(need ? [{ k: 'one_name', label: 'They only have one name', type: 'check', full: true }] : [], [
    { k: 'booking_type', label: 'Booking type', type: 'select', options: [{ id: 'student', label: 'Student' }, { id: 'walk_in', label: 'Walk-in' }, { id: 'agent_group', label: 'Agent group' }], value: b.booking_type || 'student' },
    { k: 'agent_id', label: 'Agent', type: 'select', options: REF.agents.filter(a => a.active), value: b.agent_id, blank: 'None' },
    /* Full course or Class only: asked on a new booking only when the person's record does not have it (psCourseLock fills it in and locks it when it does) */
    ...(askCourse ? [{ k: 'course_type', label: 'Course type *', type: 'select', options: PS_COURSE, value: '', blank: 'Choose', help: 'Needed once. It is saved on their record, so they are not asked again.' }] : []),
    { k: 'status', label: 'Status', type: 'select', options: opts('booking', true), value: b.status || (b.id ? '' : 'booked'), blank: 'Not set', help: 'A booking is confirmed with or without payment. Payment is tracked on its own.' },
    { k: 'quiz_sent', label: 'Quiz link sent', type: 'check', value: b.quiz_sent }]);
  if (b.id) f.splice(1, 0, { type: 'help', text: bkBookedBy(b) + '.' });   /* an existing booking says who made it */
  if (cur.kind !== 'renewal') f.push({ k: 'placement_plan', label: 'Placement plan', type: 'select', options: Object.keys(PLAN_PL).map(k => ({ id: k, label: PLAN_PL[k] })), value: b.placement_plan, blank: 'Not set', help: 'Yes = going ahead with placement. Done = placement sorted. No = not doing placement. Not set = the student’s Placement status stays as it is.' });
  if (need) f.forEach(x => { if (x.k === 'name') x.label = 'Full name'; else if (x.k === 'phone' || x.k === 'email') x.label += ' *'; });
  const ren = cur.kind === 'renewal', runs = ren ? REN_KEYS : faRunning(cur);
  /* what a student can sign up for: CPR is issued with First Aid, so First Aid always comes with CPR */
  const OPTS = ren ? REN_OPTS : FULL_OPTS
    .filter(o => o[2].every(k => runs.includes(k)));
  if (runs.length > 1 && OPTS.length) {
    const mine = Array.isArray(b.sections) ? b.sections : null;   /* null = the whole day */
    const on = ren ? { cpr: !!mine && mine.includes('cpr') && !mine.includes('first_aid'), fa_cpr: !!mine && mine.includes('first_aid'), manual: !!mine && mine.includes('manual'), signature: !!mine && mine.includes('signature') } : { info: !mine || mine.includes('info'), fa_cpr: !mine || mine.includes('first_aid'), cpr: !!mine && mine.includes('cpr') && !mine.includes('first_aid'), manual: !mine || mine.includes('manual') };
    f.push({ type: 'help', text: ren ? 'What are they here for? Tick everything they are coming for.' : 'What this person is attending. Untick anything they are not doing: their confirmation email lists only what is ticked, with those times.' });
    OPTS.forEach(o => f.push({ k: 'sec_' + o[0], label: o[1], type: 'check', value: on[o[0]] }));
  }
  if (!canFlag()) f.forEach(x => { if (['quiz_sent', 'placement_plan', 'signature_done'].includes(x.k)) x.locked = LOCK.flag; });   /* the flags are Evershine's: shown, locked and never sent for anyone else. Seats are never typed in here: only the Allocate button gives a seat. */
  f.push({ k: 'note', label: 'Note', type: 'textarea', value: b.note, full: true });
  const e = b.entered || b;
  const top = b.id ? (studentId ? ctLinkBar({ sid: studentId, rec, noun: 'booking', entered: rec ? ctAsEntered([[e.name, b.name], [e.phone, b.phone], [e.email, b.email]]) : '' }) : '') : idBoxHtml('Type the name, phone and email. If they are already a student or lead, they show up here and their details fill in. ' + (!need ? 'If they are not in Yatra yet, they are added as a new lead when you save.' : cur.kind === 'renewal' ? 'Someone new is saved as a Class visitor: no follow-ups, not on Leads.' : 'Someone new is saved as a lead for Full course, or a Class visitor for Class only.'));
  const m = formModal(b.id ? 'Edit booking' : 'Add booking', f, async v => {
    const oneName = !!v.one_name; delete v.one_name;
    if (need && v.booking_type !== 'agent_group') { const w = lk && lk.get(), g = k => ($('#f_' + k, m.el) || {}).value; vsNeedAll(m, { name: v.name, phone: g('phone'), email: g('email'), one_name: oneName }, w); }
    const ctype = v.course_type || ''; delete v.course_type;   /* it belongs to the person, never to the booking row */
    if (runs.length > 1 && OPTS.length) {
      const got = new Set(); OPTS.forEach(o => { if (v['sec_' + o[0]]) o[2].forEach(k => got.add(k)); delete v['sec_' + o[0]]; });
      const old = ren && b.id && (b.sections || []).every(k => k === 'signature');   /* an older renewal booking that never said, or said only Signature: other details can still be saved */
      if (!got.size && !old) throw fieldError('sec_' + OPTS[0][0], ren ? renNeedMsg : 'Tick at least one thing they are attending.');
      if (got.size && ren && (b.sections || []).includes('signature')) got.add('signature');   /* an older booking keeps what it said */
      if (got.size) v.sections = !ren && runs.every(k => got.has(k)) ? null : runs.filter(k => got.has(k));
    }
    if ('use_email2' in v) v.use_email2 = v.use_email2 === true || v.use_email2 === '2';
    if (v.phone) v.phone = cleanPhone(v.phone) || v.phone; if (v.email) v.email = v.email.toLowerCase();
    const newSt = v.status; if (b.id && newSt !== (b.status || '') && (bkOff(newSt) || newSt === 'attended' || (newSt === 'booked' && (bkOff(b.status) || b.status === 'attended')))) { delete v.status; v.seat_no = bkOff(newSt) ? null : v.seat_no; } else if (bkOff(v.status)) v.seat_no = null;
    /* the same person cannot be booked twice on one class day: matched by their record, or by the same email or phone */
    if (v.booking_type !== 'agent_group') {
      /* compared with the details each booking stands for now; a read-only field is not in v, so it comes from the booking as shown */
      const who = b.id ? rec : (lk && lk.get());
      const ems = [v.email !== undefined ? v.email : b.email, who && who.email, who && who.email2].map(ctLow).filter(Boolean), ph = cleanPhone(v.phone !== undefined ? v.phone : b.phone);
      const dup = books.find(x => x.id !== b.id && !bkOff(x.status) && x.booking_type !== 'agent_group' && ((studentId && x.student_id === studentId) || ctEmails(x).some(m2 => ems.includes(m2)) || (ph && cleanPhone(x.phone) === ph)));
      if (dup) throw new Error(dup.name + ' is already booked on this class day. Open their booking to change it, or use a different phone and email if this is someone else.');
    }
    /* Full course / Class only: asked unless the chosen person's record already has it. Checked before anyone is added, so a refusal leaves nothing behind. */
    const needCourse = askCourse && v.booking_type !== 'agent_group';
    if (needCourse && !ctype && !(studentId && (await psCourseOf(studentId)).type)) throw fieldError('course_type', 'Choose Full course or Class only.');
    let newLead = false, newVis = false, nowLead = false; const who0 = lk ? lk.get() : null, askKey = () => ['name', 'phone', 'email'].map(k => ctLow(($('#f_' + k, m.el) || {}).value)).join('|'); const vis = cur.kind === 'renewal' || ctype === 'class_only';
    const ask = hit => vsAskBox(m, hit, p => { if (p) { vsTyped = { id: p.id, phone: v.phone, email: v.email }; lk.use(p); } else someoneNew = askKey(); const go_ = $('.modal-f .nx-btn.primary', m.el); if (go_) go_.focus(); });
    if (need && !studentId && v.booking_type !== 'agent_group' && someoneNew !== askKey()) {   /* the same phone, email or full name is already in Yatra: ask, never link or add a second record by itself */
      const nm = ctTxt(v.name).split(/\s+/), hit = await findDupes({ first_name: nm[0], last_name: nm.slice(1).join(' '), phone: v.phone, email: v.email });
      if (hit.length) { ask(hit); return false; }
    }
    if (!b.id && lk && lk.use2()) v.use_email2 = true;
    if (!b.id && !studentId && v.booking_type !== 'agent_group') {
      /* nobody found for this person: find them by email (main or second), phone or name, or add them as a lead ("From class booking") */
      const lead = await (need ? api('rpc/nex_book_person', { method: 'POST', body: { p_name: v.name, p_phone: v.phone, p_email: v.email, p_visitor: vis, p_new: someoneNew === askKey() } }) : api('rpc/nex_find_or_create_lead', { method: 'POST', body: { p_name: v.name, p_phone: v.phone || null, p_email: v.email || null, p_note: 'From class booking' } })).then(r => r.json());
      if (need && !lead.created) {   /* the database found them another way (a phone saved in another form): the same question, and nothing is booked yet */
        const p0 = (await sel('nex_students', 'select=id,first_name,last_name,email,phone,phone2' + (CT.ready ? ',email2' : '') + ',class_visitor,course_type&id=eq.' + lead.id))[0];
        if (p0) { ask([p0]); return false; }
      }
      studentId = lead.id; newLead = !!lead.created && !(need && vis); newVis = !!lead.created && need && vis; madeId = lead.created ? lead.id : null;
      /* the database decides who it is; if the address typed is that person's second one, the booking says so */
      if (studentId && !newLead && v.email && await ctReady()) {
        const x = (await sel('nex_students', 'select=email,email2&id=eq.' + studentId).catch(() => []))[0];
        if (x && ctLow(x.email2) === ctLow(v.email) && ctLow(x.email) !== ctLow(v.email)) v.use_email2 = true;
      }
    }
    try {
      if (b.id) { await upd('nex_class_bookings', 'id=eq.' + b.id, v); if (newSt !== (b.status || '') && newSt && (bkOff(newSt) || newSt === 'attended' || (newSt === 'booked' && (bkOff(b.status) || b.status === 'attended')))) { const wasOff = bkOff(b.status); await bkMark(b, newSt); if (newSt === 'booked' && wasOff) await bkSeatBack(b); } }
      else {
        /* Course type goes on the person, only when the form was asking (the field was not locked to a value already on their record); no enrolment is made, changed or linked */
        const cs = $('#f_course_type', m.el);
        if (needCourse && ctype && studentId && !(cs && cs.disabled)) await psSaveCourse(studentId, ctype);
        if (need && who0 && v.booking_type !== 'agent_group') { const t = vsTyped && vsTyped.id === studentId ? vsTyped : {}; await vsAddContact(studentId, { phone: t.phone || ($('#f_phone', m.el) || {}).value, email: t.email || ($('#f_email', m.el) || {}).value }); }
        if (need && needCourse && (ctype || (await psCourseOf(studentId)).type) === 'full') { const r = await (await api('rpc/nex_visitor_lead', { method: 'POST', body: { p_student: studentId } })).json(); nowLead = !!(r && r.ok && !r.already); }   /* a visitor doing the full course is a lead; anyone else is left as they are */
        await ins('nex_class_bookings', Object.assign({ session_id: cur.id, student_id: studentId, created_by: ME.name }, v), true);
      }
    } catch (e) { if (madeId) { studentId = madeId; const nw = (await sel('nex_students', 'select=id,first_name,last_name,email,phone,phone2' + (CT.ready ? ',email2' : '') + (VS.ready ? ',class_visitor,course_type' : '') + '&id=eq.' + madeId).catch(() => []))[0]; if (nw && lk) lk.use(nw); } throw e; }   /* they are in Yatra now: pressing Save again uses them, never a second record */
    toast(newLead ? 'Booking saved. ' + v.name + ' was added as a new lead.' : newVis ? 'Booking saved. ' + v.name + ' was added as a Class visitor.' : nowLead ? 'Booking saved. ' + (who0 ? fullName(who0) : v.name) + ' is now a lead.' : 'Booking saved', false, planNoUndo([b], v.placement_plan) ? false : undefined); render();
  }, 'Save booking', top);
  { const fa = $('#f_sec_fa_cpr', m.el), cp = $('#f_sec_cpr', m.el);
    if (fa && cp) { fa.addEventListener('change', () => { if (fa.checked) cp.checked = false; }); cp.addEventListener('change', () => { if (cp.checked) fa.checked = false; }); } }
  if (b.id && studentId) {
    const done = () => { m.close(); render(); };
    const link = { table: 'nex_class_bookings', id: b.id, sid: studentId, noun: 'booking', who: b.name, done,
      check: async s => { const d = await sel('nex_class_bookings', 'select=id,status&session_id=eq.' + b.session_id + '&student_id=eq.' + s.id + '&limit=5'); if (d.some(x => x.id !== b.id && !bkOff(x.status))) throw new Error(fullName(s) + ' is already booked on this class day.'); },
      reset: async () => Object.assign({ enrolment_id: null }, (await ctReady()) ? { use_email2: false } : {}) };   /* the enrolment and the second-email choice belonged to the old person */
    const on = (k, fn_) => { const x = $('[data-ct="' + k + '"]', m.el); if (x) x.onclick = fn_; };
    on('change', () => ctChangeLink(link));
    on('remove', () => ctRemoveLink(link));
  }
  if (b.id) {
    /* the booking actions sit in the footer; Cancel booking and Email confirmation are icon buttons (label shows on hover and is read out by screen readers) */
    const iconBtn = (icon, label) => { const x = document.createElement('button'); x.type = 'button'; x.className = 'nx-btn icon'; x.title = label; x.setAttribute('aria-label', label); x.innerHTML = ico(icon); return x; };
    const foot = $('.modal-f', m.el); foot.classList.add('bk-foot'); const cb = iconBtn('ban', 'Cancel booking'); cb.style.marginRight = 'auto';
    cb.onclick = async () => { try { await bkMark(b, 'cancelled'); m.close(); toast('Booking cancelled. Follow-up task added.'); render(); } catch (e) { showErr(m, e); } };
    foot.prepend(cb);
    {   /* the one with words on it, so it is easy to find; locked with the reason for anyone who cannot use it */
      const why = bkRemoveWhy(cur, b), db = iconBtn('trash', 'Remove booking'); db.className = 'nx-btn'; db.innerHTML = ico('trash') + 'Remove booking';
      if (why) lockEl(db, why);
      db.onclick = async () => {
        if (why) return;
        m.close();
        const ok = await confirmBox('Remove this booking?', 'This removes ' + b.name + '’s booking from this class for good, with its seat, confirmation-email record and follow-ups. The person stays in Yatra. The removal is recorded in their Activity. To keep a record that they did not come, use Cancel booking instead.', 'Remove booking', true);
        if (!ok) { bookingForm(cur, b, books); return; }
        try { await del('nex_class_bookings', 'id=eq.' + b.id); toast('Booking removed'); } catch (e) { showError(e, 'Could not remove the booking'); }
        render();
      };
      foot.prepend(db);
    }
    if (cur.kind !== 'renewal' && !bkOff(b.status)) { const eb = iconBtn('mail', 'Email confirmation'); if (!canFlag()) lockEl(eb, LOCK.flag); eb.onclick = () => { if (!canFlag()) return; m.close(); confirmEmail(cur, books, b); }; foot.prepend(eb); }
  } else {
    lk = identityLookup(m, { ids: { name: 'f_name', phone: 'f_phone', email: 'f_email' }, lock: true, fill: need, second: true, onChange: st => { studentId = st ? st.id : null; const on1 = $('#f_one_name', m.el); if (on1) on1.closest('.nx-fld, .full, label').hidden = !!st; if (st) { const bt = $('#f_booking_type', m.el); if (bt) bt.value = 'student'; } bkNoneNote(m, st); if (askCourse) { psCourseLock(m, studentId, 'f_course_type'); psCourseHide(m); } } });
    if (askCourse) { const bt = $('#f_booking_type', m.el), cs = $('#f_course_type', m.el); if (bt) bt.addEventListener('change', () => psCourseHide(m)); if (cs) cs.setAttribute('aria-required', 'true'); }
  }
}
