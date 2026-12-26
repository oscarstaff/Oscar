// Tests: placement work is for the Placement team and admins. No network.
import fs from 'node:fs'; import vm from 'node:vm'; import assert from 'node:assert/strict';
const read = f => fs.readFileSync(f, 'utf8'), core = read('pipeline/pl-core.js'), ui = read('pipeline/pl-ui.js'), sql = read('scripts/sql/placement-team-only.sql');
const line = a => { const i = core.indexOf(a); assert.ok(i >= 0, a); return core.slice(i, core.indexOf('\n', i)); };
const ctx = vm.createContext({ ME: { admin: false, team: '' } }); vm.runInContext([line('const teamIs ='), line('const canPlc ='), line('const PLC_WRITE =')].join('\n'), ctx); const R = s => vm.runInContext(s, ctx);
for (const [team, admin, ok] of [['Placement', false, true], ['placement ', false, true], ['Evershine', false, false], ['Processing', false, false], ['Enrolment', true, true], ['', false, false]]) { ctx.ME.team = team; ctx.ME.admin = admin; assert.equal(R('canPlc()'), ok, team + admin); }
const T = ['nex_placements', 'nex_batches', 'nex_batch_facilities', 'nex_facilities', 'nex_placement_requests', 'nex_placement_profile', 'nex_blacklist'];
for (const t of T) { assert.ok(R('PLC_WRITE').test(t) && R('PLC_WRITE').test(t + '?id=eq.1')); assert.ok(sql.includes('before insert or update or delete on public.' + t + ' ')); assert.ok(sql.includes('alter policy ' + t + '_del')); }
for (const t of ['nex_logbook_handouts', 'nex_logbook_receipts?id=eq.1', 'nex_enrolment_docs', 'nex_class_bookings', 'nex_placement_doc_mail', 'nex_enrolments']) assert.ok(!R('PLC_WRITE').test(t), t + ' stays open');
assert.ok(R('PLC_WRITE').test('rpc/nex_placement_unassign') && R('PLC_WRITE').test('rpc/nex_aged_care_rollover') && !R('PLC_WRITE').test('rpc/nex_placement_min_paid'));
assert.ok(core.indexOf('PLC_WRITE.test(path) && !canPlc()') > 0); assert.ok(!/data-lb/.test(ui.slice(ui.indexOf('const PLC_BTN'), ui.indexOf('let plcWatch'))), 'Logbook collected is for anyone');
assert.match(sql, /pg_trigger_depth\(\) <= 1/); assert.match(read('.github/workflows/check.yml'), /test-placementteam\.mjs/);
console.log('placement team only: ok');
