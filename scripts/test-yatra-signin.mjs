// Tests for Yatra's own sign-in (pipeline/pl-signin.js, own mode in pl-core.js and pl-security.js, the inline gate in nex.html, the Yatra adapter in idleguard.js).
// The real files are loaded into node `vm` contexts with a small fake browser (DOM, storage, BroadcastChannel, navigator.locks) and a fake login service.
// The passkey step (pl-security.js: pkStep, secondStep) is tested with a stubbed navigator.credentials.get and fake passkey endpoints; the real browser prompt is not run here.
// Nothing touches the network: every fetch goes to the fake server below. Two contexts sharing one localStorage stand in for two Yatra tabs.
import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';

const read = f => fs.readFileSync(f, 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const b64u = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (p) => b64u({ alg: 'HS256', typ: 'JWT' }) + '.' + b64u(p) + '.sig';
const SBURL = 'https://kokvtrlhdbxwtbcppzuo.supabase.co';
const LAUNCH_KEY = 'oscars_nexus_gate_v1_8f3a2c91';   // the old launch-token key: the gate no longer reads or checks it, tokens are only built here to prove they are ignored

// ---------- fake storage, channels, locks ----------
function makeStore(init) { const m = new Map(Object.entries(init || {})); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: k => { m.delete(k); }, key: i => [...m.keys()][i] ?? null, get length() { return m.size; }, keys: () => [...m.keys()], _m: m }; }
function makeBus() {
  const chans = new Map();
  return class BroadcastChannel {
    constructor(name) { this.name = name; this.ls = []; (chans.get(name) || chans.set(name, new Set()).get(name)).add(this); }
    postMessage(data) { for (const c of chans.get(this.name)) if (c !== this) setImmediate(() => c.ls.forEach(f => f({ data }))); }
    addEventListener(t, f) { if (t === 'message') this.ls.push(f); }
    removeEventListener(t, f) { this.ls = this.ls.filter(x => x !== f); }
    set onmessage(f) { this.ls.push(f); }
    close() {}
  };
}
function makeLocks() {
  const q = new Map();
  return { async request(name, fn) { const prev = q.get(name) || Promise.resolve(); let rel; const mine = new Promise(r => { rel = r; }); q.set(name, prev.then(() => mine)); await prev; try { return await fn(); } finally { rel(); } } };
}
function mkEl(name) {
  const el = {
    name, _kids: {}, _html: '', hidden: false, disabled: false, value: '', textContent: '', dataset: {}, style: {}, attrs: {}, handlers: {}, children: [], removed: false,
    get innerHTML() { return this._html; }, set innerHTML(v) { this._html = String(v); this._kids = {}; },
    querySelector(sel) { return this._kids[sel] || (this._kids[sel] = mkEl(sel)); }, querySelectorAll() { return []; },
    addEventListener(t, f) { (this.handlers[t] = this.handlers[t] || []).push(f); }, removeEventListener() {},
    setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; }, getAttribute(k) { return this.attrs[k]; },
    appendChild(c) { this.children.push(c); return c; }, insertBefore(c) { this.children.push(c); return c; }, focus() {}, remove() { this.removed = true; }, contains() { return true; }, closest() { return null; },
    classList: { add() {}, remove() {}, toggle() {} }
  };
  return el;
}
const fire = async (el, type, ev) => { const e = Object.assign({ preventDefault() {}, stopPropagation() {} }, ev || {}); const hs = el.handlers[type] || []; return Promise.all(hs.map(h => h(e))); };

// ---------- the fake login service and database ----------
function makeServer() {
  const S = { staff: ['Test Person', 'Alex Example', 'Back Office'], users: {}, sessions: {}, calls: [], refreshCalls: 0, rtUsed: new Set(), n: 0, mfaRequired: true, stateBroken: false, nameListDown: false, tokenDown: false };
  S.addUser = (name, o) => { S.users[name] = Object.assign({ password: 'pw-' + name, uid: 'uid-' + name.replace(/\W/g, ''), access: true, hasName: true, admin: false, hub: false, mustReset: false, factor: null }, o); return S.users[name]; };
  const tokens = sid => { const s = S.sessions[sid]; const now = Math.floor(Date.now() / 1000); s.rt = 'rt-' + (++S.n); S.rtUsed.delete(s.rt); return { access_token: jwt({ sub: s.uid, session_id: sid, aal: s.aal, exp: now + (S.ttl || 3600), amr: s.amr || [{ method: 'password', timestamp: now }] }), refresh_token: s.rt, token_type: 'bearer', expires_in: 3600 }; };
  const newSession = (u) => { const sid = 'sid-' + (++S.n); S.sessions[sid] = { uid: u.uid, aal: 'aal1', user: u }; return sid; };
  const resp = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
  const who = (init) => { const m = /Bearer (.+)/.exec((init.headers || {}).Authorization || ''); if (!m || m[1].split('.').length < 3) return null; try { const p = JSON.parse(Buffer.from(m[1].split('.')[1], 'base64url').toString()); const s = S.sessions[p.session_id]; return s ? { p, s, u: s.user } : null; } catch (e) { return null; } };
  S.fetch = async (url, init) => {
    init = init || {}; const body = init.body ? JSON.parse(init.body) : {}; const path = url.replace(SBURL, ''); const method = init.method || 'GET';
    S.calls.push({ path, method, body, auth: (init.headers || {}).Authorization || '', hdr: init.headers || {} });
    if (path.startsWith('/rest/v1/staff_names')) return S.nameListDown ? resp(500, {}) : resp(200, S.staff.map(name => ({ name })));
    if (path.startsWith('/auth/v1/token?grant_type=password')) {
      if (S.tokenDown) throw new TypeError('Failed to fetch');
      const u = Object.values(S.users).find(x => x.email === body.email);
      if (S.rate) return resp(429, { error_code: 'over_request_rate_limit', msg: 'rate limit' });
      if (S.unconfirmed) return resp(400, { error_code: 'email_not_confirmed', msg: 'Email not confirmed' });
      if (!u || u.password !== body.password) return resp(400, { error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
      return resp(200, tokens(newSession(u)));
    }
    if (path.startsWith('/auth/v1/token?grant_type=refresh_token')) {
      S.refreshCalls++;
      const sid = Object.keys(S.sessions).find(k => S.sessions[k].rt === body.refresh_token);
      if (!sid || S.rtUsed.has(body.refresh_token)) return resp(400, { error_code: 'refresh_token_already_used', msg: 'Invalid Refresh Token: Already Used' });
      S.rtUsed.add(body.refresh_token); return resp(200, tokens(sid));
    }
    if (path === '/auth/v1/passkeys/authentication/options' && method === 'POST') {
      S.optionsCalls = (S.optionsCalls || 0) + 1;
      if (S.optionsNet) throw new TypeError('Failed to fetch');
      if (S.optionsRate) return resp(429, { error_code: 'over_request_rate_limit' });
      if (S.optionsOff) return resp(404, { msg: 'not found' });
      const id = 'chal-' + (++S.n); S.challenges = S.challenges || {}; S.challenges[id] = { used: false };
      return resp(200, { challenge_id: id, options: { challenge: Buffer.from('c-' + id).toString('base64url'), rpId: 'oscarstaff.github.io', timeout: 300000, userVerification: 'preferred', allowCredentials: [] } });
    }
    if (path === '/auth/v1/passkeys/authentication/verify' && method === 'POST') {
      S.pkVerifyCalls = (S.pkVerifyCalls || 0) + 1;
      if (S.verifyRate) return resp(429, {});
      if (S.verifyNet) { S.verifyNet = false; throw new TypeError('Failed to fetch'); }
      if (S.expireTimes > 0) { S.expireTimes--; return resp(400, { error_code: 'webauthn_challenge_expired', msg: 'expired' }); }
      const ch = (S.challenges || {})[body.challenge_id], cr = body.credential || {}, b64ok = v => typeof v === 'string' && /^[A-Za-z0-9_-]+$/.test(v);
      if (!ch || ch.used) return resp(400, { error_code: 'webauthn_challenge_not_found' });
      ch.used = true;
      if (!(b64ok(cr.id) && cr.rawId === cr.id && cr.type === 'public-key' && cr.response && b64ok(cr.response.authenticatorData) && b64ok(cr.response.clientDataJSON) && b64ok(cr.response.signature) && (cr.response.userHandle === undefined || b64ok(cr.response.userHandle)))) return resp(400, { error_code: 'validation_failed' });
      const u = Object.values(S.users).find(x => (x.passkeys || []).some(p => Buffer.from(p.id).toString('base64url') === cr.id));
      if (!u) return resp(400, { error_code: 'webauthn_credential_not_found' });
      const sid = newSession(u); S.sessions[sid].amr = [{ method: 'passkey', timestamp: Math.floor(Date.now() / 1000) }]; S.passkeySids = (S.passkeySids || []).concat(sid);
      return resp(200, Object.assign(tokens(sid), { user: { id: u.uid } }));
    }
    if (path.startsWith('/auth/v1/logout')) { const w = who(init); S.loggedOut = (S.loggedOut || 0) + 1; if (w) delete S.sessions[w.p.session_id]; return resp(204, {}); }
    const w = who(init);
    if (path === '/auth/v1/passkeys' && method === 'GET') return !w ? resp(401, {}) : S.passkeysDown ? resp(500, {}) : resp(200, S.passkeyShape === 'wrapped' ? { passkeys: w.u.passkeys || [] } : (w.u.passkeys || []));
    if (path === '/auth/v1/user') return w ? resp(200, { id: w.u.uid, factors: w.u.factor ? [w.u.factor] : [] }) : resp(401, { msg: 'bad token' });
    if (path === '/auth/v1/factors' && method === 'POST') { if (!w) return resp(401, {}); w.u.factor = { id: 'f-' + (++S.n), factor_type: 'totp', status: 'unverified', secret: 'JBSWY3DPEHPK3PXP' }; S.enrolled = (S.enrolled || 0) + 1; return resp(200, { id: w.u.factor.id, type: 'totp', totp: { qr_code: 'data:image/svg+xml;utf-8,<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>', secret: w.u.factor.secret } }); }
    if (/^\/auth\/v1\/factors\/[^/]+$/.test(path) && method === 'DELETE') { if (w && w.u.factor && w.u.factor.status !== 'verified') w.u.factor = null; return resp(200, {}); }
    let m;
    if ((m = /^\/auth\/v1\/factors\/([^/]+)\/challenge$/.exec(path))) { if (!w || !w.u.factor || w.u.factor.id !== m[1]) return resp(404, {}); if (S.codeRate) return resp(429, {}); return resp(200, { id: 'ch-' + (++S.n) }); }
    if ((m = /^\/auth\/v1\/factors\/([^/]+)\/verify$/.exec(path))) {
      if (!w || !w.u.factor || w.u.factor.id !== m[1]) return resp(404, {});
      S.verifyCalls = (S.verifyCalls || 0) + 1;
      if (body.code !== '123456') return resp(400, { error_code: 'mfa_verification_failed', msg: 'Invalid TOTP code entered' });
      w.u.factor.status = 'verified'; w.s.aal = 'aal2'; for (const k of Object.keys(S.sessions)) if (S.sessions[k].uid === w.u.uid && S.sessions[k].aal !== 'aal2') delete S.sessions[k];   /* the login service ends the person's sign-ins that have no code */
      if (S.onCode) S.onCode(); return resp(200, tokens(w.p.session_id));
    }
    if (path.startsWith('/rest/v1/rpc/')) {
      const fnName = path.slice('/rest/v1/rpc/'.length);
      if (!w) return resp(401, { message: 'JWT expired' });
      if (fnName === 'has_app_access') return resp(200, w.u.access);
      if (fnName === 'current_staff_name') return resp(200, w.u.hasName ? w.u.name : null);
      if (fnName === 'is_current_user_hub_admin') return resp(200, w.u.hub);
      if (fnName === 'is_current_user_yatra_admin') return resp(200, w.u.admin);
      if (fnName === 'nex_mfa_state') return S.stateBroken ? resp(500, {}) : resp(200, { allowed: true, required: S.mfaRequired });
      if (fnName === 'nex_second_step_ok') {   // the live rule: aal2, or a passkey sign-in in the last 16 hours with a verified app and no passkey older than the app
        const f = w.u.factor, pk = w.u.passkeys || [], fresh = (w.s.amr || []).some(a => a.method === 'passkey' && Date.now() / 1000 - a.timestamp < 57600);
        return resp(200, w.s.aal === 'aal2' || !!w.s.own || (!S.dbRefusesPasskey && fresh && !!f && f.status === 'verified' && !pk.some(p => Date.parse(p.created_at) < Date.parse(f.created_at))));
      }
      if (fnName === 'nex_check_code' && S.own) {   // the database's own check (off = not there yet: the login service is used)
        S.ownCalls = (S.ownCalls || 0) + 1; if (S.ownWhy) return resp(200, { ok: false, why: S.ownWhy }); if (body.p_code !== '123456') return resp(200, { ok: false, why: 'wrong' }); w.s.own = true; if (S.onCode) S.onCode(); return resp(200, { ok: true });
      }
      return resp(404, {});
    }
    if (path.startsWith('/rest/v1/staff_credentials')) return w ? resp(200, [{ must_reset: w.u.mustReset }]) : resp(401, {});
    return resp(404, {});
  };
  return S;
}
const emailOf = name => name.trim().toLowerCase().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, '.').replace(/\.+/g, '.').replace(/^\.|\.$/g, '') + '@oscars.local';
function serverWithUsers() {
  const S = makeServer();
  for (const n of S.staff) { const u = S.addUser(n, {}); u.name = n; u.email = emailOf(n); }
  return S;
}

// ---------- a browser tab ----------
function makeBrowser() { return { ls: makeStore(), Bus: makeBus(), locks: makeLocks() }; }
const PLSRC = { core: read('pipeline/pl-core.js'), sec: read('pipeline/pl-security.js'), signin: read('pipeline/pl-signin.js') };
function openTab(B, S, o) {
  o = o || {};
  const events = [], docL = {}, shared = {}, replaced = [];
  const gate = mkEl('gate'), card = gate.querySelector('.gate-card');
  const doc = Object.assign(mkEl('document'), {
    body: mkEl('body'), documentElement: mkEl('html'), hidden: false,
    getElementById(id) { if (id === '__gate') return gate.removed ? null : gate; if (id === '__gateMsg') return gate.querySelector('#__gateMsg'); return shared['#' + id] || (shared['#' + id] = mkEl('#' + id)); },
    addEventListener(t, f) { (docL[t] = docL[t] || []).push(f); },
    createElement: n => mkEl(n), createTextNode: t => ({ text: t }),
  });
  doc.body.contains = () => true;
  doc.querySelector = sel => shared[sel] || (shared[sel] = mkEl(sel));
  const logged = [];
  const sandbox = {
    document: doc, sessionStorage: makeStore(o.ss), localStorage: B.ls, BroadcastChannel: B.Bus, navigator: { locks: o.noLocks ? undefined : B.locks },
    fetch: (u, i) => S.fetch(u, i), setTimeout, clearTimeout, setInterval, clearInterval, setImmediate, console: { log: (...a) => logged.push(a), warn: (...a) => logged.push(a), error: (...a) => logged.push(a) },
    TextEncoder, crypto: globalThis.crypto, atob, btoa, escape, unescape, encodeURIComponent, decodeURIComponent, Date, Math, JSON, Promise, Array, Object, String, Number, Set, Map, Error, TypeError, URL,
    Event: class { constructor(t) { this.type = t; } }, CustomEvent: class { constructor(t, i) { this.type = t; this.detail = i && i.detail; } },
    location: { hash: o.hash || '', pathname: '/nex.html', search: '?v=247', reload() { sandbox.__reloaded = true; } }, history: { replaceState(a, b, u) { replaced.push(u); } }
  };
  if (o.pk) { sandbox.navigator.credentials = { get: o.pk.get }; sandbox.PublicKeyCredential = o.pk.parse ? { parseRequestOptionsFromJSON: o.pk.parse } : function PublicKeyCredential() {}; sandbox.AbortController = AbortController; }
  sandbox.window = sandbox; sandbox.self = sandbox; sandbox.top = sandbox;
  const wl = {}; sandbox.addEventListener = (t, f) => { (wl[t] = wl[t] || []).push(f); }; sandbox.removeEventListener = () => {};
  sandbox.dispatchEvent = ev => { events.push(ev.type + (ev.detail && ev.detail.note != null ? ':' + ev.detail.note : '')); (wl[ev.type] || []).forEach(f => f(ev)); return true; };
  vm.createContext(sandbox);
  const run = (code, name) => vm.runInContext(code, sandbox, { filename: name || 'tab' });
  const tab = { ctx: sandbox, run, events, replaced, doc, card, gate, logged, shared, ss: sandbox.sessionStorage, docL };
  tab.get = expr => run(expr);
  tab.load = () => { run(PLSRC.core, 'pl-core.js'); run(PLSRC.sec, 'pl-security.js'); run(PLSRC.signin, 'pl-signin.js'); return tab; };
  return tab;
}
// drive the sign-in form on a tab: type a name and password and press Sign in. Resolves when the attempt ends.
async function typeAndSubmit(tab, name, pass) {
  tab.run('siForm')(tab.card, null);
  const f = tab.card.querySelector('#siForm');
  tab.card.querySelector('#siName').value = name; tab.card.querySelector('#siPass').value = pass;
  return fire(f, 'submit');
}
const formErr = tab => tab.card.querySelector('#siErr').textContent;
const waitFor = async (fn, ms = 2000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await sleep(5); } return false; };
const fullName = 'Test Person';   // made-up names only: the fake staff list below has no real people
const OWN_KEYS_SS = ['ngate_nex', 'nex_user', 'nex_sb_at', 'nex_is_admin', 'nex_is_hub', 'nex_t0', 'nex_mode'];
const allKeys = tab => [...tab.ss.keys(), ...tab.ctx.localStorage.keys()];

