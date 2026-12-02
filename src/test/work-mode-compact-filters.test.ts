import { describe, expect, test } from "vitest";
import { CLEARINGHOUSE_QUERY_FILTERS } from "@/lib/clearinghouse-queries";

/** Mirrors DataTable Work Mode short labels — keep in sync. */
const CH_FILTER_SHORT: Record<string, string> = {
  all: "All",
  pre_employment: "Pre-Emp",
  annual_limited: "Ann Lim",
  annual_full: "Ann Full",
  current: "Current",
  historical: "Old",
  multiple_active: "Multi",
  missing_required: "Missing",
  annual_due_soon: "Due Soon",
  needs_review: "Review",
};

describe("Work Mode compact filters", () => {
  test("every Clearinghouse filter has a short Work Mode label", () => {
    for (const f of CLEARINGHOUSE_QUERY_FILTERS) {
      expect(CH_FILTER_SHORT[f.id], `missing short label for ${f.id}`).toBeTruthy();
      expect(CH_FILTER_SHORT[f.id]!.length).toBeLessThanOrEqual(f.label.length);
    }
  });

  test("short labels are strictly shorter for long chip names", () => {
    const long = CLEARINGHOUSE_QUERY_FILTERS.filter((f) => f.label.length > 8);
    expect(long.length).toBeGreaterThan(0);
    for (const f of long) {
      expect(CH_FILTER_SHORT[f.id]!.length).toBeLessThan(f.label.length);
    }
  });
});
