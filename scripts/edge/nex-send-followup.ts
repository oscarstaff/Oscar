// YatraLine: the lead and payment follow-up emails, sent from the enrolment mailbox through the Apps Script mail relay (NEX_MAIL_URL / NEX_MAIL_KEY).
// POST { student_id, step (1 up), followup_id?, preview?, subject?, body?, force? }, { quota: true }, or { test: true, key, subject, body } (a test to a hub admin)
// The recipient is always the email on the student's record. Every read goes through the database's access rules with the caller's own token.
// Sending the 1st or 2nd ticks that follow-up off; from the 3rd the app does it, because it asks for the next date. followup_id must be this person's open lead follow-up with this number.
// Wording: saved by hub admins in Yatra > Admin > Emails (template.ts), else the built-in wording here. The parts worked out per student are tags (Draft.tags).
// Deployed as two files: index.ts (this file) and template.ts (= scripts/edge/email-template.ts), under 64 KB together.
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

// what staff were shown, signed, so the log keeps Yatra's own wording next to what was sent and a browser cannot make one up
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
const FORM_LINE = `Completed Enrolment Form: ${FORM_URL}`;
// The documents as the Student Centre Team writes them in its own emails (26 Dec 2026). A name that is not here goes out as it is in Yatra.
const DOC_WORDS: Record<string, string> = { "one australian id": "Australian ID (Photo ID, Driver's Licence, Bank Card)", "visa copy": "Visa (current)", "most recent academic certificate": "Academic Certificate (onshore or offshore)", "most recent resume": "Editable Resume (Word document)", "usi number": "USI Number (visit usi.gov.au to create or retrieve it)", "reference letter": "Reference letter or employer letter from your employer" };
const nice = (d: string) => { const i = d.indexOf(" (there was a problem"), a = i < 0 ? d : d.slice(0, i); return (DOC_WORDS[a.trim().toLowerCase()] || a) + (i < 0 ? "" : d.slice(i)); };
const isShort = (course: string) => /^HLTAID|first aid|\bCPR\b/i.test(course);
const ONLY_CLASS = "Please let us know if you would like to proceed, so we can book your class.";
const ASK_US = "If you have any questions or require assistance, please do not hesitate to contact us.";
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
// the two lines of a payment email that the team writes in bold
const BOLD_LINE = /^(DESCRIPTION\/REFERENCE:|Please share the screenshot of the payment)/;
const linkify = (s: string): string => BOLD_LINE.test(s) ? `<b>${linkText(s)}</b>` : linkText(s);
const linkText = (s: string) => escH(s).replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}" style="${BLUE}">${u}</a>`);
// The email frame (18 Dec 2026, Sanny: no yellow highlight, not hugging the left edge): a white card, 600px wide, centred on a
// light grey page, with room around the text. Tables, because that is what centres reliably in Gmail, Outlook and phone mail apps.
const frame = (inner: string) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f3f4f6;border-collapse:collapse">
<tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:100%;background-color:#ffffff;border:1px solid #e5e7eb;border-radius:8px;border-collapse:separate">
<tr><td style="padding:32px 36px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.5;color:#2b2b2b;text-align:left">
${inner}
</td></tr></table>
</td></tr></table>`;

// One document line. The enrolment form line shows a short link instead of the long web address.
const docItem = (l: string) => {
  const m = l.match(/^(\d+)\) (.*)$/)!;
  const text = m[2] === FORM_LINE ? `Completed Enrolment Form (<a href="${FORM_URL}" style="${BLUE};font-weight:bold">Click here</a>)` : linkify(m[2]);
  return `<tr><td valign="top" style="width:26px;padding:5px 0;color:#d9640a;font-weight:bold">${m[1]}.</td><td valign="top" style="padding:5px 0">${text}</td></tr>`;
};
// A run of numbered document lines becomes one soft grey panel with an orange edge, in place of the old yellow highlight.
const docPanel = (lines: string[]) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 18px;background-color:#f7f8fa;border-left:3px solid #d9640a;border-collapse:collapse">
<tr><td style="padding:10px 18px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse">${lines.map(docItem).join("")}</table></td></tr></table>`;

