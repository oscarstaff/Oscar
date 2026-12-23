'use strict';
/* pl-faq.js · Yatra · Pip's help panel: the quick questions, and typed questions once they are switched on.
   One of the Yatra files loaded by nex.html (list and order: PL_FILES in the loader). All of them share one global scope. */
/* ---------- Pip: help with using Yatra, nothing about Nexus rosters or hours ----------
   The words are all in pl-help.js (PIP_HELP). Quick questions show them as they are. A typed question goes to the edge function pip-ask
   (scripts/edge/pip-ask.ts), which answers from the same words. Only the question is sent: no page, no record, nothing asked before.
   The box shows only while nex_pip_state() says yes (scripts/sql/pip-ask.sql). Without it the quick questions work on their own. */
const pipFill = t => t.replace(/\{\{(\w+)\.(\w+)\}\}/g, (m, c, k) => statusLabel(c, k));   /* the status words come from the lists, so the answers never go out of date */
const PIPQ = { on: false, p: null, at: 0, busy: false, log: [], draft: '', gen: 0 };   /* log: this visit's questions and answers; draft: typed but not sent. In memory only */
const PIP_SAYS = ['bad_question', 'refused', 'off', 'no_key', 'user', 'all', 'minute', 'busy', 'timeout'];   /* the function's own messages; any other failure gets PIP_FAIL */
const PIP_AGAIN = ['minute', 'busy', 'timeout', 'other'];   /* the failures worth a Retry button */
const PIP_FAIL = 'Pip could not answer. Check your connection and try again. The quick questions below still work.';
const PIP_UNKNOWN = "I don't know that one. Try the quick questions below, or ask your team lead.";   /* as in the function */
const PIP_HID = /\[(link|email|date|address|USI|number)\]/;
const PIP_WAIT_MS = 30000;
/* hides links, emails, dates, street addresses, USIs, phone numbers and any number of 6 or more digits before the question leaves the page. Money and years stay.
   The same function is in scripts/edge/pip-ask.ts, which does it again; scripts/test-pipask.mjs keeps the two the same. */
