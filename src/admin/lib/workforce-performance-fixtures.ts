/**
 * Synthetic November 2026 workforce fixture for tests / PDF media.
 * Includes Toqeer (2 days) so exclude-path can match Full HR Audit headline totals.
 * Does not touch production storage.
 */
import { emptyRec, type DayRec, type Dept, type Employee, type Perf, type Rating, type Settings } from "./types";
import type { Data } from "./reports";

const settings: Settings = {
  company: "Shaheen Transport LLC",
  grace: 15,
  breakMin: 45,
  breakLeeway: 3,
  satTargetHours: 4,
  overpay: true,
};

const depts: Dept[] = [
  { id: "d_dispatch", name: "Dispatch", start: 300, end: 900 },
  { id: "d_accounts", name: "Accounts", start: 420, end: 1020 },
  { id: "d_safety", name: "Safety", start: 360, end: 960 },
  { id: "d_manager", name: "Manager", start: 300, end: 900 },
  { id: "d_hr", name: "HR & Compliance", start: 360, end: 960 },
  { id: "d_booking", name: "Booking", start: 300, end: 900 },
  { id: "d_ah", name: "After Hours", start: 1020, end: 300 },
];

function emp(id: string, name: string, deptId: string, afterHours = false): Employee {
  return { id, name, deptId, afterHours, joinMonth: "2026-10", openingLeave: 0 };
}

/**
 * Build a Nov 2026 dataset whose excluded-Toqeer rollups target Full HR Audit headlines:
 * 13 emp / 304 days / 203 Good / 61 Avg / 8 Poor / 3 poor-staff / 114 OT / 55.88 addl.
 */
