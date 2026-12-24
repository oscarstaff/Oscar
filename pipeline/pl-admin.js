'use strict';
/* pl-admin.js · Yatra · Admin tab (status lists, qualifications, agents, audit).
   One of the Yatra files loaded by nex.html (list and order: PL_FILES in the loader). All of them share one global scope. */
/* ---------- Admin ---------- */
const AD = { ctx: 'enrolment', tab: 'lists', list: 'status' };   /* what is open; kept while Yatra is open, so saving a change comes back to the same place */
/* One section at a time. Every section is on the page (hidden), but its data is only asked for the first time it is opened (bindAdmin). */
const AD_TABS = [['lists', 'Lists'], ['people', 'People and sign-in'], ['emails', 'Emails'], ['hours', 'Opening hours'], ['views', 'Record views']];
const AD_LISTS = [['status', 'Statuses'], ['quals', 'Qualifications'], ['agents', 'Agents'], ['trainers', 'Trainers']];
const adPanel = (k, html) => '<div data-adp="' + k + '"' + (AD.tab === k ? '' : ' hidden') + '>' + html + '</div>';
const adSub = (k, html) => '<div data-ads="' + k + '"' + (AD.list === k ? '' : ' hidden') + '>' + html + '</div>';
const CTX_NAMES = { enrolment: 'Enrolment stages', payment_queue: 'Payment tags', processing: 'Processing steps', placement: 'Placement request statuses', placement_stage: 'Placement stages', placement_queue: 'Placement status', booking: 'First Aid booking statuses' };
route(/^\/admin$/, async () => {
  if (!ME.admin) { go('#/'); return null; }   /* Admin is for Yatra admins (hub admins count too) */
  await loadRef(true);
  afterRender(() => bindAdmin());
  return pageHead('admin', 'Admin', 'Lists and settings', '') +
    '<div class="nx-seg" id="adTabs" role="group" aria-label="Admin sections" style="margin-bottom:16px">' + AD_TABS.map(([k, label]) => '<button data-v="' + k + '" aria-pressed="' + (AD.tab === k) + '">' + label + '</button>').join('') + '</div>' +
    adPanel('lists', '<div class="nx-seg" id="adLists" role="group" aria-label="Which list" style="margin-bottom:16px">' + AD_LISTS.map(([k, label]) => '<button data-v="' + k + '" aria-pressed="' + (AD.list === k) + '">' + label + '</button>').join('') + '</div>' +
      adSub('status', '<div class="nx-card"><div class="nx-card-h"><div><h3>Status lists</h3><div class="nx-muted">Each list belongs to one part of Yatra, so the same word can mean different things in different places.' + (ME.admin ? '' : ' Only admins can change these.') + '</div></div>' + (ME.admin ? '<button class="nx-btn primary sm" id="adNewStatus">' + ico('plus') + 'Add status</button>' : '') + '</div><div class="nx-toolbar" style="border-top:0"><div class="nx-seg" id="adCtx">' + Object.keys(CTX_NAMES).map(k => '<button data-v="' + k + '" aria-pressed="' + (AD.ctx === k) + '">' + CTX_NAMES[k] + '</button>').join('') + '</div></div><div id="adStatus"></div></div>') +
      adSub('quals', '<div class="nx-card"><div class="nx-card-h"><h3>Qualifications</h3><button class="nx-btn primary sm" id="adNewQual">' + ico('plus') + 'Add</button></div><ul class="nx-list">' + REF.quals.map(q => '<li><span><b>' + esc(q.name) + '</b><small>' + esc(q.code) + (q.default_fee ? ' · usual fee ' + money(q.default_fee) : '') + (q.active ? '' : ' · hidden') + '</small></span><button class="nx-btn sm" data-q="' + q.id + '">Edit</button></li>').join('') + '</ul></div>') +
      adSub('agents', '<div class="nx-card"><div class="nx-card-h"><h3>Agents</h3><button class="nx-btn primary sm" id="adNewAgent">' + ico('plus') + 'Add</button></div>' + (REF.agents.length ? '<ul class="nx-list">' + REF.agents.map(a => '<li><span><b>' + esc(a.name) + '</b><small>' + esc([a.phone, a.email].filter(Boolean).join(' · ') || 'No contact details') + (a.active ? '' : ' · hidden') + '</small></span><button class="nx-btn sm" data-ag="' + a.id + '">Edit</button></li>').join('') + '</ul>' : empty('No agents yet', 'Add the agents students come through.')) + '</div>') +
      adSub('trainers', '<div class="nx-card"><div class="nx-card-h"><div><h3>Trainers</h3><div class="nx-muted">The Class page picks the trainer from this list, so every class day (and the pay history built from it) uses the same spelling. Renaming a trainer here renames them on their class days too.</div></div><button class="nx-btn primary sm" id="adNewTrainer">' + ico('plus') + 'Add</button></div>' + (REF.trainers.length ? '<ul class="nx-list">' + REF.trainers.map(t => '<li><span><b>' + esc(t.name) + '</b>' + (t.active ? '' : '<small>Hidden from the dropdown. Past class days keep the name.</small>') + '</span><button class="nx-btn sm" data-tr="' + t.id + '">Edit</button></li>').join('') + '</ul>' : empty('No trainers yet', 'Add the trainers who run the classes.')) + '</div>')) +
    adPanel('people', yaCard() + secCard() + '<div class="nx-card"><div class="nx-card-b"><b>Who can open Yatra</b><div class="nx-muted">Access is the Yatra card on the Nodes page. Admins give it to staff with the Yatra tick in ShiftOps, on each person’s edit panel.</div></div></div>') +
    adPanel('emails', emailsCard() + mailFilesCard('class') + mailFilesCard('placement')) +
    adPanel('hours', lockCard()) +
    adPanel('views', '<div class="nx-card"><div class="nx-card-h"><div><h3>Who opened student records</h3><div class="nx-muted">The latest 100 times a staff member opened a student. A repeat look within 10 minutes is counted once. More than 150 different students in an hour (or 800 in a day) pauses a person’s access to personal details and shows here as Blocked. Only admins can see this.</div></div></div><div id="adViews"><div class="nx-card-b"><div class="nx-skel" style="width:60%"></div></div></div></div>');
});
function bindAdmin() {
  const showStatus = () => {
    $$('#adCtx button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === AD.ctx)));
    const every = REF.status[AD.ctx] || [], old = o => AD.ctx === 'payment_queue' && PAY_TAG_OLD.includes(o.key), on = o => o.active && !old(o), off = every.filter(o => !on(o)), list = AD.hid ? every.filter(on).concat(off) : every.filter(on);   /* old payment tags cannot be picked any more, so they count as not in use */   /* hidden ones last, and only when asked for */
    /* Placement status is a fixed set (the database takes no others): its words can be changed, but none added */
    const fixed = AD.ctx === 'placement_queue', add = $('#adNewStatus'); if (add) add.hidden = fixed;
    /* every list gets the same column widths and the same height, so switching lists moves nothing (the cards below stay where they are) */
    const most = Math.max(0, ...Object.values(REF.status || {}).map(l => (l || []).length));
    $('#adStatus').style.minHeight = (40 + most * 44) + 'px';
    $('#adStatus').innerHTML = list.length ? '<div class="nx-tablewrap"><table class="nx-table auto tight fixed nx-trtable"><colgroup><col style="width:72px"><col style="width:27%"><col><col style="width:130px"><col style="width:96px"></colgroup><thead><tr><th>Order</th><th>Status</th><th>What it means</th><th>Closes the item</th><th></th></tr></thead><tbody>' + list.map(o => '<tr><td data-l="Order">' + o.position + '</td><td data-l="Status"><b>' + esc(o.label) + '</b>' + (on(o) ? '' : ' <span class="nx-tag">' + (o.active ? 'Old' : 'Hidden') + '</span>') + '</td><td data-l="What it means" style="grid-column:1/-1">' + (o.meaning ? esc(o.meaning) : '<span class="nx-muted">Not written yet</span>') + '</td><td data-l="Closes the item">' + (o.is_closed ? 'Yes' : 'No') + '</td><td>' + (ME.admin ? '<button class="nx-btn sm" data-s="' + o.id + '" aria-label="' + esc('Edit ' + o.label) + '">Edit</button>' : '') + '</td></tr>').join('') + '</tbody></table></div>' : empty('No statuses in this list');
    if (off.length || fixed) $('#adStatus').insertAdjacentHTML('beforeend', '<div class="nx-toolbar">' + (off.length ? '<button type="button" class="nx-btn sm" id="adHid" aria-expanded="' + !!AD.hid + '">' + (AD.hid ? 'Hide' : 'Show') + ' the ' + off.length + ' not in use</button>' : '') + (fixed ? '<span class="nx-help" style="margin:0">These are fixed. You can change their words, but not add new ones.</span>' : '') + '</div>');
    if ($('#adHid')) $('#adHid').onclick = () => { AD.hid = !AD.hid; showStatus(); $('#adHid').focus(); };
    $$('[data-s]', $('#adStatus')).forEach(b => b.onclick = () => statusForm(list.find(x => x.id === b.dataset.s)));
  };
  $$('#adCtx button').forEach(b => b.onclick = () => { AD.ctx = b.dataset.v; showStatus(); });
  if ($('#adNewStatus')) $('#adNewStatus').onclick = () => statusForm(null);
  $('#adNewTrainer').onclick = () => trainerForm(null); $$('[data-tr]').forEach(b => b.onclick = () => trainerForm(REF.trainers.find(x => x.id === b.dataset.tr)));
  $('#adNewQual').onclick = () => qualForm(null); $('#adNewAgent').onclick = () => agentForm(null);
  $$('[data-q]').forEach(b => b.onclick = () => qualForm(REF.quals.find(x => x.id === b.dataset.q)));
  $$('[data-ag]').forEach(b => b.onclick = () => agentForm(REF.agents.find(x => x.id === b.dataset.ag)));
  showStatus();
  const load = { people: () => { bindYa(); bindSec(); }, emails: () => { bindEmails(); bindMailFiles(); }, hours: bindLock, views: adViewsLoad }, done = {};
  const pick = (seg, attr, k) => { $$('#' + seg + ' button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === k))); $$('[data-' + attr + ']').forEach(d => { d.hidden = d.getAttribute('data-' + attr) !== k; }); };
  const open = k => { AD.tab = k; pick('adTabs', 'adp', k); if (load[k] && !done[k]) { done[k] = 1; load[k](); } };
  $$('#adTabs button').forEach(b => b.onclick = () => open(b.dataset.v));
  $$('#adLists button').forEach(b => b.onclick = () => { AD.list = b.dataset.v; pick('adLists', 'ads', AD.list); });
  open(AD.tab);
}
function adViewsLoad() {
  if (ME.admin && $('#adViews')) {
    sel('nex_view_log', 'select=viewed_by,viewed_at,student_id,blocked,nex_students(first_name,last_name,student_no)&order=viewed_at.desc&limit=100').then(rows => {
      const box = $('#adViews'); if (!box) return;
      box.innerHTML = rows.length ? '<div class="nx-tablewrap"><table class="nx-table auto tight"><thead><tr><th>When</th><th>Staff member</th><th>Student</th></tr></thead><tbody>' + rows.map(r => '<tr><td>' + esc(fmtDT(r.viewed_at)) + '</td><td>' + esc(r.viewed_by) + (r.blocked ? ' <span class="nx-tag">Blocked: opened too many</span>' : '') + '</td><td>' + (r.nex_students ? '<a href="#/students/' + esc(r.student_id) + '">' + esc(fullName(r.nex_students)) + '</a>' : '<span class="nx-muted">Removed</span>') + '</td></tr>').join('') + '</tbody></table></div>' : empty('Nothing yet', 'Student record views will appear here.');
    }).catch(e => { const box = $('#adViews'); if (box) box.innerHTML = empty('Could not load', e.message); });
  }
}
/* ---------- Files attached to the emails sent from Yatra (placement documents; First Aid and CPR class confirmation) ---------- */
const MF_TYPES = { 'application/pdf': 'pdf', 'image/png': 'png', 'image/jpeg': 'jpg', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx' };
const MF_ONE = 5 * 1024 * 1024, MF_ALL = 10 * 1024 * 1024;
const MF_KINDS = {
  placement: { purpose: 'placement_docs', bucket: 'placement-files', dir: 'placement/', title: 'Placement email attachments', note: 'Attached to the “documents required before placement” email. Add the help guide once and it goes out with every email.', none: 'The email goes out with no attachment until you add one. It says “please check the attachment”, so add the help guide.' },
  class: { purpose: 'class_confirm', bucket: 'class-files', dir: 'class/', title: 'First Aid and CPR confirmation attachments', note: 'Attached to the class confirmation email. Add the quiz access guide (PDF) once and it goes out with every confirmation.', none: 'The email goes out with no attachment until you add one. It says “please check the attached PDF”, so add the quiz guide.' }
};
function mfSize(n) { return n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB'; }
function mailFilesCard(kind) {
  const k = MF_KINDS[kind];
  return '<div class="nx-card"><div class="nx-card-h"><div><h3>' + k.title + '</h3><div class="nx-muted">' + k.note + ' PDF, Word, PNG or JPG, up to 5 MB each and 10 MB together.</div></div>' +
    '<button class="nx-btn primary sm" id="mfAdd_' + kind + '">' + ico('plus') + 'Add file</button><input type="file" id="mfFile_' + kind + '" hidden accept=".pdf,.docx,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"></div><div id="mfList_' + kind + '">' + '<div class="nx-muted" style="padding:16px">Loading…</div>' + '</div></div>';
}
async function mfShow(kind) {
  const k = MF_KINDS[kind], box = $('#mfList_' + kind); if (!box) return;
  try {
    const rows = await sel('nex_mail_attachments', 'select=*&purpose=eq.' + k.purpose + '&order=created_at');
    box.innerHTML = rows.length ? '<ul class="nx-list">' + rows.map(r => '<li><span><b>' + esc(r.file_name) + '</b><small>' + esc(mfSize(r.size_bytes)) + ' · added ' + esc(fmtDate(r.created_at)) + (r.created_by ? ' by ' + esc(r.created_by) : '') + '</small></span><button class="nx-btn sm quiet" data-mfdel="' + esc(r.id) + '">Remove</button></li>').join('') + '</ul>'
      : empty('No file attached', k.none);
    $$('[data-mfdel]', box).forEach(b => b.onclick = async () => {
      const r = rows.find(x => x.id === b.dataset.mfdel); if (!r) return;
      if (!await confirmBox('Remove ' + r.file_name + '?', 'Emails sent from now on will not include it. Emails already sent are not changed.', 'Remove', true)) return;
      try {
        const tok = await bearer();
        await del('nex_mail_attachments', 'id=eq.' + encodeURIComponent(r.id));
        fetch(SB + '/storage/v1/object/' + k.bucket + '/' + String(r.storage_path).split('/').map(encodeURIComponent).join('/'), { method: 'DELETE', headers: { apikey: KEY, Authorization: 'Bearer ' + tok } }).catch(() => {});
        toast('Removed'); mfShow(kind);
      } catch (e) { toast(e.message, true); }
    });
    box._rows = rows;
  } catch (e) { box.innerHTML = empty('Could not load', e.message); }
}
/* ---------- Yatra admins (hub admins only) ----------
   Since 19 Dec 2026 a Yatra admin can do everything a hub admin can inside Yatra (delete and archive, void and restore payments, approve transfers,
   lists, trainers, the lock), and passes the team rules and the view-only switch. Three differences stay: their own payments are not verified at once,
   their cash waits for another admin's handover check, and they cannot choose admins. They get nothing extra in Nexus.
   Hub admins are always Yatra admins. Only a hub admin can change who is one (the database enforces this too). */
function yaCard() {
  if (!ME.hub) return '';
  return '<div class="nx-card"><div class="nx-card-h"><div><h3>Yatra admins</h3><div class="nx-muted">A Yatra admin can do what a hub admin can in Yatra, except three things: their payments wait for verification, their cash waits for another admin to check the handover, and they cannot choose admins. They get nothing extra in Nexus. Hub admins are always Yatra admins.</div></div></div><div id="adYa" class="nx-card-b"><div class="nx-skel" style="width:60%"></div></div></div>';
}
async function bindYa() {
  const box = $('#adYa'); if (!box) return;
  try {
    const [people, sets] = await Promise.all([
      /* sign_style / sign_last_words come from scripts/sql/staff-sign-name.sql; until it has run the table is shown without the Signs emails as column */
      sel('staff_credentials', 'select=staff_name,team,sign_style,sign_last_words&order=staff_name.asc').catch(() => sel('staff_credentials', 'select=staff_name,team&order=staff_name.asc')),
      sel('staff_settings', 'select=id,name,is_hub_admin,is_yatra_admin')]);
    const signs = (people || []).some(p => 'sign_style' in p);
    const by = {}; (sets || []).forEach(x => { by[x.name] = x; });
    const rows = (people || []).filter(x => x.staff_name);
    box.innerHTML = rows.length ? '<div class="nx-tablewrap"><table class="nx-table auto tight"><thead><tr><th>Staff member</th><th>Team</th><th>Admin in Yatra</th>' + (signs ? '<th>Signs emails as</th>' : '') + '</tr></thead><tbody>' + rows.map(r => {
      const st = by[r.staff_name] || {};
      const cell = st.is_hub_admin === true ? '<span class="nx-pill ok">Hub admin</span>' :
        '<label class="nx-check"><input type="checkbox" data-ya="' + esc(r.staff_name) + '"' + (st.is_yatra_admin === true ? ' checked' : '') + '> Yatra admin</label>';
      const lw = r.sign_last_words === 2 ? 2 : 1, cur = SIGN_STYLES.indexOf(r.sign_style) >= 0 ? r.sign_style : 'initial_last';
      const sign = !signs ? '' : '<td><select class="nx-in sm" data-signfor="' + esc(r.staff_name) + '" data-lw="' + lw + '" aria-label="How ' + esc(r.staff_name) + ' signs emails">' +
        SIGN_STYLES.map(k => '<option value="' + k + '"' + (k === cur ? ' selected' : '') + '>' + esc(signName(r.staff_name, k, lw)) + (k === 'initial_last' ? ' (default)' : '') + '</option>').join('') + '</select></td>';
      return '<tr><td>' + esc(r.staff_name) + '</td><td>' + esc(r.team || '') + '</td><td>' + cell + '</td>' + sign + '</tr>';
    }).join('') + '</tbody></table></div>' : empty('No staff found', 'Staff appear here once they have a Nexus login.');
    $$('[data-ya]', box).forEach(cb => cb.onchange = async () => {
      const name = cb.dataset.ya, on = cb.checked; cb.disabled = true;
      try {
        const st = by[name];
        if (st && st.id) await upd('staff_settings', 'id=eq.' + st.id, { is_yatra_admin: on });
        else { await ins('staff_settings', { name, is_yatra_admin: on }, true); }
        toast(on ? name + ' is now a Yatra admin' : name + ' is no longer a Yatra admin');
        bindYa();
      } catch (e) { cb.checked = !on; cb.disabled = false; toast(e.message, true); }
    });
    /* a hub admin can change how someone signs their emails (staff_credentials sc_admin_write); the person can change it back in their profile */
    $$('[data-signfor]', box).forEach(sl => {
      let was = sl.value;
      sl.onchange = async () => {
        const name = sl.dataset.signfor, v = sl.value; sl.disabled = true;
        try { await upd('staff_credentials', 'staff_name=eq.' + encodeURIComponent(name) + '&select=staff_name', { sign_style: v }); was = v; toast(name + ' now signs emails as ' + signName(name, v, Number(sl.dataset.lw) === 2 ? 2 : 1)); }
        catch (e) { sl.value = was; toast(e.message, true); }
        sl.disabled = false;
      };
    });
  } catch (e) { if (e.message !== 'session') box.innerHTML = empty('Could not load', e.message); }
}
function bindMailFiles() { Object.keys(MF_KINDS).forEach(bindMailFilesOf); }
function bindMailFilesOf(kind) {
  const k = MF_KINDS[kind], add = $('#mfAdd_' + kind), inp = $('#mfFile_' + kind); if (!add || !inp) return;
  add.onclick = () => inp.click();
  inp.onchange = async () => {
    const f = inp.files && inp.files[0]; inp.value = ''; if (!f) return;
    const ext = MF_TYPES[f.type];
    if (!ext) return toast('That file type is not allowed. Use a PDF, Word file, PNG or JPG.', true);
    if (f.size > MF_ONE) return toast('That file is over 5 MB.', true);
    const have = ($('#mfList_' + kind) && $('#mfList_' + kind)._rows || []).reduce((t, r) => t + Number(r.size_bytes || 0), 0);
    if (have + f.size > MF_ALL) return toast('The attached files would be over 10 MB together. Remove one first.', true);
    add.disabled = true;
    const path = k.dir + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.' + ext;
    try {
      const tok = await bearer();
      let up; try { up = await fetch(SB + '/storage/v1/object/' + k.bucket + '/' + path, { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + tok, 'Content-Type': f.type }, body: f }); } catch (e) { throw offlineError(); }
      if (!up.ok) throw new Error('The file store refused it (' + up.status + ').');
      try { await ins('nex_mail_attachments', { purpose: k.purpose, file_name: f.name.replace(/[\r\n"<>\\/]+/g, '_').slice(0, 200), content_type: f.type, size_bytes: f.size, storage_path: path, created_by: ME.name }); }
      catch (e) { fetch(SB + '/storage/v1/object/' + k.bucket + '/' + path, { method: 'DELETE', headers: { apikey: KEY, Authorization: 'Bearer ' + tok } }).catch(() => {}); throw e; }
      toast('File added'); mfShow(kind);
    } catch (e) { toast(e.message, true); }
    add.disabled = false;
  };
  mfShow(kind);
}
function statusForm(o) {
  o = o || {};
  formModal(o.id ? 'Edit status' : 'Add status to ' + CTX_NAMES[AD.ctx], [{ k: 'label', label: 'Name', value: o.label, required: true }, { k: 'position', label: 'Order', type: 'number', value: o.position != null ? o.position : ((REF.status[AD.ctx] || []).length + 1) },
    { k: 'meaning', label: 'What it means', type: 'textarea', value: o.meaning, full: true, help: 'Written by the team that uses it.' }, { k: 'is_closed', label: 'This status closes the item', type: 'check', value: o.is_closed }, { k: 'active', label: 'Show in lists', type: 'check', value: o.id ? o.active : true }], async v => {
    if (o.id) await upd('nex_status_options', 'id=eq.' + o.id, v);
    else await ins('nex_status_options', Object.assign({ context: AD.ctx, key: v.label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') }, v), true);
    toast('Saved'); await loadRef(true); render();
  });
}
function qualForm(q) {
  q = q || {};
  formModal(q.id ? 'Edit qualification' : 'Add qualification', [{ k: 'name', label: 'Name', value: q.name, required: true, full: true }, { k: 'code', label: 'Code', value: q.code, required: true, help: 'The national course code, for example CHC33021' }, { k: 'default_fee', label: 'Usual fee ($)', type: 'number', value: q.default_fee, help: 'A hint only. Fees are agreed per student.' }, { k: 'active', label: 'Show in lists', type: 'check', value: q.id ? q.active : true }], async v => {
    if (q.id) await upd('nex_qualifications', 'id=eq.' + q.id, v); else await ins('nex_qualifications', v, true);
    toast('Saved'); await loadRef(true); render();
  });
}
function trainerForm(t) {
  t = t || {};
  formModal(t.id ? 'Edit trainer' : 'Add trainer', [{ k: 'name', label: 'Full name', value: t.name, required: true, full: true, help: 'Written the way you want it to appear on class days and in the pay export.' }, { k: 'active', label: 'Shows in the dropdown', type: 'check', value: t.id ? t.active : true }], async v => {
    v.name = (v.name || '').replace(/\s+/g, ' ').trim();
    try { if (t.id) await upd('nex_trainers', 'id=eq.' + t.id, v); else await ins('nex_trainers', v, true); }
    catch (e) { if (/duplicate|unique/i.test(e.message)) throw fieldError('name', 'That trainer is already in the list.'); throw e; }
    toast('Saved'); await loadRef(true); render();
  });
}
function agentForm(a) {
  a = a || {};
  formModal(a.id ? 'Edit agent' : 'Add agent', [{ k: 'name', label: 'Name', value: a.name, required: true, full: true }, { k: 'phone', label: 'Phone', type: 'tel', value: a.phone }, { k: 'email', label: 'Email', type: 'email', value: a.email }, { k: 'notes', label: 'Notes', type: 'textarea', value: a.notes, full: true }, { k: 'active', label: 'Show in lists', type: 'check', value: a.id ? a.active : true }], async v => {
    if (a.id) await upd('nex_agents', 'id=eq.' + a.id, v); else await ins('nex_agents', v, true);
    toast('Saved'); await loadRef(true); render();
  });
}