function pipMask(s) {
  const N = '\\p{Nd}', EDGE = '(^|[^\\p{L}\\p{Nd}])', END = '(?![\\p{L}\\p{Nd}])', re = (x, f) => new RegExp(x, f || 'giu');
  const MON = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)', TH = '(?:st|nd|rd|th)?', YEAR = "(?:[ ,./'-]*" + N + '{4}|[/\'-]' + N + '{2})';
  const AT = '(?: at | ?[(\\[{]at[)\\]}] ?|@)', DOT = '(?: dot | ?[(\\[{]dot[)\\]}] ?|\\.)';
  const usi = (m, before) => { const t = m.slice(before.length); return /[a-z]/i.test(t) && (t.match(/\d/g) || []).length > 1 ? before + '[USI]' : m; };
  return String(s == null ? '' : s).normalize('NFKC').replace(/[\u00ad\u200b-\u200f\u2060\ufeff]/g, '').replace(/\s+/g, ' ')
    .replace(/\S*(?:https?:\/\/|www\.|#\/)\S*/gi, '[link]')
    .replace(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, '[link]')
    .replace(/\S+ ?@ ?\S+\.\S+|\S+@\S+/g, '[email]')
    .replace(re('(?:[^\\s]+ dot )*[^\\s]+?' + AT + '(?:[\\w-]+(?:' + DOT + '[\\w-]+)*' + DOT + '(?:com|net|org|edu|gov|au|co|io|local)|gmail|hotmail|yahoo|icloud)' + END), '[email]')
    /* dates: 3/4/1999, 1999-04-03, 3 April (1999), April 3 (1999). May needs its year, as "2 may" is mostly not a date */
    .replace(re('(^|[^' + N + '])(?:' + N + '{1,2} ?[/.-] ?' + N + '{1,2} ?[/.-] ?' + N + '{2,4}|' + N + '{4}[/.-]' + N + '{1,2}[/.-]' + N + '{1,2})(?!' + N + ')'), '$1[date]')
    .replace(re('(^|[^' + N + '])' + N + '{1,2}' + TH + '(?: of)?[ ,./-]*(?:' + MON + '(?!\\p{L})\\.?' + YEAR + '?|may' + YEAR + ')(?!' + N + ')'), '$1[date]')
    .replace(re('(^|[^\\p{L}])(?:' + MON + '\\.?[ -]?' + N + '{1,2}' + TH + '(?![\\p{L}' + N + ':])(?:,? ?' + N + '{4})?|may ' + N + '{1,2}' + TH + ',? ' + N + '{4})(?!' + N + ')'), '$1[date]')
    /* street addresses. Words that are also plain English (place, close, way) count only with capitals */
    .replace(re(EDGE + '(?:' + N + '+[a-z]? ?/ ?)?' + N + "+[a-z]?,? (?:(?!(?:at|in|on|to|of|for|from|by|and|the|days?|weeks?|students?) )[\\p{L}'’.-]+ ){1,3}(?:st|street|rd|road|ave?|avenue|cres|crescent|pde|parade|hwy|highway|blvd|boulevard|tce|terrace|lane|ln|cct|circuit|grove)" + END), '$1[address]')
    .replace(re(EDGE + '(?:' + N + '+[A-Za-z]? ?/ ?)?' + N + "+[A-Za-z]?,? (?:\\p{Lu}[\\p{L}'’.-]* ){1,3}(?:Drive|Dr|Place|Pl|Close|Cl|Court|Ct|Way|Square|Sq)" + END, 'gu'), '$1[address]')
    /* USIs: 10 letters and digits, whole; in groups that each hold a digit; in groups of capitals; or in any groups after the word USI */
    .replace(re(EDGE + '(?=[a-z]*\\d)(?=\\d*[a-z])[a-z0-9]{10}' + END), '$1[USI]')
    .replace(re('(^|[^\\p{L}\\p{Nd}])(?![\\d]+(?:st|nd|rd|th)(?![a-z]))(?=(?:[a-z0-9][ -]?){9}[a-z0-9]' + END + ')(?:[a-z]*\\d[a-z0-9]*)(?:[ -][a-z]*\\d[a-z0-9]*)+' + END), usi)
    .replace(re(EDGE + '(?:[A-Z0-9][ -]?){9}[A-Z0-9]' + END, 'gu'), usi)
    .replace(re('((?:^|[^\\p{L}])usi(?:[ :]+(?:is|no|number|code))*[ :#-]+)(?:[a-z0-9][ -]?){9}[a-z0-9]' + END), usi)
    /* 6 or more digits, whatever stands between them. Money, clock times and years are stepped over */
    .replace(re('\\$ ?(?:' + N + '{1,3}(?:,' + N + '{3})+|' + N + '{1,6})(?:\\.' + N + '{1,2})?(?!' + N + ')|' + N + '{1,2}:' + N + '{2}(?![:' + N + '])|(?:19|20)' + N + '{2}(?: ?[/\u2010-\u2015-] ?' + N + '{2})?(?!' + N + ')|([+(]*' + N + '(?:[^\\p{L}' + N + '$]{0,3}' + N + '){5,})|' + N + '+'), (m, long) => long ? '[number]' : m)
    .replace(/\s+/g, ' ').trim();
}
/* may this person type a question? The answer is kept 5 minutes; a failed check is asked again the next time Pip opens */
function pipReady() {
  if (PIPQ.p && Date.now() - PIPQ.at < 5 * 60000) return PIPQ.p;
  PIPQ.at = Date.now();
  UNDO.mute++;   /* a check, not an action: it must not stop an Undo that is on screen */
  const ask = api('rpc/nex_pip_state');   /* a plain read (the function is stable), so view-only accounts can ask too */
  UNDO.mute--;
  const gen = PIPQ.gen;
  return (PIPQ.p = ask.then(r => r.json()).then(v => { if (gen === PIPQ.gen) PIPQ.on = v === true; }, e => { if (gen !== PIPQ.gen) return; PIPQ.on = false; if (!e || e.status !== 404) PIPQ.p = null; }));
}
/* would a reload lose something of Pip's? A question being answered, or one half typed in the open panel (pl-live.js asks) */
function pipHolds() { const p = $('#nexiPanel'); return PIPQ.busy || !!(PIPQ.draft.trim() && p && !p.hidden); }
/* signing out: nothing of the chat stays for the next person */
function pipForget() {
  Object.assign(PIPQ, { on: false, p: null, at: 0, busy: false, log: [], draft: '', gen: PIPQ.gen + 1 });
  const p = $('#nexiPanel'), f = $('#nexiFab'); if (p) { p.hidden = true; p.innerHTML = ''; } if (f) f.setAttribute('aria-expanded', 'false');
}
/* one question and what came back. Links and source questions come from PIP_HELP by id, never from the answer */
function pipItemHtml(x) {
  const src = (x.src || []).map(id => PIP_HELP.find(h => h.id === id)).filter(Boolean), link = src.map(h => h.link).filter((l, i, a) => l && a.findIndex(o => o && o[0] === l[0]) === i).slice(0, 2);
  return '<div class="nx-nexiq"><span class="nx-sr">You asked: </span>' + esc(x.q) + '</div>' + (x.hid ? '<div class="nx-help">Personal details were hidden before this was sent.</div>' : '') +
    (x.st === 'wait' ? '<div class="nx-nexia nx-pipwait">Pip is thinking…</div>' : '<div class="nx-nexia' + (x.st === 'err' ? ' nx-piperr' : '') + '">' + esc(x.a) + '</div>') +
    (src.length ? '<div class="nx-help">From Yatra’s help:</div><div class="nx-nexiqs">' + src.map(h => '<button type="button" class="nx-chip" data-q="' + esc(h.id) + '">' + esc(h.q) + '</button>').join('') + '</div>' : '') +
    (link.length ? '<div class="nx-btnrow">' + link.map(l => '<a class="nx-btn sm" data-go href="' + esc(l[0]) + '">' + esc(l[1]) + '</a>').join('') + '</div>' : '') +
    (x.st === 'err' && PIP_AGAIN.includes(x.code) ? '<div class="nx-btnrow"><button type="button" class="nx-btn sm" data-again>Retry</button></div>' : '');
}
/* send one question; fills x in and never throws */
async function pipSend(x) {
  const gen = PIPQ.gen; let t = 0;
  PIPQ.busy = true; x.st = 'wait'; x.a = ''; x.src = []; x.code = '';
  try {
    const r = await Promise.race([fn('pip-ask', { question: x.q }, { read: true }), new Promise((_, no) => { t = setTimeout(() => no(new Error('slow')), PIP_WAIT_MS); })]);
    if (!r || typeof r.answer !== 'string' || !r.answer) throw new Error('empty');
    x.st = 'ok'; x.src = r.found === true && Array.isArray(r.sources) ? r.sources.filter(id => PIP_HELP.some(h => h.id === id)).slice(0, 3) : [];
    x.a = x.src.length ? r.answer : PIP_UNKNOWN;   /* an answer is never shown without the help entry to check it by */
  } catch (e) {
    const own = !!e && PIP_SAYS.includes(e.code);
    x.st = 'err'; x.code = own ? e.code : 'other'; x.a = own ? e.message : PIP_FAIL;
    if (x.code === 'off' && gen === PIPQ.gen) PIPQ.p = null;   /* switched off meanwhile: ask again the next time Pip opens */
  } finally { clearTimeout(t); if (gen === PIPQ.gen) PIPQ.busy = false; }
  return gen === PIPQ.gen;   /* false: they signed out meanwhile */
}
function nexiInit() {
  if ($('#nexiFab')) return;
  const fab = document.createElement('button'); fab.id = 'nexiFab'; fab.type = 'button'; fab.className = 'nx-nexifab nx-noprint'; fab.setAttribute('aria-label', 'Ask Pip how to use Yatra'); fab.setAttribute('aria-expanded', 'false');
  fab.innerHTML = pipSVG();
  const panel = document.createElement('section'); panel.id = 'nexiPanel'; panel.className = 'nx-nexi nx-noprint'; panel.hidden = true; panel.setAttribute('aria-label', 'Pip help');
  document.body.appendChild(fab); document.body.appendChild(panel);
  const first = (ME.name || '').split(' ')[0], groups = [...new Set(PIP_HELP.map(h => h.group))];
  let atHome = false;
  const touch = () => !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  /* bring one part of the panel to the top of its list */
  const top = el => { const b = $('.nx-nexibody', panel); if (el && b) b.scrollTop += (el.getBoundingClientRect().top - b.getBoundingClientRect().top) / bodyZoom(); };
  /* Ask is dimmed while Pip answers; the way down to the quick questions shows once there is a chat above them */
  const state = () => {
    const f = $('#pipForm', panel); if (!f) return;
    $('.primary', f).setAttribute('aria-disabled', String(PIPQ.busy)); $('[data-picks]', f).hidden = !PIPQ.log.length;
    if (!PIPQ.busy) $('#pipErr', f).textContent = '';
  };
  const home = () => {
    atHome = true;
    panel.innerHTML = '<header>' + pipSVG('pip-mini') + '<div><b>Hi' + (first ? ' ' + esc(first) : '') + ', I’m Pip</b><span>' + (PIPQ.on ? 'Type a question or pick one below.' : 'Pick a question about using Yatra.') + '</span></div><button class="nx-btn icon quiet" data-x aria-label="Close help">' + ico('x') + '</button></header>' +
      (PIPQ.on ? '<form class="nx-pipform" id="pipForm"><label class="nx-sr" for="pipQ">Your question about using Yatra</label><div><input class="nx-in" id="pipQ" maxlength="400" autocomplete="off" enterkeyhint="send" placeholder="Type your question…" value="' + esc(PIPQ.draft) + '" aria-describedby="pipHint pipErr"><button class="nx-btn primary">Ask</button></div>' +
        '<div class="nx-piphint"><div class="nx-help" id="pipHint">Questions go to Google. Don’t type student names or details.</div><button type="button" class="nx-btn quiet sm" data-picks hidden>Quick questions</button></div><div class="nx-err" id="pipErr" role="alert"></div></form>' : '') +
      '<div class="nx-nexibody">' + (PIPQ.on ? '<div id="pipLog" role="log" aria-label="Your questions to Pip">' + PIPQ.log.map(x => '<div class="nx-pipx">' + pipItemHtml(x) + '</div>').join('') + '</div><h3 class="nx-nexiq" id="pipPicks">Quick questions</h3>' : '') +
      groups.map(g => '<h4>' + esc(g) + '</h4><div class="nx-nexiqs">' + PIP_HELP.filter(h => h.group === g).map(h => '<button type="button" class="nx-chip" data-q="' + esc(h.id) + '">' + esc(h.q) + '</button>').join('') + '</div>').join('') + '</div>' +
      (PIPQ.on ? '<div class="nx-help nx-pipfoot">Pip can get things wrong. Check the help page under each answer.</div>' : '');
    bind(); state(); top($('.nx-pipx:last-child', panel));
  };
  const answer = id => {
    const h = PIP_HELP.find(x => x.id === id); if (!h) return;
    atHome = false;
    panel.innerHTML = '<header>' + pipSVG('pip-mini') + '<div><b>Pip</b><span>' + esc(h.group) + '</span></div><button class="nx-btn icon quiet" data-x aria-label="Close help">' + ico('x') + '</button></header><div class="nx-nexibody"><div class="nx-nexiq">' + esc(h.q) + '</div><div class="nx-nexia" tabindex="-1">' + esc(pipFill(h.a)) + '</div><div class="nx-btnrow" style="margin-top:14px">' + (h.link ? '<a class="nx-btn primary sm" data-go href="' + esc(h.link[0]) + '">' + esc(h.link[1]) + '</a>' : '') + '<button type="button" class="nx-btn sm" data-back>All questions</button></div></div>';
    bind(); const a = $('.nx-nexia', panel); if (a) a.focus();
  };
  /* where the keyboard starts: the box, but on a touch screen the first quick question, so the phone keyboard does not cover the list */
  const start = () => { const f = (!touch() && $('#pipQ', panel)) || $('h4 + .nx-nexiqs .nx-chip', panel); if (f) f.focus({ preventScroll: true }); };
  const boxFocus = () => { const q = $('#pipQ', panel); if (q) q.focus({ preventScroll: true }); };
  /* redraw one question in place. What has not changed stays, so a screen reader reads out only the answer. show: a new question goes to the top;
     an answer does not, as the person may be reading something else by then */
  const paint = (x, show) => {
    const log = $('#pipLog', panel); if (!log) return;
    let el = log.children[PIPQ.log.indexOf(x)]; if (!el) { el = document.createElement('div'); el.className = 'nx-pipx'; log.appendChild(el); }
    const now = document.createElement('div'); now.innerHTML = pipItemHtml(x);
    const b = $('.nx-nexibody', panel), y = () => el.getBoundingClientRect().bottom - b.getBoundingClientRect().top, was = y();
    let i = 0; while (el.children[i] && now.children[i] && el.children[i].isEqualNode(now.children[i])) i++;
    while (el.children[i]) el.children[i].remove();
    while (now.children[i]) el.appendChild(now.children[i]);
    bind(); state();
    if (show) top(el); else if (was <= 1) b.scrollTop += (y() - was) / bodyZoom();   /* scrolled past it: what they are reading stays where it is */
  };
  const run = async (x, again) => {
    const p = pipSend(x); paint(x, true);
    if (again && touch()) { const el = $$('.nx-pipx', panel)[PIPQ.log.indexOf(x)]; if (el) { el.tabIndex = -1; el.focus({ preventScroll: true }); } }   /* Retry on a phone: no keyboard over the answer */
    else boxFocus();
    if (await p) paint(x);
  };
  const waiting = () => { if (PIPQ.busy) $('#pipErr', panel).textContent = 'Pip is still answering. Wait for that one first.'; return PIPQ.busy; };
  const submit = () => {
    const q = $('#pipQ', panel), err = $('#pipErr', panel); err.textContent = '';
    if (waiting()) return;
    const raw = q.value.trim(), text = pipMask(raw);
    if (text.replace(/\[\w+\]/g, '').trim().length < 3) { err.textContent = raw ? 'Type a question about using Yatra, without personal details.' : 'Type a question first.'; boxFocus(); return; }
    if (text.length > 600) { err.textContent = 'That is too long. Leave out the personal details and try again.'; boxFocus(); return; }   /* hiding details can make it longer than what was typed */
    const x = { q: text, hid: PIP_HID.test(text) };
    PIPQ.log.push(x); q.value = PIPQ.draft = ''; run(x);
  };
  /* on a phone the keyboard covers the bottom of the page: keep the panel in the part that is left */
  const fit = () => {
    const vv = window.visualViewport; if (!vv) return;
    const up = !panel.hidden && vv.scale < 1.05 && innerHeight - vv.height > 120, z = bodyZoom();
    panel.style.bottom = up ? Math.max(8, innerHeight - vv.height - vv.offsetTop + 8) / z + 'px' : ''; panel.style.maxHeight = up ? (vv.height - 16) / z + 'px' : '';
  };
  if (window.visualViewport) ['resize', 'scroll'].forEach(ev => window.visualViewport.addEventListener(ev, fit));
  const close = () => { if (panel.hidden) return; panel.hidden = true; fab.setAttribute('aria-expanded', 'false'); fab.focus(); };
  const bind = () => {
    $('[data-x]', panel).onclick = close;
    $$('[data-q]', panel).forEach(b => b.onclick = () => answer(b.dataset.q));
    const bk = $('[data-back]', panel); if (bk) bk.onclick = () => { home(); start(); };
    $$('[data-go]', panel).forEach(go => go.onclick = () => { panel.hidden = true; fab.setAttribute('aria-expanded', 'false'); });
    const f = $('#pipForm', panel); if (f) {
      f.onsubmit = e => { e.preventDefault(); submit(); };
      $('#pipQ', f).oninput = e => { PIPQ.draft = e.target.value; $('#pipErr', f).textContent = ''; };
      $('[data-picks]', f).onclick = () => { top($('#pipPicks', panel)); $('h4 + .nx-nexiqs .nx-chip', panel).focus({ preventScroll: true }); };
    }
    $$('.nx-pipx', panel).forEach((el, i) => { const b = $('[data-again]', el); if (b) b.onclick = () => { if (!waiting()) run(PIPQ.log[i], true); }; });
  };
  const check = () => { const was = PIPQ.on; pipReady().then(() => { if (PIPQ.on === was || panel.hidden || !atHome) return; const had = panel.contains(document.activeElement); home(); if (had) start(); }); };
  fab.onclick = () => { if (!panel.hidden) return close(); panel.hidden = false; home(); fab.setAttribute('aria-expanded', 'true'); fit(); start(); check(); };
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !panel.hidden && !modalStack.length) { e.stopPropagation(); close(); } });
  document.addEventListener('pointerdown', e => { if (!panel.hidden && !panel.contains(e.target) && !fab.contains(e.target)) { panel.hidden = true; fab.setAttribute('aria-expanded', 'false'); } });
  pipLife(fab, panel, first);
  pipReady();   /* asked now, so the box is there the first time Pip is opened */
}
