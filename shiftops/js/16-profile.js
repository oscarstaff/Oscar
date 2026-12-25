// ── Employee profile: the numbers at the top, Overview and Yatra ────────────
// The tabs and loading live in 08-employee-profile-staff-form.js. Every box here is drawn at its full size first and filled in after, so nothing moves.
// Yatra needs scripts/sql/staff-yatra-summary.sql. Until that has been run, or for anyone who is not a hub admin, the tab and the card are not there.
const EPY={on:false,p:null}, EP_NONE='–';
const epYatraOn=function(){ return EPY.on&&_hrAdmin(); };
async function epYatraGet(name){
  try{ await _soFreshTok(); }catch(e){}
  const r=await fetch(SUPABASE_URL+'/rest/v1/rpc/staff_yatra_summary',{method:'POST',headers:{apikey:SUPABASE_KEY,Authorization:'Bearer '+_soTok(),'Content-Type':'application/json'},body:JSON.stringify({p_name:name})});
  if(!r.ok){ const e=new Error('Yatra did not answer (error '+r.status+').'); e.status=r.status; throw e; }
  const j=await r.json(); if(!j||typeof j!=='object') throw new Error('Yatra did not answer.'); return j;
}
function epYatraReady(){
  if(EPY.p) return EPY.p;
  return EPY.p=(async function(){
    let hub='', me=''; try{ hub=sessionStorage.getItem('so_is_admin')||''; me=sessionStorage.getItem('so_me')||''; }catch(e){}
    if(hub!=='1'||!_soTokAlive()){ EPY.p=null; return false; }
    try{ await epYatraGet(me); EPY.on=true; if(_epStaff) _epRenderTabs(); return true; }
    catch(e){ if(e.status!==404&&e.status!==403) EPY.p=null; return false; }
  })();
}

