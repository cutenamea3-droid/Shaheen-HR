/**
 * Build a one-click portable Compliance DR archive (format v2).
 * Layout: manifest.json, README.md, application-version.json, schema/, data/,
 * attachments/, history/, changes/, integrity/
 *
 * Checksum design (fixed): integrity/checksums.json hashes all *content* paths
 * and never includes a self-hash of checksums.json / manifest / README.
 * manifest.files lists every packaged file with a post-finalization SHA-256.
 */

import { getDriverDrugTestMode } from "@/lib/driver-hr/drug-test-mode";
import { getDriverRateCardMode } from "@/lib/driver-hr/rate-card-mode";
import { SECTIONS } from "@/lib/sections";
import { extractAttachmentUrls, safeAttachmentFilename } from "./attachments";
import { createDefaultCollectors } from "./collectors";
import { assertInventoryCoverage } from "./coverage-guard";
import { encryptArchiveBytes, encryptedPackageToBytes } from "./crypto";
import { fromUtf8, sha256Bytes, utf8 } from "./hash";
import { COMPLIANCE_DR_INVENTORY } from "./inventory";
import {
  DR_ARCHIVE_APP,
  DR_ARCHIVE_FORMAT_VERSION,
  type DrArchiveFile,
  type DrBuildOptions,
  type DrBuildResult,
  type DrCollectors,
  type DrCoverageSlice,
  type DrGap,
  type DrManifest,
  type DrVerificationStatus,
} from "./types";
import { buildZip } from "./zip";

/** Paths excluded from integrity/checksums.json (meta wrappers). */
const INTEGRITY_EXCLUDED = new Set(["integrity/checksums.json", "manifest.json", "README.md"]);

function jsonBytes(value: unknown): Uint8Array {
  return utf8(JSON.stringify(value, null, 2));
}

