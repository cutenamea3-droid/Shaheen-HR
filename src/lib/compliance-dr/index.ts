export { buildCompleteArchive, verifyArchiveFiles } from "./archive";
export { extractAttachmentUrls, decodeDataUri } from "./attachments";
export {
  confirmChangeCaptureBackedUp,
  listChangeCapture,
  pendingChangeCapture,
  recordChangeCapture,
  readChangeCaptureForArchive,
} from "./change-capture";
export { createDefaultCollectors, listDriverIdsFromAppData } from "./collectors";
export { assertInventoryCoverage, checkInventoryCoverage } from "./coverage-guard";
export { automaticBackupStatusView, continuousDrPlan } from "./continuous";
export {
  decryptArchiveBytes,
  encryptArchiveBytes,
  isEncryptedPackage,
  parseEncryptedPackage,
} from "./crypto";
export { COMPLIANCE_DR_INVENTORY, DR_BACKUP_COVERAGE_IDS, requiredSourceIds } from "./inventory";
export { loadArchiveFromBytes, restoreCompleteArchive } from "./restore";
export {
  DR_APPROVALS_NEEDED,
  disableLocalDailyReminder,
  enableLocalDailyReminder,
  offSiteApprovalStop,
  readScheduleStatus,
  recordBackupAttempt,
  shouldNudgeDailyBackup,
} from "./schedule";
export {
  coverageLabel,
  pushDrHistory,
  readDrHistory,
  readDrUiStatus,
  recordBackupFailure,
  recordBackupSuccess,
  writeDrUiStatus,
} from "./status";
export { deriveOperatorStatus } from "./sync-status";
export type {
  DrBuildOptions,
  DrBuildResult,
  DrGap,
  DrHistoryEntry,
  DrManifest,
  DrOperatorStatus,
  DrRestoreMode,
  DrRestoreReport,
  DrScheduleStatus,
  DrVerificationStatus,
} from "./types";
export { DR_ARCHIVE_APP, DR_ARCHIVE_FORMAT_VERSION } from "./types";
export { buildZip, parseZip } from "./zip";
export { sha256Bytes, sha256Text } from "./hash";
