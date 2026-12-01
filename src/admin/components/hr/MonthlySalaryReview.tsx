/**
 * Monthly Salary Review — live attendance draft, HR adjustments + audit,
 * leave carry-forward, validation, snapshot, Excel download (template + Unpaid/Absent).
 */
import { useMemo, useState } from "react";
import { useApp } from "@/admin/lib/store";
import { buildMonthlySalaryModel } from "@/admin/lib/monthly-salary-model";
import { downloadMonthlySalaryExcel } from "@/admin/lib/monthly-salary-excel";
import {
  salaryValidationBlocksExport,
  validateMonthlySalaryRows,
} from "@/admin/lib/monthly-salary-validation";
import { useMonthlySalaryReviewStore } from "@/admin/lib/monthly-salary-review-store";
import { useBonusStore } from "@/admin/lib/bonus-store";
import { useEmployeeFinanceLive } from "@/admin/lib/employee-finance-live";
import { useEmployeeFinanceMock } from "@/admin/lib/employee-finance-mock";
import { shouldShowFinanceMockUi } from "@/admin/lib/employee-finance-mode";
import { asPayrollPolicy, usePayrollPolicyStore } from "@/admin/lib/payroll-policy";
import { useHrAuditHistory } from "@/admin/lib/hr-audit-history";
import { SectionTitle, todayStr } from "./common";

const asText = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : String(v));

