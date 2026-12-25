// ── HR: attendance report, to-do list, leave calendar, HR files ─────────────
// Reads what is already in the database (roster_shifts, clock_log, clock_overrides, leave). Only the HR files need new tables:
// scripts/sql/staff-hr-files.sql. Until that has been run they stay hidden. Everything here is for admins: team leads never see it.
const _hrE=function(v){ return _cdEsc(v); };
const _hrIso=function(d){ return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); };
const _hrDate=function(iso){ return new Date(iso+'T12:00:00'); };
const _hrAdd=function(iso,n){ const d=_hrDate(iso); d.setDate(d.getDate()+n); return _hrIso(d); };
const _hrDays=function(a,b){ return Math.round((_hrDate(b)-_hrDate(a))/864e5); };
const _hrDay=function(iso,o){ return _hrDate(iso).toLocaleDateString('en-AU',o||{weekday:'short',day:'numeric',month:'short'}); };
const _hrFull=function(s){ return ((s.first||'')+' '+(s.last||'')).trim(); };
const _hrAdmin=function(){ return !document.body.classList.contains('tl-readonly'); };
const _hrH=function(n){ return (Math.round(n*10)/10).toFixed(1).replace(/\.0$/,'')+'h'; };
function hrMin(m){ return m<60?m+' min':Math.floor(m/60)+'h'+(m%60?' '+(m%60)+'m':''); }

/* every row of a read, 1,000 at a time (Supabase stops at 1,000 without saying so). Throws when anything fails: a half answer would look like missed shifts. */
async function hrAll(path){
  try{ await _soFreshTok(); }catch(e){}
  if(!_soTokAlive()) throw new Error('Your session has ended. Open Oprs EMS again from Nexus.');
  const out=[];
  for(let off=0; off<40000; off+=1000){
    const r=await fetch(SUPABASE_URL+'/rest/v1/'+path+'&limit=1000&offset='+off,{headers:{apikey:SUPABASE_KEY,Authorization:'Bearer '+_soTok()}});
    if(!r.ok){ const e=new Error('The database did not answer (error '+r.status+'). Try again.'); e.status=r.status; throw e; }
    const rows=await r.json(); if(!Array.isArray(rows)) throw new Error('The database sent something unexpected. Try again.');
    out.push.apply(out,rows); if(rows.length<1000) return out;
  }
  return out;
}

/* ---------- attendance: the sums ----------
   d: { people:[{name,team}], shifts, punches, overrides, leave:[{staff_name,from,to,type}], from, to }. Days are Sydney days.
   Late: the first clock-in, rounded the way the timesheet rounds it, is after the rostered start. Missed: rostered, no clock-in that day and no approved leave.
   Forgot to clock out: the 8pm auto clock-out, or no clock-out at all. Hours worked use the same break rule as the payrun (_pExtras). */
