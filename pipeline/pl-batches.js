'use strict';
/* pl-batches.js · Yatra · Placement batches: a batch is a start date (made behind the scenes), each aged care is a card with AM / PM / Night quotas,
   and students are placed on a card with a shift. The Batches tab lists the cards; a card opens its own page (#/placement/aged-care/<id>).
   One of the Yatra files loaded by nex.html (list and order: PL_FILES in the loader). All of them share one global scope.

   Rules (the database enforces them too; see migration nex_placement_batches):
   - a student needs at least the "placement_min_paid" amount received (default $500) before going in a batch; hub admins are exempt
   - one live place per person per batch; withdrawing frees the place
   - quotas are a guide: going over shows in red but does not block
   - missing placement documents are flagged (a red pill, and asked about when placing) but do not stop anyone (scripts/sql/placement-docs-flag-only.sql); the 3-week wait counts from the day the last one arrived
   - only hub admins can delete a batch or a card */
const BT_TAB1 = 'confirmed';   /* the first tab on an aged care's page, and the one it opens on */
const BT = { min: null, past: false, tab: BT_TAB1, roster: '' };   /* roster: the card whose roster is open */
const BT_OFF = ['withdrawn', 'cancelled', 'denied', 'not_accommodated', 'rejected'];   /* placements that no longer use a place */
const BT_SHIFTS = [['am', 'AM'], ['pm', 'PM'], ['night', 'Night']];
/* the shifts a student can be put on for this aged care: only the ones it has places for (quota above 0). keep: a shift the student
   is already on stays in the list so an edit doesn't silently change it. Others confirmed has no quotas, so every shift. */
const btShiftsFor = (card, keep) => (!card || card.is_others) ? BT_SHIFTS : BT_SHIFTS.filter(([k]) => (+card['quota_' + k] || 0) > 0 || k === keep);
const BT_NO_SHIFTS = 'This aged care has no places on any shift yet. Add places with Edit details first.';
const BT_SHIFT_L = { am: 'AM', pm: 'PM', night: 'Night' };
const BT_WAIT_DAYS = 21;
const BT_LOGBOOK = [{ id: 'not_scheduled', label: 'Not scheduled' }, { id: 'scheduled', label: 'Scheduled' }, { id: 'sent', label: 'Sent' }];

/* ---------- confirmation: is the student going? (separate from the placement stage) ---------- */
const BT_CONF = [['confirmed', 'Confirmed'], ['not_confirmed', 'Not Confirmed'], ['didnt_agree', "Didn't Agree"]];
const BT_CONF_L = { not_confirmed: 'Not Confirmed', confirmed: 'Confirmed', didnt_agree: "Didn't Agree" };
const btConf = p => (p && BT_CONF_L[p.confirmation]) ? p.confirmation : 'not_confirmed';
/* Withdrawn can only be picked once the student is Confirmed. A placement that is already withdrawn keeps showing it. */
function btStageOptions(p) { return opts('placement_stage', true).filter(o => o.key !== 'withdrawn' || btConf(p) === 'confirmed' || (p || {}).status === 'withdrawn'); }
/* the reason box in an edit form: it only shows while Stage is Withdrawn */
const btReasonField = p => ({ k: 'withdrawn_reason', label: 'Reason for withdrawal', type: 'textarea', value: (p || {}).withdrawn_reason, full: true, placeholder: 'Why is this student withdrawing?' });
function btWireReason(m, p) {
  const st = $('#f_status', m.el), ta = $('#f_withdrawn_reason', m.el); if (!st || !ta) return;
  const box = ta.parentElement, sync = () => { const on = st.value === 'withdrawn', focus = () => { if (on && (p || {}).status !== 'withdrawn' && st.value === 'withdrawn') { try { ta.focus(); } catch (e) {} } };
    try { if (typeof boxToggle === 'function') { boxToggle(box, on, focus); return; } } catch (e) {}   /* eases open and shut (pl-motion.js); without it, it snaps as before */
    box._nxAnim = null; box.style.overflow = ''; box.inert = false; box.style.display = on ? '' : 'none'; focus(); };
  st.addEventListener('change', sync); box.style.display = st.value === 'withdrawn' ? '' : 'none';
}
/* run on Save: Withdrawn needs a Confirmed student and a reason; any other stage clears the reason */
function btWithdrawCheck(p, v, noGate) {
  if (v.status === 'withdrawn') {
    if (!noGate && (p || {}).status !== 'withdrawn' && btConf(p) !== 'confirmed') throw fieldError('status', 'A student can only be withdrawn after they are Confirmed.');
    if (!(v.withdrawn_reason || '').trim()) throw fieldError('withdrawn_reason', 'Write the reason this student is withdrawing.');
    v.withdrawn_reason = v.withdrawn_reason.trim();
  } else v.withdrawn_reason = null;
  return v;
}
/* the Withdraw button: asks for the reason first, then frees the place */
function btWithdraw(p, who, done, noGate) {
  if (!p) return;
  if (!noGate && btConf(p) !== 'confirmed') { toast('A student can only be withdrawn after they are Confirmed.', true); return; }
  openModal({ title: 'Withdraw ' + (who || 'this student'),
    body: '<div class="nx-form"><div class="full"><label class="nx-lbl" for="wd_reason">Reason for withdrawal *</label><textarea class="nx-ta" id="wd_reason" placeholder="Why is this student withdrawing?"></textarea><div class="nx-help">Their place is freed once you press Withdraw.</div></div></div>',
    buttons: [{ label: 'Cancel', close: true }, { label: 'Withdraw', primary: true, run: async m => {
      const reason = ($('#wd_reason', m.el).value || '').trim();
      if (!reason) throw fieldError('#wd_reason', 'Write the reason first.');
      await upd('nex_placements', 'id=eq.' + p.id, { status: 'withdrawn', withdrawn_reason: reason }); toast('Withdrawn'); await done();
    } }] });
}

/* Remove: the student was put on this card by mistake. It is not a withdrawal and not "Didn't agree": the placement goes and they are back on the unassigned list.
   Not offered once the placement is under way (started, past its start day, or a logbook was handed over): that is Withdraw. nex_placement_unassign checks all of it again. */
function btCanRemove(p, card, start, today, handout) {
  return btLive(p) && !card.is_others && btConf(p) !== 'didnt_agree' && !['started', 'completed'].includes(p.status) && !p.archived_at && (p.start_date || start) >= today && !handout;
}
function btRemove(p, card, who, done) {
  if (!p) return;
  const name = who || 'this student', lost = [btConf(p) === 'confirmed' ? 'Confirmed mark' : '', (p.note || '').trim() ? 'note' : ''].filter(Boolean).join(' and ');
  const m = openModal({ title: 'Remove ' + name, hold: true, noFocus: true,
    body: '<p style="margin:0">Remove ' + esc(name) + ' from ' + esc(btCardName(card)) + '? Use this if they were added by mistake. They go back to the unassigned list. This is not a withdrawal.</p>' +
      (lost ? '<p style="margin:10px 0 0"><b>Their ' + lost + ' on this card will be lost.</b></p>' : ''),
    buttons: [{ label: 'Cancel', close: true }, { label: 'Remove', primary: true, run: async () => {
      let r;
      try { r = await (await api('rpc/nex_placement_unassign', { method: 'POST', body: { p_id: p.id, p_card: card.id, p_confirmation: p.confirmation, p_status: p.status } })).json(); }
      catch (e) { if (e && e.status === 404) throw new Error('Remove is not switched on yet. Nothing was changed.'); throw e; }   /* the message shows in this dialog and the row stays */
      toast((who || 'Student') + ' removed' + (r && r.still_placed ? '. They still have another placement.' : '')); await done();
    } }] });
  setTimeout(() => { const c = $('.modal-f .nx-btn', m.el); if (c && !m.gone) c.focus(); }, 30);   /* start on Cancel, so the keyboard and screen readers are in the dialog */
}

/* Copy emails: the students of one shift on the tab being looked at, ready to paste into an email. Anyone with no email on their record is named, so nobody is missed. */
function btEmails(list) {
  const have = [], none = [];
  list.forEach(p => { const s = btStudent(p); if (!s) return; const e = String(s.email || '').trim().toLowerCase(); if (!e) none.push(fullName(s)); else if (!have.includes(e)) have.push(e); });
  return { have, none };
}
/* ---------- roster (optional): the days each student can do ----------
   Behind "Roster (optional)" in the Details bar of an aged care's page, closed until pressed. One row per student going, by shift, with Mon to Sun to tick.
   Saved on the placement (avail_days, scripts/sql/placement-roster-days.sql): 7 characters, Monday first, null = not asked yet. Nothing else in Yatra goes by it. */
const RG_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const rgBtn = open => open ? 'Close roster' : ico('plus') + 'Roster (optional)';
/* want: the days pressed but not saved yet, by placement: 7 places, null = not pressed. Only what this person pressed is put on top of what is saved, so two people can tick the same student.
   live: the students on the page now. wait: how long after the last press it saves, so a run of ticks is one save */
const RG = { want: new Map(), busy: new Set(), live: [], wait: 800 };
const rgRead = v => /^[01]{7}$/.test(v || '') ? v : '';
const rgMix = (v, ch) => { const t = (rgRead(v) || '0000000').split('').map((c, i) => ch && ch[i] != null ? ch[i] : c).join(''); return t === '0000000' ? '' : t; };
const rgDays = p => rgMix(p.avail_days, RG.want.get(p.id));
const rgReady = places => !places.length || 'avail_days' in places[0];   /* the column is there */
/* the students in the order of the day, then by name */
function rgGroups(card, live) {
  const on = live.filter(p => btHolds(p) && btStudent(p)), nm = p => fullName(btStudent(p)).toLowerCase();
  return BT_SHIFTS.concat([['', 'No shift']]).map(([k, l]) => ({ k, l, time: k ? acSlot(card, k).replace(' – ', ' to ') : '', quota: k ? card['quota_' + k] || 0 : 0, list: on.filter(p => (BT_SHIFT_L[p.shift] ? p.shift : '') === k).sort((a, b) => nm(a).localeCompare(nm(b))) })).filter(g => g.list.length);
}
const rgSum = groups => RG_DAYS.map((d, i) => groups.reduce((t, g) => t + g.list.filter(p => rgDays(p)[i] === '1').length, 0));
/* one save at a time for each student. It saves only over the days this page last read: if someone else changed them first, theirs are read and the pressed days go on top.
   Sent straight to the database, not with upd(), so the Undo of another change can never take a tick back */
