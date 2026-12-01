import { describe, expect, it } from "vitest";
import { computeSalaryTotals, resolveBasicSalary } from "./monthly-salary-resolve";

describe("resolveBasicSalary", () => {
  it("prefers adjustment, then month payment, then profile >0, then prior", () => {
    const payments = [
      {
        id: "a",
        employeeId: "e1",
        month: "2026-09",
        amountDuePkr: 50000,
        amountPaidPkr: 0,
        status: "unpaid" as const,
        bankingAccountId: null,
        paidOn: null,
        note: "",
        updatedAt: 1,
      },
      {
        id: "b",
        employeeId: "e1",
        month: "2026-10",
        amountDuePkr: 70000,
        amountPaidPkr: 0,
        status: "unpaid" as const,
        bankingAccountId: null,
        paidOn: null,
        note: "",
        updatedAt: 1,
      },
    ];
    expect(
      resolveBasicSalary({
        employeeId: "e1",
        month: "2026-10",
        payments,
        profile: {
          employeeId: "e1",
          payrollCode: "EDI-1",
          basicSalaryPkr: 90000,
          probationDefault: "No",
          note: "",
          updatedAt: 1,
        },
        adjustmentBasic: 110000,
      }).amountPkr,
    ).toBe(110000);

    expect(
      resolveBasicSalary({
        employeeId: "e1",
        month: "2026-10",
        payments,
        profile: {
          employeeId: "e1",
          payrollCode: "EDI-1",
          basicSalaryPkr: 90000,
          probationDefault: "No",
          note: "",
          updatedAt: 1,
        },
      }),
    ).toEqual({ amountPkr: 70000, source: "payment" });

    expect(
      resolveBasicSalary({
        employeeId: "e1",
        month: "2026-11",
        payments,
        profile: {
          employeeId: "e1",
          payrollCode: "EDI-1",
          basicSalaryPkr: 90000,
          probationDefault: "No",
          note: "",
          updatedAt: 1,
        },
      }),
    ).toEqual({ amountPkr: 90000, source: "profile" });

    expect(
      resolveBasicSalary({
        employeeId: "e1",
        month: "2026-11",
        payments,
      }),
    ).toEqual({ amountPkr: 70000, source: "prior_payment", sourceMonth: "2026-10" });

    expect(resolveBasicSalary({ employeeId: "e2", month: "2026-11", payments })).toEqual({
      amountPkr: null,
      source: "missing",
    });
  });
});

describe("computeSalaryTotals", () => {
  it("mirrors Excel payable/half and does not subtract unpaid again", () => {
    const totals = computeSalaryTotals({
      basicSalaryPkr: 100000,
      rateDays: 25,
      workedDays: 22,
      paidLeaveDays: 2,
      halfDays: 2,
      extraDays: 1,
      otHours: 5,
      extraDayRatePkr: 2000,
      normalShiftHours: 10,
      advanceDeductionPkr: 1000,
      bonusPkr: 5000,
      bonusStatus: "Pay Later",
    });
    // payable = min(25, 22+2-1) = 23
    expect(totals.payableDays).toBe(23);
    expect(totals.extraDayPayPkr).toBe(2000);
    expect(totals.salaryWithBonusPkr).toBe(totals.salaryWithoutBonusPkr + 5000);
  });
});
