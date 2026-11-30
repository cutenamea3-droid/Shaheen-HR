/**
 * Manual HR Override — permanent mode on DayRec.
 * Re-import / Fill Standard Times must not silently overwrite approved overrides.
 */
import { emptyRec, type DayRec } from "./types";
import { fmtTime } from "./calc";

export type EntryMode = "automatic" | "manual_override";

export function isManualOverride(rec: Pick<DayRec, "entryMode"> | null | undefined): boolean {
  return rec?.entryMode === "manual_override";
}

/** Rows HR has locked — fill/import/merge must skip punch fields. */
export function isOverrideProtected(rec: DayRec | null | undefined): boolean {
  return isManualOverride(rec);
}

const PUNCH_KEYS = ["in", "bin", "bout", "out", "punchInAt", "punchOutAt"] as const;

/**
 * Merge incoming punches into an existing day record.
 * When Manual Override is approved, punch clocks + ISO stamps are preserved;
 * non-punch fields (note etc.) may still update unless `strict`.
 */
export function mergePunchesRespectingOverride(
  existing: DayRec | null | undefined,
  incoming: Partial<DayRec>,
  opts?: { strict?: boolean },
): DayRec {
  const base = { ...emptyRec(), ...(existing ?? {}) };
  if (!isOverrideProtected(base)) {
    return { ...base, ...incoming };
  }
  const next: DayRec = { ...base };
  for (const [k, v] of Object.entries(incoming)) {
    if ((PUNCH_KEYS as readonly string[]).includes(k)) continue;
    if (opts?.strict && (k === "entryMode" || k.startsWith("original") || k.startsWith("override"))) {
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
  opts: { reason: string; by: string; at?: number },
): DayRec {
  const reason = (opts.reason ?? "").trim();
  const snapped = snapshotOriginals(rec);
  return {
    ...snapped,
    entryMode: "manual_override",
    overrideReason: reason,
    overrideBy: (opts.by ?? "").trim() || "HR",
    overrideAt: typeof opts.at === "number" && Number.isFinite(opts.at) ? opts.at : Date.now(),
  };
}

export function revertToAutomatic(rec: DayRec): DayRec {
  // Keep originals for audit trail; restore verified punches from originals when present.
  const next: DayRec = {
    ...rec,
    entryMode: "automatic",
  };
  if (rec.originalIn != null || rec.originalOut != null) {
    next.in = rec.originalIn ?? null;
    next.bin = rec.originalBin ?? null;
    next.bout = rec.originalBout ?? null;
    next.out = rec.originalOut ?? null;
    next.punchInAt = rec.originalPunchInAt ?? null;
    next.punchOutAt = rec.originalPunchOutAt ?? null;
  }
  return next;
}

export function overrideAuditDetail(
  empName: string,
  date: string,
  rec: DayRec,
): string {
  const orig = `${fmtTime(rec.originalIn ?? null) || "—"} → ${fmtTime(rec.originalOut ?? null) || "—"}`;
  const ver = `${fmtTime(rec.in) || "—"} → ${fmtTime(rec.out) || "—"}`;
  const reason = (rec.overrideReason ?? "").trim() || "(no reason)";
  return `${empName} ${date}: Manual HR Override. Original ${orig}; verified ${ver}. Reason: ${reason}`;
}

/** Whether Fill Standard / bulk import may write punches for this row. */
export function canAutoFillPunches(rec: DayRec | null | undefined): boolean {
  if (!rec) return true;
  if (isOverrideProtected(rec)) return false;
  return rec.in == null && rec.out == null;
}
