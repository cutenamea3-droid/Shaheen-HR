import { useMemo, useState } from "react";
import { useApp } from "@/admin/lib/store";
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
  nextCalendarDay,
} from "@/admin/lib/company-off-eval";
import { useCompanyOffStore } from "@/admin/lib/company-off-store";
import { useEmployeeFinanceLive } from "@/admin/lib/employee-finance-live";
import { asPayrollPolicy, usePayrollPolicyStore } from "@/admin/lib/payroll-policy";
import { formatPkr } from "@/admin/lib/salary-payments";
import { SectionTitle, todayStr } from "./common";

const asText = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : String(v));

const SCENARIO_TONE: Record<string, string> = {
  A: "bg-teal-100 text-teal-900",
  B: "bg-sky-100 text-sky-900",
  C: "bg-emerald-100 text-emerald-900",
  D: "bg-amber-100 text-amber-900",
};

/**
 * Company Paid Off & Compensatory Days — events, auto A–D evaluation, holiday credit ledger.
 * Compact fix to existing section (not a full redesign).
 */
export function CompanyPaidOff() {
  const employeesRaw = useApp((s) => s.employees);
  const deptsRaw = useApp((s) => s.depts);
  const recordsRaw = useApp((s) => s.records);
  const settings = useApp((s) => s.settings);
  const setRec = useApp((s) => s.setRec);
  const addLog = useApp((s) => s.addLog);
  const employees = Array.isArray(employeesRaw) ? employeesRaw.filter((e) => !e.inactive) : [];
  const depts = Array.isArray(deptsRaw) ? deptsRaw : [];
  const records =
    recordsRaw && typeof recordsRaw === "object" && !Array.isArray(recordsRaw) ? recordsRaw : {};

  const events = useCompanyOffStore((s) => s.events);
  const credits = useCompanyOffStore((s) => s.credits);
  const extraPays = useCompanyOffStore((s) => s.extraPays);
  const upsertEvent = useCompanyOffStore((s) => s.upsertEvent);
  const removeEvent = useCompanyOffStore((s) => s.removeEvent);
  const saveOutcome = useCompanyOffStore((s) => s.saveOutcome);
  const grantCompCredit = useCompanyOffStore((s) => s.grantCompCredit);
  const consumeCompCredit = useCompanyOffStore((s) => s.useCompCredit);
  const convertCompCredit = useCompanyOffStore((s) => s.convertCompCredit);
  const creditBalances = useCompanyOffStore((s) => s.creditBalances);
  const decideExtraPay = useCompanyOffStore((s) => s.decideExtraPay);

  const policy = asPayrollPolicy(usePayrollPolicyStore((s) => s.policy));
  const payments = useEmployeeFinanceLive((s) => s.payments);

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

  const basicFor = (employeeId: string) => {
    const month = selected?.date.slice(0, 7) ?? date.slice(0, 7);
    const pay = (Array.isArray(payments) ? payments : []).find(
      (p) => p.employeeId === employeeId && p.month === month,
    );
    return pay?.amountDuePkr ?? 0;
  };

  const approveEval = (employeeId: string) => {
    if (!selected) return;
    const ev = evals.find((x) => x.employeeId === employeeId);
    if (!ev) return;
    const emp = employees.find((e) => e.id === employeeId);
    if (!emp) return;

    saveOutcome({
      eventId: selected.id,
      employeeId,
      holidayDate: selected.date,
      scenario: ev.scenario,
      label: ev.label,
      approved: true,
    });

    if (ev.scenario === "A" || (ev.scenario === "D" && !ev.workedHoliday)) {
      const cur = records[selected.date]?.[employeeId];
      setRec(selected.date, employeeId, applyCompanyPaidOffStatus(cur));
      setMsg(`Approved ${ev.scenario} for ${emp.name}`);
    } else if (ev.workedHoliday) {
      // Holiday Worked → one durable credit (available). Use later as Comp Off or convert.
      const hRec = records[selected.date]?.[employeeId];
      setRec(selected.date, employeeId, applyHolidayWorkedStatus(hRec));
      const credit = grantCompCredit({
        employeeId,
        sourceEventId: selected.id,
        sourceDate: selected.date,
      });
      if (!credit.ok) {
        setMsg(credit.error);
        return;
      }
      setMsg(
        credit.created
          ? `Approved ${ev.scenario} for ${emp.name} — credit available`
          : `Approved ${ev.scenario} for ${emp.name} (credit already exists — no duplicate)`,
      );
    } else {
      setMsg(`Approved ${ev.scenario} for ${emp.name}`);
    }

    addLog("HR", `Company Off approve ${ev.scenario}: ${emp.name} ${selected.date}`);
  };

  const bulkApproveSafe = () => {
    if (!selected) return;
    const safe = evals.filter((e) => e.safeBulkApprove);
    for (const e of safe) approveEval(e.employeeId);
    setMsg(`Bulk approved ${safe.length} safe case(s)`);
  };

  const applyCreditAsCompOff = (creditId: string, employeeId: string) => {
    const day = (useDateByCredit[creditId] || todayStr()).slice(0, 10);
    const r = consumeCompCredit(creditId, day);
    if (!r.ok) {
      setMsg(r.error || "Could not use credit");
      return;
    }
    const cur = records[day]?.[employeeId];
    setRec(day, employeeId, applyCompOffStatus(cur));
    addLog("HR", `Comp Off used credit ${creditId} on ${day}`);
    setMsg(`Comp Off applied on ${day}`);
  };

  const convertCredit = (creditId: string, employeeId: string) => {
    const basic = basicFor(employeeId);
    const r = convertCompCredit({
      creditId,
      monthlyBasicPkr: basic,
      policy,
      decidedBy: "HR",
    });
    if (!r.ok) {
      setMsg(r.error);
      return;
    }
    addLog(
      "HR",
      `Converted holiday credit → Extra Paid Day ${formatPkr(r.extraPay.amountPkr ?? 0)}`,
    );
    setMsg(`Converted to Extra Paid Day ${formatPkr(r.extraPay.amountPkr ?? 0)}`);
  };

  return (
    <div className="space-y-4">
      <SectionTitle
        title="Company Paid Off & Compensatory Days"
        sub="Holiday Extra Paid Day = monthly basic ÷ payroll divisor (not PKR 2,000). Ordinary additional days stay at the fixed rate. One credit per employee+event."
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
            <h3 className="font-bold">
              Auto evaluation — {selected.date} ({asText(selected.title)})
            </h3>
            <button
              type="button"
              className="btn-ghost text-sm"
              onClick={bulkApproveSafe}
              data-testid="company-off-bulk-approve"
            >
              Bulk approve safe ({evals.filter((e) => e.safeBulkApprove).length})
            </button>
          </div>
          <p className="text-sm text-muted-foreground">
            A Company Paid Off · B/C Holiday Worked → one credit · use as Comp Off or convert to
            Extra Paid Day · D review / neither.
          </p>
          <div className="overflow-x-auto">
            <table className="admin-table w-full min-w-[720px] text-left text-sm">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Scenario</th>
                  <th>Detail</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {evals.map((ev) => (
                  <tr key={ev.employeeId}>
                    <td>{asText(employees.find((e) => e.id === ev.employeeId)?.name)}</td>
                    <td>
                      <span className={`chip font-bold ${SCENARIO_TONE[ev.scenario] ?? ""}`}>
                        {ev.scenario} — {ev.label}
                        {ev.needsHrReview ? " · Review" : ""}
                      </span>
                    </td>
                    <td className="text-muted-foreground">{ev.detail}</td>
                    <td>
                      <button
                        type="button"
                        className="btn-primary"
                        onClick={() => approveEval(ev.employeeId)}
                        data-testid={`company-off-approve-${ev.employeeId}`}
                      >
                        Approve
                      </button>
                    </td>
                  </tr>
                ))}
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

        <h3 className="font-bold">Comp Off credits</h3>
        {(Array.isArray(credits) ? credits : []).length === 0 ? (
          <p className="text-sm text-muted-foreground">No compensatory credits.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {credits.map((c) => (
              <li
                key={c.id}
                className="flex flex-wrap items-center gap-2 rounded-md border border-border/50 px-2 py-1.5"
              >
                <span>
                  {asText(employees.find((e) => e.id === c.employeeId)?.name)} · from {c.sourceDate}{" "}
                  · <b>{c.status}</b>
                  {c.usedOnDate ? ` · used ${c.usedOnDate}` : ""}
                  {c.convertedExtraPayId ? ` · pay ${c.convertedExtraPayId}` : ""}
                </span>
                {c.status === "available" && (
                  <>
                    <input
                      type="date"
                      className="field h-8 w-auto"
                      value={useDateByCredit[c.id] || todayStr()}
                      onChange={(e) =>
                        setUseDateByCredit((prev) => ({ ...prev, [c.id]: e.target.value }))
                      }
                      data-testid={`company-off-use-date-${c.id}`}
                    />
                    <button
                      type="button"
                      className="btn-ghost text-xs"
                      onClick={() => applyCreditAsCompOff(c.id, c.employeeId)}
                      data-testid={`company-off-use-${c.id}`}
                    >
                      Use as Comp Off
                    </button>
                    <button
                      type="button"
                      className="btn-primary text-xs"
                      onClick={() => convertCredit(c.id, c.employeeId)}
                      data-testid={`company-off-convert-${c.id}`}
                    >
                      Convert to Extra Paid Day
                    </button>
                  </>
                )}
              </li>
            ))}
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
                    onClick={() => decideExtraPay(r.id, "approved", "HR")}
                  >
                    Approve pay
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">
          Divisor policy:{" "}
          {policy.workingDaysDivisor == null
            ? "unset (Needs Policy Confirmation)"
            : `${policy.workingDaysDivisor}${policy.divisorPolicyConfirmed ? " confirmed" : " unconfirmed"}`}
          . Ordinary additional-day PKR {policy.additionalDayRatePkr} is separate. Machine TZ{" "}
          {settings.machineTimeZone || "America/Los_Angeles"} · punches Asia/Karachi OK.
        </p>
      </section>
    </div>
  );
}
