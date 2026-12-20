// Tests for the Nexus tour v2 (nexus-reports.js): every step points at something that is on the
// page, the tour never asks anyone to press the clock button, finishing saves with the person's own
// sign-in (the table only lets signed-in staff write), and staff_settings.nexus_tour_done decides who sees it.
// The tour code is lifted out of the real file and run on a fake page. No network.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const html = fs.readFileSync('index.html', 'utf8');
const src = fs.readFileSync('nexus-reports.js', 'utf8');
const a = src.indexOf('/* ── NEXUS TOUR (v2'), b = src.indexOf('function showProfilePrompt(){');
assert.ok(a >= 0 && b > a, 'tour block not found');
const tour = src.slice(a, b);
const calls0 = [];
let n = 0; const T = async (name, f) => { await f(); n++; console.log('ok  ' + name); };

function boot(over) {
  const calls = { fetch: [], goTo: [], shown: 0 };
  const store = {};
  const ctx = Object.assign({
    console, Math, String, parseInt, JSON, Promise, setTimeout: (f) => { f(); return 0; },
    location: { hash: '#home' },
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
    document: { getElementById: () => null, querySelector: () => null, activeElement: null },
    window: { matchMedia: () => ({ matches: false }) },
    me: 'Test Person', SB: 'https://sb', KEY: 'ANON', _sbBearer: () => 'USERJWT',
    sbGet: async () => [{ nexus_tour_done: true }],
    fetch: async (u, o) => { calls.fetch.push([u, o]); return { ok: true }; },
    goTo: p => calls.goTo.push(p),
  }, over);
  vm.createContext(ctx);
  vm.runInContext(tour + '\n;showTour = function(){ __shown(); };', Object.assign(ctx, { __shown: () => calls.shown++ }));
  return { ctx, calls, store, run: s => vm.runInContext(s, ctx) };
}

await T('every target in the tour is in index.html', () => {
  const { run } = boot();
  const steps = run('TOUR_STEPS');
  for (const s of steps) for (const t of (s.targets || [])) {
    const id = (t.match(/#([\w-]+)/) || [])[1];
    const cls = (t.match(/\.([\w-]+)$/) || [])[1];
    if (id) assert.ok(html.includes('id="' + id + '"'), t + ' missing');
    else assert.ok(html.includes(cls), t + ' missing');
  }
  assert.equal(steps[steps.length - 1].last, true);
});

await T('no step asks for a tap on the clock, and nothing uses tap-to-advance', () => {
  const { run } = boot();
  for (const s of run('TOUR_STEPS')) {
    assert.notEqual(s.advance, 'tap');
    const body = String(typeof s.body === 'function' ? s.body() : s.body);
    assert.ok(!/tap it now|give it a tap/i.test(body), s.id);
  }
  assert.match(html, /#spotMask\{[^}]*pointer-events:auto/);     // mask catches clicks under the tour
  assert.match(html, /#spotRing\{[^}]*pointer-events:auto/);     // the lit area is Next, not the button under it
});

await T('both layouts have a target for the shared steps', () => {
  const { run } = boot();
  const byId = Object.fromEntries(run('TOUR_STEPS').map(s => [s.id, s.targets || []]));
  for (const id of ['mytime', 'leave', 'alerts', 'profile']) {
    assert.ok(byId[id].some(t => /bn-|mhUser/.test(t)), id + ' phone');
    assert.ok(byId[id].some(t => /nav-|sbBell|sb-user/.test(t)), id + ' computer');
  }
});

await T('finishing saves nexus_tour_done with the signed-in token', async () => {
  const { run, calls, store } = boot({ fetch: async (u, o) => { calls0.push([u, o]); return { ok: true, json: async () => [{ name: 'Test Person' }] }; } });
  const ok = await run('markTourDone()');
  assert.equal(ok, true);
  assert.equal(calls0.length, 1);
  assert.equal(calls0[0][1].headers.Authorization, 'Bearer USERJWT');
  assert.equal(calls0[0][1].headers.Prefer, 'return=representation');
  assert.equal(calls0[0][1].body, JSON.stringify({ nexus_tour_done: true }));
  assert.equal(store['nexus_tour_done_Test Person'], '1');
});

await T('a save that changes no row is tried once more and reported', async () => {
  const seen = [];
  const { run } = boot({ fetch: async (u, o) => { seen.push(o); return { ok: true, json: async () => [] }; } });
  assert.equal(await run('markTourDone()'), false);
  assert.equal(seen.length, 2);
});

await T('the database decides: done there means no tour on any device', async () => {
  const x = boot({ sbGet: async () => [{ nexus_tour_done: true }] });
  await x.run('maybeShowTour()');
  assert.equal(x.calls.shown, 0);
  const y = boot({ sbGet: async () => [{ nexus_tour_done: false }] });
  y.store['nexus_tour_done_Test Person'] = '1';      // an old browser note doesn't hide it
  await y.run('maybeShowTour()');
  assert.equal(y.calls.shown, 1);
});

await T('if the database cannot be read, the browser note decides', async () => {
  const x = boot({ sbGet: async () => [] });
  x.store['nexus_tour_done_Test Person'] = '1';
  await x.run('maybeShowTour()');
  assert.equal(x.calls.shown, 0);
  const y = boot({ sbGet: async () => { throw new Error('net'); } });
  await y.run('maybeShowTour()');
  assert.equal(y.calls.shown, 1);
});

await T('two calls start it once', async () => {
  const x = boot({ sbGet: async () => [{ nexus_tour_done: false }] });
  await Promise.all([x.run('maybeShowTour()'), x.run('maybeShowTour()')]);
  assert.equal(x.calls.shown, 1);
});

await T('the old tour-done write in dismissOnboardingCard also uses the sign-in token', () => {
  const i = src.indexOf('function dismissOnboardingCard(');
  assert.ok(src.slice(i, i + 900).includes('_sbBearer'));
});

await T('Call Log and Team Report are gone from Nexus; old links go home', () => {
  for (const id of ['page-calllog', 'page-teamreport', 'nav-calllog', 'homeReportsMenu', 'homeMenuTeamReport', 'trWeekPick'])
    assert.ok(!html.includes('id="' + id + '"'), id + ' still in index.html');
  assert.ok(!html.includes('dialtrac.js'), 'dialtrac.js still loaded');
  assert.ok(!fs.existsSync('dialtrac.js'), 'dialtrac.js still in the repo');
  const core = fs.readFileSync('nexus-core.js', 'utf8');
  assert.match(core, /if\(p === 'calllog' \|\| p === 'teamreport'\)\{ p = 'home'; \}/);
  const notices = fs.readFileSync('nexus-notices.js', 'utf8');
  assert.ok(!notices.includes("channel('calllog-live')"), 'Nexus still listens to call_log');
  const agent = fs.readFileSync('nexus-agent.js', 'utf8');
  assert.ok(!agent.includes("id:'teamrep'"), 'helper still offers Generate Team Report');
});

console.log(n + ' tests passed');
