/**
 * Word status badges for Driver Dossier / Issues PDFs.
 * Reuses statusFromCell + appliedExpiryView — never invents Valid from Applied.
 */
import {
  APPLIED_EXPIRING_SOON_DAYS,
  appliedExpiryView,
  daysUntil,
  isOldExpiry,
  normStatus,
  parseISO,
} from "./alerts";
import { statusFromCell } from "./inspection-readiness";
import type { ComplianceWordStatus } from "./compliance-pdf";

export type { ComplianceWordStatus };

/**
 * Map stored status + optional expiry into a word badge.
 * Applied never becomes VALID. Applied+past expiry → APPLIED+EXPIRED.
 */
export function dossierWordStatus(opts: {
  statusRaw: string;
  expiryRaw?: string;
  noExpiryRequired?: boolean;
  soonDays?: number;
}): ComplianceWordStatus {
  const statusRaw = opts.statusRaw ?? "";
  const expiryRaw = opts.expiryRaw ?? "";
  const soon = opts.soonDays ?? APPLIED_EXPIRING_SOON_DAYS;
  const s = normStatus(statusRaw);

  if (s === "Applied") {
    const view = appliedExpiryView(expiryRaw, soon);
    if (view?.expiration === "Expired") return "APPLIED+EXPIRED";
    if (view?.expiration === "Expiring Soon") return "APPLIED"; // Applied stays Applied; expiry is separate axis
    return "APPLIED";
  }

  if (s === "Invalid") return "INVALID";
  if (s === "Missing" || s === "Sign Missing" || (!s && !expiryRaw.trim())) return "MISSING";
  if (s === "Expired") return "EXPIRED";

  if (s === "Valid") {
    if (opts.noExpiryRequired) return "VALID";
    if (!expiryRaw.trim()) return "UNABLE TO VERIFY";
    if (isOldExpiry(expiryRaw)) return "VALID";
    const d = parseISO(expiryRaw);
    if (!d) return "UNABLE TO VERIFY";
    const left = daysUntil(d);
    if (left < 0) return "EXPIRED";
    if (left <= soon) return "EXPIRING SOON";
    return "VALID";
  }

  // Align unknown / empty-with-date with inspection-readiness honesty.
  const mapped = statusFromCell({
    statusRaw,
    expiryRaw,
    ...(opts.noExpiryRequired ? { noExpiryRequired: true } : {}),
  });
  switch (mapped.status) {
    case "expired":
      return "EXPIRED";
    case "missing":
      return "MISSING";
    case "pending":
      return "PENDING";
    case "unable":
      return "UNABLE TO VERIFY";
    case "n_a":
      return "N/A";
    case "verified":
      return "VALID";
    case "present":
      return "PENDING";
    default:
      return "N/A";
  }
}

/** Sort rank for critical-first dossier lists (lower = worse). */
export function wordStatusUrgency(status: ComplianceWordStatus): number {
  switch (status) {
    case "EXPIRED":
    case "APPLIED+EXPIRED":
      return 0;
    case "MISSING":
    case "INVALID":
      return 1;
    case "EXPIRING SOON":
      return 2;
    case "APPLIED":
    case "PENDING":
      return 3;
    case "UNABLE TO VERIFY":
      return 4;
    case "VALID":
      return 5;
    case "N/A":
    default:
      return 6;
  }
}

export function isActionableWordStatus(status: ComplianceWordStatus): boolean {
  return (
    status === "EXPIRED" ||
    status === "MISSING" ||
    status === "INVALID" ||
    status === "EXPIRING SOON" ||
    status === "APPLIED" ||
    status === "APPLIED+EXPIRED" ||
    status === "PENDING" ||
    status === "UNABLE TO VERIFY"
  );
}
