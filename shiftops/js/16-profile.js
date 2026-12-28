// ── Employee profile: the side panel, Overview and Yatra (rebuilt 28 Dec 2026) ──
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
    try{ await epYatraGet(me); EPY.on=true; if(_epStaff){ _epRenderTabs(); EPW.at=0; _epRenderStats(); _epFill(); } return true;   /* the profile was opened before the answer came: read their Yatra numbers now */ }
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
  /* every day of the last 30 and of this week: the rostered hours, and from the first clock-in to the last clock-out. Minutes after midnight, for the bars */
  const mm=function(t){ const p=t.split(':'); return +p[0]*60+(+p[1]); }, late={}, miss={}, fg={}; att.late.forEach(function(x){ late[x.d]=x.m; }); att.missed.forEach(function(x){ miss[x.d]=1; }); att.forgot.forEach(function(x){ fg[x.d]=1; });
  const by={}; d.shifts.forEach(function(x){ if(x.status!=='open') (by[x.shift_date]=by[x.shift_date]||{s:[],p:[]}).s.push(x); }); d.punches.forEach(function(x){ const iso=_hrIso(_tzWall(x.ts)); (by[iso]=by[iso]||{s:[],p:[]}).p.push(x); });
  const days={}, end=_hrAdd(d.mon,6); for(let iso=d.from<d.mon?d.from:d.mon; iso<=end; iso=_hrAdd(iso,1)){
    const b=by[iso]||{s:[],p:[]}, l=away(iso), st=b.s.map(function(x){ return mm(hm(x.start_time)); }), en=b.s.map(function(x){ return mm(hm(x.end_time)); }), ins=b.p.filter(function(x){ return x.action==='in'; }), outs=b.p.filter(function(x){ return x.action==='out'; }), z=b.p[b.p.length-1], T=function(x){ return mm(_hhmmSydney(x.ts)); };
    const o={iso:iso,leave:l?l.type||'Leave':'',rs:st.length?Math.min.apply(null,st):null,re:en.length?Math.max.apply(null,en):null,i:ins.length?T(ins[0]):null,o:outs.length?T(outs[outs.length-1]):null,late:late[iso]||0,miss:!!miss[iso],forgot:!!fg[iso]};
    if(o.rs!=null&&o.re<=o.rs) o.re=1440; if(iso===d.today&&z&&z.action==='in'){ o.o=mm(d.now); o.on=true; } if(o.i!=null&&(o.o==null||o.o<o.i)) o.o=null; days[iso]=o; }
  const now=last&&last.action==='in'?['ok','Clocked in '+tm(last.ts)]:last?['','Clocked out '+tm(last.ts)]:td.leave?['warn','On leave']:!td.start?['','Not rostered']:d.now<td.start?['','Starts '+_epHm(td.start)]:d.now>td.end?['bad','Did not clock in']:['bad','Not clocked in, due '+_epHm(td.start)];
  return {att:att,days:days,today:d.today,from:d.from,nowMin:mm(d.now),week:week,hours:hours,now:now,next:d.leave.find(function(l){ return l.from>d.today; })||null,onLeave:away(d.today)||null};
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
  _epSidePaint(); _epCounts(); const b=document.getElementById('empProfBody');
  if(_epTab==='overview'&&b&&b.querySelector('.ep-ov')) epOverviewPaint(b);
}
function _epRenderStats(){ _epStart(_epStaff); _epSidePaint(); _epCounts(); }
const _epTot=function(y){ return Object.keys(y.kinds||{}).reduce(function(n,k){ return n+y.kinds[k][1]; },0); };
const EP_TYPE={full:'Full-time',part:'Part-time',casual:'Casual'};
const _epD=function(){ return EPW.d&&!EPW.d.bad&&EPW.id===(_epStaff||{}).id?EPW.d:null; }, _epY=function(){ return EPW.y&&!EPW.y.bad&&EPW.y.found&&EPW.id===(_epStaff||{}).id?EPW.y:null; };
const _epHr=function(s){ const k=_normName(_hrFull(s)); return {f:hrFileOn()&&HRF.files[k]||{}, x:hrFileOn()&&HRF.exp[k]||{}}; };

