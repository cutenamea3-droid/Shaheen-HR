/**
 * Sharp Daily Attendance / Performance / Combined PDFs.
 * Landscape A4 — forest/gold palette matching CEO reference Sharp PDFs.
 * Figures from buildDailyReportModel (live calcDay). Layout only.
 */
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { loadLogoDataUrl, setLogoCacheForTests } from "./monthly-pdf";
import {
  ADMIN_PDF_CELL_SAFETY_PT,
  applySharedRowMinHeight,
  cellTextTopY,
  clearCellTextAfterMeasure,
  measureWrappedText,
  raiseMinCellHeight,
  withAdminPdfTableDefaults,
} from "./pdf-table";
import type { Data } from "./reports";
import {
  buildDailyReportModel,
  type DailyKpi,
  type DailyPunchCell,
  type DailyReportKind,
  type DailyReportModel,
  type DailyRow,
  type RemarkSeg,
} from "./daily-pdf-model";

export { setLogoCacheForTests, loadLogoDataUrl };

/** Exact Sharp reference palette (RGB 0–255). */
export const DAILY_THEME = {
  green: [11, 73, 51] as [number, number, number],
  title: [16, 59, 40] as [number, number, number],
  muted: [52, 75, 64] as [number, number, number],
  ink: [16, 28, 22] as [number, number, number],
  gold: [168, 101, 0] as [number, number, number],
  goldChipText: [112, 64, 0] as [number, number, number],
  red: [181, 7, 27] as [number, number, number],
  kpiFill: [234, 242, 237] as [number, number, number],
  border: [141, 165, 154] as [number, number, number],
  zebra: [242, 246, 243] as [number, number, number],
  chipGood: [208, 235, 216] as [number, number, number],
  chipAverage: [255, 228, 163] as [number, number, number],
  chipPoor: [255, 220, 220] as [number, number, number],
  white: [255, 255, 255] as [number, number, number],
};

/** Side/footer margins. Table top differs: page 1 clears KPIs; later pages clear header only. */
const MARGIN = { left: 18, right: 18, bottom: 48 };
/** Continuation pages — below logo/title rule (drawn at y≈66). */
const TABLE_TOP_CONTINUATION = 78;
/** Page 1 — below KPI cards + section caption. */
const TABLE_TOP_PAGE1 = 138;
const DASH = "—";

export type DailyPdfOptions = {
  company: string;
  date: string;
  kind: DailyReportKind;
  generatedAt?: Date;
  logoDataUrl?: string | null;
  returnBytes?: boolean;
  silent?: boolean;
};

type Cell = string | { content: string; styles?: Record<string, unknown>; _meta?: CellMeta };
type CellMeta = {
  kind?:
    | "empDept"
    | "empName"
    | "shift"
    | "punch"
    | "remarks"
    | "hrNote"
    | "rating"
    | "ratingIssue"
    | "combinedNotes"
    | "plain";
  punch?: DailyPunchCell;
  remarks?: RemarkSeg[];
  hrNote?: string;
  rating?: string;
  ratingTone?: "good" | "average" | "poor" | "none";
  issue?: string;
  combinedRemarks?: RemarkSeg[];
  combinedHr?: string;
};

/** Baseline step between name → status → dept in the identity column. */
const EMP_LINE_GAP = 10;

function companyName(raw: string) {
  return (raw || "SHAHEEN TRANSPORT LLC").toUpperCase();
}

function accentFor(tone: DailyKpi["tone"]): [number, number, number] {
  if (tone === "alert") return DAILY_THEME.red;
  if (tone === "gold") return DAILY_THEME.gold;
  if (tone === "muted") return DAILY_THEME.muted;
  return DAILY_THEME.green;
}

function valueColor(tone: DailyKpi["tone"]): [number, number, number] {
  return accentFor(tone);
}

function drawHeader(
  doc: jsPDF,
  opts: { company: string; title: string; dateLabel: string; logo: string | null },
) {
  const W = doc.internal.pageSize.getWidth();
  doc.setFillColor(...DAILY_THEME.green);
  doc.rect(0, 0, W, 5, "F");
  doc.setFillColor(...DAILY_THEME.gold);
  doc.rect(0, 5, W, 2, "F");

  if (opts.logo) {
    try {
      doc.addImage(opts.logo, "JPEG", 19, 14, 39, 47);
    } catch {
      /* optional */
    }
  }
  const textX = opts.logo ? 69 : 28;
  doc.setTextColor(...DAILY_THEME.green);
  doc.setFont("helvetica", "bold").setFontSize(10.5);
  doc.text(companyName(opts.company), textX, 24);
  doc.setTextColor(...DAILY_THEME.title);
  doc.setFont("helvetica", "bold").setFontSize(18);
  doc.text(opts.title, textX, 42);

  doc.setTextColor(...DAILY_THEME.green);
  doc.setFont("helvetica", "bold").setFontSize(11);
  doc.text(opts.dateLabel, W - MARGIN.right, 22, { align: "right" });
  doc.setTextColor(...DAILY_THEME.muted);
  doc.setFont("helvetica", "normal").setFontSize(9);
  doc.text("Prepared by HR Department  |  CEO daily report", W - MARGIN.right, 38, { align: "right" });

  doc.setDrawColor(...DAILY_THEME.border);
  doc.setLineWidth(0.65);
  doc.line(MARGIN.left, 66, W - MARGIN.right, 66);
}

