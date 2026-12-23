import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import {
  buildInactiveCells,
  buildSeed,
  CDL_COL,
  cellsOf,
  formatDriverStatus,
  headersOf,
  migrateData,
  parseDriverStatus,
  rowsOf,
  SECTIONS,
  uid,
  type AppData,
  type DriverClass,
  type DriverOffboarding,
  type RosterKind,
  type SectionData,
} from "./sections";
import { licenseStateError, normalizeDriverLicenseNumber, normalizeLicenseState } from "./driver-license-state";
import {
  driverLicenseNumbers,
  driverLicenseStateForEdit,
  reconcileDriverLicenseStates,
  saveDriverLicenseState,
} from "./driver-license-state-sync";
import { applyDriverClass, applyRosterKind } from "./driver-meta";
import { syncOwnerOperatorRecords } from "./owner-operator-records";
import { applyDateOfHire } from "./driver-hr/hire-date";
import {
  applyDmvEnrollment,
  dmvRowDriverName,
  enrollmentPhaseLabelOf,
  type DmvEnrollmentPatch,
} from "./dmv-enrollment";
import {
  applyAnnualQueryType,
  applyArchiveCurrentQueries,
  applyReturningDriverPeriod,
  editClearinghouseQueryCell,
  initializeNewDriverQueries,
  isNewDriverQueryPlaceholder,
  NEW_DRIVER_QUERY_EXPIRY,
  QUERIES_COLS,
  queriesRowDriverName,
  typeLabel,
  type ReturningDriverOpts,
} from "./clearinghouse-queries";
import type { QueryType, Row } from "./sections";
import {
  withPreEmploymentDocuments,
  type PreEmploymentChecklist,
} from "./driver-hr/preemployment-document-status";
import { subscribeDriverHrRefresh } from "./driver-hr/refresh-bus";
import { getDriverDrugTestMode } from "./driver-hr/drug-test-mode";
import { useDrugTestMock } from "./driver-hr/drug-test-mock";
import {
  cloudLoad,
  cloudPreEmploymentDocumentPresence,
  cloudSave,
  cloudStamp,
  hasPortalSession,
  logPortalActivity,
  subscribePortalAuth,
} from "./cloud";
import { isPreviewIsolated } from "./preview-isolated";
import { clearAllFuturePlanExpanded } from "./future-plan-expand";
import {
  FOLLOW_UP_SECTION_ID,
  FOLLOW_UP_HEADERS,
  ensureFollowUpSection,
  followUpToCells,
  type FollowUp,
  type FollowUpStatus,
} from "./follow-ups";
import {
  guardAddDriverIdentity,
  wouldCreateSameIdMultiRow,
} from "./driver-multirow-guards";

const KEY = "shaheen-driver-tracker-v1";
/** Pending unsynced section ids — survives reload so stale cloud cannot wipe newer local edits. */
const DIRTY_KEY = "shaheen-driver-tracker-dirty-v1";
/** Manual record lists stored as tracker_sections rows (same cloud table). */
export const RECORD_SECTION_IDS = ["rec_drivers", "rec_owners", "rec_mechanics"] as const;
/** Re-export for callers / tests. */
export { FOLLOW_UP_SECTION_ID, FOLLOW_UP_HEADERS };
/** Document columns + person Active/Inactive (last). */
export const RECORD_HEADERS = [
  "Name",
  "Document",
  "Status",
  "Expiry Date",
  "Notes",
  "Active Status",
];
/** Index of Active/Inactive on record rows (Owner Operators etc.). */
export const RECORD_ACTIVE_COL = 5;
let state: AppData = buildSeed();
let preEmploymentDocuments: PreEmploymentChecklist = new Map();
let preEmploymentRequest = 0;
let viewSource: AppData | undefined;
let viewPresence: PreEmploymentChecklist | undefined;
let viewSnapshot: AppData = state;
let loaded = false;
const listeners = new Set<() => void>();

export type SyncStatus = "local" | "syncing" | "synced" | "error";
let sync: SyncStatus = "local";
const syncListeners = new Set<() => void>();
function setSync(s: SyncStatus) {
  sync = s;
  syncListeners.forEach((l) => l());
}
export const useSyncStatus = () =>
  useSyncExternalStore(
    (l) => {
      syncListeners.add(l);
      return () => syncListeners.delete(l);
    },
    () => sync,
    () => "local" as SyncStatus,
  );

function emit() {
  listeners.forEach((l) => l());
}

/** Parse one tracker_sections JSON blob; undefined = keep prior local / skip. */
export function parseCloudSectionJson(raw: string): SectionData | undefined {
  try {
    const v = JSON.parse(raw) as unknown;
    if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
    const o = v as Partial<SectionData>;
    if (!Array.isArray(o.headers) || !Array.isArray(o.rows)) return undefined;
    const rows = o.rows
      .map((r) => {
        if (!r || typeof r !== "object" || Array.isArray(r)) return null;
        const row = r as unknown as Record<string, unknown>;
        const id = typeof row.id === "string" ? row.id : "";
        if (!id) return null;
        const driverId = typeof row.driverId === "string" && row.driverId ? row.driverId : id;
        const cells = Array.isArray(row.cells)
          ? row.cells.map((c) => (c == null ? "" : String(c)))
          : [];
        return { ...row, id, driverId, cells } as SectionData["rows"][number];
      })
      .filter((r): r is SectionData["rows"][number] => r != null);
    return {
      headers: o.headers.map((h) => (h == null ? "" : String(h))),
      widths: Array.isArray(o.widths) ? o.widths.map((w) => Number(w) || 0) : [],
      hidden: Array.isArray(o.hidden) ? o.hidden.map((h) => !!h) : [],
      rows,
      ...(Array.isArray(o.dismissed)
        ? { dismissed: o.dismissed.filter((x): x is string => typeof x === "string") }
        : {}),
    };
  } catch {
    return undefined;
  }
}

function emptyRecordSection(): SectionData {
  return {
    headers: [...RECORD_HEADERS],
    widths: RECORD_HEADERS.map((_, i) => (i === RECORD_ACTIVE_COL ? 150 : 200)),
    hidden: RECORD_HEADERS.map(() => false),
    rows: [],
  };
}

