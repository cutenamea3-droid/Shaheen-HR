/**
 * Monthly Workforce Performance — auto report store (Admin only).
 * Local generation + version history. Dedicated key — not HR_SYNC_KEYS / banking.
 *
 * Edge cron blocker (honest): Admin attendance lives on Lovable Cloud `app_state`.
 * This repo's Supabase Edge/pg_cron cannot read that store without Lovable service
 * credentials + Prod approval. Local auto-gen runs in Admin; server schedule remains Needs Review.
 */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Data } from "./reports";
import {
  buildWorkforcePerformanceModel,
  type WorkforcePerformanceModel,
} from "./workforce-performance-model";
import { buildWorkforcePerformancePdfDoc } from "./workforce-performance-pdf";
import { validateWorkforcePerformanceModel } from "./workforce-performance-validate";

export type WorkforceReportStatus = "provisional" | "ready" | "needs_review" | "empty";

export type WorkforceMonthOverride = {
  /** Explicit excludes for this month only (ids). */
  excludeIds: string[];
  /** Optional include-only filter; empty = all with records minus excludes. */
  includeIds: string[];
  /** True once HR touched overrides for the month (stops re-applying name defaults). */
  hrTouched?: boolean;
};

export type WorkforceVersionMeta = {
  version: number;
  at: number;
  status: WorkforceReportStatus;
  fingerprint: string;
  summary: string;
  issues: string[];
};

export type WorkforceMonthReport = {
  month: string;
  status: WorkforceReportStatus;
  version: number;
  generatedAt: number | null;
  updatedAt: number | null;
  fingerprint: string;
  pdfBase64: string | null;
  filename: string;
  summary: string;
  issues: string[];
  history: WorkforceVersionMeta[];
  totalsSnapshot?: {
    staff: number;
    workingDays: number;
    goodDays: number;
    avgDays: number;
    poorDays: number;
    staffWithPoorDays: number;
    otHours: string;
    extraHours: string;
  };
};

export const WORKFORCE_REPORT_STORAGE_KEY = "hr-workforce-performance-v1";

/** Per-month default name excludes — never permanent/global. Nov 2026 → Toqeer only. */
export const WORKFORCE_DEFAULT_NAME_EXCLUDES: Record<string, string[]> = {
  "2026-11": ["toqeer"],
};

/** Documented Edge cron blocker for result/UI. */
export const WORKFORCE_EDGE_CRON_BLOCKER =
  "Admin attendance/performance data is stored in Lovable Cloud app_state, not this repo’s Supabase project. Edge/pg_cron cannot generate the PDF server-side without Lovable service-role credentials and explicit Prod approval. Local Admin auto-generation is active; server schedule remains blocked.";

const asText = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : String(v));
const HISTORY_CAP = 12;

function currentMonthKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

