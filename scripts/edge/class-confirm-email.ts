// The First Aid and CPR class confirmation email (used by the nex-send-class-confirm edge function; deployed as email.ts next to index.ts).
// 24 Dec 2026: the same look as the welcome email (a centred white card on light grey, with a logo at the end), as Sanny asked. The wording stays plain so it keeps out of spam:
// it is sent from a free Gmail address, so it has no bank details, prices or links and only the one small logo,
// and it asks the student to reply (replies tell the mail provider the email is wanted). Do not put payment details back in here.
// The HTML and the plain-text version are built from the same lines, so they always say the same thing.
const ADDRESS = "Unit 5, 5 King Street, Rockdale NSW 2216";
const PARKING = "1 Market Street, Rockdale";
const PHONE = "0402 462 830";
const LOGO_URL = "https://oscarstaff.github.io/Oscar/assets/otc-email-logo.png";
export function esc(s: string) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export type ClassInfo = { iso?: string; start?: string; end?: string; lines?: string[]; span?: string };
function weekday(date: string, iso?: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || "") || (() => { const x = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(date || ""); return x ? [x[0], x[3], x[2], x[1]] : null; })();
  return m ? DAYS[new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay()] : "";
}
export const classWhen = (date: string, iso?: string) => { const wd = weekday(date, iso); return (wd ? wd + " " : "") + date; };

// one entry per paragraph; each paragraph is a list of lines; a line is [label, value] or plain text
type Line = string | [string, string];
function content(first: string, date: string, time: string, c: ClassInfo): Line[][] {
  const out: Line[][] = [
    [`Dear ${first || "Student"},`],
    ["Thank you for booking with Oscars Training Centre. Your class is confirmed."],
    [["Date", classWhen(date, c.iso)], ["Time", c.span || time], ["Place", ADDRESS], ["Parking", PARKING]],
  ];
  if (c.lines && c.lines.length) out.push(["Your sections and times:", ...c.lines]);
  out.push(
    ["Please arrive 10 to 15 minutes early to register. The attached PDF explains how to open your quiz."],
    ["Please reply \"Yes\" to this email so we know you got it."],
    [`Any questions, including about payment, reply here or call ${PHONE}.`],
    ["Kind regards,", "First Aid Team", "Oscars Training Centre"],
  );
  return out;
}

export function classConfirmSubject(date: string, iso?: string): string { return `Your First Aid and CPR class on ${classWhen(date, iso)}`; }

export function classConfirmText(first: string, date: string, time: string, c: ClassInfo = {}): string {
  return content(first, date, time, c).map((para) => para.map((l) => typeof l === "string" ? l : `${l[0]}: ${l[1]}`).join("\n")).join("\n\n");
}

export function classConfirmHtml(first: string, date: string, time: string, c: ClassInfo = {}): string {
  const line = (l: Line) => typeof l === "string" ? esc(l) : `<b>${esc(l[0])}:</b> ${esc(l[1])}`;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f3f4f6;border-collapse:collapse">
<tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:100%;background-color:#ffffff;border:1px solid #e5e7eb;border-radius:8px;border-collapse:separate">
<tr><td style="padding:32px 36px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#2b2b2b;text-align:left">
` +
    content(first, date, time, c).map((para) => `<p style="margin:0 0 14px">${para.map(line).join("<br>")}</p>`).join("\n") + `
<p style="margin:14px 0 0"><img src="${LOGO_URL}" width="200" alt="Oscars Training Centre" style="display:block;width:200px;max-width:100%;height:auto;border:0"></p>
</td></tr></table>
</td></tr></table>`;
}
