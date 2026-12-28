import type { DayCalc } from "./calc";
import type { DayRec, Perf, Rating } from "./types";

export function automaticAttendanceRating(rec: DayRec, calc: DayCalc): Rating | "" {
  if ((rec.status !== "present" && rec.status !== "half") || rec.provisional) return "";
  if (rec.presentOnly) return "good";
  if (rec.in == null && rec.out == null && calc.worked == null) return "";
  const late = calc.lateLevel === "late";
  const overBreak = calc.breakLevel === "over";
  if (late && overBreak) return "poor";
  if (late || overBreak) return "average";
  if (calc.violations.every((violation) => violation === "Miss punch")) return "good";
  return "";
}

export function attendanceAssessment(rec: DayRec, calc: DayCalc, manual?: Perf): Perf {
  return {
    rating: rec.status === "leave" ? "" : manual?.rating || automaticAttendanceRating(rec, calc),
    note: manual?.note ?? "",
  };
}
