/**
 * Driver Compliance morning triage helpers — UI prefs + local snapshots only.
 * Never invents driver data; never writes compliance records.
 */
import { collectSmartAlerts } from "./alerts";
import { buildDriverDailyCounts, type DriverDailyKey } from "./daily-summary";
import type { AppData } from "./sections";

export type MorningStepId = Extract<
  DriverDailyKey,
  "expired" | "soon" | "applied" | "tempNotes" | "new"
>;

/** Default Start-my-day order (suggestion #1). */
export const DEFAULT_MORNING_STACK: MorningStepId[] = [
  "expired",
  "soon",
  "applied",
  "tempNotes",
  "new",
];

/** Mon–Thu full stack. */
export const WEEKDAY_MORNING_STACK: MorningStepId[] = [...DEFAULT_MORNING_STACK];

/** Fri/weekend: Applied pending + soon (plans due Mon) — skip New unless needed. */
export const WEEKEND_MORNING_STACK: MorningStepId[] = ["applied", "soon", "expired"];

export const MORNING_STEP_META: Record<
  MorningStepId,
  { label: string; hint: string }
> = {
  expired: { label: "Expired", hint: "Open Today · Expired" },
  soon: { label: "Expiring 15–30d", hint: "Open Driver Cards · Expiring soon" },
  applied: { label: "Applied pending", hint: "Filter dashboard Applied alerts" },
  tempNotes: { label: "Temp notes", hint: "Reminders only — never issues" },
  new: { label: "New drivers", hint: "New Drivers scope" },
};

const PREF_KEY = "shaheen-ui-pref-morning-stack";
const SNAP_KEY = "shaheen-alert-keys-snapshot-v1";

const VALID = new Set<string>(DEFAULT_MORNING_STACK);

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
    /* ignore quota */
  }
}

function healStack(raw: unknown): MorningStepId[] {
  if (!Array.isArray(raw)) return [...DEFAULT_MORNING_STACK];
  const out: MorningStepId[] = [];
  const seen = new Set<string>();
  for (const id of raw) {
    if (typeof id !== "string" || !VALID.has(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id as MorningStepId);
  }
  for (const id of DEFAULT_MORNING_STACK) {
    if (!seen.has(id)) out.push(id);
  }
  return out;
}

export type MorningStackPrefs = {
  /** Persisted Start-my-day order — never employment filters. */
  order?: MorningStepId[];
};

export function loadMorningStackPrefs(): MorningStackPrefs {
  const raw = readJson<MorningStackPrefs>(PREF_KEY);
  if (!raw) return { order: [...DEFAULT_MORNING_STACK] };
  return { order: healStack(raw.order) };
}

export function saveMorningStackPrefs(p: MorningStackPrefs) {
  const next: MorningStackPrefs = {
    order: healStack(p.order ?? loadMorningStackPrefs().order),
  };
  writeJson(PREF_KEY, next);
}

/** Local calendar YYYY-MM-DD. */
export function localDayKey(d = new Date()): string {
  const y = d.getFullYear();
  const m = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function isWeekendDay(d = new Date()): boolean {
  const day = d.getDay(); // 0 Sun … 5 Fri 6 Sat
  return day === 0 || day === 5 || day === 6;
}

export function recommendedMorningStack(d = new Date()): MorningStepId[] {
  return isWeekendDay(d) ? [...WEEKEND_MORNING_STACK] : [...WEEKDAY_MORNING_STACK];
}

export type AlertKeySnapshot = {
  day: string;
  keys: string[];
};

/** Stable alert keys for local “since yesterday” compare (no schema). */
export function collectAlertKeys(data: AppData): string[] {
  const alerts = collectSmartAlerts(data);
  const keys = alerts.map((a) => a.key).filter(Boolean);
  return [...new Set(keys)].sort();
}

export function readAlertKeySnapshot(): AlertKeySnapshot | null {
  const raw = readJson<AlertKeySnapshot>(SNAP_KEY);
  if (!raw || typeof raw.day !== "string" || !Array.isArray(raw.keys)) return null;
  const keys = raw.keys.filter((k): k is string => typeof k === "string");
  return { day: raw.day, keys };
}

export function writeAlertKeySnapshot(data: AppData, day = localDayKey()): AlertKeySnapshot {
  const snap: AlertKeySnapshot = { day, keys: collectAlertKeys(data) };
  writeJson(SNAP_KEY, snap);
  return snap;
}

export type SinceYesterdayDiff = {
  priorDay: string | null;
  added: string[];
  removed: string[];
  /** True when we compared against a prior day snapshot (not first-run). */
  compared: boolean;
};

/**
 * Diff today’s alert keys vs last stored snapshot.
 * If snapshot is from an earlier day → compare then refresh to today.
 * If snapshot is already today → return empty added/removed (already refreshed).
 */
export function diffAlertKeysSincePriorDay(data: AppData): SinceYesterdayDiff {
  const today = localDayKey();
  const prior = readAlertKeySnapshot();
  const current = collectAlertKeys(data);
  if (!prior || prior.day >= today) {
    writeAlertKeySnapshot(data, today);
    return { priorDay: prior?.day ?? null, added: [], removed: [], compared: false };
  }
  const priorSet = new Set(prior.keys);
  const curSet = new Set(current);
  const added = current.filter((k) => !priorSet.has(k));
  const removed = prior.keys.filter((k) => !curSet.has(k));
  writeAlertKeySnapshot(data, today);
  return { priorDay: prior.day, added, removed, compared: true };
}

export type MorningStepCount = Record<MorningStepId, number>;

export function morningStepCounts(data: AppData): MorningStepCount {
  const c = buildDriverDailyCounts(data);
  return {
    expired: c.expired,
    soon: c.soon,
    applied: c.applied,
    tempNotes: c.tempNotes,
    new: c.new,
  };
}
