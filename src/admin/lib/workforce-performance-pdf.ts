/**
 * Monthly Workforce Performance PDF — 3-page landscape A4 scorecard.
 * Branding/layout only; figures from buildWorkforcePerformanceModel (live calcDay).
 */
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { loadLogoDataUrl, setLogoCacheForTests } from "./monthly-pdf";
import { withAdminPdfTableDefaults } from "./pdf-table";
import type { Data } from "./reports";
import {
  buildWorkforcePerformanceModel,
  fmtWorkforceExtra,
  fmtWorkforceHours,
  fmtWorkforceOt,
  type WorkforceEmpRow,
  type WorkforcePerformanceModel,
  type WorkforceModelOptions,
} from "./workforce-performance-model";

export { setLogoCacheForTests };

/** Scorecard theme — forest header, navy tables, rating colors (reference PDF). */
export const WF_THEME = {
  forest: [7, 83, 56] as [number, number, number],
  forestDeep: [8, 61, 51] as [number, number, number],
  forestSoft: [215, 232, 221] as [number, number, number],
  navy: [22, 52, 85] as [number, number, number],
  navyText: [19, 40, 59] as [number, number, number],
  muted: [50, 72, 92] as [number, number, number],
  mutedZero: [82, 96, 108] as [number, number, number],
  gold: [227, 163, 35] as [number, number, number],
  orange: [183, 106, 0] as [number, number, number],
  orangeBar: [210, 108, 18] as [number, number, number],
  good: [8, 118, 70] as [number, number, number],
  otGreen: [7, 83, 56] as [number, number, number],
  poor: [185, 43, 44] as [number, number, number],
  yellowHead: [227, 163, 35] as [number, number, number],
  yellowText: [22, 52, 85] as [number, number, number],
  zebra: [240, 242, 244] as [number, number, number],
  line: [200, 210, 205] as [number, number, number],
  white: [255, 255, 255] as [number, number, number],
  cardBg: [255, 255, 255] as [number, number, number],
};

const MARGIN = { left: 28, right: 28, top: 88, bottom: 36 };
const FLAG_ORANGE_AT = 16;

export type WorkforcePdfOptions = {
  company: string;
  month: string;
  generatedAt?: Date;
  logoDataUrl?: string | null;
  excludeEmployeeIds?: string[];
  /** provisional | ready | needs_review — stamped in footer / empty page. */
  reportStatus?: "provisional" | "ready" | "needs_review";
  returnBytes?: boolean;
  /** When true, skip browser download (store / tests). */
  silent?: boolean;
};

const asText = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : String(v));

