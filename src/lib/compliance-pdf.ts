/**
 * Reusable premium PDF helpers for ALL Driver Compliance exports.
 * jsPDF + jspdf-autotable · US Letter · selectable text · wrap + atomic rows.
 */
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import type { UserOptions, Styles, CellHookData } from "jspdf-autotable";
import { fmtDate, today } from "./alerts";
import {
  COMPLIANCE_PDF,
  COMPLIANCE_PDF_FONT,
  COMPLIANCE_PDF_GOLD_RULE_H,
  COMPLIANCE_PDF_HEADER_H,
  COMPLIANCE_PDF_MARGIN,
  type Rgb,
} from "./compliance-pdf-theme";

export {
  COMPLIANCE_PDF,
  COMPLIANCE_PDF_FONT,
  COMPLIANCE_PDF_MARGIN,
} from "./compliance-pdf-theme";
export type { Rgb } from "./compliance-pdf-theme";

/** Word badges used on dossiers / issues reports. */
export type ComplianceWordStatus =
  | "EXPIRED"
  | "MISSING"
  | "INVALID"
  | "EXPIRING SOON"
  | "APPLIED"
  | "APPLIED+EXPIRED"
  | "PENDING"
  | "VALID"
  | "UNABLE TO VERIFY"
  | "N/A";

let logoCache: string | null | undefined;

export async function loadComplianceLogo(fetcher: typeof fetch = fetch): Promise<string | null> {
  if (logoCache !== undefined) return logoCache;
  try {
    const b = await (await fetcher("/logo.jpg")).blob();
    logoCache = await new Promise<string>((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result as string);
      r.onerror = () => rej(r.error);
      r.readAsDataURL(b);
    });
  } catch {
    logoCache = null;
  }
  return logoCache;
}

/** Test helper — inject logo bytes without fetch. */
export function setComplianceLogoCacheForTests(v: string | null | undefined) {
  logoCache = v;
}

export function asPdfText(v: unknown): string {
  if (v == null) return "";
  return typeof v === "string" ? v : String(v);
}

/** Safe filename segment (spaces → underscore; strip unsafe chars). */
export function sanitizePdfFilenamePart(raw: unknown): string {
  const s = asPdfText(raw)
    .trim()
    .replace(/\s+/g, "_")
    .replace(/[^a-zA-Z0-9._-]+/g, "")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "");
  return s || "Driver";
}

