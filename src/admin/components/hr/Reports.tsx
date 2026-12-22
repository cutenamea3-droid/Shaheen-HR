import { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "@/admin/lib/store";
import { monthDays } from "@/admin/lib/calc";
import {
  dailyAttendance, dailyCombined, dailyPerformance, downloadCsv, downloadExcel, downloadPdf, downloadPayrollCsv,
  monthlyAttendance, monthlyOvertime, monthlyPerformance, type Table,
} from "@/admin/lib/reports";
import { downloadStandaloneMonthlyPdf } from "@/admin/lib/standalone-monthly-pdf";
import { downloadMonthlyPdf, loadLogoDataUrl, type MonthlyPdfMode } from "@/admin/lib/monthly-pdf";
import { downloadDailyPdf } from "@/admin/lib/daily-pdf";
import type { DailyReportKind } from "@/admin/lib/daily-pdf-model";
import { downloadEmployeeReportPdf } from "@/admin/lib/employee-report-pdf";
import { downloadTeamAttendancePdf } from "@/admin/lib/team-attendance-pdf";
import { downloadMonthlySalaryExcel } from "@/admin/lib/monthly-salary-excel";
import { buildMonthlySalaryModel } from "@/admin/lib/monthly-salary-model";
import { useBonusStore } from "@/admin/lib/bonus-store";
import { useEmployeeFinanceLive } from "@/admin/lib/employee-finance-live";
import { useEmployeeFinanceMock } from "@/admin/lib/employee-finance-mock";
import { shouldShowFinanceMockUi } from "@/admin/lib/employee-finance-mode";
import { asPayrollPolicy, usePayrollPolicyStore } from "@/admin/lib/payroll-policy";
import { useMonthlySalaryReviewStore } from "@/admin/lib/monthly-salary-review-store";
import { useMonthClosing } from "@/admin/lib/month-closing";
import { useHrAuditHistory } from "@/admin/lib/hr-audit-history";
import {
  base64ToBytes,
  resolveMonthExcludeIds,
  useWorkforcePerformance,
  workforceStatusLabel,
  WORKFORCE_EDGE_CRON_BLOCKER,
} from "@/admin/lib/workforce-performance-store";
import {
  openWorkforcePdfBytes,
  previewWorkforcePdfBytes,
  workforcePdfFilename,
} from "@/admin/lib/workforce-performance-pdf";
import { buildWorkforcePerformanceModel } from "@/admin/lib/workforce-performance-model";
import { scheduleWorkforcePerformanceRegen } from "@/admin/lib/workforce-performance-auto";
import { SectionTitle, todayStr } from "./common";

const asText = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : String(v));

function Card({
  title,
  sub,
  make,
  name,
  onPdf,
}: {
  title: string;
  sub: string;
  make: () => Table[];
  name: string;
  /** Sharp daily PDF path — when set, replaces generic table PDF. */
  onPdf?: () => void | Promise<void>;
}) {
  const company = useApp((s) => s.settings.company);
  return (
    <div className="admin-emp-card flex flex-col justify-between gap-3">
      <div>
        <h3 className="font-bold tracking-tight">{title}</h3>
        <p className="mt-0.5 text-sm leading-snug text-muted-foreground">{sub}</p>
      </div>
      <div className="admin-toolbar">
        <button
          type="button"
          className="btn-primary"
          onClick={() => {
            if (onPdf) void onPdf();
            else void downloadPdf(make(), company, `${name}.pdf`);
          }}
        >
          PDF
        </button>
        <button type="button" className="btn-ghost" onClick={() => downloadExcel(make(), `${name}.xls`)}>Excel</button>
        <button type="button" className="btn-ghost" onClick={() => downloadCsv(make(), `${name}.csv`)}>CSV</button>
      </div>
    </div>
  );
}

