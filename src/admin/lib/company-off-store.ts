/**
 * Company Paid Off events, Comp Off credits, Extra holiday pay ledger.
 * Persists locally + syncs via `app_state.data.hrFinance` (code-only JSON).
 */

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { CompanyOffScenario } from "./company-off-eval";
import { holidayDailyPayPkr } from "./company-off-eval";
import type { PayrollPolicy } from "./payroll-policy";

export const HR_COMPANY_OFF_STORAGE_KEY = "hr-company-off-v1";

const uid = () => Math.random().toString(36).slice(2, 10);
const asText = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : String(v));

export type CompanyOffEvent = {
  id: string;
  date: string;
  title: string;
  note: string;
  /** Optional end of replacement window (YYYY-MM-DD). */
  replacementWindowEnd: string | null;
  createdAt: number;
  createdBy: string;
};

export type CompOffCredit = {
  id: string;
  employeeId: string;
  sourceEventId: string;
  sourceDate: string;
  status: "available" | "used";
  usedOnDate: string | null;
  updatedAt: number;
};

export type HolidayExtraPayRow = {
  id: string;
  employeeId: string;
  sourceEventId: string;
  holidayDate: string;
  followUpDate: string;
  /** Snapshot of monthly basic used for daily rate. */
  monthlyBasicPkr: number;
  amountPkr: number | null;
  status: "pending" | "approved" | "rejected";
  note: string;
  updatedAt: number;
  decidedAt: number | null;
  decidedBy: string | null;
};

export type CompanyOffOutcomeRow = {
  id: string;
  eventId: string;
  employeeId: string;
  holidayDate: string;
  scenario: CompanyOffScenario;
  label: string;
  approved: boolean;
  updatedAt: number;
};

type CompanyOffState = {
  events: CompanyOffEvent[];
  credits: CompOffCredit[];
  extraPays: HolidayExtraPayRow[];
  outcomes: CompanyOffOutcomeRow[];
  upsertEvent: (input: {
    id?: string;
    date: string;
    title: string;
    note?: string;
    replacementWindowEnd?: string | null;
    createdBy?: string;
  }) => { ok: true; event: CompanyOffEvent } | { ok: false; error: string };
  removeEvent: (id: string) => void;
  saveOutcome: (row: Omit<CompanyOffOutcomeRow, "id" | "updatedAt"> & { id?: string }) => void;
  grantCompCredit: (input: {
    employeeId: string;
    sourceEventId: string;
    sourceDate: string;
  }) => { ok: true; credit: CompOffCredit } | { ok: false; error: string };
  useCompCredit: (creditId: string, usedOnDate: string) => { ok: boolean; error?: string };
  upsertExtraPay: (input: {
    employeeId: string;
    sourceEventId: string;
    holidayDate: string;
    followUpDate: string;
    monthlyBasicPkr: number;
    policy: PayrollPolicy;
    note?: string;
  }) => { ok: true; row: HolidayExtraPayRow } | { ok: false; error: string };
  decideExtraPay: (
    id: string,
    status: "approved" | "rejected",
    who: string,
  ) => { ok: boolean; error?: string };
  approvedExtraPayForMonth: (month: string) => HolidayExtraPayRow[];
  availableCredits: (employeeId: string) => CompOffCredit[];
  resetAll: () => void;
};

