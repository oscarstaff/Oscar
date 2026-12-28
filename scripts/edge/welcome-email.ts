// The enrolment email every new lead gets (used by the nex-send-welcome edge function). Plain text first, HTML alongside it.
// The wording is the Enrolment team's own. Change it here, then redeploy nex-send-welcome (index.ts + this file as email.ts).
export const WELCOME_SUBJECT = "Your enrolment with Oscars Training Centre";
const FORM = "https://forms.gle/i5GjLWhp2CzGeCEt8";
const PHONE = "0481487715";

const DOCS = [
  "Passport",
  "One Australian photo ID (Driver Licence, Photo Card, or bank card, cover the CVC)",
  "Current visa, plus any old visas",
  "Most recent academic certificate (onshore or offshore)",
  "COE if you are currently a student",
  "Most recent resume (Word file)",
  "USI number (create or retrieve at www.usi.gov.au)",
];
const CARE_DOCS = ["Current and previous reference letters", "Payslips"];
const NOTES = [
  "Certificate IV in Disability applicants must have completed CHC33021 Certificate III in Individual Support (Ageing & Disability). Please include a copy.",
  "First Aid, CPR and Manual Handling classes are held at Rockdale.",
];
// The Student Centre Team signature (same lines as the support mailbox signature; Sanny's wording, 18 Dec 2026). The plain-text copy and the HTML copy say the same thing.
const SIGN_TAIL = [
  "Student Centre Team",
  "Phone: 0481487715 / 0481487720",
  "Landline: 0295997373",
  "Email: support@studentscenter.com.au",
  "Secondary email: studentcentres2020@gmail.com",
  "Address: Suite 5/5 King St, Rockdale, NSW, 2216",
];
// sender = first name of the staff member who added the lead (blank when it was added by an import or the system: then it is just the team)
const signText = (sender: string) => ["Best Regards,", ...(sender ? [sender] : []), ...SIGN_TAIL];
const ADDRESS = "Suite 5/5 King St, Rockdale, NSW, 2216";
const CLOSING = "We can't process your enrolment until we receive the form and all documents. If you have any questions, please do not hesitate to contact us at " + PHONE + ".";

// first = the lead's first name; with no name the email just says "Hello,"
const hi = (first: string) => (first ? `Dear ${first},` : "Hello,");

export function welcomeText(first = "", sender = ""): string {
  return [
    hi(first),
    "",
    "Thanks for your interest in training with us. To start your enrolment:",
    "",
    "Step 1: Complete the RPL Enrolment Form",
    FORM,
    "",
    "Step 2: Reply to this email with these documents:",
    ...DOCS.map((d, i) => `${i + 1}. ${d}`),
    "",
    "If you are working or have worked as a Support Worker in Aged Care or Disability Care, please also send:",
    ...CARE_DOCS.map((d, i) => `${DOCS.length + i + 1}. ${d}`),
    "",
    "Please note:",
    ...NOTES.map((n) => "* " + n),
    "",
    CLOSING,
    "",
    ...signText(sender),
  ].join("\n");
}

const esc = (s: string) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const LOGO_URL = "https://oscarstaff.github.io/Oscar/assets/students-center-email-logo.png";
const MAPS = "https://www.google.com/maps/search/5+King+St,+Rockdale,+NSW,+2216";

