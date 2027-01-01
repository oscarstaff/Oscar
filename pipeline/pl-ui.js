'use strict';
/* pl-ui.js · Yatra · reference lists, status pill, toast / modal / form kit, student picker, existing-person lookup.
   One of the Yatra files loaded by nex.html (list and order: PL_FILES in the loader). All of them share one global scope. */
/* ---------- reference data cache ---------- */
const REF = { status: {}, quals: [], agents: [], staff: [], loaded: false };
async function loadRef(force) {
  if (REF.loaded && !force) return;
  const [st, q, a, s, dt, tr] = await Promise.all([
    sel('nex_status_options', 'select=*&order=context,position'),
    sel('nex_qualifications', 'select=*&order=position,name'),
    sel('nex_agents', 'select=*&order=name'),
    sel('staff_names', 'select=name&order=name').catch(() => []),
    sel('nex_doc_types', 'select=*&order=group_key,position').catch(() => []),
    sel('nex_trainers', 'select=*&order=name').catch(() => []),
    ctReady(),   /* so the forms know whether the second email exists */
    psReady()    /* ...and whether Placement status (on the enrolment) and Full course / Class only exist */
  ]);
  REF.status = {}; st.forEach(o => { (REF.status[o.context] = REF.status[o.context] || []).push(o); });
  REF.status.placement_queue = PLC_STATUS.map((o, i) => ({ id: 'plc' + i, context: 'placement_queue', key: o.key, label: o.label, active: true, position: i + 1, meaning: '', is_closed: false }));   /* Placement status: four fixed words (see PLC_STATUS), whatever the Admin list holds */
  REF.quals = q; REF.agents = a; REF.staff = s.map(x => x.name); REF.docTypes = dt.filter(t => t.active); REF.docNames = {}; dt.forEach(t => { REF.docNames[t.id] = t.name; });   /* docNames: every document ever on a list, so old history still says which one */ REF.trainers = tr; REF.loaded = true;
}
function opts(ctx, activeOnly) { return (REF.status[ctx] || []).filter(o => !activeOnly || o.active); }
function statusLabel(ctx, key) { const o = (REF.status[ctx] || []).find(x => x.key === key); if (o) return o.label; key = key || ''; return /^[a-z0-9]+(_[a-z0-9]+)+$/.test(key) ? key.replace(/_/g, ' ').replace(/^./, m => m.toUpperCase()) : key; }   /* a status that is no longer in the list still reads as words, never as a code */
function statusObj(ctx, key) { return (REF.status[ctx] || []).find(x => x.key === key || x.label === key); }
function qualName(id) { const q = REF.quals.find(x => x.id === id); return q ? q.name : ''; }
function qualShort(id) {
  const n = qualName(id); if (!n) return '';
  return n.replace(/^Certificate /, 'Cert ').replace(/ in /, ': ').replace(/\(Ageing\/Disability\)/, '').replace(/ with Medication/, ' + Med').trim();
}
/* who sent them, shown wherever a person is picked or listed, before their page is opened */
const agentTag = id => { const n = agentName(id); return id ? ' <span class="nx-tag agent" title="Came through an agent">Agent' + (n ? ': ' + esc(n) : '') + '</span>' : ''; };
function agentName(id) { const a = REF.agents.find(x => x.id === id); return a ? a.name : ''; }

/* ---------- the Filters box ----------
   One pattern for every list: a Filters button opens a small box over the page (the list under it does not move), and the filters that are on stay in view as chips.
   fpBtn: the button. fpBox: the box. fpBind: ties the two, after every draw. A change is used straight away, so Done only closes. The box closes on Done, Escape or a press outside.
   It is a popover, so a card that clips what sticks out of it cannot cut it off; an older browser without popovers still gets it, placed the same way. */
const FP = { open: '' };
function fpBtn(id, box, n, hidden) { return '<button type="button" class="nx-btn sm nx-fpbtn" id="' + id + '" aria-haspopup="dialog" aria-expanded="false" aria-controls="' + box + '"' + (hidden ? ' hidden' : '') + '>' + ico('sliders') + '<span>' + fpLabel(n) + '</span></button>'; }
function fpLabel(n) { return 'Filters' + (n ? ' (' + n + ')' : ''); }
function fpBox(id, fields) { return '<div class="nx-fpop" id="' + id + '" popover="manual" role="dialog" aria-label="Filters"><div class="nx-fpop-g">' + fields + '</div><div class="nx-fpop-f"><button type="button" class="nx-btn quiet sm" data-fpclear>Clear filters</button><button type="button" class="nx-btn primary sm" data-fpdone>Done</button></div></div>'; }
/* the filters that are on: [[what a press takes off, words], ...] */
function fpChips(list) { return list.length ? list.map(([k, t]) => '<button type="button" class="nx-chip" data-clr="' + esc(k) + '" aria-label="' + esc('Remove the filter ' + t) + '">' + esc(t) + ' <span aria-hidden="true">×</span></button>').join('') + '<button type="button" class="nx-btn quiet sm" data-fpclear>Clear filters</button>' : ''; }
function fpPlace() {
  const p = FP.open && document.getElementById(FP.open), b = p && document.querySelector('[aria-controls="' + FP.open + '"]'); if (!p || !b) return;
  const z = bodyZoom(), r = b.getBoundingClientRect(), vw = document.body.getBoundingClientRect().right / z, vh = innerHeight / z, w = p.offsetWidth;   /* screen sizes divided by the page zoom (New look 85%) */
  const top = Math.min(r.bottom / z + 6, Math.max(8, vh - Math.min(p.scrollHeight + 2, vh - 16) - 8));
  p.style.left = Math.max(8, Math.min(r.left / z, vw - w - 8)) + 'px'; p.style.top = top + 'px'; p.style.maxHeight = (vh - top - 8) + 'px';
  const got = p.getBoundingClientRect(), dx = got.left / z - parseFloat(p.style.left), dy = got.top / z - top;   /* without popovers a card can be what `fixed` is measured from: take the difference off */
  if (!('showPopover' in p) && (Math.abs(dx) > 1 || Math.abs(dy) > 1)) { p.style.left = parseFloat(p.style.left) - dx + 'px'; p.style.top = top - dy + 'px'; }
}
function fpShow(id, on, focus) {
  const p = document.getElementById(id), b = document.querySelector('[aria-controls="' + id + '"]');
  FP.open = on && p ? id : '';
  if (p) { p.classList.toggle('is-on', !!on); try { if (on && !p.matches(':popover-open')) p.showPopover(); else if (!on && p.matches(':popover-open')) p.hidePopover(); } catch (e) {} }
  if (b) b.setAttribute('aria-expanded', String(!!on));
  if (on) { fpPlace(); const f = focus && p && p.querySelector('select,input'); if (f) f.focus({ preventScroll: true }); }
  else if (focus && b) b.focus({ preventScroll: true });
}
function fpBind(id, onClear) {
  const p = document.getElementById(id), b = document.querySelector('[aria-controls="' + id + '"]'); if (!b) return;
  b.onclick = () => fpShow(id, FP.open !== id, true);
  if (p) { p.querySelector('[data-fpdone]').onclick = () => fpShow(id, false, true); p.querySelector('[data-fpclear]').onclick = onClear; }
  if (FP.open === id) fpShow(id, !!p && !b.hidden);   /* drawn again while open: it stays open */
}
document.addEventListener('pointerdown', e => { if (FP.open && !(e.target.closest && e.target.closest('.nx-fpop,[aria-controls="' + FP.open + '"]'))) fpShow(FP.open, false); }, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && FP.open && !modalStack.length) { e.preventDefault(); e.stopPropagation(); fpShow(FP.open, false, true); } }, true);
document.addEventListener('focusin', e => { if (FP.open && e.target !== document.body && !e.target.closest('.nx-fpop,[aria-controls="' + FP.open + '"]')) fpShow(FP.open, false); });
window.addEventListener('hashchange', () => { if (FP.open && !document.getElementById(FP.open)) FP.open = ''; });
window.addEventListener('resize', fpPlace);
document.addEventListener('scroll', e => { if (FP.open && !(e.target.closest && e.target.closest('.nx-fpop'))) fpPlace(); }, true);