export function Reports() {
  const [date, setDate] = useState(todayStr());
  const [month, setMonth] = useState(todayStr().slice(0, 7));
  const days = useMemo(() => monthDays(month), [month]);
  const [from, setFrom] = useState(days[0] ?? `${month}-01`);
  const [to, setTo] = useState(days[days.length - 1] ?? `${month}-01`);
  const [empId, setEmpId] = useState("");
  const [reopenReason, setReopenReason] = useState("");
  const reopenReasonRef = useRef<HTMLInputElement>(null);
  const [closeMsg, setCloseMsg] = useState("");
  const s = useApp();
  const employees = Array.isArray(s.employees) ? s.employees : [];
  const depts = Array.isArray(s.depts) ? s.depts : [];
  const records =
    s.records && typeof s.records === "object" && !Array.isArray(s.records) ? s.records : {};
  const perf = s.perf && typeof s.perf === "object" && !Array.isArray(s.perf) ? s.perf : {};
  const data = { depts, employees, records, perf, settings: s.settings };
  const company = s.settings.company;
  const closeMonth = useMonthClosing((st) => st.closeMonth);
  const reopenMonth = useMonthClosing((st) => st.reopenMonth);
  const isClosed = useMonthClosing((st) => st.isClosed(month));
  const monthRec = useMonthClosing((st) => st.months[month]);
  const recordAudit = useHrAuditHistory((st) => st.record);
  const who = "HR";
  const wfReport = useWorkforcePerformance((st) => st.reports[month] ?? null);
  const wfOverride = useWorkforcePerformance((st) => st.overrides[month]);
  const setWfExclude = useWorkforcePerformance((st) => st.setExcludeIds);
  const regenerateWf = useWorkforcePerformance((st) => st.regenerate);
  const edgeCronBlocker = useWorkforcePerformance((st) => st.edgeCronBlocker);
  const showFinanceMock = shouldShowFinanceMockUi();
  const livePayments = useEmployeeFinanceLive((st) => st.payments);
  const mockPayments = useEmployeeFinanceMock((st) => st.payments);
  const liveMeta = useEmployeeFinanceLive((st) => st.meta);
  const mockMeta = useEmployeeFinanceMock((st) => st.meta);
  const bonusesRaw = useBonusStore((st) => st.bonuses);
  const bonuses = Array.isArray(bonusesRaw) ? bonusesRaw : [];
  const policy = asPayrollPolicy(usePayrollPolicyStore((st) => st.policy));
  const payrollProfiles = useMonthlySalaryReviewStore((st) => st.payrollProfiles);
  const salaryAdjustments = useMonthlySalaryReviewStore((st) => st.adjustments);
  const leaveCarry = useMonthlySalaryReviewStore((st) => st.leaveCarry);

  const monthEmployees = useMemo(() => {
    const model = buildWorkforcePerformanceModel(data, month, {});
    const ids = new Map<string, string>();
    for (const e of model.included) ids.set(e.id, e.name);
    for (const e of model.excluded) ids.set(e.id, e.name);
    return [...ids.entries()].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [depts, employees, records, perf, s.settings, month]);

  const defaultExcluded = useMemo(
    () => new Set(resolveMonthExcludeIds(data, month, wfOverride)),
    [employees, month, wfOverride],
  );

  useEffect(() => {
    scheduleWorkforcePerformanceRegen(200);
  }, [month, records, perf, employees, wfOverride]);

  const onMonthChange = (m: string) => {
    if (!m) return;
    setMonth(m);
    const md = monthDays(m);
    setFrom(md[0]!);
    setTo(md[md.length - 1]!);
    setCloseMsg("");
  };

  const toggleWfExclude = (id: string) => {
    const cur = new Set(defaultExcluded);
    if (cur.has(id)) cur.delete(id);
    else cur.add(id);
    setWfExclude(month, [...cur]);
  };

  const ensureWfReport = async () => {
    const logo = await loadLogoDataUrl();
    return regenerateWf(data, month, { company, logo, force: true });
  };

  const onWfPreview = async () => {
    const { report, model } = await ensureWfReport();
    if (model.empty || !report.pdfBase64) {
      setCloseMsg(model.emptyMessage);
      return;
    }
    previewWorkforcePdfBytes(base64ToBytes(report.pdfBase64));
    recordAudit({
      who,
      kind: "pdf_workforce",
      detail: `Workforce Performance preview ${workforceStatusLabel(month, report.status)}`,
      month,
    });
  };

  const onWfDownload = async () => {
    const { report, model } = await ensureWfReport();
    if (model.empty || !report.pdfBase64) {
      setCloseMsg(model.emptyMessage);
      return;
    }
    openWorkforcePdfBytes(base64ToBytes(report.pdfBase64), report.filename || workforcePdfFilename(month));
    recordAudit({
      who,
      kind: "pdf_workforce",
      detail: `Workforce Performance download ${workforceStatusLabel(month, report.status)} v${report.version}`,
      month,
    });
  };

  const exportDaily = (kind: DailyReportKind) => {
    void downloadDailyPdf(data, { company, date, kind });
    recordAudit({
      who,
      kind: "pdf_daily",
      detail: `Daily ${kind} PDF exported for ${date}`,
      month: date.slice(0, 7),
    });
  };

  const exportMonthly = (mode: MonthlyPdfMode) => {
    void downloadMonthlyPdf(data, { mode, company, month });
    recordAudit({
      who,
      kind: mode === "management" ? "pdf_management" : "pdf_audit",
      detail: `${mode === "management" ? "Management Summary" : "Full HR Audit"} exported for ${month}`,
      month,
    });
  };

  const exportMonthlySalaryExcel = () => {
    const paymentsRaw = showFinanceMock ? mockPayments : livePayments;
    const payments = Array.isArray(paymentsRaw) ? paymentsRaw : [];
    const metaRaw = showFinanceMock ? mockMeta : liveMeta;
    const meta = metaRaw && typeof metaRaw === "object" && !Array.isArray(metaRaw) ? metaRaw : {};
    const model = buildMonthlySalaryModel(data, month, {
      payments,
      bonuses,
      meta,
      policy,
      payrollProfiles,
      adjustments: salaryAdjustments,
      leaveCarry,
    });
    void downloadMonthlySalaryExcel(model);
    recordAudit({
      who,
      kind: "excel_monthly_salary",
      detail: `Monthly Salary Excel exported for ${month} (${model.namedRecords} records / ${model.rosterCount} roster)`,
      month,
    });
  };

  const exportEmployee = () => {
    if (!empId) {
      setCloseMsg("Select an employee for the individual report.");
      return;
    }
    void downloadEmployeeReportPdf(data, { company, month, employeeId: empId });
    recordAudit({
      who,
      kind: "pdf_employee",
      detail: `Individual employee report exported for ${month}`,
      month,
      employeeId: empId,
    });
  };

  const exportTeamAttendance = () => {
    void downloadTeamAttendancePdf(data, { company, month });
    recordAudit({
      who,
      kind: "pdf_team_attendance",
      detail: `Monthly Team Attendance PDF exported for ${month}`,
      month,
    });
  };

  const onClose = () => {
    const r = closeMonth(month, who);
    if (!r.ok) {
      setCloseMsg(r.error);
      return;
    }
    recordAudit({ who, kind: "month_close", detail: `Closed ${month} (Closing ≠ Paid)`, month });
    setCloseMsg(`Month ${month} closed. Closing does not mark salary Paid.`);
  };

  const onReopen = () => {
    const nextReason = (asText(reopenReason).trim() || reopenReasonRef.current?.value || "").trim();
    const r = reopenMonth(month, who, nextReason);
    if (!r.ok) {
      setCloseMsg(r.error);
      return;
    }
    recordAudit({
      who,
      kind: "month_reopen",
      detail: `Reopened ${month}: ${nextReason}`,
      month,
    });
    setReopenReason("");
    setCloseMsg(`Month ${month} reopened.`);
  };

  return (
    <div className="space-y-8">
      <section className="admin-emp-card space-y-3">
        <SectionTitle
          title="Monthly closing"
          sub="Close locks the attendance period for reporting. Closing ≠ Paid — salary payment status is never changed here."
          right={<input type="month" className="field w-auto" aria-label="Close month" value={asText(month)} onChange={(e) => onMonthChange(e.target.value)} />}
        />
        <div className="flex flex-wrap items-center gap-2">
          <span className={`chip font-semibold ${isClosed ? "bg-destructive/10 text-destructive" : "bg-primary/10 text-primary"}`}>
            {isClosed ? "Closed" : "Open"}
          </span>
          {!isClosed ? (
            <button type="button" className="btn-primary" onClick={onClose}>
              Close month
            </button>
          ) : (
            <>
              <input
                ref={reopenReasonRef}
                data-testid="admin-reopen-reason"
                className="field min-w-[220px] flex-1"
                placeholder="Reopen reason (required)"
                value={asText(reopenReason)}
                onChange={(e) => setReopenReason(e.target.value)}
                onInput={(e) => setReopenReason((e.target as HTMLInputElement).value)}
                aria-label="Reopen reason"
              />
              <button type="button" className="btn-ghost" onClick={onReopen}>
                Reopen month
              </button>
            </>
          )}
        </div>
        {monthRec?.closedAt && (
          <p className="text-sm text-muted-foreground">
            Closed by {monthRec.closedBy} · {new Date(monthRec.closedAt).toLocaleString()}
            {monthRec.reopenReason ? ` · Last reopen: ${asText(monthRec.reopenReason)}` : ""}
          </p>
        )}
        {closeMsg && <p className="text-sm font-medium text-primary">{closeMsg}</p>}
      </section>

      <section className="admin-emp-card space-y-3">
        <SectionTitle
          title="Payroll export"
          sub="Month salary workbook matches the Shaheen template (real Excel formulas). CSV remains hours-only — no bank/IBAN."
          right={
            <input
              type="month"
              className="field w-auto"
              aria-label="Payroll month"
              value={asText(month)}
              onChange={(e) => onMonthChange(e.target.value)}
            />
          }
        />
        <div className="admin-toolbar flex-wrap">
          <button
            type="button"
            className="btn-primary"
            data-testid="admin-monthly-salary-excel"
            onClick={exportMonthlySalaryExcel}
          >
            Download Monthly Salary Excel
          </button>
          <input
            type="date"
            className="field w-auto"
            aria-label="Payroll range from"
            value={asText(from)}
            onChange={(e) => e.target.value && setFrom(e.target.value)}
          />
          <span className="text-sm text-muted-foreground" aria-hidden>
            to
          </span>
          <input
            type="date"
            className="field w-auto"
            aria-label="Payroll range to"
            value={asText(to)}
            onChange={(e) => e.target.value && setTo(e.target.value)}
          />
          <button
            type="button"
            className="btn-ghost"
            onClick={() =>
              downloadPayrollCsv(
                data,
                from,
                to,
                (from == null ? "" : typeof from === "string" ? from : String(from)).slice(0, 7),
              )
            }
          >
            Export Payroll CSV
          </button>
        </div>
      </section>
      <section>
        <SectionTitle
          title="CEO daily reports"
          sub="Sharp forest/gold daily PDFs from the selected date (live attendance). Violations in red."
          right={<input type="date" className="field w-auto" value={asText(date)} onChange={(e) => e.target.value && setDate(e.target.value)} />}
        />
        <div className="grid gap-3 md:grid-cols-3">
          <Card
            title="Combined daily"
            sub="Attendance + performance in one sheet"
            make={() => [dailyCombined(data, date)]}
            name={`daily-combined-${date}`}
            onPdf={() => exportDaily("combined")}
          />
          <Card
            title="Daily attendance"
            sub="Punches, breaks, hours, remarks, notes"
            make={() => [dailyAttendance(data, date)]}
            name={`daily-attendance-${date}`}
            onPdf={() => exportDaily("attendance")}
          />
          <Card
            title="Daily performance"
            sub="Ratings, violations and notes"
            make={() => [dailyPerformance(data, date)]}
            name={`daily-performance-${date}`}
            onPdf={() => exportDaily("performance")}
          />
        </div>
      </section>
      <section>
        <SectionTitle
          title="Monthly reports"
          sub="Premium Shaheen Transport LLC PDF (forest green / gold). Portal UI stays navy/orange. Management Summary for leadership; Full HR Audit includes sensitive note text."
          right={<input type="month" className="field w-auto" value={asText(month)} onChange={(e) => onMonthChange(e.target.value)} aria-label="Report month" />}
        />
        <div className="grid gap-3 md:grid-cols-2">
          <div className="admin-emp-card flex flex-col justify-between gap-3 md:col-span-2">
            <div>
              <h3 className="font-bold tracking-tight">Monthly Combined PDF</h3>
              <p className="mt-0.5 text-sm leading-snug text-muted-foreground">
                Sections A–F from the selected month. Same verified attendance calculations; no bank/IBAN; no invented signatures.
              </p>
            </div>
            <div className="admin-toolbar flex-wrap">
              <button type="button" className="btn-primary" onClick={() => exportMonthly("management")}>
                Management Summary PDF
              </button>
              <button type="button" className="btn-primary" onClick={() => exportMonthly("audit")}>
                Full HR Audit PDF
              </button>
              <button
                type="button"
                className="btn-ghost"
                onClick={() =>
                  downloadCsv(
                    [...monthlyAttendance(data, month), ...monthlyPerformance(data, month), ...monthlyOvertime(data, month)],
                    `monthly-combined-${month}.csv`,
                  )
                }
              >
                Combined CSV
              </button>
            </div>
          </div>

          <div className="admin-emp-card flex flex-col justify-between gap-3 md:col-span-2" data-testid="team-attendance-report-card">
            <div>
              <h3 className="font-bold tracking-tight">Monthly Team Attendance</h3>
              <p className="mt-0.5 text-sm leading-snug text-muted-foreground">
                All employees as one team — Present days, Leave (reason + day), Absent (day). Separate from combined / individual PDFs.
              </p>
            </div>
            <div className="admin-toolbar flex-wrap">
              <button
                type="button"
                className="btn-primary"
                data-testid="admin-team-attendance-pdf"
                onClick={exportTeamAttendance}
              >
                Download PDF
              </button>
            </div>
          </div>

          <div className="admin-emp-card flex flex-col justify-between gap-3 md:col-span-2">
            <div>
              <h3 className="font-bold tracking-tight">Individual Employee Report</h3>
              <p className="mt-0.5 text-sm leading-snug text-muted-foreground">
                One employee, selected month — attendance facts, statements, and assessment ratings. No banking or salary.
              </p>
            </div>
            <div className="admin-toolbar flex-wrap">
              <select
                className="field w-auto min-w-[200px]"
                aria-label="Employee for report"
                value={asText(empId)}
                onChange={(e) => setEmpId(e.target.value)}
              >
                <option value="">Select employee</option>
                {employees.map((e) => (
                  <option key={asText(e.id)} value={asText(e.id)}>
                    {asText(e.name)}
                  </option>
                ))}
              </select>
              <button type="button" className="btn-primary" onClick={exportEmployee}>
                Employee Report PDF
              </button>
            </div>
          </div>

          <div className="admin-emp-card flex flex-col gap-3 md:col-span-2" data-testid="workforce-performance-card">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="font-bold tracking-tight">Monthly Workforce Performance</h3>
                <p className="mt-0.5 text-sm leading-snug text-muted-foreground">
                  Automatic 3-page scorecard from live attendance / OT / performance. Auto-includes staff with records;
                  optional HR exclude is per-month only (Nov 2026 defaults exclude Toqeer).
                </p>
              </div>
              <span
                className={`chip font-semibold ${
                  wfReport?.status === "ready"
                    ? "bg-primary/10 text-primary"
                    : wfReport?.status === "needs_review"
                      ? "bg-destructive/10 text-destructive"
                      : "bg-muted text-muted-foreground"
                }`}
              >
                {workforceStatusLabel(month, wfReport?.status ?? "empty")}
              </span>
            </div>
            <div className="text-xs text-muted-foreground space-y-0.5">
              {wfReport?.generatedAt ? (
                <p>
                  Generated {new Date(wfReport.generatedAt).toLocaleString()}
                  {wfReport.updatedAt && wfReport.updatedAt !== wfReport.generatedAt
                    ? ` · Updated ${new Date(wfReport.updatedAt).toLocaleString()}`
                    : ""}
                  {wfReport.version ? ` · v${wfReport.version}` : ""}
                </p>
              ) : (
                <p>Waiting for first automatic generation…</p>
              )}
              {wfReport?.summary ? <p>{wfReport.summary}</p> : null}
              {wfReport?.status === "needs_review" && wfReport.issues.length > 0 ? (
                <p className="text-destructive">{wfReport.issues[0]}</p>
              ) : null}
              <p title={edgeCronBlocker || WORKFORCE_EDGE_CRON_BLOCKER}>
                Server schedule: Needs Review — local Admin auto-generation is active (Lovable Cloud Edge cron blocked).
              </p>
            </div>
            {monthEmployees.length > 0 && (
              <div className="rounded-md border border-border/60 p-2">
                <p className="mb-1 text-xs font-semibold text-muted-foreground">Include employees (uncheck to exclude this month only)</p>
                <div className="flex max-h-28 flex-wrap gap-x-3 gap-y-1 overflow-y-auto text-sm">
                  {monthEmployees.map((e) => (
                    <label key={e.id} className="inline-flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={!defaultExcluded.has(e.id)}
                        onChange={() => toggleWfExclude(e.id)}
                        aria-label={`Include ${e.name}`}
                      />
                      <span>{e.name}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
            <div className="admin-toolbar flex-wrap">
              <button type="button" className="btn-primary" onClick={() => void onWfPreview()}>
                Preview
              </button>
              <button type="button" className="btn-primary" onClick={() => void onWfDownload()}>
                Download
              </button>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => void ensureWfReport().then((r) => setCloseMsg(workforceStatusLabel(month, r.report.status)))}
              >
                Regenerate now
              </button>
            </div>
            {wfReport?.history && wfReport.history.length > 0 && (
              <details className="text-xs text-muted-foreground">
                <summary className="cursor-pointer font-semibold">Version history ({wfReport.history.length})</summary>
                <ul className="mt-1 space-y-0.5">
                  {wfReport.history.map((h) => (
                    <li key={`${h.version}-${h.at}`}>
                      v{h.version} · {workforceStatusLabel(month, h.status)} · {new Date(h.at).toLocaleString()} · {h.summary}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>

          <Card title="Monthly attendance" sub="Days, hours, late, over break, miss punches, leaves, notes" make={() => monthlyAttendance(data, month)} name={`monthly-attendance-${month}`} onPdf={() => downloadStandaloneMonthlyPdf(data, { kind: "attendance", month, company })} />
          <Card title="Monthly performance" sub="Rating counts, violation days, notes" make={() => monthlyPerformance(data, month)} name={`monthly-performance-${month}`} onPdf={() => downloadStandaloneMonthlyPdf(data, { kind: "performance", month, company })} />
          <Card title="Overtime & additional days" sub="OT and HR-marked Additional Days only (never auto from Sunday)" make={() => monthlyOvertime(data, month)} name={`monthly-overtime-${month}`} onPdf={() => downloadStandaloneMonthlyPdf(data, { kind: "overtime", month, company })} />
        </div>
      </section>
    </div>
  );
}