/** Pad/migrate record tabs so Active Status column exists on every row. */
function normalizeRecordSection(sec: SectionData): SectionData {
  let headers = [...headersOf(sec)];
  let widths = Array.isArray(sec.widths) ? [...sec.widths] : [];
  let hidden = Array.isArray(sec.hidden) ? [...sec.hidden] : [];
  const srcRows = Array.isArray(sec.rows) ? sec.rows : [];
  let rows = srcRows.map((r) => ({
    ...r,
    cells: [...cellsOf(r)],
  }));
  let touched = !Array.isArray(sec.rows) || srcRows.some((r) => !Array.isArray(r.cells));

  const hasActive = headers.some((h) => /^active\s*status$/i.test(h.trim()));
  if (!hasActive) {
    headers = [...headers, "Active Status"];
    widths = [...widths, 150];
    hidden = [...hidden, false];
    touched = true;
  }
  // Prefer canonical header order when lengths match expected shape.
  if (headers.length === RECORD_HEADERS.length) {
    for (let i = 0; i < RECORD_HEADERS.length; i++) {
      if (headers[i] !== RECORD_HEADERS[i]) {
        headers[i] = RECORD_HEADERS[i];
        touched = true;
      }
    }
  }
  const len = headers.length;
  while (widths.length < len) widths.push(200);
  while (hidden.length < len) hidden.push(false);
  rows = rows.map((r) => {
    const cells = [...r.cells];
    while (cells.length < len) {
      cells.push(cells.length === RECORD_ACTIVE_COL || cells.length === len - 1 ? "Active" : "");
      touched = true;
    }
    const activeIdx = headers.findIndex((h) => /^active\s*status$/i.test(h.trim()));
    if (activeIdx >= 0 && !cells[activeIdx]?.trim()) {
      cells[activeIdx] = "Active";
      touched = true;
    }
    return cells === r.cells ? r : { ...r, cells };
  });
  if (
    !touched &&
    widths.length === (sec.widths?.length ?? 0) &&
    hidden.length === (sec.hidden?.length ?? 0)
  )
    return sec;
  return { ...sec, headers, widths: widths.slice(0, len), hidden: hidden.slice(0, len), rows };
}

/** Ensure record tabs exist locally so first cloud upload includes them. */
function ensureRecordSections(data: AppData): AppData {
  const sections = { ...data.sections };
  let touched = false;
  for (const id of RECORD_SECTION_IDS) {
    if (!sections[id]) {
      sections[id] = emptyRecordSection();
      touched = true;
    } else {
      const next = normalizeRecordSection(sections[id]);
      if (next !== sections[id]) {
        sections[id] = next;
        touched = true;
      }
    }
  }
  const withRecords = touched ? { ...data, sections } : data;
  return ensureFollowUpSection(withRecords);
}

/**
 * After migrate: keep Records → Owner Operators membership aligned with compliance
 * Owner Op class. Safe add-only (no file move/delete). Marks rec_owners dirty when healed.
 */
function migrateAndAlignOwnerRecords(data: AppData): { data: AppData; changed: string[] } {
  const m = migrateData(ensureRecordSections(data));
  const oo = syncOwnerOperatorRecords(m.data);
  return {
    data: oo.data,
    changed: [...new Set([...m.changed, ...oo.changed])],
  };
}

function markAllSectionsDirty() {
  const sections =
    state.sections && typeof state.sections === "object" && !Array.isArray(state.sections)
      ? state.sections
      : {};
  Object.keys(sections).forEach((id) => markDirty(id));
}

/** localStorage is a short cache only — Supabase tracker_sections is source of truth once signed in. */
function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    if (!localWarned) {
      localWarned = true;
      toast.error("This computer's browser storage is full", {
        id: "local-full",
        description:
          "Your changes are still being sent to the cloud. Download a Backup to be safe.",
        duration: 10000,
      });
    }
  }
}
let localWarned = false;

function saveFailReason(e: unknown) {
  const m = (e instanceof Error ? e.message : String(e ?? "")).toLowerCase();
  if (typeof navigator !== "undefined" && !navigator.onLine)
    return "You are offline — check your internet connection.";
  if (/quota|storage|disk|full|space|limit|413|too large/.test(m))
    return "Cloud storage is full or the change is too large.";
  if (/passcode|unauthor|401|403/.test(m))
    return "The portal was locked — please lock and unlock again with your password.";
  if (/timeout|fetch|network|failed to/.test(m))
    return "The cloud did not answer (connection problem).";
  return "The cloud could not save right now.";
}
export function retrySync() {
  void flush();
}

// ---------- cloud sync ----------
const dirty = new Set<string>();
/** Snapshot of unsynced section ids (Compliance DR offline hint / tests). */
export function getDirtySectionIdsForTests(): string[] {
  return [...dirty];
}

function persistDirty() {
  try {
    if (typeof localStorage === "undefined") return;
    if (!dirty.size) localStorage.removeItem(DIRTY_KEY);
    else localStorage.setItem(DIRTY_KEY, JSON.stringify([...dirty]));
  } catch {
    /* cache-only; never block saves */
  }
}

function loadPendingDirty(): Set<string> {
  try {
    if (typeof localStorage === "undefined") return new Set();
    const raw = localStorage.getItem(DIRTY_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((x): x is string => typeof x === "string" && !!x));
  } catch {
    return new Set();
  }
}

function markDirty(id: string) {
  dirty.add(id);
  persistDirty();
}

let flushTimer: ReturnType<typeof setTimeout> | null = null;
let flushing = false;
let lastStamp = "";
let cloudReady = false;
let failCount = 0;
let pulling = false;

function scheduleFlush() {
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = setTimeout(flush, 500);
}
async function flush() {
  flushTimer = null;
  if (!cloudReady || flushing || !dirty.size) return;
  flushing = true;
  let ids: string[] = [];
  let authenticated = false;
  try {
    authenticated = await hasPortalSession();
    if (!authenticated) return;
    if (!dirty.size) return;
    ids = [...dirty];
    dirty.clear();
    persistDirty();
    setSync("syncing");
    const sections = Object.fromEntries(ids.map((id) => [id, JSON.stringify(state.sections[id])]));
    const r = await cloudSave({ data: { sections } });
    if (r.stamp > lastStamp) lastStamp = r.stamp;
    setSync("synced");
    try {
      const { logLocalActivity } = await import("./portal-local");
      const meta = {
        actorName: "Driver Compliance",
        action:
          ids.length === 1 ? `Saved compliance section` : `Saved ${ids.length} compliance sections`,
        sectionId: ids.length === 1 ? ids[0]! : "sections",
      };
      logLocalActivity(meta);
      // Cloud trigger also logs tracker upserts; this covers client-side audit when available.
      void logPortalActivity(meta).catch(() => undefined);
    } catch {
      /* activity logging must never block saves */
    }
    if (failCount) {
      failCount = 0;
      toast.dismiss("cloud-save-fail");
      toast.success("All changes are saved to the cloud again");
    }
  } catch (e) {
    ids.forEach((id) => markDirty(id));
    setSync("error");
    failCount++;
    if (failCount === 1 || failCount % 10 === 0)
      toast.error("Your changes were NOT saved to the cloud", {
        id: "cloud-save-fail",
        description:
          saveFailReason(e) + " They are kept on this computer and will retry automatically.",
        duration: Infinity,
        action: { label: "Try again", onClick: () => retrySync() },
      });
  } finally {
    flushing = false;
    if (dirty.size && authenticated) {
      if (flushTimer) clearTimeout(flushTimer);
      flushTimer = setTimeout(flush, failCount ? Math.min(30000, 3000 * failCount) : 500);
    }
  }
}

