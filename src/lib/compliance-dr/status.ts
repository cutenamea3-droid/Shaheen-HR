import {
  DR_HISTORY_KEY,
  DR_STATUS_KEY,
  type DrGap,
  type DrHistoryEntry,
  type DrVerificationStatus,
} from "./types";

export type DrUiStatus = {
  lastBackupAt: string | null;
  lastFilename: string | null;
  lastVerification: DrVerificationStatus | null;
  lastGaps: DrGap[];
  lastCounts: Record<string, number>;
  lastEncryption: "none" | "aes-256-gcm" | null;
  /** Last time a VERIFIED COMPLETE archive was produced. */
  lastVerifiedRecoveryPoint: string | null;
  lastFailureAt: string | null;
  lastFailureDetail: string | null;
};

export function defaultUiStatus(): DrUiStatus {
  return {
    lastBackupAt: null,
    lastFilename: null,
    lastVerification: null,
    lastGaps: [],
    lastCounts: {},
    lastEncryption: null,
    lastVerifiedRecoveryPoint: null,
    lastFailureAt: null,
    lastFailureDetail: null,
  };
}

export function readDrUiStatus(): DrUiStatus {
  if (typeof localStorage === "undefined") return defaultUiStatus();
  try {
    const raw = localStorage.getItem(DR_STATUS_KEY);
    if (!raw) return defaultUiStatus();
    const parsed = JSON.parse(raw) as Partial<DrUiStatus>;
    return { ...defaultUiStatus(), ...parsed };
  } catch {
    return defaultUiStatus();
  }
}

export function writeDrUiStatus(patch: Partial<DrUiStatus>): DrUiStatus {
  const next = { ...readDrUiStatus(), ...patch };
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(DR_STATUS_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }
  return next;
}

export function coverageLabel(verification: DrVerificationStatus | null, gaps: DrGap[]): string {
  if (!verification) return "No Complete Backup yet";
  if (verification === "VERIFIED COMPLETE")
    return "VERIFIED COMPLETE — required sources present + encrypted";
  const n = gaps.length;
  return `INCOMPLETE — ${n} gap${n === 1 ? "" : "s"}`;
}

const MAX_HISTORY = 40;

export function readDrHistory(): DrHistoryEntry[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(DR_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as DrHistoryEntry[]) : [];
  } catch {
    return [];
  }
}

export function pushDrHistory(
  entry: Omit<DrHistoryEntry, "at"> & { at?: string },
): DrHistoryEntry[] {
  const nextEntry: DrHistoryEntry = {
    at: entry.at ?? new Date().toISOString(),
    kind: entry.kind,
    ...(entry.verification !== undefined ? { verification: entry.verification } : {}),
    ...(entry.filename !== undefined ? { filename: entry.filename } : {}),
    ...(entry.detail !== undefined ? { detail: entry.detail } : {}),
  };
  const next = [...readDrHistory(), nextEntry].slice(-MAX_HISTORY);
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(DR_HISTORY_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }
  return next;
}

export function recordBackupSuccess(input: {
  filename: string;
  verification: DrVerificationStatus;
  gaps: DrGap[];
  counts: Record<string, number>;
  encryption: "none" | "aes-256-gcm";
}): DrUiStatus {
  const at = new Date().toISOString();
  pushDrHistory({
    kind: "complete-backup",
    verification: input.verification,
    filename: input.filename,
    detail: input.verification === "VERIFIED COMPLETE" ? "ok" : `${input.gaps.length} gaps`,
  });
  return writeDrUiStatus({
    lastBackupAt: at,
    lastFilename: input.filename,
    lastVerification: input.verification,
    lastGaps: input.gaps,
    lastCounts: input.counts,
    lastEncryption: input.encryption,
    lastVerifiedRecoveryPoint:
      input.verification === "VERIFIED COMPLETE" ? at : readDrUiStatus().lastVerifiedRecoveryPoint,
    lastFailureAt: null,
    lastFailureDetail: null,
  });
}

export function recordBackupFailure(detail: string): DrUiStatus {
  const at = new Date().toISOString();
  pushDrHistory({ kind: "failure", detail });
  return writeDrUiStatus({
    lastFailureAt: at,
    lastFailureDetail: detail,
  });
}