// A plain email, the way a person would type it in Gmail: normal text, bold step headings, real numbered and bulleted lists
// (each item on its own line), and the signature as simple lines. The Students Center logo sits under the signature; no boxes or buttons; it sits in a centred 600px card.
export function welcomeHtml(first = "", sender = ""): string {
  const a = (u: string, t: string) => `<a href="${u}">${esc(t)}</a>`;
  const withUsi = (d: string) => esc(d).replace("www.usi.gov.au", a("https://www.usi.gov.au", "www.usi.gov.au"));
  const p = (t: string) => `<p style="margin:0 0 14px">${t}</p>`;
  const li = (t: string) => `<li style="margin:0 0 4px">${t}</li>`;
  const list = (tag: "ol" | "ul", items: string[], start = 1) =>
    `<${tag}${tag === "ol" && start !== 1 ? ` start="${start}"` : ""} style="margin:0 0 14px;padding:0 0 0 28px">${items.map(li).join("")}</${tag}>`;
  // Centred 600px white card on a light grey page (18 Dec 2026), the same frame as the follow-up emails.
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f3f4f6;border-collapse:collapse">
<tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:100%;background-color:#ffffff;border:1px solid #e5e7eb;border-radius:8px;border-collapse:separate">
<tr><td style="padding:32px 36px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.5;color:#2b2b2b;text-align:left">
${p(esc(hi(first)))}
${p("Thanks for your interest in training with us. To start your enrolment:")}
${p(`<b>Step 1:</b> Complete the ${a(FORM, "RPL Enrolment Form")}.`)}
${p("<b>Step 2:</b> Reply to this email with these documents:")}
${list("ol", DOCS.map(withUsi))}
${p("If you are working or have worked as a Support Worker in Aged Care or Disability Care, please also send:")}
${list("ol", CARE_DOCS.map(esc), DOCS.length + 1)}
${p("<b>Please note:</b>")}
${list("ul", NOTES.map(esc))}
${p(`<b>We can't process your enrolment until we receive the form and all documents.</b> If you have any questions, please do not hesitate to contact us at ${a("tel:" + PHONE, PHONE)}.`)}
<p style="margin:0 0 2px">Best Regards,</p>
${sender ? `<p style="margin:0 0 2px"><b>${esc(sender)}</b></p>` : ""}
<p style="margin:0 0 2px"><b>Student Centre Team</b></p>
<p style="margin:0">Phone: 0481487715 / 0481487720<br>Landline: 0295997373<br>Email: ${a("mailto:support@studentscenter.com.au", "support@studentscenter.com.au")}<br>Secondary email: ${a("mailto:studentcentres2020@gmail.com", "studentcentres2020@gmail.com")}<br>Address: ${a(MAPS, ADDRESS)}</p>
<p style="margin:14px 0 0"><img src="${LOGO_URL}" width="190" alt="Students Center, Journey to Excellence" style="display:block;width:190px;max-width:100%;height:auto;border:0"></p>
</td></tr></table>
</td></tr></table>`;
}

// ---- Every other course (28 Dec 2026): the same email with that course's own document list from Yatra (nex_doc_types). Editable in Admin > Emails as 'welcome_course'; this is the original wording. ----
export const COURSE_BODY = "Dear [First name],\n\nThanks for your interest in [Course]. To start your enrolment:\n\n[First step]\n\n**Step 2:** Reply to this email with these documents:\n\n[Document list]\n\n**We can't process your enrolment until we receive everything above.** If you have any questions, please do not hesitate to contact us at 0481487715.\n\nBest Regards,\n[Staff name]\n**Student Centre Team**\nPhone: 0481487715 / 0481487720\nLandline: 0295997373\nEmail: support@studentscenter.com.au\nSecondary email: studentcentres2020@gmail.com\nAddress: Suite 5/5 King St, Rockdale, NSW, 2216";
// Step 1 (28 Dec 2026): the Google form for a course with the First Aid and CPR class (it has 'Enrolment form' on its document list); for any other course, the details the team's own checklists ask for.
export const COURSE_FORM_STEP = "**Step 1:** Complete the RPL Enrolment Form\nhttps://forms.gle/i5GjLWhp2CzGeCEt8";
export const COURSE_DETAILS_STEP = "**Step 1:** Send us these details:\n* Full name, date of birth, country of birth and gender\n* Mobile number and full address\n* Your employer's name, work address, phone number and email\n* Your start date there, and your finish date if you have left";
// The same details asked for in a Word file attached to the email (checklist.ts). Used once the mail script says it can attach files; until then the details are listed in the email.
export const COURSE_FILE_STEP = "**Step 1:** Fill in the attached checklist (your details and your work details) and save it. Send it back to us with your documents.";
const isForm = (t: { name: string }) => /^(completed )?enrolment form/i.test(String(t.name || "").trim());
export const courseHasForm = (types: { name: string }[]) => types.some(isForm);
export const courseFirstStep = (types: { name: string }[], file = false) => (courseHasForm(types) ? COURSE_FORM_STEP : file ? COURSE_FILE_STEP : COURSE_DETAILS_STEP);
type DocType = { name: string; note?: string | null; only_if?: string | null };
// The numbered list for the email. The enrolment form is Step 1 when the course has one, so it is left out. only_if 'optional' goes under "if you have them"; care work documents belong to the care email.
export function courseDocList(types: DocType[]): string {
  const one = (t: DocType) => { const x = (s: unknown) => String(s || "").replace(/[\[\]*<>]/g, "").replace(/\s+/g, " ").trim(); return x(t.name) + (x(t.note) ? ` (${x(t.note)})` : ""); };
  const list = types.filter((t) => !isForm(t) && t.only_if !== "care_work");
  const need = list.filter((t) => t.only_if !== "optional").map((t, i) => `${i + 1}. ${one(t)}`), extra = list.filter((t) => t.only_if === "optional").map((t) => `* ${one(t)}`);
  return need.length ? need.join("\n") + (extra.length ? `\n\nPlease also send these if you have them:\n${extra.join("\n")}` : "") : "";
}
