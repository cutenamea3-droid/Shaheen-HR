/**
 * Resolve applicable basic salary for a month.
 * Distinguishes missing from real zero; never invents a salary.
 */
import type { SalaryPaymentRecord } from "./employee-finance-types";
import type { PayrollProfile, SalaryAdjustment } from "./monthly-salary-types";
import type { BonusStatus } from "./monthly-salary-model";

export type BasicSalarySource =
  | "adjustment"
  | "payment"
  | "profile"
  | "prior_payment"
  | "missing";

export type ResolvedBasicSalary = {
  /** null = missing (unknown). 0 = real zero from payment/adjustment. */
  amountPkr: number | null;
  source: BasicSalarySource;
  /** When source is prior_payment, the month the amount came from. */
  sourceMonth?: string;
};

/**
 * Pick basic for `month`:
 * 1) HR adjustment override (may be 0)
 * 2) Salary Pay due for that month (may be 0)
 * 3) Payroll profile when basic > 0 (profile 0 alone is not treated as a real salary)
 * 4) Most recent prior month Salary Pay due
 * 5) missing
 */
export function resolveBasicSalary(input: {
  employeeId: string;
  month: string;
  payments: SalaryPaymentRecord[];
  profile?: PayrollProfile | null;
  adjustmentBasic?: number | null;
}): ResolvedBasicSalary {
  const id = input.employeeId;
  const month = input.month.slice(0, 7);
  if (input.adjustmentBasic != null && Number.isFinite(input.adjustmentBasic)) {
    return { amountPkr: Math.round(Number(input.adjustmentBasic)), source: "adjustment" };
  }
  const payments = Array.isArray(input.payments) ? input.payments : [];
  const forMonth = payments.find((p) => p.employeeId === id && p.month === month);
  if (forMonth) {
    const due =
      typeof forMonth.amountDuePkr === "number" && Number.isFinite(forMonth.amountDuePkr)
        ? Math.round(forMonth.amountDuePkr)
        : 0;
    return { amountPkr: due, source: "payment" };
  }
  const profile = input.profile;
  if (profile && typeof profile.basicSalaryPkr === "number" && profile.basicSalaryPkr > 0) {
    return { amountPkr: Math.round(profile.basicSalaryPkr), source: "profile" };
  }
  const priors = payments
    .filter((p) => p.employeeId === id && typeof p.month === "string" && p.month < month)
    .sort((a, b) => b.month.localeCompare(a.month));
  const prior = priors[0];
  if (prior) {
    const due =
      typeof prior.amountDuePkr === "number" && Number.isFinite(prior.amountDuePkr)
        ? Math.round(prior.amountDuePkr)
        : 0;
    return { amountPkr: due, source: "prior_payment", sourceMonth: prior.month };
  }
  return { amountPkr: null, source: "missing" };
}

export type SalaryTotalsInput = {
  basicSalaryPkr: number;
  rateDays: number;
  workedDays: number;
  paidLeaveDays: number;
  halfDays: number;
  extraDays: number;
  otHours: number;
  extraDayRatePkr: number;
  normalShiftHours: number;
  advanceDeductionPkr: number;
  bonusPkr: number;
  bonusStatus: BonusStatus | string;
};

export type SalaryTotals = {
  payableDays: number;
  dailyRatePkr: number;
  extraDayPayPkr: number;
  otPayPkr: number;
  salaryWithoutBonusPkr: number;
  salaryWithBonusPkr: number;
};

/** Mirror Excel sheet formulas (payable uses half only — unpaid not double-deducted). */
export function computeSalaryTotals(input: SalaryTotalsInput): SalaryTotals {
  const rateDays = input.rateDays > 0 ? input.rateDays : 1;
  const payableDays = Math.max(
    0,
    Math.min(rateDays, input.workedDays + input.paidLeaveDays - input.halfDays / 2),
  );
  const dailyRatePkr = input.basicSalaryPkr / rateDays;
  const extraDayPayPkr = Math.round(input.extraDays * input.extraDayRatePkr * 100) / 100;
  const shift = input.normalShiftHours > 0 ? input.normalShiftHours : 10;
  const otPayPkr =
    Number.isFinite(dailyRatePkr) && shift > 0
      ? Math.round(((input.otHours * dailyRatePkr) / shift) * 100) / 100
      : 0;
  const salaryWithoutBonusPkr = Math.round(
    input.basicSalaryPkr * (payableDays / rateDays) +
      extraDayPayPkr +
      otPayPkr -
      input.advanceDeductionPkr,
  );
  const includeBonus = input.bonusStatus === "Pay Later";
  const salaryWithBonusPkr = Math.round(
    salaryWithoutBonusPkr + (includeBonus ? input.bonusPkr : 0),
  );
  return {
    payableDays,
    dailyRatePkr,
    extraDayPayPkr,
    otPayPkr,
    salaryWithoutBonusPkr,
    salaryWithBonusPkr,
  };
}

/** Fields that count as an active HR override on a month row. */
export function adjustmentHasOverrides(adj: SalaryAdjustment | null | undefined): boolean {
  if (!adj) return false;
  return [
    adj.basicSalaryPkr,
    adj.workedDays,
    adj.paidLeaveDays,
    adj.unpaidAbsentDays,
    adj.halfDays,
    adj.paidHalfDays,
    adj.extraDays,
    adj.otHours,
    adj.advanceDeductionPkr,
    adj.bonusPkr,
    adj.bonusStatus,
    adj.probation,
    adj.notes,
    adj.additionalDayClass,
    adj.adjustmentReason,
  ].some((v) => v != null && v !== "");
}
