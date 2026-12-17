// Tests for "If you clock out as per your roster" on My Hours (weekRosterProjection and _wrHtml in nexus-hours.js):
// a second copy of the hours table for this week, filled in with the roster times. Functions are lifted out of the
// real files and run on fake data. No network.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const src = n => fs.readFileSync(n, 'utf8');
function lift(file, name) {
  const t = src(file), start = t.indexOf('function ' + name + '(');
  assert.ok(start >= 0, name + ' not found in ' + file);
  let depth = 0, end = -1;
  for (let j = t.indexOf('{', start); j < t.length; j++) { if (t[j] === '{') depth++; else if (t[j] === '}' && --depth === 0) { end = j + 1; break; } }
  return t.slice(start, end);
}
const code = [
  ['nexus-team.js', '_tzWallMs'], ['nexus-team.js', '_tzKey'], ['nexus-team.js', '_tzWall'], ['nexus-team.js', 'calcDayExtras'],
  ['nexus-clock.js', 'flexClockTime'],
  ...['_wrMin', '_wrAddDays', '_wrWeek', '_wrHM', '_wrDMY', '_wrDow', '_wrLabel', 'weekRosterProjection', '_wrHtml'].map(n => ['nexus-hours.js', n])
].map(([f, n]) => lift(f, n)).join('\n');
const ctx = { Intl, Date, Math, Number, String, parseFloat, isNaN, Object };
vm.createContext(ctx); vm.runInContext(code, ctx);
const project = o => JSON.parse(JSON.stringify(vm.runInContext('weekRosterProjection', ctx)(o)));   // JSON: arrays made inside the vm are a different class
const html = (p, days, unpub) => vm.runInContext('_wrHtml', ctx)(p, days, unpub);
const week = d => Array.from(vm.runInContext('_wrWeek', ctx)(d));

let n = 0; const T = (name, f) => { f(); n++; console.log('ok  ' + name); };
// Sydney in December is UTC+11. Thu 17 Dec 2026 is "today"; the week is Mon 14 to Sun 20.
const TODAY = '2026-12-17';
const at = (ymd, hhmm) => { const [y, m, d] = ymd.split('-').map(Number), [h, mi] = hhmm.split(':').map(Number); return new Date(Date.UTC(y, m - 1, d, h - 11, mi)).toISOString(); };
const IN = (ymd, t) => ({ action: 'in', ts: at(ymd, t) }), OUT = (ymd, t) => ({ action: 'out', ts: at(ymd, t) });
const S = (ymd, a, b) => ({ shift_date: ymd, start_time: a + ':00', end_time: b + ':00' });
const near = (a, b, m) => assert.ok(Math.abs(a - b) < 0.001, (m || '') + ' got ' + a + ' want ' + b);
const base = { todayYmd: TODAY, nowMin: 12 * 60, logs: [], overrides: {}, shifts: [], leave: [] };
const row = (p, ymd) => p.rows.find(r => r.ymd === ymd);
const hm = m => { m %= 1440; return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };

