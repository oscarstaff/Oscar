'use strict';
/* pl-placement.js · Yatra · Placement requests, placements, facilities, blacklist.
   One of the Yatra files loaded by nex.html (list and order: PL_FILES in the loader). All of them share one global scope. */
/* =========================================================
   Placement, Follow-ups, Admin
   ========================================================= */
const PL = { tab: 'batches', status: '', when: '', q: '', page: 0, size: 50, fview: 'list' };

route(/^\/placement$/, async () => {
  afterRender(() => bindPlacement());
  const seg = [['ready', 'Ready'], ['batches', 'Batches'], ['requests', 'Self-Requests'], ['placements', 'Started placement'], ['hold', 'On hold'], ['facilities', 'Facilities'], ['blacklist', 'Blacklist']];
  return pageHead('pin', 'Ready students, batches and placements', 'Placement', '<button class="nx-btn primary" id="plAdd">' + ico('plus') + '<span id="plAddL">New self-request</span></button>') +
    '<div id="plPip" aria-live="polite"></div><div class="nx-card"><div class="nx-toolbar" style="border-top:0"><div class="nx-seg" id="plSeg">' + seg.map(([k, l]) => '<button data-v="' + k + '" aria-pressed="' + (PL.tab === k) + '">' + l + (k === 'ready' ? ' <span class="nx-count" id="plReadyN">' + (typeof RD !== 'undefined' && RD.sets && RD.sets.ready ? RD.sets.ready.length : '') + '</span>' : '') + '</button>').join('') + '</div><input class="nx-in sm" id="plQ" style="min-width:220px" placeholder="Search" value="' + esc(PL.q) + '"><select class="nx-sel sm" id="plStatus" hidden></select><select class="nx-sel sm" id="plWhen" aria-label="When it was received" hidden>' + selectOpts(Object.entries(PL_WHEN).map(([key, label]) => ({ key, label })), PL.when, 'Received any time') + '</select></div><div id="plChips" class="nx-rqf" role="group" aria-label="Status" hidden></div><div id="plBody"></div><div class="nx-foot" id="plFoot"><span></span></div></div>';
});

/* Self-Requests by when they came in. Days are Sydney days: the start of a day is the one of the two offsets that really is midnight there. */
const PL_WHEN = { today: 'Today', d7: 'Last 7 days', d30: 'Last 30 days', old: 'Over 30 days old' };
function sydMidnight(daysAgo, today) {
  const d = new Date(new Date((today || sydToday()) + 'T12:00:00Z') - daysAgo * 864e5).toISOString().slice(0, 10);
  const at = ['+11:00', '+10:00'].map(o => new Date(d + 'T00:00:00' + o)).find(x => x.toLocaleString('sv-SE', { timeZone: TZ }).startsWith(d + ' 00:00')); return (at || new Date(d + 'T00:00:00+10:00')).toISOString();
}
const plWhen = () => PL.when === 'today' ? '&created_at=gte.' + sydMidnight(0) : PL.when === 'd7' ? '&created_at=gte.' + sydMidnight(6) : PL.when === 'd30' ? '&created_at=gte.' + sydMidnight(29) : PL.when === 'old' ? '&created_at=lt.' + sydMidnight(29) : '';

