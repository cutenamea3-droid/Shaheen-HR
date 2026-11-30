/**
 * Manual Attendance — verified total hours, HR Verified, warning resolution,
 * Sunday variable hours (16/18/22), re-import protection.
 */
import { describe, expect, it } from "vitest";
import { calcDay, fmtHours, parseTime } from "./calc";
import { shiftVariance } from "./shift-variance";
import {
  enableManualOverride,
  isOverrideProtected,
  mergePunchesRespectingOverride,
  parseWorkedHours,
  revertToAutomatic,
} from "./attendance-override";
import { normalizeDayRec } from "./store";
import { emptyRec, type DayRec, type Dept, type Employee, type Settings } from "./types";

const s: Settings = {
  company: "",
  grace: 15,
  breakMin: 45,
  breakLeeway: 3,
  satTargetHours: 4,
  overpay: true,
  machineTimeZone: "America/Los_Angeles",
};

const afterHoursDept: Dept = { id: "3d31tlx", name: "After Hours", start: 1020, end: 300 };
const ghulam: Employee = {
  id: "o4r3jvkq",
  name: "Ghulam Mujtaba",
  deptId: "3d31tlx",
  afterHours: true,
  joinMonth: "2026-10",
  openingLeave: 0,
};

const WED = "2026-10-21";
const SUN = "2026-10-25";

const punches = (a: string, d: string, extra: Partial<DayRec> = {}): DayRec => ({
  ...emptyRec(),
  in: parseTime(a),
  out: parseTime(d),
  noBreak: true,
  ...extra,
});

describe("parseWorkedHours", () => {
  it("parses decimal and HH:MM", () => {
    expect(parseWorkedHours("12")).toBe(12);
    expect(parseWorkedHours("15.25")).toBe(15.25);
    expect(parseWorkedHours("22 hours")).toBe(22);
    expect(parseWorkedHours("15:15")).toBe(15.25);
    expect(parseWorkedHours("")).toBeNull();
  });
});

describe("Manual Attendance — total hours + HR Verified", () => {
  it("normal 12h overnight still works from punches", () => {
    const r = punches("5:00 PM", "5:00 AM");
    const c = calcDay(ghulam, afterHoursDept, WED, r, s);
    expect(c.worked).toBe(720);
    expect(c.manualWorked).toBeFalsy();
  });

  it("Manual 12h entry without inventing punches", () => {
    const machine = punches("10:00 AM", "1:15 AM");
    const man = enableManualOverride(machine, {
      reason: "Verified 12h overnight",
      by: "hr@test",
      status: "present",
      hrVerified: true,
      resolveScheduleWarnings: true,
      verifiedWorkedHours: 12,
    });
    expect(man.status).toBe("present");
    expect(man.hrVerified).toBe(true);
    expect(man.originalIn).toBe(600);
    const c = calcDay(ghulam, afterHoursDept, WED, man, s);
    expect(c.worked).toBe(720);
    expect(c.manualWorked).toBe(true);
    expect(c.hrVerified).toBe(true);
    expect(c.violations).toEqual([]);
    expect(c.flags).toContain("HR Verified");
    const v = shiftVariance(afterHoursDept, man, { grace: s.grace, date: WED, employee: ghulam });
    expect(v.earlyStartMin).toBe(0);
    expect(v.earlyOutMin).toBe(0);
    expect(v.hrVerified).toBe(true);
  });

  it("Genuine automatic violation remains before correction", () => {
    const r = punches("10:00 AM", "1:15 AM");
    const c = calcDay(ghulam, afterHoursDept, WED, r, s);
    const v = shiftVariance(afterHoursDept, r, { grace: s.grace, date: WED, employee: ghulam });
    expect(v.earlyStartMin).toBe(420);
    expect(v.earlyOutMin).toBe(225);
    expect(c.flags.some((f) => f.startsWith("Early start"))).toBe(true);
  });

  it("Present + HR Verified + resolve warnings clears active Late/Early", () => {
    const man = enableManualOverride(punches("10:00 AM", "1:15 AM"), {
      reason: "Schedule exception",
      by: "owner",
      status: "present",
      hrVerified: true,
      resolveScheduleWarnings: true,
      verifiedWorkedHours: 22,
    });
    const c = calcDay(ghulam, afterHoursDept, WED, man, s);
    const v = shiftVariance(afterHoursDept, man, { grace: s.grace, date: WED, employee: ghulam });
    expect(c.worked).toBe(22 * 60);
    expect(fmtHours(c.worked!)).toBe("22.00");
    expect(v.lateMin).toBe(0);
    expect(v.earlyOutMin).toBe(0);
    expect(v.earlyStartMin).toBe(0);
    expect(c.lateLevel).toBe("none");
  });
});

