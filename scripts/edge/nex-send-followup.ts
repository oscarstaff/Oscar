// Nex: build and send a lead follow-up email through the workspace Apps Script mail relay.
// POST { student_id, step: 1, 2, 3, 4 ... (any follow-up number), followup_id?, preview?: true, subject?, body?, force?: true }  or  { quota: true } (how many sends are left today)
// The recipient is ALWAYS the email on the student's record; the caller cannot choose it.
// Auth: the caller's token must say role=authenticated and not be expired; the database then checks the
// token's signature and the person's access on every read (RLS), so a forged token reads nothing.
// Sending the 1st or 2nd email ticks that follow-up off. From the 3rd on the app finishes the follow-up itself, because it has to ask for the date of the next one.
// View-only lock (24 Nov 2026): while nex_config.view_only is on, only admins can send (nex_can_act); previews stay open.
// 25 Nov 2026: the sign-off is the Student Centre Team signature. The email goes out as plain HTML (orange bold sign-off, bold contact lines, blue links, logo under it) with the plain-text wording alongside.
// 18 Dec 2026: follow-ups 2 and 3 list a missing enrolment form with the link to the Google Form (FORM_URL). Follow-up 1 and 4 on are unchanged.
// 18 Dec 2026 (3): the HTML is a centred 600px white card; document lists sit in a grey panel with an orange edge instead of the yellow highlight.
// 21 Dec 2026: the sign-off uses the name style the sender picked in their Yatra profile (default "T. Yuzu"), see signNameOf.
// 18 Dec 2026 (2): from the 4th follow-up on, each student gets their own email built from their record (laterEmail). The sign-off is signed with the
// sender's first name, has the secondary email line, and the Students Center logo instead of the Oscars Training Centre one.
// 19 Dec 2026: no Reply-To any more. It was the sending staff member's login email, and staff logins end in @oscars.local, which cannot
// receive mail from the internet, so student replies bounced. With no Reply-To, replies go to the From address (support@studentscenter.com.au).
// 22 Dec 2026: follow-ups belong to an enrolment, so a person can have two 1st follow-ups open. followup_id (optional) says which one this email is for: it is read with the
// caller's own token, must be an open lead follow-up of this person with this number, and is the only one ticked off. Without it, it works as before.
// 24 Dec 2026: hub admins can edit the wording in Yatra > Admin > Emails (template.ts): follow-ups 1, 2, 3, and one for 4 on. The parts worked out per student are tags (Draft.tags).
// 25 Dec 2026: a payment follow-up (documents completed, not paid) has its own three emails with the fee, what is paid and what is left: see paymentDraft.
// POST { test: true, key, subject, body } sends a hub admin a test. Deployed as two files: index.ts (= this file) and template.ts (= scripts/edge/email-template.ts).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { etFill, etFirst, etLoad, etPlain, etSubject, etTest } from "./template.ts";

const SB = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const MAIL_URL = Deno.env.get("NEX_MAIL_URL") || "";
const MAIL_KEY = Deno.env.get("NEX_MAIL_KEY") || "";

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

// how many sends the mailbox has left today; null when the mail script cannot say (an older script, a missing permission, or no answer in time)
async function remainingToday(): Promise<number | null> {
  try {
    const r = await fetch(MAIL_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ key: MAIL_KEY, action: "quota" }), redirect: "follow", signal: AbortSignal.timeout(8000) });
    const j = JSON.parse(await r.text());
    return j && j.ok === true && typeof j.remaining === "number" ? j.remaining : null;
  } catch { return null; }
}

// maybe: care work documents (nex_doc_types.only_if = 'care_work', 18 Dec 2026) that nobody has asked about yet (nex_enrolments.care_work is null).
// They are not counted as missing; the email asks for them only "if you have worked in aged care or disability care". Answered No = left out; Yes = in docs.
type Group = { course: string; docs: string[]; hasList: boolean; maybe?: string[] };
type Draft = { subject: string; body: string; missing: { course: string; docs: string[] }[]; tags?: Record<string, string>; fixed?: boolean; empty?: boolean };   // empty: there is nothing to ask this student for, so there is no email to send
// fixed: the saved wording is not used (it asks for documents, and there are none to ask for)

const DEFAULT_DOCS = ["Completed Enrolment Form", "Passport and Current visa", "1–2 forms of Australian ID", "Academic Certificate", "Editable Resume (Word document)", "Unique Student Identifier (USI)"];
const FALLBACK_COURSE = "Aged Care/Disability Support";
// The RPL Enrolment Google Form: the same link the welcome email sends (scripts/edge/welcome-email.ts). Submitting it ticks "Enrolment form" by itself.
const FORM_URL = "https://forms.gle/i5GjLWhp2CzGeCEt8";
const FORM_LINE = `Enrolment form, please complete it online here: ${FORM_URL}`;
const isShort = (course: string) => /^HLTAID|first aid|\bCPR\b/i.test(course);
const ONLY_CLASS = "If you would like to go ahead, please reply to this email and we will help you with a class date.";
const isFormDoc = (d: string) => /^(completed )?enrolment form$/i.test(d.trim());

