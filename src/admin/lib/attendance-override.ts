/**
 * Manual HR Attendance / Override — permanent mode on DayRec.
 * Verified total hours + HR Verified + resolved warnings drive final results.
 * Re-import / Fill Standard Times must not silently overwrite approved overrides.
 */
import { emptyRec, type AttendanceWarningKind, type DayRec } from "./types";
import { fmtHours, fmtTime } from "./calc";

export type EntryMode = "automatic" | "manual_override";

export const WARNING_KINDS: AttendanceWarningKind[] = [
  "late",
  "early_out",
  "early_start",
  "miss_punch",
  "short",
  "break_over",
];

export function isManualOverride(rec: Pick<DayRec, "entryMode"> | null | undefined): boolean {
  return rec?.entryMode === "manual_override";
}

/** Rows HR has locked — fill/import/merge must skip punch fields + verified totals. */
export function isOverrideProtected(rec: DayRec | null | undefined): boolean {
  return isManualOverride(rec);
}

/** Company / Comp Paid Off approvals — Fill Standard / ZK re-import must not wipe status. */
export function isPaidOffProtected(rec: DayRec | null | undefined): boolean {
  return rec?.status === "company_off" || rec?.status === "comp_off";
}

const PROTECTED_KEYS = [
  "in",
  "bin",
  "bout",
  "out",
  "punchInAt",
  "punchOutAt",
  "verifiedWorkedHours",
  "hrVerified",
  "resolvedWarnings",
  "status",
] as const;

/**
 * Parse total worked hours from decimal ("15.25") or HH:MM ("15:15") → hours number.
 * Returns null for empty/invalid.
 */
export function parseWorkedHours(raw: unknown): number | null {
  if (raw == null) return null;
  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0) return raw;
  const s = (typeof raw === "string" ? raw : String(raw)).trim().toLowerCase();
  if (!s) return null;
  // "15:15" or "15:15:00" → hours
  const hm = s.match(/^(\d{1,3}):(\d{2})(?::\d{2})?$/);
  if (hm) {
    const h = +hm[1]!;
    const m = +hm[2]!;
    if (m > 59) return null;
    return h + m / 60;
  }
  // "15.25 h" / "15.25 hours" / "15,25"
  const cleaned = s.replace(/,/g, ".").replace(/\s*h(ours?)?\s*$/i, "");
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n < 0) return null;
  return n;
}

export function verifiedWorkedMinutes(
  rec: Pick<DayRec, "verifiedWorkedHours"> | null | undefined,
): number | null {
  const h = rec?.verifiedWorkedHours;
  if (h == null || !Number.isFinite(h) || h < 0) return null;
  return Math.round(h * 60);
}

export function hasResolvedWarning(
  rec: Pick<DayRec, "resolvedWarnings"> | null | undefined,
  kind: AttendanceWarningKind,
): boolean {
  const list = Array.isArray(rec?.resolvedWarnings) ? rec!.resolvedWarnings! : [];
  return list.includes(kind);
}

export function withResolvedWarnings(
  rec: DayRec,
  kinds: AttendanceWarningKind[],
  on: boolean,
): DayRec {
  const prev = new Set(Array.isArray(rec.resolvedWarnings) ? rec.resolvedWarnings : []);
  for (const k of kinds) {
    if (on) prev.add(k);
    else prev.delete(k);
  }
  return { ...rec, resolvedWarnings: [...prev] };
}

/**
 * Merge incoming punches into an existing day record.
 * When Manual Override is approved, punches + verified totals are preserved.
 * Company / Comp Paid Off status is never overwritten by Fill / ZK re-import.
 */
export function mergePunchesRespectingOverride(
  existing: DayRec | null | undefined,
  incoming: Partial<DayRec>,
  opts?: { strict?: boolean },
): DayRec {
  const base = { ...emptyRec(), ...(existing ?? {}) };
  if (isPaidOffProtected(base)) {
    // Allow punch audit updates but never clear company_off / comp_off approval.
    const next: DayRec = { ...base, ...incoming, status: base.status };
    next.holidayWorked = false;
    if (base.resolvedWarnings?.length) next.resolvedWarnings = [...base.resolvedWarnings];
    return next;
  }
  if (!isOverrideProtected(base)) {
    const next: DayRec = { ...base, ...incoming };
    // Custom OT is an independent HR claim — ZK/fill must not silently clear it.
    const priorCustom =
      !!base.otMarked && base.otMode === "custom" && Number(base.otHours) > 0;
    if (priorCustom && incoming.otMarked !== true) {
      next.otMarked = true;
      next.otMode = "custom";
      next.otHours = Number(base.otHours);
    }
    return next;
  }
  const next: DayRec = { ...base };
  for (const [k, v] of Object.entries(incoming)) {
    if ((PROTECTED_KEYS as readonly string[]).includes(k)) continue;
    if (
      opts?.strict &&
      (k === "entryMode" || k.startsWith("original") || k.startsWith("override"))
    ) {
      continue;
    }
    (next as Record<string, unknown>)[k] = v;
  }
  return next;
}

