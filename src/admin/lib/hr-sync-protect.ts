/**
 * Pure guards for Admin `app_state` ↔ `hr-attendance-v1` sync.
 * Missing/empty cloud must never wipe localStorage; seed/empty must never
 * auto-upload over an existing cloud copy.
 */
import seed from "@/admin/data/seed.json";

/**
 * Keys stored in Supabase `app_state.data` (must match cloud-sync KEYS).
 * `hrFinance` is additive finance (masked banking / payments / OT / expenses) —
 * excluded from seed fingerprint so empty finance does not break seed detection.
 */
export const HR_SYNC_KEYS = [
  "depts",
  "employees",
  "records",
  "perf",
  "tasks",
  "settings",
  "team",
  "logs",
  "hrFinance",
] as const;
export type HrSyncKey = (typeof HR_SYNC_KEYS)[number];

/** Keys used to detect bundled seed (exclude `logs` — sign-in appends activity; exclude `hrFinance`). */
const SEED_FINGERPRINT_KEYS = ["depts", "employees", "records", "perf", "tasks", "settings", "team"] as const;

const seedData = seed as Record<string, unknown>;

function asRecord(data: unknown): Record<string, unknown> | null {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  return data as Record<string, unknown>;
}

/**
 * True when a day-rec has real attendance content (punches, leave/absent, or
 * verified/manual work) — not an empty present stub that inflate "Entered".
 */
export function hrDayRecHasAttendance(rec: unknown): boolean {
  if (!rec || typeof rec !== "object" || Array.isArray(rec)) return false;
  const r = rec as Record<string, unknown>;
  if (r.in != null || r.out != null || r.bin != null || r.bout != null) return true;
  if (r.punchInAt != null || r.punchOutAt != null) return true;
  if (r.verifiedWorkedHours != null || r.hrVerified === true) return true;
  if (r.entryMode === "manual_override") return true;
  if (r.otMarked === true || r.extraMarked === true || r.provisional === true) return true;
  const status = r.status;
  if (
    status === "leave" ||
    status === "absent" ||
    status === "half" ||
    status === "company_off" ||
    status === "comp_off"
  ) {
    return true;
  }
  return false;
}

/**
 * Count attendance day-rows with real content (employee punches / statuses).
 * Empty `{ status: "present", in: null, … }` stubs do not count — those look like
 * Overview "0 entered / N missing" and must Prefer cloud when cloud has punches.
 */
export function hrAttendanceEntryCount(data: unknown): number {
  const o = asRecord(data);
  if (!o) return 0;
  const records = o.records;
  if (!records || typeof records !== "object" || Array.isArray(records)) return 0;
  let n = 0;
  for (const day of Object.values(records as Record<string, unknown>)) {
    if (!day || typeof day !== "object" || Array.isArray(day)) continue;
    for (const rec of Object.values(day as Record<string, unknown>)) {
      if (hrDayRecHasAttendance(rec)) n += 1;
    }
  }
  return n;
}

function fingerprint(data: unknown): string {
  const o = asRecord(data) ?? {};
  const slice: Record<string, unknown> = {};
  for (const k of SEED_FINGERPRINT_KEYS) slice[k] = o[k];
  return JSON.stringify(slice);
}

const SEED_FINGERPRINT = fingerprint(seedData);

/** True when value is null/non-object or has none of the sync keys. */
export function isHrPayloadMissing(data: unknown): boolean {
  const o = asRecord(data);
  if (!o) return true;
  return !HR_SYNC_KEYS.some((k) => k in o);
}

/**
 * True when payload has no employees and no attendance day-rows
 * (includes `{}` and `{ employees: [], records: {} }` shaped empties).
 */
export function isHrPayloadEmpty(data: unknown): boolean {
  if (isHrPayloadMissing(data)) return true;
  const o = asRecord(data)!;
  const employees = Array.isArray(o.employees) ? o.employees : [];
  return employees.length === 0 && hrAttendanceEntryCount(o) === 0;
}

/** Bundled first-run seed (logs ignored so sign-in activity does not mask seed). */
export function isHrSeedLike(data: unknown): boolean {
  if (isHrPayloadMissing(data)) return true;
  return fingerprint(data) === SEED_FINGERPRINT;
}

/** Has employees and/or attendance rows worth protecting. */
export function isHrMeaningful(data: unknown): boolean {
  if (isHrPayloadMissing(data)) return false;
  const o = asRecord(data)!;
  const employees = Array.isArray(o.employees) ? o.employees : [];
  return employees.length > 0 || hrAttendanceEntryCount(o) > 0;
}

/**
 * Soft-refresh recovery: local looks empty for attendance (Entered 0 class) while
 * cloud has real punches — Prefer cloud automatically. Roster-only local (employees
 * but zero attendance rows) must not sticky-conflict against a filled cloud.
 *
 * Also Prefer cloud when local attendance is a strict subset of cloud attendance
 * (same punches where local has them, cloud has additional days) — never wipe
 * cloud punches by keeping a thinner browser copy.
 */