// The Student Centre Team signature (Sanny's wording, 18 Dec 2026), signed with the sending staff member's first name.
// signText() is what staff see and can edit in the preview; signHtml() is the same thing styled for the email, with the Students Center logo under it.
const SIGN_TAIL = [
  "Student Centre Team",
  "Phone: 0481487715 / 0481487720",
  "Landline: 0295997373",
  "Email: support@studentscenter.com.au",
  "Secondary email: studentcentres2020@gmail.com",
  "Address: Suite 5/5 King St, Rockdale, NSW, 2216",
];
// The name in "Dear ...": the first word, in normal letters when it was typed in capitals or small letters. A name with an email address or a number in it is a note, not a name.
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
// the fee and bank lines of a payment email: the label is bold
const PAY_LINE = /^(Course fee|Paid so far|Left to pay|Bank|Account name|BSB|Account number|Reference): /;
const linkify = (s: string): string => PAY_LINE.test(s) ? s.replace(PAY_LINE, (x) => `<b>${x.trim()}</b> `).replace(/^(<b>[^<]*<\/b> )([\s\S]*)$/, (_x, a, r) => a + linkText(r)) : linkText(s);
const linkText = (s: string) => escH(s).replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}" style="${BLUE}">${u}</a>`);
// The email frame (18 Dec 2026, Sanny: no yellow highlight, not hugging the left edge): a white card, 600px wide, centred on a
// light grey page, with room around the text. Tables, because that is what centres reliably in Gmail, Outlook and phone mail apps.
const frame = (inner: string) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f3f4f6;border-collapse:collapse">
<tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:100%;background-color:#ffffff;border:1px solid #e5e7eb;border-radius:8px;border-collapse:separate">
<tr><td style="padding:32px 36px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#2b2b2b;text-align:left">
${inner}
</td></tr></table>
</td></tr></table>`;

// One document line. The enrolment form line shows a short link instead of the long web address.
const docItem = (l: string) => {
  const m = l.match(/^(\d+)\) (.*)$/)!;
  const text = m[2] === FORM_LINE ? `Enrolment form: <a href="${FORM_URL}" style="${BLUE};font-weight:bold">complete it online here</a>` : linkify(m[2]);
  return `<tr><td valign="top" style="width:26px;padding:5px 0;color:#d9640a;font-weight:bold">${m[1]}.</td><td valign="top" style="padding:5px 0">${text}</td></tr>`;
};
// A run of numbered document lines becomes one soft grey panel with an orange edge, in place of the old yellow highlight.
const docPanel = (lines: string[]) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 18px;background-color:#f7f8fa;border-left:3px solid #d9640a;border-collapse:collapse">
<tr><td style="padding:10px 18px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse">${lines.map(docItem).join("")}</table></td></tr></table>`;

// The (possibly edited) plain text -> HTML: blank line = new paragraph, "* " lines = bullets, numbered document lines = one document panel.
// The styled signature and the logo are added only when the text still ends with the standard signature (with the same sender name).
export function followupHtml(body: string, sender = ""): string {
  const t = body.replace(/\s+$/, "");
  const sig = signText(sender);
  const hasSig = t.endsWith(sig);
  const main = (hasSig ? t.slice(0, t.length - sig.length) : t).trim();
  const out: string[] = [];
  let run: string[] = [];
  const flush = () => { if (run.length) { out.push(docPanel(run)); run = []; } };
  for (const blk of main.split(/\n{2,}/)) {
    const ls = blk.split("\n");
    if (ls.every((l) => /^\d+\) /.test(l))) { run.push(...ls); continue; }
    flush();
    // a line of text straight above "* " lines is its own paragraph (24 Dec 2026: the bullets used to show as stars)
    for (let i = 0; i < ls.length;) {
      const star = ls[i].startsWith("* "); let j = i;
      while (j < ls.length && ls[j].startsWith("* ") === star) j++;
      const part = ls.slice(i, j); i = j;
      out.push(star
        ? `<ul style="margin:0 0 16px;padding-left:22px">${part.map((l) => `<li style="margin:0 0 6px">${linkify(l.slice(2))}</li>`).join("")}</ul>`
        : `<p style="margin:0 0 16px">${part.map(linkify).join("<br>")}</p>`);
    }
  }
  flush();
  return frame(`${out.join("\n")}\n${hasSig ? signHtml(sender) : ""}`);
}

// Is document type t needed on enrolment e? The same rule as docNeed in pipeline/pl-core.js: a care work document is needed when they said Yes,
// left out when they said No, and only asked for "if you have worked in care" while nobody has asked. Any other document is always needed.
export function docNeed(t: { only_if?: string | null }, e: { care_work?: boolean | null }): "need" | "maybe" | "off" {
  if (!t || t.only_if !== "care_work") return "need";
  return e && e.care_work === true ? "need" : e && e.care_work === false ? "off" : "maybe";
}

function numbered(items: string[]) { return items.map((d, i) => `${i + 1}) ${d}`).join("\n\n"); }

// What the personal emails (follow-up 4 on) know about the student. Everything is optional: a missing fact just leaves its sentence out.
export type Ctx = {
  noPlacement?: boolean;           // the Placement status of the enrolment being chased is No (all of theirs, when the follow-up is not for one)
  sender?: string;                 // first name of the staff member sending
  since?: string | null;           // the day they first got in touch / enrolled (YYYY-MM-DD)
  outsideSydney?: boolean;
  received?: number;               // documents already ticked on the course list
  total?: number;                  // documents on the course list
  classCourse?: boolean;           // a course that needs the First Aid and CPR class (doc group "care")
  classNeeded?: string | null;     // enrolment class_needed: "full" | "none" | null
  booking?: { status: string; date: string | null } | null;   // their latest class booking
  today?: string;                  // YYYY-MM-DD, Sydney time
  paid?: boolean;                  // already a paying student: never asked whether they are still interested, or offered a hold
  placementDone?: boolean;         // the placement of the enrolment being chased is finished
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const ymd = (d: string | null | undefined) => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10) : "");
const monthYear = (d: string) => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
const longDate = (d: string) => { const t = new Date(d + "T00:00:00Z"); return `${DAYS[t.getUTCDay()]} ${t.getUTCDate()} ${MONTHS[t.getUTCMonth()]}`; };
const PHONE = "0481487715";

