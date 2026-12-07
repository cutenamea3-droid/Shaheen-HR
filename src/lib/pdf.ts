/**
 * Fleet / section Compliance PDF downloads — shared premium design system.
 */
import {
  asPdfText,
  complianceAutoTable,
  createCompliancePdfDoc,
  drawComplianceHeader,
  finalizeCompliancePdf,
  isoDateStamp,
  sanitizePdfFilenamePart,
  setComplianceLogoCacheForTests,
} from "./compliance-pdf";

export { setComplianceLogoCacheForTests };

/**
 * Landscape US Letter report with branded header, bordered wrapping table,
 * repeated headers, page X of Y, and confidentiality footer.
 */
export function downloadReportPdf(
  title: unknown,
  subtitle: unknown,
  head: unknown,
  body: unknown,
  opts?: { filename?: string; logoDataUrl?: string | null },
) {
  const safeTitle = asPdfText(title) || "Report";
  const safeSubtitle = asPdfText(subtitle);
  const safeHead = Array.isArray(head)
    ? head.map((h) => asPdfText(h))
    : [];
  const safeBody = Array.isArray(body)
    ? body.map((row) =>
        Array.isArray(row) ? row.map((c) => asPdfText(c)) : [],
      )
    : [];

  const doc = createCompliancePdfDoc({ orientation: "landscape" });
  const startY = drawComplianceHeader(doc, {
    title: safeTitle,
    subtitle: safeSubtitle,
    logoDataUrl: opts?.logoDataUrl ?? null,
  });

  complianceAutoTable(doc, {
    startY,
    head: [safeHead.length ? safeHead : ["Driver", "Details"]],
    body: safeBody.length
      ? safeBody
      : [[safeHead[0] ? "No records match this filter." : "No records", ...safeHead.slice(1).map(() => "")]],
    columnStyles: {
      0: { fontStyle: "bold", cellWidth: 150 },
    },
  });

  finalizeCompliancePdf(doc, {
    leftNote: `${safeTitle}${safeSubtitle ? ` · ${safeSubtitle}` : ""}`,
  });

  const fname =
    opts?.filename ??
    `Shaheen_${sanitizePdfFilenamePart(safeTitle)}_${sanitizePdfFilenamePart(safeSubtitle || "Report")}_${isoDateStamp()}.pdf`;
  doc.save(fname);
  return doc;
}