function hrAttend(d){
  const nm=_normName, by={}, out=[];
  d.people.forEach(function(p){ by[nm(p.name)]={name:p.name,team:p.team||'',shifts:0,worked:0,missed:[],late:[],lateMin:0,forgot:[],sick:0,off:0,rostH:0,workH:0,extra:0}; out.push(by[nm(p.name)]); });
  const days={}, at=function(k,iso){ const o=days[k]=days[k]||{}; return o[iso]=o[iso]||{start:'',rost:0,ins:[],auto:false,raw:0,open:false}; };
  const mins=function(t){ const p=String(t||'').split(':'); return (+p[0])*60+(+p[1]||0); };
  (d.shifts||[]).forEach(function(s){ const k=nm(s.staff_name); if(!by[k]||s.status==='open'||s.shift_date<d.from||s.shift_date>d.to) return;
    const x=at(k,s.shift_date), a=String(s.start_time||'').slice(0,5); let h=(mins(s.end_time)-mins(s.start_time))/60; if(h<0) h+=24;
    x.rost+=h; x.has=true; if(!x.start||a<x.start) x.start=a; });
  const seen={}, open={};
  (d.punches||[]).slice().sort(function(a,b){ return new Date(a.ts)-new Date(b.ts); }).forEach(function(p){
    const k=nm(p.staff_name); if(!by[k]) return; const t=_tzWall(p.ts), iso=_hrIso(t), key=k+p.action+iso+t.getHours()+':'+t.getMinutes(); if(seen[key]) return; seen[key]=1;
    const f=_pFlex(t);
    if(p.action==='in'){ const x=at(k,iso); x.ins.push(_hhmmFlexSydney(p.ts)); if(open[k]) at(k,open[k].iso).open=true; open[k]={f:f,iso:iso}; }
    else if(p.action==='out'){ const x=at(k,iso); if(/^\s*auto/i.test(p.notes||'')) x.auto=true; if(open[k]){ const span=f-open[k].f; if(span>0&&span<864e5) at(k,open[k].iso).raw+=span/36e5; open[k]=null; } }
  });
  Object.keys(open).forEach(function(k){ if(open[k]) at(k,open[k].iso).open=true; });
  const ov={}; (d.overrides||[]).forEach(function(o){ ov[nm(o.staff_name)+o.date]=o; });
  const lv={}; (d.leave||[]).forEach(function(l){ const k=nm(l.staff_name); if(by[k]) (lv[k]=lv[k]||[]).push(l); });
  Object.keys(by).forEach(function(k){
    const r=by[k], L=lv[k]||[], away=function(iso){ return L.find(function(l){ return l.from<=iso&&l.to>=iso; }); };
    for(let iso=d.from; iso<=d.to; iso=_hrAdd(iso,1)){
      const x=(days[k]||{})[iso], l=away(iso), sun=_hrDate(iso).getDay()===0;
      if(l && !(x&&x.ins.length) && !sun && !(d.dayOff&&d.dayOff(r.name,iso))){ if(/sick/i.test(l.type||'')) r.sick++; else r.off++; }
      if(!x) continue;
      if(x.has && !l){ r.shifts++; r.rostH+=x.rost; }
      if(x.ins.length){
        if(x.has&&!l) r.worked++; else r.extra++;
        const o=ov[k+iso]||{}; r.workH+=_pExtras(x.raw,o.break_hrs,o.coffee,iso).netHours;
        const first=x.ins.slice().sort()[0]; if(x.has && !l && first>x.start){ const m=mins(first)-mins(x.start); r.late.push({d:iso,m:m,at:first,due:x.start}); r.lateMin+=m; }
        if(x.auto||x.open) r.forgot.push({d:iso});
      } else if(x.has && !l) r.missed.push({d:iso,due:x.start});
    }
  });
  return out;
}
/* read what hrAttend needs. Yesterday is the last day: today is not finished, so it would show as missed. */
async function hrAttLoad(from,to){
  const y=_hrAdd(_todayIsoSydney(),-1); if(to>y) to=y;
  const people=staff.map(function(s){ return {name:_hrFull(s),team:s.team||''}; });
  if(from>to) return {rows:hrAttend({people:people,from:from,to:to}),from:from,to:to,none:true};
  const s=_tzIso(from,'00:00'), e=_tzIso(_hrAdd(to,1),'00:00');
  const R=await Promise.all([
    hrAll('roster_shifts?select=staff_name,shift_date,start_time,end_time,status&shift_date=gte.'+from+'&shift_date=lte.'+to+'&order=shift_date.asc,id.asc'),
    hrAll('clock_log?select=staff_name,action,ts,notes&ts=gte.'+encodeURIComponent(s)+'&ts=lt.'+encodeURIComponent(e)+'&order=ts.asc,id.asc'),
    hrAll('clock_overrides?select=staff_name,date,break_hrs,coffee&date=gte.'+from+'&date=lte.'+to+'&order=date.asc,staff_name.asc'),
    hrAll('leave_submissions?select=staff_name,from_date,to_date,reason_type&status=eq.approved&from_date=lte.'+to+'&to_date=gte.'+from+'&order=id.asc')]);
  const id={}; staff.forEach(function(x){ id[_hrFull(x)]=x.id; });
  const dayOff=function(name,iso){ try{ return leaveDayInfo(iso,iso,id[name]).work===0; }catch(e){ return false; } };   // a day they would not have worked is not a leave day, the same as the Leave page
  return {from:from,to:to,rows:hrAttend({people:people,shifts:R[0],punches:R[1],overrides:R[2],from:from,to:to,dayOff:dayOff,
    leave:R[3].map(function(l){ return {staff_name:l.staff_name,from:String(l.from_date).slice(0,10),to:String(l.to_date).slice(0,10),type:l.reason_type}; })})};
}

