import { beforeEach, describe, expect, it } from "vitest";
import {
  applyCompanyPaidOffStatus,
  applyCompOffStatus,
  applyHolidayWorkedStatus,
  evaluateCompanyOffEmployee,
  holidayDailyPayPkr,
  holidayEntitlementId,
  nextCalendarDay,
  paidOffSuppressesWarnings,
} from "./company-off-eval";
import { useCompanyOffStore } from "./company-off-store";
import { calcDay } from "./calc";
import { canAutoFillPunches, mergePunchesRespectingOverride } from "./attendance-override";
import { shiftVariance } from "./shift-variance";
import { classifyAttendanceRow } from "./attendance-row-status";
import type { DayRec, Dept, Employee, Settings } from "./types";
import {
  additionalDayPayFromApproved,
  DEFAULT_PAYROLL_POLICY,
  HISTORICAL_ADDITIONAL_DAY_RATE_PKR,
} from "./payroll-policy";
import { normalizeDayRec } from "./store";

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
  machineTimeZone: "America/Los_Angeles",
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

const policyOk = {
  ...DEFAULT_PAYROLL_POLICY,
  workingDaysDivisor: 26,
  divisorPolicyConfirmed: true,
  additionalDayRatePkr: HISTORICAL_ADDITIONAL_DAY_RATE_PKR,
};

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
    expect(r.safeBulkApprove).toBe(true);
  });

  it("B — works holiday, not follow-up → Comp Off credit path", () => {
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
    expect(r.safeBulkApprove).toBe(true);
  });

  it("C — works both days → credit convert or Comp Off", () => {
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
    expect(r.safeBulkApprove).toBe(true);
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

  it("provisional alone does not count as holiday worked", () => {
    const r = evaluateCompanyOffEmployee({
      employee: emp,
      dept,
      settings,
      holidayDate: "2026-11-30",
      holidayRec: present({
        provisional: true,
        in: null,
        out: null,
        bin: null,
        bout: null,
        verifiedWorkedHours: null,
      }),
      followUpDate: "2026-12-01",
      followUpRec: present(),
    });
    expect(r.workedHoliday).toBe(false);
    expect(r.scenario).toBe("A");
  });

  it("holiday daily pay uses divisor, not PKR 2000", () => {
    const a = holidayDailyPayPkr(130000, policyOk);
    expect(a.ok).toBe(true);
    if (a.ok) expect(a.amountPkr).toBe(Math.floor(130000 / 26));
    expect(a.ok && a.amountPkr).not.toBe(2000);

    const b = holidayDailyPayPkr(260000, policyOk);
    expect(b.ok && b.amountPkr).toBe(10000);

    const unset = holidayDailyPayPkr(130000, DEFAULT_PAYROLL_POLICY);
    expect(unset.ok).toBe(false);
  });

  it("nextCalendarDay crosses months", () => {
    expect(nextCalendarDay("2026-11-30")).toBe("2026-12-01");
    expect(nextCalendarDay("2026-02-28")).toBe("2026-03-01");
  });
});

