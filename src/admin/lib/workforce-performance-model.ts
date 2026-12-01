/**
 * Monthly Workforce Performance rollups — CEO scorecard over live attendance/perf.
 * Reuses buildMonthlyReportModel / calcDay; does not change formulas.
 * Exclude list is a report filter only (does not mutate store).
 */
import { monthDays } from "./calc";
import { ratingToReportStatus } from "./report-status";
import type { Data } from "./reports";
import {
  buildMonthlyReportModel,
  monthLabel,
  type EmpMonth,
  type MonthDayRow,
} from "./monthly-report-model";
import type { Rating } from "./types";

/** Display groups that mirror the owner scorecard (multiple dept names may merge). */
export const WORKFORCE_DEPT_GROUPS: { label: string; depts: string[] }[] = [
  { label: "Dispatch", depts: ["Dispatch"] },
  { label: "Accounts", depts: ["Accounts"] },
  { label: "Safety", depts: ["Safety"] },
  { label: "Management / HR", depts: ["Manager", "HR & Compliance"] },
  { label: "Booking / After Hours", depts: ["Booking", "After Hours"] },
];

export type WorkforceRatingBucket = "good" | "average" | "poor";

export type WorkforceEmpRow = {
  id: string;
  name: string;
  deptName: string;
  workingDays: number;
  hoursMin: number;
  goodDays: number;
  avgDays: number;
  poorDays: number;
  flagDays: number;
  lateCount: number;
  overBreakCount: number;
  missPunchCount: number;
  otMin: number;
  extraMin: number;
};

export type WorkforceDeptRow = {
  label: string;
  staff: number;
  hoursMin: number;
  goodDays: number;
  avgDays: number;
  poorDays: number;
  flagDays: number;
  otMin: number;
  extraMin: number;
};

export type WorkforcePoorDay = {
  employee: string;
  date: string; // YYYY-MM-DD
  dateLabel: string; // e.g. Nov 05
  reason: string;
};

export type WorkforceAvgIssueRow = {
  employee: string;
  avgDays: number;
  lateArrivals: number;
  overBreaks: number;
  missPunches: number;
  saturdayShort: number;
  summary: string;
};

export type WorkforcePerformanceModel = {
  month: string;
  monthLabel: string;
  periodLabel: string; // 01 - 30 NOV 2026
  empty: boolean;
  emptyMessage: string;
  included: WorkforceEmpRow[];
  excluded: { id: string; name: string; workingDays: number; hoursMin: number }[];
  departments: WorkforceDeptRow[];
  totals: {
    staff: number;
    workingDays: number;
    hoursMin: number;
    goodDays: number;
    avgDays: number;
    poorDays: number;
    ratedDays: number;
    goodPct: number;
    avgPct: number;
    poorPct: number;
    flagDays: number;
    lateCount: number;
    overBreakCount: number;
    missPunchCount: number;
    otMin: number;
    extraMin: number;
    otPlusExtraMin: number;
    staffWithPoorDays: number;
  };
  poorDays: WorkforcePoorDay[];
  avgIssues: WorkforceAvgIssueRow[];
  /** Callouts clarifying poor days inside multi-dept groups (e.g. Booking / After Hours). */
  groupPoorNotes: string[];
};

export type WorkforceModelOptions = {
  /** Employee ids omitted from the scorecard (e.g. Toqeer for Nov). */
  excludeEmployeeIds?: string[];
};

const asText = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : String(v));

function bucketRating(r: Rating | "" | null | undefined): WorkforceRatingBucket | null {
  const tone = ratingToReportStatus(r);
  if (!tone || tone === "note") return null;
  if (tone === "good") return "good";
  if (tone === "average") return "average";
  if (tone === "poor") return "poor";
  return null;
}