/* ---------- status pill ---------- */
const TONE = {
  enrolment: { docs_completed: 'info', processed: 'accent', placement: 'accent', certificate_issued: 'ok', hold: 'warn', issue: 'bad', not_interested: '', incomplete_docs: 'warn', evershine: 'info', blended: 'info' },
  placement_queue: { plc_interested: 'accent', plc_nyc: 'warn', plc_done: 'ok', confirmed_no_plc: '' },
  payment_queue: { instalment: 'info', done_plc: 'ok', confirmed_no_plc: 'ok', yes_plc: 'accent', yes_plc_less_payment: 'warn', less_payment: 'warn', no_docs: 'bad', not_found: 'bad', issues: 'bad', no_plc_issues: 'bad' },
  processing: { processed: 'ok', ready_to_process: 'accent', draft_made: 'bad', draft_not_made: 'warn' },
  placement: { replied_granted: 'ok', replied_refused: 'bad', request_sent: 'info', replied_additional_docs: 'warn', withdrawn: '' },
  placement_stage: { started: 'ok', completed: 'ok', denied: 'bad', not_accommodated: 'bad', rejected: 'bad', withdrawn: '', cancelled: 'bad' },
  booking: { attended: 'ok', no_show: 'bad', rescheduled: 'warn', booked: 'accent', info_only: 'info', cancelled: '' }
};
/* Class needed: the setting on each enrolment (nex_enrolments.class_needed). A missing value is Full class. */
const CLASS_NEED = [{ key: 'full', label: 'Full class' }, { key: 'fcpr_mh', label: 'First Aid, CPR and Manual Handling only' }, { key: 'none', label: 'No class needed' }];
/* Which courses have the class, a placement and a logbook (Sanny, 29 Dec 2026): Cert III and Cert IV in ageing and disability with the AIN course (document group care), and childcare, where staff choose. A First Aid or CPR course is a class with no placement.
   Every other course has neither, so Class needed, Placement status, Course type and the placement documents are not shown for it. 'both', 'class' or 'none'. No course yet counts as both: a new lead gets the AIN course.
   KEEP IN STEP with nex_course_takes (scripts/sql/class-placement-by-course.sql), which sets No class needed and placement No on the other courses. */
const TAKES_GROUPS = ['care', 'childcare'], TAKES_CLASS = ['FACPR', 'CPR-RENEW', 'FACPR-MH-RENEW'];
function courseTakes(qid) { const q = qid ? (REF.quals || []).find(x => x.id === qid) : null; return !q || TAKES_GROUPS.includes(q.doc_group) ? 'both' : TAKES_CLASS.includes(q.code) ? 'class' : 'none'; }
const plcStart = qid => (((REF.quals || []).find(x => x.id === qid) || {}).doc_group === 'childcare' ? 'plc_nyc' : 'plc_interested');   /* what a new enrolment starts on: childcare is Not decided, the rest Yes */
/* does this person have a course with a class? With no enrolment at all, yes: nothing has ruled it out */
const personTakes = enr => !(enr || []).length || enr.some(e => courseTakes(e.qualification_id) !== 'none');
function classNeedLabel(k) { const o = CLASS_NEED.find(x => x.key === (k || 'full')); return o ? o.label : 'Full class'; }
function pill(ctx, key) {
  if (!key) return '<span class="nx-muted">–</span>';
  const t = (TONE[ctx] || {})[key] || '';
  return '<span' + (ctx === 'enrolment' ? ' data-stk="' + esc(key) + '"' : '') + ' class="nx-pill ' + t + '"' + (ctx === 'processing' ? ' data-ps="' + esc(key) + '"' : '') + '>' + esc(statusLabel(ctx, key)) + '</span>';
}
/* Stages a person can be moved to by hand.
   Leads (paid under $200) can be at Checklist sent, Incomplete docs (some documents in; it sets itself at the first one, scripts/sql/incomplete-docs-leads.sql) or Docs completed, with Hold, Not interested (back on 29 Dec 2026) and Lost as ways out. Evershine is for students only.
   Placement (the database sets it when a placement gets a batch, trigger nex_placement_stage_sync, and puts it back when the last live one ends) is set by the system, so it is only listed
   while a record is already on it. Retired stages stay listed only on records that still have them. */
const STAGE_LEAD_OK = new Set(['checklist_sent', 'incomplete_docs', 'docs_completed', 'hold', 'not_interested', 'blended']);
const STAGE_AUTO = new Set(['placement']);
function stageOpts(isStudent, cur) {
  return opts('enrolment', false).filter(o => o.key === cur || (o.active && (isStudent ? !STAGE_AUTO.has(o.key) : STAGE_LEAD_OK.has(o.key))));
}
/* Checklist sent, Incomplete docs and Docs completed follow the ticks, whoever picks them (Sanny, 2 Jan 2027: nex_enrol_stage_rules, scripts/sql/status-follows-ticks.sql). What to say when the one saved is not the one picked; '' when it is. */
const STAGE_DOCS = ['checklist_sent', 'incomplete_docs', 'docs_completed'];
function stageSaid(want, got) {
  if (!want || !got || want === got || !STAGE_DOCS.includes(want)) return '';
  const l = statusLabel('enrolment', got);
  return got === 'incomplete_docs' ? (want === 'docs_completed' ? 'Some documents are not ticked yet, so the status is ' + l + '.' : 'Something has already come in, so the status is ' + l + '.') : got === 'docs_completed' ? 'Every document is ticked, so the status is ' + l + '.' : '';
}
/* for the list filters: everything that can be searched on, retired stages marked */
function stageFilterOpts(kind) {
  return opts('enrolment', false).filter(o => o.active ? (kind !== 'lead' || STAGE_LEAD_OK.has(o.key)) : kind !== 'lead').map(o => o.active ? o : Object.assign({}, o, { label: o.label + ' (old)' }));
}
function selectOpts(list, cur, blank) {
  return (blank != null ? '<option value="">' + esc(blank) + '</option>' : '') +
    list.map(o => { const v = typeof o === 'string' ? o : (o.key != null ? o.key : o.id); const l = typeof o === 'string' ? o : (o.label || o.name); return '<option value="' + esc(v) + '"' + (v === cur ? ' selected' : '') + '>' + esc(l) + '</option>'; }).join('');
}

/* ---------- toast + modal + form ---------- */
/* A toast is for good news only. An error is never a toast: toast(msg, true) is routed to showError(), which puts it inline in the open dialog
   or, when no dialog is open, in an error dialog. */
