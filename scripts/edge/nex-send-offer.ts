// YatraLine: the New Year offer email for one lead, sent by a staff member from the Follow-ups card (Sanny, 28 Dec 2026). Same mailbox and design as nex-send-followup.
// POST { student_id, preview: true }  ->  { ok, to, subject, body, sig }      POST { student_id, subject, body, sig, orig_subject, orig_body }  ->  { ok, sent }
// Never automatic and never to a list: one press, one person, once. Checked here again, whatever the page shows:
// a lead (under $200 paid) with 4 follow-ups done by staff, not at a stage in OFF, not sent before, and only until ENDS (Sydney).
// It is marketing, so Australia's spam rules apply: the unsubscribe line has to stay in. Someone who unsubscribes is set to Not interested, which is one of the stages in OFF.
// The recipient is always the email on the record. Every read goes through the database's access rules with the caller's own token. Deploy with verify_jwt ON.
// KEEP IN STEP with pipeline/pl-students.js (NY_OFFER, nyOfferOk): scripts/test-offer.mjs checks it.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const SB = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const MAIL_URL = Deno.env.get("NEX_MAIL_URL") || "";
const MAIL_KEY = Deno.env.get("NEX_MAIL_KEY") || "";

export const KIND = "offer_ny2027", ENDS = "2027-01-31", NEED = 4, PAID_MAX = 200;
export const OFF = ["not_interested", "processed", "placement", "certificate_issued", "blended", "issue"];
export const SUBJECT = "Start your aged care course this January";
export const offerBody = (first: string, sign: string) => `Dear ${first || "Student"},

Wishing you a happy New Year from all of us at Oscars Training Centre!

If working in aged care or disability support is one of your plans for 2027, January is a good time to start. We have a New Year holiday offer on these nationally recognised courses:

* Certificate III in Individual Support (Ageing and Disability)
* Certificate IV in Ageing Support, with Medication
* Certificate IV in Disability Support

First Aid and CPR are included with every course.

The offer is open until 31 January 2027. If you are not sure which course suits you, tell us a little about your experience and we will help you choose.

To find out more or save your place, reply to this email or call us on 0481487715.

We hope to see you in class this year.

If you would rather not get offers from us, reply with "unsubscribe" and we will take you off the list.

${sign}`;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const EMAIL_RE = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]{2,}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function claimsOf(jwt: string): any {
  try { return JSON.parse(atob(jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))); } catch { return null; }
}

