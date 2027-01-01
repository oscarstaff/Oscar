'use strict';
/* pl-payments.js · Yatra · Payments and the payment queue.
   One of the Yatra files loaded by nex.html (list and order: PL_FILES in the loader). All of them share one global scope. */
/* =========================================================
   Payments and First Aid
   ========================================================= */
const PY = { view: 'all', sub: 'new', q: '', page: 0, size: 50, sel: null, cn: { new: 0, ready: 0 }, tsub: 'waiting', f: {}, hq: null, min: null, noQ: false, noE: false, rows: [], tok: 0, panel: null, was: [], reload: null, later: 0 };
/* sub = Drafts > New or Ready to Process. f = the filters of each tab (PY.f.drafts = { d, from, to, method, st, tag, step, plc, by, below }, see pyFilterQ).
   d = a quick date pick (today, week, month, old): its days are worked out from Sydney's today each time the list loads, so a saved link stays "Today". from/to = dates chosen.
   hq = the address query last read or written: a redraw of that same address keeps the page and the open row. min = the placement minimum for "Paid below".
   open = the Filters panel is open on a phone. noQ, noE = the database could not join the queue, or the enrolment, to a payment, so the table lists leave those columns empty. rows = the rows on screen, tok = the newest load of the list, panel = the row in the side panel (was = its fields as they opened), reload = loads the list on screen again, later = when a redraw after a row save was put off (pyRedraw). */

route(/^\/payments(?:\?(.*))?$/, async m => {
  const raw = m[1] || '';
  if (raw !== PY.hq) pyHashRead(raw);   /* an address someone opened, pasted or followed (old links too); our own address is left alone so a redraw keeps the page */
  if (PY.view === 'cash' && !ME.admin) PY.view = 'drafts';   /* the cash receipts go to the admins */
  if (PY.view === 'autoreview' && !canVerify()) PY.view = 'drafts';   /* Accounts and admins review the payments a hub admin added */
  const autoOn = canVerify() ? payReady().catch(() => false) : Promise.resolve(false);
  /* once the voided_at column exists (payment-moves-1-schema.sql) a voided payment is left out of every list and count below; payMovesReady also decides whether the Move, Void, Restore and Delete buttons show */
  const vr = await payVoidReady().catch(() => false), vq = payVoidQ(vr);
  await payMovesReady().catch(() => false);
  await payTransferReady().catch(() => false);   /* transfers to another student (payment-transfer-*.sql): nothing new shows until the database has them */
  const tOn = PAYT.ok && canDecideTransfer();
  if (PY.view === 'transfers' && !tOn) PY.view = 'drafts';   /* the transfers list is for admins, once the SQL is in */
  /* psReady sets PS.plc (the Placement filter shows once the database has the column); pyMinLoad is the placement minimum for "Paid below". Both run with the counts. */
  const [, min, cNew, cReady, cDone, cUnm, cVer, cCash, cAuto, cTr] = await Promise.all([
    Promise.all([psReady().catch(() => false), payStatusReady().catch(() => false)]),   /* PST.ok: the status can be picked here */
    pyMinLoad(),
    payQueueCount('new'),
    payQueueCount('ready'),
    count('nex_payment_queue', 'processing_step=eq.processed' + (vr ? '&nex_payments.voided_at=is.null' : ''), vr ? 'id,' + PAY_QUEUE_EMBED : undefined),
    count('nex_payments', 'student_id=is.null' + vq),
    count('nex_payments', 'verify_status=eq.pending_verification' + vq),
    ME.admin ? count('nex_payments', 'handover_status=eq.awaiting' + vq) : 0,
    autoOn.then(ok => ok ? count('nex_payments', PAY_AUTO_Q + vq) : 0).catch(() => 0),
    tOn ? payTransferCount().catch(() => 0) : 0,
    tOn ? pmlLeft() : 0
  ]);
  PY.min = min;
  PY.cn = { new: cNew, ready: cReady };
  afterRender(() => bindPayments());
  /* the tab counts are for the whole list (never the filters). Cash receipts and To check are left out while they are empty, unless that tab is open. */
  const seg = [['all', 'All payments', null], ['drafts', 'Drafts', cNew + cReady], ['processed', 'Processed', cDone], ['verify', 'To verify', cVer]].concat(ME.admin && (cCash || PY.view === 'cash') ? [['cash', 'Cash receipts', cCash]] : [], [['unmatched', 'Unmatched', cUnm]], tOn && (cTr || PY.view === 'transfers' || PML.left) ? [['transfers', 'To check', cTr]] : [], PY.view === 'autoreview' ? [['autoreview', 'Added by non-Accounts', cAuto]] : []);
  const banner = canVerify() && cAuto > 0 && PY.view !== 'autoreview' ? '<div class="nx-autobanner" role="status"><span class="t"><b>' + cAuto.toLocaleString('en-AU') + (cAuto === 1 ? ' payment' : ' payments') + ' added by non-Accounts</b><small>Verified for a hub admin. Check each one, then acknowledge it.</small></span><button class="nx-btn sm" id="pyReview">Review</button></div>' : '';
  return pageHead('cash', 'Payments', 'Payment queue', '') + banner +
    '<div class="nx-split"><div class="nx-card"><div class="nx-toolbar" style="border-top:0"><div class="nx-seg" id="pySeg">' + seg.map(([k, l, n]) => '<button data-v="' + k + '" aria-pressed="' + (PY.view === k) + '">' + l + (n != null ? ' <span class="nx-count">' + n + '</span>' : '') + '</button>').join('') + '</div><button class="nx-btn primary" id="pyAdd" data-w style="margin-left:auto">' + ico('plus') + 'Record payment</button></div>' +
    '<div class="nx-toolbar nx-pysub" id="pySubRow">' + pySubHtml() + '<input class="nx-in sm" id="pyQ" style="min-width:220px" placeholder="Search name or reference" aria-label="Search name or reference" value="' + esc(PY.q) + '"' + (PY.view === 'transfers' ? ' hidden' : '') + '>' +
    fpBtn('pyFiltBtn', 'pyFpop', pyChips(PY.view).length, !pyKeys(PY.view).length) + '</div>' +
    '<div id="pyFbox">' + pyFilterHtml(PY.view) + '</div>' +
    '<div id="pyBody"></div><div class="nx-foot" id="pyFoot"><span></span></div></div><div class="nx-drawer" id="pyDrawer" hidden></div></div>';
});

/* Drafts has two lists: New (draft_not_made, draft_made) and Ready to Process. They stand first in the second row, in front of the search, which every tab has: so the list below stays at one height
   whichever tab is picked. */
function pySubHtml() {
  if (PY.view !== 'drafts') return '';
  return '<div class="nx-seg" id="pySub" role="group" aria-label="Drafts list">' + [['new', 'New', PY.cn.new], ['ready', 'Ready to Process', PY.cn.ready]].map(([k, l, n]) => '<button data-sub="' + k + '" aria-pressed="' + (PY.sub === k) + '">' + l + ' <span class="nx-count">' + n + '</span></button>').join('') + '</div>';
}
const PY_PLC = [['plc_interested', 'Yes'], ['confirmed_no_plc', 'No'], ['plc_done', 'Done'], ['plc_nyc', 'Not decided']];
/* the filter on the enrolment's Placement status; "Not decided" also takes enrolments with no status set */
const pyPlcQ = k => !k ? '' : '&nex_enrolments.' + (k === 'plc_nyc' ? 'or=(placement_status.is.null,placement_status.eq.plc_nyc)' : 'placement_status=eq.' + k);

/* ---------- the filters. Each tab keeps its own (PY.f[view]); they are written into the address (#/payments?view=drafts&from=2026-12-01&st=...) so a link opens the same list. ---------- */
const PY_FKEYS = {
  all: ['d', 'from', 'to', 'method', 'st', 'tag', 'step', 'by', 'below'],
  drafts: ['d', 'from', 'to', 'method', 'st', 'tag', 'step', 'plc', 'by', 'below'],
  processed: ['d', 'from', 'to', 'method', 'st', 'tag', 'plc', 'by', 'below'],
  verify: ['d', 'from', 'to', 'method', 'by'], cash: ['d', 'from', 'to', 'by'], unmatched: ['d', 'from', 'to', 'method', 'by'], autoreview: ['d', 'from', 'to', 'method', 'by'], transfers: []
};
const PY_HKEYS = ['d', 'from', 'to', 'method', 'st', 'tag', 'step', 'plc', 'by', 'below'];   /* st = the status (nex_enrolments.stage), tag = the payment tag */
/* links saved before v303 carry qs= (the old queue status): what the status says now goes to st, the rest is a payment tag */
const PY_OLD_QS = { issues: 'incomplete_docs', no_docs: 'checklist_sent', evershine: 'evershine' };
function pyOldQs(f, v) {
  if (!v || f.st || f.tag) return;
  const st = pyClean('st', PY_OLD_QS[v]), tag = st ? '' : pyClean('tag', v);
  if (st) f.st = st; else if (tag) f.tag = tag;
}
const PY_QUICK = [['today', 'Today'], ['week', 'Last 7 days'], ['month', 'This month'], ['old', 'Older than 30 days']];
const PY_BY = [['import', 'Sheet import'], ['yatra', 'Typed in Yatra']];
const PY_SEL = new Set();   /* Drafts and Processed rows ticked for the bulk change. Kept through a redraw (a live refresh, a save) and pruned to the rows on the page;
   cleared by a filter, search, tab or page change and after Apply. While any are ticked a live refresh waits (lvBusy, pl-live.js). */
const pyQueueView = v => v === 'drafts' || v === 'processed';
/* the filters this tab shows. Drafts > Ready to Process holds one processing step, so it has no step filter; Placement waits for the column (PS.plc). */
function pyKeys(view) {
  return (PY_FKEYS[view] || []).filter(k => !(k === 'step' && view === 'drafts' && PY.sub === 'ready') && !(k === 'plc' && !(typeof PS !== 'undefined' && PS.plc)) && !(k === 'st' && PY.noE && !pyQueueView(view)));   /* the status cannot be filtered on where the enrolment could not be joined */
}
const pyF = view => PY.f[view] || (PY.f[view] = {});
const pyOn = view => pyKeys(view).filter(k => (PY.f[view] || {})[k]);
const pyMinPaid = () => PY.min != null && PY.min >= 0 ? PY.min : 500;
const pyMinLoad = () => (typeof btMin === 'function' ? btMin() : Promise.resolve(500)).then(v => v != null && v >= 0 ? v : 500, () => 500);   /* the placement minimum (pl-batches.js), $500 if it cannot be read */
const pyStepOpts = view => opts('processing', true).filter(o => view !== 'drafts' || o.key === 'draft_not_made' || o.key === 'draft_made');
/* days are Sydney days (sydToday), as YYYY-MM-DD. paid_on is a date, so "to" (lte) takes the whole of that day. */
function pyAddDays(d, n) { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }
function pyQuick(k, today) {
  if (k === 'today') return { from: today, to: today };
  if (k === 'week') return { from: pyAddDays(today, -6), to: today };
  if (k === 'month') return { from: today.slice(0, 8) + '01', to: today };
  if (k === 'old') return { from: '', to: pyAddDays(today, -31) };   /* paid 31 or more days ago */
  return { from: '', to: '' };
}
/* the quick pick shown in the Paid list: the pick itself, 'custom' for dates chosen, '' for any date */
function pyQuickOf(f) {
  if (f && f.d && PY_QUICK.some(x => x[0] === f.d)) return f.d;
  return f && (f.from || f.to) ? 'custom' : '';
}
/* the days a tab's filter covers: a quick pick from today (Sydney), otherwise the dates chosen */
function pyRange(f, today) {
  f = f || {};
  if (f.d && PY_QUICK.some(x => x[0] === f.d)) return pyQuick(f.d, today || sydToday());
  return { from: f.from || '', to: f.to || '' };
}
/* change the days of one tab's filters f. k = 'd' (a quick pick, '' for any date), 'from' or 'to'. A quick pick clears the dates; a date typed while a
   quick pick is on keeps the pick's other day, as dates chosen. Returns false when nothing changed. */
function pyDateSet(f, k, v) {
  v = pyClean(k, v);
  if (k === 'd') {
    if (v ? f.d === v && !f.from && !f.to : !f.d && !f.from && !f.to) return false;
    delete f.from; delete f.to; if (v) f.d = v; else delete f.d;
    return true;
  }
  const r = pyRange(f);
  if (v === r[k]) return false;
  if (f.d) { delete f.d; if (r.from) f.from = r.from; if (r.to) f.to = r.to; }
  if (v) f[k] = v; else delete f[k];
  return true;
}
/* one value from the address, or '' when it is not one the list offers. view: the tab, so a step is one its Processing step list shows. */
function pyClean(k, v, view) {
  v = v == null ? '' : String(v);
  if (!v) return '';
  if (k === 'd') return PY_QUICK.some(x => x[0] === v) ? v : '';
  if (k === 'from' || k === 'to') return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '';
  if (k === 'method') return payMethodOpts().indexOf(v) >= 0 ? v : '';
  if (k === 'st' || k === 'tag') return v === '__none' || opts(k === 'st' ? 'enrolment' : 'payment_queue').some(o => o.key === v) ? v : '';
  if (k === 'step') return pyStepOpts(view || 'all').some(o => o.key === v) ? v : '';
  if (k === 'plc') return PY_PLC.some(x => x[0] === v) ? v : '';
  if (k === 'by') return v === 'import' || v === 'yatra' || (REF.staff || []).indexOf(v) >= 0 ? v : '';
  if (k === 'below') return v === '1' ? '1' : '';
  return '';
}
/* read #/payments?view=...: the tab, the Drafts list and that tab's filters. Old links still work: view=toprocess and view=attention open Drafts > Ready to Process, sub=ready alone opens Drafts. */
function pyHashRead(raw) {
  const qs = new URLSearchParams(raw || '');
  let vw = qs.get('view') || (qs.get('sub') ? 'drafts' : '');
  if (!vw) return false;   /* a plain #/payments (the tab bar): keep the tab and filters as they were */
  if (vw === 'attention' || vw === 'toprocess') { vw = 'drafts'; PY.sub = 'ready'; }
  else PY.sub = qs.get('sub') === 'ready' ? 'ready' : 'new';   /* a link to Drafts opens New unless it says sub=ready */
  if (!PY_FKEYS[vw]) vw = 'all';
  PY.view = vw; PY.page = 0; PY.sel = null; PY_SEL.clear();
  const f = {}; PY_HKEYS.forEach(k => { const v = pyClean(k, qs.get(k), vw); if (v) f[k] = v; });
  pyOldQs(f, qs.get('qs'));
  if (f.d) { delete f.from; delete f.to; }   /* a quick pick wins over dates */
  PY.f[vw] = f;
  const pid = qs.get('pay') || '';   /* a link to one payment ("Pending verification" on a student's page): no search or filters in the way, and pdTurn turns to the page it is on */
  if (/^[0-9a-f-]{36}$/i.test(pid)) { PY.q = ''; PY.f[vw] = {}; PD.hi = PD.find = pid.toLowerCase(); setTimeout(() => { if (PD.hi === pid.toLowerCase()) PD.hi = ''; }, 15000); }
  return true;
}
function pyHashOf() {
  const p = new URLSearchParams(); p.set('view', PY.view);
  if (PY.view === 'drafts' && PY.sub === 'ready') p.set('sub', 'ready');
  const f = PY.f[PY.view] || {}; pyKeys(PY.view).forEach(k => { if (f[k]) p.set(k, f[k]); });
  return p.toString();
}
/* write the list's address without a new history entry. The router compares the next draw with the address it drew last, so it is told this is the same page and a refresh keeps the scroll place. */
function pyHashWrite() {
  const q = pyHashOf(), h = '#/payments?' + q; PY.hq = q;
  if (location.hash === h) return;
  try { history.replaceState(history.state, '', h); } catch (e) {}
  const same = () => { if (location.hash === h && typeof lastRouteH !== 'undefined') lastRouteH = h.slice(1); };
  same(); if (typeof RENDER_P !== 'undefined' && RENDER_P && RENDER_P.then) RENDER_P.then(same);
}
/* The filters as PostgREST text ('' or '&a=b&c=d'). isQueue: the list is nex_payment_queue (Drafts, Processed), so the payment's own columns sit under nex_payments;
   otherwise the list is nex_payments and the queue sits under nex_payment_queue. Only the filters this tab shows are used. A filter on an embedded table needs that
   embed to be !inner (pyTableSelect, pyQueueSelect), so the rows it does not match drop out instead of coming back with an empty embed. */
function pyFilterQ(view, isQueue) {
  const f = PY.f[view] || {}, enc = encodeURIComponent, pay = isQueue ? 'nex_payments.' : '', que = isQueue ? '' : 'qf.', out = [], ks = pyKeys(view);
  /* the days: a quick pick is worked out from today (Sydney) now, not when it was picked */
  if (ks.indexOf('from') >= 0) { const r = pyRange(f); if (r.from) out.push(pay + 'paid_on=gte.' + r.from); if (r.to) out.push(pay + 'paid_on=lte.' + r.to); }
  ks.forEach(k => {
    const v = f[k]; if (!v) return;
    if (k === 'd' || k === 'from' || k === 'to') return;
    else if (k === 'method') out.push(pay + 'method=ilike.' + enc(v));   /* the sheet imports wrote some methods in other capitals */
    else if (k === 'st') out.push('nex_enrolments.stage=' + (v === '__none' ? 'is.null' : 'eq.' + enc(v)));   /* the enrolment is embedded in both kinds of list */
    else if (k === 'tag') out.push(que + 'queue_status=' + (v === '__none' ? 'is.null' : 'eq.' + enc(v)));
    else if (k === 'step') out.push(que + 'processing_step=eq.' + enc(v));
    else if (k === 'plc') { if (isQueue) out.push(pyPlcQ(v).slice(1)); }
    else if (k === 'by') out.push(v === 'import' ? pay + 'created_by=like.Import*' : v === 'yatra' ? (isQueue ? 'nex_payments.or=(created_by.is.null,created_by.not.like.Import*)' : 'and=(or(created_by.is.null,created_by.not.like.Import*))') : pay + 'created_by=eq.' + enc(v));   /* every import sets created_by to "Import ..." (ARCHITECTURE.md, Tagging imports); "and=" keeps clear of the search's own "or=" */
    else if (k === 'below') out.push((isQueue ? 'nex_enrolments.nex_students.' : 'nex_students.') + 'nex_student_paid.paid_total=lt.' + pyMinPaid());   /* the student's confirmed total (nex_student_paid), the same figure Placement uses */
  });
  return out.length ? '&' + out.join('&') : '';
}
const pyHas = (fq, path) => fq.indexOf('&' + path) >= 0;
/* All payments, To verify, Cash receipts, Unmatched and the Accounts review: the payment, its student (name and email), its enrolment (the status) and its queue rows.
   A Payment tag or Processing step filter goes on a second copy of the queue (qf:, !inner, id only), so the shown queue rows stay whole: a payment with two
   queue rows still shows "2 rows" (not one editable row) when only one of them matches. */
function pyTableSelect(fq) {
  const bel = pyHas(fq, 'nex_students.nex_student_paid.'), qf = pyHas(fq, 'qf.');
  return 'select=*,nex_students' + (bel ? '!inner(first_name,last_name,email,nex_student_paid!inner(paid_total))' : '(first_name,last_name,email)') +
    (PY.noE ? '' : ',nex_enrolments' + (pyHas(fq, 'nex_enrolments.') ? '!inner' : '') + '(id,stage' + (PS.plc ? ',placement_status' : '') + ')') +
    (PY.noQ ? '' : ',nex_payment_queue(id,queue_status,processing_step,updated_at,updated_by)') + (qf ? ',qf:nex_payment_queue!inner(id)' : '');
}
/* Drafts and Processed: the queue row, its payment, and the enrolment's student. The list is sorted by the payment's created_at or paid_on: a column it is sorted by has to be in this list, or the database refuses the whole read (31 Dec 2026) */
function pyQueueSelect(fq, drafts, noVoid, plcCol) {
  const payIn = drafts || noVoid || pyHas(fq, 'nex_payments.'), enrIn = pyHas(fq, 'nex_enrolments.'), bel = pyHas(fq, 'nex_enrolments.nex_students.nex_student_paid.');
  return 'select=*,nex_payments' + (payIn ? '!inner' : '') + '(id,amount,paid_on,created_at,created_by,payer_name,reference,method,student_id,verify_status,verified_at),nex_enrolments' + (enrIn ? '!inner' : '') + '(id,student_id,qualification_id,stage,fee' + plcCol + ',nex_students' + (bel ? '!inner' : '') + '(id,first_name,last_name,email' + (bel ? ',nex_student_paid!inner(paid_total)' : '') + '))';
}
/* Drafts is a work list: the payment verified last is first, whatever its payment date (Sanny, 2 Jan 2027: one just verified was lost in the middle). A payment verified the moment it was added has no
   verified time saved, so the time it was added counts. The database cannot sort by "one or the other", so a light list of every match (ids and two times) is sorted here and only the page on screen is read in full. */