function fmtStamp(d: Date) {
  return d.toLocaleString("en-US", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function lastY(doc: jsPDF): number {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return ((doc as any).lastAutoTable?.finalY as number | undefined) ?? MARGIN.top;
}

function drawHeader(
  doc: jsPDF,
  opts: {
    company: string;
    monthLabel: string;
    periodLabel: string;
    logo: string | null;
    page: number;
    pages: number;
  },
) {
  const W = doc.internal.pageSize.getWidth();
  doc.setFillColor(...WF_THEME.forest);
  doc.rect(0, 0, W, 72, "F");
  doc.setFillColor(...WF_THEME.gold);
  doc.rect(0, 72, W, 2.5, "F");

  if (opts.logo) {
    try {
      doc.addImage(opts.logo, "JPEG", 22, 10, 42, 50);
    } catch {
      /* optional */
    }
  }
  const textX = opts.logo ? 74 : 28;
  doc.setTextColor(...WF_THEME.forestSoft);
  doc.setFont("helvetica", "bold").setFontSize(11);
  doc.text((opts.company || "SHAHEEN TRANSPORT LLC").toUpperCase(), textX, 26);
  doc.setTextColor(...WF_THEME.white);
  doc.setFont("helvetica", "bold").setFontSize(18);
  doc.text("MONTHLY WORKFORCE PERFORMANCE", textX, 46);
  doc.setFont("helvetica", "normal").setFontSize(9);
  doc.setTextColor(...WF_THEME.forestSoft);
  doc.text(`${opts.monthLabel.toUpperCase()}  |  Prepared by HR Department`, textX, 60);

  doc.setFont("helvetica", "bold").setFontSize(7.5);
  doc.setTextColor(...WF_THEME.forestSoft);
  doc.text("REPORTING PERIOD", W - 28, 28, { align: "right" });
  doc.setTextColor(...WF_THEME.white);
  doc.setFontSize(10);
  doc.text(opts.periodLabel, W - 28, 44, { align: "right" });
  doc.setFont("helvetica", "normal").setFontSize(9);
  doc.setTextColor(...WF_THEME.forestSoft);
  doc.text(`${opts.page} / ${opts.pages}`, W - 28, 60, { align: "right" });
}

function drawFooter(
  doc: jsPDF,
  opts: {
    company: string;
    source: string;
    page: number;
    pages: number;
  },
) {
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  doc.setDrawColor(...WF_THEME.line);
  doc.setLineWidth(0.5);
  doc.line(MARGIN.left, H - 22, W - MARGIN.right, H - 22);
  doc.setTextColor(...WF_THEME.muted);
  doc.setFont("helvetica", "normal").setFontSize(7.5);
  doc.text(opts.source, MARGIN.left, H - 10);
  doc.setFont("helvetica", "bold");
  doc.text(`${(opts.company || "SHAHEEN TRANSPORT LLC").toUpperCase()}  |  ${opts.page} / ${opts.pages}`, W - MARGIN.right, H - 10, {
    align: "right",
  });
}

function kpiCard(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  top: [number, number, number],
  label: string,
  value: string,
  sub: string,
  valueColor: [number, number, number] = WF_THEME.forestDeep,
) {
  doc.setFillColor(...WF_THEME.cardBg);
  doc.setDrawColor(...WF_THEME.line);
  doc.roundedRect(x, y, w, h, 3, 3, "FD");
  doc.setFillColor(...top);
  doc.rect(x, y, w, 3.5, "F");
  doc.setTextColor(...WF_THEME.muted);
  doc.setFont("helvetica", "bold").setFontSize(7);
  doc.text(label.toUpperCase(), x + 8, y + 16);
  doc.setTextColor(...valueColor);
  doc.setFont("helvetica", "bold").setFontSize(value.length > 10 ? 14 : 16);
  doc.text(value, x + 8, y + 36);
  doc.setTextColor(...WF_THEME.muted);
  doc.setFont("helvetica", "normal").setFontSize(7);
  doc.text(sub, x + 8, y + 50);
}

function sectionHead(doc: jsPDF, y: number, title: string) {
  doc.setTextColor(...WF_THEME.forestDeep);
  doc.setFont("helvetica", "bold").setFontSize(11);
  doc.text(title.toUpperCase(), MARGIN.left, y);
  return y + 14;
}

type Cell = string | { content: string; styles?: Record<string, unknown> };

function poorCell(n: number): Cell {
  if (n <= 0) return { content: "0", styles: { textColor: WF_THEME.mutedZero, fontStyle: "normal", halign: "center" } };
  return {
    content: String(n),
    styles: {
      textColor: WF_THEME.white,
      fillColor: WF_THEME.poor,
      fontStyle: "bold",
      halign: "center",
    },
  };
}

function goodCell(n: number): Cell {
  return {
    content: String(n),
    styles: { textColor: WF_THEME.good, fontStyle: "bold", halign: "center" },
  };
}

function flagCell(n: number): Cell {
  const hot = n >= FLAG_ORANGE_AT;
  return {
    content: String(n),
    styles: {
      textColor: hot ? WF_THEME.orange : WF_THEME.navyText,
      fontStyle: hot ? "bold" : "normal",
      halign: "center",
    },
  };
}

function otCell(min: number): Cell {
  const t = fmtWorkforceOt(min);
  if (min <= 0) return { content: t, styles: { halign: "center", textColor: WF_THEME.navyText } };
  return { content: t, styles: { halign: "center", textColor: WF_THEME.otGreen, fontStyle: "normal" } };
}

function extraCell(min: number): Cell {
  const t = fmtWorkforceExtra(min);
  if (min <= 0) return { content: t, styles: { halign: "center", textColor: WF_THEME.navyText } };
  return { content: t, styles: { halign: "center", textColor: WF_THEME.otGreen } };
}

function sourceLine(model: WorkforcePerformanceModel, generatedAt: Date, status?: string) {
  const excl =
    model.excluded.length > 0
      ? ` | Excludes ${model.excluded.map((e) => `${e.name} (${e.workingDays} days / ${fmtWorkforceHours(e.hoursMin)} h)`).join("; ")}`
      : "";
  const st = status === "provisional" ? " | PROVISIONAL" : status === "needs_review" ? " | NEEDS REVIEW" : "";
  return `SOURCE  ${model.monthLabel} live attendance & performance${excl}${st} | ${fmtStamp(generatedAt)}`;
}

function renderEmptyPage(
  doc: jsPDF,
  model: WorkforcePerformanceModel,
  opts: { company: string; logo: string | null; generatedAt: Date; reportStatus?: string },
) {
  drawHeader(doc, {
    company: opts.company,
    monthLabel: model.monthLabel,
    periodLabel: model.periodLabel,
    logo: opts.logo,
    page: 1,
    pages: 1,
  });
  doc.setTextColor(...WF_THEME.navyText);
  doc.setFont("helvetica", "bold").setFontSize(14);
  doc.text("No report data for this month", MARGIN.left, 140);
  doc.setFont("helvetica", "normal").setFontSize(10);
  doc.setTextColor(...WF_THEME.muted);
  const lines = doc.splitTextToSize(model.emptyMessage, doc.internal.pageSize.getWidth() - MARGIN.left - MARGIN.right);
  doc.text(lines, MARGIN.left, 165);
  drawFooter(doc, {
    company: opts.company,
    source: sourceLine(model, opts.generatedAt, opts.reportStatus),
    page: 1,
    pages: 1,
  });
}

function renderPage1(
  doc: jsPDF,
  model: WorkforcePerformanceModel,
  opts: { company: string; logo: string | null; generatedAt: Date; reportStatus?: string },
) {
  const W = doc.internal.pageSize.getWidth();
  const t = model.totals;
  drawHeader(doc, {
    company: opts.company,
    monthLabel: model.monthLabel,
    periodLabel: model.periodLabel,
    logo: opts.logo,
    page: 1,
    pages: 3,
  });

  const gap = 8;
  const cardW = (W - MARGIN.left - MARGIN.right - gap * 4) / 5;
  const cardH = 58;
  const y0 = MARGIN.top;
  kpiCard(doc, MARGIN.left, y0, cardW, cardH, WF_THEME.good, "Employees reviewed", String(t.staff), `${t.workingDays} recorded workdays`);
  kpiCard(doc, MARGIN.left + (cardW + gap), y0, cardW, cardH, WF_THEME.navy, "Hours recorded", fmtWorkforceHours(t.hoursMin), "Employee-level total");
  kpiCard(
    doc,
    MARGIN.left + (cardW + gap) * 2,
    y0,
    cardW,
    cardH,
    WF_THEME.good,
    "Good-rated days",
    `${t.goodPct}%`,
    `${t.goodDays} of ${t.ratedDays} rated days`,
  );
  kpiCard(
    doc,
    MARGIN.left + (cardW + gap) * 3,
    y0,
    cardW,
    cardH,
    WF_THEME.orangeBar,
    "OT + additional time",
    `${fmtWorkforceHours(t.otPlusExtraMin)} h`,
    `${fmtWorkforceOt(t.otMin)} OT  +  ${fmtWorkforceExtra(t.extraMin)} extra`,
  );
  kpiCard(
    doc,
    MARGIN.left + (cardW + gap) * 4,
    y0,
    cardW,
    cardH,
    WF_THEME.poor,
    "Staff with poor days",
    `${t.staffWithPoorDays} employees`,
    `${t.poorDays} poor-rated days`,
    WF_THEME.poor,
  );

  let y = y0 + cardH + 18;
  y = sectionHead(doc, y, "Department performance overview");

  const deptBody: Cell[][] = model.departments.map((d) => [
    { content: d.label, styles: { fontStyle: "bold", textColor: WF_THEME.navyText } },
    { content: String(d.staff), styles: { halign: "center" } },
    { content: fmtWorkforceHours(d.hoursMin), styles: { halign: "center" } },
    goodCell(d.goodDays),
    { content: String(d.avgDays), styles: { halign: "center" } },
    poorCell(d.poorDays),
    flagCell(d.flagDays),
    otCell(d.otMin),
    extraCell(d.extraMin),
  ]);
  deptBody.push([
    { content: "ALL INCLUDED", styles: { fontStyle: "bold", textColor: WF_THEME.white, fillColor: WF_THEME.navy } },
    { content: String(t.staff), styles: { fontStyle: "bold", textColor: WF_THEME.white, fillColor: WF_THEME.navy, halign: "center" } },
    { content: fmtWorkforceHours(t.hoursMin), styles: { fontStyle: "bold", textColor: WF_THEME.white, fillColor: WF_THEME.navy, halign: "center" } },
    { content: String(t.goodDays), styles: { fontStyle: "bold", textColor: WF_THEME.white, fillColor: WF_THEME.navy, halign: "center" } },
    { content: String(t.avgDays), styles: { fontStyle: "bold", textColor: WF_THEME.white, fillColor: WF_THEME.navy, halign: "center" } },
    { content: String(t.poorDays), styles: { fontStyle: "bold", textColor: WF_THEME.white, fillColor: WF_THEME.navy, halign: "center" } },
    { content: String(t.flagDays), styles: { fontStyle: "bold", textColor: WF_THEME.white, fillColor: WF_THEME.navy, halign: "center" } },
    { content: fmtWorkforceOt(t.otMin), styles: { fontStyle: "bold", textColor: WF_THEME.white, fillColor: WF_THEME.navy, halign: "center" } },
    { content: fmtWorkforceExtra(t.extraMin), styles: { fontStyle: "bold", textColor: WF_THEME.white, fillColor: WF_THEME.navy, halign: "center" } },
  ]);

  autoTable(
    doc,
    withAdminPdfTableDefaults({
      startY: y,
      head: [["DEPARTMENT", "STAFF", "HOURS", "GOOD DAYS", "AVG DAYS", "POOR DAYS", "FLAG DAYS", "OT HRS", "EXTRA HRS"]],
      body: deptBody,
      theme: "grid",
      margin: { left: MARGIN.left, right: MARGIN.right },
      styles: {
        fontSize: 8.5,
        cellPadding: 3.5,
        lineColor: WF_THEME.line,
        lineWidth: 0.4,
        textColor: WF_THEME.navyText,
        valign: "top",
        overflow: "linebreak",
      },
      headStyles: {
        fillColor: WF_THEME.navy,
        textColor: WF_THEME.white,
        fontStyle: "bold",
        fontSize: 7.5,
        halign: "center",
      },
      alternateRowStyles: { fillColor: WF_THEME.zebra },
      didParseCell: (hook) => {
        if (hook.section !== "body") return;
        const raw = hook.cell.raw;
        if (raw && typeof raw === "object" && "styles" in (raw as object)) {
          Object.assign(hook.cell.styles, (raw as { styles?: object }).styles ?? {});
        }
      },
    }),
  );

  y = lastY(doc) + 16;
  y = sectionHead(doc, y, "Performance rating mix");

  // Stacked bar
  const barX = MARGIN.left;
  const barY = y;
  const barW = (W - MARGIN.left - MARGIN.right) * 0.48;
  const barH = 18;
  const rated = Math.max(t.ratedDays, 1);
  const wGood = (t.goodDays / rated) * barW;
  const wAvg = (t.avgDays / rated) * barW;
  const wPoor = Math.max(barW - wGood - wAvg, 0);
  doc.setFillColor(...WF_THEME.good);
  doc.rect(barX, barY, wGood, barH, "F");
  doc.setFillColor(...WF_THEME.orangeBar);
  doc.rect(barX + wGood, barY, wAvg, barH, "F");
  doc.setFillColor(...WF_THEME.poor);
  doc.rect(barX + wGood + wAvg, barY, wPoor, barH, "F");

  let ly = barY + barH + 14;
  const legends: [string, string, [number, number, number]][] = [
    ["GOOD DAYS", `${t.goodDays}  /  ${t.goodPct}%`, WF_THEME.good],
    ["AVERAGE", `${t.avgDays}  /  ${t.avgPct}%`, WF_THEME.orangeBar],
    ["POOR DAYS", `${t.poorDays}  /  ${t.poorPct}%`, WF_THEME.poor],
  ];
  for (const [lab, val, col] of legends) {
    doc.setFillColor(...col);
    doc.rect(barX, ly - 6, 8, 8, "F");
    doc.setTextColor(...WF_THEME.muted);
    doc.setFont("helvetica", "bold").setFontSize(7.5);
    doc.text(lab, barX + 12, ly);
    doc.setTextColor(...WF_THEME.forestDeep);
    doc.setFont("helvetica", "normal").setFontSize(9);
    doc.text(val, barX + 90, ly);
    ly += 14;
  }
  doc.setTextColor(...WF_THEME.navyText);
  doc.setFont("helvetica", "bold").setFontSize(8);
  const note = model.groupPoorNotes[0] ?? "";
  if (note) {
    const wrapped = doc.splitTextToSize(note, barW);
    doc.text(wrapped, barX, ly + 4);
    ly += wrapped.length * 10 + 4;
  }
  doc.setFont("helvetica", "normal").setFontSize(7.5);
  doc.setTextColor(...WF_THEME.muted);
  doc.text("Poor Days count days rated Poor, NOT poor employees.", barX, ly + 8);

  // Exception counts (right)
  const exX = MARGIN.left + barW + 24;
  doc.setTextColor(...WF_THEME.forestDeep);
  doc.setFont("helvetica", "bold").setFontSize(11);
  doc.text("ATTENDANCE EXCEPTION COUNTS", exX, y - 14);
  const exRows: [string, number, [number, number, number]][] = [
    ["Over-break", t.overBreakCount, WF_THEME.orangeBar],
    ["Missing punches", t.missPunchCount, WF_THEME.poor],
    ["Late after grace", t.lateCount, WF_THEME.orange],
  ];
  let ey = y;
  const maxEx = Math.max(...exRows.map((r) => r[1]), 1);
  const exBarMax = W - MARGIN.right - exX - 70;
  for (const [lab, n, col] of exRows) {
    doc.setTextColor(...WF_THEME.navyText);
    doc.setFont("helvetica", "normal").setFontSize(8.5);
    doc.text(lab, exX, ey + 8);
    doc.setFillColor(...col);
    doc.roundedRect(exX + 90, ey, Math.max(4, (n / maxEx) * exBarMax), 12, 2, 2, "F");
    doc.setFont("helvetica", "bold").setFontSize(10);
    doc.setTextColor(...WF_THEME.forestDeep);
    doc.text(String(n), W - MARGIN.right, ey + 9, { align: "right" });
    ey += 22;
  }
  doc.setFont("helvetica", "normal").setFontSize(7.5);
  doc.setTextColor(...WF_THEME.muted);
  doc.text("Exception counts are events, not disciplinary conclusions.", exX, ey + 6);

  drawFooter(doc, {
    company: opts.company,
    source: sourceLine(model, opts.generatedAt, opts.reportStatus),
    page: 1,
    pages: 3,
  });
}

function ledgerRow(e: WorkforceEmpRow): Cell[] {
  return [
    { content: e.name, styles: { fontStyle: "bold", textColor: WF_THEME.navyText } },
    { content: e.deptName, styles: { textColor: WF_THEME.muted, fontSize: 8 } },
    { content: String(e.workingDays), styles: { halign: "center" } },
    { content: fmtWorkforceHours(e.hoursMin), styles: { halign: "center" } },
    goodCell(e.goodDays),
    { content: String(e.avgDays), styles: { halign: "center", textColor: e.avgDays ? WF_THEME.navyText : WF_THEME.mutedZero } },
    poorCell(e.poorDays),
    flagCell(e.flagDays),
    { content: String(e.lateCount), styles: { halign: "center" } },
    { content: String(e.overBreakCount), styles: { halign: "center" } },
    { content: String(e.missPunchCount), styles: { halign: "center" } },
    otCell(e.otMin),
    extraCell(e.extraMin),
  ];
}

function renderPage2(
  doc: jsPDF,
  model: WorkforcePerformanceModel,
  opts: { company: string; logo: string | null; generatedAt: Date; reportStatus?: string },
) {
  const t = model.totals;
  drawHeader(doc, {
    company: opts.company,
    monthLabel: model.monthLabel,
    periodLabel: model.periodLabel,
    logo: opts.logo,
    page: 2,
    pages: 3,
  });
  let y = MARGIN.top;
  y = sectionHead(doc, y, "Employee attendance & performance ledger");
  doc.setFont("helvetica", "normal").setFontSize(8);
  doc.setTextColor(...WF_THEME.muted);
  doc.text(
    `${t.staff} named employees  |  Individual attendance figures and rated-day totals from live ${model.monthLabel} data`,
    MARGIN.left,
    y,
  );
  y += 10;

  const body = model.included.map(ledgerRow);
  body.push([
    { content: "TOTAL", styles: { fontStyle: "bold", textColor: WF_THEME.white, fillColor: WF_THEME.navy } },
    { content: `${t.staff} people`, styles: { textColor: WF_THEME.white, fillColor: WF_THEME.navy } },
    { content: String(t.workingDays), styles: { fontStyle: "bold", textColor: WF_THEME.white, fillColor: WF_THEME.navy, halign: "center" } },
    { content: fmtWorkforceHours(t.hoursMin), styles: { fontStyle: "bold", textColor: WF_THEME.white, fillColor: WF_THEME.navy, halign: "center" } },
    { content: String(t.goodDays), styles: { fontStyle: "bold", textColor: WF_THEME.white, fillColor: WF_THEME.navy, halign: "center" } },
    { content: String(t.avgDays), styles: { fontStyle: "bold", textColor: WF_THEME.white, fillColor: WF_THEME.navy, halign: "center" } },
    { content: String(t.poorDays), styles: { fontStyle: "bold", textColor: WF_THEME.white, fillColor: WF_THEME.navy, halign: "center" } },
    { content: String(t.flagDays), styles: { fontStyle: "bold", textColor: WF_THEME.white, fillColor: WF_THEME.navy, halign: "center" } },
    { content: String(t.lateCount), styles: { fontStyle: "bold", textColor: WF_THEME.white, fillColor: WF_THEME.navy, halign: "center" } },
    { content: String(t.overBreakCount), styles: { fontStyle: "bold", textColor: WF_THEME.white, fillColor: WF_THEME.navy, halign: "center" } },
    { content: String(t.missPunchCount), styles: { fontStyle: "bold", textColor: WF_THEME.white, fillColor: WF_THEME.navy, halign: "center" } },
    { content: fmtWorkforceOt(t.otMin), styles: { fontStyle: "bold", textColor: WF_THEME.white, fillColor: WF_THEME.navy, halign: "center" } },
    { content: fmtWorkforceExtra(t.extraMin), styles: { fontStyle: "bold", textColor: WF_THEME.white, fillColor: WF_THEME.navy, halign: "center" } },
  ]);

  autoTable(
    doc,
    withAdminPdfTableDefaults({
      startY: y,
      head: [
        [
          { content: "EMPLOYEE & DEPARTMENT", colSpan: 2, styles: { halign: "center" } },
          { content: "WORK", colSpan: 2, styles: { halign: "center" } },
          { content: "RATED DAYS & FLAGS", colSpan: 4, styles: { halign: "center" } },
          { content: "CONTROL EXCEPTIONS", colSpan: 3, styles: { halign: "center" } },
          { content: "EXTRA WORK (H)", colSpan: 2, styles: { halign: "center" } },
        ],
        ["EMPLOYEE", "DEPARTMENT", "DAYS", "HOURS", "GOOD", "AVG", "POOR", "FLAG DAYS", "LATE", "BREAK", "PUNCH", "OT", "EXTRA"],
      ],
      body,
      theme: "grid",
      margin: { left: MARGIN.left, right: MARGIN.right },
      styles: {
        fontSize: 8,
        cellPadding: 2.8,
        lineColor: WF_THEME.line,
        lineWidth: 0.35,
        textColor: WF_THEME.navyText,
        valign: "top",
        overflow: "linebreak",
      },
      headStyles: {
        fillColor: WF_THEME.navy,
        textColor: WF_THEME.white,
        fontStyle: "bold",
        fontSize: 7,
        halign: "center",
      },
      alternateRowStyles: { fillColor: WF_THEME.zebra },
      didParseCell: (hook) => {
        if (hook.section !== "body") return;
        const raw = hook.cell.raw;
        if (raw && typeof raw === "object" && "styles" in (raw as object)) {
          Object.assign(hook.cell.styles, (raw as { styles?: object }).styles ?? {});
        }
      },
    }),
  );

  y = lastY(doc) + 14;
  doc.setTextColor(...WF_THEME.forestDeep);
  doc.setFont("helvetica", "bold").setFontSize(10);
  doc.text("READING THE SCORECARD", MARGIN.left, y);
  y += 12;
  doc.setFont("helvetica", "normal").setFontSize(8);
  doc.setTextColor(...WF_THEME.navyText);
  doc.text("Green numbers = Good Days   |   Red boxes = Poor Days   |   Orange numbers = higher flagged-day counts", MARGIN.left, y);
  y += 12;
  doc.setTextColor(...WF_THEME.muted);
  const callout =
    model.groupPoorNotes.map((n) => n.replace(/\.$/, "")).join(" ") ||
    "Flag Days are from live attendance violations and do not alone prove misconduct.";
  const wrapped = doc.splitTextToSize(
    `${callout} Flag Days are from live attendance violations and do not alone prove misconduct.`,
    doc.internal.pageSize.getWidth() - MARGIN.left - MARGIN.right,
  );
  doc.text(wrapped, MARGIN.left, y);

  drawFooter(doc, {
    company: opts.company,
    source: sourceLine(model, opts.generatedAt, opts.reportStatus),
    page: 2,
    pages: 3,
  });
}

function renderPage3(
  doc: jsPDF,
  model: WorkforcePerformanceModel,
  opts: { company: string; logo: string | null; generatedAt: Date; reportStatus?: string },
) {
  const W = doc.internal.pageSize.getWidth();
  const t = model.totals;
  drawHeader(doc, {
    company: opts.company,
    monthLabel: model.monthLabel,
    periodLabel: model.periodLabel,
    logo: opts.logo,
    page: 3,
    pages: 3,
  });
  let y = MARGIN.top;
  doc.setTextColor(...WF_THEME.forestDeep);
  doc.setFont("helvetica", "bold").setFontSize(13);
  doc.text("PERFORMANCE RATING REASONS", MARGIN.left, y);
  y += 12;
  doc.setFont("helvetica", "normal").setFontSize(8.5);
  doc.setTextColor(...WF_THEME.muted);
  doc.text("Exact red-day reasons and counted yellow-day issues, taken from live performance ratings and attendance facts.", MARGIN.left, y);
  y += 14;

  const mid = MARGIN.left + (W - MARGIN.left - MARGIN.right) / 2 + 4;
  const leftW = mid - MARGIN.left - 8;
  const rightW = W - MARGIN.right - mid;

  // Red header
  doc.setFillColor(...WF_THEME.poor);
  doc.roundedRect(MARGIN.left, y, leftW, 22, 2, 2, "F");
  doc.setTextColor(...WF_THEME.white);
  doc.setFont("helvetica", "bold").setFontSize(9.5);
  doc.text("RED  /  POOR-RATED DAYS", MARGIN.left + 8, y + 14);
  doc.text(`${t.poorDays} days`, MARGIN.left + leftW - 8, y + 14, { align: "right" });

  doc.setFillColor(...WF_THEME.yellowHead);
  doc.roundedRect(mid, y, rightW, 22, 2, 2, "F");
  doc.setTextColor(...WF_THEME.yellowText);
  doc.text("YELLOW  /  AVERAGE-RATED DAYS", mid + 8, y + 14);
  doc.text(`${t.avgDays} days`, mid + rightW - 8, y + 14, { align: "right" });
  y += 28;

  const poorBody: Cell[][] = model.poorDays.map((p) => [
    { content: p.employee, styles: { fontStyle: "bold" } },
    { content: p.dateLabel, styles: { textColor: WF_THEME.muted } },
    {
      content: p.reason === "—" ? "No recorded attendance fact for this rating" : p.reason,
      styles: { textColor: WF_THEME.poor, fontStyle: "bold", fontSize: 8 },
    },
  ]);
  if (!poorBody.length) {
    poorBody.push([
      { content: "None", styles: { colSpan: 3, textColor: WF_THEME.muted } as never },
      "",
      "",
    ]);
  }

  autoTable(
    doc,
    withAdminPdfTableDefaults({
      startY: y,
      head: [["EMPLOYEE", "DATE", "DOCUMENTED REASON"]],
      body: poorBody,
      theme: "grid",
      margin: { left: MARGIN.left, right: W - (MARGIN.left + leftW) },
      tableWidth: leftW,
      styles: {
        fontSize: 8,
        cellPadding: 3,
        lineColor: WF_THEME.line,
        lineWidth: 0.35,
        textColor: WF_THEME.navyText,
        valign: "top",
        overflow: "linebreak",
      },
      headStyles: { fillColor: WF_THEME.navy, textColor: WF_THEME.white, fontStyle: "bold", fontSize: 7.5 },
      alternateRowStyles: { fillColor: WF_THEME.zebra },
      didParseCell: (hook) => {
        if (hook.section !== "body") return;
        const raw = hook.cell.raw;
        if (raw && typeof raw === "object" && "styles" in (raw as object)) {
          Object.assign(hook.cell.styles, (raw as { styles?: object }).styles ?? {});
        }
      },
    }),
  );
  const leftEnd = lastY(doc);

  const avgBody: Cell[][] = model.avgIssues.map((a) => [
    { content: a.employee, styles: { fontStyle: "bold" } },
    {
      content: String(a.avgDays),
      styles: {
        textColor: WF_THEME.white,
        fillColor: WF_THEME.navy,
        fontStyle: "bold",
        halign: "center",
      },
    },
    { content: a.summary, styles: { fontSize: 7.5 } },
  ]);
  if (!avgBody.length) {
    avgBody.push([{ content: "None", styles: { textColor: WF_THEME.muted } }, "", ""]);
  }

  autoTable(
    doc,
    withAdminPdfTableDefaults({
      startY: y,
      head: [["EMPLOYEE", "AVG", "ISSUES ON AVG-RATED DAYS"]],
      body: avgBody,
      theme: "grid",
      margin: { left: mid, right: MARGIN.right },
      tableWidth: rightW,
      styles: {
        fontSize: 8,
        cellPadding: 3,
        lineColor: WF_THEME.line,
        lineWidth: 0.35,
        textColor: WF_THEME.navyText,
        valign: "top",
        overflow: "linebreak",
      },
      headStyles: { fillColor: WF_THEME.navy, textColor: WF_THEME.white, fontStyle: "bold", fontSize: 7.5 },
      alternateRowStyles: { fillColor: WF_THEME.zebra },
      columnStyles: { 1: { cellWidth: 28 } },
      didParseCell: (hook) => {
        if (hook.section !== "body") return;
        const raw = hook.cell.raw;
        if (raw && typeof raw === "object" && "styles" in (raw as object)) {
          Object.assign(hook.cell.styles, (raw as { styles?: object }).styles ?? {});
        }
      },
    }),
  );
  const rightEnd = lastY(doc);
  y = Math.max(leftEnd, rightEnd) + 12;

  // Footnotes
  doc.setDrawColor(...WF_THEME.poor);
  doc.setLineWidth(1);
  doc.roundedRect(MARGIN.left, y, leftW, 36, 2, 2, "S");
  doc.setTextColor(...WF_THEME.poor);
  doc.setFont("helvetica", "bold").setFontSize(8.5);
  doc.text("RED: POOR-RATED DAYS", MARGIN.left + 8, y + 14);
  doc.setFont("helvetica", "normal").setFontSize(7.5);
  doc.setTextColor(...WF_THEME.muted);
  doc.text("Dated issues are recorded observations, not an employee label.", MARGIN.left + 8, y + 26);

  doc.setDrawColor(...WF_THEME.yellowHead);
  doc.roundedRect(mid, y, rightW, 36, 2, 2, "S");
  doc.setTextColor(...WF_THEME.navy);
  doc.setFont("helvetica", "bold").setFontSize(8.5);
  doc.text("YELLOW: AVERAGE-RATED DAYS", mid + 8, y + 14);
  doc.setFont("helvetica", "normal").setFontSize(7.5);
  doc.setTextColor(...WF_THEME.muted);
  doc.text("Counts may overlap: one day can include multiple issues.", mid + 8, y + 26);

  y += 48;
  doc.setFont("helvetica", "normal").setFontSize(7.5);
  doc.setTextColor(...WF_THEME.muted);
  const key = doc.splitTextToSize(
    "Key: Over breaks = breaks exceeding the limit; Miss punches = incomplete time punches; Saturday short = under the Saturday hours target. Orange flag days on pages 1-2 are a separate metric and do not equal Yellow or Red rated days.",
    W - MARGIN.left - MARGIN.right,
  );
  doc.text(key, MARGIN.left, y);

  const exclNames = model.excluded.map((e) => e.name).join(", ");
  drawFooter(doc, {
    company: opts.company,
    source: `SOURCE  ${model.monthLabel} live performance facts${exclNames ? ` | Excludes ${exclNames}` : ""} | ${fmtStamp(opts.generatedAt)}`,
    page: 3,
    pages: 3,
  });
}

export function buildWorkforcePerformancePdfDoc(
  data: Data,
  opts: Omit<WorkforcePdfOptions, "returnBytes" | "silent"> & { logo?: string | null },
): { doc: jsPDF; model: WorkforcePerformanceModel } {
  const generatedAt = opts.generatedAt ?? new Date();
  const modelOpts: WorkforceModelOptions = {};
  if (opts.excludeEmployeeIds) modelOpts.excludeEmployeeIds = opts.excludeEmployeeIds;
  const model = buildWorkforcePerformanceModel(data, opts.month, modelOpts);
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  const chrome: {
    company: string;
    logo: string | null;
    generatedAt: Date;
    reportStatus?: string;
  } = {
    company: opts.company,
    logo: opts.logo ?? null,
    generatedAt,
  };
  if (opts.reportStatus) chrome.reportStatus = opts.reportStatus;

  if (model.empty) {
    renderEmptyPage(doc, model, chrome);
    return { doc, model };
  }

  renderPage1(doc, model, chrome);
  doc.addPage();
  renderPage2(doc, model, chrome);
  doc.addPage();
  renderPage3(doc, model, chrome);
  return { doc, model };
}

export async function downloadWorkforcePerformancePdf(
  data: Data,
  opts: WorkforcePdfOptions,
): Promise<{ bytes: Uint8Array; model: WorkforcePerformanceModel; filename: string }> {
  const logo = opts.logoDataUrl !== undefined ? opts.logoDataUrl : await loadLogoDataUrl();
  const { doc, model } = buildWorkforcePerformancePdfDoc(data, { ...opts, logo });
  const filename = `Shaheen-Workforce-Performance-${opts.month}.pdf`;
  const ab = doc.output("arraybuffer");
  const bytes = new Uint8Array(ab);
  if (!opts.silent && !opts.returnBytes) {
    doc.save(filename);
  }
  return { bytes, model, filename };
}

export function workforcePdfFilename(month: string) {
  return `Shaheen-Workforce-Performance-${asText(month)}.pdf`;
}

function pdfBlob(bytes: Uint8Array) {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Blob([copy], { type: "application/pdf" });
}

export function openWorkforcePdfBytes(bytes: Uint8Array, filename: string) {
  const url = URL.createObjectURL(pdfBlob(bytes));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function previewWorkforcePdfBytes(bytes: Uint8Array) {
  const url = URL.createObjectURL(pdfBlob(bytes));
  window.open(url, "_blank", "noopener,noreferrer");
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
