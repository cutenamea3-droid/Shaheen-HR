/**
 * Monthly team Present / Leave / Absent rollup for PDF export.
 * Layout-facing model only — reads live attendance records; no calc/payroll changes.
 */
import { monthDays, shortDate } from "./calc";
import type { DayRec, Employee } from "./types";
import type { Data } from "./reports";
import { monthLabel } from "./monthly-report-model";

const asText = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : String(v));

export type TeamLeaveDay = {
  date: string;
  dayLabel: string;
  reason: string;
  paid: boolean;
  kind: "leave" | "company_off" | "comp_off";
};

export type TeamAbsentDay = {
  date: string;
  dayLabel: string;
  note: string;
};

export type TeamPresentDay = {
  date: string;
  dayLabel: string;
  half: boolean;
  halfReason: string;
};

export type TeamAttendanceRow = {
  index: number;
  employeeId: string;
  name: string;
  deptName: string;
  present: TeamPresentDay[];
  leave: TeamLeaveDay[];
  absent: TeamAbsentDay[];
};

export type TeamAttendanceOverview = {
  month: string;
  monthLabel: string;
  rosterCount: number;
  employeesWithRecords: number;
  totalPresentDays: number;
  totalLeaveDays: number;
  totalAbsentDays: number;
};

export type TeamAttendanceModel = {
  month: string;
  monthLabel: string;
  overview: TeamAttendanceOverview;
  rows: TeamAttendanceRow[];
};

function rosterEmployees(data: Data): Employee[] {
  return Array.isArray(data.employees) ? data.employees : [];
}

function rosterDepts(data: Data) {
  return Array.isArray(data.depts) ? data.depts : [];
}

function recordsMap(data: Data): Record<string, Record<string, DayRec>> {
  return data.records && typeof data.records === "object" && !Array.isArray(data.records)
    ? data.records
    : {};
}

function leaveReason(rec: DayRec, kind: TeamLeaveDay["kind"]): string {
  const note = asText(rec.note).trim();
  if (note) return note;
  if (kind === "company_off") return "Company Paid Off";
  if (kind === "comp_off") return "Compensatory Paid Off";
  return rec.leavePaid ? "Paid leave" : "Unpaid leave";
}

function formatLeaveLine(entry: TeamLeaveDay): string {
  const paidTag =
    entry.kind === "leave" ? (entry.paid ? "Paid" : "Unpaid") : entry.kind === "company_off" ? "Company Off" : "Comp Off";
  return `${entry.dayLabel}: ${entry.reason} (${paidTag})`;
}

function formatAbsentLine(entry: TeamAbsentDay): string {
  const note = asText(entry.note).trim();
  return note ? `${entry.dayLabel}: ${note}` : entry.dayLabel;
}

function formatPresentLine(entry: TeamPresentDay): string {
  if (!entry.half) return entry.dayLabel;
  const reason = asText(entry.halfReason).trim();
  return reason ? `${entry.dayLabel} (half: ${reason})` : `${entry.dayLabel} (half)`;
}

/** Human lines for PDF cells — Leave includes reason + day; Absent is day (+ optional note). */
export function teamLeaveCell(row: TeamAttendanceRow): string {
  if (!row.leave.length) return "—";
  return row.leave.map(formatLeaveLine).join("\n");
}

export function teamAbsentCell(row: TeamAttendanceRow): string {
  if (!row.absent.length) return "—";
  return row.absent.map(formatAbsentLine).join("\n");
}

export function teamPresentCell(row: TeamAttendanceRow): string {
  if (!row.present.length) return "0";
  const count = String(row.present.length);
  const days = row.present.map(formatPresentLine).join(", ");
  return `${count}\n${days}`;
}

export function buildTeamAttendanceModel(data: Data, month: string): TeamAttendanceModel {
  const m = asText(month).slice(0, 7);
  const label = monthLabel(m);
  const depts = rosterDepts(data);
  const records = recordsMap(data);
  const days = monthDays(m);
  const rows: TeamAttendanceRow[] = [];
  let totalPresentDays = 0;
  let totalLeaveDays = 0;
  let totalAbsentDays = 0;
  let employeesWithRecords = 0;

  rosterEmployees(data).forEach((e, i) => {
    const present: TeamPresentDay[] = [];
    const leave: TeamLeaveDay[] = [];
    const absent: TeamAbsentDay[] = [];
    let had = false;

    for (const d of days) {
      const rec = records[d]?.[e.id];
      if (!rec) continue;
      had = true;
      if (rec.status === "present" || rec.status === "half") {
        present.push({
          date: d,
          dayLabel: shortDate(d),
          half: rec.status === "half",
          halfReason: asText(rec.halfReason),
        });
      } else if (rec.status === "leave" || rec.status === "company_off" || rec.status === "comp_off") {
        leave.push({
          date: d,
          dayLabel: shortDate(d),
          reason: leaveReason(rec, rec.status),
          paid: rec.status === "leave" ? !!rec.leavePaid : true,
          kind: rec.status,
        });
      } else if (rec.status === "absent") {
        absent.push({
          date: d,
          dayLabel: shortDate(d),
          note: asText(rec.note),
        });
      }
    }

    if (had) employeesWithRecords++;
    totalPresentDays += present.length;
    totalLeaveDays += leave.length;
    totalAbsentDays += absent.length;

    rows.push({
      index: i + 1,
      employeeId: asText(e.id),
      name: asText(e.name) || "—",
      deptName: depts.find((d) => d.id === e.deptId)?.name ?? "—",
      present,
      leave,
      absent,
    });
  });

  return {
    month: m,
    monthLabel: label,
    overview: {
      month: m,
      monthLabel: label,
      rosterCount: rows.length,
      employeesWithRecords,
      totalPresentDays,
      totalLeaveDays,
      totalAbsentDays,
    },
    rows,
  };
}
