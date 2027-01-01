'use strict';
/* pl-core.js · Yatra · consts, team rules, helpers, sign-in and the api().
   One of the Yatra files loaded by nex.html (list and order: PL_FILES in the loader). All of them share one global scope. */
/* =========================================================
   Yatra core: api, helpers, ui kit, router
   ========================================================= */
const SB = 'https://kokvtrlhdbxwtbcppzuo.supabase.co';
const KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imtva3Z0cmxoZGJ4d3RiY3BwenVvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc2NTQxMjQsImV4cCI6MjExMzIzMDEyNH0.zt0BUhXnh6Kv3dXY87dxJp2b-7UDI-65ugXZ39pY2io';
const TZ = 'Australia/Sydney';
const ss = {
  get(k) { try { return sessionStorage.getItem(k) || ''; } catch (e) { return ''; } },
  set(k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} }
};
const ME = { name: '', admin: false, hub: false, team: '', viewOnly: false };   /* admin = Yatra admin (hub admins count too); hub = Nexus hub admin */
/* team rules (the database enforces these too; hiding the buttons just saves people an error)
   delete/archive: admins (Yatra admins and hub admins) · class flags on a booking (quiz, paid, plans, signature): Evershine · received payments: Processing and Accounts · Class needed on an enrolment: anyone except view-only accounts · Placement status on an enrolment: Placement (whoever adds the enrolment gives the first answer). Hub admins can do all of it.
   Class statuses (attended, no show, cancelled, rescheduled) are open to everyone. */
const teamIs = (...t) => { const mine = String(ME.team || '').trim().toLowerCase(); return t.some(x => x.toLowerCase() === mine); };
const canFlag = () => !!ME.admin || teamIs('Evershine');
/* who may send (or send again) each email. The edge functions and the database check the same teams; hiding the buttons just saves people an error.
   Enrolment email: Enrolment and Follow-Up. Placement checklist: Placement. First Aid and CPR confirmation: Evershine. Admins can send all of them. */
const canWelcomeMail = () => !!ME.admin || teamIs('Enrolment', 'Follow-Up');
const canPlacementMail = () => !!ME.admin || teamIs('Placement');
/* Placement work (26 Dec 2026, scripts/sql/placement-team-only.sql): batches, placements, facilities, requests, the blacklist, preferences and holds, and changing the Placement status. The Placement team and admins only; everyone can look.
   Not in it: logbooks given out and received (anyone), placement documents (anyone), and Evershine's placement plan on a class booking, which still sets the status. */
const canPlc = () => !!ME.admin || teamIs('Placement');
const PLC_WRITE = /^(nex_(placements|batches|batch_facilities|facilities|placement_requests|placement_profile|blacklist)|rpc\/nex_(placement_unassign|aged_care_rollover))(\?|$)/;
const canClassMail = () => !!ME.admin || teamIs('Evershine');
const canPay = () => !!ME.admin || teamIs('Processing', 'Accounts');
const canClassNeeded = () => !ME.viewOnly;   /* Class needed on an enrolment (full, First Aid, CPR and Manual Handling only, or none) */
const canVerify = () => !!ME.admin || teamIs('Accounts');        /* Accounts check a bank payment against the bank statement (admins can too) */
const canCash = () => true;                                         /* anyone may ADD a payment. Only Processing and Accounts change one, and Accounts verify everything but cash */
/* Only confirmed money counts as received. A bank transfer is Pending verification until Accounts verify it; cash is confirmed as soon as it is entered. */
const payVoided = p => !!(p && p.voided_at);   /* a voided payment is kept on record but never counts (nex_void_payment also sets verify_status to rejected) */
const payConfirmed = p => !p || (!p.voided_at && (!p.verify_status || p.verify_status === 'confirmed'));
const payCents = n => Math.round(n * 100) / 100;   /* money added in the browser is rounded to the cent, so 109.22 + 70.80 + 19.98 is 200 and not 199.99999999999997 (the $200 Lead or Student line) */
const sumPaid = list => payCents((list || []).reduce((t, p) => t + (payConfirmed(p) ? Number(p.amount || 0) : 0), 0));
/* money for a class or a renewal (pay_for 'class', scripts/sql/class-visitor.sql) is never course money: sumCourse leaves it out. VS.ready: the database has the column */
const VS = { ready: false, p: null, at: 0 };
const payClass = p => !!p && p.pay_for === 'class';
const sumCourse = list => sumPaid((list || []).filter(p => !payClass(p)));
const sumPending = list => (list || []).reduce((t, p) => t + (p && !p.voided_at && p.verify_status === 'pending_verification' ? Number(p.amount || 0) : 0), 0);
const payGoHref = p => '#/payments?view=verify&pay=' + encodeURIComponent(p.id);   /* To verify, with this payment pointed at */
function payStatusHtml(p, link) {
  if (!p) return '';
  if (p.voided_at) return '<span class="nx-pill bad" title="' + esc(p.void_reason || '') + '">Voided</span>';   /* never "Confirmed", whatever verify_status says */
  const cls = payClass(p) ? '<span class="nx-tag part" title="For a class or renewal. It does not count towards a course.">Class or renewal</span> ' : '';
  let h = cls + (p.verify_status === 'pending_verification' ? (link ? '<a class="nx-pill warn" href="' + payGoHref(p) + '" title="Open this payment in Payments, To verify">Pending verification</a>' : '<span class="nx-pill warn">Pending verification</span>')
    : p.verify_status === 'rejected' ? '<span class="nx-pill bad" title="' + esc(p.verify_note || '') + '">Not received</span>' : '<span class="nx-pill ok"' + (p.verify_note === PAY_ACC ? ' title="Added by ' + esc(p.verified_by || 'Accounts') + ' of Accounts. Nobody else checked it."' : '') + '>' + (p.verify_note === PAY_ACC ? 'Verified: added by Accounts' : 'Confirmed') + '</span>');
  if (p.auto_verified) h += ' <span class="nx-pill info" title="' + esc(p.auto_review_at ? 'Added by ' + (p.auto_verified_by || 'a hub admin') + ' and checked by ' + (p.auto_review_by || 'Accounts') : 'Added by ' + (p.auto_verified_by || 'a hub admin') + '. Accounts check it later.') + '">Auto-verified</span>';
  /* a hub admin's cash skips the second-person handover check (the database writes handover_status verified with a note saying so): never show that as "checked" */
  if (p.auto_verified && p.handover_status === 'verified') h += ' <span class="nx-pill warn" title="' + esc(p.handover_note || 'Added by a hub admin, so no second person checked the handover') + '">Admin Entry</span>';
  else if (p.handover_status === 'awaiting') h += ' <span class="nx-pill warn" title="An admin checks the cash handover">Cash: admin to check</span>';
  else if (p.handover_status === 'verified') h += ' <span class="nx-pill ok" title="' + esc('Checked by ' + (p.handover_by || 'an admin')) + '">Cash handover checked</span>';
  return h;
}
/* the line under a voided payment's status: who voided it, when, and why */
function payVoidNote(p) { return p && p.voided_at ? '<div class="nx-muted nx-voidnote">' + esc('Voided' + (p.voided_by ? ' by ' + p.voided_by : '') + ' on ' + fmtDate(p.voided_at) + (p.void_reason ? ': ' + p.void_reason : '')) + '</div>' : ''; }
const PAY_METHODS = ['Bank transfer', 'Cash', 'Card', 'Agent', 'Other'];
const payMethodOpts = () => PAY_METHODS;
const PAY_ACC = 'Added by Accounts';   /* the note the database puts on a payment the Accounts team added: verified at once, checked by nobody else (scripts/sql/payment-accounts-verified.sql) */
const payMethodHelp = () => teamIs('Accounts') ? 'You are on the Accounts team, so this is verified as soon as you save it.' + (ME.hub ? '' : ' Cash still goes to the admins to check the handover.')
  : ME.hub && PAYX.auto ? 'Cash you record is verified at once. Anything else waits as Pending verification until Accounts or a different admin check it.'   /* ME.hub is only a hint (and only once the columns exist): the database decides, and the message after saving says what happened */
  : canPay() ? 'Bank transfer waits as Pending verification until Accounts check it against the bank statement. Cash is confirmed straight away and goes to the admins to check the handover.'
  : 'Cash is confirmed straight away and goes to the admins to check the handover. Anything else waits as Pending verification until Accounts check it.';
/* what to tell the person after saving. p is the saved payment as the database returned it, so the words follow what really happened, not who the browser thinks the person is */
function payDoneMsg(method, p) {
  if (p && p.verify_status === 'confirmed' && p.verify_note === PAY_ACC) return 'Recorded and verified';
  if (p && p.auto_verified) return 'Recorded and verified. Accounts will check it later.';
  if (p && p.verify_status === 'pending_verification') return 'Payment recorded. It stays Pending verification until ' + (ME.admin ? 'Accounts or a different admin check it.' : 'Accounts check it.');
  const m = String(method || '').toLowerCase();
  return m.indexOf('bank') >= 0 || (m && m !== 'cash' && !canPay()) ? 'Payment recorded. It stays Pending verification until Accounts check it.'
    : m === 'cash' ? 'Cash recorded and confirmed. The admins have it in their cash receipts to check the handover.' : 'Payment recorded';
}
/* Payments routing (scripts/sql/payments-routing-1-schema.sql): the auto-verified marks on a payment and the instalment number on a queue row.
   Until the columns exist nothing asks for them, the Accounts banner and the Auto-verified tag stay hidden and nothing errors. Same pattern as psReady(): a "not there" answer is asked again after 5 minutes. */
