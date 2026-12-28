// Tests: the support mailbox script (scripts/nex-mail-relay.gs) with and without attached files. Google's services are stand-ins; nothing is sent.
import fs from 'node:fs'; import vm from 'node:vm'; import assert from 'node:assert/strict';
const src = fs.readFileSync('scripts/nex-mail-relay.gs', 'utf8'), b64 = b => Buffer.from(b).toString('base64');
const run = (body, api) => {
  const sent = [], blob = (d, type, name) => ({ getBytes: () => Buffer.from(d), getContentType: () => type, getName: () => name });
  const c = { Utilities: { newBlob: blob, base64Encode: b64, base64EncodeWebSafe: b => Buffer.from(b).toString('base64url'), base64Decode: s => Buffer.from(s, 'base64'), getUuid: () => 'a-b' }, Session: { getEffectiveUser: () => ({ getEmail: () => 'me@example.com' }) }, MailApp: { getRemainingDailyQuota: () => 50 }, PropertiesService: { getScriptProperties: () => ({ getProperty: k => k === 'NEX_MAIL_KEY' ? 'k' : null }) }, ContentService: { MimeType: {}, createTextOutput: s => ({ setMimeType: () => s }) }, GmailApp: { sendEmail: (...a) => sent.push(a) } };
  if (api) c.Gmail = { Users: { Messages: { send: o => sent.push(Buffer.from(o.raw, 'base64url').toString()) } } };
  vm.createContext(c); vm.runInContext(src, c); return [JSON.parse(c.doPost({ postData: { contents: JSON.stringify({ key: 'k', to: 'r@example.com', subject: 'S', text: 'Hi', ...body }) } })), sent[0]];
};
const file = { name: 'Checklist.docx', type: 'application/x-test', data: b64('FILE') };
assert.deepEqual(run({ action: 'quota' }, true)[0], { ok: true, remaining: 50, files: true });
{ const [r, m] = run({}, true); assert.ok(r.ok); assert.match(m, /Content-Type: multipart\/alternative; boundary="nex_ab"\r\n\r\n--nex_ab\r\n/); assert.ok(!m.includes('mixed')); }
{ const [r, m] = run({ attachments: [file] }, true); assert.ok(r.ok); assert.match(m, /multipart\/mixed; boundary="nex_ab_mix"\r\n\r\n--nex_ab_mix\r\nContent-Type: multipart\/alternative; boundary="nex_ab"\r\n\r\n--nex_ab\r\n/); assert.match(m, /--nex_ab--\r\n--nex_ab_mix\r\nContent-Type: application\/x-test; name="Checklist\.docx"\r\nContent-Disposition: attachment; filename="Checklist\.docx"\r\nContent-Transfer-Encoding: base64\r\n\r\nRklMRQ==\r\n--nex_ab_mix--$/); fs.writeFileSync('/tmp/relay.eml', m); }
{ const [, a] = run({ attachments: [file] }, false); assert.equal(a[3].attachments[0].getName(), 'Checklist.docx'); assert.equal(run({}, false)[1][3].attachments, undefined); }
assert.equal(run({ attachments: Array(6).fill(file) }, true)[0].ok, false); assert.equal(run({ key: 'x' }, true)[0].error, 'Wrong key');
console.log('test-nexrelay: all passed');
