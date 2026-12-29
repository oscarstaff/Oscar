// Yatra: the cash receipt email (Sanny, 30 Dec 2026). After a cash payment is saved the page asks; a person presses Send. Never automatic.
// POST { payment_id, preview: true }  ->  { ok, to, seen, subject, body, status }      POST { payment_id, to, seen, subject, body, again }  ->  { ok, sent, to, remaining }
// It leaves from the studentcentres2020 mailbox and only from there: NEX_MAIL5_URL / NEX_MAIL5_KEY, with no other mailbox to fall back on.
// The recipient is always the email on the student's record, the amount and date are the payment's. One payment, one email: the database (nex_cash_mail_claim) gives the turn to one press.
// What staff read is what goes: Send hands back the student, amount, date and address the preview showed, and if any of them has changed since, nothing is sent.
// An answer from the mailbox that cannot be read is "may have gone" (check), never a failure: telling staff it failed would send it twice. Deploy with verify_jwt ON.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const SB = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const MAIL_URL = Deno.env.get("NEX_MAIL5_URL") || "";
const MAIL_KEY = Deno.env.get("NEX_MAIL5_KEY") || "";

export const KIND = "cash_receipt", SUBJECT = "Cash Payment Received", TEAM = "Student Centre Team";
export const dmy = (d: string) => String(d || "").slice(0, 10).split("-").reverse().join("-");
export const dollars = (n: unknown) => { const v = Number(n) || 0; return "$" + v.toLocaleString("en-AU", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 }); };
// the wording the team already sends from that mailbox
export const cashBody = (first: string, amount: unknown, paidOn: string, sender: string) => `Hi${first ? " " + first : ""},

This email is to confirm that we have received your cash payment of ${dollars(amount)} on ${dmy(paidOn)}.

Thank you for your payment.

Please feel free to contact us if you require any further information.

Best Regards,

${sender ? sender + "\n" : ""}${TEAM}
P: 0403031343
L: 0295997373
E: studentcentres2020@gmail.com
Address: Suite 5/5 King St, Rockdale, NSW, 2216`;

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

const escH = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
// plain on purpose: it looks like the emails staff type by hand, and plain emails are not taken for spam
export const cashHtml = (body: string) => `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#222222">` +
  body.trim().split(/\n{2,}/).map((p) => `<p style="margin:0 0 14px">${escH(p).split("\n").map((l) => l === TEAM ? `<b>${l}</b>` : l).join("<br>")}</p>`).join("\n") + "</div>";

