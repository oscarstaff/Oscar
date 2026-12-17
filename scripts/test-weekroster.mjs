// Tests for "This week as rostered" on My Hours (weekRosterProjection and _wrHtml in nexus-hours.js).
// The functions are lifted out of the real files and run against fake data. No network.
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
  ['nexus-hours.js', '_wrMin'], ['nexus-hours.js', '_wrAddDays'], ['nexus-hours.js', '_wrWeek'], ['nexus-hours.js', 'weekRosterProjection'], ['nexus-hours.js', '_wrLabel'], ['nexus-hours.js', '_wrHtml']
].map(([f, n]) => lift(f, n)).join('\n');
const ctx = { Intl, Date, Math, Number, String, parseFloat, isNaN, Object };
vm.createContext(ctx); vm.runInContext(code, ctx);
const project = o => vm.runInContext('weekRosterProjection', ctx)(o);
const html = (p, days, unpub) => vm.runInContext('_wrHtml', ctx)(p, days, unpub);
const week = d => Array.from(vm.runInContext('_wrWeek', ctx)(d));   // Array.from: arrays made inside the vm are not the same class as ours

let n = 0; const T = (name, f) => { f(); n++; console.log('ok  ' + name); };
// Sydney in December is UTC+11. Thu 17 Dec 2026 is "today"; the week is Mon 14 to Sun 20.
const TODAY = '2026-12-17';
const at = (ymd, hhmm) => { const [y, m, d] = ymd.split('-').map(Number), [h, mi] = hhmm.split(':').map(Number); return new Date(Date.UTC(y, m - 1, d, h - 11, mi)).toISOString(); };
const IN = (ymd, t) => ({ action: 'in', ts: at(ymd, t) }), OUT = (ymd, t) => ({ action: 'out', ts: at(ymd, t) });
const S = (ymd, a, b) => ({ shift_date: ymd, start_time: a + ':00', end_time: b + ':00' });
const near = (a, b, m) => assert.ok(Math.abs(a - b) < 0.001, (m || '') + ' got ' + a + ' want ' + b);
const base = { todayYmd: TODAY, nowMin: 12 * 60, logs: [], overrides: {}, shifts: [], leave: [] };

