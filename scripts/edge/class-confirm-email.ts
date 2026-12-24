// The First Aid and CPR class confirmation email (used by the nex-send-class-confirm edge function; deployed as email.ts next to index.ts).
// Kept deliberately plain so it stays out of spam: it is sent from a free Gmail address, so it has no bank details, prices, pictures, coloured boxes or links,
// and it asks the student to reply (replies tell the mail provider the email is wanted). Do not put payment details back in here.
// The HTML and the plain-text version are built from the same lines, so they always say the same thing.
const ADDRESS = "Unit 5, 5 King Street, Rockdale NSW 2216";
const PARKING = "1 Market Street, Rockdale";
const PHONE = "0402 462 830";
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
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#222222">\n` +
    content(first, date, time, c).map((para) => `<p style="margin:0 0 14px">${para.map(line).join("<br>")}</p>`).join("\n") + `\n</div>`;
}
