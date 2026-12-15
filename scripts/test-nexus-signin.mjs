// Tests for Nexus sign-in being name and password only (the code is asked in Yatra, not here).
// Functions are lifted out of nexus-ui.js and nexus-profile.js (same way as test-clock.mjs) and run against small fakes. Nothing touches the network.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const UI = fs.readFileSync('nexus-ui.js', 'utf8'), PROF = fs.readFileSync('nexus-profile.js', 'utf8');
function lift(src, startText) {   // the source of one top-level function or const, found by its first line
  const start = src.indexOf(startText); assert.ok(start >= 0, startText + ' not found');
  if (/^const /.test(startText)) return src.slice(start, src.indexOf('\n', start) + 1);
  let depth = 0, i = src.indexOf('{', start), end = -1;
  for (let j = i; j < src.length; j++) { if (src[j] === '{') depth++; else if (src[j] === '}' && --depth === 0) { end = j + 1; break; } }
  return src.slice(start, end);
}
const tests = []; const T = (n, f) => tests.push([n, f]);

// ---------- the switch and the gate ----------
T('NEX_SIGNIN_CODE is off, so nothing at Nexus sign-in asks for a code or a passkey', async () => {
  assert.match(UI, /\nconst NEX_SIGNIN_CODE=false;/);
  const calls = [];
  const ctx = { console, _gatePassSub: () => 'sub', localStorage: { setItem: k => calls.push('ls:' + k) }, _pkDueClear: () => calls.push('clear'), getAuthClient: () => { calls.push('client'); return null; },
    pkBrowserOk: () => { calls.push('pk'); return true; }, pkAsk: () => { calls.push('ask'); return null; }, _mfaAskCodeInline: () => { calls.push('code'); } };
  vm.createContext(ctx);
  vm.runInContext([lift(UI, 'const NEX_SIGNIN_CODE='), lift(UI, 'const NEX_PASSKEY_REQUIRED='), lift(UI, 'async function _nexCodeGate('), lift(UI, 'async function nexPasskeyStep('), lift(UI, 'async function nexPasskeyResume('), lift(UI, 'async function nexSignInGate(')].join('\n'), ctx);
  for (const opts of [undefined, { mode: 'password' }, { mode: 'restore' }, { skipEnrol: true }, { passkeyIntro: true }]) {
    calls.length = 0; const g = await vm.runInContext('nexSignInGate', ctx)(opts); assert.deepEqual(JSON.parse(JSON.stringify(g)), { ok: true }); assert.ok(!calls.includes('ask') && !calls.includes('code') && !calls.includes('ls:nx_pk_due'), JSON.stringify(opts) + ' asked for something: ' + calls);
  }
  calls.length = 0; assert.deepEqual(JSON.parse(JSON.stringify(await vm.runInContext('nexPasskeyResume', ctx)({}))), { ok: true }); assert.ok(!calls.includes('ask'));
});

