import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { normalizeDept, normalizeEmployee, useApp } from "@/admin/lib/store";
import { saveNow } from "@/admin/lib/cloud-sync";
import { SUNDAY_MIN_HOURS, calcDay, fmtHours, fmtTime, leaveBalance, monthDays, prettyDate, weekday } from "@/admin/lib/calc";
import { leaveRoster, listLeaveDaysInMonth, paidLeaveSources } from "@/admin/lib/leave-management";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { dailyAttendance, downloadCsv, downloadPayrollCsv } from "@/admin/lib/reports";
import { resolveDeptAsOf } from "@/admin/lib/shift-assignment";
import { shiftVariance } from "@/admin/lib/shift-variance";
import { isDateInClosedMonth, useMonthClosing } from "@/admin/lib/month-closing";
import { emptyRec, isOfficeBoyDept, type DayRec, type Dept, type Employee, type Status } from "@/admin/lib/types";
import { useAdminNav, type AttFocus } from "@/admin/lib/admin-nav";
import {
  missPunchReviewPriority,
  sortReviewRowsByMissPunchFirst,
} from "@/admin/lib/attendance-review-order";
import { shouldShowFinanceMockUi } from "@/admin/lib/employee-finance-mode";
import { useEmployeeFinanceMock } from "@/admin/lib/employee-finance-mock";
import { useEmployeeFinanceLive } from "@/admin/lib/employee-finance-live";
import {
  buildBankToAccountingReminder,
  completeBankMissionsForEmployees,
  useHrReminders,
} from "@/admin/lib/hr-reminders";
import { shiftIsoDay, useAdminDateHotkeys } from "@/admin/lib/admin-date-nav";
import { useCompanyOffStore } from "@/admin/lib/company-off-store";
import { companyHolidayAttendance, companyOffApplies, markCompanyHolidayWorked } from "@/admin/lib/company-holiday-attendance";
import { otApprovalId, useOtApprovalStore } from "@/admin/lib/ot-approval";
import { useDensity, setDensity } from "@/lib/density";
import { loadAttendancePrefs, saveAttendancePrefs } from "@/lib/uiprefs";
import { SectionTitle, TimeInput, Toggle, Tone, todayStr } from "./common";
import { useWorkDate } from "@/admin/lib/workdate";
import {
  canAutoFillPunches,
  enableManualOverride,
  hasResolvedWarning,
  isManualOverride,
  overrideAuditDetail,
  parseWorkedHours,
  revertToAutomatic,
  verifiedWorkedMinutes,
  withResolvedWarnings,
} from "@/admin/lib/attendance-override";
import { applyCompanyPaidOffStatus, applyCompOffStatus } from "@/admin/lib/company-off-eval";
import type { AttendanceWarningKind } from "@/admin/lib/types";
import { useHrAuditHistory } from "@/admin/lib/hr-audit-history";
import { readHrLocalSessionEmail } from "@/admin/lib/hr-auth-local";
import {
  DEFAULT_MACHINE_TZ,
  normalizeMachineTimeZone,
  punchInstantIso,
} from "@/admin/lib/punch-tz";
import {
  ATT_ROW_FILTER_CHIPS,
  attendanceRecFingerprint,
  classifyAttendanceRow,
  matchesAttRowFilter,
  summarizeAttRowStatuses,
  type AttRowFilter,
} from "@/admin/lib/attendance-row-status";
import {
  applyProvisionalPresent,
  isEligibleForProvisional,
  isTempMonthEndEnabled,
  isTypicalMonthEndDate,
  reconcileProvisionalIfComplete,
  removeProvisionalPresent,
} from "@/admin/lib/temp-attendance";

const asText = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : String(v));

function hrActor(): string {
  return readHrLocalSessionEmail() || "HR";
}

function needsReview(
  e: { afterHours: boolean },
  r: DayRec,
  c: ReturnType<typeof calcDay>,
  earlyStartMin = 0,
): boolean {
  if (c.missPunch) return true;
  if (r.in != null && r.out == null && !(c.isSun && c.manualWorked)) return true;
  if (c.isSun && c.shortMin > 0) return true;
  if (c.lateLevel === "late" && !r.note) return true;
  if (c.breakLevel === "over" && !r.note) return true;
  if (earlyStartMin > 0 && r.entryMode !== "manual_override") return true;
  if (
    !c.isSun &&
    e.afterHours &&
    !r.doubleShift &&
    !c.extraDay &&
    c.worked != null &&
    c.worked >= c.shiftLen + 120
  )
    return true;
  if (!r.doubleShift && c.worked != null && c.worked > 16 * 60) return true;
  return false;
}

const FOCUS_CHIPS: { id: AttFocus; label: string }[] = [
  { id: "all", label: "All" },
  { id: "active", label: "Active" },
  { id: "leave", label: "Leave" },
  { id: "inactive", label: "Absent" },
  { id: "missing", label: "Missing" },
  { id: "review", label: "Review" },
];

type LeaveRequest = { employee: Employee; date: string; note?: string };

