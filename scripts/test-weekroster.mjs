// Tests for the closed button "If I clock in and out as per my roster" on My Hours (nexus-hours.js):
// opened, a second copy of the hours table for this week made from the roster alone (In and Out on time).
// Functions are lifted out of the real files and run on fake data and a fake page. No network.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const src = n => fs.readFileSync(n, 'utf8');
function lift(file, name) {
  const t = src(file), start = t.indexOf((t.includes('async function ' + name + '(') ? 'async function ' : 'function ') + name + '(');
  assert.ok(start >= 0, name + ' not found in ' + file);
  let depth = 0, end = -1;
  for (let j = t.indexOf('{', start); j < t.length; j++) { if (t[j] === '{') depth++; else if (t[j] === '}' && --depth === 0) { end = j + 1; break; } }
  return t.slice(start, end);
}
const code = 'var _wrSeq=0,_wrOpen=false;\n' + [
  ['nexus-team.js', 'calcDayExtras'], ['nexus-home.js', '_weekMonISO'], ['nexus-home.js', '_filterPublished'],
  ...['_wrMin', '_wrAddDays', '_wrWeek', '_wrHM', '_wrDMY', '_wrDow', '_wrLabel', 'weekRosterProjection', '_wrEnsureShell', '_wrApplyOpen', 'toggleWeekRoster', 'renderWeekRosterTotal', '_wrHtml'].map(n => ['nexus-hours.js', n])
].map(([f, n]) => lift(f, n)).join('\n');

// a very small fake page: three elements the button makes, and the mount
function makeDoc() {
  const els = { wrToggle: { attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } }, wrBody: { hidden: true, innerHTML: '', querySelector(s) { return s === 'table' && this.innerHTML.includes('<table') ? {} : null; } }, wrChev: { style: {} } };
  const host = { innerHTML: '', querySelector(s) { return s === '#wrToggle' && this.innerHTML.includes('id="wrToggle"') ? els.wrToggle : null; } };
  return { els, host, document: { getElementById: id => id === 'weekRosterMount' ? host : els[id] || null } };
}
function boot(extra) {
  const d = makeDoc(), calls = [];
  const ctx = Object.assign({ Intl, Date, Math, Number, String, parseFloat, isNaN, Object, Promise, console, window: {}, document: d.document,
    me: 'Test Person', nxSkel: () => '<i class="sk"></i>', _sydParts: () => ({ ymd: '2026-12-17', h: 12, mi: 0 }),
    _publishedWeeks: async () => new Set(['2026-12-14']), sbGet: async (t, q) => { calls.push([t, q]); return t === 'roster_shifts' ? SHIFTS : []; } }, extra);
  vm.createContext(ctx); vm.runInContext(code, ctx);
  return { ctx, d, calls, run: s => vm.runInContext(s, ctx) };
}
const proj = (o, b = boot()) => JSON.parse(JSON.stringify(b.run('weekRosterProjection')(o)));
const S = (ymd, a, b) => ({ shift_date: ymd, start_time: a + ':00', end_time: b + ':00' });
const SHIFTS = [S('2026-12-14', '08:00', '12:30'), S('2026-12-15', '08:00', '12:30'), S('2026-12-16', '08:00', '12:30'), S('2026-12-17', '08:00', '12:30'), S('2026-12-19', '09:00', '16:00')];
const near = (a, b, m) => assert.ok(Math.abs(a - b) < 0.001, (m || '') + ' got ' + a + ' want ' + b);
let n = 0; const T = async (name, f) => { await f(); n++; console.log('ok  ' + name); };
const TODAY = '2026-12-17';   // Thu 17 Dec 2026: the week is Mon 14 to Sun 20

