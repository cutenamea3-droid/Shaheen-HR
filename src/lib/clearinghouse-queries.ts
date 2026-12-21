/**
 * Clearinghouse Query Management — Driver Compliance Queries only.
 * Code-only jsonb on tracker_sections queries rows (like DMV DEL enrollment).
 * Never invents dates from "New driver"/"Old" placeholders.
 * Never claims FMCSA consent or performs real Clearinghouse queries.
 * Never deletes/merges historical query documents.
 */
import {
  cellsOf,
  type AppData,
  type ClearinghouseQueryRecord,
  type EmploymentPeriod,
  type QueryConsent,
  type QueryDesignation,
  type QueryLifecycle,
  type QueryPurpose,
  type QueryType,
  type Row,
} from "./sections";

/** Local status peek — avoid importing alerts.ts (circular with placeholder helpers). */
function peekStatus(v: unknown): string {
  const s = (v == null ? "" : typeof v === "string" ? v : String(v)).trim().toLowerCase();
  if (!s) return "";
  if (s === "valid") return "Valid";
  if (s === "applied") return "Applied";
  if (s === "missing") return "Missing";
  if (s === "expired") return "Expired";
  if (s === "invalid") return "Invalid";
  return s;
}

/** Column indices in Queries section (post dual-plan migration). */
export const QUERIES_COLS = {
  name: 0,
  annualStatus: 1,
  annualExpiry: 2,
  preEmpStatus: 3,
  preEmpExpiry: 4,
  notes: 5,
  annualPlan: 6,
  preEmpPlan: 7,
  active: 8,
  tempNote: 9,
} as const;

export type QuerySlot = "annual" | "pre_employment";

export const NEW_DRIVER_QUERY_EXPIRY = "New driver";

function isQueryCalendarDate(value: string | undefined): boolean {
  const iso = value?.trim() ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const time = Date.parse(iso + "T00:00:00Z");
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === iso;
}

/** Initialize only the Annual waiting state. A real Pre-Employment date is optional at intake. */
export function initializeNewDriverQueries(cells: string[]): string[] {
  const next = [...cells];
  const { annualStatus, annualExpiry, preEmpStatus, preEmpExpiry } = QUERIES_COLS;
  next[annualStatus] = "Valid";
  next[annualExpiry] = NEW_DRIVER_QUERY_EXPIRY;
  next[preEmpStatus] = isQueryCalendarDate(next[preEmpExpiry]) ? "Valid" : "Missing";
  return next;
}

export type ClearinghouseQueryFilter =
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

export const CLEARINGHOUSE_QUERY_FILTERS: { id: ClearinghouseQueryFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "pre_employment", label: "Pre-Employment" },
  { id: "annual_limited", label: "Annual Limited" },
  { id: "annual_full", label: "Annual Full" },
  { id: "current", label: "Current" },
  { id: "historical", label: "Old Historical" },
  { id: "multiple_active", label: "Multiple Active" },
  { id: "missing_required", label: "Missing Required" },
  { id: "annual_due_soon", label: "Annual Due Soon" },
  { id: "needs_review", label: "Needs Review" },
];

const PLACEHOLDER_UNAVAILABLE = "No automatic suggestion available";

/** Annual expiry "New driver" / "New Driver!" — not a calendar date. */
export function isNewDriverQueryPlaceholder(v: unknown): boolean {
  const s = v == null ? "" : typeof v === "string" ? v : String(v);
  const t = s.trim().toLowerCase();
  if (!t || /^\d{4}-\d{2}-\d{2}/.test(t)) return false;
  return /^new\s*driver\b/.test(t);
}

/**
 * Pre-Employment expiry "Old" / " Old" — text placeholder, not lifecycle Historical.
 * Distinct from "New driver" (which also matches a naive includes("old") check).
 */
export function isOldQueryPlaceholder(v: unknown): boolean {
  const s = v == null ? "" : typeof v === "string" ? v : String(v);
  const t = s.trim().toLowerCase();
  if (!t || /^\d{4}-\d{2}-\d{2}/.test(t)) return false;
  if (isNewDriverQueryPlaceholder(v)) return false;
  return t.includes("old");
}

/** True placeholder in an expiration cell — not a calendar date. */
export function isQueryDatePlaceholder(v: unknown): boolean {
  return isNewDriverQueryPlaceholder(v) || isOldQueryPlaceholder(v);
}

/**
 * Active Clearinghouse path for org designation (not regulatory proof).
 * - New driver (Annual "New driver", or Pre-Emp still Missing): Pre-Employment first.
 * - When Pre-Employment is Old placeholder or expired calendar date: Annual is active.
 * Manual cell edits always win; this only derives presentation / designation.
 */
