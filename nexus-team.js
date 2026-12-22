
let _diaryEditId = null;







let _diaryFlipIndex = 0;




let _diaryNewPageOpen = false;
let _diaryDraft = {};
let _diarySaveTimer = null;



























/* Reports: My Hours (everyone) and Manager Tools (admins). The Call Log and Team Report
   moved to Yatra and were removed from Nexus on 20 Dec 2026. */
function nxReportNavApply(mgr){
  var el = document.getElementById('nav-myreports'); if(el) el.style.display = mgr ? '' : 'none';
}
function _repMenuKey(){ var n = window.me || (typeof me !== 'undefined' && me) || ''; return n ? 'nx_rep_menu_' + n : ''; }
/* Show the last known answer straight away (before the admin flag loads) so the menu doesn't pop in late. */
function nxApplyReportMenuCache(){
  try{
    var k = _repMenuKey(); if(!k) return;
    var v = localStorage.getItem(k); if(v === null) return;
    nxReportNavApply(v.indexOf('m') >= 0);
  }catch(e){}
}
function nxUpdateReportNav(){
  if(!window._nxFlagsLoaded){ nxApplyReportMenuCache(); return; }
  var mgr = !!myIsAdmin;
  nxReportNavApply(mgr);
  try{ var k = _repMenuKey(); if(k) localStorage.setItem(k, mgr ? 'm' : ''); }catch(e){}
  /* If someone is sitting on a page they can't use, send them home. */
  var onMgr = document.getElementById('page-myreports');
  if(onMgr && onMgr.classList.contains('active') && !mgr){
    if(typeof goTo === 'function') goTo('home');
  }
  /* myTeam loads lazily; other screens (the Nexus helper's lead tools) read it, so fetch it once. */
  if(!myTeam && !myIsAdmin && !window._navTeamFetching && (window.me || (typeof me !== 'undefined' && me))){
    window._navTeamFetching = true;
    sbGet('staff_credentials','?staff_name=eq.'+encodeURIComponent(window.me || me)+'&select=team').then(function(creds){
      if(creds && creds.length && creds[0] && creds[0].team){ myTeam = creds[0].team; }
    }).catch(function(){}).then(function(){ window._navTeamFetching = false; });
  }
}
function _repStore(k, v){ try{ sessionStorage.setItem(k, v); }catch(e){} }
function _repRead(k){ try{ return sessionStorage.getItem(k); }catch(e){ return null; } }
function showMgrView(v){
  if(v !== 'breaks' && v !== 'edit' && v !== 'notices' && v !== 'auto') v = 'breaks';
  ['breaks','edit','notices','auto'].forEach(function(k){
    var sec = document.getElementById('msec-'+k), btn = document.getElementById('mview-'+k);
    if(sec) sec.style.display = (k === v) ? '' : 'none';
    if(btn) btn.classList.toggle('active', k === v);
  });
  _repStore('nx_rep_mgr', v);
  if(v === 'breaks'){
    try{ if(typeof loadExtraBreakRequests === 'function') loadExtraBreakRequests(); }catch(e){}
    try{ if(typeof nxBreakCheckLoad === 'function') nxBreakCheckLoad(); }catch(e){}
  }
  if(v === 'edit'){ try{ populateMgrStaff(); }catch(e){} }
  if(v === 'auto'){ try{ nxAutoOutLoad(); }catch(e){} }
  if(v === 'notices'){ try{ if(typeof loadStaffNoticesAdmin === 'function') loadStaffNoticesAdmin(); }catch(e){} }
}

/* ── Auto clock-outs (Manager Tools): staff the 8pm auto clock-out caught ─────────────────────
   Source: clock_log rows with action 'out' and notes 'auto: 8pm missed clock-out' (written by
   doAutoClockOut8pm in nexus-clock.js). A manual edit deletes and re-inserts the day's punches,
   so a corrected day drops off this list by itself. */
var _acoDays = 14, _acoSeq = 0;
function nxAutoOutSetDays(n){
  _acoDays = n;
  var g = document.getElementById('acoRange');
  if(g) Array.prototype.forEach.call(g.querySelectorAll('button'), function(b){ b.classList.toggle('on', +b.getAttribute('data-d') === n); });
  nxAutoOutLoad();
}
function _acoSydDate(ts){ return new Date(ts).toLocaleDateString('sv-SE', {timeZone:'Australia/Sydney'}); }
function _acoTime(ts){ return new Date(ts).toLocaleTimeString('en-AU', {timeZone:'Australia/Sydney', hour:'numeric', minute:'2-digit', hour12:true}).replace(' ','').toLowerCase(); }
async function nxAutoOutLoad(){
  var box = document.getElementById('acoResults'); if(!box) return;
  if(typeof myIsAdmin === 'undefined' || !myIsAdmin){ box.innerHTML = ''; return; }
  var seq = ++_acoSeq;
  if(!box.dataset.loaded) box.innerHTML = '<div style="padding:8px 0;">'+nxSkel('table',4)+'</div>';
  var since = new Date(Date.now() - _acoDays*86400000).toISOString();
  var inSince = new Date(Date.now() - (_acoDays+1)*86400000).toISOString();
  var outs = [], ins = [];
  try{
    outs = await sbGet('clock_log','?action=eq.out&notes=like.'+encodeURIComponent('auto:*')+'&ts=gte.'+encodeURIComponent(since)+'&order=ts.desc&limit=500') || [];
    if(outs.length) ins = await sbGet('clock_log','?action=eq.in&ts=gte.'+encodeURIComponent(inSince)+'&order=ts.desc&limit=3000') || [];
  }catch(e){ outs = []; }
  if(seq !== _acoSeq) return;
  box.dataset.loaded = '1';
  if(!outs.length){
    box.innerHTML = '<div style="text-align:center;padding:26px 8px;color:var(--ui-ink-3,#64748b);"><div style="font-size:15px;font-weight:700;color:var(--ui-ink,#0f172a);margin-bottom:4px;">Nobody was auto clocked-out</div>in the last '+_acoDays+' days.</div>';
    return;
  }
  var byStaff = {};
  outs.forEach(function(o){
    var o_t = new Date(o.ts).getTime(), best = null;
    ins.forEach(function(i){
      if(i.staff_name !== o.staff_name) return;
      var t = new Date(i.ts).getTime();
      if(t <= o_t && o_t - t < 24*3600*1000 && (!best || t > new Date(best.ts).getTime())) best = i;
    });
    (byStaff[o.staff_name] = byStaff[o.staff_name] || []).push({out:o, inn:best});
  });
  var names = Object.keys(byStaff).sort(function(a,b){ return byStaff[b].length - byStaff[a].length || a.localeCompare(b); });
  var total = outs.length;
  var h = '<div style="font-size:13px;color:var(--ui-ink-3,#64748b);margin-bottom:10px;"><b style="color:var(--ui-ink,#0f172a);">'+total+'</b> auto clock-out'+(total===1?'':'s')+' across <b style="color:var(--ui-ink,#0f172a);">'+names.length+'</b> '+(names.length===1?'person':'people')+' in the last '+_acoDays+' days</div>';
  names.forEach(function(n){
    var rows = byStaff[n];
    h += '<div class="aco-person"><div class="aco-hd"><div class="aco-name">'+esc(n)+'</div><span class="aco-pill">'+rows.length+'\u00d7</span></div>';
    rows.forEach(function(r){
      var d = _acoSydDate(r.out.ts);
      var label = new Date(r.out.ts).toLocaleDateString('en-AU', {timeZone:'Australia/Sydney', weekday:'short', day:'numeric', month:'short'});
      h += '<div class="aco-row"><span>'+esc(label)+' <span class="aco-t">\u00b7 '+(r.inn ? 'in '+esc(_acoTime(r.inn.ts)) : 'no clock-in found')+' \u00b7 auto-out '+esc(_acoTime(r.out.ts))+'</span></span>'+
           '<button type="button" data-s="'+esc(n)+'" data-d="'+d+'" onclick="nxAutoOutFix(this.getAttribute(\'data-s\'),this.getAttribute(\'data-d\'))">Fix</button></div>';
    });
    h += '</div>';
  });
  box.innerHTML = h;
}
/* Open Edit punches on that person and day. */
function nxAutoOutFix(staff, isoDate){
  showMgrView('edit');
  try{ populateMgrStaff(); }catch(e){}
  var sel = document.getElementById('mgrStaffSel');
  if(sel){
    var has = Array.prototype.some.call(sel.options, function(o){ return o.value === staff; });
    if(!has){ var op = document.createElement('option'); op.value = staff; op.textContent = staff; sel.appendChild(op); }
    sel.value = staff;
  }
  var f = document.getElementById('mgrStart'), t = document.getElementById('mgrEnd');
  if(f) f.value = isoDate; if(t) t.value = isoDate;
  runManagerReport();
  try{ window.scrollTo({top:0, behavior:'smooth'}); }catch(e){}
}




