import { useMemo, useState, useSyncExternalStore } from "react";
import { normalizeDayRec, useApp } from "@/admin/lib/store";
import { companyHolidayAttendance, companyOffApplies, isGeneratedCompanyHoliday } from "@/admin/lib/company-holiday-attendance";
import { useAdminNav } from "@/admin/lib/admin-nav";
import { useMonthClosing } from "@/admin/lib/month-closing";
import { resolveDeptAsOf } from "@/admin/lib/shift-assignment";
import { useWorkDate } from "@/admin/lib/workdate";
import {
  applyCompanyPaidOffStatus,
  applyCompOffStatus,
  applyHolidayWorkedStatus,
  evaluateCompanyOffEmployee,
  holidayDailyPayPkr,
  nextCalendarDay,
} from "@/admin/lib/company-off-eval";
import { getSyncStatus, subscribeSync } from "@/admin/lib/cloud-sync";
import { resolveBasicSalary } from "@/admin/lib/monthly-salary-resolve";
import { useMonthlySalaryReviewStore } from "@/admin/lib/monthly-salary-review-store";
import { salaryAdjKey } from "@/admin/lib/monthly-salary-types";
import { validDay } from "@/lib/accountability/model";
import { useCompanyOffStore, type CompOffCredit } from "@/admin/lib/company-off-store";
import { useEmployeeFinanceLive } from "@/admin/lib/employee-finance-live";
import { asPayrollPolicy, usePayrollPolicyStore } from "@/admin/lib/payroll-policy";
import { formatPkr } from "@/admin/lib/salary-payments";
import { SectionTitle, todayStr } from "./common";

const asText = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : String(v));

type Feedback = { text: string; error: boolean };

function ActionFeedback({ result }: { result?: Feedback | undefined }) {
  return result ? <p className={`mt-1 text-sm font-semibold ${result.error ? "text-destructive" : "text-primary"}`}
    role={result.error ? "alert" : "status"}>{result.text}</p> : null;
}

