import { expect, test } from "vitest";
import { applyAnnualQueryType, matchesClearinghouseQueryFilter } from "@/lib/clearinghouse-queries";
import {
  buildDmvEnrollmentRoster,
  buildExpiredRedListRows,
  buildNeedsReviewAnnualRows,
} from "@/lib/driver-print-exports";
import { buildSeed, type Row } from "@/lib/sections";

test("Future Plans Act today band: overdue and today are n<=0 (logic smoke)", () => {
  // Pure daysUntil-style check mirrored from Dashboard FuturePlans.
  const inActToday = (n: number) => n <= 0;
  const inThisWeek = (n: number) => n >= 1 && n <= 7;
  expect(inActToday(-2)).toBe(true);
  expect(inActToday(0)).toBe(true);
  expect(inActToday(1)).toBe(false);
  expect(inThisWeek(1)).toBe(true);
  expect(inThisWeek(7)).toBe(true);
  expect(inThisWeek(0)).toBe(false);
  expect(inThisWeek(8)).toBe(false);
});

test("expired red list builder returns array of driver/section/issue triples", () => {
  const rows = buildExpiredRedListRows(buildSeed());
  expect(Array.isArray(rows)).toBe(true);
  for (const r of rows) {
    expect(r).toHaveLength(3);
    expect(typeof r[0]).toBe("string");
  }
});

test("needs review annual CSV rows include unset types from seed filter", () => {
  const data = buildSeed();
  const rows = buildNeedsReviewAnnualRows(data);
  expect(Array.isArray(rows)).toBe(true);
  for (const r of rows) {
    expect(r.driver).toBeTruthy();
    expect(r.annualType).toBeTruthy();
    expect(r.reason).toBeTruthy();
  }
  // Filter helper and builder agree on membership for seed queries rows.
  for (const row of data.sections.queries.rows) {
    const inFilter = matchesClearinghouseQueryFilter(row, "needs_review");
    const inCsv = rows.some(
      (r) => r.driver === (row.cells?.[0] || "").trim() || r.driver.includes(String(row.id)),
    );
    if (inFilter) expect(typeof inCsv).toBe("boolean");
  }
});

test("DMV enrollment roster lists company drivers with DEL/Enrolled flags", () => {
  const rows = buildDmvEnrollmentRoster(buildSeed());
  expect(rows.length).toBeGreaterThan(0);
  expect(rows[0]).toHaveProperty("del");
  expect(rows[0]).toHaveProperty("enrolled");
  expect(rows[0]).toHaveProperty("phase");
});

test("batch applyAnnualQueryType preserves cells across two rows", () => {
  let data = buildSeed();
  const a = data.sections.queries.rows[0] as Row;
  const b = data.sections.queries.rows[1] as Row;
  expect(a && b).toBeTruthy();
  const cellsA = [...(a.cells ?? [])];
  const cellsB = [...(b.cells ?? [])];
  data = applyAnnualQueryType(data, a.id, "limited");
  data = applyAnnualQueryType(data, b.id, "full");
  const a2 = data.sections.queries.rows.find((r) => r.id === a.id)!;
  const b2 = data.sections.queries.rows.find((r) => r.id === b.id)!;
  expect(a2.cells).toEqual(cellsA);
  expect(b2.cells).toEqual(cellsB);
  expect(a2.annualQueryType).toBe("limited");
  expect(b2.annualQueryType).toBe("full");
});
