import { supabase } from "@/admin/integrations/supabase/client";
import { isPreviewIsolated } from "@/lib/preview-isolated";
import {
  clearHrPendingUnsynced,
  hasHrLocalOnlySessionFlag,
  hasHrPendingUnsynced,
  markHrPendingUnsynced,
  reconnectTreatAsUnsynced,
  saveNowMessage,
  setHrLocalOnlySessionFlag,
  type SaveNowResult,
} from "./hr-local-pending";
import {
  decideHrSync,
  hrAttendanceEntryCount,
  isHrMeaningful,
  isHrPayloadEmpty,
  isHrSeedLike,
  refuseSeedOrEmptyPush,
  shouldAutoPreferCloud,
} from "./hr-sync-protect";
import {
  hrAttendanceSubstantivelyDiverges,
  hrPayloadsDiverge,
  needsExplicitConflictUx,
  type HrSyncUi,
} from "./hr-sync-status";
import { healHrBlob, useApp, whenAttendanceHydrated } from "./store";
import {
  exportHrFinanceBlob,
  importHrFinanceBlob,
  subscribeHrFinance,
} from "./hr-finance-sync";
import { HR_FINANCE_SYNC_KEY } from "./hr-finance-blob";

export type { SaveNowResult } from "./hr-local-pending";
export { hrSyncStatusLabel } from "./hr-sync-status";

const ATTENDANCE_KEYS = ["depts", "employees", "records", "perf", "tasks", "settings", "team", "logs"] as const;

/**
 * While >0, store/finance mutations from cloud apply must NOT mark unsynced /
 * schedule push / append activity logs. Prevents Prefer-cloud / Use cloud from
 * immediately re-dirtying and reopening sticky Not Synced.
 */
let cloudApplyQuietDepth = 0;
let rebaseLiveBaseline: (() => void) | null = null;
let rebaseLocalOnlyBaseline: (() => void) | null = null;

/** True while cloud sync is applying a remote snapshot (suppress side-effect dirty). */
export function isHrCloudApplyQuiet(): boolean {
  return cloudApplyQuietDepth > 0;
}

function withCloudApplyQuiet(fn: () => void) {
  cloudApplyQuietDepth += 1;
  try {
    fn();
  } finally {
    cloudApplyQuietDepth -= 1;
    // Absorb the applied snapshot as the new baseline so the next real edit is detected.
    rebaseLiveBaseline?.();
    rebaseLocalOnlyBaseline?.();
  }
}

/**
 * Apply cloud/local HR blob with the same heal as persist merge —
 * tasks, employees, settings, records, … so My HR Today / TaskGate cannot throw on corrupt shapes.
 * Also applies durable `hrFinance` (masked banking / payments / OT / expenses / audit).
 */
function applyHrPayload(raw: unknown) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
  const blob = raw as Record<string, unknown>;
  withCloudApplyQuiet(() => {
    const s = useApp.getState();
    useApp.setState(
      healHrBlob(blob, {
        depts: s.depts,
        employees: s.employees,
        records: s.records,
        perf: s.perf,
        tasks: s.tasks,
        settings: s.settings,
        team: s.team,
        logs: s.logs,
      }) as never,
    );
    if (HR_FINANCE_SYNC_KEY in blob) {
      importHrFinanceBlob(blob[HR_FINANCE_SYNC_KEY]);
    }
  });
}
let timer: ReturnType<typeof setTimeout> | null = null;
let pollTimer: ReturnType<typeof setInterval> | null = null;
let unsub: (() => void) | null = null;
let localOnlyUnsub: (() => void) | null = null;
let flushBound = false;
let currentUser: string | null = null;
let lastStamp = "";
let pulling = false;
let pushing = false;
/** When set, auto push/pull overwrite is blocked until resolveHrConflict. */
let conflictCloud: Record<string, unknown> | null = null;
let conflictCloudStamp = "";

