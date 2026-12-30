/**
 * Daily attendance list row status — visual classification only.
 * Does not change calcDay / payroll / punch formulas.
 */

import { isManualOverride } from "./attendance-override";
import type { DayCalc } from "./calc";
import type { DayRec } from "./types";

/** Primary exclusive bucket for counters / filters (no double-count). */
export type AttRowKind =
  | "not_entered"
  | "provisional"
  | "hr_verified"
  | "complete"
  | "in_progress"
  | "leave"
  | "absent"
  | "company_off"
  | "comp_off"
  | "holiday_worked";

export type AttRowStatus = {
  kind: AttRowKind;
  /** Bold status label shown on the row (UNSAVED when dirty). */
  label: string;
  /** CSS modifier: att-row--* */
  tone:
    | "complete"
    | "not-entered"
    | "in-progress"
    | "provisional"
    | "leave"
    | "absent"
    | "company-off"
    | "comp-off"
    | "holiday-worked"
    | "unsaved";
  /** Local edits since last successful Save. */
  dirty: boolean;
  /** Counts toward “Completed” summary. */
  countsAsCompleted: boolean;
};

export type AttRowFilter =
  "all" | "not_entered" | "in_progress" | "completed" | "hr_verified" | "provisional";

/** Stable fingerprint for dirty/unsaved detection. */
export function attendanceRecFingerprint(rec: DayRec | undefined | null): string {
  if (!rec) return "";
  const keys: (keyof DayRec)[] = [
    "status",
    "in",
    "bin",
    "bout",
    "out",
    "noBreak",
    "otMarked",
    "otMode",
    "otHours",
    "extraHours",
    "doubleShift",
    "extraMarked",
    "leavePaid",
    "leavePaidFromMonth",
    "leaveEmergencyReason",
    "presentOnly",
    "halfReason",
    "note",
    "entryMode",
    "verifiedWorkedHours",
    "hrVerified",
    "holidayWorked",
    "holidayAdditionalDay",
    "companyHolidayId",
    "provisional",
  ];
  const o: Record<string, unknown> = {};
  for (const k of keys) {
    const v = rec[k];
    if (v !== undefined) o[k] = v;
  }
  return JSON.stringify(o);
}

function presentComplete(rec: DayRec, c: DayCalc): boolean {
  if (rec.presentOnly && rec.status === "present") return true;
  if (
    isManualOverride(rec) &&
    rec.verifiedWorkedHours != null &&
    Number.isFinite(rec.verifiedWorkedHours)
  ) {
    return true;
  }
  if (rec.in != null && rec.out != null) return true;
  if (c.worked != null && c.worked > 0 && !c.missPunch) return true;
  return false;
}

