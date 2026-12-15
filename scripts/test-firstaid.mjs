// Tests for the First Aid and CPR page (pipeline/pl-firstaid.js): the seat count rule and the booking count wording.
// The real file is loaded into a node `vm` context with the page's helpers stubbed. Nothing touches the network.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const src = fs.readFileSync('pipeline/pl-firstaid.js', 'utf8');
const ctx = vm.createContext({ route() {}, console });
vm.runInContext(src + '\nthis.T = { faFree, faSeatLine, faBookingsText, faFiltLabel };', ctx);
const { faFree, faSeatLine, faBookingsText, faFiltLabel } = ctx.T;
const strip = h => h.replace(/<[^>]+>/g, '');
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok  ' + name); };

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

console.log('test-firstaid: all ' + n + ' tests passed');