// what staff were shown, signed, so the log keeps Yatra's own wording next to what was sent
async function draftSig(...p: string[]) {
  const e = new TextEncoder(), k = await crypto.subtle.importKey("raw", e.encode(SERVICE), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign("HMAC", k, e.encode(JSON.stringify(p))))));
}
async function rest(path: string, jwt: string, init: RequestInit = {}, service = false) {
  const key = service ? SERVICE : ANON;
  const r = await fetch(`${SB}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: key,
      Authorization: `Bearer ${service ? SERVICE : jwt}`,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });
  const txt = await r.text();
  let data: any = null;
  try { data = txt ? JSON.parse(txt) : null; } catch { data = txt; }
  if (!r.ok) throw new Error((data && (data.message || data.hint)) || `Database error ${r.status}`);
  return data;
}

// Yatra lock check (yatra_lock_ok). True = go on. Only a missing function lets the call through; everything else fails closed.
async function yatraLockOk(jwt: string): Promise<boolean> {
  try {
    const r = await fetch(`${SB}/rest/v1/rpc/yatra_lock_ok`, {
      method: "POST",
      headers: { apikey: ANON, Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" },
      body: "{}",
    });
    const txt = await r.text();
    let data: any = null;
    try { data = txt ? JSON.parse(txt) : null; } catch { data = null; }
    if (r.status === 404 || (data && data.code === "42883")) return true;   // not installed yet
    if (!r.ok) return false;
    return data === true;
  } catch {
    return false;
  }
}

function clean(s: unknown, max: number) {
  return String(s ?? "").replace(/\r\n/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").slice(0, max);
}

const SIGN_TAIL = [
  "Student Centre Team",
  "Phone: 0481487715 / 0481487720",
  "Landline: 0295997373",
  "Email: support@studentscenter.com.au",
  "Secondary email: studentcentres2020@gmail.com",
  "Address: Suite 5/5 King St, Rockdale, NSW, 2216",
];
// the first name as it goes into an email: one word, nothing that could become a link or HTML
const etFirst = (s: unknown) => String(s || "").replace(/[*\[\]<>:/\u0000-\u001f]/g, "").trim().split(/\s+/)[0].slice(0, 40);
export function greetName(s: unknown): string {
  const t = String(s ?? "").trim(), w = /[@\d]/.test(t) ? "" : etFirst(t);
  return w && (w === w.toUpperCase() || w === w.toLowerCase()) ? w.toLowerCase().replace(/(^|[-'\u2019])(\p{L})/gu, (_x, a, b) => a + b.toUpperCase()) : w;
}
const firstNameOf = (s: string) => String(s || "").trim().split(/\s+/)[0].replace(/[\u0000-\u001f<>&"]/g, "").slice(0, 40);
const cleanSign = (s: unknown) => String(s || "").replace(/[\u0000-\u001f\u007f<>&"]/g, "").replace(/\s+/g, " ").trim().slice(0, 60);
async function signNameOf(staff: string, jwt: string): Promise<string> {
  try {
    const v = cleanSign(await rest("rpc/staff_sign_name", jwt, { method: "POST", body: JSON.stringify({ p_name: staff }) }));
    if (v) return v;
  } catch { /* function not there yet: fall back to the first name */ }
  return firstNameOf(staff);
}
export const signText = (sender = "") => ["Best Regards,", ...(sender ? [sender] : []), ...SIGN_TAIL].join("\n");
const MAPS = "https://www.google.com/maps/search/5+King+St,+Rockdale,+NSW,+2216";
const BLUE = "color:#1a56c4";
const LOGO_URL = "https://oscarstaff.github.io/Oscar/assets/students-center-email-logo.png";
const signHtml = (sender = "") => `<p style="margin:22px 0 0;color:#d9640a"><b>Best Regards,<br>${sender ? sender + "<br>" : ""}Student Centre Team</b></p>
<p style="margin:0 0 16px;color:#222222"><b>Phone: 0481487715 / 0481487720<br>Landline: 0295997373<br>Email: <a href="mailto:support@studentscenter.com.au" style="${BLUE}">support@studentscenter.com.au</a><br>Secondary email: <a href="mailto:studentcentres2020@gmail.com" style="${BLUE}">studentcentres2020@gmail.com</a><br>Address: <a href="${MAPS}" style="${BLUE}">Suite 5/5 King St, Rockdale, NSW, 2216</a></b></p>
<p style="margin:0"><img src="${LOGO_URL}" width="190" alt="Students Center, Journey to Excellence" style="display:block;width:190px;max-width:100%;height:auto;border:0"></p>`;

const escH = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const linkify = (s: string) => escH(s).replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}" style="${BLUE}">${u}</a>`);
// The email frame (18 Dec 2026, Sanny: no yellow highlight, not hugging the left edge): a white card, 600px wide, centred on a
// light grey page, with room around the text. Tables, because that is what centres reliably in Gmail, Outlook and phone mail apps.
const frame = (inner: string) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f3f4f6;border-collapse:collapse">
<tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:100%;background-color:#ffffff;border:1px solid #e5e7eb;border-radius:8px;border-collapse:separate">
<tr><td style="padding:32px 36px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#2b2b2b;text-align:left">
${inner}
</td></tr></table>
</td></tr></table>`;


// plain text -> the styled email: a blank line starts a paragraph, "* " is a bullet. The styled signature and logo go on while the text still ends with the standard signature.
export function offerHtml(body: string, sender = ""): string {
  const t = body.replace(/\s+$/, ""), sig = signText(sender), hasSig = t.endsWith(sig), out: string[] = [];
  for (const blk of (hasSig ? t.slice(0, t.length - sig.length) : t).trim().split(/\n{2,}/)) {
    const ls = blk.split("\n");
    for (let i = 0; i < ls.length;) {
      const star = ls[i].startsWith("* "); let j = i; while (j < ls.length && ls[j].startsWith("* ") === star) j++;
      const part = ls.slice(i, j); i = j;
      out.push(star ? `<ul style="margin:0 0 16px;padding-left:22px">${part.map((l) => `<li style="margin:0 0 6px">${linkify(l.slice(2))}</li>`).join("")}</ul>` : `<p style="margin:0 0 16px">${part.map(linkify).join("<br>")}</p>`);
    }
  }
  return frame(`${out.join("\n")}\n${hasSig ? signHtml(sender) : ""}`);
}

// why this person cannot be sent the offer, or ''
export function offerStop(x: { today: string; paid: number; done: { done_by?: string | null }[]; stages: (string | null)[]; sent: boolean }): string {
  if (x.today > ENDS) return "The New Year offer has ended.";
  if (x.sent) return "This person has already been sent the New Year offer.";
  if (!(x.paid < PAID_MAX)) return "This person has already paid, so the offer is not for them.";
  if (x.stages.some((s) => OFF.includes(String(s || "")))) return "This person is not interested, or is past the lead stage, so nothing was sent.";
  if (x.done.filter((f) => !/^Nex \(/.test(String(f.done_by || ""))).length < NEED) return "The offer is only for leads who have had 4 follow-ups.";
  return "";
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);
  try {
    const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, ""), claims = claimsOf(jwt);
    if (!claims || claims.role !== "authenticated" || !claims.sub || (claims.exp && claims.exp * 1000 < Date.now())) return json({ error: "Please sign in again." }, 401);
    if (!(await yatraLockOk(jwt))) return json({ error: "yatra_closed", message: "Yatra is closed or locked for you right now, so nothing was sent. Open Yatra again once you are rostered and clocked in." }, 403);
    const b = await req.json().catch(() => ({})), id = String(b.student_id || "");
    if (!UUID_RE.test(id)) return json({ error: "Missing person." }, 400);

    // anything here that cannot be read stops the email
    const [stuRows, staffRaw, enr, fus, paidRows, sentRows] = await Promise.all([
      rest(`nex_students?id=eq.${id}&deleted_at=is.null&select=id,first_name,email`, jwt),
      rest("rpc/current_staff_name", jwt, { method: "POST", body: "{}" }),
      rest(`nex_enrolments?student_id=eq.${id}&deleted_at=is.null&select=stage`, jwt),
      rest(`nex_followups?student_id=eq.${id}&kind=eq.lead_cycle&done_at=not.is.null&select=done_by`, jwt),
      rest(`nex_student_paid?student_id=eq.${id}&select=paid_total`, jwt),
      rest(`nex_email_log?student_id=eq.${id}&kind=eq.${KIND}&select=id&limit=1`, jwt),
    ]);
    const stu = stuRows[0], staff = String(staffRaw || "");
    if (!stu) return json({ error: "Person not found." }, 404);
    if (!staff) return json({ error: "no_staff", message: "Yatra could not tell who you are. Sign in again." }, 403);
    const to = String(stu.email || "").trim();
    if (!EMAIL_RE.test(to)) return json({ error: "no_email", message: "This person has no valid email address on file." }, 422);
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Australia/Sydney" });
    const stop = offerStop({ today, paid: Number((paidRows[0] || {}).paid_total || 0), done: fus, stages: enr.map((e: any) => e.stage), sent: sentRows.length > 0 });
    if (stop) return json({ error: "not_for_them", message: stop }, 409);

    const sender = await signNameOf(staff, jwt), draft = { subject: SUBJECT, body: offerBody(greetName(stu.first_name), signText(sender)) };
    if (b.preview) return json({ ok: true, to, ...draft, sig: await draftSig(id, KIND, draft.subject, draft.body) });

    const canAct = await rest("rpc/nex_can_act", jwt, { method: "POST", body: "{}" }).then((v) => v === true).catch(() => false);
    if (!canAct) return json({ error: "view_only", message: "Yatra is view-only right now. You can look around, but changes are switched off." }, 403);
    const subject = clean(b.subject, 200).replace(/\n/g, " ").trim() || draft.subject, body = clean(b.body, 8000).trim() || draft.body;
    if (!/unsubscribe/i.test(body)) return json({ error: "no_unsubscribe", message: 'Keep the line about replying "unsubscribe". Australian spam rules need it in an offer.' }, 422);
    if (!MAIL_URL || !MAIL_KEY) return json({ error: "not_configured", message: "The mailbox for this email isn't connected." }, 503);

    const mr = await fetch(MAIL_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, redirect: "follow", body: JSON.stringify({ key: MAIL_KEY, to, subject, text: body, html: offerHtml(body, sender), replyTo: "", fromName: "Oscars Training Centre" }) });
    let mj: any = null; try { mj = JSON.parse(await mr.text()); } catch { /* not json */ }
    if (mj && mj.error === "daily_limit") return json({ error: "daily_limit", message: "The enrolment mailbox has reached its daily sending limit. Try again tomorrow." }, 429);
    if (!mr.ok || !mj || mj.ok !== true) return json({ error: "mail_failed", message: "The mailbox did not accept the email." }, 502);

    const shown = typeof b.sig === "string" && typeof b.orig_subject === "string" && typeof b.orig_body === "string" && b.sig === await draftSig(id, KIND, b.orig_subject, b.orig_body);
    // the email has gone: a record that did not save is tried once more, and never told as a failed email (they would send it twice)
    const log = () => rest("nex_email_log", jwt, { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ student_id: id, kind: KIND, to_email: to, subject, body, sent_by: staff, orig_subject: shown ? b.orig_subject : draft.subject, orig_body: shown ? b.orig_body : draft.body }) }, true);
    let logged = true; try { await log(); } catch { try { await log(); } catch { logged = false; } }
    return json({ ok: true, sent: true, to, logged, remaining: typeof mj.remaining === "number" ? mj.remaining : null });
  } catch (e) {
    return json({ error: "server", message: (e as Error).message || "Something went wrong." }, 500);
  }
});