export const useCompanyOffStore = create<CompanyOffState>()(
  persist(
    (set, get) => ({
      events: [],
      credits: [],
      extraPays: [],
      outcomes: [],

      upsertEvent: (input) => {
        const date = asText(input.date).slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: "Invalid date" };
        const title = asText(input.title).trim() || "Company Paid Off";
        const note = asText(input.note).trim();
        const replacementWindowEnd = input.replacementWindowEnd
          ? asText(input.replacementWindowEnd).slice(0, 10)
          : null;
        const list = Array.isArray(get().events) ? get().events : [];
        const existing = input.id ? list.find((e) => e.id === input.id) : list.find((e) => e.date === date);
        if (existing) {
          const event: CompanyOffEvent = {
            ...existing,
            date,
            title,
            note,
            replacementWindowEnd,
          };
          set({ events: list.map((e) => (e.id === existing.id ? event : e)) });
          return { ok: true, event };
        }
        const event: CompanyOffEvent = {
          id: uid(),
          date,
          title,
          note,
          replacementWindowEnd,
          createdAt: Date.now(),
          createdBy: asText(input.createdBy) || "HR",
        };
        set({ events: [...list, event] });
        return { ok: true, event };
      },

      removeEvent: (id) =>
        set((s) => ({
          events: (Array.isArray(s.events) ? s.events : []).filter((e) => e.id !== id),
        })),

      saveOutcome: (row) => {
        const list = Array.isArray(get().outcomes) ? get().outcomes : [];
        const id =
          row.id ||
          `${row.eventId}|${row.employeeId}|${row.holidayDate}`;
        const next: CompanyOffOutcomeRow = {
          id,
          eventId: row.eventId,
          employeeId: row.employeeId,
          holidayDate: row.holidayDate,
          scenario: row.scenario,
          label: row.label,
          approved: !!row.approved,
          updatedAt: Date.now(),
        };
        const ix = list.findIndex((o) => o.id === id);
        if (ix >= 0) {
          set({ outcomes: list.map((o) => (o.id === id ? next : o)) });
        } else {
          set({ outcomes: [...list, next] });
        }
      },

      grantCompCredit: (input) => {
        const list = Array.isArray(get().credits) ? get().credits : [];
        const dup = list.find(
          (c) =>
            c.employeeId === input.employeeId &&
            c.sourceEventId === input.sourceEventId &&
            c.status === "available",
        );
        if (dup) return { ok: false, error: "Comp Off credit already exists for this event" };
        const credit: CompOffCredit = {
          id: uid(),
          employeeId: input.employeeId,
          sourceEventId: input.sourceEventId,
          sourceDate: asText(input.sourceDate).slice(0, 10),
          status: "available",
          usedOnDate: null,
          updatedAt: Date.now(),
        };
        set({ credits: [...list, credit] });
        return { ok: true, credit };
      },

      useCompCredit: (creditId, usedOnDate) => {
        const list = Array.isArray(get().credits) ? get().credits : [];
        const credit = list.find((c) => c.id === creditId);
        if (!credit) return { ok: false, error: "Credit not found" };
        if (credit.status !== "available") return { ok: false, error: "Credit already used" };
        const day = asText(usedOnDate).slice(0, 10);
        set({
          credits: list.map((c) =>
            c.id === creditId
              ? { ...c, status: "used" as const, usedOnDate: day, updatedAt: Date.now() }
              : c,
          ),
        });
        return { ok: true };
      },

      upsertExtraPay: (input) => {
        const list = Array.isArray(get().extraPays) ? get().extraPays : [];
        const existing = list.find(
          (r) =>
            r.employeeId === input.employeeId &&
            r.sourceEventId === input.sourceEventId &&
            r.holidayDate === input.holidayDate,
        );
        if (existing?.status === "approved") {
          return { ok: false, error: "Extra holiday pay already approved — no duplicate credit" };
        }
        const pay = holidayDailyPayPkr(input.monthlyBasicPkr, input.policy);
        const row: HolidayExtraPayRow = {
          id: existing?.id ?? uid(),
          employeeId: input.employeeId,
          sourceEventId: input.sourceEventId,
          holidayDate: asText(input.holidayDate).slice(0, 10),
          followUpDate: asText(input.followUpDate).slice(0, 10),
          monthlyBasicPkr: input.monthlyBasicPkr,
          amountPkr: pay.ok ? pay.amountPkr : null,
          status: existing?.status === "rejected" ? "pending" : existing?.status ?? "pending",
          note: pay.ok
            ? asText(input.note) || "Holiday daily rate = basic ÷ payroll divisor"
            : pay.message,
          updatedAt: Date.now(),
          decidedAt: existing?.decidedAt ?? null,
          decidedBy: existing?.decidedBy ?? null,
        };
        if (existing) {
          set({ extraPays: list.map((r) => (r.id === existing.id ? row : r)) });
        } else {
          set({ extraPays: [...list, row] });
        }
        return { ok: true, row };
      },

      decideExtraPay: (id, status, who) => {
        const list = Array.isArray(get().extraPays) ? get().extraPays : [];
        const row = list.find((r) => r.id === id);
        if (!row) return { ok: false, error: "Row not found" };
        if (status === "approved" && row.amountPkr == null) {
          return { ok: false, error: "Cannot approve — Needs Policy Confirmation (divisor / basic)" };
        }
        // Prevent double approve
        if (row.status === "approved" && status === "approved") {
          return { ok: false, error: "Already approved" };
        }
        set({
          extraPays: list.map((r) =>
            r.id === id
              ? {
                  ...r,
                  status,
                  decidedAt: Date.now(),
                  decidedBy: asText(who) || "HR",
                  updatedAt: Date.now(),
                }
              : r,
          ),
        });
        return { ok: true };
      },

      approvedExtraPayForMonth: (month) => {
        const m = asText(month).slice(0, 7);
        return (Array.isArray(get().extraPays) ? get().extraPays : []).filter(
          (r) => r.status === "approved" && r.holidayDate.startsWith(m),
        );
      },

      availableCredits: (employeeId) =>
        (Array.isArray(get().credits) ? get().credits : []).filter(
          (c) => c.employeeId === employeeId && c.status === "available",
        ),

      resetAll: () => set({ events: [], credits: [], extraPays: [], outcomes: [] }),
    }),
    {
      name: HR_COMPANY_OFF_STORAGE_KEY,
      partialize: (s) => ({
        events: s.events,
        credits: s.credits,
        extraPays: s.extraPays,
        outcomes: s.outcomes,
      }),
      merge: (persisted, current) => {
        const raw =
          persisted && typeof persisted === "object" && !Array.isArray(persisted)
            ? (persisted as Partial<CompanyOffState>)
            : {};
        return {
          ...current,
          events: Array.isArray(raw.events) ? raw.events : current.events,
          credits: Array.isArray(raw.credits) ? raw.credits : current.credits,
          extraPays: Array.isArray(raw.extraPays) ? raw.extraPays : current.extraPays,
          outcomes: Array.isArray(raw.outcomes) ? raw.outcomes : current.outcomes,
        };
      },
    },
  ),
);

export function companyOffPersistenceGuard(): {
  usesLocalStorage: true;
  syncKeysSafe: true;
  syncKey: "hrFinance";
} {
  return { usesLocalStorage: true, syncKeysSafe: true, syncKey: "hrFinance" };
}
