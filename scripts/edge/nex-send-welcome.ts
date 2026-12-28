// YatraLine: send the enrolment email to a new lead, from the SUPPORT mailbox.
// Called by the database (nex_welcome_kick) the moment a lead with an email is added, and every 5 minutes to retry what is still waiting.
// POST {} with the header x-cron-secret. It sends every row in nex_welcome_mail that is 'pending' (or 'failed' with fewer than 3 tries).
// The recipient is ALWAYS the student record's email at the moment of sending (so a corrected address is used), or the email stored on the row when
// the record has none, is archived or cannot be read; nothing in the request can change it. A valid address used is written back to to_email.
// Sent through the same Nex mail relay as the follow-up emails (NEX_MAIL_URL / NEX_MAIL_KEY, the support mailbox). Set NEX_MAIL4_URL / NEX_MAIL4_KEY only to use a different sender. The relay (scripts/nex-mail-relay.gs) uses the html field when it is sent, otherwise it turns the text into simple HTML.
// Deploy with verify_jwt OFF (the caller is the database; the secret above is the check). Needs the usual SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.
// 24 Dec 2026: hub admins can edit the wording in Yatra > Admin > Emails (template.ts). POST { test: true, subject, body } with a hub admin's own sign-in sends them a test of it (etTest checks who they are).
// 28 Dec 2026: the email follows the course. A care course (the 'care' document list), no course, or a course with no document list gets 'welcome'; any other course gets 'welcome_course' with its own documents.
// 28 Dec 2026: a course without the Google enrolment form gets its checklist attached as a Word file, once the mail script says it can attach files (its quota answer has files: true); until then the email lists the details instead.
// Deployed as four files: index.ts (this file), email.ts (= scripts/edge/welcome-email.ts), template.ts (= scripts/edge/email-template.ts) and checklist.ts (= scripts/edge/checklist-file.ts).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { courseDocList, courseFirstStep, courseHasForm, COURSE_BODY, welcomeText, welcomeHtml, WELCOME_SUBJECT } from "./email.ts";
import { etFirst, etLoad, etMake, etTest } from "./template.ts";
import { checklistDocx, checklistName } from "./checklist.ts";

const SB = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SRK = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const MAIL_URL = Deno.env.get("NEX_MAIL4_URL") || Deno.env.get("NEX_MAIL_URL") || "";   // the follow-up sender (support mailbox) unless a separate one is set
const MAIL_KEY = Deno.env.get("NEX_MAIL4_KEY") || Deno.env.get("NEX_MAIL_KEY") || "";
const FROM_NAME = "Oscars Training Centre Support";
const MAX_TRIES = 3;
const MAX_AGE_MS = 3 * 24 * 3600 * 1000;   // a row waiting longer than this (the mailbox was never connected) is not sent by surprise days later; use Send again on the student

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };   // the page calls this function only for a test
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const EMAIL_RE = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]{2,}$/;