function countBuckets(emp: EmpMonth) {
  let good = 0;
  let avg = 0;
  let poor = 0;
  for (const d of emp.days) {
    const b = bucketRating(d.p?.rating);
    if (b === "good") good++;
    else if (b === "average") avg++;
    else if (b === "poor") poor++;
  }
  // Prefer day walk; fall back to ratingCounts if perf missing on days
  if (good + avg + poor === 0 && emp.ratingCounts) {
    good = (emp.ratingCounts.excellent ?? 0) + (emp.ratingCounts.good ?? 0);
    avg = emp.ratingCounts.average ?? 0;
    poor = (emp.ratingCounts.needs ?? 0) + (emp.ratingCounts.poor ?? 0);
  }
  return { good, avg, poor };
}

/** Compact violation text to match scorecard wording (Late 29m | 7m over break). */
export function formatWorkforceReason(violations: string[]): string {
  const parts = (Array.isArray(violations) ? violations : [])
    .map((v) => asText(v).trim())
    .filter(Boolean)
    .map((v) => {
      let s = v;
      s = s.replace(/^Miss punch$/i, "Missing punch");
      s = s.replace(/^Late (\d+) min$/i, "Late $1m");
      s = s.replace(/^(\d+) min over break$/i, "$1m over break");
      s = s.replace(/Saturday target missed.*/i, "Saturday short");
      return s;
    });
  return parts.join("  |  ") || "—";
}

function dateLabel(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  const mon = new Date(y, m - 1, 1).toLocaleDateString("en-US", { month: "short" });
  return `${mon} ${String(d).padStart(2, "0")}`;
}

function periodLabel(month: string): string {
  const days = monthDays(month);
  if (!days.length) return month;
  const first = days[0]!;
  const last = days[days.length - 1]!;
  const [, m] = month.split("-").map(Number);
  const mon = new Date(2000, (m ?? 1) - 1, 1)
    .toLocaleDateString("en-US", { month: "short" })
    .toUpperCase();
  const y = month.slice(0, 4);
  return `${first.slice(8)} - ${last.slice(8)} ${mon} ${y}`;
}

function toEmpRow(emp: EmpMonth): WorkforceEmpRow {
  const { good, avg, poor } = countBuckets(emp);
  return {
    id: emp.employee.id,
    name: emp.employee.name,
    deptName: emp.deptName,
    workingDays: emp.workingDays,
    hoursMin: emp.hoursMin,
    goodDays: good,
    avgDays: avg,
    poorDays: poor,
    flagDays: emp.violationDays,
    lateCount: emp.lateCount,
    overBreakCount: emp.overBreakCount,
    missPunchCount: emp.missPunchCount,
    otMin: emp.otMin,
    extraMin: emp.extraMin,
  };
}

function sumRows(rows: WorkforceEmpRow[]) {
  return rows.reduce(
    (a, r) => ({
      staff: a.staff + 1,
      workingDays: a.workingDays + r.workingDays,
      hoursMin: a.hoursMin + r.hoursMin,
      goodDays: a.goodDays + r.goodDays,
      avgDays: a.avgDays + r.avgDays,
      poorDays: a.poorDays + r.poorDays,
      flagDays: a.flagDays + r.flagDays,
      lateCount: a.lateCount + r.lateCount,
      overBreakCount: a.overBreakCount + r.overBreakCount,
      missPunchCount: a.missPunchCount + r.missPunchCount,
      otMin: a.otMin + r.otMin,
      extraMin: a.extraMin + r.extraMin,
    }),
    {
      staff: 0,
      workingDays: 0,
      hoursMin: 0,
      goodDays: 0,
      avgDays: 0,
      poorDays: 0,
      flagDays: 0,
      lateCount: 0,
      overBreakCount: 0,
      missPunchCount: 0,
      otMin: 0,
      extraMin: 0,
    },
  );
}