// Follow-up 4 on (18 Dec 2026): a different email for every student, built from their own record: their course, when they started,
// which documents we have and which are still missing (with the enrolment form link), their First Aid and CPR class, and whether they are
// outside Sydney. The opening, subject and closing also change with each follow-up number, so the same student does not get the same email twice.
function laterEmail(step: number, hi: string, sign: string, groups: Group[], list: string, listKnown: boolean, c: Ctx, missing: Draft["missing"], careExtra = ""): Draft {
  const course = groups.length ? groups.map((g) => g.course).join(" and ") : "";
  const what = course ? `your ${course} enrolment` : "your enrolment";
  const since = ymd(c.since);
  const today = ymd(c.today) || new Date().toISOString().slice(0, 10);
  const sinceTxt = since && since.slice(0, 7) !== today.slice(0, 7) ? `, which you started with us in ${monthYear(since)}` : "";
  const r = c.paid && (step - 4) % 4 === 2 ? 3 : (step - 4) % 4;   // the 3rd kind asks "are you still interested": not for someone who has paid

  const subject = [
    course ? `Checking In: Your ${course} Enrolment` : "Checking In: Your Enrolment with Oscars Training Centre",
    "Your Enrolment: What Is Left to Do",
    "Are You Still Interested in Enrolling With Us?",
    "A Quick Update on Your Enrolment",
  ][r];
  const opening = [
    `I hope you are well. I am following up on ${what}${sinceTxt}.`,
    `I hope you are keeping well. I wanted to give you an update on ${what}${sinceTxt}.`,
    `I hope all is well with you. We have not heard from you for a little while, so I wanted to check in on ${what}${sinceTxt}.`,
    `I hope you are doing well. I am getting in touch again about ${what}${sinceTxt}.`,
  ][r];

  // documents
  let docs = "";
  if (!listKnown) {
    docs = !list ? ONLY_CLASS : groups.length ? `To finalise your application, please send us the following:\n\n${list}`
      : `To finalise your application, please let us know which certificate you would like to enrol in, and send us the following:\n\n${list}`;
  } else if (list) {
    const got = c.received || 0, all = c.total || 0;
    docs = got > 0 && all > got
      ? `Thank you for the ${got} document${got === 1 ? "" : "s"} you have sent so far. To finalise your application, we still need:\n\n${list}`
      : `To finalise your application, we still need:\n\n${list}`;
  } else {
    docs = "Thank you, we have received all the documents we need from you.";
  }
  if (careExtra) docs += careExtra;

  // First Aid and CPR class (aged care and disability courses only)
  let cls = "";
  const b = c.booking;
  if (c.classCourse && c.classNeeded !== "none") {
    if (b && b.status === "booked" && (!b.date || b.date < today)) cls = "";   // the class has been and nobody has marked it yet: nothing is said, rather than something wrong
    else if (b && b.status === "attended") cls = "You have already completed your First Aid and CPR class, so that step is done.";
    else if (b && b.status === "booked" && b.date && b.date >= today) cls = `Your First Aid and CPR class is booked for ${longDate(b.date)} at our Rockdale office. Please let us know if that date no longer suits you.`;
    else if (c.outsideSydney) cls = "As you are outside Sydney, you can complete your First Aid and CPR training with a provider near you. Please send us your certificate once you have it.";
    else if (b && b.status === "no_show" && b.date) cls = `We missed you at your First Aid and CPR class on ${longDate(b.date)}. Just reply to this email and we will book you into a new date.`;
    else cls = `Your First Aid and CPR class has not been booked yet. Classes run at our Rockdale office, usually on Tuesdays and Wednesdays. Just reply to this email and we will book you into the earliest date.`;
  }

  const closing = step >= 6 && !c.paid
    ? `If now is not the right time, just let us know and we can put your enrolment on hold until you are ready. Otherwise, reply to this email or call us on ${PHONE} and we will help you with the next step.`
    : [
      `If you have any questions, or would like help with the next step, please reply to this email or call us on ${PHONE} and we will be happy to assist.`,
      `If anything is holding you back, or you are not sure what to send, please reply to this email or call us on ${PHONE}. We are happy to help.`,
    ][r % 2];

  const body = [hi, opening, docs, cls, closing, sign].filter(Boolean).join("\n\n");
  return { subject, body, missing, empty: listKnown && !list && !careExtra && (!cls || !!(b && b.status === "attended")), tags: { "Course": course || FALLBACK_COURSE, "Subject line": subject, "Opening": opening, "Documents": docs, "Class update": cls, "Closing": closing } };
}