function drawKpis(doc: jsPDF, kpis: DailyKpi[]) {
  const W = doc.internal.pageSize.getWidth();
  const inner = W - MARGIN.left - MARGIN.right;
  const gap = 6;
  const n = kpis.length;
  const cardW = (inner - gap * (n - 1)) / n;
  const y = 73;
  const h = 43;
  kpis.forEach((k, i) => {
    const x = MARGIN.left + i * (cardW + gap);
    doc.setFillColor(...DAILY_THEME.kpiFill);
    doc.setDrawColor(...DAILY_THEME.border);
    doc.setLineWidth(0.65);
    doc.rect(x, y, cardW, h, "FD");
    doc.setFillColor(...accentFor(k.tone));
    doc.rect(x, y, cardW, 2, "F");
    doc.setTextColor(...valueColor(k.tone));
    doc.setFont("helvetica", "bold").setFontSize(17.5);
    doc.text(k.value, x + 9, y + 20);
    doc.setTextColor(...DAILY_THEME.muted);
    doc.setFont("helvetica", "bold").setFontSize(8.5);
    doc.text(k.label, x + 9, y + 34);
  });
}

function drawSectionCaption(doc: jsPDF, caption: string) {
  const W = doc.internal.pageSize.getWidth();
  doc.setTextColor(...DAILY_THEME.title);
  doc.setFont("helvetica", "bold").setFontSize(9.4);
  doc.text(caption, MARGIN.left, 122.4);
  doc.setTextColor(...DAILY_THEME.red);
  doc.setFont("helvetica", "bold").setFontSize(8.8);
  doc.text("RED  =  FLAGGED ISSUE", W - MARGIN.right, 122.9, { align: "right" });
}

function drawFooter(doc: jsPDF, page: number, pages: number) {
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  doc.setDrawColor(...DAILY_THEME.border);
  doc.setLineWidth(0.6);
  doc.line(MARGIN.left, H - 27, W - MARGIN.right, H - 27);
  doc.setTextColor(...DAILY_THEME.green);
  doc.setFont("helvetica", "bold").setFontSize(8);
  doc.text("CONFIDENTIAL  |  INTERNAL MANAGEMENT USE ONLY", MARGIN.left, H - 14);
  doc.setTextColor(...DAILY_THEME.muted);
  doc.setFont("helvetica", "normal").setFontSize(8);
  doc.text(`HR DEPARTMENT  •  ${page} / ${pages}`, W - MARGIN.right, H - 14, { align: "right" });
}

function drawLegend(doc: jsPDF, y: number, legend: [string, string], opts?: { compact?: boolean }) {
  doc.setTextColor(...DAILY_THEME.muted);
  doc.setFont("helvetica", "normal").setFontSize(opts?.compact ? 7.2 : 8.5);
  let yy = y;
  for (const line of legend) {
    if (!line) continue;
    const wrapped = doc.splitTextToSize(line, doc.internal.pageSize.getWidth() - MARGIN.left - MARGIN.right);
    doc.text(wrapped, MARGIN.left, yy);
    yy += wrapped.length * 11;
  }
  return yy;
}

function punchContent(p: DailyPunchCell): string {
  if (p.stacked) return `${p.stacked[0]}\n${p.stacked[1]}`;
  return p.text || DASH;
}

function punchStyles(p: DailyPunchCell) {
  if (p.flagged) {
    return { textColor: DAILY_THEME.red, fontStyle: "bold" as const, halign: "center" as const, valign: "top" as const };
  }
  if (p.muted) {
    return { textColor: DAILY_THEME.muted, fontStyle: "normal" as const, halign: "center" as const, valign: "top" as const };
  }
  return { textColor: DAILY_THEME.ink, fontStyle: "normal" as const, halign: "center" as const, valign: "top" as const };
}

function ratingTone(label: string): "good" | "average" | "poor" | "none" {
  const t = label.toLowerCase();
  if (t === "excellent" || t === "good") return "good";
  if (t === "average") return "average";
  if (t.includes("needs") || t === "poor") return "poor";
  return "none";
}

function ratingFill(tone: "good" | "average" | "poor" | "none") {
  if (tone === "good") return DAILY_THEME.chipGood;
  if (tone === "average") return DAILY_THEME.chipAverage;
  if (tone === "poor") return DAILY_THEME.chipPoor;
  return DAILY_THEME.white;
}

function ratingTextColor(tone: "good" | "average" | "poor" | "none") {
  if (tone === "good") return DAILY_THEME.green;
  if (tone === "average") return DAILY_THEME.goldChipText;
  if (tone === "poor") return DAILY_THEME.red;
  return DAILY_THEME.muted;
}

function remarksPlain(segs: RemarkSeg[]): string {
  if (!segs.length) return DASH;
  return segs.map((s) => s.text).join(" · ");
}

const REMARK_LINE_GAP = 1.5;