export function activeClearinghousePath(
  row: Row | null | undefined,
  todayMs = Date.now(),
): "pre_employment" | "annual" {
  if (!row) return "pre_employment";
  const cells = cellsOf(row);
  const preExp = cells[QUERIES_COLS.preEmpExpiry] ?? "";
  if (isOldQueryPlaceholder(preExp)) return "annual";

  const preIso = asIsoDate(preExp);
  if (preIso) {
    const d = Date.parse(preIso + "T00:00:00");
    if (Number.isFinite(d)) {
      const today = new Date(todayMs);
      const start = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
      if (d < start) return "annual";
    }
  }

  const annExp = cells[QUERIES_COLS.annualExpiry] ?? "";
  if (isNewDriverQueryPlaceholder(annExp)) return "pre_employment";

  const preStatus = peekStatus(cells[QUERIES_COLS.preEmpStatus] ?? "");
  if (!preStatus || preStatus === "Missing") return "pre_employment";

  return "pre_employment";
}

/** Alias used by alerts / plan-dates (backward compatible with isOldExpiry). */
export function isClearinghousePlaceholderExpiry(v: unknown): boolean {
  return isQueryDatePlaceholder(v);
}

export function suggestionTextForExpiry(expiryRaw: unknown): string | null {
  if (isQueryDatePlaceholder(expiryRaw) || !(expiryRaw == null ? "" : String(expiryRaw)).trim()) {
    return PLACEHOLDER_UNAVAILABLE;
  }
  return null;
}

export function purposeLabel(p: QueryPurpose): string {
  switch (p) {
    case "pre_employment":
      return "Pre-Employment";
    case "annual":
      return "Annual";
    case "follow_on":
      return "Follow-On";
    default:
      return "Query";
  }
}

export function typeLabel(t: QueryType | null | undefined): string {
  if (t === "full") return "Full";
  if (t === "limited") return "Limited";
  return "Type unset";
}

export function lifecycleLabel(l: QueryLifecycle): string {
  return l === "historical" ? "Old / Historical" : "Current / Active";
}

export function designationLabel(d: QueryDesignation): string {
  return d === "primary" ? "Primary" : "Secondary";
}

export function consentLabel(c: QueryConsent | null | undefined): string {
  switch (c) {
    case "full_electronic":
      return "Full requires electronic consent (not claimed here)";
    case "limited_general":
      return "Limited uses general consent (not claimed here)";
    case "unknown":
      return "Consent unknown — Needs Review";
    case "not_claimed":
    default:
      return "Consent not claimed from this app";
  }
}

function asIsoDate(raw: unknown): string {
  if (raw == null) return "";
  const t = typeof raw === "string" ? raw.trim() : String(raw).trim();
  if (!t) return "";
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(0, 10);
  return "";
}

