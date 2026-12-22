import { jsPDF } from "jspdf";
import autoTable, { type CellDef } from "jspdf-autotable";
import { PDF_THEME, loadLogoDataUrl } from "./monthly-pdf";
import { withAdminPdfTableDefaults } from "./pdf-table";
import { reportStatusPdfStyles } from "./report-status";
import {
  monthLabel,
  monthlyAttendance,
  monthlyOvertime,
  monthlyPerformance,
  type Cell,
  type Data,
} from "./reports";

const MARGIN = 32;
const FIRST_TITLE = 72;
const TABLE_TOP = 101;
const BOTTOM = 48;
const ENTRIES_PER_DETAIL_ROW = 16;

const REPORTS = {
  attendance: {
    title: "Monthly Attendance Report",
    summary: "Attendance summary",
    detail: "Date-by-date attendance details",
    columns: [26, 117, 82, 50, 52, 46, 49, 48, 57, 43, 43, 50, 48, 54],
    heads: [
      "#",
      "Employee",
      "Department",
      "Worked days",
      "Hours",
      "Grace late",
      "Late after grace",
      "Over break",
      "Missed punches",
      "Half days",
      "Paid leave",
      "Unpaid leave",
      "Absent",
      "Sat target missed",
    ],
    details: [5, 6, 7, 8, 9, 13],
    notes: [150, 100, 262, 262],
  },
  performance: {
    title: "Monthly Performance Report",
    summary: "Ratings and violation summary",
    detail: "Date-by-date ratings and violations",
    columns: [36, 220, 84, 72, 82, 136, 110],
    heads: [
      "#",
      "Employee",
      "Excellent",
      "Good",
      "Average",
      "Needs improvement / Poor",
      "Violation days",
    ],
    details: [5, 6],
    notes: [156, 95, 110, 415],
  },
  overtime: {
    title: "Overtime & Additional Days",
    summary: "Overtime and additional days summary",
    detail: "Date-by-date overtime and additional days",
    columns: [38, 204, 120, 102, 101, 99, 110],
    heads: [
      "#",
      "Employee",
      "Shift type",
      "Overtime days",
      "Overtime hours",
      "Additional days",
      "Additional day hours",
    ],
    details: [3, 5],
    notes: [],
  },
} satisfies Record<
  string,
  {
    title: string;
    summary: string;
    detail: string;
    columns: number[];
    heads: string[];
    details: number[];
    notes: number[];
  }
>;

export type StandaloneMonthlyKind = keyof typeof REPORTS;

type Options = {
  kind: StandaloneMonthlyKind;
  month: string;
  company: string;
  logo?: string | null;
  generatedAt?: Date;
};

function drawSectionTitle(doc: jsPDF, y: number, title: string) {
  doc.setFillColor(...PDF_THEME.forestSoft);
  doc.roundedRect(MARGIN, y, doc.internal.pageSize.getWidth() - 2 * MARGIN, 22, 3, 3, "F");
  doc.setFillColor(...PDF_THEME.gold);
  doc.rect(MARGIN, y, 4, 22, "F");
  doc
    .setFont("helvetica", "bold")
    .setFontSize(11.5)
    .setTextColor(...PDF_THEME.forest);
  doc.text(title, MARGIN + 13, y + 15);
}