function remarkFontStyle(tone: RemarkSeg["tone"]): "bold" | "normal" {
  return tone === "flag" ? "bold" : "normal";
}

function applyRemarkTone(doc: jsPDF, tone: RemarkSeg["tone"], fontSize: number) {
  doc.setFont("helvetica", remarkFontStyle(tone)).setFontSize(fontSize);
  if (tone === "flag") doc.setTextColor(...DAILY_THEME.red);
  else if (tone === "ot") doc.setTextColor(...DAILY_THEME.green);
  else if (tone === "muted") doc.setTextColor(...DAILY_THEME.muted);
  else doc.setTextColor(...DAILY_THEME.ink);
}

/**
 * Layout remark segments with the same wrap rules as paint (bold flags are wider).
 * Returns baseline Y of the last line (paint origin) and total lines used.
 */
function layoutRemarkSegs(
  doc: jsPDF,
  segs: RemarkSeg[],
  x: number,
  y: number,
  maxW: number,
  fontSize: number,
  paint: boolean,
): { bottomY: number; lineCount: number } {
  if (!segs.length) {
    if (paint) {
      doc.setTextColor(...DAILY_THEME.muted);
      doc.setFont("helvetica", "normal").setFontSize(fontSize);
      doc.text(DASH, x, y);
    }
    return { bottomY: y, lineCount: 1 };
  }
  const gap = " · ";
  let cx = x;
  let cy = y;
  let lineCount = 1;
  const lineH = fontSize + REMARK_LINE_GAP;
  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i]!;
    const chunk = i === 0 ? seg.text : gap + seg.text;
    applyRemarkTone(doc, seg.tone, fontSize);
    const remain = Math.max(1, maxW - (cx - x));
    const parts = doc.splitTextToSize(chunk, remain) as string[];
    if (parts.length === 1 && doc.getTextWidth(chunk) <= remain + 0.5) {
      if (paint) doc.text(chunk, cx, cy);
      cx += doc.getTextWidth(chunk);
    } else {
      if (cx > x && parts[0]) {
        cy += lineH;
        cx = x;
        lineCount += 1;
      }
      const full = doc.splitTextToSize(seg.text, maxW) as string[];
      full.forEach((line, li) => {
        applyRemarkTone(doc, seg.tone, fontSize);
        if (paint) doc.text(line, cx, cy);
        if (li < full.length - 1) {
          cy += lineH;
          cx = x;
          lineCount += 1;
        } else {
          cx += doc.getTextWidth(line);
        }
      });
    }
  }
  return { bottomY: cy, lineCount };
}

/** Returns bottom Y after the last drawn line (for stacking HR notes under remarks). */
function drawRemarkSegs(
  doc: jsPDF,
  segs: RemarkSeg[],
  x: number,
  y: number,
  maxW: number,
  fontSize = 9.1,
): number {
  return layoutRemarkSegs(doc, segs, x, y, maxW, fontSize, true).bottomY;
}

/** Estimate wrapped height for remark segments (bold-aware, matches paint). */
function measureRemarksHeight(doc: jsPDF, segs: RemarkSeg[], maxW: number, fontSize: number, padY: number) {
  const lineH = fontSize + REMARK_LINE_GAP;
  if (!segs.length) {
    return lineH + padY;
  }
  const { lineCount } = layoutRemarkSegs(doc, segs, 0, 0, maxW, fontSize, false);
  return lineCount * lineH + padY;
}

/** HR note / multiline body height with safety so text never touches borders. */
function measureHrNoteHeight(doc: jsPDF, note: string, maxW: number, fontSize: number, padY: number) {
  const text = (note || "").trim() ? note : " ";
  return measureWrappedText(doc, text, {
    fontSize,
    maxWidth: maxW,
    padY,
    fontStyle: "normal",
    lineHeightFactor: (fontSize + REMARK_LINE_GAP) / fontSize,
    safety: ADMIN_PDF_CELL_SAFETY_PT,
  }).height;
}

function statusColor(tone: DailyRow["attendanceStatus"]["tone"]): [number, number, number] {
  // Sharp palette; only Absent is red (Present green, Leave/paid-off muted).
  if (tone === "absent") return DAILY_THEME.red;
  if (tone === "present") return DAILY_THEME.green;
  return DAILY_THEME.muted;
}

/** Name + Present/Absent/Leave (+ dept when includeDept). */
function drawEmpIdentity(
  doc: jsPDF,
  row: DailyRow,
  x: number,
  y: number,
  opts: { includeDept: boolean; nameSize: number },
) {
  const status = row.attendanceStatus;
  doc.setTextColor(...DAILY_THEME.ink);
  doc.setFont("helvetica", "bold").setFontSize(opts.nameSize);
  doc.text(row.employee.name, x, y);

  doc.setTextColor(...statusColor(status.tone));
  doc.setFont("helvetica", "bold").setFontSize(Math.max(8.2, opts.nameSize - 0.7));
  doc.text(status.label, x, y + EMP_LINE_GAP);

  if (opts.includeDept) {
    doc.setTextColor(...DAILY_THEME.muted);
    doc.setFont("helvetica", "normal").setFontSize(Math.max(8.4, opts.nameSize - 0.2));
    doc.text(row.dept?.name ?? DASH, x, y + EMP_LINE_GAP * 2);
  }
}

