/**
 * Compose / apply `hrFinance` for Admin cloud sync + backup.
 * Bridges live finance, OT approvals, bonuses, payroll policy, expenses, audit.
 */
import { useBonusStore } from "./bonus-store";
import { useCompanyOffStore } from "./company-off-store";
import { useEmployeeFinanceLive } from "./employee-finance-live";
import { useExpensesStore } from "./expenses-store";
import { defaultExpenseCategories } from "./expenses-logic";
import { useHrAuditHistory } from "./hr-audit-history";
import {
  emptyHrFinanceBlob,
  healHrFinanceBlob,
  HR_FINANCE_SYNC_KEY,
  type HrFinanceBlob,
} from "./hr-finance-blob";
import { useOtApprovalStore } from "./ot-approval";
import { usePayrollPolicyStore } from "./payroll-policy";
import { useMonthlySalaryReviewStore } from "./monthly-salary-review-store";

export { HR_FINANCE_SYNC_KEY };

export function exportHrFinanceBlob(): HrFinanceBlob {
  const live = useEmployeeFinanceLive.getState();
  const expenses = useExpensesStore.getState();
  const salary = useMonthlySalaryReviewStore.getState();
  return healHrFinanceBlob({
    version: 1,
    meta: live.meta,
    banking: live.banking,
    payments: live.payments,
    events: live.events,
    otApprovals: useOtApprovalStore.getState().rows,
    bonuses: useBonusStore.getState().bonuses,
    payrollPolicy: usePayrollPolicyStore.getState().policy,
    expenses: {
      categories: Array.isArray(expenses.categories) ? expenses.categories : defaultExpenseCategories(),
      expenses: Array.isArray(expenses.expenses) ? expenses.expenses : [],
      templates: Array.isArray(expenses.templates) ? expenses.templates : [],
      budgets: Array.isArray(expenses.budgets) ? expenses.budgets : [],
      audit: Array.isArray(expenses.audit) ? expenses.audit : [],
    },
    hrAudit: useHrAuditHistory.getState().events,
    companyOff: {
      events: useCompanyOffStore.getState().events,
      credits: useCompanyOffStore.getState().credits,
      extraPays: useCompanyOffStore.getState().extraPays,
      outcomes: useCompanyOffStore.getState().outcomes,
    },
    monthlySalary: {
      payrollProfiles: salary.payrollProfiles,
      adjustments: salary.adjustments,
      adjustmentEvents: salary.adjustmentEvents,
      leaveCarry: salary.leaveCarry,
      snapshots: salary.snapshots,
    },
  });
}

export function importHrFinanceBlob(raw: unknown): void {
  const blob = healHrFinanceBlob(raw ?? emptyHrFinanceBlob());
  useEmployeeFinanceLive.getState().applyBlobSlice({
    meta: blob.meta,
    banking: blob.banking,
    payments: blob.payments,
    events: blob.events,
  });
  useOtApprovalStore.setState({ rows: blob.otApprovals });
  useBonusStore.setState({ bonuses: blob.bonuses });
  usePayrollPolicyStore.setState({ policy: blob.payrollPolicy });
  useExpensesStore.setState({
    categories: blob.expenses.categories.length
      ? blob.expenses.categories
      : defaultExpenseCategories(),
    expenses: blob.expenses.expenses,
    templates: blob.expenses.templates,
    budgets: blob.expenses.budgets,
    audit: blob.expenses.audit,
  });
  useHrAuditHistory.setState({ events: blob.hrAudit });
  useCompanyOffStore.setState({
    events: blob.companyOff.events,
    credits: blob.companyOff.credits,
    extraPays: blob.companyOff.extraPays,
    outcomes: blob.companyOff.outcomes,
  });
  useMonthlySalaryReviewStore.getState().applySlice(blob.monthlySalary);
}

type Unsub = () => void;

/** Notify when any finance-related store mutates (for cloud push debounce). */
export function subscribeHrFinance(listener: () => void): Unsub {
  const unsubs = [
    useEmployeeFinanceLive.subscribe(listener),
    useOtApprovalStore.subscribe(listener),
    useBonusStore.subscribe(listener),
    usePayrollPolicyStore.subscribe(listener),
    useExpensesStore.subscribe(listener),
    useHrAuditHistory.subscribe(listener),
    useCompanyOffStore.subscribe(listener),
    useMonthlySalaryReviewStore.subscribe(listener),
  ];
  return () => unsubs.forEach((u) => u());
}
