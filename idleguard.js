/* ═══════════════════════════════════════════════════════════════════════
   idleguard.js - sign out after 72 hours with no activity, with a 30-second red warning first
   Loaded by index.html, nex.html, shiftops.html, formcraft.html and slip.html:  <script src="idleguard.js?v=3"></script>
   Every page must carry the SAME ?v= (scripts/check.mjs checks it).

   WHAT IT DOES
   The clock is shared by every tab and app (localStorage 'oscars_idle_last' = when anyone last did something). It does not start at
   sign-in. Thirty seconds before 72 hours with no activity, every open tab shows a red panel. "Stay signed in" asks for the same check the
   person's sign-in uses (passkey, authenticator code, or password) in the NEXUS tab, because only the Nexus tab holds the refresh token.
   Exception: a Yatra tab signed in on Yatra's own page (nex_mode 'own') has a session of its own. It asks for the authenticator code itself,
   and it ignores Nexus's idle sign-out and sign-out messages (and Nexus never hears about Yatra's); the shared activity clock is still the same.
   When the warning runs out, or the check fails, Nexus and every app sign out.

   HOW A PAGE JOINS
   The adapter is picked from the page file name, so Yatra's pinned loader and CSP hashes stay as they are. Nexus calls OscarIdle.start()
   when the hub opens. The apps never start the clock: they attach to the shared one as soon as they hold a token.
   KILL SWITCH: IDLE_ON=false turns everything off. Bump idleguard.js ?v= on all five pages after changing it.

   HONEST LIMITS
   A page timer is a policy control. It stops a walk-up on an idle unlocked computer. It cannot stop devtools, and an access token that was
   already copied stays valid until it expires (about an hour). The 16-hour Nexus cap (sessionlimit.js) is switched off from 17 Dec 2026, so a person who keeps working stays signed in; only 72 hours with no activity ends the session. Yatra keeps its own 12-hour cap (MAX_SESSION_MS), which still ends a Yatra session first.
   ═══════════════════════════════════════════════════════════════════════ */
