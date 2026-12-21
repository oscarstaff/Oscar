/* Short-notice leave: a request that starts today, tomorrow or the day after is pushed to the hub admins and to the
   applicant's team leads at the moment it is submitted, because nobody opens ShiftOps on a Sunday. Only people with push
   turned on get it, so the Home list below also flags it for them. */
function _nxDayKey(add){
  const t = (typeof _tzKey==='function') ? _tzKey(Date.now()) : new Date().toISOString().slice(0,10);
  if(!add) return t;
  const d = new Date(Date.parse(t+'T00:00:00Z') + add*864e5); return d.toISOString().slice(0,10);
}
function _nxSoonWord(from){
  const t = _nxDayKey(0);
  if(from <= t) return from < t ? 'already started' : 'starts today';
  return from === _nxDayKey(1) ? 'starts tomorrow' : 'starts in 2 days';
}
async function notifyShortNoticeLeave(from,to,reason){
  if(!from || from > _nxDayKey(2)) return;
  const res = await Promise.all([
    sbGet('staff_settings','?or=(is_hub_admin.eq.true,is_shift_admin.eq.true)&select=name,is_hub_admin,is_shift_admin'),
    sbGet('staff_credentials','?select=staff_name,team&limit=600')
  ]);
  const teamOf = {}; (res[1]||[]).forEach(function(r){ teamOf[r.staff_name] = r.team; });
  const myK = (typeof _teamKey==='function') ? _teamKey(teamOf[me]||myTeam) : (teamOf[me]||myTeam||'');
  const who = {};
  (res[0]||[]).forEach(function(r){
    if(!r.name || r.name===me) return;
    if(r.is_hub_admin===true) who[r.name] = 1;
    else if(r.is_shift_admin===true && myK && ((typeof _teamKey==='function') ? _teamKey(teamOf[r.name]) : teamOf[r.name])===myK) who[r.name] = 1;
  });
  const backdated = from < _nxDayKey(0);
  const when = backdated ? 'backdated' : _nxSoonWord(from);
  const range = fmtF(from) + (to && to!==from ? ' to ' + fmtF(to) : '');
  Object.keys(who).forEach(function(n){
    try{ sendPushTo(n, backdated ? 'Backdated leave request' : 'Short-notice leave request', me+' · '+range+' · '+when+(reason?' · '+reason:''), {url:'./', tag:'leave-soon-'+me+'-'+from}); }catch(e){}
  });
}

async function loadHomeAttention(){
  const wrap = document.getElementById('homeAttention');
  if(!wrap) return;
  const items = [];
  try{
    try{
      const av = await sbGet('staff_availability','?staff_name=eq.'+encodeURIComponent(me)+'&limit=1');
      if(av && av.length){
        const row = av[0];
        if(!row.is_ongoing && row.valid_until){
          const today = new Date(); today.setHours(0,0,0,0);
          const until = new Date(row.valid_until+'T00:00:00');
          if(!isNaN(until.getTime()) && until < today){
            items.push({
              color:'#dc2626', icon:'alert',
              title:'Your availability has expired',
              sub:'Expired '+fmtF(row.valid_until)+' · tap to update it',
              action: function(){
                goTo('availability');
                setTimeout(function(){
                  if(typeof showAvailForm==='function') showAvailForm();
                }, 120);
              }
            });
          }
        }
      }
    }catch(e){}

    try{
      const [quizzes, results, access] = await Promise.all([
        sbGet('custom_quizzes','?select=id,status&order=created_at.desc'),
        sbGet('custom_quiz_results','?staff_name=eq.'+encodeURIComponent(me)+'&select=quiz_id,passed'),
        sbGet('quiz_access','?staff_name=eq.'+encodeURIComponent(me)+'&select=quiz_id')
      ]);
      const passedIds = new Set((results||[]).filter(r=>r.passed).map(r=>r.quiz_id));
      const mine = new Set((access||[]).map(a=>a.quiz_id));
      const pending = (quizzes||[]).filter(function(q){
        return mine.has(q.id) && q.status!=='draft' && !passedIds.has(q.id);
      });
      if(pending.length){
        items.push({
          color:'#8b5cf6', icon:'quiz',
          title: pending.length===1 ? '1 training quiz to complete' : pending.length+' training quizzes to complete',
          sub: 'Quizzes are in Yatra. Tap to open it.',
          action: function(){ const c=document.getElementById('hubcard-nex'); if(c) c.click(); else showToast('Quizzes are in Yatra. Ask an admin to give you access to it.'); }
        });
      }
    }catch(e){}

    try{
      const lv = await sbGet('leave_submissions','?staff_name=eq.'+encodeURIComponent(me)+'&order=submitted_at.desc&limit=5');
      const decided = (lv||[]).filter(function(r){ return r.status==='approved' || r.status==='declined'; });
      const seen = JSON.parse(localStorage.getItem('nexus_seen_leave_'+me)||'[]');
      const fresh = decided.filter(function(r){ return !seen.includes(r.id); });
      if(fresh.length){
        const r = fresh[0];
        const ok = r.status==='approved';
        items.push({
          color: ok?'#22c55e':'#ef4444', icon: ok?'check':'cross',
          title: 'Leave '+(ok?'approved':'declined')+': '+fmtF(r.from_date)+(r.from_date!==r.to_date?(' – '+fmtF(r.to_date)):''),
          sub: 'Tap to view your leave',
          action: function(){
            const all = JSON.parse(localStorage.getItem('nexus_seen_leave_'+me)||'[]');
            fresh.forEach(function(f){ if(!all.includes(f.id)) all.push(f.id); });
            localStorage.setItem('nexus_seen_leave_'+me, JSON.stringify(all));
            goTo('schedule'); setTimeout(function(){ if(typeof showSchedTab==='function') showSchedTab('leave'); }, 100);
          }
        });
      }
    }catch(e){}


    if((typeof myIsAdmin!=='undefined' && myIsAdmin) || (typeof myIsShiftAdmin!=='undefined' && myIsShiftAdmin)){
      try{
        let soon = await sbGet('leave_submissions','?status=eq.pending&from_date=lte.'+_nxDayKey(2)+'&select=staff_name,from_date,to_date&order=from_date.asc&limit=50');
        soon = soon || [];
        if(soon.length && !(typeof myIsAdmin!=='undefined' && myIsAdmin)){
          const tc = await sbGet('staff_credentials','?select=staff_name,team&limit=600');
          const tm = {}; (tc||[]).forEach(function(r){ tm[r.staff_name] = r.team; });
          const k = function(t){ return (typeof _teamKey==='function') ? _teamKey(t) : String(t||'').toLowerCase(); };
          soon = soon.filter(function(r){ return k(tm[r.staff_name]) === k(myTeam); });
        }
        if(soon.length){
          items.unshift({
            color:'#dc2626', icon:'alert',
            title: soon.length===1 ? '1 leave request starts within 2 days and is not decided' : soon.length+' leave requests start within 2 days and are not decided',
            sub: soon.slice(0,3).map(function(r){ return r.staff_name+' ('+_nxSoonWord(r.from_date).replace('starts ','')+')'; }).join(', ')+(soon.length>3?' and '+(soon.length-3)+' more':''),
            action: function(){ if(typeof goTo==='function') goTo('hub'); }
          });
        }
      }catch(e){}
    }

    if(typeof myIsAdmin!=='undefined' && myIsAdmin){
      try{
        const pend = await sbGet('leave_submissions','?status=eq.pending&select=id&limit=50');
        if(pend && pend.length){
          items.push({
            color:'#3b82f6', icon:'inbox',
            title: pend.length===1 ? '1 leave request to review' : pend.length+' leave requests to review',
            sub: 'Manage in Oprs EMS',
            action: function(){ if(typeof goTo==='function') goTo('hub'); }
          });
        }
      }catch(e){}
    }
  }catch(e){}

  if(!items.length){ wrap.style.display='none'; return; }

  const iconSvg = {
    quiz:'<path d="M9 2a1 1 0 000 2h2a1 1 0 100-2H9z"/><path fill-rule="evenodd" d="M4 5a2 2 0 012-2 3 3 0 003 3h2a3 3 0 003-3 2 2 0 012 2v11a2 2 0 01-2 2H6a2 2 0 01-2-2V5zm3 4a1 1 0 000 2h.01a1 1 0 100-2H7zm3 0a1 1 0 000 2h3a1 1 0 100-2h-3z" clip-rule="evenodd"/>',
    check:'<path fill-rule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clip-rule="evenodd"/>',
    cross:'<path fill-rule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clip-rule="evenodd"/>',
    clock:'<path fill-rule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm1-12a1 1 0 10-2 0v4a1 1 0 00.293.707l2.828 2.829a1 1 0 101.415-1.415L11 9.586V6z" clip-rule="evenodd"/>',
    inbox:'<path d="M2 6a2 2 0 012-2h12a2 2 0 012 2v8a2 2 0 01-2 2H4a2 2 0 01-2-2V6zm2 0v8h12V6H4z"/>',
    alert:'<path fill-rule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clip-rule="evenodd"/>'
  };

  wrap.innerHTML = items.map(function(it, i){
    return '<div class="attn-row" data-i="'+i+'" style="display:flex;align-items:center;gap:12px;background:var(--ui-surface,#fff);border:1px solid var(--ui-line,#e2e8f0);border-left:3px solid '+it.color+';border-radius:12px;padding:12px 14px;margin-bottom:8px;cursor:pointer;">'+
      '<div style="width:32px;height:32px;border-radius:10px;background:'+it.color+'1a;display:flex;align-items:center;justify-content:center;flex-shrink:0;">'+
        '<svg width="17" height="17" viewBox="0 0 20 20" fill="'+it.color+'">'+(iconSvg[it.icon]||'')+'</svg>'+
      '</div>'+
      '<div style="flex:1;min-width:0;">'+
        '<div style="font-size:13.5px;font-weight:700;color:var(--ui-ink,#0f172a);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">'+esc(it.title)+'</div>'+
        '<div style="font-size:11.5px;color:var(--ui-ink-3,#64748b);margin-top:1px;">'+esc(it.sub)+'</div>'+
      '</div>'+
      '<svg width="16" height="16" viewBox="0 0 20 20" fill="#cbd5e1"><path fill-rule="evenodd" d="M7.293 14.707a1 1 0 010-1.414L10.586 10 7.293 6.707a1 1 0 011.414-1.414l4 4a1 1 0 010 1.414l-4 4a1 1 0 01-1.414 0z" clip-rule="evenodd"/></svg>'+
    '</div>';
  }).join('');
  Array.prototype.forEach.call(wrap.querySelectorAll('.attn-row'), function(row){
    row.onclick = function(){ const it = items[parseInt(row.dataset.i)]; if(it && it.action) it.action(); };
  });
  wrap.style.display = 'block';
}

const NEXUS_WHATS_NEW = [
];

function _whatsNewSeenKey(){
  try{ return 'nexus_whatsnew_seen_' + ((typeof me!=='undefined'&&me)?me:'anon'); }
  catch(e){ return 'nexus_whatsnew_seen_anon'; }
}
function _whatsNewLatestDate(){
  return NEXUS_WHATS_NEW.reduce(function(mx,e){ return e.date>mx?e.date:mx; }, '');
}
function _whatsNewUnseenCount(){
  let seen='';
  try{ seen = localStorage.getItem(_whatsNewSeenKey()) || ''; }catch(e){}
  return NEXUS_WHATS_NEW.filter(function(e){ return e.date > seen; }).length;
}

function loadWhatsNew(){
  const card = document.getElementById('homeWhatsNew');
  if(!card) return;
  if(!NEXUS_WHATS_NEW.length){ card.style.display='none'; return; }
  card.style.display = 'block';
  const unseen = _whatsNewUnseenCount();
  const badge = document.getElementById('whatsNewBadge');
  const sub   = document.getElementById('whatsNewSub');
  if(badge) badge.style.display = unseen>0 ? 'inline-block' : 'none';
  if(sub){
    const latest = NEXUS_WHATS_NEW.slice().sort(function(a,b){return b.date<a.date?-1:1;})[0];
    sub.textContent = unseen>0
      ? (unseen + ' new update' + (unseen>1?'s':''))
      : ('Latest: ' + (latest?latest.title:''));
  }
}

function _fmtWhatsNewDate(d){
  try{
    const dt = new Date(d+'T00:00:00');
    return dt.toLocaleDateString('en-AU',{day:'numeric',month:'short'});
  }catch(e){ return d; }
}

function renderWhatsNewBody(){
  const body = document.getElementById('whatsNewBody');
  if(!body) return;
  const tagColor = { 'New':'#16a34a', 'Fixed':'#3b82f6', 'Improved':'#7c3aed' };
  const rows = NEXUS_WHATS_NEW.slice().sort(function(a,b){ return b.date<a.date?-1:1; });
  body.innerHTML = rows.map(function(e){
    const c = tagColor[e.tag] || 'var(--accent,#3b82f6)';
    return '<div style="display:flex;gap:10px;padding:9px 0;border-bottom:1px solid var(--ui-line-soft,#f1f5f9);">'+
      '<div style="flex-shrink:0;width:52px;font-size:10px;color:var(--ui-ink-4,#94a3b8);font-weight:600;padding-top:2px;">'+_fmtWhatsNewDate(e.date)+'</div>'+
      '<div style="flex:1;min-width:0;">'+
        '<div style="display:flex;align-items:center;gap:7px;margin-bottom:2px;">'+
          '<span style="font-size:8.5px;font-weight:800;letter-spacing:.4px;color:#fff;background:'+c+';border-radius:6px;padding:1px 6px;text-transform:uppercase;">'+e.tag+'</span>'+
          '<span style="font-size:12.5px;font-weight:700;color:inherit;">'+e.title+'</span>'+
        '</div>'+
        '<div style="font-size:11.5px;color:var(--ui-ink-3,#64748b);line-height:1.45;">'+e.body+'</div>'+
      '</div>'+
    '</div>';
  }).join('');
  try{ localStorage.setItem(_whatsNewSeenKey(), _whatsNewLatestDate()); }catch(e){}
}