export function CompanyPaidOff() {
  const employeesRaw = useApp((s) => s.employees);
  const deptsRaw = useApp((s) => s.depts);
  const recordsRaw = useApp((s) => s.records);
  const settings = useApp((s) => s.settings);
  const setRec = useApp((s) => s.setRec);
  const addLog = useApp((s) => s.addLog);
  const allEmployees = Array.isArray(employeesRaw) ? employeesRaw : [];
  const employees = allEmployees.filter((e) => !e.inactive);
  const employeeName = (id: string) => allEmployees.find((e) => e.id === id)?.name || id;
  const depts = Array.isArray(deptsRaw) ? deptsRaw : [];
  const records =
    recordsRaw && typeof recordsRaw === "object" && !Array.isArray(recordsRaw) ? recordsRaw : {};

  const events = useCompanyOffStore((s) => s.events);
  const credits = useCompanyOffStore((s) => s.credits);
  const outcomes = useCompanyOffStore((s) => s.outcomes);
  const extraPays = useCompanyOffStore((s) => s.extraPays);
  const upsertEvent = useCompanyOffStore((s) => s.upsertEvent);
  const removeEvent = useCompanyOffStore((s) => s.removeEvent);
  const saveOutcome = useCompanyOffStore((s) => s.saveOutcome);
  const undoApproval = useCompanyOffStore((s) => s.undoApproval);
  const grantCompCredit = useCompanyOffStore((s) => s.grantCompCredit);
  const consumeCompCredit = useCompanyOffStore((s) => s.useCompCredit);
  const convertCompCredit = useCompanyOffStore((s) => s.convertCompCredit);
  const creditBalances = useCompanyOffStore((s) => s.creditBalances);
  const decideExtraPay = useCompanyOffStore((s) => s.decideExtraPay);

  const policy = asPayrollPolicy(usePayrollPolicyStore((s) => s.policy));
  const payments = useEmployeeFinanceLive((s) => s.payments);
  const payrollProfiles = useMonthlySalaryReviewStore((s) => s.payrollProfiles);
  const adjustments = useMonthlySalaryReviewStore((s) => s.adjustments);
  const sync = useSyncExternalStore(subscribeSync, getSyncStatus, () => "connecting");

  const [date, setDate] = useState(todayStr());
  const [departmentIds, setDepartmentIds] = useState<string[]>([]);
  const [holidayScope, setHolidayScope] = useState<"company" | "selected">("company");
  const setAttendanceDate = useWorkDate((s) => s.setDate);
  const requestAttendance = useAdminNav((s) => s.requestAttendance);
  const closed = useMonthClosing((s) => s.isClosed);
  const resetRec = useApp((s) => s.resetRec);
  const [title, setTitle] = useState("Company Paid Off");
  const [note, setNote] = useState("");
  const [windowEnd, setWindowEnd] = useState("");
  const [msg, setMsg] = useState("");
  const [feedback, setFeedback] = useState<Record<string, Feedback>>({});
  const report = (key: string, text: string, error = false) =>
    setFeedback((previous) => ({ ...previous, [key]: { text, error } }));
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [useDateByCredit, setUseDateByCredit] = useState<Record<string, string>>({});

  const eventList = Array.isArray(events)
    ? [...events].sort((a, b) => b.date.localeCompare(a.date))
    : [];
  const selected =
    eventList.find((e) => e.id === selectedEventId) ??
    eventList.find((e) => e.date === date) ??
    null;

  const eligibleEmployees = useMemo(() => {
    if (!selected) return [];
    return employees.filter((e) => companyOffApplies(selected, e));
  }, [selected, employees]);

  const evals = useMemo(() => {
    if (!selected) return [];
    const follow = nextCalendarDay(selected.date);
    return eligibleEmployees.map((e) => {
      const dept = resolveDeptAsOf(e, depts, selected.date);
      return evaluateCompanyOffEmployee({
        employee: e,
        dept,
        settings,
        holidayDate: selected.date,
        holidayRec: records[selected.date]?.[e.id],
        followUpDate: follow,
        followUpRec: records[follow]?.[e.id],
      });
    });
  }, [selected, eligibleEmployees, depts, settings, records]);

  const balances = creditBalances();

  const currentEvent = eventList.find((event) => event.date === date);
  const existingLegacy = !!currentEvent && currentEvent.departmentIds === undefined;

  function chooseDate(next: string) {
    const event = eventList.find((candidate) => candidate.date === next);
    setDate(next);
    setSelectedEventId(event?.id ?? null);
    setTitle(event?.title ?? "Company Paid Off");
    setNote(event?.note ?? "");
    setWindowEnd(event?.replacementWindowEnd ?? "");
    setDepartmentIds(event?.departmentIds ?? []);
    setHolidayScope(event?.departmentIds?.length ? "selected" : "company");
  }

  const createEvent = () => {
    if (closed(date.slice(0, 7))) {
      setMsg("Reopen this month before changing holiday attendance.");
      return;
    }
    if (!existingLegacy && holidayScope === "selected" && departmentIds.length === 0) {
      setMsg("Select at least one department or shift.");
      return;
    }
    const scope = existingLegacy ? {} : { departmentIds: holidayScope === "company" ? [] : departmentIds };
    const r = upsertEvent({ date, title, note, replacementWindowEnd: windowEnd || null, createdBy: "HR", ...scope });
    if (!r.ok) {
      setMsg(r.error);
      return;
    }
    setSelectedEventId(r.event.id);
    let entered = 0;
    if (r.event.departmentIds !== undefined) {
      const eligible = new Set(employees.filter((e) => companyOffApplies(r.event, e)).map((e) => e.id));
      const day = useApp.getState().records[date] ?? {};
      for (const [employeeId, rec] of Object.entries(day)) {
        if (!eligible.has(employeeId) && isGeneratedCompanyHoliday(rec, r.event.id)) resetRec(date, employeeId);
      }
      for (const employeeId of eligible) {
        if (day[employeeId]) continue;
        setRec(date, employeeId, companyHolidayAttendance(r.event));
        entered++;
      }
    }
    addLog("HR", `Company Paid Off event: ${r.event.date} ${r.event.title}`);
    setMsg(r.event.departmentIds === undefined ? `Saved event ${r.event.date}` : `Saved ${r.event.date}. Added ${entered} paid holiday attendance row(s).`);
  };

  function removeHoliday(event: (typeof eventList)[number]) {
    if (closed(event.date.slice(0, 7))) {
      setMsg("Reopen this month before removing a holiday.");
      return;
    }
    const day = useApp.getState().records[event.date] ?? {};
    if (Object.values(day).some((rec) => rec.companyHolidayId === event.id && rec.holidayAdditionalDay)) {
      setMsg("This holiday has recorded call-in work. Review those attendance entries before removing it.");
      return;
    }
    if (!confirm(`Remove ${event.title} on ${event.date}?`)) return;
    for (const [employeeId, rec] of Object.entries(day)) {
      if (isGeneratedCompanyHoliday(rec, event.id)) resetRec(event.date, employeeId);
    }
    removeEvent(event.id);
    if (event.date === date) {
      setSelectedEventId(null);
      setDepartmentIds([]);
      setHolidayScope("company");
    }
  }

  const eventApproval = (employeeId: string) =>
    outcomes.some((row) => row.eventId === selected?.id && row.employeeId === employeeId && row.approved);
  const approvalKey = (employeeId: string) => `approval:${selected?.id}:${employeeId}`;
  const eligibleForBulk = evals.filter((row) => row.safeBulkApprove && !eventApproval(row.employeeId));
  const eventClosed = !!selected && closed(selected.date.slice(0, 7));

  const approveEval = (employeeId: string) => {
    if (!selected || eventClosed || eventApproval(employeeId)) return false;
    const evaluation = evals.find((row) => row.employeeId === employeeId);
    if (!evaluation) return false;
    const current = useApp.getState().records[selected.date]?.[employeeId];
    let grantedCreditId: string | null = null;
    if (evaluation.workedHoliday) {
      const credit = grantCompCredit({ employeeId, sourceEventId: selected.id, sourceDate: selected.date });
      if (!credit.ok) {
        report(approvalKey(employeeId), credit.error, true);
        return false;
      }
      if (credit.created) grantedCreditId = credit.credit.id;
      setRec(selected.date, employeeId, applyHolidayWorkedStatus(current));
    } else {
      setRec(selected.date, employeeId, applyCompanyPaidOffStatus(current));
    }
    saveOutcome({
      eventId: selected.id, employeeId, holidayDate: selected.date,
      scenario: evaluation.scenario, label: evaluation.label, approved: true,
      attendanceChange: { before: current ?? null, after: useApp.getState().records[selected.date]![employeeId]! },
      grantedCreditId,
    });
    addLog("HR", `Company Off approved: ${employeeName(employeeId)} ${selected.date}`);
    report(approvalKey(employeeId), evaluation.workedHoliday
      ? "Holiday work approved. Open Holiday credits below to use the credit."
      : "Paid holiday marked in Attendance.");
    return true;
  };

  function resetApproval(employeeId: string) {
    if (!selected || closed(selected.date.slice(0, 7))) return;
    const name = employeeName(employeeId);
    if (!confirm(`Undo holiday approval for ${name} on ${selected.date}?`)) return;
    const result = undoApproval(selected.id, employeeId);
    if (!result.ok) {
      report(approvalKey(employeeId), result.error, true);
      return;
    }
    const change = result.outcome.attendanceChange;
    const current = useApp.getState().records[selected.date]?.[employeeId];
    const canRestore = change && current &&
      JSON.stringify(normalizeDayRec(current)) === JSON.stringify(normalizeDayRec(change.after));
    if (canRestore) {
      if (change.before) setRec(selected.date, employeeId, change.before, true);
      else resetRec(selected.date, employeeId);
    }
    addLog("HR", `Company Off approval undone: ${name} ${selected.date}`);
    report(approvalKey(employeeId), canRestore
      ? "Approval undone. Previous attendance restored."
      : "Approval undone. Review this employee's attendance if it also needs correcting.");
  }

  const bulkApproveSafe = () => {
    const count = eligibleForBulk.filter((row) => approveEval(row.employeeId)).length;
    report(`bulk:${selected?.id}`, `Approved ${count} staff record(s). Each approved row now shows its result.`);
  };

  const applyCreditAsCompOff = (credit: CompOffCredit) => {
    const day = useDateByCredit[credit.id] ?? "";
    const fail = (message: string) => report(credit.id, message, true);
    if (!validDay(day)) return fail("Choose a Comp Off date first.");
    if (day <= credit.sourceDate) return fail("Choose a date after the holiday worked.");
    if (closed(day.slice(0, 7))) return fail("That month's attendance is closed. Choose an open date.");
    const existing = useApp.getState().records[day]?.[credit.employeeId];
    if (existing && (existing.status !== "absent" || existing.holidayWorked || existing.otMarked ||
      existing.extraMarked || existing.verifiedWorkedHours != null ||
      [existing.in, existing.out, existing.bin, existing.bout].some((punch) => punch != null))) {
      return fail("That date already has attendance. Choose an empty date or review the existing entry first.");
    }
    const result = consumeCompCredit(credit.id, day);
    if (!result.ok) return fail(result.error || "Could not use the credit.");
    setRec(day, credit.employeeId, applyCompOffStatus(existing));
    addLog("HR", `Comp Off used credit ${credit.id} on ${day}`);
    report(credit.id, `Comp Off marked for ${day}. The credit is now used.`);
  };

  function conversionFor(credit: CompOffCredit) {
    const month = credit.sourceDate.slice(0, 7);
    if (closed(month)) return { ok: false as const, message: "Reopen the holiday's payroll month before converting this credit." };
    const basic = resolveBasicSalary({
      employeeId: credit.employeeId, month, payments,
      profile: payrollProfiles[credit.employeeId] ?? null,
      adjustmentBasic: adjustments[salaryAdjKey(month, credit.employeeId)]?.basicSalaryPkr ?? null,
    });
    if (basic.amountPkr == null || basic.amountPkr <= 0 || basic.source === "prior_payment") {
      return { ok: false as const, message: `Enter a positive monthly basic for ${month} in Payroll or Salary Pay before converting.` };
    }
    const pay = holidayDailyPayPkr(basic.amountPkr, policy);
    if (!pay.ok) return { ok: false as const, message: "Set and confirm the working-days divisor in Payroll Verify before converting." };
    if (pay.amountPkr <= 0) return { ok: false as const, message: "The calculated daily pay is zero. Review the employee's monthly basic and payroll divisor." };
    return { ok: true as const, basic: basic.amountPkr, amount: pay.amountPkr };
  }

  const convertCredit = (credit: CompOffCredit) => {
    const estimate = conversionFor(credit);
    if (!estimate.ok) return report(credit.id, estimate.message, true);
    const result = convertCompCredit({ creditId: credit.id, monthlyBasicPkr: estimate.basic, policy, decidedBy: "HR" });
    if (!result.ok) return report(credit.id, result.error, true);
    const amount = formatPkr(result.extraPay.amountPkr ?? 0);
    addLog("HR", `Converted holiday credit → Extra Paid Day ${amount}`);
    report(credit.id, `Converted to ${amount}. Approved in the Holiday pay ledger below.`);
  };

  return (
    <div className="space-y-4">
      <SectionTitle
        title="Company Paid Off & Compensatory Days"
        sub="Set company holidays by department. Earlier holiday credits can be exchanged for a paid day off or holiday pay."
      />

      <section className="admin-emp-card space-y-3" aria-label="Create company paid off event">
        <h3 className="font-bold">Create / edit event</h3>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-sm">
            Date
            <input
              type="date"
              className="field mt-1"
              value={date}
              onChange={(e) => e.target.value && chooseDate(e.target.value)}
              data-testid="company-off-date"
            />
          </label>
          <label className="text-sm sm:col-span-2">
            Title
            <input
              className="field mt-1"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <label className="text-sm">
            Replacement window end (optional)
            <input
              type="date"
              className="field mt-1"
              value={windowEnd}
              onChange={(e) => setWindowEnd(e.target.value)}
            />
          </label>
          <label className="text-sm sm:col-span-2 lg:col-span-4">
            Note
            <input className="field mt-1" value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
        </div>
        {!existingLegacy && (
          <fieldset className="rounded-lg border p-3">
            <legend className="px-1 text-sm font-bold">Departments / shifts off</legend>
            <div className="flex flex-wrap gap-3 text-sm">
              <label className="flex items-center gap-2">
                <input type="radio" name="holiday-scope" checked={holidayScope === "company"} onChange={() => setHolidayScope("company")} /> Whole company
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" name="holiday-scope" checked={holidayScope === "selected"} onChange={() => setHolidayScope("selected")} /> Selected departments / shifts
              </label>
            </div>
            {holidayScope === "selected" && <div className="mt-2 flex flex-wrap gap-3 text-sm">
              {depts.map((dept) => <label key={dept.id} className="flex items-center gap-2">
                <input type="checkbox" checked={departmentIds.includes(dept.id)}
                  onChange={(e) => setDepartmentIds((current) => e.target.checked ? [...current, dept.id] : current.filter((id) => id !== dept.id))} />
                {dept.name}
              </label>)}
            </div>}
            <p className="mt-2 text-sm text-muted-foreground">Save one date at a time. The selected staff are marked Company Holiday on attendance rows that are still empty.</p>
          </fieldset>
        )}
        <div className="admin-toolbar gap-2">
          <button
            type="button"
            className="btn-primary"
            onClick={createEvent}
            data-testid="company-off-save-event"
          >
            Save event
          </button>
          {msg && <span className="text-sm font-semibold text-muted-foreground">{msg}</span>}
        </div>
      </section>

      <section className="admin-emp-card space-y-2" aria-label="Events list">
        <h3 className="font-bold">Events</h3>
        {eventList.length === 0 ? (
          <p className="text-sm text-muted-foreground">No company paid-off events yet.</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {eventList.map((ev) => (
              <li key={ev.id} className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className={`btn-ghost ${selected?.id === ev.id ? "font-bold text-primary" : ""}`}
                  onClick={() => {
                    chooseDate(ev.date);
                    setSelectedEventId(ev.id);
                  }}
                >
                  {ev.date} — {ev.title}{ev.departmentIds !== undefined
                    ? ` · ${ev.departmentIds.length ? ev.departmentIds.map((id) => depts.find((d) => d.id === id)?.name ?? id).join(", ") : "Whole company"}`
                    : ""}
                </button>
                <button
                  type="button"
                  className="text-xs text-destructive"
                  onClick={() => removeHoliday(ev)}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {selected?.departmentIds !== undefined && (
        <section className="admin-emp-card space-y-2" aria-label="Holiday attendance">
          <h3 className="font-bold">Holiday attendance — {selected.date}</h3>
          <p className="text-sm">{eligibleEmployees.length} eligible staff. For anyone the company called in, select <strong>Called in · Additional Day</strong> in Attendance and enter actual work hours.</p>
          <button className="btn-ghost" type="button" onClick={() => {
            setAttendanceDate(selected.date);
            requestAttendance("all");
          }}>Open holiday attendance</button>
        </section>
      )}
      {selected && selected.departmentIds === undefined && (
        <section
          className="admin-emp-card space-y-3"
          aria-label="Auto evaluation"
          data-testid="company-off-eval"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold">Review holiday attendance · {selected.date}</h3>
            <button
              type="button"
              className="btn-ghost text-sm"
              onClick={bulkApproveSafe}
              disabled={eventClosed || eligibleForBulk.length === 0}
              data-testid="company-off-bulk-approve"
            >
              Approve ready rows ({eligibleForBulk.length})
            </button>
          </div>
          <p className="text-sm text-muted-foreground">
            Staff who took the holiday get a paid holiday in Attendance. Staff who worked can receive one holiday credit. Check the punches before approving a row marked Review needed.
          </p>
          {eventClosed && <p role="status" className="text-sm text-muted-foreground">Reopen this payroll month to change approvals.</p>}
          <ActionFeedback result={feedback[`bulk:${selected.id}`]} />
          <div className="overflow-x-auto">
            <table className="admin-table w-full min-w-[720px] text-left text-sm">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Attendance result</th>
                  <th>Detail</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {evals.map((ev) => {
                  const approved = eventApproval(ev.employeeId);
                  const credit = credits.find((c) => c.sourceEventId === selected.id && c.employeeId === ev.employeeId);
                  return (
                    <tr key={ev.employeeId}>
                      <td>{employeeName(ev.employeeId)}</td>
                      <td>
                        <span className={`chip font-bold ${ev.needsHrReview && !approved ? "bg-amber-100 text-amber-900" : "bg-teal-100 text-teal-900"}`}>
                          {ev.workedHoliday ? "Worked on the holiday" : "Paid holiday"}
                        </span>
                        {ev.needsHrReview && !approved && <p className="mt-1 text-sm font-semibold">Review needed</p>}
                      </td>
                      <td className="text-muted-foreground">{ev.needsHrReview && !approved
                        ? "Following-day attendance is incomplete. Confirm the holiday punches first."
                        : ev.workedHoliday ? "Eligible for one holiday credit." : "Regular paid holiday in Attendance."}</td>
                      <td>
                        {approved ? <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-primary">{credit ? `Credit ${credit.status}` : "Paid holiday marked"}</span>
                            <button type="button" className="btn-secondary" disabled={eventClosed}
                              onClick={() => resetApproval(ev.employeeId)}>Undo approval</button>
                          </div>
                          : <button type="button" className="btn-primary" disabled={eventClosed}
                            onClick={() => approveEval(ev.employeeId)} data-testid={`company-off-approve-${ev.employeeId}`}>
                            {ev.workedHoliday ? "Approve holiday credit" : "Mark paid holiday"}
                          </button>}
                        <ActionFeedback result={feedback[approvalKey(ev.employeeId)]} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section
        className="admin-emp-card space-y-2"
        aria-label="Comp credits and holiday pay"
        data-testid="company-off-credits"
      >
        <div className="flex flex-wrap gap-3 text-sm">
          <span className="chip bg-sky-100 font-semibold text-sky-900">
            Available {balances.available}
          </span>
          <span className="chip bg-slate-100 font-semibold text-slate-800">
            Used {balances.used}
          </span>
          <span className="chip bg-emerald-100 font-semibold text-emerald-900">
            Converted {balances.converted}
          </span>
        </div>

        <h3 className="font-bold">Holiday credits</h3>
        <p className="text-sm text-muted-foreground">Each credit can be used once. Choose a date for a paid day off, or convert it to holiday pay at the employee's daily salary rate.</p>
        {!credits.length ? (
          <p className="text-sm text-muted-foreground">No holiday credits.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {credits.map((credit) => {
              const quote = credit.status === "available" ? conversionFor(credit) : null;
              const pay = extraPays.find((item) => item.id === credit.convertedExtraPayId);
              return (
                <li key={credit.id} className="space-y-2 rounded-lg border border-border px-3 py-2">
                  <div><strong>{employeeName(credit.employeeId)}</strong> · Holiday {credit.sourceDate} · <b>{credit.status === "available"
                    ? "Available" : credit.status === "used" ? `Used as Comp Off on ${credit.usedOnDate}`
                    : `Converted to holiday pay${pay?.amountPkr != null ? ` · ${formatPkr(pay.amountPkr)}` : ""}`}</b></div>
                  {quote && (
                    <>
                      <div className="flex flex-wrap items-end gap-2">
                        <label className="text-sm font-semibold">Comp Off date
                          <input type="date" className="field mt-1 w-auto"
                            min={nextCalendarDay(credit.sourceDate)}
                            value={useDateByCredit[credit.id] ?? ""}
                            onChange={(e) => setUseDateByCredit((prev) => ({ ...prev, [credit.id]: e.target.value }))}
                            data-testid={`company-off-use-date-${credit.id}`} />
                        </label>
                        <button type="button" className="btn-ghost" onClick={() => applyCreditAsCompOff(credit)}
                          data-testid={`company-off-use-${credit.id}`}>Use as Comp Off</button>
                        <button type="button" className="btn-primary" disabled={!quote.ok}
                          onClick={() => convertCredit(credit)} data-testid={`company-off-convert-${credit.id}`}>
                          {quote.ok ? `Convert to ${formatPkr(quote.amount)} holiday pay` : "Convert to holiday pay"}
                        </button>
                      </div>
                      {!quote.ok && <p className="text-sm text-muted-foreground">{quote.message}</p>}
                    </>
                  )}
                  <ActionFeedback result={feedback[credit.id]} />
                  {(credit.usedOnDate || validDay(useDateByCredit[credit.id] ?? "")) && (
                    <button type="button" className="btn-ghost" onClick={() => {
                      setAttendanceDate(credit.usedOnDate ?? useDateByCredit[credit.id]!);
                      requestAttendance("all");
                    }}>Open date in Attendance</button>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        <h3 className="mt-4 font-bold">Extra holiday pay ledger (salary daily rate)</h3>
        {(Array.isArray(extraPays) ? extraPays : []).length === 0 ? (
          <p className="text-sm text-muted-foreground">No holiday extra pay rows.</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {extraPays.map((r) => (
              <li key={r.id}>
                {asText(employees.find((e) => e.id === r.employeeId)?.name)} · {r.holidayDate} ·{" "}
                {r.amountPkr != null ? formatPkr(r.amountPkr) : "Needs Policy Confirmation"} ·{" "}
                {r.status}
                {r.status === "pending" && r.amountPkr != null && (
                  <button
                    type="button"
                    className="ml-2 text-xs font-semibold text-primary underline"
                    disabled={closed(r.holidayDate.slice(0, 7))}
                    onClick={() => {
                      const result = decideExtraPay(r.id, "approved", "HR");
                      report(r.id, result.ok ? "Holiday pay approved." : result.error || "Could not approve holiday pay.", !result.ok);
                    }}
                  >
                    Approve pay
                  </button>
                )}
                <ActionFeedback result={feedback[r.id]} />
              </li>
            ))}
          </ul>
        )}
        <p role="status" className="text-sm font-semibold text-muted-foreground">
          {sync === "synced" ? "Cloud up to date." : sync === "error" ? "Cloud save failed. Your browser has the changes." : "Cloud sync pending. See the dashboard save status."}
        </p>
      </section>
    </div>
  );
}
