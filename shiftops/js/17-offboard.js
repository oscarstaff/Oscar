// ── Offboarding: pick a staff member's last day, email them, and the database removes their access at 9 pm that day ──
// Needs scripts/sql/staff-offboarding.sql and, for the email, scripts/payroll-mail-offboard.gs in the mail script that sends the shift and leave emails. Until the table is there, or for anyone who is not a hub admin, nothing here shows.
const OFB={on:false,p:null,by:{}};
const ofbOn=function(){ return OFB.on&&_hrAdmin(); };
const ofbOf=function(s){ return ofbOn()?OFB.by[_normName(_hrFull(s))]||null:null; };
const ofbLong=function(iso){ return _hrDate(iso).toLocaleDateString('en-AU',{weekday:'long',day:'numeric',month:'long',year:'numeric'}); };
const ofbShort=function(iso){ return _hrDay(iso,{day:'numeric',month:'short'}); };
/* the password, typed for this one job: the sign-in service checks it and gives a short sign-in of its own, which the database and the mail script ask for. It is thrown away afterwards; the person's own sign-in is not touched. */
async function ofbPass(pw){
  if(!pw) throw new Error('Type your Nexus password to confirm.');
  try{ await _soFreshTok(); }catch(e){}
  let mail=''; try{ let p=_soTok().split('.')[1].replace(/-/g,'+').replace(/_/g,'/'); while(p.length%4) p+='='; mail=JSON.parse(atob(p)).email||''; }catch(e){}
  if(!mail) throw new Error('Your session has ended. Open Oprs EMS again from Nexus.');
  let r,j=null; try{ r=await (window._soRawFetch||fetch)(SUPABASE_URL+'/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:SUPABASE_KEY,'Content-Type':'application/json'},body:JSON.stringify({email:mail,password:pw})}); j=await r.json(); }catch(e){}
  if(r&&r.ok&&j&&j.access_token) return j.access_token;
  throw new Error(!r?'Could not reach the sign-in service. Check your connection and try again.':r.status===429?'Too many tries. Wait a few minutes, then try again.':r.status>=500?'The sign-in service did not answer. Try again.':'That password is not right.');
}
function ofbPassEnd(tok){ if(tok) try{ (window._soRawFetch||fetch)(SUPABASE_URL+'/auth/v1/logout?scope=local',{method:'POST',headers:{apikey:SUPABASE_KEY,Authorization:'Bearer '+tok}}).catch(function(){}); }catch(e){} }   /* scope local: only this short sign-in ends */
async function ofbCall(path,body,tok){
  if(!tok) try{ await _soFreshTok(); }catch(e){}
  const r=await (tok?window._soRawFetch||fetch:fetch)(SUPABASE_URL+path,{method:body?'POST':'GET',headers:{apikey:SUPABASE_KEY,Authorization:'Bearer '+(tok||_soTok()),'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
  const t=await r.text(); let j=null; try{ j=t?JSON.parse(t):null; }catch(e){}
  if(!r.ok){ const e=new Error((j&&j.message)||'The database did not answer (error '+r.status+'). Try again.'); e.status=r.status; throw e; } return j;
}
async function ofbLoad(){
  const rows=await ofbCall('/rest/v1/staff_offboarding?status=eq.scheduled&select=id,staff_name,last_day,note,created_by,emailed_at,emailed_to,email_day,last_error');
  OFB.by={}; rows.forEach(function(r){ OFB.by[_normName(r.staff_name)]=r; });
}
function ofbReady(){
  if(OFB.p) return OFB.p;
  return OFB.p=(async function(){
    let hub=''; try{ hub=sessionStorage.getItem('so_is_admin')||''; }catch(e){}
    if(hub!=='1'||!_soTokAlive()){ OFB.p=null; return false; }
    try{ await ofbLoad(); OFB.on=true; ofbRedraw(); return true; }catch(e){ if(e.status!==404&&e.status!==403) OFB.p=null; return false; }
  })();
}
function ofbRedraw(){ try{ renderStaffList(); }catch(e){} if(_epStaff) _epRenderHeader(); }
/* the button on the profile, and the tag beside a name */
function ofbTag(s){ const r=ofbOf(s); return r?' <span class="ofb-tag'+(r.last_error?' bad':'')+'">'+(r.last_error?'Not removed':'Leaving '+ofbShort(r.last_day))+'</span>':''; }
function ofbBtn(s){ return !ofbOn()||_ofbMe(s)?'':'<button type="button" class="btn btn-ghost ofb-btn" onclick="ofbOpen('+s.id+')">'+(ofbOf(s)?'Offboarding':'Offboard')+'</button>'; }
const _ofbMe=function(s){ let me=''; try{ me=sessionStorage.getItem('so_me')||''; }catch(e){} return _normName(me)===_normName(_hrFull(s)); };

/* sent by the payroll Gmail, through the same mail script as the shift and leave emails */
async function ofbSend(o,tok){
  let j=null; try{ const r=await fetch(MAIL_EXEC_URL,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(Object.assign({action:'sendOffboardEmail',sbAccessToken:tok},o))}); j=JSON.parse(await r.text()); }catch(e){}
  if(j&&j.ok===true) return j;
  throw new Error(!j?'The payroll Gmail did not answer, so check its Sent folder before trying again.':j.message||(/^(bad token|unknown action)$/i.test(j.error||'')?'The payroll mail script has not been updated for this yet.':'The payroll Gmail did not accept it.'));
}
/* the email, before anyone changes it */
function ofbMail(first,day,sender){
  return {subject:'Your last day at Oscars Training Centre',body:'Dear '+first+',\n\nThis is to confirm that your last day with Oscars Training Centre is '+ofbLong(day)+'.\n\nYour Nexus login will stop working at 9 pm that day, and so will your access to Yatra and Oprs EMS.\n\nBefore then, please:\n* Clock in and out of your remaining shifts as usual.\n* Save a copy of your hours from Nexus if you would like to keep one.\n* Hand over any unfinished work to your team lead.\n* Return any keys, devices or other items that belong to the centre.\n\nIf you have any questions, please reply to this email.\n\nThank you for your work with us. We wish you all the best.\n\nKind regards,\n'+(sender?sender+'\n':'')+'Oscars Training Centre'};
}
async function ofbOpen(id){
  const s=staff.find(function(x){ return x.id===id; }); if(!s||!ofbOn()) return;
  const name=_hrFull(s), t=_todayIsoSydney(), was=ofbOf(s), mail=/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s.email||'')&&!/\.local$/i.test(s.email)?s.email:'', back=document.activeElement;
  let sender=''; try{ sender=(sessionStorage.getItem('so_me')||'').trim(); }catch(e){}
  const w=document.createElement('div'); w.className='so-dlg-back'; w.id='ofbDlg';
  w.innerHTML='<div class="so-dlg ofb" role="dialog" aria-modal="true" aria-labelledby="ofbT"><div class="so-dlg-t" id="ofbT">Offboard '+_hrE(name)+'</div>'+
    (was&&was.last_error?'<p class="hr-err">They were not removed: '+_hrE(was.last_error)+'</p>':'')+
    '<label class="hr-f"><span>Last day</span><input class="form-input" type="date" id="ofbDay" min="'+t+'" max="'+_hrAdd(t,366)+'" value="'+(was?was.last_day:'')+'"></label>'+
    '<div class="ofb-what" id="ofbWhat" aria-live="polite"></div>'+
    '<label class="ofb-ck"><input type="checkbox" id="ofbSend"'+(mail&&!was?' checked':'')+(mail?'':' disabled')+'> <span>'+(mail?'Email '+_hrE(mail)+' from the payroll Gmail':'No email address on their profile')+(was&&was.emailed_at?'<small>Already sent '+_epAgo(was.emailed_at).toLowerCase()+(was.email_day!==was.last_day?', with a different date':'')+'</small>':'')+'</span></label>'+
    '<div id="ofbMail"><label class="hr-f"><span>Subject</span><input class="form-input" id="ofbSub" maxlength="200"></label><label class="hr-f"><span>Message</span><textarea class="form-input" id="ofbBody" rows="13" maxlength="7900"></textarea></label></div>'+
    '<label class="hr-f ofb-pw"><span>Your Nexus password</span><input class="form-input" type="password" id="ofbPw" autocomplete="current-password" maxlength="200" placeholder="Type it to confirm"></label>'+
    '<div class="hr-err" id="ofbErr" role="alert" hidden></div>'+
    '<div class="so-dlg-f">'+(was?'<button type="button" class="btn btn-ghost ofb-stop" id="ofbStop">They are staying</button>':'')+'<button type="button" class="btn btn-ghost" id="ofbX">Close</button><button type="button" class="btn so-dlg-danger" id="ofbGo" disabled></button></div></div>';
  document.body.append(w);
  const q=function(k){ return w.querySelector('#'+k); }, day=q('ofbDay'), sub=q('ofbSub'), txt=q('ofbBody'), send=q('ofbSend'), go=q('ofbGo'), pw=q('ofbPw'), err=q('ofbErr'); let auto={subject:'',body:''}, busy=false, shifts=null;
  const close=function(){ if(busy) return; document.removeEventListener('keydown',key,true); w.remove(); try{ if(back&&back.isConnected) back.focus({preventScroll:true}); }catch(e){} };
  const key=function(e){ if(document.querySelectorAll('.so-dlg-back').length>1) return; if(e.key==='Escape'){ e.preventDefault(); e.stopPropagation(); close(); }
    else if(e.key==='Tab'){ const l=[...w.querySelectorAll('input,textarea,button')].filter(function(x){ return !x.disabled&&x.offsetParent; }), i=l.indexOf(document.activeElement); if(e.shiftKey?i<=0:i===l.length-1){ e.preventDefault(); l[e.shiftKey?l.length-1:0].focus(); } } };
  document.addEventListener('keydown',key,true);
  const ok=function(){ const d=day.value; return /^\d{4}-\d{2}-\d{2}$/.test(d)&&d>=t&&d<=_hrAdd(t,366); };
  const paint=function(){
    const d=day.value, good=ok(); err.hidden=true; go.disabled=!good||busy; go.textContent=send.checked?'Set date and send email':'Set date'; q('ofbMail').hidden=!send.checked||!good;
    if(good){ const m=ofbMail(s.first,d,sender); if(sub.value===auto.subject) sub.value=m.subject; if(txt.value===auto.body) txt.value=m.body; else if(auto.body&&txt.value.includes(ofbLong(auto.day))) txt.value=txt.value.split(ofbLong(auto.day)).join(ofbLong(d)); auto={subject:m.subject,body:m.body,day:d}; }
    const after=shifts&&good?shifts.filter(function(x){ return x.shift_date>d; }).length:0;
    q('ofbWhat').innerHTML=!good?(d?'Pick today or a later date, up to 12 months away.':'They can keep working until 9 pm on their last day.'):'<b>At 9 pm on '+ofbLong(d)+'</b> their login is deleted. That removes Nexus, Yatra and Oprs EMS.'+(after?' '+after+(after===1?' shift':' shifts')+' after that day will come off the roster.':'')+' Hours, leave, pay and their Yatra work are kept.';
  };
  day.oninput=send.onchange=paint; q('ofbX').onclick=close; w.onmousedown=function(e){ if(e.target===w&&txt.value===auto.body) close(); };
  const bad=function(e){ err.textContent=e.message; err.hidden=false; if(/password/i.test(e.message)){ pw.focus(); pw.select(); } };
  pw.onkeydown=function(e){ if(e.key==='Enter'&&!go.disabled){ e.preventDefault(); go.click(); } };
  const work=async function(f){ if(busy) return; busy=true; go.disabled=true; err.hidden=true; try{ return await f(); } finally { busy=false; if(w.isConnected) go.disabled=!ok(); } };
  if(q('ofbStop')) q('ofbStop').onclick=function(){ work(async function(){
    if(!pw.value){ bad(new Error('Type your Nexus password to confirm.')); return; }
    if(!await soConfirm('Keep '+name+'?','Their login will not be removed.'+(was.emailed_at?' They have already been emailed about their last day, so let them know.':''),'Yes, they are staying')) return;
    let tok=''; try{ tok=await ofbPass(pw.value); await ofbCall('/rest/v1/rpc/staff_offboard_cancel',{p_id:was.id},tok); await ofbLoad(); busy=false; close(); ofbRedraw(); showToast('Offboarding cancelled'); }catch(e){ bad(e); } finally{ ofbPassEnd(tok); }
  }); };
  go.onclick=function(){ work(async function(){
    const d=day.value, mailIt=send.checked; if(!ok()) return;
    if(mailIt&&(!sub.value.trim()||txt.value.trim().length<20)){ bad(new Error('The subject and message cannot be empty.')); return; }
    if(mailIt&&!txt.value.includes(_hrDate(d).toLocaleDateString('en-AU',{day:'numeric',month:'long'}))&&!await soConfirm('Check the date','The email does not say '+ofbLong(d)+'. Send it anyway?','Send anyway')) return;
    if(!pw.value){ bad(new Error('Type your Nexus password to confirm.')); return; }
    if(d===t&&!await soConfirm('Remove '+name+' tonight?','Their login will be deleted at 9 pm today, or within 15 minutes if it is already past 9 pm. This cannot be undone.','Yes, tonight',true)) return;
    go.textContent=mailIt?'Sending…':'Saving…'; let rid=null, tok='';
    try{ tok=await ofbPass(pw.value); rid=await ofbCall('/rest/v1/rpc/staff_offboard_set',{p_staff:name,p_last_day:d,p_note:null},tok); }catch(e){ ofbPassEnd(tok); paint(); bad(e); return; }
    let sent=null; if(mailIt){ try{ sent=await ofbSend({id:rid,subject:sub.value.trim(),body:txt.value.trim()},tok); }catch(e){ sent=e; } }
    ofbPassEnd(tok);
    try{ await ofbLoad(); }catch(e){} busy=false; close(); ofbRedraw();
    if(sent instanceof Error) soSay('The last day is set to '+ofbLong(d)+', but the email could not be confirmed. '+sent.message+' Open Offboarding to try again.','Email problem');
    else showToast(mailIt?'Last day set, and '+s.first+' has been emailed':'Last day set to '+ofbShort(d));
  }); };
  paint(); day.focus({preventScroll:true});
  try{ shifts=await hrAll('roster_shifts?select=shift_date&staff_name=eq.'+encodeURIComponent(name)+'&shift_date=gt.'+t+'&order=shift_date.asc'); if(w.isConnected) paint(); }catch(e){}
}