T('the week is Monday to Sunday in Sydney dates', () => {
  assert.deepEqual(week('2026-12-17'), ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']);
  assert.equal(week('2026-12-20')[0], '2026-12-14', 'a Sunday belongs to the week that started the Monday before');
  assert.equal(week('2026-12-21')[0], '2026-12-21');
});
T('still clocked in today: worked days + today up to the rostered finish + days still to come', () => {
  const p = project(Object.assign({}, base, {
    logs: [IN('2026-12-14', '09:00'), OUT('2026-12-14', '17:00'), IN('2026-12-15', '09:00'), OUT('2026-12-15', '17:00'), IN(TODAY, '09:00')],
    shifts: ['2026-12-14', '2026-12-15', '2026-12-16', TODAY, '2026-12-18'].map(d => S(d, '09:00', '17:00')).concat([S('2026-12-19', '09:00', '13:00')])
  }));
  near(p.worked, 15, 'worked is Mon + Tue at 7.5h net (a 30 min break off an 8h day)');
  near(p.total, 34, 'Mon 7.5 + Tue 7.5 + Wed missed 0 + Thu 7.5 + Fri 7.5 + Sat 4 (no break at the weekend)');
  near(p.toCome, 19);
  assert.equal(p.days.find(d => d.ymd === TODAY).kind, 'today');
  assert.equal(p.days.find(d => d.ymd === '2026-12-16').kind, 'none', 'a missed shift counts nothing');
});
T('clocked out early today: only what was punched counts, the rest of the shift is not added', () => {
  const p = project(Object.assign({}, base, { nowMin: 16 * 60, logs: [IN(TODAY, '09:00'), OUT(TODAY, '15:00')], shifts: [S(TODAY, '09:00', '17:00')] }));
  near(p.total, 5.5); near(p.worked, 5.5); near(p.toCome, 0);
});
T('not clocked in yet and the shift has not finished: the whole shift counts; once it has finished with no punch it counts nothing', () => {
  const sh = [S(TODAY, '09:00', '17:00')];
  near(project(Object.assign({}, base, { nowMin: 8 * 60, shifts: sh })).total, 7.5);
  near(project(Object.assign({}, base, { nowMin: 18 * 60, shifts: sh })).total, 0);
});
T('a second shift later today is added when the first is already clocked out', () => {
  const p = project(Object.assign({}, base, { nowMin: 12 * 60, logs: [IN(TODAY, '08:00'), OUT(TODAY, '11:30')], shifts: [S(TODAY, '08:00', '11:30'), S(TODAY, '15:00', '19:00')] }));
  near(p.total, 7, '3.5h worked + 4h still to come = 7.5h for the day, less the 30 min weekday break'); near(p.worked, 3.5); near(p.toCome, 3.5);
});
T('approved leave on a day still to come counts nothing', () => {
  const p = project(Object.assign({}, base, { shifts: [S('2026-12-18', '09:00', '17:00'), S('2026-12-19', '09:00', '13:00')], leave: [{ from_date: '2026-12-18', to_date: '2026-12-18' }] }));
  near(p.total, 4); assert.equal(p.days.find(d => d.ymd === '2026-12-18').kind, 'leave');
});
T('a break override on a past day is used, and unpublished or other weeks do not leak in', () => {
  const p = project(Object.assign({}, base, {
    logs: [IN('2026-12-14', '09:00'), OUT('2026-12-14', '17:00'), IN('2026-12-07', '09:00'), OUT('2026-12-07', '17:00')],
    overrides: { '2026-12-14': { break_hrs: 1 } }, shifts: []
  }));
  near(p.worked, 7, 'Mon: 8h less the 1h override; last week is ignored');
});
T('an In left open from an earlier day is not projected (the table ignores it too)', () => {
  const p = project(Object.assign({}, base, { nowMin: 12 * 60, logs: [IN('2026-12-16', '09:00')], shifts: [S(TODAY, '09:00', '17:00')] }));
  near(p.worked, 0); near(p.total, 7.5, 'today has no punch yet and the shift is not over, so it counts in full');
});
T('a shift that runs past midnight counts its real length', () => {
  const p = project(Object.assign({}, base, { shifts: [S('2026-12-18', '20:00', '02:00')] }));
  near(p.total, 5.5, '6h raw less the weekday break');
});
T('the card: the total, worked so far and still to come; not-published and no-shift wording; nothing is claimed when not published', () => {
  const days = week(TODAY);
  const full = html({ days: [], worked: 15, total: 34, toCome: 19, anyShift: true }, days, false);
  assert.match(full, /This week as rostered/); assert.match(full, />34\.00h</); assert.match(full, /Worked so far <b[^>]*>15\.00h/); assert.match(full, /Still to come as rostered <b[^>]*>19\.00h/);
  assert.match(full, /Mon 14 Dec/); assert.match(full, /role="group" aria-labelledby="wrTitle"/);
  const un = html({ days: [], worked: 12, total: 12, toCome: 0, anyShift: false }, days, true);
  assert.match(un, /not published yet/); assert.ok(!/if you clock out on time/.test(un), 'no projected total for an unpublished week');
  assert.match(html({ days: [], worked: 0, total: 0, toCome: 0, anyShift: false }, days, false), /No shifts rostered for you this week/);
});
T('wiring: the page has the mount, the tab calls the renderer, and the script versions moved', () => {
  assert.match(src('index.html'), /<div id="weekRosterMount"><\/div>/);
  assert.match(src('nexus-core.js'), /renderWeekRosterTotal\(\);/);
  assert.ok(Number(/nexus-hours\.js\?v=(\d+)/.exec(src('index.html'))[1]) >= 9);
  assert.ok(Number(/nexus-core\.js\?v=(\d+)/.exec(src('index.html'))[1]) >= 33);
  assert.ok(!/closed_at/.test(src('nexus-hours.js').slice(src('nexus-hours.js').indexOf('weekRosterProjection'))), 'reads only existing columns');
});
console.log('\ntest-weekroster: all ' + n + ' tests passed');
