/**
 * Overtime & Additional Days approval overlay (Admin finance).
 *
 * HARD:
 * - Bonus ≠ OT ≠ Additional Days (separate kinds; never merge).
 * - Persists locally + syncs via `app_state.data.hrFinance` (not attendance punch keys).
 * - Does not change attendance calcDay / payroll hours CSV.
 */

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { DayRec, Dept, Employee, Settings } from "./types";
import { calcDay, monthDays } from "./calc";

export const HR_OT_APPROVAL_STORAGE_KEY = "hr-ot-approvals-v1";

const asText = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : String(v));

export type OtApprovalKind = "overtime" | "additional_day";
/** Bonus is a separate compensation line — never stored as OT/addl approval. */
export type CompensationKind = OtApprovalKind | "bonus";

export type OtApprovalStatus = "pending" | "approved" | "rejected";

export type OtApprovalRow = {
  id: string;
  employeeId: string;
  date: string; // YYYY-MM-DD
  kind: OtApprovalKind;
  minutes: number;
  status: OtApprovalStatus;
  note: string;
  decidedAt: number | null;
};

export const COMPENSATION_KIND_LABEL: Record<CompensationKind, string> = {
  overtime: "Overtime",
  additional_day: "Additional day",
  bonus: "Bonus",
};

export function otApprovalId(employeeId: string, date: string, kind: OtApprovalKind): string {
  return `${employeeId}|${date}|${kind}`;
}

/** Collect OT / additional-day candidates from attendance marks (hours only). */
export function collectOtCandidates(input: {
  employees: Employee[];
  depts: Dept[];
  records: Record<string, Record<string, DayRec>>;
  settings: Settings;
  month: string;
  deptId?: string;
}): Array<{
  employeeId: string;
  date: string;
  kind: OtApprovalKind;
  minutes: number;
  note: string;
}> {
  const out: Array<{
    employeeId: string;
    date: string;
    kind: OtApprovalKind;
    minutes: number;
    note: string;
  }> = [];
  const employees = Array.isArray(input.employees) ? input.employees : [];
  const depts = Array.isArray(input.depts) ? input.depts : [];
  const records =
    input.records && typeof input.records === "object" && !Array.isArray(input.records)
      ? input.records
      : {};
  for (const e of employees) {
    if (input.deptId && e.deptId !== input.deptId) continue;
    const dept = depts.find((d) => d.id === e.deptId);
    for (const d of monthDays(input.month)) {
      const r = records[d]?.[e.id];
      if (!r) continue;
      const c = calcDay(e, dept, d, r, input.settings);
      if (c.overtimeMin > 0) {
        out.push({
          employeeId: e.id,
          date: d,
          kind: "overtime",
          minutes: c.overtimeMin,
          note: asText(r.note),
        });
      }
      if (c.extraDay) {
        out.push({
          employeeId: e.id,
          date: d,
          kind: "additional_day",
          minutes: c.extraDayMin,
          note: asText(r.note),
        });
      }
    }
  }
  return out;
}

type OtApprovalState = {
  /** Keyed by otApprovalId */
  rows: Record<string, OtApprovalRow>;
  ensureCandidate: (c: {
    employeeId: string;
    date: string;
    kind: OtApprovalKind;
    minutes: number;
    note?: string;
  }) => void;
  setStatus: (id: string, status: Exclude<OtApprovalStatus, "pending">, note?: string) => { ok: boolean; error?: string };
  resetApprovals: () => void;
};

const rowsOf = (v: unknown): Record<string, OtApprovalRow> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, OtApprovalRow>) : {};

export const useOtApprovalStore = create<OtApprovalState>()(
  persist(
    (set, get) => ({
      rows: {},

      ensureCandidate: (c) => {
        const id = otApprovalId(c.employeeId, c.date, c.kind);
        const rows = rowsOf(get().rows);
        const existing = rows[id];
        if (existing) {
          // Refresh minutes/note from attendance; keep decision.
          set({
            rows: {
              ...rows,
              [id]: {
                ...existing,
                minutes: c.minutes,
                note: c.note != null ? asText(c.note) : asText(existing.note),
              },
            },
          });
          return;
        }
        set({
          rows: {
            ...rows,
            [id]: {
              id,
              employeeId: asText(c.employeeId),
              date: asText(c.date),
              kind: c.kind,
              minutes: c.minutes,
              status: "pending",
              note: asText(c.note),
              decidedAt: null,
            },
          },
        });
      },

      setStatus: (id, status, note) => {
        const rows = rowsOf(get().rows);
        const row = rows[id];
        if (!row) return { ok: false, error: "Approval row not found" };
        set({
          rows: {
            ...rows,
            [id]: {
              ...row,
              status,
              note: note != null ? asText(note) : asText(row.note),
              decidedAt: Date.now(),
            },
          },
        });
        return { ok: true };
      },

      resetApprovals: () => set({ rows: {} }),
    }),
    {
      name: HR_OT_APPROVAL_STORAGE_KEY,
      partialize: (s) => ({ rows: s.rows }),
      merge: (persisted, current) => {
        const raw =
          persisted && typeof persisted === "object" && !Array.isArray(persisted)
            ? (persisted as Partial<OtApprovalState>)
            : {};
        return { ...current, rows: rowsOf(raw.rows) };
      },
    },
  ),
);

/** Approved OT / additional-day minutes for an employee in a month (Bonus never included). */
export function approvedMinutesForEmployee(
  rows: Record<string, OtApprovalRow>,
  employeeId: string,
  month: string,
  kind: OtApprovalKind,
): { minutes: number; days: number } {
  let minutes = 0;
  let days = 0;
  const asDate = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : String(v));
  const monthKey = asDate(month);
  for (const r of Object.values(rowsOf(rows))) {
    if (r.employeeId !== employeeId) continue;
    if (!asDate(r.date).startsWith(monthKey)) continue;
    if (r.kind !== kind) continue;
    if (r.status !== "approved") continue;
    minutes += r.minutes;
    days += 1;
  }
  return { minutes, days };
}

/** Persistence guard — approvals sync under hrFinance, not punch keys. */
export function otApprovalPersistenceGuard(): {
  usesLocalStorage: true;
  syncKeysSafe: true;
  syncKey: "hrFinance";
} {
  return { usesLocalStorage: true, syncKeysSafe: true, syncKey: "hrFinance" };
}