const snapshot = () => {
  const s = useApp.getState();
  const attendance = Object.fromEntries(ATTENDANCE_KEYS.map((k) => [k, s[k]]));
  return {
    ...attendance,
    [HR_FINANCE_SYNC_KEY]: exportHrFinanceBlob(),
  };
};

export type HrSync = HrSyncUi;
let status: HrSync = "connecting";
/** Epoch ms of last successful cloud upsert (or quiet Prefer-cloud absorb). */
let lastSuccessfulSaveAt: number | null = null;
const listeners = new Set<() => void>();
const setStatus = (s: HrSync) => {
  status = s;
  listeners.forEach((l) => l());
};
const noteSuccessfulSave = () => {
  lastSuccessfulSaveAt = Date.now();
  listeners.forEach((l) => l());
};
export const getSyncStatus = () => status;
export const getLastSuccessfulSaveAt = () => lastSuccessfulSaveAt;
export const subscribeSync = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export const getConflictCloud = () => conflictCloud;
export const hasOpenHrConflict = () => conflictCloud != null;

function clearConflict() {
  conflictCloud = null;
  conflictCloudStamp = "";
}

async function readCloudRow(userId: string) {
  const { data, error } = await supabase
    .from("app_state")
    .select("data, updated_at")
    .eq("user_id", userId)
    .maybeSingle();
  return { data, error };
}

function readPendingUnsynced(): boolean {
  return reconnectTreatAsUnsynced({
    unsyncedFlag: hasHrPendingUnsynced(),
    localOnlyFlag: hasHrLocalOnlySessionFlag(),
  });
}

async function push(userId: string, attempt = 0): Promise<boolean> {
  if (pushing) return false;
  if (conflictCloud != null) {
    setStatus("conflict");
    return false;
  }
  const local = snapshot();

  // Never auto-upload empty/seed / zero-attendance over a filled cloud copy.
  // Fetch cloud when local looks like seed, empty, or Entered-0 (no punches).
  if (isHrSeedLike(local) || isHrPayloadEmpty(local) || hrAttendanceEntryCount(local) === 0) {
    const { data: cloudRow, error: cloudErr } = await readCloudRow(userId);
    if (cloudErr) {
      setStatus("error");
      console.error("[HR cloud] save guard failed:", cloudErr.message);
      return false;
    }
    const cloudData = cloudRow?.data;
    if (refuseSeedOrEmptyPush(local, cloudData)) {
      console.warn("[HR cloud] refused seed/empty upload (protects app_state + local)");
      // Soft-refresh: Prefer cloud instead of leaving sticky Not Synced.
      if (shouldAutoPreferCloud(local, cloudData) && cloudData && !isHrPayloadEmpty(cloudData)) {
        applyHrPayload(cloudData);
        lastStamp = cloudRow?.updated_at ?? lastStamp;
      }
      clearHrPendingUnsynced();
      setStatus("synced");
      noteSuccessfulSave();
      return false;
    }
  }

  pushing = true;
  setStatus("syncing");
  const stamp = new Date().toISOString();
  try {
    const { error } = await supabase
      .from("app_state")
      .upsert({ user_id: userId, data: snapshot() as never, updated_at: stamp });
    if (!error) {
      clearHrPendingUnsynced();
      lastStamp = stamp;
      setStatus("synced");
      noteSuccessfulSave();
      return true;
    }
    console.error("[HR cloud] save failed:", error.message);
    if (attempt < 5) {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void push(userId, attempt + 1), 2000 * (attempt + 1));
    } else setStatus("error");
    return false;
  } finally {
    pushing = false;
  }
}