function toast(msg, bad, undo) {
  if (bad) { showError(msg); return; }
  if (undo === undefined) undo = undoTake();   /* the changes this action just made, if they can all be put back; false means never */
  else if (undo) undoFresh();
  if (undo === false) undo = null;
  const el = document.createElement('div'); el.className = 'toast' + (undo ? ' has-undo' : '');
  const tx = document.createElement('span'); tx.textContent = msg; el.appendChild(tx);
  const life = undo ? 8000 : 2600; let gone = false;
  const close = () => { if (gone) return; gone = true; el.classList.add('out'); setTimeout(() => el.remove(), 200); };
  if (undo) {
    /* a toast can carry an Undo: it stays a little longer, and the button puts the change back */
    const b = document.createElement('button'); b.type = 'button'; b.className = 'toast-undo'; b.textContent = 'Undo';
    b.onclick = async () => { b.disabled = true; try { await undo(); close(); toast('Undone'); } catch (e) { close(); showError(e.message || 'Could not undo that', e.title); } };
    el.appendChild(b);
  }
  $('#toasts').appendChild(el); setTimeout(close, life - 200); setTimeout(() => el.remove(), life);
}
let modalStack = [];
function openModal(opt) {
  const bg = document.createElement('div'); bg.className = 'modal-bg';
  bg.innerHTML = '<div class="modal ' + (opt.wide ? 'wide' : '') + '" role="dialog" aria-modal="true" aria-label="' + esc(opt.title) + '"><div class="modal-h"><h3>' + esc(opt.title) + '</h3><button class="nx-btn icon quiet" data-x aria-label="Close">' + ico('x') + '</button></div><div class="modal-b">' + opt.body + '</div>' + (opt.footer === false ? '' : '<div class="modal-f"></div>') + '</div>';
  $('#modalRoot').appendChild(bg);
  if (typeof petHush === 'function') petHush();   /* a pet over the helper button goes at once (pl-pipplay.js) */
  const opener = document.activeElement;
  const m = { el: bg, close() { if (m.gone) return; m.gone = true; modalStack = modalStack.filter(x => x !== m); if (!modalStack.length) { const a = $('#app'); if (a) a.inert = HRS.locked; }   /* stays frozen while the opening-hours lock screen is up */ bg.classList.add('is-closing'); setTimeout(() => bg.remove(), 140); if (opener && opener.isConnected && typeof opener.focus === 'function') { try { opener.focus({ preventScroll: true }); } catch (e) {} } if (opt.onClose) opt.onClose(); } };
  modalStack.push(m);
  { const a = $('#app'); if (a) a.inert = true; }
  /* closed by the person (Escape, the cross, Cancel, a press outside). opt.hold: not while a save is running, so a save that fails is never missed (after 12 seconds it can be closed, in case the connection hangs) */
  m.leave = () => { if (!(opt.hold && m.saving && Date.now() - m.saving < 12000)) m.close(); };
  bg.addEventListener('mousedown', e => { if (e.target === bg) m.leave(); });
  $('[data-x]', bg).onclick = () => m.leave();
  const f = $('.modal-f', bg);
  const fillButtons = list => {
    list.forEach(b => {
      const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'nx-btn ' + (b.primary ? 'primary ' : '') + (b.cls || ''); btn.textContent = b.label;   /* b.cls: an extra class, e.g. nx-danger for a destructive main button */
      btn.onclick = async () => {
        if (b.close) return m.leave();
        m.saving = Date.now(); btn.disabled = true; btn.classList.add('busy');
        try { const keep = await b.run(m); if (keep !== false) { if (typeof RENDER_P !== 'undefined') await Promise.race([RENDER_P, new Promise(res => setTimeout(res, 2500))]); m.close(); } } catch (e) { showErr(m, e); } finally { m.saving = 0; if (!m.gone) { btn.disabled = false; btn.classList.remove('busy'); } }   /* once the dialog has closed, leave the button off: the dialog fades for a moment and a second click must not save again */
      };
      f.appendChild(btn);
    });
  };
  if (f && opt.buttons) fillButtons(opt.buttons);
  /* m.swap({ title, body, buttons }): the next step of a two-step dialog, in the same card (no close and reopen). The height eases to the new size (pl-motion.js modalSwap); with no motion it just changes. */
  m.swap = next => {
    const change = () => {
      const h3 = $('.modal-h h3', bg); if (h3) h3.textContent = next.title;
      $('.modal', bg).setAttribute('aria-label', next.title);
      $('.modal-b', bg).innerHTML = next.body;
      if (f) { f.innerHTML = ''; fillButtons(next.buttons || []); }
      const i = $('input:not([type=hidden]):not([disabled]),select:not([disabled]),textarea:not([disabled]),.modal-b .nx-pick', bg); if (i && !next.noFocus) i.focus({ preventScroll: true });   /* next.noFocus: the step opens on its text (a phone's keyboard must not cover it); its onShow puts focus on the dialog */
      if (next.onShow) next.onShow(m);
    };
    if (typeof modalSwap === 'function') modalSwap(bg, change); else change();
  };
  setTimeout(() => { const i = $('input:not([type=hidden]):not([disabled]),select:not([disabled]),textarea:not([disabled])' + (opt.focusPick ? ',.nx-pick' : ''), bg); if (i && !opt.noFocus) i.focus(); }, 30);   /* a read-only (disabled) first field must not leave focus behind the dialog */
  return m;
}
function showErr(m, e) {
  const msg = e && e.message ? e.message : (typeof e === 'string' && e ? e : 'Something went wrong.');
  if (m.isError) return errorModal(msg);
  clearErr(m);
  const fld = e && (e.fieldEl || (e.field && $(e.field.charAt(0) === '#' ? e.field : '#f_' + e.field, m.el)));
  if (fld) {
    /* a problem with one field: the pop-up says it, and the field is marked with the same words, so it is still clear what to fix once the pop-up is closed */
    fld.setAttribute('aria-invalid', 'true');
    const b = document.createElement('div'); b.className = 'nx-ferr'; b.textContent = msg;
    fld.insertAdjacentElement('afterend', b);
    fld.addEventListener('input', () => clearErr(m), { once: true });
    return errorModal(msg, 'Check this first', () => { if (m.gone || !fld.isConnected) return; try { fld.focus({ preventScroll: true }); } catch (x) {} try { b.scrollIntoView({ block: 'nearest' }); } catch (x) {} });
  }
  return errorModal(msg, errSystem(e) ? '' : 'Check this first');
}
/* true when Yatra or the connection failed, false when the person has something to fix or answer */
const errSystem = e => !!(e && (e.status || e.code || e.offline || e instanceof TypeError || e instanceof ReferenceError));
function clearErr(m) {
  $$('.nx-err,.nx-ferr', m.el).forEach(x => x.remove());
  $$('[aria-invalid]', m.el).forEach(x => x.removeAttribute('aria-invalid'));
}
/* An error that belongs to one field: showErr() marks that field as well. key = the field's k in a form, or '#id' for any other field. */
function fieldError(key, msg) { const e = new Error(msg); e.field = key; return e; }
/* The one way to show an error: a pop-up, on top of the open dialog if there is one. */
function showError(e, title) {
  const msg = e && e.message ? e.message : (typeof e === 'string' && e ? e : 'Something went wrong.');
  const top = modalStack[modalStack.length - 1];
  if (top && !top.gone) { showErr(top, e && e.message ? e : new Error(msg)); return top; }
  return errorModal(msg, title || (e && typeof e === 'object' && e.field ? 'Check this first' : ''));
}
/* Every error is a pop-up, on top of whatever is open (Sanny, 30 Dec 2026: a red line in a form was easy to miss). What was typed stays in the form underneath. after: runs once it is closed */
function errorModal(msg, title, after) {
  const top = modalStack[modalStack.length - 1];
  if (top && top.isError && !top.gone) { const p = $('.nx-errmsg', top.el), h = $('.modal-h h3', top.el); if (p) p.textContent = msg; if (h) h.textContent = title || 'Something went wrong'; top.after = after; return top; }   /* never two on top of each other */
  const m = openModal({ title: title || 'Something went wrong', body: '<div class="nx-errpop"><span class="nx-errico">' + ico('warn') + '</span><p class="nx-errmsg" role="alert">' + esc(msg) + '</p></div>', noFocus: true, onClose: () => { if (m.after) m.after(); }, buttons: [{ label: 'OK', primary: true, close: true }] });
  m.after = after; m.el.classList.add('nx-errbg'); m.isError = true; setTimeout(() => { const ok = $('.modal-f .nx-btn', m.el); if (ok) ok.focus(); }, 30);
  return m;
}
document.addEventListener('keydown', e => {
  if (!modalStack.length) return;
  const top = modalStack[modalStack.length - 1];
  if (e.key === 'Escape') { top.leave ? top.leave() : top.close(); return; }
  if (e.key !== 'Tab') return;
  const f = [...top.el.querySelectorAll('a[href],button:not([disabled]),input:not([type=hidden]):not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')].filter(x => x.offsetParent !== null);
  if (!f.length) { e.preventDefault(); return; }
  const first = f[0], last = f[f.length - 1], at = document.activeElement;
  if (!top.el.contains(at)) { e.preventDefault(); first.focus(); }
  else if (e.shiftKey && at === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
});
function confirmBox(title, msg, okLabel, danger) {
  return new Promise(res => {
    let done = false;
    openModal({ title, body: '<p style="margin:0">' + esc(msg) + '</p>', noFocus: true, onClose() { if (!done) res(false); },
      buttons: [{ label: 'Cancel', close: true }, { label: okLabel || 'OK', primary: true, run: () => { done = true; res(true); } }] });
  });
}
/* ---------- role locks ----------
   A button the person's role does not allow is shown greyed with a small lock, not hidden, so they know it exists and who can use it.
   Role locks use aria-disabled (not disabled): a disabled button gets no tap, so a phone user could never learn why.
   `disabled` stays for state rules (already sent, class passed, and so on). Each handler still checks the role itself. */
const LOCK = { admin: 'Admins only', hub: 'Hub admins only', ownVerify: 'Someone else verifies a payment you added', ownCash: 'A different admin checks cash you added', pay: 'Processing and Accounts teams only', verify: 'Accounts team only', flag: 'Evershine team only',
  welcome: 'Enrolment and Follow-Up teams only', placement: 'Placement team only', classMail: 'Evershine team only', classNeed: 'View-only accounts cannot change this', lead: 'Team leads only', vo: VIEW_ONLY_MSG };
/* lockIf(ok, reason): '' when allowed, otherwise the attributes that lock a button. lockCls(ok): the matching class.
   lockIco(ok, name): the button's own icon (name, or none) when allowed, the lock icon when locked, so a lock is never shown by colour alone.
   An icon-only button keeps its own icon and says the reason in its aria-label instead (lockLabel). */
function lockIf(ok, reason) { return ok ? '' : ' aria-disabled="true" data-lock="' + esc(reason || LOCK.admin) + '"'; }
function lockCls(ok) { return ok ? '' : ' is-locked'; }
const lockSvg = () => ico('lock').replace('class="nx-ico"', 'class="nx-ico nx-lockico"');
function lockIco(ok, name) { return ok ? (name ? ico(name) : '') : lockSvg(); }
function lockLabel(ok, label, reason) { return esc(ok ? label : label + ' (' + (reason || LOCK.admin) + ')'); }
/* lock a button that is already on the page (the dialog footers built in code, and the view-only main actions) */
function lockEl(el, reason) {
  if (!el || el.getAttribute('aria-disabled') === 'true') return el;
  el.setAttribute('aria-disabled', 'true'); el.dataset.lock = reason; el.classList.add('is-locked');
  if (!el.textContent.trim()) { ['aria-label', 'title'].forEach(k => { const l = el.getAttribute(k); if (l) el.setAttribute(k, l + ' (' + reason + ')'); }); return el; }
  if (!el.querySelector('.nx-lockico')) { const own = el.firstElementChild; if (own && own.classList.contains('nx-ico')) own.remove(); el.insertAdjacentHTML('afterbegin', lockSvg()); }
  return el;
}
/* the page-head main actions (Add lead, Record payment, New class day, Add booking, Add document) carry data-w: while Yatra is view-only they are locked */
function lockViewOnly(root) { if (ME.viewOnly) $$('[data-w]', root).forEach(b => lockEl(b, LOCK.vo)); }
/* everything that changes a placement, for anyone outside the Placement team (canPlc): still shown, greyed, with the reason. The lists redraw themselves, so the page is watched and new rows are locked too.
   Left alone on purpose: data-lb (Logbook collected), Copy emails, the search boxes and the tabs. */
const PLC_BTN = ['#plAdd', '#btAdd', '#btAdd2', '#hdAdd', '#plBody [data-ed]', '#plBody [data-af]', '#plBody [data-ln]', '#plBody [data-mv]', '#plBody [data-rm]', '#plBody [data-off]', '#plBody [data-place]', '#plBody [data-hold]', '#plBody [data-note]',
  '#acAdd', '#acEdit', '#acDel', '[data-aadd]', '#acStu [data-ed]', '#acStu [data-wd]', '#acStu [data-rm]', '#acStu [data-cf]', '#ppSave', '#ppHold', '#ppHoldEdit', '#ppUnhold', '.leaflet-popup .nx-btn'].join(',');
const PLC_FIELDS = '#plBody select[data-st],[data-ashift],#ppForm input,#ppForm select,#ppForm textarea';
let plcWatch = null;
function lockPlacement(root) {
  if (canPlc()) { if (plcWatch) { plcWatch.disconnect(); plcWatch = null; } return; }
  const go = () => { $$(PLC_BTN, root).forEach(b => lockEl(b, LOCK.placement)); $$(PLC_FIELDS, root).forEach(x => { if (!x.disabled) { x.disabled = true; x.title = LOCK.placement; } }); };
  go();
  if (plcWatch || typeof MutationObserver !== 'function') return;
  plcWatch = new MutationObserver(go); plcWatch.observe(root, { childList: true, subtree: true });
}
let lockTipEl = null, lockTipT = 0;
const lockTipStill = () => (typeof motionReduced === 'function' && motionReduced()) || typeof Element.prototype.animate !== 'function';
/* leaving is quick (100ms fade, ease-in); the tip is out of the way at once (no taps, no id), so a new one can open while it fades */
function lockTipClose() {
  clearTimeout(lockTipT); if (!lockTipEl) return;
  const t = lockTipEl; lockTipEl = null; t.removeAttribute('id'); t.style.pointerEvents = 'none';
  if (t._for) t._for.removeAttribute('aria-describedby');
  if (lockTipStill() || !t.isConnected) { t.remove(); return; }
  const a = t.animate([{ opacity: getComputedStyle(t).opacity }, { opacity: 0 }], { duration: 100, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' });
  a.finished.then(() => t.remove(), () => t.remove());
}
/* the reason, in a small note next to the button; one at a time, gone on the next press, Escape or after a moment.
   It grows out of the button (120ms fade and scale from the side facing it, --nx-move); with reduced motion it just appears. */
function lockTip(el, reason) {
  if (lockTipEl && lockTipEl._for === el && lockTipEl._why === reason) { clearTimeout(lockTipT); lockTipT = setTimeout(lockTipClose, 2600); return; }   /* a second tap keeps it up, no replay */
  lockTipClose();
  const t = document.createElement('div'); t.className = 'nx-locktip'; t.id = 'nxLockTip'; t.setAttribute('role', 'status');
  t.innerHTML = ico('lock') + '<span aria-hidden="true"></span><span class="nx-sr"></span>'; t.children[1].textContent = reason;
  document.body.appendChild(t); lockTipEl = t; t._for = el; t._why = reason; el.setAttribute('aria-describedby', t.id);
  requestAnimationFrame(() => { if (t.isConnected) t.lastChild.textContent = reason; });   /* text that arrives after the live region does gets read out */
  const r = el.getBoundingClientRect(), z = parseFloat(getComputedStyle(document.body).zoom) || 1;
  const w = t.offsetWidth, h = t.offsetHeight, de = document.documentElement, vw = (de.clientWidth || window.innerWidth) / z, vh = (de.clientHeight || window.innerHeight) / z;   /* client size: the page always keeps a scrollbar gutter */
  let top = r.bottom / z + 6, above = false; if (top + h > vh - 8) { top = Math.max(8, r.top / z - h - 6); above = true; }
  const left = Math.round(Math.max(8, Math.min(r.left / z + (r.width / z - w) / 2, vw - w - 8)));
  t.style.top = Math.round(top) + 'px'; t.style.left = left + 'px';
  t.style.transformOrigin = Math.round(Math.max(12, Math.min(w - 12, r.left / z + r.width / z / 2 - left))) + 'px ' + (above ? '100%' : '0');
  if (!lockTipStill()) t.animate([{ opacity: 0, transform: 'translateY(' + (above ? 3 : -3) + 'px) scale(.94)' }, { opacity: 1, transform: 'none' }],
    { duration: 120, easing: getComputedStyle(document.documentElement).getPropertyValue('--nx-move').trim() || 'cubic-bezier(.2,0,0,1)' });
  lockTipT = setTimeout(lockTipClose, 2600);
}
function lockGuard() {
  const hit = e => { const el = e.target.closest && e.target.closest('[aria-disabled="true"][data-lock]'); if (!el) return null; e.preventDefault(); e.stopImmediatePropagation(); return el; };
  document.addEventListener('click', e => { const el = hit(e); if (el) lockTip(el, el.dataset.lock); }, true);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && lockTipEl) { lockTipClose(); e.stopImmediatePropagation(); return; }
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const el = hit(e); if (el) lockTip(el, el.dataset.lock);
  }, true);
  document.addEventListener('pointerdown', e => { if (lockTipEl && !(lockTipEl._for && lockTipEl._for.contains(e.target))) lockTipClose(); }, true);
  document.addEventListener('scroll', lockTipClose, { capture: true, passive: true });   /* catches scrolling inside dialogs and table boxes too */
}
/* ---------- Email dialog: one person or many ----------
   Opens at once at a fixed size (nothing resizes or stacks on top of it), loads the list and the mailbox's remaining sends in the
   background, previews inline, and sends with progress shown in place. A few emails go out at the same time, so a bulk send is not one slow wait.
   cfg: { title, fn: edge function name, key: the id field the function reads (default booking_id), load: async () => [{ id, name, sub, off, offNote, sentNote }], onDone, empty }
   The function is called as { booking_id, preview }, { booking_id, force } and { quota: true }. */
