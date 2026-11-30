/**
 * Company Paid Off / Compensatory Off / Extra Holiday Pay evaluation.
 *
 * HARD:
 * - Company holiday extra pay = salary daily rate (basic ÷ divisor), NOT PKR 2,000.
 * - Ordinary additional working days keep the separate PKR 2,000 policy.
 * - Comp / company off without work = normal salary only (no extra line).
 * - Never double-credit the same entitlement.
 */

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
  detail: string;
};

const asText = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : String(v));

/** Next calendar day YYYY-MM-DD. */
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
  if (rec.status === "company_off" || rec.status === "comp_off" || rec.status === "leave" || rec.status === "absent") {
    return false;
  }
  if (rec.verifiedWorkedHours != null && Number.isFinite(rec.verifiedWorkedHours) && rec.verifiedWorkedHours > 0) {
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
  const followUpDate = input.followUpDate != null ? asText(input.followUpDate).slice(0, 10) : nextCalendarDay(holidayDate);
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
      label: "Extra holiday pay (daily rate)",
      workedHoliday: true,
      hasWorkSignal: true,
      workedFollowUp: true,
      followUpDate,
      suggestedHolidayStatus: "present",
      needsHrReview: false,
      detail:
        "Worked holiday and follow-up day — one additional holiday payment at salary daily rate (not PKR 2,000 additional-day rate)",
    };
  }

  if (workedFollowUp === false || fRec?.status === "comp_off") {
    return {
      employeeId: e.id,
      holidayDate,
      scenario: "B",
      label: "Worked + Compensatory Off",
      workedHoliday: true,
      hasWorkSignal: true,
      workedFollowUp: false,
      followUpDate,
      suggestedHolidayStatus: "present",
      needsHrReview: false,
      detail:
        "Worked holiday; replacement day for Compensatory Paid Off — both covered by normal salary; no extra holiday pay",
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
    detail: "Worked holiday — choose Comp Off (B) or Extra holiday pay after follow-up day (C)",
  };
}

/** Holiday daily pay from monthly basic ÷ confirmed payroll divisor. */
export function holidayDailyPayPkr(
  monthlyBasicPkr: number,
  policy: PayrollPolicy,
): { ok: true; amountPkr: number } | { ok: false; code: "needs_policy_confirmation"; message: string } {
  const r = dailyRateFromMonthlyBasic(monthlyBasicPkr, policy);
  if (!r.ok) return r;
  return { ok: true, amountPkr: r.dailyPkr };
}

/** Apply scenario A mark onto a DayRec (preserves punches for audit). */
export function applyCompanyPaidOffStatus(rec: DayRec | undefined): DayRec {
  const base = rec ?? emptyDay();
  return {
    ...base,
    status: "company_off",
    note: base.note?.includes("Company Paid Off") ? base.note : [base.note, "Company Paid Off"].filter(Boolean).join(" · "),
  };
}

export function applyCompOffStatus(rec: DayRec | undefined): DayRec {
  const base = rec ?? emptyDay();
  return {
    ...base,
    status: "comp_off",
    note: base.note?.includes("Compensatory") ? base.note : [base.note, "Compensatory Paid Off"].filter(Boolean).join(" · "),
  };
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
