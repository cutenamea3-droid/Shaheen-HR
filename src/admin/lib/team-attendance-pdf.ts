/**
 * Monthly Team Attendance PDF — Present / Leave (reason + day) / Absent (day).
 * Branding/layout only; figures from buildTeamAttendanceModel (live attendance).
 * Preserves shared Admin PDF table helpers (wrap + atomic rows).
 */
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { withAdminPdfTableDefaults } from "./pdf-table";
import type { Data } from "./reports";
import { loadLogoDataUrl, PDF_THEME, setLogoCacheForTests } from "./monthly-pdf";
import {
  buildTeamAttendanceModel,
  teamAbsentCell,
  teamLeaveCell,
  teamPresentCell,
  type TeamAttendanceModel,
} from "./team-attendance-model";

export { setLogoCacheForTests };

const MARGIN = { left: 36, right: 36, top: 72, bottom: 48 };
const FONT = 9.5;

export type TeamAttendancePdfOptions = {
  company: string;
  month: string;
  generatedAt?: Date;
  logoDataUrl?: string | null;
  returnBytes?: boolean;
};

const asText = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : String(v));

function fmtStamp(d: Date) {
  return d.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function drawChrome(
  doc: jsPDF,
  opts: {
    company: string;
    monthLabel: string;
    generatedAt: Date;
    logo: string | null;
    page: number;
    pages: number;
  },
) {
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  doc.setFillColor(...PDF_THEME.forest);
  doc.rect(0, 0, W, 52, "F");
  doc.setFillColor(...PDF_THEME.gold);
  doc.rect(0, 52, W, 3, "F");

  if (opts.logo) {
    try {
      doc.addImage(opts.logo, "JPEG", 18, 6, 32, 38);
    } catch {
      /* optional */
    }
  }
  const textX = opts.logo ? 58 : 24;
  doc.setTextColor(...PDF_THEME.white);
  doc.setFont("helvetica", "bold").setFontSize(13);
  doc.text(opts.company || "Shaheen Transport LLC", textX, 22);
  doc.setFont("helvetica", "normal").setFontSize(9.5);
  doc.text(`Monthly Team Attendance — ${opts.monthLabel}`, textX, 36);
  doc.setFont("helvetica", "bold").setFontSize(9);
  doc.text("Team Present / Leave / Absent", W - 24, 22, { align: "right" });
  doc.setFont("helvetica", "normal").setFontSize(8);
  doc.text("Prepared by HR Department", W - 24, 36, { align: "right" });

  doc.setDrawColor(...PDF_THEME.gold);
  doc.setLineWidth(0.8);
  doc.line(MARGIN.left, H - 28, W - MARGIN.right, H - 28);
  doc.setTextColor(...PDF_THEME.muted);
  doc.setFont("helvetica", "normal").setFontSize(8);
  doc.text(`Period: ${opts.monthLabel}  ·  Generated ${fmtStamp(opts.generatedAt)}`, MARGIN.left, H - 14);
  doc.text(`Page ${opts.page} of ${opts.pages}`, W - MARGIN.right, H - 14, { align: "right" });
}

function lastY(doc: jsPDF): number {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return ((doc as any).lastAutoTable?.finalY as number | undefined) ?? MARGIN.top;
}

function renderModel(
  doc: jsPDF,
  model: TeamAttendanceModel,
  opts: { company: string; generatedAt: Date; logo: string | null },
) {
  const chromeBase = {
    company: opts.company,
    monthLabel: model.monthLabel,
    generatedAt: opts.generatedAt,
    logo: opts.logo,
    page: 1,
    pages: 1,
  };

  let y = MARGIN.top;
  const o = model.overview;

  doc.setFillColor(...PDF_THEME.forestSoft);
  doc.roundedRect(MARGIN.left, y, doc.internal.pageSize.getWidth() - MARGIN.left - MARGIN.right, 22, 3, 3, "F");
  doc.setFillColor(...PDF_THEME.gold);
  doc.rect(MARGIN.left, y, 4, 22, "F");
  doc.setTextColor(...PDF_THEME.forest);
  doc.setFont("helvetica", "bold").setFontSize(11.5);
  doc.text("Team monthly attendance", MARGIN.left + 14, y + 15);
  y += 34;

  const kpiW = (doc.internal.pageSize.getWidth() - MARGIN.left - MARGIN.right - 21) / 4;
  const kpis = [
    { label: "Employees", value: String(o.rosterCount) },
    { label: "Present days", value: String(o.totalPresentDays) },
    { label: "Leave days", value: String(o.totalLeaveDays) },
    { label: "Absent days", value: String(o.totalAbsentDays), warn: o.totalAbsentDays > 0 },
  ];
  kpis.forEach((kpi, i) => {
    const x = MARGIN.left + i * (kpiW + 7);
    doc.setFillColor(...PDF_THEME.zebra);
    doc.setDrawColor(...PDF_THEME.line);
    doc.roundedRect(x, y, kpiW, 34, 3, 3, "FD");
    doc.setTextColor(...PDF_THEME.muted);
    doc.setFont("helvetica", "normal").setFontSize(7.5);
    doc.text(kpi.label, x + 8, y + 12);
    doc.setTextColor(...(kpi.warn ? PDF_THEME.warn : PDF_THEME.charcoal));
    doc.setFont("helvetica", "bold").setFontSize(12.5);
    doc.text(kpi.value, x + 8, y + 27);
  });
  y += 48;

  doc.setFont("helvetica", "normal").setFontSize(8.5);
  doc.setTextColor(...PDF_THEME.muted);
  doc.text(
    `All employees · ${o.employeesWithRecords} with records this month · Leave shows reason + day · Absent shows day`,
    MARGIN.left,
    y,
  );
  y += 14;

  const body = model.rows.map((row) => [
    String(row.index),
    row.name,
    row.deptName,
    teamPresentCell(row),
    teamLeaveCell(row),
    teamAbsentCell(row),
  ]);

  autoTable(
    doc,
    withAdminPdfTableDefaults({
      startY: y,
      head: [["#", "Employee", "Dept", "Present", "Leave (reason + day)", "Absent (day)"]],
      body: body.length
        ? body
        : [["—", "No employees on roster.", "—", "—", "—", "—"]],
      theme: "grid",
      margin: { left: MARGIN.left, right: MARGIN.right, top: MARGIN.top, bottom: MARGIN.bottom + 10 },
      styles: {
        fontSize: FONT,
        cellPadding: { top: 4, bottom: 5, left: 4, right: 4 },
        overflow: "linebreak",
        valign: "top",
        lineColor: PDF_THEME.line,
        lineWidth: 0.4,
        textColor: PDF_THEME.charcoal,
        minCellHeight: 18,
      },
      headStyles: {
        fillColor: PDF_THEME.forest,
        textColor: PDF_THEME.white,
        fontStyle: "bold",
        fontSize: FONT,
        valign: "middle",
      },
      alternateRowStyles: { fillColor: PDF_THEME.zebra },
      columnStyles: {
        0: { cellWidth: 28, halign: "center" },
        1: { cellWidth: 110 },
        2: { cellWidth: 78 },
        3: { cellWidth: 168 },
        4: { cellWidth: 190 },
        5: { cellWidth: 120 },
      },
      didParseCell: (data) => {
        if (data.section !== "body") return;
        if (data.column.index === 5 && asText(data.cell.raw) !== "—") {
          data.cell.styles.textColor = PDF_THEME.warn;
          data.cell.styles.fontStyle = "bold";
        }
      },
    }),
  );

  y = lastY(doc) + 12;
  doc.setFont("helvetica", "italic").setFontSize(9);
  doc.setTextColor(...PDF_THEME.muted);
  doc.text(
    "End of report — figures follow live selected-month attendance. Layout only; no invented signatures.",
    MARGIN.left,
    y,
  );

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    drawChrome(doc, { ...chromeBase, page: p, pages });
  }
}

export function buildTeamAttendancePdfDoc(
  data: Data,
  opts: Omit<TeamAttendancePdfOptions, "returnBytes"> & { logo?: string | null },
): { doc: jsPDF; model: TeamAttendanceModel } {
  const generatedAt = opts.generatedAt ?? new Date();
  const model = buildTeamAttendanceModel(data, opts.month);
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  renderModel(doc, model, {
    company: opts.company,
    generatedAt,
    logo: opts.logo ?? null,
  });
  return { doc, model };
}

export function teamAttendancePdfFilename(month: string) {
  return `Shaheen-Team-Attendance-${asText(month).slice(0, 7)}.pdf`;
}

export async function downloadTeamAttendancePdf(
  data: Data,
  opts: TeamAttendancePdfOptions,
): Promise<Uint8Array | void> {
  const logo = opts.logoDataUrl !== undefined ? opts.logoDataUrl : await loadLogoDataUrl();
  const { doc, model } = buildTeamAttendancePdfDoc(data, { ...opts, logo });
  const filename = teamAttendancePdfFilename(opts.month);
  if (opts.returnBytes) {
    const ab = doc.output("arraybuffer");
    void model;
    return new Uint8Array(ab);
  }
  doc.save(filename);
  void model;
}
