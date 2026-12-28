// Emails the hub admins can edit (Yatra > Admin > Emails, table nex_email_templates). Used by nex-send-class-confirm, nex-send-placement-docs, nex-send-followup and nex-send-welcome;
// deployed next to index.ts in each of them as template.ts (= this file). A redeploy of one of those functions must include it.
// Safety: a template that cannot be read, or that etProblem refuses, is ignored and the built-in wording goes out, so a student always gets a proper email.
// @ts-nocheck
/* SHARED-EMAIL-START: this block is the same, letter for letter, in scripts/edge/email-template.ts and pipeline/pl-emails.js (scripts/test-emails.mjs checks it). Plain JavaScript on purpose. */
const ET_TAGS = {
  class_confirm: ['First name', 'Class date', 'Class time', 'Sections', 'Course and fee', 'Staff name'],
  placement_docs: ['First name', 'Year'],
  followup_1: ['First name', 'Course', 'Document request', 'Missing documents', 'Signature'],
  followup_2: ['First name', 'Course', 'Missing documents', 'Signature'],
  followup_3: ['First name', 'Course', 'Missing documents', 'Process', 'Signature'],
  followup_later: ['First name', 'Course', 'Subject line', 'Opening', 'Documents', 'Class update', 'Closing', 'Signature'],
  followup_pay_1: ['First name', 'Course', 'Application note', 'Fee details', 'Placement note', 'Signature'],
  followup_pay_2: ['First name', 'Course', 'Application note', 'Fee details', 'Placement note', 'Signature'],
  followup_pay_later: ['First name', 'Course', 'Application note', 'Fee details', 'Placement note', 'Signature'],
  welcome: ['First name', 'Staff name'],
  welcome_course: ['First name', 'Course', 'First step', 'Document list', 'Staff name']
};
/* what stops an email being used: '' = fine, otherwise { field, msg }. The page refuses to save it; the sender ignores it and uses the original wording. */
function etProblem(key, subject, body) {
  const ok = ET_TAGS[key], s = String(subject || '').trim(), b = String(body || '').trim();
  if (!ok) return { field: 'body', msg: 'This email is not known.' };
  if (s.length < 3) return { field: 'subject', msg: 'Write a subject.' };
  if (s.length > 150 || /[\r\n]/.test(s)) return { field: 'subject', msg: 'Keep the subject to one line, up to 150 characters.' };
  if (b.length < 20) return { field: 'body', msg: 'Write the email.' };
  const max = /^followup_/.test(key) ? 6000 : 8000;   /* a follow-up grows when its tags are filled, and is cut at 8,000 */
  if (b.length > max) return { field: 'body', msg: 'The email is too long. Keep it under ' + max.toLocaleString('en-AU') + ' characters.' };
  for (const [field, t] of [['subject', s], ['body', b]]) {
    for (const m of t.matchAll(/\[([^\[\]\n]*)\]/g)) if (ok.indexOf(m[1]) < 0) return { field, msg: '[' + m[1] + '] is not one of the tags for this email. Use the buttons to add a tag, or take the square brackets out.' };
    if (/[\[\]]/.test(t.replace(/\[[^\[\]\n]*\]/g, ''))) return { field, msg: 'A square bracket is missing its other half. Check your tags.' };
  }
  return '';
}
/* Tags become the student's details in one pass, so a detail can never bring in another tag. A line that is only an empty tag goes, and so does a paragraph with nothing left. */
function etFill(text, vals) {
  const put = t => t.replace(/\[([^\[\]\n]*)\]/g, (x, k) => (k in vals ? String(vals[k] == null ? '' : vals[k]) : x));
  return String(text || '').replace(/\r\n?/g, '\n').trim().split(/\n[ \t]*\n+/).map(p => p.split('\n')
    .filter(l => { const m = /^\s*\[([^\[\]\n]*)\]\s*$/.exec(l); return !(m && m[1] in vals && !String(vals[m[1]] || '').trim()); }).map(put).join('\n').trim()).filter(Boolean).join('\n\n');
}
const etSubject = (t, vals) => etFill(t, vals).replace(/\s+/g, ' ').trim().slice(0, 200);
/* **bold** marks are only for the styled copy */
const etPlain = t => String(t).replace(/\*\*([^*\n]+)\*\*/g, '$1');
const etEsc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/* Filled wording -> the styled copy. Blank line = new paragraph, "* " = bullet, "1. " = numbered, **words** = bold, web addresses become links. Nothing else: typed HTML is shown as text. */
function etHtml(text, key) {
  const inl = s => etEsc(s).replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>').replace(/https?:\/\/(?:(?!&quot;|&lt;|&gt;)[^\s<])+/g, w => { const u = w.replace(/[.,;:!?)]+$/, ''); return '<a href="' + u + '">' + u + '</a>' + w.slice(u.length); });
  const out = [];
  String(text).split(/\n{2,}/).forEach(p => {
    let run = [], kind = '', start = 1;
    const flush = () => {
      if (!run.length) return;
      out.push(kind === 'ul' ? '<ul style="margin:0 0 14px;padding-left:24px">' + run.map(l => '<li style="margin:0 0 4px">' + inl(l) + '</li>').join('') + '</ul>'
        : kind === 'ol' ? '<ol start="' + start + '" style="margin:0 0 14px;padding-left:24px">' + run.map(l => '<li style="margin:0 0 6px">' + inl(l) + '</li>').join('') + '</ol>'
        : '<p style="margin:0 0 14px">' + run.map(inl).join('<br>') + '</p>');
      run = [];
    };
    p.split('\n').forEach(l => {
      const u = /^\s*\* (.*)$/.exec(l), o = (/^followup_/.test(key) ? /^(\d{1,2})\) (.*)$/ : /^\s*(\d{1,2})[.)] (.*)$/).exec(l), k = u ? 'ul' : o ? 'ol' : 'p';
      if (k !== kind) { flush(); kind = k; if (o) start = Number(o[1]); }
      run.push(u ? u[1] : o ? o[2] : l);
    });
    flush();
  });
  const css = 'font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.5;color:#222222', logo = (f, w, alt) => '<p style="margin:14px 0 0"><img src="https://oscarstaff.github.io/Oscar/assets/' + f + '" width="' + w + '" alt="' + alt + '" style="display:block;width:' + w + 'px;max-width:100%;height:auto;border:0"></p>';
  const sc = logo('students-center-email-logo.png', 190, 'Students Center, Journey to Excellence');
  /* the class confirmation looks like an email typed by hand: no card, no colours, no picture from the web. The designed one went to spam while the same words sent by hand did not (25 Dec 2026). */
  if (key === 'class_confirm') return '<div style="' + css + '">' + out.join('\n') + '</div>';
  if (key === 'placement_docs') return '<div style="' + css + '">' + out.join('\n') + logo('otc-email-logo.png', 200, 'Oscars Training Centre') + '</div>';
  return '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f3f4f6;border-collapse:collapse"><tr><td align="center" style="padding:28px 12px"><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:100%;background-color:#ffffff;border:1px solid #e5e7eb;border-radius:8px;border-collapse:separate"><tr><td style="padding:32px 36px;' + css + ';text-align:left">' + out.join('\n') + sc + '</td></tr></table></td></tr></table>';
}
/* SHARED-EMAIL-END */
export { ET_TAGS, etFill, etHtml, etPlain, etProblem, etSubject };