function empIdentityHeight(includeDept: boolean, padY: number) {
  // name + status (+ dept) baselines with EMP_LINE_GAP — matches paint.
  const lines = includeDept ? 3 : 2;
  return (lines - 1) * EMP_LINE_GAP + 9.5 + padY + ADMIN_PDF_CELL_SAFETY_PT;
}

function attendanceBody(rows: DailyRow[]): Cell[][] {
  return rows.map((r) => {
    const rem: Cell = {
      // Placeholder text is measured for wrap height; cleared in willDrawCell before paint.
      content: remarksPlain(r.remarks),
      styles: { fontSize: 9.1, textColor: DAILY_THEME.ink, valign: "top", overflow: "linebreak" },
      _meta: { kind: "remarks", remarks: r.remarks },
    };
    const note: Cell = {
      content: r.hrNote || DASH,
      styles: {
        fontSize: 9.1,
        textColor: r.hrNote ? DAILY_THEME.ink : DAILY_THEME.muted,
        valign: "top",
        overflow: "linebreak",
      },
      _meta: { kind: "hrNote", hrNote: r.hrNote },
    };
    const emp: Cell = {
      // Placeholder for wrap/height docs; cleared before paint (custom identity).
      content: `${r.employee.name}\n${r.attendanceStatus.label}\n${r.dept?.name ?? DASH}`,
      styles: { fontSize: 9.5, textColor: DAILY_THEME.ink, valign: "top" },
      _meta: { kind: "empDept" },
    };
    const shift: Cell = {
      content: `${r.shiftStart}\n${r.shiftEnd}`,
      styles: { fontSize: 9.2, textColor: DAILY_THEME.ink, halign: "center", valign: "top" },
      _meta: { kind: "shift" },
    };
    const mkPunch = (p: DailyPunchCell): Cell => ({
      content: punchContent(p),
      styles: { ...punchStyles(p), fontSize: 9.4, valign: "top" },
      _meta: { kind: "punch", punch: p },
    });
    return [
      {
        content: String(r.rowId),
        styles: { halign: "center", valign: "top", textColor: DAILY_THEME.ink, fontSize: 9.5 },
      },
      emp,
      shift,
      mkPunch(r.punches.in),
      mkPunch(r.punches.bin),
      mkPunch(r.punches.bout),
      mkPunch(r.punches.out),
      {
        content: r.breakText,
        styles: {
          halign: "center",
          valign: "top",
          fontSize: 9.4,
          fontStyle: r.breakFlagged ? "bold" : "normal",
          textColor: r.breakFlagged ? DAILY_THEME.red : r.breakText === DASH ? DAILY_THEME.muted : DAILY_THEME.ink,
        },
      },
      {
        content: r.hoursText,
        styles: {
          halign: "center",
          valign: "top",
          fontSize: 9.4,
          textColor: r.hoursText === DASH || r.hoursText === "Pending" ? DAILY_THEME.muted : DAILY_THEME.ink,
        },
      },
      {
        content: r.otText,
        styles: {
          halign: "center",
          valign: "top",
          fontSize: 9.4,
          textColor: r.otText === DASH ? DAILY_THEME.muted : DAILY_THEME.ink,
        },
      },
      rem,
      note,
    ];
  });
}

function performanceBody(rows: DailyRow[]): Cell[][] {
  return rows.map((r) => {
    const tone = ratingTone(r.ratingLabel);
    const late = r.lateMin != null ? String(r.lateMin) : DASH;
    const ob = r.overBreakMin != null ? String(r.overBreakMin) : DASH;
    const miss = r.missPunchCount > 0 ? String(r.missPunchCount) : DASH;
    const noteText = r.issueSummary || (r.p?.note?.trim() ? r.p.note.trim() : "None");
    const noteFlagged = !!r.issueSummary;
    return [
      {
        content: String(r.rowId),
        styles: { halign: "center", valign: "top", textColor: DAILY_THEME.ink, fontSize: 10.5 },
      },
      {
        content: `${r.employee.name}\n${r.attendanceStatus.label}`,
        styles: { fontStyle: "bold", fontSize: 10.5, textColor: DAILY_THEME.ink, valign: "top", overflow: "linebreak" },
        _meta: { kind: "empName" },
      },
      {
        content: r.dept?.name ?? DASH,
        styles: { fontSize: 10.2, textColor: DAILY_THEME.ink, valign: "top", overflow: "linebreak" },
      },
      {
        content: r.rating ? r.ratingLabel : DASH,
        styles: {
          fillColor: ratingFill(tone),
          textColor: ratingTextColor(tone),
          fontStyle: "bold",
          fontSize: 9.8,
          halign: "center",
          valign: "top",
        },
        _meta: { kind: "rating", rating: r.ratingLabel, ratingTone: tone },
      },
      {
        content: late,
        styles: {
          halign: "center",
          valign: "top",
          fontSize: 10.5,
          fontStyle: r.lateMin != null ? "bold" : "normal",
          textColor: r.lateMin != null ? DAILY_THEME.red : DAILY_THEME.ink,
        },
      },
      {
        content: ob,
        styles: {
          halign: "center",
          valign: "top",
          fontSize: 10.5,
          fontStyle: r.overBreakMin != null ? "bold" : "normal",
          textColor: r.overBreakMin != null ? DAILY_THEME.red : DAILY_THEME.ink,
        },
      },
      {
        content: miss,
        styles: {
          halign: "center",
          valign: "top",
          fontSize: 10.5,
          fontStyle: r.missPunchCount ? "bold" : "normal",
          textColor: r.missPunchCount ? DAILY_THEME.red : DAILY_THEME.ink,
        },
      },
      {
        content: noteText,
        styles: {
          fontSize: 10.2,
          fontStyle: noteFlagged ? "bold" : "normal",
          textColor: noteFlagged ? DAILY_THEME.red : DAILY_THEME.ink,
          valign: "top",
          overflow: "linebreak",
        },
      },
    ];
  });
}