function newId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function healQueryRecord(raw: unknown): ClearinghouseQueryRecord | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const e = raw as Record<string, unknown>;
  const id = typeof e.id === "string" && e.id.trim() ? e.id.trim() : null;
  if (!id) return null;
  const purposeRaw = String(e.purpose ?? "").toLowerCase();
  const purpose: QueryPurpose =
    purposeRaw === "pre_employment" || purposeRaw === "pre-employment" || purposeRaw === "preemp"
      ? "pre_employment"
      : purposeRaw === "follow_on" || purposeRaw === "follow-on" || purposeRaw === "additional"
        ? "follow_on"
        : "annual";
  const typeRaw = String(e.queryType ?? e.type ?? "").toLowerCase();
  let queryType: QueryType | null =
    typeRaw === "full" ? "full" : typeRaw === "limited" ? "limited" : null;
  // Pre-Employment is always Full when type missing.
  if (purpose === "pre_employment" && queryType == null) queryType = "full";
  const lifeRaw = String(e.lifecycle ?? "").toLowerCase();
  const lifecycle: QueryLifecycle =
    lifeRaw === "historical" || lifeRaw === "old" || lifeRaw === "old/historical"
      ? "historical"
      : "current";
  const desRaw = String(e.designation ?? "").toLowerCase();
  const designation: QueryDesignation = desRaw === "secondary" ? "secondary" : "primary";
  const consentRaw = String(e.consent ?? "").toLowerCase();
  const consent: QueryConsent =
    consentRaw === "full_electronic"
      ? "full_electronic"
      : consentRaw === "limited_general"
        ? "limited_general"
        : consentRaw === "unknown"
          ? "unknown"
          : "not_claimed";
  const createdAt =
    typeof e.createdAt === "number" && Number.isFinite(e.createdAt)
      ? e.createdAt
      : typeof e.at === "number" && Number.isFinite(e.at)
        ? e.at
        : Date.now();
  const lastUpdatedAt =
    typeof e.lastUpdatedAt === "number" && Number.isFinite(e.lastUpdatedAt)
      ? e.lastUpdatedAt
      : createdAt;
  const slotRaw = String(e.slot ?? "").toLowerCase();
  const slot: QuerySlot | null =
    slotRaw === "annual" ? "annual" : slotRaw === "pre_employment" ? "pre_employment" : null;
  const rec: ClearinghouseQueryRecord = {
    id,
    driverId: typeof e.driverId === "string" ? e.driverId : "",
    employmentPeriodId:
      typeof e.employmentPeriodId === "string" && e.employmentPeriodId
        ? e.employmentPeriodId
        : "period_unknown",
    purpose,
    queryType,
    lifecycle,
    designation,
    consent,
    createdAt,
    lastUpdatedAt,
    needsReview: Boolean(e.needsReview),
  };
  const completedDate = asIsoDate(e.completedDate);
  const expiryDate =
    typeof e.expiryDate === "string" && !isQueryDatePlaceholder(e.expiryDate)
      ? asIsoDate(e.expiryDate)
      : typeof e.expiryDate === "string"
        ? e.expiryDate.trim()
        : "";
  if (completedDate) rec.completedDate = completedDate;
  if (expiryDate) rec.expiryDate = expiryDate;
  if (typeof e.status === "string") rec.status = e.status;
  if (typeof e.result === "string") rec.result = e.result;
  if (typeof e.documentRef === "string") rec.documentRef = e.documentRef;
  if (typeof e.notes === "string") rec.notes = e.notes;
  if (typeof e.futurePlan === "string") rec.futurePlan = e.futurePlan;
  if (typeof e.linkedQueryId === "string") rec.linkedQueryId = e.linkedQueryId;
  if (typeof e.reviewReason === "string") rec.reviewReason = e.reviewReason;
  if (slot) rec.slot = slot;
  // Ambiguous Annual type → Needs Review (do not invent Limited/Full).
  if (purpose === "annual" && queryType == null) {
    rec.needsReview = true;
    rec.reviewReason = rec.reviewReason || "Annual query type unset — choose Limited or Full";
  }
  return rec;
}

export function healClearinghouseQueries(raw: unknown): ClearinghouseQueryRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: ClearinghouseQueryRecord[] = [];
  for (const slot of raw) {
    const h = healQueryRecord(slot);
    if (h) out.push(h);
  }
  return out;
}

export function healEmploymentPeriod(raw: unknown): EmploymentPeriod | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const e = raw as Record<string, unknown>;
  const id = typeof e.id === "string" && e.id.trim() ? e.id.trim() : null;
  if (!id) return null;
  return {
    id,
    driverId: typeof e.driverId === "string" ? e.driverId : "",
    active: e.active !== false,
    ...(typeof e.startedAt === "string" && e.startedAt ? { startedAt: e.startedAt } : {}),
    ...(typeof e.endedAt === "string" && e.endedAt ? { endedAt: e.endedAt } : {}),
    ...(typeof e.label === "string" && e.label ? { label: e.label } : {}),
  };
}

export function healEmploymentPeriods(raw: unknown): EmploymentPeriod[] {
  if (!Array.isArray(raw)) return [];
  const out: EmploymentPeriod[] = [];
  for (const slot of raw) {
    const h = healEmploymentPeriod(slot);
    if (h) out.push(h);
  }
  return out;
}

/** Stored Annual type on row — null means unset (Needs Review), never invent. */
export function annualQueryTypeOf(row: Row | null | undefined): QueryType | null {
  const t = row?.annualQueryType;
  if (t === "full" || t === "limited") return t;
  return null;
}

export function activeEmploymentPeriod(row: Row | null | undefined): EmploymentPeriod | null {
  const periods = healEmploymentPeriods(row?.employmentPeriods);
  const active = periods.find((p) => p.active);
  if (active) return active;
  if (periods.length) return periods[periods.length - 1] ?? null;
  return null;
}

/**
 * Ensure a default active employment period exists in memory for UI — does not
 * invent hire dates. Caller persists via applyEnsureEmploymentPeriod if needed.
 */
export function ensureActivePeriodId(row: Row, at = Date.now()): {
  periodId: string;
  periods: EmploymentPeriod[];
  created: boolean;
} {
  const periods = healEmploymentPeriods(row.employmentPeriods);
  const active = periods.find((p) => p.active);
  if (active) return { periodId: active.id, periods, created: false };
  const id = newId("period");
  const next: EmploymentPeriod = {
    id,
    driverId: row.driverId,
    active: true,
    label: "Current employment",
  };
  void at;
  return { periodId: id, periods: [...periods, next], created: true };
}

