import { leaveBalance, monthDays } from "./calc";
import type { DayRec, Employee } from "./types";

const asText = (v: unknown): string => (v == null ? "" : typeof v === "string" ? v : String(v));

export type LeaveDayEntry = {
  date: string;
  employeeId: string;
  paid: boolean;
  note: string;
};

export type LeaveRosterRow = {
  employeeId: string;
  name: string;
  balanceAsOf: number;
  paidThisMonth: number;
  unpaidThisMonth: number;
  openingLeave: number;
  joinMonth: string;
};

/** Existing leave days for a month — derived from attendance records only. */
export function listLeaveDaysInMonth(
  month: string,
  employees: Employee[],
  records: Record<string, Record<string, DayRec>>,
): LeaveDayEntry[] {
  const roster = Array.isArray(employees) ? employees : [];
  const days =
    records && typeof records === "object" && !Array.isArray(records) ? records : {};
  const out: LeaveDayEntry[] = [];
  for (const d of monthDays(month)) {
    const day = days[d];
    if (!day) continue;
    for (const e of roster) {
      const r = day[e.id];
      if (r?.status === "leave") {
        out.push({
          date: d,
          employeeId: e.id,
          paid: !!r.leavePaid,
          note: asText(r.note),
        });
      }
    }
  }
  return out.sort(
    (a, b) =>
      asText(a.date).localeCompare(asText(b.date)) ||
      asText(a.employeeId).localeCompare(asText(b.employeeId)),
  );
}

/** Roster using existing leaveBalance / openingLeave / joinMonth accrual — no new policy. */
export function leaveRoster(
  employees: Employee[],
  records: Record<string, Record<string, DayRec>>,
  asOf: string,
): LeaveRosterRow[] {
  const asOfDay = asOf == null ? "" : typeof asOf === "string" ? asOf : String(asOf);
  const month = asOfDay.slice(0, 7);
  const roster = Array.isArray(employees) ? employees : [];
  const days =
    records && typeof records === "object" && !Array.isArray(records) ? records : {};
  return roster.map((e) => {
    let paidThisMonth = 0;
    let unpaidThisMonth = 0;
    for (const d of monthDays(month)) {
      if (d > asOfDay) continue;
      const r = days[d]?.[e.id];
      if (r?.status !== "leave") continue;
      if (r.leavePaid) paidThisMonth++;
      else unpaidThisMonth++;
    }
    return {
      employeeId: asText(e.id),
      name: asText(e.name),
      balanceAsOf: leaveBalance(e, asOfDay, days),
      paidThisMonth,
      unpaidThisMonth,
      openingLeave:
        typeof e.openingLeave === "number" && Number.isFinite(e.openingLeave)
          ? e.openingLeave
          : Number.isFinite(Number(e.openingLeave))
            ? Number(e.openingLeave)
            : 0,
      joinMonth: asText(e.joinMonth),
    };
  });
}

export function leaveDaysOnDate(
  date: string,
  employees: Employee[],
  records: Record<string, Record<string, DayRec>>,
): LeaveDayEntry[] {
  const roster = Array.isArray(employees) ? employees : [];
  const days =
    records && typeof records === "object" && !Array.isArray(records) ? records : {};
  const day = days[date] ?? {};
  return roster
    .filter((e) => day[e.id]?.status === "leave")
    .map((e) => ({
      date,
      employeeId: e.id,
      paid: !!day[e.id]!.leavePaid,
      note: asText(day[e.id]!.note),
    }));
}


/** Establish eligible credit months without changing any historical attendance row. */
export function paidLeaveSources(
  employee: Employee,
  date: string,
  records: Record<string, Record<string, DayRec>>,
): string[] {
  const month = date.slice(0, 7);
  const available = new Map<string, number>();
  if (employee.openingLeave > 0) available.set("opening", employee.openingLeave);
  const [year, firstMonth] = employee.joinMonth.split("-").map(Number);
  if (Number.isFinite(year) && firstMonth >= 1 && firstMonth <= 12) {
    for (let index = year * 12 + firstMonth - 1; ; index++) {
      const key = `${String(Math.floor(index / 12)).padStart(4, "0")}-${String(index % 12 + 1).padStart(2, "0")}`;
      if (key > month) break;
      available.set(key, 1);
    }
  }
  const used = Object.entries(records).sort(([a], [b]) => a.localeCompare(b)).flatMap(([day, rows]) => {
    const row = rows?.[employee.id];
    return day !== date && day.slice(0, 7) <= month && row?.status === "leave" && row.leavePaid
      ? [{ month: day.slice(0, 7), source: row.leavePaidFromMonth }]
      : [];
  });
  const spend = (source: string) => available.set(source, (available.get(source) ?? 0) - 1);
  for (const { source } of used) {
    if (source && available.has(source)) spend(source);
  }
  for (const row of used) {
    if (row.source && available.has(row.source)) continue;
    const source = (available.get(row.month) ?? 0) >= 1 ? row.month
      : [...available].find(([key, count]) => count >= 1 && (key === "opening" || key <= row.month))?.[0];
    if (source) spend(source);
    else {
      // An older unallocated paid day still reduces the existing balance.
      const next = [...available].find(([, count]) => count >= 1)?.[0];
      if (next) spend(next);
    }
  }
  return [...available]
    .filter(([, count]) => count >= 1)
    .map(([source]) => source)
    .sort((a, b) => b === month ? 1 : a === month ? -1 : b.localeCompare(a));
}