await T('the week is Monday to Sunday in Sydney dates', () => {
  const b = boot(), wk = d => Array.from(b.run('_wrWeek')(d));
  assert.deepEqual(wk('2026-12-17'), ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']);
  assert.equal(wk('2026-12-20')[0], '2026-12-14'); assert.equal(wk('2026-12-21')[0], '2026-12-21');
});
await T('every rostered day is a row with the rostered In and Out: the whole week as if on time, past days too', () => {
  const p = proj({ todayYmd: TODAY, shifts: SHIFTS, leave: [] });
  assert.deepEqual(p.rows.map(r => r.ymd), ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-19']);
  const b = boot(); const hm = m => b.run('_wrHM')(m);
  assert.deepEqual(p.rows.map(r => [hm(r.inMin), hm(r.outMin), r.net, r.coffee]), [['08:00', '12:30', 4.5, 5], ['08:00', '12:30', 4.5, 5], ['08:00', '12:30', 4.5, 5], ['08:00', '12:30', 4.5, 5], ['09:00', '16:00', 7, 5]]);
  near(p.total, 25); near(p.coffee, 25);
});
await T('break and coffee follow the real table: 30 min off a weekday over 5 hours, none at the weekend, $5 from 4 hours', () => {
  const p = proj({ todayYmd: TODAY, shifts: [S('2026-12-18', '09:00', '17:00'), S('2026-12-20', '09:00', '17:00'), S('2026-12-16', '09:00', '12:00')], leave: [] });
  const r = d => p.rows.find(x => x.ymd === d);
  near(r('2026-12-18').net, 7.5); near(r('2026-12-18').breakHrs, 0.5); near(r('2026-12-20').net, 8); near(r('2026-12-20').breakHrs, 0);
  near(r('2026-12-16').net, 3); near(r('2026-12-16').coffee, 0);
});
await T('approved leave takes the day out; another week and rows missing a time are ignored', () => {
  const p = proj({ todayYmd: TODAY, shifts: [S('2026-12-18', '09:00', '13:00'), S('2026-12-19', '09:00', '13:00'), S('2026-12-21', '09:00', '13:00'), S('2026-12-07', '09:00', '13:00'), { shift_date: '2026-12-20', start_time: '09:00:00' }], leave: [{ from_date: '2026-12-18', to_date: '2026-12-18' }] });
  assert.deepEqual(p.rows.map(r => r.ymd), ['2026-12-19']); near(p.total, 4);
});
await T('two shifts on one day make one row: first start, last finish, the hours added, one break', () => {
  const p = proj({ todayYmd: TODAY, shifts: [S('2026-12-16', '08:00', '11:30'), S('2026-12-16', '15:00', '19:00')], leave: [] });
  assert.equal(p.rows.length, 1); assert.equal(p.rows[0].inMin, 480); assert.equal(p.rows[0].outMin, 1140); near(p.total, 7);
});
await T('a shift that runs past midnight counts its real length and shows the morning Out', () => {
  const p = proj({ todayYmd: TODAY, shifts: [S('2026-12-18', '20:00', '02:00')], leave: [] });
  near(p.total, 5.5, '6h less the weekday break'); assert.equal(boot().run('_wrHM')(p.rows[0].outMin), '02:00');
});
await T('the table is a mirror of the real one: same columns, same cell styles, same Total row', () => {
  const real = src('nexus-team.js'), rt = real.slice(real.indexOf('async function renderHoursTable('), real.indexOf('function toggleRowAdvanced'));
  const b = boot(), p = b.run('weekRosterProjection')({ todayYmd: TODAY, shifts: [S('2026-12-18', '08:00', '12:30')], leave: [] });
  const out = b.run('_wrHtml')(p, Array.from(b.run('_wrWeek')(TODAY)), false);
  const cols = s => [...s.matchAll(/<th[^>]*>([^<]+)<\/th>/g)].map(m => m[1]);
  assert.deepEqual(cols(out), ['Date', 'Day', 'In', 'Out', 'Break', 'Hours', 'Coffee']);
  assert.deepEqual(cols(rt.replace(/'\+'/g, '')).slice(0, 7), cols(out), 'the real table has the same seven column names');
  for (const style of ['padding:7px 6px;border-bottom:1px solid var(--ui-line-soft,#f1f5f9);', 'padding:8px 6px;border-bottom:1px solid var(--ui-line,#e2e8f0);', 'font-variant-numeric:tabular-nums;color:var(--ui-ink-3,#64748b);', "color:'+(extras.coffee?'#10b981':'#cbd5e1')+';font-weight:600"]) assert.ok(rt.includes(style), 'real table has: ' + style);
  assert.ok(out.includes('padding:7px 6px;border-bottom:1px solid var(--ui-line-soft,#f1f5f9);') && out.includes('padding:8px 6px;border-bottom:1px solid var(--ui-line,#e2e8f0);'));
  assert.match(out, /<td style="[^"]*">18\/12<span class="wr-y">\/2026<\/span><\/td>/); assert.match(out, />Fri<\/td>/); assert.match(out, />08:00<\/td>/); assert.match(out, />12:30<\/td>/); assert.match(out, /4\.50h<\/td>/); assert.match(out, /\$5<\/td>/);
  assert.match(out, /<td colspan="5"[^>]*>Total<\/td><td[^>]*>4\.50h<\/td><td[^>]*>\$5\.00<\/td>/); assert.match(rt, /<td colspan="5"[^>]*>Total<\/td>/);
});
await T('the wording: not published and no shifts say so and show no table', () => {
  const b = boot(), days = Array.from(b.run('_wrWeek')(TODAY)), empty = { rows: [], total: 0, coffee: 0, anyShift: false }, h = b.run('_wrHtml');
  assert.match(h(empty, days, true), /not published yet/); assert.ok(!/<table/.test(h(empty, days, true)));
  assert.match(h(empty, days, false), /No shifts rostered for you this week/);
});
await T('the button starts closed: shut, labelled, wired, and nothing is fetched', async () => {
  const b = boot(); await b.run('renderWeekRosterTotal')();
  const h = b.d.host.innerHTML;
  assert.match(h, /id="wrToggle"[^>]*aria-expanded="false"[^>]*aria-controls="wrBody"[^>]*onclick="toggleWeekRoster\(\)"/);
  assert.match(h, /<div id="wrBody"[^>]*\bhidden\b/); assert.match(h, /If I clock in and out as per my roster/);
  assert.equal(b.calls.length, 0, 'closed means no queries');
});
await T('pressing it opens it and loads this week once; pressing again closes it; closing cancels a load on its way', async () => {
  const b = boot(); await b.run('renderWeekRosterTotal')();
  b.run('toggleWeekRoster')(); await new Promise(r => setTimeout(r, 20));
  assert.equal(b.d.els.wrToggle.attrs['aria-expanded'], 'true'); assert.equal(b.d.els.wrBody.hidden, false);
  assert.deepEqual(b.calls.map(c => c[0]).sort(), ['leave_submissions', 'roster_shifts']);
  const q = b.calls.find(c => c[0] === 'roster_shifts')[1];
  assert.ok(q.includes('staff_name=eq.Test%20Person') && q.includes('status=eq.assigned') && q.includes('shift_date=gte.2026-12-14') && q.includes('shift_date=lte.2026-12-20'), q);
  assert.match(b.d.els.wrBody.innerHTML, /<table/); assert.match(b.d.els.wrBody.innerHTML, /25\.00h/);
  b.run('toggleWeekRoster')(); assert.equal(b.d.els.wrToggle.attrs['aria-expanded'], 'false'); assert.equal(b.d.els.wrBody.hidden, true);
  // a refresh while it is closed keeps it closed and fetches nothing more
  const before = b.calls.length; await b.run('renderWeekRosterTotal')(); assert.equal(b.calls.length, before); assert.equal(b.d.els.wrBody.hidden, true);
});
await T('a week that is not published is not shown, even if the shifts exist', async () => {
  const b = boot({ _publishedWeeks: async () => new Set(['2026-11-30']) }); await b.run('renderWeekRosterTotal')();
  b.run('toggleWeekRoster')(); await new Promise(r => setTimeout(r, 20));
  assert.match(b.d.els.wrBody.innerHTML, /not published yet/); assert.ok(!/<table/.test(b.d.els.wrBody.innerHTML));
});
await T('wiring: the mount sits under the hours table, the tab calls the renderer, the script version moved, only existing columns are read', () => {
  const ix = src('index.html');
  assert.ok(ix.indexOf('id="hoursReportResults"') < ix.indexOf('id="weekRosterMount"') && ix.indexOf('id="weekRosterMount"') < ix.indexOf('id="fortReportCard"'));
  assert.match(src('nexus-core.js'), /renderWeekRosterTotal\(\);/);
  assert.ok(Number(/nexus-hours\.js\?v=(\d+)/.exec(ix)[1]) >= 11);
  const mine = src('nexus-hours.js').slice(src('nexus-hours.js').indexOf('function weekRosterProjection'));
  assert.ok(!/closed_at/.test(mine) && !/clock_log|clock_overrides/.test(mine.replace(/\/\*[\s\S]*?\*\//g, '')), 'the roster alone: no punches are read');
});
console.log('\ntest-weekroster: all ' + n + ' tests passed');