/**
 * Derive current-slot views from existing cells + jsonb history.
 * Cells remain source of truth for displayed status/date/plan — never overwritten here.
 */
export function deriveCurrentSlotRecords(row: Row): ClearinghouseQueryRecord[] {
  const cells = cellsOf(row);
  const { periodId } = ensureActivePeriodId(row);
  const existing = healClearinghouseQueries(row.clearinghouseQueries);
  const out: ClearinghouseQueryRecord[] = [];

  const preStatus = cells[QUERIES_COLS.preEmpStatus] ?? "";
  const preExp = cells[QUERIES_COLS.preEmpExpiry] ?? "";
  const prePlan = cells[QUERIES_COLS.preEmpPlan] ?? "";
  const activePath = activeClearinghousePath(row);
  const preExisting = existing.find(
    (q) => q.slot === "pre_employment" && q.lifecycle === "current",
  );
  out.push({
    id: preExisting?.id ?? `slot_pre_${row.id}`,
    driverId: row.driverId,
    employmentPeriodId: preExisting?.employmentPeriodId ?? periodId,
    purpose: "pre_employment",
    queryType: "full",
    lifecycle: "current",
    designation: activePath === "pre_employment" ? "primary" : "secondary",
    status: preStatus,
    expiryDate: preExp,
    futurePlan: prePlan,
    notes: cells[QUERIES_COLS.notes] ?? "",
    consent: "not_claimed",
    slot: "pre_employment",
    createdAt: preExisting?.createdAt ?? row.addedAt ?? 0,
    lastUpdatedAt: preExisting?.lastUpdatedAt ?? Date.now(),
    needsReview: Boolean(preExisting?.needsReview),
    ...(preExisting?.reviewReason ? { reviewReason: preExisting.reviewReason } : {}),
    ...(preExisting?.completedDate ? { completedDate: preExisting.completedDate } : {}),
    ...(preExisting?.documentRef ? { documentRef: preExisting.documentRef } : {}),
    ...(preExisting?.result ? { result: preExisting.result } : {}),
  });

  const annStatus = cells[QUERIES_COLS.annualStatus] ?? "";
  const annExp = cells[QUERIES_COLS.annualExpiry] ?? "";
  const annPlan = cells[QUERIES_COLS.annualPlan] ?? "";
  const annType = annualQueryTypeOf(row);
  const annExisting = existing.find((q) => q.slot === "annual" && q.lifecycle === "current");
  const st = peekStatus(annStatus);
  const needsReview =
    Boolean(annExisting?.needsReview) ||
    (annType == null &&
      !isQueryDatePlaceholder(annExp) &&
      Boolean(annExp.trim() || st === "Valid" || st === "Applied"));
  const annReviewReason = needsReview
    ? annExisting?.reviewReason || "Annual query type unset — choose Limited or Full"
    : annExisting?.reviewReason;
  out.push({
    id: annExisting?.id ?? `slot_ann_${row.id}`,
    driverId: row.driverId,
    employmentPeriodId: annExisting?.employmentPeriodId ?? periodId,
    purpose: "annual",
    queryType: annType,
    lifecycle: "current",
    designation: activePath === "annual" ? "primary" : "secondary",
    status: annStatus,
    expiryDate: annExp,
    futurePlan: annPlan,
    notes: cells[QUERIES_COLS.notes] ?? "",
    consent:
      annType === "full"
        ? "full_electronic"
        : annType === "limited"
          ? "limited_general"
          : "unknown",
    slot: "annual",
    createdAt: annExisting?.createdAt ?? row.addedAt ?? 0,
    lastUpdatedAt: annExisting?.lastUpdatedAt ?? Date.now(),
    needsReview,
    ...(annReviewReason ? { reviewReason: annReviewReason } : {}),
    ...(annExisting?.completedDate ? { completedDate: annExisting.completedDate } : {}),
    ...(annExisting?.documentRef ? { documentRef: annExisting.documentRef } : {}),
    ...(annExisting?.result ? { result: annExisting.result } : {}),
  });

  return out;
}

/** Full history list: persisted historical + derived current slots (no duplicates by id). */
export function queryHistoryOf(row: Row | null | undefined): ClearinghouseQueryRecord[] {
  if (!row) return [];
  const persisted = healClearinghouseQueries(row.clearinghouseQueries);
  const historical = persisted.filter((q) => q.lifecycle === "historical" || !q.slot);
  const current = deriveCurrentSlotRecords(row);
  const byId = new Map<string, ClearinghouseQueryRecord>();
  for (const h of historical) byId.set(h.id, h);
  for (const c of current) byId.set(c.id, c);
  // Also include follow-on / non-slot current records from persisted
  for (const p of persisted) {
    if (p.lifecycle === "current" && !p.slot && !byId.has(p.id)) byId.set(p.id, p);
  }
  return [...byId.values()].sort((a, b) => (b.lastUpdatedAt || 0) - (a.lastUpdatedAt || 0));
}