/* one person's last 30 days, this week, today and next leave. Read once each time the profile is opened. */
const EPW={id:null,at:0,p:null,d:null,y:null,yp:null};
async function _epRead(s){
  const name=_hrFull(s), q=encodeURIComponent(name), t=_todayIsoSydney(), from=_hrAdd(t,-30), mon=_hrAdd(t,-((_hrDate(t).getDay()+6)%7)), sun=_hrAdd(mon,6);
  const R=await Promise.all([
    hrAll('roster_shifts?select=staff_name,shift_date,start_time,end_time,status&staff_name=eq.'+q+'&shift_date=gte.'+(from<mon?from:mon)+'&shift_date=lte.'+sun+'&order=shift_date.asc,start_time.asc'),
    hrAll('clock_log?select=staff_name,action,ts,notes&staff_name=eq.'+q+'&ts=gte.'+encodeURIComponent(_tzIso(from,'00:00'))+'&order=ts.asc'),
    hrAll('clock_overrides?select=staff_name,date,break_hrs,coffee&staff_name=eq.'+q+'&date=gte.'+from+'&order=date.asc'),
    hrAll('leave_submissions?select=staff_name,from_date,to_date,reason_type&staff_name=eq.'+q+'&status=eq.approved&to_date=gte.'+from+'&order=from_date.asc')]);
  const leave=R[3].map(function(l){ return {staff_name:name,from:String(l.from_date).slice(0,10),to:String(l.to_date).slice(0,10),type:l.reason_type}; }), y=_hrAdd(t,-1);
  return epSums({name:name,shifts:R[0],punches:R[1],overrides:R[2],leave:leave,today:t,from:from,to:y,mon:mon,now:_hhmmSydney(new Date().toISOString()),dayOff:function(n,iso){ try{ return leaveDayInfo(iso,iso,s.id).work===0; }catch(e){ return false; } }});
}
function epSums(d){
  const P=function(a){ return a.filter(function(x){ return _hrIso(_tzWall(x.ts))<=d.to; }); };
  const att=hrAttend({people:[{name:d.name}],shifts:d.shifts,punches:P(d.punches),overrides:d.overrides,leave:d.leave,from:d.from,to:d.to,dayOff:d.dayOff})[0];
  const away=function(iso){ return d.leave.find(function(l){ return l.from<=iso&&l.to>=iso; }); }, hm=function(x){ return String(x||'').slice(0,5); }; let hours=0;
  const week=[0,1,2,3,4,5,6].map(function(i){
    const iso=_hrAdd(d.mon,i), sh=d.shifts.filter(function(x){ return x.shift_date===iso&&x.status!=='open'; }), l=away(iso);
    if(!l) sh.forEach(function(x){ hours+=shiftHours({start:hm(x.start_time),end:hm(x.end_time)}); });
    return {iso:iso,leave:!!l,start:sh.length?hm(sh[0].start_time):'',end:sh.length?hm(sh[sh.length-1].end_time):''};
  });
  const tp=d.punches.filter(function(x){ return _hrIso(_tzWall(x.ts))===d.today; }), last=tp[tp.length-1], td=week.find(function(w){ return w.iso===d.today; }), tm=function(ts){ return _epHm(_hhmmSydney(ts)); };
  const now=last&&last.action==='in'?['ok','Clocked in '+tm(last.ts)]:last?['','Clocked out '+tm(last.ts)]:td.leave?['warn','On leave']:!td.start?['','Not rostered']:d.now<td.start?['','Starts '+_epHm(td.start)]:d.now>td.end?['bad','Did not clock in']:['bad','Not clocked in, due '+_epHm(td.start)];
  return {att:att,week:week,hours:hours,now:now,next:d.leave.find(function(l){ return l.from>d.today; })||null,onLeave:away(d.today)||null};
}
function _epStart(s){
  if(EPW.id===s.id&&Date.now()-EPW.at<60e3&&EPW.p) return;
  Object.assign(EPW,{id:s.id,at:Date.now(),d:null,y:null});
  const me=EPW.at, mine=function(){ return EPW.id===s.id&&EPW.at===me; };
  EPW.p=_epRead(s).then(function(d){ if(mine()) EPW.d=d; },function(e){ console.warn('[profile]',e); if(mine()) EPW.d={bad:true}; }).then(function(){ if(mine()) _epFill(); });
  EPW.yp=!epYatraOn()?Promise.resolve():epYatraGet(_hrFull(s)).then(function(y){ if(mine()) EPW.y=y; },function(e){ console.warn('[profile yatra]',e); if(mine()) EPW.y={bad:true}; }).then(function(){ if(mine()) _epFill(); });
}
/* put the answers into the boxes that are already on the page */
function _epFill(){
  if(!_epStaff||_epStaff.id!==EPW.id) return;
  _epStatsPaint(); const b=document.getElementById('empProfBody');
  if(_epTab==='overview'&&b&&b.querySelector('.ep-ov')) epOverviewPaint(b);
}
function _epRenderStats(){ _epStart(_epStaff); _epStatsPaint(); }
const _epTot=function(y){ return Object.keys(y.kinds||{}).reduce(function(n,k){ return n+y.kinds[k][1]; },0); };
function _epStatsPaint(){
  const s=_epStaff, d=EPW.d&&!EPW.d.bad?EPW.d:null, y=EPW.y&&!EPW.y.bad?EPW.y:null, bad=EPW.d&&EPW.d.bad, wait=bad?'Could not be loaded':'\u00a0', max=Number(s.maxHours)||0, tl={full:'Full-time',part:'Part-time',casual:'Casual'};
  const T=function(l,v,sub,c,bar){ return '<div class="ep-stat"><span>'+l+'</span><b class="'+(c||'')+'">'+v+'</b><small>'+sub+'</small>'+(bar!=null?'<i class="ep-bar"><u class="'+(c||'')+'" style="width:'+bar+'%"></u></i>':'')+'</div>'; };
  const a=d&&d.att, over=d&&max&&d.hours>max, L=d&&(d.onLeave||d.next);
  document.getElementById('empProfStats').innerHTML=
    T('This week',d?_hrH(d.hours):EP_NONE,d?(max?'of '+max+'h'+(over?', '+_hrH(d.hours-max)+' over':''):'rostered'):wait,over?'bad':'',d&&max?Math.min(100,Math.round(d.hours/max*100)):0)+
    T('On time, last 30 days',a?(a.worked?(a.worked-a.late.length)+' of '+a.worked:'No shifts'):EP_NONE,a?a.late.length+' late, '+a.missed.length+' missed':wait,a&&a.missed.length?'bad':a&&a.late.length?'warn':'')+
    T(d&&d.onLeave?'On leave until':'Next leave',d?(L?_hrDay(d.onLeave?L.to:L.from,{day:'numeric',month:'short'}):'None'):EP_NONE,d?(L?_hrE(L.type||'Leave'):'Nothing booked'):wait)+
    (epYatraOn()?T('Yatra, last 30 days',y&&y.found?_epTot(y)+' done':EP_NONE,y?(y.due?y.due+' to follow up now':'Nothing waiting'):EPW.y?'Could not be loaded':'\u00a0',''):T('Type',tl[s.type]||'Not set',max?'up to '+max+'h a week':'\u00a0'));
  const n=document.getElementById('epNow'); if(n) n.innerHTML='<span>Today</span><b class="'+(d?d.now[0]:'')+'">'+(d?d.now[1]:'\u00a0')+'</b>';
}