function combinedBody(rows: DailyRow[]): Cell[][] {
  return rows.map((r) => {
    const tone = ratingTone(r.ratingLabel);
    const issue = r.issueSummary;
    const emp: Cell = {
      content: `${r.employee.name}\n${r.attendanceStatus.label}\n${r.dept?.name ?? DASH}`,
      styles: { fontSize: 9.5, textColor: DAILY_THEME.ink, valign: "top" },
      _meta: { kind: "empDept" },
    };
    const shift: Cell = {
      content: `${r.shiftStart}\n${r.shiftEnd}`,
      styles: { fontSize: 9.1, textColor: DAILY_THEME.ink, halign: "center", valign: "top" },
      _meta: { kind: "shift" },
    };
    const mkPunch = (p: DailyPunchCell): Cell => ({
      content: punchContent(p),
      styles: { ...punchStyles(p), fontSize: 9.2, valign: "top" },
      _meta: { kind: "punch", punch: p },
    });
    const notes: Cell = {
      // Full placeholder so autotable linebreak expands the row before custom paint.
      content: [remarksPlain(r.remarks), r.hrNote ? `HR note: ${r.hrNote}` : ""].filter(Boolean).join("\n") || DASH,
      styles: { fontSize: 8.5, textColor: DAILY_THEME.ink, valign: "top", overflow: "linebreak" },
      _meta: { kind: "combinedNotes", combinedRemarks: r.remarks, combinedHr: r.hrNote },
    };
    return [
      {
        content: String(r.rowId),
        styles: { halign: "center", valign: "top", textColor: DAILY_THEME.ink, fontSize: 9.5 },
      },
      emp,
      shift,
      mkPunch(r.punches.in),
      mkPunch(r.punches.bin),
      mkPunch(r.punches.bout),
      mkPunch(r.punches.out),
      {
        content: r.breakText,
        styles: {
          halign: "center",
          valign: "top",
          fontSize: 9.2,
          fontStyle: r.breakFlagged ? "bold" : "normal",
          textColor: r.breakFlagged ? DAILY_THEME.red : r.breakText === DASH ? DAILY_THEME.muted : DAILY_THEME.ink,
        },
      },
      {
        content: r.hoursText,
        styles: {
          halign: "center",
          valign: "top",
          fontSize: 9.2,
          textColor: r.hoursText === DASH || r.hoursText === "Pending" ? DAILY_THEME.muted : DAILY_THEME.ink,
        },
      },
      {
        content: r.otText,
        styles: {
          halign: "center",
          valign: "top",
          fontSize: 9.2,
          textColor: r.otText === DASH ? DAILY_THEME.muted : DAILY_THEME.ink,
        },
      },
      {
        content: issue ? `${r.rating ? r.ratingLabel : DASH}\n${issue}` : r.rating ? r.ratingLabel : DASH,
        styles: {
          fillColor: ratingFill(tone),
          textColor: ratingTextColor(tone),
          fontStyle: "bold",
          fontSize: 8.8,
          halign: "center",
          valign: "top",
          overflow: "linebreak",
        },
        _meta: { kind: "ratingIssue", rating: r.rating ? r.ratingLabel : DASH, ratingTone: tone, issue },
      },
      notes,
    ];
  });
}

function headAttendance() {
  return [
    [
      "#",
      "Employee / Department",
      "Shift",
      "Punch\nin",
      "Break\nin",
      "Break\nout",
      "Punch\nout",
      "Break",
      "Hours",
      "OT\n(h)",
      "Attendance remarks",
      "HR note / reason",
    ],
  ];
}

function headPerformance() {
  return [
    ["#", "Employee", "Department", "Rating", "Late\n(min)", "Over break\n(min)", "Missed\npunch", "Performance note / flagged issue"],
  ];
}

function headCombined() {
  return [
    [
      "#",
      "Employee / Department",
      "Shift",
      "Punch\nin",
      "Break\nin",
      "Break\nout",
      "Punch\nout",
      "Break",
      "Hours",
      "OT\n(h)",
      "Rating / issue",
      "Attendance remarks / HR note",
    ],
  ];
}