export function shouldAutoPreferCloud(local: unknown, cloud: unknown | null | undefined): boolean {
  if (cloud == null || isHrPayloadEmpty(cloud) || !isHrMeaningful(cloud)) return false;
  if (isHrSeedLike(local) || isHrPayloadEmpty(local)) return true;
  const localRows = hrAttendanceEntryCount(local);
  const cloudRows = hrAttendanceEntryCount(cloud);
  // Entered-0 / soft-refresh: browser has no punches; cloud does.
  if (localRows === 0 && cloudRows > 0) return true;
  // Thinner local attendance that agrees with cloud on overlapping days → Prefer cloud.
  if (localRows > 0 && cloudRows > localRows && localAttendanceIsSubsetOfCloud(local, cloud)) {
    return true;
  }
  return false;
}

/**
 * Every local real attendance day-row matches cloud for the same employee/date.
 * Extra cloud-only rows are allowed (local is thinner / stale).
 */
export function localAttendanceIsSubsetOfCloud(local: unknown, cloud: unknown): boolean {
  const localRecs = asRecord(asRecord(local)?.records);
  const cloudRecs = asRecord(asRecord(cloud)?.records);
  if (!localRecs || !cloudRecs) return false;
  for (const [date, day] of Object.entries(localRecs)) {
    if (!day || typeof day !== "object" || Array.isArray(day)) continue;
    const cloudDay = cloudRecs[date];
    if (!cloudDay || typeof cloudDay !== "object" || Array.isArray(cloudDay)) {
      // Local has a day cloud lacks → not a subset (real local-only edit).
      for (const rec of Object.values(day as Record<string, unknown>)) {
        if (hrDayRecHasAttendance(rec)) return false;
      }
      continue;
    }
    for (const [empId, rec] of Object.entries(day as Record<string, unknown>)) {
      if (!hrDayRecHasAttendance(rec)) continue;
      const cloudRec = (cloudDay as Record<string, unknown>)[empId];
      if (!hrDayRecHasAttendance(cloudRec)) return false;
      if (attendanceRecCore(rec) !== attendanceRecCore(cloudRec)) return false;
    }
  }
  return true;
}

function attendanceRecCore(rec: unknown): string {
  if (!rec || typeof rec !== "object" || Array.isArray(rec)) return "";
  const r = rec as Record<string, unknown>;
  return JSON.stringify({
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
  });
}

export type HrSyncDecision =
  | "keep_local"
  | "apply_cloud"
  | "push_local"
  | "refuse_seed_push";

/**
 * Decide pull/apply/push when cloud row + local snapshot are known.
 * - Empty/missing cloud never applies (never wipes localStorage).
 * - Seed/empty local never pushes over meaningful cloud.
 * - Local with 0 attendance rows vs cloud with punches → apply_cloud (soft refresh).
 * - When both sides are meaningful with local punches: apply cloud unless `unsynced`.
 */
export function decideHrSync(
  local: unknown,
  cloud: unknown | null | undefined,
  opts?: { unsynced?: boolean },
): HrSyncDecision {
  const unsynced = !!opts?.unsynced;
  const cloudMissingOrEmpty = cloud == null || isHrPayloadEmpty(cloud);
  const localSeed = isHrSeedLike(local);
  const localMeaningful = isHrMeaningful(local);
  const cloudMeaningful = cloud != null && isHrMeaningful(cloud) && !isHrPayloadEmpty(cloud);

  if (cloudMissingOrEmpty) {
    // Repair/bootstrap cloud only from real (non-seed) local data.
    if (localMeaningful && !localSeed) return "push_local";
    return "keep_local";
  }

  if (!cloudMeaningful) {
    if (localMeaningful && !localSeed) return "push_local";
    return "keep_local";
  }

  // Meaningful cloud exists — Prefer cloud when local attendance looks empty.
  if (shouldAutoPreferCloud(local, cloud)) return "apply_cloud";
  if (localSeed || !localMeaningful) return "apply_cloud";
  if (unsynced) return "keep_local";
  return "apply_cloud";
}

/** Whether an automatic push of `local` onto cloud is allowed. */
export function mayAutoPushLocal(local: unknown, cloud: unknown | null | undefined): boolean {
  if (isHrSeedLike(local) || !isHrMeaningful(local)) return false;
  if (cloud != null && isHrMeaningful(cloud) && !isHrPayloadEmpty(cloud)) {
    // Real local may push over cloud only when caller marked UNSYNCED (handled elsewhere).
    // This helper blocks seed/empty only; startSync/pull use decideHrSync + UNSYNCED.
    return true;
  }
  // Cloud missing/empty: allow push of real local to create first durable copy.
  return true;
}

/** Block seed/empty uploads when cloud already has real data. */
export function refuseSeedOrEmptyPush(local: unknown, cloud: unknown | null | undefined): boolean {
  // Never upload zero-attendance local over cloud that has punches (soft-refresh trap).
  if (shouldAutoPreferCloud(local, cloud)) return true;
  if (!isHrSeedLike(local) && isHrMeaningful(local)) return false;
  if (cloud != null && isHrMeaningful(cloud) && !isHrPayloadEmpty(cloud)) return true;
  // Also refuse uploading pure seed into empty cloud (avoid polluting app_state with defaults).
  if (isHrSeedLike(local) || !isHrMeaningful(local)) return true;
  return false;
}
