// The aged care map (28 Dec 2026): the suburb search, the homes closest to it and the words copied for a student. Runs the real functions. No network, no browser. Made-up homes only.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const read = f => fs.readFileSync(f, 'utf8');
const win = {}; for (const f of ['au-suburbs', 'au-suburb-geo']) vm.runInNewContext(read('vendor/' + f + '.js'), { window: win });
const c = vm.createContext({ console, Promise, Map, Number, String, Math, Error, encodeURIComponent, location: { search: '?v=1' }, window: win, document: {}, esc: x => String(x), ico: () => '', $: () => null, $$: () => [] });
vm.runInContext(read('pipeline/pl-suburb.js') + '\n' + read('pipeline/pl-map.js'), c);
const r = s => vm.runInContext(s, c); r('sbUse(window.AU_SUBURBS); plGeoUse(window.AU_SUBURBS, window.AU_SUBURB_GEO)');
let n = 0; const t = (name, f) => { f(); n++; console.log('ok  ' + name); };
const at = q => { const s = r('sbSearch(' + JSON.stringify(q) + ')')[0]; c.S = s; return r('PL_NEAR.geo.get(plGeoKey(S))'); };
t('suburbs are where they should be, and nearly all have a place on the map', () => {
  for (const [q, lat, lng] of [['Kogarah', -33.966, 151.135], ['2560 campbelltown', -34.069, 150.812], ['Parramatta', -33.815, 151.003], ['Glenroy vic', -37.704, 144.93], ['Katoomba', -33.714, 150.311]]) { const p = at(q); assert.ok(p && Math.abs(p[0] - lat) < .03 && Math.abs(p[1] - lng) < .03, q + ' ' + p); }
  const all = r('SUB.rows.length'), have = r('SUB.rows.filter(x => PL_NEAR.geo.has(plGeoKey(x))).length'); assert.ok(have / all > .98, have + ' of ' + all);
  assert.throws(() => r('plGeoUse(window.AU_SUBURBS, window.AU_SUBURB_GEO.slice(11))'), /do not match/, 'two lists from different builds are never mixed');
});
t('distance', () => { assert.ok(Math.abs(r('plKm([-33.8688,151.2093],[-37.8136,144.9631])') - 713) < 5); assert.equal(r('plKmText(.4)'), 'under 1 km'); assert.equal(r('plKmText(3.6)'), 'about 4 km'); assert.equal(r('plKmText(3300.2)'), 'about 3,300 km'); });
c.F = [
  { id: 'a', name: 'Sample Lodge', address: '1 Example St', suburb: 'Bexley', lat: -33.95, lng: 151.128, active: true },
  { id: 'b', name: 'Closed Home', suburb: 'Kogarah', lat: -33.966, lng: 151.135, active: false },
  { id: 'c', name: 'No Pin Home', suburb: 'Kogarah', lat: null, lng: null, active: true },
  { id: 'd', name: 'Example Gardens', address: '2 Test Rd, Miranda NSW 2228', suburb: 'Miranda', lat: '-34.034', lng: '151.104', active: true },
  { id: 'e', name: 'Far Home', suburb: 'Carine, WA', lat: -31.854, lng: 115.777, active: true }
].concat(Array.from({ length: 6 }, (_, i) => ({ id: 'x' + i, name: 'Spare ' + i, suburb: 'Ryde', lat: -33.8, lng: 151.1 + i / 100, active: true })));
t('the closest homes: only ones still taking students and on the map, at most 5, never one far away', () => {
  const N = r('plClosest([-33.966,151.135], F)'); assert.equal(N.near.map(x => x.r.id).slice(0, 2).join(), 'a,d'); assert.equal(N.near.length, 5); assert.ok(!N.near.some(x => 'bce'.includes(x.r.id)));
  const P = r('plClosest([-16.92,145.77], F)'); assert.equal(P.near.length, 0); assert.ok(P.first && P.first.km > 60); assert.equal(r('plClosest([-33,151], [])').first, null);
});
t('the words for the student: names, addresses said once, distance, and that nothing is confirmed', () => {
  const T = r('plNearText("Kogarah NSW 2217", plClosest([-33.966,151.135], F).near.slice(0, 2))'); assert.match(T, /^Aged care homes closest to Kogarah NSW 2217:\n1\. Sample Lodge, 1 Example St, Bexley \(about 2 km\)\n2\. Example Gardens, 2 Test Rd, Miranda NSW 2228 \(about 8 km\)\n\n/);
  assert.match(T, /straight line/); assert.match(T, /not confirmed until our team tells you/);
  const u = r('plTrip("Kogarah NSW 2217", F[0])'); assert.match(u, /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&travelmode=transit&origin=Kogarah%20NSW%202217/);
});
t('the map measures itself again whenever its box changes size, and lets go of the old one', () => {
  const s = read('pipeline/pl-map.js'); assert.match(s, /new ResizeObserver\(fit\)/); assert.match(s, /PL_MAP_RO\.disconnect\(\)/); assert.match(read('.github/workflows/check.yml'), /test-facmap\.mjs/);
});
console.log(n + ' passed');
