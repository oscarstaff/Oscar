'use strict';
/* pl-payments.js · Yatra · Payments and the payment queue.
   One of the Yatra files loaded by nex.html (list and order: PL_FILES in the loader). All of them share one global scope. */
/* =========================================================
   Payments and First Aid
   ========================================================= */
const PY = { view: 'all', sub: 'new', plc: '', q: '', qs: '', page: 0, size: 50, sel: null, cn: { new: 0, ready: 0 }, tsub: 'waiting' };   /* qs = the Queue status filter ('' = all, '__none' = not set); sub = Drafts > New or Ready to Process */

route(/^\/payments(?:\?(.*))?$/, async m => {
  const qs = new URLSearchParams(m[1] || '');
  const vw = qs.get('view') || (qs.get('sub') ? 'drafts' : '');
  if (vw) {
    PY.view = vw; PY.page = 0; PY.sel = null; history.replaceState(null, '', '#/payments');
    PY.sub = qs.get('sub') === 'ready' ? 'ready' : 'new';   /* a link to Drafts opens New unless it says sub=ready */
  }
  if (PY.view === 'attention' || PY.view === 'toprocess') { PY.view = 'drafts'; PY.sub = 'ready'; }   /* the old Process tab and the old Needs attention link now open Drafts > Ready to Process */
  if (PY.view === 'cash' && !ME.admin) PY.view = 'drafts';   /* the cash receipts go to the admins */
  if (PY.view === 'autoreview' && !canVerify()) PY.view = 'drafts';   /* Accounts and admins review the payments a hub admin added */
  const autoOn = canVerify() ? payReady().catch(() => false) : Promise.resolve(false);
  /* once the voided_at column exists (payment-moves-1-schema.sql) a voided payment is left out of every list and count below; payMovesReady also decides whether the Move, Void, Restore and Delete buttons show */
  const vr = await payVoidReady().catch(() => false), vq = payVoidQ(vr);
  await payMovesReady().catch(() => false);
  await payTransferReady().catch(() => false);   /* transfers to another student (payment-transfer-*.sql): nothing new shows until the database has them */
  const tOn = PAYT.ok && canDecideTransfer();
  if (PY.view === 'transfers' && !tOn) PY.view = 'drafts';   /* the transfers list is for hub admins, once the SQL is in */
  const [cNew, cReady, cDone, cUnm, cVer, cCash, cAuto, cTr] = await Promise.all([
    payQueueCount('new'),
    payQueueCount('ready'),
    count('nex_payment_queue', 'processing_step=eq.processed' + (vr ? '&nex_payments.voided_at=is.null' : ''), vr ? 'id,' + PAY_QUEUE_EMBED : undefined),
    count('nex_payments', 'student_id=is.null' + vq),
    count('nex_payments', 'verify_status=eq.pending_verification' + vq),
    ME.admin ? count('nex_payments', 'handover_status=eq.awaiting' + vq) : 0,
    autoOn.then(ok => ok ? count('nex_payments', PAY_AUTO_Q + vq) : 0).catch(() => 0),
    tOn ? payTransferCount().catch(() => 0) : 0
  ]);
  PY.cn = { new: cNew, ready: cReady };
  afterRender(() => bindPayments());
  const seg = [['all', 'All payments', null], ['drafts', 'Drafts', cNew + cReady], ['processed', 'Processed', cDone], ['verify', 'To verify', cVer]].concat(ME.admin ? [['cash', 'Cash receipts', cCash]] : [], [['unmatched', 'Unmatched', cUnm]], tOn ? [['transfers', 'To check', cTr]] : [], PY.view === 'autoreview' ? [['autoreview', 'Added by non-Accounts', cAuto]] : []);
  const banner = canVerify() && cAuto > 0 && PY.view !== 'autoreview' ? '<div class="nx-autobanner" role="status"><span class="t"><b>' + cAuto.toLocaleString('en-AU') + (cAuto === 1 ? ' payment' : ' payments') + ' added by non-Accounts</b><small>Verified for a hub admin. Check each one, then acknowledge it.</small></span><button class="nx-btn sm" id="pyReview">Review</button></div>' : '';
  return pageHead('cash', 'Payments', 'Payment queue', '<button class="nx-btn primary" id="pyAdd" data-w>' + ico('plus') + 'Record payment</button>') + banner +
    '<div class="nx-split"><div class="nx-card"><div class="nx-toolbar" style="border-top:0"><div class="nx-seg" id="pySeg">' + seg.map(([k, l, n]) => '<button data-v="' + k + '" aria-pressed="' + (PY.view === k) + '">' + l + (n != null ? ' <span class="nx-count">' + n + '</span>' : '') + '</button>').join('') + '</div><input class="nx-in sm" id="pyQ" style="min-width:220px" placeholder="Search name or reference" aria-label="Search name or reference" value="' + esc(PY.q) + '"' + (PY.view === 'transfers' ? ' hidden' : '') + '><select class="nx-sel sm" id="pyQs" aria-label="Queue status"' + (['drafts', 'processed'].indexOf(PY.view) < 0 ? ' hidden' : '') + '><option value="">All queue statuses</option><option value="__none"' + (PY.qs === '__none' ? ' selected' : '') + '>Not set</option>' + selectOpts(opts('payment_queue', true), PY.qs) + '</select></div>' + pySubHtml() +
    '<div id="pyBody"></div><div class="nx-foot" id="pyFoot"><span></span></div></div><div class="nx-drawer" id="pyDrawer" hidden></div></div>';
});

/* Drafts has two lists: New (draft_not_made, draft_made) and Ready to Process. The second row of tabs exists only while Drafts is open. */
function pySubHtml() {
  if (PY.view !== 'drafts') return '';
  return '<div class="nx-toolbar nx-pysub" id="pySubRow"><div class="nx-seg" id="pySub" role="group" aria-label="Drafts list">' + [['new', 'New', PY.cn.new], ['ready', 'Ready to Process', PY.cn.ready]].map(([k, l, n]) => '<button data-sub="' + k + '" aria-pressed="' + (PY.sub === k) + '">' + l + ' <span class="nx-count">' + n + '</span></button>').join('') + '</div>' +
    /* Ready to Process can be split by the enrolment's Placement status; shown once the database has the column (see load) */
    '<div class="nx-seg" id="pyPlc" role="group" aria-label="Placement status"' + (PY.sub === 'ready' && PS.plc ? '' : ' hidden') + '>' + PY_PLC.map(([k, l]) => '<button data-plc="' + k + '" aria-pressed="' + (PY.plc === k) + '">' + l + ' <span class="nx-count" data-pc="' + k + '"></span></button>').join('') + '</div></div>';
}
const PY_PLC = [['', 'All placements'], ['plc_interested', 'Yes'], ['confirmed_no_plc', 'No'], ['plc_done', 'Done'], ['plc_nyc', 'Not decided']];
/* the filter on the enrolment's Placement status; "Not decided" also takes enrolments with no status set */
const pyPlcQ = k => !k ? '' : '&nex_enrolments.' + (k === 'plc_nyc' ? 'or=(placement_status.is.null,placement_status.eq.plc_nyc)' : 'placement_status=eq.' + k);