function toggleWhatsNew(){
  const body = document.getElementById('whatsNewBody');
  const chev = document.getElementById('whatsNewChevron');
  if(!body) return;
  const open = body.style.display !== 'none';
  if(open){
    body.style.display = 'none';
    if(chev) chev.style.transform = 'rotate(0deg)';
  }else{
    renderWhatsNewBody();
    body.style.display = 'block';
    if(chev) chev.style.transform = 'rotate(180deg)';
    loadWhatsNew();
  }
}




function renderTodayChip(){
  const el = document.getElementById('todayChipText');
  if(!el) return;
  el.textContent = new Date().toLocaleDateString('en-AU',{weekday:'long',day:'numeric',month:'long'});
}

async function loadHomeCalendar(){
  const list = document.getElementById('homeCalList');
  if(!list) return;
  try{
    /* Sydney today, not the UTC date: UTC is still yesterday until 11am Sydney time, which kept yesterday's event on the list. */
    const todayStr = _nxDayKey(0);
    const rows = await sbGet('calendar_events','?event_date=gte.'+todayStr+'&order=event_date.asc&limit=4');
    if(!rows.length){
      list.innerHTML = '<div style="padding:20px;text-align:center;color:var(--ui-ink-4,#94a3b8);font-size:12px;">No upcoming events.</div>';
      return;
    }
    const todayMs = Date.parse(todayStr+'T00:00:00Z');
    list.innerHTML = rows.map(function(ev){
      const dd = new Date(ev.event_date+'T00:00:00');
      const diff = Math.round((Date.parse(ev.event_date+'T00:00:00Z') - todayMs)/86400000);
      const when = diff===0?'Today':diff===1?'Tomorrow':dd.toLocaleDateString(undefined,{weekday:'short',day:'numeric',month:'short'});
      const dayNum = dd.getDate();
      const monShort = dd.toLocaleDateString(undefined,{month:'short'});
      const accent = diff===0?'var(--accent-text,#f59e0b)':diff===1?'var(--m-ink,#3b82f6)':'var(--m-ink-3,#64748b)';
      return '<div style="display:flex;align-items:center;gap:12px;padding:9px 2px;border-bottom:1px solid var(--m-border,#f8fafc);">'+
        '<div style="width:42px;height:42px;border-radius:10px;background:var(--ui-surface-2,#f8fafc);border:1px solid var(--ui-line-soft,#f1f5f9);display:flex;flex-direction:column;align-items:center;justify-content:center;flex-shrink:0;">'+
          '<div style="font-size:15px;font-weight:800;color:'+accent+';line-height:1;">'+dayNum+'</div>'+
          '<div style="font-size:9px;font-weight:700;color:var(--ui-ink-4,#94a3b8);text-transform:uppercase;letter-spacing:.04em;">'+monShort+'</div>'+
        '</div>'+
        '<div style="flex:1;min-width:0;">'+
          '<div style="font-size:13.5px;font-weight:600;color:var(--ui-ink,#0f172a);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">'+esc(ev.title||'')+'</div>'+
          '<div style="font-size:11px;font-weight:600;color:'+accent+';margin-top:1px;">'+when+'</div>'+
          (ev.description?'<div style="font-size:11px;color:var(--ui-ink-4,#94a3b8);margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">'+esc(ev.description)+'</div>':'')+
        '</div>'+
      '</div>';
    }).join('');
  }catch(e){
    list.innerHTML = '<div style="padding:18px;text-align:center;color:var(--ui-ink-4,#94a3b8);font-size:12px;">Could not load events.</div>';
  }
}

async function loadHomeData(){
  const statsEl=document.getElementById("homeStats"),sumEl=document.getElementById("homeAvailSummary");if(!statsEl)return;
  return;
  try{
    const [ar,lr]=await Promise.all([
      sbGet("staff_availability","?staff_name=eq."+encodeURIComponent(me)+"&limit=1"),
      sbGet("leave_submissions","?staff_name=eq."+encodeURIComponent(me)+"&status=eq.pending")
    ]);
    const avDays=ar.length?Object.values(ar[0].availability).filter(a=>a.type!=="no"&&a.type!=="unset").length:0;
    statsEl.innerHTML=
      '<div class="stat-box"><div class="stat-val green">'+avDays+'</div><div class="stat-label">Available Days</div></div>'+
      '<div class="stat-box"><div class="stat-val blue">'+lr.length+'</div><div class="stat-label">Pending Leave</div></div>';
    if(!ar.length){
      if(sumEl)sumEl.innerHTML='<div style="text-align:center;padding:20px 0"><div style="font-size:13px;font-weight:600;color:var(--ui-ink-2b,#475569);margin-bottom:6px">No availability set</div><div style="font-size:12px;color:var(--ui-ink-4,#94a3b8);margin-bottom:16px">Set your availability so your manager can plan the roster.</div><button onclick="goTo(\'availability\')" class="btn btn-green" style="padding:10px 20px;font-size:13px">Set Availability</button></div>';
      return;
    }
    const av=ar[0].availability;
    const period=ar[0].is_ongoing?"Ongoing":(ar[0].valid_from?"From "+fmtF(ar[0].valid_from)+(ar[0].valid_until?" - "+fmtF(ar[0].valid_until):""):"");
    if(sumEl)sumEl.innerHTML='<div style="font-size:11px;color:var(--ui-ink-4,#94a3b8);margin-bottom:10px;font-weight:500;">'+period+'</div>'+
    DAYS.map((day,i)=>{
      const a=av[i]||av[String(i)]||{type:"unset"};
      const lbl=a.type==="custom"?(a.start+" \u2013 "+a.end):a.type==="all"?"Available":a.type==="no"?"Unavailable":"Not Set";
      const cls=a.type==="no"?"asr-red":a.type==="custom"?"asr-blue":a.type==="all"?"asr-green":"asr-grey";
      return '<div class="avail-summary-row"><div><div class="asr-day">'+DS[i]+'</div><div class="asr-date">'+fmt(addD(weekStart,i))+'</div></div><div class="asr-status '+cls+'">'+lbl+'</div></div>';
    }).join("");
  }catch(e){if(sumEl)sumEl.innerHTML='<div style="padding:12px 0;font-size:12px;color:var(--ui-ink-4,#94a3b8)">Could not load data.</div>';}
}

const LEAVE_PROOF_MAX=5*1024*1024;
const LEAVE_PROOF_EXT={'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png'};
function onLeaveProofPick(){
  const inp=document.getElementById("leaveProof"), info=document.getElementById("leaveProofInfo");
  const f=inp&&inp.files&&inp.files[0];
  if(!f){ if(info) info.textContent=""; return; }
  if(!LEAVE_PROOF_EXT[f.type] || f.size>LEAVE_PROOF_MAX){
    inp.value="";
    if(info) info.textContent="";
    const err=document.getElementById("leaveErr");
    err.textContent="Proof must be a PDF, JPG or PNG under 5 MB.";
    err.classList.add("show");
    return;
  }
  document.getElementById("leaveErr").classList.remove("show");
  if(info) info.textContent="Attached: "+f.name;
}
// Proofs are saved to a private Google Drive folder through the Apps Script gateway.
// The gateway checks the signed-in user. Returns the Drive file id, which is stored in leave_submissions.proof_path.
function _leaveProofUrl(){
  return localStorage.getItem("oscars_sheet_url") || "https://script.google.com/macros/s/AKfycby0Bq97bCZAsmnruXFuJuCqXQE_kOxhYE2KFuJnVzLXtT5CV0Y12k5176dxZbdaYVGE/exec";
}
// Photos are shrunk before upload (longest side 1600px, JPEG). A phone photo is often 3-5 MB, which makes
// both the upload and every later view slow. PDFs and images that don't get smaller are sent unchanged.
async function compressLeaveProof(file){
  if(!/^image\/(jpeg|png)$/.test(file.type)) return file;
  try{
    const bmp=await createImageBitmap(file);
    const k=Math.min(1,1600/Math.max(bmp.width,bmp.height));
    const w=Math.round(bmp.width*k), h=Math.round(bmp.height*k);
    const c=document.createElement("canvas"); c.width=w; c.height=h;
    const x=c.getContext("2d"); x.fillStyle="#fff"; x.fillRect(0,0,w,h); x.drawImage(bmp,0,0,w,h);
    const blob=await new Promise(function(res){ c.toBlob(res,"image/jpeg",0.82); });
    if(blob && blob.size<file.size) return new File([blob],"proof.jpg",{type:"image/jpeg"});
  }catch(e){}
  return file;
}
async function uploadLeaveProof(file){
  file=await compressLeaveProof(file);
  const base64=await new Promise(function(resolve,reject){
    const rd=new FileReader();
    rd.onload=function(){ resolve(String(rd.result).split(",")[1]); };
    rd.onerror=reject;
    rd.readAsDataURL(file);
  });
  const r=await fetch(_leaveProofUrl(),{method:"POST",headers:{"Content-Type":"text/plain;charset=utf-8"},body:JSON.stringify({action:"uploadLeaveProof",token:GAS_TOKEN,sbAccessToken:_sbBearer(),mime:file.type,base64:base64})});
  const j=r.ok?await r.json():null;
  if(!j||!j.ok||!j.id) throw new Error("proof-upload");
  return j.id;
}
// Leave proof viewer. Full-screen, in the app. A separate file opens only from "Open file".
// Opens out of the button you pressed and closes back into it. Pinch, double-tap or scroll to zoom, drag to pan,
// drag down (or up) to dismiss. Every move is a spring that starts from where the picture is right now,
// so you can grab it mid-flight. The gateway returns the file only to the person who attached it or a hub admin.
let _lpUrl=null,_lpSeq=0,_lpOpen=false,_lpClosing=false,_lpKind='',_lpChromeOn=true,_lpSrcEl=null,_lpTapT=0,_lpLastTap=null,_lpG=null,_lpPrevFocus=null,_lpRetry=null;

