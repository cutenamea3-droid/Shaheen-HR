/**
 * Additive Monthly Salary Review types — persisted under hrFinance (no SQL).
 */

import type { BonusStatus, ProbationFlag } from "./monthly-salary-model";

export type PayrollProfile = {
  employeeId: string;
  /** Human payroll / EDI code shown on the sheet. */
  payrollCode: string;
  /** Whole PKR monthly basic — sheet default when salary register due is unset. */
  basicSalaryPkr: number;
  probationDefault: ProbationFlag;
  note: string;
  updatedAt: number;
};

/** Per-employee overrides for one month (HR adjustments). Null fields = use live calc. */
export type SalaryAdjustment = {
  employeeId: string;
  month: string;
  /** Month-scoped basic override. Null = use Salary Pay / profile / prior month. */
  basicSalaryPkr?: number | null;
  workedDays?: number | null;
  paidLeaveDays?: number | null;
  unpaidAbsentDays?: number | null;
  /** Deductible half days (Excel Half Days / payable). */
  halfDays?: number | null;
  /** Informational paid half days (do not reduce payable). */
  paidHalfDays?: number | null;
  extraDays?: number | null;
  otHours?: number | null;
  advanceDeductionPkr?: number | null;
  bonusPkr?: number | null;
  bonusStatus?: BonusStatus | null;
  probation?: ProbationFlag | null;
  notes?: string | null;
  /** Free-text HR reason shown beside notes in the adjust panel. */
  adjustmentReason?: string | null;
  /** Classification hint for additional days (review only). */
  additionalDayClass?: "ordinary" | "sunday" | "holiday_extra" | "mixed" | null;
  updatedAt: number;
  updatedBy: string;
  reason: string;
};

export type SalaryAdjustmentEvent = {
  id: string;
  at: number;
  who: string;
  month: string;
  employeeId: string;
  field: string;
  from: string;
  to: string;
  reason: string;
};

export type LeaveCarryRow = {
  employeeId: string;
  month: string;
  opening: number;
  accrued: number;
  usedPaid: number;
  closing: number;
  /** Optional HR note when balances were manually adjusted. */
  note?: string;
  /** True when HR overrode computed leave figures for this entitlement month. */
  hrAdjusted?: boolean;
  updatedAt: number;
};

export type SalarySnapshotStatus = "draft" | "approved";

export type SalarySnapshot = {
  month: string;
  status: SalarySnapshotStatus;
  createdAt: number;
  createdBy: string;
  approvedAt: number | null;
  approvedBy: string | null;
  /** Frozen row payloads for audit (JSON-safe). */
  rowsJson: string;
  note: string;
};

/** Slice persisted inside hrFinance blob. */
export type MonthlySalaryFinanceSlice = {
  payrollProfiles: Record<string, PayrollProfile>;
  adjustments: Record<string, SalaryAdjustment>; // key = `${month}|${employeeId}`
  adjustmentEvents: SalaryAdjustmentEvent[];
  leaveCarry: Record<string, LeaveCarryRow>; // key = `${month}|${employeeId}`
  snapshots: Record<string, SalarySnapshot>;
};

export function salaryAdjKey(month: string, employeeId: string) {
  return `${month}|${employeeId}`;
}

export function emptyMonthlySalaryFinanceSlice(): MonthlySalaryFinanceSlice {
  return {
    payrollProfiles: {},
    adjustments: {},
    adjustmentEvents: [],
    leaveCarry: {},
    snapshots: {},
  };
}
