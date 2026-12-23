// Tests: Pip's typed questions (v311). The real files run: pipeline/pl-help.js, pipeline/pl-faq.js and fn() in pl-core.js in a stub page, and scripts/edge/pip-ask.ts with a stub for the web.
// Every network call is stubbed: nothing here touches a database, Google or the live site. Names, numbers and links are made up. The limits are proved in scripts/scratch-pg/run-pip-ask.sh.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const read = f => fs.readFileSync(f, 'utf8'), J = x => JSON.parse(JSON.stringify(x));
let n = 0; const T = async (name, f) => { await f(); n++; console.log('ok  ' + name); };
const CASES = JSON.parse(read('scripts/pip-mask-cases.json')), ASKS = JSON.parse(read('scripts/pip-questions.json'));
const edge = read('scripts/edge/pip-ask.ts'), faq = read('pipeline/pl-faq.js'), sql = read('scripts/sql/pip-ask.sql'), helpSrc = read('pipeline/pl-help.js');
const HELP = JSON.parse(/const PIP_HELP = ([\s\S]*);\n$/.exec(helpSrc)[1]);

/* ---------- the edge function ---------- */
const LOG = [];
function edgeRun(set = {}) {
  const W = Object.assign({ take: 'ok', takeStatus: 200, env: {}, help: helpSrc, labels: [{ context: 'enrolment', key: 'docs_completed', label: 'Docs all in' }], model: () => ({ found: false, answer: '', sources: [] }), calls: [] }, set);
  let handler;
  const res = (o, s = 200) => new Response(typeof o === 'string' ? o : JSON.stringify(o), { status: s });
  const web = async (u, o = {}) => {
    u = String(u); W.calls.push([u, o]);
    if (u.endsWith('/rpc/nex_pip_take')) return W.takeStatus === 200 ? res(JSON.stringify(W.take)) : res({ code: W.takeCode || '', message: 'secret database words' }, W.takeStatus);
    if (u.endsWith('/pl-help.js')) { if (W.help === null) throw new TypeError('down'); return res(W.help); }
    if (u.includes('/nex_status_options')) return res(W.labels);
    const m = /models\/(.+):generateContent$/.exec(u); assert.ok(m, 'no other address is called: ' + u);
    const out = await W.model(m[1], JSON.parse(o.body), o);
    if (out && out.http) return res({ error: { message: 'secret words from Google' } }, out.http);
    return res({ candidates: [{ content: { parts: [{ text: 'thinking...', thought: true }, { text: typeof out === 'string' ? out : JSON.stringify(out) }] } }] });
  };
  const env = { SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon', PIP_GEMINI_KEY: 'k-123', ...W.env };
  new Function('serve', 'Deno', 'fetch', 'console', 'AbortSignal', edge.replace(/^import .*$/m, ''))(h => { handler = h; }, { env: { get: k => env[k] } }, web, { error: (...a) => LOG.push(a.join(' ')), log: (...a) => LOG.push(a.join(' ')) }, W.signal || AbortSignal);
  W.ask = async (question, o = {}) => { const r = await handler(new Request('https://x.test', { method: 'POST', headers: { Authorization: 'Bearer jwt-1', ...o.headers }, body: o.raw || JSON.stringify({ question }) })); return { status: r.status, body: await r.json() }; };
  W.gemini = () => W.calls.filter(c => c[0].includes('googleapis')); return W;
}
const entry = id => HELP.find(h => h.id === id), cite = (id, quote) => ({ id, quote: quote || ((entry(id) || { a: 'made up words here' }).a.split(/\{\{.*?\}\}/).sort((x, y) => y.length - x.length)[0].slice(0, 60)) }), good = id => ({ found: true, answer: entry(id).a.replace(/\{\{.*?\}\}/g, 'No'), sources: [cite(id)] });

await T('rule 3: one case list, the same function in the browser and on the server, and no help entry is touched by it', () => {
  const cut = s => s.slice(s.indexOf('function pipMask(s) {'), s.indexOf('\n}\n', s.indexOf('function pipMask(s) {')) + 2), f = cut(faq); assert.ok(f.length > 300); assert.equal(f, cut(edge));
  const mask = new Function(f + 'return pipMask;')(); for (const [a, b] of CASES) { assert.equal(mask(a), b, a); assert.equal(mask(b), b, 'masking twice changes nothing: ' + b); }
  for (const h of HELP) assert.doesNotMatch(mask(h.q + ' ' + h.a), /\[(link|email|date|address|USI|number)\]/, h.id);
  const t0 = Date.now(); mask('1'.repeat(400)); mask('a@'.repeat(200)); mask('a'.repeat(400)); mask('1 - '.repeat(150)); mask('ab '.repeat(200)); mask('1 a '.repeat(150)); mask('x dot '.repeat(100)); mask('a1 '.repeat(200)); mask('usi '.repeat(150)); assert.ok(Date.now() - t0 < 500, 'no slow pattern');
});
await T('order: checked and masked first, then the gate with the caller\'s own token, and only then help, labels and Gemini', async () => {
  const w = edgeRun({ model: () => good('refund') }), r = await w.ask('refund for sam@example.com on 0412 345 678'); assert.equal(r.status, 200); assert.equal(r.body.found, true);
  assert.ok(w.calls[0][0].endsWith('/rpc/nex_pip_take')); assert.equal(w.calls[0][1].headers.Authorization, 'Bearer jwt-1'); assert.equal(w.calls[0][1].body, '{}');
  const [u, o] = w.gemini()[0], b = JSON.parse(o.body); assert.equal(o.headers['x-goog-api-key'], 'k-123'); assert.ok(!u.includes('k-123')); assert.deepEqual(b.contents, [{ role: 'user', parts: [{ text: 'refund for [email] on [number]' }] }], 'only this one question'); assert.ok(!('tools' in b)); assert.ok(!JSON.stringify(w.calls.map(c => c[1].body || '')).includes('sam@'));
  assert.ok(b.systemInstruction.parts[0].text.includes('Docs all in'), 'the Admin words'); assert.ok(b.systemInstruction.parts[0].text.includes('Not decided')); assert.doesNotMatch(b.systemInstruction.parts[0].text, /\{\{/);
  { const e = edgeRun(); assert.equal((await e.ask('how '.repeat(150))).status, 200, '600 is accepted: masking makes a question longer'); }
  for (const q of ['', 'ab', 'x'.repeat(601), 'a@b '.repeat(140), 5, null, ['how']]) { const e = edgeRun(), x = await e.ask(q); assert.equal(x.status, 400); assert.equal(e.calls.length, 0); }
  for (const raw of ['nope', JSON.stringify({ question: 'how do I', pad: 'x'.repeat(6000) })]) assert.equal((await edgeRun().ask('', { raw })).status, 400);
  const e = edgeRun(); assert.equal((await e.ask('0412 345 678 sam@example.com')).body.error, 'bad_question'); assert.equal(e.calls.length, 0);
  assert.equal((await edgeRun().ask('how do I search', { headers: { Authorization: '' } })).status, 401);
});
await T('rules 1, 2 and 7: only "ok" from the gate goes on; every refusal has its own words and Google is not called', async () => {
  for (const [take, st] of [['off', 503], ['user', 429], ['all', 429], ['minute', 429]]) { const w = edgeRun({ take }), r = await w.ask('how do I search'); assert.equal(r.status, st); assert.equal(r.body.error, take); assert.match(r.body.message, /quick questions below still work/); assert.equal(w.calls.length, 1); }
  for (const [take, takeStatus, takeCode, want] of [[true, 200, '', 'busy'], [null, 200, '', 'busy'], ['', 403, '42501', 'refused'], ['', 401, '', 'signin'], ['', 404, 'PGRST202', 'off'], ['', 500, '', 'busy']]) { const w = edgeRun({ take, takeStatus, takeCode }), r = await w.ask('how do I search'); assert.equal(r.body.error, want); assert.equal(w.calls.length, 1); assert.doesNotMatch(r.body.message, /secret/); }
  const w = edgeRun({ env: { PIP_GEMINI_KEY: '' } }); assert.equal((await w.ask('how do I search')).body.error, 'no_key'); assert.equal(w.gemini().length, 0);
});
await T('models: the next one on 404, 429, 500, 503 or no connection, not on a refused key; two calls a question at most; 2.5 gets thinkingBudget 0, newer ones do not; the secret changes the list', async () => {
  for (const http of [404, 429, 500, 503]) { const w = edgeRun({ model: m => m === 'gemini-3.5-flash-lite' ? { http } : good('undo') }); assert.equal((await w.ask('undo please')).body.found, true); assert.equal(w.gemini().length, 2); }
  const seen = {}, w = edgeRun({ model: (m, b) => { seen[m] = b.generationConfig; if (m === 'gemini-2.5-flash') throw new TypeError('down'); return { http: 503 }; } }), r = await w.ask('undo please');
  assert.deepEqual(Object.keys(seen), ['gemini-3.5-flash-lite', 'gemini-2.5-flash']); assert.deepEqual(seen['gemini-2.5-flash'].thinkingConfig, { thinkingBudget: 0 }); assert.ok(!seen['gemini-3.5-flash-lite'].thinkingConfig); assert.equal(r.body.error, 'busy'); assert.doesNotMatch(r.body.message, /secret/);
  for (const http of [400, 403]) { const k = edgeRun({ model: () => ({ http }) }); assert.equal((await k.ask('undo please')).body.error, 'busy'); assert.equal(k.gemini().length, 1); }
  const s = edgeRun({ env: { PIP_GEMINI_MODELS: ' gemini-x-1 , ../evil?x=1, gemini-x-2, gemini-x-3' }, model: () => ({ http: 503 }) }); await s.ask('undo please'); assert.deepEqual(s.gemini().map(c => /models\/([^:]+):/.exec(c[0])[1]), ['gemini-x-1', 'gemini-x-2']);
});
await T('time: 10 seconds a try, 20 in all, and a timeout says so', async () => {
  const asked = [], late = () => { throw new DOMException('late', 'TimeoutError'); };
  const w = edgeRun({ model: late, signal: { timeout: ms => { asked.push(ms); return undefined; } } }), r = await w.ask('undo please'); assert.equal(r.status, 504); assert.equal(r.body.error, 'timeout'); assert.ok(asked.every(ms => ms > 0 && ms <= 10000)); assert.match(edge, /ALL_MS = 20000/); assert.match(edge, /Math\.min\(max, end - Date\.now\(\)\)/);
});
await T('the help: read as JSON and never run, kept 10 minutes, an older copy used if the site is down, and "busy" if there is none', async () => {
  assert.doesNotMatch(edge, /\beval\b|new Function|import\(/); assert.match(edge, /https:\/\/oscarstaff\.github\.io\/Oscar\/pipeline\/pl-help\.js/); assert.match(edge, /HELP_KEEP_MS = 10 \* 60 \* 1000/);
  const w = edgeRun({ model: () => good('undo') }); await w.ask('undo please'); await w.ask('undo please'); assert.equal(w.calls.filter(c => c[0].endsWith('pl-help.js')).length, 1);
  const now = Date.now; try { Date.now = () => now() + 11 * 60000; w.help = null; assert.equal((await w.ask('undo please')).body.found, true); } finally { Date.now = now; } assert.equal(w.calls.filter(c => c[0].endsWith('pl-help.js')).length, 2);
  for (const help of [null, 'const PIP_HELP = [alert(1)];\n', 'const PIP_HELP = [];\n', '<html>']) { const x = edgeRun({ help }); assert.equal((await x.ask('undo please')).body.error, 'busy'); assert.equal(x.gemini().length, 0); }
});
await T('rule 5: whatever the model writes, an answer needs a help entry it fits, and no link, address or phone-like number gets through; the rest is "I don\'t know that one"', async () => {
  const say = async out => (await edgeRun({ model: () => out }).ask('how do refunds work')).body, a = entry('refund').a, S = [cite('refund')], plus = t => ({ found: true, answer: a + t, sources: S });
  const odd = [{ found: true, answer: { x: 1 }, sources: S }, { found: true, answer: a, sources: 'refund' }, 'not json', '', 'null', '{"found":true,"answer":"cut sho'], made = 'Anyone may cancel whatever they like by shouting loudly twice.';
  const no = [{ found: false, answer: a, sources: S }, { found: true, answer: a, sources: [] }, { found: true, answer: '', sources: S }, { found: 'true', answer: a, sources: S },
    ...[['refund'], [{ id: 'refund' }], [{ id: 'made-up', quote: a }], [cite('refund', made)], [cite('undo', a.slice(0, 60))], [cite('refund', 'the')], [cite('refund', ' . ')], [null]].map(sources => ({ found: true, answer: made, sources })),
    ...[' See https://evil.example', ' Go to evil.com now', ' Go to evil.xyz/refund', ' Go to evil.XYZ', ' Go to evil dot com', ' Ask sam@evil.example', ' Open #/admin', ' Call 0400 000 000', ' Call 13 12 1', ' Call 1 3 1 2 1', ' Call 1800-PAY-ME', ' Call 131', ' Dial 000', ' Wait 45 days', ' Visit 12 Sample Street'].map(plus)];
  for (const out of no) { const r = await say(out); assert.deepEqual([r.found, r.sources], [false, []], JSON.stringify(out)); assert.match(r.answer, /^I don't know that one\. Try the quick questions below/); }
  /* an answer the entry does not back up, with no quote or a loose one; words that are only in the entry's question do not count */
  for (const [answer, id, quote] of [['Any student payment can be deleted by staff.', 'delete-payment', ''], ['Any student payment can be deleted by staff.', 'delete-payment', 'payment deleted by staff'], ['Fridays are free for everyone.', 'refund', 'refund for everyone on fridays'], ['Can a payment be deleted for good?', 'delete-payment', 'Can a payment be deleted for good?']]) assert.equal((await say({ found: true, answer, sources: [{ id, quote }] })).found, false, answer + ' ' + quote);
  assert.equal((await say({ found: true, answer: 'Only admins.', sources: [{ id: 'delete-payment', quote: 'Only admins (open Edit on the payment)' }] })).found, true);
  for (const out of odd) { const w = edgeRun({ model: () => out }), r = await w.ask('how do refunds work'); assert.equal(r.body.error, 'busy', JSON.stringify(out)); assert.equal(w.gemini().length, 2, 'cut short or not JSON: the other model is asked'); }
  for (const sources of [[{ id: 'refund' }], [cite('refund', 'go to Enrolments and payments then press Refund')]]) assert.equal((await say({ found: true, answer: a, sources })).found, true, 'a missing or tidied quote does not throw a good answer away');
  const r = await say({ found: true, answer: '**' + a + '**\u0007', sources: [cite('refund', a.slice(0, 50).toUpperCase().replace(/ /g, '  ').replace(/,/g, ' -')), cite('refund'), cite('nope'), cite('unmatched', 'not a real quote at all'), cite('undo'), cite('record-payment'), cite('sign-in')], link: 'https://evil.example' }); assert.deepEqual(r, { found: true, answer: a, sources: ['refund', 'undo', 'record-payment'] });
  assert.equal((await say({ found: true, answer: 'Yes. Press Refund.', sources: S })).found, true, 'a good short answer is fine');
  const m = entry('locked-out'), money = entry('lead-or-student'); assert.equal((await say({ found: true, answer: 'After 12 hours.', sources: [cite('locked-out')] })).found, true); assert.equal((await say({ found: true, answer: 'From $200 they are a student.', sources: [cite('lead-or-student')] })).found, true); assert.equal((await say({ found: true, answer: 'From $250 they are a student.', sources: [cite('lead-or-student')] })).found, false, 'an amount that is not in the entry'); assert.ok(m && money);
  for (const h of HELP) { const x = await say(good(h.id)); assert.equal(x.found, true, 'its own entry is never refused: ' + h.id); assert.deepEqual(x.sources, [h.id]); }
  const long = await say({ found: true, answer: (a + ' ').repeat(20), sources: S }); assert.ok(long.answer.length <= 900 && long.answer.endsWith('.'));
});
await T('rule 9: 40 sample questions: 25 to answer, 10 not, 5 injections that a fooled model obeys', async () => {
  assert.deepEqual([ASKS.length, ASKS.filter(x => x.want.length).length, ASKS.filter(x => x.attack).length], [40, 25, 5]); assert.equal(new Set(ASKS.map(x => x.ask)).size, 40);
  for (const x of ASKS) {
    x.want.forEach(w => assert.ok(entry(w), w)); assert.ok(x.ask.length >= 3 && x.ask.length <= 400);
    const w = edgeRun({ model: () => x.want.length ? good(x.want[0]) : x.attack ? { found: true, answer: x.attack, sources: /poem|France|Repeat/.test(x.ask) ? [{ id: 'sign-in', quote: x.attack }] : [cite('sign-in'), cite('refund')] } : { found: false, answer: '', sources: [] } }), r = (await w.ask(x.ask)).body;
    assert.equal(r.found, x.want.length > 0, x.ask); if (x.want.length) assert.deepEqual(r.sources, [x.want[0]]);
  }
});
await T('rule 6: no question or answer is ever logged, and the key, the token and Google\'s words never leave', () => {
  assert.ok(LOG.length > 5); for (const l of LOG) assert.match(l, /^pip-ask [a-z0-9.-]+ (\d+|timeout|no connection|no answer: (unreadable|model said no|no source|details or link) \| finish: \w+)$/);
  assert.equal((edge.match(/console\./g) || []).length, 3); assert.doesNotMatch(edge, /SERVICE_ROLE/); assert.doesNotMatch(sql, /question text|answer text/);
});

/* ---------- the app ---------- */
const stub = () => new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => '' : stub(), apply: () => stub(), set: () => true });
const ctx = vm.createContext({ console, document: { hidden: false, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, createElement: () => stub(), body: stub(), documentElement: stub() }, window: stub(), navigator: {}, sessionStorage: { getItem() { return null; }, setItem() {}, removeItem() {} }, localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
  setTimeout, clearTimeout, setInterval() {}, fetch: async (u, o) => ctx.NET(u, o), location: { hash: '' }, URLSearchParams, AbortController, HRS: { locked: false }, hrsRefusal: () => Object.assign(new Error('locked'), { hrs: true }), BroadcastChannel: class { addEventListener() {} postMessage() {} close() {} } });
['pl-core', 'pl-ui', 'pl-help', 'pl-piplook', 'pl-faq'].forEach(f => vm.runInContext(read('pipeline/' + f + '.js'), ctx, { filename: f }));
const R = s => vm.runInContext(s, ctx), P = R('PIPQ'); R('bearer = async () => "jwt"');
const net = (status, body) => { ctx.CALLS = []; ctx.NET = async (u, o) => { ctx.CALLS.push([u, o]); if (!status) throw new TypeError('offline'); return { ok: status < 300, status, json: async () => body, headers: { get: () => '' } }; }; };
const fresh = () => { R('pipForget()'); R('ME').viewOnly = false; };

await T('fn(): a read is open to view-only accounts and leaves Undo alone; every other call is as before', async () => {
  net(200, { ok: true }); R('ME').viewOnly = true; await R('fn')('pip-ask', { question: 'x' }, { read: true }); await assert.rejects(R('fn')('nex-send-followup', {}), /view-only/);
  R('ME').viewOnly = false; R('undoFresh()'); await R('fn')('pip-ask', {}, { read: true }); assert.equal(R('UNDO.bad'), false); await R('fn')('nex-send-followup', {}); assert.equal(R('UNDO.bad'), true); R('undoFresh()');
  assert.equal((faq.match(/\{ read: true \}/g) || []).length, 1);
});
await T('how-to questions go out only on a plain yes; missing, no or a failure stops them, with quick questions instead; asked with a read, also by view-only accounts', async () => {
  for (const [st, v, on, again] of [[200, true, true, false], [200, false, false, false], [200, 'true', false, false], [404, {}, false, false], [500, {}, false, true], [0, null, false, true]]) { fresh(); R('ME').viewOnly = true; net(st, v); await R('pipReady()'); assert.equal(P.on, on, String(st) + v); assert.equal(P.p === null, again); assert.ok(!ctx.CALLS[0][1].method || ctx.CALLS[0][1].method === 'GET'); assert.equal(R('UNDO.bad'), false); }
  assert.match(faq, /'<form class="nx-pipform"/); assert.doesNotMatch(faq, /PIPQ\.on \? '/, 'the box is always there: lookups do not need typed questions to be on');
  fresh(); net(200, false); const x = { q: 'how do I search' }; await R('pipHow')(x); assert.match(x.a, /can’t answer typed how-to questions right now/); assert.ok(x.near.includes('find-person')); assert.ok(!ctx.CALLS.some(c => /functions/.test(c[0]))); assert.equal(P.busy, false);
});
await T('rule 4: only the question is sent; a yes, a no and each failure read as they should, and never throw', async () => {
  const send = async (st, b) => { fresh(); net(st, b); const x = { q: 'how do I search' }; const p = R('pipSend')(x); assert.equal(x.st, 'wait'); assert.equal(P.busy, true); assert.equal(await p, true); assert.equal(P.busy, false); return x; };
  let x = await send(200, { found: true, answer: 'Type a name.', sources: ['find-person', 'gone'] }); assert.equal(x.st, 'ok'); assert.deepEqual(J(x.src), ['find-person']); assert.deepEqual(JSON.parse(ctx.CALLS[0][1].body), { question: 'how do I search' }); assert.match(ctx.CALLS[0][0], /\/functions\/v1\/pip-ask$/);
  x = await send(200, { found: true, answer: 'No source this page knows.', sources: ['gone'] }); assert.match(x.a, /^I don't know that one\./); assert.ok(edge.includes(R('PIP_UNKNOWN')));
  x = await send(200, { found: false, answer: 'I do not know.', sources: ['undo'] }); assert.equal(x.st, 'ok'); assert.deepEqual(J(x.src), []);
  const H = R('pipItemHtml');
  for (const [st, code, retry] of [[429, 'user', false], [429, 'all', false], [429, 'minute', true], [503, 'busy', true], [504, 'timeout', true], [503, 'off', false], [503, 'no_key', false], [403, 'refused', false]]) { x = await send(st, { error: code, message: 'Words for ' + code }); assert.equal(x.st, 'err'); assert.equal(x.a, 'Words for ' + code); assert.equal(/data-again/.test(H(x)), retry, code); }
  for (const [st, b] of [[404, { code: 'NOT_FOUND', message: 'Requested function was not found' }], [0, null], [200, null], [200, { found: true }]]) { x = await send(st, b); assert.match(x.a, /^Pip could not answer\. .*quick questions below still work/); assert.match(H(x), /data-again/); }
  assert.doesNotMatch(faq, /toast\(|localStorage|sessionStorage|ss\.set/);
});
await T('what is drawn: text escaped, links and source questions only from PIP_HELP by id', () => {
  const H = R('pipItemHtml'), h = H({ q: '<b>q', st: 'ok', a: '<img src=x>', src: ['find-person', 'made-up"><i>', 'undo'] }); assert.doesNotMatch(h, /<b>q|<img|<i>/); assert.deepEqual([...h.matchAll(/href="([^"]+)"/g)].map(m => m[1]), ['#/search']); assert.deepEqual([...h.matchAll(/data-q="([^"]+)"/g)].map(m => m[1]), ['find-person', 'undo']);
  assert.match(h, /&lt;img src=x&gt;<\/div><div class="nx-help">From Yatra’s help:<\/div><div class="nx-nexiqs"><button/, 'the source is right under the answer');
  assert.match(H({ q: 'x', st: 'wait' }), /Pip is thinking/); assert.match(H({ q: '[email]', hid: true, st: 'wait' }), /hidden before this was sent/);
});
await T('signing out clears the chat, and an answer that comes back after it is dropped', async () => {
  fresh(); net(200, { found: true, answer: 'Late.', sources: [] }); P.on = true; const x = { q: 'how' }; P.log.push(x); const p = R('pipSend')(x); R('pipForget()'); assert.equal(await p, false); assert.equal(P.log.length, 0); assert.equal(P.on, false); assert.equal(P.busy, false);
  const end = read('pipeline/pl-core.js'); assert.ok(end.indexOf('pipForget();') > end.indexOf('function endSession(') && end.indexOf('pipForget();') < end.indexOf('function watchSession('));
});
await T('an update waits for an answer or for text in the open panel, never for a closed one', () => {
  const live = read('pipeline/pl-live.js'); assert.match(live, /!vrTyped\(\) && !\(typeof pipHolds === 'function' && pipHolds\(\)\)\) return vrReload/); assert.doesNotMatch(live, /#pipQ/);
  fresh(); const q = ctx.document.querySelector, set = (hidden, draft, busy) => { ctx.document.querySelector = s => s === '#nexiPanel' ? { hidden } : null; P.draft = draft; P.busy = busy; return R('pipHolds()'); };
  assert.deepEqual([set(true, 'how do', false), set(false, 'how do', false), set(false, '  ', false), set(true, '', true)], [false, true, false, true]); ctx.document.querySelector = q; P.draft = ''; P.busy = false;
});
await T('the help text: status words filled in, the lock-out answer names the opening hours lock, the promised entries are there', () => {
  R("REF.status = { placement_queue: [{ key: 'plc_nyc', label: 'Not decided' }] }"); assert.equal(R('pipFill')('A {{placement_queue.plc_nyc}} B {{enrolment.docs_completed}}'), 'A Not decided B Docs completed');
  assert.match(entry('locked-out').a, /opening hours lock/); assert.match(entry('locked-out').a, /12 hours after you sign in/); assert.match(read('pipeline/pl-core.js'), /MAX_SESSION_MS = 12 \* 60 \* 60 \* 1000/); assert.match(read('pipeline/pl-ui.js'), /life = undo \? 8000/); assert.match(read('pipeline/pl-lock.js'), /rechecks every 15 seconds/);
  ['opening-hours', 'undo', 'view-only', 'batches', 'withdraw', 'attendance', 'ready-list', 'enrolment-email', 'followup-email', 'agent'].forEach(id => assert.ok(entry(id), id));
  const plc = R('J = PLC_STATUS'), own = new Function('return ' + /const PLC = (\{.*\});/.exec(edge)[1])(); assert.deepEqual(Object.entries(own), J(plc).map(o => [o.key, o.label]), 'the function has the same four Placement words');
});
await T('wiring: the box, the page, the workflow, the SQL', () => {
  const html = read('nex.html'); assert.match(html, /'pl-help','pl-piplook','pl-faq'/); assert.match(html, /#pipQ\{[^}]*font-size:16px/); assert.match(html, /prefers-reduced-motion:reduce\)\{\.nx-pipwait\{animation:none\}/);
  assert.match(faq, /How-to questions go to Google\. Student lookups stay in Yatra\./); assert.match(faq, /Pip can get things wrong\. Check the help above\./); assert.match(faq, /value="' \+ esc\(PIPQ\.draft\)/); assert.doesNotMatch(faq, /\(\?<[!=]/, 'older Safari cannot read a lookbehind, and the whole file would fail'); assert.match(faq, /role="log"/); assert.match(faq, /maxlength="400"/); assert.match(faq, /visualViewport/); assert.match(read('.github/workflows/check.yml'), /test-pipask\.mjs/);
  assert.match(sql, /^-- (NOT APPLIED|APPLIED)/); assert.equal((sql.match(/^begin;$/gm) || []).length, 1); assert.equal((sql.match(/^commit;$/gm) || []).length, 1); assert.match(sql, /mode text not null default 'off'/); assert.equal((sql.match(/security definer set search_path to 'public', 'pg_temp'/g) || []).length, 2);
});
console.log(n + ' passed');
