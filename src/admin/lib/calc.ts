import { dateIsoInTimeZone } from "./punch-tz";
import { hasResolvedWarning, isManualOverride, verifiedWorkedMinutes } from "./attendance-override";
import type { DayRec, Dept, Employee, Settings } from "./types";

/** Parse a pasted machine time ("5:59 AM", "05:59:12", "17:02") into minutes after midnight. */
export function parseTime(raw: unknown): number | null {
  if (raw == null) return null;
  const s = (typeof raw === "string" ? raw : String(raw)).trim().toLowerCase();
  if (!s) return null;
  const m = s.match(/(\d{1,2})[:.](\d{2})(?::\d{2})?\s*([ap])?\.?\s*m?/);
  if (!m) return null;
  let h = +m[1]!;
  const min = +m[2]!;
  if (min > 59 || h > 23) return null;
  if (m[3] === "p" && h < 12) h += 12;
  if (m[3] === "a" && h === 12) h = 0;
  return h * 60 + min;
}

/**
 * True when a clock draft is safe to commit while the user is still typing.
 * Bare "5:00" (hours 1–12, no AM/PM) is ambiguous — committing as AM mid-type
 * rewrites the field via fmtTime and breaks typing "5:00 PM".
 */
export function isCompleteTimeDraft(raw: unknown): boolean {
  if (raw == null) return true;
  const s = (typeof raw === "string" ? raw : String(raw)).trim().toLowerCase();
  if (!s) return true;
  if (/[ap]\.?m?\s*$/.test(s)) return true;
  const m = s.match(/^(\d{1,2})[:.]\d{2}(?::\d{2})?$/);
  if (!m) return false;
  const h = +m[1]!;
  // Unambiguous 24h wall times (0 or 13–23). 1–12 need a meridian.
  return h === 0 || h >= 13;
}

