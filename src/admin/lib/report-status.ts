/**
 * Reusable report status typography — Good / Average / Poor (+ notes).
 * Used by UI tables, PDF, Excel/HTML exports, and print. Does not change ratings/calcs.
 */

import type { Rating } from "./types";

/** Canonical light-background colors (owner brief). */
export const REPORT_STATUS = {
  good: { hex: "#166534", rgb: [22, 101, 52] as [number, number, number], label: "Good" },
  average: { hex: "#956500", rgb: [149, 101, 0] as [number, number, number], label: "Average" },
  poor: { hex: "#B91C1C", rgb: [185, 28, 28] as [number, number, number], label: "Poor" },
  /** Regular-weight note red — distinct from bold Poor. */
  note: { hex: "#B91C1C", rgb: [185, 28, 28] as [number, number, number], label: "Note" },
} as const;

export type ReportStatusKind = keyof typeof REPORT_STATUS;

/**
 * Cell / UI tone for reports.
 * - good | average | poor → bold status colors
 * - note → regular-weight red (notes / violations)
 * - Legacy aliases green/blue/red kept for call sites; resolved via normalizeReportTone.
 */
export type ReportTone = ReportStatusKind | "green" | "blue" | "red";

/** Map HR rating → status tone (Excellent uses Good styling; Needs → Poor). */
export function ratingToReportStatus(r: Rating | "" | null | undefined): ReportStatusKind | undefined {
  if (!r) return undefined;
  if (r === "excellent" || r === "good") return "good";
  if (r === "average") return "average";
  if (r === "needs" || r === "poor") return "poor";
  return undefined;
}

/** @deprecated Prefer ratingToReportStatus — kept for Performance / reports imports. */
export function ratingTone(r: Rating | ""): ReportTone | undefined {
  return ratingToReportStatus(r);
}

export function normalizeReportTone(tone: ReportTone | undefined | null): ReportStatusKind | undefined {
  if (!tone) return undefined;
  if (tone === "green" || tone === "blue") return "good";
  if (tone === "red") return "note"; // legacy red = note/warn (regular), not bold Poor
  return tone;
}

export function reportStatusClass(tone: ReportTone | undefined | null): string {
  const kind = normalizeReportTone(tone);
  if (!kind) return "";
  return `report-status report-status--${kind}`;
}

export function reportStatusInlineStyle(tone: ReportTone | undefined | null): {
  color: string;
  fontWeight: number | string;
} | undefined {
  const kind = normalizeReportTone(tone);
  if (!kind) return undefined;
  const bold = kind !== "note";
  return {
    color: REPORT_STATUS[kind].hex,
    fontWeight: bold ? 700 : 400,
  };
}

export function reportStatusPdfStyles(tone: ReportTone | undefined | null): {
  textColor: [number, number, number];
  fontStyle: "bold" | "normal";
} | undefined {
  const kind = normalizeReportTone(tone);
  if (!kind) return undefined;
  return {
    textColor: REPORT_STATUS[kind].rgb,
    fontStyle: kind === "note" ? "normal" : "bold",
  };
}

/** Parse rating label text for PDF/Excel cell coloring. */
export function toneFromStatusLabel(text: unknown): ReportTone | undefined {
  const s = text == null ? "" : typeof text === "string" ? text : String(text);
  const t = s.trim().toLowerCase();
  if (!t) return undefined;
  if (t === "excellent" || t === "good") return "good";
  if (t === "average") return "average";
  if (t === "poor" || t === "needs improvement" || t === "needs impr. / poor" || t.includes("needs")) return "poor";
  return undefined;
}
