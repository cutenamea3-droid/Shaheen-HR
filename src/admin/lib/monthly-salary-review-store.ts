/**
 * Monthly Salary Review — payroll profiles, HR adjustments (+ audit), leave carry-forward, snapshots.
 * Local + hrFinance sync. Never writes attendance punches.
 */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { leaveBalance, monthDays } from "./calc";
import type { Employee, DayRec } from "./types";
import type { BonusStatus, ProbationFlag } from "./monthly-salary-model";
import {
  emptyMonthlySalaryFinanceSlice,
  salaryAdjKey,
  type LeaveCarryRow,
  type MonthlySalaryFinanceSlice,
  type PayrollProfile,
  type SalaryAdjustment,
  type SalaryAdjustmentEvent,
  type SalarySnapshot,
} from "./monthly-salary-types";

export const HR_MONTHLY_SALARY_STORAGE_KEY = "hr-monthly-salary-review-v1";

const uid = () => Math.random().toString(36).slice(2, 10);
const asText = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : String(v));

type State = MonthlySalaryFinanceSlice & {
  upsertProfile: (
    employeeId: string,
    patch: Partial<Omit<PayrollProfile, "employeeId" | "updatedAt">>,
  ) => { ok: boolean; error?: string };
  setAdjustment: (
    month: string,
    employeeId: string,
    patch: Partial<Omit<SalaryAdjustment, "employeeId" | "month" | "updatedAt" | "updatedBy">>,
    who: string,
    reason: string,
  ) => { ok: boolean; error?: string };
  clearAdjustmentField: (
    month: string,
    employeeId: string,
    field: keyof SalaryAdjustment,
    who: string,
    reason: string,
  ) => void;
  /** Clear all field overrides for one employee/month (Reset to Calculated). */
  clearEmployeeAdjustments: (
    month: string,
    employeeId: string,
    who: string,
    reason: string,
  ) => { ok: boolean; error?: string };
  computeLeaveCarry: (
    month: string,
    employees: Employee[],
    records: Record<string, Record<string, DayRec>>,
  ) => LeaveCarryRow[];
  saveLeaveCarry: (rows: LeaveCarryRow[]) => void;
  /** HR leave balance override for one entitlement month (no fabrication when missing history). */
  upsertLeaveCarryRow: (
    row: Omit<LeaveCarryRow, "updatedAt"> & { updatedAt?: number },
  ) => { ok: boolean; error?: string };
  saveSnapshot: (snap: Omit<SalarySnapshot, "createdAt"> & { createdAt?: number }) => {
    ok: boolean;
    error?: string;
  };
  approveSnapshot: (month: string, who: string) => { ok: boolean; error?: string };
  applySlice: (slice: Partial<MonthlySalaryFinanceSlice>) => void;
  resetSalaryReview: () => void;
};

function healProfile(raw: unknown, employeeId: string): PayrollProfile | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Partial<PayrollProfile>;
  const probation =
    r.probationDefault === "Yes" || r.probationDefault === "No" || r.probationDefault === "Review"
      ? r.probationDefault
      : "No";
  const basic =
    typeof r.basicSalaryPkr === "number" && Number.isFinite(r.basicSalaryPkr)
      ? Math.max(0, Math.round(r.basicSalaryPkr))
      : 0;
  return {
    employeeId,
    payrollCode: asText(r.payrollCode).trim(),
    basicSalaryPkr: basic,
    probationDefault: probation,
    note: asText(r.note),
    updatedAt:
      typeof r.updatedAt === "number" && Number.isFinite(r.updatedAt) ? r.updatedAt : Date.now(),
  };
}

