import { describe, expect, it } from "vitest";
import { calcDay } from "./calc";
import {
  applyProvisionalPresent,
  isTypicalMonthEndDate,
  reconcileProvisionalIfComplete,
  removeProvisionalPresent,
} from "./temp-attendance";
import type { DayRec, Dept, Employee, Settings } from "./types";

const emp: Employee = {
  id: "e1",
  name: "Test",
  deptId: "d1",
  afterHours: false,
  joinMonth: "2026-01",
  openingLeave: 0,
};
const dept: Dept = { id: "d1", name: "HR", start: 360, end: 960 };
const settings: Settings = {
  company: "Shaheen",
  grace: 15,
  breakMin: 45,
  breakLeeway: 5,
  satTargetHours: 4,
  overpay: true,
  temporaryMonthEndEnabled: true,
};

const base = (over: Partial<DayRec> = {}): DayRec => ({
  status: "present",
  in: 360,
  bin: null,
  bout: null,
  out: null,
  noBreak: true,
  otMarked: false,
  otMode: "auto",
  otHours: 0,
  extraHours: null,
  leavePaid: true,
  halfReason: "",
  note: "",
  ...over,
});

describe("temp-attendance", () => {
  it("recognizes month-end days without hardcoding Nov 30", () => {
    expect(isTypicalMonthEndDate("2026-11-30")).toBe(true);
    expect(isTypicalMonthEndDate("2026-02-28")).toBe(true);
    expect(isTypicalMonthEndDate("2024-02-29")).toBe(true);
    expect(isTypicalMonthEndDate("2026-02-30")).toBe(false);
    expect(isTypicalMonthEndDate("2026-11-15")).toBe(false);
  });

  it("applies provisional without inventing out or hours", () => {
    const r = applyProvisionalPresent(base({ in: 360, out: null }), { who: "hr@test", reason: "month end" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.rec.provisional).toBe(true);
    expect(r.rec.status).toBe("present");
    expect(r.rec.out).toBeNull();
    expect(r.rec.otMarked).toBe(false);
    const c = calcDay(emp, dept, "2026-11-30", r.rec, settings);
    expect(c.worked).toBeNull();
    expect(c.missPunch).toBe(false);
    expect(c.overtimeMin).toBe(0);
    expect(c.extraDay).toBe(false);
    expect(c.flags.some((f) => f.includes("Provisional"))).toBe(true);
  });

  it("refuses Manual HR Verified", () => {
    const r = applyProvisionalPresent(
      base({ entryMode: "manual_override", hrVerified: true, verifiedWorkedHours: 10, out: 960 }),
      { who: "HR" },
    );
    expect(r.ok).toBe(false);
  });

  it("reconciles when in+out arrive", () => {
    const applied = applyProvisionalPresent(base({ in: 360 }), { who: "HR" });
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    const withOut = { ...applied.rec, out: 960 };
    const rec = reconcileProvisionalIfComplete(withOut);
    expect(rec.ok && rec.action).toBe("reconciled");
    if (rec.ok) {
      expect(rec.rec.provisional).toBe(false);
      expect(rec.rec.reconciliationStatus).toBe("reconciled");
    }
  });

  it("remove provisional restores cleanly", () => {
    const applied = applyProvisionalPresent(undefined, { who: "HR" });
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    const cleared = removeProvisionalPresent(applied.rec);
    expect(cleared.provisional).toBe(false);
  });

  it("preserves late finding under provisional when punched in late", () => {
    const applied = applyProvisionalPresent(base({ in: 400, out: null, noBreak: true }), { who: "HR" });
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    // 2026-11-30 is Monday — weekday late rules apply (Sat skips late).
    const c = calcDay(emp, dept, "2026-11-30", applied.rec, settings);
    expect(c.lateLevel).toBe("late");
    expect(c.worked).toBeNull();
  });
});
