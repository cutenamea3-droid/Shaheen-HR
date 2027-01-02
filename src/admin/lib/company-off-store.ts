/**
 * Company Paid Off events, Comp Off credits, Extra holiday pay ledger.
 * Persists locally + syncs via `app_state.data.hrFinance` (code-only JSON).
 *
 * Credit statuses: available | used | converted — permanent balances, no silent expire.
 * One credit per employee+event (stable entitlement id).
 */

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { CompanyOffScenario } from "./company-off-eval";
import { holidayDailyPayPkr, holidayEntitlementId } from "./company-off-eval";
import type { PayrollPolicy } from "./payroll-policy";
import type { DayRec } from "./types";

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
  /** null / empty = all active employees eligible. */
  eligibleEmployeeIds: string[] | null;
  /** Absent keeps the existing event workflow. [] selects the whole company. */
  departmentIds?: string[];
  createdAt: number;
  createdBy: string;
};

export type CompOffCreditStatus = "available" | "used" | "converted";

export type CompOffCredit = {
  id: string;
  employeeId: string;
  sourceEventId: string;
  sourceDate: string;
  status: CompOffCreditStatus;
  usedOnDate: string | null;
  /** Extra pay row id when converted to Extra Paid Day. */
  convertedExtraPayId: string | null;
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
  attendanceChange?: { before: DayRec | null; after: DayRec };
  grantedCreditId?: string | null;
};

export type CompCreditBalances = {
  available: number;
  used: number;
  converted: number;
  total: number;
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
    eligibleEmployeeIds?: string[] | null;
    departmentIds?: string[];
    createdBy?: string;
  }) => { ok: true; event: CompanyOffEvent } | { ok: false; error: string };
  removeEvent: (id: string) => void;
  saveOutcome: (row: Omit<CompanyOffOutcomeRow, "id" | "updatedAt"> & { id?: string }) => void;
  undoApproval: (eventId: string, employeeId: string) =>
    { ok: true; outcome: CompanyOffOutcomeRow } | { ok: false; error: string };
  grantCompCredit: (input: {
    employeeId: string;
    sourceEventId: string;
    sourceDate: string;
  }) => { ok: true; credit: CompOffCredit; created: boolean } | { ok: false; error: string };
  useCompCredit: (creditId: string, usedOnDate: string) => { ok: boolean; error?: string };
  convertCompCredit: (input: {
    creditId: string;
    monthlyBasicPkr: number;
    policy: PayrollPolicy;
    followUpDate?: string;
    decidedBy?: string;
  }) =>
    | { ok: true; credit: CompOffCredit; extraPay: HolidayExtraPayRow }
    | { ok: false; error: string };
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
  creditBalances: (employeeId?: string) => CompCreditBalances;
  creditForEvent: (employeeId: string, sourceEventId: string) => CompOffCredit | undefined;
  resetAll: () => void;
};

function healCredit(raw: Partial<CompOffCredit> & { id?: string }): CompOffCredit | null {
  if (!raw || typeof raw !== "object") return null;
  const status: CompOffCreditStatus =
    raw.status === "used" || raw.status === "converted" || raw.status === "available"
      ? raw.status
      : "available";
  return {
    id: asText(raw.id) || uid(),
    employeeId: asText(raw.employeeId),
    sourceEventId: asText(raw.sourceEventId),
    sourceDate: asText(raw.sourceDate).slice(0, 10),
    status,
    usedOnDate: raw.usedOnDate != null ? asText(raw.usedOnDate).slice(0, 10) : null,
    convertedExtraPayId: raw.convertedExtraPayId != null ? asText(raw.convertedExtraPayId) : null,
    updatedAt:
      typeof raw.updatedAt === "number" && Number.isFinite(raw.updatedAt)
        ? raw.updatedAt
        : Date.now(),
  };
}