function buildDeptRows(rows: WorkforceEmpRow[]): WorkforceDeptRow[] {
  const used = new Set<string>();
  const out: WorkforceDeptRow[] = [];
  for (const g of WORKFORCE_DEPT_GROUPS) {
    const members = rows.filter((r) => g.depts.some((d) => d.toLowerCase() === r.deptName.toLowerCase()));
    if (!members.length) continue;
    members.forEach((m) => used.add(m.id));
    const s = sumRows(members);
    out.push({
      label: g.label,
      staff: s.staff,
      hoursMin: s.hoursMin,
      goodDays: s.goodDays,
      avgDays: s.avgDays,
      poorDays: s.poorDays,
      flagDays: s.flagDays,
      otMin: s.otMin,
      extraMin: s.extraMin,
    });
  }
  // Any leftover departments as their own rows
  const leftovers = rows.filter((r) => !used.has(r.id));
  const byDept = new Map<string, WorkforceEmpRow[]>();
  for (const r of leftovers) {
    const list = byDept.get(r.deptName) ?? [];
    list.push(r);
    byDept.set(r.deptName, list);
  }
  for (const [label, members] of [...byDept.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const s = sumRows(members);
    out.push({
      label,
      staff: s.staff,
      hoursMin: s.hoursMin,
      goodDays: s.goodDays,
      avgDays: s.avgDays,
      poorDays: s.poorDays,
      flagDays: s.flagDays,
      otMin: s.otMin,
      extraMin: s.extraMin,
    });
  }
  return out;
}

function collectPoorDays(emps: EmpMonth[]): WorkforcePoorDay[] {
  const out: WorkforcePoorDay[] = [];
  for (const emp of emps) {
    for (const d of emp.days) {
      if (bucketRating(d.p?.rating) !== "poor") continue;
      out.push({
        employee: emp.employee.name,
        date: d.date,
        dateLabel: dateLabel(d.date),
        reason: formatWorkforceReason(Array.isArray(d.c.violations) ? d.c.violations : []),
      });
    }
  }
  out.sort((a, b) => a.date.localeCompare(b.date) || a.employee.localeCompare(b.employee));
  return out;
}

function avgDayIssues(days: MonthDayRow[]) {
  let lateArrivals = 0;
  let overBreaks = 0;
  let missPunches = 0;
  let saturdayShort = 0;
  for (const d of days) {
    if (bucketRating(d.p?.rating) !== "average") continue;
    if (d.c.lateLevel === "late") lateArrivals++;
    if (d.c.breakLevel === "over") overBreaks++;
    if (d.c.missPunch) missPunches++;
    if (d.c.satTargetMiss) saturdayShort++;
  }
  return { lateArrivals, overBreaks, missPunches, saturdayShort };
}

function formatAvgSummary(i: {
  lateArrivals: number;
  overBreaks: number;
  missPunches: number;
  saturdayShort: number;
}): string {
  const parts: string[] = [];
  if (i.lateArrivals) parts.push(`Late arrivals: ${i.lateArrivals}`);
  if (i.overBreaks) parts.push(`Over breaks: ${i.overBreaks}`);
  if (i.missPunches) parts.push(`Miss punches: ${i.missPunches}`);
  if (i.saturdayShort) parts.push(`Saturday short: ${i.saturdayShort}`);
  return parts.join("  |  ") || "No counted issues on average-rated days";
}

function collectAvgIssues(emps: EmpMonth[]): WorkforceAvgIssueRow[] {
  const out: WorkforceAvgIssueRow[] = [];
  for (const emp of emps) {
    const { good: _g, avg, poor: _p } = countBuckets(emp);
    if (avg <= 0) continue;
    const issues = avgDayIssues(emp.days);
    out.push({
      employee: emp.employee.name,
      avgDays: avg,
      ...issues,
      summary: formatAvgSummary(issues),
    });
  }
  return out;
}

function groupPoorNotes(rows: WorkforceEmpRow[]): string[] {
  const notes: string[] = [];
  for (const g of WORKFORCE_DEPT_GROUPS) {
    if (g.depts.length < 2) continue;
    const members = rows.filter((r) => g.depts.some((d) => d.toLowerCase() === r.deptName.toLowerCase()));
    if (!members.length) continue;
    if (!members.some((m) => m.poorDays > 0) && !members.some((m) => m.avgDays > 0)) continue;
    // Always clarify membership when group merges depts and anyone has poor days,
    // or when the group is Booking / After Hours style (owner callout).
    if (!members.some((m) => m.poorDays > 0) && g.depts.length < 2) continue;
    const bits = members.map((m) => `${m.name.split(" ")[0]} = ${m.poorDays} Poor Day${m.poorDays === 1 ? "" : "s"}`);
    if (members.some((m) => m.poorDays > 0) || g.label.includes("/")) {
      notes.push(`${g.label}: ${bits.join("; ")}.`);
    }
  }
  return notes;
}

/**
 * Build the workforce performance scorecard for a month.
 * Live data only — figures come from the same EmpMonth rollups as Full HR Audit.
 */
export function buildWorkforcePerformanceModel(
  data: Data,
  month: string,
  opts: WorkforceModelOptions = {},
): WorkforcePerformanceModel {
  const exclude = new Set((opts.excludeEmployeeIds ?? []).map((id) => asText(id)).filter(Boolean));
  const base = buildMonthlyReportModel(data, month);
  const withRecords = Array.isArray(base.attendanceRows) ? base.attendanceRows : [];
  const includedEmps = withRecords.filter((e) => !exclude.has(e.employee.id));
  const excludedEmps = withRecords.filter((e) => exclude.has(e.employee.id));

  const included = includedEmps.map(toEmpRow);
  const excluded = excludedEmps.map((e) => ({
    id: e.employee.id,
    name: e.employee.name,
    workingDays: e.workingDays,
    hoursMin: e.hoursMin,
  }));

  const empty = included.length === 0;
  const emptyMessage = exclude.size
    ? `No included employees have attendance records for ${monthLabel(month)}. Adjust the employee include list or pick another month.`
    : `No attendance records for ${monthLabel(month)}. Enter attendance before generating this report.`;

  const s = sumRows(included);
  const ratedDays = s.goodDays + s.avgDays + s.poorDays;
  const pct = (n: number) => (ratedDays > 0 ? Math.round((n / ratedDays) * 1000) / 10 : 0);

  return {
    month,
    monthLabel: monthLabel(month),
    periodLabel: periodLabel(month),
    empty,
    emptyMessage,
    included,
    excluded,
    departments: buildDeptRows(included),
    totals: {
      ...s,
      ratedDays,
      goodPct: pct(s.goodDays),
      avgPct: pct(s.avgDays),
      poorPct: pct(s.poorDays),
      otPlusExtraMin: s.otMin + s.extraMin,
      staffWithPoorDays: included.filter((r) => r.poorDays > 0).length,
    },
    poorDays: empty ? [] : collectPoorDays(includedEmps),
    avgIssues: empty ? [] : collectAvgIssues(includedEmps),
    groupPoorNotes: empty ? [] : groupPoorNotes(included),
  };
}

/** Hours for scorecard tables — always two decimals with thousands separators. */
export function fmtWorkforceHours(min: number): string {
  const n = min / 60;
  const fixed = n.toFixed(2);
  const [whole, frac] = fixed.split(".") as [string, string];
  const withCommas = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${withCommas}.${frac}`;
}

/** OT column — whole hours without trailing .00 when exact; else two decimals. */
export function fmtWorkforceOt(min: number): string {
  const n = min / 60;
  if (Math.abs(n - Math.round(n)) < 0.005) return String(Math.round(n));
  return n.toFixed(2);
}

/** Extra / additional hours — always two decimals (matches reference EXTRA HRS). */
export function fmtWorkforceExtra(min: number): string {
  return (min / 60).toFixed(2);
}