/* A payment on an enrolment that already has earlier payments is an instalment, so it goes to the queue as one rather than as a problem. */
async function queuePayment(enrolmentId, paymentId) {
  let later = false; try { later = (await count('nex_payments', 'enrolment_id=eq.' + enrolmentId + '&id=neq.' + paymentId)) > 0; } catch (e) {}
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
  pyMenuInit();
  const body = $('#pyBody'); let rowsCache = [], seq = 0;
  const load = async () => {
    $$('body > .nx-rowmenu-l').forEach(x => x.remove());   /* a list left open in <body> by a redraw */
    holdBody(body);
    const mine = ++seq;   /* a slow answer to an older search must not overwrite a newer one */
    try {
      const q = safeQ(PY.q); let rows, total, capNote = false;
      const from = PY.page * PY.size, to = from + PY.size - 1;
      if (PY.view === 'transfers') {   /* requests to move a payment to another student: hub admins check them */
        await pyTransfers(body, () => mine === seq, load);
        if (mine === seq) { $('#pyFoot').innerHTML = '<span></span>'; setTimeout(() => pmTransfersSettle(body), 60); }
        return;
      }
      if (['unmatched', 'all', 'verify', 'cash', 'autoreview'].indexOf(PY.view) >= 0) {
        let query = 'select=*,nex_students(first_name,last_name)&order=paid_on.desc.nullslast,created_at.desc';   /* the student's name: a moved payment shows the student it now belongs to */
        const vq = payVoidQ(PAYM.col);   /* All payments shows voided ones (greyed); every other list leaves them out */
        if (PY.view === 'unmatched') query += '&student_id=is.null' + vq;
        if (PY.view === 'verify') query += '&verify_status=eq.pending_verification' + vq;
        if (PY.view === 'cash') query += '&handover_status=eq.awaiting' + vq;
        if (PY.view === 'autoreview') query += '&' + PAY_AUTO_Q + vq;
        if (q) { const s = await pySearchFilter(q, PY.view); capNote = s.capped; query += s.filter; }
        ({ rows, total } = await selPage('nex_payments', query, from, to));
        if (mine !== seq) return;
        rowsCache = rows;
        const evs = PAYM.ok && rows.length ? await pmNewest(rows.map(r => r.id)).catch(() => ({})) : {};   /* the newest history entry of each payment: it decides Restore and Move back */
        if (PAYT.ok && rows.length) await pmPendingOf(rows.map(r => r.id)).catch(() => ({}));   /* a payment waiting for a transfer check shows that instead of its buttons */
        if (mine !== seq) return;
        body.innerHTML = rows.length ? (PY.view === 'autoreview' ? '<div class="nx-autobar"><span>A hub admin added these and they were verified at once. Check each against the bank statement or the cash, then acknowledge it.</span><button class="nx-btn sm primary' + lockCls(canVerify()) + '" id="pyAckAll"' + lockIf(canVerify(), LOCK.verify) + '>' + lockIco(canVerify()) + 'Acknowledge all shown (' + Math.min(rows.length, PY_ACK_MAX) + ')</button></div>' : '') + '<div class="nx-tablewrap"><table class="nx-table tight"><thead><tr><th>Date</th><th>Student</th><th class="nx-r">Amount</th><th>Method</th><th>Reference and note</th><th>Status</th><th><span class="nx-sr">Actions</span></th></tr></thead><tbody>' +
          rows.map(p => '<tr' + pyRowCls(p) + '><td class="nx-nw">' + esc(fmtDate(p.paid_on)) + '</td><td>' + pyWho(p) + '</td><td class="nx-money nx-r">' + money(p.amount) + '</td><td class="nx-nw">' + esc(p.method || '–') + '</td><td>' + pyRefNote(p) + '</td><td>' + pyStatusCell(p) + '</td><td class="nx-acts">' + payActions(p, PY.view, evs[p.id]) + '</td></tr>').join('') + '</tbody></table></div>' : empty(PY.view === 'unmatched' ? 'Every payment is linked to a student' : PY.view === 'verify' ? 'Nothing waiting for verification' : PY.view === 'autoreview' ? 'Nothing to review' : PY.view === 'cash' ? 'No cash receipts waiting for a check' : 'No payments found');
      } else {
        await psReady();   /* its answer is PS.ready (the First Aid columns); Placement status needs only PS.plc, so read that flag */
        const plcCol = PS.plc ? ',placement_status' : '';   /* the drawer shows the enrolment's Placement status (read only) */
        const drafts = PY.view === 'drafts';   /* Drafts: confirmed payments only, so the payment is embedded as !inner and filtered */
        const plcOn = drafts && PY.sub === 'ready' && !!plcCol, plcF = plcOn ? PY.plc : '';
        const pg = $('#pyPlc'); if (pg) pg.hidden = !plcOn;
        const noVoid = PAYM.col && !drafts;   /* Processed leaves out voided payments (the Drafts filter already needs a confirmed payment) */
        let query = 'select=*,nex_payments' + (drafts || noVoid ? '!inner' : '') + '(id,amount,paid_on,payer_name,reference,method,student_id,verify_status),nex_enrolments' + (plcF ? '!inner' : '') + '(id,student_id,qualification_id,fee' + plcCol + ',nex_students(id,first_name,last_name,email),pays:nex_payments(id,amount,paid_on,created_at,verify_status))&order=nex_payments(paid_on).asc.nullslast,created_at.asc,id.asc';
        if (drafts) query += '&' + payQueueFilter(PY.sub) + pyPlcQ(plcF);
        else query += '&processing_step=eq.processed' + (noVoid ? '&nex_payments.voided_at=is.null' : '');
        if (PY.qs === '__none') query += '&queue_status=is.null'; else if (PY.qs) query += '&queue_status=eq.' + encodeURIComponent(PY.qs);
        /* the search runs in the database (not on the 50 rows on screen), so the counts and the page buttons stay right */
        let noMatch = false;
        if (q) { const s = await pySearchFilter(q, PY.view); capNote = s.capped; if (s.filter) query += s.filter; else noMatch = true; }
        if (noMatch) { rows = []; total = 0; } else ({ rows, total } = await selPage('nex_payment_queue', query, from, to));
        if (mine !== seq) return;
        if (plcOn) {   /* the count on each Placement button, for the whole Ready to Process list (not the search) */
          const base = payQueueFilter('ready');
          PY_PLC.forEach(([k]) => (k ? count('nex_payment_queue', base + pyPlcQ(k), 'id,' + PAY_QUEUE_EMBED + ',nex_enrolments!inner(id)') : Promise.resolve(PY.cn.ready)).then(n => { const e = $('[data-pc="' + k + '"]'); if (e && mine === seq) e.textContent = n; }).catch(() => {}));
        }
        const gsz = {};
        if (PY.view === 'drafts' && PY.sub === 'new') { rows = pyGroup(rows); rows.forEach(r => { if (r.enrolment_id) gsz[r.enrolment_id] = (gsz[r.enrolment_id] || 0) + 1; }); }   /* payments of one enrolment sit together: they are processed together */
        rowsCache = rows;
        const stepIdx = k => ['draft_not_made', 'draft_made', 'ready_to_process', 'processed'].indexOf(k);
        body.innerHTML = rows.length ? '<div class="nx-tablewrap"><table class="nx-table tight"><thead><tr><th>Student</th><th>Paid</th><th>Amount</th><th>Queue status</th>' + (plcOn ? '<th>Placement</th>' : '') + '<th>Processing</th><th>Updated</th></tr></thead><tbody>' +
          rows.map(r => { const p = r.nex_payments || {}, e = r.nex_enrolments || {}, s = e.nex_students || null; const si = stepIdx(r.processing_step);
            const gn = r.enrolment_id ? gsz[r.enrolment_id] || 0 : 0, gfirst = gn > 1 && rows.findIndex(x => x.enrolment_id === r.enrolment_id) === rows.indexOf(r);
            return '<tr class="nx-tr ' + (PY.sel === r.id ? 'sel' : '') + (gn > 1 ? ' nx-grp' : '') + '" data-id="' + r.id + '"><td><div class="nx-who"><span class="nx-avatar">' + esc(initials(s ? fullName(s) : p.payer_name)) + '</span><div><b>' + esc(s ? fullName(s) : (p.payer_name || 'Unknown')) + '</b><span>' + esc(s ? s.email || '' : 'Not matched') + '</span>' + (gn > 1 ? '<span class="nx-grpcue">Same enrolment' + (gfirst ? ' · ' + gn + ' payments, processed together' : '') + '</span>' : '') + '</div></div></td><td>' + esc(fmtDate(p.paid_on)) + '</td><td class="nx-money">' + money(p.amount) + pyInstLine(e, p, r) + '</td><td>' + pill('payment_queue', r.queue_status) + '</td>' + (plcOn ? '<td>' + (e.placement_status ? pill('placement_queue', e.placement_status) : '<span class="nx-muted">Not decided</span>') + '</td>' : '') + '<td>' + '<div class="nx-stagecell"><div>' + pill('processing', r.processing_step) + pyInstBadge(r) + '</div><div class="nx-steps">' + [0, 1, 2, 3].map(i => '<i class="' + (i <= si ? 'on' : '') + '"></i>').join('') + '</div></div></td><td>' + esc(fmtDT(r.updated_at)) + '</td></tr>'; }).join('') + '</tbody></table></div>' : empty('Nothing here', q || PY.qs ? 'No entries match your search or filter.' : PY.view === 'drafts' && PY.sub === 'ready' ? 'Nothing is ready to process.' : PY.view === 'drafts' ? 'No new drafts.' : 'No entries in this list.');
        $$('.nx-tr', body).forEach(tr => tr.onclick = () => openQueueDrawer(rowsCache.find(x => x.id === tr.dataset.id), load));
      }
      const fromN = total ? from + 1 : 0, toN = from + rows.length;
      $('#pyFoot').innerHTML = '<span>' + (total != null ? (total ? fromN + '–' + toN + ' of ' + total.toLocaleString('en-AU') : '') : rows.length + ' shown') + (capNote ? ' · Many people match. Type more of the name to narrow it down.' : '') + '</span><span class="nx-btnrow"><button class="nx-btn sm" id="pyPrev"' + (PY.page ? '' : ' disabled') + '>Previous</button><button class="nx-btn sm" id="pyNext"' + (total != null && toN >= total ? ' disabled' : '') + '>Next</button></span>';
      $('#pyPrev').onclick = () => { PY.page--; load(); }; $('#pyNext').onclick = () => { PY.page++; load(); };
      $$('[data-link]', body).forEach(b => b.onclick = () => linkPayment(rowsCache.find(x => x.id === b.dataset.link)));
      $$('[data-editpay]', body).forEach(b => b.onclick = () => editPayment(rowsCache.find(x => x.id === b.dataset.editpay), load));
      $$('[data-vok]', body).forEach(b => b.onclick = () => verifyPayment(rowsCache.find(x => x.id === b.dataset.vok), 'confirmed', load));
      $$('[data-vno]', body).forEach(b => b.onclick = () => verifyPayment(rowsCache.find(x => x.id === b.dataset.vno), 'rejected', load));
      $$('[data-hand]', body).forEach(b => b.onclick = () => handoverCheck(rowsCache.find(x => x.id === b.dataset.hand), load));
      pmBind(body, id => rowsCache.find(x => x.id === id), load); pmSettle(body, true);
      $$('[data-ack]', body).forEach(b => b.onclick = () => autoAckOne([b.dataset.ack]));
      $$('[data-nf]', body).forEach(b => b.onclick = () => autoNotFound(rowsCache.find(x => x.id === b.dataset.nf), load));
      if ($('#pyAckAll')) $('#pyAckAll').onclick = () => autoAckAll(rowsCache.slice(0, PY_ACK_MAX), load);
    } catch (e) { body.innerHTML = empty('Could not load payments', e.message); }
  };
  const subRow = () => {   /* the second row of tabs exists only while Drafts is open */
    const cur = $('#pySubRow');
    if (PY.view !== 'drafts') { if (cur) cur.remove(); return; }
    if (cur) return;
    $('#pyQs').closest('.nx-toolbar').insertAdjacentHTML('afterend', pySubHtml());
    bindSub();
  };
  const bindSub = () => {
    $$('#pyPlc button').forEach(b => b.onclick = () => { PY.plc = b.dataset.plc; PY.page = 0; PY.sel = null; $('#pyDrawer').hidden = true; $$('#pyPlc button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); load(); });
    $$('#pySub button').forEach(b => b.onclick = () => { PY.sub = b.dataset.sub; PY.plc = ''; $$('#pyPlc button').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.plc === ''))); PY.page = 0; PY.sel = null; $('#pyDrawer').hidden = true; $$('#pySub button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); load(); });
  };
  $$('#pySeg button').forEach(b => b.onclick = () => { PY.view = b.dataset.v; PY.page = 0; PY.sel = null; $('#pyDrawer').hidden = true; $('#pyQs').hidden = ['drafts', 'processed'].indexOf(PY.view) < 0; $('#pyQ').hidden = PY.view === 'transfers'; $$('#pySeg button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); subRow(); load(); });
  bindSub();
  if ($('#pyReview')) $('#pyReview').onclick = () => { PY.view = 'autoreview'; PY.page = 0; PY.sel = null; render(); };
  let t = 0; $('#pyQ').addEventListener('input', e => { clearTimeout(t); t = setTimeout(() => { PY.q = e.target.value; PY.page = 0; load(); }, 300); });
  $('#pyQs').onchange = e => { PY.qs = e.target.value; PY.page = 0; load(); };
  if ($('#pyAdd')) $('#pyAdd').onclick = () => globalAddPayment();
  viewWait(load().then(() => { setTimeout(pmTickTransfers, 60); }));
}

function openQueueDrawer(r, reload) {
  if (!r) return;
  PY.sel = r.id; $$('#pyBody .nx-tr').forEach(tr => tr.classList.toggle('sel', tr.dataset.id === r.id));
  const p = r.nex_payments || {}, e = r.nex_enrolments || {}, s = e.nex_students || null;
  const d = $('#pyDrawer'); d.hidden = false;
  d.innerHTML = '<div class="nx-card"><div class="nx-card-h"><h3>' + esc(s ? fullName(s) : (p.payer_name || 'Payment')) + '</h3><button class="nx-btn quiet icon" id="pdX" aria-label="Close">' + ico('x') + '</button></div><div class="nx-card-b" style="display:flex;flex-direction:column;gap:14px">' +
    '<div><div class="nx-lbl">Payment</div><div class="nx-big">' + money(p.amount) + '</div><div class="nx-muted">' + esc(fmtDate(p.paid_on)) + (p.method ? ' · ' + esc(p.method) : '') + (p.reference ? ' · ' + esc(p.reference) : '') + '</div></div>' +
    (e.fee ? '<div class="nx-muted">Agreed fee ' + money(e.fee) + (x => x ? ' · ' + esc(x.label) + ' · paid so far ' + money(x.paidTo) : '')(instalmentOf(e.fee, e.pays, p.id)) + '</div>' : '') +
    (PS.plc ? '<div id="pdStatusRO"><div class="nx-lbl">Placement status</div>' + (e.id ? '<div>' + (e.placement_status ? pill('placement_queue', e.placement_status) : '<span class="nx-muted">Not decided</span>') + '</div><div class="nx-help">Set on the student\u2019s Enrolments and payments tab, not here.</div>' : '<div class="nx-muted">Not linked to an enrolment</div>') + '</div>' : '') +
    '<div><label class="nx-lbl" for="pdQs">Queue status</label><select class="nx-sel" id="pdQs">' + selectOpts(opts('payment_queue', true), r.queue_status, 'Not set') + '</select></div>' +
    '<div><label class="nx-lbl" for="pdSt">Processing step</label><select class="nx-sel" id="pdSt">' + selectOpts(opts('processing', true), r.processing_step) + '</select></div>' +
    '<div><label class="nx-lbl" for="pdNote">Note</label><textarea class="nx-ta" id="pdNote">' + esc(r.note || '') + '</textarea></div>' +
    '<div class="nx-btnrow">' + '<button class="nx-btn primary' + lockCls(canPay()) + '" id="pdSave"' + lockIf(canPay(), LOCK.pay) + '>' + lockIco(canPay()) + 'Save</button>' + (s ? '<a class="nx-btn" href="#/students/' + s.id + '">Open student</a>' : '<button class="nx-btn' + lockCls(canPay()) + '" id="pdLink"' + lockIf(canPay(), LOCK.pay) + '>' + lockIco(canPay()) + 'Link to student</button>') + '</div>' + (canPay() ? '' : '<div class="nx-help nx-lockhelp">' + lockSvg() + 'Only the Processing and Accounts teams can change payments.</div>') + '<div class="nx-err" id="pdErr"></div></div></div>';
  if (!canPay()) $$('#pdQs, #pdSt, #pdAs, #pdNote', d).forEach(x => { x.disabled = true; });
  $('#pdX').onclick = () => { d.hidden = true; PY.sel = null; $$('#pyBody .nx-tr').forEach(tr => tr.classList.remove('sel')); };
  if ($('#pdSave')) $('#pdSave').onclick = async () => {
    if (!canPay()) return;
    try { await upd('nex_payment_queue', 'id=eq.' + r.id, { queue_status: $('#pdQs').value || null, processing_step: $('#pdSt').value || null, note: $('#pdNote').value.trim() || null, updated_by: ME.name }); toast('Saved'); d.hidden = true; PY.sel = null; render(); }
    catch (err) { $('#pdErr').textContent = err.message; }
  };
  const lk = $('#pdLink'); if (lk) lk.onclick = () => linkPayment(p, r);
}

function linkPayment(p, queueRow) {
  if (!p) return;
  if (!canPay()) return toast('Only the Processing and Accounts teams can link a payment.', true);
  pickStudent('Link payment to a student', async st => {
    try {
      const en = await sel('nex_enrolments', 'select=id,qualification_id,year,stage&student_id=eq.' + st.id + '&deleted_at=is.null&order=enrolled_on.desc.nullslast');
      const finish = async enrId => {
        await upd('nex_payments', 'id=eq.' + p.id, { student_id: st.id, enrolment_id: enrId });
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
function editPayment(p, after) {
  if (!p) return;
  if (!canEditPay()) return toast(ME.viewOnly ? VIEW_ONLY_MSG : 'Only the Processing and Accounts teams can edit a payment.', true);
  const f = [
    { k: 'paid_on', label: 'Payment date', type: 'date', value: p.paid_on || '', required: true },
    { k: 'amount', label: 'Amount ($)', type: 'number', value: p.amount, required: true },
    { k: 'amount_help', type: 'help', text: 'Check the amount against the payment processing sheet before you change it.' },
    { k: 'method', label: 'Method', type: 'select', options: payMethodOpts(), value: p.method || '', blank: 'Not set' },
    { k: 'reference', label: 'Reference', value: p.reference || '', placeholder: 'Bank reference or receipt' }, { k: 'note', label: 'Note', value: p.note || '' }];
  const m = formModal('Edit payment · ' + (p.payer_name || 'payment'), f, async v => {
    const patch = {};
    if (v.paid_on && v.paid_on !== p.paid_on) patch.paid_on = v.paid_on;
    if (v.amount !== '' && v.amount != null && Number(v.amount) !== Number(p.amount)) { if (!(Number(v.amount) > 0)) throw new Error('Enter an amount above $0.'); patch.amount = Number(v.amount); }
    if ((v.method || null) !== (p.method || null)) patch.method = v.method || null;
    if ((v.reference || null) !== (p.reference || null)) patch.reference = v.reference || null;
    if ((v.note || null) !== (p.note || null)) patch.note = v.note || null;
    if (!Object.keys(patch).length) return toast('Nothing changed');
    await upd('nex_payments', 'id=eq.' + p.id, patch);
    toast('Payment updated'); if (after) after(); else render();
  }, 'Save changes');
  pmEditExtras(m, p);
  return m;
}
/* Void and Delete for good live here, inside Edit, for hub admins only (and only once the database has them). Each closes this dialog and opens its own confirmation. */
function pmEditExtras(m, p) {
  if (!m || !m.el || !PAYM.ok || !canVoidPay() || !p || p.voided_at) return;
  const box = document.createElement('div'); box.className = 'nx-pmedx';
  box.innerHTML = '<div class="nx-pmedx-h">Take this payment out</div><p class="nx-help">Void keeps it on record, greyed out, and it stops counting. Delete for good erases it (a copy stays in the history). Hub admins only.</p>' +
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

function globalAddPayment() {
  /* one form: type the student's phone or email (or name). If they are already in Yatra their details fill in and the payment goes against their enrolment. */
  const f = [
    { k: 'payer_name', label: 'Student name', placeholder: 'Start typing their name' }, { k: 'phone', label: 'Phone', type: 'tel' },
    { k: 'email', label: 'Email', type: 'email' }, { k: 'amount', label: 'Amount ($)', type: 'number', required: true },
    { k: 'enrolment_id', label: 'Enrolment', type: 'select', options: [], blank: 'Choose the enrolment', full: true },
    { k: 'paid_on', label: 'Payment date', type: 'date', value: sydToday(), required: true },
    { k: 'method', label: 'Method', type: 'select', options: payMethodOpts(), blank: 'Choose', required: true },
    { k: 'method_help', type: 'help', text: payMethodHelp() },
    { k: 'reference', label: 'Reference', placeholder: 'Bank reference or receipt' }, { k: 'note', label: 'Note' },
    { k: 'closed_ok', type: 'check', label: 'I understand and want to add it', full: true, help: ENR_CLOSED_WARN }];   /* shown only when the chosen enrolment is closed */
  let lk = null, enr = [];
  const m = formModal('Record payment', f, async v => {
    const st = lk ? lk.get() : null;
    if (!st && !v.payer_name) throw new Error('Enter the name of the person paying, or find them by phone or email.');
    if (st && enr.length > 1 && !v.enrolment_id) { const e = $('#f_enrolment_id', m.el); if (e) e.setAttribute('aria-invalid', 'true'); throw new Error('This student has more than one enrolment. Choose which one the payment is for.'); }
    const enrolmentId = st ? (v.enrolment_id || (enr.length === 1 ? enr[0].id : null)) : null;
    const { phone, email, enrolment_id, closed_ok, ...pay } = v;
    if (enrolmentId && enrClosed(enr.find(x => x.id === enrolmentId)) && !closed_ok) throw fieldError('#f_closed_ok', 'Tick the box to add a payment to a closed enrolment.');
    const p = await ins('nex_payments', Object.assign(pay, { payer_name: pay.payer_name || fullName(st), student_id: st ? st.id : null, enrolment_id: enrolmentId, created_by: ME.name }));
    if (enrolmentId) await queuePayment(enrolmentId, p.id);
    toast(p && p.auto_verified ? payDoneMsg(v.method, p) : st ? payDoneMsg(v.method, p).replace(/^Payment recorded/, 'Payment recorded for ' + fullName(st)) : 'Payment recorded. Link it to a student later.'); render();
  }, 'Save payment', idBoxHtml('Start with the student’s name (or their phone or email). If they are already in Yatra, pick them and their details and enrolment fill in. Otherwise the payment is saved unmatched and can be linked later.'));
  const wrap = $('#f_enrolment_id', m.el).parentElement; wrap.hidden = true;
  const ckWrap = $('#f_closed_ok', m.el).closest('.full'); ckWrap.hidden = true;
  const syncClosed = () => { const id = $('#f_enrolment_id', m.el).value || (enr.length === 1 ? enr[0].id : ''); ckWrap.hidden = !enrClosed(enr.find(x => x.id === id)); };
  $('#f_enrolment_id', m.el).addEventListener('change', syncClosed);
  lk = identityLookup(m, { ids: { phone: 'f_phone', email: 'f_email', name: 'f_payer_name' }, onChange: async st => {
    enr = []; const sel0 = $('#f_enrolment_id', m.el);
    if (!st) { wrap.hidden = true; sel0.innerHTML = ''; syncClosed(); return; }
    try { enr = await sel('nex_enrolments', 'select=id,qualification_id,year,stage&student_id=eq.' + st.id + '&deleted_at=is.null&order=enrolled_on.desc.nullslast'); } catch (e) { enr = []; }
    if (lk.get() !== st) return;
    sel0.innerHTML = selectOpts(enr.map(e => ({ id: e.id, label: (qualName(e.qualification_id) || 'Enrolment') + (e.year ? ' · ' + e.year : '') })), enr.length === 1 ? enr[0].id : '', enr.length > 1 ? 'Choose the enrolment' : null);
    wrap.hidden = !enr.length; syncClosed();
  } });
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
  if (p.verify_status === 'pending_verification') b.push('<button class="nx-btn sm primary' + lockCls(ver) + '" data-vok="' + p.id + '"' + lockIf(ver, LOCK.verify) + '>' + lockIco(ver) + 'Verify</button><button class="nx-btn sm' + lockCls(ver) + '" data-vno="' + p.id + '"' + lockIf(ver, LOCK.verify) + '>' + lockIco(ver) + 'Not found</button>');
  if (p.handover_status === 'awaiting' && p.student_id) b.push('<button class="nx-btn sm primary' + lockCls(adm) + '" data-hand="' + p.id + '"' + lockIf(adm, LOCK.admin) + '>' + lockIco(adm) + 'Handover checked</button>');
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
/* The row names the STUDENT the payment belongs to (nex_students embedded by the list query). The bank's payer name stays as it was paid, so after a
   payment is moved to another student, or when someone else paid, the payer is shown under the name as "Paid by ...". Without the embedded
   student (an older caller), the payer name is shown as before. */
const pyKey = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
function pyWho(p) {
  const raw = String(p.payer_name || '').trim(), nm = pyName(raw), tip = raw && nm !== raw ? ' · Bank name: ' + raw : '';
  const st = p.student_id && p.nex_students ? p.nex_students : null, sn = st && (st.first_name || st.last_name) ? fullName(st).trim() : '';
  if (sn) return '<a class="nx-paywho" href="#/students/' + esc(p.student_id) + '" title="' + esc('Open the student record' + tip) + '">' + esc(sn) + '</a>' +
    (nm && pyKey(nm) !== pyKey(sn) ? '<div class="nx-paidby">Paid by ' + esc(nm) + '</div>' : '');
  if (p.student_id) return '<a class="nx-paywho" href="#/students/' + esc(p.student_id) + '" title="' + esc('Open the student record' + tip) + '">' + esc(nm || 'Open student') + '</a>';
  return '<span class="nx-paywho"' + (tip ? ' title="' + esc(tip.slice(3)) + '"' : '') + '>' + esc(nm || '–') + '</span> <span class="nx-pill warn">Unmatched</span>';
}
/* "Imported from the bank payment sheet (row 123) | payer email x | Not found: y": the import part becomes a quiet "Sheet row 123" chip, and the rest of the note stays */
function pyNoteParts(note) {
  let row = null;
  const rest = String(note || '').split(' | ').map(x => x.trim()).filter(Boolean).filter(x => { const m = /^Imported from (.+?) \(row (\d+)\)\.?$/i.exec(x); if (m && !row) { row = { n: m[2], src: x }; return false; } return true; });
  return { row, text: rest.join(' · ') };
}
function pyRefNote(p) {
  const n = pyNoteParts(p.note), out = [];
  if (p.reference) out.push('<span class="nx-ref">' + esc(p.reference) + '</span>');
  if (n.text) out.push('<span class="nx-paynote" title="' + esc(p.note) + '">' + esc(n.text) + '</span>');
  if (n.row) out.push('<span class="nx-impchip" title="' + esc(n.row.src) + '">Sheet row ' + esc(n.row.n) + '</span>');
  return out.length ? '<div class="nx-refnote">' + out.join('') + '</div>' : '<span class="nx-muted">–</span>';
}
/* one main status, then the small print under it. Nothing the old row said is dropped: the extra pills are now words under the main one. */
function pyStatusCell(p) {
  if (!p) return '';
  if (p.voided_at) return payStatusHtml(p) + payVoidNote(p);
  const pend = p.verify_status === 'pending_verification', rej = p.verify_status === 'rejected', wait = p.handover_status === 'awaiting', sub = [];
  let main;
  if (rej) main = '<span class="nx-pill bad" title="' + esc(p.verify_note || '') + '">Not received</span>';
  else if (pend) main = '<span class="nx-pill warn">Pending verification</span>';
  else if (wait) { main = '<span class="nx-pill warn" title="An admin checks the cash handover">Cash: admin to check</span>'; sub.push('<span>Confirmed</span>'); }
  else main = '<span class="nx-pill ok">Confirmed</span>';
  if (wait && (rej || pend)) sub.push('<span class="w" title="An admin checks the cash handover">Cash: admin to check</span>');
  if (p.auto_verified) sub.push('<span title="' + esc(p.auto_review_at ? 'Added by ' + (p.auto_verified_by || 'a hub admin') + ' and checked by ' + (p.auto_review_by || 'Accounts') : 'Added by ' + (p.auto_verified_by || 'a hub admin') + '. Accounts check it later.') + '">Auto-verified</span>');
  if (p.auto_verified && p.handover_status === 'verified') sub.push('<span class="w" title="' + esc(p.handover_note || 'Added by a hub admin, so no second person checked the handover') + '">Cash handover not checked</span>');   /* a hub admin's cash skips the second-person check: never show it as checked */
  else if (p.handover_status === 'verified') sub.push('<span title="' + esc('Checked by ' + (p.handover_by || 'an admin')) + '">Cash handover checked</span>');
  return '<div class="nx-statcell">' + main + (sub.length ? '<div class="nx-substat">' + sub.join(' · ') + '</div>' : '') + '</div>';
}
const pyRowCls = p => { const c = p.voided_at ? 'nx-voided' : (p.verify_status === 'pending_verification' || p.handover_status === 'awaiting') ? 'nx-needs' : ''; return c ? ' class="' + c + '"' : ''; };
/* the ⋯ button and its list. The buttons inside keep their data-* attributes, so the page wires them like any other button. */
function pyMenu(p, inner) {
  if (!String(inner).trim()) return '';
  const lbl = 'More actions for the payment of ' + money(p.amount) + ' on ' + fmtDate(p.paid_on);
  return '<details class="nx-rowmenu"><summary class="nx-btn sm nx-rowmenu-s" aria-label="' + esc(lbl) + '" title="More actions">' + ico('dots') + '</summary><div class="nx-rowmenu-l" role="group" aria-label="' + esc(lbl) + '">' + inner + '</div></details>';
}
/* one set of page-wide listeners, set up once: open one menu at a time, place it, close it on a click elsewhere, Escape, scroll or when focus leaves.
   While open, the list is moved to the end of <body>: a card, a page transition or a glass theme further up the page can make `position:fixed` measure from the card and not from the window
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
    const r = sm.getBoundingClientRect(), w = l.offsetWidth, h = l.offsetHeight;
    let top = r.bottom + 4; if (top + h > innerHeight - 8) top = Math.max(8, r.top - h - 4);
    l.style.left = Math.min(Math.max(8, r.right - w), Math.max(8, innerWidth - w - 8)) + 'px'; l.style.top = top + 'px'; l.classList.add('is-on');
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
/* Accounts check a bank payment against the bank statement: confirm it, or say the money was not found (a reason is needed). A confirmed payment counts as received. */
function verifyPayment(p, result, after) {
  if (!p) return;
  if (!canVerify()) return toast('Only the Accounts team can verify a payment.', true);
  const who = esc(p.payer_name || 'this payer'), ok = result === 'confirmed';
  const body = '<p style="margin:0 0 12px">' + (ok ? 'Confirm that ' + money(p.amount) + ' from ' + who + ' (' + esc(fmtDate(p.paid_on)) + ') is on the bank statement.' : 'Say why ' + money(p.amount) + ' from ' + who + ' was not found on the bank statement. It will not count as received.') +
    '</p><label class="nx-lbl" for="vpNote">Note' + (ok ? '' : ' *') + '</label><input class="nx-in" id="vpNote" autocomplete="off" placeholder="' + (ok ? 'Optional, for example the statement line' : 'For example: not on the statement yet') + '">';
  return openModal({ title: ok ? 'Verify payment' : 'Money not found', body, buttons: [{ label: 'Cancel', close: true }, { label: ok ? 'Verify' : 'Not found', primary: true, run: async mm => {
    const note = $('#vpNote', mm.el).value.trim();
    if (!ok && !note) throw fieldError('#vpNote', 'Say why the money was not found.');
    await api('rpc/nex_verify_payment', { method: 'POST', body: { p_payment: p.id, p_result: result, p_note: note || null } });
    toast(ok ? 'Payment verified' : 'Marked as not received'); after();
  } }] });
}
/* An admin checks that the cash was handed over. The payment must already be on a student's profile, which is where it is recorded. */
function handoverCheck(p, after) {
  if (!p) return;
  if (!ME.admin) return toast('Only admins can check a cash handover.', true);
  return openModal({ title: 'Check cash handover', body: '<p style="margin:0 0 12px">Confirm you have received ' + money(p.amount) + ' in cash for ' + esc(p.payer_name || 'this student') + ' (' + esc(fmtDate(p.paid_on)) + '). It is then recorded as checked on their profile.</p><label class="nx-lbl" for="hoNote">Note</label><input class="nx-in" id="hoNote" autocomplete="off" placeholder="Optional">',
    buttons: [{ label: 'Cancel', close: true }, { label: 'Handover checked', primary: true, run: async mm => {
      await api('rpc/nex_verify_cash_handover', { method: 'POST', body: { p_payment: p.id, p_note: $('#hoNote', mm.el).value.trim() || null } });
      toast('Cash handover checked'); after();
    } }] });
}

/* ---------- payments a hub admin added: Accounts and admins acknowledge them, or say the money was not found ---------- */
const PY_ACK_MAX = 200;   /* the database takes up to 200 at a time */
/* the Amount cell's instalment line. When the queue has its own number (instalment_no, counted from the processed payments) and the payment dates give a different one,
   only what is still owed is shown here, so a row never says two different things. */
function pyInstLine(e, p, r) {
  const x = e.fee && p.id ? instalmentOf(e.fee, e.pays, p.id) : null; if (!x) return '';
  const q = Number(r.instalment_no || 0);
  const label = q >= 2 && x.n !== q ? (x.full ? 'Paid in full' : x.balance != null ? money(x.balance) + ' to go' : '') : x.label;
  return label ? '<div class="nx-muted nx-inst">' + esc(label) + '</div>' : '';
}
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
   Void, Restore and Delete: hub admins. Move and Move back: Processing, Accounts and admins. Move is to another enrolment of the SAME student at once. A move to ANOTHER student
   is a request (pmTransfer) that a different hub admin approves or declines (pmTransferReview, pmTransferDecline); the payment is frozen while it waits (payment-transfer-*.sql).
   Every one of these goes through a database function, so a toast after one never offers Undo:
   Restore and Move back are the way back, and each change is written to the payment's history (the student's Activity tab).
   ========================================================= */
/* the newest history entry of each payment: it decides whether Restore or Move back is shown */
async function pmNewest(ids) {
  const out = {}; if (!ids || !ids.length) return out;
  const rows = await sel('nex_payment_events', 'select=id,payment_id,kind,reverses,from_enrolment_id,to_enrolment_id,created_at&kind=in.(void,restore,move,delete,transfer)&payment_id=in.' + inList(ids) + '&order=created_at.desc,id.desc&limit=1000');   /* request, decline and cancel rows never decide Restore or Move back */
  rows.forEach(r => { if (!out[r.payment_id]) out[r.payment_id] = r; });
  return out;
}
/* the buttons for one payment (a Payments row or a Money tab row). ev = the newest history entry of that payment, if any.
   Void and Delete for good are not here: they are inside the Edit dialog (pmEditExtras), hub admins only. A voided payment shows Restore, and More (hub admins) for Delete. */
function pmButtons(p, ev) {
  if (!PAYM.ok || !p) return '';
  const mv = canMovePay(), vd = canVoidPay(), b = [];
  const btn = (k, label, ok, why, cls, extra, aria) => '<button type="button" class="nx-btn sm' + (cls || '') + lockCls(ok) + '" data-pm="' + k + '" data-id="' + esc(p.id) + '" aria-label="' + esc(aria ? aria + ' the payment of ' + money(p.amount) + ' on ' + fmtDate(p.paid_on) : label + ' payment of ' + money(p.amount) + ' on ' + fmtDate(p.paid_on)) + '"' + (ev ? ' data-ev="' + esc(ev.id) + '"' : '') + (extra ? ' data-rid="' + esc(extra) + '"' : '') + lockIf(ok, why) + '>' + lockIco(ok) + label + '</button>';
  const wait = pmPendingFor(p.id);
  if (wait) {   /* a transfer to another student is waiting for a check: the payment is frozen, so Move, Move back, Void, Restore and Delete are hidden */
    b.push(pmPendingPill(wait));
    if (payTransferMine(wait)) b.push(btn('tcancel', 'Cancel request', !ME.viewOnly, LOCK.vo, '', wait.id, 'Cancel the request to move'));
    else if (ME.hub) b.push(btn('treview', 'Review', canDecideTransfer(), payLockWhy(LOCK.hub), ' primary', wait.id, 'Review the request to move'));
    return b.join('');
  }
  if (p.voided_at) {
    if (ev && ev.kind === 'void' && !ev.reverses) b.push(btn('restore', 'Restore', vd, payLockWhy(LOCK.hub)));
    if (vd) b.push(btn('more', 'More', true, '', ' quiet'));   /* Delete for good sits behind this, for hub admins only */
  } else {
    if (p.student_id && p.verify_status !== 'rejected') b.push(btn('move', 'Move', mv, payLockWhy(LOCK.pay)));
    if (ev && ev.kind === 'move' && !ev.reverses) b.push(btn('back', 'Move back', mv, payLockWhy(LOCK.pay)));
    /* Void and Delete are not on the row: a hub admin finds them inside Edit (pmEditExtras) */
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
      if (k === 'move') return await pmMove(p); if (k === 'more') return pmVoidedMore(p);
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
  catch (e) { if (e && e.status === 404) { if (/transfer/.test(fn)) { PAYT.ok = false; PAYT.p = null; } else { PAYM.ok = false; PAYM.p = null; } throw new Error('This is not switched on yet. Ask an admin to finish the database update, then try again.'); }
    if (e && e.status && !e.offline && /^Request failed/.test(e.message || '')) throw new Error('That did not save, and nothing was changed. Try again. If it keeps happening, tell an admin.');
    throw e; }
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
const pmAfterPaid = (pays, p) => sumPaid((pays || []).filter(x => x.id !== p.id));
const pmKindWord = total => total >= STUDENT_MIN ? 'Student' : 'Lead';
/* what the person must read before they continue. kind: 'void', 'delete' or 'move'. imp comes from pmImpact. A warning with ack:true needs the tick. */
function pmWarnings(kind, p, imp, target) {
  const w = [], amt = money(p.amount), refunds = (imp.refunds || []).reduce((t, r) => t + Number(r.amount || 0), 0);
  const processed = (imp.queue || []).some(q => q.processing_step === 'processed');
  if (kind === 'move') {
    if (processed) w.push({ text: 'Processing already processed this payment. It goes back to Drafts so Processing checks it again on the new enrolment.' });
    if ((imp.refunds || []).length) w.push({ text: 'A refund of ' + money(refunds) + ' is recorded against this payment. It moves with the payment.' });
    if (payDupes(imp.pays, p).length) w.push({ text: 'This looks like a duplicate of another payment for this student (same date and amount).' + (ME.hub ? ' You are a hub admin, so you can continue if you have checked it.' : ' Only a hub admin can move it.'), ack: !!ME.hub, dup: true });
    if (target && enrClosed(target)) w.push({ text: ENR_CLOSED_WARN, ack: true });
    if (!p.enrolment_id && payConfirmed(p) && !(imp.queue || []).length) w.push({ text: 'This payment has no enrolment yet, so Processing has no row for it. A new draft is added for Processing on the new enrolment.' });
    return w;
  }
  if (kind === 'transfer') {   /* a move to ANOTHER student: imp.pays = the student it leaves, imp.toPays = the student it goes to, target = the enrolment it goes to */
    const counts = payConfirmed(p) ? Number(p.amount || 0) : 0;
    if (processed) w.push({ text: 'Processing already processed this payment. It goes back to Drafts so Processing checks it again for the new student.' });
    if ((imp.refunds || []).length) w.push({ text: 'A refund of ' + money(refunds) + ' is recorded against this payment. It moves with the payment.' });
    const probe = Object.assign({}, p, { student_id: target ? target.student_id : null });
    if (payDupes(imp.toPays, probe).length) w.push({ text: 'This looks like a duplicate of another payment for that student (same date and amount).' + (ME.hub ? ' You are a hub admin, so you can continue if you have checked it.' : ' Only a hub admin can ask to move it.'), ack: !!ME.hub, dup: true });
    if (target && enrClosed(target)) w.push({ text: ENR_CLOSED_WARN, ack: true });
    if (counts) {   /* the $200 line, both ways */
      const fb = sumPaid(imp.pays), fa = pmAfterPaid(imp.pays, p), tb = sumPaid(imp.toPays), ta = payCents(tb + counts);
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
    const before = sumPaid(imp.pays), after = pmAfterPaid(imp.pays, p);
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
  if (!canVoidPay()) return showError(new Error('Only hub admins can void a payment.'), 'Not allowed');
  if (!p || p.voided_at) return;
  let imp; try { imp = await pmImpact(p); } catch (e) { return showError(e, 'Could not open that'); }
  const ws = pmWarnings('void', p, imp);
  return openModal({ title: 'Void payment', body: pmLead('Void ' + pmLine(p) + '? It stays on record, greyed out and marked Voided, and it no longer counts as received. A hub admin can restore it later.') + pmWarnHtml(ws) + pmReasonHtml() + pmAckHtml('I understand and want to void it'),
    buttons: [{ label: 'Cancel', close: true }, { label: 'Void payment', primary: true, run: async m => {
      const reason = pmReadReason(m); pmNeedAck(m);
      await pmRpc('nex_void_payment', { p_payment: p.id, p_reason: reason });
      pmDone('Payment voided', p.id, 'void');
    } }] });
}
/* ---------- Delete for good ---------- */
async function pmDelete(p) {
  if (ME.viewOnly) return showError(new Error(VIEW_ONLY_MSG), 'Not allowed');
  if (!canVoidPay()) return showError(new Error('Only hub admins can delete a payment.'), 'Not allowed');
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
      '<button type="button" class="nx-pick" data-path="other"><span><b>Another student</b><small>A different hub admin checks it first. Nothing moves until they do.</small></span><span class="nx-tag">Choose</span></button></div>',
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
  const ws = pmWarnings('move', p, imp, tgt), dup = payDupes(imp.pays, p).length > 0, blocked = dup && !ME.hub;
  const side = (lbl, e, x) => '<div class="nx-pmside"><div class="nx-lbl">' + lbl + '</div><div class="nx-pmrow"><b>' + esc(e ? pmEnrName(e) : 'No enrolment yet') + (e && enrClosed(e) ? ' <span class="nx-pill">Closed</span>' : '') + '</b><span>Paid ' + money(x.before) + ' <span aria-hidden="true">→</span><span class="nx-sr"> to </span> <b>' + money(x.after) + '</b></span></div></div>';
  return { title: 'Move payment',
    body: '<div class="nx-help nx-pmstep">Step 2 of 2</div>' + pmLead('Move ' + pmLine(p) + '.') +
      '<div class="nx-pmcard" role="group" aria-label="Paid before and after">' + side('From', src, pv.from) + side('To', tgt, pv.to) + '<div class="nx-help">The student’s total paid does not change.</div></div>' +
      pmWarnHtml(ws) + pmReasonHtml(draft.reason) + (ws.some(x => x.ack) ? pmAckHtml('I understand and want to move it') : ''),
    buttons: [{ label: 'Back', run: async m => { const r = $('#pmReason', m.el); if (r) draft.reason = r.value; back(); return false; } }, { label: 'Move payment', primary: true, run: async m => {
      if (blocked) throw new Error('Only a hub admin can move a possible duplicate.');
      const reason = pmReadReason(m); pmNeedAck(m);
      const r = await pmRpc('nex_move_payment', { p_payment: p.id, p_to_enrolment: tgt.id, p_reason: reason, p_force_duplicate: dup && !!ME.hub });
      pmDone('Payment moved' + (r && r.queue_reset ? '. Processing will check it again.' : ''), p.id, 'move');
    } }] };
}
/* ---------- Restore (undo a void) and Move back (undo a move) ---------- */
async function pmUndo(p, evId, kind) {
  const restore = kind === 'void';
  if (ME.viewOnly) return showError(new Error(VIEW_ONLY_MSG), 'Not allowed');
  if (restore ? !canVoidPay() : !canMovePay()) return showError(new Error(restore ? 'Only hub admins can restore a payment.' : 'Only the Processing and Accounts teams can move a payment.'), 'Not allowed');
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
/* ---------- Move to another STUDENT: a request that a different hub admin checks (nex_request_payment_transfer) ---------- */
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
  const fb = sumPaid(fromPays), tb = sumPaid(toPays), fa = payCents(fb - counts), ta = payCents(tb + counts);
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
  const ws = pmWarnings('transfer', p, { pays: imp.pays, toPays: tf.pays, refunds: imp.refunds, queue: imp.queue }, tgt), dup = ws.some(x => x.dup), blocked = dup && !ME.hub;
  const fromName = imp.fromName || 'The student it leaves';
  return { title: 'Move payment to another student', noFocus: true, onShow: pmFocusCard,
    body: '<div class="nx-help nx-pmstep">Step 2 of 2</div>' + pmLead('Ask to move ' + pmPaidLine(p) + ' to <b>' + esc(fullName(st)) + '</b>. It is sent to the hub admins to check. <b>Nothing moves until a different hub admin approves it.</b>') +
      pmCardHtml(pmStudentSide('From', fromName, src ? pmEnrName(src) : 'No enrolment yet', src && enrClosed(src), pv.from), pmStudentSide('To', fullName(st), pmEnrName(tgt), enrClosed(tgt), pv.to)) +
      pmWarnHtml(ws) + pmReasonHtml(draft.reason) + (ws.some(x => x.ack) ? pmAckHtml('I understand and want to send it') : ''),
    buttons: [{ label: 'Back', run: async m => { const r = $('#pmReason', m.el); if (r) draft.reason = r.value; back(); return false; } }, { label: 'Send for checking', primary: true, run: async m => {
      if (blocked) throw new Error('Only a hub admin can ask to move a possible duplicate.');
      const reason = pmReadReason(m); pmNeedAck(m);
      await pmRpc('nex_request_payment_transfer', { p_payment: p.id, p_to_enrolment: tgt.id, p_reason: reason, p_force_duplicate: dup && !!ME.hub, p_ack_closed: enrClosed(tgt) });
      pmDone('Sent to the hub admins to check. Nothing has moved yet.', p.id, 'tint');
    } }] };
}
/* the payment a request is about, in one line of words: "$100 paid by Test Payer on 4 Dec 2026" */
const pmPaidLine = p => money(p.amount) + (p.payer_name ? ' paid by ' + esc(p.payer_name) : '') + ' on ' + esc(fmtDate(p.paid_on));
/* a request that a hub admin has just approved or declined. Its row (in Payments > To check) leaves first, toward the Decided list (120ms), then the page is drawn again, the rows below glide up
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
/* a hub admin declines: a reason is needed. line (optional) names what is being declined. */
async function pmTransferDecline(req, line) {
  if (ME.viewOnly) return showError(new Error(VIEW_ONLY_MSG), 'Not allowed');
  if (!canDecideTransfer()) return showError(new Error('Only hub admins can decline a transfer.'), 'Not allowed');
  if (!req) return showError(new Error('That request is no longer waiting. Reload the page.'), 'Could not open that');
  if (payTransferMine(req)) return showError(new Error('You asked for this transfer, so a different hub admin has to check it. You can cancel it instead.'), 'Not allowed');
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
/* a hub admin (never the one who asked) checks a request against the live data, then approves or declines it */
async function pmTransferReview(req) {
  if (ME.viewOnly) return showError(new Error(VIEW_ONLY_MSG), 'Not allowed');
  if (!canDecideTransfer()) return showError(new Error('Only hub admins can check a transfer.'), 'Not allowed');
  if (!req) return showError(new Error('That request is no longer waiting. Reload the page.'), 'Could not open that');
  if (payTransferMine(req)) return showError(new Error('You asked for this transfer, so a different hub admin has to check it.'), 'Not allowed');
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
/* the hub admins' list: Payments > To check. Requests waiting, or already decided. The payments, students and enrolments are read by id because the request table has no links to them.
   On a phone each request is a small card (CSS .nx-trtable), so Review and Decline are not off to the right. */
async function pyTransfers(body, alive, reload) {
  const waiting = PY.tsub !== 'decided';
  const tog = '<div class="nx-toolbar"><div class="nx-seg" id="pyTsub" role="group" aria-label="Transfers list">' + [['waiting', 'Waiting'], ['decided', 'Decided']].map(([k, l]) => '<button data-ts="' + k + '" aria-pressed="' + ((waiting ? 'waiting' : 'decided') === k) + '">' + l + '</button>').join('') + '</div><span class="nx-help">' + (waiting ? 'Moving a payment to another student needs a different hub admin to approve it. Oldest first.' : 'Approved, declined and cancelled requests. Newest first.') + '</span></div>';
  const bindTog = () => $$('[data-ts]', body).forEach(b => b.onclick = () => { if (b.getAttribute('aria-pressed') === 'true') return; PY.tsub = b.dataset.ts; PMT.refocus = Date.now(); reload(); });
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
    else if (mine) act = '<span class="nx-muted">A different hub admin must check this</span> <button class="nx-btn sm quiet" data-tc="' + esc(r.id) + '" aria-label="' + esc('Cancel' + what) + '">Cancel request</button>';
    else if (gone) act = '<span class="nx-muted">The payment or student no longer exists</span> <button class="nx-btn sm" data-td="' + esc(r.id) + '" aria-label="' + esc('Decline' + what) + '">Decline</button>';
    else act = '<span class="nx-btnrow"><button class="nx-btn sm primary" data-tr="' + esc(r.id) + '" aria-label="' + esc('Review' + what) + '">Review</button> <button class="nx-btn sm" data-td="' + esc(r.id) + '" aria-label="' + esc('Decline' + what) + '">Decline</button></span>';
    return '<tr data-rq="' + esc(r.id) + '"' + (waiting && mine ? ' class="nx-pmmine"' : '') + '><td data-l="Asked">' + esc(fmtDate(r.requested_at)) + '<div class="nx-muted' + (late ? ' nx-pmlate' : '') + '">' + esc(mine ? 'You' : r.requested_by || 'staff') + ', ' + esc(pmAgo(r.requested_at)) + '</div></td>' +
      '<td class="nx-money" data-l="Payment">' + money(r.amount) + (p ? '<div class="nx-muted">' + esc(fmtDate(p.paid_on)) + (p.payer_name ? ' \u00b7 ' + esc(p.payer_name) : '') + '</div>' : '') + '</td>' +
      '<td data-l="From"><b>' + esc(sName(r.from_student_id)) + '</b><div class="nx-muted">' + esc(en(r.from_enrolment_id)) + '</div></td><td data-l="To"><b>' + esc(sName(r.to_student_id)) + '</b><div class="nx-muted">' + esc(en(r.to_enrolment_id)) + '</div></td><td data-l="Reason">' + esc(r.reason) + '</td><td class="nx-pmact">' + act + '</td></tr>';
  };
  body.innerHTML = tog + (rows.length ? '<div class="nx-tablewrap"><table class="nx-table tight nx-trtable"><thead><tr><th>Asked</th><th>Payment</th><th>From</th><th>To</th><th>Reason</th><th><span class="nx-sr">What to do</span></th></tr></thead><tbody>' + rows.map(row).join('') + '</tbody></table></div>'
    : empty(waiting ? 'Nothing waiting to be checked' : 'No transfers decided yet', waiting ? 'When someone asks to move a payment to another student, it shows here for a hub admin to check.' : 'Requests that were approved, declined or cancelled show here.'));
  bindTog();
  const find = id => rows.find(x => x.id === id), lineOf = id => { const r = find(id); if (!r) return ''; const p = P[r.payment_id]; return (p ? pmPaidLine(p) : esc(money(r.amount))) + ' from <b>' + esc(sName(r.from_student_id)) + '</b> to <b>' + esc(sName(r.to_student_id)) + '</b>'; };
  $$('[data-tr]', body).forEach(b => b.onclick = () => pmGuard(b, () => pmTransferReview(find(b.dataset.tr))));
  $$('[data-td]', body).forEach(b => b.onclick = () => pmTransferDecline(find(b.dataset.td), lineOf(b.dataset.td)));
  $$('[data-tc]', body).forEach(b => b.onclick = () => pmTransferCancel(find(b.dataset.tc), lineOf(b.dataset.tc), true));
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

/* ---------- the history of a payment, as lines on the student's Activity tab ---------- */
function pmEventItem(ev, c) {
  const nm = id => id ? pmEnrName((c.enr || []).find(e => e.id === id)) : '', amt = money(ev.amount), who = '<b>' + esc(ev.by_name || 'Staff') + '</b>';
  const mine = id => !id || id === c.s.id;
  const other = (ev.from_student_id && !mine(ev.from_student_id)) || (ev.to_student_id && !mine(ev.to_student_id));
  const dir = mine(ev.to_student_id) ? ' to this student' : ' to another student';   /* the request rows and a transfer: which way the payment was going, as seen from this student */
  const what = ev.kind === 'transfer_request' ? ' asked to move ' + esc(amt) + dir + ' (a hub admin checks it first)'
    : ev.kind === 'transfer' ? ' approved moving ' + esc(amt) + dir
    : ev.kind === 'transfer_decline' ? ' declined moving ' + esc(amt) + dir
    : ev.kind === 'transfer_cancel' ? ' cancelled the request to move ' + esc(amt) + dir
    : ev.kind === 'move' ? ' moved ' + esc(amt) + (ev.reverses ? ' back' : '') + (other ? (mine(ev.to_student_id) ? ' to this student' : ' to another student') : ' from <b>' + esc(nm(ev.from_enrolment_id)) + '</b> to <b>' + esc(nm(ev.to_enrolment_id)) + '</b>')
    : ev.kind === 'void' ? ' voided ' + esc(amt)  : ev.kind === 'restore' ? ' restored ' + esc(amt) : ' deleted ' + esc(amt) + ' for good (a copy is kept in the history)';
  return '<li><span class="dot ' + (ev.kind === 'delete' || ev.kind === 'void' || ev.kind === 'transfer_decline' ? 'warn' : 'info') + '">' + ico('list') + '</span><div>' + who + what + (ev.reason ? '<div class="nx-diff">' + (ev.kind === 'transfer' ? 'Why it was asked: ' : 'Reason: ') + esc(ev.reason) + '</div>' : '') + '<time>' + fmtDT(ev.created_at) + '</time></div></li>';
}
/* the newest history entry of each of these payments, from a list already loaded (newest first) */
function pmNewestOf(events) { const out = {}; (events || []).forEach(e => { if (!out[e.payment_id]) out[e.payment_id] = e; }); return out; }
