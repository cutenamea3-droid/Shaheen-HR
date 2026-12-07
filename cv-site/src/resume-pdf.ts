/**
 * Two-page, text-searchable A4 résumé.
 *
 * Fixed layout is intentional: page 1 is experience + professional skills;
 * page 2 is education, the original course certificate, projects, interests,
 * contact and the applicant's *typed* signature. Every text field wraps,
 * major sections are kept together, and guard rails reject footer overlaps.
 *
 * This generator does not alter the original Brains College certificate asset.
 */
import { jsPDF } from "jspdf";
import signatureImage from "./yousaf-signature.png?inline";
import {
  COURSE_RECORD,
  EDUCATION,
  EXPERIENCE,
  INTERESTS,
  LANGUAGES,
  METRICS,
  METRICS_PUBLIC,
  PROFILE,
  PROJECTS,
  SKILL_GROUPS,
} from "./content";

const INK: [number, number, number] = [26, 31, 43];
const MUTED: [number, number, number] = [69, 77, 91];
const VIOLET: [number, number, number] = [76, 29, 149];
const LINE: [number, number, number] = [207, 211, 221];
const MAX_BODY_Y = 274; // footer is drawn at 288, with a generous safe zone.
const SIGNATURE_TOP = 259;

export type ResumeSectionBounds = {
  page: number;
  column: "left" | "right" | "full" | "signature";
  title: string;
  top: number;
  bottom: number;
};

type Doc = jsPDF & { __y: number; __sections: ResumeSectionBounds[] };

function clean(text: string): string {
  // Built-in PDF fonts cannot reliably render arbitrary Unicode/emojis.
  return text
    .replace(/[\u2013\u2014\u2212]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\u00b7/g, " | ")
    .replace(/\u2022/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

type ParagraphOptions = {
  size?: number;
  leading?: number;
  after?: number;
  color?: [number, number, number];
  bold?: boolean;
  italic?: boolean;
  bottom?: number;
};

function paragraph(
  doc: Doc,
  value: string,
  x: number,
  y: number,
  width: number,
  opts: ParagraphOptions = {},
): number {
  const size = opts.size ?? 10.9;
  const leading = opts.leading ?? 4.55;
  const after = opts.after ?? 1.5;
  const bottom = opts.bottom ?? MAX_BODY_Y;
  const style = opts.bold ? "bold" : opts.italic ? "italic" : "normal";
  doc.setFont("helvetica", style);
  doc.setFontSize(size);
  doc.setTextColor(...(opts.color ?? MUTED));
  const lines = doc.splitTextToSize(clean(value), width) as string[];
  if (!lines.length) return y;
  const textEnd = y + (lines.length - 1) * leading;
  if (textEnd > bottom + 0.01) {
    throw new Error("CV text exceeds reserved page space: " + clean(value).slice(0, 90)
      + " (baseline " + textEnd.toFixed(1) + "mm)");
  }
  doc.text(lines, x, y, { lineHeightFactor: leading * 72 / (25.4 * size) });
  return y + lines.length * leading + after;
}

function section(
  doc: Doc,
  page: number,
  column: ResumeSectionBounds["column"],
  title: string,
  x: number,
  y: number,
  width: number,
  render: (startY: number) => number,
  bottom = MAX_BODY_Y,
): number {
  doc.setPage(page);
  if (y > bottom - 12) throw new Error("CV section starts too close to footer: " + title);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11.5);
  doc.setTextColor(...INK);
  doc.text(clean(title.toUpperCase()), x, y);
  doc.setDrawColor(...VIOLET);
  doc.setLineWidth(0.5);
  doc.line(x, y + 2.3, x + 14, y + 2.3);
  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.23);
  doc.line(x + 16, y + 2.3, x + width, y + 2.3);
  const end = render(y + 9);
  if (end > bottom + 0.01) {
    throw new Error("CV section would overlap footer or signature: " + title
      + " ends " + end.toFixed(1) + "mm");
  }
  doc.__sections.push({ page, column, title, top: y, bottom: end });
  return end;
}

function job(doc: Doc, info: (typeof EXPERIENCE)[number], x: number, y: number, width: number): number {
  y = paragraph(doc, info.role, x, y, width, { size: 11.5, leading: 4.8, after: 0.4, color: INK, bold: true });
  y = paragraph(doc, info.time + "  |  " + info.company, x, y, width, {
    size: 10.0, leading: 4.25, after: 0.65, color: VIOLET,
  });
  y = paragraph(doc, info.text, x, y, width, { size: 10.65, leading: 4.48, after: 0.5 });
  // The job statement above contains the scope; bullets add distinct responsibilities.
  const bullets = info.current ? info.bullets.slice(0, 2) : info.bullets.slice(0, 1);
  for (const bullet of bullets) {
    y = paragraph(doc, "- " + bullet, x + 1.25, y, width - 1.5, {
      size: 10.35, leading: 4.37, after: 0.45,
    });
  }
  return y + 4.0;
}