/* ---------- the side panel ---------- */
function _epSidePaint(){
  const s=_epStaff, d=_epD(), N=EP_NONE, h=_epHr(s).f, adm=_hrAdmin(), L=d&&(d.onLeave||d.next), n=document.getElementById('epNow'), F=document.getElementById('empProfFacts');
  if(n){ n.className='ep-now '+(d?d.now[0]:''); n.textContent=d?d.now[1]:EPW.d&&EPW.d.bad?'Today could not be loaded':'\u00a0'; }
  if(!F) return; const R=function(k,v,t){ return '<div><dt>'+k+'</dt><dd'+(t?' title="'+t+'"':'')+'>'+v+'</dd></div>'; }, e=_hrE(s.email||'');
  F.innerHTML=R('Type',EP_TYPE[s.type]||'Not set')+R('Hours limit',Number(s.maxHours)?Number(s.maxHours)+'h a week':'None')+R(d&&d.onLeave?'On leave until':'Next leave',d?(L?_hrDay(d.onLeave?L.to:L.from,{day:'numeric',month:'short'}):'None booked'):N)+
    R('Email',s.email?'<a href="mailto:'+e+'">'+e+'</a>':'Not set',e)+(hrFileOn()?R('Phone',h.phone?'<a href="tel:'+_hrE(String(h.phone).replace(/[^\d+]/g,''))+'">'+_hrE(h.phone)+'</a>':'Not set')+R('Started',h.start_date?_hrDmy(h.start_date):'Not set'):'')+
    (adm?R('Birthday',/^\d{4}-\d{2}-\d{2}/.test(s.birthday||'')?_hrDay(s.birthday.slice(0,10),{day:'numeric',month:'long'}):'Not set'):'');
}
/* the small numbers beside the tabs: only things that need a look */
function _epCounts(){
  if(!_epStaff) return; const d=_epD(), y=_epY(), put=function(t,n,c,say){ const i=document.getElementById('epn_'+t); if(i){ i.className=c; i.textContent=n||''; i.title=n?say:''; } };
  put('punctuality',d?d.att.late.length+d.att.missed.length:0,d&&d.att.missed.length?'bad':'warn','Late or missed in the last 30 days'); put('yatra',y?y.due:0,'warn','To follow up now');
}

