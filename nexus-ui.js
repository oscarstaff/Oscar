const NEXUS_THEMES = [
  {id:'nexus',    name:'Nexus',    sub:'Deep green, clean lines', swatch:'linear-gradient(135deg,#071D0E,#34D399)'},
  {id:'light',    name:'Original', sub:'Soft grey',      swatch:'linear-gradient(135deg,#f5f5f7,#0b7a5c)'},
  {id:'warm',     name:'Warm',     sub:'Amber & cream',  swatch:'linear-gradient(135deg,#fdf6ee,#f5b45a)'},
  {id:'ocean',    name:'Ocean',    sub:'Calm blues',     swatch:'linear-gradient(135deg,#eef6fb,#38b6de)'},
  {id:'rose',     name:'Rose',     sub:'Soft pink',      swatch:'linear-gradient(135deg,#fdf2f6,#db2777)'},
  {id:'lilac',    name:'Lilac',    sub:'Soft lavender',  swatch:'linear-gradient(135deg,#f4f2fb,#7c5cd6)'},
  {id:'midnight', name:'Midnight', sub:'Deep violet',    swatch:'linear-gradient(135deg,#070b14,#8b5cf6)'},
  {id:'graphite', name:'Graphite', sub:'Neutral charcoal', swatch:'linear-gradient(135deg,#141517,#6786b4)'},
  {id:'evergreen',name:'Evergreen',sub:'Forest night',   swatch:'linear-gradient(135deg,#131916,#569f7d)'},
  {id:'ember',    name:'Ember',    sub:'Warm coals',     swatch:'linear-gradient(135deg,#191512,#b6744d)'},
  {id:'plum',     name:'Plum',     sub:'Dusky aubergine', swatch:'linear-gradient(135deg,#191319,#ae6db0)'},
  {id:'deepsea',  name:'Deep Sea', sub:'Dark teal',      swatch:'linear-gradient(135deg,#12181a,#5193a4)'},
  {id:'renaissance', name:'Renaissance', sub:'Old master oils', swatch:'linear-gradient(135deg,#1a1109,#b8860b)'},
  {id:'win95',    name:'Retro 95', sub:'Classic desktop', swatch:'linear-gradient(135deg,#008080,#c0c0c0)'}
];
const THEME_MIGRATE = {dark:'midnight', forest:'light', sand:'warm'};
const THEME_IDS = NEXUS_THEMES.map(t=>t.id);

function setTheme(theme){
  if(THEME_IDS.indexOf(theme) < 0) theme = 'light';
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('oscars_theme', theme);
  if(typeof _nxApplyTextColor==='function') _nxApplyTextColor();
  renderAppearancePicker();
  try{
    if(typeof me!=='undefined' && me){
      fetch(SB+'/rest/v1/staff_settings?name=eq.'+encodeURIComponent(me),{
        method:'PATCH',
        headers:{'apikey':KEY,'Authorization':'Bearer '+KEY,'Content-Type':'application/json','Prefer':'return=minimal'},
        body: JSON.stringify({nexus_theme: theme})
      });
    }
  }catch(e){}
}

function renderAppearancePicker(){
  const wrap = document.getElementById('appearanceGrid');
  if(!wrap) return;
  const cur = document.documentElement.getAttribute('data-theme') || 'light';
  wrap.innerHTML = NEXUS_THEMES.map(function(t){
    return '<button class="appr-card'+(t.id===cur?' active':'')+'" onclick="setTheme(\''+t.id+'\')">'+
      '<div class="appr-swatch" style="background:'+t.swatch+';"></div>'+
      '<div class="appr-name">'+t.name+'</div>'+
      '<div class="appr-sub">'+t.sub+'</div>'+
    '</button>';
  }).join('');
}

function initTheme(){
  let saved = localStorage.getItem('oscars_theme') || 'nexus';
  saved = THEME_MIGRATE[saved] || saved;
  if(THEME_IDS.indexOf(saved) < 0) saved = 'nexus';
  document.documentElement.setAttribute('data-theme', saved);
  setTimeout(renderAppearancePicker, 50);
}

async function loadStaffTheme(){
  try{
    if(typeof me==='undefined' || !me) return;
    const rows = await sbGet('staff_settings','?name=eq.'+encodeURIComponent(me)+'&select=nexus_theme');
    const st = rows && rows.length ? (THEME_MIGRATE[rows[0].nexus_theme] || rows[0].nexus_theme) : null;
    if(st && THEME_IDS.indexOf(st)>=0){
      document.documentElement.setAttribute('data-theme', st);
      localStorage.setItem('oscars_theme', st);
      if(typeof _nxApplyTextColor==='function') _nxApplyTextColor();
      renderAppearancePicker();
    }
  }catch(e){}
}
function updateDmSwitch(theme){
  const sw=document.getElementById('dmSwitch');
  const th=document.getElementById('dmSwitchThumb');
  if(sw)sw.style.background=theme==='dark'?'var(--accent)':'#e2e8f0';
  if(th)th.style.left=theme==='dark'?'25px':'3px';
}
initTheme();


function updateAccentSwatches(){
  const cur = localStorage.getItem('oscars_accent') || 'green';
  document.querySelectorAll('#accentSwatches .swatch').forEach(function(s){
    s.classList.toggle('active', s.getAttribute('data-accent') === cur);
  });
}

function setFontSize(size){
  document.documentElement.setAttribute('data-font', size);
  localStorage.setItem('oscars_font', size);
  updateFontChips();
}
function updateFontChips(){
  const cur = localStorage.getItem('oscars_font') || 'medium';
  document.querySelectorAll('#fontChips .font-chip').forEach(function(c){
    c.classList.toggle('active', c.getAttribute('data-font') === cur);
  });
}


function updateSbSwitch(){
  const cur = localStorage.getItem('oscars_sb') === 'collapsed';
  const sw = document.getElementById('sbSwitch');
  const th = document.getElementById('sbSwitchThumb');
  if(sw) sw.style.background = cur ? 'var(--accent)' : '#e2e8f0';
  if(th) th.style.left = cur ? '25px' : '3px';
}

async function resetAppearance(){
  if(!(await nxConfirm('Theme, accent, font, sidebar and text colour go back to the defaults.',{title:'Reset appearance?',okText:'Reset',danger:true}))) return;
  const keys = ['oscars_theme','oscars_accent','oscars_font','oscars_sb','oscars_brightness','nexus_text_color'];
  keys.forEach(function(k){ localStorage.removeItem(k); });
  document.documentElement.setAttribute('data-theme', 'light');
  document.documentElement.setAttribute('data-accent', 'green');
  document.documentElement.setAttribute('data-font', 'medium');
  document.documentElement.setAttribute('data-sb', 'expanded');
  document.documentElement.style.removeProperty('filter');
  document.body.removeAttribute('data-text-color');
  document.body.style.removeProperty('--user-text-color');
  document.documentElement.style.removeProperty('--accent');
  if(typeof updateDmSwitch === 'function') updateDmSwitch('light');
  if(typeof updateAccentSwatches === 'function') updateAccentSwatches();
  if(typeof updateFontChips === 'function') updateFontChips();
  if(typeof updateSbSwitch === 'function') updateSbSwitch();
  document.querySelectorAll('.tc-swatch').forEach(function(s){
    s.classList.toggle('selected', s.dataset.tc === '#0f172a');
  });
  const brightSlider = document.getElementById('brightnessSlider');
  if(brightSlider){ brightSlider.value = 100; }
  const brightVal = document.getElementById('brightnessVal');
  if(brightVal){ brightVal.textContent = '100%'; }
  showToast('Appearance reset to default');
}

function initAppearance(){
  const accent = localStorage.getItem('oscars_accent') || 'green';
  const font = localStorage.getItem('oscars_font') || 'medium';
  const sb = localStorage.getItem('oscars_sb') || 'expanded';
  document.documentElement.setAttribute('data-accent', accent);
  document.documentElement.setAttribute('data-font', font);
  document.documentElement.setAttribute('data-sb', sb);
}
initAppearance();

const _origShowProfileSection = typeof showProfileSection === 'function' ? showProfileSection : null;
setTimeout(function(){
  updateAccentSwatches();
  updateFontChips();
  updateSbSwitch();
}, 200);









/* ---------- Two-step login for Nex ----------
   The 6-digit code is asked here, in Nexus, because confirming a code swaps the session's refresh token and
   Nexus is the one app that holds it. It is asked when someone opens the Nex card and no code was entered in the last 4 hours
   (never at login, clock-in or any other page). Nex receives the code-verified (aal2) access token and no refresh token. */