(function(){
  'use strict';
  var IDLE_ON = true;
  var IDLE_MS = 72 * 3600 * 1000;      /* no activity for this long ends the session (was 12 hours until 17 Dec 2026) */
  var WARN_MS = 30000;                /* the red panel is up this long before that */
  var CONFIRM_MS = 120000;            /* "Stay signed in" check: the count is paused for at most this long */
  var ACTIVITY_WRITE_MS = 5000;       /* activity is written to the shared stamp at most this often */
  var FLUSH_CAP_MS = 2000;            /* best-effort save before locking */
  var ASK_WAIT_MS = 3000;             /* an app tab waits this long for the Nexus tab to take the check */
  var OPEN_MS = 700;                  /* Enter and Space on the panel are ignored for this long after it opens */

  var K_LAST = 'oscars_idle_last', K_OUT = 'oscars_idle_out', K_CONF = 'oscars_idle_confirm';
  var loadedAt = Date.now();
  var running = false, dead = false, phase = 'off';   /* off | ok | warn | confirm | expiring | expired */
  var timer = null, probeTimer = null, probes = 0;
  var ad = null, page = '';
  var bc = null, authBc = null;
  var lastWrite = 0, trailTimer = null, trailAt = 0;
  var warnLast = 0, confirmBase = 0, warnLeft = WARN_MS, announced10 = false, confirmUntilAt = 0, confirmLocal = false, confirmCap = null, askTimer = null, ctl = null;
  var panel = null, live = null, shownAt = 0, prevFocus = null, titleFlash = null, origTitle = '';

  function now(){ return Date.now(); }
  function lsGet(k){ try{ return localStorage.getItem(k); }catch(e){ return null; } }
  function lsSet(k, v){ try{ localStorage.setItem(k, String(v)); }catch(e){} }
  function lsDel(k){ try{ localStorage.removeItem(k); }catch(e){} }
  function post(m){ try{ if(bc) bc.postMessage(m); }catch(e){} }
  function reduced(){ try{ return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }catch(e){ return false; } }

  /* The shared stamp. Missing counts as now (a deploy logs nobody out). A stamp more than 60 s in the future (clock moved back) is clamped to now. */
  function readLast(){
    var n = now(), v = parseInt(lsGet(K_LAST), 10);
    if(!(v > 0)) return n;
    if(v > n + 60000){ lsSet(K_LAST, n); return n; }
    return v;
  }
  function writeLast(t){ lastWrite = t; lsSet(K_LAST, t); post({ t: 'act' }); }
  function confirmUntilShared(){ var v = parseInt(lsGet(K_CONF), 10), n = now(); return (v > n && v <= n + CONFIRM_MS + 5000) ? v : 0; }   /* a value outside the real window (too far ahead, or already past) is ignored, so it can neither freeze nor end the clock */
  function outNewer(){ var v = parseInt(lsGet(K_OUT), 10); return v > 0 && v > loadedAt; }
  /* a Yatra tab that signed in on its own page: Nexus's sign-out stamp and messages do not end it, and it does not end Nexus */
  function isOwn(){ try{ return !!(ad && ad.own && ad.own()); }catch(e){ return false; } }

  /* ---- Page adapters: signedIn(), flush(), expire(why). Nexus also has confirm(ctl). ---- */
  function pageName(){
    var p = '';
    try{ p = String((window.location && window.location.pathname) || ''); }catch(e){}
    var f = p.split('/').pop().toLowerCase();
    if(f === '' || f === 'index.html') return 'nexus';
    if(f === 'nex.html') return 'yatra';
    if(f === 'shiftops.html') return 'oprs';
    if(f === 'formcraft.html') return 'formcraft';
    if(f === 'slip.html') return 'slip';
    return '';
  }
  function ssGet(k){ try{ return sessionStorage.getItem(k); }catch(e){ return null; } }
  function ssDel(k){ try{ sessionStorage.removeItem(k); }catch(e){} }
  var adapters = {
    nexus: {
      hub: true,
      signedIn: function(){ try{ return !!window.me; }catch(e){ return false; } },
      flush: function(){},
      expire: function(why){
        if(typeof doLogout !== 'function') return;
        if(why === 'manual') return doLogout();   /* the person chose it: same as the Sign Out button */
        return doLogout({ scope: 'local', why: why === 'other' ? 'other' : why === 'confirm' ? 'confirm' : 'idle' });
      },
      confirm: function(c){ return (typeof nexReconfirm === 'function') ? nexReconfirm(c) : Promise.resolve(false); }
    },
    yatra: {
      own: function(){ return ssGet('nex_mode') === 'own'; },
      signedIn: function(){ var lk = false; try{ lk = (typeof locked !== 'undefined') && locked; }catch(e){} return !!ssGet('nex_sb_at') && !lk; },
      flush: function(){},
      expire: function(){ try{ if(typeof endSession === 'function') endSession('idle'); }catch(e){} },   /* an own session also wipes its refresh token (endSession does it) */
      /* "Stay signed in" in an own session: the authenticator code on this session. A Nexus launch has no confirm of its own (the Nexus tab asks), hence the getter. */
      get confirm(){
        if(ssGet('nex_mode') !== 'own') return undefined;
        return function(c){
          try{ return (typeof stepUpCode === 'function') ? Promise.resolve(stepUpCode({ abort: c, high: true, text: 'Enter the 6-digit code from your authenticator app to stay signed in.' })).then(function(ok){ return ok === true; }) : Promise.resolve(false); }
          catch(e){ return Promise.resolve(false); }
        };
      }
    },
    oprs: {
      cover: true,
      signedIn: function(){ var t = null; try{ t = (typeof _soAuthToken !== 'undefined') ? _soAuthToken : null; }catch(e){} return !!(t || ssGet('so_sb_at')); },
      flush: function(){ try{ if(typeof forceSave === 'function') return forceSave(); }catch(e){} },
      expire: function(){
        try{ _soAuthToken = null; }catch(e){}
        ssDel('so_sb_at');
      }
    },
    formcraft: {
      onOut: true,
      signedIn: function(){ var t = ''; try{ t = (window.NEXUS_AT || ssGet('ngate_at_formcraft') || ''); }catch(e){} return !!String(t).trim(); },
      flush: function(){},
      expire: function(){
        try{ window.NEXUS_AT = ''; }catch(e){}
        ssDel('ngate_at_formcraft');
        try{ if(typeof window.fcEnforce === 'function') window.fcEnforce(); }catch(e){}
      }
    },
    slip: {
      onOut: true,
      signedIn: function(){ return !!ssGet('slip_sb_at'); },
      flush: function(){},
      expire: function(){
        ssDel('slip_sb_at');
        try{ if(typeof slipEnforce === 'function') slipEnforce(); }catch(e){}
      }
    }
  };

  /* ---- Activity ---- */
  function onActivity(e){
    if(!e || !e.isTrusted) return;              /* programmatic clicks and synthetic events never count */
    if(!running || phase !== 'ok') return;      /* sticky: once the warning is up or past the deadline, activity extends nothing */
    var n = now();
    if(n >= readLast() + IDLE_MS - WARN_MS) return;
    if(n - lastWrite >= ACTIVITY_WRITE_MS){ writeLast(n); return; }
    trailAt = n;
    if(!trailTimer) trailTimer = setTimeout(function(){
      trailTimer = null;
      if(running && phase === 'ok' && trailAt > readLast()) writeLast(trailAt);   /* the last thing that happened inside the throttle window */
    }, Math.max(50, ACTIVITY_WRITE_MS - (n - lastWrite)));
  }
  var ACT_EVENTS = ['pointerdown', 'keydown', 'touchstart', 'wheel', 'hashchange', 'popstate'];
  var listening = false;
  function listen(){
    if(listening) return; listening = true;
    ACT_EVENTS.forEach(function(ev){ try{ window.addEventListener(ev, onActivity, { capture: true, passive: true }); }catch(e){} });
    ['visibilitychange', 'focus', 'pageshow', 'online'].forEach(function(ev){
      try{ (ev === 'visibilitychange' ? document : window).addEventListener(ev, function(){ if(running) tick(); else if(!dead && ad && !ad.hub) maybeAttach(); }); }catch(e){}
    });
    try{ window.addEventListener('storage', function(ev){ if(running && (!ev || !ev.key || ev.key === K_LAST || ev.key === K_OUT || ev.key === K_CONF)) tick(); }); }catch(e){}
  }

  /* ---- Messages between tabs ---- */
  function hubStayWindowOpen(){
    var n = now(), dl = readLast() + IDLE_MS;
    return n >= dl - WARN_MS - 1000 && n < dl + 1000;
  }
  function onMsg(ev){
    var m = ev && ev.data; if(!m || !m.t || !running) return;
    if(m.t === 'ext'){ extended(); return; }
    if(m.t === 'confirming'){ var u = Number(m.until), nw = now(); if(!confirmLocal && u > nw && u <= nw + CONFIRM_MS + 5000) enterConfirm(u, false); return; }
    if(m.t === 'stay-ask'){
      if(ad && ad.confirm && !isOwn() && !confirmLocal && !confirmUntilShared() && phase !== 'expired' && phase !== 'expiring' && hubStayWindowOpen()) runConfirm();   /* one check card at a time, even with two Nexus tabs open */
      return;
    }
    if(m.t === 'idle-out'){
      if(isOwn()) return;   /* an own Yatra session ends on its own clock, not on a message */
      if(ad && ad.hub){
        /* only believed when the shared stamp agrees, and never while the check is open */
        if(confirmLocal || phase === 'expired') return;
        var n = now(), dl = readLast() + IDLE_MS;
        if(n < dl - WARN_MS - 2000) return;
        doExpire(m.manual ? 'manual' : 'idle', true);
      }else{
        doExpire('idle', true);
      }
    }
  }
  function onAuthMsg(ev){
    var m = ev && ev.data; if(!m || m.id || m.t !== 'out') return;
    if(isOwn()) return;
    if(ad && ad.onOut && !dead){ try{ ad.expire('out'); }catch(e){} }
    if(running){ hidePanel(false); stop(); }
  }
  function openChannels(){
    if(typeof BroadcastChannel === 'undefined') return;
    if(!bc){ try{ bc = new BroadcastChannel('oscars-idle'); bc.onmessage = onMsg; }catch(e){ bc = null; } }
    if(ad && ad.onOut && !authBc){ try{ authBc = new BroadcastChannel('nexus-auth'); authBc.onmessage = onAuthMsg; }catch(e){ authBc = null; } }
  }

  /* ---- The clock ---- */
  function tick(){
    if(!IDLE_ON || !running) return;
    if(!ad.signedIn()){ stop(); return; }
    if(phase === 'expired' || phase === 'expiring') return;
    if(outNewer() && !(ad.hub) && !isOwn()){ doExpire('idle', true); return; }
    var n = now();
    if(!lsGet(K_LAST)) writeLast(n);
    var cu = confirmUntilShared();
    if(phase === 'confirm'){
      /* the check ended in another tab: a moved stamp means it passed (the ext message may have been missed); otherwise the sign-out is on its way */
      if(!confirmLocal && !cu && readLast() >= confirmBase + 1000 && readLast() >= warnLast + IDLE_MS - WARN_MS){ extended(); return; }
      if(n >= confirmUntilAt){ confirmEnded(false, 'confirm'); return; }
      renderPanel(); return;
    }
    if(cu > n){ enterConfirm(cu, false); return; }
    var last = readLast();
    if(phase === 'warn'){
      if(last >= warnLast + IDLE_MS - WARN_MS){ extended(); return; }   /* a real extension; a late write from before the warning is ignored */
      last = warnLast;
    }
    var dl = last + IDLE_MS;
    if(n >= dl){
      if(phase === 'warn') beginExpire('idle', true); else doExpire('idle', false);   /* a tab that wakes past the deadline expires at once, with no warning */
    }else if(n >= dl - WARN_MS){
      if(phase !== 'warn') showWarn(last);
      warnLeft = dl - n; renderPanel();
    }else if(phase !== 'ok'){
      phase = 'ok'; hidePanel(true);
    }
  }
  function startTimer(){ if(!timer) timer = setInterval(tick, 1000); }
  function stopTimer(){ if(timer){ clearInterval(timer); timer = null; } }
  function stop(){
    running = false; stopTimer();
    if(trailTimer){ clearTimeout(trailTimer); trailTimer = null; }
    if(askTimer){ clearTimeout(askTimer); askTimer = null; }
    if(confirmCap){ clearTimeout(confirmCap); confirmCap = null; }
    if(probeTimer){ clearTimeout(probeTimer); probeTimer = null; }
    flashTitle(false);
    if(phase !== 'expired') phase = 'off';
    if(ad && !ad.hub) probes = 0;   /* an app that signed out can start again if a fresh sign-in pushes it a new token (focus or the probe below picks it up) */
  }
  function run(){
    if(!IDLE_ON || !ad) return;
    listen(); openChannels();
    running = true; if(phase === 'off' || phase === 'expired') phase = 'ok';
    startTimer(); tick();
  }
  /* Nexus: a fresh sign-in resets the clock; a restored session (o.keep) keeps it. */
  function start(o){
    if(!IDLE_ON) return;
    if(!ad) ad = adapters[page = pageName()] || null;
    if(!ad) return;
    if(!(o && o.keep)){ writeLast(now()); lsDel(K_OUT); lsDel(K_CONF); }
    else if(!lsGet(K_LAST)) writeLast(now());
    dead = false; phase = 'off'; confirmLocal = false; warnLast = 0;
    hidePanel(false);
    run();
  }
  /* Apps: begin as soon as the page holds a token. Cheap probe, gives up after 10 minutes; events (focus, storage) also try. */
  function maybeAttach(){
    if(running || dead || !ad || ad.hub || !IDLE_ON) return;
    if(ad.signedIn()){ if(!lsGet(K_LAST)) writeLast(now()); run(); return; }
    if(!probeTimer && probes < 200){ probes++; probeTimer = setTimeout(function(){ probeTimer = null; maybeAttach(); }, 3000); }
  }
  /* The overnight case: a saved Nexus session whose shared stamp is more than 72 hours old is not restored. A missing stamp is not stale. */
  function staleOnLoad(){
    if(!IDLE_ON) return false;
    var v = parseInt(lsGet(K_LAST), 10);
    return v > 0 && now() - v > IDLE_MS;
  }
  function clearKeys(){ lsDel(K_LAST); lsDel(K_OUT); lsDel(K_CONF); }

  /* ---- Warning, confirming, extending ---- */
  function showWarn(last){
    phase = 'warn'; warnLast = last; announced10 = false; warnLeft = Math.max(0, last + IDLE_MS - now());
    try{ Promise.resolve(ad.flush()).catch(function(){}); }catch(e){}   /* a failed save never matters here */
    showPanel();
    say('Session ends in ' + Math.max(1, Math.ceil(warnLeft / 1000)) + ' seconds. Choose Stay signed in to keep working.');
  }
  function enterConfirm(until, local){
    if(phase === 'expired' || phase === 'expiring') return;
    var wasWarn = phase === 'warn';
    if(phase !== 'confirm'){ confirmBase = readLast(); if(phase !== 'warn') warnLast = confirmBase; }
    phase = 'confirm'; confirmUntilAt = until; confirmLocal = !!local;
    if(!panel || !isShown()) showPanel();
    if(!wasWarn && !warnLeft) warnLeft = WARN_MS;
    renderPanel();
    if(!local && ad && ad.confirm) flashTitle(true);
  }
  function runConfirm(){
    if(confirmLocal) return;
    var until = now() + CONFIRM_MS;
    lsSet(K_CONF, until); post({ t: 'confirming', until: until });
    enterConfirm(until, true);
    ctl = { cancel: null };
    var mine = ctl, settled = false;
    function done(res){
      if(settled) return; settled = true;
      if(confirmCap){ clearTimeout(confirmCap); confirmCap = null; }
      confirmEnded(res === true, res === 'other' ? 'other' : 'confirm');
    }
    confirmCap = setTimeout(function(){ try{ if(mine.cancel) mine.cancel(); }catch(e){} done(false); }, CONFIRM_MS);
    var p; try{ p = Promise.resolve(ad.confirm(mine)); }catch(e){ p = Promise.resolve(false); }
    p.then(done, function(){ done(false); });
  }
  function confirmEnded(ok, why){
    lsDel(K_CONF); confirmLocal = false; flashTitle(false);
    if(ok){
      writeLast(now()); post({ t: 'ext' }); extended();
    }else{
      doExpire(why || 'confirm', false);
    }
  }
  function extended(){
    lsDel(K_CONF);
    phase = 'ok'; confirmLocal = false; announced10 = false; warnLeft = WARN_MS;
    if(askTimer){ clearTimeout(askTimer); askTimer = null; }
    flashTitle(false);
    hidePanel(true);
  }
  function stay(){
    if(phase === 'confirm' || phase === 'expiring' || phase === 'expired') return;
    if(ad && ad.confirm){ runConfirm(); return; }
    /* an app tab: the check is made in the Nexus tab; if nobody answers the panel says so and the count carries on */
    setErr('');
    post({ t: 'stay-ask' });
    if(askTimer) clearTimeout(askTimer);
    askTimer = setTimeout(function(){
      askTimer = null;
      if(phase === 'warn') setErr('Nexus is not open, so this session cannot be extended. Save your work now.');
    }, ASK_WAIT_MS);
  }
  function signOutNow(){
    if(phase === 'expiring' || phase === 'expired') return;
    beginExpire('manual', false);
  }

  /* ---- Signing out ---- */
  function withCap(p, ms){
    return new Promise(function(res){
      var d = false, t = setTimeout(function(){ if(!d){ d = true; res(); } }, ms);
      function fin(){ if(!d){ d = true; clearTimeout(t); res(); } }
      try{ Promise.resolve(p).then(fin, fin); }catch(e){ fin(); }
    });
  }
  /* The warning ran out (or Sign out now): one more best-effort save, then lock. A failed save never blocks the sign-out. */
  function beginExpire(why, graceWait){
    if(phase === 'expiring' || phase === 'expired') return;
    phase = 'expiring'; renderPanel();
    var f; try{ f = Promise.resolve(ad.flush()).catch(function(){}); }catch(e){ f = null; }
    var jobs = [withCap(f, FLUSH_CAP_MS)];
    if(graceWait) jobs.push(new Promise(function(r){ setTimeout(r, 2000); }));   /* lets a late write from an active tab land */
    Promise.all(jobs).then(function(){
      if(why === 'idle' && readLast() + IDLE_MS > now() + WARN_MS){ extended(); return; }   /* the stamp moved a long way: someone really extended */
      phase = 'warn'; doExpire(why, false);
    });
  }
  function doExpire(why, fromMsg){
    if(phase === 'expired') return;
    phase = 'expired';
    stopTimer(); lsDel(K_CONF);
    if(ctl && ctl.cancel){ try{ ctl.cancel(); }catch(e){} }
    if(ad && !ad.hub) probes = 0;   /* see stop(): a new token after a fresh sign-in restarts the guard */
    if(trailTimer){ clearTimeout(trailTimer); trailTimer = null; }
    if(askTimer){ clearTimeout(askTimer); askTimer = null; }
    if(confirmCap){ clearTimeout(confirmCap); confirmCap = null; }
    flashTitle(false); hidePanel(false);
    var own = isOwn();   /* read before ad.expire wipes the session */
    if(why !== 'manual' && !own) lsSet(K_OUT, now());
    if(!fromMsg && !own) post({ t: 'idle-out', manual: why === 'manual' });
    try{ ad.expire(why); }catch(e){}
    if(ad.cover) showCover(why);
    running = false;
  }

  /* ---- Panel ---- */
  var CSS = '' +
    '#ogPanel{position:fixed;z-index:100650;top:50%;right:0;width:min(420px,calc(100vw - 16px));box-sizing:border-box;padding:22px 22px 20px;background:#b91c1c;color:#fff;' +
      'border-radius:18px 0 0 18px;box-shadow:-12px 12px 40px rgba(0,0,0,.35);font:500 15px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;' +
      'max-height:calc(100vh - 16px);overflow-y:auto;transform:translate(110%,-50%);transition:transform var(--nx-move-t,240ms) var(--nx-move,cubic-bezier(.2,0,0,1));}' +
    '#ogPanel[hidden]{display:none}' +
    '#ogPanel.og-in{transform:translate(0,-50%)}' +
    '#ogPanel:not(.og-in){transition-duration:140ms}' +
    '#ogPanel .og-t{font-size:20px;line-height:1.25;font-weight:700;margin:0 0 6px}' +
    '#ogPanel .og-num{font-size:72px;line-height:1;font-weight:800;letter-spacing:-.02em;margin:6px 0 10px;font-variant-numeric:tabular-nums}' +
    '#ogPanel.og-conf .og-num,#ogPanel.og-conf .og-bar{display:none}#ogPanel.og-conf .og-left{font-size:24px;line-height:1.2;margin:6px 0 10px;font-variant-numeric:tabular-nums}' +
    '#ogPanel .og-bar{height:6px;border-radius:3px;background:rgba(255,255,255,.3);overflow:hidden;margin:0 0 14px}' +
    '#ogPanel .og-bar i{display:block;height:100%;width:100%;background:#fff;transform-origin:left;transition:transform 1s linear}' +
    '#ogPanel .og-b{margin:0 0 6px}' +
    '#ogPanel .og-left{margin:0 0 6px;font-weight:700}' +
    '#ogPanel .og-err{margin:8px 0 0;padding:8px 10px;border-radius:8px;background:rgba(0,0,0,.28);font-weight:600}' +
    '#ogPanel .og-btns{display:flex;gap:10px;margin-top:16px}' +
    '#ogPanel button{flex:1;min-height:44px;padding:10px 14px;border-radius:12px;font:700 15px system-ui,-apple-system,Segoe UI,Roboto,sans-serif;cursor:pointer;border:2px solid #fff;transition:transform 110ms var(--nx-move,cubic-bezier(.2,0,0,1)),background-color 110ms}' +
    '#ogPanel button:active:not(:disabled){transform:scale(.97)}' +
    '#ogPanel .og-out:hover:not(:disabled){background:rgba(255,255,255,.16)}' +
    '#ogPanel .og-stay{background:#fff;color:#991b1b}' +
    '#ogPanel .og-out{background:transparent;color:#fff}' +
    '#ogPanel button:disabled{opacity:.6;cursor:default}' +
    '#ogPanel button:focus-visible{outline:3px solid #fff;outline-offset:3px;box-shadow:0 0 0 6px #7f1d1d}' +
    '#ogLive{position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}' +
    '#ogCover{position:fixed;inset:0;z-index:100650;display:flex;align-items:center;justify-content:center;padding:max(20px,env(safe-area-inset-top,0px)) max(20px,env(safe-area-inset-right,0px)) max(20px,env(safe-area-inset-bottom,0px)) max(20px,env(safe-area-inset-left,0px));overflow-y:auto;box-sizing:border-box;background:rgba(69,10,10,.96);color:#fff;' +
      'font:500 15px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;animation:ogFade .25s ease both}' +
    '#ogCover .og-card{max-width:420px;text-align:center}' +
    '#ogCover h2{font-size:22px;margin:0 0 8px}' +
    '#ogCover a{display:inline-block;margin-top:16px;min-height:48px;line-height:48px;padding:0 22px;border-radius:12px;background:#fff;color:#991b1b;font-weight:700;text-decoration:none}' +
    '#ogCover a:active{transform:scale(.97)}#ogCover a:focus-visible{outline:3px solid #fff;outline-offset:3px}' +
    '@keyframes ogFade{from{opacity:0}to{opacity:1}}' +
    '@media (max-width:700px){#ogPanel{left:0;right:0;width:auto;top:auto;bottom:0;border-radius:18px 18px 0 0;padding:20px 18px calc(18px + env(safe-area-inset-bottom,0px));transform:translate(100%,0)}' +
      '#ogPanel.og-in{transform:translate(0,0)}#ogPanel .og-btns{flex-direction:column}#ogPanel button{min-height:48px}#ogPanel .og-num{font-size:60px}}' +
    '@media (prefers-reduced-motion:reduce){#ogPanel,#ogPanel .og-bar i,#ogPanel button,#ogCover a{transition:none}#ogPanel:not(.og-in){transition-duration:0s}#ogPanel button:active:not(:disabled){transform:none}#ogCover{animation:none}}';
  function ensurePanel(){
    if(panel) return;
    var st = document.createElement('style'); st.id = 'ogStyle'; st.textContent = CSS; (document.head || document.documentElement).appendChild(st);
    panel = document.createElement('div'); panel.id = 'ogPanel'; panel.hidden = true;
    panel.setAttribute('role', 'alertdialog'); panel.setAttribute('aria-modal', 'false'); panel.setAttribute('aria-labelledby', 'ogT'); panel.setAttribute('aria-describedby', 'ogB');
    panel.innerHTML = '<div class="og-t" id="ogT"></div><div class="og-num" aria-hidden="true"></div><div class="og-bar" aria-hidden="true"><i></i></div>' +
      '<div class="og-left" aria-hidden="true" hidden></div><div class="og-b" id="ogB"></div><div class="og-err" role="alert" hidden></div>' +
      '<div class="og-btns"><button type="button" class="og-stay">Stay signed in</button><button type="button" class="og-out">Sign out now</button></div>';
    live = document.createElement('div'); live.id = 'ogLive'; live.setAttribute('role', 'status'); live.setAttribute('aria-live', 'assertive'); live.setAttribute('aria-atomic', 'true');
    document.body.appendChild(live); document.body.appendChild(panel);
    var stayB = panel.querySelector('.og-stay'), outB = panel.querySelector('.og-out');
    stayB.addEventListener('click', function(e){ if(e.detail === 0 && now() - shownAt < OPEN_MS) return; stay(); });
    outB.addEventListener('click', function(){ signOutNow(); });
    panel.addEventListener('keydown', function(e){
      if((e.key === 'Enter' || e.key === ' ') && now() - shownAt < OPEN_MS){ e.preventDefault(); e.stopPropagation(); }   /* typing in a form must not trigger it */
    }, true);
  }
  function q(s){ return panel ? panel.querySelector(s) : null; }
  function isShown(){ return !!(panel && !panel.hidden); }
  function say(t){ if(live){ live.textContent = ''; setTimeout(function(){ if(live) live.textContent = t; }, 30); } }
  function setErr(t){ var e = q('.og-err'); if(!e) return; e.textContent = t || ''; e.hidden = !t; }
  function showPanel(){
    ensurePanel();
    shownAt = now();
    try{ prevFocus = document.activeElement; }catch(e){ prevFocus = null; }
    panel.hidden = false;
    if(reduced()){ panel.classList.add('og-in'); }
    else{ void panel.offsetWidth; panel.classList.add('og-in'); }
    renderPanel();
    try{ var b = q('.og-stay'); if(b && !b.disabled) b.focus({ preventScroll: true }); }catch(e){}
  }
  function hidePanel(animate){
    if(!panel || panel.hidden) return;
    var restore = function(){
      try{ if(prevFocus && prevFocus.focus && document.contains(prevFocus)) prevFocus.focus({ preventScroll: true }); }catch(e){}
      prevFocus = null;
    };
    panel.classList.remove('og-in'); setErr('');
    if(!animate || reduced()){ panel.hidden = true; restore(); return; }
    var p = panel; setTimeout(function(){ if(!p.classList.contains('og-in')) p.hidden = true; }, 260);
    restore();
  }
  function fmt(ms){ var s = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }
  function renderPanel(){
    if(!panel || panel.hidden) return;
    var secs = Math.max(0, Math.ceil(warnLeft / 1000));
    var t = q('.og-t'), num = q('.og-num'), body = q('.og-b'), left = q('.og-left'), bar = q('.og-bar i');
    var stayB = q('.og-stay'), outB = q('.og-out');
    var conf = phase === 'confirm', ending = phase === 'expiring';
    panel.classList.toggle('og-conf', conf);
    if(conf){
      t.textContent = 'Confirm it is you';
      body.textContent = confirmLocal ? 'Finish the check on the card. If it is not finished in time, you will be signed out.' : 'Confirm it is you in the Nexus tab. If it is not finished in time, you will be signed out.';
      left.hidden = false; left.textContent = 'Time left to confirm: ' + fmt(confirmUntilAt - now());
      if(document.activeElement === stayB){ try{ outB.focus({ preventScroll: true }); }catch(e){} }   /* a disabled button drops focus: keep it on the panel */
      stayB.disabled = true;
    }else if(ending){
      t.textContent = 'Signing you out';
      body.textContent = 'Saving what can be saved first.';
      left.hidden = true; stayB.disabled = true; outB.disabled = true;
    }else{
      t.textContent = 'Session ends in ' + Math.max(1, secs) + (Math.max(1, secs) === 1 ? ' second' : ' seconds');
      body.textContent = 'You have been inactive for almost ' + Math.round(IDLE_MS / 3600000) + ' hours. Unsaved work will be lost.';
      left.hidden = true; stayB.disabled = false; outB.disabled = false;
    }
    num.textContent = String(secs);
    if(bar) bar.style.transform = 'scaleX(' + Math.max(0, Math.min(1, warnLeft / WARN_MS)) + ')';
    if(phase === 'warn' && !announced10 && secs <= 10){ announced10 = true; say('Session ends in ' + secs + ' seconds.'); }
  }
  function flashTitle(on){
    if(!on){ if(titleFlash){ clearInterval(titleFlash); titleFlash = null; try{ document.title = origTitle; }catch(e){} } return; }
    if(titleFlash) return;
    try{ origTitle = document.title; }catch(e){ origTitle = ''; }
    var alt = false;
    titleFlash = setInterval(function(){ alt = !alt; try{ document.title = alt ? 'Confirm it is you' : origTitle; }catch(e){} }, 1000);
  }
  function showCover(why){
    var c = document.getElementById('ogCover'); if(c) return;
    var st = document.getElementById('ogStyle');
    if(!st){ st = document.createElement('style'); st.id = 'ogStyle'; st.textContent = CSS; (document.head || document.documentElement).appendChild(st); }
    c = document.createElement('div'); c.id = 'ogCover'; c.setAttribute('role', 'alertdialog'); c.setAttribute('aria-modal', 'true'); c.setAttribute('aria-labelledby', 'ogCT'); c.setAttribute('aria-describedby', 'ogCP');
    c.innerHTML = '<div class="og-card"><h2 id="ogCT">You were signed out</h2><p id="ogCP"></p><a href="./">Go to Nexus</a></div>';
    c.querySelector('p').textContent = why === 'manual' ? 'You chose to sign out. Open Nexus and sign in again, then open this app from there.' : 'There was no activity for ' + Math.round(IDLE_MS / 3600000) + ' hours. Open Nexus, sign in again, then open this app from there.';
    Array.prototype.forEach.call(document.body.children, function(n){ if(n.tagName !== 'SCRIPT' && n.tagName !== 'STYLE') try{ n.setAttribute('inert', ''); }catch(e){} });
    document.body.appendChild(c);
    try{ c.querySelector('a').focus(); }catch(e){}
  }

  /* ---- Public ---- */
  var api = {
    start: start,
    staleOnLoad: staleOnLoad,
    clearKeys: clearKeys,
    stop: stop,
    phase: function(){ return phase; },
    running: function(){ return running; },
    /* test hook: swap the page adapter */
    _setAdapter: function(a){ ad = a; }
  };
  window.OscarIdle = api;

  if(!IDLE_ON) return;
  page = pageName(); ad = adapters[page] || null;
  if(!ad) return;
  listen();
  if(!ad.hub){
    openChannels();
    if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function(){ maybeAttach(); });
    else maybeAttach();
  }
})();