const pyWhenIn = r => Date.parse((r.nex_payments || {}).verified_at || (r.nex_payments || {}).created_at || '') || 0;
const pyNewestIn = L => L.slice().sort((a, b) => pyWhenIn(b) - pyWhenIn(a) || String((b.nex_payments || {}).paid_on || '').localeCompare(String((a.nex_payments || {}).paid_on || '')) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
function pyQueueLight(full) { return full.replace('select=*,', 'select=id,created_at,').replace(/(nex_payments(?:!inner)?)\([^()]*\)/, '$1(verified_at,created_at,paid_on)').replace(/(nex_enrolments(?:!inner)?)\(.*?,(nex_students(?:!inner)?)\(id,first_name,last_name,email/, '$1(id,$2(id'); }
async function pyDraftPage(select, filters, from, to) {
  const all = await selPage('nex_payment_queue', pyQueueLight(select) + '&order=created_at.desc,id.asc' + filters, 0, 999);
  if (all.total > all.rows.length) return selPage('nex_payment_queue', select + '&order=nex_payments(verified_at).desc.nullslast,created_at.desc,id.asc' + filters, from, to);   /* more than one read can bring: the database sorts */
  const ids = pyNewestIn(all.rows).slice(from, to + 1).map(r => r.id); if (!ids.length) return { rows: [], total: all.total };
  const got = new Map((await sel('nex_payment_queue', select + filters + '&id=in.' + inList(ids))).map(r => [r.id, r]));
  return { rows: ids.map(i => got.get(i)).filter(Boolean), total: all.total };
}
/* the filters that are on, as removable chips: [keys it clears, words] */
function pyChips(view) {
  const f = PY.f[view] || {}, on = pyOn(view), out = [], q = on.indexOf('d') >= 0 ? pyQuickOf(f) : '';
  if (q && q !== 'custom') out.push([['d'], 'Paid: ' + PY_QUICK.find(x => x[0] === q)[1]]);
  else { if (f.from && on.indexOf('from') >= 0) out.push([['from'], 'Paid from ' + fmtDate(f.from)]); if (f.to && on.indexOf('to') >= 0) out.push([['to'], 'Paid up to ' + fmtDate(f.to)]); }
  on.forEach(k => {
    const v = f[k];
    if (k === 'method') out.push([[k], 'Method: ' + v]);
    else if (k === 'st') out.push([[k], 'Status: ' + (v === '__none' ? 'Not set' : statusLabel('enrolment', v))]);
    else if (k === 'tag') out.push([[k], payTagWord() + ': ' + (v === '__none' ? 'Not set' : payTagLabel(v))]);
    else if (k === 'step') out.push([[k], 'Application: ' + statusLabel('processing', v)]);
    else if (k === 'plc') out.push([[k], 'Placement: ' + (PY_PLC.find(x => x[0] === v) || [, v])[1]]);
    else if (k === 'by') out.push([[k], 'Recorded by: ' + ((PY_BY.find(x => x[0] === v) || [, v])[1])]);
    else if (k === 'below') out.push([[k], 'Paid below ' + money(pyMinPaid())]);
  });
  return out;
}
function pyChipsHtml(view) {
  const c = pyChips(view); if (!c.length) return '';
  return fpChips(c.map(([ks, t]) => [ks.join(','), t])).replace('data-fpclear', 'id="pyClr"');
}
/* the filter bar for one tab. Only the filters that make sense there are shown. On a phone it folds behind the Filters button (the chips stay in view). */
function pyFilterHtml(view) {
  const ks = pyKeys(view); if (!ks.length) return '';
  const f = pyF(view), has = k => ks.indexOf(k) >= 0, out = [];
  const fld = (l, h) => '<label class="nx-pyfl"><span>' + l + '</span>' + h + '</label>';
  const opt = (v, cur, l) => '<option value="' + esc(v) + '"' + (cur === v ? ' selected' : '') + '>' + esc(l) + '</option>';
  if (has('from')) {
    const qk = pyQuickOf(f), r = pyRange(f);   /* a quick pick shows its days in From and To; changing either turns it into dates chosen */
    out.push(fld('Paid', '<select class="nx-sel sm" id="pyQuick">' + opt('', qk, 'Any date') + PY_QUICK.map(([k, l]) => opt(k, qk, l)).join('') + (qk === 'custom' ? opt('custom', qk, 'Dates chosen') : '') + '</select>'));
    out.push(fld('From', '<input class="nx-in sm" type="date" id="pyFrom" value="' + esc(r.from) + '">'));
    out.push(fld('To', '<input class="nx-in sm" type="date" id="pyTo" value="' + esc(r.to) + '">'));
  }
  if (has('method')) out.push(fld('Method', '<select class="nx-sel sm" data-pf="method">' + selectOpts(payMethodOpts(), f.method || '', 'Any method') + '</select>'));
  if (has('st')) out.push(fld('Status', '<select class="nx-sel sm" data-pf="st">' + opt('', f.st || '', 'Any status') + opt('__none', f.st || '', 'Not set') + selectOpts(stageFilterOpts('student'), f.st || '') + '</select>'));
  if (has('tag')) out.push(fld(payTagWord(), '<select class="nx-sel sm" data-pf="tag">' + opt('', f.tag || '', PST.ok ? 'Any tag' : 'Any status') + opt('__none', f.tag || '', 'Not set') + selectOpts(payTagOpts(f.tag === '__none' ? '' : f.tag), f.tag || '') + '</select>'));
  if (has('step')) out.push(fld('Application', '<select class="nx-sel sm" data-pf="step">' + selectOpts(pyStepOpts(view), f.step || '', 'Any step') + '</select>'));
  if (has('plc')) out.push(fld('Placement', '<select class="nx-sel sm" data-pf="plc">' + selectOpts(PY_PLC.map(([id, label]) => ({ id, label })), f.plc || '', 'Any placement') + '</select>'));
  if (has('by')) out.push(fld('Recorded by', '<select class="nx-sel sm" data-pf="by">' + opt('', f.by || '', 'Anyone') + PY_BY.map(([k, l]) => opt(k, f.by || '', l)).join('') + ((REF.staff || []).length ? '<optgroup label="Staff">' + selectOpts(REF.staff, f.by || '') + '</optgroup>' : '') + '</select>'));
  if (has('below')) out.push('<label class="nx-check nx-pyfck"><input type="checkbox" data-pf="below"' + (f.below ? ' checked' : '') + '> <span>Has paid under ' + money(pyMinPaid()) + ' in total</span></label>');
  return fpBox('pyFpop', out.join('')) + '<div class="nx-toolbar nx-pychips" id="pyChips" role="group" aria-label="Filters on">' + pyChipsHtml(view) + '</div>';
}

/* A payment on an enrolment that already has earlier payments is an instalment, so it goes to the queue as one rather than as a problem. */
async function queuePayment(enrolmentId, paymentId) {
  let later = false; try { later = (await count('nex_payments', 'enrolment_id=eq.' + enrolmentId + '&id=neq.' + paymentId + '&verify_status=neq.rejected')) > 0; } catch (e) {}
  const row = { enrolment_id: enrolmentId, payment_id: paymentId, processing_step: 'draft_not_made', updated_by: ME.name };
  if (later) row.queue_status = 'instalment';
  await ins('nex_payment_queue', row, true).catch(() => {});
}

/* The Payments search. The database does the filtering, never the 50 rows on screen. Typing a name finds payments and queue
   rows by who paid, the reference, and the student's name or email (every word typed must match the first name, last name or
   email, so "sam kar" works). Returns { filter, capped }: filter is the "&or=(...)" to add to the query (null = nothing matches);
   capped is true when more people matched than one query can carry, so the page can tell the person to type more. */
const PY_CAP = { people: 60, pays: 60, enrols: 100 };
async function pySearchFilter(q, view) {
  const enc = encodeURIComponent, list = ids => '(' + ids.join(',') + ')';
  const words = q.split(/\s+/).filter(Boolean).slice(0, 4);
  const who = 'payer_name.ilike.*' + enc(q) + '*,reference.ilike.*' + enc(q) + '*';
  const tableView = ['unmatched', 'all', 'verify', 'cash', 'autoreview'].indexOf(view) >= 0;
  let capped = false, people = [];
  if (view !== 'unmatched') {   /* an unmatched payment has no student, so only who paid and the reference can match there */
    const two = await ctReady();
    const and = words.map(w => 'or(first_name.ilike.*' + enc(w) + '*,last_name.ilike.*' + enc(w) + '*,email.ilike.*' + enc(w) + '*' + (two ? ',email2.ilike.*' + enc(w) + '*' : '') + ')').join(',');
    people = await sel('nex_students', 'select=id&and=(' + and + ')&limit=' + (PY_CAP.people + 1));
    if (people.length > PY_CAP.people) { capped = true; people = people.slice(0, PY_CAP.people); }
  }
  const pids = people.map(p => p.id);
  if (tableView) return { filter: '&or=(' + who + (pids.length ? ',student_id.in.' + list(pids) : '') + ')', capped };
  /* the queue is keyed by payment and enrolment, so turn the matches into those ids */
  let pays = await sel('nex_payments', 'select=id&or=(' + who + ')&limit=' + (PY_CAP.pays + 1));
  if (pays.length > PY_CAP.pays) { capped = true; pays = pays.slice(0, PY_CAP.pays); }
  let enrols = pids.length ? await sel('nex_enrolments', 'select=id&student_id=in.' + list(pids) + '&limit=' + (PY_CAP.enrols + 1)) : [];
  if (enrols.length > PY_CAP.enrols) { capped = true; enrols = enrols.slice(0, PY_CAP.enrols); }
  const parts = [];
  if (pays.length) parts.push('payment_id.in.' + list(pays.map(x => x.id)));
  if (enrols.length) parts.push('enrolment_id.in.' + list(enrols.map(x => x.id)));
  return { filter: parts.length ? '&or=(' + parts.join(',') + ')' : null, capped };
}

function bindPayments() {
  pyMenuInit(); pyStWatch();
  pyHashWrite();
  const body = $('#pyBody'); let rowsCache = [], seq = 0;
  const load = async () => {
    $$('body > .nx-rowmenu-l').forEach(x => x.remove());   /* a list left open in <body> by a redraw */
    holdBody(body);
    if (!pyQueueView(PY.view)) PY_SEL.clear();   /* tick boxes are on Drafts and Processed only; there a redraw keeps them (pyBulkBind drops the rows no longer on the page) */
    const tok = ++PY.tok, readAt = Date.now(), mine = ++seq;   /* a slow answer to an older search must not overwrite a newer one */
    try {
      const q = safeQ(PY.q); let rows, total, capNote = false;
      const from = PY.page * PY.size, to = from + PY.size - 1, filtered = !!(q || pyOn(PY.view).length);
      if (PY.view === 'transfers') {   /* requests to move a payment to another student: admins check them */
        await pyTransfers(body, () => mine === seq, load);
        if (mine === seq) { $('#pyFoot').innerHTML = '<span></span>'; setTimeout(() => pmTransfersSettle(body), 60); }
        return;
      }
      if (['unmatched', 'all', 'verify', 'cash', 'autoreview'].indexOf(PY.view) >= 0) {
        const fq = pyFilterQ(PY.view, false);
        const sel0 = pyTableSelect(fq);
        let query = sel0 + '&order=paid_on.desc.nullslast,created_at.desc,id.asc';   /* the newest payment date is first on every tab (Sanny, 31 Dec 2026, after a morning of sorting by the date added); on one day, the one added last is first.  the student's name: a moved payment shows the student it now belongs to */
        const vq = payVoidQ(PAYM.col);   /* All payments shows voided ones (greyed); every other list leaves them out */
        if (PY.view === 'unmatched') query += '&student_id=is.null' + vq;
        if (PY.view === 'verify') query += '&verify_status=eq.pending_verification' + vq;
        if (PY.view === 'cash') query += '&handover_status=eq.awaiting' + vq;
        if (PY.view === 'autoreview') query += '&' + PAY_AUTO_Q + vq;
        query += fq;
        if (q) { const s = await pySearchFilter(q, PY.view); capNote = s.capped; query += s.filter; }
        try { ({ rows, total } = await selPage('nex_payments', query, from, to)); }
        catch (e) {   /* the queue (or the enrolment) could not be joined to the payment: show the list without those columns rather than nothing */
          if (e && (e.status === 400 || e.status === 300) && !PY.noE && /relationship/i.test(e.message || '') && /nex_enrolments/.test(e.message)) {
            PY.noE = true; const fq2 = pyFilterQ(PY.view, false);   /* a Status filter goes with the column: the bar, the chips and the address lose it too */
            if (fq2 !== fq) { delete pyF(PY.view).st; fdraw(); pyHashWrite(); }
            ({ rows, total } = await selPage('nex_payments', pyTableSelect(fq2) + query.slice(sel0.length).replace(fq, () => fq2), from, to));
          } else
          if (e && e.status === 400 && !PY.noQ && !pyHas(fq, 'qf.') && /relationship|nex_payment_queue/i.test(e.message || '')) { PY.noQ = true; ({ rows, total } = await selPage('nex_payments', pyTableSelect(fq) + query.slice(sel0.length), from, to)); }
          else throw e;
        }
        if (mine !== seq) return;
        if (PD.find && await pdTurn(rows, query, () => mine === seq)) return load();
        if (mine !== seq) return;
        rowsCache = rows; pyStCatchUp(rows, readAt); if (tok === PY.tok) PY.rows = rows;
        const evs = PAYM.ok && rows.length ? await pmNewest(rows.map(r => r.id)).catch(() => ({})) : {};   /* the newest history entry of each payment: it decides Restore and Move back */
        if (PAYT.ok && rows.length) await pmPendingOf(rows.map(r => r.id)).catch(() => ({}));   /* a payment waiting for a transfer check shows that instead of its buttons */
        await pdMarkPage(rows).catch(() => { PD.by = {}; });
        if (mine !== seq) return;
        body.innerHTML = rows.length ? (PY.view === 'autoreview' ? '<div class="nx-autobar"><span>A hub admin added these and they were verified at once. Check each against the bank statement or the cash, then acknowledge it.</span><button class="nx-btn sm primary' + lockCls(canVerify()) + '" id="pyAckAll"' + lockIf(canVerify(), LOCK.verify) + '>' + lockIco(canVerify()) + 'Acknowledge all shown (' + Math.min(rows.length, PY_ACK_MAX) + ')</button></div>' : '') + '<div class="nx-tablewrap"><table class="nx-table tight nx-pytable"><thead><tr><th class="c-date">Date</th><th class="c-stu">Student</th><th class="c-by">Added by</th><th class="nx-r c-amt">Amount</th><th class="c-q">Status</th><th class="c-step">Application</th><th class="c-stat">Payment check</th><th class="c-act"><span class="nx-sr">Actions</span></th></tr></thead><tbody>' +
          rows.map(p => pyTableRow(p, PY.view, evs[p.id])).join('') + '</tbody></table></div>' : empty(filtered ? 'Nothing matches' : PY.view === 'unmatched' ? 'Every payment is linked to a student' : PY.view === 'verify' ? 'Nothing waiting for verification' : PY.view === 'autoreview' ? 'Nothing to review' : PY.view === 'cash' ? 'No cash receipts waiting for a check' : 'No payments found', filtered ? 'No payments match your search or filters.' : '');
      } else {
        await psReady();   /* its answer is PS.ready (the First Aid columns); Placement status needs only PS.plc, so read that flag */
        const plcCol = PS.plc ? ',placement_status' : '';   /* the drawer shows the enrolment's Placement status (read only) */
        const drafts = PY.view === 'drafts';   /* Drafts: confirmed payments only, so the payment is embedded as !inner and filtered */
        const noVoid = PAYM.col && !drafts;   /* Processed leaves out voided payments (the Drafts filter already needs a confirmed payment) */
        const fq = pyFilterQ(PY.view, true);
        const qSel = pyQueueSelect(fq, drafts, noVoid, plcCol), qOrd = '&order=nex_payments(paid_on).desc.nullslast,nex_payments(created_at).desc.nullslast,created_at.desc,id.asc';   /* Processed: by the payment date, as on the other tabs. Drafts: pyDraftPage */
        let query = '';
        if (drafts) query += '&' + payQueueFilter(PY.sub);
        else query += '&processing_step=eq.processed' + (noVoid ? '&nex_payments.voided_at=is.null' : '');
        query += fq;
        /* the search runs in the database (not on the 50 rows on screen), so the counts and the page buttons stay right */
        let noMatch = false;
        if (q) { const s = await pySearchFilter(q, PY.view); capNote = s.capped; if (s.filter) query += s.filter; else noMatch = true; }
        if (noMatch) { rows = []; total = 0; } else ({ rows, total } = drafts ? await pyDraftPage(qSel, query, from, to) : await selPage('nex_payment_queue', qSel + qOrd + query, from, to));
        if (mine !== seq) return;
        if (PAYT.ok && rows.length) await pmPendingOf(rows.map(r => r.payment_id).filter(Boolean)).catch(() => ({}));   /* a payment waiting for a transfer check cannot be changed: its row has no edit and no tick box */
        if (mine !== seq) return;
        const gsz = {};
        if (PY.view === 'drafts' && PY.sub === 'new') { rows = pyGroup(rows); rows.forEach(r => { if (r.enrolment_id) gsz[r.enrolment_id] = (gsz[r.enrolment_id] || 0) + 1; }); }   /* payments of one enrolment sit together: they are processed together */
        rowsCache = rows; pyStCatchUp(rows, readAt); if (tok === PY.tok) PY.rows = rows;
        /* the tick boxes and the bulk bar, for the people who can change the queue. Someone who cannot sees the boxes greyed, with the reason. */
        const chk = rows.some(r => ['edit', 'locked'].indexOf(pyInlineState(r.nex_payments, [r])) >= 0), bulk = chk && canEditPay();
        pySelPrune(bulk ? rows : []);
        body.innerHTML = rows.length ? (bulk ? pyBulkHtml() : '') + '<div class="nx-tablewrap"><table class="nx-table tight nx-pytable nx-pyq"><thead><tr>' + (chk ? '<th class="nx-chk">' + pySelAllHtml(bulk) + '</th>' : '') + '<th class="c-date">Date</th><th class="c-stu">Student</th><th class="c-by">Added by</th><th class="nx-r c-amt">Amount</th><th class="c-q">Status</th><th class="c-step">Application</th><th class="c-stat">Updated</th></tr></thead><tbody>' +
          rows.map(r => pyQueueRow(r, rows, gsz, chk)).join('') + '</tbody></table></div>' : empty('Nothing here', filtered ? 'No entries match your search or filters.' : PY.view === 'drafts' && PY.sub === 'ready' ? 'Nothing is ready to process.' : PY.view === 'drafts' ? 'No new drafts.' : 'No entries in this list.');
        /* a click on the row opens the drawer; a click on a list, tick box or link in it does not */
        $$('.nx-tr', body).forEach(tr => tr.onclick = e => { if (e.target.closest && e.target.closest('select,input,label,a,button')) return; openQueueDrawer(rowsCache.find(x => x.id === tr.dataset.id), load); });
        if (bulk) pyBulkBind(body, rowsCache);
      }
      $$('select[data-qe]', body).forEach(s => { s.onclick = e => e.stopPropagation(); pyPick(s, () => pyInlineSave(s, load)); });
      pyStBind(body, load);
      const fromN = total ? from + 1 : 0, toN = from + rows.length;
      $('#pyFoot').innerHTML = '<span>' + (total != null ? (total ? fromN + '–' + toN + ' of ' + total.toLocaleString('en-AU') : '') : rows.length + ' shown') + (capNote ? ' · Many people match. Type more of the name to narrow it down.' : '') + '</span><span class="nx-btnrow"><button class="nx-btn sm" id="pyPrev"' + (PY.page ? '' : ' disabled') + '>Previous</button><button class="nx-btn sm" id="pyNext"' + (total != null && toN >= total ? ' disabled' : '') + '>Next</button></span>';
      $('#pyPrev').onclick = () => { PY.page--; PY_SEL.clear(); load(); }; $('#pyNext').onclick = () => { PY.page++; PY_SEL.clear(); load(); };
      $$('[data-link]', body).forEach(b => b.onclick = () => linkPayment(rowsCache.find(x => x.id === b.dataset.link)));
      $$('[data-editpay]', body).forEach(b => b.onclick = () => editPayment(rowsCache.find(x => x.id === b.dataset.editpay), load));
      $$('[data-vok]', body).forEach(b => b.onclick = () => verifyPayment(rowsCache.find(x => x.id === b.dataset.vok), 'confirmed', load));
      $$('[data-vno]', body).forEach(b => b.onclick = () => verifyPayment(rowsCache.find(x => x.id === b.dataset.vno), 'rejected', load));
      $$('[data-hand]', body).forEach(b => b.onclick = () => handoverCheck(rowsCache.find(x => x.id === b.dataset.hand), load));
      pmBind(body, id => rowsCache.find(x => x.id === id), load); pmSettle(body, true); pdPoint(body);
      $$('[data-ack]', body).forEach(b => b.onclick = () => autoAckOne([b.dataset.ack]));
      $$('[data-nf]', body).forEach(b => b.onclick = () => autoNotFound(rowsCache.find(x => x.id === b.dataset.nf), load));
      if ($('#pyAckAll')) $('#pyAckAll').onclick = () => autoAckAll(rowsCache.slice(0, PY_ACK_MAX), load);
    } catch (e) { body.innerHTML = empty('Could not load payments', e.message); }
  };
  /* ----- the filters: a change saves into PY.f[view], writes the address and loads the list again ----- */
  const fset = (k, v) => { const f = pyF(PY.view); if (v) f[k] = v; else delete f[k]; };
  const fsync = () => {   /* the chips, the Filters count and the quick dates follow the filters; the controls themselves are not drawn again, so typing a date is not cut short */
    const c = $('#pyChips'); if (c) { c.innerHTML = pyChipsHtml(PY.view); chipBind(); }
    const l = $('#pyFiltBtn span'); if (l) l.textContent = fpLabel(pyChips(PY.view).length);
    const qk = $('#pyQuick'), f = pyF(PY.view), r = pyRange(f);
    if (qk) { const k = pyQuickOf(f); if (k === 'custom' && !$('option[value="custom"]', qk)) qk.insertAdjacentHTML('beforeend', '<option value="custom">Dates chosen</option>'); qk.value = k; }
    const fr = $('#pyFrom'), tt = $('#pyTo'); if (fr && fr.value !== r.from) fr.value = r.from; if (tt && tt.value !== r.to) tt.value = r.to;
  };
  const fchanged = () => { PY.page = 0; PY.sel = null; PY_SEL.clear(); $('#pyDrawer').hidden = true; fsync(); pyHashWrite(); load(); };
  const fdraw = focusKey => {   /* the whole bar, for a new tab (each tab has its own filters) or after a chip is removed */
    const box = $('#pyFbox'); if (!box) return;
    box.innerHTML = pyFilterHtml(PY.view); fbind();
    const fb = $('#pyFiltBtn'); if (fb) fb.hidden = !pyKeys(PY.view).length;
    const l = $('#pyFiltBtn span'); if (l) l.textContent = fpLabel(pyChips(PY.view).length);
    if (focusKey) { const el = FP.open === 'pyFpop' ? $('select,input', box) : $(focusKey, box) || $('#pyClr', box) || fb; if (el) el.focus({ preventScroll: true }); }
  };
  const chipBind = () => {
    $$('#pyChips [data-clr]').forEach((b, i) => b.onclick = () => { b.dataset.clr.split(',').forEach(k => fset(k, '')); PY.page = 0; PY.sel = null; PY_SEL.clear(); $('#pyDrawer').hidden = true; fdraw('#pyChips [data-clr]'); pyHashWrite(); load(); });
    const c = $('#pyClr'); if (c) c.onclick = clearAll;
  };
  const clearAll = () => { PY.f[PY.view] = {}; PY.page = 0; PY.sel = null; PY_SEL.clear(); $('#pyDrawer').hidden = true; fdraw('#pyClr'); pyHashWrite(); load(); };
  const fbind = () => {
    const box = $('#pyFbox'); if (!box) return;
    $$('[data-pf]', box).forEach(el => el.onchange = () => { fset(el.dataset.pf, el.type === 'checkbox' ? (el.checked ? '1' : '') : el.value); fchanged(); });
    const qk = $('#pyQuick'); if (qk) qk.onchange = () => { if (qk.value === 'custom') return; pyDateSet(pyF(PY.view), 'd', qk.value); fchanged(); };
    [['from', '#pyFrom'], ['to', '#pyTo']].forEach(([k, id]) => { const el = $(id, box); if (el) el.onchange = () => { const v = /^\d{4}-\d{2}-\d{2}$/.test(el.value) ? el.value : ''; if (!pyDateSet(pyF(PY.view), k, v)) return; fchanged(); }; });
    chipBind(); fpBind('pyFpop', clearAll);
  };
  fbind();
  const subRow = () => {   /* New and Ready to Process are there only while Drafts is open */
    const cur = $('#pySub');
    if (PY.view !== 'drafts') { if (cur) cur.remove(); return; }
    if (cur) return;
    $('#pySubRow').insertAdjacentHTML('afterbegin', pySubHtml());
    tabIcons($('#view'));   /* the same icons as on the first draw, so the words do not shift */
    bindSub();
  };
  const bindSub = () => {
    $$('#pySub button').forEach(b => b.onclick = () => { PY.sub = b.dataset.sub; PY.page = 0; PY.sel = null; PY_SEL.clear(); $('#pyDrawer').hidden = true; $$('#pySub button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); fdraw(); pyHashWrite(); load(); });   /* Ready to Process has no step filter: the bar is drawn again */
  };
  $$('#pySeg button').forEach(b => b.onclick = () => { PY.view = b.dataset.v; PY.page = 0; PY.sel = null; PY_SEL.clear(); $('#pyDrawer').hidden = true; $('#pyQ').hidden = PY.view === 'transfers'; $$('#pySeg button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); subRow(); fdraw(); pyHashWrite(); load(); });
  bindSub();
  if ($('#pyReview')) $('#pyReview').onclick = () => { PY.view = 'autoreview'; PY.page = 0; PY.sel = null; pyHashWrite(); render(); };
  let t = 0; $('#pyQ').addEventListener('input', e => { clearTimeout(t); t = setTimeout(() => { PY.q = e.target.value; PY.page = 0; PY_SEL.clear(); load(); }, 300); });
  if ($('#pyAdd')) $('#pyAdd').onclick = () => payWhich();
  PY.reload = load; PY.panel = null; PY.later = 0;   /* a redraw closes the side panel */
  viewWait(load().then(() => { setTimeout(pmTickTransfers, 60); }));
}

/* ---------- rows ---------- */
/* the method under the amount, only when it is not the usual bank transfer */
const pyMethodLine = m => m && !/bank/i.test(m) ? '<div class="nx-pymeth">' + esc(m) + '</div>' : '';
/* can this row's payment tag and Application be changed right here? qr = the payment's queue rows.
   none: not in the queue. many: more than one row (open the student). ro: voided, or waiting for a transfer check (frozen). locked: the person's role cannot. edit: yes. */
function pyInlineState(p, qr) {
  const n = (qr || []).length;
  if (!n) return 'none';
  if (n > 1) return 'many';
  if (!p || p.voided_at || pmPendingFor(p.id)) return 'ro';
  return canEditPay() ? 'edit' : 'locked';
}
/* the payment tag (beside the amount) or the Application of one queue row: a list to change it, greyed for a role that cannot, or the plain label */
function pyQSel(q, k, st, who) {
  const ctx = k === 'queue_status' ? 'payment_queue' : 'processing', tag = k === 'queue_status', cur = q[k] || '', lbl = (tag ? payTagWord() : 'Application') + (who ? ' for ' + who : '');
  if (st !== 'edit' && st !== 'locked') return cur ? (tag ? payTagPill(cur) : pill(ctx, cur)) : tag ? '' : '<span class="nx-muted">Not set</span>';
  let list = tag ? payTagOpts(cur) : opts(ctx, true);
  if (cur && !list.some(o => o.key === cur)) list = list.concat(opts(ctx, false).filter(o => o.key === cur).concat(opts(ctx, false).some(o => o.key === cur) ? [] : [{ key: cur, label: statusLabel(ctx, cur) }]));   /* a retired value stays readable */
  const ok = st === 'edit', why = payLockWhy(LOCK.pay);   /* a view-only account hears that it is view-only, whatever its team */
  return '<select class="nx-sel sm ' + (tag ? pyTagCls(cur) : 'nx-pyqe') + lockCls(ok) + '" data-qe="' + esc(q.id) + '" data-qf="' + k + '" data-old="' + esc(cur) + '" aria-label="' + esc(ok ? lbl : lbl + ' (' + why + ')') + '"' + (ok ? '' : ' disabled title="' + esc(why) + '"') + '>' + selectOpts(list, cur, tag ? pyTagBlank(cur) : !cur ? 'Not set' : null) + '</select>';
}
/* the tag in a row is a small pill-like list. With no tag it reads "Add tag" and stays out of sight until the row is pointed at or reached by keyboard (always there on touch), so a list of plain payments is calm. */
const pyTagBlank = cur => !PST.ok ? 'Not set' : cur ? 'No tag' : 'Add tag';
const pyTagCls = k => 'nx-pytag' + (k ? ' ' + ((TONE.payment_queue || {})[k] || 'mute') : ' is-blank');
const pyNa = (t, tip) => '<span class="nx-pyna"' + (tip ? ' title="' + esc(tip) + '"' : '') + '>' + t + '</span>';
/* ---------- the status: nex_enrolments.stage, one per enrolment, so it reads the same on every payment of it ---------- */
const pyPayOf = r => r && 'payment_id' in r ? r.nex_payments || {} : r;   /* a row of Drafts or Processed is a queue row; on the other lists it is the payment itself */
/* none: no enrolment. ro: a plain word (the database cannot save it from here yet, a status Payments does not change, a payment that does not count or waits for a transfer check). locked: the role cannot. edit: yes. */
function pyStState(p, e) {
  if (!e || !e.id) return 'none';
  if (!PST.ok || !p || p.voided_at || p.verify_status === 'rejected' || pmPendingFor(p.id)) return 'ro';
  if (e.stage && e.stage !== 'processed' && !PAY_PICK.includes(e.stage)) return 'ro';
  return canEditPay() ? 'edit' : 'locked';
}
/* the status as a list of the four Payments may set (a student at Processed shows that too, and can be moved back), or as a word */
function pyStSel(p, e, who, id) {
  const st = pyStState(p, e), cur = (e && e.stage) || '';
  if (st === 'none') return payClass(p) ? '<span class="nx-tag part" title="For a class or renewal. It does not count towards a course.">Class or renewal</span>' : pyNa('Not linked', 'This payment is not linked to an enrolment');
  if (st === 'ro') return cur ? pill('enrolment', cur) : '<span class="nx-muted">Not set</span>';
  const ok = st === 'edit', why = payLockWhy(LOCK.pay), lbl = 'Status' + (who ? ' for ' + who : ''), list = payPickOpts();
  if (cur && !list.some(o => o.key === cur)) list.push({ key: cur, label: statusLabel('enrolment', cur) });
  return '<select class="nx-sel sm nx-pyqe' + lockCls(ok) + '"' + (id ? ' id="' + id + '"' : '') + ' data-st="' + esc(e.id) + '" data-old="' + esc(cur) + '" aria-label="' + esc(ok ? lbl : lbl + ' (' + why + ')') + '"' + (ok ? '' : ' disabled title="' + esc(why) + '"') + '>' + selectOpts(list, cur, cur ? null : 'Not set') + '</select>';
}
/* Placement status under it: view only, one small word (it is changed on the student page) */
const pyPlcWord = e => e && e.id && PS.plc ? '<div class="nx-pyplc">Placement: ' + esc((PLC_STATUS.find(o => o.key === (e.placement_status || 'plc_nyc')) || { label: statusLabel('placement_queue', e.placement_status) }).label) + '</div>' : '';
const pyStInner = r => { const p = pyPayOf(r), e = r.nex_enrolments; return pyStSel(p, e, 'payment_id' in r ? (e && e.nex_students ? fullName(e.nex_students) : p.payer_name || '') : pyStuName(p)) + pyPlcWord(e); };
/* the Status cell of a row. data-ste: the enrolment, so a change repaints every row of it (pyStPaint) */
function pyStCell(r) {
  if (PY.noE && !('payment_id' in r)) return '<td data-l="Status">' + pyNa('–') + '</td>';   /* the enrolment was not read */
  const e = r.nex_enrolments;
  return '<td data-l="Status"' + (e && e.id ? ' data-ste="' + esc(e.id) + '" data-rid="' + esc(r.id) + '"' : '') + '>' + pyStInner(r) + '</td>';
}
/* the amount, and on a small line under it the method when it is not a bank transfer and the payment tag. qr = the payment's queue rows: the tag shows when there is exactly one */
function pyAmtCell(p, qr) {
  const st = pyInlineState(p, qr), tag = Array.isArray(qr) && qr.length === 1 ? pyQSel(qr[0], 'queue_status', st, pyStuName(p) || '') : '';
  return '<td class="nx-money nx-r" data-l="Amount"><div class="nx-pyamt"><span>' + money(p.amount) + '</span><div class="nx-pyamt2">' + pyMethodLine(p.method) + tag + '</div></div></td>';
}
/* the Application cell of a payment row (All payments and the other table lists) */
function pyStepCell(p) {
  const qr = p.nex_payment_queue, st = pyInlineState(p, qr);
  return '<td data-l="Application">' + (!Array.isArray(qr) ? pyNa('–') : st === 'none' ? pyNa('Not in queue') : st === 'many' ? pyNa(qr.length + ' rows', 'This payment has ' + qr.length + ' queue rows. Open the student to see them.') : pyQSel(qr[0], 'processing_step', st, pyStuName(p))) + '</td>';
}
/* What the database last answered for each enrolment. A list that started reading before a save finished holds the old status, so the answers that came after it started are put over it (as DOC_DONE does for documents). */
const PY_ST = { done: [], busy: {} };
const PY_ST_WAIT = 20000;
function pyStCatchUp(rows, readAt) { PY_ST.done.forEach(a => { if (a.at >= readAt) rows.forEach(r => { if (r.nex_enrolments && r.nex_enrolments.id === a.id) r.nex_enrolments.stage = a.stage; }); }); }
/* save a status for one or more enrolments: [{ id, from }] in, one { id, ok, changed, stage, reason } each back. The stage is what the database ended on.
   Saves of the same enrolment wait for each other, in the order they were made: the next one starts from the answer of the one before, so a person's own quick second change is not taken for someone else's.
   carry: what the next save may start from. Nothing when someone else changed it: then the next one is refused too. */
async function pyStSet(items, stage) {
  const before = items.map(x => PY_ST.busy[x.id] || null), carry = {}; let free;
  const slow = msg => Object.assign(new Error(msg), { unknown: true, title: 'Not known whether it saved' });
  const turn = new Promise(res => { free = res; }); items.forEach(x => { PY_ST.busy[x.id] = turn; });   /* the place in the queue is taken at once */
  try {
    const was = await Promise.all(before);
    if (was.some(w => w && w.unknown)) { carry.unknown = true; throw new Error('The change before this one got no answer, so this one was not sent. Check the status first.'); }
    const send = items.map((x, i) => ({ id: x.id, from: was[i] && x.id in was[i] ? was[i][x.id] : x.from }));
    send.forEach((x, i) => { if (was[i] && x.id in was[i]) carry[x.id] = x.from; });   /* if this one fails, the one before still stands */
    /* a request that gets no answer is stopped, so it cannot hold up the next change of these enrolments. It may still have reached the database: nobody can say, and the person is told so. */
    let res, tm = 0, late = false; const stop = new AbortController();
    const limit = new Promise((_, no) => { tm = setTimeout(() => { late = true; stop.abort(); no(new Error('late')); }, PY_ST_WAIT); });
    try { res = await Promise.race([api('rpc/nex_pay_set_status', { method: 'POST', body: { p_items: send, p_stage: stage }, signal: stop.signal }).then(x => x.json()), limit]); }
    catch (e) { if (late) { carry.unknown = true; throw slow('Yatra got no answer after ' + PY_ST_WAIT / 1000 + ' seconds, so it is not known whether the status was saved. The list is loading again: check the status before you change it.'); } if (e && e.status === 404) { payStatusReset(); throw new Error('The status cannot be changed from Payments at the moment. Reload the page, or change it on the student page.'); } throw e; }
    finally { clearTimeout(tm); }
    const at = Date.now();
    res.forEach(r => {
      const x = send.find(y => y.id === r.id); if (r.stage === undefined || !x) return;
      if (r.ok || (r.stage || null) === (x.from || null)) carry[r.id] = r.stage || null; else delete carry[r.id];
      PY_ST.done.push({ id: r.id, stage: r.stage, at }); if (PY_ST.done.length > 400) PY_ST.done.shift();
    });
    return res;
  } finally { items.forEach(x => { if (PY_ST.busy[x.id] === turn) delete PY_ST.busy[x.id]; }); free(carry); }
}
/* every row of that enrolment on screen, and the open panel, show the new status */
function pyStPaint(enrId, stage) {
  PY.rows.concat(PY.panel || []).forEach(r => { if (r.nex_enrolments && r.nex_enrolments.id === enrId) r.nex_enrolments.stage = stage; });
  $$('#pyBody [data-ste]').forEach(td => {
    if (td.dataset.ste !== enrId) return;
    const r = PY.rows.find(x => x.id === td.dataset.rid); if (!r) return;
    const s0 = $('select', td), at = document.activeElement;
    if (s0 && s0 === at && !s0.disabled && pyStKeep(s0, pyStInner(r))) return;   /* the person is on this very list, perhaps with it open: it is brought up to date, not replaced */
    const mine = td.contains(at); td.innerHTML = pyStInner(r);
    const s = $('select', td); if (mine && s) s.focus({ preventScroll: true });
  });
  const box = $('#pdStBox'), pr = PY.panel; if (!box || !pr || box.dataset.ste !== enrId) return;
  const o = $('#pdStg'), pick = o && !o.disabled && o.value !== (o.dataset.old || '') ? o.value : '';   /* picked in the panel and not saved yet: it stays picked */
  box.innerHTML = pyStSel(pyPayOf(pr), pr.nex_enrolments, '', 'pdStg');
  const n = pick ? $('#pdStg') : null; if (n && n !== o && Array.from(n.options || []).some(x => x.value === pick)) n.value = pick;
}
function pyStKeep(s, html) {
  const t = document.createElement('div'); t.innerHTML = html; const n = $('select', t); if (!n || n.disabled) return false;
  const keys = x => Array.from(x.options).map(o => o.value).join(); if (keys(n) !== keys(s)) s.innerHTML = n.innerHTML;
  s.value = n.value; s.dataset.old = n.dataset.old; return true;
}
/* read one enrolment's status again and show it, when no save of it is running */
async function pyStRead(id) {
  try { const e = (await sel('nex_enrolments', 'select=id,stage&id=eq.' + id))[0]; if (!e || PY_ST.busy[id]) return; PY_ST.done.push({ id, stage: e.stage, at: Date.now() }); pyStPaint(id, e.stage); if ($('#pyBody')) pyStBind($('#pyBody'), PY.reload); } catch (e) {}
}
/* after a request with no answer: the list again, and the open panel's status */
function pyStAgain(reload) { const id = PY.panel && PY.panel.nex_enrolments && PY.panel.nex_enrolments.id, go = PY.reload || reload; if (go && ($('#pyBody') || !PY.reload)) go(); if (id) pyStRead(id); }
function pyStBind(root, reload) { $$('select[data-st]', root).forEach(s => { s.onclick = e => e.stopPropagation(); pyPick(s, () => pyStSave(s, reload)); }); }
/* after a status changed: paint it, wire the new lists, and load the list again when it is filtered by status (the row may leave it, or come back to it) */
function pyStShow(id, stage, reload, s) {
  pyStPaint(id, stage); const b = $('#pyBody'), again = PY.reload || reload; if (b) pyStBind(b, again);
  if (pyOn(PY.view).indexOf('st') >= 0 && (b || !PY.reload)) pyRedraw(s, again);
}
/* the person has moved on from s: something unsaved in the side panel, or the keyboard in a text box or another list of the page */
function pyMovedOn(s) {
  if (pyDirty()) return true;
  const a = document.activeElement;
  return !!(a && a !== s && !a.disabled && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && !/^(checkbox|radio|button|submit)$/.test(a.type || '') && a.closest && a.closest('main.nx-main'));
}
/* draw again after a row was saved. If the person has moved on, the redraw waits like a live refresh does (lvChanged, pyHolding); the saved row already shows the new value. null = it waits. */
function pyRedraw(s, draw) {
  if (typeof lvChanged !== 'function' || !pyMovedOn(s)) return draw();
  PY.later = Date.now(); lvChanged(); return null;
}
const PY_ST_NO = 'The status was not changed';
const pyStMoved = stage => 'Status saved. The application is already processed, so it moved on to ' + statusLabel('enrolment', stage) + '.';
/* put a status back (Undo). It says Undone only when the old one is really there again; otherwise it throws what the status is now, and why. */
async function pyStUndo(id, old, v, reload) {
  const no = (stage, why) => Object.assign(new Error((stage === undefined ? '' : 'It is now ' + (stage ? statusLabel('enrolment', stage) : 'not set') + '. ') + why), { title: 'The status was not put back' });
  while (PY_ST.busy[id]) await PY_ST.busy[id];   /* a newer choice may still be on its way: its answer decides */
  const last = PY_ST.done.filter(a => a.id === id).pop();
  if (last && (last.stage || '') !== v) throw no(last.stage, 'It was changed again after the change you wanted to undo.');
  let u; try { u = (await pyStSet([{ id, from: v }], old))[0] || {}; } catch (e) { if (e && e.unknown) { pyStAgain(reload); throw e; } throw no(undefined, e && e.message ? e.message : 'Try again.'); }
  if (u.stage !== undefined) pyStShow(id, u.stage, reload);
  if (!u.ok) throw no(u.stage, u.reason || 'Try again.');
  if ((u.stage || '') !== old) throw no(u.stage, u.stage === 'processed' ? 'The application is already marked Processed, so ' + statusLabel('enrolment', old) + ' moves on to Processed by itself.' : stageSaid(old, u.stage) ? 'The status follows the documents that are ticked.' : 'Yatra moved it on by itself.');
}
/* change one enrolment's status from a row. Undo puts the old one back the same way (only when Payments may set it). */
async function pyStSave(s, reload) {
  const id = s.dataset.st, old = s.dataset.old || '', v = s.value;
  if (!canEditPay()) { s.value = old; return showError(new Error(ME.viewOnly ? VIEW_ONLY_MSG : 'Only the Processing and Accounts teams can change the status from Payments.'), PY_ST_NO); }
  if (!v || v === old) { s.value = old; return; }
  const cell = s.closest && s.closest('td'), had = document.activeElement === s;
  const put = stage => { pyStShow(id, stage, reload, s); const n = had && cell && cell.isConnected ? $('select', cell) : null; if (n && pyFocusFree()) n.focus({ preventScroll: true }); };   /* the lists are drawn again, so the keyboard goes back to where it was */
  s.disabled = true; s.setAttribute('aria-busy', 'true');
  try {
    const r = (await pyStSet([{ id, from: old || null }], v))[0] || {};
    if (!r.ok) { s.value = old; if (r.stage !== undefined) put(r.stage); return showError(new Error(r.reason || 'Try again.'), PY_ST_NO); }
    put(r.stage);
    toast(r.stage === v ? 'Status saved' : stageSaid(v, r.stage) || pyStMoved(r.stage), false, r.changed && r.stage === v && PAY_PICK.includes(old) ? () => pyStUndo(id, old, v, reload) : false);
  } catch (e) {
    s.value = old; if (e && e.unknown) { showError(e, e.title); pyStAgain(reload); return; }
    showError(new Error('That did not save, so it is back as it was. ' + (e && e.message ? e.message : 'Try again.')), PY_ST_NO);
  }
  finally { s.disabled = false; s.removeAttribute('aria-busy'); }
}
/* nothing else has taken the keyboard */
const pyFocusFree = () => { const a = document.activeElement; return !a || a === document.body || !a.isConnected || a.disabled; };
/* A list in a row saves as soon as a choice is made. On a closed list the arrow keys and letters would step through the choices and the browser would report every step as a change, so those keys open the
   list instead, and the choice made in it is saved once, as with the mouse. A browser that cannot open a list from code keeps its own behaviour. */
const PY_OPEN_KEYS = /^(ArrowUp|ArrowDown|Home|End|PageUp|PageDown|Enter)$/;
function pyPick(s, save) {
  let open = false;   /* only for browsers without :open */
  const isOpen = () => { try { return s.matches(':open'); } catch (e) { return open; } };
  /* a redraw that takes away an open list makes the browser report the choice that was only pointed at: a moment later the list is gone from the page, and that is not a choice */
  s.onchange = () => { open = false; Promise.resolve().then(() => { if (s.isConnected !== false && (s.value || '') !== (s.dataset.old || '')) save(); }); };
  s.onblur = () => { open = false; }; s.onpointerdown = () => { open = !open; };
  s.onkeydown = e => {
    if (isOpen()) { if (/^(Enter|Escape|Tab)$/.test(e.key)) open = false; return; }
    if (e.ctrlKey || e.altKey || e.metaKey || !(PY_OPEN_KEYS.test(e.key) || e.key.length === 1) || typeof s.showPicker !== 'function') return;
    try { s.showPicker(); } catch (x) { return; }
    open = true; e.preventDefault();
  };
}
const pyPanelNow = () => ['#pdQs', '#pdSt', '#pdNote'].map(i => ($(i) || {}).value || '');   /* the panel's own fields; PY.was = how they were when it opened */
/* something in the open side panel is not saved yet */
function pyDirty() {
  const d = $('#pyDrawer'), sg = $('#pdStg'); if (!d || d.hidden || !PY.panel || !$('#pdNote')) return false;
  return pyPanelNow().some((v, i) => v !== PY.was[i]) || !!(sg && sg.value !== (sg.dataset.old || ''));
}
/* a live refresh waits (lvBusy, pl-live.js) for the panel, and one that was put off by pyRedraw also for where the keyboard is, a minute at most */
const pyHolding = () => pyDirty() || (PY.later > 0 && Date.now() - PY.later < 60000 && pyMovedOn(null));
/* a tag or Application saved in the row of the open panel: the panel follows, unless that field was changed there, so saving the panel does not put the old value back */
function pyPanelSync(id, k, old, v) {
  const r = PY.panel, i = k === 'queue_status' ? 0 : 1, f = $(i ? '#pdSt' : '#pdQs'); if (!r || r.id !== id) return;
  r[k] = v; if (f && f.value === old) { f.value = v || ''; PY.was[i] = f.value; }
}
/* while Payments is open, ask every two minutes whether the status can be saved from here. When the answer changes the page is drawn again, as soon as nothing is being typed or ticked. */
let PY_WATCH = 0;
function pyStWatch() {
  if (PY_WATCH) return;
  PY_WATCH = setInterval(() => { if (!document.hidden && $('#pyBody') && !(typeof HRS !== 'undefined' && HRS.locked)) pyStAsk(); }, PST_AGE) || 1;
}
async function pyStAsk() { const was = PST.ok; try { await payStatusReady(); } catch (e) { return; } if (PST.ok !== was && typeof lvChanged === 'function') { if (typeof LV !== 'undefined' && LV.reads) LV.reads.full = true; lvChanged(); } }   /* full: the rows are the same, the page is not */
/* marking the application Processed while the documents are not done: allowed, after a warning, and the status stays */
const pyStays = stage => PST.ok && PAY_STAYS.includes(stage || '');
const pyStayAsk = stage => 'Documents are still missing, so the status stays at ' + statusLabel('enrolment', stage) + '. It changes to Processed by itself once it is ' + statusLabel('enrolment', 'docs_completed') + '.';
const pyStuName = p => { const s = p && p.nex_students; return s && (s.first_name || s.last_name) ? fullName(s).trim() : pyName(p && p.payer_name); };
/* who put the payment into Yatra, and when. An import says so: nobody typed it in */
const pyByText = p => { const by = String(p.created_by || '').trim(), im = /^Import (\d{1,2} \w{3} \d{4})/.exec(by); return im ? ['Payment sheet', 'Imported ' + im[1]] : /^import/i.test(by) ? ['Payment sheet', 'Imported'] : [by || 'Not recorded', p.created_at ? new Date(p.created_at).toLocaleString('en-AU', { timeZone: TZ, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '']; };
const pyByCell = p => { const [n, w] = pyByText(p); return '<td class="nx-pyby" data-l="Added by"' + (p.created_at ? ' title="' + esc(fmtDT(p.created_at)) + '"' : '') + '><b>' + esc(n) + '</b>' + (w ? '<small>' + esc(w) + '</small>' : '') + '</td>'; };
function pyTableRow(p, view, ev) {
  return '<tr' + pyRowCls(p) + ' data-payrow="' + p.id + '"><td class="nx-nw" data-l="Date"' + (p.note ? ' title="' + esc(p.note) + '"' : '') + '>' + esc(fmtDate(p.paid_on)) + '</td><td data-l="Student">' + pyWho(p) + pyRefNote(p) + '</td>' + pyByCell(p) + pyAmtCell(p, p.nex_payment_queue) +
    pyStCell(p) + pyStepCell(p) + '<td data-l="Payment check">' + pyStatusCell(p) + '</td><td class="nx-acts">' + payActions(p, view, ev) + '</td></tr>';
}
/* a Drafts or Processed row: the student (name, email), paid, amount and payment tag, the status and the application (changeable here), and who changed it last */
function pyQueueRow(r, rows, gsz, chk) {
  const p = r.nex_payments || {}, e = r.nex_enrolments || {}, s = e.nex_students || null, nm = s ? fullName(s) : (p.payer_name || 'Unknown'), st = pyInlineState(p, [r]);
  const gn = r.enrolment_id ? gsz[r.enrolment_id] || 0 : 0, gfirst = gn > 1 && rows.findIndex(x => x.enrolment_id === r.enrolment_id) === rows.indexOf(r);
  return '<tr class="nx-tr ' + (PY.sel === r.id ? 'sel' : '') + (gn > 1 ? ' nx-grp' : '') + '" data-id="' + r.id + '">' +
    (chk ? '<td class="nx-chk">' + pySelBox(r, st, 'Select ' + nm + ', ' + money(p.amount) + ' paid ' + fmtDate(p.paid_on)) + '</td>' : '') +
    '<td class="nx-nw" data-l="Date">' + esc(fmtDate(p.paid_on)) + '</td>' +
    '<td data-l="Student"><div class="nx-pystu"><b>' + esc(nm) + '</b>' + (s ? pyMail(s.email) : '<div class="nx-pymail">Not matched</div>') + (gn > 1 ? '<span class="nx-grpcue">Same enrolment' + (gfirst ? ' · ' + gn + ' payments, processed together' : '') + '</span>' : '') + '</div></td>' +
    pyByCell(p) + pyAmtCell(Object.assign({}, p, { nex_students: s }), [r]) + pyStCell(r) + '<td data-l="Application"><div class="nx-pystep">' + pyQSel(r, 'processing_step', st, nm) + pyInstBadge(r) + '</div></td>' +
    '<td class="nx-nw" data-l="Updated" title="' + esc(fmtDT(r.updated_at)) + '">' + esc(fmtDate(r.updated_at)) + (r.updated_by ? '<div class="nx-pymail">' + esc(r.updated_by) + '</div>' : '') + '</td></tr>';
}
/* a row's tick box: live on a row that can be changed, greyed with the reason for someone whose role cannot (so they see the feature), none on a frozen row */
function pySelBox(r, st, lbl) {
  if (st === 'edit') return '<input type="checkbox" data-pysel="' + esc(r.id) + '"' + (PY_SEL.has(r.id) ? ' checked' : '') + ' aria-label="' + esc(lbl) + '">';
  if (st !== 'locked') return '';
  const why = payLockWhy(LOCK.pay);
  return '<input type="checkbox" class="is-locked" disabled title="' + esc(why) + '" aria-label="' + esc(lbl + ' (' + why + ')') + '">';
}
/* the tick box in the header: select every row on the page, or greyed with the reason */
function pySelAllHtml(ok) {
  if (ok) return '<input type="checkbox" id="pySelAll" aria-label="Select every row on this page">';
  const why = payLockWhy(LOCK.pay);
  return '<input type="checkbox" id="pySelAll" class="is-locked" disabled title="' + esc(why) + '" aria-label="' + esc('Select every row on this page (' + why + ')') + '">';
}
/* keep only the ticked rows that are on this page and can still be changed */
function pySelPrune(rows) {
  const ok = new Set((rows || []).filter(r => pyInlineState(r.nex_payments, [r]) === 'edit').map(r => r.id));
  Array.from(PY_SEL).forEach(id => { if (!ok.has(id)) PY_SEL.delete(id); });
}
const pySelText = n => n ? n + ' selected' : '';
/* change one row's payment tag or Application from its list. The toast offers Undo; a failed save puts the old value back and says why. */
async function pyInlineSave(s, reload) {
  const k = s.dataset.qf, old = s.dataset.old || '', v = s.value || null, tag = k === 'queue_status';
  if (!tag && k !== 'processing_step') return;
  if (!canEditPay()) { s.value = old; return showError(new Error(ME.viewOnly ? VIEW_ONLY_MSG : 'Only the Processing and Accounts teams can change the payment queue.')); }
  if (!tag && !v) { s.value = old; return; }
  const id = s.dataset.qe, row = PY.rows.find(r => r.id === id || (r.nex_payment_queue || []).some(q => q.id === id)), at = row && row.nex_enrolments ? row.nex_enrolments.stage : null;
  if (v === 'processed' && !tag && pyStays(at) && !(await confirmBox('Mark the application as Processed?', pyStayAsk(at), 'Mark as Processed'))) { s.value = old; return; }
  const had = document.activeElement === s; let drawn = null;
  s.disabled = true; s.setAttribute('aria-busy', 'true');
  try {
    await upd('nex_payment_queue', 'id=eq.' + id, tag ? { queue_status: v, updated_by: ME.name } : { processing_step: v, updated_by: ME.name });
    s.dataset.old = v || ''; if (tag) { s.className = 'nx-sel sm ' + pyTagCls(v); const o0 = s.options && s.options[0]; if (o0) o0.text = pyTagBlank(v); }
    if (row) { const q = row.id === id ? row : row.nex_payment_queue.find(x => x.id === id); q[k] = v; }
    pyPanelSync(id, k, old, v);
    toast((tag ? payTagWord() : 'Application') + ' saved', false, pyTagNoUndo(tag, old) ? false : undefined);
    if (!tag) drawn = pyRedraw(s, render);   /* the row may move to another list, and the tab counts and the status can change */
    else if (pyOn(PY.view).indexOf('tag') >= 0) drawn = pyRedraw(s, PY.reload || reload);
    if (!tag && drawn === null && row && row.nex_enrolments) pyStRead(row.nex_enrolments.id);   /* Processed can move the status: show that now */
  } catch (e) { s.value = old; showError(new Error('That did not save, so it is back as it was. ' + (e && e.message ? e.message : 'Try again.'))); }
  finally { s.disabled = false; s.removeAttribute('aria-busy'); }
  if (!had) return;
  if (drawn && drawn.then) await drawn.catch(() => {});
  const back = s.isConnected && !drawn ? s : $$('#pyBody select[data-qe]').find(x => x.dataset.qe === id && x.dataset.qf === k);
  if (back && pyFocusFree() && !modalStack.length) back.focus({ preventScroll: true });   /* the keyboard stays on this row's list */
}
/* No Undo when it would write a retired value (Issues, No docs, Evershine) back: the database would take that for an older tab picking it, and move the status. */
const pyTagNoUndo = (tag, old) => !!tag && PST.ok && PAY_TAG_OLD.includes(old || '');
/* ---------- bulk change on Drafts and Processed: tick rows, pick a status, an application step and/or a payment tag, Apply ---------- */
function pyBulkHtml() {
  const opt = (v, l) => '<option value="' + esc(v) + '">' + esc(l) + '</option>', n = PY_SEL.size;
  /* #pyBkN is the spoken count. It sits outside the bar, which is hidden until a row is ticked, so the first "1 selected" is announced too. */
  return '<span class="nx-sr" id="pyBkN" role="status" aria-live="polite">' + pySelText(n) + '</span>' +
    '<div class="nx-pybulk" id="pyBulk" role="group" aria-label="Change the ticked rows"' + (n ? '' : ' hidden') + '><b id="pyBkC" aria-hidden="true">' + pySelText(n) + '</b>' +
    (PST.ok ? '<label class="nx-pybk"><span>Set status</span><select class="nx-sel sm" id="pyBkSg">' + opt('__keep', 'Leave as is') + selectOpts(payPickOpts(), '') + '</select></label>' : '') +
    '<label class="nx-pybk"><span>Set application</span><select class="nx-sel sm" id="pyBkSt">' + opt('__keep', 'Leave as is') + selectOpts(opts('processing', true), '') + '</select></label>' +
    '<label class="nx-pybk"><span>Set ' + payTagWord().toLowerCase() + '</span><select class="nx-sel sm" id="pyBkQs">' + opt('__keep', 'Leave as is') + opt('__none', PST.ok ? 'No tag' : 'Not set') + selectOpts(payTagOpts(), '') + '</select></label>' +
    '<button type="button" class="nx-btn sm primary" id="pyBkGo">Apply</button><button type="button" class="nx-btn sm quiet" id="pyBkClr">Clear</button></div>';
}
/* what Apply sends to the queue rows: '__keep' leaves that column alone, '__none' clears the payment tag. null when nothing is picked. */
function pyBulkPatch(qsV, stV) {
  const p = {};
  if (qsV && qsV !== '__keep') p.queue_status = qsV === '__none' ? null : qsV;
  if (stV && stV !== '__keep') p.processing_step = stV;
  return Object.keys(p).length ? p : null;
}
/* zz_queue_sibling_processed: when a row becomes Processed, the other unfinished rows of the SAME enrolment become Processed too */
const pyBulkAsk = n => 'This marks ' + n + ' rows as Processed. Any other drafts of the same enrolments become Processed too, because an application is processed as a whole.';
/* the ticked rows as enrolments, each once, for nex_pay_set_status. unlinked: rows with no enrolment. */
function pyBulkItems(rows) {
  const items = [], names = {}, unlinked = [];
  rows.forEach(r => { const e = r.nex_enrolments, nm = e && e.nex_students ? fullName(e.nex_students) : (r.nex_payments || {}).payer_name || 'Unknown';
    if (!e || !e.id) unlinked.push([nm, 'This payment is not linked to an enrolment.']); else if (!names[e.id]) { names[e.id] = nm; items.push({ id: e.id, from: e.stage || null }); } });
  return { items, names, unlinked };
}
/* ids = the ticked queue rows, patch = the queue change (or null), stage = the status (or ''), rows = those rows. The status goes first, so Docs completed and Processed together end at Processed. */
async function pyBulkApply(ids, patch, stage, rows) {
  if (!canEditPay()) { showError(new Error(ME.viewOnly ? VIEW_ONLY_MSG : 'Only the Processing and Accounts teams can change the payment queue.')); return false; }
  if (!ids.length || (!patch && !stage)) return false;
  rows = rows || [];
  if (patch && patch.processing_step === 'processed') {
    const stay = pyBulkItems(rows).items.filter(x => pyStays(stage || x.from)).length;
    if ((ids.length > 1 || stay) && !(await confirmBox(ids.length > 1 ? 'Mark ' + ids.length + ' rows as Processed?' : 'Mark the application as Processed?', (ids.length > 1 ? pyBulkAsk(ids.length) : '') + (stay ? (ids.length > 1 ? ' ' : '') + pyBulkStay(stay) : ''), 'Mark as Processed'))) return false;
  }
  let nSt = 0, nDocs = 0, skipped = [], left = 0;
  if (stage) {
    const b = pyBulkItems(rows), res = b.items.length ? await pyStSet(b.items, stage) : [];
    nSt = res.filter(r => r.ok).length; nDocs = res.filter(r => r.ok && stageSaid(stage, r.stage)).length;
    skipped = b.unlinked.concat(b.items.filter(x => !(res.find(r => r.id === x.id) || {}).ok).map(x => [b.names[x.id], (res.find(r => r.id === x.id) || {}).reason || 'It did not save. Try again.']));
    if (patch) {   /* what was asked for goes together: a payment whose status was refused keeps its application and tag too */
      const yes = new Set(res.filter(r => r.ok).map(r => r.id)), n0 = ids.length;
      ids = rows.filter(r => ids.indexOf(r.id) >= 0 && r.nex_enrolments && yes.has(r.nex_enrolments.id)).map(r => r.id); left = n0 - ids.length;
    }
  }
  let said = stage && nSt ? 'Status saved for ' + nSt + (nSt === 1 ? ' enrolment' : ' enrolments') + (nDocs ? ' (' + nDocs + ' went by the documents ticked)' : '') : '', bad = '';
  if (patch && ids.length) {
    try {
      const done = await updAll('nex_payment_queue', 'id=in.' + inList(ids), Object.assign({}, patch, { updated_by: ME.name }));
      const n = Array.isArray(done) ? done.length : 0;   /* the rows the database changed: RLS can let fewer through than were ticked */
      if (n < ids.length) bad = pyBulkSaid(n, ids.length); else said = said ? said + ' · ' + pyBulkSaid(n, ids.length) : pyBulkSaid(n, ids.length);
    } catch (e) { if (!nSt) throw e; bad = 'The status was saved, but the application and tag were not. ' + (e && e.message ? e.message : 'Try again.'); }
  }
  if (said) toast(said, false, patch && 'queue_status' in patch && rows.some(r => pyTagNoUndo(true, r.queue_status)) ? false : undefined);
  if (skipped.length || bad) pySkipped(skipped, bad, left > 0);
  return true;
}
const pyBulkStay = n => (n === 1 ? '1 enrolment still has documents missing, so its status stays as it is. It changes' : n + ' enrolments still have documents missing, so their status stays as it is. It changes') + ' to Processed by itself once it is ' + statusLabel('enrolment', 'docs_completed') + '.';
/* what a bulk change left out, by name, with the reason */
function pySkipped(list, bad, whole) {
  return openModal({ title: list.length ? list.length + (list.length === 1 ? ' status was not changed' : ' statuses were not changed') : 'Not everything was changed', noFocus: true,
    body: (whole ? '<p style="margin:0 0 10px">Their application and payment tag were left as they were too.</p>' : '') + (bad ? '<p role="alert" style="margin:0 0 10px">' + esc(bad) + '</p>' : '') + (list.length ? '<ul class="nx-list nx-pyskip">' + list.map(([n, why]) => '<li><span><b>' + esc(n) + '</b><small>' + esc(why) + '</small></span></li>').join('') + '</ul>' : ''),
    buttons: [{ label: 'OK', primary: true, close: true }] });
}
function pyBulkSaid(n, asked) {
  if (n >= asked) return n === 1 ? '1 row changed' : n + ' rows changed';
  const left = asked - n;
  return n + ' of ' + asked + ' rows changed. ' + left + (left === 1 ? ' row was' : ' rows were') + ' not changed: you may not have permission, or someone else changed ' + (left === 1 ? 'it' : 'them') + ' first. Check the list.';
}
function pyBulkBind(body, rows) {
  const bar = $('#pyBulk', body), all = $('#pySelAll', body), boxes = $$('[data-pysel]', body);
  /* a redraw (a live refresh, a save) keeps the ticks: tick the boxes again and drop the ids that are no longer on the page */
  const here = new Set(boxes.map(c => c.dataset.pysel));
  Array.from(PY_SEL).forEach(id => { if (!here.has(id)) PY_SEL.delete(id); });
  boxes.forEach(c => { c.checked = PY_SEL.has(c.dataset.pysel); });
  let allSt = 'none';   /* none, some or all ticked. Kept here: the browser clears the dash before onchange runs, so it cannot be read there. */
  const sync = () => {
    const n = PY_SEL.size, t = pySelText(n), live = $('#pyBkN', body); bar.hidden = !n; $('#pyBkC', bar).textContent = t;
    if (live && live.textContent !== t) live.textContent = t;
    const on = boxes.filter(c => PY_SEL.has(c.dataset.pysel)).length;
    allSt = !on ? 'none' : on === boxes.length ? 'all' : 'some';
    if (all) { all.checked = allSt === 'all'; all.indeterminate = allSt === 'some'; }
  };
  boxes.forEach(c => { c.onclick = e => e.stopPropagation(); c.onchange = () => { if (c.checked) PY_SEL.add(c.dataset.pysel); else PY_SEL.delete(c.dataset.pysel); sync(); }; });
  if (all) all.onchange = () => { const tick = allSt === 'none'; boxes.forEach(c => { c.checked = tick; if (tick) PY_SEL.add(c.dataset.pysel); else PY_SEL.delete(c.dataset.pysel); }); sync(); };   /* none ticked: tick all; some (a dash) or all: clear them */
  $('#pyBkClr', bar).onclick = () => { PY_SEL.clear(); boxes.forEach(c => { c.checked = false; }); sync(); };
  const go = $('#pyBkGo', bar);
  go.onclick = async () => {
    const ids = rows.filter(r => PY_SEL.has(r.id) && pyInlineState(r.nex_payments, [r]) === 'edit').map(r => r.id), patch = pyBulkPatch($('#pyBkQs', bar).value, $('#pyBkSt', bar).value), sg = $('#pyBkSg', bar), stage = sg && sg.value !== '__keep' ? sg.value : '';
    if (!patch && !stage) return showError(new Error('Pick what to change first.'), 'Nothing to apply');
    go.disabled = true;
    try { if (await pyBulkApply(ids, patch, stage, rows.filter(r => ids.indexOf(r.id) >= 0))) { PY_SEL.clear(); render(); } }
    catch (e) { if (e && e.unknown) { showError(e, e.title); pyStAgain(); } else showError(new Error('Nothing was changed. ' + (e && e.message ? e.message : 'Try again.'))); }
    finally { go.disabled = false; }
  };
  sync();
}

function openQueueDrawer(r, reload) {
  if (!r) return;
  PY.sel = r.id; PY.panel = r; $$('#pyBody .nx-tr').forEach(tr => tr.classList.toggle('sel', tr.dataset.id === r.id));
  const p = r.nex_payments || {}, e = r.nex_enrolments || {}, s = e.nex_students || null;
  const d = $('#pyDrawer'); d.hidden = false;
  d.innerHTML = '<div class="nx-card"><div class="nx-card-h"><h3>' + esc(s ? fullName(s) : (p.payer_name || 'Payment')) + '</h3><button class="nx-btn quiet icon" id="pdX" aria-label="Close">' + ico('x') + '</button></div><div class="nx-card-b" style="display:flex;flex-direction:column;gap:14px">' +
    '<div><div class="nx-lbl">Payment</div><div class="nx-big">' + money(p.amount) + '</div><div class="nx-muted">' + esc(fmtDate(p.paid_on)) + (p.method ? ' · ' + esc(p.method) : '') + (p.reference ? ' · ' + esc(p.reference) : '') + '</div></div>' +
    '<div id="pdStage"><div class="nx-lbl">Status</div><div id="pdStBox"' + (e.id ? ' data-ste="' + esc(e.id) + '"' : '') + '>' + pyStSel(p, r.nex_enrolments, '', 'pdStg') + '</div>' + (e.id ? '<div class="nx-help">' + (PST.ok ? 'The same status as on the student page.' : 'When this payment is marked Processed, the status moves to Processed too, if it is at Checklist sent, Incomplete docs or Docs completed and the student has paid $200 by then.') + '</div>' : '') + '</div>' +
    (PS.plc ? '<div id="pdStatusRO"><div class="nx-lbl">Placement status</div>' + (e.id ? '<div>' + (e.placement_status ? pill('placement_queue', e.placement_status) : '<span class="nx-muted">Not decided</span>') + '</div><div class="nx-help">Set on the student\u2019s Enrolments and payments tab, not here.</div>' : '<div class="nx-muted">Not linked to an enrolment</div>') + '</div>' : '') +
    '<div><label class="nx-lbl" for="pdQs">' + payTagWord() + '</label><select class="nx-sel" id="pdQs">' + selectOpts(payTagOpts(r.queue_status), r.queue_status, PST.ok ? 'No tag' : 'Not set') + '</select></div>' +
    '<div><label class="nx-lbl" for="pdSt">Application</label><select class="nx-sel" id="pdSt">' + selectOpts(opts('processing', true), r.processing_step) + '</select></div>' +
    '<div><label class="nx-lbl" for="pdNote">Note</label><textarea class="nx-ta" id="pdNote">' + esc(r.note || '') + '</textarea></div>' +
    '<div class="nx-btnrow">' + '<button class="nx-btn primary' + lockCls(canPay()) + '" id="pdSave"' + lockIf(canPay(), LOCK.pay) + '>' + lockIco(canPay()) + 'Save</button>' + (s ? '<a class="nx-btn" href="#/students/' + s.id + '">Open student</a>' + (/@/.test(s.email || '') ? '<button type="button" class="nx-btn" data-cm="' + esc(s.email) + '">' + ico('copy') + 'Copy email</button>' : '') : '<button class="nx-btn' + lockCls(canPay()) + '" id="pdLink"' + lockIf(canPay(), LOCK.pay) + '>' + lockIco(canPay()) + 'Link to student</button>') + '</div>' + (canPay() ? '' : '<div class="nx-help nx-lockhelp">' + lockSvg() + 'Only the Processing and Accounts teams can change payments.</div>') + '<div class="nx-err" id="pdErr"></div></div></div>';
  PY.was = pyPanelNow();
  if (!canPay()) $$('#pdStg, #pdQs, #pdSt, #pdAs, #pdNote', d).forEach(x => { x.disabled = true; });
  $('#pdX').onclick = () => { d.hidden = true; PY.sel = null; PY.panel = null; $$('#pyBody .nx-tr').forEach(tr => tr.classList.remove('sel')); };
  if ($('#pdSave')) $('#pdSave').onclick = async () => {
    if (!canPay()) return;
    const sg = $('#pdStg'), want = sg && !sg.disabled && sg.value && sg.value !== (sg.dataset.old || '') ? sg.value : '', patch = {};
    [['queue_status', '#pdQs'], ['processing_step', '#pdSt'], ['note', '#pdNote']].forEach(([k, i]) => { const v = $(i).value.trim() || null; if (v !== (r[k] || null)) patch[k] = v; });   /* only what was changed is sent */
    const some = Object.keys(patch).length > 0, at = want || e.stage;
    if (!want && !some) return toast('Nothing changed');
    if (patch.processing_step === 'processed' && pyStays(at) && !(await confirmBox('Mark the application as Processed?', pyStayAsk(at), 'Mark as Processed'))) return;
    const btn = $('#pdSave'); btn.disabled = true; let saved = false;
    try {
      if (want) {
        const x = (await pyStSet([{ id: e.id, from: sg.dataset.old || null }], want))[0] || {};
        if (x.stage !== undefined) { sg.dataset.old = sg.value; pyStPaint(e.id, x.stage); pyStBind($('#pyBody'), reload); }
        if (!x.ok) return showError(new Error(x.reason || 'Try again.'), PY_ST_NO);
        saved = true;
      }
      if (some) await upd('nex_payment_queue', 'id=eq.' + r.id, Object.assign({}, patch, { updated_by: ME.name }));
      toast('Saved', false, pyTagNoUndo('queue_status' in patch, r.queue_status) ? false : undefined); d.hidden = true; PY.sel = null; PY.panel = null; render();
    } catch (err) {   /* the panel stays open with everything typed in it. A status that was saved shows as saved, so pressing Save again sends only the rest. */
      if (err && err.unknown) { showError(err, err.title); pyStAgain(reload); return; }
      const why = err && err.message ? err.message : 'Try again.';
      showError(new Error(saved ? 'The status was saved. The rest was not, and is still here in the panel. ' + why : 'That did not save. ' + why), saved ? 'Not everything was saved' : 'Not saved');
    } finally { btn.disabled = false; }
  };
  const lk = $('#pdLink'); if (lk) lk.onclick = () => linkPayment(p, r);
}

/* linking is the moment an unmatched payment starts to count for someone: the same question */
function pdConfirmLink(st, hit, over) {
  return new Promise(res => { let ok = false; const m = openModal({ title: hit.length ? 'This student already has this payment' : 'Check the amount', noFocus: true, onClose() { if (!ok) res(false); },
    body: (hit.length ? '<p class="nx-pdlead">' + esc(fullName(st)) + ' already has the same amount, at most ' + PD_DAYS + ' days apart:</p>' + pdList(hit, true) + '<p class="nx-help">If it is the same money, do not link it.' + (canVoidPay() ? ' Void it instead.' : ' Ask an admin to void it.') + '</p>' : '<p style="margin:0">' + pdOverText(over) + '</p>'),
    buttons: [{ label: 'Don’t link it', close: true }, { label: hit.length ? 'It’s a different payment, link it' : 'It’s right, link it', primary: true, run: () => { ok = true; res(true); } }] });
    pdWire(m.el, hit, () => { m.close(); render(); }); });
}
function linkPayment(p, queueRow) {
  if (!p) return;
  if (!canPay()) return toast('Only the Processing and Accounts teams can link a payment.', true);
  pickStudent('Link payment to a student', async st => {
    try {
      const en = await sel('nex_enrolments', 'select=id,qualification_id,year,stage&student_id=eq.' + st.id + '&deleted_at=is.null&order=enrolled_on.desc.nullslast');
      const finish = async enrId => {
        const as = Object.assign({}, p, { student_id: st.id, enrolment_id: enrId, payer_name: p.payer_name || fullName(st) }), hit = await pdFind(as), over = hit.length ? null : await pdOver(as);
        if ((hit.length || over) && !await pdConfirmLink(st, hit, over)) return;
        if (!await shOk(as, 'Yes, link it')) return;
        const lp = await upd('nex_payments', 'id=eq.' + p.id, { student_id: st.id, enrolment_id: enrId });
        cashMailAfter([lp]);
        if (queueRow) await upd('nex_payment_queue', 'id=eq.' + queueRow.id, { enrolment_id: enrId, updated_by: ME.name });
        toast('Linked to ' + fullName(st)); render();
      };
      if (en.length <= 1) return finish(en[0] ? en[0].id : null);
      const m = openModal({ title: 'Which enrolment?', footer: false, body: '<div class="nx-sel-opt">' + en.map(e => '<button type="button" class="nx-pick" data-id="' + e.id + '"><span><b>' + esc(qualName(e.qualification_id) || 'Enrolment') + '</b><small>' + esc(e.year || '') + ' · ' + esc(statusLabel('enrolment', e.stage)) + '</small></span><span class="nx-tag">Choose</span></button>').join('') + '</div>' });
      $$('.nx-pick', m.el).forEach(b => b.onclick = async () => { m.close(); try { await finish(b.dataset.id); } catch (err) { toast(err.message, true); } });
    } catch (err) { toast(err.message, true); }
  }, p.payer_name || '');
}

/* fix a payment that was keyed or imported wrongly (date, amount, method, reference, note). The toast offers Undo; the change is kept in the audit trail. */
async function editPayment(p, after) {
  if (!p) return;
  if (!canEditPay()) return toast(ME.viewOnly ? VIEW_ONLY_MSG : 'Only the Processing and Accounts teams can edit a payment.', true);
  const f = [
    { k: 'paid_on', label: 'Payment date', type: 'date', value: p.paid_on || '', required: true },
    { k: 'amount', label: 'Amount ($)', type: 'number', value: p.amount, required: true },
    { k: 'amount_help', type: 'help', text: 'Check the amount against the payment processing sheet before you change it.' },
    { k: 'method', label: 'Method', type: 'select', options: payMethodOpts(), value: p.method || '', blank: 'Not set' },
    { k: 'reference', label: 'Reference', value: p.reference || '', placeholder: 'Bank reference or receipt' }, { k: 'note', label: 'Note', value: p.note || '' }];
  /* a payment on no course can be marked as class or renewal money here, or put back. One on a course is changed with Move. */
  let was = null;
  if (await vsReady() && p.student_id && !p.enrolment_id) {
    let l = []; try { l = vsVisitOpts(await sel('nex_class_bookings', 'select=id,status,sections,nex_class_sessions(class_date,kind)&student_id=eq.' + p.student_id), true); } catch (e) { l = null; }
    if (l) {
      was = payClass(p) ? (p.booking_id ? 'class:' + p.booking_id : 'class') : '';
      if (was.startsWith('class:') && !l.some(x => x.id === was)) l.push({ id: was, label: 'The class or renewal it is on now' });
      f.unshift({ k: 'pay_what', label: 'What is it for?', type: 'select', options: l.concat([{ id: 'class', label: 'Another class or renewal' }]), value: was, blank: 'A course (not linked yet)', full: true, help: 'Class and renewal money does not count towards a course.' });
    }
  }
  const m = formModal('Edit payment · ' + (p.payer_name || 'payment'), f, async v => {
    const patch = {};
    if (v.paid_on && v.paid_on !== p.paid_on) patch.paid_on = v.paid_on;
    if (v.amount !== '' && v.amount != null && Number(v.amount) !== Number(p.amount)) { if (!(Number(v.amount) > 0)) throw new Error('Enter an amount above $0.'); patch.amount = Number(v.amount); }
    if ((v.method || null) !== (p.method || null)) patch.method = v.method || null;
    if ((v.reference || null) !== (p.reference || null)) patch.reference = v.reference || null;
    if ((v.note || null) !== (p.note || null)) patch.note = v.note || null;
    if (was !== null && (v.pay_what || '') !== was) { const w = vsPayFor(v.pay_what); patch.pay_for = w.pay_for || null; patch.booking_id = w.booking_id || null; }
    if (!Object.keys(patch).length) return toast('Nothing changed');
    await upd('nex_payments', 'id=eq.' + p.id, patch);
    toast('Payment updated'); if (after) after(); else render();
  }, 'Save changes');
  pmEditExtras(m, p);
  return m;
}
/* Void and Delete for good live here, inside Edit, for admins only (and only once the database has them). Each closes this dialog and opens its own confirmation. */
function pmEditExtras(m, p) {
  if (!m || !m.el || !PAYM.ok || !canVoidPay() || !p || p.voided_at) return;
  const box = document.createElement('div'); box.className = 'nx-pmedx';
  box.innerHTML = '<div class="nx-pmedx-h">Take this payment out</div><p class="nx-help">Void keeps it on record, greyed out, and it stops counting. Delete for good erases it (a copy stays in the history). Admins only.</p>' +
    '<div class="nx-btnrow"><button type="button" class="nx-btn sm quiet nx-pmbad" data-pmx="void">Void payment…</button><button type="button" class="nx-btn sm quiet nx-pmbad" data-pmx="del">Delete for good…</button></div>';
  const form = $('.nx-form', m.el); (form ? form.parentElement : $('.modal-b', m.el)).appendChild(box);
  $$('[data-pmx]', box).forEach(b => b.onclick = () => { const k = b.dataset.pmx; m.close(); setTimeout(() => { if (k === 'void') pmVoid(p); else pmDelete(p); }, 160); });   /* after this dialog has faded, so the focus returns cleanly */
}
/* a voided payment: Delete for good, behind More */
function pmVoidedMore(p) {
  if (!canVoidPay() || !p) return;
  const m = openModal({ title: 'Voided payment', body: pmLead('This payment is voided and does not count. Restore it to count it again, or delete it for good.'),
    buttons: [{ label: 'Close', close: true }, { label: 'Delete for good…', cls: 'nx-danger', run: async mm => { setTimeout(() => pmDelete(p), 160); } }] });
  return m;
}

/* ---------- Record payment: Same date or Free date (Sanny, 31 Dec 2026) ----------
   Both open the same form. Same date: the date and method are picked once and stay for every payment until Done; the form empties and stays open after each save. Free date: the form as it always was. */
const PAYR = { mode: 'same', date: '', method: '', day: '', ids: [], run: 0 };   /* kept while the page is open, so the next time starts where this one ended */
function payWhich() {
  PAYR.run++;
  let mode = PAYR.mode;
  const m = openModal({ title: 'Record payment', noFocus: true, body: '<div class="nx-paytwo" role="radiogroup" aria-label="How are the dates?">' +
      [['same', 'Same date', 'Several payments from one day. Pick the date and method once.'], ['free', 'Free date', 'Any date. Pick the date and method on the payment, as you do now.']].map(([k, l, s]) => '<button type="button" role="radio" data-md="' + k + '"><b>' + l + '</b><small>' + s + '</small></button>').join('') + '</div>' +
      '<div class="nx-form nx-paysame">' + fieldHtml({ k: 'same_date', label: 'Payment date', type: 'date', value: (PAYR.day === sydToday() && PAYR.date) || sydToday(), required: true }) + fieldHtml({ k: 'same_method', label: 'Method', type: 'select', options: payMethodOpts(), value: PAYR.method, blank: 'Choose', required: true }) + '</div>',
    buttons: [{ label: 'Cancel', close: true }, { label: 'Continue', primary: true, run: async mm => {
      if (mode === 'same') {
        const d = $('#f_same_date', mm.el).value, w = $('#f_same_method', mm.el).value;
        if (!d) throw fieldError('#f_same_date', 'Choose the payment date.'); if (!w) throw fieldError('#f_same_method', 'Choose the method.');
        PAYR.date = d; PAYR.method = w; PAYR.day = sydToday();   /* remembered for today only */
      }
      PAYR.mode = mode; PAYR.ids = []; mm.close(); globalAddPayment(mode === 'same'); return false;
    } }] });
  const bs = $$('[data-md]', m.el), draw = () => { bs.forEach(b => { const on = b.dataset.md === mode; b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; }); $('.nx-paysame', m.el).hidden = mode !== 'same'; };
  bs.forEach((b, i) => { b.onclick = () => { mode = b.dataset.md; draw(); }; b.onkeydown = e => { if (!/^Arrow/.test(e.key)) return; e.preventDefault(); const o = bs[1 - i]; o.click(); o.focus(); }; });
  draw(); setTimeout(() => { const b = bs.find(x => x.tabIndex === 0); if (b && !m.gone) b.focus({ preventScroll: true }); }, 40);
  return m;
}
/* the next payment of a Same date run: the form opens again, after the cash receipt question when there is one. Not if they have gone to another page meanwhile. */
async function payAgain(said, pays) {
  const run = PAYR.run, at = location.hash.split('?')[0]; await cashMailAfter(pays);
  while (modalStack.length) await new Promise(r => setTimeout(r, 150));
  if (location.hash.split('?')[0] === at && !HRS.locked && PAYR.run === run) globalAddPayment(true, said);   /* they pressed Record payment again meanwhile: that one wins */
}
function globalAddPayment(same, said) {
  /* one form: type the student's phone or email (or name). If they are already in Yatra their details fill in and the payment goes against their enrolment. */
  const f = [
    { k: 'payer_name', label: 'Student name', placeholder: 'Start typing their name' }, { k: 'phone', label: 'Phone', type: 'tel' },
    { k: 'email', label: 'Email', type: 'email' }, { k: 'amount', label: 'Amount ($)', type: 'number', required: true },
    { k: 'enrolment_id', label: 'Enrolment', type: 'select', options: [], blank: 'Choose the enrolment', full: true },
    { k: 'paid_on', label: 'Payment date', type: 'date', value: sydToday(), required: true },
    { k: 'method', label: 'Method', type: 'select', options: payMethodOpts(), blank: 'Choose', required: true },
    { k: 'method_help', type: 'help', text: payMethodHelp() },
    { k: 'reference', label: 'Reference', placeholder: 'Bank reference or receipt' }, { k: 'note', label: 'Note' }, splitField, ...payFoundFields(true),
    { k: 'closed_ok', type: 'check', label: 'I understand and want to add it', full: true, help: ENR_CLOSED_WARN }];   /* shown only when the chosen enrolment is closed */
  /* saved: a Same date run goes on to the next payment, anything else closes as before */
  const done = async (pays, name, msg, counts) => {
    render(); const shut = m.gone;   /* closed while it was saving: saved, and the form does not come back */
    if (!same || shut) { cashMailAfter(pays); if (msg) toast(msg); return; }
    const amt = payCents(pays.reduce((t, p) => t + Number((p && p.amount) || 0), 0)); const p0 = pays[0] || {}; PAYR.date = p0.paid_on || PAYR.date; PAYR.method = p0.method || PAYR.method;
    if (counts) { PAYR.ids.push(...pays.map(p => p.id)); if (pays.length === 1) toast('Payment recorded' + (name ? ' for ' + name : '')); }   /* the toast carries Undo, as before */
    let so = '';   /* counted from the database: one that was undone is not in the total */
    if (PAYR.ids.length) try { const l = await sel('nex_payments', 'select=amount&id=in.' + inList(PAYR.ids)); if (l.length) so = l.length + (l.length === 1 ? ' payment' : ' payments') + ' so far, ' + money(payCents(l.reduce((t, p) => t + Number(p.amount || 0), 0))) + '. '; } catch (e) {}
    m.close(); payAgain('Saved ' + money(amt) + (name ? ' for ' + name : '') + '. ' + (msg ? msg + ' ' : '') + so + 'Add the next one, or press Done.', pays); return false;
  };
  let lk = null, enrP = null, enr = [], visits = [];   /* visits: their renewals and class visits, in the same list as the courses */
  const oneEnr = () => (enr.length === 1 && !visits.length ? enr[0].id : '');
  const m = formModal('Record payment', f, async v1 => {
    for (let w = null; enrP && w !== enrP;) { w = enrP; await w; }   /* their courses are still loading: never save without them */
    v1.enrolment_id = $('#f_enrolment_id', m.el).value || null; v1.closed_ok = $('#f_closed_ok', m.el).checked;   /* read again: the list may have filled in meanwhile */
    const { split_on, ...v0 } = v1, st = lk ? lk.get() : null, { pay: v, found, extra: nf } = payFoundRead(v0);
    if (st && found === 'student') throw fieldError('#f_found', 'You picked ' + fullName(st) + '. Press Not them first, or choose Yes.');
    if (!st && !v.payer_name) throw new Error('Enter the name of the person paying, or find them by phone or email.');
    if (st && enr.length + visits.length > 1 && !v.enrolment_id) { const e = $('#f_enrolment_id', m.el); if (e) e.setAttribute('aria-invalid', 'true'); throw new Error(visits.length ? 'Choose what this payment is for.' : 'This student has more than one enrolment. Choose which one the payment is for.'); }
    const visit = !!st && vsIsClassPick(v.enrolment_id), enrolmentId = st && !visit ? (v.enrolment_id || oneEnr() || null) : null;
    if (visit && split_on) throw fieldError('#f_enrolment_id', 'Class and renewal money is saved one person at a time. Untick the shared payment and record each person on their own.');
    const { phone, email, enrolment_id, closed_ok, ...pay } = v;
    if (enrolmentId && enrClosed(enr.find(x => x.id === enrolmentId)) && !closed_ok) throw fieldError('#f_closed_ok', 'Tick the box to add a payment to a closed enrolment.');
    const row = Object.assign(pay, { payer_name: pay.payer_name || fullName(st), student_id: st ? st.id : null, enrolment_id: enrolmentId, created_by: ME.name }, nf, visit ? vsPayFor(v.enrolment_id) : {});
    if (split_on) {
      if (found !== 'yes') throw fieldError('#f_found', 'A payment for more than one person can only be saved as found. Record each person on their own instead.');
      const all = await splitSave(m, row, splitRead(m, v.amount), true); if (all === false) return false;
      return done(all, all.length + ' people', '', true);
    }
    if (found !== 'money' && !await pdAsk(m, row)) return false;
    const p = await ins('nex_payments', row);
    if (enrolmentId && found !== 'money') await queuePayment(enrolmentId, p.id);
    if (payFoundSaved(found, p)) return same && p && p.verify_status === 'rejected' ? done([p], st ? fullName(st) : p.payer_name, 'It is under Not received and does not count as paid.', false) : render();
    if (same) return done([p], st ? fullName(st) : p.payer_name, st ? (p.verify_status === 'pending_verification' ? 'It waits as Pending verification.' : '') : 'It is under Unmatched until someone links it.', true);
    return done([p], '', p && p.auto_verified && st ? payDoneMsg(v.method, p) : st ? payDoneMsg(v.method, p).replace(/^Payment recorded/, 'Payment recorded for ' + fullName(st)) : 'Payment recorded. It is under Unmatched until someone links it to a student.', true);
  }, 'Save payment', (said ? '<div class="nx-paysaid" role="status">' + esc(said) + '</div>' : '') + (same ? '<div class="nx-paybar1"><span>Same date: <b>' + esc(fmtDate(PAYR.date)) + ', ' + esc(PAYR.method) + '</b></span><button type="button" class="nx-btn sm" data-paychg>Change</button></div>' : '') + idBoxHtml('Start with the student’s name (or their phone or email). If they are already in Yatra, pick them and their details and enrolment fill in. Otherwise the payment is saved unmatched and can be linked later.'), { hold: true });
  payFoundWire(m);
  if (same) {
    m.again = said => { PAYR.date = $('#f_paid_on', m.el).value || PAYR.date; PAYR.method = $('#f_method', m.el).value || PAYR.method; render(); m.close(); payAgain(said + ' Add the next one, or press Done.', []); };   /* the payment was already here and was verified instead: the run carries on with the same date */
    /* Done with a payment still typed in: ask, so the last one is never lost */
    const leave = m.leave; let asking = false;
    m.leave = async () => { if (m.saving || !$('#f_amount', m.el).value.trim()) return leave(); if (asking) return; asking = true; try { if (await confirmBox('This payment is not saved', 'You typed an amount and have not pressed Save payment. Close without saving it?', 'Close without saving')) leave(); } finally { asking = false; } };
    const d = $('#f_paid_on', m.el), w = $('#f_method', m.el), lockd = on => [d, w].forEach(e => { e.disabled = on; }); d.value = PAYR.date; w.value = PAYR.method; lockd(true);
    if (said) { $$('.modal', m.el).concat(m.el).forEach(e => { e.style.animation = 'none'; }); const c = $('.modal-f .nx-btn', m.el); if (c) c.textContent = 'Done'; }   /* the form stays where it was, only emptied */
    $('[data-paychg]', m.el).onclick = () => { lockd(false); $('.nx-paybar1', m.el).innerHTML = '<span>Pick the new date or method below. It stays for the next payments too.</span>'; d.scrollIntoView({ block: 'center' }); d.focus(); };
  }
  const pickedEnr = () => enr.find(e => e.id === ($('#f_enrolment_id', m.el).value || oneEnr())) || null;
  splitWire(m, () => { const s = lk && lk.get(); return { s: s || null, e: s ? pickedEnr() : null, name: s ? fullName(s) : '' }; });
  const wrap = $('#f_enrolment_id', m.el).parentElement; wrap.hidden = true;
  const ckWrap = $('#f_closed_ok', m.el).closest('.full'); ckWrap.hidden = true;
  const syncClosed = () => { const id = $('#f_enrolment_id', m.el).value || oneEnr(); ckWrap.hidden = !enrClosed(enr.find(x => x.id === id)); };
  $('#f_enrolment_id', m.el).addEventListener('change', syncClosed);
  lk = identityLookup(m, { open: true, newMsg: 'Nobody in Yatra matches. The payment is saved under Unmatched and can be linked later.', ids: { phone: 'f_phone', email: 'f_email', name: 'f_payer_name' }, onChange: st => { enrP = pick(st); } });
  async function pick(st) {
    m.split.draw(); enr = []; visits = []; const sel0 = $('#f_enrolment_id', m.el);
    if (!st) { wrap.hidden = true; sel0.innerHTML = ''; syncClosed(); return; }
    let en = [], vis = [];   /* kept apart until this is still the person chosen */
    try { en = await sel('nex_enrolments', 'select=id,qualification_id,year,stage&student_id=eq.' + st.id + '&deleted_at=is.null&order=enrolled_on.desc.nullslast'); } catch (e) { en = []; }
    if (VS.ready) { try { vis = vsVisitOpts(await sel('nex_class_bookings', 'select=id,status,sections,nex_class_sessions(class_date,kind)&student_id=eq.' + st.id), vsIs(st) || (st.course_type === 'class_only' && !en.length)); } catch (e) { vis = []; } if (vsIs(st) && !vis.length) vis = [{ id: 'class', label: 'A class or renewal' }]; }
    if (lk.get() !== st) return;
    enr = en; visits = vis;
    sel0.innerHTML = selectOpts(enr.map(e => ({ id: e.id, label: (qualName(e.qualification_id) || 'Enrolment') + (e.year ? ' · ' + e.year : '') })).concat(visits), enr.length + visits.length === 1 ? (enr[0] || visits[0]).id : '', enr.length + visits.length > 1 ? (visits.length ? 'Choose what it is for' : 'Choose the enrolment') : null);
    const wl = $('label', wrap); if (wl) wl.textContent = visits.length ? 'What is it for?' : 'Enrolment';
    wrap.hidden = !(enr.length + visits.length); syncClosed();
  }
  return m;
}

/* The buttons on a payment row. What needs doing now stays on the row: link it to a student, Accounts verify a bank payment, an admin checks a cash handover.
   Edit, Move and Move back sit behind the ⋯ menu (pyMenu), so a row that needs nothing shows one quiet button. */
function payActions(p, view, ev) {
  const b = [], m = [];
  if (p.voided_at || pmPendingFor(p.id)) return pmButtons(p, ev) ? '<div class="nx-btnrow nx-pmacts">' + pmButtons(p, ev) + '</div>' : '';   /* a voided payment can only be restored or deleted, and one waiting for a transfer check cannot change at all: no edit, verify or link */
  /* the state decides which buttons show; the role only greys them (lockIf), so everyone can see what can be done and who does it */
  const pay = canPay(), ver = canVerify(), adm = !!ME.admin;
  if (view === 'autoreview' && p.auto_verified && !p.auto_review_at) b.push('<button class="nx-btn sm primary' + lockCls(ver) + '" data-ack="' + p.id + '"' + lockIf(ver, LOCK.verify) + '>' + lockIco(ver) + 'Acknowledge</button><button class="nx-btn sm' + lockCls(ver) + '" data-nf="' + p.id + '"' + lockIf(ver, LOCK.verify) + '>' + lockIco(ver) + 'Not found</button>');
  if (!p.student_id) b.push('<button class="nx-btn sm' + lockCls(pay) + '" data-link="' + p.id + '"' + lockIf(pay, LOCK.pay) + '>' + lockIco(pay) + 'Link to student</button>');
  const mine = payMine(p), verOk = ver && !mine, verWhy = ver ? LOCK.ownVerify : LOCK.verify, handOk = adm && !mine, handWhy = adm ? LOCK.ownCash : LOCK.admin;   /* never your own payment (the database refuses it too) */
  if (p.verify_status === 'pending_verification') b.push('<button class="nx-btn sm primary' + lockCls(verOk) + '" data-vok="' + p.id + '"' + lockIf(verOk, verWhy) + '>' + lockIco(verOk) + 'Verify</button><button class="nx-btn sm' + lockCls(verOk) + '" data-vno="' + p.id + '"' + lockIf(verOk, verWhy) + '>' + lockIco(verOk) + 'Not found</button>');
  if (p.handover_status === 'awaiting' && p.student_id) b.push('<button class="nx-btn sm primary' + lockCls(handOk) + '" data-hand="' + p.id + '"' + lockIf(handOk, handWhy) + '>' + lockIco(handOk) + 'Handover checked</button>');
  m.push('<button class="nx-btn sm' + lockCls(canEditPay()) + '" data-editpay="' + p.id + '"' + lockIf(canEditPay(), payLockWhy(LOCK.pay)) + '>' + lockIco(canEditPay()) + 'Edit</button>');   /* no pencil icon: the menu is a plain list, and Move has none either */
  m.push(pmButtons(p, ev));   /* Move and Move back: only once the database has them (payMovesReady). Void and Delete are inside the Edit dialog. */
  return '<div class="nx-btnrow">' + b.join('') + pyMenu(p, m.join('')) + '</div>';
}
/* ---------- the Payments list: one status, a clean name and note, and a ⋯ menu ---------- */
/* a name typed in capitals (the bank import) is shown in normal case; the original is in the hover text */
function pyName(s) {
  const t = String(s == null ? '' : s).trim();
  if (!t || t !== t.toUpperCase() || t === t.toLowerCase()) return t;
  return t.toLowerCase().replace(/(^|[\s\-'’.])([a-z])/g, (x, a, c) => a + c.toUpperCase());
}
/* The row names the STUDENT the payment belongs to (nex_students embedded by the list query), with their email under the name. The bank's payer name stays as it was paid, so after a
   payment is moved to another student, or when someone else paid, the payer is shown under the name as "Paid by ...". Without the embedded
   student (an older caller), the payer name is shown as before. */
const pyKey = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/* the student's email under the name, with a button that copies it (the click is handled in pl-students.js, data-cm). Only something with an @ in it gets the button. */
const pyMail = m => m ? '<div class="nx-pymail' + (/@/.test(m) ? ' has-cp' : '') + '" title="' + esc(m) + '"><span>' + esc(m) + '</span>' + (/@/.test(m) ? '<button type="button" class="nx-pycp" data-cm="' + esc(m) + '" title="Copy email" aria-label="' + esc('Copy email ' + m) + '">' + ico('copy') + '</button>' : '') + '</div>' : '';
function pyWho(p) {
  const raw = String(p.payer_name || '').trim(), nm = pyName(raw), tip = raw && nm !== raw ? ' · Bank name: ' + raw : '';
  const st = p.student_id && p.nex_students ? p.nex_students : null, sn = st && (st.first_name || st.last_name) ? fullName(st).trim() : '';
  if (sn) return '<a class="nx-paywho" href="#/students/' + esc(p.student_id) + '" title="' + esc('Open the student record' + tip) + '">' + esc(sn) + '</a>' +
    pyMail(st.email) +
    (nm && pyKey(nm) !== pyKey(sn) ? '<div class="nx-paidby" title="' + esc('Paid by ' + nm) + '">Paid by ' + esc(nm) + '</div>' : '');
  if (p.student_id) return '<a class="nx-paywho" href="#/students/' + esc(p.student_id) + '" title="' + esc('Open the student record' + tip) + '">' + esc(nm || 'Open student') + '</a>';
  return '<span class="nx-paywho"' + (tip ? ' title="' + esc(tip.slice(3)) + '"' : '') + '>' + esc(nm || '–') + '</span> <span class="nx-pill warn">Unmatched</span>';
}
/* "Imported from the bank payment sheet (row 123) | payer email x | Not found: y": the import part ({ row }) and the rest of the note ({ text }) */
function pyNoteParts(note) {
  let row = null;
  const rest = String(note || '').split(' | ').map(x => x.trim()).filter(Boolean).filter(x => { const m = /^Imported from (.+?) \(row (\d+)\)\.?$/i.exec(x); if (m && !row) { row = { n: m[2], src: x }; return false; } return true; });
  return { row, text: rest.join(' · ') };
}
/* the reference, under the student. The note (the import text too) is only in the hover text: on the reference, or on a quiet "Note" tag when there is no reference but a note
   of its own. A note that is only the import line shows nothing here; the Date cell carries it in its hover text. */
function pyRefNote(p) {
  const n = pyNoteParts(p.note), tip = String(p.note || '').trim();
  if (p.reference) return '<div class="nx-refnote"><span class="nx-ref"' + (tip ? ' title="' + esc(tip) + '"' : '') + '>' + esc(p.reference) + '</span></div>';
  if (n.text) return '<div class="nx-refnote"><span class="nx-impchip" title="' + esc(tip) + '">Note</span></div>';
  return '';
}
/* only what is not plain: Pending verification, Not received, Cash: admin to check, Voided, and the Auto-verified and cash-handover small print. A plain confirmed payment shows nothing. */
function pyStatusCell(p) {
  if (!p) return '';
  if (p.voided_at) return payStatusHtml(p) + payVoidNote(p).replace('<div ', '<div title="' + esc(p.void_reason || '') + '" ');   /* two lines at most in a row (nex.html): the whole reason is in the hover text and on the student page */
  const pend = p.verify_status === 'pending_verification', rej = p.verify_status === 'rejected', wait = p.handover_status === 'awaiting', sub = [];
  let main = '';
  if (rej) main = '<span class="nx-pill bad" title="' + esc(p.verify_note || '') + '">Not received</span>';
  else if (pend) main = '<span class="nx-pill warn">Pending verification</span>';
  else if (wait) main = '<span class="nx-pill warn" title="An admin checks the cash handover">Cash: admin to check</span>';
  if (wait && (rej || pend)) sub.push('<span class="w" title="An admin checks the cash handover">Cash: admin to check</span>');
  if (p.auto_verified) sub.push('<span title="' + esc(p.auto_review_at ? 'Added by ' + (p.auto_verified_by || 'a hub admin') + ' and checked by ' + (p.auto_review_by || 'Accounts') : 'Added by ' + (p.auto_verified_by || 'a hub admin') + '. Accounts check it later.') + '">Auto-verified</span>');
  if (p.auto_verified && p.handover_status === 'verified') sub.push('<span class="w" title="' + esc(p.handover_note || 'Added by a hub admin, so no second person checked the handover') + '">Admin Entry</span>');   /* a hub admin's cash skips the second-person check: never show it as checked */
  if (!main && p.verify_status === 'confirmed' && p.verify_note === PAY_ACC) sub.push('<span title="Added by ' + esc(p.verified_by || 'Accounts') + ' of Accounts. Nobody else checked it.">Added by Accounts</span>');
  const dup = pdTag(p);
  if (!main && !sub.length && !dup) return '';
  return '<div class="nx-statcell">' + main + dup + (sub.length ? '<div class="nx-substat">' + sub.join(' · ') + '</div>' : '') + '</div>';
}
const pyRowCls = p => { const c = p.voided_at ? 'nx-voided' : (p.verify_status === 'pending_verification' || p.handover_status === 'awaiting') ? 'nx-needs' : ''; return c ? ' class="' + c + '"' : ''; };
/* the ⋯ button and its list. The buttons inside keep their data-* attributes, so the page wires them like any other button. */
function pyMenu(p, inner) {
  if (!String(inner).trim()) return '';
  const lbl = 'More actions for the payment of ' + money(p.amount) + ' on ' + fmtDate(p.paid_on);
  return '<details class="nx-rowmenu"><summary class="nx-btn sm nx-rowmenu-s" aria-label="' + esc(lbl) + '" title="More actions">' + ico('dots') + '</summary><div class="nx-rowmenu-l" role="group" aria-label="' + esc(lbl) + '">' + inner + '</div></details>';
}
/* one set of page-wide listeners, set up once: open one menu at a time, place it, close it on a click elsewhere, Escape, scroll or when focus leaves.
   While open, the list is moved to the end of <body>: a card, a page transition further up the page can make `position:fixed` measure from the card and not from the window
   (the list then opens far from its button) or clip it. It goes back inside its ⋯ button's <details> when it closes. */
let PY_MENU_ON = false;
function pyMenuInit() {
  if (PY_MENU_ON) return; PY_MENU_ON = true;
  let at = 0;   /* when a menu last opened: the browser may scroll the ⋯ button into view as it opens, and that scroll must not close it */
  const open = () => $$('.nx-rowmenu[open]');
  const home = l => { if (l && l._home && l.parentNode !== l._home) l._home.appendChild(l); if (l) l.classList.remove('is-on'); };
  const ownerOf = el => { const l = el && el.closest && el.closest('.nx-rowmenu-l'); return l ? l._home || null : (el && el.closest ? el.closest('.nx-rowmenu') : null); };
  const shut = (except, focus) => open().forEach(d => { if (d === except) return; d.removeAttribute('open'); home(d._list); if (focus) { const sm = d.querySelector('summary'); if (sm) sm.focus(); } });
  document.addEventListener('toggle', e => {   /* toggle does not bubble, so it is heard on the way down */
    const d = e.target; if (!d || !d.classList || !d.classList.contains('nx-rowmenu')) return;
    const l = d._list || d.querySelector('.nx-rowmenu-l'), sm = d.querySelector('summary'); if (!l || !sm) return;
    d._list = l; l._home = d;
    if (!d.open) { home(l); return; }
    shut(d); at = Date.now();
    document.body.appendChild(l);
    const z = bodyZoom(), r0 = sm.getBoundingClientRect(), w = l.offsetWidth, h = l.offsetHeight;   /* screen sizes divided by the page zoom (New look 85%) */
    const r = { top: r0.top / z, bottom: r0.bottom / z, right: r0.right / z }, vw = innerWidth / z, vh = innerHeight / z;
    let top = r.bottom + 4; if (top + h > vh - 8) top = Math.max(8, r.top - h - 4);
    l.style.left = Math.min(Math.max(8, r.right - w), Math.max(8, vw - w - 8)) + 'px'; l.style.top = top + 'px'; l.classList.add('is-on');
  }, true);
  /* a button inside the list: focus goes back to the ⋯ button first, so the dialog it opens hands focus back there; then the list closes */
  document.addEventListener('click', e => {
    const d = ownerOf(e.target), inList = e.target.closest && e.target.closest('.nx-rowmenu-l');
    if (d && e.target.closest && e.target.closest('summary')) at = Date.now();   /* stamped on the press itself: the scroll can arrive before the toggle does */
    if (inList && e.target.closest('button')) { const sm = d && d.querySelector('summary'); if (sm) sm.focus({ preventScroll: true }); shut(null); return; }
    shut(d);
  }, true);
  document.addEventListener('keydown', e => {
    if (!open().length) return;
    if (e.key === 'Escape') { shut(null, true); return; }
    if (e.key !== 'Tab') return;
    /* the open list is at the end of the page, so Tab is steered by hand: from the ⋯ button into the list, and out of the list back to where it came from */
    const d = ownerOf(e.target), l = d && d._list; if (!d || !l) return;
    const bs = $$('button', l); if (!bs.length) return;
    if (e.target.closest('summary')) { if (!e.shiftKey) { e.preventDefault(); bs[0].focus(); } return; }
    const i = bs.indexOf(e.target.closest('button'));
    if (e.shiftKey && i === 0) { e.preventDefault(); d.querySelector('summary').focus(); }
    else if (!e.shiftKey && i === bs.length - 1) { d.querySelector('summary').focus(); shut(null); }   /* the browser then moves on from the ⋯ button to the next thing on the page */
  });
  document.addEventListener('focusin', e => shut(ownerOf(e.target) || null));
  window.addEventListener('resize', () => shut(null));
  document.addEventListener('scroll', e => { if (open().length && Date.now() - at > 400 && !(e.target.closest && e.target.closest('.nx-rowmenu-l'))) shut(null); }, true);
}
/* ---------- is this payment already here? (Sanny, 25 Dec 2026) ----------
   Two people record the same payment: nothing used to say so, and both counted once both were verified. Yatra warns, it never blocks: many students really do pay the same amount twice.
   Asked at three moments: adding (both Record payment forms), linking an unmatched one to a student, and verifying. A match: the same student (or one with no student yet on the same name), the same amount,
   dates at most 3 days apart, neither voided nor not received, and not two different references. A tag shows on both until Accounts say they are different (nex_payment_different, scripts/sql/payment-duplicates.sql). */
const PD_DAYS = 3, PD = { by: {}, row: {}, off: false, hi: '' };   /* by: payment id -> its matches, for the lists on screen. off: the table is not in the database yet. hi: the row to point at */
const PD_COLS = 'id,student_id,enrolment_id,amount,paid_on,method,reference,payer_name,verify_status,voided_at,created_by,created_uid,created_at';
const pdName = v => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');
const pdLive = p => !!p && !p.voided_at && p.verify_status !== 'rejected';
const pdGap = (a, b) => a && b ? Math.abs(Math.round((Date.parse(a + 'T12:00:00Z') - Date.parse(b + 'T12:00:00Z')) / 864e5)) : 999;
function pdSame(a, b) {
  const ra = pdName(a.reference), rb = pdName(b.reference);
  return a.id !== b.id && pdLive(a) && pdLive(b) && Number(a.amount) === Number(b.amount) && pdGap(a.paid_on, b.paid_on) <= PD_DAYS && !(ra && rb && ra !== rb) &&
    (a.student_id && b.student_id ? a.student_id === b.student_id : !!pdName(a.payer_name) && pdName(a.payer_name) === pdName(b.payer_name));
}
const pdDay = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
/* read now, not when the form opened, so one a colleague added a minute ago is found */
async function pdFind(p) {
  if (!(Number(p.amount) > 0) || !p.paid_on) return [];
  const q = 'select=' + PD_COLS + '&amount=eq.' + Number(p.amount) + '&paid_on=gte.' + pdDay(p.paid_on, -PD_DAYS) + '&paid_on=lte.' + pdDay(p.paid_on, PD_DAYS) + '&voided_at=is.null&limit=1000';
  const [mine, loose] = await Promise.all([p.student_id ? sel('nex_payments', q + '&student_id=eq.' + p.student_id) : [], pdName(p.payer_name) ? sel('nex_payments', q + '&student_id=is.null') : []]);
  const hit = mine.concat(loose).filter(x => pdSame(p, x)), no = await pdDifferent(p.id ? hit.concat(p) : []);
  return hit.filter(x => !no.has(pdKey(p.id, x.id)));
}
/* ---------- shared payments (one transfer for several people, 29 Dec 2026) ----------
   Each part carries the note splitSave writes (and nex_split_payment in the database): "Part of one $1,000 payment: Ram $500, Sita $500." So $500 and $500 never look like the $1,000 on the bank statement,
   and the same money could be recorded twice. shOther answers both ways round: for a whole payment, the shared parts that add up to it; for a part, the whole payment that is already here. At most 3 days apart.
   Only for the same people (29 Dec 2026): the student is one of them, or the payer's name is. The same amount from somebody else is a different payment. */
const shParse = p => { const m = /^Part of one \$([\d,]+(?:\.\d+)?) payment: .*?\.(?= |$)/.exec(String((p && p.note) || '')); return m ? { total: Number(m[1].replace(/,/g, '')), key: m[0] } : null; };
const SH_COLS = PD_COLS + ',note';
const shNear = d => '&paid_on=gte.' + pdDay(d, -PD_DAYS) + '&paid_on=lte.' + pdDay(d, PD_DAYS) + '&voided_at=is.null&verify_status=neq.rejected&limit=200';
const shNames = me => me.key.replace(/^.*? payment: /, '').replace(/\.$/, '').split(', ').map(x => x.replace(/ \$[\d,.]+$/, ''));
const shSame = (a, b) => { const x = pdName(a).split(' ').filter(Boolean), y = pdName(b).split(' ').filter(Boolean), [s, l] = x.length <= y.length ? [x, y] : [y, x]; return s.length > 0 && s.every(w => l.includes(w)); };   /* 'Sita' and 'Sita Example' */
/* whole: the full payment, part: one share of a shared one. A whole payment with no student and no payer name could be anybody's, so it counts. */
const shMine = (whole, part, ids) => (!whole.student_id && !pdName(whole.payer_name)) || (!!whole.student_id && ids.includes(whole.student_id)) || shNames(shParse(part)).concat(part.payer_name || []).some(n => shSame(n, whole.payer_name));
async function shOther(p) {
  if (!(Number(p.amount) > 0) || !p.paid_on) return [];
  const me = shParse(p);
  if (me) {   /* a part: the whole amount on one of these people, or in the name of one of them or of the same payer */
    return (await sel('nex_payments', 'select=' + SH_COLS + '&amount=eq.' + me.total + shNear(p.paid_on))).filter(x => !shParse(x) && shMine(x, p, p._ids || [p.student_id]));
  }
  const l = (await sel('nex_payments', 'select=' + SH_COLS + '&note=like.' + encodeURIComponent('Part of one ' + money(p.amount) + ' payment:*') + shNear(p.paid_on) + '&order=created_at')).filter(x => (shParse(x) || {}).total === Number(p.amount));
  const grp = x => shParse(x).key + '|' + x.paid_on, by = {}; l.forEach(x => { (by[grp(x)] = by[grp(x)] || []).push(x); });
  return l.filter(x => by[grp(x)].some(y => shMine(p, y, [y.student_id])));   /* one of them matches: show every part of that payment */
}
/* the other parts of the same shared payment */
async function shParts(p) {
  const me = shParse(p); if (!me) return [];
  return (await sel('nex_payments', 'select=' + SH_COLS + '&paid_on=eq.' + p.paid_on + '&note=like.' + encodeURIComponent('Part of one ' + money(me.total) + ' payment:*') + '&voided_at=is.null&limit=200')).filter(x => x.id !== p.id && (shParse(x) || {}).key === me.key);
}
async function shVerify(l, note) { for (const x of l) await api('rpc/nex_verify_payment', { method: 'POST', body: { p_payment: x.id, p_result: 'confirmed', p_note: note || null } }); }
/* one plain question for linking and verifying. true = carry on */
async function shOk(p, go) {
  let l = []; try { l = await shOther(p); } catch (e) { return true; }
  if (!l.length) return true;
  return confirmBox('Is this money already in Yatra?', shParse(p) ? 'This is part of one ' + money(shParse(p).total) + ' payment, and the full ' + money(shParse(p).total) + ' is also here, on ' + (l[0].payer_name || 'another record') + '. It can only count once. Is there another ' + money(shParse(p).total) + ' on the bank statement?'
    : 'A payment of ' + money(p.amount) + ' is already here, shared between people. ' + shParse(l[0]).key + ' It can only count once. Is there another ' + money(p.amount) + ' on the bank statement?', go);
}
const shTag = p => { const s = p && !p.voided_at && shParse(p); return s ? '<span class="nx-pill accent" title="' + esc(s.key) + '">Part of ' + money(s.total) + '</span>' : ''; };
const pdKey = (a, b) => a < b ? a + '|' + b : b + '|' + a;
/* the pairs Accounts have said are different */
async function pdDifferent(list) {
  if (PD.off || list.length < 2) return new Set();
  try { const ids = inList(list.map(x => x.id)); return new Set((await sel('nex_payment_different', 'select=payment_a,payment_b&payment_a=in.' + ids + '&payment_b=in.' + ids + '&limit=1000')).map(r => pdKey(r.payment_a, r.payment_b))); }
  catch (e) { if (e && e.status === 404) PD.off = true; return new Set(); }
}
/* the matches among rows already read (one student's payments, or those of everyone on a page of the list) */
async function pdMark(all, reset) {
  if (reset) PD.by = {}; else all.forEach(p => { delete PD.by[p.id]; });
  const g = {}; all.filter(pdLive).forEach(p => { const k = Number(p.amount) + '|' + (p.student_id || pdName(p.payer_name)); (g[k] = g[k] || []).push(p); });
  const pairs = []; Object.values(g).forEach(l => l.forEach((a, i) => l.slice(i + 1).forEach(b => { if (pdSame(a, b)) pairs.push([a, b]); })));
  if (!pairs.length) return;
  const no = await pdDifferent([...new Map(pairs.flat().map(p => [p.id, p])).values()]);
  pairs.filter(([a, b]) => !no.has(pdKey(a.id, b.id))).forEach(([a, b]) => { (PD.by[a.id] = PD.by[a.id] || []).push(b); (PD.by[b.id] = PD.by[b.id] || []).push(a); PD.row[a.id] = a; PD.row[b.id] = b; });
}
async function pdMarkPage(rows) {
  const ids = [...new Set(rows.map(r => r.student_id).filter(Boolean))];
  const more = ids.length ? await sel('nex_payments', 'select=' + PD_COLS + '&voided_at=is.null&student_id=in.' + inList(ids) + '&limit=1000') : [];
  await pdMark([...new Map(rows.concat(more).map(p => [p.id, p])).values()], true);
}
const pdTag = p => shTag(p) + (p && !p.voided_at && PD.by[p.id] ? '<button type="button" class="nx-pill bad nx-pdtag" data-pd="' + p.id + '">Possible duplicate</button>' : '');
const pdLine = p => '<b>' + money(p.amount) + '</b>' + (p.method ? ', ' + esc(p.method) : '') + ', ' + esc(fmtDate(p.paid_on)) + (p.created_by ? '<small>Added by ' + esc(p.created_by) + (p.created_at ? ' on ' + esc(new Date(p.created_at).toLocaleString('en-AU', { timeZone: TZ, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })) : '') + '</small>' : '') +
  '<small>' + (p.verify_status === 'pending_verification' ? 'Waiting for Accounts to verify' : 'Confirmed') + (p.student_id ? '' : ' · not linked to a student yet') + '</small>';
/* act: with a Verify button on each one still waiting, for whoever may verify it (never the person who added it: the database refuses that too) */
const pdCanVerify = p => canVerify() && !ME.viewOnly && p.verify_status === 'pending_verification' && !payMine(p);
const pdList = (l, act) => '<ul class="nx-pdlist">' + l.map(p => '<li><div>' + pdLine(p) + (act && canVerify() && p.verify_status === 'pending_verification' && payMine(p) ? '<small>You added this one, so someone else has to verify it.</small>' : '') + '</div>' +
  (act && pdCanVerify(p) ? '<button type="button" class="nx-btn sm primary" data-pdv="' + p.id + '">Verify</button>' : '') + '</li>').join('') + '</ul>';
/* the Verify buttons above. The usual verify question opens on top; Cancel comes back here. */
function pdWire(root, l, after) { $$('[data-pdv]', root).forEach(b => b.onclick = async () => { if (b.disabled) return; b.disabled = true; try { await verifyPayment(l.find(x => x.id === b.dataset.pdv), 'confirmed', after); } finally { b.disabled = false; } }); }
/* what the course would come to: said when it goes past the agreed fee and something was already paid. null = nothing to say */
async function pdOver(p) {
  if (!p.enrolment_id) return null;
  const [e, pays, refs] = await Promise.all([sel('nex_enrolments', 'select=fee&id=eq.' + p.enrolment_id), sel('nex_payments', 'select=id,amount,verify_status,voided_at&voided_at=is.null&enrolment_id=eq.' + p.enrolment_id), sel('nex_refunds', 'select=amount&enrolment_id=eq.' + p.enrolment_id)]);
  const fee = Number((e[0] || {}).fee || 0), was = pays.filter(x => x.id !== p.id && pdLive(x)).reduce((t, x) => t + Number(x.amount || 0), 0) - refs.reduce((t, r) => t + Number(r.amount || 0), 0), now = payCents(was + Number(p.amount || 0));
  return fee > 0 && was > 0 && now > fee ? { fee, now } : null;
}
const pdOverText = o => 'This takes them to <b>' + money(o.now) + '</b> on a course that costs <b>' + money(o.fee) + '</b>.';
/* go to a payment: the student's Enrolments and payments tab with the row pointed at, or Unmatched */
function pdOpen(p) {
  PD.hi = p.id; setTimeout(() => { if (PD.hi === p.id) PD.hi = ''; }, 15000);
  if (!p.student_id) { go('#/payments?view=unmatched'); return; }
  const h = '#/students/' + p.student_id; SR.next = 'money';
  if (location.hash === h) { srOpen(p.student_id); render(); } else go(h);
}
/* a link asked for one payment and it is not on this page of the list: turn to its page. True = the list has to be read again. */
async function pdTurn(rows, query, live) {
  const id = PD.find; if (rows.some(r => r.id === id)) { PD.find = ''; return false; }
  let at = -1; try { at = (await sel('nex_payments', query.replace(/^select=[^&]*/, 'select=id') + '&limit=1000')).findIndex(r => r.id === id); } catch (e) { PD.find = ''; return false; }
  if (!live()) return false;   /* a newer load is running: that one looks for it */
  PD.find = '';
  if (at >= 0) { PY.page = Math.floor(at / PY.size); return true; }
  toast('That payment is not waiting to be verified any more.', false, false); return false;
}
function pdPoint(root) {
  const b = PD.hi && root && root.querySelector('[data-payrow="' + PD.hi + '"]'); if (!b) return;
  PD.hi = ''; b.classList.add('nx-pdhi'); setTimeout(() => b.classList.remove('nx-pdhi'), 6000); const show = () => { try { if (b.isConnected) b.scrollIntoView({ block: 'center' }); } catch (e) {} };
  show(); if (typeof RENDER_P !== 'undefined' && RENDER_P && RENDER_P.then) RENDER_P.then(() => setTimeout(show, 60), () => {});   /* a page just opened goes to its top once it is drawn: go to the row after that */
}
/* the check inside a Record payment form. true = save it. false = the question is showing; its buttons decide. Changing the amount, date, student or course asks again. */
async function pdAsk(m, p, who, only) {
  const key = [p.student_id, p.enrolment_id, Number(p.amount), p.paid_on, pdName(p.reference), pdName(p.payer_name), only ? 'shared' : ''].join('|');
  const said = m.pdOk || (m.pdOk = new Set());   /* every question already answered: a split payment can ask one for each person */
  if (said.has(key)) return true;
  let hit = [], over = null, fail = false, sh = [];   /* only: just the question about the whole of a shared payment (splitSave) */
  try { [hit, over, sh] = await Promise.all([only ? [] : pdFind(p), only ? null : pdOver(p), only || !shParse(p) ? shOther(p) : []]); } catch (e) { fail = true; }
  const shared = sh.length > 0; if (shared) hit = sh.concat(hit.filter(x => !sh.some(y => y.id === x.id)));
  if (m.gone) return false;
  if (!hit.length && !over && !fail) return true;
  let b = $('.nx-pdbox', m.el); if (b) b.remove();
  b = document.createElement('div'); b.className = 'nx-pdbox'; b.setAttribute('role', 'alert');
  const shPend = shared && !shParse(p) ? sh.filter(x => x.verify_status === 'pending_verification') : [], shWait = shPend.filter(pdCanVerify);
  const shWhy = !shPend.length || shWait.length ? '' : canVerify() && !ME.viewOnly ? LOCK.ownVerify : ME.viewOnly ? LOCK.vo : LOCK.verify;   /* they wait, but not for this person: the button is shown locked, with the reason */
  b.innerHTML = shared ? '<h4>' + (shParse(p) ? 'The full ' + money(shParse(p).total) + ' is already here' : 'This ' + money(p.amount) + ' may already be here, shared between ' + sh.length + ' people') + '</h4>' + (shParse(p) ? '' : '<p style="margin:0 0 8px">' + esc(shParse(sh[0]).key) + '</p>') + pdList(hit) + '<p>' + (shParse(p) ? 'If it is the same money, do not add it again. Open that payment and use Split on it.' : 'If it is the same money, do not add it again. ' + (shWait.length ? 'Verify the parts that are there.' : shWhy ? (canVerify() && !ME.viewOnly ? 'You added ' + (sh.length === 2 ? 'both' : 'these') + ', so someone else in Accounts or another admin has to verify them.' : 'Accounts will verify them.') : 'It is already covered by these.')) + '</p>'
    : hit.length ? '<h4>This payment looks like it is already here</h4>' + pdList(hit, true) + (over ? '<p>' + pdOverText(over) + '</p>' : '') + '<p>If it is the same money, do not add it again. ' + (hit.some(pdCanVerify) ? 'Verify the one that is there.' : 'Open the one that is there' + (hit.some(x => x.verify_status === 'pending_verification') ? ', so it can be verified' : '') + '.') + '</p>'
    : fail ? '<h4>Yatra could not check for a duplicate</h4><p>Look at the student’s payments first, or try again.</p>' : '<h4>Check the amount</h4><p>' + pdOverText(over) + ' Is the amount right, and is it not in Yatra already?</p>';
  if (who) b.insertAdjacentHTML('afterbegin', '<p class="nx-splitwho"><b>' + esc(who) + '</b></p>');
  const verified = msg => { const said = msg + (who ? ' The shared payment was not saved: record the other shares now.' : ''); if (m.again) return m.again(said); toast(said); m.close(); render(); };   /* m.again: a Same date run goes on to the next payment */
  const row = document.createElement('div'); row.className = 'nx-btnrow'; b.appendChild(row);
  const main = $('.modal-f .primary', m.el), body = $('.modal-b', m.el), btn = (t, cls, fn) => { const x = document.createElement('button'); x.type = 'button'; x.className = 'nx-btn ' + cls; x.textContent = t; x.onclick = fn; row.appendChild(x); return x; };
  const clear = () => { b.remove(); if (main) main.hidden = false; body.removeEventListener('input', clear); body.removeEventListener('change', clear); };
  const first = shWait.length ? btn(sh.length === shWait.length ? 'It’s the same money, verify ' + (sh.length === 2 ? 'both' : 'all ' + sh.length) : 'It’s the same money, verify the rest', 'primary', async () => {
    if (row.dataset.busy) return; row.dataset.busy = '1'; const off = on => $$('button', row).forEach(x => { x.disabled = on; }); off(true);   /* one answer only while it verifies */
    try { await shVerify(shWait); verified('Verified. Nothing new was added.'); } catch (e) { delete row.dataset.busy; off(false); showError(e); }
  }) : hit.length ? btn('Open that payment', hit.some(pdCanVerify) ? '' : 'primary', () => { clear(); m.close(); pdOpen(hit[0]); }) : btn(fail ? 'Try again' : 'Go back and check', 'primary', () => { clear(); if (fail && main) main.click(); });
  if (shWhy) { const v = btn('Verify ' + (sh.length === 2 ? 'both' : 'all ' + sh.length), '', () => {}); row.prepend(v); lockEl(v, shWhy); }
  btn(hit.length ? 'It’s a different payment, add it' : fail ? 'Add it anyway' : 'It’s right, add it', '', () => { said.add(key); clear(); if (main) { main.disabled = false; main.click(); } });
  if (main) main.hidden = true;   /* one question at a time: the two buttons here are the way on */
  pdWire(b, hit, () => { verified('Payment verified. Nothing new was added.'); });
  { const f = document.activeElement; if (f && body.contains(f)) f.blur(); }   /* the box just typed in tells the form it changed as it loses focus: let that pass first, or it would take this question away (Enter instead of a click) */
  body.prepend(b); body.scrollTop = 0; body.addEventListener('input', clear); body.addEventListener('change', clear);
  setTimeout(() => { try { first.focus({ preventScroll: true }); } catch (e) {} }, 60);
  return false;
}
/* ---------- one payment for more than one person (29 Dec 2026) ----------
   One bank transfer of $1,000 for two students. The form's own student is the first person; the others are picked here. It is saved as one payment for each student (all of them or none), same date, method, reference
   and payer, with a note on each that says who shared it, so Accounts can match them to one line on the statement. Each one is checked for a duplicate and verified on its own. No database change.
   first() = { s: the form's student or null, e: their enrolment or null, name } */
const SPLIT_MAX = 6;
const splitField = { k: 'split_on', type: 'check', label: 'This payment covers more than one person', full: true };
/* equal shares in cents; the odd cents go to the first people, so the shares always add up */
function splitShares(total, n) { const c = Math.round((Number(total) || 0) * 100), b = Math.floor(c / n); return Array.from({ length: n }, (x, i) => (b + (i < c - b * n ? 1 : 0)) / 100); }
function splitWire(m, first) {
  const tick = $('#f_split_on', m.el), total = $('#f_amount', m.el), box = document.createElement('div'); box.className = 'full nx-splitbox'; box.hidden = true;
  tick.closest('.full').insertAdjacentElement('afterend', box);
  const X = m.split = { on: () => tick.checked, first, amts: ['', ''], others: [], mine: false };   /* mine: somebody typed a share, so it is never filled in again */
  const n = () => X.others.length + 1, blank = v => v === '' || v == null;
  const fill = () => { if (!X.mine) X.amts = blank(total.value) || !X.others.length ? Array(n()).fill('') : splitShares(total.value, n()).map(String); };
  const sum = () => {
    const el = $('.nx-splitsum', box); if (!el) return;
    const got = payCents(X.amts.reduce((t, a) => t + (Number(a) || 0), 0)), left = payCents((Number(total.value) || 0) - got);
    el.textContent = !X.others.length ? 'Add the other person.' : blank(total.value) ? 'Type the full amount above first.' : left === 0 ? 'Adds up to ' + money(total.value) + '.' : left > 0 ? money(left) + ' still to share out.' : money(-left) + ' too much.';
    el.classList.toggle('bad', !!X.others.length && !blank(total.value) && left !== 0);
  };
  const course = (o, i) => o.enr.length > 1 ? '<select class="nx-sel" id="sp_c' + i + '" data-spc="' + i + '" aria-label="Course for ' + esc(fullName(o.s)) + '">' + selectOpts(o.enr.map(e => ({ id: e.id, label: (qualName(e.qualification_id) || 'Enrolment') + (e.year ? ' · ' + e.year : '') })), o.eid, 'Choose the course') + '</select>'
    : '<small>' + esc(o.enr.length ? qualName(o.enr[0].qualification_id) || 'Enrolment with no course chosen yet' : 'No enrolment yet, so it is saved on the student only') + '</small>';
  const line = (i, name, sub, x) => '<li><div class="nx-splitp"><b>' + esc(name) + '</b>' + sub + '</div><label class="nx-splita"><span aria-hidden="true">$</span><input class="nx-in" id="sp_a' + i + '" data-spa="' + i + '" type="number" inputmode="decimal" min="0" step="0.01" value="' + esc(X.amts[i]) + '" aria-label="Amount for ' + esc(name) + '"></label>' + x + '</li>';
  const draw = X.draw = () => {
    box.hidden = !tick.checked; if (box.hidden) return;
    const f = first();
    box.innerHTML = '<ul>' + line(0, f.name || 'The student above', f.s ? '' : '<small>Pick them at the top of this form</small>', '<span class="nx-splitx"></span>') + X.others.map((o, k) => { const i = k + 1, c = o.enr.find(e => e.id === o.eid);
      return line(i, fullName(o.s), course(o, i) + (enrClosed(c) ? '<label class="nx-check"><input type="checkbox" data-spk="' + i + '"' + (o.ack ? ' checked' : '') + '> This course is closed. Add it anyway</label>' : ''), '<button type="button" class="nx-btn sm quiet nx-splitx" data-spx="' + i + '" aria-label="Remove ' + esc(fullName(o.s)) + '">Remove</button>'); }).join('') + '</ul>' +
      '<div class="nx-btnrow"><button type="button" class="nx-btn sm" data-spadd' + (n() >= SPLIT_MAX ? ' disabled' : '') + '>' + ico('plus') + 'Add a person</button><span class="nx-splitsum" role="status"></span></div><div class="nx-help">Saved as one payment for each person, with a note on each saying who shared it.</div>';
    $$('[data-spa]', box).forEach(a => a.oninput = () => {
      X.mine = true; const i = Number(a.dataset.spa); X.amts[i] = a.value; clearErr(m);
      const rest = payCents((Number(total.value) || 0) - (Number(a.value) || 0));
      if (n() === 2 && !blank(a.value) && rest > 0) { X.amts[1 - i] = String(rest); const o = $('#sp_a' + (1 - i), box); if (o) o.value = rest; }   /* two people: the other one gets what is left */
      sum(); });
    $$('[data-spc]', box).forEach(c => c.onchange = () => { const o = X.others[c.dataset.spc - 1]; o.eid = c.value; o.ack = false; draw(); });
    $$('[data-spk]', box).forEach(c => c.onchange = () => { X.others[c.dataset.spk - 1].ack = c.checked; });
    $$('[data-spx]', box).forEach(b => b.onclick = () => { const i = Number(b.dataset.spx); X.others.splice(i - 1, 1); X.amts.splice(i, 1); if (!X.others.length) X.mine = false; fill(); draw(); });
    $('[data-spadd]', box).onclick = () => pickStudent('Who else is it for?', async s => {
      const f1 = first(); if ((f1.s && f1.s.id === s.id) || X.others.some(o => o.s.id === s.id)) return showError(new Error(fullName(s) + ' is already on this payment.'));
      let enr; try { enr = await sel('nex_enrolments', 'select=id,qualification_id,year,stage&student_id=eq.' + s.id + '&deleted_at=is.null&order=enrolled_on.desc.nullslast'); } catch (e) { return showError(e); }
      if (m.gone || X.others.some(o => o.s.id === s.id)) return;
      X.others.push({ s, enr, eid: enr.length === 1 ? enr[0].id : '', ack: false }); X.amts[X.others.length] = ''; fill(); draw();
      const a = $('#sp_a' + X.others.length, box); if (a) a.focus();
    });
    sum();
  };
  tick.addEventListener('change', () => { fill(); draw(); });
  total.addEventListener('input', () => { if (!tick.checked) return; if (X.mine) return sum(); fill(); X.amts.forEach((a, i) => { const e = $('#sp_a' + i, box); if (e) e.value = a; }); sum(); });
}
/* the people and their shares, checked. null = not a split payment */
function splitRead(m, total) {
  const X = m.split; if (!X || !X.on()) return null;
  const f = X.first();
  if (!f.s) throw new Error('Pick the first person from Yatra at the top of this form. A shared payment needs every person to be in Yatra.');
  if (!X.others.length) throw new Error('Add the other person this payment covers, or untick “covers more than one person”.');
  if (X.others.some(o => o.s.id === f.s.id)) throw new Error(fullName(f.s) + ' is on this payment twice. Remove one.');
  const parts = [{ s: f.s, e: f.e }].concat(X.others.map((o, k) => {
    const e = o.enr.find(x => x.id === o.eid) || null;
    if (o.enr.length > 1 && !e) throw fieldError('#sp_c' + (k + 1), 'Choose which course ' + fullName(o.s) + '’s share is for.');
    if (enrClosed(e) && !o.ack) throw new Error(fullName(o.s) + '’s course is closed. Tick “Add it anyway” to put their share there.');
    return { s: o.s, e };
  }));
  parts.forEach((p, i) => { p.amount = payCents(Number(X.amts[i])); if (!(p.amount > 0)) throw fieldError('#sp_a' + i, 'Type the amount for ' + fullName(p.s) + '.'); });
  const got = payCents(parts.reduce((t, p) => t + p.amount, 0));
  if (got !== payCents(Number(total))) throw new Error('The shares come to ' + money(got) + ' but the payment is ' + money(total) + '. They have to match.');
  return parts;
}
/* one payment for each person, in one request, so either all are saved or none. false = a question is showing. Otherwise the payments, the first person's first */
async function splitSave(m, base, parts, queue) {
  const say = 'Part of one ' + money(base.amount) + ' payment: ' + parts.map(p => fullName(p.s) + ' ' + money(p.amount)).join(', ') + '.';
  const rows = parts.map(p => Object.assign({}, base, { payer_name: base.payer_name || fullName(parts[0].s), student_id: p.s.id, enrolment_id: p.e ? p.e.id : null, amount: p.amount, note: say + (base.note ? ' ' + base.note : '') }));
  if (!await pdAsk(m, Object.assign({ _ids: parts.map(p => p.s.id) }, rows[0]), null, true)) return false;   /* the whole amount is already here on one person */
  for (let i = 0; i < rows.length; i++) if (!await pdAsk(m, rows[i], fullName(parts[i].s) + ', ' + money(parts[i].amount))) return false;
  const saved = await insAll('nex_payments', rows), out = rows.map(r => saved.find(p => p.student_id === r.student_id));
  if (queue) for (const p of out) if (p && p.enrolment_id) await queuePayment(p.enrolment_id, p.id);
  toast('Saved for ' + parts.length + ' people: ' + parts.map(p => fullName(p.s) + ' ' + money(p.amount)).join(', ') + '. ' + payDoneMsg(base.method, out[0]).replace(/^Payment recorded\. /, ''));
  return out;
}
async function pdSayDifferent(p, others) {
  try { await api('rpc/nex_payments_different', { method: 'POST', body: { p_payment: p.id, p_others: others.map(x => x.id) } }); }
  catch (e) { if (e && e.status === 404) throw new Error('This is not switched on yet. Ask an admin to finish the database update.'); throw e; }
}
/* pressing the tag: both payments, side by side */
function pdCompare(p, after) {
  const l = PD.by[p.id] || []; if (!l.length) return;
  const m = openModal({ title: 'Possible duplicate', noFocus: true, body: '<p class="nx-pdlead">Same amount, at most ' + PD_DAYS + ' days apart. Is it one payment entered twice?</p>' + pdList([p].concat(l), true) + '<p class="nx-help">' + (canVoidPay() ? 'If it is the same money, void one of them: Edit, then Void payment.' : 'If it is the same money, ask an admin to void one of them.') + ' If both came in, say so and the tag goes.</p>',
    buttons: [{ label: 'Close', close: true }].concat(PD.off || !canVerify() ? [] : [{ label: 'Both are real payments', primary: true, run: async () => { await pdSayDifferent(p, l); toast('Marked as two different payments'); if (after) after(); else render(); } }]) });
  pdWire(m.el, [p].concat(l), () => { m.close(); if (after) after(); else render(); });
  return m;
}
/* one listener for the tag, wherever it is drawn */
document.addEventListener('click', e => { const t = e.target.closest && e.target.closest('[data-pd]'); if (!t) return; e.preventDefault(); e.stopPropagation(); const p = PD.row[t.dataset.pd]; if (p) pdCompare(p); }, true);

/* only one of them is on the statement. One already confirmed: this one is the extra. None confirmed: this one is verified and the others are the extras. An extra is marked Money not found, which needs someone who did not add it. */
async function pdOnlyOne(p, dup, note, after) {
  const done = dup.find(x => x.verify_status === 'confirmed'), why = x => 'Duplicate of the ' + money(x.amount) + ' dated ' + fmtDate(x.paid_on) + (x.created_by ? ', added by ' + x.created_by : '');
  if (done) { setTimeout(() => verifyPayment(p, 'rejected', after, why(done)), 160); return; }
  await api('rpc/nex_verify_payment', { method: 'POST', body: { p_payment: p.id, p_result: 'confirmed', p_note: note || null } }); toast('Payment verified');
  const x = dup.find(d => !payMine(d) && d.student_id);
  if (x) setTimeout(() => { after(); verifyPayment(x, 'rejected', after, why(p)); }, 160);
  else setTimeout(() => { after(); openModal({ title: 'One more thing', noFocus: true, body: '<p style="margin:0">The other payment is still there. You added it, so someone else has to take it out: an admin can void it, or another person in Accounts can mark it Money not found.</p>', buttons: [{ label: 'OK', primary: true, run: () => {} }] }); }, 160);
}
/* Accounts check a bank payment against the bank statement: confirm it, or say the money was not found (a reason is needed). A confirmed payment counts as received. */
async function verifyPayment(p, result, after, note0) {
  if (!p) return;
  if (!canVerify()) return toast('Only the Accounts team can verify a payment.', true);
  if (payMine(p)) return toast('You added this payment, so someone else has to verify it.', true);
  const who = esc(p.payer_name || 'this payer'), ok = result === 'confirmed';
  if (ok && !await shOk(p, 'Yes, verify this one')) return;
  let sib = []; if (ok && shParse(p)) { try { sib = (await shParts(p)).filter(pdCanVerify); } catch (e) {} }
  let dup = []; if (ok) { try { dup = await pdFind(p); } catch (e) { dup = PD.by[p.id] || []; } }   /* one line on the bank statement can only be one payment */
  const body = '<p style="margin:0 0 12px">' + (ok ? 'Confirm that ' + money(p.amount) + ' from ' + who + ' (' + esc(fmtDate(p.paid_on)) + ') is on the bank statement.' : 'Say why ' + money(p.amount) + ' from ' + who + ' was not found on the bank statement. It will not count as received.') +
    '</p><label class="nx-lbl" for="vpNote">Note' + (ok ? '' : ' *') + '</label><input class="nx-in" id="vpNote" autocomplete="off" value="' + esc(note0 || '') + '" placeholder="' + (ok ? 'Optional, for example the statement line' : 'For example: not on the statement yet') + '">' + (sib.length ? '<p class="nx-help" style="margin:10px 0 0">' + esc(shParse(p).key) + ' On the statement it is one line of ' + money(shParse(p).total) + '.</p>' : '');
  if (dup.length) return openModal({ title: 'Are there two of these on the bank statement?', noFocus: true,
    body: '<p class="nx-pdlead">Yatra has ' + (dup.length + 1) + ' payments that look the same. Each one needs its own line on the statement.</p>' + pdList([p].concat(dup)) + '<label class="nx-lbl" for="vpNote">Note</label><input class="nx-in" id="vpNote" autocomplete="off" placeholder="Optional, for example the statement line">',
    buttons: [{ label: 'Cancel', close: true }, { label: 'Only one', run: async mm => pdOnlyOne(p, dup, $('#vpNote', mm.el).value.trim(), after) }, { label: dup.length > 1 ? 'Yes, all ' + (dup.length + 1) : 'Yes, both', primary: true, run: async mm => {
      await api('rpc/nex_verify_payment', { method: 'POST', body: { p_payment: p.id, p_result: 'confirmed', p_note: $('#vpNote', mm.el).value.trim() || null } });
      if (!PD.off) await pdSayDifferent(p, dup).catch(() => {});
      toast('Payment verified'); after(); } }] });
  return openModal({ title: ok ? 'Verify payment' : 'Money not found', body, buttons: [{ label: 'Cancel', close: true }].concat(sib.length ? [{ label: 'Verify ' + (sib.length === 1 ? 'both parts' : 'all ' + (sib.length + 1) + ' parts'), run: async mm => { await shVerify([p].concat(sib), $('#vpNote', mm.el).value.trim()); toast('All parts verified'); after(); } }] : [], { label: ok ? (sib.length ? 'Verify this part' : 'Verify') : 'Not found', primary: true, run: async mm => {
    const note = $('#vpNote', mm.el).value.trim();
    if (!ok && !note) throw fieldError('#vpNote', 'Say why the money was not found.');
    await api('rpc/nex_verify_payment', { method: 'POST', body: { p_payment: p.id, p_result: result, p_note: note || null } });
    toast(ok ? 'Payment verified' : 'Marked as not received'); after();
  } }) });
}
/* An admin checks that the cash was handed over. The payment must already be on a student's profile, which is where it is recorded. */
function handoverCheck(p, after) {
  if (!p) return;
  if (!ME.admin) return toast('Only admins can check a cash handover.', true);
  if (payMine(p)) return toast('You added this cash, so a different admin has to check the handover.', true);
  return openModal({ title: 'Check cash handover', body: '<p style="margin:0 0 12px">Confirm you have received ' + money(p.amount) + ' in cash for ' + esc(p.payer_name || 'this student') + ' (' + esc(fmtDate(p.paid_on)) + '). It is then recorded as checked on their profile.</p><label class="nx-lbl" for="hoNote">Note</label><input class="nx-in" id="hoNote" autocomplete="off" placeholder="Optional">',
    buttons: [{ label: 'Cancel', close: true }, { label: 'Handover checked', primary: true, run: async mm => {
      await api('rpc/nex_verify_cash_handover', { method: 'POST', body: { p_payment: p.id, p_note: $('#hoNote', mm.el).value.trim() || null } });
      toast('Cash handover checked'); after();
    } }] });
}

/* ---------- payments a hub admin added: Accounts and admins acknowledge them, or say the money was not found ---------- */
const PY_ACK_MAX = 200;   /* the database takes up to 200 at a time */
/* keep the list order, but put the payments of one enrolment next to each other (the group sits where its first payment is) */
function pyGroup(rows) {
  const seen = {}, out = [];
  rows.forEach(r => { if (!r.enrolment_id) { out.push(r); return; } if (seen[r.enrolment_id]) return; seen[r.enrolment_id] = 1; rows.forEach(x => { if (x.enrolment_id === r.enrolment_id) out.push(x); }); });
  return out;
}
const pyInstBadge = r => Number(r.instalment_no) >= 2 ? ' <span class="nx-pill accent">' + ordinal(Number(r.instalment_no)) + ' instalment</span>' : '';
async function autoReview(ids, action, note) {
  if (!canVerify()) { toast('Only Accounts and admins can review these payments.', true); return null; }
  const r = await api('rpc/nex_review_auto_verified', { method: 'POST', body: { p_ids: ids, p_action: action, p_note: note || null } });
  const n = Number(await r.json()); return isNaN(n) ? 0 : n;
}
async function autoAckOne(ids) {
  try { const n = await autoReview(ids, 'ok'); if (n == null) return; toast(n === ids.length ? (n === 1 ? 'Acknowledged' : n + ' payments acknowledged') : n + ' of ' + ids.length + ' acknowledged. The rest were already done.'); render(); }
  catch (e) { toast(e.message, true); }
}
function autoAckAll(rows, after) {
  if (!canVerify()) return toast('Only Accounts and admins can review these payments.', true);
  const ids = (rows || []).map(x => x.id); if (!ids.length) return;
  return openModal({ title: 'Acknowledge ' + ids.length + (ids.length === 1 ? ' payment' : ' payments'), body: '<p style="margin:0">You are saying you have checked ' + (ids.length === 1 ? 'this payment' : 'all ' + ids.length + ' payments on this page') + ' against the bank statement or the cash. Anything not found should be marked Not found instead.</p>',
    buttons: [{ label: 'Cancel', close: true }, { label: 'Acknowledge', primary: true, run: async mm => { const n = await autoReview(ids, 'ok'); toast(n === ids.length ? n + (n === 1 ? ' payment acknowledged' : ' payments acknowledged') : n + ' of ' + ids.length + ' acknowledged. The rest were already done.'); render(); } }] });
}
function autoNotFound(p, after) {
  if (!p) return;
  if (!canVerify()) return toast('Only Accounts and admins can review these payments.', true);
  return openModal({ title: 'Money not found', body: '<p style="margin:0 0 12px">Say why ' + money(p.amount) + ' from ' + esc(p.payer_name || 'this payer') + ' (' + esc(fmtDate(p.paid_on)) + ') was not found. It will not count as received and it leaves the Drafts lists.</p><label class="nx-lbl" for="vpNote">Note *</label><input class="nx-in" id="vpNote" autocomplete="off" placeholder="For example: not on the statement yet">',
    buttons: [{ label: 'Cancel', close: true }, { label: 'Not found', primary: true, run: async mm => {
      const note = $('#vpNote', mm.el).value.trim();
      if (!note) throw fieldError('#vpNote', 'Say why the money was not found.');
      await autoReview([p.id], 'reject', note); toast('Marked as not received'); render();
    } }] });
}


/* =========================================================
   Move, Void, Restore and Delete a payment
   (scripts/sql/payment-moves-1-schema.sql and payment-moves-2-logic.sql; the buttons stay hidden until payMovesReady() says the database has them)
   Void, Restore and Delete: admins. Move and Move back: Processing, Accounts and admins. Move is to another enrolment of the SAME student at once. A move to ANOTHER student
   is a request (pmTransfer) that a different admin approves or declines (pmTransferReview, pmTransferDecline); the payment is frozen while it waits (payment-transfer-*.sql).
   Every one of these goes through a database function, so a toast after one never offers Undo:
   Restore and Move back are the way back, and each change is written to the payment's history (the timeline on the student's Overview tab).
   ========================================================= */
/* the newest history entry of each payment: it decides whether Restore or Move back is shown */
async function pmNewest(ids) {
  const out = {}; if (!ids || !ids.length) return out;
  const rows = await sel('nex_payment_events', 'select=id,payment_id,kind,reverses,from_enrolment_id,to_enrolment_id,created_at&kind=in.(void,restore,move,delete,transfer)&payment_id=in.' + inList(ids) + '&order=created_at.desc,id.desc&limit=1000');   /* request, decline and cancel rows never decide Restore or Move back */
  rows.forEach(r => { if (!out[r.payment_id]) out[r.payment_id] = r; });
  return out;
}
/* the buttons for one payment (a Payments row or a Money tab row). ev = the newest history entry of that payment, if any.
   Void and Delete for good are not here: they are inside the Edit dialog (pmEditExtras), admins only. A voided payment shows Restore, and More (admins) for Delete. */
function pmButtons(p, ev) {
  if (!PAYM.ok || !p) return '';
  const mv = canMovePay(), vd = canVoidPay(), b = [];
  const btn = (k, label, ok, why, cls, extra, aria) => '<button type="button" class="nx-btn sm' + (cls || '') + lockCls(ok) + '" data-pm="' + k + '" data-id="' + esc(p.id) + '" aria-label="' + esc(aria ? aria + ' the payment of ' + money(p.amount) + ' on ' + fmtDate(p.paid_on) : label + ' payment of ' + money(p.amount) + ' on ' + fmtDate(p.paid_on)) + '"' + (ev ? ' data-ev="' + esc(ev.id) + '"' : '') + (extra ? ' data-rid="' + esc(extra) + '"' : '') + lockIf(ok, why) + '>' + lockIco(ok) + label + '</button>';
  const wait = pmPendingFor(p.id);
  if (wait) {   /* a transfer to another student is waiting for a check: the payment is frozen, so Move, Move back, Void, Restore and Delete are hidden */
    b.push(pmPendingPill(wait));
    if (payTransferMine(wait)) b.push(btn('tcancel', 'Cancel request', !ME.viewOnly, LOCK.vo, '', wait.id, 'Cancel the request to move'));
    else if (ME.admin) b.push(btn('treview', 'Review', canDecideTransfer(), payLockWhy(LOCK.admin), ' primary', wait.id, 'Review the request to move'));
    return b.join('');
  }
  if (p.voided_at) {
    if (ev && ev.kind === 'void' && !ev.reverses) b.push(btn('restore', 'Restore', vd, payLockWhy(LOCK.admin)));
    if (vd) b.push(btn('more', 'More', true, '', ' quiet'));   /* Delete for good sits behind this, for admins only */
  } else {
    if (p.student_id && p.verify_status !== 'rejected') b.push(btn('move', 'Move', mv, payLockWhy(LOCK.pay)));
    if (p.student_id && p.verify_status === 'confirmed' && !shParse(p)) b.push(btn('split', 'Split', mv, payLockWhy(LOCK.pay)));
    if (ev && ev.kind === 'move' && !ev.reverses) b.push(btn('back', 'Move back', mv, payLockWhy(LOCK.pay)));
    /* Void and Delete are not on the row: an admin finds them inside Edit (pmEditExtras) */
  }
  return b.join('');
}
/* wire the buttons inside root. find(id) returns the payment row; the page is drawn again after a change. */
function pmBind(root, find) {
  $$('[data-pm]', root).forEach(b => b.onclick = async () => {
    if (b.dataset.busy) return;   /* a fast second press while the facts are loading does nothing */
    const p = find(b.dataset.id); if (!p) return;
    const k = b.dataset.pm;
    b.dataset.busy = '1'; b.classList.add('busy'); b.setAttribute('aria-busy', 'true');   /* the dialog opens after a short read: the button shows it is working */
    try {
      if (k === 'split') return await pmSplit(p); if (k === 'move') return await pmMove(p); if (k === 'more') return pmVoidedMore(p);
      if (k === 'tcancel') return await pmTransferCancel(PMT.byPay[p.id], pmPaidLine(p)); if (k === 'treview') return await pmTransferReview(PMT.byPay[p.id]);
      if (k === 'restore') return await pmUndo(p, b.dataset.ev, 'void'); if (k === 'back') return await pmUndo(p, b.dataset.ev, 'move');
    } finally { delete b.dataset.busy; b.classList.remove('busy'); b.removeAttribute('aria-busy'); }
  });
}
/* after a change the page is drawn again (render). pmDone notes which payment changed and what each Paid figure was; the next draw of the list or the Money tab calls pmSettle, which
   eases the changed row in, scrolls it into view and rolls the Paid figures that changed. Nothing here runs before the save has answered, so a failed save has nothing to put back. */
let PMX = null;
function pmSettle(root, listOnly) {
  if (!PMX || Date.now() - PMX.at > 10000) { PMX = null; return; }
  const b = root.querySelector('[data-pm][data-id="' + PMX.id + '"]'), tr = b && b.closest('tr');
  const cur = PMX; PMX = null;
  if (typeof rowArrive === 'function' && tr) rowArrive(tr, listOnly && cur.kind === 'move' ? 'tint' : cur.kind);   /* in the Payments list the row stays where it is: tint only */
  if (typeof countTick === 'function') $$('[data-paidof]', root).forEach(el => { const was = cur.paid[el.dataset.paidof], now = Number(el.dataset.v); if (was != null && was !== now) countTick(el, now > was ? 1 : -1); });
}
/* call one of the functions. A 404 means the database step has not been run: say so, and stop showing the buttons. */
async function pmRpc(fn, body) {
  try { const r = await api('rpc/' + fn, { method: 'POST', body }); return await r.json(); }
  catch (e) { if (e && e.status === 404) { if (/split/.test(fn)) { /* only this button is missing */ } else if (/transfer/.test(fn)) { PAYT.ok = false; PAYT.p = null; } else { PAYM.ok = false; PAYM.p = null; } throw new Error('This is not switched on yet. Ask an admin to finish the database update, then try again.'); }
    if (e && e.status && !e.offline && /^Request failed/.test(e.message || '')) throw new Error('That did not save, and nothing was changed. Try again. If it keeps happening, tell an admin.');
    throw e; }
}
/* share a payment that is already here between people (scripts/sql/payment-split.sql). The payment keeps the first person's share; the others get their own, with the same verified marks. */
async function pmSplit(p) {
  if (!canMovePay()) return toast(payLockWhy(LOCK.pay), true);
  let s, e; try { [[s], [e]] = await Promise.all([sel('nex_students', 'select=id,first_name,last_name&id=eq.' + p.student_id), p.enrolment_id ? sel('nex_enrolments', 'select=id,qualification_id,year,stage&id=eq.' + p.enrolment_id) : []]); } catch (x) { return showError(x); }
  if (!s) return showError(new Error('This student is no longer in Yatra.'));
  const m = formModal('Split ' + money(p.amount) + ' between people', [{ k: 'amount', label: 'Full payment ($)', type: 'number', value: p.amount }, splitField], async () => {
    const parts = splitRead(m, p.amount); if (!parts) return false;
    const r = await pmRpc('nex_split_payment', { p_payment: p.id, p_parts: parts.map(x => ({ student_id: x.s.id, enrolment_id: x.e ? x.e.id : null, amount: x.amount })) });
    toast('Split between ' + parts.length + ' people: ' + parts.map(x => fullName(x.s) + ' ' + money(x.amount)).join(', ') + '.' + (r && r.queue_reset ? ' It went back to Drafts so Processing can check it again.' : '')); render();
  }, 'Split payment', pmLead('Use this when one payment was for more than one person. It stays verified. If Processing already processed it, it goes back to Drafts for them to check. A split cannot be undone with one button, so check the people first.'));
  $('#f_amount', m.el).readOnly = true; const t = $('#f_split_on', m.el); t.checked = true;
  splitWire(m, () => ({ s, e: e || null, name: fullName(s) })); t.closest('.full').hidden = true; m.split.draw();
  return m;
}
const pmEnrName = e => e ? (qualName(e.qualification_id) || 'Enrolment') + (e.year ? ' · ' + e.year : '') : 'an enrolment';
/* what the student has paid on one enrolment: confirmed payments less its refunds (the same sum as the Money tab) */
function pmPaidOn(pays, refunds, enrolmentId) {
  return payCents(sumPaid((pays || []).filter(x => x.enrolment_id === enrolmentId)) - (refunds || []).filter(r => r.enrolment_id === enrolmentId).reduce((t, r) => t + Number(r.amount || 0), 0));
}
/* before and after on both enrolments of a move. The payment counts only while confirmed, and the refunds linked to it move with it. */
function pmMovePreview(p, fromId, toId, pays, refunds) {
  const counts = payConfirmed(p) ? Number(p.amount || 0) : 0;
  const linked = (refunds || []).filter(r => r.payment_id === p.id).reduce((t, r) => t + Number(r.amount || 0), 0);
  const a = pmPaidOn(pays, refunds, fromId), b = pmPaidOn(pays, refunds, toId);
  return { from: { before: a, after: payCents(a - counts + linked) }, to: { before: b, after: payCents(b + counts - linked) } };
}
/* the student's total paid after this payment stops counting (void or delete) */
const pmAfterPaid = (pays, p) => sumCourse((pays || []).filter(x => x.id !== p.id));
const pmKindWord = total => total >= STUDENT_MIN ? 'Student' : 'Lead';
/* what the person must read before they continue. kind: 'void', 'delete' or 'move'. imp comes from pmImpact. A warning with ack:true needs the tick. */
function pmWarnings(kind, p, imp, target) {
  const w = [], amt = money(p.amount), refunds = (imp.refunds || []).reduce((t, r) => t + Number(r.amount || 0), 0);
  const processed = (imp.queue || []).some(q => q.processing_step === 'processed');
  if (kind === 'move') {
    if (processed) w.push({ text: 'Processing already processed this payment. It goes back to Drafts so Processing checks it again on the new enrolment.' });
    if ((imp.refunds || []).length) w.push({ text: 'A refund of ' + money(refunds) + ' is recorded against this payment. It moves with the payment.' });
    if (payDupes(imp.pays, p).length) w.push({ text: 'This looks like a duplicate of another payment for this student (same date and amount).' + (ME.admin ? ' You are an admin, so you can continue if you have checked it.' : ' Only an admin can move it.'), ack: !!ME.admin, dup: true });
    if (target && enrClosed(target)) w.push({ text: ENR_CLOSED_WARN, ack: true });
    if (!p.enrolment_id && payConfirmed(p) && !(imp.queue || []).length) w.push({ text: 'This payment has no enrolment yet, so Processing has no row for it. A new draft is added for Processing on the new enrolment.' });
    return w;
  }
  if (kind === 'transfer') {   /* a move to ANOTHER student: imp.pays = the student it leaves, imp.toPays = the student it goes to, target = the enrolment it goes to */
    const counts = payConfirmed(p) ? Number(p.amount || 0) : 0;
    if (processed) w.push({ text: 'Processing already processed this payment. It goes back to Drafts so Processing checks it again for the new student.' });
    if ((imp.refunds || []).length) w.push({ text: 'A refund of ' + money(refunds) + ' is recorded against this payment. It moves with the payment.' });
    const probe = Object.assign({}, p, { student_id: target ? target.student_id : null });
    if (payDupes(imp.toPays, probe).length) w.push({ text: 'This looks like a duplicate of another payment for that student (same date and amount).' + (ME.admin ? ' You are an admin, so you can continue if you have checked it.' : ' Only an admin can ask to move it.'), ack: !!ME.admin, dup: true });
    if (target && enrClosed(target)) w.push({ text: ENR_CLOSED_WARN, ack: true });
    if (counts) {   /* the $200 line, both ways */
      const fb = sumCourse(imp.pays), fa = pmAfterPaid(imp.pays, p), tb = sumCourse(imp.toPays), ta = payCents(tb + counts);
      if (fb >= STUDENT_MIN && fa < STUDENT_MIN) w.push({ text: 'The student it leaves goes from ' + money(fb) + ' to ' + money(fa) + '. That is under ' + money(STUDENT_MIN) + ', so they become a Lead.' });
      if (tb < STUDENT_MIN && ta >= STUDENT_MIN) w.push({ text: 'The student it goes to moves from ' + money(tb) + ' to ' + money(ta) + '. That reaches ' + money(STUDENT_MIN) + ', so they become a Student.' });
    }
    if (!p.enrolment_id && payConfirmed(p) && !(imp.queue || []).length) w.push({ text: 'This payment has no enrolment yet, so Processing has no row for it. A new draft is added for Processing on the new enrolment.' });
    return w;
  }
  if (kind === 'restore') {   /* putting it back counts it again: the same duplicate check as a move */
    if (payDupes(imp.pays, p).length) w.push({ text: 'This looks like a duplicate of another payment for this student (same date and amount). Restoring it counts both.', ack: true, dup: true });
    if (target && enrClosed(target)) w.push({ text: ENR_CLOSED_WARN, ack: true });
    return w;
  }
  if (payConfirmed(p)) {
    const before = sumCourse(imp.pays), after = pmAfterPaid(imp.pays, p);
    w.push({ text: 'Their total paid goes from ' + money(before) + ' to ' + money(after) + '.' + (before >= STUDENT_MIN && after < STUDENT_MIN ? ' That is under ' + money(STUDENT_MIN) + ', so they become a Lead.' : '') });
  } else if (p.verify_status === 'pending_verification') w.push({ text: 'This payment is still waiting for Accounts to verify it, so their total paid does not change.' });
  if (processed) w.push({ text: 'Processing has already processed this payment.' });
  if (imp.placed) w.push({ text: 'A placement is already set up on this enrolment.' });
  if ((imp.refunds || []).length) w.push({ text: 'A refund of ' + money(refunds) + ' is recorded against this payment. The refund stays on record, and the enrolment\u2019s paid figure may go lower.', ack: true });
  if (payConfirmed(p) && String(p.method || '').toLowerCase().indexOf('bank') >= 0) w.push({ text: 'Accounts verified this against the bank statement' + (p.verified_by ? ' (' + p.verified_by + ')' : '') + '.' });
  if (kind === 'delete') w.push({ text: 'This erases the payment. Only a copy of it stays in the history, with who deleted it and why.' });
  return w;
}
const pmWarnHtml = ws => ws.length ? '<div class="nx-warnbox nx-pmwarn"><ul>' + ws.map(x => '<li>' + esc(x.text) + '</li>').join('') + '</ul></div>' : '';
const pmReasonHtml = keep => '<div class="nx-pmfield"><label class="nx-lbl" for="pmReason">Reason *</label><textarea class="nx-ta" id="pmReason" rows="3" maxlength="' + PAY_REASON.max + '" aria-required="true" aria-describedby="pmReasonHelp">' + esc(keep || '') + '</textarea><div class="nx-help" id="pmReasonHelp">Say why, so the team can see it later (' + PAY_REASON.min + ' to ' + PAY_REASON.max + ' characters).</div></div>';
const pmAckHtml = text => '<div class="nx-pmfield nx-pmack"><label class="nx-check"><input type="checkbox" id="pmAck"> <span>' + esc(text || 'I have read this and want to continue') + '</span></label></div>';
function pmReadReason(m) { const v = $('#pmReason', m.el).value.trim(), e = payReasonErr(v); if (e) throw fieldError('#pmReason', e); return v; }
function pmNeedAck(m) { const a = $('#pmAck', m.el); if (a && !a.checked) throw fieldError('#pmAck', 'Tick the box to continue.'); }
/* the facts around one payment, read-only: the student's other payments, refunds, the queue row, enrolments and whether a placement exists */
async function pmImpact(p) {
  const sid = p.student_id;
  const enr = sid ? await sel('nex_enrolments', 'select=*&student_id=eq.' + sid + '&deleted_at=is.null&order=enrolled_on.desc.nullslast,created_at.desc') : [];
  const eids = enr.map(e => e.id);
  const [pays, allRefunds, queue, plc, req] = await Promise.all([
    sid ? sel('nex_payments', 'select=*&student_id=eq.' + sid) : [],
    eids.length ? sel('nex_refunds', 'select=id,amount,enrolment_id,payment_id&enrolment_id=in.' + inList(eids)).catch(() => []) : [],
    sel('nex_payment_queue', 'select=id,processing_step,enrolment_id&payment_id=eq.' + p.id).catch(() => []),
    p.enrolment_id ? sel('nex_placements', 'select=id&archived_at=is.null&enrolment_id=eq.' + p.enrolment_id + '&limit=1').catch(() => []) : [],
    p.enrolment_id ? sel('nex_placement_requests', 'select=id&enrolment_id=eq.' + p.enrolment_id + '&limit=1').catch(() => []) : []
  ]);
  return { enr, pays, allRefunds, refunds: allRefunds.filter(r => r.payment_id === p.id), queue, placed: plc.length > 0 || req.length > 0 };
}
const pmWho = p => esc(p.payer_name || 'this payer');
const pmLine = p => money(p.amount) + ' from ' + pmWho(p) + ' (' + esc(fmtDate(p.paid_on)) + ')';
const pmDone = (msg, id, kind, wait) => {
  toast(msg);
  const paid = {}; $$('[data-paidof]').forEach(el => { paid[el.dataset.paidof] = Number(el.dataset.v); });
  PMX = id && kind ? { id, kind, at: Date.now(), paid } : null;
  /* what the To check list looks like now, so the next draw can show what changed (rows glide, the count rolls). Only ever read within 10 seconds, so a first paint never animates. */
  const tops = {}; $$('tr[data-rq]').forEach(tr => { tops[tr.dataset.rq] = tr.offsetTop; });   /* offsetTop, not the screen position: the page's own arriving fade cannot skew it */
  PMT.flip = Object.keys(tops).length ? { tops, at: Date.now() } : null;
  const cn = $('#pySeg [data-v="transfers"] .nx-count'); PMT.tick = cn ? { n: Number(cn.textContent), at: Date.now() } : null;
  if (typeof NAVT !== 'undefined') NAVT.at = 0;   /* the dot on the Payments tab is asked again with this draw, not up to a minute later */
  return wait ? wait.then(() => render()) : render();
};
/* the To check count on the Payments tabs rolls to its new value after a decision (down when a request was decided). Called once the page is drawn. */
function pmTickTransfers() {
  const t = PMT.tick; if (!t) return; PMT.tick = null;
  if (Date.now() - t.at > 10000) return;
  const el = $('#pySeg [data-v="transfers"] .nx-count'), now = el ? Number(el.textContent) : NaN;
  if (el && isFinite(now) && now !== t.n && typeof countTick === 'function') countTick(el, now > t.n ? 1 : -1);
}
const pmLead = html => '<p class="nx-pmlead">' + html + '</p>';

/* ---------- Void ---------- */
async function pmVoid(p) {
  if (ME.viewOnly) return showError(new Error(VIEW_ONLY_MSG), 'Not allowed');
  if (!canVoidPay()) return showError(new Error('Only admins can void a payment.'), 'Not allowed');
  if (!p || p.voided_at) return;
  let imp; try { imp = await pmImpact(p); } catch (e) { return showError(e, 'Could not open that'); }
  const ws = pmWarnings('void', p, imp);
  return openModal({ title: 'Void payment', body: pmLead('Void ' + pmLine(p) + '? It stays on record, greyed out and marked Voided, and it no longer counts as received. An admin can restore it later.') + pmWarnHtml(ws) + pmReasonHtml() + pmAckHtml('I understand and want to void it'),
    buttons: [{ label: 'Cancel', close: true }, { label: 'Void payment', primary: true, run: async m => {
      const reason = pmReadReason(m); pmNeedAck(m);
      await pmRpc('nex_void_payment', { p_payment: p.id, p_reason: reason });
      pmDone('Payment voided', p.id, 'void');
    } }] });
}
/* ---------- Delete for good ---------- */
async function pmDelete(p) {
  if (ME.viewOnly) return showError(new Error(VIEW_ONLY_MSG), 'Not allowed');
  if (!canVoidPay()) return showError(new Error('Only admins can delete a payment.'), 'Not allowed');
  if (!p) return;
  let imp; try { imp = await pmImpact(p); } catch (e) { return showError(e, 'Could not open that'); }
  const ws = pmWarnings('delete', p, imp);
  return openModal({ title: 'Delete payment for good', body: pmLead('<b>Delete ' + pmLine(p) + ' for good?</b> It cannot be put back from here. If you only want it to stop counting, use Void instead.') + pmWarnHtml(ws) + pmReasonHtml() + pmAckHtml('I understand this erases the payment'),
    buttons: [{ label: 'Cancel', close: true }, { label: 'Delete for good', primary: true, cls: 'nx-danger', run: async m => {
      const reason = pmReadReason(m); pmNeedAck(m);
      await pmRpc('nex_delete_payment', { p_payment: p.id, p_reason: reason });
      pmDone('Payment deleted. A copy is in the history.');
    } }] });
}
/* ---------- Move: another enrolment of the same student (at once), or another student (a request) ---------- */
const PM_NO = 'Cannot move this payment';
async function pmMove(p) {
  if (ME.viewOnly) return showError(new Error(VIEW_ONLY_MSG), 'Not allowed');
  if (!canMovePay()) return showError(new Error('Only the Processing and Accounts teams can move a payment.'), 'Not allowed');
  const why = p ? payMoveWhy(p, { id: '-', student_id: p.student_id }) : 'That payment is no longer there.';
  if (why) return showError(new Error(why), PM_NO);
  if (pmPendingFor(p.id)) return showError(new Error('A transfer to another student is waiting for an admin to check. Ask the person who raised it to cancel it, or wait for an admin to decide.'), PM_NO);
  if (!(await payTransferReady().catch(() => false))) return pmMoveSame(p);   /* the database has no transfers yet: only the same-student move */
  const m = openModal({ title: 'Move payment', focusPick: true,
    body: pmLead('Move ' + pmLine(p) + '. Where to?') + '<div class="nx-sel-opt nx-pmpicks">' +
      '<button type="button" class="nx-pick" data-path="same"><span><b>Another enrolment of this student</b><small>Moves at once.</small></span><span class="nx-tag">Choose</span></button>' +
      '<button type="button" class="nx-pick" data-path="other"><span><b>Another student</b><small>A different admin checks it first. Nothing moves until they do.</small></span><span class="nx-tag">Choose</span></button></div>',
    buttons: [{ label: 'Cancel', close: true }] });
  $$('.nx-pick', m.el).forEach(b => b.onclick = () => { m.close(); if (b.dataset.path === 'same') pmMoveSame(p); else pmTransfer(p); });
}
/* ---------- Move to another enrolment of the same student: step 1 choose, step 2 preview and reason. One dialog: step 2 takes the place of step 1 in the same card (m.swap). ---------- */
async function pmMoveSame(p) {
  const NO = PM_NO;
  let imp; try { imp = await pmImpact(p); } catch (e) { return showError(e, 'Could not open that'); }
  const others = imp.enr.filter(e => e.id !== p.enrolment_id);
  if (!others.length) return showError(new Error('This student has no other enrolment to move the payment to. Add the enrolment first, then move the payment.'), NO);
  const draft = { reason: '' };   /* what was typed in step 2: Back keeps it */
  const step1 = () => ({ title: 'Move payment', focusPick: true,
    body: '<div class="nx-help nx-pmstep">Step 1 of 2</div>' + pmLead('Move ' + pmLine(p) + ' to another enrolment of the same student. Choose the enrolment.') + '<div class="nx-sel-opt nx-pmpicks">' +
      others.map(e => '<button type="button" class="nx-pick" data-id="' + esc(e.id) + '"><span><b>' + esc(pmEnrName(e)) + '</b><small>' + esc(statusLabel('enrolment', e.stage)) + (enrClosed(e) ? ' · Closed' : '') + '</small></span><span class="nx-tag">Choose</span></button>').join('') + '</div>',
    buttons: [{ label: 'Cancel', close: true }],
    onShow: m => $$('.nx-pick', m.el).forEach(b => b.onclick = () => { const t = others.find(e => e.id === b.dataset.id); const w = payMoveWhy(p, t); if (w) return showError(new Error(w), NO); m.swap(pmMoveStep2(p, imp, t, () => m.swap(step1()), draft)); }) });
  const first = step1();
  const m = openModal({ title: first.title, body: first.body, buttons: first.buttons, focusPick: true });
  first.onShow(m);
}
function pmMoveStep2(p, imp, tgt, back, draft) {
  draft = draft || { reason: '' };
  const src = imp.enr.find(e => e.id === p.enrolment_id), pv = pmMovePreview(p, p.enrolment_id, tgt.id, imp.pays, imp.allRefunds);
  const ws = pmWarnings('move', p, imp, tgt), dup = payDupes(imp.pays, p).length > 0, blocked = dup && !ME.admin;
  const side = (lbl, e, x) => '<div class="nx-pmside"><div class="nx-lbl">' + lbl + '</div><div class="nx-pmrow"><b>' + esc(e ? pmEnrName(e) : 'No enrolment yet') + (e && enrClosed(e) ? ' <span class="nx-pill">Closed</span>' : '') + '</b><span>Paid ' + money(x.before) + ' <span aria-hidden="true">→</span><span class="nx-sr"> to </span> <b>' + money(x.after) + '</b></span></div></div>';
  return { title: 'Move payment',
    body: '<div class="nx-help nx-pmstep">Step 2 of 2</div>' + pmLead('Move ' + pmLine(p) + '.') +
      '<div class="nx-pmcard" role="group" aria-label="Paid before and after">' + side('From', src, pv.from) + side('To', tgt, pv.to) + '<div class="nx-help">The student’s total paid does not change.</div></div>' +
      pmWarnHtml(ws) + pmReasonHtml(draft.reason) + (ws.some(x => x.ack) ? pmAckHtml('I understand and want to move it') : ''),
    buttons: [{ label: 'Back', run: async m => { const r = $('#pmReason', m.el); if (r) draft.reason = r.value; back(); return false; } }, { label: 'Move payment', primary: true, run: async m => {
      if (blocked) throw new Error('Only an admin can move a possible duplicate.');
      const reason = pmReadReason(m); pmNeedAck(m);
      const r = await pmRpc('nex_move_payment', { p_payment: p.id, p_to_enrolment: tgt.id, p_reason: reason, p_force_duplicate: dup && !!ME.admin });
      pmDone('Payment moved' + (r && r.queue_reset ? '. Processing will check it again.' : ''), p.id, 'move');
    } }] };
}
/* ---------- Restore (undo a void) and Move back (undo a move) ---------- */
async function pmUndo(p, evId, kind) {
  const restore = kind === 'void';
  if (ME.viewOnly) return showError(new Error(VIEW_ONLY_MSG), 'Not allowed');
  if (restore ? !canVoidPay() : !canMovePay()) return showError(new Error(restore ? 'Only admins can restore a payment.' : 'Only the Processing and Accounts teams can move a payment.'), 'Not allowed');
  if (!evId) return showError(new Error('There is no history entry to undo for this payment.'), restore ? 'Cannot restore this payment' : 'Cannot move this payment back');
  let ev, e, imp = null;
  try {
    if (restore) imp = await pmImpact(p);   /* Restore counts the payment again, so it gets the same duplicate check as a move */
    ev = (await sel('nex_payment_events', 'select=id,kind,reverses,from_enrolment_id,to_enrolment_id,reason,by_name,created_at&id=eq.' + evId))[0];
    const eid = restore ? p.enrolment_id : ev && ev.from_enrolment_id;
    e = eid ? (await sel('nex_enrolments', 'select=*&id=eq.' + eid))[0] : null;
  } catch (err) { return showError(err, 'Could not open that'); }
  if (!ev) return showError(new Error('That history entry is no longer there. Reload the page.'), 'Could not open that');
  const ws = pmWarnings('restore', p, imp || { pays: [], refunds: [], queue: [] }, e), closed = ws.some(x => x.ack), dup = restore && payDupes(imp.pays, p).length > 0;
  if (!restore) { ws.length = 0; if (enrClosed(e)) ws.push({ text: ENR_CLOSED_WARN, ack: true }); }   /* Move back: only the closed warning applies */
  return openModal({ title: restore ? 'Restore payment' : 'Move payment back', body: pmLead(restore ? 'Restore ' + pmLine(p) + '? It counts as received again.' : 'Move ' + pmLine(p) + ' back to ' + (e ? '<b>' + esc(pmEnrName(e)) + '</b>' : 'no enrolment') + '? Its Processing row goes back as it was.') +
    '<p class="nx-muted nx-pmlead">' + esc(restore ? 'Voided' : 'Moved') + ' by ' + esc(ev.by_name || 'staff') + ' on ' + esc(fmtDate(ev.created_at)) + (ev.reason ? ': ' + esc(ev.reason) : '.') + '</p>' + pmWarnHtml(ws) + pmReasonHtml() + (ws.some(x => x.ack) ? pmAckHtml(restore ? 'I understand and want to restore it' : 'I understand and want to move it back') : ''),
    buttons: [{ label: 'Cancel', close: true }, { label: restore ? 'Restore' : 'Move back', primary: true, run: async m => {
      const reason = pmReadReason(m); pmNeedAck(m);
      await pmRpc('nex_undo_payment_event', { p_event: evId, p_reason: reason, p_force_duplicate: dup });
      pmDone(restore ? 'Payment restored' : 'Payment moved back', p.id, restore ? 'tint' : 'move');
    } }] });
}
/* ---------- Move to another STUDENT: a request that a different admin checks (nex_request_payment_transfer) ---------- */
/* the requests waiting on these payments, by payment id. pmButtons reads PMT.byPay, so a list or a student page loads it (pmPendingOf) before it draws. */
const PMT = { byPay: {}, flip: null, tick: null, refocus: 0 };   /* flip: where the To check rows were, tick: the To check count, both from just before a decision (see pmDone); refocus: put keyboard focus back into the list */
const pmPendingFor = id => (PAYT.ok && PMT.byPay[id]) || null;
async function pmPendingOf(ids) {
  (ids || []).forEach(i => { delete PMT.byPay[i]; });
  if (!PAYT.ok || !ids || !ids.length) return PMT.byPay;
  const rows = await sel('nex_payment_transfer_requests', 'select=id,payment_id,from_student_id,to_student_id,to_enrolment_id,requested_by,requested_uid,requested_at,reason&status=eq.pending&payment_id=in.' + inList(ids));
  rows.forEach(r => { PMT.byPay[r.payment_id] = r; });
  return PMT.byPay;
}
/* "today", "1 day ago", "3 days ago" */
function pmAgo(iso, now) {
  const t = Date.parse(iso); if (isNaN(t)) return '';
  const d = Math.max(0, Math.floor(((now || Date.now()) - t) / 86400000));
  return d === 0 ? 'today' : d === 1 ? '1 day ago' : d + ' days ago';
}
/* amber once a request has waited a week: the pill says Waiting for admin check either way, and the line under it says how long (so colour is never the only signal) */
const PM_LATE_DAYS = 7;
const pmLate = req => { const t = Date.parse(req && req.requested_at); return !isNaN(t) && Date.now() - t >= PM_LATE_DAYS * 86400000; };
const pmAskedBy = req => payTransferMine(req) ? 'you' : (req.requested_by || 'staff');
const pmPendingPill = req => '<span class="nx-pmwaitbox"><span class="nx-pill ' + (pmLate(req) ? 'warn' : 'info') + '">Waiting for admin check</span><small class="nx-muted">Asked by ' + esc(pmAskedBy(req)) + ', ' + esc(pmAgo(req.requested_at)) + '</small></span>';
/* before and after for BOTH students and both enrolments. fromPays and toPays are every payment of each student; the refunds linked to the payment move with it. */
function pmTransferPreview(p, fromEnrId, toEnrId, fromPays, toPays, fromRefunds, toRefunds) {
  const counts = payConfirmed(p) ? Number(p.amount || 0) : 0;
  const fb = sumCourse(fromPays), tb = sumCourse(toPays), fa = payCents(fb - (payClass(p) ? 0 : counts)), ta = payCents(tb + counts);
  const e = pmMovePreview(p, fromEnrId, toEnrId, (fromPays || []).concat(toPays || []), (fromRefunds || []).concat(toRefunds || []));
  return { from: { total: { before: fb, after: fa }, kind: { before: pmKindWord(fb), after: pmKindWord(fa) }, enr: e.from }, to: { total: { before: tb, after: ta }, kind: { before: pmKindWord(tb), after: pmKindWord(ta) }, enr: e.to } };
}
const pmArrow = '<span aria-hidden="true">→</span><span class="nx-sr"> to </span>';
const pmBA = (a, b) => '<span class="nx-sr">from </span>' + money(a) + ' ' + pmArrow + ' <b>' + money(b) + '</b>';
/* one student's side of a transfer: who, what they have paid before and after, whether that changes Lead or Student, and the enrolment the payment leaves or joins */
const pmStudentSide = (lbl, name, enr, closed, v) => {
  const row = (a, b) => '<div class="nx-pmrow"><span>' + a + '</span><span>' + b + '</span></div>';
  return '<div class="nx-pmside"><div class="nx-lbl">' + lbl + '</div><div class="nx-pmname"><b>' + esc(name) + '</b></div>' +
    row('Total paid', pmBA(v.total.before, v.total.after)) +
    row('Counts as', v.kind.before !== v.kind.after ? esc(v.kind.before) + ' ' + pmArrow + ' <b>' + esc(v.kind.after) + '</b>' : esc(v.kind.before)) +
    row(esc(enr) + (closed ? ' <span class="nx-pill">Closed</span>' : ''), 'Paid on it ' + pmBA(v.enr.before, v.enr.after)) + '</div>';
};
const pmCardHtml = (a, b) => '<div class="nx-pmcard" role="group" aria-label="Paid before and after"><div class="nx-help">Before <span aria-hidden="true">→</span><span class="nx-sr">and</span> after the move</div>' + a + b + '</div>';
/* what the person asking needs to know about the other student: their enrolments, payments and refunds */
async function pmStudentFacts(sid) {
  const enr = await sel('nex_enrolments', 'select=*&student_id=eq.' + sid + '&deleted_at=is.null&order=enrolled_on.desc.nullslast,created_at.desc');
  const eids = enr.map(e => e.id);
  const [pays, refunds] = await Promise.all([sel('nex_payments', 'select=*&student_id=eq.' + sid), eids.length ? sel('nex_refunds', 'select=id,amount,enrolment_id,payment_id&enrolment_id=in.' + inList(eids)).catch(() => []) : []]);
  return { enr, pays, refunds };
}
async function pmTransfer(p) {
  const NO = PM_NO;
  if (ME.viewOnly) return showError(new Error(VIEW_ONLY_MSG), 'Not allowed');
  if (!canRequestTransfer()) return showError(new Error('Only the Processing and Accounts teams can ask to move a payment to another student.'), 'Not allowed');
  if (!(await payTransferReady().catch(() => false))) return showError(new Error('This is not switched on yet. Ask an admin to finish the database update, then try again.'), 'Not allowed');
  const why = p ? payMoveWhy(p, { id: '-', student_id: p.student_id }) : 'That payment is no longer there.';
  if (why) return showError(new Error(why), NO);
  if (pmPendingFor(p.id)) return showError(new Error('A transfer to another student is already waiting for an admin to check.'), NO);
  pickStudent('Move payment to which student?', async st => {
    if (st.id === p.student_id) return showError(new Error('That is the same student. Use Move payment to move it to another enrolment of this student.'), NO);
    /* the picker has closed: show the dialog at once and fill it in, so a slow phone connection never shows a blank screen */
    const m = openModal({ title: 'Move payment to another student', body: '<p class="nx-help" role="status">Opening ' + esc(fullName(st)) + '\u2026</p>', noFocus: true, buttons: [{ label: 'Cancel', close: true }] });
    pmFocusCard(m);
    let imp, tf; try { let nm; [imp, tf, nm] = await Promise.all([pmImpact(p), pmStudentFacts(st.id), pmStudentName(p.student_id)]); imp.fromName = nm; } catch (e) { return showError(e, 'Could not open that'); }
    if (!tf.enr.length) return showError(new Error(fullName(st) + ' has no enrolment to move the payment to. Add the enrolment first, then try again.'), NO);
    const draft = { reason: '' };
    const step1 = () => ({ title: 'Move payment to another student', focusPick: true,
      body: '<div class="nx-help nx-pmstep">Step 1 of 2</div>' + pmLead('Move ' + pmPaidLine(p) + ' to <b>' + esc(fullName(st)) + '</b>. Choose their enrolment.') + '<div class="nx-sel-opt nx-pmpicks">' +
        tf.enr.map(e => '<button type="button" class="nx-pick" data-id="' + esc(e.id) + '"><span><b>' + esc(pmEnrName(e)) + '</b><small>' + esc(statusLabel('enrolment', e.stage)) + (enrClosed(e) ? ' \u00b7 Closed' : '') + '</small></span><span class="nx-tag">Choose</span></button>').join('') + '</div>',
      buttons: [{ label: 'Cancel', close: true }],
      onShow: m => $$('.nx-pick', m.el).forEach(b => b.onclick = () => { const t = tf.enr.find(e => e.id === b.dataset.id); const w = payTransferWhy(p, t); if (w) return showError(new Error(w), NO); m.swap(pmTransferStep2(p, imp, st, tf, t, () => m.swap(step1()), draft)); }) });
    m.swap(step1());
  });
}
/* a dialog that opens on its own text: the cursor stays off the first field, so a phone does not open its keyboard over what has to be read first */
function pmFocusCard(m) { setTimeout(() => { const c = $('.modal', m.el); if (c && !m.gone) { c.tabIndex = -1; try { c.focus({ preventScroll: true }); } catch (e) {} } }, 40); }
/* the name of the student a payment leaves (the list rows only carry their id) */
async function pmStudentName(id) {
  if (!id) return 'The student it leaves';
  const r = await sel('nex_students', 'select=id,first_name,last_name&id=eq.' + id).catch(() => []);
  return r && r[0] ? fullName(r[0]) : 'The student it leaves';
}
function pmTransferStep2(p, imp, st, tf, tgt, back, draft) {
  draft = draft || { reason: '' };
  const src = imp.enr.find(e => e.id === p.enrolment_id), pv = pmTransferPreview(p, p.enrolment_id, tgt.id, imp.pays, tf.pays, imp.allRefunds, tf.refunds);
  const ws = pmWarnings('transfer', p, { pays: imp.pays, toPays: tf.pays, refunds: imp.refunds, queue: imp.queue }, tgt), dup = ws.some(x => x.dup), blocked = dup && !ME.admin;
  const fromName = imp.fromName || 'The student it leaves';
  return { title: 'Move payment to another student', noFocus: true, onShow: pmFocusCard,
    body: '<div class="nx-help nx-pmstep">Step 2 of 2</div>' + pmLead('Ask to move ' + pmPaidLine(p) + ' to <b>' + esc(fullName(st)) + '</b>. It is sent to the admins to check. <b>Nothing moves until a different admin approves it.</b>') +
      pmCardHtml(pmStudentSide('From', fromName, src ? pmEnrName(src) : 'No enrolment yet', src && enrClosed(src), pv.from), pmStudentSide('To', fullName(st), pmEnrName(tgt), enrClosed(tgt), pv.to)) +
      pmWarnHtml(ws) + pmReasonHtml(draft.reason) + (ws.some(x => x.ack) ? pmAckHtml('I understand and want to send it') : ''),
    buttons: [{ label: 'Back', run: async m => { const r = $('#pmReason', m.el); if (r) draft.reason = r.value; back(); return false; } }, { label: 'Send for checking', primary: true, run: async m => {
      if (blocked) throw new Error('Only an admin can ask to move a possible duplicate.');
      const reason = pmReadReason(m); pmNeedAck(m);
      await pmRpc('nex_request_payment_transfer', { p_payment: p.id, p_to_enrolment: tgt.id, p_reason: reason, p_force_duplicate: dup && !!ME.admin, p_ack_closed: enrClosed(tgt) });
      pmDone('Sent to the admins to check. Nothing has moved yet.', p.id, 'tint');
    } }] };
}
/* the payment a request is about, in one line of words: "$100 paid by Test Payer on 4 Dec 2026" */
const pmPaidLine = p => money(p.amount) + (p.payer_name ? ' paid by ' + esc(p.payer_name) : '') + ' on ' + esc(fmtDate(p.paid_on));
/* a request that an admin has just approved or declined. Its row (in Payments > To check) leaves first, toward the Decided list (120ms), then the page is drawn again, the rows below glide up
   into the gap and the count rolls down. The save is already done when this runs: nothing here comes before the database or waits for it, and a failed save never gets here.
   Reduced motion: the row fades and the count fades, nothing slides. */
function pmDecided(m, req, msg, payId, kind) {
  const tr = $('tr[data-rq="' + req.id + '"]'), lv = tr && typeof rowLeave === 'function' ? rowLeave(tr, 1) : null;
  PMT.refocus = Date.now();
  m.close();
  const done = pmDone(msg, payId, kind, lv && lv.done);
  if (lv) done.catch(() => lv.undo());   /* a page that would not draw again puts the row back */
  return false;
}
/* the asker takes a request back while it waits. line (optional) names the payment. */
async function pmTransferCancel(req, line, named) {   /* named: line already says 'from A to B' (the To check list), so nothing is added after it */
  if (ME.viewOnly) return showError(new Error(VIEW_ONLY_MSG), 'Not allowed');
  if (!req) return showError(new Error('That request is no longer waiting. Reload the page.'), 'Could not open that');
  if (!payTransferMine(req)) return showError(new Error('Only the person who asked can cancel this request.'), 'Not allowed');
  return openModal({ title: 'Cancel request', body: pmLead('Cancel the request to move ' + (line || 'this payment') + (named ? '' : ' to another student') + '? The payment stays where it is and can be changed again.') + '<div class="nx-pmfield"><label class="nx-lbl" for="pmReason">Reason (optional)</label><textarea class="nx-ta" id="pmReason" rows="2" maxlength="' + PAY_REASON.max + '"></textarea></div>',
    buttons: [{ label: 'Keep it', close: true }, { label: 'Cancel request', primary: true, run: async m => {
      const v = $('#pmReason', m.el).value.trim(); if (v) { const e = payReasonErr(v); if (e) throw fieldError('#pmReason', e); }
      await pmRpc('nex_cancel_payment_transfer', { p_request: req.id, p_reason: v || null });
      pmDone('Request cancelled. The payment can be changed again.', req.payment_id, 'tint');
    } }] });
}
/* an admin declines: a reason is needed. line (optional) names what is being declined. */
async function pmTransferDecline(req, line) {
  if (ME.viewOnly) return showError(new Error(VIEW_ONLY_MSG), 'Not allowed');
  if (!canDecideTransfer()) return showError(new Error('Only admins can decline a transfer.'), 'Not allowed');
  if (!req) return showError(new Error('That request is no longer waiting. Reload the page.'), 'Could not open that');
  if (payTransferMine(req)) return showError(new Error('You asked for this transfer, so a different admin has to check it. You can cancel it instead.'), 'Not allowed');
  return openModal({ title: 'Decline transfer', body: pmLead('Decline the request to move ' + (line || 'this payment to another student') + '? The payment stays where it is. Say why, so the person who asked can see it.') + pmReasonHtml(),
    buttons: [{ label: 'Back', close: true }, { label: 'Decline', primary: true, cls: 'nx-danger', run: async m => {
      const reason = pmReadReason(m);
      await pmRpc('nex_decline_payment_transfer', { p_request: req.id, p_reason: reason });
      return pmDecided(m, req, 'Request declined. Nothing moved.', req.payment_id, 'tint');
    } }] });
}
/* why a waiting request can no longer be approved ('' = it can). The database checks the same again when it is approved. */
function pmTransferStale(req, pay, tgt, stu) {
  if (!pay) return 'That payment no longer exists.';
  if (pay.voided_at) return 'This payment has been voided since it was asked.';
  if (pay.verify_status === 'rejected') return 'This payment is now marked Not received.';
  if (pay.student_id !== req.from_student_id || (pay.enrolment_id || null) !== (req.from_enrolment_id || null)) return 'The payment is no longer where it was when this was asked.';
  if (Number(pay.amount) !== Number(req.amount)) return 'The amount of the payment has changed since this was asked.';
  if (!tgt || tgt.deleted_at) return 'The enrolment it was going to is no longer there.';
  if (tgt.student_id !== req.to_student_id) return 'That enrolment now belongs to a different student.';
  if (!stu || stu.deleted_at) return 'That student is no longer there.';
  return '';
}
/* an admin (never the one who asked) checks a request against the live data, then approves or declines it */
async function pmTransferReview(req) {
  if (ME.viewOnly) return showError(new Error(VIEW_ONLY_MSG), 'Not allowed');
  if (!canDecideTransfer()) return showError(new Error('Only admins can check a transfer.'), 'Not allowed');
  if (!req) return showError(new Error('That request is no longer waiting. Reload the page.'), 'Could not open that');
  if (payTransferMine(req)) return showError(new Error('You asked for this transfer, so a different admin has to check it.'), 'Not allowed');
  let cur, pay, tgt, sFrom, sTo, srcE, fromF, toF, queue;
  try {
    cur = (await sel('nex_payment_transfer_requests', 'select=*&id=eq.' + req.id))[0];
    if (!cur) return showError(new Error('That request no longer exists. Reload the page.'), 'Could not open that');
    if (cur.status !== 'pending') return showError(new Error('Already decided by ' + (cur.decided_by || 'someone') + '. It was ' + cur.status + '.'), 'Already decided');
    [pay, tgt, sFrom, sTo, srcE] = await Promise.all([
      sel('nex_payments', 'select=*&id=eq.' + cur.payment_id).then(r => r[0]),
      sel('nex_enrolments', 'select=*&id=eq.' + cur.to_enrolment_id).then(r => r[0]),
      sel('nex_students', 'select=id,first_name,last_name,deleted_at&id=eq.' + cur.from_student_id).then(r => r[0]),
      sel('nex_students', 'select=id,first_name,last_name,deleted_at&id=eq.' + cur.to_student_id).then(r => r[0]),
      cur.from_enrolment_id ? sel('nex_enrolments', 'select=*&id=eq.' + cur.from_enrolment_id).then(r => r[0]) : null]);
    [fromF, toF, queue] = await Promise.all([pmStudentFacts(cur.from_student_id), pmStudentFacts(cur.to_student_id), pay ? sel('nex_payment_queue', 'select=id,processing_step,enrolment_id&payment_id=eq.' + pay.id).catch(() => []) : []]);
  } catch (e) { return showError(e, 'Could not open that'); }
  const stale = pmTransferStale(cur, pay, tgt, sTo);
  const names = (sFrom && !sFrom.deleted_at ? '<b>' + esc(fullName(sFrom)) + '</b>' : 'a student who is no longer there') + ' to ' + (sTo && !sTo.deleted_at ? '<b>' + esc(fullName(sTo)) + '</b>' : 'a student who is no longer there');
  const line = (pay ? pmPaidLine(pay) : esc(money(cur.amount))) + ' from ' + names;
  const asked = '<div class="nx-pmask"><div class="nx-lbl">Asked by ' + esc(cur.requested_by || 'staff') + ' on ' + esc(fmtDate(cur.requested_at)) + ' (' + esc(pmAgo(cur.requested_at)) + ')</div><div>' + esc(cur.reason) + '</div></div>';
  if (stale) {   /* the request cannot be carried out any more: the only thing left is to decline it */
    const m = openModal({ title: 'Check transfer', noFocus: true, body: pmLead('<b>This request can no longer be approved.</b> ' + esc(stale) + ' Decline it to close it.') + asked,
      buttons: [{ label: 'Decline', primary: true, cls: 'nx-danger', run: async m => { m.close(); pmTransferDecline(cur, line); return false; } }] });
    pmFocusCard(m); return m;
  }
  const pv = pmTransferPreview(pay, pay.enrolment_id, tgt.id, fromF.pays, toF.pays, fromF.refunds, toF.refunds);
  const ws = pmWarnings('transfer', pay, { pays: fromF.pays, toPays: toF.pays, refunds: fromF.refunds.filter(r => r.payment_id === pay.id), queue }, tgt), dup = ws.some(x => x.dup);
  const m = openModal({ title: 'Check transfer', noFocus: true,
    body: pmLead('Move ' + line + '? Check the figures, then approve or decline.') + asked +
      pmCardHtml(pmStudentSide('From', fullName(sFrom), srcE ? pmEnrName(srcE) : 'No enrolment yet', srcE && enrClosed(srcE), pv.from), pmStudentSide('To', fullName(sTo), pmEnrName(tgt), enrClosed(tgt), pv.to)) +
      pmWarnHtml(ws) + '<div class="nx-pmfield"><label class="nx-lbl" for="pmNote">Note (optional)</label><textarea class="nx-ta" id="pmNote" rows="2" maxlength="' + PAY_REASON.max + '"></textarea></div>' + (ws.some(x => x.ack) ? pmAckHtml('I have checked this and want to move the payment') : ''),
    buttons: [{ label: 'Decline', run: async m => { m.close(); pmTransferDecline(cur, line); return false; } }, { label: 'Approve and move', primary: true, run: async m => {
      const note = $('#pmNote', m.el).value.trim(); if (note) { const e = payReasonErr(note); if (e) throw fieldError('#pmNote', e); }
      pmNeedAck(m);
      const r = await pmRpc('nex_approve_payment_transfer', { p_request: cur.id, p_note: note || null, p_force_duplicate: dup, p_ack_closed: enrClosed(tgt) });
      return pmDecided(m, cur, 'Payment moved to ' + fullName(sTo) + (r && r.queue_reset ? '. Processing will check it again.' : '.'), pay.id, 'move');
    } }] });
  pmFocusCard(m); return m;
}
/* a button that opens a dialog after a short read: it shows it is working, and a second press while it works does nothing */
function pmGuard(b, fn) {
  if (b.dataset.busy) return;
  b.dataset.busy = '1'; b.classList.add('busy'); b.setAttribute('aria-busy', 'true');
  return Promise.resolve().then(fn).finally(() => { delete b.dataset.busy; b.classList.remove('busy'); b.removeAttribute('aria-busy'); });
}
/* the admins' list: Payments > To check. Requests waiting, or already decided. The payments, students and enrolments are read by id because the request table has no links to them.
   On a phone each request is a small card (CSS .nx-trtable), so Review and Decline are not off to the right. */
async function pyTransfers(body, alive, reload) {
  const list = PY.tsub === 'list' && PML.on, waiting = !list && PY.tsub !== 'decided';
  const tog = '<div class="nx-toolbar"><div class="nx-seg" id="pyTsub" role="group" aria-label="Transfers list">' + [['waiting', 'Waiting'], ['decided', 'Decided']].concat(PML.on ? [['list', 'Wrong student list']] : []).map(([k, l]) => '<button data-ts="' + k + '" aria-pressed="' + ((list ? 'list' : waiting ? 'waiting' : 'decided') === k) + '">' + l + '</button>').join('') + '</div><span class="nx-help">' + (list ? 'Payments found on the wrong student. One admin asks, a different admin approves.' : waiting ? 'Moving a payment to another student needs a different admin to approve it. Oldest first.' : 'Approved, declined and cancelled requests. Newest first.') + '</span></div>';
  const bindTog = () => $$('[data-ts]', body).forEach(b => b.onclick = () => { if (b.getAttribute('aria-pressed') === 'true') return; PY.tsub = b.dataset.ts; PMT.refocus = Date.now(); reload(); });
  if (list) return pmlDraw(body, alive, reload, tog, bindTog);
  let rows, P = {}, S = {}, E = {};
  try {
    rows = await sel('nex_payment_transfer_requests', 'select=*&status=' + (waiting ? 'eq.pending&order=requested_at.asc,id.asc' : 'neq.pending&order=decided_at.desc,id.desc') + '&limit=100');
    if (!alive()) return;
    const uniq = a => Array.from(new Set(a.filter(Boolean)));
    const ids = k => uniq(rows.map(r => r[k]));
    const [pays, stus, enrs] = await Promise.all([
      rows.length ? sel('nex_payments', 'select=id,amount,paid_on,payer_name,student_id,enrolment_id,verify_status,voided_at&id=in.' + inList(ids('payment_id'))) : [],
      rows.length ? sel('nex_students', 'select=id,first_name,last_name,deleted_at&id=in.' + inList(uniq(ids('from_student_id').concat(ids('to_student_id'))))) : [],
      rows.length ? sel('nex_enrolments', 'select=id,student_id,qualification_id,year,stage,deleted_at&id=in.' + inList(uniq(ids('from_enrolment_id').concat(ids('to_enrolment_id'))))) : []]);
    if (!alive()) return;
    pays.forEach(x => { P[x.id] = x; }); stus.forEach(x => { S[x.id] = x; }); enrs.forEach(x => { E[x.id] = x; });
  } catch (e) {
    if (!alive()) return;
    body.innerHTML = tog + empty('Could not load the transfers', (e && e.message) || 'Check your connection and press Refresh.'); bindTog(); return;
  }
  const sName = id => S[id] && !S[id].deleted_at ? fullName(S[id]) : 'A student who is no longer there';
  const row = r => {
    const p = P[r.payment_id], mine = payTransferMine(r), gone = !p || !S[r.from_student_id] || !S[r.to_student_id] || S[r.to_student_id].deleted_at || !E[r.to_enrolment_id], late = waiting && pmLate(r);
    const en = id => E[id] ? pmEnrName(E[id]) : 'No enrolment';
    const line = (p ? pmPaidLine(p) : esc(money(r.amount))) + ' from <b>' + esc(sName(r.from_student_id)) + '</b> to <b>' + esc(sName(r.to_student_id)) + '</b>';
    const what = ' the request to move ' + money(r.amount) + ' from ' + sName(r.from_student_id) + ' to ' + sName(r.to_student_id);
    let act;
    if (!waiting) act = '<span class="nx-pill ' + (r.status === 'approved' ? 'ok' : r.status === 'declined' ? 'bad' : '') + '">' + esc(r.status === 'approved' ? 'Approved' : r.status === 'declined' ? 'Declined' : 'Cancelled') + '</span> <small>by ' + esc(r.decided_by || 'staff') + ', ' + esc(fmtDate(r.decided_at)) + '</small>' + (r.decision_note ? '<div class="nx-diff">' + esc(r.decision_note) + '</div>' : '');
    else if (mine) act = '<span class="nx-muted">A different admin must check this</span> <button class="nx-btn sm quiet" data-tc="' + esc(r.id) + '" aria-label="' + esc('Cancel' + what) + '">Cancel request</button>';
    else if (gone) act = '<span class="nx-muted">The payment or student no longer exists</span> <button class="nx-btn sm" data-td="' + esc(r.id) + '" aria-label="' + esc('Decline' + what) + '">Decline</button>';
    else act = '<span class="nx-btnrow"><button class="nx-btn sm primary" data-tr="' + esc(r.id) + '" aria-label="' + esc('Review' + what) + '">Review</button> <button class="nx-btn sm" data-td="' + esc(r.id) + '" aria-label="' + esc('Decline' + what) + '">Decline</button></span>';
    return '<tr data-rq="' + esc(r.id) + '"' + (waiting && mine ? ' class="nx-pmmine"' : '') + '><td data-l="Asked">' + esc(fmtDate(r.requested_at)) + '<div class="nx-muted' + (late ? ' nx-pmlate' : '') + '">' + esc(mine ? 'You' : r.requested_by || 'staff') + ', ' + esc(pmAgo(r.requested_at)) + '</div></td>' +
      '<td class="nx-money" data-l="Payment">' + money(r.amount) + (p ? '<div class="nx-muted">' + esc(fmtDate(p.paid_on)) + (p.payer_name ? ' \u00b7 ' + esc(p.payer_name) : '') + '</div>' : '') + '</td>' +
      '<td data-l="From"><b>' + esc(sName(r.from_student_id)) + '</b><div class="nx-muted">' + esc(en(r.from_enrolment_id)) + '</div></td><td data-l="To"><b>' + esc(sName(r.to_student_id)) + '</b><div class="nx-muted">' + esc(en(r.to_enrolment_id)) + '</div></td><td data-l="Reason">' + esc(r.reason) + '</td><td class="nx-pmact">' + act + '</td></tr>';
  };
  body.innerHTML = tog + (rows.length ? '<div class="nx-tablewrap"><table class="nx-table tight nx-trtable"><thead><tr><th>Asked</th><th>Payment</th><th>From</th><th>To</th><th>Reason</th><th><span class="nx-sr">What to do</span></th></tr></thead><tbody>' + rows.map(row).join('') + '</tbody></table></div>'
    : empty(waiting ? 'Nothing waiting to be checked' : 'No transfers decided yet', waiting ? 'When someone asks to move a payment to another student, it shows here for an admin to check.' : 'Requests that were approved, declined or cancelled show here.'));
  bindTog();
  const find = id => rows.find(x => x.id === id), lineOf = id => { const r = find(id); if (!r) return ''; const p = P[r.payment_id]; return (p ? pmPaidLine(p) : esc(money(r.amount))) + ' from <b>' + esc(sName(r.from_student_id)) + '</b> to <b>' + esc(sName(r.to_student_id)) + '</b>'; };
  $$('[data-tr]', body).forEach(b => b.onclick = () => pmGuard(b, () => pmTransferReview(find(b.dataset.tr))));
  $$('[data-td]', body).forEach(b => b.onclick = () => pmTransferDecline(find(b.dataset.td), lineOf(b.dataset.td)));
  $$('[data-tc]', body).forEach(b => b.onclick = () => pmTransferCancel(find(b.dataset.tc), lineOf(b.dataset.tc), true));
}
/* ---------- To check > Wrong student list (nex_payment_move_list, scripts/sql/payment-move-list.sql) ----------
   Payments a check found on the wrong student. An admin ticks and asks for many at once; a different admin ticks and approves. Each row is still its own request and its own approval in the database.
   Nothing shows until the table is there and has rows. */
const PML = { on: false, left: 0, res: {} };   /* res: why the last try did not work, by list id */
async function pmlLeft() {
  if (!ME.admin) return 0;
  try {
    const rows = await sel('nex_payment_move_list', 'select=to_student_id,nex_payments(student_id)&limit=500');
    PML.on = rows.length > 0; PML.left = rows.filter(r => r.nex_payments && r.nex_payments.student_id !== r.to_student_id).length;
  } catch (e) { PML.on = false; PML.left = 0; }
  return PML.left;
}
/* what each row needs next: moved, ask, mine (I asked, someone else approves), approve, or course (the student has no course to move it to) */
function pmlState(r, pay, req, enrs) {
  if (!pay || pay.voided_at) return 'gone';
  if (pay.student_id === r.to_student_id) return 'moved';
  if (req) return req.to_student_id !== r.to_student_id ? 'other' : payTransferMine(req) ? 'mine' : 'approve';
  return enrs.length ? 'ask' : 'course';
}
async function pmlDraw(body, alive, reload, tog, bindTog) {
  let L, P = {}, S = {}, E = {}, Q = {};
  try {
    L = await sel('nex_payment_move_list', 'select=*&order=added_at.asc,id.asc&limit=500');
    const pays = await psChunks(L.map(r => r.payment_id), c => sel('nex_payments', 'select=id,amount,paid_on,payer_name,student_id,voided_at&id=in.' + inList(c)));
    const sids = Array.from(new Set(L.map(r => r.to_student_id).concat(pays.map(p => p.student_id)).filter(Boolean)));
    const [stus, enrs, reqs] = await Promise.all([
      psChunks(sids, c => sel('nex_students', 'select=id,student_no,first_name,last_name,email&id=in.' + inList(c))),
      psChunks(Array.from(new Set(L.map(r => r.to_student_id))), c => sel('nex_enrolments', 'select=id,student_id,qualification_id,year,stage&deleted_at=is.null&student_id=in.' + inList(c))),
      sel('nex_payment_transfer_requests', 'select=id,payment_id,to_student_id,requested_by,requested_uid,requested_at&status=eq.pending&limit=500')]);
    if (!alive()) return;
    pays.forEach(x => { P[x.id] = x; }); stus.forEach(x => { S[x.id] = x; }); enrs.forEach(x => { (E[x.student_id] = E[x.student_id] || []).push(x); }); reqs.forEach(x => { Q[x.payment_id] = x; });
  } catch (e) { if (!alive()) return; body.innerHTML = tog + empty('Could not load the list', (e && e.message) || 'Check your connection and press Refresh.'); bindTog(); return; }
  const st = r => pmlState(r, P[r.payment_id], Q[r.payment_id], E[r.to_student_id] || []);
  const order = { approve: 0, ask: 1, course: 2, mine: 3, other: 4, moved: 5, gone: 6 }, rows = L.map(r => ({ r, s: st(r) })).sort((a, b) => order[a.s] - order[b.s]);
  const n = k => rows.filter(x => x.s === k).length, amt = xs => money(xs.reduce((t, x) => t + Number((P[x.r.payment_id] || {}).amount || 0), 0));
  const who = id => { const s = S[id]; return s ? '<a href="#/students/' + s.id + '"><b>' + esc(fullName(s)) + '</b></a><div class="nx-muted">No. ' + esc(s.student_no) + (s.email ? ' · ' + esc(s.email) : '') + '</div>' : '–'; };
  const word = (x) => { const q = Q[x.r.payment_id];
    return x.s === 'moved' ? '<span class="nx-pill ok">Moved</span>' : x.s === 'approve' ? '<span class="nx-pill warn">Needs your check</span><div class="nx-muted">Asked by ' + esc(q.requested_by || 'staff') + '</div>'
      : x.s === 'mine' ? '<span class="nx-pill info">Waiting</span><div class="nx-muted">You asked. A different admin must approve</div>' : x.s === 'course' ? '<span class="nx-pill bad">No course yet</span><div class="nx-muted">Add their course first</div>'
      : x.s === 'other' ? '<span class="nx-pill">Already asked for someone else</span>' : x.s === 'gone' ? '<span class="nx-pill">Voided or deleted</span>' : '<span class="nx-pill">Not asked yet</span>'; };
  const can = x => (x.s === 'ask' || x.s === 'approve') && !ME.viewOnly;
  const course = r => { const e = (E[r.to_student_id] || []), one = r.to_enrolment_id ? e.find(y => y.id === r.to_enrolment_id) : e.length === 1 ? e[0] : null; return one ? '<div class="nx-muted">' + esc(pmEnrName(one)) + '</div>' : ''; };
  body.innerHTML = tog + '<div class="nx-toolbar"><span class="nx-muted">' + n('moved') + ' of ' + rows.length + ' moved</span><span class="nx-btnrow" style="margin-left:auto">' +
    (n('ask') ? '<button type="button" class="nx-btn sm" data-pmtick="ask">Tick all not asked (' + n('ask') + ')</button>' : '') + (n('approve') ? '<button type="button" class="nx-btn sm" data-pmtick="approve">Tick all to approve (' + n('approve') + ')</button>' : '') +
    '<button type="button" class="nx-btn sm primary" id="pmlAsk" disabled>Ask to move</button><button type="button" class="nx-btn sm primary" id="pmlOk" disabled>Approve</button></span></div>' +
    '<div class="nx-tablewrap"><table class="nx-table tight nx-trtable"><thead><tr><th><span class="nx-sr">Tick</span></th><th>Payment</th><th>Now on</th><th>Belongs to</th><th>Why</th><th>Status</th></tr></thead><tbody>' + rows.map(x => { const p = P[x.r.payment_id] || {};
      return '<tr><td>' + (can(x) ? '<input type="checkbox" data-pml="' + esc(x.r.id) + '" data-k="' + x.s + '" aria-label="' + esc('Choose ' + money(p.amount) + ' from ' + (p.payer_name || 'this payer')) + '">' : '') + '</td>' +
        '<td class="nx-money" data-l="Payment">' + money(p.amount) + '<div class="nx-muted">' + esc(fmtDate(p.paid_on)) + (p.payer_name ? ' · ' + esc(p.payer_name) : '') + '</div></td>' +
        '<td data-l="Now on">' + who(p.student_id) + '</td><td data-l="Belongs to">' + who(x.r.to_student_id) + course(x.r) + '</td><td data-l="Why">' + esc(x.r.why) + '</td>' +
        '<td data-l="Status">' + word(x) + (PML.res[x.r.id] && x.s !== 'moved' && x.s !== 'mine' ? '<div class="nx-err">' + esc(PML.res[x.r.id]) + '</div>' : '') + '</td></tr>'; }).join('') + '</tbody></table></div>';
  bindTog();
  const picked = k => $$('[data-pml]', body).filter(c => c.checked && c.dataset.k === k).map(c => rows.find(x => x.r.id === c.dataset.pml));
  const sync = () => [['ask', '#pmlAsk', 'Ask to move'], ['approve', '#pmlOk', 'Approve']].forEach(([k, id, l]) => { const b = $(id, body), c = picked(k).length; b.disabled = !c; b.textContent = c ? l + ' ' + c : l; b.hidden = !n(k); });
  sync();
  $$('[data-pml]', body).forEach(c => c.onchange = sync);
  $$('[data-pmtick]', body).forEach(b => b.onclick = () => { const cs = $$('[data-pml][data-k="' + b.dataset.pmtick + '"]', body), on = !cs.every(c => c.checked); cs.forEach(c => { c.checked = on; }); sync(); });
  /* ten at a time, so one call never runs into the database's time limit; a row that is refused keeps its reason and does not stop the rest */
  const run = async (xs, fn, key, idOf) => {
    let ok = 0; PML.res = {};
    try {
      for (let i = 0; i < xs.length; i += 10) {
        const part = xs.slice(i, i + 10), back = await pmRpc(fn, { [key]: part.map(idOf) });
        (back || []).forEach(a => { if (a.ok) ok++; else { const x = part.find(y => idOf(y) === a.id); if (x) PML.res[x.r.id] = a.msg; } });
      }
    } catch (e) { showError(e, 'It stopped after ' + ok + ' of ' + xs.length); }
    const bad = Object.keys(PML.res).length;
    if (ok) toast(ok + (fn === 'nex_move_list_ask' ? (ok === 1 ? ' request sent' : ' requests sent') : (ok === 1 ? ' payment moved' : ' payments moved')), false, false);
    if (typeof NAVT !== 'undefined') NAVT.at = 0;
    await render();
    if (bad) showError(new Error(bad + (bad === 1 ? ' was' : ' were') + ' not done. The reason is under Status in the list.'), 'Some were not done');
  };
  const go = (id, k, title, text, yes, fn, key, idOf) => { const b = $(id, body); b.onclick = () => pmGuard(b, async () => { const xs = picked(k); if (!xs.length || !await confirmBox(title(xs.length), text(xs), yes)) return; await run(xs, fn, key, idOf); }); };
  const many = c => c + (c === 1 ? ' payment' : ' payments');
  go('#pmlAsk', 'ask', c => 'Ask to move ' + many(c) + '?', xs => amt(xs) + ' in total. Nothing moves until a different admin approves. No emails are sent.', 'Ask to move', 'nex_move_list_ask', 'p_ids', x => x.r.id);
  go('#pmlOk', 'approve', c => 'Approve ' + many(c) + '?', xs => amt(xs) + ' in total. Check the names and reasons first: this moves them to the students shown and cannot be undone in one step. No emails are sent.', 'Approve', 'nex_move_list_approve', 'p_requests', x => Q[x.r.payment_id].id);
}
/* after the list is drawn AND on screen (the caller waits a moment: a hidden page has no layout to measure): rows that stayed glide up into the gap a decided row left, the count rolls, and keyboard focus goes back into the list (the button that was pressed is gone) */
function pmTransfersSettle(body) {
  const fl = PMT.flip; PMT.flip = null;
  if (fl && Date.now() - fl.at < 10000 && typeof rowsFlip === 'function') rowsFlip($$('tr[data-rq]', body), fl.tops);
  if (PMT.refocus && Date.now() - PMT.refocus < 10000) {
    PMT.refocus = 0;
    const t = $('[data-tr], [data-td], [data-tc]', body) || $('[data-ts][aria-pressed="true"]', body);
    if (t) { try { t.focus({ preventScroll: true }); } catch (e) {} }
  }
}

/* ---------- the history of a payment, as lines in the student's timeline ---------- */
function pmEventItem(ev, c) {
  const nm = id => id ? pmEnrName((c.enr || []).find(e => e.id === id)) : '', amt = money(ev.amount), who = '<b>' + esc(ev.by_name || 'Staff') + '</b>';
  const mine = id => !id || id === c.s.id;
  const other = (ev.from_student_id && !mine(ev.from_student_id)) || (ev.to_student_id && !mine(ev.to_student_id));
  const dir = mine(ev.to_student_id) ? ' to this student' : ' to another student';   /* the request rows and a transfer: which way the payment was going, as seen from this student */
  const what = ev.kind === 'transfer_request' ? ' asked to move ' + esc(amt) + dir + ' (an admin checks it first)'
    : ev.kind === 'transfer' ? ' approved moving ' + esc(amt) + dir
    : ev.kind === 'transfer_decline' ? ' declined moving ' + esc(amt) + dir
    : ev.kind === 'transfer_cancel' ? ' cancelled the request to move ' + esc(amt) + dir
    : ev.kind === 'move' ? ' moved ' + esc(amt) + (ev.reverses ? ' back' : '') + (other ? (mine(ev.to_student_id) ? ' to this student' : ' to another student') : ' from <b>' + esc(nm(ev.from_enrolment_id)) + '</b> to <b>' + esc(nm(ev.to_enrolment_id)) + '</b>')
    : ev.kind === 'split' ? ' split a payment: ' + esc(amt) + dir
    : ev.kind === 'void' ? ' voided ' + esc(amt)  : ev.kind === 'restore' ? ' restored ' + esc(amt) : ' deleted ' + esc(amt) + ' for good (a copy is kept in the history)';
  return '<li><span class="dot ' + (ev.kind === 'delete' || ev.kind === 'void' || ev.kind === 'transfer_decline' ? 'warn' : 'info') + '">' + ico('list') + '</span><div>' + who + what + (ev.reason ? '<div class="nx-diff">' + (ev.kind === 'transfer' ? 'Why it was asked: ' : 'Reason: ') + esc(ev.reason) + '</div>' : '') + '<time>' + fmtDT(ev.created_at) + '</time></div></li>';
}
/* the newest history entry of each of these payments, from a list already loaded (newest first) */
function pmNewestOf(events) { const out = {}; (events || []).forEach(e => { if (!out[e.payment_id]) out[e.payment_id] = e; }); return out; }
