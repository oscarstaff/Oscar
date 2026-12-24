// The First Aid and CPR class confirmation email (used by the nex-send-class-confirm edge function; deployed as email.ts next to index.ts).
// 24 Dec 2026: the same look as the welcome email (a centred white card on light grey, with a logo at the end), as Sanny asked. The wording stays plain so it keeps out of spam:
// it is sent from a free Gmail address, so it has no bank details, prices or links and only the one small logo,
// and it asks the student to reply (replies tell the mail provider the email is wanted). Do not put payment details back in here.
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
export type FeeInfo = { enrolments?: any[] | null; enrolmentId?: string | null; classOnly?: boolean; agent?: boolean };
export function classCourseFee(o: FeeInfo): string {
  const all = Array.isArray(o.enrolments) ? o.enrolments : [], own = o.enrolmentId ? all.filter((e) => e.id === o.enrolmentId) : [], e = own[0] || (all.length === 1 ? all[0] : null);
  const q = e && (Array.isArray(e.nex_qualifications) ? e.nex_qualifications[0] : e.nex_qualifications);
  if (q && !o.classOnly) {
    // "AIN course (Cert III or IV)" means the certificate is not chosen yet, so it is not named as if it were
    const open = q.code === "AIN-PLACEHOLDER", name = open ? "Aged care certificate (Certificate III or IV)" : String(q.name || "").replace(/[*\[\]<>]/g, "").replace(/\s+/g, " ").trim();
    const fee = o.agent || e.agent_id ? "as agreed with your agent" : open && (!money(e.fee) || Number(e.fee) === Number(q.default_fee)) ? "$1,300 for Certificate III or $1,500 for Certificate IV" : money(e.fee) || money(q.default_fee) || "please ask us before you pay";
    const full = open || /^(certificate|diploma)\b/i.test(name);   // a full course covers the class; a single unit does not
    if (name) return `**Your course:** ${name}\n**Course fee:** ${fee}${full ? "\n**Included:** First Aid, CPR and Manual Handling" : ""}`;
  }
  return "**Fee:** please ask us how much to pay";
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