/* the saved wording for one email, or null (use the built-in wording). get(path) reads the database the way the calling function does. */
export async function etLoad(get, key) {
  try {
    const r = (await get(`nex_email_templates?id=eq.${key}&select=subject,body`))[0];
    return r && !etProblem(key, r.subject, r.body) ? { subject: String(r.subject), body: String(r.body) } : null;
  } catch { return null; }
}
/* null when nothing is left once the tags are filled (a subject that is only an empty tag, say): the caller then uses the built-in wording */
export function etMake(tpl, key, vals) {
  const filled = etFill(tpl.body, vals), subject = etSubject(tpl.subject, vals);
  return subject && filled ? { subject, body: etPlain(filled), html: etHtml(filled, key) } : null;
}
/* the first name as it goes into an email: one word, nothing that could become a tag, bold, a link or HTML */
export const etFirst = (s) => String(s || "").replace(/[*\[\]<>:/\u0000-\u001f]/g, "").trim().split(/\s+/)[0].slice(0, 40);

/* "Send me a test": only a hub admin, only to their own email on file, never to a student. Returns [result, status].
   o: { SB, ANON, jwt, key, subject, body, mailUrl, mailKey, fromName, make(tpl) -> { subject, body, html } } */
export async function etTest(o) {
  const call = async (path, body) => {
    const r = await fetch(`${o.SB}/rest/v1/${path}`, { method: body ? "POST" : "GET", headers: { apikey: o.ANON, Authorization: `Bearer ${o.jwt}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    if (!r.ok) throw new Error("refused");
    return await r.json();
  };
  let uid = "";
  try { uid = String(JSON.parse(atob(o.jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).sub || ""); } catch { /* not a token */ }
  if (!/^[0-9a-f-]{36}$/i.test(uid)) return [{ error: "Please sign in again." }, 401];
  // the database checks the token's signature on each of these, so a made-up token gets no further
  const [hub, open, act, inn] = await Promise.all([call("rpc/is_current_user_hub_admin", {}), call("rpc/yatra_lock_ok", {}), call("rpc/nex_can_act", {}), call("rpc/nex_open", {})].map((p) => p.catch(() => false)));
  if (hub !== true) return [{ error: "forbidden", message: "Only hub admins can edit emails." }, 403];
  if (open !== true || act !== true || inn !== true) return [{ error: "yatra_closed", message: "Yatra is closed, locked or view-only for you right now, so nothing was sent." }, 403];
  const bad = etProblem(o.key, o.subject, o.body);
  if (bad) return [{ error: "bad_template", field: bad.field, message: bad.msg }, 400];
  const me = (await call(`staff_credentials?auth_uid=eq.${uid}&select=email`).catch(() => []))[0];
  const to = String((me && me.email) || "").trim();
  if (!/^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]{2,}$/.test(to) || /\.local$/i.test(to)) return [{ error: "no_email", message: "There is no email address on your staff profile, so the test has nowhere to go." }, 422];
  if (!o.mailUrl || !o.mailKey) return [{ error: "not_configured", message: "The mailbox for this email isn't connected." }, 503];
  const m = o.make({ subject: o.subject, body: o.body });
  if (!m || !m.subject || !m.body) return [{ error: "bad_template", field: "body", message: "There is nothing left to send once the tags are filled in. Add some words of your own." }, 400];
  const r = await fetch(o.mailUrl, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, redirect: "follow", body: JSON.stringify({ key: o.mailKey, to, subject: ("Test: " + m.subject).slice(0, 200), text: m.body, html: m.html, fromName: o.fromName, attachments: o.files }) });
  let j = null; try { j = JSON.parse(await r.text()); } catch { /* not json */ }
  if (j && j.error === "daily_limit") return [{ error: "daily_limit", message: "This mailbox has reached its daily sending limit. Try the test again tomorrow." }, 429];
  if (!r.ok || !j || j.ok !== true) return [{ error: "mail_failed", message: "The mailbox did not accept the test email." }, 502];
  return [{ ok: true, sent: true, to }, 200];
}