export function MonthlySalaryReview() {
  const s = useApp();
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
  const bonuses = useBonusStore((st) => (Array.isArray(st.bonuses) ? st.bonuses : []));
  const policy = asPayrollPolicy(usePayrollPolicyStore((st) => st.policy));

  const profiles = useMonthlySalaryReviewStore((st) => st.payrollProfiles);
  const adjustments = useMonthlySalaryReviewStore((st) => st.adjustments);
  const leaveCarry = useMonthlySalaryReviewStore((st) => st.leaveCarry);
  const snapshots = useMonthlySalaryReviewStore((st) => st.snapshots);
  const events = useMonthlySalaryReviewStore((st) => st.adjustmentEvents);
  const setAdjustment = useMonthlySalaryReviewStore((st) => st.setAdjustment);
  const upsertProfile = useMonthlySalaryReviewStore((st) => st.upsertProfile);
  const computeLeaveCarry = useMonthlySalaryReviewStore((st) => st.computeLeaveCarry);
  const saveLeaveCarry = useMonthlySalaryReviewStore((st) => st.saveLeaveCarry);
  const saveSnapshot = useMonthlySalaryReviewStore((st) => st.saveSnapshot);
  const approveSnapshot = useMonthlySalaryReviewStore((st) => st.approveSnapshot);
  const recordAudit = useHrAuditHistory((st) => st.record);

  const [month, setMonth] = useState(todayStr().slice(0, 7));
  const [msg, setMsg] = useState("");
  const [editId, setEditId] = useState<string | null>(null);
  const [otDraft, setOtDraft] = useState("");
  const [basicDraft, setBasicDraft] = useState("");
  const [codeDraft, setCodeDraft] = useState("");
  const [reason, setReason] = useState("HR salary review");

  const model = useMemo(() => {
    const paymentsRaw = showFinanceMock ? mockPayments : livePayments;
    const payments = Array.isArray(paymentsRaw) ? paymentsRaw : [];
    const metaRaw = showFinanceMock ? mockMeta : liveMeta;
    const meta = metaRaw && typeof metaRaw === "object" && !Array.isArray(metaRaw) ? metaRaw : {};
    return buildMonthlySalaryModel(data, month, {
      payments,
      bonuses,
      meta,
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
  const snap = snapshots[month];
  const monthEvents = useMemo(
    () => (Array.isArray(events) ? events : []).filter((e) => e.month === month).slice(0, 12),
    [events, month],
  );

  const onRefreshLeave = () => {
    const rows = computeLeaveCarry(month, employees, records);
    saveLeaveCarry(rows);
    setMsg(`Leave carry-forward refreshed for ${month} (${rows.length} employees).`);
  };

  const onDownload = () => {
    if (salaryValidationBlocksExport(issues)) {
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
      note: reason,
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

  const saveOt = (employeeId: string) => {
    const n = Number(otDraft);
    if (!Number.isFinite(n) || n < 0) {
      setMsg("OT hours must be a non-negative number");
      return;
    }
    setAdjustment(month, employeeId, { otHours: n }, "HR", reason);
    setEditId(null);
    setMsg(`OT hours updated for employee (audit logged).`);
  };

  const saveProfile = (employeeId: string) => {
    const basic = Math.round(Number(basicDraft) || 0);
    const r = upsertProfile(employeeId, {
      basicSalaryPkr: basic,
      payrollCode: codeDraft.trim(),
    });
    if (!r.ok) {
      setMsg(r.error || "Profile save failed");
      return;
    }
    setEditId(null);
    setMsg("Payroll profile saved.");
  };

  return (
    <div className="space-y-6" data-testid="monthly-salary-review">
      <section className="admin-emp-card space-y-3">
        <SectionTitle
          title="Monthly Salary Review"
          sub="Live attendance draft with HR adjustments, leave carry-forward, validation, and Excel matching the Shaheen template (+ Unpaid/Absent column). Closing ≠ Paid."
          right={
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
          }
        />
        <div className="admin-toolbar flex-wrap">
          <button type="button" className="btn-primary" onClick={onDownload}>
            Download Monthly Salary Excel
          </button>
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
        <p className="text-sm text-muted-foreground">
          Rate days {model.rateDays} · Regular {model.regularDayCount} / Sundays {model.sundayCount} ·
          Records {model.namedRecords} / Roster {model.rosterCount}
          {snap
            ? ` · Snapshot ${snap.status}${snap.approvedAt ? ` @ ${new Date(snap.approvedAt).toLocaleString()}` : ""}`
            : " · No snapshot yet"}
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
        <table className="w-full min-w-[960px] text-left text-sm">
          <thead>
            <tr className="border-b text-xs text-muted-foreground">
              <th className="p-2">Code</th>
              <th className="p-2">Name</th>
              <th className="p-2">Basic</th>
              <th className="p-2">Worked</th>
              <th className="p-2">Paid Lv</th>
              <th className="p-2">Unpaid/Abs</th>
              <th className="p-2">Half</th>
              <th className="p-2">Extra</th>
              <th className="p-2">OT h</th>
              <th className="p-2">Addl class</th>
              <th className="p-2">Leave open→close</th>
              <th className="p-2">Actions</th>
            </tr>
          </thead>
          <tbody>
            {model.rows.map((r) => (
              <tr key={r.employeeId} className="border-b border-border/50 align-top">
                <td className="p-2 font-mono text-xs">{r.displayId}</td>
                <td className="p-2 font-semibold">
                  {r.name}
                  {r.hasAdjustment ? (
                    <span className="ml-1 text-xs font-normal text-primary">adj</span>
                  ) : null}
                </td>
                <td className="p-2">{r.basicSalaryPkr.toLocaleString()}</td>
                <td className="p-2">{r.workedDays}</td>
                <td className="p-2">{r.paidLeaveDays}</td>
                <td className="p-2">{r.unpaidAbsentDays}</td>
                <td className="p-2">{r.halfDays}</td>
                <td className="p-2">{r.extraDays}</td>
                <td className="p-2">{r.otHours}</td>
                <td className="p-2 text-xs">{r.additionalDayClass}</td>
                <td className="p-2 text-xs">
                  {r.leaveOpening != null ? `${r.leaveOpening}→${r.leaveClosing}` : "—"}
                </td>
                <td className="p-2">
                  {editId === r.employeeId ? (
                    <div className="flex flex-col gap-1">
                      <input
                        className="field"
                        placeholder="OT hours"
                        value={otDraft}
                        onChange={(e) => setOtDraft(e.target.value)}
                        aria-label={`OT hours ${r.name}`}
                      />
                      <input
                        className="field"
                        placeholder="Basic PKR"
                        value={basicDraft}
                        onChange={(e) => setBasicDraft(e.target.value)}
                        aria-label={`Basic ${r.name}`}
                      />
                      <input
                        className="field"
                        placeholder="EDI code"
                        value={codeDraft}
                        onChange={(e) => setCodeDraft(e.target.value)}
                        aria-label={`Code ${r.name}`}
                      />
                      <input
                        className="field"
                        placeholder="Reason"
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        aria-label="Adjustment reason"
                      />
                      <div className="flex gap-1">
                        <button type="button" className="btn-primary" onClick={() => saveOt(r.employeeId)}>
                          Save OT
                        </button>
                        <button
                          type="button"
                          className="btn-ghost"
                          onClick={() => saveProfile(r.employeeId)}
                        >
                          Save profile
                        </button>
                        <button type="button" className="btn-ghost" onClick={() => setEditId(null)}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="btn-ghost"
                      onClick={() => {
                        setEditId(r.employeeId);
                        setOtDraft(String(r.otHours));
                        setBasicDraft(String(r.basicSalaryPkr));
                        setCodeDraft(r.displayId);
                      }}
                    >
                      Adjust
                    </button>
                  )}
                </td>
              </tr>
            ))}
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
    </div>
  );
}