const _lpCache={},_lpOrder=[],_lpE={},_lpAnims={},_lpPtrs=new Map();
const _lpV={x:0,y:0,s:1,bg:0,ch:0,mo:0};
const _lpReduce=function(){ return !!(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches); };
const _LP_SVG=function(d,n){ return '<svg width="'+(n||20)+'" height="'+(n||20)+'" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+d+'</svg>'; };
const _LP_IC={
  x:_LP_SVG('<path d="M5.5 5.5l9 9M14.5 5.5l-9 9"/>'),
  open:_LP_SVG('<path d="M8 4H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-3M11 4h5v5M16 4l-7 7"/>',17),
  warn:_LP_SVG('<path d="M10 6.2v4.6M10 13.6v.01"/><circle cx="10" cy="10" r="7.2"/>',26)
};

/* ---------- springs ---------- */
// response = seconds to reach the target. damping 1 = no bounce, below 1 bounces a little.
function _lpSpringTo(key,target,vel,o,done){
  if(_lpAnims[key]) _lpAnims[key]();
  if(_lpReduce()){ _lpV[key]=target; _lpRender(); if(done) done(); return; }
  const z=(o&&o.z!=null)?o.z:1, r=(o&&o.r)||.4, w=2*Math.PI/r, k=w*w, c=2*z*w;
  const px=(key==='x'||key==='y');
  const eps=(o&&o.eps)||(px?.3:.001), veps=(o&&o.veps)||(px?6:.02);
  let x=_lpV[key], v=vel||0, last=performance.now(), raf=0, dead=false;
  function step(t){
    if(dead) return;
    const dt=Math.min((t-last)/1000,.034); last=t;
    const n=Math.max(1,Math.ceil(dt/.004)), h=dt/n;
    for(let i=0;i<n;i++){ v+=(-k*(x-target)-c*v)*h; x+=v*h; }
    _lpV[key]=x; _lpRender();
    if(Math.abs(x-target)<eps && Math.abs(v)<veps){ _lpV[key]=target; _lpRender(); delete _lpAnims[key]; if(done) done(); return; }
    raf=requestAnimationFrame(step);
  }
  raf=requestAnimationFrame(step);
  _lpAnims[key]=function(){ dead=true; cancelAnimationFrame(raf); delete _lpAnims[key]; };
}
function _lpStop(keys){ (keys||Object.keys(_lpAnims)).forEach(function(k){ if(_lpAnims[k]) _lpAnims[k](); }); }
// where a flick would come to rest (scroll-style deceleration)
function _lpProject(v,d){ d=d||.998; return (v/1000)*d/(1-d); }
function _lpRub(o,dim){ const c=.55; return (o*dim*c)/(dim+c*Math.abs(o)); }
function _lpClamp(v,a,b){ return Math.max(a,Math.min(b,v)); }

function _lpRender(){
  if(!_lpE.bg) return;
  _lpE.bg.style.opacity=_lpV.bg;
  const c=_lpClamp(_lpV.ch,0,1);
  _lpE.top.style.opacity=c; _lpE.bar.style.opacity=c;
  const off=c<.05?'none':'';
  _lpE.top.style.pointerEvents=off; _lpE.bar.style.pointerEvents=off;
  const m=_lpE.media;
  if(m){ m.style.transform='translate3d('+_lpV.x+'px,'+_lpV.y+'px,0) scale('+_lpV.s+')'; m.style.opacity=_lpClamp(_lpV.mo,0,1); }
}

/* ---------- styles ---------- */
function _lpCss(){
  if(document.getElementById('lpStyle')) return;
  const s=document.createElement('style'); s.id='lpStyle';
  s.textContent=
  '#leaveProofOverlay{--lp-pad:84px;position:fixed;inset:0;z-index:99990;display:none;color:#fff;touch-action:none;overscroll-behavior:contain;-webkit-tap-highlight-color:transparent;-webkit-font-smoothing:antialiased;font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","Inter",system-ui,"Segoe UI",sans-serif;}'+
  '#leaveProofOverlay.open{display:block;}'+
  '#leaveProofOverlay.closing{pointer-events:none;}'+
  '#leaveProofOverlay.pdf{touch-action:auto;}'+
  '#leaveProofOverlay #lpBg{position:absolute;inset:0;background:rgba(0,0,0,.9);-webkit-backdrop-filter:blur(30px) saturate(150%);backdrop-filter:blur(30px) saturate(150%);opacity:0;}'+
  '#leaveProofOverlay .lp-stage{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;overflow:hidden;}'+
  '#leaveProofOverlay.pdf .lp-stage{pointer-events:none;}'+
  '#leaveProofOverlay.pdf .lp-stage .lp-media{pointer-events:auto;}'+
  '#leaveProofOverlay img.lp-media{max-width:calc(100% - 32px);max-height:calc(100% - var(--lp-pad) * 2);object-fit:contain;border-radius:14px;box-shadow:0 18px 50px rgba(0,0,0,.5),0 0 0 .5px rgba(255,255,255,.1);cursor:grab;user-select:none;-webkit-user-select:none;-webkit-user-drag:none;will-change:transform,opacity;opacity:0;}'+
  '#leaveProofOverlay .lp-pdf{width:min(940px,calc(100% - 32px));height:calc(100% - var(--lp-pad) * 2);border-radius:14px;overflow:hidden;background:#fff;box-shadow:0 18px 50px rgba(0,0,0,.5);will-change:transform,opacity;opacity:0;}'+
  '#leaveProofOverlay .lp-pdf iframe{width:100%;height:100%;border:0;display:block;}'+
  /* chrome */
  '#leaveProofOverlay .lp-top{position:absolute;top:0;left:0;right:0;z-index:2;display:flex;align-items:center;gap:12px;padding:max(12px,env(safe-area-inset-top)) max(14px,env(safe-area-inset-right)) 28px max(14px,env(safe-area-inset-left));background:linear-gradient(rgba(0,0,0,.5),rgba(0,0,0,0));opacity:0;}'+
  '#leaveProofOverlay .lp-head{min-width:0;flex:1;}'+
  '#leaveProofOverlay .lp-title{font-size:17px;font-weight:600;letter-spacing:-.022em;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}'+
  '#leaveProofOverlay .lp-sub{font-size:13px;font-weight:500;letter-spacing:-.006em;color:rgba(235,235,245,.66);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}'+
  '#leaveProofOverlay .lp-chip{display:inline-block;margin-left:8px;padding:2px 8px;border-radius:999px;font-size:11.5px;font-weight:600;letter-spacing:.01em;vertical-align:2px;}'+
  '#leaveProofOverlay .lp-chip.pending{background:rgba(255,214,10,.17);color:#ffd60a;}'+
  '#leaveProofOverlay .lp-chip.approved{background:rgba(48,209,88,.17);color:#32d74b;}'+
  '#leaveProofOverlay .lp-chip.declined{background:rgba(255,69,58,.17);color:#ff6961;}'+
  '#leaveProofOverlay .lp-mat,#leaveProofOverlay .lp-glass{background:rgba(58,58,60,.55);-webkit-backdrop-filter:blur(24px) saturate(180%);backdrop-filter:blur(24px) saturate(180%);box-shadow:inset 0 .5px 0 rgba(255,255,255,.22),0 0 0 .5px rgba(255,255,255,.1),0 6px 20px rgba(0,0,0,.28);}'+
  '#leaveProofOverlay .lp-glass{border:0;color:#fff;font-family:inherit;cursor:pointer;transition:transform .12s ease-out,background .2s;}'+
  '#leaveProofOverlay .lp-glass:hover{background:rgba(84,84,88,.62);}'+
  '#leaveProofOverlay .lp-glass:active{transform:scale(.94);background:rgba(110,110,116,.62);transition-duration:.06s;}'+
  '#leaveProofOverlay .lp-glass:focus-visible,#leaveProofOverlay .lp-act:focus-visible{outline:2px solid #64d2ff;outline-offset:2px;}'+
  '#leaveProofOverlay .lp-glass:disabled{opacity:.4;cursor:default;pointer-events:none;}'+
  '#leaveProofOverlay .lp-circle{width:44px;height:44px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;flex:none;padding:0;}'+
  '#leaveProofOverlay .lp-pill{height:44px;padding:0 16px 0 14px;border-radius:22px;display:inline-flex;align-items:center;gap:7px;font-size:15px;font-weight:600;letter-spacing:-.011em;flex:none;white-space:nowrap;}'+
  '#leaveProofOverlay .lp-bar{position:absolute;left:50%;bottom:max(18px,env(safe-area-inset-bottom));transform:translateX(-50%);z-index:2;width:min(440px,calc(100% - 28px));display:flex;gap:6px;padding:6px;border-radius:28px;opacity:0;}'+
  '#leaveProofOverlay .lp-act{flex:1;height:46px;border-radius:22px;border:0;font-family:inherit;font-size:16px;font-weight:600;letter-spacing:-.011em;color:#fff;background:rgba(255,255,255,.1);cursor:pointer;white-space:nowrap;transition:transform .12s ease-out,background .2s,filter .2s;}'+
  '#leaveProofOverlay .lp-act:hover{background:rgba(255,255,255,.17);}'+
  '#leaveProofOverlay .lp-act:active{transform:scale(.95);transition-duration:.06s;}'+
  '#leaveProofOverlay .lp-act.no{background:rgba(255,69,58,.17);color:#ff6961;}'+
  '#leaveProofOverlay .lp-act.no:hover{background:rgba(255,69,58,.27);}'+
  '#leaveProofOverlay .lp-act.ok{background:#30d158;color:#04210c;}'+
  '#leaveProofOverlay .lp-act.ok:hover{background:#3ddc66;}'+
  '#leaveProofOverlay .lp-act.ok:active{background:#27b84c;}'+
  /* loading and error */
  '#leaveProofOverlay .lp-state{text-align:center;color:rgba(235,235,245,.62);font-size:14px;line-height:1.45;max-width:320px;padding:24px;}'+
  '#leaveProofOverlay .lp-state b{display:block;color:#fff;font-size:17px;font-weight:600;letter-spacing:-.022em;margin:10px 0 4px;}'+
  '#leaveProofOverlay .lp-state .lp-glass{margin-top:18px;}'+
  '#leaveProofOverlay .lp-spin{width:30px;height:30px;margin:0 auto 14px;border-radius:50%;border:2.5px solid rgba(255,255,255,.16);border-top-color:rgba(255,255,255,.85);animation:lpSpin .75s linear infinite;}'+
  '#leaveProofOverlay .lp-fadein{animation:lpFade .3s .18s both;}'+
  '@keyframes lpSpin{to{transform:rotate(360deg);}}@keyframes lpFade{from{opacity:0}to{opacity:1}}'+
  '@media (max-width:480px){#leaveProofOverlay .lp-pill span{display:none;}#leaveProofOverlay .lp-pill{width:44px;padding:0;justify-content:center;}}'+
  '@media (prefers-reduced-motion:reduce){#leaveProofOverlay.open #lpBg,#leaveProofOverlay.open .lp-top,#leaveProofOverlay.open .lp-bar,#leaveProofOverlay.open .lp-media{transition:opacity .2s;}#leaveProofOverlay .lp-spin{animation-duration:2s;}}'+
  '@media (prefers-reduced-transparency:reduce){#leaveProofOverlay #lpBg{background:#000;-webkit-backdrop-filter:none;backdrop-filter:none;}#leaveProofOverlay .lp-mat,#leaveProofOverlay .lp-glass{background:#2c2c2e;-webkit-backdrop-filter:none;backdrop-filter:none;}}'+
  '@media (prefers-contrast:more){#leaveProofOverlay .lp-mat,#leaveProofOverlay .lp-glass{background:#1c1c1e;box-shadow:0 0 0 1px rgba(255,255,255,.6);}#leaveProofOverlay .lp-sub{color:#fff;}}';
  document.head.appendChild(s);
}

/* ---------- overlay ---------- */
function _lpOverlay(){
  _lpCss();
  let ov=document.getElementById('leaveProofOverlay');
  if(ov) return ov;
  ov=document.createElement('div');
  ov.id='leaveProofOverlay'; ov.setAttribute('role','dialog'); ov.setAttribute('aria-modal','true'); ov.setAttribute('aria-labelledby','lpTitle');
  ov.innerHTML='<div id="lpBg"></div>'
    +'<div class="lp-stage" id="lpStage"><div class="lp-state" id="lpState"></div></div>'
    +'<div class="lp-top" id="lpTop">'
    +'<button type="button" class="lp-glass lp-circle" id="lpClose" aria-label="Close" onclick="closeLeaveProof()">'+_LP_IC.x+'</button>'
    +'<div class="lp-head"><div class="lp-title"><span id="lpTitle">Leave proof</span><span id="lpChip"></span></div><div class="lp-sub" id="lpSub"></div></div>'
    +'<button type="button" class="lp-glass lp-pill" id="lpOpen" disabled aria-label="Open file in a new tab" onclick="openLeaveProofFile()">'+_LP_IC.open+'<span>Open file</span></button>'
    +'</div>'
    +'';
  document.body.appendChild(ov);
  _lpE.ov=ov; _lpE.bg=ov.querySelector('#lpBg'); _lpE.stage=ov.querySelector('#lpStage'); _lpE.state=ov.querySelector('#lpState');
  _lpE.top=ov.querySelector('#lpTop'); _lpE.bar=ov.querySelector('#lpBar')||document.createElement('div'); _lpE.close=ov.querySelector('#lpClose'); _lpE.open=ov.querySelector('#lpOpen');
  _lpBind(_lpE.stage);
  document.addEventListener('keydown',function(e){ if(e.key==='Escape' && _lpOpen) closeLeaveProof(); });
  return ov;
}

/* ---------- gestures ---------- */
function _lpFC(e){ const r=_lpE.stage.getBoundingClientRect(); return {x:e.clientX-(r.left+r.width/2), y:e.clientY-(r.top+r.height/2)}; }
function _lpCentroid(p){ let x=0,y=0; p.forEach(function(q){x+=q.x;y+=q.y;}); return {x:x/p.length,y:y/p.length}; }
function _lpBounds(s){
  const m=_lpE.media; if(!m) return {mx:0,my:0};
  return {mx:Math.max(0,(m.offsetWidth*s-_lpE.stage.clientWidth)/2), my:Math.max(0,(m.offsetHeight*s-_lpE.stage.clientHeight)/2)};
}
// Keeps the point under your fingers fixed while you pan and pinch.
function _lpBase(){
  const pts=Array.from(_lpPtrs.values());
  if(!pts.length){ _lpG=null; return; }
  const c=_lpCentroid(pts), prev=_lpG;
  _lpG={
    s0:_lpV.s, x0:_lpV.x, y0:_lpV.y, c0:c, mode:'',
    q:{x:(c.x-_lpV.x)/_lpV.s, y:(c.y-_lpV.y)/_lpV.s},
    d0:pts.length>1?Math.hypot(pts[0].x-pts[1].x,pts[0].y-pts[1].y):0,
    moved:prev?prev.moved:false, multi:pts.length>1||(prev?prev.multi:false), hist:[]
  };
}
function _lpBind(st){
  st.addEventListener('pointerdown',function(e){
    if(_lpKind!=='img'||!_lpE.media||_lpClosing) return;
    if(e.pointerType==='mouse'&&e.button!==0) return;
    _lpStop(['x','y','s','mo']);                    // grab it mid-flight
    try{ st.setPointerCapture(e.pointerId); }catch(_){}
    _lpPtrs.set(e.pointerId,_lpFC(e));
    _lpBase();
  });
  st.addEventListener('pointermove',function(e){
    const G=_lpG; if(!G||!_lpPtrs.has(e.pointerId)) return;
    _lpPtrs.set(e.pointerId,_lpFC(e));
    const pts=Array.from(_lpPtrs.values()), c=_lpCentroid(pts), now=performance.now();
    G.hist.push({t:now,x:c.x,y:c.y}); while(G.hist.length>2&&now-G.hist[0].t>100) G.hist.shift();
    const dx=c.x-G.c0.x, dy=c.y-G.c0.y;
    if(!G.moved){ if(Math.hypot(dx,dy)<=8&&pts.length<2) return; G.moved=true; }
    const H=_lpE.stage.clientHeight, W=_lpE.stage.clientWidth;
    if(pts.length>1){
      G.mode='zoom';
      let s=G.s0*Math.hypot(pts[0].x-pts[1].x,pts[0].y-pts[1].y)/(G.d0||1);
      if(s>6) s=6+_lpRub(s-6,6); else if(s<1) s=1-_lpRub(1-s,1);
      _lpV.s=s; _lpV.x=c.x-G.q.x*s; _lpV.y=c.y-G.q.y*s; _lpV.bg=1;
    }else{
      if(!G.mode) G.mode=(G.s0>1.06)?'pan':(Math.abs(dy)>=Math.abs(dx)?'dismiss':'idle');
      if(G.mode==='pan'){
        let x=c.x-G.q.x*G.s0, y=c.y-G.q.y*G.s0;
        const b=_lpBounds(G.s0);
        if(Math.abs(x)>b.mx) x=Math.sign(x)*(b.mx+_lpRub(Math.abs(x)-b.mx,W));
        if(Math.abs(y)>b.my) y=Math.sign(y)*(b.my+_lpRub(Math.abs(y)-b.my,H));
        _lpV.x=x; _lpV.y=y;
      }else if(G.mode==='dismiss'){
        const y=G.y0+dy, p=Math.min(1,Math.abs(y)/(H*.5));
        _lpV.x=G.x0+dx; _lpV.y=y; _lpV.s=1-.3*p; _lpV.bg=1-p; _lpV.ch=_lpChromeOn?1-Math.min(1,p*3):0;
      }
    }
    _lpRender();
  });
  const up=function(e){
    if(!_lpPtrs.has(e.pointerId)) return;
    const G=_lpG;
    _lpPtrs.delete(e.pointerId);
    if(_lpPtrs.size>0){ _lpBase(); return; }
    _lpG=null; if(!G) return;
    let vx=0,vy=0; const h=G.hist;
    if(e.type!=='pointercancel'&&h.length>1&&performance.now()-h[h.length-1].t<120){
      const a=h[0],b=h[h.length-1],dt=Math.max(16,b.t-a.t)/1000; vx=(b.x-a.x)/dt; vy=(b.y-a.y)/dt;
    }
    if(!G.moved&&!G.multi){ if(e.type!=='pointercancel') _lpTap(G.c0); return; }
    if(G.mode==='dismiss'){
      const H=_lpE.stage.clientHeight, py=_lpV.y+_lpProject(vy,.99);
      if(Math.abs(py)>H*.3) _lpFinish({vx:vx,vy:vy}); else _lpSettle(vx,vy);
    }else _lpSettle(vx,vy);
  };
  st.addEventListener('pointerup',up); st.addEventListener('pointercancel',up);
  st.addEventListener('wheel',function(e){
    if(_lpKind!=='img'||!_lpE.media||_lpClosing) return;
    e.preventDefault(); _lpStop(['x','y','s']);
    const f=_lpFC(e), s=_lpV.s, sT=_lpClamp(s*Math.exp(-e.deltaY*(e.ctrlKey?.012:.0022)),1,6);
    const q={x:(f.x-_lpV.x)/s,y:(f.y-_lpV.y)/s}, b=_lpBounds(sT);
    _lpV.s=sT; _lpV.x=sT===1?0:_lpClamp(f.x-q.x*sT,-b.mx,b.mx); _lpV.y=sT===1?0:_lpClamp(f.y-q.y*sT,-b.my,b.my); _lpRender();
  },{passive:false});
}
// After pinch or pan: snap near 1x, clamp to 6x, glide into bounds carrying the flick.
function _lpSettle(vx,vy){
  const s=_lpV.s, sT=s<1.06?1:Math.min(6,s);
  let tx=_lpV.x, ty=_lpV.y, ms=_lpV.mo;
  if(sT===1){ tx=0; ty=0; }
  else{
    const b=_lpBounds(sT);
    if(sT===s){ tx+=_lpProject(vx,.99); ty+=_lpProject(vy,.99); } else { tx*=sT/s; ty*=sT/s; }
    tx=_lpClamp(tx,-b.mx,b.mx); ty=_lpClamp(ty,-b.my,b.my);
  }
  const bounce=Math.hypot(vx,vy)>400?.82:1;
  _lpSpringTo('x',tx,vx,{z:bounce,r:.4}); _lpSpringTo('y',ty,vy,{z:bounce,r:.4});
  _lpSpringTo('s',sT,0,{z:1,r:.36}); _lpSpringTo('bg',1,0,{z:1,r:.3}); _lpSpringTo('ch',_lpChromeOn?1:0,0,{z:1,r:.3});
}
function _lpTap(f){
  const now=performance.now();
  if(_lpLastTap&&now-_lpLastTap.t<300&&Math.hypot(f.x-_lpLastTap.x,f.y-_lpLastTap.y)<28){
    clearTimeout(_lpTapT); _lpLastTap=null; _lpZoomAt(f); return;
  }
  _lpLastTap={t:now,x:f.x,y:f.y};
  clearTimeout(_lpTapT);
  _lpTapT=setTimeout(function(){ _lpLastTap=null; _lpToggleChrome(); },260);
}
function _lpZoomAt(f){
  const s=_lpV.s, sT=s>1.05?1:2.6;
  let tx=0,ty=0;
  if(sT!==1){ const q={x:(f.x-_lpV.x)/s,y:(f.y-_lpV.y)/s}, b=_lpBounds(sT); tx=_lpClamp(f.x-q.x*sT,-b.mx,b.mx); ty=_lpClamp(f.y-q.y*sT,-b.my,b.my); }
  _lpSpringTo('x',tx,0,{z:1,r:.42}); _lpSpringTo('y',ty,0,{z:1,r:.42}); _lpSpringTo('s',sT,0,{z:1,r:.42});
}
function _lpToggleChrome(){ if(!_lpOpen||_lpKind!=='img') return; _lpChromeOn=!_lpChromeOn; _lpSpringTo('ch',_lpChromeOn?1:0,0,{z:1,r:.3}); }

/* ---------- open / close ---------- */
function _lpResetMedia(){ if(_lpE.media){ _lpE.media.remove(); _lpE.media=null; } _lpKind=''; _lpUrl=null; }
function openLeaveProofFile(){ if(_lpUrl) window.open(_lpUrl,'_blank'); }
function _lpHideOverlay(){
  _lpStop(); _lpResetMedia(); _lpClosing=false;
  if(_lpE.ov){ _lpE.ov.classList.remove('open','pdf','closing'); }
  _lpV.x=0;_lpV.y=0;_lpV.s=1;_lpV.bg=0;_lpV.ch=0;_lpV.mo=0;
  if(_lpE.open) _lpE.open.disabled=true;
  
  if(_lpPrevFocus&&_lpPrevFocus.isConnected){ try{ _lpPrevFocus.focus({preventScroll:true}); }catch(_){} }
  _lpPrevFocus=null;
}
// Leaves the way it came in: back into the button that opened it (or fades out if that is gone).
function _lpFinish(vel){ closeLeaveProof(vel); }
function closeLeaveProof(o){
  if(!_lpOpen) return;
  _lpOpen=false; _lpClosing=true; _lpE.ov.classList.add('closing'); clearTimeout(_lpTapT); _lpLastTap=null; _lpPtrs.clear(); _lpG=null;
  const tok=++_lpSeq, done=function(){ if(tok===_lpSeq) _lpHideOverlay(); };
  _lpStop();
  if(_lpReduce()){ _lpV.bg=0;_lpV.ch=0;_lpV.mo=0; _lpRender(); setTimeout(done,200); return; }
  const m=_lpE.media, vx=(o&&o.vx)||0, vy=(o&&o.vy)||0;
  if(m){
    let tx=_lpV.x, ty=_lpV.y, ts=_lpV.s*.94;
    if(!(o&&o.quick)){
      const p=_lpSrcPoint();
      if(p){ tx=p.x; ty=p.y; ts=.26; } else { ty=_lpV.y+(vy>=0?1:-1)*_lpE.stage.clientHeight*.35; ts=.8; }
    }
    _lpSpringTo('x',tx,vx,{z:1,r:.36}); _lpSpringTo('y',ty,vy,{z:1,r:.36}); _lpSpringTo('s',ts,0,{z:1,r:.36});
    _lpSpringTo('mo',0,0,{z:1,r:.3});
  }
  _lpSpringTo('ch',0,0,{z:1,r:.22});
  _lpSpringTo('bg',0,0,{z:1,r:.3,eps:.012,veps:.2},done);
}
function _lpSrcPoint(){
  if(!_lpSrcEl||!_lpSrcEl.isConnected) return null;
  const r=_lpSrcEl.getBoundingClientRect(); if(!r.width&&!r.height) return null;
  const st=_lpE.stage.getBoundingClientRect();
  return {x:r.left+r.width/2-(st.left+st.width/2), y:r.top+r.height/2-(st.top+st.height/2)};
}

// Fetched once per file and kept for the session, so reopening is instant. Hovering or touching
// "View proof" starts the fetch early. The last 6 files are kept.
function _lpFetch(fileId){
  if(_lpCache[fileId]) return _lpCache[fileId];
  const p=(async function(){
    const r=await fetch(_leaveProofUrl(),{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({action:'getLeaveProof',token:GAS_TOKEN,sbAccessToken:_sbBearer(),fileId:fileId})});
    let j=null; try{ j=await r.json(); }catch(_e){}
    if(!r.ok||!j||!j.ok){   // keep the real reason: the viewer shows it and the console logs it
      const why=(j&&(j.error||j.message))?String(j.error||j.message):(r.ok?'the Drive gateway sent back something unreadable':'the Drive gateway returned HTTP '+r.status);
      try{ console.warn('[leave proof]', why, j&&{ok:j.ok}); }catch(_e){}
      throw new Error(why);
    }
    const bin=atob(j.base64), u8=new Uint8Array(bin.length);
    for(let i=0;i<bin.length;i++) u8[i]=bin.charCodeAt(i);
    return {url:URL.createObjectURL(new Blob([u8],{type:j.mime})), mime:String(j.mime), kb:Math.max(1,Math.round(bin.length/1024))};
  })();
  _lpCache[fileId]=p;
  _lpOrder.push(fileId);
  p.catch(function(){ delete _lpCache[fileId]; const i=_lpOrder.indexOf(fileId); if(i>=0) _lpOrder.splice(i,1); });
  while(_lpOrder.length>6){
    const old=_lpOrder.shift(), op=_lpCache[old]; delete _lpCache[old];
    if(op) op.then(function(o){ if(o.url!==_lpUrl) URL.revokeObjectURL(o.url); }).catch(function(){});
  }
  return p;
}
function prefetchLeaveProof(fileId){ _lpFetch(fileId).catch(function(){}); }

function _lpShowState(html){ _lpE.state.style.display=''; _lpE.state.innerHTML=html; }
async function _lpMount(o,seq){
  const isImg=o.mime.indexOf('image/')===0;
  let el;
  if(isImg){ el=document.createElement('img'); el.src=o.url; el.alt='Leave proof'; el.draggable=false; el.className='lp-media'; try{ await el.decode(); }catch(_){} }
  else{ el=document.createElement('div'); el.className='lp-pdf lp-media'; el.innerHTML='<iframe src="'+o.url+'" title="Leave proof"></iframe>'; }
  if(seq!==_lpSeq) return;
  _lpKind=isImg?'img':'pdf'; _lpUrl=o.url; _lpE.ov.classList.toggle('pdf',!isImg);
  if(!isImg){ _lpChromeOn=true; _lpSpringTo('ch',1,0,{z:1,r:.3}); }
  _lpE.state.style.display='none';
  _lpE.stage.insertBefore(el,_lpE.stage.firstChild); _lpE.media=el;
  // start from the button that opened it, then spring to rest
  let sx=0,sy=0,ss=.92; const p=_lpSrcPoint(); if(p){ sx=p.x; sy=p.y; ss=.26; }
  _lpV.x=_lpReduce()?0:sx; _lpV.y=_lpReduce()?0:sy; _lpV.s=_lpReduce()?1:ss; _lpV.mo=0; _lpRender(); void el.offsetWidth;
  _lpSpringTo('x',0,0,{z:1,r:.46}); _lpSpringTo('y',0,0,{z:1,r:.46}); _lpSpringTo('s',1,0,{z:1,r:.46}); _lpSpringTo('mo',1,0,{z:1,r:.26});
  _lpE.open.disabled=false;
  _lpHead('ready',o);
}
async function _lpView(fileId){
  const ev=window.event;
  let src=null; if(ev&&ev.currentTarget&&ev.currentTarget.nodeType===1) src=ev.currentTarget; else if(ev&&ev.target&&ev.target.closest) src=ev.target.closest('button,a');
  const ov=_lpOverlay();
  if(src&&!ov.contains(src)) _lpSrcEl=src;
  const seq=++_lpSeq;
  if(!_lpOpen){
    _lpStop(); _lpResetMedia(); _lpClosing=false; _lpOpen=true;
    _lpPrevFocus=document.activeElement;
    ov.classList.remove('pdf','closing'); ov.classList.add('open');
    _lpChromeOn=true; _lpV.x=0;_lpV.y=0;_lpV.s=1;_lpV.bg=0;_lpV.ch=0;_lpV.mo=0; _lpRender(); void ov.offsetWidth;
    _lpSpringTo('bg',1,0,{z:1,r:.4}); _lpSpringTo('ch',1,0,{z:1,r:.5});
    try{ _lpE.close.focus({preventScroll:true}); }catch(_){}
  }else{ _lpResetMedia(); ov.classList.remove('pdf'); }
  _lpRetry=function(){ _lpView(fileId); };
  _lpE.open.disabled=true;
  _lpHead('loading');
  _lpShowState('<div class="lp-fadein"><div class="lp-spin"></div>Fetching from Drive</div>');
  try{
    const o=await _lpFetch(fileId);
    if(seq!==_lpSeq) return;
    await _lpMount(o,seq);
  }catch(e){
    if(seq!==_lpSeq) return;
    _lpHead('error');
    _lpShowState('<div style="color:#ff9f0a;">'+_LP_IC.warn+'</div><b>Can’t open this proof</b>It may have been removed, or only the person who attached it and hub admins can open it.<div style="margin-top:8px;font-size:11.5px;opacity:.75;word-break:break-word;">Reason: '+String((e&&e.message)||'unknown').replace(/[<>&]/g,'')+'</div><div><button type="button" class="lp-glass lp-pill" onclick="_lpRetry&&_lpRetry()"><span style="display:inline">Try again</span></button></div>');
  }
}

function _lpHead(phase,o){
  document.getElementById('lpTitle').textContent='Leave proof';
  document.getElementById('lpChip').innerHTML='';
  document.getElementById('lpSub').textContent=
    phase==='ready' ? ((o.mime.indexOf('image/')===0?'Image':'PDF document')+' · '+o.kb+' KB')
    : phase==='error' ? 'Could not open' : 'Opening…';
}
function viewLeaveProof(fileId){ return _lpView(fileId); }


/* No leave requests for today or tomorrow: those must be passed to the team directly, because nobody reviews requests out of
   hours (a Sunday request for Monday was missed). Applies to any request that overlaps today or tomorrow (Sydney dates);
   requests that ended before today are still allowed. */
const LEAVE_TOO_LATE_MSG = "Leave that starts today or tomorrow can't be requested here. Please inform your team directly (call or message your team lead).";
function _leaveTooLate(from,to){
  if(!from) return false;
  return from <= _nxDayKey(1) && (to||from) >= _nxDayKey(0);
}
/* Backdated leave (12 Nov 2026): a request whose dates have ALL passed (ends before today, Sydney) is only accepted as Sick
   leave, up to LEAVE_BACKDATE_DAYS back. Anything else has to be passed to the team directly. Admins and the applicant's
   team leads still get the push alert, worded "Backdated". Returns '' when allowed, otherwise the message to show.
   An empty reason only checks the age, so the hint does not nag before a reason is picked. */
const LEAVE_BACKDATE_DAYS = 7;
const LEAVE_PAST_REASON_MSG = "Leave for dates that have already passed can only be requested as Sick leave. For anything else please inform your team directly (call or message your team lead).";
const LEAVE_PAST_OLD_MSG = "Sick leave can be requested up to "+LEAVE_BACKDATE_DAYS+" days after the fact. For earlier dates please inform your team directly (call or message your team lead).";
function _leavePastIssue(from,to,reasonType){
  if(!from) return '';
  if((to||from) >= _nxDayKey(0)) return '';
  if(from < _nxDayKey(-LEAVE_BACKDATE_DAYS)) return LEAVE_PAST_OLD_MSG;
  if(reasonType && reasonType !== 'Sick leave') return LEAVE_PAST_REASON_MSG;
  return '';
}
function _leaveNoticeHint(){
  try{
    const f=document.getElementById("leaveFrom"), t=document.getElementById("leaveTo"), err=document.getElementById("leaveErr"), rs=document.getElementById("leaveReason");
    if(!f||!err) return;
    const msg = _leaveTooLate(f.value,t&&t.value) ? LEAVE_TOO_LATE_MSG : _leavePastIssue(f.value,t&&t.value,rs?rs.value:'');
    if(msg){ err.textContent=msg; err.dataset.notice='1'; err.classList.add("show"); }
    else if(err.dataset.notice==='1'){ err.classList.remove("show"); err.dataset.notice=''; }
  }catch(e){}
}
async function submitLeave(){
  const from=document.getElementById("leaveFrom").value;
  const to=document.getElementById("leaveTo").value;
  const sel=document.getElementById("leaveReason").value;
  const otherTxt=(document.getElementById("leaveOther").value||"").trim();
  const err=document.getElementById("leaveErr"),ok=document.getElementById("leaveOk");
  err.classList.remove("show");ok.classList.remove("show");
  document.getElementById("leaveReason").classList.remove("error");
  document.getElementById("leaveOther").classList.remove("error");
  if(!from||!to){err.textContent="Please select your leave dates.";err.classList.add("show");return;}
  if(from>to){err.textContent="End date must be on or after start date.";err.classList.add("show");return;}
  if(_leaveTooLate(from,to)){err.textContent=LEAVE_TOO_LATE_MSG;err.dataset.notice="1";err.classList.add("show");return;}
  if(!sel){
    err.textContent="Please select a reason for your leave request — this is required.";
    err.classList.add("show");
    document.getElementById("leaveReason").classList.add("error");
    document.getElementById("leaveReason").focus();
    return;
  }
  const pastMsg=_leavePastIssue(from,to,sel);
  if(pastMsg){err.textContent=pastMsg;err.dataset.notice="1";err.classList.add("show");return;}
  if(sel==="Other" && !otherTxt){
    err.textContent="Please specify your reason.";
    err.classList.add("show");
    document.getElementById("leaveOther").classList.add("error");
    document.getElementById("leaveOther").focus();
    return;
  }
  const reasonType = sel;
  const reason = (sel==="Other") ? otherTxt : sel;
  const btn=document.getElementById("leaveBtn");btn.disabled=true;btn.innerHTML='<span class="sp"></span> Submitting...';
  try{
    let proofPath=null;
    const pf=document.getElementById("leaveProof").files[0];
    if(pf){
      try{ proofPath=await uploadLeaveProof(pf); }
      catch(e){ throw new Error("proof"); }
    }
    const row={staff_name:me,from_date:from,to_date:to,reason,reason_type:reasonType,status:"pending",source:"Web"};
    if(proofPath) row.proof_path=proofPath;
    const res=await sbPost("leave_submissions",row);
    if(res.ok||res.status===201){
      ok.textContent="Request submitted. Your manager will review it shortly.";ok.classList.add("show");
      document.getElementById("leaveReason").value="";
      document.getElementById("leaveOther").value="";
      document.getElementById("leaveProof").value="";
      document.getElementById("leaveProofInfo").textContent="";
      document.getElementById("leaveOtherWrap").style.display="none";
      loadLeaveHistory();loadHomeData();
      try{ notifyShortNoticeLeave(from,to,reason); }catch(e){}
    }else throw new Error();
  }catch(e){
    err.textContent = e && e.message==="proof"
      ? "Could not upload your proof. Try again, or submit without it."
      : "Failed to submit. Please check your connection.";
    err.classList.add("show");
  }
  finally{btn.disabled=false;btn.textContent="Submit Leave Request";}
}
function onLeaveReasonChange(){
  const sel=document.getElementById("leaveReason").value;
  const wrap=document.getElementById("leaveOtherWrap");
  if(wrap) wrap.style.display = (sel==="Other") ? "block" : "none";
  document.getElementById("leaveReason").classList.remove("error");
  try{ _leaveNoticeHint(); }catch(e){}
}
/* ── Shift Pickup ─────────────────────────────────────────────────────────
   Shifts a manager has opened to your team. Claiming goes through the
   claim_shift() RPC, which locks the row server-side — so if two people tap
   at the same moment exactly one wins and the other is told cleanly rather
   than both believing they got it.
   ──────────────────────────────────────────────────────────────────────── */
/* ── My Roster ────────────────────────────────────────────────────────────
   The staff-facing view of roster_shifts: what you're actually working, and
   the way to hand a shift back. Asking to give one up sets it to
   pending_release; a manager approves, which opens it to everyone in Shift
   Pickup. Staff never release a shift unilaterally — there'd be no cover.
   ──────────────────────────────────────────────────────────────────────── */
/* ── Published-week gate ──────────────────────────────────────────────────
   A roster week is a DRAFT until the manager publishes it in ShiftOps.
   Staff-facing views (My Roster, Shift Pickup) only show shifts from
   published weeks, so nobody sees a half-built roster being shuffled.
   Fails OPEN on a fetch error: on a flaky connection it's better to show a
   possibly-draft roster than to make everyone's shifts vanish. */
async function _publishedWeeks(){
  try{
    const rows=await sbGet('roster_published','?select=week_start');
    return new Set((rows||[]).map(function(x){return x.week_start;}));
  }catch(e){
    console.warn('[PUBLISH-GATE] fetch failed — failing open', e);
    return null;
  }
}
function _weekMonISO(dateStr){
  const d=new Date(dateStr+'T00:00:00');
  d.setDate(d.getDate()-((d.getDay()+6)%7));
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
}
function _filterPublished(rows, pub){
  if(pub===null) return rows;
  return (rows||[]).filter(function(r){ return pub.has(_weekMonISO(r.shift_date)); });
}

async function loadMyRoster(){
  const host=document.getElementById('myRosterList');
  if(!host) return;
  /* Keep what's already there while refreshing (no flash back to a skeleton) */
  if(!host.innerHTML.trim()) host.innerHTML='<div style="padding:26px 0;text-align:center;color:var(--ui-ink-4,#94a3b8);font-size:13px;">'+nxSkel('cards',3)+'</div>';
  try{
    const today=new Date(); today.setHours(0,0,0,0);
    const iso=today.getFullYear()+'-'+String(today.getMonth()+1).padStart(2,'0')+'-'+String(today.getDate()).padStart(2,'0');
    const rows=await sbGet('roster_shifts',
      '?staff_name=eq.'+encodeURIComponent(me)+
      '&shift_date=gte.'+iso+
      '&select=id,shift_date,start_time,end_time,role,works_for_team,status'+
      '&order=shift_date.asc,start_time.asc');
    const pub=await _publishedWeeks();
    const visible=_filterPublished(rows||[], pub);
    await _waLoadData();
    renderMyRoster(visible, (!visible.length && (rows||[]).length)?'unpublished':'');
  }catch(e){
    console.warn('loadMyRoster',e);
    host.innerHTML='<div style="padding:26px 0;text-align:center;color:var(--ui-ink-4,#94a3b8);font-size:13px;">Couldn\'t load your roster. Pull to refresh.</div>';
  }
}

function renderMyRoster(rows, why){
  const host=document.getElementById('myRosterList');
  if(!host) return;
  /* Days where you are named in the work allocation but have no visible shift (e.g. roster not published yet) still get a row. */
  rows=(rows||[]).slice();
  Object.keys(window._waDays||{}).forEach(function(dt){
    if(!rows.some(function(r){ return r.shift_date===dt; }) && _waMyDuties(window._waDays[dt].work).length) rows.push({shift_date:dt,_alloc:true});
  });
  rows.sort(function(a,b){ return String(a.shift_date).localeCompare(String(b.shift_date)) || String(a.start_time||'').localeCompare(String(b.start_time||'')); });
  if(!rows.length){
    host.innerHTML='<div style="padding:30px 0;text-align:center;color:var(--ui-ink-4,#94a3b8);font-size:13px;">'+(why==='unpublished'?'Your roster for the coming weeks hasn\'t been published yet.':'No upcoming shifts rostered.')+'</div>';
    return;
  }
  const hhmm=function(t){ return String(t||'').slice(0,5); };
  const groups={};
  rows.forEach(function(r){
    const d=new Date(r.shift_date+'T00:00:00');
    const mon=new Date(d); mon.setDate(mon.getDate()-((d.getDay()+6)%7));
    const key=mon.toISOString().slice(0,10);
    (groups[key]=groups[key]||[]).push(r);
  });

  const thisMon=(function(){ const d=new Date(); d.setDate(d.getDate()-((d.getDay()+6)%7)); d.setHours(0,0,0,0); return d.toISOString().slice(0,10); })();

  host.innerHTML=Object.keys(groups).sort().map(function(wk){
    const mon=new Date(wk+'T00:00:00');
    const sun=new Date(mon); sun.setDate(sun.getDate()+6);
    const fmt=function(d){ return d.toLocaleDateString('en-AU',{day:'numeric',month:'short'}); };
    const label=(wk===thisMon?'This week':'Week of '+fmt(mon))+' · '+fmt(mon)+' – '+fmt(sun);
    const items=groups[wk].map(function(r){
      const d=new Date(r.shift_date+'T00:00:00');
      const day=d.toLocaleDateString('en-AU',{weekday:'long',day:'numeric',month:'short'});
      let pill='', action='';
      if(r._alloc){
        return '<div style="border:1px solid var(--ui-line,#e2e8f0);border-radius:12px;padding:13px 15px;margin-bottom:9px;background:var(--ui-surface,#fff);">'+
          '<div style="font-size:14.5px;font-weight:700;color:var(--ui-ink,#0f172a);">'+day+'</div>'+
          '<div style="font-size:12.5px;color:var(--ui-ink-3,#64748b);margin-top:2px;">Work allocation</div>'+_waDayHtml(r.shift_date)+'</div>';
      }
      if(r.status==='pending_release'){
        pill='<span style="font-size:11px;font-weight:700;color:#b45309;background:#fffbeb;border:1px solid #fde68a;border-radius:999px;padding:3px 9px;">Awaiting approval</span>';
      }else if(r.status==='open'){
        pill='<span style="font-size:11px;font-weight:700;color:#b45309;background:#fffbeb;border:1px solid #fde68a;border-radius:999px;padding:3px 9px;">Released — awaiting pickup</span>';
      }else{
        action='<button class="btn btn-ghost" style="font-size:12px;padding:6px 12px;" onclick="askReleaseShift(\''+r.id+'\',this)">Can\'t make it</button>';
      }
      return ''+
      '<div style="border:1px solid var(--ui-line,#e2e8f0);border-radius:12px;padding:13px 15px;margin-bottom:9px;background:var(--ui-surface,#fff);">'+
        '<div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">'+
          '<div style="flex:1;min-width:0;">'+
            '<div style="font-size:14.5px;font-weight:700;color:var(--ui-ink,#0f172a);">'+day+'</div>'+
            '<div style="font-size:13.5px;color:var(--ui-ink-2,#334155);margin-top:2px;">'+hhmm(r.start_time)+' – '+hhmm(r.end_time)+
              (r.role?' · '+esc(r.role):'')+'</div>'+
            (r.works_for_team?'<div style="display:inline-block;margin-top:5px;font-size:11px;font-weight:800;color:#78350f;background:#fbbf24;border-radius:999px;padding:3px 10px;">'+esc(r.works_for_team)+' team shift</div>':'')+
          '</div>'+pill+action+
        '</div>'+_waDayHtml(r.shift_date)+
      '</div>';
    }).join('');
    return '<div style="margin-bottom:18px;">'+
      '<div style="font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--ui-ink-4,#94a3b8);margin-bottom:8px;">'+label+'</div>'+
      items+'</div>';
  }).join('');
}

async function askReleaseShift(shiftId, btn){
  if(!me) return;
  const reason=await nxPrompt('Optional — why can’t you make this shift?','',{title:'Release this shift',okText:'Send request',multiline:true,placeholder:'e.g. family commitment'});
  if(reason===null) return;
  if(btn){ btn.disabled=true; btn.textContent='Sending…'; }
  try{
    const res=await fetch(SB+'/rest/v1/rpc/request_shift_release',{
      method:'POST',
      headers:{apikey:KEY,Authorization:'Bearer '+(window._sbAuthToken||KEY),'Content-Type':'application/json'},
      body:JSON.stringify({p_shift_id:shiftId,p_staff_name:me,p_reason:reason||null})
    });
    if(!res.ok){
      const detail=await res.text().catch(function(){return '';});
      console.warn('[RELEASE] HTTP '+res.status, detail);
      if(res.status===404) showToast('Not available yet — try again in a moment');
      else                 showToast('Request failed ('+res.status+')');
      if(btn){ btn.disabled=false; btn.textContent='Can\'t make it'; }
      return;
    }
    const out=await res.json();
    if(out&&out.ok===true){
      showToast('Sent — your manager will review it');
      loadMyRoster();
      return;
    }
    const why=(out&&out.reason)||'unknown';
    if(why==='not_your_shift')   showToast('That isn\'t your shift');
    else if(why==='not_assigned')showToast('That shift is already being released');
    else                         showToast('Could not send the request');
    loadMyRoster();
  }catch(e){
    console.warn('askReleaseShift',e);
    showToast('Could not send — check your connection');
    if(btn){ btn.disabled=false; btn.textContent='Can\'t make it'; }
  }
}

function _setPickupSection(show){
  const s=document.getElementById('pickupSection');
  if(s) s.style.display = show ? '' : 'none';
}

async function loadShiftPickup(){
  const host=document.getElementById('pickupList');
  if(!host) return;
  /* The pickup box only appears when there is something to claim, so no skeleton here. */
  try{
    let team=myTeam||'';
    try{
      const creds=await sbGet('staff_credentials','?staff_name=eq.'+encodeURIComponent(me)+'&select=team');
      const fresh=(creds&&creds.length&&creds[0]&&creds[0].team)?creds[0].team:'';
      if(fresh){ team=fresh; myTeam=fresh; }
    }catch(e){ /* fall back to whatever we already had */ }

    if(!team){
      host.innerHTML='';
      _setPickupSection(false);
      updatePickupBadge(0);
      return;
    }
    const today=new Date(); today.setHours(0,0,0,0);
    const iso=today.getFullYear()+'-'+String(today.getMonth()+1).padStart(2,'0')+'-'+String(today.getDate()).padStart(2,'0');
    const rows=await sbGet('roster_shifts',
      '?status=eq.open'+
      '&or=(open_to_team.is.null,open_to_team.eq.'+encodeURIComponent(team)+')'+
      '&shift_date=gte.'+iso+
      '&select=id,staff_name,shift_date,start_time,end_time,role,open_to_team'+
      '&order=shift_date.asc,start_time.asc');
    const pub=await _publishedWeeks();
    const visible=_filterPublished(rows||[], pub);
    console.log('[PICKUP] team="'+team+'" rows='+((rows||[]).length)+' published='+visible.length);
    renderShiftPickup(visible);
    try{ refreshShiftsBadge(); }catch(e){}
  }catch(e){
    console.warn('loadShiftPickup',e);
    host.innerHTML='';
    _setPickupSection(false);
  }
}

function updatePickupBadge(n){
  const b=document.getElementById('pickupBadge');
  if(!b) return;
  if(n>0){ b.textContent=n; b.style.display=''; } else b.style.display='none';
}

function renderShiftPickup(rows){
  const host=document.getElementById('pickupList');
  if(!host) return;
  updatePickupBadge(rows.length);
  if(!rows.length){
    host.innerHTML='';
    _setPickupSection(false);
    return;
  }
  _setPickupSection(true);
  const fmtDay=function(iso){
    const d=new Date(iso+'T00:00:00');
    return d.toLocaleDateString('en-AU',{weekday:'short',day:'numeric',month:'short'});
  };
  const hhmm=function(t){ return String(t||'').slice(0,5); };
  host.innerHTML=rows.map(function(r){
    const mine=(r.staff_name===me);
    return ''+
    '<div style="border:1px solid var(--ui-line,#e2e8f0);border-radius:12px;padding:14px 16px;margin-bottom:10px;background:var(--ui-surface,#fff);">'+
      '<div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">'+
        '<div style="flex:1;min-width:0;">'+
          '<div style="font-size:15px;font-weight:700;color:var(--ui-ink,#0f172a);">'+fmtDay(r.shift_date)+'</div>'+
          '<div style="font-size:14px;color:var(--ui-ink-2,#334155);margin-top:2px;">'+hhmm(r.start_time)+' – '+hhmm(r.end_time)+
            (r.role?' · '+esc(r.role):'')+'</div>'+
          '<div style="font-size:12px;color:var(--ui-ink-4,#94a3b8);margin-top:4px;">Rostered to '+esc(r.staff_name)+'</div>'+
        '</div>'+
        (mine
          ? '<span style="font-size:12px;color:var(--ui-ink-4,#94a3b8);">Your shift</span>'
          : '<button class="btn btn-green" onclick="claimShift(\''+r.id+'\',this)">Claim</button>')+
      '</div>'+
    '</div>';
  }).join('');
}

async function claimShift(shiftId, btn){
  if(!me){ showToast('Not signed in'); return; }
  if(btn){ btn.disabled=true; btn.textContent='Claiming…'; }
  try{
    const res=await fetch(SB+'/rest/v1/rpc/claim_shift',{
      method:'POST',
      headers:{apikey:KEY,Authorization:'Bearer '+(window._sbAuthToken||KEY),'Content-Type':'application/json'},
      body:JSON.stringify({p_shift_id:shiftId,p_staff_name:me})
    });
    if(!res.ok){
      const detail=await res.text().catch(function(){return '';});
      console.warn('[CLAIM] HTTP '+res.status, detail);
      if(res.status===404)      showToast('Claim unavailable — server not ready yet, try again in a moment');
      else if(res.status===401||res.status===403) showToast('Not allowed to claim — try signing out and back in');
      else                      showToast('Claim failed ('+res.status+')');
      if(btn){ btn.disabled=false; btn.textContent='Claim'; }
      return;
    }
    const out=await res.json();
    if(out&&out.ok===true){
      showToast('Shift is yours');
      loadShiftPickup();
      loadMyRoster();
      if(typeof loadHomeData==='function') loadHomeData();
      return;
    }
    const why=(out&&out.reason)||'unknown';
    if(why==='already_taken')          showToast('Just taken by '+((out&&out.current_owner)||'someone else'));
    else if(why==='overlaps_existing') showToast('You already have a shift that overlaps this one');
    else if(why==='own_shift')         showToast('This is already your shift');
    else                               showToast('Could not claim that shift');
    loadShiftPickup();
  }catch(e){
    console.warn('claimShift',e);
    showToast('Could not claim — check your connection');
    if(btn){ btn.disabled=false; btn.textContent='Claim'; }
  }
}

async function loadLeaveHistory(){
  const el=document.getElementById("leaveHistory");
  if(el && !el.children.length) el.innerHTML=nxSkel('cards',3);
  try{
    const rows=await sbGet("leave_submissions","?staff_name=eq."+encodeURIComponent(me)+"&order=submitted_at.desc");
    updateLeaveSummary(rows);
    if(!rows.length){el.innerHTML='<div style="text-align:center;padding:32px 20px;"><svg width="36" height="36" viewBox="0 0 20 20" fill="#e2e8f0" style="margin:0 auto 10px;display:block;"><path fill-rule="evenodd" d="M6 2a1 1 0 00-1 1v1H4a2 2 0 00-2 2v10a2 2 0 002 2h12a2 2 0 002-2V6a2 2 0 00-2-2h-1V3a1 1 0 10-2 0v1H7V3a1 1 0 00-1-1zm0 5a1 1 0 000 2h8a1 1 0 100-2H6z" clip-rule="evenodd"/></svg><div style="font-size:13px;font-weight:600;color:var(--ui-ink-2b,#475569);margin-bottom:6px;">No leave requests yet</div><div style="font-size:12px;color:var(--ui-ink-4,#94a3b8);">Submit a request using the form above.</div></div>';return;}
    el.innerHTML=rows.map(r=>{
      const days=Math.round((new Date(r.to_date)-new Date(r.from_date))/(864e5))+1;
      const st=(r.status||'pending');
      const sl={pending:"Pending",approved:"Approved",declined:"Declined"}[st]||"Pending";
      const barColor={pending:"#f59e0b",approved:"#22c55e",declined:"#ef4444"}[st]||"#f59e0b";
      const submitted=r.submitted_at?new Date(r.submitted_at).toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'}):'';
      return '<div class="lv-row">'+
        '<div class="lv-bar" style="background:'+barColor+';"></div>'+
        '<div class="lv-body">'+
          '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">'+
            '<div><div class="lv-dates">'+fmtF(r.from_date)+' \u2013 '+fmtF(r.to_date)+'</div>'+
            '<div class="lv-meta">'+days+' day'+(days!==1?'s':'')+(submitted?' · requested '+submitted:'')+'</div></div>'+
            '<div class="lv-pill '+st+'">'+sl+'</div>'+
          '</div>'+
          (r.reason?'<div class="lv-reason">'+esc(r.reason)+'</div>':'')+
          (r.proof_path?'<div class="lv-note"><a href="#" onmouseenter="prefetchLeaveProof(\''+esc(r.proof_path)+'\')" ontouchstart="prefetchLeaveProof(\''+esc(r.proof_path)+'\')" onclick="viewLeaveProof(\''+esc(r.proof_path)+'\');return false;">View attached proof</a></div>':'')+
          (st==="declined"&&r.decline_reason?'<div class="lv-note"><strong>Manager note:</strong> '+esc(r.decline_reason)+'</div>':'')+
        '</div>'+
      '</div>';
    }).join("");
  }catch(e){el.innerHTML='<div class="empty" style="padding:12px 0"><div class="empty-sub">Could not load history.</div></div>';}
}

function updateLeaveSummary(rows){
  const dEl=document.getElementById('leaveStatDays');
  const pEl=document.getElementById('leaveStatPending');
  const nEl=document.getElementById('leaveStatNext');
  if(!dEl) return;
  const yr=new Date().getFullYear();
  let daysThisYear=0, pending=0, nextApproved=null;
  const today=new Date(); today.setHours(0,0,0,0);
  (rows||[]).forEach(function(r){
    const from=new Date(r.from_date+'T00:00:00'), to=new Date(r.to_date+'T00:00:00');
    const days=Math.round((to-from)/86400000)+1;
    if(r.status==='approved' && from.getFullYear()===yr) daysThisYear+=days;
    if(r.status==='pending') pending++;
    if(r.status==='approved' && from>=today){
      if(!nextApproved || from<nextApproved) nextApproved=from;
    }
  });
  dEl.textContent=daysThisYear;
  pEl.textContent=pending;
  nEl.textContent=nextApproved?nextApproved.toLocaleDateString(undefined,{day:'numeric',month:'short'}):'None';
}

function updateLeaveDayCount(){
  try{ _leaveNoticeHint(); }catch(e){}
  const f=document.getElementById('leaveFrom'), t=document.getElementById('leaveTo');
  const out=document.getElementById('leaveDayCount');
  if(!f||!t||!out) return;
  if(f.value && t.value){
    const from=new Date(f.value+'T00:00:00'), to=new Date(t.value+'T00:00:00');
    if(to>=from){
      const days=Math.round((to-from)/86400000)+1;
      out.textContent=days+' day'+(days!==1?'s':'')+(t.value<_nxDayKey(0)?' · backdated':'');
      return;
    }
  }
  out.textContent='';
}


let _reactNotifsCache=null;
let _reactNotifsCacheTime=0;
async function loadReactNotifs(){ return []; }


function checkFeedbackInvites(){ /* removed */ }

function renderTimesheetPreview(){
}

async function loadNotifications(){
  const el=document.getElementById("notifList");
  const badge=document.getElementById("notifBadge");
  const bnBadge=document.getElementById("bnNotifBadge");
  try{
    const [rows, reactNotifs] = await Promise.all([
      sbGet("leave_submissions","?staff_name=eq."+encodeURIComponent(me)+"&status=in.(approved,declined)&order=submitted_at.desc&limit=20"),
      loadReactNotifs()
    ]);
    let serverSeen = [];
    try{
      const seenRows = await sbGet('notification_seen','?staff_name=eq.'+encodeURIComponent(me)+'&notif_key=like.leave_*&limit=200');
      serverSeen = (seenRows||[]).map(function(r){ return r.notif_key.replace('leave_',''); });
    }catch(e){}
    const read=JSON.parse(localStorage.getItem("oR_"+me)||"[]");
    const allRead = read.concat(serverSeen.filter(function(id){ return !read.includes(id); }));
    if(allRead.length !== read.length) localStorage.setItem('oR_'+me, JSON.stringify(allRead));
    const unread=rows.filter(r=>!allRead.includes(r.id));
    const NOTIF_MAX_AGE = 14*24*3600*1000;
    const freshEnough = (ts)=>{ if(!ts) return true; const t=new Date(ts).getTime(); return isNaN(t) ? true : (Date.now()-t) < NOTIF_MAX_AGE; };
    let replyNotifsList=[];
    try{ replyNotifsList=[]; }catch(e){}
    let serverReplies = [];
    try{
      const r2 = await sbGet('notification_seen','?staff_name=eq.'+encodeURIComponent(me)+'&notif_key=like.reply_*&limit=200');
      serverReplies = (r2||[]).map(function(r){ return r.notif_key.replace('reply_',''); });
    }catch(e){}
    const seenRepliesList=JSON.parse(localStorage.getItem('seen_replies_'+me)||'[]');
    const allSeenReplies = seenRepliesList.concat(serverReplies.filter(function(id){ return !seenRepliesList.includes(id); }));
    if(allSeenReplies.length !== seenRepliesList.length) localStorage.setItem('seen_replies_'+me, JSON.stringify(allSeenReplies));
    const newRepliesList=replyNotifsList.filter(r=>!allSeenReplies.includes(r.id) && freshEnough(r.created_at));
    let serverReacts = [];
    try{
      const r3 = await sbGet('notification_seen','?staff_name=eq.'+encodeURIComponent(me)+'&notif_key=like.react_*&limit=200');
      serverReacts = (r3||[]).map(function(r){ return r.notif_key.replace('react_',''); });
    }catch(e){}
    const seenReacts=JSON.parse(localStorage.getItem('seen_reacts_'+me)||'[]');
    const allSeenReacts = seenReacts.concat(serverReacts.filter(function(id){ return !seenReacts.includes(id); }));
    if(allSeenReacts.length !== seenReacts.length) localStorage.setItem('seen_reacts_'+me, JSON.stringify(allSeenReacts));
    const newReactNotifs=(reactNotifs||[]).filter(function(r){return !allSeenReacts.includes(r.id) && freshEnough(r.created_at||r.reacted_at);});
    const totalUnread = unread.filter(r=>freshEnough(r.submitted_at)).length + newRepliesList.length + newReactNotifs.length;
    if(badge){badge.style.display="none";}
    if(bnBadge){bnBadge.style.display="none";}
    updateBellBadge(totalUnread);
    if(!el)return;
    if(!rows.length&&!newReactNotifs.length&&!newRepliesList.length){
      el.innerHTML='<div style="text-align:center;padding:40px 20px;"><svg width="36" height="36" viewBox="0 0 20 20" fill="#e2e8f0" style="margin:0 auto 10px;display:block;"><path d="M10 2a6 6 0 00-6 6v3.586l-.707.707A1 1 0 004 14h12a1 1 0 00.707-1.707L16 11.586V8a6 6 0 00-6-6zM10 18a3 3 0 01-3-3h6a3 3 0 01-3 3z"/></svg><div style="font-size:13px;font-weight:600;color:var(--ui-ink-2b,#475569);margin-bottom:6px;">No alerts yet</div><div style="font-size:12px;color:var(--ui-ink-4,#94a3b8);">Leave approvals and declines will appear here.</div></div>';
      return;
    }
    let replyHtml='';
    const sysSeenKey = 'sys_notif_seen_'+me;
    const sysSeen = JSON.parse(localStorage.getItem(sysSeenKey)||'[]');
    let sysSeenChanged = false;
    newRepliesList.forEach(function(r){
      const isMention = (r.body && r.body.indexOf('mentioned you')>=0) || (r.reply_body && r.reply_body.indexOf('mention')===0);
      if(isMention && !sysSeen.includes(r.id) && typeof showSystemNotification==='function'){
        const fromName = r.replier || 'Someone';
        const bodyText = (r.body || r.reply_body || '').replace(/^mentioned you: ?/i,'').replace(/^mention in (announcement|discussion): ?/i,'');
        showSystemNotification(fromName+' mentioned you', bodyText.slice(0,140), 'mention-'+r.id, 'mentions');
        sysSeen.push(r.id);
        sysSeenChanged = true;
      }
    });
    if(sysSeenChanged) localStorage.setItem(sysSeenKey, JSON.stringify(sysSeen.slice(-100)));
    newRepliesList.forEach(function(r){
      const body = (r.body || r.reply_body || '');
      const isMention = (r.body && r.body.indexOf('mentioned you')>=0) || (r.reply_body && r.reply_body.indexOf('mention')===0);
      const isTaskDone = body.indexOf('task completed:')===0 || (r.reply_id && String(r.reply_id).indexOf('taskdone_')===0);
      if(isTaskDone){
        const who = r.replier || r.replied_by || 'Someone';
        const taskTitle = body.replace(/^task completed: ?/i,'') || (r.annoucement_title||'a task');
        replyHtml+='<div style="background:var(--accent-dim);border:1px solid var(--accent-bd);border-radius:12px;padding:14px;margin-bottom:10px;cursor:pointer;" data-rid="'+r.id+'" onclick="markReplySeen(this.dataset.rid);goTo(\'tasks\');">'+
          '<div style="width:7px;height:7px;border-radius:50%;background:var(--accent);margin-bottom:8px;"></div>'+
          '<div style="font-size:13px;font-weight:700;color:var(--accent-text);margin-bottom:4px;">\u2713 Task completed</div>'+
          '<div style="font-size:12.5px;color:var(--ui-ink-2b,#475569);">'+who+' completed a task you shared</div>'+
          '<div style="font-size:11px;color:var(--ui-ink-4,#94a3b8);margin-top:4px;font-style:italic;">'+taskTitle.slice(0,80)+(taskTitle.length>=80?'...':'')+'</div>'+
          '</div>';
        return;
      }
      const heading = isMention ? 'Mentioned you' : 'New reply';
      const bodyText = body.replace(/^mentioned you: ?/i,'').replace(/^mention in (announcement|discussion): ?/i,'');
      const subText = isMention
        ? r.replier + ' mentioned you'
        : r.replier + ' replied to your discussion';
    });
    if(newRepliesList.length){
      const allReplyIds=replyNotifsList.map(r=>r.id);
      localStorage.setItem('seen_replies_'+me,JSON.stringify(allReplyIds));
    }

    let reactHtml='';
    newReactNotifs.forEach(function(r){
      reactHtml+='<div style="background:#fdf4ff;border:1px solid #e9d5ff;border-radius:12px;padding:14px;margin-bottom:10px;cursor:pointer;" data-rid="'+r.id+'" data-target-id="'+(r.target_id||'')+'" data-target-type="'+(r.target_type||'')+'" onclick="markReactSeen(this.dataset.rid);">'+
        '<div style="font-size:13px;font-weight:700;color:#7c3aed;margin-bottom:4px;">'+r.emoji+' Reaction on your post</div>'+
        '<div style="font-size:12.5px;color:var(--ui-ink-2b,#475569);">'+esc(r.staff_name)+' reacted to your '+(r.target_type==='disc'?'discussion':'announcement')+'</div>'+
        '<div style="font-size:11px;color:var(--ui-ink-4,#94a3b8);margin-top:4px;">'+fmtF(r.created_at)+'</div>'+
        '</div>';
    });
    if(newReactNotifs.length){
      const allReactIds=(reactNotifs||[]).map(function(r){return r.id;});
      localStorage.setItem('seen_reacts_'+me,JSON.stringify(allReactIds));
      newReactNotifs.forEach(function(r){
        if(typeof markNotifReadEverywhere === 'function') markNotifReadEverywhere('react_'+r.id);
      });
    }
    const unreadLeave = rows.filter(r => !read.includes(r.id));
    if(!unreadLeave.length && !newReactNotifs.length && !newRepliesList.length){
      el.innerHTML='<div style="text-align:center;padding:40px 20px;"><svg width="36" height="36" viewBox="0 0 20 20" fill="#e2e8f0" style="margin:0 auto 10px;display:block;"><path d="M10 2a6 6 0 00-6 6v3.586l-.707.707A1 1 0 004 14h12a1 1 0 00.707-1.707L16 11.586V8a6 6 0 00-6-6zM10 18a3 3 0 01-3-3h6a3 3 0 01-3 3z"/></svg><div style="font-size:13px;font-weight:600;color:var(--ui-ink-2b,#475569);margin-bottom:6px;">All caught up</div><div style="font-size:12px;color:var(--ui-ink-4,#94a3b8);">No new notifications.</div></div>';
      return;
    }
    el.innerHTML=replyHtml+reactHtml+unreadLeave.map(r=>{
      const isApproved=r.status==="approved";
      const bg=isApproved?"var(--accent-dim)":"#fef2f2";
      const border=isApproved?"var(--accent-bd)":"#fecaca";
      const titleColor=isApproved?"var(--accent-text)":"#dc2626";
      const title=isApproved?"Leave Approved":"Leave Declined";
      return '<div class="notif-item" style="background:'+bg+';border:1px solid '+border+';border-radius:12px;padding:14px;margin-bottom:10px;cursor:pointer;" onclick="goTo(\'schedule\');setTimeout(function(){showSchedTab(\'leave\');},120);">'+
        '<div style="width:7px;height:7px;border-radius:50%;background:'+(isApproved?"var(--accent)":"#dc2626")+';margin-bottom:8px;"></div>'+
        '<div style="font-size:13px;font-weight:700;color:'+titleColor+';margin-bottom:4px;">'+title+'</div>'+
        '<div style="font-size:12.5px;color:var(--ui-ink-2b,#475569);">'+fmtF(r.from_date)+' \u2013 '+fmtF(r.to_date)+(r.reason?' \u00b7 '+r.reason:'')+'</div>'+
        (r.status==="declined"&&r.decline_reason?'<div style="font-size:12px;color:#dc2626;margin-top:6px;"><strong>Reason:</strong> '+esc(r.decline_reason)+'</div>':'')+
        '<div style="font-size:11px;color:var(--ui-ink-4,#94a3b8);margin-top:6px;">'+fmtF(r.submitted_at)+'</div>'+
        '</div>';
    }).join("");

    if(unreadLeave.length){
      const allLeaveIds = rows.map(r=>r.id);
      localStorage.setItem('oR_'+me, JSON.stringify(allLeaveIds));
      unreadLeave.forEach(function(r){
        if(typeof markNotifReadEverywhere === 'function') markNotifReadEverywhere('leave_'+r.id);
      });
    }
    if(newRepliesList.length){
      const allReplyIds = replyNotifsList.map(r=>r.id);
      localStorage.setItem('seen_replies_'+me, JSON.stringify(allReplyIds));
      newRepliesList.forEach(function(r){
        if(typeof markNotifReadEverywhere === 'function') markNotifReadEverywhere('reply_'+r.id);
      });
    }
    if(newReactNotifs.length){
      const allReactIds = (reactNotifs||[]).map(r=>r.id);
      localStorage.setItem('seen_reacts_'+me, JSON.stringify(allReactIds));
    }
    setTimeout(function(){ updateBellBadge(0); }, 50);
  }catch(e){console.warn(e);if(el)el.innerHTML='<div style="color:#dc2626;text-align:center;padding:16px;font-size:13px;">Could not load alerts.</div>';}
}

async function markAllNotificationsRead(silent){
  try{
    const postSeen = async (key)=>{
      try{ await fetch(SB+'/rest/v1/notification_seen?on_conflict=staff_name,notif_key',{
        method:'POST',
        headers:{'apikey':KEY,'Authorization':'Bearer '+KEY,'Content-Type':'application/json','Prefer':'resolution=merge-duplicates'},
        body:JSON.stringify({staff_name:me, notif_key:key})
      }); }catch(e){}
    };
    try{
      const rows = await sbGet("leave_submissions","?staff_name=eq."+encodeURIComponent(me)+"&status=in.(approved,declined)&limit=200");
      const ids = (rows||[]).map(r=>r.id);
      const cur = JSON.parse(localStorage.getItem("oR_"+me)||"[]");
      for(const id of ids){ if(!cur.includes(id)) cur.push(id); await postSeen('leave_'+id); }
      localStorage.setItem("oR_"+me, JSON.stringify(cur));
    }catch(e){}
    try{
      const rows = [];
      const ids = (rows||[]).map(r=>r.id);
      const cur = JSON.parse(localStorage.getItem('seen_replies_'+me)||'[]');
      for(const id of ids){ if(!cur.includes(id)) cur.push(id); await postSeen('reply_'+id); }
      localStorage.setItem('seen_replies_'+me, JSON.stringify(cur));
    }catch(e){}
    try{
      const reacts = (typeof loadReactNotifs==='function') ? await loadReactNotifs() : [];
      const ids = (reacts||[]).map(r=>r.id);
      const cur = JSON.parse(localStorage.getItem('seen_reacts_'+me)||'[]');
      for(const id of ids){ if(!cur.includes(id)) cur.push(id); await postSeen('react_'+id); }
      localStorage.setItem('seen_reacts_'+me, JSON.stringify(cur));
    }catch(e){}
    if(typeof _reactNotifsCache !== 'undefined'){ try{ _reactNotifsCache=null; }catch(e){} }
    updateBellBadge(0);
    if(typeof NotifManager!=='undefined' && NotifManager.markAllRead) NotifManager.markAllRead();
    if(typeof loadNotifications === 'function') loadNotifications();
    if(typeof loadNotifDrop === 'function'){ loadNotifDrop('notifDropList'); loadNotifDrop('mhNotifDrop'); }
    closeAllNotifDrops();
    if(!silent) showToast('All notifications marked as read');
  }catch(e){console.warn('markAllNotificationsRead',e);}
}


let myCanEditAvail=true;
let myIsAdmin=false;
let myIsShiftAdmin=false;
let myHasShiftops=false;
let adminHasSetAvail=false;

async function loadMySettings(){
  try{
    const rows=await sbGet("staff_settings","?name=eq."+encodeURIComponent(me));
    try{ const _ap=await sbGet('app_access','?app=eq.shiftops&staff_name=eq.'+encodeURIComponent(me)+'&select=app&limit=1'); myHasShiftops=!!(_ap&&_ap.length); }catch(e){ myHasShiftops=false; }
    if(rows&&rows.length){
      myIsAdmin=rows[0].is_hub_admin===true;
      myIsShiftAdmin=rows[0].is_shift_admin===true;
      myCanEditAvail=myIsAdmin?true:(rows[0].can_edit_avail!==false);
      adminHasSetAvail=true;
      if(typeof maybeShowGeofenceAdjuster === 'function') maybeShowGeofenceAdjuster();
      if(typeof nxEarlyAdminInit === 'function') nxEarlyAdminInit();
      try{
        document.querySelectorAll('[data-admin-only]').forEach(function(el){ el.style.display = myIsAdmin ? '' : 'none'; });
      }catch(e){}
      try{
        var _rpActive=['page-myreports','page-myhours'].some(function(id){ var p=document.getElementById(id); return p && p.classList.contains('active'); });
        if(_rpActive && typeof initReportsPage==='function'){ initReportsPage(); }
      }catch(e){}
    }else{
      myIsAdmin=false;
      myCanEditAvail=true;
    }
  }catch(e){
    myIsAdmin=false;
    myCanEditAvail=true;
  }
  /* Admin/team flags are known now: show or hide Manager Tools and Team Report. */
  window._nxFlagsLoaded = true;
  try{ if(typeof nxUpdateReportNav === 'function') nxUpdateReportNav(); }catch(e){}

  const locked=adminHasSetAvail&&!myCanEditAvail;
  if(locked){
    document.getElementById("availLock").style.display="block";
    document.getElementById("availLock").textContent="Your availability has been locked by your manager.";
    document.getElementById("availBtnArea").style.display="none";
  }else{
    document.getElementById("availLock").style.display="none";
    document.getElementById("availBtnArea").style.display="block";
  }

  const navAdmin=document.getElementById("nav-admin");
  if(navAdmin)navAdmin.style.display=myIsAdmin?"flex":"none";
  const bnAdmin=document.getElementById("bn-admin");
  if(bnAdmin){
    bnAdmin.style.display=myIsAdmin?"flex":"none";
  }

  const adminTab=document.getElementById("ptab-adminpanel");
  if(adminTab)adminTab.style.display=myIsAdmin?"block":"none";

  const hbc=document.getElementById("homeBdayCard");if(hbc)hbc.style.display="block";
  setTimeout(()=>loadBirthdays(),100);
}








document.fonts.ready.then(function(){
  document.body.classList.add('ready');
  var splash = document.getElementById('splash');
  if(splash){
    splash.classList.add('fade');
    setTimeout(async function(){
      splash.style.display='none';
      if(await checkResetLink()){ /* landed on set-new-password from an email link */ }
      else if(await restoreAuthSession() || (!AUTH_ONLY_MODE && loadMe())){
        enterHub();
      }else{
        try{ sessionStorage.removeItem('ou'); }catch(e){}
        document.getElementById('authLayer').style.display='flex';
        showAuth('login');
      }
    }, 280);
  } else {
    (async function(){
      if(await checkResetLink()){ return; }
      if(await restoreAuthSession() || (!AUTH_ONLY_MODE && loadMe())){enterHub();}
      else{try{ sessionStorage.removeItem('ou'); }catch(e){} document.getElementById('authLayer').style.display='flex'; showAuth('login');}
    })();
  }
});




(function(){
  if(window.innerWidth <= 700 && localStorage.getItem('sb_mobile_hidden') === '1'){
    const sb = document.querySelector('.sidebar');
    if(sb) sb.classList.add('sb-hidden');
  }
})();


let _bannerTimer = null;

const _bannerFiredThisSession = new Set();
function showBanner(text, sub, type){
  return;
  const sig = String(text)+':'+String(sub);
  if(_bannerFiredThisSession.has(sig)) return;
  _bannerFiredThisSession.add(sig);

  const el=document.getElementById('notifBanner');
  const inner=document.getElementById('notifBannerInner');
  const textEl=document.getElementById('notifBannerText');
  const subEl=document.getElementById('notifBannerSub');
  if(!el)return;
  textEl.textContent=text;
  subEl.textContent=sub||'';
  inner.className='notif-banner-inner'+(type?' '+type:'');
  el.classList.add('show');
  clearTimeout(_bannerTimer);
  _bannerTimer=setTimeout(hideBanner, 5000);
}

function hideBanner(){
  const el=document.getElementById('notifBanner');
  if(el)el.classList.remove('show');
}

async function checkNewDiscussions(){ /* discussions retired */ }



/* ── Work allocation ─────────────────────────────────────────────────────
   Typed in ShiftOps as "Duty - Name & Name", one line each. It shows on the person's shift card
   (and as its own day row when they are named but have no shift of their own). Only for published weeks. */

function _waParse(body){
  /* "Front Desk - Baruna & Anurag" -> {role, names}. Lines with no separator keep names empty. */
  return String(body||'').split(/\r?\n/).map(function(l){return l.trim();}).filter(Boolean).map(function(l){
    var m=l.match(/^(.+?)\s*(?:[-–—:])\s+(.+)$/);
    if(!m) return {role:l,names:[],raw:l};
    var names=m[2].split(/\s*(?:&|,|\/|\+|\band\b)\s*/i).map(function(n){return n.trim();}).filter(Boolean);
    return {role:m[1].trim(),names:names,raw:l};
  });
}
function _waSame(a,b){
  a=String(a||'').trim().toLowerCase(); b=String(b||'').trim().toLowerCase();
  if(!a||!b) return false; if(a===b) return true;
  if(a.length<5||b.length<5||Math.abs(a.length-b.length)>1) return false;
  /* one typo allowed (Supria / Supriya) */
  var i=0; while(i<a.length&&i<b.length&&a[i]===b[i]) i++;
  if(a.length===b.length) return a.slice(i+1)===b.slice(i+1);
  var s=a.length<b.length?a:b, L=a.length<b.length?b:a;
  return s.slice(i)===L.slice(i+1);
}

function _waMyDuties(body){
  const first=String(me||'').trim().split(/\s+/)[0]||'';
  const out=[];
  _waParse(body).forEach(function(it){
    if(it.names.some(function(n){ return _waSame(n,first) || _waSame(n,String(me||'').trim()); })){
      out.push({role:it.role, with:it.names.filter(function(n){ return !_waSame(n,first) && !_waSame(n,String(me||'').trim()); })});
    }
  });
  return out;
}
/* Loads the next 14 days of allocations into window._waDays ({date:{work,available,note}}). Never throws. */
async function _waLoadData(){
  try{
    const d0=new Date(); d0.setHours(0,0,0,0);
    const iso=function(d){ return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); };
    const to=new Date(d0); to.setDate(to.getDate()+13);
    const rows=await sbGet('work_allocations','?team=eq.Enrolment&alloc_date=gte.'+iso(d0)+'&alloc_date=lte.'+iso(to)+'&select=alloc_date,section,body&order=alloc_date.asc');
    /* Not sent to staff until that week's roster is published. If the publish list can't be read, show nothing. */
    const pub=await _publishedWeeks();
    const days={};
    (rows||[]).forEach(function(r){
      if(!pub || !pub.has(_weekMonISO(r.alloc_date))) return;
      (days[r.alloc_date]=days[r.alloc_date]||{})[r.section]=r.body||'';
    });
    window._waDays=days;
  }catch(e){ console.warn('_waLoadData',e); window._waDays=window._waDays||{}; }
}
/* The allocation for one day, drawn inside that day's shift card: your duties as chips, then a "Team for the day" digest. */
function _waDayHtml(date){
  const d=(window._waDays||{})[date]; if(!d) return '';
  const mine=_waMyDuties(d.work), all=_waParse(d.work);
  const lab={available:'Available',note:'Notes'};
  let h='<div style="margin-top:10px;">';
  mine.forEach(function(m){
    h+='<div style="font-size:14px;font-weight:800;padding:7px 11px;margin:3px 0;border-radius:9px;background:rgba(0,113,227,.10);">'+esc(m.role)+
      (m.with.length?'<span style="font-weight:600;color:var(--ui-ink-3,#64748b);"> · with '+esc(m.with.join(' & '))+'</span>':'')+'</div>';
  });
  if(all.length || (d.available||'').trim() || (d.note||'').trim()){
    h+='<details style="margin-top:6px;"><summary style="font-size:12px;font-weight:700;color:var(--ui-ink-3,#64748b);cursor:pointer;">Team for the day</summary>';
    all.forEach(function(it){
      const you=mine.some(function(m){ return m.role===it.role; });
      h+='<div style="display:flex;justify-content:space-between;gap:12px;font-size:13px;padding:3px 0;'+(you?'font-weight:800;':'')+'"><span>'+esc(it.role)+'</span><span style="text-align:right;color:var(--ui-ink-3,#64748b);">'+esc(it.names.join(' & '))+'</span></div>';
    });
    ['available','note'].forEach(function(k){
      const b=(d[k]||'').trim(); if(!b) return;
      h+='<div style="font-size:10.5px;font-weight:800;letter-spacing:.5px;text-transform:uppercase;color:var(--ui-ink-3,#64748b);margin:10px 0 2px;">'+lab[k]+'</div><div style="font-size:13px;line-height:1.55;white-space:pre-wrap;">'+esc(b)+'</div>';
    });
    h+='</details>';
  }
  return h+'</div>';
}