async function pullCloud(force = false) {
  if (pulling) return;
  pulling = true;
  try {
    if (!(await hasPortalSession())) return;
    if (!force) {
      const { stamp } = await cloudStamp();
      if (!stamp || stamp <= lastStamp) return;
    }
    if (cloudReady && (dirty.size || flushing)) return;
    const r = await cloudLoad();
    if (cloudReady && (dirty.size || flushing)) return;
    const remoteSections =
      r.sections && typeof r.sections === "object" && !Array.isArray(r.sections) ? r.sections : {};
    const ids = Object.keys(remoteSections);
    if (!ids.length) {
      // Cloud empty → seed/local cache is first durable copy (incl. record tabs), then upload.
      state = ensureRecordSections(state);
      cloudReady = true;
      persist();
      emit();
      markAllSectionsDirty();
      await flush();
      return;
    }
    // Pending local edits (survived reload via DIRTY_KEY) must not be overwritten by stale cloud.
    const pendingLocal = !cloudReady ? loadPendingDirty() : new Set<string>();
    for (const id of pendingLocal) markDirty(id);

    // Remote is source of truth for clean sections; keep local for pending dirty ones.
    // One corrupt section must not fail the whole pull (outer catch → "error" sync forever).
    const sections = { ...state.sections };
    for (const id of ids) {
      if (pendingLocal.has(id) && state.sections[id]) continue;
      const parsed = parseCloudSectionJson(remoteSections[id]);
      if (parsed !== undefined) sections[id] = parsed;
      else console.warn(`[cloud] skipped corrupt tracker section "${id}"`);
    }
    if (!cloudReady && !pendingLocal.size) dirty.clear();
    persistDirty();
    const m = migrateAndAlignOwnerRecords({ ...state, sections });
    const licenses = reconcileDriverLicenseStates(m.data);
    state = licenses.data;
    [...m.changed, ...licenses.changed].forEach((id) => markDirty(id));
    // Upload record shells / follow-ups (or other local-only sections) missing from remote.
    for (const id of RECORD_SECTION_IDS) {
      if (!remoteSections[id]) markDirty(id);
    }
    if (!remoteSections[FOLLOW_UP_SECTION_ID]) markDirty(FOLLOW_UP_SECTION_ID);
    if (dirty.size) scheduleFlush();
    lastStamp = r.stamp;
    cloudReady = true;
    persist();
    emit();
    setSync("synced");
  } catch {
    setSync("error");
  } finally {
    pulling = false;
  }
}

function setPreEmploymentDocuments(next: PreEmploymentChecklist) {
  if (next.size === preEmploymentDocuments.size && [...next].every(([driverId, docs]) => {
    const prior = preEmploymentDocuments.get(driverId);
    return prior?.chainOfCustody === docs.chainOfCustody && prior.drugTest === docs.drugTest;
  })) return;
  preEmploymentDocuments = next;
  emit();
}

async function refreshPreEmploymentDocuments() {
  if (getDriverDrugTestMode() !== "secure") return;
  const request = ++preEmploymentRequest;
  try {
    const signedIn = await hasPortalSession();
    const next = signedIn ? await cloudPreEmploymentDocumentPresence() : new Map();
    if (request === preEmploymentRequest) setPreEmploymentDocuments(next);
  } catch {
    // No current evidence on a failed load. Keep manual Other Docs values and retry on refresh.
    if (request === preEmploymentRequest) setPreEmploymentDocuments(new Map());
  }
}

let pollStarted = false;
export function startCloudSync() {
  if (typeof window === "undefined" || pollStarted) return;
  // Isolated visual preview: stay on seed/localStorage; never subscribe or pull/push.
  if (isPreviewIsolated()) {
    pollStarted = true;
    cloudReady = false;
    setSync("local");
    return;
  }
  pollStarted = true;
  subscribePortalAuth((signedIn) => {
    if (signedIn) {
      window.setTimeout(() => {
        void pullCloud(true);
        void refreshPreEmploymentDocuments();
      }, 0);
    } else {
      ++preEmploymentRequest;
      setPreEmploymentDocuments(new Map());
      cloudReady = false;
      setSync("local");
    }
  });
  void pullCloud(true);
  void refreshPreEmploymentDocuments();
  subscribeDriverHrRefresh(() => void refreshPreEmploymentDocuments());
  setInterval(() => {
    if (document.visibilityState === "visible") void refreshPreEmploymentDocuments();
  }, 15_000);
  setInterval(() => {
    if (document.visibilityState === "visible") void pullCloud();
  }, 4000);
  window.addEventListener("focus", () => {
    void pullCloud();
    void refreshPreEmploymentDocuments();
  });
}

export function loadFromStorage() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as unknown;
      if (
        parsed &&
        typeof parsed === "object" &&
        !Array.isArray(parsed) &&
        (parsed as AppData).sections &&
        typeof (parsed as AppData).sections === "object" &&
        !Array.isArray((parsed as AppData).sections)
      ) {
        const m = migrateAndAlignOwnerRecords(parsed as AppData);
        // Reconcile for display. Only the authenticated cloud pull can queue legacy state repairs.
        state = reconcileDriverLicenseStates(m.data).data;
        m.changed.forEach((id) => markDirty(id));
      }
    }
  } catch {
    /* ignore corrupt storage */
  }
  const withRecords = ensureRecordSections(state);
  if (withRecords !== state) {
    state = withRecords;
    markAllSectionsDirty();
    persist();
  } else {
    // Heal OO Records membership even when record shells already exist.
    const oo = syncOwnerOperatorRecords(state);
    if (oo.changed.length) {
      state = oo.data;
      oo.changed.forEach((id) => markDirty(id));
      persist();
    }
  }
  emit();
  // Pull/push to Supabase — localStorage remains a cache only.
  startCloudSync();
}

/** Current app data snapshot (for tests and non-React callers). */
export function getData() {
  return state;
}

function getViewSnapshot(): AppData {
  if (viewSource !== state || viewPresence !== preEmploymentDocuments) {
    viewSource = state;
    viewPresence = preEmploymentDocuments;
    viewSnapshot = withPreEmploymentDocuments(state, preEmploymentDocuments);
  }
  return viewSnapshot;
}

export function useData() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getViewSnapshot,
    () => state,
  );
}
export const useLoaded = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => loaded,
    () => false,
  );

function update(fn: (d: AppData) => AppData) {
  const prev = state;
  state = fn(state);
  const nextSections =
    state.sections && typeof state.sections === "object" && !Array.isArray(state.sections)
      ? state.sections
      : {};
  const prevSections =
    prev.sections && typeof prev.sections === "object" && !Array.isArray(prev.sections)
      ? prev.sections
      : {};
  for (const id of Object.keys(nextSections))
    if (nextSections[id] !== prevSections[id]) markDirty(id);
  persist();
  emit();
  scheduleFlush();
}