export function isoDateStamp(d = new Date()): string {
  const y = d.getFullYear();
  const m = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function stampGenerated(d = new Date()): string {
  return d.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export type CompliancePdfOrientation = "portrait" | "landscape";

export function createCompliancePdfDoc(opts?: {
  orientation?: CompliancePdfOrientation;
}): jsPDF {
  return new jsPDF({
    orientation: opts?.orientation ?? "portrait",
    unit: "pt",
    format: "letter",
  });
}

export type ComplianceHeaderOpts = {
  title: string;
  subtitle?: string;
  generatedAt?: Date | string;
  logoDataUrl?: string | null;
  metaRight?: string;
};

/** Forest header bar + gold rule + optional logo. Returns Y below chrome. */
export function drawComplianceHeader(doc: jsPDF, opts: ComplianceHeaderOpts): number {
  const W = doc.internal.pageSize.getWidth();
  const h = COMPLIANCE_PDF_HEADER_H;
  doc.setFillColor(...COMPLIANCE_PDF.forest);
  doc.rect(0, 0, W, h, "F");
  doc.setFillColor(...COMPLIANCE_PDF.gold);
  doc.rect(0, h, W, COMPLIANCE_PDF_GOLD_RULE_H, "F");

  const logo = opts.logoDataUrl ?? null;
  if (logo) {
    try {
      doc.addImage(logo, "JPEG", 18, 8, 34, 40);
    } catch {
      /* logo optional */
    }
  }
  const textX = logo ? 60 : COMPLIANCE_PDF_MARGIN.left;
  doc.setTextColor(...COMPLIANCE_PDF.white);
  doc.setFont("helvetica", "bold").setFontSize(COMPLIANCE_PDF_FONT.title);
  const company = COMPLIANCE_PDF.company.toUpperCase();
  doc.text(company, textX, 22);
  doc.setFont("helvetica", "bold").setFontSize(COMPLIANCE_PDF_FONT.subtitle + 0.5);
  doc.text(asPdfText(opts.title), textX, 38);
  doc.setFont("helvetica", "normal").setFontSize(COMPLIANCE_PDF_FONT.small);
  const gen =
    typeof opts.generatedAt === "string"
      ? opts.generatedAt
      : stampGenerated(opts.generatedAt ?? new Date());
  const subBits = [asPdfText(opts.subtitle).trim(), `Generated ${gen}`].filter(Boolean);
  doc.text(subBits.join(" · "), textX, 52);

  if (opts.metaRight) {
    doc.setFont("helvetica", "normal").setFontSize(COMPLIANCE_PDF_FONT.small);
    doc.text(asPdfText(opts.metaRight), W - COMPLIANCE_PDF_MARGIN.right, 52, { align: "right" });
  }

  return h + COMPLIANCE_PDF_GOLD_RULE_H + 14;
}

export function drawComplianceSectionHead(doc: jsPDF, title: string, y: number): number {
  const W = doc.internal.pageSize.getWidth();
  doc.setFont("helvetica", "bold").setFontSize(COMPLIANCE_PDF_FONT.section);
  doc.setTextColor(...COMPLIANCE_PDF.forest);
  doc.text(asPdfText(title).toUpperCase(), COMPLIANCE_PDF_MARGIN.left, y);
  const tw = doc.getTextWidth(asPdfText(title).toUpperCase());
  doc.setDrawColor(...COMPLIANCE_PDF.orange);
  doc.setLineWidth(1.4);
  doc.line(COMPLIANCE_PDF_MARGIN.left, y + 4, COMPLIANCE_PDF_MARGIN.left + Math.max(48, tw), y + 4);
  doc.setDrawColor(...COMPLIANCE_PDF.line);
  doc.setLineWidth(0.4);
  doc.line(
    COMPLIANCE_PDF_MARGIN.left + Math.max(48, tw) + 6,
    y + 4,
    W - COMPLIANCE_PDF_MARGIN.right,
    y + 4,
  );
  return y + 16;
}

export type SummaryCard = {
  label: string;
  value: string | number;
  tone?: "neutral" | "ok" | "warn" | "danger" | "info";
};

/** Compact summary cards in a row (wraps if needed). Returns Y after cards. */
export function drawSummaryCards(
  doc: jsPDF,
  cards: SummaryCard[],
  startY: number,
  opts?: { cols?: number },
): number {
  const list = Array.isArray(cards) ? cards : [];
  if (!list.length) return startY;
  const W = doc.internal.pageSize.getWidth();
  const cols = Math.min(opts?.cols ?? Math.min(4, list.length), list.length);
  const gap = 8;
  const inner = W - COMPLIANCE_PDF_MARGIN.left - COMPLIANCE_PDF_MARGIN.right;
  const cardW = (inner - gap * (cols - 1)) / cols;
  const cardH = 42;
  let x = COMPLIANCE_PDF_MARGIN.left;
  let y = startY;
  let col = 0;

  for (const c of list) {
    if (col >= cols) {
      col = 0;
      x = COMPLIANCE_PDF_MARGIN.left;
      y += cardH + gap;
    }
    const tone = c.tone ?? "neutral";
    const fill =
      tone === "danger"
        ? COMPLIANCE_PDF.criticalSoft
        : tone === "warn"
          ? COMPLIANCE_PDF.amberSoft
          : tone === "ok"
            ? COMPLIANCE_PDF.okSoft
            : tone === "info"
              ? COMPLIANCE_PDF.pendingSoft
              : COMPLIANCE_PDF.offWhite;
    const accent =
      tone === "danger"
        ? COMPLIANCE_PDF.critical
        : tone === "warn"
          ? COMPLIANCE_PDF.amber
          : tone === "ok"
            ? COMPLIANCE_PDF.emerald
            : tone === "info"
              ? COMPLIANCE_PDF.pending
              : COMPLIANCE_PDF.forest;

    doc.setFillColor(...fill);
    doc.setDrawColor(...COMPLIANCE_PDF.line);
    doc.setLineWidth(0.6);
    doc.roundedRect(x, y, cardW, cardH, 4, 4, "FD");
    doc.setFillColor(...accent);
    doc.rect(x, y, 4, cardH, "F");

    doc.setFont("helvetica", "normal").setFontSize(COMPLIANCE_PDF_FONT.small);
    doc.setTextColor(...COMPLIANCE_PDF.muted);
    doc.text(asPdfText(c.label), x + 12, y + 14);
    doc.setFont("helvetica", "bold").setFontSize(14);
    doc.setTextColor(...COMPLIANCE_PDF.charcoal);
    doc.text(asPdfText(c.value), x + 12, y + 32);

    x += cardW + gap;
    col++;
  }
  return y + cardH + 14;
}

export function wordStatusColors(status: ComplianceWordStatus): {
  fg: Rgb;
  bg: Rgb;
} {
  switch (status) {
    case "EXPIRED":
    case "INVALID":
      return { fg: COMPLIANCE_PDF.critical, bg: COMPLIANCE_PDF.criticalSoft };
    case "MISSING":
      return { fg: COMPLIANCE_PDF.critical, bg: COMPLIANCE_PDF.criticalSoft };
    case "EXPIRING SOON":
    case "APPLIED+EXPIRED":
      return { fg: COMPLIANCE_PDF.amber, bg: COMPLIANCE_PDF.amberSoft };
    case "APPLIED":
    case "PENDING":
      return { fg: COMPLIANCE_PDF.pending, bg: COMPLIANCE_PDF.pendingSoft };
    case "VALID":
      return { fg: COMPLIANCE_PDF.ok, bg: COMPLIANCE_PDF.okSoft };
    case "UNABLE TO VERIFY":
      return { fg: COMPLIANCE_PDF.amber, bg: COMPLIANCE_PDF.amberSoft };
    case "N/A":
    default:
      return { fg: COMPLIANCE_PDF.muted, bg: COMPLIANCE_PDF.offWhite };
  }
}

/** Paint a compact status badge at (x,y). Returns width used. */
export function drawWordStatusBadge(
  doc: jsPDF,
  status: ComplianceWordStatus | string,
  x: number,
  y: number,
): number {
  const label = asPdfText(status).toUpperCase() || "N/A";
  const known = label as ComplianceWordStatus;
  const colors = wordStatusColors(
    (
      [
        "EXPIRED",
        "MISSING",
        "INVALID",
        "EXPIRING SOON",
        "APPLIED",
        "APPLIED+EXPIRED",
        "PENDING",
        "VALID",
        "UNABLE TO VERIFY",
        "N/A",
      ] as ComplianceWordStatus[]
    ).includes(known)
      ? known
      : "N/A",
  );
  doc.setFont("helvetica", "bold").setFontSize(COMPLIANCE_PDF_FONT.badge);
  const padX = 5;
  const tw = doc.getTextWidth(label);
  const bw = tw + padX * 2;
  const bh = 14;
  doc.setFillColor(...colors.bg);
  doc.setDrawColor(...colors.fg);
  doc.setLineWidth(0.5);
  doc.roundedRect(x, y - 10, bw, bh, 2, 2, "FD");
  doc.setTextColor(...colors.fg);
  doc.text(label, x + padX, y);
  return bw;
}

export const COMPLIANCE_PDF_WRAP_STYLES: Partial<Styles> = {
  overflow: "linebreak",
  valign: "top",
  fontSize: COMPLIANCE_PDF_FONT.body,
  cellPadding: { top: 5, right: 5, bottom: 6, left: 5 },
  textColor: COMPLIANCE_PDF.charcoal,
  lineColor: COMPLIANCE_PDF.line,
  lineWidth: 0.45,
};

export function withCompliancePdfTableDefaults(opts: UserOptions): UserOptions {
  const merged: UserOptions = {
    showHead: "everyPage",
    rowPageBreak: "avoid",
    ...opts,
    styles: {
      ...COMPLIANCE_PDF_WRAP_STYLES,
      ...(opts.styles ?? {}),
      overflow: "linebreak",
    },
    headStyles: {
      fillColor: COMPLIANCE_PDF.forest,
      textColor: COMPLIANCE_PDF.white,
      fontStyle: "bold",
      fontSize: COMPLIANCE_PDF_FONT.small,
      ...(opts.headStyles ?? {}),
    },
    alternateRowStyles: {
      fillColor: COMPLIANCE_PDF.zebra,
      ...(opts.alternateRowStyles ?? {}),
    },
    margin:
      typeof opts.margin === "number"
        ? opts.margin
        : {
            left: COMPLIANCE_PDF_MARGIN.left,
            right: COMPLIANCE_PDF_MARGIN.right,
            bottom: COMPLIANCE_PDF_MARGIN.bottom,
            ...(opts.margin && typeof opts.margin === "object" ? opts.margin : {}),
          },
  };
  merged.showHead = opts.showHead ?? "everyPage";
  merged.rowPageBreak = opts.rowPageBreak ?? "avoid";
  return merged;
}

export function complianceAutoTable(doc: jsPDF, opts: UserOptions) {
  autoTable(doc, withCompliancePdfTableDefaults(opts));
}

/** Page X of Y + confidentiality footer on every page. */
export function finalizeCompliancePdf(
  doc: jsPDF,
  opts?: { confidentiality?: string; leftNote?: string },
) {
  const pages = doc.getNumberOfPages();
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const conf = opts?.confidentiality ?? COMPLIANCE_PDF.confidentiality;
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setDrawColor(...COMPLIANCE_PDF.gold);
    doc.setLineWidth(1);
    doc.line(COMPLIANCE_PDF_MARGIN.left, H - 36, W - COMPLIANCE_PDF_MARGIN.right, H - 36);
    doc.setFont("helvetica", "normal").setFontSize(COMPLIANCE_PDF_FONT.footer);
    doc.setTextColor(...COMPLIANCE_PDF.muted);
    const left = asPdfText(opts?.leftNote) || COMPLIANCE_PDF.company;
    doc.text(left, COMPLIANCE_PDF_MARGIN.left, H - 22);
    doc.text(`Page ${i} of ${pages}`, W - COMPLIANCE_PDF_MARGIN.right, H - 22, { align: "right" });
    doc.setFontSize(7.5);
    const lines = doc.splitTextToSize(conf, W - COMPLIANCE_PDF_MARGIN.left - COMPLIANCE_PDF_MARGIN.right);
    doc.text(lines[0] ?? conf, COMPLIANCE_PDF_MARGIN.left, H - 12);
  }
}

export function ensureSpace(doc: jsPDF, y: number, need: number): number {
  const H = doc.internal.pageSize.getHeight();
  if (y + need > H - COMPLIANCE_PDF_MARGIN.bottom) {
    doc.addPage();
    return COMPLIANCE_PDF_MARGIN.top;
  }
  return y;
}

/** Paint wrapped paragraph; returns new Y. */
export function drawWrappedParagraph(
  doc: jsPDF,
  text: string,
  y: number,
  opts?: { fontSize?: number; color?: Rgb; bold?: boolean; maxWidth?: number },
): number {
  const W = doc.internal.pageSize.getWidth();
  const maxW =
    opts?.maxWidth ?? W - COMPLIANCE_PDF_MARGIN.left - COMPLIANCE_PDF_MARGIN.right;
  doc.setFont("helvetica", opts?.bold ? "bold" : "normal");
  doc.setFontSize(opts?.fontSize ?? COMPLIANCE_PDF_FONT.body);
  doc.setTextColor(...(opts?.color ?? COMPLIANCE_PDF.charcoal));
  const lines = doc.splitTextToSize(asPdfText(text) || " ", maxW) as string[];
  let yy = y;
  for (const line of lines) {
    yy = ensureSpace(doc, yy, 14);
    doc.text(line, COMPLIANCE_PDF_MARGIN.left, yy);
    yy += (opts?.fontSize ?? COMPLIANCE_PDF_FONT.body) * 1.35;
  }
  return yy + 4;
}

/** Autotable didDrawCell helper: status badge in a Status column. */
export function paintStatusCellBadge(hook: CellHookData, statusText: string) {
  if (hook.section !== "body") return;
  const doc = hook.doc;
  const { fg, bg } = wordStatusColors(
    (asPdfText(statusText).toUpperCase() || "N/A") as ComplianceWordStatus,
  );
  const label = asPdfText(statusText).toUpperCase() || "N/A";
  doc.setFont("helvetica", "bold").setFontSize(COMPLIANCE_PDF_FONT.badge);
  const padX = 4;
  const tw = doc.getTextWidth(label);
  const bw = Math.min(hook.cell.width - 6, tw + padX * 2);
  const bh = 13;
  const x = hook.cell.x + 3;
  const y = hook.cell.y + 4;
  doc.setFillColor(...bg);
  doc.setDrawColor(...fg);
  doc.setLineWidth(0.4);
  doc.roundedRect(x, y, bw, bh, 2, 2, "FD");
  doc.setTextColor(...fg);
  doc.text(label, x + padX, y + 9.5);
}

/** Default generated-date subtitle used by simple table reports. */
export function defaultGeneratedSubtitle(): string {
  return `Generated ${fmtDate(today())}`;
}
