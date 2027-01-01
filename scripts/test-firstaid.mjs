// Tests for the First Aid and CPR page (pipeline/pl-firstaid.js): the seat count rule and the booking count wording.
// The real file is loaded into a node `vm` context with the page's helpers stubbed. Nothing touches the network.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const src = fs.readFileSync('pipeline/pl-firstaid.js', 'utf8');
const ctx = vm.createContext({ route() {}, console, VS: { ready: false }, PS: { ready: true }, ME: {}, PS_COURSE: [{ id: 'full', label: 'Full course' }, { id: 'class_only', label: 'Class only' }], bkOff: s => s === 'cancelled', esc: v => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'), ctCols: () => 'nex_students(id,first_name,deleted_at,email2)', ctRec: x => { let r = x && x.nex_students; if (Array.isArray(r)) r = r[0]; return r && !r.deleted_at ? r : null; } });
ctx.vsIs = s => !!(s && s.class_visitor);
vm.runInContext(src + '\nthis.T = { faFree, faSeatLine, faBookingsText, faFiltLabel, faQsTone, faPpTone, bkAgentId, fbCols, renText, REN_OPTS, bkWhyTag, renTicksHtml };', ctx);
const { faFree, faSeatLine, faBookingsText, faFiltLabel, faQsTone, faPpTone, bkAgentId, fbCols } = ctx.T;
const strip = h => h.replace(/<[^>]+>/g, '');
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok  ' + name); };

t('renewal bookings say what they are for; an old one that never said gets a button', () => {
  const { renText, bkWhyTag, renTicksHtml } = ctx.T, R = { kind: 'renewal' }, F = { kind: 'full' };
  assert.equal(renText(['cpr']), 'CPR'); assert.equal(renText(['first_aid', 'cpr']), 'First Aid + CPR'); assert.equal(renText(['first_aid', 'cpr', 'manual', 'signature']), 'First Aid + CPR, Manual Handling, Signature'); assert.equal(renText(['cpr', 'signature']), 'CPR, Signature'); assert.equal(renText(['signature']), 'Signature');
  assert.equal(strip(bkWhyTag(R, { id: 'b1', sections: ['signature'] })), 'Signature'); assert.match(bkWhyTag(R, { id: 'b1', name: '"><img src=x>', sections: null }), /data-why="b1"/); assert.doesNotMatch(bkWhyTag(R, { id: 'b1', name: '"><img src=x>' }), /<img/); assert.doesNotMatch(bkWhyTag(R, { id: 'b1', status: 'cancelled' }), /data-why/);
  const s = t => ({ id: 'b2', nex_students: { id: 's', course_type: t } }); assert.equal(bkWhyTag(F, s('full')), '', 'an ordinary student has no tag'); assert.equal(bkWhyTag(F, s(null)), '', 'nothing asked on the list'); assert.equal(strip(bkWhyTag(F, { id: 'b4', nex_students: { id: 's', class_visitor: true } })), 'Class only'); assert.equal(strip(bkWhyTag(F, s('class_only'))), 'Class only'); assert.equal(bkWhyTag(F, { id: 'b3' }), '', 'no profile: nowhere to keep it'); assert.equal(bkWhyTag(F, { ...s(null), booking_type: 'agent_group' }), '');
  ctx.ME.viewOnly = true; assert.doesNotMatch(bkWhyTag(R, { id: 'b1' }), /<button/); ctx.ME.viewOnly = false;
  assert.match(renTicksHtml(['first_aid', 'cpr']), /data-ren="fa_cpr" checked/); assert.doesNotMatch(renTicksHtml(['first_aid', 'cpr']), /data-ren="cpr" checked/); assert.doesNotMatch(renTicksHtml(null), /checked/);
});
t('class done: a renewal still counts, someone who only comes to sign does not', () => {
  const c = fs.readFileSync('pipeline/pl-classes.js', 'utf8'), f = new Function(c.slice(c.indexOf('const BK_NEED_ALL'), c.indexOf('/* The class booking shown in the people list')) + 'return classDoneFor;')(), b = (sections, status = 'booked') => [{ status, sections, nex_class_sessions: { kind: 'renewal' } }];
  assert.equal(f('full', b(['signature'])), false); assert.equal(f('full', b(['cpr', 'signature'])), true); assert.equal(f('full', b(null)), true); assert.equal(f('full', b(null, 'cancelled')), false); assert.equal(f('fcpr_mh', b(['first_aid', 'cpr', 'manual'], 'attended')), false);
});
// Free seats are seats minus live bookings. A seat number (where someone sits) is separate and never changes the count.
t('one booking in 50 seats leaves 49 free', () => assert.equal(faFree(50, 1), 49));
t('no bookings: every seat is free', () => assert.equal(faFree(50, 0), 50));
t('a full class has none free', () => assert.equal(faFree(50, 50), 0));
t('more bookings than seats never shows a negative', () => assert.equal(faFree(50, 53), 0));
t('missing seats counts as none', () => { assert.equal(faFree(undefined, 2), 0); assert.equal(faFree(null, 0), 0); });
t('the line reads "1 booked · 49 free"', () => assert.equal(strip(faSeatLine(50, 1)), '1 booked · 49 free'));
t('the line for a full class', () => assert.equal(strip(faSeatLine(30, 30)), '30 booked · 0 free'));

// the page uses the helper and no longer subtracts only the seated people
t('the class page does not count free seats from seat numbers', () => {
  assert.ok(!/cur\.seats\s*-\s*seated\.length/.test(src), 'free seats must not be seats minus seated people');
  assert.ok(/faSeatLine\(cur\.seats,\s*live\.length\)/.test(src), 'the summary line must use faSeatLine with the live bookings');
});

// count wording
t('1 booking, not "1 bookings"', () => assert.equal(faBookingsText(1, 1), '1 booking'));
t('many bookings', () => assert.equal(faBookingsText(5, 5), '5 bookings'));
t('none shown while filtering', () => assert.equal(faBookingsText(0, 4), '0 of 4 bookings'));
t('some shown while filtering', () => assert.equal(faBookingsText(2, 5), '2 of 5 bookings'));

// the Sort and filter label counts the choices that are on
t('filter label shows how many are on', () => { assert.equal(strip(faFiltLabel(0)), 'Sort and filter'); assert.equal(strip(faFiltLabel(2)), 'Sort and filter (2)'); });


// flag colours: quiz sent yes = blue, no = red; placement plan not set = grey, yes = blue, no = red, done = brown
t('quiz sent: yes is blue, no is red', () => { assert.equal(faQsTone(true), 'blue'); assert.equal(faQsTone(false), 'red'); assert.equal(faQsTone(null), 'red'); });
t('placement plan: not set grey, yes blue, no red, done brown', () => {
  assert.equal(faPpTone(null), 'grey'); assert.equal(faPpTone(undefined), 'grey'); assert.equal(faPpTone(''), 'grey');
  assert.equal(faPpTone('yes'), 'blue'); assert.equal(faPpTone('no'), 'red'); assert.equal(faPpTone('done'), 'brown');
});
t('the flags use the tone classes and the key explains them', () => {
  assert.ok(/faQsTone\(b\.quiz_sent\)/.test(src) && /faPpTone\(b\.placement_plan\)/.test(src), 'both flags take their tone');
  assert.ok(/f-grey">Not set/.test(src) && /f-brown">Done/.test(src), 'the key names every colour');
});

// an agent student shows an Agent tag in the list
t('the booking or the student can carry the agent', () => {
  assert.equal(bkAgentId({ agent_id: 'a1' }), 'a1');
  assert.equal(bkAgentId({ nex_students: { agent_id: 'a2' } }), 'a2');
  assert.equal(bkAgentId({ agent_id: 'a1', nex_students: { agent_id: 'a2' } }), 'a1');
  assert.equal(bkAgentId({ nex_students: { agent_id: null } }), null);
  assert.equal(bkAgentId({}), null);
  assert.equal(bkAgentId({ nex_students: { agent_id: 'a3', deleted_at: '2026-01-01' } }), null, 'an archived student record does not count');
  assert.equal(bkAgentId({ agent_id: 'a1', nex_students: { agent_id: 'a3', deleted_at: '2026-01-01' } }), 'a1');
});
t('the class bookings ask for the student agent, and the row draws an Agent tag', () => {
  assert.ok(/agent_id/.test(fbCols()), 'the select includes the student agent');
  assert.equal((src.match(/fbCols\(\)/g) || []).length, 3, 'every booking load uses fbCols');
  assert.ok(/nx-tag agent[^>]*>Agent' \+ \(nm \? '<span class="ag-n">: ' \+ esc\(nm\)/.test(src), 'the row has an Agent tag with the name');
  assert.ok(/nx-nameline' \+ \(FB_DUP\[b\.id\] \|\| b\.rescheduled_from \? ' wrap'/.test(src), 'a row with the Duplicate pill lets its tags wrap');
});
// removing a booking for good
t('remove: admins always; Evershine only while Booked and not passed; other teams and view-only never', () => {
  const c = vm.createContext({ route() {}, console, ME: { admin: false, viewOnly: false }, LOCK: { flag: 'team', vo: 'view only' }, team: 'Evershine', sydToday: () => '2026-12-24' });
  vm.runInContext('var teamIs = t => t === team;' + src + '\nthis.why = bkRemoveWhy;', c);
  const up = { class_date: '2026-12-24' }, past = { class_date: '2026-12-23' }, bk = { status: 'booked' }, at = { status: 'attended' };
  assert.equal(c.why(up, bk), ''); assert.match(c.why(up, at), /Only while it says Booked/); assert.match(c.why(up, { status: null }), /Only while/); assert.match(c.why(past, bk), /has passed/);
  c.team = 'Placement'; assert.equal(c.why(up, bk), 'team');
  c.ME.admin = true; assert.equal(c.why(past, at), ''); c.ME.viewOnly = true; assert.equal(c.why(up, bk), 'view only');
});
// a booking made by rescheduling says which day it came from
{ const cls = fs.readFileSync('pipeline/pl-classes.js', 'utf8'), cut = k => { const i = cls.indexOf(k); return cls.slice(i, cls.indexOf('\n}', i) + 2); };
  const c = vm.createContext({ Set, Map, Object, esc: x => String(x).replace(/</g, '&lt;'), fmtDate: d => 'D' + d, fmtDay: d => ({ dm: Number(d.slice(8)) + ' Dec' }), psChunks: async (ids, f) => f(ids), inList: x => '(' + x + ')', Q: [], sel: async (t, q) => { c.Q.push(q); if (c.bad) throw new Error('down'); return [{ id: 'old', nex_class_sessions: { class_date: '2026-12-22' } }]; } });
  vm.runInContext(cut('async function bkFromDays') + cut('function bkFromTag'), c);
  const plain = { id: 'a' }, moved = { id: 'b', rescheduled_from: 'old' }; await c.bkFromDays([plain]); assert.equal(c.Q.length, 0, 'nothing rescheduled, nothing asked');
  await c.bkFromDays([plain, moved]);
  t('a rescheduled booking has a tag with the day it came from; others have none', () => { assert.equal(c.bkFromTag(plain), ''); assert.equal(c.bkFromTag(null), ''); assert.match(c.bkFromTag(moved), /resched"[^>]*booked on D2026-12-22 first[^>]*>Rescheduled from 22 Dec</); });
  c.bad = true; const m2 = { id: 'c', rescheduled_from: 'x' }; await c.bkFromDays([m2]); t('the tag still shows when the old day cannot be read', () => assert.match(c.bkFromTag(m2), />Rescheduled</)); }
t('Confirmation: hidden until the column exists; Sent and Yes tick boxes; names are safe; view-only is locked', () => {
  vm.runInContext("fmtDT = d => 'T' + d; LOCK = { vo: 'View only' }; this.C = { cfOn, cfCell, cfCount, cfNext };", ctx); const { cfOn, cfCell, cfCount, cfNext } = ctx.C;
  const st = b => { const h = cfCell({ id: 'a', ...b }); return ['sent', 'yes'].filter(k => new RegExp('data-k="' + k + '" checked').test(h)).join('+'); };
  assert.equal(cfOn({ id: 'a' }), false); assert.equal(cfOn({ confirmed: null }), true); assert.equal(cfCount([{ id: 'a' }]), '');
  assert.equal(st({ confirmed: null }), ''); assert.equal(st({ confirmed: false }), 'sent'); assert.equal(st({ confirmed: true }), 'sent+yes', 'Yes means it was sent'); assert.equal(st({ confirmed: null, conf_sent: true }), 'sent', 'the email went from Yatra');
  assert.match(cfCell({ id: 'a', confirmed: null, conf_sent: true }), /data-k="sent" checked disabled/); assert.doesNotMatch(cfCell({ id: 'a', confirmed: null, conf_sent: true }), /data-k="yes" disabled/);
  assert.match(cfCell({ id: 'a', confirmed: true, confirmed_by: 'Asha' }), /Said yes, marked by Asha/); assert.match(cfCell({ id: 'a', confirmed: false, confirmed_by: 'Asha' }), /Confirmation sent, marked by Asha/);
  assert.equal(cfNext({ id: 'n', confirmed: null }, 'sent', true), false); assert.equal(cfNext({ id: 'n', confirmed: false }, 'sent', false), null); assert.equal(cfNext({ id: 'n', confirmed: true }, 'sent', false), null, 'clearing Sent clears both');
  assert.equal(cfNext({ id: 'n', confirmed: true }, 'yes', false), false, 'taking Yes back leaves Sent'); assert.equal(cfNext({ id: 'n', confirmed: null }, 'yes', true), true); assert.equal(cfNext({ id: 'n', confirmed: true }, 'yes', false), null, 'a wrong Yes taken back leaves it as it was');
  assert.doesNotMatch(cfCell({ id: 'a', name: '"><img src=x>', confirmed: null }), /<img/); assert.equal(cfCount([{ confirmed: true }, { confirmed: false }, { confirmed: null, conf_sent: true }, { confirmed: null }]), ' · 1 yes, 2 waiting for a reply, 1 not sent');
  assert.match(src, /if \(f && \(!document\.activeElement \|\| document\.activeElement === document\.body\)\) f\.focus/, 'a save never takes the keyboard away from what they are typing');
  ctx.ME.viewOnly = true; assert.equal((cfCell({ id: 'a', confirmed: null }).match(/ disabled/g) || []).length, 2); ctx.ME.viewOnly = false;
});
t('a seat can be taken back: a button beside the seat, only if it is still that seat, and Undo gives the same one', () => {
  assert.match(src, /data-unseat="' \+ b\.id/); assert.match(src, /'&seat_no=eq\.' \+ n, \{ seat_no: null \}/); assert.match(src, /'&seat_no=is\.null', \{ seat_no: n \}/); assert.match(src, /ME\.viewOnly \? '' : '<button type="button" class="nx-seatx"/);
});
console.log('test-firstaid: all ' + n + ' tests passed');
