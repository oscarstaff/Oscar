// Oprs EMS: email a staff member about their last day. POST { id, subject, body } where id is a scheduled row of staff_offboarding.
// The recipient is always the email on their staff profile; the caller cannot choose it. Every read and write uses the caller's own token, so the database decides:
// staff_offboarding can be read by hub admins only, and staff_offboard_emailed checks the hub admin and their second step again.
// Sent ONLY from the payroll Gmail, by its own mail script (scripts/payroll-mail-relay.gs, secrets NEX_MAIL5_URL / NEX_MAIL5_KEY); replies go back there. It never falls back to another mailbox: other staff can open those.
// Deployed as one file.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
const SB = Deno.env.get("SUPABASE_URL")!, ANON = Deno.env.get("SUPABASE_ANON_KEY")!, MAIL_URL = Deno.env.get("NEX_MAIL5_URL") || "", MAIL_KEY = Deno.env.get("NEX_MAIL5_KEY") || "";
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const EMAIL = /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]{2,}$/, UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const real = (e: unknown) => { const s = String(e || "").trim(); return EMAIL.test(s) && !/\.local$/i.test(s) ? s : ""; };
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// plain, like an email typed by hand: paragraphs, and "* " lines as a list
export const offboardHtml = (t: string) => '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#222222">' + t.split(/\n{2,}/).map((p) => p.split("\n").reduce((o: string[], l) => {
  const li = /^\* (.*)$/.exec(l), last = o[o.length - 1];
  if (li) { const x = `<li style="margin:0 0 4px">${esc(li[1])}</li>`; if (last && last.startsWith("<ul")) o[o.length - 1] = last.replace(/<\/ul>$/, x + "</ul>"); else o.push(`<ul style="margin:0 0 14px;padding-left:24px">${x}</ul>`); }
  else if (last && last.startsWith("<p")) o[o.length - 1] = last.replace(/<\/p>$/, "<br>" + esc(l) + "</p>"); else o.push(`<p style="margin:0 0 14px">${esc(l)}</p>`);
  return o; }, []).join("")).join("\n") + "</div>";
async function rest(path: string, jwt: string, body?: unknown) {
  const r = await fetch(`${SB}/rest/v1/${path}`, { method: body ? "POST" : "GET", headers: { apikey: ANON, Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let d: any = null; try { d = t ? JSON.parse(t) : null; } catch { /* not json */ }
  if (!r.ok) throw new Error((d && d.message) || `Database error ${r.status}`);
  return d;
}
serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ message: "Use POST." }, 405);
  try {
    const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, ""); let c: any = null;
    try { c = JSON.parse(atob(jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))); } catch { /* not a token */ }
    if (!c || c.role !== "authenticated" || !UUID.test(String(c.sub || "")) || (c.exp && c.exp * 1000 < Date.now())) return json({ message: "Please sign in again." }, 401);
    const b = await req.json().catch(() => ({})), id = String(b.id || "");
    if (!UUID.test(id)) return json({ message: "Pick the last day first." }, 400);
    const subject = String(b.subject || "").replace(/[\r\n]+/g, " ").trim().slice(0, 200), body = String(b.body || "").replace(/\r\n?/g, "\n").trim().slice(0, 7900);
    if (!subject || body.length < 20) return json({ message: "The subject and message cannot be empty." }, 400);
    // the hub admin and second-step check, before anything is read or sent
    const [hub, need, second] = await Promise.all(["is_current_user_hub_admin", "nex_mfa_required", "nex_second_step_ok"].map((f) => rest("rpc/" + f, jwt, {}).catch(() => null)));
    if (hub !== true || (need !== false && second !== true)) return json({ message: "Only hub admins can send this, with their 6-digit code confirmed in Nexus." }, 403);
    const row = (await rest(`staff_offboarding?id=eq.${id}&status=eq.scheduled&select=staff_name`, jwt))[0];
    if (!row) return json({ message: "This is already finished or cancelled." }, 409);
    const them = await rest(`staff_credentials?staff_name=eq.${encodeURIComponent(row.staff_name)}&select=email`, jwt);
    const to = real(them[0] && them[0].email);
    if (!to) return json({ message: "There is no email address on their staff profile." }, 422);
    if (!MAIL_URL || !MAIL_KEY) return json({ message: "The payroll Gmail is not connected yet." }, 503);
    const r = await fetch(MAIL_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, redirect: "follow", body: JSON.stringify({ key: MAIL_KEY, to, subject, text: body, html: offboardHtml(body), fromName: "Oscars Training Centre" }) });
    let j: any = null; try { j = JSON.parse(await r.text()); } catch { /* not json */ }
    if (j && j.error === "daily_limit") return json({ message: "The payroll Gmail has reached its daily sending limit. Try again tomorrow." }, 429);
    if (!r.ok || !j || j.ok !== true) return json({ message: "The payroll Gmail did not accept the email." }, 502);
    const noted = await rest("rpc/staff_offboard_emailed", jwt, { p_id: id, p_to: to, p_subject: subject, p_body: body }).then(() => true).catch(() => false);
    return json({ ok: true, to, noted });
  } catch (e) { return json({ message: (e as Error).message || "Something went wrong." }, 500); }
});
