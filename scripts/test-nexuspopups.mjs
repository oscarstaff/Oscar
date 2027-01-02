// Nexus popups: nothing opens before clocking in on a work day, one at a time, small reminders once a day.
import { readFileSync } from 'fs';
import vm from 'vm';
import assert from 'assert/strict';
const src = readFileSync(new URL('../nexus-popups.js', import.meta.url), 'utf8');
const T0 = Date.parse('2027-01-04T22:00:00Z'), MIN = 60000;      /* Tue 5 Jan, 9:00am in Sydney (+11) */
function boot({ shift = ['09:00', '17:00'], punched = false, fail = false, store = {}, at = T0 } = {}) {
  const c = { now: at, els: {}, shown: [], on: {}, timers: [] };
  const el = id => ({ id, getClientRects: () => [1] });
  const D = class extends Date { static now() { return c.now; } };
  const iso = (d, t) => new Date(Date.parse(d + 'T' + t + ':00+11:00')).toISOString();
  const x = vm.createContext({ Date: D, console, Promise, encodeURIComponent, setInterval() {}, setTimeout: (f) => { c.timers.push(f); }, getComputedStyle: e => ({ visibility: e.hid ? 'hidden' : 'visible' }), window: {},
    localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; } },
    document: { hidden: false, getElementById: i => c.els[i] || null, querySelectorAll: () => Object.values(c.els), addEventListener: (k, f) => { c.on[k] = f; } },
    _tzKey: t => new Date(new Date(t).getTime() + 11 * 36e5).toISOString().slice(0, 10), _tzIso: iso,
    sbGet: async t => { if (fail) throw new Error('offline'); return t === 'roster_shifts' ? (shift ? [{ start_time: shift[0], end_time: shift[1] }] : []) : (punched ? [{ ts: 1 }] : []); } });
  vm.runInContext("var me='Robin Sample'; let _clockState='out', _clockPending=null;" + src, x);
  const pop = x.window.nxPop, OWN = { notice: 'snModal', roster: 'rcnModal', autoout: 'autoOutNotice', birthday: 'bdayOverlay', wellbeing: 'wbModal', forget: 'forgetPopup', profile: 'profilePromptOverlay' };
  const check = k => async () => { await 0; if (!pop.ok(k, check(k))) return; c.els[OWN[k]] = el(OWN[k]); c.shown.push(k); };
  c.all = async () => { for (const k of ['profile', 'wellbeing', 'forget', 'autoout', 'roster', 'notice']) await check(k)(); };
  c.run = async (min = 0.1) => { for (let i = 0; i < 6; i++) { c.now += min * MIN / 6; await pop.tick(); await new Promise(r => setImmediate(r)); } };
  c.close = async () => { c.els = {}; await pop.tick(); };
  c.state = (s, p) => vm.runInContext(`_clockState=${JSON.stringify(s)};_clockPending=${JSON.stringify(p || null)}`, x);
  c.store = store; c.x = x; return c;
}
let c = boot(); await c.all(); await c.run(5);
assert.deepEqual(c.shown, [], 'work day, not clocked in: nothing opens');
c.state('in', { action: 'in' }); await c.run(1); assert.deepEqual(c.shown, [], 'the clock-in is still saving');
c.state('in'); await c.run(0.5); assert.deepEqual(c.shown, ['notice'], 'the staff notice comes first, alone');
await c.run(30); assert.deepEqual(c.shown, ['notice'], 'nothing stacks on an open popup');
await c.close(); await c.run(5); assert.deepEqual(c.shown, ['notice'], 'the next one waits');
await c.run(8); assert.deepEqual(c.shown, ['notice', 'roster']);
await c.close(); await c.run(12); assert.deepEqual(c.shown, ['notice', 'roster', 'autoout']);
await c.close(); await c.run(120); assert.deepEqual(c.shown, ['notice', 'roster', 'autoout'], 'one small reminder a day');
const again = boot({ store: c.store, punched: true, at: c.now }); await again.all(); await again.run(1);
assert.deepEqual(again.shown, ['notice'], 'opening Nexus again does not bring the reminders back');
c = boot({ shift: null }); await c.all(); await c.run(); assert.deepEqual(c.shown, ['notice'], 'not working today: no waiting');
c = boot({ punched: true }); await c.all(); await c.run(); assert.deepEqual(c.shown, ['notice'], 'already clocked in and out');
c = boot({ fail: true }); await c.all(); await c.run(); assert.deepEqual(c.shown, ['notice'], 'could not read: nothing is hidden');
c = boot(); await c.all(); await c.run(14); assert.deepEqual(c.shown, []); await c.run(6); assert.deepEqual(c.shown, ['notice'], 'never hidden for good from someone who forgets to clock in');
c = boot({ at: T0 + 9 * 36e5 }); await c.all(); await c.run(); assert.deepEqual(c.shown, ['notice'], 'the shift is over');
c = boot({ at: T0 - 5 * 36e5 }); await c.all(); await c.run(); assert.deepEqual(c.shown, ['notice'], 'long before the shift');
c = boot({ shift: null }); c.els.earlyClockBack = { getClientRects: () => [1] }; await c.all(); await c.run(); assert.deepEqual(c.shown, [], 'waits for a dialog the person opened');
c = boot({ shift: null }); c.els.nexi = { hid: true, getClientRects: () => [1] }; await c.all(); await c.run(); assert.deepEqual(c.shown, ['notice'], 'the closed Nexi panel does not count as open');
c = boot(); c.state('in', { action: 'in' }); await c.all(); await c.run(14); assert.deepEqual(c.shown, []); await c.run(6); assert.deepEqual(c.shown, ['notice'], 'a clock-in that keeps failing to send does not hide notices for good');
c = boot({ store: new Proxy({}, { set() { throw new Error('full'); } }) }); await c.all(); await c.run(14); assert.deepEqual(c.shown, []); await c.run(6); assert.deepEqual(c.shown, ['notice'], 'a browser that refuses to save');
const s1 = {}; let t = T0; for (let i = 0; i < 9; i++) { c = boot({ store: s1, at: t }); await c.all(); await c.run(2); t = c.now + 2 * MIN; if (c.shown.length) break; } assert.deepEqual(c.shown, ['notice'], 'short visits add up');
c = boot({ at: T0 - 60 * MIN }); await c.all(); await c.run(50); assert.deepEqual(c.shown, [], 'open early, before the shift: still waits');
c = boot({ shift: null }); await c.run(); c.x.window.nxPop.ok('roster', () => new Promise(() => {})); await 0; const stuck = c.x.window.nxPop.tick(); await new Promise(r => setImmediate(r)); await c.all();
c.timers.forEach(f => f()); await stuck; await c.run(); assert.deepEqual(c.shown, ['notice'], 'a request that never answers does not stop the others');
/* every popup that opens by itself asks for its turn */
const all = ['clock', 'notices', 'wellbeing', 'reports'].map(f => readFileSync(new URL(`../nexus-${f}.js`, import.meta.url), 'utf8')).join('\n');
for (const k of ['notice', 'roster', 'autoout', 'birthday', 'wellbeing', 'forget', 'profile']) assert.equal(all.split(`nxPop.ok('${k}'`).length, 2, k);
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
assert.ok(html.indexOf('nexus-popups.js') > 0 && html.indexOf('nexus-popups.js') < html.indexOf('nexus-core.js?'), 'loaded first');
console.log('nexus popups: ok');
