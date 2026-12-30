/**
 * Durable Admin finance slice for Lovable Cloud `app_state.data.hrFinance`.
 *
 * Code-only JSON evolution (no SQL migration). Never stores full IBAN / accountRef —
 * masked banking only. Synthetic MOCK chrome stays in employee-finance-mock.
 */
import type {
  BankingAccountMasked,
  EmployeeDirectoryMeta,
  SalaryPaymentEvent,
  SalaryPaymentRecord,
} from "./employee-finance-types";
import type { BonusRecord } from "./bonus-store";
import type {
  CompanyOffEvent,
  CompanyOffOutcomeRow,
  CompOffCredit,
  HolidayExtraPayRow,
} from "./company-off-store";
import type {
  ExpenseAuditEvent,
  ExpenseBudget,
  ExpenseCategory,
  ExpenseRecord,
  ExpenseTemplate,
} from "./expenses-types";
import { defaultExpenseCategories } from "./expenses-logic";
import type { HrAuditEvent } from "./hr-audit-history";
import { normalizeHrAuditEvent } from "./hr-audit-history";
import type { OtApprovalRow } from "./ot-approval";
import { asPayrollPolicy, DEFAULT_PAYROLL_POLICY, type PayrollPolicy } from "./payroll-policy";
import {
  emptyMonthlySalaryFinanceSlice,
  type MonthlySalaryFinanceSlice,
} from "./monthly-salary-types";
import { healMonthlySalaryFinanceSlice } from "./monthly-salary-review-store";

export const HR_FINANCE_SYNC_KEY = "hrFinance" as const;

export type HrFinanceExpensesSlice = {
  categories: ExpenseCategory[];
  expenses: ExpenseRecord[];
  templates: ExpenseTemplate[];
  budgets: ExpenseBudget[];
  audit: ExpenseAuditEvent[];
};

export type HrFinanceBlob = {
  version: 1;
  meta: Record<string, EmployeeDirectoryMeta>;
  /** Masked only — never accountRef / full IBAN. */
  banking: BankingAccountMasked[];
  payments: SalaryPaymentRecord[];
  events: SalaryPaymentEvent[];
  otApprovals: Record<string, OtApprovalRow>;
  bonuses: BonusRecord[];
  payrollPolicy: PayrollPolicy;
  expenses: HrFinanceExpensesSlice;
  hrAudit: HrAuditEvent[];
  /** Company Paid Off / Comp Off / Extra holiday pay (salary daily rate). */
  companyOff: {
    events: CompanyOffEvent[];
    credits: CompOffCredit[];
    extraPays: HolidayExtraPayRow[];
    outcomes: CompanyOffOutcomeRow[];
  };
  /** Monthly Salary Review — profiles, adjustments, leave carry, snapshots (additive JSON). */
  monthlySalary: MonthlySalaryFinanceSlice;
};

const asArr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const asObj = <T extends object>(v: unknown): T | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as T) : null;
const asText = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : String(v));

function stripBanking(raw: unknown): BankingAccountMasked[] {
  return asArr<Record<string, unknown>>(raw)
    .filter((b) => b && typeof b === "object")
    .map((b) => {
      const other = asText(b.otherLabel).trim();
      // Rebuild masked row only — never copy accountRef / full IBAN.
      const masked: BankingAccountMasked = {
        id: asText(b.id) || Math.random().toString(36).slice(2, 10),
        employeeId: asText(b.employeeId),
        institutionId: asText(b.institutionId),
        ...(other ? { otherLabel: other } : {}),
        accountTitle: asText(b.accountTitle),
        accountLast4: asText(b.accountLast4).slice(-4) || "????",
        isIban: Boolean(b.isIban),
        effectiveFrom: asText(b.effectiveFrom).slice(0, 10),
        supersededAt: b.supersededAt != null ? asText(b.supersededAt).slice(0, 10) : null,
        note: asText(b.note),
      };
      return masked;
    });
}

function healMeta(raw: unknown): Record<string, EmployeeDirectoryMeta> {
  const src = asObj<Record<string, unknown>>(raw) ?? {};
  const out: Record<string, EmployeeDirectoryMeta> = {};
  for (const [id, row] of Object.entries(src)) {
    if (!row || typeof row !== "object" || Array.isArray(row)) continue;
    const r = row as Partial<EmployeeDirectoryMeta>;
    const status =
      r.status === "active" || r.status === "inactive" || r.status === "leave"
        ? r.status
        : "active";
    out[asText(id) || id] = {
      employeeId: asText(r.employeeId) || asText(id) || id,
      status,
      joiningDate: r.joiningDate != null ? asText(r.joiningDate).slice(0, 10) : null,
      designation: r.designation != null ? asText(r.designation) : null,
      deactivatedAt: r.deactivatedAt != null ? asText(r.deactivatedAt).slice(0, 10) : null,
      reactivatedAt: r.reactivatedAt != null ? asText(r.reactivatedAt).slice(0, 10) : null,
    };
  }
  return out;
}

