/**
 * Remember UI-only filter / layout preferences in localStorage.
 * Never write driver, employee, payroll, or auth data here.
 *
 * Employment Status + Issues (Show All / Only Issues) are NOT persisted —
 * see `@/lib/compliance-default-filters`. They always open Active + Show All.
 */

import {
  clearComplianceDefaultFilterOverrides,
  omitComplianceDefaultFilterFields,
} from "@/lib/compliance-default-filters";

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as T;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore */
  }
}

export type DriverCardsPrefs = {
  listScope?: "company" | "owner_operator" | "new";
  /** @deprecated Not restored — universal default is Active. Kept optional for old JSON. */
  statusFilter?: "active" | "leave" | "inactive" | "all";
  exp?: "all" | "expired" | "d15" | "d30" | "compliant";
  tempNotesOnly?: boolean;
};

export type DataTablePrefs = {
  listScope?: "company" | "owner_operator" | "new";
  /** @deprecated Not restored — universal default is Active (Inactive section → inactive). */
  filter?: "all" | "active" | "inactive";
  /**
   * DMV-only compact enrollment filter (UI prefs only — never driver data).
   * Legacy workflow ids (del_pending / enrollment_pending / enrollment_complete)
   * are healed to "all" by healEnrollmentFilter when loading the table.
   */
  enrollmentFilter?:
    | "all"
    | "del"
    | "enrolled"
    | "enrolled_only"
    | "del_pending"
    | "enrollment_pending"
    | "enrollment_complete";
  /** Queries/Clearinghouse workflow filter (UI prefs only — never invents driver data). */
  clearinghouseQueryFilter?:
    | "all"
    | "pre_employment"
    | "annual_limited"
    | "annual_full"
    | "current"
    | "historical"
    | "multiple_active"
    | "missing_required"
    | "annual_due_soon"
    | "needs_review";
  /**
   * Only Issues: when true, fixed rows drop off immediately instead of waiting for Refresh (#27).
   * UI prefs only — never driver data.
   */
  autoCollapseFixed?: boolean;
};

export type DashboardPrefs = {
  /** @deprecated Not restored — universal default is Active. */
  af?: "active" | "inactive" | "all";
  exp?: "all" | "expired" | "d15" | "d30" | "compliant";
  cat?: "all" | "expired" | "soon" | "applied" | "missing" | "notes";
};

export type AttendancePrefs = {
  focus?: "all" | "active" | "leave" | "inactive" | "missing" | "review";
  /** Employee ids forced open/closed; omitted = density default. */
  expanded?: Record<string, boolean>;
};

const DRIVER_CARDS = "shaheen-ui-pref-driver-cards";
const DATA_TABLE = (sectionId: string) => `shaheen-ui-pref-table-${sectionId}`;
const DASHBOARD = "shaheen-ui-pref-dashboard";
const ATTENDANCE = "shaheen-ui-pref-attendance";

function stripDefaultFilterFields<T extends Record<string, unknown>>(raw: T | null): T {
  if (!raw) return {} as T;
  return omitComplianceDefaultFilterFields(raw);
}

/** Call once when opening a Compliance filter surface so stale overrides cannot win. */
export function resetComplianceDefaultFilterStorage() {
  clearComplianceDefaultFilterOverrides();
}

export function loadDriverCardsPrefs(): DriverCardsPrefs {
  return stripDefaultFilterFields(readJson<DriverCardsPrefs>(DRIVER_CARDS));
}
export function saveDriverCardsPrefs(p: DriverCardsPrefs) {
  const next = stripDefaultFilterFields({ ...loadDriverCardsPrefs(), ...p });
  writeJson(DRIVER_CARDS, next);
}

export function loadDataTablePrefs(sectionId: string): DataTablePrefs {
  return stripDefaultFilterFields(readJson<DataTablePrefs>(DATA_TABLE(sectionId)));
}
export function saveDataTablePrefs(sectionId: string, p: DataTablePrefs) {
  const next = stripDefaultFilterFields({ ...loadDataTablePrefs(sectionId), ...p });
  writeJson(DATA_TABLE(sectionId), next);
}

export function loadDashboardPrefs(): DashboardPrefs {
  return stripDefaultFilterFields(readJson<DashboardPrefs>(DASHBOARD));
}
export function saveDashboardPrefs(p: DashboardPrefs) {
  const next = stripDefaultFilterFields({ ...loadDashboardPrefs(), ...p });
  writeJson(DASHBOARD, next);
}

export function loadAttendancePrefs(): AttendancePrefs {
  const raw = readJson<AttendancePrefs>(ATTENDANCE) ?? {};
  if (raw.expanded && typeof raw.expanded === "object" && !Array.isArray(raw.expanded)) {
    return { ...raw, expanded: raw.expanded };
  }
  const { expanded: _drop, ...rest } = raw;
  return rest;
}
export function saveAttendancePrefs(p: AttendancePrefs) {
  writeJson(ATTENDANCE, { ...loadAttendancePrefs(), ...p });
}