function baseClassify(
  rec: DayRec | undefined,
  c: DayCalc,
): Omit<AttRowStatus, "dirty" | "label" | "tone"> & {
  label: string;
  tone: Exclude<AttRowStatus["tone"], "unsaved">;
} {
  if (!rec) {
    return {
      kind: "not_entered",
      label: "NOT ENTERED",
      tone: "not-entered",
      countsAsCompleted: false,
    };
  }

  // Precedence: Paid Off > Comp Off > Leave/Absent > Holiday Worked > Normal > Provisional
  if (rec.status === "company_off") {
    return {
      kind: "company_off",
      label: "COMPANY PAID OFF",
      tone: "company-off",
      countsAsCompleted: true,
    };
  }
  if (rec.status === "comp_off") {
    return {
      kind: "comp_off",
      label: "COMPENSATORY OFF",
      tone: "comp-off",
      countsAsCompleted: true,
    };
  }
  if (rec.status === "leave") {
    return {
      kind: "leave",
      label: rec.leavePaid ? "PAID LEAVE" : "UNPAID LEAVE",
      tone: "leave",
      countsAsCompleted: true,
    };
  }
  if (rec.status === "absent") {
    return {
      kind: "absent",
      label: "ABSENT",
      tone: "absent",
      countsAsCompleted: true,
    };
  }
  if (rec.holidayAdditionalDay && !c.extraDay) {
    return {
      kind: "in_progress",
      label: "HOLIDAY WORK — HOURS PENDING",
      tone: "in-progress",
      countsAsCompleted: false,
    };
  }
  if (rec.holidayWorked) {
    return {
      kind: "holiday_worked",
      label: rec.holidayAdditionalDay ? "HOLIDAY ADDITIONAL DAY" : "HOLIDAY WORKED",
      tone: "holiday-worked",
      countsAsCompleted: true,
    };
  }
  if (rec.provisional) {
    return {
      kind: "provisional",
      label: "PROVISIONAL",
      tone: "provisional",
      countsAsCompleted: false,
    };
  }

  if (isManualOverride(rec) && rec.hrVerified) {
    return {
      kind: "hr_verified",
      label: "HR VERIFIED",
      tone: "complete",
      countsAsCompleted: true,
    };
  }

  if (presentComplete(rec, c)) {
    return {
      kind: "complete",
      label: "COMPLETE",
      tone: "complete",
      countsAsCompleted: true,
    };
  }

  const inProgressLabel =
    rec.in != null && rec.out == null && !(isManualOverride(rec) && rec.verifiedWorkedHours != null)
      ? "IN PROGRESS"
      : "INCOMPLETE";

  return {
    kind: "in_progress",
    label: inProgressLabel,
    tone: "in-progress",
    countsAsCompleted: false,
  };
}

/**
 * Classify one employee row for the selected date.
 * `rec` undefined = no persisted attendance record (NOT ENTERED).
 * `dirty` = local edits since last successful Save → label UNSAVED (kind kept for counters/filters).
 */
export function classifyAttendanceRow(input: {
  rec: DayRec | undefined;
  calc: DayCalc;
  dirty?: boolean;
}): AttRowStatus {
  const base = baseClassify(input.rec, input.calc);
  const dirty = !!input.dirty;
  if (!dirty) return { ...base, dirty: false };
  return {
    ...base,
    dirty: true,
    label: "UNSAVED",
    tone: "unsaved",
  };
}

export function matchesAttRowFilter(status: AttRowStatus, filter: AttRowFilter): boolean {
  if (filter === "all") return true;
  if (filter === "not_entered") return status.kind === "not_entered";
  if (filter === "in_progress") return status.kind === "in_progress";
  if (filter === "hr_verified") return status.kind === "hr_verified";
  if (filter === "provisional") return status.kind === "provisional";
  if (filter === "completed") return status.countsAsCompleted;
  return true;
}

export type AttRowCounters = {
  total: number;
  completed: number;
  hrVerified: number;
  notEntered: number;
  inProgress: number;
  provisional: number;
};

/**
 * Exclusive primary buckets from persisted (non-dirty) kinds — each employee once.
 * HR Verified is included in Completed and also reported separately.
 */
export function summarizeAttRowStatuses(statuses: AttRowStatus[]): AttRowCounters {
  const list = Array.isArray(statuses) ? statuses : [];
  const out: AttRowCounters = {
    total: list.length,
    completed: 0,
    hrVerified: 0,
    notEntered: 0,
    inProgress: 0,
    provisional: 0,
  };
  for (const s of list) {
    if (s.kind === "not_entered") out.notEntered++;
    else if (s.kind === "provisional") out.provisional++;
    else if (s.kind === "hr_verified") {
      out.hrVerified++;
      out.completed++;
    } else if (s.kind === "in_progress") out.inProgress++;
    else if (s.countsAsCompleted) out.completed++;
  }
  return out;
}

export const ATT_ROW_FILTER_CHIPS: { id: AttRowFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "not_entered", label: "Not Entered" },
  { id: "in_progress", label: "In Progress" },
  { id: "completed", label: "Completed" },
  { id: "hr_verified", label: "HR Verified" },
  { id: "provisional", label: "Provisional" },
];
