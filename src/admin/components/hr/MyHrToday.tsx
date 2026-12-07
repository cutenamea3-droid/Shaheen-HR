import { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "@/admin/lib/store";
import { prettyDate } from "@/admin/lib/calc";
import { buildHrToday, openTasksDue, type HrTodayIssueKind } from "@/admin/lib/hr-today";
import { useEmployeeFinanceMock } from "@/admin/lib/employee-finance-mock";
import { useEmployeeFinanceLive } from "@/admin/lib/employee-finance-live";
import { shouldShowFinanceMockUi } from "@/admin/lib/employee-finance-mode";
import { useAdminNav, type AttFocus } from "@/admin/lib/admin-nav";
import {
  buildDailyAttendanceReminder,
  buildMonthCloseLeaveReminder,
  completeBankMissionsForEmployees,
  shouldCreateAttendanceMission,
  useHrReminders,
} from "@/admin/lib/hr-reminders";
import { useCompanyOffStore } from "@/admin/lib/company-off-store";
import { previousIsoDay, shiftIsoDay, useAdminDateHotkeys } from "@/admin/lib/admin-date-nav";
import { useWorkDate } from "@/admin/lib/workdate";
import { useHrAuditHistory } from "@/admin/lib/hr-audit-history";
import { usePerfFollowUps } from "@/admin/lib/perf-followups";
import { SectionTitle, todayStr } from "./common";

const asText = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : String(v));

const KIND_LABEL: Record<HrTodayIssueKind, string> = {
  missing: "Missing attendance",
  leave: "On leave",
  absent: "Absent",
  late: "Late (after grace)",
  early_out: "Early out",
  miss_punch: "Miss punch",
  review_note: "Needs review",
  low_leave_balance: "Low leave balance",
  bank_missing: "Bank incomplete",
};

const FILTERS: { id: "all" | HrTodayIssueKind; label: string }[] = [
  { id: "all", label: "All" },
  { id: "missing", label: "Missing" },
  { id: "review_note", label: "Review" },
  { id: "late", label: "Late" },
  { id: "leave", label: "Leave" },
  { id: "bank_missing", label: "Bank" },
  { id: "low_leave_balance", label: "Leave bal." },
];

/**
 * Full-page daily HR work center (Admin tab) — counterpart to Compliance “My Compliance Today”.
 * Sync status lives only in the Admin shell (SyncBadge / CloudReconnectBanner) — no duplicate chip.
 */