const ACTIVE_IDX: Record<string, number> = {};
SECTIONS.forEach((s) => {
  const i = s.types.indexOf("active");
  if (i >= 0) ACTIVE_IDX[s.id] = i;
});

type DriverInactivationRequest = {
  sectionId: string;
  rowId: string;
  col: number;
  driverId: string;
  name: string;
};

type DriverInactivationChecklist = {
  accident: "" | "yes" | "no";
  query: "" | "submitted" | "follow-up" | "not-required";
  loadStopRemoved: boolean;
  dmvRemoved: boolean;
  reason?: string;
};

let pendingInactivation: DriverInactivationRequest | null = null;
const inactivationListeners = new Set<() => void>();

function setInactivationRequest(request: DriverInactivationRequest | null) {
  pendingInactivation = request;
  inactivationListeners.forEach((listener) => listener());
}

export function useDriverInactivationRequest() {
  return useSyncExternalStore(
    (listener) => {
      inactivationListeners.add(listener);
      return () => inactivationListeners.delete(listener);
    },
    () => pendingInactivation,
    () => null,
  );
}

export function cancelDriverInactivation() {
  setInactivationRequest(null);
}

export function canConfirmDriverInactivation(checklist: DriverInactivationChecklist): boolean {
  return (
    checklist.loadStopRemoved &&
    checklist.dmvRemoved &&
    (checklist.accident === "no" || (checklist.accident === "yes" && checklist.query !== ""))
  );
}

export function confirmDriverInactivation(
  request: DriverInactivationRequest,
  checklist: DriverInactivationChecklist,
): boolean {
  if (pendingInactivation !== request || !canConfirmDriverInactivation(checklist)) return false;
  const row = rowsOf(state.sections[request.sectionId]).find((r) => r.id === request.rowId);
  if (row?.driverId !== request.driverId) {
    cancelDriverInactivation();
    return false;
  }
  const reason = checklist.reason?.trim().slice(0, 250);
  writeCell(request.sectionId, request.rowId, request.col, "Inactive", {
    at: Date.now(),
    ...(reason ? { reason } : {}),
    accident: checklist.accident === "yes",
    dmvRemoved: checklist.dmvRemoved,
    loadStopRemoved: checklist.loadStopRemoved,
  });
  cancelDriverInactivation();
  return true;
}

/** Returns false when the proposed status change is waiting for the inactivation checklist. */
export function setCell(sectionId: string, rowId: string, col: number, value: string): boolean {
  if (ACTIVE_IDX[sectionId] === col && parseDriverStatus(value) === "inactive") {
    const row = rowsOf(state.sections[sectionId]).find((r) => r.id === rowId);
    if (row && parseDriverStatus(cellsOf(row)[col]) !== "inactive") {
      setInactivationRequest({
        sectionId, rowId, col, driverId: row.driverId, name: cellsOf(row)[0] || "this driver",
      });
      return false;
    }
  }
  writeCell(sectionId, rowId, col, value);
  return true;
}

function writeCell(sectionId: string, rowId: string, col: number, value: string, offboarding?: DriverOffboarding) {
  update((d) => {
    const sec = d.sections[sectionId];
    if (!sec || !Array.isArray(sec.rows)) return d;
    const row = sec.rows.find((r) => r.id === rowId);
    if (!row) return d;
    const type = SECTIONS.find((s) => s.id === sectionId)?.types[col];
    if (type === "state") {
      const next = normalizeLicenseState(value);
      const error = licenseStateError(next, next === "CA" ? driverLicenseNumbers(d, row.driverId) : []);
      if (error) {
        toast.error(error);
        return d;
      }
      return saveDriverLicenseState(d, row.driverId, next);
    }
    const changesLicense = CDL_COL[sectionId] === col;
    if (changesLicense && driverLicenseStateForEdit(d, row.driverId) === "CA") {
      const license = normalizeDriverLicenseNumber(value);
      const error = licenseStateError("CA", license ? [license] : []);
      if (error) {
        toast.error(error);
        return d;
      }
    }
    const sections = { ...d.sections };
    if (type === "active") {
      const status = parseDriverStatus(value);
      const label = formatDriverStatus(status);
      // keep Active / Leave / Inactive in sync for this driver across every section
      for (const [sid, idx] of Object.entries(ACTIVE_IDX)) {
        const cur = sections[sid];
        if (!cur || !Array.isArray(cur.rows)) continue;
        // Inactive roster Status column stays Active/Inactive only
        const cellLabel =
          sid === "inactive" ? (status === "inactive" ? "Inactive" : "Active") : label;
        sections[sid] = {
          ...cur,
          rows: cur.rows.map((r) => {
            if (r.driverId !== row.driverId) return r;
            const cells = cellsOf(r);
            return {
              ...r,
              status,
              ...(sid === "inactive" && offboarding ? { offboarding } : {}),
              cells: cells.map((c, i) => (i === idx ? cellLabel : c)),
            };
          }),
        };
      }
      // Inactive Drivers tab must list anyone marked Inactive (create row if missing)
      const ina = sections.inactive;
      const inaIdx = ACTIVE_IDX.inactive;
      if (ina && Array.isArray(ina.rows) && inaIdx != null) {
        const has = ina.rows.some((r) => r.driverId === row.driverId);
        if (status === "inactive" && !has) {
          const draft = { ...d, sections };
          sections.inactive = {
            ...ina,
            rows: [
              ...ina.rows,
              {
                id: "inactive_" + uid(),
                driverId: row.driverId,
                status: "inactive",
                cells: buildInactiveCells(draft, row.driverId, "Inactive"),
                ...(offboarding ? { offboarding } : {}),
                addedAt: Date.now(),
              },
            ],
          };
        }
      }
      return reconcileDriverLicenseStates({ ...d, sections }, row.driverId).data;
    }
    sections[sectionId] = {
      ...sec,
      rows: sec.rows.map((r) => {
        if (r.id !== rowId) return r;
        const cells = cellsOf(r);
        const next =
          cells.length > col
            ? cells.slice()
            : [...cells, ...Array(col - cells.length + 1).fill("")];
        next[col] = value == null ? "" : typeof value === "string" ? value : String(value);
        if (sectionId === "queries") return editClearinghouseQueryCell(r, next, col);
        return { ...r, cells: next };
      }),
    };
    const next = { ...d, sections };
    return changesLicense ? reconcileDriverLicenseStates(next, row.driverId).data : next;
  });
}

export function patchSection(sectionId: string, patch: Partial<AppData["sections"][string]>) {
  update((d) => {
    const prev = d.sections[sectionId];
    if (!prev) return d;
    return {
      ...d,
      sections: { ...d.sections, [sectionId]: { ...prev, ...patch } },
    };
  });
}

