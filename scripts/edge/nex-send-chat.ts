// Nex: send a person's contact details to a Google Chat space through that space's webhook.
// POST { space_id, student_id, note?, force?: true }   or   { test: true, space_id }  (admins only; no student details in it)
// The message is built HERE from the record. The caller picks the space, the person and the note, nothing else.
// The webhook link is a secret. It lives in nex_chat_spaces, which only the service key can read, and it never goes into a response, an error, a log line or the send log.
// Auth order (the service key must not touch the secret before a real person is proven):
//   token is a signed-in staff token, not expired -> Yatra lock (yatra_lock_ok) -> nex_can_act (view-only) -> [test: admin] -> ids look right ->
//   the person is read with the CALLER'S token (row-level security proves they may see them) -> only then is the space read with the service key.
// Limits: more than 20 attempts by one person in 10 minutes is refused; the same person sent to the same space in the last 10 minutes (by anyone) asks first (force: true sends anyway).
// Every attempt is written to nex_chat_log as 'pending' BEFORE anything is sent; if that write fails, nothing is sent. The message text is never stored.
// Keep in step: chatText() below and contactText in pipeline/pl-students.js build the same lines (Name, Phone, Email, Qualification, Note).
// Deployed as one file: index.ts (= this file). verify_jwt is OFF for this function: the checks above are its own. Redeploy by hand after scripts/sql/google-chat-send.sql is applied.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const SB = Deno.env.get("SUPABASE_URL")!;
const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// The same rule as nex_chat_url_ok() in scripts/sql/google-chat-send.sql. Checked again here so a bad stored value is never fetched.
const CHAT_URL_RE = /^https:\/\/chat\.googleapis\.com\/v1\/spaces\/[A-Za-z0-9_-]{4,64}\/messages\?[A-Za-z0-9_%=&.~-]{10,255}$/;
const chatUrlOk = (u: unknown) => typeof u === "string" && u.length <= 700 && CHAT_URL_RE.test(u);

const WINDOW_MS = 10 * 60 * 1000;   // "recent" and the attempt limit both look back 10 minutes
const MAX_ATTEMPTS = 20;
const NOTE_MAX = 1000;
const TEXT_MAX = 3500;              // Google Chat allows about 4000 characters in one message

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
  return String(s ?? "").replace(/\r\n/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").slice(0, max).replace(/[\ud800-\udbff]$/, "");   // never leave half an emoji at the cut
}

// What may go into the message. Google Chat reads <users/all> as @everyone and <https://x|text> as a link with other words on it,
// so < and > are removed from every value. Control, zero-width and text-direction characters go too.
const NO_CHAT = /[\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff<>]/g;
const oneLine = (s: unknown, max: number) => clean(s, max).replace(NO_CHAT, "").replace(/\s+/g, " ").trim();
const noteText = (s: unknown) => clean(s, NOTE_MAX).replace(/\r/g, "").replace(NO_CHAT, "").replace(/\t/g, " ").replace(/\n{3,}/g, "\n\n").trim();
// phone grouped like fmtPhone in pipeline/pl-core.js
const fmtPhone = (p: unknown) => { const t = String(p ?? ""); return /^04\d{8}$/.test(t) ? t.replace(/(\d{4})(\d{3})(\d{3})/, "$1 $2 $3") : t; };

type Person = { name: string; phone: string; email: string; quals: string[] };
// Keep in step with contactText in pipeline/pl-students.js: the same five lines, then who sent it.
function chatText(p: Person, note: string, staff: string): string {
  return [
    "Name: " + oneLine(p.name, 150),
    "Phone: " + oneLine(fmtPhone(p.phone), 40),
    "Email: " + oneLine(p.email, 200),
    "Qualification: " + oneLine(p.quals.join(", "), 600),
    "Note: " + note,
    "",
    "Sent by " + oneLine(staff, 80) + " from Yatra",
  ].join("\n").slice(0, TEXT_MAX);
}

// What can go wrong when talking to Google Chat: [http status for the app, words for staff, short words kept on the space for admins]
const CHAT_FAIL: Record<string, [number, string, string]> = {
  chat_busy: [429, "Google Chat is busy for that space. Wait a few seconds and press Send again.", "Chat was busy"],
  chat_gone: [502, "Google Chat can't find that space or its link was deleted. Ask an admin to re-add it.", "Space or link gone"],
  chat_refused: [502, "Google Chat refused the message.", "Chat refused it"],
  chat_timeout: [504, "Google Chat did not answer in time. Nothing was confirmed. Check the space before sending again.", "No answer in time"],
  chat_redirect: [502, "Google Chat sent us somewhere else, so the message was not sent. Ask an admin to check the link.", "Link redirected"],
  chat_unreachable: [502, "Google Chat could not be reached. Nothing was confirmed. Check the space before sending again.", "Could not reach Chat"],
  chat_failed: [502, "Google Chat had a problem. Nothing was confirmed. Check the space before sending again.", "Chat had a problem"],
};

