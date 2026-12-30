/**
 * Company Paid Off / Compensatory Off / Extra Holiday Pay evaluation.
 *
 * HARD:
 * - Company holiday extra pay = salary daily rate (basic ÷ divisor), NOT PKR 2,000.
 * - Ordinary additional working days keep the separate PKR 2,000 policy.
 * - Comp / company off without work = normal salary only (no extra line).
 * - Never double-credit the same entitlement (one credit per employee+event).
 * - Approved Company / Comp Paid Off permanently suppress Miss / Late / Early.
 */

import { WARNING_KINDS } from "./attendance-override";
import { calcDay } from "./calc";
import { dailyRateFromMonthlyBasic, type PayrollPolicy } from "./payroll-policy";
import type { DayRec, Dept, Employee, Settings } from "./types";

export type CompanyOffScenario = "A" | "B" | "C" | "D";

export type CompanyOffEval = {
  employeeId: string;
  holidayDate: string;
  scenario: CompanyOffScenario;
  /** Human label for UI / ledger. */
  label: string;
  workedHoliday: boolean;
  /** True when punches / verified hours show work on the holiday. */
  hasWorkSignal: boolean;
  /** Following scheduled day worked (for scenario C). */
  workedFollowUp: boolean | null;
  followUpDate: string | null;
  /** Suggested DayRec.status for the holiday when approving A. */
  suggestedHolidayStatus: "company_off" | "present";
  needsHrReview: boolean;
  /** Safe for bulk-approve without HR choice (A, or D with no work). */
  safeBulkApprove: boolean;
  detail: string;
};

const asText = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : String(v));

/** Stable entitlement id — one credit / extra-pay per employee+event. */
export function holidayEntitlementId(eventId: string, employeeId: string): string {
  return `${asText(eventId)}|${asText(employeeId)}`;
}