export function setRowHeight(sectionId: string, rowId: string, h: number) {
  update((d) => {
    const sec = d.sections[sectionId];
    if (!sec || !Array.isArray(sec.rows)) return d;
    return {
      ...d,
      sections: {
        ...d.sections,
        [sectionId]: {
          ...sec,
          rows: sec.rows.map((r) => (r.id === rowId ? { ...r, height: h } : r)),
        },
      },
    };
  });
}

export function deleteDriver(driverId: string) {
  update((d) => {
    const sections = { ...d.sections };
    for (const k of Object.keys(sections)) {
      const prev = sections[k];
      // Skip corrupt/missing rows — same class of crash as addDriver on unknown sections.
      if (!prev || !Array.isArray(prev.rows)) continue;
      sections[k] = {
        ...prev,
        rows: prev.rows.filter((r) => r.driverId !== driverId),
      };
    }
    return { ...d, sections };
  });
}

/** values: sectionId -> cells array (same length as the section's columns) */
export type AddDriverResult =
  | { ok: true; driverId: string }
  | { ok: false; error: string };

/**
 * Create a new driver across wizard sections.
 * Store-level identity gate (SHRP-161): refuses when name/CDL matches an existing
 * driver unless `acknowledgeIdentityDuplicate` is true. Never merges or deletes.
 */
export function addDriver(
  values: Record<string, string[]>,
  opts?: {
    acknowledgeIdentityDuplicate?: boolean;
    name?: string;
    cdl?: string;
    licenseState?: string;
    californiaConfirmed?: boolean;
    queryEntryMode?: Row["queryEntryMode"];
  },
): AddDriverResult {
  const valuesMap = values && typeof values === "object" && !Array.isArray(values) ? values : {};
  const nameFromInfo = Array.isArray(valuesMap.info) ? String(valuesMap.info[0] ?? "").trim() : "";
  const cdlFromSsccdl = Array.isArray(valuesMap.ssccdl)
    ? String(valuesMap.ssccdl[1] ?? "").trim()
    : "";
  const cdlFromDmv = Array.isArray(valuesMap.dmv) ? String(valuesMap.dmv[1] ?? "").trim() : "";
  const identity = {
    name: (opts?.name ?? nameFromInfo).trim(),
    cdl: (opts?.cdl ?? (cdlFromSsccdl || cdlFromDmv)).trim(),
  };
  const gate = guardAddDriverIdentity(
    state,
    identity,
    opts?.acknowledgeIdentityDuplicate
      ? { acknowledgeIdentityDuplicate: true }
      : undefined,
  );
  if (!gate.ok) {
    return { ok: false, error: gate.message };
  }

  const providedStates = SECTIONS.flatMap(({ id, types }) => {
    const col = types.indexOf("state");
    const value = col === -1 ? "" : valuesMap[id]?.[col]?.trim();
    return value ? [normalizeLicenseState(value)] : [];
  });
  const licenseState = normalizeLicenseState(opts?.licenseState ?? providedStates[0] ?? "");
  if (providedStates.some((code) => code !== licenseState)) {
    return { ok: false, error: "The issuing state must agree in every driver section." };
  }
  const licenseNumbers = [identity.cdl, cdlFromDmv, cdlFromSsccdl].filter(Boolean);
  const error = licenseStateError(licenseState, licenseNumbers);
  if (error) return { ok: false, error };
  if (licenseState === "CA" && !opts?.californiaConfirmed) {
    return { ok: false, error: "Confirm that California is printed on the driver’s license." };
  }

  const driverId = "d_" + uid();
  const addedAt = Date.now();
  update((d) => {
    const sections = { ...d.sections };
    for (const [sid, cells] of Object.entries(valuesMap)) {
      const prev = sections[sid];
      // Skip unknown section ids — spreading undefined.rows previously crashed Add Driver.
      if (!prev || !Array.isArray(prev.rows)) continue;
      // Defense: never append a second compliance row for this brand-new id (shouldn't exist).
      if (wouldCreateSameIdMultiRow({ ...d, sections }, sid, driverId)) continue;
      const queryEntryMode = sid === "queries" ? opts?.queryEntryMode : undefined;
      sections[sid] = {
        ...prev,
        rows: [
          ...prev.rows,
          {
            id: sid + "_" + uid(),
            driverId,
            cells: queryEntryMode === "automatic" ? initializeNewDriverQueries(cells) : cells,
            ...(queryEntryMode ? { queryEntryMode } : {}),
            addedAt,
            // New via wizard → exclusive onboarding list until "Move to Active Drivers".
            rosterKind: "new" as RosterKind,
            wageDetailsRequired: true as const,
            driverClass: "company" as DriverClass,
          },
        ],
      };
    }
    return saveDriverLicenseState({ ...d, sections }, driverId, licenseState);
  });
  return { ok: true, driverId };
}

/**
 * Set Company ↔ Owner Operator classification (mirrored by driverId).
 * Keeps all section rows and history — never delete/recreate. Confirm in UI before calling.
 * Owner Operator also ensures a Records → Owner Operators membership card (safe add-only).
 * Demoting to Company does not remove Records files.
 */
export function setDriverClass(driverId: string, next: DriverClass) {
  update((d) => {
    let nextData = applyDriverClass(d, driverId, next);
    if (next === "owner_operator") {
      nextData = syncOwnerOperatorRecords(nextData).data;
    }
    return nextData;
  });
}

/**
 * Set onboarding roster kind. "roster" = Move to Active Drivers; "new" reverses back to New list.
 * Confirm in UI before calling. Does not change employment Active/Leave/Inactive.
 */
export function setDriverRosterKind(driverId: string, next: RosterKind) {
  update((d) => applyRosterKind(d, driverId, next));
}

/**
 * Set optional Date of Hire (ISO YYYY-MM-DD or ""). Mirrored by driverId.
 * Independent save — does not invent values or touch rates / drug tests / compliance docs.
 */
export function setDriverDateOfHire(driverId: string, next: string) {
  update((d) => applyDateOfHire(d, driverId, next));
}

/**
 * DMV DEL / Enrolled independent pill toggles for one DMV row.
 * Persists on tracker_sections dmv jsonb via normal dirty flush.
 * Does not mutate Future Plan text or status dropdown. Never auto-enrolls from DEL.
 */
export function setDmvEnrollment(rowId: string, patch: DmvEnrollmentPatch) {
  const before = rowsOf(state.sections.dmv).find((r) => r.id === rowId);
  const prevPlan = before ? [...(Array.isArray(before.cells) ? before.cells : [])] : null;
  update((d) => applyDmvEnrollment(d, rowId, patch));
  const after = rowsOf(state.sections.dmv).find((r) => r.id === rowId);
  // Guard: Future Plan cell text must be byte-identical after enrollment patches.
  if (prevPlan && after && Array.isArray(after.cells)) {
    const planCol = 7;
    if ((prevPlan[planCol] ?? "") !== (after.cells[planCol] ?? "")) {
      console.error("setDmvEnrollment must not mutate Future Plan text");
    }
  }
  if (after) {
    const name = dmvRowDriverName(after);
    const label = enrollmentPhaseLabelOf(after);
    try {
      void import("./portal-local").then(({ logLocalActivity }) => {
        logLocalActivity({
          actorName: "Driver Compliance",
          action: `DMV enrollment → ${label} on ${name}`,
          sectionId: "dmv",
        });
      });
    } catch {
      /* never block saves */
    }
  }
}