function _mfaAal(){ try{ const t=window._sbAuthToken||''; return JSON.parse(atob(t.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).aal||'aal1'; }catch(e){ return 'aal1'; } }
/* A code stays good for MFA_RECHECK_MS. After that, opening Nex asks for a fresh code (like a uni login timing out).
   When the last code was entered comes from the session token itself (its amr list stamps every sign-in method),
   and from this page's own clock right after a code is accepted, so a token without a stamp can never cause a loop. */
const MFA_RECHECK_MS=4*60*60*1000;   /* 4 hours: how often a code is asked for again when opening Yatra. The inactivity sign-out (idleguard.js) is 12 hours; this check is separate and stays shorter. */
/* Kill switch for the code at sign-in (see nexSignInGate): false = the sign-in works as before. Change it and bump nexus-ui.js ?v= in index.html. */
const NEX_SIGNIN_CODE=true;
/* Kill switch for the passkey after a password sign-in (see nexPasskeyStep). false = the sign-in is as the code step leaves it. It is also off whenever NEX_SIGNIN_CODE is false
   (without the code step the session is aal1 and adding a passkey would be refused). NEX_PASSKEY_SKIPS = how many times a person may press "Not now" on the add card (0 = never, no skip button; 100 or more = any number of times, not counted).
   Change either and bump nexus-ui.js ?v= in index.html. */
const NEX_PASSKEY_REQUIRED=true;
const NEX_PASSKEY_SKIPS=1000;
/* true = a person who has a passkey is asked for it right after the password ("Confirm it is you"), with the authenticator code as the way round it; a person without one gives the code and is only OFFERED a passkey
   (NEX_PASSKEY_SKIPS is now just "Not now, any number of times"; from 100 up the button says plain "Not now"). false = the sign-in is the code, then the add card, as before this change. Needs NEX_PASSKEY_REQUIRED and NEX_SIGNIN_CODE on.
   NEX_PASSKEY_BUTTON: true = show the separate "Sign in with a passkey" button on the sign-in page; false = password then passkey is the only way in. Change any of these and bump nexus-ui.js ?v= in index.html. */
const NEX_PASSKEY_SECOND=true;
const NEX_PASSKEY_BUTTON=false;
/* (Off since 15 Dec 2026: laptops may use their own Windows Hello or Touch ID.) true = the required-passkey card asks the browser for a phone or a security key only, so a shared office PC's own Windows Hello or PIN is not offered (a passkey saved with a PIN other people know
   would let them sign in as that person). false = the library's normal prompt (registerPasskey), whatever this device offers. Used by nexPasskeyStep and by the Profile page's Add a passkey (through _pkRegister). Needs the sign-in client's
   _startPasskeyRegistration and _verifyPasskeyRegistration; without them the step warns once and uses the normal prompt. Change it and bump nexus-ui.js ?v= in index.html. */
const NEX_PASSKEY_PHONE_ONLY=false;   /* 15 Dec 2026, Sanny: staff may save a passkey on their own laptop too (Windows Hello, Touch ID). The add card then says: on a shared computer, choose your phone, never a PIN other people know. */
const NEX_SIGNIN_TRIES=5;
/* The tab flag nx_gate_pass is tied to the person (token sub) and to the last hour, so a restored tab or a second person on the same tab cannot reuse it. */
function _gatePassSub(){ try{ return JSON.parse(atob((window._sbAuthToken||'').split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).sub||''; }catch(e){ return ''; } }
function _gatePassOk(){ try{ const v=String(sessionStorage.getItem('nx_gate_pass')||'').split('|'), sub=_gatePassSub(); return !!sub && v[0]===sub && Date.now()-Number(v[1])<60*60*1000 && Date.now()>=Number(v[1]); }catch(e){ return false; } }
let _mfaOkAt=0;
function _mfaCodeAt(){
  let at=_mfaOkAt;
  try{
    const c=JSON.parse(atob((window._sbAuthToken||'').split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));
    (c.amr||[]).forEach(function(a){ if(a&&a.method==='totp'&&Number(a.timestamp)>0) at=Math.max(at,Number(a.timestamp)*1000); });
  }catch(e){}
  return at;
}
function _mfaCodeFresh(){ const at=_mfaCodeAt(); return at>0 && Date.now()-at<MFA_RECHECK_MS; }
/* A passkey sign-in counts as the second step for the whole session (up to 16 hours, the longest a Nexus session lasts) at sign-in and on a reload (PK_FRESH_S, same as the database, nex_second_step_ok).
   Opening Yatra asks sooner: PK_OPEN_FRESH_S is the same 4 hours as a code. The page asks sooner than the database, which is the safe direction; the database stays at 16 hours so Yatra reads never fail mid-session.
   Like the code, it is read from the session token's own amr list, so it cannot be claimed from the page. */
const PK_FRESH_S=16*60*60;
const PK_OPEN_FRESH_S=MFA_RECHECK_MS/1000;
function _mfaPasskeyFresh(maxS){
  const win=maxS||PK_FRESH_S;
  try{
    const c=JSON.parse(atob((window._sbAuthToken||'').split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));
    const now=Date.now()/1000;
    return (c.amr||[]).some(function(a){ const t=a&&Number(a.timestamp); return !!(a&&a.method==='passkey'&&t>0&&now-t<win); });
  }catch(e){ return false; }
}
/* The database's own answer to "has this session done the second step?" (nex_second_step_ok). A passkey only counts when the database says so,
   which keeps this screen and the database in step (for example, a passkey added before the authenticator app does not count).
   Only a real true/false is remembered, 60 seconds per token. An error, a non-OK reply or a missing function is false, so the code is asked. */
let _mfaSsMemo=null;
async function _mfaSecondStepOk(){
  const tok=window._sbAuthToken||'';
  if(!tok) return false;
  if(_mfaSsMemo&&_mfaSsMemo.t===tok&&Date.now()-_mfaSsMemo.at<60000) return _mfaSsMemo.ok;
  try{
    const r=await fetch(SB+'/rest/v1/rpc/nex_second_step_ok',{method:'POST',headers:{apikey:KEY,Authorization:'Bearer '+tok,'Content-Type':'application/json'},body:'{}'});
    if(!r.ok) return false;
    const v=await r.json();
    if(typeof v!=='boolean') return false;
    _mfaSsMemo={t:tok,ok:v,at:Date.now()};
    return v;
  }catch(e){ return false; }
}
async function _nexMfaState(){
  try{
    const r=await fetch(SB+'/rest/v1/rpc/nex_mfa_state',{method:'POST',headers:{apikey:KEY,Authorization:'Bearer '+_sbBearer(),'Content-Type':'application/json'},body:'{}'});
    return r.ok?await r.json():null;
  }catch(e){ return null; }
}
function _mfaDigits(v){ return String(v||'').replace(/\D/g,'').slice(0,6); }
/* Shared shell for the centred passkey / two-step cards. It reuses the nxDialog card look (.nxd-*), so these match the other dialogs, and gives each card
   a name for screen readers, Escape, a Tab loop inside the card, focus back where it was, and a quick fade out (none with reduced motion).
   Nothing waits on the fade: the caller gets its answer first. onEscape runs on the Escape key (the caller decides if it is allowed right now). */
let _pkdSeq=0;
const _pkdOpen=[];   /* the cards that are open, last = on top: only the top card answers keys (the code card can open over the busy passkey card) */
function _pkShell(title,onEscape,tone){
  try{ if(window.nxDlgCss) window.nxDlgCss(); }catch(e){}
  const id='pkd'+(++_pkdSeq), prev=document.activeElement;
  const bg=document.createElement('div'); bg.className='nxd-root pkd-root'; bg.style.zIndex='100700';   /* above the forced-reset screen and every nxDialog */
  const scrim=document.createElement('div'); scrim.className='nxd-scrim';
  const card=document.createElement('div'); card.className='nxd-card';
  card.setAttribute('role','dialog'); card.setAttribute('aria-modal','true'); card.setAttribute('aria-labelledby',id+'t');
  const h=document.createElement('div'); h.className='nxd-title'; h.id=id+'t'; h.textContent=title||'';
  if(tone){
    const ico=document.createElement('div'); ico.className='nxd-ico '+tone; ico.setAttribute('aria-hidden','true');
    ico.innerHTML='<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="7" cy="8" r="3.5"/><path d="M9.5 10.5L17 18M14 15l2-2M12 13l2-2"/></svg>';
    card.appendChild(ico);
  }
  card.appendChild(h);
  bg.appendChild(scrim); bg.appendChild(card);
  let closed=false;
  function key(e){
    if(_pkdOpen[_pkdOpen.length-1]!==id) return;
    if(e.key==='Escape'){ e.preventDefault(); e.stopPropagation(); if(onEscape) onEscape(); return; }
    if(e.key!=='Tab') return;
    const f=Array.prototype.slice.call(card.querySelectorAll('input,button,select,textarea')).filter(function(n){ return !n.disabled&&n.offsetParent!==null; });
    if(!f.length){ e.preventDefault(); return; }
    const a=document.activeElement, first=f[0], last=f[f.length-1];
    if(!card.contains(a)){ e.preventDefault(); first.focus(); }
    else if(e.shiftKey&&a===first){ e.preventDefault(); last.focus(); }
    else if(!e.shiftKey&&a===last){ e.preventDefault(); first.focus(); }
  }
  document.body.appendChild(bg); document.addEventListener('keydown',key,true); _pkdOpen.push(id);
  return {
    bg:bg, card:card, scrim:scrim, id:id,
    close:function(){
      if(closed) return Promise.resolve(); closed=true;
      document.removeEventListener('keydown',key,true);
      const at=_pkdOpen.indexOf(id); if(at!==-1) _pkdOpen.splice(at,1);
      try{ if(prev&&prev.focus&&document.contains(prev)&&!prev.disabled) prev.focus({preventScroll:true}); }catch(e){}
      let still=false; try{ still=window.matchMedia('(prefers-reduced-motion: reduce)').matches; }catch(e){}
      if(still){ bg.remove(); return Promise.resolve(); }
      bg.classList.add('pkd-out');
      return new Promise(function(r){ setTimeout(function(){ bg.remove(); r(); },130); });   /* resolves once the card is gone (sign-in cards wait for it) */
    }
  };
}
/* A centred card that asks for one value and keeps any problem on the card (never a toast).
   opts: title, text, label, inputType, inputMode, placeholder, maxLength, okText, cancelText, busyText (the Continue button while check runs), altText (a third button that resolves 'alt'), escapeAlt (Escape does the same as altText), danger, noInput, mono, check(value) -> '' to accept, or a message to show, note (a small line under the text), lockedMsg() -> '' or a message that locks the card, lockedCancelText.
   Resolves with the value (true when noInput) once check accepts it, or null when closed. */
function pkAsk(opts){
  return new Promise(function(resolve){
    let busy=false, sh=null, done=false;
    const finish=function(v){ if(done) return; done=true; const gone=sh.close(); if(opts.afterFade) gone.then(function(){ resolve(v); }); else resolve(v); };   /* abortToken (optional): the caller can close the card from outside with abortToken.cancel() (the inactivity check has a time limit). afterFade: the answer comes once the card has faded, so the page behind changes after it, not under it */
    sh=_pkShell(opts.title||'Confirm',function(){ if(!busy) finish(opts.altText&&opts.escapeAlt?'alt':null); },opts.danger?'danger':'ask');
    const card=sh.card;
    if(opts.abortToken) opts.abortToken.cancel=function(){ finish(null); };
    if(opts.idleMs){ const idle=function(){ if(done) return; if(busy){ setTimeout(idle,opts.idleMs); return; } finish(null); }; setTimeout(idle,opts.idleMs); }   /* a card left open is closed (the caller signs out), so a colleague cannot finish someone else's sign-in */
    if(opts.cancelText) card.classList.add('pkd-stack');
    if(opts.noInput) card.classList.add('pkd-plain');   /* no field on the card: its error is centred like the words above it */   /* a long cancel label gets its own full-width row, never a squeezed two-line button */
    if(opts.text){ const p=document.createElement('div'); p.className='nxd-msg'; p.textContent=opts.text; card.appendChild(p); }
    if(opts.note){ const nt=document.createElement('div'); nt.className='pk-note'; nt.style.marginTop='8px'; nt.textContent=opts.note; card.appendChild(nt); }
    let inp=null, fld=null;
    if(!opts.noInput){
      fld=document.createElement('div'); fld.className='nxd-field';
      const lb=document.createElement('label'); lb.className='pkd-lbl'; lb.htmlFor=sh.id+'f'; lb.textContent=opts.label||opts.title||'Value';
      inp=document.createElement('input'); inp.id=sh.id+'f';
      inp.type=opts.inputType||'text'; if(inp.type==='password') inp.dataset.pwToggled='1';   /* the page's eye-button script would re-parent this input and drop focus */
      if(opts.inputMode) inp.inputMode=opts.inputMode; inp.placeholder=opts.placeholder||'';
      if(opts.maxLength) inp.maxLength=opts.maxLength; inp.autocomplete=opts.autocomplete||'off';
      if(opts.mono) inp.className='pkd-code';
      if(opts.inputFilter) inp.addEventListener('input',function(){ inp.value=opts.inputFilter(inp.value); });
      fld.appendChild(lb); fld.appendChild(inp); card.appendChild(fld);
    }
    const err=document.createElement('div'); err.className='nxd-err'; err.id=sh.id+'e'; err.setAttribute('role','alert'); err.hidden=true; card.appendChild(err);
    if(inp) inp.setAttribute('aria-describedby',err.id);
    const row=document.createElement('div'); row.className='nxd-btns';
    const no=document.createElement('button'); no.type='button'; no.className='nxd-btn cancel'; no.textContent=opts.cancelText||'Cancel';
    const go=document.createElement('button'); go.type='button'; go.className='nxd-btn ok'+(opts.danger?' danger':''); go.textContent=opts.okText||'Continue';
    let alt=null;
    if(opts.altText){ alt=document.createElement('button'); alt.type='button'; alt.className='nxd-btn cancel'; alt.textContent=opts.altText; alt.onclick=function(){ if(!busy) finish('alt'); }; }
    if(opts.cancelText){ row.appendChild(go); if(alt) row.appendChild(alt); row.appendChild(no); } else { row.appendChild(no); if(alt) row.appendChild(alt); row.appendChild(go); }   /* stacked card: main button first, so Tab goes down the screen */
    card.appendChild(row);
    no.onclick=function(){ if(!busy) finish(null); };
    go.onclick=async function(){
      if(busy||done) return;   /* the card is fading after Cancel, Escape or Use code instead: a late click must not start a prompt */
      const v=opts.noInput?true:inp.value, label=go.textContent;
      busy=true; go.disabled=true; no.disabled=true; if(alt) alt.disabled=true; go.textContent=opts.busyText||'Checking...'; go.setAttribute('aria-busy','true'); err.hidden=true; err.textContent='';
      if(inp) inp.removeAttribute('aria-invalid');
      let msg='';
      try{ msg=(opts.check?await opts.check(v):'')||''; }catch(e){ msg='Something went wrong. Try again.'; }
      if(!msg){ finish(v); return; }   /* accepted: the buttons stay off while the card fades, so a late key press cannot add twice or sign out */
      busy=false; go.disabled=false; no.disabled=false; if(alt) alt.disabled=false; go.textContent=label; go.removeAttribute('aria-busy');
      /* lockedMsg() (optional) returns a message once the caller has seen enough wrong tries: the field and Continue are switched off and only the cancel button is left. */
      const lock=(msg&&opts.lockedMsg&&opts.lockedMsg())||'';
      if(lock){
        err.textContent=lock; err.hidden=false;
        if(inp){ inp.value=''; inp.disabled=true; inp.setAttribute('aria-invalid','true'); }
        go.disabled=true; go.hidden=true; if(alt) alt.hidden=true; no.classList.add('ok');   /* the only way out is now the main button */
        if(opts.lockedCancelText) no.textContent=opts.lockedCancelText;
        no.focus(); return;
      }
      if(msg){ err.textContent=msg; err.hidden=false; if(inp){ inp.value=''; inp.setAttribute('aria-invalid','true'); inp.focus(); } else go.focus(); return; }
    };
    if(inp) inp.addEventListener('keydown',function(e){ if(e.key==='Enter'&&!e.isComposing){ e.preventDefault(); go.click(); } });
    if(!opts.cancelText) sh.scrim.addEventListener('mousedown',function(){ if(!busy) finish(null); });   /* the sign-in card (cancelText set) is left only by Esc or its button, never by a stray click */
    setTimeout(function(){ (inp||(opts.danger?no:go)).focus(); },30);
  });
}
/* Asks for the 6-digit code on a centred card; every problem shows on the card, never as a toast. Resolves true once the code is accepted, false if closed.
   o (optional, used by the sign-in step): maxTries wrong codes lock the card (o.exhausted is set), note, cancelText, lockedText, lockedCancelText, clockHint.
   A rate-limit or connection problem is never counted as a wrong code. */
async function _mfaAskCodeInline(ac,factorId,text,o){
  o=o||{}; let wrong=0; o.exhausted=false;
  const r=await pkAsk({title:'Confirm it is you',text:text||'Enter the 6-digit code from your authenticator app.',note:o.note,afterFade:o.afterFade,abortToken:o.abortToken,cancelText:o.cancelText,lockedCancelText:o.lockedCancelText,inputMode:'numeric',autocomplete:'one-time-code',maxLength:7,placeholder:'000000',mono:true,label:'6-digit code',inputFilter:_mfaDigits,okText:'Continue',
    lockedMsg:o.maxTries?function(){ if(wrong<o.maxTries) return ''; o.exhausted=true; return o.lockedText||'Too many wrong codes. Sign in again.'; }:null,
    check:async function(v){
      const code=_mfaDigits(v);
      if(code.length!==6) return 'Enter the 6 digits shown in your app.';
      let error=null;
      try{ const x=await ac.mfa.challengeAndVerify({factorId:factorId,code:code}); error=x&&x.error; }catch(e){ error=e||new Error('failed'); }
      if(error){
        const msg=String(error.message||''), nm=String(error.name||'');
        if(/rate|too many/i.test(msg)||error.status===429) return 'Too many tries. Wait a minute and try again.';
        if(/fetch|network/i.test(msg+' '+nm)) return "Couldn't reach the sign-in service. Try again.";
        wrong++;
        /* kept to two lines on a 320 px phone; the clock is the usual reason a right-looking code fails */
        return o.clockHint?"That code did not match. Check your phone's clock is set automatically.":'That code did not match. Wait for the next one and try again.';
      }
      _mfaOkAt=Date.now(); await refreshSbAuthToken(); return '';
    }});
  return r!==null;
}
/* Setup card: QR + key + first code. Resolves true (done), 'skip' (optional offer declined) or false (closed while required).
   intro (optional) replaces the sentence at the start of the text when the card is opened for something else, such as adding a passkey. */
function _mfaEnrol(ac,mandatory,intro,cancelText){
  return new Promise(async function(resolve){
    let enr;
    try{
      const lf=await ac.mfa.listFactors();
      const stale=((lf&&lf.data&&lf.data.all)||[]).filter(function(f){return f.status!=='verified';});
      for(const f of stale){ try{ await ac.mfa.unenroll({factorId:f.id}); }catch(e){} }
      const r=await ac.mfa.enroll({factorType:'totp',friendlyName:'Nex '+Date.now(),issuer:'Oscars Nex'});
      if(r.error||!r.data) throw (r.error||new Error('Could not start setup'));
      enr=r.data;
    }catch(e){ console.warn('mfa enrol',e); if(mandatory&&cancelText){ resolve('error'); return; } nxAlert('Could not start two-step setup. Try again.',{title:'Two-step login',danger:true}); resolve(false); return; }   /* sign-in use: the caller shows the words on the sign-in page */
    const t=enr.totp||{}, secret=String(t.secret||'').replace(/(.{4})/g,'$1 ').trim();
    let busy=false, sh=null;
    const done=function(v){ const gone=sh.close(); if(mandatory&&cancelText) gone.then(function(){ resolve(v); }); else resolve(v); };
    const leave=function(){ if(!busy) done(mandatory?false:'skip'); };
    sh=_pkShell('Set up two-step login',leave,'');
    const card=sh.card;
    const p=document.createElement('div'); p.className='nxd-p';
    /* the reason on its own line, then the three steps one per line (one run-on paragraph was hard to follow on a phone) */
    p.style.whiteSpace='pre-line';
    p.textContent=(intro?intro:(mandatory?'Nex now asks for a 6-digit code as well as your password.':''))+(intro||mandatory?'\n':'')+'1. Install an authenticator app (Google Authenticator, Microsoft Authenticator or Authy).\n2. Scan the picture, or type the key.\n3. Enter the 6 digits it shows.';
    const qrBox=document.createElement('div'); qrBox.style.cssText='background:#fff;border:1px solid var(--ui-line,#e2e8f0);border-radius:12px;padding:8px;width:176px;margin:0 auto 8px;';
    const img=document.createElement('img'); img.alt='QR code for your authenticator app'; img.width=160; img.height=160; img.style.display='block';
    const qr=String(t.qr_code||'').trim(), at=qr.search(/<svg[\s>]/i);
    if(/^data:image\/svg\+xml/i.test(qr)) img.src=qr; else if(at>=0) img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(qr.slice(at)); else qrBox.style.display='none';
    qrBox.appendChild(img);
    const keyLbl=document.createElement('div'); keyLbl.className='pk-note'; keyLbl.textContent='Or type this key into the app:'; keyLbl.style.marginBottom='4px';
    const key=document.createElement('div'); key.textContent=secret; key.style.cssText='font-family:ui-monospace,Menlo,monospace;font-size:13px;letter-spacing:.05em;background:var(--ui-surface-3,#f1f5f9);border-radius:8px;padding:8px 10px;margin-bottom:12px;word-break:break-all;';
    const fld=document.createElement('div'); fld.className='nxd-field'; fld.style.marginTop='0';
    const lb=document.createElement('label'); lb.className='pkd-lbl'; lb.htmlFor=sh.id+'f'; lb.textContent='6-digit code';
    const inp=document.createElement('input'); inp.id=sh.id+'f'; inp.type='text'; inp.inputMode='numeric'; inp.autocomplete='one-time-code'; inp.maxLength=7; inp.placeholder='000000'; inp.className='pkd-code';
    inp.addEventListener('input',function(){ inp.value=_mfaDigits(inp.value); });
    fld.appendChild(lb); fld.appendChild(inp);
    const err=document.createElement('div'); err.className='nxd-err'; err.id=sh.id+'e'; err.setAttribute('role','alert'); err.hidden=true; inp.setAttribute('aria-describedby',err.id);
    const row=document.createElement('div'); row.className='nxd-btns';
    const later=document.createElement('button'); later.type='button'; later.className='nxd-btn cancel'; later.textContent=mandatory?(cancelText||'Cancel'):'Not now';
    if(mandatory&&cancelText) card.classList.add('pkd-stack');
    const go=document.createElement('button'); go.type='button'; go.className='nxd-btn ok'; go.textContent='Turn on';
    if(mandatory&&cancelText){ row.appendChild(go); row.appendChild(later); } else { row.appendChild(later); row.appendChild(go); }
    later.onclick=leave;
    go.onclick=async function(){
      if(busy) return;
      const code=_mfaDigits(inp.value);
      if(code.length!==6){ err.textContent='Enter the 6 digits shown in your app.'; err.hidden=false; inp.setAttribute('aria-invalid','true'); inp.focus(); return; }
      busy=true; go.disabled=true; later.disabled=true; go.textContent='Checking...'; err.hidden=true; err.textContent=''; inp.removeAttribute('aria-invalid');
      let error=null;
      try{ const r=await ac.mfa.challengeAndVerify({factorId:enr.id,code:code}); error=r&&r.error; }catch(e){ error=e||new Error('failed'); }
      busy=false; go.disabled=false; later.disabled=false; go.textContent='Turn on';
      if(error){ err.textContent=/rate|too many/i.test(error.message||'')||error.status===429?'Too many tries. Wait a minute and try again.':(/fetch|network/i.test(String(error.message||'')+' '+String(error.name||''))?"Couldn't reach the sign-in service. Try again.":'That code did not match. Wait for the next one and try again.'); err.hidden=false; inp.setAttribute('aria-invalid','true'); inp.value=''; inp.focus(); return; }
      _mfaOkAt=Date.now(); await refreshSbAuthToken(); showToast('Two-step login is on','success'); done(true);
    };
    inp.addEventListener('keydown',function(e){ if(e.key==='Enter'&&!e.isComposing){ e.preventDefault(); go.click(); } });
    [p,qrBox,keyLbl,key,fld,err,row].forEach(function(n){ card.appendChild(n); });
    if(!(mandatory&&cancelText)) sh.scrim.addEventListener('mousedown',leave);   /* the sign-in setup card is left only by Esc or its button */
    setTimeout(function(){ inp.focus(); },30);
  });
}
/* true = go ahead and open Nex. The database enforces the rule too, so a skipped check never opens data. */
async function nexMfaGate(){
  const ac=getAuthClient(); if(!ac||!ac.mfa) return true;
  await refreshSbAuthToken();
  const st=await _nexMfaState();
  if(!st||!st.allowed) return true;
  /* A passkey sign-in counts as the second step, but only when the person also has an authenticator app AND the database agrees
     (it ignores a passkey registered before the app). Any doubt falls through to the code prompt or setup below. */
  const viaPasskey=_mfaPasskeyFresh(PK_OPEN_FRESH_S);
  if(viaPasskey){
    try{ const l0=await ac.mfa.listFactors(); if(((l0&&l0.data&&l0.data.totp)||[])[0]&&await _mfaSecondStepOk()) return true; }catch(e){}
  }
  const verified=_mfaAal()==='aal2';
  if(verified&&_mfaCodeFresh()) return true;
  const lf=await ac.mfa.listFactors();
  const ver=((lf&&lf.data&&lf.data.totp)||[])[0];
  if(ver){
    /* 5 wrong codes lock the card (same as the sign-in card); a rate-limit or connection problem is not counted */
    return await _mfaAskCodeInline(ac,ver.id,verified?'It has been a while since your last code. Enter the 6-digit code from your authenticator app to open Yatra.':'Enter the 6-digit code from your authenticator app.',{maxTries:NEX_SIGNIN_TRIES,lockedText:'Too many wrong codes. Close this and try again.',lockedCancelText:'Close'});
  }
  if(st.required) return await _mfaEnrol(ac,true);
  if(!viaPasskey&&typeof myIsAdmin!=='undefined'&&myIsAdmin===true&&!sessionStorage.getItem('nx_mfa_offer_skip')){
    const r=await _mfaEnrol(ac,false);
    if(r==='skip'){ try{ sessionStorage.setItem('nx_mfa_offer_skip','1'); }catch(e){} return true; }
    return r===true;
  }
  return true;
}
/* ---------- Code at Nexus sign-in ----------
   Asked after the password (or passkey) is accepted and before the hub opens. Same rules as nexMfaGate for who is asked (nex_mfa_state).
   Returns {ok:true} or {ok:false, why:'cancel'|'tries'|'error'|'unsure', msg?}: why 'unsure' is a saved session that could not be checked (restore only: the caller keeps the session and holds the person back);
   msg (optional) is the exact sentence to show on the sign-in page. The caller signs the person out (locally) on any other ok:false and shows the words on the sign-in page.
   opts.mode: 'password' (default), 'passkey' or 'restore' (a reload with a saved session). opts.skipEnrol: ask for a code if one exists, never start setup
   (used before a forced password reset). opts.passkeyIntro: use the passkey wording on the setup card (the sign-in came from a passkey, but mode is 'password' after a reset). opts.beforeCard: called just before any card is shown. Errors stay on the card, never in a toast.
   NEX_SIGNIN_CODE (above) turns the step off. The database still enforces the second step for Yatra data.
   _nexCodeGate is this code step on its own. On ok it also hands back st (allowed, required) and ver (the verified authenticator, when it listed one) for the passkey step below.
   nexSignInGate (after nexPasskeyStep) is what the callers use: the code step, then, for a fresh password sign-in only, the passkey step. */
async function _nexCodeGate(opts){
  opts=opts||{};
  if(!NEX_SIGNIN_CODE) return {ok:true};
  const mode=opts.mode||'password', restore=mode==='restore';
  /* Not knowing who must give a code: password and passkey sign-ins go through (as nexMfaGate does; the database still enforces Yatra data), so an outage of the lookup cannot lock everyone out.
     Not knowing whether a person WITH an app can be asked: password and passkey fail closed; a saved session (aal1) is held back, not signed out, so a reload can try again. */
  const unsureFactors=function(why){ console.warn('nex sign-in code: could not read the authenticator list',why); return restore?{ok:false,why:'unsure'}:{ok:false,why:'error'}; };
  try{
    const ac=getAuthClient(); if(!ac||!ac.mfa) return {ok:true};
    await refreshSbAuthToken();
    const aal2=_mfaAal()==='aal2';
    let st=await _nexMfaState(); if(!st) st=await _nexMfaState();
    if(!st){
      if(restore&&!aal2){
        /* A password or passkey sign-in already went through on this same unknown state in this tab: hold the person back once is enough, so a reload does not trap them. */
        const passed=_gatePassOk();
        if(passed){ console.warn('nex sign-in code: state unknown, but this tab already signed in on it: letting the saved session through'); return {ok:true}; }
        console.warn('nex sign-in code: state unknown, saved session held back'); return {ok:false,why:'unsure'};
      }
      if(!restore){ try{ const sub=_gatePassSub(); if(sub) sessionStorage.setItem('nx_gate_pass',sub+'|'+Date.now()); }catch(e){} }   /* tab-scoped; cleared on sign-out (signInAbort, doLogout) */
      console.warn('nex sign-in code: could not check who must give a code, letting the person through'); return {ok:true};
    }
    try{ sessionStorage.removeItem('nx_gate_pass'); }catch(e){}   /* the state is readable again: the outage pass is spent */
    if(!st.allowed) return {ok:true};
    if(restore&&aal2) return {ok:true};                       /* a code was entered in this session: never asked again on reload */
    if(!restore&&aal2&&_mfaCodeFresh()) return {ok:true,st:st};      /* a code was entered moments ago (second tab, quick sign-in again) */
    let lf=null; try{ lf=await ac.mfa.listFactors(); }catch(e){ lf=null; }
    if(!lf||lf.error||!lf.data) return unsureFactors('list');
    const ver=(lf.data.totp||[])[0];
    /* A fresh passkey counts as the second step, but only when the person has an authenticator app AND the database agrees (same test as nexMfaGate).
       forceCode skips this: a passkey sign-in that must set a new password is asked the code first (Supabase wants a code-verified session for the change). */
    if(ver&&!opts.forceCode&&_mfaPasskeyFresh()&&await _mfaSecondStepOk()) return {ok:true,st:st,ver:ver};
    /* A person who has a counting passkey gives it as the second step, with the code as the way round it (see _nexPasskeyAsk). Only a fresh password sign-in; never the pre-reset check, a forced code, a passkey sign-in or a reload. */
    if(ver&&!opts.skipEnrol&&!opts.forceCode&&!opts.passkeyIntro&&mode==='password'&&NEX_PASSKEY_SECOND&&NEX_PASSKEY_REQUIRED){
      const pk=await _nexPasskeyAsk(ac,st,ver,opts);
      if(pk.ok) return {ok:true,st:st,ver:ver,viaPasskey:true};
      if(!pk.code) return pk;
    }
    if(ver){
      if(opts.beforeCard) try{ opts.beforeCard(); }catch(e){}
      const o={maxTries:NEX_SIGNIN_TRIES,clockHint:true,afterFade:true,note:'Lost your phone? Ask an admin to reset your two-step login.',cancelText:'Cancel and sign out',lockedCancelText:'Sign out'};
      const ok=await _mfaAskCodeInline(ac,ver.id,restore?'Enter the 6-digit code from your authenticator app to carry on.':'Enter the 6-digit code from your authenticator app to finish signing in.',o);
      return ok?{ok:true,st:st,ver:ver}:{ok:false,why:o.exhausted?'tries':'cancel'};
    }
    if(st.required&&!opts.skipEnrol){
      if(opts.beforeCard) try{ opts.beforeCard(); }catch(e){}
      const intro=(mode==='password'&&!opts.passkeyIntro)?'Nexus now asks for a 6-digit code when you sign in with a password.':'Nexus now asks for a 6-digit code when you sign in.';
      const r=await _mfaEnrol(ac,true,intro,'Cancel and sign out');
      if(r===true) return {ok:true,st:st};
      if(r==='error') return {ok:false,why:'error',msg:"Couldn't start two-step setup. Try again."};
      return {ok:false,why:'cancel'};
    }
    return {ok:true,st:st};
  }catch(e){
    console.warn('nexSignInGate',e);
    if(restore&&_mfaAal()==='aal2') return {ok:true};   /* a code was already entered in this session: a failed lookup must not hold it back */
    return unsureFactors('threw');
  }
}
/* ---------- Passkey after a password sign-in ----------
   Someone the code step covers (nex_mfa_state: allowed AND required) who has no passkey that counts is OFFERED one (Not now always works while NEX_PASSKEY_SKIPS is 100 or more). It is offered only after a fresh password sign-in
   (the password form, the end of a forced password reset, the reset-link page); a passkey sign-in is never asked, and a saved session is not asked either,
   except to finish a step that was interrupted (nx_pk_due, see nexPasskeyResume). The order is forced by the database: the code or authenticator set-up first, then the passkey
   (a passkey added before the app does not count as the second step). The password and code stay as the fallback way in.
   The step lets the person through (console.warn) when this browser or the sign-in service cannot do passkeys, or the passkey list fails twice.
   With NEX_PASSKEY_SKIPS at 0 it becomes a requirement and NEX_PASSKEY_REQUIRED (above) is the way out for everyone. This is a rule of this page: the database does not require a passkey.
   Does not use addPasskey / pkEnsureAal2 (they write to the Profile page, and pkCheckPassword needs `me`, which is not set yet).
   Resolves {ok:true}, or {ok:false, why:'passkey'} when the person cancels (the caller signs out locally), or {ok:false, why:'error', msg}. Errors stay on the card, never in a toast. */
/* The one place that decides how a passkey is added: a phone or security key on computers (so a shared PC's own PIN is not offered), the normal prompt on phones and when this sign-in client cannot do it. */
function _pkPhoneWanted(ac){ return !!(NEX_PASSKEY_PHONE_ONLY&&!_pkOnPhone()&&ac&&typeof ac._startPasskeyRegistration==='function'&&typeof ac._verifyPasskeyRegistration==='function'); }
function _pkRegister(ac){ return _pkPhoneWanted(ac)?_pkRegisterPhone(ac):ac.registerPasskey(); }
function _pkDueClear(){ try{ localStorage.removeItem('nx_pk_due'); }catch(e){} }
function _pkSkipsUsed(sub){ try{ return Math.max(0,parseInt(localStorage.getItem('nx_pk_skip_'+sub),10)||0); }catch(e){ return 0; } }
function _pkWhen(p,a,b){ const v=p?(p[a]!=null?p[a]:p[b]):null; const t=v?Date.parse(v):NaN; return t>0?t:0; }
/* Phone or security key only: the same ceremony as the library's registerPasskey (options from the server, the browser prompt, the answer back to the server), with the
   options narrowed to cross-platform authenticators. Resolves {data,error} like registerPasskey, and its errors carry the same name and code, so pkCall and pkErrKind read them unchanged. */
let _pkPhoneAbort=null, _pkPhoneWarned=false;
function _pkPhoneCancel(){ if(_pkPhoneAbort){ try{ _pkPhoneAbort.abort(); }catch(e){} _pkPhoneAbort=null; } }   /* a prompt still open when the card closes or the person signs out is stopped */
function _pkOnPhone(){ try{ const n=navigator; if(n.userAgentData&&typeof n.userAgentData.mobile==='boolean'&&n.userAgentData.mobile) return true; if(/Android|iPhone|iPad|iPod|Mobile/i.test(n.userAgent||'')) return true; return n.platform==='MacIntel'&&n.maxTouchPoints>1; }catch(e){ return false; } }
function _pkB64ToBuf(str){ let b=String(str||'').replace(/-/g,'+').replace(/_/g,'/'); while(b.length%4) b+='='; const bin=atob(b), u=new Uint8Array(bin.length); for(let i=0;i<bin.length;i++) u[i]=bin.charCodeAt(i); return u.buffer; }
function _pkBufToB64(buf){ const u=new Uint8Array(buf); let bin=''; for(let i=0;i<u.length;i++) bin+=String.fromCharCode(u[i]); return btoa(bin).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,''); }
function _pkPhoneErr(err,pub){
  const n=(err&&err.name)||''; let code='ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY', msg=(err&&err.message)||'a Non-Webauthn related error has occurred';
  if(n==='AbortError'){ code='ERROR_CEREMONY_ABORTED'; msg='Registration ceremony was sent an abort signal'; }
  else if(n==='InvalidStateError'){ code='ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED'; msg='The authenticator was previously registered'; }
  else if(n==='NotSupportedError'){ code='ERROR_AUTHENTICATOR_NO_SUPPORTED_PUBKEYCREDPARAMS_ALG'; msg='No available authenticator supported any of the specified pubKeyCredParams algorithms'; }
  else if(n==='SecurityError'){ const host=(window.location&&window.location.hostname)||''; if(pub&&pub.rp&&pub.rp.id&&pub.rp.id!==host){ code='ERROR_INVALID_RP_ID'; msg='The RP ID "'+pub.rp.id+'" is invalid for this domain'; } }
  else if(n==='UnknownError'){ code='ERROR_AUTHENTICATOR_GENERAL_ERROR'; msg='The authenticator was unable to process the specified options, or could not create a new credential'; }
  else if(n!=='NotAllowedError') msg='a Non-Webauthn related error has occurred';
  const e=new Error(msg,{cause:err}); e.name=n||'Unknown Error'; e.code=code; return e;
}
async function _pkRegisterPhone(ac){
  if(typeof navigator==='undefined'||!navigator.credentials||typeof navigator.credentials.create!=='function'){ const u=new Error('Browser does not support WebAuthn'); u.name='AuthUnknownError'; return {data:null,error:u}; }
  const s=await ac._startPasskeyRegistration();
  if(!s||s.error||!s.data) return {data:null,error:(s&&s.error)||new Error('Could not start passkey registration')};
  const o=s.data.options||{}, native=typeof PublicKeyCredential!=='undefined'&&typeof PublicKeyCredential.parseCreationOptionsFromJSON==='function';
  let pub;
  if(native) pub=PublicKeyCredential.parseCreationOptionsFromJSON(o);
  else{
    pub=Object.assign({},o,{challenge:_pkB64ToBuf(o.challenge),user:Object.assign({},o.user,{id:_pkB64ToBuf(o.user&&o.user.id)})});
    if(o.excludeCredentials&&o.excludeCredentials.length) pub.excludeCredentials=o.excludeCredentials.map(function(c){ return Object.assign({},c,{id:_pkB64ToBuf(c.id),type:c.type||'public-key'}); });
  }
  /* the two lines that matter: only a phone or a security key. The server's residentKey and userVerification are kept. */
  pub.authenticatorSelection=Object.assign({},pub.authenticatorSelection,{authenticatorAttachment:'cross-platform'});
  pub.hints=['hybrid','security-key'];
  if(_pkPhoneAbort){ try{ _pkPhoneAbort.abort(); }catch(e){} }
  _pkPhoneAbort=typeof AbortController==='function'?new AbortController():null;
  const signal=_pkPhoneAbort?_pkPhoneAbort.signal:undefined;
  let cred;
  try{ cred=await navigator.credentials.create({publicKey:pub,signal:signal}); }
  catch(err){ return {data:null,error:_pkPhoneErr(err,pub)}; }
  if(!cred){ const u=new Error('Empty credential response'); u.name='WebAuthnUnknownError'; return {data:null,error:u}; }
  const ser=typeof cred.toJSON==='function'?cred.toJSON():{
    id:cred.id, rawId:cred.id,
    response:{attestationObject:_pkBufToB64(cred.response.attestationObject),clientDataJSON:_pkBufToB64(cred.response.clientDataJSON)},
    type:'public-key', clientExtensionResults:cred.getClientExtensionResults(),
    authenticatorAttachment:cred.authenticatorAttachment==null?undefined:cred.authenticatorAttachment
  };
  return await ac._verifyPasskeyRegistration({challengeId:s.data.challenge_id,credential:ser});
}
/* A passkey counts when it is not older than the verified authenticator app: the database ignores one added before the app (for example after an admin reset). A missing date counts. */
function _pkCounts(list,ver){
  const appAt=_pkWhen(ver,'created_at','createdAt');
  /* the database ignores EVERY passkey session while any passkey is older than the verified app (nex_second_step_ok), so one old passkey among new ones does not count */
  return !!(list&&list.length)&&list.every(function(p){ const t=_pkWhen(p,'created_at','createdAt'); return !appAt||!t||t>=appAt; });
}
/* The passkey as the second step after a password. Called from _nexCodeGate just before the code card. Resolves
   {ok:true} (the passkey was used and the database agrees), {code:true} (carry on to the code card: no counting passkey, the person chose the code, the list or the prompt failed, or the database did not agree)
   or {ok:false, why, msg} (cancelled or left idle, or the passkey belonged to somebody else). It never locks anyone out: any doubt goes to the code. */
async function _nexPasskeyAsk(ac,st,ver,opts){
  try{
    if(typeof pkBrowserOk!=='function'||!pkBrowserOk()) return {code:true};
    if(!ac||!ac.passkey||typeof ac.signInWithPasskey!=='function'||typeof pkFetchList!=='function') return {code:true};
    if(typeof pkServiceOn!=='function'||!(await pkServiceOn())) return {code:true};
    let l=await pkFetchList(ac); if(l.error) l=await pkFetchList(ac);
    if(l.error){ console.warn('nex passkey ask: the passkey list failed twice, asking the code'); return {code:true}; }
    if(!_pkCounts(l.list,ver)) return {code:true};
    const sub=_gatePassSub();
    if(opts&&opts.beforeCard) try{ opts.beforeCard(); }catch(e){}
    let other=false, viaPk=false;
    const r=await pkAsk({title:'Confirm it is you',
      text:'Use your passkey to finish signing in. Your browser will show a prompt, or a code to scan with your phone.',
      noInput:true,afterFade:true,okText:'Use my passkey',busyText:'Waiting for your passkey...',cancelText:'Cancel and sign out',altText:'Use code instead',idleMs:180000,
      check:async function(){
        let x=await pkCall(function(){ return ac.signInWithPasskey(); });
        if(x.error&&pkErrKind(x.error)==='expired') x=await pkCall(function(){ return ac.signInWithPasskey(); });
        const ses=x.data&&x.data.session;
        if(x.error||!ses){
          const k=pkErrKind(x.error);
          if(k==='cancel') return 'No passkey was used. Try again, or use your code instead.';
          if(k==='rate') return 'Too many attempts. Wait a few minutes and try again.';
          if(k==='network') return "Couldn't reach the sign-in service. Try again.";
          console.warn('nex passkey ask: the passkey did not work',x.error&&(x.error.message||x.error));
          return 'This device could not use the passkey. Use your code instead.';
        }
        /* The library has now swapped the sign-in for the passkey's own. It must be the same person who gave the password. */
        const uid=(ses.user&&ses.user.id)||'';
        if(!sub||!uid||uid!==sub){ other=true; try{ await pkDropSession(ac,'local'); }catch(e){} return ''; }
        const tok=ses.access_token||'';
        window._sbAuthToken=tok;   /* first: every lookup below uses this token */
        try{ await refreshSbAuthToken(); }catch(e){}
        if(!window._sbAuthToken) window._sbAuthToken=tok;
        viaPk=_mfaPasskeyFresh()&&await _mfaSecondStepOk();
        if(!viaPk) console.warn('nex passkey ask: the passkey worked but the database does not count it, asking the code');
        return '';
      }});
    if(r==='alt') return {code:true};
    if(r!==true) return {ok:false,why:'cancel',msg:'You were signed out because the sign-in was not finished. Sign in again to carry on.'};
    if(other) return {ok:false,why:'otherperson',msg:'That passkey belongs to a different person. Sign in again.'};
    return viaPk?{ok:true}:{code:true};
  }catch(e){ console.warn('nex passkey ask',e); return {code:true}; }
}
/* ---------- "Stay signed in" (idleguard.js) ----------
   The check behind the red 30-second panel. It runs in this (Nexus) tab only, because this tab holds the refresh token. It asks for what the person's own sign-in asks for:
   a passkey (with "Use code instead") when they have one that counts, else the authenticator code, else the password (people with no authenticator app).
   c.cancel is set so idleguard.js can close the card when its 2-minute limit runs out. Resolves true (extend), false (sign out) or 'other' (a passkey from a different person).
   Every problem stays on the card, never in a toast. A success hands the apps the new token. */
async function nexReconfirm(c){
  c=c||{};
  try{
    const ac=getAuthClient(); if(!ac) return false;
    await refreshSbAuthToken();
    const sub=_gatePassSub(); if(!sub) return false;
    let ver=null, listed=false;
    if(ac.mfa){
      for(let i=0;i<2&&!listed;i++){
        try{ const lf=await ac.mfa.listFactors(); if(lf&&!lf.error&&lf.data){ listed=true; ver=(lf.data.totp||[])[0]||null; } }catch(e){}
      }
      if(!listed) return false;   /* could not tell which check this person uses: never fall back to something weaker */
    }
    const done=async function(){
      await refreshSbAuthToken();
      try{
        const g=await ac.getSession(), s=g&&g.data&&g.data.session;
        if(s&&s.access_token) _authBroadcast({t:'tok',at:s.access_token,exp:s.expires_at||0});   /* a passkey check makes a new session: the apps need its token */
      }catch(e){}
      return !!window._sbAuthToken;
    };
    if(ver){
      /* passkey first when one counts */
      let pkOk=false;
      try{ pkOk=typeof pkBrowserOk==='function'&&pkBrowserOk()&&!!ac.passkey&&typeof ac.signInWithPasskey==='function'&&typeof pkFetchList==='function'&&typeof pkServiceOn==='function'&&await pkServiceOn(); }catch(e){ pkOk=false; }
      if(pkOk){
        let l=await pkFetchList(ac); if(l.error) l=await pkFetchList(ac);
        pkOk=!l.error&&_pkCounts(l.list,ver);
      }
      if(pkOk){
        let other=false;
        const r=await pkAsk({title:'Confirm it is you',text:'Use your passkey to stay signed in. Your browser will show a prompt, or a code to scan with your phone.',
          noInput:true,okText:'Use my passkey',busyText:'Waiting for your passkey...',cancelText:'Cancel and sign out',altText:'Use code instead',abortToken:c,
          check:async function(){
            let x=await pkCall(function(){ return ac.signInWithPasskey(); });
            if(x.error&&pkErrKind(x.error)==='expired') x=await pkCall(function(){ return ac.signInWithPasskey(); });
            const ses=x.data&&x.data.session;
            if(x.error||!ses){
              const k=pkErrKind(x.error);
              if(k==='cancel') return 'No passkey was used. Try again, or use your code instead.';
              if(k==='rate') return 'Too many attempts. Wait a few minutes and try again.';
              if(k==='network') return "Couldn't reach the sign-in service. Try again.";
              console.warn('nex stay signed in: the passkey did not work',x.error&&(x.error.message||x.error));
              return 'This device could not use the passkey. Use your code instead.';
            }
            const uid=(ses.user&&ses.user.id)||'';
            if(!uid||uid!==sub){ other=true; window._authExpiredHandled=true; try{ await pkDropSession(ac,'local'); }catch(e){} return ''; }   /* the library swapped the session for the other person's: drop it here only */
            const tok=ses.access_token||''; window._sbAuthToken=tok;
            try{ await refreshSbAuthToken(); }catch(e){}
            if(!window._sbAuthToken) window._sbAuthToken=tok;
            if(!(_mfaPasskeyFresh(PK_OPEN_FRESH_S)&&await _mfaSecondStepOk())) return 'This passkey could not be confirmed. Use your code instead.';
            return '';
          }});
        if(r===true) return other?'other':await done();
        if(r!=='alt') return false;
      }
      const o={maxTries:NEX_SIGNIN_TRIES,clockHint:true,cancelText:'Cancel and sign out',lockedCancelText:'Sign out',abortToken:c,lockedText:'Too many wrong codes. You will be signed out.'};
      const ok=await _mfaAskCodeInline(ac,ver.id,'Enter the 6-digit code from your authenticator app to stay signed in.',o);
      return ok?await done():false;
    }
    /* password-only sign-in */
    let wrong=0;
    const pw=await pkAsk({title:'Confirm it is you',text:'Enter your password to stay signed in.',label:'Password',inputType:'password',autocomplete:'current-password',okText:'Continue',cancelText:'Cancel and sign out',abortToken:c,
      lockedMsg:function(){ return wrong>=NEX_SIGNIN_TRIES?'Too many wrong passwords. You will be signed out.':''; },lockedCancelText:'Sign out',
      check:async function(v){ const m=await pkCheckPassword(v); if(m==='That password is incorrect.') wrong++; return m; }});
    return pw!==null?await done():false;
  }catch(e){ console.warn('nex stay signed in',e); return false; }
}
async function nexPasskeyStep(ac,st,opts){
  opts=opts||{};
  if(!NEX_PASSKEY_REQUIRED||!NEX_SIGNIN_CODE||!st||!st.allowed||!st.required){ _pkDueClear(); return {ok:true}; }
  const open=function(why){ console.warn('nex passkey step: letting the person through:',why); _pkDueClear(); return {ok:true}; };
  try{
    const sub=_gatePassSub();
    if(typeof pkBrowserOk!=='function'||!pkBrowserOk()) return open('this browser cannot use passkeys');
    if(!ac||!ac.passkey||typeof ac.registerPasskey!=='function'||typeof pkFetchList!=='function') return open('passkeys are not available in this sign-in client');
    if(typeof pkServiceOn!=='function'||!(await pkServiceOn())) return open('the sign-in service has passkeys off');
    let ver=opts.ver||null;
    if(!ver){ try{ const lf=await ac.mfa.listFactors(); ver=((lf&&lf.data&&lf.data.totp)||[])[0]||null; }catch(e){ console.warn('nex passkey step: could not read the authenticator list',e); } }
    let l=await pkFetchList(ac); if(l.error) l=await pkFetchList(ac);
    if(l.error) return open('the passkey list failed twice');
    if(_pkCounts(l.list,ver)){ _pkDueClear(); return {ok:true}; }
    const max=typeof PK_MAX!=='undefined'?PK_MAX:5;
    if(l.list.length>=max) return open('already at the most passkeys, none of them current: the person can tidy up in Profile');
    const left=sub?(NEX_PASSKEY_SKIPS>=100?NEX_PASSKEY_SKIPS:Math.max(0,NEX_PASSKEY_SKIPS-_pkSkipsUsed(sub))):0;   /* 100 or more = any number of times, whatever was counted before */
    if(opts.noCard){ if(left>0){ _pkDueClear(); return {ok:true}; } return {ok:false,why:'passkey'}; }   /* a saved session left at the card: the add is only offered, so it carries on (no card for whoever opens it next); with skipping switched off it is signed out */
    if(opts.beforeCard) try{ opts.beforeCard(); }catch(e){}
    try{ if(sub) localStorage.setItem('nx_pk_due',sub); }catch(e){}   /* closed with the card open: the next load asks again (nexPasskeyResume) */
    let added=false;
    /* phone or security key only (NEX_PASSKEY_PHONE_ONLY), when this sign-in client can do it; else the library's normal prompt */
    let phone=NEX_PASSKEY_PHONE_ONLY&&!_pkOnPhone();   /* only on a computer: on someone's own phone the passkey lives on that phone, which is the safe choice and the only one it can make */
    if(phone&&(typeof ac._startPasskeyRegistration!=='function'||typeof ac._verifyPasskeyRegistration!=='function')){
      phone=false; if(!_pkPhoneWarned){ _pkPhoneWarned=true; console.warn('nex passkey step: phone-only passkeys are not available in this sign-in client, using the normal passkey prompt'); }
    }
    const reg=function(){ return phone?_pkRegisterPhone(ac):ac.registerPasskey(); };   /* same rule as _pkRegister; kept inline so the card text and the call cannot disagree */
    const r=await pkAsk({title:'Add a passkey',
      text:phone?'Add a passkey to sign in with it instead of the 6-digit code from now on. Use your own phone or a security key. Your browser may show a code to scan with your phone.'
        :'Add a passkey to sign in with it instead of the 6-digit code from now on. Use your own phone or your own fingerprint. On a shared computer, choose your phone, never a PIN other people know.',
      noInput:true,afterFade:true,okText:'Add a passkey',busyText:'Waiting for your passkey...',cancelText:'Cancel and sign out',
      altText:left>0?(NEX_PASSKEY_SKIPS>=100?'Not now':'Not now ('+left+' left)'):'',escapeAlt:left>0,idleMs:180000,
      check:async function(){
        let x=await pkCall(reg);
        if(x.error&&pkErrKind(x.error)==='aal'){
          /* this session is not code-verified yet: refresh the token and try once more, else ask the code on the spot */
          try{ await refreshSbAuthToken(); }catch(e){}
          if(_mfaAal()!=='aal2'){
            if(!ver) return "Couldn't confirm your sign-in. Cancel and sign in again.";
            const ok=await _mfaAskCodeInline(ac,ver.id,'Enter the 6-digit code from your authenticator app to add your passkey.',{maxTries:NEX_SIGNIN_TRIES,clockHint:true});
            if(!ok) return 'Enter your code to add a passkey. Try again.';
          }
          x=await pkCall(reg);
        }
        if(!x.error){ added=true; return ''; }
        const k=pkErrKind(x.error);
        if(k==='duplicate') return 'This device already has an older passkey that Nexus cannot count. Open Profile, remove it, then add it again.';   /* this card only shows when no passkey counts, so a passkey already on this device is an old one (made before the authenticator app); say so instead of closing the card */
        if(k==='cancel') return 'No passkey was added. Try again, or ask an admin for help.';
        if(k==='rate') return 'Too many attempts. Wait a few minutes and try again.';
        if(k==='network') return "Couldn't reach the sign-in service. Try again.";
        if(k==='nosession') return 'Your session ended. Cancel and sign in again.';
        if(k==='aal') return "Couldn't confirm your sign-in. Cancel and sign in again.";
        console.warn('nex passkey step: add failed',x.error&&(x.error.message||x.error));
        return 'This device could not add a passkey. Try your phone.';
      }});
    if(r==='alt'){
      if(NEX_PASSKEY_SKIPS<100){ try{ localStorage.setItem('nx_pk_skip_'+sub,String(_pkSkipsUsed(sub)+1)); }catch(e){} }   /* a limited number of skips is counted; "any number" is not */
      _pkDueClear(); return {ok:true};
    }
    if(r!==true){ _pkPhoneCancel(); return {ok:false,why:'passkey'}; }   /* the marker stays until the caller signs out (signInAbort / doLogout clear it) */
    _pkDueClear(); try{ localStorage.removeItem('nx_pk_skip_'+sub); }catch(e){}
    if(added) setTimeout(function(){ try{ showToast('Passkey added.','success'); }catch(e){} },900);   /* success only; after the hub is open */
    return {ok:true};
  }catch(e){
    console.warn('nexPasskeyStep',e);
    return {ok:false,why:'error',msg:"Couldn't check your passkey. Check your connection and try again."};
  }
}
/* A saved session whose passkey step was interrupted (the tab was closed with the card open, nx_pk_due = the person's id) is asked again before the hub opens.
   Only that: a plain reload with no marker is not asked. Needs a code-verified session (adding a passkey is refused otherwise); any lookup that fails leaves the marker and lets the load go on. */
async function nexPasskeyResume(opts){
  opts=opts||{};
  try{
    let due=''; try{ due=localStorage.getItem('nx_pk_due')||''; }catch(e){}
    if(!due) return {ok:true};
    if(!NEX_PASSKEY_REQUIRED||!NEX_SIGNIN_CODE){ _pkDueClear(); return {ok:true}; }
    const sub=_gatePassSub();
    if(!sub||due!==sub||_mfaAal()!=='aal2') return {ok:true};   /* someone else's marker, or not a code-verified session: leave it alone */
    const ac=getAuthClient(); if(!ac||!ac.mfa) return {ok:true};
    let st=await _nexMfaState(); if(!st) st=await _nexMfaState();
    if(!st){ console.warn('nex passkey step: could not check who must add a passkey, letting the saved session through'); return {ok:true}; }
    const r=await nexPasskeyStep(ac,st,{noCard:true});
    if(!r.ok&&r.why==='error') return {ok:true};   /* a failed lookup never signs a saved session out */
    return r;
  }catch(e){ console.warn('nexPasskeyResume',e); return {ok:true}; }
}
/* What the sign-in callers use: the code step, then the passkey step for a fresh password sign-in. Passkey and restore modes, skipEnrol calls (the check before a forced reset)
   and passkeyIntro (the sign-in came from a passkey) never reach the passkey step, so they behave as the code step alone. */
async function nexSignInGate(opts){
  opts=opts||{};
  const fresh=(opts.mode||'password')==='password'&&!opts.skipEnrol&&!opts.passkeyIntro&&NEX_PASSKEY_REQUIRED&&NEX_SIGNIN_CODE;
  if(fresh){ try{ const s=_gatePassSub(); if(s) localStorage.setItem('nx_pk_due',s); }catch(e){} }   /* due from the moment the password works: a reload at the code card still ends at the passkey step */
  const g=await _nexCodeGate(opts);
  if(!g.ok) return g;
  if(g.viaPasskey){ _pkDueClear(); return {ok:true}; }   /* the passkey was the second step: the person has a counting passkey, so nothing to add */
  if(!fresh) return {ok:true};
  if(!g.st||!g.st.allowed||!g.st.required){ _pkDueClear(); return {ok:true}; }
  let ac=null; try{ ac=getAuthClient(); }catch(e){}
  if(!ac) return {ok:true};
  return await nexPasskeyStep(ac,g.st,{ver:g.ver,beforeCard:opts.beforeCard});
}
async function openGatedApp(ev,app,url){
  if(ev)ev.preventDefault();
  try{
    if(app==='nex'){
      let ok=false;
      try{ ok=await nexMfaGate(); }catch(e){ console.warn('nex mfa',e); showToast('Could not check the two-step code. Try again.','error'); return; }
      if(!ok) return;
    }
    const token=await makeAppToken(app, me);
    if(['shiftops','formcraft','slip','nex'].indexOf(app)>=0){
      let hasSess=false;
      try{ const pl=JSON.parse(decodeURIComponent(escape(atob(token.split('.')[0])))); hasSess=!!pl.sb_at; }catch(e){}
      if(!hasSess){ showToast('Your Nexus session has ended. Sign in again, then open the app.','error'); return; }
    }
    window.open(url+'#t='+encodeURIComponent(token),'_blank','noopener,noreferrer');
  }catch(e){
    showToast('Could not open app');
    console.warn('openGatedApp',e);
  }
}
/* Show the passkey button on the sign-in page only when this browser and the sign-in service both support passkeys. */
async function pkPaintLoginButton(){
  const box=document.getElementById('pkLoginBox'); if(!box) return;
  if(!NEX_PASSKEY_BUTTON){ box.style.display='none'; return; }   /* password then passkey is the only way in */
  let on=false;
  try{ const a=getAuthClient(); on=pkBrowserOk()&&!!a&&typeof a.signInWithPasskey==='function'&&await pkServiceOn(); }catch(e){}
  const wasHidden=box.style.display==='none';
  box.style.display=on?'':'none';
  if(!on) return;
  /* back to the plain starting look every time the sign-in page is shown (a sign-out can land here with the last attempt's words still on it) */
  const b=document.getElementById('pkLoginBtn'), t=document.getElementById('pkLoginTxt'), h=document.getElementById('pkLoginHint');
  if(b&&!b.classList.contains('pk-wait')){ b.disabled=false; if(t) t.textContent='Sign in with a passkey'; if(h) h.textContent=PK_HINT_IDLE; }
  if(wasHidden){ box.classList.remove('pk-swapin'); void box.offsetWidth; box.classList.add('pk-swapin'); }
}
function showAuth(s){
  try{ var _bo=document.getElementById('nexusBootOverlay'); if(_bo){ _bo.classList.add('nb-hide'); setTimeout(function(){ _bo.style.display='none'; },400); } }catch(e){}
  ["login","setpass","forgot","setnew"].forEach(p=>{var el=document.getElementById("pg-"+p);if(el)el.style.display="none";});
  const pg=document.getElementById("pg-"+s);
  pg.style.display = (s==="login") ? "" : "block";
  try{ document.getElementById("authLayer").classList.toggle("login-edge", s==="login"); }catch(e){}
  if(s==="login"){ pkPaintLoginButton().catch(function(){}); }
  /* If the last session ended on its own (not a deliberate sign-out), say so on the sign-in page. */
  try{
    const endedWhy=(s==="login")?sessionStorage.getItem('nx_session_ended'):null;
    if(endedWhy){
      sessionStorage.removeItem('nx_session_ended');
      if(!document.getElementById('nxEndedNote')){
        const n=document.createElement('div');
        n.id='nxEndedNote'; n.setAttribute('role','alert');
        n.style.cssText='margin:0 0 14px;padding:11px 14px;border-radius:10px;font-size:13px;line-height:1.45;font-weight:600;background:#fff7ed;color:#9a3412;border:1px solid #fdba74;';
        /* idleguard.js signs people out for inactivity and says why; any other value is a session that ended on its own */
        n.textContent=endedWhy==='idle'?'You were signed out after 12 hours with no activity. Sign in again to carry on.'
          :endedWhy==='confirm'?'You were signed out because the check was not finished. Sign in again to carry on.'
          :endedWhy==='other'?'You were signed out because that passkey belongs to a different person. Sign in again to carry on.'
          :'Your Nexus session ended, so you were signed out. Sign in again to carry on. Any app tabs you had open need to be opened again from here.';
        var host=pg.querySelector('.auth-right')||pg; host.insertBefore(n, host.firstChild);   /* inside the form column, not the page grid (it stretched across the left panel) */
      }
    }
  }catch(e){}
}

async function sbGet(t,f){
  const url=SB+"/rest/v1/"+t+(f||"");
  const r=await fetch(url,{headers:{"apikey":KEY,"Authorization":"Bearer "+_sbBearer()}});
  if(!r.ok){console.warn("sbGet failed:",t,r.status,await r.text().catch(()=>''));return[];}
  return r.json();
}
async function sbPost(t,b){return fetch(SB+"/rest/v1/"+t,{method:"POST",headers:{"apikey":KEY,"Authorization":"Bearer "+_sbBearer(),"Content-Type":"application/json","Prefer":"return=minimal"},body:JSON.stringify(b)});}
function _sbBearer(){ return window._sbAuthToken || KEY; }
async function refreshSbAuthToken(){
  try{
    const auth = getAuthClient();
    if(auth && auth.getSession){
      const { data } = await auth.getSession();
      window._sbAuthToken = (data && data.session && data.session.access_token) ? data.session.access_token : null;
    }
  }catch(e){ window._sbAuthToken = null; }
  try{
    if(_realtimeClient && _realtimeClient.realtime && _realtimeClient.realtime.setAuth){
      _realtimeClient.realtime.setAuth(window._sbAuthToken || KEY);
    }
  }catch(e){}
  return window._sbAuthToken;
}
async function hmacHex(secret,msg){
  const enc=new TextEncoder();
  const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const sig=await crypto.subtle.sign('HMAC',key,enc.encode(msg));
  return Array.from(new Uint8Array(sig)).map(x=>x.toString(16).padStart(2,'0')).join('');
}
async function makeAppToken(app,name){
  const payload={app:app,name:name||'',is_admin:(typeof myIsAdmin!=='undefined'&&myIsAdmin===true),exp:Date.now()+1000*60*5};
  try{
    const ac = getAuthClient();
    if(ac && ac.getSession){
      let { data } = await ac.getSession();
      let session = (data && data.session) ? data.session : null;
      // Only spend a refresh when the token is running low; an app is useful for a while, so give it a decent hour.
      const left = session && session.expires_at ? (session.expires_at*1000 - Date.now()) : 0;
      if(ac.refreshSession && (!session || left < 15*60*1000)){
        try{
          const r = await ac.refreshSession();
          if(r && !r.error && r.data && r.data.session) session = r.data.session;
        }catch(e){ /* fall through to the cached session */ }
      }
      // No refresh token ever leaves this tab. Apps ask this tab for fresh access tokens (startAuthBroker in nexus-core.js).
      if(session && session.access_token && (!session.expires_at || session.expires_at*1000 > Date.now()+30000)){
        payload.sb_at = session.access_token;
      }
    }
  }catch(e){}
  const json=JSON.stringify(payload);
  const b64=btoa(unescape(encodeURIComponent(json)));
  const sig=await hmacHex(APP_GATE_SECRET, b64);
  return b64+'.'+sig;
}
async function loadHubAccess(){
  try{
    const rows=await sbGet('app_access','?select=app,staff_name');
    const _c={formcraft:[],slip:[],dialtrac:[],borekade:[],shiftops:[],vgc:[],nex:[]};
    (rows||[]).forEach(r=>{ if(_c[r.app]) _c[r.app].push(r.staff_name); });
    window._accessCache=_c;
  }catch(e){ console.warn('loadHubAccess',e); }
  const _ac = window._accessCache || { formcraft:[], slip:[], dialtrac:[], borekade:[], shiftops:[], vgc:[], nex:[] };
  const fc=document.getElementById('hubcard-formcraft');
  const sl=document.getElementById('hubcard-slip');
  if(fc) fc.style.display=(_ac.formcraft||[]).includes(me)?'':'none';
  if(sl) sl.style.display=(_ac.slip||[]).includes(me)?'':'none';
  const nx=document.getElementById('hubcard-nex');
  if(nx) nx.style.display=((_ac.nex||[]).includes(me)||(typeof myIsAdmin!=='undefined'&&myIsAdmin))?'':'none';
  const so=document.getElementById('hubcard-shiftops');
  if(so) so.style.display=(_ac.shiftops||[]).includes(me)?'':'none';
  const bk=document.getElementById('hubcard-borekade');
  if(bk) bk.style.display=(_ac.borekade||[]).includes(me)?'':'none';
  const vg=document.getElementById('hubcard-vgc');
  if(vg) vg.style.display=(_ac.vgc||[]).includes(me)?'':'none';
  gateCallLog();
  try{ if(typeof hubRadialLayout==='function') hubRadialLayout(); }catch(e){}
  const adminArea=document.getElementById('hubAdminArea');
  if(adminArea) adminArea.style.display=(typeof myIsAdmin!=='undefined'&&myIsAdmin)?'block':'none';
}

/**
 * Reveal the Call Log tab. Everyone on the Enrolment team gets it
 * automatically; anyone outside Enrolment can be granted it individually
 * through the dialtrac access list. Runs at login, so the tab is there
 * without anyone having to visit Nodes first.
 */
async function gateCallLog(){
  try{
    const clNav=document.getElementById('nav-calllog');
    if(clNav) clNav.style.display = '';
    window._canCallLog = true;
  }catch(e){ console.warn('gateCallLog',e); }
}
function loadMe(){const n=sessionStorage.getItem("ou");if(n){me=n;return true;}return false;}
function saveMe(n){me=n;sessionStorage.setItem("ou",n);}


// (Legacy SHA-256 password hash() removed: logins use Supabase Auth, which stores bcrypt hashes server-side.)




let _realtimeClient = null;

async function markReactSeen(){ /* reactions retired */ }
async function markReplySeen(){ /* reply notifications retired */ }





















function toggleCalEventForm(){
  const today = (typeof _nxDayKey==='function') ? _nxDayKey(0) : new Date().toISOString().split('T')[0];
  if(typeof openNewEventForDate === 'function'){
    openNewEventForDate(today);
    return;
  }
  const form=document.getElementById('calEventForm');
  if(form){
    const showing=form.style.display!=='none';
    form.style.display=showing?'none':'block';
    if(!showing){
      const dateEl=document.getElementById('calEventDate');
      if(dateEl&&!dateEl.value)dateEl.value=today;
    }
  }
}

async function saveCalEvent(){
  const title=document.getElementById('calEventTitle').value.trim();
  const date=document.getElementById('calEventDate').value;
  const desc=document.getElementById('calEventDesc').value.trim();
  const err=document.getElementById('calEventErr');
  err.classList.remove('show');
  if(!title){err.textContent='Please enter a title.';err.classList.add('show');return;}
  if(!date){err.textContent='Please select a date.';err.classList.add('show');return;}
  const btn=document.getElementById('calEventSaveBtn');
  btn.disabled=true;btn.innerHTML='<span class="sp"></span>';
  try{
    await sbPost('calendar_events',{title,event_date:date,description:desc||null,created_by:me});
    document.getElementById('calEventTitle').value='';
    document.getElementById('calEventDate').value='';
    document.getElementById('calEventDesc').value='';
    document.getElementById('calEventForm').style.display='none';
    await loadBirthdays();
  }catch(e){
    console.warn(e);
    err.textContent='Failed to save event.';err.classList.add('show');
  }finally{
    btn.disabled=false;btn.textContent='Add';
  }
}

async function deleteCalEvent(id){
  if(!(await nxConfirm('This can’t be undone.',{title:'Delete this event?',okText:'Delete',danger:true}))) return;
  try{
    await fetch(SB+'/rest/v1/calendar_events?id=eq.'+id,{method:'DELETE',headers:{'apikey':KEY,'Authorization':'Bearer '+KEY}});
    await loadBirthdays();
  }catch(e){console.warn(e);}
}




document.addEventListener('click',function(e){
  const pop=document.getElementById('eventQuickPop');
  if(pop && pop.style.display==='block' && !pop.contains(e.target) && !e.target.closest('.cal-pill')){
    closeEventQuickPop();
  }
});

let _editingEventId = null;
let _currentViewEvent = null;

function openDayEventModal(dateStr){
  const d = new Date(dateStr+'T00:00:00');
  const items = (typeof calEventsOnDay === 'function') ? calEventsOnDay(d) : [];

  let bd = document.getElementById('dayEventBackdrop');
  if(!bd){
    bd = document.createElement('div');
    bd.id = 'dayEventBackdrop';
    bd.style.cssText = 'position:fixed;inset:0;z-index:9500;background:rgba(15,23,42,.5);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);display:flex;align-items:flex-end;justify-content:center;padding:0;';
    document.body.appendChild(bd);
    bd.addEventListener('click', function(e){ if(e.target===bd) bd.style.display='none'; });
  }

  const dStr = d.toLocaleDateString('en-AU',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  const isToday = (function(){ const t=new Date(); t.setHours(0,0,0,0); return d.getTime()===t.getTime(); })();

  function renderRow(it){
    const colors = {event:'var(--accent)', bday:'#db2777', holiday:'#dc2626', task:'#3b82f6'};
    const labels = {event:'Event', bday:'Birthday', holiday:'Public holiday', task:'Task'};
    const c = colors[it.type] || '#64748b';
    const tStr = it.time ? String(it.time).slice(0,5) : (it.type==='holiday' ? 'Holiday' : 'All day');
    const titleEsc = esc(it.title||'');
    const evId = (it.type==='event' && it.ev) ? it.ev.id : null;
    const click = evId ? 'onclick="document.getElementById(\'dayEventBackdrop\').style.display=\'none\';viewEvent(\''+evId+'\',event)" style="cursor:pointer;"' : 'style="cursor:default;"';
    const doneStyle = it.done ? ';opacity:.5;text-decoration:line-through;' : '';
    return '<div '+click+' style="display:flex;align-items:flex-start;gap:12px;padding:12px;border-radius:10px;background:var(--ui-surface-2,#f8fafc);margin-bottom:6px;'+doneStyle+'">'+
      '<div style="width:4px;align-self:stretch;border-radius:4px;background:'+c+';flex-shrink:0;"></div>'+
      '<div style="flex:1;min-width:0;">'+
        '<div style="font-size:14px;font-weight:600;color:var(--ui-ink,#0f172a);">'+titleEsc+'</div>'+
        '<div style="font-size:11.5px;color:var(--ui-ink-3,#64748b);margin-top:3px;">'+labels[it.type]+' · '+tStr+'</div>'+
      '</div>'+
    '</div>';
  }

  bd.innerHTML = '<div style="background:var(--ui-surface,#fff);border-radius:18px 18px 0 0;width:100%;max-width:520px;max-height:85dvh;display:flex;flex-direction:column;box-shadow:0 -10px 40px rgba(15,23,42,.2);" onclick="event.stopPropagation()">'+
    '<div style="padding:14px 16px 8px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--ui-line-soft,#f1f5f9);">'+
      '<div>'+
        '<div style="font-size:11px;font-weight:700;color:'+(isToday?'var(--accent)':'#94a3b8')+';text-transform:uppercase;letter-spacing:.06em;">'+(isToday?'Today':d.toLocaleDateString('en-AU',{weekday:'short'}))+'</div>'+
        '<div style="font-size:17px;font-weight:700;color:var(--ui-ink,#0f172a);letter-spacing:-.01em;margin-top:2px;">'+dStr+'</div>'+
      '</div>'+
      '<button onclick="document.getElementById(\'dayEventBackdrop\').style.display=\'none\'" style="background:var(--ui-surface-3,#f1f5f9);color:var(--ui-ink-3,#64748b);border:none;width:32px;height:32px;border-radius:50%;cursor:pointer;font-size:18px;line-height:1;">×</button>'+
    '</div>'+
    '<div style="padding:14px 16px;flex:1;overflow-y:auto;">'+
      (items.length ? items.map(renderRow).join('') :
        '<div style="text-align:center;color:var(--ui-ink-4,#94a3b8);padding:40px 20px;font-size:13px;">Nothing scheduled.</div>')+
    '</div>'+
    '<div style="padding:12px 16px;border-top:1px solid var(--ui-line-soft,#f1f5f9);">'+
      '<button onclick="document.getElementById(\'dayEventBackdrop\').style.display=\'none\';openNewEventForDate(\''+dateStr+'\')" style="width:100%;background:var(--accent);color:#fff;border:none;border-radius:10px;padding:11px;font-size:14px;font-weight:600;cursor:pointer;font-family:inherit;">+ Add new event</button>'+
    '</div>'+
  '</div>';

  if(document.documentElement.getAttribute('data-theme')==='dark'){
    const inner = bd.firstElementChild;
    inner.style.background = '#131820';
    inner.style.color = '#d4d8e0';
    inner.querySelectorAll('div[style*="background:var(--ui-surface-2,#f8fafc)"]').forEach(function(d){
      d.style.background = '#0d1117';
    });
    inner.querySelectorAll('div[style*="color:var(--ui-ink,#0f172a)"]').forEach(function(d){
      d.style.color = '#f1f5f9';
    });
    inner.querySelectorAll('div[style*="border-bottom:1px solid var(--ui-line-soft,#f1f5f9)"], div[style*="border-top:1px solid var(--ui-line-soft,#f1f5f9)"]').forEach(function(d){
      d.style.borderColor = '#1f2530';
    });
  }

  bd.style.display='flex';
}

function parseNaturalEvent(input){
  if(!input) return null;
  let text = String(input).trim();
  let time = null;
  let date = null;

  const timeRe = /\b(at\s+)?(\d{1,2})(:(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)\b/i;
  const time24Re = /\bat\s+(\d{1,2}):(\d{2})\b/;
  const namedTime = /\b(noon|midnight|midday)\b/i;

  let m = text.match(timeRe);
  if(m){
    let h = parseInt(m[2]);
    const mm = m[4] ? parseInt(m[4]) : 0;
    const ampm = m[5].toLowerCase().replace(/\./g,'');
    if(ampm.startsWith('p') && h < 12) h += 12;
    if(ampm.startsWith('a') && h === 12) h = 0;
    time = String(h).padStart(2,'0')+':'+String(mm).padStart(2,'0');
    text = text.replace(m[0], '').trim();
  } else if((m = text.match(time24Re))){
    const h = parseInt(m[1]);
    const mm = parseInt(m[2]);
    if(h>=0 && h<24){
      time = String(h).padStart(2,'0')+':'+String(mm).padStart(2,'0');
      text = text.replace(m[0], '').trim();
    }
  } else if((m = text.match(namedTime))){
    const w = m[1].toLowerCase();
    if(w === 'midnight') time = '00:00';
    else time = '12:00';
    text = text.replace(m[0], '').trim();
  }

  const today = new Date();
  const tomorrowRe = /\b(tomorrow|tmrw|tmw)\b/i;
  const todayRe = /\b(today)\b/i;
  const dayRe = /\b(this\s+|next\s+)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|tues|wed|thu|thurs|fri|sat|sun)\b/i;
  const months = {jan:0,january:0,feb:1,february:1,mar:2,march:2,apr:3,april:3,may:4,jun:5,june:5,jul:6,july:6,aug:7,august:7,sep:8,sept:8,september:8,oct:9,october:9,nov:10,november:10,dec:11,december:11};
  const dayMonthRe = /\b(\d{1,2})(st|nd|rd|th)?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december)\b/i;
  const monthDayRe = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december)\s+(\d{1,2})(st|nd|rd|th)?\b/i;
  const slashRe = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/;
  const isoRe = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/;

  if((m = text.match(todayRe))){
    date = today;
    text = text.replace(m[0], '').trim();
  } else if((m = text.match(tomorrowRe))){
    date = new Date(today); date.setDate(date.getDate()+1);
    text = text.replace(m[0], '').trim();
  } else if((m = text.match(isoRe))){
    const y = parseInt(m[1]), mo = parseInt(m[2])-1, d = parseInt(m[3]);
    if(y > 1900 && mo>=0 && mo<12 && d>=1 && d<=31){
      date = new Date(y, mo, d);
      text = text.replace(m[0], '').trim();
    }
  } else if((m = text.match(dayMonthRe))){
    const d = parseInt(m[1]);
    const mo = months[m[3].toLowerCase()];
    if(mo !== undefined && d>=1 && d<=31){
      let y = today.getFullYear();
      const candidate = new Date(y, mo, d);
      if(candidate < new Date(today.getFullYear(), today.getMonth(), today.getDate()-1)){
        y++;
      }
      date = new Date(y, mo, d);
      text = text.replace(m[0], '').trim();
    }
  } else if((m = text.match(monthDayRe))){
    const mo = months[m[1].toLowerCase()];
    const d = parseInt(m[2]);
    if(mo !== undefined && d>=1 && d<=31){
      let y = today.getFullYear();
      const candidate = new Date(y, mo, d);
      if(candidate < new Date(today.getFullYear(), today.getMonth(), today.getDate()-1)){
        y++;
      }
      date = new Date(y, mo, d);
      text = text.replace(m[0], '').trim();
    }
  } else if((m = text.match(slashRe))){
    const a = parseInt(m[1]), b = parseInt(m[2]);
    let y = m[3] ? parseInt(m[3]) : today.getFullYear();
    if(y < 100) y += 2000;
    let dd, mo;
    if(a > 12 && b <= 12){ dd=a; mo=b-1; }
    else if(b > 12 && a <= 12){ dd=b; mo=a-1; }
    else { dd=a; mo=b-1; }
    if(dd>=1 && dd<=31 && mo>=0 && mo<12){
      const candidate = new Date(y, mo, dd);
      if(!m[3] && candidate < new Date(today.getFullYear(), today.getMonth(), today.getDate()-1)){
        y++;
      }
      date = new Date(y, mo, dd);
      text = text.replace(m[0], '').trim();
    }
  } else if((m = text.match(dayRe))){
    const days = ['sun','mon','tue','wed','thu','fri','sat'];
    const longDays = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
    let target = m[2].toLowerCase();
    let idx = longDays.indexOf(target);
    if(idx<0) idx = days.indexOf(target.slice(0,3));
    if(idx<0) idx = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'].indexOf(target);
    if(idx>=0){
      const dow = today.getDay();
      let diff = idx - dow;
      const isNext = m[1] && /next/i.test(m[1]);
      if(diff<=0 || isNext) diff += 7;
      date = new Date(today); date.setDate(date.getDate()+diff);
      text = text.replace(m[0], '').trim();
    }
  }

  text = text.replace(/^(at|on)\s+/i,'').replace(/\s+(at|on)$/i,'').trim();
  text = text.replace(/\s{2,}/g, ' ');

  return {
    title: text || '(Untitled)',
    time: time,
    date: date ? (date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0')) : null
  };
}

function openNewEventForDate(dateStr){
  _editingEventId = null;
  document.getElementById('eventModalTitle').textContent = 'New Event';
  document.getElementById('eventModalSaveBtn').textContent = 'Add';
  document.getElementById('evmTitle').value = '';
  document.getElementById('evmDesc').value = '';
  document.getElementById('evmDate').value = dateStr;
  document.getElementById('evmTime').value = '09:00';
  document.getElementById('evmAllDay').checked = true;
  document.getElementById('evmTimeRow').style.display = 'none';
  document.getElementById('evmDeleteBtn').style.display = 'none';
  document.getElementById('eventModal').style.display = 'flex';
  const titleEl = document.getElementById('evmTitle');
  titleEl.placeholder = 'e.g. Lunch with Mom at 1pm';
  if(!titleEl._nlBound){
    titleEl._nlBound = true;
    let nlTimer = null;
    titleEl.addEventListener('input', function(){
      clearTimeout(nlTimer);
      nlTimer = setTimeout(function(){
        const parsed = parseNaturalEvent(titleEl.value);
        if(!parsed) return;
        if(parsed.time){
          document.getElementById('evmTime').value = parsed.time;
          document.getElementById('evmAllDay').checked = false;
          document.getElementById('evmTimeRow').style.display = 'block';
        }
        if(parsed.date){
          document.getElementById('evmDate').value = parsed.date;
        }
        let hint = document.getElementById('nlHint');
        if(!hint){
          hint = document.createElement('div');
          hint.id = 'nlHint';
          hint.style.cssText = 'font-size:11px;color:var(--accent);margin-top:4px;font-weight:600;display:flex;align-items:center;gap:5px;';
          titleEl.parentNode.appendChild(hint);
        }
        const parts = [];
        if(parsed.time){
          const [hh,mm] = parsed.time.split(':');
          const h = parseInt(hh);
          const ampm = h<12?'am':'pm';
          const h12 = h%12 || 12;
          parts.push(h12+(mm!=='00'?':'+mm:'')+ampm);
        }
        if(parsed.date){
          const dd = new Date(parsed.date+'T00:00:00');
          parts.push(dd.toLocaleDateString('en-AU',{weekday:'short',day:'numeric',month:'short'}));
        }
        if(parts.length){
          hint.textContent = 'Detected: '+parts.join(' · ');
          hint.style.display = '';
        } else {
          hint.style.display = 'none';
        }
      }, 350);
    });
  }
  setTimeout(function(){ document.getElementById('evmTitle').focus(); }, 100);
}

function viewEvent(evId, clickEvt){
  if(clickEvt && clickEvt.stopPropagation) clickEvt.stopPropagation();
  const ev = calEvents.find(function(e){return String(e.id)===String(evId);});
  if(!ev){
    if(typeof showToast==='function') showToast('Event not found');
    return;
  }
  _currentViewEvent = ev;

  let bd = document.getElementById('eventViewBackdrop');
  if(!bd){
    bd = document.createElement('div');
    bd.id = 'eventViewBackdrop';
    bd.style.cssText = 'position:fixed;inset:0;z-index:9500;background:rgba(15,23,42,.5);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;padding:16px;';
    document.body.appendChild(bd);
    bd.addEventListener('click', function(e){ if(e.target===bd) closeEventQuickPop(); });
  }
  const d = new Date((ev.event_date||'')+'T00:00:00');
  const dateStr = isNaN(d)?'':d.toLocaleDateString('en-AU',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  const timeStr = ev.event_time ? ev.event_time.slice(0,5) : 'All day';
  const canEdit = myIsAdmin || (ev.created_by === me);
  const titleSafe = String(ev.title||'(No title)').replace(/</g,'&lt;');
  const descSafe = esc(ev.description||'');
  const whoLine = ev.created_by ? ('<div style="font-size:11.5px;color:var(--ui-ink-4,#94a3b8);margin-top:8px;">Added by '+esc(ev.created_by)+'</div>') : '';

  bd.innerHTML = '<div style="background:var(--ui-surface,#fff);border-radius:14px;width:100%;max-width:380px;padding:20px 22px;box-shadow:0 24px 60px rgba(15,23,42,.3);position:relative;" onclick="event.stopPropagation()">'+
    '<button onclick="closeEventQuickPop()" style="position:absolute;top:10px;right:12px;background:none;border:none;font-size:22px;line-height:1;color:var(--ui-ink-4,#94a3b8);cursor:pointer;padding:4px 8px;border-radius:6px;" aria-label="Close">×</button>'+
    '<div style="font-size:11px;font-weight:700;color:var(--accent);text-transform:uppercase;letter-spacing:.06em;margin-bottom:8px;">Event</div>'+
    '<div style="font-size:18px;font-weight:700;color:var(--ui-ink,#0f172a);letter-spacing:-.01em;margin-bottom:6px;padding-right:30px;">'+titleSafe+'</div>'+
    '<div style="font-size:13px;color:var(--ui-ink-2b,#475569);margin-bottom:'+(descSafe?'12px':'4px')+';">'+dateStr+' · '+timeStr+'</div>'+
    (descSafe?'<div style="font-size:13.5px;color:var(--ui-ink,#0f172a);margin-top:10px;line-height:1.5;white-space:pre-wrap;background:var(--ui-surface-2,#f8fafc);padding:10px 12px;border-radius:8px;">'+descSafe+'</div>':'')+
    whoLine+
    (canEdit ? '<div style="display:flex;gap:8px;margin-top:16px;">'+
      '<button onclick="editEventFromPop()" style="flex:1;background:var(--accent);color:#fff;border:none;border-radius:8px;padding:10px;font-size:13px;font-weight:600;cursor:pointer;font-family:inherit;">Edit</button>'+
      '<button onclick="deleteEventFromPop()" style="background:#fef2f2;color:#dc2626;border:none;border-radius:8px;padding:10px 14px;font-size:13px;font-weight:600;cursor:pointer;font-family:inherit;">Delete</button>'+
    '</div>' : '')+
  '</div>';

  if(document.documentElement.getAttribute('data-theme')==='dark'){
    const inner = bd.firstElementChild;
    inner.style.background = '#131820';
    inner.style.boxShadow = '0 24px 60px rgba(0,0,0,.5),0 0 0 1px #1f2530';
    const head = inner.querySelectorAll('div');
    if(head[1]) head[1].style.color='#f1f5f9';
    const desc = inner.querySelector('div[style*="background:var(--ui-surface-2,#f8fafc)"]');
    if(desc){ desc.style.background='#0d1117'; desc.style.color='#d4d8e0'; }
  }

  bd.style.display='flex';
}

function closeEventQuickPop(){
  const bd = document.getElementById('eventViewBackdrop');
  if(bd) bd.style.display='none';
  const pop = document.getElementById('eventQuickPop');
  if(pop){ pop.style.display='none'; pop.style.transform=''; }
  _currentViewEvent = null;
}

document.addEventListener('keydown', function(e){
  if(e.key === 'Escape'){
    const bd = document.getElementById('eventViewBackdrop');
    if(bd && bd.style.display !== 'none') closeEventQuickPop();
  }
});

function editEventFromPop(){
  const ev = _currentViewEvent;
  closeEventQuickPop();
  if(!ev) return;
  _editingEventId = ev.id;
  document.getElementById('eventModalTitle').textContent = 'Edit Event';
  document.getElementById('eventModalSaveBtn').textContent = 'Save';
  document.getElementById('evmTitle').value = ev.title || '';
  document.getElementById('evmDesc').value = ev.description || '';
  document.getElementById('evmDate').value = ev.event_date || '';
  document.getElementById('evmTime').value = ev.event_time || '09:00';
  document.getElementById('evmAllDay').checked = !ev.event_time;
  document.getElementById('evmTimeRow').style.display = ev.event_time ? 'none' : 'flex';
  document.getElementById('evmDeleteBtn').style.display = 'block';
  document.getElementById('eventModalSaveBtn').style.display = 'block';
  document.getElementById('eventModal').style.display = 'flex';
}

async function deleteEventFromPop(){
  const ev = _currentViewEvent;
  if(!ev) return;
  if(!(await nxConfirm('This can’t be undone.',{title:'Delete this event?',okText:'Delete',danger:true}))) return;
  closeEventQuickPop();
  try{
    await fetch(SB+'/rest/v1/calendar_events?id=eq.'+ev.id,{
      method:'DELETE',headers:{'apikey':KEY,'Authorization':'Bearer '+KEY}
    });
    await loadBirthdays();
    showToast('Event deleted');
  }catch(e){ showToast('Failed to delete'); }
}

function closeEventModal(){
  document.getElementById('eventModal').style.display = 'none';
  _editingEventId = null;
  ['evmTitle','evmDesc','evmDate','evmTime','evmAllDay'].forEach(function(id){
    const el = document.getElementById(id);
    if(el){ el.readOnly = false; el.disabled = false; }
  });
  document.getElementById('eventModalSaveBtn').style.display = 'block';
}

function toggleEventTimeFields(){
  const allDay = document.getElementById('evmAllDay').checked;
  document.getElementById('evmTimeRow').style.display = allDay ? 'none' : 'flex';
}

async function saveEventFromModal(){
  let title = document.getElementById('evmTitle').value.trim();
  if(typeof parseNaturalEvent === 'function'){
    const parsed = parseNaturalEvent(title);
    if(parsed && parsed.title) title = parsed.title;
  }
  const desc = document.getElementById('evmDesc').value.trim();
  const date = document.getElementById('evmDate').value;
  const allDay = document.getElementById('evmAllDay').checked;
  const time = document.getElementById('evmTime').value;
  if(!title){ showToast('Please enter a title'); return; }
  if(!date){ showToast('Please select a date'); return; }
  const btn = document.getElementById('eventModalSaveBtn');
  btn.disabled = true; btn.textContent = 'Saving...';
  try{
    const payload = {
      title: title,
      event_date: date,
      description: desc || null,
      event_time: allDay ? null : (time || null)
    };
    if(_editingEventId){
      await fetch(SB+'/rest/v1/calendar_events?id=eq.'+_editingEventId, {
        method:'PATCH',
        headers:{'apikey':KEY,'Authorization':'Bearer '+KEY,'Content-Type':'application/json','Prefer':'return=minimal'},
        body:JSON.stringify(payload)
      });
    } else {
      payload.created_by = me;
      await sbPost('calendar_events', payload);
    }
    closeEventModal();
    await loadBirthdays();
    showToast(_editingEventId ? 'Event updated' : 'Event added');
  }catch(e){
    showToast('Failed to save');
  }finally{
    btn.disabled = false;
    btn.textContent = _editingEventId ? 'Save' : 'Add';
  }
}

async function deleteEventFromModal(){
  if(!_editingEventId) return;
  if(!(await nxConfirm('This can’t be undone.',{title:'Delete this event?',okText:'Delete',danger:true}))) return;
  try{
    await fetch(SB+'/rest/v1/calendar_events?id=eq.'+_editingEventId, {
      method:'DELETE',
      headers:{'apikey':KEY,'Authorization':'Bearer '+KEY}
    });
    closeEventModal();
    await loadBirthdays();
    showToast('Event deleted');
  }catch(e){
    showToast('Failed to delete');
  }
}


let bdayData=[], bdayViewDate=new Date(), calEvents=[];

const AU_HOLIDAYS={
  '2025-01-01':'New Year\'s Day',
  '2025-01-27':'Australia Day (observed)',
  '2025-04-18':'Good Friday',
  '2025-04-19':'Easter Saturday',
  '2025-04-20':'Easter Sunday',
  '2025-04-21':'Easter Monday',
  '2025-04-25':'Anzac Day',
  '2025-06-09':'King\'s Birthday',
  '2025-08-04':'Bank Holiday',
  '2025-10-06':'Labour Day',
  '2025-12-25':'Christmas Day',
  '2025-12-26':'Boxing Day',
  '2026-01-01':'New Year\'s Day',
  '2026-01-26':'Australia Day',
  '2026-04-03':'Good Friday',
  '2026-04-04':'Easter Saturday',
  '2026-04-05':'Easter Sunday',
  '2026-04-06':'Easter Monday',
  '2026-04-25':'Anzac Day',
  '2026-06-08':'King\'s Birthday',
  '2026-08-03':'Bank Holiday',
  '2026-10-05':'Labour Day',
  '2026-12-25':'Christmas Day',
  '2026-12-26':'Boxing Day',
  '2027-01-01':'New Year\'s Day',
  '2027-01-26':'Australia Day',
  '2027-03-26':'Good Friday',
  '2027-03-27':'Easter Saturday',
  '2027-03-28':'Easter Sunday',
  '2027-03-29':'Easter Monday',
  '2027-04-25':'Anzac Day',
  '2027-06-14':'King\'s Birthday',
  '2027-08-02':'Bank Holiday',
  '2027-10-04':'Labour Day',
  '2027-12-25':'Christmas Day',
  '2027-12-27':'Boxing Day (observed)',
};

async function loadBirthdays(){
  const el=document.getElementById('birthdayList');
  if(!el)return;
  bdayViewDate=new Date();
  try{
    const [bdRows, evRows]=await Promise.all([
      sbGet('staff_credentials','?select=staff_name,birthday&birthday=not.is.null'),
      sbGet('calendar_events','?order=event_date.asc')
    ]);
    bdayData=bdRows;
    calEvents=evRows||[];
  }catch(e){console.warn(e);}
  const addBtn=document.getElementById('calAddEventBtn');
  if(addBtn)addBtn.style.display='inline';
  renderBdayCalendar();
  renderCalPreview();
}

let calView = localStorage.getItem('oscars_calview') || 'month';

function setCalView(v){
  calView = v;
  localStorage.setItem('oscars_calview', v);
  document.querySelectorAll('.cal-view-btn').forEach(function(b){
    b.classList.toggle('active', b.getAttribute('data-view')===v);
  });
  renderBdayCalendar();
}

function calPrev(){
  if(calView==='day') bdayViewDate=new Date(bdayViewDate.getFullYear(),bdayViewDate.getMonth(),bdayViewDate.getDate()-1);
  else if(calView==='week') bdayViewDate=new Date(bdayViewDate.getFullYear(),bdayViewDate.getMonth(),bdayViewDate.getDate()-7);
  else if(calView==='year') bdayViewDate=new Date(bdayViewDate.getFullYear()-1,0,1);
  else bdayViewDate=new Date(bdayViewDate.getFullYear(),bdayViewDate.getMonth()-1,1);
  renderBdayCalendar();
}
function calNext(){
  if(calView==='day') bdayViewDate=new Date(bdayViewDate.getFullYear(),bdayViewDate.getMonth(),bdayViewDate.getDate()+1);
  else if(calView==='week') bdayViewDate=new Date(bdayViewDate.getFullYear(),bdayViewDate.getMonth(),bdayViewDate.getDate()+7);
  else if(calView==='year') bdayViewDate=new Date(bdayViewDate.getFullYear()+1,0,1);
  else bdayViewDate=new Date(bdayViewDate.getFullYear(),bdayViewDate.getMonth()+1,1);
  renderBdayCalendar();
}
function calToday(){
  bdayViewDate=new Date();
  if(typeof updateCalendarNepaliLabel==='function') setTimeout(updateCalendarNepaliLabel,50);
  if(calView==='month') bdayViewDate.setDate(1);
  if(calView==='year') bdayViewDate=new Date(bdayViewDate.getFullYear(),0,1);
  renderBdayCalendar();
}





setTimeout(function(){
  document.querySelectorAll('.cal-view-btn').forEach(function(b){
    b.classList.toggle('active', b.getAttribute('data-view')===calView);
  });
}, 0);

function calEventsOnDay(d){
  const items=[];
  const yyyy = d.getFullYear();
  const mm = d.getMonth();
  const dd = d.getDate();
  (calEvents||[]).forEach(function(ev){
    if(!ev.event_date) return;
    const ed = new Date(ev.event_date+'T00:00:00');
    if(ed.getFullYear()===yyyy && ed.getMonth()===mm && ed.getDate()===dd){
      items.push({type:'event', title:ev.title, time:ev.event_time, ev:ev});
    }
  });
  (bdayData||[]).forEach(function(r){
    if(!r.birthday) return;
    const b = new Date(r.birthday+'T00:00:00');
    if(b.getMonth()===mm && b.getDate()===dd){
      items.push({type:'bday', title:r.staff_name+"'s birthday"});
    }
  });
  const dateStr = yyyy+'-'+String(mm+1).padStart(2,'0')+'-'+String(dd).padStart(2,'0');
  if(AU_HOLIDAYS[dateStr]){
    items.push({type:'holiday', title:AU_HOLIDAYS[dateStr]});
  }
  return items;
}

function renderCalPreview(){
  const el = document.getElementById('calPreviewList');
  if(!el) return;
  const today = new Date(); today.setHours(0,0,0,0);
  const horizon = new Date(today); horizon.setDate(horizon.getDate()+30);

  const items = [];
  (calEvents||[]).forEach(function(ev){
    if(!ev.event_date) return;
    const d = new Date(ev.event_date+'T00:00:00');
    if(d >= today && d <= horizon){
      items.push({date:d, type:'event', title:ev.title, desc:ev.description});
    }
  });
  (bdayData||[]).forEach(function(r){
    if(!r.birthday) return;
    const b = new Date(r.birthday+'T00:00:00');
    const thisYear = new Date(today.getFullYear(), b.getMonth(), b.getDate());
    if(thisYear >= today && thisYear <= horizon){
      items.push({date:thisYear, type:'bday', title:r.staff_name.split(' ')[0]+"'s birthday"});
    }
  });
  Object.entries(AU_HOLIDAYS).forEach(function(e){
    const d = new Date(e[0]+'T00:00:00');
    if(d >= today && d <= horizon){
      items.push({date:d, type:'holiday', title:e[1]});
    }
  });

  items.sort(function(a,b){return a.date - b.date;});
  const top = items.slice(0,5);

  if(!top.length){
    el.innerHTML = '<div style="color:var(--ui-ink-4,#94a3b8);font-size:13px;padding:12px 0;">Nothing upcoming in the next 30 days.</div>';
    return;
  }

  const colorMap = {event:'var(--accent)', bday:'#db2777', holiday:'#dc2626'};
  const iconMap = {event:'●', bday:'●', holiday:'●'};
  el.innerHTML = top.map(function(it){
    const dateStr = it.date.toLocaleDateString('en-AU',{weekday:'short', day:'numeric', month:'short'});
    const c = colorMap[it.type];
    const isBday = it.type === 'bday';
    return '<div style="display:flex;align-items:center;gap:10px;padding:9px 2px;border-bottom:1px solid var(--ui-line-soft,#f1f5f9);">'+
      '<div style="width:4px;height:32px;border-radius:4px;background:'+c+';flex-shrink:0;"></div>'+
      '<div style="flex:1;min-width:0;">'+
        '<div style="font-size:13px;font-weight:600;color:var(--text, var(--ui-ink,#0f172a));white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">'+it.title.replace('🎂 ','')+'</div>'+
        '<div style="font-size:11.5px;color:var(--ui-ink-3,#64748b);margin-top:1px;">'+dateStr+'</div>'+
      '</div>'+
      '</div>';
  }).join('');
  el.querySelector('div:last-child').style.borderBottom = 'none';
}

function renderDayView(el, lbl){
  if(typeof updateCalendarNepaliLabel==='function') setTimeout(updateCalendarNepaliLabel,0);
  const d = new Date(bdayViewDate);
  const today = new Date(); today.setHours(0,0,0,0);
  const isToday = today.getTime() === new Date(d.getFullYear(),d.getMonth(),d.getDate()).getTime();
  if(lbl) lbl.textContent = d.toLocaleDateString('en-AU',{day:'numeric',month:'long',year:'numeric'});

  const items = calEventsOnDay(d);
  const byHour = {};
  const allDay = [];
  items.forEach(function(it){
    if(it.time){
      const h = parseInt(String(it.time).slice(0,2), 10);
      if(!byHour[h]) byHour[h] = [];
      byHour[h].push(it);
    } else {
      allDay.push(it);
    }
  });

  let html = '<div class="cal-day-view">';
  html += '<div class="cal-day-hd"><div class="cal-day-hd-date">'+d.toLocaleDateString('en-AU',{weekday:'long',day:'numeric',month:'long'})+'</div>';
  html += '<div class="cal-day-hd-sub">'+(isToday?'Today · ':'')+items.length+' event'+(items.length!==1?'s':'')+'</div></div>';

  html += '<div class="cal-day-hours">';
  if(allDay.length){
    html += '<div class="cal-day-hour"><div class="cal-day-hour-label">All day</div><div class="cal-day-hour-events">';
    allDay.forEach(function(it){
      html += renderDayEvent(it);
    });
    html += '</div></div>';
  }
  for(let h=0; h<=23; h++){
    const evs = byHour[h] || [];
    let hourLbl;
    if(h===0) hourLbl = '12 AM';
    else if(h===12) hourLbl = '12 PM';
    else if(h<12) hourLbl = h + ' AM';
    else hourLbl = (h-12) + ' PM';
    html += '<div class="cal-day-hour"><div class="cal-day-hour-label">'+hourLbl+'</div><div class="cal-day-hour-events">';
    evs.forEach(function(it){ html += renderDayEvent(it); });
    html += '</div></div>';
  }
  html += '</div>';
  if(!items.length){
    html += '<div class="cal-day-empty" style="padding:24px 16px;">Nothing scheduled today. Tap + Event to add one.</div>';
  }
  html += '</div>';
  el.innerHTML = html;
}

function renderDayEvent(it){
  const cls = 'cal-day-event' + (it.type==='bday' ? ' bday' : '') + (it.type==='holiday' ? ' holiday' : '') + (it.type==='task' ? ' task' : '') + (it.done ? ' done' : '');
  const tStr = it.time ? '<div class="cal-day-event-time">'+String(it.time).slice(0,5)+'</div>' : '';
  const titleEsc = esc(it.title||'');
  const evId = (it.type==='event' && it.ev) ? it.ev.id : null;
  const click = evId ? ' data-ev-id="'+evId+'" onclick="viewEvent(this.dataset.evId,event)"' : '';
  return '<div class="'+cls+'"'+click+'>'+tStr+titleEsc+'</div>';
}

function renderWeekView(el, lbl){
  if(typeof updateCalendarNepaliLabel==='function') setTimeout(updateCalendarNepaliLabel,0);
  const start = new Date(bdayViewDate);
  const dow = start.getDay();
  const offset = dow===0 ? -6 : 1-dow;
  start.setDate(start.getDate()+offset);
  start.setHours(0,0,0,0);
  const end = new Date(start); end.setDate(end.getDate()+6);

  if(lbl){
    const sameMonth = start.getMonth()===end.getMonth();
    if(sameMonth){
      lbl.textContent = start.toLocaleDateString('en-AU',{day:'numeric'})+'–'+end.toLocaleDateString('en-AU',{day:'numeric',month:'long',year:'numeric'});
    } else {
      lbl.textContent = start.toLocaleDateString('en-AU',{day:'numeric',month:'short'})+' - '+end.toLocaleDateString('en-AU',{day:'numeric',month:'short',year:'numeric'});
    }
  }

  const today = new Date(); today.setHours(0,0,0,0);
  let html = '<div class="cal-week-view"><div class="cal-week-grid">';
  for(let i=0;i<7;i++){
    const d = new Date(start); d.setDate(start.getDate()+i);
    const isToday = d.getTime() === today.getTime();
    const items = calEventsOnDay(d);
    html += '<div class="cal-week-col'+(isToday?' today':'')+'">';
    html += '<div class="cal-week-col-hd"><div class="day-name">'+d.toLocaleDateString('en-AU',{weekday:'short'})+'</div><div class="day-num">'+d.getDate()+'</div></div>';
    html += '<div class="cal-week-col-events">';
    items.forEach(function(it){
      const cls = 'cal-week-event' + (it.type==='bday' ? ' bday' : '') + (it.type==='holiday' ? ' holiday' : '') + (it.type==='task' ? ' task' : '');
      const tStr = it.time ? String(it.time).slice(0,5)+' ' : '';
      const titleEsc = esc(it.title||'');
      const evId = (it.type==='event' && it.ev) ? it.ev.id : null;
      const click = evId ? ' data-ev-id="'+evId+'" onclick="viewEvent(this.dataset.evId,event)"' : '';
      html += '<div class="'+cls+'"'+click+' title="'+titleEsc+'">'+tStr+titleEsc+'</div>';
    });
    html += '</div></div>';
  }
  html += '</div></div>';
  el.innerHTML = html;
}

function renderYearView(el, lbl){
  if(typeof updateCalendarNepaliLabel==='function') setTimeout(updateCalendarNepaliLabel,0);
  const yr = bdayViewDate.getFullYear();
  if(lbl) lbl.textContent = String(yr);
  const today = new Date(); today.setHours(0,0,0,0);

  let html = '<div class="cal-year-view">';
  for(let m=0;m<12;m++){
    const monthName = new Date(yr,m,1).toLocaleDateString('en-AU',{month:'long'});
    const firstDay = new Date(yr,m,1).getDay();
    const startOff = firstDay===0 ? 6 : firstDay-1;
    const daysInMonth = new Date(yr,m+1,0).getDate();
    html += '<div class="cal-year-month" onclick="bdayViewDate=new Date('+yr+','+m+',1);setCalView(\'month\')">';
    html += '<div class="cal-year-month-name">'+monthName+'</div>';
    html += '<div class="cal-year-grid">';
    ['M','T','W','T','F','S','S'].forEach(function(d){html+='<div class="cal-year-wd">'+d+'</div>';});
    for(let i=0;i<startOff;i++) html+='<div class="cal-year-d empty">·</div>';
    for(let d=1;d<=daysInMonth;d++){
      const dt = new Date(yr,m,d);
      const isToday = dt.getTime() === today.getTime();
      const evs = calEventsOnDay(dt);
      const has = evs.length > 0;
      html+='<div class="cal-year-d'+(isToday?' today':'')+(has?' has-event':'')+'">'+d+'</div>';
    }
    html += '</div></div>';
  }
  html += '</div>';
  el.innerHTML = html;
}

function renderBdayCalendar(){
  const el=document.getElementById('birthdayList');
  const lbl=document.getElementById('bdayMonthLabel');
  if(!el)return;
  if(_calSystem !== 'bs' && typeof updateCalendarNepaliLabel==='function') setTimeout(updateCalendarNepaliLabel,0);

  if(calView==='day'){ return renderDayView(el, lbl); }
  if(calView==='week'){ return renderWeekView(el, lbl); }
  if(calView==='year'){ return renderYearView(el, lbl); }

  const today=new Date(); today.setHours(0,0,0,0);
  const yr=bdayViewDate.getFullYear(), mo=bdayViewDate.getMonth();
  if(lbl)lbl.textContent=new Date(yr,mo,1).toLocaleDateString('en-AU',{month:'long',year:'numeric'});
  if(typeof updateCalendarNepaliLabel === 'function') setTimeout(updateCalendarNepaliLabel, 0);

  const bdayMap={};
  bdayData.forEach(function(r){
    if(!r.birthday)return;
    const d=new Date(r.birthday+'T00:00:00');
    if(d.getMonth()===mo){
      if(!bdayMap[d.getDate()])bdayMap[d.getDate()]=[];
      bdayMap[d.getDate()].push({name:r.staff_name});
    }
  });

  const holidayMap={};
  Object.entries(AU_HOLIDAYS).forEach(function(e){
    const d=new Date(e[0]+'T00:00:00');
    if(d.getFullYear()===yr&&d.getMonth()===mo) holidayMap[d.getDate()]=e[1];
  });

  const eventMap={};
  calEvents.forEach(function(ev){
    if(!ev.event_date)return;
    const d=new Date(ev.event_date+'T00:00:00');
    if(d.getFullYear()===yr&&d.getMonth()===mo){
      if(!eventMap[d.getDate()])eventMap[d.getDate()]=[];
      eventMap[d.getDate()].push(ev);
    }
  });

  const firstDay=new Date(yr,mo,1).getDay();
  const startOffset=(firstDay===0?6:firstDay-1);
  const daysInMonth=new Date(yr,mo+1,0).getDate();
  const prevMonthDays=new Date(yr,mo,0).getDate();

  let html='';

  html+='<div class="cal-week-header">';
  ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].forEach(function(d){
    html+='<div class="cal-weekday">'+d+'</div>';
  });
  html+='</div>';

  html+='<div class="cal-grid">';

  for(let i=startOffset;i>0;i--){
    const pd=prevMonthDays-i+1;
    html+='<div class="cal-day cal-day-prev"><div class="cal-date">'+pd+'</div></div>';
  }

  for(let d=1;d<=daysInMonth;d++){
    const isToday=today.getFullYear()===yr&&today.getMonth()===mo&&today.getDate()===d;
    const bdays=bdayMap[d]||[];
    const holiday=holidayMap[d];
    const events=eventMap[d]||[];
    const isWeekend=((startOffset+d-1)%7)>=5;

    const classes=['cal-day'];
    if(isToday)classes.push('cal-day-today');
    if(isWeekend)classes.push('cal-day-weekend');

    const dateStr=yr+'-'+String(mo+1).padStart(2,'0')+'-'+String(d).padStart(2,'0');
    const clickHandler='onclick="openDayEventModal(\''+dateStr+'\')" style="cursor:pointer;"';
    html+='<div class="'+classes.join(' ')+'" '+clickHandler+'>';
    const _adDateObj_$ = new Date(yr, mo, d);
    const _bsDate_$ = (typeof adToBs === 'function') ? adToBs(_adDateObj_$) : null;
    const _bsDayNep_$ = _bsDate_$ ? String(_bsDate_$.day) : '';
    html+='<div class="cal-date">'+(isToday?'<span class="cal-date-today">'+d+'</span>':d);
    if(_bsDayNep_$) html += '<span class="cal-bs-day" title="'+(_bsDate_$.day+' '+NEPALI_BS_MONTH_NAMES[_bsDate_$.month]+' '+_bsDate_$.year+' BS')+'">'+_bsDayNep_$+'</span>';
    html += '</div>';
    html+='<div class="cal-pills">';

    if(holiday){
      html+='<div class="cal-pill cal-pill-holiday" title="'+holiday+'">'+holiday+'</div>';
    }
    events.forEach(function(ev,evIdx){
      const timeStr=ev.event_time?ev.event_time.slice(0,5)+' ':'';
      const colorIdx=(String(ev.id||'').split('').reduce(function(a,c){return a+c.charCodeAt(0);},0)%6)+1;
      const canDelete=myIsAdmin||(ev.created_by===me);
      const deleteBtn=canDelete?'<span class="cal-pill-x" data-id="'+ev.id+'" onclick="event.stopPropagation();deleteCalEvent(this.dataset.id)">×</span>':'';
      html+='<div class="cal-pill cal-pill-event-'+colorIdx+'" data-ev-id="'+ev.id+'" onclick="event.stopPropagation();viewEvent(this.dataset.evId,event)" style="cursor:pointer;" title="'+esc(ev.title)+(ev.description?' — '+ev.description:'')+'">'+timeStr+esc(ev.title)+deleteBtn+'</div>';
    });
    bdays.forEach(function(b){
      html+='<div class="cal-pill cal-pill-bday" title="'+esc(b.name)+'\'s birthday">'+b.name.split(' ')[0]+'</div>';
    });
    html+='</div></div>';
  }

  const totalCells=startOffset+daysInMonth;
  const trailing=(7-(totalCells%7))%7;
  for(let i=1;i<=trailing;i++){
    html+='<div class="cal-day cal-day-next"><div class="cal-date">'+i+'</div></div>';
  }

  html+='</div>';

  const upcoming=[];
  calEvents.forEach(function(ev){
    if(!ev.event_date)return;
    const d=new Date(ev.event_date+'T00:00:00');
    const diff=Math.round((d-today)/(1000*60*60*24));
    if(diff>=0&&diff<=30)upcoming.push({label:ev.title,diff,date:d,type:'event',desc:ev.description,id:ev.id});
  });
  bdayData.forEach(function(r){
    if(!r.birthday)return;
    const d=new Date(r.birthday+'T00:00:00');
    const thisYear=new Date(today.getFullYear(),d.getMonth(),d.getDate());
    if(thisYear<today)thisYear.setFullYear(today.getFullYear()+1);
    const diff=Math.round((thisYear-today)/(1000*60*60*24));
    if(diff<=30)upcoming.push({label:r.staff_name,diff,date:thisYear,type:'birthday'});
  });
  Object.entries(AU_HOLIDAYS).forEach(function(e){
    const d=new Date(e[0]+'T00:00:00');
    const diff=Math.round((d-today)/(1000*60*60*24));
    if(diff>=0&&diff<=30)upcoming.push({label:e[1],diff,date:d,type:'holiday'});
  });
  upcoming.sort(function(a,b){return a.diff-b.diff;});

  if(upcoming.length){
    html+='<div class="cal-upcoming">';
    html+='<div class="cal-upcoming-hd">Up next</div>';
    upcoming.slice(0,8).forEach(function(u){
      const lbl=u.diff===0?'Today':u.diff===1?'Tomorrow':u.date.toLocaleDateString('en-AU',{weekday:'short',day:'numeric',month:'short'});
      const dotCls=u.type==='birthday'?'cal-dot-bday':u.type==='event'?'cal-dot-event':'cal-dot-holiday';
      const icon=u.type==='birthday'?'':u.type==='event'?'':'';
      html+='<div class="cal-upcoming-item">';
      if(u.type==='birthday' && window.renderStaffAvatar){
        html+='<div style="flex-shrink:0;">'+window.renderStaffAvatar(u.label, 26)+'</div>';
      }else{
        html+='<div class="cal-dot '+dotCls+'"></div>';
      }
      html+='<div class="cal-upcoming-main"><div class="cal-upcoming-title">'+icon+' '+u.label+'</div><div class="cal-upcoming-when">'+lbl+'</div></div>';
      html+='</div>';
    });
    html+='</div>';
  }

  el.innerHTML=html;
}


async function loadOnboardingChecklist(){
  const card=document.getElementById('onboardCard');
  if(card)card.style.display='none';
  return;
}










let _audioUnlocked = false;
function _unlockAudio(){
  if(_audioUnlocked) return;
  try{
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    gain.gain.value = 0;
    osc.connect(gain); gain.connect(ctx.destination);
    osc.start(0); osc.stop(0.01);
    _audioUnlocked = true;
    setTimeout(function(){ try{ ctx.close(); }catch(e){} }, 100);
  }catch(e){}
}
document.addEventListener('touchstart', _unlockAudio, {once:true});
document.addEventListener('click', _unlockAudio, {once:true});
document.addEventListener('keydown', _unlockAudio, {once:true});







let _audioCtx = null;
function playNotifSound(typeKey){
  try{
    if(!_audioCtx){
      _audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if(_audioCtx.state === 'suspended') _audioCtx.resume();

    const tones = {
      'leave-approved':     [{f:660, t:0}, {f:880, t:0.10}, {f:1100, t:0.20}],
      'leave-declined':     [{f:660, t:0}, {f:520, t:0.12}],
      'availability-expiry':[{f:740, t:0}, {f:740, t:0.14}],
      quiz:                 [{f:880, t:0}, {f:1175, t:0.10}],
      announcements:        [{f:880, t:0}, {f:1100, t:0.12}],
      default:              [{f:880, t:0}]
    };
    const seq = tones[typeKey] || tones.default;
    const now = _audioCtx.currentTime;
    seq.forEach(function(n){
      const osc = _audioCtx.createOscillator();
      const gain = _audioCtx.createGain();
      osc.frequency.value = n.f;
      osc.type = 'sine';
      gain.gain.setValueAtTime(0, now + n.t);
      gain.gain.linearRampToValueAtTime(.18, now + n.t + .01);
      gain.gain.exponentialRampToValueAtTime(.001, now + n.t + .15);
      osc.connect(gain).connect(_audioCtx.destination);
      osc.start(now + n.t);
      osc.stop(now + n.t + .2);
    });
  }catch(e){console.warn('sound:', e);}
}

const _sysNotifFired = new Set();
function parseSupabaseTs(s){
  if(!s) return Date.now();
  if(typeof s === 'string' && !/Z$|[+-]\d{2}:?\d{2}$/.test(s)){
    s = s + 'Z';
  }
  const t = new Date(s).getTime();
  return isNaN(t) ? Date.now() : t;
}

function triggerBellPulse(){
  ['mhBellBtn','sbBellWrap'].forEach(function(id){
    const el = document.getElementById(id);
    const btn = el ? (el.tagName === 'BUTTON' ? el : el.querySelector('button')) : null;
    if(btn){
      btn.classList.remove('bell-pulsing');
      void btn.offsetWidth;
      btn.classList.add('bell-pulsing');
      setTimeout(function(){ btn.classList.remove('bell-pulsing'); }, 6200);
    }
  });
}

function showSystemNotification(title, body, taskId, typeKey){
  triggerBellPulse();

  const sigKey = (typeKey||'gen')+':'+(taskId||title||'');
  if(_sysNotifFired.has(sigKey)) return;
  _sysNotifFired.add(sigKey);

  if(typeof window.Notification === 'undefined'){
    return null;
  }
  if(Notification.permission !== 'granted'){
    return null;
  }
  if(typeKey && typeof notifAllowed === 'function' && !notifAllowed(typeKey)){
    return null;
  }
  const dedupeKey = 'sys_notif_fired_'+(me||'');
  let firedList = [];
  try{ firedList = JSON.parse(localStorage.getItem(dedupeKey)||'[]'); }catch(e){}
  const tag = String(taskId || (title+'-'+body)).slice(0,200);
  if(firedList.includes(tag)) return null;
  firedList.push(tag);
  if(firedList.length > 500) firedList = firedList.slice(-500);
  try{ localStorage.setItem(dedupeKey, JSON.stringify(firedList)); }catch(e){}
  if(localStorage.getItem('oscars_notif_sound') !== '0'){
    playNotifSound(typeKey);
  }
  if(typeof NotifManager !== 'undefined'){
    let link = null;
    if(typeKey === 'announcements') link = 'announcements';
    else if(typeKey === 'leave-approved' || typeKey === 'leave-declined') link = 'schedule';
    else if(typeKey === 'availability-expiry') link = 'availability';
    NotifManager.push({
      id: tag,
      type: typeKey || 'general',
      title: title,
      body: body,
      ts: Date.now(),
      link: link
    });
  }
  try{
    const opts = {
      body: body,
      tag: 'task-reminder-' + (taskId||Date.now()),
      requireInteraction: true,
      silent: false
    };
    const n = new Notification(title, opts);
    n.onclick = function(){
      window.focus();
      if(typeof goTo === 'function') goTo('home');
      n.close();
    };
    n.onerror = function(e){ console.error('Notification error:', e); };
    return n;
  }catch(e){
    console.error('Failed to create Notification:', e);
    if(typeof showToast==='function') showToast('Notification failed: '+e.message);
    return null;
  }
}

var _NX_DARK_THEMES=['nexus','dark','midnight','renaissance','graphite','evergreen','ember','plum','deepsea'];
function _nxHexRgb(h){ var m=/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(h||'').trim()); if(!m) return null; var x=m[1]; if(x.length===3) x=x.split('').map(function(c){return c+c;}).join(''); return [parseInt(x.slice(0,2),16),parseInt(x.slice(2,4),16),parseInt(x.slice(4,6),16)]; }
function _nxLum(c){ var f=function(v){ v/=255; return v<=0.03928 ? v/12.92 : Math.pow((v+0.055)/1.055,2.4); }; return 0.2126*f(c[0])+0.7152*f(c[1])+0.0722*f(c[2]); }
function _nxContrast(a,b){ var la=_nxLum(a), lb=_nxLum(b); return (Math.max(la,lb)+0.05)/(Math.min(la,lb)+0.05); }
function _nxRgbHsl(c){ var r=c[0]/255,g=c[1]/255,b=c[2]/255,mx=Math.max(r,g,b),mn=Math.min(r,g,b),h=0,s=0,l=(mx+mn)/2,d=mx-mn;
  if(d){ s=l>0.5 ? d/(2-mx-mn) : d/(mx+mn); if(mx===r) h=((g-b)/d+(g<b?6:0)); else if(mx===g) h=(b-r)/d+2; else h=(r-g)/d+4; h/=6; } return [h,s,l]; }
function _nxHslRgb(h,s,l){ function q(p,qq,t){ if(t<0)t+=1; if(t>1)t-=1; if(t<1/6) return p+(qq-p)*6*t; if(t<1/2) return qq; if(t<2/3) return p+(qq-p)*(2/3-t)*6; return p; }
  if(!s){ var v=Math.round(l*255); return [v,v,v]; } var qq=l<0.5 ? l*(1+s) : l+s-l*s, p=2*l-qq; return [Math.round(q(p,qq,h+1/3)*255),Math.round(q(p,qq,h)*255),Math.round(q(p,qq,h-1/3)*255)]; }
function _nxReadableTextColor(hex){
  var dark=_NX_DARK_THEMES.indexOf(document.documentElement.getAttribute('data-theme')||'light')>=0;
  var bgRaw=''; try{ bgRaw=getComputedStyle(document.documentElement).getPropertyValue('--m-card'); }catch(e){}
  var bg=_nxHexRgb(bgRaw) || (dark ? [19,24,32] : [255,255,255]);
  var rgb=_nxHexRgb(hex); if(!rgb) return hex;
  var target=5.0;
  if(_nxContrast(rgb,bg)>=target) return hex;
  var hsl=_nxRgbHsl(rgb);
  if(dark && (hsl[1]<0.15 || String(hex).toLowerCase()==='#0f172a')) return 'var(--m-ink,#f1f5f9)';
  var l=hsl[2], step=dark ? 0.02 : -0.02;
  for(var i=0;i<46;i++){ l=Math.min(0.95,Math.max(0.05,l+step)); var c=_nxHslRgb(hsl[0],hsl[1],l);
    if(_nxContrast(c,bg)>=target) return '#'+c.map(function(v){ return ('0'+v.toString(16)).slice(-2); }).join(''); }
  return dark ? '#f1f5f9' : '#0f172a';
}
function _nxApplyTextColor(){
  var saved=localStorage.getItem('nexus_text_color'); if(!saved) return;
  document.body.setAttribute('data-text-color', saved);
  document.body.style.setProperty('--user-text-color', _nxReadableTextColor(saved));
}
function setTextColor(hex, label){
  localStorage.setItem('nexus_text_color', hex);
  _nxApplyTextColor();
  document.querySelectorAll('.tc-swatch').forEach(function(s){
    s.classList.toggle('selected', s.dataset.tc === hex);
  });
  if(label && typeof showToast === 'function') showToast('Text colour: '+label);
}

function applySavedTextColor(){
  const saved = localStorage.getItem('nexus_text_color');
  if(!saved) return;
  _nxApplyTextColor();
  setTimeout(function(){
    document.querySelectorAll('.tc-swatch').forEach(function(s){
      s.classList.toggle('selected', s.dataset.tc === saved);
    });
  }, 100);
}

let _geofenceSaveTimer = null;
async function onGeofenceSliderInput(val){
  const v = parseInt(val,10);
  document.getElementById('geofenceVal').textContent = v + ' m';
  _globalGeofenceM = v;
  clearTimeout(_geofenceSaveTimer);
  _geofenceSaveTimer = setTimeout(async function(){
    console.log('[geofence] saving', v, 'm to supabase');
    try{
      const existing = await sbGet('app_settings','?key=eq.geofence_radius_m');
      console.log('[geofence] existing row:', existing);
      let res;
      if(existing && existing.length){
        res = await fetch(SB+'/rest/v1/app_settings?key=eq.geofence_radius_m',{
          method:'PATCH',
          headers:{'apikey':KEY,'Authorization':'Bearer '+KEY,'Content-Type':'application/json','Prefer':'return=representation'},
          body: JSON.stringify({value: String(v), updated_by: me, updated_at: new Date().toISOString()})
        });
      } else {
        res = await fetch(SB+'/rest/v1/app_settings',{
          method:'POST',
          headers:{'apikey':KEY,'Authorization':'Bearer '+KEY,'Content-Type':'application/json','Prefer':'return=representation'},
          body: JSON.stringify({key:'geofence_radius_m', value: String(v), updated_by: me})
        });
      }
      const txt = await res.text().catch(function(){return '?';});
      console.log('[geofence] save status:', res.status, 'body:', txt.slice(0,200));
      if(!res.ok){
        showToast('⚠ Geofence save failed: '+res.status+' — see console', 'error');
        return;
      }
      const verify = await sbGet('app_settings','?key=eq.geofence_radius_m');
      if(verify && verify.length && parseInt(verify[0].value,10) === v){
        showToast('Geofence saved: '+v+' m for all staff', 'success');
      } else {
        showToast('⚠ Save did not persist — check supabase RLS', 'error');
        console.error('[geofence] verify failed:', verify);
      }
    }catch(e){
      console.error('[geofence] save exception:', e);
      showToast('Save error: '+e.message, 'error');
    }
  }, 600);
  if(typeof applyGpsLock === 'function') applyGpsLock();
}

let _geofencePending = null;
function setGeofencePreset(m){
  _geofencePending = m;
  document.querySelectorAll('.gfp-btn').forEach(function(b){
    b.classList.toggle('pending', parseInt(b.dataset.radius,10) === m);
    b.classList.remove('active');
  });
  const val = document.getElementById('geofenceVal');
  if(val){
    val.textContent = m + ' m (pending)';
    val.style.color = '#f59e0b';
  }
  const saveBar = document.getElementById('geofenceSaveBar');
  if(saveBar) saveBar.style.display = '';
}

function cancelGeofenceChange(){
  _geofencePending = null;
  const saveBar = document.getElementById('geofenceSaveBar');
  if(saveBar) saveBar.style.display = 'none';
  document.querySelectorAll('.gfp-btn').forEach(function(b){
    b.classList.remove('pending');
  });
  maybeShowGeofenceAdjuster();
}

async function commitGeofenceChange(){
  if(_geofencePending === null) return;
  const m = _geofencePending;
  const btn = document.getElementById('geofenceCommitBtn');
  if(btn){ btn.disabled = true; btn.textContent = 'Saving...'; }
  onGeofenceSliderInput(m);
  setTimeout(function(){
    _geofencePending = null;
    const saveBar = document.getElementById('geofenceSaveBar');
    if(saveBar) saveBar.style.display = 'none';
    document.querySelectorAll('.gfp-btn').forEach(function(b){
      b.classList.remove('pending');
      b.classList.toggle('active', parseInt(b.dataset.radius,10) === m);
    });
    const val = document.getElementById('geofenceVal');
    if(val){
      val.textContent = m + ' m';
      val.style.color = '';
    }
    if(btn){ btn.disabled = false; btn.textContent = 'Save'; }
  }, 800);
}

async function resetGeofence(){
  if(!(await nxConfirm('The clock-in geofence goes back to the default 15 m for everyone.',{title:'Reset geofence for all staff?',okText:'Reset',danger:true}))) return;
  localStorage.removeItem('oscars_geofence_m');
  _globalGeofenceM = null;
  try{
    await fetch(SB+'/rest/v1/app_settings?key=eq.geofence_radius_m',{
      method:'DELETE',
      headers:{'apikey':KEY,'Authorization':'Bearer '+KEY,'Prefer':'return=minimal'}
    });
  }catch(e){}
  document.getElementById('geofenceVal').textContent = '15 m (default)';
  document.querySelectorAll('.gfp-btn').forEach(function(b){
    b.classList.toggle('active', parseInt(b.dataset.radius,10) === 15);
  });
  showToast('Reset to default 15 m for all staff', 'success');
  if(typeof applyGpsLock === 'function') applyGpsLock();
}

async function maybeShowGeofenceAdjuster(){
  const el = document.getElementById('geofenceAdjuster');
  if(el) el.style.display = 'none';
  return;
  /* old code below kept for reference, never reached */
  const _disabled = false;
  if(_disabled){
    const globalV = await loadGlobalGeofence();
    const cur = globalV || 15;
    const val = document.getElementById('geofenceVal');
    if(val) val.textContent = cur + ' m' + (globalV ? '' : ' (default)');
    document.querySelectorAll('.gfp-btn').forEach(function(b){
      b.classList.toggle('active', parseInt(b.dataset.radius,10) === cur);
    });
  } else {
    el.style.display = 'none';
  }
}

function toggleNotifSound(on){
  localStorage.setItem('oscars_notif_sound', on ? '1' : '0');
  if(on){
    setTimeout(function(){ playNotifSound('quiz'); }, 100);
    showToast('Notification sounds enabled');
  } else {
    showToast('Notification sounds muted');
  }
}

function notifAllowed(){
  return typeof Notification !== 'undefined' && Notification.permission === 'granted';
}

function renderNotifPanel(){
  const status = document.getElementById('notifPermStatus');
  if(!status) return;

  const supported = typeof Notification !== 'undefined';
  const perm = supported ? Notification.permission : 'unsupported';
  const isHttps = (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1');

  if(!supported){
    status.innerHTML = '<div style="color:var(--ui-ink,#0f172a);">Your browser does not support notifications.</div>';
  } else if(!isHttps){
    status.innerHTML = '<div style="color:#dc2626;font-weight:600;">⚠ HTTPS required</div>'+
      '<div style="font-size:11.5px;color:var(--ui-ink-3,#64748b);margin-top:4px;">Notifications need a secure connection. Open this site over HTTPS.</div>';
  } else if(perm === 'granted'){
    status.innerHTML = '<div style="display:flex;align-items:center;gap:8px;">'+
      '<span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:#10b981;"></span>'+
      '<span style="font-weight:600;color:var(--ui-ink,#0f172a);">System notifications enabled</span>'+
      '</div>'+
      '<div style="font-size:11.5px;color:var(--ui-ink-3,#64748b);margin-top:4px;">You\'ll be alerted about leave decisions, new training, and availability reminders. To disable, use your browser settings.</div>';
  } else if(perm === 'denied'){
    status.innerHTML = '<div style="color:#dc2626;font-weight:600;">⚠ Notifications blocked</div>'+
      '<div style="font-size:11.5px;color:var(--ui-ink-3,#64748b);margin-top:4px;line-height:1.5;">You blocked notifications. To allow them: click the lock icon to the left of the URL → Notifications → Allow → reload this page.</div>';
  } else {
    status.innerHTML = '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">'+
      '<span style="font-weight:600;color:var(--ui-ink,#0f172a);">Notifications are off</span>'+
      '<button onclick="requestNotifyFromProfile()" class="btn btn-green" style="font-size:12px;padding:6px 14px;">Turn on</button>'+
      '</div>'+
      '<div style="font-size:11.5px;color:var(--ui-ink-3,#64748b);margin-top:6px;line-height:1.5;">Get a desktop popup when there\'s new activity. Browser will ask once. <strong>If your browser is asking but the page still says off,</strong> click "Turn on" again or reload the page.</div>';
  }

}

async function requestNotifyFromProfile(){
  if(typeof Notification === 'undefined'){
    if(typeof showToast==='function') showToast('Browser does not support notifications');
    return;
  }
  if(Notification.permission === 'granted'){
    renderNotifPanel();
    if(typeof showToast === 'function') showToast('Notifications already enabled');
    return;
  }
  if(Notification.permission === 'denied'){
    if(typeof showToast === 'function') showToast('Blocked. Use browser settings to allow.');
    renderNotifPanel();
    return;
  }
  try{
    let result;
    try{
      result = await Notification.requestPermission();
    }catch(e){
      result = await new Promise(function(resolve){ Notification.requestPermission(resolve); });
    }
    setTimeout(renderNotifPanel, 50);
    setTimeout(renderNotifPanel, 500);
    if(result === 'granted'){
      if(typeof showToast === 'function') showToast('Notifications enabled');
      try{ new Notification('Notifications on', {body:'You will now receive alerts.', tag:'test-ping'}); }catch(e){}
    } else if(result === 'denied'){
      if(typeof showToast === 'function') showToast('Permission denied');
    }
  }catch(e){
    console.error('Permission request failed:', e);
    if(typeof showToast === 'function') showToast('Permission request failed');
  }
}


















const STATUS_COLORS = {online:'#2eb67d', sleep:'#ecb22e', unavailable:'#e01e5a', none:'transparent'};
const STATUS_LABELS = {online:'Online', sleep:'Away', unavailable:'Busy', none:'Status'};






































let _convoMenuPeer = null;