function healEvent(raw: Partial<CompanyOffEvent> & { id?: string }): CompanyOffEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const eligible =
    Array.isArray(raw.eligibleEmployeeIds) && raw.eligibleEmployeeIds.length
      ? raw.eligibleEmployeeIds.map((x) => asText(x)).filter(Boolean)
      : null;
  return {
    id: asText(raw.id) || uid(),
    date: asText(raw.date).slice(0, 10),
    title: asText(raw.title).trim() || "Company Paid Off",
    note: asText(raw.note),
    replacementWindowEnd: raw.replacementWindowEnd
      ? asText(raw.replacementWindowEnd).slice(0, 10)
      : null,
    eligibleEmployeeIds: eligible,
    ...(Array.isArray(raw.departmentIds) ? { departmentIds: raw.departmentIds.map(asText).filter(Boolean) } : {}),
    createdAt:
      typeof raw.createdAt === "number" && Number.isFinite(raw.createdAt)
        ? raw.createdAt
        : Date.now(),
    createdBy: asText(raw.createdBy) || "HR",
  };
}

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
        const eligibleEmployeeIds =
          input.eligibleEmployeeIds === undefined
            ? undefined
            : Array.isArray(input.eligibleEmployeeIds) && input.eligibleEmployeeIds.length
              ? input.eligibleEmployeeIds.map((x) => asText(x)).filter(Boolean)
              : null;
        const scope = input.departmentIds === undefined ? {} : { departmentIds: [...new Set(input.departmentIds)] };
        const list = Array.isArray(get().events) ? get().events : [];
        const existing = input.id
          ? list.find((e) => e.id === input.id)
          : list.find((e) => e.date === date);
        if (existing) {
          const event: CompanyOffEvent = {
            ...existing,
            ...scope,
            date,
            title,
            note,
            replacementWindowEnd,
            eligibleEmployeeIds:
              eligibleEmployeeIds === undefined
                ? (existing.eligibleEmployeeIds ?? null)
                : eligibleEmployeeIds,
          };
          set({ events: list.map((e) => (e.id === existing.id ? event : e)) });
          return { ok: true, event };
        }
        const event: CompanyOffEvent = {
          id: uid(),
          ...scope,
          date,
          title,
          note,
          replacementWindowEnd,
          eligibleEmployeeIds: eligibleEmployeeIds ?? null,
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
        const id = row.id || holidayEntitlementId(row.eventId, row.employeeId);
        const next: CompanyOffOutcomeRow = {
          id,
          eventId: row.eventId,
          employeeId: row.employeeId,
          holidayDate: row.holidayDate,
          scenario: row.scenario,
          label: row.label,
          approved: !!row.approved,
          updatedAt: Date.now(),
          ...(row.attendanceChange ? { attendanceChange: row.attendanceChange } : {}),
          ...(row.grantedCreditId !== undefined ? { grantedCreditId: row.grantedCreditId } : {}),
        };
        const ix = list.findIndex((o) => o.id === id);
        if (ix >= 0) {
          set({ outcomes: list.map((o) => (o.id === id ? next : o)) });
        } else {
          set({ outcomes: [...list, next] });
        }
      },

      undoApproval: (eventId, employeeId) => {
        const { outcomes, credits, extraPays } = get();
        const outcome = outcomes.find((row) => row.eventId === eventId && row.employeeId === employeeId && row.approved);
        if (!outcome) return { ok: false, error: "This row has no approval to undo." };
        const linkedCredits = credits.filter((credit) => credit.sourceEventId === eventId && credit.employeeId === employeeId);
        if (linkedCredits.some((credit) => credit.status !== "available") ||
          extraPays.some((pay) => pay.sourceEventId === eventId && pay.employeeId === employeeId && pay.status !== "rejected")) {
          return { ok: false, error: "This approval is linked to Comp Off already used or to a holiday pay entry. Review that entry before undoing." };
        }
        const creditId = outcome.grantedCreditId === undefined ? linkedCredits[0]?.id : outcome.grantedCreditId;
        set({
          outcomes: outcomes.map((row) => row === outcome ? { ...row, approved: false, updatedAt: Date.now() } : row),
          credits: credits.filter((credit) => credit.id !== creditId),
        });
        return { ok: true, outcome };
      },

      grantCompCredit: (input) => {
        const list = Array.isArray(get().credits) ? get().credits : [];
        const id = holidayEntitlementId(input.sourceEventId, input.employeeId);
        const existing = list.find(
          (c) =>
            c.id === id ||
            (c.employeeId === input.employeeId && c.sourceEventId === input.sourceEventId),
        );
        // One durable credit per employee+event — never mint a second for midnight / double-shift.
        if (existing) {
          return { ok: true, credit: existing, created: false };
        }
        const credit: CompOffCredit = {
          id,
          employeeId: input.employeeId,
          sourceEventId: input.sourceEventId,
          sourceDate: asText(input.sourceDate).slice(0, 10),
          status: "available",
          usedOnDate: null,
          convertedExtraPayId: null,
          updatedAt: Date.now(),
        };
        set({ credits: [...list, credit] });
        return { ok: true, credit, created: true };
      },

      useCompCredit: (creditId, usedOnDate) => {
        const list = Array.isArray(get().credits) ? get().credits : [];
        const credit = list.find((c) => c.id === creditId);
        if (!credit) return { ok: false, error: "Credit not found" };
        if (credit.status !== "available") {
          return {
            ok: false,
            error:
              credit.status === "converted"
                ? "Credit already converted to Extra Paid Day"
                : "Credit already used",
          };
        }
        const day = asText(usedOnDate).slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return { ok: false, error: "Invalid Comp Off date" };
        set({
          credits: list.map((c) =>
            c.id === creditId
              ? { ...c, status: "used" as const, usedOnDate: day, updatedAt: Date.now() }
              : c,
          ),
        });
        return { ok: true };
      },

      convertCompCredit: (input) => {
        const list = Array.isArray(get().credits) ? get().credits : [];
        const credit = list.find((c) => c.id === input.creditId);
        if (!credit) return { ok: false, error: "Credit not found" };
        if (credit.status !== "available") {
          return {
            ok: false,
            error:
              credit.status === "used"
                ? "Credit already used as Comp Off"
                : "Credit already converted",
          };
        }
        const pay = holidayDailyPayPkr(input.monthlyBasicPkr, input.policy);
        if (!pay.ok) return { ok: false, error: pay.message };
        if (pay.amountPkr <= 0) return { ok: false, error: "The holiday daily rate must be greater than zero." };

        const extraId = `extra|${holidayEntitlementId(credit.sourceEventId, credit.employeeId)}`;
        const extras = Array.isArray(get().extraPays) ? get().extraPays : [];
        const existing = extras.find(
          (r) =>
            r.id === extraId ||
            (r.employeeId === credit.employeeId && r.sourceEventId === credit.sourceEventId),
        );
        if (existing?.status === "approved") {
          return { ok: false, error: "Extra holiday pay already approved — no duplicate credit" };
        }

        const row: HolidayExtraPayRow = {
          id: existing?.id ?? extraId,
          employeeId: credit.employeeId,
          sourceEventId: credit.sourceEventId,
          holidayDate: credit.sourceDate,
          followUpDate: asText(input.followUpDate || credit.sourceDate).slice(0, 10),
          monthlyBasicPkr: input.monthlyBasicPkr,
          amountPkr: pay.amountPkr,
          status: "approved",
          note: "Holiday Extra Paid Day = monthly basic ÷ payroll divisor (not PKR 2,000)",
          updatedAt: Date.now(),
          decidedAt: Date.now(),
          decidedBy: asText(input.decidedBy) || "HR",
        };

        const nextCredit: CompOffCredit = {
          ...credit,
          status: "converted",
          convertedExtraPayId: row.id,
          usedOnDate: null,
          updatedAt: Date.now(),
        };

        set({
          credits: list.map((c) => (c.id === credit.id ? nextCredit : c)),
          extraPays: existing
            ? extras.map((r) => (r.id === existing.id ? row : r))
            : [...extras, row],
        });
        return { ok: true, credit: nextCredit, extraPay: row };
      },

      upsertExtraPay: (input) => {
        const list = Array.isArray(get().extraPays) ? get().extraPays : [];
        const id = `extra|${holidayEntitlementId(input.sourceEventId, input.employeeId)}`;
        const existing = list.find(
          (r) =>
            r.id === id ||
            (r.employeeId === input.employeeId &&
              r.sourceEventId === input.sourceEventId &&
              r.holidayDate === input.holidayDate),
        );
        if (existing?.status === "approved") {
          return { ok: false, error: "Extra holiday pay already approved — no duplicate credit" };
        }
        const pay = holidayDailyPayPkr(input.monthlyBasicPkr, input.policy);
        const row: HolidayExtraPayRow = {
          id: existing?.id ?? id,
          employeeId: input.employeeId,
          sourceEventId: input.sourceEventId,
          holidayDate: asText(input.holidayDate).slice(0, 10),
          followUpDate: asText(input.followUpDate).slice(0, 10),
          monthlyBasicPkr: input.monthlyBasicPkr,
          amountPkr: pay.ok ? pay.amountPkr : null,
          status: existing?.status === "rejected" ? "pending" : (existing?.status ?? "pending"),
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
          return {
            ok: false,
            error: "Cannot approve — Needs Policy Confirmation (divisor / basic)",
          };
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

      creditBalances: (employeeId) => {
        const list = (Array.isArray(get().credits) ? get().credits : []).filter(
          (c) => !employeeId || c.employeeId === employeeId,
        );
        const out: CompCreditBalances = { available: 0, used: 0, converted: 0, total: list.length };
        for (const c of list) {
          if (c.status === "available") out.available++;
          else if (c.status === "used") out.used++;
          else if (c.status === "converted") out.converted++;
        }
        return out;
      },

      creditForEvent: (employeeId, sourceEventId) =>
        (Array.isArray(get().credits) ? get().credits : []).find(
          (c) => c.employeeId === employeeId && c.sourceEventId === sourceEventId,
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
        const events = Array.isArray(raw.events)
          ? raw.events
              .map((e) => healEvent(e as CompanyOffEvent))
              .filter((e): e is CompanyOffEvent => !!e)
          : current.events;
        const credits = Array.isArray(raw.credits)
          ? raw.credits
              .map((c) => healCredit(c as CompOffCredit))
              .filter((c): c is CompOffCredit => !!c)
          : current.credits;
        return {
          ...current,
          events,
          credits,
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