export function setQueryEntryMode(rowId: string, queryEntryMode: NonNullable<Row["queryEntryMode"]>) {
  update((d) => {
    const queries = d.sections.queries;
    const row = rowsOf(queries).find((r) => r.id === rowId);
    if (!queries || !row || row.queryEntryMode === queryEntryMode) return d;
    const cells = cellsOf(row);
    const status = cells[QUERIES_COLS.annualStatus]?.trim().toLowerCase();
    const expiry = cells[QUERIES_COLS.annualExpiry]?.trim();
    if (
      queryEntryMode === "automatic" && row.rosterKind === "new" &&
      (!status || status === "missing" || status === "valid") &&
      (!expiry || isNewDriverQueryPlaceholder(expiry))
    ) {
      cells[QUERIES_COLS.annualStatus] = "Valid";
      cells[QUERIES_COLS.annualExpiry] = NEW_DRIVER_QUERY_EXPIRY;
    }
    const rows = queries.rows.map((r) => r === row ? { ...r, cells, queryEntryMode } : r);
    return { ...d, sections: { ...d.sections, queries: { ...queries, rows } } };
  });
}

/**
 * Annual Query Full / Limited toggle (Queries row jsonb).
 * Pass `null` to Reset/clear (Needs Review). Preserves cells / Future Plans.
 * Consent representation only — not FMCSA claim; never runs Clearinghouse queries.
 */
export function setAnnualQueryType(rowId: string, nextType: QueryType | null) {
  const before = rowsOf(state.sections.queries).find((r) => r.id === rowId);
  const prevCells = before ? [...cellsOf(before)] : null;
  update((d) => applyAnnualQueryType(d, rowId, nextType));
  const after = rowsOf(state.sections.queries).find((r) => r.id === rowId);
  if (prevCells && after) {
    const nextCells = cellsOf(after);
    for (let i = 0; i < Math.max(prevCells.length, nextCells.length); i++) {
      if ((prevCells[i] ?? "") !== (nextCells[i] ?? "")) {
        console.error("setAnnualQueryType must not mutate Queries cells");
        break;
      }
    }
  }
  if (after) {
    const name = queriesRowDriverName(after);
    try {
      void import("./portal-local").then(({ logLocalActivity }) => {
        logLocalActivity({
          actorName: "Driver Compliance",
          action: `Clearinghouse Annual type → ${typeLabel(nextType)} on ${name}`,
          sectionId: "queries",
        });
      });
    } catch {
      /* never block saves */
    }
  }
}

/** Batch mark Annual Limited/Full for selected Queries rows (#39). Cells/plans preserved. */
export function setAnnualQueryTypeBatch(rowIds: string[], nextType: QueryType | null) {
  const ids = Array.isArray(rowIds) ? [...new Set(rowIds.filter(Boolean))] : [];
  if (!ids.length) return;
  update((d) => {
    let next = d;
    for (const id of ids) next = applyAnnualQueryType(next, id, nextType);
    return next;
  });
  try {
    void import("./portal-local").then(({ logLocalActivity }) => {
      logLocalActivity({
        actorName: "Driver Compliance",
        action: `Clearinghouse Annual type → ${typeLabel(nextType)} on ${ids.length} selected row${ids.length === 1 ? "" : "s"}`,
        sectionId: "queries",
      });
    });
  } catch {
    /* never block saves */
  }
}

/**
 * Returning driver: archive current queries to history; new Pre-Employment Full primary.
 * Same driverId — never deletes prior Annual documents.
 */
export function startReturningDriverPeriod(rowId: string, opts?: ReturningDriverOpts) {
  const before = rowsOf(state.sections.queries).find((r) => r.id === rowId);
  const prevPlans = before
    ? {
        annual: cellsOf(before)[6] ?? "",
        pre: cellsOf(before)[7] ?? "",
      }
    : null;
  update((d) => applyReturningDriverPeriod(d, rowId, opts ?? {}));
  const after = rowsOf(state.sections.queries).find((r) => r.id === rowId);
  // Prior plans must survive in clearinghouseQueries history (not silently dropped).
  if (prevPlans && after) {
    const hist = after.clearinghouseQueries ?? [];
    const hasAnnPlan =
      !prevPlans.annual || hist.some((q) => (q.futurePlan ?? "") === prevPlans.annual);
    const hasPrePlan =
      !prevPlans.pre || hist.some((q) => (q.futurePlan ?? "") === prevPlans.pre);
    if (!hasAnnPlan || !hasPrePlan) {
      console.error("startReturningDriverPeriod must preserve prior Future Plans in history");
    }
  }
  if (after) {
    const name = queriesRowDriverName(after);
    try {
      void import("./portal-local").then(({ logLocalActivity }) => {
        logLocalActivity({
          actorName: "Driver Compliance",
          action: `Clearinghouse return period — new Pre-Employment primary on ${name}`,
          sectionId: "queries",
        });
      });
    } catch {
      /* never block saves */
    }
  }
}

/** Snapshot current Annual + Pre-Emp into history without clearing live cells. */
export function archiveClearinghouseQueries(rowId: string) {
  update((d) => applyArchiveCurrentQueries(d, rowId));
}

export function resetToSpreadsheet() {
  update(() => buildSeed());
}

/** Backup envelope app id — keeps legacy raw AppData restore working. */
export const BACKUP_APP_ID = "shaheen-driver-tracker";

export type BackupCoverage = {
  plans: boolean;
  notes: boolean;
  docs: boolean;
  followUps: boolean;
  records: boolean;
  /** mock = in-file drug/CCF slice; secure-cloud = Prod RPCs not in JSON; none = empty mock */
  drugTests: "mock" | "secure-cloud" | "none";
};

export type TrackerBackupEnvelope = {
  app: typeof BACKUP_APP_ID;
  version: 2;
  exportedAt: string;
  coverage: BackupCoverage;
  data: AppData;
  /** Present only when mock/isolated drug events exist — never pull secure Prod rows into JSON. */
  drugTests?: unknown[];
};

function backupCoverageForExport(includeMockDrug: boolean): BackupCoverage {
  return {
    plans: true,
    notes: true,
    docs: true,
    followUps: true,
    records: true,
    drugTests: includeMockDrug ? "mock" : getDrugBackupCoverageTag(),
  };
}

function getDrugBackupCoverageTag(): BackupCoverage["drugTests"] {
  return getDriverDrugTestMode() === "secure" ? "secure-cloud" : "none";
}

