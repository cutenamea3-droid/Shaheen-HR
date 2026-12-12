import { jsPDF } from "jspdf";
import signatureImage from "./yousaf-signature.png?inline";
import { COURSE_RECORD, EDUCATION, EXPERIENCE, INTERESTS, LANGUAGES, PROFILE, PROJECTS, SKILL_GROUPS } from "./content";

const VIOLET = "#4c1d95";
const VIOLET_MID = "#5b21b6";
const LAVENDER = "#a78bfa";
const INK = "#1a1f2b";
const MUTED = "#454d5b";
const LINE = "#cfd3dd";
const PALE = "#f1ebff";
const WHITE = "#ffffff";
const BODY_BOTTOM = 281;
const SIGNATURE_TOP = 253;

export type ResumeSectionBounds = {
  page: number;
  column: "left" | "right" | "full" | "signature";
  title: string;
  top: number;
  bottom: number;
};

type Column = { x: number; width: number; side: ResumeSectionBounds["column"] };
type Doc = jsPDF & { __sections: ResumeSectionBounds[] };
type TextStyle = { size?: number; bold?: boolean; color?: string; after?: number };

function clean(text: string): string {
  return text.replace(/[–—−]/g, "-").replace(/[’‘]/g, "'").replace(/[“”]/g, '"');
}

function paragraph(doc: Doc, text: string, { x, width }: Column, top: number, style: TextStyle = {}): number {
  const { size = 10.5, bold = false, color = INK, after = 1.2 } = style;
  const leading = 1.22;
  const lineHeight = (size * 25.4 / 72) * leading;
  doc.setFont("helvetica", bold ? "bold" : "normal").setFontSize(size).setTextColor(color);
  const lines: string[] = doc.splitTextToSize(clean(text), width);
  const end = top + lines.length * lineHeight;
  if (end > BODY_BOTTOM) throw new Error(`CV text exceeds page space: ${text}`);
  doc.text(lines, x, top, { baseline: "top", lineHeightFactor: leading });
  return end + after;
}

function bullet(doc: Doc, text: string, column: Column, top: number): number {
  doc.setFillColor(VIOLET_MID).rect(column.x, top + 1.1, 1.3, 1.3, "F");
  return paragraph(doc, text, { ...column, x: column.x + 3.4, width: column.width - 3.4 }, top, { after: 0.65 });
}

function section(
  doc: Doc, title: string, column: Column, top: number,
  render: (body: Column, top: number) => number, limit = BODY_BOTTOM,
): number {
  const { x, width, side } = column;
  const body = { ...column, x: x + 4, width: width - 8 };
  const bottom = render(body, top + 10.5) + 3;
  if (bottom > limit) throw new Error(`CV section exceeds its page space: ${title} (${bottom.toFixed(1)} mm)`);
  doc.setDrawColor(LINE).setLineWidth(0.23).roundedRect(x, top, width, bottom - top, 1.6, 1.6);
  doc.setFont("helvetica", "bold").setFontSize(11.5);
  const heading = title.toUpperCase();
  const headingWidth = Math.min(width - 2.5, doc.getTextWidth(heading) + 12);
  doc.setFillColor(LAVENDER).roundedRect(x, top, headingWidth + 2, 7.5, 1.6, 1.6, "F");
  doc.setFillColor(VIOLET).roundedRect(x, top, headingWidth, 7.5, 1.6, 1.6, "F");
  doc.setTextColor(WHITE).text(heading, x + 4, top + 5.1);
  doc.__sections.push({ page: doc.getCurrentPageInfo().pageNumber, column: side, title, top, bottom });
  return bottom + 5;
}

function job(doc: Doc, info: (typeof EXPERIENCE)[number], column: Column, top: number): number {
  top = paragraph(doc, info.role, column, top, { size: 11, bold: true, after: 0.4 });
  top = paragraph(doc, `${info.company}  |  ${info.time}`, column, top, { size: 9.5, bold: true, color: VIOLET_MID });
  if (info.current) {
    for (const text of info.bullets) top = bullet(doc, text, column, top);
  } else {
    top = paragraph(doc, info.text, column, top);
  }
  return top + 3;
}

