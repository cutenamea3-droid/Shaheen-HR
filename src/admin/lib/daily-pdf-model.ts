import { resolveDeptAsOf } from "./shift-assignment";
import { attendanceAssessment } from "./attendance-assessment";
/**
 * Live selected-date model for sharp Daily Attendance / Performance / Combined PDFs.
 * Reuses calcDay — no formula changes; no hardcoded employee figures.
 */
import { calcDay, fmtHours, fmtTime, type DayCalc } from "./calc";
import type { Data } from "./reports";
import { RATING_LABEL, type DayRec, type Dept, type Employee, type Perf, type Rating } from "./types";

export type RemarkTone = "flag" | "muted" | "ot" | "ink";
export type RemarkSeg = { text: string; tone: RemarkTone };

export type PunchKey = "in" | "bin" | "bout" | "out";

export type DailyPunchCell = {
  text: string;
  stacked?: [string, string];
  flagged: boolean;
  muted: boolean;
};

/** Layout-only attendance badge under the employee name (no calc changes). */
export type DailyAttendanceStatusTone = "present" | "leave" | "absent" | "muted";

export type DailyAttendanceStatus = {
  /** Present / Absent / Leave (or paid-off labels). */
  label: string;
  tone: DailyAttendanceStatusTone;
};

export type DailyRow = {
  /** 1-based original roster index (gaps retained when peers lack a day record). */
  rowId: number;
  employee: Employee;
  dept: Dept | undefined;
  rec: DayRec;
  c: DayCalc;
  p: Perf | undefined;
  /** Selected-day attendance status for identity column (layout only). */
  attendanceStatus: DailyAttendanceStatus;
  shiftStart: string;
  shiftEnd: string;
  punches: Record<PunchKey, DailyPunchCell>;
  breakText: string;
  breakFlagged: boolean;
  hoursText: string;
  otText: string;
  remarks: RemarkSeg[];
  hrNote: string;
  rating: Rating | "";
  ratingLabel: string;
  lateMin: number | null;
  overBreakMin: number | null;
  missPunchCount: number;
  issueSummary: string;
  perfNoteText: string;
  flaggedEmployee: boolean;
  flaggedEventCount: number;
};

export type DailyKpi = {
  label: string;
  value: string;
  tone: "primary" | "alert" | "muted" | "gold";
};

export type DailyReportKind = "attendance" | "performance" | "combined";

export type DailyReportModel = {
  kind: DailyReportKind;
  date: string;
  dateLabel: string;
  title: string;
  detailCaption: string;
  legend: [string, string];
  kpis: DailyKpi[];
  rows: DailyRow[];
  employeeCount: number;
  flaggedEmployees: number;
  flaggedEvents: number;
};

const DASH = "—";

const LEGEND_DASH =
  "— = no flagged item or value not recorded, depending on the column. Original employee row IDs retained.";

const LEGEND_GRACE =
  "Grace-period lateness and break leeway are not counted as violations. Reported hours and overtime are unchanged.";

const LEGEND_PERF =
  "Counts reflect the source ratings and flagged events. A Good rating may still have an individual violation.";

function rosterEmployees(data: Data): Employee[] {
  return Array.isArray(data.employees) ? data.employees : [];
}

function rosterDepts(data: Data): Dept[] {
  return Array.isArray(data.depts) ? data.depts : [];
}

function dayMap(data: Data, date: string): Record<string, DayRec> {
  return data.records && typeof data.records === "object" && !Array.isArray(data.records)
    ? data.records[date] ?? {}
    : {};
}

export function sharpDateLabel(date: string): string {
  const [y, mo, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(y, mo - 1, d)
    .toLocaleDateString("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
    })
    .toUpperCase();
}

function toneForFlag(flag: string): RemarkTone {
  const t = flag.toLowerCase();
  if (t.startsWith("over time") || t.startsWith("additional day") || t.startsWith("double shift")) {
    return "ot";
  }
  if (
    t.includes("under grace") ||
    t.includes("(leeway)") ||
    t === "no break" ||
    t.includes("provisional") ||
    t.includes("hr verified") ||
    t.includes("original punches") ||
    t.startsWith("half day") ||
    t === "paid leave" ||
    t === "unpaid leave" ||
    t === "company paid off" ||
    t === "compensatory paid off" ||
    t === "holiday worked"
  ) {
    return "muted";
  }
  if (
    t.startsWith("late ") ||
    t.startsWith("miss punch") ||
    t.includes("over break") ||
    t === "absent" ||
    t.includes("saturday target") ||
    t.startsWith("early ")
  ) {
    return "flag";
  }
  return "ink";
}

function remarkSegs(c: DayCalc): RemarkSeg[] {
  const flags = Array.isArray(c.flags) ? c.flags : [];
  if (!flags.length) return [];
  return flags.map((f) => ({ text: f, tone: toneForFlag(f) }));
}