/** Next calendar day YYYY-MM-DD (civil date arithmetic; TZ-agnostic calendar). */
export function nextCalendarDay(date: string): string {
  const y = +date.slice(0, 4);
  const m = +date.slice(5, 7) - 1;
  const d = +date.slice(8, 10);
  const dt = new Date(y, m, d);
  dt.setDate(dt.getDate() + 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

function hasWorkSignal(rec: DayRec | undefined, c: ReturnType<typeof calcDay> | null): boolean {
  if (!rec) return false;
  if (
    rec.status === "company_off" ||
    rec.status === "comp_off" ||
    rec.status === "leave" ||
    rec.status === "absent"
  ) {
    return false;
  }
  // Provisional alone never earns a holiday credit (even with machine punches).
  if (rec.provisional) {
    return !!(
      rec.verifiedWorkedHours != null &&
      Number.isFinite(rec.verifiedWorkedHours) &&
      rec.verifiedWorkedHours > 0
    );
  }
  if (rec.holidayWorked) return true;
  if (
    rec.verifiedWorkedHours != null &&
    Number.isFinite(rec.verifiedWorkedHours) &&
    rec.verifiedWorkedHours > 0
  ) {
    return true;
  }
  if (c?.worked != null && c.worked > 0) return true;
  if (rec.in != null || rec.out != null) return true;
  return false;
}

/**
 * Evaluate one employee against a company paid-off (holiday) date.
 * `followUpRec` is the next calendar day (or HR-chosen replacement day when provided).
 */
export function evaluateCompanyOffEmployee(input: {
  employee: Employee;
  dept: Dept | undefined;
  settings: Settings;
  holidayDate: string;
  holidayRec: DayRec | undefined;
  followUpDate?: string | null;
  followUpRec?: DayRec | undefined;
}): CompanyOffEval {
  const e = input.employee;
  const holidayDate = asText(input.holidayDate).slice(0, 10);
  const followUpDate =
    input.followUpDate != null
      ? asText(input.followUpDate).slice(0, 10)
      : nextCalendarDay(holidayDate);
  const hRec = input.holidayRec;
  const hCalc = hRec ? calcDay(e, input.dept, holidayDate, hRec, input.settings) : null;
  const workedHoliday = hasWorkSignal(hRec, hCalc);

  const fRec = input.followUpRec;
  const fCalc = fRec ? calcDay(e, input.dept, followUpDate, fRec, input.settings) : null;
  const workedFollowUp = fRec != null ? hasWorkSignal(fRec, fCalc) : null;

  if (!workedHoliday) {
    // A: takes company paid off. D when neither day worked (still company_off on holiday only).
    const neither = workedFollowUp === false;
    return {
      employeeId: e.id,
      holidayDate,
      scenario: neither ? "D" : "A",
      label: neither ? "Company Paid Off (neither day worked)" : "Company Paid Off",
      workedHoliday: false,
      hasWorkSignal: false,
      workedFollowUp,
      followUpDate,
      suggestedHolidayStatus: "company_off",
      needsHrReview: false,
      safeBulkApprove: true,
      detail: neither
        ? "Did not work holiday; follow-up also not worked — Monday Company Paid Off only; Tuesday normal rules"
        : "No work on holiday — Company Paid Off; normal salary; no extra payment; no absence deduction",
    };
  }

  if (workedFollowUp === true) {
    return {
      employeeId: e.id,
      holidayDate,
      scenario: "C",
      label: "Holiday Worked — convert credit or Comp Off",
      workedHoliday: true,
      hasWorkSignal: true,
      workedFollowUp: true,
      followUpDate,
      suggestedHolidayStatus: "present",
      needsHrReview: false,
      safeBulkApprove: true,
      detail:
        "Worked holiday and follow-up — grant one holiday credit; convert to Extra Paid Day (daily rate) or use as Comp Off (not PKR 2,000)",
    };
  }

  if (workedFollowUp === false || fRec?.status === "comp_off") {
    return {
      employeeId: e.id,
      holidayDate,
      scenario: "B",
      label: "Holiday Worked — Comp Off credit",
      workedHoliday: true,
      hasWorkSignal: true,
      workedFollowUp: false,
      followUpDate,
      suggestedHolidayStatus: "present",
      needsHrReview: false,
      safeBulkApprove: true,
      detail:
        "Worked holiday — grant one Comp Off credit (HR chooses date) or convert to Extra Paid Day at salary daily rate",
    };
  }

  return {
    employeeId: e.id,
    holidayDate,
    scenario: "D",
    label: "Needs HR Review",
    workedHoliday: true,
    hasWorkSignal: true,
    workedFollowUp: null,
    followUpDate,
    suggestedHolidayStatus: "present",
    needsHrReview: true,
    safeBulkApprove: false,
    detail:
      "Worked holiday — grant one credit; choose Comp Off date or convert to Extra holiday pay",
  };
}

/** Holiday daily pay from monthly basic ÷ confirmed payroll divisor. */
export function holidayDailyPayPkr(
  monthlyBasicPkr: number,
  policy: PayrollPolicy,
):
  | { ok: true; amountPkr: number }
  | { ok: false; code: "needs_policy_confirmation"; message: string } {
  const r = dailyRateFromMonthlyBasic(monthlyBasicPkr, policy);
  if (!r.ok) return r;
  return { ok: true, amountPkr: r.dailyPkr };
}

function emptyDay(): DayRec {
  return {
    status: "present",
    in: null,
    bin: null,
    bout: null,
    out: null,
    noBreak: false,
    otMarked: false,
    otMode: "auto",
    otHours: 0,
    extraHours: null,
    leavePaid: true,
    halfReason: "",
    note: "",
  };
}

/** Suppress Miss / Late / Early permanently while keeping punches for audit. */
function withPaidOffSuppressions(
  base: DayRec,
  status: "company_off" | "comp_off",
  noteLabel: string,
): DayRec {
  const note = base.note?.includes(noteLabel)
    ? base.note
    : [base.note, noteLabel].filter(Boolean).join(" · ");
  const next: DayRec = {
    ...base,
    status,
    holidayWorked: false,
    holidayAdditionalDay: false,
    provisional: false,
    resolvedWarnings: [...WARNING_KINDS],
    note,
  };
  delete next.provisionalBy;
  delete next.provisionalAt;
  delete next.provisionalReason;
  delete next.provisionalOriginalStatus;
  delete next.reconciliationStatus;
  return next;
}

/** Apply scenario A mark onto a DayRec (preserves punches for audit). */
export function applyCompanyPaidOffStatus(rec: DayRec | undefined): DayRec {
  return withPaidOffSuppressions(rec ?? emptyDay(), "company_off", "Company Paid Off");
}

export function applyCompOffStatus(rec: DayRec | undefined): DayRec {
  return withPaidOffSuppressions(rec ?? emptyDay(), "comp_off", "Compensatory Paid Off");
}

/** Mark holiday as Present — Holiday Worked (real hours; earns one credit). */
export function applyHolidayWorkedStatus(rec: DayRec | undefined): DayRec {
  const base = rec ?? emptyDay();
  const note = base.note?.includes("Holiday Worked")
    ? base.note
    : [base.note, "Holiday Worked"].filter(Boolean).join(" · ");
  const next: DayRec = {
    ...base,
    status: base.status === "half" ? "half" : "present",
    holidayWorked: true,
    // Provisional alone cannot grant credit — clear provisional when approving holiday worked.
    provisional: false,
    note,
  };
  delete next.provisionalBy;
  delete next.provisionalAt;
  delete next.provisionalReason;
  delete next.provisionalOriginalStatus;
  return next;
}

/**
 * calcDay already early-returns for company_off / comp_off.
 * This helper documents + asserts suppression for tests / UI gates.
 */
export function paidOffSuppressesWarnings(rec: Pick<DayRec, "status"> | undefined | null): boolean {
  return rec?.status === "company_off" || rec?.status === "comp_off";
}
