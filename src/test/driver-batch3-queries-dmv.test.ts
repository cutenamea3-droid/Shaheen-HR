import { expect, test } from "vitest";
import { buildDriverDailyCounts } from "@/lib/daily-summary";
import {
  enrollmentPhase,
  healEnrollmentFilter,
  matchesEnrollmentFilter,
} from "@/lib/dmv-enrollment";
import { buildSeed, type Row } from "@/lib/sections";
import { rowHasMultipleActive } from "@/lib/clearinghouse-queries";

function row(partial: Partial<Row> & { cells: string[] }): Row {
  const r: Row = {
    id: partial.id ?? "r1",
    driverId: partial.driverId ?? "d1",
    cells: partial.cells,
  };
  if (partial.enrolled != null) r.enrolled = partial.enrolled;
  if (partial.delCompleted != null) r.delCompleted = partial.delCompleted;
  return r;
}

test("healEnrollmentFilter accepts enrolled_only audit chip", () => {
  expect(healEnrollmentFilter("enrolled_only")).toBe("enrolled_only");
  expect(healEnrollmentFilter("del")).toBe("del");
  expect(healEnrollmentFilter("bogus")).toBe("all");
});

test("matchesEnrollmentFilter enrolled_only = Enrolled without DEL", () => {
  const only = { enrolled: true, delCompleted: false };
  const both = { enrolled: true, delCompleted: true };
  expect(enrollmentPhase(only)).toBe("enrolled_only");
  expect(matchesEnrollmentFilter(only, "enrolled_only")).toBe(true);
  expect(matchesEnrollmentFilter(both, "enrolled_only")).toBe(false);
  expect(matchesEnrollmentFilter(only, "enrolled")).toBe(true);
});

test("daily summary includes dmvApplied count", () => {
  const data = buildSeed();
  const counts = buildDriverDailyCounts(data);
  expect(counts).toHaveProperty("dmvApplied");
  expect(typeof counts.dmvApplied).toBe("number");
});

test("rowHasMultipleActive is boolean for seed rows", () => {
  const data = buildSeed();
  const q = data.sections.queries.rows[0];
  if (q) expect(typeof rowHasMultipleActive(q)).toBe("boolean");
  expect(matchesEnrollmentFilter(row({ cells: ["A"], enrolled: true }), "enrolled")).toBe(true);
});
