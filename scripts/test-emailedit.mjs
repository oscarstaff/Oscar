// Tests: the record of edited follow-up emails (pl-emails.js, nex-send-followup.ts). Made-up wording, no network.
import fs from 'node:fs'; import vm from 'node:vm'; import assert from 'node:assert/strict';
const read = f => fs.readFileSync(f, 'utf8'), js = read('pipeline/pl-emails.js'), ts = read('scripts/edge/nex-send-followup.ts'), sql = read('scripts/sql/email-edit-record.sql');
const a = js.indexOf('const fmLines ='), b = js.indexOf('function fmOpen('); assert.ok(a > 0 && b > a);
const ctx = vm.createContext({ esc: x => String(x) }); vm.runInContext(js.slice(a, b).replace(/const /g, 'var '), ctx);
const st = o => { ctx.o = o; return vm.runInContext('fmState(o)', ctx); }, O = 'Dear Test,\n\n1) Passport\n\n2) Visa copy\n\n3) Resume\n\nRegards', S = { subject: 'Hi', orig_subject: 'Hi', orig_body: O };
assert.equal(st({ body: O }), 'none'); assert.equal(st({ ...S, body: O }), 'same'); assert.equal(st({ ...S, body: O.replace(/\n\n/g, '\r\n') + '  ' }), 'same', 'spaces and empty lines are not an edit');
const cut = O.replace('1) Passport\n\n2) Visa copy\n\n', ''); assert.equal(st({ ...S, body: cut }), 'edited'); assert.equal(st({ ...S, subject: 'Hello', body: O }), 'edited');
ctx.p = [O, cut]; assert.equal(vm.runInContext('JSON.stringify(fmDiff(p[0], p[1]))', ctx), JSON.stringify([[' ', 'Dear Test,'], ['-', '1) Passport'], ['-', '2) Visa copy'], [' ', '3) Resume'], [' ', 'Regards']]));
ctx.p = ['a\nb', 'a\nc\nb']; assert.equal(vm.runInContext('JSON.stringify(fmDiff(p[0], p[1]))', ctx), '[[" ","a"],["+","c"],[" ","b"]]');
assert.match(ts, /sig: await draftSig\(studentId, String\(step\), d\.subject, d\.body\)/); assert.match(ts, /orig_body: shown \? b\.orig_body : d\.body/, 'an unsigned original from a browser is never saved'); assert.match(ts, /b\.sig === await draftSig\(/);
assert.match(sql, /revoke insert, update, delete, truncate on public\.nex_email_log from anon, authenticated/); assert.ok(sql.length);
assert.ok(Buffer.byteLength(ts) + Buffer.byteLength(read('scripts/edge/email-template.ts')) < 65536, 'both files must fit one deploy');
assert.match(js, /route\(\/\^\\\/sentemails\$\/, async \(\) => \{\n  if \(!ME\.hub\)/); assert.match(read('.github/workflows/check.yml'), /test-emailedit\.mjs/);
console.log('edited emails: ok');
