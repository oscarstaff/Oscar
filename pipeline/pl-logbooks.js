'use strict';
/* pl-logbooks.js · Yatra · Logbook receipts.
   One of the Yatra files loaded by nex.html (list and order: PL_FILES in the loader). All of them share one global scope. */
/* ---------- Logbook receipts: who received which student's logbook, and when ----------
   Replaces the sheet with the columns DATE, STUDENT NAME, EMAIL ADDRESS, LOGBOOK RECEIVER, COMMENTS.
   A receipt for someone in Yatra is linked to them (it shows on their Activity). A name Yatra does not know is saved by name only. */
const LB = { q: '', mine: false, days: '60', rows: [], staff: null };
/* Which logbook is this student expected to have? Each live enrolment counts once: the newest logbook the front desk recorded as handed out
   for it (placement card, Confirmed tab), or, with none recorded, the qualification it is enrolled in. A receipt for any one of them is fine.
   Used by the receipts form and its Edit dialog. The handouts table may not exist yet (scripts/sql/logbook-qualification.sql): that read falls back to empty.
   items run newest first: [{ q: qualification id, source: 'handed_out' | 'enrolled', on: when it was handed out }]. */
async function lbExpected(studentId) {
  const out = { items: [], quals: [], source: null, sid: studentId || null };
  if (!studentId) return out;
  const sid = encodeURIComponent(studentId);
  const [hand, enr] = await Promise.all([
    sel('nex_logbook_handouts', 'select=enrolment_id,qualification_id,created_at&student_id=eq.' + sid + '&order=created_at.desc&limit=100').catch(() => []),
    sel('nex_enrolments', 'select=id,qualification_id&student_id=eq.' + sid + '&deleted_at=is.null&order=enrolled_on.desc.nullslast')
  ]);
  const seen = new Set();
  hand.forEach(h => { if (seen.has(h.enrolment_id) || !enr.some(e => e.id === h.enrolment_id)) return; seen.add(h.enrolment_id); out.items.push({ q: h.qualification_id, source: 'handed_out', on: h.created_at }); });
  enr.forEach(e => { if (!seen.has(e.id) && e.qualification_id) out.items.push({ q: e.qualification_id, source: 'enrolled', on: null }); });
  out.quals = out.items.map(i => i.q).filter((q, i, a) => a.indexOf(q) === i);
  out.source = out.items.length ? out.items[0].source : null;
  return out;
}
/* the one to keep as "what was sent": the one the receipt matches, else the most recent */
const lbPick = (exp, qual) => exp && exp.items.length ? (exp.items.find(i => i.q === qual) || exp.items[0]) : null;
function lbHintText(exp) {
  if (!exp || !exp.items.length) return 'No logbook or course is recorded for this student, so this cannot be checked.';
  return exp.items.map(i => (i.source === 'handed_out' ? 'Given on ' + fmtDate(i.on) + ': ' : 'Enrolled in ') + (qualName(i.q) || 'a logbook')).filter((t, i, a) => a.indexOf(t) === i).join(' · ');
}
async function lbStaff() {
  if (LB.staff) return LB.staff;
  try { LB.staff = (await sel('staff_credentials', 'select=staff_name&order=staff_name.asc')).map(r => r.staff_name).filter(Boolean); } catch (e) { LB.staff = []; }
  return LB.staff;
}
async function lbLoad() {
  let q = '&order=received_on.desc,created_at.desc&limit=500';
  if (LB.days !== 'all') { const d = new Date(Date.now() - Number(LB.days) * 86400000).toLocaleDateString('en-CA', { timeZone: TZ }); q += '&received_on=gte.' + d; }
  await ctReady();
  /* if the database cannot join the records to the receipts (400), the list still loads with what was typed on each; any other failure is reported */
  const rows = await sel('nex_logbook_receipts', 'select=*,' + ctCols() + q).catch(e => { if (e.status !== 400) throw e; return sel('nex_logbook_receipts', 'select=*' + q); });
  LB.rows = rows.map(ctApplyReceipt);
}
function lbVisible() {
  const q = LB.q.trim().toLowerCase();
  return LB.rows.filter(r => { const e = r.entered || {}, rc = ctRec(r) || {};
    return (!LB.mine || r.receiver === ME.name) && (!q || [r.student_name, r.email, e.student_name, e.email, rc.email2, r.receiver, r.comments, qualName(r.qualification_id)].join(' ').toLowerCase().includes(q)); });
}
function lbOpts(list, cur) { const l = list.slice(); if (cur && !l.includes(cur)) l.unshift(cur); return l.map(n => '<option' + (n === cur ? ' selected' : '') + '>' + esc(n) + '</option>').join(''); }
/* "Logbook for" cell: the qualification, with a pill when it is not the logbook that was given. Old receipts have none: an en dash. */
function lbQualCell(r) {
  if (!r.qualification_id) return '<span class="nx-muted">–</span>';
  const nm = esc(qualName(r.qualification_id) || 'A logbook');
  if (r.qualification_mismatch) return nm + ' <span class="nx-pill bad" title="Given: ' + esc(qualName(r.sent_qualification_id) || 'a different logbook') + '">Not the logbook given</span>';
  if (!r.sent_qualification_id) return nm + ' <span class="nx-pill" title="This receipt was not checked against a logbook that was given">Can’t check</span>';
  return nm;
}
/* the Logbook received for list: active qualifications, plus the one already saved if it has since been hidden */
function lbQualOpts(cur) { return selectOpts(REF.quals.filter(q => q.active || q.id === cur), cur, 'Choose the logbook'); }
function lbTable() {
  const rows = lbVisible();
  if (!rows.length) return empty('No logbook receipts to show', LB.q || LB.mine ? 'Clear the search or the Mine filter to see more.' : 'Record the first one above.');
  return '<div class="nx-tablewrap"><table class="nx-table tight"><thead><tr><th>Date</th><th>Student name</th><th>Email address</th><th>Logbook receiver</th><th>Logbook for</th><th>Comments</th><th></th></tr></thead><tbody>' + rows.map(r => {
    const nm = r.student_id ? '<a href="#/students/' + esc(r.student_id) + '">' + esc(r.student_name) + '</a>' : esc(r.student_name);
    const acts = [];
    if (r.created_by === ME.name || ME.admin) acts.push('<button class="nx-btn sm" data-le="' + esc(r.id) + '">' + ico('edit') + 'Edit</button>');
    acts.push('<button class="nx-btn sm quiet' + lockCls(ME.admin) + '" data-ld="' + esc(r.id) + '"' + lockIf(ME.admin, LOCK.admin) + (ME.admin ? '' : ' title="' + lockLabel(false, 'Delete this receipt', LOCK.admin) + '"') + ' aria-label="' + lockLabel(ME.admin, 'Delete this receipt', LOCK.admin) + '">' + ico('trash') + '</button>');
    return '<tr><td class="nx-nowrap">' + esc(fmtDate(r.received_on)) + '</td><td><b>' + nm + '</b></td><td>' + esc(r.email || '–') + '</td><td>' + esc(r.receiver || '–') + '</td><td>' + lbQualCell(r) + '</td><td class="nx-lbcomment">' + esc(r.comments || '') + '</td><td><div class="nx-btnrow">' + acts.join('') + '</div></td></tr>';
  }).join('') + '</tbody></table></div>';
}
route(/^\/logbooks$/, async () => {
  const staff = await lbStaff();
  let loadErr = null;
  try { await lbLoad(); } catch (e) { LB.rows = []; if (e.message !== 'session') loadErr = e; }
  afterRender(() => {
    if (loadErr) showError(loadErr);
    const f = $('#lbForm'), save = $('#lbSave');
    /* Logbook received for: with a student found, the expected logbook is shown and preselected when there is exactly one. A different choice shows a
       warning at once, and Save still works. With nobody found there is nothing to check against. */
    const qSel = $('#lbQual'), qHint = $('#lbQualHint'), qFlag = $('#lbQualFlag');
    let exp = null, qAuto = false, qTok = 0, hintTimer = 0;
    const qFlagPaint = () => {
      const v = qSel.value, bad = !!(v && exp && exp.quals.length && !exp.quals.includes(v));
      if (bad) qFlag.innerHTML = '<b>Not the logbook that was sent.</b> Expected ' + esc(exp.quals.map(q => qualName(q) || 'a logbook').join(' or ')) + ', but this receipt says ' + esc(qualName(v)) + '. You can still save it. It will be flagged.';
      try { boxToggle(qFlag, bad); } catch (e) { qFlag.style.display = bad ? '' : 'none'; }
    };
    const qHintPaint = () => {
      const typed = ($('#lbName').value.trim().length >= 3) || $('#lbEmail').value.trim();
      qHint.textContent = exp ? lbHintText(exp) : (typed ? 'Not found in Yatra, so this cannot be checked against the logbook that was given.' : '');
    };
    const qReset = () => { exp = null; qAuto = false; qTok++; qSel.value = ''; qHint.textContent = ''; qFlagPaint(); };
    const lk = identityLookup({ el: f }, { ids: { name: 'lbName', email: 'lbEmail' }, lock: true, newMsg: 'Not found in Yatra. The receipt will be saved by name only, and the logbook cannot be checked.', onChange: async (st, refreshed) => {
      if (refreshed) reload();   /* the record was just edited: the list below shows it */
      const my = ++qTok;
      if (!st) { exp = null; if (qAuto) { qSel.value = ''; qAuto = false; } qHintPaint(); qFlagPaint(); return; }
      qHint.textContent = 'Checking…';
      let ex; try { ex = await lbExpected(st.id); } catch (e) { if (my === qTok) { exp = null; qHint.textContent = 'Could not check the logbook this student was given. You can still save the receipt.'; qFlagPaint(); } return; }
      if (my !== qTok) return;
      exp = ex; qHintPaint();
      if (ex.quals.length === 1 && (!qSel.value || qAuto) && REF.quals.some(q => q.id === ex.quals[0])) {
        /* a course that has since been hidden is not in the list: add it, so the expected logbook can still be chosen */
        if (![...qSel.options].some(o => o.value === ex.quals[0])) { const o = document.createElement('option'); o.value = ex.quals[0]; o.textContent = qualName(ex.quals[0]); qSel.appendChild(o); }
        qSel.value = ex.quals[0]; qAuto = true;
      }
      qFlagPaint();
    } });
    qSel.onchange = () => { qAuto = false; qFlagPaint(); };
    ['lbName', 'lbEmail'].forEach(id => $('#' + id).addEventListener('input', () => { clearTimeout(hintTimer); hintTimer = setTimeout(() => { if (!lk.get()) qHintPaint(); }, 700); }));
    const paint = () => {
      $('#lbTable').innerHTML = lbTable();
      $('#lbCount').textContent = lbVisible().length + (lbVisible().length === 1 ? ' receipt' : ' receipts');
      $$('[data-le]').forEach(b => b.onclick = () => editRow(LB.rows.find(r => String(r.id) === b.dataset.le)));
      $$('[data-ld]').forEach(b => b.onclick = () => delRow(LB.rows.find(r => String(r.id) === b.dataset.ld)));
    };
    const reload = async () => { try { await lbLoad(); } catch (e) { toast(e.message, true); } paint(); };
    const editRow = (r, keep) => {
      if (!r) return;
      /* a linked receipt shows the record's name and main email, read-only where the record has them; what was typed stays on the receipt */
      const rec = r.student_id ? ctRec(r) : null, e = r.entered || r;
      const nmFix = ctName(rec), emFix = rec ? ctTxt(rec.email) : '';
      const lockHelp = id => '<div class="nx-help nx-lockhelp" id="' + id + '">' + ico('link') + 'From their record</div>';   /* link icon: read-only because the record fills it, not a role lock */
      const top = r.student_id ? ctLinkBar({ sid: r.student_id, rec, noun: 'receipt', entered: rec ? ctAsEntered([[e.student_name, r.student_name], [e.email, r.email]]) : '' }) : '';
      const m_ = openModal({ title: 'Edit logbook receipt', body: top + '<div class="nx-form"><div><label class="nx-lbl" for="leDate">Date</label><input class="nx-in" type="date" id="leDate" max="' + sydToday() + '" value="' + esc(r.received_on) + '"></div><div><label class="nx-lbl" for="leRecv">Logbook receiver</label><select class="nx-sel" id="leRecv">' + lbOpts(staff, r.receiver) + '</select></div><div class="full"><label class="nx-lbl" for="leQual">Logbook received for</label><select class="nx-sel" id="leQual">' + lbQualOpts(r.qualification_id) + '</select></div><div><label class="nx-lbl" for="leName">Student name</label><input class="nx-in" id="leName" value="' + esc(nmFix || e.student_name) + '"' + (nmFix ? ' disabled aria-describedby="leName_lk">' + lockHelp('leName_lk') : '>') + '</div><div><label class="nx-lbl" for="leEmail">Email address</label><input class="nx-in" id="leEmail" type="email" value="' + esc(emFix || e.email || '') + '"' + (emFix ? ' disabled aria-describedby="leEmail_lk">' + lockHelp('leEmail_lk') : '>') + '</div><div class="full"><label class="nx-lbl" for="leCom">Comments</label><textarea class="nx-ta" id="leCom">' + esc(r.comments || '') + '</textarea></div></div>',
        buttons: [{ label: 'Cancel', close: true }, { label: 'Save', primary: true, run: async m => {
          const nm = $('#leName', m.el).value.trim(), d = $('#leDate', m.el).value, em = $('#leEmail', m.el).value.trim();
          if (!nm && !nmFix) throw new Error('Student name is required.');
          if (!d) throw new Error('Date is required.');
          if (d > sydToday()) throw new Error('The date cannot be in the future.');
          if (!emFix && em && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) throw new Error('That email does not look right.');
          const patch = { received_on: d, receiver: $('#leRecv', m.el).value, comments: $('#leCom', m.el).value.trim() || null };
          if (!nmFix) patch.student_name = nm;
          if (!emFix) patch.email = em || null;
          /* the qualification is only sent when there is one to set or clear, so an old receipt left blank is not touched. The flag itself (qualification_mismatch) is worked out by the database. */
          const qv = $('#leQual', m.el).value || null;
          if (!qv && r.qualification_id) throw fieldError('#leQual', 'Choose which logbook this is for.');   /* a receipt that has one cannot go back to blank */
          let off = false;
          if (qv && qv === r.qualification_id) { /* the logbook did not change (only a comment, date or receiver): leave what was originally given as it was, so the flag still describes that moment */ }
          else if (qv || r.qualification_id) {
            patch.qualification_id = qv; patch.sent_qualification_id = null; patch.sent_source = null;
            if (qv && r.student_id) { let it = null; try { it = lbPick(await lbExpected(r.student_id), qv); } catch (x) {} if (it) { patch.sent_qualification_id = it.q; patch.sent_source = it.source; off = it.q !== qv; } }
            else if (qv) { patch.sent_qualification_id = r.sent_qualification_id || null; patch.sent_source = r.sent_source || null; }   /* not linked to a student: nothing new to check against */
          }
          await upd('nex_logbook_receipts', 'id=eq.' + encodeURIComponent(r.id), patch);
          toast(off ? 'Receipt updated. This is not the logbook that was given.' : 'Receipt updated'); await reload();
        } }] });
      if (keep) Object.keys(keep).forEach(id => { const x = $('#' + id, m_.el); if (x && !x.disabled) x.value = keep[id]; });
      if (!r.student_id) return;
      const done = () => { m_.close(); reload(); };
      const link = { table: 'nex_logbook_receipts', id: r.id, sid: r.student_id, noun: 'receipt', who: r.student_name, done,
        /* "the logbook that was given" was checked against the old person: check it again against the new one */
        reset: async st => { let it = null; if (st && r.qualification_id) { try { it = lbPick(await lbExpected(st.id), r.qualification_id); } catch (x) {} } return { sent_qualification_id: it ? it.q : null, sent_source: it ? it.source : null }; } };
      const on = (k, fn_) => { const x = $('[data-ct="' + k + '"]', m_.el); if (x) x.onclick = fn_; };
      on('change', () => ctChangeLink(link));
      on('remove', () => ctRemoveLink(link));
      on('edit', () => editRecord(r.student_id, async () => {
        const typed = {};
        ['leDate', 'leRecv', 'leQual', 'leName', 'leEmail', 'leCom'].forEach(id => { const x = $('#' + id, m_.el); if (x && !x.disabled) typed[id] = x.value; });
        await reload();
        m_.close(); editRow(LB.rows.find(x => x.id === r.id), typed);
      }));
    };
    const delRow = async r => {
      if (!r || !ME.admin) return;
      if (!(await confirmBox('Delete this receipt?', r.student_name + ' · ' + fmtDate(r.received_on) + '. This cannot be undone, but it stays in the audit history.', 'Delete', true))) return;
      await api('nex_logbook_receipts?id=eq.' + encodeURIComponent(r.id), { method: 'DELETE' });
      toast('Receipt deleted'); await reload();
    };
    /* a submit error: shown above the Save button (inline) and in a dialog. Cleared on each new try. */
    const lbErr = msg => { const b = $('#lbErr'); if (b) { b.textContent = msg || ''; b.hidden = !msg; } };
    f.onsubmit = async e => {
      e.preventDefault();
      if (save.disabled) return;
      lbErr('');
      try {
        const nm = $('#lbName').value.trim(), em = $('#lbEmail').value.trim(), d = $('#lbDate').value, st = lk.get();
        if (!nm) { $('#lbName').focus(); throw new Error('Student name is required.'); }
        if (!d) { $('#lbDate').focus(); throw new Error('Date is required.'); }
        if (d > sydToday()) { $('#lbDate').focus(); throw new Error('The date cannot be in the future.'); }
        if (em && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) { $('#lbEmail').focus(); throw new Error('That email does not look right.'); }
        const qv = qSel.value;
        if (!qv) { qSel.focus(); throw new Error('Choose which logbook this is for.'); }
        const dupe = LB.rows.find(r => r.received_on === d && ((st && r.student_id === st.id) || (!st && [r.student_name, r.entered && r.entered.student_name].some(x => ctLow(x) === ctLow(nm)))));
        if (dupe && !(await confirmBox('Already recorded', nm + ' already has a receipt on ' + fmtDate(d) + ', received by ' + (dupe.receiver || 'someone') + '. Add another?', 'Add another'))) return;
        save.disabled = true; save.classList.add('busy');
        /* worked out again now, so a logbook recorded a minute ago counts. Nobody found: nothing to check against, so both stay empty. */
        let it = null; if (st) { try { it = lbPick(await lbExpected(st.id), qv); } catch (x) {} }   /* if the check itself fails, the receipt still saves, just unchecked */
        await ins('nex_logbook_receipts', { received_on: d, student_id: st ? st.id : null, student_name: nm, email: em || null, receiver: $('#lbRecv').value, comments: $('#lbCom').value.trim() || null, qualification_id: qv, sent_qualification_id: it ? it.q : null, sent_source: it ? it.source : null }, true);
        toast('Logbook receipt saved' + (st ? ' and added to ' + fullName(st) + '’s activity' : '') + (it && it.q !== qv ? '. This is not the logbook that was given.' : ''));
        $('#lbName').value = ''; $('#lbEmail').value = ''; $('#lbCom').value = ''; lk.clear(); qReset(); $('#lbName').focus();
        await reload();
      } catch (err) { const msg = err.message || 'Could not save the receipt.'; lbErr(msg); showError(msg); }
      finally { save.disabled = false; save.classList.remove('busy'); }
    };
    $('#lbSearch').oninput = e => { LB.q = e.target.value; paint(); };
    $('#lbMine').onchange = e => { LB.mine = e.target.checked; paint(); };
    $('#lbDays').onchange = async e => { LB.days = e.target.value; await reload(); };
    $('#lbRefresh').onclick = reload;
    paint();
  });
  const me = ME.name || '';
  return pageHead('notebook', 'Staff', 'Logbook receipts', '') +
    '<div class="nx-card"><div class="nx-card-h"><div><h3>Record a logbook</h3><div class="nx-muted">Type the student’s name or email. If they are in Yatra the receipt is added to their Activity.</div></div></div><div class="nx-card-b">' +
    '<form id="lbForm" novalidate><div class="nx-form">' +
    '<div><label class="nx-lbl" for="lbName">Student name *</label><input class="nx-in" id="lbName" autocomplete="off"></div>' +
    '<div><label class="nx-lbl" for="lbEmail">Email address</label><input class="nx-in" id="lbEmail" type="email" autocomplete="off"></div>' +
    '<div class="full">' + idBoxHtml('') + '</div>' +
    '<div><label class="nx-lbl" for="lbDate">Date received *</label><input class="nx-in" type="date" id="lbDate" max="' + sydToday() + '" value="' + sydToday() + '"></div>' +
    '<div><label class="nx-lbl" for="lbRecv">Logbook receiver</label><select class="nx-sel" id="lbRecv">' + lbOpts(staff, me) + '</select></div>' +
    '<div class="full"><label class="nx-lbl" for="lbQual">Logbook received for *</label><select class="nx-sel" id="lbQual" aria-describedby="lbQualHint" aria-required="true">' + lbQualOpts('') + '</select><div class="nx-help" id="lbQualHint" aria-live="polite"></div>' +
    /* always on the page and empty until needed, so a screen reader announces the warning when it appears */
    '<div id="lbQualLive" role="status" aria-live="polite"><div class="nx-warnbox" id="lbQualFlag" style="display:none;margin-top:8px"></div></div></div>' +
    '<div class="full"><label class="nx-lbl" for="lbCom">Comments</label><textarea class="nx-ta" id="lbCom" placeholder="Optional. Anything the next person should know."></textarea></div>' +
    '</div><div class="nx-err" id="lbErr" role="alert" hidden></div><div class="nx-btnrow" style="margin-top:14px"><button class="nx-btn primary" id="lbSave" type="submit">' + ico('check') + 'Save receipt</button></div></form></div></div>' +
    '<div class="nx-card"><div class="nx-toolbar" style="border-top:0"><input class="nx-in sm" id="lbSearch" type="search" placeholder="Search name, email, logbook, comments" aria-label="Search logbook receipts" value="' + esc(LB.q) + '">' +
    '<select class="nx-sel sm" id="lbDays" aria-label="Period"><option value="30"' + (LB.days === '30' ? ' selected' : '') + '>Last 30 days</option><option value="60"' + (LB.days === '60' ? ' selected' : '') + '>Last 60 days</option><option value="180"' + (LB.days === '180' ? ' selected' : '') + '>Last 6 months</option><option value="all"' + (LB.days === 'all' ? ' selected' : '') + '>All</option></select>' +
    '<label class="nx-check"><input type="checkbox" id="lbMine"' + (LB.mine ? ' checked' : '') + '> Received by me</label><span class="nx-muted" id="lbCount"></span><span class="nx-grow"></span><button class="nx-btn sm" id="lbRefresh" type="button">' + ico('refresh') + 'Refresh</button></div><div id="lbTable"></div></div>';
});
