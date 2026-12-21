// Tests for oldsession.js: a sign-in saved on the old Seoul database is dropped (Sydney refuses it, and the apps then act
// offline), a Sydney sign-in and anything unreadable are kept, and all five app pages load it before idleguard.js.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const src = fs.readFileSync('oldsession.js', 'utf8');
let n = 0; const T = (name, f) => { f(); n++; console.log('ok  ' + name); };
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const tok = ref => 'eyJhbGciOiJIUzI1NiJ9.' + b64({ iss: `https://${ref}.supabase.co/auth/v1`, sub: 'u1', role: 'authenticated' }) + '.sig';
const SEOUL = tok('jcfgldqrdbfkgbixszds'), SYD = tok('kokvtrlhdbxwtbcppzuo');
function store(init) { const m = Object.assign({}, init); return { m, getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; } }; }
function run(local, session) {
  const L = store(local), S = store(session);
  const ctx = { localStorage: L, sessionStorage: S, atob: s => Buffer.from(s, 'base64').toString('binary'), JSON, String, window: {} };
  vm.createContext(ctx); vm.runInContext(src, ctx);
  return { L: L.m, S: S.m, w: ctx.window };
}

T('a Seoul Nexus session is removed and the sign-in page is told why', () => {
  const r = run({ oscars_auth: JSON.stringify({ access_token: SEOUL, refresh_token: 'r' }), clock_supabase_queue: '[{"x":1}]' }, {});
  assert.equal(r.L.oscars_auth, undefined);
  assert.equal(r.S.nx_session_ended, 'moved');
  assert.equal(r.L.clock_supabase_queue, '[{"x":1}]', 'queued clock-ins are kept');
  assert.equal(r.w.OscarOldSession.dropped, true);
});
T('a Sydney Nexus session is kept', () => {
  const r = run({ oscars_auth: JSON.stringify({ access_token: SYD }) }, {});
  assert.ok(r.L.oscars_auth); assert.equal(r.S.nx_session_ended, undefined);
});
T('Yatra, Oprs EMS and slip tokens from Seoul are removed, with Yatra\'s own refresh token', () => {
  const r = run({ nx_yt_rt: 'rt', nx_yt_t0: '1' }, { nex_sb_at: SEOUL, nex_sb_rt: 'x', so_sb_at: SEOUL, slip_sb_at: SEOUL, nex_user: 'A' });
  for (const k of ['nex_sb_at', 'nex_sb_rt', 'so_sb_at', 'slip_sb_at']) assert.equal(r.S[k], undefined, k);
  assert.equal(r.L.nx_yt_rt, undefined); assert.equal(r.L.nx_yt_t0, undefined);
  assert.equal(r.S.nex_user, 'A');
});
T('Sydney app tokens, unreadable values and empty storage are left alone', () => {
  const r = run({ oscars_auth: 'not json', nx_yt_rt: 'rt' }, { nex_sb_at: SYD, so_sb_at: 'garbage' });
  assert.equal(r.L.oscars_auth, 'not json'); assert.equal(r.L.nx_yt_rt, 'rt'); assert.equal(r.S.nex_sb_at, SYD); assert.equal(r.S.so_sb_at, 'garbage');
  assert.equal(run({}, {}).w.OscarOldSession.dropped, false);
});
T('every app page loads oldsession.js right before idleguard.js', () => {
  for (const f of ['index.html', 'nex.html', 'shiftops.html', 'formcraft.html', 'slip.html']) {
    assert.match(fs.readFileSync(f, 'utf8'), /<script src="oldsession\.js\?v=1"><\/script>\s*<script src="idleguard\.js\?v=/, f);
  }
  assert.match(fs.readFileSync('nexus-ui.js', 'utf8'), /endedWhy==='moved'/);
  assert.match(fs.readFileSync('index.html', 'utf8'), /nexus-ui\.js\?v=24/);
});
console.log('test-oldsession: all ' + n + ' tests passed');