export function MyHrToday(_props: { localOnly?: boolean } = {}) {
  const { date, setDate } = useWorkDate();
  const [filter, setFilter] = useState<"all" | HrTodayIssueKind>("all");
  const missingBootDate = useRef("");
  const [remTitle, setRemTitle] = useState("");
  const remTitleRef = useRef<HTMLInputElement>(null);
  const [remDue, setRemDue] = useState(todayStr());
  const [remEmp, setRemEmp] = useState("");
  const [remMsg, setRemMsg] = useState("");
  const {
    employees: employeesRaw,
    depts: deptsRaw,
    records: recordsRaw,
    settings,
    tasks: tasksRaw,
  } = useApp();
  const employees = Array.isArray(employeesRaw) ? employeesRaw : [];
  const depts = Array.isArray(deptsRaw) ? deptsRaw : [];
  const records =
    recordsRaw && typeof recordsRaw === "object" && !Array.isArray(recordsRaw) ? recordsRaw : {};
  const tasks = Array.isArray(tasksRaw) ? tasksRaw : [];
  const showMockUi = shouldShowFinanceMockUi();
  // Subscribe so banking completeness chips refresh after live edits.
  useEmployeeFinanceMock((s) => s.banking);
  useEmployeeFinanceLive((s) => s.banking);
  const finance = showMockUi ? useEmployeeFinanceMock.getState() : useEmployeeFinanceLive.getState();
  const currentBanking = finance.currentBanking;
  const ensureMeta = finance.ensureMeta;
  const requestTab = useAdminNav((s) => s.requestTab);
  const requestAttendance = useAdminNav((s) => s.requestAttendance);
  // Select stable store slices — NEVER call dueOnOrBefore/openFollowUps inside the
  // zustand selector (they allocate a new array every getSnapshot → React #185
  // "Maximum update depth exceeded" after My HR Today first paint).
  const remindersRaw = useHrReminders((s) => s.reminders);
  const reminders = Array.isArray(remindersRaw) ? remindersRaw : [];
  const addReminder = useHrReminders((s) => s.add);
  const addSystemReminder = useHrReminders((s) => s.addSystem);
  const completeReminder = useHrReminders((s) => s.complete);
  const completeBySystemKey = useHrReminders((s) => s.completeBySystemKey);
  const snoozeUntilTomorrow = useHrReminders((s) => s.snoozeUntilTomorrow);
  const setPinned = useHrReminders((s) => s.setPinned);
  const [remFilter, setRemFilter] = useState<"open" | "done" | "missions">("open");
  const recordAudit = useHrAuditHistory((s) => s.record);
  const followUpsRaw = usePerfFollowUps((s) => s.followUps);
  const followUps = Array.isArray(followUpsRaw) ? followUpsRaw : [];
  const prevDay = previousIsoDay(date);

  useEffect(() => {
    for (const e of employees) ensureMeta(e.id);
  }, [employees, ensureMeta]);

  useAdminDateHotkeys({ date, setDate });

  // Filter in render — never call dueOnOrBefore inside the zustand selector (React #185).
  const dueReminders = useMemo(
    () =>
      reminders.filter((r) => {
        if (r.status === "done") return false;
        if (r.status === "snoozed" && asText(r.due) > date) return false;
        return asText(r.due) <= date;
      }),
    [reminders, date],
  );
  const doneReminders = useMemo(
    () =>
      reminders
        .filter((r) => r.status === "done" && asText(r.due) <= date)
        .slice()
        .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0)),
    [reminders, date],
  );
  const openPerfFu = useMemo(
    () => followUps.filter((f) => f.status === "open" && f.due <= date),
    [followUps, date],
  );
  const openMissions = useMemo(() => {
    const list = dueReminders.filter((r) => !!r.systemKind);
    return list.slice().sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned));
  }, [dueReminders]);
  const filteredReminders = useMemo(() => {
    if (remFilter === "done") return doneReminders;
    if (remFilter === "missions") return openMissions;
    return dueReminders
      .slice()
      .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned));
  }, [remFilter, doneReminders, openMissions, dueReminders]);

  const companyOffEvents = useCompanyOffStore((s) => s.events);
  const companyOffDates = useMemo(
    () => (Array.isArray(companyOffEvents) ? companyOffEvents : []).map((e) => e.date),
    [companyOffEvents],
  );

  useEffect(() => {
    if (!shouldCreateAttendanceMission(date, companyOffDates)) return;
    const mission = buildDailyAttendanceReminder(date);
    if (!mission.due) return;
    addSystemReminder(mission);
  }, [date, addSystemReminder, companyOffDates]);

  const bankMissingIds = useMemo(() => {
    const ids: string[] = [];
    for (const e of employees) {
      if (!currentBanking(e.id)) ids.push(e.id);
    }
    return ids;
  }, [employees, currentBanking]);

  const bankCompleteIds = useMemo(() => {
    const ids: string[] = [];
    for (const e of employees) {
      if (currentBanking(e.id)) ids.push(e.id);
    }
    return ids;
  }, [employees, currentBanking]);

  useEffect(() => {
    completeBankMissionsForEmployees(bankCompleteIds);
  }, [bankCompleteIds]);

  const summary = useMemo(
    () =>
      buildHrToday({
        date,
        employees,
        depts,
        records,
        settings,
        bankMissingIds,
      }),
    [date, employees, depts, records, settings, bankMissingIds],
  );

  // Default to Missing filter when the work date opens with Missing > 0 (desk-first).
  useEffect(() => {
    if (missingBootDate.current === date) return;
    missingBootDate.current = date;
    if (summary.missing > 0) setFilter("missing");
    else setFilter("all");
  }, [date, summary.missing]);

  const prevDaySummary = useMemo(
    () =>
      prevDay
        ? buildHrToday({
            date: prevDay,
            employees,
            depts,
            records,
            settings,
            bankMissingIds: [],
          })
        : null,
    [prevDay, employees, depts, records, settings],
  );

  useEffect(() => {
    if (!prevDay || !prevDaySummary) return;
    if (prevDaySummary.missing === 0 && employees.length > 0) {
      completeBySystemKey(`attendance-prev-day:${date}`);
    }
  }, [prevDay, prevDaySummary, employees.length, date, completeBySystemKey]);

  const dueTasks = useMemo(() => openTasksDue(tasks, date), [tasks, date]);

  const issues = filter === "all" ? summary.issues : summary.issues.filter((i) => i.kind === filter);

  const printTodayIssues = () => {
    const lines = [
      `My HR Today — ${prettyDate(date)}`,
      `Missing ${summary.missing} · Review ${summary.needsReview} · Bank ${summary.bankMissing}`,
      "",
      ...summary.issues.map(
        (i) => `- ${KIND_LABEL[i.kind]} · ${asText(i.name)} · ${asText(i.detail)}`,
      ),
    ];
    if (!summary.issues.length) lines.push("- No issues for this date.");
    const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `hr-today-issues-${date}.txt`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const chips: { label: string; value: number; focus?: AttFocus; tab?: string }[] = [
    { label: "Entered", value: summary.entered, focus: "all" },
    { label: "Missing", value: summary.missing, focus: "missing" },
    { label: "On leave", value: summary.onLeave, focus: "leave" },
    { label: "Needs review", value: summary.needsReview, focus: "review" },
    { label: "Late after grace", value: summary.lateAfterGrace, focus: "review" },
    { label: "Bank incomplete", value: summary.bankMissing, tab: "directory" },
    { label: "Low leave bal.", value: summary.lowLeaveBalances, tab: "leave" },
    { label: "HR reminders due", value: dueReminders.length },
    { label: "Perf follow-ups", value: openPerfFu.length, tab: "performance" },
  ];
  const addReminderFromForm = () => {
    const emp = employees.find((e) => e.id === remEmp);
    const nextTitle = (asText(remTitle).trim() || remTitleRef.current?.value || "").trim();
    const empName = emp ? asText(emp.name) : "";
    const dupOpen = reminders.some(
      (r) =>
        r.status === "open" &&
        asText(r.title).trim().toLowerCase() === nextTitle.toLowerCase() &&
        asText(r.due) === asText(remDue) &&
        asText(r.employeeId) === asText(remEmp),
    );
    if (dupOpen) {
      setRemMsg("Open reminder already exists with same title/date.");
      return;
    }
    const r = addReminder({
      title: nextTitle,
      due: remDue,
      ...(remEmp ? { employeeId: remEmp } : {}),
      ...(empName ? { employeeName: empName } : {}),
    });
    if ("error" in r) {
      setRemMsg(r.error);
      return;
    }
    recordAudit({
      who: "HR",
      kind: "reminder_add",
      detail: `Reminder “${asText(r.title)}” due ${asText(r.due)}`,
      month: (remDue == null ? "" : typeof remDue === "string" ? remDue : String(remDue)).slice(0, 7),
      ...(r.employeeId ? { employeeId: r.employeeId } : {}),
    });
    setRemTitle("");
    setRemEmp("");
    setRemMsg("Reminder added.");
  };

  return (
    <div className="space-y-4">
      <SectionTitle
        title="My HR Today"
        sub={`${prettyDate(date)} · Daily work center · Alt+Y / Alt+T date shortcuts`}
        right={
          <div className="admin-toolbar gap-2">
            <button type="button" className="btn-ghost" onClick={() => setDate(shiftIsoDay(date, -1))}>
              Yesterday
            </button>
            <button type="button" className="btn-ghost" onClick={() => setDate(todayStr())}>
              Today
            </button>
            <input
              type="date"
              className="field w-auto"
              aria-label="Work date"
              value={asText(date)}
              onChange={(e) => e.target.value && setDate(e.target.value)}
            />
            <button
              type="button"
              className="btn-ghost"
              title="Download today’s issues as a desk handoff list"
              onClick={printTodayIssues}
              data-testid="hr-today-print-issues"
            >
              Print today’s issues
            </button>
          </div>
        }
      />

      {summary.missing > 0 && (
        <div className="panel text-sm" role="status">
          <span className="font-semibold text-destructive">
            {summary.missing} still missing attendance for {prettyDate(date)}.
          </span>{" "}
          <button
            type="button"
            className="font-semibold text-primary underline"
            onClick={() => requestAttendance("missing")}
          >
            Open Missing in Attendance
          </button>
        </div>
      )}

      <section className="panel space-y-2" aria-label="Active missions">
        <h3 className="text-sm font-extrabold tracking-wide uppercase text-muted-foreground">
          Missions
        </h3>
        {openMissions.length ? (
          <ul className="space-y-2 text-sm">
            {openMissions.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {r.pinned ? (
                    <span className="chip mr-1 bg-primary/10 text-primary">Pinned</span>
                  ) : null}
                  <strong>{asText(r.title)}</strong>
                  {r.employeeName ? ` · ${asText(r.employeeName)}` : ""}
                  {r.note ? (
                    <span className="block text-muted-foreground">{asText(r.note)}</span>
                  ) : null}
                </span>
                <span className="flex flex-wrap gap-2">
                  {r.systemKind === "attendance_prev_day" && prevDay ? (
                    <button
                      type="button"
                      className="btn-ghost"
                      onClick={() => {
                        setDate(prevDay);
                        requestAttendance("missing", { expandIncomplete: true });
                      }}
                    >
                      Open {prettyDate(prevDay)} Missing
                    </button>
                  ) : null}
                  {r.systemKind === "bank_to_accounting" ? (
                    <button
                      type="button"
                      className="btn-ghost"
                      onClick={() =>
                        r.employeeId
                          ? useAdminNav.getState().requestEmployeeCard(r.employeeId)
                          : requestTab("directory")
                      }
                    >
                      Open Directory
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="btn-ghost"
                    title={r.pinned ? "Unpin" : "Pin (max 3)"}
                    onClick={() => {
                      const res = setPinned(r.id, !r.pinned);
                      if ("error" in res) setRemMsg(res.error);
                    }}
                  >
                    {r.pinned ? "Unpin" : "Pin"}
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => {
                      const res = snoozeUntilTomorrow(r.id, date);
                      if ("error" in res) setRemMsg(res.error);
                      else setRemMsg(`Snoozed to tomorrow`);
                    }}
                  >
                    Snooze
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => {
                      completeReminder(r.id);
                      recordAudit({
                        who: "HR",
                        kind: "reminder_done",
                        detail: `Completed mission “${asText(r.title)}”`,
                        month: asText(r.due).slice(0, 7),
                        ...(r.employeeId ? { employeeId: r.employeeId } : {}),
                      });
                    }}
                  >
                    Done
                  </button>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No open system missions for this date.</p>
        )}
        {prevDaySummary && prevDaySummary.missing > 0 && (
          <p className="text-sm">
            Previous day ({prettyDate(prevDay)}):{" "}
            <button
              type="button"
              className="font-semibold text-primary underline"
              onClick={() => {
                setDate(prevDay);
                requestAttendance("missing", { expandIncomplete: true });
              }}
            >
              {prevDaySummary.missing} still missing — Finish yesterday
            </button>
          </p>
        )}
      </section>

      <section className="panel space-y-2" aria-label="HR today summary">
        <h3 className="text-sm font-extrabold tracking-wide uppercase text-muted-foreground">Summary</h3>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-4">
          {chips.map((c) => (
            <button
              key={c.label}
              type="button"
              className="admin-stat text-left transition hover:ring-2 hover:ring-primary/40"
              onClick={() => {
                if (c.tab) requestTab(c.tab);
                else if (c.focus) requestAttendance(c.focus);
              }}
            >
              <p className="admin-stat-label">{c.label}</p>
              <p className="admin-stat-value">{c.value}</p>
            </button>
          ))}
        </div>
      </section>

      {dueTasks.length > 0 && (
        <section className="panel space-y-1" aria-label="Open tasks">
          <h3 className="text-sm font-extrabold tracking-wide uppercase text-muted-foreground">Open tasks</h3>
          <ul className="text-sm">
            {dueTasks.map((t) => (
              <li key={t.id}>
                <button type="button" className="text-left font-medium text-primary underline-offset-2 hover:underline" onClick={() => requestTab("tasks")}>
                  {asText(t.title)}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="panel space-y-3" aria-label="HR reminders">
        <h3 className="text-sm font-extrabold tracking-wide uppercase text-muted-foreground">HR Reminders</h3>
        <p className="text-sm text-muted-foreground">Desk reminders for My HR Today — not push or email.</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Reminder filters">
          {(
            [
              ["open", "Open"],
              ["done", "Done"],
              ["missions", "Missions only"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`tracker-filter-btn ${remFilter === id ? "tracker-filter-btn-on" : ""}`}
              onClick={() => setRemFilter(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="admin-toolbar flex-wrap">
          <input
            ref={remTitleRef}
            data-testid="admin-reminder-title"
            className="field min-w-[160px] flex-1"
            placeholder="Reminder title"
            value={asText(remTitle)}
            onChange={(e) => setRemTitle(e.target.value)}
            onInput={(e) => setRemTitle((e.target as HTMLInputElement).value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addReminderFromForm();
              }
            }}
            aria-label="Reminder title"
          />
          <input type="date" className="field w-auto" value={asText(remDue)} onChange={(e) => e.target.value && setRemDue(e.target.value)} aria-label="Reminder due" />
          <select className="field w-auto" value={asText(remEmp)} onChange={(e) => setRemEmp(e.target.value)} aria-label="Reminder employee">
            <option value="">Optional employee</option>
            {employees.map((e) => (
              <option key={asText(e.id)} value={asText(e.id)}>
                {asText(e.name)}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn-primary"
            onClick={addReminderFromForm}
          >
            Add reminder
          </button>
          <button
            type="button"
            className="btn-ghost"
            title="Add month-close unpaid leave balance check"
            onClick={() => {
              const t = buildMonthCloseLeaveReminder(date.slice(0, 7));
              const r = addReminder(t);
              if ("error" in r) setRemMsg(r.error);
              else {
                setRemMsg("Month-close leave template added");
                setRemFilter("open");
              }
            }}
          >
            Month-close leave template
          </button>
        </div>
        {remMsg && <p className="text-sm text-primary">{remMsg}</p>}
        <ul className="space-y-2 text-sm">
          {filteredReminders.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {r.pinned ? <span className="chip mr-1 bg-primary/10 text-primary">Pinned</span> : null}
                {r.status === "snoozed" ? (
                  <span className="chip mr-1 bg-muted text-muted-foreground">Snoozed</span>
                ) : null}
                <strong>{asText(r.title)}</strong>
                {r.employeeName ? ` · ${asText(r.employeeName)}` : ""} · due {asText(r.due)}
              </span>
              {r.status !== "done" ? (
                <span className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => {
                      const res = setPinned(r.id, !r.pinned);
                      if ("error" in res) setRemMsg(res.error);
                    }}
                  >
                    {r.pinned ? "Unpin" : "Pin"}
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => {
                      const res = snoozeUntilTomorrow(r.id, date);
                      if ("error" in res) setRemMsg(res.error);
                      else setRemMsg("Snoozed to tomorrow");
                    }}
                  >
                    Snooze
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => {
                      completeReminder(r.id);
                      const due =
                        r.due == null ? "" : typeof r.due === "string" ? r.due : String(r.due);
                      recordAudit({
                        who: "HR",
                        kind: "reminder_done",
                        detail: `Completed reminder “${asText(r.title)}”`,
                        month: due.slice(0, 7),
                        ...(r.employeeId ? { employeeId: r.employeeId } : {}),
                      });
                    }}
                  >
                    Done
                  </button>
                </span>
              ) : (
                <span className="text-muted-foreground">Done</span>
              )}
            </li>
          ))}
          {!filteredReminders.length && (
            <li className="text-muted-foreground">
              No {remFilter} reminders for {prettyDate(date)}.
            </li>
          )}
        </ul>
        {openPerfFu.length > 0 && (
          <p className="text-sm">
            <button type="button" className="font-semibold text-primary underline" onClick={() => requestTab("performance")}>
              {openPerfFu.length} performance follow-up{openPerfFu.length === 1 ? "" : "s"} due
            </button>
          </p>
        )}
      </section>

      <section className="space-y-2" aria-label="Work queue">
        <div className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              className={`tracker-filter-btn ${filter === f.id ? "tracker-filter-btn-on" : ""}`}
              onClick={() => setFilter(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="space-y-2">
          {issues.map((issue, idx) => (
            <article
              key={`${asText(issue.kind)}-${asText(issue.employeeId)}-${idx}`}
              className="admin-emp-card flex flex-wrap items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <p className="font-semibold">{asText(issue.name)}</p>
                <p className="text-sm text-muted-foreground">
                  <span className="chip mr-2 bg-muted/70">{KIND_LABEL[issue.kind]}</span>
                  {asText(issue.detail)}
                </p>
              </div>
              <button
                type="button"
                className="btn-ghost shrink-0"
                onClick={() => {
                  if (issue.openTab === "attendance") requestAttendance("review");
                  else requestTab(issue.openTab);
                }}
              >
                Open {issue.openTab === "directory" ? "Directory" : issue.openTab === "leave" ? "Leave" : "Attendance"}
              </button>
            </article>
          ))}
          {!issues.length && (
            <p className="panel text-sm text-muted-foreground">Nothing in this filter for {prettyDate(date)}.</p>
          )}
        </div>
      </section>
    </div>
  );
}