export function currentActiveQueries(row: Row | null | undefined): ClearinghouseQueryRecord[] {
  return queryHistoryOf(row).filter((q) => q.lifecycle === "current");
}

export function rowNeedsReview(row: Row | null | undefined): boolean {
  return queryHistoryOf(row).some((q) => q.needsReview);
}

export function rowHasMultipleActive(row: Row | null | undefined): boolean {
  const current = currentActiveQueries(row);
  if (row?.queryEntryMode !== "automatic") return current.length > 1;
  return current.filter((q) => !isQueryDatePlaceholder(q.expiryDate)).length > 1;
}

/** Missing required Pre-Employment for new / returning (status Missing or empty). */
export function rowMissingRequiredQuery(row: Row | null | undefined): boolean {
  if (!row) return false;
  const cells = cellsOf(row);
  const pre = peekStatus(cells[QUERIES_COLS.preEmpStatus] ?? "");
  return !pre || pre === "Missing";
}

/**
 * One authoritative Annual deadline per employment period for alerts.
 * Prefer current primary Annual with a real ISO expiry; skip placeholders.
 */
export function authoritativeAnnualExpiry(
  row: Row | null | undefined,
): { expiry: string; queryId: string } | null {
  if (!row) return null;
  const activePeriod = activeEmploymentPeriod(row)?.id;
  const candidates = currentActiveQueries(row).filter((q) => {
    if (q.purpose !== "annual") return false;
    if (activePeriod && q.employmentPeriodId !== activePeriod && q.employmentPeriodId !== "period_unknown")
      return false;
    const exp = q.expiryDate ?? "";
    if (!exp || isQueryDatePlaceholder(exp)) return false;
    return Boolean(asIsoDate(exp));
  });
  if (!candidates.length) {
    // Fall back to Annual cell only when it is a real date.
    const cells = cellsOf(row);
    const exp = cells[QUERIES_COLS.annualExpiry] ?? "";
    if (exp && !isQueryDatePlaceholder(exp) && asIsoDate(exp)) {
      return { expiry: asIsoDate(exp), queryId: `slot_ann_${row.id}` };
    }
    return null;
  }
  const primary = candidates.find((q) => q.designation === "primary") ?? candidates[0]!;
  return { expiry: asIsoDate(primary.expiryDate) || primary.expiryDate!, queryId: primary.id };
}

export type ClearinghousePatch = {
  annualQueryType?: QueryType | null;
  /** Soft-set consent representation only — never claims FMCSA performed consent. */
  annualConsent?: QueryConsent;
};

/**
 * Set or clear Annual Full / Limited on a Queries row.
 * `null` clears to unset (Needs Review). Preserves all cells (plans, dates, notes).
 * No auto-convert Limited→Full. Historical type changes should use archive + audit path.
 */
export function applyAnnualQueryType(
  data: AppData,
  rowId: string,
  nextType: QueryType | null,
  at = Date.now(),
): AppData {
  const sec = data.sections.queries;
  if (!sec || !Array.isArray(sec.rows)) return data;

  let touched = false;
  const rows = sec.rows.map((r) => {
    if (r.id !== rowId) return r;
    const prev = annualQueryTypeOf(r);
    if (prev === nextType) return r;
    touched = true;
    const { periodId, periods } = ensureActivePeriodId(r, at);
    const history = healClearinghouseQueries(r.clearinghouseQueries);
    const cells = cellsOf(r);
    // Upsert current annual slot metadata (do not rewrite cells).
    const withoutCurrentAnn = history.filter(
      (q) => !(q.slot === "annual" && q.lifecycle === "current"),
    );
    const cleared = nextType == null;
    const entry: ClearinghouseQueryRecord = {
      id: history.find((q) => q.slot === "annual" && q.lifecycle === "current")?.id ?? newId("q"),
      driverId: r.driverId,
      employmentPeriodId: periodId,
      purpose: "annual",
      queryType: nextType,
      lifecycle: "current",
      designation: "primary",
      status: cells[QUERIES_COLS.annualStatus] ?? "",
      expiryDate: cells[QUERIES_COLS.annualExpiry] ?? "",
      futurePlan: cells[QUERIES_COLS.annualPlan] ?? "",
      notes: cells[QUERIES_COLS.notes] ?? "",
      consent: cleared
        ? "unknown"
        : nextType === "full"
          ? "full_electronic"
          : "limited_general",
      slot: "annual",
      createdAt: at,
      lastUpdatedAt: at,
      needsReview: cleared,
      reviewReason: cleared
        ? "Annual query type cleared — choose Limited or Full"
        : `Type set to ${typeLabel(nextType)} (consent representation only — not FMCSA claim)`,
    };
    const existingPeriods = healEmploymentPeriods(r.employmentPeriods);
    return {
      ...r,
      annualQueryType: nextType,
      employmentPeriods: existingPeriods.length ? existingPeriods : periods,
      clearinghouseQueries: [...withoutCurrentAnn, entry],
      // cells array reference preserved when unchanged
      cells: r.cells,
    };
  });

  if (!touched) return data;
  return { ...data, sections: { ...data.sections, queries: { ...sec, rows } } };
}