function colWidths(kind: DailyReportKind): number[] {
  if (kind === "attendance") {
    return [24, 113, 70, 47, 47, 47, 47, 41, 44, 40, 160, 126];
  }
  if (kind === "performance") {
    return [28, 150, 116, 84, 79, 83, 80, 185];
  }
  return [24, 111, 68, 45, 45, 45, 45, 39, 45, 37, 95, 206];
}

function renderTable(
  doc: jsPDF,
  model: DailyReportModel,
  rowsRef: DailyRow[],
  chrome: { company: string; logo: string | null },
) {
  const kind = model.kind;
  const head = kind === "attendance" ? headAttendance() : kind === "performance" ? headPerformance() : headCombined();
  const body =
    kind === "attendance"
      ? attendanceBody(model.rows)
      : kind === "performance"
        ? performanceBody(model.rows)
        : combinedBody(model.rows);
  const widths = colWidths(kind);
  const columnStyles: Record<number, { cellWidth: number }> = {};
  widths.forEach((w, i) => {
    columnStyles[i] = { cellWidth: w };
  });
  const compact = kind === "combined";
  const pad = compact
    ? { top: 2.2, bottom: 2.2, left: 2.2, right: 2.2 }
    : { top: 3.5, bottom: 3.5, left: 3, right: 3 };
  const padX = (pad.left ?? 0) + (pad.right ?? 0);
  const padY = (pad.top ?? 0) + (pad.bottom ?? 0);
  // Floor covers name + status (+ dept on attendance/combined) identity stack.
  const floorH = compact ? 34 : kind === "performance" ? 30 : 36;

  const bottomMargin = compact ? 42 : MARGIN.bottom;
  const headHeight = compact ? 22 : 26;
  const pageH = doc.internal.pageSize.getHeight();
  // Keep rows below continuation-page capacity so `rowPageBreak: "avoid"` moves
  // the whole row instead of force-splitting into an empty remnant page.
  const maxAtomicRowHeight = Math.max(
    floorH,
    pageH - TABLE_TOP_CONTINUATION - bottomMargin - headHeight - 4,
  );

  /** One shared min height per body row = tallest content (remarks / HR / rating). */
  const rowMinHeights = body.map((rowCells) => {
    let maxH = floorH;
    rowCells.forEach((cell, colIdx) => {
      if (!cell || typeof cell !== "object" || !cell._meta) return;
      const meta = cell._meta;
      const colW = widths[colIdx] ?? 80;
      const textW = Math.max(8, colW - padX);
      if (meta.kind === "empDept") {
        maxH = Math.max(maxH, empIdentityHeight(true, padY));
      } else if (meta.kind === "empName") {
        maxH = Math.max(maxH, empIdentityHeight(false, padY));
      } else if (meta.kind === "remarks" && meta.remarks) {
        maxH = Math.max(maxH, measureRemarksHeight(doc, meta.remarks, textW, 9.0, padY) + ADMIN_PDF_CELL_SAFETY_PT);
      } else if (meta.kind === "hrNote") {
        maxH = Math.max(maxH, measureHrNoteHeight(doc, meta.hrNote || "", textW, 9.1, padY));
      } else if (meta.kind === "combinedNotes") {
        const remH = measureRemarksHeight(doc, meta.combinedRemarks ?? [], textW, 8.8, 0);
        const hasHr = !!(meta.combinedHr && meta.combinedHr.trim());
        let hrH = 0;
        if (hasHr) {
          doc.setFont("helvetica", "bold").setFontSize(8.8);
          const prefixW = doc.getTextWidth("HR note: ");
          hrH = measureWrappedText(doc, meta.combinedHr!, {
            fontSize: 8.8,
            maxWidth: Math.max(8, textW - prefixW),
            padY: 0,
            lineHeightFactor: (8.8 + REMARK_LINE_GAP) / 8.8,
            safety: ADMIN_PDF_CELL_SAFETY_PT,
          }).height;
        }
        const gap = meta.combinedRemarks?.length && hasHr ? 11 : 0;
        maxH = Math.max(maxH, remH + hrH + gap + padY);
      } else if (meta.kind === "ratingIssue") {
        const label = meta.rating || DASH;
        const issue = meta.issue?.trim() ?? "";
        const labelH = measureWrappedText(doc, label, {
          fontSize: 9.2,
          maxWidth: textW,
          fontStyle: "bold",
          padY: 0,
        }).height;
        const issueH = issue
          ? measureWrappedText(doc, issue, {
              fontSize: 8.4,
              maxWidth: textW,
              padY: 0,
              lineHeightFactor: (8.4 + REMARK_LINE_GAP) / 8.4,
            }).height
          : 0;
        maxH = Math.max(maxH, labelH + issueH + padY + (issue ? 2 : 0) + ADMIN_PDF_CELL_SAFETY_PT);
      }
    });
    return Math.min(maxH, maxAtomicRowHeight);
  });

  autoTable(
    doc,
    withAdminPdfTableDefaults({
      // Page 1 starts below KPIs; continuation pages use TABLE_TOP_CONTINUATION margin.
      startY: TABLE_TOP_PAGE1,
      head,
      body,
      theme: "grid",
      // Move whole employee rows — never orphan "Booking" under a lone header.
      rowPageBreak: "avoid",
      showHead: "everyPage",
      margin: {
        left: MARGIN.left,
        right: MARGIN.right,
        // Smaller than page-1 startY so maxRowHeight / continuation space stay usable.
        top: TABLE_TOP_CONTINUATION,
        bottom: bottomMargin,
      },
      styles: {
        font: "helvetica",
        fontSize: compact ? 8.6 : 9.2,
        cellPadding: pad,
        overflow: "linebreak",
        valign: "top",
        lineColor: DAILY_THEME.border,
        lineWidth: 0.55,
        textColor: DAILY_THEME.ink,
        minCellHeight: floorH,
      },
      headStyles: {
        fillColor: DAILY_THEME.green,
        textColor: DAILY_THEME.white,
        fontStyle: "bold",
        fontSize: compact ? 8.4 : 9.0,
        halign: "center",
        valign: "middle",
        cellPadding: { top: compact ? 3 : 4, bottom: compact ? 3 : 4, left: 2, right: 2 },
        minCellHeight: headHeight,
        lineColor: DAILY_THEME.green,
        lineWidth: 0.4,
      },
      alternateRowStyles: { fillColor: DAILY_THEME.zebra },
      columnStyles,
      didDrawPage: (hook) => {
        drawHeader(doc, {
          company: chrome.company,
          title: model.title,
          dateLabel: model.dateLabel,
          logo: chrome.logo,
        });
        if (hook.pageNumber === 1) {
          drawKpis(doc, model.kpis);
          drawSectionCaption(doc, model.detailCaption);
        }
      },
      didParseCell: (hook) => {
        if (hook.section !== "body") return;
        const cell = body[hook.row.index]?.[hook.column.index];
        if (cell && typeof cell === "object" && cell.styles) {
          Object.assign(hook.cell.styles, cell.styles);
        }
        const shared = rowMinHeights[hook.row.index] ?? floorH;
        raiseMinCellHeight(hook, shared);
        applySharedRowMinHeight(hook, shared);
        const meta = cell && typeof cell === "object" ? cell._meta : undefined;
        // Custom-painted fields: keep a 1-line placeholder so autotable cannot
        // splice "Booking" / HR note lines onto a later page (row height comes from minCellHeight).
        if (
          meta?.kind === "remarks" ||
          meta?.kind === "hrNote" ||
          meta?.kind === "combinedNotes" ||
          meta?.kind === "ratingIssue" ||
          meta?.kind === "empDept" ||
          meta?.kind === "empName"
        ) {
          hook.cell.text = [" "];
        }
      },
      willDrawCell: (hook) => {
        if (hook.section !== "body") return;
        // Remainder fragments from a forced split (index -1): suppress text only.
        if (hook.row.index < 0) {
          clearCellTextAfterMeasure(hook);
          return;
        }
        const cell = body[hook.row.index]?.[hook.column.index];
        const meta = cell && typeof cell === "object" ? cell._meta : undefined;
        if (
          meta?.kind === "remarks" ||
          meta?.kind === "hrNote" ||
          meta?.kind === "combinedNotes" ||
          meta?.kind === "ratingIssue" ||
          meta?.kind === "empDept" ||
          meta?.kind === "empName"
        ) {
          // Clear AFTER measure so default linebreak cannot orphan status/dept on the next page.
          clearCellTextAfterMeasure(hook);
        }
      },
      didDrawCell: (hook) => {
        if (hook.section !== "body") return;
        if (hook.row.index < 0) return;
        const cell = body[hook.row.index]?.[hook.column.index];
        if (!cell || typeof cell !== "object" || !cell._meta) return;
        const meta = cell._meta;
        const row = rowsRef[hook.row.index];
        if (!row) return;
        const textW = Math.max(8, hook.cell.width - padX);
        const textX = hook.cell.x + (pad.left ?? 3);

        if (meta.kind === "empDept") {
          drawEmpIdentity(doc, row, textX, cellTextTopY(hook, 9.5), { includeDept: true, nameSize: 9.5 });
          return;
        }
        if (meta.kind === "empName") {
          drawEmpIdentity(doc, row, textX, cellTextTopY(hook, 10.5), { includeDept: false, nameSize: 10.5 });
          return;
        }

        if (meta.kind === "hrNote") {
          const note = (meta.hrNote || "").trim();
          const topY = cellTextTopY(hook, 9.1);
          if (!note) {
            doc.setTextColor(...DAILY_THEME.muted);
            doc.setFont("helvetica", "normal").setFontSize(9.1);
            doc.text(DASH, textX, topY);
            return;
          }
          doc.setTextColor(...DAILY_THEME.ink);
          doc.setFont("helvetica", "normal").setFontSize(9.1);
          const factor = (9.1 + REMARK_LINE_GAP) / 9.1;
          const prevFactor = typeof doc.getLineHeightFactor === "function" ? doc.getLineHeightFactor() : 1.15;
          doc.setLineHeightFactor(factor);
          const lines = doc.splitTextToSize(note, textW) as string[];
          doc.text(lines, textX, topY);
          doc.setLineHeightFactor(prevFactor);
          return;
        }

        if (meta.kind === "remarks" && meta.remarks) {
          const topY = cellTextTopY(hook, 9.0);
          drawRemarkSegs(doc, meta.remarks, textX, topY, textW, 9.0);
          return;
        }

        if (meta.kind === "combinedNotes") {
          const segs = meta.combinedRemarks ?? [];
          const hasHr = !!(meta.combinedHr && meta.combinedHr.trim());
          const paintY = cellTextTopY(hook, 8.8);
          let bottom = paintY;
          if (segs.length) {
            bottom = drawRemarkSegs(doc, segs, textX, paintY, textW, 8.8);
          } else if (!hasHr) {
            doc.setTextColor(...DAILY_THEME.muted);
            doc.setFont("helvetica", "normal").setFontSize(8.8);
            doc.text(DASH, textX, paintY);
          }
          if (hasHr) {
            const baseY = segs.length ? bottom + 11 : paintY;
            doc.setFont("helvetica", "bold").setFontSize(8.8);
            doc.setTextColor(...DAILY_THEME.green);
            const prefix = "HR note: ";
            doc.text(prefix, textX, baseY);
            const pw = doc.getTextWidth(prefix);
            doc.setFont("helvetica", "normal").setFontSize(8.8);
            doc.setTextColor(...DAILY_THEME.ink);
            const factor = (8.8 + REMARK_LINE_GAP) / 8.8;
            const prevFactor = typeof doc.getLineHeightFactor === "function" ? doc.getLineHeightFactor() : 1.15;
            doc.setLineHeightFactor(factor);
            const rest = doc.splitTextToSize(meta.combinedHr!, Math.max(8, textW - pw)) as string[];
            doc.text(rest, textX + pw, baseY);
            doc.setLineHeightFactor(prevFactor);
          }
          return;
        }

        if (meta.kind === "ratingIssue") {
          const tone = meta.ratingTone ?? "none";
          doc.setFont("helvetica", "bold").setFontSize(9.2);
          doc.setTextColor(...ratingTextColor(tone));
          const hasIssue = !!(meta.issue && meta.issue.trim());
          const labelY = cellTextTopY(hook, 9.2);
          doc.text(meta.rating || DASH, hook.cell.x + hook.cell.width / 2, labelY, { align: "center" });
          if (hasIssue) {
            doc.setFont("helvetica", "normal").setFontSize(8.4);
            doc.setTextColor(...DAILY_THEME.red);
            const factor = (8.4 + REMARK_LINE_GAP) / 8.4;
            const prevFactor = typeof doc.getLineHeightFactor === "function" ? doc.getLineHeightFactor() : 1.15;
            doc.setLineHeightFactor(factor);
            const issueLines = doc.splitTextToSize(meta.issue!, textW) as string[];
            doc.text(issueLines, hook.cell.x + hook.cell.width / 2, labelY + 11, { align: "center" });
            doc.setLineHeightFactor(prevFactor);
          }
        }
      },
    }),
  );
}

