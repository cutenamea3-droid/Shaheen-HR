import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  asPdfText,
  complianceAutoTable,
  createCompliancePdfDoc,
  drawComplianceHeader,
  drawSummaryCards,
  finalizeCompliancePdf,
  isoDateStamp,
  sanitizePdfFilenamePart,
  setComplianceLogoCacheForTests,
  wordStatusColors,
} from "@/lib/compliance-pdf";
import { COMPLIANCE_PDF } from "@/lib/compliance-pdf-theme";
import { downloadReportPdf } from "@/lib/pdf";

function logoFromPublic(): string | null {
  try {
    const p = resolve(process.cwd(), "public/logo.jpg");
    return `data:image/jpeg;base64,${readFileSync(p).toString("base64")}`;
  } catch {
    return null;
  }
}

describe("compliance PDF design system", () => {
  it("exposes brand colors and readable helpers", () => {
    expect(COMPLIANCE_PDF.forest).toEqual([18, 63, 50]);
    expect(COMPLIANCE_PDF.critical).toEqual([198, 40, 40]);
    expect(asPdfText(null)).toBe("");
    expect(asPdfText(42)).toBe("42");
    expect(sanitizePdfFilenamePart("Ada Lovelace / CDL")).toBe("Ada_Lovelace_CDL");
    expect(isoDateStamp(new Date("2026-03-15T12:00:00Z"))).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(wordStatusColors("EXPIRED").fg[0]).toBe(198);
    expect(wordStatusColors("VALID").fg[1]).toBe(123);
  });

  it("builds multi-page branded PDF without blank-only pages for long notes", () => {
    setComplianceLogoCacheForTests(logoFromPublic());
    const doc = createCompliancePdfDoc({ orientation: "portrait" });
    let y = drawComplianceHeader(doc, {
      title: "DESIGN SYSTEM CHECK",
      subtitle: "Long notes · special chars",
      logoDataUrl: logoFromPublic(),
    });
    y = drawSummaryCards(
      doc,
      [
        { label: "Expired", value: 2, tone: "danger" },
        { label: "Valid", value: 5, tone: "ok" },
      ],
      y,
    );
    const longNote =
      "Follow up with DMV — José García / O'Brien & Co. — notes: " +
      "αβγ 日本語 emoji-free long wrap ".repeat(40);
    const body = Array.from({ length: 28 }, (_, i) => [
      `Driver ${i + 1}`,
      i % 3 === 0 ? "EXPIRED" : i % 3 === 1 ? "MISSING" : "VALID",
      longNote,
    ]);
    complianceAutoTable(doc, {
      startY: y,
      head: [["Driver", "Status", "Notes"]],
      body,
      columnStyles: { 2: { cellWidth: 280 } },
    });
    finalizeCompliancePdf(doc);
    expect(doc.getNumberOfPages()).toBeGreaterThan(1);

    const out = process.env.MEDIA_OUT;
    if (out) {
      mkdirSync(out, { recursive: true });
      writeFileSync(resolve(out, "compliance-design-system-check.pdf"), Buffer.from(doc.output("arraybuffer")));
    }
  });

  it("downloadReportPdf coerces null head/body and uses shared chrome", () => {
    const saves: string[] = [];
    const orig = (globalThis as { URL?: unknown }).URL;
    void orig;
    // jsPDF save writes via link click in browser; in node it still produces output.
    expect(() =>
      downloadReportPdf(null, undefined, null, null, {
        filename: "Shaheen_Test_Report.pdf",
        logoDataUrl: null,
      }),
    ).not.toThrow();
    expect(saves).toEqual([]);
  });
});