/**
 * Archive current slot values into historical records WITHOUT deleting cell content
 * unless `clearSlots` is requested for a returning-driver new period setup.
 */
function snapshotSlotToHistory(
  row: Row,
  slot: QuerySlot,
  periodId: string,
  at: number,
  designation: QueryDesignation = "secondary",
): ClearinghouseQueryRecord {
  const cells = cellsOf(row);
  const isAnnual = slot === "annual";
  return {
    id: newId("qhist"),
    driverId: row.driverId,
    employmentPeriodId: periodId,
    purpose: isAnnual ? "annual" : "pre_employment",
    queryType: isAnnual ? annualQueryTypeOf(row) : "full",
    lifecycle: "historical",
    designation,
    status: cells[isAnnual ? QUERIES_COLS.annualStatus : QUERIES_COLS.preEmpStatus] ?? "",
    expiryDate: cells[isAnnual ? QUERIES_COLS.annualExpiry : QUERIES_COLS.preEmpExpiry] ?? "",
    futurePlan: cells[isAnnual ? QUERIES_COLS.annualPlan : QUERIES_COLS.preEmpPlan] ?? "",
    notes: cells[QUERIES_COLS.notes] ?? "",
    consent: isAnnual
      ? annualQueryTypeOf(row) === "full"
        ? "full_electronic"
        : annualQueryTypeOf(row) === "limited"
          ? "limited_general"
          : "unknown"
      : "not_claimed",
    slot: null,
    createdAt: at,
    lastUpdatedAt: at,
    needsReview: isAnnual && annualQueryTypeOf(row) == null,
    reviewReason: "Archived from current slot — original cells preserved in history",
  };
}

export function editClearinghouseQueryCell(row: Row, cells: string[], col: number): Row {
  const { annualStatus, annualExpiry, preEmpStatus, preEmpExpiry, preEmpPlan } = QUERIES_COLS;
  const previous = cellsOf(row);
  if (previous[col] === cells[col]) return row;
  const automatic = row.queryEntryMode === "automatic";
  const preStatus = peekStatus(cells[preEmpStatus]);
  if (
    automatic && col === preEmpExpiry && isQueryCalendarDate(cells[preEmpExpiry]) &&
    (!preStatus || preStatus === "Missing")
  ) {
    cells[preEmpStatus] = "Valid";
  }

  const markedOld = col === preEmpExpiry && cells[preEmpExpiry]?.trim().toLowerCase() === "old";
  const validAnnualSaved =
    automatic &&
    (col === annualExpiry || col === annualStatus) &&
    peekStatus(cells[annualStatus]) === "Valid" &&
    isQueryCalendarDate(cells[annualExpiry]) &&
    preStatus === "Valid";
  if (!(markedOld || validAnnualSaved) || !isQueryCalendarDate(previous[preEmpExpiry])) {
    return { ...row, cells };
  }

  const at = Date.now();
  const { periodId, periods } = ensureActivePeriodId(row, at);
  const history = healClearinghouseQueries(row.clearinghouseQueries);
  const currentPre = history.find((q) => q.lifecycle === "current" && q.slot === "pre_employment");
  const archive = snapshotSlotToHistory(row, "pre_employment", periodId, at);
  cells[preEmpExpiry] = "Old";
  cells[preEmpPlan] = "";
  return {
    ...row,
    cells,
    employmentPeriods: periods,
    clearinghouseQueries: [
      ...history.filter((q) => q !== currentPre),
      {
        ...currentPre,
        ...archive,
        id: currentPre?.id ?? archive.id,
        createdAt: currentPre?.createdAt ?? archive.createdAt,
        ...(currentPre?.needsReview !== undefined ? { needsReview: currentPre.needsReview } : {}),
        ...(currentPre?.reviewReason ? { reviewReason: currentPre.reviewReason } : {}),
      },
    ],
  };
}