function healOt(raw: unknown): Record<string, OtApprovalRow> {
  const src = asObj<Record<string, unknown>>(raw) ?? {};
  const out: Record<string, OtApprovalRow> = {};
  for (const [id, row] of Object.entries(src)) {
    if (!row || typeof row !== "object" || Array.isArray(row)) continue;
    const r = row as Partial<OtApprovalRow>;
    const kind = r.kind === "additional_day" ? "additional_day" : "overtime";
    const status = r.status === "approved" || r.status === "rejected" ? r.status : "pending";
    const source = r.source === "manual" ? "manual" : "auto";
    const category =
      r.category === "ordinary_additional_day" ||
      r.category === "holiday_available" ||
      r.category === "used_comp_off" ||
      r.category === "converted_extra_paid" ||
      r.category === "overtime"
        ? r.category
        : kind === "additional_day"
          ? "ordinary_additional_day"
          : "overtime";
    out[asText(id) || id] = {
      id: asText(r.id) || asText(id) || id,
      employeeId: asText(r.employeeId),
      date: asText(r.date).slice(0, 10),
      kind,
      minutes:
        typeof r.minutes === "number" && Number.isFinite(r.minutes)
          ? r.minutes
          : Number(r.minutes) || 0,
      status,
      note: asText(r.note),
      decidedAt:
        r.decidedAt == null
          ? null
          : typeof r.decidedAt === "number" && Number.isFinite(r.decidedAt)
            ? r.decidedAt
            : Number(r.decidedAt) || null,
      source,
      payable: r.payable !== false && category !== "used_comp_off" && category !== "holiday_available",
      category,
      ...(r.audit != null ? { audit: asText(r.audit) } : {}),
    };
  }
  return out;
}

export function emptyHrFinanceBlob(): HrFinanceBlob {
  return {
    version: 1,
    meta: {},
    banking: [],
    payments: [],
    events: [],
    otApprovals: {},
    bonuses: [],
    payrollPolicy: { ...DEFAULT_PAYROLL_POLICY },
    expenses: {
      categories: defaultExpenseCategories(),
      expenses: [],
      templates: [],
      budgets: [],
      audit: [],
    },
    hrAudit: [],
    companyOff: { events: [], credits: [], extraPays: [], outcomes: [] },
    monthlySalary: emptyMonthlySalaryFinanceSlice(),
  };
}

/** Coerce cloud/local finance payload — never keep accountRef. */
export function healHrFinanceBlob(raw: unknown): HrFinanceBlob {
  const base = emptyHrFinanceBlob();
  const o = asObj<Record<string, unknown>>(raw);
  if (!o) return base;
  const exp = asObj<Record<string, unknown>>(o.expenses);
  return {
    version: 1,
    meta: healMeta(o.meta),
    banking: stripBanking(o.banking),
    payments: asArr<SalaryPaymentRecord>(o.payments).filter((p) => p && typeof p === "object"),
    events: asArr<SalaryPaymentEvent>(o.events).filter((e) => e && typeof e === "object"),
    otApprovals: healOt(o.otApprovals),
    bonuses: asArr<BonusRecord>(o.bonuses).filter((b) => b && typeof b === "object"),
    payrollPolicy: asPayrollPolicy(o.payrollPolicy),
    expenses: {
      categories: asArr<ExpenseCategory>(exp?.categories).length
        ? asArr<ExpenseCategory>(exp?.categories)
        : defaultExpenseCategories(),
      expenses: asArr<ExpenseRecord>(exp?.expenses),
      templates: asArr<ExpenseTemplate>(exp?.templates),
      budgets: asArr<ExpenseBudget>(exp?.budgets),
      audit: asArr<ExpenseAuditEvent>(exp?.audit),
    },
    hrAudit: asArr<unknown>(o.hrAudit)
      .map((e) => normalizeHrAuditEvent(e))
      .filter((e): e is HrAuditEvent => !!e),
    companyOff: (() => {
      const co = asObj<Record<string, unknown>>(o.companyOff) ?? {};
      const events = asArr<Record<string, unknown>>(co.events)
        .filter((e) => e && typeof e === "object")
        .map((e): CompanyOffEvent => {
          const eligible = Array.isArray(e.eligibleEmployeeIds)
            ? (e.eligibleEmployeeIds as unknown[]).map((x) => asText(x)).filter(Boolean)
            : null;
          return {
            id: asText(e.id),
            date: asText(e.date).slice(0, 10),
            title: asText(e.title) || "Company Paid Off",
            note: asText(e.note),
            replacementWindowEnd: e.replacementWindowEnd
              ? asText(e.replacementWindowEnd).slice(0, 10)
              : null,
            eligibleEmployeeIds: eligible && eligible.length ? eligible : null,
            ...(Array.isArray(e.departmentIds) ? { departmentIds: e.departmentIds.map(asText).filter(Boolean) } : {}),
            createdAt:
              typeof e.createdAt === "number" && Number.isFinite(e.createdAt) ? e.createdAt : 0,
            createdBy: asText(e.createdBy) || "HR",
          };
        });
      const credits = asArr<Record<string, unknown>>(co.credits)
        .filter((c) => c && typeof c === "object")
        .map((c): CompOffCredit => {
          const status =
            c.status === "used" || c.status === "converted" || c.status === "available"
              ? c.status
              : "available";
          return {
            id: asText(c.id),
            employeeId: asText(c.employeeId),
            sourceEventId: asText(c.sourceEventId),
            sourceDate: asText(c.sourceDate).slice(0, 10),
            status,
            usedOnDate: c.usedOnDate != null ? asText(c.usedOnDate).slice(0, 10) : null,
            convertedExtraPayId:
              c.convertedExtraPayId != null ? asText(c.convertedExtraPayId) : null,
            updatedAt:
              typeof c.updatedAt === "number" && Number.isFinite(c.updatedAt) ? c.updatedAt : 0,
          };
        });
      return {
        events,
        credits,
        extraPays: asArr<HolidayExtraPayRow>(co.extraPays).filter(
          (e) => e && typeof e === "object",
        ),
        outcomes: asArr<CompanyOffOutcomeRow>(co.outcomes).filter(
          (e) => e && typeof e === "object",
        ),
      };
    })(),
    monthlySalary: healMonthlySalaryFinanceSlice(o.monthlySalary),
  };
}