function csvEscape(v: unknown): string {
  const s = v == null ? "" : String(v);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function sectionsToCsv(appData: unknown): string {
  const sections =
    appData && typeof appData === "object"
      ? (
          appData as {
            sections?: Record<
              string,
              { headers?: string[]; rows?: { id: string; driverId: string; cells: string[] }[] }
            >;
          }
        ).sections
      : undefined;
  const lines: string[] = ["section_id,row_id,driver_id,col_index,header,value"];
  if (!sections) return lines.join("\n");
  for (const [sid, sec] of Object.entries(sections)) {
    const headers = Array.isArray(sec.headers) ? sec.headers : [];
    const rows = Array.isArray(sec.rows) ? sec.rows : [];
    for (const row of rows) {
      const cells = Array.isArray(row.cells) ? row.cells : [];
      for (let i = 0; i < Math.max(cells.length, headers.length); i++) {
        lines.push(
          [sid, row.id, row.driverId, i, headers[i] ?? "", cells[i] ?? ""].map(csvEscape).join(","),
        );
      }
    }
  }
  return lines.join("\n");
}

function schemaDoc(): unknown {
  return {
    app: DR_ARCHIVE_APP,
    formatVersion: DR_ARCHIVE_FORMAT_VERSION,
    sectionIds: SECTIONS.map((s) => ({ id: s.id, title: s.title, types: s.types })),
    inventory: COMPLIANCE_DR_INVENTORY,
    restoreRules: [
      "Dry-run is the default restore mode.",
      "Never auto-overwrite a newer local/cloud copy (timestamp / version compare).",
      "Preserve IDs, relationships, nulls, and history fields exactly.",
      "Secrets, JWTs, and service keys are never present in this archive.",
      "Isolated restore test must pass before claiming success.",
      "integrity/checksums.json never self-hashes; verify content files against it, then manifest.files for wrappers.",
    ],
  };
}

function readmeText(verification: DrVerificationStatus, gaps: DrGap[]): string {
  const gapLines = gaps.length
    ? gaps
        .map((g) => `- **${g.sourceId}**: ${g.reason}${g.detail ? ` — ${g.detail}` : ""}`)
        .join("\n")
    : "- (none)";
  return `# Shaheen Driver Compliance — Complete Backup Archive

**Verification:** ${verification}

This portable archive is produced by the Driver Compliance portal (admin-only Complete Backup).
It is designed for disaster recovery of Driver Compliance data only.

## Contents

- \`manifest.json\` — coverage, counts, SHA-256 file list, verification
- \`application-version.json\` — export metadata / secure flags
- \`README.md\` — this file
- \`schema/\` — section types + inventory
- \`data/\` — JSON (+ CSV where useful) for tracker, drugs, rates, portal
- \`attachments/\` — real file bytes for reachable PDFs/images (when any)
- \`history/\` — activity export metadata
- \`changes/\` — offline dirty hint + change-capture outbox + summary
- \`integrity/checksums.json\` — SHA-256 of content files only (no self-hash)

## Gaps

${gapLines}

## Excludes (by design)

- Admin Attendance (\`app_state\` / \`hr-attendance-v1\`)
- Dispatch tables (\`dispatch_*\`)
- Personal Study project
- Passwords, JWTs, portal secret hashes, service role keys
- Sensitive audit log (deny-all RLS — approval required)

## Restore

1. Prefer **dry-run** (default) to list writes/conflicts.
2. Run **isolated restore test** before applying.
3. Apply-safe never overwrites newer live data without an explicit conflict choice.
`;
}

function decideVerification(gaps: DrGap[], requiredCovered: Set<string>): DrVerificationStatus {
  const required = COMPLIANCE_DR_INVENTORY.filter((i) => i.requiredForComplete).map((i) => i.id);
  for (const id of required) {
    if (!requiredCovered.has(id)) return "INCOMPLETE";
  }
  if (gaps.some((g) => required.includes(g.sourceId))) return "INCOMPLETE";
  return "VERIFIED COMPLETE";
}

export async function buildCompleteArchive(opts: DrBuildOptions = {}): Promise<DrBuildResult> {
  assertInventoryCoverage();

  const collectors: DrCollectors = { ...createDefaultCollectors(), ...opts.collectors };
  const includeUi = opts.includeUiPrefs !== false;
  const fetchAtt = opts.fetchAttachments !== false;
  const allowMock = opts.allowMockSensitiveSources === true;
  const allowPlain = opts.allowUnencryptedComplete === true;
  const exportedAt = new Date().toISOString();
  const files: DrArchiveFile[] = [];
  const gaps: DrGap[] = [];
  const coverage: DrCoverageSlice[] = [];
  const counts: Record<string, number> = {};
  const requiredCovered = new Set<string>();

  const push = async (path: string, bytes: Uint8Array, contentType: string) => {
    files.push({ path, bytes, contentType });
    return sha256Bytes(bytes);
  };

  // --- AppData / tracker ---
  const appData = collectors.getAppData();
  const appJson = jsonBytes(appData);
  const appSha = await push("data/tracker/appdata.json", appJson, "application/json");
  await push("data/tracker/appdata.csv", utf8(sectionsToCsv(appData)), "text/csv");
  const sectionCount =
    appData && typeof appData === "object"
      ? Object.keys((appData as { sections?: object }).sections || {}).length
      : 0;
  counts.sections = sectionCount;
  const driverIds = collectors.listDriverIds();
  counts.drivers = driverIds.length;
  if (sectionCount > 0 && driverIds.length > 0) {
    requiredCovered.add("tracker_sections");
    requiredCovered.add("appdata_cache");
    coverage.push({
      id: "tracker_sections",
      included: true,
      count: sectionCount,
      bytes: appJson.length,
      sha256: appSha,
    });
    coverage.push({ id: "appdata_cache", included: true, count: sectionCount });
  } else {
    gaps.push({
      sourceId: "tracker_sections",
      reason: "No sections or drivers in AppData",
      detail: `sections=${sectionCount} drivers=${driverIds.length}`,
    });
    coverage.push({ id: "tracker_sections", included: false, gap: "empty AppData" });
  }

  // --- Drug tests ---
  const drug = await collectors.listDrugEvents(driverIds);
  const drugBytes = jsonBytes({ mode: drug.mode, events: drug.events });
  const drugSha = await push("data/drug-tests/events.json", drugBytes, "application/json");
  counts.drugEvents = Array.isArray(drug.events) ? drug.events.length : 0;
  if (drug.error) {
    gaps.push({
      sourceId: "drug_test_events",
      reason: "Drug/CCF export failed",
      detail: drug.error,
    });
    coverage.push({
      id: "drug_test_events",
      included: false,
      count: counts.drugEvents,
      gap: drug.error,
    });
  } else if (drug.mode === "mock" && !allowMock) {
    gaps.push({
      sourceId: "drug_test_events",
      reason: "Drug/CCF collected from mock — not Prod RPC SoT",
      detail: "Enable VITE_DRIVER_DRUG_TESTS_SECURE=1 for VERIFIED COMPLETE",
    });
    coverage.push({
      id: "drug_test_events",
      included: false,
      count: counts.drugEvents,
      gap: "mock mode",
    });
  } else {
    requiredCovered.add("drug_test_events");
    coverage.push({
      id: "drug_test_events",
      included: true,
      count: counts.drugEvents,
      bytes: drugBytes.length,
      sha256: drugSha,
    });
  }

  // --- Rate cards ---
  const rates = await collectors.listRateCards(driverIds);
  const rateBytes = jsonBytes({ mode: rates.mode, cards: rates.cards });
  const rateSha = await push("data/rate-cards/cards.json", rateBytes, "application/json");
  counts.rateCards = Array.isArray(rates.cards) ? rates.cards.length : 0;
  if (rates.error) {
    gaps.push({ sourceId: "rate_cards", reason: "Rate card export failed", detail: rates.error });
    coverage.push({ id: "rate_cards", included: false, gap: rates.error });
  } else if (rates.mode === "mock" && !allowMock) {
    gaps.push({
      sourceId: "rate_cards",
      reason: "Rate cards from mock — not Prod RPC",
      detail: "Enable VITE_DRIVER_RATE_CARD_SECURE=1 for VERIFIED COMPLETE",
    });
    coverage.push({ id: "rate_cards", included: false, count: counts.rateCards, gap: "mock mode" });
  } else {
    requiredCovered.add("rate_cards");
    coverage.push({
      id: "rate_cards",
      included: true,
      count: counts.rateCards,
      bytes: rateBytes.length,
      sha256: rateSha,
    });
  }

  // --- Portal accounts (no secrets) ---
  const portals = await collectors.listPortalAccounts();
  const portalBytes = jsonBytes({ accounts: portals.accounts });
  const portalSha = await push("data/portal/accounts.json", portalBytes, "application/json");
  counts.portalAccounts = Array.isArray(portals.accounts) ? portals.accounts.length : 0;
  if (portals.error) {
    gaps.push({
      sourceId: "portal_accounts",
      reason: "Portal accounts export failed",
      detail: portals.error,
    });
    coverage.push({ id: "portal_accounts", included: false, gap: portals.error });
  } else {
    requiredCovered.add("portal_accounts");
    coverage.push({
      id: "portal_accounts",
      included: true,
      count: counts.portalAccounts,
      bytes: portalBytes.length,
      sha256: portalSha,
    });
  }

  // --- Activity (full paginated required) ---
  const activity = await collectors.listPortalActivity();
  const actMeta = {
    strategy: activity.strategy,
    truncated: activity.truncated,
    totalKnown: activity.totalKnown ?? null,
    exportedCount: Array.isArray(activity.rows) ? activity.rows.length : 0,
    error: activity.error,
  };
  const actBytes = jsonBytes({ rows: activity.rows, meta: actMeta });
  await push("data/portal/activity.json", actBytes, "application/json");
  await push("history/activity-export.json", jsonBytes(actMeta), "application/json");
  counts.portalActivity = actMeta.exportedCount;
  if (activity.error && !actMeta.exportedCount) {
    gaps.push({
      sourceId: "portal_activity",
      reason: "Activity export failed",
      detail: activity.error,
    });
    coverage.push({ id: "portal_activity", included: false, gap: activity.error });
  } else if (
    activity.truncated ||
    activity.strategy === "capped" ||
    activity.strategy === "failed"
  ) {
    gaps.push({
      sourceId: "portal_activity",
      reason: "Activity export truncated or incomplete",
      detail: `strategy=${activity.strategy} exported=${actMeta.exportedCount} totalKnown=${actMeta.totalKnown ?? "?"} truncated=${activity.truncated}`,
    });
    coverage.push({
      id: "portal_activity",
      included: false,
      count: actMeta.exportedCount,
      gap: "truncated",
    });
  } else {
    requiredCovered.add("portal_activity");
    coverage.push({ id: "portal_activity", included: true, count: actMeta.exportedCount });
  }

  // Document deny-all audit as intentional exclude (not a COMPLETE blocker by inventory, but listed)
  coverage.push({
    id: "sensitive_audit_log",
    included: false,
    gap: "Deny-all RLS — requires service_role / Dashboard export approval",
  });
  gaps.push({
    sourceId: "sensitive_audit_log",
    reason: "Excluded — deny-all RLS (approval required for service_role export)",
    detail: "Non-blocking for archive COMPLETE per inventory; continuous DR still approval-gated",
  });
  // Note: sensitive_audit is NOT requiredForComplete — strip from decideVerification via inventory.
  // But we still record the gap for honesty. Remove from gaps that block? decideVerification only
  // checks required sources — OK to keep in gaps[] for UI.

  // --- UI prefs ---
  if (includeUi) {
    const prefs = collectors.readLocalPrefs();
    await push("data/browser/ui-prefs.json", jsonBytes(prefs), "application/json");
    counts.uiPrefKeys = Object.keys(prefs).length;
    coverage.push({ id: "ui_prefs", included: true, count: counts.uiPrefKeys });
  }

  // --- Offline dirty + change capture ---
  const dirty = collectors.readOfflineDirty();
  await push("changes/offline-dirty.json", jsonBytes(dirty), "application/json");
  const changeSlice = collectors.readChangeCapture?.() ?? {
    entries: [],
    note: "no change-capture collector",
  };
  await push("changes/change-capture.json", jsonBytes(changeSlice), "application/json");
  coverage.push({
    id: "change_capture",
    included: true,
    count: Array.isArray(changeSlice.entries) ? changeSlice.entries.length : 0,
  });
  await push(
    "changes/summary.json",
    jsonBytes({
      exportedAt,
      driverCount: driverIds.length,
      drugEvents: counts.drugEvents,
      rateCards: counts.rateCards,
      dirtySectionIds: dirty.dirtySectionIds,
      activityStrategy: activity.strategy,
    }),
    "application/json",
  );
  coverage.push({ id: "offline_dirty", included: true, count: dirty.dirtySectionIds.length });

  // --- Attachments (real bytes required when URLs exist) ---
  const urls = extractAttachmentUrls(appData);
  counts.attachmentUrlsFound = urls.length;
  let attachmentOk = 0;
  const attachmentIndex: {
    url: string;
    path?: string;
    status: string;
    reason?: string;
    bytes?: number;
  }[] = [];
  if (fetchAtt && urls.length) {
    for (let i = 0; i < urls.length; i++) {
      const url = urls[i]!;
      const res = await collectors.fetchAttachment(url);
      if (res.ok) {
        const name = safeAttachmentFilename(url, i);
        const path = `attachments/${name}`;
        await push(path, res.bytes, res.contentType);
        attachmentOk += 1;
        attachmentIndex.push({
          url: url.startsWith("data:") ? `data:(${res.contentType})` : url,
          path,
          status: "ok",
          bytes: res.bytes.length,
        });
      } else {
        attachmentIndex.push({
          url: url.startsWith("data:") ? "data:(redacted)" : url,
          status: "missing",
          reason: res.reason,
        });
        gaps.push({
          sourceId: "attachments_bytes",
          reason: "Attachment missing or unreachable — bytes not included",
          detail: `${url.startsWith("data:") ? "data-uri" : url} (${res.reason})`,
        });
      }
    }
  } else if (urls.length && !fetchAtt) {
    for (const url of urls) {
      attachmentIndex.push({
        url: url.startsWith("data:") ? "data:(skipped)" : url,
        status: "skipped",
      });
    }
    gaps.push({
      sourceId: "attachments_bytes",
      reason: "Attachment fetch disabled while URLs present",
      detail: `${urls.length} URL(s) not fetched`,
    });
  }
  counts.attachmentsFetched = attachmentOk;
  await push("attachments/index.json", jsonBytes({ urls: attachmentIndex }), "application/json");
  if (urls.length === 0) {
    requiredCovered.add("attachments_bytes");
    coverage.push({ id: "attachments_bytes", included: true, count: 0 });
  } else if (attachmentOk === urls.length) {
    requiredCovered.add("attachments_bytes");
    coverage.push({ id: "attachments_bytes", included: true, count: attachmentOk });
  } else {
    coverage.push({
      id: "attachments_bytes",
      included: false,
      count: attachmentOk,
      gap: `${urls.length - attachmentOk} missing of ${urls.length}`,
    });
  }

  // --- Schema + version ---
  await push("schema/sections.json", jsonBytes(schemaDoc()), "application/json");
  const appVersion = {
    app: DR_ARCHIVE_APP,
    formatVersion: DR_ARCHIVE_FORMAT_VERSION,
    exportedAt,
    gitHint: "shaheen-hr.pages.dev / Driver Compliance",
    viteModes: {
      drugTestsSecure: getDriverDrugTestMode() === "secure",
      rateCardSecure: getDriverRateCardMode() === "secure",
    },
  };
  await push("application-version.json", jsonBytes(appVersion), "application/json");

  // --- Encryption gate ---
  const willEncrypt = Boolean(opts.passphrase);
  if (!willEncrypt && !allowPlain) {
    gaps.push({
      sourceId: "archive_encryption",
      reason: "Archive not encrypted",
      detail: "Passphrase (≥8 chars) required for VERIFIED COMPLETE",
    });
    coverage.push({ id: "archive_encryption", included: false, gap: "plaintext" });
  } else {
    requiredCovered.add("archive_encryption");
    coverage.push({ id: "archive_encryption", included: true });
  }

  // Drop non-blocking sensitive_audit gap from required-blocking path (already not required).
  // Keep it in gaps for honesty UI — decideVerification ignores non-required.

  const verification = decideVerification(gaps, requiredCovered);

  // --- Integrity: content hashes only (no self-reference) ---
  const contentChecksums: Record<string, string> = {};
  for (const f of files) {
    if (INTEGRITY_EXCLUDED.has(f.path)) continue;
    contentChecksums[f.path] = await sha256Bytes(f.bytes);
  }
  await push(
    "integrity/checksums.json",
    jsonBytes({
      algorithm: "SHA-256",
      selfExcluded: true,
      excludedPaths: [...INTEGRITY_EXCLUDED],
      files: contentChecksums,
    }),
    "application/json",
  );

  // README first (content), then manifest listing every file except itself.
  await push("README.md", utf8(readmeText(verification, gaps)), "text/markdown");
  const filesForManifestList = files.filter((f) => f.path !== "manifest.json");
  const manifestFileList: { path: string; sha256: string; bytes: number }[] = [];
  for (const f of filesForManifestList) {
    manifestFileList.push({
      path: f.path,
      sha256: await sha256Bytes(f.bytes),
      bytes: f.bytes.length,
    });
  }

  const finalManifest: DrManifest = {
    app: DR_ARCHIVE_APP,
    formatVersion: DR_ARCHIVE_FORMAT_VERSION,
    exportedAt,
    exportedByEmail: opts.actorEmail ?? null,
    verification,
    gaps,
    coverage,
    counts,
    files: manifestFileList,
    encryption: willEncrypt ? "aes-256-gcm" : "none",
    notes: [
      "Driver Compliance only — Admin/Dispatch/Personal excluded",
      "No passwords, JWTs, or service keys included",
      "integrity/checksums.json excludes itself, manifest.json, and README.md",
      verification === "VERIFIED COMPLETE"
        ? "All required sources present with successful collection + encryption"
        : "See gaps[] for exact incomplete items — do not treat as full continuous protection",
    ],
  };
  await push("manifest.json", jsonBytes(finalManifest), "application/json");

  const zipBytes = buildZip(files.map((f) => ({ path: f.path, bytes: f.bytes })));
  const day = exportedAt.slice(0, 10);
  const tag = verification === "VERIFIED COMPLETE" ? "COMPLETE" : "INCOMPLETE";

  if (opts.passphrase) {
    const pkg = await encryptArchiveBytes(zipBytes, opts.passphrase, {
      verificationHint: verification,
      exportedAt,
    });
    const encBytes = encryptedPackageToBytes(pkg);
    return {
      manifest: finalManifest,
      files,
      bytes: encBytes,
      blob: new Blob([encBytes.slice()], { type: "application/json" }),
      filename: `shaheen-compliance-dr-${day}-${tag}.encrypted.json`,
      verification,
      gaps,
    };
  }

  return {
    manifest: finalManifest,
    files,
    bytes: zipBytes,
    blob: new Blob([zipBytes.slice()], { type: "application/zip" }),
    filename: `shaheen-compliance-dr-${day}-${tag}.zip`,
    verification,
    gaps,
  };
}

export async function verifyArchiveFiles(files: DrArchiveFile[]): Promise<{
  ok: boolean;
  mismatches: string[];
  manifest: DrManifest | null;
}> {
  const manifestFile = files.find((f) => f.path === "manifest.json");
  if (!manifestFile) return { ok: false, mismatches: ["manifest.json missing"], manifest: null };
  const manifest = JSON.parse(fromUtf8(manifestFile.bytes)) as DrManifest;
  const mismatches: string[] = [];

  // Verify manifest.files entries (manifest itself is intentionally omitted from its own list)
  for (const entry of manifest.files) {
    const f = files.find((x) => x.path === entry.path);
    if (!f) {
      mismatches.push(`missing ${entry.path}`);
      continue;
    }
    const h = await sha256Bytes(f.bytes);
    if (h !== entry.sha256) mismatches.push(`checksum ${entry.path}`);
  }

  // Verify integrity/checksums.json content hashes (no self-hash expected)
  const integrityFile = files.find((f) => f.path === "integrity/checksums.json");
  if (integrityFile) {
    try {
      const integrity = JSON.parse(fromUtf8(integrityFile.bytes)) as {
        files?: Record<string, string>;
        selfExcluded?: boolean;
      };
      if (integrity.files && "integrity/checksums.json" in integrity.files) {
        mismatches.push("integrity/checksums.json must not self-hash");
      }
      for (const [path, expected] of Object.entries(integrity.files || {})) {
        const f = files.find((x) => x.path === path);
        if (!f) {
          mismatches.push(`integrity missing ${path}`);
          continue;
        }
        const h = await sha256Bytes(f.bytes);
        if (h !== expected) mismatches.push(`integrity checksum ${path}`);
      }
    } catch {
      mismatches.push("integrity/checksums.json unreadable");
    }
  } else {
    mismatches.push("integrity/checksums.json missing");
  }

  return { ok: mismatches.length === 0, mismatches, manifest };
}
