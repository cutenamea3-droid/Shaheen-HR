/**
 * Operator-facing status distinctions:
 * SAVED TO CLOUD | BACKED UP | BACKUP PENDING | BACKUP FAILED | UNSYNCED LOCAL
 */

import { getDirtySectionIdsForTests } from "@/lib/store";
import { pendingChangeCapture } from "./change-capture";
import { readDrUiStatus } from "./status";
import type { DrOperatorStatus } from "./types";

export type DrOperatorStatusSnapshot = {
  status: DrOperatorStatus;
  cloudSync: "local" | "syncing" | "synced" | "error";
  dirtySectionIds: string[];
  pendingChanges: number;
  lastBackupAt: string | null;
  lastVerification: string | null;
  lastVerifiedRecoveryPoint: string | null;
  failureWarning: string | null;
  detail: string;
};

/**
 * Derive honest operator status from cloud sync + DR UI state.
 * Prefer the most severe applicable label.
 */
export function deriveOperatorStatus(opts?: {
  cloudSync?: "local" | "syncing" | "synced" | "error";
  dirtySectionIds?: string[];
  pendingChanges?: number;
}): DrOperatorStatusSnapshot {
  const ui = readDrUiStatus();
  const cloudSync = opts?.cloudSync ?? "local";
  const dirtySectionIds =
    opts?.dirtySectionIds ??
    (typeof getDirtySectionIdsForTests === "function" ? getDirtySectionIdsForTests() : []);
  const pendingChanges = opts?.pendingChanges ?? pendingChangeCapture().length;

  let status: DrOperatorStatus = "BACKUP PENDING";
  let detail = "No Complete Backup recorded yet";
  let failureWarning: string | null = null;

  if (ui.lastFailureAt) {
    status = "BACKUP FAILED";
    failureWarning = ui.lastFailureDetail || "Last Complete Backup failed";
    detail = failureWarning;
  } else if (dirtySectionIds.length > 0 || cloudSync === "error") {
    status = "UNSYNCED LOCAL";
    detail =
      cloudSync === "error"
        ? "Cloud sync error — local edits may not be durable in Supabase"
        : `${dirtySectionIds.length} unsynced section(s): ${dirtySectionIds.slice(0, 5).join(", ")}`;
  } else if (ui.lastVerification === "VERIFIED COMPLETE" && ui.lastBackupAt) {
    status = "BACKED UP";
    detail = `Last verified recovery point ${ui.lastBackupAt}`;
  } else if (cloudSync === "synced" && dirtySectionIds.length === 0) {
    status = "SAVED TO CLOUD";
    detail = ui.lastBackupAt
      ? `Cloud synced; last archive ${ui.lastVerification ?? "unknown"} at ${ui.lastBackupAt}`
      : "Cloud synced — Complete Backup not yet verified";
  } else if (ui.lastBackupAt && ui.lastVerification === "INCOMPLETE") {
    status = "BACKUP PENDING";
    detail = "Last archive was INCOMPLETE — gaps remain";
  } else if (pendingChanges > 0) {
    status = "BACKUP PENDING";
    detail = `${pendingChanges} change-capture entr(y/ies) not yet in a Complete Backup`;
  }

  return {
    status,
    cloudSync,
    dirtySectionIds,
    pendingChanges,
    lastBackupAt: ui.lastBackupAt,
    lastVerification: ui.lastVerification,
    lastVerifiedRecoveryPoint:
      ui.lastVerification === "VERIFIED COMPLETE" ? ui.lastBackupAt : ui.lastVerifiedRecoveryPoint,
    failureWarning,
    detail,
  };
}