function readMockDrugEventsForBackup(): unknown[] | undefined {
  if (getDriverDrugTestMode() === "secure") return undefined;
  const events = useDrugTestMock.getState().events;
  return Array.isArray(events) && events.length ? events : undefined;
}

function restoreMockDrugEventsFromBackup(events: unknown) {
  if (getDriverDrugTestMode() === "secure") return;
  if (!Array.isArray(events)) return;
  useDrugTestMock.setState({ events: events as never });
}

function isAppDataShape(v: unknown): v is AppData {
  return (
    !!v &&
    typeof v === "object" &&
    !Array.isArray(v) &&
    !!(v as AppData).sections &&
    typeof (v as AppData).sections === "object" &&
    !Array.isArray((v as AppData).sections)
  );
}

/**
 * Full tracker JSON backup.
 * Always includes Compliance Today plans / temp notes / docs / follow-ups / record tabs.
 * Drug/CCF: included only from in-memory mock (preview/isolated). Secure Prod drug rows stay in cloud RPCs — not copied into downloadable JSON.
 */
export function exportBackup() {
  const drugTests = readMockDrugEventsForBackup();
  const envelope: TrackerBackupEnvelope = {
    app: BACKUP_APP_ID,
    version: 2,
    exportedAt: new Date().toISOString(),
    coverage: backupCoverageForExport(Boolean(drugTests?.length)),
    data: state,
    ...(drugTests?.length ? { drugTests } : {}),
  };
  return JSON.stringify(envelope, null, 2);
}

/** Human-readable coverage line for Backup button title / toast. */
export function backupCoverageSummary(json?: string): string {
  try {
    if (json) {
      const parsed = JSON.parse(json) as TrackerBackupEnvelope | AppData;
      if (
        parsed &&
        typeof parsed === "object" &&
        "coverage" in parsed &&
        (parsed as TrackerBackupEnvelope).coverage
      ) {
        const c = (parsed as TrackerBackupEnvelope).coverage;
        const drug =
          c.drugTests === "mock"
            ? "drug/CCF (mock)"
            : c.drugTests === "secure-cloud"
              ? "drug/CCF (cloud only — not in file)"
              : "drug/CCF (none in file)";
        return `plans · notes · docs · follow-ups · records · ${drug}`;
      }
    }
  } catch {
    /* fall through */
  }
  const tag = getDrugBackupCoverageTag();
  const drug =
    tag === "secure-cloud"
      ? "drug/CCF (cloud only — not in file)"
      : tag === "mock"
        ? "drug/CCF (mock when present)"
        : "drug/CCF (mock when present)";
  return `plans · notes · docs · follow-ups · records · ${drug}`;
}

export function importBackup(json: string) {
  const parsed = JSON.parse(json) as unknown;
  let data: AppData | null = null;
  let drugSlice: unknown = undefined;

  if (
    parsed &&
    typeof parsed === "object" &&
    !Array.isArray(parsed) &&
    (parsed as TrackerBackupEnvelope).app === BACKUP_APP_ID &&
    isAppDataShape((parsed as TrackerBackupEnvelope).data)
  ) {
    data = (parsed as TrackerBackupEnvelope).data;
    drugSlice = (parsed as TrackerBackupEnvelope).drugTests;
  } else if (isAppDataShape(parsed)) {
    data = parsed;
  }

  if (!data) {
    throw new Error("Not a valid backup file");
  }
  update(() => reconcileDriverLicenseStates(migrateAndAlignOwnerRecords(data!).data).data);
  if (drugSlice !== undefined) restoreMockDrugEventsFromBackup(drugSlice);
}

/**
 * Clears My Compliance Today *view* state only — not documents, Future Plans, notes, or cloud data.
 * Removes today's dashboard checklist ticks + Future Plan expand accordion session.
 */
export function clearComplianceTodayViewState(): { clearedChecklistKeys: number } {
  let clearedChecklistKeys = 0;
  try {
    if (typeof localStorage !== "undefined") {
      const keys: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith("shaheen-checklist-")) keys.push(k);
      }
      for (const k of keys) {
        localStorage.removeItem(k);
        clearedChecklistKeys += 1;
      }
      localStorage.removeItem("shaheen-compliance-today-detail");
    }
  } catch {
    /* ignore */
  }
  clearAllFuturePlanExpanded();
  return { clearedChecklistKeys };
}

/**
 * Adds an empty row for an existing driver in a section where they are missing.
 * SHRP-161: refuses when a compliance section already has a row for this driverId
 * (prevents unintentional same-id multi-rows). Returns false when skipped.
 */
export function addRowForDriver(sectionId: string, driverId: string, name: string): boolean {
  let added = false;
  update((d) => {
    const sec = d.sections[sectionId];
    if (!sec) return d;
    const existing = Array.isArray(sec.rows) ? sec.rows : [];
    // Shared guard: compliance single-row sections + any section that already has the id.
    if (wouldCreateSameIdMultiRow(d, sectionId, driverId)) return d;
    if (existing.some((r) => r.driverId === driverId)) return d;
    const cells = headersOf(sec).map((_, i) => (i === 0 ? name : ""));
    added = true;
    const next = {
      ...d,
      sections: {
        ...d.sections,
        [sectionId]: {
          ...sec,
          rows: [
            ...existing,
            { id: sectionId + "_" + uid(), driverId, cells, addedAt: Date.now() },
          ],
        },
      },
    };
    return reconcileDriverLicenseStates(next, driverId).data;
  });
  return added;
}

/** Manual record lists (extra driver documents, owner operators, mechanics) — kept apart from the driver sections. */
export function addRecord(sectionId: string, cells: string[]) {
  update((d) => {
    const secRaw = d.sections[sectionId] ?? emptyRecordSection();
    const sec = {
      ...secRaw,
      rows: Array.isArray(secRaw.rows) ? secRaw.rows : [],
    };
    const padded = [...cellsOf({ cells })];
    while (padded.length < RECORD_HEADERS.length) {
      padded.push(padded.length === RECORD_ACTIVE_COL ? "Active" : "");
    }
    return {
      ...d,
      sections: {
        ...d.sections,
        [sectionId]: {
          ...sec,
          rows: [
            ...sec.rows,
            {
              id: sectionId + "_" + uid(),
              driverId: "r_" + uid(),
              cells: padded,
              addedAt: Date.now(),
            },
          ],
        },
      },
    };
  });
}