function _teamKey(t){ return String(t||'').trim().toLowerCase(); }

function initReportsPage(){
  nxUpdateReportNav();
  const _fr = (typeof nxFortCurrent === 'function') ? nxFortCurrent() : null;
  const today = new Date();
  const start = new Date(today); start.setDate(today.getDate()-13);
  const fmt = function(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
  ['reportPageStart','mgrStart'].forEach(function(id){
    const el = document.getElementById(id);
    if(el && !el.value) el.value = _fr ? _fr.from : fmt(start);
  });
  ['reportPageEnd','mgrEnd'].forEach(function(id){
    const el = document.getElementById(id);
    if(el && !el.value) el.value = _fr ? _fr.to : fmt(today);
  });
  if(typeof nxInitReportPeriods === 'function') nxInitReportPeriods();
}

function populateMgrStaff(){
  const sel = document.getElementById('mgrStaffSel');
  if(!sel) return;
  if(sel.options.length > 1) return;
  const opts = ['<option value="">— Pick staff —</option>'].concat(
    (STAFF||[]).filter(Boolean).map(function(n){
      return '<option value="'+n.replace(/"/g,'&quot;')+'">'+n+(n===me?' (me)':'')+'</option>';
    })
  );
  sel.innerHTML = opts.join('');
}

async function runHoursReport(){
  const startStr = document.getElementById('reportPageStart').value;
  const endStr = document.getElementById('reportPageEnd').value;
  const el = document.getElementById('hoursReportResults');
  if(!startStr || !endStr){ el.innerHTML = '<div style="color:#dc2626;">Pick both dates.</div>'; return; }
  /* Only swap in a skeleton when the range changed and one isn't already showing. Re-opening the
     page keeps the old table in place while it refreshes, instead of flashing and re-sizing. */
  const rangeKey = startStr + '|' + endStr;
  if(el.dataset.range !== rangeKey && !el.querySelector('.nx-sk')){
    el.innerHTML = '<div style="color:var(--ui-ink-4,#94a3b8);text-align:center;padding:20px;">'+nxSkel('table',5)+'</div>';
  }
  el.dataset.range = rangeKey;
  await renderHoursTable(me, startStr, endStr, el, false);
}

async function runManagerReport(){
  const staff = document.getElementById('mgrStaffSel').value;
  const startStr = document.getElementById('mgrStart').value;
  const endStr = document.getElementById('mgrEnd').value;
  const el = document.getElementById('mgrReportResults');
  if(!staff){ el.innerHTML = '<div style="color:var(--ui-ink-4,#94a3b8);text-align:center;padding:20px;">Pick a staff member to view their punches.</div>'; return; }
  if(!startStr || !endStr){ el.innerHTML = '<div style="color:#dc2626;">Pick both dates.</div>'; return; }
  el.innerHTML = '<div style="color:var(--ui-ink-4,#94a3b8);text-align:center;padding:20px;">'+nxSkel('table',5)+'</div>';
  await renderHoursTable(staff, startStr, endStr, el, true);
}

function calcDayExtras(rawHours, customBreak, customCoffee, dateObj){
  let isWeekend = false;
  if(dateObj){
    const d = (dateObj instanceof Date) ? dateObj : new Date(dateObj);
    let dow;
    if(typeof dateObj === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateObj)){
      /* a Sydney calendar date: weekday from its parts, not from a timezone conversion */
      const _q = dateObj.split('-'); dow = new Date(+_q[0], +_q[1]-1, +_q[2]).getDay();
    } else try{
      const wd = d.toLocaleDateString('en-US', {timeZone:'Australia/Sydney', weekday:'short'});
      const map = {Sun:0, Mon:1, Tue:2, Wed:3, Thu:4, Fri:5, Sat:6};
      dow = (wd in map) ? map[wd] : d.getDay();
    }catch(e){ dow = d.getDay(); }
    isWeekend = (dow === 0 || dow === 6);
  }
  const autoBreak = isWeekend ? 0 : (rawHours > 5 ? 0.5 : 0);
  let breakHrs = (customBreak !== undefined && customBreak !== null && customBreak !== '') ? parseFloat(customBreak) : autoBreak;
  let coffee = (customCoffee !== undefined && customCoffee !== null && customCoffee !== '') ? parseFloat(customCoffee) : (rawHours >= 4 ? 5 : 0);
  if(isNaN(breakHrs)) breakHrs = 0;
  if(isNaN(coffee)) coffee = 0;
  const netHours = Math.max(0, rawHours - breakHrs);
  return {netHours, breakHrs, coffee};
}

/* ── Sydney day boundaries ──────────────────────────────────────────────────
   Every timesheet day is a SYDNEY day, whatever timezone this browser is set to.
   (Sophiya's 9:35am Sydney clock-in is 10:35pm the day before in UTC, so a browser
   on any other clock filed it under the wrong date and the day showed no clock-in.)
   _tzKey  ts -> 'YYYY-MM-DD' (Sydney date)
   _tzWall ts -> Date whose local getters read the Sydney wall clock
   _tzIso  'YYYY-MM-DD','HH:MM' (Sydney) -> UTC ISO string
   _tzWide 'YYYY-MM-DD' -> {s,e} UTC ISO bounds wide enough to cover that Sydney day
   Identical copy lives in payroll.js. */
function _tzWallMs(ms){
  var p={}; new Intl.DateTimeFormat('en-GB',{timeZone:'Australia/Sydney',hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'})
    .formatToParts(new Date(ms)).forEach(function(x){ p[x.type]=x.value; });
  return Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute,+p.second);
}
function _tzKey(ts){ var w=new Date(_tzWallMs(new Date(ts).getTime())); return w.getUTCFullYear()+'-'+String(w.getUTCMonth()+1).padStart(2,'0')+'-'+String(w.getUTCDate()).padStart(2,'0'); }
function _tzWall(ts){ var w=new Date(_tzWallMs(new Date(ts).getTime())); return new Date(w.getUTCFullYear(),w.getUTCMonth(),w.getUTCDate(),w.getUTCHours(),w.getUTCMinutes(),w.getUTCSeconds()); }
function _tzIso(dateStr,hhmm){
  var d=String(dateStr).split('-'), t=String(hhmm||'00:00').split(':');
  var guess=Date.UTC(+d[0],+d[1]-1,+d[2],+t[0],+t[1]||0,0);
  var ms=guess-(_tzWallMs(guess)-guess); ms=guess-(_tzWallMs(ms)-ms);
  return new Date(ms).toISOString();
}
function _tzWide(dateStr){ return { s:new Date(Date.parse(_tzIso(dateStr,'00:00'))-864e5).toISOString(), e:new Date(Date.parse(_tzIso(dateStr,'23:59'))+864e5).toISOString() }; }

async function renderHoursTable(targetStaff, startStr, endStr, el, allowEdit){
  let logs = [];
  try{
    logs = await sbGet('clock_log','?staff_name=eq.'+encodeURIComponent(targetStaff)+'&order=ts.asc&limit=2000');
  }catch(e){}
  logs = (logs||[]).filter(function(r){ const k = _tzKey(r.ts); return k >= startStr && k <= endStr; });
  if(!logs.length){ el.innerHTML = '<div style="color:var(--ui-ink-4,#94a3b8);text-align:center;padding:30px;">No clock-ins in this range.</div>'; return; }
  logs.sort(function(a,b){return new Date(a.ts) - new Date(b.ts);});
  (function(){
    const seen = {};
    logs = logs.filter(function(r){
      const t = _tzWall(r.ts);
      const k = r.action+'|'+t.getFullYear()+'-'+(t.getMonth()+1)+'-'+t.getDate()+'|'+t.getHours()+':'+t.getMinutes();
      if(seen[k]) return false; seen[k]=1; return true;
    });
  })();
  const byDay = {};
  let openIn = null;
  logs.forEach(function(r){
    const t = _tzWall(r.ts);
    const ft = flexClockTime(t);
    const dayKey = t.toLocaleDateString('en-AU',{day:'2-digit',month:'2-digit',year:'numeric'});
    if(!byDay[dayKey]) byDay[dayKey] = {date:t, in:null, out:null, hours:0, in_id:'', out_id:''};
    if(r.action === 'in'){
      if(!byDay[dayKey].in || ft < byDay[dayKey].in){ byDay[dayKey].in = ft; byDay[dayKey].in_id = r.id; }
      if(!openIn) openIn = ft;
    }
    else if(r.action === 'out'){
      if(!byDay[dayKey].out || ft > byDay[dayKey].out){ byDay[dayKey].out = ft; byDay[dayKey].out_id = r.id; }
      if(openIn){
        const span = ft - openIn;
        if(span > 0 && span < 24*60*60*1000){ byDay[dayKey].hours += span/3600000; }
        openIn = null;
      }
    }
  });
  const days = Object.keys(byDay).sort(function(a,b){return byDay[a].date - byDay[b].date;});
  let totalHours = 0;
  let overrides = {};
  try{
    const ov = await sbGet('clock_overrides','?staff_name=eq.'+encodeURIComponent(targetStaff)+'&date=gte.'+startStr+'&date=lte.'+endStr);
    (ov||[]).forEach(function(r){ overrides[r.date] = r; });
  }catch(e){}

  const editCol = allowEdit ? '<th style="padding:8px 6px;border-bottom:1px solid var(--ui-line,#e2e8f0);text-align:right;"></th>' : '';
  /* Manager view only: "Rebuild sheet tab" button (nexus-copy-timesheet.js). Guarded so a missing script never breaks the table. */
  const copyBar = (allowEdit && typeof nxRebuildBar === 'function') ? nxRebuildBar(targetStaff) : '';
  let html = copyBar + '<div style="overflow-x:auto;"><table style="width:100%;border-collapse:collapse;font-size:13px;">'+
    '<thead><tr style="text-align:left;color:var(--ui-ink-4,#94a3b8);font-size:11px;text-transform:uppercase;letter-spacing:.05em;">'+
      '<th style="padding:8px 6px;border-bottom:1px solid var(--ui-line,#e2e8f0);">Date</th>'+
      '<th style="padding:8px 6px;border-bottom:1px solid var(--ui-line,#e2e8f0);">Day</th>'+
      '<th style="padding:8px 6px;border-bottom:1px solid var(--ui-line,#e2e8f0);">In</th>'+
      '<th style="padding:8px 6px;border-bottom:1px solid var(--ui-line,#e2e8f0);">Out</th>'+
      '<th style="padding:8px 6px;border-bottom:1px solid var(--ui-line,#e2e8f0);text-align:right;">Break</th>'+
      '<th style="padding:8px 6px;border-bottom:1px solid var(--ui-line,#e2e8f0);text-align:right;">Hours</th>'+
      '<th style="padding:8px 6px;border-bottom:1px solid var(--ui-line,#e2e8f0);text-align:right;">Coffee</th>'+editCol+
    '</tr></thead><tbody>';
  let totalNet = 0;
  let totalCoffee = 0;
  days.forEach(function(k){
    const d = byDay[k];
    const day = d.date.toLocaleDateString('en-AU',{weekday:'short'});
    const inS = d.in ? d.in.toLocaleTimeString('en-AU',{hour:'2-digit',minute:'2-digit',hour12:false}) : '—';
    const outS = d.out ? d.out.toLocaleTimeString('en-AU',{hour:'2-digit',minute:'2-digit',hour12:false}) : '—';
    const isoDate = (function(dt){ return dt.getFullYear()+'-'+String(dt.getMonth()+1).padStart(2,'0')+'-'+String(dt.getDate()).padStart(2,'0'); })(d.date);
    const ov = overrides[isoDate] || {};
    const extras = calcDayExtras(d.hours, ov.break_hrs, ov.coffee, isoDate);
    totalNet += extras.netHours;
    totalCoffee += extras.coffee;
    const inHHMM = d.in ? (String(d.in.getHours()).padStart(2,'0')+':'+String(d.in.getMinutes()).padStart(2,'0')) : '';
    const outHHMM = d.out ? (String(d.out.getHours()).padStart(2,'0')+':'+String(d.out.getMinutes()).padStart(2,'0')) : '';
    const _rowId = 'mrow_'+isoDate.replace(/-/g,'');
    const editBtn = allowEdit ? '<td style="padding:7px 6px;border-bottom:1px solid var(--ui-line-soft,#f1f5f9);text-align:right;white-space:nowrap;">'+
      '<button onclick="openPunchEdit(\''+targetStaff.replace(/\'/g,"\\'")+'\',\''+isoDate+'\',\''+inHHMM+'\',\''+outHHMM+'\',\''+d.in_id+'\',\''+d.out_id+'\')" style="background:var(--ui-surface-3,#f1f5f9);border:none;font-size:11px;padding:4px 10px;border-radius:6px;cursor:pointer;font-family:inherit;font-weight:600;color:var(--accent);">Edit</button>'+
      ' <button onclick="toggleRowAdvanced(\''+_rowId+'\')" title="Advanced" style="background:none;border:none;font-size:11px;padding:4px 6px;border-radius:6px;cursor:pointer;font-family:inherit;font-weight:600;color:var(--ui-ink-4,#94a3b8);">⋯</button>'+
      '</td>' : '';
    html += '<tr><td style="padding:7px 6px;border-bottom:1px solid var(--ui-line-soft,#f1f5f9);">'+k+'</td>'+
      '<td style="padding:7px 6px;border-bottom:1px solid var(--ui-line-soft,#f1f5f9);color:var(--ui-ink-3,#64748b);">'+day+'</td>'+
      '<td style="padding:7px 6px;border-bottom:1px solid var(--ui-line-soft,#f1f5f9);">'+inS+'</td>'+
      '<td style="padding:7px 6px;border-bottom:1px solid var(--ui-line-soft,#f1f5f9);">'+outS+'</td>'+
      '<td style="padding:7px 6px;border-bottom:1px solid var(--ui-line-soft,#f1f5f9);text-align:right;font-variant-numeric:tabular-nums;color:var(--ui-ink-3,#64748b);">'+(extras.breakHrs?extras.breakHrs.toFixed(2)+'h':'—')+'</td>'+
      '<td style="padding:7px 6px;border-bottom:1px solid var(--ui-line-soft,#f1f5f9);text-align:right;font-weight:600;font-variant-numeric:tabular-nums;">'+extras.netHours.toFixed(2)+'h</td>'+
      '<td style="padding:7px 6px;border-bottom:1px solid var(--ui-line-soft,#f1f5f9);text-align:right;color:'+(extras.coffee?'#10b981':'#cbd5e1')+';font-weight:600;font-variant-numeric:tabular-nums;">'+(extras.coffee?'$'+extras.coffee:'—')+'</td>'+editBtn+'</tr>';
    if(allowEdit){
      const sEsc = targetStaff.replace(/\'/g,"\\'");
      html += '<tr id="'+_rowId+'" style="display:none;"><td colspan="8" style="padding:0 6px 10px;border-bottom:1px solid var(--ui-line-soft,#f1f5f9);background:#fafbfc;">'+
        '<div style="display:flex;gap:8px;flex-wrap:wrap;padding:8px 4px;align-items:center;">'+
          '<span style="font-size:10px;text-transform:uppercase;letter-spacing:.5px;color:var(--ui-ink-4,#94a3b8);font-weight:700;margin-right:2px;">Advanced · '+isoDate+'</span>'+
          '<button onclick="rowInspect(\''+sEsc+'\',\''+isoDate+'\')" style="padding:5px 11px;font-size:11px;font-weight:600;background:var(--ui-surface-3,#f1f5f9);border:1px solid var(--ui-line,#e2e8f0);color:var(--ui-ink-2b,#475569);border-radius:6px;cursor:pointer;font-family:inherit;">Inspect</button>'+
          '<button onclick="rowNukeBreaks(\''+sEsc+'\',\''+isoDate+'\')" style="padding:5px 11px;font-size:11px;font-weight:600;background:#fef9c3;border:1px solid #fde68a;color:#854d0e;border-radius:6px;cursor:pointer;font-family:inherit;">Nuke breaks</button>'+
          '<button onclick="rowDeletePunch(\''+sEsc+'\',\''+isoDate+'\')" style="padding:5px 11px;font-size:11px;font-weight:600;background:#fee2e2;border:1px solid #fecaca;color:#991b1b;border-radius:6px;cursor:pointer;font-family:inherit;">Delete punch</button>'+
        '</div></td></tr>';
    }
  });
  const totalEditCell = allowEdit ? '<td></td>' : '';
  html += '<tr><td colspan="5" style="padding:10px 6px;font-weight:700;color:var(--ui-ink,#0f172a);">Total</td>'+
    '<td style="padding:10px 6px;text-align:right;font-weight:800;color:var(--accent);font-size:15px;">'+totalNet.toFixed(2)+'h</td>'+
    '<td style="padding:10px 6px;text-align:right;font-weight:700;color:#10b981;">$'+totalCoffee.toFixed(2)+'</td>'+totalEditCell+'</tr>';
  html += '</tbody></table></div>';
  el.innerHTML = html;
}

function toggleRowAdvanced(rowId){
  const r=document.getElementById(rowId);
  if(r) r.style.display = (r.style.display==='none'||!r.style.display) ? 'table-row' : 'none';
}
function _rowSetTarget(staff,isoDate){
  let s=document.getElementById('peStaff');
  if(!s){ s=document.createElement('input'); s.type='hidden'; s.id='peStaff'; document.body.appendChild(s); }
  let d=document.getElementById('peDate');
  if(!d){ d=document.createElement('input'); d.type='hidden'; d.id='peDate'; document.body.appendChild(d); }
  s.value=staff; d.value=isoDate;
}
function rowDeletePunch(staff,isoDate){ _rowSetTarget(staff,isoDate); if(typeof deletePunch==='function') deletePunch(); }
function rowNukeBreaks(staff,isoDate){ _rowSetTarget(staff,isoDate); if(typeof nukeBreakOnly==='function') nukeBreakOnly(); }
async function rowInspect(staff,isoDate){
  try{
    const _w=_tzWide(isoDate), wideStart=_w.s, wideEnd=_w.e;
    const rows=(await sbGet('clock_log','?staff_name=eq.'+encodeURIComponent(staff)+'&ts=gte.'+wideStart+'&ts=lte.'+wideEnd+'&order=ts.asc'))||[];
    const same=rows.filter(function(r){ return _tzKey(r.ts)===isoDate; });
    let ebr=[];
    try{ ebr=(await sbGet('extra_break_requests','?staff_name=eq.'+encodeURIComponent(staff)+'&request_date=eq.'+isoDate+'&order=created_at.asc'))||[]; }catch(e){}
    _showInspectDialog(staff, isoDate, same, ebr);
  }catch(e){ nxAlert(String((e&&e.message)||e),{title:'Inspect failed'}); }
}
function _showInspectDialog(staff, isoDate, rows, ebr){
  const esc=function(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); };
  const fmt=function(iso){ try{ return new Date(iso).toLocaleString('en-AU',{timeZone:'Australia/Sydney',day:'2-digit',month:'short',hour:'numeric',minute:'2-digit'}); }catch(e){ return iso||''; } };
  let bd=document.getElementById('inspectBack');
  if(!bd){
    bd=document.createElement('div'); bd.id='inspectBack';
    bd.style.cssText='position:fixed;inset:0;background:rgba(15,23,42,.55);display:flex;align-items:flex-start;justify-content:center;z-index:10000;padding:40px 16px;overflow:auto;';
    bd.addEventListener('click',function(e){ if(e.target===bd) bd.style.display='none'; });
    document.body.appendChild(bd);
  }
  let rowsHtml;
  if(rows && rows.length){
    rowsHtml=rows.map(function(r){
      const t=new Date(r.ts).toLocaleString('en-AU',{timeZone:'Australia/Sydney'});
      const act=(r.action||'').toUpperCase();
      const col=act==='IN'?'#16a34a':(act==='OUT'?'#dc2626':'#64748b');
      return '<div style="display:flex;gap:10px;align-items:baseline;padding:6px 0;border-bottom:1px solid var(--ui-line-soft,#f1f5f9);">'+
        '<span style="font-weight:800;font-size:11px;color:'+col+';min-width:32px;">'+esc(act)+'</span>'+
        '<span style="font-size:12.5px;color:var(--ui-ink,#0f172a);flex:1;">'+esc(t)+(r.notes?(' <span style="color:var(--ui-ink-4,#94a3b8);">— '+esc(r.notes)+'</span>'):'')+'</span>'+
        '<span style="font-size:10px;color:#cbd5e1;font-family:monospace;">'+esc(r.id)+'</span>'+
      '</div>';
    }).join('');
  } else {
    rowsHtml='<div style="padding:8px 0;color:var(--ui-ink-4,#94a3b8);font-size:13px;">No raw clock rows for this day.</div>';
  }
  let ebrHtml='';
  if(ebr && ebr.length){
    const badge=function(st){ st=(st||'pending').toLowerCase(); let fg='#854d0e',bg='#fef9c3'; if(st==='approved'){fg='#065f46';bg='#d1fae5';} else if(st==='rejected'||st==='denied'){fg='#991b1b';bg='#fee2e2';} return '<span style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.03em;padding:2px 7px;border-radius:999px;color:'+fg+';background:'+bg+';">'+esc(st)+'</span>'; };
    ebrHtml='<div style="margin-top:16px;">'+
      '<div style="font-size:11px;text-transform:uppercase;letter-spacing:.5px;color:var(--ui-ink-4,#94a3b8);font-weight:700;margin-bottom:6px;">Extra break history</div>'+
      ebr.map(function(b){
        const meta='req '+esc(fmt(b.created_at))+(b.resolved_by?(' · '+esc(b.status||'')+' by '+esc(b.resolved_by)):'');
        return '<div style="padding:7px 0;border-bottom:1px solid var(--ui-line-soft,#f1f5f9);">'+
          '<div style="display:flex;gap:10px;align-items:center;">'+
            '<span style="font-weight:800;font-size:13px;color:var(--ui-ink,#0f172a);min-width:54px;">'+esc(b.minutes)+' min</span>'+
            badge(b.status)+
            '<span style="flex:1;font-size:12px;color:var(--ui-ink-3,#64748b);text-align:right;">'+esc(meta)+'</span>'+
          '</div>'+
          (b.reason?'<div style="font-size:12px;color:var(--ui-ink-4,#94a3b8);margin-top:2px;">'+esc(b.reason)+'</div>':'')+
        '</div>';
      }).join('')+
    '</div>';
  }
  bd.innerHTML='<div id="inspectCard" style="background:var(--ui-surface,#fff);border-radius:14px;width:min(560px,100%);max-height:86vh;display:flex;flex-direction:column;box-shadow:0 20px 60px rgba(0,0,0,.3);">'+
    '<div style="display:flex;align-items:center;gap:12px;padding:16px 18px;border-bottom:1px solid var(--ui-line,#e2e8f0);">'+
      '<div style="flex:1;"><div style="font-size:15px;font-weight:800;color:var(--ui-ink,#0f172a);">Inspect · '+esc(staff)+'</div><div style="font-size:11.5px;color:var(--ui-ink-3,#64748b);margin-top:2px;">'+esc(isoDate)+'</div></div>'+
      '<button id="inspectCloseBtn" style="background:var(--ui-surface-3,#f1f5f9);border:none;font-size:13px;font-weight:600;color:var(--ui-ink-2b,#475569);padding:6px 12px;border-radius:8px;cursor:pointer;font-family:inherit;">Close</button>'+
    '</div>'+
    '<div style="overflow:auto;padding:14px 18px 18px;">'+
      '<div style="font-size:11px;text-transform:uppercase;letter-spacing:.5px;color:var(--ui-ink-4,#94a3b8);font-weight:700;margin-bottom:6px;">Raw clock rows</div>'+
      rowsHtml+ebrHtml+
    '</div>'+
  '</div>';
  const card=document.getElementById('inspectCard'); if(card) card.addEventListener('click',function(e){ e.stopPropagation(); });
  const cb=document.getElementById('inspectCloseBtn'); if(cb) cb.addEventListener('click',function(){ bd.style.display='none'; });
  bd.style.display='flex';
}
async function openCreateEntry(){
  const sel = document.getElementById('mgrStaffSel');
  let staff = sel ? sel.value : '';
  if(!staff){
    const names = (STAFF||[]).filter(Boolean);
    if(!names.length){ showToast('No staff loaded'); return; }
    const choice = await nxPrompt('Choose who this punch is for.', names.indexOf(me)>=0?me:names[0], {title:'Add manual entry',okText:'Continue',choices:names});
    if(!choice) return;
    staff = choice;
    if(sel){
      const opt = Array.from(sel.options).find(function(o){return o.value === choice;});
      if(opt) sel.value = choice;
    }
  }
  const today = new Date().toISOString().split('T')[0];
  if(typeof openPunchEdit === 'function'){
    openPunchEdit(staff, today, '', '', '', '');
  } else {
    showToast('Edit modal not loaded');
  }
}

async function nukeDay(){
  const sel = document.getElementById('mgrStaffSel');
  const staff = sel ? sel.value : '';
  if(!staff){ showToast('Pick a staff member first'); return; }
  if(!(await nxConfirm('This will permanently delete clock-in/out records from the portal database. Use only to fix corrupted entries.\n\nGoogle Sheet data is NOT affected.',{title:'Destructive action',okText:'Continue',danger:true}))) return;
  const date = await nxPrompt('Wipe rows for '+staff+' on which date?', new Date().toISOString().split('T')[0], {title:'Pick a date',okText:'Next',inputType:'date',validate:function(v){ return /^\d{4}-\d{2}-\d{2}$/.test(v)?'':'Pick a date (YYYY-MM-DD).'; }});
  if(!date) return;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)){ showToast('Invalid date format. Use YYYY-MM-DD'); return; }
  if(!(await nxConfirm('Delete ALL clock-in/out rows for:\n   Staff: '+staff+'\n   Date: '+date+'\n\nThis cannot be undone. The Google Sheet will NOT be touched.',{title:'Final confirmation',okText:'Delete rows',danger:true}))) return;
  try{
    const [y,mo,d] = date.split('-');
    const _w = _tzWide(date), wideStart = _w.s, wideEnd = _w.e;
    const allCandidate = await sbGet('clock_log','?staff_name=eq.'+encodeURIComponent(staff)+'&ts=gte.'+wideStart+'&ts=lte.'+wideEnd);
    const toDelete = (allCandidate||[]).filter(function(r){
      const localStr = _tzKey(r.ts);
      return localStr === date;
    });
    if(!toDelete.length){ showToast('Nothing to delete'); return; }
    let success = 0, failed = 0;
    for(const r of toDelete){
      const res = await fetch(SB+'/rest/v1/clock_log?id=eq.'+encodeURIComponent(r.id),{
        method:'DELETE',
        headers:{'apikey':KEY,'Authorization':'Bearer '+KEY,'Prefer':'return=minimal'}
      });
      if(res.ok) success++; else failed++;
    }
    showToast('Deleted '+success+' rows'+(failed?' · '+failed+' failed (RLS issue)':''));
    if(failed){
      nxAlert(failed+' deletes failed. Run this SQL in supabase:\n\ndrop policy if exists "anyone delete" on clock_log;\ncreate policy "anyone delete" on clock_log for delete to anon, authenticated using (true);',{title:'Some deletes were blocked'});
    }
    debugClockLog();
    if(typeof runManagerReport === 'function') runManagerReport();
  }catch(e){
    showToast('Nuke failed: '+e.message);
  }
}

async function debugClockLog(){
  const out = document.getElementById('debugOut');
  if(!out) return;
  out.style.display = '';
  const staff = document.getElementById('mgrStaffSel').value || me;
  const startStr = document.getElementById('mgrStart').value || new Date().toISOString().split('T')[0];
  const endStr = document.getElementById('mgrEnd').value || new Date().toISOString().split('T')[0];
  out.innerHTML = '<div style="color:var(--ui-ink-4,#94a3b8);">'+nxSkel('lines',3)+'</div>';
  try{
    const rows = await sbGet('clock_log','?staff_name=eq.'+encodeURIComponent(staff)+'&order=ts.desc&limit=50');
    if(!rows.length){ out.innerHTML = '<div>No clock_log rows for '+staff+'.</div>'; return; }
    let html = '<div style="margin-bottom:6px;font-weight:700;">'+rows.length+' rows for '+staff+':</div>';
    html += '<div style="max-height:400px;overflow-y:auto;background:var(--ui-surface,#fff);padding:8px;border-radius:6px;border:1px solid #fde68a;">';
    rows.forEach(function(r){
      const t = new Date(r.ts);
      const localStr = t.toLocaleString('en-AU',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
      const action = r.action;
      const color = action === 'in' ? '#10b981' : '#dc2626';
      html += '<div style="padding:3px 0;border-bottom:1px solid var(--ui-line-soft,#f1f5f9);">'+
        '<span style="color:'+color+';font-weight:700;">'+action.toUpperCase()+'</span> · '+
        localStr+' · <span style="color:var(--ui-ink-4,#94a3b8);">id='+r.id.slice(0,8)+'...</span> '+
        '<button onclick="deleteClockLogRow(\''+r.id+'\')" style="background:#dc2626;border:none;color:#fff;font-size:10px;padding:2px 6px;border-radius:4px;cursor:pointer;font-family:inherit;margin-left:6px;">delete</button>'+
      '</div>';
    });
    html += '</div>';
    out.innerHTML = html;
  }catch(e){
    out.innerHTML = '<div style="color:#dc2626;">Error: '+esc(e.message)+'</div>';
  }
}

async function deleteClockLogRow(id){
  if(!(await nxConfirm('This can’t be undone.',{title:'Delete this clock-log row?',okText:'Delete',danger:true}))) return;
  try{
    await fetch(SB+'/rest/v1/clock_log?id=eq.'+encodeURIComponent(id),{
      method:'DELETE',
      headers:{'apikey':KEY,'Authorization':'Bearer '+KEY,'Prefer':'return=minimal'}
    });
    showToast('Row deleted');
    debugClockLog();
    if(typeof runManagerReport === 'function') runManagerReport();
  }catch(e){ showToast('Delete failed'); }
}



async function openPunchEdit(staff, isoDate, timeIn, timeOut, inId, outId){
  let bd = document.getElementById('punchEditBack');
  if(!bd){
    bd = document.createElement('div');
    bd.id = 'punchEditBack';
    bd.style.cssText = 'position:fixed;inset:0;z-index:9560;background:rgba(15,23,42,.55);backdrop-filter:blur(10px);display:flex;align-items:center;justify-content:center;padding:16px;';
    document.body.appendChild(bd);
    bd.addEventListener('click', function(e){ if(e.target===bd) bd.style.display='none'; });
    document.addEventListener('keydown', function(e){
      if(e.key==='Escape' && bd.style.display!=='none') bd.style.display='none';
    });
  }
  document.querySelectorAll('#peStaff,#peDate').forEach(function(el){ if(!bd.contains(el)) el.remove(); });

  const dateObj = new Date(isoDate+'T00:00:00');
  const dateStr = isNaN(dateObj) ? '' : dateObj.toLocaleDateString('en-AU',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  const hasRows = !!(inId || outId);
  const q = function(v){ return String(v==null?'':v).replace(/&/g,'&amp;').replace(/"/g,'&quot;'); };

  bd.innerHTML =
  '<div class="pe-card" role="dialog" aria-modal="true" aria-labelledby="peTitle" onclick="event.stopPropagation()">'+
    '<div class="pe-hd">'+
      '<div class="pe-hd-text">'+
        '<div class="pe-kicker">Edit punch</div>'+
        '<div class="pe-title" id="peTitle">'+esc(staff)+'</div>'+
        (dateStr ? '<div class="pe-sub">'+esc(dateStr)+'</div>' : '')+
      '</div>'+
      '<button type="button" class="pe-x" aria-label="Close" onclick="document.getElementById(\'punchEditBack\').style.display=\'none\'">'+
        '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>'+
      '</button>'+
    '</div>'+
    '<div class="pe-body">'+
      '<input type="hidden" id="peStaff" value="'+q(staff)+'">'+
      '<input type="hidden" id="peInId" value="'+q(inId||'')+'">'+
      '<input type="hidden" id="peOutId" value="'+q(outId||'')+'">'+
      '<div class="pe-field">'+
        '<label class="pe-lbl" for="peDate">Date</label>'+
        '<input type="date" id="peDate" class="pe-in" value="'+q(isoDate)+'" oninput="_pePreview()">'+
      '</div>'+
      '<div class="pe-row">'+
        '<div class="pe-field"><label class="pe-lbl" for="peTimeIn">Clock in</label>'+
          '<input type="time" id="peTimeIn" class="pe-in" value="'+q(timeIn||'')+'" oninput="_pePreview()"></div>'+
        '<div class="pe-field"><label class="pe-lbl" for="peTimeOut">Clock out</label>'+
          '<input type="time" id="peTimeOut" class="pe-in" value="'+q(timeOut||'')+'" oninput="_pePreview()"></div>'+
      '</div>'+
      '<div class="pe-row">'+
        '<div class="pe-field"><label class="pe-lbl" for="peBreak">Break <span class="pe-unit">hours</span></label>'+
          '<input type="number" step="0.25" min="0" id="peBreak" class="pe-in" placeholder="Auto" inputmode="decimal" oninput="_pePreview()"></div>'+
        '<div class="pe-field"><label class="pe-lbl" for="peCoffee">Coffee <span class="pe-unit">$</span></label>'+
          '<input type="text" id="peCoffee" class="pe-in" placeholder="Auto" inputmode="decimal" oninput="_pePreview()"></div>'+
      '</div>'+
      '<div class="pe-preview" id="pePreview" aria-live="polite"></div>'+
      '<div class="pe-note">'+
        '<svg width="15" height="15" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M8.26 3.1c.77-1.36 2.71-1.36 3.48 0l5.58 9.92c.75 1.33-.21 2.98-1.74 2.98H4.42c-1.53 0-2.49-1.65-1.74-2.98L8.26 3.1zM10 7a1 1 0 00-1 1v3a1 1 0 102 0V8a1 1 0 00-1-1zm0 7.5a1 1 0 100-2 1 1 0 000 2z" clip-rule="evenodd"/></svg>'+
        '<span>Saving updates both the portal log and the Google Sheet for this person. Leave break or coffee blank to auto-fill.</span>'+
      '</div>'+
    '</div>'+
    '<div class="pe-ft">'+
      (hasRows
        ? '<div class="pe-danger"><button type="button" class="pe-link pe-link-warn" onclick="nukeBreakOnly()">Nuke breaks</button>'+
          '<button type="button" class="pe-link pe-link-danger" onclick="deletePunch()">Delete punch</button></div>'
        : '<div></div>')+
      '<div class="pe-actions">'+
        '<button type="button" onclick="document.getElementById(\'punchEditBack\').style.display=\'none\'" class="btn btn-outline">Cancel</button>'+
        '<button type="button" onclick="savePunchEdit()" class="btn btn-green" id="peSaveBtn">Save changes</button>'+
      '</div>'+
    '</div>'+
  '</div>';
  bd.style.display='flex';
  _pePreview();
}

function _pePreview(){
  const box = document.getElementById('pePreview');
  if(!box) return;
  const tin = (document.getElementById('peTimeIn')||{}).value || '';
  const tout = (document.getElementById('peTimeOut')||{}).value || '';
  const brk = (document.getElementById('peBreak')||{}).value || '';
  const cof = (document.getElementById('peCoffee')||{}).value || '';
  const iso = (document.getElementById('peDate')||{}).value || '';
  if(!tin && !tout){ box.innerHTML=''; box.style.display='none'; return; }
  box.style.display='';
  if(!tin || !tout){
    box.innerHTML = '<span class="pe-pv-main">'+(tin ? 'Clock-in only — no clock-out' : 'Clock-out only — no clock-in')+'</span>';
    return;
  }
  const a = tin.split(':'), b = tout.split(':');
  let mins = (parseInt(b[0],10)*60 + parseInt(b[1],10)) - (parseInt(a[0],10)*60 + parseInt(a[1],10));
  if(isNaN(mins)){ box.innerHTML=''; box.style.display='none'; return; }
  if(mins < 0) mins += 24*60;
  const raw = mins/60;
  let weekend = false;
  try{ const p = iso.split('-'); const dow = new Date(+p[0], +p[1]-1, +p[2]).getDay(); weekend = (dow===0 || dow===6); }catch(e){}
  const brkVal = brk !== '' ? brk : (weekend ? '0' : (raw > 5 ? '0.5' : '0'));
  const brkShown = (parseFloat(brkVal) ? brkVal+'h break' : 'no break') + (brk !== '' ? '' : ' (auto)');
  const cofAuto = raw >= 4 ? '5' : '';
  const cofShown = cof !== '' ? '$'+cof+' coffee' : (cofAuto ? '$'+cofAuto+' coffee (auto)' : 'no coffee (auto)');
  const h = Math.floor(mins/60), m = mins%60;
  box.innerHTML =
    '<span class="pe-pv-main">'+h+'h'+(m ? ' '+m+'m' : '')+' on the clock</span>'+
    '<span class="pe-pv-item">'+esc(brkShown)+'</span>'+
    '<span class="pe-pv-item">'+esc(cofShown)+'</span>';
}

async function nukeBreakOnly(){
  const staff = document.getElementById('peStaff').value;
  const isoDate = document.getElementById('peDate').value;
  if(!(await nxConfirm(staff+' on '+isoDate+'\n\nThis:\n• Wipes break override in portal\n• Resets approved extra-break requests for this day\n• Sets sheet break cell to default auto-rule\n\nClock-in/out times are NOT touched.',{title:'Nuke ALL break data?',okText:'Nuke break data',danger:true}))) return;
  try{
    await fetch(SB+'/rest/v1/clock_overrides?staff_name=eq.'+encodeURIComponent(staff)+'&date=eq.'+isoDate,{
      method:'DELETE',
      headers:{'apikey':KEY,'Authorization':'Bearer '+KEY,'Prefer':'return=minimal'}
    });
    await fetch(SB+'/rest/v1/extra_break_requests?staff_name=eq.'+encodeURIComponent(staff)+'&request_date=eq.'+isoDate+'&status=eq.approved',{
      method:'PATCH',
      headers:{'apikey':KEY,'Authorization':'Bearer '+KEY,'Content-Type':'application/json','Prefer':'return=minimal'},
      body: JSON.stringify({status:'voided', resolved_by:me+' (cleared on edit)'})
    });
    const [y,mo,d] = isoDate.split('-');
    const sheetDateStr = d+'/'+mo+'/'+y;
    fetch('https://script.google.com/macros/s/AKfycby0Bq97bCZAsmnruXFuJuCqXQE_kOxhYE2KFuJnVzLXtT5CV0Y12k5176dxZbdaYVGE/exec', {
      method:'POST',
      headers:{'Content-Type':'text/plain;charset=utf-8'},
      body: JSON.stringify({
        action:'updatePunch',
        staff: staff,
        date: sheetDateStr,
        breakHrs: '',
        editor: me + ' (nuke breaks)'
      })
    }).catch(function(){});
    showToast('Break data wiped for '+isoDate);
    var _peb2=document.getElementById('punchEditBack'); if(_peb2) _peb2.style.display='none';
    if(typeof runHoursReport === 'function') runHoursReport();
    if(typeof runManagerReport === 'function') runManagerReport();
    if(staff === me){
      await loadAllClockLogs();
      if(typeof renderHours === 'function') renderHours();
    }
  }catch(e){
    showToast('Nuke failed: '+e.message);
  }
}

async function deletePunch(){
  const staff = document.getElementById('peStaff').value;
  const isoDate = document.getElementById('peDate').value;
  if(!(await nxConfirm(staff+' on '+isoDate+'\n\nWipes:\n• Clock-in/out times\n• Break + coffee data\n• Approved extra-break requests\n• Pending extra-break requests\n• Sheet row content\n\nCannot be undone.',{title:'Delete EVERYTHING for this day?',okText:'Delete everything',danger:true}))) return;
  const btn = document.getElementById('peSaveBtn');
  if(btn){ btn.disabled = true; btn.textContent = 'Deleting...'; }
  try{
    const [y,mo,d] = isoDate.split('-');
    const _w = _tzWide(isoDate), wideStart = _w.s, wideEnd = _w.e;
    const allCandidate = await sbGet('clock_log','?staff_name=eq.'+encodeURIComponent(staff)+'&ts=gte.'+wideStart+'&ts=lte.'+wideEnd);
    const existing = (allCandidate||[]).filter(function(r){
      const localStr = _tzKey(r.ts);
      return localStr === isoDate;
    });
    if(existing && existing.length){
      const dels = existing.map(function(r){
        return fetch(SB+'/rest/v1/clock_log?id=eq.'+encodeURIComponent(r.id),{
          method:'DELETE',
          headers:{'apikey':KEY,'Authorization':'Bearer '+KEY,'Prefer':'return=minimal'}
        });
      });
      await Promise.all(dels);
      try{
        const stillCl = await sbGet('clock_log','?staff_name=eq.'+encodeURIComponent(staff)+'&ts=gte.'+wideStart+'&ts=lte.'+wideEnd);
        const survivors = (stillCl||[]).filter(function(r){
          const localStr = _tzKey(r.ts);
          return localStr === isoDate;
        });
        if(survivors.length){
          console.error('[deletePunch] CRITICAL: clock_log rows survived delete — RLS likely blocking DELETE:', survivors);
          showToast('⚠ Delete blocked by database — punch will reappear. Run the clock_log delete policy (see console).');
          console.error('FIX: run this SQL in Supabase →\n  create policy clocklog_delete on public.clock_log for delete to anon using (true);');
          if(btn){ btn.disabled=false; btn.textContent='Delete punch'; }
          return;
        }
      }catch(e){ console.warn('[deletePunch] clock_log verify failed:', e); }
    }
    try{
      const ovRes = await fetch(SB+'/rest/v1/clock_overrides?staff_name=eq.'+encodeURIComponent(staff)+'&date=eq.'+isoDate,{
        method:'DELETE',
        headers:{'apikey':KEY,'Authorization':'Bearer '+KEY,'Prefer':'return=minimal'}
      });
      console.log('[deletePunch] overrides deleted, status:', ovRes.status);
    }catch(e){ console.warn('[deletePunch] override delete failed:', e); }
    try{
      const ebrRes = await fetch(SB+'/rest/v1/extra_break_requests?staff_name=eq.'+encodeURIComponent(staff)+'&request_date=eq.'+isoDate,{
        method:'DELETE',
        headers:{'apikey':KEY,'Authorization':'Bearer '+KEY,'Prefer':'return=minimal'}
      });
      console.log('[deletePunch] extra_break_requests deleted, status:', ebrRes.status);
    }catch(e){ console.warn('[deletePunch] ebr delete failed:', e); }
    try{
      const stillOv = await sbGet('clock_overrides','?staff_name=eq.'+encodeURIComponent(staff)+'&date=eq.'+isoDate);
      if(stillOv && stillOv.length){
        console.error('[deletePunch] CRITICAL: clock_overrides still has rows after delete:', stillOv);
        showToast('⚠ Override delete failed — check RLS policy');
      }
      const stillEbr = await sbGet('extra_break_requests','?staff_name=eq.'+encodeURIComponent(staff)+'&request_date=eq.'+isoDate);
      if(stillEbr && stillEbr.length){
        console.error('[deletePunch] CRITICAL: extra_break_requests still has rows:', stillEbr);
      }
    }catch(e){}
    const sheetDateStr = d+'/'+mo+'/'+y;
    const sheetUrl = 'https://script.google.com/macros/s/AKfycby0Bq97bCZAsmnruXFuJuCqXQE_kOxhYE2KFuJnVzLXtT5CV0Y12k5176dxZbdaYVGE/exec';
    fetch(sheetUrl, {
      method:'POST',
      headers:{'Content-Type':'text/plain;charset=utf-8'},
      body: JSON.stringify({
        action:'updatePunch',
        staff: staff,
        date: sheetDateStr,
        timeIn: '',
        timeOut: '',
        breakHrs: '',
        coffee: '',
        clearAll: true,
        editor: me + ' (delete)'
      })
    });
    showToast('Punch deleted · all data wiped');
    var _peb=document.getElementById('punchEditBack'); if(_peb) _peb.style.display='none';
    setTimeout(async function(){
      if(typeof runHoursReport === 'function'){ try{ await runHoursReport(); }catch(e){} }
      if(typeof runManagerReport === 'function'){ try{ await runManagerReport(); }catch(e){} }
      if(staff === me){
        if(typeof loadAllClockLogs === 'function') await loadAllClockLogs();
        if(typeof loadClockState === 'function') await loadClockState();
        if(typeof renderHours === 'function') renderHours();
      }
    }, 500);
  }catch(e){
    console.warn('delete punch:', e);
    showToast('Delete failed');
    if(btn){ btn.disabled = false; btn.textContent = 'Save changes'; }
  }
}

async function savePunchEdit(){
  const staff = document.getElementById('peStaff').value;
  const isoDate = document.getElementById('peDate').value;
  const timeIn = document.getElementById('peTimeIn').value;
  const timeOut = document.getElementById('peTimeOut').value;
  let breakHrs = document.getElementById('peBreak').value;
  let coffee = document.getElementById('peCoffee').value;
  try{
    if(staff && isoDate){
      await fetch(SB+'/rest/v1/clock_overrides?staff_name=eq.'+encodeURIComponent(staff)+'&date=eq.'+isoDate,{
        method:'DELETE',
        headers:{'apikey':KEY,'Authorization':'Bearer '+KEY,'Prefer':'return=minimal'}
      });
      await fetch(SB+'/rest/v1/extra_break_requests?staff_name=eq.'+encodeURIComponent(staff)+'&request_date=eq.'+isoDate+'&status=eq.approved',{
        method:'PATCH',
        headers:{'apikey':KEY,'Authorization':'Bearer '+KEY,'Content-Type':'application/json','Prefer':'return=minimal'},
        body: JSON.stringify({status:'voided', resolved_by: me+' (cleared on edit)'})
      });
    }
  }catch(e){ console.warn('pre-clear:',e); }
  const inId = document.getElementById('peInId').value;
  const outId = document.getElementById('peOutId').value;

  if(timeIn && timeOut && (breakHrs === '' || coffee === '')){
    const inP = timeIn.split(':');
    const outP = timeOut.split(':');
    if(inP.length >= 2 && outP.length >= 2){
      const inH = parseInt(inP[0]) + parseInt(inP[1])/60;
      const outH = parseInt(outP[0]) + parseInt(outP[1])/60;
      let raw = outH - inH;
      if(raw < 0) raw += 24;
      let _isWeekend = false;
      try{
        const _p = isoDate.split('-');
        const _dow = new Date(parseInt(_p[0],10), parseInt(_p[1],10)-1, parseInt(_p[2],10)).getDay();
        _isWeekend = (_dow === 0 || _dow === 6);
      }catch(_e){}
      if(breakHrs === '') breakHrs = _isWeekend ? '0' : (raw > 5 ? '0.5' : '0');
      if(coffee === '') coffee = raw >= 4 ? '5' : '';
    }
  }

  const btn = document.getElementById('peSaveBtn');
  btn.disabled = true; btn.textContent = 'Saving...';

  const [y,mo,d] = isoDate.split('-');
  const sheetDateStr = d+'/'+mo+'/'+y;

  try{
    const _w = _tzWide(isoDate), wideStart = _w.s, wideEnd = _w.e;
    const allCandidate = await sbGet('clock_log','?staff_name=eq.'+encodeURIComponent(staff)+'&ts=gte.'+wideStart+'&ts=lte.'+wideEnd);
    const targetIsoDate = isoDate;
    const toDelete = (allCandidate||[]).filter(function(r){
      const localStr = _tzKey(r.ts);
      return localStr === targetIsoDate;
    });
    if(toDelete.length){
      const idList = toDelete.map(function(r){return r.id;}).join(',');
      const delRes = await fetch(SB+'/rest/v1/clock_log?id=in.('+idList+')&staff_name=eq.'+encodeURIComponent(staff),{
        method:'DELETE',
        headers:{'apikey':KEY,'Authorization':'Bearer '+KEY,'Prefer':'return=representation'}
      });
      const delJson = await delRes.json().catch(function(){return null;});
      if(!delRes.ok){
        console.error('[savePunch] DELETE FAILED', delRes.status, delJson);
        showToast('⚠ Delete failed: '+delRes.status);
      }
      await new Promise(function(r){setTimeout(r, 300);});
      const verifyAll = await sbGet('clock_log','?staff_name=eq.'+encodeURIComponent(staff)+'&ts=gte.'+wideStart+'&ts=lte.'+wideEnd);
      const stillThere = (verifyAll||[]).filter(function(r){
        const localStr = _tzKey(r.ts);
        return localStr === targetIsoDate;
      });
      if(stillThere.length){
        for(const r of stillThere){
          await fetch(SB+'/rest/v1/clock_log?id=eq.'+encodeURIComponent(r.id),{
            method:'DELETE',
            headers:{'apikey':KEY,'Authorization':'Bearer '+KEY,'Prefer':'return=minimal'}
          });
        }
      }
    }
    const _editStamp = { origin:'manual', edited_at:new Date().toISOString(), edited_by: me };
    const inserts = [];
    if(timeIn){
      const inTs = _tzIso(isoDate, timeIn);
      inserts.push(sbPost('clock_log', {staff_name: staff, action: 'in', ts: inTs, ..._editStamp}));
    }
    if(timeOut){
      const outTs = _tzIso(isoDate, timeOut);
      inserts.push(sbPost('clock_log', {staff_name: staff, action: 'out', ts: outTs, ..._editStamp}));
    }
    if(inserts.length) await Promise.all(inserts);

    if(breakHrs !== '' || coffee !== ''){
      try{
        await fetch(SB+'/rest/v1/clock_overrides?staff_name=eq.'+encodeURIComponent(staff)+'&date=eq.'+isoDate,{
          method:'DELETE',
          headers:{'apikey':KEY,'Authorization':'Bearer '+KEY,'Prefer':'return=minimal'}
        });
        await fetch(SB+'/rest/v1/clock_overrides',{
          method:'POST',
          headers:{'apikey':KEY,'Authorization':'Bearer '+KEY,'Content-Type':'application/json','Prefer':'return=minimal'},
          body: JSON.stringify({
            staff_name: staff,
            date: isoDate,
            break_hrs: breakHrs===''?null:parseFloat(breakHrs),
            coffee: coffee===''?null:parseFloat(coffee),
            edited_by: me
          })
        });
      }catch(e){console.warn('override save:',e);}
    } else {
      try{
        await fetch(SB+'/rest/v1/clock_overrides?staff_name=eq.'+encodeURIComponent(staff)+'&date=eq.'+isoDate,{
          method:'DELETE',
          headers:{'apikey':KEY,'Authorization':'Bearer '+KEY,'Prefer':'return=minimal'}
        });
      }catch(e){}
    }

    const sheetUrl = 'https://script.google.com/macros/s/AKfycby0Bq97bCZAsmnruXFuJuCqXQE_kOxhYE2KFuJnVzLXtT5CV0Y12k5176dxZbdaYVGE/exec';
    fetch(sheetUrl, {
      method:'POST',
      headers:{'Content-Type':'text/plain;charset=utf-8'},
      body: JSON.stringify({
        action:'updatePunch',
        staff: staff,
        date: sheetDateStr,
        timeIn: timeIn,
        timeOut: timeOut,
        breakHrs: breakHrs,
        coffee: coffee,
        editor: me
      })
    });
    showToast('Saved · Sheet updated');
    document.getElementById('punchEditBack').style.display='none';
    if(typeof loadWhosWorking === 'function') setTimeout(loadWhosWorking, 300);
    setTimeout(function(){
      if(typeof runReport === 'function' && document.getElementById('reportsBack') && document.getElementById('reportsBack').style.display !== 'none') runReport();
      if(typeof runHoursReport === 'function' && document.getElementById('rsec-hours')) runHoursReport();
      if(typeof runManagerReport === 'function' && document.getElementById('rsec-manager') && document.getElementById('mgrStaffSel') && document.getElementById('mgrStaffSel').value) runManagerReport();
    }, 800);
    if(staff === me){
      await loadAllClockLogs();
      await loadClockState();
      if(typeof renderHours === 'function') renderHours();
    }
  }catch(e){
    console.warn('save punch:', e);
    showToast('Save failed');
    btn.disabled = false; btn.textContent = 'Save changes';
  }
}