describe("Tests 1–8 — company holiday permanent fix", () => {
  beforeEach(() => {
    useCompanyOffStore.getState().resetAll();
  });

  /** Test 1: Company Paid Off suppresses Missing / Late / Early permanently */
  it("1 — Company Paid Off suppresses miss punch, late, early out", () => {
    const messy = present({
      in: 420, // late
      out: 900, // early
      bin: null,
      bout: null,
    });
    const before = calcDay(emp, dept, "2026-11-30", messy, settings);
    expect(before.missPunch || before.lateLevel === "late" || before.shortMin > 0).toBe(true);

    const off = applyCompanyPaidOffStatus(messy);
    expect(off.status).toBe("company_off");
    expect(paidOffSuppressesWarnings(off)).toBe(true);

    const after = calcDay(emp, dept, "2026-11-30", off, settings);
    expect(after.missPunch).toBe(false);
    expect(after.missing).toEqual([]);
    expect(after.lateLevel).toBe("none");
    expect(after.violations).toEqual([]);
    expect(after.flags).toContain("Company Paid Off");

    const variance = shiftVariance(dept, off, { grace: 15, date: "2026-11-30", employee: emp });
    expect(variance.skipped).toBe(true);
    expect(variance.lateMin).toBe(0);
    expect(variance.earlyOutMin).toBe(0);

    // Punches retained for audit
    expect(off.in).toBe(420);
    expect(off.out).toBe(900);
  });

  /** Test 2: Comp Off same suppression */
  it("2 — Compensatory Paid Off suppresses miss / late / early", () => {
    const off = applyCompOffStatus(present({ in: null, out: null, bin: null, bout: null }));
    const c = calcDay(emp, dept, "2026-12-02", off, settings);
    expect(c.missPunch).toBe(false);
    expect(c.violations).toEqual([]);
    expect(c.flags).toContain("Compensatory Paid Off");
    expect(classifyAttendanceRow({ rec: off, calc: c }).kind).toBe("comp_off");
  });

  /** Test 3: one holiday credit per employee+event (not double for overnight) */
  it("3 — Holiday Worked grants one credit; re-grant is no-op", () => {
    const store = useCompanyOffStore.getState();
    const event = store.upsertEvent({ date: "2026-11-30", title: "Eid", createdBy: "HR" });
    expect(event.ok).toBe(true);
    if (!event.ok) return;

    const hw = applyHolidayWorkedStatus(
      present({ in: 17 * 60, out: 5 * 60, noBreak: true, bin: null, bout: null }),
    );
    expect(hw.holidayWorked).toBe(true);
    expect(hw.status).toBe("present");

    const a = store.grantCompCredit({
      employeeId: afterHours.id,
      sourceEventId: event.event.id,
      sourceDate: "2026-11-30",
    });
    expect(a.ok && a.created).toBe(true);

    // Simulate overnight / double-shift re-approve — must not mint second credit
    const b = useCompanyOffStore.getState().grantCompCredit({
      employeeId: afterHours.id,
      sourceEventId: event.event.id,
      sourceDate: "2026-11-30",
    });
    expect(b.ok && b.created).toBe(false);
    expect(useCompanyOffStore.getState().credits).toHaveLength(1);
    expect(holidayEntitlementId(event.event.id, afterHours.id)).toBe(a.ok ? a.credit.id : "");
  });

  /** Test 4: Use credit as Comp Off on HR-chosen date */
  it("4 — Use available credit as Comp Off on chosen date", () => {
    const store = useCompanyOffStore.getState();
    const event = store.upsertEvent({ date: "2026-11-30", title: "Holiday", createdBy: "HR" });
    if (!event.ok) return;
    const g = store.grantCompCredit({
      employeeId: emp.id,
      sourceEventId: event.event.id,
      sourceDate: "2026-11-30",
    });
    expect(g.ok).toBe(true);
    if (!g.ok) return;

    const use = useCompanyOffStore.getState().useCompCredit(g.credit.id, "2026-12-05");
    expect(use.ok).toBe(true);
    const credit = useCompanyOffStore.getState().credits[0]!;
    expect(credit.status).toBe("used");
    expect(credit.usedOnDate).toBe("2026-12-05");

    const day = applyCompOffStatus(undefined);
    expect(day.status).toBe("comp_off");
    expect(useCompanyOffStore.getState().creditBalances(emp.id)).toMatchObject({
      available: 0,
      used: 1,
      converted: 0,
    });
  });

  /** Test 5: Convert to Extra Paid Day at daily rate NOT 2000 */
  it("5 — Convert credit to Extra Paid Day at basic÷divisor (not 2000)", () => {
    const store = useCompanyOffStore.getState();
    const event = store.upsertEvent({ date: "2026-11-30", title: "Holiday", createdBy: "HR" });
    if (!event.ok) return;
    const g = store.grantCompCredit({
      employeeId: emp.id,
      sourceEventId: event.event.id,
      sourceDate: "2026-11-30",
    });
    if (!g.ok) return;

    const conv = useCompanyOffStore.getState().convertCompCredit({
      creditId: g.credit.id,
      monthlyBasicPkr: 130000,
      policy: policyOk,
      decidedBy: "HR",
    });
    expect(conv.ok).toBe(true);
    if (!conv.ok) return;
    expect(conv.extraPay.amountPkr).toBe(Math.floor(130000 / 26));
    expect(conv.extraPay.amountPkr).not.toBe(2000);
    expect(conv.credit.status).toBe("converted");
    expect(useCompanyOffStore.getState().creditBalances(emp.id).converted).toBe(1);

    // Mutually exclusive — cannot also use as Comp Off
    const again = useCompanyOffStore.getState().useCompCredit(g.credit.id, "2026-12-05");
    expect(again.ok).toBe(false);
  });

  /** Test 6: Ordinary additional day stays PKR 2000 */
  it("6 — Ordinary additional day rate remains PKR 2000", () => {
    const pay = additionalDayPayFromApproved(1, policyOk);
    expect(pay.ok).toBe(true);
    if (pay.ok) expect(pay.amountPkr).toBe(2000);
    const holiday = holidayDailyPayPkr(130000, policyOk);
    expect(holiday.ok && holiday.amountPkr).not.toBe(2000);
  });

  /** Test 7: ZK / Fill must not wipe company_off / comp_off */
  it("7 — Fill / merge does not wipe Company or Comp Paid Off", () => {
    const off = applyCompanyPaidOffStatus(present({ in: null, out: null }));
    expect(canAutoFillPunches(off)).toBe(false);

    const merged = mergePunchesRespectingOverride(off, {
      status: "present",
      in: 360,
      out: 960,
    });
    expect(merged.status).toBe("company_off");
    expect(merged.in).toBe(360); // punches may update for audit
    expect(calcDay(emp, dept, "2026-11-30", merged, settings).missPunch).toBe(false);

    const comp = applyCompOffStatus(undefined);
    expect(canAutoFillPunches(comp)).toBe(false);
    const merged2 = mergePunchesRespectingOverride(comp, { status: "absent", in: 400 });
    expect(merged2.status).toBe("comp_off");
  });

  /** Test 8: balances persist available/used/converted; precedence Paid Off > provisional */
  it("8 — balances + Paid Off beats provisional in row status", () => {
    const store = useCompanyOffStore.getState();
    const e1 = store.upsertEvent({ date: "2026-11-01", title: "H1", createdBy: "HR" });
    const e2 = store.upsertEvent({ date: "2026-11-15", title: "H2", createdBy: "HR" });
    const e3 = store.upsertEvent({ date: "2026-11-20", title: "H3", createdBy: "HR" });
    if (!e1.ok || !e2.ok || !e3.ok) return;

    store.grantCompCredit({
      employeeId: emp.id,
      sourceEventId: e1.event.id,
      sourceDate: "2026-11-01",
    });
    const g2 = store.grantCompCredit({
      employeeId: emp.id,
      sourceEventId: e2.event.id,
      sourceDate: "2026-11-15",
    });
    const g3 = store.grantCompCredit({
      employeeId: emp.id,
      sourceEventId: e3.event.id,
      sourceDate: "2026-11-20",
    });
    if (!g2.ok || !g3.ok) return;
    useCompanyOffStore.getState().useCompCredit(g2.credit.id, "2026-12-01");
    useCompanyOffStore.getState().convertCompCredit({
      creditId: g3.credit.id,
      monthlyBasicPkr: 260000,
      policy: policyOk,
    });

    expect(useCompanyOffStore.getState().creditBalances(emp.id)).toEqual({
      available: 1,
      used: 1,
      converted: 1,
      total: 3,
    });

    const provisionalOff = applyCompanyPaidOffStatus(
      present({ provisional: true, in: null, out: null }),
    );
    expect(provisionalOff.provisional).toBe(false);
    const c = calcDay(emp, dept, "2026-11-30", provisionalOff, settings);
    const row = classifyAttendanceRow({ rec: provisionalOff, calc: c });
    expect(row.kind).toBe("company_off");
    expect(row.label).toBe("COMPANY PAID OFF");
  });

  /** Hotfix: setRec → normalizeDayRec must not strip company_off / comp_off / holidayWorked */
  it("normalizeDayRec preserves company_off, comp_off, holidayWorked (setRec path)", () => {
    const off = applyCompanyPaidOffStatus(present({ in: null, out: null, bin: null, bout: null }));
    const healedOff = normalizeDayRec(JSON.parse(JSON.stringify(off)));
    expect(healedOff.status).toBe("company_off");
    expect(healedOff.note).toContain("Company Paid Off");
    expect(healedOff.resolvedWarnings?.length).toBeGreaterThan(0);
    expect(calcDay(emp, dept, "2026-11-30", healedOff, settings).missPunch).toBe(false);
    expect(classifyAttendanceRow({ rec: healedOff, calc: calcDay(emp, dept, "2026-11-30", healedOff, settings) }).kind).toBe(
      "company_off",
    );

    const comp = applyCompOffStatus(undefined);
    expect(normalizeDayRec(comp).status).toBe("comp_off");

    const hw = applyHolidayWorkedStatus(present());
    const healedHw = normalizeDayRec(JSON.parse(JSON.stringify(hw)));
    expect(healedHw.holidayWorked).toBe(true);
    expect(healedHw.status).toBe("present");
  });
});
