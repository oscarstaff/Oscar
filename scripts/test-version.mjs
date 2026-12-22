// Tests: an open Yatra reloads itself for a new version (pipeline/pl-live.js, yatra-version.json). The real functions run against a fake page. No network.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const src = fs.readFileSync('pipeline/pl-live.js', 'utf8');
const part = src.slice(src.indexOf('const VR = {'), src.indexOf('function liveStart() {')).replace(/^const /gm, 'var ').replace(/mine: \d+,/, 'mine: 290,');   // a fixed number here, so a release does not change this test
const mk = o => {
  const S = Object.assign({ v: 291, ok: true, busy: false, fields: [], went: [], bar: 0, store: {}, asked: 0, timers: 0 }, o);
  const ctx = { console, Number, String, JSON, Date, Promise, URLSearchParams, locked: false, lvBusy: () => S.busy, clearTimeout() {}, setTimeout: () => { S.timers++; return 1; }, $$: () => S.fields,
    ss: { get: k => S.store[k] || null, set: (k, v) => { S.store[k] = v; } }, location: { search: '?v=290&x=1', pathname: '/Oscar/nex.html', hash: '#/leads', replace: u => S.went.push(u) },
    fetch: async (u, o2) => { S.asked++; S.url = u; S.opt = o2; if (S.offline) throw new Error('offline'); return { ok: S.ok, json: async () => ({ v: S.v }) }; } };
  ctx.$ = sel => sel === '#nav' ? { insertAdjacentHTML: (w, h) => { S.bar++; S.html = h; } } : sel === '#verNow' ? (S.now = S.now || {}) : S.bar ? {} : null;
  vm.createContext(ctx); vm.runInContext(part, ctx); S.check = () => vm.runInContext('VR.at = 0; vrCheck()', ctx); S.retry = () => vm.runInContext('vrTry()', ctx); return S;
};
let n = 0; const T = async (name, f) => { await f(); n++; console.log('ok  ' + name); };
const box = (value, o) => Object.assign({ type: 'text', id: 'x', value, defaultValue: '' }, o);
await T('a newer version: the page opens again on the same screen with the new number', async () => { const s = mk(); await s.check(); assert.deepEqual(s.went, ['/Oscar/nex.html?v=291&x=1#/leads']); assert.equal(s.bar, 0); assert.match(s.url, /^yatra-version\.json\?t=\d+$/); assert.equal(s.opt.cache, 'no-store'); });
await T('the same or an older version, a missing file and no connection: nothing happens', async () => { for (const o of [{ v: 290 }, { v: 1 }, { ok: false }, { offline: true }, { v: 'x' }]) { const s = mk(o); await s.check(); assert.equal(s.went.length + s.bar, 0); } });
await T('a dialog or typing: a bar, no reload, tried again later; once free it reloads', async () => { const s = mk({ busy: true }); await s.check(); assert.equal(s.went.length, 0); assert.equal(s.bar, 1); assert.equal(s.timers, 1); s.busy = false; s.retry(); assert.equal(s.went.length, 1); });
await T('unsaved text on the page (a half-written call) is never thrown away; Refresh now is the person\'s choice', async () => { const s = mk({ fields: [box('half a note')] }); await s.check(); assert.equal(s.went.length, 0); s.now.onclick(); assert.equal(s.went.length, 1); });
await T('the search box, ticks, dates and unchanged fields do not hold it back', async () => { const s = mk({ fields: [box('sita', { id: 'slQ' }), box('on', { type: 'checkbox' }), box('2026-12-22', { type: 'date' }), box('same', { defaultValue: 'same' })] }); await s.check(); assert.equal(s.went.length, 1); });
await T('it never loops: after one reload for a version it only shows the bar', async () => { const s = mk({ store: { nx_ver_try: '291' } }); await s.check(); assert.equal(s.went.length, 0); assert.equal(s.bar, 1); });
await T('wiring: checked at the start, every 3 minutes and when the tab is shown; the page may ask its own site', () => {
  const st = src.slice(src.indexOf('function liveStart() {')); assert.ok(st.includes('setInterval(vrCheck, 180000); vrCheck();')); assert.ok(/if \(document\.hidden\) return;\n    vrCheck\(\);/.test(st)); assert.ok(fs.readFileSync('nex.html', 'utf8').includes("connect-src 'self' "));
});
console.log('\ntest-version: all ' + n + ' tests passed');
