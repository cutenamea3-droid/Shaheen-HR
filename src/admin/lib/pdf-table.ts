/**
 * Shared Admin PDF table helpers — never truncate; wrap + expand row height;
 * repeat headers on every page. Design/colors stay with each report caller.
 */
import type { jsPDF } from "jspdf";
import type { UserOptions, Styles, CellHookData } from "jspdf-autotable";

/** Baseline styles for every Admin autoTable — linebreak expands row height. */
export const ADMIN_PDF_WRAP_STYLES: Partial<Styles> = {
  overflow: "linebreak",
  valign: "top",
};

/** Pagination defaults: repeated headers + allow tall rows to split across pages. */
export const ADMIN_PDF_TABLE_PAGING: Pick<UserOptions, "showHead" | "rowPageBreak"> = {
  showHead: "everyPage",
  rowPageBreak: "auto",
};

export type MeasureWrapOpts = {
  font?: string;
  fontStyle?: "normal" | "bold" | "italic" | "bolditalic";
  fontSize: number;
  /** Available text width inside the cell (after horizontal padding). */
  maxWidth: number;
  /** Vertical padding (top + bottom). */
  padY?: number;
  /** Line-height multiplier; jsPDF default ~1.15. */
  lineHeightFactor?: number;
  /** Floor height when content is empty. */
  minHeight?: number;
};

/**
 * Measure wrapped line count and required cell height for full text (no ellipsis).
 */
export function measureWrappedText(
  doc: jsPDF,
  text: string,
  opts: MeasureWrapOpts,
): { lines: string[]; lineCount: number; height: number } {
  const prev = {
    font: doc.getFont().fontName,
    style: doc.getFont().fontStyle,
    size: doc.getFontSize(),
  };
  try {
    doc.setFont(opts.font ?? "helvetica", opts.fontStyle ?? "normal");
    doc.setFontSize(opts.fontSize);
    const raw = text == null ? "" : String(text);
    const width = Math.max(1, opts.maxWidth);
    const lines = (doc.splitTextToSize(raw || " ", width) as string[]) ?? [""];
    const lineCount = Math.max(1, lines.length);
    const factor = opts.lineHeightFactor ?? (typeof doc.getLineHeightFactor === "function" ? doc.getLineHeightFactor() : 1.15);
    const lineH = opts.fontSize * factor;
    const padY = opts.padY ?? 0;
    const height = Math.max(opts.minHeight ?? 0, lineCount * lineH + padY);
    return { lines, lineCount, height };
  } finally {
    doc.setFont(prev.font, prev.style);
    doc.setFontSize(prev.size);
  }
}

/**
 * Merge shared wrap/paging defaults under report-specific autoTable options.
 * Callers keep theme colors; this only enforces wrap + pagination behavior.
 */
export function withAdminPdfTableDefaults(opts: UserOptions): UserOptions {
  const merged: UserOptions = {
    ...ADMIN_PDF_TABLE_PAGING,
    ...opts,
    styles: {
      ...ADMIN_PDF_WRAP_STYLES,
      ...(opts.styles ?? {}),
      // Force wrap even if a caller accidentally passes ellipsize/hidden.
      overflow: "linebreak",
    },
  };
  merged.showHead = opts.showHead ?? "everyPage";
  merged.rowPageBreak = opts.rowPageBreak ?? "auto";
  return merged;
}

/**
 * Suppress default text paint AFTER row height is measured from placeholder content.
 * Must run in willDrawCell (not didParseCell) — clearing text in didParseCell
 * collapses height to minCellHeight and clips wrapped content.
 */
export function clearCellTextAfterMeasure(hook: CellHookData) {
  hook.cell.text = [];
}

/** Top-of-cell text origin for custom painting (matches autotable top valign). */
export function cellTextTopY(hook: CellHookData, fontSize: number): number {
  const padTop = hook.cell.padding("top");
  return hook.cell.y + padTop + fontSize * 0.85;
}