/** Stable fingerprint of month slice + inclusion overrides (no invented content). */
export function workforceMonthFingerprint(
  data: Data,
  month: string,
  excludeIds: string[],
  includeIds: string[],
): string {
  const records =
    data.records && typeof data.records === "object" && !Array.isArray(data.records) ? data.records : {};
  const perf =
    data.perf && typeof data.perf === "object" && !Array.isArray(data.perf) ? data.perf : {};
  const monthRec: Record<string, unknown> = {};
  const monthPerf: Record<string, unknown> = {};
  for (const [day, row] of Object.entries(records)) {
    if (day.startsWith(month)) monthRec[day] = row;
  }
  for (const [day, row] of Object.entries(perf)) {
    if (day.startsWith(month)) monthPerf[day] = row;
  }
  const roster = (Array.isArray(data.employees) ? data.employees : []).map((e) => ({
    id: e.id,
    name: e.name,
    deptId: e.deptId,
    deptAssignments: e.deptAssignments,
    afterHours: !!e.afterHours,
    inactive: !!e.inactive,
  }));
  const payload = JSON.stringify({
    attendanceRatingRulesVersion: 1,
    month,
    excludeIds: [...excludeIds].sort(),
    includeIds: [...includeIds].sort(),
    roster,
    monthRec,
    monthPerf,
    settings: data.settings,
    depts: data.depts,
  });
  // FNV-1a 32-bit
  let h = 0x811c9dc5;
  for (let i = 0; i < payload.length; i++) {
    h ^= payload.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `wf_${(h >>> 0).toString(16)}_${payload.length}`;
}

export function resolveMonthExcludeIds(
  data: Data,
  month: string,
  override: WorkforceMonthOverride | undefined,
): string[] {
  const employees = Array.isArray(data.employees) ? data.employees : [];
  if (override?.hrTouched) {
    return [...(override.excludeIds ?? [])];
  }
  const defaults = WORKFORCE_DEFAULT_NAME_EXCLUDES[month] ?? [];
  const fromNames = employees
    .filter((e) => defaults.some((n) => asText(e.name).toLowerCase().includes(n.toLowerCase())))
    .map((e) => e.id);
  const merged = new Set([...(override?.excludeIds ?? []), ...fromNames]);
  return [...merged];
}

export function resolveEffectiveExcludeIds(
  data: Data,
  month: string,
  override: WorkforceMonthOverride | undefined,
): string[] {
  const baseExclude = resolveMonthExcludeIds(data, month, override);
  const includeIds = override?.includeIds ?? [];
  if (!includeIds.length) return baseExclude;
  // Include-only mode: exclude everyone with records not in includeIds
  const model = buildWorkforcePerformanceModel(data, month, {});
  const allIds = [
    ...model.included.map((e) => e.id),
    ...model.excluded.map((e) => e.id),
  ];
  // Rebuild from attendance rows via full roster with records
  const withRecords = new Set(allIds);
  // Prefer scanning employees that appear in month records
  const records =
    data.records && typeof data.records === "object" && !Array.isArray(data.records) ? data.records : {};
  for (const [day, row] of Object.entries(records)) {
    if (!day.startsWith(month) || !row) continue;
    for (const id of Object.keys(row)) withRecords.add(id);
  }
  const include = new Set(includeIds);
  const excluded = [...withRecords].filter((id) => !include.has(id));
  return [...new Set([...baseExclude, ...excluded])];
}

function shortMonthLabel(month: string) {
  const [y, m] = month.split("-").map(Number);
  const label = new Date(y || 2026, (m || 1) - 1, 1).toLocaleDateString("en-US", {
    month: "short",
    year: "numeric",
  });
  return label;
}

export function workforceStatusLabel(month: string, status: WorkforceReportStatus): string {
  const label = shortMonthLabel(month);
  if (status === "ready") return `${label} — Report Ready`;
  if (status === "provisional") return `${label} — Provisional`;
  if (status === "needs_review") return `${label} — Needs Review`;
  return `${label} — No Data`;
}

function summarizeModel(model: WorkforcePerformanceModel): string {
  if (model.empty) return "Empty month";
  const t = model.totals;
  return `${t.staff} emp · ${t.workingDays} days · Good ${t.goodDays} · Avg ${t.avgDays} · Poor ${t.poorDays} · OT ${t.otMin / 60}h`;
}

function decideStatus(
  month: string,
  model: WorkforcePerformanceModel,
  validationOk: boolean,
  now = new Date(),
): WorkforceReportStatus {
  if (model.empty) return "empty";
  if (!validationOk) return "needs_review";
  if (month === currentMonthKey(now)) return "provisional";
  return "ready";
}

type State = {
  reports: Record<string, WorkforceMonthReport>;
  overrides: Record<string, WorkforceMonthOverride>;
  edgeCronBlocked: true;
  edgeCronBlocker: string;
  getOverride: (month: string) => WorkforceMonthOverride;
  setExcludeIds: (month: string, excludeIds: string[]) => void;
  setIncludeIds: (month: string, includeIds: string[]) => void;
  /** Regenerate if fingerprint changed; no-op spam guard. */
  regenerate: (
    data: Data,
    month: string,
    opts?: { company?: string; logo?: string | null; force?: boolean; generatedAt?: Date },
  ) => { changed: boolean; report: WorkforceMonthReport; model: WorkforcePerformanceModel };
  getReport: (month: string) => WorkforceMonthReport | null;
};

function emptyOverride(): WorkforceMonthOverride {
  return { excludeIds: [], includeIds: [], hrTouched: false };
}

function emptyReport(month: string): WorkforceMonthReport {
  return {
    month,
    status: "empty",
    version: 0,
    generatedAt: null,
    updatedAt: null,
    fingerprint: "",
    pdfBase64: null,
    filename: `Shaheen-Workforce-Performance-${month}.pdf`,
    summary: "",
    issues: [],
    history: [],
  };
}

export const useWorkforcePerformance = create<State>()(
  persist(
    (set, get) => ({
      reports: {},
      overrides: {},
      edgeCronBlocked: true,
      edgeCronBlocker: WORKFORCE_EDGE_CRON_BLOCKER,
      getOverride: (month) => {
        const o = get().overrides[asText(month)];
        return o ? { ...emptyOverride(), ...o } : emptyOverride();
      },
      setExcludeIds: (month, excludeIds) => {
        const key = asText(month);
        set((s) => ({
          overrides: {
            ...s.overrides,
            [key]: {
              ...(s.overrides[key] ?? emptyOverride()),
              excludeIds: [...excludeIds],
              hrTouched: true,
            },
          },
        }));
      },
      setIncludeIds: (month, includeIds) => {
        const key = asText(month);
        set((s) => ({
          overrides: {
            ...s.overrides,
            [key]: {
              ...(s.overrides[key] ?? emptyOverride()),
              includeIds: [...includeIds],
              hrTouched: true,
            },
          },
        }));
      },
      getReport: (month) => get().reports[asText(month)] ?? null,
      regenerate: (data, month, opts) => {
        const key = asText(month).trim();
        const override = get().getOverride(key);
        const excludeIds = resolveEffectiveExcludeIds(data, key, override);
        const fingerprint = workforceMonthFingerprint(data, key, excludeIds, override.includeIds ?? []);
        const prev = get().reports[key] ?? emptyReport(key);
        if (!opts?.force && prev.fingerprint === fingerprint && prev.pdfBase64) {
          return {
            changed: false,
            report: prev,
            model: buildWorkforcePerformanceModel(data, key, { excludeEmployeeIds: excludeIds }),
          };
        }

        const generatedAt = opts?.generatedAt ?? new Date();
        const company =
          opts?.company ||
          (data.settings && typeof data.settings === "object" ? asText(data.settings.company) : "") ||
          "Shaheen Transport LLC";
        const { doc, model } = buildWorkforcePerformancePdfDoc(data, {
          company,
          month: key,
          excludeEmployeeIds: excludeIds,
          logo: opts?.logo ?? null,
          generatedAt,
          reportStatus: "provisional",
        });
        const validation = validateWorkforcePerformanceModel(model);
        const status = decideStatus(key, model, validation.ok, generatedAt);
        // Re-stamp status into a fresh build so footer reflects final status
        const stamped = buildWorkforcePerformancePdfDoc(data, {
          company,
          month: key,
          excludeEmployeeIds: excludeIds,
          logo: opts?.logo ?? null,
          generatedAt,
          reportStatus: status === "empty" ? "needs_review" : status,
        });
        const bytes = new Uint8Array(stamped.doc.output("arraybuffer"));
        const version = (prev.version || 0) + 1;
        const issues = validation.issues.map((i) => i.message);
        const summary = summarizeModel(stamped.model);
        const historyEntry: WorkforceVersionMeta | null =
          prev.version > 0
            ? {
                version: prev.version,
                at: prev.updatedAt ?? prev.generatedAt ?? Date.now(),
                status: prev.status,
                fingerprint: prev.fingerprint,
                summary: prev.summary,
                issues: prev.issues,
              }
            : null;
        const history = historyEntry
          ? [historyEntry, ...(Array.isArray(prev.history) ? prev.history : [])].slice(0, HISTORY_CAP)
          : Array.isArray(prev.history)
            ? prev.history
            : [];

        const t = stamped.model.totals;
        const report: WorkforceMonthReport = {
          month: key,
          status,
          version,
          generatedAt: prev.generatedAt ?? generatedAt.getTime(),
          updatedAt: generatedAt.getTime(),
          fingerprint,
          pdfBase64: model.empty ? null : bytesToBase64(bytes),
          filename: `Shaheen-Workforce-Performance-${key}.pdf`,
          summary,
          issues,
          history,
        };
        if (!model.empty) {
          report.totalsSnapshot = {
            staff: t.staff,
            workingDays: t.workingDays,
            goodDays: t.goodDays,
            avgDays: t.avgDays,
            poorDays: t.poorDays,
            staffWithPoorDays: t.staffWithPoorDays,
            otHours: (t.otMin / 60).toFixed(2).replace(/\.00$/, ""),
            extraHours: (t.extraMin / 60).toFixed(2),
          };
        }
        void doc;
        set((s) => ({ reports: { ...s.reports, [key]: report } }));
        return { changed: true, report, model: stamped.model };
      },
    }),
    { name: WORKFORCE_REPORT_STORAGE_KEY },
  ),
);