export function fmtTime(m: number | null | undefined): string {
  if (m == null) return "";
  const t = ((m % 1440) + 1440) % 1440;
  const h = Math.floor(t / 60);
  const mm = t % 60;
  const ap = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(mm).padStart(2, "0")} ${ap}`;
}

export const fmtHours = (min: number) => (min / 60).toFixed(2);

/** Readable hours/minutes for a measured or configured work-duration. */
function durationInHoursMinutes(minutesRaw: number): string {
  const minutes = Math.max(0, Math.round(minutesRaw));
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (!hours) return `${remainder}m`;
  return remainder ? `${hours}h ${remainder}m` : `${hours}h`;
}

/** Exact Saturday shortfall from attendance minutes (not rounded decimal-hour display). */
export function saturdayTargetMissMessage(c: Pick<DayCalc, "worked" | "expected" | "shortMin">): string | null {
  if (c.worked == null || c.shortMin <= 0 || c.expected <= 0) return null;
  const short = Math.round(c.shortMin);
  return `Saturday target missed by ${short} minute${short === 1 ? "" : "s"} (${durationInHoursMinutes(c.worked)} worked / ${durationInHoursMinutes(c.expected)} target)`;
}

/** Coerce YYYY-MM-DD before `.split("-")` — corrupt cloud/local may store numbers. */
function asDayIso(raw: unknown, fallback = "1970-01-01"): string {
  const s = raw == null ? "" : typeof raw === "string" ? raw : String(raw);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  return fallback;
}

/** Coerce YYYY-MM month keys the same way. */
function asMonthKey(raw: unknown, fallback = "1970-01"): string {
  const s = raw == null ? "" : typeof raw === "string" ? raw : String(raw);
  if (/^\d{4}-\d{2}$/.test(s)) return s;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s.slice(0, 7);
  return fallback;
}

export function weekday(date: unknown) {
  const [y, mo, d] = asDayIso(date).split("-").map(Number) as [number, number, number];
  return new Date(y, mo - 1, d).getDay();
}

export function prettyDate(date: unknown) {
  const [y, mo, d] = asDayIso(date).split("-").map(Number) as [number, number, number];
  return new Date(y, mo - 1, d).toLocaleDateString("en-US", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}
export function shortDate(date: unknown) {
  const [y, mo, d] = asDayIso(date).split("-").map(Number) as [number, number, number];
  return new Date(y, mo - 1, d).toLocaleDateString("en-US", {
    weekday: "short",
    day: "2-digit",
    month: "short",
  });
}

export type DayCalc = {
  isSat: boolean;
  isSun: boolean;
  shiftLen: number;
  worked: number | null; // minutes, break included (break is company time)
  expected: number; // expected minutes for the day
  lateMin: number;
  lateLevel: "none" | "grace" | "late";
  breakTaken: number | null;
  overBreak: number;
  breakLevel: "none" | "leeway" | "over";
  missing: ("in" | "bin" | "bout" | "out")[];
  missPunch: boolean;
  satTargetMiss: boolean;
  overtimeMin: number;
  extraDay: boolean;
  /** Always false — Additional Day is never automatic (legacy field kept for UI compat). */
  naturalExtraDay?: boolean;
  extraDayMin: number;
  shortMin: number;
  flags: string[]; // human readable, for notes
  violations: string[]; // flags that count against performance
  /** Worked minutes came from Manual Total Worked Hours. */
  manualWorked?: boolean;
  hrVerified?: boolean;
};

export const SUNDAY_MIN_HOURS = 9;

const LABEL = { in: "punch in", bin: "break in", bout: "break out", out: "punch out" } as const;

/**
 * Core day calculation.
 * - Worked hours = punch out − punch in. Break is company time, so it is NOT subtracted.
 * - Overnight punches wrap after midnight for After Hours and flexible Sunday shifts.
 * - Saturday: no late, no break; only a target (default 4h) must be met.
 * - Sunday: flexible clock times, optional breaks, and a nine-hour minimum for full days.
 * - Any day: normal pay rules unless HR explicitly marks Additional Day
 *   (`extraMarked`) or Double shift (`doubleShift`). Never auto-count as Additional Day.
 * - Holiday work does not auto-create Additional Day pay — use Comp Off credit / convert.
 * - Overtime only counts when HR marks it (auto = worked − shift, or custom hours).
 */
export function calcDay(
  emp: Employee,
  dept: Dept | undefined,
  date: string,
  rec: DayRec,
  s: Settings,
): DayCalc {
  const wd = weekday(date);
  const isSat = wd === 6;
  const isSun = wd === 0;
  const start = dept?.start ?? 0;
  let shiftLen = dept ? dept.end - dept.start : 600;
  if (shiftLen <= 0) shiftLen += 1440;

  const c: DayCalc = {
    isSat,
    isSun,
    shiftLen,
    worked: null,
    expected: 0,
    lateMin: 0,
    lateLevel: "none",
    breakTaken: null,
    overBreak: 0,
    breakLevel: "none",
    missing: [],
    missPunch: false,
    satTargetMiss: false,
    overtimeMin: 0,
    extraDay: false,
    extraDayMin: 0,
    shortMin: 0,
    flags: [],
    violations: [],
  };

  if (rec.status === "leave") {
    c.flags.push(rec.leavePaid ? "Paid leave" : "Unpaid leave");
    return c;
  }
  if (rec.status === "company_off") {
    // Company Paid Off — normal salary; permanently suppress Miss / Late / Early.
    c.flags.push("Company Paid Off");
    c.missPunch = false;
    c.missing = [];
    c.lateMin = 0;
    c.lateLevel = "none";
    c.shortMin = 0;
    c.violations = [];
    return c;
  }
  if (rec.status === "comp_off") {
    // Compensatory Paid Off — normal salary; permanently suppress Miss / Late / Early.
    c.flags.push("Compensatory Paid Off");
    c.missPunch = false;
    c.missing = [];
    c.lateMin = 0;
    c.lateLevel = "none";
    c.shortMin = 0;
    c.violations = [];
    return c;
  }
  if (rec.status === "absent") {
    c.flags.push("Absent");
    c.violations.push("Absent");
    return c;
  }

  if (rec.status === "present" && rec.presentOnly) {
    c.flags.push("Present only");
    return c;
  }

  if (rec.holidayWorked) {
    c.flags.push("Holiday Worked");
  }

  // Owner rule: never auto Additional Day for Sunday/Saturday/holiday — HR must check
  // Additional Day (`extraMarked`) or Double shift (`doubleShift`).
  c.naturalExtraDay = false;
  const extraDayType = !!rec.extraMarked;
  const noBreakDay = isSat || rec.noBreak;
  const manual = isManualOverride(rec);
  const verifiedMin = manual ? verifiedWorkedMinutes(rec) : null;
  c.hrVerified = !!rec.hrVerified && manual;

  const pin = rec.in;
  let bin = noBreakDay ? null : rec.bin;
  let bout = noBreakDay ? null : rec.bout;
  let pout = rec.out;

  const outInstant = rec.punchOutAt ? new Date(rec.punchOutAt) : null;
  const nextDayOut = pin != null && pout != null && pout < pin &&
    outInstant != null && Number.isFinite(outInstant.getTime()) &&
    dateIsoInTimeZone(outInstant, s.machineTimeZone ?? "") > date;
  if ((emp.afterHours || isSun || nextDayOut) && pin != null) {
    const adj = (v: number | null) => (v != null && v < pin! ? v + 1440 : v);
    pout = adj(pout);
    bin = adj(bin);
    bout = adj(bout);
  }

  const provisional = !!rec.provisional;

  // Missing punches (one miss-punch per day, no matter how many are missing)
  if (pin == null) c.missing.push("in");
  if (!noBreakDay && ((!isSun && !rec.holidayAdditionalDay) || bin != null || bout != null)) {
    if (bin == null) c.missing.push("bin");
    if (bout == null) c.missing.push("bout");
  }
  if (pout == null) c.missing.push("out");
  if (c.missing.length) {
    c.missPunch = true;
    // Provisional: do not invent out; suppress miss-out violation while hours pending.
    const onlyOutMissing =
      provisional &&
      pout == null &&
      pin != null &&
      c.missing.every((k) => k === "out" || k === "bin" || k === "bout");
    // Manual verified total hours: missing punches are audit context, not active violations.
    if (provisional && (onlyOutMissing || pout == null)) {
      c.flags.push("Present — Provisional (hours pending)");
      c.missPunch = false;
      // Keep missing list for UI, but no performance violation for pending out.
      c.violations = c.violations.filter((v) => v !== "Miss punch");
    } else if (!(manual && verifiedMin != null) && !hasResolvedWarning(rec, "miss_punch")) {
      c.flags.push(`Miss punch (${c.missing.map((k) => LABEL[k]).join(", ")})`);
      c.violations.push("Miss punch");
    } else if (manual && verifiedMin != null) {
      c.flags.push("Original punches retained — total hours HR verified");
      c.missPunch = false;
    }
  }

  if (verifiedMin != null) {
    c.worked = verifiedMin;
    c.manualWorked = true;
  } else if (pin != null && pout != null && (pout > pin || (isSun && pout === pin))) {
    c.worked = pout - pin;
  } else if (provisional) {
    // Never invent total hours for provisional
    c.worked = null;
    c.flags.push(
      c.flags.includes("Present — Provisional (hours pending)")
        ? ""
        : "Present — Provisional (hours pending)",
    );
    c.flags = c.flags.filter(Boolean);
  }

  const half = rec.status === "half";
  if (isSun && !rec.holidayAdditionalDay && !half && !provisional && c.worked != null && !c.missPunch &&
    c.worked < SUNDAY_MIN_HOURS * 60) {
    c.shortMin = SUNDAY_MIN_HOURS * 60 - c.worked;
    const warning = "Sunday minimum missed by " + durationInHoursMinutes(c.shortMin);
    c.flags.push(warning);
    c.violations.push(warning);
  }
  if (half) c.flags.push(`Half day${rec.halfReason ? `: ${rec.halfReason}` : ""}`);
  if (c.hrVerified) c.flags.push("HR Verified");
  if (provisional && !c.flags.some((f) => f.includes("Provisional"))) {
    c.flags.push("Present — Provisional (hours pending)");
  }

  // Provisional must not auto-create OT / extra day / double shift — still allow late findings.
  // Exception: Manual Custom Hours OT is an independent HR claim (Mehtab case) and survives
  // missing Punch Out / Incomplete / provisional attendance.
  if (provisional) {
    c.extraDay = false;
    c.extraDayMin = 0;
    if (!(rec.otMarked && rec.otMode === "custom" && Number(rec.otHours) > 0)) {
      c.overtimeMin = 0;
    }
  }

  if (rec.holidayAdditionalDay) {
    c.extraDay = !provisional && c.worked != null && c.worked > 0;
    c.extraDayMin = c.extraDay ? c.worked! : 0;
    c.flags.push(c.extraDay ? `Holiday Additional Day (${fmtHours(c.extraDayMin)} h)` : "Holiday work hours pending");
    c.overtimeMin = 0;
    return c;
  }

  if (extraDayType && !provisional) {
    c.extraDay = true;
    c.extraDayMin = rec.extraHours != null ? Math.round(rec.extraHours * 60) : (c.worked ?? 0);
    c.flags.push(`Additional day (${fmtHours(c.extraDayMin)} h)`);
    // Custom OT claim can coexist on an additional-day date as its own payable line.
    applyOtClaim(c, rec, c.expected || shiftLen);
    if (c.overtimeMin > 0) c.flags.push(`Over time ${fmtHours(c.overtimeMin)} h`);
    return c;
  }

  if (isSat) {
    c.expected = Math.round(s.satTargetHours * 60);
    if (c.worked != null && c.worked < c.expected && !hasResolvedWarning(rec, "short")) {
      c.satTargetMiss = true;
      c.shortMin = c.expected - c.worked;
      const f = saturdayTargetMissMessage(c)!;
      c.flags.push(f);
      c.violations.push(f);
    }
    applyOtClaim(c, rec, c.expected);
  } else {
    c.expected = isSun ? SUNDAY_MIN_HOURS * (half ? 30 : 60) : half ? Math.round(shiftLen / 2) : shiftLen;
    // Late / early-start — overnight after-hours morning-side punch-in uses +24h.
    // Resolved warnings stay in DayRec audit but are not active violations.
    if (!isSun && pin != null && !half) {
      const overnightGap =
        !!emp.afterHours &&
        !!dept &&
        dept.end <= dept.start &&
        pin > dept.end &&
        pin < start &&
        start - pin > 120;
      if (overnightGap) {
        if (!hasResolvedWarning(rec, "early_start")) {
          c.flags.push(`Early start ${start - pin} min before shift`);
        }
      } else if (!hasResolvedWarning(rec, "late")) {
        let latePin = pin;
        if (emp.afterHours && dept && dept.end <= dept.start && pin <= dept.end) {
          latePin = pin + 1440;
        }
        const late = latePin - start;
        if (late > 0) {
          c.lateMin = late;
          if (late <= s.grace) {
            c.lateLevel = "grace";
            c.flags.push(`Late ${late} min (under grace)`);
          } else {
            c.lateLevel = "late";
            c.flags.push(`Late ${late} min`);
            c.violations.push(`Late ${late} min`);
          }
        }
      }
    }
    // Break
    if (rec.noBreak) c.flags.push("No break");
    else if (bin != null && bout != null && bout >= bin) {
      c.breakTaken = bout - bin;
      const over = isSun ? 0 : c.breakTaken - s.breakMin;
      if (over > 0) {
        c.overBreak = over;
        if (over <= s.breakLeeway) {
          c.breakLevel = "leeway";
          c.flags.push(`${over} min over break (leeway)`);
        } else if (!hasResolvedWarning(rec, "break_over")) {
          c.breakLevel = "over";
          c.flags.push(`${over} min over break`);
          c.violations.push(`${over} min over break`);
        }
      }
    }
    if (
      !isSun &&
      c.worked != null &&
      c.worked < c.expected &&
      !c.missPunch &&
      !hasResolvedWarning(rec, "short")
    ) {
      c.shortMin = c.expected - c.worked;
    }
    applyOtClaim(c, rec, shiftLen);
    if (!provisional && emp.afterHours && rec.doubleShift && c.worked != null) {
      const ext =
        rec.extraHours != null ? Math.round(rec.extraHours * 60) : Math.max(0, c.worked - shiftLen);
      c.extraDay = true;
      c.extraDayMin = ext;
      c.overtimeMin = 0;
      c.flags.push(
        ext >= shiftLen
          ? `Double shift: full additional day (${fmtHours(ext)} h)`
          : `Double shift: additional ${fmtHours(ext)} h`,
      );
      return c;
    }
  }
  // Provisional incomplete day: still surface independent Custom OT claim.
  if (provisional && rec.otMarked && rec.otMode === "custom") {
    applyOtClaim(c, rec, isSun ? shiftLen : c.expected || shiftLen);
  }
  if (c.overtimeMin > 0) c.flags.push(`Over time ${fmtHours(c.overtimeMin)} h`);
  return c;
}

/**
 * Apply HR OT mark onto DayCalc.
 * - Custom hours: independent claim — does not require Punch Out / worked minutes.
 * - Auto: only when non-provisional and worked minutes are known.
 */
function applyOtClaim(c: DayCalc, rec: DayRec, baselineMin: number): void {
  if (!rec.otMarked) return;
  if (rec.otMode === "custom") {
    const hrs = Number(rec.otHours);
    if (Number.isFinite(hrs) && hrs > 0) {
      c.overtimeMin = Math.round(hrs * 60);
    }
    return;
  }
  if (rec.provisional) return;
  if (c.worked == null) return;
  c.overtimeMin = Math.max(0, c.worked - baselineMin);
}

export function monthDays(month: unknown) {
  const key = asMonthKey(month);
  const [y, m] = key.split("-").map(Number) as [number, number, number];
  const n = new Date(y, m, 0).getDate();
  return Array.from({ length: n }, (_, i): string => `${key}-${String(i + 1).padStart(2, "0")}`);
}

/** Paid leave balance available on `date` (excludes that date). 1 leave accrues per month from joinMonth. */
export function leaveBalance(
  emp: Employee,
  date: unknown,
  records: Record<string, Record<string, DayRec>>,
): number {
  const dayIso = asDayIso(date);
  const month = dayIso.slice(0, 7);
  const [jy, jm] = asMonthKey(emp?.joinMonth).split("-").map(Number) as [number, number, number];
  const [y, m] = month.split("-").map(Number) as [number, number, number];
  const accrued = Math.max(0, (y - jy) * 12 + (m - jm) + 1);
  let used = 0;
  const days = records && typeof records === "object" && !Array.isArray(records) ? records : {};
  for (const [d, day] of Object.entries(days)) {
    if (d === dayIso || d.slice(0, 7) > month) continue;
    if (!day || typeof day !== "object" || Array.isArray(day)) continue;
    const r = day[emp.id];
    if (r?.status === "leave" && r.leavePaid) used++;
  }
  return emp.openingLeave + accrued - used;
}
