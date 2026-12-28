// "Write a fresh version" (v363): freshTake() in pipeline/pl-students.js and the edge function scripts/edge/nex-fresh-words.ts, run as it is with a pretend Google. Names are made up; nothing here uses a network.
import fs from 'node:fs'; import vm from 'node:vm'; import assert from 'node:assert/strict';
const read = f => fs.readFileSync(f, 'utf8'), stu = read('pipeline/pl-students.js'), cut = (a, b) => { const i = stu.indexOf(a), j = stu.indexOf(b, i); assert.ok(i > -1 && j > i, a); return stu.slice(i, j); };
let n = 0; const t = async (name, f) => { await f(); n++; console.log('ok  ' + name); };
const C = 'Certificate IV in Ageing Support', REF = { quals: [{ name: C }, { name: 'Certificate III in Individual Support (Ageing)' }] };
const freshTake = new Function('REF', cut("const FW_PHONE", "/* f: the follow-up itself") + '\nreturn freshTake;')(REF);
const S = { first_name: 'Robin', last_name: 'Example' }, sign = 'Best Regards,\nCasey\nOscars';
const DOCS = 'Thank you for providing the documents. However, to complete your documentation, we still require the following:\n\n• Passport\n• 100 points of ID', CLS = 'Your First Aid and CPR class has been booked for Tuesday 5 January.';
const OPEN = `I hope you are doing well. I just wanted to follow up regarding your enrolment for ${C}.`, CLOSE = 'Kindly send us the required documents. If you need any assistance, please contact us at 0481487715.';
const mail = [`Dear Robin,`, OPEN, DOCS, CLS, CLOSE, sign].join('\n\n'), sub = 'Follow Up on Remaining Documents: ' + C;

await t('only the subject, first line and last line go out, with the course and phone number taken out', () => {
  const x = freshTake(S, sub, mail); assert.deepEqual(x.send, { subject: 'Follow Up on Remaining Documents: [Course]', opening: 'I hope you are doing well. I just wanted to follow up regarding your enrolment for [Course].', closing: 'Kindly send us the required documents. If you need any assistance, please contact us at [Phone].' });
  assert.doesNotMatch(JSON.stringify(x.send), /Robin|Example|\d|Passport|Certificate|January|Casey/);
});
await t('the answer goes back with the real course and phone; everything in between is untouched', () => {
  const r = freshTake(S, sub, mail).put({ subject: 'Your documents: [Course]', opening: 'Quick note about [Course].', closing: 'Call [Phone] if you are stuck.' });
  assert.equal(r.subject, 'Your documents: ' + C); assert.equal(r.body, ['Dear Robin,', `Quick note about ${C}.`, DOCS, CLS, 'Call 0481487715 if you are stuck.', sign].join('\n\n'));
  assert.throws(() => freshTake(S, sub, mail).put({ subject: 'x [Course]', opening: 'no course', closing: 'Call [Phone]' }), /did not come out right/);
});
await t('a line with a name, number, email, link, list or rule stays home; nothing safe means no button', () => {
  for (const bad of ['We spoke to Robin about this last week, all good.', 'You still owe us $500 for this course, thank you.', 'Write to someone@example.com about your enrolment please.', 'See www.example.com for more about your enrolment.', 'We still need these from you, thank you very much:', 'Please share the screenshot of the payment with our team.', 'If you do not want the placement, please reply and say so.']) {
    const x = freshTake(S, sub, ['Dear Robin,', bad, DOCS, CLOSE, sign].join('\n\n')); assert.equal(x.send.opening, '', bad); assert.ok(x.send.closing);
    assert.equal(freshTake(S, sub, ['Dear Robin,', bad, sign].join('\n\n')), null, bad);
  }
  assert.equal(freshTake(S, 'Robin, your documents', mail), null); assert.equal(freshTake(S, 'You owe $500', mail), null);
});
// ---- the edge function
const src = read('scripts/edge/nex-fresh-words.ts').replace(/^import .*$/m, '').replace(/^export /gm, '');
let handler, calls, google, gate = 'ok', env = { SUPABASE_URL: 'https://x.test', SUPABASE_ANON_KEY: 'anon', PIP_GEMINI_KEY: 'k' }, logs = [];
const ctx = vm.createContext({ serve: h => { handler = h; }, Deno: { env: { get: k => env[k] } }, Response, AbortSignal, DOMException, URL, Math, Date, console: { error: (...a) => logs.push(a.join(' ')) },
  fetch: async (u, o) => { calls.push([u, o]); if (/nex_pip_take/.test(u)) return gate === 'no' ? new Response('{"code":"42501"}', { status: 403 }) : new Response(JSON.stringify(gate)); return google(u, JSON.parse(o.body)); } });