function skills(doc: Doc, groups: typeof SKILL_GROUPS, column: Column, top: number, bulletList: boolean): number {
  for (const group of groups) {
    top = paragraph(doc, group.label, column, top, { bold: true });
    const labels = group.items.map((item) => item.label);
    if (bulletList) {
      const width = (column.width - 3) / 2;
      const first = { ...column, width };
      const second = { ...first, x: column.x + width + 3 };
      for (let index = 0; index < labels.length; index += 2) {
        const firstEnd = bullet(doc, labels[index]!, first, top);
        const secondLabel = labels[index + 1];
        top = secondLabel ? Math.max(firstEnd, bullet(doc, secondLabel, second, top)) : firstEnd;
      }
    } else {
      top = paragraph(doc, labels.join(" · "), column, top);
    }
    top += 2;
  }
  return top;
}

function header(doc: Doc, portraitImage?: string) {
  const pageWidth = doc.internal.pageSize.getWidth();
  doc.setFillColor(LAVENDER).rect(0, 0, pageWidth, 54, "F");
  doc.setFillColor(VIOLET).rect(0, 0, pageWidth, 52, "F");
  if (portraitImage) {
    doc.setFillColor(LAVENDER).circle(31.5, 26, 19, "F");
    doc.addImage(portraitImage, "PNG", 14, 8.5, 35, 35);
  }

  doc.setFont("times", "bold").setFontSize(25).setTextColor(WHITE);
  doc.text(PROFILE.fullName, 57, 22, { maxWidth: 145 });
  doc.setFont("helvetica", "bold").setFontSize(11).setTextColor("#ede5ff");
  doc.text(PROFILE.role, 57, 30);
  doc.setDrawColor(LAVENDER).setLineWidth(0.3).line(57, 33, 199, 33);
  doc.setFont("helvetica", "normal").setFontSize(9.5).setTextColor(WHITE);
  doc.text(`${PROFILE.phone}  |  ${PROFILE.email}  |  ${PROFILE.location}`, 57, 40, { maxWidth: 142 });
}

function footer(doc: Doc, page: number) {
  const width = doc.internal.pageSize.getWidth();
  doc.setFillColor(LAVENDER).rect(0, 285, width, 12, "F");
  doc.setFillColor(VIOLET).rect(0, 286.1, width, 11, "F");
  doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(WHITE);
  doc.text(PROFILE.fullName, 11, 293);
  doc.text(`Page ${page} of 2`, width - 11, 293, { align: "right" });
}

