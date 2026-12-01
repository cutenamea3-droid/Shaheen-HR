/**
 * Optional Temporary Month-End Attendance — provisional Present while punches pending.
 * OFF by default (settings.temporaryMonthEndEnabled). Does not invent hours/out.
 * Never overwrites Manual HR Verified.
 */

import { isManualOverride, isOverrideProtected } from "./attendance-override";
import { weekday } from "./calc";
import type { DayRec, Dept, Settings, Status } from "./types";

const asText = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : String(v));

/** Typical month-end calendar days (28–31 when they exist). */
export function isTypicalMonthEndDate(date: string): boolean {
  const d = asText(date).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const day = +d.slice(8, 10);
  if (day < 28 || day > 31) return false;
  // Ensure the date is valid (e.g. Feb 30 invalid)
  const y = +d.slice(0, 4);
  const m = +d.slice(5, 7) - 1;
  const dt = new Date(y, m, day);
  return dt.getFullYear() === y && dt.getMonth() === m && dt.getDate() === day;
}

export function isTempMonthEndEnabled(settings: Pick<Settings, "temporaryMonthEndEnabled"> | null | undefined): boolean {
  return !!settings?.temporaryMonthEndEnabled;
}

export function isProvisional(rec: DayRec | null | undefined): boolean {
  return !!rec?.provisional;
}

/**
 * Whether miss-out / early-out should be suppressed for a provisional row
 * while the authorized shift is still ongoing (or out still pending).
 */
export function suppressProvisionalOutViolations(
  rec: DayRec,
  dept: Dept | undefined,
  date: string,
  nowMinOfDay?: number,
): boolean {
  if (!rec.provisional) return false;
  if (rec.out != null) return false;
  // No out yet — provisional hours pending; do not treat as Early Out / miss-out violation.
  void dept;
  void date;
  void nowMinOfDay;
  return true;
}

export type ApplyProvisionalResult =
  | { ok: true; rec: DayRec }
  | { ok: false; error: string };

/** Mark Present — Provisional. Refuses Manual HR Verified rows. */
export function applyProvisionalPresent(
  existing: DayRec | null | undefined,
  opts: { who: string; reason?: string; at?: number },
): ApplyProvisionalResult {
  if (existing && isOverrideProtected(existing) && existing.hrVerified) {
    return { ok: false, error: "Cannot apply Temporary Present over Manual HR Verified" };
  }
  if (existing && isManualOverride(existing) && existing.hrVerified) {
    return { ok: false, error: "Cannot apply Temporary Present over Manual HR Verified" };
  }
  const base = existing
    ? { ...existing }
    : ({
        status: "present" as Status,
        in: null,
        bin: null,
        bout: null,
        out: null,
        noBreak: false,
        otMarked: false,
        otMode: "auto" as const,
        otHours: 0,
        extraHours: null,
        leavePaid: true,
        halfReason: "",
        note: "",
      } satisfies DayRec);

  // Do not invent punches or hours.
  const originalStatus = existing?.status;
  const rec: DayRec = {
    ...base,
    status: "present",
    provisional: true,
    provisionalBy: asText(opts.who).trim() || "HR",
    provisionalAt: typeof opts.at === "number" && Number.isFinite(opts.at) ? opts.at : Date.now(),
    provisionalReason: asText(opts.reason).trim(),
    reconciliationStatus: "pending",
    // Never auto OT / extra day from temporary mark
    otMarked: false,
    doubleShift: false,
    extraMarked: false,
    note: base.note?.includes("Provisional")
      ? base.note
      : [base.note, "Present — Provisional (hours pending)"].filter(Boolean).join(" · "),
  };
  if (originalStatus) rec.provisionalOriginalStatus = originalStatus;
  return { ok: true, rec };
}

export function removeProvisionalPresent(rec: DayRec): DayRec {
  if (!rec.provisional) return rec;
  const { reconciliationStatus: _rs, ...rest } = rec;
  void _rs;
  const next: DayRec = {
    ...rest,
    provisional: false,
  };
  // Restore prior status if we had one and there are still no punches
  if (rec.provisionalOriginalStatus && rec.in == null && rec.out == null) {
    next.status = rec.provisionalOriginalStatus;
  }
  return next;
}

export type ReconcileResult =
  | { ok: true; rec: DayRec; action: "reconciled" | "unchanged" | "needs_review" }
  | { ok: false; error: string };

