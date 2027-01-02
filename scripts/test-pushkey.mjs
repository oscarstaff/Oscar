// Tests for the push key change (nexus-notices.js): the app uses the new Sydney VAPID key, a device
// whose subscription was made with the old key counts as "not subscribed", and on start-up it is
// renewed quietly (notifications already allowed) or dropped (so Enable and the popup offer push again).
// The push code is lifted out of the real file and run against fake browser objects. No network.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const NEW = 'BLB7wHe5bygUkJr6S1JQUeWp97_rCtuVWF9IYQipL0Oq2lYjcxs36mZQ8DBVBSzu___z1TRqDQvO3VeEkfFizY0';
const OLD = 'BM7i-tJCr4RLEfKLJmtdAfVvw0XQT0lsCgdlz6MXPZX9KNfmmpQUGAV0DLSD-fOo0vb-WYoy7BQjDq0qNwKJpkI';
const src = fs.readFileSync('nexus-notices.js', 'utf8');
const a = src.indexOf('/* Sydney\'s push key'), b = src.indexOf('async function unsubscribeFromPush(){');
const c = src.indexOf('async function captureMyPushEndpoint(){'), d = src.indexOf('function startNotifSyncWhenReady(){');
assert.ok(a >= 0 && b > a && c > b && d > c, 'push code not found');
const code = src.slice(a, b) + '\n' + src.slice(c, d);
let n = 0; const T = async (name, f) => { await f(); n++; console.log('ok  ' + name); };

const b64 = k => Uint8Array.from(Buffer.from(k.replace(/-/g, '+').replace(/_/g, '/'), 'base64'));
function fakeSub(key, endpoint, withOptions = true) {
  const s = { endpoint, unsubscribed: false,
    toJSON: () => ({ keys: { p256dh: 'P', auth: 'A' } }),
    unsubscribe: async () => { s.unsubscribed = true; return true; } };
  if (withOptions) s.options = { applicationServerKey: b64(key).buffer };
  return s;
}
function boot({ sub = null, perm = 'granted', store = {}, subscribeFails = false } = {}) {
  const calls = { fetch: [], post: [], subscribe: [] };
  let current = sub;
  const reg = { pushManager: {
    getSubscription: async () => current,
    subscribe: async (o) => { calls.subscribe.push(o); if (subscribeFails) throw new Error('no'); current = fakeSub(NEW, 'https://push/new'); return current; } } };
  const ls = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
  const ctx = {
    console: { log() {}, warn() {} }, Uint8Array, atob: s => Buffer.from(s, 'base64').toString('binary'), Promise,
    localStorage: ls, window: {}, me: 'Test Person', SB: 'https://sb', KEY: 'ANON',
    Notification: { permission: perm, requestPermission: async () => perm },
    PushManager: function () {},
    navigator: { userAgent: 'test', serviceWorker: { getRegistration: async () => reg, ready: Promise.resolve(reg), register: async () => reg } },
    fetch: async (u, o) => { calls.fetch.push([u, o]); return { ok: true }; },
    sbPost: async (t, body) => { calls.post.push([t, body]); return { ok: true }; },
    showToast() {},
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  return { ctx, calls, store, reg, cur: () => current, run: s => vm.runInContext(s, ctx) };
}

await T('nexus-notices.js uses the new key, and the old key is gone from the repo', () => {
  assert.ok(src.includes("VAPID_PUBLIC_KEY = '" + NEW + "'"));
  for (const f of ['nexus-notices.js', 'sw.js', 'index.html', 'nexus-core.js', 'nexus-ui.js', 'nexus-clock.js', 'nexus-reports.js'])
    assert.ok(!fs.readFileSync(f, 'utf8').includes(OLD), f + ' still has the old key');
  assert.match(fs.readFileSync('index.html', 'utf8'), /nexus-notices\.js\?v=1[1-9]/);
});

await T('an old-key subscription is not "subscribed"; a new-key one is', async () => {
  assert.equal(await boot({ sub: fakeSub(OLD, 'https://push/old') }).run('isPushSubscribed()'), false);
  assert.equal(await boot({ sub: fakeSub(NEW, 'https://push/x') }).run('isPushSubscribed()'), true);
  assert.equal(await boot().run('isPushSubscribed()'), false);
});

await T('browsers that hide the key go by the mark this device saved', async () => {
  assert.equal(await boot({ sub: fakeSub(OLD, 'https://push/o', false) }).run('isPushSubscribed()'), false);
  assert.equal(await boot({ sub: fakeSub(NEW, 'https://push/n', false), store: { nexus_push_key: NEW } }).run('isPushSubscribed()'), true);
});

await T('turning push on replaces an old-key subscription with a new one', async () => {
  const old = fakeSub(OLD, 'https://push/old');
  const t = boot({ sub: old });
  assert.equal(await t.run('subscribeToPush()'), true);
  assert.ok(old.unsubscribed, 'old subscription unsubscribed');
  assert.ok(t.calls.fetch.some(([u, o]) => o.method === 'DELETE' && u.includes(encodeURIComponent('https://push/old'))), 'old row deleted');
  assert.equal(t.calls.subscribe.length, 1);
  assert.deepEqual([...t.calls.subscribe[0].applicationServerKey], [...b64(NEW)]);
  assert.equal(t.calls.post[0][1].endpoint, 'https://push/new');
  assert.equal(t.store.nexus_push_key, NEW);
});

await T('turning push on keeps a subscription that already uses the new key', async () => {
  const cur = fakeSub(NEW, 'https://push/keep');
  const t = boot({ sub: cur });
  assert.equal(await t.run('subscribeToPush()'), true);
  assert.equal(cur.unsubscribed, false); assert.equal(t.calls.subscribe.length, 0);
  assert.equal(t.calls.post[0][1].endpoint, 'https://push/keep');
});

await T('start-up renews an old-key subscription quietly when notifications are allowed', async () => {
  const old = fakeSub(OLD, 'https://push/old');
  const t = boot({ sub: old, perm: 'granted' });
  await t.run('captureMyPushEndpoint()');
  assert.ok(old.unsubscribed); assert.equal(t.calls.subscribe.length, 1);
  assert.equal(t.ctx._myEndpoint, 'https://push/new');
  assert.equal(t.calls.post.length, 1);
});

await T('start-up drops an old-key subscription when it cannot renew it', async () => {
  for (const opt of [{ perm: 'default' }, { perm: 'granted', subscribeFails: true }]) {
    const old = fakeSub(OLD, 'https://push/old');
    const t = boot(Object.assign({ sub: old }, opt));
    await t.run('captureMyPushEndpoint()');
    assert.ok(old.unsubscribed, 'unsubscribed');
    assert.ok(t.calls.fetch.some(([, o]) => o.method === 'DELETE'));
    assert.equal(t.calls.post.length, 0);
    assert.equal(await t.run('isPushSubscribed()'), false);
  }
});

await T('start-up leaves a new-key subscription alone', async () => {
  const cur = fakeSub(NEW, 'https://push/keep');
  const t = boot({ sub: cur });
  await t.run('captureMyPushEndpoint()');
  assert.equal(cur.unsubscribed, false); assert.equal(t.calls.fetch.length, 0); assert.equal(t.calls.subscribe.length, 0);
  assert.equal(t.ctx._myEndpoint, 'https://push/keep');
});

console.log('test-pushkey: all ' + n + ' tests passed');
