/**
 * Continuous DR — server-side daily/incremental components (code + contracts).
 * Runtime remains inactive until off-site credentials + scheduler approvals land.
 */

import { offSiteApprovalStop, readScheduleStatus } from "./schedule";
import type { DrVerificationStatus } from "./types";

export type DrContinuousPlan = {
  dailyFullSnapshot: {
    enabled: false;
    runner: "edge-function:compliance-dr-snapshot";
    cadence: "0 7 * * *"; // 07:00 UTC suggested
    note: string;
  };
  incrementalBetweenSnapshots: {
    enabled: false;
    source: "change_capture_outbox + tracker_sections.updated_at";
    note: string;
  };
  manualBackupNow: { available: true };
  historyRetention: { localBrowser: number; offSite: "approval-gated" };
  verification: { requireEncrypted: true; requireIsolatedRestoreTest: true };
  offSite: ReturnType<typeof offSiteApprovalStop>;
};

export function continuousDrPlan(): DrContinuousPlan {
  return {
    dailyFullSnapshot: {
      enabled: false,
      runner: "edge-function:compliance-dr-snapshot",
      cadence: "0 7 * * *",
      note: "Edge Function stub shipped; cron + secrets not activated (approval-gated).",
    },
    incrementalBetweenSnapshots: {
      enabled: false,
      source: "change_capture_outbox + tracker_sections.updated_at",
      note: "Client outbox records changes; server WAL table draft is not applied to Prod.",
    },
    manualBackupNow: { available: true },
    historyRetention: { localBrowser: 40, offSite: "approval-gated" },
    verification: { requireEncrypted: true, requireIsolatedRestoreTest: true },
    offSite: offSiteApprovalStop(),
  };
}

export type DrAutomaticBackupStatusView = {
  label: "inactive" | "local-reminder-only";
  offSiteConfigured: false;
  schedulerActive: false;
  lastSuccessAt: string | null;
  lastVerification: DrVerificationStatus | null;
  approvalsNeeded: string[];
  message: string;
};

/** Honest Automatic Backup Status for DR Status panel. */
export function automaticBackupStatusView(): DrAutomaticBackupStatusView {
  const st = readScheduleStatus();
  const stop = offSiteApprovalStop();
  return {
    label: st.enabled ? "local-reminder-only" : "inactive",
    offSiteConfigured: false,
    schedulerActive: false,
    lastSuccessAt: st.lastSuccessAt,
    lastVerification: st.lastVerification,
    approvalsNeeded: stop.approvalsNeeded,
    message: st.enabled
      ? "Local daily reminder on — does not run when PC/browser is off. Off-site scheduler inactive."
      : "Automatic Backup Status: off-site scheduler inactive (not configured).",
  };
}