const PAYX = { auto: false, p: null, at: 0 };
const PAY_AUTO_Q = 'auto_verified=eq.true&auto_review_at=is.null';   /* payments a hub admin added that Accounts have not acknowledged yet */
/* The Drafts lists (New, Ready to Process) hold CONFIRMED payments only: a pending or rejected payment shows under To verify or not at all.
   One place for the filter so the Payments tabs and the Overview count can never disagree. sub: 'new' (draft_not_made, draft_made) or 'ready' (ready_to_process). */
const PAY_QUEUE_EMBED = 'nex_payments!inner(id)';
const payQueueFilter = sub => 'processing_step=' + (sub === 'ready' ? 'eq.ready_to_process' : 'in.(draft_not_made,draft_made)') + '&nex_payments.verify_status=eq.confirmed' + (PAYM.col ? '&nex_payments.voided_at=is.null' : '');   /* the voided filter once the column exists (payVoidReady); a voided payment is also never confirmed */
const payQueueCount = sub => count('nex_payment_queue', payQueueFilter(sub), 'id,' + PAY_QUEUE_EMBED);
/* Move, Void, Restore and Delete a payment (scripts/sql/payment-moves-1-schema.sql and -2-logic.sql). Until step 2 is in, nothing asks for the voided_at column and the buttons stay hidden.
   Same pattern as payReady(): a "not there" answer (404 or 400) is asked again after 5 minutes. */
const PAYM = { col: false, cp: null, cat: 0, ok: false, p: null, at: 0 };
/* forget a "yes": a query was refused because voided_at is not there (the SQL was rolled back), so the lists stop asking for it on the next draw */
function payVoidReset() { PAYM.col = false; PAYM.cp = null; PAYM.cat = 0; PAYM.ok = false; PAYM.p = null; PAYM.at = 0; if (typeof PAYT !== 'undefined') { PAYT.ok = false; PAYT.p = null; PAYT.at = 0; } }
/* the voided_at column is there (step 1): the Payments lists may filter on it. A plain read, so a view-only sign-in can ask too. */
function payVoidReady() {
  if (PAYM.col) return Promise.resolve(true);
  if (PAYM.cp && Date.now() - PAYM.cat < 5 * 60000) return PAYM.cp;
  PAYM.cat = Date.now();
  return (PAYM.cp = sel('nex_payments', 'select=voided_at&limit=1').then(() => { PAYM.col = true; return true; }, e => { if (!e || e.status !== 400) { PAYM.cp = null; throw e; } return false; }));
}
/* the functions are there too (step 2): the Move, Void, Restore and Delete buttons show. */
function payMovesReady() {
  if (PAYM.ok) return Promise.resolve(true);
  if (PAYM.p && Date.now() - PAYM.at < 5 * 60000) return PAYM.p;
  PAYM.at = Date.now();
  return (PAYM.p = payVoidReady().then(ok => {
    if (!ok) return false;
    UNDO.mute++;   /* a check, not an action: it must not stop an Undo that is on screen */
    const ask = api('rpc/nex_payment_moves_ready');   /* a plain read (the function is stable), so it never counts as a save and never hides someone else's live update */
    UNDO.mute--;
    return ask.then(r => r.json()).then(v => { PAYM.ok = v === true; return PAYM.ok; }, e => { if (!e || (e.status !== 404 && e.status !== 400)) { PAYM.p = null; throw e; } return false; });
  }));
}
/* Moving a payment to ANOTHER student is a request that a different admin approves (scripts/sql/payment-transfer-1-schema.sql and -2-logic.sql). Until both are in
   nothing new shows and nothing asks for the new table. Same pattern as payMovesReady(): a "not there" answer (404 or 400) is asked again after 5 minutes. */
const PAYT = { ok: false, p: null, at: 0 };
function payTransferReady() {
  if (PAYT.ok) return Promise.resolve(true);
  if (PAYT.p && Date.now() - PAYT.at < 5 * 60000) return PAYT.p;
  PAYT.at = Date.now();
  return (PAYT.p = payMovesReady().then(ok => {
    if (!ok) return false;
    UNDO.mute++;   /* a check, not an action: it must not stop an Undo that is on screen */
    const ask = api('rpc/nex_payment_transfers_ready');   /* a plain read (the function is stable), so it never counts as a save */
    UNDO.mute--;
    return ask.then(r => r.json()).then(v => { PAYT.ok = v === true; return PAYT.ok; }, e => { if (!e || (e.status !== 404 && e.status !== 400)) { PAYT.p = null; throw e; } return false; });
  }));
}
/* the Payments queries add this once the columns exist (payMovesReady): a voided payment never shows in To verify, Unmatched, Cash receipts, Auto-review, Drafts or Processed */
const PAY_NOT_VOID = 'voided_at=is.null';
const payVoidQ = on => on ? '&' + PAY_NOT_VOID : '';
/* who may do what (the database checks the same): Void, Restore and Delete are for admins (ME.admin: Yatra admins and hub admins, since 19 Dec 2026); Move is for Processing, Accounts and admins.
   Nobody verifies a bank payment or checks a cash handover for a payment they added themselves (payMine; the database compares created_uid). */
const canVoidPay = () => !!ME.admin && !ME.viewOnly;   /* Void, Restore and Delete: admins, and never a view-only account */
const canMovePay = () => canPay() && !ME.viewOnly;   /* Move and Move back */
const canEditPay = () => canPay() && !ME.viewOnly;   /* Edit payment */
/* a transfer to another student: anyone who may move a payment can ask; only an admin can approve or decline (and never their own request: the database compares user ids) */
const canRequestTransfer = () => canMovePay();
const canDecideTransfer = () => !!ME.admin && !ME.viewOnly;
/* the signed-in user's id, from the sign-in token. Only used to decide which buttons to show: the database checks the same thing for real. */
function payMyUid() { try { const c = tokenPayload(ss.get('nex_sb_at')); return c && c.sub ? String(c.sub) : ''; } catch (e) { return ''; } }
const payTransferMine = req => !!(req && req.requested_uid && req.requested_uid === payMyUid());
const payMine = p => !!(p && p.created_uid && p.created_uid === payMyUid());   /* I added this payment (imports have no created_uid, so never mine) */
/* requests waiting for an admin other than me (the number on the Payments tab, the Overview row and the nav dot). 0 for everyone else and until the SQL is run. */
async function payTransferCount() {
  if (!PAYT.ok || !canDecideTransfer()) return 0;
  const me = payMyUid();
  return count('nex_payment_transfer_requests', 'status=eq.pending' + (me ? '&requested_uid=neq.' + encodeURIComponent(me) : ''));
}
/* ---------- one shared status (Dec 2026, scripts/sql/shared-status-1-logic.sql) ----------
   nex_enrolments.stage is the only status. Payments may set four of them (PAY_PICK) through nex_pay_set_status, for Processing, Accounts and admins, and only from a blank, one of the four or Processed.
   nex_payment_queue.queue_status now holds only a payment tag (Not Found, Insufficient Payment, Instalment). PAY_TAG_OLD are the values that used to say what the status says: still readable, no longer offered.
   Until the SQL is in, PST.ok is false: the status is a plain word and the old queue list works as before. The answer, yes or no, is kept for two minutes
   only (PST_AGE) and pyStWatch asks again while Payments is open, so a page opened before the SQL picks the list up by itself, and one still open after a rollback drops it. */
const PST_AGE = 2 * 60000;
const PST = { ok: false, p: null, at: 0 };
const PAY_PICK = ['checklist_sent', 'incomplete_docs', 'docs_completed', 'evershine'];
const PAY_STAYS = ['checklist_sent', 'incomplete_docs'];   /* an application marked Processed here keeps its status until the documents are completed */
const PAY_TAG_OLD = ['no_docs', 'issues', 'evershine', 'others'];
function payStatusReady() {
  if (PST.p && Date.now() - PST.at < PST_AGE) return PST.p;
  PST.at = Date.now();
  UNDO.mute++;   /* a check, not an action: it must not stop an Undo that is on screen */
  const ask = api('rpc/nex_pay_status_ready');   /* a plain read (the function is stable), so it never counts as a save */
  UNDO.mute--;
  const has = () => payPickOpts().some(o => o.key === 'evershine');
  return (PST.p = ask.then(r => r.json()).then(v => v === true, e => { if (e && (e.status === 404 || e.status === 400)) return false; throw e; }).then(async on => {
    if (on !== has()) await loadRef(true);   /* the lists were read before the SQL went in, or before it was taken out */
    return (PST.ok = on && has());
  }).catch(e => { PST.p = null; throw e; }));   /* could not ask: the last answer stands, and it is asked again at once */
}
function payStatusReset() { PST.ok = false; PST.p = null; PST.at = 0; }
const payPickOpts = () => PAY_PICK.map(k => opts('enrolment', true).find(o => o.key === k)).filter(Boolean);
/* the shared status is on, for the words only (the student page does not ask payStatusReady) */
const payStOn = () => PST.ok || opts('enrolment', true).some(o => o.key === 'evershine');
/* the tags to offer, plus the one a row already has, so an old value is never lost from its list */
function payTagOpts(cur) {
  const list = opts('payment_queue', true).filter(o => !PST.ok || !PAY_TAG_OLD.includes(o.key));
  return cur && !list.some(o => o.key === cur) ? list.concat({ key: cur, label: payTagLabel(cur) }) : list;
}
const payTagLabel = k => statusLabel('payment_queue', k) + (payStOn() && PAY_TAG_OLD.includes(k) ? ' (old)' : '');
const payTagPill = k => pill('payment_queue', k).replace(/>[^<]*</, () => '>' + esc(payTagLabel(k)) + '<');
const payTagWord = () => PST.ok ? 'Payment tag' : 'Queue status';
const payLockWhy = role => ME.viewOnly ? LOCK.vo : role;   /* the lock message: a view-only account hears that first, whatever its team */
/* reasons: 5 to 500 characters once trimmed */
const PAY_REASON = { min: 5, max: 500 };
function payReasonErr(v) {
  const n = String(v == null ? '' : v).trim().length;
  return n < PAY_REASON.min ? 'Say why, in at least ' + PAY_REASON.min + ' characters.' : n > PAY_REASON.max ? 'Keep the reason under ' + (PAY_REASON.max + 1) + ' characters.' : '';
}
/* closed enrolments. The list is one constant: change it here. A move or a new payment into a closed enrolment is allowed, with a warning and a tick. */
const ENR_CLOSED = ['certificate_issued', 'not_interested', 'blended', 'issue'];
const enrClosed = e => !!(e && (e.closed_at || ENR_CLOSED.indexOf(e.stage) >= 0));
/* Paid and fee, one line for a person: once a new course is open, a finished course (certificate issued) and the money paid for it are left out of the line. Left as the whole total when it cannot be told apart:
   no other course open, or any of their course money is on no enrolment. Not interested and the other closed stages still count, because that money is often for the course they moved to.
   shown: the enrolments on the row. every: all their live enrolments (a Status or Course filter leaves some out of the row). It is only what the line says: who is a Student still goes by everything paid. */
