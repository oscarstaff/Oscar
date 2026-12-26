/**
 * Payroll mail script (Google Apps Script): sends the offboarding emails from Oprs EMS.
 * Mail goes out from the Gmail account that owns this script and shows in its Sent folder. Replies come back to it.
 *
 * SETUP (once, signed in to the PAYROLL Gmail and no other account)
 * 1. script.google.com > New project. Name it "Payroll mail". Delete what is there, paste this whole file, Save.
 * 2. Project Settings (gear) > Script properties > Add: MAIL_KEY = a long random password (30 or more characters). Copy it for step 5.
 * 3. Back in the editor pick testSend at the top, press Run and allow the permissions. The payroll Gmail gets a test email from itself.
 * 4. Deploy > New deployment > Web app. Execute as: Me. Who has access: Anyone. Deploy, then copy the Web app URL (it ends in /exec).
 * 5. Supabase > Edge Functions > Secrets: NEX_MAIL5_URL = that URL, NEX_MAIL5_KEY = the password from step 2.
 *
 * "Anyone" only means the address can be reached: nothing is sent without the key. Never put the key in chat or in the repo.
 * After changing this file: Deploy > Manage deployments > pencil > New version (the URL stays the same).
 */

var EMAIL_RE_ = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]{2,}$/;

function doPost(e) {
  try {
    var props = PropertiesService.getScriptProperties();
    var secret = props.getProperty('MAIL_KEY');
    if (!secret) return out_({ ok: false, error: 'MAIL_KEY is not set in Script properties' });

    var p = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (!p.key || !safeEq_(String(p.key), String(secret))) return out_({ ok: false, error: 'Wrong key' });

    /* how many emails can this mailbox still send today? (YatraLine shows it and refuses to send at 0) */
    if (p.action === 'quota') return out_({ ok: true, remaining: quotaLeft_() });

    var to = String(p.to || '').trim();
    if (!EMAIL_RE_.test(to)) return out_({ ok: false, error: 'Invalid recipient' });
    var subject = String(p.subject || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 200);
    var text = String(p.text || '').replace(/\r\n/g, '\n').slice(0, 8000);
    if (!subject || !text) return out_({ ok: false, error: 'Subject and text are required' });
    if (quotaLeft_() === 0) return out_({ ok: false, error: 'daily_limit', remaining: 0 });

    var reply = String(p.replyTo || '').trim();
    var fromName = String(p.fromName || 'Oscars Training Centre').replace(/[\r\n"<>]+/g, ' ').trim().slice(0, 80);
    var alias = String(props.getProperty('MAIL_FROM') || '').trim();

    var html = p.html ? String(p.html).slice(0, 60000) : '';   // optional ready-made HTML (the enrolment email); without it the text is turned into simple HTML
    send_({ to: to, subject: subject, text: text, html: html, replyTo: EMAIL_RE_.test(reply) ? reply : '', fromName: fromName, fromAddr: EMAIL_RE_.test(alias) ? alias : '' });
    return out_({ ok: true, remaining: quotaLeft_() });
  } catch (err) {
    return out_({ ok: false, error: String(err && err.message ? err.message : err).slice(0, 200) });
  }
}

// Send through the Gmail API (advanced service) when it is added, otherwise GmailApp.
// The email goes out as plain text plus an HTML copy. Gmail hard-wraps plain text at about 70
// characters, which looks narrow on a wide screen; the HTML copy flows to the full width.
function send_(m) {
  var html = m.html || toHtml_(m.text);
  if (typeof Gmail !== 'undefined' && Gmail.Users && Gmail.Users.Messages) {
    var from = m.fromAddr || Session.getEffectiveUser().getEmail();
    var bd = 'nex_' + Utilities.getUuid().replace(/-/g, '');
    var part = function (type, body) {
      return ['--' + bd, 'Content-Type: ' + type + '; charset=UTF-8', 'Content-Transfer-Encoding: base64', '', wrap_(Utilities.base64Encode(Utilities.newBlob(body).getBytes()))].join('\r\n');
    };
    var lines = [
      'From: ' + encWord_(m.fromName) + ' <' + from + '>',
      'To: ' + m.to,
      m.replyTo ? 'Reply-To: ' + m.replyTo : null,
      'Subject: ' + encWord_(m.subject),
      'MIME-Version: 1.0',
      'Content-Type: multipart/alternative; boundary="' + bd + '"',
      '',
      part('text/plain', m.text),
      part('text/html', html),
      '--' + bd + '--'
    ].filter(function (l) { return l !== null; });
    var raw = Utilities.base64EncodeWebSafe(Utilities.newBlob(lines.join('\r\n')).getBytes());
    Gmail.Users.Messages.send({ raw: raw }, 'me');
    return;
  }
  var o = { name: m.fromName, htmlBody: html };
  if (m.replyTo) o.replyTo = m.replyTo;
  if (m.fromAddr) o.from = m.fromAddr;
  GmailApp.sendEmail(m.to, m.subject, m.text, o);
}

// Plain text from Nex -> simple HTML: blank line = new paragraph, "* " lines = bullet list.
function toHtml_(text) {
  var esc = function (s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
  var out = text.split(/\n{2,}/).map(function (blk) {
    var ls = blk.split('\n');
    if (ls.every(function (l) { return /^\* /.test(l); })) {
      return '<ul style="margin:0 0 14px 20px;padding:0">' + ls.map(function (l) { return '<li style="margin:0 0 6px">' + esc(l.slice(2)) + '</li>'; }).join('') + '</ul>';
    }
    return '<p style="margin:0 0 14px">' + ls.map(esc).join('<br>') + '</p>';
  }).join('');
  return '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#222">' + out + '</div>';
}

// RFC 2047 encoded-word so accents, dashes and the like survive in names and subjects
function encWord_(s) {
  if (/^[\x20-\x7e]*$/.test(s)) return s;
  return '=?UTF-8?B?' + Utilities.base64Encode(Utilities.newBlob(s).getBytes()) + '?=';
}
function wrap_(b64) { return b64.replace(/(.{76})/g, '$1\r\n'); }

// Opening the URL in a browser just says it is alive.
function doGet() { return out_({ ok: true, service: 'payroll-mail', via: (typeof Gmail !== 'undefined') ? 'gmail-api' : 'gmailapp' }); }

// Run this once from the editor: sends a test email to yourself.
function testSend() {
  var me = Session.getEffectiveUser().getEmail();
  Logger.log('Emails this mailbox can still send today: ' + quotaLeft_());
  send_({ to: me, subject: 'Payroll mail test', text: 'If you can read this, the payroll mail script works.\n\nAccents and dashes: café – ok', replyTo: '', fromName: 'Oscars Training Centre', fromAddr: '' });
  Logger.log('Sent a test to ' + me);
}

function out_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

// constant-time compare
function safeEq_(a, b) {
  if (a.length !== b.length) return false;
  var r = 0;
  for (var i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

/* Emails this mailbox can still send today, or null when Google has not been given the permission yet (sending still works then). */
function quotaLeft_() {
  try { return MailApp.getRemainingDailyQuota(); } catch (err) { return null; }
}
