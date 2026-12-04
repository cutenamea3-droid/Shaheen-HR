/**
 * Driver Compliance Complete Backup & Continuous DR — shared types.
 * Scope: Driver Compliance module only (never Admin / Personal / Dispatch).
 */

export const DR_ARCHIVE_APP = "shaheen-driver-compliance-dr" as const;
/** v2: fixed checksum design, stronger COMPLETE gate, activity pagination metadata, history/. */
export const DR_ARCHIVE_FORMAT_VERSION = 2 as const;

export type DrVerificationStatus = "VERIFIED COMPLETE" | "INCOMPLETE";

export type DrSourceKind =
  | "supabase_table"
  | "supabase_rpc"
  | "localStorage"
  | "sessionStorage"
  | "in_memory"
  | "attachment"
  | "derived"
  | "change_log";

export type DrSourceInventoryItem = {
  id: string;
  kind: DrSourceKind;
  label: string;
  location: string;
  requiredForComplete: boolean;
  /** Why this is excluded from COMPLETE when not required. */
  excludeReason?: string;
  notes?: string;
};

export type DrGap = {
  sourceId: string;
  reason: string;
  detail?: string;
};

export type DrCoverageSlice = {
  id: string;
  included: boolean;
  count?: number;
  bytes?: number;
  sha256?: string;
  gap?: string;
};

export type DrManifest = {
  app: typeof DR_ARCHIVE_APP;
  formatVersion: typeof DR_ARCHIVE_FORMAT_VERSION;
  exportedAt: string;
  exportedByEmail: string | null;
  verification: DrVerificationStatus;
  gaps: DrGap[];
  coverage: DrCoverageSlice[];
  counts: Record<string, number>;
  files: { path: string; sha256: string; bytes: number }[];
  encryption: "none" | "aes-256-gcm";
  notes: string[];
};

export type DrApplicationVersion = {
  app: typeof DR_ARCHIVE_APP;
  formatVersion: typeof DR_ARCHIVE_FORMAT_VERSION;
  exportedAt: string;
  gitHint: string;
  viteModes: {
    drugTestsSecure: boolean;
    rateCardSecure: boolean;
  };
};

export type DrArchiveFile = {
  path: string;
  bytes: Uint8Array;
  contentType: string;
};

export type DrBuildOptions = {
  /** Portal admin email when known. */
  actorEmail?: string | null;
  /** Passphrase for AES-GCM; omit for plaintext ZIP (plaintext → INCOMPLETE). */
  passphrase?: string;
  /** Include UI prefs / checklist (non-SoT). Default true. */
  includeUiPrefs?: boolean;
  /** Attempt to fetch http(s)/data: attachment URLs found in cells. Default true. */
  fetchAttachments?: boolean;
  /**
   * Allow VERIFIED COMPLETE without encryption (tests / explicit ops only).
   * Production UI never sets this — plaintext archives stay INCOMPLETE.
   */
  allowUnencryptedComplete?: boolean;
  /**
   * Allow mock rate/drug collectors to count as covered (unit tests only).
   * Production path never sets this — mock → INCOMPLETE.
   */
  allowMockSensitiveSources?: boolean;
  /** Optional injectable collectors for tests. */
  collectors?: Partial<DrCollectors>;
};

export type DrActivityExport = {
  rows: unknown[];
  error: string | null;
  /** True when export stopped early (cap / pagination failure). */
  truncated: boolean;
  /** Total rows claimed when known (DB count or last page signal). */
  totalKnown?: number | null;
  strategy: "full-paginated" | "capped" | "empty" | "failed";
};

export type DrCollectors = {
  getAppData: () => unknown;
  listDriverIds: () => string[];
  listDrugEvents: (
    driverIds: string[],
  ) => Promise<{ events: unknown[]; error: string | null; mode: "mock" | "secure" | "none" }>;
  listRateCards: (
    driverIds: string[],
  ) => Promise<{ cards: unknown[]; error: string | null; mode: "mock" | "secure" | "none" }>;
  listPortalAccounts: () => Promise<{ accounts: unknown[]; error: string | null }>;
  listPortalActivity: () => Promise<DrActivityExport>;
  readLocalPrefs: () => Record<string, unknown>;
  readOfflineDirty: () => { dirtySectionIds: string[]; syncHint: string };
  fetchAttachment: (
    url: string,
  ) => Promise<
    { ok: true; bytes: Uint8Array; contentType: string } | { ok: false; reason: string }
  >;
  /** Optional durable change-capture slice (local outbox / pending). */
  readChangeCapture?: () => { entries: unknown[]; note: string };
};

export type DrBuildResult = {
  manifest: DrManifest;
  files: DrArchiveFile[];
  /** Downloadable blob (ZIP or encrypted package). */
  blob: Blob;
  /** Raw package bytes (ZIP or encrypted JSON) — preferred in tests / Node. */
  bytes: Uint8Array;
  filename: string;
  verification: DrVerificationStatus;
  gaps: DrGap[];
};

export type DrRestoreMode = "dry-run" | "apply-safe" | "isolated-test";

export type DrRestoreConflict = {
  path: string;
  reason: "newer-local" | "id-mismatch" | "checksum" | "missing-source" | "policy";
  detail: string;
};

export type DrRestoreReport = {
  mode: DrRestoreMode;
  verification: DrVerificationStatus;
  wouldWrite: string[];
  skippedNewer: string[];
  conflicts: DrRestoreConflict[];
  applied: string[];
  gaps: DrGap[];
  isolatedOk?: boolean;
  preview?: {
    sectionIds: string[];
    driverCount: number;
    drugEvents: number;
    rateCards: number;
    attachmentFiles: number;
    encryption: "none" | "aes-256-gcm" | "unknown";
  };
  notes: string[];
};

/** Operator-visible sync/backup honesty labels (Phase 8). */
export type DrOperatorStatus =
  "SAVED TO CLOUD" | "BACKED UP" | "BACKUP PENDING" | "BACKUP FAILED" | "UNSYNCED LOCAL";

export type DrScheduleStatus = {
  enabled: boolean;
  cadence: "daily" | "off";
  lastSuccessAt: string | null;
  lastAttemptAt: string | null;
  lastVerification: DrVerificationStatus | null;
  /** Always false until owner-approved off-site credentials are wired. */
  offSiteConfigured: false;
  /** Server-side scheduler is inactive until approvals land. */
  schedulerActive: false;
  offSiteBlockedReason: string;
  approvalsNeeded: string[];
};

export type DrHistoryEntry = {
  at: string;
  kind:
    | "complete-backup"
    | "backup-now"
    | "restore-dry-run"
    | "restore-isolated"
    | "restore-apply"
    | "failure";
  verification?: DrVerificationStatus | null;
  filename?: string | null;
  detail?: string;
};

export const DR_STATUS_KEY = "shaheen-compliance-dr-status-v1";
export const DR_SCHEDULE_KEY = "shaheen-compliance-dr-schedule-v1";
export const DR_HISTORY_KEY = "shaheen-compliance-dr-history-v1";
export const DR_CHANGE_CAPTURE_KEY = "shaheen-compliance-dr-changes-v1";