// The (possibly edited) plain text -> HTML: blank line = new paragraph, "* " lines = bullets, numbered document lines = one document panel.
// The styled signature and the logo are added only when the text still ends with the standard signature (with the same sender name).
export function followupHtml(body: string, sender = "", courses: string[] = []): string {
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
  // the name of the course is bold the first time it is said
  let html = out.join("\n");
  for (const c of courses) { const n = escH(c); if (n) html = html.replace(n, () => `<b>${n}</b>`); }
  return frame(`${html}\n${hasSig ? signHtml(sender) : ""}`);
}

// Is document type t needed on enrolment e? The same rule as docNeed in pipeline/pl-core.js: a care work document is needed when they said Yes,
// left out when they said No, and only asked for "if you have worked in care" while nobody has asked. Any other document is always needed.
export function docNeed(t: { only_if?: string | null }, e: { care_work?: boolean | null }): "need" | "maybe" | "off" {
  if (t && t.only_if === "optional") return "off";   // 28 Dec 2026: nice to have; the enrolment email asks once, a follow-up never chases it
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
  docsSent?: boolean;              // a real document is in: the enrolment form and the USI do not count, the form ticks those by itself
  paid?: boolean;                  // already a paying student: never asked whether they are still interested, or offered a hold
  owed?: "all" | "part" | "none" | null;   // what is still to pay on the one course being chased; null = not certain, so the wording stays general
  placementDone?: boolean;         // the placement of the enrolment being chased is finished
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const ymd = (d: string | null | undefined) => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10) : "");
const monthYear = (d: string) => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
const longDate = (d: string) => { const t = new Date(d + "T00:00:00Z"); return `${DAYS[t.getUTCDay()]} ${t.getUTCDate()} ${MONTHS[t.getUTCMonth()]}`; };
const PHONE = "0481487715";
const CLASS_TEAM = "kindly contact our team at 0402 462 830 | firstaidcpr.oscarstraining@gmail.com";

