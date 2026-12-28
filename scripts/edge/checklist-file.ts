// The checklist Word file attached to the enrolment email of a course without the Google enrolment form (28 Dec 2026). Used by nex-send-welcome, deployed next to index.ts as checklist.ts.
// It is made fresh for each email from the course's own document list in Yatra, so the file and the list never disagree. have = what we already know about the student (name, mobile, email), typed in for them. Same sections as the Enrolment team's old checklists: personal details, work details, documents, 100 points IDs.
// A .docx is a zip of small XML files: they are stored uncompressed here, so no library is needed.
type Doc = { name: string; note?: string | null; only_if?: string | null };
const PERSONAL = ["Full name", "Date of birth", "Country of birth", "Gender", "Mobile number", "Email", "Full address", "USI number"];
const WORK = ["Company name", "Employer's name", "Full work address", "Phone number", "Employer's email", "Start date", "Finish date (if you have left)"];
const POINTS: [string, string][] = [["Passport (Australian citizens and permanent residents only)", "70"], ["Medicare card (not OSHC)", "25"], ["Australian driver licence", "40"], ["Utility bill", "20"], ["Bank card (cover the CVC)", "25"], ["Bank statement", "25"], ["Proof of age card", "25"], ["Australian photo ID", "40"], ["Key Pass", "20"], ["Internet bill", "20"], ["Property lease agreement (current address)", "25"], ["Tax assessment notice", "25"], ["Australian marriage certificate (issued by an Australian registry)", "25"]];

// deno-lint-ignore no-control-regex
const x = (s: string) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const run = (t: string, o = "") => `<w:r>${o ? `<w:rPr>${o}</w:rPr>` : ""}<w:t xml:space="preserve">${x(t)}</w:t></w:r>`;
const p = (inner: string, style = "", extra = "") => `<w:p><w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ""}${extra}</w:pPr>${inner}</w:p>`;
const cell = (w: number, inner: string, fill = "") => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : ""}<w:vAlign w:val="center"/></w:tcPr>${p(inner, "Cell")}</w:tc>`;
const table = (widths: number[], rows: string[]) => {
  const b = ["top", "left", "bottom", "right", "insideH", "insideV"].map((k) => `<w:${k} w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>`).join("");
  return `<w:tbl><w:tblPr><w:tblW w:w="${widths.reduce((a, n) => a + n, 0)}" w:type="dxa"/><w:tblBorders>${b}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="110" w:type="dxa"/><w:right w:w="110" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>${rows.map((r) => `<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val="340"/></w:trPr>${r}</w:tr>`).join("")}</w:tbl>`;
};
const blanks = (labels: string[], have: Record<string, string> = {}) => table([3100, 6538], labels.map((l) => cell(3100, run(l), "F2F2F2") + cell(6538, have[l] ? run(have[l]) : "")));
const tick = (d: Doc) => p(`<w:r><w:rPr><w:rFonts w:ascii="Segoe UI Symbol" w:hAnsi="Segoe UI Symbol" w:eastAsia="MS Gothic" w:cs="Segoe UI Symbol"/></w:rPr><w:t>☐</w:t></w:r><w:r><w:tab/></w:r>` + run(d.name) + (d.note ? run(` (${d.note})`, '<w:color w:val="595959"/>') : ""), "Tick");

export const checklistName = (course: string) => `Checklist - ${String(course).replace(/[^A-Za-z0-9 ._-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80)}.docx`;

export function checklistDocx(course: string, types: Doc[], have: Record<string, string> = {}): Uint8Array {
  const docs = types.filter((t) => !/^(completed )?enrolment form/i.test(String(t.name || "").trim()) && t.only_if !== "care_work"), need = docs.filter((t) => t.only_if !== "optional"), opt = docs.filter((t) => t.only_if === "optional");
  const body = p(run("Oscars Training Centre"), "Org") + p(run("RPL checklist"), "Title") + p(run("Course: ") + run(course, "<w:b/>")) +
    p(run("Please fill in the empty boxes and fix anything that is wrong, then save the file and send it back to us with your documents.")) +
    p(run("Personal details"), "Heading1") + blanks(PERSONAL, have) + p(run("Work details"), "Heading1") + blanks(WORK) +
    p(run("Documents to send"), "Heading1") + need.map(tick).join("") +
    (opt.length ? p(run("Please also send these if you have them:"), "", '<w:keepNext/><w:spacing w:before="120"/>') + opt.map(tick).join("") : "") +
    (docs.some((t) => /100 point/i.test(t.name)) ? p(run("100 points of ID"), "Heading1") + p(run("Choose IDs from this list that add up to 100 points or more."), "", "<w:keepNext/>") + table([8138, 1500], [cell(8138, run("ID", "<w:b/>"), "F2F2F2") + cell(1500, run("Points", "<w:b/>"), "F2F2F2"), ...POINTS.map(([n, v]) => cell(8138, run(n)) + cell(1500, run(v)))]) : "") +
    p(run("Questions? Call 0481487715 or reply to the email this file came with."), "", '<w:spacing w:before="240"/>');
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"', H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const st = (id: string, ppr: string, rpr: string, name = id) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr>${ppr}</w:pPr><w:rPr>${rpr}</w:rPr></w:style>`;
  return zip({
    "[Content_Types].xml": H + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>',
    "_rels/.rels": H + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    "word/_rels/document.xml.rels": H + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    "word/styles.xml": H + `<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="22"/><w:lang w:val="en-AU"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="100" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>` +
      st("Org", '<w:spacing w:after="0"/>', '<w:color w:val="595959"/>') + st("Title", '<w:spacing w:after="120"/>', '<w:b/><w:sz w:val="36"/>') + st("Heading1", '<w:keepNext/><w:spacing w:before="220" w:after="80"/><w:outlineLvl w:val="0"/>', '<w:b/><w:sz w:val="26"/>', "heading 1") + st("Cell", '<w:spacing w:before="30" w:after="30" w:line="240" w:lineRule="auto"/>', "") + st("Tick", '<w:tabs><w:tab w:val="left" w:pos="425"/></w:tabs><w:spacing w:after="36"/><w:ind w:left="425" w:hanging="425"/>', "") + "</w:styles>",
    "word/document.xml": H + `<w:document ${W}><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1000" w:right="1134" w:bottom="1000" w:left="1134" w:header="500" w:footer="500" w:gutter="0"/></w:sectPr></w:body></w:document>`,
  });
}