// formLogged: has this person sent in the enrolment Google Form (a row in nex_enrolment_form_log)? null = could not be read.
// It is only used when no course document list is known; with a list, the "Enrolment form" item (ticked by the form itself) decides.
export function draftEmail(step: number, first: string, groups: Group[], formLogged: boolean | null = null, ctx: Ctx = {}): Draft {
  const hi = `Dear ${first || "Student"},`;
  const sign = signText(ctx.sender || "");
  const listKnown = groups.some((g) => g.hasList);
  const withDocs = groups.filter((g) => g.docs.length);
  const courseText = groups.length ? groups.map((g) => g.course).join(" and ") : FALLBACK_COURSE;
  // Follow-ups 2 and 3 (18 Dec 2026): an enrolment form that is still missing is listed with the link to the form.
  const withForm = step >= 2;   // 2 and 3 since 18 Dec 2026; the personal emails from 4 on link it too
  const docLine = (d: string) => (withForm && isFormDoc(d) ? FORM_LINE : d);
  let fallbackDocs = DEFAULT_DOCS;
  if (withForm && formLogged === true) fallbackDocs = DEFAULT_DOCS.filter((d) => !isFormDoc(d));
  let list = "";
  if (!listKnown) list = numbered(fallbackDocs.map(docLine));
  else if (withDocs.length === 1) list = numbered(withDocs[0].docs.map(docLine));
  else if (withDocs.length > 1) list = withDocs.map((g) => `${g.course}\n\n${numbered(g.docs.map(docLine))}`).join("\n\n");
  const shortOnly = groups.length > 0 && groups.every((g) => !g.hasList && isShort(g.course));   // First Aid or CPR alone: there is no document list for it
  if (shortOnly) list = "";
  const missing = withDocs.map((g) => ({ course: g.course, docs: g.docs }));
  // with no course list, the 3rd follow-up has no document list; it still asks for the form when we know it hasn't come in
  const formOnly = step === 3 && !listKnown && formLogged === false ? numbered([FORM_LINE]) : "";
  const careDocs = Array.from(new Set(groups.flatMap((g) => g.maybe || [])));
  const careExtra = careDocs.length ? `\n\nIf you have worked in aged care or disability care, please also send us:\n\n${careDocs.map((d) => `* ${d}`).join("\n")}` : "";

  // nothing to ask for (26 Dec 2026): follow-ups 1 to 3 used to ask for "outstanding documents" anyway
  if (step <= 3 && (shortOnly || (listKnown && !withDocs.length))) {
    return {
      subject: `Your ${courseText} enrolment`, missing, fixed: true, empty: !shortOnly && !careExtra,
      body: shortOnly
        ? `${hi}\n\nI hope you are well. I am following up on your ${courseText} enrolment.\n\n${ONLY_CLASS}\n\n${sign}`
        : `${hi}\n\nThank you for sending your documents for your ${courseText} enrolment. We have received everything we need for now.${careExtra}\n\nIf you have any questions, please reply to this email or call us on ${PHONE}.\n\n${sign}`,
    };
  }
  if (step === 1) {
    return {
      subject: "Action Required: Outstanding Documents for Enrolment",
      body: `${hi}\n\nI hope this email finds you well.\n\nI am following up regarding the required enrolment documents that are due for submission. Please send us the outstanding documents at your earliest convenience so that we can proceed with your enrolment.\n\nIf you have any questions or require assistance with the documentation, please do not hesitate to contact us. We are happy to assist you.\n\n${sign}`,
      missing,
    };
  }
  if (step === 2) {
    const ask = list
      ? `To finalise your enrolment, please provide the following outstanding documents:\n\n${list}`
      : `Our records show we have received all the documents we need for now. We will be in touch about the next step.`;
    return {
      subject: "Important Reminder: Pending Enrolment Documentation",
      body: `${hi}\n\nI hope you are well.\n\nWe are following up regarding your enrolment for the ${groups.length ? courseText : FALLBACK_COURSE + " Certification"}. ${ask}${careExtra}${groups.length ? "" : "\n\nAlso, please provide us with the name of the certificate you wish to enrol in."}\n\nIf you have any questions or require assistance, please feel free to contact us.\n\n${sign}`,
      missing,
      tags: { "Course": groups.length ? courseText : FALLBACK_COURSE + " Certification", "Document request": `${ask}${careExtra}${groups.length ? "" : "\n\nAlso, please provide us with the name of the certificate you wish to enrol in."}` },
    };
  }
  if (step >= 4) return laterEmail(step, hi, sign, groups, list, listKnown, ctx, missing, careExtra);
  // Only the steps that are still to come for this student (26 Dec 2026): no class step when it is done or not needed, no placement when the status is No, it is done, or the course is not a care one.
  const today = ymd(ctx.today) || new Date().toISOString().slice(0, 10), bk = ctx.booking, booked = !!(bk && bk.status === "booked" && bk.date && bk.date >= today);
  const other = groups.length > 0 && ctx.classCourse === false, classOff = other || ctx.classNeeded === "none" || !!(bk && (bk.status === "attended" || (bk.status === "booked" && !booked)));
  const place = !ctx.noPlacement && !ctx.placementDone && !other;
  const process = ["Process:\n",
    classOff ? "" : booked ? `* Attend your First Aid and CPR class on ${longDate(bk!.date!)}.` : "* Attend the required First Aid & CPR training. (1-2 Days)",
    ...(place ? ["* Complete and return the required placement documents. (We will send the requirement list)",
      "* We will then arrange 120 hours of placement based on availability, timing and location, with your approval.",
      "* If you are currently studying and unable to commence placement, we can arrange placement around your study break, provided all required documents and information are completed and submitted beforehand. Alternative options may also be available.",
      "* Your Certificate will be issued once the placement logbook is completed and full payment has been made."]
      : ["* Send us any documents still outstanding.", "* Your Certificate will be issued once everything for your course is complete and full payment has been made."])].filter(Boolean).join("\n");
  return {
    subject: "Immediate Action Required to Complete Enrolment",
    body: `${hi}\n\nI hope you are well.\n\nThis is a follow-up regarding your ${courseText} enrolment. Please send any outstanding documents required to finalise your application.${list && listKnown ? `\n\nStill outstanding:\n\n${list}` : formOnly ? `\n\nStill outstanding:\n\n${formOnly}` : ""}${careExtra}\n\nIf you are unsure about the process, please refer to the details below:\n\n${process}\n\nPlease contact us if you require any assistance.\n\n${sign}`,
    missing,
    tags: { "Course": courseText, "Process": process, "Missing documents": `${list && listKnown ? `Still outstanding:\n\n${list}` : formOnly ? `Still outstanding:\n\n${formOnly}` : ""}${careExtra}`.trim() },
  };
}

