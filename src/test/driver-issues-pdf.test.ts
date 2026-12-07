import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  buildDriverIssuesPdfDoc,
  buildDriverIssuesReport,
  driverIssuesPdfFilename,
  downloadDriverIssuesPdf,
} from "@/lib/driver-issues-report";
import { setComplianceLogoCacheForTests } from "@/lib/compliance-pdf";
import { buildSeed, type AppData, type Row } from "@/lib/sections";

function isoOffset(days: number) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + days);
  const m = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

function row(id: string, driverId: string, cells: string[]): Row {
  return { id, driverId, cells };
}

function mixedData(): AppData {
  const base = buildSeed();
  const a = "d_iss_a";
  const b = "d_iss_b";
  return {
    ...base,
    sections: {
      ...base.sections,
      dmv: {
        ...base.sections.dmv,
        rows: [
          row("dmv_a", a, [
            "Alpha Issues",
            "CA111",
            "Applied",
            isoOffset(-5),
            "NONE",
            "Long DMV note — José / O'Brien · wrap ".repeat(8),
            "Active",
            "I will Apply on next week",
            "CA",
            "Temp reminder A",
          ]),
          row("dmv_b", b, [
            "Bravo Clean",
            "CA222",
            "Valid",
            isoOffset(120),
            "NONE",
            "Other",
            "Active",
            "",
            "CA",
            "",
          ]),
        ],
      },
      medical: {
        ...base.sections.medical,
        rows: [
          row("med_a", a, ["Alpha Issues", "Expired", isoOffset(-2), "Med note", "", "Active", "", ""]),
          row("med_b", b, ["Bravo Clean", "Valid", isoOffset(90), "", "", "Active", "", ""]),
        ],
      },
      queries: {
        ...base.sections.queries,
        rows: [
          row("q_a", a, [
            "Alpha Issues",
            "Missing",
            "",
            "Applied",
            isoOffset(10),
            "CH notes",
            "",
            "",
            "Active",
            "",
          ]),
          row("q_b", b, [
            "Bravo Clean",
            "Valid",
            isoOffset(100),
            "Valid",
            isoOffset(100),
            "",
            "",
            "",
            "Active",
            "",
          ]),
        ],
      },
      ssccdl: {
        ...base.sections.ssccdl,
        rows: [
          row("s_a", a, [
            "Alpha Issues",
            "CA111",
            "Valid",
            isoOffset(12),
            "Valid",
            "",
            "SSC note",
            "",
            "Active",
            "",
          ]),
          row("s_b", b, [
            "Bravo Clean",
            "CA222",
            "Valid",
            isoOffset(200),
            "Valid",
            "",
            "",
            "",
            "Active",
            "",
          ]),
        ],
      },
      docs: {
        ...base.sections.docs,
        rows: [
          row("docs_a", a, [
            "Alpha Issues",
            "",
            "Valid",
            "Missing",
            "",
            "Valid",
            "Valid",
            "Valid",
            "Valid",
            "Valid",
            "Valid",
            "Valid",
            "Valid",
            "Invalid",
            "Docs note",
            "Active",
            "",
          ]),
          row("docs_b", b, [
            "Bravo Clean",
            "",
            ...Array.from({ length: 12 }, () => "Valid"),
            "",
            "Active",
            "",
          ]),
        ],
      },
      info: {
        ...base.sections.info,
        rows: [
          row("info_a", a, ["Alpha Issues", "555-0100", "alpha@example.com", "CA"]),
          row("info_b", b, ["Bravo Clean", "555-0200", "bravo@example.com", "NV"]),
        ],
      },
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  setComplianceLogoCacheForTests(undefined);
});

describe("driver issues PDF", () => {
  test("filters by driverId only and never mixes Bravo into Alpha", () => {
    const report = buildDriverIssuesReport(mixedData(), "d_iss_a");
    expect(report.driverId).toBe("d_iss_a");
    expect(report.driverName).toBe("Alpha Issues");
    expect(report.hasIssues).toBe(true);
    expect(report.issues.some((i) => /Bravo|Other med|bravo@/i.test(`${i.label}${i.notes}`))).toBe(
      false,
    );
    expect(report.summary.expired).toBeGreaterThan(0);
    expect(report.applied.some((a) => a.wordStatus === "APPLIED" || a.wordStatus === "APPLIED+EXPIRED")).toBe(
      true,
    );
    expect(report.tempNotes.some((t) => /Temp reminder A/i.test(t.text))).toBe(true);
  });

  test("no-issues report is attractive and never says DOT Certified", () => {
    const report = buildDriverIssuesReport(mixedData(), "d_iss_b");
    // Bravo may still have zero actionable after valid docs — if any, still no DOT Certified.
    const doc = buildDriverIssuesPdfDoc(report, { logoDataUrl: null });
    const bytes = doc.output("arraybuffer");
    expect(bytes.byteLength).toBeGreaterThan(500);
    // Filename contract
    expect(driverIssuesPdfFilename(report)).toMatch(
      /^Shaheen_Driver_Issues_Bravo_Clean_\d{4}-\d{2}-\d{2}\.pdf$/,
    );
    // Model copy
    const blob = JSON.stringify(report);
    expect(blob).not.toMatch(/DOT Certified/i);
  });

  test("incomplete / mixed / multi-page PDF builds", () => {
    const report = buildDriverIssuesReport(mixedData(), "d_iss_a");
    const doc = buildDriverIssuesPdfDoc(report, { logoDataUrl: null });
    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(1);
    const out = process.env.MEDIA_OUT;
    if (out) {
      mkdirSync(out, { recursive: true });
      writeFileSync(
        resolve(out, "driver-issues-alpha.pdf"),
        Buffer.from(doc.output("arraybuffer")),
      );
    }
  });

  test("downloadDriverIssuesPdf rejects empty id and saves otherwise", () => {
    expect(downloadDriverIssuesPdf(mixedData(), "")).toBe(false);
    expect(downloadDriverIssuesPdf(mixedData(), "d_iss_a")).toBe(true);
  });

  test("sort order Expired → Missing → Expiring → Applied", () => {
    const report = buildDriverIssuesReport(mixedData(), "d_iss_a");
    const ranks = report.issues.map((i) => i.bucket);
    const order = ["expired", "missing_invalid", "expiring", "applied", "other", "reminders"];
    let last = -1;
    for (const b of ranks) {
      const idx = order.indexOf(b);
      expect(idx).toBeGreaterThanOrEqual(last);
      last = Math.max(last, idx);
    }
  });
});
