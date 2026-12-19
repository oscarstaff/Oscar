'use strict';
/* pl-teamreport.js · Yatra · Team report.
   One of the Yatra files loaded by nex.html (list and order: PL_FILES in the loader). All of them share one global scope. */
/* =========================================================
   Yatra staff pages, copied from Nexus (15 Nov 2026): Team report and the Pip FAQ helper.
   Team report reads and writes the same tables as Nexus (processing_reports, processing_metrics,
   placement_weekly), so an entry made in either app shows in both.
   ========================================================= */

/* ---------- Team report ---------- */
const TR_SHAPES = { processing: 'metrics', enrolment: 'log', evershine: 'log', placement: 'placement' };
const TR_NO_REPORT = { evershine: true };
const TR_DAYS = 6;   /* Monday to Saturday */
const TR = { team: '', date: '', week: '', metrics: [], editing: null, pl: null };
const tKey = t => String(t || '').trim().toLowerCase();
function trMonday(d) { const x = new Date(d + 'T12:00:00'); const wd = (x.getDay() + 6) % 7; x.setDate(x.getDate() - wd); return x.toLocaleDateString('en-CA'); }
function trAdd(d, n) { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return x.toLocaleDateString('en-CA'); }
function trDay(d) { const x = new Date(d + 'T12:00:00'); return x.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' }); }
function trLines(v) { return String(v || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean); }
route(/^\/teamreport$/, async () => {
  const me = await loadMe();
  let teams = [];
  if (ME.hub) { const all = await sel('staff_credentials', 'select=team'); teams = Array.from(new Set((all || []).map(r => r.team).filter(Boolean))).filter(t => !TR_NO_REPORT[tKey(t)]).sort(); }
  if (!TR.team || (!ME.hub && tKey(TR.team) !== tKey(me.team))) TR.team = (ME.hub && teams.length && (!me.team || TR_NO_REPORT[tKey(me.team)])) ? teams[0] : (me.team || '');
  const team = TR.team, shape = TR_SHAPES[tKey(team)] || 'log';
  if (!team) return pageHead('chart', 'Team report', 'Team report', '') + '<div class="nx-card">' + empty('You are not in a team yet', 'An admin sets your team in Oprs EMS. Once that is done your daily entries and weekly report appear here.') + '</div>';
  if (TR_NO_REPORT[tKey(team)]) return pageHead('chart', team, 'Team report', '') + '<div class="nx-card">' + empty('The ' + team + ' team does not use the team report', 'There is nothing to fill in here.') + '</div>';
  const canEnter = ME.hub || tKey(me.team) === tKey(team);   /* other teams' reports are for hub admins, as in Nexus */
  const isLead = ME.hub || ((me.shiftAdmin || me.shiftops) && tKey(me.team) === tKey(team));   /* the weekly report: hub admins for any team, otherwise the team's own lead (the database checks the same, team_lead_ok) */
  const today = sydToday();
  if (!TR.date) TR.date = today; if (!TR.week) TR.week = trMonday(today);
  TR.metrics = shape === 'metrics' ? (await sel('processing_metrics', 'select=metric_key,label,sort_order,archived&team=eq.' + encodeURIComponent(team) + '&order=sort_order.asc')).filter(m => !m.archived) : [];
  const M = TR.metrics;

  afterRender(() => {
    /* --- daily entry --- */
    const dateEl = $('#trDate'), tasksEl = $('#trTasks'), saveBtn = $('#trSave'), msg = $('#trMsg');
    const loadDay = async () => {
      if (!canEnter) return;
      const rows = await sel('processing_reports', 'select=metrics,tasks&staff_name=eq.' + encodeURIComponent(ME.name) + '&report_date=eq.' + TR.date + '&limit=1');
      const row = rows && rows[0], vals = (row && row.metrics) || {};
      M.forEach(m => { const el = document.getElementById('trM_' + m.metric_key); if (el) el.value = row ? (vals[m.metric_key] != null ? vals[m.metric_key] : 0) : ''; });
      tasksEl.value = row ? (row.tasks || '') : '';
      $('#trEntryH').textContent = (row ? 'Edit entry for ' : 'Entry for ') + trDay(TR.date);
    };
    const myWeek = async () => {
      const box = $('#trWeek'); if (!box) return; holdBody(box);
      const mon = TR.week, sun = trAdd(mon, TR_DAYS - 1);
      let rows;
      try { rows = await sel('processing_reports', 'select=report_date,metrics,tasks&staff_name=eq.' + encodeURIComponent(ME.name) + '&report_date=gte.' + mon + '&report_date=lte.' + sun + '&order=report_date.asc'); }
      catch (e) { box.innerHTML = empty('Could not load this week', e.message); return; }
      const by = {}; (rows || []).forEach(r => by[r.report_date] = r);
      $('#trWeekL').textContent = trDay(mon) + ' to ' + trDay(sun);
      const tot = {}; M.forEach(m => tot[m.metric_key] = 0);
      box.innerHTML = '<div class="nx-tablewrap"><table class="nx-table tight auto"><thead><tr><th>Day</th>' + M.map(m => '<th class="nx-right">' + esc(m.label) + '</th>').join('') + '<th>Tasks</th><th></th></tr></thead><tbody>' +
        Array.from({ length: TR_DAYS }, (_, i) => trAdd(mon, i)).map(d => {
          const r = by[d], v = (r && r.metrics) || {};
          M.forEach(m => tot[m.metric_key] += Number(v[m.metric_key] || 0));
          return '<tr><td class="nx-num">' + esc(trDay(d)) + '</td>' + M.map(m => '<td class="nx-right nx-num">' + (r ? Number(v[m.metric_key] || 0) : '<span class="nx-muted">–</span>') + '</td>').join('') + '<td>' + (r && trLines(r.tasks).length ? esc(trLines(r.tasks).join(' · ')) : '<span class="nx-muted">–</span>') + '</td><td class="nx-right">' + (canEnter && d <= today ? '<button class="nx-btn sm" data-ed="' + d + '">' + (r ? 'Edit' : 'Add') + '</button>' : '') + '</td></tr>';
        }).join('') + (M.length ? '<tr class="nx-totrow"><td>Total</td>' + M.map(m => '<td class="nx-right nx-num">' + tot[m.metric_key] + '</td>').join('') + '<td></td><td></td></tr>' : '') + '</tbody></table></div>';
      $$('[data-ed]', box).forEach(b => b.onclick = () => { TR.date = b.dataset.ed; dateEl.value = TR.date; loadDay().then(() => { tasksEl.focus(); }); });
    };
    if (canEnter) {
      dateEl.onchange = () => { if (dateEl.value && dateEl.value <= today) { TR.date = dateEl.value; loadDay(); } else dateEl.value = TR.date; };
      saveBtn.onclick = async () => {
        const vals = {}; M.forEach(m => { const el = document.getElementById('trM_' + m.metric_key); const v = el ? parseInt(el.value, 10) : 0; vals[m.metric_key] = isNaN(v) || v < 0 ? 0 : v; });
        saveBtn.classList.add('busy'); saveBtn.disabled = true; msg.textContent = '';
        try {
          await api('processing_reports?on_conflict=staff_name,report_date', { method: 'POST', body: { staff_name: ME.name, report_date: TR.date, metrics: vals, tasks: tasksEl.value.trim(), updated_at: new Date().toISOString() }, headers: { Prefer: 'resolution=merge-duplicates,return=minimal' } });
          toast('Saved for ' + trDay(TR.date)); TR.week = trMonday(TR.date); await Promise.all([loadDay(), myWeek()]);
        } catch (e) { msg.textContent = 'Not saved. ' + e.message; }
        saveBtn.classList.remove('busy'); saveBtn.disabled = false;
      };
      $('#trPrev').onclick = () => { TR.week = trAdd(TR.week, -7); myWeek(); };
      $('#trNext').onclick = () => { TR.week = trAdd(TR.week, 7); myWeek(); };
      $('#trThis').onclick = () => { TR.week = trMonday(today); myWeek(); };
      viewWait(Promise.all([loadDay(), myWeek()]));
    }
    const tp = $('#trTeam'); if (tp) tp.onchange = () => { TR.team = tp.value; TR.pl = null; render(); };

    /* --- weekly placement sections (Placement team leads) --- */
    const plHost = $('#trPl');
    const PLC = { cancellations: [['student', 'Student'], ['facility', 'Facility'], ['reason', 'Reason'], ['action', 'Action taken']], facility_issues: [['facility', 'Facility'], ['issue', 'Issue'], ['status', 'Status']], student_issues: [['student', 'Student'], ['issue', 'Issue'], ['status', 'Current status']] };
    const PLT = { cancellations: '2. Placement cancellations', facility_issues: '3. Facility issues', student_issues: '4. Student issues' };
    const plHarvest = () => {
      Object.keys(PLC).forEach(k => $$('[data-pl="' + k + '"]', plHost).forEach(el => { const i = +el.dataset.i; TR.pl[k] = TR.pl[k] || []; TR.pl[k][i] = TR.pl[k][i] || {}; TR.pl[k][i][el.dataset.f] = el.value; }));
      const num = id => { const el = $('#' + id, plHost); return el && el.value !== '' ? Math.max(0, +el.value || 0) : null; };
      TR.pl.students = { total: num('plTotal'), within_nsw: num('plIn'), outside_nsw: num('plOut') };
    };
    const plPaint = () => {
      const s = TR.pl.students || {}, nv = v => v != null ? esc(v) : '';
      plHost.innerHTML = '<div class="nx-plsec"><h4>1. Placement students who started this week</h4><div class="nx-form three"><div><label class="nx-lbl" for="plTotal">Total</label><input class="nx-in" type="number" min="0" id="plTotal" value="' + nv(s.total) + '"></div><div><label class="nx-lbl" for="plIn">Within Sydney or NSW</label><input class="nx-in" type="number" min="0" id="plIn" value="' + nv(s.within_nsw) + '"></div><div><label class="nx-lbl" for="plOut">Outside NSW or regional</label><input class="nx-in" type="number" min="0" id="plOut" value="' + nv(s.outside_nsw) + '"></div></div></div>' +
        Object.keys(PLC).map(k => { const arr = Array.isArray(TR.pl[k]) ? TR.pl[k] : []; return '<div class="nx-plsec"><h4>' + PLT[k] + '</h4>' + (arr.length ? '<div class="nx-tablewrap"><table class="nx-table tight auto"><thead><tr>' + PLC[k].map(c => '<th>' + c[1] + '</th>').join('') + '<th></th></tr></thead><tbody>' + arr.map((row, i) => '<tr>' + PLC[k].map(c => '<td><input class="nx-in sm" style="width:100%;min-width:110px" aria-label="' + c[1] + '" data-pl="' + k + '" data-i="' + i + '" data-f="' + c[0] + '" value="' + esc((row || {})[c[0]] || '') + '"></td>').join('') + '<td class="nx-right"><button class="nx-btn sm quiet" data-del="' + k + '" data-i="' + i + '" aria-label="Remove row">' + ico('x') + '</button></td></tr>').join('') + '</tbody></table></div>' : '<div class="nx-muted" style="margin:4px 0 8px">None this week.</div>') + '<button class="nx-btn sm" data-add="' + k + '">' + ico('plus') + 'Add row</button></div>'; }).join('') +
        '<div class="nx-btnrow" style="margin-top:8px"><button class="nx-btn primary" id="plSave">Save weekly sections</button><span class="nx-err" id="plMsg" role="alert"></span></div>';
      $$('[data-add]', plHost).forEach(b => b.onclick = () => { plHarvest(); (TR.pl[b.dataset.add] = TR.pl[b.dataset.add] || []).push({}); plPaint(); });
      $$('[data-del]', plHost).forEach(b => b.onclick = () => { plHarvest(); TR.pl[b.dataset.del].splice(+b.dataset.i, 1); plPaint(); });
      $('#plSave', plHost).onclick = async e => {
        if (!isLead) return;
        plHarvest(); const btn = e.currentTarget; btn.classList.add('busy'); btn.disabled = true;
        try { await api('placement_weekly?on_conflict=team,week_start', { method: 'POST', body: { team, week_start: trMonday($('#trRepWeek').value || today), students: TR.pl.students || {}, cancellations: TR.pl.cancellations || [], facility_issues: TR.pl.facility_issues || [], student_issues: TR.pl.student_issues || [], updated_by: ME.name, updated_at: new Date().toISOString() }, headers: { Prefer: 'resolution=merge-duplicates,return=minimal' } }); toast('Weekly sections saved'); }
        catch (err) { $('#plMsg', plHost).textContent = 'Not saved. ' + err.message; }
        btn.classList.remove('busy'); btn.disabled = false;
      };
    };
    const plLoad = async () => {
      const mon = trMonday($('#trRepWeek').value || today);
      const rows = await sel('placement_weekly', 'select=students,cancellations,facility_issues,student_issues&team=eq.' + encodeURIComponent(team) + '&week_start=eq.' + mon + '&limit=1');
      TR.pl = (rows && rows[0]) || { students: {}, cancellations: [], facility_issues: [], student_issues: [] };
      plPaint();
    };

    /* --- weekly team report (leads and admins) --- */
    const out = $('#trOut'), gen = $('#trGen');
    if (gen) {
      const wk = $('#trRepWeek');
      wk.onchange = () => { if (plHost) plLoad().catch(() => {}); out.innerHTML = ''; $('#trPdf').hidden = true; };
      if (plHost) viewWait(plLoad().catch(() => {}));
      gen.onclick = async () => {
        gen.classList.add('busy'); gen.disabled = true; holdBody(out);
        try { out.innerHTML = await teamReportHtml(team, shape, M, trMonday(wk.value || today)); $('#trPdf').hidden = false; }
        catch (e) { out.innerHTML = empty('Could not build the report', e.message); }
        gen.classList.remove('busy'); gen.disabled = false;
      };
      $('#trPdf').onclick = async e => {
        const b = e.currentTarget; b.classList.add('busy'); b.disabled = true;
        try { await trDownloadPdf(); } catch (err) { showError(err); }
        b.classList.remove('busy'); b.disabled = false;
      };
    }
  });

  const teamPick = ME.hub && teams.length > 1 ? '<select class="nx-sel sm" id="trTeam" aria-label="Team">' + teams.map(t => '<option' + (t === team ? ' selected' : '') + '>' + esc(t) + '</option>').join('') + '</select>' : '';
  return pageHead('chart', team + ' team', 'Team report', teamPick) +
    (canEnter ? '<div class="nx-card nx-noprint"><div class="nx-card-h"><h3 id="trEntryH">Entry for ' + esc(trDay(TR.date)) + '</h3><input class="nx-in sm" type="date" id="trDate" aria-label="Day" max="' + today + '" value="' + esc(TR.date) + '"></div><div class="nx-card-b">' +
      (M.length ? '<div class="nx-form three">' + M.map(m => '<div><label class="nx-lbl" for="trM_' + esc(m.metric_key) + '">' + esc(m.label) + '</label><input class="nx-in" type="number" min="0" inputmode="numeric" id="trM_' + esc(m.metric_key) + '"></div>').join('') + '</div>' : '') +
      '<div style="margin-top:' + (M.length ? '14' : '0') + 'px"><label class="nx-lbl" for="trTasks">' + (shape === 'metrics' ? 'Other tasks' : 'What you worked on') + '</label><textarea class="nx-ta" id="trTasks" rows="5" placeholder="One task per line"></textarea></div>' +
      '<div class="nx-btnrow" style="margin-top:14px"><button class="nx-btn primary" id="trSave">Save entry</button><span class="nx-err" id="trMsg" role="alert"></span></div></div></div>' +
      '<div class="nx-card nx-noprint"><div class="nx-card-h"><div><h3>My week</h3><div class="nx-muted" id="trWeekL"></div></div><span class="nx-btnrow"><button class="nx-btn sm" id="trPrev">Previous</button><button class="nx-btn sm" id="trThis">This week</button><button class="nx-btn sm" id="trNext">Next</button></span></div><div id="trWeek"></div></div>'
      : '<div class="nx-card nx-noprint"><div class="nx-card-h"><h3>Daily entry</h3></div><div class="nx-card-b nx-lockline">' + lockSvg() + '<span>You are viewing the ' + esc(team) + ' team. Daily entries are made by people in that team.</span></div></div>') +
    (shape === 'placement' ? '<div class="nx-card nx-noprint"><div class="nx-card-h"><div><h3>Weekly placement sections</h3><div class="nx-muted">Filled in by the team lead for the week chosen below.</div></div></div>' + (isLead ? '<div class="nx-card-b" id="trPl"></div>' : '<div class="nx-card-b nx-lockline">' + lockSvg() + '<span>Only the team lead fills this in.</span></div>') + '</div>' : '') +
    (isLead ? 
      '<div class="nx-card nx-printwrap"><div class="nx-card-h nx-noprint"><div><h3>Weekly team report</h3><div class="nx-muted">Monday to Saturday for everyone in ' + esc(team) + '.</div></div><span class="nx-btnrow"><input class="nx-in sm" type="date" id="trRepWeek" aria-label="Any day in the week" value="' + today + '"><button class="nx-btn primary sm" id="trGen">Generate</button><button class="nx-btn sm" id="trPdf" hidden>' + ico('download') + 'Download PDF</button></span></div><div id="trOut"></div></div>'
      : '');
});
async function teamReportHtml(team, shape, M, mon) {
  const sun = trAdd(mon, TR_DAYS - 1), days = Array.from({ length: TR_DAYS }, (_, i) => trAdd(mon, i));
  const [members, reps] = await Promise.all([
    sel('staff_credentials', 'select=staff_name&team=eq.' + encodeURIComponent(team) + '&order=staff_name.asc'),
    sel('processing_reports', 'select=staff_name,report_date,metrics,tasks&report_date=gte.' + mon + '&report_date=lte.' + sun + '&order=staff_name.asc,report_date.asc')
  ]);
  const names = (members || []).map(m => m.staff_name).filter(Boolean);
  if (!names.length) return empty('No ' + team + ' staff found', 'Team membership is set in Oprs EMS.');
  const by = {}; names.forEach(n => by[n] = {}); (reps || []).forEach(r => { if (by[r.staff_name]) by[r.staff_name][r.report_date] = r; });
  const head = '<div class="nx-rephead"><h2>' + esc(team) + ': ' + (shape === 'placement' ? 'weekly report' : shape === 'metrics' ? 'weekly report' : 'daily work log') + '</h2><div class="nx-muted">Week of ' + esc(trDay(mon)) + ' to ' + esc(trDay(sun)) + ' · prepared by ' + esc(ME.name) + '</div></div>';
  const tbl = (cols, rows) => '<div class="nx-tablewrap"><table class="nx-table tight auto"><thead><tr>' + cols.map(c => '<th' + (c[1] ? ' class="nx-right"' : '') + '>' + esc(c[0]) + '</th>').join('') + '</tr></thead><tbody>' + rows.join('') + '</tbody></table></div>';
  const D = { team, shape, mon, sun, weekDates: days, dayHeads: days.map(trDay), preparedBy: ME.name, metricKeys: M.map(m => m.metric_key), metricLabels: M.map(m => m.label), metrics: [], tasks: [], grid: [], sections: {} };
  TR.pdf = null;
  let h = '<div class="nx-report">' + head;
  if (shape === 'placement') {
    const pr = await sel('placement_weekly', 'select=students,cancellations,facility_issues,student_issues&team=eq.' + encodeURIComponent(team) + '&week_start=eq.' + mon + '&limit=1');
    const sec = (pr && pr[0]) || {}, s = sec.students || {}, v = x => x != null ? esc(x) : '–';
    D.placement = true; D.sections = sec; D.grid = names.map(n => ({ name: n, cells: days.map(d => { const r = by[n][d]; return r ? trLines(r.tasks).join('\n') : ''; }) })); TR.pdf = D;
    const list = (arr, cols) => Array.isArray(arr) && arr.length ? tbl(cols.map(c => [c[1]]), arr.map(r => '<tr>' + cols.map(c => '<td>' + esc((r || {})[c[0]] || '') + '</td>').join('') + '</tr>')) : '<div class="nx-muted">None this week.</div>';
    h += '<h3>1. Placement students</h3>' + tbl([['Measure'], ['Count', 1]], ['<tr><td>Total started</td><td class="nx-right nx-num">' + v(s.total) + '</td></tr>', '<tr><td>Within Sydney or NSW</td><td class="nx-right nx-num">' + v(s.within_nsw) + '</td></tr>', '<tr><td>Outside NSW or regional</td><td class="nx-right nx-num">' + v(s.outside_nsw) + '</td></tr>']) +
      '<h3>2. Placement cancellations</h3>' + list(sec.cancellations, [['student', 'Student'], ['facility', 'Facility'], ['reason', 'Reason'], ['action', 'Action taken']]) +
      '<h3>3. Facility issues</h3>' + list(sec.facility_issues, [['facility', 'Facility'], ['issue', 'Issue'], ['status', 'Status']]) +
      '<h3>4. Student issues</h3>' + list(sec.student_issues, [['student', 'Student'], ['issue', 'Issue'], ['status', 'Current status']]) +
      '<h3>5. Daily tasks by team member</h3>' + tbl([['Member']].concat(days.map(d => [trDay(d)])), names.map(n => '<tr><td><b>' + esc(n) + '</b></td>' + days.map(d => { const r = by[n][d], t = r ? trLines(r.tasks) : []; return '<td>' + (t.length ? t.map(esc).join('<br>') : '<span class="nx-muted">–</span>') + '</td>'; }).join('') + '</tr>'));
    return h + '</div>';
  }
  let calls = {};
  if (shape === 'metrics') { try { const cl = await sel('call_log', 'select=logged_by&deleted_at=is.null&created_at=gte.' + mon + '&created_at=lt.' + trAdd(mon, TR_DAYS)); (cl || []).forEach(r => { const w = (r.logged_by || '').trim(); if (w) calls[w] = (calls[w] || 0) + 1; }); } catch (e) { calls = {}; } }
  const grand = { calls: 0 }; M.forEach(m => grand[m.metric_key] = 0);
  names.forEach(n => {
    const rows = days.map(d => by[n][d]).filter(Boolean);
    D.tasks.push({ name: n, days: days.map(d => { const r = by[n][d]; return r ? trLines(r.tasks) : []; }) });
    if (shape === 'metrics') { const o = { name: n, calls: calls[n] || 0 }; M.forEach(m => o[m.metric_key] = rows.reduce((a, r) => a + Number(((r.metrics || {})[m.metric_key]) || 0), 0)); D.metrics.push(o); }
    h += '<h3>' + esc(n) + '</h3>';
    if (shape !== 'metrics') {
      h += rows.length ? tbl([['Day'], ['Tasks']], rows.map(r => '<tr><td class="nx-num">' + esc(trDay(r.report_date)) + '</td><td>' + (trLines(r.tasks).length ? trLines(r.tasks).map(esc).join('<br>') : '<span class="nx-muted">–</span>') + '</td></tr>')) : '<div class="nx-muted">No entries this week.</div>';
      return;
    }
    const c = calls[n] || 0; grand.calls += c;
    h += '<div class="nx-repline">Calls logged this week: <b>' + c + '</b></div>';
    if (!rows.length) { h += '<div class="nx-muted">No entries this week.</div>'; return; }
    const tot = {}; M.forEach(m => tot[m.metric_key] = 0);
    const body = rows.map(r => { const v = r.metrics || {}; return '<tr><td class="nx-num">' + esc(trDay(r.report_date)) + '</td>' + M.map(m => { const x = Number(v[m.metric_key] || 0); tot[m.metric_key] += x; return '<td class="nx-right nx-num">' + x + '</td>'; }).join('') + '</tr>'; });
    M.forEach(m => grand[m.metric_key] += tot[m.metric_key]);
    body.push('<tr class="nx-totrow"><td>Total</td>' + M.map(m => '<td class="nx-right nx-num">' + tot[m.metric_key] + '</td>').join('') + '</tr>');
    h += tbl([['Day']].concat(M.map(m => [m.label, 1])), body);
    const notes = []; rows.forEach(r => trLines(r.tasks).forEach(t => notes.push('<li>' + esc(trDay(r.report_date)) + ': ' + esc(t) + '</li>')));
    if (notes.length) h += '<div class="nx-repline">Other tasks</div><ul class="nx-replist">' + notes.join('') + '</ul>';
  });
  if (shape === 'metrics') h += '<h3>Team total</h3>' + tbl([['Measure'], ['Total', 1]], ['<tr><td>Calls logged</td><td class="nx-right nx-num">' + grand.calls + '</td></tr>'].concat(M.map(m => '<tr><td>' + esc(m.label) + '</td><td class="nx-right nx-num">' + grand[m.metric_key] + '</td></tr>')));
  TR.pdf = D;
  return h + '</div>';
}

/* ---------- Team report: PDF download (same layout as the Nexus Team Report PDF) ----------
   Built with jsPDF and its AutoTable plugin, hosted in /vendor because the page policy only allows scripts from this site. They load the first time Download PDF is pressed. */
const TR_PDF_COLORS = {
  placement:  { head: [71, 85, 105],  accent: [100, 116, 139], zebra: [243, 245, 248], total: [224, 228, 234], line: [210, 216, 224] },
  evershine:  { head: [7, 89, 133],   accent: [14, 165, 233],  zebra: [240, 249, 255], total: [207, 232, 250], line: [204, 226, 242] },
  processing: { head: [6, 95, 70],    accent: [5, 150, 105],   zebra: [240, 250, 246], total: [209, 250, 229], line: [210, 228, 222] },
  enrolment:  { head: [49, 46, 129],  accent: [79, 70, 229],   zebra: [243, 243, 255], total: [224, 222, 252], line: [214, 214, 240] },
  accounts:   { head: [146, 64, 14],  accent: [217, 119, 6],   zebra: [255, 248, 237], total: [253, 230, 201], line: [246, 222, 195] },
  education:  { head: [17, 75, 85],   accent: [13, 148, 136],  zebra: [240, 249, 249], total: [204, 242, 241], line: [208, 228, 228] }
};
const TR_PDF_DEFAULT = { head: [30, 58, 95], accent: [37, 99, 235], zebra: [240, 244, 250], total: [219, 234, 254], line: [210, 220, 235] };
let TR_PDF_LIBS = null;
function trLoadPdfLibs() {
  if (window.jspdf && window.jspdf.jsPDF && window.jspdf.jsPDF.API && window.jspdf.jsPDF.API.autoTable) return Promise.resolve();
  if (TR_PDF_LIBS) return TR_PDF_LIBS;
  const m = (location.search || '').match(/[?&]v=([^&]*)/), v = m ? m[1] : '0';
  const add = src => new Promise((ok, no) => {
    const s = document.createElement('script'); s.src = src + '?v=' + encodeURIComponent(v);
    s.onload = ok; s.onerror = () => no(new Error('Could not load the PDF tool. Refresh the page and try again.')); document.head.appendChild(s);
  });
  TR_PDF_LIBS = add('vendor/jspdf.umd.min.js').then(() => add('vendor/jspdf.plugin.autotable.min.js')).catch(e => { TR_PDF_LIBS = null; throw e; });
  return TR_PDF_LIBS;
}
function trPdfBuild(D) {
  const JsPDF = window.jspdf.jsPDF, P = TR_PDF_COLORS[tKey(D.team)] || TR_PDF_DEFAULT;
  const HEAD = P.head, ACC = P.accent, ZEBRA = P.zebra, LINE = P.line, INK = [15, 23, 42], MUTED = [100, 116, 139];
  const isPl = !!D.placement, isLog = D.shape === 'log';
  const range = trDay(D.mon) + ' – ' + trDay(D.sun);
  const doc = new JsPDF({ orientation: isPl ? 'portrait' : 'landscape', unit: 'mm', format: 'a4' });
  const M = isPl ? 14 : 12;
  const PW = () => doc.internal.pageSize.getWidth(), PH = () => doc.internal.pageSize.getHeight();
  const footer = () => {
    const y = PH() - (isPl ? 8 : 7);
    doc.setFontSize(7.5); doc.setTextColor(...MUTED); doc.setFont(undefined, 'normal');
    doc.text('Prepared by: ' + (D.preparedBy || ''), M, y);
    doc.text(D.team + ' · Oscars Training Centre', PW() / 2, y, { align: 'center' });
    doc.text('Page ' + doc.internal.getNumberOfPages(), PW() - M, y, { align: 'right' });
  };
  const dash = data => { if (data.section === 'body' && data.cell.raw === '—') { data.cell.styles.textColor = [203, 213, 225]; data.cell.styles.halign = 'center'; } };

  if (isPl) {
    const s = D.sections.students || {};
    doc.setFillColor(...HEAD); doc.rect(0, 0, PW(), 26, 'F');
    doc.setTextColor(255, 255, 255); doc.setFont(undefined, 'bold'); doc.setFontSize(15); doc.text('Weekly Placement Team Report', M, 12);
    doc.setFont(undefined, 'normal'); doc.setFontSize(9.5); doc.text('Reporting period: ' + range, M, 19); doc.text('Oscars Training Centre', PW() - M, 12, { align: 'right' });
    let y = 34;
    const secTitle = t => { doc.setTextColor(...ACC); doc.setFont(undefined, 'bold'); doc.setFontSize(11); doc.text(t, M, y); y += 2.5; doc.setDrawColor(...ACC); doc.setLineWidth(0.5); doc.line(M, y, PW() - M, y); y += 5; };
    const tableOpts = (head, body, cols) => ({ startY: y, head: [head], body, theme: 'grid', styles: { fontSize: 8.6, cellPadding: 2.2, textColor: INK, lineColor: LINE, lineWidth: 0.15, valign: 'top', overflow: 'linebreak' }, headStyles: { fillColor: HEAD, textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8.4 }, alternateRowStyles: { fillColor: ZEBRA }, columnStyles: cols || {}, margin: { left: M, right: M } });
    const num = x => x != null ? String(x) : '—';
    secTitle('1 · Placement students');
    doc.autoTable(tableOpts(['Measure', 'Count'], [['Total commenced', num(s.total)], ['Within Sydney/NSW', num(s.within_nsw)], ['Outside NSW / Regional', num(s.outside_nsw)]], { 0: { cellWidth: 70, fontStyle: 'bold' }, 1: { halign: 'center' } }));
    y = doc.lastAutoTable.finalY + 8;
    const rowsOrNone = (title, rows, cols) => {
      secTitle(title);
      if (!Array.isArray(rows) || !rows.length) { doc.setTextColor(...MUTED); doc.setFont(undefined, 'italic'); doc.setFontSize(9); doc.text('None this week.', M, y); y += 8; doc.setFont(undefined, 'normal'); return; }
      doc.autoTable(tableOpts(cols.map(c => c[1]), rows.map(r => cols.map(c => (r || {})[c[0]] || ''))));
      y = doc.lastAutoTable.finalY + 8;
    };
    rowsOrNone('2 · Placement cancellations', D.sections.cancellations, [['student', 'Student'], ['facility', 'Facility'], ['reason', 'Reason'], ['action', 'Action taken']]);
    rowsOrNone('3 · Facility issues', D.sections.facility_issues, [['facility', 'Facility'], ['issue', 'Issue'], ['status', 'Status']]);
    rowsOrNone('4 · Student issues', D.sections.student_issues, [['student', 'Student'], ['issue', 'Issue'], ['status', 'Current status']]);
    footer();
    doc.addPage('a4', 'landscape');
    const LW = PW();
    doc.setFillColor(...HEAD); doc.rect(0, 0, LW, 20, 'F');
    doc.setTextColor(255, 255, 255); doc.setFont(undefined, 'bold'); doc.setFontSize(13); doc.text('5 · Team member daily task summary', M, 9);
    doc.setFont(undefined, 'normal'); doc.setFontSize(9); doc.text(range, M, 15.5);
    const usable = LW - 2 * M, cName = 32, cDay = (usable - cName) / D.dayHeads.length, gCol = { 0: { cellWidth: cName, fontStyle: 'bold' } };
    for (let i = 1; i <= D.dayHeads.length; i++) gCol[i] = { cellWidth: cDay };
    doc.autoTable({ startY: 24, head: [['Member'].concat(D.dayHeads)], body: D.grid.map(p => [p.name].concat(p.cells.map(c => c || '—'))), theme: 'grid', styles: { fontSize: 7.2, cellPadding: 1.8, textColor: INK, lineColor: LINE, lineWidth: 0.2, valign: 'top', overflow: 'linebreak' }, headStyles: { fillColor: HEAD, textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 7.4, halign: 'center' }, columnStyles: gCol, alternateRowStyles: { fillColor: ZEBRA }, margin: { left: M, right: M }, didParseCell: dash });
    doc.setFontSize(7.5); doc.setTextColor(...MUTED); doc.text('Task summary is compiled from each member’s daily work log.', M, doc.lastAutoTable.finalY + 6);
    footer();
    return { doc, name: 'Placement_Weekly_Report_' + D.mon + '.pdf' };
  }

  if (!isLog) {
    doc.setFont(undefined, 'bold'); doc.setFontSize(15); doc.setTextColor(...INK); doc.text('Oscars Training Centre — Weekly Performance Report', M, M + 4);
    doc.setFont(undefined, 'normal'); doc.setFontSize(9.5); doc.setTextColor(...MUTED); doc.text('Team Metrics: ' + D.team + ' · ' + range, M, M + 10);
    const headRow = ['Staff', 'Calls'].concat(D.metricLabels);
    const body = D.metrics.map(r => [r.name, r.calls].concat(D.metricKeys.map(k => r[k] || 0)));
    const g = { calls: 0 }; D.metricKeys.forEach(k => g[k] = 0);
    D.metrics.forEach(r => { g.calls += r.calls; D.metricKeys.forEach(k => g[k] += r[k] || 0); });
    body.push(['Team total', g.calls].concat(D.metricKeys.map(k => g[k])));
    const cols = { 0: { halign: 'left', cellWidth: 52, fontStyle: 'bold' } }; for (let i = 1; i < headRow.length; i++) cols[i] = { halign: 'center' };
    doc.autoTable({ startY: M + 16, head: [headRow], body, theme: 'plain', styles: { fontSize: 9, cellPadding: 2.4, textColor: INK, lineColor: LINE, lineWidth: 0.15 }, headStyles: { fillColor: HEAD, textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8.5, halign: 'center' }, columnStyles: cols, alternateRowStyles: { fillColor: ZEBRA }, margin: { left: M, right: M },
      didParseCell: data => { if (data.row.index === body.length - 1) { data.cell.styles.fontStyle = 'bold'; data.cell.styles.fillColor = P.total; data.cell.styles.lineColor = ACC; data.cell.styles.lineWidth = 0.4; } } });
    doc.setFontSize(7.5); doc.setTextColor(...MUTED); doc.setFont(undefined, 'normal');
    doc.text('Calls are counted automatically from the call log. Other metrics are self-reported daily by staff.', M, doc.lastAutoTable.finalY + 6);
    footer();
    doc.addPage('a4', 'landscape');
  }

  doc.setFont(undefined, 'bold'); doc.setFontSize(15); doc.setTextColor(...INK); doc.text((isLog ? 'Daily Work Log: ' : 'Weekly Task Report: ') + D.team, M, M + 4);
  doc.setFont(undefined, 'normal'); doc.setFontSize(9.5); doc.setTextColor(...MUTED); doc.text(range, M, M + 10);
  const nd = D.dayHeads.length, usable = PW() - 2 * M, cNum = 7, cName = 30, cDay = (usable - cNum - cName) / nd;
  const gCol = { 0: { cellWidth: cNum, halign: 'center' }, 1: { cellWidth: cName, fontStyle: 'bold' } }; for (let i = 2; i < 2 + nd; i++) gCol[i] = { cellWidth: cDay };
  doc.autoTable({ startY: M + 15, head: [['#', 'Staff'].concat(D.dayHeads)], body: D.tasks.map((p, i) => [String(i + 1), p.name].concat(p.days.map(items => items.length ? items.map(t => '• ' + t).join('\n') : '—'))), theme: 'grid',
    styles: { fontSize: 7.4, cellPadding: 1.8, textColor: INK, lineColor: LINE, lineWidth: 0.2, valign: 'top', overflow: 'linebreak' }, headStyles: { fillColor: HEAD, textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 7.5, halign: 'center', valign: 'middle' },
    columnStyles: gCol, alternateRowStyles: { fillColor: ZEBRA }, margin: { left: M, right: M }, didDrawPage: () => { if (isLog) footer(); }, didParseCell: dash });
  doc.setFontSize(7.5); doc.setTextColor(...MUTED); doc.text('Note: Tasks summarised here are arranged from records provided by staff in the daily work log.', M, doc.lastAutoTable.finalY + 6);
  if (!isLog) footer();
  return { doc, name: D.team.replace(/[^A-Za-z0-9 _-]/g, '').trim().replace(/\s+/g, '_') + (isLog ? '_Daily_Work_Log_' : '_Weekly_Report_') + D.mon + '.pdf' };
}
async function trDownloadPdf() {
  if (!TR.pdf) throw new Error('Generate the report first, then download it.');
  await trLoadPdfLibs();
  const r = trPdfBuild(TR.pdf);
  r.doc.save(r.name);
}