// ---------- payment follow-ups (25 Dec 2026): documents completed, not paid ----------
// Used when the follow-up's note says "follow-up: Payment" and its enrolment really is past the documents. Which of the three emails: how many payment follow-ups this enrolment has had, this one included.
// The built-in wording has NO bank details (this file is public): they are in the saved wording, Yatra > Admin > Emails.
const PAY_STAGES = ["docs_completed", "processed", "placement", "certificate_issued"];
export const isPaymentFollowup = (note: unknown, stage: unknown) => String(note || "").includes("follow-up: Payment") && PAY_STAGES.includes(String(stage || ""));
export const paymentKey = (n: number) => (n >= 3 ? "followup_pay_later" : n === 2 ? "followup_pay_2" : "followup_pay_1");
export function paymentNumber(rows: any[] | null, cycle: number, step: number): number {
  return Math.max(1, (rows || []).filter((r) => String(r.note || "").includes("follow-up: Payment") && (r.cycle < cycle || (r.cycle === cycle && r.step <= step))).length);
}
const dollars = (n: number) => "$" + n.toLocaleString("en-AU", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
// paid: what is confirmed on this enrolment less refunds; null = not certain, so only the fee is shown. Never a guessed amount.
export type PayInfo = { name?: string; code?: string; fee?: unknown; defaultFee?: unknown; paid?: number | null; agent?: boolean; placement?: boolean; plc?: string | null; min?: number | null };
export function paymentTags(p: PayInfo): Record<string, string> {
  const open = p.code === "AIN-PLACEHOLDER", fee = Number(p.fee) > 0 ? Number(p.fee) : 0, paid = typeof p.paid === "number" && isFinite(p.paid) ? Math.max(0, p.paid) : null;
  const course = open ? "aged care course" : String(p.name || "").replace(/[*\[\]<>]/g, "").replace(/\s+/g, " ").trim() || "course";
  let lines: string[];
  if (p.agent) lines = ["Course fee: as agreed with your agent"];
  else if (open && (!fee || fee === Number(p.defaultFee))) lines = ["Course fee: $1,300 for Certificate III or $1,500 for Certificate IV"];   // the certificate is not chosen yet
  else if (!fee) lines = ["Course fee: please ask us how much to pay"];
  else lines = [`Course fee: ${dollars(fee)}`, ...(paid === null || paid >= fee ? [] : [`Paid so far: ${dollars(paid)}`, `Left to pay: ${dollars(fee - paid)}`])];
  const min = Number(p.min) > 0 ? Number(p.min) : 0, none = p.plc === "confirmed_no_plc" && !p.agent, owes = !fee || (paid || 0) < fee;
  // Placement status No: the full fee, no $500 and no paying in parts (Sanny, 25 Dec 2026). Not decided: both are said, as the answer is not known. Done: nothing about looking for one.
  const note = p.agent ? "" : none ? (owes ? `As you are not doing a placement with us, the ${paid ? "remaining amount" : "full amount"} is due in one payment.` : "")
    : !p.placement || !min || (paid || 0) >= min || p.plc === "plc_done" ? ""
    : p.plc === "plc_interested" ? `You can pay in parts if that is easier. Once you have paid ${dollars(min)}, we can start looking for your placement.`
    : `If you would like us to find you a placement, we can start looking once you have paid ${dollars(min)}. If you do not need one, please pay the full amount.`;
  return {
    "Course": course,
    "Fee details": lines.join("\n"),
    "Placement note": note,
    "Hold offer": none ? "If now is not a good time, just let us know and we can put your enrolment on hold." : "If now is not a good time, just let us know. We can talk about paying in parts, or put your enrolment on hold.",
    "Questions": `If you have any questions${none ? "" : ", or would like to pay in parts"}, just reply to this email or call us on 0481 487 715.`,
    "Paid note": p.agent || paid === null ? "Your payment is the next step." : paid > 0 ? `Thank you for the ${dollars(paid)} you have paid so far.` : "We have not received your payment yet.",
  };
}
export function paymentDraft(n: number, first: string, p: PayInfo, sender = ""): Draft {
  const tags = paymentTags(p), key = paymentKey(n), name = etFirst(first) || "Student";
  const course = tags["Course"];
  const subject = key === "followup_pay_1" ? `Next step for your ${course}` : key === "followup_pay_2" ? `Payment reminder: ${course}` : `Would you like to go ahead with your ${course}?`;
  const opening = key === "followup_pay_1" ? `Thank you for sending your documents. We now have everything we need for your ${course}.\n\nThe next step is your payment:`
    : key === "followup_pay_2" ? `This is a friendly reminder about the payment for your ${course}. Your documents are complete, so we can move ahead once it comes through.`
    : `I am checking in to see if you would still like to go ahead with your ${course}. ${tags["Paid note"]} ${tags["Hold offer"]}`;
  const body = [`Hi ${name},`, opening, tags["Fee details"], tags["Placement note"], "Reply to this email and we will send you our bank details. Please use your full name and your course as the reference.",
    "Once you have paid, please reply with a screenshot of the payment. If you have already paid, thank you. Just send us the screenshot so we can match it to you.",
    tags["Questions"], signText(sender)].filter(Boolean).join("\n\n");
  return { subject, body, missing: [], tags };
}

// the hub admins' own wording for this follow-up (tpl), filled with what draftEmail worked out for this student
export const followupKey = (step: number) => (step >= 4 ? "followup_later" : "followup_" + step);
export function withTemplate(d: Draft, tpl: { subject: string; body: string } | null, first: string, sender: string): Draft {
  if (!tpl || d.fixed) return d;
  const vals = { ...(d.tags || {}), "First name": etFirst(first) || "Student", "Signature": signText(sender) };
  const subject = etSubject(tpl.subject, vals), body = etPlain(etFill(tpl.body, vals));
  return subject && body ? { ...d, subject, body } : d;
}

// what a payment email needs to know, read as the caller. null = not a payment email after all.
async function payFor(fu: any, enrolments: number, jwt: string): Promise<{ n: number; info: PayInfo } | null> {
  const e = (await rest(`nex_enrolments?id=eq.${fu.enrolment_id}&deleted_at=is.null&select=id,stage,fee,agent_id,placement_status,nex_students(agent_id),nex_qualifications(name,code,default_fee,doc_group)`, jwt))[0];
  if (!e || !isPaymentFollowup(fu.note, e.stage)) return null;
  const q = e.nex_qualifications || {};
  const [rows, pays, refs, min] = await Promise.all([
    rest(`nex_followups?enrolment_id=eq.${e.id}&kind=eq.lead_cycle&select=cycle,step,note`, jwt).catch(() => null),
    rest(`nex_payments?student_id=eq.${fu.student_id}&verify_status=eq.confirmed&select=amount,enrolment_id`, jwt).catch(() => null),
    rest(`nex_refunds?enrolment_id=eq.${e.id}&select=amount`, jwt).catch(() => null),
    rest("rpc/nex_placement_min_paid", jwt, { method: "POST", body: "{}" }).catch(() => null),
  ]);
  // a payment on no course counts when this is their only one; with two or more it could be for either, so no amount is shown
  const loose = Array.isArray(pays) && pays.some((p: any) => !p.enrolment_id), sum = (l: any[]) => l.reduce((t, x) => t + Number(x.amount || 0), 0);
  const paid = !Array.isArray(pays) || !Array.isArray(refs) || (loose && enrolments > 1) ? null : sum(pays.filter((p: any) => !p.enrolment_id || p.enrolment_id === e.id)) - sum(refs);
  return { n: paymentNumber(rows, Number(fu.cycle), Number(fu.step)), info: { name: q.name, code: q.code, fee: e.fee, defaultFee: q.default_fee, paid, agent: !!(e.agent_id || (e.nex_students && e.nex_students.agent_id)), placement: ["care", "childcare"].includes(q.doc_group), plc: e.placement_status, min: min === null ? null : Number(min) } };
}

// Which enrolments a follow-up is about (26 Dec 2026): its own one. A follow-up for no enrolment takes the ones still open, never a course that is finished or given up,
// so a returning student is not asked again for the documents of an old course.
const FU_PAST = ["processed", "placement", "certificate_issued", "not_interested"];
const FU_DOCS = ["", "checklist_sent", "incomplete_docs"];
export function chasedOf<T extends { id: string; stage?: string | null; enrolled_on?: string | null }>(enr: T[], enrolmentId?: string | null): T[] {
  const own = enrolmentId ? enr.filter((e) => e.id === enrolmentId) : [], day = own[0] && own[0].enrolled_on;
  // two courses enrolled on the same day share one set of follow-ups (nex_fu_start), so the other one is asked for too while it is still open
  if (own.length) return day ? enr.filter((e) => e.id === enrolmentId || (e.enrolled_on === day && FU_DOCS.includes(String(e.stage || "")))) : own;
  const open = enr.filter((e) => !FU_PAST.includes(String(e.stage || "")));
  return open.length ? open : enr;
}

// The class to talk about: one they attended, else the next one booked, else the newest. A cancelled one is never the answer. renewal = a First Aid renewal class is booked, so "not booked yet" would be wrong.
export function classOf(rows: any[] | null, today: string): { booking: { status: string; date: string | null } | null; renewal: boolean } {
  const all = (rows || []).map((x) => ({ status: String(x.status || ""), date: ymd(x.nex_class_sessions && x.nex_class_sessions.class_date) || null, kind: x.nex_class_sessions && x.nex_class_sessions.kind }));
  const l = all.filter((x) => x.kind !== "renewal" && !/^cancel/.test(x.status)), next = l.filter((x) => x.status === "booked" && x.date && x.date >= today).sort((a, b) => (a.date! < b.date! ? -1 : 1))[0];
  const b = l.find((x) => x.status === "attended") || next || l[0] || null;
  return { booking: b && { status: b.status, date: b.date }, renewal: all.some((x) => x.kind === "renewal" && x.status === "booked" && !!x.date && x.date >= today) };
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);
  try {
    const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const claims = claimsOf(jwt);
    if (!claims || claims.role !== "authenticated" || !claims.sub || (claims.exp && claims.exp * 1000 < Date.now())) return json({ error: "Please sign in again." }, 401);
    const staffEmail = String(claims.email || "");

    const b = await req.json().catch(() => ({}));
    if (b.test) {
      const step = ({ followup_1: 1, followup_2: 2, followup_3: 3, followup_later: 4 } as Record<string, number>)[String(b.key)];
      const payN = ({ followup_pay_1: 1, followup_pay_2: 2, followup_pay_later: 3 } as Record<string, number>)[String(b.key)];
      if (!step && !payN) return json({ error: "bad_template", message: "Unknown follow-up email." }, 400);
      const who = "S. Staff", sample = payN ? paymentDraft(payN, "Robin", { name: "Certificate III in Individual Support", fee: 1300, paid: 0, placement: true, plc: "plc_interested", min: 500 }, who) : draftEmail(step, "Robin", [{ course: "Certificate III in Individual Support", docs: ["Enrolment form", "Passport", "Resume"], hasList: true }], null, { sender: who, received: 3, total: 6, classCourse: true, classNeeded: "full" });
      const [o, st] = await etTest({ SB, ANON, jwt, key: String(b.key), subject: b.subject, body: b.body, mailUrl: MAIL_URL, mailKey: MAIL_KEY, fromName: "Oscars Training Centre",
        make: (t: any) => { const d = withTemplate(sample, t, "Robin", who); return { subject: d.subject, body: d.body, html: followupHtml(d.body, who) }; } });
      return json(o, st);
    }
    if (b.quota) {
      if (!MAIL_URL || !MAIL_KEY) return json({ error: "not_configured", message: "Email sending isn't set up yet. The mail script URL and key still need to be added." }, 503);
      return json({ ok: true, remaining: await remainingToday() });
    }
    // Yatra opening-hours lock (Dec 2026): refuse when the lock is On and this person is outside Yatra's hours, off the published roster, or not clocked in.
    // yatra_lock_ok() is true in Off and Warn mode. The call is let through ONLY when the function is not installed yet (HTTP 404, or Postgres error 42883);
    // any other error, or an answer other than true, counts as closed. Redeploy this function by hand after the SQL is applied (Sanny does this in the Supabase dashboard).
    if (!(await yatraLockOk(jwt))) return json({ error: "yatra_closed", message: "Yatra is closed or locked for you right now, so nothing was sent. Open Yatra again once you are rostered and clocked in." }, 403);

    const studentId = String(b.student_id || "");
    const step = Number(b.step);
    if (!UUID_RE.test(studentId)) return json({ error: "Missing person." }, 400);
    if (!Number.isInteger(step) || step < 1 || step > 50) return json({ error: "Step must be a follow-up number from 1 up." }, 400);

    // which follow-up is this? Read as the caller, so the database's access rules decide whether they can see it.
    const followupId = b.followup_id == null || b.followup_id === "" ? "" : String(b.followup_id);
    let fuRow: any = null;
    if (followupId) {
      if (!UUID_RE.test(followupId)) return json({ error: "bad_followup", message: "That follow-up was not recognised. Refresh the page and try again." }, 400);
      const fu = (await rest(`nex_followups?id=eq.${followupId}&select=id,student_id,step,kind,done_at,note,cycle,enrolment_id`, jwt))[0];
      if (!fu || fu.student_id !== studentId || fu.kind !== "lead_cycle" || Number(fu.step) !== step) return json({ error: "bad_followup", message: "That follow-up does not match this person. Refresh the page and try again." }, 400);
      if (fu.done_at) return json({ error: "followup_done", message: "That follow-up is already done, so nothing was sent. Refresh the page." }, 409);
      fuRow = fu;
    }

    // everything below is independent, so read it at the same time instead of one after another.
    // cwOff: the enrolment read without care_work was used, so the care work rule is switched off below and every document counts as before
    let cwOff = false;
    const [stuRows, staffRaw, enr, quals, types, lastRows, formRows, bookRows, payRows] = await Promise.all([
      rest(`nex_students?id=eq.${studentId}&deleted_at=is.null&select=id,first_name,last_name,email,first_contact_on,created_at,outside_sydney`, jwt),
      rest("rpc/current_staff_name", jwt, { method: "POST", body: "{}" }).catch(() => ""),
      // care_work and only_if come from scripts/sql/care-work-docs.sql; until it has run the read without them is used and every document counts as before
      rest(`nex_enrolments?student_id=eq.${studentId}&deleted_at=is.null&select=id,stage,qualification_id,class_needed,enrolled_on,created_at,placement_status,care_work&order=created_at.asc`, jwt)
        .catch(() => { cwOff = true; return rest(`nex_enrolments?student_id=eq.${studentId}&deleted_at=is.null&select=id,stage,qualification_id,class_needed,enrolled_on,created_at,placement_status&order=created_at.asc`, jwt); }),
      rest("nex_qualifications?select=id,name,doc_group", jwt),
      rest("nex_doc_types?active=eq.true&select=id,group_key,name,only_if&order=position", jwt)
        .catch(() => rest("nex_doc_types?active=eq.true&select=id,group_key,name&order=position", jwt)),
      rest(`nex_email_log?student_id=eq.${studentId}&kind=eq.lead_followup&step=eq.${step}&order=sent_at.desc&limit=1&select=sent_at,sent_by`, jwt),
      (step >= 2)
        ? rest(`nex_enrolment_form_log?student_id=eq.${studentId}&limit=1&select=id`, jwt).catch(() => null)   // unreadable = unknown: nothing is dropped or added because of it
        : Promise.resolve(null),
      (step >= 3)   // the 3rd email and the personal ones mention their First Aid and CPR class; unreadable = as if none was booked
        ? rest(`nex_class_bookings?student_id=eq.${studentId}&status=neq.rescheduled&select=status,created_at,nex_class_sessions!inner(class_date,kind)&order=created_at.desc&limit=20`, jwt).catch(() => null)
        : Promise.resolve(null),
      (step >= 4) ? rest(`nex_payments?student_id=eq.${studentId}&verify_status=eq.confirmed&select=amount`, jwt).catch(() => null) : Promise.resolve(null),
    ]);
    const stu = stuRows[0];
    if (!stu) return json({ error: "Person not found.", }, 404);
    const to = String(stu.email || "").trim();
    if (!EMAIL_RE.test(to)) return json({ error: "no_email", message: "This person has no valid email address on file." }, 422);

    let staff = String(staffRaw || "");
    // signs the email; blank when Yatra cannot tell who is sending. 21 Dec 2026: the style each person picked in their profile
    // (staff_sign_name in scripts/sql/staff-sign-name.sql, default "T. Yuzu"); the first name, as before, until that has run.
    const sender = staff ? await signNameOf(staff, jwt) : "";
    if (!staff) staff = staffEmail.split("@")[0];

    const chased = chasedOf(enr as any[], fuRow && fuRow.enrolment_id);
    const got = chased.length
      ? await rest(`nex_enrolment_docs?enrolment_id=in.(${chased.map((e: any) => e.id).join(",")})&select=enrolment_id,doc_type_id`, jwt)
      : [];
    // a document with a problem is asked for again, and the email says why it is asked for twice. The staff note is for staff and never goes out. Unreadable = asked for like any other.
    const probs: any[] = chased.length ? (await rest(`nex_doc_problems?enrolment_id=in.(${chased.map((e: any) => e.id).join(",")})&select=enrolment_id,doc_type_id`, jwt).catch(() => null)) || [] : [];
    const groups: Group[] = [];
    let received = 0, total = 0, classCourse = false, classNeeded: string | null = null;
    for (const e of chased) {
      const q = quals.find((x: any) => x.id === e.qualification_id);
      if (!q) continue;
      const have = new Set(got.filter((g: any) => g.enrolment_id === e.id).map((g: any) => g.doc_type_id));
      const list = q.doc_group ? types.filter((t: any) => t.group_key === q.doc_group).map((t: any) => (cwOff ? { ...t, only_if: null } : t)) : [];
      const again = (t: any) => probs.some((p) => p.enrolment_id === e.id && p.doc_type_id === t.id) && !isFormDoc(t.name) ? `${t.name} (there was a problem with the one we have, please send it again)` : t.name;
      const past = PAY_STAGES.includes(String(e.stage || ""));   // the status says the documents are done: nothing is asked for, ticked or not
      const miss = past ? [] : list.filter((t: any) => docNeed(t, e) === "need" && !have.has(t.id)).map(again);
      const maybe = past ? [] : list.filter((t: any) => docNeed(t, e) === "maybe" && !have.has(t.id)).map(again);
      groups.push({ course: q.name, docs: miss, hasList: !!q.doc_group, maybe });
      // counted: the documents that are needed, plus any optional one already received (the same count as the Yatra checklist)
      const counted = list.filter((t: any) => docNeed(t, e) === "need" || have.has(t.id));
      total += counted.length; received += counted.filter((t: any) => have.has(t.id)).length;
      if (q.doc_group === "care") { classCourse = true; if (e.class_needed) classNeeded = classNeeded === "full" ? "full" : e.class_needed; }
    }

    const formLogged = Array.isArray(formRows) ? formRows.length > 0 : null;
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Australia/Sydney" });
    const cl = classOf(Array.isArray(bookRows) ? bookRows : null, today);
    const ctx: Ctx = {
      noPlacement: chased.length > 0 && chased.every((e: any) => e.placement_status === "confirmed_no_plc"),
      sender,
      since: (enr.length > 1 && chased[0] && chased[0].enrolled_on) || stu.first_contact_on || (enr[0] && enr[0].enrolled_on) || stu.created_at || null,
      outsideSydney: stu.outside_sydney === true,
      received, total, classCourse, classNeeded: cl.renewal && !cl.booking ? "none" : classNeeded,
      booking: cl.booking, today,
      placementDone: chased.length > 0 && chased.every((e: any) => e.placement_status === "plc_done"),
      paid: Array.isArray(payRows) && payRows.reduce((t: number, p: any) => t + Number(p.amount || 0), 0) >= 200,
    };
    // a payment follow-up of an enrolment whose documents are done gets a payment email; anything else, or anything that cannot be read, gets the usual one
    const pay = fuRow && fuRow.enrolment_id && String(fuRow.note || "").includes("follow-up: Payment") ? await payFor(fuRow, enr.length, jwt) : null;
    const tpl = await etLoad((q: string) => rest(q, jwt), pay ? paymentKey(pay.n) : followupKey(step));
    const first = greetName(stu.first_name);
    const d = withTemplate(pay ? paymentDraft(pay.n, first, pay.info, sender) : draftEmail(step, first, groups, formLogged, ctx), tpl, first, sender);
    const lastSent = lastRows[0] || null;

    // every document is in and nothing else is open (26 Dec 2026): an email that only says "we have everything" helps nobody, so staff are told what to change instead
    if (!pay && d.empty) return b.preview ? json({ ok: true, to, subject: "", body: "", missing: [], last_sent: lastSent, payment: false, all_in: true, empty: true, past: chased.length > 0 && chased.every((e: any) => PAY_STAGES.includes(String(e.stage || ""))) })
      : json({ error: "nothing_to_ask", message: "Every document is marked received, so there is nothing to ask for and nothing was sent." }, 409);

    if (b.preview) return json({ ok: true, to, subject: d.subject, body: d.body, missing: d.missing, last_sent: lastSent, payment: !!pay, all_in: !pay && groups.some((g) => g.hasList) && !d.missing.length });

    // view-only lock: only admins may send while it is on
    const canAct = await rest("rpc/nex_can_act", jwt, { method: "POST", body: "{}" }).then((v) => v === true).catch(() => false);
    if (!canAct) return json({ error: "view_only", message: "Yatra is view-only right now. You can look around, but changes are switched off." }, 403);

    const subject = clean(b.subject, 200).replace(/\n/g, " ").trim() || d.subject;
    const body = clean(b.body, 8000).trim() || d.body;
    if (lastSent && !b.force && Date.now() - new Date(lastSent.sent_at).getTime() < 24 * 3600 * 1000) {
      return json({ error: "recent", message: `This email was already sent by ${lastSent.sent_by || "someone"} in the last 24 hours.`, last_sent: lastSent }, 409);
    }
    if (!MAIL_URL || !MAIL_KEY) return json({ error: "not_configured", message: "Email sending isn't set up yet. The mail script URL and key still need to be added." }, 503);

    const mr = await fetch(MAIL_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ key: MAIL_KEY, to, subject, text: body, html: followupHtml(body, sender), replyTo: "", fromName: "Oscars Training Centre" }),
      redirect: "follow",
    });
    const mt = await mr.text();
    let mj: any = null;
    try { mj = JSON.parse(mt); } catch { /* not json */ }
    if (mj && mj.error === "daily_limit") return json({ error: "daily_limit", message: "The enrolment mailbox has reached its daily sending limit. Try again tomorrow.", remaining: 0 }, 429);
    if (!mr.ok || !mj || mj.ok !== true) {
      return json({ error: "mail_failed", message: (mj && mj.error) ? `The mail script said: ${String(mj.error).slice(0, 200)}` : "The mail script did not accept the email." }, 502);
    }

    await rest("nex_email_log", jwt, {
      method: "POST", headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ student_id: studentId, kind: "lead_followup", step, to_email: to, subject, body, sent_by: staff }),
    }, true);
    let ticked = false;
    if (step < 3) {
      try {
        // an app tab from before followup_id: a person can have a set open on two courses, so tick the newest one only
        const open = followupId ? null : await rest(`nex_followups?select=id&student_id=eq.${studentId}&kind=eq.lead_cycle&step=eq.${step}&done_at=is.null&order=cycle.desc&limit=1`, jwt);
        const tickId = followupId || (Array.isArray(open) && open[0] ? open[0].id : null);
        const r = !tickId ? [] : await rest(`nex_followups?student_id=eq.${studentId}&kind=eq.lead_cycle&step=eq.${step}&done_at=is.null&id=eq.${tickId}`, jwt, {
          method: "PATCH", headers: { Prefer: "return=representation" },
          body: JSON.stringify({ done_at: new Date().toISOString(), done_by: staff }),
        });
        ticked = Array.isArray(r) && r.length > 0;
      } catch { /* email already went; ticking is best effort */ }
    }
    return json({ ok: true, sent: true, to, ticked, remaining: typeof mj.remaining === "number" ? mj.remaining : null });
  } catch (e) {
    return json({ error: "server", message: (e as Error).message || "Something went wrong." }, 500);
  }
});