async function rest(path: string, init: RequestInit = {}) {
  const r = await fetch(`${SB}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: SRK, Authorization: `Bearer ${SRK}`, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  const txt = await r.text();
  let data: any = null;
  try { data = txt ? JSON.parse(txt) : null; } catch { data = txt; }
  if (!r.ok) throw new Error((data && (data.message || data.hint)) || `Database error ${r.status}`);
  return data;
}

// The course of the newest enrolment when it has its own document list, or null for the standard (care) email. A read that fails throws: the email waits for the next try rather than asking for the wrong documents.
async function ownCourse(studentId: string): Promise<{ name: string; list: string; types: any[] } | null> {
  const e = (await rest(`nex_enrolments?student_id=eq.${studentId}&deleted_at=is.null&select=qualification_id&order=created_at.desc,id.desc&limit=1`))[0];
  if (!e || !e.qualification_id) return null;
  const q = (await rest(`nex_qualifications?id=eq.${e.qualification_id}&select=name,doc_group`))[0];
  if (!q || !q.doc_group || q.doc_group === "care") return null;
  const types = await rest(`nex_doc_types?group_key=eq.${encodeURIComponent(q.doc_group)}&active=is.true&select=name,note,only_if&order=position,name`), list = courseDocList(types);
  return list ? { name: String(q.name).replace(/[\[\]*<>]/g, "").trim(), list, types } : null;
}

// can the mail script attach files? An older script ignores them, so the email must not promise one.
async function canAttach(): Promise<boolean> {
  try {
    const r = await fetch(MAIL_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ key: MAIL_KEY, action: "quota" }), redirect: "follow", signal: AbortSignal.timeout(8000) });
    return JSON.parse(await r.text()).files === true;
  } catch { return false; }
}
function checklist(course: string, types: any[], have: Record<string, string>) {
  let s = "";
  for (const c of checklistDocx(course, types, have)) s += String.fromCharCode(c);
  return [{ name: checklistName(course), type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", data: btoa(s) }];
}
const SAMPLE = [{ name: "Passport" }, { name: "Visa copy", note: "Old visa as well as current" }, { name: "Most recent resume", note: "Word file" }, { name: "Payslips", only_if: "optional" }];

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);
  try {
    const b = await req.json().catch(() => ({}));
    if (b && b.test) {
      const key = b.key === "welcome_course" ? "welcome_course" : "welcome";
      const file = key === "welcome_course" && !!MAIL_URL && await canAttach(), name = "Certificate III in Commercial Cookery";
      const [o, st] = await etTest({ files: file ? checklist(name, SAMPLE, { "Full name": "Robin Sample" }) : undefined, SB, ANON, jwt: (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, ""), key, subject: b.subject, body: b.body, mailUrl: MAIL_URL, mailKey: MAIL_KEY, fromName: FROM_NAME,
        make: (t: any) => etMake(t, key, { "First name": "Robin", "Staff name": "S. Staff", "Course": name, "First step": courseFirstStep(SAMPLE, file), "Document list": courseDocList(SAMPLE) }) });
      return json(o, st);
    }
    const secret = req.headers.get("x-cron-secret") || "";
    const ok = await rest("rpc/cron_secret_ok", { method: "POST", body: JSON.stringify({ p: secret }) }).catch(() => false);
    if (ok !== true) return json({ error: "forbidden" }, 403);
    if (!MAIL_URL || !MAIL_KEY) return json({ ok: true, sent: 0, note: "The mail sender isn't connected (NEX_MAIL_URL / NEX_MAIL_KEY)." });

    // anything stuck in 'sending' for over 10 minutes (the function stopped half way) goes back to waiting
    const stale = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    await rest(`nex_welcome_mail?status=eq.sending&updated_at=lt.${stale}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ status: "pending" }) }).catch(() => null);

    const rows: any[] = await rest(`nex_welcome_mail?or=(status.eq.pending,and(status.eq.failed,attempts.lt.${MAX_TRIES}))&select=student_id,to_email,attempts,created_at,created_by&order=created_at&limit=20`);
    const tpl = rows.length ? await etLoad((q: string) => rest(q), "welcome") : null;   // the hub admins' own wording, if they saved one
    const tplCourse = rows.length ? await etLoad((q: string) => rest(q), "welcome_course") : null;
    let sent = 0, failed = 0, skipped = 0;
    let attach: boolean | null = null;   // asked once per run, only when a course needs it
    for (const row of rows) {
      // take the row: only one run can win this update
      const mine: any[] = await rest(`nex_welcome_mail?student_id=eq.${row.student_id}&or=(status.eq.pending,status.eq.failed)&attempts=lt.${MAX_TRIES}`, {
        method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ status: "sending" }),
      });
      if (!mine.length) continue;
      let to = String(row.to_email || "").trim(), first = "";
      const have: Record<string, string> = {};   // typed into the checklist for them
      try {
        const st = await rest(`nex_students?id=eq.${row.student_id}&select=first_name,last_name,phone,email,deleted_at`);
        const rec = st && st[0];
        first = String((rec && rec.first_name) || "").trim().split(/\s+/)[0].replace(/[\u0000-\u001f<>]/g, "").slice(0, 40);
        const now = rec && !rec.deleted_at ? String(rec.email || "").trim().toLowerCase() : "";
        if (now) { to = now; have["Full name"] = [rec.first_name, rec.last_name].map((v: any) => String(v || "").trim()).filter(Boolean).join(" ").slice(0, 120); have["Mobile number"] = String(rec.phone || "").trim().slice(0, 40); have["Email"] = now; }
      } catch { /* send to the address on the row, without a name */ }
      const fail = async (msg: string, count = true) => rest(`nex_welcome_mail?student_id=eq.${row.student_id}`, {
        method: "PATCH", headers: { Prefer: "return=minimal" },
        body: JSON.stringify({ status: "failed", attempts: row.attempts + (count ? 1 : 0), last_error: msg.slice(0, 300), ...(EMAIL_RE.test(to) ? { to_email: to } : {}) }),
      });
      if (!EMAIL_RE.test(to)) { await rest(`nex_welcome_mail?student_id=eq.${row.student_id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ status: "failed", attempts: MAX_TRIES, last_error: "The email address is not valid." }) }); skipped++; continue; }
      if (Date.now() - new Date(row.created_at).getTime() > MAX_AGE_MS && row.attempts === 0) {
        await rest(`nex_welcome_mail?student_id=eq.${row.student_id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ status: "failed", attempts: MAX_TRIES, last_error: "Waited more than 3 days to be sent. Use Send enrolment email on the student to send it now." }) });
        skipped++; continue;
      }
      // sign with the name of the staff member who added the lead (created_by is their name); blank for imports.
      // 21 Dec 2026: in the style they picked in their Yatra profile (staff_sign_name, default "T. Yuzu"); the first name until that has run.
      const who = String(row.created_by || "").trim();
      let sender = who.split(/\s+/)[0].replace(/[\u0000-\u001f<>]/g, "").slice(0, 40);
      if (who) {
        try {
          const v = String((await rest("rpc/staff_sign_name", { method: "POST", body: JSON.stringify({ p_name: who }) })) || "")
            .replace(/[\u0000-\u001f\u007f<>&"]/g, "").replace(/\s+/g, " ").trim().slice(0, 60);
          if (v) sender = v;
        } catch { /* keep the first name */ }
      }
      try {
        const course = await ownCourse(row.student_id);
        let files: any[] | undefined;
        if (course && !courseHasForm(course.types)) {
          if (attach === null) attach = await canAttach();
          if (attach) files = checklist(course.name, course.types, have);
        }
        const vals = { "First name": etFirst(first) || "Student", "Staff name": sender, "Course": course ? course.name : "", "First step": course ? courseFirstStep(course.types, !!files) : "", "Document list": course ? course.list : "" };
        const m = course ? (tplCourse && etMake(tplCourse, "welcome_course", vals)) || etMake({ subject: WELCOME_SUBJECT, body: COURSE_BODY }, "welcome_course", vals)
          : (tpl && etMake(tpl, "welcome", vals)) || { subject: WELCOME_SUBJECT, body: welcomeText(first, sender), html: welcomeHtml(first, sender) };
        const mr = await fetch(MAIL_URL, {
          method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, redirect: "follow",
          body: JSON.stringify({ key: MAIL_KEY, to, subject: m.subject, text: m.body, html: m.html, fromName: FROM_NAME, attachments: files }),
        });
        const mt = await mr.text();
        let mj: any = null;
        try { mj = JSON.parse(mt); } catch { /* not json */ }
        if (mj && mj.error === "daily_limit") {   // not this person's fault: put it back and stop for today
          await rest(`nex_welcome_mail?student_id=eq.${row.student_id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ status: "pending", last_error: "The support mailbox reached its daily limit. It will send when the limit resets." }) });
          break;
        }
        if (!mr.ok || !mj || mj.ok !== true) throw new Error(mj && mj.error ? `The mail script said: ${String(mj.error).slice(0, 200)}` : "The mail script did not accept the email.");
        await rest(`nex_welcome_mail?student_id=eq.${row.student_id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ status: "sent", sent_at: new Date().toISOString(), last_error: null, attempts: row.attempts + 1, to_email: to }) });
        sent++;
      } catch (e) { await fail((e as Error).message || "Could not send."); failed++; }
    }
    return json({ ok: true, sent, failed, skipped });
  } catch (e) {
    return json({ error: "server", message: (e as Error).message || "Something went wrong." }, 500);
  }
});