/* ---------- attendance: the page ---------- */
const HRA={from:'',to:'',pre:'last4',team:'',q:'',sort:'flags',dir:-1,data:null,open:'',seq:0};
function hrRange(pre){
  const t=_todayIsoSydney(), dow=(_hrDate(t).getDay()+6)%7, mon=_hrAdd(t,-dow);
  return {week:[mon,t],lastweek:[_hrAdd(mon,-7),_hrAdd(mon,-1)],last2:[_hrAdd(mon,-14),_hrAdd(mon,-1)],last4:[_hrAdd(mon,-28),_hrAdd(mon,-1)]}[pre]||null;
}
const HR_PRE=[['week','This week'],['lastweek','Last week'],['last2','Last 2 weeks'],['last4','Last 4 weeks'],['own','Choose dates']];
const HR_COLS=[['name','Person'],['shifts','Shifts'],['missed','Missed'],['late','Late'],['forgot','Forgot clock-out'],['sick','Sick days'],['off','Other leave'],['rostH','Rostered'],['workH','Worked'],['diff','Difference']];
const _hrVal=function(r,k){ return k==='name'?r.name.toLowerCase():k==='team'?r.team.toLowerCase():k==='diff'?r.workH-r.rostH:k==='flags'?r.missed.length*100+r.late.length*10+r.forgot.length:Array.isArray(r[k])?r[k].length:r[k]; };
function hrAttOpen(){
  const el=document.getElementById('hrAtt'); if(!el) return;
  if(!HRA.from){ const r=hrRange(HRA.pre); HRA.from=r[0]; HRA.to=r[1]; }
  if(!document.getElementById('hraBody')){
    el.innerHTML='<div class="hr-head"><div><div class="section-title">Attendance</div><div class="hr-dim" id="hraSub">&nbsp;</div></div><button type="button" class="btn btn-ghost" onclick="hrAttCsv()">Download CSV</button></div>'+
      '<div class="hr-bar"><div class="hr-seg" role="group" aria-label="Dates" id="hraPre">'+HR_PRE.map(function(p){ return '<button type="button" data-p="'+p[0]+'" onclick="hrAttPre(\''+p[0]+'\')">'+p[1]+'</button>'; }).join('')+'</div>'+
      '<select class="form-input hr-sel" id="hraTeam" aria-label="Team" onchange="HRA.team=this.value;hrAttPaint()"></select><input class="form-input hr-sel" type="search" id="hraQ" placeholder="Search a name" aria-label="Search a name" oninput="HRA.q=this.value;hrAttPaint()"></div>'+
      '<div class="hr-own" id="hraOwn" hidden><label>From <input class="form-input" type="date" id="hraFrom"></label><label>To <input class="form-input" type="date" id="hraTo"></label><button type="button" class="btn btn-primary" onclick="hrAttOwn()">Show</button><span class="hr-err" id="hraErr" role="alert"></span></div>'+
      '<div id="hraSum" class="hr-sum"></div><div id="hraBody" aria-live="polite"></div><p class="hr-dim hr-foot">Counted up to yesterday. Late uses the same rounding as the timesheet, so 7 minutes or less is on time. Worked hours take off breaks the same way as the payrun. Tap a person to see the days.</p>';
    const t=document.getElementById('hraTeam'); t.innerHTML='<option value="">All teams</option>'+[...new Set(staff.map(function(s){ return s.team; }).filter(Boolean))].sort().map(function(x){ return '<option>'+_hrE(x)+'</option>'; }).join('');
  }
  hrAttRun();
}
function hrAttPre(p){
  HRA.pre=p; const own=document.getElementById('hraOwn'); own.hidden=p!=='own';
  if(p==='own'){ document.getElementById('hraFrom').value=HRA.from; document.getElementById('hraTo').value=HRA.to; hrAttMark(); return; }
  const r=hrRange(p); HRA.from=r[0]; HRA.to=r[1]; hrAttRun();
}
function hrAttOwn(){
  const a=document.getElementById('hraFrom').value, b=document.getElementById('hraTo').value, e=document.getElementById('hraErr');
  e.textContent=!a||!b?'Pick both dates.':b<a?'The end date is before the start date.':_hrDays(a,b)>184?'Pick 6 months or less.':'';
  if(e.textContent) return; HRA.from=a; HRA.to=b; hrAttRun();
}
function hrAttMark(){ document.querySelectorAll('#hraPre button').forEach(function(b){ b.setAttribute('aria-pressed',String(b.dataset.p===HRA.pre)); }); }
async function hrAttRun(){
  const my=++HRA.seq, b=document.getElementById('hraBody'); hrAttMark(); b.classList.add('wk-wait');
  if(!b.firstChild) b.innerHTML='<div class="hr-skel">'+new Array(9).join('<i></i>')+'</div>';
  try{ const d=await hrAttLoad(HRA.from,HRA.to); if(my!==HRA.seq) return; HRA.data=d; hrAttPaint(); }
  catch(e){ if(my!==HRA.seq) return; HRA.data=null; document.getElementById('hraSum').innerHTML=''; b.innerHTML='<div class="hr-empty" role="alert"><b>Attendance could not be loaded</b><span>'+_hrE(e.message)+'</span><button type="button" class="btn btn-ghost" onclick="hrAttRun()">Try again</button></div>'; }
  finally{ if(my===HRA.seq) b.classList.remove('wk-wait'); }
}
function hrAttRows(){
  const q=HRA.q.trim().toLowerCase(), k=HRA.sort;
  return HRA.data.rows.filter(function(r){ return (!HRA.team||r.team===HRA.team)&&(!q||r.name.toLowerCase().indexOf(q)>=0); })
    .sort(function(a,b){ const x=_hrVal(a,k), y=_hrVal(b,k); return (x<y?-1:x>y?1:0)*HRA.dir || a.name.localeCompare(b.name); });
}
function hrAttSort(k){ if(HRA.sort===k) HRA.dir=-HRA.dir; else { HRA.sort=k; HRA.dir=k==='name'?1:-1; } hrAttPaint(); const b=document.querySelector('#hraBody [data-s="'+k+'"]'); if(b) b.focus({preventScroll:true}); }
function hrAttToggle(n){ HRA.open=HRA.open===n?'':n; hrAttPaint(); const b=[...document.querySelectorAll('#hraBody .hr-who')].find(function(x){ return x.dataset.n===n; }); if(b) b.focus({preventScroll:true}); }
function hrAttDetail(r){
  const list=function(t,a,f){ return a.length?'<div><b>'+t+'</b><ul>'+a.map(function(x){ return '<li>'+f(x)+'</li>'; }).join('')+'</ul></div>':''; };
  const h=list('Missed shifts',r.missed,function(x){ return _hrDay(x.d)+' <span class="hr-dim">due '+x.due+'</span>'; })+list('Late',r.late,function(x){ return _hrDay(x.d)+' <span class="hr-dim">'+x.at+', due '+x.due+' ('+hrMin(x.m)+')</span>'; })+list('Forgot to clock out',r.forgot,function(x){ return _hrDay(x.d); });
  return '<tr class="hr-det"><td colspan="10">'+(h?'<div class="hr-detg">'+h+'</div>':'<span class="hr-dim">Nothing to look at. No missed shifts, late starts or missing clock-outs.</span>')+(r.extra?'<div class="hr-dim">Also worked '+r.extra+(r.extra===1?' day':' days')+' they were not rostered.</div>':'')+'</td></tr>';
}
function hrAttPaint(){
  if(!HRA.data) return; const d=HRA.data, rows=hrAttRows(), sum=function(f){ return rows.reduce(function(t,r){ return t+f(r); },0); }, b=document.getElementById('hraBody');
  document.getElementById('hraSub').textContent=d.none?'This week starts today, so there is nothing to count yet':_hrDay(d.from,{day:'numeric',month:'short',year:'numeric'})+' to '+_hrDay(d.to,{day:'numeric',month:'short',year:'numeric'});
  const tile=function(n,l,c){ return '<div class="hr-tile'+(n&&c?' '+c:'')+'"><b>'+n+'</b><span>'+l+'</span></div>'; }, sh=sum(function(r){ return r.shifts; }), ms=sum(function(r){ return r.missed.length; });
  document.getElementById('hraSum').innerHTML=tile(sh?Math.round((sh-ms)/sh*100)+'%':'–','shifts attended')+tile(ms,'missed shifts','bad')+tile(sum(function(r){ return r.late.length; }),'late starts','warn')+tile(sum(function(r){ return r.forgot.length; }),'forgot to clock out','warn')+tile(sum(function(r){ return r.sick; }),'sick days');
  const num=function(n,c){ return '<td class="hr-n'+(n&&c?' '+c:'')+(n?'':' hr-0')+'">'+(n||'–')+'</td>'; };
  b.innerHTML=rows.length?'<div class="lv-table-wrap hr-tw"><table class="lv-table hr-t"><thead><tr>'+HR_COLS.map(function(c){ const on=HRA.sort===c[0]; return '<th class="lv-th'+(c[0]==='name'?'':' hr-n')+'"'+(on?' aria-sort="'+(HRA.dir>0?'ascending':'descending')+'"':'')+'><button type="button" data-s="'+c[0]+'" onclick="hrAttSort(\''+c[0]+'\')">'+c[1]+'<i>'+(on?(HRA.dir>0?'↑':'↓'):'')+'</i></button></th>'; }).join('')+'</tr></thead><tbody>'+
    rows.map(function(r){ const o=HRA.open===r.name, df=r.workH-r.rostH;
      return '<tr class="lv-tr"><td class="lv-td"><button type="button" class="hr-who" data-n="'+_hrE(r.name)+'" aria-expanded="'+o+'" onclick="hrAttToggle(this.dataset.n)"><b>'+_hrE(r.name)+'</b><span class="hr-dim">'+_hrE(r.team||'No team')+'</span></button></td>'+num(r.shifts)+num(r.missed.length,'bad')+
        '<td class="hr-n'+(r.late.length?' warn':' hr-0')+'">'+(r.late.length?r.late.length+' <small>'+hrMin(r.lateMin)+'</small>':'–')+'</td>'+num(r.forgot.length,'warn')+num(r.sick)+num(r.off)+'<td class="hr-n">'+_hrH(r.rostH)+'</td><td class="hr-n">'+_hrH(r.workH)+'</td><td class="hr-n hr-dim">'+(Math.abs(df)<.05?'–':(df>0?'+':'−')+_hrH(Math.abs(df)))+'</td></tr>'+(o?hrAttDetail(r):''); }).join('')+'</tbody></table></div>'
    :'<div class="hr-empty"><b>Nobody matches</b><span>Clear the search or pick another team.</span></div>';
}
/* a cell that starts with = + - @ could run as a formula in Excel, so it gets a quote in front */
function hrCsv(rows){ return '\ufeff'+rows.map(function(r){ return r.map(function(v){ let s=String(v==null?'':v); if(typeof v!=='number'&&/^[=+\-@\t\r]/.test(s)) s="'"+s; return /[",\n\r]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s; }).join(','); }).join('\r\n'); }
function hrSaveFile(name,text){ const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([text],{type:'text/csv;charset=utf-8'})); a.download=name; document.body.append(a); a.click(); a.remove(); setTimeout(function(){ URL.revokeObjectURL(a.href); },2000); }
function hrAttCsv(){
  if(!HRA.data||HRA.data.none){ soSay('There is nothing to download for these dates.'); return; }
  const r1=function(n){ return Math.round(n*100)/100; };
  hrSaveFile('Attendance '+HRA.data.from+' to '+HRA.data.to+'.csv', hrCsv([['Name','Team','Shifts','Missed','Missed dates','Late','Late minutes','Late dates','Forgot clock-out','Forgot dates','Sick days','Other leave days','Rostered hours','Worked hours','Difference']].concat(hrAttRows().map(function(r){ const ds=function(a){ return a.map(function(x){ return x.d; }).join(' '); };
    return [r.name,r.team,r.shifts,r.missed.length,ds(r.missed),r.late.length,r.lateMin,ds(r.late),r.forgot.length,ds(r.forgot),r.sick,r.off,r1(r.rostH),r1(r.workH),r1(r.workH-r.rostH)]; }))));
}

/* ---------- leave calendar ----------
   list: the pending and approved requests the Leave page is showing now. Amber on a day: two or more of one team are away. */
function hrCalMonth(n){ const c=window._hrCal||_todayIsoSydney().slice(0,7); if(!n) window._hrCal=''; else { const d=new Date(+c.slice(0,4),+c.slice(5,7)-1+n,1,12); window._hrCal=_hrIso(d).slice(0,7); } renderLeave(); }
function hrLeaveCal(list){
  const ym=window._hrCal||_todayIsoSydney().slice(0,7), first=ym+'-01', start=_hrAdd(first,-((_hrDate(first).getDay()+6)%7)), last=_hrIso(new Date(+ym.slice(0,4),+ym.slice(5,7),0,12)), today=_todayIsoSydney();
  const L=list.map(function(r){ const s=_staffForLeave(r), n=(r.staff_name||r.staffName||(s?_hrFull(s):'')).trim(); return {id:r.id,n:n,team:s?s.team||'':'',c:s?s.color:'#888',p:r.status==='pending',a:String(r.from||r.from_date||'').slice(0,10),b:String(r.to||r.to_date||'').slice(0,10),t:r.reason_type||''}; }).filter(function(x){ return x.a&&x.b; }).sort(function(x,y){ return x.a.localeCompare(y.a)||x.n.localeCompare(y.n); });
  let h='<div class="hr-cal-h"><button type="button" class="btn btn-ghost" onclick="hrCalMonth(-1)" aria-label="Month before">‹</button><b>'+_hrDate(first).toLocaleDateString('en-AU',{month:'long',year:'numeric'})+'</b><button type="button" class="btn btn-ghost" onclick="hrCalMonth(1)" aria-label="Month after">›</button><button type="button" class="btn btn-ghost" onclick="hrCalMonth(0)">Today</button><span class="hr-dim hr-key"><i class="p"></i>Waiting <i class="w"></i>2 or more of a team away</span></div><div class="hr-cal">'+DAYS.map(function(d){ return '<div class="hr-cal-d">'+d+'</div>'; }).join('');
  for(let i=start; i<=last||_hrDate(i).getDay()!==1; i=_hrAdd(i,1)){
    const off=L.filter(function(x){ return x.a<=i&&x.b>=i; }), t={}; off.forEach(function(x){ if(x.team) t[x.team]=(t[x.team]||0)+1; }); const cl=Object.keys(t).filter(function(k){ return t[k]>1; });
    h+='<div class="hr-cal-c'+(i.slice(0,7)!==ym?' o':'')+(i===today?' now':'')+(cl.length?' w':'')+'"'+(cl.length?' title="'+_hrE(cl.map(function(k){ return k+': '+t[k]+' away'; }).join(', '))+'"':'')+'><span class="hr-cal-n">'+(+i.slice(8))+(off.length?'<small>'+off.length+' away</small>':'')+'</span>'+
      off.slice(0,4).map(function(x){ return '<button type="button" class="hr-chip'+(x.p?' p':'')+'" style="--c:'+_hrE(x.c)+'" onclick="openLeaveEdit('+Number(x.id)+')" title="'+_hrE(x.n+(x.team?' · '+x.team:'')+(x.t?' · '+x.t:'')+(x.p?' · waiting for a decision':''))+'">'+_hrE(x.n.split(' ')[0]+' '+(x.n.split(' ').slice(-1)[0]||'').charAt(0))+'</button>'; }).join('')+
      (off.length>4?'<details class="hr-more"><summary>'+(off.length-4)+' more</summary>'+off.slice(4).map(function(x){ return '<span>'+_hrE(x.n)+'</span>'; }).join('')+'</details>':'')+'</div>';
  }
  return h+'</div>';
}

/* ---------- HR files ---------- */
const HR_KINDS=[['police_check','Police check'],['visa','Visa'],['first_aid','First aid'],['cpr','CPR'],['wwcc','Working with children'],['flu','Flu vaccine'],['licence','Licence'],['contract','Contract'],['other','Other']], HR_MAIN=['police_check','visa','first_aid','wwcc'];
const HRF={on:false,p:null,files:{},exp:{},loaded:false};
const hrFileOn=function(){ return HRF.on&&_hrAdmin(); };
/* the tables are there and this person is a hub admin. Anything else keeps it hidden. Someone who is not a hub admin gets an empty answer, so that is asked separately. */
function hrFileReady(){
  if(HRF.p) return HRF.p;
  return HRF.p=(async function(){
    let hub=''; try{ hub=sessionStorage.getItem('so_is_admin')||''; }catch(e){}
    if(hub!=='1') return false;
    try{ await hrFileLoad(); HRF.on=true; const t=document.getElementById('subtab-hrfiles'); if(t) t.style.display=''; return true; }
    catch(e){ if(e.status!==404&&e.status!==400) HRF.p=null; return false; }
  })();
}
async function hrFileLoad(){
  const R=await Promise.all([hrAll('staff_hr_files?select=*&order=staff_name.asc'),hrAll('staff_hr_expiries?select=staff_name,kind,expires_on,note&order=staff_name.asc,kind.asc')]);
  HRF.files={}; HRF.exp={}; R[0].forEach(function(f){ HRF.files[_normName(f.staff_name)]=f; }); R[1].forEach(function(x){ const k=_normName(x.staff_name); (HRF.exp[k]=HRF.exp[k]||{})[x.kind]=x; }); HRF.loaded=true;
}
function hrExp(iso){ if(!iso) return {c:'',t:'–',n:9999}; const n=_hrDays(_todayIsoSydney(),iso); return {n:n,c:n<0?'bad':n<=30?'warn':'',t:n<0?'Expired':n===0?'Today':n<=30?'In '+n+(n===1?' day':' days'):''}; }
const _hrDmy=function(iso){ return _hrDay(iso,{day:'numeric',month:'short',year:'numeric'}); };
async function hrFilesOpen(){
  const el=document.getElementById('hrFiles'); if(!el) return; if(!el.firstChild) el.innerHTML='<div class="hr-skel">'+new Array(9).join('<i></i>')+'</div>';
  try{ await hrFileLoad(); hrFilesPaint(); }catch(e){ el.innerHTML='<div class="hr-empty" role="alert"><b>HR files could not be loaded</b><span>'+_hrE(e.message)+'</span><button type="button" class="btn btn-ghost" onclick="hrFilesOpen()">Try again</button></div>'; }
}
function hrFilesPaint(){
  const el=document.getElementById('hrFiles'), P=staff.slice().sort(function(a,b){ return _hrFull(a).localeCompare(_hrFull(b)); }), due=hrDue(30);
  el.innerHTML='<div class="hr-head"><div><div class="section-title">HR files</div><div class="hr-dim">'+(due.length?due.length+(due.length===1?' date has':' dates have')+' run out or will in the next 30 days':'Nothing runs out in the next 30 days')+'. Only hub admins can see this.</div></div></div><div class="lv-table-wrap hr-tw"><table class="lv-table hr-t"><thead><tr><th class="lv-th">Person</th><th class="lv-th">Started</th><th class="lv-th">Emergency contact</th>'+HR_MAIN.map(function(k){ return '<th class="lv-th">'+HR_KINDS.find(function(x){ return x[0]===k; })[1]+'</th>'; }).join('')+'<th class="lv-th"></th></tr></thead><tbody>'+
    P.map(function(s){ const k=_normName(_hrFull(s)), f=HRF.files[k]||{}, x=HRF.exp[k]||{};
      return '<tr class="lv-tr"><td class="lv-td"><b>'+_hrE(_hrFull(s))+'</b><br><span class="hr-dim">'+_hrE(s.team||'No team')+'</span></td><td class="lv-td">'+(f.start_date?_hrDmy(f.start_date):'<span class="hr-dim">–</span>')+'</td><td class="lv-td">'+(f.emergency_name&&f.emergency_phone?'On file':'<span class="hr-dim">Missing</span>')+'</td>'+
        HR_MAIN.map(function(m){ const e=x[m], i=hrExp(e&&e.expires_on); return '<td class="lv-td">'+(e?'<span class="hr-ex '+i.c+'">'+_hrDmy(e.expires_on)+(i.t?'<small>'+i.t+'</small>':'')+'</span>':'<span class="hr-dim">–</span>')+'</td>'; }).join('')+'<td class="lv-td"><button type="button" class="lv-btn" onclick="openEmpProfile('+Number(s.id)+',\'hrfile\')" aria-label="Open the HR file of '+_hrE(_hrFull(s))+'">Open</button></td></tr>'; }).join('')+'</tbody></table></div>';
}
/* dates of today's staff that have run out or will within n days, soonest first */
function hrDue(n){
  const out=[]; staff.forEach(function(s){ const x=HRF.exp[_normName(_hrFull(s))]||{}; Object.keys(x).forEach(function(k){ const i=hrExp(x[k].expires_on); if(i.n<=n) out.push({s:s,k:(HR_KINDS.find(function(z){ return z[0]===k; })||[k,k])[1],n:i.n,t:i.t}); }); });
  return out.sort(function(a,b){ return a.n-b.n; });
}
async function hrFileTab(b,s){
  b.innerHTML=_epLoading(); const name=_hrFull(s);
  try{ await hrFileLoad(); }catch(e){ if(_epStaff===s&&_epTab==='hrfile') b.innerHTML='<div class="hr-empty" role="alert"><b>The HR file could not be loaded</b><span>'+_hrE(e.message)+'</span></div>'; return; }
  if(_epStaff!==s||_epTab!=='hrfile') return;
  const f=HRF.files[_normName(name)]||{}, x=HRF.exp[_normName(name)]||{}, fld=function(k,l,t,m){ return '<label class="hr-f"><span>'+l+'</span><input class="form-input" type="'+(t||'text')+'" id="hrf_'+k+'" value="'+_hrE(f[k]||'')+'"'+(m?' maxlength="'+m+'"':'')+'></label>'; };
  b.innerHTML='<div class="hr-file"><h3>Job</h3><div class="hr-g">'+fld('start_date','Start date','date')+fld('position','Position','text',120)+fld('phone','Phone','tel',40)+'</div><h3>Emergency contact</h3><div class="hr-g">'+fld('emergency_name','Name','text',120)+fld('emergency_relation','Relationship','text',60)+fld('emergency_phone','Phone','tel',40)+'</div>'+
    '<h3>Dates that run out</h3><p class="hr-dim">Leave a date empty if it does not apply. The dashboard reminds you 30 days before.</p><div class="hr-g">'+HR_KINDS.map(function(k){ const e=x[k[0]], i=hrExp(e&&e.expires_on); return '<label class="hr-f"><span>'+k[1]+(i.t&&e?' <em class="hr-ex '+i.c+'">'+i.t+'</em>':'')+'</span><input class="form-input" type="date" min="2000-01-01" max="2100-01-01" data-hrk="'+k[0]+'" value="'+_hrE(e?e.expires_on:'')+'"></label>'; }).join('')+'</div>'+
    '<h3>Notes</h3><textarea class="form-input" id="hrf_notes" rows="4" maxlength="4000" aria-label="Notes">'+_hrE(f.notes||'')+'</textarea><div class="hr-save"><button type="button" class="btn btn-primary" id="hrfSave" onclick="withBtnLoading(this,hrFileSave)">Save HR file</button><span id="hrfMsg" role="status"></span></div><p class="hr-dim">Only hub admins can see this. Every change is logged with who made it.</p></div>';
}
async function hrFileSave(){
  const s=_epStaff, msg=document.getElementById('hrfMsg'); if(!s||!msg) return; const name=_hrFull(s), say=function(t,bad){ msg.textContent=t; msg.className=bad?'hr-err':'hr-ok'; }, body={staff_name:name};
  ['start_date','position','phone','emergency_name','emergency_relation','emergency_phone','notes'].forEach(function(k){ body[k]=document.getElementById('hrf_'+k).value.trim()||null; });
  const bad=[...document.querySelectorAll('[data-hrk],#hrf_start_date')].find(function(i){ return i.validity&&!i.validity.valid; }); if(bad){ say('Check the date. It is not a real date.',true); bad.focus(); return; }
  const cur=HRF.exp[_normName(name)]||{}, up=[], del=[]; document.querySelectorAll('[data-hrk]').forEach(function(i){ const k=i.dataset.hrk, was=cur[k]?cur[k].expires_on:''; if(i.value&&i.value!==was) up.push({staff_name:name,kind:k,expires_on:i.value}); else if(!i.value&&was) del.push(k); });
  const send=async function(path,o){ const r=await fetch(SUPABASE_URL+'/rest/v1/'+path,Object.assign({headers:{apikey:SUPABASE_KEY,Authorization:'Bearer '+_soTok(),'Content-Type':'application/json',Prefer:(o.method==='DELETE'?'':'resolution=merge-duplicates,')+'return=representation'}},o)); if(!r.ok) throw new Error(r.status===401||r.status===403?'You do not have permission, or your session has ended. Open Oprs EMS again from Nexus.':'It was not saved (error '+r.status+'). Try again.'); return r; };
  try{
    try{ await _soFreshTok(); }catch(e){}
    if(!_soTokAlive()) throw new Error('Your session has ended. Open Oprs EMS again from Nexus.');
    await send('staff_hr_files?on_conflict=staff_name',{method:'POST',body:JSON.stringify(body)});
    if(up.length) await send('staff_hr_expiries?on_conflict=staff_name,kind',{method:'POST',body:JSON.stringify(up)});
    if(del.length) await send('staff_hr_expiries?staff_name=eq.'+encodeURIComponent(name)+'&kind=in.('+del.join(',')+')',{method:'DELETE'});
    await hrFileLoad(); say('Saved'); hrTodoLoad();
  }catch(e){ say(e.message,true); }
}
async function hrFileRename(a,b){
  if(!HRF.on) return; const h={apikey:SUPABASE_KEY,Authorization:'Bearer '+_soTok(),'Content-Type':'application/json',Prefer:'return=minimal'};
  for(const t of ['staff_hr_files','staff_hr_expiries']) await fetch(SUPABASE_URL+'/rest/v1/'+t+'?staff_name=eq.'+encodeURIComponent(a),{method:'PATCH',headers:h,body:JSON.stringify({staff_name:b})});
}

/* ---------- dashboard: what needs doing ---------- */
const HRT={at:0,items:[]};
function hrGo(sub){ switchNav('staff',document.querySelector('.nav-item[onclick*="\'staff\'"]')); setTimeout(function(){ showSubTab(sub); const m=document.querySelector('.main'); if(m) m.scrollTop=0; },60); }
function hrTodoGo(k){
  if(k==='publish'){ const mon=_hrAdd(hrRange('week')[0],7); switchNav('roster',document.querySelector('.nav-item[onclick*="\'roster\'"]')); setTimeout(function(){ switchWeek(new Date(mon+'T00:00:00')); renderRoster(); updateStats(); },60); return; }
  if(k==='leave'){ window._leaveStatusFilter='pending'; window._leaveView='list'; hrGo('leave'); return; }
  if(k==='files'){ hrGo('hrfiles'); return; }
  const r=hrRange('week'); HRA.pre='own'; HRA.from=_hrAdd(_todayIsoSydney(),-7); HRA.to=_hrAdd(_todayIsoSydney(),-1); HRA.sort=k==='forgot'?'forgot':'missed'; HRA.dir=-1; HRA.team=''; HRA.q=''; hrGo('attendance');
}
async function hrTodoLoad(){
  const box=document.getElementById('hrTodo'); if(!box) return;
  if(!_hrAdmin()||!_soTokAlive()){ box.hidden=true; return; }
  const it=[], t=_todayIsoSydney(), names=function(a){ return a.slice(0,3).join(', ')+(a.length>3?' and '+(a.length-3)+' more':''); }, pl=function(n,a,b){ return n+' '+(n===1?a:b); };
  const pend=(leaveRequests||[]).filter(function(r){ return r.status==='pending'; }), soon=pend.filter(function(r){ return _hrDays(t,String(r.from||r.from_date).slice(0,10))<=7; });
  if(pend.length) it.push({k:'leave',c:soon.length?'bad':'warn',t:pl(pend.length,'leave request is','leave requests are')+' waiting',s:soon.length?pl(soon.length,'starts','start')+' within 7 days':names(pend.map(function(r){ return r.staff_name||r.staffName||''; })),b:'Review'});
  if(_pubWeeks===null){ try{ await loadPublishedWeeks(); }catch(e){} }
  const dow=(_hrDate(t).getDay()+6)%7, nxt=_hrAdd(t,7-dow); if(dow>=3&&_pubWeeks&&!_pubWeeks.has(nxt)) it.push({k:'publish',c:dow>=5?'bad':'warn',t:'Next week is not published',s:'Staff cannot see their shifts from '+_hrDay(nxt),b:'Open roster'});
  await hrFileReady();
  try{
    const d=await hrAttLoad(_hrAdd(t,-7),t), m=d.rows.filter(function(r){ return r.missed.length; }), f=d.rows.filter(function(r){ return r.forgot.length; }), sum=function(a,k){ return a.reduce(function(n,r){ return n+r[k].length; },0); };
    if(m.length) it.push({k:'missed',c:'bad',t:pl(sum(m,'missed'),'missed shift','missed shifts')+' in the last 7 days',s:names(m.map(function(r){ return r.name; })),b:'See who'});
    if(f.length) it.push({k:'forgot',c:'warn',t:pl(sum(f,'forgot'),'clock-out was','clock-outs were')+' forgotten in the last 7 days',s:names(f.map(function(r){ return r.name; }))+'. Check their hours before the payrun',b:'See who'});
  }catch(e){ console.warn('[todo]',e); }
  if(hrFileOn()){ const x=hrDue(30); if(x.length) it.push({k:'files',c:x[0].n<0?'bad':'warn',t:pl(x.length,'document has','documents have')+' run out or will soon',s:names(x.map(function(z){ return z.s.first+' ('+z.k.toLowerCase()+')'; })),b:'Open HR files'}); }
  const bd=staff.filter(function(s){ return /^\d{4}-\d{2}-\d{2}/.test(s.birthday||''); }).map(function(s){ let n=99; for(let i=0;i<7;i++) if(_hrAdd(t,i).slice(5)===s.birthday.slice(5,10)){ n=i; break; } return {s:s,n:n}; }).filter(function(z){ return z.n<7; }).sort(function(a,b){ return a.n-b.n; });
  HRT.at=Date.now(); HRT.items=it;
  box.innerHTML='<div class="hr-todo-h"><b>To do</b><span class="hr-dim">'+(it.length?pl(it.length,'thing','things')+' to look at':'')+'</span></div>'+(it.length?'<ul>'+it.map(function(x){ return '<li class="'+x.c+'"><i aria-hidden="true"></i><div><b>'+_hrE(x.t)+'</b><span>'+_hrE(x.s)+'</span></div><button type="button" class="btn btn-ghost" onclick="hrTodoGo(\''+x.k+'\')">'+x.b+'</button></li>'; }).join('')+'</ul>':'<div class="hr-clear">All clear. Nothing is waiting for you.</div>')+
    (bd.length?'<div class="hr-bd">🎂 '+bd.map(function(z){ return '<b>'+_hrE(z.s.first)+'</b> '+(z.n===0?'today':z.n===1?'tomorrow':_hrDay(_hrAdd(t,z.n),{weekday:'long'})); }).join(', ')+'</div>':'');
  box.hidden=false;
}
setInterval(function(){ if(!document.hidden && HRT.at && Date.now()-HRT.at>10*60e3 && document.getElementById('section-home').classList.contains('active')) hrTodoLoad(); },60e3);
