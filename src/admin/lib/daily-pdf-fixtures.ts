/**
 * Fixture approximating the Sharp Nov 25 reference roster order + punches.
 * Used only for layout/KPI unit tests — production PDFs use live selected-date data.
 */
import { parseTime } from "./calc";
import type { Data } from "./reports";
import { emptyRec, type DayRec, type Dept, type Employee, type Perf, type Settings } from "./types";

const DATE = "2026-11-25";

const settings: Settings = {
  company: "Shaheen Transport LLC",
  grace: 15,
  breakMin: 45,
  breakLeeway: 3,
  satTargetHours: 4,
  overpay: true,
};

const depts: Dept[] = [
  { id: "d_mgr", name: "Manager", start: 300, end: 900 },
  { id: "d_disp", name: "Dispatch", start: 300, end: 900 },
  { id: "d_book", name: "Booking", start: 300, end: 900 },
  { id: "d_acc", name: "Accounts", start: 420, end: 1020 },
  { id: "d_ah", name: "After Hours", start: 1020, end: 300 },
  { id: "d_safe", name: "Safety", start: 360, end: 960 },
  { id: "d_hr", name: "HR & Compliance", start: 360, end: 960 },
];

function emp(id: string, name: string, deptId: string, afterHours = false): Employee {
  return { id, name, deptId, afterHours, joinMonth: "2026-10", openingLeave: 0 };
}

/** Roster order matches Sharp reference row IDs (gaps 8 / 13 have no day record). */
const employees: Employee[] = [
  emp("e1", "Ali asad", "d_mgr"),
  emp("e2", "Zohaib Hassan", "d_disp"),
  emp("e3", "Abdullah", "d_book"),
  emp("e4", "Ahsan Sardar", "d_disp"),
  emp("e5", "Tahir Fareed", "d_acc"),
  emp("e6", "Afraz Mubarak", "d_disp"),
  emp("e7", "Ali Raza", "d_acc"),
  emp("e8", "Syed Sohail", "d_disp"), // no record → gap
  emp("e9", "Ghulam Mujtaba", "d_ah", true),
  emp("e10", "Muhammad Shahzad", "d_safe"),
  emp("e11", "Mehtab Khan", "d_disp"),
  emp("e12", "Ahmad", "d_safe"),
  emp("e13", "Ali Hamza", "d_acc"), // no record → gap
  emp("e14", "Yousaf", "d_hr"),
];

function t(raw: string): number {
  const m = parseTime(raw);
  if (m == null) throw new Error(`bad time ${raw}`);
  return m;
}

function present(partial: Partial<DayRec> & { in: number | null; out: number | null }): DayRec {
  return {
    ...emptyRec(),
    status: "present",
    bin: null,
    bout: null,
    noBreak: false,
    ...partial,
  };
}

const day: Record<string, DayRec> = {
  e1: present({
    in: t("5:34 AM"),
    bin: t("1:12 PM"),
    bout: t("1:53 PM"),
    out: t("5:37 PM"),
    note: "Employee was Informed to Tariq Sir About Late !",
  }),
  e2: present({ in: t("5:16 AM"), out: t("4:16 PM"), noBreak: true }),
  e3: present({ in: t("5:06 AM"), bin: t("1:16 PM"), bout: t("2:05 PM"), out: t("3:14 PM") }),
  e4: present({ in: t("4:52 AM"), bin: t("1:29 PM"), bout: t("2:16 PM"), out: null }),
  e5: present({ in: t("7:03 AM"), bin: t("10:29 AM"), bout: t("11:15 AM"), out: t("5:00 PM") }),
  e6: present({ in: t("5:06 AM"), out: t("5:37 PM"), noBreak: true }),
  e7: present({ in: t("7:05 AM"), bin: t("12:20 PM"), bout: t("1:17 PM"), out: t("5:00 PM") }),
  e9: present({
    in: t("5:02 PM"),
    out: t("5:06 AM"),
    noBreak: true,
    otMarked: true,
    otMode: "custom",
    otHours: 2,
  }),
  e10: present({ in: t("6:03 AM"), bin: t("1:54 PM"), bout: t("2:39 PM"), out: t("4:18 PM") }),
  e11: present({
    in: t("4:14 AM"),
    bin: t("12:40 PM"),
    bout: t("1:26 PM"),
    out: t("5:02 PM"),
    otMarked: true,
    otMode: "custom",
    otHours: 3,
  }),
  e12: present({ in: t("6:00 AM"), bin: t("12:16 PM"), bout: t("1:11 PM"), out: t("4:25 PM") }),
  e14: present({
    in: t("7:10 AM"),
    bin: t("11:19 AM"),
    bout: null,
    out: t("4:12 PM"),
    note: "Employee was Informed to Manager About Late !",
  }),
};

const perf: Record<string, Perf> = {
  e1: { rating: "average", note: "" },
  e2: { rating: "average", note: "" },
  e3: { rating: "average", note: "" },
  e4: { rating: "good", note: "" },
  e5: { rating: "good", note: "" },
  e6: { rating: "good", note: "" },
  e7: { rating: "average", note: "" },
  e9: { rating: "good", note: "" },
  e10: { rating: "good", note: "" },
  e11: { rating: "good", note: "" },
  e12: { rating: "average", note: "" },
  e14: { rating: "average", note: "" },
};

export function fixtureSharpNov25(): Data {
  // Deep clone so tests can mutate notes/roster without polluting later cases.
  return {
    depts: depts.map((d) => ({ ...d })),
    employees: employees.map((e) => ({ ...e })),
    records: { [DATE]: Object.fromEntries(Object.entries(day).map(([id, rec]) => [id, { ...rec }])) },
    perf: { [DATE]: Object.fromEntries(Object.entries(perf).map(([id, p]) => [id, { ...p }])) },
    settings: { ...settings },
  };
}

export const SHARP_NOV25_DATE = DATE;

/** Headline KPIs from the Sharp reference (validate model — do not hardcode into PDF). */
export const SHARP_NOV25_TARGETS = {
  employees: 12,
  late: 3,
  overBreaks: 3,
  missed: 2,
  otHours: 5,
  noBreak: 3,
  good: 6,
  average: 6,
  flaggedEmployees: 7,
  flaggedEvents: 8,
};
