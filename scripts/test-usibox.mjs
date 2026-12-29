// Tests: the USI box in Edit personal details (pl-ui.js usiSay). Made-up USIs, no network.
import fs from 'node:fs'; import vm from 'node:vm'; import assert from 'node:assert/strict';
const src = fs.readFileSync('pipeline/pl-ui.js', 'utf8'), ctx = {}; vm.createContext(ctx);
vm.runInContext(src.slice(src.indexOf('const USI_ABC'), src.indexOf('/* says how it is going')) + '\nthis.say = usiSay;', ctx); const say = ctx.say;
assert.deepEqual({ ...say(' testaaaa29 ') }, { v: 'TESTAAAA29', ok: true, say: 'Looks like a real USI.' }); assert.equal(say('TEST-AAAA 29').ok, true);
for (const x of ['TESTAAAB29', 'TSETAAAA29', 'TESTAAAA28']) assert.match(say(x).say, /not a real USI/, x);   /* one wrong, two swapped, wrong last: as in usi_check_tests.sql */
assert.equal(say('').ok, null); assert.match(say('TESTAAA').say, /^7 of 10/); assert.match(say('TESTAAAA299').say, /too many/); assert.match(say('TEST0AAA1I').say, /0 and 1 and I/); assert.match(say('TEST@AAA29').say, /Take out @/); for (const x of ['n/a', 'NA', 'none']) assert.match(say(x).say, /Leave this empty/);
let n = 0; for (const c of '23456789ABCDEFGHJKLMNPQRSTUVWXYZ') if (say('TESTAAAA2' + c).ok) n++; assert.equal(n, 1, 'only one last character is right');
const st = fs.readFileSync('pipeline/pl-students.js', 'utf8'); assert.match(st, /usiBind\(\$\('#f_usi', m\.el\)\)/); assert.match(st, /u\.ok === false && u\.v !== usiSay\(d\.usi\)\.v/); assert.match(fs.readFileSync('.github/workflows/check.yml', 'utf8'), /test-usibox\.mjs/);
console.log('test-usibox: all passed');
