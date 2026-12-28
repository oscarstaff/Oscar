// Makes the suburb list (vendor/au-suburbs.js) and the two postcode lists in scripts/sql/lead-outside-sydney.sql, so the app and the database always agree.
//   node scripts/build-suburbs.mjs <path to zipcodes.au.csv>
// The CSV is data/AU.zip in github.com/zauberware/postal-codes-json-xml-csv: GeoNames postcodes (https://www.geonames.org), CC BY 4.0. Unzip it outside this repo.
// Run it again, then run the SQL again, after any change below.
import fs from 'node:fs';

/* Greater Sydney is Sanny's own area: every postcode on his Sydney suburb list (LISTED), plus those his list leaves out whose places are mostly in the COUNCILS below (new suburbs, mostly).
   It ends at Penrith, Richmond, Berowra, Campbelltown and Heathcote. The three councils in OUTSIDE_COUNCILS are part of the ABS "Greater Sydney" but count as Outside Sydney here: take one off that list to bring it in. */
const LISTED = '2000,2006-2011,2015-2050,2052,2060-2077,2079-2080,2082,2084-2090,2092-2097,2099-2101,2103,2106-2107,2109-2122,2124-2138,2140-2148,2150-2166,2168,2170-2171,2175-2177,2190-2200,2203-2214,2216-2234,2558,2560,2564-2567,2570,2745,2747,2749-2751,2753,2756,2759-2761,2763,2765-2770';
const OUTSIDE_COUNCILS = ['Central Coast (NSW)', 'Blue Mountains', 'Wollondilly'];
const COUNCILS = new Set(['Bayside (NSW)', 'Blacktown', 'Blue Mountains', 'Burwood', 'Camden', 'Campbelltown (NSW)', 'Canada Bay', 'Canterbury-Bankstown', 'Cumberland', 'Fairfield', 'Georges River',
  'Hawkesbury', 'Hornsby', 'Hunters Hill', 'Inner West', 'Ku-ring-gai', 'Lane Cove', 'Liverpool', 'Mosman', 'North Sydney', 'Northern Beaches', 'Parramatta', 'Penrith', 'Randwick', 'Ryde',
  'Strathfield', 'Sutherland', 'Sydney', 'The Hills', 'Waverley', 'Willoughby', 'Wollondilly', 'Woollahra', 'Central Coast (NSW)'].filter(c => !OUTSIDE_COUNCILS.includes(c)));
/* the source puts these under the wrong council: 2058 is a North Sydney mail centre, 2309 (Dangar) is a Newcastle post office */
const FIX = { 2058: true, 2309: false };
const SKIP = new Set(['2890', '2891']);   /* defence and airport mail, not places */

