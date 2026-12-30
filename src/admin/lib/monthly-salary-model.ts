/**
 * Live monthly salary sheet inputs for Excel + Review UI.
 * Reuses EmpMonth / calcDay rollups — does not alter attendance formulas.
 * Applies additive payroll profiles + HR adjustments (hrFinance).
 */
import { fmtHours, monthDays, shortDate } from "./calc";
import { buildMonthlyReportModel, monthLabel, type EmpMonth } from "./monthly-report-model";
import type { Data } from "./reports";
import type { BonusRecord } from "./bonus-store";
import type { EmployeeDirectoryMeta, SalaryPaymentRecord } from "./employee-finance-types";
import { HISTORICAL_ADDITIONAL_DAY_RATE_PKR, type PayrollPolicy } from "./payroll-policy";
import type { PayrollProfile, SalaryAdjustment, LeaveCarryRow } from "./monthly-salary-types";
import { salaryAdjKey } from "./monthly-salary-types";
import {
  adjustmentHasOverrides,
  computeSalaryTotals,
  resolveBasicSalary,
  type BasicSalarySource,
} from "./monthly-salary-resolve";

export const BONUS_STATUS_OPTIONS = ["Pay Later", "Hold", "Deduct", "No Bonus", "Pending"] as const;
export type BonusStatus = (typeof BONUS_STATUS_OPTIONS)[number];

export const PROBATION_OPTIONS = ["Yes", "No", "Review"] as const;
export type ProbationFlag = (typeof PROBATION_OPTIONS)[number];

export type AdditionalDayClass = "ordinary" | "sunday" | "holiday_extra" | "mixed" | "none";

export type MonthlySalaryRow = {
  employeeId: string;
  displayId: string;
  name: string;
  department: string;
  /**
   * Display/Excel amount. 0 may mean real zero OR missing — check `basicSalaryMissing`.
   * Excel writes blank when missing so formulas do not treat unknown as zero pay.
   */
  basicSalaryPkr: number;
  basicSalaryMissing: boolean;
  basicSalarySource: BasicSalarySource;
  basicSalarySourceMonth?: string;
  workedDays: number;
  paidLeaveDays: number;
  /** Unpaid leave + absent days — review column; does not double-count into Advance. */
  unpaidAbsentDays: number;
  /** Deductible half days (Excel Half Days). */
  halfDays: number;
  /** Paid half days (informational; do not reduce payable). */
  paidHalfDays: number;
  extraDays: number;
  otHours: number;
  advanceDeductionPkr: number;
  bonusPkr: number;
  bonusStatus: BonusStatus;
  probation: ProbationFlag;
  notes: string;
  adjustmentReason: string;
  additionalDayClass: AdditionalDayClass;
  leaveOpening?: number;
  leaveAccrued?: number;
  leaveUsed?: number;
  leaveClosing?: number;
  leaveHrAdjusted?: boolean;
  payableDays: number;
  dailyRatePkr: number;
  extraDayPayPkr: number;
  otPayPkr: number;
  salaryWithoutBonusPkr: number;
  salaryWithBonusPkr: number;
  /** True when any HR override is applied. */
  hasAdjustment: boolean;
};

export type MonthlySalaryModel = {
  month: string;
  monthLabel: string;
  company: string;
  rateDays: number;
  sundayCount: number;
  regularDayCount: number;
  extraDayRatePkr: number;
  normalShiftHours: number;
  rosterCount: number;
  namedRecords: number;
  latestPdfStamp: string;
  rows: MonthlySalaryRow[];
};

export type MonthlySalaryExtras = {
  payments?: SalaryPaymentRecord[];
  bonuses?: BonusRecord[];
  meta?: Record<string, EmployeeDirectoryMeta>;
  policy?: PayrollPolicy;
  advancesByEmployeeId?: Record<string, number>;
  displayIdByEmployeeId?: Record<string, string>;
  payrollProfiles?: Record<string, PayrollProfile>;
  adjustments?: Record<string, SalaryAdjustment>;
  leaveCarry?: Record<string, LeaveCarryRow>;
  generatedAt?: Date;
};

function asText(v: unknown) {
  return v == null ? "" : typeof v === "string" ? v : String(v);
}

