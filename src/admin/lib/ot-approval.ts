/**
 * Overtime & Additional Days approval overlay (Admin finance).
 *
 * HARD:
 * - Bonus ≠ OT ≠ Additional Days (separate kinds; never merge).
 * - Manual Custom OT is an independent claim — survives missing Punch Out / Incomplete.
 * - Persists locally + syncs via `app_state.data.hrFinance` (not attendance punch keys).
 * - Does not change attendance calcDay / payroll hours CSV.
 * - Approved claims are never silently overwritten; once-only payroll via approved status.
 * - Used Comp Off → Additional Day is non-payable (not pending pay).
 */

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { DayRec, Dept, Employee, Settings } from "./types";
import { calcDay, monthDays } from "./calc";
import type { CompOffCredit, HolidayExtraPayRow } from "./company-off-store";

export const HR_OT_APPROVAL_STORAGE_KEY = "hr-ot-approvals-v1";

const asText = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : String(v));

export type OtApprovalKind = "overtime" | "additional_day";
/** Bonus is a separate compensation line — never stored as OT/addl approval. */
export type CompensationKind = OtApprovalKind | "bonus";

export type OtApprovalStatus = "pending" | "approved" | "rejected";

/** Display / ledger categories for the approval list (Problem 6). */
export type OtApprovalCategory =
  | "overtime"
  | "ordinary_additional_day"
  | "holiday_available"
  | "used_comp_off"
  | "converted_extra_paid";

export const OT_APPROVAL_CATEGORY_LABEL: Record<OtApprovalCategory, string> = {
  overtime: "Overtime",
  ordinary_additional_day: "Ordinary Additional Day",
  holiday_available: "Holiday Credit Available",
  used_comp_off: "Compensatory Off Used — No Extra Payment",
  converted_extra_paid: "Converted Extra Paid Day",
};

export type OtClaimSource = "auto" | "manual";

export type OtApprovalRow = {
  id: string;
  employeeId: string;
  date: string; // YYYY-MM-DD
  kind: OtApprovalKind;
  minutes: number;
  status: OtApprovalStatus;
  note: string;
  decidedAt: number | null;
  /** auto = derived from punches; manual = Custom Hours / HR mark. */
  source?: OtClaimSource;
  /** False when Comp Off credit consumed — shown but not payable. */
  payable?: boolean;
  category?: OtApprovalCategory;
  /** Audit trail for recoveries / non-payable reasons. */
  audit?: string;
};

export const COMPENSATION_KIND_LABEL: Record<CompensationKind, string> = {
  overtime: "Overtime",
  additional_day: "Additional day",
  bonus: "Bonus",
};

export function otApprovalId(employeeId: string, date: string, kind: OtApprovalKind): string {
  return `${employeeId}|${date}|${kind}`;
}

export type OtCandidate = {
  employeeId: string;
  date: string;
  kind: OtApprovalKind;
  minutes: number;
  note: string;
  source: OtClaimSource;
  payable: boolean;
  category: OtApprovalCategory;
  audit?: string;
};

const USED_COMP_OFF_NOTE = "Compensatory Off Used — No Extra Payment";

/** True when an additional-day candidate is non-payable due to used Comp Off credit. */
export function isAdditionalDayNonPayableForCompOff(input: {
  employeeId: string;
  date: string;
  holidayWorked?: boolean;
  credits: CompOffCredit[];
}): { nonPayable: boolean; credit?: CompOffCredit; reason: string } {
  const credits = Array.isArray(input.credits) ? input.credits : [];
  const emp = asText(input.employeeId);
  const day = asText(input.date).slice(0, 10);
  // Comp Off used ON this date → day is compensatory, not an ordinary paid addl day.
  const usedOn = credits.find(
    (c) => c.employeeId === emp && c.status === "used" && asText(c.usedOnDate).slice(0, 10) === day,
  );
  if (usedOn) {
    return { nonPayable: true, credit: usedOn, reason: USED_COMP_OFF_NOTE };
  }
  // Holiday worked day whose credit was already used as Comp Off → no second pay.
  if (input.holidayWorked) {
    const usedFromHoliday = credits.find(
      (c) =>
        c.employeeId === emp &&
        c.status === "used" &&
        asText(c.sourceDate).slice(0, 10) === day,
    );
    if (usedFromHoliday) {
      return { nonPayable: true, credit: usedFromHoliday, reason: USED_COMP_OFF_NOTE };
    }
  }
  return { nonPayable: false, reason: "" };
}