function mailDialog(cfg) {
  let didSend = false, sending = false, rows = [], quota = null, quotaErr = '';
  const picked = new Set(), previews = {};
  const m = openModal({ title: cfg.title, wide: true, noFocus: true, onClose() { if (didSend && cfg.onDone) cfg.onDone(); },
    body: '<div class="nx-md"><div class="nx-md-top nx-muted" data-md="top">Loading…</div><ul class="nx-list nx-md-list" data-md="list"></ul><div class="nx-md-prev' + (cfg.htmlPreview ? ' nx-md-html' : '') + '" data-md="prev"><span class="nx-muted">Press Preview next to a name to read the email.</span></div></div>' });
  const q = k => $('[data-md="' + k + '"]', m.el);
  const foot = $('.modal-f', m.el);
  const cancel = document.createElement('button'); cancel.className = 'nx-btn'; cancel.textContent = 'Cancel'; cancel.onclick = () => m.close();
  const go = document.createElement('button'); go.className = 'nx-btn primary'; go.textContent = 'Send'; go.disabled = true;
  foot.appendChild(cancel); foot.appendChild(go);
  const live = () => !m.gone && q('top');
  function chip(id, text, tone, title) { const c = $('[data-st="' + id + '"]', m.el); if (c) { c.className = 'nx-pill ' + (tone || ''); c.textContent = text; c.title = title || ''; c.hidden = !text; } }
  function top() {
    if (!live()) return;
    const n = picked.size;
    let t = rows.length ? n + ' of ' + rows.length + ' selected' : '';
    let warn = false;
    if (quotaErr) { t += (t ? ' · ' : '') + quotaErr; warn = true; }
    else if (typeof quota === 'number') { t += (t ? ' · ' : '') + 'The mailbox can send ' + quota + ' more email' + (quota === 1 ? '' : 's') + ' today'; if (n > quota) { t += '. Untick ' + (n - quota) + ' to send the rest tomorrow'; warn = true; } }
    q('top').textContent = t || 'Nothing to send.'; q('top').classList.toggle('nx-neg', warn);
    go.textContent = n ? 'Send to ' + n : 'Send'; go.disabled = sending || !n || (typeof quota === 'number' && n > quota) || !!quotaErr;
  }
  function draw() {
    if (!live()) return;
    q('list').innerHTML = rows.length ? rows.map(r => '<li><label class="nx-check"><input type="checkbox" data-pick="' + esc(r.id) + '"' + (picked.has(r.id) ? ' checked' : '') + (r.off ? ' disabled' : '') + '> <span><b>' + esc(r.name) + '</b><small data-sub="' + esc(r.id) + '">' + esc(r.off ? r.offNote || '' : r.sub || '') + (r.sentNote ? ' · ' + esc(r.sentNote) : '') + '</small></span></label><span class="nx-btnrow"><span class="nx-pill" data-st="' + esc(r.id) + '" hidden></span><button type="button" class="nx-btn sm quiet" data-pv="' + esc(r.id) + '">Preview</button></span></li>').join('')
      : '<li class="nx-muted">' + esc(cfg.empty || 'Nobody to email.') + '</li>';
    top();
  }
  q('list').addEventListener('change', e => { const c = e.target.closest('[data-pick]'); if (!c || sending) return; if (c.checked) picked.add(c.dataset.pick); else picked.delete(c.dataset.pick); top(); });
  q('list').addEventListener('click', async e => {
    const b = e.target.closest('[data-pv]'); if (!b) return;
    const id = b.dataset.pv, box = q('prev');
    box.textContent = 'Loading preview…';
    try {
      const pv = previews[id] || (previews[id] = await fn(cfg.fn, { [cfg.key || 'booking_id']: id, preview: true }));
      const files = pv.attachments || [];
      const head = '<div class="nx-muted nx-md-ph">To ' + esc(pv.to) + ' · ' + esc(pv.subject) + (pv.note ? ' · <b>' + esc(pv.note) + '</b>' : '') + '</div>';
      const foot2 = '<div class="nx-muted nx-md-pf">' + (files.length ? 'Attached: ' + files.map(x => esc(x.file_name)).join(', ') : '<b>No file is attached.</b> An admin can add one in Admin.') + '</div>';
      if (pv.html) {
        /* the designed email, shown as the student will see it: a sandboxed frame (no scripts, no links followed) */
        box.innerHTML = head + '<iframe class="nx-md-frame" sandbox="" title="Email preview"></iframe>' + foot2;
        $('iframe', box).srcdoc = pv.html;
      } else {
        box.innerHTML = head.replace('nx-md-ph', 'nx-md-ph" style="margin-bottom:6px') + esc(pv.body) + foot2.replace('nx-md-pf', 'nx-md-pf" style="margin-top:10px');
      }
      box.scrollTop = 0;
    } catch (err) { box.textContent = err.message; }
  });
  async function run() {
    const ids = rows.filter(r => picked.has(r.id)).map(r => r.id); if (!ids.length) return;
    sending = true; go.disabled = true; cancel.disabled = true; $$('input[type=checkbox]', m.el).forEach(c => c.disabled = true);
    let next = 0, ok = 0, bad = 0, stop = '';
    const done = () => ok + bad;
    const tick = () => { if (live()) q('top').textContent = 'Sending ' + Math.min(done() + 1, ids.length) + ' of ' + ids.length + '…'; };
    tick();
    const worker = async () => {
      while (!stop) {
        const i = next++; if (i >= ids.length) return;
        const id = ids[i], row = rows.find(r => r.id === id); chip(id, 'Sending…', 'info');
        try { const r = await fn(cfg.fn, { [cfg.key || 'booking_id']: id, force: !!(row && row.sentNote) }); ok++; didSend = true; chip(id, 'Sent', 'ok'); if (typeof r.remaining === 'number') quota = r.remaining; }
        catch (err) {
          if (err.code === 'daily_limit' || err.code === 'not_configured') { stop = err.message; chip(id, 'Not sent', 'bad', err.message); }
          else { bad++; chip(id, 'Failed', 'bad', err.message); const sub = $('[data-sub="' + id + '"]', m.el); if (sub) { sub.textContent = err.message; sub.classList.add('nx-neg'); } }
        }
        tick();
      }
    };
    await Promise.all(Array.from({ length: Math.min(3, ids.length) }, worker));
    ids.slice(Math.min(next, ids.length)).forEach(id => chip(id, 'Not sent', 'bad', stop));
    sending = false; cancel.disabled = false; cancel.textContent = 'Close'; go.hidden = true;
    const msg = (ok ? 'Sent ' + ok + (ok === 1 ? ' email' : ' emails') : 'Nothing was sent') + (bad ? ' · ' + bad + ' failed' : '') + (stop ? ' · ' + stop : '') + (typeof quota === 'number' ? ' · ' + quota + ' more can be sent today' : '');
    if (live()) { q('top').textContent = msg; q('top').classList.toggle('nx-neg', !!(bad || stop)); } else toast(msg, !!(bad || stop));
    /* Everything went through: a moment to see the ticks, then close. Closing also refreshes the page behind (onDone), so the student is gone from the list.
       If anything failed or stopped, stay open so the person can read which ones. */
    if (ok && !bad && !stop) { if (live()) { toast(msg); setTimeout(() => { if (!m.gone) m.close(); }, 1100); } }
  }
  go.onclick = run;
  (async () => {
    try { rows = await cfg.load(); } catch (err) { if (live()) { q('top').textContent = err.message; q('top').classList.add('nx-neg'); } return; }
    rows.forEach(r => { if (!r.off && !r.sentNote) picked.add(r.id); });
    draw();
    try { const r = await fn(cfg.fn, { quota: true }); if (typeof r.remaining === 'number') quota = r.remaining; }
    catch (err) { if (err.code === 'not_configured') quotaErr = err.message; }
    top();
  })();
  return m;
}
/* field: {k,label,type:text|email|tel|date|number|select|textarea|check|yesno|time|help|head,options,value,full,help,required,placeholder,locked,noBlank (a select with no empty choice),cls (an extra class on the field's box)}
   locked: the reason this person's role cannot change the field. It shows disabled with the reason under it, and readFields never sends it. */
