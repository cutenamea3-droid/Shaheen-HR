import { describe, expect, it } from "vitest";
import { evaluateCompanyOffEmployee, holidayDailyPayPkr, nextCalendarDay } from "./company-off-eval";
import type { DayRec, Dept, Employee, Settings } from "./types";
import { DEFAULT_PAYROLL_POLICY } from "./payroll-policy";

const emp: Employee = {
  id: "e1",
  name: "Test",
  deptId: "d1",
  afterHours: false,
  joinMonth: "2026-01",
  openingLeave: 0,
};
const afterHours: Employee = { ...emp, id: "ah", name: "Ghulam", afterHours: true };
const dept: Dept = { id: "d1", name: "HR", start: 360, end: 960 };
const settings: Settings = {
  company: "Shaheen",
  grace: 15,
  breakMin: 45,
  breakLeeway: 5,
  satTargetHours: 4,
  overpay: true,
};

const present = (partial?: Partial<DayRec>): DayRec => ({
  status: "present",
  in: 360,
  bin: 720,
  bout: 765,
  out: 960,
  noBreak: false,
  otMarked: false,
  otMode: "auto",
  otHours: 0,
  extraHours: null,
  leavePaid: true,
  halfReason: "",
  note: "",
  ...partial,
});

describe("company-off evaluation", () => {
  it("A — does not work → Company Paid Off", () => {
    const r = evaluateCompanyOffEmployee({
      employee: emp,
      dept,
      settings,
      holidayDate: "2026-11-30",
      holidayRec: undefined,
      followUpDate: "2026-12-01",
      followUpRec: present(),
    });
    expect(r.scenario).toBe("A");
    expect(r.suggestedHolidayStatus).toBe("company_off");
    expect(r.workedHoliday).toBe(false);
  });

  it("B — works holiday, not follow-up → Comp Off path", () => {
    const r = evaluateCompanyOffEmployee({
      employee: emp,
      dept,
      settings,
      holidayDate: "2026-11-30",
      holidayRec: present(),
      followUpDate: "2026-12-01",
      followUpRec: { ...present(), status: "absent", in: null, out: null },
    });
    expect(r.scenario).toBe("B");
    expect(r.suggestedHolidayStatus).toBe("present");
  });

  it("C — works both days → extra holiday pay (daily rate)", () => {
    const r = evaluateCompanyOffEmployee({
      employee: emp,
      dept,
      settings,
      holidayDate: "2026-11-30",
      holidayRec: present(),
      followUpDate: "2026-12-01",
      followUpRec: present({ in: 360, out: 960 }),
    });
    expect(r.scenario).toBe("C");
    expect(r.detail.toLowerCase()).toContain("daily rate");
    expect(r.detail).not.toMatch(/2000/);
  });

  it("D — works neither → company off only on holiday", () => {
    const r = evaluateCompanyOffEmployee({
      employee: emp,
      dept,
      settings,
      holidayDate: "2026-11-30",
      holidayRec: undefined,
      followUpDate: "2026-12-01",
      followUpRec: { ...present(), status: "absent", in: null, out: null },
    });
    expect(r.scenario).toBe("D");
    expect(r.suggestedHolidayStatus).toBe("company_off");
  });

  it("overnight after-hours work signal counts as worked", () => {
    const overnightDept: Dept = { id: "ah", name: "After Hours", start: 17 * 60, end: 5 * 60 };
    const r = evaluateCompanyOffEmployee({
      employee: afterHours,
      dept: overnightDept,
      settings,
      holidayDate: "2026-11-30",
      holidayRec: present({ in: 17 * 60, out: 5 * 60, bin: null, bout: null, noBreak: true }),
      followUpDate: "2026-12-01",
      followUpRec: present({ in: 17 * 60, out: 5 * 60, noBreak: true }),
    });
    expect(r.workedHoliday).toBe(true);
    expect(r.scenario).toBe("C");
  });

  it("holiday daily pay uses divisor, not PKR 2000", () => {
    const policy = {
      ...DEFAULT_PAYROLL_POLICY,
      workingDaysDivisor: 26,
      divisorPolicyConfirmed: true,
      additionalDayRatePkr: 2000,
    };
    const a = holidayDailyPayPkr(130000, policy);
    expect(a.ok).toBe(true);
    if (a.ok) expect(a.amountPkr).toBe(Math.floor(130000 / 26));
    expect(a.ok && a.amountPkr).not.toBe(2000);

    const b = holidayDailyPayPkr(260000, policy);
    expect(b.ok && b.amountPkr).toBe(10000);

    const unset = holidayDailyPayPkr(130000, DEFAULT_PAYROLL_POLICY);
    expect(unset.ok).toBe(false);
  });

  it("nextCalendarDay crosses months", () => {
    expect(nextCalendarDay("2026-11-30")).toBe("2026-12-01");
    expect(nextCalendarDay("2026-02-28")).toBe("2026-03-01");
  });
});