/** Collect OT / additional-day candidates from attendance marks (hours only). */
export function collectOtCandidates(input: {
  employees: Employee[];
  depts: Dept[];
  records: Record<string, Record<string, DayRec>>;
  settings: Settings;
  month: string;
  deptId?: string;
  credits?: CompOffCredit[];
}): OtCandidate[] {
  const out: OtCandidate[] = [];
  const employees = Array.isArray(input.employees) ? input.employees : [];
  const depts = Array.isArray(input.depts) ? input.depts : [];
  const records =
    input.records && typeof input.records === "object" && !Array.isArray(input.records)
      ? input.records
      : {};
  const credits = Array.isArray(input.credits) ? input.credits : [];
  for (const e of employees) {
    if (input.deptId && e.deptId !== input.deptId) continue;
    const dept = depts.find((d) => d.id === e.deptId);
    for (const d of monthDays(input.month)) {
      const r = records[d]?.[e.id];
      if (!r) continue;
      const c = calcDay(e, dept, d, r, input.settings);
      if (c.overtimeMin > 0) {
        const manual = r.otMarked && r.otMode === "custom";
        out.push({
          employeeId: e.id,
          date: d,
          kind: "overtime",
          minutes: c.overtimeMin,
          note: asText(r.note),
          source: manual ? "manual" : "auto",
          payable: true,
          category: "overtime",
          audit: manual
            ? "Manual Custom Hours OT claim (independent of Punch Out)"
            : "Auto OT from worked − shift",
        });
      }
      // Also surface DayRec custom OT mark when calc somehow still 0 but mark exists (recovery).
      if (
        c.overtimeMin <= 0 &&
        r.otMarked &&
        r.otMode === "custom" &&
        Number(r.otHours) > 0
      ) {
        out.push({
          employeeId: e.id,
          date: d,
          kind: "overtime",
          minutes: Math.round(Number(r.otHours) * 60),
          note: asText(r.note),
          source: "manual",
          payable: true,
          category: "overtime",
          audit: "Recovered Custom OT mark from DayRec (calc missed)",
        });
      }
      if (c.extraDay) {
        const gate = isAdditionalDayNonPayableForCompOff({
          employeeId: e.id,
          date: d,
          holidayWorked: !!r.holidayWorked,
          credits,
        });
        out.push({
          employeeId: e.id,
          date: d,
          kind: "additional_day",
          minutes: c.extraDayMin,
          note: gate.nonPayable ? USED_COMP_OFF_NOTE : asText(r.note),
          source: "manual",
          payable: !gate.nonPayable,
          category: gate.nonPayable ? "used_comp_off" : "ordinary_additional_day",
          audit: gate.nonPayable
            ? gate.reason
            : r.holidayWorked
              ? "Holiday worked — Additional Day only if HR explicitly marked (or credit convert)"
              : "HR-marked Additional Day (never auto from Sunday/weekday)",
        });
      }
    }
  }
  return out;
}

/** Holiday credit ledger rows for the approval list categories. */
export function collectHolidayLedgerRows(input: {
  credits: CompOffCredit[];
  extraPays: HolidayExtraPayRow[];
  month: string;
  employeeId?: string;
}): Array<{
  id: string;
  employeeId: string;
  date: string;
  category: Extract<OtApprovalCategory, "holiday_available" | "used_comp_off" | "converted_extra_paid">;
  minutes: number;
  note: string;
  payable: boolean;
  status: OtApprovalStatus;
}> {
  const month = asText(input.month);
  const credits = Array.isArray(input.credits) ? input.credits : [];
  const extras = Array.isArray(input.extraPays) ? input.extraPays : [];
  const out: Array<{
    id: string;
    employeeId: string;
    date: string;
    category: Extract<OtApprovalCategory, "holiday_available" | "used_comp_off" | "converted_extra_paid">;
    minutes: number;
    note: string;
    payable: boolean;
    status: OtApprovalStatus;
  }> = [];
  for (const c of credits) {
    if (input.employeeId && c.employeeId !== input.employeeId) continue;
    const date = c.status === "used" && c.usedOnDate ? c.usedOnDate : c.sourceDate;
    if (!asText(date).startsWith(month) && !asText(c.sourceDate).startsWith(month)) continue;
    if (c.status === "available") {
      out.push({
        id: `holiday|${c.id}|available`,
        employeeId: c.employeeId,
        date: c.sourceDate,
        category: "holiday_available",
        minutes: 0,
        note: "Holiday credit available — use Comp Off or convert to Extra Paid",
        payable: false,
        status: "pending",
      });
    } else if (c.status === "used") {
      out.push({
        id: `holiday|${c.id}|used`,
        employeeId: c.employeeId,
        date: c.usedOnDate || c.sourceDate,
        category: "used_comp_off",
        minutes: 0,
        note: USED_COMP_OFF_NOTE,
        payable: false,
        status: "approved",
      });
    } else if (c.status === "converted") {
      out.push({
        id: `holiday|${c.id}|converted`,
        employeeId: c.employeeId,
        date: c.sourceDate,
        category: "converted_extra_paid",
        minutes: 0,
        note: "Converted to Extra Paid Day (salary daily rate)",
        payable: true,
        status: "approved",
      });
    }
  }
  for (const p of extras) {
    if (input.employeeId && p.employeeId !== input.employeeId) continue;
    if (!asText(p.holidayDate).startsWith(month) && !asText(p.followUpDate).startsWith(month)) {
      continue;
    }
    out.push({
      id: `extraPay|${p.id}`,
      employeeId: p.employeeId,
      date: p.holidayDate,
      category: "converted_extra_paid",
      minutes: 0,
      note:
        p.amountPkr != null
          ? `Extra Paid Day Rs ${p.amountPkr} (basic÷divisor)`
          : "Extra Paid Day — Needs Policy Confirmation",
      payable: p.status === "approved",
      status: p.status === "approved" ? "approved" : p.status === "rejected" ? "rejected" : "pending",
    });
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
    source?: OtClaimSource;
    payable?: boolean;
    category?: OtApprovalCategory;
    audit?: string;
  }) => void;
  setStatus: (id: string, status: Exclude<OtApprovalStatus, "pending">, note?: string) => { ok: boolean; error?: string };
  resetApprovals: () => void;
};