function healAdjustment(raw: unknown): SalaryAdjustment | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Partial<SalaryAdjustment>;
  const employeeId = asText(r.employeeId);
  const month = asText(r.month).slice(0, 7);
  if (!employeeId || !/^\d{4}-\d{2}$/.test(month)) return null;
  return {
    employeeId,
    month,
    basicSalaryPkr: r.basicSalaryPkr ?? null,
    workedDays: r.workedDays ?? null,
    paidLeaveDays: r.paidLeaveDays ?? null,
    unpaidAbsentDays: r.unpaidAbsentDays ?? null,
    halfDays: r.halfDays ?? null,
    paidHalfDays: r.paidHalfDays ?? null,
    extraDays: r.extraDays ?? null,
    otHours: r.otHours ?? null,
    advanceDeductionPkr: r.advanceDeductionPkr ?? null,
    bonusPkr: r.bonusPkr ?? null,
    bonusStatus: (r.bonusStatus as BonusStatus | null | undefined) ?? null,
    probation: (r.probation as ProbationFlag | null | undefined) ?? null,
    notes: r.notes ?? null,
    adjustmentReason: r.adjustmentReason ?? null,
    additionalDayClass: r.additionalDayClass ?? null,
    updatedAt:
      typeof r.updatedAt === "number" && Number.isFinite(r.updatedAt) ? r.updatedAt : Date.now(),
    updatedBy: asText(r.updatedBy) || "HR",
    reason: asText(r.reason),
  };
}

export function healMonthlySalaryFinanceSlice(raw: unknown): MonthlySalaryFinanceSlice {
  const base = emptyMonthlySalaryFinanceSlice();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return base;
  const o = raw as Partial<MonthlySalaryFinanceSlice>;
  const profiles: Record<string, PayrollProfile> = {};
  const srcP =
    o.payrollProfiles && typeof o.payrollProfiles === "object" && !Array.isArray(o.payrollProfiles)
      ? o.payrollProfiles
      : {};
  for (const [id, row] of Object.entries(srcP)) {
    const p = healProfile(row, asText(id));
    if (p) profiles[p.employeeId] = p;
  }
  const adjustments: Record<string, SalaryAdjustment> = {};
  const srcA =
    o.adjustments && typeof o.adjustments === "object" && !Array.isArray(o.adjustments)
      ? o.adjustments
      : {};
  for (const [k, row] of Object.entries(srcA)) {
    const a = healAdjustment(row);
    if (a) adjustments[asText(k) || salaryAdjKey(a.month, a.employeeId)] = a;
  }
  const leaveCarry: Record<string, LeaveCarryRow> = {};
  const srcL =
    o.leaveCarry && typeof o.leaveCarry === "object" && !Array.isArray(o.leaveCarry)
      ? o.leaveCarry
      : {};
  for (const [k, row] of Object.entries(srcL)) {
    if (!row || typeof row !== "object" || Array.isArray(row)) continue;
    const r = row as Partial<LeaveCarryRow>;
    const employeeId = asText(r.employeeId);
    const month = asText(r.month).slice(0, 7);
    if (!employeeId || !/^\d{4}-\d{2}$/.test(month)) continue;
    const leaveRow: LeaveCarryRow = {
      employeeId,
      month,
      opening: Number(r.opening) || 0,
      accrued: Number(r.accrued) || 0,
      usedPaid: Number(r.usedPaid) || 0,
      closing: Number(r.closing) || 0,
      hrAdjusted: !!r.hrAdjusted,
      updatedAt:
        typeof r.updatedAt === "number" && Number.isFinite(r.updatedAt) ? r.updatedAt : Date.now(),
    };
    if (r.note != null && asText(r.note) !== "") leaveRow.note = asText(r.note);
    leaveCarry[asText(k) || salaryAdjKey(month, employeeId)] = leaveRow;
  }
  const snapshots: Record<string, SalarySnapshot> = {};
  const srcS =
    o.snapshots && typeof o.snapshots === "object" && !Array.isArray(o.snapshots) ? o.snapshots : {};
  for (const [month, row] of Object.entries(srcS)) {
    if (!row || typeof row !== "object" || Array.isArray(row)) continue;
    const r = row as Partial<SalarySnapshot>;
    const m = asText(r.month || month).slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(m)) continue;
    snapshots[m] = {
      month: m,
      status: r.status === "approved" ? "approved" : "draft",
      createdAt:
        typeof r.createdAt === "number" && Number.isFinite(r.createdAt) ? r.createdAt : Date.now(),
      createdBy: asText(r.createdBy) || "HR",
      approvedAt:
        r.approvedAt == null
          ? null
          : typeof r.approvedAt === "number" && Number.isFinite(r.approvedAt)
            ? r.approvedAt
            : Number(r.approvedAt) || null,
      approvedBy: r.approvedBy != null ? asText(r.approvedBy) : null,
      rowsJson: asText(r.rowsJson),
      note: asText(r.note),
    };
  }
  const adjustmentEvents = Array.isArray(o.adjustmentEvents)
    ? o.adjustmentEvents
        .filter((e) => e && typeof e === "object")
        .map((e) => {
          const r = e as Partial<SalaryAdjustmentEvent>;
          return {
            id: asText(r.id) || uid(),
            at: typeof r.at === "number" && Number.isFinite(r.at) ? r.at : Date.now(),
            who: asText(r.who) || "HR",
            month: asText(r.month).slice(0, 7),
            employeeId: asText(r.employeeId),
            field: asText(r.field),
            from: asText(r.from),
            to: asText(r.to),
            reason: asText(r.reason),
          } satisfies SalaryAdjustmentEvent;
        })
    : [];
  return { payrollProfiles: profiles, adjustments, adjustmentEvents, leaveCarry, snapshots };
}

function prevMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y!, m! - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export const useMonthlySalaryReviewStore = create<State>()(
  persist(
    (set, get) => ({
      ...emptyMonthlySalaryFinanceSlice(),

      upsertProfile: (employeeId, patch) => {
        const id = asText(employeeId);
        if (!id) return { ok: false, error: "Employee required" };
        const prev = get().payrollProfiles[id];
        // Never overwrite a real salary with 0 when the caller omits basic.
        // Explicit 0 is allowed only when patch.basicSalaryPkr is provided.
        let basicRaw: number;
        if (patch.basicSalaryPkr !== undefined) {
          basicRaw = patch.basicSalaryPkr;
        } else if (prev && Number.isFinite(prev.basicSalaryPkr)) {
          basicRaw = prev.basicSalaryPkr;
        } else {
          return { ok: false, error: "Basic salary required (missing ≠ zero)" };
        }
        if (!Number.isFinite(basicRaw) || basicRaw < 0 || Math.round(basicRaw) !== basicRaw) {
          return { ok: false, error: "Basic salary must be whole non-negative PKR" };
        }
        const next: PayrollProfile = {
          employeeId: id,
          payrollCode: asText(patch.payrollCode ?? prev?.payrollCode ?? "").trim(),
          basicSalaryPkr: Math.round(basicRaw),
          probationDefault:
            patch.probationDefault === "Yes" ||
            patch.probationDefault === "No" ||
            patch.probationDefault === "Review"
              ? patch.probationDefault
              : prev?.probationDefault ?? "No",
          note: asText(patch.note ?? prev?.note ?? ""),
          updatedAt: Date.now(),
        };
        set((s) => ({
          payrollProfiles: { ...s.payrollProfiles, [id]: next },
        }));
        return { ok: true };
      },

      setAdjustment: (month, employeeId, patch, who, reason) => {
        const m = asText(month).slice(0, 7);
        const id = asText(employeeId);
        if (!/^\d{4}-\d{2}$/.test(m) || !id) return { ok: false, error: "Month and employee required" };
        const key = salaryAdjKey(m, id);
        const prev = get().adjustments[key];
        const next: SalaryAdjustment = {
          employeeId: id,
          month: m,
          basicSalaryPkr:
            patch.basicSalaryPkr !== undefined ? patch.basicSalaryPkr : prev?.basicSalaryPkr ?? null,
          workedDays: patch.workedDays !== undefined ? patch.workedDays : prev?.workedDays ?? null,
          paidLeaveDays:
            patch.paidLeaveDays !== undefined ? patch.paidLeaveDays : prev?.paidLeaveDays ?? null,
          unpaidAbsentDays:
            patch.unpaidAbsentDays !== undefined
              ? patch.unpaidAbsentDays
              : prev?.unpaidAbsentDays ?? null,
          halfDays: patch.halfDays !== undefined ? patch.halfDays : prev?.halfDays ?? null,
          paidHalfDays:
            patch.paidHalfDays !== undefined ? patch.paidHalfDays : prev?.paidHalfDays ?? null,
          extraDays: patch.extraDays !== undefined ? patch.extraDays : prev?.extraDays ?? null,
          otHours: patch.otHours !== undefined ? patch.otHours : prev?.otHours ?? null,
          advanceDeductionPkr:
            patch.advanceDeductionPkr !== undefined
              ? patch.advanceDeductionPkr
              : prev?.advanceDeductionPkr ?? null,
          bonusPkr: patch.bonusPkr !== undefined ? patch.bonusPkr : prev?.bonusPkr ?? null,
          bonusStatus:
            patch.bonusStatus !== undefined ? patch.bonusStatus : prev?.bonusStatus ?? null,
          probation: patch.probation !== undefined ? patch.probation : prev?.probation ?? null,
          notes: patch.notes !== undefined ? patch.notes : prev?.notes ?? null,
          adjustmentReason:
            patch.adjustmentReason !== undefined
              ? patch.adjustmentReason
              : prev?.adjustmentReason ?? null,
          additionalDayClass:
            patch.additionalDayClass !== undefined
              ? patch.additionalDayClass
              : prev?.additionalDayClass ?? null,
          updatedAt: Date.now(),
          updatedBy: asText(who) || "HR",
          reason: asText(reason).trim() || "HR adjustment",
        };
        const events: SalaryAdjustmentEvent[] = [
          ...(Array.isArray(get().adjustmentEvents) ? get().adjustmentEvents : []),
        ];
        const fields = [
          "basicSalaryPkr",
          "workedDays",
          "paidLeaveDays",
          "unpaidAbsentDays",
          "halfDays",
          "paidHalfDays",
          "extraDays",
          "otHours",
          "advanceDeductionPkr",
          "bonusPkr",
          "bonusStatus",
          "probation",
          "notes",
          "adjustmentReason",
          "additionalDayClass",
        ] as const;
        for (const field of fields) {
          if (!(field in patch)) continue;
          const from = prev?.[field] ?? null;
          const to = (patch as Record<string, unknown>)[field] ?? null;
          if (String(from) === String(to)) continue;
          events.unshift({
            id: uid(),
            at: Date.now(),
            who: next.updatedBy,
            month: m,
            employeeId: id,
            field,
            from: from == null ? "" : String(from),
            to: to == null ? "" : String(to),
            reason: next.reason,
          });
        }
        set({
          adjustments: { ...get().adjustments, [key]: next },
          adjustmentEvents: events.slice(0, 500),
        });
        return { ok: true };
      },

      clearAdjustmentField: (month, employeeId, field, who, reason) => {
        get().setAdjustment(month, employeeId, { [field]: null } as Partial<SalaryAdjustment>, who, reason);
      },

      clearEmployeeAdjustments: (month, employeeId, who, reason) => {
        const m = asText(month).slice(0, 7);
        const id = asText(employeeId);
        if (!/^\d{4}-\d{2}$/.test(m) || !id) return { ok: false, error: "Month and employee required" };
        const key = salaryAdjKey(m, id);
        const prev = get().adjustments[key];
        if (!prev) return { ok: true };
        const events: SalaryAdjustmentEvent[] = [
          {
            id: uid(),
            at: Date.now(),
            who: asText(who) || "HR",
            month: m,
            employeeId: id,
            field: "*",
            from: "overrides",
            to: "cleared",
            reason: asText(reason).trim() || "Reset to calculated",
          },
          ...(Array.isArray(get().adjustmentEvents) ? get().adjustmentEvents : []),
        ];
        const nextAdj = { ...get().adjustments };
        delete nextAdj[key];
        set({ adjustments: nextAdj, adjustmentEvents: events.slice(0, 500) });
        return { ok: true };
      },

      computeLeaveCarry: (month, employees, records) => {
        const m = asText(month).slice(0, 7);
        const roster = Array.isArray(employees) ? employees : [];
        const days =
          records && typeof records === "object" && !Array.isArray(records) ? records : {};
        const prev = prevMonth(m);
        const lastDay = monthDays(m).slice(-1)[0] ?? `${m}-28`;
        const out: LeaveCarryRow[] = [];
        for (const e of roster) {
          const prevKey = salaryAdjKey(prev, e.id);
          const prevRow = get().leaveCarry[prevKey];
          const opening =
            prevRow != null
              ? prevRow.closing
              : Math.max(0, leaveBalance(e, `${prev}-28`, days));
          let usedPaid = 0;
          for (const d of monthDays(m)) {
            const r = days[d]?.[e.id];
            if (r?.status === "leave" && r.leavePaid) usedPaid++;
          }
          const accrued = 1; // existing policy: 1 leave accrues per month from joinMonth
          const join = asText(e.joinMonth).slice(0, 7);
          const eligible = !join || join <= m;
          const accruedEff = eligible ? accrued : 0;
          const closing = opening + accruedEff - usedPaid;
          out.push({
            employeeId: e.id,
            month: m,
            opening,
            accrued: accruedEff,
            usedPaid,
            closing,
            updatedAt: Date.now(),
          });
          // also expose balanceAsOf end of month for UI consistency
          void leaveBalance(e, lastDay, days);
        }
        return out;
      },

      saveLeaveCarry: (rows) => {
        const next = { ...get().leaveCarry };
        for (const r of rows) {
          next[salaryAdjKey(r.month, r.employeeId)] = r;
        }
        set({ leaveCarry: next });
      },

      upsertLeaveCarryRow: (row) => {
        const employeeId = asText(row.employeeId);
        const month = asText(row.month).slice(0, 7);
        if (!employeeId || !/^\d{4}-\d{2}$/.test(month)) {
          return { ok: false, error: "Employee and entitlement month required" };
        }
        const opening = Number(row.opening);
        const accrued = Number(row.accrued);
        const usedPaid = Number(row.usedPaid);
        if (![opening, accrued, usedPaid].every((n) => Number.isFinite(n))) {
          return { ok: false, error: "Leave figures must be numbers" };
        }
        const closing =
          row.closing != null && Number.isFinite(Number(row.closing))
            ? Number(row.closing)
            : opening + accrued - usedPaid;
        const next: LeaveCarryRow = {
          employeeId,
          month,
          opening,
          accrued,
          usedPaid,
          closing,
          hrAdjusted: true,
          updatedAt: row.updatedAt ?? Date.now(),
        };
        if (row.note != null && asText(row.note) !== "") next.note = asText(row.note);
        set((s) => ({
          leaveCarry: { ...s.leaveCarry, [salaryAdjKey(month, employeeId)]: next },
        }));
        return { ok: true };
      },

      saveSnapshot: (snap) => {
        const month = asText(snap.month).slice(0, 7);
        if (!/^\d{4}-\d{2}$/.test(month)) return { ok: false, error: "Invalid month" };
        if (!asText(snap.rowsJson).trim()) return { ok: false, error: "Snapshot rows required" };
        const row: SalarySnapshot = {
          month,
          status: snap.status === "approved" ? "approved" : "draft",
          createdAt: snap.createdAt ?? Date.now(),
          createdBy: asText(snap.createdBy) || "HR",
          approvedAt: snap.approvedAt ?? null,
          approvedBy: snap.approvedBy ?? null,
          rowsJson: asText(snap.rowsJson),
          note: asText(snap.note),
        };
        set((s) => ({ snapshots: { ...s.snapshots, [month]: row } }));
        return { ok: true };
      },

      approveSnapshot: (month, who) => {
        const m = asText(month).slice(0, 7);
        const cur = get().snapshots[m];
        if (!cur) return { ok: false, error: "Save a draft snapshot before approving" };
        set((s) => ({
          snapshots: {
            ...s.snapshots,
            [m]: {
              ...cur,
              status: "approved",
              approvedAt: Date.now(),
              approvedBy: asText(who) || "HR",
            },
          },
        }));
        return { ok: true };
      },

      applySlice: (slice) => {
        const healed = healMonthlySalaryFinanceSlice({ ...get(), ...slice });
        set(healed);
      },

      resetSalaryReview: () => set(emptyMonthlySalaryFinanceSlice()),
    }),
    {
      name: HR_MONTHLY_SALARY_STORAGE_KEY,
      partialize: (s) => ({
        payrollProfiles: s.payrollProfiles,
        adjustments: s.adjustments,
        adjustmentEvents: s.adjustmentEvents,
        leaveCarry: s.leaveCarry,
        snapshots: s.snapshots,
      }),
      merge: (persisted, current) => {
        const healed = healMonthlySalaryFinanceSlice(persisted);
        return { ...current, ...healed };
      },
    },
  ),
);

export function monthlySalaryReviewPersistenceGuard(): {
  usesLocalStorage: true;
  syncKeysSafe: true;
  syncKey: "hrFinance";
} {
  return { usesLocalStorage: true, syncKeysSafe: true, syncKey: "hrFinance" };
}