export function buildResumePdf(portraitImage?: string) {
  const doc = new jsPDF({ format: "a4", compress: true }) as Doc;
  doc.__sections = [];
  doc.setProperties({ title: `${PROFILE.fullName} | Résumé`, author: PROFILE.fullName, subject: PROFILE.role });
  const margin = 11;
  const gutter = 5;
  const full: Column = { x: margin, width: 188, side: "full" };
  const profileLeft: Column = { ...full, width: 104, side: "left" };
  const profileRight: Column = { x: margin + profileLeft.width + gutter, width: 79, side: "right" };
  const left: Column = { ...full, width: 91.5, side: "left" };
  const right: Column = { x: margin + left.width + gutter, width: 91.5, side: "right" };

  header(doc, portraitImage);
  let leftTop = section(doc, "Professional Summary", profileLeft, 60, (col, y) =>
    paragraph(doc, PROFILE.summary, col, y, { size: 11 }));
  leftTop = section(doc, "Core Skills", profileLeft, leftTop, (col, y) =>
    skills(doc, SKILL_GROUPS.slice(0, 2), col, y, true));
  section(doc, "Education", profileLeft, leftTop, (col, y) => {
    for (const item of EDUCATION) {
      y = paragraph(doc, item.title, col, y, { size: 11, bold: true, after: 0.5 });
      y = paragraph(doc, `${item.place}  |  ${item.note}`, col, y, { color: VIOLET_MID, size: 9.5 });
      y = paragraph(doc, item.detail, col, y, { after: 3 });
    }
    return y;
  });

  let rightTop = section(doc, "Course Certificate", profileRight, 60, (col, y) => {
    y = paragraph(doc, COURSE_RECORD.title, col, y, { size: 11.4, bold: true });
    y = paragraph(doc, COURSE_RECORD.provider, col, y);
    y = paragraph(doc, COURSE_RECORD.campus, col, y, { color: MUTED, after: 3 });
    const details = [
      ["Duration", COURSE_RECORD.duration], ["Grade", COURSE_RECORD.grade],
      ["Issue date", COURSE_RECORD.date], ["Reference no.", COURSE_RECORD.reference],
      ["Roll number", COURSE_RECORD.rollNumber],
    ];
    for (const [label, value] of details) {
      doc.setFillColor(PALE).rect(col.x, y - 0.5, col.width, 6, "F");
      paragraph(doc, label!, { ...col, x: col.x + 1.5, width: 29 }, y, { bold: true });
      paragraph(doc, value!, { ...col, x: col.x + 30, width: col.width - 31 }, y);
      y += 6.7;
    }
    y = paragraph(doc, "Course Components", col, y + 2.5, { bold: true });
    for (const module of COURSE_RECORD.modules) y = bullet(doc, module, col, y);
    return y;
  });
  rightTop = section(doc, "Languages", profileRight, rightTop, (col, y) => {
    for (const lang of LANGUAGES) {
      paragraph(doc, lang.name, col, y, { bold: true });
      y = paragraph(doc, lang.level, { ...col, x: col.x + 29, width: col.width - 29 }, y);
    }
    return y;
  });
  section(doc, "Interests", profileRight, rightTop, (col, y) => {
    for (const item of INTERESTS) {
      y = bullet(doc, item.title, col, y);
    }
    return y;
  });
  footer(doc, 1);

  doc.addPage();
  const lowerTop = section(doc, "Work Experience", full, 11, (col, y) => {
    for (const role of EXPERIENCE.slice(0, 3)) y = job(doc, role, col, y);
    return y;
  });
  leftTop = section(doc, "Earlier Experience", left, lowerTop, (col, y) => {
    for (const role of EXPERIENCE.slice(3)) y = job(doc, role, col, y);
    return y;
  }, SIGNATURE_TOP - 4);
  section(doc, "Additional Skills", left, leftTop, (col, y) =>
    skills(doc, SKILL_GROUPS.slice(2), col, y, false));

  section(doc, "Selected Projects", right, lowerTop, (col, y) => {
    for (const project of PROJECTS) {
      y = paragraph(doc, project.name, col, y, { size: 11.1, bold: true });
      y = paragraph(doc, project.summary, col, y, { size: 10.2 });
      for (const outcome of project.outcomes) y = bullet(doc, outcome, col, y);
      y = paragraph(doc, project.stack.join(" · "), col, y + 0.5, { size: 9, color: MUTED, after: 2 });
    }
    return y;
  }, SIGNATURE_TOP - 4);
  doc.addImage(signatureImage, "PNG", 139, SIGNATURE_TOP, 43, 23);
  doc.setDrawColor(LINE).setLineWidth(0.25).line(128, SIGNATURE_TOP + 23, 193, SIGNATURE_TOP + 23);
  doc.setFont("helvetica", "bold").setFontSize(9).setTextColor(INK);
  doc.text(PROFILE.fullName, 160.5, SIGNATURE_TOP + 27, { align: "center" });
  doc.__sections.push({ page: 2, column: "signature", title: "Applicant digital signature", top: SIGNATURE_TOP, bottom: BODY_BOTTOM });
  footer(doc, 2);
  return doc;
}

async function loadPortrait(): Promise<string> {
  const image = new Image();
  image.src = PROFILE.portraitUrl;
  await image.decode();
  const size = 480;
  const cropSize = Math.min(image.naturalWidth, image.naturalHeight);
  const x = (image.naturalWidth - cropSize) / 2;
  const y = (image.naturalHeight - cropSize) * 0.24;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not prepare the CV portrait.");
  context.beginPath();
  context.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
  context.clip();
  context.drawImage(image, x, y, cropSize, cropSize, 0, 0, size, size);
  return canvas.toDataURL("image/png");
}

export async function downloadResumePdf() {
  buildResumePdf(await loadPortrait()).save("Yousaf-Shahzad-CV.pdf");
}