/* ---------- Overview ---------- */
const _epKv=function(k,v,c){ return '<div class="ep-kv"><span>'+k+'</span><b class="'+(c||'')+'" title="'+v+'">'+v+'</b></div>'; };
const _epCard=function(t,rows,go,label){ return '<section class="ep-card"><h4>'+t+'</h4>'+rows+(go?'<button type="button" class="ep-go" onclick="_epSwitch(\''+go+'\')">'+label+'</button>':'')+'</section>'; };
function epOverview(b){ epOverviewPaint(b); if(_epPayOn()) _epPayPaint(); }
const _epPayOn=function(){ return typeof _canPayroll==='function'&&_canPayroll(); };
const _epMin=function(m){ return _epHm(String(Math.floor(m/60)%24).padStart(2,'0')+':'+String(m%60).padStart(2,'0')); };
/* the bars run from 7 am to 9 pm; anything outside stops at the edge */
const EP_T0=420, EP_T1=1260, _epPct=function(m){ return Math.round(Math.max(0,Math.min(1,(m-EP_T0)/(EP_T1-EP_T0)))*1000)/10; };
function _epBar(a,b,c,up){ const x=_epPct(a), w=Math.max(1.5,_epPct(b)-x); return '<i class="'+c+'" style="'+(up?'top:'+x+'%;height:':'left:'+x+'%;width:')+w+'%"></i>'; }
/* one day in words, for the tooltip and for screen readers */
function epDayText(o){
  const p=[]; if(o.leave) p.push('On leave ('+o.leave+')'); if(o.rs!=null&&!o.leave) p.push('rostered '+_epMin(o.rs)+' to '+_epMin(o.re)); if(o.i!=null) p.push('in '+_epMin(o.i)+(o.on?', still in':o.forgot?', forgot to clock out':o.o!=null?', out '+_epMin(o.o):''));
  if(o.late) p.push(hrMin(o.late)+' late'); if(o.miss) p.push('missed'); if(!p.length) p.push('off'); return _hrDay(o.iso)+': '+p.join(', ');
}
function epWeekHtml(s,d,t){
  const mon=_hrAdd(t,-((_hrDate(t).getDay()+6)%7)), max=Number(s.maxHours)||0, over=d&&max&&d.hours>max, tick=[8,12,16,20].map(function(h){ return '<span style="left:'+_epPct(h*60)+'%">'+(h>12?h-12:h)+(h<12?' am':' pm')+'</span>'; }).join('');
  const rows=[0,1,2,3,4,5,6].map(function(i){ const iso=_hrAdd(mon,i), o=d&&d.days[iso], w=o&&(o.leave?'Leave':o.rs!=null?_epMin(o.rs)+' to '+_epMin(o.re):o.i!=null?'Not rostered':'Off');
    return '<div class="ep-tr'+(iso===t?' now':'')+(iso>t?' next':'')+'"'+(o?' title="'+_hrE(epDayText(o))+'"':'')+'><span>'+_hrDay(iso,{weekday:'short',day:'numeric'})+'</span><div class="ep-line">'+(!o?'':(o.leave?'<i class="lv" style="left:0;width:100%"></i>':(o.rs!=null?_epBar(o.rs,o.re,o.miss?'plan miss':'plan'):''))+(o.i!=null?_epBar(o.i,o.o!=null?o.o:Math.max(o.i+20,o.re||0),'done'+(o.late?' late':'')+(o.o==null?' open':'')):'')+(iso===t?'<u style="left:'+_epPct(d.nowMin)+'%"></u>':''))+'</div><b class="'+(o&&(o.leave||o.rs==null)?'dim':'')+'">'+(w||'\u00a0')+'</b></div>'; }).join('');
  return '<section class="ep-card ep-wk"><div class="ep-ch"><h4>This week</h4><p>'+(d?'<b class="'+(over?'bad':'')+'">'+_hrH(d.hours)+'</b> rostered'+(over?', '+_hrH(d.hours-max)+' over the '+max+'h limit':max?' of '+max+'h':''):EPW.d&&EPW.d.bad?'Could not be loaded':'\u00a0')+'</p><div class="ep-key"><span class="plan">Rostered</span><span class="done">Clocked in</span></div></div><div class="ep-tick"><div>'+tick+'</div></div>'+rows+'</section>';
}
function epMonthHtml(d,t){
  const a=d&&d.att, cols=[]; for(let i=30;i>=1;i--){ const iso=_hrAdd(t,-i), o=d&&d.days[iso]; cols.push('<div class="'+(_hrDate(iso).getDay()===0?'sun':'')+'"'+(o?' title="'+_hrE(epDayText(o))+'"':'')+'>'+(!o?'':(o.leave?'<i class="lv" style="top:0;height:100%"></i>':o.rs!=null?_epBar(o.rs,o.re,o.miss?'plan miss':'plan',1):'')+(o.i!=null?_epBar(o.i,o.o!=null?o.o:Math.max(o.i+20,o.re||0),'done'+(o.late?' late':'')+(o.o==null||o.forgot?' open':''),1):''))+'</div>'); }
  const F=function(v,l,c){ return '<div><b class="'+(c||'')+'">'+v+'</b><span>'+l+'</span></div>'; }, N=EP_NONE;
  return '<section class="ep-card ep-mo"><div class="ep-ch"><h4>Last 30 days</h4><p>'+(a?_hrH(a.workH)+' worked, '+_hrH(a.rostH)+' rostered':'\u00a0')+'</p></div><div class="ep-cols" role="img" aria-label="'+(a?'Worked '+a.worked+' of '+a.shifts+' shifts, late '+a.late.length+', missed '+a.missed.length:'Loading')+'">'+cols.join('')+'</div><div class="ep-axis"><span>'+_hrDay(_hrAdd(t,-30),{day:'numeric',month:'short'})+'</span><span>Yesterday</span></div>'+
    '<div class="ep-figs">'+F(a?a.worked+' of '+a.shifts:N,'shifts worked')+F(a?a.late.length:N,a&&a.lateMin?'late, '+hrMin(a.lateMin)+' in all':'late',a&&a.late.length?'warn':'')+F(a?a.missed.length:N,'missed',a&&a.missed.length?'bad':'')+F(a?a.forgot.length:N,'forgot to clock out',a&&a.forgot.length?'warn':'')+'</div><button type="button" class="ep-go" onclick="_epSwitch(\'punctuality\')">See each day</button></section>';
}
/* what a manager should look at, worst first. Each one opens the page where it can be sorted out */
function epLook(s,d,y,av){
  const L=[], put=function(c,t,sub,go){ L.push([c,t,sub,go]); }, pl=function(n,a,b){ return n+' '+(n===1?a:b); }, max=Number(s.maxHours)||0, days=function(l){ return l.slice(-3).map(function(x){ return _hrDay(x.d,{day:'numeric',month:'short'}); }).join(', ')+(l.length>3?' and earlier':''); };
  if(d){ if(d.now[0]==='bad') put('bad',d.now[1],'Today','clockins');
    if(d.att.missed.length) put('bad','Missed '+pl(d.att.missed.length,'shift','shifts'),days(d.att.missed),'punctuality');
    if(max&&d.hours>max) put('bad',_hrH(d.hours-max)+' over their weekly limit',_hrH(d.hours)+' rostered this week, limit '+max+'h','');
    if(d.att.late.length>2) put('warn','Late '+d.att.late.length+' times in 30 days',days(d.att.late),'punctuality');
    if(d.att.forgot.length) put('warn','Forgot to clock out '+(d.att.forgot.length===1?'once':d.att.forgot.length+' times'),days(d.att.forgot),'punctuality'); }
  if(y&&y.due){ const n=y.oldest?_hrDays(y.oldest,y.today):0; put(n>7?'bad':'warn',pl(y.due,'Yatra follow-up','Yatra follow-ups')+' waiting',n>0?'Oldest is '+pl(n,'day','days')+' late':'Due today','yatra'); }
  if(hrFileOn()){ const h=_epHr(s); Object.keys(h.x).forEach(function(k){ const i=hrExp(h.x[k].expires_on), nm=(HR_KINDS.find(function(z){ return z[0]===k; })||[k,k])[1]; if(i.c) put(i.c,nm+(i.n<0?' has expired':' runs out soon'),_hrDmy(h.x[k].expires_on),'hrfile'); });
    const gone=[['start_date','start date'],['phone','phone'],['emergency_phone','emergency contact']].filter(function(z){ return !h.f[z[0]]; }).map(function(z){ return z[1]; }); if(gone.length) put('','HR file is not finished','Missing: '+gone.join(', '),'hrfile'); }
  if(!av) put('','No availability set','They cannot be rostered automatically','availability'); if(!s.email) put('','No email address','They will not get emails from Nexus','details');
  const o={bad:0,warn:1}; return L.map(function(x,i){ return [x,i]; }).sort(function(p,q){ return (p[0][0] in o?o[p[0][0]]:2)-(q[0][0] in o?o[q[0][0]]:2)||p[1]-q[1]; }).map(function(x){ return x[0]; });
}
function epLookHtml(s,d,y){
  const wait=!EPW.d||(epYatraOn()&&!EPW.y); let av=true; try{ av=Object.keys(_epAvWeek(s.id)).length>0; }catch(e){}
  const L=wait?[]:epLook(s,d,y,av), top=L.slice(0,5), row=function(x){ const a='<i class="'+x[0]+'"></i><span><b>'+_hrE(x[1])+'</b><small>'+_hrE(x[2])+'</small></span>'; return x[3]?'<li><button type="button" onclick="_epSwitch(\''+x[3]+'\')">'+a+'</button></li>':'<li><div>'+a+'</div></li>'; };
  return '<section class="ep-card ep-look"><h4>Needs a look</h4>'+(wait?'':EPW.d.bad?'<p class="hr-dim">The roster and clock-ins could not be loaded. Close this profile and open it again.</p>':!L.length?'<p class="hr-dim">Nothing. Their shifts, clock-ins and file are all in order.</p>':'<ul>'+top.map(row).join('')+'</ul>'+(L.length>5?'<p class="hr-dim">And '+(L.length-5)+' more.</p>':''))+'</section>';
}
function epOverviewPaint(b){
  const s=_epStaff, d=_epD(), y=_epY(), t=d?d.today:_todayIsoSydney(), N=EP_NONE, pay=document.getElementById('epOvPay'), on=function(n){ return y&&y.kinds[n]?y.kinds[n][1]:0; };
  const at=document.activeElement&&b.contains(document.activeElement)?document.activeElement.getAttribute('onclick'):'';
  b.innerHTML='<div class="ep-ov">'+epWeekHtml(s,d,t)+epMonthHtml(d,t)+epLookHtml(s,d,y)+
    (epYatraOn()?_epCard('Yatra, last 30 days',_epKv('Follow-ups done',y?on('followups'):N)+_epKv('Emails sent',y?on('emails'):N)+_epKv('Students added',y?on('students'):N)+_epKv('Last active',y?_epAgo(y.last_at):N),'yatra','See their Yatra work'):'')+
    (_epPayOn()?'<section class="ep-card" id="epOvPay"><h4>Pay, this week</h4>'+_epKv('Rate',N)+_epKv('Standard',N)+_epKv('Premium',N)+_epKv('Total',N)+'</section>':'')+'</div>';
  const p2=document.getElementById('epOvPay'); if(p2&&pay&&pay.dataset.id===String(s.id)) p2.replaceWith(pay);
  if(at){ const f=[...b.querySelectorAll('button')].find(function(x){ return x.getAttribute('onclick')===at; }); if(f) f.focus({preventScroll:true}); }
}
async function _epPayPaint(){
  const s=_epStaff, n=_epSeq, M=function(v){ return '$'+v.toFixed(2); }; let rows=null;
  try{ rows=await _epGet('payroll_rates?staff_name=eq.'+encodeURIComponent(_hrFull(s))+'&select=structure,std_rate,prem_rate,pay_cap&limit=1'); await EPW.p; }catch(e){}
  const box=document.getElementById('epOvPay'), d=EPW.d; if(!_epAlive(n)||!box) return;
  const r=rows&&rows[0]; let h;
  if(!rows||!d||d.bad) h=_epKv('Rate','Could not be loaded','dim'); else if(!r) h=_epKv('Rate','Not set','dim');
  else{ const flat=r.structure==='flat', std=Number(r.std_rate||0), prem=Number(r.prem_rate||0), cap=Number(r.pay_cap||0), a=flat?d.hours:Math.min(d.hours,cap), c=d.hours-a;
    h=_epKv('Rate',M(std)+(flat?'/h flat':'/h, then '+M(prem)+'/h'))+_epKv('Standard',_hrH(a)+' · '+M(a*std))+_epKv('Premium',c>0?_hrH(c)+' · '+M(c*prem):'None')+_epKv('Total',M(a*std+c*prem)); }
  box.dataset.id=s.id; box.innerHTML='<h4>Pay, this week</h4>'+h;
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
    '<section class="ep-card"><h4>Work done each day, last 30 days</h4>'+(tot?'<div class="ep-bars" role="img" aria-label="'+tot+' things done in the last 30 days. The busiest day had '+top+'.">'+days.map(function(d){ return '<i title="'+_hrDay(d[0])+': '+d[1]+'"><u style="height:'+(d[1]?Math.max(4,Math.round(d[1]/top*100)):0)+'%"></u></i>'; }).join('')+'</div><div class="ep-axis"><span>'+_hrDay(days[0][0])+'</span><span>Busiest day: '+top+'</span><span>Today</span></div>':'<p class="hr-dim">Nothing recorded in Yatra in the last 30 days.</p>')+'</section>'+
    '<div class="ep-list">'+_epHead([['What they did','2fr'],['Last 7 days'],['Last 30 days']])+EPY_KINDS.map(function(k){ const v=y.kinds[k[0]]||[0,0], z=function(n){ return n?'<b>'+n+'</b>':'<span class="hr-dim">0</span>'; }; return _epRow([{v:k[1],w:'2fr'},{v:z(v[0])},{v:z(v[1])}]); }).join('')+'</div>'+
    '<p class="hr-dim ep-note">Only work saved under their own name is counted, not imports or automatic steps. Low numbers can mean leave, or work that is not done in Yatra. Only hub admins can see this.</p></div>';
}