const enrDone = e => !!e && e.stage === 'certificate_issued';
const enrNow = list => { const l = list || []; return l.some(e => !enrClosed(e)) ? l.filter(e => !enrDone(e)) : l; };   /* a Not interested course beside a finished one is not a new course */
function courseMoney(shown, every, pays) {
  const loose = (pays || []).some(p => !p.enrolment_id && !payClass(p) && (payConfirmed(p) || p.verify_status === 'pending_verification')), use = loose ? (shown || []) : enrNow(shown), ids = new Set(use.map(e => e.id)),
    out = new Set(loose ? [] : (every || []).concat(shown || []).map(e => e.id).filter(id => !ids.has(id)));
  return { fee: use.reduce((t, e) => t + Number(e.fee || 0), 0), has: x => !out.has(x.enrolment_id) };
}
const ENR_CLOSED_WARN = 'This enrolment is closed. The payment will be added to a closed enrolment.';
/* the key that says two payments may be the same one: same student, date and amount, and the same reference when both have one. Voided and not-received payments are ignored. */
function payDupKey(p) { return [p.student_id || '', p.paid_on || '', Number(p.amount || 0).toFixed(2)].join('|'); }
function payDupes(list, p) {
  const ref = x => String(x.reference || '').trim().toLowerCase(), k = payDupKey(p), mine = ref(p);
  return (list || []).filter(x => x.id !== p.id && !x.voided_at && x.verify_status !== 'rejected' && payDupKey(x) === k && (!mine || !ref(x) || ref(x) === mine));
}
/* can this payment move to this enrolment? '' = yes, otherwise the words to show. Same rules as nex_move_payment. A closed target is allowed (see enrClosed). */
function payMoveWhy(p, e) {
  if (!p) return 'That payment is no longer there.';
  if (p.voided_at) return 'This payment is voided. Restore it first.';
  if (p.verify_status === 'rejected') return 'This payment is marked Not received, so it does not count. It cannot be moved.';
  if (!p.student_id) return 'This payment is not linked to a student yet. Use Link to student.';
  if (!e || e.deleted_at) return 'That enrolment is no longer there.';
  if (e.student_id !== p.student_id) return 'A payment can only be moved to another enrolment of the same student.';
  if (e.id === p.enrolment_id) return 'The payment is already on that enrolment.';
  return '';
}
/* can this payment be asked about for this enrolment of ANOTHER student? '' = yes, otherwise the words to show. Same rules as nex_request_payment_transfer. A closed target is allowed (a warning and a tick). */
function payTransferWhy(p, e) {
  if (!p) return 'That payment is no longer there.';
  if (p.voided_at) return 'This payment is voided. Restore it first.';
  if (p.verify_status === 'rejected') return 'This payment is marked Not received, so it does not count. It cannot be moved.';
  if (!p.student_id) return 'This payment is not linked to a student yet. Use Link to student.';
  if (!e || e.deleted_at) return 'That enrolment is no longer there.';
  if (e.student_id === p.student_id) return 'That is the same student. Use Move payment to move it to another enrolment of this student.';
  return '';
}
function payReady() {
  if (PAYX.auto) return Promise.resolve(true);
  if (PAYX.p && Date.now() - PAYX.at < 5 * 60000) return PAYX.p;
  PAYX.at = Date.now();
  return (PAYX.p = sel('nex_payments', 'select=auto_verified,auto_review_at&limit=1').then(() => { PAYX.auto = true; return true; }, e => { if (!e || e.status !== 400) { PAYX.p = null; throw e; } return false; }));   /* a 400 = the column is not there; anything else is asked again at once */
}
/* ---------- tiny helpers ---------- */
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
/* Print a report page (team report, conversion report). Prints in the light Pro look whatever is on screen, because dark
   puts pale text on a dark page and the PDF came out blank or washed out. The screen look is put back when the print dialog closes. */
let NX_PRINTING = false;
function nxPrintReport() {
  if (NX_PRINTING) return; NX_PRINTING = true;
  const root = document.documentElement, theme = root.getAttribute('data-theme');
  let back = false;
  const restore = () => {
    if (back) return; back = true; NX_PRINTING = false;
    document.body.classList.remove('nx-print-report');
    if (theme == null) root.removeAttribute('data-theme'); else root.setAttribute('data-theme', theme);
    window.removeEventListener('afterprint', restore);
  };
  window.addEventListener('afterprint', restore);
  document.body.classList.add('nx-print-report');
  root.setAttribute('data-theme', 'pro');
  setTimeout(() => { try { window.print(); } catch (e) { restore(); } }, 60);
}
/* sv-SE, never en-CA: some Safari versions write en-CA dates as 12/22/2026, and Placement (and anything that adds days to a date) then stopped loading. */
function sydToday() { return new Date().toLocaleDateString('sv-SE', { timeZone: TZ }); }
function fmtDate(v) {
  if (!v) return '';
  const d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(v + 'T12:00:00') : new Date(v);
  if (isNaN(d)) return '';
  return d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: TZ });
}
function fmtDay(v) {
  const d = new Date(v + 'T12:00:00');
  return { wd: d.toLocaleDateString('en-AU', { weekday: 'short', timeZone: TZ }), dm: d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', timeZone: TZ }) };
}
function fmtDT(v) {
  if (!v) return '';
  const d = new Date(v);
  if (isNaN(d)) return '';
  return d.toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: TZ });
}
/* Payments towards one fee are instalments. Number them by date and say what is still owed after each one.
   A later payment is never "short": it is the next instalment. */
function ordinal(n) { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }
function instalmentOf(fee, pays, id) {
  const list = (pays || []).filter(payConfirmed).sort((a, b) => String(a.paid_on || '').localeCompare(String(b.paid_on || '')) || String(a.created_at || '').localeCompare(String(b.created_at || '')));
  const i = list.findIndex(p => p.id === id); if (i < 0) return null;
  const paidTo = list.slice(0, i + 1).reduce((t, p) => t + Number(p.amount || 0), 0), f = Number(fee || 0);
  const full = f > 0 && paidTo >= f, bal = f > 0 ? Math.max(0, f - paidTo) : null;
  const label = full ? (i ? ordinal(i + 1) + ' instalment · paid in full' : 'Paid in full') : ordinal(i + 1) + ' instalment' + (bal != null ? ' · ' + money(bal) + ' to go' : '');
  return { n: i + 1, paidTo, fee: f, balance: bal, full, label };
}
function money(n) {
  if (n == null || n === '') return '';
  const v = Number(n);
  return (v < 0 ? '-' : '') + '$' + Math.abs(v).toLocaleString('en-AU', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });
}
function initials(s) { return String(s || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0] || '').join('').toUpperCase() || '?'; }
function fullName(s) { return [s && s.first_name, s && s.last_name].filter(Boolean).join(' ') || '(no name)'; }
/* How a staff member's name signs off emails to students (21 Dec 2026). Keep in step with public.staff_sign_name() in
   scripts/sql/staff-sign-name.sql, which the email senders use. style: initial_last (default, "T. Yuzu"), first, full, first_initial.
   lastWords 2 makes the last two words the last name, for names of three or more words. */