function fieldHtml(f, prefix) {
  const id = (prefix || 'f') + '_' + f.k, v = f.value == null ? '' : f.value;
  const dis = f.locked ? ' disabled aria-describedby="' + id + '_lk"' : '';
  /* f.lockIco: a field that is read-only for a reason other than the role (the record fills it) shows its own icon, not the padlock */
  const help = (f.help ? '<div class="nx-help">' + esc(f.help) + '</div>' : '') + (f.locked ? '<div class="nx-help nx-lockhelp" id="' + id + '_lk">' + (f.lockIco ? ico(f.lockIco) : lockSvg()) + esc(f.locked) + '</div>' : '');
  let c = '';
  if (f.type === 'head') return '<div class="full"><h4 class="nx-fhead">' + esc(f.label) + '</h4></div>';
  if (f.type === 'help') return '<div class="full"><div class="nx-help" style="margin-top:-4px">' + esc(f.text) + '</div></div>';
  if (f.type === 'select') c = '<select class="nx-sel" id="' + id + '"' + dis + '>' + selectOpts(f.options || [], v, f.noBlank ? null : f.blank != null ? f.blank : '') + '</select>';
  else if (f.type === 'textarea') c = '<textarea class="nx-ta" id="' + id + '" placeholder="' + esc(f.placeholder || '') + '"' + dis + '>' + esc(v) + '</textarea>';
  else if (f.type === 'yesno') return '<div class="' + ['nx-yn', f.full ? 'full' : '', f.cls || ''].filter(Boolean).join(' ') + '"><span class="nx-lbl" id="' + id + '_lb">' + esc(f.label) + '</span><div class="nx-seg" role="group" aria-labelledby="' + id + '_lb"' + (f.help ? ' aria-describedby="' + id + '_hp"' : '') + '>' +
    [[true, 'Yes'], [false, 'No']].map(([k, l]) => '<button type="button" data-yn="' + id + '" value="' + k + '" aria-pressed="' + (!!v === k) + '">' + l + '</button>').join('') + '</div><input type="hidden" id="' + id + '" value="' + !!v + '">' + (f.help ? '<div class="nx-help" id="' + id + '_hp">' + esc(f.help) + '</div>' : '') + '</div>';
  else if (f.type === 'check') return '<div class="' + (f.full ? 'full' : '') + '"><label class="nx-check' + (f.locked ? ' is-locked' : '') + '"><input type="checkbox" id="' + id + '"' + (v ? ' checked' : '') + dis + '> ' + esc(f.label) + '</label>' + help + '</div>';
  else c = '<input class="nx-in" id="' + id + '" type="' + (f.type || 'text') + '" value="' + esc(v) + '" placeholder="' + esc(f.placeholder || '') + '"' + (f.type === 'number' ? ' step="any"' : '') + (f.required ? ' aria-required="true"' : '') + dis + '>';
  return '<div class="' + [f.full ? 'full' : '', f.cls || ''].filter(Boolean).join(' ') + '"><label class="nx-lbl" for="' + id + '">' + esc(f.label) + (f.required ? ' *' : '') + '</label>' + c + help + '</div>';
}
/* yesno: the pressed button writes its value to the hidden input that readFields reads */
document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-yn]'); if (!b) return;
  $$('button', b.parentElement).forEach(x => x.setAttribute('aria-pressed', String(x === b))); b.parentElement.nextElementSibling.value = b.value; });
