/* SYDNEY TEST COPY ONLY (branch claude/sydney-test). Never merge.
   This copy of Nexus, Yatra and Oprs EMS talks to the Sydney database. So that testing can't reach
   anyone, it: shows a red "test copy" bar; stops every call to the Google Apps Script relay
   (Google Sheets, password emails, documents); and stops the edge functions that send email
   (follow-ups, placement documents, class confirmations, welcome). Push, quizzes, live updates and
   form reading still run. A stopped call answers "ok" and is listed in the console as [TEST COPY]. */
(function () {
  'use strict';
  var EMAIL_FN = /\/functions\/v1\/(nex-send-[a-z0-9-]+|[a-z0-9-]*(mail|email|welcome|followup|invite)[a-z0-9-]*)(\?|$)/i;
  var RELAY = /^https:\/\/script\.google(usercontent)?\.com\//i;
  function blocked(u) {
    try { u = String(u && u.url ? u.url : u); } catch (e) { return false; }
    return RELAY.test(u) || EMAIL_FN.test(u.split('#')[0]);
  }
  function fakeBody() { return JSON.stringify({ ok: true, success: true, status: 'ok', sent: 0, test_copy: true }); }
  window.SYDNEY_TEST_COPY = true;
  window.SYDNEY_TEST_BLOCKED = [];
  function note(u) { window.SYDNEY_TEST_BLOCKED.push(String(u)); console.warn('[TEST COPY] stopped:', String(u).slice(0, 120)); }

  var realFetch = window.fetch && window.fetch.bind(window);
  if (realFetch) window.fetch = function (input, init) {
    if (blocked(input)) { note(input && input.url ? input.url : input); return Promise.resolve(new Response(fakeBody(), { status: 200, headers: { 'Content-Type': 'application/json' } })); }
    return realFetch(input, init);
  };
  if (navigator.sendBeacon) { var realBeacon = navigator.sendBeacon.bind(navigator); navigator.sendBeacon = function (u, d) { if (blocked(u)) { note(u); return true; } return realBeacon(u, d); }; }
  var XO = XMLHttpRequest.prototype.open, XS = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (m, u) { this.__stBlocked = blocked(u); this.__stUrl = u; return XO.apply(this, arguments); };
  XMLHttpRequest.prototype.send = function () {
    if (!this.__stBlocked) return XS.apply(this, arguments);
    note(this.__stUrl); var x = this;
    Object.defineProperty(x, 'readyState', { value: 4 }); Object.defineProperty(x, 'status', { value: 200 });
    Object.defineProperty(x, 'responseText', { value: fakeBody() }); Object.defineProperty(x, 'response', { value: fakeBody() });
    setTimeout(function () { try { x.onreadystatechange && x.onreadystatechange(); } catch (e) {} try { x.onload && x.onload(); } catch (e) {} try { x.dispatchEvent(new Event('load')); } catch (e) {} }, 0);
  };
  /* forms posted straight to the relay */
  document.addEventListener('submit', function (ev) { var f = ev.target; if (f && f.action && blocked(f.action)) { ev.preventDefault(); note(f.action); } }, true);

  function bar() {
    if (document.getElementById('sydTestBar')) return;
    var d = document.createElement('div');
    d.id = 'sydTestBar';
    d.textContent = 'Sydney test copy: not the live app. Emails and Google Sheets are switched off here.';
    d.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:2147483647;background:#b91c1c;color:#fff;font:600 12px/1.6 system-ui,sans-serif;text-align:center;padding:3px 8px;pointer-events:none';
    (document.body || document.documentElement).appendChild(d);
  }
  if (document.body) bar(); else document.addEventListener('DOMContentLoaded', bar);
  try { if (document.title.indexOf('[TEST]') !== 0) document.title = '[TEST] ' + document.title; } catch (e) {}
})();