function LeaveDecision({
  request, records, onCommit, onCancel,
}: {
  request: LeaveRequest;
  records: Record<string, Record<string, DayRec>>;
  onCommit: (patch: Partial<DayRec>) => void;
  onCancel: () => void;
}) {
  const { employee, date } = request;
  const month = date.slice(0, 7);
  const sources = paidLeaveSources(employee, date, records);
  const previous = listLeaveDaysInMonth(month, [employee], records).filter((entry) => entry.date !== date);
  const existing = records[date]?.[employee.id];
  const [choice, setChoice] = useState(existing?.status === "leave"
    ? existing.leaveEmergencyReason ? "emergency" : existing.leavePaid ? "paid" : "unpaid"
    : sources.includes(month) ? "paid" : "");
  const [source, setSource] = useState(existing?.leavePaidFromMonth ?? (sources.includes(month) ? month : ""));
  const [reason, setReason] = useState(existing?.leaveEmergencyReason ?? "");
  const ready = choice === "unpaid" || (choice === "paid" && sources.includes(source)) ||
    (choice === "emergency" && reason.trim().length > 0);
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onCancel(); }}>
      <DialogContent className="admin-theme max-h-[85vh] overflow-y-auto">
        <DialogTitle>Leave for {employee.name}</DialogTitle>
        <DialogDescription>{prettyDate(date)}</DialogDescription>
        <div className="space-y-2 text-sm">
          <p className="font-semibold">Leave recorded this month</p>
          {previous.length ? (
            <ul className="max-h-36 space-y-1 overflow-y-auto">
              {previous.map((entry) => (
                <li key={entry.date}>{prettyDate(entry.date)} · {entry.paid ? "Paid" : "Unpaid"}{entry.note ? ` · ${entry.note}` : ""}</li>
              ))}
            </ul>
          ) : <p className="text-muted-foreground">No other leave recorded this month.</p>}
        </div>
        <form className="space-y-3" onSubmit={(ev) => {
          ev.preventDefault();
          if (!ready) return;
          onCommit({
            status: "leave",
            holidayWorked: false,
            leavePaid: choice !== "unpaid",
            leavePaidFromMonth: choice === "paid" ? source : null,
            leaveEmergencyReason: choice === "emergency" ? reason.trim() : null,
            ...(request.note ? { note: request.note } : {}),
          });
        }}>
          <label className="block text-sm">Leave type
            <select className="field mt-1 w-full" value={choice} onChange={(ev) => setChoice(ev.target.value)}>
              <option value="">Choose paid or unpaid</option>
              <option value="paid" disabled={!sources.length}>Paid leave</option>
              <option value="unpaid">Unpaid leave</option>
              <option value="emergency">Emergency paid leave (manual override)</option>
            </select>
          </label>
          {choice === "paid" && (
            <label className="block text-sm">Paid leave credit month
              <select className="field mt-1 w-full" value={source} onChange={(ev) => setSource(ev.target.value)}>
                <option value="">Select an available month</option>
                {sources.map((key) => <option key={key} value={key}>{key === "opening" ? "Opening balance" : key}</option>)}
              </select>
            </label>
          )}
          {choice === "emergency" && (
            <label className="block text-sm">Emergency reason
              <textarea className="field mt-1 w-full" value={reason} onChange={(ev) => setReason(ev.target.value)} required />
            </label>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost" onClick={onCancel}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={!ready}>Save leave</button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function Attendance() {
  const { date, setDate } = useWorkDate();
  const sunday = weekday(date) === 0;
  const [saveMsg, setSaveMsg] = useState("");
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [postSaveChip, setPostSaveChip] = useState<{ missing: number; review: number } | null>(
    null,
  );
  const month = (date == null ? "" : typeof date === "string" ? date : String(date)).slice(0, 7);
  const monthSpan = useMemo(() => monthDays(month), [month]);
  const [rangeFrom, setRangeFrom] = useState(monthSpan[0] ?? `${month}-01`);
  const [rangeTo, setRangeTo] = useState(monthSpan[monthSpan.length - 1] ?? `${month}-01`);
  const {
    employees: employeesRaw,
    depts: deptsRaw,
    records: recordsRaw,
    perf: perfRaw,
    settings,
    setRec,
    resetRec,
    resetDay,
    addLog,
  } = useApp();
  const recordAudit = useHrAuditHistory((s) => s.record);
  const companyOffEvents = useCompanyOffStore((s) => s.events);
  const holidayEvent = companyOffEvents.find((event) => event.date === date);
  const companyHoliday = holidayEvent?.departmentIds !== undefined ? holidayEvent : undefined;
  const holidayCredits = useCompanyOffStore((s) => s.credits);
  const payApprovals = useOtApprovalStore((s) => s.rows);
  const machineTz = normalizeMachineTimeZone(settings.machineTimeZone ?? DEFAULT_MACHINE_TZ);
  // Soft-deleted (inactive) stay in app_state for history, but not in daily punch entry.
  const employees = useMemo(
    () =>
      (Array.isArray(employeesRaw) ? employeesRaw : [])
        .map((e) => normalizeEmployee(e as Partial<Employee> & Pick<Employee, "id">))
        .filter((e) => !!e.id && !e.inactive),
    [employeesRaw],
  );
  const depts = useMemo(
    () =>
      (Array.isArray(deptsRaw) ? deptsRaw : [])
        .map((d) => normalizeDept(d as Partial<Dept> & Pick<Dept, "id">))
        .filter((d) => !!d.id),
    [deptsRaw],
  );
  const records =
    recordsRaw && typeof recordsRaw === "object" && !Array.isArray(recordsRaw) ? recordsRaw : {};
  const perf = perfRaw && typeof perfRaw === "object" && !Array.isArray(perfRaw) ? perfRaw : {};
  const isClosedFn = useMonthClosing((s) => s.isClosed);
  const monthClosed = isDateInClosedMonth(date, isClosedFn);
  const day = records[date] ?? {};
  const data = { depts, employees, records, perf, settings };
  const density = useDensity();
  const attFocus = useAdminNav((s) => s.attFocus);
  const setAttFocus = useAdminNav((s) => s.setAttFocus);
  const requestTab = useAdminNav((s) => s.requestTab);
  const expandIncompleteOnce = useAdminNav((s) => s.expandIncompleteOnce);
  const clearExpandIncomplete = useAdminNav((s) => s.clearExpandIncomplete);
  const showMockUi = shouldShowFinanceMockUi();
  useEmployeeFinanceMock((s) => s.banking);
  useEmployeeFinanceLive((s) => s.banking);
  const finance = showMockUi ? useEmployeeFinanceMock.getState() : useEmployeeFinanceLive.getState();
  const currentBanking = finance.currentBanking;
  const addSystemReminder = useHrReminders((s) => s.addSystem);
  const [expanded, setExpanded] = useState<Record<string, boolean>>(
    () => loadAttendancePrefs().expanded ?? {},
  );
  const [rowFilter, setRowFilter] = useState<AttRowFilter>("all");
  /** Fingerprints after last successful Save (or date load) — dirty detection. */
  const [savedFp, setSavedFp] = useState<Record<string, string>>({});
  const [tempSelected, setTempSelected] = useState<Record<string, boolean>>({});
  const [tempReason, setTempReason] = useState("");
  const tempEnabled = isTempMonthEndEnabled(settings);
  const lowLeaveBalanceCount = useMemo(
    () => leaveRoster(employees, records, date).filter((r) => r.balanceAsOf <= 1).length,
    [employees, records, date],
  );

  useEffect(() => {
    const p = loadAttendancePrefs();
    if (p.focus) setAttFocus(p.focus);
  }, [setAttFocus]);

  useEffect(() => {
    setRangeFrom(monthSpan[0] ?? `${month}-01`);
    setRangeTo(monthSpan[monthSpan.length - 1] ?? `${month}-01`);
  }, [month, monthSpan]);

  // Treat current persisted day as baseline when date changes / employees load.
  useEffect(() => {
    const dayMap = records[date] ?? {};
    const next: Record<string, string> = {};
    for (const e of employees) {
      next[e.id] = attendanceRecFingerprint(dayMap[e.id]);
    }
    setSavedFp(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- baseline only on date / roster identity
  }, [date, employees.map((e) => e.id).join("|")]);

  const setFocus = (f: AttFocus) => {
    setAttFocus(f);
    saveAttendancePrefs({ focus: f });
  };

  const toggleExpand = (id: string) => {
    setExpanded((prev) => {
      const safe =
        prev && typeof prev === "object" && !Array.isArray(prev)
          ? prev
          : ({} as Record<string, boolean>);
      const next = { ...safe, [id]: !isExpanded(id, safe) };
      saveAttendancePrefs({ expanded: next });
      return next;
    });
  };

  /** Compact: collapsed unless explicitly opened. Comfortable: open unless explicitly closed. */
  const isExpanded = (id: string, map = expanded) => {
    const safe =
      map && typeof map === "object" && !Array.isArray(map) ? map : ({} as Record<string, boolean>);
    if (safe[id] != null) return safe[id]!;
    return density !== "compact";
  };

  const captureSavedFingerprints = () => {
    const dayMap = useApp.getState().records[date] ?? {};
    const next: Record<string, string> = {};
    for (const e of employees) {
      next[e.id] = attendanceRecFingerprint(dayMap[e.id]);
    }
    setSavedFp(next);
  };

  const reviewCountForDay = () => {
    let n = 0;
    for (const e of employees) {
      const rec = day[e.id];
      if (!rec) continue;
      const dept = resolveDeptAsOf(e, depts, date);
      const c = calcDay(e, dept, date, rec, settings);
      const variance = shiftVariance(dept, rec, { grace: settings.grace, date, employee: e });
      if (needsReview(e, rec, c, variance.earlyStartMin)) n += 1;
    }
    return n;
  };

  const emptyPresentCount = () =>
    employees.filter((e) => {
      const r = day[e.id];
      if (!r) return false;
      if (r.status !== "present" && r.status !== "half") return false;
      if (sunday && isManualOverride(r) && verifiedWorkedMinutes(r) != null) return false;
      return r.in == null && r.out == null && r.bin == null && r.bout == null;
    }).length;

  const companyOffPresentConflictCount = () => {
    if (!holidayEvent) return 0;
    return employees.filter((e) => {
      const r = day[e.id];
      if (!r) return false;
      if (r.status !== "present" && r.status !== "half") return false;
      return companyOffApplies(holidayEvent, e) && !r.extraMarked && !r.doubleShift;
    }).length;
  };

  const save = async () => {
    const missingNow = employees.filter((e) => !day[e.id]).length;
    if (missingNow > 0) {
      const ok = confirm(
        `Save anyway? ${missingNow} still missing for ${prettyDate(date)}.`,
      );
      if (!ok) return;
    }
    const emptyPresent = emptyPresentCount();
    if (emptyPresent > 0) {
      const ok = confirm(
        `${emptyPresent} Present/Half row(s) have no punches for ${prettyDate(date)}. Save anyway?`,
      );
      if (!ok) return;
    }
    setSaveMsg("Saving…");
    setPostSaveChip(null);
    const result = await saveNow();
    if (result.ok) {
      captureSavedFingerprints();
      const reviewNow = reviewCountForDay();
      const stillMissing = employees.filter((e) => !(useApp.getState().records[date] ?? {})[e.id])
        .length;
      setPostSaveChip({ missing: stillMissing, review: reviewNow });
      setSaveMsg(
        result.cloud ? `✓ Cloud Saved — ${prettyDate(date)} is now in reports` : result.message,
      );
      setTimeout(() => setSaveMsg(""), 6000);
    } else {
      setSaveMsg(result.message || "Save failed, try again");
    }
  };

  const bulkMarkAbsentMissing = () => {
    if (monthClosed) return;
    const targets = employees.filter((e) => !day[e.id]);
    if (!targets.length) {
      alert(`No Missing rows on ${prettyDate(date)}.`);
      return;
    }
    const ok = confirm(
      `Mark Absent for ${targets.length} remaining Missing employee(s) on ${prettyDate(date)}?\n\nThis writes Absent status only — no punches invented.`,
    );
    if (!ok) return;
    for (const e of targets) {
      setRec(date, e.id, { status: "absent", note: "Bulk Absent for remaining Missing" });
    }
    recordAudit({
      who: hrActor(),
      kind: "attendance_bulk_absent",
      detail: `Bulk Absent ${targets.length} Missing on ${date}`,
      month: month,
    });
    setAttFocus("inactive");
    setSaveMsg(`Marked Absent for ${targets.length} — click Save to sync`);
  };

  const copyYesterdayLeave = () => {
    if (monthClosed) return;
    const yday = shiftIsoDay(date, -1);
    const ymap = records[yday] ?? {};
    const targets = employees.filter((e) => {
      if (day[e.id]) return false;
      const y = ymap[e.id];
      return !!y && y.status === "leave";
    });
    if (!targets.length) {
      alert(`No Missing employees who were on leave yesterday (${prettyDate(yday)}).`);
      return;
    }
    const ok = confirm(
      `Apply leave for ${targets.length} employee(s) still Missing today who were on leave ${prettyDate(yday)}?`,
    );
    if (!ok) return;
    setLeaveRequests(targets.map((employee) => {
      const note = ymap[employee.id]?.note;
      return { employee, date, note: note ? `Copied leave · ${note}` : "Copied leave from yesterday" };
    }));
  };

  /** Fill dept start/end for active employees whose punch in & out are empty that day; then sync.
   * Skips Manual HR Override rows — never silently overwrite approved corrections. */
  const fillStandardTimes = async () => {
    if (sunday) return;
    const skippedOverride = employees.filter((e) => isManualOverride(day[e.id])).length;
    const targets = employees.filter((e) => {
      const employeeDept = resolveDeptAsOf(e, depts, date);
      if (!employeeDept || (e.presentOnlyAttendance && isOfficeBoyDept(employeeDept))) return false;
      if (companyHoliday && companyOffApplies(companyHoliday, e)) return false;
      const r = day[e.id];
      const status = r?.status ?? "present";
      // Never wipe Company / Comp Paid Off approvals via Fill Standard / ZK re-import.
      if (
        status === "leave" ||
        status === "absent" ||
        status === "company_off" ||
        status === "comp_off"
      ) {
        return false;
      }
      return !r?.holidayAdditionalDay && canAutoFillPunches(r);
    });
    if (!targets.length) {
      alert(
        skippedOverride
          ? `No fillable empty punches on ${prettyDate(date)} (${skippedOverride} Manual Override row(s) protected).`
          : `No active employees with empty punches on ${prettyDate(date)}.`,
      );
      return;
    }
    const okConfirm = confirm(
      `Fill standard shift times for ${targets.length} employee(s) with empty punches on ${prettyDate(date)}?\n\nPunch in/out will be set from each employee's assigned shift for this date, then recalculated and synced.${
        skippedOverride
          ? `\n\n${skippedOverride} Manual Override row(s) will be left unchanged.`
          : ""
      }`,
    );
    if (!okConfirm) return;

    for (const e of targets) {
      const dept = resolveDeptAsOf(e, depts, date)!;
      const prev = day[e.id];
      setRec(date, e.id, {
        status: prev?.status === "half" ? "half" : "present",
        in: dept.start,
        out: dept.end,
        punchInAt: punchInstantIso(date, dept.start, machineTz),
        punchOutAt: punchInstantIso(date, dept.end, machineTz),
        entryMode: "automatic",
      });
    }

    setSaveMsg("Saving…");
    const result = await saveNow();
    if (result.ok) {
      captureSavedFingerprints();
      setSaveMsg(
        result.cloud
          ? `✓ Filled ${targets.length} · ${prettyDate(date)} — Cloud Saved`
          : `Filled ${targets.length} on this browser — ${asText(result.message)}`,
      );
      setTimeout(() => setSaveMsg(""), 6000);
    } else {
      setSaveMsg(
        `Filled ${targets.length} locally — ${asText(result.message) || "sync failed, try Save"}`,
      );
    }
  };

  const saveBtn = (
    <div className="admin-toolbar gap-3">
      <button
        type="button"
        className="btn-primary px-6"
        disabled={monthClosed}
        title={monthClosed ? "Month closed — reopen from CEO Reports" : "Ctrl/Cmd+S"}
        onClick={() => void save()}
      >
        Save attendance
      </button>
      {saveMsg && (
        <span
          className={`text-sm font-semibold ${saveMsg.startsWith("✓") ? "text-primary" : saveMsg.includes("failed") ? "text-destructive" : "text-muted-foreground"}`}
        >
          {saveMsg}
        </span>
      )}
    </div>
  );

  const rowStatuses = useMemo(() => {
    return employees.map((e) => {
      const rec = day[e.id];
      const r = rec ?? emptyRec();
      const dept = resolveDeptAsOf(e, depts, date);
      const c = calcDay(e, dept, date, r, settings);
      const fp = attendanceRecFingerprint(rec);
      const baseline = savedFp[e.id] ?? "";
      const dirty = fp !== baseline;
      return {
        id: e.id,
        status: classifyAttendanceRow({ rec, calc: c, dirty }),
      };
    });
  }, [employees, day, depts, date, settings, savedFp]);

  const rowStatusById = useMemo(() => {
    const m = new Map<string, (typeof rowStatuses)[number]["status"]>();
    for (const row of rowStatuses) m.set(row.id, row.status);
    return m;
  }, [rowStatuses]);

  const counters = useMemo(
    () => summarizeAttRowStatuses(rowStatuses.map((r) => r.status)),
    [rowStatuses],
  );

  const visibleFiltered = employees.filter((e) => {
    const rec = day[e.id];
    const r = rec ?? emptyRec();
    const dept = resolveDeptAsOf(e, depts, date);
    const c = calcDay(e, dept, date, r, settings);
    const variance = shiftVariance(dept, r, { grace: settings.grace, date, employee: e });
    const rowSt = rowStatusById.get(e.id);
    if (rowSt && !matchesAttRowFilter(rowSt, rowFilter)) return false;
    if (attFocus === "all") return true;
    if (attFocus === "missing") return !rec;
    if (attFocus === "leave") return !!rec && r.status === "leave";
    if (attFocus === "inactive") return !!rec && r.status === "absent";
    if (attFocus === "active") return !!rec && (r.status === "present" || r.status === "half");
    if (attFocus === "review") return !!rec && needsReview(e, r, c, variance.earlyStartMin);
    return true;
  });

  /** Review focus: miss-punch / missing clock-out first so HR closes those before late notes. */
  const visible =
    attFocus === "review"
      ? sortReviewRowsByMissPunchFirst(visibleFiltered, (e) => {
          const rec = day[e.id];
          if (!rec) return 1;
          const dept = resolveDeptAsOf(e, depts, date);
          const c = calcDay(e, dept, date, rec, settings);
          return missPunchReviewPriority({
            missPunch: !!c.missPunch,
            inMissingOut: rec.in != null && rec.out == null,
          });
        })
      : visibleFiltered;

  useEffect(() => {
    if (!expandIncompleteOnce) return;
    setExpanded((prev) => {
      const safe =
        prev && typeof prev === "object" && !Array.isArray(prev)
          ? prev
          : ({} as Record<string, boolean>);
      const next = { ...safe };
      for (const e of employees) {
        const rec = day[e.id];
        if (!rec) {
          next[e.id] = true;
          continue;
        }
        const dept = resolveDeptAsOf(e, depts, date);
        const c = calcDay(e, dept, date, rec, settings);
        const variance = shiftVariance(dept, rec, { grace: settings.grace, date, employee: e });
        if (needsReview(e, rec, c, variance.earlyStartMin)) next[e.id] = true;
      }
      saveAttendancePrefs({ expanded: next });
      return next;
    });
    clearExpandIncomplete();
  }, [
    expandIncompleteOnce,
    clearExpandIncomplete,
    employees,
    day,
    depts,
    date,
    settings,
  ]);

  const bankMissingEmployees = useMemo(
    () => employees.filter((e) => !currentBanking(e.id)),
    [employees, currentBanking],
  );
  const bankCompleteIds = useMemo(
    () => employees.filter((e) => !!currentBanking(e.id)).map((e) => e.id),
    [employees, currentBanking],
  );
  const missingCount = useMemo(
    () => employees.filter((e) => !day[e.id]).length,
    [employees, day],
  );

  useEffect(() => {
    for (const emp of bankMissingEmployees) {
      addSystemReminder(
        buildBankToAccountingReminder({
          employeeId: emp.id,
          employeeName: asText(emp.name),
          due: date,
        }),
      );
    }
  }, [addSystemReminder, bankMissingEmployees, date]);

  useEffect(() => {
    completeBankMissionsForEmployees(bankCompleteIds);
  }, [bankCompleteIds]);

  const exportPayroll = () =>
    downloadPayrollCsv(
      data,
      rangeFrom,
      rangeTo,
      (rangeFrom == null
        ? ""
        : typeof rangeFrom === "string"
          ? rangeFrom
          : String(rangeFrom)
      ).slice(0, 7),
    );

  const exportThisDay = () =>
    downloadCsv([dailyAttendance(data, date)], `attendance-${date}.csv`);

  useAdminDateHotkeys({
    date,
    setDate,
    onExport: exportPayroll,
    onSave: () => {
      if (!monthClosed) void save();
    },
  });

  const leaveRequest = leaveRequests[0];
  const advanceLeave = () => setLeaveRequests((queue) => queue.slice(1));

  return (
    <div className="space-y-4">
      {!monthClosed && leaveRequest?.date === date && (
        <LeaveDecision
          key={`${date}:${leaveRequest.employee.id}`}
          request={leaveRequest}
          records={records}
          onCancel={advanceLeave}
          onCommit={(patch) => {
            setRec(date, leaveRequest.employee.id, patch);
            recordAudit({
              who: hrActor(),
              kind: "attendance_leave",
              detail: patch.leaveEmergencyReason
                ? `Emergency paid leave: ${patch.leaveEmergencyReason}`
                : patch.leavePaid ? `Paid leave: ${patch.leavePaidFromMonth}` : "Unpaid leave",
              month,
              employeeId: leaveRequest.employee.id,
            });
            advanceLeave();
          }}
        />
      )}
      <SectionTitle
        title="Daily attendance"
        sub={`${prettyDate(date)} · Machine TZ ${machineTz} · Alt+Y/T dates · Ctrl+S Save · Ctrl+E Export · Manual Override protects HR corrections.`}
        right={
          <>
            <button
              type="button"
              className={`btn-ghost ${density === "compact" ? "ring-2 ring-primary" : ""}`}
              title="Compact collapses cards; Comfortable keeps details open"
              onClick={() => setDensity(density === "compact" ? "comfortable" : "compact")}
            >
              {density === "compact" ? "Compact" : "Comfortable"}
            </button>
            <input
              type="date"
              className="field w-auto"
              aria-label="Attendance date"
              value={asText(date)}
              onChange={(e) => e.target.value && setDate(e.target.value)}
            />
            <button type="button" className="btn-ghost" onClick={() => setDate(shiftIsoDay(date, -1))}>
              Yesterday
            </button>
            <button type="button" className="btn-ghost" onClick={() => setDate(todayStr())}>
              Today
            </button>
            <input
              type="date"
              className="field w-auto"
              title="Payroll range from"
              aria-label="Payroll range from"
              value={asText(rangeFrom)}
              onChange={(e) => e.target.value && setRangeFrom(e.target.value)}
            />
            <span className="self-center text-sm text-muted-foreground" aria-hidden>
              to
            </span>
            <input
              type="date"
              className="field w-auto"
              title="Payroll range to"
              aria-label="Payroll range to"
              value={asText(rangeTo)}
              onChange={(e) => e.target.value && setRangeTo(e.target.value)}
            />
            <button type="button" className="btn-ghost" title="Ctrl/Cmd+E" onClick={exportPayroll}>
              Export Payroll CSV
            </button>
            <button
              type="button"
              className="btn-ghost"
              title="CSV of current work date only"
              onClick={exportThisDay}
              data-testid="att-export-this-day"
            >
              Export this day
            </button>
            <button
              type="button"
              className="btn-ghost"
              disabled={monthClosed || missingCount === 0}
              title="Mark Absent for remaining Missing rows"
              onClick={bulkMarkAbsentMissing}
              data-testid="att-bulk-absent-missing"
            >
              Bulk Absent Missing
            </button>
            <button
              type="button"
              className="btn-ghost"
              disabled={monthClosed}
              title="Apply leave for Missing employees who were on leave yesterday"
              onClick={copyYesterdayLeave}
              data-testid="att-copy-yesterday-leave"
            >
              Copy yesterday leave
            </button>
            <button
              type="button"
              className="btn-ghost"
              disabled={sunday}
              title={sunday ? "Enter actual Sunday shift times manually" : undefined}
              onClick={() => void fillStandardTimes()}
            >
              Fill Standard Times
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={monthClosed}
              title={monthClosed ? "Month closed — reopen from CEO Reports" : "Ctrl/Cmd+S"}
              onClick={() => void save()}
            >
              Save
            </button>
            <button
              type="button"
              className="btn-danger"
              onClick={() =>
                confirm(`Clear ALL records for ${prettyDate(date)}?`) && resetDay(date)
              }
            >
              Reset day
            </button>
          </>
        }
      />

      {monthClosed && (
        <p className="panel text-sm font-semibold text-destructive">
          Month {month} is closed.{" "}
          <button
            type="button"
            className="underline"
            onClick={() => requestTab("reports")}
          >
            Reopen from CEO Reports
          </button>{" "}
          before editing. Closing ≠ Paid (salary status unchanged).
        </p>
      )}

      {postSaveChip && (
        <div className="panel text-sm" role="status" data-testid="att-post-save-chip">
          <span className="font-semibold text-primary">
            Saved · {postSaveChip.missing} missing · {postSaveChip.review} review
          </span>
          <span className="mx-2 text-muted-foreground">·</span>
          <button
            type="button"
            className="font-semibold text-primary underline"
            onClick={() => setAttFocus("missing")}
          >
            Open Missing
          </button>
          <span className="mx-1 text-muted-foreground">·</span>
          <button
            type="button"
            className="font-semibold text-primary underline"
            onClick={() => setAttFocus("review")}
          >
            Open Review
          </button>
        </div>
      )}

      {missingCount > 0 && (
        <div className="panel text-sm" role="status">
          <span className="font-semibold text-destructive">
            {missingCount} employee{missingCount === 1 ? "" : "s"} still missing a row for{" "}
            {prettyDate(date)}.
          </span>{" "}
          <button
            type="button"
            className="font-semibold text-primary underline"
            onClick={() => setAttFocus("missing")}
          >
            Show Missing only
          </button>
        </div>
      )}

      {companyOffPresentConflictCount() > 0 && (
        <div className="panel text-sm" role="status" data-testid="att-company-off-present-hint">
          <span className="font-semibold">
            Company Paid Off day: {companyOffPresentConflictCount()} Present/Half without Additional
            Day — review before treating as normal pay (no auto-change).
          </span>{" "}
          <button
            type="button"
            className="font-semibold text-primary underline"
            onClick={() => setAttFocus("review")}
          >
            Open Review
          </button>
        </div>
      )}

      {attFocus === "leave" && lowLeaveBalanceCount > 0 && (
        <div className="panel text-sm" role="status" data-testid="att-leave-low-balance-banner">
          <span className="font-semibold text-amber-800">
            {lowLeaveBalanceCount} employee{lowLeaveBalanceCount === 1 ? "" : "s"} at low paid leave
            balance (≤1) for {prettyDate(date)}. Prefer unpaid leave when balance is exhausted.
          </span>{" "}
          <button
            type="button"
            className="font-semibold text-primary underline"
            onClick={() => requestTab("leave")}
          >
            Open Leave Management
          </button>
        </div>
      )}

      <section className="admin-emp-card space-y-2" aria-label="Accounting mission reminders">
        <h3 className="text-sm font-extrabold tracking-wide uppercase text-muted-foreground">
          Mission · Bank details to accounting
        </h3>
        {bankMissingEmployees.length ? (
          <>
            <p className="text-sm text-muted-foreground">
              {bankMissingEmployees.length} employee
              {bankMissingEmployees.length === 1 ? "" : "s"} still missing bank profile. Update
              Directory, then send details to accounting. Missions auto-clear when bank is complete.
            </p>
            <p className="text-sm text-muted-foreground">
              {bankMissingEmployees
                .slice(0, 5)
                .map((e) => asText(e.name))
                .join(", ")}
              {bankMissingEmployees.length > 5
                ? ` · +${bankMissingEmployees.length - 5} more`
                : ""}
            </p>
            <p className="text-sm">
              <button
                type="button"
                className="font-semibold text-primary underline"
                onClick={() => requestTab("directory")}
              >
                Open Employee Directory
              </button>
            </p>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            All active employees have bank details captured for accounting.
          </p>
        )}
      </section>

      {tempEnabled && (
        <section
          className="admin-emp-card space-y-3 border-l-4 border-l-[#1D4ED8]"
          aria-label="Temporary Month-End Attendance"
          data-testid="att-temp-month-end"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="font-bold tracking-tight">Temporary Month-End Attendance</h3>
              <p className="text-sm text-muted-foreground">
                Mark selected employees <b>Present — Provisional</b> for salary prep. Does not
                invent punch-out or hours. Manual HR Verified is protected.{" "}
                {isTypicalMonthEndDate(date)
                  ? "This date is a typical month-end day (28–31)."
                  : "This date is outside 28–31 — HR exception allowed."}
              </p>
            </div>
            {counters.provisional > 0 && (
              <span className="chip font-bold text-[#1D4ED8]" role="status">
                Includes Provisional Attendance · {counters.provisional}
              </span>
            )}
          </div>
          <label className="block text-sm">
            Reason / comment (optional)
            <input
              className="field mt-1"
              value={tempReason}
              onChange={(e) => setTempReason(e.target.value)}
              placeholder="e.g. Month-end salary report before shift end"
              data-testid="att-temp-reason"
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-ghost"
              onClick={() => {
                const next: Record<string, boolean> = {};
                for (const e of employees) {
                  if (isEligibleForProvisional(day[e.id])) next[e.id] = true;
                }
                setTempSelected(next);
              }}
            >
              Select all eligible
            </button>
            <button type="button" className="btn-ghost" onClick={() => setTempSelected({})}>
              Clear selection
            </button>
            <button
              type="button"
              className="btn-primary"
              data-testid="att-temp-apply"
              disabled={monthClosed}
              onClick={() => {
                const who = hrActor();
                let n = 0;
                for (const e of employees) {
                  if (!tempSelected[e.id]) continue;
                  const r = applyProvisionalPresent(day[e.id], { who, reason: tempReason });
                  if (!r.ok) {
                    setSaveMsg(r.error);
                    continue;
                  }
                  setRec(date, e.id, r.rec);
                  recordAudit({
                    who,
                    kind: "attendance_provisional_apply",
                    detail: `${asText(e.name)} ${date}: Present — Provisional. ${tempReason || "(no reason)"}`,
                    month,
                    employeeId: e.id,
                  });
                  n++;
                }
                addLog(who, `Temporary Present applied ×${n} on ${date}`);
                setSaveMsg(
                  n
                    ? `Applied Provisional to ${n} employee(s) — Save to sync`
                    : "No eligible employees selected",
                );
                setTempSelected({});
              }}
            >
              Apply Temporary Present
            </button>
            <button
              type="button"
              className="btn-ghost"
              data-testid="att-temp-remove"
              disabled={monthClosed}
              onClick={() => {
                const who = hrActor();
                const selectedIds = employees.filter((e) => tempSelected[e.id]).map((e) => e.id);
                const targets =
                  selectedIds.length > 0
                    ? selectedIds.filter((id) => day[id]?.provisional)
                    : employees.filter((e) => day[e.id]?.provisional).map((e) => e.id);
                let n = 0;
                for (const id of targets) {
                  const emp = employees.find((x) => x.id === id);
                  if (!emp || !day[id]?.provisional) continue;
                  setRec(date, id, removeProvisionalPresent(day[id]!));
                  recordAudit({
                    who,
                    kind: "attendance_provisional_remove",
                    detail: `${asText(emp.name)} ${date}: provisional removed`,
                    month,
                    employeeId: id,
                  });
                  n++;
                }
                addLog(who, `Temporary Present removed ×${n} on ${date}`);
                setSaveMsg(
                  n ? `Removed Provisional from ${n} employee(s)` : "No provisional rows to remove",
                );
                setTempSelected({});
              }}
            >
              Remove Temporary Status
            </button>
          </div>
          <div className="max-h-40 overflow-y-auto rounded-md border border-border/60 p-2 text-sm">
            {employees.map((e) => {
              const eligible = isEligibleForProvisional(day[e.id]);
              const prov = !!day[e.id]?.provisional;
              return (
                <label
                  key={e.id}
                  className={`flex items-center gap-2 py-0.5 ${eligible ? "" : "opacity-50"}`}
                >
                  <input
                    type="checkbox"
                    checked={!!tempSelected[e.id]}
                    disabled={!eligible && !prov}
                    onChange={(ev) => setTempSelected((m) => ({ ...m, [e.id]: ev.target.checked }))}
                    data-testid={`att-temp-check-${e.id}`}
                  />
                  <span className="font-semibold">{asText(e.name)}</span>
                  {prov && <span className="text-[#1D4ED8] font-bold text-xs">PROVISIONAL</span>}
                  {!eligible && (
                    <span className="text-xs text-muted-foreground">HR Verified — locked</span>
                  )}
                </label>
              );
            })}
          </div>
        </section>
      )}

      <div
        className="att-row-counters"
        role="status"
        aria-label="Attendance status counters"
        data-testid="att-row-counters"
      >
        <span className="att-row-counter">
          Total <b>{counters.total}</b>
        </span>
        <span className="att-row-counter">
          Completed <b>{counters.completed}</b>
        </span>
        <span className="att-row-counter">
          HR Verified <b>{counters.hrVerified}</b>
        </span>
        <span className="att-row-counter">
          Not Entered <b>{counters.notEntered}</b>
        </span>
        <span className="att-row-counter">
          In Progress <b>{counters.inProgress}</b>
        </span>
        <span className="att-row-counter">
          Provisional <b>{counters.provisional}</b>
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="tracker-filter-group" role="group" aria-label="Attendance row status filter">
          {ATT_ROW_FILTER_CHIPS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setRowFilter(f.id)}
              aria-pressed={rowFilter === f.id}
              className={`tracker-filter-btn ${rowFilter === f.id ? "tracker-filter-btn-on" : ""}`}
              data-testid={`att-row-filter-${f.id}`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="tracker-filter-group" role="group" aria-label="Attendance focus filter">
          {FOCUS_CHIPS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFocus(f.id)}
              aria-pressed={attFocus === f.id}
              className={`tracker-filter-btn ${attFocus === f.id ? "tracker-filter-btn-on" : ""}`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <label className="ml-auto flex flex-wrap items-center gap-2 text-sm font-semibold">
          Attendance day
          <input
            type="date"
            className="field w-auto"
            aria-label="Attendance date near employee cards"
            value={asText(date)}
            onChange={(e) => e.target.value && setDate(e.target.value)}
          />
        </label>
      </div>

      {!employees.length && (
        <p className="panel text-muted-foreground">Add your employees in the Team tab first.</p>
      )}
      <div className={density === "compact" ? "space-y-2" : "space-y-3"}>
        {visible.map((e, i) => {
          const dept = resolveDeptAsOf(e, depts, date);
          const rec = day[e.id];
          const r = rec ?? emptyRec();
          const c = calcDay(e, dept, date, r, settings);
          const rowSt =
            rowStatusById.get(e.id) ?? classifyAttendanceRow({ rec, calc: c, dirty: false });
          const set = (p: Partial<DayRec>) => {
            const cur = useApp.getState().records[date]?.[e.id];
            const merged = { ...(cur ?? emptyRec()), ...p };
            const reconciled = reconcileProvisionalIfComplete(merged);
            if (reconciled.ok && reconciled.action === "reconciled") {
              setRec(date, e.id, reconciled.rec);
              recordAudit({
                who: hrActor(),
                kind: "attendance_provisional_reconcile",
                detail: `${asText(e.name)} ${date}: provisional cleared after complete punches`,
                month: date.slice(0, 7),
                employeeId: e.id,
              });
              addLog(hrActor(), `Provisional reconciled: ${asText(e.name)} ${date}`);
              return;
            }
            if (reconciled.ok && reconciled.action === "needs_review") {
              setRec(date, e.id, reconciled.rec);
              return;
            }
            setRec(date, e.id, p);
          };
          const setPunch = (field: "in" | "bin" | "bout" | "out", v: number | null) => {
            const punchDate = (sunday || r.holidayAdditionalDay) && field === "out" && v != null && r.in != null && v < r.in
              ? shiftIsoDay(date, 1)
              : date;
            const iso = punchInstantIso(punchDate, v, machineTz);
            if (field === "in") set({ in: v, punchInAt: iso });
            else if (field === "out") set({ out: v, punchOutAt: iso });
            else set({ [field]: v });
          };
          const staffHoliday = companyHoliday && companyOffApplies(companyHoliday, e) ? companyHoliday : undefined;
          const legacyCredit = holidayCredits.some((credit) => credit.employeeId === e.id && credit.sourceDate === date);
          const approvedOt = payApprovals[otApprovalId(e.id, date, "overtime")]?.status === "approved";
          const approvedAdditionalDay = payApprovals[otApprovalId(e.id, date, "additional_day")]?.status === "approved";
          const callIn = () => {
            if (!staffHoliday || monthClosed || legacyCredit || approvedOt || approvedAdditionalDay) return;
            setRec(date, e.id, markCompanyHolidayWorked(rec, staffHoliday.id));
            setExpanded((rows) => ({ ...rows, [e.id]: true }));
            addLog(hrActor(), `Company holiday call-in: ${asText(e.name)} ${date}`);
          };
          const setStatus = (st: Status) => {
            if (monthClosed) return;
            if (r.holidayAdditionalDay && approvedAdditionalDay) return;
            if (st === "company_off" && staffHoliday) {
              set({ ...applyCompanyPaidOffStatus(r), companyHolidayId: staffHoliday.id, extraMarked: false, extraHours: null });
              return;
            }
            if (st === "present" && canMarkPresentOnly) {
              markPresentOnly();
            } else if (st === "leave") {
              if (!monthClosed) setLeaveRequests([{ employee: e, date }]);
            } else if (st === "company_off") {
              // Toggle must fully suppress Miss / Late / Early (not status-only).
              set(applyCompanyPaidOffStatus(r));
            } else if (st === "comp_off") {
              set(applyCompOffStatus(r));
            } else if (st === "present" || st === "half") {
              set({
                status: st,
                ...(r.holidayWorked ? { holidayWorked: true } : { holidayWorked: false }),
              });
            } else {
              set({ status: st, holidayWorked: false });
            }
          };
          const canMarkPresentOnly = !staffHoliday && !r.holidayAdditionalDay && !!e.presentOnlyAttendance && isOfficeBoyDept(dept) &&
            [r.in, r.out, r.bin, r.bout, r.verifiedWorkedHours].every((v) => v == null) &&
            !r.otMarked && !r.extraMarked && !r.doubleShift;
          const markPresentOnly = () => setRec(date, e.id, {
            status: "present",
            presentOnly: true,
            provisional: false,
            holidayWorked: false,
            note: r.status === "present" ? r.note : "",
          });
          const showOvertime = !r.holidayAdditionalDay && (!c.extraDay || !!r.extraMarked);
          const noBreakDay = c.isSat || r.noBreak;
          const timesOff =
            r.status === "leave" ||
            r.status === "absent" ||
            r.status === "company_off" ||
            r.status === "comp_off";
          const variance = shiftVariance(dept, r, { grace: settings.grace, date, employee: e });
          const manual = isManualOverride(r);
          const open = isExpanded(e.id);
          const shiftLabel =
            sunday
              ? "Sunday · flexible hours · " + machineTz
              : dept != null
              ? `${fmtTime(dept.start)}–${fmtTime(dept.end)}${dept.end <= dept.start ? " overnight" : ""} · ${machineTz}`
              : `Shift not set · ${machineTz}`;
          return (
            <div
              key={e.id}
              className={`admin-emp-card att-row att-row--${rowSt.tone} ${density === "compact" ? "admin-emp-card-compact" : ""}`}
              data-testid={`att-card-${e.id}`}
              data-att-row-kind={rowSt.kind}
              data-att-row-dirty={rowSt.dirty ? "1" : "0"}
            >
              <div className="admin-emp-head">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-start gap-2 text-left"
                  onClick={() => toggleExpand(e.id)}
                  aria-expanded={open}
                  title={open ? "Collapse card" : "Expand card"}
                >
                  <span className="mt-0.5 text-muted-foreground" aria-hidden>
                    {open ? (
                      <ChevronDown className="h-4 w-4" />
                    ) : (
                      <ChevronRight className="h-4 w-4" />
                    )}
                  </span>
                  <span className="min-w-0">
                    <span className="mr-2 font-display text-muted-foreground">{i + 1}.</span>
                    <span className="att-row-name tracking-tight">{asText(e.name)}</span>
                    <span className="ml-2 text-sm text-muted-foreground">{asText(dept?.name)}</span>
                    <span
                      className="chip ml-2 att-row-label"
                      data-testid={
                        rowSt.kind === "hr_verified"
                          ? `att-hr-verified-${e.id}`
                          : `att-row-status-${e.id}`
                      }
                      title={rowSt.dirty ? "Local changes not yet saved" : rowSt.label}
                    >
                      {rowSt.label}
                    </span>
                    {e.afterHours && (
                      <span className="chip ml-2 bg-secondary text-secondary-foreground">
                        After-hours
                      </span>
                    )}
                    {manual && !r.hrVerified && (
                      <span
                        className="chip ml-2 bg-amber-100 font-medium text-amber-900"
                        title="Manual attendance (not yet HR Verified)"
                      >
                        Manual
                      </span>
                    )}
                    {!manual && rec && (
                      <span
                        className="chip ml-2 bg-muted/60 text-muted-foreground"
                        title={sunday ? "Sunday attendance based on actual punch times" : "Machine / automatic calc"}
                      >
                        {sunday ? "Sunday · actual times" : "Automatic"}
                      </span>
                    )}
                    {!timesOff &&
                      r.in != null &&
                      r.out == null &&
                      !hasResolvedWarning(r, "miss_punch") &&
                      !(manual && r.verifiedWorkedHours != null) && (
                        <span
                          className="chip ml-2 bg-amber-100 text-amber-800"
                          title="Punch in is set but punch out is empty"
                        >
                          Missing Clock-Out
                        </span>
                      )}
                    {variance.shiftNotConfigured && (
                      <span
                        className="chip ml-2 bg-muted/70 font-medium text-muted-foreground"
                        title="No department shift times in Team settings"
                      >
                        Shift Not Configured
                      </span>
                    )}
                    {c.isSun && c.shortMin > 0 && (
                      <span className="chip ml-2 bg-amber-100 font-medium text-amber-900">
                        Sunday shortfall · {c.shortMin} min
                      </span>
                    )}
                    {!variance.skipped && variance.earlyStartMin > 0 && (
                      <span
                        className="chip ml-2 bg-amber-100 font-medium text-amber-900"
                        title={`Punched in ${variance.earlyStartMin} min before overnight shift start — use Manual Attendance to verify`}
                        data-testid={`att-early-start-${e.id}`}
                      >
                        Early Start (−{variance.earlyStartMin} min)
                      </span>
                    )}
                    {!variance.skipped && variance.lateMin > 0 && (
                      <span
                        className="chip ml-2 bg-muted/70 font-medium text-muted-foreground"
                        title={`Arrived ${variance.lateMin} min after shift start`}
                      >
                        Late (+{variance.lateMin} min)
                      </span>
                    )}
                    {!variance.skipped && variance.earlyOutMin > 0 && (
                      <span
                        className="chip ml-2 bg-muted/70 font-medium text-muted-foreground"
                        title={`Left ${variance.earlyOutMin} min before shift end`}
                        data-testid={`att-early-out-${e.id}`}
                      >
                        Early Out (−{variance.earlyOutMin} min)
                      </span>
                    )}
                    {!variance.skipped && variance.onTime && !r.hrVerified && (
                      <span
                        className="chip ml-2 bg-muted/70 font-medium text-muted-foreground"
                        title="Within scheduled shift and grace"
                      >
                        On Time
                      </span>
                    )}
                    {staffHoliday && <span className="rounded-full border border-primary/45 bg-primary/10 px-2.5 py-1 text-sm font-bold text-primary">
                      Company Holiday · {staffHoliday.title}
                    </span>}
                    {!open && rec && (
                      <span className="ml-2 text-sm text-muted-foreground">
                        {asText(r.status)}
                        {c.worked != null ? ` · ${fmtHours(c.worked)} h` : ""}
                        {(() => {
                          const flags = Array.isArray(c.flags) ? c.flags : [];
                          return flags.length ? ` · ${asText(flags[0])}` : "";
                        })()}
                      </span>
                    )}
                  </span>
                </button>
                <div className="admin-toolbar" onClick={(ev) => ev.stopPropagation()}>
                  {staffHoliday && !r.holidayAdditionalDay && (
                    <button type="button" className="btn-primary" onClick={callIn}
                      disabled={monthClosed || legacyCredit || approvedOt || approvedAdditionalDay}
                      title={legacyCredit ? "This holiday already has a compensatory credit." : approvedOt || approvedAdditionalDay ? "Review the approved pay before changing this day." : undefined}>
                      Called in · Additional Day
                    </button>
                  )}
                  {canMarkPresentOnly && !r.presentOnly && (
                    <button type="button" className="btn-primary" disabled={monthClosed}
                      onClick={markPresentOnly}>
                      Mark present
                    </button>
                  )}
                  <select
                    className="field w-auto"
                    disabled={monthClosed || !!r.holidayAdditionalDay && approvedAdditionalDay}
                    value={canMarkPresentOnly && !rec ? "" : asText(r.status)}
                    onChange={(ev) => setStatus(ev.target.value as Status)}
                  >
                    {canMarkPresentOnly && !rec && <option value="" disabled>Not entered</option>}
                    <option value="present">Present</option>
                    <option value="half">Half day</option>
                    <option value="leave">Leave</option>
                    <option value="company_off">Company Paid Off</option>
                    <option value="comp_off">Compensatory Paid Off</option>
                    <option value="absent">Absent</option>
                  </select>
                  {rec && (
                    <button
                      type="button"
                      className="btn-ghost"
                      disabled={monthClosed || !!r.holidayAdditionalDay && approvedAdditionalDay}
                      onClick={() =>
                        confirm(`Reset ${asText(e.name)}'s record for this day?`) &&
                        resetRec(date, e.id)
                      }
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>

              {open && (
                <>
                  {r.status === "leave" && (
                    <div className="mb-3 flex items-center gap-3 text-sm">
                      <button type="button" className="btn-ghost" disabled={monthClosed}
                        onClick={() => setLeaveRequests([{ employee: e, date }])}>
                        {r.leavePaid ? "Paid leave" : "Unpaid leave"} · Edit
                      </button>
                      {r.leavePaidFromMonth && <span>Credit: {r.leavePaidFromMonth === "opening" ? "Opening balance" : r.leavePaidFromMonth}</span>}
                      {r.leaveEmergencyReason && <span>Emergency: {r.leaveEmergencyReason}</span>}
                      <span className="text-muted-foreground">
                        Balance before this day: {leaveBalance(e, date, records)}
                      </span>
                    </div>
                  )}

                  {r.presentOnly && <p className="text-sm text-muted-foreground">Present only · counts as one working day</p>}
                  {!timesOff && !canMarkPresentOnly && !r.presentOnly && (
                    <>
                      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        <span data-testid={`att-shift-tz-${e.id}`}>Shift {shiftLabel}</span>
                        {c.worked != null && (
                          <span>
                            {c.manualWorked ? "Manual total" : "Worked"}{" "}
                            <b className="text-foreground" data-testid={`att-worked-${e.id}`}>
                              {fmtHours(c.worked)} h
                            </b>
                            {manual && (r.originalIn != null || r.originalOut != null) && (
                              <>
                                {" "}
                                · Original punches{" "}
                                <b className="text-foreground">
                                  {fmtTime(r.originalIn ?? null) || "—"}→
                                  {fmtTime(r.originalOut ?? null) || "—"}
                                </b>
                              </>
                            )}
                          </span>
                        )}
                      </div>
                      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md border border-border/60 bg-muted/20 px-3 py-2">
                        <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          Mode
                        </span>
                        <label className="inline-flex items-center gap-1.5 text-sm">
                          <input
                            type="radio"
                            name={`entry-mode-${e.id}`}
                            checked={!manual}
                            data-testid={`att-mode-auto-${e.id}`}
                            onChange={() => {
                              if (!manual) return;
                              if (
                                !confirm(
                                  `Revert ${asText(e.name)} to Automatic? Requires authorization. Original punches restore; previous Manual correction stays in audit history.`,
                                )
                              )
                                return;
                              const next = revertToAutomatic(r);
                              set(next);
                              const who = hrActor();
                              addLog(who, `Attendance Automatic: ${asText(e.name)} ${date}`);
                              recordAudit({
                                who,
                                kind: "attendance_override_revert",
                                detail: `${asText(e.name)} ${date}: reverted to Automatic`,
                                month: month,
                                employeeId: e.id,
                              });
                            }}
                          />
                          {sunday ? "Enter punch times" : "Automatic"}
                        </label>
                        <label className="inline-flex items-center gap-1.5 text-sm">
                          <input
                            type="radio"
                            name={`entry-mode-${e.id}`}
                            checked={manual}
                            data-testid={`att-mode-manual-${e.id}`}
                            onChange={() => {
                              if (manual) return;
                              const reason = window.prompt(
                                "Manual Attendance — reason (required). Original ZKBioLink punches are preserved.",
                                asText(r.overrideReason) || asText(r.note) || "",
                              );
                              if (reason == null) return;
                              if (!reason.trim()) {
                                alert("A reason is required for Manual Attendance.");
                                return;
                              }
                              const who = hrActor();
                              const next = enableManualOverride(r, {
                                reason: reason.trim(),
                                by: who,
                                status: "present",
                                hrVerified: true,
                                resolveScheduleWarnings: true,
                                verifiedWorkedHours:
                                  r.verifiedWorkedHours ??
                                  (c.worked != null ? Number(fmtHours(c.worked)) : null),
                              });
                              set(next);
                              addLog(who, `Manual Attendance: ${asText(e.name)} ${date}`);
                              recordAudit({
                                who,
                                kind: "attendance_manual_override",
                                detail: overrideAuditDetail(asText(e.name), date, next),
                                month,
                                employeeId: e.id,
                              });
                            }}
                          />
                          {sunday ? "Enter total hours" : "Manual Attendance"}
                        </label>
                        {manual && (
                          <span
                            className="text-xs text-muted-foreground"
                            data-testid={`att-override-meta-${e.id}`}
                          >
                            {asText(r.overrideBy) || "HR"}
                            {r.overrideAt
                              ? ` · ${new Date(r.overrideAt).toLocaleString("en-US", { timeZone: machineTz })}`
                              : ""}
                            {asText(r.overrideReason) ? ` · ${asText(r.overrideReason)}` : ""}
                          </span>
                        )}
                      </div>
                      {manual && (
                        <div
                          className="mb-3 space-y-2 rounded-md border border-primary/25 bg-primary/5 px-3 py-2"
                          data-testid={`att-manual-panel-${e.id}`}
                        >
                          <input
                            className="field"
                            placeholder="Override reason (required)"
                            data-testid={`att-override-reason-${e.id}`}
                            value={asText(r.overrideReason)}
                            onChange={(ev) => set({ overrideReason: ev.target.value })}
                            onInput={(ev) =>
                              set({ overrideReason: (ev.target as HTMLInputElement).value })
                            }
                          />
                          <label className="block min-w-0">
                            <span className="lbl">Total Worked Hours — Manual</span>
                            <input
                              className="field"
                              inputMode="decimal"
                              placeholder="e.g. 12, 15.25, 18, 22 or 15:15"
                              data-testid={`att-manual-total-hours-${e.id}`}
                              value={
                                r.verifiedWorkedHours == null
                                  ? ""
                                  : typeof r.verifiedWorkedHours === "number" &&
                                      Number.isFinite(r.verifiedWorkedHours)
                                    ? String(r.verifiedWorkedHours)
                                    : ""
                              }
                              onChange={(ev) => {
                                const v = parseWorkedHours(ev.target.value);
                                // Clear stale additional-day custom hours so double-shift uses verified − shift.
                                set({ verifiedWorkedHours: v, hrVerified: true, extraHours: null });
                              }}
                              onInput={(ev) => {
                                const v = parseWorkedHours((ev.target as HTMLInputElement).value);
                                set({ verifiedWorkedHours: v, hrVerified: true, extraHours: null });
                              }}
                            />
                            <span className="admin-form-hint">
                              Total verified working time (not overtime). Decimal hours or HH:MM.
                            </span>
                          </label>
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                            <Toggle
                              checked={!!r.hrVerified}
                              onChange={(v) => set({ hrVerified: v })}
                              label="HR Verified"
                            />
                            <Toggle
                              checked={
                                hasResolvedWarning(r, "late") &&
                                hasResolvedWarning(r, "early_out") &&
                                hasResolvedWarning(r, "early_start")
                              }
                              onChange={(v) => {
                                const kinds: AttendanceWarningKind[] = [
                                  "late",
                                  "early_out",
                                  "early_start",
                                  "miss_punch",
                                  "short",
                                ];
                                set(
                                  withResolvedWarnings(
                                    { ...r, hrVerified: v || !!r.hrVerified },
                                    kinds,
                                    v,
                                  ),
                                );
                              }}
                              label="Resolve incorrect Late / Early warnings"
                            />
                          </div>
                        </div>
                      )}
                      {sunday && !r.holidayAdditionalDay && (
                        <p className="mb-2 text-sm text-muted-foreground">
                          Sunday flexible shift. Enter actual punch times or total hours.
                          A full shift needs at least {SUNDAY_MIN_HOURS} hours. Break punches are optional.
                        </p>
                      )}
                      <div className="admin-form-grid admin-form-grid-4 grid-cols-2">
                        <TimeInput
                          label="Punch in"
                          value={r.in}
                          onChange={(v) => setPunch("in", v)}
                        />
                        <TimeInput
                          label="Break in"
                          value={r.bin}
                          disabled={noBreakDay}
                          onChange={(v) => setPunch("bin", v)}
                        />
                        <TimeInput
                          label="Break out"
                          value={r.bout}
                          disabled={noBreakDay}
                          onChange={(v) => setPunch("bout", v)}
                        />
                        <TimeInput
                          label="Punch out"
                          value={r.out}
                          onChange={(v) => setPunch("out", v)}
                        />
                      </div>
                      {!r.holidayAdditionalDay && (
                        <div className="mt-2 flex justify-end">
                          <button
                            type="button"
                            className="btn-ghost"
                            disabled={monthClosed || (r.in == null && dept == null)}
                            title="Use the entered Punch In or scheduled shift start, then add 10 hours"
                            onClick={() => {
                              const start = r.in ?? dept?.start;
                              if (start == null) return;
                              const end = start + 10 * 60;
                              const out = end % 1440;
                              if (r.out != null && r.out !== out && !confirm(
                                "Replace Punch Out " + fmtTime(r.out) + " with " + fmtTime(out) + "?",
                              )) return;
                              const outDate = end >= 1440 ? shiftIsoDay(date, 1) : date;
                              set({
                                ...(r.in == null ? { in: start, punchInAt: punchInstantIso(date, start, machineTz) } : {}),
                                out,
                                punchOutAt: punchInstantIso(outDate, out, machineTz),
                              });
                            }}
                          >
                            Fill Punch Out +10 hours
                          </button>
                        </div>
                      )}
                      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2">
                        {!c.isSat && (
                          <Toggle
                            checked={r.noBreak}
                            onChange={(v) => set({ noBreak: v })}
                            label="No break taken"
                          />
                        )}
                        {r.holidayAdditionalDay && <p className="font-semibold text-primary">
                          Holiday Additional Day · enter actual punch times or verified work hours
                        </p>}
                        {settings.overpay && !r.holidayAdditionalDay && (
                          <Toggle
                            checked={!!r.extraMarked}
                            onChange={(v) => {
                              if (v) set({ extraMarked: true, doubleShift: false });
                              else set({ extraMarked: false });
                            }}
                            label="Additional day"
                          />
                        )}
                        {settings.overpay && e.afterHours && !r.extraMarked && (
                          <Toggle
                            checked={!!r.doubleShift}
                            onChange={(v) =>
                              set({ doubleShift: v, otMarked: v ? false : r.otMarked })
                            }
                            label="Double shift (stayed for extra shift)"
                          />
                        )}
                        {settings.overpay && showOvertime && (
                          <Toggle
                            checked={r.otMarked}
                            onChange={(v) => {
                              if (v && r.extraMarked && r.otMode !== "custom") {
                                set({ otMarked: true, otMode: "custom", otHours: 0 });
                              } else {
                                set({ otMarked: v });
                              }
                            }}
                            label={c.isSat ? "Saturday overtime" : "Overtime"}
                          />
                        )}
                        {r.otMarked && showOvertime && (
                          <span className="flex items-center gap-2 text-sm">
                            {(!r.extraMarked || r.otMode !== "custom") && (
                              <select
                                className="field h-9 w-auto"
                                value={asText(r.otMode) === "custom" ? "custom" : "auto"}
                                onChange={(ev) =>
                                  set({ otMode: ev.target.value as "auto" | "custom" })
                                }
                              >
                                <option value="auto">Auto from shift</option>
                                <option value="custom">Custom hours</option>
                              </select>
                            )}
                            {asText(r.otMode) === "custom" && r.extraMarked && (
                              <span className="font-semibold">OT hours</span>
                            )}
                            {asText(r.otMode) === "custom" && (
                              <input
                                aria-label="Overtime hours"
                                type="number"
                                step="0.25"
                                min="0"
                                className="field h-9 w-24"
                                value={
                                  typeof r.otHours === "number" && Number.isFinite(r.otHours)
                                    ? r.otHours
                                    : 0
                                }
                                onChange={(ev) => set({ otHours: +ev.target.value })}
                                onInput={(ev) =>
                                  set({ otHours: +(ev.target as HTMLInputElement).value })
                                }
                              />
                            )}
                          </span>
                        )}
                        {c.extraDay && settings.overpay && !r.holidayAdditionalDay && (
                          <span className="flex items-center gap-2 text-sm">
                            Additional day hours
                            <input
                              type="number"
                              step="0.25"
                              min="0"
                              placeholder={c.worked != null ? fmtHours(c.worked) : "auto"}
                              className="field h-9 w-24"
                              value={
                                r.extraHours == null
                                  ? ""
                                  : typeof r.extraHours === "number" &&
                                      Number.isFinite(r.extraHours)
                                    ? r.extraHours
                                    : ""
                              }
                              onChange={(ev) =>
                                set({
                                  extraHours: ev.target.value === "" ? null : +ev.target.value,
                                })
                              }
                              onInput={(ev) => {
                                const v = (ev.target as HTMLInputElement).value;
                                set({ extraHours: v === "" ? null : +v });
                              }}
                            />
                          </span>
                        )}
                      </div>
                      {r.status === "half" && (
                        <input
                          className="field mt-3"
                          placeholder="Half day reason"
                          value={asText(r.halfReason)}
                          onChange={(ev) => set({ halfReason: ev.target.value })}
                          onInput={(ev) => set({ halfReason: (ev.target as HTMLInputElement).value })}
                        />
                      )}
                    </>
                  )}

                  <textarea
                    className="field mt-3 h-16 py-2"
                    placeholder="Note / reason (e.g. informed HR about late arrival)"
                    value={asText(r.note)}
                    onChange={(ev) => set({ note: ev.target.value })}
                    onInput={(ev) => set({ note: (ev.target as HTMLTextAreaElement).value })}
                  />

                  {rec &&
                    !timesOff && !r.presentOnly &&
                    (() => {
                      const tips: string[] = [];
                      const missing = Array.isArray(c.missing) ? c.missing : [];
                      if (c.missPunch)
                        tips.push(
                          `Missing ${missing.length} punch(es) — paste them from the machine or add a note.`,
                        );
                      if (r.in != null && r.out == null && !(sunday && c.manualWorked))
                        tips.push(
                          "Missing clock-out — paste punch out from the machine or add a note.",
                        );
                      if (variance.earlyStartMin > 0 && !manual)
                        tips.push(
                          `Early start ${variance.earlyStartMin} min before overnight shift (${fmtTime(dept?.start ?? null)}). Check AM/PM, or switch to Manual Attendance with Total Worked Hours.`,
                        );
                      if (manual && r.verifiedWorkedHours == null)
                        tips.push(
                          "Enter Total Worked Hours — Manual (e.g. 12, 16, 18, 22). Do not invent punch times just to force a total.",
                        );
                      if (manual && !asText(r.overrideReason).trim())
                        tips.push("Manual Attendance needs a reason.");
                      if (
                        !sunday &&
                        e.afterHours &&
                        !r.doubleShift &&
                        !c.extraDay &&
                        c.worked != null &&
                        c.worked >= c.shiftLen + 120
                      )
                        tips.push(
                          `Worked ${fmtHours(c.worked)} h — more than a normal shift. Tick "Double shift" if he stayed for an extra shift.`,
                        );
                      if (!r.doubleShift && c.worked != null && c.worked > 16 * 60)
                        tips.push(
                          `Shift duration ${fmtHours(c.worked)} h (>16 h) without double-shift flagged — tick "Double shift" if this was an extra shift.`,
                        );
                      if (c.lateLevel === "late" && !r.note)
                        tips.push("Late arrival — add a reason in the note.");
                      if (c.breakLevel === "over" && !r.note)
                        tips.push("Break over limit — add a reason in the note.");
                      return tips.length ? (
                        <ul className="mt-3 space-y-1 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm">
                          {tips.map((t) => (
                            <li key={t}>💡 {t}</li>
                          ))}
                        </ul>
                      ) : null;
                    })()}

                  {rec && (
                    <div className="admin-summary-strip">
                      <span>
                        Worked: <b>{c.worked != null ? `${fmtHours(c.worked)} h` : "—"}</b>
                      </span>
                      {c.breakTaken != null && (
                        <span>
                          Break: <b>{c.breakTaken}m</b>
                        </span>
                      )}
                      {(() => {
                        const flags = Array.isArray(c.flags) ? c.flags : [];
                        const violations = Array.isArray(c.violations) ? c.violations : [];
                        return flags.length ? (
                          flags.map((f) => (
                            <Tone
                              key={String(f)}
                              tone={
                                violations.includes(f) ||
                                (f == null ? "" : typeof f === "string" ? f : String(f)).startsWith(
                                  "Miss",
                                )
                                  ? "red"
                                  : undefined
                              }
                            >
                              {f == null ? "" : typeof f === "string" ? f : String(f)}
                            </Tone>
                          ))
                        ) : (
                          <Tone tone="green">{sunday ? "Sunday hours complete" : "On time"}</Tone>
                        );
                      })()}
                    </div>
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>
      {employees.length > 0 && (
        <div className="admin-emp-card mt-1 flex justify-end">{saveBtn}</div>
      )}
    </div>
  );
}
