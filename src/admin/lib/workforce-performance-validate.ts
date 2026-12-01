/**
 * Pre-finalize validation for Monthly Workforce Performance.
 * Failures → Needs Review. Never invents poor-day reasons.
 */
import type { WorkforcePerformanceModel } from "./workforce-performance-model";

export type WorkforceValidationIssue = {
  code: string;
  message: string;
};

export type WorkforceValidationResult = {
  ok: boolean;
  issues: WorkforceValidationIssue[];
};

export function validateWorkforcePerformanceModel(
  model: WorkforcePerformanceModel,
): WorkforceValidationResult {
  const issues: WorkforceValidationIssue[] = [];

  if (model.empty) {
    issues.push({
      code: "empty_month",
      message: model.emptyMessage || "No included employees with attendance for this month.",
    });
    return { ok: false, issues };
  }

  const t = model.totals;
  const sumGood = model.included.reduce((a, e) => a + e.goodDays, 0);
  const sumAvg = model.included.reduce((a, e) => a + e.avgDays, 0);
  const sumPoor = model.included.reduce((a, e) => a + e.poorDays, 0);
  const sumDays = model.included.reduce((a, e) => a + e.workingDays, 0);
  const sumHours = model.included.reduce((a, e) => a + e.hoursMin, 0);
  const sumOt = model.included.reduce((a, e) => a + e.otMin, 0);
  const sumExtra = model.included.reduce((a, e) => a + e.extraMin, 0);
  const sumFlags = model.included.reduce((a, e) => a + e.flagDays, 0);

  if (t.goodDays !== sumGood || t.avgDays !== sumAvg || t.poorDays !== sumPoor) {
    issues.push({
      code: "rating_total_mismatch",
      message: "Rating totals do not match the sum of included employees.",
    });
  }
  if (t.ratedDays !== t.goodDays + t.avgDays + t.poorDays) {
    issues.push({
      code: "rated_days_mismatch",
      message: "Rated-day total does not equal Good + Average + Poor.",
    });
  }
  if (t.workingDays !== sumDays) {
    issues.push({
      code: "working_days_mismatch",
      message: "Working-day total does not match included employees.",
    });
  }
  if (Math.abs(t.hoursMin - sumHours) > 0.5) {
    issues.push({
      code: "hours_mismatch",
      message: "Hours total does not match included employees.",
    });
  }
  if (Math.abs(t.otMin - sumOt) > 0.5 || Math.abs(t.extraMin - sumExtra) > 0.5) {
    issues.push({
      code: "ot_extra_mismatch",
      message: "OT / additional-hour totals do not match included employees.",
    });
  }
  if (t.flagDays !== sumFlags) {
    issues.push({
      code: "flag_mismatch",
      message: "Flag-day total does not match included employees.",
    });
  }
  if (t.staff !== model.included.length) {
    issues.push({
      code: "staff_mismatch",
      message: "Staff count does not match included employee rows.",
    });
  }
  if (t.staffWithPoorDays !== model.included.filter((e) => e.poorDays > 0).length) {
    issues.push({
      code: "poor_staff_mismatch",
      message: "Staff-with-poor-days count is inconsistent.",
    });
  }
  if (model.poorDays.length !== t.poorDays) {
    issues.push({
      code: "poor_day_list_mismatch",
      message: `Poor-day detail list (${model.poorDays.length}) does not match poor-day total (${t.poorDays}).`,
    });
  }

  // Never invent reasons — surface missing attendance facts as Needs Review.
  for (const p of model.poorDays) {
    if (!p.reason || p.reason === "—") {
      issues.push({
        code: "missing_poor_reason",
        message: `Poor-rated day for ${p.employee} on ${p.dateLabel} has no recorded attendance fact (reason not invented).`,
      });
    }
  }

  return { ok: issues.length === 0, issues };
}