type Post = { status: number; timeout?: boolean; net?: boolean };
// One POST to the webhook. Any failure becomes a fixed result: the fetch error is never passed on, because it can contain the link.
async function postOnce(url: string, text: string): Promise<Post> {
  try {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json; charset=UTF-8" }, body: JSON.stringify({ text }), redirect: "manual", signal: AbortSignal.timeout(10000) });
    try { await r.body?.cancel(); } catch { /* nothing to read */ }
    return { status: r.status };
  } catch (e) {
    const n = (e as Error)?.name;
    return n === "TimeoutError" || n === "AbortError" ? { status: 0, timeout: true } : { status: 0, net: true };
  }
}
async function postChat(url: string, text: string): Promise<Post> {
  let p = await postOnce(url, text);
  if (p.status === 429) { await new Promise((r) => setTimeout(r, 1200)); p = await postOnce(url, text); }   // Google asks for a short wait: try once more
  return p;
}
function failCode(p: Post): string {
  if (p.timeout) return "chat_timeout";
  if (p.net) return "chat_unreachable";
  if (p.status === 429) return "chat_busy";
  if (p.status === 404) return "chat_gone";
  if (p.status === 400 || p.status === 401 || p.status === 403) return "chat_refused";
  if (p.status >= 300 && p.status < 400) return "chat_redirect";
  return "chat_failed";
}

