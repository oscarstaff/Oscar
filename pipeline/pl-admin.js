'use strict';
/* pl-admin.js · Yatra · Admin tab (status lists, qualifications, agents, audit).
   One of the Yatra files loaded by nex.html (list and order: PL_FILES in the loader). All of them share one global scope. */
/* ---------- Admin ---------- */
const AD = { ctx: 'enrolment' };
const CTX_NAMES = { enrolment: 'Enrolment stages', payment_queue: 'Payment queue statuses', placement_queue: 'Payment queue placement statuses', processing: 'Processing steps', placement: 'Placement request statuses', placement_stage: 'Placement stages', booking: 'First Aid booking statuses' };
route(/^\/admin$/, async () => {
  if (!ME.admin) { go('#/'); return null; }   /* Admin is for Yatra admins (hub admins count too) */
  await loadRef(true);
  afterRender(() => bindAdmin());
  return pageHead('admin', 'Admin', 'Lists and settings', '') +
    '<div class="nx-card"><div class="nx-card-h"><div><h3>Status lists</h3><div class="nx-muted">Each list belongs to one part of Yatra, so the same word can mean different things in different places.' + (ME.admin ? '' : ' Only admins can change these.') + '</div></div>' + (ME.admin ? '<button class="nx-btn primary sm" id="adNewStatus">' + ico('plus') + 'Add status</button>' : '') + '</div><div class="nx-toolbar" style="border-top:0"><div class="nx-seg" id="adCtx">' + Object.keys(CTX_NAMES).map(k => '<button data-v="' + k + '" aria-pressed="' + (AD.ctx === k) + '">' + CTX_NAMES[k] + '</button>').join('') + '</div></div><div id="adStatus"></div></div>' +
    '<div class="nx-two"><div class="nx-card"><div class="nx-card-h"><h3>Qualifications</h3><button class="nx-btn primary sm" id="adNewQual">' + ico('plus') + 'Add</button></div><ul class="nx-list">' + REF.quals.map(q => '<li><span><b>' + esc(q.name) + '</b><small>' + esc(q.code) + (q.default_fee ? ' · usual fee ' + money(q.default_fee) : '') + (q.active ? '' : ' · hidden') + '</small></span><button class="nx-btn sm" data-q="' + q.id + '">Edit</button></li>').join('') + '</ul></div>' +
    '<div class="nx-card"><div class="nx-card-h"><h3>Agents</h3><button class="nx-btn primary sm" id="adNewAgent">' + ico('plus') + 'Add</button></div>' + (REF.agents.length ? '<ul class="nx-list">' + REF.agents.map(a => '<li><span><b>' + esc(a.name) + '</b><small>' + esc([a.phone, a.email].filter(Boolean).join(' · ') || 'No contact details') + (a.active ? '' : ' · hidden') + '</small></span><button class="nx-btn sm" data-ag="' + a.id + '">Edit</button></li>').join('') + '</ul>' : empty('No agents yet', 'Add the agents students come through.')) + '</div></div>' +
    '<div class="nx-card"><div class="nx-card-h"><div><h3>Trainers</h3><div class="nx-muted">The Class page picks the trainer from this list, so every class day (and the pay history built from it) uses the same spelling. Renaming a trainer here renames them on their class days too.</div></div><button class="nx-btn primary sm" id="adNewTrainer">' + ico('plus') + 'Add</button></div>' + (REF.trainers.length ? '<ul class="nx-list">' + REF.trainers.map(t => '<li><span><b>' + esc(t.name) + '</b>' + (t.active ? '' : '<small>Hidden from the dropdown. Past class days keep the name.</small>') + '</span><button class="nx-btn sm" data-tr="' + t.id + '">Edit</button></li>').join('') + '</ul>' : empty('No trainers yet', 'Add the trainers who run the classes.')) + '</div>' +
    yaCard() + secCard() + lockCard() + chatCard() + mailFilesCard('placement') + mailFilesCard('class') + '<div class="nx-card"><div class="nx-card-b"><b>Who can open Yatra</b><div class="nx-muted">Access is the Yatra card on the Nodes page. Admins give it to staff with the Yatra tick in ShiftOps, on each person’s edit panel.</div></div></div>' +
  (ME.admin ? '<div class="nx-card"><div class="nx-card-h"><div><h3>Who opened student records</h3><div class="nx-muted">The latest 100 times a staff member opened a student. A repeat look within 10 minutes is counted once. More than 150 different students in an hour (or 800 in a day) pauses a person’s access to personal details and shows here as Blocked. Only admins can see this.</div></div></div><div id="adViews"><div class="nx-card-b"><div class="nx-skel" style="width:60%"></div></div></div></div>' : '');
});
function bindAdmin() {
  const showStatus = () => {
    $$('#adCtx button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === AD.ctx)));
    const list = REF.status[AD.ctx] || [];
    /* every list gets the same column widths and the same height, so switching lists moves nothing (the cards below stay where they are) */
    const most = Math.max(0, ...Object.values(REF.status || {}).map(l => (l || []).length));
    $('#adStatus').style.minHeight = (40 + most * 44) + 'px';
    $('#adStatus').innerHTML = list.length ? '<div class="nx-tablewrap"><table class="nx-table auto tight fixed"><colgroup><col style="width:72px"><col style="width:27%"><col><col style="width:130px"><col style="width:96px"></colgroup><thead><tr><th>Order</th><th>Status</th><th>What it means</th><th>Closes the item</th><th></th></tr></thead><tbody>' + list.map(o => '<tr><td class="nx-num">' + o.position + '</td><td><b>' + esc(o.label) + '</b>' + (o.active ? '' : ' <span class="nx-tag">Hidden</span>') + '<div class="nx-muted" style="font-size:12px">' + esc(o.key) + '</div></td><td>' + (o.meaning ? esc(o.meaning) : '<span class="nx-muted">Not written yet</span>') + '</td><td>' + (o.is_closed ? 'Yes' : 'No') + '</td><td>' + (ME.admin ? '<button class="nx-btn sm" data-s="' + o.id + '">Edit</button>' : '') + '</td></tr>').join('') + '</tbody></table></div>' : empty('No statuses in this list');
    $$('[data-s]', $('#adStatus')).forEach(b => b.onclick = () => statusForm(list.find(x => x.id === b.dataset.s)));
  };
  $$('#adCtx button').forEach(b => b.onclick = () => { AD.ctx = b.dataset.v; showStatus(); });
  if ($('#adNewStatus')) $('#adNewStatus').onclick = () => statusForm(null);
  $('#adNewTrainer').onclick = () => trainerForm(null); $$('[data-tr]').forEach(b => b.onclick = () => trainerForm(REF.trainers.find(x => x.id === b.dataset.tr)));
  $('#adNewQual').onclick = () => qualForm(null); $('#adNewAgent').onclick = () => agentForm(null);
  $$('[data-q]').forEach(b => b.onclick = () => qualForm(REF.quals.find(x => x.id === b.dataset.q)));
  $$('[data-ag]').forEach(b => b.onclick = () => agentForm(REF.agents.find(x => x.id === b.dataset.ag)));
  showStatus(); bindYa(); bindSec(); bindLock(); bindChat(); bindMailFiles();
  if (ME.admin && $('#adViews')) {
    sel('nex_view_log', 'select=viewed_by,viewed_at,student_id,blocked,nex_students(first_name,last_name,student_no)&order=viewed_at.desc&limit=100').then(rows => {
      const box = $('#adViews'); if (!box) return;
      box.innerHTML = rows.length ? '<div class="nx-tablewrap"><table class="nx-table auto tight"><thead><tr><th>When</th><th>Staff member</th><th>Student</th></tr></thead><tbody>' + rows.map(r => '<tr><td>' + esc(fmtDT(r.viewed_at)) + '</td><td>' + esc(r.viewed_by) + (r.blocked ? ' <span class="nx-tag">Blocked: opened too many</span>' : '') + '</td><td>' + (r.nex_students ? '<a href="#/students/' + esc(r.student_id) + '">' + esc(fullName(r.nex_students)) + '</a>' : '<span class="nx-muted">Removed</span>') + '</td></tr>').join('') + '</tbody></table></div>' : empty('Nothing yet', 'Student record views will appear here.');
    }).catch(e => { const box = $('#adViews'); if (box) box.innerHTML = empty('Could not load', e.message); });
  }
}
/* ---------- Google Chat spaces (admins) ----------
   Staff press Send to Google Chat on a person's page and pick one of these spaces. The webhook link is a secret: it is saved by nex_chat_space_save,
   kept on the server, and never comes back to the browser (the lists below only know the last 4 characters of the space id).
   The message itself is built and sent by the edge function nex-send-chat. SQL: scripts/sql/google-chat-send.sql. */
const GC_URL_RE = /^https:\/\/chat\.googleapis\.com\/v1\/spaces\/[A-Za-z0-9_-]{4,64}\/messages\?[A-Za-z0-9_%=&.~-]{10,255}$/;   /* the same rule as nex_chat_url_ok in the database */
const GC_WHY = { chat_busy: 'Chat was busy', chat_gone: 'Space or link gone', chat_refused: 'Chat refused it', chat_timeout: 'No answer in time', chat_redirect: 'Link redirected', chat_unreachable: 'Could not reach Chat', chat_failed: 'Chat had a problem' };
function chatCard() {
  if (!ME.admin) return '';
  return '<div class="nx-card"><div class="nx-card-h"><div><h3>Google Chat spaces</h3><div class="nx-muted">Staff can send a person’s details to these Google Chat spaces. The link is private: it is kept on the server and not shown again after you save.</div></div><button type="button" class="nx-btn primary sm" id="gcAdd">' + ico('plus') + 'Add space</button></div>' +
    '<div id="adChat" aria-busy="true"><div class="nx-card-b"><div class="nx-skel" style="width:60%"></div></div></div>' +
    '<hr class="nx-hr"><div class="nx-card-b"><b>Recent sends</b><div class="nx-muted">The latest 50. It shows who sent, when, to which space and whether it went. The message itself is not kept.</div></div><div id="adChatLog"></div></div>';
}
async function bindChat() {
  const box = $('#adChat'); if (!box) return;
  const add = $('#gcAdd'); if (add) add.onclick = () => chatSpaceForm(null);
  let rows;
  try { rows = await (await api('rpc/nex_chat_spaces_admin', { method: 'POST', body: {} })).json(); }
  catch (e) { box.removeAttribute('aria-busy'); if (e.message !== 'session') box.innerHTML = empty('Could not load the chat spaces', (e.status === 404 ? 'The database part is not set up yet, so nothing can be shown here.' : e.message + ' Refresh the page to try again.')); return; }
  box.removeAttribute('aria-busy');
  const pill = r => !r.active ? '<span class="nx-pill">Off</span>' : r.last_error ? '<span class="nx-pill bad wrap">Last send failed: ' + esc(GC_WHY[r.last_error] || 'Chat had a problem') + '</span>' : '<span class="nx-pill ok">On</span>';
  box.innerHTML = rows.length ? '<ul class="nx-list">' + rows.map(r => '<li class="nx-chat-row"><span><b>' + esc(r.name) + '</b> ' + pill(r) + '<small>link ends ...' + esc(r.hint) + (r.last_ok_at ? ' · last sent ' + esc(fmtDT(r.last_ok_at)) : '') + (r.created_by ? ' · added by ' + esc(r.created_by) : '') + '</small></span>' +
    '<span class="nx-btnrow"><button type="button" class="nx-btn sm" data-gct="' + esc(r.id) + '"' + (r.active ? '' : ' disabled title="Turn the space on first."') + '>' + ico('send') + 'Send test</button><button type="button" class="nx-btn sm" data-gce="' + esc(r.id) + '">Edit</button><button type="button" class="nx-btn sm quiet" data-gcr="' + esc(r.id) + '" aria-label="Remove ' + esc(r.name) + '">Remove</button></span></li>').join('') + '</ul>'
    : empty('No chat spaces yet', 'Add one so staff can send a person’s details to it.');
  const one = id => rows.find(x => x.id === id);
  $$('[data-gct]', box).forEach(b => b.onclick = () => gcTest(one(b.dataset.gct), b));
  $$('[data-gce]', box).forEach(b => b.onclick = () => chatSpaceForm(one(b.dataset.gce)));
  $$('[data-gcr]', box).forEach(b => b.onclick = async () => {
    const r = one(b.dataset.gcr); if (!r) return;
    if (!await confirmBox('Remove ' + r.name + '?', 'Staff can no longer send here. This does not delete the link in Google Chat: also remove the webhook in the space’s Apps and integrations.', 'Remove', true)) return;
    try { await api('rpc/nex_chat_space_delete', { method: 'POST', body: { p_id: r.id } }); toast('Removed', false, false); bindChat(); }
    catch (e) { toast(e.message, true); }
  });
  const log = $('#adChatLog'); if (!log) return;
  try {
    const l = await sel('nex_chat_log', 'select=created_at,kind,space_name,sent_by,status,error&order=created_at.desc&limit=50');
    if (!$('#adChatLog')) return;
    log.innerHTML = l.length ? '<div class="nx-tablewrap"><table class="nx-table auto tight"><thead><tr><th>When</th><th>Who</th><th>Space</th><th>Status</th></tr></thead><tbody>' + l.map(x => '<tr><td>' + esc(fmtDT(x.created_at)) + '</td><td>' + esc(x.sent_by) + '</td><td>' + esc(x.space_name) + (x.kind === 'test' ? ' <span class="nx-tag">Test</span>' : '') + '</td><td>' +
      (x.status === 'sent' ? '<span class="nx-pill ok">Sent</span>' : x.status === 'failed' ? '<span class="nx-pill bad">Failed</span> <span class="nx-muted">' + esc(GC_WHY[x.error] || x.error || '') + '</span>' : '<span class="nx-pill warn">Not confirmed</span>') + '</td></tr>').join('') + '</tbody></table></div>' : empty('Nothing sent yet', 'Sends to Google Chat will appear here.');
  } catch (e) { if (e.message !== 'session' && $('#adChatLog')) $('#adChatLog').innerHTML = empty('Could not load', e.message); }
}
/* Send test: a short message with no student details, so an admin can check a new link works. The result is shown in a small dialog. */
async function gcTest(r, btn) {
  if (!r) return;
  btn.disabled = true; btn.classList.add('busy');
  let ok = false, msg = '', expired = false;
  try { await fn('nex-send-chat', { test: true, space_id: r.id }); ok = true; } catch (e) { expired = e.message === 'session'; msg = e.message; }
  btn.disabled = false; btn.classList.remove('busy');   /* put the button back on every path, including a session that ran out */
  if (expired) return;
  openModal({ title: ok ? 'Test sent' : 'Test did not send', noFocus: true, buttons: [{ label: 'OK', primary: true, close: true }],
    body: '<p style="margin:0" role="' + (ok ? 'status' : 'alert') + '">' + esc(ok ? 'A test message went to ' + r.name + '. Open the space to see it. It has no student details in it.' : msg) + '</p>' });
  bindChat();
}
/* Add or edit a space. On Edit the link box starts empty: leaving it empty keeps the current link, typing one replaces it. */
function chatSpaceForm(o) {
  o = o || {};
  const f = [{ k: 'name', label: 'Space name', value: o.name, required: true, full: true, help: 'What staff see in the list, for example Enrolment team. Up to 60 characters.' },
    { k: 'url', label: 'Webhook link', value: '', required: !o.id, full: true, placeholder: 'https://chat.googleapis.com/v1/spaces/…', help: o.id ? 'Leave empty to keep the current link (it ends ...' + (o.hint || '') + ').' : 'In Google Chat open the space, then Apps and integrations, Webhooks, and copy the link.' },
    { k: 'active', label: 'Turn on', type: 'check', value: o.id ? o.active : true, full: true }];
  if (!o.id) f.push({ k: 'ack', label: 'Everyone in this space is allowed to see student phone numbers and emails.', type: 'check', value: false, full: true });
  const m = formModal(o.id ? 'Edit chat space' : 'Add chat space', f, async (v, mm) => {
    const name = (v.name || '').replace(/\s+/g, ' ').trim();
    if (name.length > 60) throw fieldError('name', 'Keep the name to 60 characters or fewer.');
    if (!o.id && !v.ack) {
      const cb = $('#f_ack', mm.el), e = fieldError('ack', 'Tick this box to confirm before adding the space.');
      e.fieldEl = cb.closest('label'); cb.focus(); throw e;
    }
    if (v.url && !GC_URL_RE.test(v.url)) throw fieldError('url', 'That is not a Google Chat webhook link. It starts with https://chat.googleapis.com/v1/spaces/ and is copied from the space’s Webhooks setting.');
    try { await api('rpc/nex_chat_space_save', { method: 'POST', body: { p_id: o.id || null, p_name: name, p_url: v.url || null, p_active: !!v.active } }); }
    catch (e) { if (/name/i.test(e.message)) e.field = 'name'; else if (/link/i.test(e.message)) e.field = 'url'; throw e; }
    toast('Saved', false, false); bindChat();
  }, o.id ? 'Save' : 'Add space');
  const u = $('#f_url', m.el); if (u) { u.setAttribute('autocomplete', 'off'); u.setAttribute('spellcheck', 'false'); u.setAttribute('autocapitalize', 'off'); }
  const ack = $('#f_ack', m.el); if (ack) { const l = ack.closest('label'); l.style.height = 'auto'; l.style.alignItems = 'flex-start'; }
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
   A Yatra admin can delete and archive, change lists and trainers, and is exempt from the team locks and the view-only switch, inside Yatra only.
   Hub admins are always Yatra admins. Only a hub admin can change who is one (the database enforces this too). */
function yaCard() {
  if (!ME.hub) return '';
  return '<div class="nx-card"><div class="nx-card-h"><div><h3>Yatra admins</h3><div class="nx-muted">Tick a person to make them an admin in Yatra only. They do not get any extra access in Nexus. Hub admins are always Yatra admins.</div></div></div><div id="adYa" class="nx-card-b"><div class="nx-skel" style="width:60%"></div></div></div>';
}
async function bindYa() {
  const box = $('#adYa'); if (!box) return;
  try {
    const [people, sets] = await Promise.all([sel('staff_credentials', 'select=staff_name,team&order=staff_name.asc'), sel('staff_settings', 'select=id,name,is_hub_admin,is_yatra_admin')]);
    const by = {}; (sets || []).forEach(x => { by[x.name] = x; });
    const rows = (people || []).filter(x => x.staff_name);
    box.innerHTML = rows.length ? '<div class="nx-tablewrap"><table class="nx-table auto tight"><thead><tr><th>Staff member</th><th>Team</th><th>Admin in Yatra</th></tr></thead><tbody>' + rows.map(r => {
      const st = by[r.staff_name] || {};
      const cell = st.is_hub_admin === true ? '<span class="nx-pill ok">Hub admin</span>' :
        '<label class="nx-check"><input type="checkbox" data-ya="' + esc(r.staff_name) + '"' + (st.is_yatra_admin === true ? ' checked' : '') + '> Yatra admin</label>';
      return '<tr><td>' + esc(r.staff_name) + '</td><td>' + esc(r.team || '') + '</td><td>' + cell + '</td></tr>';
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