export function monthDayCounts(month: string): {
  regularDays: number;
  sundays: number;
  total: number;
} {
  const days = monthDays(month);
  let sundays = 0;
  for (const d of days) {
    const [y, m, day] = d.split("-").map(Number);
    if (new Date(y!, m! - 1, day!).getDay() === 0) sundays++;
  }
  return { regularDays: days.length - sundays, sundays, total: days.length };
}

export function defaultNormalShiftHours(data: Data): number {
  const depts = Array.isArray(data.depts) ? data.depts : [];
  const normal = depts.find((d) => {
    const span = Number(d.end) - Number(d.start);
    return Number.isFinite(span) && span > 0 && span <= 12 * 60;
  });
  if (!normal) return 10;
  const hours = (Number(normal.end) - Number(normal.start)) / 60;
  return Math.round(hours * 100) / 100 || 10;
}

function paidOffDays(emp: EmpMonth): number {
  return emp.days.filter(
    (x) => x.rec.status === "company_off" || x.rec.status === "comp_off" || x.rec.holidayAdditionalDay,
  ).length;
}

function workedDaysForSalary(emp: EmpMonth): number {
  return emp.days.filter(
    (x) => !x.rec.holidayAdditionalDay && (x.rec.status === "present" || x.rec.status === "half" || !!x.rec.provisional),
  ).length;
}

function unpaidAbsentDays(emp: EmpMonth): number {
  return emp.days.filter(
    (x) => x.rec.status === "absent" || (x.rec.status === "leave" && !x.rec.leavePaid),
  ).length;
}

function classifyAdditionalDays(emp: EmpMonth): AdditionalDayClass {
  const ex = emp.days.filter((x) => x.c.extraDay);
  if (!ex.length) return "none";
  let sunday = 0;
  let holiday = 0;
  let ordinary = 0;
  for (const x of ex) {
    const [y, m, d] = x.date.split("-").map(Number);
    const isSun = new Date(y!, m! - 1, d!).getDay() === 0;
    if (x.rec.holidayWorked) holiday++;
    else if (isSun && x.rec.extraMarked) sunday++;
    else ordinary++;
  }
  const kinds = [sunday > 0, holiday > 0, ordinary > 0].filter(Boolean).length;
  if (kinds > 1) return "mixed";
  if (holiday) return "holiday_extra";
  if (sunday) return "sunday";
  return "ordinary";
}

function probationFlag(
  emp: EmpMonth,
  month: string,
  meta?: EmployeeDirectoryMeta,
  profile?: PayrollProfile,
): ProbationFlag {
  if (profile?.probationDefault) return profile.probationDefault;
  const join =
    (meta?.joiningDate && meta.joiningDate.slice(0, 7)) ||
    asText(emp.employee.joinMonth).slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(join)) return "No";
  const [jy, jm] = join.split("-").map(Number);
  const [y, m] = month.split("-").map(Number);
  const months = (y! - jy!) * 12 + (m! - jm!);
  if (months < 0) return "Review";
  if (months <= 2) return "Yes";
  return "No";
}

function bonusStatusFor(amount: number): BonusStatus {
  if (amount > 0) return "Pay Later";
  return "Pending";
}

function buildNotes(emp: EmpMonth, unpaid: number): string {
  const parts: string[] = [];
  const worked = workedDaysForSalary(emp);
  const paidLeave = emp.paidLeave + paidOffDays(emp);
  const leaveDates = emp.days
    .filter(
      (x) =>
        (x.rec.status === "leave" && x.rec.leavePaid) ||
        x.rec.status === "company_off" ||
        x.rec.status === "comp_off" ||
        x.rec.holidayAdditionalDay,
    )
    .map((x) => shortDate(x.date));
  if (worked || paidLeave) {
    let line = `${worked} worked`;
    if (paidLeave) {
      line += ` + ${paidLeave} paid leave`;
      if (leaveDates.length) line += ` (${leaveDates.join(", ")})`;
    }
    const halfDays = emp.days.filter((x) => x.rec.status === "half" && !x.rec.holidayAdditionalDay).length;
    const payable = worked + paidLeave - halfDays / 2;
    line += ` = ${payable}`;
    parts.push(line);
  }
  if (unpaid > 0) {
    const dates = emp.days
      .filter(
        (x) => x.rec.status === "absent" || (x.rec.status === "leave" && !x.rec.leavePaid),
      )
      .map((x) => shortDate(x.date));
    parts.push(`${unpaid} unpaid/absent${dates.length ? ` (${dates.join(", ")})` : ""}`);
  }
  const companyHolidays = emp.days.filter((x) => x.rec.companyHolidayId &&
    (x.rec.status === "company_off" || x.rec.holidayAdditionalDay));
  if (companyHolidays.length) {
    parts.push(`Company holidays: ${companyHolidays.map((x) => shortDate(x.date)).join(", ")}`);
  }
  const ot = emp.days.filter((x) => x.c.overtimeMin > 0);
  if (ot.length) {
    parts.push(`Over time days =${ot.length}`);
    const chunks = ot.map((x) => `${shortDate(x.date)}: ${fmtHours(x.c.overtimeMin)}h`);
    for (let i = 0; i < chunks.length; i += 2) {
      parts.push(chunks.slice(i, i + 2).join("    "));
    }
  }
  const ex = emp.days.filter((x) => x.c.extraDay);
  if (ex.length) {
    parts.push(`Additional days =${ex.length} (${classifyAdditionalDays(emp)})`);
    const chunks = ex.map((x) => `${shortDate(x.date)}: ${fmtHours(x.c.extraDayMin)}h`);
    for (let i = 0; i < chunks.length; i += 2) {
      parts.push(chunks.slice(i, i + 2).join("    "));
    }
  }
  const noteBits = emp.days.map((x) => asText(x.rec.note).trim()).filter(Boolean);
  if (noteBits.length) parts.push(noteBits.slice(0, 3).join(" | "));
  return parts.join("\n");
}