/* ---------- Overview ---------- */
const _epKv=function(k,v,c){ return '<div class="ep-kv"><span>'+k+'</span><b class="'+(c||'')+'" title="'+v+'">'+v+'</b></div>'; };
const _epCard=function(t,rows,go,label){ return '<section class="ep-card"><h3>'+t+'</h3>'+rows+(go?'<button type="button" class="ep-go" onclick="_epSwitch(\''+go+'\')">'+label+' ›</button>':'')+'</section>'; };
function epOverview(b){ epOverviewPaint(b); if(_epPayOn()) _epPayPaint(); }
const _epPayOn=function(){ return typeof _canPayroll==='function'&&_canPayroll(); };
function epOverviewPaint(b){
  const s=_epStaff, d=EPW.d&&!EPW.d.bad?EPW.d:null, y=EPW.y&&!EPW.y.bad?EPW.y:null, t=_todayIsoSydney(), a=d&&d.att, N=EP_NONE, tl={full:'Full-time',part:'Part-time',casual:'Casual'}, pay=document.getElementById('epOvPay');
  const mon=_hrAdd(t,-((_hrDate(t).getDay()+6)%7)), W=d?d.week:[0,1,2,3,4,5,6].map(function(i){ return {iso:_hrAdd(mon,i),wait:true}; });
  const k=_normName(_hrFull(s)), f=hrFileOn()&&HRF.files[k]||{}, x=hrFileOn()&&HRF.exp[k]||{}, ex=Object.keys(x).sort(function(p,q){ return x[p].expires_on<x[q].expires_on?-1:1; })[0], ei=ex&&hrExp(x[ex].expires_on), kd=function(z){ return (HR_KINDS.find(function(h){ return h[0]===z; })||[z,z])[1]; };
  const flag=function(n,c){ return a?[String(n),n?c:'']:[N,'']; }, m=a?a.missed.length:0, on=function(n){ return y&&y.kinds[n]?y.kinds[n][1]:0; };
  const html='<div class="ep-ov"><section class="ep-card ep-wk"><h3>This week</h3><div class="ep-days">'+W.map(function(w){ return '<div class="'+(w.iso===t?'now':'')+(w.leave?' lv':'')+'"><span>'+_hrDay(w.iso,{weekday:'short',day:'numeric'})+'</span><b>'+(w.wait?'\u00a0':w.leave?'Leave':w.start?_epHm(w.start):'Off')+'</b><small>'+(w.wait||w.leave||!w.start?'\u00a0':'to '+_epHm(w.end))+'</small></div>'; }).join('')+'</div></section>'+
    _epCard('Job',_epKv('Team',_hrE(s.team||'No team'))+_epKv('Type',tl[s.type]||'Not set')+_epKv('Most hours a week',(Number(s.maxHours)||0)+'h')+_epKv('Role',s.isHubAdmin?'Admin':s.isTeamLead?'Team Lead':'Team Member')+(_hrAdmin()?_epKv('Birthday',/^\d{4}-\d{2}-\d{2}/.test(s.birthday||'')?_hrDay(s.birthday.slice(0,10),{day:'numeric',month:'long'}):N):''),_hrAdmin()?'details':'','Edit')+
    _epCard('Attendance, last 30 days',_epKv('Shifts worked',a?a.worked+' of '+a.shifts:N)+_epKv('Late',a?a.late.length+(a.lateMin?' ('+hrMin(a.lateMin)+')':''):N,a&&a.late.length?'warn':'')+_epKv('Missed',flag(m,'bad')[0],flag(m,'bad')[1])+_epKv('Forgot to clock out',flag(a?a.forgot.length:0,'warn')[0],flag(a?a.forgot.length:0,'warn')[1])+_epKv('Worked and rostered',a?_hrH(a.workH)+' and '+_hrH(a.rostH):N),'punctuality','See each day')+
    (epYatraOn()?_epCard('Yatra, last 30 days',_epKv('To follow up now',y?String(y.due||0):N,y&&y.due?'warn':'')+_epKv('Follow-ups done',y?on('followups'):N)+_epKv('Emails sent',y?on('emails'):N)+_epKv('Students added',y?on('students'):N)+_epKv('Last active',y?_epAgo(y.last_at):N),'yatra','See their Yatra work'):'')+
    (hrFileOn()?_epCard('HR file',_epKv('Started',f.start_date?_hrDmy(f.start_date):'Missing',f.start_date?'':'dim')+_epKv('Position',_hrE(f.position||'Missing'),f.position?'':'dim')+_epKv('Phone',_hrE(f.phone||'Missing'),f.phone?'':'dim')+_epKv('Emergency contact',f.emergency_name&&f.emergency_phone?'On file':'Missing',f.emergency_name&&f.emergency_phone?'':'dim')+_epKv('Next to run out',ex?kd(ex)+', '+_hrDmy(x[ex].expires_on):'No dates yet',ex?ei.c:'dim'),'hrfile','Open HR file'):'')+
    (_epPayOn()?'<section class="ep-card" id="epOvPay"><h3>Payroll, this week</h3>'+_epKv('Rate',N)+_epKv('Standard',N)+_epKv('Premium',N)+_epKv('Total',N)+'</section>':'')+'</div>';
  b.innerHTML=html; const p2=document.getElementById('epOvPay'); if(p2&&pay&&pay.dataset.id===String(s.id)) p2.replaceWith(pay);
}
async function _epPayPaint(){
  const s=_epStaff, n=_epSeq, M=function(v){ return '$'+v.toFixed(2); }; let rows=null;
  try{ rows=await _epGet('payroll_rates?staff_name=eq.'+encodeURIComponent(_hrFull(s))+'&select=structure,std_rate,prem_rate,pay_cap&limit=1'); await EPW.p; }catch(e){}
  const box=document.getElementById('epOvPay'), d=EPW.d; if(!_epAlive(n)||!box) return;
  const r=rows&&rows[0]; let h;
  if(!rows||!d||d.bad) h=_epKv('Rate','Could not be loaded','dim'); else if(!r) h=_epKv('Rate','Not set','dim');
  else{ const flat=r.structure==='flat', std=Number(r.std_rate||0), prem=Number(r.prem_rate||0), cap=Number(r.pay_cap||0), a=flat?d.hours:Math.min(d.hours,cap), c=d.hours-a;
    h=_epKv('Rate',M(std)+(flat?'/h flat':'/h, then '+M(prem)+'/h'))+_epKv('Standard',_hrH(a)+' · '+M(a*std))+_epKv('Premium',c>0?_hrH(c)+' · '+M(c*prem):'None')+_epKv('Total',M(a*std+c*prem)); }
  box.dataset.id=s.id; box.innerHTML='<h3>Payroll, this week</h3>'+h;
}
function _epAgo(ts){
  if(!ts) return 'Not in 30 days'; const iso=_hrIso(_tzWall(ts)), n=_hrDays(iso,_todayIsoSydney()), at=_epHm(_hhmmSydney(ts));
  return n<=0?'Today, '+at:n===1?'Yesterday, '+at:_hrDay(iso);
}