async function rgSave(id) {
  if (RG.busy.has(id)) return; RG.busy.add(id); let theirs = false;
  try {
    while (RG.want.has(id)) {
      let seen; do { seen = RG.want.get(id).join(); await new Promise(r => setTimeout(r, RG.wait)); } while (RG.want.get(id).join() !== seen);   /* still pressing */
      const ch = RG.want.get(id).slice(), on = RG.live.find(p => p.id === id); let was = on ? rgRead(on.avail_days) : '', ok = false, next = '';
      for (let i = 0; i < 4 && !ok; i++) {
        next = rgMix(was, ch);
        ok = next === was || (await (await api('nex_placements?id=eq.' + id + '&avail_days=' + (was ? 'eq.' + was : 'is.null'), { method: 'PATCH', body: { avail_days: next || null }, headers: { Prefer: 'return=representation' } })).json()).length > 0;
        if (!ok) { const now = (await sel('nex_placements', 'select=id,avail_days&id=eq.' + id))[0]; if (!now) throw new Error('This placement is no longer here.'); was = rgRead(now.avail_days); theirs = true; }
      }
      if (!ok) throw new Error('You may not have permission to change it.');
      const p = RG.live.find(x => x.id === id); if (p) p.avail_days = next || null;
      const left = RG.want.get(id).map((v, i) => v === ch[i] ? null : v); if (left.some(v => v != null)) RG.want.set(id, left); else RG.want.delete(id);
    }
  } catch (e) { RG.want.delete(id); theirs = true; toast('Those days did not save. ' + e.message, true); }
  finally { RG.busy.delete(id); }
  if (theirs && $('#acRosterB')) render();   /* show what is really saved */
}
const rgHead = (card, start) => [btCardName(card), 'Date of induction: ' + btDate(card.orientation_on || start)];
/* the same table for a spreadsheet: name, phone, email, 7 days; a shift is a row of its own */
function rgTable(card, start, groups, yes) {
  const out = rgHead(card, start).map(x => [x]).concat([['Student', 'Phone', 'Email'].concat(RG_DAYS)]);
  groups.forEach(g => { out.push([[g.l, g.time].filter(Boolean).join(' ')]); g.list.forEach(p => { const s = btStudent(p), d = rgDays(p); out.push([fullName(s), s.phone ? fmtPhone(s.phone) : '', s.email || ''].concat(RG_DAYS.map((x, i) => d[i] === '1' ? yes : ''))); }); });
  return out;
}
async function rgCopy(card, start, groups) {
  const t = rgTable(card, start, groups, '✓'), text = t.map(r => r.map(c => String(c).replace(/[\t\r\n]+/g, ' ')).join('\t')).join('\n');
  const html = '<table border="1" style="border-collapse:collapse">' + t.map(r => '<tr>' + (r.length === 1 ? '<td colspan="10"><b>' + esc(r[0]) + '</b></td>' : r.map((c, i) => '<td' + (i > 2 ? ' style="text-align:center' + (c === '✓' ? ';background:#c6efce' : '') + '"' : '') + '>' + esc(c) + '</td>').join('')) + '</tr>').join('') + '</table>';
  try {
    if (typeof ClipboardItem === 'function' && navigator.clipboard.write) await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }) })]);
    else await navigator.clipboard.writeText(text);
    toast('Roster copied. Paste it into a sheet or an email.', false, false);
  } catch (e) { toast('Your browser did not let Yatra copy. Use Download for Excel.', true); }
}
function rgDownload(card, start, groups) {
  const a = document.createElement('a'), url = URL.createObjectURL(new Blob(['\ufeff' + rgTable(card, start, groups, 'Yes').map(r => r.map(csvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  a.href = url; a.download = 'roster-' + btCardName(card).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-' + start + '.csv'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function rgHtml(card, start, live) {
  const groups = rgGroups(card, live), can = canPlc(), off = can ? '' : ' disabled title="' + LOCK.placement + '"';
  const head = '<div class="nx-card-h"><div><h3>Roster</h3><div class="nx-muted">' + esc(rgHead(card, start)[1]) + '</div></div>' + (groups.length ? '<div class="nx-btnrow"><button type="button" class="nx-btn sm" id="rgCopy">' + ico('copy') + 'Copy table</button><button type="button" class="nx-btn sm" id="rgDl">Download for Excel</button></div>' : '') + '</div>';
  if (!groups.length) return '<div class="nx-card" id="acRoster">' + head + '<div class="nx-help" style="padding:12px 16px 16px">Nobody is placed here yet. Add a student below and they show here.</div></div>';
  return '<div class="nx-card" id="acRoster">' + head + '<div class="nx-tablewrap"><table class="nx-table auto tight rg"><thead><tr><th>Student</th><th>Phone</th><th>Email</th>' + RG_DAYS.map(d => '<th class="rg-d">' + d + '</th>').join('') + '</tr></thead>' +
    groups.map(g => '<tbody><tr class="rg-sh"><td colspan="10"><b>' + g.l + '</b> <span class="nx-muted">' + esc([g.time, g.quota ? g.list.length + ' of ' + g.quota + ' students' : g.list.length + (g.list.length === 1 ? ' student' : ' students')].filter(Boolean).join(' · ')) + '</span></td></tr>' +
      g.list.map(p => { const s = btStudent(p), d = rgDays(p), n = fullName(s); return '<tr data-rg="' + p.id + '"><td><a class="ac-name" href="#/students/' + s.id + '"><b>' + esc(n) + '</b></a> <span class="nx-pill warn rg-ask"' + (d ? ' hidden' : '') + '>Not asked yet</span></td><td class="nx-nw">' + esc(fmtPhone(s.phone) || '–') + '</td><td>' + esc(s.email || '–') + '</td>' +
        RG_DAYS.map((x, i) => '<td class="rg-d"><label><input type="checkbox" data-d="' + i + '"' + (d[i] === '1' ? ' checked' : '') + off + ' aria-label="' + esc(n + ', ' + x) + '"></label></td>').join('') + '</tr>'; }).join('') + '</tbody>').join('') +
    '<tfoot><tr><td colspan="3" class="nx-muted">Students available</td>' + rgSum(groups).map(n => '<td class="rg-d"><b>' + n + '</b></td>').join('') + '</tr></tfoot></table></div><div class="nx-help" style="padding:8px 16px 14px">' + (can ? 'Tick the days each student can do. It saves by itself.' : 'The Placement team ticks the days each student can do.') + '</div></div>';
}
function rgBind(card, start, live) {
  RG.live = live; const box = $('#acRoster'); if (!box) return; const now = () => rgGroups(card, live), cp = $('#rgCopy'), dl = $('#rgDl');
  if (cp) cp.onclick = () => rgCopy(card, start, now()); if (dl) dl.onclick = () => rgDownload(card, start, now());
  box.onchange = e => {
    const c = e.target.closest('input[data-d]'), tr = c && c.closest('tr[data-rg]'); if (!tr) return; const p = live.find(x => x.id === tr.dataset.rg); if (!p) return;
    const ch = (RG.want.get(p.id) || Array(7).fill(null)).slice(); ch[Number(c.dataset.d)] = c.checked ? '1' : '0'; RG.want.set(p.id, ch);
    $('.rg-ask', tr).hidden = !!rgDays(p); const n = rgSum(now()); $$('tfoot .rg-d b', box).forEach((b, i) => { b.textContent = n[i]; });
    rgSave(p.id);
  };
}
async function btCopyEmails(list) {
  const { have, none } = btEmails(list), miss = none.length ? ' No email on record for ' + none.join(', ') + '.' : '';
  if (!have.length) { errorModal(miss.trim() || 'There is nobody here yet.', 'No emails to copy'); return; }
  const text = have.join(', ');
  try { await navigator.clipboard.writeText(text); }
  catch (e) {   /* the browser refused: show them, already selected */
    const m = openModal({ title: 'Copy these emails', body: '<label class="nx-lbl" for="cpeT">Press Ctrl+C (or hold and Copy on a phone)</label><textarea class="nx-ta" id="cpeT" readonly rows="5">' + esc(text) + '</textarea>' + (miss ? '<div class="nx-help">' + esc(miss.trim()) + '</div>' : ''), noFocus: true, buttons: [{ label: 'Close', close: true }] });
    setTimeout(() => { const t = $('#cpeT', m.el); if (t) { t.focus(); t.select(); } }, 40); return;
  }
  toast('Copied ' + have.length + (have.length === 1 ? ' email.' : ' emails.') + miss, false, false);
}

const btLive = p => !BT_OFF.includes(p.status);
/* does this placement hold a place? Didn't Agree does not: the student is back on the Ready list, and the row only stays as history. Same rule as nex_placement_holds in the database. */
const btHolds = p => btLive(p) && btConf(p) !== 'didnt_agree';
function btDate(d) { return d ? new Date(d + 'T12:00:00').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: TZ }) : ''; }
function btAddDays(d, n) { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }
async function btMin() {
  if (BT.min != null) return BT.min;
  try { BT.min = Number(await (await api('rpc/nex_placement_min_paid', { method: 'POST', body: {} })).json()); } catch (e) { BT.min = 500; }
  if (!(BT.min >= 0)) BT.min = 500;
  return BT.min;
}
/* the day an aged care actually starts: its own date when it has one (holidays), otherwise the batch's */
const btStart = (batch, card) => (card && card.starts_on) || batch.starts_on;
function btCardName(c) { return c.is_others ? 'Others confirmed' : ((c.nex_facilities || {}).name || '(aged care)'); }
function btCount(places, cardId, shift) { return places.filter(p => p.batch_facility_id === cardId && btHolds(p) && (!shift || p.shift === shift)).length; }
function btStudent(p) { return (p.nex_enrolments || {}).nex_students || null; }
function btRefresh() { const b = $('#plBody'); if (b && PL.tab === 'batches') return renderBatches(b, null).catch(e => { b.innerHTML = empty('Could not load', e.message); }); }

/* ---------- the Batches tab: one card per aged care, soonest start first ----------
   Nobody makes a batch by hand any more. "Add aged care" picks an aged care and its orientation date, which is also the placement start; the batch for that day
   (the thing placements and the database rules hang on) is found or created behind the scenes. */
function btTime(t) { const m = /^(\d{1,2}):(\d{2})/.exec(t || ''); if (!m) return ''; const h = +m[1]; return (h % 12 || 12) + (m[2] === '00' ? '' : ':' + m[2]) + ' ' + (h >= 12 ? 'PM' : 'AM'); }
function btShort(d) { return d ? new Date(d + 'T12:00:00').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: TZ }) : ''; }
function btParts(d) { const x = new Date(d + 'T12:00:00'); return { mon: x.toLocaleDateString('en-AU', { month: 'short', timeZone: TZ }), day: x.toLocaleDateString('en-AU', { day: 'numeric', timeZone: TZ }), wd: x.toLocaleDateString('en-AU', { weekday: 'short', timeZone: TZ }) }; }
/* how close the start is: the colour of the card and the line under the name */
function acWhen(start, today) {
  const n = Math.round((new Date(start + 'T12:00:00Z') - new Date(today + 'T12:00:00Z')) / 864e5), pl = k => k + (k === 1 ? ' day' : ' days');
  if (n > 7) return { tone: 'later', text: 'Starts in ' + pl(n) };
  if (n > 1) return { tone: 'soon', text: 'Starts in ' + pl(n) };
  if (n === 1) return { tone: 'soon', text: 'Starts tomorrow' };
  if (n === 0) return { tone: 'now', text: 'Starts today' };
  if (n >= -14) return { tone: 'now', text: 'Started ' + pl(-n) + ' ago' };
  return { tone: 'past', text: 'Started ' + pl(-n) + ' ago' };
}
/* the shifts of a card that has places (or a time saved): these are the ones the form asks about and the page talks about */
const acHas = (c, k) => (+c['quota_' + k] || 0) > 0;
const acDiffer = c => c.orientation_same === false;   /* No on "Orientation at the same time for all shifts?" */
/* '7 AM – 3 PM', or '' when no time is saved for that shift */
function acSlot(c, k) { const a = btTime(c[k + '_start']), z = btTime(c[k + '_end']); return a && z ? a + ' – ' + z : ''; }
/* when orientation is for one shift: its own time when they differ, otherwise the one time */
const acOrientAt = (c, k) => btTime(acDiffer(c) ? c['orientation_' + k] : c.orientation_time);
/* every shift time on one line; a card made before the time boxes shows what was typed */
function acShifts(c) { return BT_SHIFTS.map(([k, l]) => acSlot(c, k) ? l + ' ' + acSlot(c, k) : '').filter(Boolean).join(' · ') || c.shift_note || ''; }
function acOrientTimes(c) { return acDiffer(c) ? BT_SHIFTS.map(([k, l]) => acOrientAt(c, k) ? l + ' ' + acOrientAt(c, k) : '').filter(Boolean).join(', ') : btTime(c.orientation_time); }
function acOrient(c) { const t = [c.orientation_on ? btShort(c.orientation_on) : '', acOrientTimes(c)].filter(Boolean).join(' · '); return t || c.orientation_note || ''; }
async function btBatchFor(date) {   /* the batch that starts on this day (made when it does not exist yet) */
  const f = (await sel('nex_batches', 'select=*&starts_on=eq.' + date))[0];
  return f || await ins('nex_batches', { starts_on: date });
}
function acDateTile(start, big) { const d = btParts(start); return '<span class="nx-ac-date' + (big ? ' big' : '') + '"><small>' + esc(d.mon) + '</small><b>' + esc(d.day) + '</b><i>' + esc(d.wd) + '</i></span>'; }
/* the operator's logo colour (nex_facilities.brand_color); no colour set = the timing colours as before */
function acBrand(c) { const k = (c.nex_facilities || {}).brand_color; return /^#[0-9a-f]{6}$/i.test(k || '') ? ' data-brand style="--brand:' + k + '"' : ''; }
function acFact(icon, label, val) { return '<span class="nx-ac-f">' + ico(icon) + '<span><small>' + esc(label) + '</small><b' + (val ? '' : ' class="nx-muted"') + '>' + (val ? esc(val) : 'Not set') + '</b></span></span>'; }

function acCardHtml(c, places, today, asked) {
  const b = c.nex_batches, start = btStart(b, c), w = acWhen(start, today);
  const mine = places.filter(p => p.batch_facility_id === c.id && btHolds(p));
  const quota = c.quota_am + c.quota_pm + c.quota_night;
  const bars = c.is_others ? '' : BT_SHIFTS.map(([k, l]) => { const q = c['quota_' + k], n = mine.filter(p => p.shift === k).length; if (!q && !n) return '';
    return '<span class="nx-ac-sh ' + (n > q ? 'over' : (q && n === q ? 'full' : '')) + '"><span>' + l + '</span><i><u style="width:' + (q ? Math.min(100, Math.round(n / q * 100)) : 100) + '%"></u></i><b>' + n + '/' + q + '</b></span>'; }).join('');
  const nAsked = c.is_others ? 0 : ppAskedFor(b, c, asked).length;
  const nConf = mine.filter(p => btConf(p) === 'confirmed').length, nNot = mine.filter(p => btConf(p) === 'not_confirmed').length;   /* "Didn't Agree" is left out on purpose */
  const confLine = (c.is_others || !(nConf || nNot)) ? '' : '<span class="nx-bchk">' + (nConf ? '<span class="nx-pill ok">' + nConf + ' Confirmed</span>' : '') + (nNot ? '<span class="nx-pill warn">' + nNot + ' Not Confirmed</span>' : '') + '</span>';
  const pills = c.is_others ? '' :
    '<span class="nx-pill ' + (c.docs_sent_on ? 'ok' : '') + '">Docs ' + (c.docs_sent_on ? 'sent' : 'not sent') + '</span>' +
    '<span class="nx-pill ' + (c.info_sent_on ? 'ok' : '') + '">Info ' + (c.info_sent_on ? 'sent' : 'not sent') + '</span>' +
    (c.logbook ? '<span class="nx-pill ' + (c.logbook === 'sent' ? 'ok' : (c.logbook === 'scheduled' ? 'info' : 'warn')) + '">Logbook ' + esc(c.logbook.replace('_', ' ')) + '</span>' : '') +
    (nAsked ? '<span class="nx-pill accent">' + nAsked + ' asked for this</span>' : '');
  return '<button type="button" class="nx-bcard' + (c.is_others ? ' others' : '') + '" data-bf="' + c.id + '" data-tone="' + w.tone + '"' + acBrand(c) + '>' +
    '<span class="nx-ac-top">' + acDateTile(start) + '<span class="nx-ac-name"><b>' + esc(btCardName(c)) + '</b>' +
      '<small>' + esc(c.is_others ? 'Students who found their own aged care' : ((c.nex_facilities || {}).suburb || '')) + '</small><em>' + esc(w.text) + '</em></span></span>' +
    '<span class="nx-ac-body">' +
      (c.is_others ? acFact('users', 'Placed', mine.length + (mine.length === 1 ? ' student' : ' students')) :
        '<span class="nx-ac-facts">' + acFact('clock', 'Start time', btTime(c.start_time)) + acFact('calendar', 'Orientation', acOrient(c)) +
        acFact('list', 'Shift times', acShifts(c)) + acFact('users', 'Placed', mine.length + (quota ? ' of ' + quota : '')) + '</span>') +
      (bars ? '<span class="nx-ac-shifts">' + bars + '</span>' : '') + confLine +
      (pills ? '<span class="nx-bchk">' + pills + '</span>' : '') +
    '</span></button>';
}

async function renderBatches(body, stale) {
  const today = sydToday();
  const [cards, places, asked] = await Promise.all([
    sel('nex_batch_facilities', 'select=*,nex_facilities(name,suburb,brand_color),nex_batches(id,starts_on,name,note)&limit=1000'),
    sel('nex_placements', 'select=id,status,shift,batch_facility_id,confirmation&batch_facility_id=not.is.null&limit=5000'),
    sel('nex_placement_queue', 'select=*&has_placement=eq.false&hold=eq.false&want_start=gte.' + btAddDays(today, -40) + '&order=enrolment_id&limit=1000').catch(() => [])
  ]);
  if ((stale && stale()) || PL.tab !== 'batches' || !body.isConnected) return;   /* the person went to another tab while this loaded */
  const startOf = c => btStart(c.nex_batches, c);
  const othersIds = new Set(cards.filter(c => c.is_others).map(c => c.id)), othersPlaces = places.filter(p => othersIds.has(p.batch_facility_id) && btLive(p));
  cards.splice(0, cards.length, ...cards.filter(c => !c.is_others));   /* every Others confirmed card is shown as the one standing card below: those students start on their own dates */
  cards.sort((a, b) => startOf(a).localeCompare(startOf(b)) || (a.is_others - b.is_others) || btCardName(a).localeCompare(btCardName(b)));
  /* a card stays through its start day, then it is chopped off this page: the students who started are in the Started placement tab */
  const upcoming = cards.filter(c => startOf(c) >= today);
  const live = places.filter(btHolds).length, nCare = upcoming.length;
  const head = '<div class="nx-toolbar" style="border-top:0">' +
    '<span class="nx-muted">' + nCare + (nCare === 1 ? ' aged care' : ' aged cares') + ' starting today or coming up · ' + live + ' students placed in all</span>' +
    '<span class="nx-btnrow" style="margin-left:auto">' +
    '<button class="nx-btn sm primary" id="btAdd">' + ico('plus') + 'Add aged care</button></span></div>';
  const grid = '<div class="nx-bgrid">' + othersCardHtml(othersPlaces, today) + upcoming.map(c => acCardHtml(c, places, today, asked)).join('') + '</div>' + (upcoming.length ? ''
    : '<div class="nx-card-b">' + empty('Nothing coming up', 'Add an aged care and its orientation date. Each one gets its own card, and you add students inside it.', '<button class="nx-btn primary" id="btAdd2">' + ico('plus') + 'Add aged care</button>') + '</div>');
  body.innerHTML = head + grid;
  $('#btAdd').onclick = () => agedCareNew();
  if ($('#btAdd2')) $('#btAdd2').onclick = () => agedCareNew();
  $$('.nx-bcard', body).forEach(b => b.onclick = () => go('#/placement/aged-care/' + b.dataset.bf));
}

/* ---------- Others confirmed: students who found their own aged care ----------
   One standing card. Each student has their OWN start date (it is on their placement), so the card is not tied to a day. */
function othersCardHtml(list, today) {
  const next = list.map(p => p.start_date).filter(d => d && d >= today).sort()[0], n = list.length;
  return '<button type="button" class="nx-bcard others" data-bf="others" data-tone="later">' +
    '<span class="nx-ac-top"><span class="nx-ac-date"><small>Others</small><b>' + n + '</b><i>' + (n === 1 ? 'student' : 'students') + '</i></span><span class="nx-ac-name"><b>Others confirmed</b>' +
    '<small>Students who found their own aged care</small><em>' + (next ? 'Next start ' + esc(btShort(next)) : 'Each student has their own start date') + '</em></span></span></button>';
}
/* the Others confirmed card for the batch that starts on this day (batch and card are made when they do not exist yet) */
async function btOthersFor(date) {
  const b = await btBatchFor(date);
  let card = (await sel('nex_batch_facilities', 'select=*&is_others=eq.true&batch_id=eq.' + b.id))[0];
  if (!card) card = await ins('nex_batch_facilities', { batch_id: b.id, is_others: true });
  return { batch: b, card };
}
/* A self-placement request was just set to Request granted: ask for the start date and notes, then move the student into Others confirmed. */
function othersConfirmedAsk(r, after) {
  const s = (r.nex_enrolments || {}).nex_students, name = s ? fullName(s) : '', fac = (r.nex_facilities || {}).name || r.facility_text || '';
  if (!r.enrolment_id) { toast('Link this request to a student first. Then you can move them to Others confirmed.', true); return; }
  formModal('Move to Others confirmed', [
    { k: 'start_date', label: 'Start date', type: 'date', required: true, full: true },
    { k: 'note', label: 'Notes / Orientation', type: 'textarea', full: true, placeholder: 'Orientation date and time, who to see, anything else to remember' }
  ], async v => {
    const { batch, card } = await btOthersFor(v.start_date);
    if ((await sel('nex_placements', 'select=id,status,confirmation&enrolment_id=eq.' + r.enrolment_id + '&batch_id=eq.' + batch.id)).some(btHolds)) throw new Error('This student is already placed for that week. Open Others confirmed to change them.');
    await ins('nex_placements', { enrolment_id: r.enrolment_id, batch_id: batch.id, batch_facility_id: card.id, facility_id: r.facility_id || null, facility_text: r.facility_text || (r.nex_facilities || {}).name || null, status: 'site_date_allocated', confirmation: 'confirmed', start_date: v.start_date, note: v.note }, true);
    toast((name || 'Student') + ' moved to Others confirmed'); if (after) await after(); else render();
  }, 'Move to Others confirmed', '<div class="nx-card-b" style="padding:0 0 10px"><b>' + esc(name || 'This student') + '</b>' + (fac ? ' at <b>' + esc(fac) + '</b>' : '') + ': request granted. Each student has their own start date.</div>');
}

route(/^\/placement\/aged-care\/others$/, async () => {
  PL.tab = 'batches';
  const cards = await sel('nex_batch_facilities', 'select=id&is_others=eq.true&limit=1000'), ids = cards.map(c => c.id), today = sydToday();
  const places = ids.length ? await sel('nex_placements', 'select=*,nex_enrolments(student_id,nex_students(id,first_name,last_name))&batch_facility_id=in.(' + ids.join(',') + ')&order=start_date.asc.nullslast,created_at.asc&limit=1000') : [];
  const live = places.filter(btLive), gone = places.filter(p => !btLive(p)), next = live.map(p => p.start_date).filter(d => d && d >= today).sort()[0];
  const row = p => { const s = btStudent(p); return '<li><div>' + (s ? '<a href="#/students/' + s.id + '"><b>' + esc(fullName(s)) + '</b></a>' : '–') + ' <span class="nx-pill ' + (p.start_date && p.start_date >= today ? 'accent' : '') + '">' + (p.start_date ? 'Starts ' + esc(btDate(p.start_date)) : 'No start date') + '</span>' +
    '<small>' + esc([p.facility_text, statusLabel('placement_stage', p.status), p.note].filter(Boolean).join(' · ')) + '</small></div>' +
    '<span class="nx-btnrow"><button class="nx-btn sm" data-ed="' + p.id + '">Edit</button>' + (btLive(p) ? '<button class="nx-btn sm" data-wd="' + p.id + '">Withdraw</button>' : '') + '</span></li>'; };
  afterRender(() => {
    $('#acAdd').onclick = () => formModal('Add a student to Others confirmed', [{ k: 'start_date', label: 'Their start date', type: 'date', required: true, full: true }], async v => {
      const { batch, card } = await btOthersFor(v.start_date);
      const mine = await sel('nex_placements', 'select=*&batch_facility_id=eq.' + card.id);
      setTimeout(() => batchAddStudent(batch, card, mine, async () => { render(); }), 180);   /* after the first dialog has faded (120ms) */
    }, 'Continue');
    $$('#acStu [data-ed]').forEach(b => b.onclick = () => placementEdit(places.find(x => x.id === b.dataset.ed), { is_others: true }, async () => { render(); }));
    $$('#acStu [data-wd]').forEach(b => b.onclick = () => { const p = places.find(x => x.id === b.dataset.wd), s = btStudent(p); btWithdraw(p, s ? fullName(s) : '', async () => { render(); }, true); });   /* Others confirmed students are confirmed by nature */
  });
  return '<div class="nx-crumbs"><button type="button" class="nx-btn quiet sm nx-back" data-fb="#/placement">' + ico('back') + 'Back</button><a href="#/placement">Placement</a> / <a href="#/placement">Batches</a> / <span>Others confirmed</span></div>' +
    '<div class="nx-card nx-achead" data-tone="later"><span class="nx-ac-date big"><small>Others</small><b>' + live.length + '</b><i>' + (live.length === 1 ? 'student' : 'students') + '</i></span>' +
    '<div class="nx-achead-t"><div class="nx-eyebrow">Students who found their own aged care' + (next ? ' · next start ' + esc(btShort(next)) : '') + '</div><h1 class="nx-title">Others confirmed</h1><div class="nx-muted">Every student has their own start date. A student arrives here when their self-placement request is set to Request granted.</div></div></div>' +
    '<div class="nx-card" id="acStu"><div class="nx-card-h"><h3>Students (' + live.length + ')</h3><button type="button" class="nx-btn sm primary" id="acAdd">' + ico('plus') + 'Add student</button></div><div style="padding:6px 16px 16px">' +
    (live.length ? '<ul class="nx-list">' + live.map(row).join('') + '</ul>' : '<div class="nx-help">Nobody is here yet.</div>') +
    (gone.length ? '<details style="margin-top:10px"><summary class="nx-muted">Withdrawn or closed (' + gone.length + ')</summary><ul class="nx-list">' + gone.map(row).join('') + '</ul></details>' : '') + '</div></div>';
});

/* the fields of an aged care: used by Add (pick the aged care first) and by Edit details on its own page. One date and one time: orientation, which is also the placement start (acStartFrom on save).
   On a wide screen the form is four columns (.ac-form in nex.html); ac-half takes two of them. */
function acFields(c, adding) {
  c = c || {};
  return [].concat(...BT_SHIFTS.map(([k, l]) => [   /* one line per shift: places, then when it starts and finishes */
    { k: 'quota_' + k, label: l + ' places', type: 'number', value: c['quota_' + k] || 0, cls: 'ac-first' },
    { k: k + '_start', label: l + ' starts', type: 'time', value: c[k + '_start'] }, { k: k + '_end', label: l + ' finishes', type: 'time', value: c[k + '_end'] }]),
    c.shift_note ? [{ k: 'shift_note', label: 'Shift times typed before', value: c.shift_note, full: true, help: 'Used only while the time boxes above are empty.' }] : [], [
    { k: 'orientation_on', label: 'Orientation date', type: 'date', value: c.orientation_on || c.starts_on, required: true, cls: 'ac-half ac-first' },
    { k: 'orientation_same', label: 'Orientation at the same time for all shifts?', type: 'yesno', value: !acDiffer(c), cls: 'ac-half' },
    { k: 'orientation_time', label: 'Orientation time', type: 'time', value: c.orientation_time || (acDiffer(c) ? null : c.start_time), cls: 'ac-half ac-first' }],
    BT_SHIFTS.map(([k, l], i) => ({ k: 'orientation_' + k, label: 'Orientation time for ' + l + ' shift', type: 'time', value: c['orientation_' + k], cls: i ? '' : 'ac-first' })), [
    { type: 'help', text: 'Orientation date and time also set the placement start.' },
    { k: 'orientation_note', label: 'Orientation notes', value: c.orientation_note, placeholder: 'e.g. bring ID, meet at reception', full: true }],
    'recur_aged_care' in c ? [{ k: 'recur_aged_care', label: 'Recur aged care', type: 'yesno', value: c.recur_aged_care, full: true, help: petWords('Yes: Pip asks the person who added this card about a new intake, 2 weeks after the start.') }] : [],
    adding ? [] : [
    { k: 'docs_sent_on', label: 'Documents sent to the aged care on', type: 'date', value: c.docs_sent_on, cls: 'ac-half' }, { k: 'info_sent_on', label: 'Information sent to students on', type: 'date', value: c.info_sent_on, cls: 'ac-half' },
    { k: 'logbook', label: 'Logbook', type: 'select', options: BT_LOGBOOK, value: c.logbook, blank: 'Not set', cls: 'ac-half' },
    { k: 'note', label: 'Note', type: 'textarea', value: c.note, cls: 'ac-half' }]);
}
const btQuotas = v => { for (const k of ['quota_am', 'quota_pm', 'quota_night']) if (k in v) v[k] = Math.max(0, Math.round(v[k] || 0)); return v; };

const AC_FORM = { wide: true, cls: 'ac-form' };
const AC_SAME_DAY = 'This aged care already has a card for that date. Open it from the list.';
const AC_TAKEN = 'This aged care already has a card that was first made for that date, and it may have been moved since. Open that card and change its date instead.';   /* the database keeps one card per aged care per batch */
/* the day students start here comes from the orientation date; the start time is the orientation time */
function acStartFrom(v) { v.start_time = v.orientation_same === false ? BT_SHIFTS.map(([k]) => v['orientation_' + k]).filter(Boolean).sort()[0] || null : v.orientation_time; return v.orientation_on; }
/* the shift times and the orientation answer, checked and tidied before saving. Whatever the answer hides is cleared, so an old time can never show up later. */
function acTimes(v) {
  for (const [k, l] of BT_SHIFTS) {
    const a = v[k + '_start'], z = v[k + '_end'];
    if (!!a !== !!z) throw fieldError(k + (a ? '_end' : '_start'), 'Add when the ' + l + ' shift ' + (a ? 'finishes' : 'starts') + ' too, or clear both.');
    if (a && a === z) throw fieldError(k + '_end', 'The ' + l + ' shift starts and finishes at the same time.');
  }
  if (v.orientation_same === false) {
    const on = BT_SHIFTS.filter(([k]) => acHas(v, k)), use = on.length ? on : BT_SHIFTS;
    BT_SHIFTS.forEach(([k]) => { if (!use.some(x => x[0] === k)) v['orientation_' + k] = null; });
    if (on.length < 2) throw fieldError('orientation_same', 'Only one shift has places, or none yet. Add places first, or choose Yes.');
    const miss = use.find(([k]) => !v['orientation_' + k]); if (miss) throw fieldError('orientation_' + miss[0], 'Add the orientation time for the ' + miss[1] + ' shift.');
    v.orientation_time = null;
  } else BT_SHIFTS.forEach(([k]) => { if ('orientation_' + k in v) v['orientation_' + k] = null; });
  return v;
}
/* which orientation time boxes are shown: one for everybody, or one for each shift that has places. Follows the Yes / No buttons and the places as they are typed. */
function acWire(m) {
  const h = $('#f_orientation_same', m.el); if (!h) return;
  const box = k => { const i = $('#f_' + k, m.el); return i && i.parentElement; }, show = (k, on) => { const b = box(k); if (b) b.hidden = !on; };
  const paint = same => {
    const on = BT_SHIFTS.filter(([k]) => Number(($('#f_quota_' + k, m.el) || {}).value) > 0).map(x => x[0]);
    show('orientation_time', same); BT_SHIFTS.forEach(([k]) => show('orientation_' + k, !same && (!on.length || on.includes(k))));
  };
  m.el.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-yn="f_orientation_same"]'); if (b) { clearErr(m); paint(b.value === 'true'); } });
  BT_SHIFTS.forEach(([k]) => { const i = $('#f_quota_' + k, m.el); if (i) i.addEventListener('input', () => paint(h.value === 'true')); });
  paint(h.value === 'true');
}
/* one card per aged care per day: the day a card really starts, its own date when it was moved. except: the card being edited */
async function acDayFree(facilityId, day, except) {
  const cards = await sel('nex_batch_facilities', 'select=id,starts_on,nex_batches(starts_on)&facility_id=eq.' + facilityId + '&limit=1000');
  if (cards.some(c => c.id !== except && btStart(c.nex_batches || {}, c) === day)) throw fieldError('orientation_on', AC_SAME_DAY);
}

async function agedCareNew() {
  const [fac, recur] = await Promise.all([facilityOptions(), recurReady()]);
  if (!fac.length) { toast('There are no aged cares yet. Add one on the Facilities tab first.', true); return; }
  const f = [{ k: 'facility_id', label: 'Aged care', type: 'select', options: fac, blank: 'Choose one', required: true, full: true }].concat(acFields(recur ? { recur_aged_care: false } : {}, true));
  const m = formModal('Add an aged care', f, async v => {
    btQuotas(v); acTimes(v);
    const day = acStartFrom(v);
    await acDayFree(v.facility_id, day);   /* before the batch is made, so a refusal leaves nothing behind */
    const b = await btBatchFor(day);
    /* the day is the batch's own; a card only keeps a date of its own when it is changed later */
    try { await ins('nex_batch_facilities', Object.assign({ batch_id: b.id }, v), true); }
    catch (e) { throw e.status === 409 ? fieldError('orientation_on', AC_TAKEN) : e; }   /* someone added the same one a moment ago */
    toast('Aged care added'); btRefresh();
  }, 'Add aged care', '<div class="nx-help" style="margin:0 0 16px">You add the students afterwards, inside the card.</div>', AC_FORM);
  acWire(m);
  /* the link sits under the Aged care field. The new-facility dialog opens on top, so what was typed here is still here after Save or Cancel. */
  const fs = $('#f_facility_id', m.el); if (!fs) return;
  fs.insertAdjacentHTML('afterend', '<div class="nx-help"><button type="button" class="nx-linkbtn" id="acNewFac">Not in the list? Add a new aged care</button></div>');
  $('#acNewFac', m.el).onclick = () => { if (fs.focus) fs.focus({ preventScroll: true });   /* so the cursor comes back to the Aged care field, not to this link */
    facilityForm(null, row => { fs.add(new Option(row.name, row.id)); fs.value = row.id; clearErr(m); }); };
}

/* ---------- Recur aged care: Pip asks about the next intake (scripts/sql/aged-care-recur.sql) ----------
   A card set to Yes is due 14 days after its start. The view nex_recur_due holds the signed-in person's own due cards and decides everything except "Not yet" (recur_snooze_until), which is left out here.
   The words are fixed: nothing here uses an AI service. Until the SQL is run there is no toggle and no question. Same pattern as ctReady(): a "not there" answer is asked again after 5 minutes. */
const RECUR = { ready: false, p: null, at: 0 };
const RECUR_WAIT = 7;   /* days that Not yet hides the question */
function recurReady() {
  if (RECUR.ready) return Promise.resolve(true);
  if (RECUR.p && Date.now() - RECUR.at < 5 * 60000) return RECUR.p;
  RECUR.at = Date.now();
  return (RECUR.p = sel('nex_batch_facilities', 'select=recur_aged_care&limit=1').then(() => (RECUR.ready = true), e => { if (!e || e.status !== 400) RECUR.p = null; return false; }));
}
async function recurLoad() {
  if (ME.viewOnly || !canPlc() || !await recurReady()) return [];
  return sel('nex_recur_due', 'select=id,facility,start&or=(recur_snooze_until.is.null,recur_snooze_until.lte.' + sydToday() + ')&order=start.asc,id.asc').catch(() => []);
}
/* one question at a time, the oldest first */
function recurHtml(rows) {
  if (!rows.length) return '';
  const first = (ME.name || '').split(' ')[0], more = rows.length - 1;
  return '<div class="nx-card nx-pipask">' + petFace() + '<div><p id="pipAskT">Hi' + (first ? ' ' + esc(first) : '') + ', your recurring placement at <b>' + esc(rows[0].facility) + '</b> is coming up again. Would you like to start a new intake?</p><small>' + (more ? more + ' more after this · ' : '') + '<a href="#/placement/aged-care/' + esc(rows[0].id) + '">Open this aged care</a> to change it or turn this off</small></div>' +
    '<div class="nx-btnrow"><button type="button" class="nx-btn primary nx-touch44" id="pipYes" aria-describedby="pipAskT">Yes, start a new intake</button><button type="button" class="nx-btn nx-touch44" id="pipNo" aria-describedby="pipAskT">Not yet</button></div></div>';
}
function recurDraw(box, rows) {
  box.innerHTML = recurHtml(rows); if (!rows.length) return;
  $('#pipYes', box).onclick = () => { if (Date.now() >= (BT.rowLock || 0)) recurAsk(rows[0]); };
  $('#pipNo', box).onclick = async () => {
    if (Date.now() < (BT.rowLock || 0)) return;   /* the second press of a double click, now on the next question */
    const bs = $$('button', box); bs.forEach(b => { b.disabled = true; });
    try { await recurSnooze(rows[0]); } catch (e) { bs.forEach(b => { b.disabled = false; }); showError(e, 'Could not save that'); return; }
    BT.rowLock = Date.now() + 600; recurDraw(box, rows.slice(1));
    recurFocus(box);
  };
}
/* the button that had the focus is gone: go to the next question, or to the open tab */
function recurFocus(box) { const f = $('#pipYes', box || document) || $('#plSeg [aria-pressed="true"]'); if (f) f.focus({ preventScroll: true }); }
async function recurSnooze(r) {
  const until = btAddDays(sydToday(), RECUR_WAIT);
  await upd('nex_batch_facilities', 'id=eq.' + r.id, { recur_snooze_until: until }); toast(petName() + ' will ask again on ' + btShort(until));
}
function recurAsk(r) {
  formModal('Start a new intake', [{ k: 'start_on', label: 'New start date', type: 'date', required: true, full: true, help: 'This is also the new orientation date.' }], async v => {
    try { await api('rpc/nex_aged_care_rollover', { method: 'POST', body: { p_card: r.id, p_start: v.start_on } }); }
    catch (e) { if (e && e.status === 404) throw new Error('Starting a new intake is not switched on yet. Nothing was changed.'); throw e; }
    toast('New intake added for ' + btDate(v.start_on)); Promise.resolve(render()).then(() => setTimeout(recurFocus, 50), () => {});   /* once the dialog has closed: the page cannot take the focus before that */
  }, 'Start new intake', '<div class="nx-pipask in">' + petFace() + '<p>When does the next intake at <b>' + esc(r.facility) + '</b> start? I will copy the places, shift times and orientation time. It starts with 0 students.</p></div>');
}

/* ---------- one aged care: its own page ---------- */
route(/^\/placement\/aged-care\/([0-9a-f-]{36})$/, async m => {
  PL.tab = 'batches';   /* "Back" lands on the Batches tab */
  const id = m[1], today = sydToday();
  const card = (await sel('nex_batch_facilities', 'select=*,nex_facilities(name,suburb,address,contact_name,phone,brand_color),nex_batches(id,starts_on,name,note)&id=eq.' + id))[0];
  if (!card) return pageHead('pin', 'Placement', 'Aged care', '') + '<div class="nx-card"><div class="nx-card-b">' + empty('This aged care no longer exists', 'Someone may have removed it from the list.', '<a class="nx-btn primary" href="#/placement">Back to Batches</a>') + '</div></div>';
  const batch = card.nex_batches, fac = card.nex_facilities || {}, start = btStart(batch, card), w = acWhen(start, today);
  const [places, askedAll] = await Promise.all([
    sel('nex_placements', 'select=*,nex_enrolments(student_id,qualification_id,nex_students(id,first_name,last_name,phone,email))&batch_facility_id=eq.' + card.id + '&order=created_at.asc&limit=500'),
    card.is_others ? Promise.resolve([]) : ppAskedRows(batch)
  ]);
  const asked = card.is_others ? [] : ppAskedFor(batch, card, askedAll);
  const live = places.filter(btLive), gone = places.filter(p => !btLive(p));
  const enrIds = [...new Set(live.map(p => p.enrolment_id).filter(Boolean))];
  const docsOf = new Map((enrIds.length ? await psChunks(enrIds, c => sel('nex_placement_ready', 'select=enrolment_id,placement_docs_missing,placement_docs_missing_names&enrolment_id=in.' + inList(c))).catch(() => []) : []).map(r => [r.enrolment_id, r]));   /* what is still missing, for the red pill */
  const handouts = card.is_others ? {} : await btHandouts(live.filter(p => btConf(p) !== 'didnt_agree').map(p => p.id));   /* newest logbook handed out, by placement */
  const fact =(k, v) => '<div><dt>' + esc(k) + '</dt><dd>' + (v ? esc(v) : '<span class="nx-muted">Not set</span>') + '</dd></div>';
  const where = [fac.suburb, fac.address].filter(Boolean).join(' · '), who = [fac.contact_name, fac.phone].filter(Boolean).join(' · ');
  const shiftsLine = card.is_others ? '' : '<div class="nx-help ac-quota">' + BT_SHIFTS.map(([k, l]) => l + ' ' + live.filter(p => btHolds(p) && p.shift === k).length + ' of ' + (card['quota_' + k] || 0)).join(' · ') + '</div>';
  const cf = (p, to, label, cls) => '<button type="button" class="nx-btn sm ' + (cls || '') + '" data-cf="' + p.id + '" data-to="' + to + '">' + label + '</button>';
  /* a placement row: who (name, shift, logbook flag) on the left with the course and stage under it; the actions on the right.
     One clear next step is filled (Confirm, or Logbook collected); the rest are quiet. Withdraw is red, quiet, and set apart so it is not hit by mistake (it asks first). */
  const row = (p, grouped) => { const s = btStudent(p), c = btConf(p), on = btLive(p), who = s ? fullName(s) : '';
    const pre = (!on || card.is_others) ? '' : (c === 'not_confirmed' ? cf(p, 'confirmed', 'Confirm', 'primary') + cf(p, 'didnt_agree', "Didn't agree", 'quiet') : c === 'confirmed' ? cf(p, 'not_confirmed', 'Not confirmed', 'quiet') : cf(p, 'not_confirmed', 'Back to Not Confirmed', 'quiet'));
    /* Confirmed tab only: the course they are enrolled in, and the logbook button. A logbook that is not the enrolled one is flagged. A student with no enrolment gets no button. */
    const lg = (on && !card.is_others && c === 'confirmed' && s && p.enrolment_id) ? btLogbookState(p, handouts[p.id]) : null;
    const lb = lg ? '<button type="button" class="nx-btn sm' + (lg.given ? '' : ' primary') + '" data-lb="' + p.id + '">' + (lg.given ? 'Change logbook' : 'Logbook collected') + '</button>' : '';   /* not given yet: it is the next step, so it is the filled button */
    const post = (on && (card.is_others || c === 'confirmed')) ? '<span class="ac-sep" aria-hidden="true"></span><button type="button" class="nx-btn sm quiet ac-wd" data-wd="' + p.id + '">Withdraw</button>' : '';   /* Withdraw only shows once the student is Confirmed */
    const rm = btCanRemove(p, card, start, today, handouts[p.id]) ? '<button type="button" class="nx-btn sm quiet ac-rm" data-rm="' + p.id + '" aria-label="' + esc('Remove ' + (who || 'this student')) + '">Remove</button>' : '';   /* added by mistake: takes them off the card, back to the unassigned list */
    const rest = [card.is_others ? p.facility_text : '', statusLabel('placement_stage', p.status), p.status === 'withdrawn' && p.withdrawn_reason ? 'Reason: ' + p.withdrawn_reason : '', p.start_date && p.start_date !== start ? 'Starts ' + btDate(p.start_date) : '', p.note].filter(Boolean);
    const sub = (lg ? [lg.line] : []).concat(rest).map((t, i) => (lg && i === 0 ? '<span class="ac-course">' + esc(t) + '</span>' : esc(t))).join(' · ');
    return '<li class="ac-row"><div class="ac-who"><div class="ac-top">' + (s ? '<a class="ac-name" href="#/students/' + s.id + '"><b>' + esc(who) + '</b></a>' : '–') + (grouped !== true && BT_SHIFT_L[p.shift] ? '<span class="nx-pill info">' + esc(BT_SHIFT_L[p.shift]) + '</span>' : '') + (lg && lg.pill ? lg.pill : '') + (on ? ppMissPill(docsOf.get(p.enrolment_id)) : '') + '</div>' +
    (sub || s ? '<small class="ac-sub">' + [s ? ppPhone(s.phone) : '', sub].filter(Boolean).join(' · ') + '</small>' : '') + '</div>' +
    '<span class="nx-btnrow ac-acts" role="group" aria-label="' + esc(who ? 'Actions for ' + who : 'Actions') + '">' + lb + pre + '<button type="button" class="nx-btn sm quiet" data-ed="' + p.id + '">Edit</button>' + rm + post + '</span></li>'; };
  const tab = card.is_others ? '' : (BT.tab || BT_TAB1), shown = card.is_others ? live : live.filter(p => btConf(p) === tab);
  const tabsHtml = card.is_others ? '' : '<div class="nx-toolbar ac-tabs"><div class="nx-seg" id="acTabs">' + BT_CONF.map(([k, l]) => '<button type="button" data-ct="' + k + '" aria-pressed="' + (tab === k) + '">' + l + ' <span class="nx-count"><span class="nx-tabn">' + live.filter(p => btConf(p) === k).length + '</span></span></button>').join('') + '</div></div>';   /* one count pill per tab: a bare "(1)" in a flex button split into three boxes with gaps */
  /* one group per shift, in the order of the day; a shift with nobody in it on this tab is left out. The heading says the shift, so the rows do not */
  const byShift = list => card.is_others ? '<ul class="nx-list">' + list.map(p => row(p)).join('') + '</ul>' : BT_SHIFTS.concat([['', 'No shift']]).map(([k, l]) => { const g = list.filter(p => (BT_SHIFT_L[p.shift] ? p.shift : '') === k);
    return g.length ? '<section class="ac-shift" aria-label="' + l + '"><div class="ac-shift-h"><h4>' + l + ' <span class="nx-muted">' + [g.length + (g.length === 1 ? ' student' : ' students'), k ? acSlot(card, k) : '', k && acOrientAt(card, k) ? 'orientation ' + acOrientAt(card, k) : ''].filter(Boolean).join(' · ') + '</span></h4><button type="button" class="nx-btn sm quiet" data-cpe="' + k + '" aria-label="' + esc('Copy the emails of the ' + l + ' students on this tab') + '">' + ico('copy') + 'Copy emails</button></div><ul class="nx-list">' + g.map(p => row(p, true)).join('') + '</ul></section>' : ''; }).join('');
  const stu = '<div class="nx-card-h"><h3>Students (' + live.filter(btHolds).length + ')</h3><button type="button" class="nx-btn sm primary" id="acAdd">' + ico('plus') + 'Add student</button></div>' + shiftsLine + tabsHtml +
    '<div class="ac-body"><div id="acShown">' + (shown.length ? byShift(shown) : '<div class="nx-help">' + (live.length ? 'Nobody is in ' + BT_CONF_L[tab] + '.' : 'Nobody is placed here yet. Press + Add student to start.') + '</div>') + '</div>' +
    (asked.length ? '<h3 style="font-size:15px;margin:16px 0 4px">Asked for this aged care (' + asked.length + ')</h3><div class="nx-help">They asked for this aged care around this date. Pick a shift and add them.</div><ul class="nx-list">' + asked.map(r => '<li><div><b>' + esc(fullName(r)) + '</b> ' + (r.placement_docs_missing > 0 ? ppMissPill(r) : (r.paid_ok ? '<span class="nx-pill ok">Ready</span>' : '<span class="nx-pill bad">Needs more payment</span>')) + ' ' + ppPills(r) + '<small>' + ppPhone(r.phone) + ' · ' + esc([r.want_start ? 'Wants ' + fmtDate(r.want_start) : '', ppShiftText(r), r.want_note].filter(Boolean).join(' · ')) + '</small></div><span class="nx-btnrow"><select class="nx-sel sm" data-ashift="' + r.enrolment_id + '" aria-label="Shift">' + '<option value="">Choose a shift</option>' + btShiftsFor(card).map(([k, l]) => '<option value="' + k + '"' + (((r.pref_shifts || [])[0] || '') === k ? ' selected' : '') + '>' + l + '</option>').join('') + '</select><button type="button" class="nx-btn sm primary" data-aadd="' + r.enrolment_id + '">Add</button></span></li>').join('') + '</ul>' : '') +
    (gone.length ? '<details style="margin-top:10px"><summary class="nx-muted">Withdrawn or closed (' + gone.length + ')</summary><ul class="nx-list">' + gone.map(p => row(p)).join('') + '</ul></details>' : '') + '</div>';
  const details = card.is_others ? '<dl class="nx-facts">' + fact('Note', card.note) + '</dl>' :
    '<dl class="nx-facts">' + fact('Start date', btDate(start)) + fact('Start time', btTime(card.start_time)) + fact('Orientation', acOrient(card)) + fact('Orientation notes', card.orientation_on || acOrientTimes(card) ? card.orientation_note : '') + fact('Shift times', acShifts(card)) +
    fact('Documents sent to the aged care', card.docs_sent_on ? fmtDate(card.docs_sent_on) : '') + fact('Information sent to students', card.info_sent_on ? fmtDate(card.info_sent_on) : '') + fact('Logbook', card.logbook ? card.logbook.replace('_', ' ') : '') + fact('Note', card.note) + '</dl>';
  afterRender(() => {
    const rb = $('#acRosterB'); if (rb) {   /* opens and closes in place; nothing is read again */
      rgBind(card, start, live);
      rb.onclick = () => { const open = BT.roster !== card.id; BT.roster = open ? card.id : ''; $('#acRosterBox').innerHTML = open ? rgHtml(card, start, live) : ''; rb.innerHTML = rgBtn(open); rb.setAttribute('aria-expanded', String(open)); if (open) rgBind(card, start, live); };
    }
    $('#acAdd').onclick = () => batchAddStudent(batch, card, places, async () => { if (!card.is_others) BT.tab = 'not_confirmed'; render(); });   /* a student just added is Not Confirmed: show them */
    $('#acEdit').onclick = () => {
      const oth = card.is_others, F = card.is_others ? [{ k: 'note', label: 'Note', type: 'textarea', value: card.note, full: true }] : acFields(Object.assign({}, card, { starts_on: start }));
      const em = formModal('Edit ' + btCardName(card), F, async v => {
        btQuotas(v);
        if (!oth) {
          acTimes(v);
          const day = acStartFrom(v);
          if (day !== start) await acDayFree(card.facility_id, day, card.id);
          v.starts_on = day !== batch.starts_on ? day : null;   /* the batch's own day is stored as "no date of its own" */
        }
        await upd('nex_batch_facilities', 'id=eq.' + card.id, v); toast('Saved'); render();
      }, '', '', oth ? null : AC_FORM); if (!oth) acWire(em);
    };
    $$('[data-aadd]').forEach(b => b.onclick = async () => {
      const r = asked.find(x => x.enrolment_id === b.dataset.aadd); if (!r) return;
      const sh = $('[data-ashift="' + r.enrolment_id + '"]').value; if (!sh) { toast('Choose a shift before adding ' + fullName(r) + '.', true); return; }
      b.disabled = true;
      if (await ppPlace(batch, card, r, sh)) { BT.tab = 'not_confirmed'; render(); } else b.disabled = false;
    });
    $$('#acStu [data-cpe]').forEach(b => b.onclick = () => btCopyEmails(shown.filter(p => (BT_SHIFT_L[p.shift] ? p.shift : '') === b.dataset.cpe)));
    $$('#acStu [data-lb]').forEach(b => b.onclick = () => { const pl = places.find(x => x.id === b.dataset.lb); if (pl) btLogbookModal(pl, btStudent(pl), (pl.nex_enrolments || {}).qualification_id, async () => { render(); }, handouts[pl.id]); });
    $$('#acStu [data-ed]').forEach(b => b.onclick = () => placementEdit(places.find(x => x.id === b.dataset.ed), card, async () => { render(); }));
    /* withdraw: once saved, the dialog closes and the row fades and closes up, then the page redraws (motion: pl-motion.js) */
    $$('#acStu [data-wd]').forEach(b => b.onclick = () => { const wl = b.closest('li'); if ((wl && wl.dataset.leaving) || Date.now() < (BT.rowLock || 0)) return;   /* already on its way out, or just after another row left */
      const p = places.find(x => x.id === b.dataset.wd), s = btStudent(p); btWithdraw(p, s ? fullName(s) : '', async () => {
      BT.rowLock = Date.now() + 600;
      let lv = null; try { lv = typeof rowLeave === 'function' ? rowLeave(b.closest('li'), 'down', { delay: 60 }) : null; } catch (e) { lv = null; }
      if (lv) lv.done.then(() => render(), () => render()); else render();
    }, card.is_others); });
    /* remove: the same way out as Withdraw, and the count of the tab goes down */
    $$('#acStu [data-rm]').forEach(b => b.onclick = () => { const li = b.closest('li'); if ((li && li.dataset.leaving) || Date.now() < (BT.rowLock || 0)) return;
      const p = places.find(x => x.id === b.dataset.rm), s = btStudent(p); btRemove(p, card, s ? fullName(s) : '', async () => {
      BT.rowLock = Date.now() + 600;
      let lv = null; try { lv = typeof rowLeave === 'function' ? rowLeave(li, 0, { delay: 60 }) : null; } catch (e) { lv = null; }
      const redraw = () => render().then(() => { try { if (typeof countTick === 'function') countTick($('#acTabs [data-ct="' + btConf(p) + '"] .nx-tabn'), -1); } catch (e) {} }, () => {});
      if (lv) lv.done.then(redraw, redraw); else redraw();
    }); });
    /* confirmation: on press the row slides toward its new tab and closes up while the save runs; the new tab then gets a short tint.
       The save is never held back. If it fails the row comes back. */
    const ci = k => BT_CONF.findIndex(x => x[0] === k);
    $$('#acStu [data-cf]').forEach(b => b.onclick = async () => {
      const li = b.closest('li'), to = b.dataset.to; if ((li && li.dataset.leaving) || Date.now() < (BT.rowLock || 0)) return;   /* already on its way out, or a second press of a double click landing on the row that slid up under the pointer */
      BT.rowLock = Date.now() + 600;
      const sibs = li ? $$('[data-cf]', li) : [b]; sibs.forEach(x => { x.disabled = true; });   /* both choices on the row, so a fast second press cannot send a second save */
      let lv = null; try { lv = typeof rowLeave === 'function' ? rowLeave(li, Math.sign(ci(to) - ci(BT.tab || BT_TAB1))) : null; } catch (e) { lv = null; }
      try { await upd('nex_placements', 'id=eq.' + b.dataset.cf, { confirmation: to }); } catch (e) { try { if (lv) lv.undo(); } catch (x) {} toast(e.message, true); sibs.forEach(x => { x.disabled = false; }); return; }
      if (typeof RD !== 'undefined') RD.sets = null;   /* the Ready list changes with this: read it again */
      toast(to === 'didnt_agree' ? "Didn't Agree. They can be placed again from the Ready list." : BT_CONF_L[to]);
      if (lv) await lv.done;
      const from = BT.tab || BT_TAB1;
      render().then(() => { try {
        if (typeof tabFlash === 'function') tabFlash($('#acTabs [data-ct="' + to + '"]'));
        if (typeof countTick === 'function') { countTick($('#acTabs [data-ct="' + to + '"] .nx-tabn'), 1); if (from !== to) countTick($('#acTabs [data-ct="' + from + '"] .nx-tabn'), -1); }   /* the counts roll toward where the student went */
      } catch (e) {} }, () => {});
    });
    /* tabs: the old list dims (never blank) while the page reloads, then the new one fades in from the side of the tab you moved to (pl-motion.js) */
    $$('#acTabs [data-ct]').forEach(b => b.onclick = () => {
      const to = b.dataset.ct, dir = Math.sign(ci(to) - ci(BT.tab || BT_TAB1)); BT.tab = to;
      if (typeof slideSwap === 'function') slideSwap('#acShown', dir, render).catch(() => {}); else render();
    });
    const dl = $('#acDel'); if (dl) dl.onclick = async () => {
      if (!canPlc()) return;
      if (places.length) { toast('This card has placement history, so it cannot be removed. Set its places to 0 instead.', true); return; }
      if (!await confirmBox('Remove this aged care', 'Remove ' + btCardName(card) + ' from the list?', 'Remove', true)) return;
      try { await del('nex_batch_facilities', 'id=eq.' + card.id); toast('Removed'); go('#/placement'); } catch (e) { toast(e.message, true); }
    };
  });
  return '<div class="nx-crumbs"><button type="button" class="nx-btn quiet sm nx-back" data-fb="#/placement">' + ico('back') + 'Back</button><a href="#/placement">Placement</a> / <a href="#/placement">Batches</a> / <span>' + esc(btCardName(card)) + '</span></div>' +
    '<div class="nx-card nx-achead" data-tone="' + w.tone + '"' + acBrand(card) + '>' + acDateTile(start, true) +
    '<div class="nx-achead-t"><div class="nx-eyebrow">' + esc(card.is_others ? 'Others confirmed' : 'Aged care') + ' · ' + esc(w.text) + '</div><h1 class="nx-title">' + esc(btCardName(card)) + '</h1>' +
    ((where || who) ? '<div class="nx-muted">' + esc([where, who].filter(Boolean).join(' · ')) + '</div>' : '') + '</div>' +
    '<div class="nx-btnrow"><button class="nx-btn" id="acEdit">' + ico('edit') + 'Edit details</button></div></div>' +
    '<div class="nx-card"><div class="nx-card-h"><h3>Details</h3>' + (card.is_others || !rgReady(places) ? '' : '<button type="button" class="nx-btn sm" id="acRosterB" aria-expanded="' + (BT.roster === card.id) + '" aria-controls="acRosterBox">' + rgBtn(BT.roster === card.id) + '</button>') + '</div><div style="padding:4px 16px 16px">' + details + '</div></div>' +
    '<div id="acRosterBox">' + (!card.is_others && rgReady(places) && BT.roster === card.id ? rgHtml(card, start, live) : '') + '</div>' +
    '<div class="nx-card" id="acStu">' + stu + '</div>' +
    '<div style="margin:14px 0"><button type="button" class="nx-btn sm' + lockCls(canPlc()) + '" id="acDel"' + lockIf(canPlc(), LOCK.placement) + '>' + lockIco(canPlc()) + 'Remove this aged care from the list</button></div>';
});

/* ---------- logbook collected: which logbook did the front desk give the student? ----------
   One row per handout in nex_logbook_handouts (scripts/sql/logbook-qualification.sql); the newest for a placement is the current one and the older ones are history.
   It is judged live against the qualification the enrolment has now, so a later change of course shows up too. Nothing here ever blocks a save.
   The table may not exist yet: reading it falls back to nothing, so the card still opens. */
async function btHandouts(placementIds) {
  const by = {}; if (!placementIds.length) return by;
  const chunks = []; for (let i = 0; i < placementIds.length; i += 100) chunks.push(placementIds.slice(i, i + 100));
  const lists = await Promise.all(chunks.map(ids => sel('nex_logbook_handouts', 'select=id,placement_id,qualification_id,enrolled_qualification_id,note,created_by,created_at&placement_id=in.' + inList(ids) + '&order=created_at.desc&limit=1000').catch(() => [])));
  lists.forEach(l => l.forEach(h => { if (!by[h.placement_id]) by[h.placement_id] = h; }));   /* newest first, so the first one seen is current */
  return by;
}
/* what a Confirmed row says about the logbook: the course line, the pill, and whether the button reads "Change logbook" */
function btLogbookState(p, h) {
  const eq = (p.nex_enrolments || {}).qualification_id, en = qualName(eq), has = !!eq;
  const course = has ? 'Enrolled in ' + (qualShort(eq) || en || 'a course') : 'No course on the enrolment';
  if (!h) return { given: false, line: course, pill: '' };
  const given = qualName(h.qualification_id) || 'a logbook';
  if (has && h.qualification_id !== eq) return { given: true, line: 'Enrolled in ' + (en || 'a course') + ', given ' + given, pill: '<span class="nx-pill bad" title="Enrolled in ' + esc(en) + ', given ' + esc(given) + '">Wrong logbook given</span>' };
  return { given: true, line: course, pill: '<span class="nx-pill ok">Logbook given</span>' };   /* the course is in the line under the name: a pill never wraps, so a long course name stays out of it */
}
function btLogbookModal(p, s, enrolQual, done, current) {
  if (!p || !s) return;
  const enName = qualName(enrolQual);
  const list = REF.quals.filter(q => q.active || q.id === enrolQual), first = list.find(q => q.id === enrolQual);
  const options = '<option value="">Choose the logbook</option>' + (first ? '<option value="' + esc(first.id) + '">' + esc(first.name) + ' (their enrolled course)</option>' : '') + list.filter(q => q !== first).map(q => '<option value="' + esc(q.id) + '">' + esc(q.name) + '</option>').join('');
  /* Change logbook: say what is recorded now, so the person knows what they are replacing */
  const now = current ? '<div class="nx-help" style="margin:0 0 10px">Recorded now: <b>' + esc(qualName(current.qualification_id) || 'a logbook') + '</b></div>' : '';
  const m = openModal({ title: 'Logbook collected by ' + fullName(s),
    body: '<div class="nx-help" style="margin:0 0 ' + (current ? '4' : '10') + 'px">' + (enName ? 'Enrolled in: <b>' + esc(enName) + '</b>' : '<b>No course on the enrolment</b>, so nothing can be flagged.') + '</div>' + now + '<div class="nx-form">' +
      '<div class="full"><label class="nx-lbl" for="lg_qual">Which logbook did you give them?</label><select class="nx-sel" id="lg_qual">' + options + '</select>' +
      /* the live region is always on the page (empty); the warning is put inside it, so a screen reader announces it when it appears */
      '<div id="lg_live" role="status" aria-live="polite"><div class="nx-warnbox" id="lg_flag" style="display:none;margin-top:8px"></div></div></div>' +
      '<div class="full"><label class="nx-lbl" for="lg_note">Note (optional)</label><textarea class="nx-ta" id="lg_note" maxlength="1000" placeholder="Anything the next person should know."></textarea></div></div>',
    buttons: [{ label: 'Cancel', close: true }, { label: 'Save', primary: true, run: async mm => {
      const qv = $('#lg_qual', mm.el).value, note = $('#lg_note', mm.el).value.trim();
      if (!qv) throw fieldError('#lg_qual', 'Choose the logbook first.');
      await ins('nex_logbook_handouts', { student_id: s.id, enrolment_id: p.enrolment_id, placement_id: p.id, qualification_id: qv, enrolled_qualification_id: enrolQual || null, note: note || null });   /* who and when come from the database */
      toast(enrolQual && qv !== enrolQual ? 'Saved. This is not the logbook they enrolled in.' : 'Logbook recorded');
      await done();
    } }] });
  const q = $('#lg_qual', m.el), flag = $('#lg_flag', m.el), save = $('.modal-f .nx-btn.primary', m.el);
  if (save) save.disabled = true;   /* nothing is preselected: Save waits for a choice */
  q.addEventListener('change', () => {
    const wrong = !!(q.value && enrolQual && q.value !== enrolQual);
    if (wrong) flag.innerHTML = '<b>Not the logbook they enrolled in.</b> They are enrolled in ' + esc(enName) + ', but you chose ' + esc(qualName(q.value)) + '. You can still save it. It will be flagged on their row.';
    try { boxToggle(flag, wrong); } catch (e) { flag.style.display = wrong ? '' : 'none'; }
    if (save && !save.classList.contains('busy')) { save.disabled = !q.value; save.textContent = wrong ? 'Save anyway' : 'Save'; }   /* while saving, the choice is already taken: never re-enable Save */
  });
}

function placementEdit(p, card, done) {
  if (!p) return;
  const oth = !!card.is_others;
  const f = [{ k: 'shift', label: 'Shift', type: 'select', options: btShiftsFor(oth ? null : card, p.shift).map(([id, label]) => ({ id, label })), value: p.shift, required: !oth }];   /* Others confirmed students come in without a shift */
  if (!oth) f.push({ k: 'confirmation', label: 'Confirmation', type: 'select', options: BT_CONF.map(([id, label]) => ({ id, label })), value: btConf(p) });
  f.push({ k: 'status', label: 'Stage', type: 'select', options: oth ? opts('placement_stage', true) : btStageOptions(p), value: p.status, blank: 'Not set', help: (!oth && btConf(p) !== 'confirmed' && p.status !== 'withdrawn') ? 'Withdrawn shows here once the student is Confirmed.' : '' },
    btReasonField(p), { k: 'start_date', label: 'Start date', type: 'date', value: p.start_date });
  if (oth) f.push({ k: 'facility_text', label: 'Aged care they found', value: p.facility_text, full: true });
  f.push({ k: 'note', label: 'Note', type: 'textarea', value: p.note, full: true });
  const m = formModal('Update placement', f, async v => { btWithdrawCheck(p, v, oth); await upd('nex_placements', 'id=eq.' + p.id, v); toast('Saved'); await done(); });
  btWireReason(m, p);
}

/* the add-student dialog: students whose documents are all in come first, then the ones still collecting them (the same lists as Placement > Ready).
   Typing a name or phone number searches every student with an open enrolment. Missing documents are flagged and never stop anyone being added. */
function baSearchQuery(q) {   /* what to ask nex_placement_ready for a typed name; '' when there is nothing to search */
  const toks = safeQ(q).split(' ').filter(Boolean);
  return toks.length ? '&and=(' + toks.map(t => 'or(first_name.ilike.*' + t + '*,last_name.ilike.*' + t + '*)').join(',') + ')' : '';
}
async function baSearch(q) {
  const base = 'select=*&has_placement=eq.false&or=(stage.is.null,stage.not.in.(' + RD_STAGES_OFF + '))&limit=60', digits = q.replace(/\D/g, '');
  if (digits.length >= 4 && !/[a-z]/i.test(q)) {
    const st = await sel('nex_students', 'select=id&deleted_at=is.null&phone=ilike.*' + digits + '*&limit=60');
    return st.length ? ppPhones(await sel('nex_placement_ready', base + '&student_id=in.' + inList(st.map(x => x.id)))) : [];
  }
  const f = baSearchQuery(q); return f ? ppPhones(await sel('nex_placement_ready', base + f)) : [];
}
async function batchAddStudent(batch, card, places, done) {
  const need = await btMin(), today = sydToday();
  let rows = [], found = [], searching = false, seq = 0, timer = 0, loading = true, failed = '';
  const added = new Set();
  const m = openModal({ title: 'Add a student to ' + btCardName(card), wide: true, footer: false, noFocus: true, onClose() { clearTimeout(timer); },
    body: '<div class="nx-form"><div><label class="nx-lbl" for="ba_shift">Shift' + (card.is_others ? '' : ' *') + '</label><select class="nx-sel" id="ba_shift">' + (card.is_others ? '' : '<option value="">' + (btShiftsFor(card).length ? 'Choose a shift' : 'No shifts with places') + '</option>') + btShiftsFor(card).map(([k, l]) => '<option value="' + k + '">' + l + (card.is_others ? '' : ' (' + btCount(places, card.id, k) + ' of ' + (card['quota_' + k] || 0) + ')') + '</option>').join('') + '</select></div>' +
      (card.is_others ? '<div><label class="nx-lbl" for="ba_other">Aged care they found *</label><input class="nx-in" id="ba_other" placeholder="Name of the aged care"></div>' : '') +
      '<div class="full"><label class="nx-lbl" for="ba_q">Find a student</label><input class="nx-in" id="ba_q" placeholder="Type a name or phone number" autocomplete="off"></div></div>' +
      '<div class="nx-help" style="margin:8px 0">Students with every document in are first, then the ones still collecting. Type to find anyone else. Missing documents are flagged, and you can still add them.</div><div id="ba_list" aria-live="polite"><div class="nx-help">Loading…</div></div>' +
      '<div style="margin-top:12px"><button type="button" class="nx-btn sm" id="ba_find">' + ico('search') + 'Find someone who is not on this list</button></div>' });
  const assign = async (enrolmentId, who, flags) => {
    const shift = $('#ba_shift', m.el).value; let other = null;
    if (!card.is_others && !shift) { showErr(m, fieldError('#ba_shift', 'Choose a shift before adding a student.')); return false; }
    if (card.is_others) { other = ($('#ba_other', m.el).value || '').trim(); if (!other) { showErr(m, fieldError('#ba_other', 'Type the aged care they found first.')); return false; } }
    if (!await ppGate(flags, who, { facility_id: card.facility_id, start: btStart(batch, card) })) return false;     /* missing documents, hold, English, irregular availability, asked for another date or aged care */
    try {
      await ppInsert(batch, card, { enrolment_id: enrolmentId }, shift, { facility_text: other, ...(card.is_others ? { confirmation: 'confirmed' } : {}) });
      toast((who || 'Student') + ' added'); await done(); return true;
    } catch (e) { showErr(m, e); return false; }
  };
  /* the payment minimum still stops staff (the database checks it too); an admin is asked */
  const paidOk = async (who, got) => {
    if (got >= need) return true;
    if (!ME.admin) { showErr(m, new Error(who + ' has ' + money(got) + ' received. A student needs at least ' + money(need) + ' before going to an aged care.')); return false; }
    return confirmBox('Below the minimum', who + ' has only ' + money(got) + ' received (the minimum is ' + money(need) + '). Place them anyway?', 'Place anyway');
  };
  const draw = () => {
    const q = ($('#ba_q', m.el).value || '').trim().toLowerCase(), digits = q.replace(/\D/g, ''), box = $('#ba_list', m.el), noShift = !card.is_others && !$('#ba_shift', m.el).value;
    const hit = r => !q || fullName(r).toLowerCase().includes(q) || (digits.length >= 4 && String(r.phone || '').includes(digits)), seen = new Set();
    const shown = rows.filter(hit).concat(q ? found : []).filter(r => !added.has(r.enrolment_id) && !seen.has(r.enrolment_id) && seen.add(r.enrolment_id)).slice(0, 60);
    const none = failed ? '<div class="nx-err">' + esc(failed) + '</div>' : '<div class="nx-help">' + (loading ? 'Loading…' : searching ? 'Searching…' : q ? 'Nobody matches. They may already be placed or have no open enrolment.' : 'Nobody has documents in yet. Type a name to find any student.') + '</div>';
    box.innerHTML = (noShift && shown.length ? '<div class="nx-help" data-shifthint style="margin-bottom:6px">' + esc(btShiftsFor(card).length ? 'Choose a shift above to turn on Add.' : BT_NO_SHIFTS) + '</div>' : '') + (shown.length ? '<ul class="nx-list">' + shown.map(r => {
      const due = !(r.placement_docs_missing > 0) && r.docs_complete_on ? btAddDays(r.docs_complete_on, BT_WAIT_DAYS) : null, paid = Number(r.paid_total || 0);
      const st = r.placement_docs_missing > 0 ? ppMissPill(r) : !due ? '<span class="nx-pill bad">No documents recorded</span>' : (due <= today ? '<span class="nx-pill ok">Ready</span>' : '<span class="nx-pill warn">From ' + esc(fmtDate(due)) + '</span>');
      return '<li><div><b>' + esc(fullName(r)) + '</b> ' + st + ' ' + (paid < need ? '<span class="nx-pill bad">Needs ' + esc(money(need - paid)) + ' more</span> ' : '') + ppPills(r) + '<small>' + ppPhone(r.phone) + ' · ' + esc([qualName(r.qualification_id), money(paid) + ' received', due ? 'documents complete ' + fmtDate(r.docs_complete_on) : '', r.calls + (r.calls === 1 ? ' placement call' : ' placement calls')].filter(Boolean).join(' · ')) + '</small></div>' +
        '<button type="button" class="nx-btn sm primary" data-add="' + r.enrolment_id + '"' + (noShift ? ' disabled title="Choose a shift first"' : '') + '>Add</button></li>'; }).join('') + '</ul>' : none);
    $$('[data-add]', box).forEach(b => b.onclick = async () => {
      const r = shown.find(x => x.enrolment_id === b.dataset.add); clearErr(m); b.disabled = true;
      if (await paidOk(fullName(r), Number(r.paid_total || 0)) && await assign(r.enrolment_id, fullName(r), r)) { added.add(r.enrolment_id); draw(); } else b.disabled = false; });
  };
  $('#ba_q', m.el).addEventListener('input', e => {
    const q = e.target.value.trim(), my = ++seq; clearTimeout(timer); found = []; failed = ''; searching = q.length >= 2; draw();
    if (searching) timer = setTimeout(async () => {
      let got = [], err = '';
      try { got = await baSearch(q); } catch (x) { err = 'The search did not work. ' + ((x && x.message) || 'Try again.'); }
      if (my !== seq || m.gone) return;   /* they typed something else since */
      found = got; failed = err; searching = false; draw();
    }, 250);
  });
  $('#ba_shift', m.el).addEventListener('change', () => {
    clearErr(m);
    const box = $('#ba_list', m.el), hint = $('[data-shifthint]', box), wasOff = !!$('[data-add][disabled]', box);
    draw();
    /* a shift was just picked: the hint fades and closes up, and the Add buttons ease on (pl-motion.js). draw() alone decides what is enabled. */
    try {
      if (hint && !$('[data-shifthint]', box) && typeof rowLeave === 'function') { box.insertBefore(hint, box.firstChild); if (!rowLeave(hint, 0, { remove: true })) hint.remove(); }
      if (wasOff && typeof easeEnabled === 'function') easeEnabled($$('[data-add]', box));
    } catch (e) { if (hint && hint.parentNode) hint.remove(); }
  });
  $('#ba_find', m.el).onclick = () => { if (!card.is_others && !$('#ba_shift', m.el).value) { showErr(m, fieldError('#ba_shift', 'Choose a shift first.')); return; } pickEnrolment('Find a student', async (en, st) => {   /* finds the student once; asks which enrolment only when they have more than one */
    try {
      const [paid, row, pp] = await Promise.all([sel('nex_student_paid', 'select=paid_total&student_id=eq.' + st.id), sel('nex_placement_ready', 'select=*&enrolment_id=eq.' + en.id), ppLoad(st.id)]);
      if (!await paidOk(fullName(st), paid[0] ? Number(paid[0].paid_total) : 0)) return;
      if (await assign(en.id, fullName(st), Object.assign({}, pp, row[0]))) { added.add(en.id); draw(); }
    } catch (e) { showErr(m, e); }
  }); };
  try {
    const s = await rdLoad(true);
    rows = rdSort(s.ready, today).concat(rdSort(s.collect, today));
  } catch (e) { failed = (e && e.message) || 'Could not load the list.'; }
  loading = false; if (!m.gone) draw();
}
