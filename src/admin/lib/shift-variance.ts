import { hasResolvedWarning, isManualOverride } from "./attendance-override";
import { weekday } from "./calc";
import type { DayRec, Dept, Employee } from "./types";

/** UI attendance variance vs Team department shift. Does not alter calc.ts / payroll. */
export type ShiftVarianceResult = {
  configured: boolean;
  /** Skip Late / Early Out / On Time chips (leave, absent, sat, half, natural extra day). */
  skipped: boolean;
  lateMin: number;
  lateLevel: "none" | "grace" | "late";
  earlyOutMin: number;
  /**
   * Overnight gap: punch-in after morning end and before evening start
   * (e.g. 10:00 AM for 5 PM–5 AM After Hours). Not Late — needs review / Manual Override.
   */
  earlyStartMin: number;
  onTime: boolean;
  shiftNotConfigured: boolean;
  /** Manual Attendance HR Verified — schedule chips suppressed when warnings resolved. */
  hrVerified: boolean;
};

function isFiniteMin(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n);
}

/**
 * Adjust a punch onto the overnight shift timeline.
 * - in: wrap only morning-side (≤ end) — gap before evening start stays unwrapped (Early Start).
 * - out: wrap any clock before evening start — outs just past end (5:03 vs 5:00 AM) stay on
 *   the post-midnight leg (avoids bogus Early Out ~−1437).
 */
export function onShiftTimeline(
  punch: number,
  end: number,
  overnight: boolean,
  opts?: { start?: number; role?: "in" | "out" },
): number {
  if (!overnight) return punch;
  const role = opts?.role ?? "in";
  const start = opts?.start;
  if (role === "out" && start != null && Number.isFinite(start)) {
    if (punch < start) return punch + 1440;
    return punch;
  }
  // Morning-side punch (at/before shift end clock) belongs to the post-midnight leg.
  if (punch <= end) return punch + 1440;
  return punch;
}

/**
 * Late / Early Out / On Time vs the employee's department shift from Team settings.
 * Grace comes from Settings (same source calc.ts uses). Saturday / half / natural
 * extra-day rows skip variance chips so short Saturday outs are not fake Early Out.
 */
export function shiftVariance(
  dept: Dept | undefined,
  r: DayRec,
  opts: { grace: number; date: string; employee?: Pick<Employee, "afterHours"> },
): ShiftVarianceResult {
  const empty: ShiftVarianceResult = {
    configured: false,
    skipped: true,
    lateMin: 0,
    lateLevel: "none",
    earlyOutMin: 0,
    earlyStartMin: 0,
    onTime: false,
    shiftNotConfigured: true,
    hrVerified: false,
  };

  // Flexible Sundays and holiday call-ins have no scheduled times to compare.
  if (weekday(opts.date) === 0 || r.holidayAdditionalDay) {
    return { ...empty, shiftNotConfigured: false, hrVerified: isManualOverride(r) && !!r.hrVerified };
  }

  if (!dept || !isFiniteMin(dept.start) || !isFiniteMin(dept.end)) {
    const leaveOrAbsent = r.status === "leave" || r.status === "absent";
    return {
      ...empty,
      skipped: leaveOrAbsent,
      shiftNotConfigured: !leaveOrAbsent,
    };
  }

  if (r.status === "leave" || r.status === "absent" || r.status === "company_off" || r.status === "comp_off") {
    return { ...empty, configured: true, skipped: true, shiftNotConfigured: false };
  }

  // Provisional Present with pending out — no Early Out / Late-as-complete chips for unfinished shift.
  if (r.provisional && r.out == null) {
    const hrVerified = isManualOverride(r) && !!r.hrVerified;
    return {
      configured: true,
      skipped: true,
      lateMin: 0,
      lateLevel: "none",
      earlyOutMin: 0,
      earlyStartMin: 0,
      onTime: false,
      shiftNotConfigured: false,
      hrVerified,
    };
  }

  const wd = weekday(opts.date);
  const isSat = wd === 6;
  const half = r.status === "half";
  // Explicit Additional Day / double shift — skip schedule late/early like half-day.
  const explicitExtra = !!r.extraMarked || !!r.doubleShift;

  const hrVerified = isManualOverride(r) && !!r.hrVerified;

  if (isSat || half || explicitExtra) {
    return {
      configured: true,
      skipped: true,
      lateMin: 0,
      lateLevel: "none",
      earlyOutMin: 0,
      earlyStartMin: 0,
      onTime: false,
      shiftNotConfigured: false,
      hrVerified,
    };
  }

  const start = dept.start;
  const overnight = dept.end <= dept.start;
  const end = overnight ? dept.end + 1440 : dept.end;
  const grace = Math.max(0, opts.grace);

  let lateMin = 0;
  let lateLevel: ShiftVarianceResult["lateLevel"] = "none";
  let earlyStartMin = 0;
  /** Far-before overnight start (e.g. 10 AM vs 5 PM) — anomaly / AM-PM review, not normal early clock-in. */
  const EARLY_START_ANOMALY_MIN = 120;
  if (r.in != null && isFiniteMin(r.in)) {
    const pin = onShiftTimeline(r.in, dept.end, overnight, { start, role: "in" });
    const gapBeforeStart = overnight && r.in > dept.end && r.in < start ? start - r.in : 0;
    // Overnight: small early (≤2h) = normal early arrival (On Time). Large gap = Early Start anomaly.
    if (gapBeforeStart > EARLY_START_ANOMALY_MIN) {
      if (!hasResolvedWarning(r, "early_start")) earlyStartMin = gapBeforeStart;
    } else {
      // Day shift: early arrival (pin < start) must NOT wrap +1440 (that produced Late +1428).
      // Overnight: morning-side pin is wrapped above; evening early stays as-is → negative late.
      const late = pin - start;
      if (late > 0 && !hasResolvedWarning(r, "late")) {
        lateMin = late;
        lateLevel = late <= grace ? "grace" : "late";
      }
    }
  }

  let earlyOutMin = 0;
  if (r.out != null && isFiniteMin(r.out) && !hasResolvedWarning(r, "early_out")) {
    const pout = onShiftTimeline(r.out, dept.end, overnight, { start, role: "out" });
    const early = end - pout;
    if (early > grace) earlyOutMin = early;
  }

  const showLate = lateLevel === "late";
  // Under grace counts as On Time for the pill (calc still records grace separately).
  // Early-start anomaly is never "On Time" even if Early Out alone would allow it.
  // HR Verified with resolved schedule warnings → treat as On Time for chips.
  const onTime =
    hrVerified && !showLate && earlyOutMin === 0 && earlyStartMin === 0
      ? true
      : (r.in != null || r.out != null || r.verifiedWorkedHours != null) &&
        !showLate &&
        earlyOutMin === 0 &&
        earlyStartMin === 0;

  return {
    configured: true,
    skipped: false,
    lateMin: showLate ? lateMin : 0,
    lateLevel,
    earlyOutMin,
    earlyStartMin,
    onTime,
    shiftNotConfigured: false,
    hrVerified,
  };
}