vm.runInContext(src + '\nthis.cleanOut = cleanOut; this.cleanIn = cleanIn; this.HOUSE = HOUSE; this.houseVoice = houseVoice;', ctx);
const ask = async (b, jwt = 'me') => { calls = []; logs = []; const r = await handler(new Request('https://x.test', { method: 'POST', headers: jwt ? { Authorization: 'Bearer ' + jwt } : {}, body: JSON.stringify(b) })); return [r.status, await r.json()]; };
const says = o => async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(o) }] } }] }));
const W = freshTake(S, sub, mail).send, GOOD = { subject: 'Remaining Documents for Enrolment: [Course]', opening: 'We hope you are doing well. This is a follow up regarding your enrolment for [Course].', closing: 'Please send us the outstanding documents at your earliest convenience. If you require assistance, please do not hesitate to contact us at [Phone].' };

await t('a good answer comes back; Google gets only those three parts and no key goes in the address', async () => {
  google = says(GOOD); const [s, r] = await ask(W); assert.equal(s, 200); assert.deepEqual(r, { ok: true, ...GOOD });
  const [u, o] = calls[1]; assert.doesNotMatch(u, /key=/); assert.deepEqual(JSON.parse(JSON.parse(o.body).contents[0].parts[0].text), W); assert.equal(calls[0][1].headers.Authorization, 'Bearer me');
});
await t('a part that breaks a rule keeps the team\'s own words', async () => {
  for (const bad of ['Guaranteed jobs when you finish [Course] with our college.', 'You have 3 days left to finish your [Course] enrolment.', 'Go to evil.test/pay to finish [Course] today please.', 'Click below to finish [Course] with us, it is easy.', 'Dear friend, this is about your enrolment for [Course].', 'This is about your enrolment with our college, thanks.', 'Pay now for [Course], or your visa may be at risk.', 'About [Course], [Name], we have been waiting for you.']) {
    google = says({ ...GOOD, opening: bad }); const [s, r] = await ask(W); assert.equal(s, 200, bad); assert.equal(r.opening, W.opening, bad); assert.equal(r.closing, GOOD.closing);
  }
  google = says({ subject: 'x', opening: 'no', closing: 'no' }); assert.equal((await ask(W))[0], 503); assert.equal(calls.length, 4, 'all three models were tried'); assert.ok(!logs.join().includes('enrolment'), 'the words are never logged');
  assert.equal(ctx.cleanOut('Please make the payment for [Course] \u2014 then we can go on.', 'A reminder to make the payment for [Course].', 5, 600), 'Please make the payment for [Course], then we can go on.');
});
await t('it has to sound like the team: their words only, no contractions, no new subject', async () => {
  for (const bad of ['Just popping in to see how things are coming along with [Course], whenever suits.', 'I am writing about your enrolment for [Course]. We\'ll be happy to help.', 'Hope you are well. I wanted to check if you are still interested in pursuing [Course].', 'This is another reminder to make the payment for your [Course].']) { google = says({ ...GOOD, opening: bad }); assert.equal((await ask(W))[1].opening, W.opening, bad); }
  const all = W.subject + W.opening + W.closing + ' interested payment hold'; for (const k of ['subject', 'opening', 'closing']) for (const x of ctx.HOUSE[k]) { assert.ok(ctx.cleanIn(x, 600), x); assert.ok(ctx.houseVoice(x, all), x); }
  google = says(GOOD); await ask(W); const sys = JSON.parse(calls[1][1].body).systemInstruction.parts[0].text; assert.match(sys, /Kindly send us the required documents at your earliest convenience/); assert.match(sys, /please do not hesitate to contact us/); assert.match(sys, /lean on these/);
});
await t('details, the gate, the key and the sign-in', async () => {
  google = says(GOOD);
  for (const b of [{ ...W, opening: 'Call Robin on 0400 000 000 about [Course] please.' }, { ...W, opening: 'Email someone@example.com about it please.' }, { ...W, closing: '' , opening: '' }, { ...W, subject: 5 }, null]) { const [s, r] = await ask(b); assert.equal(s, 400); assert.equal(r.error, 'bad_words'); assert.equal(calls.length, 0); }
  for (const [g, s] of [['off', 503], ['user', 429], ['all', 429], ['minute', 429], ['no', 403]]) { gate = g; assert.equal((await ask(W))[0], s, g); assert.equal(calls.length, 1, 'Google is not called'); } gate = 'ok';
  assert.equal((await ask(W, ''))[0], 401); env.PIP_GEMINI_KEY = ''; assert.equal((await ask(W))[1].error, 'no_key'); env.PIP_GEMINI_KEY = 'k';
  let k = 0; google = async () => ++k === 1 ? new Response('{}', { status: 429 }) : says(GOOD)(); assert.equal((await ask(W))[0], 200, 'the second model steps in');
});
await t('wiring: 4th follow-up on, only for those it is switched on for, staff text is never replaced without asking', () => {
  assert.match(stu, /const fw = step >= 4 && freshTake\(s, pv\.subject, pv\.body\);\n  if \(fw\) api\('rpc\/nex_pip_state'\)/); assert.match(stu, /if \(on !== true \|\| m\.gone \|\| sending\) return;/); assert.match(stu, /confirmBox\('Replace what you typed\?'/); assert.match(read('.github/workflows/check.yml'), /test-freshwords\.mjs/);
});
console.log(n + ' passed');