/**
 * When complete punches arrive on a provisional row, clear provisional and finalize.
 * Manual HR Verified is never overwritten.
 */
export function reconcileProvisionalIfComplete(rec: DayRec): ReconcileResult {
  if (!rec.provisional) return { ok: true, rec, action: "unchanged" };
  if (isOverrideProtected(rec) && rec.hrVerified) {
    return {
      ok: true,
      rec: { ...rec, reconciliationStatus: "needs_review" },
      action: "needs_review",
    };
  }
  const hasIn = rec.in != null;
  const hasOut = rec.out != null;
  if (hasIn && hasOut) {
    return {
      ok: true,
      rec: {
        ...rec,
        provisional: false,
        reconciliationStatus: "reconciled",
        // Keep provisional* audit fields for history
      },
      action: "reconciled",
    };
  }
  // Incomplete punches stay provisional; if conflict markers needed, HR review
  if (rec.reconciliationStatus === "needs_review") {
    return { ok: true, rec, action: "needs_review" };
  }
  return { ok: true, rec, action: "unchanged" };
}

/** Merge ZKBio / fill punches onto provisional without inventing hours; protect Manual Verified. */
export function mergePunchesOntoProvisional(
  existing: DayRec | null | undefined,
  incoming: Partial<DayRec>,
): DayRec {
  if (existing && isOverrideProtected(existing)) {
    // Manual override: do not overwrite protected punches
    const next = { ...existing };
    for (const [k, v] of Object.entries(incoming)) {
      if (["in", "bin", "bout", "out", "punchInAt", "punchOutAt", "verifiedWorkedHours", "hrVerified", "status"].includes(k)) {
        continue;
      }
      (next as Record<string, unknown>)[k] = v;
    }
    if (existing.provisional) {
      return { ...next, reconciliationStatus: "needs_review" };
    }
    return next;
  }
  const base = existing ?? {
    status: "present" as Status,
    in: null,
    bin: null,
    bout: null,
    out: null,
    noBreak: false,
    otMarked: false,
    otMode: "auto" as const,
    otHours: 0,
    extraHours: null,
    leavePaid: true,
    halfReason: "",
    note: "",
  };
  // Preserve HR Custom OT claim across ZK/fill merges (independent of punch completeness).
  const priorCustomOt =
    !!base.otMarked && base.otMode === "custom" && Number(base.otHours) > 0
      ? { otMarked: true as const, otMode: "custom" as const, otHours: Number(base.otHours) }
      : null;
  const merged: DayRec = { ...base, ...incoming };
  // Never invent OT/extra from merge alone on provisional — but do not wipe an existing Custom OT claim.
  if (merged.provisional) {
    if (priorCustomOt) {
      merged.otMarked = priorCustomOt.otMarked;
      merged.otMode = priorCustomOt.otMode;
      merged.otHours = priorCustomOt.otHours;
    } else if (!incoming.otMarked) {
      merged.otMarked = false;
    }
    if (!incoming.doubleShift) merged.doubleShift = false;
    if (!incoming.extraMarked) merged.extraMarked = false;
    const r = reconcileProvisionalIfComplete(merged);
    return r.ok ? r.rec : merged;
  }
  // Non-provisional: still protect an existing Custom OT claim from blank ZK payloads.
  if (priorCustomOt && !incoming.otMarked) {
    merged.otMarked = priorCustomOt.otMarked;
    merged.otMode = priorCustomOt.otMode;
    merged.otHours = priorCustomOt.otHours;
  }
  return merged;
}

/** Eligible = active roster row that is not Manual HR Verified. */
export function isEligibleForProvisional(rec: DayRec | null | undefined): boolean {
  if (!rec) return true;
  if (isManualOverride(rec) && rec.hrVerified) return false;
  return true;
}

export function listProvisionalInDay(
  day: Record<string, DayRec> | undefined,
  employeeIds: string[],
): string[] {
  const map = day && typeof day === "object" ? day : {};
  return employeeIds.filter((id) => !!map[id]?.provisional);
}

/** Sunday / overnight helpers for docs — shift still open if overnight and out missing. */
export function isOvernightShift(dept: Dept | undefined): boolean {
  if (!dept) return false;
  return dept.end <= dept.start;
}

export function weekdayLabel(date: string): string {
  const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return names[weekday(date)] ?? "";
}