export type ReturningDriverOpts = {
  /** Optional ended date for prior period — never invent if omitted. */
  priorPeriodEndedAt?: string;
  /** Optional label for new period. */
  newPeriodLabel?: string;
};

/**
 * Returning driver: same Driver ID; new employment period; new Pre-Employment Full =
 * Current/Active Primary; previous Annual retained as historical (and may remain
 * conceptually Secondary for prior period). Never deletes/merges profiles.
 *
 * Current Annual/Pre-Emp cell values are snapshotted into clearinghouseQueries history
 * first; then current Pre-Emp resets to Missing (required new query) and Annual to
 * "New driver" placeholder — no invented calendar dates or Future Plans.
 */
export function applyReturningDriverPeriod(
  data: AppData,
  rowId: string,
  opts: ReturningDriverOpts = {},
  at = Date.now(),
): AppData {
  const sec = data.sections.queries;
  if (!sec || !Array.isArray(sec.rows)) return data;

  let touched = false;
  const rows = sec.rows.map((r) => {
    if (r.id !== rowId) return r;
    touched = true;
    const cells = [...cellsOf(r)];
    const periods = healEmploymentPeriods(r.employmentPeriods);
    const { periodId: oldPeriodId, periods: withOld, created } = ensureActivePeriodId(
      { ...r, employmentPeriods: periods },
      at,
    );
    let nextPeriods = withOld.map((p) =>
      p.id === oldPeriodId
        ? {
            ...p,
            active: false,
            ...(opts.priorPeriodEndedAt && asIsoDate(opts.priorPeriodEndedAt)
              ? { endedAt: asIsoDate(opts.priorPeriodEndedAt) }
              : {}),
          }
        : p,
    );
    if (created && !periods.length) {
      // ensureActivePeriodId already appended
    }
    const newPeriodId = newId("period");
    nextPeriods = [
      ...nextPeriods,
      {
        id: newPeriodId,
        driverId: r.driverId,
        active: true,
        label: opts.newPeriodLabel || "Return employment",
      },
    ];

    const hist = healClearinghouseQueries(r.clearinghouseQueries);
    const snapAnn = snapshotSlotToHistory(r, "annual", oldPeriodId, at, "secondary");
    const snapPre = snapshotSlotToHistory(r, "pre_employment", oldPeriodId, at, "secondary");
    // Mark any prior current-slot metadata as historical too (keep ids).
    const archivedMeta = hist.map((q) =>
      q.lifecycle === "current"
        ? { ...q, lifecycle: "historical" as const, lastUpdatedAt: at, slot: null as null }
        : q,
    );

    // Reset current cells for new period — preserve Notes & Temporary Note & Active.
    cells[QUERIES_COLS.annualStatus] = "Missing";
    cells[QUERIES_COLS.annualExpiry] = "New driver";
    cells[QUERIES_COLS.annualPlan] = ""; // new period — do not invent plan; history keeps old plan
    cells[QUERIES_COLS.preEmpStatus] = "Missing";
    cells[QUERIES_COLS.preEmpExpiry] = "";
    cells[QUERIES_COLS.preEmpPlan] = "";

    const newPre: ClearinghouseQueryRecord = {
      id: newId("q"),
      driverId: r.driverId,
      employmentPeriodId: newPeriodId,
      purpose: "pre_employment",
      queryType: "full",
      lifecycle: "current",
      designation: "primary",
      status: "Missing",
      expiryDate: "",
      futurePlan: "",
      consent: "not_claimed",
      slot: "pre_employment",
      createdAt: at,
      lastUpdatedAt: at,
      needsReview: false,
      reviewReason: "New Pre-Employment Full for return period — consent not claimed from this app",
    };

    return {
      ...r,
      cells,
      annualQueryType: null,
      employmentPeriods: nextPeriods,
      clearinghouseQueries: [...archivedMeta, snapAnn, snapPre, newPre],
    };
  });

  if (!touched) return data;
  return { ...data, sections: { ...data.sections, queries: { ...sec, rows } } };
}

