// The First Aid and CPR class confirmation email (used by the nex-send-class-confirm edge function; deployed as email.ts next to index.ts).
// 25 Dec 2026: looks like an email typed by hand (no card, no colours, no logo from the web): the designed one went to spam while the same words sent by hand reached the inbox. Keep it plain.
// One wording, with **bold** marks and "* " bullets; the HTML and the plain-text version are both made from it by template.ts, the same way as wording saved in Admin > Emails.
// The signature carries the name of whoever sends it, in the style they picked on their Yatra profile (staff_sign_name), like the welcome email. The team's phone, email and address are the ones from its own signature.
import { etFirst, etHtml, etPlain } from "./template.ts";
const ADDRESS = "Unit 5, 5 King Street, Rockdale NSW 2216";
const PARKING = "1 Market Street, Rockdale";
const PHONE = "0402 462 830";
const EMAIL = "firstaidcpr.oscarstraining@gmail.com";
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export type ClassInfo = { iso?: string; start?: string; end?: string; lines?: string[]; span?: string };
function weekday(date: string, iso?: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "") || (() => { const x = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(date || ""); return x ? [x[0], x[3], x[2], x[1]] : null; })();
  return m ? DAYS[new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay()] : "";
}
export const classWhen = (date: string, iso?: string) => { const wd = weekday(date, iso); return (wd ? wd + " " : "") + date; };

// the sections a person attends, as a heading and a list; '' when there are none to list (also the [Sections] tag)
export const classSections = (lines?: string[] | null) => lines && lines.length ? "**Your sections and times:**\n" + lines.map((l) => "* " + l).join("\n") : "";
// the sender's sign-off name on its own line of the signature; '' when it is not known (also the [Staff name] tag). Nothing in it can become a tag, bold, a link or HTML.
export const classSigner = (name?: string | null) => { const n = String(name || "").replace(/[*\[\]<>:/\u0000-\u001f]/g, "").replace(/\s+/g, " ").trim().slice(0, 60); return n ? `**${n}**` : ""; };

