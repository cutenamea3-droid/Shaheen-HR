/**
 * Monthly salary review validation — catches double-count / inconsistent day totals.
 */
import type { MonthlySalaryRow } from "./monthly-salary-model";

export type SalaryValidationIssue = {
  employeeId: string;
  name: string;
  code: string;
  message: string;
  severity: "error" | "warn";
};

/**
 * Validate rows before snapshot / Excel download.
 * Unpaid/absent must never also appear as Advance (double deduction).
 */
export function validateMonthlySalaryRows(
  rows: MonthlySalaryRow[],
  rateDays: number,
): SalaryValidationIssue[] {
  const list = Array.isArray(rows) ? rows : [];
  const out: SalaryValidationIssue[] = [];
  for (const r of list) {
    const name = r.name || r.displayId || r.employeeId;
    if (r.workedDays < 0 || r.paidLeaveDays < 0 || r.unpaidAbsentDays < 0 || r.halfDays < 0) {
      out.push({
        employeeId: r.employeeId,
        name,
        code: "negative_days",
        message: "Day counts cannot be negative",
        severity: "error",
      });
    }
    if (r.basicSalaryPkr < 0 || r.advanceDeductionPkr < 0 || r.bonusPkr < 0) {
      out.push({
        employeeId: r.employeeId,
        name,
        code: "negative_money",
        message: "Money fields cannot be negative",
        severity: "error",
      });
    }
    if (r.basicSalaryMissing) {
      out.push({
        employeeId: r.employeeId,
        name,
        code: "missing_basic",
        message: "Basic salary missing (not zero) — set Salary Pay due, payroll profile, or adjust",
        severity: "warn",
      });
    }
    const accounted = r.workedDays + r.paidLeaveDays + r.unpaidAbsentDays;
    if (accounted - r.halfDays / 2 > rateDays + 0.51) {
      out.push({
        employeeId: r.employeeId,
        name,
        code: "over_rate_days",
        message: `Worked+Paid+Unpaid (${accounted}) exceeds rate days (${rateDays})`,
        severity: "warn",
      });
    }
    // No double deduction: unpaid/absent days with a matching advance invented for the same reason.
    if (r.unpaidAbsentDays > 0 && r.advanceDeductionPkr > 0 && /unpaid|absent/i.test(r.notes || "")) {
      out.push({
        employeeId: r.employeeId,
        name,
        code: "double_deduction_risk",
        message:
          "Unpaid/Absent days already reduce payable coverage — avoid also deducting the same absence in Advance",
        severity: "warn",
      });
    }
    if (r.extraDays > 0 && r.additionalDayClass === "sunday" && r.otHours < 0) {
      out.push({
        employeeId: r.employeeId,
        name,
        code: "bad_ot",
        message: "OT hours invalid",
        severity: "error",
      });
    }
  }
  return out;
}

export function salaryValidationBlocksExport(issues: SalaryValidationIssue[]) {
  return issues.some((i) => i.severity === "error");
}
