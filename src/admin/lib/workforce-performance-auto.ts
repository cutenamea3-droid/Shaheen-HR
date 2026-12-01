/**
 * Debounced auto-regeneration when attendance / OT / performance changes.
 * Replaces current report when fingerprint changes; no duplicate versions.
 */
import { useApp } from "./store";
import { useWorkforcePerformance } from "./workforce-performance-store";
import { loadLogoDataUrl } from "./monthly-pdf";
import type { Data } from "./reports";

let timer: ReturnType<typeof setTimeout> | null = null;
let started = false;
let logoPromise: Promise<string | null> | null = null;

function snapshotData(): Data {
  const s = useApp.getState();
  return {
    depts: Array.isArray(s.depts) ? s.depts : [],
    employees: Array.isArray(s.employees) ? s.employees : [],
    records: s.records && typeof s.records === "object" && !Array.isArray(s.records) ? s.records : {},
    perf: s.perf && typeof s.perf === "object" && !Array.isArray(s.perf) ? s.perf : {},
    settings: s.settings,
  };
}

function monthsTouched(data: Data): string[] {
  const months = new Set<string>();
  for (const day of Object.keys(data.records)) {
    if (/^\d{4}-\d{2}/.test(day)) months.add(day.slice(0, 7));
  }
  for (const day of Object.keys(data.perf)) {
    if (/^\d{4}-\d{2}/.test(day)) months.add(day.slice(0, 7));
  }
  // Always refresh current calendar month (provisional)
  const now = new Date();
  months.add(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`);
  return [...months];
}

async function runRegen() {
  const data = snapshotData();
  const company = data.settings?.company || "Shaheen Transport LLC";
  if (!logoPromise) logoPromise = loadLogoDataUrl().catch(() => null);
  const logo = await logoPromise;
  const store = useWorkforcePerformance.getState();
  for (const month of monthsTouched(data)) {
    try {
      store.regenerate(data, month, { company, logo });
    } catch {
      /* keep Admin stable — report stays Needs Review / prior version */
    }
  }
}

export function scheduleWorkforcePerformanceRegen(delayMs = 1200) {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void runRegen();
  }, delayMs);
}

/** Start once from Admin shell — idempotent. */
export function startWorkforcePerformanceAuto() {
  if (started) return;
  started = true;
  scheduleWorkforcePerformanceRegen(400);
  useApp.subscribe((state, prev) => {
    if (state.records === prev.records && state.perf === prev.perf && state.employees === prev.employees) {
      return;
    }
    scheduleWorkforcePerformanceRegen();
  });
  useWorkforcePerformance.subscribe((state, prev) => {
    if (state.overrides === prev.overrides) return;
    scheduleWorkforcePerformanceRegen(300);
  });
}

/** Test helper */
export function resetWorkforcePerformanceAutoForTests() {
  started = false;
  if (timer) clearTimeout(timer);
  timer = null;
}
