// Nexus send-push (v6): visible notifications, and the silent "dismiss" message that clears one on a person's other devices. Deployed with verify_jwt ON.
// WHO: a signed-in person (role authenticated), or our own server functions, which send the project's server key.
// 27 Dec 2026: the server key is now a plain secret (sb_secret_...), not a token with a role inside, so late-clockin-nudge and auto-clockout had been refused since 13 Nov 2026. It is compared directly.
// A push must name a person or say broadcast: leaving both out used to send it to everyone.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import webPush from "https://esm.sh/web-push@3.6.7";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!, SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
try { webPush.setVapidDetails(Deno.env.get("VAPID_SUBJECT") || "mailto:admin@example.com", Deno.env.get("VAPID_PUBLIC_KEY")!, Deno.env.get("VAPID_PRIVATE_KEY")!); } catch { /* reported when a push fails */ }
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "authorization, content-type, apikey" };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });
// same length of work whether or not it matches
const same = (a: string, b: string) => { let r = a.length ^ b.length; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ (b.charCodeAt(i % (b.length || 1)) || 0); return r === 0; };
export function allowed(header: string | null, key: string): boolean {
  const t = (header || "").replace(/^Bearer\s+/i, "");
  if (key.length >= 20 && same(t, key)) return true;
  try { return ["authenticated", "service_role"].includes(String(JSON.parse(atob(t.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).role || "")); } catch { return false; }   // the gateway has already checked the signature of a token
}
const SITE = "https://oscarstaff.github.io/";
const safeUrl = (u: unknown) => { const s = String(u ?? "").trim(); return s && (s.startsWith("./") || (s.startsWith("/") && !s.startsWith("//")) || s.startsWith(SITE)) ? s.slice(0, 300) : "./"; };
serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (!allowed(req.headers.get("authorization"), SERVICE_KEY)) return json({ error: "Sign in required" }, 401);
  try {
    const { staff_name, title, body: bodyText, url, tag, broadcast, exclude, exclude_endpoint, action, notif_key } = await req.json();
    const isAction = action === "dismiss" || action === "dismiss_all";
    if (!isAction && (!title || !bodyText)) return json({ error: "title and body required (or use action='dismiss')" }, 400);
    if (action === "dismiss" && !notif_key) return json({ error: "notif_key required for dismiss action" }, 400);
    if (!staff_name && broadcast !== true) return json({ error: "staff_name required (or broadcast: true)" }, 400);
    const supabase = createClient(SUPABASE_URL, SERVICE_KEY);
    let q = supabase.from("push_subscriptions").select("*"); if (broadcast !== true) q = q.eq("staff_name", staff_name);
    const { data: subs, error } = await q; if (error) throw error;
    const to = (subs || []).filter((s: any) => (!exclude || s.staff_name !== exclude) && (!exclude_endpoint || s.endpoint !== exclude_endpoint));
    const payload = JSON.stringify(action === "dismiss" ? { action, notif_key } : action === "dismiss_all" ? { action } : { title: String(title).slice(0, 200), body: String(bodyText).slice(0, 1000), url: safeUrl(url), tag: tag || notif_key || `nexus-${Date.now()}`, notif_key: notif_key || null });
    const details = await Promise.all(to.map(async (s: any) => {
      try { await webPush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { urgency: isAction ? "low" : "normal", TTL: isAction ? 60 : 86400 }); return { ok: true, staff: s.staff_name }; }
      catch (e: any) { if (e?.statusCode === 410 || e?.statusCode === 404) await supabase.from("push_subscriptions").delete().eq("id", s.id); return { ok: false, staff: s.staff_name, error: e?.message, status: e?.statusCode }; }
    }));
    const sent = details.filter((r) => r.ok).length;
    return json({ sent, failed: details.length - sent, total: details.length, action: action || null, details });
  } catch (e) { return json({ error: (e as Error).message }, 500); }
});