function zip(files: Record<string, string>): Uint8Array {
  const enc = new TextEncoder(), out: Uint8Array[] = [], dir: Uint8Array[] = []; let at = 0, n = 0;
  const crc = (d: Uint8Array) => { let c = -1; for (const v of d) { c ^= v; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return (c ^ -1) >>> 0; };
  const rec = (sig: number, parts: [number, number][]) => { const v = new DataView(new ArrayBuffer(4 + parts.reduce((a, [, s]) => a + s, 0))); v.setUint32(0, sig, true); let o = 4; for (const [val, s] of parts) { s === 2 ? v.setUint16(o, val, true) : v.setUint32(o, val, true); o += s; } return new Uint8Array(v.buffer); };
  for (const [name, text] of Object.entries(files)) {
    const nm = enc.encode(name), d = enc.encode(text), head: [number, number][] = [[20, 2], [0x800, 2], [0, 2], [0, 2], [0x5c21, 2], [crc(d), 4], [d.length, 4], [d.length, 4], [nm.length, 2], [0, 2]];
    dir.push(rec(0x02014b50, [[20, 2], ...head, [0, 2], [0, 2], [0, 2], [0, 4], [at, 4]]), nm);
    const h = rec(0x04034b50, head); out.push(h, nm, d); at += h.length + nm.length + d.length; n++;
  }
  const size = dir.reduce((a, b) => a + b.length, 0), all = [...out, ...dir, rec(0x06054b50, [[0, 2], [0, 2], [n, 2], [n, 2], [size, 4], [at, 4], [0, 2]])];
  const r = new Uint8Array(all.reduce((a, b) => a + b.length, 0)); let o = 0; for (const b of all) { r.set(b, o); o += b.length; } return r;
}