// What this student pays, for the [Course and fee] tag (only used in wording saved in Admin > Emails; the built-in wording below has no prices).
// The fee is the one on their own enrolment, so an agreed lower fee is right. Never a guess: when Yatra does not know the one course, or they come for the class only, it says to ask (Sanny, 24 Dec 2026: no class prices in this email).
const money = (v: unknown) => { const n = Number(v); return v !== null && v !== undefined && v !== "" && isFinite(n) && n > 0 ? "$" + n.toLocaleString("en-AU", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }) : ""; };
export type FeeInfo = { enrolments?: any[] | null; enrolmentId?: string | null; classOnly?: boolean; agent?: boolean; paid?: number | null };
// the one course this booking is for, when that is known
const courseOf = (o: FeeInfo) => { const all = Array.isArray(o.enrolments) ? o.enrolments : [], own = o.enrolmentId ? all.filter((e) => e.id === o.enrolmentId) : []; return own[0] || (all.length === 1 ? all[0] : null); };
const qualOf = (e: any) => e && (Array.isArray(e.nex_qualifications) ? e.nex_qualifications[0] : e.nex_qualifications);
// What they have already paid on it (26 Dec 2026): confirmed payments less refunds, and what is still waiting to be checked. paid null = not certain, so nothing is said about it.
// full = the whole fee is in, so the email leaves payment out. Never full while the certificate is not chosen and the fee is only the usual one.
// enough = $500 or more is in on this course (Sanny, 31 Dec 2026): the email does not ask for money, even when some is left. When a payment belongs to no course yet, only what is surely on this one counts.
export const PAID_ENOUGH = 500;
export function classPaid(o: FeeInfo & { pays?: any[] | null; refunds?: any[] | null }): { paid: number | null; waiting: number; full: boolean; enough: boolean } {
  const e = courseOf(o), q = qualOf(e), many = (o.enrolments || []).length > 1, l = (Array.isArray(o.pays) ? o.pays : []).filter((p) => !p.voided_at), sum = (x: any[]) => x.reduce((t, p) => t + Number(p.amount || 0), 0);
  const all = l.filter((p) => p.verify_status === "confirmed"), on = (id: string) => sum(all.filter((p) => p.enrolment_id === id)) - sum((o.refunds || []).filter((r) => r.enrolment_id === id)), read = Array.isArray(o.pays) && Array.isArray(o.refunds);
  if (!e || o.classOnly) return { paid: null, waiting: 0, full: false, enough: !o.classOnly && read && (o.enrolments || []).some((x) => Math.round(on(x.id) * 100) >= PAID_ENOUGH * 100) };   // the booking does not say which of their courses it is for: $500 on any one of them is enough
  const ok = l.filter((p) => p.verify_status === "confirmed"), mine = (p: any) => p.enrolment_id === e.id || (!p.enrolment_id && !many);
  const sure = !Array.isArray(o.pays) || !Array.isArray(o.refunds) ? null : sum(ok.filter(mine)) - sum(o.refunds.filter((r) => r.enrolment_id === e.id)), paid = many && ok.some((p) => !p.enrolment_id) ? null : sure;
  const fee = q && !(q.code === "AIN-PLACEHOLDER" && Number(e.fee) === Number(q.default_fee)) ? Number(e.fee) || 0 : 0;
  return { paid, waiting: sum(l.filter((p) => p.verify_status === "pending_verification" && (mine(p) || !p.enrolment_id))), full: paid !== null && fee > 0 && paid >= fee, enough: sure !== null && Math.round(sure * 100) >= PAID_ENOUGH * 100 };
}
export function classCourseFee(o: FeeInfo): string {
  const e = courseOf(o), q = qualOf(e);
  if (q && !o.classOnly) {
    // "AIN course (Cert III or IV)" means the certificate is not chosen yet, so it is not named as if it were
    const open = q.code === "AIN-PLACEHOLDER", name = open ? "Aged care certificate (Certificate III or IV)" : String(q.name || "").replace(/[*\[\]<>]/g, "").replace(/\s+/g, " ").trim();
    const fee = open && (!money(e.fee) || Number(e.fee) === Number(q.default_fee)) ? "$1,300 for Certificate III or $1,500 for Certificate IV" : money(e.fee) || money(q.default_fee) || "please ask us before you pay";
    const full = open || /^(certificate|diploma)\b/i.test(name);   // a full course covers the class; a single unit does not
    if (name && o.agent) return `**Your course:** ${name}${full ? "\n**Included:** First Aid, CPR and Manual Handling" : ""}`;
    const got = Number(o.paid) > 0 ? Number(o.paid) : 0, left = Number(e.fee) - got;   // part paid: what is in and what is left, so nobody is asked for the whole fee again
    const paidLines = got ? `\n**Paid so far:** ${money(got)}${!open && left > 0 ? `\n**Left to pay:** ${money(left)}` : ""}` : "";
    if (name) return `**Your course:** ${name}\n**Course fee:** ${fee}${paidLines}${full ? "\n**Included:** First Aid, CPR and Manual Handling" : ""}`;
  }
  return o.agent ? "" : "**Fee:** please ask us how much to pay";
}
// A student who came through an agent pays the agent, so nothing about payment goes to them (Sanny, 26 Dec 2026): not the bank details, the fee, or "send a screenshot".
// It works on the wording as saved, so it still holds when a hub admin edits it: a paragraph that talks about paying is left out. One that also carries the class details or the signature loses only the lines about paying.
const PAYS = /\b(?:pay|pays|paid|paying|payments?|fees?|deposit|invoice|owing|BSB|bank|account (?:name|number))\b|\$\s?\d/i, FEE_TAG = "[Course and fee]";
export function classNoPayment(body: string): string {
  return String(body || "").replace(/\r\n?/g, "\n").replace(/, including (?:about )?payments?(?=,)/gi, "").split(/\n{2,}/).map((p) => {
    const tag = p.includes(FEE_TAG), rest = p.split(FEE_TAG).join("");
    if (!PAYS.test(rest)) return p;
    if (/\[(?!Course and fee\])[^\]\n]+\]/.test(p)) return p.split("\n").filter((l) => l.includes(FEE_TAG) || !PAYS.test(l)).join("\n");
    return tag ? FEE_TAG : "";
  }).filter((p) => p.trim()).join("\n\n");
}

function marked(first: string, date: string, time: string, c: ClassInfo, sender: string): string {
  return [
    `Dear ${etFirst(first) || "Student"},`,
    "Thank you for booking with Oscars Training Centre. **Your class is confirmed.**",
    [["Date", classWhen(date, c.iso)], ["Time", c.span || time], ["Place", ADDRESS], ["Parking", PARKING]].map(([k, v]) => `**${k}:** ${v}`).join("\n"),
    classSections(c.lines),
    "**Please arrive 10 to 15 minutes early** to register. The attached PDF explains how to open your quiz.",
    'Please **reply "Yes"** to this email so we know you got it.',
    `Any questions, including about payment, reply here or call **${PHONE}**.`,
    ["Kind regards,", classSigner(sender), "**First Aid Team**", "**Oscars Training Centre**", `**Phone:** ${PHONE}`, `**Email:** ${EMAIL}`, `**Address:** ${ADDRESS}`].filter(Boolean).join("\n"),
  ].filter(Boolean).join("\n\n");
}

export function classConfirmSubject(date: string, iso?: string): string { return `Your First Aid and CPR class on ${classWhen(date, iso)}`; }

export function classConfirmText(first: string, date: string, time: string, c: ClassInfo = {}, sender = ""): string {
  return etPlain(marked(first, date, time, c, sender));
}

export function classConfirmHtml(first: string, date: string, time: string, c: ClassInfo = {}, sender = ""): string {
  return etHtml(marked(first, date, time, c, sender), "class_confirm");
}
