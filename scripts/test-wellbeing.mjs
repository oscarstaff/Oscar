// The wellbeing popup shows at most once every 2 days, whichever type, on any device.
import { readFileSync } from 'fs';
import assert from 'assert/strict';
const src = readFileSync(new URL('../nexus-wellbeing.js', import.meta.url), 'utf8');
const H = 3600000, now = Date.now(), day = n => new Date(now - n * 24 * H).toISOString().slice(0, 10);
async function run({ log = [], store = {}, late = 4, at = '09:30' } = {}) {
  const drawn = [], posts = [], ls = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } };
  const get = async t => (t === 'wellbeing_popup_log' ? log : t === 'roster_shifts' ? Array.from({ length: late }, (_, i) => ({ shift_date: day(i + 2), start_time: '09:00' })) : t === 'clock_log' ? Array.from({ length: late }, (_, i) => ({ ts: day(i + 2) + 'T' + at + ':00+11:00' })) : []);
  const f = new Function('me', 'window', 'document', 'localStorage', 'location', 'sbGet', 'sbPost', 'drawn', src + "\nconst real = _wbRender; _wbRender = function (h, n) { drawn.push(h.key); _wbMarkShown(n); }; return { checkWellbeing, wbTooSoon };");
  const o = f('Robin Sample', {}, { getElementById: () => null }, ls, { search: '', hash: '' }, get, async () => posts.push(1), drawn);
  await o.checkWellbeing(); return { drawn, store, o };
}
const ago = h => [{ shown_at: new Date(now - h * H).toISOString() }];
assert.deepEqual((await run()).drawn, ['late_some'], 'never shown: it shows');
assert.deepEqual((await run({ log: ago(1) })).drawn, [], 'a new browser with nothing kept: the log stops it');
assert.deepEqual((await run({ log: ago(47) })).drawn, []); assert.deepEqual((await run({ log: ago(49) })).drawn, ['late_some']);
const a = await run(); assert.deepEqual((await run({ store: a.store })).drawn, [], 'the log could not be read: the browser copy stops it');
assert.deepEqual((await run({ late: 1 })).drawn, []); assert.equal(a.o.wbTooSoon(null, null, now), false);
assert.deepEqual((await run({ late: 2, at: '10:00' })).drawn, [], 'an hour late twice is not enough'); assert.deepEqual((await run({ late: 3, at: '10:00' })).drawn, ['late_a_lot'], 'three times is');
console.log('wellbeing popup: ok');
