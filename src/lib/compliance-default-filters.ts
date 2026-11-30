/**
 * Universal Driver Compliance defaults for Employment + Issues filters.
 *
 * Fresh open / navigate into a section / refresh / re-login → Active + Show All.
 * Manual changes stay in React state while the section is open; they must not
 * be restored from localStorage/sessionStorage on re-entry.
 *
 * Admin & Attendance is out of scope. Never write driver/employee data here.
 */

export type ComplianceEmploymentFilter = "active" | "inactive" | "leave" | "all";
export type ComplianceIssuesFilter = "show_all" | "only_issues";

/** Canonical defaults for every Driver Compliance surface with these filters. */
export const COMPLIANCE_DEFAULT_EMPLOYMENT = "active" as const satisfies ComplianceEmploymentFilter;
export const COMPLIANCE_DEFAULT_ISSUES = "show_all" as const satisfies ComplianceIssuesFilter;

/** DataTable employment values (no Leave chip on section tables). */
export type DataTableEmploymentFilter = "all" | "active" | "inactive";

/**
 * Employment default for a section table.
 * Inactive Drivers roster stays Inactive so the page is usable; every other
 * section opens on Active.
 */
export function defaultDataTableEmployment(sectionId: string): DataTableEmploymentFilter {
  return sectionId === "inactive" ? "inactive" : "active";
}

/** Issues "Show All" ↔ alertsOnly=false; "Only Issues" ↔ true. */
export function defaultAlertsOnly(): boolean {
  return false;
}

const ISSUES_ONLY_PREFIX = "shaheen-issues-only-";
const PREF_KEYS = [
  "shaheen-ui-pref-driver-cards",
  "shaheen-ui-pref-dashboard",
] as const;

function stripEmploymentIssuesFields(obj: Record<string, unknown>): {
  cleaned: Record<string, unknown>;
  changed: boolean;
} {
  const cleaned = { ...obj };
  let changed = false;
  for (const key of ["statusFilter", "filter", "af"] as const) {
    if (key in cleaned) {
      delete cleaned[key];
      changed = true;
    }
  }
  return { cleaned, changed };
}

function safeRemove(storage: Storage, key: string) {
  try {
    storage.removeItem(key);
  } catch {
    /* ignore */
  }
}

function rewriteJsonKey(storage: Storage, key: string) {
  try {
    const raw = storage.getItem(key);
    if (!raw) return;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return;
    const { cleaned, changed } = stripEmploymentIssuesFields(parsed as Record<string, unknown>);
    if (!changed) return;
    storage.setItem(key, JSON.stringify(cleaned));
  } catch {
    /* ignore */
  }
}

function clearIssuesOnlyKeys(storage: Storage) {
  const toRemove: string[] = [];
  try {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key && key.startsWith(ISSUES_ONLY_PREFIX)) toRemove.push(key);
    }
  } catch {
    return;
  }
  for (const key of toRemove) safeRemove(storage, key);
}

function clearTablePrefEmployment(storage: Storage) {
  const toRewrite: string[] = [];
  try {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key && key.startsWith("shaheen-ui-pref-table-")) toRewrite.push(key);
    }
  } catch {
    return;
  }
  for (const key of toRewrite) rewriteJsonKey(storage, key);
}

/**
 * Strip persisted Employment / Issues overrides so re-entering a section
 * cannot restore Inactive or Only Issues from a prior visit.
 * Safe to call on mount / section enter; does not touch driver data keys.
 */
type PrefStorage = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

const NOOP_STORAGE: PrefStorage = {
  length: 0,
  key: () => null,
  getItem: () => null,
  setItem: () => undefined,
  removeItem: () => undefined,
};

export function clearComplianceDefaultFilterOverrides(
  storage: PrefStorage = typeof localStorage !== "undefined" ? localStorage : NOOP_STORAGE,
): void {
  for (const key of PREF_KEYS) rewriteJsonKey(storage as Storage, key);
  clearTablePrefEmployment(storage as Storage);
  clearIssuesOnlyKeys(storage as Storage);
  if (typeof sessionStorage !== "undefined" && storage === localStorage) {
    for (const key of PREF_KEYS) rewriteJsonKey(sessionStorage, key);
    clearTablePrefEmployment(sessionStorage);
    clearIssuesOnlyKeys(sessionStorage);
  }
}

/** Strip employment/issues keys from a prefs object (load/save helpers). */
export function omitComplianceDefaultFilterFields<T extends Record<string, unknown>>(prefs: T): T {
  const { cleaned } = stripEmploymentIssuesFields(prefs as Record<string, unknown>);
  return cleaned as T;
}