/* Moved here from dialtrac.js when the Call Log was removed (Dec 20): the Home housekeeping card still needs it. */
/* ══════════════ HOUSEKEEPING DUTY ══════════════
   ShiftOps builds the roster; Nexus is where staff actually live, so this
   surfaces their own duty and lets them tick it off. Read-only apart from
   the done flag — reassignment stays an admin action in ShiftOps.
   ────────────────────────────────────────────────────────────────── */

let _hkDuty = null;   // the row for today/next class day, or null

// Mirrors HK_TASKS in ShiftOps. Plain labels only — Nexus displays the job,
// it never assigns one.
const HK_TASK_LABEL = {
  chairs:    'Chairs, boards, papers & pens',
  equipment: "Bed lifter & trainer's table",
  waterbin:  'Water & lollies \u2014 and bring the bin back from Evershine',
  water:     'Water & lollies',
  speak:     'Speak to the class'
};

/** Sydney date as yyyy-mm-dd, built from local parts (never toISOString). */
function _hkToday(){
  const d=new Date();
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
}

async function loadHousekeepingDuty(){
  const card=document.getElementById('hkCard');
  if(!card) return;
  const who = window.me || me;
  if(!who){ card.style.display='none'; return; }

  let rows=[];
  try{
    // Today and the next few class days. Past duties aren't shown — a card
    // for something that has already been and gone is just noise.
    rows = await sbGet('housekeeping_roster',
      '?select=*&staff_name=eq.'+encodeURIComponent(who)+
      '&duty_date=gte.'+_hkToday()+'&order=duty_date.asc&limit=3');
  }catch(e){ console.warn('hk duty', e); card.style.display='none'; return; }

  if(!rows.length){ _hkDuty=null; card.style.display='none'; return; }

  // Only show days the manager has PUBLISHED in ShiftOps. Housekeeping is
  // auto-generated and then corrected by hand, so an unpublished day is still
  // being shuffled — showing it means someone is told they're on chairs, then
  // told they aren't. Fails OPEN: if the publish table can't be read we show
  // the duty rather than silently hiding a real one.
  try{
    const dates = rows.map(r => r.duty_date);
    const pub = await sbGet('housekeeping_published',
      '?select=duty_date&duty_date=in.('+dates.join(',')+')');
    if(pub){
      const ok = new Set(pub.map(p => p.duty_date));
      rows = rows.filter(r => ok.has(r.duty_date));
      if(!rows.length){ _hkDuty=null; card.style.display='none'; return; }
    }
  }catch(e){ console.warn('hk publish gate — showing anyway', e); }

  const duty=rows.find(r=>!r.done) || rows[0];
  _hkDuty=duty;

  const isToday = duty.duty_date === _hkToday();
  const when = isToday ? 'today'
             : new Date(duty.duty_date+'T00:00:00')
                 .toLocaleDateString('en-AU',{weekday:'long', day:'numeric', month:'short'});

  const icon=document.getElementById('hkIcon');
  const title=document.getElementById('hkTitle');
  const sub=document.getElementById('hkSub');

  const taskBox=document.getElementById('hkTask');
  const isHead = duty.team === 'Head';

  if(duty.done){
    icon.style.background='rgba(16,185,129,.12)';
    icon.style.color='#047857';
    title.textContent='Housekeeping done';
    title.style.color='#047857';
    sub.textContent='Thanks — your turn is recorded.';
    if(taskBox) taskBox.style.display='none';   // nothing left to read
  }else{
    icon.style.background = isToday ? 'rgba(217,119,6,.13)' : 'var(--accent-dim)';
    icon.style.color      = isToday ? '#b45309' : 'var(--accent-text)';
    title.textContent = isToday ? 'Housekeeping — your turn today'
                                : 'Housekeeping — '+when;
    title.style.color='';
    // The head oversees; everyone else gets a specific job below.
    sub.textContent = isHead
      ? ('You\u2019re overseeing this session'+(isToday?'.':' — you\u2019ll be reminded on the day.'))
      : ('Be around for the students during the session, then cleanup at the end. '+
         (isToday ? 'Your turn is recorded once it\u2019s signed off.'
                  : 'You\u2019ll be reminded on the day.'));

    // Show the ONE job they've been given, not the whole list. A roster row
    // created before task assignment existed has no task, so the box stays
    // hidden rather than rendering an empty panel.
    if(taskBox){
      const label = HK_TASK_LABEL[duty.task];
      if(label && !isHead){
        taskBox.textContent = 'Your job: ' + label;
        taskBox.style.background = 'var(--accent-dim)';
        taskBox.style.color = 'var(--accent-text)';
        taskBox.style.display = '';
      }else{
        taskBox.style.display = 'none';
      }
    }
  }
  card.style.display='';

  // Notify once per duty, not on every page load.
  if(!duty.done && isToday && typeof NotifManager !== 'undefined'){
    const key='hk_notified_'+duty.id;
    if(!localStorage.getItem(key)){
      localStorage.setItem(key,'1');
      NotifManager.push({
        id:'hk-'+duty.id,
        type:'housekeeping',
        title:'Housekeeping duty today',
        body:'You\u2019re on the class housekeeping roster. Tick it off once done.',
        ts:Date.now(),
        link:'home'
      });
    }
  }
}