export function fixtureNovember2026Workforce(): Data {
  const employees: Employee[] = [
    emp("e_ali", "Ali Asad", "d_manager"),
    emp("e_zohaib", "Zohaib Hassan", "d_dispatch"),
    emp("e_abdullah", "Abdullah", "d_booking"),
    emp("e_ahsan", "Ahsan Sardar", "d_dispatch"),
    emp("e_tahir", "Tahir Fareed", "d_accounts"),
    emp("e_afraz", "Afraz Mubarak", "d_dispatch"),
    emp("e_raza", "Ali Raza", "d_accounts"),
    emp("e_sohail", "Syed Sohail", "d_dispatch"),
    emp("e_ghulam", "Ghulam Mujtaba", "d_ah", true),
    emp("e_shahzad", "Muhammad Shahzad", "d_safety"),
    emp("e_mehtab", "Mehtab Khan", "d_dispatch"),
    emp("e_ahmad", "Ahmad", "d_safety"),
    emp("e_yousaf", "Yousaf", "d_hr"),
    emp("e_toqeer", "Toqeer Ahmad", "d_dispatch"),
  ];

  const targets: {
    id: string;
    days: number;
    hours: number;
    good: number;
    avg: number;
    poor: number;
    ot: number;
    extra: number;
    late: number;
    brk: number;
    punch: number;
    poorDates?: string[];
  }[] = [
    { id: "e_ali", days: 23, hours: 169.25, good: 7, avg: 10, poor: 4, ot: 0, extra: 0, late: 9, brk: 9, punch: 7, poorDates: ["2026-11-05", "2026-11-06", "2026-11-20", "2026-11-27"] },
    { id: "e_zohaib", days: 25, hours: 212.07, good: 16, avg: 6, poor: 0, ot: 0, extra: 0, late: 2, brk: 6, punch: 4 },
    { id: "e_abdullah", days: 24, hours: 201.23, good: 12, avg: 8, poor: 1, ot: 0, extra: 0, late: 3, brk: 8, punch: 3, poorDates: ["2026-11-18"] },
    { id: "e_ahsan", days: 23, hours: 152.18, good: 12, avg: 6, poor: 3, ot: 0, extra: 0, late: 4, brk: 10, punch: 9, poorDates: ["2026-11-20", "2026-11-23", "2026-11-27"] },
    { id: "e_tahir", days: 23, hours: 191.37, good: 15, avg: 5, poor: 0, ot: 0, extra: 5.88, late: 2, brk: 4, punch: 5 },
    { id: "e_afraz", days: 22, hours: 184.72, good: 17, avg: 2, poor: 0, ot: 0, extra: 0, late: 1, brk: 0, punch: 2 },
    { id: "e_raza", days: 22, hours: 187.12, good: 15, avg: 4, poor: 0, ot: 0, extra: 0, late: 1, brk: 3, punch: 4 },
    { id: "e_sohail", days: 19, hours: 193.57, good: 18, avg: 0, poor: 0, ot: 0, extra: 0, late: 0, brk: 0, punch: 0 },
    { id: "e_ghulam", days: 25, hours: 341.07, good: 22, avg: 0, poor: 0, ot: 39, extra: 50, late: 0, brk: 0, punch: 1 },
    { id: "e_shahzad", days: 23, hours: 186.32, good: 19, avg: 2, poor: 0, ot: 0, extra: 0, late: 2, brk: 0, punch: 2 },
    { id: "e_mehtab", days: 29, hours: 273.27, good: 18, avg: 8, poor: 0, ot: 75, extra: 0, late: 3, brk: 8, punch: 6 },
    { id: "e_ahmad", days: 22, hours: 175.05, good: 14, avg: 7, poor: 0, ot: 0, extra: 0, late: 3, brk: 4, punch: 3 },
    { id: "e_yousaf", days: 24, hours: 214.75, good: 18, avg: 3, poor: 0, ot: 0, extra: 0, late: 1, brk: 3, punch: 3 },
    { id: "e_toqeer", days: 2, hours: 16.28, good: 2, avg: 0, poor: 0, ot: 0, extra: 0, late: 0, brk: 0, punch: 0 },
  ];

  const records: Data["records"] = {};
  const perf: Data["perf"] = {};

  const ensureDay = (date: string) => {
    if (!records[date]) records[date] = {};
    if (!perf[date]) perf[date] = {};
  };

  for (const t of targets) {
    const e = employees.find((x) => x.id === t.id)!;
    const dates: string[] = [];
    for (let d = 1; d <= 30 && dates.length < t.days; d++) {
      const date = `2026-11-${String(d).padStart(2, "0")}`;
      const wd = new Date(2026, 10, d).getDay();
      if (wd === 0 && dates.length + (30 - d) >= t.days) continue;
      dates.push(date);
    }
    for (const pd of t.poorDates ?? []) {
      if (!dates.includes(pd)) {
        if (dates.length >= t.days) dates[dates.length - 1] = pd;
        else dates.push(pd);
      }
    }
    dates.sort();

    const hoursEach = t.hours / t.days;
    let lateLeft = t.late;
    let brkLeft = t.brk;
    let punchLeft = t.punch;
    const poorSet = new Set(t.poorDates ?? []);

    // Rated days may be fewer than working days (Full HR Audit: 272 rated vs 304 workdays).
    type Slot = Rating | "";
    const ratingPlan: Slot[] = dates.map((date) => (poorSet.has(date) ? "poor" : ""));
    let poorAssigned = ratingPlan.filter((r) => r === "poor").length;
    while (poorAssigned < t.poor) {
      const i = ratingPlan.findIndex((r) => r === "");
      if (i < 0) break;
      ratingPlan[i] = "poor";
      poorAssigned++;
    }
    let avgAssigned = 0;
    for (let i = 0; i < ratingPlan.length && avgAssigned < t.avg; i++) {
      if (ratingPlan[i] === "") {
        ratingPlan[i] = "average";
        avgAssigned++;
      }
    }
    let goodAssigned = 0;
    for (let i = 0; i < ratingPlan.length && goodAssigned < t.good; i++) {
      if (ratingPlan[i] === "") {
        ratingPlan[i] = "good";
        goodAssigned++;
      }
    }

    dates.forEach((date, idx) => {
      ensureDay(date);
      const rating = ratingPlan[idx] ?? "";
      const late = lateLeft > 0;
      if (late) lateLeft--;
      const over = brkLeft > 0;
      if (over) brkLeft--;
      const miss = punchLeft > 0;
      if (miss) punchLeft--;

      const otHours = idx === 0 && t.ot > 0 ? t.ot : 0;
      const extraHours = idx === 0 && t.extra > 0 ? t.extra : null;

      const start =
        e.afterHours
          ? 1020
          : e.deptId === "d_accounts"
            ? 420
            : e.deptId === "d_safety" || e.deptId === "d_hr"
              ? 360
              : 300;
      const lateMin = late ? 20 + (idx % 5) * 3 : 0;
      const breakOver = over ? 6 + (idx % 4) : 0;
      let pin = start + lateMin;
      let bin: number | null = pin + 200;
      let bout: number | null = bin + 45 + breakOver;
      const workedMin = Math.round(hoursEach * 60);
      let pout: number | null = pin + workedMin;

      if (rating === "poor") {
        pin = start + 22 + (idx % 7);
        bin = pin + 200;
        bout = bin + 45 + 7;
        pout = pin + workedMin;
      }
      if (miss) {
        // Keep verified hours; missing break punches still count as miss for ledger.
        bin = null;
        bout = null;
      }

      const rec: DayRec = {
        ...emptyRec(),
        status: "present",
        in: pin,
        bin,
        bout,
        out: pout,
        verifiedWorkedHours: Number(hoursEach.toFixed(4)),
        hrVerified: true,
        otMarked: otHours > 0,
        otMode: "custom",
        otHours,
        extraMarked: extraHours != null && extraHours > 0,
        extraHours,
        noBreak: false,
      };

      records[date]![e.id] = rec;
      const p: Perf = { rating: rating || "", note: "" };
      perf[date]![e.id] = p;
    });
  }

  return { depts, employees, records, perf, settings };
}

/** Empty month fixture */
export function fixtureEmptyWorkforceMonth(): Data {
  return {
    depts,
    employees: [emp("e1", "Nobody", "d_dispatch")],
    records: {},
    perf: {},
    settings,
  };
}
