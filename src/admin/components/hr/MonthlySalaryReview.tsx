/**
 * Monthly Salary Review — live attendance draft, HR adjustments + audit,
 * leave carry-forward, validation, snapshot, Excel download (template + Unpaid/Absent).
 * Full-edit UX: Review grid keeps its look; Adjust opens a report/sheet-style panel
 * with all Adjust options plus hire/bank context from existing finance stores.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useApp } from "@/admin/lib/store";
import {
  BONUS_STATUS_OPTIONS,
  PROBATION_OPTIONS,
  buildMonthlySalaryModel,
  type AdditionalDayClass,
  type BonusStatus,
  type MonthlySalaryRow,
  type ProbationFlag,
} from "@/admin/lib/monthly-salary-model";
import { downloadMonthlySalaryExcel } from "@/admin/lib/monthly-salary-excel";
import {
  salaryValidationBlocksExport,
  validateMonthlySalaryRows,
} from "@/admin/lib/monthly-salary-validation";
import { useMonthlySalaryReviewStore } from "@/admin/lib/monthly-salary-review-store";
import { salaryAdjKey } from "@/admin/lib/monthly-salary-types";
import { useBonusStore } from "@/admin/lib/bonus-store";
import { useEmployeeFinanceLive } from "@/admin/lib/employee-finance-live";
import { useEmployeeFinanceMock } from "@/admin/lib/employee-finance-mock";
import { shouldShowFinanceMockUi } from "@/admin/lib/employee-finance-mode";
import {
  BANK_PROFILE_LABEL,
  type BankProfileCompleteness,
} from "@/admin/lib/employee-finance-types";
import { institutionDisplayLabel } from "@/admin/lib/pk-payment-institutions";
import { asPayrollPolicy, usePayrollPolicyStore } from "@/admin/lib/payroll-policy";
import { useHrAuditHistory } from "@/admin/lib/hr-audit-history";
import { computeSalaryTotals } from "@/admin/lib/monthly-salary-resolve";
import { shiftYearMonth } from "@/admin/lib/admin-date-nav";
import { useAdminNav } from "@/admin/lib/admin-nav";
import { useWorkDate } from "@/admin/lib/workdate";
import {
  firstUnpaidOrAbsentDay,
  loadSalaryReviewMonth,
  saveSalaryReviewMonth,
} from "@/admin/lib/salary-review-prefs";
import { SectionTitle, todayStr } from "./common";

type SalaryRowFilter = "all" | "missing_salary" | "bank_incomplete" | "probation" | "adjusted";

const asText = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : String(v));

const ADDL_CLASS_OPTIONS: AdditionalDayClass[] = [
  "ordinary",
  "sunday",
  "holiday_extra",
  "mixed",
  "none",
];

type AdjustDraft = {
  basicSalaryPkr: string;
  workedDays: string;
  paidLeaveDays: string;
  unpaidAbsentDays: string;
  paidHalfDays: string;
  unpaidHalfDays: string;
  extraDays: string;
  additionalDayClass: AdditionalDayClass;
  otHours: string;
  advanceDeductionPkr: string;
  bonusPkr: string;
  bonusStatus: BonusStatus;
  probation: ProbationFlag;
  payrollCode: string;
  notes: string;
  adjustmentReason: string;
  leaveOpening: string;
  leaveAccrued: string;
  leaveUsed: string;
  leaveEntitlementMonth: string;
  /** Finance directory hire date (YYYY-MM-DD). */
  joiningDate: string;
  /** Team leave-accrual join month (YYYY-MM). */
  joinMonth: string;
  designation: string;
};

function draftFromRow(
  row: MonthlySalaryRow,
  salaryMonth: string,
  extras: { joiningDate: string; joinMonth: string; designation: string },
): AdjustDraft {
  return {
    basicSalaryPkr: row.basicSalaryMissing ? "" : String(row.basicSalaryPkr),
    workedDays: String(row.workedDays),
    paidLeaveDays: String(row.paidLeaveDays),
    unpaidAbsentDays: String(row.unpaidAbsentDays),
    paidHalfDays: String(row.paidHalfDays),
    unpaidHalfDays: String(row.halfDays),
    extraDays: String(row.extraDays),
    additionalDayClass: row.additionalDayClass,
    otHours: String(row.otHours),
    advanceDeductionPkr: String(row.advanceDeductionPkr),
    bonusPkr: String(row.bonusPkr),
    bonusStatus: row.bonusStatus,
    probation: row.probation,
    payrollCode: row.displayId,
    notes: row.notes,
    adjustmentReason: row.adjustmentReason || "",
    leaveOpening: row.leaveOpening != null ? String(row.leaveOpening) : "",
    leaveAccrued: row.leaveAccrued != null ? String(row.leaveAccrued) : "",
    leaveUsed: row.leaveUsed != null ? String(row.leaveUsed) : "",
    leaveEntitlementMonth: salaryMonth,
    joiningDate: extras.joiningDate,
    joinMonth: extras.joinMonth,
    designation: extras.designation,
  };
}

function parseNonNeg(raw: string): number | null {
  const t = raw.trim();
  if (t === "") return null;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0) return NaN;
  return n;
}

function formatPkr(n: number | null | undefined) {
  if (n == null || !Number.isFinite(n)) return "—";
  return Math.round(n).toLocaleString();
}

function sourceLabel(row: MonthlySalaryRow) {
  switch (row.basicSalarySource) {
    case "payment":
      return "Salary Pay";
    case "profile":
      return "Payroll profile";
    case "prior_payment":
      return `Prior Salary Pay (${row.basicSalarySourceMonth || "?"})`;
    case "adjustment":
      return "HR adjustment";
    default:
      return "Missing";
  }
}

function Field({
  label,
  calculated,
  children,
}: {
  label: string;
  calculated?: string;
  children: ReactNode;
}) {
  return (
    <label className="block space-y-1 text-sm">
      <span className="font-semibold text-foreground">{label}</span>
      {calculated != null && (
        <span className="block text-xs text-muted-foreground">Calculated: {calculated}</span>
      )}
      {children}
    </label>
  );
}

function SheetSection({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <section
      className="space-y-3 rounded-md border border-border bg-muted/20 p-3"
      data-testid="monthly-salary-sheet-section"
    >
      <div>
        <h4 className="text-sm font-bold tracking-tight">{title}</h4>
        {subtitle ? <p className="text-xs text-muted-foreground">{subtitle}</p> : null}
      </div>
      {children}
    </section>
  );
}