const SERVER_ERR = { error: "server", message: "Something went wrong." };

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);
  try {
    // 1. who is asking: a signed-in staff token that has not expired (the database checks its signature on every read below)
    const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const claims = claimsOf(jwt);
    if (!claims || claims.role !== "authenticated" || !claims.sub || (claims.exp && claims.exp * 1000 < Date.now())) return json({ error: "Please sign in again.", message: "Please sign in again." }, 401);
    const staffEmail = String(claims.email || "");

    // 2. Yatra opening-hours lock (same rule as nex-send-followup)
    if (!(await yatraLockOk(jwt))) return json({ error: "yatra_closed", message: "Yatra is closed or locked for you right now, so nothing was sent. Open Yatra again once you are rostered and clocked in." }, 403);

    // 3. view-only lock: only admins may send while it is on
    const canAct = await rest("rpc/nex_can_act", jwt, { method: "POST", body: "{}" }).then((v) => v === true).catch(() => false);
    if (!canAct) return json({ error: "view_only", message: "Yatra is view-only right now. You can look around, but changes are switched off." }, 403);

    const b = await req.json().catch(() => ({}));
    const test = b && b.test === true;
    if (test) {
      const isAdmin = await rest("rpc/nex_admin_ok", jwt, { method: "POST", body: "{}" }).then((v) => v === true).catch(() => false);
      if (!isAdmin) return json({ error: "admin_only", message: "Only admins can send a test message." }, 403);
    }

    // 4. the ids must look right
    const spaceId = String(b && b.space_id || "");
    const studentId = test ? "" : String(b && b.student_id || "");
    if (!UUID_RE.test(spaceId)) return json({ error: "no_space", message: "Pick a space first." }, 400);
    if (!test && !UUID_RE.test(studentId)) return json({ error: "no_person", message: "Missing person." }, 400);

    // 5. the person, read with the CALLER'S token: row-level security decides whether they may see this record at all
    let person: Person | null = null;
    let staffRaw: unknown = "";
    if (test) {
      staffRaw = await rest("rpc/current_staff_name", jwt, { method: "POST", body: "{}" }).catch(() => "");
    } else {
      let got: any[];
      try {
        got = await Promise.all([
          rest(`nex_students?id=eq.${studentId}&deleted_at=is.null&select=first_name,last_name,phone,email`, jwt),
          rest("rpc/current_staff_name", jwt, { method: "POST", body: "{}" }).catch(() => ""),
          rest(`nex_enrolments?student_id=eq.${studentId}&deleted_at=is.null&select=qualification_id&order=created_at.asc`, jwt),
          rest("nex_qualifications?select=id,name", jwt),
        ]);
      } catch {
        return json({ error: "no_access", message: "You can't see this person's details right now, so nothing was sent." }, 403);
      }
      const [stuRows, staffName, enr, quals] = got;
      const stu = Array.isArray(stuRows) ? stuRows[0] : null;
      if (!stu) return json({ error: "not_found", message: "Person not found." }, 404);
      staffRaw = staffName;
      const names: string[] = [];
      for (const e of Array.isArray(enr) ? enr : []) {
        const q = (Array.isArray(quals) ? quals : []).find((x: any) => x.id === e.qualification_id);
        if (q && q.name && !names.includes(q.name)) names.push(String(q.name));
      }
      person = { name: [stu.first_name, stu.last_name].filter(Boolean).join(" ") || "(no name)", phone: stu.phone || "", email: stu.email || "", quals: names };
    }
    const staff = oneLine(staffRaw || staffEmail.split("@")[0] || "Someone", 80) || "Someone";

    // 6. ONLY NOW is the space read with the service key (this is where the secret is)
    const sp = (await rest(`nex_chat_spaces?id=eq.${spaceId}&select=id,name,hint,webhook_url,active`, "", {}, true))[0];
    if (!sp || sp.active !== true) return json({ error: "space_off", message: "That space is turned off or was removed. Pick another." }, 409);
    if (!chatUrlOk(sp.webhook_url)) return json(SERVER_ERR, 500);   // a bad stored value: fetch nothing
    const spaceName = oneLine(sp.name, 60);

    // 8. the message
    const note = test ? "" : noteText(b.note);
    const text = test
      ? `Test message from Yatra. ${staff} checked this space. No student details are in this message.`
      : chatText(person!, note, staff);

    // 9. log first. If the log cannot be written, nothing is sent.
    let logId = "", madeAt = "";
    try {
      const row = await rest("nex_chat_log", "", {
        method: "POST", headers: { Prefer: "return=representation" },
        body: JSON.stringify({ kind: test ? "test" : "record", space_id: sp.id, space_name: spaceName, space_hint: oneLine(sp.hint, 8), student_id: test ? null : studentId, sent_by: staff, status: "pending", note_chars: note.length, msg_chars: text.length }),
      }, true);
      logId = row && row[0] && row[0].id; madeAt = row && row[0] && row[0].created_at;
    } catch { /* handled below */ }
    if (!logId || !madeAt) return json(SERVER_ERR, 500);
    const stop = async (code: string) => { try { await rest(`nex_chat_log?id=eq.${logId}`, "", { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ status: "failed", error: code, finished_at: new Date().toISOString() }) }, true); } catch { /* best effort */ } };

    // 9b. throttles. They run AFTER this attempt is logged, so requests that arrive together see each other: the earlier one goes ahead, the later is stopped.
    const since = encodeURIComponent(new Date(Date.now() - WINDOW_MS).toISOString());
    let mine: any;
    try { mine = await rest(`nex_chat_log?sent_by=eq.${encodeURIComponent(staff)}&created_at=gte.${since}&select=id&limit=${MAX_ATTEMPTS + 2}`, "", {}, true); }
    catch { await stop("server"); return json(SERVER_ERR, 500); }
    if (Array.isArray(mine) && mine.length > MAX_ATTEMPTS) { await stop("too_many"); return json({ error: "too_many", message: "You have sent a lot in a short time. Wait a few minutes and try again." }, 429); }
    if (!test && b.force !== true) {
      // an earlier send (or one still in flight, or one with no answer from Google) of this person to this space in the last 10 minutes
      let was: any;
      try { was = (await rest(`nex_chat_log?student_id=eq.${studentId}&space_id=eq.${spaceId}&status=in.(sent,pending,unknown)&id=neq.${logId}&created_at=gte.${since}&created_at=lte.${encodeURIComponent(madeAt)}&order=created_at.desc&limit=1&select=sent_by,created_at`, "", {}, true))[0]; }
      catch { await stop("server"); return json(SERVER_ERR, 500); }
      if (was) {
        const who = oneLine(was.sent_by, 80) || "Someone";
        await stop("recent");
        return json({ error: "recent", message: `${who} already sent this person to ${spaceName} in the last 10 minutes.`, last_sent: { who, when: was.created_at } }, 409);
      }
    }

    // 10. send, then record what happened (the record is best effort: the message has already gone or failed by now)
    const res = await postChat(sp.webhook_url, text);
    const now = new Date().toISOString();
    if (res.status >= 200 && res.status < 300) {
      try { await rest(`nex_chat_log?id=eq.${logId}`, "", { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ status: "sent", http_status: res.status, finished_at: now }) }, true); } catch { /* best effort */ }
      try { await rest(`nex_chat_spaces?id=eq.${sp.id}`, "", { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ last_ok_at: now, last_error: null, last_error_at: null }) }, true); } catch { /* best effort */ }
      return json({ ok: true, space: spaceName });
    }
    const code = failCode(res);
    const [httpStatus, message, short] = CHAT_FAIL[code];
    try { await rest(`nex_chat_log?id=eq.${logId}`, "", { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ status: (code === "chat_timeout" || code === "chat_unreachable" || code === "chat_failed") ? "unknown" : "failed", http_status: res.status || null, error: code, finished_at: now }) }, true); } catch { /* best effort */ }
    try { await rest(`nex_chat_spaces?id=eq.${sp.id}`, "", { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ last_error: short, last_error_at: now }) }, true); } catch { /* best effort */ }
    return json({ error: code, message }, httpStatus);
  } catch (e) {
    // Never pass the error text on: a fetch error can contain the webhook link.
    console.error("nex-send-chat failed", (e as Error)?.name || "error");
    return json(SERVER_ERR, 500);
  }
});