function bindPlacement() {
  const body = $('#plBody');
  let LOADSEQ = 0;   /* a slower earlier load must never paint over the tab that was clicked after it (Ready showed the Batches cards that way) */
  RD_LOADING = null;   /* a load the last page started belongs to that page */
  if (RD.sets) RD.sets.at = 0;   /* every page render (a live refresh, coming back from a student) reads fresh; switching tabs inside the page reuses it */
  rdLoad().then(() => rdTabCount(), () => {});   /* the number on Ready, whichever tab is open (shares the read with the Ready tab; a fresh copy is reused) */
  const labels = { batches: '', requests: 'New self-request', facilities: 'New facility', blacklist: 'Add to blacklist' };
  /* Self-Requests: one button per status with how many there are, matching the search and the time. The buttons are drawn once and only their numbers and the pressed one change,
     so nothing moves. No numbers if they cannot be read, or past 1,000 (one read brings no more). */
  const chips = async () => {
    const box = $('#plChips'), q = safeQ(PL.q), w = PL.when; if (!box || PL.tab !== 'requests') return;
    const list = [['', 'All'], ...opts('placement', true).map(o => [o.key, o.label])], bs = () => $$('button', box), mark = () => bs().forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === PL.status)));
    if (bs().length !== list.length) {
      box.innerHTML = list.map(([k, l]) => '<button type="button" class="nx-chip" data-v="' + esc(k) + '">' + esc(l) + ' <span class="nx-count"></span></button>').join('');
      bs().forEach(b => b.onclick = () => { PL.status = b.dataset.v; PL.page = 0; mark(); load(); });
    }
    mark(); box.hidden = false;
    const all = await sel('nex_placement_requests', 'select=status&limit=1000' + plWhen() + (q ? '&or=(facility_text.ilike.*' + q + '*,student_name.ilike.*' + q + '*)' : '')).catch(() => null);
    if (!box.isConnected || PL.tab !== 'requests' || q !== safeQ(PL.q) || w !== PL.when) return;
    const ok = all && all.length < 1000;
    bs().forEach(b => { const k = b.dataset.v, n = ok ? String(k ? all.filter(r => r.status === k).length : all.length) : '', c = b.querySelector('.nx-count'); if (c.textContent !== n) c.textContent = n; });
  };
  const load = async () => {
    const seq = ++LOADSEQ, stale = () => seq !== LOADSEQ || !body.isConnected;
    const bt = PL.tab === 'batches' || PL.tab === 'ready' || PL.tab === 'hold';     /* these three draw their own toolbar */
    $('#plAdd').hidden = bt || PL.tab === 'placements'; $('#plQ').hidden = bt; $('#plFoot').hidden = bt;
    if (!bt) $('#plAddL').textContent = labels[PL.tab];
    const sf = $('#plStatus'); sf.hidden = PL.tab !== 'placements'; $('#plWhen').hidden = PL.tab !== 'requests'; if (PL.tab !== 'requests') $('#plChips').hidden = true;
    if (!sf.hidden) sf.innerHTML = selectOpts(opts('placement_stage', true), PL.status, 'Any status');
    const chipsIn = chips();
    holdBody(body);
    try {
      if (PL.tab === 'ready') { await renderReady(body); return; }
      if (PL.tab === 'hold') { await renderHold(body); return; }
      if (bt) { await renderBatches(body, stale); return; }
      const q = safeQ(PL.q), from = PL.page * PL.size, to = from + PL.size - 1; let rows, total, html;
      if (PL.tab === 'requests') {
        let query = 'select=*,nex_facilities(name),nex_enrolments(student_id,qualification_id,nex_students(id,first_name,last_name,phone,email))&order=created_at.desc' + plWhen(); if (PL.status) query += '&status=eq.' + PL.status; if (q) query += '&or=(facility_text.ilike.*' + q + '*,student_name.ilike.*' + q + '*)';
        ({ rows, total } = await selPage('nex_placement_requests', query, from, to)); if (stale()) return;
        const eids = rows.filter(r => r.enrolment_id).map(r => r.enrolment_id);   /* who is already in a batch or Others confirmed, so a granted self-placement can offer the move */
        const placedE = new Set(eids.length ? (await sel('nex_placements', 'select=enrolment_id,status,confirmation&batch_id=not.is.null&enrolment_id=in.' + inList(eids))).filter(btHolds).map(p => p.enrolment_id) : []);
        await chipsIn; if (stale()) return;   /* the buttons and the list appear together */
        /* one thing per column. The student's phone and email and the facility's whole address sit under the name, "Link student" and "Add to facilities"
           beside the thing they fix. Nearly every request comes from the Google Form, so only one that did not says who added it. The note is in Update. */
        html = rows.length ? '<div class="nx-tablewrap"><table class="nx-table tight nx-reqs"><thead><tr><th>Student</th><th>Facility</th><th>Received</th><th>Status</th><th></th></tr></thead><tbody>' + rows.map(r => {
          const s = (r.nex_enrolments || {}).nex_students, fi = r.form_info || {}, fac = (r.nex_facilities || {}).name || r.facility_text || '';
          const line = (a, x) => { const t = a.filter(Boolean).map(esc).join(' · '); return t || x ? '<div class="nx-sub">' + t + (t && x ? ' · ' : '') + (x || '') + '</div>' : ''; };
          /* the course they ticked on the form is not the one on the enrolment, or the enrolment still says AIN */
          const courseLine = r => { const said = reqCourse(r), ours = qualName((r.nex_enrolments || {}).qualification_id), g = said && !ours ? 'none' : courseGap(said, ours), sh = t => esc(t.replace(/\bCertificate\b/gi, 'Cert')); return g ? '<div class="nx-sub nx-rqc"><span class="nx-pill ' + (g === 'diff' ? 'bad' : 'warn') + '">' + (g === 'diff' ? 'Check course' : 'Set course') + '</span> Form: ' + sh(said) + '. Yatra: ' + (ours ? sh(ours) : 'no course') + '</div>' : ''; };
          const who = s ? '<a href="#/students/' + s.id + '"><b>' + esc(fullName(s)) + '</b></a>' + line([fmtPhone(s.phone)], mailCopy(s.email, 'student')) + courseLine(r)
            : r.student_name ? '<b>' + esc(r.student_name) + '</b>' + line([fmtPhone(r.student_phone)], mailCopy(r.student_email, 'student')) + '<div class="nx-sub">Not linked yet · <button type="button" class="nx-linkbtn" data-ln="' + r.id + '">Link student</button></div>'
            : '–';
          const form = safeUrl(r.form_url) ? '<a href="' + esc(safeUrl(r.form_url)) + '" target="_blank" rel="noopener noreferrer">Open form</a>' : '';
          return '<tr><td>' + who + '</td><td><b>' + esc(fac || '–') + '</b>' + line([fi.address]) + line([], [mailCopy(fi.email, 'facility'), !r.facility_id && r.facility_text ? '<button type="button" class="nx-linkbtn" data-af="' + r.id + '">Add to facilities</button>' : ''].filter(Boolean).join(' · ')) +
            line([r.self_placement ? '' : 'Arranged', r.emailed_on ? 'Emailed ' + fmtDate(r.emailed_on) : ''], form) + '</td>' +
            '<td class="nx-rq-d">' + esc(fmtDate(r.created_at) || '–') + (r.created_by && r.created_by !== 'Google Form' ? line(['by ' + r.created_by]) : '') + '</td>' +
            '<td><select class="nx-sel sm" data-st="' + r.id + '" aria-label="Status">' + selectOpts(opts('placement', true), r.status || '', 'Not set') + '</select>' +
            (r.status === 'replied_granted' && r.self_placement && r.enrolment_id ? (placedE.has(r.enrolment_id) ? '<div class="nx-sub">In a batch</div>' : '<div class="nx-sub"><button type="button" class="nx-linkbtn" data-mv="' + r.id + '">Move to Others confirmed</button></div>') : '') + '</td>' +
            '<td><button class="nx-btn sm" data-ed="' + r.id + '">Update</button></td></tr>'; }).join('') + '</tbody></table></div>' : empty(PL.status || PL.when || q ? 'No requests match' : 'No placement requests');
        body._rows = rows;
      } else if (PL.tab === 'placements') {
        let query = 'select=*,nex_facilities(name),nex_enrolments(student_id,nex_students(id,first_name,last_name))&archived_at=is.null&order=start_date.desc.nullslast,created_at.desc'; if (PL.status) query += '&status=eq.' + PL.status; if (q) query += '&facility_text=ilike.*' + q + '*';
        ({ rows, total } = await selPage('nex_placements', query, from, to)); if (stale()) return;
        html = rows.length ? '<div class="nx-card-b nx-muted" style="padding-top:6px">Students are placed from the Batches tab, inside each aged care card. This list follows them once they are placed: update dates, hours and status here.</div><div class="nx-tablewrap"><table class="nx-table tight"><thead><tr><th>Student</th><th>Facility</th><th>Starts</th><th>Ends</th><th>Hours</th><th>Status</th><th></th></tr></thead><tbody>' + rows.map(r => { const s = (r.nex_enrolments || {}).nex_students; return '<tr><td>' + (s ? '<a href="#/students/' + s.id + '"><b>' + esc(fullName(s)) + '</b></a>' : '–') + '</td><td>' + esc((r.nex_facilities || {}).name || r.facility_text || '–') + '</td><td>' + esc(fmtDate(r.start_date) || '–') + '</td><td>' + esc(fmtDate(r.end_date) || '–') + '</td><td class="nx-num">' + esc(r.hours || '–') + '</td><td>' + pill('placement_stage', r.status) + '</td><td><button class="nx-btn sm" data-ed="' + r.id + '">Update</button></td></tr>'; }).join('') + '</tbody></table></div>' : empty('Nobody placed yet', 'Students are placed from a Batch: open an aged care card and add them there. They appear here once placed.');
        $$('[data-ed]', body).forEach(b => b.onclick = () => placementForm(rows.find(x => x.id === b.dataset.ed)));
      } else if (PL.tab === 'facilities') {
        const map = PL.fview === 'map';
        let query = 'select=*&order=name.asc'; if (q) query += '&name=ilike.*' + q + '*';
        if (map) query += '&limit=1000';
        if (map) { rows = await sel('nex_facilities', query); total = rows.length; } else ({ rows, total } = await selPage('nex_facilities', query, from, to));
        if (stale()) return;
        const bar = '<div class="nx-card-b" style="padding-bottom:0"><div class="nx-seg" id="plFv"><button data-v="list" aria-pressed="' + !map + '">List</button><button data-v="map" aria-pressed="' + map + '">Map</button></div></div>';
        html = map ? bar + '<div id="plMapHost"></div>' : rows.length ? bar + '<div class="nx-tablewrap"><table class="nx-table tight"><thead><tr><th>Facility</th><th>Suburb</th><th>Contact</th><th>Phone</th><th>Email</th><th></th></tr></thead><tbody>' + rows.map(r => '<tr><td><b>' + esc(r.name) + '</b></td><td>' + esc(r.suburb || '–') + '</td><td>' + esc(r.contact_name || '–') + '</td><td>' + esc(r.phone || '–') + '</td><td>' + esc(r.email || '–') + '</td><td><button class="nx-btn sm" data-ed="' + r.id + '">Edit</button></td></tr>').join('') + '</tbody></table></div>' : bar + empty('No facilities', 'Add the homes you place students with.');
        body.innerHTML = html;
        $$('#plFv button', body).forEach(b => b.onclick = () => { PL.fview = b.dataset.v; PL.page = 0; load(); });
        if (map) { $('#plFoot').hidden = true; plDrawFacilityMap($('#plMapHost', body), rows, facilityForm); }
        $$('[data-ed]', body).forEach(b => b.onclick = () => facilityForm(rows.find(x => x.id === b.dataset.ed)));
      } else {
        let query = 'select=*,nex_facilities(name)&order=added_at.desc'; if (q) query += '&or=(student_name.ilike.*' + q + '*,facility_text.ilike.*' + q + '*)';
        ({ rows, total } = await selPage('nex_blacklist', query, from, to)); if (stale()) return;
        html = rows.length ? '<div class="nx-tablewrap"><table class="nx-table tight"><thead><tr><th>Student or facility</th><th>Where allocated</th><th>Reason</th><th>Added</th><th></th></tr></thead><tbody>' + rows.map(r => '<tr><td><b>' + esc(r.student_name || (r.nex_facilities || {}).name || r.facility_text || '–') + '</b><div class="nx-muted" style="font-size:12px">' + esc(r.email || '') + '</div></td><td>' + esc(r.allocated_at || '–') + '</td><td>' + esc(r.reason || '–') + '</td><td>' + esc(fmtDate(r.added_at)) + '<div class="nx-muted" style="font-size:12px">' + esc(r.added_by || '') + '</div></td><td>' + '<button class="nx-btn sm' + lockCls(canPlc()) + '" data-rm="' + r.id + '"' + lockIf(canPlc(), LOCK.placement) + '>' + lockIco(canPlc()) + 'Remove</button>' + '</td></tr>').join('') + '</tbody></table></div>' : empty('Blacklist is empty');
        body.innerHTML = html; $$('[data-rm]', body).forEach(b => b.onclick = async () => { if (!canPlc()) return; if (await confirmBox('Remove from blacklist', 'Remove this entry?', 'Remove', true)) { try { await del('nex_blacklist', 'id=eq.' + b.dataset.rm); toast('Removed'); load(); } catch (e) { toast(e.message, true); } } });
      }
      if (PL.tab !== 'blacklist' && PL.tab !== 'facilities') body.innerHTML = html;   /* those two put their own markup in (facilities has to: the map is drawn into it) */
      if (PL.tab === 'requests') {
        $$('[data-ed]', body).forEach(b => b.onclick = () => requestForm(rows.find(x => x.id === b.dataset.ed)));
        $$('[data-af]', body).forEach(b => b.onclick = () => { const r = rows.find(x => x.id === b.dataset.af), fi = r.form_info || {};
          facilityForm({ name: r.facility_text, address: fi.address, email: fi.email, notes: fi.found ? 'How a student found it: ' + fi.found : null, active: true }, async row => { await upd('nex_placement_requests', 'id=eq.' + r.id, { facility_id: row.id, facility_text: null }); });   /* new facility, then link this request to it */
        });
        $$('[data-ln]', body).forEach(b => b.onclick = () => { const r = rows.find(x => x.id === b.dataset.ln);   /* attach a form answer to the student's record */
          pickEnrolment('Which student is ' + (r.student_name || 'this') + '?', async (en) => { try { await upd('nex_placement_requests', 'id=eq.' + r.id, { enrolment_id: en.id, student_name: null, student_email: null, student_phone: null }); toast('Linked'); load(); } catch (e) { toast(e.message, true); } }, r.student_name || r.student_email || '');
        });
        $$('[data-mv]', body).forEach(b => b.onclick = () => othersConfirmedAsk(rows.find(x => x.id === b.dataset.mv), async () => { load(); }));
        $$('[data-st]', body).forEach(el => el.onchange = async () => {   /* change the status right in the list */
          const r = rows.find(x => x.id === el.dataset.st), was = r.status || '';
          try { await upd('nex_placement_requests', 'id=eq.' + r.id, { status: el.value || null }); r.status = el.value || null; toast('Status updated'); chips(); } catch (e) { el.value = was; toast(e.message, true); return; }
          if (r.status === 'replied_granted' && was !== 'replied_granted' && r.self_placement) othersConfirmedAsk(r, async () => { load(); });   /* a granted self-placement goes to Others confirmed, with its own start date */
        });
      }
      if (PL.tab === 'blacklist') { /* already set */ }
      const fromN = total ? from + 1 : 0, toN = from + rows.length;
      $('#plFoot').innerHTML = '<span>' + (total != null ? (total ? fromN + '–' + toN + ' of ' + total.toLocaleString('en-AU') : '') : rows.length + ' shown') + '</span><span class="nx-btnrow"><button class="nx-btn sm" id="plPrev"' + (PL.page ? '' : ' disabled') + '>Previous</button><button class="nx-btn sm" id="plNext"' + (total != null && toN >= total ? ' disabled' : '') + '>Next</button></span>';
      $('#plPrev').onclick = () => { PL.page--; load(); }; $('#plNext').onclick = () => { PL.page++; load(); };
      if (PL.tab === 'facilities' && PL.fview === 'map') $('#plFoot').hidden = true;
    } catch (e) { body.innerHTML = empty('Could not load', e.message); }
  };
  $$('#plSeg button').forEach(b => b.onclick = () => { if ((PL.tab === 'hold' || PL.tab === 'batches') && RD.sets) RD.sets.at = 0;   /* someone may have been placed or taken off hold there: Ready reads again */
    PL.tab = b.dataset.v; PL.page = 0; PL.status = ''; PL.when = $('#plWhen').value = ''; $$('#plSeg button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); load(); });
  $('#plWhen').onchange = e => { PL.when = e.target.value; PL.page = 0; load(); };
  $('#plStatus').onchange = e => { PL.status = e.target.value; PL.page = 0; load(); };
  let t = 0; $('#plQ').addEventListener('input', e => { clearTimeout(t); t = setTimeout(() => { PL.q = e.target.value; PL.page = 0; load(); }, 300); });
  $('#plAdd').onclick = () => {
    if (PL.tab === 'requests') return pickEnrolment('New placement request', (en, st) => requestForm(null, en, st));
    if (PL.tab === 'facilities') return facilityForm(null);
    return blacklistForm();
  };
  const pip = $('#plPip'); viewWait(recurLoad().then(rows => recurDraw(pip, rows)));   /* Pip's question about a recurring aged care (pl-batches.js), in place before the page shows so nothing jumps */
  viewWait(load());
}

function pickEnrolment(title, cb, initial) {
  pickStudent(title, async st => {
    const en = await sel('nex_enrolments', 'select=*&student_id=eq.' + st.id + '&deleted_at=is.null&order=enrolled_on.desc.nullslast');
    if (!en.length) { toast(fullName(st) + ' has no enrolment yet. Add one on their record first.', true); return; }
    if (en.length === 1) return cb(en[0], st);
    const m = openModal({ title: 'Which enrolment?', footer: false, body: '<div class="nx-sel-opt">' + en.map(e => '<button type="button" class="nx-pick" data-id="' + e.id + '"><span><b>' + esc(qualName(e.qualification_id) || 'Enrolment') + '</b><small>' + esc(e.year || '') + ' · ' + esc(statusLabel('enrolment', e.stage)) + '</small></span><span class="nx-tag">Choose</span></button>').join('') + '</div>' });
    $$('.nx-pick', m.el).forEach(b => b.onclick = () => { m.close(); cb(en.find(x => x.id === b.dataset.id), st); });
  }, initial);
}
async function facilityOptions() { const f = await sel('nex_facilities', 'select=id,name&active=eq.true&order=name&limit=1000'); return f.map(x => ({ id: x.id, label: x.name })); }

async function requestForm(r, en, st) {
  r = r || {};
  if (!r.id && en && !await ppGate(await ppLoad(en.student_id), st ? fullName(st) : '', {})) return;   /* shows the team's flags (hold, English, irregular availability) before a request is sent */
  const fac = await facilityOptions();
  const f = [{ k: 'facility_id', label: 'Facility', type: 'select', options: fac, value: r.facility_id, blank: 'Type a name instead', full: true }, { k: 'facility_text', label: 'Facility name (if not in the list)', value: r.facility_text, full: true },
    { k: 'self_placement', label: 'Self placement (student found it)', type: 'check', value: r.self_placement }, { k: 'form_url', label: 'Self-sought form response (link)', type: 'url', value: r.form_url, placeholder: 'https://', full: true },
    { k: 'emailed_on', label: 'Email sent on', type: 'date', value: r.emailed_on, help: 'Recorded only. Yatra does not send the email.' },
    { k: 'status', label: 'Status', type: 'select', options: opts('placement', true), value: r.status || 'request_sent', blank: 'Not set' }, { k: 'note', label: 'Note', type: 'textarea', value: r.note, full: true }];
  const info = r.form_info || null;
  formModal(r.id ? 'Update placement request' : 'New placement request', f, async v => {
    if (r.id) await upd('nex_placement_requests', 'id=eq.' + r.id, v);
    else await ins('nex_placement_requests', Object.assign({ enrolment_id: en.id, created_by: ME.name }, v), true);
    toast('Saved'); render();
    if (r.id && v.status === 'replied_granted' && r.status !== 'replied_granted' && v.self_placement) setTimeout(() => othersConfirmedAsk(Object.assign({}, r, v)), 400);   /* after this window has closed */
  }, null, (r.student_name && !r.enrolment_id ? '<div class="nx-card-b" style="padding:0 0 10px"><b>Student on the form (not linked yet):</b> ' + esc([r.student_name, r.student_email, r.student_phone].filter(Boolean).join(' · ')) + '</div>' : '') + plInfoHtml(info));
}
/* The aged care details the student gave on the self-sought form (stored in form_info), as labelled lines */
const PL_INFO = [['address', 'Aged care address'], ['email', 'Aged care email'], ['found', 'How they found it'], ['referral', 'Referral and position'], ['talked_to', 'Person they spoke to'], ['approval', 'Manager approval'], ['emailed', 'Student emailed them'], ['extra', 'Anything else']];
function plInfoHtml(info) {
  if (!info || typeof info !== 'object') return '';
  const rows = PL_INFO.filter(([k]) => info[k]).map(([k, l]) => '<div style="display:flex;gap:10px;padding:2px 0"><span class="nx-muted" style="min-width:150px">' + l + '</span><span style="white-space:pre-wrap">' + esc(info[k]) + '</span></div>').join('');
  return rows ? '<div class="nx-card-b" style="padding:0 0 12px"><b>From the Google Form</b>' + rows + '</div>' : '';
}
async function placementForm(p, en, st) {
  p = p || {};
  if (!p.id && en && !await ppGate(await ppLoad(en.student_id), st ? fullName(st) : '', {})) return;
  const fac = await facilityOptions();
  const f = [{ k: 'facility_id', label: 'Facility', type: 'select', options: fac, value: p.facility_id, blank: 'Type a name instead', full: true }, { k: 'facility_text', label: 'Facility name (if not in the list)', value: p.facility_text, full: true },
    { k: 'start_date', label: 'Start date', type: 'date', value: p.start_date }, { k: 'end_date', label: 'End date', type: 'date', value: p.end_date }, { k: 'hours', label: 'Hours', type: 'number', value: p.hours },
    { k: 'status', label: 'Stage', type: 'select', options: opts('placement_stage', true), value: p.status, blank: 'Not set' }, btReasonField(p), { k: 'note', label: 'Note', type: 'textarea', value: p.note, full: true }];
  const fm = formModal(p.id ? 'Update placement' : 'New placement', f, async v => {
    btWithdrawCheck(p, v, true);   /* started placements: Withdrawn is always allowed (the confirm step is over), a reason is still needed */
    if (p.id) await upd('nex_placements', 'id=eq.' + p.id, v); else await ins('nex_placements', Object.assign({ enrolment_id: en.id, created_by: ME.name }, v), true);
    toast('Saved'); render();
  });
  btWireReason(fm, p);
}
function facilityForm(r, after) {
  r = r || {};
  formModal(r.id ? 'Edit facility' : 'New facility', [{ k: 'name', label: 'Name', value: r.name, required: true, full: true }, { k: 'address', label: 'Address', value: r.address, full: true }, { k: 'suburb', label: 'Suburb', value: r.suburb },
    { k: 'pin', label: 'Map pin', value: r.lat != null ? r.lat + ', ' + r.lng : '', placeholder: '-33.8688, 151.2093', help: 'Latitude, longitude. In Google Maps, right-click the building and click the numbers at the top of the menu to copy them. Leave empty for no pin.' },
    { k: 'contact_name', label: 'Contact person', value: r.contact_name }, { k: 'phone', label: 'Phone', type: 'tel', value: r.phone }, { k: 'email', label: 'Email', type: 'email', value: r.email },
    { k: 'active', label: 'Still placing students here', type: 'check', value: r.id ? r.active : true }, { k: 'notes', label: 'Notes', type: 'textarea', value: r.notes, full: true }], async v => {
    const pin = v.pin; delete v.pin;   /* "lat, lng" text -> the lat, lng and geo_exact columns; only touched when the box was changed */
    if ((pin || '') !== (r.lat != null ? r.lat + ', ' + r.lng : '')) {
      if (pin == null) { v.lat = null; v.lng = null; v.geo_exact = false; }
      else { const p = plParsePin(pin); if (!p) { const err = new Error('Map pin must be two numbers in Australia, like -33.8688, 151.2093.'); err.fieldEl = $('#f_pin'); throw err; } v.lat = p[0]; v.lng = p[1]; v.geo_exact = true; }
    }
    if (r.id) await upd('nex_facilities', 'id=eq.' + r.id, v);
    else if (after) { const row = await ins('nex_facilities', v); await after(row); } else await ins('nex_facilities', v, true);
    toast('Saved'); render();
  });
}
function blacklistForm() {
  let studentId = null;
  const m = formModal('Add to blacklist', [{ k: 'student_name', label: 'Student name', required: true }, { k: 'email', label: 'Email', type: 'email' }, { k: 'allocated_at', label: 'Where they were allocated', full: true }, { k: 'reason', label: 'Reason', type: 'textarea', required: true, full: true }], async v => {
    await ins('nex_blacklist', Object.assign({ student_id: studentId, added_by: ME.name }, v), true); toast('Added'); render();
  }, 'Add', '<div style="margin-bottom:14px"><button type="button" class="nx-btn" id="blFind">' + ico('search') + 'Find an existing student</button></div>');
  $('#blFind', m.el).onclick = () => pickStudent('Find a student', s => { studentId = s.id; $('#f_student_name', m.el).value = fullName(s); $('#f_email', m.el).value = s.email || ''; });
}

/* ---------- "Send placement documents email" box on the Overview ----------
   Evershine sets Placement plan = Yes on a class booking; that student appears here for the Placement team to review.
   Untick anyone to hold them back, Skip to take them off for good, then Send. The email goes from the placement mailbox
   (edge function nex-send-placement-docs). Each send is recorded in nex_placement_doc_mail. One line per student, and nobody who has had this email comes up again (pmOnePerStudent). */
async function placementMailLoad() {   /* everyone can see the list; only the Placement team and admins can send or skip (locked below) */
  const two = await ctReady();
  const bk = (await sel('nex_class_bookings', 'select=id,name,phone,email,student_id,created_at' + (two ? ',use_email2' : '') + ',nex_class_sessions(class_date),' + ctCols() + '&placement_plan=eq.yes&order=created_at.desc&limit=200')).map(ctApplyBooking);   /* name and email as the record has them now */
  if (!bk.length) return [];
  const sids = Array.from(new Set(bk.map(b => b.student_id).filter(Boolean)));
  const [done, sentBox, sentLog] = await Promise.all([
    sel('nex_placement_doc_mail', 'select=booking_id&booking_id=in.' + inList(bk.map(b => b.id))),
    psChunks(sids, c => selAll('nex_placement_doc_mail', 'select=student_id,booking_id&status=eq.sent&student_id=in.' + inList(c) + '&order=booking_id')),
    psChunks(sids, c => selAll('nex_placement_email_log', 'select=student_id&status=eq.sent&student_id=in.' + inList(c)))
  ]);   /* a failed check throws, so nobody is offered a second email by mistake */
  return pmOnePerStudent(bk, new Set(done.map(x => x.booking_id)), new Set(sentBox.concat(sentLog).map(x => x.student_id)));
}
/* One line per student (22 Dec 2026): a student who comes on two class days has two bookings, but gets this email once. Anyone already emailed, from this box or from their record, is left out.
   bk is newest first; b.also holds the other bookings of the same student, so Skip takes all of them off together. A booking with no student record stands on its own. */
function pmOnePerStudent(bk, done, emailed) {
  const by = new Map(), out = [];
  bk.forEach(b => {
    if (done.has(b.id) || (b.student_id && emailed.has(b.student_id))) return;
    const first = b.student_id && by.get(b.student_id);
    if (first) { first.also.push(b.id); return; }
    b.also = []; if (b.student_id) by.set(b.student_id, b); out.push(b);
  });
  return out;
}
const pmSkipRows = b => [b.id].concat(b.also || []).map(id => ({ booking_id: id, student_id: b.student_id || null, to_email: b.email || null, status: 'skipped' }));
/* The two Overview placement boxes fold away (they can be long). Closed unless the person opened them; the choice is kept in this browser. */
const plcFoldOpen = k => { try { return localStorage.getItem('nx_fold_' + k) === '1'; } catch (e) { return false; } };
const plcFoldHead = (k, title, note) => '<button type="button" class="nx-sec-h" data-fold="' + k + '" aria-expanded="' + plcFoldOpen(k) + '">' + ico('chev') + '<span>' + esc(title) + '</span><span class="nx-muted" style="margin-left:auto;font-weight:400">' + esc(note) + '</span></button>';
const plcFoldBody = k => '<div' + (plcFoldOpen(k) ? '' : ' hidden') + '>';
function plcFoldBind(box) {
  const h = $('.nx-sec-h', box); if (!h) return;
  h.onclick = () => { const open = h.getAttribute('aria-expanded') !== 'true'; h.setAttribute('aria-expanded', String(open)); h.nextElementSibling.hidden = !open; try { localStorage.setItem('nx_fold_' + h.dataset.fold, open ? '1' : '0'); } catch (e) {} };
}
function placementMailCard(rows) {
  if (rows === null) return '<div class="nx-card" id="pmBox"><div class="nx-card-h"><h3>Send placement documents email</h3></div><div class="nx-card-b nx-btnrow"><span class="nx-muted">Could not load this list. Check your connection and try again.</span><button type="button" class="nx-btn sm" id="pmRetry">Try again</button></div></div>';
  if (!rows || !rows.length) return '';
  const one = x => Array.isArray(x) ? x[0] : x;
  return '<div class="nx-card" id="pmBox">' + plcFoldHead('pm', 'Send placement documents email', rows.length + (rows.length === 1 ? ' student' : ' students') + ' set to Placement plan: Yes') + plcFoldBody('pm') +
    '<div class="nx-card-b nx-muted" style="padding-bottom:6px">From the placement mailbox. Review and send to everyone, or untick anyone you are not ready to send to. Skip takes someone off the list.</div><ul class="nx-list">' +
    rows.map(b => { const ses = one(b.nex_class_sessions), to = (b.email || '').trim(), nm = b.name || '(no name)';
      return '<li><span><b>' + esc(nm) + '</b><small class="nx-muted" style="display:block">' + esc([ses && ses.class_date ? 'Class ' + fmtDate(ses.class_date) : '', to || 'No email address'].filter(Boolean).join(' · ')) + '</small></span>' +
        '<button type="button" class="nx-btn sm' + lockCls(canPlacementMail()) + '" data-pmskip="' + b.id + '"' + lockIf(canPlacementMail(), LOCK.placement) + '>' + lockIco(canPlacementMail()) + 'Skip</button></li>'; }).join('') +
    '</ul><div class="nx-card-b nx-btnrow"><button type="button" class="nx-btn primary' + lockCls(canPlacementMail()) + '" id="pmSend"' + lockIf(canPlacementMail(), LOCK.placement) + '>' + lockIco(canPlacementMail(), 'mail') + 'Review and send</button><button type="button" class="nx-btn' + lockCls(canPlacementMail()) + '" id="pmSkipAll"' + lockIf(canPlacementMail(), LOCK.placement) + '>' + lockIco(canPlacementMail()) + 'Skip all</button></div></div></div>';
}
function bindPlacementMail(rows) {
  const box = $('#pmBox'); if (!box) return;
  const again = $('#pmRetry', box); if (again) { again.onclick = () => render(); return; }
  plcFoldBind(box);
  const one = x => Array.isArray(x) ? x[0] : x;
  $$('[data-pmskip]', box).forEach(btn => btn.onclick = async () => {
    const b = rows.find(x => x.id === btn.dataset.pmskip); if (!b) return;
    if (!await confirmBox('Skip this email', 'Take this student off the list without emailing them? You can still email them from their record later.', 'Skip')) return;
    try {
      await api('nex_placement_doc_mail?on_conflict=booking_id', { method: 'POST', body: pmSkipRows(b), headers: { Prefer: 'resolution=merge-duplicates,return=minimal' } });
      toast('Skipped'); render();
    } catch (e) { toast(e.message, true); }
  });
  /* Skip all: the same as pressing Skip on every student in this box (one save) */
  $('#pmSkipAll', box).onclick = async () => {
    const n = rows.length;
    if (!await confirmBox('Skip all ' + n + (n === 1 ? ' email' : ' emails'), 'Take ' + (n === 1 ? 'this student' : 'all ' + n + ' students') + ' off the list without emailing ' + 'them' + '? You can still email each person from their record later.', 'Skip all', true)) return;
    try {
      await api('nex_placement_doc_mail?on_conflict=booking_id', { method: 'POST', body: rows.flatMap(pmSkipRows), headers: { Prefer: 'resolution=merge-duplicates,return=minimal' } });
      toast('Skipped ' + n + (n === 1 ? ' student' : ' students')); render();
    } catch (e) { showError(e); }
  };
  $('#pmSend', box).onclick = () => mailDialog({ title: 'Send placement documents email', fn: 'nex-send-placement-docs', htmlPreview: true, empty: 'Nobody is waiting for this email.', onDone: () => render(),
    load: async () => (await placementMailLoad()).map(b => {   /* read again: a colleague may have emailed someone since this page was opened */ const ses = one(b.nex_class_sessions), to = (b.email || '').trim();
      return { id: b.id, name: b.name || '(no name)', sub: [ses && ses.class_date ? 'Class ' + fmtDate(ses.class_date) : '', to].filter(Boolean).join(' · '), off: !to, offNote: 'No email address' }; }) });
}

/* ---------- Placement status: who is ready for the placement email ----------
   Nothing here sends anything. It only tells the Placement team who to email, and the email is still sent by hand (edge function nex-send-placement-docs, student_id mode).
   Setting Placement status = Yes when a lead is added never counts on its own: the student must also have paid.
   The status is nex_enrolments.placement_status. psPlacementState still reads it as Yes / No / unknown through psPlcOf (pl-core.js):
     Yes (plc_interested) = yes; Not decided (plc_nyc), No (confirmed_no_plc), Done (plc_done) = no; blank = unknown.
   Sydney (not outside Sydney): ready only when ALL of these are true, and then the student is on the "Ready to send" list:
     Placement status is Yes, paid at least the placement minimum (nex_student_paid.paid_total, the same figure as paid_ok in nex_placement_queue; rejected payments do not count),
     they attended a class (a non-renewal booking marked attended) or are set to No class needed, and no placement email has been sent or skipped for them.
   Outside Sydney: Placement status is whatever staff chose. At the minimum paid (and not No) the Placement team gets a hint to send the email. Class is not needed.
   Class only students (they are not doing placement), archived students, deleted enrolments and ended stages are never listed.
   The needed columns come from scripts/sql/placement-status-enrolment.sql (course type) and placement-status-enrolment-move.sql (placement_status). Until both are run, PS.ready and PS.plc are not both true and none of this shows. */
function psPlacementState(o) {
  if (!o || o.sent || o.course === 'class_only') return '';
  if (!(Number(o.paid) >= Number(o.min))) return '';   /* also covers a payment that was rejected or refunded since */
  if (o.outside) return o.plc === 'no' ? '' : 'hint';
  return o.plc === 'yes' && (o.attended || o.aid) ? 'ready' : '';
}
const psLive = e => e && !e.deleted_at && !PP_ENDED.split(',').includes(e.stage || '');
const psOne = x => Array.isArray(x) ? x[0] : x;
/* run a lookup for a long list of student ids, 80 at a time; selAll pages each one, so no row is cut off */
async function psChunks(ids, fn) {
  const jobs = [];
  for (let i = 0; i < ids.length; i += 80) jobs.push(fn(ids.slice(i, i + 80)));
  return [].concat(...(await Promise.all(jobs)));   /* the chunks run side by side, so a long list is not one request after another */
}
/* The Overview list: students who are ready (Sydney) or have reached the minimum (outside Sydney). Placement team and admins only.
   Nothing is cut off: the people are read with selAll (every page, newest first), already limited by the database to those who have paid the minimum, whose
   enrolment is live and not at an ended stage, and (Sydney) whose Placement status is Yes. "Already emailed" and "attended" are then looked up for every one of them.
   It returns [] until the SQL has been run. Any failure throws (the Overview shows "Could not load" with Try again), so a failed check never lists someone twice. */
/* The list is kept off (23 Dec 2026). Course type is on, but this list would start with every past student who was never emailed from Yatra, thousands of them, with one button
   to email them all and a very slow Overview. Turn it on only once it has a start date. The hint on one student's own record is not affected. */
const PS_LIST = false;
async function psMailLoad() {   /* everyone can see the list; only the Placement team and admins can send (locked below) */
  if (!PS_LIST || !(await psReady()) || !PS.plc) return [];
  const [min, two] = await Promise.all([btMin(), ctReady()]);
  const S = 'id,first_name,last_name,email,outside_sydney,course_type' + (two ? ',email2' : ''), E = 'id,stage,placement_status,class_needed,deleted_at';
  const live = 'nex_enrolments.deleted_at=is.null&nex_enrolments.or=(stage.is.null,stage.not.in.(' + PP_ENDED + '))';   /* the ended stages are left out by the database, a missing stage is not an ended one */
  const base = '&deleted_at=is.null&nex_student_paid.paid_total=gte.' + min + '&order=created_at.desc,id.asc';
  const [syd, out] = await Promise.all([
    selAll('nex_students', 'select=' + S + ',nex_student_paid!inner(paid_total),nex_enrolments!inner(' + E + ')' + base + '&nex_enrolments.placement_status=eq.plc_interested&' + live + '&or=(outside_sydney.is.null,outside_sydney.eq.false)'),
    selAll('nex_students', 'select=' + S + ',nex_student_paid!inner(paid_total),nex_enrolments!inner(' + E + ')' + base + '&outside_sydney=eq.true&' + live)
  ]);
  const cand = syd.concat(out).filter(s => s.course_type !== 'class_only' && (s.nex_enrolments || []).some(psLive));   /* Class only: not doing placement */
  if (!cand.length) return [];
  const ids = cand.map(s => s.id), attended = new Set(), mailed = new Set();
  /* done = an email sent from the record (nex_placement_email_log, status sent, the same as the record page) or any row in nex_placement_doc_mail (sent or skipped) */
  const [bks, logs, docs] = await Promise.all([
    psChunks(ids, c => selAll('nex_class_bookings', 'select=student_id,nex_class_sessions(kind)&status=eq.attended&student_id=in.' + inList(c))),
    psChunks(ids, c => selAll('nex_placement_email_log', 'select=student_id&status=eq.sent&student_id=in.' + inList(c))),
    psChunks(ids, c => selAll('nex_placement_doc_mail', 'select=student_id&student_id=in.' + inList(c)))
  ]);   /* any failure throws, so a failed check never lists someone twice */
  bks.forEach(b => { const ses = psOne(b.nex_class_sessions); if (!ses || ses.kind !== 'renewal') attended.add(b.student_id); });
  logs.concat(docs).forEach(x => mailed.add(x.student_id));
  const rows = [];
  cand.forEach(s => {
    const outside = !!s.outside_sydney, paid = Number((psOne(s.nex_student_paid) || {}).paid_total || 0);
    let best = null;
    (s.nex_enrolments || []).filter(psLive).forEach(e => { const kind = psPlacementState({ outside, plc: psPlcOf(e.placement_status), aid: e.class_needed === 'none', course: s.course_type, attended: attended.has(s.id), paid, min, sent: mailed.has(s.id) }); if (kind && (!best || kind === 'ready')) best = { kind, plc: e.placement_status || '', aid: e.class_needed === 'none' }; });
    if (best) rows.push({ id: s.id, name: fullName(s), email: ctTxt(s.email) || ctTxt(s.email2), kind: best.kind, plc: best.plc, aid: best.aid, paid, min });
  });
  return rows.sort((a, b) => a.name.localeCompare(b.name));
}
/* A student who is still on the older "Send placement documents email" box (Placement plan = Yes on a booking) is left off this list, so nobody is prompted on both.
   Sending from either one marks the other done: the edge function nex-send-placement-docs, in student_id mode, logs the send and marks that student's waiting bookings as sent. */
function psDedupe(rows, waiting) {
  if (!Array.isArray(rows)) return rows;
  const w = new Set((waiting || []).map(b => b.student_id).filter(Boolean));
  return rows.filter(r => !w.has(r.id));
}
function psMailCard(rows) {
  if (rows === null) return '<div class="nx-card" id="psBox"><div class="nx-card-h"><h3>Placement email: who to send to</h3></div><div class="nx-card-b nx-btnrow"><span class="nx-muted">Could not load this list. Check your connection and try again.</span><button type="button" class="nx-btn sm" id="psRetry">Try again</button></div></div>';
  if (!rows || !rows.length) return '';
  const ready = rows.filter(r => r.kind === 'ready'), hint = rows.filter(r => r.kind === 'hint');
  const who = r => '<a href="#/students/' + esc(r.id) + '"><b>' + esc(r.name) + '</b></a>';
  const mail = r => r.email || 'No email address';
  const sub = a => '<small class="nx-muted" style="display:block;overflow-wrap:anywhere">' + esc(a.join(' · ')) + '</small>';
  return '<div class="nx-card" id="psBox">' + plcFoldHead('ps', 'Placement email: who to send to', rows.length + (rows.length === 1 ? ' student' : ' students')) + plcFoldBody('ps') +
    (ready.length ? '<div class="nx-card-b" style="padding-bottom:6px"><b>Ready to send</b><div class="nx-muted">Placement status is ' + esc(statusLabel('placement_queue', 'plc_interested')) + ', they have paid ' + esc(money(ready[0].min)) + ' or more and finished class (or are set to No class needed).</div></div><ul class="nx-list">' +
      ready.map(r => '<li><span style="min-width:0">' + who(r) + sub([money(r.paid) + ' paid', r.aid ? 'No class needed' : 'Class done', mail(r)]) + '</span></li>').join('') +
      '</ul><div class="nx-card-b nx-btnrow"><button type="button" class="nx-btn primary' + lockCls(canPlacementMail()) + '" id="psSend"' + lockIf(canPlacementMail(), LOCK.placement) + '>' + lockIco(canPlacementMail(), 'mail') + 'Review and send</button></div>' : '') +
    (hint.length ? '<div class="nx-card-b" style="padding-bottom:6px"><b>Outside Sydney: send the placement email</b><div class="nx-muted">They have paid ' + esc(money(hint[0].min)) + ' or more. No class is needed.</div></div><ul class="nx-list">' +
      hint.map(r => '<li><span style="min-width:0">' + who(r) + sub([money(r.paid) + ' paid', 'Placement status: ' + (r.plc ? statusLabel('placement_queue', r.plc) : 'Not decided'), mail(r)]) + '</span>' +
        '<button type="button" class="nx-btn sm' + lockCls(canPlacementMail()) + '" data-pssend="' + esc(r.id) + '" aria-label="Send the placement email to ' + esc(r.name) + '"' + lockIf(canPlacementMail(), LOCK.placement) + '>' + lockIco(canPlacementMail(), 'mail') + 'Send</button></li>').join('') + '</ul>' : '') + '</div></div>';
}
function bindPsMail(rows) {
  const box = $('#psBox'); if (!box) return;
  plcFoldBind(box);
  const retry = $('#psRetry', box); if (retry) { retry.onclick = () => { retry.disabled = true; render(); }; return; }
  const open = list => { if (!canPlacementMail()) return toast('Only the Placement team can send the placement email.', true);
    return mailDialog({ title: 'Send placement email', fn: 'nex-send-placement-docs', key: 'student_id', htmlPreview: true, empty: 'Nobody is waiting for this email.', onDone: () => render(),
      load: async () => list.map(r => ({ id: r.id, name: r.name, sub: r.email, off: !r.email, offNote: 'No email address' })) }); };
  const all = $('#psSend', box); if (all) all.onclick = () => open(rows.filter(r => r.kind === 'ready'));
  $$('[data-pssend]', box).forEach(b => b.onclick = () => open(rows.filter(r => r.id === b.dataset.pssend)));
}
/* the same rule for one student, for their record (the hint beside the placement email button). Loaded for the Placement team and admins only. */
async function psRecordLoad(id) {
  if (!(await psReady()) || !PS.plc) return null;
  const [paid, min, skipped] = await Promise.all([sel('nex_student_paid', 'select=paid_total&student_id=eq.' + id), btMin(), sel('nex_placement_doc_mail', 'select=status&status=eq.skipped&student_id=eq.' + id + '&limit=1')]);
  return { paid: Number((paid[0] || {}).paid_total || 0), min, skipped: skipped.length > 0 };
}
function psRecordState(c) {
  const i = c.psInfo; if (!i || !PS.ready || !PS.plc || c.s.deleted_at || i.skipped || lastPlacementMail(c)) return '';
  const attended = (c.books || []).some(b => b.status === 'attended' && (b.nex_class_sessions || {}).kind !== 'renewal');
  let best = '';
  (c.enr || []).filter(psLive).forEach(e => { const k = psPlacementState({ outside: !!c.s.outside_sydney, plc: psPlcOf(e.placement_status), aid: e.class_needed === 'none', course: c.s.course_type, attended, paid: i.paid, min: i.min, sent: false }); if (k && (!best || k === 'ready')) best = k; });
  return best;
}