function readFields(fields, root, prefix) {
  const out = {};
  for (const f of fields) {
    if (f.locked) continue;   /* a field the role cannot change is never sent */
    const el = $('#' + (prefix || 'f') + '_' + f.k, root); if (!el) continue;
    let v = f.type === 'check' ? el.checked : el.value.trim();
    if (f.type === 'yesno') v = v === 'true';
    else if (f.type === 'number') v = v === '' ? null : Number(v);
    else if (f.type !== 'check' && v === '') v = null;
    if (f.required && (v == null || v === '')) { const err = new Error(f.label + ' is required.'); err.fieldEl = el; throw err; }
    el.removeAttribute('aria-invalid');
    out[f.k] = v;
  }
  return out;
}
/* look (optional): { wide, cls, hold } = the wide dialog, an extra class on the form grid, and hold: it cannot be closed while it saves (openModal) */
function formModal(title, fields, onSave, saveLabel, extraTop, look) {
  look = look || {};
  return openModal({
    title, wide: look.wide, hold: look.hold, body: (extraTop || '') + '<div class="nx-form' + (look.cls ? ' ' + look.cls : '') + '">' + fields.map(f => fieldHtml(f)).join('') + '</div>',
    buttons: [{ label: 'Cancel', close: true }, { label: saveLabel || 'Save', primary: true, run: async m => { const v = readFields(fields, m.el); return onSave(v, m); } }]
  });
}

/* ---------- USI box ----------
   A USI has 10 characters: 2 to 9 and A to Z, never 0, 1, I or O. The last one is worked out from the other nine (Luhn mod 32, the same sum as nex_usi_ok in scripts/sql/usi-check.sql), so one wrong character shows.
   usiSay returns { v: the tidy USI, ok, say }. ok is null when the box is empty. It cannot tell whose USI it is: only usi.gov.au can. */
const USI_ABC = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
function usiSay(raw) {
  const v = String(raw || '').replace(/[\s-]/g, '').toUpperCase(), no = say => ({ v, ok: false, say });
  if (!v) return { v, ok: null, say: 'Unique Student Identifier, 10 characters' };
  if (/^(N\/?A|NO|NONE|NIL)$/.test(v)) return no('Leave this empty if they do not have a USI yet.');
  const odd = [...new Set(v.replace(/[0-9A-Z]/g, ''))]; if (odd.length) return no('Letters and numbers only. Take out ' + odd.join(' ') + '.');
  const bad = [...new Set(v.replace(/[2-9A-HJ-NP-Z]/g, ''))]; if (bad.length) return no('A USI never has 0, 1, I or O. Check the ' + bad.join(' and ') + '.');
  if (v.length !== 10) return no(v.length + ' of 10 characters.' + (v.length > 10 ? ' That is too many.' : ''));
  let t = 0; for (let i = 0; i < 9; i++) { const x = USI_ABC.indexOf(v[i]) * (i % 2 ? 1 : 2); t += (x >> 5) + x % 32; }
  return USI_ABC.indexOf(v[9]) === (32 - t % 32) % 32 ? { v, ok: true, say: 'Looks like a real USI.' } : no('This is not a real USI. One of the characters is wrong or swapped. Ask the student to check it.');
}
/* says how it is going under the box while they type; it turns red only once they have left the box, or typed all 10 */
function usiBind(el) {
  const h = el && $('.nx-help', el.parentElement); if (!h) return;
  h.id = 'usiHelp'; h.setAttribute('role', 'status'); el.setAttribute('aria-describedby', 'usiHelp'); el.autocomplete = 'off'; el.spellcheck = false;
  const show = left => { const r = usiSay(el.value), red = r.ok === false && (left || r.v.length >= 10); h.textContent = r.say; h.classList.toggle('nx-usibad', red); h.classList.toggle('nx-usiok', r.ok === true); if (red) el.setAttribute('aria-invalid', 'true'); else el.removeAttribute('aria-invalid'); };
  el.addEventListener('input', () => show(false)); el.addEventListener('blur', () => { if (usiSay(el.value).ok) el.value = usiSay(el.value).v; show(true); }); show(true);
}

/* ---------- student picker (search the database) ---------- */
/* ---------- several people with one name (Sanny, 31 Dec 2026) ----------
   The newest enrolment is first, with its date and course, so the right person is easy to tell. The database reads the newest leads first (lead_on) and up to STU_READ of them; the list is then put in order here. */
const STU_READ = 200, STU_SHOW = 20;
const STU_ENR = ',lead_on,nex_enrolments(qualification_id,enrolled_on,created_at)', STU_ENRQ = '&nex_enrolments.deleted_at=is.null&order=lead_on.desc.nullslast,created_at.desc';
const stuLast = s => ((s && s.nex_enrolments) || []).map(e => ({ d: e.enrolled_on || String(e.created_at || '').slice(0, 10), q: e.qualification_id })).sort((a, b) => b.d.localeCompare(a.d))[0] || null;
const stuNewest = rows => rows.map((s, i) => [s, (stuLast(s) || {}).d || '', i]).sort((a, b) => b[1].localeCompare(a[1]) || a[2] - b[2]).map(x => x[0]);
/* the same in words, for a line of text: "Enrolled 3 Dec 2026, CHC33021" */
const stuSay = s => { const l = stuLast(s); return l && l.d ? 'Enrolled ' + fmtDate(l.d) + (qualName(l.q) ? ', ' + qualName(l.q) : '') : 'Not enrolled yet'; };
const stuWhen = s => { const l = stuLast(s); return '<span class="nx-stuwhen"><b>' + (l && l.d ? 'Enrolled ' + esc(fmtDate(l.d)) : 'Not enrolled yet') + '</b><small>' + esc(l ? qualName(l.q) || 'No course chosen' : 'No course') + '</small></span>'; };
function pickStudent(title, onPick, initial) {
  const m = openModal({
    title: title || 'Find a student', footer: false,
    body: '<input class="nx-in" id="psq" placeholder="Name, email or phone (at least 2 letters)" autocomplete="off"><div class="nx-sel-opt" id="psr"><div class="nx-help">Start typing to search.</div></div>'
  });
  let timer = 0, tok = 0;
  const psq = $('#psq', m.el);
  const runSearch = () => {
    clearTimeout(timer); const my = ++tok;   /* a slow answer for "sam" never replaces the one for "sam karki" */
    timer = setTimeout(async () => {
      const q = safeQ(psq.value); const box = $('#psr', m.el);
      if (q.length < 2) { box.innerHTML = '<div class="nx-help">Start typing to search.</div>'; return; }
      box.innerHTML = '<div class="nx-help">Searching…</div>';
      try {
        const two = await ctReady();
        const digits = cleanPhone(q);
        const parts = personSearchParts(q, digits);
        const rows = await sel('nex_students', 'select=id,first_name,last_name,email,phone,agent_id' + (two ? ',email2' : '') + STU_ENR + '&deleted_at=is.null&or=(' + parts.join(',') + ')' + STU_ENRQ + '&limit=' + STU_READ).then(stuNewest), more = rows.length - STU_SHOW;
        if (my !== tok) return;
        box.innerHTML = rows.length ? (rows.length > 1 ? '<div class="nx-help">Newest enrolment first.' + (more > 0 ? ' More people match: type more of the name, or their phone or email.' : '') + '</div>' : '') + rows.slice(0, STU_SHOW).map(s => '<button type="button" class="nx-pick" data-id="' + s.id + '"><span><b>' + esc(fullName(s)) + '</b>' + agentTag(s.agent_id) + '<small>' + esc([s.email, s.email2, fmtPhone(s.phone)].filter(Boolean).join(' · ') || 'No contact details') + '</small></span>' + stuWhen(s) + '</button>').join('') : '<div class="nx-help">No student found.</div>';
        $$('.nx-pick', box).forEach(b => b.onclick = () => { const s = rows.find(x => x.id === b.dataset.id); m.close(); onPick(s); });
      } catch (err) { if (my === tok) box.innerHTML = '<div class="nx-err">' + esc(err.message) + '</div>'; }
    }, 250);
  };
  psq.addEventListener('input', runSearch);
  if (initial) { psq.value = initial; runSearch(); }
  return m;
}

