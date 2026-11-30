import { useMemo, useRef, useState } from "react";
import { useApp } from "@/admin/lib/store";
import { SYNTHETIC_EMPLOYEES, useEmployeeFinanceMock } from "@/admin/lib/employee-finance-mock";
import { useEmployeeFinanceLive } from "@/admin/lib/employee-finance-live";
import { shouldShowFinanceMockUi } from "@/admin/lib/employee-finance-mode";
import { useOtApprovalStore } from "@/admin/lib/ot-approval";
import {
  HISTORICAL_ADDITIONAL_DAY_RATE_PKR,
  asPayrollPolicy,
  usePayrollPolicyStore,
} from "@/admin/lib/payroll-policy";
import { buildPayrollVerifyRow, summarizePayrollVerify } from "@/admin/lib/payroll-verify";
import { useBonusStore } from "@/admin/lib/bonus-store";
import { useCompanyOffStore } from "@/admin/lib/company-off-store";
import { formatPkr } from "@/admin/lib/salary-payments";
import { SectionTitle, todayStr } from "./common";

const asText = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : String(v));

export function PayrollVerify() {
  const liveEmployeesRaw = useApp((s) => s.employees);
  const liveEmployees = Array.isArray(liveEmployeesRaw) ? liveEmployeesRaw : [];
  const showMockUi = shouldShowFinanceMockUi();
  const mockPayments = useEmployeeFinanceMock((s) => s.payments);
  const livePayments = useEmployeeFinanceLive((s) => s.payments);
  const paymentsRaw = showMockUi ? mockPayments : livePayments;
  const payments = Array.isArray(paymentsRaw) ? paymentsRaw : [];
  const approvalsRaw = useOtApprovalStore((s) => s.rows);
  const approvals =
    approvalsRaw && typeof approvalsRaw === "object" && !Array.isArray(approvalsRaw)
      ? approvalsRaw
      : {};
  const policyRaw = usePayrollPolicyStore((s) => s.policy);
  const policy = asPayrollPolicy(policyRaw);
  const setAdditionalDayRate = usePayrollPolicyStore((s) => s.setAdditionalDayRate);
  const setOvertimeHourlyRate = usePayrollPolicyStore((s) => s.setOvertimeHourlyRate);
  const setWorkingDaysDivisor = usePayrollPolicyStore((s) => s.setWorkingDaysDivisor);
  const confirmDivisorPolicy = usePayrollPolicyStore((s) => s.confirmDivisorPolicy);
  const bonusesRaw = useBonusStore((s) => s.bonuses);
  const bonuses = Array.isArray(bonusesRaw) ? bonusesRaw : [];
  const upsertBonus = useBonusStore((s) => s.upsertBonus);
  const approvedExtraPayForMonth = useCompanyOffStore((s) => s.approvedExtraPayForMonth);
  const extraPaysRaw = useCompanyOffStore((s) => s.extraPays);
  const extraPays = Array.isArray(extraPaysRaw) ? extraPaysRaw : [];

  const [month, setMonth] = useState(todayStr().slice(0, 7));
  const [dayRateDraft, setDayRateDraft] = useState(String(policy.additionalDayRatePkr));
  const [otRateDraft, setOtRateDraft] = useState(policy.overtimeHourlyRatePkr != null ? String(policy.overtimeHourlyRatePkr) : "");
  const [divisorDraft, setDivisorDraft] = useState(policy.workingDaysDivisor != null ? String(policy.workingDaysDivisor) : "");
  const dayRateRef = useRef<HTMLInputElement>(null);
  const otRateRef = useRef<HTMLInputElement>(null);
  const divisorRef = useRef<HTMLInputElement>(null);
  const [bonusDraft, setBonusDraft] = useState<Record<string, string>>({});
  const [err, setErr] = useState("");

  const roster = useMemo(() => {
    const ids = new Map<string, string>();
    for (const e of liveEmployees) ids.set(e.id, e.name);
    if (showMockUi) {
      for (const e of SYNTHETIC_EMPLOYEES) ids.set(e.id, e.name);
    }
    return ids;
  }, [liveEmployees, showMockUi]);

  const rows = useMemo(() => {
    const out = [];
    const monthExtras = approvedExtraPayForMonth(month);
    for (const [employeeId] of roster) {
      const payment = payments.find((p) => p.employeeId === employeeId && p.month === month);
      const bonus = bonuses.find((b) => b.employeeId === employeeId && b.month === month);
      const holidayRows = monthExtras.filter((h) => h.employeeId === employeeId);
      const pendingHoliday = extraPays.some(
        (h) =>
          h.employeeId === employeeId &&
          h.holidayDate.startsWith(month) &&
          h.status === "pending" &&
          h.amountPkr == null,
      );
      // Skip empty employees with no payment / approvals / bonus / holiday extra
      const asDate = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : String(v));
      const monthKey = asDate(month);
      const hasApproval = Object.values(approvals).some(
        (a) => a.employeeId === employeeId && asDate(a.date).startsWith(monthKey),
      );
      if (!payment && !bonus && !hasApproval && !holidayRows.length && !pendingHoliday) continue;
      const holidayExtraPkr = holidayRows.reduce((a, h) => a + (h.amountPkr ?? 0), 0);
      const verifyInput: Parameters<typeof buildPayrollVerifyRow>[0] = {
        employeeId,
        month,
        policy,
        approvals,
        payment,
        bonusPkr: bonus?.amountPkr ?? 0,
        holidayExtraPkr,
        holidayExtraNeedsPolicy: pendingHoliday,
      };
      if (bonus?.note != null) verifyInput.bonusNote = bonus.note;
      if (holidayRows.length) {
        verifyInput.holidayExtraNote = `${holidayRows.length} approved holiday extra day(s) at salary daily rate`;
      }
      out.push(buildPayrollVerifyRow(verifyInput));
    }
    return out;
  }, [roster, payments, bonuses, approvals, month, policy, approvedExtraPayForMonth, extraPays]);

  const summary = useMemo(() => summarizePayrollVerify(rows), [rows]);

  const applyPolicy = () => {
    setErr("");
    const nextDay = (asText(dayRateDraft).trim() || dayRateRef.current?.value || "").trim();
    const nextOt = (asText(otRateDraft).trim() || otRateRef.current?.value || "").trim();
    const nextDiv = (asText(divisorDraft).trim() || divisorRef.current?.value || "").trim();
    const day = Number(nextDay);
    const r1 = setAdditionalDayRate(day);
    if (!r1.ok) {
      setErr(r1.error ?? "Day rate failed");
      return;
    }
    if (nextOt === "") {
      setOvertimeHourlyRate(null);
    } else {
      const r2 = setOvertimeHourlyRate(Number(nextOt));
      if (!r2.ok) {
        setErr(r2.error ?? "OT rate failed");
        return;
      }
    }
    if (nextDiv === "") {
      setWorkingDaysDivisor(null);
    } else {
      const r3 = setWorkingDaysDivisor(Number(nextDiv));
      if (!r3.ok) {
        setErr(r3.error ?? "Divisor failed");
        return;
      }
    }
  };

  return (
    <div className="space-y-4">
      <SectionTitle
        title="Payroll verification"
        sub="Payable (basic + approved OT + approved additional days + company holiday extra at daily rate + bonus) vs Actual Paid. Never auto-equates."
        right={
          <input
            type="month"
            className="field w-auto"
            aria-label="Verify month"
            value={asText(month)}
            onChange={(e) => e.target.value && setMonth(e.target.value)}
          />
        }
      />

      <div className="rounded-lg border border-warn/40 bg-warn-soft px-3 py-2 text-sm font-semibold text-warn" role="status">
        Actual Paid ≠ Payable. Bonus ≠ OT ≠ Additional Days ≠ Company holiday extra. Working-days divisors (26/27)
        are <em>not</em> invented — unset or unconfirmed → Needs Policy Confirmation. Ordinary additional-day rate
        reference: Rs {HISTORICAL_ADDITIONAL_DAY_RATE_PKR}/day (configurable). Company holiday extra uses basic ÷
        divisor, never that fixed rate.
      </div>

      <div className="admin-emp-card space-y-3">
        <h3 className="font-bold">Pay policy</h3>
        <p className="text-sm text-muted-foreground">
          Stored under Admin <code>app_state.hrFinance</code> (masked finance slice). Changing the divisor clears
          confirmation.
        </p>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm">
            Additional day rate (PKR)
            <input ref={dayRateRef} data-testid="admin-day-rate" className="field mt-1" value={asText(dayRateDraft)} onChange={(e) => setDayRateDraft(e.target.value)} onInput={(e) => setDayRateDraft((e.target as HTMLInputElement).value)} />
          </label>
          <label className="text-sm">
            OT hourly rate (PKR) — blank = Needs Policy
            <input ref={otRateRef} data-testid="admin-ot-rate" className="field mt-1" value={asText(otRateDraft)} onChange={(e) => setOtRateDraft(e.target.value)} onInput={(e) => setOtRateDraft((e.target as HTMLInputElement).value)} placeholder="unset" />
          </label>
          <label className="text-sm">
            Working-days divisor — blank = Needs Policy
            <input ref={divisorRef} data-testid="admin-divisor" className="field mt-1" value={asText(divisorDraft)} onChange={(e) => setDivisorDraft(e.target.value)} onInput={(e) => setDivisorDraft((e.target as HTMLInputElement).value)} placeholder="do not invent 26/27" />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn-primary" onClick={applyPolicy}>
            Apply policy
          </button>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={policy.divisorPolicyConfirmed}
              disabled={policy.workingDaysDivisor == null}
              onChange={(e) => confirmDivisorPolicy(e.target.checked)}
            />
            Owner confirms divisor policy
          </label>
          {err && <span className="text-sm font-semibold text-destructive">{err}</span>}
        </div>
        <p className="text-xs text-muted-foreground">
          Active: day Rs {policy.additionalDayRatePkr} · OT{" "}
          {policy.overtimeHourlyRatePkr == null ? "Needs Policy Confirmation" : `Rs ${policy.overtimeHourlyRatePkr}/h`} ·
          divisor{" "}
          {policy.workingDaysDivisor == null
            ? "Needs Policy Confirmation"
            : `${policy.workingDaysDivisor}${policy.divisorPolicyConfirmed ? " (confirmed)" : " (unconfirmed)"}`}
        </p>
      </div>

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <SummaryTile label="Payable (computable)" value={formatPkr(summary.payablePkr)} />
        <SummaryTile label="Actual Paid" value={formatPkr(summary.actualPaidPkr)} />
        <SummaryTile label="Variance (Payable − Paid)" value={formatPkr(summary.variancePkr)} />
        <SummaryTile label="Needs Policy rows" value={String(summary.needsPolicyCount)} />
      </div>

      {rows.length === 0 && (
        <div className="panel text-sm text-muted-foreground">
          No salary register / bonus / OT approval rows for this month. Enter dues on Salary pay or approve OT first.
        </div>
      )}

      <div className="space-y-3">
        {rows.map((r) => (
          <div key={r.employeeId} className="admin-emp-card space-y-2">
            <div className="admin-emp-head">
              <h3 className="font-bold tracking-tight">{roster.get(r.employeeId) ?? r.employeeId}</h3>
              <p className="text-sm">
                Payable <b>{formatPkr(r.payablePkr)}</b> · Actual Paid <b>{formatPkr(r.actualPaidPkr)}</b> · Variance{" "}
                <b>{formatPkr(r.variancePkr)}</b>
                {r.needsPolicyConfirmation && (
                  <span className="ml-2 font-semibold text-warn"> · Needs Policy Confirmation</span>
                )}
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th scope="col">Line</th>
                    <th scope="col">Amount</th>
                    <th scope="col">Detail</th>
                  </tr>
                </thead>
                <tbody>
                  {r.lines.map((line) => (
                    <tr key={line.kind}>
                      <td>{asText(line.label)}</td>
                      <td>
                        {line.amountPkr != null
                          ? formatPkr(line.amountPkr)
                          : line.gate && !line.gate.ok
                            ? "Needs Policy Confirmation"
                            : "—"}
                      </td>
                      <td className="text-sm text-muted-foreground">
                        {line.gate && !line.gate.ok
                          ? asText(line.gate.message)
                          : asText(line.detail)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-sm">
                Bonus (PKR) — separate line
                <input
                  className="field mt-1 w-36"
                  value={bonusDraft[r.employeeId] ?? ""}
                  data-testid={`admin-bonus-${r.employeeId}`}
                  onChange={(e) => setBonusDraft((s) => ({ ...s, [r.employeeId]: e.target.value }))}
                  onInput={(e) =>
                    setBonusDraft((s) => ({ ...s, [r.employeeId]: (e.target as HTMLInputElement).value }))
                  }
                  placeholder="0"
                />
              </label>
              <button
                type="button"
                className="btn-ghost"
                onClick={(e) => {
                  const dom =
                    (e.currentTarget.previousElementSibling as HTMLElement | null)
                      ?.querySelector?.("input")
                      ?.value ?? "";
                  const n = Number(asText(bonusDraft[r.employeeId]).trim() || asText(dom) || "0");
                  const res = upsertBonus(r.employeeId, month, n, "manual bonus");
                  if (!res.ok) setErr(res.error ?? "Bonus failed");
                }}
              >
                Save bonus
              </button>
              <span className="text-xs text-muted-foreground">Register status: {r.paymentStatus}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function SummaryTile({ label, value }: { label: string; value: string }) {
  return (
    <div className="admin-stat">
      <p className="admin-stat-label">{label}</p>
      <p className="admin-stat-value text-base">{value}</p>
    </div>
  );
}