function displayIdFor(
  emp: EmpMonth,
  index: number,
  map?: Record<string, string>,
  profile?: PayrollProfile,
): string {
  if (profile?.payrollCode?.trim()) return profile.payrollCode.trim();
  const override = map?.[emp.employee.id];
  if (override) return override;
  const raw = asText(emp.employee.id);
  if (/^EDI-\d+$/i.test(raw)) return raw.toUpperCase();
  return `EDI-${String(index).padStart(3, "0")}`;
}

function numOr(live: number, override: number | null | undefined): number {
  return override != null && Number.isFinite(override) ? Number(override) : live;
}

/**
 * Build salary sheet model from live Admin attendance + finance extras + HR adjustments.
 */
export function buildMonthlySalaryModel(
  data: Data,
  month: string,
  extras: MonthlySalaryExtras = {},
): MonthlySalaryModel {
  const report = buildMonthlyReportModel(data, month);
  const counts = monthDayCounts(month);
  const policy = extras.policy;
  const rateDays =
    policy?.workingDaysDivisor != null &&
    policy.divisorPolicyConfirmed &&
    Number.isFinite(policy.workingDaysDivisor) &&
    policy.workingDaysDivisor > 0
      ? policy.workingDaysDivisor
      : counts.regularDays;
  const extraDayRatePkr =
    policy?.additionalDayRatePkr != null && Number.isFinite(policy.additionalDayRatePkr)
      ? policy.additionalDayRatePkr
      : HISTORICAL_ADDITIONAL_DAY_RATE_PKR;
  const payments = Array.isArray(extras.payments) ? extras.payments : [];
  const bonuses = Array.isArray(extras.bonuses) ? extras.bonuses : [];
  const meta = extras.meta && typeof extras.meta === "object" ? extras.meta : {};
  const profiles =
    extras.payrollProfiles && typeof extras.payrollProfiles === "object"
      ? extras.payrollProfiles
      : {};
  const adjustments =
    extras.adjustments && typeof extras.adjustments === "object" ? extras.adjustments : {};
  const leaveCarry =
    extras.leaveCarry && typeof extras.leaveCarry === "object" ? extras.leaveCarry : {};
  const advances = extras.advancesByEmployeeId ?? {};
  const company = asText(data.settings?.company).trim() || "Shaheen Transport LLC";
  const generatedAt = extras.generatedAt ?? new Date();
  const latestPdfStamp = generatedAt.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

  const withRecords = report.employees.filter((e) => e.days.length > 0);
  const normalShiftHours = defaultNormalShiftHours(data);
  const rows: MonthlySalaryRow[] = withRecords.map((emp, i) => {
    const bonus = bonuses.find((b) => b.employeeId === emp.employee.id && b.month === month);
    const m = meta[emp.employee.id];
    const profile = profiles[emp.employee.id];
    const adj = adjustments[salaryAdjKey(month, emp.employee.id)];
    const carry = leaveCarry[salaryAdjKey(month, emp.employee.id)];
    const deptLabel = asText(m?.designation).trim() || emp.deptName;
    const liveUnpaid = unpaidAbsentDays(emp);
    const liveBonus = bonus?.amountPkr ?? 0;
    const liveHalf = emp.days.filter((x) => x.rec.status === "half" && !x.rec.holidayAdditionalDay).length;
    const liveClass = classifyAdditionalDays(emp);
    const resolved = resolveBasicSalary({
      employeeId: emp.employee.id,
      month,
      payments,
      ...(profile ? { profile } : {}),
      ...(adj?.basicSalaryPkr !== undefined ? { adjustmentBasic: adj.basicSalaryPkr } : {}),
    });
    const hasAdjustment = adjustmentHasOverrides(adj);

    const bonusPkr = numOr(liveBonus, adj?.bonusPkr);
    const workedDays = numOr(workedDaysForSalary(emp), adj?.workedDays);
    const paidLeaveDays = numOr(emp.paidLeave + paidOffDays(emp), adj?.paidLeaveDays);
    const unpaidAbsent = numOr(liveUnpaid, adj?.unpaidAbsentDays);
    const halfDays = numOr(liveHalf, adj?.halfDays);
    const paidHalfDays = numOr(0, adj?.paidHalfDays);
    const extraDays = numOr(emp.extraDays, adj?.extraDays);
    const otHours = numOr(Math.round((emp.otMin / 60) * 100) / 100, adj?.otHours);
    const advanceDeductionPkr = numOr(advances[emp.employee.id] ?? 0, adj?.advanceDeductionPkr);
    const bonusStatus = (adj?.bonusStatus as BonusStatus | null) || bonusStatusFor(bonusPkr);
    const basicForCalc = resolved.amountPkr ?? 0;
    const totals = computeSalaryTotals({
      basicSalaryPkr: basicForCalc,
      rateDays,
      workedDays,
      paidLeaveDays,
      halfDays,
      extraDays,
      otHours,
      extraDayRatePkr,
      normalShiftHours,
      advanceDeductionPkr,
      bonusPkr,
      bonusStatus,
    });

    const row: MonthlySalaryRow = {
      employeeId: emp.employee.id,
      displayId: displayIdFor(emp, i + 1, extras.displayIdByEmployeeId, profile),
      name: emp.employee.name,
      department: deptLabel,
      basicSalaryPkr: basicForCalc,
      basicSalaryMissing: resolved.source === "missing",
      basicSalarySource: resolved.source,
      ...(resolved.sourceMonth ? { basicSalarySourceMonth: resolved.sourceMonth } : {}),
      workedDays,
      paidLeaveDays,
      unpaidAbsentDays: unpaidAbsent,
      halfDays,
      paidHalfDays,
      extraDays,
      otHours,
      advanceDeductionPkr,
      bonusPkr,
      bonusStatus,
      probation:
        (adj?.probation as ProbationFlag | null) || probationFlag(emp, month, m, profile),
      notes: adj?.notes != null && asText(adj.notes) !== "" ? asText(adj.notes) : buildNotes(emp, liveUnpaid),
      adjustmentReason: asText(adj?.adjustmentReason ?? adj?.reason ?? ""),
      additionalDayClass:
        (adj?.additionalDayClass as AdditionalDayClass | null) || liveClass,
      payableDays: totals.payableDays,
      dailyRatePkr: totals.dailyRatePkr,
      extraDayPayPkr: totals.extraDayPayPkr,
      otPayPkr: totals.otPayPkr,
      salaryWithoutBonusPkr: resolved.source === "missing" ? 0 : totals.salaryWithoutBonusPkr,
      salaryWithBonusPkr: resolved.source === "missing" ? 0 : totals.salaryWithBonusPkr,
      hasAdjustment,
    };
    if (carry) {
      row.leaveOpening = carry.opening;
      row.leaveAccrued = carry.accrued;
      row.leaveUsed = carry.usedPaid;
      row.leaveClosing = carry.closing;
      row.leaveHrAdjusted = !!carry.hrAdjusted;
    }
    return row;
  });

  return {
    month,
    monthLabel: monthLabel(month),
    company,
    rateDays,
    sundayCount: counts.sundays,
    regularDayCount: counts.regularDays,
    extraDayRatePkr,
    normalShiftHours,
    rosterCount: report.overview.rosterCount,
    namedRecords: rows.length,
    latestPdfStamp,
    rows,
  };
}