const SIGN_STYLES = ['initial_last', 'first', 'full', 'first_initial'];
function signName(name, style, lastWords) {
  const nm = String(name || '').replace(/[\u0000-\u001f\u007f<>&"]/g, '').trim().replace(/\s+/g, ' ');
  if (!nm) return '';
  const w = nm.split(' '), n = w.length;
  if (n === 1) return nm.slice(0, 60);
  const fst = w[0], lst = lastWords === 2 && n >= 3 ? w[n - 2] + ' ' + w[n - 1] : w[n - 1];
  const out = style === 'first' ? fst : style === 'full' ? nm : style === 'first_initial' ? fst + ' ' + lst.charAt(0).toUpperCase() : fst.charAt(0).toUpperCase() + '. ' + lst;
  return out.slice(0, 60);
}
function cleanPhone(v) {
  let d = String(v || '').replace(/\D/g, '');
  if (d.startsWith('61') && d.length === 11) d = '0' + d.slice(2);
  if (d.length === 9 && /^[45]/.test(d)) d = '0' + d;
  return d;
}
function fmtPhone(p) { p = String(p || ''); return /^04\d{8}$/.test(p) ? p.replace(/(\d{4})(\d{3})(\d{3})/, '$1 $2 $3') : p; }
/* The page zoom set on <body> (the New look shows the app at 85% on laptops). getBoundingClientRect gives sizes on screen; divide by this
   to get the CSS pixels used inside the page for heights, tops and lefts. 1 when there is no zoom. */
function bodyZoom() { try { return parseFloat(getComputedStyle(document.body).zoom) || 1; } catch (e) { return 1; } }
function ico(name) {
  const P = {
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5"/>',
    doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
    chart: '<path d="M4 20V4M4 20h16M8 16v-5M12 16V8M16 16v-3"/>',
    star: '<path d="M12 3.5l2.6 5.3 5.9.9-4.25 4.1 1 5.8L12 16.9l-5.25 2.7 1-5.8L3.5 9.7l5.9-.9z"/>',
    print: '<path d="M7 9V4h10v5M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2"/><rect x="7" y="14" width="10" height="6" rx="1"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1 1-1.1 1.8M12 17h.01"/>',
    plus: '<path d="M12 5v14M5 12h14"/>', check: '<path d="m5 12 5 5L20 7"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>',
    chev: '<path d="m6 9 6 6 6-6"/>', edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>', back: '<path d="M15 6l-6 6 6 6"/>', next: '<path d="M9 6l6 6-6 6"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>', cash: '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/>',
    heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>', pin: '<path d="M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>',
    bell: '<path d="M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7z"/><path d="M10 20a2 2 0 0 0 4 0"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>', cog: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>', refresh: '<path d="M20 11a8 8 0 0 0-14.5-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.5 4.5L20 16M20 20v-4h-4"/>',
    phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>', mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 7 8.5 6 8.5-6"/>',
    send: '<path d="M21 3 10 14M21 3l-7 18-4-7-7-4z"/>', calendar: '<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>',
    download: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>', upload: '<path d="M12 16V5M7 9l5-5 5 5M5 20h14"/>',
    filter: '<path d="M4 5h16l-6 8v6l-4-2v-4z"/>', flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>', warn: '<path d="M12 4 2.5 20h19z"/><path d="M12 10v4M12 17h.01"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', clipboard: '<rect x="6" y="5" width="12" height="16" rx="2"/><path d="M9 5V3h6v2M9 11h6M9 15h4"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.5 3-5.5 6.5-5.5s6.5 2 6.5 5.5M16 5a3.5 3.5 0 0 1 0 6.5M18.5 15c2 .7 3 2.3 3 5"/>', building: '<path d="M5 21V4h9v17M14 9h5v12M3 21h18M8 8h3M8 12h3M8 16h3"/>',
    cap: '<path d="m2 9 10-5 10 5-10 5z"/><path d="M6 11.5V16c0 1.5 3 3 6 3s6-1.5 6-3v-4.5M22 9v6"/>', shield: '<path d="M12 3 5 6v5c0 5 3 8.5 7 10 4-1.5 7-5 7-10V6z"/><path d="m9 12 2 2 4-4"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.5 0l3-3a4 4 0 0 0-5.5-5.5L12 7M14 10a4 4 0 0 0-5.5 0l-3 3a4 4 0 0 0 5.5 5.5L12 17"/>', copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
    undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>', dots: '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
    grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>',
    trophy: '<path d="M8 4h8v6a4 4 0 0 1-8 0zM8 6H4v1a4 4 0 0 0 4 4M16 6h4v1a4 4 0 0 1-4 4M12 14v4M8 21h8M9 18h6"/>', receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
    trend: '<path d="M3 17 9 11l4 4 8-8M15 7h6v6"/>', headset: '<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="14" width="4" height="6" rx="1.5"/><rect x="17" y="14" width="4" height="6" rx="1.5"/><path d="M19 20a4 4 0 0 1-4 2h-2"/>',
    tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1"/>', archive: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9M10 13h4"/>',
    sort: '<path d="M7 4v16M3.5 16 7 19.5 10.5 16M17 20V4M13.5 8 17 4.5 20.5 8"/>', hourglass: '<path d="M6 3h12M6 21h12M7 3c0 5 5 6 5 9s-5 4-5 9M17 3c0 5-5 6-5 9s5 4 5 9"/>',
    aid: '<rect x="3" y="7" width="18" height="13" rx="2.5"/><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M12 10.5v6M9 13.5h6"/>',
    admin: '<path d="M12 3 5 6v5c0 5 3 8.5 7 10 4-1.5 7-5 7-10V6z"/><circle cx="12" cy="10.5" r="2"/><path d="M8.5 16c.6-1.8 2-2.5 3.5-2.5s2.9.7 3.5 2.5"/>',
    sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9M4 12h5M13 12h7"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/><circle cx="11" cy="12" r="2"/>',
    notebook: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 3v18M12.5 8.5h3M12.5 12.5h3"/>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2.5"/><path d="M8 11V8a4 4 0 018 0v3"/>', home: '<path d="M4 11l8-7 8 7v9H4z"/>',
    ban: '<circle cx="12" cy="12" r="9"/><path d="M5.7 5.7l12.6 12.6"/>',
    panel: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>', menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    pulse: '<path d="M3 12h4l3-8 4 16 3-8h4"/>', lines: '<path d="M4 6h16M4 12h16M4 18h10"/>', hold: '<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>',
    inbox: '<path d="M3 13h5l1.5 3h5L16 13h5"/><path d="M5 5h14l2 8v6H3v-6z"/>', layers: '<path d="M12 3 2 8l10 5 10-5z"/><path d="m2 13 10 5 10-5"/>',
    question: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1 1-1.1 1.8M12 17h.01"/>'
  };
  return '<svg class="nx-ico" viewBox="0 0 24 24" aria-hidden="true">' + (P[name] || '') + '</svg>';
}

/* ---------- auth + api ---------- */
function tokenPayload(t) {
  try { const p = t.split('.'); let b = p[1].replace(/-/g, '+').replace(/_/g, '/'); while (b.length % 4) b += '='; return JSON.parse(atob(b)); } catch (e) { return null; }
}
function tokenAlive(t, slack) { const c = tokenPayload(t); return !!(c && c.exp && c.exp * 1000 > Date.now() + (slack || 30000)); }
/* One way in: Yatra's own sign-in (pipeline/pl-signin.js). Yatra has a session of its own. Its one refresh token lives in localStorage (nx_yt_rt, one copy for every Yatra tab),
   and a tab renews it under a lock, then tells the other Yatra tabs on the 'nx-yatra' channel. Nexus messages (sign-out, idle sign-out, tokens) mean nothing to Yatra.
   nex_mode (sessionStorage) is 'own' for a signed-in tab; a tab with any other value is signed out by the gate in nex.html. */
function ownMode() { return ss.get('nex_mode') === 'own'; }
const YT_RT = 'nx_yt_rt', YT_T0 = 'nx_yt_t0', YT_LOCK = 'nx_yt_lock';   /* own-session refresh token, when it began, the fallback lock. No "sb-" or "supabase.auth" in these names: Nexus sign-out wipes keys like that */
const ytLs = {
  get(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} }
};
function ytWipe() { ytLs.del(YT_RT); ytLs.del(YT_T0); }
let hubWhy = '';   /* why the last refresh failed: 'signed_out' (the login service says so), 'failed', 'taken' (another person signed in on this browser) */
/* own session: the other Yatra tabs. 'tok' = a renewed access token, 'out' = signed out here. A token for a different person is never taken (it ends this tab instead). */
let ownBC = null, ownRtSeen = '';
try { if (typeof BroadcastChannel !== 'undefined') ownBC = new BroadcastChannel('nx-yatra'); } catch (e) { ownBC = null; }
function ownPost(m) { try { if (ownBC) ownBC.postMessage(m); } catch (e) {} }
/* the channel is stricter: both tokens must name the same person, and a tab with no token yet ignores the message */
function ownSameStrict(a, b) { const x = tokenPayload(a), y = tokenPayload(b); return !!(x && x.sub && y && y.sub && x.sub === y.sub); }
function ownSameUser(a, b) { const x = tokenPayload(a), y = tokenPayload(b); return !x || !x.sub || !y || x.sub === y.sub; }
if (ownBC) ownBC.addEventListener('message', ev => {
  const m = ev && ev.data; if (!m || locked || !ownMode()) return;
  if (m.t === 'out') endSession('out', true);
  else if (m.t === 'tok' && m.at && tokenAlive(m.at, 30000)) {
    const cur = ss.get('nex_sb_at'); if (!cur) return;
    if (!ownSameStrict(cur, m.at)) { endSession('gone', true); return; }
    const a = tokenPayload(cur), b = tokenPayload(m.at);
    if (!m.swap && a && b && (a.session_id || a.sid) && (b.session_id || b.sid) && (a.session_id || a.sid) !== (b.session_id || b.sid)) return;   /* a late renewal of a session that a passkey swap has already replaced: only the swap itself may change the session */
    ss.set('nex_sb_at', m.at); sessionWarn(false);
  }
});
/* keep a new token pair from the login service (sign-in, renewal, code check): the refresh token goes to localStorage only, the access token to this tab and the other Yatra tabs */
function ownStore(j, swap) {
  ytLs.set(YT_RT, j.refresh_token); ownRtSeen = j.refresh_token;
  ss.set('nex_sb_at', j.access_token);
  ownPost({ t: 'tok', at: j.access_token, swap: !!swap });   /* swap = a new session of the same person replaces the old one (ownSwap) */
}
const ownSleep = ms => new Promise(r => setTimeout(r, ms));
/* one tab at a time may spend the refresh token: navigator.locks where there is one, otherwise a short expiring mark in localStorage */
async function ownLocked(run) {
  try { if (typeof navigator !== 'undefined' && navigator.locks && navigator.locks.request) return await navigator.locks.request('nx-yatra-refresh', run); } catch (e) { if (e && e.name !== 'NotSupportedError') throw e; }
  const id = Math.random().toString(36).slice(2);
  for (let i = 0; i < 120; i++) {
    const v = ytLs.get(YT_LOCK), until = Number((v.split('|')[1]) || 0);
    if (!v || until < Date.now()) {
      ytLs.set(YT_LOCK, id + '|' + (Date.now() + 8000)); await ownSleep(25);
      if (ytLs.get(YT_LOCK).split('|')[0] === id) { try { return await run(); } finally { if (ytLs.get(YT_LOCK).split('|')[0] === id) ytLs.del(YT_LOCK); } }
    } else await ownSleep(50);
  }
  return run();   /* the mark never cleared: go ahead rather than hang */
}
/* Renew an own session. force = the database turned the token down, so renew even if it still looks alive. Resolves true, or false with hubWhy saying why
   ('signed_out': the login service no longer knows this session, 'failed': could not reach it, try later). */
/* Best effort: when this tab ends its own session, also end it at the login service so a copied refresh token stops working. An expired access token is renewed once first. Never throws, never waits for the caller. */
async function ownRevoke(at, rt) {
  try {
    if (!tokenAlive(at, 5000) && rt) {
      const r = await fetch(SB + '/auth/v1/token?grant_type=refresh_token', { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: rt }) });
      if (r.ok) { const j = await r.json(); at = j && j.access_token; }
    }
    if (at && tokenAlive(at, 0)) await fetch(SB + '/auth/v1/logout?scope=local', { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + at } });
  } catch (e) {}
}
/* Carry on with a NEW session of the same person (a passkey proof makes one). Under the same lock as a renewal, so another tab's renewal of the old token cannot write over the new one:
   the new tokens are kept like any renewal (the other Yatra tabs get the new access token), then the old session is ended at the login service. A token for a different person changes nothing and gives false. */