const rowsOf = (v: unknown): Record<string, OtApprovalRow> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, OtApprovalRow>) : {};

function healRow(raw: Partial<OtApprovalRow> & { id?: string }): OtApprovalRow | null {
  if (!raw || typeof raw !== "object") return null;
  const kind: OtApprovalKind =
    raw.kind === "additional_day" || raw.kind === "overtime" ? raw.kind : "overtime";
  const status: OtApprovalStatus =
    raw.status === "approved" || raw.status === "rejected" || raw.status === "pending"
      ? raw.status
      : "pending";
  const source: OtClaimSource = raw.source === "manual" ? "manual" : "auto";
  const category: OtApprovalCategory =
    raw.category === "ordinary_additional_day" ||
    raw.category === "holiday_available" ||
    raw.category === "used_comp_off" ||
    raw.category === "converted_extra_paid" ||
    raw.category === "overtime"
      ? raw.category
      : kind === "additional_day"
        ? "ordinary_additional_day"
        : "overtime";
  return {
    id: asText(raw.id) || otApprovalId(asText(raw.employeeId), asText(raw.date), kind),
    employeeId: asText(raw.employeeId),
    date: asText(raw.date).slice(0, 10),
    kind,
    minutes: typeof raw.minutes === "number" && Number.isFinite(raw.minutes) ? raw.minutes : 0,
    status,
    note: asText(raw.note),
    decidedAt:
      typeof raw.decidedAt === "number" && Number.isFinite(raw.decidedAt) ? raw.decidedAt : null,
    source,
    payable: raw.payable !== false && category !== "used_comp_off" && category !== "holiday_available",
    category,
    audit: raw.audit != null ? asText(raw.audit) : undefined,
  };
}

export const useOtApprovalStore = create<OtApprovalState>()(
  persist(
    (set, get) => ({
      rows: {},

      ensureCandidate: (c) => {
        const id = otApprovalId(c.employeeId, c.date, c.kind);
        const rows = rowsOf(get().rows);
        const existing = rows[id];
        const source: OtClaimSource = c.source === "manual" ? "manual" : "auto";
        const category: OtApprovalCategory =
          c.category ??
          (c.kind === "additional_day" ? "ordinary_additional_day" : "overtime");
        const payable = c.payable !== false && category !== "used_comp_off";

        if (existing) {
          // Never silently overwrite an approved/rejected decision's minutes when
          // attendance later recalculates (punch arrives / ZK refresh).
          const locked = existing.status === "approved" || existing.status === "rejected";
          const nextMinutes = locked ? existing.minutes : c.minutes;
          // Non-payable Comp Off used always wins over pending ordinary addl day.
          const nextPayable = !payable ? false : locked ? existing.payable !== false : payable;
          const nextCategory = !payable ? category : existing.category ?? category;
          const nextStatus: OtApprovalStatus =
            !payable && existing.status === "pending" ? "rejected" : existing.status;
          set({
            rows: {
              ...rows,
              [id]: {
                ...existing,
                minutes: nextMinutes,
                note:
                  !payable
                    ? USED_COMP_OFF_NOTE
                    : c.note != null
                      ? asText(c.note)
                      : asText(existing.note),
                source: existing.source === "manual" ? "manual" : source,
                payable: nextPayable,
                category: nextCategory,
                status: nextStatus,
                decidedAt:
                  !payable && existing.status === "pending" ? Date.now() : existing.decidedAt,
                audit:
                  c.audit != null
                    ? asText(c.audit)
                    : existing.audit != null
                      ? asText(existing.audit)
                      : undefined,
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
              status: payable ? "pending" : "rejected",
              note: payable ? asText(c.note) : USED_COMP_OFF_NOTE,
              decidedAt: payable ? null : Date.now(),
              source,
              payable,
              category,
              audit: c.audit != null ? asText(c.audit) : undefined,
            },
          },
        });
      },

      setStatus: (id, status, note) => {
        const rows = rowsOf(get().rows);
        const row = rows[id];
        if (!row) return { ok: false, error: "Approval row not found" };
        if (row.payable === false || row.category === "used_comp_off") {
          return {
            ok: false,
            error: USED_COMP_OFF_NOTE,
          };
        }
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
        const healed: Record<string, OtApprovalRow> = {};
        for (const [k, v] of Object.entries(rowsOf(raw.rows))) {
          const h = healRow(v);
          if (h) healed[k] = h;
        }
        return { ...current, rows: healed };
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
    // Once-only: non-payable Comp Off used never counts toward payroll.
    if (r.payable === false || r.category === "used_comp_off") continue;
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