// Follow-up 4 on (18 Dec 2026): a different email for every student, built from their own record: their course, when they started,
// which documents we have and which are still missing (with the enrolment form link), their First Aid and CPR class, and whether they are
// outside Sydney. The opening, subject and closing also change with each follow-up number, so the same student does not get the same email twice.
function laterEmail(step: number, hi: string, sign: string, groups: Group[], list: string, listKnown: boolean, c: Ctx, missing: Draft["missing"], careExtra = ""): Draft {
  const course = groups.length ? groups.map((g) => g.course).join(" and ") : "";
  const forCourse = course ? `your enrolment for ${course}` : "your enrolment";
  const today = ymd(c.today) || new Date().toISOString().slice(0, 10);
  const r = c.paid && (step - 4) % 4 === 2 ? 3 : (step - 4) % 4;   // the 3rd kind asks if they are still interested: not for someone who has paid

  // the wording is the team's own, from the emails it sends by hand (support mailbox, 26 Dec 2026)
  const tail = course ? `: ${course}` : "";
  const subject = r === 2 ? `Follow Up on Your Enrolment${tail}` : list ? ["Follow Up on Remaining Documents", "Reminder to Send the Remaining Documents", "", "Remaining Documents"][r] + tail : `Follow Up on Your Enrolment${tail}`;
  const opening = [
    `I hope you are doing well. I just wanted to follow up regarding ${forCourse}.`,
    `Hope you are well. This is another reminder regarding ${forCourse}.`,
    `I hope you have been well. I am following up regarding ${forCourse}. I wanted to check if you are still interested in proceeding.`,
    `We hope you are doing well. This is a follow up regarding ${forCourse}.`,
  ][r];

  // documents
  let docs = "";
  if (!list) docs = listKnown ? "Thank you for providing the required documents." : ONLY_CLASS;
  else if (!groups.length) docs = `Could you please confirm which certificate you would like to enrol in, and send us the following documents:\n\n${list}`;
  else docs = `${c.docsSent ? "Thank you for providing the documents. However, to" : "To"} complete your documentation, we still require the following:\n\n${list}`;
  if (careExtra) docs += careExtra;

  // First Aid and CPR class (aged care and disability courses only)
  let cls = "";
  const b = c.booking;
  if (c.classCourse && c.classNeeded !== "none") {
    if (b && b.status === "booked" && (!b.date || b.date < today)) cls = "";   // the class has been and nobody has marked it yet: nothing is said, rather than something wrong
    else if (b && b.status === "attended") cls = "";
    else if (b && b.status === "booked" && b.date && b.date >= today) cls = `Your First Aid and CPR class has been booked for ${longDate(b.date)}.`;
    else if (c.outsideSydney) cls = "As you are located outside Sydney, you can complete your First Aid and CPR training near you and send us the certificate.";
    else if (b && b.status === "no_show" && b.date) cls = `You missed your First Aid and CPR class on ${longDate(b.date)}. To book a new date, ${CLASS_TEAM}`;
    else cls = `For your First Aid and CPR class booking, ${CLASS_TEAM}`;
  }

  const closing = `${list ? "Kindly send us the required documents at your earliest convenience. " : ""}If you have any questions or need any assistance, please do not hesitate to contact us at ${PHONE}.${step >= 6 && !c.paid ? " If you would like to put your enrolment on hold, please let us know." : ""}`;

  const body = [hi, opening, docs, cls, closing, sign].filter(Boolean).join("\n\n");
  return { subject, body, missing, empty: listKnown && !list && !careExtra && !cls, tags: { "Course": course || FALLBACK_COURSE, "Subject line": subject, "Opening": opening, "Documents": docs, "Class update": cls, "Closing": closing } };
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
  const docLine = (d: string) => (isFormDoc(d) ? FORM_LINE : nice(d));
  let fallbackDocs = DEFAULT_DOCS;
  if (formLogged === true) fallbackDocs = DEFAULT_DOCS.filter((d) => !isFormDoc(d));
  let list = "";
  if (!listKnown) list = numbered(fallbackDocs.map(docLine));
  else if (withDocs.length === 1) list = numbered(withDocs[0].docs.map(docLine));
  else if (withDocs.length > 1) list = withDocs.map((g) => `${g.course}\n\n${numbered(g.docs.map(docLine))}`).join("\n\n");
  const shortOnly = groups.length > 0 && groups.every((g) => !g.hasList && isShort(g.course));   // First Aid or CPR alone: there is no document list for it
  if (shortOnly) list = "";
  const missing = withDocs.map((g) => ({ course: g.course, docs: g.docs }));
  const careDocs = Array.from(new Set(groups.flatMap((g) => g.maybe || [])));
  const careExtra = careDocs.length ? `\n\nIf you have worked in aged care or disability care, please also send us:\n\n${careDocs.map((d) => `* ${nice(d)}`).join("\n")}` : "";

  // nothing to ask for (26 Dec 2026): follow-ups 1 to 3 used to ask for "outstanding documents" anyway
  if (step <= 3 && (shortOnly || (listKnown && !withDocs.length))) {
    return {
      subject: `Your ${courseText} enrolment`, missing, fixed: true, empty: !shortOnly && !careExtra,
      body: shortOnly
        ? `${hi}\n\nI hope you are doing well. I just wanted to follow up regarding your enrolment for ${courseText}.\n\n${ONLY_CLASS}\n\n${sign}`
        : `${hi}\n\nThank you for providing the documents for ${courseText}.${careExtra}\n\n${ASK_US}\n\n${sign}`,
    };
  }
  // 1, 2 and 3 in the team's own words (26 Dec 2026)
  const which = groups.length ? "" : "\n\nAlso, please confirm which certificate you would like to enrol in.";
  const docList = `${list}${careExtra}${which}`, tagsAll = { "Course": courseText, "Missing documents": docList };
  if (step === 1) {
    const ask = ctx.docsSent ? `Thank you for providing the documents for ${courseText}.\n\nHowever, to complete your documentation, we still require the following:\n\n${docList}`
      : `We hope you are doing well. This is a follow up regarding the documents that were due for submission for ${courseText}. To complete your documentation, we still require the following:\n\n${docList}`;
    return { subject: "Remaining Documents", body: `${hi}\n\n${ask}\n\nPlease send the required documents at your earliest convenience.\n\n${ASK_US}\n\n${sign}`, missing, tags: { ...tagsAll, "Document request": ask } };
  }
  if (step === 2) return { subject: "Reminder to Send the Remaining Documents", missing, tags: tagsAll,
    body: `${hi}\n\nThis is a reminder to send us the following documents to complete your enrolment for ${courseText}:\n\n${docList}\n\nKindly send us the documents at your earliest convenience.\n\n${ASK_US}\n\n${sign}` };
  if (step >= 4) return laterEmail(step, hi, sign, groups, list, listKnown, ctx, missing, careExtra);
  // Only the steps that are still to come for this student (26 Dec 2026): no class step when it is done or not needed, no placement when the status is No, it is done, or the course is not a care one.
  const today = ymd(ctx.today) || new Date().toISOString().slice(0, 10), bk = ctx.booking, booked = !!(bk && bk.status === "booked" && bk.date && bk.date >= today);
  const other = groups.length > 0 && ctx.classCourse === false, classOff = other || ctx.classNeeded === "none" || !!(bk && (bk.status === "attended" || (bk.status === "booked" && !booked)));
  const place = !ctx.noPlacement && !ctx.placementDone && !other;
  // the certificate line only talks about paying when something is still owed (26 Dec 2026)
  const pays = ctx.owed === "none" ? "" : ctx.owed === "part" ? " and the remaining balance has been paid" : " and full payment has been made";
  const process = [
    classOff ? "" : booked ? `* Attend your First Aid and CPR class on ${longDate(bk!.date!)}.` : "* Attend the required First Aid & CPR training. (1-2 Days)",
    ...(place ? ["* Complete and return the required placement documents. (We will send the requirement list)",
      "* We will then arrange 120 hours of placement based on availability, timing and location, with your approval.",
      "* If you are currently studying and unable to commence placement, we can arrange placement around your study break, provided all required documents and information are completed and submitted beforehand. Alternative options may also be available.",
      "* Your Certificate will be issued once the placement logbook is completed" + pays + "."]
      : ["* Send us any documents still outstanding.", "* Your Certificate will be issued once everything for your course is complete" + pays + "."])].filter(Boolean).join("\n");
  return { subject: "Reminder to Send the Remaining Documents for Enrolment", missing, tags: { ...tagsAll, "Process": process },
    body: `${hi}\n\nHope you are well. This is another reminder to send us the following documents required for your enrolment for ${courseText}:\n\n${docList}\n\nKindly send us the documents at your earliest convenience.\n\nPlease refer to the process below:\n\n${process}\n\n${ASK_US}\n\n${sign}` };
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
const dollars = (n: number) => "$" + (n % 1 ? n.toFixed(2) : String(n));   // $1300, as the team writes it
// paid: what is confirmed on this enrolment less refunds; null = not certain, so only the fee is shown. Never a guessed amount.
export type PayInfo = { name?: string; code?: string; fee?: unknown; defaultFee?: unknown; paid?: number | null; agent?: boolean; placement?: boolean; plc?: string | null; min?: number | null };
export function paymentTags(p: PayInfo): Record<string, string> {
  const open = p.code === "AIN-PLACEHOLDER", fee = Number(p.fee) > 0 ? Number(p.fee) : 0, paid = typeof p.paid === "number" && isFinite(p.paid) ? Math.max(0, p.paid) : null;
  const course = open ? "aged care course" : String(p.name || "").replace(/[*\[\]<>]/g, "").replace(/\s+/g, " ").trim() || "course";
  let lines: string[];
  if (p.agent) lines = ["Amount: as agreed with your agent"];
  else if (open && (!fee || fee === Number(p.defaultFee))) lines = ["Amount: $1300 for Certificate III or $1500 for Certificate IV"];   // the certificate is not chosen yet
  else if (!fee) lines = ["Amount: please contact us to confirm"];
  else lines = [`Amount: ${dollars(fee)}`, ...(!paid || paid >= fee ? [] : [`Total amount paid so far: ${dollars(paid)}`, `Outstanding Balance: ${dollars(fee - paid)}`])];
  const min = Number(p.min) > 0 ? Number(p.min) : 0, none = p.plc === "confirmed_no_plc" && !p.agent && p.placement !== false, owes = !fee || (paid || 0) < fee;
  // A course with no placement at all (placement: false, for example cookery) says nothing about placement, whatever its status (29 Dec 2026).
  // Placement status No: the full fee, no $500 and no paying in parts (Sanny, 25 Dec 2026). Not decided: both are said, as the answer is not known. Done: nothing about looking for one.
  const note = p.agent ? "" : none ? (owes ? "Please note that you cannot complete the placement component after your certificate has been processed." : "")
    : !p.placement || !min || (paid || 0) >= min || p.plc === "plc_done" ? ""
    : p.plc === "plc_interested" ? `You must pay at least ${dollars(min)} for our team to arrange placement for you.`
    : `Please confirm whether you want to proceed with placement, so that we can move forward accordingly. You must pay at least ${dollars(min)} for our team to arrange placement for you.`;
  return {
    "Course": course,
    "Fee details": lines.join("\n"),
    "Application note": none ? "We will process your application without placement." : "",
    "Placement note": note,
  };
}
export function paymentDraft(n: number, first: string, p: PayInfo, sender = ""): Draft {
  const tags = paymentTags(p), key = paymentKey(n), name = etFirst(first) || "Student";
  const course = tags["Course"], app = tags["Application note"];
  const subject = key === "followup_pay_1" ? "Payment Details" : "Payment Reminder";
  const opening = key === "followup_pay_1" ? `Thank you for providing the required documents.\n\nWe are pleased to confirm that your documents for the ${course} have been approved.`
    : key === "followup_pay_2" ? `This is a reminder to make the payment so we can move forward with issuing your ${course}.`
    : `Hope you are well. This is another reminder to make the payment so we can move forward with issuing your ${course}.`;
  const body = [`Dear ${name},`, opening, app, `Your outstanding amount for the certification is:\n${tags["Fee details"]}`, "DESCRIPTION/REFERENCE: Applicant Name + The Certificate you are proceeding with",
    "Please reply to this email and we will send you the payment details.", "Please share the screenshot of the payment and mention the account holder name you paid from if paying from someone else's bank account.",
    tags["Placement note"], key === "followup_pay_later" ? "If you have any concerns regarding the payment, let us know so we can assist you." : "", signText(sender)].filter(Boolean).join("\n\n");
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

// Where the money stands on one enrolment (26 Dec 2026): confirmed less refunds, and what staff have added that is still waiting to be checked. null = cannot be certain.
// A payment on no course counts when this is their only one; with two or more it could be for either.
export function moneyOf(pays: any[] | null, refs: any[] | null, enrolmentId: string, enrolments: number): { paid: number | null; waiting: number } {
  const l = (Array.isArray(pays) ? pays : []).filter((p) => !p.voided_at), sum = (x: any[]) => x.reduce((t, p) => t + Number(p.amount || 0), 0), ok = l.filter((p) => p.verify_status === "confirmed");
  const mine = (p: any) => p.enrolment_id === enrolmentId || (!p.enrolment_id && enrolments <= 1), unsure = enrolments > 1 && ok.some((p) => !p.enrolment_id);
  return { paid: !Array.isArray(pays) || !Array.isArray(refs) || unsure ? null : sum(ok.filter(mine)) - sum(refs), waiting: sum(l.filter((p) => p.verify_status === "pending_verification" && (mine(p) || !p.enrolment_id))) };
}
// the fee to measure against; 0 = not known (no fee, or the certificate is not chosen yet so the fee is only the usual one)
const feeOf = (fee: unknown, q: any) => (!q || (q.code === "AIN-PLACEHOLDER" && Number(fee) === Number(q.default_fee)) ? 0 : Number(fee) || 0);
export const owedOf = (fee: number, paid: number | null): "all" | "part" | "none" | null => (paid === null || !(fee > 0) ? null : paid >= fee ? "none" : paid > 0 ? "part" : "all");
export const PAY_STOP: Record<string, string> = {
  settled: "This course is already paid in full, so there is nothing to ask for and nothing was sent.",
  waiting: "A payment for this student is waiting to be checked, so nothing was sent. Check it in Payments first.",
};

// what a payment email needs to know, read as the caller. null = not a payment email after all.
async function payFor(fu: any, enrolments: number, jwt: string): Promise<{ n: number; info: PayInfo; stop: "" | "settled" | "waiting"; waiting: number } | null> {
  const e = (await rest(`nex_enrolments?id=eq.${fu.enrolment_id}&deleted_at=is.null&select=id,stage,fee,agent_id,placement_status,nex_students(agent_id),nex_qualifications(name,code,default_fee,doc_group)`, jwt))[0];
  if (!e || !isPaymentFollowup(fu.note, e.stage)) return null;
  const q = e.nex_qualifications || {};
  const [rows, pays, refs, min] = await Promise.all([
    rest(`nex_followups?enrolment_id=eq.${e.id}&kind=eq.lead_cycle&select=cycle,step,note`, jwt).catch(() => null),
    rest(`nex_payments?student_id=eq.${fu.student_id}&voided_at=is.null&pay_for=is.null&select=amount,enrolment_id,verify_status`, jwt).catch(() => null),
    rest(`nex_refunds?enrolment_id=eq.${e.id}&select=amount`, jwt).catch(() => null),
    rest("rpc/nex_placement_min_paid", jwt, { method: "POST", body: "{}" }).catch(() => null),
  ]);
  const { paid, waiting } = moneyOf(pays, refs, e.id, enrolments);   // not certain = no amount is shown
  // never ask for money they have paid: nothing goes when the course is paid in full, or while a payment is waiting to be checked
  const stop = owedOf(feeOf(e.fee, q), paid) === "none" ? "settled" : waiting > 0 ? "waiting" : "";
  return { stop, waiting, n: paymentNumber(rows, Number(fu.cycle), Number(fu.step)), info: { name: q.name, code: q.code, fee: e.fee, defaultFee: q.default_fee, paid, agent: !!(e.agent_id || (e.nex_students && e.nex_students.agent_id)), placement: ["care", "childcare"].includes(q.doc_group), plc: e.placement_status, min: min === null ? null : Number(min) } };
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
      const who = "S. Staff", sample = payN ? paymentDraft(payN, "Robin", { name: "Certificate III in Individual Support", fee: 1300, paid: 0, placement: true, plc: "plc_interested", min: 500 }, who) : draftEmail(step, "Robin", [{ course: "Certificate III in Individual Support", docs: ["Enrolment form", "Passport", "Resume"], hasList: true }], null, { sender: who, docsSent: true, received: 3, total: 6, classCourse: true, classNeeded: "full" });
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
      rest(`nex_enrolments?student_id=eq.${studentId}&deleted_at=is.null&select=id,stage,fee,qualification_id,class_needed,enrolled_on,created_at,placement_status,care_work&order=created_at.asc`, jwt)
        .catch(() => { cwOff = true; return rest(`nex_enrolments?student_id=eq.${studentId}&deleted_at=is.null&select=id,stage,fee,qualification_id,class_needed,enrolled_on,created_at,placement_status&order=created_at.asc`, jwt); }),
      rest("nex_qualifications?select=id,name,doc_group,code,default_fee", jwt),
      rest("nex_doc_types?active=eq.true&select=id,group_key,name,only_if&order=position", jwt)
        .catch(() => rest("nex_doc_types?active=eq.true&select=id,group_key,name&order=position", jwt)),
      rest(`nex_email_log?student_id=eq.${studentId}&kind=eq.lead_followup&step=eq.${step}&order=sent_at.desc&limit=1&select=sent_at,sent_by`, jwt),
      (step >= 2)
        ? rest(`nex_enrolment_form_log?student_id=eq.${studentId}&limit=1&select=id`, jwt).catch(() => null)   // unreadable = unknown: nothing is dropped or added because of it
        : Promise.resolve(null),
      (step >= 3)   // the 3rd email and the personal ones mention their First Aid and CPR class; unreadable = as if none was booked
        ? rest(`nex_class_bookings?student_id=eq.${studentId}&status=neq.rescheduled&select=status,created_at,nex_class_sessions!inner(class_date,kind)&order=created_at.desc&limit=20`, jwt).catch(() => null)
        : Promise.resolve(null),
      (step >= 3) ? rest(`nex_payments?student_id=eq.${studentId}&voided_at=is.null&pay_for=is.null&select=amount,enrolment_id,verify_status`, jwt).catch(() => null) : Promise.resolve(null),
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
    let received = 0, total = 0, docsSent = false, classCourse = false, classNeeded: string | null = null;
    for (const e of chased) {
      const q = quals.find((x: any) => x.id === e.qualification_id);
      if (!q) continue;
      const have = new Set(got.filter((g: any) => g.enrolment_id === e.id).map((g: any) => g.doc_type_id));
      const list = q.doc_group ? types.filter((t: any) => t.group_key === q.doc_group).map((t: any) => (cwOff && t.only_if === "care_work" ? { ...t, only_if: null } : t)) : [];
      const again = (t: any) => probs.some((p) => p.enrolment_id === e.id && p.doc_type_id === t.id) && !isFormDoc(t.name) ? `${t.name} (there was a problem with the one we have, please send it again)` : t.name;
      const past = PAY_STAGES.includes(String(e.stage || ""));   // the status says the documents are done: nothing is asked for, ticked or not
      const miss = past ? [] : list.filter((t: any) => docNeed(t, e) === "need" && !have.has(t.id)).map(again);
      const maybe = past ? [] : list.filter((t: any) => docNeed(t, e) === "maybe" && !have.has(t.id)).map(again);
      groups.push({ course: q.name, docs: miss, hasList: !!q.doc_group, maybe });
      // counted: the documents that are needed, plus any optional one already received (the same count as the Yatra checklist)
      const counted = list.filter((t: any) => docNeed(t, e) === "need" || have.has(t.id));
      total += counted.length; received += counted.filter((t: any) => have.has(t.id)).length;
      if (counted.some((t: any) => have.has(t.id) && !/^((completed )?enrolment form|usi\b)/i.test(t.name))) docsSent = true;
      if (q.doc_group === "care") { classCourse = true; if (e.class_needed) classNeeded = classNeeded === "full" ? "full" : e.class_needed; }
    }

    const formLogged = Array.isArray(formRows) ? formRows.length > 0 : null;
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Australia/Sydney" });
    const cl = classOf(Array.isArray(bookRows) ? bookRows : null, today);
    // the 3rd email says what is left to pay: only for one course, and only when it is certain
    const one = step === 3 && chased.length === 1 ? (chased[0] as any) : null, oneRefs = one && Array.isArray(payRows) && payRows.length ? await rest(`nex_refunds?enrolment_id=eq.${one.id}&select=amount`, jwt).catch(() => null) : [];
    const ctx: Ctx = {
      owed: one ? owedOf(feeOf(one.fee, quals.find((x: any) => x.id === one.qualification_id)), moneyOf(payRows, oneRefs, one.id, enr.length).paid) : null,
      noPlacement: chased.length > 0 && chased.every((e: any) => e.placement_status === "confirmed_no_plc"),
      sender,
      since: (enr.length > 1 && chased[0] && chased[0].enrolled_on) || stu.first_contact_on || (enr[0] && enr[0].enrolled_on) || stu.created_at || null,
      outsideSydney: stu.outside_sydney === true,
      received, total, docsSent, classCourse, classNeeded: cl.renewal && !cl.booking ? "none" : classNeeded,
      booking: cl.booking, today,
      placementDone: chased.length > 0 && chased.every((e: any) => e.placement_status === "plc_done"),
      paid: Array.isArray(payRows) && payRows.filter((p: any) => p.verify_status === "confirmed").reduce((t: number, p: any) => t + Number(p.amount || 0), 0) >= 200,
    };
    // a payment follow-up of an enrolment whose documents are done gets a payment email; anything else, or anything that cannot be read, gets the usual one
    const pay = fuRow && fuRow.enrolment_id && String(fuRow.note || "").includes("follow-up: Payment") ? await payFor(fuRow, enr.length, jwt) : null;
    const tpl = await etLoad((q: string) => rest(q, jwt), pay ? paymentKey(pay.n) : followupKey(step));
    const first = greetName(stu.first_name);
    const d = withTemplate(pay ? paymentDraft(pay.n, first, pay.info, sender) : draftEmail(step, first, groups, formLogged, ctx), tpl, first, sender);
    const lastSent = lastRows[0] || null;

    if (pay && pay.stop) return b.preview ? json({ ok: true, to, subject: "", body: "", missing: [], last_sent: lastSent, payment: true, all_in: true, empty: true, pay_stop: pay.stop, waiting: pay.waiting })
      : json({ error: "nothing_to_ask", message: PAY_STOP[pay.stop] }, 409);
    // every document is in and nothing else is open (26 Dec 2026): an email that only says "we have everything" helps nobody, so staff are told what to change instead
    if (!pay && d.empty) return b.preview ? json({ ok: true, to, subject: "", body: "", missing: [], last_sent: lastSent, payment: false, all_in: true, empty: true, past: chased.length > 0 && chased.every((e: any) => PAY_STAGES.includes(String(e.stage || ""))) })
      : json({ error: "nothing_to_ask", message: "Every document is marked received, so there is nothing to ask for and nothing was sent." }, 409);

    if (b.preview) return json({ ok: true, to, subject: d.subject, body: d.body, sig: await draftSig(studentId, String(step), d.subject, d.body), missing: d.missing, last_sent: lastSent, payment: !!pay, all_in: !pay && groups.some((g) => g.hasList) && !d.missing.length });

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
      body: JSON.stringify({ key: MAIL_KEY, to, subject, text: body, html: followupHtml(body, sender, pay ? [d.tags!["Course"]] : groups.map((g) => g.course)), replyTo: "", fromName: "Oscars Training Centre" }),
      redirect: "follow",
    });
    const mt = await mr.text();
    let mj: any = null;
    try { mj = JSON.parse(mt); } catch { /* not json */ }
    if (mj && mj.error === "daily_limit") return json({ error: "daily_limit", message: "The enrolment mailbox has reached its daily sending limit. Try again tomorrow.", remaining: 0 }, 429);
    if (!mr.ok || !mj || mj.ok !== true) {
      return json({ error: "mail_failed", message: (mj && mj.error) ? `The mail script said: ${String(mj.error).slice(0, 200)}` : "The mail script did not accept the email." }, 502);
    }

    // the wording Yatra wrote: the one staff were shown when its signature checks out, else the one written now
    const shown = typeof b.sig === "string" && typeof b.orig_subject === "string" && typeof b.orig_body === "string" && b.sig === await draftSig(studentId, String(step), b.orig_subject, b.orig_body);
    await rest("nex_email_log", jwt, {
      method: "POST", headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ student_id: studentId, kind: "lead_followup", step, to_email: to, subject, body, sent_by: staff, orig_subject: shown ? b.orig_subject : d.subject, orig_body: shown ? b.orig_body : d.body }),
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