const src = process.argv[2]; if (!src) { console.error('Give the path to zipcodes.au.csv'); process.exit(1); }
const [head, ...lines] = fs.readFileSync(src, 'utf8').trim().split(/\r?\n/), cols = head.split(','), at = k => cols.indexOf(k);
const rows = lines.map(l => { const c = l.match(/("[^"]*"|[^,]*)(?:,|$)/g).slice(0, cols.length).map(x => x.replace(/,$/, '')); if (c.length !== cols.length) throw new Error('Cannot read this line: ' + l); return { pc: c[at('zipcode')], place: c[at('place')].trim(), st: c[at('state_code')], council: c[at('province')], lat: Number(c[at('latitude')]), lng: Number(c[at('longitude')]) }; });

const listed = new Set(LISTED.split(',').flatMap(r => { const [a, b] = r.split('-').map(Number); return Array.from({ length: (b || a) - a + 1 }, (x, i) => a + i); }));
/* one answer per postcode: Greater Sydney when it is on the list, or most of its places are in one of the councils. 1000 to 1999 are Sydney post office boxes. */
const vote = new Map(); rows.forEach(r => { const v = vote.get(r.pc) || [0, 0]; v[COUNCILS.has(r.council) ? 0 : 1]++; vote.set(r.pc, v); });
const sydney = [], known = []; for (let n = 1000; n < 2000; n++) { sydney.push(n); known.push(n); }
for (const [pc, [yes, no]] of vote) { const n = Number(pc); if (pc[0] === '1' || SKIP.has(pc)) continue; known.push(n); if (listed.has(n) || (pc in FIX ? FIX[pc] : yes > no)) sydney.push(n); }
const runs = l => l.sort((a, b) => a - b).reduce((o, n) => { const p = o[o.length - 1]; if (p && p[1] === n - 1) p[1] = n; else o.push([n, n]); return o; }, []);
const S = runs(sydney), K = runs(known);

/* the picker: places people live in, so no post office box ranges (NSW 1xxx, VIC 8xxx, QLD 9xxx, ACT 02xx) and no mail or delivery centres */
const tidy = s => s.replace(/’/g, "'").replace(/\bMc([a-z])/g, (m, c) => 'Mc' + c.toUpperCase());
const by = new Map(); rows.forEach(r => { if (/^([189]|02)/.test(r.pc) || SKIP.has(r.pc) || /\b(?:[DMB]c|Po)$/.test(r.place)) return; const k = r.pc + r.st; if (!by.has(k)) by.set(k, new Set()); by.get(k).add(tidy(r.place)); });
const order = [...by].sort((a, b) => a[0] < b[0] ? -1 : 1).map(([k, p]) => [k, [...p].sort()]);
const list = [...by].sort((a, b) => a[0] < b[0] ? -1 : 1).map(([k, p]) => k + ':' + [...p].sort().join(',')).join('|');
if (/["\\]/.test(list)) throw new Error('A place name has a character that needs escaping.');
const words = r => r.map(([a, b]) => a === b ? a : a + '-' + b).join(',');
fs.writeFileSync('vendor/au-suburbs.js', '/* Australian suburbs and postcodes. Data: GeoNames (https://www.geonames.org), CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), shortened and tidied. Made by scripts/build-suburbs.mjs: do not edit by hand. Loaded on demand by pipeline/pl-suburb.js.\n   sydney: postcodes in Greater Sydney. known: every postcode. places: postcode and state, then its suburbs. */\n' +
  'window.AU_SUBURBS={sydney:"' + words(S) + '",\nknown:"' + words(K) + '",\nplaces:"' + list + '"};\n');

/* where each suburb is, for the aged care map: 11 digits a suburb (latitude south then longitude, to about 100 metres), in the same order as places. All zeros: not known. */
const where = new Map(); rows.forEach(r => { const k = r.pc + r.st + tidy(r.place); if (!where.has(k) && r.lat < -9 && r.lat > -45 && r.lng > 100 && r.lng < 160) where.set(k, String(Math.round(-r.lat * 1000)).padStart(5, '0') + String(Math.round(r.lng * 1000)).padStart(6, '0')); });
fs.writeFileSync('vendor/au-suburb-geo.js', '/* Where each suburb in vendor/au-suburbs.js is, in the same order. Data: GeoNames (https://www.geonames.org), CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), rounded. Made by scripts/build-suburbs.mjs: do not edit by hand. Loaded on demand by pipeline/pl-map.js. */\n' +
  'window.AU_SUBURB_GEO="' + order.map(([k, p]) => p.map(n => where.get(k + n) || '00000000000').join('')).join('') + '";\n');

const f = 'scripts/sql/lead-outside-sydney.sql', sql = fs.readFileSync(f, 'utf8'), multi = r => "'{" + r.map(([a, b]) => '[' + a + ',' + b + ']').join(',') + "}'";
const put = (s, name, r) => { const re = new RegExp("'\\{[^']*\\}'(?=::int4multirange then \\w+ +-- " + name + ')'); if (!re.test(s)) throw new Error(name + ' not found in ' + f); return s.replace(re, multi(r)); };
fs.writeFileSync(f, put(put(sql, 'Greater Sydney', S), 'every other known postcode', K));
console.log(by.size + ' postcodes with ' + [...by.values()].reduce((n, x) => n + x.size, 0) + ' suburbs; ' + sydney.length + ' postcodes in Greater Sydney, ' + known.length + ' known');
