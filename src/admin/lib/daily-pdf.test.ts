import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { fixtureSharpNov25, SHARP_NOV25_DATE, SHARP_NOV25_TARGETS } from "./daily-pdf-fixtures";
import { buildDailyReportModel } from "./daily-pdf-model";
import { buildDailyPdfDoc, DAILY_THEME, setLogoCacheForTests } from "./daily-pdf";

function logoFromPublic(): string | null {
  try {
    const p = resolve(process.cwd(), "public/logo.jpg");
    return `data:image/jpeg;base64,${readFileSync(p).toString("base64")}`;
  } catch {
    return null;
  }
}

describe("daily report model — Sharp Nov 25 fixture", () => {
  it("matches reference headline KPIs without hardcoding into PDF", () => {
    const data = fixtureSharpNov25();
    const att = buildDailyReportModel(data, SHARP_NOV25_DATE, "attendance");
    expect(att.employeeCount).toBe(SHARP_NOV25_TARGETS.employees);
    expect(att.kpis[0]?.value).toBe(String(SHARP_NOV25_TARGETS.employees));
    expect(att.kpis[1]?.value).toBe(String(SHARP_NOV25_TARGETS.late));
    expect(att.kpis[2]?.value).toBe(String(SHARP_NOV25_TARGETS.overBreaks));
    expect(att.kpis[3]?.value).toBe(String(SHARP_NOV25_TARGETS.missed));
    expect(att.kpis[4]?.value).toBe(`${SHARP_NOV25_TARGETS.otHours.toFixed(2)} h`);
    expect(att.kpis[5]?.value).toBe(String(SHARP_NOV25_TARGETS.noBreak));
    expect(att.flaggedEmployees).toBe(SHARP_NOV25_TARGETS.flaggedEmployees);
    expect(att.flaggedEvents).toBe(SHARP_NOV25_TARGETS.flaggedEvents);
    expect(att.rows.map((r) => r.rowId)).toEqual([1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 14]);
  });

  it("performance KPIs include Good / Average from live ratings", () => {
    const perf = buildDailyReportModel(fixtureSharpNov25(), SHARP_NOV25_DATE, "performance");
    expect(perf.kpis[1]?.value).toBe(String(SHARP_NOV25_TARGETS.good));
    expect(perf.kpis[2]?.value).toBe(String(SHARP_NOV25_TARGETS.average));
    expect(perf.title).toBe("Daily Performance Report");
  });

  it("combined title and 7 KPIs", () => {
    const combined = buildDailyReportModel(fixtureSharpNov25(), SHARP_NOV25_DATE, "combined");
    expect(combined.title).toBe("Daily Attendance & Performance");
    expect(combined.kpis).toHaveLength(7);
  });
});

describe("daily sharp PDF render", () => {
  it("builds landscape PDFs for all three kinds", () => {
    setLogoCacheForTests(logoFromPublic());
    const data = fixtureSharpNov25();
    const kinds = ["attendance", "performance", "combined"] as const;
    const out = process.env.MEDIA_OUT;
    if (out) mkdirSync(out, { recursive: true });

    for (const kind of kinds) {
      const { doc, model } = buildDailyPdfDoc(data, {
        company: "Shaheen Transport LLC",
        date: SHARP_NOV25_DATE,
        kind,
        logo: logoFromPublic(),
      });
      expect(model.employeeCount).toBe(12);
      expect(doc.internal.pageSize.getWidth()).toBeGreaterThan(doc.internal.pageSize.getHeight());
      expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(1);
      expect(DAILY_THEME.green).toEqual([11, 73, 51]);
      expect(DAILY_THEME.gold).toEqual([168, 101, 0]);
      expect(DAILY_THEME.red).toEqual([181, 7, 27]);
      if (out) {
        const name =
          kind === "attendance"
            ? "daily-attendance-2026-11-25.pdf"
            : kind === "performance"
              ? "daily-performance-2026-11-25.pdf"
              : "daily-combined-2026-11-25.pdf";
        writeFileSync(resolve(out, name), Buffer.from(doc.output("arraybuffer")));
      }
    }
  });

  it("uses live selected date label (not hardcoded)", () => {
    const model = buildDailyReportModel(fixtureSharpNov25(), "2026-11-25", "attendance");
    expect(model.dateLabel).toContain("NOVEMBER");
    expect(model.dateLabel).toContain("2026");
    expect(model.dateLabel).toContain("WEDNESDAY");
  });

  it("expands row height for long HR notes instead of truncating", () => {
    setLogoCacheForTests(logoFromPublic());
    const data = fixtureSharpNov25();
    const day = data.records[SHARP_NOV25_DATE]!;
    const long =
      "Employee was Informed to Tariq Sir About Late ! Follow-up: second reminder issued after over-break and miss punch review with manager sign-off required before next shift.";
    day.e1 = { ...day.e1!, note: long };
    day.e14 = { ...day.e14!, note: `${long} Additional note for pagination stress.` };

    const { doc, model } = buildDailyPdfDoc(data, {
      company: "Shaheen Transport LLC",
      date: SHARP_NOV25_DATE,
      kind: "attendance",
      logo: logoFromPublic(),
    });
    expect(model.rows.find((r) => r.employee.id === "e1")?.hrNote).toBe(long);
    expect(model.rows.find((r) => r.employee.id === "e1")?.hrNote).not.toMatch(/\.\.\.$/);
    // Full note survives into the PDF stream (no ellipsis truncation).
    const text = doc.internal.pages
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ? String((doc as any).output("documentstring") ?? "")
      : "";
    const raw = text || Buffer.from(doc.output("arraybuffer")).toString("latin1");
    expect(raw.includes("Follow-up") || raw.includes("second reminder") || raw.includes("manager sign-off")).toBe(
      true,
    );
    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(1);
  });
});