async function ownSwap(s) {
  return ownLocked(async () => {
    if (locked) return false;   /* this tab has already ended its session */
    const oldAt = ss.get('nex_sb_at'), oldRt = ytLs.get(YT_RT);
    if (oldAt && !ownSameStrict(oldAt, s.access_token)) return false;
    ownStore(s, true);
    ownRevoke(oldAt, oldRt);   /* not waited for: the swap is already done */
    return true;
  });
}
async function ownRefresh(force) {
  return ownLocked(async () => {
    if (ytLs.get(YT_RT) && ytLs.get(YT_RT) !== ownRtSeen) await ownSleep(80);   /* another tab renewed: its new token may be on its way to us */
    const cur = ss.get('nex_sb_at');
    if (!force && cur && tokenAlive(cur, 10 * 60 * 1000)) return true;
    const rt = ytLs.get(YT_RT);
    if (!rt) { hubWhy = 'signed_out'; return false; }
    let r, j = null;
    try {
      r = await fetch(SB + '/auth/v1/token?grant_type=refresh_token', { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: rt }) });
      try { j = await r.json(); } catch (e) {}
    } catch (e) { hubWhy = 'failed'; return false; }
    if (!r.ok || !j || !j.access_token || !j.refresh_token) {
      if (ytLs.get(YT_RT) !== rt) { hubWhy = 'failed'; return false; }   /* another tab got in first and its token is the good one */
      if (r.status === 400 || r.status === 401 || r.status === 403) { ytWipe(); hubWhy = 'signed_out'; } else hubWhy = 'failed';
      return false;
    }
    if (!ownSameUser(cur, j.access_token)) { ytLs.set(YT_RT, j.refresh_token); ownRtSeen = j.refresh_token; ownPost({ t: 'tok', at: j.access_token }); hubWhy = 'taken'; return false; }   /* someone else signed in on this browser: keep their new token for them, end this tab */
    ownStore(j); hubWhy = '';
    return true;
  });
}
let refreshing = null;
async function refreshToken(force) {
  if (locked) return false;
  if (!refreshing) {
    refreshing = (async () => {
      try {
        if (!ownMode()) { hubWhy = 'signed_out'; return false; }   /* no own session in this tab: nothing to renew */
        const ok = await ownRefresh(force); if (ok) sessionWarn(false); return ok;
      } catch (e) { hubWhy = 'failed'; return false; } finally { setTimeout(() => { refreshing = null; }, 0); }
    })();
  }
  return refreshing;
}
/* A banner while the sign-in is about to run out and could not be renewed. */
function sessionWarn(on, mins) {
  let el = document.getElementById('sessWarn');
  if (!on) { if (el) el.remove(); return; }
  if (!el) {
    el = document.createElement('div'); el.id = 'sessWarn'; el.setAttribute('role', 'alert');
    el.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:99990;padding:9px 16px;text-align:center;font-size:13px;font-weight:700;background:#3a2410;color:#fdba74;border-bottom:1px solid #f59e0b';
    document.body.appendChild(el);
  }
  el.textContent = 'Your Yatra sign-in ends in about ' + Math.max(1, mins) + ' minute' + (mins === 1 ? '' : 's') + '. Yatra could not renew it. Finish what you are saving, then sign in again.';
}
/* checked every minute: top up the token early, warn if it can't be topped up */
async function keepToken() {
  if (locked) return;
  const t = ss.get('nex_sb_at'); if (!t) return;
  if (tokenAlive(t, 10 * 60 * 1000)) { sessionWarn(false); return; }
  const ok = await refreshToken();
  if (ok || locked) return;
  const c = tokenPayload(ss.get('nex_sb_at')), left = c && c.exp ? c.exp * 1000 - Date.now() : 0;
  if (left > 0 && left < 5 * 60 * 1000) sessionWarn(true, Math.ceil(left / 60000)); else if (left <= 0) endSession(hubWhy === 'signed_out' ? 'gone' : 'ran_out');
}
async function bearer() {
  let t = ss.get('nex_sb_at');
  if (!tokenAlive(t, 60000)) { if (await refreshToken()) t = ss.get('nex_sb_at'); }
  if (!tokenAlive(t, 0)) { endSession(hubWhy === 'signed_out' ? 'gone' : 'ran_out'); throw new Error('session'); }
  return t;
}
/* Ending a session wipes the tokens and everything on screen, so a walk-away or shared computer shows no student data. */
/* The idle lock is idleguard.js (72 hours with no activity in any Nexus or app tab, with a 30-second warning). MAX_SESSION_MS (12 hours since sign-in) is the cap that ends a Yatra session first. */
const MAX_SESSION_MS = 12 * 60 * 60 * 1000;
/* an own session older than the cap (or half written) is dropped as the page loads, before anything can renew it */
if (ytLs.get(YT_RT) || ytLs.get(YT_T0)) { const t0 = Number(ytLs.get(YT_T0)) || 0; if (!ytLs.get(YT_RT) || !t0 || Date.now() - t0 > MAX_SESSION_MS) { const oldRt = ytLs.get(YT_RT); ytWipe(); if (oldRt) ownRevoke(null, oldRt); } }   /* also end it at the sign-in service, so a copied token stops working */
let locked = false;
/* quiet = this tab was told by another Yatra tab, so it does not tell the others again */
function endSession(why, quiet) {
  if (locked) return; locked = true;
  const own = ownMode();   /* read before the keys are wiped */
  const taken = own && hubWhy === 'taken';   /* another person signed in on this browser: this tab ends but leaves their sign-in alone */
  if (taken) { why = 'gone'; quiet = true; }
  const keep = own && why === 'ran_out';   /* could not renew (offline, a 5xx): the lock screen hides everything, but the stored sign-in stays so "Sign in" resumes when the connection is back; the 12 hour cap still clears it */
  const revokeAt = own && !quiet && !keep && why !== 'gone' ? ss.get('nex_sb_at') : '', revokeRt = revokeAt ? ytLs.get(YT_RT) : '';   /* for ownRevoke below */
  if (typeof lockClear === 'function') lockClear();   /* the opening-hours lock screen gives way to this one */
  ['nex_sb_at', 'nex_sb_rt', 'ngate_nex', 'nex_user', 'nex_is_admin', 'nex_is_hub', 'nex_t0', 'nex_mode'].forEach(k => { try { sessionStorage.removeItem(k); } catch (e) {} });
  if (own && !quiet && !keep) { ytWipe(); ownPost({ t: 'out' }); if (revokeAt) ownRevoke(revokeAt, revokeRt); }   /* quiet = another tab already ended it and wiped: do not wipe a newer sign-in */
  if (typeof petStop === 'function') petStop();   /* a pet out playing goes at once (pl-pipplay.js) */
  const v = $('#view'); if (v) v.innerHTML = '';
  const m = $('#modalRoot'); if (m) m.innerHTML = '';
  const d = $('#drawerRoot'); if (d) d.innerHTML = '';
  const mf = $('#mfa'); if (mf) { mf.hidden = true; const mc = $('#mfaCard'); if (mc) mc.innerHTML = ''; }
  const a = $('#app'); if (a) a.hidden = true;
  const msg = $('#lockMsg'), head = $('#lockHead'), go = $('#lockGo');
  const M = {
    idle: ['Yatra locked', 'You were signed out after 12 hours with no activity, so Yatra hid student details. Sign in again to carry on.'],
    gone: ['Your session ended', 'Your Yatra sign-in has ended, so Yatra closed and hid student details. Sign in again to carry on.'],
    old: ['Your session ended', 'For safety Yatra closes after 12 hours. Sign in again to carry on.'],
    ran_out: ['Your session ended', 'Yatra could not renew your sign-in, so it closed. Check your internet connection, then sign in again.'],
    out: ['You signed out', 'You signed out of Yatra in another tab. Sign in again to carry on.']
  };
  const mm = M[why] || ['Your session ended', 'Your sign-in has run out. Sign in again to carry on.'];
  if (head) head.textContent = mm[0];
  if (msg) msg.textContent = mm[1];
  if (go) { go.textContent = 'Sign in'; go.setAttribute('href', '#'); go.dataset.own = '1'; }   /* the button opens the sign-in card (pl-signin.js) */
  sessionWarn(false);
  const l = $('#lock'); if (l) { l.hidden = false; if (go) setTimeout(() => { try { go.focus(); } catch (e) {} }, 30); }   /* the button is the one next step: keyboard and screen reader users land on it */
}
function watchSession() {
  const check = () => {
    if (locked) return;
    const t0 = Number(ss.get('nex_t0')) || 0;
    if (t0 && Date.now() - t0 > MAX_SESSION_MS) endSession('old');   /* the 12 hour cap holds in both modes */
  };
  setInterval(check, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
}
function offlineError() { const e = new Error("Can't reach the server. Check your internet connection and try again."); e.offline = true; return e; }
/* view-only lock (24 Nov 2026): while the database switch nex_config.view_only is on, staff who are not admins can look but not change anything.
   The database refuses the changes too; this check just stops them early with a clear message. These few paths stay open: reads sent as POST, view logging, and a person's own profile and quiz results. */
const VIEW_ONLY_MSG = 'Yatra is view-only. You can look around, but changes are switched off.';
const VO_OPEN = /^(rpc\/(nex_can_act|nex_view_allowed|nex_get_details|nex_placement_min_paid|nex_mfa_[a-z_]+|nex_second_step_ok)|nex_view_log|nex_live_ping|staff_credentials|staff_avatars|training_quiz_results|custom_quiz_results)(\?|$)/;
async function api(path, opt) {
  opt = opt || {};
  if (typeof HRS !== 'undefined' && HRS.locked && !HRS_OPEN.test(path)) throw hrsRefusal();   /* the opening-hours lock screen is up (pl-lock.js): only its own few calls go through */
  if (ME.viewOnly && opt.method && !/^(GET|HEAD)$/.test(opt.method) && !VO_OPEN.test(path)) throw new Error(VIEW_ONLY_MSG);
  if (opt.method && !/^(GET|HEAD)$/.test(opt.method) && PLC_WRITE.test(path) && !canPlc()) throw new Error('Only the Placement team and admins can change placements. Nothing was changed.');
  const lvR = !opt.compare && typeof lvSaw === 'function' ? lvSaw(path, opt) : null;   /* live updates compare what this page read (pl-live.js) */
  if (lvR) { const had = lvTake(path, opt); if (had) { lvNote(lvR, path, opt, had); return had; } }
  const doFetch = async () => fetch(SB + '/rest/v1/' + path, {
    method: opt.method || 'GET', signal: opt.signal,   /* signal: lets the caller stop the request */
    headers: Object.assign({ apikey: KEY, Authorization: 'Bearer ' + await bearer(), 'Content-Type': 'application/json' }, opt.headers || {}),
    body: opt.body == null ? undefined : JSON.stringify(opt.body)
  });
  let r;
  if (opt.method && opt.method !== 'GET' && !opt.compare && typeof lvWrote === 'function') lvWrote();   /* live updates: skip the echo of my own save */
  if (/^rpc\//.test(path) && !opt.compare) undoBad();   /* a server procedure can do anything (send an email, queue a job), so a toast after one never offers Undo */
  try { r = await doFetch(); } catch (e) { if (e && e.message === 'session') throw e; if (lvR) lvR.full = true; throw offlineError(); }
  if (r.status === 401) { if (await refreshToken(true)) r = await doFetch(); else { endSession(); throw new Error('session'); } }
  if (!r.ok) {
    if (lvR && !/^40[04]$/.test(r.status)) lvR.full = true;   /* part of the page may be missing: the next live update draws it again (400 and 404 only say a column or table is not there yet) */
    let m = '', code = ''; try { const j = await r.json(); m = j.message || j.hint || j.details || ''; code = String(j.code || ''); } catch (e) {}
    const linkRefused = /who this is linked to|can change Class needed/.test(m);   /* the link guard (contact-single-source.sql) and the Class needed guard (class-needed.sql) say why themselves: keep their words */
    if (!linkRefused && (r.status === 403 || code === '42501' || /Yatra is closed|row-level security|permission denied/i.test(m)) && typeof lockSuspect === 'function' && lockSuspect()) m = HRS_TEXT.maybeLocked;   /* it may be the opening-hours lock (pl-lock.js): check now */
    else if (/row-level security|permission denied/i.test(m)) m = "You don't have permission to do that.";
    else if (r.status >= 500) m = 'Yatra hit a problem saving or loading that. Try again in a moment.';
    if (r.status === 400 && /voided_at/.test(m) && (PAYM.col || PAYM.ok)) payVoidReset();   /* we thought the column was there and it is gone (the SQL was rolled back): stop asking for it */
    const err = new Error(m || ('Request failed (' + r.status + ')')); err.status = r.status; throw err;
  }
  if (lvR) lvNote(lvR, path, opt, r);
  return r;
}
/* call a Yatra edge function as the signed-in person; failures keep the function's own message and code.
   opt.read: it only answers and changes nothing (Pip's typed questions), so a view-only account may use it and an Undo on screen stays */
async function fn(name, body, opt) {
  const read = !!(opt && opt.read);
  if (typeof HRS !== 'undefined' && HRS.locked) throw hrsRefusal();   /* opening-hours lock screen is up */
  if (ME.viewOnly && !read && !(body && (body.preview || body.quota))) throw new Error(VIEW_ONLY_MSG);
  if (!read && typeof lvSaw === 'function') lvSaw('edge/' + name, { method: 'POST' });
  if (!read) undoBad();   /* an edge function sends emails and the like: that cannot be undone */
  const doFetch = async () => fetch(SB + '/functions/v1/' + name, { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + await bearer(), 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  let r;
  try { r = await doFetch(); } catch (e) { if (e && e.message === 'session') throw e; throw offlineError(); }
  if (r.status === 401 && await refreshToken(true)) r = await doFetch();
  let j = null; try { j = await r.json(); } catch (e) {}
  if (!r.ok) { let msg = (j && (j.message || j.error)) || 'Request failed (' + r.status + ')'; if (/nex_placements_one_per_batch/.test(msg)) msg = 'This student already has a placement in this batch (week). Open their other placement to change or withdraw it first.'; const err = new Error(msg); err.status = r.status; err.code = j && j.error; throw err; }
  return j;
}
async function sel(table, q) { const r = await api(table + (q ? '?' + q : '')); return r.json(); }
async function selPage(table, q, from, to) {
  const r = await api(table + (q ? '?' + q : ''), { headers: { Range: from + '-' + to, 'Range-Unit': 'items', Prefer: 'count=exact' } });
  const cr = r.headers.get('Content-Range') || '';
  const total = parseInt(cr.split('/')[1], 10);
  return { rows: await r.json(), total: isNaN(total) ? null : total };
}
async function count(table, q, col) {
  const r = await api(table + '?select=' + (col || 'id') + (q ? '&' + q : ''), { method: 'HEAD', headers: { Prefer: 'count=exact', Range: '0-0', 'Range-Unit': 'items' } });
  const cr = r.headers.get('Content-Range') || '';
  const n = parseInt(cr.split('/')[1], 10);
  return isNaN(n) ? 0 : n;
}
/* a person is a student once they have paid $200 or more in total; before that they are a lead */
const STUDENT_MIN = 200;
function kindOf(sp) { if (Array.isArray(sp)) sp = sp[0]; return sp && Number(sp.paid_total) >= STUDENT_MIN ? 'student' : 'lead'; }
/* Follow-ups per enrolment (scripts/sql/followup-per-enrolment.sql). Until it has been run FE.ready stays false: Leads is everyone under $200, newest first contact first, as before.
   After it, Leads is nex_student_paid.on_leads: under $200, or back for another course with a follow-up still open (a "Returning" lead, who is on Students too).
   Same probe pattern as ctReady() below: a "not there" answer is asked again after 5 minutes; other failures straight away. */
const FE = { ready: false, p: null, at: 0 };
/* class visitors and pay_for: the same probe pattern as feReady */
function vsReady() {
  if (VS.ready) return Promise.resolve(true);
  if (VS.p && Date.now() - VS.at < 5 * 60000) return VS.p;
  VS.at = Date.now();
  return (VS.p = Promise.all([sel('nex_students', 'select=class_visitor,visitor_until&limit=1'), sel('nex_payments', 'select=pay_for,booking_id&limit=1')])
    .then(() => (VS.ready = true), e => { if (!e || e.status !== 400) VS.p = null; return false; }));
}
/* everything that needs to know who is a lead asks this one, so it answers after both */
function feReady() { return Promise.all([feProbe(), vsReady()]).then(r => r[0]); }
function feProbe() {
  if (FE.ready) return Promise.resolve(true);
  if (FE.p && Date.now() - FE.at < 5 * 60000) return FE.p;
  FE.at = Date.now();
  return (FE.p = Promise.all([sel('nex_students', 'select=lead_on,lead_top_at&limit=1'), sel('nex_student_paid', 'select=on_leads&limit=1')])
    .then(() => (FE.ready = true), e => { if (!e || e.status !== 400) FE.p = null; return false; }));
}
/* the filter for the Leads or the Students list, on a nex_students query that embeds nex_student_paid!inner (callers await feReady() first) */
const kindQ = kind => '&nex_student_paid.' + (kind === 'lead' ? (FE.ready ? 'on_leads=is.true' : 'paid_total=lt.' + STUDENT_MIN) + (VS.ready ? '&class_visitor=is.false' : '') : 'paid_total=gte.' + STUDENT_MIN);
async function countKind(kind) {
  if (kind === 'lead') await feReady();
  const r = await api('nex_students?select=id,nex_student_paid!inner(paid_total)&deleted_at=is.null' + kindQ(kind), { method: 'HEAD', headers: { Prefer: 'count=exact', Range: '0-0', 'Range-Unit': 'items' } });
  const n = parseInt((r.headers.get('Content-Range') || '').split('/')[1], 10);
  return isNaN(n) ? 0 : n;
}
async function selAll(table, q) {
  let out = [], from = 0; const step = 1000;
  for (;;) {
    const r = await api(table + (q ? '?' + q : ''), { headers: { Range: from + '-' + (from + step - 1), 'Range-Unit': 'items' } });
    const rows = await r.json(); out = out.concat(rows);
    if (rows.length < step) break;
    from += step;
  }
  return out;
}
async function ins(table, row, noReturn) {
  const r = await api(table, { method: 'POST', body: row, headers: { Prefer: noReturn ? 'return=minimal' : 'return=representation' } });
  if (noReturn) { if (row && !Array.isArray(row) && row.id) undoNote({ t: 'ins', table, id: row.id }); else undoBad(); return null; }
  const j = await r.json(); if (Array.isArray(j) && j.length && j.every(x => x && x.id)) j.forEach(x => undoNote({ t: 'ins', table, id: x.id })); else undoBad();
  return Array.isArray(j) ? j[0] : j;
}
/* several new rows in one request (all or none); answers every row */
async function insAll(table, rows) {
  const j = await (await api(table, { method: 'POST', body: rows, headers: { Prefer: 'return=representation' } })).json();
  if (Array.isArray(j) && j.length && j.every(x => x && x.id)) j.forEach(x => undoNote({ t: 'ins', table, id: x.id })); else undoBad();
  return j;
}
async function upd(table, match, patch) { return (await updAll(table, match, patch))[0]; }
/* the same change, answering every row the database changed: RLS can let fewer through than were asked for (a bulk change counts them) */
async function updAll(table, match, patch) {
  const before = await undoSnap(table, match, patch);   /* the old values, so the change can be put back */
  const r = await api(table + '?' + match, { method: 'PATCH', body: patch, headers: { Prefer: 'return=representation' } });
  const j = await r.json();
  if (!j.length) throw new Error('Yatra did not change anything. You may not have permission.');
  if (before) undoNote({ t: 'upd', table, rows: before.filter(o => j.some(n => n.id === o.id)) }); else undoBad();
  return j;
}
async function del(table, match) {
  const r = await api(table + '?' + match, { method: 'DELETE', headers: { Prefer: 'return=representation' } });
  const j = await r.json();
  if (!j.length) throw new Error('Yatra did not delete anything. It may already be gone, or only admins can delete it.');
  undoNote({ t: 'del', table, rows: j });
}
/* ---------- Undo: every change a person makes is remembered for a few seconds so its toast can offer Undo ----------
   upd, ins and del note what they did and how to put it back. A new click, change or submit starts a clean list. A server procedure or an
   edge function (emails, queued jobs) marks the action as not undoable, so a toast after one never offers Undo. */
const UNDO = { ops: [], bad: false, at: 0, mute: 0 };
function undoFresh() { UNDO.ops = []; UNDO.bad = false; UNDO.at = 0; }
function undoNote(op) { if (UNDO.mute) return; UNDO.ops.push(op); UNDO.at = Date.now(); }
function undoBad() { if (UNDO.mute) return; UNDO.bad = true; UNDO.at = Date.now(); }
async function undoSnap(table, match, patch) {
  if (UNDO.mute) return null;
  try {
    const rows = await sel(table, match + '&select=' + ['id'].concat(Object.keys(patch)).join(',') + '&limit=201');
    return rows.length && rows.length <= 200 && rows.every(r => r.id) ? rows : null;
  } catch (e) { return null; }
}
/* the Undo for the changes noted since the last click, or null when there is nothing safe to put back */
function undoTake() {
  const ops = UNDO.ops, ok = ops.length && !UNDO.bad && Date.now() - UNDO.at < 6000 && ops.length <= 40;
  undoFresh();
  if (!ok) return null;
  return async () => {
    let missed = 0;
    UNDO.mute++;
    try {
      for (const op of ops.slice().reverse()) {
        const hit = async r => { const j = await r.json(); if (!j.length) missed++; };
        if (op.t === 'upd') for (const o of op.rows) { const { id, ...old } = o; await hit(await api(op.table + '?id=eq.' + id, { method: 'PATCH', body: old, headers: { Prefer: 'return=representation' } })); }
        else if (op.t === 'ins') await hit(await api(op.table + '?id=eq.' + op.id, { method: 'DELETE', headers: { Prefer: 'return=representation' } }));
        else if (op.t === 'del') await api(op.table, { method: 'POST', body: op.rows, headers: { Prefer: 'return=minimal' } });
      }
    } finally { UNDO.mute--; }
    if (missed) { if (typeof render === 'function') render(); throw new Error(missed === ops.length ? "Yatra could not undo that. You may not have permission." : 'Yatra could not undo all of that. You may not have permission for the rest.'); }
    if (typeof render === 'function') render();
  };
}
['click', 'change', 'submit'].forEach(ev => document.addEventListener(ev, () => { if (!UNDO.mute) undoFresh(); }, true));
function inList(ids) { return '(' + ids.map(i => '"' + String(i).replace(/"/g, '') + '"').join(',') + ')'; }
/* the parts of an or=(...) filter that find a person by what was typed: the whole text in first name, last name or email, and, when several words
   were typed, every word somewhere in first name, last name or email (so "Aabiskar Thapa Magar" finds first name "Aabiskar Thapa" + last name "Magar") */
function personSearchParts(q, digits) {
  const mails = t => 'email.ilike.*' + t + '*' + (CT.ready ? ',email2.ilike.*' + t + '*' : '');   /* callers await ctReady() first */
  const toks = String(q || '').split(/\s+/).filter(Boolean), one = t => 'or(first_name.ilike.*' + t + '*,last_name.ilike.*' + t + '*,' + mails(t) + ')';
  const parts = ['first_name.ilike.*' + q + '*', 'last_name.ilike.*' + q + '*', mails(q)];
  if (toks.length > 1) parts.push('and(' + toks.map(one).join(',') + ')');
  if (digits && digits.length >= 4) parts.push('phone.ilike.*' + digits + '*');
  return parts;
}
/* strip what would break a search: , ( ) * % \ : " for the filter itself, and & # + = ? ; which would cut or change the web address the search travels in (a payer name like "A & B" used to give "failed to parse logic tree") */
function safeQ(q) { return String(q || '').replace(/[,()*%\\:"&#+=?;]/g, ' ').replace(/\s+/g, ' ').trim(); }

/* ---------- contact details: the student record is the one source ----------
   A booking, logbook receipt or call linked to a record (student_id) is shown, searched, exported, checked for duplicates and emailed with the record's
   CURRENT details. The entry's own columns stay as they were typed ("as entered") and are used, field by field, when the record has nothing there, is
   archived or cannot be read. A new linked entry does store a snapshot of the record's values as they were when it was made (the form is filled from
   the record), and that snapshot is the fallback. Later changes to the record are never copied into the entry. An entry with no student_id behaves as
   it always did. */
/* The second email, the "use second email" choice and "calling for someone else" need scripts/sql/contact-single-source.sql. Until it has been run,
   nothing asks for those columns and their controls stay hidden. A "not there" answer is asked again after 5 minutes; other failures straight away. */
const CT = { ready: false, p: null, at: 0 };
function ctReady() {
  if (CT.ready) return Promise.resolve(true);
  if (CT.p && Date.now() - CT.at < 5 * 60000) return CT.p;
  CT.at = Date.now();
  return (CT.p = Promise.all([sel('nex_students', 'select=email2&limit=1'), sel('nex_class_bookings', 'select=use_email2&limit=1'), sel('call_log', 'select=for_other&limit=1')])
    .then(() => (CT.ready = true), e => { if (!e || e.status !== 400) CT.p = null; return false; }));
}
/* ---------- Placement status, Full course / Class only ----------
   Placement status (nex_enrolments.placement_status: Yes, No, Not decided, Done) lives on the enrolment;
   Full course / Class only lives on the person (nex_students.course_type). The Yes / No plc_status of PR #274 was replaced by placement_status and is not created any more.
   They need scripts/sql/placement-status-enrolment.sql (course type) and scripts/sql/placement-status-enrolment-move.sql (placement_status).
   Until they have been run nothing asks for them, their controls stay hidden and there is no placement prompt, so the app works either way.
   Same pattern as ctReady(): a "not there" answer is asked again after 5 minutes; other failures straight away. */
/* Two flags, asked together. PS.plc: nex_enrolments.placement_status exists (placement-status-enrolment-move.sql). PS.ready: nex_students.course_type exists (placement-status-enrolment.sql).
   The Placement status control needs only PS.plc; Course type and the placement email prompt need PS.ready (the prompt needs both). */
const PS = { ready: false, plc: false, p: null, at: 0 };
function psReady() {
  if (PS.ready && PS.plc) return Promise.resolve(true);
  if (PS.p && Date.now() - PS.at < 5 * 60000) return PS.p;
  PS.at = Date.now();
  const probe = (set, ...qs) => Promise.all(qs).then(() => { set(); return true; }, e => { if (!e || e.status !== 400) throw e; return false; });   /* a 400 = the column is not there; anything else is asked again at once */
  return (PS.p = Promise.all([
    probe(() => { PS.plc = true; }, sel('nex_enrolments', 'select=placement_status&limit=1')),
    probe(() => { PS.ready = true; }, sel('nex_students', 'select=id,course_type&limit=1'))
  ]).then(() => PS.ready, () => { PS.p = null; return PS.ready; }));
}
/* Placement status: four values, fixed in code (the words are not read from the Admin list). The stored keys are the old ones, so no data was rewritten:
   Not decided = plc_nyc, Yes = plc_interested, No = confirmed_no_plc, Done = plc_done. A blank status is shown as Not decided and stays blank in the database. Order = dropdown order. */
const PLC_STATUS = [{ key: 'plc_nyc', label: 'Not decided' }, { key: 'plc_interested', label: 'Yes' }, { key: 'confirmed_no_plc', label: 'No' }, { key: 'plc_done', label: 'Done' }];
/* The values that switch placement documents off (the same rule as the database function nex_plc_off): Not decided and No. Yes and Done bring them back; a blank status does not switch them off. */
const PLC_OFF = ['plc_nyc', 'confirmed_no_plc'];
const plcOff = k => PLC_OFF.includes(k || '');
/* Placement status in the Yes / No words the placement email rule (psPlacementState) uses: Yes = yes; Not decided, No and Done = no (a student who has done placement, does not want it or has not
   decided is never prompted for the email, in Sydney or outside); blank = unknown (''). */
function psPlcOf(k) { return k === 'plc_interested' ? 'yes' : (k === 'plc_nyc' || k === 'plc_done' || k === 'confirmed_no_plc') ? 'no' : ''; }
const PS_COURSE = [{ id: 'full', label: 'Full course' }, { id: 'class_only', label: 'Class only' }];
/* ---------- Care work documents ----------
   On the aged care list (doc group 'care') the reference letter and payslips are needed only from a student who has worked in aged care or disability care.
   nex_doc_types.only_if = 'care_work' marks those documents; nex_enrolments.care_work holds the answer: null = not asked yet, true = yes, false = no.
   Both need scripts/sql/care-work-docs.sql. Until it has been run CW.ready stays false, nothing asks the question and every document counts as before.
   Same probe pattern as psReady(): a 400 (the column is not there) is asked again after 5 minutes; other failures at once. */
const CW = { ready: false, p: null, at: 0 };
function cwReady() {
  if (CW.ready) return Promise.resolve(true);
  if (CW.p && Date.now() - CW.at < 5 * 60000) return CW.p;
  CW.at = Date.now();
  return (CW.p = Promise.all([sel('nex_enrolments', 'select=care_work&limit=1'), sel('nex_doc_types', 'select=only_if&limit=1')])
    .then(() => { CW.ready = true; return true; }, e => { if (!e || e.status !== 400) CW.p = null; return false; }));
}
/* the three answers, in the order they show. key '' = not asked yet (null in the database) */
const CARE_WORK = [{ key: '', label: 'Not asked yet' }, { key: 'yes', label: 'Yes' }, { key: 'no', label: 'No' }];
const cwKey = v => v === true ? 'yes' : v === false ? 'no' : '';
const cwVal = k => k === 'yes' ? true : k === 'no' ? false : null;
/* Pure. Is document type t needed on enrolment e? 'need' = needed (counts as missing until ticked); 'maybe' = only if they have worked in care and nobody has asked yet
   (shown, never counted as missing); 'off' = not needed (they said No: not shown). A type with no only_if is always 'need'. */
function docNeed(t, e) {
  if (t && t.only_if === 'optional') return 'maybe';   /* only if they have it: shown, never missing, never holds up Documents completed */
  if (!t || t.only_if !== 'care_work' || !CW.ready) return 'need';
  const v = e ? e.care_work : null;
  return v === true ? 'need' : v === false ? 'off' : 'maybe';
}
/* the care work document types of a doc group (empty when the SQL has not been run, or the group has none) */
const careWorkDocs = group => CW.ready && group ? (REF.docTypes || []).filter(t => t.group_key === group && t.only_if === 'care_work') : [];
/* ---------- Document states ----------
   A document on an enrolment is Missing, Received (a row in nex_enrolment_docs) or Problem (a row in nex_doc_problems, with a note; counts as not received).
   Needs scripts/sql/document-states.sql. Until it has been run DS.ready stays false and the lists show tick boxes, as before. Same probe pattern as cwReady(). */
const DS = { ready: false, p: null, at: 0 };
function dsReady() {
  if (DS.ready) return Promise.resolve(true);
  if (DS.p && Date.now() - DS.at < 5 * 60000) return DS.p;
  DS.at = Date.now();
  return (DS.p = sel('nex_doc_problems', 'select=id&limit=1').then(() => { DS.ready = true; return true; }, e => { if (!e || (e.status !== 404 && e.status !== 400)) DS.p = null; return false; }));
}
/* the function that saves a state is not there (the SQL was undone): back to tick boxes, and ask again in 5 minutes */
function dsOff() { DS.ready = false; DS.p = Promise.resolve(false); DS.at = Date.now(); }
const DOC_STATES = [{ key: 'missing', label: 'Missing' }, { key: 'received', label: 'Received' }, { key: 'problem', label: 'Problem' }];
const DOC_REASONS = ['Blurry', 'Expired', 'Wrong name', 'Wrong document', 'Page missing'];   /* quick picks that fill the note */
/* the record embed for a query on bookings or receipts (await ctReady() first) */
const ctCols = () => 'nex_students(id,first_name,last_name,email,phone,phone2,deleted_at' + (CT.ready ? ',email2' : '') + ')';
const ctTxt = v => String(v == null ? '' : v).trim();
const ctLow = v => ctTxt(v).replace(/\s+/g, ' ').toLowerCase();
/* the linked record, or null when there is none to follow: unlinked, unreadable or archived */
function ctRec(x) { let r = x && x.nex_students; if (Array.isArray(r)) r = r[0]; return r && !r.deleted_at ? r : null; }
const ctName = r => r ? [r.first_name, r.last_name].map(ctTxt).filter(Boolean).join(' ') : '';
/* the record email a booking uses: the second one when the booking says so (and there is one), else the main one */
const ctRecEmail = (r, use2) => r ? ctTxt((use2 && ctTxt(r.email2)) || r.email) : '';
/* overlay the current details on a booking row that carries ctCols(); what was typed is kept in .entered. Safe to call twice. */
function ctApplyBooking(b) {
  const r = ctRec(b), e = b.entered || { name: b.name, phone: b.phone, email: b.email };
  b.entered = e;
  b.name = ctName(r) || e.name; b.phone = (r && ctTxt(r.phone)) || e.phone; b.email = ctRecEmail(r, b.use_email2) || e.email;
  return b;
}
/* the same for a logbook receipt (it always uses the main email) */
function ctApplyReceipt(x) {
  const r = ctRec(x), e = x.entered || { student_name: x.student_name, email: x.email };
  x.entered = e;
  x.student_name = ctName(r) || e.student_name; x.email = (r && ctTxt(r.email)) || e.email;
  return x;
}
/* every address a booking stands for now, for duplicate checks */
function ctEmails(b) { const r = ctRec(b); return Array.from(new Set([b.email, r && r.email, r && r.email2].map(ctLow).filter(Boolean))); }
/* search a booking by its current details and by what was typed. q is lower case; qd its digits. */
function ctBookingHit(b, q, qd) {
  const r = ctRec(b), e = b.entered || {};
  return [b.name, b.email, e.name, e.email, r && r.email, r && r.email2].some(v => ctLow(v).includes(q)) ||
    (qd.length >= 3 && [b.phone, e.phone].some(v => String(v || '').replace(/\D/g, '').includes(qd)));
}