/**
 * Map DayRec.status → Present / Absent / Leave (plus paid-off labels).
 * Display only — does not change calcDay / payroll.
 */
export function attendanceStatusForRec(rec: DayRec): DailyAttendanceStatus {
  if (rec.status === "absent") return { label: "Absent", tone: "absent" };
  if (rec.status === "leave") return { label: "Leave", tone: "leave" };
  if (rec.status === "company_off") return { label: "Company Paid Off", tone: "muted" };
  if (rec.status === "comp_off") return { label: "Compensatory Off", tone: "muted" };
  // present | half — who came
  return { label: "Present", tone: "present" };
}

function punchCell(rec: DayRec, c: DayCalc, k: PunchKey): DailyPunchCell {
  if (rec.status === "leave") return { text: "Leave", flagged: false, muted: true };
  if (rec.status === "company_off") return { text: "Company Paid Off", flagged: false, muted: true };
  if (rec.status === "comp_off") return { text: "Compensatory Paid Off", flagged: false, muted: true };
  if (rec.status === "absent") return { text: "Absent", flagged: true, muted: false };

  const noBreakDay = c.isSat || rec.noBreak;
  if ((k === "bin" || k === "bout") && noBreakDay) {
    return { text: "No break", stacked: ["No", "break"], flagged: false, muted: true };
  }

  const missing = Array.isArray(c.missing) ? c.missing : [];
  if (missing.includes(k)) {
    return { text: "Miss punch", stacked: ["Miss", "punch"], flagged: true, muted: false };
  }

  const v = rec[k];
  const text = fmtTime(v) || DASH;
  const lateFlag = k === "in" && c.lateLevel === "late";
  const breakFlag = (k === "bin" || k === "bout") && c.breakLevel === "over";
  return { text: text || DASH, flagged: lateFlag || breakFlag, muted: !text };
}

function issueSummary(c: DayCalc): string {
  const viol = Array.isArray(c.violations) ? c.violations : [];
  const parts: string[] = [];
  for (const v of viol) {
    if (/^miss punch/i.test(v)) {
      if (!parts.includes("Miss punch")) parts.push("Miss punch");
      continue;
    }
    if (/^late /i.test(v) || /over break/i.test(v) || /^absent$/i.test(v) || /saturday/i.test(v)) {
      parts.push(v);
      continue;
    }
    parts.push(v);
  }
  return parts.join(" · ");
}

function buildRows(data: Data, date: string): DailyRow[] {
  const day = dayMap(data, date);
  const depts = rosterDepts(data);
  const out: DailyRow[] = [];
  rosterEmployees(data).forEach((e, i) => {
    const rec = day[e.id];
    if (!rec) return;
    const dept = resolveDeptAsOf(e, depts, date);
    const c = calcDay(e, dept, date, rec, data.settings);
    const p = attendanceAssessment(rec, c, data.perf?.[date]?.[e.id]);
    const lateViolation = c.lateLevel === "late";
    const overViolation = c.breakLevel === "over";
    const miss = !!c.missPunch;
    let flaggedEventCount = 0;
    if (lateViolation) flaggedEventCount++;
    if (overViolation) flaggedEventCount++;
    if (miss) flaggedEventCount++;
    if (c.isSun && c.shortMin > 0) flaggedEventCount++;
    const rating = (p?.rating ?? "") as Rating | "";
    const hoursText =
      rec.provisional && c.worked == null
        ? "Pending"
        : c.worked != null
          ? fmtHours(c.worked)
          : DASH;
    out.push({
      rowId: i + 1,
      employee: e,
      dept,
      rec,
      c,
      p,
      attendanceStatus: attendanceStatusForRec(rec),
      shiftStart: dept && !c.isSun ? fmtTime(dept.start) : DASH,
      shiftEnd: dept && !c.isSun ? fmtTime(dept.end) : DASH,
      punches: {
        in: punchCell(rec, c, "in"),
        bin: punchCell(rec, c, "bin"),
        bout: punchCell(rec, c, "bout"),
        out: punchCell(rec, c, "out"),
      },
      breakText: c.breakTaken != null ? `${c.breakTaken}m` : DASH,
      breakFlagged: c.breakLevel === "over",
      hoursText,
      otText: c.overtimeMin > 0 ? fmtHours(c.overtimeMin) : DASH,
      remarks: remarkSegs(c),
      hrNote: (rec.note || "").trim(),
      rating,
      ratingLabel: rating ? RATING_LABEL[rating] : "Not rated",
      lateMin: lateViolation ? c.lateMin : null,
      overBreakMin: overViolation ? c.overBreak : null,
      missPunchCount: miss ? 1 : 0,
      issueSummary: issueSummary(c),
      perfNoteText: (p?.note || "").trim() || issueSummary(c) || "None",
      flaggedEmployee: flaggedEventCount > 0,
      flaggedEventCount,
    });
  });
  return out;
}