/* ---------- existing-person lookup for add forms ----------
   Type a phone or email (or a name) in an add form. If that person is already in Yatra their details fill in,
   the same way the call log does it, and the form saves against them instead of making a duplicate.
   cfg.ids maps first / last / name / phone / email to the field ids in the form; cfg.onChange(student|null) fires when the choice changes.
   cfg.lock: the form saves a linked entry (booking, logbook receipt), so once a person is chosen the fields their record fills are read-only, with
   Open record to change them on the profile and Not them to free the fields. cfg.second: offer their second email. cfg.off(): true while the lookup must keep out
   of the way (calling for someone else: the typed caller name and number are never overwritten). */
function idBoxHtml(hint) { return '<div class="nx-idbox" aria-live="polite" data-hint="' + esc(hint || '') + '"></div>'; }
function identityLookup(m, cfg) {
  const root = m.el, box = $('.nx-idbox', root);
  const el = k => (cfg.ids[k] ? $('#' + cfg.ids[k], root) : null);
  const val = k => { const e = el(k); return e ? e.value.trim() : ''; };
  const put = (k, v) => { const e = el(k); if (e && v != null && v !== '') e.value = v; };
  const typed = () => ['first', 'last', 'name', 'phone', 'email'].map(val).join('|');
  let kept = '';   /* what the boxes said when a person was chosen: nothing changed since = the choice stays, even for someone with no phone or email */
  let chosen = null, timer = 0, token = 0, dismissed = '', use2 = false; const refused = new Set();   /* dismissed = the list of people the warning was closed on; it comes back only if the matches change */
  const lockSet = s => {
    if (!cfg.lock) return;
    const v = s ? { name: ctName(s), phone: s.phone, email: use2 ? s.email2 : s.email } : {};
    ['name', 'phone', 'email'].forEach(k => {
      const e = el(k); if (!e) return;
      const id = e.id + '_lk', note = $('#' + id, root); if (note) note.remove();
      /* a detail the record does not have is emptied and locked too: it is added on their profile, never only on this entry. Not them brings back what was typed. */
      const fill = !!(cfg.fill && s && !ctTxt(v[k]));   /* nothing on their record: it can be typed here, and the form saves it on them */
      if (s && !ctTxt(v[k]) && !fill) { if (e.value) { e.dataset.typed = e.value; e.value = ''; } }
      else if (!s && e.dataset.typed != null) { if (!e.value) e.value = e.dataset.typed; delete e.dataset.typed; }
      e.readOnly = !!s && !fill;
      /* read-only has to be seen, not only enforced: greyed (see .nx-in[readonly]) with the same link-icon note the Edit booking dialog uses */
      if (s) { e.insertAdjacentHTML('afterend', '<div class="nx-help nx-lockhelp" id="' + id + '">' + ico('link') + (ctTxt(v[k]) ? 'From their record' : fill ? 'Not on their record yet. Type it here and it is saved on them.' : 'Not on their record. Add it on their profile.') + '</div>'); e.setAttribute('aria-describedby', id); }
      else e.removeAttribute('aria-describedby');
    });
  };
  const keyOf = s => (s.phone || s.email ? (s.phone || '') + '|' + (s.email || '') : s.id);   /* no contact details: only that one person */
  /* the box is rebuilt only when its content really changes: the lookup re-runs when a field loses focus (clicking Review does that),
     and rebuilding the same list would shut it the moment it opened */
  let shown = null;
  const show = html => { if (html === shown && box.firstChild) return; shown = html; box.innerHTML = html; };
  /* choosing a person fills in ALL their details, name included, over whatever was typed so far */
  const choose = (s, auto) => {
    clearTimeout(timer); token++;   /* a lookup still waiting or on its way must not undo the choice */
    chosen = s;
    /* a typed address that is their second one is kept (not swapped for the main one) */
    const second = !!(s.email2 && ctLow(val('email')) === ctLow(s.email2));
    use2 = second && !!cfg.second;
    put('first', s.first_name); put('last', s.last_name); put('name', fullName(s)); put('phone', s.phone); put('email', second && (cfg.second || !cfg.lock) ? s.email2 : s.email);
    lockSet(s); kept = typed();
    show('<div class="nx-idfound">' + ico('check') + '<span>' + (auto ? 'Already in Yatra: ' : 'Using ') + '<b>' + esc(fullName(s)) + '</b>' + (vsIs(s) ? ' <span class="nx-pill">Class visitor</span>' : '') + agentTag(s.agent_id) + (s.phone || s.email ? ' · ' + esc([fmtPhone(s.phone), s.email].filter(Boolean).join(' · ')) : '') + (cfg.lock ? '. To change these, open their record.' : '. Their details are filled in.') + '</span><span class="nx-grow"></span>' + '<a href="#/students/' + s.id + '" target="_blank" rel="opener">Open record</a><button type="button" class="nx-btn sm" data-notthem>Not them</button>' +
      (cfg.second && s.email2 ? '<label class="nx-check" style="flex-basis:100%"><input type="checkbox" data-use2' + (use2 ? ' checked' : '') + '> Use their second email: ' + esc(s.email2) + '</label>' : '') + '</div>');
    $('[data-notthem]', box).onclick = () => { refused.add(keyOf(s)); chosen = null; use2 = false; lockSet(null); show(''); cfg.onChange && cfg.onChange(null); };
    const two = $('[data-use2]', box);
    if (two) two.onchange = () => { use2 = two.checked; const e = el('email'); if (e) e.value = (use2 ? s.email2 : s.email) || ''; lockSet(s); };
    cfg.onChange && cfg.onChange(s);
  };
  const F = () => 'select=id,first_name,last_name,email,phone,phone2,agent_id' + (CT.ready ? ',email2' : '') + (VS.ready ? ',class_visitor,course_type' : '') + STU_ENR + '&deleted_at=is.null' + STU_ENRQ;
  /* name, phone and email are all checked together; every match says why it matched */
  const run = async () => {
    const my = ++token;
    if (cfg.off && cfg.off()) { show(''); return; }
    if (chosen && kept === typed()) return;
    if (chosen && cfg.lock) return;   /* their fields are read-only: only Not them undoes the choice */
    const phone = cleanPhone(val('phone')), email = val('email').toLowerCase();
    const nameTxt = cfg.ids.name ? val('name') : [val('first'), val('last')].filter(Boolean).join(' ');
    const goodPhone = phone.length >= 8, goodEmail = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email);
    if (chosen && ((goodPhone && (chosen.phone === phone || chosen.phone2 === phone)) || (goodEmail && (ctLow(chosen.email) === email || ctLow(chosen.email2) === email)))) return;
    if (chosen) { chosen = null; show(''); cfg.onChange && cfg.onChange(null); }
    await Promise.all([ctReady(), vsReady()]);
    if (my !== token) return;
    const toks = safeQ(nameTxt).split(/\s+/).filter(t => t.length >= 2).slice(0, 2);
    const goodName = nameTxt.length >= 3 && toks.length > 0;
    try {
      const strongQ = (goodPhone || goodEmail) ? (() => { const parts = []; if (goodEmail) { parts.push('email.eq.' + encodeURIComponent(email)); if (CT.ready) parts.push('email2.eq.' + encodeURIComponent(email)); } if (goodPhone) parts.push('phone.eq.' + phone, 'phone2.eq.' + phone); return sel('nex_students', F() + '&or=(' + parts.join(',') + ')&limit=6').then(stuNewest); })() : Promise.resolve([]);
      const nameQ = goodName ? (() => { const one = t => 'or(first_name.ilike.*' + encodeURIComponent(t) + '*,last_name.ilike.*' + encodeURIComponent(t) + '*)'; return sel('nex_students', F() + '&and=(' + toks.map(one).join(',') + ')&limit=' + STU_READ).then(stuNewest); })() : Promise.resolve([]);
      const [strong, named] = await Promise.all([strongQ, nameQ]);
      if (my !== token) return;
      const found = new Map();
      const add = (r, why) => { if (refused.has(keyOf(r))) return; const x = found.get(r.id) || { r, why: [] }; if (x.why.indexOf(why) < 0) x.why.push(why); found.set(r.id, x); };
      strong.forEach(r => { if (goodPhone && (r.phone === phone || r.phone2 === phone)) add(r, 'Same phone'); if (goodEmail && (ctLow(r.email) === email || ctLow(r.email2) === email)) add(r, 'Same email'); });
      named.forEach(r => add(r, 'Similar name'));
      const list = Array.from(found.values()).sort((x, y) => (y.why.length - x.why.length) || (x.why[0] === 'Similar name') - (y.why[0] === 'Similar name'));   /* the same kind of match keeps the order it came in: newest enrolment first */
      const hasStrong = list.some(x => x.why.some(w => w !== 'Similar name'));
      /* one clear match by phone or email, and the name typed so far fits it (or is empty): use them straight away */
      const only = list.filter(x => x.why.some(w => w !== 'Similar name'));
      const fits = r => !toks.length || toks.every(t => fullName(r).toLowerCase().indexOf(t.toLowerCase()) >= 0);
      if (only.length === 1 && fits(only[0].r)) return choose(only[0].r, true);
      if (list.length) {
        const sig = list.map(x => x.r.id).sort().join(',');
        if (sig === dismissed) { show(''); return; }
        /* a slim one-line notice that takes almost no room; the people are in a small pop-over that opens only when asked, so the form never jumps and the next field is never covered */
        const n = list.length, all = list.splice(STU_SHOW), many = all.length ? ' More people match: type more of the name, or their phone or email.' : '', tell = (hasStrong ? 'Already in Yatra' : 'Similar name in Yatra') + ' · ' + n + (n >= STU_READ ? '+' : '') + (n === 1 ? ' match' : ' matches');
        if (cfg.open) {   /* Record payment: the people are shown straight away */
          show('<div class="nx-help">' + (n === 1 ? '1 person matches.' : n + (n >= STU_READ ? '+' : '') + ' people match. Newest enrolment first.' + many) + '</div><div class="nx-sel-opt nx-idopen">' + list.map(x => '<button type="button" class="nx-pick" data-id="' + x.r.id + '"><span><b>' + esc(fullName(x.r)) + '</b>' + (vsIs(x.r) ? ' <span class="nx-pill">Class visitor</span>' : '') + agentTag(x.r.agent_id) + '<small>' + esc([fmtPhone(x.r.phone), x.r.email].filter(Boolean).join(' · ') || 'No contact details') + (x.why[0] === 'Similar name' ? '' : ' · ' + esc(x.why.join(', '))) + '</small></span>' + stuWhen(x.r) + '</button>').join('') + '</div>');
          $$('.nx-pick', box).forEach(b => b.onclick = () => choose(list.find(x => x.r.id === b.dataset.id).r, false)); return;
        }
        show('<div class="nx-idchip"><button type="button" class="nx-idchip-b" data-open aria-expanded="false"><span class="nx-idchip-t">' + tell + '</span><span class="nx-idchip-v">Review</span></button><button type="button" class="nx-idpick-x" data-dismiss>Dismiss</button><div class="nx-idpop" hidden><div class="nx-idpop-h">' + (hasStrong ? 'Tap the right person to use their details, or carry on if this is someone new.' : 'Tap to use their details, or carry on if this is someone new.') + (n > 1 ? ' Newest enrolment first.' : '') + many + '</div>' + list.map(x => '<button type="button" class="nx-pick" data-id="' + x.r.id + '"><span><b>' + esc(fullName(x.r)) + '</b>' + (vsIs(x.r) ? ' <span class="nx-pill">Class visitor</span>' : '') + agentTag(x.r.agent_id) + '<small>' + esc([fmtPhone(x.r.phone), x.r.email].filter(Boolean).join(' · ') || 'No contact details') + ' · ' + esc(x.why.join(', ')) + '</small></span>' + stuWhen(x.r) + '</button>').join('') + '</div></div>');
        const pop = $('.nx-idpop', box), opener = $('[data-open]', box);
        opener.onclick = () => { pop.hidden = !pop.hidden; opener.setAttribute('aria-expanded', String(!pop.hidden)); };
        $('[data-dismiss]', box).onclick = () => { dismissed = sig; show(''); };
        $$('.nx-pick', box).forEach(b => b.onclick = () => choose(list.find(x => x.r.id === b.dataset.id).r, false));
        return;
      }
      show((goodPhone || goodEmail) ? '<div class="nx-idnew">' + esc(cfg.newMsg || 'Not in Yatra yet. Saving will add a new person.') + '</div>' : (box.dataset.hint ? '<div class="nx-idnew">' + esc(box.dataset.hint) + '</div>' : ''));
    } catch (err) { if (my === token) show(''); }
  };
  root.addEventListener('click', e => { const pop = $('.nx-idpop', box); if (pop && !pop.hidden && !box.contains(e.target)) { pop.hidden = true; const o = $('[data-open]', box); if (o) o.setAttribute('aria-expanded', 'false'); } });
  const kick = () => { clearTimeout(timer); timer = setTimeout(run, 350); };
  ['first', 'last', 'name', 'phone', 'email'].forEach(k => { const e = el(k); if (e) { e.addEventListener('input', kick); e.addEventListener('change', kick); } });
  if (box.dataset.hint) show('<div class="nx-idnew">' + esc(box.dataset.hint) + '</div>');
  return { get: () => chosen, use: s => choose(s, false), use2: () => !!(chosen && use2), clear: () => { token++; clearTimeout(timer); chosen = null; use2 = false; ['name', 'phone', 'email'].forEach(k => { const e = el(k); if (e) delete e.dataset.typed; }); lockSet(null); show(''); } };   /* a cleared form never gets the last person's typing back */
}

