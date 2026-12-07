import { describe, expect, it } from "vitest";
import { previousIsoDay, shiftIsoDay, shiftYearMonth, todayIsoLocal } from "./admin-date-nav";

describe("admin-date-nav", () => {
  it("shifts ISO days in local calendar space", () => {
    expect(shiftIsoDay("2026-11-03", -1)).toBe("2026-11-02");
    expect(shiftIsoDay("2026-03-01", -1)).toBe("2026-02-28");
    expect(previousIsoDay("2026-01-01")).toBe("2025-12-31");
  });

  it("shifts year-month for salary navigation", () => {
    expect(shiftYearMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftYearMonth("2026-11", 1)).toBe("2026-12");
  });

  it("todayIsoLocal is YYYY-MM-DD", () => {
    expect(todayIsoLocal()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
