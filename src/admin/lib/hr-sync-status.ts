/**
 * User-facing Admin Attendance sync status labels (Batch 1 indicators).
 * Pure helpers — no Supabase.
 */

import { hrDayRecHasAttendance } from "./hr-sync-protect";

export type HrSyncUi =
  | "connecting"
  | "syncing"
  | "synced"
  | "error"
  | "paused"
  | "unsynced"
  | "conflict";

/** Canonical badge / banner labels required for Batch 1. */
export function hrSyncStatusLabel(status: HrSyncUi): string {
  switch (status) {
    case "synced":
      return "Cloud Saved";
    case "syncing":
      return "Saving";
    case "connecting":
      // Soft refresh / boot — never flash "Not Synced" while session restores.
      return "Connecting…";
    case "unsynced":
      return "Not Synced";
    case "error":
      return "Connection Error";
    case "paused":
      return "Sign In Required";
    case "conflict":
      return "Not Synced";
  }
}

/**
 * True when both sides are meaningful and content differs — requires explicit
 * conflict UX (never silent overwrite either direction).
 */
export function hrPayloadsDiverge(a: unknown, b: unknown, keys: readonly string[]): boolean {
  const slice = (v: unknown) => {
    if (!v || typeof v !== "object" || Array.isArray(v)) return null;
    const o = v as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const k of keys) {
      if (k === "logs") continue; // activity noise must not force conflict
      out[k] = o[k];
    }
    return JSON.stringify(out);
  };
  const sa = slice(a);
  const sb = slice(b);
  if (sa == null || sb == null) return sa !== sb;
  return sa !== sb;
}

/**
 * Stable fingerprint of real attendance day-rows only (punches / leave / verified).
 * Empty present stubs and heal/settings/tasks/perf/log noise are ignored so they
 * cannot sticky-trap the Not Synced conflict banner.
 */
export function hrAttendanceFingerprint(data: unknown): string {
  if (!data || typeof data !== "object" || Array.isArray(data)) return "";
  const records = (data as Record<string, unknown>).records;
  if (!records || typeof records !== "object" || Array.isArray(records)) return "";
  const dates = Object.keys(records as Record<string, unknown>).sort();
  const out: Record<string, Record<string, unknown>> = {};
  for (const date of dates) {
    const day = (records as Record<string, unknown>)[date];
    if (!day || typeof day !== "object" || Array.isArray(day)) continue;
    const empIds = Object.keys(day as Record<string, unknown>).sort();
    const dayOut: Record<string, unknown> = {};
    for (const empId of empIds) {
      const rec = (day as Record<string, unknown>)[empId];
      if (!hrDayRecHasAttendance(rec)) continue;
      if (!rec || typeof rec !== "object" || Array.isArray(rec)) continue;
      const r = rec as Record<string, unknown>;
      // Only fields that represent real attendance edits (ignore heal fillers).
      dayOut[empId] = {
        status: r.status ?? null,
        in: r.in ?? null,
        out: r.out ?? null,
        bin: r.bin ?? null,
        bout: r.bout ?? null,
        punchInAt: r.punchInAt ?? null,
        punchOutAt: r.punchOutAt ?? null,
        verifiedWorkedHours: r.verifiedWorkedHours ?? null,
        hrVerified: r.hrVerified === true,
        entryMode: r.entryMode ?? null,
        otMarked: r.otMarked === true,
        extraMarked: r.extraMarked === true,
        provisional: r.provisional === true,
        leavePaid: r.leavePaid !== false,
        note: typeof r.note === "string" ? r.note : "",
      };
    }
    if (Object.keys(dayOut).length) out[date] = dayOut;
  }
  return JSON.stringify(out);
}

/** True only when real attendance punches/statuses diverge (not tasks/settings/logs). */
export function hrAttendanceSubstantivelyDiverges(a: unknown, b: unknown): boolean {
  return hrAttendanceFingerprint(a) !== hrAttendanceFingerprint(b);
}

export function needsExplicitConflictUx(opts: {
  localMeaningful: boolean;
  cloudMeaningful: boolean;
  diverge: boolean;
  pendingUnsynced: boolean;
  /** Soft-refresh: Entered-0 local vs filled cloud — Prefer cloud, no sticky conflict. */
  autoPreferCloud?: boolean;
  /** When false, full-payload diverge alone is not enough (need attendance diverge). */
  attendanceDiverge?: boolean;
}): boolean {
  if (opts.autoPreferCloud) return false;
  if (opts.attendanceDiverge === false) return false;
  return opts.pendingUnsynced && opts.localMeaningful && opts.cloudMeaningful && opts.diverge;
}