/** Set Active/Inactive for every document row belonging to one person in a record section. */
export function setRecordPersonActive(sectionId: string, personName: string, value: string) {
  const key = recordPersonKey(personName);
  if (!key) return;
  const label =
    (value == null ? "" : typeof value === "string" ? value : String(value))
      .trim()
      .toLowerCase() === "inactive"
      ? "Inactive"
      : "Active";
  update((d) => {
    const sec = d.sections[sectionId];
    if (!sec || !Array.isArray(sec.rows)) return d;
    let touched = false;
    const rows = sec.rows.map((r) => {
      const baseCells = cellsOf(r);
      if (recordPersonKey(baseCells[0] ?? "") !== key) return r;
      const cells = [...baseCells];
      while (cells.length <= RECORD_ACTIVE_COL) cells.push("");
      const wasInactive = cells[RECORD_ACTIVE_COL].trim().toLowerCase() === "inactive";
      if (label === "Inactive" && wasInactive) return r;
      if (label === "Active" && cells[RECORD_ACTIVE_COL] === "Active") return r;
      touched = true;
      cells[RECORD_ACTIVE_COL] = label;
      return { ...r, cells };
    });
    if (!touched) return d;
    return { ...d, sections: { ...d.sections, [sectionId]: { ...sec, rows } } };
  });
}

export function recordPersonIsActive(rows: { cells?: unknown }[]) {
  for (const r of rows) {
    const cells = cellsOf(r);
    const v = (cells[RECORD_ACTIVE_COL] ?? "").trim();
    if (v) return v.toLowerCase() !== "inactive";
  }
  return true;
}

// Pad record Active Status on boot so UI/tests see the column without waiting for loadFromStorage.
// Also align Owner Operator Records with any seed/local OO classifications (add-only).
state = syncOwnerOperatorRecords(ensureRecordSections(state)).data;
export function deleteRecord(sectionId: string, rowId: string) {
  update((d) => {
    const sec = d.sections[sectionId];
    if (!sec || !Array.isArray(sec.rows)) return d;
    return {
      ...d,
      sections: {
        ...d.sections,
        [sectionId]: { ...sec, rows: sec.rows.filter((r) => r.id !== rowId) },
      },
    };
  });
}

/** Create a durable follow-up (cloud via tracker_sections — not localStorage SoT). */
export function addFollowUp(input: {
  driverId: string;
  driver: string;
  subject: string;
  dueDate?: string;
  notes?: string;
  source?: FollowUp["source"];
  sectionId?: string;
  docType?: string;
}): string {
  const id = "fu_" + uid();
  update((d) => {
    const base = ensureFollowUpSection(d);
    const sec = base.sections[FOLLOW_UP_SECTION_ID]!;
    const asText = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : String(v));
    const cells = followUpToCells({
      id,
      driverId: input.driverId,
      driver: asText(input.driver),
      subject: asText(input.subject).trim(),
      status: "open",
      dueDate: asText(input.dueDate).trim(),
      notes: asText(input.notes).trim(),
      source: input.source ?? "manual",
      sectionId: input.sectionId ?? "",
      docType: input.docType ?? "",
      linkedRowId: "",
    });
    while (cells.length < FOLLOW_UP_HEADERS.length) cells.push("");
    const existingRows = Array.isArray(sec.rows) ? sec.rows : [];
    return {
      ...base,
      sections: {
        ...base.sections,
        [FOLLOW_UP_SECTION_ID]: {
          ...sec,
          rows: [
            ...existingRows,
            {
              id,
              driverId: input.driverId || "fu_" + uid(),
              cells,
              addedAt: Date.now(),
            },
          ],
        },
      },
    };
  });
  return id;
}

export function updateFollowUp(
  id: string,
  patch: Partial<{
    subject: string;
    status: FollowUpStatus;
    dueDate: string;
    notes: string;
    driver: string;
    docType: string;
  }>,
) {
  update((d) => {
    const base = ensureFollowUpSection(d);
    const sec = base.sections[FOLLOW_UP_SECTION_ID]!;
    const existingRows = Array.isArray(sec.rows) ? sec.rows : [];
    const rows = existingRows.map((r) => {
      if (r.id !== id) return r;
      const cells = [...cellsOf(r)];
      while (cells.length < FOLLOW_UP_HEADERS.length) cells.push("");
      if (patch.driver != null) cells[0] = patch.driver;
      if (patch.subject != null) cells[1] = patch.subject;
      if (patch.status != null) cells[2] = patch.status;
      if (patch.dueDate != null) cells[3] = patch.dueDate;
      if (patch.notes != null) cells[4] = patch.notes;
      if (patch.docType != null) cells[7] = patch.docType;
      return { ...r, cells };
    });
    return { ...base, sections: { ...base.sections, [FOLLOW_UP_SECTION_ID]: { ...sec, rows } } };
  });
}

export function deleteFollowUp(id: string) {
  update((d) => {
    const sec = d.sections[FOLLOW_UP_SECTION_ID];
    if (!sec || !Array.isArray(sec.rows)) return d;
    return {
      ...d,
      sections: {
        ...d.sections,
        [FOLLOW_UP_SECTION_ID]: { ...sec, rows: sec.rows.filter((r) => r.id !== id) },
      },
    };
  });
}

function recordPersonKey(name: unknown) {
  return (name == null ? "" : typeof name === "string" ? name : String(name)).trim().toLowerCase();
}

/** Move every document row for a person from one record section into another (preserves cells/driverId/addedAt; new row ids). */
export function moveRecordPerson(fromId: string, toId: string, personName: string) {
  if (fromId === toId) return;
  const key = recordPersonKey(personName);
  if (!key) return;
  update((d) => {
    const fromRaw = d.sections[fromId] ?? emptyRecordSection();
    const toRaw = d.sections[toId] ?? emptyRecordSection();
    const from = { ...fromRaw, rows: Array.isArray(fromRaw.rows) ? fromRaw.rows : [] };
    const to = { ...toRaw, rows: Array.isArray(toRaw.rows) ? toRaw.rows : [] };
    const moving = from.rows.filter((r) => recordPersonKey(cellsOf(r)[0] ?? "") === key);
    if (!moving.length) return d;
    const stay = from.rows.filter((r) => recordPersonKey(cellsOf(r)[0] ?? "") !== key);
    const added = moving.map((r) => ({
      ...r,
      id: toId + "_" + uid(),
      cells: [...cellsOf(r)],
    }));
    return {
      ...d,
      sections: {
        ...d.sections,
        [fromId]: { ...from, rows: stay },
        [toId]: { ...to, rows: [...to.rows, ...added] },
      },
    };
  });
}

/** Rename every document row for a person within a record section so person-card grouping stays intact. */
export function renameRecordPerson(sectionId: string, oldName: string, newName: string) {
  const next = (
    newName == null ? "" : typeof newName === "string" ? newName : String(newName)
  ).trim();
  if (!next) return;
  const key = recordPersonKey(oldName);
  if (!key || recordPersonKey(next) === key) return;
  update((d) => {
    const sec = d.sections[sectionId];
    if (!sec || !Array.isArray(sec.rows)) return d;
    let touched = false;
    const rows = sec.rows.map((r) => {
      const cells = cellsOf(r);
      if (recordPersonKey(cells[0] ?? "") !== key) return r;
      touched = true;
      return { ...r, cells: cells.map((c, i) => (i === 0 ? next : c)) };
    });
    if (!touched) return d;
    return { ...d, sections: { ...d.sections, [sectionId]: { ...sec, rows } } };
  });
}