/** Snapshot current cells into history without changing cells (preserve-all path). */
export function applyArchiveCurrentQueries(
  data: AppData,
  rowId: string,
  at = Date.now(),
): AppData {
  const sec = data.sections.queries;
  if (!sec || !Array.isArray(sec.rows)) return data;
  let touched = false;
  const rows = sec.rows.map((r) => {
    if (r.id !== rowId) return r;
    touched = true;
    const { periodId, periods, created } = ensureActivePeriodId(r, at);
    const hist = healClearinghouseQueries(r.clearinghouseQueries);
    const snapAnn = snapshotSlotToHistory(r, "annual", periodId, at, "secondary");
    const snapPre = snapshotSlotToHistory(r, "pre_employment", periodId, at, "primary");
    return {
      ...r,
      cells: r.cells,
      employmentPeriods: created ? periods : healEmploymentPeriods(r.employmentPeriods),
      clearinghouseQueries: [...hist, snapAnn, snapPre],
    };
  });
  if (!touched) return data;
  return { ...data, sections: { ...data.sections, queries: { ...sec, rows } } };
}

export function matchesClearinghouseQueryFilter(
  row: Row | null | undefined,
  filter: ClearinghouseQueryFilter,
  opts?: { soonDays?: number; todayMs?: number },
): boolean {
  if (!row || filter === "all") return true;
  const history = queryHistoryOf(row);
  const cells = cellsOf(row);
  const soonDays = opts?.soonDays ?? 14;

  switch (filter) {
    case "pre_employment":
      return history.some((q) => q.purpose === "pre_employment" && q.lifecycle === "current");
    case "annual_limited":
      return annualQueryTypeOf(row) === "limited" ||
        history.some((q) => q.purpose === "annual" && q.queryType === "limited" && q.lifecycle === "current");
    case "annual_full":
      return annualQueryTypeOf(row) === "full" ||
        history.some((q) => q.purpose === "annual" && q.queryType === "full" && q.lifecycle === "current");
    case "current":
      return history.some((q) => q.lifecycle === "current");
    case "historical":
      return history.some((q) => q.lifecycle === "historical");
    case "multiple_active":
      return rowHasMultipleActive(row);
    case "missing_required":
      return rowMissingRequiredQuery(row);
    case "annual_due_soon": {
      const auth = authoritativeAnnualExpiry(row);
      if (!auth) return false;
      const d = Date.parse(auth.expiry);
      if (!Number.isFinite(d)) return false;
      const today = opts?.todayMs ?? Date.now();
      const left = Math.floor((d - today) / 86_400_000);
      return left >= 0 && left <= soonDays;
    }
    case "needs_review":
      return rowNeedsReview(row) ||
        (annualQueryTypeOf(row) == null &&
          !isQueryDatePlaceholder(cells[QUERIES_COLS.annualExpiry] ?? "") &&
          Boolean((cells[QUERIES_COLS.annualExpiry] ?? "").trim()));
    default:
      return true;
  }
}

/** Presentation chip for primary Pre-Employment Full / secondary Annual. */
export function primarySecondarySummary(row: Row | null | undefined): string {
  if (!row) return "";
  const path = activeClearinghousePath(row);
  const active = currentActiveQueries(row);
  const pre = active.find((q) => q.purpose === "pre_employment");
  const ann = active.find((q) => q.purpose === "annual");
  const parts: string[] = [];
  if (pre) {
    const role = path === "pre_employment" ? "PRIMARY" : "SECONDARY";
    parts.push(`${role} PRE-EMPLOYMENT FULL`);
  }
  if (ann) {
    const t = ann.queryType ? typeLabel(ann.queryType).toUpperCase() : "TYPE UNSET";
    const role = path === "annual" ? "PRIMARY" : "SECONDARY";
    parts.push(`${role} ANNUAL ${t}`);
  }
  return parts.join(" + ");
}

/** Compact one-line active-path label for dense UI (no PRIMARY… chrome). */
export function activePathLabel(row: Row | null | undefined): string {
  if (!row) return "";
  const path = activeClearinghousePath(row);
  if (path === "annual") {
    const t = annualQueryTypeOf(row);
    return t ? `Annual · ${typeLabel(t)}` : "Annual · type unset";
  }
  return "Pre-Employment · Full";
}

export function queriesRowDriverName(row: Row | null | undefined): string {
  const n = (cellsOf(row)[0] ?? "").trim();
  return n || "(unnamed)";
}

/** Count snapshot for test H — record / plan / history lengths. */
export function queriesPreservationSnapshot(row: Row): {
  cellFingerprint: string;
  planAnnual: string;
  planPreEmp: string;
  historyCount: number;
  annualType: QueryType | null;
} {
  const cells = cellsOf(row);
  return {
    cellFingerprint: cells.join("\u0001"),
    planAnnual: cells[QUERIES_COLS.annualPlan] ?? "",
    planPreEmp: cells[QUERIES_COLS.preEmpPlan] ?? "",
    historyCount: healClearinghouseQueries(row.clearinghouseQueries).length,
    annualType: annualQueryTypeOf(row),
  };
}

export { PLACEHOLDER_UNAVAILABLE };