function countRatings(rows: DailyRow[]) {
  let good = 0;
  let average = 0;
  let poor = 0;
  let rated = 0;
  for (const r of rows) {
    if (!r.rating) continue;
    rated++;
    if (r.rating === "excellent" || r.rating === "good") good++;
    else if (r.rating === "average") average++;
    else poor++;
  }
  return { good, average, poor, rated };
}

function kpiTone(kind: DailyKpi["tone"], n: number): DailyKpi["tone"] {
  if (kind === "alert") return n > 0 ? "alert" : "primary";
  return kind;
}

export function buildDailyReportModel(
  data: Data,
  date: string,
  kind: DailyReportKind,
): DailyReportModel {
  const rows = buildRows(data, date);
  const employeeCount = rows.length;
  const lateArrivals = rows.filter((r) => r.c.lateLevel === "late").length;
  const overBreaks = rows.filter((r) => r.c.breakLevel === "over").length;
  const missedPunches = rows.filter((r) => r.c.missPunch).length;
  const noBreak = rows.filter((r) => r.rec.noBreak || (r.c.isSat && r.rec.status === "present")).length;
  const otMin = rows.reduce((a, r) => a + (r.c.overtimeMin || 0), 0);
  const flaggedEmployees = rows.filter((r) => r.flaggedEmployee).length;
  const flaggedEvents = rows.reduce((a, r) => a + r.flaggedEventCount, 0);
  const ratings = countRatings(rows);
  const dateLabel = sharpDateLabel(date);

  const sharedDashLegend: [string, string] = ["", LEGEND_DASH];

  if (kind === "attendance") {
    const kpis: DailyKpi[] = [
      { label: "Employee records", value: String(employeeCount), tone: "primary" },
      { label: "Late arrivals", value: String(lateArrivals), tone: kpiTone("alert", lateArrivals) },
      { label: "Over breaks", value: String(overBreaks), tone: kpiTone("alert", overBreaks) },
      { label: "Missed punches", value: String(missedPunches), tone: kpiTone("alert", missedPunches) },
      {
        label: "Recorded overtime",
        value: otMin > 0 ? `${fmtHours(otMin)} h` : "0.00 h",
        tone: "primary",
      },
      { label: "No break recorded", value: String(noBreak), tone: "muted" },
    ];
    return {
      kind,
      date,
      dateLabel,
      title: "Daily Attendance Report",
      detailCaption: `Attendance detail  |  ${flaggedEmployees} employees with ${flaggedEvents} flagged events`,
      legend: [LEGEND_GRACE, LEGEND_DASH],
      kpis,
      rows,
      employeeCount,
      flaggedEmployees,
      flaggedEvents,
    };
  }

  if (kind === "performance") {
    const kpis: DailyKpi[] = [
      { label: "Employees rated", value: String(ratings.rated || employeeCount), tone: "primary" },
      { label: "Good", value: String(ratings.good), tone: "primary" },
      { label: "Average", value: String(ratings.average), tone: ratings.average ? "gold" : "primary" },
      { label: "Late arrivals", value: String(lateArrivals), tone: kpiTone("alert", lateArrivals) },
      { label: "Over breaks", value: String(overBreaks), tone: kpiTone("alert", overBreaks) },
      { label: "Missed punches", value: String(missedPunches), tone: kpiTone("alert", missedPunches) },
    ];
    return {
      kind,
      date,
      dateLabel,
      title: "Daily Performance Report",
      detailCaption: `Performance detail  |  ${flaggedEmployees} employees with ${flaggedEvents} flagged events`,
      legend: [LEGEND_PERF, LEGEND_DASH],
      kpis,
      rows,
      employeeCount,
      flaggedEmployees,
      flaggedEvents,
    };
  }

  const kpis: DailyKpi[] = [
    { label: "Employee records", value: String(employeeCount), tone: "primary" },
    { label: "Good", value: String(ratings.good), tone: "primary" },
    { label: "Average", value: String(ratings.average), tone: ratings.average ? "gold" : "primary" },
    { label: "Late arrivals", value: String(lateArrivals), tone: kpiTone("alert", lateArrivals) },
    { label: "Over breaks", value: String(overBreaks), tone: kpiTone("alert", overBreaks) },
    { label: "Missed punches", value: String(missedPunches), tone: kpiTone("alert", missedPunches) },
    {
      label: "Recorded overtime",
      value: otMin > 0 ? `${fmtHours(otMin)} h` : "0.00 h",
      tone: "primary",
    },
  ];
  void sharedDashLegend;
  return {
    kind,
    date,
    dateLabel,
    title: "Daily Attendance & Performance",
    detailCaption: `Combined detail  |  ${flaggedEmployees} employees with ${flaggedEvents} flagged events`,
    legend: [LEGEND_GRACE, LEGEND_DASH],
    kpis,
    rows,
    employeeCount,
    flaggedEmployees,
    flaggedEvents,
  };
}