export function MonthlySalaryReview() {
  const s = useApp();
  const updateEmployee = useApp((st) => st.updateEmployee);
  const employees = Array.isArray(s.employees) ? s.employees : [];
  const depts = Array.isArray(s.depts) ? s.depts : [];
  const records =
    s.records && typeof s.records === "object" && !Array.isArray(s.records) ? s.records : {};
  const perf = s.perf && typeof s.perf === "object" && !Array.isArray(s.perf) ? s.perf : {};
  const data = { depts, employees, records, perf, settings: s.settings };

  const showFinanceMock = shouldShowFinanceMockUi();
  const livePayments = useEmployeeFinanceLive((st) => st.payments);
  const mockPayments = useEmployeeFinanceMock((st) => st.payments);
  const liveMeta = useEmployeeFinanceLive((st) => st.meta);
  const mockMeta = useEmployeeFinanceMock((st) => st.meta);
  const liveBanking = useEmployeeFinanceLive((st) => st.banking);
  const mockBanking = useEmployeeFinanceMock((st) => st.banking);
  const bonuses = useBonusStore((st) => (Array.isArray(st.bonuses) ? st.bonuses : []));
  const policy = asPayrollPolicy(usePayrollPolicyStore((st) => st.policy));

  const profiles = useMonthlySalaryReviewStore((st) => st.payrollProfiles);
  const adjustments = useMonthlySalaryReviewStore((st) => st.adjustments);
  const leaveCarry = useMonthlySalaryReviewStore((st) => st.leaveCarry);
  const snapshots = useMonthlySalaryReviewStore((st) => st.snapshots);
  const events = useMonthlySalaryReviewStore((st) => st.adjustmentEvents);
  const setAdjustment = useMonthlySalaryReviewStore((st) => st.setAdjustment);
  const clearEmployeeAdjustments = useMonthlySalaryReviewStore((st) => st.clearEmployeeAdjustments);
  const upsertProfile = useMonthlySalaryReviewStore((st) => st.upsertProfile);
  const computeLeaveCarry = useMonthlySalaryReviewStore((st) => st.computeLeaveCarry);
  const saveLeaveCarry = useMonthlySalaryReviewStore((st) => st.saveLeaveCarry);
  const upsertLeaveCarryRow = useMonthlySalaryReviewStore((st) => st.upsertLeaveCarryRow);
  const saveSnapshot = useMonthlySalaryReviewStore((st) => st.saveSnapshot);
  const approveSnapshot = useMonthlySalaryReviewStore((st) => st.approveSnapshot);
  const recordAudit = useHrAuditHistory((st) => st.record);
  const requestAttendance = useAdminNav((s) => s.requestAttendance);
  const setWorkDate = useWorkDate((s) => s.setDate);

  const [month, setMonth] = useState(() => loadSalaryReviewMonth(todayStr().slice(0, 7)));
  const [msg, setMsg] = useState("");
  const [editId, setEditId] = useState<string | null>(null);
  const [draft, setDraft] = useState<AdjustDraft | null>(null);
  const [focusField, setFocusField] = useState<string | null>(null);
  const [rowFilter, setRowFilter] = useState<SalaryRowFilter>("all");

  useEffect(() => {
    saveSalaryReviewMonth(month);
  }, [month]);

  const meta = showFinanceMock ? mockMeta : liveMeta;
  const financeApi = showFinanceMock
    ? useEmployeeFinanceMock.getState()
    : useEmployeeFinanceLive.getState();

  const employeeExtras = (employeeId: string) => {
    const emp = employees.find((e) => e.id === employeeId);
    const m = meta && typeof meta === "object" && !Array.isArray(meta) ? meta[employeeId] : undefined;
    return {
      joiningDate: m?.joiningDate ? asText(m.joiningDate).slice(0, 10) : "",
      joinMonth: emp?.joinMonth ? asText(emp.joinMonth).slice(0, 7) : "",
      designation: m?.designation ? asText(m.designation) : "",
    };
  };

  const currentBank = (employeeId: string) => {
    // Re-read from store so mock/live banking updates re-render via liveBanking/mockBanking deps.
    void liveBanking;
    void mockBanking;
    return financeApi.currentBanking(employeeId);
  };

  const bankStatus = (employeeId: string): BankProfileCompleteness =>
    currentBank(employeeId) ? "complete" : "missing";

  const model = useMemo(() => {
    const paymentsRaw = showFinanceMock ? mockPayments : livePayments;
    const payments = Array.isArray(paymentsRaw) ? paymentsRaw : [];
    const metaRaw = showFinanceMock ? mockMeta : liveMeta;
    const metaSafe = metaRaw && typeof metaRaw === "object" && !Array.isArray(metaRaw) ? metaRaw : {};
    return buildMonthlySalaryModel(data, month, {
      payments,
      bonuses,
      meta: metaSafe,
      policy,
      payrollProfiles: profiles,
      adjustments,
      leaveCarry,
    });
  }, [
    data,
    month,
    showFinanceMock,
    mockPayments,
    livePayments,
    mockMeta,
    liveMeta,
    bonuses,
    policy,
    profiles,
    adjustments,
    leaveCarry,
  ]);

  const issues = useMemo(
    () => validateMonthlySalaryRows(model.rows, model.rateDays),
    [model.rows, model.rateDays],
  );
  const issueByEmp = useMemo(() => {
    const map = new Map<string, typeof issues>();
    for (const i of issues) {
      const list = map.get(i.employeeId) ?? [];
      list.push(i);
      map.set(i.employeeId, list);
    }
    return map;
  }, [issues]);
  const snap = snapshots[month];
  const monthEvents = useMemo(
    () => (Array.isArray(events) ? events : []).filter((e) => e.month === month).slice(0, 12),
    [events, month],
  );

  const editingRow = useMemo(
    () => (editId ? model.rows.find((r) => r.employeeId === editId) ?? null : null),
    [editId, model.rows],
  );
  const editingBank = editId ? currentBank(editId) : undefined;

  useEffect(() => {
    if (!editId) {
      setDraft(null);
      return;
    }
    const row = model.rows.find((r) => r.employeeId === editId);
    if (!row) {
      setEditId(null);
      setDraft(null);
      return;
    }
    setDraft(draftFromRow(row, month, employeeExtras(editId)));
    // Intentionally only when opening a different employee or month changes while open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editId, month]);

  useEffect(() => {
    if (!editId || !focusField) return;
    const el = document.querySelector<HTMLElement>(
      `[data-testid="monthly-salary-adjust-panel"] [data-focus-field="${focusField}"]`,
    );
    if (el) {
      el.focus();
      if ("select" in el && typeof (el as HTMLInputElement).select === "function") {
        (el as HTMLInputElement).select();
      }
    }
    setFocusField(null);
  }, [editId, focusField, draft]);

  const livePreview = useMemo(() => {
    if (!draft || !editingRow) return null;
    const basicRaw = draft.basicSalaryPkr.trim();
    const basic =
      basicRaw === ""
        ? editingRow.basicSalaryMissing
          ? 0
          : editingRow.basicSalaryPkr
        : Number(basicRaw);
    const worked = Number(draft.workedDays);
    const paidLeave = Number(draft.paidLeaveDays);
    const half = Number(draft.unpaidHalfDays);
    const extra = Number(draft.extraDays);
    const ot = Number(draft.otHours);
    const advance = Number(draft.advanceDeductionPkr);
    const bonus = Number(draft.bonusPkr);
    if (![basic, worked, paidLeave, half, extra, ot, advance, bonus].every(Number.isFinite)) {
      return null;
    }
    return computeSalaryTotals({
      basicSalaryPkr: basic,
      rateDays: model.rateDays,
      workedDays: worked,
      paidLeaveDays: paidLeave,
      halfDays: half,
      extraDays: extra,
      otHours: ot,
      extraDayRatePkr: model.extraDayRatePkr,
      normalShiftHours: model.normalShiftHours,
      advanceDeductionPkr: advance,
      bonusPkr: bonus,
      bonusStatus: draft.bonusStatus,
    });
  }, [draft, editingRow, model.rateDays, model.extraDayRatePkr, model.normalShiftHours]);

  const leavePreviewClosing = useMemo(() => {
    if (!draft) return null;
    const o = parseNonNeg(draft.leaveOpening);
    const a = parseNonNeg(draft.leaveAccrued);
    const u = parseNonNeg(draft.leaveUsed);
    if (o == null || a == null || u == null || [o, a, u].some((n) => Number.isNaN(n))) return null;
    return o + a - u;
  }, [draft]);

  const onRefreshLeave = () => {
    const rows = computeLeaveCarry(month, employees, records);
    saveLeaveCarry(rows);
    setMsg(`Leave carry-forward refreshed for ${month} (${rows.length} employees).`);
  };

  const exportBlocked = salaryValidationBlocksExport(issues);
  const firstBlocker = useMemo(
    () => issues.find((i) => i.severity === "error") ?? issues[0] ?? null,
    [issues],
  );

  const onDownload = () => {
    if (exportBlocked) {
      setMsg("Fix validation errors before download.");
      return;
    }
    void downloadMonthlySalaryExcel(model);
    recordAudit({
      who: "HR",
      kind: "excel_monthly_salary",
      detail: `Monthly Salary Excel from Review for ${month}`,
      month,
    });
    setMsg(`Downloaded salary Excel for ${month}.`);
  };

  const onDownloadUnpaidOnly = () => {
    if (exportBlocked) {
      setMsg("Fix validation errors before download.");
      return;
    }
    const unpaidRows = model.rows.filter((r) => r.unpaidAbsentDays > 0);
    if (!unpaidRows.length) {
      setMsg("No unpaid/absent rows this month.");
      return;
    }
    void downloadMonthlySalaryExcel(
      { ...model, rows: unpaidRows },
      `Shaheen_Unpaid_Absent_${month}.xlsx`,
    );
    recordAudit({
      who: "HR",
      kind: "excel_monthly_salary",
      detail: `Unpaid/Absent-only Excel for ${month} (${unpaidRows.length} rows)`,
      month,
    });
    setMsg(`Downloaded unpaid/absent sheet (${unpaidRows.length} rows) for ${month}.`);
  };

  const openUnpaidDaysInAttendance = (employeeId: string) => {
    const day = firstUnpaidOrAbsentDay(employeeId, month, records);
    if (day) setWorkDate(day);
    else setWorkDate(`${month}-01`);
    requestAttendance("inactive");
    setMsg(
      day
        ? `Opened Attendance for ${day} (first unpaid/absent day).`
        : `Opened Attendance · Absent for ${month} (no specific unpaid day found).`,
    );
  };

  const missingBasicRows = useMemo(
    () => model.rows.filter((r) => r.basicSalaryMissing),
    [model.rows],
  );
  const bankIncompleteRows = useMemo(
    () => model.rows.filter((r) => bankStatus(r.employeeId) === "missing"),
    // bankStatus reads live/mock banking subscribed above
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [model.rows, liveBanking, mockBanking],
  );

  const filteredRows = useMemo(() => {
    return model.rows.filter((r) => {
      if (rowFilter === "missing_salary") return r.basicSalaryMissing;
      if (rowFilter === "bank_incomplete") return bankStatus(r.employeeId) === "missing";
      if (rowFilter === "probation") return r.probation === "Yes" || r.probation === "Review";
      if (rowFilter === "adjusted") return r.hasAdjustment;
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model.rows, rowFilter, liveBanking, mockBanking]);

  const monthApproved = snap?.status === "approved";

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const t = e.target as HTMLElement | null;
      const tag = t?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || t?.isContentEditable) return;
      if (e.key.toLowerCase() !== "e") return;
      e.preventDefault();
      onDownload();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // Rebind when download eligibility inputs change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month, issues, model]);

  const onSnapshot = (approve: boolean) => {
    if (salaryValidationBlocksExport(issues)) {
      setMsg("Fix validation errors before snapshot.");
      return;
    }
    const r = saveSnapshot({
      month,
      status: "draft",
      createdBy: "HR",
      approvedAt: null,
      approvedBy: null,
      rowsJson: JSON.stringify(model.rows),
      note: draft?.adjustmentReason || "Monthly salary review",
    });
    if (!r.ok) {
      setMsg(r.error || "Snapshot failed");
      return;
    }
    if (approve) {
      const a = approveSnapshot(month, "HR");
      if (!a.ok) {
        setMsg(a.error || "Approve failed");
        return;
      }
      setMsg(`Month ${month} salary snapshot approved (Closing ≠ Paid).`);
    } else {
      setMsg(`Draft snapshot saved for ${month}.`);
    }
  };

  const openAdjust = (row: MonthlySalaryRow, field?: string) => {
    if (monthApproved) {
      setMsg("Month snapshot approved — Adjust is read-only cue (Closing ≠ Paid). Reopen snapshot to edit.");
    }
    setEditId(row.employeeId);
    setDraft(draftFromRow(row, month, employeeExtras(row.employeeId)));
    setFocusField(field ?? null);
    if (!monthApproved) setMsg("");
  };

  const jumpToFirstBlocker = () => {
    const target = firstBlocker ?? missingBasicRows[0] ?? null;
    if (!target) {
      setMsg("No blockers — export is clear.");
      return;
    }
    const empId = target.employeeId;
    const row = model.rows.find((r) => r.employeeId === empId);
    if (!row) return;
    openAdjust(row, row.basicSalaryMissing ? "basicSalaryPkr" : undefined);
    setMsg(`Opened Adjust for ${row.name} (first blocker).`);
  };

  const onCancelAdjust = () => {
    setEditId(null);
    setDraft(null);
    setFocusField(null);
  };

  const onResetCalculated = () => {
    if (!editId) return;
    clearEmployeeAdjustments(month, editId, "HR", "Reset to calculated values");
    const paymentsRaw = showFinanceMock ? mockPayments : livePayments;
    const payments = Array.isArray(paymentsRaw) ? paymentsRaw : [];
    const metaRaw = showFinanceMock ? mockMeta : liveMeta;
    const metaSafe = metaRaw && typeof metaRaw === "object" && !Array.isArray(metaRaw) ? metaRaw : {};
    const fresh = buildMonthlySalaryModel(data, month, {
      payments,
      bonuses,
      meta: metaSafe,
      policy,
      payrollProfiles: useMonthlySalaryReviewStore.getState().payrollProfiles,
      adjustments: useMonthlySalaryReviewStore.getState().adjustments,
      leaveCarry: useMonthlySalaryReviewStore.getState().leaveCarry,
    });
    const row = fresh.rows.find((r) => r.employeeId === editId);
    if (row) {
      setDraft(
        draftFromRow(row, draft?.leaveEntitlementMonth || month, {
          ...employeeExtras(editId),
          joiningDate: draft?.joiningDate ?? employeeExtras(editId).joiningDate,
          joinMonth: draft?.joinMonth ?? employeeExtras(editId).joinMonth,
          designation: draft?.designation ?? employeeExtras(editId).designation,
        }),
      );
    }
    setMsg("Reset to calculated values (overrides cleared).");
  };

  const onSaveAdjustments = () => {
    if (monthApproved) {
      setMsg("Month snapshot approved — Adjust is locked (Closing ≠ Paid).");
      return;
    }
    if (!editId || !draft || !editingRow) return;
    const reason = draft.adjustmentReason.trim() || "HR salary review";

    const basicParsed = parseNonNeg(draft.basicSalaryPkr);
    if (basicParsed !== null && Number.isNaN(basicParsed)) {
      setMsg("Basic salary must be a non-negative whole PKR amount (or blank if missing).");
      return;
    }
    if (basicParsed != null && Math.round(basicParsed) !== basicParsed) {
      setMsg("Basic salary must be whole PKR.");
      return;
    }

    const nums = {
      workedDays: parseNonNeg(draft.workedDays),
      paidLeaveDays: parseNonNeg(draft.paidLeaveDays),
      unpaidAbsentDays: parseNonNeg(draft.unpaidAbsentDays),
      paidHalfDays: parseNonNeg(draft.paidHalfDays),
      unpaidHalfDays: parseNonNeg(draft.unpaidHalfDays),
      extraDays: parseNonNeg(draft.extraDays),
      otHours: parseNonNeg(draft.otHours),
      advanceDeductionPkr: parseNonNeg(draft.advanceDeductionPkr),
      bonusPkr: parseNonNeg(draft.bonusPkr),
    };
    for (const [k, v] of Object.entries(nums)) {
      if (v != null && Number.isNaN(v)) {
        setMsg(`${k} must be a non-negative number`);
        return;
      }
    }

    const patch = {
      basicSalaryPkr: basicParsed,
      workedDays: nums.workedDays,
      paidLeaveDays: nums.paidLeaveDays,
      unpaidAbsentDays: nums.unpaidAbsentDays,
      paidHalfDays: nums.paidHalfDays,
      halfDays: nums.unpaidHalfDays,
      extraDays: nums.extraDays,
      otHours: nums.otHours,
      advanceDeductionPkr: nums.advanceDeductionPkr,
      bonusPkr: nums.bonusPkr,
      bonusStatus: draft.bonusStatus,
      probation: draft.probation,
      notes: draft.notes,
      adjustmentReason: reason,
      additionalDayClass:
        draft.additionalDayClass === "none" ? null : draft.additionalDayClass,
    };

    const adj = setAdjustment(month, editId, patch, "HR", reason);
    if (!adj.ok) {
      setMsg(adj.error || "Adjustment save failed");
      return;
    }

    // Persist EDI code on profile without wiping real basic with blank→0.
    const code = draft.payrollCode.trim();
    if (code && code !== editingRow.displayId) {
      const profilePatch: { payrollCode: string; basicSalaryPkr?: number } = { payrollCode: code };
      if (basicParsed != null && basicParsed > 0) profilePatch.basicSalaryPkr = basicParsed;
      else if (!editingRow.basicSalaryMissing && editingRow.basicSalaryPkr > 0) {
        profilePatch.basicSalaryPkr = editingRow.basicSalaryPkr;
      }
      if (profilePatch.basicSalaryPkr != null || profiles[editId]) {
        const pr = upsertProfile(editId, profilePatch);
        if (!pr.ok) {
          setMsg(pr.error || "Profile code save failed");
          return;
        }
      }
    } else if (basicParsed != null && basicParsed > 0 && editingRow.basicSalarySource === "missing") {
      const pr = upsertProfile(editId, {
        basicSalaryPkr: basicParsed,
        payrollCode: code || editingRow.displayId,
      });
      if (!pr.ok) {
        setMsg(pr.error || "Profile save failed");
        return;
      }
    }

    const leaveMonth = draft.leaveEntitlementMonth.slice(0, 7);
    const lo = parseNonNeg(draft.leaveOpening);
    const la = parseNonNeg(draft.leaveAccrued);
    const lu = parseNonNeg(draft.leaveUsed);
    const hasLeaveEdit =
      draft.leaveOpening.trim() !== "" ||
      draft.leaveAccrued.trim() !== "" ||
      draft.leaveUsed.trim() !== "";
    if (hasLeaveEdit) {
      if ([lo, la, lu].some((n) => n == null || Number.isNaN(n))) {
        setMsg("Leave opening / accrued / used must be numbers when adjusting leave.");
        return;
      }
      const existing = leaveCarry[salaryAdjKey(leaveMonth, editId)];
      if (!existing && leaveMonth !== month) {
        setMsg(
          `No leave snapshot for ${leaveMonth}. Refresh leave for that month first — do not fabricate history.`,
        );
        return;
      }
      const lr = upsertLeaveCarryRow({
        employeeId: editId,
        month: leaveMonth,
        opening: lo!,
        accrued: la!,
        usedPaid: lu!,
        closing: lo! + la! - lu!,
        note: reason,
        hrAdjusted: true,
      });
      if (!lr.ok) {
        setMsg(lr.error || "Leave save failed");
        return;
      }
    }

    // Hire / designation via existing finance meta (not a parallel salary module).
    const joining = draft.joiningDate.trim();
    if (joining) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(joining)) {
        setMsg("Joining / hire date must be YYYY-MM-DD.");
        return;
      }
      const jr = financeApi.setJoiningDate(editId, joining);
      if (!jr.ok) {
        setMsg(jr.error || "Hire date save failed");
        return;
      }
    }
    const designation = draft.designation.trim();
    const prevDesignation = employeeExtras(editId).designation;
    if (designation !== prevDesignation) {
      const dr = financeApi.setDesignation(editId, designation);
      if (!dr.ok) {
        setMsg(dr.error || "Designation save failed");
        return;
      }
    }

    // Team leave-accrual join month (attendance employee record).
    const jm = draft.joinMonth.trim().slice(0, 7);
    const emp = employees.find((e) => e.id === editId);
    if (jm && /^\d{4}-\d{2}$/.test(jm) && emp && emp.joinMonth !== jm) {
      updateEmployee(editId, { joinMonth: jm });
    }

    setEditId(null);
    setDraft(null);
    setMsg(`Adjustments saved for ${editingRow.name} (audit logged).`);
  };

  const loadLeaveForEntitlementMonth = (entitlementMonth: string) => {
    if (!editId || !draft) return;
    const key = salaryAdjKey(entitlementMonth, editId);
    const carry = leaveCarry[key];
    if (!carry) {
      setDraft({
        ...draft,
        leaveEntitlementMonth: entitlementMonth,
        leaveOpening: "",
        leaveAccrued: "",
        leaveUsed: "",
      });
      setMsg(
        `No leave carry snapshot for ${entitlementMonth}. Use Refresh leave carry-forward on that month — history is not fabricated.`,
      );
      return;
    }
    setDraft({
      ...draft,
      leaveEntitlementMonth: entitlementMonth,
      leaveOpening: String(carry.opening),
      leaveAccrued: String(carry.accrued),
      leaveUsed: String(carry.usedPaid),
    });
    setMsg("");
  };

  const editableCell = (
    row: MonthlySalaryRow,
    field: string,
    content: ReactNode,
    className = "border border-border/40 px-2 py-1",
  ) => (
    <td className={className}>
      <button
        type="button"
        className="block w-full cursor-pointer rounded-sm text-left hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        onClick={() => openAdjust(row, field)}
        aria-label={`Edit ${field} for ${row.name}`}
        title="Open salary sheet to edit"
      >
        {content}
      </button>
    </td>
  );

  return (
    <div className="relative space-y-6" data-testid="monthly-salary-review">
      <section className="admin-emp-card space-y-3">
        <SectionTitle
          title="Monthly Salary Review"
          sub="Live attendance draft with HR adjustments, leave carry-forward, validation, and Excel matching the Shaheen template (+ Unpaid/Absent column). Closing ≠ Paid. Ctrl/Cmd+E downloads Excel when clear."
          right={
            <div className="admin-toolbar gap-2">
              <button
                type="button"
                className="btn-ghost"
                onClick={() => {
                  setMonth(shiftYearMonth(month, -1));
                  setMsg("");
                }}
              >
                Prev month
              </button>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => {
                  setMonth(shiftYearMonth(month, 1));
                  setMsg("");
                }}
              >
                Next month
              </button>
              <input
                type="month"
                className="field w-auto"
                aria-label="Salary review month"
                value={asText(month)}
                onChange={(e) => {
                  setMonth(e.target.value);
                  setMsg("");
                }}
              />
            </div>
          }
        />
        {(missingBasicRows.length > 0 || bankIncompleteRows.length > 0) && (
          <div className="panel text-sm space-y-1" role="status">
            {missingBasicRows.length > 0 && (
              <p>
                <span className="font-semibold text-destructive">
                  {missingBasicRows.length} row{missingBasicRows.length === 1 ? "" : "s"} missing
                  basic salary
                </span>{" "}
                (shown as Missing — not zero).{" "}
                <button
                  type="button"
                  className="font-semibold text-primary underline"
                  onClick={() => {
                    const first = missingBasicRows[0];
                    if (!first) return;
                    setEditId(first.employeeId);
                    setDraft(draftFromRow(first, month, employeeExtras(first.employeeId)));
                    setFocusField("basicSalaryPkr");
                  }}
                >
                  Adjust first missing
                </button>
              </p>
            )}
            {bankIncompleteRows.length > 0 && (
              <p className="text-muted-foreground">
                {bankIncompleteRows.length} employee
                {bankIncompleteRows.length === 1 ? "" : "s"} still need bank details before
                accounting payout.
              </p>
            )}
          </div>
        )}
        <div className="admin-toolbar flex-wrap">
          <button
            type="button"
            className={`btn-primary ${exportBlocked ? "opacity-50" : ""}`}
            title={
              exportBlocked
                ? "Blocked by validation errors — jump to first blocker"
                : "Ctrl/Cmd+E"
            }
            disabled={exportBlocked}
            onClick={onDownload}
            data-testid="salary-download-excel"
          >
            Download Monthly Salary Excel
          </button>
          <button
            type="button"
            className="btn-ghost"
            disabled={exportBlocked}
            onClick={onDownloadUnpaidOnly}
            data-testid="salary-download-unpaid-only"
          >
            Export unpaid/absent only
          </button>
          {(exportBlocked || missingBasicRows.length > 0) && (
            <button
              type="button"
              className="btn-ghost"
              onClick={jumpToFirstBlocker}
              data-testid="salary-jump-first-blocker"
            >
              Jump to first blocker
            </button>
          )}
          <button type="button" className="btn-ghost" onClick={onRefreshLeave}>
            Refresh leave carry-forward
          </button>
          <button type="button" className="btn-ghost" onClick={() => onSnapshot(false)}>
            Save draft snapshot
          </button>
          <button type="button" className="btn-ghost" onClick={() => onSnapshot(true)}>
            Approve month snapshot
          </button>
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Salary row filters">
          {(
            [
              ["all", "All"],
              ["missing_salary", "Missing salary"],
              ["bank_incomplete", "Bank incomplete"],
              ["probation", "Probation"],
              ["adjusted", "Adjusted only"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`tracker-filter-btn ${rowFilter === id ? "tracker-filter-btn-on" : ""}`}
              onClick={() => setRowFilter(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="text-sm text-muted-foreground">
          Rate days {model.rateDays} · Regular {model.regularDayCount} / Sundays {model.sundayCount} ·
          Records {model.namedRecords} / Roster {model.rosterCount}
          {snap
            ? ` · Snapshot ${snap.status}${snap.approvedAt ? ` @ ${new Date(snap.approvedAt).toLocaleString()}` : ""}`
            : " · No snapshot yet"}
          {monthApproved ? " · Adjust locked (approved — Closing ≠ Paid)" : ""}
        </p>
        {msg && <p className="text-sm font-medium text-primary">{msg}</p>}
        {issues.length > 0 && (
          <ul className="space-y-1 text-sm">
            {issues.slice(0, 8).map((i) => (
              <li
                key={`${i.employeeId}-${i.code}`}
                className={i.severity === "error" ? "text-destructive" : "text-amber-700"}
              >
                {i.severity.toUpperCase()}: {i.name} — {i.message}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="admin-emp-card space-y-2 overflow-x-auto">
        <h3 className="font-bold tracking-tight">Review grid</h3>
        <table className="w-full min-w-[1100px] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b-2 border-border bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
              <th className="border border-border/60 px-2 py-1.5">Employee ID</th>
              <th className="border border-border/60 px-2 py-1.5">Employee Name</th>
              <th className="border border-border/60 px-2 py-1.5">Basic Salary (PKR)</th>
              <th className="border border-border/60 px-2 py-1.5">Worked Days</th>
              <th className="border border-border/60 px-2 py-1.5">Paid Leave</th>
              <th className="border border-border/60 px-2 py-1.5">Unpaid / Absent</th>
              <th className="border border-border/60 px-2 py-1.5">Half Days</th>
              <th className="border border-border/60 px-2 py-1.5">Extra Days</th>
              <th className="border border-border/60 px-2 py-1.5">OT Hours</th>
              <th className="border border-border/60 px-2 py-1.5">Salary w/o Bonus</th>
              <th className="border border-border/60 px-2 py-1.5">Salary w/ Bonus</th>
              <th className="border border-border/60 px-2 py-1.5">Leave Open→Used→Remain</th>
              <th className="border border-border/60 px-2 py-1.5">Actions</th>
            </tr>
          </thead>
          <tbody>
            {filteredRows.map((r) => {
              const rowIssues = issueByEmp.get(r.employeeId) ?? [];
              const hasError = rowIssues.some((i) => i.severity === "error");
              const hasWarn = rowIssues.some((i) => i.severity === "warn");
              const hireMissing = !employeeExtras(r.employeeId).joiningDate;
              const rowTone = hasError
                ? "bg-destructive/10"
                : r.basicSalaryMissing || hasWarn
                  ? "bg-amber-50"
                  : r.hasAdjustment
                    ? "bg-primary/5"
                    : "";
              const bank = bankStatus(r.employeeId);
              return (
                <tr
                  key={r.employeeId}
                  className={`border-b border-border/60 ${rowTone}`}
                  data-testid={`monthly-salary-row-${r.employeeId}`}
                >
                  {editableCell(
                    r,
                    "payrollCode",
                    <span className="font-mono text-xs">{r.displayId}</span>,
                  )}
                  {editableCell(
                    r,
                    "joiningDate",
                    <span className="font-semibold leading-tight">
                      {r.name}
                      {r.hasAdjustment ? (
                        <span className="ml-1 text-xs font-normal text-primary">adj</span>
                      ) : null}
                      {hireMissing ? (
                        <span className="ml-1 text-[10px] font-semibold text-amber-800">
                          · Hire date missing
                        </span>
                      ) : null}
                      <span
                        className={`ml-1 text-[10px] font-normal ${
                          bank === "complete" ? "text-muted-foreground" : "text-amber-800"
                        }`}
                      >
                        · Bank {BANK_PROFILE_LABEL[bank]}
                      </span>
                    </span>,
                    "border border-border/40 px-2 py-1 font-semibold leading-tight",
                  )}
                  {editableCell(
                    r,
                    "basicSalaryPkr",
                    <>
                      {r.basicSalaryMissing ? (
                        <span className="font-semibold text-amber-800">Missing</span>
                      ) : (
                        formatPkr(r.basicSalaryPkr)
                      )}
                      <div className="text-[10px] text-muted-foreground">{sourceLabel(r)}</div>
                    </>,
                    "border border-border/40 px-2 py-1 leading-tight",
                  )}
                  {editableCell(r, "workedDays", r.workedDays)}
                  {editableCell(r, "paidLeaveDays", r.paidLeaveDays)}
                  {editableCell(
                    r,
                    "unpaidAbsentDays",
                    <>
                      {r.unpaidAbsentDays}
                      {r.unpaidAbsentDays > 0 ? (
                        <button
                          type="button"
                          className="mt-0.5 block text-[10px] font-semibold text-primary underline"
                          data-testid={`salary-open-unpaid-${r.employeeId}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            openUnpaidDaysInAttendance(r.employeeId);
                          }}
                        >
                          Open unpaid days
                        </button>
                      ) : null}
                    </>,
                  )}
                  {editableCell(
                    r,
                    "unpaidHalfDays",
                    <>
                      {r.halfDays}
                      {r.paidHalfDays > 0 ? (
                        <span className="block text-[10px] text-muted-foreground">
                          paid {r.paidHalfDays}
                        </span>
                      ) : null}
                    </>,
                  )}
                  {editableCell(
                    r,
                    "extraDays",
                    <>
                      {r.extraDays}
                      <span className="block text-[10px] text-muted-foreground">
                        {r.additionalDayClass}
                      </span>
                    </>,
                  )}
                  {editableCell(r, "otHours", r.otHours)}
                  {editableCell(
                    r,
                    "bonusPkr",
                    <span className="font-semibold">
                      {r.basicSalaryMissing ? "—" : formatPkr(r.salaryWithoutBonusPkr)}
                    </span>,
                    "border border-border/40 px-2 py-1 font-semibold",
                  )}
                  {editableCell(
                    r,
                    "bonusStatus",
                    <span className="font-semibold">
                      {r.basicSalaryMissing ? "—" : formatPkr(r.salaryWithBonusPkr)}
                    </span>,
                    "border border-border/40 px-2 py-1 font-semibold",
                  )}
                  {editableCell(
                    r,
                    "leaveOpening",
                    <span className="text-xs leading-tight">
                      {r.leaveOpening != null ? (
                        <>
                          {r.leaveOpening} → {r.leaveUsed ?? 0} → {r.leaveClosing}
                          {r.leaveHrAdjusted ? (
                            <span className="ml-1 text-primary">HR</span>
                          ) : null}
                        </>
                      ) : (
                        "—"
                      )}
                    </span>,
                    "border border-border/40 px-2 py-1 text-xs leading-tight",
                  )}
                  <td className="border border-border/40 px-2 py-1">
                    <button
                      type="button"
                      className="btn-ghost"
                      data-testid={`monthly-salary-adjust-${r.employeeId}`}
                      onClick={() => openAdjust(r)}
                    >
                      Adjust
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {model.rows.length === 0 && (
          <p className="text-sm text-muted-foreground">No named attendance records for this month.</p>
        )}
      </section>

      {monthEvents.length > 0 && (
        <section className="admin-emp-card space-y-2">
          <h3 className="font-bold tracking-tight">Recent adjustment audit</h3>
          <ul className="space-y-1 text-xs text-muted-foreground">
            {monthEvents.map((e) => (
              <li key={e.id}>
                {new Date(e.at).toLocaleString()} · {e.who} · {e.field}: {e.from || "∅"} → {e.to || "∅"}{" "}
                ({e.reason})
              </li>
            ))}
          </ul>
        </section>
      )}

      {editId && draft && editingRow && (
        <>
          <button
            type="button"
            className="fixed inset-0 z-40 bg-black/30"
            aria-label="Close adjustment panel"
            onClick={onCancelAdjust}
          />
          <aside
            className="fixed inset-y-0 right-0 z-[70] flex w-full max-w-2xl flex-col border-l border-border bg-background shadow-xl"
            role="dialog"
            aria-modal="true"
            aria-labelledby="salary-adjust-title"
            data-testid="monthly-salary-adjust-panel"
          >
            <div className="border-b border-border px-5 py-4 pt-5">
              <h3 id="salary-adjust-title" className="font-display text-lg font-extrabold tracking-tight">
                Salary sheet · {editingRow.name}
              </h3>
              <p className="text-sm text-muted-foreground">
                {editingRow.displayId} · {month} · source {sourceLabel(editingRow)} · Bank{" "}
                {BANK_PROFILE_LABEL[bankStatus(editId)]}
              </p>
              {monthApproved ? (
                <p
                  className="mt-2 text-sm font-semibold text-amber-800"
                  data-testid="salary-adjust-lock-cue"
                >
                  Month snapshot approved — Adjust is locked (Closing ≠ Paid). Reopen snapshot to edit.
                </p>
              ) : null}
            </div>
            <div
              className={`flex-1 space-y-4 overflow-y-auto px-5 py-4 ${monthApproved ? "pointer-events-none opacity-70" : ""}`}
              aria-readonly={monthApproved || undefined}
            >
              <SheetSection
                title="Employee · hire · bank"
                subtitle="Hire date and designation use Directory finance meta; join month drives leave accrual. Bank stays in the existing finance store (masked)."
              >
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label="Payroll / EDI code">
                    <input
                      className="field"
                      data-focus-field="payrollCode"
                      value={draft.payrollCode}
                      onChange={(e) => setDraft({ ...draft, payrollCode: e.target.value })}
                      aria-label="Payroll code"
                    />
                  </Field>
                  <Field label="Designation">
                    <input
                      className="field"
                      data-focus-field="designation"
                      value={draft.designation}
                      onChange={(e) => setDraft({ ...draft, designation: e.target.value })}
                      aria-label="Designation"
                      placeholder="Optional"
                    />
                  </Field>
                  <Field label="Joining / hire date">
                    <input
                      type="date"
                      className="field"
                      data-focus-field="joiningDate"
                      value={draft.joiningDate}
                      onChange={(e) => setDraft({ ...draft, joiningDate: e.target.value })}
                      aria-label="Joining hire date"
                    />
                  </Field>
                  <Field label="Leave accrual join month">
                    <input
                      type="month"
                      className="field"
                      data-focus-field="joinMonth"
                      value={draft.joinMonth}
                      onChange={(e) => setDraft({ ...draft, joinMonth: e.target.value })}
                      aria-label="Leave accrual join month"
                    />
                  </Field>
                </div>
                <div className="rounded-md border border-border/60 bg-background px-3 py-2 text-sm">
                  <div className="font-semibold">
                    Bank: {BANK_PROFILE_LABEL[bankStatus(editId)]}
                  </div>
                  {editingBank ? (
                    <div className="mt-1 space-y-0.5 text-muted-foreground">
                      <div>
                        {institutionDisplayLabel(editingBank.institutionId, editingBank.otherLabel)}
                      </div>
                      <div>{editingBank.accountTitle}</div>
                      <div className="font-mono text-xs">••••{editingBank.accountLast4}</div>
                    </div>
                  ) : (
                    <p className="mt-1 text-xs text-amber-800">
                      No current pay account on file. Complete bank details in People → Directory
                      (same finance store — no parallel module).
                    </p>
                  )}
                </div>
              </SheetSection>

              <SheetSection title="Attendance & days" subtitle="Overrides feed the Excel Unpaid/Absent and payable columns.">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label="Worked days" calculated={String(editingRow.workedDays)}>
                    <input
                      className="field"
                      inputMode="decimal"
                      data-focus-field="workedDays"
                      value={draft.workedDays}
                      onChange={(e) => setDraft({ ...draft, workedDays: e.target.value })}
                      aria-label="Worked days"
                    />
                  </Field>
                  <Field label="Paid leave" calculated={String(editingRow.paidLeaveDays)}>
                    <input
                      className="field"
                      inputMode="decimal"
                      data-focus-field="paidLeaveDays"
                      value={draft.paidLeaveDays}
                      onChange={(e) => setDraft({ ...draft, paidLeaveDays: e.target.value })}
                      aria-label="Paid leave"
                    />
                  </Field>
                  <Field
                    label="Unpaid leave / Absent days"
                    calculated={String(editingRow.unpaidAbsentDays)}
                  >
                    <input
                      className="field"
                      inputMode="decimal"
                      data-focus-field="unpaidAbsentDays"
                      value={draft.unpaidAbsentDays}
                      onChange={(e) => setDraft({ ...draft, unpaidAbsentDays: e.target.value })}
                      aria-label="Unpaid leave or absent days"
                    />
                  </Field>
                  <Field label="Paid half-days" calculated={String(editingRow.paidHalfDays)}>
                    <input
                      className="field"
                      inputMode="decimal"
                      data-focus-field="paidHalfDays"
                      value={draft.paidHalfDays}
                      onChange={(e) => setDraft({ ...draft, paidHalfDays: e.target.value })}
                      aria-label="Paid half days"
                    />
                  </Field>
                  <Field
                    label="Unpaid half-days (deductible)"
                    calculated={String(editingRow.halfDays)}
                  >
                    <input
                      className="field"
                      inputMode="decimal"
                      data-focus-field="unpaidHalfDays"
                      value={draft.unpaidHalfDays}
                      onChange={(e) => setDraft({ ...draft, unpaidHalfDays: e.target.value })}
                      aria-label="Unpaid half days"
                    />
                  </Field>
                  <Field label="Additional working days" calculated={String(editingRow.extraDays)}>
                    <input
                      className="field"
                      inputMode="decimal"
                      data-focus-field="extraDays"
                      value={draft.extraDays}
                      onChange={(e) => setDraft({ ...draft, extraDays: e.target.value })}
                      aria-label="Additional working days"
                    />
                  </Field>
                  <Field label="Additional-day compensation type">
                    <select
                      className="field"
                      data-focus-field="additionalDayClass"
                      value={draft.additionalDayClass}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          additionalDayClass: e.target.value as AdditionalDayClass,
                        })
                      }
                      aria-label="Additional day compensation type"
                    >
                      {ADDL_CLASS_OPTIONS.map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Approved overtime hours" calculated={String(editingRow.otHours)}>
                    <input
                      className="field"
                      inputMode="decimal"
                      data-focus-field="otHours"
                      value={draft.otHours}
                      onChange={(e) => setDraft({ ...draft, otHours: e.target.value })}
                      aria-label="Approved overtime hours"
                    />
                  </Field>
                </div>
              </SheetSection>

              <SheetSection title="Pay components" subtitle="Basic, advances, bonus, probation — live totals update below.">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field
                    label="Basic salary (PKR)"
                    calculated={
                      editingRow.basicSalaryMissing
                        ? "Missing"
                        : formatPkr(editingRow.basicSalaryPkr)
                    }
                  >
                    <input
                      className="field"
                      inputMode="numeric"
                      data-focus-field="basicSalaryPkr"
                      value={draft.basicSalaryPkr}
                      onChange={(e) => setDraft({ ...draft, basicSalaryPkr: e.target.value })}
                      aria-label="Basic salary"
                      placeholder="Leave blank if missing"
                    />
                  </Field>
                  <Field
                    label="Advances and deductions (PKR)"
                    calculated={formatPkr(editingRow.advanceDeductionPkr)}
                  >
                    <input
                      className="field"
                      inputMode="numeric"
                      data-focus-field="advanceDeductionPkr"
                      value={draft.advanceDeductionPkr}
                      onChange={(e) => setDraft({ ...draft, advanceDeductionPkr: e.target.value })}
                      aria-label="Advances and deductions"
                    />
                  </Field>
                  <Field label="Bonus amount (PKR)" calculated={formatPkr(editingRow.bonusPkr)}>
                    <input
                      className="field"
                      inputMode="numeric"
                      data-focus-field="bonusPkr"
                      value={draft.bonusPkr}
                      onChange={(e) => setDraft({ ...draft, bonusPkr: e.target.value })}
                      aria-label="Bonus amount"
                    />
                  </Field>
                  <Field label="Bonus status">
                    <select
                      className="field"
                      data-focus-field="bonusStatus"
                      value={draft.bonusStatus}
                      onChange={(e) =>
                        setDraft({ ...draft, bonusStatus: e.target.value as BonusStatus })
                      }
                      aria-label="Bonus status"
                    >
                      {BONUS_STATUS_OPTIONS.map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Probation status">
                    <select
                      className="field"
                      data-focus-field="probation"
                      value={draft.probation}
                      onChange={(e) =>
                        setDraft({ ...draft, probation: e.target.value as ProbationFlag })
                      }
                      aria-label="Probation status"
                    >
                      {PROBATION_OPTIONS.map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>

                <div className="rounded-md border border-border bg-background p-3 text-sm">
                  <div className="mb-2 font-semibold">Live recalculation</div>
                  {livePreview ? (
                    <ul className="grid grid-cols-2 gap-x-3 gap-y-1">
                      <li>Payable days: {livePreview.payableDays}</li>
                      <li>Daily rate: {formatPkr(livePreview.dailyRatePkr)}</li>
                      <li>Additional-day pay: {formatPkr(livePreview.extraDayPayPkr)}</li>
                      <li>OT pay: {formatPkr(livePreview.otPayPkr)}</li>
                      <li className="font-semibold">
                        Without bonus: {formatPkr(livePreview.salaryWithoutBonusPkr)}
                      </li>
                      <li className="font-semibold">
                        With bonus: {formatPkr(livePreview.salaryWithBonusPkr)}
                      </li>
                    </ul>
                  ) : (
                    <p className="text-muted-foreground">Enter valid numbers to recalculate.</p>
                  )}
                  <p className="mt-2 text-xs text-muted-foreground">
                    Unpaid/absent is recorded separately and is not subtracted again in advances.
                  </p>
                </div>
              </SheetSection>

              <SheetSection
                title="Leave balances"
                subtitle="Never fabricate missing history — refresh leave carry-forward for the entitlement month first."
              >
                <Field label="Leave entitlement month">
                  <input
                    type="month"
                    className="field"
                    data-focus-field="leaveEntitlementMonth"
                    value={draft.leaveEntitlementMonth}
                    onChange={(e) => loadLeaveForEntitlementMonth(e.target.value)}
                    aria-label="Leave entitlement month"
                  />
                </Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field
                    label="Opening"
                    calculated={
                      editingRow.leaveOpening != null ? String(editingRow.leaveOpening) : "—"
                    }
                  >
                    <input
                      className="field"
                      inputMode="decimal"
                      data-focus-field="leaveOpening"
                      value={draft.leaveOpening}
                      onChange={(e) => setDraft({ ...draft, leaveOpening: e.target.value })}
                      aria-label="Leave opening"
                      placeholder="No fabricated history"
                    />
                  </Field>
                  <Field
                    label="Accrued / carried"
                    calculated={
                      editingRow.leaveAccrued != null ? String(editingRow.leaveAccrued) : "—"
                    }
                  >
                    <input
                      className="field"
                      inputMode="decimal"
                      data-focus-field="leaveAccrued"
                      value={draft.leaveAccrued}
                      onChange={(e) => setDraft({ ...draft, leaveAccrued: e.target.value })}
                      aria-label="Leave accrued"
                    />
                  </Field>
                  <Field
                    label="Used (paid)"
                    calculated={editingRow.leaveUsed != null ? String(editingRow.leaveUsed) : "—"}
                  >
                    <input
                      className="field"
                      inputMode="decimal"
                      data-focus-field="leaveUsed"
                      value={draft.leaveUsed}
                      onChange={(e) => setDraft({ ...draft, leaveUsed: e.target.value })}
                      aria-label="Leave used"
                    />
                  </Field>
                  <Field label="Remaining (closing)">
                    <input
                      className="field"
                      readOnly
                      value={leavePreviewClosing == null ? "—" : String(leavePreviewClosing)}
                      aria-label="Leave remaining"
                    />
                  </Field>
                </div>
              </SheetSection>

              <SheetSection title="Notes & reasons">
                <Field label="HR notes">
                  <textarea
                    className="field min-h-[88px]"
                    data-focus-field="notes"
                    value={draft.notes}
                    onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                    aria-label="HR notes"
                  />
                </Field>
                <Field label="Adjustment reasons">
                  <input
                    className="field"
                    data-focus-field="adjustmentReason"
                    value={draft.adjustmentReason}
                    onChange={(e) => setDraft({ ...draft, adjustmentReason: e.target.value })}
                    aria-label="Adjustment reasons"
                  />
                </Field>
              </SheetSection>
            </div>
            <div className="flex flex-wrap gap-2 border-t border-border px-5 py-4">
              <button
                type="button"
                className="btn-primary"
                disabled={monthApproved}
                onClick={onSaveAdjustments}
              >
                Save Adjustments
              </button>
              <button
                type="button"
                className="btn-ghost"
                disabled={monthApproved}
                onClick={onResetCalculated}
              >
                Reset to Calculated Values
              </button>
              <button type="button" className="btn-ghost" onClick={onCancelAdjust}>
                Cancel
              </button>
            </div>
          </aside>
        </>
      )}
    </div>
  );
}