// ---------- the Yatra card ----------
function openGated(over) {
  const opened = [], toasts = [], tokens = [];
  const store = {}; const ctx = Object.assign({ console, localStorage: { setItem: (k, v) => { store[k] = v; } }, window: { open: (u, t, f) => opened.push([u, t, f]) }, me: 'Test Person', showToast: (...a) => toasts.push(a), makeAppToken: async a => { tokens.push(a); return 'a.b'; }, nexMfaGate: async () => { throw new Error('no code step for Yatra here'); }, atob: s => Buffer.from(s, 'base64').toString('binary'), unescape, decodeURIComponent, encodeURIComponent }, over || {});
  vm.createContext(ctx); vm.runInContext(lift(UI, 'async function openGatedApp('), ctx);
  return { ctx, store, opened, toasts, tokens, open: (ev, app, url) => vm.runInContext('openGatedApp', ctx)(ev, app, url) };
}
T('the Yatra card opens the plain page: no token, no #t, no code step, no toast', async () => {
  const g = openGated(); let prevented = 0;
  await g.open({ preventDefault() { prevented++; } }, 'nex', 'https://oscarstaff.github.io/Oscar/nex.html?v=247');
  const hint = JSON.parse(g.store.nx_yt_hint); assert.equal(hint.n, 'Test Person', 'Yatra gets the name to fill in'); assert.deepEqual(Object.keys(hint).sort(), ['n', 't'], 'the name only, never a token');
  assert.deepEqual(g.opened, [['https://oscarstaff.github.io/Oscar/nex.html?v=247', '_blank', 'noopener,noreferrer']]); assert.equal(prevented, 1);
  assert.deepEqual(g.tokens, []); assert.deepEqual(g.toasts, []);
  const g2 = openGated(); await g2.open(null, 'nex', 'https://oscarstaff.github.io/Oscar/nex.html?v=247#t=abc');   // a link that already had a token on it
  assert.equal(g2.opened[0][0], 'https://oscarstaff.github.io/Oscar/nex.html?v=247'); assert.ok(!g2.opened[0][0].includes('#'));
});
T('other apps still get a launch token, and a missing Nexus session still says so on the page', async () => {
  const payload = Buffer.from(unescape(encodeURIComponent(JSON.stringify({ sb_at: 'tok' })))).toString('base64');
  const g = openGated({ makeAppToken: async () => payload + '.sig' }); await g.open(null, 'slip', 'https://example.test/slip.html');
  assert.equal(g.opened.length, 1); assert.match(g.opened[0][0], /#t=/);
  const none = Buffer.from(JSON.stringify({})).toString('base64'); const g2 = openGated({ makeAppToken: async () => none + '.sig' }); await g2.open(null, 'slip', 'https://example.test/slip.html');
  assert.equal(g2.opened.length, 0); assert.equal(g2.toasts.length, 1);   // unchanged behaviour for the other apps
});

// ---------- Stay signed in ----------
function reconfirmCtx(o) {
  o = o || {}; const seen = { listFactors: 0, passkey: 0, ask: [], broadcast: [], toasts: [], pw: [] };
  const ctx = { console, NEX_SIGNIN_CODE: false, NEX_SIGNIN_TRIES: 5, window: { _sbAuthToken: 'tok' }, showToast: (...a) => seen.toasts.push(a),
    getAuthClient: () => ({ mfa: { listFactors: async () => { seen.listFactors++; return { data: { totp: [{ id: 'f' }] } }; } }, passkey: {}, signInWithPasskey: async () => { seen.passkey++; return {}; }, getSession: async () => ({ data: { session: { access_token: 'new', expires_at: 1 } } }) }),
    refreshSbAuthToken: async () => {}, _gatePassSub: () => 'sub', _authBroadcast: m => seen.broadcast.push(m),
    pkBrowserOk: () => { seen.passkey++; return true; }, pkServiceOn: async () => { seen.passkey++; return true; }, pkFetchList: async () => { seen.passkey++; return { list: [] }; }, _mfaAskCodeInline: async () => { seen.listFactors += 100; return true; },
    pkCheckPassword: async v => { seen.pw.push(v); return v === 'right' ? '' : 'That password is incorrect.'; },
    pkAsk: async a => { seen.ask.push(a); if (o.cancel) return null; const m = await a.check(o.typed || 'right'); return m ? (o.keep ? 'x' : null) : 'x'; } };
  vm.createContext(ctx); vm.runInContext(lift(UI, 'async function nexReconfirm('), ctx);
  return { ctx, seen, run: c => vm.runInContext('nexReconfirm', ctx)(c) };
}
T('Stay signed in asks for the password only, even for a person who has an authenticator app and a passkey', async () => {
  const r = reconfirmCtx(); assert.equal(await r.run({}), true);
  assert.equal(r.seen.ask.length, 1); assert.equal(r.seen.ask[0].inputType, 'password'); assert.match(r.seen.ask[0].text, /password/i); assert.ok(!r.seen.ask[0].altText && !r.seen.ask[0].noInput);
  assert.equal(r.seen.listFactors, 0, 'the factor list is never read, the code is never asked'); assert.equal(r.seen.passkey, 0, 'no passkey step'); assert.deepEqual(r.seen.pw, ['right']);
  assert.deepEqual(JSON.parse(JSON.stringify(r.seen.broadcast)), [{ t: 'tok', at: 'new', exp: 1 }], 'the apps get the new token'); assert.deepEqual(r.seen.toasts, []);
});
T('Stay signed in: cancel or a wrong password signs out, the card says why, and nothing is a toast', async () => {
  let r = reconfirmCtx({ cancel: true }); assert.equal(await r.run({}), false);
  r = reconfirmCtx({ typed: 'wrong' }); assert.equal(await r.run({}), false); assert.deepEqual(r.seen.toasts, []);
  // it does not depend on the switch: the same with the switch on
  const on = reconfirmCtx(); on.ctx.NEX_SIGNIN_CODE = true; assert.equal(await on.run({}), true); assert.equal(on.seen.listFactors, 0);
});

// ---------- changing the password in Profile ----------
function passCtx(o) {
  o = o || {}; const seen = { upd: 0, listFactors: 0, asked: [], toasts: [], others: 0 };
  const el = () => { const e = { value: '', textContent: '', innerHTML: '', disabled: false, _cls: new Set(), classList: { add: c => e._cls.add(c), remove: c => e._cls.delete(c) } }; return e; };
  const els = {}; const byId = id => els[id] || (els[id] = el());
  byId('profPassCurrent').value = 'old-pass'; byId('profPassNew').value = 'new-password'; byId('profPassConfirm').value = 'new-password';
  const aal2 = { code: 'insufficient_aal', message: 'AAL2 session is required to update email or password when MFA is enabled.' };
  const ctx = { console, NEX_SIGNIN_TRIES: 5, me: 'Test Person', SB: 'https://x.test', KEY: 'k', encodeURIComponent, fetch: async () => ({ ok: true }), _sbBearer: () => 'b', document: { getElementById: byId }, showToast: (...a) => seen.toasts.push(a),
    synthEmailFromName: n => n + '@x', refreshSbAuthToken: async () => {},
    getAuthClient: () => ({ signInWithPassword: async () => ({ data: {}, error: null }), signOut: async (x) => { if (x && x.scope === 'others') seen.others++; return { error: null }; },
      updateUser: async () => { seen.upd++; if (o.alwaysAal2 || seen.upd === 1 && o.aal2) return { error: aal2 }; if (o.otherError) return { error: { message: 'Password is too weak.' } }; return { error: null }; },
      mfa: { listFactors: async () => { seen.listFactors++; return { data: { totp: o.noFactor ? [] : [{ id: 'f1' }] } }; } } }),
    _mfaAskCodeInline: async (ac, id, text) => { seen.asked.push([id, text]); return o.codeOk !== false; } };
  vm.createContext(ctx); vm.runInContext(lift(PROF, 'async function changePassword('), ctx);
  return { seen, byId, run: () => vm.runInContext('changePassword', ctx)(), err: () => byId('profPassErr'), ok: () => byId('profPassOk') };
}
T('changePassword: a plain change is unchanged (no code asked when Supabase does not want one)', async () => {
  const p = passCtx(); await p.run(); assert.equal(p.seen.upd, 1); assert.equal(p.seen.others, 1, 'a new password ends the other sign-ins'); assert.equal(p.seen.asked.length, 0); assert.ok(p.ok()._cls.has('show')); assert.ok(!p.err()._cls.has('show'));
  assert.equal(p.byId('profPassNew').value, '');
});
T('changePassword: "AAL2 required" asks for the authenticator code on a card and retries once', async () => {
  const p = passCtx({ aal2: true }); await p.run();
  assert.equal(p.seen.asked.length, 1); assert.equal(p.seen.asked[0][0], 'f1'); assert.match(p.seen.asked[0][1], /6-digit code/); assert.equal(p.seen.upd, 2);
  assert.ok(p.ok()._cls.has('show')); assert.ok(!p.err()._cls.has('show')); assert.deepEqual(p.seen.toasts, []);
});
T('changePassword: closing the code card says what to do on the page, saves nothing, and is not a toast', async () => {
  const p = passCtx({ aal2: true, codeOk: false }); await p.run();
  assert.equal(p.seen.upd, 1); assert.equal(p.err().textContent, 'Enter your code to save a new password.'); assert.ok(p.err()._cls.has('show')); assert.ok(!p.ok()._cls.has('show')); assert.deepEqual(p.seen.toasts, []);
  assert.ok(!/AAL2/i.test(p.err().textContent), 'the raw error is never shown');
});
T('changePassword: a second refusal or any other error stays on the page, never a toast', async () => {
  let p = passCtx({ alwaysAal2: true }); await p.run(); assert.equal(p.seen.upd, 2); assert.ok(p.err()._cls.has('show')); assert.deepEqual(p.seen.toasts, []);
  p = passCtx({ otherError: true }); await p.run(); assert.equal(p.seen.asked.length, 0); assert.equal(p.err().textContent, 'Password is too weak.'); assert.deepEqual(p.seen.toasts, []);
  p = passCtx({ aal2: true, noFactor: true }); await p.run(); assert.equal(p.seen.asked.length, 0); assert.ok(p.err()._cls.has('show')); assert.match(p.err().textContent, /Sign out, sign in again/); assert.equal(p.seen.others, 0, 'nothing saved, nobody signed out');
});

let failed = 0;
for (const [name, fn] of tests) {
  try { await fn(); console.log('ok   ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + String(e && e.stack || e).split('\n').slice(0, 9).join('\n     ')); }
}
console.log(failed ? `test-nexus-signin: ${failed} of ${tests.length} failed` : `test-nexus-signin: all ${tests.length} tests passed`);
process.exit(failed ? 1 : 0);