function education(doc: Doc, item: (typeof EDUCATION)[number], x: number, y: number, width: number): number {
  y = paragraph(doc, item.title, x, y, width, { size: 11.25, leading: 4.7, bold: true, color: INK, after: 0.2 });
  y = paragraph(doc, item.place + "  |  " + item.note, x, y, width, {
    size: 9.9, leading: 4.25, color: VIOLET, after: 0.4,
  });
  y = paragraph(doc, item.detail, x, y, width, { size: 10.55, leading: 4.45, after: 0.6 });
  return y + 3.4;
}

function project(doc: Doc, item: (typeof PROJECTS)[number], x: number, y: number, width: number): number {
  y = paragraph(doc, item.name, x, y, width, { size: 11.5, bold: true, color: INK, leading: 4.8, after: 0.7 });
  y = paragraph(doc, item.summary, x, y, width, { size: 10.65, leading: 4.5, after: 0.8 });
  for (const outcome of item.outcomes) {
    y = paragraph(doc, "- " + outcome, x + 1.2, y, width - 1.5, {
      size: 10.45, leading: 4.4, after: 0.25,
    });
  }
  y = paragraph(doc, "Tools: " + item.stack.join(", "), x, y, width, {
    size: 9.7, leading: 4.15, color: VIOLET, after: 2,
  });
  return y + 4;
}

function drawSignature(doc: Doc, page: number, x: number, width: number) {
  doc.setPage(page);
  // Stylized digitally drawn signature art; user can replace with their original ink signature.
  doc.addImage(signatureImage, "PNG", x + 2, SIGNATURE_TOP - 8, 34, 19.2);
  doc.setDrawColor(...INK);
  doc.setLineWidth(0.35);
  doc.line(x, SIGNATURE_TOP + 7, x + width, SIGNATURE_TOP + 7);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(...MUTED);
  doc.text("Applicant's digital signature", x, SIGNATURE_TOP + 12);
  doc.__sections.push({
    page, column: "signature", title: "Applicant digital signature",
    top: SIGNATURE_TOP, bottom: SIGNATURE_TOP + 12,
  });
}