/** Pull remote row when this tab has nothing pending. */
async function pull(userId: string, force = false) {
  if (pulling || pushing || !currentUser) return;
  if (conflictCloud != null) {
    setStatus("conflict");
    return;
  }
  if (!force && readPendingUnsynced()) {
    const local = snapshot();
    // Seed/empty "unsynced" must not block applying real cloud (and must not push).
    if (!isHrSeedLike(local) && !isHrPayloadEmpty(local)) {
      if (status !== "syncing" && status !== "error") setStatus("unsynced");
      return;
    }
  }
  pulling = true;
  try {
    const { data, error } = await readCloudRow(userId);
    if (error) {
      setStatus("error");
      console.error("[HR cloud] load failed:", error.message);
      // Failed read must never clear or replace local state.
      return;
    }

    const cloudData = data?.data;
    const local = snapshot();
    const unsynced = readPendingUnsynced();
    // Seed/empty unsynced is ignored for decisions (cleared below when applying cloud).
    const unsyncedReal = unsynced && !isHrSeedLike(local) && !isHrPayloadEmpty(local);
    const decision = decideHrSync(local, cloudData ?? null, { unsynced: unsyncedReal });

    if (decision === "keep_local") {
      // Missing/empty cloud: never setState — preserves hr-attendance-v1.
      // Pending real local stays Not Synced until push succeeds.
      setStatus(unsyncedReal ? "unsynced" : "synced");
      return;
    }
    if (decision === "push_local") {
      await push(userId);
      return;
    }
    if (decision === "apply_cloud") {
      if (!force && data?.updated_at && data.updated_at <= lastStamp) return;
      // Drop false seed unsynced flag so cloud can hydrate this browser.
      if (unsynced && (isHrSeedLike(local) || isHrPayloadEmpty(local))) {
        clearHrPendingUnsynced();
        setHrLocalOnlySessionFlag(false);
      }
      if (readPendingUnsynced()) {
        setStatus("unsynced");
        return;
      }
      // Apply only non-empty meaningful cloud — never wipe localStorage with empties.
      if (isHrPayloadEmpty(cloudData)) {
        setStatus("synced");
        return;
      }
      applyHrPayload(cloudData);
      lastStamp = data?.updated_at ?? lastStamp;
      setStatus("synced");
      return;
    }
  } finally {
    pulling = false;
  }
}

function openConflict(cloudData: unknown, stamp: string) {
  if (!cloudData || typeof cloudData !== "object" || Array.isArray(cloudData)) return;
  conflictCloud = cloudData as Record<string, unknown>;
  conflictCloudStamp = stamp;
  setStatus("conflict");
}

/**
 * While signed in with a local-only session (no Supabase Auth), pause cloud sync.
 * Mark pending **only on real edits** during the pause — never stamp existing
 * roster/attendance as unsynced merely because JWT expired (2–4 day idle trap).
 */
export async function startLocalOnlyGuard() {
  if (isPreviewIsolated()) {
    stopLocalOnlyGuard();
    setStatus("paused");
    return;
  }
  stopLocalOnlyGuard();
  setHrLocalOnlySessionFlag(true);
  setStatus("paused");
  await whenAttendanceHydrated();
  // Baseline after hydrate: Auth death alone must not invent hr-attendance-unsynced.
  let last = JSON.stringify(snapshot());
  rebaseLocalOnlyBaseline = () => {
    last = JSON.stringify(snapshot());
  };
  const onLocalEdit = () => {
    if (isHrCloudApplyQuiet()) {
      last = JSON.stringify(snapshot());
      return;
    }
    const now = JSON.stringify(snapshot());
    if (now === last) return;
    last = now;
    markHrPendingUnsynced();
  };
  const unsubApp = useApp.subscribe(onLocalEdit);
  const unsubFinance = subscribeHrFinance(onLocalEdit);
  localOnlyUnsub = () => {
    unsubApp();
    unsubFinance();
    rebaseLocalOnlyBaseline = null;
  };
}

export function stopLocalOnlyGuard() {
  localOnlyUnsub?.();
  localOnlyUnsub = null;
  rebaseLocalOnlyBaseline = null;
}

