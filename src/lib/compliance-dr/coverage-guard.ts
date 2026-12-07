/**
 * Future-proof inventory vs backup-config guard.
 * New Driver Compliance SoT sources must be declared in inventory AND coverage map.
 */

import { COMPLIANCE_DR_INVENTORY, DR_BACKUP_COVERAGE_IDS, requiredSourceIds } from "./inventory";

export type InventoryCoverageReport = {
  ok: boolean;
  missingFromCoverageMap: string[];
  requiredWithoutCollectorSlot: string[];
  orphanCoverageIds: string[];
};

/**
 * Assert every inventory item that is in-scope for backup is listed in DR_BACKUP_COVERAGE_IDS,
 * and every required source has a known collector slot.
 */
export function checkInventoryCoverage(): InventoryCoverageReport {
  const inventoryIds = new Set(COMPLIANCE_DR_INVENTORY.map((i) => i.id));
  const coverageSet = new Set<string>(DR_BACKUP_COVERAGE_IDS);

  const excludedForever = new Set([
    "admin_app_state",
    "dispatch_tables",
    "personal_study",
    "portal_local_secrets",
    "auth_jwt",
    "future_plan_expand_session",
  ]);

  const missingFromCoverageMap: string[] = [];
  for (const item of COMPLIANCE_DR_INVENTORY) {
    if (excludedForever.has(item.id)) continue;
    if (!coverageSet.has(item.id)) missingFromCoverageMap.push(item.id);
  }

  const orphanCoverageIds = [...coverageSet].filter((id) => !inventoryIds.has(id));

  // Required sources that must have an explicit collector/archive path
  const collectorSlots = new Set([
    "tracker_sections",
    "appdata_cache",
    "drug_test_events",
    "rate_cards",
    "portal_accounts",
    "portal_activity",
    "attachments_bytes",
    "archive_encryption",
  ]);
  const requiredWithoutCollectorSlot = requiredSourceIds().filter((id) => !collectorSlots.has(id));

  return {
    ok:
      missingFromCoverageMap.length === 0 &&
      orphanCoverageIds.length === 0 &&
      requiredWithoutCollectorSlot.length === 0,
    missingFromCoverageMap,
    requiredWithoutCollectorSlot,
    orphanCoverageIds,
  };
}

export function assertInventoryCoverage(): void {
  const report = checkInventoryCoverage();
  if (!report.ok) {
    throw new Error(
      `Compliance DR inventory coverage gap: missing=${report.missingFromCoverageMap.join(",") || "—"} orphans=${report.orphanCoverageIds.join(",") || "—"} required=${report.requiredWithoutCollectorSlot.join(",") || "—"}`,
    );
  }
}