T('the week is Monday to Sunday in Sydney dates', () => {
  assert.deepEqual(week('2026-12-17'), ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']);
  assert.equal(week('2026-12-20')[0], '2026-12-14', 'a Sunday belongs to the week that started the Monday before');
  assert.equal(week('2026-12-21')[0], '2026-12-21');
});
T('same shape as the real table: worked days as punched, today clocked in uses the rostered finish, days to come use the roster', () => {
  // 8 Dec (Tue) was punched; today is Wed 9 Dec 10:00 and the person clocked in at 08:00; Thu, Fri, Sat are rostered
  const p = project({ todayYmd: '2026-12-09', nowMin: 10 * 60, overrides: {}, leave: [],
    logs: [IN('2026-12-08', '08:00'), OUT('2026-12-08', '12:30'), IN('2026-12-09', '08:00')],
    shifts: [S('2026-12-08', '08:00', '12:30'), S('2026-12-09', '08:00', '12:30'), S('2026-12-10', '08:00', '12:30'), S('2026-12-11', '08:00', '12:30'), S('2026-12-12', '09:00', '16:00')] });
  assert.deepEqual(p.rows.map(r => r.ymd), ['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12']);
  assert.deepEqual(p.rows.map(r => [hm(r.inMin), hm(r.outMin), r.net]), [['08:00', '12:30', 4.5], ['08:00', '12:30', 4.5], ['08:00', '12:30', 4.5], ['08:00', '12:30', 4.5], ['09:00', '16:00', 7]]);
  assert.deepEqual(p.rows.map(r => [r.projIn, r.projOut]), [[false, false], [false, true], [true, true], [true, true], [true, true]]);
  assert.deepEqual(p.rows.map(r => r.coffee), [5, 5, 5, 5, 5]);
  near(p.total, 25); near(p.coffee, 25);
});
T('a weekday over 5 hours has the 30 minute break taken off, like the table', () => {
  const p = project(Object.assign({}, base, { logs: [IN('2026-12-14', '09:00'), OUT('2026-12-14', '17:00')] }));
  near(row(p, '2026-12-14').net, 7.5); near(row(p, '2026-12-14').breakHrs, 0.5); near(p.total, 7.5);
});
T('days with no punch and no roster get no row; a missed shift in the past gets no row; approved leave gets none', () => {
  const p = project(Object.assign({}, base, { shifts: [S('2026-12-16', '09:00', '17:00'), S('2026-12-18', '09:00', '17:00'), S('2026-12-19', '09:00', '13:00')], leave: [{ from_date: '2026-12-18', to_date: '2026-12-18' }] }));
  assert.deepEqual(p.rows.map(r => r.ymd), ['2026-12-19'], 'Wed missed, Fri on leave');
  near(p.total, 4);
});
T('clocked out early today: the clock-out stays, the rest of the shift is not added', () => {
  const p = project(Object.assign({}, base, { nowMin: 16 * 60, logs: [IN(TODAY, '09:00'), OUT(TODAY, '15:00')], shifts: [S(TODAY, '09:00', '17:00')] }));
  const r = row(p, TODAY); assert.equal(hm(r.outMin), '15:00'); assert.equal(r.projOut, false); near(p.total, 5.5);
});
T('not clocked in yet: the whole rostered shift; once the shift has finished with no punch there is no row', () => {
  const sh = [S(TODAY, '09:00', '17:00')];
  const a = project(Object.assign({}, base, { nowMin: 8 * 60, shifts: sh })); near(a.total, 7.5); assert.equal(row(a, TODAY).projIn, true);
  assert.equal(project(Object.assign({}, base, { nowMin: 18 * 60, shifts: sh })).rows.length, 0);
});
T('a second shift later today is added when the first is already clocked out', () => {
  const p = project(Object.assign({}, base, { nowMin: 12 * 60, logs: [IN(TODAY, '08:00'), OUT(TODAY, '11:30')], shifts: [S(TODAY, '08:00', '11:30'), S(TODAY, '15:00', '19:00')] }));
  const r = row(p, TODAY); assert.equal(hm(r.outMin), '19:00'); near(p.total, 7, '3.5h + 4h = 7.5h for the day, less the 30 min weekday break');
});
T('a break or coffee override on a past day is used; last week is ignored', () => {
  const p = project(Object.assign({}, base, { logs: [IN('2026-12-14', '09:00'), OUT('2026-12-14', '17:00'), IN('2026-12-07', '09:00'), OUT('2026-12-07', '17:00')], overrides: { '2026-12-14': { break_hrs: 1, coffee: 0 } } }));
  assert.equal(p.rows.length, 1); near(p.total, 7); near(p.coffee, 0);
});
T('an In left open from an earlier day is not projected (the table ignores it too)', () => {
  const p = project(Object.assign({}, base, { nowMin: 12 * 60, logs: [IN('2026-12-16', '09:00')], shifts: [S(TODAY, '09:00', '17:00')] }));
  assert.deepEqual(p.rows.map(r => r.ymd), ['2026-12-16', TODAY], 'the open day shows its In with no Out and 0 hours, as the table does'); near(row(p, '2026-12-16').net, 0); near(row(p, TODAY).net, 7.5);
});
T('a shift that runs past midnight counts its real length', () => {
  const p = project(Object.assign({}, base, { shifts: [S('2026-12-18', '20:00', '02:00')] }));
  near(p.total, 5.5, '6h raw less the weekday break'); assert.equal(hm(row(p, '2026-12-18').outMin), '02:00');
});
T('the table is a mirror of the real one: same columns, same cell styles, same Total row', () => {
  const real = src('nexus-team.js'), rt = real.slice(real.indexOf('async function renderHoursTable('), real.indexOf('function toggleRowAdvanced'));
  const days = week(TODAY);
  const p = project(Object.assign({}, base, { shifts: [S('2026-12-18', '08:00', '12:30')] }));
  const out = html(p, days, false);
  const cols = s => [...s.matchAll(/<th[^>]*>([^<]+)<\/th>/g)].map(m => m[1]);
  assert.deepEqual(cols(out), ['Date', 'Day', 'In', 'Out', 'Break', 'Hours', 'Coffee']);
  assert.deepEqual(cols(rt.replace(/'\+'/g, '')).slice(0, 7), cols(out), 'the real table has the same seven column names');
  // the real file's cell styles show up in the copy
  for (const style of ['padding:7px 6px;border-bottom:1px solid var(--ui-line-soft,#f1f5f9);', 'padding:8px 6px;border-bottom:1px solid var(--ui-line,#e2e8f0);', 'font-variant-numeric:tabular-nums;color:var(--ui-ink-3,#64748b);', "color:'+(extras.coffee?'#10b981':'#cbd5e1')+';font-weight:600"]) assert.ok(rt.includes(style), 'real table has: ' + style);
  assert.ok(out.includes('padding:7px 6px;border-bottom:1px solid var(--ui-line-soft,#f1f5f9);') && out.includes('padding:8px 6px;border-bottom:1px solid var(--ui-line,#e2e8f0);'));
  assert.match(out, /<td style="[^"]*">18\/12\/2026<\/td>/); assert.match(out, />Fri<\/td>/); assert.match(out, /4\.50h<\/td>/); assert.match(out, /\$5<\/td>/);
  assert.match(out, /<td colspan="5"[^>]*>Total<\/td><td[^>]*>4\.50h<\/td><td[^>]*>\$5\.00<\/td>/);
  assert.match(rt, /<td colspan="5"[^>]*>Total<\/td>/, 'the real table has the same Total row');
});
T('the wording: not published, no shifts; nothing is claimed when the roster is not published', () => {
  const days = week(TODAY), empty = { rows: [], total: 0, coffee: 0, anyShift: false };
  assert.match(html(empty, days, true), /not published yet/); assert.ok(!/<table/.test(html(empty, days, true)));
  assert.match(html(empty, days, false), /No shifts rostered for you this week/);
  assert.match(html(project(Object.assign({}, base, { shifts: [S('2026-12-18', '09:00', '13:00')] })), days, false), /If you clock out as per your roster/);
});
T('wiring: the mount sits under the hours table, the tab calls the renderer, the script versions moved, only existing columns are read', () => {
  const ix = src('index.html');
  assert.ok(ix.indexOf('id="hoursReportResults"') < ix.indexOf('id="weekRosterMount"') && ix.indexOf('id="weekRosterMount"') < ix.indexOf('id="fortReportCard"'));
  assert.match(src('nexus-core.js'), /renderWeekRosterTotal\(\);/);
  assert.ok(Number(/nexus-hours\.js\?v=(\d+)/.exec(ix)[1]) >= 10); assert.ok(Number(/nexus-core\.js\?v=(\d+)/.exec(ix)[1]) >= 33);
  const mine = src('nexus-hours.js').slice(src('nexus-hours.js').indexOf('function weekRosterProjection'));
  assert.ok(!/closed_at/.test(mine));
});
console.log('\ntest-weekroster: all ' + n + ' tests passed');