/* ---------- a saved entry that is linked to a record ----------
   The strip above its contact fields: where the details come from, Open record (the only place they are changed), and for Yatra admins
   Change link and Remove link. After an entry is saved with a student only admins may change that (the database enforces it too).
   o: { sid, rec: the live record or null, noun: 'booking' | 'receipt', entered: what was typed when it differs } */
function ctLinkBar(o) {
  return '<div class="nx-idbox" style="margin-bottom:12px"><div class="nx-idfound">' + ico('link') + '<span style="flex:1 1 220px;min-width:0">' +
    (o.rec ? 'Linked to <b>' + esc(ctName(o.rec) || 'a record') + '</b>. Contact details change only on their record.' : 'Linked to a record that is archived or cannot be opened, so these are the details typed on this ' + o.noun + '.') +
    (o.entered ? ' <span class="nx-muted">Entered as ' + esc(o.entered) + '.</span>' : '') + '</span>' +
    '<div class="nx-btnrow" style="flex-basis:100%">' + 
    /* non-admins see the two admin buttons locked (the role-lock pattern), not hidden, so they know who can change the link */
    '<button type="button" class="nx-btn sm' + lockCls(ME.admin) + '" data-ct="change"' + lockIf(ME.admin, LOCK.admin) + '>' + lockIco(ME.admin, '') + 'Change link</button>' +
    '<button type="button" class="nx-btn sm' + lockCls(ME.admin) + '" data-ct="remove"' + lockIf(ME.admin, LOCK.admin) + '>' + lockIco(ME.admin, '') + 'Remove link</button>' +
    '<a href="#/students/' + esc(o.sid) + '" target="_blank" rel="opener">Open record</a></div>' +
    (ME.admin ? '' : '<small class="nx-muted" style="flex-basis:100%">Only admins can change or remove the link.</small>') + '</div></div>';
}
/* what was typed, only where it differs from what is shown now: pairs of [typed, shown] */
function ctAsEntered(pairs) { return pairs.filter(p => ctTxt(p[0]) && ctLow(p[0]) !== ctLow(p[1])).map(p => ctTxt(p[0])).join(' · '); }
/* Yatra admins only. o: { table, id, sid: the current student, noun, who: their current name,
   check(student): throws if that link cannot be made, reset(student|null): columns that belonged to the old link, done() } */
function ctChangeLink(o) {
  if (!ME.admin) return;
  pickStudent('Link this ' + o.noun + ' to', async s => {
    try {
      if (s.id === o.sid) return;
      if (o.check) await o.check(s);
      if (!(await confirmBox('Change link?', 'This ' + o.noun + ' moves from ' + (o.who || 'the current record') + ' to ' + fullName(s) + ', and shows their contact details.', 'Change link'))) return;
      await upd(o.table, 'id=eq.' + encodeURIComponent(o.id), Object.assign({ student_id: s.id }, o.reset ? await o.reset(s) : {}));
      toast('Link changed'); o.done();
    } catch (e) { showError(e, 'Could not change the link'); }
  });
}
async function ctRemoveLink(o) {
  if (!ME.admin) return;
  try {
    if (!(await confirmBox('Remove link?', 'This ' + o.noun + ' will no longer belong to ' + (o.who || 'this record') + ' or show on their page. It goes back to the details typed on it.', 'Remove link', true))) return;
    await upd(o.table, 'id=eq.' + encodeURIComponent(o.id), Object.assign({ student_id: null }, o.reset ? await o.reset(null) : {}));
    toast('Link removed'); o.done();
  } catch (e) { showError(e, 'Could not remove the link'); }
}