function wireLiveSync(userId: string) {
  unsub?.();
  let last = JSON.stringify(snapshot());
  rebaseLiveBaseline = () => {
    last = JSON.stringify(snapshot());
  };
  const onChange = () => {
    if (currentUser !== userId) return;
    if (isHrCloudApplyQuiet()) {
      // Cloud apply / Prefer cloud / Use cloud — absorb without re-dirty.
      last = JSON.stringify(snapshot());
      return;
    }
    const now = JSON.stringify(snapshot());
    if (now === last) return;
    last = now;
    markHrPendingUnsynced();
    if (conflictCloud != null) {
      setStatus("conflict");
      return;
    }
    setStatus("unsynced");
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void push(userId), 400);
  };
  const unsubApp = useApp.subscribe(onChange);
  const unsubFinance = subscribeHrFinance(onChange);
  unsub = () => {
    unsubApp();
    unsubFinance();
    rebaseLiveBaseline = null;
  };
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(() => {
    if (document.visibilityState === "visible" && currentUser === userId) void pull(userId);
  }, 4000);
  if (typeof window !== "undefined" && !flushBound) {
    flushBound = true;
    const flush = () => {
      if (currentUser && hasHrPendingUnsynced() && conflictCloud == null) void push(currentUser);
    };
    window.addEventListener("pagehide", flush);
    window.addEventListener("focus", () => {
      if (currentUser) void pull(currentUser);
    });
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flush();
      else if (currentUser) void pull(currentUser);
    });
  }
}

/**
 * Owner chose how to resolve divergent local vs cloud (no silent overwrite).
 * `keep_local` uploads this browser; `use_cloud` applies the held cloud snapshot.
 */
export async function resolveHrConflict(choice: "keep_local" | "use_cloud"): Promise<SaveNowResult> {
  if (!currentUser || conflictCloud == null) {
    return saveNowMessage("cloud_fail");
  }
  if (choice === "use_cloud") {
    const held = conflictCloud;
    const stamp = conflictCloudStamp;
    clearConflict();
    if (timer) clearTimeout(timer);
    timer = null;
    // Quiet apply + clear pending AFTER so activity-log / wire cannot re-open conflict.
    applyHrPayload(held);
    clearHrPendingUnsynced();
    setHrLocalOnlySessionFlag(false);
    lastStamp = stamp || lastStamp;
    rebaseLiveBaseline?.();
    setStatus("synced");
    return saveNowMessage("cloud_ok");
  }
  clearConflict();
  const pushed = await push(currentUser, 5);
  return pushed ? saveNowMessage("cloud_ok") : saveNowMessage("cloud_fail");
}

