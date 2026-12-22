// Tests for appsession.js: FormCraft renews the saved Nexus sign-in when no Nexus tab answers, and never for the wrong person,
// after Sign Out, or after 72 idle hours. Every network call is a stub.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const src = fs.readFileSync('appsession.js', 'utf8'), fc = fs.readFileSync('formcraft.html', 'utf8');
let n = 0; const T = async (name, f) => { await f(); n++; console.log('ok  ' + name); };
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const tok = (sub, mins, k = '', session_id = 's-' + sub) => 'h.' + b64({ sub, k, session_id, exp: Math.floor(Date.now() / 1000) + mins * 60 }) + '.s';
const sess = (sub, mins, rt = 'r1') => ({ access_token: tok(sub, mins, rt), refresh_token: rt, token_type: 'bearer', user: { id: sub } });
const reply = (status, j) => async () => ({ ok: status < 300, status, json: async () => j });
function make({ saved, stale = false, guard = true, fetch }) {
  const m = saved ? { oscars_auth: JSON.stringify(saved) } : {}; let sent = 0;
  const w = { NEXUS_SB: 'https://x.test', NEXUS_KEY: 'k' }; if (guard) w.OscarIdle = { staleOnLoad: () => stale };
  const ctx = { window: w, OscarIdle: w.OscarIdle, navigator: {}, JSON, Date, Promise, String, setTimeout, clearTimeout, AbortController, atob: s => Buffer.from(s, 'base64').toString('binary'),
    localStorage: { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = v; } }, fetch: (...a) => { sent++; return fetch(m, ...a); } };
  vm.createContext(ctx); vm.runInContext(src, ctx);
  return { m, renew: t => w.AppSession.tryRenew(t), sent: () => sent, same: w.AppSession.samePerson };
}
const old = tok('a', -1);

await T('no Nexus tab: the saved sign-in is renewed and written back for Nexus', async () => {
  const s = make({ saved: sess('a', -1), fetch: reply(200, sess('a', 60, 'r2')) }), r = await s.renew(old);
  assert.ok(r.at); const v = JSON.parse(s.m.oscars_auth); assert.equal(v.refresh_token, 'r2'); assert.ok(v.expires_at > Date.now() / 1000); assert.equal(v.user.id, 'a');
});
await T('a fresh saved token is used without calling the server', async () => {
  const s = make({ saved: sess('a', 50), fetch: reply(500, {}) }), r = await s.renew(old); assert.ok(r.at); assert.equal(s.sent(), 0);
});
await T('someone else signed in: never used', async () => {
  const s = make({ saved: sess('b', 50), fetch: reply(200, sess('b', 60)) }); assert.ok((await s.renew(old)).ended); assert.equal(s.sent(), 0);
});
await T('a new sign-in of the same person (code step maybe not finished) is not picked up', async () => {
  const v = sess('a', 50); v.access_token = tok('a', 50, '', 'other'); const s = make({ saved: v, fetch: reply(200, sess('a', 60)) }); assert.ok((await s.renew(old)).ended); assert.equal(s.sent(), 0);
});
await T('signed out, 72 idle hours, or no idle guard: no renewal', async () => {
  for (const o of [{}, { saved: sess('a', 50), stale: true }, { saved: sess('a', 50), guard: false }]) { const s = make({ ...o, fetch: reply(200, sess('a', 60)) }); assert.ok((await s.renew(old)).ended); assert.equal(s.sent(), 0); }
});
await T('Sign Out while waiting is not undone', async () => {
  const s = make({ saved: sess('a', -1), fetch: async m => { delete m.oscars_auth; return { ok: true, status: 200, json: async () => sess('a', 60, 'r2') }; } });
  assert.ok((await s.renew(old)).ended); assert.equal(s.m.oscars_auth, undefined);
});
await T('another tab renewed first: its sign-in is kept and used', async () => {
  const s = make({ saved: sess('a', -1), fetch: async m => { m.oscars_auth = JSON.stringify(sess('a', 60, 'r9')); return { ok: true, status: 200, json: async () => sess('a', 60, 'r2') }; } });
  assert.ok((await s.renew(old)).at); assert.equal(JSON.parse(s.m.oscars_auth).refresh_token, 'r9');
});
await T('refused: locks, keeps the saved copy, and is not sent twice', async () => {
  const s = make({ saved: sess('a', -1), fetch: reply(400, {}) }); assert.ok((await s.renew(old)).ended); assert.ok((await s.renew(old)).ended); assert.equal(s.sent(), 1); assert.ok(s.m.oscars_auth);
});
await T('no internet or a server problem: try again', async () => {
  assert.ok((await make({ saved: sess('a', -1), fetch: async () => { throw new Error('x'); } }).renew(old)).retry);
  assert.ok((await make({ saved: sess('a', -1), fetch: reply(503, {}) }).renew(old)).retry);
});
await T('FormCraft loads it after the idle guard and checks the person', async () => {
  assert.ok(fc.indexOf('appsession.js?v=') > fc.indexOf('idleguard.js?v=')); assert.match(fc, /AppSession\.samePerson\(c,t\)/);
  const s = make({ fetch: null }); assert.ok(s.same(tok('a', 1), tok('a', 9))); assert.ok(!s.same(tok('a', 1), tok('b', 1))); assert.ok(!s.same('', ''));
});
console.log(n + ' checks passed');
