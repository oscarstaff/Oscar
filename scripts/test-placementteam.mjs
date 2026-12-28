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
/* 28 Dec 2026: the Placement status itself is open to all staff for Yes, No and Done; Not decided stays with Placement and admins */
{ const st = read('pipeline/pl-students.js'), open = read('scripts/sql/placement-status-all-staff.sql'), f = st.slice(st.indexOf('const plcShown ='), st.indexOf('/* Choosing Not decided or No'));
  const c = vm.createContext({ ME: { admin: false, team: 'Enrolment', viewOnly: false }, LOCK: { vo: 'vo', placement: 'p' }, statusLabel: (a, b) => b }); vm.runInContext([line('const teamIs ='), line('const canPlc ='), core.slice(core.indexOf('const PLC_STATUS ='), core.indexOf('\n', core.indexOf('const PLC_STATUS =')))].join('\n') + '\n' + f, c); const Q = s => vm.runInContext(s, c), keys = e => Q('placementStatusField(' + JSON.stringify(e) + ').options.map(o => o.key).join()');
  const three = 'plc_interested,confirmed_no_plc,plc_done'; assert.equal(keys({ id: 'e', placement_status: 'plc_interested' }), three); assert.equal(Q('placementStatusField({ id: "e", placement_status: "plc_done" }).locked'), undefined); assert.equal(keys({ id: 'e' }), 'plc_nyc,' + three, 'what is saved still shows'); assert.equal(keys({}), 'plc_nyc,' + three, 'a new enrolment');
  c.ME.team = 'Placement'; assert.equal(keys({ id: 'e', placement_status: 'plc_done' }), 'plc_nyc,' + three); c.ME.viewOnly = true; assert.equal(Q('placementStatusField({ id: "e" }).locked'), 'vo');
  assert.match(open, /in \('plc_interested', 'confirmed_no_plc', 'plc_done'\) then return new/); assert.doesNotMatch(st, /Only the Placement team and admins can change the Placement status/); }
console.log('placement team only: ok');
