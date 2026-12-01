/**
 * Shared Admin PDF table helpers — never truncate; wrap + expand row height;
 * repeat headers on every page; keep employee/body rows atomic (no mid-row splits).
 *
 * Borders: never overpaint cell fills after autotable strokes the grid — that
 * breaks Rating/Issue and Remarks borders when a row expands. Prefer styles for
 * fillColor; if a custom fill is unavoidable, call strokeAdminPdfCellBorder after.
 */
import type { jsPDF } from "jspdf";
import type { UserOptions, Styles, CellHookData } from "jspdf-autotable";

/** Baseline styles for every Admin autoTable — linebreak expands row height. */
export const ADMIN_PDF_WRAP_STYLES: Partial<Styles> = {
  overflow: "linebreak",
  valign: "top",
};

/**
 * Pagination defaults: repeated headers + unsplittable body rows.
 * `avoid` moves a whole row to the next page instead of orphaning cell lines
 * (e.g. "Booking" alone under a repeated header).
 */
export const ADMIN_PDF_TABLE_PAGING: Pick<UserOptions, "showHead" | "rowPageBreak"> = {
  showHead: "everyPage",
  rowPageBreak: "avoid",
};

/** Extra bottom room so wrapped descenders never touch the cell border. */
export const ADMIN_PDF_CELL_SAFETY_PT = 5;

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
  /** Extra height beyond measured lines (descenders / gap before border). */
  safety?: number;
};

/**
 * Measure wrapped line count and required cell height for full text (no ellipsis).
 * Preserves intentional newlines via jsPDF splitTextToSize.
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
    const factor =
      opts.lineHeightFactor ??
      (typeof doc.getLineHeightFactor === "function" ? doc.getLineHeightFactor() : 1.15);
    const lineH = opts.fontSize * factor;
    const padY = opts.padY ?? 0;
    const safety = opts.safety ?? 0;
    const height = Math.max(opts.minHeight ?? 0, lineCount * lineH + padY + safety);
    return { lines, lineCount, height };
  } finally {
    doc.setFont(prev.font, prev.style);
    doc.setFontSize(prev.size);
  }
}

/**
 * Merge shared wrap/paging defaults under report-specific autoTable options.
 * Callers keep theme colors; this only enforces wrap + atomic-row pagination.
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
  // Prefer caller override; otherwise keep rows atomic across Admin PDFs.
  merged.rowPageBreak = opts.rowPageBreak ?? "avoid";
  return merged;
}

export type AtomicRowPageChunk = {
  /** Inclusive start index into the body row array. */
  start: number;
  /** Exclusive end index. */
  end: number;
};

export type PaginateAtomicRowsOpts = {
  /** Measured height of each body row (pt), same order as the table body. */
  rowHeights: number[];
  /** Available content height on page 1 after chrome / startY / footer margin. */
  firstPageCapacity: number;
  /** Available content height on continuation pages (header + footer reserved). */
  nextPageCapacity: number;
  /** Table head row height reserved on every page that shows the head. */
  headHeight?: number;
};

/**
 * Pre-paginate body rows so each page gets only whole rows that fit.
 * Never splits a row across pages; a single row taller than a page still gets
 * its own page (autotable may then be forced to clip/split that extreme case).
 */
export function paginateAtomicRows(opts: PaginateAtomicRowsOpts): AtomicRowPageChunk[] {
  const heights = opts.rowHeights ?? [];
  if (!heights.length) return [{ start: 0, end: 0 }];

  const head = Math.max(0, opts.headHeight ?? 0);
  const firstCap = Math.max(1, opts.firstPageCapacity - head);
  const nextCap = Math.max(1, opts.nextPageCapacity - head);

  const chunks: AtomicRowPageChunk[] = [];
  let start = 0;
  let used = 0;
  let capacity = firstCap;

  for (let i = 0; i < heights.length; i++) {
    const h = Math.max(0, heights[i] ?? 0);
    // First row on a page always goes here (even if taller than capacity).
    if (used > 0 && used + h > capacity) {
      chunks.push({ start, end: i });
      start = i;
      used = 0;
      capacity = nextCap;
    }
    used += h;
  }
  chunks.push({ start, end: heights.length });
  return chunks;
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

/**
 * Raise minCellHeight without shrinking an existing floor.
 * Autotable then expands the whole row to max(cell heights).
 */
export function raiseMinCellHeight(hook: CellHookData, height: number) {
  const next = Math.max(0, height);
  hook.cell.styles.minCellHeight = Math.max(hook.cell.styles.minCellHeight ?? 0, next);
}

/**
 * Apply one shared min height to every body cell in the current row.
 * Call after measuring the tallest content so Rating/Issue, remarks, and punches
 * all share the same final row dims (aligned H/V borders).
 */
export function applySharedRowMinHeight(hook: CellHookData, rowMinHeight: number) {
  if (hook.section !== "body") return;
  const h = Math.max(0, rowMinHeight);
  for (const cell of Object.values(hook.row.cells)) {
    if (!cell) continue;
    cell.styles.minCellHeight = Math.max(cell.styles.minCellHeight ?? 0, h);
    // Keep live height in sync when hooks run after initial measure.
    if (typeof cell.height === "number" && cell.height < h) {
      cell.height = h;
    }
  }
}

/**
 * Redraw the cell grid stroke from final x/y/width/height.
 * Use after any custom fill that would otherwise cover autotable borders.
 */
export function strokeAdminPdfCellBorder(
  doc: jsPDF,
  hook: CellHookData,
  opts?: { lineColor?: [number, number, number]; lineWidth?: number },
) {
  const lineColor = opts?.lineColor ?? (hook.cell.styles.lineColor as [number, number, number] | undefined);
  const lineWidth =
    typeof opts?.lineWidth === "number"
      ? opts.lineWidth
      : typeof hook.cell.styles.lineWidth === "number"
        ? hook.cell.styles.lineWidth
        : 0.55;
  if (!(lineWidth > 0)) return;
  const prev = {
    draw: doc.getDrawColor(),
    width: doc.getLineWidth(),
  };
  try {
    if (Array.isArray(lineColor) && lineColor.length >= 3) {
      doc.setDrawColor(lineColor[0]!, lineColor[1]!, lineColor[2]!);
    }
    doc.setLineWidth(lineWidth);
    doc.rect(hook.cell.x, hook.cell.y, hook.cell.width, hook.cell.height, "S");
  } finally {
    doc.setLineWidth(prev.width);
  }
}
