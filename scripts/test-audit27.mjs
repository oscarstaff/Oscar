// From the 27 Dec 2026 check: text typed by one person never runs as code on another person's screen, and our own server can send phone reminders.
import fs from 'node:fs'; import vm from 'node:vm'; import assert from 'node:assert/strict'; import { stripTypeScriptTypes as strip } from 'node:module';
const read = f => fs.readFileSync(f, 'utf8'), ui = read('nexus-ui.js'), slip = read('slip.html'), sd = read('showdown.html');
/* calendar: every place that puts an event's words on the page goes through esc() */
assert.match(ui, /esc\(String\(it\.title\|\|''\)/); assert.match(ui, /esc\(u\.label\)\+'<\/div>/); assert.match(ui, /' — '\+esc\(ev\.description\)/); assert.match(ui, /titleSafe = esc\(ev\.title/); assert.doesNotMatch(ui, /'\+u\.label\+'|\+it\.title\.replace/);
/* Slip: the lines on a receipt */
assert.match(slip, /esc\(\(li\.desc\|\|''\)\.toUpperCase\(\)\)/); assert.doesNotMatch(slip, /value="\$\{li\./);
/* battle game: the other player's name, status and log */
const nm = sd.match(/const theirName = (.*);\n/)[1], clean = n => vm.runInNewContext(nm, { pvp: { role: 'guest' }, b: { host_name: n } });
assert.equal(clean('<img src=x onerror=alert(1)>').includes('<'), false); assert.equal(clean("Asha O'Neil"), "Asha O'Neil"); assert.equal(clean(''), 'Opponent');
const lg = sd.match(/st\.log\.slice\(-30\)\.map\((.*)\);/)[1], f = vm.runInNewContext('(' + lg + ')'); assert.equal(f('<b>Asha</b> used <img src=x>'), '<b>Asha</b> used &lt;img src=x>'); assert.equal(f('<b onclick=x>'), '&lt;b onclick=x>');
/* reminders */
let H, subs, sentTo = []; globalThis.Deno = { env: { get: k => ({ SUPABASE_URL: 'x', SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_abcdefghijklmnop' }[k] || 'v') } };
globalThis.__s = h => { H = h; }; globalThis.__wp = { setVapidDetails() {}, sendNotification: async s => { sentTo.push(s.endpoint); } }; globalThis.__cc = () => ({ from: () => { const q = { select: () => q, eq: (c, v) => { q.v = v; return q; }, then: r => r({ data: subs.filter(s => !q.v || s.staff_name === q.v), error: null }) }; return q; } });
const E = await import('data:text/javascript;base64,' + Buffer.from(strip(read('scripts/edge/send-push.ts')).replace(/^import .*$/gm, '').replace(/^/, 'const serve=globalThis.__s,createClient=globalThis.__cc,webPush=globalThis.__wp;')).toString('base64'));
const tok = role => 'x.' + Buffer.from(JSON.stringify({ role })).toString('base64') + '.x'; subs = [{ id: 1, staff_name: 'Asha', endpoint: 'a' }, { id: 2, staff_name: 'Ben', endpoint: 'b' }];
const go = async (auth, body) => { sentTo = []; return (await H(new Request('https://x.test', { method: 'POST', headers: { Authorization: 'Bearer ' + auth }, body: JSON.stringify({ title: 'T', body: 'B', ...body }) }))).status; };
assert.equal(await go('sb_secret_abcdefghijklmnop', { staff_name: 'Asha' }), 200); assert.deepEqual(sentTo, ['a']); assert.equal(await go(tok('authenticated'), { staff_name: 'Ben' }), 200); assert.deepEqual(sentTo, ['b']);
for (const bad of [tok('anon'), 'sb_secret_abcdefghijklmnoq', 'sb_secret_', '', 'x']) { assert.equal(await go(bad, { staff_name: 'Asha' }), 401); assert.deepEqual(sentTo, []); }
assert.equal(await go(tok('authenticated'), {}), 400); assert.deepEqual(sentTo, []); assert.equal(E.allowed('Bearer ', ''), false);
console.log('27 Dec check: ok');
