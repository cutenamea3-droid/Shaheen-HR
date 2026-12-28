import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { setLogoCacheForTests } from "./monthly-pdf";
import { fixtureEmptyWorkforceMonth, fixtureNovember2026Workforce } from "./workforce-performance-fixtures";
import { buildWorkforcePerformanceModel } from "./workforce-performance-model";
import { buildWorkforcePerformancePdfDoc } from "./workforce-performance-pdf";
import {
  resolveMonthExcludeIds,
  useWorkforcePerformance,
  workforceMonthFingerprint,
  workforceStatusLabel,
  WORKFORCE_EDGE_CRON_BLOCKER,
} from "./workforce-performance-store";
import { validateWorkforcePerformanceModel } from "./workforce-performance-validate";

const MONTH = "2026-11";

/** November fixture totals with automatic ratings applied to blank working days. */
const NOV_TARGETS = {
  staff: 13,
  workingDays: 304,
  good: 235,
  avg: 61,
  poor: 8,
  poorStaff: 3,
  ot: 114,
  extra: 55.88,
};

describe("workforce performance model — Nov 2026", () => {
  it("auto-excludes Toqeer for Nov only (not permanent)", () => {
    const data = fixtureNovember2026Workforce();
    const ids = resolveMonthExcludeIds(data, MONTH, undefined);
    expect(ids).toContain("e_toqeer");
    const other = resolveMonthExcludeIds(data, "2026-10", undefined);
    expect(other).toEqual([]);
  });

  it("counts automatic and manual ratings when Toqeer is excluded", () => {
    const data = fixtureNovember2026Workforce();
    const excludeIds = resolveMonthExcludeIds(data, MONTH, undefined);
    const model = buildWorkforcePerformanceModel(data, MONTH, { excludeEmployeeIds: excludeIds });
    expect(model.empty).toBe(false);
    expect(model.totals.staff).toBe(NOV_TARGETS.staff);
    expect(model.totals.workingDays).toBe(NOV_TARGETS.workingDays);
    expect(model.totals.goodDays).toBe(NOV_TARGETS.good);
    expect(model.totals.avgDays).toBe(NOV_TARGETS.avg);
    expect(model.totals.poorDays).toBe(NOV_TARGETS.poor);
    expect(model.totals.staffWithPoorDays).toBe(NOV_TARGETS.poorStaff);
    expect(model.totals.otMin / 60).toBeCloseTo(NOV_TARGETS.ot, 2);
    expect(model.totals.extraMin / 60).toBeCloseTo(NOV_TARGETS.extra, 2);
    expect(model.excluded.some((e) => /toqeer/i.test(e.name))).toBe(true);
  });

  it("empty month surfaces message (no invented data)", () => {
    const model = buildWorkforcePerformanceModel(fixtureEmptyWorkforceMonth(), MONTH);
    expect(model.empty).toBe(true);
    expect(model.emptyMessage.toLowerCase()).toContain("no attendance");
    const v = validateWorkforcePerformanceModel(model);
    expect(v.ok).toBe(false);
  });
});

describe("workforce performance PDF + store", () => {
  it("builds 3-page landscape PDF from Nov fixture", () => {
    setLogoCacheForTests(null);
    const data = fixtureNovember2026Workforce();
    const excludeIds = resolveMonthExcludeIds(data, MONTH, undefined);
    const { doc, model } = buildWorkforcePerformancePdfDoc(data, {
      company: "Shaheen Transport LLC",
      month: MONTH,
      excludeEmployeeIds: excludeIds,
      generatedAt: new Date("2026-11-30T17:02:00"),
      reportStatus: "ready",
      logo: null,
    });
    expect(model.totals.staff).toBe(13);
    expect(doc.getNumberOfPages()).toBe(3);
    expect(doc.internal.pageSize.getWidth()).toBeGreaterThan(doc.internal.pageSize.getHeight());
    const out = process.env.MEDIA_OUT;
    if (out) {
      mkdirSync(out, { recursive: true });
      const bytes = Buffer.from(doc.output("arraybuffer"));
      writeFileSync(resolve(out, "november-2026-workforce-performance.pdf"), bytes);
    }
  });

  it("regenerate is idempotent for same fingerprint (no spam versions)", () => {
    setLogoCacheForTests(null);
    useWorkforcePerformance.setState({ reports: {}, overrides: {} });
    const data = fixtureNovember2026Workforce();
    const a = useWorkforcePerformance.getState().regenerate(data, MONTH, {
      company: "Shaheen Transport LLC",
      logo: null,
      generatedAt: new Date("2026-12-01T12:00:00Z"),
    });
    expect(a.changed).toBe(true);
    const v1 = a.report.version;
    const b = useWorkforcePerformance.getState().regenerate(data, MONTH, {
      company: "Shaheen Transport LLC",
      logo: null,
      generatedAt: new Date("2026-12-01T12:05:00Z"),
    });
    expect(b.changed).toBe(false);
    expect(b.report.version).toBe(v1);
  });

  it("fingerprint changes when OT marked (auto-regen path)", () => {
    const data = fixtureNovember2026Workforce();
    const excludeIds = resolveMonthExcludeIds(data, MONTH, undefined);
    const f1 = workforceMonthFingerprint(data, MONTH, excludeIds, []);
    const day = "2026-11-03";
    const id = "e_sohail";
    const next = {
      ...data,
      records: {
        ...data.records,
        [day]: {
          ...data.records[day],
          [id]: {
            ...data.records[day]![id]!,
            otMarked: true,
            otMode: "custom" as const,
            otHours: 2,
          },
        },
      },
    };
    const f2 = workforceMonthFingerprint(next, MONTH, excludeIds, []);
    expect(f1).not.toBe(f2);
  });

  it("status labels and edge cron blocker are explicit", () => {
    expect(workforceStatusLabel(MONTH, "ready")).toContain("Report Ready");
    expect(workforceStatusLabel(MONTH, "provisional")).toContain("Provisional");
    expect(workforceStatusLabel(MONTH, "needs_review")).toContain("Needs Review");
    expect(WORKFORCE_EDGE_CRON_BLOCKER.toLowerCase()).toContain("lovable");
  });
});