/** Snapshot machine punches into original* before HR edits verified values. */
export function snapshotOriginals(rec: DayRec): DayRec {
  const hasSnap =
    rec.originalIn != null ||
    rec.originalOut != null ||
    rec.originalBin != null ||
    rec.originalBout != null ||
    !!rec.originalPunchInAt ||
    !!rec.originalPunchOutAt;
  if (hasSnap) return rec;
  return {
    ...rec,
    originalIn: rec.in,
    originalBin: rec.bin,
    originalBout: rec.bout,
    originalOut: rec.out,
    originalPunchInAt: rec.punchInAt ?? null,
    originalPunchOutAt: rec.punchOutAt ?? null,
  };
}

export function enableManualOverride(
  rec: DayRec,
  opts: {
    reason: string;
    by: string;
    at?: number;
    verifiedWorkedHours?: number | null;
    hrVerified?: boolean;
    resolveScheduleWarnings?: boolean;
    status?: DayRec["status"];
  },
): DayRec {
  const reason = (opts.reason ?? "").trim();
  const snapped = snapshotOriginals(rec);
  const resolve = !!opts.resolveScheduleWarnings;
  const resolved: AttendanceWarningKind[] = resolve
    ? ["late", "early_out", "early_start", "miss_punch", "short"]
    : Array.isArray(snapped.resolvedWarnings)
      ? [...snapped.resolvedWarnings]
      : [];
  return {
    ...snapped,
    entryMode: "manual_override",
    overrideReason: reason,
    overrideBy: (opts.by ?? "").trim() || "HR",
    overrideAt: typeof opts.at === "number" && Number.isFinite(opts.at) ? opts.at : Date.now(),
    ...(opts.status != null ? { status: opts.status } : {}),
    ...(opts.verifiedWorkedHours !== undefined
      ? { verifiedWorkedHours: opts.verifiedWorkedHours }
      : {}),
    hrVerified: opts.hrVerified !== false,
    resolvedWarnings: resolved,
  };
}

export function revertToAutomatic(rec: DayRec): DayRec {
  const next: DayRec = {
    ...rec,
    entryMode: "automatic",
    hrVerified: false,
  };
  if (rec.originalIn != null || rec.originalOut != null) {
    next.in = rec.originalIn ?? null;
    next.bin = rec.originalBin ?? null;
    next.bout = rec.originalBout ?? null;
    next.out = rec.originalOut ?? null;
    next.punchInAt = rec.originalPunchInAt ?? null;
    next.punchOutAt = rec.originalPunchOutAt ?? null;
  }
  // Keep verifiedWorkedHours / resolvedWarnings / originals in history fields for audit;
  // clear active verified total so automatic punch math resumes.
  next.verifiedWorkedHours = null;
  next.resolvedWarnings = [];
  return next;
}

export function overrideAuditDetail(empName: string, date: string, rec: DayRec): string {
  const orig = `${fmtTime(rec.originalIn ?? null) || "—"} → ${fmtTime(rec.originalOut ?? null) || "—"}`;
  const hours =
    rec.verifiedWorkedHours != null && Number.isFinite(rec.verifiedWorkedHours)
      ? `${fmtHours(Math.round(rec.verifiedWorkedHours * 60))} h verified`
      : `punches ${fmtTime(rec.in) || "—"} → ${fmtTime(rec.out) || "—"}`;
  const resolved =
    Array.isArray(rec.resolvedWarnings) && rec.resolvedWarnings.length
      ? ` Resolved: ${rec.resolvedWarnings.join(", ")}.`
      : "";
  const reason = (rec.overrideReason ?? "").trim() || "(no reason)";
  return `${empName} ${date}: Manual Attendance (${rec.hrVerified ? "HR Verified" : "draft"}). Original ${orig}; ${hours}.${resolved} Reason: ${reason}`;
}

/** Whether Fill Standard / bulk import may write punches for this row. */
export function canAutoFillPunches(rec: DayRec | null | undefined): boolean {
  if (!rec) return true;
  if (isOverrideProtected(rec)) return false;
  if (isPaidOffProtected(rec)) return false;
  return rec.in == null && rec.out == null;
}
