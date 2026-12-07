import { describe, expect, it } from "vitest";
import { firstUnpaidOrAbsentDay } from "./salary-review-prefs";

describe("firstUnpaidOrAbsentDay", () => {
  it("finds first absent then unpaid leave", () => {
    const records = {
      "2026-12-01": { e1: { status: "present" } },
      "2026-12-02": { e1: { status: "absent" } },
      "2026-12-03": { e1: { status: "leave", leavePaid: false } },
    };
    expect(firstUnpaidOrAbsentDay("e1", "2026-12", records)).toBe("2026-12-02");
  });

  it("returns null when none", () => {
    expect(firstUnpaidOrAbsentDay("e1", "2026-12", {})).toBeNull();
  });
});