const SAY: Record<string, [number, string]> = {
  gone: [409, "This payment has been changed, voided or removed, so there is nothing to email. Close this and refresh."],
  sent: [409, "This student has already been emailed for this payment."],
  done: [409, "Someone has already marked this one as done. Refresh to see it."],
  busy: [409, "Someone else is sending this one right now."],
  changed: [409, "This payment or the student's email address was changed while this was open, so nothing was sent. Close this and open it again."],
  maybe: [409, "This email may already have gone. Look in the Sent folder of studentcentres2020@gmail.com first."],
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);
  try {
    const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, ""), claims = claimsOf(jwt);
    if (!claims || claims.role !== "authenticated" || !claims.sub || (claims.exp && claims.exp * 1000 < Date.now())) return json({ error: "Please sign in again." }, 401);
    if (!(await yatraLockOk(jwt))) return json({ error: "yatra_closed", message: "Yatra is closed or locked for you right now, so nothing was sent. Open Yatra again once you are rostered and clocked in." }, 403);
    const b = await req.json().catch(() => ({})), id = String(b.payment_id || "");
    if (!UUID_RE.test(id)) return json({ error: "Missing payment." }, 400);

    // read with the caller's own access; anything that cannot be read stops the email
    const [rows, staffRaw] = await Promise.all([
      rest(`nex_cash_mail?payment_id=eq.${id}&select=status,nex_payments!inner(amount,paid_on,created_by,student_id,nex_students!nex_payments_student_id_fkey(id,first_name,email,deleted_at))`, jwt),
      rest("rpc/current_staff_name", jwt, { method: "POST", body: "{}" }),
    ]);
    const row = rows[0], pay = row && row.nex_payments, stu = pay && pay.nex_students, staff = String(staffRaw || "");
    if (!stu || stu.deleted_at) return json({ error: "gone", message: SAY.gone[1] }, 409);
    if (!staff) return json({ error: "no_staff", message: "Yatra could not tell who you are. Sign in again." }, 403);
    const to = String(stu.email || "").trim(), good = EMAIL_RE.test(to);
    const draft = { subject: SUBJECT, body: cashBody(greetName(stu.first_name), pay.amount, pay.paid_on, await signNameOf(String(pay.created_by || staff), jwt)) };
    if (b.preview) return json({ ok: true, to: good ? to : "", ...draft, seen: { student: stu.id, amount: String(pay.amount), paid_on: pay.paid_on }, status: row.status });

    const canAct = await rest("rpc/nex_can_act", jwt, { method: "POST", body: "{}" }).then((v) => v === true).catch(() => false);
    if (!canAct) return json({ error: "view_only", message: "Yatra is view-only right now. You can look around, but changes are switched off." }, 403);
    if (!good) return json({ error: "no_email", message: "This student has no valid email address on their record." }, 422);
    const subject = clean(b.subject, 200).replace(/\n/g, " ").trim(), body = clean(b.body, 8000).trim();
    if (!subject || !body) return json({ error: "empty", message: "The subject and message cannot be empty." }, 422);
    if (!MAIL_URL || !MAIL_KEY) return json({ error: "not_configured", message: "The studentcentres2020 mailbox is not connected to Yatra yet, so nothing was sent." }, 503);

    const seen = b.seen || {}, same = UUID_RE.test(String(seen.student || "")) && /^\d+(\.\d+)?$/.test(String(seen.amount ?? "")) && /^\d{4}-\d{2}-\d{2}$/.test(String(seen.paid_on || "")) && String(b.to || "").trim().toLowerCase() === to.toLowerCase();
    if (!same) return json({ error: "changed", message: SAY.changed[1] }, 409);
    const rpc = (name: string, args: unknown) => rest("rpc/" + name, jwt, { method: "POST", body: JSON.stringify(args) }, true);
    const turn = String(await rpc("nex_cash_mail_claim", { p_payment: id, p_to: to, p_staff: staff, p_student: seen.student, p_amount: String(seen.amount), p_paid_on: seen.paid_on, p_again: b.again === true }));
    if (turn !== "ok") { const [st, message] = SAY[turn] || SAY.gone; return json({ error: turn, message }, st); }
    const finish = async (r: string, why: string | null = null) => { try { await rpc("nex_cash_mail_finish", { p_payment: id, p_result: r, p_error: why }); return true; } catch { try { await rpc("nex_cash_mail_finish", { p_payment: id, p_result: r, p_error: why }); return true; } catch { return false; } } };

    let mj: any = null;
    try {
      const mr = await fetch(MAIL_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, redirect: "follow", body: JSON.stringify({ key: MAIL_KEY, to, subject, text: body, html: cashHtml(body), replyTo: "", fromName: "Student Centre" }) });
      mj = JSON.parse(await mr.text());
    } catch { /* no answer, or one that cannot be read */ }
    // only the answers the mailbox script gives before it sends mean "it did not go". Any other error can come from after the send
    if (mj && mj.ok === false && /^(daily_limit$|Wrong key$|Invalid recipient$|NEX_MAIL_KEY is not set|Subject and text are required$)/.test(String(mj.error || ""))) {
      const full = mj.error === "daily_limit"; await finish("open", full ? "Daily sending limit reached" : "The mailbox did not accept it");
      return json({ error: full ? "daily_limit" : "mail_failed", message: full ? "The studentcentres2020 mailbox has reached its daily sending limit. The payment is saved, and this stays on the Overview for tomorrow." : "The email did not go. The payment is saved. Try again, or press Not now and it stays on the Overview." }, full ? 429 : 502);
    }
    if (!mj || mj.ok !== true) { await finish("check", "No clear answer from the mailbox"); return json({ error: "maybe", message: SAY.maybe[1] }, 502); }

    const logged = await finish("sent");
    try { await rest("nex_email_log", jwt, { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ student_id: stu.id, kind: KIND, to_email: to, subject, body, sent_by: staff, orig_subject: draft.subject, orig_body: draft.body }) }, true); } catch { /* the email has gone and nex_cash_mail says so: the copy for the student's page is extra */ }
    return json({ ok: true, sent: true, to, logged, remaining: typeof mj.remaining === "number" ? mj.remaining : null });
  } catch (e) {
    return json({ error: "server", message: (e as Error).message || "Something went wrong." }, 500);
  }
});