export function buildDailyPdfDoc(
  data: Data,
  opts: {
    company: string;
    date: string;
    kind: DailyReportKind;
    logo?: string | null;
    generatedAt?: Date;
  },
): { doc: jsPDF; model: DailyReportModel } {
  const model = buildDailyReportModel(data, opts.date, opts.kind);
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  const logo = opts.logo ?? null;

  renderTable(doc, model, model.rows, { company: opts.company, logo });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const finalY = ((doc as any).lastAutoTable?.finalY as number | undefined) ?? 520;
  const pages = doc.getNumberOfPages();
  doc.setPage(pages);
  const H = doc.internal.pageSize.getHeight();
  // Never create a trailing header-only page just for the legend — tuck it above the footer.
  const footerTop = H - 30;
  if (finalY + 22 < footerTop) {
    drawLegend(doc, finalY + 8, model.legend);
  } else {
    drawLegend(doc, Math.max(finalY + 4, footerTop - 16), model.legend, { compact: true });
  }

  const total = doc.getNumberOfPages();
  for (let p = 1; p <= total; p++) {
    doc.setPage(p);
    drawFooter(doc, p, total);
  }

  return { doc, model };
}

export function dailyPdfFilename(kind: DailyReportKind, date: string) {
  const map = {
    attendance: "Daily_Attendance",
    performance: "Daily_Performance",
    combined: "Daily_Combined",
  } as const;
  return `Shaheen_${map[kind]}_${date}.pdf`;
}

export async function downloadDailyPdf(data: Data, opts: DailyPdfOptions): Promise<Uint8Array | void> {
  const logo = opts.logoDataUrl !== undefined ? opts.logoDataUrl : await loadLogoDataUrl();
  const buildOpts: {
    company: string;
    date: string;
    kind: DailyReportKind;
    logo?: string | null;
    generatedAt?: Date;
  } = {
    company: opts.company,
    date: opts.date,
    kind: opts.kind,
    logo,
  };
  if (opts.generatedAt) buildOpts.generatedAt = opts.generatedAt;
  const { doc } = buildDailyPdfDoc(data, buildOpts);
  const bytes = new Uint8Array(doc.output("arraybuffer"));
  if (opts.returnBytes) return bytes;
  if (!opts.silent) {
    doc.save(dailyPdfFilename(opts.kind, opts.date));
  }
  return;
}
