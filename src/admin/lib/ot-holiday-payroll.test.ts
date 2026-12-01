/**
 * Tests A–J — Overtime / Additional Day / Holiday compensation accuracy.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { calcDay, parseTime } from "./calc";
import {
  approvedMinutesForEmployee,
  collectHolidayLedgerRows,
  collectOtCandidates,
  isAdditionalDayNonPayableForCompOff,
  otApprovalId,
  useOtApprovalStore,
} from "./ot-approval";
import { holidayDailyPayPkr } from "./company-off-eval";
import { useCompanyOffStore } from "./company-off-store";
import { mergePunchesOntoProvisional } from "./temp-attendance";
import { mergePunchesRespectingOverride } from "./attendance-override";
import { additionalDayPayFromApproved, type PayrollPolicy } from "./payroll-policy";
import { emptyRec, type DayRec, type Dept, type Employee, type Settings } from "./types";

const s: Settings = {
  company: "Shaheen",
  grace: 15,
  breakMin: 45,
  breakLeeway: 3,
  satTargetHours: 4,
  overpay: true,
};
const dept: Dept = { id: "d", name: "Dispatch", start: 300, end: 900 };
const mehtab: Employee = {
  id: "mehtab",
  name: "Mehtab Khan",
  deptId: "d",
  afterHours: false,
  joinMonth: "2026-01",
  openingLeave: 0,
};
const tahir: Employee = {
  id: "tahir",
  name: "Tahir Fareed",
  deptId: "d",
  afterHours: false,
  joinMonth: "2026-01",
  openingLeave: 0,
};
const policyOk: PayrollPolicy = {
  additionalDayRatePkr: 2000,
  overtimeHourlyRatePkr: 500,
  workingDaysDivisor: 26,
  divisorPolicyConfirmed: true,
  updatedAt: 1,
};

const WED = "2026-11-11";
const NOV9 = "2026-11-09";
const NOV14 = "2026-11-14";

function incompleteCustomOt(hours = 3): DayRec {
  return {
    ...emptyRec(),
    in: parseTime("5:00 AM"),
    out: null,
    noBreak: true,
    otMarked: true,
    otMode: "custom",
    otHours: hours,
    note: "Mehtab custom OT",
  };
}

describe("Tests A–J overtime / holiday payroll", () => {
  beforeEach(() => {
    useOtApprovalStore.getState().resetApprovals();
    useCompanyOffStore.getState().resetAll();
  });

  /** A — Custom OT persists without Punch Out (Mehtab) */
  it("A — Custom OT 3h without Punch Out still yields overtimeMin + Incomplete", () => {
    const r = incompleteCustomOt(3);
    const c = calcDay(mehtab, dept, WED, r, s);
    expect(c.worked).toBeNull();
    expect(c.missPunch).toBe(true);
    expect(c.overtimeMin).toBe(180);
    expect(c.flags.some((f) => f.includes("Over time"))).toBe(true);
  });

  /** B — Approval list Pending from Custom OT even when Incomplete */
  it("B — collectOtCandidates lists Pending Custom OT for Incomplete day", () => {
    const records = { [WED]: { [mehtab.id]: incompleteCustomOt(3) } };
    const cands = collectOtCandidates({
      employees: [mehtab],
      depts: [dept],
      records,
      settings: s,
      month: "2026-11",
    });
    const ot = cands.find((x) => x.kind === "overtime" && x.employeeId === mehtab.id);
    expect(ot).toBeTruthy();
    expect(ot!.minutes).toBe(180);
    expect(ot!.source).toBe("manual");
    expect(ot!.payable).toBe(true);
    useOtApprovalStore.getState().ensureCandidate(ot!);
    const row = useOtApprovalStore.getState().rows[otApprovalId(mehtab.id, WED, "overtime")];
    expect(row?.status).toBe("pending");
    expect(row?.minutes).toBe(180);
  });

  /** C — Auto OT still requires worked minutes */
  it("C — Auto OT without Punch Out stays 0; Custom OT does not", () => {
    const auto = calcDay(
      mehtab,
      dept,
      WED,
      { ...emptyRec(), in: 300, out: null, noBreak: true, otMarked: true, otMode: "auto" },
      s,
    );
    expect(auto.overtimeMin).toBe(0);
    const custom = calcDay(mehtab, dept, WED, incompleteCustomOt(2.5), s);
    expect(custom.overtimeMin).toBe(150);
  });

  /** D — ZK / provisional merge does not wipe Custom OT */
  it("D — ZK merge preserves Custom OT claim", () => {
    const existing = {
      ...incompleteCustomOt(3),
      provisional: true,
    };
    const merged = mergePunchesOntoProvisional(existing, {
      in: 300,
      out: null,
      otMarked: false,
      otMode: "auto",
      otHours: 0,
    });
    expect(merged.otMarked).toBe(true);
    expect(merged.otMode).toBe("custom");
    expect(merged.otHours).toBe(3);
    const c = calcDay(mehtab, dept, WED, merged, s);
    expect(c.overtimeMin).toBe(180);

    const merged2 = mergePunchesRespectingOverride(incompleteCustomOt(3), {
      in: 310,
      out: 920,
      otMarked: false,
    });
    expect(merged2.otMarked).toBe(true);
    expect(merged2.otHours).toBe(3);
  });

  /** E — Approved OT not silently overwritten when minutes change */
  it("E — Approved claim minutes survive attendance refresh", () => {
    const id = otApprovalId(mehtab.id, NOV9, "overtime");
    useOtApprovalStore.getState().ensureCandidate({
      employeeId: mehtab.id,
      date: NOV9,
      kind: "overtime",
      minutes: 120,
      source: "manual",
      category: "overtime",
    });
    useOtApprovalStore.getState().setStatus(id, "approved");
    useOtApprovalStore.getState().ensureCandidate({
      employeeId: mehtab.id,
      date: NOV9,
      kind: "overtime",
      minutes: 999,
      source: "auto",
      category: "overtime",
    });
    const row = useOtApprovalStore.getState().rows[id]!;
    expect(row.status).toBe("approved");
    expect(row.minutes).toBe(120);
  });

  /** F — No duplicate OT when Punch Out later arrives */
  it("F — one stable OT id when punch later completes the day", () => {
    const incomplete = incompleteCustomOt(3);
    const c1 = calcDay(mehtab, dept, WED, incomplete, s);
    expect(c1.overtimeMin).toBe(180);
    const complete = { ...incomplete, out: parseTime("6:00 PM") };
    const c2 = calcDay(mehtab, dept, WED, complete, s);
    expect(c2.overtimeMin).toBe(180);
    const records = { [WED]: { [mehtab.id]: complete } };
    const cands = collectOtCandidates({
      employees: [mehtab],
      depts: [dept],
      records,
      settings: s,
      month: "2026-11",
    });
    const ots = cands.filter((x) => x.kind === "overtime" && x.employeeId === mehtab.id && x.date === WED);
    expect(ots).toHaveLength(1);
    expect(otApprovalId(mehtab.id, WED, "overtime")).toBe(`${mehtab.id}|${WED}|overtime`);
  });

  /** G — Tahir: holiday credit USED via Comp Off → Additional Day non-payable */
  it("G — Used Comp Off marks Additional Day non-payable (Tahir Fareed case)", () => {
    const store = useCompanyOffStore.getState();
    const event = store.upsertEvent({
      date: "2026-11-09",
      title: "Company Holiday",
      createdBy: "HR",
    });
    expect(event.ok).toBe(true);
    if (!event.ok) return;
    const g = store.grantCompCredit({
      employeeId: tahir.id,
      sourceEventId: event.event.id,
      sourceDate: "2026-11-09",
    });
    expect(g.ok).toBe(true);
    if (!g.ok) return;
    const used = useCompanyOffStore.getState().useCompCredit(g.credit.id, NOV14);
    expect(used.ok).toBe(true);

    const gate = isAdditionalDayNonPayableForCompOff({
      employeeId: tahir.id,
      date: NOV14,
      credits: useCompanyOffStore.getState().credits,
    });
    expect(gate.nonPayable).toBe(true);
    expect(gate.reason).toContain("Compensatory Off Used");

    // Sunday Nov 9 holiday worked also non-payable once credit used
    const gateHoliday = isAdditionalDayNonPayableForCompOff({
      employeeId: tahir.id,
      date: "2026-11-09",
      holidayWorked: true,
      credits: useCompanyOffStore.getState().credits,
    });
    expect(gateHoliday.nonPayable).toBe(true);

    const records = {
      [NOV14]: {
        [tahir.id]: {
          ...emptyRec(),
          in: 300,
          out: 653, // ~5.88 h
          noBreak: true,
          extraMarked: true,
          extraHours: 5.88,
        },
      },
    };
    const cands = collectOtCandidates({
      employees: [tahir],
      depts: [dept],
      records,
      settings: s,
      month: "2026-11",
      credits: useCompanyOffStore.getState().credits,
    });
    const addl = cands.find((x) => x.kind === "additional_day");
    expect(addl).toBeTruthy();
    expect(addl!.payable).toBe(false);
    expect(addl!.category).toBe("used_comp_off");
    useOtApprovalStore.getState().ensureCandidate(addl!);
    const row = useOtApprovalStore.getState().rows[otApprovalId(tahir.id, NOV14, "additional_day")]!;
    expect(row.payable).toBe(false);
    expect(row.status).toBe("rejected");
    expect(row.note).toContain("Compensatory Off Used");
    const paid = approvedMinutesForEmployee(
      useOtApprovalStore.getState().rows,
      tahir.id,
      "2026-11",
      "additional_day",
    );
    expect(paid.days).toBe(0);
  });

  /** H — Holiday convert = basic÷divisor not 2000 */
  it("H — Holiday convert uses basic÷divisor not PKR 2000", () => {
    const holiday = holidayDailyPayPkr(130000, policyOk);
    expect(holiday.ok).toBe(true);
    if (holiday.ok) {
      expect(holiday.amountPkr).toBe(Math.floor(130000 / 26));
      expect(holiday.amountPkr).not.toBe(2000);
    }
    const ordinary = additionalDayPayFromApproved(1, policyOk);
    expect(ordinary.ok && ordinary.amountPkr).toBe(2000);
  });

  /** I — Break 45 paid / 49 warning independent of OT */
  it("I — Break rules independent of Custom OT", () => {
    const ok = calcDay(
      mehtab,
      dept,
      WED,
      {
        ...emptyRec(),
        in: parseTime("5:00 AM"),
        bin: parseTime("9:00 AM"),
        bout: parseTime("9:45 AM"),
        out: parseTime("3:00 PM"),
        otMarked: true,
        otMode: "custom",
        otHours: 2,
      },
      s,
    );
    expect(ok.breakLevel).toBe("none");
    expect(ok.overtimeMin).toBe(120);

    const warn = calcDay(
      mehtab,
      dept,
      WED,
      {
        ...emptyRec(),
        in: parseTime("5:00 AM"),
        bin: parseTime("9:00 AM"),
        bout: parseTime("9:49 AM"),
        out: parseTime("3:00 PM"),
        otMarked: true,
        otMode: "custom",
        otHours: 2,
      },
      s,
    );
    expect(warn.breakLevel).toBe("over");
    expect(warn.overBreak).toBe(4);
    expect(warn.overtimeMin).toBe(120);
  });

  /** Owner correction — Sunday / holiday never auto Additional Day */
  it("Sunday and holiday work are normal days unless HR marks Additional Day", () => {
    const SUN = "2026-11-08"; // Sunday
    const sunRec = {
      ...emptyRec(),
      in: 300,
      out: 900,
      noBreak: true,
      holidayWorked: true,
    };
    const c = calcDay(tahir, dept, SUN, sunRec, s);
    expect(c.extraDay).toBe(false);
    expect(c.naturalExtraDay).toBe(false);
    const cands = collectOtCandidates({
      employees: [tahir],
      depts: [dept],
      records: { [SUN]: { [tahir.id]: sunRec } },
      settings: s,
      month: "2026-11",
    });
    expect(cands.some((x) => x.kind === "additional_day")).toBe(false);

    const marked = { ...sunRec, extraMarked: true, extraHours: 10 };
    expect(calcDay(tahir, dept, SUN, marked, s).extraDay).toBe(true);
    const cands2 = collectOtCandidates({
      employees: [tahir],
      depts: [dept],
      records: { [SUN]: { [tahir.id]: marked } },
      settings: s,
      month: "2026-11",
    });
    expect(cands2.some((x) => x.kind === "additional_day" && x.source === "manual")).toBe(true);
  });

  /** J — Approval categories + once-only payroll */
  it("J — Categories + once-only approved payroll", () => {
    const store = useCompanyOffStore.getState();
    const event = store.upsertEvent({ date: NOV9, title: "Holiday", createdBy: "HR" });
    if (!event.ok) return;
    store.grantCompCredit({
      employeeId: tahir.id,
      sourceEventId: event.event.id,
      sourceDate: NOV9,
    });
    const ledger = collectHolidayLedgerRows({
      credits: useCompanyOffStore.getState().credits,
      extraPays: [],
      month: "2026-11",
    });
    expect(ledger.some((x) => x.category === "holiday_available")).toBe(true);

    const id = otApprovalId(mehtab.id, NOV9, "overtime");
    useOtApprovalStore.getState().ensureCandidate({
      employeeId: mehtab.id,
      date: NOV9,
      kind: "overtime",
      minutes: 90,
      source: "manual",
      category: "overtime",
      payable: true,
    });
    useOtApprovalStore.getState().setStatus(id, "approved");
    const once = approvedMinutesForEmployee(
      useOtApprovalStore.getState().rows,
      mehtab.id,
      "2026-11",
      "overtime",
    );
    expect(once.minutes).toBe(90);
    expect(once.days).toBe(1);
    // Rejecting then re-approving still once per row id
    useOtApprovalStore.getState().setStatus(id, "rejected");
    expect(
      approvedMinutesForEmployee(useOtApprovalStore.getState().rows, mehtab.id, "2026-11", "overtime")
        .minutes,
    ).toBe(0);
    useOtApprovalStore.getState().setStatus(id, "approved");
    expect(
      approvedMinutesForEmployee(useOtApprovalStore.getState().rows, mehtab.id, "2026-11", "overtime")
        .days,
    ).toBe(1);
  });
});