export function buildResumePdf(): jsPDF {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" }) as Doc;
  doc.__sections = [];
  doc.setProperties({
    title: PROFILE.fullName + " - Professional Resume",
    subject: "Professional résumé with Office Management certificate and work history",
    author: PROFILE.fullName,
  });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 11;
  const contentW = pageW - margin * 2;
  const gutter = 7.5;
  const colW = (contentW - gutter) / 2;
  const leftX = margin;
  const rightX = margin + colW + gutter;
  const footerY = pageH - 9;

  // PAGE 1 - Contact, profile, complete professional history and capabilities.
  let y = 17;
  doc.setTextColor(...INK);
  doc.setFont("times", "bold");
  doc.setFontSize(22);
  doc.text(PROFILE.fullName, margin, y);
  y += 7.2;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11.5);
  doc.setTextColor(...VIOLET);
  doc.text(clean(PROFILE.role + "  |  " + PROFILE.company), margin, y);
  y += 5.5;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10.7);
  doc.setTextColor(...MUTED);
  doc.text(clean(PROFILE.location + "  |  " + PROFILE.phone + "  |  " + PROFILE.email), margin, y);
  y += 4.5;
  doc.setDrawColor(...INK);
  doc.setLineWidth(0.4);
  doc.line(margin, y, pageW - margin, y);
  y += 7.5;

  y = section(doc, 1, "full", "Professional profile", margin, y, contentW, (start) =>
    paragraph(doc, PROFILE.summary, margin, start, contentW, {
      size: 11.4, leading: 4.85, after: 2.3,
    }),
  );
  if (METRICS_PUBLIC) {
    for (const item of METRICS) {
      y = paragraph(doc, item.value + " - " + item.caption, margin, y, contentW, {
        size: 10.3, leading: 4.5, after: 0.6,
      });
    }
  }
  const workTop = Math.max(66, y + 6);

  let leftY = section(doc, 1, "left", "Professional experience", leftX, workTop, colW, (start) => {
    let yy = start;
    for (const item of EXPERIENCE.slice(0, 3)) yy = job(doc, item, leftX, yy, colW);
    return yy;
  });
  let rightY = section(doc, 1, "right", "Earlier experience", rightX, workTop, colW, (start) => {
    let yy = start;
    for (const item of EXPERIENCE.slice(3)) yy = job(doc, item, rightX, yy, colW);
    return yy;
  });

  // Skills are in the same row across the columns, so no text can intrude
  // into a work-experience paragraph in the adjacent column.
  const skillsTop = Math.max(leftY, rightY) + 5;
  leftY = section(doc, 1, "left", "HR and sales skills", leftX, skillsTop, colW, (start) => {
    let yy = start;
    for (const group of SKILL_GROUPS.slice(0, 2)) {
      yy = paragraph(doc, group.label, leftX, yy, colW, { size: 10.6, bold: true, color: VIOLET, leading: 4.5, after: 0.6 });
      yy = paragraph(doc, group.items.map(item => item.label).join(" | "), leftX, yy, colW, {
        size: 10.45, leading: 4.4, after: 2.0,
      });
    }
    return yy;
  });
  rightY = section(doc, 1, "right", "Technology and marketing skills", rightX, skillsTop, colW, (start) => {
    let yy = start;
    for (const group of SKILL_GROUPS.slice(2, 4)) {
      yy = paragraph(doc, group.label, rightX, yy, colW, { size: 10.6, bold: true, color: VIOLET, leading: 4.5, after: 0.6 });
      yy = paragraph(doc, group.items.map(item => item.label).join(" | "), rightX, yy, colW, {
        size: 10.45, leading: 4.4, after: 2.0,
      });
    }
    return yy;
  });

  // PAGE 2 - Education, certificate, portfolio projects, interests and signature.
  doc.addPage();
  doc.setFont("times", "bold");
  doc.setTextColor(...INK);
  doc.setFontSize(20);
  doc.text(PROFILE.fullName, margin, 17);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.9);
  doc.setTextColor(...VIOLET);
  doc.text("EDUCATION, CERTIFICATION & SELECTED WORK", margin, 23.8);
  doc.setDrawColor(...LINE);
  doc.setLineWidth(0.35);
  doc.line(margin, 28.5, pageW - margin, 28.5);

  leftY = section(doc, 2, "left", "Education", leftX, 38, colW, (start) => {
    let yy = start;
    for (const item of EDUCATION) yy = education(doc, item, leftX, yy, colW);
    return yy;
  });

  leftY = section(doc, 2, "left", "Office Management certificate", leftX, leftY + 3, colW, (start) => {
    let yy = start;
    yy = paragraph(doc, COURSE_RECORD.title, leftX, yy, colW, {
      size: 11.35, leading: 4.8, bold: true, color: INK, after: 0.8,
    });
    yy = paragraph(doc, COURSE_RECORD.provider, leftX, yy, colW, {
      size: 10.2, leading: 4.3, color: VIOLET, after: 0.8,
    });
    yy = paragraph(doc, COURSE_RECORD.duration + " | Grade " + COURSE_RECORD.grade
      + " | Date " + COURSE_RECORD.date + " | Ref. " + COURSE_RECORD.reference, leftX, yy, colW, {
      size: 10.15, leading: 4.3, after: 0.9,
    });
    yy = paragraph(doc, "Course components: " + COURSE_RECORD.modules.join(", "), leftX, yy, colW, {
      size: 10.55, leading: 4.45, after: 0.8,
    });
    yy = paragraph(doc, "Original certificate image can be viewed or downloaded from my CV portfolio.", leftX, yy, colW, {
      size: 9.8, leading: 4.15, color: VIOLET, after: 1,
    });
    return yy;
  });

  leftY = section(doc, 2, "left", "Languages", leftX, leftY + 4, colW, (start) => {
    let yy = start;
    for (const lang of LANGUAGES) {
      yy = paragraph(doc, lang.name + " - " + lang.level, leftX, yy, colW, {
        size: 10.8, leading: 4.4, bold: true, color: INK, after: 0.2,
      });
    }
    return yy;
  });

  rightY = section(doc, 2, "right", "Selected projects", rightX, 38, colW, (start) => {
    let yy = start;
    for (const item of PROJECTS) yy = project(doc, item, rightX, yy, colW);
    return yy;
  }, 243);

  rightY = section(doc, 2, "right", "Interests and learning", rightX, rightY + 3, colW, (start) => {
    let yy = start;
    for (const interest of INTERESTS) {
      yy = paragraph(doc, interest.title, rightX, yy, colW, {
        size: 10.8, leading: 4.5, color: INK, bold: true, after: 0.5, bottom: 246,
      });
      yy = paragraph(doc, interest.text, rightX, yy, colW, {
        size: 10.45, leading: 4.36, after: 2.2, bottom: 246,
      });
    }
    return yy;
  }, 248);

  rightY = section(doc, 2, "right", "Contact", rightX, rightY + 2, colW, (start) => {
    let yy = start;
    for (const line of [
      PROFILE.location + " | " + PROFILE.phone,
      PROFILE.email,
      "Portfolio: shaheen-hr.pages.dev/cv",
      "References available on request.",
    ]) {
      yy = paragraph(doc, line, rightX, yy, colW, {
        size: 10.3, leading: 4.3, after: 0.4, bottom: 251,
      });
    }
    return yy;
  }, 251);

  if (rightY > SIGNATURE_TOP - 5.5) {
    throw new Error("CV contact must not run into applicant signature");
  }
  drawSignature(doc, 2, rightX, colW);

  // Matching footer on both pages, outside the content-safe area.
  const pageCount = doc.getNumberOfPages();
  for (let p = 1; p <= pageCount; p++) {
    doc.setPage(p);
    doc.setDrawColor(...LINE);
    doc.setLineWidth(0.25);
    doc.line(margin, footerY - 3.4, pageW - margin, footerY - 3.4);
    doc.setTextColor(...MUTED);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.6);
    doc.text(PROFILE.fullName, margin, footerY);
    doc.text("Page " + p + " of " + pageCount, pageW - margin, footerY, { align: "right" });
  }
  doc.__y = Math.max(leftY, rightY);
  return doc;
}

export function downloadResumePdf() {
  buildResumePdf().save("Yousaf-Shahzad-CV.pdf");
}