const tests = [];
const T = (name, fn) => tests.push([name, fn]);

// ---------- the inline gate (launch token) ----------
const gateSrc = (() => { const re = /<script>([\s\S]*?)<\/script>/g; let m; const html = read('nex.html'); while ((m = re.exec(html))) if (m[1].includes('clickjacking guard') && m[1].includes('nex-login')) return m[1]; throw new Error('gate script not found'); })();
function mkLaunchToken(at, over) {
  const payload = Object.assign({ app: 'nex', name: 'ignored', exp: Date.now() + 60000, sb_at: at }, over || {});
  const b64 = Buffer.from(unescape(encodeURIComponent(JSON.stringify(payload))), 'binary').toString('base64');
  return b64 + '.' + crypto.createHmac('sha256', LAUNCH_KEY).update(b64).digest('hex');
}
async function runGate(hash, S, ssInit, B) {
  const tab = openTab(B || makeBrowser(), S, { hash, ss: ssInit });
  tab.ctx.document.getElementById('__gateMsg');
  vm.runInContext(gateSrc, tab.ctx, { filename: 'gate' });
  await waitFor(() => tab.events.length > 0 || tab.gate.querySelector('#__gateMsg').innerHTML, 1500);
  await sleep(20);
  return tab;
}

T('a launch token is ignored: a valid #t lands on the own sign-in, is removed from the address, and nothing is kept from it', async () => {
  const S = serverWithUsers(); const u = S.users[fullName]; const sid = 'sid-launch'; S.sessions[sid] = { uid: u.uid, aal: 'aal2', user: u };
  const at = jwt({ sub: u.uid, session_id: sid, aal: 'aal2', exp: Math.floor(Date.now() / 1000) + 3000 });
  const tab = await runGate('#t=' + encodeURIComponent(mkLaunchToken(at)), S);
  assert.deepEqual(tab.events, ['nex-login:']); assert.equal(tab.gate.removed, false); assert.equal(tab.ctx.__nexLogin.note, '');
  for (const k of OWN_KEYS_SS) assert.equal(tab.ss.getItem(k), null, k + ' must not be set by a launch token');
  assert.equal(tab.ctx.localStorage.getItem('nx_yt_rt'), null);
  assert.equal(S.calls.length, 0, 'the gate makes no request for a token');
  assert.deepEqual(tab.replaced, ['/nex.html?v=247'], 'the #t is stripped from the address');
});
T('a launch token does not beat a stored own session in localStorage, and does not open the page', async () => {
  const S = serverWithUsers(); const u = S.users[fullName]; S.sessions['s1'] = { uid: u.uid, aal: 'aal2', user: u };
  const B = makeBrowser(); B.ls.setItem('nx_yt_rt', 'old'); B.ls.setItem('nx_yt_t0', String(Date.now()));
  const at = jwt({ sub: u.uid, session_id: 's1', aal: 'aal2', exp: Math.floor(Date.now() / 1000) + 3000 });
  const tab = await runGate('#t=' + encodeURIComponent(mkLaunchToken(at)), S, null, B);
  assert.deepEqual(tab.events, ['nex-login:']); assert.equal(tab.ss.getItem('nex_mode'), null); assert.equal(tab.ss.getItem('nex_sb_at'), null);
});
T('no #t and no session: the gate stays up and asks for the sign-in', async () => {
  const tab = await runGate('', serverWithUsers());
  assert.deepEqual(tab.events, ['nex-login:']); assert.equal(tab.gate.removed, false); assert.equal(tab.ctx.__nexLogin.note, '');
  assert.equal(tab.ss.getItem('ngate_nex'), null);
});
T('an expired, badly signed or odd #t all land on the same plain sign-in (no note, no request)', async () => {
  const S = serverWithUsers();
  for (const h of ['#t=' + encodeURIComponent(mkLaunchToken('x.y.z', { exp: Date.now() - 1000 })), '#t=nodots', '#t=' + encodeURIComponent(mkLaunchToken('x.y.z', { app: 'other' })), '#t=' + encodeURIComponent(mkLaunchToken('', {})), '#t=%E0%A4%A']) {
    const tab = await runGate(h, S); assert.deepEqual(tab.events, ['nex-login:'], h); assert.equal(tab.gate.removed, false);
  }
  assert.equal(S.calls.length, 0);
});
T('a tab that holds an own session opens without any sign-in', async () => {
  const tab = await runGate('', serverWithUsers(), { ngate_nex: '1', nex_mode: 'own' });
  assert.deepEqual(tab.events, ['nex-unlocked']);
});
T('a tab left over from a Nexus launch (before this change) is forgotten and asked to sign in', async () => {
  const tab = await runGate('', serverWithUsers(), { ngate_nex: '1', nex_mode: 'hub', nex_sb_at: 'a.b.c', nex_user: fullName });
  assert.deepEqual(tab.events, ['nex-login:']);
  for (const k of OWN_KEYS_SS.concat(['nex_sb_rt'])) assert.equal(tab.ss.getItem(k), null, k);
  const tab2 = await runGate('', serverWithUsers(), { ngate_nex: '1', nex_user: fullName });   // no mode at all: also a leftover
  assert.deepEqual(tab2.events, ['nex-login:']);
});
T('the gate and the page no longer read a Nexus launch token or hold the launch key', async () => {
  const html = read('nex.html'); assert.ok(!html.includes(LAUNCH_KEY), 'the launch key must not be in nex.html');
  assert.ok(!/hmacHex|sb_at\b.*payload|nex_mode',?\s*'hub'/.test(gateSrc), 'no token check left in the gate');
  for (const f of ['pl-core', 'pl-security', 'pl-signin']) { const src = read('pipeline/' + f + '.js'); assert.ok(!/askHub|Enter your code in Nexus|Open Yatra from the Nexus Nodes page/.test(src), f + ' still has a hub path'); }
});
T('the inline gate script parses and its sha256 is in the Content-Security-Policy', async () => {
  const html = read('nex.html'); const csp = /Content-Security-Policy"\s+content="([^"]*)"/.exec(html)[1];
  assert.doesNotThrow(() => new vm.Script(gateSrc));
  const h = `'sha256-${crypto.createHash('sha256').update(gateSrc, 'utf8').digest('base64')}'`;
  assert.ok(csp.includes(h), 'gate hash missing from CSP: ' + h);
  assert.ok(/PL_FILES=\[[^\]]*'pl-security','pl-signin','pl-lock'/.test(html), 'pl-signin must sit between pl-security and pl-lock');
});

// ---------- name match ----------
T('name match is exact and ignores capitals; % and _ are not wildcards', async () => {
  const S = serverWithUsers(); const tab = openTab(makeBrowser(), S).load(); const m = tab.run('siMatchName');
  assert.equal(await m('test person'), 'Test Person'); assert.equal(await m('  ALEX EXAMPLE '), 'Alex Example');
  assert.equal(await m('%'), null); assert.equal(await m('Test%'), null); assert.equal(await m('T_st Person'), null); assert.equal(await m('Test'), null); assert.equal(await m(''), null);
  assert.ok(!S.calls.some(c => /ilike|name=like/i.test(c.path)), 'must not ask the database to pattern-match');
});
T('a name that is not on the list gives the same words as a wrong password, in Yatra and Nexus, and waits after five tries the same way', async () => {
  const S = serverWithUsers(); const tab = openTab(makeBrowser(), S).load();
  await typeAndSubmit(tab, '%', 'whatever');
  assert.equal(formErr(tab), "Wrong name or password. Check your spelling and caps lock, or use 'Forgot password' below.");
  assert.ok(!S.calls.some(c => c.path.includes('grant_type=password')));
  for (let i = 0; i < 4; i++) await typeAndSubmit(tab, 'Nobody Here', 'x'); assert.match(formErr(tab), /^Too many tries\. Wait \d+ seconds/);
  const hub = read('nexus-core.js'); assert.equal(/const SIGNIN_WRONG = ("[^"]+")/.exec(hub)[1], /const SI_BAD = ("[^"]+")/.exec(read('pipeline/pl-signin.js'))[1]); assert.equal(hub.split('textContent=SIGNIN_WRONG').length + hub.split('textContent = SIGNIN_WRONG').length, 4); assert.ok(!/may have been removed|Wrong password/.test(hub));
});
T('the staff list being unreachable gives the connection message', async () => {
  const S = serverWithUsers(); S.nameListDown = true; const tab = openTab(makeBrowser(), S).load();
  await typeAndSubmit(tab, fullName, 'x'); assert.match(formErr(tab), /Couldn't reach the sign-in service/);
});

// ---------- password step ----------
T('password errors use the Nexus wording', async () => {
  const S = serverWithUsers(); const tab = openTab(makeBrowser(), S).load();
  await typeAndSubmit(tab, fullName, 'wrong'); assert.equal(formErr(tab), "Wrong name or password. Check your spelling and caps lock, or use 'Forgot password' below.");
  S.rate = true; await typeAndSubmit(tab, fullName, 'wrong'); assert.equal(formErr(tab), 'Too many attempts. Wait a few minutes and try again.'); S.rate = false;
  S.unconfirmed = true; await typeAndSubmit(tab, fullName, 'wrong'); assert.equal(formErr(tab), "Your account isn't activated yet. Ask an admin to set your password."); S.unconfirmed = false;
  S.tokenDown = true; await typeAndSubmit(tab, fullName, 'wrong'); assert.equal(formErr(tab), "Couldn't reach the sign-in service. Check your connection and try again."); S.tokenDown = false;
  await typeAndSubmit(tab, '', 'x'); assert.equal(formErr(tab), 'Please enter your name.');
  tab.run('siForm')(tab.card, null); tab.card.querySelector('#siName').value = fullName; await fire(tab.card.querySelector('#siForm'), 'submit'); assert.equal(formErr(tab), 'Please enter your password.');
  assert.deepEqual(allKeys(tab).filter(k => OWN_KEYS_SS.includes(k) || k.startsWith('nx_yt')), []);
});
T('opened from a signed-in Nexus: the name Nexus left is filled in; an old or empty hint is not; a typed name wins; it is cleared on sign-in', async () => {
  const S = serverWithUsers(); let B = makeBrowser();
  B.ls.setItem('nx_yt_hint', JSON.stringify({ n: fullName, t: Date.now() }));
  let tab = openTab(B, S).load(); tab.run('siForm')(tab.card, null); assert.equal(tab.card.querySelector('#siName').value, fullName, 'the name is filled in');
  tab.run('siForm')(tab.card, null, 'Someone Typed'); assert.equal(tab.card.querySelector('#siName').value, 'Someone Typed', 'a typed name beats the hint');
  B = makeBrowser(); B.ls.setItem('nx_yt_hint', JSON.stringify({ n: fullName, t: Date.now() - 11 * 60 * 1000 }));
  tab = openTab(B, S).load(); tab.run('siForm')(tab.card, null); assert.equal(tab.card.querySelector('#siName').value, '', 'a hint older than 10 minutes is ignored');
  B = makeBrowser(); B.ls.setItem('nx_yt_hint', 'not json'); tab = openTab(B, S).load(); tab.run('siForm')(tab.card, null); assert.equal(tab.card.querySelector('#siName').value, '', 'a damaged hint is ignored');
  B = makeBrowser(); B.ls.setItem('nx_yt_hint', JSON.stringify({ n: fullName, t: Date.now() })); tab = openTab(B, S).load();
  tab.run('siDone')(true); assert.equal(B.ls.getItem('nx_yt_hint'), null, 'the hint is removed once signed in');
});
T('five wrong passwords in a row make the form wait 30 seconds (no request is sent while it waits)', async () => {
  const S = serverWithUsers(); const tab = openTab(makeBrowser(), S).load();
  for (let i = 0; i < 4; i++) { await typeAndSubmit(tab, fullName, 'bad' + i); assert.match(formErr(tab), /^Wrong name or password/); }
  await typeAndSubmit(tab, fullName, 'bad4'); assert.match(formErr(tab), /^Too many tries\. Wait \d+ seconds/);
  const before = S.calls.length;
  await typeAndSubmit(tab, fullName, 'pw-' + fullName); assert.equal(S.calls.length, before, 'no request while waiting');
  assert.match(formErr(tab), /Wait \d+ seconds/);
  assert.equal(tab.card.querySelector('#siGo').disabled, true);
  const realNow = tab.ctx.Date.now; tab.ctx.Date = class extends Date { static now() { return realNow() + 31000; } };   // 31 seconds later
  tab.ctx.Date.now = () => realNow() + 31000;
  S.users[fullName].factor = { id: 'f-x', factor_type: 'totp', status: 'verified' }; S.mfaRequired = false;
  await typeAndSubmit(tab, fullName, 'pw-' + fullName); assert.equal(tab.card.querySelector('#siErr').hidden, true); assert.equal(tab.ss.getItem('ngate_nex'), '1');
  if (tab.ctx.siTick) clearInterval(tab.ctx.siTick);
});
T('a right password in between does not reset a run of wrong ones from other causes, but a success resets the count', async () => {
  const S = serverWithUsers(); S.mfaRequired = false; const tab = openTab(makeBrowser(), S).load();
  for (let i = 0; i < 3; i++) await typeAndSubmit(tab, fullName, 'bad');
  await typeAndSubmit(tab, fullName, 'pw-' + fullName); assert.equal(tab.ss.getItem('ngate_nex'), '1'); assert.equal(tab.run('siWrong'), 0);
});

// ---------- checks after the password ----------
T('must_reset: signed out locally, plain message with a link to Nexus, nothing kept', async () => {
  const S = serverWithUsers(); S.users[fullName].mustReset = true; S.mfaRequired = false; const tab = openTab(makeBrowser(), S).load();
  await typeAndSubmit(tab, fullName, 'pw-' + fullName);
  assert.equal(formErr(tab), 'Your password must be changed first. Open Nexus, sign in there and set a new one.');
  const lg = S.calls.filter(c => c.path === '/auth/v1/logout?scope=local'); assert.equal(lg.length, 1);
  assert.deepEqual(allKeys(tab), []);
  assert.ok(tab.card.querySelector('#siErr').children.some(c => c.href === './'), 'link to Nexus');
});
T('a person with no access or no staff name is signed out locally with a plain message', async () => {
  const S = serverWithUsers(); S.mfaRequired = false; const tab = openTab(makeBrowser(), S).load();
  S.users[fullName].access = false; await typeAndSubmit(tab, fullName, 'pw-' + fullName);
  assert.equal(formErr(tab), 'You do not have access to Yatra. Ask an admin.');
  S.users[fullName].access = true; S.users[fullName].hasName = false; await typeAndSubmit(tab, fullName, 'pw-' + fullName);
  assert.equal(formErr(tab), 'Could not verify your identity. Try again, or ask an admin.');
  assert.equal(S.calls.filter(c => c.path === '/auth/v1/logout?scope=local').length, 2); assert.deepEqual(allKeys(tab), []);
});
T('a good sign-in without a code requirement writes exactly the expected keys, refresh token only in localStorage', async () => {
  const S = serverWithUsers(); S.mfaRequired = false; S.users[fullName].admin = true; const tab = openTab(makeBrowser(), S).load();
  await typeAndSubmit(tab, fullName, 'pw-' + fullName);
  assert.deepEqual(tab.ss.keys().sort(), [...OWN_KEYS_SS].sort());
  assert.equal(tab.ss.getItem('nex_mode'), 'own'); assert.equal(tab.ss.getItem('nex_user'), fullName); assert.equal(tab.ss.getItem('nex_is_admin'), '1'); assert.equal(tab.ss.getItem('nex_is_hub'), '0');
  assert.deepEqual(tab.ctx.localStorage.keys().sort(), ['nx_yt_rt', 'nx_yt_t0']);
  const rt = tab.ctx.localStorage.getItem('nx_yt_rt'); assert.ok(rt); for (const k of tab.ss.keys()) assert.notEqual(tab.ss.getItem(k), rt, 'refresh token must not be in sessionStorage');
  for (const k of allKeys(tab)) assert.ok(!k.includes('sb-') && !k.includes('supabase.auth'), 'key name Nexus sign-out would wipe: ' + k);
  assert.deepEqual(tab.events, ['nex-unlocked']); assert.equal(tab.gate.removed, true);
});
T('nothing secret is logged', async () => {
  const S = serverWithUsers(); S.mfaRequired = false; const tab = openTab(makeBrowser(), S).load();
  await typeAndSubmit(tab, fullName, 'wrong'); await typeAndSubmit(tab, fullName, 'pw-' + fullName);
  const blob = JSON.stringify(tab.logged); assert.ok(!blob.includes('pw-') && !blob.includes(tab.ss.getItem('nex_sb_at')) && !blob.includes(tab.ctx.localStorage.getItem('nx_yt_rt')));
});

// ---------- code step ----------
// start a sign-in and wait until the code (or set-up) card is on screen; returns {done}: the promise that ends when the sign-in attempt ends
async function signInToCode(S, tab, name) {
  const done = typeAndSubmit(tab, name || fullName, 'pw-' + (name || fullName));
  assert.ok(await waitFor(() => tab.card.innerHTML.includes('id="ccForm"')), 'code card not shown: ' + tab.card.innerHTML.slice(0, 200));
  return { done };
}
const typeCode = async (tab, code) => { tab.card.querySelector('#ccCode').value = code; await fire(tab.card.querySelector('#ccForm'), 'submit'); };
T('code step: the right code opens Yatra with a code-verified session', async () => {
  const S = serverWithUsers(); S.users[fullName].factor = { id: 'f-1', factor_type: 'totp', status: 'verified' }; const tab = openTab(makeBrowser(), S).load();
  const { done } = await signInToCode(S, tab);
  assert.equal(tab.ss.getItem('ngate_nex'), null, 'nothing is kept before the code passes');
  await typeCode(tab, '123456'); await done;
  assert.equal(tab.ss.getItem('ngate_nex'), '1');
  const claims = JSON.parse(Buffer.from(tab.ss.getItem('nex_sb_at').split('.')[1], 'base64url').toString()); assert.equal(claims.aal, 'aal2');
  assert.deepEqual(tab.events, ['nex-unlocked']); assert.equal(await tab.run('secStepOk')(), true);
  assert.ok(S.calls.some(c => /factors\/f-1\/challenge$/.test(c.path)) && S.calls.some(c => /factors\/f-1\/verify$/.test(c.path)));
});
T('code step: a wrong code shows a message and the card stays; a short code is not sent', async () => {
  const S = serverWithUsers(); S.users[fullName].factor = { id: 'f-1', factor_type: 'totp', status: 'verified' }; const tab = openTab(makeBrowser(), S).load();
  const { done } = await signInToCode(S, tab);
  await typeCode(tab, '12'); assert.equal(tab.card.querySelector('#ccErr').textContent, 'Enter the 6 digits shown in your app.'); assert.equal(S.verifyCalls || 0, 0);
  await typeCode(tab, '000000'); assert.equal(tab.card.querySelector('#ccErr').textContent, "That code did not match. Check your phone's clock is set automatically.");
  S.codeRate = true; await typeCode(tab, '000000'); assert.equal(tab.card.querySelector('#ccErr').textContent, 'Too many tries. Wait a minute and try again.'); S.codeRate = false;
  await typeCode(tab, '123456'); await done; assert.equal(tab.ss.getItem('ngate_nex'), '1');
});
T('code step: five wrong codes lock the card for that attempt and sign out locally', async () => {
  const S = serverWithUsers(); S.users[fullName].factor = { id: 'f-1', factor_type: 'totp', status: 'verified' }; const tab = openTab(makeBrowser(), S).load();
  const { done } = await signInToCode(S, tab);
  for (let i = 0; i < 4; i++) await typeCode(tab, '00000' + i);
  assert.notEqual(tab.card.querySelector('#ccErr').textContent, 'Too many wrong codes. Sign in again.');
  await typeCode(tab, '000009');
  assert.equal(tab.card.querySelector('#ccErr').textContent, 'Too many wrong codes. Sign in again.'); assert.equal(tab.card.querySelector('#ccCode').disabled, true);
  const calls = S.verifyCalls; await typeCode(tab, '123456'); assert.equal(S.verifyCalls, calls, 'a locked card sends nothing, even for the right code');
  tab.card.querySelector('#ccNo').onclick(); await done;
  assert.equal(formErr(tab), 'Too many wrong codes. Sign in again.'); assert.equal(S.calls.filter(c => c.path === '/auth/v1/logout?scope=local').length, 1); assert.deepEqual(allKeys(tab), []);
});
T('code step: Cancel signs out locally with a plain note', async () => {
  const S = serverWithUsers(); S.users[fullName].factor = { id: 'f-1', factor_type: 'totp', status: 'verified' }; const tab = openTab(makeBrowser(), S).load();
  const { done } = await signInToCode(S, tab); tab.card.querySelector('#ccNo').onclick(); await done;
  assert.equal(formErr(tab), 'You were signed out because the code was not entered. Sign in again to carry on.'); assert.deepEqual(allKeys(tab), []);
});
T('TOTP set-up: a person with no authenticator app sees the QR (SVG data URI) and the key, then verifies', async () => {
  const S = serverWithUsers(); const tab = openTab(makeBrowser(), S).load();
  const { done } = await signInToCode(S, tab);
  const html = tab.card.innerHTML;
  assert.ok(html.includes('Set up two-step login')); assert.match(html, /src="data:image\/svg\+xml;charset=utf-8,%3Csvg/); assert.ok(html.includes('JBSW Y3DP EHPK 3PXP'));
  assert.ok(S.calls.some(c => c.path === '/auth/v1/factors' && c.method === 'POST' && c.body.factor_type === 'totp'));
  await typeCode(tab, '123456'); await done;
  assert.equal(tab.ss.getItem('ngate_nex'), '1'); assert.equal(S.users[fullName].factor.status, 'verified');
});
T('no code is asked when the switch is off, or when the database already accepts the session', async () => {
  let S = serverWithUsers(); S.mfaRequired = false; let tab = openTab(makeBrowser(), S).load();
  await typeAndSubmit(tab, fullName, 'pw-' + fullName); assert.equal(tab.ss.getItem('ngate_nex'), '1'); assert.ok(!tab.card.innerHTML.includes('ccForm'));
  S = serverWithUsers(); tab = openTab(makeBrowser(), S).load();
  const real = S.fetch; S.fetch = async (u, i) => (u.includes('nex_second_step_ok') ? { ok: true, status: 200, json: async () => true } : real(u, i));
  await typeAndSubmit(tab, fullName, 'pw-' + fullName); assert.equal(tab.ss.getItem('ngate_nex'), '1');
});
T('mfaGate in own mode asks the database, not the token, and shows the code card', async () => {
  const S = serverWithUsers(); S.users[fullName].factor = { id: 'f-1', factor_type: 'totp', status: 'verified' };
  const tab = openTab(makeBrowser(), S).load();
  const sid = 'sid-g'; S.sessions[sid] = { uid: S.users[fullName].uid, aal: 'aal1', user: S.users[fullName] };
  tab.ss.setItem('nex_mode', 'own'); tab.ss.setItem('nex_sb_at', jwt({ sub: S.users[fullName].uid, session_id: sid, aal: 'aal2', exp: Math.floor(Date.now() / 1000) + 3000 }));   // token SAYS aal2, database says no
  const p = tab.run('mfaGate')(); let resolved = false; p.then(() => { resolved = true; });
  const mfaCard = tab.doc.querySelector('#mfaCard');
  assert.ok(await waitFor(() => mfaCard.innerHTML.includes('id="ccForm"')), 'code card must show even though the token claims aal2');
  assert.equal(resolved, false);
  mfaCard.querySelector('#ccCode').value = '123456'; await fire(mfaCard.querySelector('#ccForm'), 'submit'); await p;
  assert.equal(await tab.run('secStepOk')(), true); assert.equal(tab.doc.querySelector('#mfa').hidden, true);
});
T('mfaGate: a Nexus session (aal1 or aal2 token, no own session) is never accepted as the second step; the tab goes back to sign-in', async () => {
  const S = serverWithUsers(); const tab = openTab(makeBrowser(), S).load(); const u = S.users[fullName];
  const sid = 'sid-h'; S.sessions[sid] = { uid: u.uid, aal: 'aal1', user: u };
  tab.ss.setItem('nex_mode', 'hub'); tab.ss.setItem('nex_sb_at', jwt({ sub: u.uid, session_id: sid, aal: 'aal2', exp: Math.floor(Date.now() / 1000) + 3000 }));
  let resolved = false; tab.run('mfaGate')().then(() => { resolved = true; }); await sleep(60);
  assert.equal(resolved, false); assert.equal(tab.run('locked'), true); assert.ok(!tab.doc.querySelector('#mfaCard').innerHTML.includes('Enter your code in Nexus'));
  assert.equal(tab.doc.querySelector('#lockGo').textContent, 'Sign in');
});
T('own sign-in: a Nexus-style session (aal1, password only) is asked for the code, and stays at the card until it is given', async () => {
  const S = serverWithUsers(); S.users[fullName].factor = { id: 'f-1', factor_type: 'totp', status: 'verified' };
  const tab = openTab(makeBrowser(), S).load(); const p = typeAndSubmit(tab, fullName, 'pw-' + fullName);
  assert.ok(await waitFor(() => tab.card.innerHTML.includes('id="ccForm"')), 'the code card is shown'); assert.equal(tab.ss.getItem('ngate_nex'), null, 'nothing is kept before the code');
  tab.card.querySelector('#ccCode').value = '123456'; await fire(tab.card.querySelector('#ccForm'), 'submit'); await p; assert.equal(tab.ss.getItem('ngate_nex'), '1');
});
T('own sign-in: a person with no authenticator app still sees the set-up card', async () => {
  const S = serverWithUsers(); const tab = openTab(makeBrowser(), S).load(); typeAndSubmit(tab, fullName, 'pw-' + fullName);
  assert.ok(await waitFor(() => tab.card.innerHTML.includes('Set up two-step login'))); assert.ok(tab.card.innerHTML.includes('mfa-qr') || tab.card.innerHTML.includes('mfa-key'));
});

// ---------- renewal and tabs ----------
async function ownTab(B, S, name) {
  const u = S.users[name || fullName]; const tab = openTab(B, S).load();
  return tab;
}
T('silent resume: a stored refresh token under the cap signs in without asking; an old one is wiped', async () => {
  const S = serverWithUsers(); S.mfaRequired = false; const B = makeBrowser();
  const t1 = openTab(B, S).load(); await typeAndSubmit(t1, fullName, 'pw-' + fullName);
  const t2 = openTab(B, S).load(); const done = t2.run('siStart')(''); await done;
  assert.deepEqual(t2.events, ['nex-unlocked']); assert.equal(t2.ss.getItem('nex_user'), fullName); assert.equal(t2.ss.getItem('nex_mode'), 'own');
  assert.equal(t2.ss.getItem('nex_t0'), B.ls.getItem('nx_yt_t0'), 'the 12 hour cap counts from the real sign-in');
  // too old: wiped, form shown
  B.ls.setItem('nx_yt_t0', String(Date.now() - 13 * 3600000));
  const t3 = openTab(B, S).load(); await t3.run('siStart')(''); assert.equal(B.ls.getItem('nx_yt_rt'), null); assert.ok(t3.card.innerHTML.includes('id="siForm"')); assert.deepEqual(t3.events, []);
});
T('silent resume that fails wipes the token and shows the form', async () => {
  const S = serverWithUsers(); const B = makeBrowser(); B.ls.setItem('nx_yt_rt', 'rt-forged'); B.ls.setItem('nx_yt_t0', String(Date.now()));
  const t = openTab(B, S).load(); await t.run('siStart')('a note'); assert.equal(B.ls.getItem('nx_yt_rt'), null); assert.ok(t.card.innerHTML.includes('id="siForm"')); assert.deepEqual(t.events, []);
  assert.ok(t.card.querySelector('#siNote').textContent === 'a note');
});
T('an own session older than the cap is dropped as the page loads', async () => {
  const S = serverWithUsers(); const B = makeBrowser(); B.ls.setItem('nx_yt_rt', 'rt-1'); B.ls.setItem('nx_yt_t0', String(Date.now() - 13 * 3600000));
  openTab(B, S).load(); assert.equal(B.ls.getItem('nx_yt_rt'), null); assert.equal(B.ls.getItem('nx_yt_t0'), null);
  B.ls.setItem('nx_yt_rt', 'rt-2'); openTab(B, S).load(); assert.equal(B.ls.getItem('nx_yt_rt'), null, 'a token with no start time is dropped too');
});
T('renewal takes the lock, spends the one refresh token and shares the new access token; the other tab does not spend it again', async () => {
  const S = serverWithUsers(); S.mfaRequired = false; S.ttl = 300;   // the first token only lasts 5 minutes, so both tabs want a renewal
  const B = makeBrowser(); const A = openTab(B, S).load(); await typeAndSubmit(A, fullName, 'pw-' + fullName); S.ttl = 3600;
  const C = openTab(B, S, { ss: Object.fromEntries(A.ss.keys().map(k => [k, A.ss.getItem(k)])) }).load();   // like window.open: a copy of sessionStorage, same localStorage
  assert.equal(C.ss.getItem('nex_sb_at'), A.ss.getItem('nex_sb_at'));
  const rt0 = B.ls.getItem('nx_yt_rt'); const before = S.refreshCalls;
  const [ra, rc] = await Promise.all([A.run('refreshToken')(), C.run('refreshToken')()]);
  assert.equal(ra, true); assert.equal(rc, true);
  assert.equal(S.refreshCalls - before, 1, 'exactly one request to the login service');
  assert.notEqual(B.ls.getItem('nx_yt_rt'), rt0);
  await sleep(30); assert.equal(A.ss.getItem('nex_sb_at'), C.ss.getItem('nex_sb_at'), 'both tabs hold the same new access token');
  for (const k of A.ss.keys().concat(C.ss.keys())) assert.ok(!/^rt-/.test(A.ss.getItem(k) || ''), 'no refresh token in sessionStorage');
});
T('renewal falls back to a short localStorage mark when navigator.locks is missing', async () => {
  const S = serverWithUsers(); S.mfaRequired = false; S.ttl = 300; const B = makeBrowser();
  const A = openTab(B, S, { noLocks: true }).load(); await typeAndSubmit(A, fullName, 'pw-' + fullName); S.ttl = 3600;
  const C = openTab(B, S, { noLocks: true, ss: Object.fromEntries(A.ss.keys().map(k => [k, A.ss.getItem(k)])) }).load();
  const before = S.refreshCalls; const r = await Promise.all([A.run('refreshToken')(), C.run('refreshToken')()]);
  assert.deepEqual(r, [true, true]); assert.equal(S.refreshCalls - before, 1); assert.equal(B.ls.getItem('nx_yt_lock'), null, 'the mark is cleared afterwards');
});
T('a refused refresh token wipes the stored one; the warning and the lock screen use own-session words', async () => {
  const S = serverWithUsers(); S.mfaRequired = false; S.ttl = 120; const B = makeBrowser(); const A = openTab(B, S).load(); await typeAndSubmit(A, fullName, 'pw-' + fullName);
  B.ls.setItem('nx_yt_rt', 'rt-wrong');
  assert.equal(await A.run('refreshToken')(true), false); assert.equal(B.ls.getItem('nx_yt_rt'), null); assert.equal(A.run('hubWhy'), 'signed_out');
  await A.run('keepToken')();   // the token has about 2 minutes left and cannot be renewed
  const warn = A.doc.getElementById('sessWarn').textContent; assert.match(warn, /ends in about \d+ minutes?\. Yatra could not renew it\..*sign in again/); assert.ok(!/Nexus/.test(warn));
  A.ss.setItem('nex_sb_at', jwt({ sub: 'x', exp: Math.floor(Date.now() / 1000) - 5 })); await A.run('bearer')().catch(() => {});
  assert.equal(A.run('locked'), true); assert.equal(A.ss.getItem('nex_sb_at'), null); assert.match(A.doc.querySelector('#lockMsg').textContent, /Sign in again/); assert.equal(A.doc.querySelector('#lockGo').textContent, 'Sign in');
  assert.ok(!/Nexus/.test(A.doc.querySelector('#lockMsg').textContent), 'no Nexus wording in an own session');
});
T('Nexus sign-out and tokens are ignored by Yatra', async () => {
  const S = serverWithUsers(); S.mfaRequired = false; const B = makeBrowser(); const own = openTab(B, S).load(); await typeAndSubmit(own, fullName, 'pw-' + fullName);
  const nexusSide = new B.Bus('nexus-auth'); const before = own.ss.getItem('nex_sb_at');
  nexusSide.postMessage({ t: 'out' }); nexusSide.postMessage({ t: 'tok', at: jwt({ sub: 'someone', exp: 9999999999 }) }); await sleep(30);
  assert.equal(own.run('locked'), false); assert.equal(own.ss.getItem('nex_sb_at'), before); assert.ok(B.ls.getItem('nx_yt_rt'));
  const hub = openTab(B, S).load(); hub.ss.setItem('nex_mode', 'hub'); hub.ss.setItem('nex_sb_at', 'a.b.c'); nexusSide.postMessage({ t: 'out' }); await sleep(30);
  assert.equal(hub.run('locked'), false, 'Yatra no longer listens to Nexus at all');
});
T('another Yatra tab never lets a different person take over this tab', async () => {
  const S = serverWithUsers(); S.mfaRequired = false; const B = makeBrowser(); const a = openTab(B, S).load(); await typeAndSubmit(a, fullName, 'pw-' + fullName);
  const other = new B.Bus('nx-yatra'); other.postMessage({ t: 'tok', at: jwt({ sub: 'a-different-person', exp: Math.floor(Date.now() / 1000) + 3000 }) }); await sleep(30);
  assert.equal(a.run('locked'), true);
});
T('Sign Out: signs out here only, wipes every Yatra key, tells the other Yatra tabs, shows the sign-in card, leaves Nexus keys alone', async () => {
  const S = serverWithUsers(); S.mfaRequired = false; const B = makeBrowser();
  B.ls.setItem('sb-abc-auth-token', 'nexus-session'); B.ls.setItem('oscars_auth', 'x'); B.ls.setItem('oscars_idle_last', '123');
  const a = openTab(B, S).load(); await typeAndSubmit(a, fullName, 'pw-' + fullName);
  const b = openTab(B, S, { ss: Object.fromEntries(a.ss.keys().map(k => [k, a.ss.getItem(k)])) }).load();
  await a.run('siSignOut')(); await sleep(30);
  const lg = S.calls.filter(c => c.path === '/auth/v1/logout?scope=local'); assert.equal(lg.length, 1, 'one local logout (never scope=global)');
  assert.deepEqual(a.ss.keys(), []); assert.equal(B.ls.getItem('nx_yt_rt'), null); assert.equal(B.ls.getItem('nx_yt_t0'), null);
  assert.equal(B.ls.getItem('sb-abc-auth-token'), 'nexus-session'); assert.equal(B.ls.getItem('oscars_auth'), 'x'); assert.equal(B.ls.getItem('oscars_idle_last'), '123');
  assert.equal(b.run('locked'), true, 'the other Yatra tab locked'); assert.equal(b.ss.getItem('nex_sb_at'), null);
  assert.ok(a.card.innerHTML.includes('id="siForm"'), 'sign-in card is up'); assert.equal(a.doc.querySelector('#lock').hidden, true);
  // signing in again from that card starts the page over
  a.card.querySelector('#siName').value = fullName; a.card.querySelector('#siPass').value = 'pw-' + fullName; await fire(a.card.querySelector('#siForm'), 'submit');
  assert.equal(a.ctx.__reloaded, true); assert.equal(a.ss.getItem('nex_mode'), 'own');
});
T('the lock screen always says "Sign in" (no "Go to Nexus")', async () => {
  const S = serverWithUsers(); S.mfaRequired = false; const B = makeBrowser(); const a = openTab(B, S).load(); await typeAndSubmit(a, fullName, 'pw-' + fullName);
  a.run("endSession('idle')"); const go = a.doc.querySelector('#lockGo'); assert.equal(go.textContent, 'Sign in'); assert.equal(go.dataset.own, '1'); assert.equal(B.ls.getItem('nx_yt_rt'), null);
  const h = openTab(makeBrowser(), S).load(); h.ss.setItem('nex_mode', 'hub'); h.run("endSession('gone')"); assert.equal(h.doc.querySelector('#lockGo').textContent, 'Sign in'); assert.ok(!/Nexus/.test(h.doc.querySelector('#lockMsg').textContent));
});
T('the 12 hour cap still applies in own mode (watchSession)', async () => {
  const S = serverWithUsers(); S.mfaRequired = false; const a = openTab(makeBrowser(), S).load(); await typeAndSubmit(a, fullName, 'pw-' + fullName);
  a.ss.setItem('nex_t0', String(Date.now() - 13 * 3600000)); a.run('watchSession')(); a.docL.visibilitychange.forEach(f => f()); assert.equal(a.run('locked'), true);
});
T('stepUpCode: asks for the code on the current session and keeps the new tokens; says no at once with no sign-in of its own', async () => {
  const S = serverWithUsers(); S.mfaRequired = false; const u = S.users[fullName]; u.factor = { id: 'f-1', factor_type: 'totp', status: 'verified' };
  const B = makeBrowser(); const a = openTab(B, S).load(); await typeAndSubmit(a, fullName, 'pw-' + fullName);
  assert.equal(await a.run('secStepOk')(), false);
  const p = a.run('stepUpCode')(); const mc = a.doc.querySelector('#mfaCard'); assert.ok(await waitFor(() => mc.innerHTML.includes('id="ccForm"')));
  mc.querySelector('#ccCode').value = '123456'; await fire(mc.querySelector('#ccForm'), 'submit'); assert.equal(await p, true);
  assert.equal(await a.run('secStepOk')(), true); assert.ok(B.ls.getItem('nx_yt_rt'));
  const h = openTab(makeBrowser(), S).load(); h.ss.setItem('nex_mode', 'hub'); assert.equal(await h.run('stepUpCode')(), false);
});
T('an admin action the database wants a code for asks for the code in own mode and then retries', async () => {
  const S = serverWithUsers(); S.mfaRequired = false; const u = S.users[fullName]; u.factor = { id: 'f-1', factor_type: 'totp', status: 'verified' };
  const a = openTab(makeBrowser(), S).load(); await typeAndSubmit(a, fullName, 'pw-' + fullName);
  let n = 0; const call = async () => { n++; if (n === 1) throw new Error('Do your code or passkey first'); return 'done'; };
  const p = a.run('withStepUp')(call, 'try again'); const mc = a.doc.querySelector('#mfaCard'); assert.ok(await waitFor(() => mc.innerHTML.includes('id="ccForm"')));
  mc.querySelector('#ccCode').value = '123456'; await fire(mc.querySelector('#ccForm'), 'submit'); assert.equal(await p, 'done'); assert.equal(n, 2);
  const h = openTab(makeBrowser(), S).load(); h.ss.setItem('nex_mode', 'hub'); n = 0;
  await assert.rejects(h.run('withStepUp')(call, 'try again'), /Use your passkey or enter your 6-digit code when it asks, then try again/);
  assert.ok(!/Nexus/.test(await h.run('withStepUp')(call, 'try again').catch(e => e.message)), 'no sending people to Nexus for the code');
});

// ---------- the idle guard's Yatra adapter ----------
function idleTab(ssInit, lsInit) {
  const ls = makeStore(lsInit), Bus = makeBus(), wl = {}, events = [];
  const sandbox = {
    sessionStorage: makeStore(ssInit), localStorage: ls, BroadcastChannel: Bus, setTimeout, clearTimeout, setInterval, clearInterval, Date, Math, JSON, parseInt, console, Promise, Object, Array, String, Number,
    location: { pathname: '/nex.html' }, matchMedia: () => ({ matches: true }),
    document: Object.assign(mkEl('doc'), { readyState: 'complete', body: mkEl('body'), head: mkEl('head'), hidden: false, createElement: n => mkEl(n), activeElement: null })
  };
  sandbox.window = sandbox; sandbox.addEventListener = (t, f) => { (wl[t] = wl[t] || []).push(f); };
  sandbox.window.addEventListener = sandbox.addEventListener;
  vm.createContext(sandbox); vm.runInContext(read('idleguard.js'), sandbox, { filename: 'idleguard.js' });
  return { sandbox, ls, Bus, guard: sandbox.OscarIdle };
}
T('idleguard: an own Yatra tab ignores Nexus idle sign-out (stamp and message); a Nexus-launched tab obeys', async () => {
  const ssBase = { nex_sb_at: 'a.b.c', ngate_nex: '1' };
  const own = idleTab(Object.assign({ nex_mode: 'own' }, ssBase)); const hub = idleTab(Object.assign({ nex_mode: 'hub' }, ssBase));
  await sleep(30);
  assert.equal(own.guard.running(), true); assert.equal(hub.guard.running(), true);
  // Nexus's idle sign-out message on the shared channel
  new own.Bus('oscars-idle').postMessage({ t: 'idle-out' }); new hub.Bus('oscars-idle').postMessage({ t: 'idle-out' });
  await sleep(40);
  assert.notEqual(own.guard.phase(), 'expired', 'own session ignores the Nexus idle-out message');
  assert.equal(hub.guard.phase(), 'expired', 'a Nexus-launched tab still follows it');
});
T('idleguard: a Nexus sign-out stamp (oscars_idle_out) ends a Nexus-launched tab but not an own one', async () => {
  const mk = mode => idleTab({ nex_mode: mode, nex_sb_at: 'a.b.c' }); const own = mk('own'), hub = mk('hub'); await sleep(30);
  for (const t of [own, hub]) t.ls.setItem('oscars_idle_out', String(Date.now() + 5000));
  await sleep(1200);   // the guard re-reads the stamp on its next tick
  assert.equal(own.guard.phase(), 'ok'); assert.equal(hub.guard.phase(), 'expired');
});
T('idleguard: "Stay signed in" in an own session asks for the authenticator code; in a Nexus launch it does not', async () => {
  const nearEnd = { oscars_idle_last: String(Date.now() - (72 * 3600 * 1000 - 20000)) };   // 20 seconds before the 72 hour idle limit: the warning panel is up
  const mk = mode => { const t = idleTab({ nex_mode: mode, nex_sb_at: 'a.b.c' }, nearEnd); t.asked = null; t.sandbox.stepUpCode = async o => { t.asked = o; return true; }; return t; };
  const own = mk('own'), hub = mk('hub'); await sleep(60);
  assert.equal(own.guard.phase(), 'warn'); assert.equal(hub.guard.phase(), 'warn');
  const stay = t => t.sandbox.document.children.find(c => c.name === 'div' && c.id === 'ogPanel') || null;
  const panelOf = t => t.sandbox.document.body.children.find(c => c.attrs && c.attrs.role === 'alertdialog');
  await fire(panelOf(own).querySelector('.og-stay'), 'click', { detail: 1 }); await sleep(30);
  assert.ok(own.asked, 'own session asked for the code'); assert.equal(own.asked.high, true); assert.ok('cancel' in own.asked.abort);
  await fire(panelOf(hub).querySelector('.og-stay'), 'click', { detail: 1 }); await sleep(30);
  assert.equal(hub.asked, null, 'a Nexus launch leaves the check to the Nexus tab');
  assert.match(panelOf(own).attrs['aria-labelledby'] || 'x', /ogT/);
});
T('idleguard: 13 hours with no activity no longer ends a session (the limit is 72 hours); the warning comes 30 seconds before 72', async () => {
  const mk = ageMs => idleTab({ nex_mode: 'hub', nex_sb_at: 'a.b.c' }, { oscars_idle_last: String(Date.now() - ageMs) });
  const a = mk(13 * 3600 * 1000), b = mk(71 * 3600 * 1000), c = mk(73 * 3600 * 1000); await sleep(80);
  assert.equal(a.guard.phase(), 'ok', '13 hours idle is fine now');
  assert.equal(b.guard.phase(), 'ok', '71 hours idle is fine');
  assert.equal(c.guard.phase(), 'expired', 'past 72 hours the tab signs out at once');
});
T('sessionlimit: the 16-hour since-sign-in cap is off, so a session that is 20 hours old and still in use stays signed in', async () => {
  let out = 0; const ls = makeStore({ oscars_session_start: String(Date.now() - 20 * 3600 * 1000) });
  const sb = { localStorage: ls, me: { id: 'x' }, doLogout: () => { out++; }, showToast: () => {}, setTimeout, setInterval, clearInterval, Date, Math, parseInt, String, location: { reload() {} },
    document: { readyState: 'complete', hidden: false, addEventListener() {} } };
  sb.window = sb; vm.createContext(sb); vm.runInContext(read('sessionlimit.js'), sb, { filename: 'sessionlimit.js' });
  sb.sessionLimitCheck(); await sleep(1100);
  assert.equal(out, 0, 'no sign-out from the old cap'); assert.ok(sb.sessionLimitAge() > 19, 'the marker is still the real sign-in time');
});
T('every page loads the same idleguard.js version, and nex.html is bumped past the last release', async () => {
  const vs = ['index.html', 'nex.html', 'shiftops.html', 'formcraft.html', 'slip.html'].map(f => /idleguard\.js\?v=(\d+)/.exec(read(f))[1]); assert.equal(new Set(vs).size, 1); assert.ok(Number(vs[0]) >= 4);
  assert.ok(Number(/nex\.html\?v=(\d+)/.exec(read('index.html'))[1]) >= 268);
});

// ---------- passkey as the second step ----------
const isoAt = ms => new Date(Date.now() + ms).toISOString();
const claimsOf = t => JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString());
function pkUser(S, name, pkAgeMs, noPasskey) {   // verified authenticator app made an hour ago; one passkey (newer than the app unless pkAgeMs says otherwise)
  const u = S.users[name || fullName]; u.factor = { id: 'f-1', factor_type: 'totp', status: 'verified', created_at: isoAt(-3600000) };
  u.passkeys = noPasskey ? [] : [{ id: 'pk-' + u.uid, friendly_name: 'Laptop', created_at: isoAt(pkAgeMs == null ? -60000 : pkAgeMs) }]; return u;
}
// a stand-in for navigator.credentials.get: st.who = whose passkey is presented, st.mode = 'ok' | 'cancel' | 'hang' | 'other', st.json = the browser can write the credential as JSON itself
function pkStub(whoName) {
  const st = { calls: [], signals: [], mode: 'ok', who: whoName || fullName, json: false, parsed: 0 };
  const buf = s => Uint8Array.from(Buffer.from(s)).buffer;
  st.get = opts => {
    st.calls.push(opts); if (opts.signal) st.signals.push(opts.signal);
    if (st.mode === 'cancel') return Promise.reject(Object.assign(new Error('cancelled'), { name: 'NotAllowedError' }));
    if (st.mode === 'other') return Promise.reject(Object.assign(new Error('no'), { name: 'NotSupportedError' }));
    if (st.mode === 'hang') return new Promise((res, rej) => { opts.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' }))); });
    const id = Buffer.from(st.users[st.who].passkeys[0].id).toString('base64url');
    const c = { id, rawId: buf('raw'), type: 'public-key', authenticatorAttachment: 'platform', getClientExtensionResults: () => ({}), response: { authenticatorData: buf('ad'), clientDataJSON: buf('cd'), signature: buf('sg'), userHandle: buf('uh') } };
    if (st.json) c.toJSON = () => ({ id, rawId: id, type: 'public-key', authenticatorAttachment: 'platform', clientExtensionResults: {}, response: { authenticatorData: 'YWQ', clientDataJSON: 'Y2Q', signature: 'c2c', userHandle: 'dWg' } });
    return Promise.resolve(c);
  };
  st.parse = o => { st.parsed++; return Object.assign({}, o, { parsed: true, challenge: new ArrayBuffer(4) }); };
  return st;
}
const pkWorld = (o) => { o = o || {}; const S = serverWithUsers(); if (o.mfaRequired === false) S.mfaRequired = false; pkUser(S, fullName, o.pkAge, o.noPasskey); pkUser(S, 'Alex Example'); const st = pkStub(); st.users = S.users; return { S, st, B: makeBrowser() }; };
const pkTab = (w, o) => openTab(w.B, w.S, Object.assign({ pk: { get: w.st.get, parse: w.st.parsedMode ? w.st.parse : null } }, o)).load();
const onCard = (tab, id) => waitFor(() => tab.card.innerHTML.includes('id="' + id + '"'));
const pkOn = async (tab, id) => assert.ok(await onCard(tab, id || 'pkUse'), 'passkey card not shown: ' + tab.card.innerHTML.slice(0, 160));
const pkErrText = tab => tab.card.querySelector('#pkErr').textContent;
const sidOfTab = tab => claimsOf(tab.ss.getItem('nex_sb_at')).session_id;

T('passkey: after name and password the card has two buttons; the passkey passes with no code card; the passkey session replaces the password session', async () => {
  const w = pkWorld(), { S, st, B } = w; const tab = pkTab(w);
  const done = typeAndSubmit(tab, fullName, 'pw-' + fullName); await pkOn(tab);
  const html = tab.card.innerHTML; assert.ok(html.includes('Confirm it is you') && html.includes('Use my passkey') && html.includes('Use code instead')); assert.ok(!html.includes('ccForm'));
  const aSid = Object.keys(S.sessions)[0]; assert.equal(S.optionsCalls, 1, 'the challenge is fetched before the card is shown'); assert.equal(tab.ss.getItem('ngate_nex'), null, 'nothing is kept before the passkey passes');
  const p = tab.card.querySelector('#pkUse').onclick();
  assert.equal(st.calls.length, 1, 'the browser prompt opens straight from the tap, not after another request');
  assert.equal(tab.card.querySelector('#pkUse').textContent, 'Waiting for your passkey...');
  await p; await done;
  const pub = st.calls[0].publicKey; assert.equal(pub.userVerification, 'required'); assert.ok(pub.challenge.byteLength > 0); assert.ok(!('allowCredentials' in pub), 'an empty list is not sent');
  const oc = S.calls.find(c => c.path.endsWith('/options')), vc = S.calls.find(c => c.path.endsWith('/verify'));
  assert.equal(oc.hdr['X-Supabase-Api-Version'], '2024-01-01'); assert.ok(oc.hdr.apikey); assert.ok(!oc.hdr.Authorization, 'no sign-in token is sent with the options request');
  assert.ok(!vc.hdr.Authorization, 'none for the verify request either');
  const cr = vc.body.credential; assert.equal(cr.type, 'public-key'); assert.equal(cr.rawId, cr.id); assert.deepEqual(Object.keys(cr.response).sort(), ['authenticatorData', 'clientDataJSON', 'signature', 'userHandle']); assert.equal(cr.authenticatorAttachment, 'platform');
  for (const v of Object.values(cr.response)) assert.match(v, /^[A-Za-z0-9_-]+$/, 'every binary field is base64url');
  const bSid = S.passkeySids[0]; assert.equal(S.passkeySids.length, 1);
  assert.equal(tab.ss.getItem('ngate_nex'), '1'); assert.equal(sidOfTab(tab), bSid, 'Yatra holds the passkey session'); assert.equal(claimsOf(tab.ss.getItem('nex_sb_at')).amr[0].method, 'passkey');
  assert.equal(B.ls.getItem('nx_yt_rt'), S.sessions[bSid].rt, 'the stored refresh token is the passkey session\'s');
  assert.equal(S.sessions[aSid], undefined, 'the password session was ended'); assert.equal(S.calls.filter(c => c.path === '/auth/v1/logout?scope=local').length, 1);
  assert.ok(!tab.card.innerHTML.includes('ccForm')); assert.deepEqual(tab.events, ['nex-unlocked']);
  assert.equal(tab.run('passkeyNow')(), true); assert.equal(await tab.run('secStepOk')(), true);
  assert.ok(!S.calls.some(c => /factors\/.*\/(challenge|verify)$/.test(c.path)), 'no code was asked');
  assert.ok(await tab.run('refreshToken')(true)); assert.equal(claimsOf(tab.ss.getItem('nex_sb_at')).amr[0].method, 'passkey', 'a renewal keeps the passkey sign-in'); assert.equal(tab.run('passkeyNow')(), true);
  assert.ok(!JSON.stringify(tab.logged).includes(tab.ss.getItem('nex_sb_at')), 'nothing secret is logged');
});
T('passkey: a browser that writes the credential as JSON and parses the options itself is used as is (the user check is still raised)', async () => {
  const w = pkWorld(); w.st.json = true; w.st.parsedMode = true; const tab = pkTab(w);
  const done = typeAndSubmit(tab, fullName, 'pw-' + fullName); await pkOn(tab); await tab.card.querySelector('#pkUse').onclick(); await done;
  assert.equal(w.st.parsed, 1); assert.equal(w.st.calls[0].publicKey.parsed, true); assert.equal(w.st.calls[0].publicKey.userVerification, 'required');
  assert.deepEqual(w.S.calls.find(c => c.path.endsWith('/verify')).body.credential.response, { authenticatorData: 'YWQ', clientDataJSON: 'Y2Q', signature: 'c2c', userHandle: 'dWg' });
  assert.equal(tab.ss.getItem('ngate_nex'), '1');
});
T('passkey: the list may come wrapped in an object', async () => {
  const w = pkWorld(); w.S.passkeyShape = 'wrapped'; const tab = pkTab(w); typeAndSubmit(tab, fullName, 'pw-' + fullName); await pkOn(tab);
});
T('passkey: a passkey of a different person is dropped, that new sign-in is ended, and the person is told', async () => {
  const w = pkWorld(), { S, st } = w; st.who = 'Alex Example'; const tab = pkTab(w);
  const done = typeAndSubmit(tab, fullName, 'pw-' + fullName); await pkOn(tab); await tab.card.querySelector('#pkUse').onclick(); await done;
  assert.equal(formErr(tab), 'That passkey belongs to a different person. Sign in again.');
  assert.deepEqual(Object.keys(S.sessions), [], 'the other person\'s new session and the password session are both ended'); assert.deepEqual(allKeys(tab), []);
  assert.equal(S.calls.filter(c => c.path === '/auth/v1/logout?scope=local').length, 2);
});
T('passkey: cancelling the prompt returns to the card, is not a failed try, and the next tap works', async () => {
  const w = pkWorld(), { S, st } = w; st.mode = 'cancel'; const tab = pkTab(w);
  const done = typeAndSubmit(tab, fullName, 'pw-' + fullName); await pkOn(tab);
  await tab.card.querySelector('#pkUse').onclick();
  assert.equal(pkErrText(tab), 'No passkey was used. Try again, or use your code instead.'); assert.equal(tab.card.querySelector('#pkErr').hidden, false);
  assert.equal(tab.card.querySelector('#pkUse').disabled, false); assert.equal(tab.card.querySelector('#pkUse').textContent, 'Use my passkey'); assert.equal(tab.card.querySelector('#pkCode').disabled, false);
  assert.equal(S.pkVerifyCalls || 0, 0); assert.equal(S.verifyCalls || 0, 0); assert.equal(tab.ss.getItem('ngate_nex'), null);
  await tab.card.querySelector('#pkUse').onclick(); await tab.card.querySelector('#pkUse').onclick(); await sleep(10); assert.equal(st.calls.length, 3, 'any number of cancels is fine');
  st.mode = 'ok'; await waitFor(() => S.optionsCalls >= 4); const p = tab.card.querySelector('#pkUse').onclick(); assert.equal(st.calls.length, 4, 'a new challenge was ready, so the prompt opened in the tap'); await p; await done;
  assert.equal(tab.ss.getItem('ngate_nex'), '1');
});
T('passkey: a device that cannot use the passkey says so and the code is one tap away', async () => {
  const w = pkWorld(), { S, st } = w; st.mode = 'other'; const tab = pkTab(w);
  const done = typeAndSubmit(tab, fullName, 'pw-' + fullName); await pkOn(tab); await tab.card.querySelector('#pkUse').onclick();
  assert.equal(pkErrText(tab), 'This device could not use the passkey. Use your code instead.');
  await tab.card.querySelector('#pkCode').onclick(); await onCard(tab, 'ccForm'); await typeCode(tab, '123456'); await done; assert.equal(tab.ss.getItem('ngate_nex'), '1');
});
T('passkey: "Use code instead" opens the code card; the code passes on the password session, which is kept (no passkey session is made)', async () => {
  const w = pkWorld(), { S, st } = w; const tab = pkTab(w);
  const done = typeAndSubmit(tab, fullName, 'pw-' + fullName); await pkOn(tab); const aSid = Object.keys(S.sessions)[0];
  tab.card.querySelector('#pkCode').onclick(); await onCard(tab, 'ccForm'); assert.ok(tab.card.innerHTML.includes('Enter your code'));
  await typeCode(tab, '123456'); await done;
  assert.equal(sidOfTab(tab), aSid); assert.equal(claimsOf(tab.ss.getItem('nex_sb_at')).aal, 'aal2'); assert.equal(st.calls.length, 0); assert.equal(S.pkVerifyCalls || 0, 0); assert.equal(S.calls.filter(c => c.path === '/auth/v1/logout?scope=local').length, 0);
});
T('passkey: the card\'s cancel button signs out locally with the plain note', async () => {
  const w = pkWorld(), { S } = w; const tab = pkTab(w);
  const done = typeAndSubmit(tab, fullName, 'pw-' + fullName); await pkOn(tab); tab.card.querySelector('#pkNo').onclick(); await done;
  assert.equal(formErr(tab), 'You were signed out because the code was not entered. Sign in again to carry on.'); assert.deepEqual(allKeys(tab), []); assert.deepEqual(Object.keys(S.sessions), []);
});
T('passkey older than the authenticator app: the plain sentence and the code card, no passkey prompt', async () => {
  const w = pkWorld({ pkAge: -2 * 3600000 }), { S, st } = w; const tab = pkTab(w);
  const done = typeAndSubmit(tab, fullName, 'pw-' + fullName); await onCard(tab, 'ccForm');
  const html = tab.card.innerHTML; assert.ok(html.includes('Your passkey needs adding again. Use your code now, then add it again in Nexus &gt; Profile &gt; Passkeys.')); assert.ok(!html.includes('pkUse')); assert.ok(!html.includes('Faster next time'));
  assert.equal(S.optionsCalls || 0, 0); await typeCode(tab, '123456'); await done; assert.equal(tab.ss.getItem('ngate_nex'), '1'); assert.equal(st.calls.length, 0);
});
T('one old passkey among new ones means none counts (the database ignores every passkey session then)', async () => {
  const w = pkWorld(); w.S.users[fullName].passkeys.push({ id: 'pk-old', friendly_name: 'Old', created_at: isoAt(-5 * 3600000) }); const tab = pkTab(w);
  typeAndSubmit(tab, fullName, 'pw-' + fullName); await onCard(tab, 'ccForm'); assert.ok(tab.card.innerHTML.includes('needs adding again')); assert.ok(!tab.card.innerHTML.includes('pkUse'));
});
T('no passkey at all: the code card with the one hint line and no mention of an old passkey', async () => {
  const w = pkWorld({ noPasskey: true }); const tab = pkTab(w); typeAndSubmit(tab, fullName, 'pw-' + fullName); await onCard(tab, 'ccForm');
  const html = tab.card.innerHTML; assert.ok(html.includes('Faster next time: add a passkey in Nexus &gt; Profile &gt; Passkeys.')); assert.ok(!html.includes('needs adding again')); assert.ok(!html.includes('pkUse')); assert.equal(w.S.optionsCalls || 0, 0);
});
T('no passkey support in the browser: straight to the code card, no passkey request at all', async () => {
  const w = pkWorld(); const tab = openTab(w.B, w.S).load(); const done = typeAndSubmit(tab, fullName, 'pw-' + fullName); await onCard(tab, 'ccForm');
  assert.ok(!tab.card.innerHTML.includes('needs adding again')); assert.ok(!w.S.calls.some(c => c.path.startsWith('/auth/v1/passkeys'))); await typeCode(tab, '123456'); await done; assert.equal(tab.ss.getItem('ngate_nex'), '1');
});
T('passkey: a list or challenge the service cannot give means the code card, quietly', async () => {
  let w = pkWorld(); w.S.passkeysDown = true; let tab = pkTab(w); typeAndSubmit(tab, fullName, 'pw-' + fullName); await onCard(tab, 'ccForm'); assert.ok(!tab.card.innerHTML.includes('needs adding again'));
  w = pkWorld(); w.S.optionsOff = true; tab = pkTab(w); typeAndSubmit(tab, fullName, 'pw-' + fullName); await onCard(tab, 'ccForm'); assert.ok(!tab.card.innerHTML.includes('pkUse'));
});
T('passkey: the database not counting the passkey session shows the code card on that session; the code upgrades it', async () => {
  const w = pkWorld(), { S } = w; S.dbRefusesPasskey = true; const tab = pkTab(w);
  const done = typeAndSubmit(tab, fullName, 'pw-' + fullName); await pkOn(tab); const aSid = Object.keys(S.sessions)[0]; await tab.card.querySelector('#pkUse').onclick(); await onCard(tab, 'ccForm');
  assert.equal(tab.ss.getItem('ngate_nex'), null); await typeCode(tab, '123456'); await done;
  const bSid = S.passkeySids[0]; assert.equal(sidOfTab(tab), bSid); assert.equal(claimsOf(tab.ss.getItem('nex_sb_at')).aal, 'aal2'); assert.equal(S.sessions[aSid], undefined, 'the password session is ended'); assert.equal(await tab.run('secStepOk')(), true);
});
T('passkey: the database not counting it and the code being cancelled ends both sessions', async () => {
  const w = pkWorld(), { S } = w; S.dbRefusesPasskey = true; const tab = pkTab(w);
  const done = typeAndSubmit(tab, fullName, 'pw-' + fullName); await pkOn(tab); await tab.card.querySelector('#pkUse').onclick(); await onCard(tab, 'ccForm'); tab.card.querySelector('#ccNo').onclick(); await done;
  assert.deepEqual(Object.keys(S.sessions), []); assert.deepEqual(allKeys(tab), []); assert.match(formErr(tab), /signed out/);
});
T('passkey: an expired challenge is replaced and tried once more; a second expiry shows a plain message and the next tap works', async () => {
  let w = pkWorld(); w.S.expireTimes = 1; let tab = pkTab(w);
  let done = typeAndSubmit(tab, fullName, 'pw-' + fullName); await pkOn(tab); await tab.card.querySelector('#pkUse').onclick(); await done;
  assert.equal(w.st.calls.length, 2); assert.equal(w.S.pkVerifyCalls, 2); assert.equal(w.S.optionsCalls, 2); assert.equal(tab.ss.getItem('ngate_nex'), '1');
  w = pkWorld(); w.S.expireTimes = 2; tab = pkTab(w); done = typeAndSubmit(tab, fullName, 'pw-' + fullName); await pkOn(tab); await tab.card.querySelector('#pkUse').onclick();
  assert.equal(w.st.calls.length, 2, 'only one retry'); assert.equal(pkErrText(tab), 'That took too long. Press Use my passkey to try again.'); assert.equal(tab.ss.getItem('ngate_nex'), null);
  await waitFor(() => w.S.optionsCalls >= 3); await tab.card.querySelector('#pkUse').onclick(); await done; assert.equal(tab.ss.getItem('ngate_nex'), '1');
});
T('passkey: a rate limit (on the challenge or on the check) and a network error are plain words on the card, never a toast', async () => {
  let w = pkWorld(); w.S.optionsRate = true; let tab = pkTab(w); let done = typeAndSubmit(tab, fullName, 'pw-' + fullName); await pkOn(tab);
  assert.equal(pkErrText(tab), 'Too many attempts. Wait a few minutes and try again.'); w.S.optionsRate = false; await tab.card.querySelector('#pkUse').onclick(); await done; assert.equal(tab.ss.getItem('ngate_nex'), '1');
  w = pkWorld(); w.S.verifyRate = true; tab = pkTab(w); done = typeAndSubmit(tab, fullName, 'pw-' + fullName); await pkOn(tab); await tab.card.querySelector('#pkUse').onclick();
  assert.equal(pkErrText(tab), 'Too many attempts. Wait a few minutes and try again.'); assert.equal(tab.card.querySelector('#pkUse').disabled, false);
  w.S.verifyRate = false; w.S.verifyNet = true; await waitFor(() => w.S.optionsCalls >= 2); await tab.card.querySelector('#pkUse').onclick(); assert.equal(pkErrText(tab), "Couldn't reach the sign-in service. Try again.");
  const src = read('pipeline/pl-security.js'), blk = src.slice(src.indexOf('function pkStep'), src.indexOf('/* Ask for the second step'));
  assert.ok(!/toast\(/.test(blk) && !/showError\(/.test(blk) && !/console\./.test(blk), 'the passkey card never uses a toast and logs nothing');
});
T('passkey: the stored sign-in on a new tab (resume) offers the passkey and swaps to the passkey session', async () => {
  const w = pkWorld({ mfaRequired: false }), { S } = w; const t1 = pkTab(w); await typeAndSubmit(t1, fullName, 'pw-' + fullName); const aSid = sidOfTab(t1); S.mfaRequired = true;
  const t2 = pkTab(w); const done = t2.run('siStart')(''); await pkOn(t2); await t2.card.querySelector('#pkUse').onclick(); await done;
  assert.deepEqual(t2.events, ['nex-unlocked']); const bSid = S.passkeySids[0]; assert.equal(sidOfTab(t2), bSid); assert.equal(w.B.ls.getItem('nx_yt_rt'), S.sessions[bSid].rt); assert.ok(await waitFor(() => !S.sessions[aSid]), 'the old session was ended');
});
T('passkey: opening Yatra with the switch on (mfaGate) offers the passkey and resolves once it passes', async () => {
  const w = pkWorld(), { S } = w; const u = S.users[fullName]; const tab = pkTab(w); const sid = 'sid-g'; S.sessions[sid] = { uid: u.uid, aal: 'aal1', user: u };
  tab.ss.setItem('nex_mode', 'own'); tab.ss.setItem('nex_sb_at', jwt({ sub: u.uid, session_id: sid, aal: 'aal1', exp: Math.floor(Date.now() / 1000) + 3000 }));
  const p = tab.run('mfaGate')(); const mc = tab.doc.querySelector('#mfaCard'); assert.ok(await waitFor(() => mc.innerHTML.includes('id="pkUse"')));
  assert.ok(mc.innerHTML.includes('open Yatra')); mc.querySelector('#pkUse').onclick(); assert.equal(await p, true);
  assert.equal(tab.doc.querySelector('#mfa').hidden, true); assert.equal(sidOfTab(tab), S.passkeySids[0]); assert.equal(await tab.run('secStepOk')(), true);
});
T('Stay signed in with a passkey: the card shows, a passkey passes, the session is swapped, the old one ended', async () => {
  const w = pkWorld({ mfaRequired: false }), { S } = w; const tab = pkTab(w); await typeAndSubmit(tab, fullName, 'pw-' + fullName); const aSid = sidOfTab(tab);
  const abort = {}; const p = tab.run('stepUpCode')({ abort, high: true, text: 'Enter the 6-digit code from your authenticator app to stay signed in.' });
  const mc = tab.doc.querySelector('#mfaCard'); assert.ok(await waitFor(() => mc.innerHTML.includes('id="pkUse"'))); assert.ok(mc.innerHTML.includes('stay signed in') && mc.innerHTML.includes('Use code instead')); assert.equal(typeof abort.cancel, 'function');
  mc.querySelector('#pkUse').onclick(); assert.equal(await p, true);
  const bSid = S.passkeySids[0]; assert.equal(sidOfTab(tab), bSid); assert.equal(w.B.ls.getItem('nx_yt_rt'), S.sessions[bSid].rt); assert.ok(await waitFor(() => !S.sessions[aSid]), 'the old session was ended'); assert.equal(tab.doc.querySelector('#mfa').hidden, true);
});
T('Stay signed in: "Use code instead" gives the code card on the same session', async () => {
  const w = pkWorld({ mfaRequired: false }), { S } = w; const tab = pkTab(w); await typeAndSubmit(tab, fullName, 'pw-' + fullName); const aSid = sidOfTab(tab);
  const p = tab.run('stepUpCode')({ abort: {}, high: true }); const mc = tab.doc.querySelector('#mfaCard'); assert.ok(await waitFor(() => mc.innerHTML.includes('id="pkCode"')));
  mc.querySelector('#pkCode').onclick(); assert.ok(await waitFor(() => mc.innerHTML.includes('id="ccForm"'))); mc.querySelector('#ccCode').value = '123456'; await fire(mc.querySelector('#ccForm'), 'submit'); assert.equal(await p, true); assert.equal(sidOfTab(tab), aSid);
});
T('Stay signed in: closing the card from outside stops an open passkey prompt', async () => {
  const w = pkWorld({ mfaRequired: false }), { S, st } = w; const tab = pkTab(w); await typeAndSubmit(tab, fullName, 'pw-' + fullName); const aSid = sidOfTab(tab);
  const abort = {}; const p = tab.run('stepUpCode')({ abort, high: true }); const mc = tab.doc.querySelector('#mfaCard'); assert.ok(await waitFor(() => mc.innerHTML.includes('id="pkUse"')));
  st.mode = 'hang'; mc.querySelector('#pkUse').onclick(); assert.equal(st.calls.length, 1); abort.cancel(); assert.equal(await p, false);
  assert.equal(st.signals[0].aborted, true, 'the prompt was aborted'); assert.equal(tab.doc.querySelector('#mfa').hidden, true); assert.equal(sidOfTab(tab), aSid, 'nothing was swapped'); assert.equal(S.pkVerifyCalls || 0, 0);
});
T('Stay signed in: a passkey of another person is refused and the session stays as it was', async () => {
  const w = pkWorld({ mfaRequired: false }), { S, st } = w; st.who = 'Alex Example'; const tab = pkTab(w); await typeAndSubmit(tab, fullName, 'pw-' + fullName); const aSid = sidOfTab(tab);
  const p = tab.run('stepUpCode')({ abort: {}, high: true }); const mc = tab.doc.querySelector('#mfaCard'); assert.ok(await waitFor(() => mc.innerHTML.includes('id="pkUse"'))); mc.querySelector('#pkUse').onclick();
  assert.ok(await waitFor(() => mc.innerHTML.includes('different person'))); mc.querySelector('#ccBack').onclick(); assert.equal(await p, false); assert.equal(sidOfTab(tab), aSid); assert.ok(S.sessions[aSid]); assert.equal(S.passkeySids.every(s => !S.sessions[s]), true, 'the other person\'s session is ended');
});
T('two tabs and the swap: a renewal in the other tab at the same moment cannot overwrite the new passkey session', async () => {
  const w = pkWorld({ mfaRequired: false }), { S } = w; S.ttl = 300;   // short tokens so the renewal really happens
  const a = pkTab(w); await typeAndSubmit(a, fullName, 'pw-' + fullName); S.ttl = 3600; const aSid = sidOfTab(a);
  const c = pkTab(w, { ss: Object.fromEntries(a.ss.keys().map(k => [k, a.ss.getItem(k)])) });
  const p = a.run('stepUpCode')({ abort: {}, high: true }); const mc = a.doc.querySelector('#mfaCard'); assert.ok(await waitFor(() => mc.innerHTML.includes('id="pkUse"')));
  const click = mc.querySelector('#pkUse').onclick(); const [ok] = await Promise.all([p, c.run('refreshToken')(true), click]); assert.equal(ok, true); await sleep(120);
  const bSid = S.passkeySids[0]; assert.equal(S.refreshCalls >= 1, true);
  assert.equal(S.sessions[aSid], undefined, 'the password session is gone'); assert.equal(S.sessions[bSid].rt, w.B.ls.getItem('nx_yt_rt'), 'the stored refresh token is the passkey session\'s latest');
  assert.equal(sidOfTab(a), bSid); assert.equal(sidOfTab(c), bSid, 'both tabs hold the passkey session'); assert.equal(a.run('locked'), false); assert.equal(c.run('locked'), false);
  assert.equal(await c.run('refreshToken')(true), true, 'the other tab can still renew'); assert.equal(c.run('locked'), false);
});
T('a late renewal of an older session of the same person is ignored by a tab that holds a newer one; a swap message is taken', async () => {
  const S = serverWithUsers(); S.mfaRequired = false; const B = makeBrowser(); const a = openTab(B, S).load(); await typeAndSubmit(a, fullName, 'pw-' + fullName);
  const u = S.users[fullName], now = Math.floor(Date.now() / 1000), mine = a.ss.getItem('nex_sb_at');
  const old = jwt({ sub: u.uid, session_id: 'an-older-session', aal: 'aal1', exp: now + 3000 }), fresh = jwt({ sub: u.uid, session_id: 'a-newer-session', aal: 'aal1', exp: now + 3000 });
  const other = new B.Bus('nx-yatra'); other.postMessage({ t: 'tok', at: old }); await sleep(30);
  assert.equal(a.ss.getItem('nex_sb_at'), mine, 'a plain renewal message from a different session is ignored');
  other.postMessage({ t: 'tok', at: fresh, swap: true }); await sleep(30);
  assert.equal(a.ss.getItem('nex_sb_at'), fresh, 'a swap message is taken'); assert.equal(a.run('locked'), false);
});
T('admin actions that need a real code (aal2) skip the passkey card; a passkey that finishes after the card closed is ended; swap failures sign out when opening Yatra', async () => {
  const src = read('pipeline/pl-security.js');
  assert.ok(/if \(!pkCan\(\) \|\| o\.codeOnly\) return codeStep/.test(src), 'codeOnly goes straight to the code card');
  assert.ok(/'turn it on again' : 'turn it off again', true\)/.test(src), 'the require-two-step switch asks for the code only');
  assert.ok(/pkEnd\(v\.j\.access_token\)/.test(src) && /if \(done\) \{ pkEnd\(b\.access_token\)/.test(src), 'a passkey session made after the card closed is ended');
  assert.ok(/o\.must && !locked && typeof siSignOut === 'function'\) await siSignOut\(\); \}   \/\* never a different person/.test(src), 'a failed swap while opening Yatra signs out');
});
T('the passkey card and its words: plain, no Nexus-only wording, and the Nexus notes say passkeys now work in Yatra', async () => {
  const idx = read('index.html'), prof = read('nexus-profile.js');
  assert.ok(!/will come back for Yatra later|not used to sign in at the moment/.test(idx)); assert.ok(!/used for Yatra later|ready when Yatra uses/.test(prof)); assert.ok(/shared computer/.test(idx));
  assert.ok(!/no passkeys on this page/i.test(read('pipeline/pl-signin.js')));
});

// ---------- Nexus stays signed in after the 6-digit code ----------
const hubOf = B => JSON.parse(B.ls.getItem('oscars_auth') || 'null'), sidOf = at => JSON.parse(Buffer.from(at.split('.')[1], 'base64url').toString()).session_id;
function withNexus(who, o) {   // a browser where `who` is signed in to Nexus, and a server that knows it
  const S = serverWithUsers(), B = makeBrowser(), u = S.users[who || fullName]; S.users[fullName].factor = { id: 'f-1', factor_type: 'totp', status: 'verified' };
  S.sessions['nexus-1'] = { uid: u.uid, aal: 'aal1', user: u, rt: 'hub-rt' }; B.ls.setItem('oscars_auth', JSON.stringify(Object.assign({ access_token: jwt({ sub: u.uid, session_id: 'nexus-1', aal: 'aal1', exp: Math.floor(Date.now() / 1000) + 900 }), refresh_token: 'hub-rt', user: { id: u.uid } }, o)));
  return { S, B, u, tab: openTab(B, S).load() };
}
const pwCalls = S => S.calls.filter(c => c.path.includes('grant_type=password')).length;
T('Nexus after a code: the ended Nexus sign-in is replaced by a working one of the same person, and Yatra keeps its own', async () => {
  const w = withNexus(), { done } = await signInToCode(w.S, w.tab); await typeCode(w.tab, '123456'); await done;
  const h = hubOf(w.B), sid = sidOf(h.access_token); assert.equal(w.S.sessions['nexus-1'], undefined, 'the login service ended the old one'); assert.notEqual(sid, 'nexus-1'); assert.ok(w.S.sessions[sid], 'the new one is alive'); assert.equal(w.S.sessions[sid].uid, w.u.uid); assert.equal(w.S.sessions[sid].aal, 'aal1', 'Nexus never gets the code-verified sign-in'); assert.equal(w.S.sessions[sid].rt, h.refresh_token); assert.ok(h.expires_at > Date.now() / 1000); assert.equal(h.user.id, w.u.uid);
  assert.equal(w.tab.ss.getItem('ngate_nex'), '1'); assert.notEqual(sidOf(w.tab.ss.getItem('nex_sb_at')), sid); assert.notEqual(w.B.ls.getItem('nx_yt_rt'), h.refresh_token); assert.equal(pwCalls(w.S), 2);
  assert.ok(!allKeys(w.tab).some(k => String(w.B.ls.getItem(k) || w.tab.ss.getItem(k)).includes('pw-' + fullName)), 'the password is not stored'); });
T('Nexus after a code: it renewed its sign-in while the code was being typed: still put back', async () => {
  const w = withNexus(), { done } = await signInToCode(w.S, w.tab); const h0 = hubOf(w.B); w.S.sessions['nexus-1'].rt = 'hub-rt-2'; w.B.ls.setItem('oscars_auth', JSON.stringify(Object.assign(h0, { refresh_token: 'hub-rt-2' })));
  await typeCode(w.tab, '123456'); await done; assert.ok(w.S.sessions[sidOf(hubOf(w.B).access_token)]); });
T('Nexus after a code: nothing is made when Nexus is not signed in here, is someone else, is halfway through signing in, or the saved copy is damaged', async () => {
  for (const [who, prep, want] of [[fullName, B => B.ls.removeItem('oscars_auth'), null], ['Alex Example', () => {}, 'hub-rt'], [fullName, B => B.ls.setItem('nx_pk_due', '1'), 'hub-rt'], [fullName, B => B.ls.setItem('oscars_auth', '{bad'), '{bad']]) {
    const w = withNexus(who); prep(w.B); const { done } = await signInToCode(w.S, w.tab); await typeCode(w.tab, '123456'); await done; const raw = w.B.ls.getItem('oscars_auth');
    assert.equal(pwCalls(w.S), 1); if (want === null) assert.equal(raw, null); else assert.ok(raw.includes(want)); assert.equal(w.tab.ss.getItem('ngate_nex'), '1'); } });
T('Nexus after a code: Nexus signed out meanwhile: it is not brought back, and the spare sign-in is ended', async () => {
  const w = withNexus(), { done } = await signInToCode(w.S, w.tab), f = w.S.fetch; w.S.fetch = async (u, i) => { const r = await f(u, i); if (u.includes('grant_type=password')) w.B.ls.removeItem('oscars_auth'); return r; };
  await typeCode(w.tab, '123456'); await done; assert.equal(w.B.ls.getItem('oscars_auth'), null); assert.equal(Object.values(w.S.sessions).filter(s => s.aal === 'aal1').length, 0); assert.equal(w.tab.ss.getItem('ngate_nex'), '1'); });
T('Nexus after a code: a failed or refused second password never stops Yatra; a wrong code or Cancel makes nothing', async () => {
  for (const k of ['rate', 'tokenDown']) { const w = withNexus(), { done } = await signInToCode(w.S, w.tab); w.S[k] = true; await typeCode(w.tab, '123456'); await done; assert.equal(w.tab.ss.getItem('ngate_nex'), '1', k); assert.equal(hubOf(w.B).refresh_token, 'hub-rt'); }
  const w = withNexus(); await signInToCode(w.S, w.tab); await typeCode(w.tab, '000000'); assert.equal(pwCalls(w.S), 1); assert.equal(hubOf(w.B).refresh_token, 'hub-rt'); });

// ---------- the database checks the code itself: nobody is signed out ----------
const lsv = c => /factors\/[^/]+\/(challenge|verify)$/.test(c.path);
T('own check: the right code opens Yatra on the same session, and Nexus stays signed in on every device', async () => {
  const w = withNexus(); w.S.own = true; w.S.sessions.phone = { uid: w.u.uid, aal: 'aal1', user: w.u, rt: 'phone-rt' }; const { done } = await signInToCode(w.S, w.tab); assert.equal(w.tab.ss.getItem('ngate_nex'), null); await typeCode(w.tab, '123456'); await done;
  assert.equal(w.tab.ss.getItem('ngate_nex'), '1'); assert.equal(await w.tab.run('secStepOk')(), true); assert.ok(w.S.sessions.phone && w.S.sessions['nexus-1'], 'both Nexus sign-ins live on'); assert.equal(hubOf(w.B).refresh_token, 'hub-rt'); assert.equal(pwCalls(w.S), 1); assert.ok(!w.S.calls.some(lsv));
  const sid = sidOf(w.tab.ss.getItem('nex_sb_at')); assert.equal(w.S.sessions[sid].rt, w.B.ls.getItem('nx_yt_rt'), 'the kept refresh token works'); });
T('own check: wrong, used and too many codes are plain words, keep the card and never go to the login service; five wrong codes lock the card', async () => {
  const w = withNexus(); w.S.own = true; const { done } = await signInToCode(w.S, w.tab), err = () => w.tab.card.querySelector('#ccErr').textContent;
  await typeCode(w.tab, '000000'); assert.match(err(), /did not match/); w.S.ownWhy = 'used'; await typeCode(w.tab, '123456'); assert.match(err(), /already used/); w.S.ownWhy = 'rate'; await typeCode(w.tab, '123456'); assert.match(err(), /Wait 10 minutes/); w.S.ownWhy = '';
  for (let i = 0; i < 4; i++) await typeCode(w.tab, '000000'); assert.match(err(), /Too many wrong codes\. Sign in again/); assert.ok(!w.S.calls.some(lsv)); assert.equal(w.tab.ss.getItem('ngate_nex'), null); w.tab.card.querySelector('#ccNo').onclick(); await done; });
T('own check: when the database cannot check it, the login service is used as before; first set-up always is', async () => {
  const w = withNexus(); w.S.own = true; w.S.ownWhy = 'none'; let r = await signInToCode(w.S, w.tab); await typeCode(w.tab, '123456'); await r.done; assert.ok(w.S.calls.some(lsv)); assert.equal(w.tab.ss.getItem('ngate_nex'), '1');
  const S = serverWithUsers(); S.own = true; const tab = openTab(makeBrowser(), S).load(); r = await signInToCode(S, tab); await typeCode(tab, '123456'); await r.done; assert.equal(S.ownCalls, undefined); assert.equal(tab.ss.getItem('ngate_nex'), '1'); });
T('own check: carrying on a visit, and "Stay signed in", keep the tokens they have', async () => {
  const w = withNexus(); w.S.own = true; const { done } = await signInToCode(w.S, w.tab); await typeCode(w.tab, '123456'); await done; const at = w.tab.ss.getItem('nex_sb_at'), rt = w.B.ls.getItem('nx_yt_rt');
  const p = w.tab.run('stepUpCode')({ high: true }), mc = w.tab.doc.querySelector('#mfaCard'); assert.ok(await waitFor(() => mc.innerHTML.includes('id="ccForm"'))); mc.querySelector('#ccCode').value = '123456'; await fire(mc.querySelector('#ccForm'), 'submit'); assert.equal(await p, true);
  assert.equal(w.tab.ss.getItem('nex_sb_at'), at); assert.equal(w.B.ls.getItem('nx_yt_rt'), rt);
  const sid = sidOf(at); w.S.sessions[sid].own = false; const t2 = openTab(w.B, w.S).load(); t2.run('siStart')(''); assert.ok(await waitFor(() => t2.card.innerHTML.includes('id="ccForm"')), 'a visit whose code ran out is asked again'); await typeCode(t2, '123456'); assert.ok(await waitFor(() => t2.ss.getItem('ngate_nex') === '1')); assert.equal(w.S.sessions[sid].rt, w.B.ls.getItem('nx_yt_rt')); });

let failed = 0;
for (const [name, fn] of tests) {
  try { await fn(); console.log('ok   ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + String(e && e.stack || e).split('\n').slice(0, 9).join('\n     ')); }
}
console.log(failed ? `test-yatra-signin: ${failed} of ${tests.length} failed` : `test-yatra-signin: all ${tests.length} tests passed`);
process.exit(failed ? 1 : 0);