/** Load the saved data from the cloud, then save every change. */
export async function startSync(userId: string) {
  if (isPreviewIsolated()) {
    stopSync();
    setStatus("synced");
    return;
  }
  // Capture flags before clearing the local-only guard (reconnect must not wipe real edits).
  const hadLocalOnly = hasHrLocalOnlySessionFlag();
  const hadUnsynced = hasHrPendingUnsynced();
  const pendingBefore = reconnectTreatAsUnsynced({
    unsyncedFlag: hadUnsynced,
    localOnlyFlag: hadLocalOnly,
  });
  stopLocalOnlyGuard();
  setHrLocalOnlySessionFlag(false);
  clearConflict();

  currentUser = userId;
  // Wait for localStorage rehydrate so we don't push seed over a newer cloud copy.
  await whenAttendanceHydrated();
  const local = snapshot();
  // Empty / seed / Entered-0 local must never sticky-trap Not Synced after reconnect.
  const emptyish =
    isHrSeedLike(local) || isHrPayloadEmpty(local) || hrAttendanceEntryCount(local) === 0;
  if (emptyish) {
    clearHrPendingUnsynced();
  } else if (pendingBefore) {
    markHrPendingUnsynced();
  }
  const unsynced = hasHrPendingUnsynced();
  // Soft-refresh: roster-only / zero-attendance local + filled cloud → Prefer cloud
  // (never sticky Not Synced; never upload empty punches over cloud).
  {
    const { data: peek, error: peekErr } = await readCloudRow(userId);
    if (!peekErr && shouldAutoPreferCloud(local, peek?.data)) {
      clearHrPendingUnsynced();
      setHrLocalOnlySessionFlag(false);
      if (peek?.data && !isHrPayloadEmpty(peek.data)) {
        applyHrPayload(peek.data);
        lastStamp = peek.updated_at ?? lastStamp;
      }
      setStatus("synced");
      wireLiveSync(userId);
      return;
    }
  }

  // Pending real local vs meaningful divergent cloud → explicit conflict UX (never silent LWW).
  if (unsynced && !isHrSeedLike(local) && isHrMeaningful(local) && !isHrPayloadEmpty(local)) {
    const { data, error } = await readCloudRow(userId);
    if (error) {
      setStatus("error");
      console.error("[HR cloud] reconnect read failed:", error.message);
      wireLiveSync(userId);
      return;
    }
    const cloudData = data?.data;
    const cloudMeaningful =
      cloudData != null && isHrMeaningful(cloudData) && !isHrPayloadEmpty(cloudData);
    const attendanceDiverge = hrAttendanceSubstantivelyDiverges(local, cloudData);
    const fullDiverge = hrPayloadsDiverge(local, cloudData, ATTENDANCE_KEYS);
    if (
      needsExplicitConflictUx({
        localMeaningful: true,
        cloudMeaningful,
        // Full-payload noise (settings/tasks/perf/heal) is not enough — need real punches.
        diverge: fullDiverge && attendanceDiverge,
        pendingUnsynced: true,
        autoPreferCloud: shouldAutoPreferCloud(local, cloudData),
        attendanceDiverge,
      })
    ) {
      openConflict(cloudData, data?.updated_at ?? "");
      wireLiveSync(userId);
      return;
    }
    // Prefer cloud when local attendance looks empty / thinner — do not push empty over cloud.
    if (shouldAutoPreferCloud(local, cloudData)) {
      clearHrPendingUnsynced();
      if (cloudData && !isHrPayloadEmpty(cloudData)) {
        applyHrPayload(cloudData);
        lastStamp = data?.updated_at ?? lastStamp;
      }
      setStatus("synced");
      wireLiveSync(userId);
      return;
    }
    // Pending but attendance matches cloud (or only non-attendance noise) → push safely,
    // never open sticky Not Synced for heal/settings/log side effects.
    if (!attendanceDiverge) {
      clearHrPendingUnsynced();
      if (cloudMeaningful && cloudData && !isHrPayloadEmpty(cloudData) && !fullDiverge) {
        // Identical after ignore-logs: adopt cloud stamp without rewriting punches.
        lastStamp = data?.updated_at ?? lastStamp;
        setStatus("synced");
        wireLiveSync(userId);
        return;
      }
    }
    await push(userId);
  } else {
    if (unsynced && (isHrSeedLike(local) || isHrPayloadEmpty(local))) {
      clearHrPendingUnsynced();
    }
    await pull(userId, true);
  }
  wireLiveSync(userId);
}

export function stopSync() {
  unsub?.();
  unsub = null;
  rebaseLiveBaseline = null;
  if (timer) clearTimeout(timer);
  timer = null;
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = null;
  currentUser = null;
  lastStamp = "";
  clearConflict();
  setStatus("connecting");
}

/** Save everything to the cloud right now. Never claims cloud success without Auth. */
export async function saveNow(): Promise<SaveNowResult> {
  // Isolated preview: attendance already persists via zustand localStorage — never hit Supabase.
  if (isPreviewIsolated()) {
    setStatus("synced");
    return saveNowMessage("preview");
  }
  if (conflictCloud != null) {
    setStatus("conflict");
    return saveNowMessage("conflict");
  }
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) {
    // Local zustand persist already holds the copy; do not pretend this is a cloud save.
    markHrPendingUnsynced();
    setStatus("paused");
    return saveNowMessage("local_only");
  }
  if (timer) clearTimeout(timer);
  const pushed = await push(u.user.id, 5);
  return pushed ? saveNowMessage("cloud_ok") : saveNowMessage("cloud_fail");
}