/* ---------- Yatra ---------- */
const EPY_KINDS=[['followups','Follow-ups done'],['emails','Emails sent to students'],['calls','Calls logged'],['students','Students added'],['enrolments','Enrolments added'],['documents','Documents ticked'],['payments','Payments recorded'],['bookings','Class bookings made']];
async function epYatraTab(){
  const s=_epStaff, n=_epSeq; _epStart(s); await EPW.yp; if(!_epAlive(n)) return; const y=EPW.y;
  if(!y||y.bad){ EPW.at=0; _epPut('<div class="hr-empty" role="alert"><b>Their Yatra work could not be loaded</b><button type="button" class="btn btn-ghost" onclick="_epRenderBody()">Try again</button></div>'); return; }
  if(!y.found){ _epPut(_epEmpty('This person is not on the staff list in Yatra.')); return; }
  _epPut(epYatraHtml(y));
}
function epYatraHtml(y){
  const t=y.today, days=[]; for(let i=29;i>=0;i--){ const iso=_hrAdd(t,-i); days.push([iso,y.days[iso]||0]); }
  const top=Math.max.apply(null,days.map(function(d){ return d[1]; }).concat(1)), tot=_epTot(y), T=function(l,v,sub,c){ return '<div class="ep-stat"><span>'+l+'</span><b class="'+(c||'')+'">'+v+'</b><small>'+sub+'</small></div>'; }, late=y.oldest?_hrDays(y.oldest,t):0, ago=_epAgo(y.last_at).split(/, (?=\d+:)/);
  return '<div class="ep-y"><div class="ep-stats">'+
    T('To follow up now',y.due,y.due?(late>0?'Oldest is '+late+(late===1?' day':' days')+' late':'Due today'):'Nothing waiting',late>7?'bad':y.due?'warn':'')+T('Follow-ups coming up',y.later,'Not due yet')+T('Open tasks',y.tasks,'On the Tasks page')+T('Last active',ago[0],(ago[1]?ago[1]+', ':'')+(y.admin?'Yatra admin':y.access?'can open Yatra':'no Yatra access'))+'</div>'+
    '<section class="ep-card"><h3>Work done each day, last 30 days</h3>'+(tot?'<div class="ep-bars" role="img" aria-label="'+tot+' things done in the last 30 days. The busiest day had '+top+'.">'+days.map(function(d){ return '<i title="'+_hrDay(d[0])+': '+d[1]+'"><u style="height:'+(d[1]?Math.max(4,Math.round(d[1]/top*100)):0)+'%"></u></i>'; }).join('')+'</div><div class="ep-axis"><span>'+_hrDay(days[0][0])+'</span><span>Busiest day: '+top+'</span><span>Today</span></div>':'<p class="hr-dim">Nothing recorded in Yatra in the last 30 days.</p>')+'</section>'+
    '<div class="ep-list">'+_epHead([['What they did','2fr'],['Last 7 days'],['Last 30 days']])+EPY_KINDS.map(function(k){ const v=y.kinds[k[0]]||[0,0], z=function(n){ return n?'<b>'+n+'</b>':'<span class="hr-dim">0</span>'; }; return _epRow([{v:k[1],w:'2fr'},{v:z(v[0])},{v:z(v[1])}]); }).join('')+'</div>'+
    '<p class="hr-dim ep-note">Only work saved under their own name is counted, not imports or automatic steps. Low numbers can mean leave, or work that is not done in Yatra. Only hub admins can see this.</p></div>';
}
