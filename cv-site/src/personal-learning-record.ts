/**
 * A high-quality learner-authored portfolio record, deliberately NOT an issuer
 * credential. No college logos, signatories, stamps, certificate IDs or claims
 * of verification. The institute name is clearly attributed to the learner.
 */
import { jsPDF } from "jspdf";
import { COURSE_RECORD, PROFILE } from "./content";

const NAVY: [number, number, number] = [24, 30, 54];
const VIOLET: [number, number, number] = [87, 57, 155];
const INK: [number, number, number] = [33, 38, 55];
const SOFT: [number, number, number] = [98, 101, 119];

export function buildPersonalLearningRecordPdf(): jsPDF {
  const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape" });
  const W = pdf.internal.pageSize.getWidth();
  const H = pdf.internal.pageSize.getHeight();
  pdf.setProperties({
    title: "Personal Course & Skills Record - " + PROFILE.fullName,
    author: PROFILE.fullName,
    subject: "Self-reported training and practical skills - not a college-issued certificate",
    keywords: "self-reported, learning record, portfolio, unofficial",
  });

  pdf.setFillColor(250, 249, 254);
  pdf.rect(0, 0, W, H, "F");
  pdf.setFillColor(...NAVY);
  pdf.rect(0, 0, W, 56, "F");
  pdf.setFillColor(171, 151, 225);
  pdf.rect(0, 55, W, 1.6, "F");

  pdf.setFont("helvetica", "bold");
  pdf.setTextColor(255, 255, 255);
  pdf.setFontSize(11);
  pdf.text("PROFESSIONAL PORTFOLIO  /  PERSONAL TRAINING HISTORY", 21, 17);
  pdf.setFontSize(25);
  pdf.text("Personal Course & Skills Record", 21, 33);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(10);
  pdf.setTextColor(216, 207, 242);
  pdf.text("Learner-authored summary of studies and practical experience", 21, 43);

  pdf.setFillColor(71, 49, 117);
  pdf.roundedRect(W - 86, 14, 65, 16, 3, 3, "F");
  pdf.setTextColor(255, 255, 255);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(9.5);
  pdf.text("SELF-REPORTED / UNVERIFIED", W - 53.5, 23.6, { align: "center" });

  const left = 21, right = 158;
  pdf.setDrawColor(226, 221, 237);
  pdf.setLineWidth(0.3);
  pdf.line(148, 70, 148, 179);

  const heading = (label: string, x: number, y: number) => {
    pdf.setTextColor(...VIOLET);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(9.2);
    pdf.text(label.toUpperCase(), x, y);
  };
  const body = (value: string, x: number, y: number, maxW: number, size = 12) => {
    pdf.setTextColor(...INK);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(size);
    const lines = pdf.splitTextToSize(value, maxW) as string[];
    pdf.text(lines, x, y);
    return y + lines.length * 5.2;
  };

  heading("Learner", left, 73);
  pdf.setTextColor(...INK);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(19);
  pdf.text(PROFILE.fullName, left, 85);

  heading("Study / training area", left, 101);
  body(COURSE_RECORD.title, left, 109, 122, 13);

  heading("Provider (as reported by learner)", left, 128);
  body(COURSE_RECORD.provider, left, 136, 120, 11);

  heading("Reported duration / timing", left, 154);
  body(COURSE_RECORD.duration + " | " + COURSE_RECORD.when, left, 162, 119, 10.2);

  heading("Topics reported as studied", right, 73);
  let y = 84;
  for (const [i, module] of COURSE_RECORD.modules.entries()) {
    pdf.setFillColor(235, 228, 250);
    pdf.circle(right + 2.2, y - 2.2, 2.2, "F");
    pdf.setTextColor(...VIOLET);
    pdf.setFontSize(8.3);
    pdf.setFont("helvetica", "bold");
    pdf.text(String(i + 1), right + 2.2, y - 1.3, { align: "center" });
    const end = body(module, right + 8, y, 104, 10.6);
    y = end + 5.5;
  }

  heading("Separate practical computer skills", right, 140);
  let skillsY = 148;
  for (const item of COURSE_RECORD.otherPracticalSkills) {
    const lines = pdf.splitTextToSize("- " + item, 112) as string[];
    pdf.setTextColor(...SOFT);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(9.3);
    pdf.text(lines, right, skillsY);
    skillsY += lines.length * 4.6 + 2;
  }

  pdf.setDrawColor(206, 200, 226);
  pdf.line(21, 181, W - 21, 181);
  pdf.setTextColor(...VIOLET);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(9);
  pdf.text("IMPORTANT: PERSONAL LEARNING RECORD - NOT AN OFFICIAL CERTIFICATE", 21, 188.7);
  pdf.setFont("helvetica", "normal");
  pdf.setTextColor(...SOFT);
  pdf.setFontSize(8.3);
  pdf.text("This document is based on the learner's own account. It is not issued, endorsed, signed or verified by Brains College.", 21, 196);
  pdf.text("For an official replacement certificate, contact the training institute directly.", 21, 202);
  pdf.setTextColor(...VIOLET);
  pdf.textWithLink("College contact", W - 21, 202, { url: COURSE_RECORD.collegeContactUrl, align: "right" });

  return pdf;
}

export function downloadPersonalLearningRecordPdf() {
  buildPersonalLearningRecordPdf().save("Yousaf-Shahzad-Personal-Course-Record.pdf");
}

export function viewPersonalLearningRecordPdf() {
  const pdf = buildPersonalLearningRecordPdf();
  const url = URL.createObjectURL(pdf.output("blob"));
  const opened = window.open(url, "_blank", "noopener,noreferrer");
  if (!opened) {
    URL.revokeObjectURL(url);
    downloadPersonalLearningRecordPdf();
    return;
  }
  // Allow the new tab to load the PDF before freeing the temporary URL.
  window.setTimeout(() => URL.revokeObjectURL(url), 120000);
}