describe("Sunday variable hours — After Hours", () => {
  it.each([
    [22, "Sunday A 22h"],
    [18, "Sunday B 18h"],
    [16, "Sunday C 16h"],
  ])("Sunday verified total %i hours (%s)", (hours) => {
    const man = enableManualOverride(punches("8:00 AM", "6:00 AM"), {
      reason: `Sunday ${hours}h shift`,
      by: "hr",
      status: "present",
      hrVerified: true,
      resolveScheduleWarnings: true,
      verifiedWorkedHours: hours,
    });
    const withDouble: DayRec = { ...man, doubleShift: true };
    const c = calcDay(ghulam, afterHoursDept, SUN, withDouble, s);
    expect(c.naturalExtraDay).toBe(false); // after-hours Sunday = duty
    expect(c.worked).toBe(hours * 60);
    expect(c.extraDay).toBe(true);
    expect(c.extraDayMin).toBe(hours * 60 - 720); // over 12h shift
    expect(c.overtimeMin).toBe(0); // no double-count with OT
  });

  it("does not assume every Sunday is 22h", () => {
    const a = enableManualOverride(emptyRec(), {
      reason: "a",
      by: "hr",
      verifiedWorkedHours: 16,
      hrVerified: true,
      resolveScheduleWarnings: true,
    });
    const b = enableManualOverride(emptyRec(), {
      reason: "b",
      by: "hr",
      verifiedWorkedHours: 22,
      hrVerified: true,
      resolveScheduleWarnings: true,
    });
    expect(calcDay(ghulam, afterHoursDept, SUN, a, s).worked).toBe(960);
    expect(calcDay(ghulam, afterHoursDept, SUN, b, s).worked).toBe(1320);
  });
});

describe("Manual precedence + re-import + persist", () => {
  it("re-import / fill cannot overwrite Manual punches or verified hours", () => {
    const man = enableManualOverride(punches("5:00 PM", "5:00 AM"), {
      reason: "ok",
      by: "hr",
      verifiedWorkedHours: 12,
      hrVerified: true,
      resolveScheduleWarnings: true,
    });
    expect(isOverrideProtected(man)).toBe(true);
    const merged = mergePunchesRespectingOverride(man, {
      in: parseTime("12:00 PM"),
      out: parseTime("1:00 AM"),
      verifiedWorkedHours: 3,
      status: "absent",
      note: "import",
    });
    expect(merged.in).toBe(parseTime("5:00 PM"));
    expect(merged.verifiedWorkedHours).toBe(12);
    expect(merged.status).toBe("present");
    expect(merged.note).toBe("import");
  });

  it("normalizeDayRec preserves Manual fields (read-after-write)", () => {
    const man = enableManualOverride(punches("10:00 AM", "1:15 AM"), {
      reason: "ok",
      by: "hr@x",
      verifiedWorkedHours: 22,
      hrVerified: true,
      resolveScheduleWarnings: true,
      at: 1_700_000_000_000,
    });
    const healed = normalizeDayRec(JSON.parse(JSON.stringify(man)));
    expect(healed.entryMode).toBe("manual_override");
    expect(healed.verifiedWorkedHours).toBe(22);
    expect(healed.hrVerified).toBe(true);
    expect(healed.resolvedWarnings).toContain("late");
    expect(healed.resolvedWarnings).toContain("early_out");
    expect(healed.originalIn).toBe(600);
    expect(healed.overrideBy).toBe("hr@x");
  });

  it("revert to Automatic restores punches and clears active verified total", () => {
    const man = enableManualOverride(punches("10:00 AM", "1:15 AM"), {
      reason: "ok",
      by: "hr",
      verifiedWorkedHours: 22,
      hrVerified: true,
      resolveScheduleWarnings: true,
    });
    const auto = revertToAutomatic(man);
    expect(auto.entryMode).toBe("automatic");
    expect(auto.hrVerified).toBe(false);
    expect(auto.verifiedWorkedHours).toBeNull();
    expect(auto.in).toBe(600);
    expect(auto.originalIn).toBe(600); // history kept
    const c = calcDay(ghulam, afterHoursDept, WED, auto, s);
    expect(c.manualWorked).toBeFalsy();
    expect(c.worked).toBe(915); // punch math again
  });
});