function drawTable(
  doc: jsPDF,
  y: number,
  title: string,
  head: (string | CellDef)[],
  rows: Cell[][],
  weights: number[],
  numericFrom?: number,
) {
  const height = doc.internal.pageSize.getHeight();
  if (y + 76 > height - BOTTOM) {
    doc.addPage();
    y = FIRST_TITLE;
  }

  const width = doc.internal.pageSize.getWidth() - 2 * MARGIN;
  const weight = weights.reduce((sum, value) => sum + value, 0);
  const body = rows.map((row) =>
    row.map((cell) => ({ content: cell.t, styles: reportStatusPdfStyles(cell.c) ?? {} })),
  );
  autoTable(
    doc,
    withAdminPdfTableDefaults({
      startY: y + 29,
      margin: { left: MARGIN, right: MARGIN, top: TABLE_TOP, bottom: BOTTOM },
      head: [head],
      body: body.length
        ? body
        : [[{ content: "No entries for this period.", colSpan: weights.length, styles: {} }]],
      theme: "grid",
      styles: {
        fontSize: 10.5,
        cellPadding: { top: 4.5, bottom: 4.5, left: 6, right: 6 },
        lineWidth: 0.5,
        lineColor: PDF_THEME.line,
        textColor: PDF_THEME.charcoal,
      },
      headStyles: {
        fontSize: 10,
        fillColor: PDF_THEME.forest,
        textColor: PDF_THEME.white,
        lineColor: PDF_THEME.forest,
        fontStyle: "bold",
      },
      alternateRowStyles: { fillColor: PDF_THEME.zebra },
      columnStyles: Object.fromEntries(
        weights.map((value, index) => [
          index,
          {
            cellWidth: (width * value) / weight,
            halign:
              numericFrom != null && (index === 0 || index >= numericFrom) ? "center" : "left",
          },
        ]),
      ),
      willDrawPage: ({ cursor }) => {
        if (cursor) drawSectionTitle(doc, cursor.y - 29, title);
      },
    }),
  );
  return (doc as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 16;
}

function drawChrome(doc: jsPDF, opts: Options) {
  const { title } = REPORTS[opts.kind];
  const period = monthLabel(opts.month);
  const w = doc.internal.pageSize.getWidth();
  const h = doc.internal.pageSize.getHeight();
  const pages = doc.getNumberOfPages();
  const generated = (opts.generatedAt ?? new Date()).toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    doc.setFillColor(...PDF_THEME.forest).rect(0, 0, w, 55, "F");
    doc.setFillColor(...PDF_THEME.gold).rect(0, 55, w, 3, "F");
    let titleX = MARGIN;
    if (opts.logo) {
      try {
        doc.addImage(opts.logo, "JPEG", 20, 6, 34, 41);
        titleX = 62;
      } catch {
        // Keep the report usable if the logo cannot be decoded.
      }
    }

    doc
      .setTextColor(...PDF_THEME.white)
      .setFont("helvetica", "bold")
      .setFontSize(14);
    doc.text(opts.company?.trim() || "Shaheen Transport LLC", titleX, 23);
    doc.setFont("helvetica", "normal").setFontSize(11);
    doc.text(`${title} - ${period}`, titleX, 42);
    doc.setFontSize(9);
    doc.text("Prepared by HR Department", w - MARGIN, 24, { align: "right" });

    doc.setDrawColor(...PDF_THEME.gold).setLineWidth(0.8);
    doc.line(MARGIN, h - 31, w - MARGIN, h - 31);
    doc.setTextColor(...PDF_THEME.muted).setFontSize(9);
    doc.text(`${period}  |  Generated ${generated}`, MARGIN, h - 17);
    doc.text(`Page ${page} of ${pages}`, w - MARGIN, h - 17, { align: "right" });
  }
}

export function buildStandaloneMonthlyPdf(data: Data, opts: Options): jsPDF {
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4", compress: true });
  const report = REPORTS[opts.kind];
  const noteOptions = { fullNoteNames: true };
  const [summary, notes] =
    opts.kind === "attendance"
      ? monthlyAttendance(data, opts.month, noteOptions)
      : opts.kind === "performance"
        ? monthlyPerformance(data, opts.month, noteOptions)
        : monthlyOvertime(data, opts.month);
  if (!summary) return doc;

  // The legacy data tables store each count followed by its dated entries.
  // Move those entries into a wider table without changing the calculation or CSV/Excel exports.
  const splitDetails = opts.kind !== "performance";
  const details: Cell[][] = [];
  const counts = summary.rows.map((row) =>
    row.map((cell, index) => {
      if (!report.details.includes(index)) return cell;
      const [count = "0", ...lines] = cell.t.split("\n");
      for (let start = 0; start < lines.length; start += ENTRIES_PER_DETAIL_ROW) {
        const entries = lines.slice(start, start + ENTRIES_PER_DETAIL_ROW);
        const middle = splitDetails ? Math.ceil(entries.length / 2) : entries.length;
        details.push([
          row[0]!,
          row[1]!,
          { t: report.heads[index]! },
          { ...cell, t: entries.slice(0, middle).join("\n") },
          ...(splitDetails ? [{ ...cell, t: entries.slice(middle).join("\n") }] : []),
        ]);
      }
      return { ...cell, t: count };
    }),
  );

  let y = drawTable(
    doc,
    FIRST_TITLE,
    report.summary,
    report.heads,
    counts,
    report.columns,
    opts.kind === "performance" ? 2 : 3,
  );
  y = drawTable(
    doc,
    y,
    report.detail,
    ["#", "Employee", "Category", { content: "Dates and details", colSpan: splitDetails ? 2 : 1 }],
    details,
    splitDetails ? [34, 156, 145, 220, 220] : [34, 156, 155, 431],
  );
  if (notes) drawTable(doc, y, notes.title, notes.head, notes.rows, report.notes);
  drawChrome(doc, opts);
  return doc;
}

export async function downloadStandaloneMonthlyPdf(data: Data, opts: Omit<Options, "logo">) {
  const logo = await loadLogoDataUrl();
  buildStandaloneMonthlyPdf(data, { ...opts, logo }).save(`monthly-${opts.kind}-${opts.month}.pdf`);
}
